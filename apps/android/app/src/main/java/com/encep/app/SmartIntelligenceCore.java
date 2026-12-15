package com.encep.app;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.Locale;
import java.util.regex.Pattern;
import java.util.UUID;

/**
 * Lightweight deterministic intelligence layer for Android.
 * This is rule-based local reasoning, not a generative model.
 */
public final class SmartIntelligenceCore {
    private static final SmartMockEngine MOCK_ENGINE = new SmartMockEngine();

    private SmartIntelligenceCore() {}

    /**
     * Produces a structured, provider-neutral decision. A cloud candidate is
     * metadata only: this method never performs network or provider calls.
     */
    public static SmartIntelligenceContract.Result analyze(
            SmartIntelligenceContract.Request request, int taskCount) {
        if (request == null || request.text.trim().isEmpty()) {
            return result(request == null ? null : request.requestId,
                    SmartIntelligenceContract.Intent.UNKNOWN,
                    SmartIntelligenceContract.Confidence.LOW,
                    Collections.<String>emptyList(), null,
                    SmartIntelligenceContract.Route.UNSUPPORTED,
                    "Request text is empty or unavailable.",
                    "Pesan masih kosong. Tulis instruksi atau pertanyaan.",
                    SmartIntelligenceContract.CapabilityLabel.FALLBACK,
                    Arrays.asList("Tidak ada analisis yang dijalankan."),
                    SmartIntelligenceContract.Status.FAILED,
                    Collections.<String>emptyList());
        }

        String message = request.text.trim();
        if (isLikelyRandomText(message)) {
            return result(request.requestId, SmartIntelligenceContract.Intent.UNKNOWN,
                    SmartIntelligenceContract.Confidence.LOW,
                    Arrays.asList("input:likely_random_text"), null,
                    SmartIntelligenceContract.Route.UNSUPPORTED,
                    "The input does not contain enough linguistic evidence for a reliable interpretation.",
                    "Maaf, pesan itu belum dapat saya pahami. Coba tulis ulang dengan kata atau kalimat yang lebih jelas.",
                    SmartIntelligenceContract.CapabilityLabel.FALLBACK,
                    Arrays.asList("Deteksi memakai pola bahasa sederhana, bukan batas jumlah karakter."),
                    SmartIntelligenceContract.Status.UNSUPPORTED,
                    Collections.<String>emptyList());
        }
        if (isShortValidReply(message)) {
            boolean hasContext = hasTrustedConversationContext(request);
            String reply = hasContext
                    ? "Baik, saya menangkap jawaban \"" + message + "\" dalam konteks percakapan sebelumnya. Silakan lanjutkan atau jelaskan langkah yang kamu maksud."
                    : "Saya mengenali \"" + message + "\" sebagai jawaban singkat yang valid. Apa yang kamu maksud atau ingin saya lakukan?";
            return result(request.requestId, SmartIntelligenceContract.Intent.UNKNOWN,
                    SmartIntelligenceContract.Confidence.MEDIUM,
                    Arrays.asList("input:valid_short_reply", hasContext ? "context:available" : "context:absent"),
                    hasContext ? null : "Apa yang sedang kamu setujui atau maksud dengan jawaban ini?",
                    SmartIntelligenceContract.Route.UNSUPPORTED,
                    "A short conversational reply is valid but does not identify a standalone task.",
                    reply,
                    SmartIntelligenceContract.CapabilityLabel.FALLBACK,
                    Arrays.asList("Jawaban singkat dipertahankan sebagai input valid; konteks digunakan bila tersedia."),
                    SmartIntelligenceContract.Status.NEEDS_CLARIFICATION,
                    Collections.<String>emptyList());
        }
        String analysisText = resolveContextText(request, message);
        String lower = analysisText.toLowerCase(Locale.ROOT);
        boolean explicitPlan = lower.startsWith("rencanakan:") || lower.startsWith("buat rencana:");
        String prompt = explicitPlan
                ? analysisText.substring(analysisText.indexOf(':') + 1).trim() : analysisText;
        List<SmartIntelligenceContract.Intent> matchedIntents = findMatchingIntents(prompt);
        if (matchedIntents.isEmpty() && explicitPlan) {
            matchedIntents.add(SmartIntelligenceContract.Intent.PLANNING);
        }
        List<String> evidence = collectEvidence(prompt,
                matchedIntents.size() == 1 ? matchedIntents.get(0)
                        : SmartIntelligenceContract.Intent.UNKNOWN);
        if (!analysisText.equals(message)) {
            evidence.add("context:trusted_conversation");
        }
        SmartIntelligenceContract.Confidence confidence = evidence.isEmpty()
                ? SmartIntelligenceContract.Confidence.LOW
                : SmartIntelligenceContract.Confidence.MEDIUM;

        if (matchedIntents.size() > 1) {
            for (SmartIntelligenceContract.Intent candidate : matchedIntents) {
                evidence.add("intent_candidate:" + candidate.name().toLowerCase(Locale.ROOT));
            }
            String choices = joinIntentNames(matchedIntents);
            return result(request.requestId, SmartIntelligenceContract.Intent.UNKNOWN,
                    confidence, evidence, "Area mana yang ingin diprioritaskan: " + choices + "?",
                    SmartIntelligenceContract.Route.UNSUPPORTED,
                    "The request contains multiple supported domains without an explicit priority.",
                    "Saya menangkap beberapa area sekaligus (" + choices
                            + "). Mana yang ingin dikerjakan lebih dahulu?",
                    SmartIntelligenceContract.CapabilityLabel.FALLBACK,
                    Arrays.asList("Klarifikasi diperlukan sebelum memilih satu jalur lokal."),
                    SmartIntelligenceContract.Status.NEEDS_CLARIFICATION,
                    Collections.<String>emptyList());
        }

        SmartIntelligenceContract.Intent intent = matchedIntents.isEmpty()
                ? SmartIntelligenceContract.Intent.UNKNOWN : matchedIntents.get(0);
        if (intent == SmartIntelligenceContract.Intent.UNKNOWN && isUnderspecified(message)) {
            return result(request.requestId, intent, confidence, evidence,
                    "Bisa jelaskan tujuan, objek, atau hasil yang diharapkan?",
                    SmartIntelligenceContract.Route.UNSUPPORTED,
                    "The request is too underspecified for a reliable local classification.",
                    "Bisa jelaskan sedikit lebih spesifik apa yang ingin dilakukan dan pada bagian apa?",
                    SmartIntelligenceContract.CapabilityLabel.FALLBACK,
                    Arrays.asList("ENCEP tidak menebak domain dari instruksi yang terlalu umum."),
                    SmartIntelligenceContract.Status.NEEDS_CLARIFICATION,
                    Collections.<String>emptyList());
        }

        boolean localAvailable = request.capabilities.contains(
                SmartIntelligenceContract.Capability.LOCAL_RULE_BASED);
        boolean cloudEligible = request.capabilities.contains(
                SmartIntelligenceContract.Capability.CLOUD_MODEL)
                && request.connectivity == SmartIntelligenceContract.Connectivity.ONLINE
                && request.policy.allowCloudRouting;

        if (intent == SmartIntelligenceContract.Intent.UNKNOWN) {
            return result(request.requestId, intent, confidence, evidence, null,
                    SmartIntelligenceContract.Route.UNSUPPORTED,
                    "No supported local intent was identified.",
                    "Permintaan ini belum didukung oleh pemahaman lokal ENCEP. Coba jelaskan tujuan atau domainnya dengan lebih spesifik.",
                    SmartIntelligenceContract.CapabilityLabel.FALLBACK,
                    Arrays.asList("Tidak ada model generatif atau provider yang dipanggil."),
                    SmartIntelligenceContract.Status.UNSUPPORTED,
                    Collections.<String>emptyList());
        }

        if (localAvailable) {
            List<String> specialists = MOCK_ENGINE.selectSpecialists(prompt);
            return result(request.requestId, intent, confidence, evidence, null,
                    SmartIntelligenceContract.Route.LOCAL,
                    "The required deterministic local capability is available.",
                    buildAnalysis(prompt, explicitPlan, taskCount),
                    SmartIntelligenceContract.CapabilityLabel.LOCAL_RULE_BASED,
                    Arrays.asList("Analisis berbasis aturan dan pencocokan kata kunci; bukan AI generatif.",
                            "Rekomendasi spesialis bukan handoff atau eksekusi tugas."),
                    SmartIntelligenceContract.Status.COMPLETED, specialists);
        }

        if (cloudEligible) {
            return result(request.requestId, intent, confidence, evidence, null,
                    SmartIntelligenceContract.Route.CLOUD_CANDIDATE,
                    "Cloud routing is permitted and available, but provider invocation is out of scope.",
                    "Permintaan memerlukan kapabilitas cloud. ENCEP hanya menandai kandidat routing; belum ada provider yang dipanggil.",
                    SmartIntelligenceContract.CapabilityLabel.FALLBACK,
                    Arrays.asList("Cloud candidate bukan bukti model telah dipanggil.",
                            "Integrasi provider ditangani pada Fase 24."),
                    SmartIntelligenceContract.Status.COMPLETED,
                    Collections.<String>emptyList());
        }

        return result(request.requestId, intent, confidence, evidence, null,
                SmartIntelligenceContract.Route.UNSUPPORTED,
                "The required capability is unavailable under the current policy or connectivity.",
                "Kapabilitas untuk permintaan ini belum tersedia pada konfigurasi lokal saat ini.",
                SmartIntelligenceContract.CapabilityLabel.FALLBACK,
                Arrays.asList("Tidak ada pemanggilan jaringan atau provider."),
                SmartIntelligenceContract.Status.UNSUPPORTED,
                Collections.<String>emptyList());
    }

    private static SmartIntelligenceContract.Result result(
            String requestId, SmartIntelligenceContract.Intent intent,
            SmartIntelligenceContract.Confidence confidence, List<String> evidence,
            String clarification, SmartIntelligenceContract.Route route,
            String routeReason, String response,
            SmartIntelligenceContract.CapabilityLabel capabilityLabel,
            List<String> limitations, SmartIntelligenceContract.Status status,
            List<String> specialists) {
        return new SmartIntelligenceContract.Result(requestId, intent, confidence,
                evidence, clarification, route, routeReason, response,
                capabilityLabel, limitations, specialists, status);
    }

    private static List<SmartIntelligenceContract.Intent> findMatchingIntents(String text) {
        String lower = text.toLowerCase(Locale.ROOT);
        List<SmartIntelligenceContract.Intent> matches = new ArrayList<>();
        if (containsAny(lower, "keamanan", "security", "vulnerability", "kerentanan", "owasp")) {
            matches.add(SmartIntelligenceContract.Intent.SECURITY);
        }
        if (containsAny(lower, "performa", "performance", "lambat", "beban", "load")) {
            matches.add(SmartIntelligenceContract.Intent.PERFORMANCE);
        }
        if (containsAny(lower, "database", "basis data", "sql", "postgres", "query")) {
            matches.add(SmartIntelligenceContract.Intent.DATABASE);
        }
        if (containsAny(lower, "android", "mobile", "aplikasi hp", "apk")) {
            matches.add(SmartIntelligenceContract.Intent.ANDROID);
        }
        if (containsAny(lower, "ui", "ux", "tampilan", "antarmuka", "desain")) {
            matches.add(SmartIntelligenceContract.Intent.UI_UX);
        }
        if (containsAny(lower, "test", "testing", "pengujian", "bug", "error")) {
            matches.add(SmartIntelligenceContract.Intent.TESTING_DEBUGGING);
        }
        if (matches.isEmpty()
                && (lower.startsWith("rencanakan:") || lower.startsWith("buat rencana:"))) {
            matches.add(SmartIntelligenceContract.Intent.PLANNING);
        }
        return matches;
    }

    private static String resolveContextText(SmartIntelligenceContract.Request request, String message) {
        if (!request.policy.allowContext || !isContextualFollowUp(message)) return message;
        StringBuilder context = new StringBuilder();
        int remaining = 1000;
        for (SmartIntelligenceContract.ContextItem item : request.context) {
            if (item == null || !item.trusted || item.content.trim().isEmpty()) continue;
            if (item.source != SmartIntelligenceContract.ContextSource.USER
                    && item.source != SmartIntelligenceContract.ContextSource.CONVERSATION) continue;
            if (context.length() > 0) context.append(' ');
            String value = item.content.trim();
            if (value.length() > remaining) value = value.substring(0, remaining);
            context.append(value);
            remaining -= value.length();
            if (remaining <= 0) break;
        }
        return context.length() == 0 ? message : context.toString() + " " + message;
    }

    private static boolean isContextualFollowUp(String message) {
        String lower = message.toLowerCase(Locale.ROOT);
        return containsAny(lower, "itu", "tersebut", "lanjutkan", "lanjut", "yang tadi",
                "hal tadi", "masalah tadi", "perbaiki itu", "jelaskan lagi");
    }

    private static boolean hasTrustedConversationContext(SmartIntelligenceContract.Request request) {
        if (request == null || !request.policy.allowContext) return false;
        return hasTrustedConversationContext(request.context);
    }

    private static boolean hasTrustedConversationContext(
            List<SmartIntelligenceContract.ContextItem> context) {
        if (context == null) return false;
        for (SmartIntelligenceContract.ContextItem item : context) {
            if (item != null && item.trusted && item.content != null
                    && !item.content.trim().isEmpty()
                    && (item.source == SmartIntelligenceContract.ContextSource.USER
                    || item.source == SmartIntelligenceContract.ContextSource.CONVERSATION)) {
                return true;
            }
        }
        return false;
    }

    private static String getTrustedConversationText(
            List<SmartIntelligenceContract.ContextItem> context) {
        StringBuilder combined = new StringBuilder();
        if (context == null) return "";
        for (SmartIntelligenceContract.ContextItem item : context) {
            if (item == null || !item.trusted || item.content == null
                    || item.content.trim().isEmpty()
                    || (item.source != SmartIntelligenceContract.ContextSource.USER
                    && item.source != SmartIntelligenceContract.ContextSource.CONVERSATION)) continue;
            if (combined.length() > 0) combined.append(' ');
            combined.append(item.content.trim());
        }
        return combined.toString();
    }

    private static String getLatestTrustedAssistantMessage(
            List<SmartIntelligenceContract.ContextItem> context) {
        String latest = "";
        if (context == null) return latest;
        for (SmartIntelligenceContract.ContextItem item : context) {
            if (item == null || !item.trusted || item.content == null
                    || item.source != SmartIntelligenceContract.ContextSource.CONVERSATION) continue;
            String content = item.content.trim();
            if (content.startsWith("ENCEP:")) {
                latest = content.substring("ENCEP:".length()).trim();
            }
        }
        return latest;
    }

    private static boolean isAffirmativeReply(String message) {
        String normalized = message == null ? "" : message.trim().toLowerCase(Locale.ROOT)
                .replaceAll("[.!?,]+$", "");
        return normalized.matches("(ya|iya|oke|ok|baik|bisa|boleh|siap|setuju|mau)");
    }

    private static boolean isShortValidReply(String message) {
        String normalized = message == null ? "" : message.trim().toLowerCase(Locale.ROOT)
                .replaceAll("[.!?,]+$", "");
        return normalized.matches("(ya|iya|tidak|nggak|enggak|oke|ok|baik|bisa|boleh|siap|setuju|belum|mau|tidak bisa)");
    }

    /**
     * Conservative gibberish heuristic: detect letter-only input with an
     * implausible consonant run, while allowing common interjections and
     * valid short replies. Length alone is never used as the decision.
     */
    private static boolean isLikelyRandomText(String message) {
        if (message == null) return false;
        String normalized = message.trim().toLowerCase(Locale.ROOT);
        if (normalized.isEmpty() || isShortValidReply(normalized)) return false;
        if (!normalized.matches("[\\p{L}]+")) return false;
        if (normalized.matches("(hmm+|hm+|huh+|sst+|psst+|wkwk+|hehe+|haha+)")) return false;
        int vowels = 0;
        int longestConsonantRun = 0;
        int currentConsonantRun = 0;
        for (int i = 0; i < normalized.length(); i++) {
            char c = normalized.charAt(i);
            if ("aiueo".indexOf(c) >= 0) {
                vowels++;
                currentConsonantRun = 0;
            } else if (Character.isLetter(c)) {
                currentConsonantRun++;
                longestConsonantRun = Math.max(longestConsonantRun, currentConsonantRun);
            }
        }
        return vowels == 0 && normalized.length() >= 4
                || longestConsonantRun >= 5;
    }

    private static boolean isUnderspecified(String message) {
        String lower = message.toLowerCase(Locale.ROOT).trim();
        return containsAny(lower, "tolong", "bantu", "bantu saya", "perbaiki", "cek",
                "lanjutkan", "buatkan", "kerjakan") && lower.split("\\s+").length <= 4;
    }

    private static String joinIntentNames(List<SmartIntelligenceContract.Intent> intents) {
        List<String> names = new ArrayList<>();
        for (SmartIntelligenceContract.Intent intent : intents) names.add(intent.name());
        return join(names);
    }

    private static List<String> collectEvidence(
            String text, SmartIntelligenceContract.Intent intent) {
        String lower = text.toLowerCase(Locale.ROOT);
        List<String> evidence = new ArrayList<>();
        switch (intent) {
            case SECURITY:
                addEvidence(lower, evidence, "keamanan", "security", "vulnerability", "kerentanan", "owasp");
                break;
            case PERFORMANCE:
                addEvidence(lower, evidence, "performa", "performance", "lambat", "beban", "load");
                break;
            case DATABASE:
                addEvidence(lower, evidence, "database", "basis data", "sql", "postgres", "query");
                break;
            case ANDROID:
                addEvidence(lower, evidence, "android", "mobile", "aplikasi hp", "apk");
                break;
            case UI_UX:
                addEvidence(lower, evidence, "ui", "ux", "tampilan", "antarmuka", "desain");
                break;
            case TESTING_DEBUGGING:
                addEvidence(lower, evidence, "test", "testing", "pengujian", "bug", "error");
                break;
            case PLANNING:
                evidence.add("explicit planning command");
                break;
            default:
                break;
        }
        return evidence;
    }

    private static void addEvidence(String text, List<String> evidence, String... terms) {
        for (String term : terms) {
            if (containsAny(text, term)) evidence.add("keyword:" + term);
        }
    }

    public static String respond(String input, int taskCount) {
        return respond(input, taskCount, Collections.<SmartIntelligenceContract.ContextItem>emptyList());
    }

    public static String respond(String input, int taskCount,
                                 List<SmartIntelligenceContract.ContextItem> context) {
        String message = input == null ? "" : input.trim();
        String lower = message.toLowerCase(Locale.ROOT);
        if (message.isEmpty()) return "Pesan masih kosong. Tulis instruksi atau pertanyaan.";
        if (isLikelyRandomText(message)) {
            return "Maaf, pesan itu belum dapat saya pahami. Coba tulis ulang dengan kata atau kalimat yang lebih jelas.";
        }
        if (isShortValidReply(message)) {
            boolean hasContext = hasTrustedConversationContext(context);
            if (hasContext && isAffirmativeReply(message)) {
                String latestAssistantMessage = getLatestTrustedAssistantMessage(context)
                        .toLowerCase(Locale.ROOT);
                if (latestAssistantMessage.contains("?")
                        && containsAny(latestAssistantMessage,
                        "memperkenalkan diri", "perkenalkan diri", "kenalkan dirimu")) {
                    return LocalConversationEngine.respondBasic("perkenalkan diri", taskCount);
                }
            }
            return hasContext
                    ? "Baik, saya menangkap jawaban \"" + message + "\" dalam konteks percakapan sebelumnya. Silakan jelaskan langkah yang kamu maksud jika belum jelas."
                    : "Saya mengenali \"" + message + "\" sebagai jawaban singkat yang valid. Apa yang sedang kamu setujui atau maksud dengan jawaban ini?";
        }

        if (lower.startsWith("mock:") || lower.startsWith("simulasikan:")) {
            String prompt = message.substring(message.indexOf(':') + 1).trim();
            if (prompt.isEmpty()) return "Tulis permintaan setelah 'mock:' atau 'simulasikan:'.";
            return MOCK_ENGINE.simulate(prompt);
        }

        if ((lower.startsWith("rencanakan:") || lower.startsWith("buat rencana:"))
                && message.substring(message.indexOf(':') + 1).trim().isEmpty()) {
            return "Tulis tujuan setelah 'rencanakan:'.";
        }

        boolean explicitPlan = lower.startsWith("rencanakan:") || lower.startsWith("buat rencana:");
        String basic = LocalConversationEngine.respondBasic(message, taskCount);
        if (!explicitPlan
                && !basic.startsWith("Saya menerima pesanmu, tetapi kemampuan memahami bahasa saya masih terbatas.")) {
            return basic;
        }
        // Keep the existing text UI compatible while making the structured
        // contract the authoritative decision path for recognized requests.
        SmartIntelligenceContract.Request request = new SmartIntelligenceContract.Request(
                UUID.randomUUID().toString(), null, message, "id-ID", context,
                java.util.EnumSet.of(SmartIntelligenceContract.Capability.LOCAL_RULE_BASED),
                SmartIntelligenceContract.Connectivity.UNKNOWN,
                SmartIntelligenceContract.Policy.localOnly());
        String contextualText = resolveContextText(request, message);
        if (!explicitPlan && !hasRecognizedDomain(contextualText.toLowerCase(Locale.ROOT))
                && !isUnderspecified(message)) return basic;
        SmartIntelligenceContract.Result result = analyze(request, taskCount);
        return result.response;
    }

    private static boolean hasRecognizedDomain(String text) {
        return !findMatchingIntents(text).isEmpty();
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
        if (explicitPlan) out.append("Tujuan: ").append(prompt).append("\n");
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
