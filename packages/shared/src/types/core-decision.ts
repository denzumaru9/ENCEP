export type CoreIntent =
  | 'conversation'
  | 'explain'
  | 'plan'
  | 'simulate'
  | 'clarification'
  | 'unsupported';

export type CoreDomain =
  | 'security'
  | 'performance'
  | 'database'
  | 'android'
  | 'ui-ux'
  | 'testing-debugging';

export type CoreConfidence = 'low' | 'medium' | 'high';
export type CorePriority = 'low' | 'normal' | 'high' | 'undetermined';
export type CoreNextAction =
  | 'respond'
  | 'ask_clarification'
  | 'present_plan'
  | 'run_mock_simulation'
  | 'fallback';

export interface CoreDomainEvidence {
  id: CoreDomain;
  evidence: string[];
}

export interface CoreDecision {
  version: 1;
  input: {
    normalizedText: string;
    locale?: string;
  };
  intent: CoreIntent;
  domains: CoreDomainEvidence[];
  confidence: CoreConfidence;
  priority: CorePriority;
  nextAction: CoreNextAction;
  clarificationQuestion?: string;
  suggestedSpecialists: string[];
  explanation: string[];
  limitations: string[];
}
