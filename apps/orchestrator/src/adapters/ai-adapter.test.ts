import { describe, expect, it, vi } from 'vitest';
import { AIAdapter } from './ai-adapter.js';

describe('AIAdapter', () => {\n  it('uses Inferway as the default OpenAI-compatible AI provider', async () => {
    const request = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({
      choices: [{ message: { content: 'Worker terhubung ke Inferway.' } }],
    }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    const adapter = new AIAdapter({
      INFERWAY_API_KEY: 'inferway-test-key',
      INFERWAY_MODEL: 'inferway/test-model',
    }, request);
    const assistantTexts: string[] = [];

    const session = await adapter.createSession('cea', 'Tes koneksi Inferway', async (event) => {
      if (event.stream === 'assistant' && 'text' in event.data) assistantTexts.push(String(event.data.text));
    });

    expect(request).toHaveBeenCalledOnce();
    const [url, init] = request.mock.calls[0]!;
    expect(String(url)).toBe('https://api.inferway.ai/v1/chat/completions');
    expect(init?.headers).toMatchObject({ Authorization: 'Bearer inferway-test-key' });
    expect(JSON.parse(String(init?.body)).model).toBe('inferway/test-model');
    expect(assistantTexts).toContain('Worker terhubung ke Inferway.');
    await session.close();
  });


  it('sends a real Gemini request and emits the generated answer', async () => {
    const request = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({
      candidates: [{ content: { parts: [{ text: 'Halo, saya ENCEP.' }] } }],
    }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    const adapter = new AIAdapter({
      GEMINI_API_KEY: 'test-key',
      GEMINI_MODEL: 'gemini-test-model',
      ENCEP_PROVIDER_ORDER: 'gemini',
    }, request);
    const events: Array<{ stream: string; data: unknown }> = [];

    const session = await adapter.createSession('cea', 'Halo ENCEP', async (event) => {
      events.push({ stream: event.stream, data: event.data });
    });

    expect(request).toHaveBeenCalledOnce();
    const [url, init] = request.mock.calls[0]!;
    expect(String(url)).toContain('models/gemini-test-model:generateContent');
    expect(init?.headers).toMatchObject({ 'x-goog-api-key': 'test-key' });
    expect(JSON.parse(String(init?.body)).contents[0].parts[0].text).toBe('Halo ENCEP');
    expect(events.some((event) => event.stream === 'assistant' && (event.data as { text?: string }).text === 'Halo, saya ENCEP.')).toBe(true);
    await session.close();
  });

  it('fails over to the next configured provider when Gemini is unavailable', async () => {
    const request = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: { message: 'temporarily unavailable' } }), { status: 503 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        choices: [{ message: { content: 'Jawaban dari Groq.' } }],
      }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    const adapter = new AIAdapter({
      GEMINI_API_KEY: 'gemini-test-key',
      GEMINI_MODEL: 'gemini-test-model',
      GROQ_API_KEY: 'groq-test-key',
      GROQ_MODEL: 'groq-test-model',
      ENCEP_PROVIDER_ORDER: 'gemini,groq',
    }, request);
    const assistantTexts: string[] = [];

    const session = await adapter.createSession('cea', 'Uji failover', async (event) => {
      if (event.stream === 'assistant' && 'text' in event.data) assistantTexts.push(String(event.data.text));
    });

    expect(request).toHaveBeenCalledTimes(2);
    expect(String(request.mock.calls[1][0])).toContain('api.groq.com');
    expect(assistantTexts).toContain('Jawaban dari Groq.');
    await session.close();
  });

  it('does not fabricate a mock answer when no provider is configured', async () => {
    const adapter = new AIAdapter({}, vi.fn<typeof fetch>());
    const assistantTexts: string[] = [];
    const session = await adapter.createSession('cea', 'Apakah kamu AI?', async (event) => {
      if (event.stream === 'assistant' && 'text' in event.data) assistantTexts.push(String(event.data.text));
    });

    expect(assistantTexts[0]).toContain('Tidak ada provider AI yang dikonfigurasi');
    expect(assistantTexts[0]).not.toContain('[SIMULASI MOCK]');
    await session.close();
  });

  it('keeps conversation context for follow-up messages', async () => {
    const request = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({
      candidates: [{ content: { parts: [{ text: 'Saya ingat konteks sebelumnya.' }] } }],
    }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    const adapter = new AIAdapter({
      GEMINI_API_KEY: 'test-key',
      GEMINI_MODEL: 'gemini-test-model',
      ENCEP_PROVIDER_ORDER: 'gemini',
    }, request);
    const session = await adapter.createSession('cea', 'Nama proyek saya ENCEP', async () => undefined);
    await session.send('Apa nama proyek saya?');

    const secondBody = JSON.parse(String(request.mock.calls[1]![1]?.body));
    expect(secondBody.contents).toEqual([
      { role: 'user', parts: [{ text: 'Nama proyek saya ENCEP' }] },
      { role: 'model', parts: [{ text: 'Saya ingat konteks sebelumnya.' }] },
      { role: 'user', parts: [{ text: 'Apa nama proyek saya?' }] },
    ]);
    await session.close();
  });
});
