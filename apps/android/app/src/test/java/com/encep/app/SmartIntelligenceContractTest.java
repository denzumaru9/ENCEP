package com.encep.app;

import org.junit.Test;

import java.util.ArrayList;
import java.util.EnumSet;
import java.util.List;

import static org.junit.Assert.*;

public class SmartIntelligenceContractTest {
    @Test
    public void requestCopiesContextAndCapabilities() {
        List<SmartIntelligenceContract.ContextItem> context = new ArrayList<>();
        context.add(new SmartIntelligenceContract.ContextItem(
                "User-provided context", SmartIntelligenceContract.ContextSource.USER, true));
        EnumSet<SmartIntelligenceContract.Capability> capabilities =
                EnumSet.of(SmartIntelligenceContract.Capability.LOCAL_RULE_BASED);

        SmartIntelligenceContract.Request request = new SmartIntelligenceContract.Request(
                "request-1", "conversation-1", "Tolong bantu", "id-ID", context,
                capabilities, SmartIntelligenceContract.Connectivity.OFFLINE,
                SmartIntelligenceContract.Policy.localOnly());

        context.clear();
        capabilities.clear();

        assertEquals(1, request.context.size());
        assertTrue(request.capabilities.contains(
                SmartIntelligenceContract.Capability.LOCAL_RULE_BASED));
        assertEquals(SmartIntelligenceContract.Connectivity.OFFLINE, request.connectivity);
        assertFalse(request.policy.allowCloudRouting);
    }

    @Test(expected = UnsupportedOperationException.class)
    public void requestContextIsImmutable() {
        SmartIntelligenceContract.Request request =
                SmartIntelligenceContract.Request.local("request-2", "Halo");
        request.context.add(new SmartIntelligenceContract.ContextItem(
                "unexpected", SmartIntelligenceContract.ContextSource.USER, true));
    }

    @Test(expected = IllegalArgumentException.class)
    public void requestRequiresCorrelationId() {
        SmartIntelligenceContract.Request.local(" ", "Halo");
    }

    @Test
    public void localRequestDefaultsToLocalOnlyPolicy() {
        SmartIntelligenceContract.Request request =
                SmartIntelligenceContract.Request.local("request-3", "Audit keamanan");

        assertEquals("id-ID", request.locale);
        assertEquals("", request.conversationId == null ? "" : request.conversationId);
        assertEquals(SmartIntelligenceContract.Route.UNSUPPORTED,
                new SmartIntelligenceContract.Result(
                        request.requestId, null, null, null, null, null, null, null,
                        null, null, null, null).route);
        assertFalse(request.policy.allowCloudRouting);
    }

    @Test
    public void resultCollectionsAreImmutableAndDefaultSafely() {
        List<String> evidence = new ArrayList<>();
        evidence.add("security keyword");
        SmartIntelligenceContract.Result result = new SmartIntelligenceContract.Result(
                "request-4", SmartIntelligenceContract.Intent.SECURITY,
                SmartIntelligenceContract.Confidence.MEDIUM, evidence, null,
                SmartIntelligenceContract.Route.LOCAL, "local capability available",
                "Analisis lokal", SmartIntelligenceContract.CapabilityLabel.LOCAL_RULE_BASED,
                null, null, SmartIntelligenceContract.Status.COMPLETED);

        evidence.clear();

        assertEquals(1, result.evidence.size());
        assertEquals(SmartIntelligenceContract.Status.COMPLETED, result.status);
        assertEquals(SmartIntelligenceContract.Intent.SECURITY, result.intent);
    }
}
