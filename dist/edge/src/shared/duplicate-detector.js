import { LANGUAGES } from './constants.js';

/**
 * Normalizes source code line endings for consistent cross-platform hashing
 * while preserving actual indentation and formatting.
 */
export function normalizeCodeForHash(code) {
  return String(code || '').replace(/\r\n/g, '\n').trimEnd();
}

/**
 * Computes a deterministic 64-bit hex fingerprint (or SHA-256 when subtle crypto is available).
 */
export async function hashCode(code) {
  const normalized = normalizeCodeForHash(code);
  if (globalThis.crypto?.subtle) {
    try {
      const bytes = new TextEncoder().encode(normalized);
      const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
      return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    } catch {
      // Fall through to deterministic FNV-1a pair
    }
  }
  return fnv1a64(normalized);
}

function fnv1a64(str) {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= ch + (i & 0xff);
    h2 = Math.imul(h2, 0x01000193) >>> 0;
  }
  return h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0');
}

export function normalizeLanguageKey(lang) {
  const raw = String(lang || '').trim().toLowerCase();
  if (LANGUAGES[raw]) return raw;
  const match = Object.entries(LANGUAGES).find(([, info]) => info.label.toLowerCase() === raw);
  return match ? match[0] : raw || 'txt';
}

export function buildProblemLanguageKey(slug, lang) {
  return `${String(slug || '').toLowerCase()}::${normalizeLanguageKey(lang)}`;
}

/**
 * Validates that captured code is complete and safe to upload.
 */
export function validateSourceCode(code) {
  if (typeof code !== 'string') {
    return { valid: false, reason: 'Source code is missing or not a string.' };
  }
  const trimmed = code.trim();
  if (trimmed.length < 5) {
    return { valid: false, reason: 'Source code appears empty or incomplete.' };
  }
  if (code.includes('\0')) {
    return { valid: false, reason: 'Source code contains invalid binary null bytes.' };
  }
  if (code.length > 512 * 1024) {
    return { valid: false, reason: 'Source code exceeds 512 KB safety limit.' };
  }
  return { valid: true, reason: null };
}

/**
 * Evaluates duplicate and versioning state against previously synced submissions.
 *
 * @param {object} submission
 * @param {Array<object>} existingSubmissions
 * @param {string} versioningPolicy 'overwrite' | 'versioned' | 'skip-if-language-exists'
 */
export async function evaluateDuplicatePolicy(
  submission,
  existingSubmissions = [],
  versioningPolicy = 'overwrite'
) {
  const codeHash = submission.codeHash || (await hashCode(submission.code));
  const langKey = normalizeLanguageKey(submission.language);
  const slug = String(submission.slug || '').toLowerCase();

  // 1. Exact same LeetCode submissionId already synced
  if (submission.submissionId) {
    const sameSubmissionId = existingSubmissions.find(
      (item) =>
        item.submissionId &&
        String(item.submissionId) === String(submission.submissionId) &&
        item.syncStatus === 'synced'
    );
    if (sameSubmissionId) {
      return {
        status: 'duplicate-submission-id',
        shouldUpload: false,
        codeHash,
        versionNumber: sameSubmissionId.version || 1,
        previousSubmission: sameSubmissionId,
        reason: `Submission #${submission.submissionId} was already synced.`,
      };
    }
  }

  const sameProblemAllLangs = existingSubmissions.filter(
    (item) => String(item.slug || '').toLowerCase() === slug && item.syncStatus === 'synced'
  );

  const sameProblemAndLang = sameProblemAllLangs.filter(
    (item) => normalizeLanguageKey(item.language) === langKey
  );

  // 2. Same problem + same language + identical code hash
  const exactCodeMatch = sameProblemAndLang.find((item) => item.codeHash === codeHash);
  if (exactCodeMatch) {
    return {
      status: 'exact-duplicate',
      shouldUpload: false,
      codeHash,
      versionNumber: exactCodeMatch.version || 1,
      previousSubmission: exactCodeMatch,
      reason: 'Identical solution for this problem and language is already synced.',
    };
  }

  // 3. Same problem + same language + updated code
  if (sameProblemAndLang.length > 0) {
    const latest = sameProblemAndLang[sameProblemAndLang.length - 1];
    const nextVersion = sameProblemAndLang.reduce(
      (max, item) => Math.max(max, item.version || 1),
      1
    ) + 1;

    if (versioningPolicy === 'skip-if-language-exists') {
      return {
        status: 'skipped-existing-language',
        shouldUpload: false,
        codeHash,
        versionNumber: latest.version || 1,
        previousSubmission: latest,
        reason: `A ${langKey} solution already exists and policy is set to skip updates.`,
      };
    }

    return {
      status: 'updated-solution',
      shouldUpload: true,
      codeHash,
      versionNumber: nextVersion,
      previousSubmission: latest,
      useVersionSuffix: versioningPolicy === 'versioned',
      reason:
        versioningPolicy === 'versioned'
          ? `Saving as new version v${nextVersion}.`
          : `Updating existing ${langKey} solution (v${nextVersion}).`,
    };
  }

  // 4. Same problem, different language
  if (sameProblemAllLangs.length > 0) {
    return {
      status: 'new-language',
      shouldUpload: true,
      codeHash,
      versionNumber: 1,
      previousSubmission: sameProblemAllLangs[sameProblemAllLangs.length - 1],
      useVersionSuffix: false,
      reason: `Adding new ${langKey} solution for existing problem.`,
    };
  }

  // 5. Completely new problem
  return {
    status: 'new-problem',
    shouldUpload: true,
    codeHash,
    versionNumber: 1,
    previousSubmission: null,
    useVersionSuffix: false,
    reason: 'New accepted problem solution.',
  };
}
