import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { classifyProblem } from '../src/shared/topic-classifier.js';
import { DSA_TOPICS } from '../src/shared/constants.js';

describe('DSA Topic Classifier', () => {
  it('defines all 29 DSA categories from the Master Plan', () => {
    assert.equal(DSA_TOPICS.length, 29);
  });

  it('classifies Master Plan benchmark examples into exact primary and secondary topics', () => {
    const twoSum = classifyProblem({
      slug: 'two-sum',
      title: 'Two Sum',
      topicTags: ['Array', 'Hash Table'],
    });
    assert.equal(twoSum.primaryTopic.label, 'Arrays');
    assert.ok(twoSum.secondaryTopics.some((t) => t.label === 'Hashing'));

    const revList = classifyProblem({
      slug: 'reverse-linked-list',
      title: 'Reverse Linked List',
      topicTags: ['Linked List', 'Recursion'],
    });
    assert.equal(revList.primaryTopic.label, 'Linked List');
    assert.ok(revList.secondaryTopics.some((t) => t.label === 'Recursion'));

    const parens = classifyProblem({
      slug: 'valid-parentheses',
      title: 'Valid Parentheses',
      topicTags: ['String', 'Stack'],
    });
    assert.equal(parens.primaryTopic.label, 'Stack');
    assert.ok(parens.secondaryTopics.some((t) => t.label === 'Strings'));

    const levelOrder = classifyProblem({
      slug: 'binary-tree-level-order-traversal',
      title: 'Binary Tree Level Order Traversal',
      topicTags: ['Tree', 'Breadth-First Search', 'Binary Tree'],
    });
    assert.equal(levelOrder.primaryTopic.label, 'Trees');
    assert.ok(levelOrder.secondaryTopics.some((t) => t.label === 'BFS and DFS'));

    const longestSubstr = classifyProblem({
      slug: 'longest-substring-without-repeating-characters',
      title: 'Longest Substring Without Repeating Characters',
      topicTags: ['Hash Table', 'String', 'Sliding Window'],
    });
    assert.equal(longestSubstr.primaryTopic.label, 'Sliding Window');
    assert.ok(longestSubstr.secondaryTopics.some((t) => t.label === 'Hashing'));
  });

  it('prioritizes specialized DSA tags over generic Array/String tags', () => {
    const dp = classifyProblem({
      slug: 'coin-change',
      title: 'Coin Change',
      topicTags: ['Array', 'Dynamic Programming', 'Breadth-First Search'],
    });
    assert.equal(dp.primaryTopic.label, 'Dynamic Programming');

    const unionFind = classifyProblem({
      slug: 'number-of-provinces',
      title: 'Number of Provinces',
      topicTags: ['Depth-First Search', 'Breadth-First Search', 'Union Find', 'Graph'],
    });
    assert.equal(unionFind.primaryTopic.label, 'Union Find / DSU');
  });

  it('honors manual topic overrides and flags missing-tag problems for review', () => {
    const unknown = classifyProblem({
      slug: 'custom-mystery-problem',
      title: 'Mystery Challenge',
      topicTags: [],
    });
    assert.equal(unknown.needsManualReview, true);

    const overridden = classifyProblem(
      {
        slug: 'custom-mystery-problem',
        title: 'Mystery Challenge',
        topicTags: [],
      },
      { 'custom-mystery-problem': 'greedy' }
    );
    assert.equal(overridden.primaryTopic.id, 'greedy');
    assert.equal(overridden.needsManualReview, false);
    assert.equal(overridden.source, 'manual-override');
  });

  it('classifies Database, Bash / Shell, and JavaScript track problems without affecting DSA problems written in JS', () => {
    const sqlProb = classifyProblem({
      slug: 'combine-two-tables',
      title: 'Combine Two Tables',
      categoryTitle: 'Database',
      topicTags: ['Database'],
    });
    assert.equal(sqlProb.primaryTopic.id, 'database');

    const bashProb = classifyProblem({
      slug: 'tenth-line',
      title: 'Tenth Line',
      categoryTitle: 'Shell',
      topicTags: ['Shell'],
    });
    assert.equal(bashProb.primaryTopic.id, 'bash-shell');

    const jsTrackProb = classifyProblem({
      slug: 'counter',
      title: 'Counter',
      categoryTitle: 'JavaScript',
      topicTags: [],
      codeSnippets: [{ langSlug: 'javascript' }, { langSlug: 'typescript' }],
    });
    assert.equal(jsTrackProb.primaryTopic.id, 'javascript');

    // Algorithms problem written in JavaScript must stay in its DSA category
    const dsaInJs = classifyProblem({
      slug: 'two-sum',
      title: 'Two Sum',
      categoryTitle: 'Algorithms',
      topicTags: ['Array', 'Hash Table'],
      language: 'javascript',
    });
    assert.equal(dsaInJs.primaryTopic.id, 'arrays');
  });
});
