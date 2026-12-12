import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { LeetCodeImporter, parseLocalDateBounds } from '../src/background/leetcode-importer.js';
import { createMemoryStorageBackend, StorageManager } from '../src/shared/storage.js';
import { SyncEngine } from '../src/background/sync-engine.js';
import { buildMonthlyCalendar } from '../src/shared/analytics.js';

describe('LeetCode Mobile / Missed Submission Date Importer', () => {
  it('filters Accepted submissions for a specific date and stops paging past startDate', async () => {
    const dec3Ts = Math.floor(new Date(2026, 11, 3, 14, 30, 0).getTime() / 1000);
    const dec5Ts = Math.floor(new Date(2026, 11, 5, 9, 0, 0).getTime() / 1000);
    const dec1Ts = Math.floor(new Date(2026, 11, 1, 9, 0, 0).getTime() / 1000);

    let fetchCalls = 0;
    const mockFetch = async (url) => {
      fetchCalls += 1;
      if (url.includes('offset=0')) {
        return {
          ok: true,
          status: 200,
          async json() {
            return {
              has_next: true,
              submissions_dump: [
                {
                  id: 903,
                  title: 'Two Sum',
                  title_slug: 'two-sum',
                  lang: 'python3',
                  status: 10,
                  status_display: 'Accepted',
                  timestamp: dec5Ts,
                  code: 'class Solution:\n    pass',
                },
                {
                  id: 902,
                  title: 'Reverse Linked List',
                  title_slug: 'reverse-linked-list',
                  lang: 'java',
                  status: 10,
                  status_display: 'Accepted',
                  timestamp: dec3Ts,
                  runtime: '0 ms',
                  memory: '42.1 MB',
                  code: 'class Solution { public ListNode reverseList(ListNode h) { return h; } }',
                },
                {
                  id: 901,
                  title: 'Valid Parentheses',
                  title_slug: 'valid-parentheses',
                  lang: 'java',
                  status: 11,
                  status_display: 'Wrong Answer',
                  timestamp: dec3Ts,
                  code: 'class Solution {}',
                },
              ],
            };
          },
        };
      }
      return {
        ok: true,
        status: 200,
        async json() {
          return {
            has_next: false,
            submissions_dump: [
              {
                id: 900,
                title: 'Old Problem',
                title_slug: 'old-problem',
                lang: 'java',
                status: 10,
                status_display: 'Accepted',
                timestamp: dec1Ts,
                code: 'class Solution {}',
              },
            ],
          };
        },
      };
    };

    const bounds = parseLocalDateBounds('2026-12-03', '2026-12-03');
    assert.ok(bounds.startMs < bounds.endMs);

    const importer = new LeetCodeImporter({ fetchImpl: mockFetch, pageDelayMs: 0 });
    const res = await importer.fetchSubmissionsInDateRange({
      startDate: '2026-12-03',
      endDate: '2026-12-03',
    });

    assert.equal(res.ok, true);
    assert.equal(res.submissions.length, 1);
    assert.equal(res.submissions[0].slug, 'reverse-linked-list');
    assert.equal(res.submissions[0].submissionId, '902');
    assert.equal(fetchCalls, 2); // Stopped after reaching dec1Ts < dec3 start
  });

  it('imports missed mobile submissions into GitHub and plots them on their original submission date', async () => {
    const storage = new StorageManager(createMemoryStorageBackend());
    await storage.setGitHubAuth({
      token: 'ghp_test',
      username: 'tester',
      repoOwner: 'tester',
      repoName: 'dsa-repo',
      branch: 'main',
    });

    // Existing already-synced submission on 2026-12-03
    await storage.addSubmission({
      id: 'existing-1',
      submissionId: '800',
      slug: 'two-sum',
      language: 'python3',
      version: 1,
      syncStatus: 'synced',
      submittedAt: new Date(2026, 11, 3, 10, 0, 0).toISOString(),
    });

    const dec3Ts = Math.floor(new Date(2026, 11, 3, 18, 15, 0).getTime() / 1000);
    const commits = [];

    const mockImporter = {
      async fetchSubmissionsInDateRange() {
        return {
          ok: true,
          pagesScanned: 1,
          submissions: [
            {
              submissionId: '800',
              slug: 'two-sum',
              title: 'Two Sum',
              language: 'python3',
              code: 'class Solution:\n    pass',
              statusCode: 10,
              statusMsg: 'Accepted',
              isAccepted: true,
              submittedAt: new Date(dec3Ts * 1000).toISOString(),
            },
            {
              submissionId: '801',
              slug: 'reverse-linked-list',
              title: 'Reverse Linked List',
              language: 'java',
              code: 'class Solution {\n  public ListNode reverseList(ListNode head) {\n    return head;\n  }\n}',
              statusCode: 10,
              statusMsg: 'Accepted',
              isAccepted: true,
              runtime: '0 ms',
              memory: '42 MB',
              submittedAt: new Date(dec3Ts * 1000).toISOString(),
            },
          ],
        };
      },
      async fetchQuestionMetadata(slug) {
        if (slug === 'reverse-linked-list') {
          return {
            number: '206',
            title: 'Reverse Linked List',
            slug: 'reverse-linked-list',
            difficulty: 'Easy',
            categoryTitle: 'Algorithms',
            topicTags: ['Linked List', 'Recursion'],
            contentHtml: '<p>Reverse a singly linked list.</p>',
          };
        }
        return null;
      },
    };

    const engine = new SyncEngine({
      storage,
      createLeetCodeImporter: () => mockImporter,
      createGitHubClient: () => ({
        async commitFilesBatch(payload) {
          commits.push(payload);
          return { commitSha: `sha-${commits.length}` };
        },
      }),
    });

    const result = await engine.importMissedSubmissions({
      startDate: '2026-12-03',
      endDate: '2026-12-03',
      commitDelayMs: 0,
    });

    assert.equal(result.ok, true);
    assert.equal(result.foundCount, 2);
    assert.equal(result.syncedCount, 1);
    assert.equal(result.skippedCount, 1); // Two Sum #800 skipped cleanly
    assert.equal(result.metadataWarningCount, 0);
    assert.equal(commits.length, 1);
    assert.ok(
      commits[0].files.some(
        (f) => f.path === 'Linked List/Easy/0206-reverse-linked-list/0206-reverse-linked-list.java'
      )
    );

    // Calendar must plot both Two Sum and Reverse Linked List on Dec 3, 2026 (original date)
    const allSubs = await storage.getSubmissions();
    const decCal = buildMonthlyCalendar(allSubs, 2026, 11);
    const dec3Day = decCal.days.find((d) => d.dateKey === '2026-12-03');
    assert.equal(dec3Day.count, 2);

    // Importing when fetchQuestionMetadata returns null reports metadataWarningCount
    const fallbackEngine = new SyncEngine({
      storage: new StorageManager(createMemoryStorageBackend()),
      createLeetCodeImporter: () => ({
        async fetchSubmissionsInDateRange() {
          return {
            ok: true,
            pagesScanned: 1,
            submissions: [
              {
                submissionId: '802',
                slug: 'merge-intervals',
                title: 'Merge Intervals',
                language: 'python3',
                code: 'class Solution:\n    def merge(self, intervals):\n        return intervals',
                statusCode: 10,
                statusMsg: 'Accepted',
                isAccepted: true,
                submittedAt: new Date(dec3Ts * 1000).toISOString(),
              },
            ],
          };
        },
        async fetchQuestionMetadata() {
          return null;
        },
      }),
      createGitHubClient: () => ({
        async commitFilesBatch() {
          return { commitSha: 'sha-fallback' };
        },
      }),
    });
    await fallbackEngine.storage.setGitHubAuth({
      token: 'ghp_test',
      username: 'tester',
      repoOwner: 'tester',
      repoName: 'dsa-repo',
      branch: 'main',
    });
    const warnResult = await fallbackEngine.importMissedSubmissions({
      startDate: '2026-12-03',
      endDate: '2026-12-03',
      commitDelayMs: 0,
    });
    assert.equal(warnResult.syncedCount, 1);
    assert.equal(warnResult.metadataWarningCount, 1);
    assert.equal(warnResult.results[0].metadataMissing, true);
  });
});
