package com.encep.app;

import org.junit.Test;
import static org.junit.Assert.*;

public class SmartIntelligenceCoreTest {
    @Test public void securityRequestGetsHighPriorityAndSecurityPlan() {
        String result = SmartIntelligenceCore.respond("Audit keamanan aplikasi", 2);
        assertTrue(result.contains("KEAMANAN"));
        assertTrue(result.contains("TINGGI"));
        assertTrue(result.contains("validasi input"));
        assertTrue(result.contains("RULE-BASED LOCAL"));
        assertTrue(result.contains("security-engineer"));
        assertTrue(result.contains("qa-tester"));
        assertTrue(result.contains("Spesialis hanya rekomendasi"));
    }

    @Test public void explicitPlanningCommandReturnsStructuredSteps() {
        String result = SmartIntelligenceCore.respond("rencanakan: optimasi database", 1);
        assertTrue(result.contains("Rencana kerja"));
        assertTrue(result.contains("DATABASE"));
        assertTrue(result.contains("1."));
        assertTrue(result.contains("bukan AI generatif"));
    }

    @Test public void mockCommandUsesSimulationRatherThanRealExecution() {
        String result = SmartIntelligenceCore.respond("mock: uji performa server", 0);
        assertTrue(result.contains("SIMULASI MOCK"));
        assertTrue(result.contains("simulasi saja"));
        assertTrue(result.contains("tidak ada panggilan AI"));
    }

    @Test public void buildSubstringDoesNotTriggerUiDomainClassification() {
        String result = SmartIntelligenceCore.respond("Build backend API", 0);
        assertFalse(result.contains("UI / UX"));
    }

    @Test public void standaloneUiTokenStillTriggersUiDomainClassification() {
        String result = SmartIntelligenceCore.respond("UI untuk dashboard", 0);
        assertTrue(result.contains("UI / UX"));
    }
}
