import { describe, expect, it, vi } from 'vitest';
import { OwnerLifecycleAuthorizer } from './owner-lifecycle-authorizer.js';
import type { OwnerIdentityStatusReader } from '../ports/owner-session.js';

describe('OwnerLifecycleAuthorizer', () => {
  it('rejects principals that are not project owners without querying persistence', async () => {
    const reader: OwnerIdentityStatusReader = { isActiveOwnerIdentity: vi.fn(async () => true) };
    const authorizer = new OwnerLifecycleAuthorizer(reader);

    await expect(authorizer.isProjectOwner({ actorId: 'owner-1', actorKind: 'contributor' })).resolves.toBe(false);
    await expect(authorizer.isProjectOwner({ actorId: '', actorKind: 'project_owner' })).resolves.toBe(false);
    expect(reader.isActiveOwnerIdentity).not.toHaveBeenCalled();
  });

  it('delegates active-identity verification to the persistence port', async () => {
    const reader: OwnerIdentityStatusReader = { isActiveOwnerIdentity: vi.fn(async (id) => id === 'active-owner') };
    const authorizer = new OwnerLifecycleAuthorizer(reader);

    await expect(authorizer.isProjectOwner({ actorId: 'active-owner', actorKind: 'project_owner' })).resolves.toBe(true);
    await expect(authorizer.isProjectOwner({ actorId: 'revoked-owner', actorKind: 'project_owner' })).resolves.toBe(false);
    expect(reader.isActiveOwnerIdentity).toHaveBeenNthCalledWith(1, 'active-owner');
    expect(reader.isActiveOwnerIdentity).toHaveBeenNthCalledWith(2, 'revoked-owner');
  });

  it('propagates persistence failures instead of granting authorization', async () => {
    const reader: OwnerIdentityStatusReader = { isActiveOwnerIdentity: vi.fn(async () => { throw new Error('database unavailable'); }) };
    const authorizer = new OwnerLifecycleAuthorizer(reader);

    await expect(authorizer.isProjectOwner({ actorId: 'owner-1', actorKind: 'project_owner' })).rejects.toThrow('database unavailable');
  });
});
