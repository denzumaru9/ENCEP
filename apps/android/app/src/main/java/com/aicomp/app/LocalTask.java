package com.aicomp.app;

import androidx.annotation.NonNull;
import androidx.room.Entity;
import androidx.room.Index;
import androidx.room.PrimaryKey;

@Entity(
        tableName = "local_tasks",
        indices = {@Index(value = {"createdAt"})}
)
public class LocalTask {
    @PrimaryKey
    @NonNull
    public String id;

    @NonNull
    public String title;

    @NonNull
    public String status;

    @NonNull
    public String executionTarget;

    @NonNull
    public String networkRequirement;

    public long createdAt;
    public long updatedAt;

    public LocalTask(
            @NonNull String id,
            @NonNull String title,
            @NonNull String status,
            @NonNull String executionTarget,
            @NonNull String networkRequirement,
            long createdAt,
            long updatedAt
    ) {
        this.id = id;
        this.title = title;
        this.status = status;
        this.executionTarget = executionTarget;
        this.networkRequirement = networkRequirement;
        this.createdAt = createdAt;
        this.updatedAt = updatedAt;
    }
}
