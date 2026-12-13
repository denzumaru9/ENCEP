package com.aicomp.app;

import android.content.Context;

import androidx.room.Database;
import androidx.room.Room;
import androidx.room.RoomDatabase;

@Database(
        entities = {LocalTask.class},
        version = 1,
        exportSchema = false
)
public abstract class EncepDatabase extends RoomDatabase {
    private static volatile EncepDatabase instance;

    public abstract LocalTaskDao localTaskDao();

    public static EncepDatabase getInstance(Context context) {
        if (instance == null) {
            synchronized (EncepDatabase.class) {
                if (instance == null) {
                    instance = Room.databaseBuilder(
                            context.getApplicationContext(),
                            EncepDatabase.class,
                            "encep-local.db"
                    ).build();
                }
            }
        }
        return instance;
    }
}
