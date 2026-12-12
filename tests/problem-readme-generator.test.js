import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeComplexity,
  generateProblemReadme,
  parseProblemSections,
} from '../src/shared/problem-readme-generator.js';
import { DSA_TOPIC_BY_ID } from '../src/shared/constants.js';

const SAMPLE_HTML = `
<p>Given an array of integers <code>nums</code> and an integer <code>target</code>, return indices of the two numbers.</p>
<p><strong class="example">Example 1:</strong></p>
<pre><strong>Input:</strong> nums = [2,7,11,15], target = 9
<strong>Output:</strong> [0,1]
<strong>Explanation:</strong> Because nums[0] + nums[1] == 9, we return [0, 1].</pre>
<p><strong>Constraints:</strong></p>
<ul>
  <li><code>2 &lt;= nums.length &lt;= 10<sup>4</sup></code></li>
  <li><code>-10<sup>9</sup> &lt;= nums[i] &lt;= 10<sup>9</sup></code></li>
</ul>
<p><strong>Follow-up:</strong> Can you come up with an algorithm that is less than O(n<sup>2</sup>) time complexity?</p>
`;

describe('Problem Visual README & Complexity Analyzer', () => {
  it('parses problem description, examples/test cases, constraints, and follow-up from LeetCode HTML', () => {
    const sections = parseProblemSections(SAMPLE_HTML);
    assert.ok(sections.description.includes('`nums`'));
    assert.equal(sections.examples.length, 1);
    assert.ok(sections.examples[0].includes('nums = [2,7,11,15], target = 9'));
    assert.equal(sections.constraints.length, 2);
    assert.ok(sections.constraints[0].includes('<= 10^(4)'));
    assert.ok(sections.followUp.includes('Follow-up'));
  });

  it('extracts annotated complexity or estimates time/space complexity from code', () => {
    const annotated = analyzeComplexity(
      '# Time Complexity: O(n)\n# Space Complexity: O(n)\nclass Solution:\n    pass',
      { primaryTopic: DSA_TOPIC_BY_ID.arrays }
    );
    assert.equal(annotated.time, '`O(n)`');
    assert.equal(annotated.space, '`O(n)`');
    assert.equal(annotated.source, 'annotated');

    const nested = analyzeComplexity(
      'for (let i = 0; i < n; i++) {\n  for (let j = i + 1; j < n; j++) {}\n}',
      { primaryTopic: DSA_TOPIC_BY_ID.arrays }
    );
    assert.ok(nested.time.includes('O(n^2)'));
  });

  it('generates a complete visual README.md linking back to the clean code file', () => {
    const md = generateProblemReadme({
      problem: {
        number: '1',
        slug: 'two-sum',
        title: 'Two Sum',
        difficulty: 'Easy',
        language: 'python3',
        contentHtml: SAMPLE_HTML,
        exampleTestcaseList: ['[2,7,11,15]\n9'],
        runtime: '0 ms',
        runtimePercentile: 100,
        memory: '17.4 MB',
        memoryPercentile: 72.1,
        code: 'class Solution:\n    def twoSum(self, nums, target):\n        seen = {}\n        for i, x in enumerate(nums):\n            if target - x in seen:\n                return [seen[target - x], i]\n            seen[x] = i',
      },
      classification: {
        primaryTopic: DSA_TOPIC_BY_ID.arrays,
        secondaryTopics: [DSA_TOPIC_BY_ID.hashing],
        rawTags: ['Array', 'Hash Table'],
      },
      solutionFileName: '0001-two-sum.py',
    });

    assert.ok(md.includes('# [1. Two Sum](https://leetcode.com/problems/two-sum/)'));
    assert.ok(md.includes('0001-two-sum.py'));
    assert.ok(md.includes('## Problem Description'));
    assert.ok(md.includes('## Examples & Test Cases'));
    assert.ok(md.includes('## Constraints'));
    assert.ok(md.includes('## Complexity & Submission Metrics'));
    assert.ok(md.includes('0 ms (Beats 100.0%)'));
  });

  it('decodes surrogate-pair decimal and hex HTML entities without corruption', () => {
    const sections = parseProblemSections(
      '<p>Return smiley &#128512; and rocket &#x1F680; with &le; 10 items.</p>'
    );
    assert.ok(sections.description.includes('😀'));
    assert.ok(sections.description.includes('🚀'));
    assert.ok(sections.description.includes('<= 10'));
  });
});
