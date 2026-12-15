package com.encep.app;

import java.util.ArrayList;
import java.util.Collections;
import java.util.EnumSet;
import java.util.List;
import java.util.Set;

/**
 * Provider-neutral, immutable data contract for Smart Intelligence Core v2.
 *
 * This contract describes routing decisions only. It does not invoke a cloud
 * provider, execute specialists, or grant permission to use external tools.
 */
public final class SmartIntelligenceContract {
    private SmartIntelligenceContract() {}

    public enum Connectivity { ONLINE, OFFLINE, UNKNOWN }
    public enum Capability { LOCAL_RULE_BASED, CLOUD_MODEL }
    public enum ContextSource { USER, CONVERSATION, RETRIEVED_DOCUMENT }
    public enum Intent {
        GENERAL, SECURITY, PERFORMANCE, DATABASE, ANDROID, UI_UX,
        TESTING_DEBUGGING, PLANNING, UNKNOWN
    }
    public enum Confidence { LOW, MEDIUM, HIGH }
    public enum Route { LOCAL, CLOUD_CANDIDATE, UNSUPPORTED }
    public enum CapabilityLabel { LOCAL_RULE_BASED, CLOUD_MODEL, CACHED, FALLBACK }
    public enum Status { COMPLETED, NEEDS_CLARIFICATION, UNSUPPORTED, FAILED }

    public static final class ContextItem {
        public final String content;
        public final ContextSource source;
        public final boolean trusted;

        public ContextItem(String content, ContextSource source, boolean trusted) {
            this.content = content == null ? "" : content;
            this.source = source == null ? ContextSource.RETRIEVED_DOCUMENT : source;
            this.trusted = trusted;
        }
    }

    public static final class Policy {
        public final boolean allowContext;
        public final boolean allowCloudRouting;

        public Policy(boolean allowContext, boolean allowCloudRouting) {
            this.allowContext = allowContext;
            this.allowCloudRouting = allowCloudRouting;
        }

        public static Policy localOnly() {
            return new Policy(true, false);
        }
    }

    public static final class Request {
        public final String requestId;
        public final String conversationId;
        public final String text;
        public final String locale;
        public final List<ContextItem> context;
        public final Set<Capability> capabilities;
        public final Connectivity connectivity;
        public final Policy policy;

        public Request(String requestId, String conversationId, String text, String locale,
                       List<ContextItem> context, Set<Capability> capabilities,
                       Connectivity connectivity, Policy policy) {
            if (requestId == null || requestId.trim().isEmpty()) {
                throw new IllegalArgumentException("requestId must not be blank");
            }
            this.requestId = requestId;
            this.conversationId = conversationId;
            this.text = text == null ? "" : text;
            this.locale = locale == null || locale.trim().isEmpty() ? "id-ID" : locale;
            this.context = context == null
                    ? Collections.<ContextItem>emptyList()
                    : Collections.unmodifiableList(new ArrayList<>(context));
            EnumSet<Capability> capabilityCopy = capabilities == null || capabilities.isEmpty()
                    ? EnumSet.noneOf(Capability.class) : EnumSet.copyOf(capabilities);
            this.capabilities = Collections.unmodifiableSet(capabilityCopy);
            this.connectivity = connectivity == null ? Connectivity.UNKNOWN : connectivity;
            this.policy = policy == null ? Policy.localOnly() : policy;
        }

        public static Request local(String requestId, String text) {
            return new Request(requestId, null, text, "id-ID", null,
                    EnumSet.of(Capability.LOCAL_RULE_BASED),
                    Connectivity.UNKNOWN, Policy.localOnly());
        }
    }

    public static final class Result {
        public final String requestId;
        public final Intent intent;
        public final Confidence confidence;
        public final List<String> evidence;
        public final String clarification;
        public final Route route;
        public final String routeReason;
        public final String response;
        public final CapabilityLabel capabilityLabel;
        public final List<String> limitations;
        public final List<String> specialistRecommendations;
        public final Status status;

        public Result(String requestId, Intent intent, Confidence confidence,
                      List<String> evidence, String clarification, Route route,
                      String routeReason, String response, CapabilityLabel capabilityLabel,
                      List<String> limitations, List<String> specialistRecommendations,
                      Status status) {
            this.requestId = requestId;
            this.intent = intent == null ? Intent.UNKNOWN : intent;
            this.confidence = confidence == null ? Confidence.LOW : confidence;
            this.evidence = immutableCopy(evidence);
            this.clarification = clarification;
            this.route = route == null ? Route.UNSUPPORTED : route;
            this.routeReason = routeReason == null ? "" : routeReason;
            this.response = response == null ? "" : response;
            this.capabilityLabel = capabilityLabel == null ? CapabilityLabel.FALLBACK : capabilityLabel;
            this.limitations = immutableCopy(limitations);
            this.specialistRecommendations = immutableCopy(specialistRecommendations);
            this.status = status == null ? Status.FAILED : status;
        }

        private static List<String> immutableCopy(List<String> values) {
            return values == null ? Collections.<String>emptyList()
                    : Collections.unmodifiableList(new ArrayList<>(values));
        }
    }
}
