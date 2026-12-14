import { describe, expect, it } from 'vitest';
import { buildEngineeringPlan, linkChangesToPlan, type PlanningContext, type WorkItemProposal } from './planning.js';

const context: PlanningContext = {
  activePhase: 1,
  activePhaseName: 'SmartMock Engine v1',
  roadmapCommitSha: 'a'.repeat(40),
};

function proposal(overrides: Partial<WorkItemProposal> = {}): WorkItemProposal {
  return {
    id: 'smartmock-audit',
    requirementId: 'phase1-audit',
    requirement: 'Audit existing SmartMock contracts and behavior',
    title: 'Map SmartMock call flow',
    roadmapPhase: 1,
    roadmapRationale: 'Supports Phase 1 milestone 2 by mapping existing contracts before scoped changes.',
    scope: { includePaths: ['apps/orchestrator/src/engine'], excludePaths: ['apps/orchestrator/src/engine/generated'] },
    filePaths: ['apps/orchestrator/src/engine/smart-mock-engine.ts'],
    dependencies: [],
    risks: [{ description: 'Incomplete call graph could hide a regression surface', severity: 'medium' }],
    testPlan: ['Inspect current unit tests', 'Add focused contract tests for confirmed gaps'],
    acceptanceChecks: [{ id: 'smartmock-contract-map', description: 'Each mapped contract links to source and test evidence' }],
    ...overrides,
  };
}

describe('ECEP planning and change traceability', () => {
  it('creates a roadmap-bound plan with scope, risk, dependencies, tests, and acceptance traceability', () => {
    const plan = buildEngineeringPlan(context, [proposal()]);
    expect(plan.roadmap).toEqual({ activePhase: 1, activePhaseName: 'SmartMock Engine v1', commitSha: 'a'.repeat(40) });
    expect(plan.planned).toHaveLength(1);
    expect(plan.backlog).toHaveLength(0);
    expect(plan.planned[0].status).toBe('planned');
    expect(plan.traceability[0]).toEqual({
      requirementId: 'phase1-audit',
      workItemId: 'smartmock-audit',
      filePaths: ['apps/orchestrator/src/engine/smart-mock-engine.ts'],
      acceptanceCheckIds: ['smartmock-contract-map'],
    });
  });

  it('routes work outside the active roadmap phase to backlog', () => {
    const plan = buildEngineeringPlan(context, [proposal({ roadmapPhase: 2 })]);
    expect(plan.planned).toHaveLength(0);
    expect(plan.backlog[0].status).toBe('backlog');
    expect(plan.backlog[0].statusReason).toMatch(/not the currently active phase/);
  });

  it('keeps active-phase work in backlog when a dependency belongs to another phase', () => {
    const dependency = proposal({ id: 'phase-two-prerequisite', requirementId: 'phase-two-req', roadmapPhase: 2, acceptanceChecks: [{ id: 'phase-two-check', description: 'Phase two prerequisite is verified' }] });
    const active = proposal({ id: 'phase-one-work', requirementId: 'phase-one-req', dependencies: ['phase-two-prerequisite'] });
    const plan = buildEngineeringPlan(context, [active, dependency]);
    expect(plan.planned).toHaveLength(0);
    expect(plan.backlog.map((item) => item.id)).toEqual(['phase-one-work', 'phase-two-prerequisite']);
    expect(plan.backlog[0].statusReason).toMatch(/dependency is outside/);
  });

  it('allows one requirement to be decomposed into multiple traceable work items', () => {
    const first = proposal({ id: 'part-one' });
    const second = proposal({ id: 'part-two', title: 'Test SmartMock adapter', acceptanceChecks: [{ id: 'smartmock-adapter-check', description: 'Adapter behavior is verified' }] });
    const plan = buildEngineeringPlan(context, [first, second]);
    expect(plan.traceability).toHaveLength(2);
    expect(plan.traceability.every((item) => item.requirementId === 'phase1-audit')).toBe(true);
  });

  it('rejects file paths outside the declared scope and unsafe paths', () => {
    expect(() => buildEngineeringPlan(context, [proposal({ filePaths: ['apps/android/MainActivity.kt'] })]))
      .toThrow(/outside the declared scope boundary/);
    expect(() => buildEngineeringPlan(context, [proposal({ filePaths: ['apps/orchestrator/src/../secrets.txt'] })]))
      .toThrow(/Unsafe repository path/);
    expect(() => buildEngineeringPlan(context, [proposal({ scope: { includePaths: ['apps/**'], excludePaths: [] } })]))
      .toThrow(/Wildcard paths/);
  });

  it('rejects missing dependencies, cycles, and duplicate work item ids', () => {
    expect(() => buildEngineeringPlan(context, [proposal({ dependencies: ['missing'] })])).toThrow(/Unknown dependency/);
    const first = proposal({ id: 'first', dependencies: ['second'] });
    const second = proposal({ id: 'second', requirementId: 'second-req', dependencies: ['first'], acceptanceChecks: [{ id: 'second-check', description: 'Second work item is verified' }] });
    expect(() => buildEngineeringPlan(context, [first, second])).toThrow(/dependency cycle/);
    expect(() => buildEngineeringPlan(context, [proposal(), proposal({ requirementId: 'other' })])).toThrow(/Duplicate work item id/);
  });

  it('requires roadmap provenance and complete acceptance data', () => {
    expect(() => buildEngineeringPlan({ ...context, roadmapCommitSha: 'main' }, [proposal()])).toThrow(/full commit SHA/);
    expect(() => buildEngineeringPlan(context, [proposal({ acceptanceChecks: [] })])).toThrow(/requires risks/);
    expect(() => buildEngineeringPlan({ ...context, activePhase: 31 }, [proposal()])).toThrow(/0 through 30/);
  });

  it('links exact-commit diffs to planned files and acceptance checks', () => {
    const plan = buildEngineeringPlan(context, [proposal()]);
    const linked = linkChangesToPlan(plan, [{
      workItemId: 'smartmock-audit',
      commitSha: 'b'.repeat(40),
      changedFiles: ['apps/orchestrator/src/engine/smart-mock-engine.ts'],
      acceptanceCheckIds: ['smartmock-contract-map'],
    }]);
    expect(linked[0].commitSha).toBe('b'.repeat(40));
    expect(linked[0].changedFiles).toEqual(['apps/orchestrator/src/engine/smart-mock-engine.ts']);
  });

  it('rejects diff evidence outside planned scope or with stale/missing identifiers', () => {
    const plan = buildEngineeringPlan(context, [proposal()]);
    expect(() => linkChangesToPlan(plan, [{
      workItemId: 'smartmock-audit',
      commitSha: 'b'.repeat(40),
      changedFiles: ['apps/android/MainActivity.kt'],
      acceptanceCheckIds: ['smartmock-contract-map'],
    }])).toThrow(/outside the planned file scope/);
    expect(() => linkChangesToPlan(plan, [{
      workItemId: 'smartmock-audit',
      commitSha: 'short',
      changedFiles: ['apps/orchestrator/src/engine/smart-mock-engine.ts'],
      acceptanceCheckIds: ['smartmock-contract-map'],
    }])).toThrow(/full commit SHA/);
    expect(() => linkChangesToPlan(plan, [{
      workItemId: 'smartmock-audit',
      commitSha: 'b'.repeat(40),
      changedFiles: ['apps/orchestrator/src/engine/smart-mock-engine.ts'],
      acceptanceCheckIds: ['unknown-check'],
    }])).toThrow(/missing or unknown acceptance checks/);
  });

  it('does not generate patches or modify repository files', () => {
    const plan = buildEngineeringPlan(context, [proposal()]);
    expect(plan).not.toHaveProperty('patch');
    expect(plan).not.toHaveProperty('writeFiles');
  });
});
