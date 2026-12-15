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
| 1 | Tetapkan ruang lingkup dan kontrak Core | Batas tanggung jawab, request/result contract, serta hubungan Core dengan SmartMock terdokumentasi dan ditinjau | Terdokumentasi; disetujui sebagai basis implementasi, bukan acceptance gate resmi |
| 2 | Susun struktur input dan output | Model terstruktur untuk request, intent, context, status, capability label, route, dan response | Diimplementasikan; unit tests lulus |
| 3 | Tingkatkan pemahaman intent | Klasifikasi lokal deterministik dengan kategori dan evidence yang dapat diuji | Diimplementasikan; regression tests lulus |
| 4 | Tambahkan pemahaman konteks jangka pendek | Memakai beberapa pesan terakhir secara terbatas, berurutan, dan memiliki provenance; menafsirkan follow-up dan jawaban afirmatif | Implementasi multi-turn window (maks. 6 pesan/2.000 karakter) dan regression tests; Android Offline Core SUCCESS pada exact head b07cff9 |
| 5 | Tambahkan confidence dan evidence | Tingkat keyakinan yang tidak memberi presisi palsu serta sinyal pendukung keputusan | Diimplementasikan; confidence konservatif dan evidence diuji |
| 6 | Tangani ambiguitas | Status/pertanyaan klarifikasi saat informasi tidak cukup, alih-alih menebak | Diimplementasikan; prompt ambigu dan multi-domain diuji |
| 7 | Perjelas mekanisme routing | Keputusan local, cloud-candidate, atau unsupported beserta alasan; rekomendasi spesialis tetap bukan handoff | Diimplementasikan; cloud-candidate hanya metadata, tanpa provider invocation |
| 8 | Pisahkan Core dan SmartMock | Batas analisis, rekomendasi, simulasi, dan eksekusi nyata tetap tegas | Diimplementasikan; SmartMock tetap simulasi dan rekomendasi bukan eksekusi |
| 9 | Perluas pengujian | Regression tests untuk intent, prompt ambigu/campuran, konteks, input boundary, offline/fallback, dan determinisme | Tes multi-turn terbaru termasuk dalam Android Offline Core SUCCESS dan Workspace Validation SUCCESS pada exact head b07cff9 |
| 10 | Validasi integrasi Android | Alur aplikasi memakai kontrak Core secara konsisten dan tetap berfungsi pada kondisi lokal/offline | Integrasi diuji melalui Android unit tests dan APK build; uji perangkat nyata masih diperlukan |

## 3. Batas fase dan dependency

### Termasuk dalam arah kerja Fase 2

- Fondasi pemahaman lokal yang deterministik dan dapat diuji.
- Kontrak input/output terstruktur dan capability labels yang jujur.
- Penanganan intent, short-term context beberapa pesan terakhir, evidence, confidence, dan klarifikasi.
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
5. Minimal context: maksimal 6 pesan sebelumnya dan 2.000 karakter, urutan kronologis, provenance peran, hanya digunakan bila relevan dan diizinkan.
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


## 7. Snapshot validasi implementasi (2026-12-15)

Exact PR head yang divalidasi: `b07cff9646b894212528b18d28081bec5f1f7ad9`.

Workflow GitHub Actions pada exact head tersebut:
- Android Offline Core, run `49500133081`: SUCCESS (unit tests, debug APK, release APK dan signing verification).
- ENCEP Workspace Validation, run `49500132952`: SUCCESS (TypeScript, backend tests, workspace build, dependency checks).
- Phase 1 SmartMock shared fixtures, run `49500132996`: SUCCESS.
- ECEP-S5 Quality and Security Gate, run `49500132975`: SUCCESS (isolated container boundary, dependency audit, full-history secret scan, dan verifikasi branch).

Batas bukti:
- Validasi ini membuktikan hasil CI pada exact head tersebut, bukan acceptance Fase 2.
- Uji interaksi pada perangkat Android fisik belum dibuktikan oleh CI.
- Belum ada provider AI/cloud invocation; cloud route tetap metadata.
- Belum ada persistent memory, real specialist handoff, atau eksekusi tool/file nyata.
- PR tetap Draft/open dan belum di-merge. Penerimaan fase tetap keputusan eksplisit pemilik proyek.


## 8. Perbaikan percakapan Android dan pemahaman input (2026-12-15)

Paket perbaikan lanjutan pada branch PR #56, tetap dalam ruang lingkup Fase 2:

- **Chat UI:** teks pesan pengguna menggunakan wrapping multi-baris, tanpa ellipsize, tanpa batas jumlah baris, ukuran bubble mengikuti isi, dan lebar maksimum 85% layar. Pesan pendek tetap wrap_content. Margin kiri bubble dikoreksi agar batas maksimum dapat dipakai di dalam baris chat.
- **Konteks:** DAO mengambil maksimal 6 pesan sebelum pesan baru (termasuk giliran pengguna dan ENCEP), disusun kronologis, diberi penanda peran, dan dibatasi 500 karakter per pesan serta 2.000 karakter total. Ini adalah short-term context, bukan long-term memory.
- **Input singkat:** ya, bisa, tidak, dan oke diperlakukan sebagai jawaban valid, bukan otomatis unsupported.
- **Input acak:** heuristik konservatif mendeteksi pola huruf dengan rangkaian konsonan tidak wajar; tidak memakai jumlah karakter sebagai satu-satunya penentu. Respons meminta pengguna menulis ulang.
- **Instruksi perkenalan:** frasa seperti “bisakah kamu memperkenalkan diri” dikenali sebagai permintaan perkenalan ENCEP, dengan penjelasan jujur bahwa mode ini rule-based dan belum memakai model generatif.
- **Fallback:** jawaban singkat, teks yang kemungkinan acak, instruksi belum lengkap, dan domain yang belum didukung memiliki respons berbeda.

File yang diubah:
- apps/android/app/src/main/java/com/encep/app/MainActivity.java
- apps/android/app/src/main/java/com/encep/app/LocalMessageDao.java
- apps/android/app/src/main/java/com/encep/app/SmartIntelligenceCore.java
- apps/android/app/src/main/java/com/encep/app/LocalConversationEngine.java
- apps/android/app/src/test/java/com/encep/app/SmartIntelligenceCoreStructuredTest.java

Tes regresi baru mencakup input acak bdjsjdn, jawaban pendek ya/bisa/tidak/oke, konteks percakapan tepercaya, beberapa turn konteks, dan jawaban afirmatif pada pertanyaan perkenalan. CI pada exact head b07cff9646b894212528b18d28081bec5f1f7ad9 telah selesai: Android Offline Core run 49500133081, Workspace Validation run 49500132952, ECEP-S5 run 49500132975, dan SmartMock fixtures run 49500132996 semuanya SUCCESS. Uji visual/interaksi di perangkat Android fisik masih belum dilakukan. Perubahan ini tidak mengubah acceptance gate resmi atau status penerimaan Fase 2.

## 9. Arsitektur tiga lapisan memori (2026-12-15)

Rancangan ini dicatat dalam rundown agar batas tanggung jawab memori jelas. Implementasinya dibagi menurut fase resmi; bagian ini tidak memindahkan acceptance gate Fase 23 ke Fase 2.

| Lapisan | Fungsi | Fase dan status |
|---|---|---|
| Short-term memory / conversation context | Memahami beberapa pesan terakhir dalam percakapan aktif, termasuk pesan pengguna dan balasan ENCEP. Window dibatasi jumlah pesan dan karakter, urutan kronologis, serta provenance. | **Fase 2:** termasuk scope. Implementasi awal mengambil maksimal 6 pesan sebelum input saat ini dan membatasi gabungan konteks hingga 2.000 karakter. |
| Long-term memory | Menyimpan preferensi, identitas yang diberikan secara sukarela, dan fakta yang secara eksplisit diizinkan pengguna. Harus ada persetujuan, transparansi, provenance, kontrol lihat/ubah/hapus, dan pemisahan data sensitif. | **Fase 23 — Persistent Memory System:** dependency/fase tersendiri; tidak diimplementasikan pada Fase 2. |
| Conversation history | Arsip percakapan lengkap yang dapat dibuka kembali dan dicari. Riwayat bukan memori dan tidak otomatis dipakai seluruhnya sebagai konteks. | Penyimpanan lokal dan tampilan History sudah tersedia secara parsial pada aplikasi Android; pencarian dan kebijakan retensi perlu mengikuti fase terkait. |

### Batas perilaku

1. Short-term context hanya jendela konteks kerja, bukan penyimpanan preferensi lintas percakapan.
2. Tidak ada auto-promotion dari chat/history ke long-term memory.
3. Long-term memory kelak harus opt-in per item atau melalui persetujuan yang jelas; pengguna dapat melihat, memperbarui, dan menghapus data yang tersimpan.
4. Conversation history tetap terpisah dari memory store; mengambil riwayat lama harus melalui mekanisme pencarian/retrieval yang terukur.
5. Konteks yang tidak tersedia, tidak tepercaya, atau tidak cukup jelas tidak boleh dipakai untuk menebak. ENCEP harus meminta klarifikasi.
6. Fase 2 hanya mengerjakan short-term context. Implementasi long-term memory, memory extraction, retrieval lintas sesi, dan pengelolaan lifecycle ditunda ke Fase 23.

### Pekerjaan short-term context pada Fase 2

- DAO mengambil maksimal enam pesan sebelumnya dari percakapan aktif, tidak termasuk pesan baru yang sedang diproses.
- MainActivity menyusun konteks kronologis dengan penanda peran Pengguna/ENCEP, batas 500 karakter per pesan dan 2.000 karakter total.
- SmartIntelligenceCore memanfaatkan konteks tepercaya untuk follow-up; jawaban afirmatif pada pertanyaan perkenalan dipetakan ke respons perkenalan yang sudah tersedia.
- Regression tests mencakup beberapa turn dan jawaban afirmatif kontekstual.
- Batas: heuristic ini bukan pemahaman bahasa umum dan belum mengerjakan seluruh ragam jawaban afirmatif atau intent multi-turn.

## 10. Pembaruan validasi exact head (2026-12-15)

PR #56 head `b07cff9646b894212528b18d28081bec5f1f7ad9` telah divalidasi oleh empat workflow:
- Android Offline Core run `49500133081`: SUCCESS.
- ENCEP Workspace Validation run `49500132952`: SUCCESS.
- ECEP-S5 Quality and Security Gate run `49500132975`: SUCCESS.
- Phase 1 SmartMock shared fixtures run `49500132996`: SUCCESS.

Dengan demikian, tes regresi short-term context yang ditambahkan pada branch tercakup dalam workflow Android Offline Core yang berhasil. Hasil ini tidak menggantikan pengujian manual pada perangkat Android fisik dan tidak menjadi penerimaan resmi Fase 2.

Pekerjaan yang masih terbuka pada jalur Fase 2:
1. Pengujian alur percakapan multi-turn dan tampilan bubble pada perangkat Android fisik.
2. Pemeriksaan akhir integrasi Android berdasarkan perilaku nyata, bukan hanya unit test/build.
3. Review akhir scope dan acceptance gate resmi bersama pemilik proyek.

PR #56 tetap Draft/open dan belum di-merge. Tidak ada deployment produksi, provider invocation, persistent memory, atau perubahan database produksi.

## 11. Pembaruan validasi pada exact head terbaru (2026-12-15)

Exact PR #56 head yang diperiksa: `4332823099aa834958e34bb975f00b520c3c90d8`.
Keempat workflow GitHub Actions pada exact head tersebut telah selesai dengan status SUCCESS:
- ENCEP Workspace Validation, run `49503072812`.
- Phase 1 SmartMock shared fixtures, run `49503072813`.
- Android Offline Core, run `49503072856`.
- ECEP-S5 Quality and Security Gate, run `49503072769`.

Ini memperbarui bukti CI dari snapshot historis `b07cff...`; hasil lama tetap dicatat sebagai riwayat dan tidak dipakai sebagai bukti untuk head terbaru. CI sukses tidak menggantikan uji perangkat Android fisik atau keputusan penerimaan pemilik proyek. PR #56 masih Draft/open, belum di-merge, dan Fase 2 belum diterima. Uji multi-turn/tampilan chat pada perangkat Android fisik serta review acceptance akhir tetap terbuka. Tidak ada merge atau deployment produksi yang dilakukan.
