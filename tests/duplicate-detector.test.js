import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateDuplicatePolicy,
  hashCode,
  validateSourceCode,
} from '../src/shared/duplicate-detector.js';

describe('Duplicate Prevention & Source Validation', () => {
  it('validates complete code and rejects empty or corrupt payloads', () => {
    assert.equal(validateSourceCode('').valid, false);
    assert.equal(validateSourceCode('   \n ').valid, false);
    assert.equal(validateSourceCode('abc\0def').valid, false);
    assert.equal(validateSourceCode('class Solution:\n    pass').valid, true);
  });

  it('handles exact duplicates, resubmissions, versioning, and multi-language solutions', async () => {
    const codeV1 = 'class Solution:\n    def twoSum(self, nums, target):\n        return [0, 1]';
    const hashV1 = await hashCode(codeV1);
    const existing = [
      {
        submissionId: '1001',
        slug: 'two-sum',
        language: 'python3',
        codeHash: hashV1,
        version: 1,
        syncStatus: 'synced',
      },
    ];

    // 1. Same submissionId
    const sameId = await evaluateDuplicatePolicy(
      { submissionId: '1001', slug: 'two-sum', language: 'python3', code: codeV1 },
      existing
    );
    assert.equal(sameId.shouldUpload, false);
    assert.equal(sameId.status, 'duplicate-submission-id');

    // 2. Different submissionId, identical code (whitespace CRLF normalized)
    const exactCode = await evaluateDuplicatePolicy(
      {
        submissionId: '1002',
        slug: 'two-sum',
        language: 'python3',
        code: codeV1.replace(/\n/g, '\r\n') + '\n',
      },
      existing
    );
    assert.equal(exactCode.shouldUpload, false);
    assert.equal(exactCode.status, 'exact-duplicate');

    // 3. Updated solution in same language (overwrite vs versioned vs skip)
    const codeV2 = 'class Solution:\n    def twoSum(self, nums, target):\n        seen = {}\n        return []';
    const updatedOverwrite = await evaluateDuplicatePolicy(
      { submissionId: '1003', slug: 'two-sum', language: 'python3', code: codeV2 },
      existing,
      'overwrite'
    );
    assert.equal(updatedOverwrite.shouldUpload, true);
    assert.equal(updatedOverwrite.versionNumber, 2);
    assert.equal(updatedOverwrite.useVersionSuffix, false);

    const updatedVersioned = await evaluateDuplicatePolicy(
      { submissionId: '1003', slug: 'two-sum', language: 'python3', code: codeV2 },
      existing,
      'versioned'
    );
    assert.equal(updatedVersioned.shouldUpload, true);
    assert.equal(updatedVersioned.versionNumber, 2);
    assert.equal(updatedVersioned.useVersionSuffix, true);

    const updatedSkip = await evaluateDuplicatePolicy(
      { submissionId: '1003', slug: 'two-sum', language: 'python3', code: codeV2 },
      existing,
      'skip-if-language-exists'
    );
    assert.equal(updatedSkip.shouldUpload, false);

    // 4. Different language for same problem
    const cppSol = await evaluateDuplicatePolicy(
      {
        submissionId: '1004',
        slug: 'two-sum',
        language: 'cpp',
        code: 'class Solution { public: vector<int> twoSum(...) {} };',
      },
      existing
    );
    assert.equal(cppSol.shouldUpload, true);
    assert.equal(cppSol.status, 'new-language');
    assert.equal(cppSol.versionNumber, 1);
  });
});
