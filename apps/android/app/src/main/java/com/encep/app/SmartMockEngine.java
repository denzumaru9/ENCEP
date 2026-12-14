package com.encep.app;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Pattern;

/**
 * Android adaptation of the repository SmartMockEngine v1.
 * Specialist routing is deterministic; the workflow is simulation-only.
 */
public final class SmartMockEngine {
    private static final Set<String> STOP_WORDS = new HashSet<>(Arrays.asList(
            "yang", "dan", "atau", "untuk", "dengan", "dari", "pada", "dalam",
            "buat", "tolong", "saya", "kami", "kita", "the", "and", "for",
            "with", "from", "this", "that", "your", "you", "please", "complete", "lengkap", "build"
    ));

    private static final class Specialist {
        final String id;
        final String name;
        final String searchable;

        Specialist(String id, String name, String searchable) {
            this.id = id;
            this.name = name;
            this.searchable = searchable;
        }
    }

    private static final class ScoredSpecialist {
        final String id;
        final int score;

        ScoredSpecialist(String id, int score) {
            this.id = id;
            this.score = score;
        }
    }

    private static final List<Specialist> SPECIALISTS = Arrays.asList(
            new Specialist("github-repos-owner", "GitHub Repos Owner", "repository github git version control ci cd release engineering branch strategy"),
            new Specialist("backend-engineer", "Backend Engineer", "backend api server endpoint database design microservices distributed systems TypeScript Node.js Python Go SQL"),
            new Specialist("frontend-engineer", "Frontend Engineer", "frontend web interface UI component design responsive accessibility React Next.js TypeScript JavaScript CSS"),
            new Specialist("app-developer", "App Developer", "android mobile ios application offline first Kotlin Swift React Native mobile development"),
            new Specialist("product-manager", "Product Manager", "product requirements roadmap acceptance criteria user stories prioritization"),
            new Specialist("ux-designer", "UX Designer", "ux ui design interface usability user experience accessibility"),
            new Specialist("qa-tester", "QA Tester", "qa quality test testing regression validation"),
            new Specialist("automation-qa-tester", "Automation QA Tester", "automation e2e end to end testing test runner"),
            new Specialist("load-tester", "Load Tester", "load stress performance throughput benchmark load testing stress testing performance analysis capacity planning bottleneck identification load tests stress tests soak tests performance baselines"),
            new Specialist("sre-engineer", "SRE Engineer", "reliability performance operations monitoring incident"),
            new Specialist("infra-engineer", "Infra Engineer", "infrastructure cloud server networking"),
            new Specialist("dba-engineer", "DBA Engineer", "database sql postgres prisma query schema indexing"),
            new Specialist("platform-engineer", "Platform Engineer", "platform infrastructure developer platform"),
            new Specialist("devops-engineer", "DevOps Engineer", "devops ci cd deployment pipeline automation implement"),
            new Specialist("noc-engineer", "NOC Engineer", "network monitoring observability operations"),
            new Specialist("operations-engineer", "Operations Engineer", "operations process automation batch runbook"),
            new Specialist("projects-manager", "Projects Manager", "project management planning milestone dependency risk"),
            new Specialist("security-engineer", "Security Engineer", "security vulnerability owasp threat modeling authentication authorization cryptography"),
            new Specialist("code-review-engineer", "Code Review Engineer", "code review quality refactoring static analysis maintainability"),
            new Specialist("technical-architect", "Technical Architect", "architecture system design distributed systems API technical strategy")
    );

    public List<String> selectSpecialists(String prompt) {
        return selectSpecialists(prompt, null, 4);
    }

    public List<String> selectSpecialists(String prompt, String targetAgent, int limit) {
        int safeLimit = Math.max(1, limit);
        if (targetAgent != null && !targetAgent.equals("cea")) {
            Specialist target = find(targetAgent);
            if (target != null) {
                List<String> direct = new ArrayList<>();
                direct.add(target.id);
                if (!target.id.equals("qa-tester")) direct.add("qa-tester");
                return new ArrayList<>(direct.subList(0, Math.min(safeLimit, direct.size())));
            }
        }

        String text = prompt == null ? "" : prompt.toLowerCase(Locale.ROOT);
        Set<String> promptWords = new HashSet<>(words(text));
        Set<String> hintedIds = new LinkedHashSet<>();
        addHint(text, hintedIds, new String[]{"keamanan", "security", "vulnerability", "kerentanan", "penetration", "owasp"},
                "security-engineer", "code-review-engineer");
        addHint(text, hintedIds, new String[]{"beban", "load test", "stress test", "performa", "performance", "throughput"},
                "load-tester", "sre-engineer");
        addHint(text, hintedIds, new String[]{"database", "basis data", "postgres", "sql", "prisma", "query"},
                "dba-engineer", "backend-engineer");
        addHint(text, hintedIds, new String[]{"frontend", "antarmuka", "tampilan", "desain", "design"},
                "frontend-engineer", "ux-designer");
        if (containsUiToken(text)) hintedIds.addAll(Arrays.asList("frontend-engineer", "ux-designer"));
        addHint(text, hintedIds, new String[]{"backend", "server", "endpoint"},
                "backend-engineer", "infra-engineer");
        if (containsToken(text, "api")) hintedIds.addAll(Arrays.asList("backend-engineer", "infra-engineer"));
        addHint(text, hintedIds, new String[]{"android", "mobile", "ios", "aplikasi mobile"},
                "app-developer", "ux-designer");
        addHint(text, hintedIds, new String[]{"otomatis", "automation", "e2e", "end.to.end", "end-to-end", "end to end", "end_to_end", "pengujian", "testing", "test"},
                "automation-qa-tester", "qa-tester");
        addHint(text, hintedIds, new String[]{"website", "web app", "toko online", "e.commerce", "e-commerce", "e commerce", "e_commerce", "aplikasi", "platform"},
                "technical-architect", "frontend-engineer", "backend-engineer");
        addHint(text, hintedIds, new String[]{"cloud", "infrastruktur", "infrastructure", "deploy", "deployment", "ci.cd", "ci/cd", "ci-cd", "ci cd", "ci_cd"},
                "infra-engineer", "devops-engineer", "sre-engineer");

        List<ScoredSpecialist> scored = new ArrayList<>();
        for (Specialist specialist : SPECIALISTS) {
            int score = 0;
            for (String word : words(specialist.name + " " + specialist.searchable)) {
                if (promptWords.contains(word)) score++;
            }
            if (hintedIds.contains(specialist.id)) score += 10;
            scored.add(new ScoredSpecialist(specialist.id, score));
        }
        Collections.sort(scored, new Comparator<ScoredSpecialist>() {
            @Override public int compare(ScoredSpecialist left, ScoredSpecialist right) {
                int byScore = Integer.compare(right.score, left.score);
                return byScore != 0 ? byScore : left.id.compareTo(right.id);
            }
        });

        int specialistLimit = Math.max(1, safeLimit - 1);
        List<String> chosen = new ArrayList<>();
        for (String id : hintedIds) {
            if (chosen.size() >= specialistLimit) break;
            chosen.add(id);
        }
        for (ScoredSpecialist item : scored) {
            if (chosen.size() >= specialistLimit) break;
            if (item.score > 0 && !chosen.contains(item.id)) chosen.add(item.id);
        }

        boolean broadTask = containsAny(text, "website", "web app", "aplikasi", "application",
                "platform", "sistem", "system", "project", "proyek", "build", "buat",
                "develop", "kembangkan", "audit", "test", "pengujian", "server",
                "database", "code", "kode") || containsToken(text, "api");
        if (broadTask && chosen.size() < 2) {
            if (!chosen.contains("technical-architect")) chosen.add("technical-architect");
            if (chosen.size() < 2 && !chosen.contains("backend-engineer")) chosen.add("backend-engineer");
        }
        if (!chosen.contains("qa-tester")) chosen.add("qa-tester");

        List<String> unique = new ArrayList<>(new LinkedHashSet<>(chosen));
        return new ArrayList<>(unique.subList(0, Math.min(safeLimit, unique.size())));
    }

    public String simulate(String prompt) {
        List<String> selected = selectSpecialists(prompt);
        StringBuilder out = new StringBuilder();
        out.append("[SIMULASI MOCK — LOKAL]\n");
        out.append("Permintaan: ").append(prompt == null ? "" : prompt.trim()).append("\n\n");
        out.append("CEA memulai simulasi analisis dan koordinasi.\n");
        out.append("Spesialis terpilih: ").append(join(selected)).append("\n\n");
        int step = 1;
        for (String id : selected) {
            Specialist specialist = find(id);
            String name = specialist == null ? id : specialist.name;
            out.append(step++).append(". ").append(name).append("\n");
            out.append("   • Lifecycle: start → analysis → end\n");
            out.append("   • Collaboration: CEA ↔ ").append(name).append("\n");
            out.append("   • Tool event: mock.analysis (simulasi saja)\n");
            out.append("   • Ringkasan: aspek pekerjaan ditinjau secara konseptual; tidak ada perubahan kode atau file.\n");
        }
        out.append("\nLaporan CEA — simulasi selesai.\n");
        out.append("Batasan: tidak ada panggilan AI, akses jaringan, eksekusi tool, pembuatan file, atau pengujian nyata. ");
        out.append("Hasil ini bukan deliverable implementasi.");
        return out.toString();
    }

    private static boolean containsToken(String text, String token) {
        String expression = "(?<![a-z0-9])" + Pattern.quote(token) + "(?![a-z0-9])";
        return Pattern.compile(expression).matcher(text).find();
    }

    private static boolean containsUiToken(String text) {
        return text.matches("(?s).*\\bui\\b.*") || text.matches("(?s).*\\bux\\b.*");
    }

    private static void addHint(String text, Set<String> chosen, String[] hints, String... ids) {
        if (containsAny(text, hints)) chosen.addAll(Arrays.asList(ids));
    }

    private static List<String> words(String value) {
        List<String> result = new ArrayList<>();
        String[] tokens = value.toLowerCase(Locale.ROOT).split("[^a-z0-9+#.\\-]+");
        for (String token : tokens) {
            if (token.length() >= 2 && !STOP_WORDS.contains(token)) result.add(token);
        }
        return result;
    }

    private static boolean containsAny(String text, String... terms) {
        for (String term : terms) if (term != null && !term.isEmpty() && text.contains(term)) return true;
        return false;
    }

    private static Specialist find(String id) {
        for (Specialist specialist : SPECIALISTS) if (specialist.id.equals(id)) return specialist;
        return null;
    }

    private static String join(List<String> ids) {
        StringBuilder out = new StringBuilder();
        for (String id : ids) {
            if (out.length() > 0) out.append(", ");
            Specialist specialist = find(id);
            out.append(specialist == null ? id : specialist.name);
        }
        return out.toString();
    }
}
