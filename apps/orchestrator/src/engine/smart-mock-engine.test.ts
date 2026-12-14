import { describe, expect, it } from 'vitest';
import { SmartMockEngine } from './smart-mock-engine.js';

describe('SmartMockEngine', () => {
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
});
