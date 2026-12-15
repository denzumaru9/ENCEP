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
}
