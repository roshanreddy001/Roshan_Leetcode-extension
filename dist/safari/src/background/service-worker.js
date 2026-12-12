import { browserAPI } from '../shared/browser-api.js';
import { computeEngagementProgress } from '../shared/analytics.js';
import { ALL_TOPICS, RETRY_ALARM_NAME } from '../shared/constants.js';
import { StorageManager } from '../shared/storage.js';
import { GitHubClient } from '../github/github-client.js';
import { SyncEngine } from './sync-engine.js';

const storage = new StorageManager();

async function updateBadge(text, color) {
  try {
    await browserAPI.action.setBadgeText({ text: text || '' });
    if (color) {
      await browserAPI.action.setBadgeBackgroundColor({ color });
    }
  } catch {
    // Badge API may be restricted on some mobile platforms
  }
}

const syncEngine = new SyncEngine({
  storage,
  onBadgeUpdate: updateBadge,
});

function ensureRetryAlarm() {
  try {
    browserAPI.alarms.create(RETRY_ALARM_NAME, { periodInMinutes: 5 });
  } catch {
    // Ignore if alarms unavailable
  }
}

browserAPI.runtime.onInstalled?.addListener(() => {
  ensureRetryAlarm();
});

browserAPI.runtime.onStartup?.addListener(() => {
  ensureRetryAlarm();
  syncEngine.retryQueuedSubmissions({ forceAll: false }).catch(() => {});
});

browserAPI.alarms.onAlarm?.addListener((alarm) => {
  if (alarm?.name === RETRY_ALARM_NAME) {
    syncEngine.retryQueuedSubmissions({ forceAll: false }).catch(() => {});
  }
});

async function getLightweightEngagement() {
  const [submissions, settings, revisions] = await Promise.all([
    storage.getSubmissions(),
    storage.getSettings(),
    storage.getRevisions(),
  ]);
  const eng = computeEngagementProgress({ submissions, settings, revisions });
  return {
    todaySolved: eng.todaySolved,
    dailyTarget: eng.dailyTarget,
    dailyComplete: eng.dailyComplete,
    weekSolved: eng.weekSolved,
    weeklyTarget: eng.weeklyTarget,
    weeklyComplete: eng.weeklyComplete,
    currentStreak: eng.currentStreak,
    streakAtRisk: eng.streakAtRisk,
  };
}

async function handleMessage(message) {
  const type = message?.type;
  switch (type) {
    case 'PING':
      return { ok: true };

    case 'PROBLEM_DETECTED': {
      const [result, engagement, settings] = await Promise.all([
        syncEngine.handleProblemDetected(message.problem),
        getLightweightEngagement(),
        storage.getSettings(),
      ]);
      return {
        ...result,
        topics: ALL_TOPICS,
        engagement,
        theme: settings.theme || 'dark',
        themePalette: settings.themePalette || 'emerald',
      };
    }

    case 'SET_TOPIC_OVERRIDE': {
      await storage.setTopicOverride(message.slug, message.topicId);
      const [updated, existingSubmissions] = await Promise.all([
        syncEngine.handleProblemDetected(
          message.problem || (await storage.getCurrentProblem())
        ),
        storage.getSubmissions(),
      ]);
      const slugLower = String(message.slug || '').toLowerCase();
      const existingSynced = existingSubmissions.find(
        (s) =>
          String(s.slug || '').toLowerCase() === slugLower &&
          s.syncStatus === 'synced' &&
          s.primaryTopicId !== message.topicId
      );
      return {
        ...updated,
        topics: ALL_TOPICS,
        alreadySyncedFilePath: existingSynced?.filePath || null,
        alreadySyncedTopicLabel: existingSynced?.primaryTopicLabel || null,
      };
    }

    case 'SUBMISSION_NON_ACCEPTED': {
      return syncEngine.handleNonAcceptedSubmission(message.submission);
    }

    case 'SYNC_ACCEPTED_SUBMISSION': {
      const result = await syncEngine.processAcceptedSubmission(message.submission, {
        forceUpload: Boolean(message.forceUpload),
      });
      const engagement = await getLightweightEngagement();
      return { ...result, engagement };
    }

    case 'RETRY_QUEUE_NOW': {
      return syncEngine.retryQueuedSubmissions({ forceAll: true });
    }

    case 'REMOVE_RETRY_ITEM': {
      const queue = await storage.getRetryQueue();
      await storage.setRetryQueue(queue.filter((q) => q.key !== message.key));
      return { ok: true };
    }

    case 'VERIFY_GITHUB_TOKEN': {
      const gh = new GitHubClient(message.token);
      const user = await gh.verifyToken();
      const repos = await gh.listRepositories();
      return { ok: true, user, repos };
    }

    case 'CREATE_GITHUB_REPO': {
      const auth = await storage.getGitHubAuth();
      const token = message.token || auth.token;
      const gh = new GitHubClient(token);
      const repo = await gh.createRepository({
        name: message.name,
        description: message.description,
        isPrivate: Boolean(message.isPrivate),
      });
      const [settings, submissions] = await Promise.all([
        storage.getSettings(),
        storage.getSubmissions(),
      ]);
      let scaffoldWarning = null;
      try {
        const branch = repo.defaultBranch || 'main';
        await gh.waitForBranch(repo.owner, repo.name, branch);
        await gh.initializeDsaScaffold({
          owner: repo.owner,
          repo: repo.name,
          branch,
          settings,
          submissions,
        });
        await storage.appendSyncLog({
          level: 'success',
          action: 'scaffold-initialized',
          message: `Created ${repo.fullName} with all 29 DSA topic folders (Easy/Medium/Hard).`,
        });
      } catch (err) {
        scaffoldWarning = err?.message || 'Created repo, but folder scaffold needs manual retry.';
      }
      return { ok: true, repo, scaffoldWarning };
    }

    case 'INITIALIZE_REPO_SCAFFOLD': {
      const auth = await storage.getGitHubAuth();
      if (!auth?.token || !auth?.repoOwner || !auth?.repoName) {
        return { ok: false, error: 'Connect a GitHub token and repository first.' };
      }
      const [settings, submissions] = await Promise.all([
        storage.getSettings(),
        storage.getSubmissions(),
      ]);
      const gh = new GitHubClient(auth.token);
      const res = await gh.initializeDsaScaffold({
        owner: auth.repoOwner,
        repo: auth.repoName,
        branch: auth.branch || settings.defaultBranch || 'main',
        settings,
        submissions,
      });
      await storage.appendSyncLog({
        level: 'success',
        action: 'scaffold-initialized',
        commitSha: res.commitSha,
        message: 'Initialized all 29 DSA topic folders (Easy/Medium/Hard) and README.md.',
      });
      return { ok: true, commitSha: res.commitSha };
    }

    case 'OPEN_DASHBOARD': {
      const url = browserAPI.runtime.getURL('src/dashboard/dashboard.html');
      await browserAPI.tabs.create({ url });
      return { ok: true };
    }

    case 'RESTORE_FROM_GITHUB': {
      return syncEngine.restoreFromGitHub();
    }

    case 'BACKUP_STATE_TO_GITHUB': {
      return syncEngine.backupStateToGitHub();
    }

    case 'FETCH_SOLUTION_CODE': {
      return syncEngine.fetchSolutionCode(message.filePath);
    }

    case 'SCAN_MISSED_SUBMISSIONS': {
      return syncEngine.scanMissedSubmissions({
        startDate: message.startDate,
        endDate: message.endDate,
        origin: message.origin || 'https://leetcode.com',
      });
    }

    case 'IMPORT_MISSED_SUBMISSIONS': {
      return syncEngine.importMissedSubmissions({
        startDate: message.startDate,
        endDate: message.endDate,
        origin: message.origin || 'https://leetcode.com',
        submissionIds: message.submissionIds || null,
      });
    }

    case 'GET_STATE_SUMMARY': {
      const [settings, auth, currentProblem, submissions, retryQueue, syncLogs] =
        await Promise.all([
          storage.getSettings(),
          storage.getGitHubAuth(),
          storage.getCurrentProblem(),
          storage.getSubmissions(),
          storage.getRetryQueue(),
          storage.getSyncLogs(),
        ]);
      return {
        ok: true,
        settings,
        auth: { ...auth, token: auth?.token ? '••••••••' : '' },
        currentProblem,
        submissionsCount: submissions.length,
        retryCount: retryQueue.length,
        recentLogs: syncLogs.slice(0, 8),
        topics: ALL_TOPICS,
      };
    }

    default:
      return { ok: false, error: `Unknown message type: ${type}` };
  }
}

browserAPI.runtime.onMessage?.addListener((message, _sender, sendResponse) => {
  handleMessage(message)
    .then(sendResponse)
    .catch((err) => {
      sendResponse({ ok: false, status: 'error', message: err?.message || 'Unexpected error' });
    });
  return true; // Keep message channel open for async response across all browsers
});
