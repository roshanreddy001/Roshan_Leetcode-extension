import { browserAPI } from './browser-api.js';
import {
  DEFAULT_SETTINGS,
  MAX_HISTORY_VERSIONS_PER_KEY,
  MAX_SYNC_LOGS,
  STORAGE_KEYS,
} from './constants.js';
import { getLanguageMeta } from './file-formatter.js';

const DEFAULT_MAX_INLINE_CODE_SUBMISSIONS = 100;

/**
 * Caps stored versions per (slug, extension) to MAX_HISTORY_VERSIONS_PER_KEY and strips
 * redundant inline `code` strings from older synced submissions (keeping `codeHash` and
 * `filePath` so duplicate detection works and GitHub remains the source of truth).
 */
export function compactSubmissionsForStorage(
  submissions = [],
  {
    maxVersionsPerKey = MAX_HISTORY_VERSIONS_PER_KEY,
    maxInlineCodeCount = DEFAULT_MAX_INLINE_CODE_SUBMISSIONS,
  } = {}
) {
  if (!Array.isArray(submissions) || submissions.length === 0) return [];

  // 1. Cap versions per (slug, file extension) keeping the latest entries
  const grouped = new Map();
  const passthrough = [];
  for (const item of submissions) {
    if (!item || typeof item !== 'object') continue;
    if (!item.slug) {
      passthrough.push(item);
      continue;
    }
    const key = `${String(item.slug).toLowerCase()}::${getLanguageMeta(item.language).ext}`;
    if (!grouped.has(key)) grouped.set(key, []);
    grouped.get(key).push(item);
  }

  const capped = [...passthrough];
  for (const list of grouped.values()) {
    if (list.length <= maxVersionsPerKey) {
      capped.push(...list);
    } else {
      const sorted = [...list].sort(
        (a, b) =>
          new Date(a.syncedAt || a.submittedAt || 0).getTime() -
          new Date(b.syncedAt || b.submittedAt || 0).getTime()
      );
      capped.push(...sorted.slice(-maxVersionsPerKey));
    }
  }

  // Sort chronologically (oldest -> newest)
  capped.sort(
    (a, b) =>
      new Date(a.syncedAt || a.submittedAt || 0).getTime() -
      new Date(b.syncedAt || b.submittedAt || 0).getTime()
  );

  // 2. Strip inline code on older synced submissions that already have a GitHub filePath
  const inlineThreshold = Math.max(0, capped.length - maxInlineCodeCount);
  return capped.map((item, idx) => {
    if (idx < inlineThreshold && item.syncStatus === 'synced' && item.filePath && item.code) {
      const copy = { ...item };
      delete copy.code;
      return copy;
    }
    return item;
  });
}

/**
 * Abstracted storage layer using browser.storage.local (with in-memory fallback for Node tests).
 */
export function createMemoryStorageBackend(initial = {}) {
  const store = { ...initial };
  return {
    async get(keys) {
      if (typeof keys === 'string') {
        return { [keys]: store[keys] };
      }
      if (Array.isArray(keys)) {
        const out = {};
        for (const k of keys) out[k] = store[k];
        return out;
      }
      return { ...store };
    },
    async set(items) {
      Object.assign(store, items);
    },
    async remove(keys) {
      const list = Array.isArray(keys) ? keys : [keys];
      for (const k of list) delete store[k];
    },
  };
}

export class StorageManager {
  constructor(backend = browserAPI.storage.local) {
    this.backend = backend || createMemoryStorageBackend();
  }

  async getValue(key, fallback) {
    const res = await this.backend.get(key);
    return res?.[key] !== undefined ? res[key] : fallback;
  }

  async setValue(key, value) {
    await this.backend.set({ [key]: value });
    return value;
  }

  async getSettings() {
    const stored = await this.getValue(STORAGE_KEYS.SETTINGS, {});
    return { ...DEFAULT_SETTINGS, ...stored };
  }

  async updateSettings(patch) {
    const current = await this.getSettings();
    const updated = { ...current, ...patch };
    await this.setValue(STORAGE_KEYS.SETTINGS, updated);
    return updated;
  }

  async getGitHubAuth() {
    return this.getValue(STORAGE_KEYS.GITHUB_AUTH, {
      token: '',
      username: '',
      avatarUrl: '',
      repoOwner: '',
      repoName: '',
      branch: 'main',
      connected: false,
      lastVerifiedAt: null,
    });
  }

  async setGitHubAuth(auth) {
    const current = await this.getGitHubAuth();
    const next = { ...current, ...auth };
    await this.setValue(STORAGE_KEYS.GITHUB_AUTH, next);
    return next;
  }

  async clearGitHubAuth() {
    await this.backend.remove(STORAGE_KEYS.GITHUB_AUTH);
  }

  async getSubmissions() {
    return this.getValue(STORAGE_KEYS.SUBMISSIONS, []);
  }

  async addSubmission(entry, compactOpts = {}) {
    const list = await this.getSubmissions();
    list.push(entry);
    const compacted = compactSubmissionsForStorage(list, compactOpts);
    await this.setValue(STORAGE_KEYS.SUBMISSIONS, compacted);
    return compacted;
  }

  async getTopicOverrides() {
    return this.getValue(STORAGE_KEYS.TOPIC_OVERRIDES, {});
  }

  async setTopicOverride(slug, topicId) {
    const overrides = await this.getTopicOverrides();
    if (!topicId) {
      delete overrides[slug];
    } else {
      overrides[slug] = topicId;
    }
    await this.setValue(STORAGE_KEYS.TOPIC_OVERRIDES, overrides);
    return overrides;
  }

  async getRetryQueue() {
    return this.getValue(STORAGE_KEYS.RETRY_QUEUE, []);
  }

  async setRetryQueue(queue) {
    await this.setValue(STORAGE_KEYS.RETRY_QUEUE, queue);
    return queue;
  }

  async getSyncLogs() {
    return this.getValue(STORAGE_KEYS.SYNC_LOGS, []);
  }

  async appendSyncLog(logEntry) {
    const logs = await this.getSyncLogs();
    logs.unshift({
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      timestamp: new Date().toISOString(),
      ...logEntry,
    });
    const trimmed = logs.slice(0, MAX_SYNC_LOGS);
    await this.setValue(STORAGE_KEYS.SYNC_LOGS, trimmed);
    return trimmed;
  }

  async getRevisions() {
    return this.getValue(STORAGE_KEYS.REVISIONS, {});
  }

  async updateRevision(slug, patch) {
    const revisions = await this.getRevisions();
    revisions[slug] = { ...(revisions[slug] || {}), ...patch };
    await this.setValue(STORAGE_KEYS.REVISIONS, revisions);
    return revisions;
  }

  async getCurrentProblem() {
    return this.getValue(STORAGE_KEYS.CURRENT_PROBLEM, null);
  }

  async setCurrentProblem(problem) {
    return this.setValue(STORAGE_KEYS.CURRENT_PROBLEM, problem);
  }
}
