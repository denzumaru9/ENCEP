package com.aicomp.app;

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
    private TextView taskCount, messageCount;

    @Override protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        database = EncepDatabase.getInstance(this);
        setContentView(buildScreen());
        refreshContent();
    }

    private View buildScreen() {
        ScrollView scroll = new ScrollView(this);
        scroll.setFillViewport(true);
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setPadding(dp(18), dp(16), dp(18), dp(24));
        root.setBackgroundColor(0xFFF4F5F3);
        scroll.addView(root);

        LinearLayout header = new LinearLayout(this);
        header.setGravity(Gravity.CENTER_VERTICAL);
        TextView mark = new TextView(this);
        mark.setText("⬡");
        mark.setTextSize(27);
        mark.setTextColor(0xFF151A17);
        header.addView(mark);
        TextView brand = text("ENCEP", 21, 0xFF151A17, true);
        LinearLayout.LayoutParams brandP = new LinearLayout.LayoutParams(-2, -2);
        brandP.leftMargin = dp(9);
        header.addView(brand, brandP);
        TextView mode = text("AI COMPANY OPERATING SYSTEM", 9, 0xFF656D76, false);
        mode.setPadding(dp(10), 0, 0, 0);
        header.addView(mode);
        root.addView(header);

        LinearLayout status = card();
        status.setOrientation(LinearLayout.HORIZONTAL);
        status.setGravity(Gravity.CENTER_VERTICAL);
        TextView dot = text("●", 10, 0xFF16A34A, true);
        status.addView(dot);
        TextView statusLabel = text("  MODE LOKAL  ·  DATA TERSIMPAN DI PERANGKAT", 10, 0xFF16A34A, true);
        status.addView(statusLabel);
        LinearLayout.LayoutParams statusP = new LinearLayout.LayoutParams(-1, dp(42));
        statusP.topMargin = dp(14);
        root.addView(status, statusP);
        root.addView(buildLegend());

        TextView welcome = text("Command Center", 22, 0xFF1F2328, true);
        welcome.setPadding(0, dp(20), 0, dp(3));
        root.addView(welcome);
        root.addView(text("Ruang kendali ENCEP · siap bekerja secara lokal", 12, 0xFF656D76, false));

        LinearLayout stats = new LinearLayout(this);
        stats.setOrientation(LinearLayout.HORIZONTAL);
        stats.addView(statCard("TUGAS", "Lokal", "Disimpan di HP", 0xFF2F8056), new LinearLayout.LayoutParams(0, dp(86), 1));
        LinearLayout.LayoutParams second = new LinearLayout.LayoutParams(0, dp(86), 1);
        second.leftMargin = dp(9);
        stats.addView(statCard("KONEKSI", "Offline", "Tidak perlu server", 0xFF2F8056), second);
        LinearLayout.LayoutParams statsP = new LinearLayout.LayoutParams(-1, -2);
        statsP.topMargin = dp(14);
        root.addView(stats, statsP);

        root.addView(sectionTitle("WORKSPACE", "Daftar tugas"));
        root.addView(text("Simpan pekerjaan untuk dikerjakan nanti. Penyimpanan lokal tidak menjalankan AI atau pekerjaan jarak jauh.", 12, 0xFF656D76, false));
        taskInput = input("Tulis tugas baru...");
        root.addView(taskInput, fieldParams());
        Button addTask = button("＋  Simpan tugas");
        root.addView(addTask, buttonParams());
        addTask.setOnClickListener(v -> saveTask());

        taskCount = text("TERSIMPAN", 10, 0xFF656D76, true);
        taskCount.setPadding(0, dp(14), 0, dp(6));
        root.addView(taskCount);
        taskList = new LinearLayout(this);
        taskList.setOrientation(LinearLayout.VERTICAL);
        root.addView(taskList);

        root.addView(sectionTitle("COMMUNICATION", "Percakapan lokal"));
        root.addView(text("Catatan tersimpan di perangkat. Balasan AI belum diaktifkan pada tahap ini.", 12, 0xFF656D76, false));
        messageList = new LinearLayout(this);
        messageList.setOrientation(LinearLayout.VERTICAL);
        LinearLayout.LayoutParams listP = new LinearLayout.LayoutParams(-1, -2);
        listP.topMargin = dp(8);
        root.addView(messageList, listP);
        messageInput = input("Tulis pesan atau catatan...");
        messageInput.setMinLines(1);
        messageInput.setMaxLines(3);
        root.addView(messageInput, fieldParams());
        Button saveMessage = button("Simpan catatan");
        root.addView(saveMessage, buttonParams());
        saveMessage.setOnClickListener(v -> saveMessage());

        TextView footer = text("ENCEP  ·  OFFLINE-FIRST MOBILE", 9, 0xFF8A929E, true);
        footer.setGravity(Gravity.CENTER);
        footer.setPadding(0, dp(22), 0, 0);
        root.addView(footer);
        return scroll;
    }

    private LinearLayout statCard(String label, String value, String detail, int accent) {
        LinearLayout c = card();
        c.setOrientation(LinearLayout.VERTICAL);
        c.addView(text(label, 9, 0xFF656D76, true));
        c.addView(text(value, 19, accent, true));
        c.addView(text(detail, 10, 0xFF656D76, false));
        return c;
    }

    private View buildLegend() {
        LinearLayout wrap = card();
        wrap.setOrientation(LinearLayout.VERTICAL);
        TextView heading = text("KETERANGAN WARNA", 9, 0xFF707873, true);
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
        TextView name = text(" " + label, 9, 0xFF454D48, false);
        item.addView(name);
        return item;
    }

    private TextView sectionTitle(String eyebrow, String title) {
        TextView t = text(eyebrow + "   /   " + title, 16, 0xFF1F2328, true);
        t.setPadding(0, dp(22), 0, dp(8));
        return t;
    }

    private LinearLayout card() {
        LinearLayout c = new LinearLayout(this);
        c.setOrientation(LinearLayout.VERTICAL);
        c.setPadding(dp(13), dp(11), dp(13), dp(11));
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(0xFFFFFFFF);
        bg.setCornerRadius(dp(10));
        bg.setStroke(dp(1), 0xFFE2E6E2);
        c.setBackground(bg);
        return c;
    }

    private EditText input(String hint) {
        EditText e = new EditText(this);
        e.setSingleLine(false);
        e.setTextSize(14);
        e.setHint(hint);
        e.setPadding(dp(12), dp(9), dp(12), dp(9));
        e.setBackground(roundBg(0xFFFFFFFF, 0xFFE0E4E0));
        return e;
    }

    private Button button(String label) {
        Button b = new Button(this);
        b.setText(label);
        b.setTextSize(13);
        b.setAllCaps(false);
        b.setTextColor(0xFFFFFFFF);
        b.setBackground(roundBg(0xFF171C19, 0xFF171C19));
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
            refreshOnUi();
        });
    }

    private void saveMessage() {
        String value = messageInput.getText().toString().trim();
        if (value.isEmpty()) { messageInput.setError("Tulis catatan terlebih dahulu"); return; }
        LocalMessage message = new LocalMessage(UUID.randomUUID().toString(), LOCAL_CONVERSATION_ID, "USER", value, System.currentTimeMillis());
        messageInput.setEnabled(false);
        databaseExecutor.execute(() -> {
            database.localMessageDao().insert(message);
            refreshOnUi();
        });
    }

    private void refreshContent() {
        databaseExecutor.execute(this::refreshOnUi);
    }

    private void refreshOnUi() {
        List<LocalTask> tasks = database.localTaskDao().getAll();
        List<LocalMessage> messages = database.localMessageDao().getForConversation(LOCAL_CONVERSATION_ID);
        runOnUiThread(() -> {
            taskInput.setEnabled(true);
            messageInput.setEnabled(true);
            taskInput.setText("");
            messageInput.setText("");
            render(tasks, messages);
        });
    }

    private void render(List<LocalTask> tasks, List<LocalMessage> messages) {
        taskCount.setText("TERSIMPAN  ·  " + tasks.size() + " TUGAS");
        taskList.removeAllViews();
        if (tasks.isEmpty()) taskList.addView(emptyCard("Belum ada tugas lokal."));
        for (LocalTask task : tasks) {
            LinearLayout item = card();
            item.addView(text(task.title, 14, 0xFF171C19, true));
            item.addView(text("TERTUNDA  ·  BELUM DIEKSEKUSI", 9, 0xFFD19A28, true));
            LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(-1, -2);
            p.bottomMargin = dp(7);
            taskList.addView(item, p);
        }
        messageList.removeAllViews();
        if (messages.isEmpty()) messageList.addView(emptyCard("Belum ada catatan percakapan."));
        for (LocalMessage message : messages) {
            LinearLayout item = card();
            item.addView(text("CATATAN PENGGUNA", 9, 0xFF3978B8, true));
            item.addView(text(message.content, 13, 0xFF1F2328, false));
            LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(-1, -2);
            p.bottomMargin = dp(7);
            messageList.addView(item, p);
        }
    }

    private View emptyCard(String message) {
        LinearLayout c = card();
        c.addView(text(message, 12, 0xFF656D76, false));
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