package com.aicomp.app;

import android.content.Context;

import androidx.annotation.NonNull;
import androidx.room.Database;
import androidx.room.Room;
import androidx.room.RoomDatabase;
import androidx.room.migration.Migration;
import androidx.sqlite.db.SupportSQLiteDatabase;

@Database(
        entities = {LocalTask.class, LocalMessage.class},
        version = 2,
        exportSchema = false
)
public abstract class EncepDatabase extends RoomDatabase {
    private static volatile EncepDatabase instance;

    static final Migration MIGRATION_1_2 = new Migration(1, 2) {
        @Override
        public void migrate(@NonNull SupportSQLiteDatabase database) {
            database.execSQL(
                    "CREATE TABLE IF NOT EXISTS local_messages (" +
                            "id TEXT NOT NULL PRIMARY KEY, " +
                            "conversationId TEXT NOT NULL, " +
                            "role TEXT NOT NULL, " +
                            "content TEXT NOT NULL, " +
                            "createdAt INTEGER NOT NULL)"
            );
            database.execSQL(
                    "CREATE INDEX IF NOT EXISTS index_local_messages_conversationId_createdAt " +
                            "ON local_messages (conversationId, createdAt)"
            );
        }
    };

    public abstract LocalTaskDao localTaskDao();

    public abstract LocalMessageDao localMessageDao();

    public static EncepDatabase getInstance(Context context) {
        if (instance == null) {
            synchronized (EncepDatabase.class) {
                if (instance == null) {
                    instance = Room.databaseBuilder(
                            context.getApplicationContext(),
                            EncepDatabase.class,
                            "encep-local.db"
                    ).addMigrations(MIGRATION_1_2).build();
                }
            }
        }
        return instance;
    }
}
