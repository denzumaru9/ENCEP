import { createHash } from 'node:crypto';

export interface RepositoryIdentity {
  repository: string;
  branch: string;
  commitSha: string;
}

export interface RepositoryTreeEntry {
  path: string;
  type: 'blob' | 'tree' | 'commit';
  sha: string;
  size?: number;
}

export interface RepositoryTreeSnapshot {
  treeSha: string;
  entries: RepositoryTreeEntry[];
}

export interface RepositoryTreeSource {
  getIdentity(): Promise<RepositoryIdentity>;
  listTree(commitSha: string): Promise<RepositoryTreeSnapshot>;
  readFile(path: string, commitSha: string): Promise<string | undefined>;
}

export type RepositoryArea = 'android' | 'orchestrator' | 'web' | 'shared' | 'docs' | 'workflow' | 'config' | 'other';
export type RepositoryFileKind = 'source' | 'test' | 'api' | 'workflow' | 'config' | 'documentation' | 'asset' | 'other';

export interface RepositoryFileRecord {
  path: string;
  sha: string;
  size?: number;
  area: RepositoryArea;
  kind: RepositoryFileKind;
  language: string;
  entryPoint: boolean;
}

export interface PackageRecord {
  path: string;
  name: string;
  version?: string;
  packageManager?: string;
  scripts: string[];
  dependencies: string[];
  devDependencies: string[];
}

export interface RepositoryInventory {
  schemaVersion: 1;
  identity: RepositoryIdentity;
  treeSha: string;
  generatedAt: string;
  fingerprint: string;
  totals: {
    trackedFiles: number;
    areas: Record<RepositoryArea, number>;
    languages: Record<string, number>;
    tests: number;
    apiFiles: number;
    workflowFiles: number;
    configFiles: number;
  };
  files: RepositoryFileRecord[];
  packages: PackageRecord[];
  boundaries: string[];
}

const AREAS: RepositoryArea[] = ['android', 'orchestrator', 'web', 'shared', 'docs', 'workflow', 'config', 'other'];
const SECRET_PATH = /(^|\/)(\.env(?:\.(?!example(?:\.|$)|sample(?:\.|$)|template(?:\.|$))[^/]*)?|secrets?(?:[._-][^/]*)?|credentials?(?:[._-][^/]*)?|id_rsa(?:\.pub)?|\.npmrc|\.pypirc|\.netrc)(?:\/|$)|\.(?:pem|key|p12|pfx|jks|keystore)$/i;
const MANIFEST_PATH = /(^|\/)(package\.json|pnpm-workspace\.yaml|build\.gradle(?:\.kts)?|settings\.gradle(?:\.kts)?|Cargo\.toml|pyproject\.toml)$/;

function safePath(path: string): string {
  const normalized = path.replace(/\\/g, '/');
  if (!normalized || normalized.startsWith('/') || normalized.split('/').some((part) => part === '..' || part === '.')) {
    throw new Error('Repository tree contains an unsafe path');
  }
  return normalized;
}

function areaFor(path: string): RepositoryArea {
  if (path.startsWith('.github/workflows/')) return 'workflow';
  if (path.startsWith('apps/android/')) return 'android';
  if (path.startsWith('apps/orchestrator/')) return 'orchestrator';
  if (path.startsWith('apps/web/')) return 'web';
  if (path.startsWith('packages/shared/')) return 'shared';
  if (path.startsWith('docs/')) return 'docs';
  if (/^(?:\.github\/|[^/]+\.(?:json|ya?ml|toml|gradle|properties))$/i.test(path)) return 'config';
  return 'other';
}

function languageFor(path: string): string {
  const extension = path.split('.').pop()?.toLowerCase() ?? '';
  const languages: Record<string, string> = {
    ts: 'TypeScript', tsx: 'TypeScript', js: 'JavaScript', jsx: 'JavaScript',
    java: 'Java', kt: 'Kotlin', json: 'JSON', yml: 'YAML', yaml: 'YAML',
    md: 'Markdown', txt: 'Text', gradle: 'Gradle', kts: 'Kotlin DSL',
    sql: 'SQL', prisma: 'Prisma', css: 'CSS', scss: 'SCSS', sh: 'Shell',
    xml: 'XML', toml: 'TOML', properties: 'Properties', lock: 'Lockfile',
  };
  return languages[extension] ?? (path.includes('.') ? 'Other' : 'Extensionless');
}

function kindFor(path: string): RepositoryFileKind {
  if (/\.test\.[^.]+$|\.spec\.[^.]+$/i.test(path) || /(^|\/)(test|tests|__tests__)\//i.test(path)) return 'test';
  if (/\/api\//.test(path) || /(^|\/)route\.[^.]+$/.test(path)) return 'api';
  if (path.startsWith('.github/workflows/')) return 'workflow';
  if (MANIFEST_PATH.test(path) || /(?:^|\/)(?:tsconfig[^/]*\.json|.*\.config\.[^.]+|Dockerfile|\.gitignore)$/.test(path)) return 'config';
  if (/\.(?:md|mdx|txt)$/i.test(path)) return 'documentation';
  if (/\.(?:png|jpe?g|webp|svg|ico|ttf|woff2?)$/i.test(path)) return 'asset';
  if (/\.(?:ts|tsx|js|jsx|java|kt|py|go|rs|sh|sql|prisma)$/i.test(path)) return 'source';
  return 'other';
}

function isEntryPoint(path: string): boolean {
  return /(^|\/)(?:index|main|app)\.(?:ts|tsx|js|jsx|java|kt)$/.test(path)
    || /(^|\/)MainActivity\.java$/.test(path)
    || /(^|\/)route\.(?:ts|tsx)$/.test(path)
    || /(^|\/)page\.(?:ts|tsx)$/.test(path);
}

function packageBoundary(path: string): string {
  const parts = path.split('/');
  return parts.length > 1 && (parts[0] === 'apps' || parts[0] === 'packages')
    ? parts.slice(0, 2).join('/')
    : '.';
}

function parsePackage(path: string, content: string): PackageRecord {
  let value: unknown;
  try {
    value = JSON.parse(content);
  } catch {
    throw new Error(`Invalid package manifest: ${path}`);
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`Invalid package manifest: ${path}`);
  const manifest = value as Record<string, unknown>;
  const names = (field: string): string[] => {
    const raw = manifest[field];
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return [];
    return Object.keys(raw as Record<string, unknown>).sort();
  };
  return {
    path,
    name: typeof manifest.name === 'string' ? manifest.name : path,
    ...(typeof manifest.version === 'string' ? { version: manifest.version } : {}),
    ...(typeof manifest.packageManager === 'string' ? { packageManager: manifest.packageManager } : {}),
    scripts: manifest.scripts && typeof manifest.scripts === 'object'
      ? Object.keys(manifest.scripts as Record<string, unknown>).sort() : [],
    dependencies: names('dependencies'),
    devDependencies: names('devDependencies'),
  };
}

function sha256(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

export async function buildRepositoryInventory(source: RepositoryTreeSource): Promise<RepositoryInventory> {
  const identity = await source.getIdentity();
  if (!identity.repository.trim() || !identity.branch.trim() || !/^[a-f0-9]{40}$/i.test(identity.commitSha)) {
    throw new Error('Repository identity must include repository, branch, and a full commit SHA');
  }

  const snapshot = await source.listTree(identity.commitSha);
  if (!/^[a-f0-9]{40}$/i.test(snapshot.treeSha)) throw new Error('Repository tree SHA is invalid');

  const entries = snapshot.entries
    .filter((entry) => entry.type === 'blob')
    .map((entry) => ({ ...entry, path: safePath(entry.path) }))
    .filter((entry) => !SECRET_PATH.test(entry.path))
    .sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);

  const files: RepositoryFileRecord[] = entries.map((entry) => ({
    path: entry.path,
    sha: entry.sha,
    ...(typeof entry.size === 'number' ? { size: entry.size } : {}),
    area: areaFor(entry.path),
    kind: kindFor(entry.path),
    language: languageFor(entry.path),
    entryPoint: isEntryPoint(entry.path),
  }));

  const packages: PackageRecord[] = [];
  for (const entry of entries) {
    if (!MANIFEST_PATH.test(entry.path) || !entry.path.endsWith('package.json')) continue;
    const content = await source.readFile(entry.path, identity.commitSha);
    if (content !== undefined) packages.push(parsePackage(entry.path, content));
  }
  packages.sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);

  const areas = Object.fromEntries(AREAS.map((area) => [area, files.filter((file) => file.area === area).length])) as Record<RepositoryArea, number>;
  const languages: Record<string, number> = {};
  for (const file of files) languages[file.language] = (languages[file.language] ?? 0) + 1;
  const totals = {
    trackedFiles: files.length,
    areas,
    languages: Object.fromEntries(Object.entries(languages).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)),
    tests: files.filter((file) => file.kind === 'test').length,
    apiFiles: files.filter((file) => file.kind === 'api').length,
    workflowFiles: files.filter((file) => file.kind === 'workflow').length,
    configFiles: files.filter((file) => file.kind === 'config').length,
  };
  const boundaries = [...new Set(files.map((file) => packageBoundary(file.path)))].sort();
  const canonical = JSON.stringify({ identity, treeSha: snapshot.treeSha, files, packages, totals, boundaries });

  return {
    schemaVersion: 1,
    identity,
    treeSha: snapshot.treeSha,
    generatedAt: new Date().toISOString(),
    fingerprint: sha256(canonical),
    totals,
    files,
    packages,
    boundaries,
  };
}

export function isInventoryStale(
  inventory: RepositoryInventory,
  current: Pick<RepositoryIdentity, 'repository' | 'branch' | 'commitSha'> & { treeSha: string },
): boolean {
  return inventory.identity.repository !== current.repository
    || inventory.identity.branch !== current.branch
    || inventory.identity.commitSha !== current.commitSha
    || inventory.treeSha !== current.treeSha;
}
