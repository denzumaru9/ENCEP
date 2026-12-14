# Keputusan Arsitektur: Otak AI Hybrid ENCEP

Tanggal: 2026-12-14
Status: DISETUJUI SEBAGAI ARAH ARSITEKTUR; BELUM DIIMPLEMENTASIKAN
Pemilik keputusan: Pemilik proyek ENCEP
Roadmap: Fase 0 aktif; implementasi provider dipetakan ke Fase 24 dan Fase 25.

## Keputusan

ENCEP menggunakan arsitektur hybrid:
- Saat online, ENCEP dapat menggunakan model AI cloud melalui provider API.
- Saat offline, ENCEP tetap menyediakan kemampuan lokal yang benar-benar tersedia, seperti membaca/menyimpan percakapan, mengakses data lokal, dan fungsi deterministik yang telah diuji.
- Model lokal opsional dapat ditambahkan kemudian jika perangkat/komputer runtime memenuhi persyaratan resource dan evaluasi kualitas.
- Satu identitas asisten tetap bernama Encep. Provider/model adalah mesin di belakangnya, bukan persona atau asisten lain yang ditampilkan kepada pengguna.

## Prinsip arsitektur

1. **Provider-neutral**: aplikasi bergantung pada kontrak internal, bukan SDK/vendor tertentu. Provider dapat diganti tanpa mengubah UX dan logika inti.
2. **Capability-aware routing**: router memilih jalur cloud atau lokal berdasarkan konektivitas, ketersediaan provider, dukungan modalitas, kebijakan data, dan batas biaya.
3. **Honest offline behavior**: ketika offline, ENCEP tidak boleh berpura-pura melakukan penalaran generatif cloud. UI/response harus membedakan jawaban model, fungsi lokal, cache, dan fallback.
4. **Conversation continuity**: riwayat dan konteks percakapan dikelola oleh ENCEP. Konteks yang dikirim ke provider dibatasi pada kebutuhan permintaan dan kebijakan privasi.
5. **Secure secret handling**: API key tidak boleh ditanam di APK, repository, log, atau file konfigurasi publik. Akses provider cloud harus melalui backend/gateway tepercaya atau mekanisme secret management yang sesuai; jangan menaruh secret permanen di aplikasi Android.
6. **Resilience**: timeout, retry terbatas, cancellation, rate limit, error mapping, dan fallback lokal harus memiliki perilaku eksplisit.
7. **Cost control**: provider/model dipilih dengan kebijakan biaya dan batas penggunaan yang dapat dikonfigurasi. Tidak ada provisioning atau penggunaan layanan berbayar tanpa persetujuan pemilik.
8. **Data minimization**: kirim hanya konteks yang diperlukan. Jangan mengirim memori/riwayat lengkap secara otomatis.
9. **Auditable**: catat provider/model, mode, latency, token/cost metadata jika tersedia, hasil routing, dan error tanpa mencatat secret atau isi sensitif yang tidak diperlukan.
10. **Low-resource Android**: Android tetap menjadi client ringan. Inferensi lokal berat tidak menjadi persyaratan pada HP RAM rendah; runtime lokal dapat berada pada komputer terotorisasi bila kelak dibangun.

## Komponen target

- **ENCEP Client (Android)**: UI, riwayat lokal, status online/offline, pengiriman permintaan ke gateway, dan rendering hasil.
- **AI Gateway / Backend**: autentikasi aplikasi, validasi permintaan, policy enforcement, rate/cost limits, secret isolation, dan provider dispatch.
- **Provider Adapter**: kontrak seragam untuk chat completion/response, streaming bila didukung, error, usage, dan capability metadata.
- **Model Router**: memilih cloud/local/fallback sesuai kebijakan dan kapabilitas.
- **Local Capability Runtime**: penyimpanan, retrieval lokal, fungsi deterministik, dan model lokal opsional setelah dievaluasi.
- **Conversation Context Service**: memilih potongan konteks yang relevan dan diizinkan, bukan mengirim seluruh riwayat secara membabi buta.
- **Observability & Evaluation**: metrik kualitas, latency, availability, penggunaan resource, dan biaya.

## Alur saat online

1. Android mengirim permintaan ke backend/gateway dengan identitas sesi dan konteks minimum.
2. Gateway memvalidasi identitas, batas penggunaan, ukuran input, dan kebijakan data.
3. Router memeriksa provider yang tersedia dan kemampuan yang dibutuhkan.
4. Adapter mengirim permintaan ke provider terpilih menggunakan secret sisi server.
5. Hasil divalidasi, dinormalisasi, dan dikembalikan ke ENCEP.
6. Metadata operasional dicatat tanpa membocorkan secret.

## Alur saat offline

1. ENCEP mendeteksi tidak tersedianya jaringan/provider.
2. Percakapan dan data lokal tetap dapat dibaca serta disimpan.
3. Permintaan diarahkan hanya ke kemampuan lokal yang tersedia dan telah diuji.
4. Jika permintaan membutuhkan model cloud atau kemampuan yang belum tersedia, ENCEP menjelaskan keterbatasannya dan tidak mengarang hasil.
5. Permintaan cloud tidak dikirim diam-diam ketika koneksi kembali; pengguna tetap mengendalikan pengiriman.

## Tahapan dan batas roadmap

- **Fase 0 (aktif)**: hanya dokumentasi keputusan, audit repository, serta memastikan perilaku offline yang sudah ada dilabeli secara jujur. Tidak membangun integrasi provider baru pada tahap ini.
- **Fase 24 — AI Provider Infrastructure**: kelak membangun kontrak provider, gateway, adapter, routing dasar, error/timeout, secret boundary, dan pengujian integrasi.
- **Fase 25 — Free & Low-Cost Runtime**: kelak mengevaluasi provider/model hemat biaya, kuota, routing biaya, cache yang aman, serta runtime lokal opsional.
- **Fase 23 — Persistent Memory System**: pengelolaan memori persisten menjadi dependency terkait; konteks harus dapat dipilih dan dikendalikan, bukan otomatis dikirim seluruhnya.
- **Fase 26 — Advanced Security Hardening**: memperkuat threat model, permission, audit, dan perlindungan data/provider.
- Urutan dan acceptance gate 31 fase resmi tidak berubah. Keputusan ini tidak memajukan fase aktif.

## Acceptance criteria sebelum implementasi provider

1. Kontrak provider dan capability model terdokumentasi dan diuji.
2. API key tidak pernah berada di APK, repository, atau log.
3. Gateway memvalidasi permintaan dan menerapkan rate/cost limits.
4. Timeout, cancellation, retry, rate-limit, provider failure, dan fallback diuji.
5. Mode online/offline terlihat jelas dan tidak mengklaim kemampuan yang tidak tersedia.
6. Konteks yang dikirim dapat dibatasi dan memiliki kebijakan privasi.
7. Pengujian membuktikan Android tetap ringan dan tidak bergantung pada inferensi lokal berat.
8. Biaya, provider, retensi data, dan batas penggunaan ditinjau sebelum layanan berbayar diaktifkan.
9. Seluruh bukti ditautkan ke commit SHA dan fase roadmap terkait.

## Belum diputuskan

Vendor/model cloud, skema harga, deployment gateway, provider lokal, model spesifik, streaming protocol, dan target latency belum dipilih. Keputusan tersebut memerlukan evaluasi pada Fase 24/25; tidak boleh diasumsikan dari dokumen ini.

## Status implementasi

Dokumen keputusan ini adalah spesifikasi arsitektur, bukan bukti bahwa otak generatif cloud/local telah aktif. Pada saat pencatatan, integrasi provider hybrid belum diimplementasikan atau divalidasi.
