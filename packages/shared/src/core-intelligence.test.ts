import { describe, expect, it } from 'vitest';
import { analyzeCoreInput } from './core-intelligence.js';

describe('analyzeCoreInput', () => {
  it('normalizes null, empty and whitespace input into a clarification', () => {
    for (const input of [null, undefined, '', '   ']) {
      const result = analyzeCoreInput(input);
      expect(result.version).toBe(1);
      expect(result.intent).toBe('clarification');
      expect(result.nextAction).toBe('ask_clarification');
      expect(result.input.normalizedText).toBe('');
      expect(result.clarificationQuestion).toBeTruthy();
    }
  });

  it('recognizes explicit simulation only when the command prefix is present', () => {
    expect(analyzeCoreInput('mock: audit keamanan').nextAction).toBe('run_mock_simulation');
    expect(analyzeCoreInput('tolong simulasi audit keamanan').nextAction).not.toBe('run_mock_simulation');
  });

  it('classifies a single domain with evidence and non-executing recommendations', () => {
    const result = analyzeCoreInput('Audit keamanan aplikasi');
    expect(result.intent).toBe('plan');
    expect(result.domains).toEqual([{ id: 'security', evidence: ['keamanan'] }]);
    expect(result.suggestedSpecialists).toContain('security-engineer');
    expect(result.limitations.join(' ')).toContain('bukan penugasan');
  });

  it('asks for clarification when multiple domains are detected', () => {
    const result = analyzeCoreInput('Perbaiki keamanan Android dan database');
    expect(result.intent).toBe('clarification');
    expect(result.nextAction).toBe('ask_clarification');
    expect(result.domains.map(({ id }) => id)).toEqual(['security', 'database', 'android']);
  });

  it('uses an honest fallback for unsupported input', () => {
    const result = analyzeCoreInput('Tolong kerjakan sesuatu yang ajaib');
    expect(result.intent).toBe('unsupported');
    expect(result.nextAction).toBe('fallback');
    expect(result.suggestedSpecialists).toEqual([]);
  });

  it('does not match ui inside unrelated words', () => {
    expect(analyzeCoreInput('Build backend API').domains).toEqual([]);
    expect(analyzeCoreInput('UI dashboard').domains).toEqual([{ id: 'ui-ux', evidence: ['ui'] }]);
  });
});
