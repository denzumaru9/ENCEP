export type {
  GatewayAdapter,
  SessionHandle,
  AgentEventCallback,
  SessionOptions,
  SessionInfo,
} from './adapter.js';

import type { GatewayAdapter } from './adapter.js';
import { AIAdapter } from './ai-adapter.js';
import { MockAdapter } from './mock-adapter.js';

/** Select the real multi-provider AI gateway by default; Mock remains an explicit test mode. */
export async function createAdapter(mode: 'ai' | 'claude' | 'mock' = 'ai'): Promise<GatewayAdapter> {
  if (mode === 'mock') {
    console.log('[ENCEP] Using MOCK adapter — no AI API calls');
    return new MockAdapter();
  }
  if (mode === 'ai') {
    console.log('[ENCEP] Using multi-provider AI adapter');
    return new AIAdapter();
  }

  const { ClaudeAdapter } = await import('./claude-adapter.js');
  console.log('[ENCEP] Using Claude adapter');
  return new ClaudeAdapter();
}
