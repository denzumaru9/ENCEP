import { describe, expect, it } from 'vitest';
import { validateChatMessage } from './realtime-command-validation.js';

describe('validateChatMessage', () => {
  it('accepts a valid message and preserves optional routing fields', () => {
    expect(validateChatMessage({
      content: 'Build the dashboard',
      sessionId: 'session-1',
      projectName: 'ENCEP',
      targetAgent: 'cea',
    })).toEqual({
      ok: true,
      value: {
        content: 'Build the dashboard',
        sessionId: 'session-1',
        projectName: 'ENCEP',
        targetAgent: 'cea',
      },
    });
  });

  it.each([
    [null, 'Message must contain 1–10000 characters'],
    [{ content: '' }, 'Message must contain 1–10000 characters'],
    [{ content: '   ' }, 'Message must contain 1–10000 characters'],
    [{ content: 'x'.repeat(10001) }, 'Message must contain 1–10000 characters'],
    [{ content: 'ok', sessionId: '  ' }, 'Invalid session ID'],
    [{ content: 'ok', projectName: 'x'.repeat(121) }, 'Project name must be 120 characters or fewer'],
    [{ content: 'ok', targetAgent: 'not-an-agent' }, 'Unknown target agent'],
  ])('rejects invalid payload %#', (payload, error) => {
    expect(validateChatMessage(payload)).toEqual({ ok: false, error });
  });

  it('accepts the exact content and project-name limits', () => {
    expect(validateChatMessage({ content: 'x'.repeat(10000), projectName: 'p'.repeat(120) }).ok).toBe(true);
  });
});
