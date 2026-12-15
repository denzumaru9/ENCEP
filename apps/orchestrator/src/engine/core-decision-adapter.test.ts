import { describe, expect, it } from 'vitest';
import { analyzeCoreRequest } from './core-decision-adapter.js';

describe('core decision adapter', () => {
  it('uses the shared contract for a single-domain request', () => {
    const result = analyzeCoreRequest('Audit keamanan aplikasi');
    expect(result.version).toBe(1);
    expect(result.intent).toBe('plan');
    expect(result.domains).toEqual([{ id: 'security', evidence: ['keamanan'] }]);
    expect(result.nextAction).toBe('present_plan');
  });

  it('asks for clarification on mixed domains instead of silently selecting one', () => {
    const result = analyzeCoreRequest('Perbaiki keamanan Android dan database');
    expect(result.intent).toBe('clarification');
    expect(result.nextAction).toBe('ask_clarification');
    expect(result.domains.map(({ id }) => id)).toEqual(['security', 'database', 'android']);
  });

  it('does not turn specialist suggestions into task execution', () => {
    const result = analyzeCoreRequest('Audit keamanan server');
    expect(result.suggestedSpecialists).toContain('security-engineer');
    expect(result.limitations.join(' ')).toContain('bukan penugasan');
    expect(result.nextAction).toBe('present_plan');
  });
});
