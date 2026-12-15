/**
 * Cross-platform Smart Intelligence contract.
 *
 * This provider-neutral contract is shared by the web client and orchestrator.
 * It intentionally describes local decisions only: it never invokes a model,
 * sends network requests, runs tools, or turns specialist recommendations
 * into execution.
 */

export const SMART_INTELLIGENCE_INTENTS = [
  'general',
  'security',
  'performance',
  'database',
  'android',
  'ui_ux',
  'testing_debugging',
  'planning',
  'unknown',
] as const;

export type SmartIntelligenceIntent = (typeof SMART_INTELLIGENCE_INTENTS)[number];
export type SmartIntelligenceConnectivity = 'online' | 'offline' | 'unknown';
export type SmartIntelligenceCapability = 'local_rule_based' | 'cloud_model';
export type SmartIntelligenceContextSource = 'user' | 'conversation' | 'retrieved_document';
export type SmartIntelligenceConfidence = 'low' | 'medium' | 'high';
export type SmartIntelligenceRoute = 'local' | 'cloud_candidate' | 'unsupported';
export type SmartIntelligenceCapabilityLabel =
  | 'local_rule_based'
  | 'cloud_model'
  | 'cached'
  | 'fallback';
export type SmartIntelligenceStatus =
  | 'completed'
  | 'needs_clarification'
  | 'unsupported'
  | 'failed';

export interface SmartIntelligenceContextItem {
  readonly content: string;
  readonly source: SmartIntelligenceContextSource;
  readonly trusted: boolean;
}

export interface SmartIntelligencePolicy {
  readonly allowContext: boolean;
  readonly allowCloudRouting: boolean;
}

export interface SmartIntelligenceRequest {
  readonly requestId: string;
  readonly conversationId?: string;
  readonly text: string;
  readonly locale: string;
  readonly context: ReadonlyArray<SmartIntelligenceContextItem>;
  readonly capabilities: ReadonlyArray<SmartIntelligenceCapability>;
  readonly connectivity: SmartIntelligenceConnectivity;
  readonly policy: SmartIntelligencePolicy;
}

export interface SmartIntelligenceResult {
  readonly requestId: string;
  readonly intent: SmartIntelligenceIntent;
  readonly confidence: SmartIntelligenceConfidence;
  readonly evidence: ReadonlyArray<string>;
  readonly clarification?: string;
  readonly route: SmartIntelligenceRoute;
  readonly routeReason: string;
  readonly response: string;
  readonly capabilityLabel: SmartIntelligenceCapabilityLabel;
  readonly limitations: ReadonlyArray<string>;
  readonly specialistRecommendations: ReadonlyArray<string>;
  readonly status: SmartIntelligenceStatus;
}

/** Build a safe, immutable request using the same defaults as the Android contract. */
export function createSmartIntelligenceRequest(
  input: Partial<SmartIntelligenceRequest> & Pick<SmartIntelligenceRequest, 'requestId' | 'text'>,
): SmartIntelligenceRequest {
  if (!input.requestId.trim()) {
    throw new Error('requestId must not be blank');
  }

  return Object.freeze({
    requestId: input.requestId,
    ...(input.conversationId ? { conversationId: input.conversationId } : {}),
    text: input.text ?? '',
    locale: input.locale?.trim() || 'id-ID',
    context: Object.freeze([...(input.context ?? [])].map((item) => Object.freeze({ ...item }))),
    capabilities: Object.freeze([...(input.capabilities ?? [])]),
    connectivity: input.connectivity ?? 'unknown',
    policy: Object.freeze({
      allowContext: input.policy?.allowContext ?? true,
      allowCloudRouting: input.policy?.allowCloudRouting ?? false,
    }),
  });
}

/**
 * Deliberately conservative intent classifier matching the Android v2
 * categories. Multiple domains return unknown so the caller can clarify.
 */
export function classifySmartIntelligenceIntent(text: string): {
  readonly intent: SmartIntelligenceIntent;
  readonly evidence: ReadonlyArray<string>;
  readonly clarification?: string;
} {
  const normalized = text.trim().toLocaleLowerCase('id-ID');
  if (!normalized) {
    return { intent: 'unknown', evidence: [], clarification: 'Pesan masih kosong. Tulis instruksi atau pertanyaan.' };
  }

  const groups: ReadonlyArray<{
    intent: SmartIntelligenceIntent;
    terms: ReadonlyArray<string>;
  }> = [
    { intent: 'security', terms: ['keamanan', 'security', 'vulnerability', 'kerentanan', 'owasp'] },
    { intent: 'performance', terms: ['performa', 'performance', 'lambat', 'beban', 'load'] },
    { intent: 'database', terms: ['database', 'basis data', 'sql', 'postgres', 'query'] },
    { intent: 'android', terms: ['android', 'mobile', 'aplikasi hp', 'apk'] },
    { intent: 'ui_ux', terms: ['ui', 'ux', 'tampilan', 'antarmuka', 'desain'] },
    { intent: 'testing_debugging', terms: ['test', 'testing', 'pengujian', 'bug', 'error'] },
  ];

  const matches = groups.flatMap(({ intent, terms }) => {
    const found = terms.filter((term) => normalized.includes(term));
    return found.length ? [{ intent, evidence: found.map((term) => `keyword:${term}`) }] : [];
  });

  if (matches.length > 1) {
    return {
      intent: 'unknown',
      evidence: matches.flatMap((match) => match.evidence),
      clarification: `Saya menangkap beberapa area sekaligus (${matches.map((match) => match.intent).join(', ')}). Mana yang ingin diprioritaskan?`,
    };
  }

  if (matches.length === 1) {
    return { intent: matches[0].intent, evidence: matches[0].evidence };
  }

  if (normalized.startsWith('rencanakan:') || normalized.startsWith('buat rencana:')) {
    return { intent: 'planning', evidence: ['prefix:explicit_planning'] };
  }

  return { intent: 'unknown', evidence: [], clarification: 'Bisa jelaskan tujuan atau hasil yang diharapkan?' };
}
