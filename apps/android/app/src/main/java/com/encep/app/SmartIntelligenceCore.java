package com.encep.app;

import java.util.Arrays;
import java.util.List;

/**
 * Android entry point for the deterministic, offline-first intelligence core.
 * This component classifies and recommends; it does not execute real work.
 */
public final class SmartIntelligenceCore {
    private static final SmartMockEngine MOCK_ENGINE = new SmartMockEngine();

    private SmartIntelligenceCore() {}

    public static String respond(String input, int taskCount) {
        String message = input == null ? "" : input.trim();
        if (message.isEmpty()) return "Pesan masih kosong. Tulis instruksi atau pertanyaan.";

        String lower = message.toLowerCase(java.util.Locale.ROOT);
        if (lower.startsWith("mock:") || lower.startsWith("simulasikan:")) {
            String prompt = message.substring(message.indexOf(':') + 1).trim();
            if (prompt.isEmpty()) return "Tulis permintaan setelah 'mock:' atau 'simulasikan:'.";
            return MOCK_ENGINE.simulate(prompt);
        }

        CoreDecision decision = CoreIntelligenceAnalyzer.analyze(message);
        if (decision.nextAction == CoreDecision.NextAction.ASK_CLARIFICATION) {
            return decision.clarificationQuestion;
        }
        if (decision.nextAction == CoreDecision.NextAction.FALLBACK) {
            return LocalConversationEngine.respondBasic(message, taskCount);
        }

        String basic = LocalConversationEngine.respondBasic(message, taskCount);
        if (decision.domains.isEmpty()
                && !basic.startsWith("Saya menerima pesanmu, tetapi kemampuan memahami bahasa saya masih terbatas.")) {
            return basic;
        }
        if (decision.domains.isEmpty() && decision.intent != CoreDecision.Intent.PLAN) return basic;
        return buildAnalysis(decision, taskCount);
    }

    static String buildAnalysis(String prompt, boolean explicitPlan, int taskCount) {
        return buildAnalysis(CoreIntelligenceAnalyzer.analyze(
                explicitPlan ? "rencanakan: " + prompt : prompt), taskCount);
    }

    private static String buildAnalysis(CoreDecision decision, int taskCount) {
        String domain = decision.domains.isEmpty()
                ? "UMUM" : displayDomain(decision.domains.get(0).id);
        String[] steps = stepsFor(decision.domains.isEmpty() ? "general" : decision.domains.get(0).id);
        StringBuilder out = new StringBuilder();
        out.append("[SMART INTELLIGENCE CORE — RULE-BASED LOCAL]\n");
        out.append("Intent: ").append(decision.intent.name()).append("\n");
        out.append("Klasifikasi: ").append(domain).append("\n");
        out.append("Prioritas awal: ").append(decision.priority == CoreDecision.Priority.HIGH
                ? "TINGGI" : decision.priority == CoreDecision.Priority.UNDETERMINED ? "BELUM DITENTUKAN" : "NORMAL").append("\n");
        out.append("Confidence: ").append(decision.confidence.name()).append(" (kategori aturan, bukan probabilitas)\n");
        out.append("Spesialis yang disarankan: ").append(join(decision.suggestedSpecialists)).append("\n\n");
        out.append(decision.nextAction == CoreDecision.NextAction.PRESENT_PLAN
                ? "Rencana kerja yang disarankan:\n" : "Analisis awal dan langkah yang disarankan:\n");
        for (int i = 0; i < steps.length; i++) out.append(i + 1).append(". ").append(steps[i]).append("\n");
        out.append("\nKonteks lokal: ").append(taskCount).append(" tugas tersimpan di perangkat.");
        out.append("\nBatasan: keputusan ini deterministik dan offline-first; bukan AI generatif. ");
        out.append("Spesialis hanya rekomendasi, belum menerima atau menjalankan tugas.");
        return out.toString();
    }

    private static String displayDomain(String id) {
        switch (id) {
            case "security": return "KEAMANAN";
            case "performance": return "PERFORMA";
            case "database": return "DATABASE";
            case "android": return "ANDROID / MOBILE";
            case "ui-ux": return "UI / UX";
            case "testing-debugging": return "TESTING / DEBUGGING";
            default: return "UMUM";
        }
    }

    private static String[] stepsFor(String id) {
        switch (id) {
            case "security":
                return new String[]{"Tentukan ruang lingkup dan aset yang akan ditinjau.",
                        "Periksa autentikasi, otorisasi, validasi input, dan pengelolaan secret.",
                        "Catat temuan beserta bukti dan tingkat dampaknya.",
                        "Susun perbaikan, lalu validasi dengan pengujian yang sesuai."};
            case "performance":
                return new String[]{"Tetapkan baseline waktu respons dan penggunaan resource.",
                        "Identifikasi bagian yang menjadi bottleneck.", "Pilih optimasi kecil yang dapat diukur.",
                        "Bandingkan hasil sebelum dan sesudah perubahan."};
            case "database":
                return new String[]{"Petakan skema, query, dan kebutuhan data.",
                        "Periksa konsistensi, indeks, serta pola akses.",
                        "Rancang perubahan yang kompatibel dengan data lama.",
                        "Uji migrasi dan perilaku baca/tulis."};
            case "android":
                return new String[]{"Pastikan alur pengguna dan fungsi yang dibutuhkan.",
                        "Periksa kompatibilitas Android dan penggunaan memori.",
                        "Implementasikan perubahan pada client ringan.", "Jalankan unit test, build, dan uji perangkat."};
            case "ui-ux":
                return new String[]{"Petakan informasi utama dan alur interaksi.",
                        "Prioritaskan keterbacaan serta akses ke fungsi inti.",
                        "Terapkan perubahan visual secara konsisten.",
                        "Periksa layout pada ukuran layar berbeda."};
            case "testing-debugging":
                return new String[]{"Rumuskan gejala dan kondisi yang dapat direproduksi.",
                        "Telusuri log serta komponen yang terdampak.",
                        "Buat atau perbarui tes reproduksi.",
                        "Validasi perbaikan dengan regression test."};
            default:
                return new String[]{"Tentukan hasil yang ingin dicapai.",
                        "Kumpulkan konteks dan batasan yang tersedia.",
                        "Pilih langkah kecil yang dapat diverifikasi.",
                        "Tinjau hasil sebelum menyatakan pekerjaan selesai."};
        }
    }

    private static String join(List<String> ids) {
        if (ids.isEmpty()) return "belum ada";
        StringBuilder out = new StringBuilder();
        for (String id : ids) {
            if (out.length() > 0) out.append(", ");
            out.append(id);
        }
        return out.toString();
    }
}
