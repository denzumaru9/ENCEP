# ECEP E0 — Engineering Baseline ENCEP

Tanggal pemeriksaan: 2026-12-14  
Repository: `denzumaru9/encep`  
Branch pemeriksaan: `mobile/offline-first-android-core`  
Commit dasar pemeriksaan: `36e937811fd2e495544d84b5542772beca6cef4b`  
Status: **baseline awal / validasi Fase 0 masih berlangsung**. Dokumen ini bukan bukti bahwa Fase 0 atau ECEP telah diterima.

## 1. Tujuan dan batas

E0 adalah inventarisasi yang dapat ditelusuri sebelum membangun kapabilitas engineering otomatis ECEP. Pada Fase 0, ECEP hanya menyediakan fondasi audit, bukti, dan verifikasi. E0 tidak menambahkan autonomous code execution, agent swarm, atau fitur produk baru.

Semua temuan di bawah berasal dari file dan status GitHub yang diperiksa pada commit dasar di atas. Hasil CI yang belum selesai tidak dianggap lulus.

## 2. Struktur repository yang terverifikasi

- Root workspace: pnpm 9.15.0; Node.js minimum 22.
- Workspace packages: `apps/*` dan `packages/*`.
- Aplikasi:
  - `apps/android`: native Android client.
  - `apps/orchestrator`: TypeScript backend/orchestrator, Prisma, Vitest.
  - `apps/web`: Next.js web client.
- Shared package: `packages/shared`.
- Dokumentasi: `docs/architecture`, PRD, dan catatan implementasi.
- Root scripts menyediakan Turbo untuk dev, build, lint, clean, database, dan typecheck.
- TypeScript app/package config mewarisi `tsconfig.base.json`; root `tsconfig.json` tidak ditemukan pada pemeriksaan ini.

## 3. Toolchain dan validasi yang dikonfigurasi

### Workspace

Workflow `.github/workflows/workspace-validation.yml` mengonfigurasi:
1. pnpm 9.15.0 dan Node.js 22.
2. `pnpm install --frozen-lockfile`.
3. Prisma client generation.
4. `pnpm typecheck`.
5. Tes unit backend melalui Vitest.
6. `pnpm build` untuk workspace.

Orchestrator menyediakan script `build`, `typecheck`, `test`, database generation/migration. Web menyediakan Next build dan TypeScript check. Shared package menyediakan TypeScript build dan declarations.

### Android

Workflow `.github/workflows/android-offline-core.yml` mengonfigurasi:
- JDK 17, Android SDK platform 35/build-tools 35.0.0, Gradle 8.9.
- `testDebugUnitTest assembleDebug`.
- Release build bersyarat jika seluruh empat secret signing tersedia.
- Pemeriksaan package ID, versionCode, dan certificate SHA-256 sebelum mengunggah signed release artifact.

Konfigurasi Android saat pemeriksaan:
- applicationId/namespace: `com.encep.app`.
- versionName: `0.5.0`; versionCode: `5`.
- Android Gradle Plugin: `8.7.3`.
- Room runtime: `2.6.1`; JUnit: `4.13.2`.

## 4. Android offline-first baseline

File yang ditemukan:
- `EncepDatabase.java`, `LocalTask.java`, `LocalTaskDao.java`.
- `LocalMessage.java`, `LocalMessageDao.java`.
- `LocalConversationEngine.java`.
- `SmartIntelligenceCore.java`, `SmartMockEngine.java`.
- Unit tests untuk LocalConversationEngine, SmartIntelligenceCore, dan SmartMockEngine.

Manifest yang diperiksa tidak mendeklarasikan permission INTERNET. README Android menyatakan aplikasi dapat dibuka tanpa orchestrator, PostgreSQL, Redis, provider cloud, atau koneksi jaringan. README juga menyatakan responder lokal bersifat rule-based, bukan model generatif; task lokal tidak berarti agent telah mengeksekusi tugas.

Ini adalah dokumentasi kemampuan yang dinyatakan repository. Uji perangkat nyata, ketahanan data, migrasi database, dan perilaku offline masih harus dibuktikan melalui tes.

## 5. Bukti CI pada commit dasar

Commit dasar: `36e937811fd2e495544d84b5542772beca6cef4b`.

| Workflow | Event | Run | Status saat diperiksa |
|---|---|---:|---|
| ENCEP Workspace Validation | push | 49149732290 | success |
| ENCEP Workspace Validation | pull_request | 49149737858 | success |
| Android Offline Core | pull_request | 49149737857 | in_progress |

Pada run Android 49149737857, checkout, setup Java, Android SDK, instalasi SDK packages, dan setup Gradle selesai. Langkah `testDebugUnitTest assembleDebug` masih berjalan. Tidak ada klaim hasil tes/build sampai run selesai.

CI pada commit dasar tidak otomatis membuktikan kondisi commit berikutnya. Setiap penerimaan harus menggunakan exact HEAD SHA yang diuji.

## 6. Signing dan kompatibilitas update

Workflow Android memiliki pemeriksaan terhadap:
- package ID `com.encep.app`;
- versionCode `5`;
- fingerprint acuan SHA-256 `607a743e20c527a09f99750067816ba440b8caf694a13af0735478c7e5e55aa8`.

Namun pada saat baseline dicatat, langkah konfigurasi signing, signed release build, verifikasi sertifikat, dan upload release masih pending pada run Android. Karena itu:
- secret signing tidak dianggap tervalidasi hanya karena nama secret ada di workflow;
- tidak ada APK yang dinyatakan siap update;
- fingerprint tidak boleh diganti;
- jangan membagikan nilai secret atau keystore.

## 7. Risiko dan gap yang perlu ditutup pada Fase 0

1. Tunggu hasil Android Offline Core pada exact commit; investigasi kegagalan bila ada.
2. Verifikasi release signing benar-benar berjalan dengan fingerprint yang dipatok; jangan menerima debug APK sebagai update artifact.
3. Periksa hasil install/update pada perangkat Android yang relevan, termasuk penyimpanan lokal dan migrasi Room.
4. Jalankan/konfirmasi audit dependency, TypeScript, backend tests, dan build dari CI yang sukses pada exact HEAD.
5. Review diff PR #1 dan kompatibilitas rebrand/package identity. Perubahan `com.aicomp.app` ke `com.encep.app` adalah identitas Android berbeda dan bukan update in-place untuk package lama.
6. Lengkapi bukti reproduktif dan catat blocker, bukan menyimpulkan keberhasilan dari dokumentasi atau konfigurasi workflow.

## 8. Batas ECEP setelah E0

Tahap berikutnya hanya boleh dimulai setelah inventaris E0 direproduksi dan disetujui sebagai baseline. Tahap E1 Codebase Intelligence nantinya dapat memetakan simbol, referensi, dependency graph, dan dampak perubahan; belum dibangun dalam pekerjaan ini.

Tidak ada autonomous merge, release, deploy, akses secret, atau eksekusi kode tanpa otorisasi yang sesuai. Setiap kemampuan ECEP harus memiliki bukti sumber, commit, tes, dan hasil review.

## 9. Status

- Inventaris struktur dan toolchain: **tercatat dari repository**.
- Bukti CI workspace pada commit dasar: **success**.
- Bukti Android tests/build pada commit dasar: **menunggu hasil saat pencatatan**.
- Release signing dan update compatibility: **belum diverifikasi**.
- ECEP E0: **in progress; belum diterima**.
