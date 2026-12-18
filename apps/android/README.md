# ENCEP Android Offline Core

This is the first native Android implementation slice for the offline-first mobile client.

## Current capability

- Native Android screen adapted to the ENCEP command-center visual language, with a compact mobile-first dashboard, local task workspace, and conversation interface.
- Adds a CEA mobile overview with an expandable catalogue of the 20 specialist roles defined by the shared project catalogue. The panel is explicitly marked as not connected; it does not start agents or claim that they are active on the phone.
- Uses the supplied portrait image as the ENCEP launcher icon.
- Opens without a network connection; the app manifest does not request internet access.
- Stores task records and conversation messages in Room/SQLite and reloads them when the app is reopened.
- Includes a Room migration from database version 1 to version 2 and version 3 so existing local task data and message attachments are retained.
- Runs a lightweight rule-based conversation handler entirely on-device. It supports greetings, basic help, app/offline status, task counts, and a clear fallback when a request is not understood.
- Supports the chat command `buat tugas: judul tugas` to save a task locally, and `daftar tugas` to ask how many tasks are stored.
- Allows local tasks to be marked complete and reopened from the task workspace. These are local organization states only; they do not mean an agent executed the task.
- Does not require the Node orchestrator, PostgreSQL, Redis, a cloud provider, or network access.

**Capability boundary:** The current responder is not a generative AI model. It does not understand arbitrary questions, execute saved tasks, synchronize with a computer, or run repository changes. Task entries remain local and pending until a separate, authorized execution engine is implemented. The supplied icon is a 144px JPEG source; replace with higher-resolution adaptive icon assets before a production release.

## Verification

Run local conversation unit tests and build the debug APK from this directory:

```bash
gradle --no-daemon testDebugUnitTest assembleDebug
```

Requirements: JDK 17, Android SDK platform 35/build-tools 35.0.0, and Gradle 8.9.

The unit tests cover supported intents, task-count responses, empty input, unknown requests, and a word-boundary regression so words containing the letters `hai` do not accidentally trigger a greeting.

## APK signing and updates

The CI debug APK is for testing/fresh installation only. GitHub-hosted runners may create a different debug signing key on different runs, so a debug APK downloaded from a later run is not guaranteed to update an APK installed from an earlier run.

The Android version configured in the current Gradle build is 0.5.0 (versionCode 5). An APK can update an existing ENCEP installation only when the application ID and signing certificate also match and the new versionCode is higher. For repeatable signed release APKs, configure these GitHub Actions repository secrets in GitHub → Settings → Secrets and variables → Actions → New repository secret:

- `ENCEP_ANDROID_KEYSTORE_BASE64`: base64-encoded contents of the persistent JKS/keystore file.
- `ENCEP_ANDROID_KEYSTORE_PASSWORD`: keystore password.
- `ENCEP_ANDROID_KEY_ALIAS`: key alias.
- `ENCEP_ANDROID_KEY_PASSWORD`: key password.

Keep the keystore and passwords private and backed up securely. Never commit them to the repository or paste them into chat. The Android workflow runs on pushes that change `apps/android/**` or its workflow file; after adding or rotating repository secrets, make a small documented Android change or use the workflow's **Run workflow** action to produce a fresh signed build. Confirm the `Build signed release APK` and `Verify release package and signing certificate` steps both pass before installing the artifact named `encep-android-signed-release`. The workflow builds a signed release APK only when all four secrets are present, then verifies that its package is `com.encep.app` and that Android accepts its signature. Otherwise it uploads a debug artifact clearly labelled as fresh-install/testing only. The workflow never prints or uploads the keystore or passwords.

**Important:** A new persistent key only guarantees updates for installs originally signed with that same key. It cannot update an existing installation signed with a different temporary debug key. If the installed APK was created by an earlier CI run with an ephemeral debug key, that key is generally not recoverable from the APK; a one-time uninstall/reinstall may be necessary, which removes local app data unless it is exported first. It cannot replace or recover the private key used to sign an already-installed APK. If the old signing key is unavailable, Android will not accept a differently signed APK as an in-place update. Preserve the installed app and its data until a safe migration/backup path is confirmed.

## Build a debug APK

The APK is written to `app/build/outputs/apk/debug/app-debug.apk`.

## Application identity and upgrade compatibility

- Android namespace and application ID: `com.encep.app`.
- This identity is intentionally distinct from older `com.aicomp.app` installations. Android will install it as a separate app rather than updating the older package.
- Private data from an older installation is not automatically transferred. Keep the old app installed until an explicit export/import migration is implemented and tested.
