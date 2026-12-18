package com.encep.app;

import org.junit.Test;
import static org.junit.Assert.*;

public class CoreIntelligenceAnalyzerTest {
    @Test public void emptyInputRequestsClarification() {
        for (String input : new String[]{null, "", "   "}) {
            CoreDecision decision = CoreIntelligenceAnalyzer.analyze(input);
            assertEquals(1, decision.version);
            assertEquals(CoreDecision.Intent.CLARIFICATION, decision.intent);
            assertEquals(CoreDecision.NextAction.ASK_CLARIFICATION, decision.nextAction);
            assertNotNull(decision.clarificationQuestion);
        }
    }

    @Test public void explicitSimulationIsTheOnlySimulationTrigger() {
        assertEquals(CoreDecision.NextAction.RUN_MOCK_SIMULATION,
                CoreIntelligenceAnalyzer.analyze("mock: audit keamanan").nextAction);
        assertNotEquals(CoreDecision.NextAction.RUN_MOCK_SIMULATION,
                CoreIntelligenceAnalyzer.analyze("tolong simulasi audit keamanan").nextAction);
    }

    @Test public void emptyExplicitCommandsRequestClarification() {
        for (String input : new String[]{"rencanakan:", "buat rencana:   ", "mock:", "simulasikan:"}) {
            CoreDecision decision = CoreIntelligenceAnalyzer.analyze(input);
            assertEquals(CoreDecision.Intent.CLARIFICATION, decision.intent);
            assertEquals(CoreDecision.NextAction.ASK_CLARIFICATION, decision.nextAction);
        }
    }

    @Test public void singleDomainIncludesEvidenceAndSpecialistSuggestions() {
        CoreDecision decision = CoreIntelligenceAnalyzer.analyze("Audit keamanan aplikasi");
        assertEquals(CoreDecision.Intent.PLAN, decision.intent);
        assertEquals("security", decision.domains.get(0).id);
        assertTrue(decision.domains.get(0).evidence.contains("keamanan"));
        assertTrue(decision.suggestedSpecialists.contains("security-engineer"));
        assertTrue(decision.limitations.get(1).contains("bukan penugasan"));
    }

    @Test public void multipleDomainsAskInsteadOfSilentlyChoosingOne() {
        CoreDecision decision = CoreIntelligenceAnalyzer.analyze("Perbaiki keamanan Android dan database");
        assertEquals(CoreDecision.Intent.CLARIFICATION, decision.intent);
        assertEquals(CoreDecision.NextAction.ASK_CLARIFICATION, decision.nextAction);
        assertEquals(3, decision.domains.size());
    }

    @Test public void unsupportedInputUsesHonestFallback() {
        CoreDecision decision = CoreIntelligenceAnalyzer.analyze("Tolong kerjakan sesuatu yang ajaib");
        assertEquals(CoreDecision.Intent.UNSUPPORTED, decision.intent);
        assertEquals(CoreDecision.NextAction.FALLBACK, decision.nextAction);
        assertTrue(decision.suggestedSpecialists.isEmpty());
    }

    @Test public void uiTokenDoesNotMatchInsideUnrelatedWords() {
        assertTrue(CoreIntelligenceAnalyzer.analyze("Build backend API").domains.isEmpty());
        assertEquals("ui-ux", CoreIntelligenceAnalyzer.analyze("UI dashboard").domains.get(0).id);
    }

    @Test public void explainIntentRecognizedForQuestionPrefixes() {
        CoreDecision decision = CoreIntelligenceAnalyzer.analyze("jelaskan konsep basis data");
        assertEquals(CoreDecision.Intent.EXPLAIN, decision.intent);
        assertEquals(CoreDecision.NextAction.RESPOND, decision.nextAction);
        assertFalse(decision.domains.isEmpty());
    }

    @Test public void greetingsClassifiedAsConversation() {
        for (String greeting : new String[]{"halo", "hai", "hello", "selamat pagi"}) {
            CoreDecision decision = CoreIntelligenceAnalyzer.analyze(greeting);
            assertEquals(CoreDecision.Intent.CONVERSATION, decision.intent);
            assertEquals(CoreDecision.NextAction.RESPOND, decision.nextAction);
            assertEquals(CoreDecision.Priority.UNDETERMINED, decision.priority);
        }
    }

    @Test public void explicitPlanPrefixSetsPlanIntentAndNextAction() {
        CoreDecision decision = CoreIntelligenceAnalyzer.analyze("rencanakan: optimasi performa");
        assertEquals(CoreDecision.Intent.PLAN, decision.intent);
        assertEquals(CoreDecision.NextAction.PRESENT_PLAN, decision.nextAction);
        assertEquals(CoreDecision.Priority.NORMAL, decision.priority);
        assertTrue(decision.suggestedSpecialists.contains("load-tester"));
        assertTrue(decision.suggestedSpecialists.contains("qa-tester"));
    }

    @Test public void priorityAssignmentReflectsDomainSeverity() {
        CoreDecision secDecision = CoreIntelligenceAnalyzer.analyze("Tinjau celah keamanan");
        assertEquals(CoreDecision.Priority.HIGH, secDecision.priority);

        CoreDecision bugDecision = CoreIntelligenceAnalyzer.analyze("Periksa error dan bug aplikasi");
        assertEquals(CoreDecision.Priority.HIGH, bugDecision.priority);

        CoreDecision androidDecision = CoreIntelligenceAnalyzer.analyze("Buat antarmuka hp android");
        assertEquals(CoreDecision.Priority.NORMAL, androidDecision.priority);
    }
}
