# Proposal — Fase 2: Smart Intelligence Core v2

Status dokumen: **USULAN UNTUK DITINJAU PEMILIK PROYEK**  
Tanggal: 2026-12-15  
Basis audit: `main` pada baseline `9e34b2ddabbdb0c67b141c7d25f5d38a25f05d41`  
Fase produk: Fase 2 — Smart Intelligence Core v2  
Status gate: **BELUM RESMI DITETAPKAN** — seluruh perilaku dan kriteria di bawah menunggu tinjauan serta persetujuan pemilik proyek.

> Dokumen ini tidak mengubah ROADMAP.txt, urutan fase, dependency, atau acceptance gate resmi. Ini adalah bahan keputusan. Tidak ada implementasi runtime yang diotorisasi oleh dokumen ini.

## 1. Ringkasan baseline

Audit baca-saja menemukan:

- Android `SmartIntelligenceCore` adalah lapisan deterministik lokal berbasis aturan/kata kunci.
- Perilaku yang tersedia: fallback percakapan dasar, klasifikasi beberapa domain, template rencana, serta routing eksplisit ke simulasi melalui awalan `mock:` / `simulasikan:`.
- Rekomendasi spesialis bukan penugasan atau eksekusi nyata.
- `SmartMockEngine` Orchestrator adalah simulator lokal; tidak memanggil provider AI, tidak menjalankan tool nyata, dan tidak mengubah file.
- Tes Android Core yang terlihat pada baseline terdiri dari lima tes.
- Belum ada bukti kontrak keputusan terstruktur bersama atau handoff tugas nyata dari Android Core ke Orchestrator.

## 2. Tujuan perilaku yang diusulkan

Smart Intelligence Core v2 diusulkan sebagai **lapisan pemahaman dan pengambilan keputusan awal yang terstruktur, deterministik, dan offline-first**. Lapisan ini membantu ENCEP menentukan jenis permintaan, konteks yang relevan, apakah informasi cukup, dan respons aman berikutnya.

Core bukan model generatif dan bukan execution engine. Core tidak boleh menyatakan tugas telah dijalankan hanya karena telah mengklasifikasikan, merencanakan, atau merekomendasikan spesialis.

### Perilaku utama

1. **Normalisasi input**
   - Tangani input kosong/null secara konsisten.
   - Pangkas whitespace dan pertahankan teks asli untuk konteks/audit.
   - Jangan mengubah maksud pengguna melalui normalisasi agresif.

2. **Klasifikasi intent dan domain**
   - Bedakan setidaknya: percakapan umum, permintaan informasi/penjelasan, permintaan rencana, permintaan simulasi eksplisit, serta permintaan yang memerlukan klarifikasi.
   - Identifikasi domain yang sudah didukung baseline (keamanan, performa, database, Android/mobile, UI/UX, testing/debugging).
   - Jika beberapa domain cocok, tandai sebagai multi-domain/ambigu; jangan memilih satu domain secara diam-diam bila pilihan itu mengubah langkah berikutnya.

3. **Penilaian kecukupan konteks**
   - Bedakan input yang cukup untuk respons awal dari input yang membutuhkan detail tambahan.
   - Ajukan satu pertanyaan klarifikasi yang paling menentukan bila tujuan, objek, atau batasan inti belum jelas.
   - Jangan mengarang fakta, repository state, hasil tes, atau kemampuan yang tidak tersedia.

4. **Prioritas dan rekomendasi**
   - Prioritas adalah label awal yang dapat dijelaskan, bukan penilaian risiko final atau izin tindakan.
   - Rekomendasi spesialis bersifat informatif sampai ada mekanisme penugasan/otorisasi yang terpisah.
   - Sertakan alasan ringkas/evidence berupa sinyal input yang memicu klasifikasi.

5. **Rencana awal**
   - Untuk permintaan rencana yang eksplisit, hasilkan langkah yang relevan dengan domain dan tujuan.
   - Bedakan langkah yang berupa analisis, usulan, validasi, dan tindakan yang membutuhkan tool/otorisasi.
   - Jangan menyatakan pekerjaan selesai atau terverifikasi tanpa bukti eksternal yang sesuai.

6. **Fallback dan batas kemampuan**
   - Untuk intent/domain yang tidak dikenali atau confidence tidak memadai, gunakan fallback yang jujur dan minta klarifikasi bila perlu.
   - Jelaskan bahwa kemampuan lokal ini rule-based/deterministik; jangan menyebutnya AI generatif.
   - Simulasi hanya berjalan jika diminta secara eksplisit atau dipilih oleh alur yang jelas; label simulasi harus selalu terlihat.

## 3. Kontrak hasil konseptual yang diusulkan

Bentuk berikut adalah kontrak konseptual untuk ditinjau, bukan keputusan schema final atau instruksi langsung untuk membuat perubahan database/API.

```ts
type CoreDecision = {
  version: 1;
  input: {
    normalizedText: string;
    locale?: string;
  };
  intent:
    | "conversation"
    | "explain"
    | "plan"
    | "simulate"
    | "clarification"
    | "unsupported";
  domains: Array<{
    id: string;
    evidence: string[];
  }>;
  confidence: "low" | "medium" | "high";
  priority: "low" | "normal" | "high" | "undetermined";
  nextAction:
    | "respond"
    | "ask_clarification"
    | "present_plan"
    | "run_mock_simulation"
    | "fallback";
  clarificationQuestion?: string;
  suggestedSpecialists: string[];
  explanation: string[];
  limitations: string[];
};
```

Ketentuan kontrak yang diusulkan:

- Field wajib selalu hadir; field opsional hanya hadir bila relevan.
- Nilai enum harus tervalidasi dan memiliki fallback aman untuk nilai tak dikenal.
- Evidence harus merujuk pada sinyal yang benar-benar ditemukan dalam input; jangan menyimpan klaim yang tidak didukung.
- `confidence` bukan probabilitas terkalibrasi dan tidak boleh dipresentasikan sebagai persentase akurasi.
- `suggestedSpecialists` tidak memberikan hak akses, membuat task, atau memulai eksekusi.
- `run_mock_simulation` hanya boleh dipilih dari intent simulasi eksplisit.
- Kontrak ini tidak menetapkan payload event Orchestrator atau execution protocol.

## 4. Batas ruang lingkup yang diusulkan

### Termasuk dalam usulan Fase 2

- Perilaku keputusan awal yang deterministik dan offline-first.
- Kontrak hasil terstruktur yang tervalidasi.
- Klasifikasi intent/domain, penanganan ambiguitas, fallback, dan penjelasan.
- Rencana awal dan rekomendasi spesialis yang secara eksplisit non-eksekutorial.
- Fixture uji lintas platform untuk memeriksa konsistensi keputusan yang memang disepakati.
- Integrasi ke alur percakapan Android yang ada tanpa menghilangkan kemampuan offline.
- Dokumentasi batas kemampuan dan bukti pengujian.

### Tidak termasuk kecuali pemilik proyek memutuskan perubahan scope

- Provider/model AI generatif atau ketergantungan model eksternal (terkait fase AI Provider Infrastructure).
- Eksekusi tool nyata, perubahan file, shell, browser automation, atau kontrol perangkat.
- Penugasan agen nyata, event protocol terpadu, cancellation, dan orchestration execution.
- Persistent memory, knowledge retrieval, atau sinkronisasi cloud.
- Perubahan skema database, jaringan wajib, autentikasi wajib, atau layanan berbayar.
- Klaim reasoning umum lintas disiplin yang belum didukung implementasi dan evaluasi.

## 5. Acceptance criteria kandidat (belum resmi)

Kriteria berikut diajukan agar dapat diuji secara objektif. Pemilik proyek dapat menerima, mengubah, atau menolak tiap kriteria sebelum ditetapkan ke roadmap.

| ID | Kriteria kandidat | Bukti yang diharapkan |
|---|---|---|
| SIC2-01 | Input null/kosong/whitespace ditangani konsisten tanpa crash. | Unit tests Android dan tests kontrak terkait. |
| SIC2-02 | Intent utama (conversation, explain, plan, explicit simulation, clarification, unsupported) dibedakan sesuai tabel fixture yang disetujui. | Fixture positif/negatif dan hasil tes pada exact commit. |
| SIC2-03 | Domain yang didukung baseline diklasifikasikan; prompt multi-domain/ambigu tidak diam-diam dipaksa ke satu domain. | Fixture per domain, campuran, dan ambigu. |
| SIC2-04 | Permintaan yang kekurangan konteks menghasilkan pertanyaan klarifikasi, bukan asumsi yang dibuat-buat. | Tes untuk input kurang konteks dan expected clarification. |
| SIC2-05 | Setiap hasil terstruktur memenuhi schema; enum/field invalid ditolak atau fallback secara aman. | Schema validation tests dan negative tests. |
| SIC2-06 | Evidence/explanation hanya menyebut sinyal yang benar-benar ada pada input. | Fixture dengan expected evidence dan negative assertions. |
| SIC2-07 | Rekomendasi spesialis tidak pernah digambarkan sebagai task yang sudah ditugaskan atau dijalankan. | Assertion output/UI dan regression tests. |
| SIC2-08 | Simulasi hanya dipicu oleh intent/perintah eksplisit dan selalu diberi label simulasi. | Tes explicit-vs-implicit simulation dan output disclaimer. |
| SIC2-09 | Fallback untuk intent tak dikenal tetap jujur, tidak mengarang kapabilitas, dan tidak crash. | Unknown-input, long-input, mixed-language, dan regression tests. |
| SIC2-10 | Alur dasar tetap dapat digunakan offline tanpa login, server, atau provider AI. | Android offline tests / perangkat dan bukti tidak ada network dependency pada alur dasar. |
| SIC2-11 | Fixture keputusan yang disepakati menghasilkan keputusan semantik konsisten pada implementasi Android dan Orchestrator adapter (bila adapter tersebut termasuk implementasi fase). | Hasil fixture pada kedua target; perbedaan yang disengaja didokumentasikan. |
| SIC2-12 | Build, lint/typecheck/test yang relevan lulus pada exact commit kandidat; tidak ada regresi pada tes SmartMock yang telah diterima. | CI run dan SHA exact; laporan regression suite. |
| SIC2-13 | Dokumentasi membedakan implemented, tested, validated, dan accepted serta menyebut batas kemampuan aktual. | Dokumen final, laporan tes, dan review pemilik proyek. |

Catatan: SIC2-11 sengaja bersyarat. Audit baseline hanya membuktikan routing parity Fase 1, bukan parity event protocol atau execution contract. Apabila integrasi Orchestrator tidak termasuk scope Fase 2, kriteria ini harus dihapus atau dipindahkan melalui keputusan pemilik proyek, bukan dikerjakan diam-diam.

## 6. Strategi pengujian kandidat

- **Unit:** normalisasi, intent, domain, confidence band, priority, fallback, schema validation.
- **Fixture:** contoh bahasa Indonesia dan Inggris, typo ringan, prompt pendek/panjang, multi-domain, ambiguous, unsupported, serta explicit/implicit simulation.
- **Negative:** pastikan rekomendasi tidak memulai task; input tidak dikenal tidak memicu simulasi; output tidak membuat klaim eksekusi.
- **Regression:** pertahankan lima perilaku baseline yang telah diuji dan tambah kasus yang ditemukan saat review.
- **Android offline:** verifikasi alur Core dasar tetap bekerja tanpa server/provider.
- **Cross-target:** hanya jika kontrak dan target integrasi disetujui; bandingkan keputusan semantik, bukan memaksakan kesamaan event/execution protocol.
- **CI:** semua hasil harus merujuk exact commit SHA yang diuji.

## 7. Risiko dan keputusan yang dibutuhkan

1. **Risiko scope melebar:** istilah “Intelligence Core v2” dapat ditafsirkan sebagai AI generatif. Usulan ini sengaja mempertahankan Core deterministik sampai keputusan eksplisit mengubah scope.
2. **Risiko false confidence:** confidence band dari rule-based classifier bukan probabilitas statistik. Label harus dijelaskan dan tidak digunakan sebagai izin tindakan.
3. **Risiko bahasa:** keyword matching rentan pada negasi, typo, konteks, dan kalimat campuran. Fixture perlu disetujui dan batasannya didokumentasikan.
4. **Risiko kontrak lintas platform:** Android Java dan Orchestrator TypeScript memiliki bentuk runtime berbeda. Kontrak semantik tidak otomatis berarti event protocol atau eksekusi setara.
5. **Risiko ketergantungan fase:** provider AI, memory, knowledge, dan tool execution memiliki fase tersendiri; jangan menarik dependency itu lebih awal tanpa keputusan.

### Keputusan pemilik proyek yang diminta

- Apakah tujuan Fase 2 yang diusulkan (structured, deterministic, offline-first decision core) sesuai?
- Apakah kontrak konseptual `CoreDecision` dapat dijadikan dasar desain, dengan kebebasan revisi teknis?
- Apakah integrasi keputusan lintas Android–Orchestrator termasuk Fase 2, atau cukup Android Core + fixture kontrak?
- Kriteria kandidat mana yang diterima, perlu diubah, atau ditolak?

## 8. Langkah setelah persetujuan

1. Catat keputusan pemilik proyek dan revisi proposal.
2. Jika disetujui, ajukan perubahan terpisah pada ROADMAP.txt untuk menetapkan scope dan acceptance gate resmi.
3. Tunggu persetujuan eksplisit atas perubahan roadmap.
4. Baru setelah itu pecah menjadi work items implementasi, buat patch runtime kecil, dan jalankan tes/CI pada exact commit.
5. Penerimaan Fase 2 tetap keputusan pemilik proyek setelah bukti lengkap ditinjau.

---

**Status akhir dokumen ini: PROPOSAL SAJA — tidak mengubah roadmap resmi, tidak mengotorisasi implementasi, tidak mengubah database/infrastruktur, dan tidak melakukan merge/deploy.**
