# Android Native Passkey Design

Status: implementation plan; not an acceptance record.

## Baseline

- Android application ID: `com.encep.app`.
- Android module: `apps/android`, Java 17, compile/target SDK 35, min SDK 23.
- Current native session storage: `OwnerAuthSessionStore`, using Android Keystore AES-GCM.
- Current native auth: GitHub OAuth + PKCE under `/auth/native/*`.
- Existing browser WebAuthn routes under `/auth/passkey/*` are cookie/CSRF and web-Origin based; do not call them directly from the Android app.

## Client flow

Use the official AndroidX Credential Manager API and public-key credential requests:
- Registration: fetch server-generated creation options, call Credential Manager create, serialize the returned PublicKeyCredential JSON, POST to the native registration verification endpoint.
- Authentication: fetch server-generated request options, call Credential Manager get, serialize the returned assertion JSON, POST to the native authentication verification endpoint.
- The Android app must not implement cryptographic verification or generate WebAuthn challenges.

Credential Manager sets the calling Android app origin automatically. Do not set a custom origin in the client request. The server must validate the exact origin string `android:apk-key-hash:<base64url-no-padding(SHA-256(signing certificate))>` against a server-side allowlist; do not derive trust from request headers or client-supplied values. Debug and release signing certificates produce different origins and must be configured explicitly. Android passkeys require API level 28 or higher, so retain minSdk 23 for the rest of the app but gate the Passkey UI and Credential Manager calls to API 28+.

The relying-party domain must publish `/.well-known/assetlinks.json` associating `com.encep.app` with the exact signing-certificate SHA-256 fingerprints and the `delegate_permission/common.get_login_creds` relation. The Android platform/credential provider uses this association to authorize the RP ID; the server must still independently check the Android origin allowlist. Never treat Digital Asset Links as a replacement for server-side origin verification.

## Server flow

Add separate `/auth/native/passkey/*` endpoints. Do not weaken browser route Origin/CSRF checks.

Registration:
1. Require a valid native bearer session and native CSRF token.
2. Derive owner identity only from the resolved server session.
3. Generate registration options with the configured RP ID and required user verification.
4. Persist a short-lived, one-time challenge bound to owner and registration purpose.
5. Verify the Credential Manager response with SimpleWebAuthn using the Android app origin allowlist derived from trusted signing fingerprints.
6. Consume the exact challenge once, save the credential, and audit success.

Authentication:
1. Create a short-lived, one-time challenge for the active owner identity; do not accept an owner ID from the client.
2. Verify the assertion, RP ID, Android origin, credential ownership, signature, and user verification.
3. Consume the challenge exactly once and update the authenticator counter.
4. Only then create a native session and return access/CSRF tokens.

All failure paths must avoid issuing a session. Reject expired/replayed challenges, unknown credentials, inactive owners, invalid app origin, and invalid assertions.

## Rollout prerequisites

- Confirm the final release signing certificate SHA-256 fingerprint from the actual signed APK; compute the Android origin as `android:apk-key-hash:` plus the unpadded Base64URL SHA-256 certificate hash.
- Configure explicit staging allowlist entries for the actual debug and release signing certificates; do not use placeholder fingerprints.
- Publish and verify `/.well-known/assetlinks.json` for `com.encep.app` with `delegate_permission/common.get_login_creds`.
- Confirm the RP ID and HTTPS host used by the deployed environment.
- Keep staging-only until the exact APK passes physical-device registration, sign-in, restart, and logout/revocation tests.
- No production deployment or database migration is authorized by this task.

## Acceptance tests

- Native registration requires an authenticated owner and valid native CSRF.
- Native login works without launching GitHub after a credential has been registered.
- Expired/replayed challenge, wrong owner, unknown credential, invalid Android origin, invalid signature, and missing user verification are rejected.
- Successful authentication creates a revocable native session only after verification and challenge consumption.
- Existing GitHub OAuth login/logout and browser Passkey tests remain unchanged and green.


## Backend route contract (implemented on the feature branch)

The native API is separate from browser-cookie routes:

- `GET /auth/native/passkey/register/options` — requires the native Bearer session and `X-ENCEP-CSRF`; challenge is bound to the authenticated owner and session.
- `POST /auth/native/passkey/register/verify` — requires the same session and CSRF token; verifies the assertion with SimpleWebAuthn and consumes the matching one-time challenge before saving the credential.
- `GET /auth/native/passkey/auth/options` — issues an owner-bound authentication challenge.
- `POST /auth/native/passkey/auth/verify` — verifies the assertion, consumes the challenge, updates the credential counter, and only then issues a native session.

The Orchestrator reads `ENCEP_ANDROID_PASSKEY_ORIGINS` as a comma-separated allowlist of exact Android origins. Each entry must match `android:apk-key-hash:` followed by a 43-character unpadded Base64URL SHA-256 certificate hash. If the allowlist is absent or empty, all native Passkey routes fail closed with HTTP 503. Configure only fingerprints obtained from the actual app signing certificates; do not add placeholder values.
