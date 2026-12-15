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

  it('normalizes empty input and requests clarification', () => {
    for (const input of [null, undefined, '', '   ']) {
      const result = analyzeCoreRequest(input);
      expect(result.intent).toBe('clarification');
      expect(result.nextAction).toBe('ask_clarification');
      expect(result.input.normalizedText).toBe('');
      expect(result.clarificationQuestion).toBeTruthy();
    }
  });

  it('only selects simulation for an explicit command prefix', () => {
    expect(analyzeCoreRequest('mock: audit keamanan').nextAction).toBe('run_mock_simulation');
    expect(analyzeCoreRequest('tolong simulasi audit keamanan').nextAction).not.toBe('run_mock_simulation');
  });

  it('uses an honest fallback for unsupported input', () => {
    const result = analyzeCoreRequest('Tolong kerjakan sesuatu yang ajaib');
    expect(result.intent).toBe('unsupported');
    expect(result.nextAction).toBe('fallback');
    expect(result.suggestedSpecialists).toEqual([]);
  });

  it('matches standalone UI but not a substring inside build', () => {
    expect(analyzeCoreRequest('Build backend API').domains).toEqual([]);
    expect(analyzeCoreRequest('UI dashboard').domains).toEqual([{ id: 'ui-ux', evidence: ['ui'] }]);
  });

  it('asks for clarification when an explicit plan or simulation has no payload', () => {
    for (const input of ['rencanakan:', 'buat rencana:   ', 'mock:', 'simulasikan:']) {
      const result = analyzeCoreRequest(input);
      expect(result.intent).toBe('clarification');
      expect(result.nextAction).toBe('ask_clarification');
    }
  });

});
