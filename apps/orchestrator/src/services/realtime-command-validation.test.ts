import { describe, expect, it } from 'vitest';
import { validateChatMessage, validateSessionCreate, validateSessionId } from './realtime-command-validation.js';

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


describe('validateSessionCreate', () => {
  it('accepts valid session creation and optional message', () => {
    expect(validateSessionCreate({ projectName: 'ENCEP', message: 'Start' })).toEqual({
      ok: true, value: { projectName: 'ENCEP', message: 'Start' },
    });
  });

  it.each([
    [null],
    [{}],
    [{ projectName: '' }],
    [{ projectName: ' '.repeat(2) }],
    [{ projectName: 'x'.repeat(121) }],
    [{ projectName: 'ok', message: 42 }],
    [{ projectName: 'ok', message: 'x'.repeat(10001) }],
  ])('rejects invalid session creation payload %#', (payload) => {
    expect(validateSessionCreate(payload).ok).toBe(false);
  });

  it('accepts exact project and message limits', () => {
    expect(validateSessionCreate({ projectName: 'p'.repeat(120), message: 'm'.repeat(10000) }).ok).toBe(true);
  });
});

describe('validateSessionId', () => {
  it('accepts a non-empty session ID', () => {
    expect(validateSessionId({ sessionId: 'session-1' })).toEqual({
      ok: true, value: { sessionId: 'session-1' },
    });
  });

  it.each([null, {}, { sessionId: '' }, { sessionId: '  ' }, { sessionId: 12 }])(
    'rejects invalid session ID payload %#',
    (payload) => expect(validateSessionId(payload)).toEqual({
      ok: false, error: 'A valid session ID is required',
    }),
  );
});
