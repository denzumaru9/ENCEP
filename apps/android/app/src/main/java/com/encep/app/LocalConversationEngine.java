package com.encep.app;

import java.util.Locale;
import java.util.regex.Pattern;

/**
 * Entry point for offline conversation handling.
 * Smart Intelligence Core and SmartMock are deterministic local components.
 */
public final class LocalConversationEngine {
    private LocalConversationEngine() {}

    public static String respond(String input, int taskCount) {
        return SmartIntelligenceCore.respond(input, taskCount);
    }

    public static String respond(String input, int taskCount,
                                 java.util.List<SmartIntelligenceContract.ContextItem> context) {
        return SmartIntelligenceCore.respond(input, taskCount, context);
    }

    static String respondBasic(String input, int taskCount) {
        String message = input == null ? "" : input.trim().toLowerCase(Locale.ROOT);
        if (message.isEmpty()) {
            return "Pesanmu masih kosong. Coba tulis pertanyaan atau perintah.";
        }

        if (containsAny(message, "halo", "hai", "hello", "selamat pagi", "selamat siang", "selamat sore", "selamat malam")) {
            return "Halo! Saya ENCEP. Saya siap membantu lewat fitur lokal yang tersedia di perangkat ini. Ada yang ingin kamu lakukan?";
        }
        if (containsAny(message, "perkenalkan diri", "memperkenalkan diri", "kenalkan dirimu", "ceritakan tentang dirimu")) {
            return "Saya ENCEP, asisten lokal offline-first. Saya dapat membantu percakapan dasar, memahami beberapa jenis instruksi, menyusun rencana rule-based, merekomendasikan spesialis, menjalankan simulasi SmartMock, dan menyimpan tugas secara lokal. Saya belum memakai model AI generatif atau menjalankan tugas agen nyata.";
        }
        if (containsAny(message, "siapa kamu", "namamu", "nama kamu", "apa itu encep")) {
            return "Saya ENCEP, asisten lokal di perangkatmu. Saat ini saya memakai Smart Intelligence Core berbasis aturan dan belum menggunakan model AI generatif.";
        }
        if (containsAny(message, "bantuan", "help", "fitur", "bisa apa", "apa yang bisa")) {
            return "Fitur lokal ENCEP saat ini: percakapan dasar, klasifikasi dan rencana kerja rule-based, rekomendasi spesialis, simulasi SmartMock, serta penyimpanan tugas.\n\nPerintah: buat tugas: judul tugas · daftar tugas · rencanakan: tujuan · mock: permintaan simulasi.\n\nTidak ada AI generatif atau eksekusi agen nyata pada mode ini.";
        }
        if (containsAny(message, "daftar tugas", "jumlah tugas", "tugas saya", "tugas tersimpan", "berapa tugas")) {
            return taskCount == 0
                    ? "Belum ada tugas yang tersimpan. Kamu bisa menambahkan tugas dengan mengetik: buat tugas: judul tugas"
                    : "Ada " + taskCount + " tugas yang tersimpan di perangkat. Tugas tersebut masih berstatus lokal dan belum dijalankan.";
        }
        if (containsAny(message, "offline", "internet", "koneksi", "server")) {
            return "ENCEP saat ini dirancang offline-first. Percakapan, Smart Intelligence Core rule-based, SmartMock, dan tugas dasar diproses di perangkat. Fitur AI generatif dan sinkronisasi belum diaktifkan.";
        }
        if (containsAny(message, "terima kasih", "makasih", "thanks")) {
            return "Sama-sama! Kalau ada perintah yang belum saya pahami, coba tulis dengan lebih spesifik.";
        }
        if (containsAny(message, "apa kabar", "bagaimana kabarmu")) {
            return "Sistem lokal berjalan. Smart Intelligence Core dan SmartMock lokal siap menerima instruksi sesuai batas kemampuannya.";
        }

        return "Saya menerima pesanmu, tetapi kemampuan memahami bahasa saya masih terbatas. Coba ketik 'bantuan' untuk melihat perintah yang sudah didukung. Saya belum memakai AI generatif, jadi saya tidak akan berpura-pura memahami hal yang belum didukung.";
    }

    private static boolean containsAny(String text, String... terms) {
        for (String term : terms) {
            String expression = "(?<![\\p{L}\\p{N}])" + Pattern.quote(term) + "(?![\\p{L}\\p{N}])";
            if (Pattern.compile(expression).matcher(text).find()) return true;
        }
        return false;
    }
}
