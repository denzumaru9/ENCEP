package com.encep.app;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;

import java.nio.ByteBuffer;
import java.security.KeyStore;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

final class OwnerAuthSessionStore {
    private static final String PREFS = "encep_owner_auth";
    private static final String KEY_ALIAS = "encep_owner_auth_v1";
    private final SharedPreferences preferences;

    static final class Session {
        final String accessToken;
        final String csrfToken;
        final String ownerLogin;

        Session(String accessToken, String csrfToken, String ownerLogin) {
            this.accessToken = accessToken;
            this.csrfToken = csrfToken;
            this.ownerLogin = ownerLogin;
        }
    }

    OwnerAuthSessionStore(Context context) {
        preferences = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    synchronized void saveSession(String accessToken, String csrfToken, String ownerLogin) throws Exception {
        preferences.edit()
                .putString("access_token", encrypt(accessToken))
                .putString("csrf_token", encrypt(csrfToken))
                .putString("owner_login", encrypt(ownerLogin))
                .apply();
    }

    synchronized Session readSession() {
        try {
            String token = decrypt(preferences.getString("access_token", null));
            String csrf = decrypt(preferences.getString("csrf_token", null));
            String login = decrypt(preferences.getString("owner_login", null));
            if (token == null || csrf == null || login == null) return null;
            return new Session(token, csrf, login);
        } catch (Exception error) {
            clearSession();
            return null;
        }
    }

    synchronized void clearSession() {
        preferences.edit().remove("access_token").remove("csrf_token").remove("owner_login").apply();
    }

    synchronized void savePendingVerifier(String verifier) throws Exception {
        preferences.edit().putString("pending_verifier", encrypt(verifier)).apply();
    }

    synchronized String readPendingVerifier() {
        try {
            return decrypt(preferences.getString("pending_verifier", null));
        } catch (Exception error) {
            clearPendingVerifier();
            return null;
        }
    }

    synchronized void clearPendingVerifier() {
        preferences.edit().remove("pending_verifier").apply();
    }

    private String encrypt(String plaintext) throws Exception {
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE, getOrCreateKey());
        byte[] encrypted = cipher.doFinal(plaintext.getBytes(java.nio.charset.StandardCharsets.UTF_8));
        byte[] iv = cipher.getIV();
        ByteBuffer packed = ByteBuffer.allocate(iv.length + encrypted.length);
        packed.put(iv);
        packed.put(encrypted);
        return Base64.encodeToString(packed.array(), Base64.NO_WRAP);
    }

    private String decrypt(String packedValue) throws Exception {
        if (packedValue == null || packedValue.isEmpty()) return null;
        byte[] packed = Base64.decode(packedValue, Base64.NO_WRAP);
        if (packed.length <= 12) throw new IllegalArgumentException("Encrypted value is truncated");
        byte[] iv = new byte[12];
        byte[] encrypted = new byte[packed.length - iv.length];
        System.arraycopy(packed, 0, iv, 0, iv.length);
        System.arraycopy(packed, iv.length, encrypted, 0, encrypted.length);
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.DECRYPT_MODE, getOrCreateKey(), new GCMParameterSpec(128, iv));
        return new String(cipher.doFinal(encrypted), java.nio.charset.StandardCharsets.UTF_8);
    }

    private SecretKey getOrCreateKey() throws Exception {
        KeyStore keyStore = KeyStore.getInstance("AndroidKeyStore");
        keyStore.load(null);
        if (keyStore.containsAlias(KEY_ALIAS)) {
            return (SecretKey) keyStore.getKey(KEY_ALIAS, null);
        }
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        generator.init(new KeyGenParameterSpec.Builder(KEY_ALIAS,
                KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setRandomizedEncryptionRequired(true)
                .build());
        return generator.generateKey();
    }
}
