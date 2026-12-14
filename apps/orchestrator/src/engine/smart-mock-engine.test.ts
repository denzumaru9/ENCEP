import { describe, expect, it } from 'vitest';
import { SmartMockEngine } from './smart-mock-engine.js';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

describe('SmartMockEngine', () => {
  it('matches the repository-wide shared routing fixtures', () => {
    const fixturePath = fileURLToPath(new URL('../../../../packages/shared/src/constants/smartmock-routing-fixtures.json', import.meta.url));
    const fixtures = JSON.parse(readFileSync(fixturePath, 'utf8')) as {
      cases: Array<{ id: string; prompt: string; targetAgent: string | null; limit: number; expected: string[] }>;
    };
    const engine = new SmartMockEngine();

    for (const fixture of fixtures.cases) {
      expect(
        engine.selectSpecialists(fixture.prompt, fixture.targetAgent ?? undefined, fixture.limit),
        fixture.id,
      ).toEqual(fixture.expected);
      const selected = engine.selectSpecialists(fixture.prompt, fixture.targetAgent ?? undefined, fixture.limit);
      expect(engine.selectSpecialists(fixture.prompt, fixture.targetAgent ?? undefined, fixture.limit)).toEqual(selected);
      expect(new Set(selected).size, fixture.id).toBe(selected.length);
      expect(selected, fixture.id).not.toContain('cea');
      expect(selected.length, fixture.id).toBeLessThanOrEqual(fixture.limit);
      if (fixture.limit > 1) expect(selected, fixture.id).toContain('qa-tester');
    }
  });

  it('selects relevant specialists for an Indonesian security request', () => {
    const selected = new SmartMockEngine().selectSpecialists('Lakukan audit keamanan server');
    expect(selected).toContain('security-engineer');
    expect(selected).toContain('qa-tester');
  });

  it('routes a request to the selected specialist and QA', () => {
    const selected = new SmartMockEngine().selectSpecialists('Apa pun tugasnya', 'dba-engineer');
    expect(selected[0]).toBe('dba-engineer');
    expect(selected).toContain('qa-tester');
  });

  it('normalizes non-positive limits and never returns more than the requested limit', () => {
    const engine = new SmartMockEngine();
    expect(engine.selectSpecialists('Audit keamanan server', undefined, 0)).toHaveLength(1);
    expect(engine.selectSpecialists('Audit keamanan server', undefined, -3)).toHaveLength(1);
    expect(engine.selectSpecialists('Audit keamanan server', undefined, 2.9)).toHaveLength(2);
    expect(engine.selectSpecialists('Audit keamanan server', 'dba-engineer', 1)).toEqual(['dba-engineer']);
  });

  it('uses the default limit for non-finite values and falls back for unknown targets', () => {
    const engine = new SmartMockEngine();
    expect(engine.selectSpecialists('Audit keamanan server', undefined, Number.NaN)).toHaveLength(4);
    expect(engine.selectSpecialists('Audit keamanan server', undefined, Number.POSITIVE_INFINITY)).toHaveLength(4);
    expect(engine.selectSpecialists('Audit keamanan server', 'unknown-specialist')).toContain('qa-tester');
  });

  it('emits a clearly labelled simulated workflow without claiming real execution', async () => {
    const events: Array<{ agentId: string; stream: string; data: Record<string, unknown> }> = [];
    const summary = await new SmartMockEngine().execute(
      'Buat website toko online',
      'mock-session-test',
      async (event) => { events.push(event); },
    );

    expect(summary.disclaimer).toContain('tidak ada panggilan AI');
    expect(summary.selectedAgents.length).toBeGreaterThan(0);
    expect(events.some((event) => String(event.data.text ?? '').includes('SIMULASI MOCK'))).toBe(true);
    expect(events.every((event) => event.stream !== 'error')).toBe(true);
  });

  it('propagates event sink failures without reporting a completed simulation', async () => {
    const events: Array<{ agentId: string; stream: string; data: Record<string, unknown> }> = [];
    const failureMessage = 'event sink unavailable';

    await expect(new SmartMockEngine().execute(
      'Lakukan audit keamanan server',
      'mock-session-callback-failure',
      async (event) => {
        events.push(event);
        if (event.stream === 'tool' && event.data.phase === 'start') {
          throw new Error(failureMessage);
        }
      },
    )).rejects.toThrow(failureMessage);

    expect(events.some((event) =>
      event.agentId === 'cea' && event.stream === 'lifecycle' && event.data.phase === 'end',
    )).toBe(false);
  });

  it('emits an ordered lifecycle with stable run and session correlation', async () => {
    const events: Array<{
      agentId: string;
      stream: string;
      seq: number;
      runId: string;
      sessionKey?: string;
      data: Record<string, unknown>;
    }> = [];
    const sessionId = 'mock-session-lifecycle';

    const summary = await new SmartMockEngine().execute(
      'Lakukan audit keamanan server',
      sessionId,
      async (event) => { events.push(event); },
    );

    expect(events.map((event) => event.seq)).toEqual(
      events.map((_, index) => index + 1),
    );
    expect(new Set(events.map((event) => event.runId))).toEqual(new Set([summary.runId]));
    expect(events.every((event) => event.sessionKey === sessionId)).toBe(true);

    const lifecycle = events.filter((event) => event.stream === 'lifecycle');
    expect(lifecycle[0]).toMatchObject({
      agentId: 'cea',
      data: { phase: 'thinking' },
    });
    expect(lifecycle[lifecycle.length - 1]).toMatchObject({
      agentId: 'cea',
      data: { phase: 'end' },
    });

    for (const agentId of summary.selectedAgents) {
      expect(
        lifecycle.filter((event) => event.agentId === agentId).map((event) => event.data.phase),
      ).toEqual(['start', 'end']);
      expect(
        events
          .filter((event) => event.agentId === agentId && event.stream === 'tool')
          .map((event) => event.data.phase),
      ).toEqual(['start', 'end']);
    }
  });

  it('preserves stable specialist priority for representative routing vectors', () => {
    const engine = new SmartMockEngine();

    expect(engine.selectSpecialists('Lakukan audit keamanan server')).toEqual([
      'security-engineer',
      'code-review-engineer',
      'backend-engineer',
      'qa-tester',
    ]);
    expect(engine.selectSpecialists('Perbaiki aplikasi Android mobile')).toEqual([
      'app-developer',
      'ux-designer',
      'technical-architect',
      'qa-tester',
    ]);
  });

  it('does not treat the ui substring inside build as a frontend hint', () => {
    const selected = new SmartMockEngine().selectSpecialists('Build backend API');

    expect(selected).toContain('backend-engineer');
    expect(selected).not.toContain('frontend-engineer');
    expect(selected).not.toContain('ux-designer');
  });

  it('still recognizes standalone UI and UX hints', () => {
    const engine = new SmartMockEngine();

    expect(engine.selectSpecialists('UI')).toContain('frontend-engineer');
    expect(engine.selectSpecialists('UX')).toContain('ux-designer');
  });

  it('keeps routing deterministic and valid for empty and mixed-domain prompts', () => {
    const engine = new SmartMockEngine();
    const prompts = [
      '',
      '   ',
      'Permintaan umum',
      'Audit keamanan server',
      'Rancang aplikasi Android dan database',
    ];

    for (const prompt of prompts) {
      const first = engine.selectSpecialists(prompt);
      const second = engine.selectSpecialists(prompt);

      expect(second).toEqual(first);
      expect(new Set(first).size).toBe(first.length);
      expect(first).not.toContain('cea');
      expect(first).toContain('qa-tester');
      expect(first.length).toBeLessThanOrEqual(4);
    }
  });


  it('emits distinct typed event envelopes for each simulated stream record', async () => {
    const events: Array<{
      id: string;
      agentId: string;
      runId: string;
      seq: number;
      timestamp: number;
      stream: string;
      sessionKey?: string;
      data: Record<string, unknown>;
    }> = [];
    const sessionId = 'mock-session-event-contract';

    const summary = await new SmartMockEngine().execute(
      'Audit keamanan API server',
      sessionId,
      async (event) => { events.push(event); },
    );

    expect(events.length).toBeGreaterThan(0);
    expect(new Set(events.map((event) => event.id)).size).toBe(events.length);
    expect(events.map((event) => event.seq)).toEqual(events.map((_, index) => index + 1));
    expect(events.every((event) => event.runId === summary.runId)).toBe(true);
    expect(events.every((event) => event.sessionKey === sessionId)).toBe(true);
    expect(events.every((event) => Number.isFinite(event.timestamp) && event.timestamp > 0)).toBe(true);
    expect(new Set(events.map((event) => event.stream))).toEqual(
      new Set(['lifecycle', 'assistant', 'collaboration', 'tool']),
    );
    expect(events.some((event) => event.stream === 'tool' && event.data.tool === 'mock.analysis')).toBe(true);
  });


  it('does not treat api inside rapid as an API routing hint', () => {
    expect(new SmartMockEngine().selectSpecialists('Rapid adjustment')).toEqual(['qa-tester']);
  });

});
