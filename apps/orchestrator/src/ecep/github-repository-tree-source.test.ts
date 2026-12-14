import { Buffer } from 'node:buffer';
import { describe, expect, it } from 'vitest';
import { GitHubRepositoryTreeSource } from './github-repository-tree-source.js';
import { buildRepositoryInventory } from './repository-intelligence.js';

const commitSha = 'a'.repeat(40);
const treeSha = 'b'.repeat(40);

function fakeRequest(options: { truncated?: boolean; branchSha?: string } = {}) {
  const calls: string[] = [];
  const request = async (url: string) => {
    calls.push(url);
    let payload: unknown;
    if (url.endsWith('/commits/main') || url.endsWith('/commits/feature/branch')) payload = { sha: options.branchSha ?? commitSha };
    else if (url.endsWith(`/git/commits/${commitSha}`)) payload = { tree: { sha: treeSha } };
    else if (url.endsWith(`/git/trees/${treeSha}?recursive=1`)) payload = {
      sha: treeSha,
      truncated: options.truncated ?? false,
      tree: [
        { path: 'package.json', type: 'blob', sha: 'c'.repeat(40), size: 20 },
        { path: '.env', type: 'blob', sha: 'd'.repeat(40), size: 10 },
      ],
    };
    else if (url.includes('/contents/package.json?ref=')) payload = {
      type: 'file',
      encoding: 'base64',
      content: Buffer.from(JSON.stringify({ name: 'sample', dependencies: { zod: '^3' } })).toString('base64'),
    };
    else throw new Error(`Unexpected GitHub API request: ${url}`);
    return { ok: true, status: 200, json: async () => payload };
  };
  return { request, calls };
}

describe('GitHub repository tree source', () => {
  it('reproduces an inventory from an exact real-repository commit contract', async () => {
    const fake = fakeRequest();
    const source = new GitHubRepositoryTreeSource({
      repository: 'owner/repo',
      branch: 'main',
      expectedCommitSha: commitSha,
      request: fake.request,
    });
    const inventory = await buildRepositoryInventory(source);
    expect(inventory.identity.commitSha).toBe(commitSha);
    expect(inventory.treeSha).toBe(treeSha);
    expect(inventory.totals.trackedFiles).toBe(1);
    expect(inventory.packages[0].name).toBe('sample');
    expect(fake.calls.some((url) => url.includes('/contents/.env'))).toBe(false);
  });

  it('keeps the event commit pinned even if the branch advances during CI', async () => {
    const fake = fakeRequest({ branchSha: 'f'.repeat(40) });
    const source = new GitHubRepositoryTreeSource({
      repository: 'owner/repo',
      branch: 'feature/branch',
      expectedCommitSha: commitSha,
      request: fake.request,
    });
    const inventory = await buildRepositoryInventory(source);
    expect(inventory.identity.commitSha).toBe(commitSha);
    expect(fake.calls.some((url) => url.includes('/commits/feature/branch'))).toBe(false);
  });

  it('resolves a mutable branch only when no expected commit is supplied', async () => {
    const fake = fakeRequest({ branchSha: 'f'.repeat(40) });
    const source = new GitHubRepositoryTreeSource({
      repository: 'owner/repo',
      branch: 'feature/branch',
      request: fake.request,
    });
    const identity = await source.getIdentity();
    expect(identity.commitSha).toBe('f'.repeat(40));
    expect(fake.calls.some((url) => url.includes('/commits/feature/branch'))).toBe(true);
  });

  it('rejects truncated GitHub tree responses', async () => {
    const fake = fakeRequest({ truncated: true });
    const source = new GitHubRepositoryTreeSource({
      repository: 'owner/repo',
      branch: 'main',
      request: fake.request,
    });
    await expect(source.listTree(commitSha)).rejects.toThrow(/truncated/);
  });

  it('refuses to read arbitrary repository files', async () => {
    const fake = fakeRequest();
    const source = new GitHubRepositoryTreeSource({
      repository: 'owner/repo',
      branch: 'main',
      request: fake.request,
    });
    await expect(source.readFile('.env', commitSha)).rejects.toThrow(/only package.json/);
    expect(fake.calls).toEqual([]);
  });
});
