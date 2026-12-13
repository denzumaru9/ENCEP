package com.encep.app;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;

/**
 * Android port of the repository SmartMock workflow.
 * Deterministic and local-only: it never calls AI services or executes tools.
 */
public final class SmartMockEngine {
    private static final class Specialist {
        final String id;
        final String name;
        final String searchable;

        Specialist(String id, String name, String searchable) {
            this.id = id;
            this.name = name;
            this.searchable = searchable.toLowerCase(Locale.ROOT);
        }
    }

    private static final List<Specialist> SPECIALISTS = Arrays.asList(
            new Specialist("github-repos-owner", "GitHub Repos Owner", "repository github git"),
            new Specialist("backend-engineer", "Backend Engineer", "backend api server endpoint"),
            new Specialist("frontend-engineer", "Frontend Engineer", "frontend web interface"),
            new Specialist("app-developer", "App Developer", "android mobile ios application"),
            new Specialist("product-manager", "Product Manager", "product requirements roadmap"),
            new Specialist("ux-designer", "UX Designer", "ux ui design interface"),
            new Specialist("qa-tester", "QA Tester", "qa quality test testing"),
            new Specialist("automation-qa-tester", "Automation QA Tester", "automation e2e testing"),
            new Specialist("load-tester", "Load Tester", "load stress performance throughput"),
            new Specialist("sre-engineer", "SRE Engineer", "reliability performance operations"),
            new Specialist("infra-engineer", "Infra Engineer", "infrastructure cloud server"),
            new Specialist("dba-engineer", "DBA Engineer", "database sql postgres query"),
            new Specialist("platform-engineer", "Platform Engineer", "platform infrastructure"),
            new Specialist("devops-engineer", "DevOps Engineer", "devops ci cd deployment"),
            new Specialist("noc-engineer", "NOC Engineer", "network monitoring operations"),
            new Specialist("operations-engineer", "Operations Engineer", "operations process"),
            new Specialist("projects-manager", "Projects Manager", "project management planning"),
            new Specialist("security-engineer", "Security Engineer", "security vulnerability owasp"),
            new Specialist("code-review-engineer", "Code Review Engineer", "code review quality"),
            new Specialist("technical-architect", "Technical Architect", "architecture system design")
    );

    public List<String> selectSpecialists(String prompt) {
        String text = prompt == null ? "" : prompt.toLowerCase(Locale.ROOT);
        Set<String> chosen = new LinkedHashSet<>();

        addHint(text, chosen, new String[]{"keamanan", "security", "vulnerability", "kerentanan", "owasp"},
                "security-engineer", "code-review-engineer");
        addHint(text, chosen, new String[]{"beban", "load test", "stress test", "performa", "performance", "throughput"},
                "load-tester", "sre-engineer");
        addHint(text, chosen, new String[]{"database", "basis data", "postgres", "sql", "query"},
                "dba-engineer", "backend-engineer");
        addHint(text, chosen, new String[]{"frontend", "antarmuka", "tampilan", "ui", "ux", "desain", "design"},
                "frontend-engineer", "ux-designer");
        addHint(text, chosen, new String[]{"backend", "api", "server", "endpoint"},
                "backend-engineer", "infra-engineer");
        addHint(text, chosen, new String[]{"android", "mobile", "ios", "aplikasi mobile"},
                "app-developer", "ux-designer");
        addHint(text, chosen, new String[]{"otomatis", "automation", "e2e", "pengujian", "testing", "test"},
                "automation-qa-tester", "qa-tester");
        addHint(text, chosen, new String[]{"website", "web app", "toko online", "aplikasi", "platform"},
                "technical-architect", "frontend-engineer", "backend-engineer");
        addHint(text, chosen, new String[]{"cloud", "infrastruktur", "infrastructure", "deploy", "deployment", "ci/cd"},
                "infra-engineer", "devops-engineer", "sre-engineer");

        if (chosen.size() < 3) {
            for (Specialist specialist : SPECIALISTS) {
                if (chosen.size() >= 3) break;
                if (containsAny(text, specialist.searchable.split(" "))) chosen.add(specialist.id);
            }
        }
        if (chosen.isEmpty()) chosen.add("technical-architect");
        chosen.add("qa-tester");

        List<String> result = new ArrayList<>(chosen);
        if (result.size() > 4) return new ArrayList<>(result.subList(0, 4));
        return result;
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

    private static void addHint(String text, Set<String> chosen, String[] hints, String... ids) {
        if (containsAny(text, hints)) chosen.addAll(Arrays.asList(ids));
    }

    private static boolean containsAny(String text, String... terms) {
        for (String term : terms) {
            if (term != null && !term.isEmpty() && text.contains(term)) return true;
        }
        return false;
    }

    private static Specialist find(String id) {
        for (Specialist specialist : SPECIALISTS) if (specialist.id.equals(id)) return specialist;
        return null;
    }

    private static String join(List<String> values) {
        StringBuilder out = new StringBuilder();
        for (String value : values) {
            if (out.length() > 0) out.append(", ");
            Specialist specialist = find(value);
            out.append(specialist == null ? value : specialist.name);
        }
        return out.toString();
    }
}
