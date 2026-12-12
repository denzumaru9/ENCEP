import type { IncomingMessage, ServerResponse } from 'node:http';
import { MultidisciplinaryReasoner } from '../engine/multidisciplinary-reasoner.js';
import type { PrismaClient } from '@prisma/client';
import { AuthError, CreatorAuthService } from '../security/creator-auth-service.js';
import { CreatorIntelligenceService } from './creator-intelligence-service.js';
import { KnowledgeService } from './knowledge-service.js';
import { KnowledgeResearchAssembler } from './knowledge-research-assembler.js';
import { ProviderConnectionService } from './provider-connection-service.js';
import { OpportunityService } from './opportunity-service.js';
import { ProductServiceBlueprintService } from './product-service-blueprint-service.js';

const MAX_BODY_BYTES = 16 * 1024;
function send(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}
async function readBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > MAX_BODY_BYTES) throw new AuthError('Request body is too large', 413);
    chunks.push(buffer);
  }
  if (!chunks.length) return {};
  try {
    const value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid object');
    return value as Record<string, unknown>;
  } catch {
    throw new AuthError('Request body must be a JSON object', 400);
  }
}
function bearer(req: IncomingMessage): string {
  const value = req.headers.authorization ?? '';
  return value.startsWith('Bearer ') ? value.slice(7) : '';
}

export function createCreatorIntelligenceHandler(
  _db: PrismaClient,
  auth: CreatorAuthService,
  intelligence: CreatorIntelligenceService,
  knowledge?: KnowledgeService,
  providerConnections?: ProviderConnectionService,
  opportunities?: OpportunityService,
  productBlueprints?: ProductServiceBlueprintService,
) {
  const multidisciplinaryReasoner = new MultidisciplinaryReasoner();
  const researchAssembler = new KnowledgeResearchAssembler();
  return async (req: IncomingMessage, res: ServerResponse): Promise<boolean> => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (!url.pathname.startsWith('/creator/')) return false;
    const origin = req.headers.origin;
    const production = process.env.NODE_ENV === 'production';
    const localOrigin = !production && (origin === 'http://localhost:3000' || origin === 'http://localhost:3001');
    const codespacesOrigin = !production && Boolean(origin && /^https:\/\/[^/]+\.app\.github\.dev$/.test(origin));
    const allowed = !origin || origin === process.env.AICOMP_WEB_ORIGIN || localOrigin || codespacesOrigin;
    if (!allowed) { send(res, 403, { error: 'Origin is not allowed' }); return true; }
    if (origin) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Vary', 'Origin');
    }
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, Idempotency-Key');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, PUT, DELETE, OPTIONS');
    if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return true; }
    if (production && req.method !== 'GET' && !origin) {
      send(res, 403, { error: 'Origin header is required for production mutations' });
      return true;
    }

    try {
      const identity = await auth.authenticate(bearer(req));
      const method = req.method ?? 'GET';
      const path = url.pathname;
      const isRead = method === 'GET';
      const isOpportunityRoute = path === '/creator/opportunities'
        || /^\/creator\/opportunities\/[^/]+(?:\/review)?$/.test(path)
        || path === '/creator/opportunities/compare';
      const opportunityMutation = (path === '/creator/opportunities' && method === 'POST')
        || (/^\/creator\/opportunities\/[^/]+\/review$/.test(path) && method === 'PATCH')
        || (/^\/creator\/opportunities\/[^/]+$/.test(path) && method === 'DELETE');
      const blueprintMutation = (path === '/creator/product-service-blueprints' && method === 'POST')
        || (/^\/creator\/product-service-blueprints\/[^/]+\/review$/.test(path) && method === 'PATCH')
        || (/^\/creator\/opportunities\/[^/]+\/product-service-blueprints$/.test(path) && method === 'POST');
      const isBlueprintRoute = path === '/creator/product-service-blueprints'
        || /^\/creator\/product-service-blueprints\/[^/]+(?:\/review)?$/.test(path)
        || /^\/creator\/opportunities\/[^/]+\/product-service-blueprints$/.test(path);
      if (isBlueprintRoute) {
        await auth.requirePermission(
          identity.creatorId,
          'product_service_blueprint',
          isRead ? 'read' : 'manage',
        );
      } else if (isOpportunityRoute) {
        await auth.requirePermission(identity.creatorId, 'opportunity', isRead ? 'read' : 'manage');
      } else if (!path.startsWith('/creator/integrations/')) {
        await auth.requirePermission(identity.creatorId, 'creator_context', isRead ? 'read' : 'manage');
      }
      if (opportunityMutation || blueprintMutation) await auth.assertNotEmergencyStopped(identity.creatorId);

      if (path === '/creator/product-service-blueprints' && method === 'GET') {
        if (!productBlueprints) throw new AuthError('Product blueprint service unavailable', 503);
        send(res, 200, { blueprints: await productBlueprints.list(identity.creatorId, Number(url.searchParams.get('limit') ?? 20)) });
        return true;
      }
      const blueprintReview = path.match(/^\/creator\/product-service-blueprints\/([^/]+)\/review$/);
      if (blueprintReview && method === 'PATCH') {
        if (!productBlueprints) throw new AuthError('Product blueprint service unavailable', 503);
        send(res, 200, { blueprint: await productBlueprints.review(identity.creatorId, decodeURIComponent(blueprintReview[1]!), await readBody(req)) });
        return true;
      }
      const opportunityBlueprints = path.match(/^\/creator\/opportunities\/([^/]+)\/product-service-blueprints$/);
      if (opportunityBlueprints && method === 'POST') {
        if (!productBlueprints) throw new AuthError('Product blueprint service unavailable', 503);
        send(res, 201, { blueprint: await productBlueprints.create(identity.creatorId, decodeURIComponent(opportunityBlueprints[1]!), await readBody(req)) });
        return true;
      }
      const blueprint = path.match(/^\/creator\/product-service-blueprints\/([^/]+)$/);
      if (blueprint && method === 'GET') {
        if (!productBlueprints) throw new AuthError('Product blueprint service unavailable', 503);
        send(res, 200, { blueprint: await productBlueprints.get(identity.creatorId, decodeURIComponent(blueprint[1]!)) });
        return true;
      }

      if (path === '/creator/opportunities' && method === 'GET') {
        if (!opportunities) throw new AuthError('Opportunity service unavailable', 503);
        send(res, 200, { opportunities: await opportunities.list(identity.creatorId, Number(url.searchParams.get('limit') ?? 20)) });
        return true;
      }
      if (path === '/creator/opportunities/compare' && method === 'GET') {
        if (!opportunities) throw new AuthError('Opportunity service unavailable', 503);
        const rawIds = url.searchParams.get('ids') ?? '';
        send(res, 200, { opportunities: await opportunities.compare(identity.creatorId, rawIds.split(',').filter(Boolean)) });
        return true;
      }
      if (path === '/creator/opportunities' && method === 'POST') {
        if (!opportunities) throw new AuthError('Opportunity service unavailable', 503);
        send(res, 201, { opportunity: await opportunities.create(identity.creatorId, await readBody(req)) });
        return true;
      }
      const opportunityReview = path.match(/^\/creator\/opportunities\/([^/]+)\/review$/);
      if (opportunityReview && method === 'PATCH') {
        if (!opportunities) throw new AuthError('Opportunity service unavailable', 503);
        send(res, 200, { opportunity: await opportunities.review(identity.creatorId, decodeURIComponent(opportunityReview[1]!), await readBody(req)) });
        return true;
      }
      const opportunity = path.match(/^\/creator\/opportunities\/([^/]+)$/);
      if (opportunity && method === 'GET') {
        if (!opportunities) throw new AuthError('Opportunity service unavailable', 503);
        send(res, 200, { opportunity: await opportunities.get(identity.creatorId, decodeURIComponent(opportunity[1]!)) });
        return true;
      }
      if (opportunity && method === 'DELETE') {
        if (!opportunities) throw new AuthError('Opportunity service unavailable', 503);
        await opportunities.delete(identity.creatorId, decodeURIComponent(opportunity[1]!));
        send(res, 200, { ok: true });
        return true;
      }

      if (path === '/creator/profile' && method === 'GET') {
        send(res, 200, { profile: await intelligence.getProfile(identity.creatorId) });
        return true;
      }
      if (path === '/creator/profile' && method === 'PUT') {
        send(res, 200, { profile: await intelligence.updateProfile(identity.creatorId, await readBody(req)) });
        return true;
      }
      if (path === '/creator/goals' && method === 'GET') {
        send(res, 200, { goals: await intelligence.listGoals(identity.creatorId) });
        return true;
      }
      if (path === '/creator/goals' && method === 'POST') {
        send(res, 201, { goal: await intelligence.createGoal(identity.creatorId, await readBody(req)) });
        return true;
      }
      const goal = path.match(/^\/creator\/goals\/([^/]+)$/);
      if (goal && method === 'PATCH') {
        send(res, 200, { goal: await intelligence.updateGoal(identity.creatorId, decodeURIComponent(goal[1]!), await readBody(req)) });
        return true;
      }
      if (goal && method === 'DELETE') {
        await intelligence.deleteGoal(identity.creatorId, decodeURIComponent(goal[1]!));
        send(res, 200, { ok: true });
        return true;
      }
      if (path === '/creator/constraints' && method === 'GET') {
        send(res, 200, { constraints: await intelligence.listConstraints(identity.creatorId) });
        return true;
      }
      if (path === '/creator/constraints' && method === 'POST') {
        send(res, 201, { constraint: await intelligence.createConstraint(identity.creatorId, await readBody(req)) });
        return true;
      }
      const constraint = path.match(/^\/creator\/constraints\/([^/]+)$/);
      if (constraint && method === 'PATCH') {
        send(res, 200, { constraint: await intelligence.updateConstraint(identity.creatorId, decodeURIComponent(constraint[1]!), await readBody(req)) });
        return true;
      }
      if (constraint && method === 'DELETE') {
        await intelligence.deleteConstraint(identity.creatorId, decodeURIComponent(constraint[1]!));
        send(res, 200, { ok: true });
        return true;
      }
      if (path === '/creator/preferences' && method === 'GET') {
        send(res, 200, { preferences: await intelligence.listPreferences(identity.creatorId) });
        return true;
      }
      if (path === '/creator/preferences' && method === 'POST') {
        send(res, 200, { preference: await intelligence.upsertPreference(identity.creatorId, await readBody(req)) });
        return true;
      }
      const preference = path.match(/^\/creator\/preferences\/([^/]+)$/);
      if (preference && method === 'DELETE') {
        await intelligence.deletePreference(identity.creatorId, decodeURIComponent(preference[1]!));
        send(res, 200, { ok: true });
        return true;
      }
      if (path === '/creator/memories' && method === 'GET') {
        send(res, 200, { memories: await intelligence.listMemories(identity.creatorId) });
        return true;
      }
      if (path === '/creator/memories' && method === 'POST') {
        send(res, 201, { memory: await intelligence.createMemory(identity.creatorId, await readBody(req)) });
        return true;
      }
      const memory = path.match(/^\/creator\/memories\/([^/]+)$/);
      if (memory && method === 'PATCH') {
        send(res, 200, { memory: await intelligence.updateMemory(identity.creatorId, decodeURIComponent(memory[1]!), await readBody(req)) });
        return true;
      }
      if (memory && method === 'DELETE') {
        await intelligence.deleteMemory(identity.creatorId, decodeURIComponent(memory[1]!));
        send(res, 200, { ok: true });
        return true;
      }
      if (path === '/creator/context' && method === 'GET') {
        send(res, 200, { context: await intelligence.buildContext(identity.creatorId) });
        return true;
      }

      if (path === '/creator/knowledge' && method === 'POST') {
        if (!knowledge) throw new AuthError('Knowledge service unavailable', 503);
        const key = req.headers['idempotency-key'];
        if (typeof key !== 'string') throw new AuthError('Idempotency-Key header is required', 400);
        const result = await knowledge.createTextRecord(identity.creatorId, await readBody(req), key);
        send(res, result.replayed ? 200 : 201, result);
        return true;
      }
      if (path === '/creator/knowledge' && method === 'GET') {
        if (!knowledge) throw new AuthError('Knowledge service unavailable', 503);
        send(res, 200, { records: await knowledge.listRecords(identity.creatorId, Number(url.searchParams.get('limit') ?? 20)) });
        return true;
      }
      if (path === '/creator/knowledge/search' && method === 'GET') {
        if (!knowledge) throw new AuthError('Knowledge service unavailable', 503);
        send(res, 200, await knowledge.search(identity.creatorId, url.searchParams.get('q'), url.searchParams.get('limit') ?? undefined));
        return true;
      }
      if (path === '/creator/knowledge/research' && method === 'GET') {
        if (!knowledge) throw new AuthError('Knowledge service unavailable', 503);
        const search = await knowledge.search(
          identity.creatorId,
          url.searchParams.get('q'),
          url.searchParams.get('limit') ?? undefined,
        );
        const assessment = multidisciplinaryReasoner.analyze(search.query);
        const assembly = researchAssembler.assemble(assessment, search.results);
        send(res, 200, { query: search.query, ...assembly });
        return true;
      }
      if (path === '/creator/knowledge/sources' && method === 'GET') {
        if (!knowledge) throw new AuthError('Knowledge service unavailable', 503);
        send(res, 200, { sources: await knowledge.listSources(identity.creatorId, Number(url.searchParams.get('limit') ?? 20)) });
        return true;
      }
      const knowledgeSourcePolicy = path.match(/^\/creator\/knowledge\/sources\/([^/]+)\/policy$/);
      if (knowledgeSourcePolicy && method === 'PATCH') {
        if (!knowledge) throw new AuthError('Knowledge service unavailable', 503);
        const body = await readBody(req);
        send(res, 200, { source: await knowledge.updateSourcePolicy(identity.creatorId, decodeURIComponent(knowledgeSourcePolicy[1]!), body.policyState) });
        return true;
      }
      const knowledgeSource = path.match(/^\/creator\/knowledge\/sources\/([^/]+)$/);
      if (knowledgeSource && method === 'DELETE') {
        if (!knowledge) throw new AuthError('Knowledge service unavailable', 503);
        await knowledge.deleteSource(identity.creatorId, decodeURIComponent(knowledgeSource[1]!));
        send(res, 200, { ok: true });
        return true;
      }
      const knowledgeRecord = path.match(/^\/creator\/knowledge\/records\/([^/]+)$/);
      if (knowledgeRecord && method === 'DELETE') {
        if (!knowledge) throw new AuthError('Knowledge service unavailable', 503);
        await knowledge.deleteRecord(identity.creatorId, decodeURIComponent(knowledgeRecord[1]!));
        send(res, 200, { ok: true });
        return true;
      }

      if (path === '/creator/integrations/connections' && method === 'GET') {
        if (!providerConnections) throw new AuthError('Provider connection service unavailable', 503);
        await auth.requirePermission(identity.creatorId, 'integration', 'read');
        send(res, 200, { connections: await providerConnections.list(identity.creatorId) });
        return true;
      }
      if (path === '/creator/integrations/connections' && method === 'POST') {
        if (!providerConnections) throw new AuthError('Provider connection service unavailable', 503);
        await auth.requirePermission(identity.creatorId, 'integration', 'manage');
        send(res, 201, { connection: await providerConnections.create(identity.creatorId, await readBody(req)) });
        return true;
      }
      const providerConnection = path.match(/^\/creator\/integrations\/connections\/([^/]+)$/);
      if (providerConnection && method === 'PATCH') {
        if (!providerConnections) throw new AuthError('Provider connection service unavailable', 503);
        await auth.requirePermission(identity.creatorId, 'integration', 'manage');
        const body = await readBody(req);
        if (Object.keys(body).length !== 1 || !['paused', 'expired'].includes(String(body.status))) {
          throw new AuthError('status must be paused or expired; provider verification is required before connection', 400);
        }
        send(res, 200, { connection: await providerConnections.transition(
          identity.creatorId, decodeURIComponent(providerConnection[1]!), body.status as 'paused' | 'expired',
        ) });
        return true;
      }
      if (providerConnection && method === 'DELETE') {
        if (!providerConnections) throw new AuthError('Provider connection service unavailable', 503);
        await auth.requirePermission(identity.creatorId, 'integration', 'manage');
        send(res, 200, { connection: await providerConnections.revoke(identity.creatorId, decodeURIComponent(providerConnection[1]!)) });
        return true;
      }

      send(res, 404, { error: 'Creator intelligence route not found' });
      return true;
    } catch (error) {
      const status = error instanceof AuthError ? error.statusCode : 500;
      const message = error instanceof AuthError ? error.message : 'Creator intelligence service unavailable';
      if (status >= 500) console.error('[Creator Intelligence] Request failed:', error);
      send(res, status, { error: message });
      return true;
    }
  };
}
