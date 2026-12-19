package com.encep.app;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.graphics.Typeface;
import android.graphics.BitmapFactory;
import android.graphics.Bitmap;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ImageView;
import android.widget.ScrollView;
import android.widget.TextView;
import android.graphics.drawable.GradientDrawable;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.net.HttpURLConnection;
import java.net.URL;
import java.io.OutputStream;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.security.MessageDigest;
import java.security.SecureRandom;
import org.json.JSONObject;
import android.util.Base64;
import android.os.Build;
import androidx.credentials.CredentialManager;
import androidx.credentials.CreatePublicKeyCredentialRequest;
import androidx.credentials.CreatePublicKeyCredentialResponse;
import androidx.credentials.exceptions.CreateCredentialException;
import androidx.credentials.CreateCredentialResponse;
import androidx.credentials.GetCredentialRequest;
import androidx.credentials.GetCredentialResponse;
import androidx.credentials.GetPublicKeyCredentialOption;
import androidx.credentials.PublicKeyCredential;
import androidx.credentials.exceptions.GetCredentialException;

public class MainActivity extends Activity {
    private static final String PREFS = "encep_chat";
    private static final String ACTIVE_CONVERSATION = "active_conversation";
    private static final String STATE_CONVERSATION_ID = "state_conversation_id";
    private String currentConversationId = "local-default";
    private final ExecutorService databaseExecutor = Executors.newSingleThreadExecutor();
    private EncepDatabase database;
    private LinearLayout taskList, messageList;
    private EditText taskInput, messageInput;
    private TextView taskCount;
    private LinearLayout historyList, attachmentPreview;
    private TextView attachmentLabel;
    private Uri pendingImageUri;
    private final ExecutorService authExecutor = Executors.newSingleThreadExecutor();
    private OwnerAuthSessionStore ownerAuthSessionStore;
    private TextView ownerStatus;
    private Button ownerAuthButton;
    private Button passkeyButton;

    @Override protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        database = EncepDatabase.getInstance(this);
        ownerAuthSessionStore = new OwnerAuthSessionStore(this);
        // A cold app launch starts a fresh conversation. Activity recreation
        // (for example, a configuration change) keeps the current session.
        if (savedInstanceState != null) {
            currentConversationId = savedInstanceState.getString(
                    STATE_CONVERSATION_ID, UUID.randomUUID().toString());
        } else {
            currentConversationId = UUID.randomUUID().toString();
        }
        getSharedPreferences(PREFS, MODE_PRIVATE).edit()
                .putString(ACTIVE_CONVERSATION, currentConversationId)
                .apply();
        setContentView(buildScreen());
        refreshContent();
        updateOwnerAuthUi();
        verifyStoredOwnerSession();
        handleAuthCallback(getIntent());
    }

    @Override protected void onSaveInstanceState(Bundle outState) {
        outState.putString(STATE_CONVERSATION_ID, currentConversationId);
        super.onSaveInstanceState(outState);
    }

    private LinearLayout sidebar;

    private View buildScreen() {
        // Fixed screen shell: header and composer stay outside the scrollable body.
        LinearLayout screen = new LinearLayout(this);
        screen.setOrientation(LinearLayout.VERTICAL);
        screen.setPadding(dp(16), dp(12), dp(16), dp(8));
        screen.setBackgroundColor(0xFF000000);

        // The middle viewport is the only scrollable screen region.
        // Header stays above it; attachment preview and composer stay below it.
        ScrollView conversationScroll = new ScrollView(this);
        conversationScroll.setFillViewport(true);
        conversationScroll.setClipToPadding(false);
        conversationScroll.setVerticalScrollBarEnabled(false);
        conversationScroll.setOverScrollMode(View.OVER_SCROLL_IF_CONTENT_SCROLLS);
        LinearLayout body = new LinearLayout(this);
        body.setOrientation(LinearLayout.VERTICAL);
        body.setPadding(0, dp(10), 0, dp(12));
        body.setBackgroundColor(0xFF000000);
        conversationScroll.addView(body, new ScrollView.LayoutParams(-1, -2));

        LinearLayout header = new LinearLayout(this);
        header.setGravity(Gravity.CENTER_VERTICAL);
        Button menu = button("☰");
        menu.setTextSize(16);
        menu.setMinWidth(dp(0));
        menu.setPadding(0, 0, 0, 0);
        menu.setBackground(roundBg(0xFF39FF88, 0xFF39FF88));
        menu.setContentDescription("Buka menu");
        header.addView(menu, new LinearLayout.LayoutParams(dp(40), dp(40)));

        ImageView logo = new ImageView(this);
        logo.setImageBitmap(loadEncepLogo());
        logo.setScaleType(ImageView.ScaleType.FIT_CENTER);
        logo.setContentDescription("Logo ENCEP");
        LinearLayout.LayoutParams logoParams = new LinearLayout.LayoutParams(dp(104), dp(64));
        logoParams.leftMargin = dp(9);
        header.addView(logo, logoParams);

        View headerSpacer = new View(this);
        header.addView(headerSpacer, new LinearLayout.LayoutParams(0, 1, 1f));
        Button newChatButton = button("✎");
        newChatButton.setTextSize(22);
        newChatButton.setTextColor(0xFF39FF88);
        newChatButton.setPadding(0, 0, 0, 0);
        newChatButton.setBackground(circleOutlineBg(0xFF39FF88));
        newChatButton.setContentDescription("Percakapan baru");
        header.addView(newChatButton, new LinearLayout.LayoutParams(dp(40), dp(40)));
        newChatButton.setOnClickListener(v -> startNewConversation());
        screen.addView(header);

        LinearLayout authPanel = new LinearLayout(this);
        authPanel.setOrientation(LinearLayout.VERTICAL);
        authPanel.setPadding(dp(12), dp(10), dp(12), dp(10));
        authPanel.setBackground(roundBg(0xFF111713, 0xFF294434));
        LinearLayout.LayoutParams authPanelP = new LinearLayout.LayoutParams(-1, -2);
        authPanelP.topMargin = dp(8);
        authPanelP.bottomMargin = dp(10);
        body.addView(authPanel, authPanelP);

        ownerStatus = text("BELUM LOGIN", 10, 0xFF91A69A, true);
        ownerStatus.setPadding(dp(2), dp(2), dp(2), dp(8));
        authPanel.addView(ownerStatus);
        ownerAuthButton = button("Masuk dengan GitHub");
        authPanel.addView(ownerAuthButton, buttonParams());
        ownerAuthButton.setOnClickListener(v -> handleOwnerAuthAction());
        passkeyButton = button("Masuk dengan Passkey");
        authPanel.addView(passkeyButton, buttonParams());
        passkeyButton.setOnClickListener(v -> handleNativePasskeyAction());

        
        sidebar = new LinearLayout(this);
        sidebar.setOrientation(LinearLayout.VERTICAL);
        sidebar.setVisibility(View.GONE);
        LinearLayout.LayoutParams sidebarP = new LinearLayout.LayoutParams(-1, -2);
        sidebarP.topMargin = dp(10);
        body.addView(sidebar, sidebarP);
        menu.setOnClickListener(v -> {
            boolean open = sidebar.getVisibility() != View.VISIBLE;
            sidebar.setVisibility(open ? View.VISIBLE : View.GONE);
            menu.setText(open ? "✕" : "☰");
            menu.setContentDescription(open ? "Tutup menu" : "Buka menu");
        });

        Button sidebarNewChat = button("＋  Percakapan Baru");
        sidebar.addView(sidebarNewChat, buttonParams());
        sidebarNewChat.setOnClickListener(v -> startNewConversation());

        sidebar.addView(sectionTitle("MENU UTAMA", ""));
        sidebar.addView(sidebarItem("▣  Percakapan", () -> {
            sidebar.setVisibility(View.GONE);
            menu.setText("☰");
        }));
        sidebar.addView(sidebarItem("▤  Workspace", () -> {
            sidebar.setVisibility(View.GONE);
            menu.setText("☰");
            conversationScroll.post(() -> conversationScroll.smoothScrollTo(0, taskInput.getTop() + sidebar.getTop()));
        }));
        sidebar.addView(sidebarItem("✓  Tugas", () -> {
            sidebar.setVisibility(View.GONE);
            menu.setText("☰");
            conversationScroll.post(() -> conversationScroll.smoothScrollTo(0, taskInput.getTop()));
        }));
        sidebar.addView(sidebarItem("▧  Memori Lokal", () ->
                android.widget.Toast.makeText(this, "Data lokal tersimpan di perangkat. Pengelola memori belum tersedia.", android.widget.Toast.LENGTH_SHORT).show()));

        sidebar.addView(sectionTitle("RIWAYAT PERCAKAPAN", ""));
        historyList = new LinearLayout(this);
        historyList.setOrientation(LinearLayout.VERTICAL);
        sidebar.addView(historyList);

        sidebar.addView(sidebarItem("⚙  Pengaturan", () ->
                android.widget.Toast.makeText(this, "Pengaturan lanjutan belum tersedia.", android.widget.Toast.LENGTH_SHORT).show()));
        sidebar.addView(sidebarItem("ⓘ  Tentang ENCEP", () ->
                android.widget.Toast.makeText(this, "ENCEP · Offline-first Android", android.widget.Toast.LENGTH_SHORT).show()));

        sidebar.addView(sectionTitle("WORKSPACE", "Daftar tugas"));
        sidebar.addView(text("Simpan pekerjaan untuk dikerjakan nanti. Penyimpanan lokal tidak menjalankan AI atau pekerjaan jarak jauh.", 11, 0xFF91A69A, false));
        taskInput = input("Tulis tugas baru...");
        sidebar.addView(taskInput, fieldParams());
        Button addTask = button("＋  Simpan tugas");
        sidebar.addView(addTask, buttonParams());
        addTask.setOnClickListener(v -> saveTask());
        taskCount = text("TERSIMPAN", 10, 0xFF91A69A, true);
        taskCount.setPadding(0, dp(12), 0, dp(6));
        sidebar.addView(taskCount);
        taskList = new LinearLayout(this);
        taskList.setOrientation(LinearLayout.VERTICAL);
        sidebar.addView(taskList);

        LinearLayout.LayoutParams bodyScrollParams = new LinearLayout.LayoutParams(-1, 0, 1f);
        screen.addView(conversationScroll, bodyScrollParams);

        messageList = new LinearLayout(this);
        messageList.setOrientation(LinearLayout.VERTICAL);
        messageList.setBackgroundColor(0x00000000);
        messageList.setClipToPadding(false);
        LinearLayout.LayoutParams listP = new LinearLayout.LayoutParams(-1, -2);
        listP.topMargin = dp(12);
        body.addView(messageList, listP);
        attachmentPreview = new LinearLayout(this);
        attachmentPreview.setOrientation(LinearLayout.HORIZONTAL);
        attachmentPreview.setVisibility(View.GONE);
        attachmentLabel = text("", 11, 0xFF91A69A, false);
        attachmentPreview.addView(attachmentLabel, new LinearLayout.LayoutParams(0, -2, 1));
        Button removeAttachment = button("✕");
        removeAttachment.setOnClickListener(v -> clearPendingImage());
        attachmentPreview.addView(removeAttachment, new LinearLayout.LayoutParams(dp(44), dp(38)));
        screen.addView(attachmentPreview);

        LinearLayout composer = new LinearLayout(this);
        composer.setOrientation(LinearLayout.HORIZONTAL);
        composer.setGravity(Gravity.CENTER_VERTICAL);
        composer.setPadding(dp(5), dp(4), dp(5), dp(4));
        GradientDrawable composerBg = new GradientDrawable();
        composerBg.setColor(0xFF050B08);
        composerBg.setCornerRadius(dp(26));
        composerBg.setStroke(dp(1), 0xFF294334);
        composer.setBackground(composerBg);
        Button attachImage = button("＋");
        attachImage.setTextColor(0xFF39FF88);
        attachImage.setTextSize(23);
        attachImage.setMinWidth(0);
        attachImage.setMinHeight(0);
        attachImage.setPadding(0, 0, 0, 0);
        attachImage.setBackgroundColor(0x00000000);
        attachImage.setElevation(0);
        attachImage.setStateListAnimator(null);
        attachImage.setContentDescription("Lampirkan gambar");
        composer.addView(attachImage, new LinearLayout.LayoutParams(dp(38), dp(42)));
        attachImage.setOnClickListener(v -> chooseImage());
        messageInput = input("Ketik pesan untuk ENCEP...");
        messageInput.setMinLines(1);
        messageInput.setMaxLines(5);
        messageInput.setBackgroundColor(0x00000000);
        messageInput.setPadding(dp(10), dp(8), dp(10), dp(8));
        LinearLayout.LayoutParams inputP = new LinearLayout.LayoutParams(0, -2, 1);
        inputP.leftMargin = dp(7);
        composer.addView(messageInput, inputP);
        Button sendMessageButton = button("➤");
        sendMessageButton.setTextColor(0xFF39FF88);
        sendMessageButton.setTextSize(21);
        sendMessageButton.setMinWidth(0);
        sendMessageButton.setMinHeight(0);
        sendMessageButton.setPadding(0, 0, 0, 0);
        sendMessageButton.setBackgroundColor(0x00000000);
        sendMessageButton.setElevation(0);
        sendMessageButton.setStateListAnimator(null);
        sendMessageButton.setContentDescription("Kirim pesan");
        LinearLayout.LayoutParams sendP = new LinearLayout.LayoutParams(dp(40), dp(42));
        sendP.leftMargin = dp(7);
        composer.addView(sendMessageButton, sendP);
        sendMessageButton.setOnClickListener(v -> sendMessage());
        screen.addView(composer);

        return screen;
    }

    private void startNewConversation() {
        currentConversationId = UUID.randomUUID().toString();
        getSharedPreferences(PREFS, MODE_PRIVATE).edit()
                .putString(ACTIVE_CONVERSATION, currentConversationId).apply();
        if (sidebar != null) sidebar.setVisibility(View.GONE);
        if (messageInput != null) messageInput.setText("");
        refreshContent();
    }

    private Bitmap loadEncepLogo() {
        try (InputStream input = getAssets().open("encep_logo.webp");
             ByteArrayOutputStream output = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[4096];
            int count;
            while ((count = input.read(buffer)) != -1) output.write(buffer, 0, count);
            byte[] webp = output.toByteArray();
            Bitmap bitmap = BitmapFactory.decodeByteArray(webp, 0, webp.length);
            if (bitmap != null) return bitmap;
        } catch (Exception ignored) {
            // Keep the header usable if the optional in-app logo asset is unavailable.
        }
        return Bitmap.createBitmap(1, 1, Bitmap.Config.ARGB_8888);
    }

    private View sidebarItem(String label, Runnable action) {
        TextView item = text(label, 14, 0xFFD5E4DA, false);
        item.setPadding(dp(12), dp(12), dp(12), dp(12));
        item.setBackground(roundBg(0xFF101812, 0xFF263B2E));
        item.setOnClickListener(v -> action.run());
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(-1, -2);
        p.topMargin = dp(5);
        item.setLayoutParams(p);
        return item;
    }

    private LinearLayout statCard(String label, String value, String detail, int accent) {
        LinearLayout c = card();
        c.setOrientation(LinearLayout.VERTICAL);
        c.addView(text(label, 9, 0xFF91A69A, true));
        c.addView(text(value, 19, accent, true));
        c.addView(text(detail, 10, 0xFF91A69A, false));
        return c;
    }

    private View buildLegend() {
        LinearLayout wrap = card();
        wrap.setOrientation(LinearLayout.VERTICAL);
        TextView heading = text("STATUS LEGEND", 9, 0xFF91A69A, true);
        wrap.addView(heading);
        LinearLayout row = new LinearLayout(this);
        row.setOrientation(LinearLayout.HORIZONTAL);
        row.setGravity(Gravity.CENTER_VERTICAL);
        row.setPadding(0, dp(8), 0, 0);
        row.addView(legendItem("Lokal", 0xFF2F8056), new LinearLayout.LayoutParams(0, -2, 1));
        row.addView(legendItem("Info", 0xFF3978B8), new LinearLayout.LayoutParams(0, -2, 1));
        row.addView(legendItem("Tertunda", 0xFFD19A28), new LinearLayout.LayoutParams(0, -2, 1));
        row.addView(legendItem("Error", 0xFFC94B45), new LinearLayout.LayoutParams(0, -2, 1));
        wrap.addView(row);
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(-1, -2);
        p.topMargin = dp(8);
        return wrap;
    }

    private View legendItem(String label, int color) {
        LinearLayout item = new LinearLayout(this);
        item.setOrientation(LinearLayout.HORIZONTAL);
        item.setGravity(Gravity.CENTER_VERTICAL);
        TextView dot = text("●", 9, color, true);
        item.addView(dot);
        TextView name = text(" " + label, 9, 0xFFD0DDD4, false);
        item.addView(name);
        return item;
    }

    private TextView sectionTitle(String eyebrow, String title) {
        String heading = (title == null || title.isEmpty()) ? eyebrow : eyebrow + "   /   " + title;
        TextView t = text(heading, 15, 0xFFE6F2EA, true);
        t.setPadding(0, dp(22), 0, dp(8));
        return t;
    }

    private LinearLayout card() {
        LinearLayout c = new LinearLayout(this);
        c.setOrientation(LinearLayout.VERTICAL);
        c.setPadding(dp(13), dp(11), dp(13), dp(11));
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(0xFF111A15);
        bg.setCornerRadius(dp(10));
        bg.setStroke(dp(1), 0xFF263B2E);
        c.setBackground(bg);
        return c;
    }

    private EditText input(String hint) {
        EditText e = new EditText(this);
        e.setSingleLine(false);
        e.setTextSize(14);
        e.setHint(hint);
        e.setPadding(dp(12), dp(9), dp(12), dp(9));
        e.setTextColor(0xFFE6F2EA);
        e.setHintTextColor(0xFF718477);
        e.setBackground(roundBg(0xFF0D1511, 0xFF294334));
        return e;
    }

    private Button button(String label) {
        Button b = new Button(this);
        b.setText(label);
        b.setTextSize(13);
        b.setAllCaps(false);
        b.setTextColor(0xFF07110B);
        b.setBackground(roundBg(0xFF39FF88, 0xFF39FF88));
        return b;
    }

    private GradientDrawable circleOutlineBg(int stroke) {
        GradientDrawable d = new GradientDrawable();
        d.setShape(GradientDrawable.OVAL);
        d.setColor(0xFF000000);
        d.setStroke(dp(1), stroke);
        return d;
    }

    private GradientDrawable roundBg(int fill, int stroke) {
        GradientDrawable d = new GradientDrawable();
        d.setColor(fill);
        d.setCornerRadius(dp(8));
        d.setStroke(dp(1), stroke);
        return d;
    }

    private LinearLayout.LayoutParams fieldParams() {
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(-1, -2);
        p.topMargin = dp(10);
        return p;
    }

    private LinearLayout.LayoutParams buttonParams() {
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(-1, dp(46));
        p.topMargin = dp(8);
        return p;
    }

    private TextView text(String value, int size, int color, boolean bold) {
        TextView t = new TextView(this);
        t.setText(value);
        t.setTextSize(size);
        t.setTextColor(color);
        t.setTypeface(Typeface.SERIF, bold ? Typeface.BOLD : Typeface.NORMAL);
        return t;
    }

    private void saveTask() {
        String value = taskInput.getText().toString().trim();
        if (value.isEmpty()) { taskInput.setError("Tulis tugas terlebih dahulu"); return; }
        long now = System.currentTimeMillis();
        LocalTask task = new LocalTask(UUID.randomUUID().toString(), value, "PENDING_LOCAL", "DEVICE_LOCAL", "NONE", now, now);
        taskInput.setEnabled(false);
        databaseExecutor.execute(() -> {
            database.localTaskDao().insert(task);
            refreshOnUi(true, false);
        });
    }

    private void sendMessage() {
        String value = messageInput.getText().toString().trim();
        if (value.isEmpty() && pendingImageUri == null) {
            messageInput.setError("Tulis pesan atau lampirkan gambar");
            return;
        }
        final String conversationId = currentConversationId;
        final String attachment = pendingImageUri == null ? null : pendingImageUri.toString();
        LocalMessage message = new LocalMessage(
                UUID.randomUUID().toString(), conversationId, "USER",
                value, System.currentTimeMillis(), attachment
        );
        messageInput.setEnabled(false);
        databaseExecutor.execute(() -> {
            database.localMessageDao().insert(message);
            String reply;
            if (attachment != null && value.isEmpty()) {
                reply = "Gambar berhasil disimpan pada percakapan. Analisis isi gambar belum tersedia pada mode offline.";
            } else if (attachment != null) {
                reply = "Gambar dan pesan disimpan. Analisis isi gambar belum tersedia pada mode offline. " +
                        LocalConversationEngine.respond(value, database.localTaskDao().getAll().size());
            } else {
                String normalized = value.trim();
                if (normalized.toLowerCase(java.util.Locale.ROOT).startsWith("buat tugas:")) {
                    String title = normalized.substring("buat tugas:".length()).trim();
                    if (title.isEmpty()) {
                        reply = "Tulis judul tugas setelah perintah. Contoh: buat tugas: belajar Java.";
                    } else {
                        long now = System.currentTimeMillis();
                        database.localTaskDao().insert(new LocalTask(UUID.randomUUID().toString(), title, "PENDING_LOCAL", "DEVICE_LOCAL", "NONE", now, now));
                        reply = "Tugas berhasil disimpan secara lokal: " + title + ". Tugas ini belum dijalankan.";
                    }
                } else {
                    reply = LocalConversationEngine.respond(value, database.localTaskDao().getAll().size());
                }
            }
            LocalMessage response = new LocalMessage(
                    UUID.randomUUID().toString(), conversationId, "ASSISTANT",
                    reply, System.currentTimeMillis()
            );
            database.localMessageDao().insert(response);
            refreshOnUi(false, true);
            runOnUiThread(() -> clearPendingImage());
        });
    }

    private void updateTaskStatus(String taskId, String status) {
        databaseExecutor.execute(() -> {
            database.localTaskDao().updateStatus(taskId, status, System.currentTimeMillis());
            refreshOnUi(false, false);
        });
    }

    private void refreshContent() {
        databaseExecutor.execute(() -> refreshOnUi(false, false));
    }

    private void refreshOnUi(boolean clearTaskInput, boolean clearMessageInput) {
        List<LocalTask> tasks = database.localTaskDao().getAll();
        String activeId = currentConversationId;
        List<LocalMessage> messages = database.localMessageDao().getForConversation(activeId);
        List<String> ids = database.localMessageDao().getConversationIds();
        List<String> titles = new java.util.ArrayList<>();
        for (String id : ids) { String title = database.localMessageDao().getConversationTitle(id); titles.add(title == null || title.trim().isEmpty() ? "Percakapan baru" : title); }
        runOnUiThread(() -> {
            taskInput.setEnabled(true);
            messageInput.setEnabled(true);
            if (clearTaskInput) taskInput.setText("");
            if (clearMessageInput) messageInput.setText("");
            render(tasks, messages);
            renderHistory(ids, titles, activeId);
        });
    }

    private void chooseImage() {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("image/*");
        startActivityForResult(intent, 4102);
    }

    @Override protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == 4102 && resultCode == RESULT_OK && data != null && data.getData() != null) {
            Uri uri = data.getData();
            try {
                getContentResolver().takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION);
                pendingImageUri = uri;
                attachmentLabel.setText("Gambar terlampir");
                attachmentPreview.setVisibility(View.VISIBLE);
            } catch (SecurityException ex) {
                android.widget.Toast.makeText(this, "Akses gambar tidak dapat disimpan.", android.widget.Toast.LENGTH_SHORT).show();
            }
        }
    }

    private void clearPendingImage() {
        pendingImageUri = null;
        if (attachmentPreview != null) attachmentPreview.setVisibility(View.GONE);
    }

    private void renderHistory(List<String> ids, List<String> titles, String activeId) {
        historyList.removeAllViews();
        if (ids.isEmpty()) {
            historyList.addView(text("Belum ada riwayat percakapan.", 11, 0xFF91A69A, false));
            return;
        }
        for (int i = 0; i < ids.size(); i++) {
            final String id = ids.get(i);
            String title = titles.get(i);
            if (title.length() > 34) title = title.substring(0, 34) + "…";
            TextView item = text(title, 13, id.equals(activeId) ? 0xFF39FF88 : 0xFFD5E4DA, false);
            item.setPadding(dp(10), dp(11), dp(8), dp(11));
            item.setOnClickListener(v -> {
                currentConversationId = id;
                getSharedPreferences(PREFS, MODE_PRIVATE).edit().putString(ACTIVE_CONVERSATION, id).apply();
                sidebar.setVisibility(View.GONE);
                refreshContent();
            });
            historyList.addView(item);
        }
    }

    private void render(List<LocalTask> tasks, List<LocalMessage> messages) {
        taskCount.setText("TERSIMPAN  ·  " + tasks.size() + " TUGAS");
        taskList.removeAllViews();
        if (tasks.isEmpty()) taskList.addView(emptyCard("Belum ada tugas lokal."));
        for (LocalTask task : tasks) {
            LinearLayout item = card();
            item.addView(text(task.title, 14, 0xFFE6F2EA, true));
            boolean completed = "COMPLETED_LOCAL".equals(task.status);
            item.addView(text(
                    completed ? "SELESAI LOKAL  ·  NOT EXECUTED" : "MENUNGGU  ·  NOT EXECUTED",
                    9,
                    completed ? 0xFF39FF88 : 0xFFFFC857,
                    true
            ));
            Button statusButton = button(completed ? "Kembalikan ke daftar aktif" : "Tandai selesai");
            statusButton.setTextSize(11);
            statusButton.setOnClickListener(v -> updateTaskStatus(
                    task.id,
                    completed ? "PENDING_LOCAL" : "COMPLETED_LOCAL"
            ));
            LinearLayout.LayoutParams statusParams = new LinearLayout.LayoutParams(-1, dp(42));
            statusParams.topMargin = dp(7);
            item.addView(statusButton, statusParams);
            LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(-1, -2);
            p.bottomMargin = dp(7);
            taskList.addView(item, p);
        }
        messageList.removeAllViews();
        if (messages.isEmpty()) messageList.addView(emptyCard("Belum ada percakapan."));
        for (LocalMessage message : messages) {
            boolean assistant = "ASSISTANT".equals(message.role);
            // Messages are plain text rows, never chat bubbles or cards.
            LinearLayout row = new LinearLayout(this);
            row.setOrientation(LinearLayout.HORIZONTAL);
            row.setBackgroundColor(0x00000000);
            row.setGravity(assistant ? Gravity.START : Gravity.END);

            LinearLayout content = new LinearLayout(this);
            content.setOrientation(LinearLayout.VERTICAL);
            content.setBackgroundColor(0x00000000);
            content.setPadding(0, dp(10), 0, dp(12));
            content.setGravity(assistant ? Gravity.START : Gravity.END);

            TextView role = text(assistant ? "ENCEP" : "KAMU", 10,
                    assistant ? 0xFF2F8056 : 0xFF91A69A, true);
            role.setGravity(assistant ? Gravity.START : Gravity.END);
            content.addView(role);

            TextView body = text(message.content, 15, 0xFFEAF2EE, false);
            body.setTypeface(Typeface.MONOSPACE, Typeface.NORMAL);
            body.setGravity(assistant ? Gravity.START : Gravity.END);
            body.setMaxWidth((int) (getResources().getDisplayMetrics().widthPixels * 0.90f));
            LinearLayout.LayoutParams bodyParams = new LinearLayout.LayoutParams(-2, -2);
            bodyParams.topMargin = dp(8);
            content.addView(body, bodyParams);

            if (message.attachmentUri != null && !message.attachmentUri.isEmpty()) {
                try {
                    ImageView image = new ImageView(this);
                    image.setImageURI(Uri.parse(message.attachmentUri));
                    image.setAdjustViewBounds(true);
                    image.setMaxWidth(dp(230));
                    image.setMaxHeight(dp(230));
                    LinearLayout.LayoutParams imageParams = new LinearLayout.LayoutParams(dp(230), dp(180));
                    imageParams.topMargin = dp(5);
                    content.addView(image, imageParams);
                } catch (RuntimeException ignored) {
                    content.addView(text("Lampiran gambar tidak dapat dibuka.", 11, 0xFFFFC857, false));
                }
            }

            LinearLayout meta = new LinearLayout(this);
            meta.setOrientation(LinearLayout.HORIZONTAL);
            meta.setGravity(Gravity.CENTER_VERTICAL | (assistant ? Gravity.START : Gravity.END));
            TextView time = text(
                    new java.text.SimpleDateFormat("HH:mm", java.util.Locale.getDefault())
                            .format(new java.util.Date(message.createdAt)),
                    10, 0xFF718477, false);
            meta.addView(time);
            if (!assistant) {
                meta.addView(text("   ·   TERKIRIM", 9, 0xFF718477, false));
            }
            LinearLayout.LayoutParams metaParams = new LinearLayout.LayoutParams(-2, -2);
            metaParams.topMargin = dp(5);
            content.addView(meta, metaParams);

            // Give each message the full row so the role label, text and
            // metadata can align consistently to the correct screen edge.
            LinearLayout.LayoutParams contentParams = new LinearLayout.LayoutParams(-1, -2);
            contentParams.leftMargin = assistant ? 0 : dp(24);
            contentParams.rightMargin = assistant ? 0 : 0;
            row.addView(content, contentParams);

            LinearLayout.LayoutParams rowParams = new LinearLayout.LayoutParams(-1, -2);
            rowParams.bottomMargin = dp(12);
            messageList.addView(row, rowParams);
        }
    }

    private View emptyCard(String message) {
        LinearLayout c = card();
        c.addView(text(message, 12, 0xFF91A69A, false));
        return c;
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    @Override protected void onDestroy() {
        super.onDestroy();
        databaseExecutor.shutdown();
    }

    private String getOwnerDisplayName() {
        OwnerAuthSessionStore.Session session = ownerAuthSessionStore == null ? null : ownerAuthSessionStore.readSession();
        return session == null || session.ownerLogin == null || session.ownerLogin.trim().isEmpty() ? "KAMU" : session.ownerLogin;
    }

    private void updateOwnerAuthUi() {
        if (ownerStatus == null || ownerAuthButton == null) return;
        OwnerAuthSessionStore.Session session = ownerAuthSessionStore.readSession();
        boolean authenticated = session != null;
        ownerStatus.setText(authenticated ? "OWNER: " + session.ownerLogin : "BELUM LOGIN");
        ownerAuthButton.setText(authenticated ? "Keluar dari ENCEP" : "Masuk dengan GitHub");
        if (passkeyButton != null) passkeyButton.setText(authenticated ? "Daftarkan Passkey" : "Masuk dengan Passkey");
    }


    private void handleNativePasskeyAction() {
        if (Build.VERSION.SDK_INT < 28) {
            android.widget.Toast.makeText(this, "Passkey memerlukan Android 9 atau lebih baru.", android.widget.Toast.LENGTH_LONG).show();
            return;
        }
        OwnerAuthSessionStore.Session session = ownerAuthSessionStore.readSession();
        if (session == null) startNativePasskeyAuthentication(); else startNativePasskeyRegistration(session);
    }

    private void startNativePasskeyRegistration(OwnerAuthSessionStore.Session session) {
        authExecutor.execute(() -> {
            try {
                JSONObject options = getAuthJson("/auth/native/passkey/register/options", session.accessToken, session.csrfToken);
                runOnUiThread(() -> {
                    try {
                        CredentialManager manager = CredentialManager.create(this);
                        CreatePublicKeyCredentialRequest request = new CreatePublicKeyCredentialRequest(options.toString());
                        manager.createCredentialAsync(this, request, null, getMainExecutor(),
                                new androidx.credentials.CredentialManagerCallback<CreateCredentialResponse, androidx.credentials.exceptions.CreateCredentialException>() {
                            @Override public void onResult(CreateCredentialResponse result) {
                                if (!(result instanceof CreatePublicKeyCredentialResponse)) {
                                    showPasskeyError("Respons pendaftaran Passkey tidak dikenali.");
                                    return;
                                }
                                String responseJson = ((CreatePublicKeyCredentialResponse) result).getRegistrationResponseJson();
                                authExecutor.execute(() -> {
                                    try {
                                        JSONObject payload = new JSONObject(responseJson);
                                        JSONObject verified = postAuthJson("/auth/native/passkey/register/verify", payload,
                                                session.accessToken, session.csrfToken);
                                        runOnUiThread(() -> android.widget.Toast.makeText(MainActivity.this,
                                                verified.optBoolean("verified") ? "Passkey berhasil didaftarkan." : "Pendaftaran Passkey belum terverifikasi.",
                                                android.widget.Toast.LENGTH_LONG).show());
                                    } catch (Exception error) {
                                        runOnUiThread(() -> showPasskeyError("Verifikasi pendaftaran Passkey gagal."));
                                    }
                                });
                            }
                            @Override public void onError(androidx.credentials.exceptions.CreateCredentialException error) {
                                showPasskeyError("Pendaftaran Passkey dibatalkan atau tidak tersedia.");
                            }
                        });
                    } catch (Exception error) {
                        showPasskeyError("Passkey tidak dapat dimulai pada perangkat ini.");
                    }
                });
            } catch (Exception error) {
                runOnUiThread(() -> showPasskeyError("Tidak dapat mengambil opsi pendaftaran Passkey."));
            }
        });
    }

    private void startNativePasskeyAuthentication() {
        authExecutor.execute(() -> {
            try {
                JSONObject options = getAuthJson("/auth/native/passkey/auth/options", null, null);
                runOnUiThread(() -> {
                    try {
                        CredentialManager manager = CredentialManager.create(this);
                        GetPublicKeyCredentialOption option = new GetPublicKeyCredentialOption(options.toString(), null, java.util.Collections.emptySet());
                        GetCredentialRequest request = new GetCredentialRequest.Builder()
                                .addCredentialOption(option).build();
                        manager.getCredentialAsync(this, request, null, getMainExecutor(),
                                new androidx.credentials.CredentialManagerCallback<GetCredentialResponse, GetCredentialException>() {
                            @Override public void onResult(GetCredentialResponse result) {
                                if (!(result.getCredential() instanceof PublicKeyCredential)) {
                                    showPasskeyError("Kredensial Passkey tidak dikenali.");
                                    return;
                                }
                                String responseJson = ((PublicKeyCredential) result.getCredential()).getAuthenticationResponseJson();
                                authExecutor.execute(() -> {
                                    try {
                                        JSONObject payload = new JSONObject(responseJson);
                                        JSONObject verified = postAuthJson("/auth/native/passkey/auth/verify", payload, null, null);
                                        if (!verified.optBoolean("verified")) throw new java.io.IOException("Passkey verification failed");
                                        JSONObject owner = verified.getJSONObject("owner");
                                        ownerAuthSessionStore.saveSession(verified.getString("accessToken"),
                                                verified.getString("csrfToken"), owner.getString("providerLogin"));
                                        runOnUiThread(() -> {
                                            updateOwnerAuthUi();
                                            refreshContent();
                                            android.widget.Toast.makeText(MainActivity.this, "Login Passkey berhasil.", android.widget.Toast.LENGTH_SHORT).show();
                                        });
                                    } catch (Exception error) {
                                        runOnUiThread(() -> showPasskeyError("Verifikasi login Passkey gagal."));
                                    }
                                });
                            }
                            @Override public void onError(GetCredentialException error) {
                                showPasskeyError("Login Passkey dibatalkan atau tidak tersedia.");
                            }
                        });
                    } catch (Exception error) {
                        showPasskeyError("Passkey tidak dapat dimulai pada perangkat ini.");
                    }
                });
            } catch (Exception error) {
                runOnUiThread(() -> showPasskeyError("Tidak dapat mengambil opsi login Passkey."));
            }
        });
    }

    private JSONObject getAuthJson(String path, String token, String csrf) throws Exception {
        HttpURLConnection connection = openAuthConnection(path, "GET", token, csrf);
        try { return readAuthResponse(connection); }
        finally { connection.disconnect(); }
    }

    private void showPasskeyError(String message) {
        android.widget.Toast.makeText(this, message, android.widget.Toast.LENGTH_LONG).show();
    }

    private void handleOwnerAuthAction() {
        if (ownerAuthSessionStore.readSession() == null) startGithubLogin(); else logoutOwner();
    }

    private void startGithubLogin() {
        try {
            byte[] random = new byte[32];
            new SecureRandom().nextBytes(random);
            String verifier = Base64.encodeToString(random, Base64.URL_SAFE | Base64.NO_WRAP | Base64.NO_PADDING);
            String challenge = Base64.encodeToString(MessageDigest.getInstance("SHA-256").digest(verifier.getBytes(java.nio.charset.StandardCharsets.US_ASCII)), Base64.URL_SAFE | Base64.NO_WRAP | Base64.NO_PADDING);
            ownerAuthSessionStore.savePendingVerifier(verifier);
            Uri start = Uri.parse(BuildConfig.ENCEP_AUTH_BASE_URL + "/auth/native/github/start").buildUpon().appendQueryParameter("code_challenge", challenge).build();
            startActivity(new Intent(Intent.ACTION_VIEW, start));
        } catch (Exception error) {
            android.widget.Toast.makeText(this, "Login GitHub tidak dapat dimulai.", android.widget.Toast.LENGTH_LONG).show();
        }
    }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleAuthCallback(intent);
    }

    private void handleAuthCallback(Intent intent) {
        if (intent == null || intent.getData() == null) return;
        Uri callback = intent.getData();
        if (!"encep".equals(callback.getScheme()) || !"auth".equals(callback.getHost()) || !"/callback".equals(callback.getPath())) return;
        String code = callback.getQueryParameter("code");
        String verifier = ownerAuthSessionStore.readPendingVerifier();
        ownerAuthSessionStore.clearPendingVerifier();
        if (code == null || verifier == null) {
            android.widget.Toast.makeText(this, "Sesi login tidak lengkap. Silakan coba lagi.", android.widget.Toast.LENGTH_LONG).show();
            return;
        }
        authExecutor.execute(() -> {
            try {
                JSONObject payload = new JSONObject(); payload.put("code", code); payload.put("codeVerifier", verifier);
                JSONObject result = postAuthJson("/auth/native/exchange", payload, null, null);
                JSONObject owner = result.getJSONObject("owner");
                ownerAuthSessionStore.saveSession(result.getString("accessToken"), result.getString("csrfToken"), owner.getString("providerLogin"));
                runOnUiThread(() -> { updateOwnerAuthUi(); refreshContent(); android.widget.Toast.makeText(this, "Login ENCEP berhasil.", android.widget.Toast.LENGTH_SHORT).show(); });
            } catch (Exception error) {
                runOnUiThread(() -> android.widget.Toast.makeText(this, "Verifikasi login ENCEP gagal. Silakan coba kembali.", android.widget.Toast.LENGTH_LONG).show());
            }
        });
    }

    private void verifyStoredOwnerSession() {
        OwnerAuthSessionStore.Session session = ownerAuthSessionStore.readSession();
        if (session == null) return;
        authExecutor.execute(() -> {
            try {
                HttpURLConnection connection = openAuthConnection("/auth/native/me", "GET", session.accessToken, null);
                int status = connection.getResponseCode();
                if (status == 401) ownerAuthSessionStore.clearSession();
                else if (status == 200) { JSONObject response = readAuthResponse(connection); ownerAuthSessionStore.saveSession(session.accessToken, session.csrfToken, response.getJSONObject("owner").getString("providerLogin")); }
                connection.disconnect();
                runOnUiThread(() -> { updateOwnerAuthUi(); refreshContent(); });
            } catch (Exception ignored) { /* Retain encrypted session during temporary network failures. */ }
        });
    }

    private void logoutOwner() {
        OwnerAuthSessionStore.Session session = ownerAuthSessionStore.readSession();
        if (session == null) { updateOwnerAuthUi(); return; }
        authExecutor.execute(() -> {
            try {
                JSONObject response = postAuthJson("/auth/native/logout", new JSONObject(), session.accessToken, session.csrfToken);
                if (!response.optBoolean("authenticated", true)) {
                    ownerAuthSessionStore.clearSession();
                    runOnUiThread(() -> { updateOwnerAuthUi(); refreshContent(); android.widget.Toast.makeText(this, "Logout berhasil.", android.widget.Toast.LENGTH_SHORT).show(); });
                }
            } catch (Exception error) {
                runOnUiThread(() -> android.widget.Toast.makeText(this, "Logout gagal karena koneksi tidak tersedia.", android.widget.Toast.LENGTH_LONG).show());
            }
        });
    }

    private JSONObject postAuthJson(String path, JSONObject payload, String token, String csrf) throws Exception {
        HttpURLConnection connection = openAuthConnection(path, "POST", token, csrf);
        connection.setDoOutput(true); connection.setRequestProperty("Content-Type", "application/json; charset=utf-8");
        try (OutputStream output = connection.getOutputStream()) { output.write(payload.toString().getBytes(java.nio.charset.StandardCharsets.UTF_8)); }
        JSONObject response = readAuthResponse(connection); connection.disconnect(); return response;
    }

    private HttpURLConnection openAuthConnection(String path, String method, String token, String csrf) throws Exception {
        HttpURLConnection connection = (HttpURLConnection) new URL(BuildConfig.ENCEP_AUTH_BASE_URL + path).openConnection();
        connection.setRequestMethod(method); connection.setConnectTimeout(15000); connection.setReadTimeout(15000);
        connection.setRequestProperty("Accept", "application/json");
        if (token != null) connection.setRequestProperty("Authorization", "Bearer " + token);
        if (csrf != null) connection.setRequestProperty("X-ENCEP-CSRF", csrf);
        return connection;
    }

    private JSONObject readAuthResponse(HttpURLConnection connection) throws Exception {
        int status = connection.getResponseCode();
        java.io.InputStream stream = status >= 200 && status < 300 ? connection.getInputStream() : connection.getErrorStream();
        if (stream == null) throw new java.io.IOException("Empty authentication response");
        StringBuilder body = new StringBuilder();
        try (BufferedReader reader = new BufferedReader(new InputStreamReader(stream, java.nio.charset.StandardCharsets.UTF_8))) { String line; while ((line = reader.readLine()) != null) body.append(line); }
        JSONObject result = new JSONObject(body.toString());
        if (status < 200 || status >= 300) throw new java.io.IOException(result.optString("error", "Authentication request failed"));
        return result;
    }
    @Override protected void onDestroy() {
        super.onDestroy();
        databaseExecutor.shutdown();
        authExecutor.shutdown();
    }
}