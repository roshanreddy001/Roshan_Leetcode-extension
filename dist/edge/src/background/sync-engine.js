import { classifyProblem, resolveTopicByInput } from '../shared/topic-classifier.js';
import {
  evaluateDuplicatePolicy,
  normalizeLanguageKey,
  validateSourceCode,
} from '../shared/duplicate-detector.js';
import {
  buildCommitMessage,
  buildSolutionPath,
  formatSolutionContent,
  getLanguageMeta,
  normalizeDifficulty,
} from '../shared/file-formatter.js';
import {
  generateCloudStateJson,
  generateProblemMetadataJson,
  generateRepositoryReadme,
} from '../shared/readme-generator.js';
import { generateProblemReadme } from '../shared/problem-readme-generator.js';
import { LANGUAGES, MAX_SYNC_LOGS, STORAGE_KEYS } from '../shared/constants.js';
import { compactSubmissionsForStorage } from '../shared/storage.js';
import { GitHubClient } from '../github/github-client.js';
import { LeetCodeImporter } from './leetcode-importer.js';

const MAX_RETRY_ATTEMPTS = 5;

export function mergeSyncLogs(remoteLogs = [], localLogs = []) {
  const map = new Map();
  const keyOf = (entry) =>
    entry.id || `${entry.timestamp || ''}|${entry.action || ''}|${entry.slug || ''}|${entry.message || ''}`;

  for (const item of remoteLogs) {
    if (item && typeof item === 'object') {
      map.set(keyOf(item), item);
    }
  }
  for (const item of localLogs) {
    if (item && typeof item === 'object') {
      map.set(keyOf(item), item);
    }
  }

  return Array.from(map.values())
    .sort((a, b) => new Date(b.timestamp || 0).getTime() - new Date(a.timestamp || 0).getTime())
    .slice(0, MAX_SYNC_LOGS);
}

export function mergeSubmissions(remoteSubmissions = [], localSubmissions = []) {
  const mergedMap = new Map();
  const seenSubmissionIds = new Set();
  const canonicalKeyOf = (s) =>
    `${(s.slug || '').toLowerCase()}::${getLanguageMeta(s.language).ext}::v${s.version || 1}`;
  const timeOf = (s) => new Date(s?.syncedAt || s?.submittedAt || 0).getTime();

  for (const r of remoteSubmissions) {
    if (!r || typeof r !== 'object') continue;
    if (r.submissionId) seenSubmissionIds.add(String(r.submissionId));
    mergedMap.set(canonicalKeyOf(r), r);
  }
  for (const l of localSubmissions) {
    if (!l || typeof l !== 'object') continue;
    const k = canonicalKeyOf(l);
    const prev = mergedMap.get(k);
    if (!prev && l.submissionId && seenSubmissionIds.has(String(l.submissionId))) {
      continue;
    }
    if (l.submissionId) seenSubmissionIds.add(String(l.submissionId));
    if (!prev) {
      mergedMap.set(k, l);
    } else if (timeOf(prev) > timeOf(l)) {
      // Remote record is newer: keep remote fields, preserving local code/submissionId if missing remotely
      mergedMap.set(k, {
        ...l,
        ...prev,
        code: prev.code || l.code,
        submissionId: prev.submissionId || l.submissionId || null,
      });
    } else {
      mergedMap.set(k, { ...prev, ...l });
    }
  }

  return Array.from(mergedMap.values()).sort((a, b) => timeOf(a) - timeOf(b));
}

export class SyncEngine {
  constructor({
    storage,
    createGitHubClient = (token) => new GitHubClient(token),
    createLeetCodeImporter = (opts) => new LeetCodeImporter(opts),
    onBadgeUpdate = null,
  }) {
    this.storage = storage;
    this.createGitHubClient = createGitHubClient;
    this.createLeetCodeImporter = createLeetCodeImporter;
    this.onBadgeUpdate = onBadgeUpdate;
    this._syncChain = Promise.resolve();
  }

  async handleProblemDetected(problem) {
    if (!problem || !problem.slug) {
      return { ok: false, error: 'Missing problem slug' };
    }
    const [overrides, settings] = await Promise.all([
      this.storage.getTopicOverrides(),
      this.storage.getSettings(),
    ]);

    const classification = classifyProblem(problem, overrides);
    const enriched = {
      ...problem,
      difficulty: normalizeDifficulty(problem.difficulty),
      classification,
      detectedAt: new Date().toISOString(),
    };
    await this.storage.setCurrentProblem(enriched);
    return { ok: true, problem: enriched, showOverlay: settings.showLeetCodeOverlay !== false };
  }

  async handleNonAcceptedSubmission(submission) {
    const statusMsg = submission?.statusMsg || 'Not Accepted';
    await this.storage.appendSyncLog({
      level: 'info',
      action: 'ignored-non-accepted',
      slug: submission?.slug || '',
      title: submission?.title || submission?.slug || '',
      statusMsg,
      message: `Ignored ${statusMsg} submission (only Accepted solutions are uploaded).`,
    });
    return { status: 'ignored', message: `${statusMsg} ignored` };
  }

  processAcceptedSubmission(submission, options = {}) {
    const task = this._syncChain.then(() =>
      this._processAcceptedSubmissionInternal(submission, options)
    );
    this._syncChain = task.catch(() => {});
    return task;
  }

  async _fetchRemoteLedgerAndState(gh, owner, repo, branch) {
    if (typeof gh?.getFileContent !== 'function') {
      return { remoteState: null, remoteLogs: [] };
    }
    const [stateFile, logsFile] = await Promise.all([
      gh.getFileContent(owner, repo, '.leetcode-autosync/state.json', branch).catch(() => null),
      gh.getFileContent(owner, repo, '.leetcode-autosync/sync-logs.json', branch).catch(() => null),
    ]);
    let remoteState = null;
    if (stateFile?.content) {
      try {
        const parsed = JSON.parse(stateFile.content);
        if (parsed && typeof parsed === 'object') remoteState = parsed;
      } catch {
        // Ignore malformed remote state
      }
    }
    let remoteLogs = [];
    if (logsFile?.content) {
      try {
        const parsed = JSON.parse(logsFile.content);
        if (Array.isArray(parsed)) remoteLogs = parsed;
      } catch {
        // Ignore malformed remote logs
      }
    }
    return { remoteState, remoteLogs };
  }

  async _processAcceptedSubmissionInternal(
    submission,
    { isRetry = false, forceUpload = false, ignoreAutoSync = false } = {}
  ) {
    // 1. Strict Accepted guard
    const statusCode = Number(submission?.statusCode);
    const statusMsg = String(submission?.statusMsg || '');
    const isAccepted =
      Boolean(submission?.isAccepted) || statusCode === 10 || statusMsg.toLowerCase() === 'accepted';
    if (!isAccepted) {
      return this.handleNonAcceptedSubmission(submission);
    }

    // 2. Validate extracted source code
    const validation = validateSourceCode(submission.code);
    if (!validation.valid) {
      await this.storage.appendSyncLog({
        level: 'error',
        action: 'validation-failed',
        slug: submission.slug,
        title: submission.title,
        message: validation.reason,
      });
      return { status: 'error', message: validation.reason };
    }

    const [settings, auth, existingSubmissions, overrides, existingLogs, revisions] = await Promise.all([
      this.storage.getSettings(),
      this.storage.getGitHubAuth(),
      this.storage.getSubmissions(),
      this.storage.getTopicOverrides(),
      this.storage.getSyncLogs(),
      this.storage.getRevisions(),
    ]);

    if (!settings.autoSync && !ignoreAutoSync && !forceUpload) {
      return { status: 'skipped', message: 'Auto-sync is paused in Settings.' };
    }

    // 3. Classify primary + secondary topics & official difficulty
    const difficulty = normalizeDifficulty(submission.difficulty);
    const classification = classifyProblem(submission, overrides);
    const langKey = normalizeLanguageKey(submission.language);
    const langMeta = getLanguageMeta(langKey);

    // 4. Duplicate & versioning check
    const dup = await evaluateDuplicatePolicy(
      { ...submission, language: langKey },
      existingSubmissions,
      settings.versioningPolicy
    );

    if (!dup.shouldUpload && !forceUpload) {
      await this.storage.appendSyncLog({
        level: 'info',
        action: dup.status,
        slug: submission.slug,
        title: submission.title,
        message: dup.reason,
      });
      return { status: 'duplicate', duplicateStatus: dup.status, message: dup.reason };
    }

    // 5. Ensure GitHub is configured
    if (!auth?.token || !auth?.repoOwner || !auth?.repoName) {
      const reason = 'GitHub repository is not connected. Open Dashboard → GitHub to configure.';
      await this.enqueueRetry(submission, reason, { attempts: 0, requiresAuth: true });
      await this.storage.appendSyncLog({
        level: 'warning',
        action: 'queued-unconfigured',
        slug: submission.slug,
        title: submission.title,
        message: reason,
      });
      return { status: 'queued', message: 'Saved to retry queue (connect GitHub to upload).' };
    }

    // 6. Generate path, formatted content, and commit message
    const pathInfo = buildSolutionPath({
      number: submission.number,
      slug: submission.slug,
      title: submission.title,
      difficulty,
      primaryTopic: classification.primaryTopic,
      language: langKey,
      versionNumber: dup.versionNumber,
      useVersionSuffix: dup.useVersionSuffix,
      folderStyle: settings.folderStyle,
    });

    const formattedContent = formatSolutionContent(
      { ...submission, difficulty, language: langKey },
      classification,
      settings
    );
    const commitMessage = buildCommitMessage(
      { ...submission, difficulty, language: langKey },
      classification,
      settings
    );

    const record = {
      id: `${submission.slug}-${langKey}-${Date.now()}`,
      submissionId: submission.submissionId ? String(submission.submissionId) : null,
      number: submission.number ? String(submission.number) : '',
      slug: submission.slug,
      title: submission.title || submission.slug,
      difficulty,
      primaryTopicId: classification.primaryTopic.id,
      primaryTopicLabel: classification.primaryTopic.label,
      secondaryTopics: classification.secondaryTopics.map((t) => t.label),
      rawTags: classification.rawTags,
      language: langKey,
      languageLabel: langMeta.label,
      code: submission.code,
      codeHash: dup.codeHash,
      version: dup.versionNumber,
      duplicateStatus: dup.status,
      filePath: pathInfo.filePath,
      runtime: submission.runtime || null,
      runtimePercentile: submission.runtimePercentile ?? null,
      memory: submission.memory || null,
      memoryPercentile: submission.memoryPercentile ?? null,
      url: submission.url || `https://leetcode.com/problems/${submission.slug}/`,
      submittedAt: submission.submittedAt || new Date().toISOString(),
      syncedAt: new Date().toISOString(),
      syncStatus: 'synced',
      commitMessage,
    };

    const gh = this.createGitHubClient(auth.token);
    const branch = auth.branch || settings.defaultBranch || 'main';

    // Pull any unseen remote state/logs from other devices before generating repo files
    const { remoteState, remoteLogs } = await this._fetchRemoteLedgerAndState(
      gh,
      auth.repoOwner,
      auth.repoName,
      branch
    );
    const mergedExistingSubmissions =
      Array.isArray(remoteState?.submissions) && remoteState.submissions.length > 0
        ? mergeSubmissions(remoteState.submissions, existingSubmissions)
        : existingSubmissions;
    const mergedRevisions =
      remoteState?.revisions && typeof remoteState.revisions === 'object'
        ? { ...remoteState.revisions, ...revisions }
        : revisions;
    const mergedOverrides =
      remoteState?.topicOverrides && typeof remoteState.topicOverrides === 'object'
        ? { ...remoteState.topicOverrides, ...overrides }
        : overrides;

    const nextSubmissions = [...mergedExistingSubmissions, record];
    const filesToCommit = [{ path: pathInfo.filePath, content: formattedContent }];

    if (settings.includeProblemNotes !== false) {
      filesToCommit.push({
        path: pathInfo.readmePath,
        content: generateProblemReadme({
          problem: { ...submission, ...record },
          classification,
          solutionFileName: pathInfo.fileName,
        }),
      });
    }

    const newLogEntry = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      timestamp: record.syncedAt,
      level: 'success',
      action: isRetry ? 'retry-synced' : 'synced',
      slug: record.slug,
      title: record.title,
      filePath: record.filePath,
      message: `Synced ${record.number ? `#${record.number} ` : ''}${record.title} → ${record.filePath}`,
    };
    const projectedLogs = mergeSyncLogs(remoteLogs, [newLogEntry, ...existingLogs]);

    // Always persist immutable progression ledger & cloud state on GitHub
    filesToCommit.push(
      {
        path: '.leetcode-autosync/sync-logs.json',
        content: JSON.stringify(projectedLogs, null, 2),
      },
      {
        path: '.leetcode-autosync/state.json',
        content: generateCloudStateJson({
          submissions: nextSubmissions,
          revisions: mergedRevisions,
          topicOverrides: mergedOverrides,
          settings,
        }),
      }
    );

    if (settings.updateRepoReadme !== false) {
      filesToCommit.push(
        {
          path: 'README.md',
          content: generateRepositoryReadme(nextSubmissions, settings, {
            fullName: `${auth.repoOwner}/${auth.repoName}`,
          }),
        },
        {
          path: '.leetcode-autosync/metadata.json',
          content: generateProblemMetadataJson(nextSubmissions),
        }
      );
    }

    // 7. Commit atomically to GitHub
    try {
      const commitRes = await gh.commitFilesBatch({
        owner: auth.repoOwner,
        repo: auth.repoName,
        branch,
        message: commitMessage,
        files: filesToCommit,
      });

      record.commitSha = commitRes?.commitSha || null;
      if (remoteState) {
        if (mergedExistingSubmissions.length !== existingSubmissions.length) {
          await this.storage.setValue(STORAGE_KEYS.SUBMISSIONS, mergedExistingSubmissions);
        }
        if (Object.keys(mergedRevisions).length !== Object.keys(revisions).length) {
          await this.storage.setValue(STORAGE_KEYS.REVISIONS, mergedRevisions);
        }
        if (Object.keys(mergedOverrides).length !== Object.keys(overrides).length) {
          await this.storage.setValue(STORAGE_KEYS.TOPIC_OVERRIDES, mergedOverrides);
        }
      }
      await this.storage.addSubmission(record);
      await this.removeFromRetryQueue(submission);

      if (remoteLogs.length > 0) {
        await this.storage.setValue(STORAGE_KEYS.SYNC_LOGS, projectedLogs);
      } else {
        await this.storage.appendSyncLog({
          ...newLogEntry,
          commitSha: record.commitSha,
        });
      }

      await this.onBadgeUpdate?.('✓', '#16a34a');
      return {
        status: 'synced',
        filePath: record.filePath,
        record,
        message: `Synced to ${record.filePath}`,
      };
    } catch (err) {
      const errorMsg = err?.message || 'GitHub upload failed';
      await this.enqueueRetry(submission, errorMsg, {
        attempts: (submission._retryAttempts || 0) + 1,
        isRateLimit: Boolean(err?.isRateLimit),
        resetAt: err?.resetAt || null,
      });
      await this.storage.appendSyncLog({
        level: 'error',
        action: 'sync-failed',
        slug: submission.slug,
        title: submission.title,
        status: err?.status || 0,
        message: errorMsg,
      });
      await this.onBadgeUpdate?.('!', '#dc2626');
      return {
        status: 'error',
        queued: true,
        message: errorMsg,
      };
    }
  }

  async enqueueRetry(submission, errorMessage, meta = {}) {
    const queue = await this.storage.getRetryQueue();
    const key = `${submission.slug}::${submission.submissionId || normalizeLanguageKey(submission.language)}`;
    const attempts = meta.attempts ?? 1;
    const backoffMinutes = Math.min(60, 2 ** Math.min(attempts, 5));
    const nextRetryAt =
      meta.resetAt || new Date(Date.now() + backoffMinutes * 60 * 1000).toISOString();

    const filtered = queue.filter((q) => q.key !== key);
    filtered.push({
      key,
      submission: { ...submission, _retryAttempts: attempts },
      attempts,
      maxRetriesReached: attempts >= MAX_RETRY_ATTEMPTS,
      lastError: errorMessage,
      requiresAuth: Boolean(meta.requiresAuth),
      failedAt: new Date().toISOString(),
      nextRetryAt,
    });
    await this.storage.setRetryQueue(filtered);
    return filtered;
  }

  async removeFromRetryQueue(submission) {
    const queue = await this.storage.getRetryQueue();
    const key = `${submission.slug}::${submission.submissionId || normalizeLanguageKey(submission.language)}`;
    const filtered = queue.filter((q) => q.key !== key);
    if (filtered.length !== queue.length) {
      await this.storage.setRetryQueue(filtered);
    }
  }

  async retryQueuedSubmissions({ forceAll = false } = {}) {
    const queue = await this.storage.getRetryQueue();
    if (!queue.length) return { processed: 0, succeeded: 0, remaining: 0 };

    const auth = await this.storage.getGitHubAuth();
    if (!auth?.token || !auth?.repoOwner || !auth?.repoName) {
      return { processed: 0, succeeded: 0, remaining: queue.length };
    }

    const now = Date.now();
    let processed = 0;
    let succeeded = 0;
    const stillFailed = [];

    for (const item of queue) {
      const due = forceAll || new Date(item.nextRetryAt || 0).getTime() <= now;
      const exhausted = !forceAll && item.attempts >= MAX_RETRY_ATTEMPTS;
      if (!due || exhausted) {
        stillFailed.push(item);
        continue;
      }
      processed += 1;
      const res = await this.processAcceptedSubmission(
        { ...item.submission, _retryAttempts: item.attempts },
        { isRetry: true, ignoreAutoSync: true }
      );
      if (res.status === 'synced' || res.status === 'duplicate') {
        succeeded += 1;
      } else {
        // Re-read or keep incremented error entry
        const updatedQueue = await this.storage.getRetryQueue();
        const refreshed = updatedQueue.find((q) => q.key === item.key);
        if (refreshed) stillFailed.push(refreshed);
      }
    }

    // Deduplicate final queue state
    const dedupMap = new Map(stillFailed.map((item) => [item.key, item]));
    const finalQueue = Array.from(dedupMap.values());
    await this.storage.setRetryQueue(finalQueue);
    return { processed, succeeded, remaining: finalQueue.length };
  }

  /**
   * Backs up submissions, revisions, topic overrides, and non-secret settings to GitHub
   * (.leetcode-autosync/state.json) so data survives browser/extension removal.
   */
  async backupStateToGitHub() {
    const [auth, settings, submissions, revisions, overrides, localLogs] = await Promise.all([
      this.storage.getGitHubAuth(),
      this.storage.getSettings(),
      this.storage.getSubmissions(),
      this.storage.getRevisions(),
      this.storage.getTopicOverrides(),
      this.storage.getSyncLogs(),
    ]);
    if (!auth?.token || !auth?.repoOwner || !auth?.repoName) {
      return { ok: false, error: 'GitHub repository is not connected.' };
    }
    const gh = this.createGitHubClient(auth.token);
    const branch = auth.branch || settings.defaultBranch || 'main';

    let remoteLogs = [];
    if (typeof gh.getFileContent === 'function') {
      const remoteLogsFile = await gh
        .getFileContent(auth.repoOwner, auth.repoName, '.leetcode-autosync/sync-logs.json', branch)
        .catch(() => null);
      if (remoteLogsFile?.content) {
        try {
          const parsed = JSON.parse(remoteLogsFile.content);
          if (Array.isArray(parsed)) remoteLogs = parsed;
        } catch {
          // Ignore malformed log file
        }
      }
    }

    const backupLogEntry = {
      id: `${Date.now()}-backup`,
      timestamp: new Date().toISOString(),
      level: 'success',
      action: 'cloud-backup',
      message: `Backed up ${submissions.length} submission(s), revision notes, and audit logs to GitHub.`,
    };
    const mergedLogs = mergeSyncLogs(remoteLogs, [backupLogEntry, ...localLogs]);

    const commitRes = await gh.commitFilesBatch({
      owner: auth.repoOwner,
      repo: auth.repoName,
      branch,
      message: 'chore: backup LeetCode AutoSync dashboard state & audit ledger',
      files: [
        {
          path: '.leetcode-autosync/state.json',
          content: generateCloudStateJson({
            submissions,
            revisions,
            topicOverrides: overrides,
            settings,
          }),
        },
        {
          path: '.leetcode-autosync/sync-logs.json',
          content: JSON.stringify(mergedLogs, null, 2),
        },
        {
          path: '.leetcode-autosync/metadata.json',
          content: generateProblemMetadataJson(submissions),
        },
        {
          path: 'README.md',
          content: generateRepositoryReadme(submissions, settings, {
            fullName: `${auth.repoOwner}/${auth.repoName}`,
          }),
        },
      ],
    });
    await this.storage.setValue(STORAGE_KEYS.SYNC_LOGS, mergedLogs);
    return { ok: true, count: submissions.length, commitSha: commitRes?.commitSha || null };
  }

  /**
   * Restores dashboard state from GitHub (.leetcode-autosync/state.json, metadata.json, or repo tree).
   */
  async restoreFromGitHub() {
    const [auth, settings, localSubmissions, localRevisions, localOverrides, localLogs] =
      await Promise.all([
        this.storage.getGitHubAuth(),
        this.storage.getSettings(),
        this.storage.getSubmissions(),
        this.storage.getRevisions(),
        this.storage.getTopicOverrides(),
        this.storage.getSyncLogs(),
      ]);

    if (!auth?.token || !auth?.repoOwner || !auth?.repoName) {
      return { ok: false, error: 'GitHub repository is not connected.' };
    }

    const gh = this.createGitHubClient(auth.token);
    const branch = auth.branch || settings.defaultBranch || 'main';

    let remoteSubmissions = [];
    let remoteRevisions = {};
    let remoteOverrides = {};
    let source = 'none';

    const stateFile = await gh.getFileContent(
      auth.repoOwner,
      auth.repoName,
      '.leetcode-autosync/state.json',
      branch
    );

    if (stateFile?.content) {
      try {
        const parsed = JSON.parse(stateFile.content);
        remoteSubmissions = Array.isArray(parsed.submissions) ? parsed.submissions : [];
        remoteRevisions = parsed.revisions && typeof parsed.revisions === 'object' ? parsed.revisions : {};
        remoteOverrides =
          parsed.topicOverrides && typeof parsed.topicOverrides === 'object'
            ? parsed.topicOverrides
            : {};
        source = 'state.json';
      } catch {
        // Fall through to metadata.json
      }
    }

    if (remoteSubmissions.length === 0) {
      const metaFile = await gh.getFileContent(
        auth.repoOwner,
        auth.repoName,
        '.leetcode-autosync/metadata.json',
        branch
      );
      if (metaFile?.content) {
        try {
          const parsed = JSON.parse(metaFile.content);
          const problems = Array.isArray(parsed.problems) ? parsed.problems : [];
          remoteSubmissions = problems.map((p, idx) => {
            const topic = resolveTopicByInput(p.primaryTopic);
            const firstLang = Array.isArray(p.languages) && p.languages[0] ? p.languages[0] : 'python3';
            return {
              id: `restored-meta-${p.slug}-${idx}`,
              number: p.number || '',
              slug: p.slug,
              title: p.title || p.slug,
              difficulty: normalizeDifficulty(p.difficulty),
              primaryTopicId: topic?.id || 'arrays',
              primaryTopicLabel: topic?.label || p.primaryTopic || 'Arrays',
              secondaryTopics: p.secondaryTopics || [],
              language: normalizeLanguageKey(firstLang),
              languageLabel: firstLang,
              filePath: p.filePath || '',
              runtime: p.runtime || null,
              memory: p.memory || null,
              url: p.url || `https://leetcode.com/problems/${p.slug}/`,
              syncedAt: p.lastSyncedAt || parsed.updatedAt || new Date().toISOString(),
              submittedAt: p.lastSyncedAt || parsed.updatedAt || new Date().toISOString(),
              syncStatus: 'synced',
              version: 1,
            };
          });
          if (remoteSubmissions.length > 0) source = 'metadata.json';
        } catch {
          // Fall through to repo tree scan
        }
      }
    }

    if (remoteSubmissions.length === 0) {
      const tree = await gh.getRepoTree(auth.repoOwner, auth.repoName, branch);
      const extToLang = Object.entries(LANGUAGES).reduce((acc, [k, v]) => {
        if (!acc[v.ext]) acc[v.ext] = { key: k, label: v.label };
        return acc;
      }, {});

      for (const item of tree) {
        if (item.type !== 'blob') continue;
        // Match <Topic>/<Difficulty>/<0001-slug>/<file>.<ext> or <Topic>/<Difficulty>/<0001-slug>.<ext>
        const parts = String(item.path || '').split('/');
        if (parts.length < 3 || parts[0].startsWith('.')) continue;
        const fileName = parts[parts.length - 1];
        if (fileName === '.gitkeep' || fileName.toLowerCase() === 'readme.md') continue;
        const topic = resolveTopicByInput(parts[0]);
        const diff = normalizeDifficulty(parts[1]);
        const match = fileName.match(/^(\d+)-([a-z0-9-]+?)(?:\.v(\d+))?\.([a-z0-9]+)$/i);
        if (!topic || !match) continue;
        const [, numStr, slug, verStr, ext] = match;
        const langInfo = extToLang[ext.toLowerCase()] || { key: ext, label: ext.toUpperCase() };
        remoteSubmissions.push({
          id: `restored-tree-${slug}-${langInfo.key}-${verStr || 1}`,
          number: String(Number.parseInt(numStr, 10) || ''),
          slug,
          title: slug
            .split('-')
            .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
            .join(' '),
          difficulty: diff,
          primaryTopicId: topic.id,
          primaryTopicLabel: topic.label,
          secondaryTopics: [],
          language: langInfo.key,
          languageLabel: langInfo.label,
          filePath: item.path,
          url: `https://leetcode.com/problems/${slug}/`,
          syncedAt: new Date().toISOString(),
          submittedAt: new Date().toISOString(),
          syncStatus: 'synced',
          version: Number(verStr || 1),
        });
      }
      if (remoteSubmissions.length > 0) source = 'repo-tree';
    }

    // Merge remote + local submissions cleanly by canonical problem+extension+version key
    const mergedSubmissions = compactSubmissionsForStorage(
      mergeSubmissions(remoteSubmissions, localSubmissions)
    );
    const mergedRevisions = { ...remoteRevisions, ...localRevisions };
    const mergedOverrides = { ...remoteOverrides, ...localOverrides };

    await Promise.all([
      this.storage.setValue(STORAGE_KEYS.SUBMISSIONS, mergedSubmissions),
      this.storage.setValue(STORAGE_KEYS.REVISIONS, mergedRevisions),
      this.storage.setValue(STORAGE_KEYS.TOPIC_OVERRIDES, mergedOverrides),
    ]);

    // Always merge immutable progression logs from GitHub + local storage
    const logsFile = await gh.getFileContent(
      auth.repoOwner,
      auth.repoName,
      '.leetcode-autosync/sync-logs.json',
      branch
    );
    let remoteLogs = [];
    if (logsFile?.content) {
      try {
        const parsedLogs = JSON.parse(logsFile.content);
        if (Array.isArray(parsedLogs)) remoteLogs = parsedLogs;
      } catch {
        // Ignore malformed log file
      }
    }
    const mergedLogs = mergeSyncLogs(remoteLogs, localLogs);
    await this.storage.setValue(STORAGE_KEYS.SYNC_LOGS, mergedLogs);

    await this.storage.appendSyncLog({
      level: 'info',
      action: 'cloud-restore',
      message: `Restored ${remoteSubmissions.length} record(s) from GitHub (${source}). Total synced: ${mergedSubmissions.length}.`,
    });

    return {
      ok: true,
      source,
      restoredCount: remoteSubmissions.length,
      totalCount: mergedSubmissions.length,
    };
  }

  async fetchSolutionCode(filePath) {
    if (!filePath) return { ok: false, error: 'Missing file path' };
    const [auth, settings] = await Promise.all([
      this.storage.getGitHubAuth(),
      this.storage.getSettings(),
    ]);
    if (!auth?.token || !auth?.repoOwner || !auth?.repoName) {
      return { ok: false, error: 'GitHub is not connected.' };
    }
    const gh = this.createGitHubClient(auth.token);
    const branch = auth.branch || settings.defaultBranch || 'main';
    const file = await gh.getFileContent(auth.repoOwner, auth.repoName, filePath, branch);
    if (!file) return { ok: false, error: 'File not found on GitHub.' };
    return { ok: true, content: file.content };
  }

  /**
   * Scans the user's LeetCode account submission history for a specific date or date range
   * (catches mobile / other-device Accepted submissions) and checks duplicate status.
   */
  async scanMissedSubmissions({ startDate, endDate = startDate, origin = 'https://leetcode.com' }) {
    const importer = this.createLeetCodeImporter({ origin });
    const scan = await importer.fetchSubmissionsInDateRange({ startDate, endDate });
    const [settings, existingSubmissions] = await Promise.all([
      this.storage.getSettings(),
      this.storage.getSubmissions(),
    ]);

    // Collapse multiple submissions for the same (slug, language) in the scanned range to latest
    const latestPerSlugLang = new Map();
    for (const sub of scan.submissions) {
      const key = `${sub.slug}::${normalizeLanguageKey(sub.language)}`;
      latestPerSlugLang.set(key, sub);
    }

    const candidates = [];
    for (const sub of latestPerSlugLang.values()) {
      const dup = await evaluateDuplicatePolicy(
        sub,
        existingSubmissions,
        settings.versioningPolicy
      );
      candidates.push({
        ...sub,
        duplicateStatus: dup.status,
        shouldUpload: dup.shouldUpload,
        dupReason: dup.reason,
      });
    }

    return {
      ok: true,
      startDate,
      endDate,
      pagesScanned: scan.pagesScanned,
      totalFound: candidates.length,
      pendingCount: candidates.filter((c) => c.shouldUpload).length,
      items: candidates.sort(
        (a, b) => new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime()
      ),
    };
  }

  /**
   * Enriches missed Accepted submissions from LeetCode for a date/range and syncs them to GitHub
   * preserving their exact original submission date.
   */
  async importMissedSubmissions({
    startDate,
    endDate = startDate,
    origin = 'https://leetcode.com',
    submissionIds = null,
    commitDelayMs = 450,
  }) {
    const scan = await this.scanMissedSubmissions({ startDate, endDate, origin });
    const filterSet = Array.isArray(submissionIds)
      ? new Set(submissionIds.map(String))
      : null;

    const toImport = scan.items.filter(
      (item) => item.shouldUpload && (!filterSet || filterSet.has(String(item.submissionId)))
    );

    const importer = this.createLeetCodeImporter({ origin });
    const metaCache = new Map();
    let syncedCount = 0;
    let skippedCount = scan.items.length - toImport.length;
    let failedCount = 0;
    let metadataWarningCount = 0;
    const results = [];

    for (let i = 0; i < toImport.length; i++) {
      const item = toImport[i];
      if (i > 0 && commitDelayMs > 0) {
        await new Promise((r) => setTimeout(r, commitDelayMs));
      }

      if (!metaCache.has(item.slug)) {
        metaCache.set(item.slug, await importer.fetchQuestionMetadata(item.slug));
      }
      const fetchedMeta = metaCache.get(item.slug);
      const metadataMissing = !fetchedMeta;
      if (metadataMissing) metadataWarningCount += 1;
      const meta = fetchedMeta || {};

      const res = await this.processAcceptedSubmission(
        {
          ...meta,
          ...item,
          number: meta.number || '',
          title: meta.title || item.title,
          difficulty: meta.difficulty || 'Medium',
          topicTags: meta.topicTags || [],
          categoryTitle: meta.categoryTitle || '',
          codeSnippets: meta.codeSnippets || [],
          contentHtml: meta.contentHtml || '',
          exampleTestcaseList: meta.exampleTestcaseList || [],
          hints: meta.hints || [],
        },
        { ignoreAutoSync: true }
      );

      if (res.status === 'synced') syncedCount += 1;
      else if (res.status === 'duplicate' || res.status === 'skipped') skippedCount += 1;
      else failedCount += 1;

      results.push({
        submissionId: item.submissionId,
        slug: item.slug,
        title: meta.title || item.title,
        submittedAt: item.submittedAt,
        status: res.status,
        filePath: res.filePath || null,
        metadataMissing,
        message: metadataMissing
          ? `${res.message || res.status} (GraphQL metadata unavailable — filed with fallback topic/number)`
          : res.message,
      });
    }

    await this.storage.appendSyncLog({
      level: failedCount > 0 || metadataWarningCount > 0 ? 'warning' : 'info',
      action: 'mobile-date-import',
      message: `Date import (${startDate}${endDate !== startDate ? ` → ${endDate}` : ''}): synced ${syncedCount}, skipped ${skippedCount}, failed ${failedCount}${metadataWarningCount > 0 ? `, metadata fallback: ${metadataWarningCount}` : ''}.`,
    });

    return {
      ok: true,
      startDate,
      endDate,
      foundCount: scan.totalFound,
      syncedCount,
      skippedCount,
      failedCount,
      metadataWarningCount,
      results,
    };
  }
}
