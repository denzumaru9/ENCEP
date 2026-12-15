# Fase 2 — Smart Intelligence Core v2: Acceptance Baseline

Status: **DISETUJUI PEMILIK PROYEK untuk implementasi** pada 2026-12-15.
Arsitektur: Android-first, deterministic, offline-first.
Implementasi acuan pertama: Android Java; adapter Orchestrator memakai kontrak semantik bersama.
Dokumen ini menetapkan kriteria kerja Fase 2 yang disetujui; penerimaan fase tetap menunggu bukti dan keputusan pemilik setelah verifikasi.

## Ruang lingkup yang disetujui

- Normalisasi input yang konservatif dan deterministik.
- Klasifikasi intent: conversation, explain, plan, explicit simulation, clarification, unsupported.
- Klasifikasi domain dan evidence yang benar-benar ditemukan pada input.
- Penilaian confidence kategorikal (bukan probabilitas terkalibrasi) dan prioritas awal.
- Pertanyaan klarifikasi untuk input kosong/ambigu atau multi-domain.
- Rencana awal dan rekomendasi spesialis yang tidak menugaskan atau mengeksekusi pekerjaan.
- Kontrak keputusan terstruktur versi 1 yang konsisten secara semantik di Android dan Orchestrator.
- Jalur Android dasar tetap offline dan tidak mensyaratkan login, server, atau provider AI.
- Simulasi SmartMock hanya melalui perintah eksplisit dan tetap berlabel simulasi.

## Acceptance criteria Fase 2

| ID | Kriteria | Bukti wajib |
|---|---|---|
| SIC2-01 | Input null, kosong, dan whitespace tidak menyebabkan crash dan ditangani konsisten. | Unit tests Android dan TypeScript. |
| SIC2-02 | Intent utama dibedakan sesuai fixture yang disepakati. | Fixture dan tes positif/negatif pada kedua target. |
| SIC2-03 | Domain dideteksi dengan evidence yang bersumber dari token input; multi-domain tidak dipaksa diam-diam ke satu domain. | Tes domain tunggal, campuran, batas token, dan evidence. |
| SIC2-04 | Input yang memerlukan konteks tambahan menghasilkan satu pertanyaan klarifikasi, termasuk perintah plan/simulasi eksplisit tanpa payload. | Tes input kosong, multi-domain, dan prefix perintah tanpa isi. |
| SIC2-05 | Kontrak CoreDecision berversi dan field/enumnya bertipe serta tervalidasi oleh compiler. | Typecheck/build TypeScript dan compile/test Android. |
| SIC2-06 | Confidence adalah kategori LOW/MEDIUM/HIGH, bukan angka probabilitas atau izin tindakan. | Kontrak, output, dan tes. |
| SIC2-07 | Rekomendasi spesialis bersifat informatif dan tidak membuat task atau memicu eksekusi. | Tes adapter dan batasan output. |
| SIC2-08 | Simulasi hanya dipicu oleh prefix eksplisit mock: atau simulasikan:. | Tes explicit-vs-implicit dan regression SmartMock. |
| SIC2-09 | Intent/domain yang tidak didukung menghasilkan fallback jujur tanpa klaim kapabilitas. | Tes unsupported dan fallback. |
| SIC2-10 | Alur Core Android tidak menambahkan dependency jaringan, login, atau provider AI. | Review diff/dependency dan tes offline Android. |
| SIC2-11 | Android dan Orchestrator menghasilkan keputusan semantik yang konsisten untuk kasus representatif yang sama. | Tes kontrak di kedua target pada exact SHA. |
| SIC2-12 | Tes regresi SmartMock yang telah diterima tetap lulus. | Workflow SmartMock dan regression suite pada exact SHA. |
| SIC2-13 | Build, typecheck, lint, dan test yang relevan lulus pada exact commit. | GitHub Actions checks pada exact SHA. |

## Catatan perilaku command

- Prefix `rencanakan:` atau `buat rencana:` tanpa isi harus meminta klarifikasi, bukan menghasilkan rencana kosong.
- Prefix `mock:` atau `simulasikan:` tanpa isi harus meminta input; simulasi tidak boleh dimulai.
- Perintah simulasi dengan payload hanya mengarah ke SmartMock dan tetap berlabel simulasi.

## Batas yang tidak termasuk

- Provider/model AI generatif atau inference eksternal.
- Eksekusi tool nyata, file editing, shell, browser automation, atau kontrol perangkat.
- Penugasan agen nyata, event protocol terpadu, cancellation, dan execution contract.
- Persistent memory, knowledge retrieval, sinkronisasi cloud, perubahan database, dan layanan berbayar.
- Confidence tidak boleh diperlakukan sebagai probabilitas terkalibrasi atau otorisasi.

## Urutan implementasi

1. Kontrak bersama dan analyzer TypeScript.
2. Analyzer Android serta integrasi ke alur percakapan lokal.
3. Adapter Orchestrator tanpa side effect.
4. Tes kontrak, unit, negative, offline, dan regresi.
5. Build/CI pada exact SHA, review diff, lalu laporan bukti.
6. Penerimaan Fase 2 tetap memerlukan keputusan eksplisit pemilik proyek.
