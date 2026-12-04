import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createMemoryStorageBackend, StorageManager } from '../src/shared/storage.js';
import { SyncEngine } from '../src/background/sync-engine.js';

function createMockGitHubClient({ shouldFail = false } = {}) {
  const commits = [];
  const upserts = [];
  return {
    commits,
    upserts,
    client: {
      async commitFilesBatch(payload) {
        if (shouldFail) {
          const err = new Error('Simulated network failure');
          err.retryable = true;
          throw err;
        }
        commits.push(payload);
        return { commitSha: `sha-${commits.length}` };
      },
      async upsertFile(payload) {
        if (shouldFail) throw new Error('Simulated failure');
        upserts.push(payload);
        return { commitSha: `upsert-${upserts.length}` };
      },
    },
  };
}

describe('End-to-End SyncEngine Orchestration', () => {
  it('syncs Easy, Medium, and Hard accepted solutions into Topic/Difficulty folders and ignores Wrong Answer', async () => {
    const storage = new StorageManager(createMemoryStorageBackend());
    await storage.setGitHubAuth({
      token: 'ghp_test_token',
      username: 'tester',
      repoOwner: 'tester',
      repoName: 'dsa-repo',
      branch: 'main',
    });

    const mock = createMockGitHubClient();
    const engine = new SyncEngine({
      storage,
      createGitHubClient: () => mock.client,
    });

    // Wrong Answer must NOT upload
    const waRes = await engine.processAcceptedSubmission({
      submissionId: '500',
      number: '1',
      slug: 'two-sum',
      title: 'Two Sum',
      difficulty: 'Easy',
      language: 'python3',
      code: 'class Solution:\n    pass',
      statusCode: 11,
      statusMsg: 'Wrong Answer',
      isAccepted: false,
    });
    assert.equal(waRes.status, 'ignored');
    assert.equal(mock.commits.length, 0);

    // Accepted Easy
    const easyRes = await engine.processAcceptedSubmission({
      submissionId: '501',
      number: '1',
      slug: 'two-sum',
      title: 'Two Sum',
      difficulty: 'Easy',
      topicTags: ['Array', 'Hash Table'],
      contentHtml:
        '<p>Given an array of integers <code>nums</code>.</p><p><strong>Example 1:</strong></p><pre>Input: nums = [2,7,11,15], target = 9\nOutput: [0,1]</pre><p><strong>Constraints:</strong></p><ul><li><code>2 &lt;= nums.length &lt;= 10<sup>4</sup></code></li></ul>',
      language: 'python3',
      code: 'class Solution:\n    def twoSum(self, nums, target):\n        return [0, 1]',
      statusCode: 10,
      statusMsg: 'Accepted',
      isAccepted: true,
    });
    assert.equal(easyRes.status, 'synced');
    assert.equal(easyRes.filePath, 'Arrays/Easy/0001-two-sum/0001-two-sum.py');
    const firstCommitFiles = mock.commits[0].files;
    const codeFile = firstCommitFiles.find(
      (f) => f.path === 'Arrays/Easy/0001-two-sum/0001-two-sum.py'
    );
    const readmeFile = firstCommitFiles.find(
      (f) => f.path === 'Arrays/Easy/0001-two-sum/README.md'
    );
    assert.ok(codeFile);
    assert.equal(
      codeFile.content,
      'class Solution:\n    def twoSum(self, nums, target):\n        return [0, 1]\n'
    );
    assert.ok(readmeFile);
    assert.ok(readmeFile.content.includes('## Examples & Test Cases'));
    assert.ok(readmeFile.content.includes('## Constraints'));
    assert.ok(readmeFile.content.includes('**Time Complexity**'));

    // Accepted Medium
    const medRes = await engine.processAcceptedSubmission({
      submissionId: '502',
      number: '3',
      slug: 'longest-substring-without-repeating-characters',
      title: 'Longest Substring Without Repeating Characters',
      difficulty: 'Medium',
      topicTags: ['Hash Table', 'String', 'Sliding Window'],
      language: 'javascript',
      code: 'var lengthOfLongestSubstring = function(s) {\n  return 0;\n};',
      statusCode: 10,
      statusMsg: 'Accepted',
      isAccepted: true,
    });
    assert.equal(medRes.status, 'synced');
    assert.equal(
      medRes.filePath,
      'Sliding Window/Medium/0003-longest-substring-without-repeating-characters/0003-longest-substring-without-repeating-characters.js'
    );

    // Accepted Hard
    const hardRes = await engine.processAcceptedSubmission({
      submissionId: '503',
      number: '42',
      slug: 'trapping-rain-water',
      title: 'Trapping Rain Water',
      difficulty: 'Hard',
      topicTags: ['Array', 'Two Pointers', 'Dynamic Programming'],
      language: 'cpp',
      code: 'class Solution {\npublic:\n  int trap(vector<int>& h) { return 0; }\n};',
      statusCode: 10,
      statusMsg: 'Accepted',
      isAccepted: true,
    });
    assert.equal(hardRes.status, 'synced');
    assert.equal(
      hardRes.filePath,
      'Two Pointers/Hard/0042-trapping-rain-water/0042-trapping-rain-water.cpp'
    );

    // Duplicate resubmission with identical code must be skipped
    const dupRes = await engine.processAcceptedSubmission({
      submissionId: '504',
      number: '1',
      slug: 'two-sum',
      title: 'Two Sum',
      difficulty: 'Easy',
      topicTags: ['Array', 'Hash Table'],
      language: 'python3',
      code: 'class Solution:\n    def twoSum(self, nums, target):\n        return [0, 1]',
      statusCode: 10,
      statusMsg: 'Accepted',
      isAccepted: true,
    });
    assert.equal(dupRes.status, 'duplicate');
    assert.equal(mock.commits.length, 3);
  });

  it('queues failed uploads on network error and retries them successfully later', async () => {
    const storage = new StorageManager(createMemoryStorageBackend());
    await storage.setGitHubAuth({
      token: 'ghp_test_token',
      username: 'tester',
      repoOwner: 'tester',
      repoName: 'dsa-repo',
      branch: 'main',
    });

    let failMode = true;
    const mock = createMockGitHubClient();
    const engine = new SyncEngine({
      storage,
      createGitHubClient: () => ({
        async commitFilesBatch(payload) {
          if (failMode) throw new Error('Network offline');
          return mock.client.commitFilesBatch(payload);
        },
        async upsertFile(payload) {
          if (failMode) throw new Error('Network offline');
          return mock.client.upsertFile(payload);
        },
      }),
    });

    const failed = await engine.processAcceptedSubmission({
      submissionId: '601',
      number: '206',
      slug: 'reverse-linked-list',
      title: 'Reverse Linked List',
      difficulty: 'Easy',
      topicTags: ['Linked List', 'Recursion'],
      language: 'python3',
      code: 'class Solution:\n    def reverseList(self, head):\n        return head',
      statusCode: 10,
      statusMsg: 'Accepted',
      isAccepted: true,
    });
    assert.equal(failed.status, 'error');
    assert.equal(failed.queued, true);
    assert.equal((await storage.getRetryQueue()).length, 1);

    // Network comes back online
    failMode = false;
    const retryRes = await engine.retryQueuedSubmissions({ forceAll: true });
    assert.equal(retryRes.processed, 1);
    assert.equal(retryRes.succeeded, 1);
    assert.equal(retryRes.remaining, 0);
    assert.equal((await storage.getSubmissions()).length, 1);
  });

  it('restores dashboard submissions and revisions from GitHub state.json or repo tree', async () => {
    const storage = new StorageManager(createMemoryStorageBackend());
    await storage.setGitHubAuth({
      token: 'ghp_test_token',
      username: 'tester',
      repoOwner: 'tester',
      repoName: 'dsa-repo',
      branch: 'main',
    });

    const remoteState = {
      schemaVersion: 1,
      submissions: [
        {
          id: 's1',
          submissionId: '777',
          number: '1',
          slug: 'two-sum',
          title: 'Two Sum',
          difficulty: 'Easy',
          primaryTopicId: 'arrays',
          primaryTopicLabel: 'Arrays',
          language: 'python3',
          languageLabel: 'Python3',
          filePath: 'Arrays/Easy/0001-two-sum/0001-two-sum.py',
          syncedAt: '2026-12-01T10:00:00.000Z',
          syncStatus: 'synced',
        },
      ],
      revisions: { 'two-sum': { flagged: true, notes: 'Check O(n) space' } },
      topicOverrides: { 'two-sum': 'arrays' },
    };

    const engine = new SyncEngine({
      storage,
      createGitHubClient: () => ({
        async getFileContent(_owner, _repo, path) {
          if (path === '.leetcode-autosync/state.json') {
            return { content: JSON.stringify(remoteState) };
          }
          return null;
        },
        async getRepoTree() {
          return [];
        },
      }),
    });

    const restored = await engine.restoreFromGitHub();
    assert.equal(restored.ok, true);
    assert.equal(restored.source, 'state.json');
    assert.equal(restored.restoredCount, 1);
    assert.equal((await storage.getSubmissions()).length, 1);
    assert.equal((await storage.getRevisions())['two-sum'].notes, 'Check O(n) space');

    // Also test fallback tree scan on a fresh storage without state.json
    const freshStorage = new StorageManager(createMemoryStorageBackend());
    await freshStorage.setGitHubAuth({
      token: 'ghp_test_token',
      username: 'tester',
      repoOwner: 'tester',
      repoName: 'dsa-repo',
      branch: 'main',
    });
    const treeEngine = new SyncEngine({
      storage: freshStorage,
      createGitHubClient: () => ({
        async getFileContent() {
          return null;
        },
        async getRepoTree() {
          return [
            { type: 'blob', path: 'Arrays/Easy/0001-two-sum/0001-two-sum.py' },
            { type: 'blob', path: 'Arrays/Easy/0001-two-sum/README.md' },
          ];
        },
      }),
    });
    const treeRestored = await treeEngine.restoreFromGitHub();
    assert.equal(treeRestored.ok, true);
    assert.equal(treeRestored.source, 'repo-tree');
    assert.equal(treeRestored.restoredCount, 1);
    assert.equal((await freshStorage.getSubmissions())[0].slug, 'two-sum');

    // Re-restoring when local already has submissionId for the same slug+lang must not duplicate
    await freshStorage.addSubmission({
      id: 'local-1',
      submissionId: '555',
      slug: 'two-sum',
      language: 'python3',
      version: 1,
      syncStatus: 'synced',
    });
    const dedupRestored = await treeEngine.restoreFromGitHub();
    assert.equal(dedupRestored.totalCount, 1);

    // Immutable audit ledger merge: remote logs + local logs are both preserved
    await freshStorage.appendSyncLog({
      id: 'local-log-1',
      timestamp: '2026-12-04T10:00:00.000Z',
      level: 'success',
      action: 'synced',
      message: 'Local entry',
    });
    const ledgerEngine = new SyncEngine({
      storage: freshStorage,
      createGitHubClient: () => ({
        async getFileContent(_owner, _repo, path) {
          if (path === '.leetcode-autosync/sync-logs.json') {
            return {
              content: JSON.stringify([
                {
                  id: 'remote-log-1',
                  timestamp: '2026-12-01T10:00:00.000Z',
                  level: 'success',
                  action: 'synced',
                  message: 'Remote historical entry',
                },
              ]),
            };
          }
          return null;
        },
        async getRepoTree() {
          return [];
        },
      }),
    });
    await ledgerEngine.restoreFromGitHub();
    const mergedLogs = await freshStorage.getSyncLogs();
    assert.ok(mergedLogs.some((l) => l.id === 'local-log-1'));
    assert.ok(mergedLogs.some((l) => l.id === 'remote-log-1'));
  });
});
