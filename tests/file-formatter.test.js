import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCommitMessage,
  buildGitHubFileUrl,
  buildSolutionPath,
  formatSolutionContent,
} from '../src/shared/file-formatter.js';
import { DSA_TOPIC_BY_ID } from '../src/shared/constants.js';

describe('File Formatter & Path Builder', () => {
  it('places Easy, Medium, and Hard solutions inside Topic/Difficulty/ProblemFolder with README.md', () => {
    const easyPath = buildSolutionPath({
      number: '1',
      slug: 'two-sum',
      difficulty: 'Easy',
      primaryTopic: DSA_TOPIC_BY_ID.arrays,
      language: 'python3',
    });
    assert.equal(easyPath.filePath, 'Arrays/Easy/0001-two-sum/0001-two-sum.py');
    assert.equal(easyPath.readmePath, 'Arrays/Easy/0001-two-sum/README.md');

    const medPath = buildSolutionPath({
      number: '215',
      slug: 'kth-largest-element-in-an-array',
      difficulty: 'Medium',
      primaryTopic: DSA_TOPIC_BY_ID['heap-priority-queue'],
      language: 'cpp',
    });
    assert.equal(
      medPath.filePath,
      'Heap and Priority Queue/Medium/0215-kth-largest-element-in-an-array/0215-kth-largest-element-in-an-array.cpp'
    );

    const hardPath = buildSolutionPath({
      number: '684',
      slug: 'redundant-connection',
      difficulty: 'Hard',
      primaryTopic: DSA_TOPIC_BY_ID['union-find-dsu'],
      language: 'rust',
      versionNumber: 2,
      useVersionSuffix: true,
    });
    assert.equal(
      hardPath.filePath,
      'Union Find (DSU)/Hard/0684-redundant-connection/0684-redundant-connection.v2.rs'
    );
  });

  it('preserves exact code indentation while optionally prepending metadata comments', () => {
    const rawCode = 'def solve(x):\n    if x > 0:\n        return x\n    return 0';
    const outWithHeader = formatSolutionContent(
      {
        number: '42',
        title: 'Trapping Rain Water',
        slug: 'trapping-rain-water',
        difficulty: 'Hard',
        language: 'python3',
        code: rawCode,
        runtime: '38 ms',
      },
      {
        primaryTopic: DSA_TOPIC_BY_ID['two-pointers'],
        secondaryTopics: [DSA_TOPIC_BY_ID.arrays],
        rawTags: ['Array', 'Two Pointers'],
      },
      { includeHeaderComment: true }
    );
    assert.ok(outWithHeader.includes('# Difficulty: Hard'));
    assert.ok(outWithHeader.includes('# Primary Topic: Two Pointers'));
    assert.ok(outWithHeader.endsWith(`${rawCode}\n`));

    const outRaw = formatSolutionContent(
      { language: 'python3', code: rawCode },
      { primaryTopic: DSA_TOPIC_BY_ID.arrays },
      { includeHeaderComment: false }
    );
    assert.equal(outRaw, `${rawCode}\n`);
  });

  it('formats meaningful commit messages from templates', () => {
    const msg = buildCommitMessage(
      { number: '1', title: 'Two Sum', difficulty: 'Easy', language: 'python3' },
      { primaryTopic: DSA_TOPIC_BY_ID.arrays }
    );
    assert.equal(msg, '[Easy] 1. Two Sum (Arrays) - Python3');
  });

  it('builds safe GitHub blob URLs with encoded spaces and special folder names', () => {
    const url = buildGitHubFileUrl(
      { repoOwner: 'roshanreddy001', repoName: 'LeetCode-Solutions', branch: 'main' },
      'Linked List/Medium/0237-delete-node-in-a-linked-list/0237-delete-node-in-a-linked-list.java'
    );
    assert.equal(
      url,
      'https://github.com/roshanreddy001/LeetCode-Solutions/blob/main/Linked%20List/Medium/0237-delete-node-in-a-linked-list/0237-delete-node-in-a-linked-list.java'
    );
    assert.equal(buildGitHubFileUrl({ repoOwner: '', repoName: 'repo' }, 'a/b.py'), null);
    assert.equal(buildGitHubFileUrl({ repoOwner: 'u', repoName: 'r' }, ''), null);
  });
});
