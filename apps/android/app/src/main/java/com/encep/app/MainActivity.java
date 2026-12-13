package com.encep.app;

import android.app.Activity;
import android.graphics.Typeface;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.graphics.drawable.GradientDrawable;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class MainActivity extends Activity {
    private static final String LOCAL_CONVERSATION_ID = "local-default";
    private final ExecutorService databaseExecutor = Executors.newSingleThreadExecutor();
    private EncepDatabase database;
    private LinearLayout taskList, messageList;
    private EditText taskInput, messageInput;
    private TextView taskCount;

    @Override protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        database = EncepDatabase.getInstance(this);
        setContentView(buildScreen());
        refreshContent();
    }

    private LinearLayout sidebar;

    private View buildScreen() {
        ScrollView scroll = new ScrollView(this);
        scroll.setFillViewport(true);
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setPadding(dp(16), dp(12), dp(16), dp(20));
        root.setBackgroundColor(0xFF000000);
        scroll.addView(root);

        LinearLayout header = new LinearLayout(this);
        header.setGravity(Gravity.CENTER_VERTICAL);
        Button menu = button("☰");
        menu.setTextSize(19);
        menu.setMinWidth(dp(46));
        menu.setPadding(dp(8), 0, dp(8), 0);
        header.addView(menu, new LinearLayout.LayoutParams(dp(48), dp(42)));
        TextView mark = text("⬡", 25, 0xFF39FF88, true);
        LinearLayout.LayoutParams markP = new LinearLayout.LayoutParams(-2, -2);
        markP.leftMargin = dp(10);
        header.addView(mark, markP);
        TextView brand = text("ENCEP", 20, 0xFF39FF88, true);
        LinearLayout.LayoutParams brandP = new LinearLayout.LayoutParams(-2, -2);
        brandP.leftMargin = dp(7);
        header.addView(brand, brandP);
        TextView mode = text("OFFLINE NODE", 9, 0xFF7D9286, false);
        mode.setPadding(dp(9), 0, 0, 0);
        header.addView(mode);
        root.addView(header);

        sidebar = new LinearLayout(this);
        sidebar.setOrientation(LinearLayout.VERTICAL);
        sidebar.setVisibility(View.GONE);
        LinearLayout.LayoutParams sidebarP = new LinearLayout.LayoutParams(-1, -2);
        sidebarP.topMargin = dp(10);
        root.addView(sidebar, sidebarP);
        menu.setOnClickListener(v -> {
            boolean open = sidebar.getVisibility() != View.VISIBLE;
            sidebar.setVisibility(open ? View.VISIBLE : View.GONE);
            menu.setText(open ? "✕" : "☰");
            menu.setContentDescription(open ? "Tutup menu" : "Buka menu");
        });

        LinearLayout status = card();
        status.setOrientation(LinearLayout.HORIZONTAL);
        status.setGravity(Gravity.CENTER_VERTICAL);
        status.addView(text("●", 10, 0xFF39FF88, true));
        status.addView(text("  SYSTEM ONLINE LOCALLY  ·  DATA ON DEVICE", 10, 0xFF39FF88, true));
        sidebar.addView(status, new LinearLayout.LayoutParams(-1, dp(42)));
        sidebar.addView(buildLegend());

        LinearLayout stats = new LinearLayout(this);
        stats.setOrientation(LinearLayout.HORIZONTAL);
        stats.addView(statCard("TUGAS", "Lokal", "Disimpan di HP", 0xFF2F8056), new LinearLayout.LayoutParams(0, dp(82), 1));
        LinearLayout.LayoutParams second = new LinearLayout.LayoutParams(0, dp(82), 1);
        second.leftMargin = dp(8);
        stats.addView(statCard("KONEKSI", "Offline", "Tidak perlu server", 0xFF2F8056), second);
        LinearLayout.LayoutParams statsP = new LinearLayout.LayoutParams(-1, -2);
        statsP.topMargin = dp(8);
        sidebar.addView(stats, statsP);
        sidebar.addView(buildCeaPanel());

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

        root.addView(sectionTitle("COMMUNICATION", ""));
        root.addView(text("Pusat komunikasi lokal · dapat digunakan offline.", 11, 0xFF91A69A, false));
        messageList = new LinearLayout(this);
        messageList.setOrientation(LinearLayout.VERTICAL);
        LinearLayout.LayoutParams listP = new LinearLayout.LayoutParams(-1, -2);
        listP.topMargin = dp(12);
        root.addView(messageList, listP);
        messageInput = input("Ketik pesan untuk ENCEP...");
        messageInput.setMinLines(2);
        messageInput.setMaxLines(5);
        LinearLayout.LayoutParams inputP = fieldParams();
        inputP.topMargin = dp(12);
        root.addView(messageInput, inputP);
        Button sendMessage = button("Kirim pesan  ➤");
        LinearLayout.LayoutParams sendP = buttonParams();
        sendP.height = dp(50);
        sendP.topMargin = dp(9);
        root.addView(sendMessage, sendP);
        sendMessage.setOnClickListener(v -> sendMessage());

        TextView footer = text("ENCEP  /  OFFLINE-FIRST NODE", 9, 0xFF718477, true);
        footer.setGravity(Gravity.CENTER);
        footer.setPadding(0, dp(20), 0, 0);
        root.addView(footer);
        return scroll;
    }

    private View buildCeaPanel() {
        LinearLayout section = card();
        section.setOrientation(LinearLayout.VERTICAL);
        LinearLayout heading = new LinearLayout(this);
        heading.setGravity(Gravity.CENTER_VERTICAL);
        heading.addView(text("CEA  /  CHIEF EXECUTIVE AGENT", 13, 0xFF39FF88, true));
        section.addView(heading);
        section.addView(text("Pusat orkestrasi ENCEP dan katalog 20 spesialis.", 11, 0xFF91A69A, false));
        section.addView(text("STATUS: BELUM TERHUBUNG  ·  LOCAL INTERFACE ONLY", 9, 0xFFFFC857, true));
        Button rosterToggle = button("Lihat 20 spesialis");
        rosterToggle.setTextSize(11);
        LinearLayout.LayoutParams toggleParams = new LinearLayout.LayoutParams(-1, dp(40));
        toggleParams.topMargin = dp(8);
        section.addView(rosterToggle, toggleParams);
        LinearLayout roster = new LinearLayout(this);
        roster.setOrientation(LinearLayout.VERTICAL);
        roster.setVisibility(View.GONE);
        String[] specialists = {
                "GitHub Repos Owner", "Backend Engineer", "Frontend Engineer", "App Developer",
                "Product Manager", "UX Designer", "QA Tester", "Automation QA Tester",
                "Load Tester", "SRE Engineer", "Infra Engineer", "DBA Engineer",
                "Platform Engineer", "DevOps Engineer", "NOC Engineer", "Operations Engineer",
                "Projects Manager", "Security Engineer", "Code Review Engineer", "Technical Architect"
        };
        for (String specialist : specialists) {
            TextView role = text("•  " + specialist + "  /  CATALOG ONLY", 11, 0xFFD0DDD4, false);
            role.setPadding(dp(4), dp(5), 0, dp(5));
            roster.addView(role);
        }
        roster.addView(text("Daftar peran ini berasal dari katalog proyek. Agen belum aktif di HP dan belum menerima tugas.", 10, 0xFF718477, false));
        section.addView(roster);
        rosterToggle.setOnClickListener(v -> {
            boolean show = roster.getVisibility() != View.VISIBLE;
            roster.setVisibility(show ? View.VISIBLE : View.GONE);
            rosterToggle.setText(show ? "Sembunyikan spesialis" : "Lihat 20 spesialis");
        });
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(-1, -2);
        p.topMargin = dp(14);
        return section;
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
        if (value.isEmpty()) { messageInput.setError("Tulis pesan terlebih dahulu"); return; }
        LocalMessage message = new LocalMessage(UUID.randomUUID().toString(), LOCAL_CONVERSATION_ID, "USER", value, System.currentTimeMillis());
        messageInput.setEnabled(false);
        databaseExecutor.execute(() -> {
            database.localMessageDao().insert(message);
            String reply;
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
            LocalMessage response = new LocalMessage(UUID.randomUUID().toString(), LOCAL_CONVERSATION_ID, "ASSISTANT", reply, System.currentTimeMillis());
            database.localMessageDao().insert(response);
            refreshOnUi(false, true);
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
        List<LocalMessage> messages = database.localMessageDao().getForConversation(LOCAL_CONVERSATION_ID);
        runOnUiThread(() -> {
            taskInput.setEnabled(true);
            messageInput.setEnabled(true);
            if (clearTaskInput) taskInput.setText("");
            if (clearMessageInput) messageInput.setText("");
            render(tasks, messages);
        });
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
            LinearLayout row = new LinearLayout(this);
            row.setOrientation(LinearLayout.HORIZONTAL);
            row.setGravity(assistant ? Gravity.START : Gravity.END);

            // WhatsApp-inspired conversation bubbles: assistant left/dark,
            // user right/green. The message body contains only the value.
            LinearLayout bubble = new LinearLayout(this);
            bubble.setOrientation(LinearLayout.VERTICAL);
            bubble.setPadding(dp(13), dp(9), dp(11), dp(6));
            bubble.setBackground(bubbleBg(
                    assistant ? 0xFF202C33 : 0xFF075E46,
                    assistant
            ));

            TextView body = text(message.content, 14, 0xFFEAF2EE, false);
            body.setGravity(Gravity.START);
            body.setMaxWidth((int) (getResources().getDisplayMetrics().widthPixels * 0.76f));
            bubble.addView(body);

            LinearLayout meta = new LinearLayout(this);
            meta.setOrientation(LinearLayout.HORIZONTAL);
            meta.setGravity(Gravity.CENTER_VERTICAL | Gravity.END);
            TextView time = text(
                    new java.text.SimpleDateFormat("HH:mm", java.util.Locale.getDefault())
                            .format(new java.util.Date(message.createdAt)),
                    10,
                    assistant ? 0xFF9AA8AE : 0xFFB6D6CA,
                    false
            );
            meta.addView(time);
            if (!assistant) {
                TextView checks = text("  ✓✓", 10, 0xFF53BDEB, true);
                meta.addView(checks);
            }
            LinearLayout.LayoutParams metaParams = new LinearLayout.LayoutParams(-2, -2);
            metaParams.topMargin = dp(2);
            bubble.addView(meta, metaParams);

            LinearLayout.LayoutParams bubbleParams = new LinearLayout.LayoutParams(-2, -2);
            bubbleParams.width = -2;
            bubbleParams.leftMargin = assistant ? 0 : dp(42);
            bubbleParams.rightMargin = assistant ? dp(42) : 0;
            row.addView(bubble, bubbleParams);

            LinearLayout.LayoutParams rowParams = new LinearLayout.LayoutParams(-1, -2);
            rowParams.bottomMargin = dp(7);
            messageList.addView(row, rowParams);
        }
    }

    private GradientDrawable bubbleBg(int color, boolean incoming) {
        GradientDrawable d = new GradientDrawable();
        float large = dp(18);
        float small = dp(5);
        // Slightly tighter upper corner gives each side a subtle chat tail cue.
        if (incoming) {
            d.setCornerRadii(new float[] {
                    small, small, large, large, large, large, large, large
            });
        } else {
            d.setCornerRadii(new float[] {
                    large, large, small, small, large, large, large, large
            });
        }
        d.setColor(color);
        return d;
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
