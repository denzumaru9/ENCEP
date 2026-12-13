# ENCEP Android Offline Core

This is the first native Android implementation slice for the offline-first mobile client.

## Current capability

- Native Android screen adapted to the ENCEP command-center visual language, with a compact mobile-first dashboard, local status, task workspace, and conversation notes.
- Uses the supplied portrait image as the ENCEP launcher icon.
- Opens without a network connection; the app manifest does not request internet access.
- Stores task records and user-authored local messages in Room/SQLite.
- Reloads saved records when the app is reopened.
- Includes a Room migration from database version 1 to version 2 so existing local task data is retained when the message table is added.
- Does not require the Node orchestrator, PostgreSQL, Redis, a cloud provider, or network access.
- Clearly labels tasks as locally saved and not executed. Local messages are stored notes; no AI reply is generated yet.

This is an offline persistence foundation and UI refresh, not a complete AI assistant. It does not run an AI model, synchronize with a computer, or execute repository changes. The supplied icon is a 144px JPEG source; replace with higher-resolution adaptive icon assets before a production release.

## APK signing and updates

The CI debug APK is for testing/fresh installation only. GitHub-hosted runners may create a different debug signing key on different runs, so a debug APK downloaded from a later run is not guaranteed to update an APK installed from an earlier run.

For repeatable signed release APKs, configure these GitHub Actions repository secrets:

- `ENCEP_ANDROID_KEYSTORE_BASE64`: base64-encoded contents of the persistent JKS/keystore file.
- `ENCEP_ANDROID_KEYSTORE_PASSWORD`: keystore password.
- `ENCEP_ANDROID_KEY_ALIAS`: key alias.
- `ENCEP_ANDROID_KEY_PASSWORD`: key password.

Keep the keystore and passwords private and backed up securely. Never commit them to the repository or paste them into chat. The workflow builds a signed release APK only when all four secrets are present; otherwise it uploads a debug artifact clearly labelled as fresh-install/testing only.

**Important:** A new persistent key only guarantees updates for installs originally signed with that same key. It cannot replace or recover the private key used to sign an already-installed APK. If the old signing key is unavailable, Android will not accept a differently signed APK as an in-place update. Preserve the installed app and its data until a safe migration/backup path is confirmed.

## Build a debug APK

Requirements: JDK 17, Android SDK platform 35/build-tools 35.0.0, and Gradle 8.9.

From this directory:

```bash
gradle --no-daemon assembleDebug
```

The APK is written to `app/build/outputs/apk/debug/app-debug.apk`.


## CI retry note

A cancelled workflow run does not produce a distributable APK. Push a subsequent commit touching this Android project to trigger a fresh validation run. Always inspect the run conclusion and artifact list before distributing an APK.


## Application identity and upgrade compatibility

- Android namespace and application ID: `com.encep.app`.
- This identity is intentionally distinct from older `com.aicomp.app` installations. Android will install it as a separate app rather than updating the older package.
- Private data from an older installation is not automatically transferred. Keep the old app installed until an explicit export/import migration is implemented and tested.
