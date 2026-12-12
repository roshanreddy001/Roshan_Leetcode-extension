import { ALL_TOPICS, DIFFICULTIES } from '../shared/constants.js';
import { getDifficultyFolderName, getTopicFolderName } from '../shared/file-formatter.js';
import {
  generateConfigurationDoc,
  generateProblemMetadataJson,
  generateRepositoryReadme,
} from '../shared/readme-generator.js';

const GITHUB_API_BASE = 'https://api.github.com';

export class GitHubApiError extends Error {
  constructor(message, { status = 0, retryable = false, isRateLimit = false, isAuthError = false, resetAt = null } = {}) {
    super(message);
    this.name = 'GitHubApiError';
    this.status = status;
    this.retryable = retryable;
    this.isRateLimit = isRateLimit;
    this.isAuthError = isAuthError;
    this.resetAt = resetAt;
  }
}

export function utf8ToBase64(text) {
  const bytes = new TextEncoder().encode(String(text || ''));
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export function base64ToUtf8(base64) {
  const clean = String(base64 || '').replace(/\s+/g, '');
  if (!clean) return '';
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

export function encodeRepoPath(path) {
  return String(path || '')
    .split('/')
    .filter(Boolean)
    .map((segment) => encodeURIComponent(segment))
    .join('/');
}

export class GitHubClient {
  constructor(token, fetchImpl = globalThis.fetch?.bind(globalThis)) {
    if (!token || typeof token !== 'string') {
      throw new GitHubApiError('GitHub token is missing.', {
        status: 401,
        isAuthError: true,
      });
    }
    this.token = token.trim();
    this.fetch = fetchImpl;
  }

  async request(endpoint, options = {}) {
    const url = endpoint.startsWith('http') ? endpoint : `${GITHUB_API_BASE}${endpoint}`;
    let response;
    try {
      response = await this.fetch(url, {
        cache: 'no-store',
        ...options,
        headers: {
          Accept: 'application/vnd.github+json',
          Authorization: `Bearer ${this.token}`,
          'X-GitHub-Api-Version': '2022-11-28',
          ...(options.body ? { 'Content-Type': 'application/json' } : {}),
          ...(options.headers || {}),
        },
      });
    } catch (networkErr) {
      throw new GitHubApiError(
        `Network error communicating with GitHub: ${networkErr?.message || 'offline'}`,
        { status: 0, retryable: true }
      );
    }

    const remaining = response.headers?.get?.('x-ratelimit-remaining');
    const resetHeader = response.headers?.get?.('x-ratelimit-reset');
    const retryAfterHeader = response.headers?.get?.('retry-after');
    const resetAt = retryAfterHeader
      ? new Date(Date.now() + Number(retryAfterHeader) * 1000).toISOString()
      : resetHeader
        ? new Date(Number(resetHeader) * 1000).toISOString()
        : null;

    let data = null;
    const text = await response.text();
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = { message: text };
      }
    }

    if (!response.ok) {
      const msg = data?.message || `GitHub API error (${response.status})`;
      const isSecondaryLimit = /secondary rate limit/i.test(msg);
      const isRateLimit =
        response.status === 429 ||
        isSecondaryLimit ||
        (response.status === 403 && remaining === '0');
      const isAuthError = response.status === 401;
      const retryable =
        isRateLimit || response.status >= 500 || response.status === 409 || response.status === 408;

      throw new GitHubApiError(msg, {
        status: response.status,
        retryable,
        isRateLimit,
        isAuthError,
        resetAt,
      });
    }

    return { data, headers: response.headers };
  }

  async verifyToken() {
    const { data, headers } = await this.request('/user');
    return {
      username: data.login,
      name: data.name || data.login,
      email: data.email || '',
      avatarUrl: data.avatar_url || '',
      scopes: headers?.get?.('x-oauth-scopes') || 'fine-grained',
      rateLimitRemaining: headers?.get?.('x-ratelimit-remaining') || null,
    };
  }

  async listRepositories({ maxPages = 3 } = {}) {
    const all = [];
    for (let page = 1; page <= maxPages; page++) {
      const { data } = await this.request(
        `/user/repos?sort=updated&per_page=100&page=${page}&affiliation=owner,collaborator,organization_member`
      );
      const items = Array.isArray(data) ? data : [];
      for (const r of items) {
        all.push({
          id: r.id,
          name: r.name,
          fullName: r.full_name,
          owner: r.owner?.login,
          private: Boolean(r.private),
          defaultBranch: r.default_branch || 'main',
          htmlUrl: r.html_url,
        });
      }
      if (items.length < 100) break;
    }
    return all;
  }

  async waitForBranch(owner, repo, branch = 'main', { attempts = 6, delayMs = 400 } = {}) {
    const baseRepo = `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
    let lastErr = null;
    for (let i = 0; i < attempts; i++) {
      try {
        const { data } = await this.request(`${baseRepo}/git/ref/heads/${encodeURIComponent(branch)}`);
        return data;
      } catch (err) {
        lastErr = err;
        if (err.status !== 404 && err.status !== 409) throw err;
        if (i < attempts - 1 && delayMs > 0) {
          await new Promise((r) => setTimeout(r, delayMs));
        }
      }
    }
    throw lastErr || new Error(`Branch "${branch}" was not initialized in time.`);
  }

  async getRepository(owner, repo) {
    const { data } = await this.request(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`);
    return {
      id: data.id,
      name: data.name,
      fullName: data.full_name,
      owner: data.owner?.login || owner,
      private: Boolean(data.private),
      defaultBranch: data.default_branch || 'main',
      htmlUrl: data.html_url,
    };
  }

  async createRepository({ name, description = 'Accepted LeetCode DSA solutions organized by topic and difficulty', isPrivate = false }) {
    const { data } = await this.request('/user/repos', {
      method: 'POST',
      body: JSON.stringify({
        name,
        description,
        private: Boolean(isPrivate),
        auto_init: true,
      }),
    });
    return {
      id: data.id,
      name: data.name,
      fullName: data.full_name,
      owner: data.owner?.login,
      private: Boolean(data.private),
      defaultBranch: data.default_branch || 'main',
      htmlUrl: data.html_url,
    };
  }

  async getFile(owner, repo, path, branch = 'main') {
    try {
      const { data } = await this.request(
        `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${encodeRepoPath(
          path
        )}?ref=${encodeURIComponent(branch)}`
      );
      return data;
    } catch (err) {
      if (err.status === 404) return null;
      throw err;
    }
  }

  async getFileContent(owner, repo, path, branch = 'main') {
    const file = await this.getFile(owner, repo, path, branch);
    if (!file || !file.content) return null;
    return {
      sha: file.sha,
      path: file.path || path,
      content: base64ToUtf8(file.content),
    };
  }

  async getRepoTree(owner, repo, branch = 'main') {
    try {
      const { data } = await this.request(
        `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(
          repo
        )}/git/trees/${encodeURIComponent(branch)}?recursive=1`
      );
      return Array.isArray(data?.tree) ? data.tree : [];
    } catch (err) {
      if (err.status === 404 || err.status === 409) return [];
      throw err;
    }
  }

  async upsertFile({ owner, repo, path, content, message, branch = 'main' }) {
    const encodedPath = encodeRepoPath(path);
    const bodyBase = {
      message,
      content: utf8ToBase64(content),
      branch,
    };

    for (let attempt = 0; attempt < 2; attempt++) {
      const existing = await this.getFile(owner, repo, path, branch);
      const payload = existing?.sha ? { ...bodyBase, sha: existing.sha } : bodyBase;
      try {
        const { data } = await this.request(
          `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${encodedPath}`,
          {
            method: 'PUT',
            body: JSON.stringify(payload),
          }
        );
        return {
          commitSha: data.commit?.sha || null,
          htmlUrl: data.content?.html_url || null,
          path,
        };
      } catch (err) {
        if (err.status === 409 && attempt === 0) continue;
        throw err;
      }
    }
  }

  /**
   * Commits multiple files in one atomic Git commit using the Git Data API.
   * Falls back to initializing an empty repository if the branch ref doesn't exist yet.
   */
  async commitFilesBatch({ owner, repo, branch = 'main', message, files = [] }) {
    if (!files.length) return { commitSha: null };

    const baseRepo = `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;

    // Ensure repo has an initial commit if completely empty
    let headRef;
    try {
      const refRes = await this.request(`${baseRepo}/git/ref/heads/${encodeURIComponent(branch)}`);
      headRef = refRes.data;
    } catch (err) {
      if (err.status === 404 || err.status === 409) {
        await this.upsertFile({
          owner,
          repo,
          path: 'README.md',
          content: '# LeetCode DSA Solutions\n\nInitialized by LeetCode AutoSync.\n',
          message: 'chore: initialize repository',
          branch,
        });
        const refRes = await this.request(`${baseRepo}/git/ref/heads/${encodeURIComponent(branch)}`);
        headRef = refRes.data;
      } else {
        throw err;
      }
    }

    for (let attempt = 0; attempt < 3; attempt++) {
      const currentCommitSha = headRef.object.sha;
      const commitRes = await this.request(`${baseRepo}/git/commits/${currentCommitSha}`);
      const baseTreeSha = commitRes.data.tree.sha;

      const treeItems = files.map((file) => ({
        path: file.path,
        mode: '100644',
        type: 'blob',
        content: String(file.content ?? ''),
      }));

      const treeRes = await this.request(`${baseRepo}/git/trees`, {
        method: 'POST',
        body: JSON.stringify({
          base_tree: baseTreeSha,
          tree: treeItems,
        }),
      });

      const newCommitRes = await this.request(`${baseRepo}/git/commits`, {
        method: 'POST',
        body: JSON.stringify({
          message,
          tree: treeRes.data.sha,
          parents: [currentCommitSha],
        }),
      });

      try {
        await this.request(`${baseRepo}/git/refs/heads/${encodeURIComponent(branch)}`, {
          method: 'PATCH',
          body: JSON.stringify({
            sha: newCommitRes.data.sha,
            force: false,
          }),
        });
        return {
          commitSha: newCommitRes.data.sha,
          htmlUrl: newCommitRes.data.html_url || null,
        };
      } catch (err) {
        if ((err.status === 422 || err.status === 409) && attempt < 2) {
          await new Promise((r) => setTimeout(r, 200));
          const refreshed = await this.request(
            `${baseRepo}/git/ref/heads/${encodeURIComponent(branch)}`
          );
          headRef = refreshed.data;
          continue;
        }
        throw err;
      }
    }
  }

  /**
   * Scaffolds the complete 29 DSA topics + 3 specialized tracks (Database, Bash and Shell, JavaScript)
   * x 3 difficulty folders + documentation in one commit.
   */
  async initializeDsaScaffold({ owner, repo, branch = 'main', settings = {}, submissions = [] }) {
    const folderStyle = settings.folderStyle || 'title';
    const files = [];

    for (const topic of ALL_TOPICS) {
      const topicDir = getTopicFolderName(topic, folderStyle);
      for (const diff of DIFFICULTIES) {
        const diffDir = getDifficultyFolderName(diff, folderStyle);
        files.push({
          path: `${topicDir}/${diffDir}/.gitkeep`,
          content: '',
        });
      }
    }

    files.push(
      {
        path: 'README.md',
        content: generateRepositoryReadme(submissions, settings, { fullName: `${owner}/${repo}` }),
      },
      {
        path: 'CONFIGURATION.md',
        content: generateConfigurationDoc(settings),
      },
      {
        path: '.leetcode-autosync/metadata.json',
        content: generateProblemMetadataJson(submissions),
      }
    );

    return this.commitFilesBatch({
      owner,
      repo,
      branch,
      message: 'chore: initialize LeetCode AutoSync DSA folder architecture',
      files,
    });
  }
}
