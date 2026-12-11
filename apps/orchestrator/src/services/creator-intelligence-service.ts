import { Prisma, type PrismaClient } from '@prisma/client';
import { AuthError } from '../security/creator-auth-service.js';

type JsonObject = Record<string, unknown>;
const PRIORITY_ORDER: Record<string, number> = { CRITICAL: 0, HIGH: 1, MEDIUM: 2, LOW: 3 };
const SECRET_KEY = /(password|token|secret|credential|recovery|private.?key|api.?key|card.?number|cvv)/i;
const SECRET_TEXT = /\b(password|access token|refresh token|recovery code|api key|private key|secret key)\b/i;
const SECRET_VALUE = /\b(?:sk-(?:proj-)?[A-Za-z0-9_-]{20,}|gh[pousr]_[A-Za-z0-9]{20,}|xox[baprs]-[A-Za-z0-9-]{20,}|AKIA[0-9A-Z]{16}|eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,})\b/;
function containsCredentialText(value: string): boolean { return SECRET_TEXT.test(value) || SECRET_VALUE.test(value); }

function object(value: unknown): JsonObject {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new AuthError('Request body must be a JSON object', 400);
  return value as JsonObject;
}
function text(value: unknown, field: string, max = 2000, required = false): string | null {
  if (value === undefined || value === null || value === '') {
    if (required) throw new AuthError(`${field} is required`, 400);
    return null;
  }
  if (typeof value !== 'string') throw new AuthError(`${field} must be text`, 400);
  const result = value.trim();
  if (result.length > max || (required && !result)) throw new AuthError(`${field} is invalid or too long`, 400);
  if (containsCredentialText(result)) throw new AuthError('Credential-like information cannot be stored in Creator context', 400);
  return result || null;
}
function json(value: unknown, field: string, maxBytes = 12000): Prisma.InputJsonValue {
  if (value === undefined || value === null) throw new AuthError(`${field} is required`, 400);
  const serialized = JSON.stringify(value);
  if (!serialized || serialized.length > maxBytes) throw new AuthError(`${field} is too large or invalid`, 400);
  const scan = (item: unknown): void => {
    if (typeof item === 'string' && containsCredentialText(item)) throw new AuthError('Credential-like information cannot be stored in Creator context', 400);
    if (Array.isArray(item)) return item.forEach(scan);
    if (item && typeof item === 'object') {
      for (const [key, child] of Object.entries(item)) {
        if (SECRET_KEY.test(key)) throw new AuthError('Secret or credential fields cannot be stored in Creator context', 400);
        scan(child);
      }
    }
  };
  scan(value);
  return JSON.parse(serialized) as Prisma.InputJsonValue;
}
function onlyAllowedFields(body: JsonObject, allowed: readonly string[], resource: string): void {
  for (const key of Object.keys(body)) {
    if (!allowed.includes(key)) throw new AuthError(`Unknown ${resource} field: ${key}`, 400);
  }
}
function provenance(value: unknown): 'EXPLICIT' | 'INFERRED' {
  if (value === undefined || value === 'EXPLICIT') return 'EXPLICIT';
  if (value === 'INFERRED') return 'INFERRED';
  throw new AuthError('provenance must be EXPLICIT or INFERRED', 400);
}
function confidence(value: unknown, source: 'EXPLICIT' | 'INFERRED'): number {
  const n = value === undefined ? (source === 'EXPLICIT' ? 1 : 0.5) : value;
  if (typeof n !== 'number' || !Number.isFinite(n) || n < 0 || n > 1) throw new AuthError('confidence must be between 0 and 1', 400);
  return n;
}
function date(value: unknown, field: string): Date | null {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string' || !Number.isFinite(Date.parse(value))) throw new AuthError(`${field} must be a valid date`, 400);
  return new Date(value);
}
function safeMemory(content: string): void {
  if (containsCredentialText(content)) throw new AuthError('Credential-like information cannot be stored as memory', 400);
}

export class CreatorIntelligenceService {
  constructor(private readonly db: PrismaClient) {}

  private async mutate<T>(
    creatorId: string,
    action: string,
    operation: (tx: Prisma.TransactionClient) => Promise<T>,
    recordId?: string | ((result: T) => string | undefined),
  ): Promise<T> {
    return this.db.$transaction(async (tx) => {
      const result = await operation(tx);
      const resolvedRecordId = typeof recordId === 'function' ? recordId(result) : recordId;
      await tx.securityAuditLog.create({
        data: { creatorId, action, outcome: 'success', ...(resolvedRecordId ? { metadata: { recordId: resolvedRecordId } } : {}) },
      });
      return result;
    });
  }

  async getProfile(creatorId: string) {
    return this.db.creatorProfile.findUnique({ where: { creatorId } });
  }

  async updateProfile(creatorId: string, input: unknown) {
    const body = object(input);
    const allowed = ['vision', 'mission', 'operatingPrinciples', 'preferredLanguage', 'timezone', 'costPosture', 'autonomyPreference'];
    for (const key of Object.keys(body)) if (!allowed.includes(key)) throw new AuthError(`Unknown profile field: ${key}`, 400);
    const data: Prisma.CreatorProfileUncheckedCreateInput = { creatorId };
    if ('vision' in body) data.vision = text(body.vision, 'vision', 4000);
    if ('mission' in body) data.mission = text(body.mission, 'mission', 4000);
    if ('operatingPrinciples' in body) data.operatingPrinciples = body.operatingPrinciples === null ? Prisma.JsonNull : json(body.operatingPrinciples, 'operatingPrinciples');
    if ('preferredLanguage' in body) data.preferredLanguage = text(body.preferredLanguage, 'preferredLanguage', 16, true)!;
    if ('timezone' in body) {
      const timezone = text(body.timezone, 'timezone', 64, true)!;
      try { new Intl.DateTimeFormat('en-US', { timeZone: timezone }); } catch { throw new AuthError('timezone must be a valid IANA time zone', 400); }
      data.timezone = timezone;
    }
    if ('costPosture' in body) {
      if (!['FREE_FIRST', 'LOW_COST', 'FLEXIBLE'].includes(String(body.costPosture))) throw new AuthError('Invalid costPosture', 400);
      data.costPosture = String(body.costPosture);
    }
    if ('autonomyPreference' in body) {
      if (!['CREATOR_APPROVAL', 'BOUNDED_AUTONOMY'].includes(String(body.autonomyPreference))) throw new AuthError('Invalid autonomyPreference', 400);
      data.autonomyPreference = String(body.autonomyPreference);
    }
    const { creatorId: _creatorId, ...update } = data;
    return this.mutate(creatorId, 'creator_context.profile.update', (tx) =>
      tx.creatorProfile.upsert({ where: { creatorId }, create: data, update }),
    );
  }

  async listGoals(creatorId: string) {
    return this.db.creatorGoal.findMany({ where: { creatorId }, orderBy: [{ status: 'asc' }, { sortOrder: 'asc' }, { createdAt: 'asc' }] });
  }

  async createGoal(creatorId: string, input: unknown) {
    const body = object(input);
    const priority = body.priority ?? 'MEDIUM';
    const status = body.status ?? 'ACTIVE';
    if (!['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'].includes(String(priority))) throw new AuthError('Invalid goal priority', 400);
    if (!['ACTIVE', 'PAUSED', 'COMPLETED', 'ARCHIVED'].includes(String(status))) throw new AuthError('Invalid goal status', 400);
    return this.mutate(creatorId, 'creator_context.goal.create', (tx) => tx.creatorGoal.create({ data: {
      creatorId,
      title: text(body.title, 'title', 160, true)!,
      description: text(body.description, 'description', 4000),
      desiredOutcome: text(body.desiredOutcome, 'desiredOutcome', 2000),
      category: text(body.category ?? 'GENERAL', 'category', 48, true)!,
      priority: String(priority),
      status: String(status),
      targetDate: date(body.targetDate, 'targetDate'),
      successCriteria: body.successCriteria === undefined ? Prisma.JsonNull : json(body.successCriteria, 'successCriteria'),
      progressNote: text(body.progressNote, 'progressNote', 2000),
      sortOrder: typeof body.sortOrder === 'number' && Number.isInteger(body.sortOrder) ? Math.max(-10000, Math.min(10000, body.sortOrder)) : 0,
    } }), (goal) => goal.id);
  }

  async updateGoal(creatorId: string, id: string, input: unknown) {
    const body = object(input);
    const allowed = ['title', 'description', 'desiredOutcome', 'category', 'priority', 'status', 'targetDate', 'successCriteria', 'progressNote', 'sortOrder'];
    for (const key of Object.keys(body)) if (!allowed.includes(key)) throw new AuthError(`Unknown goal field: ${key}`, 400);
    const data: Prisma.CreatorGoalUpdateManyMutationInput = {};
    if ('title' in body) data.title = text(body.title, 'title', 160, true)!;
    if ('description' in body) data.description = text(body.description, 'description', 4000);
    if ('desiredOutcome' in body) data.desiredOutcome = text(body.desiredOutcome, 'desiredOutcome', 2000);
    if ('category' in body) data.category = text(body.category, 'category', 48, true)!;
    if ('priority' in body) {
      if (!['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'].includes(String(body.priority))) throw new AuthError('Invalid goal priority', 400);
      data.priority = String(body.priority);
    }
    if ('status' in body) {
      if (!['ACTIVE', 'PAUSED', 'COMPLETED', 'ARCHIVED'].includes(String(body.status))) throw new AuthError('Invalid goal status', 400);
      data.status = String(body.status);
    }
    if ('targetDate' in body) data.targetDate = date(body.targetDate, 'targetDate');
    if ('successCriteria' in body) data.successCriteria = body.successCriteria === null ? Prisma.JsonNull : json(body.successCriteria, 'successCriteria');
    if ('progressNote' in body) data.progressNote = text(body.progressNote, 'progressNote', 2000);
    if ('sortOrder' in body) {
      if (typeof body.sortOrder !== 'number' || !Number.isInteger(body.sortOrder)) throw new AuthError('sortOrder must be an integer', 400);
      data.sortOrder = Math.max(-10000, Math.min(10000, body.sortOrder));
    }
    return this.mutate(creatorId, 'creator_context.goal.update', async (tx) => {
      const result = await tx.creatorGoal.updateMany({ where: { id, creatorId }, data });
      if (result.count !== 1) throw new AuthError('Goal not found', 404);
      return tx.creatorGoal.findFirst({ where: { id, creatorId } });
    }, id);
  }

  async deleteGoal(creatorId: string, id: string) {
    await this.mutate(creatorId, 'creator_context.goal.delete', async (tx) => {
      const result = await tx.creatorGoal.deleteMany({ where: { id, creatorId } });
      if (result.count !== 1) throw new AuthError('Goal not found', 404);
    }, id);
  }

  async listConstraints(creatorId: string) {
    return this.db.creatorConstraint.findMany({ where: { creatorId }, orderBy: [{ active: 'desc' }, { createdAt: 'asc' }] });
  }

  async createConstraint(creatorId: string, input: unknown) {
    const body = object(input);
    const source = provenance(body.provenance);
    return this.mutate(creatorId, 'creator_context.constraint.create', (tx) => tx.creatorConstraint.create({ data: {
      creatorId,
      category: text(body.category, 'category', 64, true)!,
      value: json(body.value, 'value'),
      provenance: source,
      confidence: confidence(body.confidence, source),
      active: body.active === undefined ? true : (() => { if (typeof body.active !== 'boolean') throw new AuthError('active must be boolean', 400); return body.active; })(),
    } }), (record) => record.id);
  }

  async updateConstraint(creatorId: string, id: string, input: unknown) {
    const body = object(input);
    onlyAllowedFields(body, ['category', 'value', 'active', 'provenance', 'confidence'], 'constraint');
    const data: Prisma.CreatorConstraintUpdateManyMutationInput = {};
    if ('category' in body) data.category = text(body.category, 'category', 64, true)!;
    if ('value' in body) data.value = json(body.value, 'value');
    if ('active' in body) {
      if (typeof body.active !== 'boolean') throw new AuthError('active must be boolean', 400);
      data.active = body.active;
    }
    if ('confidence' in body && !('provenance' in body)) throw new AuthError('provenance is required when changing confidence', 400);
    if ('provenance' in body || 'confidence' in body) {
      const source = provenance(body.provenance);
      data.provenance = source;
      data.confidence = confidence(body.confidence, source);
    }
    return this.mutate(creatorId, 'creator_context.constraint.update', async (tx) => {
      const result = await tx.creatorConstraint.updateMany({ where: { id, creatorId }, data });
      if (result.count !== 1) throw new AuthError('Constraint not found', 404);
      return tx.creatorConstraint.findFirst({ where: { id, creatorId } });
    }, id);
  }

  async deleteConstraint(creatorId: string, id: string) {
    await this.mutate(creatorId, 'creator_context.constraint.delete', async (tx) => {
      const result = await tx.creatorConstraint.deleteMany({ where: { id, creatorId } });
      if (result.count !== 1) throw new AuthError('Constraint not found', 404);
    }, id);
  }

  async listPreferences(creatorId: string) {
    return this.db.creatorPreference.findMany({ where: { creatorId }, orderBy: [{ pinned: 'desc' }, { updatedAt: 'desc' }] });
  }

  async upsertPreference(creatorId: string, input: unknown) {
    const body = object(input);
    onlyAllowedFields(body, ['key', 'value', 'provenance', 'confidence', 'pinned'], 'preference');
    const key = text(body.key, 'key', 80, true)!;
    if (SECRET_KEY.test(key)) throw new AuthError('Credential-like preferences cannot be stored', 400);
    const source = provenance(body.provenance);
    return this.mutate(creatorId, 'creator_context.preference.upsert', (tx) => tx.creatorPreference.upsert({
      where: { creatorId_key: { creatorId, key } },
      create: { creatorId, key, value: json(body.value, 'value'), provenance: source, confidence: confidence(body.confidence, source), pinned: body.pinned === true },
      update: { value: json(body.value, 'value'), provenance: source, confidence: confidence(body.confidence, source), ...(typeof body.pinned === 'boolean' ? { pinned: body.pinned } : {}) },
    }), (record) => record.id);
  }

  async deletePreference(creatorId: string, id: string) {
    await this.mutate(creatorId, 'creator_context.preference.delete', async (tx) => {
      const result = await tx.creatorPreference.deleteMany({ where: { id, creatorId } });
      if (result.count !== 1) throw new AuthError('Preference not found', 404);
    }, id);
  }

  async listMemories(creatorId: string) {
    return this.db.creatorMemory.findMany({ where: { creatorId, archivedAt: null }, orderBy: [{ pinned: 'desc' }, { updatedAt: 'desc' }] });
  }

  async createMemory(creatorId: string, input: unknown) {
    const body = object(input);
    const content = text(body.content, 'content', 2000, true)!;
    safeMemory(content);
    const source = provenance(body.provenance);
    return this.mutate(creatorId, 'creator_context.memory.create', (tx) => tx.creatorMemory.create({ data: {
      creatorId,
      category: text(body.category, 'category', 64, true)!,
      content,
      provenance: source,
      confidence: confidence(body.confidence, source),
      pinned: body.pinned === true,
      expiresAt: date(body.expiresAt, 'expiresAt'),
    } }), (record) => record.id);
  }

  async updateMemory(creatorId: string, id: string, input: unknown) {
    const body = object(input);
    onlyAllowedFields(body, ['category', 'content', 'pinned', 'expiresAt', 'provenance', 'confidence'], 'memory');
    const data: Prisma.CreatorMemoryUpdateManyMutationInput = {};
    if ('category' in body) data.category = text(body.category, 'category', 64, true)!;
    if ('content' in body) {
      const content = text(body.content, 'content', 2000, true)!;
      safeMemory(content);
      data.content = content;
    }
    if ('pinned' in body) {
      if (typeof body.pinned !== 'boolean') throw new AuthError('pinned must be boolean', 400);
      data.pinned = body.pinned;
    }
    if ('expiresAt' in body) data.expiresAt = date(body.expiresAt, 'expiresAt');
    if ('provenance' in body || 'confidence' in body) {
      const source = provenance(body.provenance);
      data.provenance = source;
      data.confidence = confidence(body.confidence, source);
    }
    return this.mutate(creatorId, 'creator_context.memory.update', async (tx) => {
      const result = await tx.creatorMemory.updateMany({ where: { id, creatorId, archivedAt: null }, data });
      if (result.count !== 1) throw new AuthError('Memory not found', 404);
      return tx.creatorMemory.findFirst({ where: { id, creatorId } });
    }, id);
  }

  async deleteMemory(creatorId: string, id: string) {
    await this.mutate(creatorId, 'creator_context.memory.archive', async (tx) => {
      const result = await tx.creatorMemory.updateMany({ where: { id, creatorId, archivedAt: null }, data: { archivedAt: new Date() } });
      if (result.count !== 1) throw new AuthError('Memory not found', 404);
    }, id);
  }

  async buildContext(creatorId: string) {
    const now = new Date();
    const [profile, goals, constraints, preferences, memories] = await Promise.all([
      this.db.creatorProfile.findUnique({ where: { creatorId } }),
      this.db.creatorGoal.findMany({ where: { creatorId, status: 'ACTIVE' }, take: 20 }),
      this.db.creatorConstraint.findMany({ where: { creatorId, active: true }, take: 30, orderBy: [{ provenance: 'asc' }, { createdAt: 'asc' }] }),
      this.db.creatorPreference.findMany({ where: { creatorId }, take: 30, orderBy: [{ provenance: 'asc' }, { pinned: 'desc' }, { updatedAt: 'desc' }] }),
      this.db.creatorMemory.findMany({ where: { creatorId, archivedAt: null, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] }, take: 30, orderBy: [{ provenance: 'asc' }, { pinned: 'desc' }, { updatedAt: 'desc' }] }),
    ]);
    goals.sort((a, b) => (PRIORITY_ORDER[a.priority] ?? 9) - (PRIORITY_ORDER[b.priority] ?? 9) || a.sortOrder - b.sortOrder || a.createdAt.getTime() - b.createdAt.getTime());
    const warnings: string[] = [];
    const explicitValues = new Map<string, Set<string>>();
    for (const item of constraints.filter((constraint) => constraint.provenance === 'EXPLICIT')) {
      const values = explicitValues.get(item.category) ?? new Set<string>();
      values.add(JSON.stringify(item.value));
      explicitValues.set(item.category, values);
    }
    const conflictingCategories = [...explicitValues.entries()].filter(([, values]) => values.size > 1).map(([category]) => category);
    for (const category of conflictingCategories) warnings.push(`Contradictory explicit constraints exist for ${category}; ask the Creator before applying this constraint.`);
    for (const item of constraints.filter((constraint) => constraint.provenance === 'INFERRED')) {
      const explicit = explicitValues.get(item.category);
      if (explicit && !explicit.has(JSON.stringify(item.value))) {
        warnings.push(`An inferred ${item.category} constraint differs from an explicit Creator constraint and is superseded.`);
      }
    }
    return {
      version: 1 as const,
      creatorId,
      generatedAt: now.toISOString(),
      profile: profile ? {
        vision: profile.vision, mission: profile.mission, operatingPrinciples: profile.operatingPrinciples,
        preferredLanguage: profile.preferredLanguage, timezone: profile.timezone,
        costPosture: profile.costPosture, autonomyPreference: profile.autonomyPreference,
      } : null,
      activeGoals: goals,
      activeConstraints: constraints,
      selectedPreferences: preferences,
      selectedMemories: memories,
      precedence: 'EXPLICIT_CREATOR_INSTRUCTIONS_OVERRIDE_INFERRED_CONTEXT' as const,
      clarificationRequired: conflictingCategories.length > 0,
      warnings,
      limitations: ['Context is bounded and descriptive; it does not grant permissions or execute actions.', 'Inferred context must not override explicit Creator instructions.'],
    };
  }
}
