# ENCEP — Autonomous Engineering Loop

Worker dijadwalkan berjalan otomatis setiap 2 jam (cron menit ke-17 pada jam genap UTC). Bisa juga dipicu manual; task input boleh dikosongkan agar ENCEP memilih pekerjaan tertunda dari roadmap/backlog sendiri.

## Cara kerja
- Membaca task atau memilih slice pekerjaan tertunda paling prioritas dan aman dari roadmap/backlog.
- Membuat branch terisolasi, patch, lalu draft PR untuk CI dan review.
- Maksimal 16 file existing source per patch; total konten patch dibatasi 160.000 karakter.
- Run terjadwal membuat proposal berdasarkan kondisi branch main saat run dimulai; belum ada mekanisme otomatis untuk membaca/menindaklanjuti PR terbuka.
- Setiap run menghasilkan draft PR terpisah; owner perlu memeriksa duplikasi dan menggabungkan perubahan yang diterima secara manual.

## Guardrail
- Tidak menulis langsung ke main, merge, deploy, atau mengaktifkan layanan berbayar.
- Tidak mengubah auth, security, crypto, secrets, billing/payment, workflow, konfigurasi, atau dependency.
- Untuk fase keamanan kritis, hanya audit/tests/docs non-sensitive; blocker harus dilaporkan.
- Tidak menyatakan fase selesai tanpa bukti acceptance dan persetujuan owner.
- Gemini melakukan maksimal 4 percobaan untuk mendapatkan respons patch valid; ini bukan siklus test-fix-test.
- GEMINI_API_KEY hanya disimpan sebagai GitHub Secret.
