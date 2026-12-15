package com.encep.app;

import org.junit.Test;

import java.util.EnumSet;

import static org.junit.Assert.*;

public class SmartIntelligenceCoreStructuredTest {
    @Test
    public void recognizedSecurityRequestReturnsStructuredLocalResult() {
        SmartIntelligenceContract.Request request = SmartIntelligenceContract.Request.local(
                "req-security", "Audit keamanan aplikasi dan cek OWASP");

        SmartIntelligenceContract.Result result = SmartIntelligenceCore.analyze(request, 2);

        assertEquals("req-security", result.requestId);
        assertEquals(SmartIntelligenceContract.Intent.SECURITY, result.intent);
        assertEquals(SmartIntelligenceContract.Route.LOCAL, result.route);
        assertEquals(SmartIntelligenceContract.CapabilityLabel.LOCAL_RULE_BASED,
                result.capabilityLabel);
        assertEquals(SmartIntelligenceContract.Status.COMPLETED, result.status);
        assertFalse(result.evidence.isEmpty());
        assertTrue(result.response.contains("RULE-BASED LOCAL"));
        assertFalse(result.specialistRecommendations.isEmpty());
    }

    @Test
    public void multipleKeywordMatchesDoNotClaimHighConfidence() {
        SmartIntelligenceContract.Request request = SmartIntelligenceContract.Request.local(
                "req-confidence", "Audit keamanan aplikasi dan cek OWASP vulnerability");

        SmartIntelligenceContract.Result result = SmartIntelligenceCore.analyze(request, 0);

        assertEquals(SmartIntelligenceContract.Confidence.MEDIUM, result.confidence);
        assertTrue(result.evidence.size() > 1);
    }

    @Test
    public void cloudCandidateIsOnlyRoutingMetadataAndDoesNotInvokeProvider() {
        SmartIntelligenceContract.Request request = new SmartIntelligenceContract.Request(
                "req-cloud", "conversation-1", "Audit keamanan aplikasi", "id-ID",
                null, EnumSet.of(SmartIntelligenceContract.Capability.CLOUD_MODEL),
                SmartIntelligenceContract.Connectivity.ONLINE,
                new SmartIntelligenceContract.Policy(true, true));

        SmartIntelligenceContract.Result result = SmartIntelligenceCore.analyze(request, 0);

        assertEquals(SmartIntelligenceContract.Route.CLOUD_CANDIDATE, result.route);
        assertEquals(SmartIntelligenceContract.CapabilityLabel.FALLBACK,
                result.capabilityLabel);
        assertTrue(result.response.contains("belum ada provider yang dipanggil"));
        assertEquals(SmartIntelligenceContract.Status.COMPLETED, result.status);
    }

    @Test
    public void offlineRequestNeverSelectsCloudCandidate() {
        SmartIntelligenceContract.Request request = new SmartIntelligenceContract.Request(
                "req-offline", null, "Audit keamanan aplikasi", "id-ID",
                null, EnumSet.of(SmartIntelligenceContract.Capability.CLOUD_MODEL),
                SmartIntelligenceContract.Connectivity.OFFLINE,
                new SmartIntelligenceContract.Policy(true, true));

        SmartIntelligenceContract.Result result = SmartIntelligenceCore.analyze(request, 0);

        assertEquals(SmartIntelligenceContract.Route.UNSUPPORTED, result.route);
        assertEquals(SmartIntelligenceContract.Status.UNSUPPORTED, result.status);
    }

    @Test
    public void unknownIntentIsReportedAsUnsupportedRatherThanInvented() {
        SmartIntelligenceContract.Result result = SmartIntelligenceCore.analyze(
                SmartIntelligenceContract.Request.local("req-unknown",
                        "Jelaskan teori relativitas umum"), 0);

        assertEquals(SmartIntelligenceContract.Intent.UNKNOWN, result.intent);
        assertEquals(SmartIntelligenceContract.Route.UNSUPPORTED, result.route);
        assertEquals(SmartIntelligenceContract.Status.UNSUPPORTED, result.status);
        assertTrue(result.response.contains("belum didukung"));
    }
    @Test
    public void mixedDomainsAskForPriorityInsteadOfSilentlyChoosingFirst() {
        SmartIntelligenceContract.Result result = SmartIntelligenceCore.analyze(
                SmartIntelligenceContract.Request.local("req-mixed",
                        "Audit keamanan dan optimasi database"), 0);

        assertEquals(SmartIntelligenceContract.Status.NEEDS_CLARIFICATION, result.status);
        assertEquals(SmartIntelligenceContract.Intent.UNKNOWN, result.intent);
        assertNotNull(result.clarification);
        assertTrue(result.response.contains("Mana yang ingin dikerjakan lebih dahulu"));
    }

    @Test
    public void vagueInstructionAsksForClarification() {
        SmartIntelligenceContract.Result result = SmartIntelligenceCore.analyze(
                SmartIntelligenceContract.Request.local("req-vague", "Tolong bantu saya"), 0);

        assertEquals(SmartIntelligenceContract.Status.NEEDS_CLARIFICATION, result.status);
        assertNotNull(result.clarification);
    }

    @Test
    public void trustedConversationContextResolvesShortFollowUp() {
        SmartIntelligenceContract.Request request = new SmartIntelligenceContract.Request(
                "req-context", "conversation-2", "Lanjutkan itu", "id-ID",
                java.util.Arrays.asList(new SmartIntelligenceContract.ContextItem(
                        "Audit keamanan aplikasi", SmartIntelligenceContract.ContextSource.CONVERSATION, true)),
                EnumSet.of(SmartIntelligenceContract.Capability.LOCAL_RULE_BASED),
                SmartIntelligenceContract.Connectivity.OFFLINE,
                new SmartIntelligenceContract.Policy(true, false));

        SmartIntelligenceContract.Result result = SmartIntelligenceCore.analyze(request, 0);

        assertEquals(SmartIntelligenceContract.Intent.SECURITY, result.intent);
        assertEquals(SmartIntelligenceContract.Route.LOCAL, result.route);
        assertTrue(result.evidence.contains("context:trusted_conversation"));
    }

    @Test
    public void untrustedContextCannotInfluenceClassification() {
        SmartIntelligenceContract.Request request = new SmartIntelligenceContract.Request(
                "req-untrusted", "conversation-3", "Lanjutkan itu", "id-ID",
                java.util.Arrays.asList(new SmartIntelligenceContract.ContextItem(
                        "Audit keamanan aplikasi", SmartIntelligenceContract.ContextSource.RETRIEVED_DOCUMENT, false)),
                EnumSet.of(SmartIntelligenceContract.Capability.LOCAL_RULE_BASED),
                SmartIntelligenceContract.Connectivity.OFFLINE,
                new SmartIntelligenceContract.Policy(true, false));

        SmartIntelligenceContract.Result result = SmartIntelligenceCore.analyze(request, 0);

        assertEquals(SmartIntelligenceContract.Intent.UNKNOWN, result.intent);
        assertEquals(SmartIntelligenceContract.Status.NEEDS_CLARIFICATION, result.status);
    }

    @Test
    public void contextIsIgnoredWhenPolicyDisallowsIt() {
        SmartIntelligenceContract.Request request = new SmartIntelligenceContract.Request(
                "req-context-denied", "conversation-4", "Lanjutkan itu", "id-ID",
                java.util.Arrays.asList(new SmartIntelligenceContract.ContextItem(
                        "Audit keamanan aplikasi", SmartIntelligenceContract.ContextSource.CONVERSATION, true)),
                EnumSet.of(SmartIntelligenceContract.Capability.LOCAL_RULE_BASED),
                SmartIntelligenceContract.Connectivity.OFFLINE,
                new SmartIntelligenceContract.Policy(false, false));

        SmartIntelligenceContract.Result result = SmartIntelligenceCore.analyze(request, 0);

        assertEquals(SmartIntelligenceContract.Intent.UNKNOWN, result.intent);
        assertEquals(SmartIntelligenceContract.Status.NEEDS_CLARIFICATION, result.status);
    }

    @Test
    public void textAdapterUsesTrustedConversationContextForFollowUp() {
        java.util.List<SmartIntelligenceContract.ContextItem> context =
                java.util.Arrays.asList(new SmartIntelligenceContract.ContextItem(
                        "Audit keamanan aplikasi", SmartIntelligenceContract.ContextSource.CONVERSATION, true));

        String response = SmartIntelligenceCore.respond("Lanjutkan itu", 0, context);

        assertTrue(response.contains("KEAMANAN"));
        assertTrue(response.contains("RULE-BASED LOCAL"));
    }

    @Test
    public void textAdapterReturnsClarificationForVagueRequest() {
        String response = SmartIntelligenceCore.respond("Tolong bantu saya", 0);

        assertTrue(response.contains("Bisa jelaskan sedikit lebih spesifik"));
    }

    @Test
    public void explicitPlanningCommandUsesStructuredPlanningIntent() {
        SmartIntelligenceContract.Result result = SmartIntelligenceCore.analyze(
                SmartIntelligenceContract.Request.local("req-plan", "rencanakan: audit keamanan aplikasi"), 0);

        assertEquals(SmartIntelligenceContract.Intent.SECURITY, result.intent);
        assertEquals(SmartIntelligenceContract.Route.LOCAL, result.route);
        assertEquals(SmartIntelligenceContract.Status.COMPLETED, result.status);
    }

    @Test
    public void planningCommandWithoutDomainUsesPlanningIntent() {
        SmartIntelligenceContract.Result result = SmartIntelligenceCore.analyze(
                SmartIntelligenceContract.Request.local("req-plan-general", "rencanakan: susun jadwal belajar"), 0);

        assertEquals(SmartIntelligenceContract.Intent.PLANNING, result.intent);
        assertEquals(SmartIntelligenceContract.Route.LOCAL, result.route);
        assertEquals(SmartIntelligenceContract.Status.COMPLETED, result.status);
    }

    @Test
    public void textAdapterRoutesExplicitPlanningThroughStructuredCore() {
        String response = SmartIntelligenceCore.respond("rencanakan: susun jadwal belajar", 0);

        assertTrue(response.contains("RULE-BASED LOCAL"));
        assertTrue(response.contains("susun jadwal belajar"));
    }

    @Test
    public void likelyRandomConsonantInputGetsSpecificFallback() {
        SmartIntelligenceContract.Result result = SmartIntelligenceCore.analyze(
                SmartIntelligenceContract.Request.local("req-random", "bdjsjdn"), 0);

        assertEquals(SmartIntelligenceContract.Intent.UNKNOWN, result.intent);
        assertEquals(SmartIntelligenceContract.Status.UNSUPPORTED, result.status);
        assertTrue(result.evidence.contains("input:likely_random_text"));
        assertTrue(result.response.contains("tulis ulang"));
    }

    @Test
    public void shortValidRepliesAreNotRejectedAsRandomText() {
        for (String reply : new String[]{"ya", "bisa", "tidak", "oke"}) {
            String response = SmartIntelligenceCore.respond(reply, 0);
            assertTrue("Expected valid short reply: " + reply,
                    response.contains("jawaban singkat yang valid"));
        }
    }

    @Test
    public void shortReplyCanUseTrustedPreviousConversationContext() {
        java.util.List<SmartIntelligenceContract.ContextItem> context =
                java.util.Arrays.asList(new SmartIntelligenceContract.ContextItem(
                        "ENCEP: Apakah kamu ingin saya memperkenalkan diri?",
                        SmartIntelligenceContract.ContextSource.CONVERSATION, true));

        String response = SmartIntelligenceCore.respond("bisa", 0, context);

        assertTrue(response.contains("Saya ENCEP"));
        assertTrue(response.contains("belum memakai model AI generatif"));
    }

    @Test
    public void affirmativeReplyDoesNotMatchAnOlderAssistantQuestion() {
        java.util.List<SmartIntelligenceContract.ContextItem> context =
                java.util.Arrays.asList(
                        new SmartIntelligenceContract.ContextItem(
                                "ENCEP: Apakah kamu ingin saya memperkenalkan diri?",
                                SmartIntelligenceContract.ContextSource.CONVERSATION, true),
                        new SmartIntelligenceContract.ContextItem(
                                "Pengguna: Tidak sekarang",
                                SmartIntelligenceContract.ContextSource.CONVERSATION, true),
                        new SmartIntelligenceContract.ContextItem(
                                "ENCEP: Apakah kamu ingin saya membantu tugas lain?",
                                SmartIntelligenceContract.ContextSource.CONVERSATION, true));

        String response = SmartIntelligenceCore.respond("bisa", 0, context);

        assertFalse(response.contains("Saya ENCEP, asisten lokal offline-first"));
        assertTrue(response.contains("konteks percakapan sebelumnya"));
    }

    @Test
    public void recentConversationWindowUsesMultipleTrustedTurns() {
        java.util.List<SmartIntelligenceContract.ContextItem> context =
                java.util.Arrays.asList(
                        new SmartIntelligenceContract.ContextItem(
                                "Pengguna: Saya ingin audit keamanan aplikasi",
                                SmartIntelligenceContract.ContextSource.CONVERSATION, true),
                        new SmartIntelligenceContract.ContextItem(
                                "ENCEP: Apakah kamu ingin saya lanjutkan audit keamanan aplikasi?",
                                SmartIntelligenceContract.ContextSource.CONVERSATION, true));

        String response = SmartIntelligenceCore.respond("Lanjutkan itu", 0, context);

        assertTrue(response.contains("KEAMANAN"));
        assertTrue(response.contains("RULE-BASED LOCAL"));
    }

    @Test
    public void selfIntroductionRequestIsRecognizedByBasicConversationAdapter() {
        String response = SmartIntelligenceCore.respond("bisakah kamu memperkenalkan diri", 0);

        assertTrue(response.contains("Saya ENCEP"));
        assertTrue(response.contains("belum memakai model AI generatif"));
    }

}
