package com.encep.app;

import androidx.annotation.NonNull;
import androidx.room.Entity;
import androidx.room.Index;
import androidx.room.Ignore;
import androidx.room.PrimaryKey;

@Entity(
        tableName = "local_messages",
        indices = {
                @Index(value = {"conversationId", "createdAt"})
        }
)
public class LocalMessage {
    @PrimaryKey
    @NonNull
    public String id;

    @NonNull
    public String conversationId;

    @NonNull
    public String role;

    @NonNull
    public String content;

    public long createdAt;

    public String attachmentUri;

    public LocalMessage(
            @NonNull String id,
            @NonNull String conversationId,
            @NonNull String role,
            @NonNull String content,
            long createdAt,
            String attachmentUri
    ) {
        this.id = id;
        this.conversationId = conversationId;
        this.role = role;
        this.content = content;
        this.createdAt = createdAt;
        this.attachmentUri = attachmentUri;
    }

    @Ignore
    public LocalMessage(@NonNull String id, @NonNull String conversationId,
                        @NonNull String role, @NonNull String content, long createdAt) {
        this(id, conversationId, role, content, createdAt, null);
    }
}
