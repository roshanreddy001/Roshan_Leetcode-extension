import { browserAPI, detectBrowserFamily } from '../shared/browser-api.js';
import { computeOverviewStats } from '../shared/analytics.js';
import { DSA_TOPICS, SPECIALIZED_TRACKS } from '../shared/constants.js';
import { StorageManager } from '../shared/storage.js';

const storage = new StorageManager();

async function initPopup() {
  document.getElementById('browser-badge').textContent = detectBrowserFamily();

  document.getElementById('open-dashboard-btn').addEventListener('click', async () => {
    const url = browserAPI.runtime.getURL('src/dashboard/dashboard.html');
    await browserAPI.tabs.create({ url });
    window.close();
  });

  const [settings, auth, currentProblem, submissions, retryQueue, syncLogs] = await Promise.all([
    storage.getSettings(),
    storage.getGitHubAuth(),
    storage.getCurrentProblem(),
    storage.getSubmissions(),
    storage.getRetryQueue(),
    storage.getSyncLogs(),
  ]);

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
      await browserAPI.runtime.sendMessage({
        type: 'SET_TOPIC_OVERRIDE',
        slug: currentProblem.slug,
        topicId: e.target.value,
        problem: currentProblem,
      });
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
