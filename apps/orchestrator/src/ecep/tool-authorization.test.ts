import { describe, expect, it, vi } from 'vitest';
import {
  ToolPrincipalResolver,
  type ActiveWorkspaceGrant,
  type WorkspaceGrantReader,
} from './tool-authorization.js';

const owner = { actorId: 'owner-1', actorKind: 'project_owner' as const };

function setup(grant: ActiveWorkspaceGrant | null) {
  const findActiveGrant = vi.fn<WorkspaceGrantReader['findActiveGrant']>(async () => grant);
  const resolver = new ToolPrincipalResolver({ findActiveGrant });
  return { resolver, findActiveGrant };
}

describe('ToolPrincipalResolver', () => {
  it('derives workspace and capabilities only from a persisted grant', async () => {
    const { resolver, findActiveGrant } = setup({
      ownerIdentityId: 'owner-1',
      workspaceId: 'project-1',
      capabilities: ['filesystem.read', 'process.execute', 'filesystem.read'],
    });
    const principal = await resolver.resolve(owner, 'project-1', new Date('2026-12-14T00:00:00Z'));
    expect(findActiveGrant).toHaveBeenCalledWith('owner-1', 'project-1', expect.any(Date));
    expect(principal).toEqual({
      subjectId: 'owner-1',
      workspaceIds: ['project-1'],
      capabilities: ['filesystem.read', 'process.execute'],
    });
    expect(Object.isFrozen(principal.workspaceIds)).toBe(true);
    expect(Object.isFrozen(principal.capabilities)).toBe(true);
  });

  it('rejects missing, legacy, and non-owner principals', async () => {
    const { resolver, findActiveGrant } = setup(null);
    await expect(resolver.resolve(null, 'project-1')).rejects.toThrow(/verified project-owner/);
    await expect(resolver.resolve({ actorId: 'legacy', actorKind: 'legacy' } as unknown as typeof owner, 'project-1'))
      .rejects.toThrow(/verified project-owner/);
    expect(findActiveGrant).not.toHaveBeenCalled();
  });

  it('rejects missing workspace grants and mismatched grant provenance', async () => {
    const missing = setup(null);
    await expect(missing.resolver.resolve(owner, 'project-1')).rejects.toThrow(/No active tool grant/);

    const mismatched = setup({
      ownerIdentityId: 'another-owner',
      workspaceId: 'project-1',
      capabilities: ['filesystem.read'],
    });
    await expect(mismatched.resolver.resolve(owner, 'project-1')).rejects.toThrow(/No active tool grant/);
  });

  it('fails closed when persisted grants contain no capabilities', async () => {
    const { resolver } = setup({
      ownerIdentityId: 'owner-1',
      workspaceId: 'project-1',
      capabilities: [],
    });
    await expect(resolver.resolve(owner, 'project-1')).rejects.toThrow(/unsupported capability/);
  });

  it('fails closed when persisted grants contain unknown capabilities', async () => {
    const { resolver } = setup({
      ownerIdentityId: 'owner-1',
      workspaceId: 'project-1',
      capabilities: ['process.root'],
    });
    await expect(resolver.resolve(owner, 'project-1')).rejects.toThrow(/unsupported capability/);
  });

  it('rejects blank identifiers', async () => {
    const { resolver, findActiveGrant } = setup(null);
    await expect(resolver.resolve(owner, ' ')).rejects.toThrow(/Workspace ID/);
    await expect(resolver.resolve({ actorId: ' ', actorKind: 'project_owner' }, 'project-1'))
      .rejects.toThrow(/verified project-owner/);
    expect(findActiveGrant).not.toHaveBeenCalled();
  });
});
