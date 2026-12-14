import { describe, expect, it } from 'vitest';
import { buildRepositoryInventory, isInventoryStale, type RepositoryTreeSource } from './repository-intelligence.js';

const commit = 'a'.repeat(40);
const tree = 'b'.repeat(40);

function source(overrides: Partial<RepositoryTreeSource> = {}): RepositoryTreeSource {
  return {
    getIdentity: async () => ({ repository: 'owner/encep', branch: 'main', commitSha: commit }),
    listTree: async () => ({
      treeSha: tree,
      entries: [
        { path: 'apps/orchestrator/src/index.ts', type: 'blob', sha: '1', size: 10 },
        { path: 'apps/orchestrator/src/index.test.ts', type: 'blob', sha: '2', size: 20 },
        { path: 'apps/web/src/app/api/voice/route.ts', type: 'blob', sha: '3', size: 30 },
        { path: '.github/workflows/ci.yml', type: 'blob', sha: '4', size: 40 },
        { path: 'apps/android/app/src/main/java/MainActivity.java', type: 'blob', sha: '5', size: 50 },
        { path: 'packages/shared/package.json', type: 'blob', sha: '6', size: 60 },
        { path: 'apps/orchestrator/package.json', type: 'blob', sha: '7', size: 70 },
        { path: '.env', type: 'blob', sha: '8', size: 80 },
        { path: '.env.local', type: 'blob', sha: '8a', size: 81 },
        { path: '.env.example', type: 'blob', sha: '8b', size: 82 },
        { path: 'config/credentials.json', type: 'blob', sha: '9', size: 90 },
        { path: 'README.md', type: 'blob', sha: 'a', size: 100 },
        { path: 'apps', type: 'tree', sha: 'b' },
      ],
    }),
    readFile: async (path) => path === 'apps/orchestrator/package.json'
      ? JSON.stringify({ name: '@encep/orchestrator', version: '0.1.0', scripts: { test: 'vitest' }, dependencies: { zod: '^3' }, devDependencies: { vitest: '^3' } })
      : path === 'packages/shared/package.json'
        ? JSON.stringify({ name: '@encep/shared', dependencies: {} })
        : undefined,
    ...overrides,
  };
}

describe('ECEP repository intelligence baseline', () => {
  it('builds a deterministic, traceable inventory from a repository tree', async () => {
    const inventory = await buildRepositoryInventory(source());
    expect(inventory.identity).toEqual({ repository: 'owner/encep', branch: 'main', commitSha: commit });
    expect(inventory.treeSha).toBe(tree);
    expect(inventory.totals.trackedFiles).toBe(9);
    expect(inventory.totals.tests).toBe(1);
    expect(inventory.totals.apiFiles).toBe(1);
    expect(inventory.totals.workflowFiles).toBe(1);
    expect(inventory.packages.map((item) => item.name)).toEqual(['@encep/orchestrator', '@encep/shared']);
    expect(inventory.packages[0].dependencies).toEqual(['zod']);
    expect(inventory.boundaries).toContain('apps/orchestrator');
    expect(inventory.boundaries).toContain('packages/shared');
    expect(inventory.fingerprint).toMatch(/^[a-f0-9]{64}$/);
    const repeated = await buildRepositoryInventory(source());
    expect(repeated.fingerprint).toBe(inventory.fingerprint);
  });

  it('never reads secret or credential paths', async () => {
    const readPaths: string[] = [];
    const base = source();
    const inventory = await buildRepositoryInventory({
      ...base,
      readFile: async (path, sha) => {
        readPaths.push(path);
        if (path === 'apps/orchestrator/package.json') {
          return JSON.stringify({
            name: '@encep/orchestrator',
            scripts: { test: 'echo PRIVATE_SCRIPT_VALUE' },
            customToken: 'PRIVATE_TOKEN_VALUE',
          });
        }
        return base.readFile(path, sha);
      },
    });
    expect(readPaths).toEqual(['apps/orchestrator/package.json', 'packages/shared/package.json']);
    expect(inventory.files.some((file) => file.path === '.env')).toBe(false);
    expect(inventory.files.some((file) => file.path === '.env.local')).toBe(false);
    expect(inventory.files.some((file) => file.path === '.env.example')).toBe(true);
    expect(inventory.files.some((file) => file.path.includes('credentials'))).toBe(false);
    expect(JSON.stringify(inventory)).not.toContain('PRIVATE_SCRIPT_VALUE');
    expect(JSON.stringify(inventory)).not.toContain('PRIVATE_TOKEN_VALUE');
  });

  it('marks inventory stale when branch, commit, repository, or tree changes', async () => {
    const inventory = await buildRepositoryInventory(source());
    const current = { repository: 'owner/encep', branch: 'main', commitSha: commit, treeSha: tree };
    expect(isInventoryStale(inventory, current)).toBe(false);
    expect(isInventoryStale(inventory, { ...current, branch: 'feature' })).toBe(true);
    expect(isInventoryStale(inventory, { ...current, commitSha: 'c'.repeat(40) })).toBe(true);
    expect(isInventoryStale(inventory, { ...current, treeSha: 'd'.repeat(40) })).toBe(true);
    expect(isInventoryStale(inventory, { ...current, repository: 'other/repo' })).toBe(true);
  });

  it('rejects unsafe paths and incomplete repository identity', async () => {
    await expect(buildRepositoryInventory(source({
      getIdentity: async () => ({ repository: 'owner/encep', branch: 'main', commitSha: 'not-a-sha' }),
    }))).rejects.toThrow(/identity/);
    await expect(buildRepositoryInventory(source({
      listTree: async () => ({ treeSha: tree, entries: [{ path: '../outside', type: 'blob', sha: 'x' }] }),
    }))).rejects.toThrow(/unsafe path/);
  });

  it('rejects malformed package manifests instead of silently omitting them', async () => {
    await expect(buildRepositoryInventory(source({
      readFile: async (path) => path.endsWith('package.json') ? '{invalid' : undefined,
    }))).rejects.toThrow(/Invalid package manifest/);
  });
});
