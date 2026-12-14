export type RiskSeverity = 'low' | 'medium' | 'high' | 'critical';

export interface PlanningContext {
  activePhase: number;
  activePhaseName: string;
  roadmapCommitSha: string;
}

export interface ScopeBoundary {
  includePaths: string[];
  excludePaths: string[];
}

export interface WorkItemProposal {
  id: string;
  requirementId: string;
  requirement: string;
  title: string;
  roadmapPhase: number;
  roadmapRationale: string;
  scope: ScopeBoundary;
  filePaths: string[];
  dependencies: string[];
  risks: Array<{ description: string; severity: RiskSeverity }>;
  testPlan: string[];
  acceptanceChecks: Array<{ id: string; description: string }>;
}

export interface PlannedWorkItem extends WorkItemProposal {
  status: 'planned' | 'backlog';
  statusReason?: string;
}

export interface EngineeringPlan {
  schemaVersion: 1;
  roadmap: {
    activePhase: number;
    activePhaseName: string;
    commitSha: string;
  };
  planned: PlannedWorkItem[];
  backlog: PlannedWorkItem[];
  dependencyGraph: Record<string, string[]>;
  traceability: Array<{
    requirementId: string;
    workItemId: string;
    filePaths: string[];
    acceptanceCheckIds: string[];
  }>;
}

function assertText(value: string, field: string): void {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(field + ' must not be empty');
  }
}

function normalizeRepoPath(value: string): string {
  const path = value.replace(/\\/g, '/');
  if (!path || path.startsWith('/') || path.split('/').some((part) => part === '' || part === '.' || part === '..')) {
    throw new Error('Unsafe repository path: ' + value);
  }
  if (path.includes('*')) throw new Error('Wildcard paths are not allowed in planning scope');
  return path;
}

function isWithin(path: string, root: string): boolean {
  return path === root || path.startsWith(root + '/');
}

function assertAcyclic(graph: Record<string, string[]>): void {
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const visit = (id: string): void => {
    if (visiting.has(id)) throw new Error('Work item dependency cycle detected at ' + id);
    if (visited.has(id)) return;
    visiting.add(id);
    for (const dependency of graph[id] ?? []) visit(dependency);
    visiting.delete(id);
    visited.add(id);
  };
  for (const id of Object.keys(graph)) visit(id);
}

export function buildEngineeringPlan(
  context: PlanningContext,
  proposals: WorkItemProposal[],
): EngineeringPlan {
  if (!Number.isInteger(context.activePhase) || context.activePhase < 0 || context.activePhase > 30) {
    throw new Error('Active roadmap phase must be an integer from 0 through 30');
  }
  assertText(context.activePhaseName, 'Active phase name');
  if (!/^[a-f0-9]{40}$/i.test(context.roadmapCommitSha)) {
    throw new Error('Roadmap provenance must include a full commit SHA');
  }

  const ids = new Set<string>();
  const checks = new Set<string>();
  const graph: Record<string, string[]> = {};

  for (const item of proposals) {
    assertText(item.id, 'Work item id');
    assertText(item.requirementId, 'Requirement id');
    assertText(item.requirement, 'Requirement');
    assertText(item.title, 'Work item title');
    assertText(item.roadmapRationale, 'Roadmap rationale');
    if (ids.has(item.id)) throw new Error('Duplicate work item id: ' + item.id);
    ids.add(item.id);

    if (!Number.isInteger(item.roadmapPhase) || item.roadmapPhase < 0 || item.roadmapPhase > 30) {
      throw new Error('Work item phase must be an integer from 0 through 30');
    }
    if (item.scope.includePaths.length === 0 || item.filePaths.length === 0) {
      throw new Error('Work item must declare an explicit non-empty file scope');
    }
    const includes = item.scope.includePaths.map(normalizeRepoPath);
    const excludes = item.scope.excludePaths.map(normalizeRepoPath);
    const files = item.filePaths.map(normalizeRepoPath);
    for (const path of files) {
      if (!includes.some((root) => isWithin(path, root)) || excludes.some((root) => isWithin(path, root))) {
        throw new Error('File is outside the declared scope boundary: ' + path);
      }
    }
    if (item.dependencies.includes(item.id)) throw new Error('Work item cannot depend on itself: ' + item.id);
    if (item.risks.length === 0 || item.testPlan.length === 0 || item.acceptanceChecks.length === 0) {
      throw new Error('Work item requires risks, a test plan, and acceptance checks');
    }
    for (const risk of item.risks) {
      assertText(risk.description, 'Risk description');
      if (!['low', 'medium', 'high', 'critical'].includes(risk.severity)) {
        throw new Error('Invalid risk severity: ' + risk.severity);
      }
    }
    for (const step of item.testPlan) assertText(step, 'Test plan step');
    for (const check of item.acceptanceChecks) {
      assertText(check.id, 'Acceptance check id');
      assertText(check.description, 'Acceptance check description');
      if (checks.has(check.id)) throw new Error('Duplicate acceptance check id: ' + check.id);
      checks.add(check.id);
    }
    graph[item.id] = [...item.dependencies];
  }

  for (const [id, dependencies] of Object.entries(graph)) {
    for (const dependency of dependencies) {
      if (!ids.has(dependency)) throw new Error('Unknown dependency ' + dependency + ' referenced by ' + id);
    }
  }
  assertAcyclic(graph);

  const planned: PlannedWorkItem[] = [];
  const backlog: PlannedWorkItem[] = [];
  const traceability: EngineeringPlan['traceability'] = [];
  for (const item of proposals) {
    const inPhase = item.roadmapPhase === context.activePhase;
    const hasOutOfPhaseDependency = item.dependencies.some((dependency) =>
      proposals.find((candidate) => candidate.id === dependency)?.roadmapPhase !== context.activePhase,
    );
    const canPlan = inPhase && !hasOutOfPhaseDependency;
    const result: PlannedWorkItem = {
      ...item,
      scope: {
        includePaths: [...item.scope.includePaths],
        excludePaths: [...item.scope.excludePaths],
      },
      filePaths: [...item.filePaths],
      dependencies: [...item.dependencies],
      risks: item.risks.map((risk) => ({ ...risk })),
      testPlan: [...item.testPlan],
      acceptanceChecks: item.acceptanceChecks.map((check) => ({ ...check })),
      status: canPlan ? 'planned' : 'backlog',
      ...(!inPhase
        ? { statusReason: 'Roadmap phase is not the currently active phase' }
        : hasOutOfPhaseDependency
          ? { statusReason: 'A dependency is outside the currently active roadmap phase' }
          : {}),
    };
    (inPhase ? planned : backlog).push(result);
    traceability.push({
      requirementId: item.requirementId,
      workItemId: item.id,
      filePaths: [...item.filePaths],
      acceptanceCheckIds: item.acceptanceChecks.map((check) => check.id),
    });
  }

  return {
    schemaVersion: 1,
    roadmap: {
      activePhase: context.activePhase,
      activePhaseName: context.activePhaseName,
      commitSha: context.roadmapCommitSha,
    },
    planned,
    backlog,
    dependencyGraph: graph,
    traceability,
  };
}

export interface ChangeRecord {
  workItemId: string;
  commitSha: string;
  changedFiles: string[];
  acceptanceCheckIds: string[];
}

export interface ChangeTraceLink extends ChangeRecord {}

export function linkChangesToPlan(
  plan: EngineeringPlan,
  changes: ChangeRecord[],
): ChangeTraceLink[] {
  const items = new Map(plan.planned.map((item) => [item.id, item]));
  const seen = new Set<string>();
  return changes.map((change) => {
    const item = items.get(change.workItemId);
    if (!item) throw new Error('Change references a work item that is not planned: ' + change.workItemId);
    if (!/^[a-f0-9]{40}$/i.test(change.commitSha)) throw new Error('Change evidence must include a full commit SHA');
    const key = change.workItemId + ':' + change.commitSha;
    if (seen.has(key)) throw new Error('Duplicate change evidence for work item and commit');
    seen.add(key);
    if (change.changedFiles.length === 0) throw new Error('Change evidence must include changed files');
    const allowed = new Set(item.filePaths.map(normalizeRepoPath));
    const changedFiles = change.changedFiles.map(normalizeRepoPath);
    for (const path of changedFiles) {
      if (!allowed.has(path)) throw new Error('Diff contains a file outside the planned file scope: ' + path);
    }
    const checkIds = new Set(item.acceptanceChecks.map((check) => check.id));
    if (change.acceptanceCheckIds.length === 0
      || change.acceptanceCheckIds.some((id) => !checkIds.has(id))) {
      throw new Error('Change evidence references missing or unknown acceptance checks');
    }
    return {
      workItemId: change.workItemId,
      commitSha: change.commitSha,
      changedFiles: [...new Set(changedFiles)].sort(),
      acceptanceCheckIds: [...new Set(change.acceptanceCheckIds)].sort(),
    };
  });
}
