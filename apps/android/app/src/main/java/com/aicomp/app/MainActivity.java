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

import java.util.List;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class MainActivity extends Activity {
    private static final String LOCAL_CONVERSATION_ID = "local-default";

    private final ExecutorService databaseExecutor = Executors.newSingleThreadExecutor();
    private EncepDatabase database;
    private LinearLayout contentList;
    private EditText taskInput;
    private EditText messageInput;
    private TextView emptyState;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        database = EncepDatabase.getInstance(this);
        setContentView(buildScreen());
        refreshContent();
    }

    private View buildScreen() {
        int padding = dp(18);
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setPadding(padding, padding, padding, padding);
        root.setBackgroundColor(0xFFF5F7FB);

        TextView title = new TextView(this);
        title.setText("ENCEP");
        title.setTextSize(26);
        title.setTypeface(Typeface.DEFAULT, Typeface.BOLD);
        title.setTextColor(0xFF172033);
        root.addView(title);

        TextView mode = new TextView(this);
        mode.setText("MODE LOKAL  •  DATA TERSIMPAN DI PERANGKAT");
        mode.setTextSize(11);
        mode.setTextColor(0xFF18794E);
        mode.setPadding(0, dp(4), 0, dp(14));
        root.addView(mode);

        TextView taskHeading = sectionHeading("Daftar tugas lokal");
        root.addView(taskHeading);

        TextView taskExplanation = new TextView(this);
        taskExplanation.setText("Catat pekerjaan tanpa internet. Menyimpan tugas belum berarti menjalankan AI atau pekerjaan jarak jauh.");
        taskExplanation.setTextSize(12);
        taskExplanation.setTextColor(0xFF526078);
        taskExplanation.setPadding(0, dp(5), 0, dp(10));
        root.addView(taskExplanation);

        taskInput = new EditText(this);
        taskInput.setSingleLine(true);
        taskInput.setTextSize(14);
        taskInput.setHint("Tulis tugas baru...");
        taskInput.setPadding(dp(12), dp(8), dp(12), dp(8));
        root.addView(taskInput, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, dp(48)));

        Button addTaskButton = new Button(this);
        addTaskButton.setText("Simpan tugas di HP");
        addTaskButton.setAllCaps(false);
        root.addView(addTaskButton, buttonParams());
        addTaskButton.setOnClickListener(view -> saveTask());

        ScrollView scrollView = new ScrollView(this);
        contentList = new LinearLayout(this);
        contentList.setOrientation(LinearLayout.VERTICAL);
        scrollView.addView(contentList);
        root.addView(scrollView, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, 0, 1));

        emptyState = new TextView(this);
        emptyState.setText("Belum ada data lokal.");
        emptyState.setTextSize(13);
        emptyState.setTextColor(0xFF65738A);
        emptyState.setGravity(Gravity.CENTER);
        emptyState.setPadding(dp(16), dp(20), dp(16), dp(20));

        TextView messageHeading = sectionHeading("Catatan percakapan lokal");
        messageHeading.setPadding(0, dp(12), 0, dp(4));
        root.addView(messageHeading);

        TextView messageExplanation = new TextView(this);
        messageExplanation.setText("Pesan disimpan di perangkat. Balasan AI belum tersedia pada tahap ini.");
        messageExplanation.setTextSize(12);
        messageExplanation.setTextColor(0xFF526078);
        messageExplanation.setPadding(0, 0, 0, dp(6));
        root.addView(messageExplanation);

        messageInput = new EditText(this);
        messageInput.setTextSize(14);
        messageInput.setHint("Tulis pesan atau catatan...");
        messageInput.setMinLines(1);
        messageInput.setMaxLines(3);
        messageInput.setPadding(dp(12), dp(8), dp(12), dp(8));
        root.addView(messageInput, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, dp(52)));

        Button saveMessageButton = new Button(this);
        saveMessageButton.setText("Simpan pesan lokal");
        saveMessageButton.setAllCaps(false);
        root.addView(saveMessageButton, buttonParams());
        saveMessageButton.setOnClickListener(view -> saveMessage());

        return root;
    }

    private TextView sectionHeading(String value) {
        TextView heading = new TextView(this);
        heading.setText(value);
        heading.setTextSize(18);
        heading.setTypeface(Typeface.DEFAULT, Typeface.BOLD);
        heading.setTextColor(0xFF172033);
        return heading;
    }

    private LinearLayout.LayoutParams buttonParams() {
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, dp(44));
        params.topMargin = dp(5);
        params.bottomMargin = dp(6);
        return params;
    }

    private void saveTask() {
        String value = taskInput.getText().toString().trim();
        if (value.isEmpty()) {
            taskInput.setError("Tulis tugas terlebih dahulu");
            return;
        }

        long now = System.currentTimeMillis();
        LocalTask task = new LocalTask(
                UUID.randomUUID().toString(),
                value,
                "PENDING_LOCAL",
                "DEVICE_LOCAL",
                "NONE",
                now,
                now
        );

        taskInput.setEnabled(false);
        databaseExecutor.execute(() -> {
            database.localTaskDao().insert(task);
            List<LocalTask> tasks = database.localTaskDao().getAll();
            List<LocalMessage> messages = database.localMessageDao()
                    .getForConversation(LOCAL_CONVERSATION_ID);
            runOnUiThread(() -> {
                taskInput.setText("");
                taskInput.setEnabled(true);
                renderContent(tasks, messages);
            });
        });
    }

    private void saveMessage() {
        String value = messageInput.getText().toString().trim();
        if (value.isEmpty()) {
            messageInput.setError("Tulis pesan terlebih dahulu");
            return;
        }

        LocalMessage message = new LocalMessage(
                UUID.randomUUID().toString(),
                LOCAL_CONVERSATION_ID,
                "USER",
                value,
                System.currentTimeMillis()
        );

        messageInput.setEnabled(false);
        databaseExecutor.execute(() -> {
            database.localMessageDao().insert(message);
            List<LocalTask> tasks = database.localTaskDao().getAll();
            List<LocalMessage> messages = database.localMessageDao()
                    .getForConversation(LOCAL_CONVERSATION_ID);
            runOnUiThread(() -> {
                messageInput.setText("");
                messageInput.setEnabled(true);
                renderContent(tasks, messages);
            });
        });
    }

    private void refreshContent() {
        databaseExecutor.execute(() -> {
            List<LocalTask> tasks = database.localTaskDao().getAll();
            List<LocalMessage> messages = database.localMessageDao()
                    .getForConversation(LOCAL_CONVERSATION_ID);
            runOnUiThread(() -> renderContent(tasks, messages));
        });
    }

    private void renderContent(List<LocalTask> tasks, List<LocalMessage> messages) {
        contentList.removeAllViews();

        TextView taskLabel = sectionHeading("Tersimpan");
        taskLabel.setTextSize(15);
        taskLabel.setPadding(0, dp(10), 0, dp(6));
        contentList.addView(taskLabel);

        if (tasks.isEmpty()) {
            contentList.addView(emptyState);
        } else {
            for (LocalTask task : tasks) {
                LinearLayout card = itemCard();
                TextView taskTitle = new TextView(this);
                taskTitle.setText(task.title);
                taskTitle.setTextSize(14);
                taskTitle.setTypeface(Typeface.DEFAULT, Typeface.BOLD);
                taskTitle.setTextColor(0xFF172033);
                card.addView(taskTitle);

                TextView taskStatus = new TextView(this);
                taskStatus.setText("TERSIMPAN LOKAL  •  BELUM DIEKSEKUSI");
                taskStatus.setTextSize(10);
                taskStatus.setTextColor(0xFF18794E);
                taskStatus.setPadding(0, dp(4), 0, 0);
                card.addView(taskStatus);
                contentList.addView(card);
            }
        }

        TextView messageLabel = sectionHeading("Riwayat pesan");
        messageLabel.setTextSize(15);
        messageLabel.setPadding(0, dp(16), 0, dp(6));
        contentList.addView(messageLabel);

        if (messages.isEmpty()) {
            TextView noMessages = new TextView(this);
            noMessages.setText("Belum ada pesan lokal.");
            noMessages.setTextSize(12);
            noMessages.setTextColor(0xFF65738A);
            noMessages.setPadding(0, dp(8), 0, dp(12));
            contentList.addView(noMessages);
        } else {
            for (LocalMessage message : messages) {
                LinearLayout card = itemCard();
                TextView role = new TextView(this);
                role.setText("PESAN PENGGUNA");
                role.setTextSize(10);
                role.setTextColor(0xFF315D9B);
                card.addView(role);

                TextView body = new TextView(this);
                body.setText(message.content);
                body.setTextSize(14);
                body.setTextColor(0xFF172033);
                body.setPadding(0, dp(4), 0, 0);
                card.addView(body);
                contentList.addView(card);
            }
        }
    }

    private LinearLayout itemCard() {
        LinearLayout card = new LinearLayout(this);
        card.setOrientation(LinearLayout.VERTICAL);
        card.setPadding(dp(12), dp(10), dp(12), dp(10));
        card.setBackgroundColor(0xFFFFFFFF);
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT);
        params.bottomMargin = dp(7);
        card.setLayoutParams(params);
        return card;
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    @Override
    protected void onDestroy() {
        super.onDestroy();
        databaseExecutor.shutdown();
    }
}
