# Keputusan Arsitektur — Android-First untuk Fase 2 ENCEP

- **Tanggal keputusan:** 2026-12-15
- **Pemutus:** Pemilik proyek ENCEP
- **Status:** DISETUJUI sebagai dasar spesifikasi resmi Fase 2
- **Fase:** 2 — Smart Intelligence Core v2
- **Rujukan:** `ROADMAP.txt`, bagian “Keputusan Arsitektur Pemilik Proyek — Android-First”

## Keputusan

Pemilik proyek menyetujui arah **Android-first dengan kontrak keputusan bersama** untuk Smart Intelligence Core v2.

1. Android menjadi platform utama dan implementasi referensi karena itulah aplikasi ENCEP yang digunakan pengguna saat ini.
2. Smart Intelligence Core harus offline-first. Kemampuan keputusan dasar tidak boleh bergantung wajib pada backend, login, koneksi internet, atau provider AI.
3. Kontrak semantik terstruktur `CoreDecision` menjadi acuan bersama. Android adalah implementasi utama; Orchestrator mengikuti kontrak melalui adapter.
4. Konsistensi Android dan Orchestrator berarti kesamaan makna keputusan/hasil untuk input yang sama sesuai fixture yang disepakati. Ini tidak mengharuskan event protocol, cancellation, dan execution contract disamakan dalam Fase 2.
5. Orchestrator berfungsi sebagai backend pendukung ketika kemampuan server diperlukan dan koneksi/otorisasi tersedia. Ia bukan dependency wajib untuk setiap keputusan Core.
6. Rekomendasi spesialis bukan penugasan dan bukan eksekusi. SmartMock tetap simulasi lokal dengan label yang jelas.

## Batas keputusan

Keputusan ini **tidak** menyetujui atau mengklaim bahwa hal berikut sudah dibangun:
- AI generatif/provider model;
- eksekusi tool nyata atau kontrol perangkat;
- persistent memory atau knowledge retrieval;
- orchestration execution nyata;
- sinkronisasi cloud wajib.

Kapabilitas tersebut tetap mengikuti fase roadmap dan dependency masing-masing.

## Status acceptance

Keputusan Android-first menetapkan arah arsitektur dan prioritas platform. Keputusan ini **bukan** acceptance gate lengkap dan bukan penerimaan Fase 2.

Kontrak `CoreDecision`, perilaku rinci, daftar fixture, serta kandidat acceptance criteria pada `docs/phase2/SMART_INTELLIGENCE_CORE_V2_PROPOSAL.md` tetap memerlukan tinjauan/persetujuan eksplisit sebelum dijadikan gate resmi. Tidak ada runtime implementation, perubahan database, deployment, atau merge yang diotorisasi oleh keputusan arsitektur ini.

## Konsekuensi teknis

- Kualitas offline Android menjadi prioritas verifikasi utama.
- Tes kontrak bersama memeriksa semantik keputusan; tes Orchestrator tidak boleh memaksa ketergantungan jaringan pada Android.
- Adapter Orchestrator boleh memiliki detail transport dan lifecycle sendiri selama batas semantik terdokumentasi.
- Setiap klaim implementasi harus disertai hasil tes pada exact commit SHA.
