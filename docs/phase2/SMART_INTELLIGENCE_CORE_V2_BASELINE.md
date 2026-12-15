# Fase 2 — Smart Intelligence Core v2: baseline assessment

Tanggal pemeriksaan: 2026-12-15
Repository: `denzumaru9/encep`
Branch baseline: `main`
Baseline commit terverifikasi: `9e34b2ddabbdb0c67b141c7d25f5d38a25f05d41`
Status: pemeriksaan sumber awal; belum ada implementasi Fase 2 atau klaim penerimaan.

## Dasar roadmap

ROADMAP.txt menetapkan Fase 2 — Smart Intelligence Core v2 sebagai fase aktif dan menyebut langkah awal berupa penilaian baseline, kontrak, integrasi, celah tes, dan acceptance checks. Namun, bagian Fase 2 yang tersedia belum merinci perilaku produk, kontrak input/output, dependency, atau acceptance gate fase yang dapat diuji. Karena roadmap melarang penetapan scope/gate baru secara sepihak, audit ini tidak mengarang persyaratan tersebut.

## Baseline implementasi yang ditemukan

### Android

- `MainActivity.sendMessage()` memanggil `LocalConversationEngine.respond(...)`.
- `LocalConversationEngine.respond()` meneruskan permintaan ke `SmartIntelligenceCore.respond()`.
- `SmartIntelligenceCore` adalah kelas Java statis, deterministik, dan lokal. Ia menangani:
  - perintah eksplisit `mock:` / `simulasikan:` dengan meneruskan ke `SmartMockEngine.simulate()`;
  - perintah `rencanakan:` / `buat rencana:` dengan menghasilkan langkah template;
  - fallback percakapan dasar melalui `LocalConversationEngine.respondBasic()`;
  - klasifikasi domain berbasis kata kunci untuk keamanan, performa, database, Android/mobile, UI/UX, dan testing/debugging.
- Analisis domain menghasilkan prioritas awal dan langkah template, lalu meminta `SmartMockEngine` merekomendasikan spesialis.
- Output secara eksplisit menyatakan bahwa analisis rule-based bukan AI generatif dan spesialis yang disarankan belum menerima atau menjalankan tugas.
- `SmartIntelligenceCoreTest` saat ini memiliki lima tes: klasifikasi keamanan, rencana database, batas simulasi mock, token "Build" agar tidak salah diklasifikasikan sebagai UI, dan token UI yang berdiri sendiri.

File yang diperiksa:
- `apps/android/app/src/main/java/com/encep/app/SmartIntelligenceCore.java` (blob `b65448fbddbcd565f8566a5e443315b408045be9`)
- `apps/android/app/src/main/java/com/encep/app/LocalConversationEngine.java` (blob `c87600708ffb4f0c8b155575468a70c55ed6459b`)
- `apps/android/app/src/main/java/com/encep/app/MainActivity.java` (blob `5841a031f7fe409d17a56bb45beb742d64859230`)
- `apps/android/app/src/test/java/com/encep/app/SmartIntelligenceCoreTest.java` (blob `21a0dfec120b6f7c51e6a57a9914be56956ad836`)

### Orchestrator dan batas SmartMock

- `apps/orchestrator/src/engine/smart-mock-engine.ts` adalah simulator deterministik: memilih spesialis dari metadata bersama, kemudian mengirim event lifecycle/assistant/collaboration dan event tool mock.
- Implementasi tersebut secara eksplisit tidak memanggil provider AI, tidak menjalankan tool nyata, dan tidak mengubah file.
- Tes Orchestrator menguji routing fixture bersama, determinisme, limit, event correlation/lifecycle, label simulasi, dan propagasi kegagalan callback.
- Hasil audit Fase 1 tetap membatasi klaim parity ke routing; kontrak event, cancellation, dan execution Android/Orchestrator belum terbukti setara.

File yang diperiksa:
- `apps/orchestrator/src/engine/smart-mock-engine.ts` (blob `532ab3b58fa9c9bee2d1b635e409b38ce031ae32`)
- `apps/orchestrator/src/engine/smart-mock-engine.test.ts` (blob `56d5d1dc04f2e7a04e0534231db5b2275c49be21`)

## Gap baseline yang dapat dinyatakan

1. Smart Intelligence Core Android saat ini adalah rule-based classifier/planner, bukan reasoning model atau provider-backed intelligence.
2. Klasifikasi domain dan langkah-langkahnya ditulis langsung sebagai keyword/template; belum ada kontrak terstruktur untuk intent, context, confidence, evidence, clarification, atau output schema.
3. Pemilihan spesialis adalah rekomendasi saja; belum ada handoff tugas nyata dari Core Android ke Orchestrator yang dibuktikan dalam jalur ini.
4. Tes Core Android masih sangat kecil dibanding variasi bahasa, prompt ambigu, prompt campuran, input panjang, batasan konteks, dan fallback yang perlu dipertimbangkan setelah perilaku target disepakati.
5. Batas antara Core, SmartMock, dan kapabilitas generatif/provider harus dipertahankan dengan jelas. Fase 24 secara terpisah bernama AI Provider Infrastructure; audit ini tidak mengasumsikan Fase 2 harus membangun integrasi provider sebelum dependency tersebut.

## Blocker keputusan / langkah berikutnya

**Blocker utama: spesifikasi Fase 2 dan acceptance gate fase belum cukup eksplisit di ROADMAP.txt untuk mengarahkan perubahan perilaku secara aman.** Ini bukan blocker teknis build; ini blocker definisi produk/acceptance.

Langkah aman setelah baseline ini:
1. Pertahankan implementasi yang ada dan label batas kemampuannya.
2. Turunkan kontrak dan tes hanya dari scope Fase 2 yang sudah ditetapkan atau dari keputusan pemilik proyek yang dicatat resmi.
3. Jangan menambah provider AI, dependency model, perubahan skema, jaringan, atau eksekusi agen nyata hanya berdasarkan dugaan bahwa "v2" harus generatif.
4. Setelah scope/gate Fase 2 jelas, pilih satu gap terukur, implementasikan kecil, lalu jalankan tes Android/Orchestrator yang relevan pada exact commit.

## Batas pemeriksaan

Ini adalah audit baca-saja berbasis source files pada baseline yang disebutkan. Tes dan build tidak dijalankan ulang dalam pemeriksaan ini. Tidak ada kode runtime, dependency, skema database, secret, resource Cloudflare, atau deployment produksi yang diubah.
