package com.encep.app;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.graphics.Typeface;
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

    @Override protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        database = EncepDatabase.getInstance(this);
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

        ScrollView scroll = new ScrollView(this);
        scroll.setFillViewport(true);
        scroll.setClipToPadding(false);
        LinearLayout body = new LinearLayout(this);
        body.setOrientation(LinearLayout.VERTICAL);
        body.setPadding(0, dp(10), 0, dp(12));
        body.setBackgroundColor(0xFF000000);
        scroll.addView(body, new ScrollView.LayoutParams(-1, -2));

        LinearLayout header = new LinearLayout(this);
        header.setGravity(Gravity.CENTER_VERTICAL);
        Button menu = button("☰");
        menu.setTextSize(19);
        menu.setMinWidth(dp(46));
        menu.setPadding(dp(8), 0, dp(8), 0);
        header.addView(menu, new LinearLayout.LayoutParams(dp(48), dp(42)));
        ImageView mark = new ImageView(this);
        mark.setImageResource(R.drawable.encep_logo);
        mark.setScaleType(ImageView.ScaleType.FIT_CENTER);
        mark.setContentDescription("Logo ENCEP");
        LinearLayout.LayoutParams markP = new LinearLayout.LayoutParams(dp(38), dp(38));
        markP.leftMargin = dp(9);
        header.addView(mark, markP);
        TextView brand = text("ENCEP", 20, 0xFF39FF88, true);
        LinearLayout.LayoutParams brandP = new LinearLayout.LayoutParams(-2, -2);
        brandP.leftMargin = dp(7);
        header.addView(brand, brandP);
        TextView mode = text("OFFLINE NODE", 9, 0xFF7D9286, false);
        mode.setPadding(dp(9), 0, 0, 0);
        header.addView(mode);
        screen.addView(header);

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

        Button newChat = button("＋  Percakapan Baru");
        sidebar.addView(newChat, buttonParams());
        newChat.setOnClickListener(v -> {
            currentConversationId = UUID.randomUUID().toString();
            getSharedPreferences(PREFS, MODE_PRIVATE).edit().putString(ACTIVE_CONVERSATION, currentConversationId).apply();
            sidebar.setVisibility(View.GONE);
            menu.setText("☰");
            refreshContent();
        });

        sidebar.addView(sectionTitle("MENU UTAMA", ""));
        sidebar.addView(sidebarItem("▣  Percakapan", () -> {
            sidebar.setVisibility(View.GONE);
            menu.setText("☰");
        }));
        sidebar.addView(sidebarItem("▤  Workspace", () -> {
            sidebar.setVisibility(View.GONE);
            menu.setText("☰");
            scroll.post(() -> scroll.smoothScrollTo(0, taskInput.getTop() + sidebar.getTop()));
        }));
        sidebar.addView(sidebarItem("✓  Tugas", () -> {
            sidebar.setVisibility(View.GONE);
            menu.setText("☰");
            scroll.post(() -> scroll.smoothScrollTo(0, taskInput.getTop()));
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
        screen.addView(scroll, bodyScrollParams);

        body.addView(sectionTitle("COMMUNICATION", ""));
        body.addView(text("Percakapan langsung dengan ENCEP · lokal/offline.", 11, 0xFF91A69A, false));
        messageList = new LinearLayout(this);
        messageList.setOrientation(LinearLayout.VERTICAL);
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

        // Unified composer: attachment and send controls sit inside the input shell.
        LinearLayout composer = new LinearLayout(this);
        composer.setOrientation(LinearLayout.HORIZONTAL);
        composer.setGravity(Gravity.CENTER_VERTICAL);
        composer.setPadding(dp(4), dp(3), dp(4), dp(3));
        composer.setBackground(roundBg(0xFF0D1511, 0xFF294334));

        Button attachImage = button("＋");
        attachImage.setContentDescription("Lampirkan gambar");
        attachImage.setMinWidth(0);
        attachImage.setPadding(0, 0, 0, 0);
        LinearLayout.LayoutParams attachP = new LinearLayout.LayoutParams(dp(40), dp(40));
        composer.addView(attachImage, attachP);
        attachImage.setOnClickListener(v -> chooseImage());

        messageInput = input("Ketik pesan untuk ENCEP...");
        messageInput.setMinLines(1);
        messageInput.setMaxLines(5);
        messageInput.setBackgroundColor(android.graphics.Color.TRANSPARENT);
        messageInput.setPadding(dp(9), dp(7), dp(9), dp(7));
        LinearLayout.LayoutParams inputP = new LinearLayout.LayoutParams(0, -2, 1);
        inputP.leftMargin = dp(4);
        inputP.rightMargin = dp(4);
        composer.addView(messageInput, inputP);

        Button sendMessageButton = button("➤");
        sendMessageButton.setContentDescription("Kirim pesan");
        sendMessageButton.setMinWidth(0);
        sendMessageButton.setPadding(0, 0, 0, 0);
        composer.addView(sendMessageButton, new LinearLayout.LayoutParams(dp(40), dp(40)));
        sendMessageButton.setOnClickListener(v -> sendMessage());
        screen.addView(composer);

        TextView footer = text("ENCEP  /  OFFLINE-FIRST NODE", 9, 0xFF718477, true);
        footer.setGravity(Gravity.CENTER);
        footer.setPadding(0, dp(20), 0, 0);
        body.addView(footer);
        return screen;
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
        if (bold) t.setTypeface(Typeface.DEFAULT, Typeface.BOLD);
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
            List<SmartIntelligenceContract.ContextItem> conversationContext =
                    buildConversationContext(conversationId, message.id);
            if (attachment != null && value.isEmpty()) {
                reply = "Gambar berhasil disimpan pada percakapan. Analisis isi gambar belum tersedia pada mode offline.";
            } else if (attachment != null) {
                reply = "Gambar dan pesan disimpan. Analisis isi gambar belum tersedia pada mode offline. " +
                        LocalConversationEngine.respond(value, database.localTaskDao().getAll().size(), conversationContext);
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
                    reply = LocalConversationEngine.respond(value,
                            database.localTaskDao().getAll().size(), conversationContext);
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


    private List<SmartIntelligenceContract.ContextItem> buildConversationContext(
            String conversationId, String currentMessageId) {
        List<SmartIntelligenceContract.ContextItem> context = new java.util.ArrayList<>();
        // Keep a bounded rolling window; do not load or persist a separate memory store.
        List<LocalMessage> recent = database.localMessageDao()
                .getRecentPreviousMessages(conversationId, currentMessageId);
        java.util.Collections.reverse(recent);
        int remaining = 2000;
        for (LocalMessage previous : recent) {
            if (previous == null || previous.content == null || previous.content.trim().isEmpty()
                    || remaining <= 0) continue;
            String role = "ASSISTANT".equals(previous.role) ? "ENCEP: " : "Pengguna: ";
            String content = role + previous.content.trim();
            if (content.length() > Math.min(500, remaining)) {
                content = content.substring(0, Math.min(500, remaining));
            }
            context.add(new SmartIntelligenceContract.ContextItem(content,
                    SmartIntelligenceContract.ContextSource.CONVERSATION, true));
            remaining -= content.length();
        }
        return context;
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
            // Bubble-free transcript: ENCEP on the left, user messages on the right.
            LinearLayout entry = new LinearLayout(this);
            entry.setOrientation(LinearLayout.VERTICAL);
            entry.setGravity(assistant ? Gravity.START : Gravity.END);
            entry.setPadding(dp(2), dp(4), dp(2), dp(4));

            TextView speaker = text(assistant ? "ENCEP" : "KAMU",
                    10, assistant ? 0xFF39FF88 : 0xFF8FA99A, true);
            speaker.setLetterSpacing(0.08f);
            speaker.setGravity(assistant ? Gravity.START : Gravity.END);
            entry.addView(speaker, new LinearLayout.LayoutParams(-1, -2));

            TextView body = text(message.content == null ? "" : message.content,
                    14, 0xFFEAF2EE, false);
            body.setGravity(assistant ? Gravity.START : Gravity.END);
            body.setSingleLine(false);
            body.setHorizontallyScrolling(false);
            body.setEllipsize(null);
            body.setMaxLines(Integer.MAX_VALUE);
            body.setIncludeFontPadding(true);
            int maxTextWidth = (int) (getResources().getDisplayMetrics().widthPixels * 0.84f);
            body.setMaxWidth(Math.max(dp(100), maxTextWidth));
            LinearLayout.LayoutParams bodyParams = new LinearLayout.LayoutParams(
                    assistant ? -1 : -2, -2);
            bodyParams.topMargin = dp(3);
            entry.addView(body, bodyParams);

            if (message.attachmentUri != null && !message.attachmentUri.isEmpty()) {
                try {
                    ImageView image = new ImageView(this);
                    image.setImageURI(Uri.parse(message.attachmentUri));
                    image.setAdjustViewBounds(true);
                    image.setMaxWidth(dp(230));
                    image.setMaxHeight(dp(230));
                    LinearLayout.LayoutParams imageParams = new LinearLayout.LayoutParams(dp(230), dp(180));
                    imageParams.topMargin = dp(7);
                    entry.addView(image, imageParams);
                } catch (RuntimeException ignored) {
                    TextView attachmentError = text("Lampiran gambar tidak dapat dibuka.", 11, 0xFFFFC857, false);
                    attachmentError.setGravity(assistant ? Gravity.START : Gravity.END);
                    entry.addView(attachmentError);
                }
            }

            LinearLayout meta = new LinearLayout(this);
            meta.setOrientation(LinearLayout.HORIZONTAL);
            meta.setGravity(assistant ? Gravity.START : Gravity.END);
            TextView time = text(
                    new java.text.SimpleDateFormat("HH:mm", java.util.Locale.getDefault())
                            .format(new java.util.Date(message.createdAt)),
                    10, 0xFF718477, false
            );
            meta.addView(time);
            if (!assistant) meta.addView(text("  ·  TERKIRIM", 9, 0xFF718477, true));
            LinearLayout.LayoutParams metaParams = new LinearLayout.LayoutParams(-1, -2);
            metaParams.topMargin = dp(3);
            entry.addView(meta, metaParams);

            LinearLayout.LayoutParams entryParams = new LinearLayout.LayoutParams(-1, -2);
            entryParams.bottomMargin = dp(13);
            messageList.addView(entry, entryParams);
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
}
