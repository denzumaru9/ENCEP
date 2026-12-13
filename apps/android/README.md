# ENCEP Android Offline Core

This is the first native Android implementation slice for the offline-first mobile client.

## Current capability

- Opens without a network connection.
- Stores task records in a local Room/SQLite database.
- Reloads saved tasks after the app is reopened.
- Does not require the Node orchestrator, PostgreSQL, Redis, a cloud provider, or an internet permission.
- Clearly labels saved tasks as pending and not executed.

This is an offline storage foundation, not an AI assistant yet. It does not run an AI model, synchronize with a computer, or execute repository changes.

## Build a debug APK

Requirements: JDK 17, Android SDK platform 35/build-tools 35.0.0, and Gradle 8.9.

From this directory:

```bash
gradle --no-daemon assembleDebug
```

The APK is written to `app/build/outputs/apk/debug/app-debug.apk`.

The first build downloads Gradle/Android dependencies. Later offline builds require those dependencies to already be cached. No network permission is declared by the app in this slice.
