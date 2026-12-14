import { describe, expect, it } from 'vitest';
import { buildEngineeringPlan, type PlanningContext, type WorkItemProposal } from './planning.js';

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
    scope: { includePaths: ['apps/orchestrator/src'], excludePaths: ['apps/orchestrator/src/generated'] },
    filePaths: ['apps/orchestrator/src/smartmock.ts'],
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
      filePaths: ['apps/orchestrator/src/smartmock.ts'],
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
    const dependency = proposal({ id: 'phase-two-prerequisite', requirementId: 'phase-two-req', roadmapPhase: 2 });
    const active = proposal({ id: 'phase-one-work', requirementId: 'phase-one-req', dependencies: ['phase-two-prerequisite'] });
    const plan = buildEngineeringPlan(context, [active, dependency]);
    expect(plan.planned).toHaveLength(0);
    expect(plan.backlog.map((item) => item.id)).toEqual(['phase-one-work', 'phase-two-prerequisite']);
    expect(plan.backlog[0].statusReason).toMatch(/dependency is outside/);
  });

  it('allows one requirement to be decomposed into multiple traceable work items', () => {
    const first = proposal({ id: 'part-one' });
    const second = proposal({ id: 'part-two', title: 'Test SmartMock adapter' });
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
    const second = proposal({ id: 'second', requirementId: 'second-req', dependencies: ['first'] });
    expect(() => buildEngineeringPlan(context, [first, second])).toThrow(/dependency cycle/);
    expect(() => buildEngineeringPlan(context, [proposal(), proposal({ requirementId: 'other' })])).toThrow(/Duplicate work item id/);
  });

  it('requires roadmap provenance and complete acceptance data', () => {
    expect(() => buildEngineeringPlan({ ...context, roadmapCommitSha: 'main' }, [proposal()])).toThrow(/full commit SHA/);
    expect(() => buildEngineeringPlan(context, [proposal({ acceptanceChecks: [] })])).toThrow(/requires risks/);
    expect(() => buildEngineeringPlan({ ...context, activePhase: 31 }, [proposal()])).toThrow(/0 through 30/);
  });

  it('does not generate patches or modify repository files', () => {
    const plan = buildEngineeringPlan(context, [proposal()]);
    expect(plan).not.toHaveProperty('patch');
    expect(plan).not.toHaveProperty('writeFiles');
  });
});
