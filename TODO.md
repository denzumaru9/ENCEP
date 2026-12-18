# ENCEP — Autonomous Engineering Loop

Worker dijadwalkan berjalan otomatis setiap 2 jam (cron menit ke-17 pada jam genap UTC). Bisa juga dipicu manual; task input boleh dikosongkan agar ENCEP memilih pekerjaan tertunda dari roadmap/backlog sendiri.

## Cara kerja
- Membaca task atau memilih slice pekerjaan tertunda paling prioritas dan aman dari roadmap/backlog.
- Membuat branch terisolasi, patch, lalu draft PR untuk CI dan review.
- Maksimal 16 file existing source per patch; total konten patch dibatasi 160.000 karakter.
- Workflow memeriksa PR terbuka dengan prefix branch `encep/ai-worker-` dan melewati run jika proposal sebelumnya belum ditinjau, agar PR tidak menumpuk.
- Sebelum membuka draft PR, workflow menjalankan install workspace, lint, typecheck, dan build. Jika validasi gagal, run berhenti dan tidak membuat PR.
- Error validasi belum otomatis dikirim kembali ke Gemini untuk siklus test-fix-test.

## Guardrail
- Tidak menulis langsung ke main, merge, deploy, atau mengaktifkan layanan berbayar.
- Tidak mengubah auth, security, crypto, secrets, billing/payment, workflow, konfigurasi, atau dependency.
- Untuk fase keamanan kritis, hanya audit/tests/docs non-sensitive; blocker harus dilaporkan.
- Tidak menyatakan fase selesai tanpa bukti acceptance dan persetujuan owner.
- Worker mencoba model utama lalu fallback model Gemini yang didukung (default: Gemini 3.8 Flash, Gemini 4 Hydrogen, Gemini 3.1 Flash-Lite). Status kuota/free-tier perlu dikonfirmasi pada project API pengguna; model ID yang valid tidak menjamin akun punya akses gratis.\n- Error transient 429/5xx mendapat exponential backoff; bila model tetap gagal, worker berpindah ke model berikutnya. Kredensial invalid berhenti cepat agar tidak membuang percobaan.\n- Fallback tetap memakai secret `GEMINI_API_KEY` yang sama dan tidak mengaktifkan billing. Ketersediaan/kuota gratis tiap model tetap bergantung pada status proyek Google AI Studio.
- GEMINI_API_KEY hanya disimpan sebagai GitHub Secret.
