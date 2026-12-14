package com.encep.app;

import org.junit.Test;
import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import static org.junit.Assert.*;

public class SmartMockEngineTest {
    @Test public void matchesRepositoryWideSharedRoutingFixtures() throws Exception {
        InputStream stream = getClass().getClassLoader().getResourceAsStream("smartmock-routing-fixtures.json");
        assertNotNull("shared SmartMock routing fixture resource must be present", stream);
        String json;
        try (InputStream input = stream) {
            json = new String(input.readAllBytes(), StandardCharsets.UTF_8);
        }

        Pattern casePattern = Pattern.compile(
                "\\{\\s*\"id\"\\s*:\\s*\"([^\"]+)\".*?\"prompt\"\\s*:\\s*\"([^\"]*)\".*?\"targetAgent\"\\s*:\\s*(null|\"([^\"]*)\").*?\"limit\"\\s*:\\s*(\\d+).*?\"expected\"\\s*:\\s*\\[(.*?)\\]",
                Pattern.DOTALL);
        Matcher cases = casePattern.matcher(json);
        Matcher fixtureIds = Pattern.compile("\\\"id\\\"\\s*:").matcher(json);
        int declaredFixtureCount = 0;
        while (fixtureIds.find()) declaredFixtureCount++;

        SmartMockEngine engine = new SmartMockEngine();
        int count = 0;

        while (cases.find()) {
            String id = cases.group(1);
            String prompt = cases.group(2);
            String target = "null".equals(cases.group(3)) ? null : cases.group(4);
            int limit = Integer.parseInt(cases.group(5));
            Matcher ids = Pattern.compile("\"([^\"]+)\"").matcher(cases.group(6));
            java.util.ArrayList<String> expected = new java.util.ArrayList<>();
            while (ids.find()) expected.add(ids.group(1));

            List<String> selected = engine.selectSpecialists(prompt, target, limit);
            System.out.println("SMARTMOCK_FIXTURE " + id + " expected=" + expected + " actual=" + selected);
            assertEquals("shared fixture " + id + " expected " + expected + " but was " + selected, expected, selected);
            assertEquals("shared fixture must be deterministic: " + id, selected,
                    engine.selectSpecialists(prompt, target, limit));
            assertEquals("shared fixture must not duplicate specialists: " + id,
                    new HashSet<>(selected).size(), selected.size());
            assertFalse("shared fixture must never select CEA: " + id, selected.contains("cea"));
            assertTrue("shared fixture must respect limit: " + id, selected.size() <= limit);
            if (limit > 1) assertTrue("shared fixture must include QA when limit permits: " + id,
                    selected.contains("qa-tester"));
            count++;
        }

        assertTrue("at least one shared routing fixture must be exercised", declaredFixtureCount > 0);
        assertEquals("every declared shared routing fixture must be parsed and exercised",
                declaredFixtureCount, count);
    }

    @Test public void routesSecurityRequestToSecurityAndQa() {
        List<String> selected = new SmartMockEngine().selectSpecialists("Lakukan audit keamanan server");
        assertTrue(selected.contains("security-engineer"));
        assertTrue(selected.contains("qa-tester"));
    }

    @Test public void routesAndroidRequestToAppDeveloper() {
        List<String> selected = new SmartMockEngine().selectSpecialists("Perbaiki aplikasi Android mobile");
        assertTrue(selected.contains("app-developer"));
        assertTrue(selected.contains("qa-tester"));
    }

    @Test public void normalizesNonPositiveLimitsAndRespectsRequestedMaximum() {
        SmartMockEngine engine = new SmartMockEngine();

        assertEquals(1, engine.selectSpecialists("Audit keamanan server", null, 0).size());
        assertEquals(1, engine.selectSpecialists("Audit keamanan server", null, -3).size());
        assertEquals(1, engine.selectSpecialists("Audit keamanan server", "dba-engineer", 1).size());
        assertTrue(engine.selectSpecialists("Audit keamanan server", null, 2).size() <= 2);
    }

    @Test public void directTargetAndUnknownTargetHavePredictableFallbacks() {
        SmartMockEngine engine = new SmartMockEngine();

        List<String> direct = engine.selectSpecialists("Tugas umum", "dba-engineer", 2);
        assertEquals("dba-engineer", direct.get(0));
        assertTrue(direct.contains("qa-tester"));

        List<String> unknown = engine.selectSpecialists("Audit keamanan server", "unknown-specialist", 4);
        assertTrue(unknown.contains("qa-tester"));
        assertFalse(unknown.contains("unknown-specialist"));
    }

    @Test public void selectedSpecialistsAreUniqueAndWithinLimit() {
        List<String> selected = new SmartMockEngine().selectSpecialists(
                "Audit keamanan database backend Android dan website", null, 4);
        Set<String> unique = new HashSet<>(selected);

        assertEquals(unique.size(), selected.size());
        assertTrue(selected.size() <= 4);
    }

    @Test public void simulationIsExplicitAndDoesNotClaimExecution() {
        String result = new SmartMockEngine().simulate("Buat website toko online");
        assertTrue(result.contains("SIMULASI MOCK"));
        assertTrue(result.contains("mock.analysis"));
        assertTrue(result.contains("bukan deliverable implementasi"));
        assertTrue(result.contains("tidak ada panggilan AI"));
    }

    @Test public void representativeRoutingVectorsPreserveStableSpecialistPriority() {
        SmartMockEngine engine = new SmartMockEngine();

        assertEquals(Arrays.asList(
                "security-engineer",
                "code-review-engineer",
                "backend-engineer",
                "qa-tester"
        ), engine.selectSpecialists("Lakukan audit keamanan server"));
        assertEquals(Arrays.asList(
                "app-developer",
                "ux-designer",
                "technical-architect",
                "qa-tester"
        ), engine.selectSpecialists("Perbaiki aplikasi Android mobile"));
    }

    @Test public void buildSubstringDoesNotTriggerUiSpecialists() {
        List<String> selected = new SmartMockEngine().selectSpecialists("Build backend API");

        assertTrue(selected.contains("backend-engineer"));
        assertFalse(selected.contains("frontend-engineer"));
        assertFalse(selected.contains("ux-designer"));
    }

    @Test public void recognizesStandaloneUiAndUxHints() {
        SmartMockEngine engine = new SmartMockEngine();

        assertTrue(engine.selectSpecialists("UI").contains("frontend-engineer"));
        assertTrue(engine.selectSpecialists("UX").contains("ux-designer"));
    }

    @Test public void routingIsDeterministicAndValidForEmptyAndMixedDomainPrompts() {
        SmartMockEngine engine = new SmartMockEngine();
        String[] prompts = {
                null,
                "",
                "   ",
                "Permintaan umum",
                "Audit keamanan server",
                "Rancang aplikasi Android dan database"
        };

        for (String prompt : prompts) {
            List<String> first = engine.selectSpecialists(prompt);
            List<String> second = engine.selectSpecialists(prompt);

            assertEquals(first, second);
            assertEquals(new HashSet<>(first).size(), first.size());
            assertFalse(first.contains("cea"));
            assertTrue(first.contains("qa-tester"));
            assertTrue(first.size() <= 4);
        }
    }


    @Test public void rapidSubstringDoesNotTriggerApiRouting() {
        assertEquals(Arrays.asList("qa-tester"), new SmartMockEngine().selectSpecialists("Rapid adjustment"));
    }

}
