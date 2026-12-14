export type {
  GatewayAdapter,
  SessionHandle,
  AgentEventCallback,
  SessionOptions,
  SessionInfo,
} from './adapter.js';

import type { GatewayAdapter } from './adapter.js';
import { MockAdapter } from './mock-adapter.js';

/** Load the paid Claude adapter only when explicitly selected. Mock mode stays self-contained. */
export async function createAdapter(mode: 'claude' | 'mock' = 'mock'): Promise<GatewayAdapter> {
  if (mode === 'mock') {
    console.log('[ENCEP] Using MOCK adapter — no AI API calls');
    return new MockAdapter();
  }

  const { ClaudeAdapter } = await import('./claude-adapter.js');
  console.log('[ENCEP] Using Claude adapter');
  return new ClaudeAdapter();
}
