package com.encep.app;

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

    @Query("SELECT * FROM local_messages WHERE conversationId = :conversationId AND role = 'USER' AND id != :currentMessageId ORDER BY createdAt DESC LIMIT 1")
    LocalMessage getLatestPreviousUserMessage(String conversationId, String currentMessageId);

    @Query("SELECT conversationId FROM local_messages GROUP BY conversationId ORDER BY MAX(createdAt) DESC")
    List<String> getConversationIds();

    @Query("SELECT content FROM local_messages WHERE conversationId = :conversationId AND role = 'USER' ORDER BY createdAt ASC LIMIT 1")
    String getConversationTitle(String conversationId);
}
