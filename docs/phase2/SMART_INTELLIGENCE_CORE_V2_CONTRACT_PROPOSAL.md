# Fase 2 — Smart Intelligence Core v2: contract proposal

Tanggal: 2026-12-15  
Arah arsitektur pemilik: **C — local foundation dengan cloud intelligence opsional**  
Status: **proposal teknis untuk review; bukan acceptance gate resmi dan bukan bukti implementasi**

## 1. Tujuan dan batas fase

Fase 2 memperkuat fondasi kecerdasan lokal ENCEP agar permintaan dapat dipahami, diklasifikasikan, diberi konteks relevan, dan menghasilkan respons terstruktur. Fondasi lokal harus tetap berfungsi tanpa jaringan.

Arsitektur jangka panjang bersifat hybrid: saat online, jalur cloud dapat dipilih jika provider dan kebijakan mengizinkan; saat offline atau cloud tidak tersedia, ENCEP hanya menggunakan kapabilitas lokal yang benar-benar tersedia. Keputusan C **tidak** berarti integrasi provider cloud dibangun pada Fase 2.

Scope Fase 2 yang diusulkan:
- Kontrak request/result, intent, context, confidence, evidence, clarification, dan capability labels.
- Pemahaman lokal deterministik yang diuji dan tidak diklaim sebagai generative AI.
- Keputusan routing yang membedakan local capability, cloud-eligible request, dan unsupported request.
- SmartMock tetap simulator terpisah dari reasoning dan eksekusi nyata.
- Kontrak internal yang dapat dipakai fase provider berikutnya tanpa memilih vendor atau menambahkan SDK provider sekarang.

Dokumen ini tidak mengubah urutan, dependency, atau acceptance gate resmi 31 fase dalam `ROADMAP.txt`.

## 2. Prinsip wajib

1. **Local-first availability:** riwayat, penyimpanan, klasifikasi lokal, dan fungsi deterministik yang tersedia tidak bergantung pada jaringan.
2. **Honest capability labels:** bedakan `local_rule_based`, `cloud_model`, `cached`, dan `fallback`. Jangan menyebut rule-based sebagai AI generatif.
3. **Provider-neutral:** Core tidak mengimpor SDK provider dan tidak menyimpan API key.
4. **Policy before routing:** keputusan mempertimbangkan konektivitas, kapabilitas runtime, kebijakan data, izin pengguna, dan batas penggunaan.
5. **No silent cloud handoff:** jangan mengirim prompt tertunda otomatis ketika koneksi pulih.
6. **Minimal context:** hanya konteks relevan dan diizinkan yang boleh diteruskan; riwayat penuh tidak dikirim secara default.
7. **No execution implication:** rekomendasi spesialis/rencana bukan bukti agen atau tool menerima maupun menjalankan tugas.
8. **Low-resource client:** Android tetap ringan; model lokal berat bukan prasyarat perangkat.
9. **Deterministic fallback:** kegagalan/ketiadaan kapabilitas menghasilkan status yang dapat diuji, bukan jawaban rekaan.
10. **Auditable:** catat alasan routing tanpa secret atau konten sensitif yang tidak diperlukan.

## 3. Kontrak konseptual input

Struktur internal request yang diusulkan:

| Field | Makna |
|---|---|
| `requestId` | ID unik korelasi permintaan |
| `conversationId` | ID percakapan/sesi |
| `text` | Teks pengguna setelah validasi |
| `locale` | Bahasa/locale bila diketahui |
| `context` | Potongan konteks relevan, dengan sumber dan izin |
| `capabilities` | Kapabilitas lokal runtime saat ini |
| `connectivity` | `online`, `offline`, atau `unknown` |
| `policy` | Batas privasi, consent, dan routing |

Input kosong, terlalu panjang, atau tidak valid harus ditangani eksplisit. Context item harus memiliki provenance; konten dari dokumen/retrieval tidak otomatis menjadi instruksi tepercaya.

## 4. Kontrak konseptual hasil

| Field | Makna |
|---|---|
| `requestId` | Korelasi dengan request |
| `intent` | Intent utama dan tambahan bila ada |
| `confidence` | Keyakinan terkalibrasi/kategori kualitatif, bukan presisi palsu |
| `evidence` | Sinyal pendukung klasifikasi |
| `clarification` | Pertanyaan bila informasi belum cukup |
| `route` | `local`, `cloud_candidate`, atau `unsupported` |
| `routeReason` | Alasan keputusan routing |
| `response` | Respons untuk pengguna |
| `capabilityLabel` | `local_rule_based`, `cloud_model`, `cached`, atau `fallback` |
| `limitations` | Batas kemampuan relevan |
| `specialistRecommendations` | Rekomendasi saja, bukan handoff |
| `status` | `completed`, `needs_clarification`, `unsupported`, atau `failed` |

Kontrak final harus memakai enum/tipe tervalidasi. Data yang tidak tersedia tidak boleh diisi dengan tebakan.

## 5. Aturan routing hybrid

1. Validasi request dan policy.
2. Periksa apakah kapabilitas lokal yang diperlukan tersedia.
3. Jika lokal cukup dan sesuai policy, pilih `local`.
4. Jika kebutuhan tidak tersedia lokal, koneksi ada, dan policy/izin mengizinkan cloud, tandai `cloud_candidate`. Pada Fase 2 ini hanya keputusan/kontrak; tidak ada panggilan provider.
5. Jika offline atau cloud tidak diizinkan/tersedia, gunakan fallback lokal yang jujur atau `unsupported`.
6. Jika input ambigu dan klarifikasi dapat menyelesaikannya, pilih `needs_clarification`.
7. Jangan mengirim prompt tertunda otomatis saat koneksi pulih.

Pemilihan provider/model, gateway, adapter, secret, biaya/kuota produksi tetap dipetakan ke Fase 24. Evaluasi runtime hemat biaya dan model lokal opsional tetap dipetakan ke Fase 25. Tidak ada vendor, model, layanan berbayar, atau target latency yang dipilih di sini.

## 6. Batas SmartMock dan Orchestrator

- SmartMock tetap simulator deterministik dan semua outputnya harus berlabel simulasi.
- Rekomendasi spesialis dari Core tidak otomatis membuat task, memanggil Orchestrator/tool, atau mengubah file.
- Handoff nyata, event protocol lintas client, cancellation, otorisasi eksekusi, dan lifecycle task memerlukan kontrak/integrasi serta acceptance tersendiri.
- Core tidak boleh melewati permission boundary hanya karena intent terdeteksi.

## 7. Matriks pengujian yang diusulkan

| Area | Kasus minimum | Hasil yang diharapkan |
|---|---|---|
| Intent | tiap domain yang didukung | klasifikasi stabil dan evidence relevan |
| Ambiguitas | prompt kurang konteks/multi-tafsir | klarifikasi, bukan tebakan |
| Mixed intent | beberapa kebutuhan dalam satu prompt | intent utama/tambahan atau klarifikasi |
| Bahasa | variasi bahasa/istilah sehari-hari | fallback aman, tanpa klaim palsu |
| Input boundary | kosong, whitespace, panjang berlebih | validasi/status eksplisit |
| Context | relevan, tidak relevan, sumber tak tepercaya | hanya konteks yang diizinkan dipakai |
| Offline | jaringan mati | local capability tetap berjalan; tanpa cloud call |
| Online tanpa provider | jaringan ada, provider tidak dikonfigurasi | fallback/unsupported |
| Cloud candidate | perlu kapabilitas cloud dan policy mengizinkan | hanya menandai kandidat; tanpa network call |
| SmartMock | perintah simulasi eksplisit | label simulasi; tidak ada eksekusi nyata |
| Determinism | input/capability sama | keputusan lokal konsisten |
| Regression | fixture Fase 1 | routing yang diterima tidak rusak |

Tes memeriksa status, capability label, route, routeReason, serta ketiadaan network/tool side effect yang dilarang, bukan hanya teks respons.

## 8. Urutan implementasi yang diusulkan

1. Turunkan kontrak menjadi tipe/enum internal minimal sesuai struktur proyek.
2. Tambahkan normalisasi request dan validasi input.
3. Tambahkan intent classification dan ambiguity handling dengan fixture.
4. Tambahkan hasil terstruktur dan capability labels tanpa mengubah SmartMock.
5. Tambahkan keputusan local/offline/cloud-candidate tanpa provider invocation.
6. Integrasikan ke adapter Android dengan satu identitas asisten Encep.
7. Jalankan tes/build relevan pada exact commit dan perbaiki akar kegagalan.
8. Review hasil bersama pemilik proyek sebelum menetapkan acceptance fase.

## 9. Usulan bukti review (bukan acceptance gate resmi)

- Kontrak input/output dan enum tervalidasi.
- Perilaku lokal/offline diuji tanpa provider/jaringan.
- Ambiguitas, input boundary, context, dan fallback memiliki regression tests.
- Tidak ada provider SDK, API key, atau network invocation baru pada Fase 2.
- SmartMock tetap terpisah dan berlabel simulasi.
- Rekomendasi spesialis tidak disajikan sebagai eksekusi.
- Fixture Fase 1 tetap lulus.
- Android tetap ringan dan tidak membutuhkan model lokal berat.

Pemilik proyek tetap menentukan apakah usulan ini cukup untuk menjadi scope/gate resmi Fase 2. Dokumen ini sendiri tidak menetapkan atau mengubah gate roadmap.

## 10. Tidak termasuk

Pemilihan/aktivasi provider, AI Gateway produksi, penyimpanan secret provider, layanan berbayar, deployment, inferensi berat di Android, persistent memory penuh, eksekusi agen/tool/file nyata, self-modification, dan perubahan database produksi.

## Referensi

- `ROADMAP.txt` — status Fase 2 dan urutan 31 fase.
- `docs/phase2/SMART_INTELLIGENCE_CORE_V2_BASELINE.md` — baseline Android/Orchestrator.
- `docs/architecture/HYBRID_AI_RUNTIME_DECISION.md` — keputusan hybrid dan batas Fase 24/25.

**Kesimpulan:** arah C diterjemahkan menjadi fondasi lokal yang jujur dan dapat diuji, dengan cloud sebagai jalur opsional untuk fase provider berikutnya. Dokumen ini belum mengaktifkan AI generatif cloud/offline, belum mengimplementasikan runtime, dan belum menyatakan Fase 2 diterima.
