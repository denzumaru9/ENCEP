package com.encep.app;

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

    @Query("UPDATE local_tasks SET status = :status, updatedAt = :updatedAt WHERE id = :taskId")
    void updateStatus(String taskId, String status, long updatedAt);
}
