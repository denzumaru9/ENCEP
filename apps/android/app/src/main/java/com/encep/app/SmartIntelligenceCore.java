package com.encep.app;

import java.util.List;
import java.util.Locale;
import java.util.regex.Pattern;

/**
 * Lightweight deterministic intelligence layer for Android.
 * This is rule-based local reasoning, not a generative model.
 */
public final class SmartIntelligenceCore {
    private static final SmartMockEngine MOCK_ENGINE = new SmartMockEngine();

    private SmartIntelligenceCore() {}

    public static String respond(String input, int taskCount) {
        String message = input == null ? "" : input.trim();
        String lower = message.toLowerCase(Locale.ROOT);
        if (message.isEmpty()) return "Pesan masih kosong. Tulis instruksi atau pertanyaan.";

        if (lower.startsWith("mock:") || lower.startsWith("simulasikan:")) {
            String prompt = message.substring(message.indexOf(':') + 1).trim();
            if (prompt.isEmpty()) return "Tulis permintaan setelah 'mock:' atau 'simulasikan:'.";
            return MOCK_ENGINE.simulate(prompt);
        }

        if (lower.startsWith("rencanakan:") || lower.startsWith("buat rencana:")) {
            String prompt = message.substring(message.indexOf(':') + 1).trim();
            if (prompt.isEmpty()) return "Tulis tujuan setelah 'rencanakan:'.";
            return buildAnalysis(prompt, true, taskCount);
        }

        String basic = LocalConversationEngine.respondBasic(message, taskCount);
        if (!basic.startsWith("Saya menerima pesanmu, tetapi kemampuan memahami bahasa saya masih terbatas.")) {
            return basic;
        }
        if (!hasRecognizedDomain(lower)) return basic;
        return buildAnalysis(message, false, taskCount);
    }

    private static boolean hasRecognizedDomain(String text) {
        return containsAny(text, "keamanan", "security", "vulnerability", "kerentanan", "owasp",
                "performa", "performance", "lambat", "beban", "load",
                "database", "basis data", "sql", "postgres", "query",
                "android", "mobile", "aplikasi hp", "apk",
                "ui", "ux", "tampilan", "antarmuka", "desain",
                "test", "testing", "pengujian", "bug", "error");
    }

    static String buildAnalysis(String prompt, boolean explicitPlan, int taskCount) {
        String lower = prompt.toLowerCase(Locale.ROOT);
        String domain;
        String priority = "NORMAL";
        String[] steps;

        if (containsAny(lower, "keamanan", "security", "vulnerability", "kerentanan", "owasp")) {
            domain = "KEAMANAN";
            priority = "TINGGI";
            steps = new String[]{
                    "Tentukan ruang lingkup dan aset yang akan ditinjau.",
                    "Periksa autentikasi, otorisasi, validasi input, dan pengelolaan secret.",
                    "Catat temuan beserta bukti dan tingkat dampaknya.",
                    "Susun perbaikan, lalu validasi dengan pengujian yang sesuai."
            };
        } else if (containsAny(lower, "performa", "performance", "lambat", "beban", "load")) {
            domain = "PERFORMA";
            steps = new String[]{
                    "Tetapkan baseline waktu respons dan penggunaan resource.",
                    "Identifikasi bagian yang menjadi bottleneck.",
                    "Pilih optimasi kecil yang dapat diukur.",
                    "Bandingkan hasil sebelum dan sesudah perubahan."
            };
        } else if (containsAny(lower, "database", "basis data", "sql", "postgres", "query")) {
            domain = "DATABASE";
            steps = new String[]{
                    "Petakan skema, query, dan kebutuhan data.",
                    "Periksa konsistensi, indeks, serta pola akses.",
                    "Rancang perubahan yang kompatibel dengan data lama.",
                    "Uji migrasi dan perilaku baca/tulis."
            };
        } else if (containsAny(lower, "android", "mobile", "aplikasi hp", "apk")) {
            domain = "ANDROID / MOBILE";
            steps = new String[]{
                    "Pastikan alur pengguna dan fungsi yang dibutuhkan.",
                    "Periksa kompatibilitas Android dan penggunaan memori.",
                    "Implementasikan perubahan pada client ringan.",
                    "Jalankan unit test, build, dan uji perangkat."
            };
        } else if (containsAny(lower, "ui", "ux", "tampilan", "antarmuka", "desain")) {
            domain = "UI / UX";
            steps = new String[]{
                    "Petakan informasi utama dan alur interaksi.",
                    "Prioritaskan keterbacaan serta akses ke fungsi inti.",
                    "Terapkan perubahan visual secara konsisten.",
                    "Periksa layout pada ukuran layar berbeda."
            };
        } else {
            domain = "TESTING / DEBUGGING";
            priority = "TINGGI";
            steps = new String[]{
                    "Rumuskan gejala dan kondisi yang dapat direproduksi.",
                    "Telusuri log serta komponen yang terdampak.",
                    "Buat atau perbarui tes reproduksi.",
                    "Validasi perbaikan dengan regression test."
            };
        }

        List<String> specialists = MOCK_ENGINE.selectSpecialists(prompt);
        StringBuilder out = new StringBuilder();
        out.append("[SMART INTELLIGENCE CORE — RULE-BASED LOCAL]\n");
        out.append("Klasifikasi: ").append(domain).append("\n");
        out.append("Prioritas awal: ").append(priority).append("\n");
        out.append("Spesialis yang disarankan: ").append(join(specialists)).append("\n\n");
        out.append(explicitPlan ? "Rencana kerja yang disarankan:\n" : "Analisis awal dan langkah yang disarankan:\n");
        for (int i = 0; i < steps.length; i++) out.append(i + 1).append(". ").append(steps[i]).append("\n");
        out.append("\nKonteks lokal: ").append(taskCount).append(" tugas tersimpan di perangkat.");
        out.append("\nBatasan: analisis ini memakai aturan dan pencocokan kata kunci; bukan AI generatif. ");
        out.append("Spesialis hanya rekomendasi, belum menerima atau menjalankan tugas.");
        return out.toString();
    }

    private static boolean containsAny(String text, String... terms) {
        for (String term : terms) {
            String expression = "(?<![\\p{L}\\p{N}])" + Pattern.quote(term) + "(?![\\p{L}\\p{N}])";
            if (Pattern.compile(expression).matcher(text).find()) return true;
        }
        return false;
    }

    private static String join(List<String> ids) {
        StringBuilder out = new StringBuilder();
        for (String id : ids) {
            if (out.length() > 0) out.append(", ");
            out.append(id);
        }
        return out.toString();
    }
}
