import { describe, expect, it } from 'vitest';
import { AIAdapter } from './ai-adapter.js';

describe('AIAdapter default provider models', () => {
  it('uses the current Gemini Flash-Lite model by default', async () => {
    let requestedUrl = '';
    let requestedBody: Record<string, unknown> = {};
    const request: typeof fetch = async (input, init) => {
      requestedUrl = String(input);
      requestedBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return new Response(JSON.stringify({
        candidates: [{ content: { parts: [{ text: 'Gemini OK' }] } }],
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    };
    const adapter = new AIAdapter({
      GEMINI_API_KEY: 'test-key',
      ENCEP_PROVIDER_ORDER: 'gemini',
    } as NodeJS.ProcessEnv, request);
    const events: Array<{ stream: string; data: unknown }> = [];

    await adapter.createSession('cea', 'tes', async (event) => {
      events.push({ stream: event.stream, data: event.data });
    });

    expect(requestedUrl).toContain('/models/gemini-3.5-flash-lite:generateContent');
    expect(events.some((event) => JSON.stringify(event.data).includes('Gemini OK'))).toBe(true);
    expect(requestedBody.contents).toBeDefined();
  });

  it('uses a supported OpenRouter model and extracts its chat completion', async () => {
    let requestedBody: Record<string, unknown> = {};
    const request: typeof fetch = async (_input, init) => {
      requestedBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return new Response(JSON.stringify({
        choices: [{ message: { content: 'OpenRouter OK' } }],
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    };
    const adapter = new AIAdapter({
      OPENROUTER_API_KEY: 'test-key',
      ENCEP_PROVIDER_ORDER: 'openrouter',
    } as NodeJS.ProcessEnv, request);
    const events: Array<{ stream: string; data: unknown }> = [];

    await adapter.createSession('cea', 'tes', async (event) => {
      events.push({ stream: event.stream, data: event.data });
    });

    expect(requestedBody.model).toBe('openai/gpt-oss-20b:free');
    expect(events.some((event) => JSON.stringify(event.data).includes('OpenRouter OK'))).toBe(true);
  });
});
