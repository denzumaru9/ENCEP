# ENCEP Android Offline Core

This is the first native Android implementation slice for the offline-first mobile client.

## Current capability

- Native Android screen adapted to the AIComp command-center visual language, with a compact mobile-first dashboard, local status, task workspace, and conversation notes.
- Uses the supplied portrait image as the ENCEP launcher icon.
- Opens without a network connection; the app manifest does not request internet access.
- Stores task records and user-authored local messages in Room/SQLite.
- Reloads saved records when the app is reopened.
- Includes a Room migration from database version 1 to version 2 so existing local task data is retained when the message table is added.
- Does not require the Node orchestrator, PostgreSQL, Redis, a cloud provider, or network access.
- Clearly labels tasks as locally saved and not executed. Local messages are stored notes; no AI reply is generated yet.

This is an offline persistence foundation and UI refresh, not a complete AI assistant. It does not run an AI model, synchronize with a computer, or execute repository changes. The supplied icon is a 144px JPEG source; replace with higher-resolution adaptive icon assets before a production release.

## Build a debug APK

Requirements: JDK 17, Android SDK platform 35/build-tools 35.0.0, and Gradle 8.9.

From this directory:

```bash
gradle --no-daemon assembleDebug
```

The APK is written to `app/build/outputs/apk/debug/app-debug.apk`.

The first build downloads Gradle/Android dependencies. Later offline builds require those dependencies to already be cached. No network permission is declared by the app in this slice.
