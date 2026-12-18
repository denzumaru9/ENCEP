# ENCEP — Daftar Tugas

Daftar ini adalah catatan backlog untuk pemilik proyek. Worker **tidak** menjalankan
TODO secara otomatis atau berkala.

## Cara meminta worker menulis kode

1. Buka tab **Actions** pada repository ENCEP.
2. Pilih **ENCEP Autonomous Coding Worker**.
3. Tekan **Run workflow** dan isi instruksi task secara spesifik.
4. Pastikan Secret GEMINI_API_KEY sudah disetel di GitHub repository.
5. Gunakan model yang tersedia pada free tier akun; jangan aktifkan billing berbayar.
6. Worker membuat branch dan **draft Pull Request**. Periksa hasil dan CI sebelum menyetujui PR.

## Batasan

- Hanya berjalan saat dipicu manual.
- Tidak menulis langsung ke main, tidak merge, dan tidak deploy.
- Hanya boleh mengubah file sumber yang sudah ada di apps/ atau packages/.
- Maksimal 4 file per task; tidak boleh mengubah workflow, konfigurasi, dependensi,
  autentikasi, keamanan, kriptografi, rahasia, billing, atau pembayaran.
- Worker tidak menjalankan kode yang dihasilkan. Validasi dilakukan oleh workflow CI PR.
- Perubahan kode inti worker dan aturan keamanan tetap memerlukan persetujuan khusus.

## Backlog

Tambahkan tugas konkret di sini sebagai catatan. Salin satu tugas ke input task
saat menjalankan workflow; jangan mengandalkan worker untuk menafsirkan seluruh backlog.
