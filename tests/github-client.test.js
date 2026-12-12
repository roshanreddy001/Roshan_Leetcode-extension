import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { GitHubApiError, GitHubClient } from '../src/github/github-client.js';

function jsonResponse(status, body, headersObj = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: {
      get: (k) => headersObj[k.toLowerCase()] ?? null,
    },
    async text() {
      return body === null ? '' : JSON.stringify(body);
    },
  };
}

describe('GitHubClient REST & Git Data API', () => {
  it('verifies token and surfaces rate-limit errors accurately', async () => {
    const okClient = new GitHubClient('pat_valid', async () =>
      jsonResponse(200, { login: 'octocat', avatar_url: 'https://example.com/a.png' })
    );
    const user = await okClient.verifyToken();
    assert.equal(user.username, 'octocat');

    const limitedClient = new GitHubClient('pat_limited', async () =>
      jsonResponse(403, { message: 'API rate limit exceeded' }, {
        'x-ratelimit-remaining': '0',
        'x-ratelimit-reset': '1796100000',
      })
    );
    await assert.rejects(
      () => limitedClient.verifyToken(),
      (err) => err instanceof GitHubApiError && err.isRateLimit === true && err.retryable === true
    );
  });

  it('initializes all 29 DSA topic x 3 difficulty folders + README + CONFIGURATION.md in one atomic commit', async () => {
    const calls = [];
    const mockFetch = async (url, opts = {}) => {
      const method = opts.method || 'GET';
      const body = opts.body ? JSON.parse(opts.body) : null;
      calls.push({ url, method, body });

      if (url.endsWith('/git/ref/heads/main')) {
        return jsonResponse(200, { object: { sha: 'commit-0' } });
      }
      if (url.endsWith('/git/commits/commit-0')) {
        return jsonResponse(200, { tree: { sha: 'tree-0' } });
      }
      if (url.endsWith('/git/blobs')) {
        return jsonResponse(201, { sha: `blob-${calls.length}` });
      }
      if (url.endsWith('/git/trees')) {
        return jsonResponse(201, { sha: 'tree-1' });
      }
      if (url.endsWith('/git/commits')) {
        return jsonResponse(201, { sha: 'commit-1' });
      }
      if (url.endsWith('/git/refs/heads/main') && method === 'PATCH') {
        return jsonResponse(200, { object: { sha: 'commit-1' } });
      }
      return jsonResponse(404, { message: 'Not Found' });
    };

    const client = new GitHubClient('pat_valid', mockFetch);
    const res = await client.initializeDsaScaffold({
      owner: 'octocat',
      repo: 'dsa',
      branch: 'main',
    });

    assert.equal(res.commitSha, 'commit-1');
    assert.equal(calls.filter((c) => c.url.endsWith('/git/blobs')).length, 0);
    const treeCall = calls.find((c) => c.url.endsWith('/git/trees') && c.method === 'POST');
    assert.ok(treeCall);
    // (29 DSA + 3 specialized tracks) * 3 difficulties = 96 .gitkeep + README.md + CONFIGURATION.md + metadata.json = 99 files
    assert.equal(treeCall.body.tree.length, 99);
    assert.ok(treeCall.body.tree.some((item) => item.path === 'Arrays/Easy/.gitkeep' && item.content === ''));
    assert.ok(treeCall.body.tree.some((item) => item.path === 'Dynamic Programming/Hard/.gitkeep'));
    assert.ok(treeCall.body.tree.some((item) => item.path === 'Database/Easy/.gitkeep'));
    assert.ok(treeCall.body.tree.some((item) => item.path === 'Bash and Shell/Medium/.gitkeep'));
    assert.ok(treeCall.body.tree.some((item) => item.path === 'JavaScript/Hard/.gitkeep'));
    assert.ok(treeCall.body.tree.some((item) => item.path === 'README.md'));
    assert.ok(treeCall.body.tree.some((item) => item.path === 'CONFIGURATION.md'));
    assert.ok(treeCall.body.tree.some((item) => item.path === '.leetcode-autosync/metadata.json'));
  });

  it('bypasses HTTP cache and recovers from 422 Update is not a fast forward conflicts', async () => {
    let refCalls = 0;
    let patchCalls = 0;
    const seenCacheModes = [];

    const mockFetch = async (url, opts = {}) => {
      seenCacheModes.push(opts.cache);
      const method = opts.method || 'GET';

      if (url.endsWith('/git/ref/heads/main') && method === 'GET') {
        refCalls += 1;
        return jsonResponse(200, { object: { sha: refCalls === 1 ? 'stale-commit' : 'fresh-commit' } });
      }
      if (url.endsWith('/git/commits/stale-commit')) {
        return jsonResponse(200, { tree: { sha: 'stale-tree' } });
      }
      if (url.endsWith('/git/commits/fresh-commit')) {
        return jsonResponse(200, { tree: { sha: 'fresh-tree' } });
      }
      if (url.endsWith('/git/trees')) {
        return jsonResponse(201, { sha: 'new-tree' });
      }
      if (url.endsWith('/git/commits')) {
        return jsonResponse(201, { sha: 'new-commit' });
      }
      if (url.endsWith('/git/refs/heads/main') && method === 'PATCH') {
        patchCalls += 1;
        if (patchCalls === 1) {
          return jsonResponse(422, { message: 'Update is not a fast forward' });
        }
        return jsonResponse(200, { object: { sha: 'new-commit' } });
      }
      return jsonResponse(404, { message: 'Not Found' });
    };

    const client = new GitHubClient('pat_valid', mockFetch);
    const res = await client.commitFilesBatch({
      owner: 'octocat',
      repo: 'dsa',
      branch: 'main',
      message: 'test commit',
      files: [{ path: 'Arrays/Easy/0001-two-sum.py', content: 'pass' }],
    });

    assert.equal(res.commitSha, 'new-commit');
    assert.equal(patchCalls, 2);
    assert.equal(refCalls, 2);
    assert.ok(seenCacheModes.every((m) => m === 'no-store'));
  });

  it('paginates repositories (including orgs) and polls branch readiness after repo creation', async () => {
    const page1 = Array.from({ length: 100 }, (_, i) => ({
      id: i + 1,
      name: `repo-${i + 1}`,
      full_name: `octocat/repo-${i + 1}`,
      owner: { login: 'octocat' },
      private: false,
      default_branch: 'main',
    }));
    const page2 = [
      {
        id: 101,
        name: 'org-dsa',
        full_name: 'my-org/org-dsa',
        owner: { login: 'my-org' },
        private: true,
        default_branch: 'main',
      },
    ];

    let refAttempts = 0;
    const mockFetch = async (url) => {
      if (url.includes('/user/repos') && url.includes('&page=1')) {
        assert.ok(url.includes('organization_member'));
        return jsonResponse(200, page1);
      }
      if (url.includes('/user/repos') && url.includes('&page=2')) {
        return jsonResponse(200, page2);
      }
      if (url.includes('/git/ref/heads/main')) {
        refAttempts += 1;
        if (refAttempts < 3) return jsonResponse(404, { message: 'Not Found' });
        return jsonResponse(200, { object: { sha: 'init-sha' } });
      }
      return jsonResponse(404, { message: 'Not Found' });
    };

    const client = new GitHubClient('pat_valid', mockFetch);
    const repos = await client.listRepositories();
    assert.equal(repos.length, 101);
    assert.equal(repos[100].fullName, 'my-org/org-dsa');

    const ref = await client.waitForBranch('octocat', 'dsa', 'main', { attempts: 4, delayMs: 0 });
    assert.equal(ref.object.sha, 'init-sha');
    assert.equal(refAttempts, 3);
  });
});
