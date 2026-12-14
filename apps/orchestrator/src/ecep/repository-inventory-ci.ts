import { writeFile } from 'node:fs/promises';
import { GitHubRepositoryTreeSource } from './github-repository-tree-source.js';
import { buildRepositoryInventory } from './repository-intelligence.js';

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
}

const repository = required('ECEP_REPOSITORY');
const branch = required('ECEP_BRANCH');
const commitSha = required('ECEP_COMMIT_SHA');
const [owner, name] = repository.split('/');
if (!owner || !name) throw new Error('ECEP_REPOSITORY must use owner/name format');

const source = new GitHubRepositoryTreeSource({
  repository,
  branch,
  expectedCommitSha: commitSha,
  token: process.env.GITHUB_TOKEN,
});
const inventory = await buildRepositoryInventory(source);

if (inventory.identity.commitSha !== commitSha) {
  throw new Error('Inventory provenance does not match the requested commit');
}
if (inventory.totals.trackedFiles === 0 || inventory.fingerprint.length !== 64) {
  throw new Error('Repository inventory is empty or has an invalid fingerprint');
}

await writeFile('ecep-inventory.json', JSON.stringify(inventory, null, 2), { flag: 'wx' });

console.log(JSON.stringify({
  repository: inventory.identity.repository,
  branch: inventory.identity.branch,
  commitSha: inventory.identity.commitSha,
  treeSha: inventory.treeSha,
  trackedFiles: inventory.totals.trackedFiles,
  areas: inventory.totals.areas,
  languages: inventory.totals.languages,
  packageCount: inventory.packages.length,
  fingerprint: inventory.fingerprint,
}, null, 2));
