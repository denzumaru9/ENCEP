import { randomUUID } from 'node:crypto';
import type { AgentEvent } from '@encep/shared';
import { AGENT_CONFIGS, generateEventId, generateRunId } from '@encep/shared';
import type { GatewayAdapter, SessionHandle, AgentEventCallback, SessionOptions, SessionInfo } from './adapter.js';

type Provider = 'gemini' | 'grok' | 'groq' | 'openrouter' | 'cloudflare';

const DEFAULT_ORDER: Provider[] = ['gemini', 'grok', 'groq', 'openrouter', 'cloudflare'];
const DEFAULT_MODELS: Partial<Record<Provider, string>> = {
  gemini: 'gemini-3.5-flash-lite',
  grok: 'x-ai/grok-4.3',
  groq: 'openai/gpt-oss-20b',
  openrouter: 'openai/gpt-oss-20b:free',
};
const KEY_NAMES: Record<Provider, string> = {
  gemini: 'GEMINI_API_KEY',
  grok: 'OPENROUTER_API_KEY',
  groq: 'GROQ_API_KEY',
  openrouter: 'OPENROUTER_API_KEY',
  cloudflare: 'CLOUDFLARE_API_TOKEN',
};

interface ChatTurn {
  role: 'user' | 'assistant';
  content: string;
}

interface ProviderResult {
  text: string;
  provider: Provider;
  model: string;
}

function configuredProviders(env: NodeJS.ProcessEnv): Provider[] {
  const requested = (env.ENCEP_PROVIDER_ORDER ?? DEFAULT_ORDER.join(','))
    .split(',')
    .map((value) => value.trim().toLowerCase())
    .filter((value): value is Provider => DEFAULT_ORDER.includes(value as Provider));
  const unique = [...new Set(requested)];
  return unique.filter((provider) => {
    if (!env[KEY_NAMES[provider]]?.trim()) return false;
    if (provider === 'cloudflare') {
      return Boolean(env.CLOUDFLARE_ACCOUNT_ID?.trim() && (env.CLOUDFLARE_MODEL?.trim() || env.ENCEP_CLOUDFLARE_MODEL?.trim()));
    }
    return true;
  });
}

function modelFor(provider: Provider, env: NodeJS.ProcessEnv): string {
  return env[`ENCEP_${provider.toUpperCase()}_MODEL`]?.trim()
    || env[`${provider.toUpperCase()}_MODEL`]?.trim()
    || DEFAULT_MODELS[provider]
    || '';
}

function extractOpenAIText(payload: unknown): string {
  if (!payload || typeof payload !== 'object') return '';
  const choices = (payload as { choices?: Array<{ message?: { content?: unknown } }> }).choices;
  const payloadRecord = payload as { output_text?: unknown };
  if (typeof payloadRecord.output_text === 'string' && payloadRecord.output_text.trim()) return payloadRecord.output_text.trim();
  const content = choices?.[0]?.message?.content;
  if (typeof content === 'string') return content.trim();
  if (Array.isArray(content)) {
    return content.map((part) => part && typeof part === 'object' && 'text' in part && typeof part.text === 'string' ? part.text : '').join('').trim();
  }
  return '';
}

export class AIAdapter implements GatewayAdapter {
  private readonly sessions = new Map<string, SessionInfo>();
  private readonly handles = new Map<string, SessionHandle>();

  constructor(
    private readonly env: NodeJS.ProcessEnv = process.env,
    private readonly request: typeof fetch = fetch,
  ) {}

  async createSession(
    configId: string,
    initialPrompt: string,
    onEvent: AgentEventCallback,
    options?: SessionOptions,
  ): Promise<SessionHandle> {
    const sessionId = options?.resumeSessionId ?? `ai-${randomUUID()}`;
    const now = Date.now();
    const history: ChatTurn[] = [];
    let closed = false;
    let queue: Promise<void> = Promise.resolve();

    this.sessions.set(sessionId, {
      sessionId,
      summary: 'AI provider session',
      createdAt: now,
      lastModified: now,
    });

    const emit = async (agentId: string, stream: AgentEvent['stream'], data: AgentEvent['data'], runId: string, seq: number) => {
      await onEvent({
        id: generateEventId(),
        agentId,
        runId,
        seq,
        stream,
        timestamp: Date.now(),
        data,
        sessionKey: sessionId,
      });
    };

    const handle: SessionHandle = {
      sessionId,
      configId,
      send: async (message: string, targetAgent?: string) => {
        if (closed) throw new Error('AI session is closed');
        const run = async () => {
          if (closed) throw new Error('AI session is closed');
          const prompt = message.trim();
          if (!prompt) return;
          const runId = generateRunId();
          let seq = 0;
          const agentId = targetAgent && targetAgent !== 'cea' ? targetAgent : configId;
          await emit(agentId, 'lifecycle', { phase: 'thinking' }, runId, ++seq);
          const systemPrompt = this.buildSystemPrompt(options?.systemPrompt, targetAgent);
          const turns = [...history, { role: 'user' as const, content: prompt }].slice(-20);
          try {
            const result = await this.generate(systemPrompt, turns);
            history.push({ role: 'user', content: prompt }, { role: 'assistant', content: result.text });
            if (history.length > 40) history.splice(0, history.length - 40);
            const current = this.sessions.get(sessionId);
            this.sessions.set(sessionId, {
              sessionId,
              summary: `${result.provider}/${result.model}`,
              createdAt: current?.createdAt ?? now,
              lastModified: Date.now(),
            });
            await emit(agentId, 'assistant', { text: result.text }, runId, ++seq);
          } catch (error) {
            const detail = error instanceof Error ? error.message : 'Unknown provider error';
            await emit(agentId, 'assistant', {
              text: `AI provider belum dapat memberikan jawaban. ${detail}\n\nPeriksa konfigurasi API provider pada environment ENCEP. Tidak ada jawaban simulasi yang ditampilkan.`,
            }, runId, ++seq);
          } finally {
            await emit(agentId, 'lifecycle', { phase: 'end' }, runId, ++seq);
          }
        };
        queue = queue.then(run, run);
        await queue;
      },
      close: async () => {
        closed = true;
        this.handles.delete(sessionId);
        this.sessions.delete(sessionId);
      },
    };

    this.handles.set(sessionId, handle);
    try {
      if (initialPrompt.trim()) await handle.send(initialPrompt, options?.targetAgent);
      return handle;
    } catch (error) {
      await handle.close();
      throw error;
    }
  }

  async listSessions(): Promise<SessionInfo[]> {
    return [...this.sessions.values()];
  }

  async stop(handle: SessionHandle): Promise<void> {
    await handle.close();
  }

  async stopAll(): Promise<void> {
    for (const handle of [...this.handles.values()]) await handle.close();
  }

  private buildSystemPrompt(basePrompt?: string, targetAgent?: string): string {
    const specialist = targetAgent && targetAgent !== 'cea'
      ? AGENT_CONFIGS.find((agent) => agent.id === targetAgent)
      : undefined;
    const specialistPrompt = specialist
      ? `\n\nYou are acting as ${specialist.name}, a specialist whose role is ${specialist.role}. Responsibilities: ${specialist.core_responsibilities.join('; ')}. Domains: ${specialist.capabilities.domains.join(', ')}. Answer from this specialist perspective.`
      : '';
    return [
      basePrompt ?? 'You are ENCEP, a helpful AI assistant and engineering coordinator. Be accurate, practical, and concise. Respond in the language used by the user.',
      specialistPrompt,
      '\n\nCapability honesty: You are responding through a language model. Do not claim to have run commands, changed repository files, opened pull requests, tested software, or delegated work unless a connected tool actually performed that action in this session. Explain when an action requires an execution tool.',
    ].join('');
  }

  private async generate(systemPrompt: string, turns: ChatTurn[]): Promise<ProviderResult> {
    const providers = configuredProviders(this.env);
    if (!providers.length) {
      throw new Error('Tidak ada provider AI yang dikonfigurasi. Isi minimal satu API key: GEMINI_API_KEY, GROQ_API_KEY, OPENROUTER_API_KEY (untuk Grok/OpenRouter), atau CLOUDFLARE_API_TOKEN + CLOUDFLARE_ACCOUNT_ID + CLOUDFLARE_MODEL.');
    }
    const failures: string[] = [];
    for (const provider of providers) {
      const model = modelFor(provider, this.env);
      if (!model) {
        failures.push(`${provider}: model belum dikonfigurasi`);
        continue;
      }
      try {
        const text = provider === 'gemini'
          ? await this.generateGemini(systemPrompt, turns, model)
          : await this.generateOpenAICompatible(provider, systemPrompt, turns, model);
        if (!text) throw new Error('Provider returned empty text');
        console.log(`[ENCEP AI] provider=${provider} model=${model}`);
        return { text, provider, model };
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        failures.push(`${provider}: ${detail.slice(0, 500)}`);
        console.warn(`[ENCEP AI] ${provider} unavailable; trying next configured provider: ${detail.slice(0, 240)}`);
      }
    }
    throw new Error(`Semua provider AI gagal: ${failures.join(' | ')}`);
  }

  private async generateGemini(systemPrompt: string, turns: ChatTurn[], model: string): Promise<string> {
    const key = this.env.GEMINI_API_KEY;
    if (!key) throw new Error('GEMINI_API_KEY is missing');
    const url = new URL(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`);
    const response = await this.request(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      signal: AbortSignal.timeout(Number(this.env.ENCEP_PROVIDER_TIMEOUT_MS ?? 90000)),
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: turns.map((turn) => ({
          role: turn.role === 'assistant' ? 'model' : 'user',
          parts: [{ text: turn.content }],
        })),
        generationConfig: {
          temperature: 0.3,
          maxOutputTokens: Number(this.env.ENCEP_MAX_OUTPUT_TOKENS ?? 4096),
        },
      }),
    });
    const payload = await response.json().catch(() => ({})) as {
      error?: { message?: string };
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    if (!response.ok) throw new Error(`HTTP ${response.status}: ${payload.error?.message ?? response.statusText}`);
    return payload.candidates?.[0]?.content?.parts?.map((part) => part.text ?? '').join('').trim() ?? '';
  }

  private async generateOpenAICompatible(provider: Exclude<Provider, 'gemini'>, systemPrompt: string, turns: ChatTurn[], model: string): Promise<string> {
    const key = this.env[KEY_NAMES[provider]];
    if (!key) throw new Error(`${KEY_NAMES[provider]} is missing`);
    let endpoint: string;
    if (provider === 'groq') endpoint = 'https://api.groq.com/openai/v1/chat/completions';
    else if (provider === 'grok' || provider === 'openrouter') endpoint = 'https://openrouter.ai/api/v1/chat/completions';
    else endpoint = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(this.env.CLOUDFLARE_ACCOUNT_ID ?? '')}/ai/v1/chat/completions`;

    const headers: Record<string, string> = {
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
    };
    if (provider === 'grok' || provider === 'openrouter') {
      headers['HTTP-Referer'] = this.env.OPENROUTER_SITE_URL ?? 'https://github.com/denzumaru9/encep';
      headers['X-Title'] = 'ENCEP AI Assistant';
    }
    const response = await this.request(endpoint, {
      method: 'POST',
      headers,
      signal: AbortSignal.timeout(Number(this.env.ENCEP_PROVIDER_TIMEOUT_MS ?? 90000)),
      body: JSON.stringify({
        model,
        messages: [{ role: 'system', content: systemPrompt }, ...turns.map((turn) => ({ role: turn.role, content: turn.content }))],
        temperature: 0.3,
        max_tokens: Number(this.env.ENCEP_MAX_OUTPUT_TOKENS ?? 4096),
      }),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = payload && typeof payload === 'object' && 'error' in payload
        ? JSON.stringify(payload.error)
        : response.statusText;
      throw new Error(`HTTP ${response.status}: ${error}`);
    }
    return extractOpenAIText(payload);
  }
}
