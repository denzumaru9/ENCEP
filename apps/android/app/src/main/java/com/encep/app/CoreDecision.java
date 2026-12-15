package com.encep.app;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/** Immutable, versioned semantic result produced by the local intelligence core. */
public final class CoreDecision {
    public enum Intent { CONVERSATION, EXPLAIN, PLAN, SIMULATE, CLARIFICATION, UNSUPPORTED }
    public enum Confidence { LOW, MEDIUM, HIGH }
    public enum Priority { LOW, NORMAL, HIGH, UNDETERMINED }
    public enum NextAction { RESPOND, ASK_CLARIFICATION, PRESENT_PLAN, RUN_MOCK_SIMULATION, FALLBACK }

    public static final class Input {
        public final String normalizedText;
        public final String locale;

        public Input(String normalizedText, String locale) {
            this.normalizedText = normalizedText;
            this.locale = locale;
        }
    }

    public static final class DomainEvidence {
        public final String id;
        public final List<String> evidence;

        public DomainEvidence(String id, List<String> evidence) {
            this.id = id;
            this.evidence = Collections.unmodifiableList(new ArrayList<>(evidence));
        }
    }

    public final int version;
    public final Input input;
    public final Intent intent;
    public final List<DomainEvidence> domains;
    public final Confidence confidence;
    public final Priority priority;
    public final NextAction nextAction;
    public final String clarificationQuestion;
    public final List<String> suggestedSpecialists;
    public final List<String> explanation;
    public final List<String> limitations;

    public CoreDecision(String normalizedText, Intent intent, List<DomainEvidence> domains,
            Confidence confidence, Priority priority, NextAction nextAction,
            String clarificationQuestion, List<String> suggestedSpecialists,
            List<String> explanation, List<String> limitations) {
        this.version = 1;
        this.input = new Input(normalizedText, null);
        this.intent = intent;
        this.domains = Collections.unmodifiableList(new ArrayList<>(domains));
        this.confidence = confidence;
        this.priority = priority;
        this.nextAction = nextAction;
        this.clarificationQuestion = clarificationQuestion;
        this.suggestedSpecialists = Collections.unmodifiableList(new ArrayList<>(suggestedSpecialists));
        this.explanation = Collections.unmodifiableList(new ArrayList<>(explanation));
        this.limitations = Collections.unmodifiableList(new ArrayList<>(limitations));
    }
}
