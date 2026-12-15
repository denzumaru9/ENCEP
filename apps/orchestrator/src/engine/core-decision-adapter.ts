import { analyzeCoreInput, type CoreDecision } from '@encep/shared';

/**
 * Orchestrator-side adapter for the shared semantic decision contract.
 * It only analyzes input; callers must separately authorize any execution.
 */
export function analyzeCoreRequest(input: string | null | undefined): CoreDecision {
  return analyzeCoreInput(input);
}
