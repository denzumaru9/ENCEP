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
  const shortReply = /^(ya|iya|tidak|nggak|enggak|oke|ok|baik|bisa|boleh|siap|setuju|belum|mau|tidak bisa)[.!?, ]*$/i.test(normalized);
  const trustedContext = request.policy.allowContext
    ? request.context.filter((item) =>
        item.trusted &&
        (item.source === 'conversation' || item.source === 'user') &&
        item.content.trim(),
      )
    : [];
  const hasTrustedContext = trustedContext.length > 0;

  if (shortReply) {
    const clarification = hasTrustedContext
      ? undefined
      : 'Apa yang sedang kamu setujui atau maksud dengan jawaban ini?';
    return Object.freeze({
      requestId: request.requestId,
      intent: 'unknown',
      confidence: 'medium',
      evidence: Object.freeze([
        'input:valid_short_reply',
        hasTrustedContext ? 'context:available' : 'context:absent',
      ]),
      ...(clarification ? { clarification } : {}),
      route: 'unsupported',
      routeReason: 'A short conversational reply is valid but does not identify a standalone task.',
      response: hasTrustedContext
        ? 'Baik, saya menangkap jawaban "' + request.text.trim() + '" dalam konteks percakapan sebelumnya. Silakan lanjutkan atau jelaskan langkah yang kamu maksud.'
        : 'Saya mengenali "' + request.text.trim() + '" sebagai jawaban singkat yang valid. Apa yang kamu maksud atau ingin saya lakukan?',
      capabilityLabel: 'fallback',
      limitations: Object.freeze(['Jawaban singkat dipertahankan sebagai input valid; konteks digunakan bila tersedia.']),
      specialistRecommendations: Object.freeze([]),
      status: 'needs_clarification',
    });
  }

  const randomText = /^\p{L}+$/u.test(normalized) &&
    !/^(hmm+|hm+|huh+|sst+|psst+|wkwk+|hehe+|haha+)$/.test(normalized) &&
    (() => {
      let vowels = 0;
      let currentConsonants = 0;
      let longestConsonants = 0;
      for (const character of normalized) {
        if ('aiueo'.includes(character)) {
          vowels += 1;
          currentConsonants = 0;
        } else {
          currentConsonants += 1;
          longestConsonants = Math.max(longestConsonants, currentConsonants);
        }
      }
      const vowelRatio = vowels / normalized.length;
      return (vowels === 0 && normalized.length >= 4) ||
        longestConsonants >= 5 ||
        (normalized.length >= 6 && vowelRatio < 0.22);
    })();

  if (randomText) {
    return Object.freeze({
      requestId: request.requestId,
      intent: 'unknown',
      confidence: 'low',
      evidence: Object.freeze(['input:likely_random_text']),
      route: 'unsupported',
      routeReason: 'The input does not contain enough linguistic evidence for a reliable interpretation.',
      response: 'Maaf, pesan itu belum dapat saya pahami. Coba tulis ulang dengan kata atau kalimat yang lebih jelas.',
      capabilityLabel: 'fallback',
      limitations: Object.freeze(['Deteksi memakai pola bahasa sederhana, bukan batas jumlah karakter.']),
      specialistRecommendations: Object.freeze([]),
      status: 'unsupported',
    });
  }

  const contextualFollowUp = /(\bitu\b|\btersebut\b|lanjutkan|\blanjut\b|yang tadi|hal tadi|masalah tadi|perbaiki itu|jelaskan lagi)/i.test(normalized);
  let analysisText = request.text;
  if (contextualFollowUp && hasTrustedContext) {
    let remaining = 1000;
    const contextText = trustedContext.map((item) => {
      const value = item.content.trim().slice(0, remaining);
      remaining -= value.length;
      return value;
    }).filter(Boolean).join(' ');
    if (contextText) analysisText = contextText + ' ' + request.text;
  }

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

  if (clarification) {
    route = 'unsupported';
    routeReason = 'Clarification is required before selecting a processing route.';
    capabilityLabel = 'fallback';
  } else if (localAvailable) {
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

  if (classified.intent === 'unknown' &&
      /\b(tolong|bantu|perbaiki|cek|lanjutkan|buatkan|kerjakan)\b/i.test(normalized) &&
      normalized.split(/\s+/).length <= 4) {
    return Object.freeze({
      requestId: request.requestId,
      intent: 'unknown',
      confidence: 'low',
      evidence: Object.freeze([
        ...classified.evidence,
        ...(analysisText !== request.text ? ['context:trusted_conversation'] : []),
      ]),
      clarification: 'Bisa jelaskan tujuan, objek, atau hasil yang diharapkan?',
      route: 'unsupported',
      routeReason: 'The request is too underspecified for a reliable local classification.',
      response: 'Bisa jelaskan sedikit lebih spesifik apa yang ingin dilakukan dan pada bagian apa?',
      capabilityLabel: 'fallback',
      limitations: Object.freeze(['ENCEP tidak menebak domain dari instruksi yang terlalu umum.']),
      specialistRecommendations: Object.freeze([]),
      status: 'needs_clarification',
    });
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
    evidence: Object.freeze([
      ...classified.evidence,
      ...(analysisText !== request.text ? ['context:trusted_conversation'] : []),
    ]),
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
