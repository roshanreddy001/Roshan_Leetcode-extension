import { browserAPI, detectBrowserFamily } from '../shared/browser-api.js';
import {
  buildRevisionList,
  computeEngagementProgress,
  computeOverviewStats,
} from '../shared/analytics.js';
import { DSA_TOPICS, SPECIALIZED_TRACKS, THEME_PALETTES } from '../shared/constants.js';
import { StorageManager } from '../shared/storage.js';

const storage = new StorageManager();
const VALID_PALETTES = new Set(THEME_PALETTES.map((p) => p.id));

function applyPopupTheme(settings = {}) {
  const mode = settings.theme === 'light' ? 'light' : 'dark';
  const palette = VALID_PALETTES.has(settings.themePalette) ? settings.themePalette : 'emerald';
  document.body.className = mode === 'light' ? 'theme-light' : 'theme-dark';
  document.body.dataset.palette = palette;

  const modeBtn = document.getElementById('popup-mode-btn');
  if (modeBtn) {
    modeBtn.textContent = mode === 'light' ? 'Dark Mode' : 'Light Mode';
  }
  const currentObj = THEME_PALETTES.find((p) => p.id === palette) || THEME_PALETTES[0];
  const swatchEl = document.getElementById('popup-palette-swatch');
  if (swatchEl && currentObj) {
    const shade = currentObj[mode];
    swatchEl.style.background = `linear-gradient(135deg, ${shade.accent}, ${shade.secondary})`;
  }
  const selectEl = document.getElementById('popup-palette-select');
  if (selectEl) {
    if (selectEl.options.length !== THEME_PALETTES.length) {
      selectEl.innerHTML = THEME_PALETTES.map(
        (p) => `<option value="${p.id}">${escapeHtml(p.name)}</option>`
      ).join('');
      selectEl.onchange = async () => {
        const updated = await storage.updateSettings({ themePalette: selectEl.value });
        applyPopupTheme(updated);
      };
    }
    selectEl.value = palette;
  }
}

async function initPopup() {
  document.getElementById('browser-badge').textContent = detectBrowserFamily();

  document.getElementById('open-dashboard-btn').addEventListener('click', async () => {
    const url = browserAPI.runtime.getURL('src/dashboard/dashboard.html');
    await browserAPI.tabs.create({ url });
    window.close();
  });

  const [settings, auth, currentProblem, submissions, retryQueue, syncLogs, revisions] =
    await Promise.all([
      storage.getSettings(),
      storage.getGitHubAuth(),
      storage.getCurrentProblem(),
      storage.getSubmissions(),
      storage.getRetryQueue(),
      storage.getSyncLogs(),
      storage.getRevisions(),
    ]);

  applyPopupTheme(settings);
  document.getElementById('popup-mode-btn')?.addEventListener('click', async () => {
    const cur = await storage.getSettings();
    const next = cur.theme === 'light' ? 'dark' : 'light';
    const updated = await storage.updateSettings({ theme: next });
    applyPopupTheme(updated);
  });

  // Repo status
  const repoPill = document.getElementById('repo-pill');
  if (auth?.token && auth?.repoOwner && auth?.repoName) {
    repoPill.textContent = `${auth.repoOwner}/${auth.repoName}`;
    repoPill.className = 'repo-pill online';
  } else {
    repoPill.textContent = 'GitHub not connected';
    repoPill.className = 'repo-pill offline';
  }

  // Stats
  const stats = computeOverviewStats(submissions);
  document.getElementById('stat-total').textContent = String(stats.totalSolved);
  document.getElementById('stat-easy').textContent = String(stats.easy);
  document.getElementById('stat-medium').textContent = String(stats.medium);
  document.getElementById('stat-hard').textContent = String(stats.hard);

  // Targets & streak engagement
  const engagement = computeEngagementProgress({
    submissions,
    settings,
    overview: stats,
    revisions,
  });
  const dailyLbl = document.getElementById('popup-daily-label');
  const weeklyLbl = document.getElementById('popup-weekly-label');
  if (dailyLbl) {
    dailyLbl.textContent = `Today (${engagement.hoursLeftToday}h ${engagement.minutesLeftToday}m)`;
  }
  if (weeklyLbl) {
    weeklyLbl.textContent =
      engagement.daysLeftInWeek > 0
        ? `Week (${engagement.daysLeftInWeek}d ${engagement.hoursLeftInWeek}h)`
        : `Week (${engagement.hoursLeftInWeek}h ${engagement.minutesLeftToday}m)`;
  }
  document.getElementById('popup-daily-text').textContent = `${engagement.todaySolved} / ${engagement.dailyTarget}`;
  document.getElementById('popup-weekly-text').textContent = `${engagement.weekSolved} / ${engagement.weeklyTarget}`;
  document.getElementById('popup-daily-fill').style.width = `${engagement.dailyPercent}%`;
  document.getElementById('popup-weekly-fill').style.width = `${engagement.weeklyPercent}%`;

  const streakBadge = document.getElementById('popup-streak-badge');
  if (streakBadge) {
    streakBadge.textContent = `${engagement.currentStreak}d streak`;
    streakBadge.className = `streak-pill${
      engagement.streakAtRisk ? ' at-risk' : engagement.dailyComplete ? ' done' : ''
    }`;
  }
  const nudgeEl = document.getElementById('popup-target-nudge');
  if (nudgeEl) {
    if (engagement.streakAtRisk) {
      nudgeEl.textContent = `Protect your ${engagement.currentStreak}d streak — solve ${engagement.dailyRemaining} problem today!`;
      nudgeEl.className = 'target-nudge at-risk';
    } else if (engagement.dailyComplete && engagement.weeklyComplete) {
      nudgeEl.textContent = engagement.allMilestonesMaxed
        ? `All targets hit · ${engagement.rankTitle} (all tiers mastered)!`
        : `All targets hit · ${engagement.rankTitle} (${engagement.unlockedTiersCount}/${engagement.totalTiersCount} tiers).`;
      nudgeEl.className = 'target-nudge complete';
    } else if (engagement.dailyComplete) {
      nudgeEl.textContent = `Daily target hit! ${engagement.weeklyRemaining} more this week for your ${engagement.weeklyTarget}-problem goal.`;
      nudgeEl.className = 'target-nudge complete';
    } else {
      nudgeEl.textContent = `${engagement.dailyRemaining} more today · ${engagement.weeklyRemaining} left for weekly goal (${engagement.weeklyTarget}).`;
      nudgeEl.className = 'target-nudge';
    }
  }

  const revItems = buildRevisionList(submissions, revisions);
  const dueCount = revItems.filter((r) => r.isDue).length;
  const revBtn = document.getElementById('open-revisions-btn');
  document.getElementById('popup-rev-count').textContent = `${dueCount} due`;
  if (dueCount > 0) revBtn?.classList.add('has-due');

  revBtn?.addEventListener('click', async () => {
    const url = browserAPI.runtime.getURL('src/dashboard/dashboard.html#revisions');
    await browserAPI.tabs.create({ url });
    window.close();
  });

  document.getElementById('sync-today-btn')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    const statusEl = document.getElementById('popup-status-msg');
    const now = new Date();
    const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
      now.getDate()
    ).padStart(2, '0')}`;
    let origin = settings.leetcodeOrigin || 'https://leetcode.com';
    if (currentProblem?.url) {
      try {
        const parsedOrigin = new URL(currentProblem.url).origin;
        if (parsedOrigin === 'https://leetcode.com' || parsedOrigin === 'https://leetcode.cn') {
          origin = parsedOrigin;
        }
      } catch {
        // Keep configured fallback origin
      }
    }
    btn.disabled = true;
    btn.textContent = 'Syncing...';
    statusEl.className = 'popup-status-msg hidden';
    try {
      const res = await browserAPI.runtime.sendMessage({
        type: 'IMPORT_MISSED_SUBMISSIONS',
        startDate: todayStr,
        endDate: todayStr,
        origin,
      });
      if (!res?.ok) {
        statusEl.textContent = res?.message || res?.error || 'Could not sync from LeetCode.';
        statusEl.className = 'popup-status-msg error';
        return;
      }
      if (res.syncedCount > 0) {
        const metaNote =
          res.metadataWarningCount > 0
            ? ` (${res.metadataWarningCount} used fallback topic)`
            : '';
        statusEl.textContent = `Imported ${res.syncedCount} missed solve(s) from today${metaNote}!`;
        statusEl.className = 'popup-status-msg';
        setTimeout(() => window.location.reload(), 900);
      } else {
        statusEl.textContent = `Today (${todayStr}): ${res.foundCount} accepted found, all synced.`;
        statusEl.className = 'popup-status-msg';
      }
    } finally {
      btn.disabled = false;
      btn.textContent = 'Sync Today (Mobile)';
    }
  });

  // Auto-sync toggle
  const toggle = document.getElementById('autosync-toggle');
  toggle.checked = settings.autoSync !== false;
  toggle.addEventListener('change', async () => {
    await storage.updateSettings({ autoSync: toggle.checked });
  });

  // Retry banner
  const retryBanner = document.getElementById('retry-banner');
  if (retryQueue.length > 0) {
    retryBanner.classList.remove('hidden');
    document.getElementById('retry-text').textContent = `${retryQueue.length} failed/queued upload(s)`;
    document.getElementById('retry-now-btn').addEventListener('click', async () => {
      const btn = document.getElementById('retry-now-btn');
      btn.disabled = true;
      btn.textContent = 'Retrying...';
      await browserAPI.runtime.sendMessage({ type: 'RETRY_QUEUE_NOW' });
      window.location.reload();
    });
  }

  // Current problem
  const problemBody = document.getElementById('current-problem-body');
  if (currentProblem?.slug) {
    const primary = currentProblem.classification?.primaryTopic;
    const secondary = (currentProblem.classification?.secondaryTopics || []).slice(0, 3);
    const diffLower = (currentProblem.difficulty || 'Medium').toLowerCase();

    const renderGroup = (list) =>
      list
        .map(
          (t) =>
            `<option value="${t.id}" ${primary?.id === t.id ? 'selected' : ''}>${escapeHtml(
              t.label
            )}</option>`
        )
        .join('');
    const options = `<optgroup label="DSA Categories (29)">${renderGroup(
      DSA_TOPICS
    )}</optgroup><optgroup label="Specialized Tracks">${renderGroup(SPECIALIZED_TRACKS)}</optgroup>`;

    problemBody.className = '';
    problemBody.innerHTML = `
      <div class="problem-title">${escapeHtml(
        currentProblem.number ? `#${currentProblem.number} ` : ''
      )}${escapeHtml(currentProblem.title || currentProblem.slug)}</div>
      <div class="problem-meta">
        <span class="tag ${diffLower}">${escapeHtml(currentProblem.difficulty || 'Medium')}</span>
        ${secondary.map((s) => `<span class="tag">${escapeHtml(s.label)}</span>`).join('')}
      </div>
      <div class="topic-picker-row">
        <label for="popup-topic-select">Primary Folder</label>
        <select id="popup-topic-select">${options}</select>
      </div>
    `;

    document.getElementById('popup-topic-select').addEventListener('change', async (e) => {
      const statusEl = document.getElementById('popup-status-msg');
      const res = await browserAPI.runtime.sendMessage({
        type: 'SET_TOPIC_OVERRIDE',
        slug: currentProblem.slug,
        topicId: e.target.value,
        problem: currentProblem,
      });
      if (res?.ok && statusEl) {
        const nextFolder = res.problem?.classification?.primaryTopic?.folderName || e.target.value;
        statusEl.textContent = res.alreadySyncedFilePath
          ? `Future syncs → ${nextFolder} (existing file remains at ${res.alreadySyncedFilePath})`
          : `Primary folder set → ${nextFolder}`;
        statusEl.className = 'popup-status-msg';
      }
    });
  }

  // Recent logs
  const logsList = document.getElementById('recent-logs-list');
  if (syncLogs.length > 0) {
    logsList.innerHTML = syncLogs
      .slice(0, 6)
      .map(
        (log) => `
        <li class="log-item">
          <span class="log-dot ${escapeHtml(log.level || 'info')}"></span>
          <span>${escapeHtml(log.message || log.action || '')}</span>
        </li>`
      )
      .join('');
  }
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

initPopup();
