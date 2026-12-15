package com.encep.app;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Pattern;

/** Deterministic offline-first classifier. It never assigns or executes work. */
public final class CoreIntelligenceAnalyzer {
    private static final String[][] TERMS = {
        {"security", "keamanan", "security", "vulnerability", "kerentanan", "owasp"},
        {"performance", "performa", "performance", "lambat", "beban", "load"},
        {"database", "database", "basis data", "postgres", "sql", "query"},
        {"android", "android", "mobile", "aplikasi hp", "apk"},
        {"ui-ux", "ui", "ux", "tampilan", "antarmuka", "desain"},
        {"testing-debugging", "testing", "test", "pengujian", "bug", "error", "debugging"}
    };

    private CoreIntelligenceAnalyzer() {}

    public static CoreDecision analyze(String input) {
        String text = input == null ? "" : input.trim().replaceAll("\\s+", " ");
        String lower = text.toLowerCase(Locale.ROOT);
        List<CoreDecision.DomainEvidence> domains = new ArrayList<>();
        List<String> explanation = new ArrayList<>();
        Set<String> specialists = new LinkedHashSet<>();

        for (String[] domain : TERMS) {
            List<String> evidence = new ArrayList<>();
            for (int i = 1; i < domain.length; i++) {
                if (containsWord(lower, domain[i])) evidence.add(domain[i]);
            }
            if (!evidence.isEmpty()) {
                domains.add(new CoreDecision.DomainEvidence(domain[0], evidence));
                explanation.add("Domain " + domain[0] + " cocok dengan sinyal: " + join(evidence) + ".");
                specialists.addAll(specialistsFor(domain[0]));
            }
        }
        if (!domains.isEmpty()) specialists.add("qa-tester");

        boolean simulationPrefix = lower.startsWith("mock:") || lower.startsWith("simulasikan:");
        boolean planPrefix = lower.startsWith("rencanakan:") || lower.startsWith("buat rencana:");
        boolean explicitSimulation = simulationPrefix && !lower.substring(lower.indexOf(':') + 1).trim().isEmpty();
        boolean explicitPlan = planPrefix && !lower.substring(lower.indexOf(':') + 1).trim().isEmpty();
        CoreDecision.Intent intent;
        if (text.isEmpty()) intent = CoreDecision.Intent.CLARIFICATION;
        else if (explicitSimulation) intent = CoreDecision.Intent.SIMULATE;
        else if ((simulationPrefix && !explicitSimulation) || (planPrefix && !explicitPlan)) intent = CoreDecision.Intent.CLARIFICATION;
        else if (explicitPlan) intent = CoreDecision.Intent.PLAN;
        else if (startsWithAny(lower, "jelaskan", "apa itu", "mengapa", "kenapa", "bagaimana cara")) intent = CoreDecision.Intent.EXPLAIN;
        else if (domains.size() > 1) intent = CoreDecision.Intent.CLARIFICATION;
        else if (domains.size() == 1) intent = CoreDecision.Intent.PLAN;
        else if (matches(lower, "halo|hai|hello|selamat pagi|selamat siang|selamat sore|selamat malam")) intent = CoreDecision.Intent.CONVERSATION;
        else intent = CoreDecision.Intent.UNSUPPORTED;

        CoreDecision.NextAction nextAction = explicitSimulation
                ? CoreDecision.NextAction.RUN_MOCK_SIMULATION
                : explicitPlan || intent == CoreDecision.Intent.PLAN
                    ? CoreDecision.NextAction.PRESENT_PLAN
                    : intent == CoreDecision.Intent.CLARIFICATION
                        ? CoreDecision.NextAction.ASK_CLARIFICATION
                        : intent == CoreDecision.Intent.UNSUPPORTED
                            ? CoreDecision.NextAction.FALLBACK
                            : CoreDecision.NextAction.RESPOND;

        CoreDecision.Confidence confidence = domains.size() > 1
                ? CoreDecision.Confidence.MEDIUM
                : domains.size() == 1 ? CoreDecision.Confidence.HIGH : CoreDecision.Confidence.LOW;
        CoreDecision.Priority priority = containsDomain(domains, "security") || containsDomain(domains, "testing-debugging")
                ? CoreDecision.Priority.HIGH
                : domains.isEmpty() ? CoreDecision.Priority.UNDETERMINED : CoreDecision.Priority.NORMAL;
        String clarification = intent == CoreDecision.Intent.CLARIFICATION
                ? domains.size() > 1 ? "Bagian mana yang ingin diprioritaskan terlebih dahulu?"
                    : "Apa tujuan atau hasil yang ingin kamu capai?"
                : null;

        List<String> limitations = new ArrayList<>(Arrays.asList(
                "Keputusan dibuat dengan aturan deterministik lokal, bukan model AI generatif.",
                "Rekomendasi spesialis bukan penugasan dan tidak menjalankan tool atau mengubah file."
        ));
        if (explicitSimulation) limitations.add("Simulasi hanya berjalan atas perintah eksplisit dan bukan eksekusi nyata.");

        return new CoreDecision(text, intent, domains, confidence, priority, nextAction,
                clarification, new ArrayList<>(specialists), explanation, limitations);
    }

    private static boolean containsWord(String text, String term) {
        String expression = "(?<![\\p{L}\\p{N}])" + Pattern.quote(term) + "(?![\\p{L}\\p{N}])";
        return Pattern.compile(expression).matcher(text).find();
    }

    private static boolean startsWithAny(String text, String... terms) {
        for (String term : terms) if (text.startsWith(term)) return true;
        return false;
    }

    private static boolean matches(String text, String expression) {
        return Pattern.compile("^(?:" + expression + ")[!. ]*$").matcher(text).find();
    }

    private static boolean containsDomain(List<CoreDecision.DomainEvidence> domains, String id) {
        for (CoreDecision.DomainEvidence domain : domains) if (domain.id.equals(id)) return true;
        return false;
    }

    private static List<String> specialistsFor(String domain) {
        switch (domain) {
            case "security": return Arrays.asList("security-engineer", "code-review-engineer");
            case "performance": return Arrays.asList("load-tester", "sre-engineer");
            case "database": return Arrays.asList("dba-engineer", "backend-engineer");
            case "android": return Arrays.asList("app-developer", "ux-designer");
            case "ui-ux": return Arrays.asList("frontend-engineer", "ux-designer");
            case "testing-debugging": return Arrays.asList("automation-qa-tester", "qa-tester");
            default: return new ArrayList<>();
        }
    }

    private static String join(List<String> values) {
        return String.join(", ", values);
    }
}
