# ECEP E0 — Engineering Baseline ENCEP

Tanggal pembaruan: 2026-12-14  
Repository: `denzumaru9/encep`  
Branch: `mobile/offline-first-android-core`  
Exact HEAD yang diverifikasi: `1583edd295ada7a8416e5924361c702db6c99bb6`  
Status: **E0 baseline awal terdokumentasi; Fase 0 dan ECEP E0 belum diterima.**

## 1. Tujuan dan batas

E0 menginventarisasi repository, toolchain, build/test system, CI, Android
offline-first, dan signing sebagai dasar engineering yang dapat ditelusuri.
Pada Fase 0, ECEP berfokus pada audit, bukti, dan verifikasi. E0 tidak
mengaktifkan autonomous code execution, agent swarm, merge, atau deploy.

## 2. Struktur dan toolchain yang diperiksa

- pnpm workspace 9.15.0; Node.js minimum 22; workspace `apps/*` dan
  `packages/*`.
- Aplikasi: `apps/android` (native Android), `apps/orchestrator`
  (TypeScript backend/orchestrator, Prisma, Vitest), dan `apps/web` (Next.js).
- Shared package: `packages/shared`.
- Workspace CI menjalankan frozen-lockfile install, Prisma client generation,
  TypeScript validation, backend unit tests, dan build seluruh workspace.
- Android CI menggunakan JDK 17, Android SDK platform 35/build-tools 35.0.0,
  Gradle 8.9, unit tests, debug build, dan release signing verification.

## 3. Android offline-first baseline

File implementasi yang diperiksa mencakup `EncepDatabase.java`,
`LocalTask.java`, `LocalTaskDao.java`, `LocalMessage.java`,
`LocalMessageDao.java`, `LocalConversationEngine.java`,
`SmartIntelligenceCore.java`, dan `SmartMockEngine.java`, beserta unit tests.

Konfigurasi Android pada HEAD yang diuji:
- applicationId/namespace: `com.encep.app`.
- versionName: `0.5.0`; versionCode: `5`.
- Room runtime: `2.6.1`; JUnit: `4.13.2`.
- README Android menyatakan responder lokal bersifat rule-based, bukan model
  generatif; task lokal tidak berarti agent mengeksekusi tugas.

Keberadaan implementasi dan unit tests bukan pengganti pengujian perangkat
nyata, persistensi setelah restart, atau uji migrasi Room.

## 4. Bukti CI pada exact HEAD

Commit: `1583edd295ada7a8416e5924361c702db6c99bb6`.

| Workflow | Run | Hasil | Cakupan terkonfirmasi |
|---|---:|---|---|
| ENCEP Workspace Validation (pull_request) | 49150119353 | success | frozen install, Prisma generation, TypeScript, backend unit tests, workspace build; Android unit tests dan debug APK |
| Android Offline Core (pull_request) | 49150119295 | success | Android unit tests, debug APK, signing setup, release APK, package/version/fingerprint verification, artifact upload |

Job workspace mencatat seluruh langkah utama selesai/success. Job Android
mencatat langkah `testDebugUnitTest assembleDebug`, konfigurasi signing,
`assembleRelease`, verifikasi sertifikat, dan upload release selesai/success.

## 5. Bukti signing dan artifact release

Workflow run: `49150119295`; exact HEAD sama dengan commit di atas.

- Artifact: `encep-android-signed-release` (artifact ID `16691582123`).
- ZIP artifact digest: `sha256:c69c0d8393097fc0496ecd100eebe1788b5c7e182fa461c768ef31fa57dbe351`.
- Package: `com.encep.app`; versionName `0.5.0`; versionCode `5`.
- apksigner verification berhasil; certificate SHA-256 cocok dengan fingerprint
  acuan permanen:
  `607a743e20c527a09f99750067816ba440b8caf694a13af0735478c7e5e55aa8`.
- Keempat signing secrets terpakai oleh workflow; nilainya tidak dicatat,
  tidak ditampilkan, dan tidak boleh dimasukkan ke repository/chat.

**Batas klaim:** artifact release telah dibangun, diverifikasi, dan diunggah.
Ini belum membuktikan update in-place pada HP pengguna. PR menjelaskan bahwa
rebrand mengubah package lama `com.aicomp.app` menjadi `com.encep.app`;
Android menganggap keduanya aplikasi berbeda. Sebelum menghapus aplikasi lama,
identifikasi package yang benar-benar terpasang dan lakukan uji instalasi yang
sesuai. Jika aplikasi ENCEP yang sudah terpasang memakai package
`com.encep.app`, kecocokan signing dan versionCode tetap harus diverifikasi
pada perangkat.

## 6. Acceptance gate Fase 0 yang tersisa

1. Uji install/update pada HP sasaran; verifikasi package ID, sertifikat
   signing, versionCode, dan kemampuan mempertahankan data yang diperlukan.
2. Uji percakapan offline dan persistensi Room setelah aplikasi ditutup/
   dibuka kembali; catat hasil perangkat dan versi Android.
3. Review diff PR #1, termasuk dampak package rebrand, environment variables,
   Redis prefix, dan workspace package scope.
4. Tinjau warning deprecation dari CI dan tetapkan tindak lanjut tanpa
   pembaruan dependency/action yang tidak teruji.
5. Dokumentasikan hasil dan keputusan penerimaan Fase 0. Jangan merge/deploy
   tanpa persetujuan eksplisit.

## 7. Status ECEP E0

- Inventaris repository/toolchain: **terdokumentasi**.
- CI workspace dan Android pada exact HEAD: **success**.
- Release artifact dan fingerprint acuan: **terverifikasi oleh workflow**.
- Pengujian install/update perangkat nyata: **belum dilakukan/terverifikasi**.
- Persistensi offline pada perangkat nyata: **belum dilakukan/terverifikasi**.
- Review penerimaan PR dan Fase 0: **belum selesai**.
- ECEP E0: **baseline awal; belum diterima**.

Tahap E1 Codebase Intelligence belum dimulai. ECEP tetap program lintas 31
fase dan tidak menjadi fase tambahan.
