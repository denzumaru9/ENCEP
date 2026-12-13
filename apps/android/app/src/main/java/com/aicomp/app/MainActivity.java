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
    private final ExecutorService databaseExecutor = Executors.newSingleThreadExecutor();
    private EncepDatabase database;
    private LinearLayout taskList;
    private EditText taskInput;
    private TextView emptyState;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        database = EncepDatabase.getInstance(this);
        setContentView(buildScreen());
        refreshTasks();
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
        mode.setPadding(0, dp(4), 0, dp(18));
        root.addView(mode);

        TextView intro = new TextView(this);
        intro.setText("Daftar tugas lokal");
        intro.setTextSize(19);
        intro.setTypeface(Typeface.DEFAULT, Typeface.BOLD);
        intro.setTextColor(0xFF172033);
        root.addView(intro);

        TextView explanation = new TextView(this);
        explanation.setText("Tugas dapat dicatat tanpa internet. Pada tahap ini ENCEP menyimpan tugas secara lokal; belum menjalankan AI atau pekerjaan jarak jauh.");
        explanation.setTextSize(13);
        explanation.setTextColor(0xFF526078);
        explanation.setPadding(0, dp(6), 0, dp(14));
        root.addView(explanation);

        taskInput = new EditText(this);
        taskInput.setSingleLine(true);
        taskInput.setTextSize(15);
        taskInput.setHint("Tulis tugas baru...");
        taskInput.setPadding(dp(12), dp(10), dp(12), dp(10));
        root.addView(taskInput, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, dp(50)));

        Button addButton = new Button(this);
        addButton.setText("Simpan tugas di HP");
        addButton.setAllCaps(false);
        LinearLayout.LayoutParams buttonParams = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, dp(48));
        buttonParams.topMargin = dp(8);
        root.addView(addButton, buttonParams);
        addButton.setOnClickListener(view -> saveTask());

        TextView listHeading = new TextView(this);
        listHeading.setText("Tersimpan");
        listHeading.setTextSize(16);
        listHeading.setTypeface(Typeface.DEFAULT, Typeface.BOLD);
        listHeading.setTextColor(0xFF172033);
        listHeading.setPadding(0, dp(20), 0, dp(8));
        root.addView(listHeading);

        ScrollView scrollView = new ScrollView(this);
        taskList = new LinearLayout(this);
        taskList.setOrientation(LinearLayout.VERTICAL);
        scrollView.addView(taskList);
        root.addView(scrollView, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, 0, 1));

        emptyState = new TextView(this);
        emptyState.setText("Belum ada tugas. Tugas yang disimpan akan tetap ada setelah aplikasi ditutup.");
        emptyState.setTextSize(13);
        emptyState.setTextColor(0xFF65738A);
        emptyState.setGravity(Gravity.CENTER);
        emptyState.setPadding(dp(16), dp(24), dp(16), dp(24));
        taskList.addView(emptyState);

        return root;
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
            runOnUiThread(() -> {
                taskInput.setText("");
                taskInput.setEnabled(true);
                renderTasks(tasks);
            });
        });
    }

    private void refreshTasks() {
        databaseExecutor.execute(() -> {
            List<LocalTask> tasks = database.localTaskDao().getAll();
            runOnUiThread(() -> renderTasks(tasks));
        });
    }

    private void renderTasks(List<LocalTask> tasks) {
        taskList.removeAllViews();
        if (tasks.isEmpty()) {
            taskList.addView(emptyState);
            return;
        }

        for (LocalTask task : tasks) {
            LinearLayout card = new LinearLayout(this);
            card.setOrientation(LinearLayout.VERTICAL);
            card.setPadding(dp(14), dp(12), dp(14), dp(12));
            card.setBackgroundColor(0xFFFFFFFF);
            LinearLayout.LayoutParams cardParams = new LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT);
            cardParams.bottomMargin = dp(8);
            taskList.addView(card, cardParams);

            TextView taskTitle = new TextView(this);
            taskTitle.setText(task.title);
            taskTitle.setTextSize(15);
            taskTitle.setTypeface(Typeface.DEFAULT, Typeface.BOLD);
            taskTitle.setTextColor(0xFF172033);
            card.addView(taskTitle);

            TextView taskStatus = new TextView(this);
            taskStatus.setText("TERSIMPAN LOKAL  •  BELUM DIEKSEKUSI");
            taskStatus.setTextSize(10);
            taskStatus.setTextColor(0xFF18794E);
            taskStatus.setPadding(0, dp(5), 0, 0);
            card.addView(taskStatus);
        }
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
