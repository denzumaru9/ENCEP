# Fase 2 — Smart Intelligence Core v2: work plan

Tanggal pencatatan: 2026-12-15
Repository: denzumaru9/encep
Fase aktif: Fase 2 — Smart Intelligence Core v2
Arah arsitektur yang dipilih pemilik proyek: **C — fondasi lokal dengan cloud intelligence opsional**
Status dokumen: **rundown kerja untuk review; bukan perubahan acceptance gate resmi dan bukan bukti implementasi/penyelesaian fase**

## 1. Tujuan kerja

Memperkuat fondasi Smart Intelligence Core agar ENCEP dapat memproses permintaan secara lokal dengan kontrak yang jelas, hasil terstruktur, konteks yang relevan, penanganan ambiguitas, dan keputusan kapabilitas/routing yang jujur. Fondasi inti harus tetap dapat digunakan tanpa koneksi jaringan.

Cloud intelligence merupakan jalur opsional dalam arsitektur jangka panjang. Keputusan arsitektur C tidak mengotorisasi integrasi provider, pemanggilan jaringan, atau layanan berbayar pada Fase 2.

Rundown ini menerjemahkan arah kerja yang dibahas menjadi urutan pelaksanaan. Karena ROADMAP.txt saat ini belum merinci acceptance gate teknis Fase 2, daftar di bawah adalah rencana kerja yang perlu ditinjau dan diselaraskan dengan pemilik proyek; bukan gate resmi yang ditetapkan sepihak.

## 2. Urutan pekerjaan

| No. | Pekerjaan | Hasil kerja yang dituju | Status |
|---:|---|---|---|
| 1 | Tetapkan ruang lingkup dan kontrak Core | Batas tanggung jawab, request/result contract, serta hubungan Core dengan SmartMock terdokumentasi dan ditinjau | Direncanakan |
| 2 | Susun struktur input dan output | Model terstruktur untuk request, intent, context, status, capability label, route, dan response | Direncanakan |
| 3 | Tingkatkan pemahaman intent | Klasifikasi lokal deterministik dengan kategori dan evidence yang dapat diuji | Direncanakan |
| 4 | Tambahkan pemahaman konteks | Pemanfaatan konteks percakapan yang relevan, terbatas, dan memiliki provenance | Direncanakan |
| 5 | Tambahkan confidence dan evidence | Tingkat keyakinan yang tidak memberi presisi palsu serta sinyal pendukung keputusan | Direncanakan |
| 6 | Tangani ambiguitas | Status/pertanyaan klarifikasi saat informasi tidak cukup, alih-alih menebak | Direncanakan |
| 7 | Perjelas mekanisme routing | Keputusan local, cloud-candidate, atau unsupported beserta alasan; rekomendasi spesialis tetap bukan handoff | Direncanakan |
| 8 | Pisahkan Core dan SmartMock | Batas analisis, rekomendasi, simulasi, dan eksekusi nyata tetap tegas | Direncanakan |
| 9 | Perluas pengujian | Regression tests untuk intent, prompt ambigu/campuran, konteks, input boundary, offline/fallback, dan determinisme | Direncanakan |
| 10 | Validasi integrasi Android | Alur aplikasi memakai kontrak Core secara konsisten dan tetap berfungsi pada kondisi lokal/offline | Direncanakan |

## 3. Batas fase dan dependency

### Termasuk dalam arah kerja Fase 2

- Fondasi pemahaman lokal yang deterministik dan dapat diuji.
- Kontrak input/output terstruktur dan capability labels yang jujur.
- Penanganan intent, konteks relevan, evidence, confidence, dan klarifikasi.
- Keputusan routing tanpa pemanggilan provider.
- Pemisahan yang jelas antara rekomendasi spesialis, SmartMock, dan eksekusi nyata.
- Integrasi serta pengujian jalur Android yang relevan.

### Tidak termasuk dalam Fase 2 berdasarkan rundown ini

- Integrasi SDK/provider AI, API key, gateway, atau pemanggilan model cloud.
- Layanan berbayar atau deployment infrastruktur provider.
- Model lokal berat sebagai prasyarat Android.
- Persistent memory penuh.
- Handoff dan eksekusi agen/tool/file nyata.
- Perubahan skema atau database produksi yang tidak dibutuhkan oleh kontrak yang disetujui.

Pemetaan fase terkait:
- **Fase 5 — General Intelligence & Multidisciplinary Reasoning:** kemampuan reasoning lintas disiplin yang lebih luas.
- **Fase 23 — Persistent Memory System:** sistem memori persisten.
- **Fase 24 — AI Provider Infrastructure:** provider, adapter/gateway, konfigurasi, dan integrasi layanan AI.
- **Fase 25 — Free & Low-Cost Runtime:** evaluasi dan penyediaan runtime hemat biaya.

Pemetaan ini menjaga dependency dan tidak memindahkan scope fase-fase tersebut ke Fase 2.

## 4. Prinsip implementasi

1. Local-first: kapabilitas lokal yang sudah tersedia tidak boleh bergantung pada jaringan.
2. Provider-neutral: Core tidak mengimpor SDK provider atau menyimpan secret provider.
3. Honest capability: rule-based, simulasi, fallback, dan model generatif tidak boleh disamakan.
4. No silent cloud handoff: tidak ada pengiriman prompt tertunda otomatis saat koneksi pulih.
5. Minimal context: hanya konteks relevan dan diizinkan yang dipakai.
6. SmartMock tetap simulasi; rekomendasi spesialis bukan bukti task dijalankan.
7. Perubahan harus kecil, terukur, dan diuji pada commit yang tepat.
8. Jangan menambahkan dependency, layanan, atau perubahan arsitektur tanpa alasan yang terhubung ke scope yang disetujui.

## 5. Bukti yang perlu dikumpulkan selama pengerjaan

- Kontrak dan tipe/enum yang ditinjau.
- Tes unit/regresi untuk setiap perilaku yang diimplementasikan.
- Bukti bahwa jalur lokal/offline tidak memerlukan provider.
- Bukti bahwa status ambiguity/fallback/unsupported tidak menghasilkan klaim kemampuan palsu.
- Bukti SmartMock tetap berlabel simulasi dan tidak mengeksekusi tool/file.
- Hasil build/test Android dan pemeriksaan workspace yang relevan pada exact commit.
- Review diff dan catatan batasan yang masih tersisa.

Bukti tersebut membantu review. Bukti CI saja tidak berarti Fase 2 diterima; penerimaan tetap memerlukan keputusan eksplisit pemilik proyek setelah acceptance gate resmi ditetapkan dan dipenuhi.

## 6. Status dan tata kelola

- Baseline pemeriksaan dicatat di docs/phase2/SMART_INTELLIGENCE_CORE_V2_BASELINE.md.
- Kontrak teknis usulan dicatat di docs/phase2/SMART_INTELLIGENCE_CORE_V2_CONTRACT_PROPOSAL.md.
- Rundown ini melengkapi kedua dokumen tersebut sebagai urutan kerja.
- Perubahan terhadap tujuan fase, dependency, milestone, atau acceptance gate resmi harus diselaraskan melalui ROADMAP.txt dan persetujuan pemilik proyek.
- Tidak ada pekerjaan pada dokumen ini yang dengan sendirinya menyatakan Fase 2 selesai, diterima, atau siap produksi.

## Referensi

- ROADMAP.txt — roadmap resmi dan status fase aktif.
- docs/phase2/SMART_INTELLIGENCE_CORE_V2_BASELINE.md — hasil pemeriksaan baseline.
- docs/phase2/SMART_INTELLIGENCE_CORE_V2_CONTRACT_PROPOSAL.md — proposal kontrak teknis.
- docs/architecture/HYBRID_AI_RUNTIME_DECISION.md — keputusan arah arsitektur hybrid.

**Ringkasan:** Fase 2 dikerjakan dengan membangun fondasi kecerdasan lokal yang terstruktur, dapat diuji, dan jujur terhadap kapabilitasnya; cloud tetap opsional dan integrasi provider ditangani pada fase yang sesuai.
