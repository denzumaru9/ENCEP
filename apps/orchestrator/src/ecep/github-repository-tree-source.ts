import { Buffer } from 'node:buffer';
import type { RepositoryIdentity, RepositoryTreeEntry, RepositoryTreeSnapshot, RepositoryTreeSource } from './repository-intelligence.js';

interface GitHubApiResponse {
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
}

type GitHubRequest = (url: string, init: { headers: Record<string, string> }) => Promise<GitHubApiResponse>;

interface GitHubCommitResponse {
  sha?: unknown;
}

interface GitHubTreeResponse {
  sha?: unknown;
  truncated?: unknown;
  tree?: unknown;
}

interface GitHubContentResponse {
  type?: unknown;
  encoding?: unknown;
  content?: unknown;
}

export class GitHubRepositoryTreeSource implements RepositoryTreeSource {
  private readonly repository: string;
  private readonly branch: string;
  private readonly token?: string;
  private readonly request: GitHubRequest;
  private readonly expectedCommitSha?: string;

  constructor(options: {
    repository: string;
    branch: string;
    token?: string;
    expectedCommitSha?: string;
    request?: GitHubRequest;
  }) {
    if (!/^[^/]+\/[^/]+$/.test(options.repository)) throw new Error('Repository must use owner/name format');
    if (!options.branch.trim()) throw new Error('Branch is required');
    this.repository = options.repository;
    this.branch = options.branch;
    this.token = options.token;
    this.expectedCommitSha = options.expectedCommitSha;
    this.request = options.request ?? (async (url, init) => fetch(url, init));
  }

  private async getJson<T>(path: string): Promise<T> {
    const headers: Record<string, string> = {
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
    };
    if (this.token) headers.Authorization = `Bearer ${this.token}`;
    const response = await this.request(`https://api.github.com/repos/${this.repository}${path}`, { headers });
    if (!response.ok) throw new Error(`GitHub API request failed with status ${response.status}`);
    return await response.json() as T;
  }

  async getIdentity(): Promise<RepositoryIdentity> {
    if (this.expectedCommitSha) {
      if (!/^[a-f0-9]{40}$/i.test(this.expectedCommitSha)) {
        throw new Error('Expected commit SHA is invalid');
      }
      return {
        repository: this.repository,
        branch: this.branch,
        commitSha: this.expectedCommitSha,
      };
    }

    const branchRef = this.branch.split('/').map(encodeURIComponent).join('/');
    const commit = await this.getJson<GitHubCommitResponse>(`/commits/${branchRef}`);
    if (typeof commit.sha !== 'string' || !/^[a-f0-9]{40}$/i.test(commit.sha)) {
      throw new Error('GitHub did not return a valid branch commit SHA');
    }
    return { repository: this.repository, branch: this.branch, commitSha: commit.sha };
  }

  async listTree(commitSha: string): Promise<RepositoryTreeSnapshot> {
    const commit = await this.getJson<{ tree?: { sha?: unknown } }>(`/git/commits/${encodeURIComponent(commitSha)}`);
    const treeSha = commit.tree?.sha;
    if (typeof treeSha !== 'string' || !/^[a-f0-9]{40}$/i.test(treeSha)) {
      throw new Error('GitHub commit response did not include a valid tree SHA');
    }
    const snapshot = await this.getJson<GitHubTreeResponse>(`/git/trees/${encodeURIComponent(treeSha)}?recursive=1`);
    if (snapshot.truncated === true) throw new Error('GitHub returned a truncated repository tree');
    if (!Array.isArray(snapshot.tree)) throw new Error('GitHub repository tree response is invalid');

    const entries: RepositoryTreeEntry[] = snapshot.tree.map((raw) => {
      if (!raw || typeof raw !== 'object') throw new Error('GitHub repository tree contains an invalid entry');
      const entry = raw as Record<string, unknown>;
      if (typeof entry.path !== 'string' || typeof entry.sha !== 'string'
        || (entry.type !== 'blob' && entry.type !== 'tree' && entry.type !== 'commit')) {
        throw new Error('GitHub repository tree contains an invalid entry');
      }
      return {
        path: entry.path,
        sha: entry.sha,
        type: entry.type,
        ...(typeof entry.size === 'number' ? { size: entry.size } : {}),
      };
    });
    return { treeSha, entries };
  }

  async readFile(path: string, commitSha: string): Promise<string | undefined> {
    if (!/(^|\/)package\.json$/.test(path)) {
      throw new Error('Repository inventory may read only package.json manifests');
    }
    const encodedPath = path.split('/').map(encodeURIComponent).join('/');
    const file = await this.getJson<GitHubContentResponse>(
      `/contents/${encodedPath}?ref=${encodeURIComponent(commitSha)}`,
    );
    if (file.type !== 'file' || file.encoding !== 'base64' || typeof file.content !== 'string') {
      throw new Error(`GitHub did not return an encoded file: ${path}`);
    }
    return Buffer.from(file.content.replace(/\s/g, ''), 'base64').toString('utf8');
  }
}
