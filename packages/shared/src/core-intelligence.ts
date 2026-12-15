import type {
  CoreDecision,
  CoreDomain,
  CoreDomainEvidence,
  CoreIntent,
} from './types/core-decision.js';

const DOMAIN_TERMS: Record<CoreDomain, string[]> = {
  security: ['keamanan', 'security', 'vulnerability', 'kerentanan', 'owasp'],
  performance: ['performa', 'performance', 'lambat', 'beban', 'load'],
  database: ['database', 'basis data', 'postgres', 'sql', 'query'],
  android: ['android', 'mobile', 'aplikasi hp', 'apk'],
  'ui-ux': ['ui', 'ux', 'tampilan', 'antarmuka', 'desain'],
  'testing-debugging': ['testing', 'test', 'pengujian', 'bug', 'error', 'debugging'],
};

const SPECIALISTS: Record<CoreDomain, string[]> = {
  security: ['security-engineer', 'code-review-engineer'],
  performance: ['load-tester', 'sre-engineer'],
  database: ['dba-engineer', 'backend-engineer'],
  android: ['app-developer', 'ux-designer'],
  'ui-ux': ['frontend-engineer', 'ux-designer'],
  'testing-debugging': ['automation-qa-tester', 'qa-tester'],
};

const LIMITATIONS = [
  'Keputusan ini dibuat dengan aturan deterministik lokal, bukan model AI generatif.',
  'Rekomendasi spesialis bukan penugasan dan tidak menjalankan tool atau mengubah file.',
];

function hasTerm(text: string, term: string): boolean {
  const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}($|[^\\p{L}\\p{N}])`, 'iu').test(text);
}

function findDomains(text: string): CoreDomainEvidence[] {
  return (Object.entries(DOMAIN_TERMS) as Array<[CoreDomain, string[]]>)
    .map(([id, terms]) => ({ id, evidence: terms.filter((term) => hasTerm(text, term)) }))
    .filter((item) => item.evidence.length > 0);
}

function detectIntent(text: string, domains: CoreDomainEvidence[]): CoreIntent {
  if (!text) return 'clarification';
  const simulationPrefix = /^(mock|simulasikan):/iu.test(text);
  const planPrefix = /^(rencanakan|buat rencana):/iu.test(text);
  const commandPayload = text.slice(text.indexOf(':') + 1).trim();
  if ((simulationPrefix || planPrefix) && !commandPayload) return 'clarification';
  if (simulationPrefix) return 'simulate';
  if (planPrefix) return 'plan';
  if (/^(jelaskan|apa itu|mengapa|kenapa|bagaimana cara)/iu.test(text)) return 'explain';
  if (domains.length > 1) return 'clarification';
  if (domains.length === 1) return 'plan';
  if (/^(halo|hai|hello|selamat pagi|selamat siang|selamat sore|selamat malam)[!. ]*$/iu.test(text)) return 'conversation';
  return 'unsupported';
}

export function analyzeCoreInput(input: string | null | undefined): CoreDecision {
  const normalizedText = (input ?? '').trim().replace(/\s+/gu, ' ');
  const domains = findDomains(normalizedText);
  const intent = detectIntent(normalizedText, domains);
  const commandPayload = normalizedText.includes(':') ? normalizedText.slice(normalizedText.indexOf(':') + 1).trim() : '';
  const explicitPlan = /^(rencanakan|buat rencana):/iu.test(normalizedText) && commandPayload.length > 0;
  const explicitSimulation = /^(mock|simulasikan):/iu.test(normalizedText) && commandPayload.length > 0;
  const suggestedSpecialists = [...new Set(domains.flatMap(({ id }) => SPECIALISTS[id]))];
  if (domains.length > 0 && !suggestedSpecialists.includes('qa-tester')) suggestedSpecialists.push('qa-tester');

  const decision: CoreDecision = {
    version: 1,
    input: { normalizedText },
    intent,
    domains,
    confidence: domains.length > 1 ? 'medium' : domains.length === 1 ? 'high' : normalizedText ? 'low' : 'low',
    priority: domains.some(({ id }) => id === 'security' || id === 'testing-debugging')
      ? 'high'
      : domains.length > 0 ? 'normal' : 'undetermined',
    nextAction: explicitSimulation
      ? 'run_mock_simulation'
      : explicitPlan || intent === 'plan' ? 'present_plan'
        : intent === 'clarification' ? 'ask_clarification'
          : intent === 'unsupported' ? 'fallback' : 'respond',
    suggestedSpecialists,
    explanation: domains.map(({ id, evidence }) => `Domain ${id} cocok dengan sinyal: ${evidence.join(', ')}.`),
    limitations: [...LIMITATIONS],
  };

  if (intent === 'clarification') {
    decision.clarificationQuestion = domains.length > 1
      ? 'Bagian mana yang ingin diprioritaskan terlebih dahulu?'
      : 'Apa tujuan atau hasil yang ingin kamu capai?';
  }
  if (explicitSimulation) decision.limitations.push('Simulasi hanya berjalan atas perintah eksplisit dan bukan eksekusi nyata.');
  return decision;
}
