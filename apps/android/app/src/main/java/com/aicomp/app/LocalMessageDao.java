package com.aicomp.app;

import androidx.room.Dao;
import androidx.room.Insert;
import androidx.room.OnConflictStrategy;
import androidx.room.Query;

import java.util.List;

@Dao
public interface LocalMessageDao {
    @Insert(onConflict = OnConflictStrategy.ABORT)
    void insert(LocalMessage message);

    @Query("SELECT * FROM local_messages WHERE conversationId = :conversationId ORDER BY createdAt ASC")
    List<LocalMessage> getForConversation(String conversationId);
}
