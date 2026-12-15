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

  if (/^(halo|hai|hello|hi|selamat pagi|selamat siang|selamat sore|selamat malam)([!. ,]|$)/i.test(normalized)) {
    return { intent: 'general', evidence: ['pattern:greeting'] };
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


/**
 * Analyze a request using deterministic local rules only.
 *
 * This is the shared Phase 2 entry point. It deliberately has no provider,
 * network, tool, or execution side effects. A cloud_candidate route is metadata
 * for a later phase; it never sends the request anywhere.
 */
export function analyzeSmartIntelligenceRequest(
  request: SmartIntelligenceRequest,
): SmartIntelligenceResult {
  const limitations = [
    'Analisis menggunakan aturan lokal deterministik, bukan model AI generatif.',
    'Rekomendasi spesialis tidak menjalankan agen, tool, atau perubahan file.',
    'Tidak ada permintaan yang dikirim ke layanan cloud dari fungsi ini.',
  ];

  const normalized = request.text.trim().toLocaleLowerCase('id-ID');
  const shortReply = /^(ya|iya|oke|ok|baik|bisa|tidak|nggak|enggak|lanjut|setuju)[.! ]*$/i.test(normalized);
  const contextWindow = request.policy.allowContext
    ? request.context
        .filter((item) => item.trusted && item.source === 'conversation' && item.content.trim())
        .slice(-6)
    : [];
  let remainingContextCharacters = 2000;
  const eligibleContext = contextWindow.map((item) => {
    const content = item.content.trim().slice(0, remainingContextCharacters);
    remainingContextCharacters -= content.length;
    return content;
  }).filter(Boolean);
  const previousUserMessage = [...eligibleContext]
    .reverse()
    .find((item) => /^(pengguna|user)\s*:/i.test(item));
  const analysisText = shortReply && previousUserMessage
    ? `${previousUserMessage} ${request.text}`
    : request.text;

  const classified = classifySmartIntelligenceIntent(analysisText);
  const clarification = classified.clarification;
  const localAvailable = request.capabilities.includes('local_rule_based');
  const cloudCandidateAvailable =
    request.policy.allowCloudRouting &&
    request.connectivity === 'online' &&
    request.capabilities.includes('cloud_model');

  let route: SmartIntelligenceRoute;
  let routeReason: string;
  let capabilityLabel: SmartIntelligenceCapabilityLabel;

  if (localAvailable) {
    route = 'local';
    routeReason = 'Kapabilitas lokal tersedia; permintaan diproses tanpa jaringan.';
    capabilityLabel = 'local_rule_based';
  } else if (cloudCandidateAvailable) {
    route = 'cloud_candidate';
    routeReason = 'Kapabilitas cloud diizinkan dan koneksi tersedia, tetapi tidak dipanggil pada Fase 2.';
    capabilityLabel = 'fallback';
  } else {
    route = 'unsupported';
    routeReason = 'Tidak ada kapabilitas lokal yang dinyatakan tersedia; cloud tidak diizinkan atau belum dapat digunakan.';
    capabilityLabel = 'fallback';
  }

  const status: SmartIntelligenceStatus = clarification
    ? 'needs_clarification'
    : route === 'unsupported'
      ? 'unsupported'
      : 'completed';

  const response = clarification
    ?? (route === 'unsupported'
      ? 'Kapabilitas yang diperlukan belum tersedia pada mode ini. Permintaan tidak dijalankan.'
      : route === 'cloud_candidate'
        ? `Permintaan terdeteksi pada area ${classified.intent}. Jalur cloud hanya ditandai sebagai kandidat dan tidak dipanggil pada Fase 2.`
        : classified.intent === 'general'
          ? 'Saya memahami pesanmu sebagai percakapan umum. Jelaskan hasil yang ingin dicapai agar saya bisa membantu lebih tepat.'
          : `Permintaan terdeteksi pada area ${classified.intent}. Analisis lokal selesai; belum ada agen atau tool yang dijalankan.`);

  return Object.freeze({
    requestId: request.requestId,
    intent: classified.intent,
    confidence: clarification ? 'low' : classified.intent === 'general' ? 'medium' : 'high',
    evidence: Object.freeze([...classified.evidence]),
    ...(clarification ? { clarification } : {}),
    route,
    routeReason,
    response,
    capabilityLabel,
    limitations: Object.freeze(limitations),
    specialistRecommendations: Object.freeze([]),
    status,
  });
}
