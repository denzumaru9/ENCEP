package com.aicomp.app;

import androidx.room.Dao;
import androidx.room.Insert;
import androidx.room.OnConflictStrategy;
import androidx.room.Query;

import java.util.List;

@Dao
public interface LocalTaskDao {
    @Insert(onConflict = OnConflictStrategy.ABORT)
    void insert(LocalTask task);

    @Query("SELECT * FROM local_tasks ORDER BY createdAt DESC")
    List<LocalTask> getAll();
}
