import { describe, expect, it } from 'vitest';
import {
  analyzeSmartIntelligenceRequest,
  createSmartIntelligenceRequest,
} from '@encep/shared';
import type { SmartIntelligenceRequest } from '@encep/shared';

function request(
  text: string,
  overrides: Partial<SmartIntelligenceRequest> = {},
) {
  return createSmartIntelligenceRequest({
    requestId: 'phase2-test',
    text,
    capabilities: ['local_rule_based'],
    connectivity: 'offline',
    ...overrides,
  });
}

describe('shared Smart Intelligence Core v2', () => {
  it('classifies a greeting as general without invoking a provider', () => {
    const result = analyzeSmartIntelligenceRequest(request('Halo ENCEP'));

    expect(result.intent).toBe('general');
    expect(result.route).toBe('local');
    expect(result.status).toBe('completed');
    expect(result.capabilityLabel).toBe('local_rule_based');
    expect(result.limitations.join(' ')).toContain('bukan model AI generatif');
  });

  it('returns clarification for empty or unsupported intent', () => {
    const empty = analyzeSmartIntelligenceRequest(request('   '));
    const unknown = analyzeSmartIntelligenceRequest(request('Tolong bantu saya'));

    expect(empty.status).toBe('needs_clarification');
    expect(unknown.status).toBe('needs_clarification');
    expect(unknown.intent).toBe('unknown');
    expect(unknown.response).toContain('lebih spesifik');
  });

  it('asks for clarification when multiple domains match', () => {
    const result = analyzeSmartIntelligenceRequest(
      request('Periksa keamanan dan performa database'),
    );

    expect(result.intent).toBe('unknown');
    expect(result.status).toBe('needs_clarification');
    expect(result.route).toBe('unsupported');
    expect(result.evidence.length).toBeGreaterThan(1);
  });

  it('recognizes short replies without guessing the task from context', () => {
    const context = [{
      content: 'Pengguna: Tolong jelaskan keamanan aplikasi ini',
      source: 'conversation' as const,
      trusted: true,
    }];
    const allowed = analyzeSmartIntelligenceRequest(
      request('oke', { context, policy: { allowContext: true, allowCloudRouting: false } }),
    );
    const denied = analyzeSmartIntelligenceRequest(
      request('oke', { context, policy: { allowContext: false, allowCloudRouting: false } }),
    );

    expect(allowed.intent).toBe('unknown');
    expect(allowed.status).toBe('needs_clarification');
    expect(allowed.evidence).toContain('context:available');
    expect(allowed.response).toContain('dalam konteks percakapan');
    expect(denied.intent).toBe('unknown');
    expect(denied.status).toBe('needs_clarification');
    expect(denied.clarification).toBeDefined();
  });

  it('uses trusted context for an explicit contextual follow-up', () => {
    const result = analyzeSmartIntelligenceRequest(request('Lanjutkan itu', {
      context: [{
        content: 'Pengguna: Tolong jelaskan keamanan aplikasi ini',
        source: 'conversation',
        trusted: true,
      }],
      policy: { allowContext: true, allowCloudRouting: false },
    }));

    expect(result.intent).toBe('security');
    expect(result.status).toBe('completed');
    expect(result.evidence).toContain('context:trusted_conversation');
  });

  it('gives likely-random letter input a distinct fallback', () => {
    const result = analyzeSmartIntelligenceRequest(request('bdjsjdn'));

    expect(result.status).toBe('unsupported');
    expect(result.evidence).toContain('input:likely_random_text');
    expect(result.response).toContain('tulis ulang');
  });

  it('does not treat an available cloud candidate as an invoked provider', () => {
    const result = analyzeSmartIntelligenceRequest(request('Periksa keamanan', {
      capabilities: ['cloud_model'],
      connectivity: 'online',
      policy: { allowContext: false, allowCloudRouting: true },
    }));

    expect(result.route).toBe('cloud_candidate');
    expect(result.capabilityLabel).toBe('fallback');
    expect(result.response).toContain('tidak dipanggil');
    expect(result.status).toBe('completed');
  });

  it('reports unsupported when no declared capability can handle the request', () => {
    const result = analyzeSmartIntelligenceRequest(request('Periksa keamanan', {
      capabilities: [],
      connectivity: 'offline',
      policy: { allowContext: false, allowCloudRouting: false },
    }));

    expect(result.route).toBe('unsupported');
    expect(result.status).toBe('unsupported');
  });
});
