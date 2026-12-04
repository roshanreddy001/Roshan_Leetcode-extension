import { browserAPI, detectBrowserFamily } from '../shared/browser-api.js';
import {
  buildContributionCalendar,
  buildMonthlyCalendar,
  buildRevisionList,
  computeOverviewStats,
  computePerformanceMetrics,
  computeSpecializedTracksMastery,
  computeTopicMastery,
} from '../shared/analytics.js';
import { DSA_TOPICS, SPECIALIZED_TRACKS, STORAGE_KEYS } from '../shared/constants.js';
import { computeLineDiff } from '../shared/diff-engine.js';
import { getLanguageMeta } from '../shared/file-formatter.js';
import { StorageManager } from '../shared/storage.js';

const storage = new StorageManager();
let cachedState = null;
const todayNow = new Date();
let calendarCursor = { year: todayNow.getFullYear(), month: todayNow.getMonth() };
let selectedDateKey = `${todayNow.getFullYear()}-${String(todayNow.getMonth() + 1).padStart(
  2,
  '0'
)}-${String(todayNow.getDate()).padStart(2, '0')}`;

function showToast(message, isError = false) {
  const container = document.getElementById('toast-container');
  const el = document.createElement('div');
  el.className = `toast${isError ? ' error' : ''}`;
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => el.remove(), 3800);
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function switchTab(tabId) {
  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === tabId);
  });
  document.querySelectorAll('.tab-panel').forEach((panel) => {
    panel.classList.toggle('active', panel.id === `tab-${tabId}`);
  });
  const titles = {
    overview: ['Overview', 'Personal DSA progress & synchronization metrics'],
    topics: ['Topics & Mastery', '29 DSA categories with Easy / Medium / Hard breakdown'],
    history: ['History & Version Diffs', 'Compare previous accepted solutions and manage files'],
    revisions: ['Revision Notebook', 'Spaced repetition review tracker for flagged problems'],
    github: ['GitHub Synchronization', 'Secure fine-grained PAT & central repository setup'],
    errors: ['Errors & Logs', 'Retry queue for failed uploads and full sync audit logs'],
    settings: ['Settings', 'Folder layout, versioning policy, and commit templates'],
  };
  const [title, sub] = titles[tabId] || ['Dashboard', ''];
  document.getElementById('page-title').textContent = title;
  document.getElementById('page-subtitle').textContent = sub;
}

function deduplicateStoredSubmissions(submissions = []) {
  const map = new Map();
  for (const sub of submissions) {
    const key = `${(sub.slug || '').toLowerCase()}::${
      getLanguageMeta(sub.language).ext
    }::v${sub.version || 1}`;
    const existing = map.get(key);
    if (!existing || (!existing.submissionId && sub.submissionId) || (!existing.code && sub.code)) {
      map.set(key, existing ? { ...existing, ...sub } : sub);
    }
  }
  return Array.from(map.values());
}

async function loadState() {
  const [settings, auth, rawSubmissions, retryQueue, syncLogs, revisions] = await Promise.all([
    storage.getSettings(),
    storage.getGitHubAuth(),
    storage.getSubmissions(),
    storage.getRetryQueue(),
    storage.getSyncLogs(),
    storage.getRevisions(),
  ]);
  const submissions = deduplicateStoredSubmissions(rawSubmissions);
  if (submissions.length !== rawSubmissions.length) {
    await storage.setValue(STORAGE_KEYS.SUBMISSIONS, submissions);
  }
  cachedState = { settings, auth, submissions, retryQueue, syncLogs, revisions };
  document.body.className = settings.theme === 'light' ? 'theme-light' : 'theme-dark';
  renderAll();
}

function renderSidebarFooter(auth) {
  const connected = Boolean(auth?.token && auth?.repoOwner && auth?.repoName);
  const displayName = auth?.name || (auth?.username ? `@${auth.username}` : 'Not Connected');
  const displaySub =
    auth?.email ||
    (connected ? `${auth.repoOwner}/${auth.repoName}` : auth?.username ? `@${auth.username}` : 'Configure GitHub');

  document.getElementById('sidebar-username').textContent = displayName;
  document.getElementById('sidebar-useremail').textContent = displaySub;

  const initials = (auth?.name || auth?.username || 'LC')
    .replace(/^@/, '')
    .slice(0, 2)
    .toUpperCase();
  const avatarWrap = document.getElementById('sidebar-avatar-wrap');
  const dotClass = connected ? 'online' : 'offline';
  avatarWrap.innerHTML = auth?.avatarUrl
    ? `<img src="${escapeHtml(auth.avatarUrl)}" alt="${escapeHtml(displayName)}" class="profile-avatar-img" /><span class="status-dot ${dotClass}" id="sidebar-status-dot"></span>`
    : `<span class="profile-avatar-fallback">${escapeHtml(initials)}</span><span class="status-dot ${dotClass}" id="sidebar-status-dot"></span>`;
}

function renderAll() {
  const { settings, auth, submissions, retryQueue, syncLogs, revisions } = cachedState;
  const overview = computeOverviewStats(submissions);
  const mastery = computeTopicMastery(submissions);
  const calendar = buildContributionCalendar(submissions, 182);
  const perf = computePerformanceMetrics(submissions);
  const revList = buildRevisionList(submissions, revisions);

  // Sidebar & badges
  document.getElementById('sidebar-browser').textContent = `${detectBrowserFamily()} · MV3`;
  document.getElementById('nav-rev-count').textContent = String(revList.length);
  document.getElementById('nav-err-count').textContent = String(retryQueue.length);
  renderSidebarFooter(auth);

  // Overview KPIs
  document.getElementById('kpi-total').textContent = String(overview.totalSolved);
  document.getElementById('kpi-submissions').textContent = `${overview.totalSubmissionsSynced} synced commits`;
  document.getElementById('kpi-easy').textContent = String(overview.easy);
  document.getElementById('kpi-medium').textContent = String(overview.medium);
  document.getElementById('kpi-hard').textContent = String(overview.hard);

  const totalDenom = overview.totalSolved || 1;
  document.getElementById('kpi-easy-pct').textContent = `${Math.round((overview.easy / totalDenom) * 100)}%`;
  document.getElementById('kpi-medium-pct').textContent = `${Math.round((overview.medium / totalDenom) * 100)}%`;
  document.getElementById('kpi-hard-pct').textContent = `${Math.round((overview.hard / totalDenom) * 100)}%`;
  document.getElementById('kpi-streak').textContent = `${calendar.currentStreak}d`;
  document.getElementById('kpi-longest-streak').textContent = `Longest: ${calendar.longestStreak}d`;

  // Contribution Calendar (Monthly Grid + 26-Week Heatmap with Month/Day/Year labels)
  document.getElementById('calendar-active-days').textContent = `${calendar.activeDays} active days`;
  renderCalendarSection(submissions, calendar);

  // Difficulty Bar & Language Mix & Performance
  const diffBar = document.getElementById('difficulty-bar-wrap');
  if (overview.totalSolved > 0) {
    diffBar.innerHTML = `
      <div class="diff-seg-easy" style="width:${(overview.easy / totalDenom) * 100}%"></div>
      <div class="diff-seg-medium" style="width:${(overview.medium / totalDenom) * 100}%"></div>
      <div class="diff-seg-hard" style="width:${(overview.hard / totalDenom) * 100}%"></div>
    `;
  } else {
    diffBar.innerHTML = '';
  }

  document.getElementById('language-chips').innerHTML = Object.entries(overview.byLanguage)
    .map(([lang, count]) => `<span class="chip">${escapeHtml(lang)}: <strong>${count}</strong></span>`)
    .join('') || '<span class="panel-meta">No languages synced yet</span>';

  document.getElementById('perf-summary').textContent =
    perf.avgRuntimeBeat != null
      ? `Avg Runtime Beats ${perf.avgRuntimeBeat}% · Memory Beats ${perf.avgMemoryBeat ?? '-'}%`
      : 'No runtime metrics yet';

  document.getElementById('performance-list').innerHTML =
    perf.entries
      .slice(0, 5)
      .map(
        (e) => `
      <div class="perf-item">
        <span>${escapeHtml(e.number ? `#${e.number} ` : '')}${escapeHtml(e.title)} (${escapeHtml(e.language)})</span>
        <span>${escapeHtml(e.runtimeMs != null ? `${e.runtimeMs}ms` : '-')} / ${escapeHtml(e.memoryMb != null ? `${e.memoryMb}MB` : '-')}</span>
      </div>`
      )
      .join('') || '<div class="panel-meta">Submit accepted solutions to track runtime & memory.</div>';

  // Overview Mastery Highlights
  document.getElementById('overview-readiness-meta').textContent =
    `DSA Readiness: ${mastery.overallReadinessPercent}% · Topic Coverage: ${mastery.coveredTopicsCount} / ${mastery.totalTopicsCount} (${mastery.coveragePercent}%)`;

  const renderMiniList = (items, emptyMsg) =>
    items.length
      ? items
          .map(
            (t) => `
          <div class="perf-item">
            <span>${escapeHtml(t.label)}</span>
            <span>${t.total} solved · ${t.weightedScore} pts (${t.masteryLevel})</span>
          </div>`
          )
          .join('')
      : `<div class="panel-meta">${emptyMsg}</div>`;

  document.getElementById('overview-mastery-highlights').innerHTML = `
    <div>
      <h3 class="subhead">Strongest Topics</h3>
      <div class="perf-list">${renderMiniList(mastery.strongest, 'Solve problems to unlock strengths')}</div>
    </div>
    <div>
      <h3 class="subhead">Needs Practice</h3>
      <div class="perf-list">${renderMiniList(mastery.weakest, 'All topics covered')}</div>
    </div>
  `;

  renderTopicsSummary(mastery);
  renderTopicsGrid(mastery.topics);
  renderSpecializedTracksSection(computeSpecializedTracksMastery(submissions));
  renderHistorySection(overview.problems);
  renderRevisionsSection(revList);
  renderGitHubSection(auth);
  renderErrorsAndLogs(retryQueue, syncLogs);
  renderSettingsSection(settings);
}

function renderCalendarSection(submissions, calendar) {
  const monthly = buildMonthlyCalendar(submissions, calendarCursor.year, calendarCursor.month);
  document.getElementById('cal-month-year').textContent = `${monthly.monthName} ${monthly.year}`;

  const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const blanks = Array.from({ length: monthly.startDayOfWeek }, () => '<div class="cal-day-cell empty"></div>').join('');
  const dayCells = monthly.days
    .map((d) => {
      const classes = [
        'cal-day-cell',
        `l${d.level}`,
        d.isToday ? 'today' : '',
        selectedDateKey === d.dateKey ? 'selected' : '',
      ]
        .filter(Boolean)
        .join(' ');
      return `
        <button type="button" class="${classes}" data-date-key="${d.dateKey}" title="${d.dayName}, ${d.monthName} ${d.dayNumber}, ${d.year}: ${d.count} solved">
          <span class="cal-day-num">${d.dayNumber}</span>
          <span class="cal-day-count">${d.count > 0 ? `${d.count}✓` : ''}</span>
        </button>`;
    })
    .join('');

  const monthlyEl = document.getElementById('monthly-calendar');
  monthlyEl.innerHTML = `
    <div class="monthly-cal-weekdays">
      ${weekdays.map((w) => `<div class="monthly-cal-weekday">${w}</div>`).join('')}
    </div>
    <div class="monthly-cal-grid">${blanks}${dayCells}</div>
  `;

  monthlyEl.querySelectorAll('.cal-day-cell[data-date-key]').forEach((btn) => {
    btn.addEventListener('click', () => {
      selectedDateKey = btn.dataset.dateKey;
      renderCalendarSection(cachedState.submissions, calendar);
    });
  });

  // Selected date detail bar
  const selectedDay =
    monthly.days.find((d) => d.dateKey === selectedDateKey) ||
    calendar.cells.find((c) => c.date === selectedDateKey) ||
    null;
  const detailEl = document.getElementById('calendar-day-detail');
  if (selectedDay) {
    const parsedDate = new Date(`${selectedDateKey}T00:00:00`);
    const formattedDate = Number.isNaN(parsedDate.getTime())
      ? selectedDateKey
      : parsedDate.toLocaleDateString(undefined, {
          weekday: 'long',
          year: 'numeric',
          month: 'long',
          day: 'numeric',
        });
    const probs = selectedDay.problems || [];
    detailEl.innerHTML = probs.length
      ? `<strong>${escapeHtml(formattedDate)}</strong> — ${probs.length} submission(s): ${probs
          .map(
            (p) =>
              `<span class="chip">${escapeHtml(p.number ? `#${p.number} ` : '')}${escapeHtml(
                p.title
              )} (${escapeHtml(p.difficulty)})</span>`
          )
          .join(' ')}`
      : `<strong>${escapeHtml(formattedDate)}</strong> — No synced submissions on this date.`;
  } else {
    detailEl.textContent = `Month total: ${monthly.totalInMonth} submission(s) in ${monthly.monthName} ${monthly.year}`;
  }

  // 26-Week Heatmap with Month + Day-of-Week + Year labels
  const monthHeadersHtml = calendar.monthLabels
    .map((lbl) => `<span class="heatmap-month-lbl">${escapeHtml(lbl)}</span>`)
    .join('');

  const weekColumnsHtml = calendar.weeks
    .map((week) =>
      week
        .map((c) => {
          if (!c) return '<div class="heat-cell empty"></div>';
          return `<div class="heat-cell l${c.level}" data-date-key="${c.date}" title="${c.dayName}, ${c.monthShort} ${c.dayOfMonth}, ${c.year}: ${c.count} submission(s)"></div>`;
        })
        .join('')
    )
    .join('');

  const heatContainer = document.getElementById('contribution-calendar');
  heatContainer.innerHTML = `
    <div class="heatmap-months">${monthHeadersHtml}</div>
    <div class="heatmap-body">
      <div class="heatmap-weekdays">
        <span></span><span>Mon</span><span></span><span>Wed</span><span></span><span>Fri</span><span></span>
      </div>
      <div class="heatmap-grid">${weekColumnsHtml}</div>
    </div>
  `;

  heatContainer.querySelectorAll('.heat-cell[data-date-key]').forEach((cell) => {
    cell.addEventListener('click', () => {
      selectedDateKey = cell.dataset.dateKey;
      const d = new Date(`${selectedDateKey}T00:00:00`);
      if (!Number.isNaN(d.getTime())) {
        calendarCursor = { year: d.getFullYear(), month: d.getMonth() };
      }
      renderCalendarSection(cachedState.submissions, calendar);
    });
  });
}

function renderTopicsSummary(mastery) {
  const summaryEl = document.getElementById('topics-summary-bar');
  if (!summaryEl) return;
  const tiersOrder = ['Hero', 'Master', 'Proficient', 'Developing', 'Beginner', 'Unexplored'];
  summaryEl.innerHTML = `
    <div class="readiness-card">
      <span class="readiness-label">Overall DSA Readiness</span>
      <span class="readiness-value">${mastery.overallReadinessPercent}%</span>
      <div class="progress-track"><div class="progress-fill" style="width:${Math.min(
        100,
        mastery.overallReadinessPercent
      )}%"></div></div>
      <span class="readiness-sub">Weighted by topic importance (Critical 1.5x · High 1.2x · Medium 1.0x)</span>
    </div>
    <div class="readiness-card">
      <span class="readiness-label">Topic Coverage</span>
      <span class="readiness-value">${mastery.coveredTopicsCount} / ${mastery.totalTopicsCount}</span>
      <div class="progress-track"><div class="progress-fill" style="width:${mastery.coveragePercent}%"></div></div>
      <span class="readiness-sub">${mastery.coveragePercent}% of 29 DSA categories explored</span>
    </div>
    <div class="readiness-card">
      <span class="readiness-label">Mastery Tier Distribution</span>
      <div class="tier-summary-chips">
        ${tiersOrder
          .map(
            (lvl) =>
              `<span class="mastery-pill ${lvl}">${lvl}: ${mastery.tierCounts?.[lvl] || 0}</span>`
          )
          .join('')}
      </div>
      <span class="readiness-sub">Weights: Easy 1pt · Medium 3pts · Hard 5pts (Target 100pts)</span>
    </div>
  `;
}

function formatNextTierText(topic) {
  if (!topic.nextTier) return 'Max tier achieved (Hero)';
  const { level, remaining } = topic.nextTier;
  const parts = [];
  if (remaining.total > 0) parts.push(`${remaining.total} solved`);
  if (remaining.points > 0) parts.push(`${remaining.points} pts`);
  if (remaining.medium > 0) parts.push(`${remaining.medium} M`);
  if (remaining.hard > 0) parts.push(`${remaining.hard} H`);
  if (remaining.easy > 0 && remaining.total > remaining.medium + remaining.hard) {
    parts.push(`${remaining.easy} E`);
  }
  return `Next (${level}): +${parts.join(', ')}`;
}

function renderTopicsGrid(topics) {
  const filter = (document.getElementById('topic-search').value || '').toLowerCase();
  const filtered = topics.filter((t) => t.label.toLowerCase().includes(filter));
  document.getElementById('topics-grid').innerHTML = filtered
    .map(
      (t) => `
    <div class="topic-card" data-topic-id="${t.id}">
      <div class="topic-top">
        <div class="topic-title-wrap">
          <span class="topic-name">${escapeHtml(t.label)}</span>
          <span class="importance-pill ${t.importance}">${t.importance} (${t.importanceWeight}x)</span>
        </div>
        <span class="mastery-pill ${t.masteryLevel}">${t.masteryLevel}</span>
      </div>
      <div class="topic-progress-row">
        <div class="progress-track"><div class="progress-fill" style="width:${t.masteryPercent}%"></div></div>
        <span class="topic-pct">${t.masteryPercent}%</span>
      </div>
      <div class="topic-diff-bar" title="Easy ${t.easyPercent}% · Medium ${t.mediumPercent}% · Hard ${t.hardPercent}%">
        ${t.total > 0 ? `<div class="diff-seg-easy" style="width:${t.easyPercent}%"></div><div class="diff-seg-medium" style="width:${t.mediumPercent}%"></div><div class="diff-seg-hard" style="width:${t.hardPercent}%"></div>` : ''}
      </div>
      <div class="topic-counts">
        <span>E:${t.easy} (${t.easyPercent}%) · M:${t.medium} (${t.mediumPercent}%) · H:${t.hard} (${t.hardPercent}%)</span>
        <strong>${t.weightedScore} pts · ${t.total} solved</strong>
      </div>
      <div class="topic-next-tier">${escapeHtml(formatNextTierText(t))}</div>
    </div>`
    )
    .join('');

  document.querySelectorAll('.topic-card').forEach((card) => {
    card.addEventListener('click', () => {
      document.getElementById('history-topic-filter').value = card.dataset.topicId;
      switchTab('history');
      renderHistorySection(computeOverviewStats(cachedState.submissions).problems);
    });
  });
}

function renderSpecializedTracksSection(specialized) {
  const metaEl = document.getElementById('specialized-tracks-meta');
  const gridEl = document.getElementById('specialized-tracks-grid');
  if (!gridEl) return;

  if (metaEl) {
    metaEl.textContent = `Avg Track Readiness: ${specialized.overallTrackReadinessPercent}% · Covered: ${specialized.coveredTracksCount} / ${specialized.totalTracksCount} · Total Solved: ${specialized.totalSolved} (independent of 29 DSA categories)`;
  }

  gridEl.innerHTML = specialized.tracks
    .map(
      (t) => `
    <div class="track-card" data-topic-id="${t.id}">
      <div class="topic-top">
        <div class="topic-title-wrap">
          <span class="topic-name">${escapeHtml(t.label)}</span>
          <span class="track-skills">${escapeHtml(t.skillsFocus)}</span>
        </div>
        <span class="mastery-pill ${t.masteryLevel}">${t.masteryLevel}</span>
      </div>
      <div class="track-readiness-row">
        <span class="track-readiness-label">${escapeHtml(t.readinessLabel)}</span>
        <span class="track-readiness-pts">${t.weightedScore} / ${t.targetPoints} pts</span>
      </div>
      <div class="topic-progress-row">
        <div class="progress-track"><div class="progress-fill" style="width:${t.readinessPercent}%"></div></div>
        <span class="topic-pct">${t.readinessPercent}%</span>
      </div>
      <div class="topic-diff-bar" title="Easy ${t.easyPercent}% · Medium ${t.mediumPercent}% · Hard ${t.hardPercent}%">
        ${t.total > 0 ? `<div class="diff-seg-easy" style="width:${t.easyPercent}%"></div><div class="diff-seg-medium" style="width:${t.mediumPercent}%"></div><div class="diff-seg-hard" style="width:${t.hardPercent}%"></div>` : ''}
      </div>
      <div class="topic-counts">
        <span>E:${t.easy} (${t.easyPercent}%) · M:${t.medium} (${t.mediumPercent}%) · H:${t.hard} (${t.hardPercent}%)</span>
        <strong>${t.total} / ${t.totalAvailable} (${t.poolCoveragePercent}%)</strong>
      </div>
      <div class="topic-next-tier">${escapeHtml(formatNextTierText(t))}</div>
    </div>`
    )
    .join('');

  gridEl.querySelectorAll('.track-card').forEach((card) => {
    card.addEventListener('click', () => {
      const sel = document.getElementById('history-topic-filter');
      if (sel) sel.value = card.dataset.topicId;
      switchTab('history');
      renderHistorySection(computeOverviewStats(cachedState.submissions).problems);
    });
  });
}

function renderHistorySection(problems) {
  const topicSelect = document.getElementById('history-topic-filter');
  if (topicSelect.options.length <= 1) {
    const dsaGroup = document.createElement('optgroup');
    dsaGroup.label = 'DSA Categories (29)';
    for (const t of DSA_TOPICS) {
      const opt = document.createElement('option');
      opt.value = t.id;
      opt.textContent = t.label;
      dsaGroup.appendChild(opt);
    }
    topicSelect.appendChild(dsaGroup);

    const trackGroup = document.createElement('optgroup');
    trackGroup.label = 'Specialized Tracks';
    for (const t of SPECIALIZED_TRACKS) {
      const opt = document.createElement('option');
      opt.value = t.id;
      opt.textContent = t.label;
      trackGroup.appendChild(opt);
    }
    topicSelect.appendChild(trackGroup);
  }

  const q = (document.getElementById('history-search').value || '').toLowerCase();
  const diffFilter = document.getElementById('history-diff-filter').value;
  const topicFilter = topicSelect.value;

  const filtered = problems
    .filter((p) => {
      if (diffFilter && p.difficulty !== diffFilter) return false;
      if (topicFilter && p.primaryTopicId !== topicFilter) return false;
      if (q) {
        const hay = `${p.number || ''} ${p.title || ''} ${p.slug || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    })
    .sort((a, b) => new Date(b.latestAt || 0) - new Date(a.latestAt || 0));

  const revisions = cachedState.revisions || {};
  document.getElementById('history-tbody').innerHTML =
    filtered
      .map((p) => {
        const isFlagged = Boolean(revisions[p.slug]?.flagged);
        return `
        <tr>
          <td><a href="${escapeHtml(p.url)}" target="_blank" rel="noreferrer" style="color:var(--text);text-decoration:none;font-weight:600">${escapeHtml(
          p.number ? `#${p.number} ` : ''
        )}${escapeHtml(p.title)}</a></td>
          <td><span class="badge ${p.difficulty}">${p.difficulty}</span></td>
          <td>${escapeHtml(p.primaryTopicLabel)}</td>
          <td>${escapeHtml(p.languages.join(', '))}</td>
          <td><code>${escapeHtml(p.latestFilePath || '-')}</code></td>
          <td>${escapeHtml([p.latestRuntime, p.latestMemory].filter(Boolean).join(' / ') || '-')}</td>
          <td>
            <div class="action-btn-group">
              <button
                type="button"
                class="action-pill diff-btn ${p.versions.length > 1 ? 'has-multi' : ''}"
                data-slug="${escapeHtml(p.slug)}"
                title="View solution code &amp; version history"
              >
                <svg class="lucide-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/>
                  <path d="M3 3v5h5"/>
                  <path d="M12 7v5l4 2"/>
                </svg>
                <span>Versions</span>
                <span class="version-count-badge">${p.versions.length}</span>
              </button>
              <button
                type="button"
                class="action-pill revise-btn rev-toggle-btn ${isFlagged ? 'active' : ''}"
                data-slug="${escapeHtml(p.slug)}"
                aria-pressed="${isFlagged ? 'true' : 'false'}"
                title="${isFlagged ? 'Remove from Revision Notebook' : 'Flag for Revision Notebook'}"
              >
                <svg class="lucide-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z"/>
                </svg>
                <span>${isFlagged ? 'Flagged' : 'Revise'}</span>
              </button>
            </div>
          </td>
        </tr>`;
      })
      .join('') || '<tr><td colspan="7" class="panel-meta">No matching synced problems found.</td></tr>';

  document.querySelectorAll('.diff-btn').forEach((btn) => {
    btn.addEventListener('click', () => openDiffViewer(btn.dataset.slug));
  });
  document.querySelectorAll('.rev-toggle-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const slug = btn.dataset.slug;
      const prev = Boolean(cachedState.revisions[slug]?.flagged);
      await storage.updateRevision(slug, { flagged: !prev });
      showToast(!prev ? 'Added to Revision Notebook' : 'Removed from Revision Notebook');
      await loadState();
    });
  });
}

function openDiffViewer(slug) {
  const problem = computeOverviewStats(cachedState.submissions).problems.find((p) => p.slug === slug);
  if (!problem) return;

  const panel = document.getElementById('diff-viewer-panel');
  panel.classList.remove('hidden');
  document.getElementById('diff-title').textContent = `Version History — #${problem.number} ${problem.title}`;
  document.getElementById('diff-subtitle').textContent = `${problem.difficulty} · ${problem.primaryTopicLabel} · ${problem.versions.length} version(s)`;

  const oldSel = document.getElementById('diff-old-select');
  const newSel = document.getElementById('diff-new-select');
  const swapBtn = document.getElementById('swap-diff-btn');
  const copyBtn = document.getElementById('copy-diff-code-btn');

  const optionsHtml = problem.versions
    .map(
      (v, idx) =>
        `<option value="${idx}">v${v.version || idx + 1} · ${escapeHtml(v.languageLabel || v.language)} (${new Date(
          v.syncedAt || v.submittedAt
        ).toLocaleDateString()})</option>`
    )
    .join('');

  oldSel.innerHTML = optionsHtml;
  newSel.innerHTML = optionsHtml;
  oldSel.value = '0';
  newSel.value = String(Math.max(0, problem.versions.length - 1));
  const hasMultiple = problem.versions.length > 1;
  oldSel.classList.toggle('hidden', !hasMultiple);
  swapBtn.classList.toggle('hidden', !hasMultiple);

  const renderDiff = async () => {
    const oldVer = problem.versions[Number(oldSel.value)];
    const newVer = problem.versions[Number(newSel.value)];
    const outputEl = document.getElementById('diff-output');
    outputEl.innerHTML = '<div class="diff-line diff-line-equal"><span class="diff-ln"></span><span class="diff-ln"></span><span class="diff-sign"></span><span>Loading solution code...</span></div>';

    if (oldVer && !oldVer.code && oldVer.filePath) {
      const fetched = await browserAPI.runtime.sendMessage({
        type: 'FETCH_SOLUTION_CODE',
        filePath: oldVer.filePath,
      });
      if (fetched?.ok) oldVer.code = fetched.content;
    }
    if (newVer && !newVer.code && newVer.filePath) {
      const fetched = await browserAPI.runtime.sendMessage({
        type: 'FETCH_SOLUTION_CODE',
        filePath: newVer.filePath,
      });
      if (fetched?.ok) newVer.code = fetched.content;
    }

    const oldCode = oldVer?.code || '';
    const newCode = newVer?.code || '';

    copyBtn.onclick = async () => {
      try {
        await navigator.clipboard.writeText(newCode);
        showToast('Copied solution code to clipboard');
      } catch {
        showToast('Could not copy to clipboard', true);
      }
    };

    if (!hasMultiple || oldSel.value === newSel.value) {
      const lines = newCode.replace(/\r\n/g, '\n').split('\n');
      document.getElementById('diff-stats').innerHTML = `<span class="badge">${escapeHtml(
        newVer?.languageLabel || newVer?.language || ''
      )}</span> <span class="badge">${lines.length} lines</span> ${
        newVer?.runtime ? `<span class="badge Easy">${escapeHtml(newVer.runtime)}</span>` : ''
      } ${newVer?.memory ? `<span class="badge">${escapeHtml(newVer.memory)}</span>` : ''}`;
      outputEl.innerHTML = lines
        .map(
          (txt, idx) =>
            `<div class="diff-line diff-line-equal"><span class="diff-ln">${
              idx + 1
            }</span><span class="diff-ln"></span><span class="diff-sign"></span><span>${escapeHtml(
              txt
            )}</span></div>`
        )
        .join('');
      return;
    }

    const diff = computeLineDiff(oldCode, newCode);
    document.getElementById('diff-stats').innerHTML = `<span class="badge Easy">+${diff.additions} additions</span> <span class="badge Hard">-${diff.deletions} deletions</span>`;
    outputEl.innerHTML = diff.lines
      .map((l) => {
        const sign = l.type === 'add' ? '+' : l.type === 'remove' ? '-' : '';
        return `<div class="diff-line diff-line-${l.type}"><span class="diff-ln">${
          l.oldLine ?? ''
        }</span><span class="diff-ln">${
          l.newLine ?? ''
        }</span><span class="diff-sign">${sign}</span><span>${escapeHtml(l.text)}</span></div>`;
      })
      .join('');
  };

  swapBtn.onclick = () => {
    const tmp = oldSel.value;
    oldSel.value = newSel.value;
    newSel.value = tmp;
    renderDiff();
  };
  oldSel.onchange = renderDiff;
  newSel.onchange = renderDiff;
  renderDiff();
  panel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function renderRevisionsSection(revList) {
  const container = document.getElementById('revisions-list');
  if (!revList.length) {
    container.innerHTML = '<div class="panel-meta">No problems flagged for revision yet. Flag any problem from History!</div>';
    return;
  }

  container.innerHTML = revList
    .map(
      (item) => `
    <div class="revision-card">
      <div class="panel-head" style="margin-bottom:0">
        <div>
          <strong>${escapeHtml(item.number ? `#${item.number} ` : '')}${escapeHtml(item.title)}</strong>
          <span class="badge ${item.difficulty}">${item.difficulty}</span>
          <span class="badge">${escapeHtml(item.primaryTopicLabel)}</span>
          <span class="badge ${item.isDue ? 'warning' : 'success'}">${item.isDue ? 'Due for review' : 'Reviewed'}</span>
        </div>
        <div class="action-btn-group">
          <a class="btn btn-secondary btn-xs" href="${escapeHtml(item.url)}" target="_blank" rel="noreferrer">Open on LeetCode</a>
          <button class="btn btn-secondary btn-xs rev-view-code-btn" data-slug="${escapeHtml(item.slug)}" type="button">View Code</button>
          <button class="btn btn-primary btn-xs mark-reviewed-btn" data-slug="${escapeHtml(item.slug)}" type="button">Mark Reviewed (+3d)</button>
          <button class="btn btn-danger btn-xs unflag-rev-btn" data-slug="${escapeHtml(item.slug)}" type="button">Remove</button>
        </div>
      </div>
      <textarea class="revision-notes" data-slug="${escapeHtml(item.slug)}" placeholder="Write key intuition, edge cases, or complexity notes...">${escapeHtml(
        item.notes
      )}</textarea>
    </div>`
    )
    .join('');

  container.querySelectorAll('.revision-notes').forEach((ta) => {
    ta.addEventListener('change', async () => {
      await storage.updateRevision(ta.dataset.slug, { notes: ta.value });
      showToast('Revision notes saved');
    });
  });

  container.querySelectorAll('.rev-view-code-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      switchTab('history');
      openDiffViewer(btn.dataset.slug);
    });
  });

  container.querySelectorAll('.mark-reviewed-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const slug = btn.dataset.slug;
      const cur = cachedState.revisions[slug] || {};
      const nextDays = Math.min(30, (cur.reviewCount || 0) * 3 + 3);
      const nextReviewAt = new Date(Date.now() + nextDays * 86400 * 1000).toISOString();
      await storage.updateRevision(slug, {
        reviewCount: (cur.reviewCount || 0) + 1,
        lastReviewedAt: new Date().toISOString(),
        nextReviewAt,
      });
      showToast(`Scheduled next review in ${nextDays} days`);
      await loadState();
    });
  });

  container.querySelectorAll('.unflag-rev-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await storage.updateRevision(btn.dataset.slug, { flagged: false });
      await loadState();
    });
  });
}

function renderGitHubSection(auth) {
  const badge = document.getElementById('gh-badge');
  const userBox = document.getElementById('gh-user-box');
  const branchInput = document.getElementById('gh-branch-input');
  const repoSel = document.getElementById('gh-repo-select');

  if (auth?.branch) branchInput.value = auth.branch;
  if (auth?.repoOwner && auth?.repoName && repoSel.options.length === 0) {
    const opt = document.createElement('option');
    opt.value = `${auth.repoOwner}/${auth.repoName}`;
    opt.textContent = `${auth.repoOwner}/${auth.repoName}`;
    opt.selected = true;
    repoSel.appendChild(opt);
  }

  if (auth?.token && auth?.username) {
    badge.textContent = `Connected as @${auth.username}`;
    badge.className = 'badge success';
    userBox.classList.remove('hidden');
    userBox.innerHTML = `
      ${auth.avatarUrl ? `<img src="${escapeHtml(auth.avatarUrl)}" alt="${escapeHtml(auth.username)}" />` : ''}
      <div>
        <strong>@${escapeHtml(auth.username)}</strong>
        <div class="panel-meta">Repo: ${escapeHtml(auth.repoOwner && auth.repoName ? `${auth.repoOwner}/${auth.repoName}` : 'Select a repository')}</div>
      </div>
    `;
  } else {
    badge.textContent = 'Not Connected';
    badge.className = 'badge error';
    userBox.classList.add('hidden');
  }
}

function renderErrorsAndLogs(retryQueue, syncLogs) {
  const qEl = document.getElementById('retry-queue-list');
  if (!retryQueue.length) {
    qEl.innerHTML = '<div class="panel-meta">No failed uploads in the retry queue.</div>';
  } else {
    qEl.innerHTML = retryQueue
      .map(
        (item) => `
      <div class="perf-item">
        <div>
          <strong>${escapeHtml(item.submission?.title || item.key)}</strong>
          <div class="panel-meta">${escapeHtml(item.lastError)} (Attempts: ${item.attempts})</div>
        </div>
        <button class="btn btn-danger btn-xs discard-retry-btn" data-key="${escapeHtml(item.key)}">Discard</button>
      </div>`
      )
      .join('');
    qEl.querySelectorAll('.discard-retry-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        await browserAPI.runtime.sendMessage({ type: 'REMOVE_RETRY_ITEM', key: btn.dataset.key });
        await loadState();
      });
    });
  }

  document.getElementById('logs-tbody').innerHTML =
    syncLogs
      .slice(0, 500)
      .map(
        (l) => `
      <tr>
        <td>${escapeHtml(new Date(l.timestamp).toLocaleString())}</td>
        <td><span class="badge ${escapeHtml(l.level)}">${escapeHtml(l.level)}</span></td>
        <td>${escapeHtml(l.action)}</td>
        <td>${escapeHtml(l.title || l.slug || '-')}</td>
        <td>${escapeHtml(l.message)}</td>
      </tr>`
      )
      .join('') || '<tr><td colspan="5" class="panel-meta">No synchronization logs yet.</td></tr>';
}

function renderSettingsSection(settings) {
  document.getElementById('set-autosync').checked = settings.autoSync !== false;
  document.getElementById('set-overlay').checked = settings.showLeetCodeOverlay !== false;
  document.getElementById('set-problem-notes').checked = settings.includeProblemNotes !== false;
  document.getElementById('set-header-comment').checked = Boolean(settings.includeHeaderComment);
  document.getElementById('set-update-readme').checked = settings.updateRepoReadme !== false;
  document.getElementById('set-folder-style').value = settings.folderStyle || 'title';
  document.getElementById('set-versioning').value = settings.versioningPolicy || 'overwrite';
  document.getElementById('set-commit-template').value =
    settings.commitMessageTemplate || '[{difficulty}] {number}. {title} ({topic}) - {language}';
}

function bindEvents() {
  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  const profileMenu = document.getElementById('sidebar-profile-menu');
  const profileTrigger = document.getElementById('sidebar-profile-trigger');
  const closeProfileMenu = () => {
    profileMenu.classList.add('hidden');
    profileTrigger.setAttribute('aria-expanded', 'false');
  };

  profileTrigger.addEventListener('click', (e) => {
    e.stopPropagation();
    const isHidden = profileMenu.classList.toggle('hidden');
    profileTrigger.setAttribute('aria-expanded', String(!isHidden));
  });

  document.addEventListener('click', (e) => {
    if (!profileMenu.classList.contains('hidden') && !e.target.closest('.sidebar-footer')) {
      closeProfileMenu();
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeProfileMenu();
      document.getElementById('help-modal').classList.add('hidden');
    }
  });

  const openHelpModal = () => {
    closeProfileMenu();
    document.getElementById('help-modal').classList.remove('hidden');
  };

  document.getElementById('footer-settings-btn').addEventListener('click', () => {
    closeProfileMenu();
    switchTab('settings');
  });
  document.getElementById('footer-help-btn').addEventListener('click', openHelpModal);
  document.getElementById('close-help-modal-btn').addEventListener('click', () => {
    document.getElementById('help-modal').classList.add('hidden');
  });
  document.getElementById('help-modal').addEventListener('click', (e) => {
    if (e.target.id === 'help-modal') {
      document.getElementById('help-modal').classList.add('hidden');
    }
  });

  document.querySelectorAll('[data-jump-tab]').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.jumpTab));
  });

  document.getElementById('refresh-btn').addEventListener('click', loadState);
  document.getElementById('theme-toggle-btn').addEventListener('click', async () => {
    const next = cachedState.settings.theme === 'light' ? 'dark' : 'light';
    await storage.updateSettings({ theme: next });
    await loadState();
  });

  document.getElementById('topic-search').addEventListener('input', () => {
    renderTopicsGrid(computeTopicMastery(cachedState.submissions).topics);
  });

  ['history-search', 'history-diff-filter', 'history-topic-filter'].forEach((id) => {
    document.getElementById(id).addEventListener('input', () => {
      renderHistorySection(computeOverviewStats(cachedState.submissions).problems);
    });
  });

  document.getElementById('close-diff-btn').addEventListener('click', () => {
    document.getElementById('diff-viewer-panel').classList.add('hidden');
  });

  // GitHub verification
  document.getElementById('verify-token-btn').addEventListener('click', async () => {
    const token = document.getElementById('gh-token-input').value.trim();
    if (!token) {
      showToast('Enter a GitHub Personal Access Token first.', true);
      return;
    }
    const res = await browserAPI.runtime.sendMessage({ type: 'VERIFY_GITHUB_TOKEN', token });
    if (!res?.ok) {
      showToast(res?.message || 'Token verification failed', true);
      return;
    }
    await storage.setGitHubAuth({
      token,
      username: res.user.username,
      name: res.user.name || res.user.username,
      email: res.user.email || '',
      avatarUrl: res.user.avatarUrl,
      connected: true,
      lastVerifiedAt: new Date().toISOString(),
    });
    const repoSel = document.getElementById('gh-repo-select');
    repoSel.innerHTML = (res.repos || [])
      .map(
        (r) =>
          `<option value="${escapeHtml(r.fullName)}" data-branch="${escapeHtml(r.defaultBranch)}">${escapeHtml(
            r.fullName
          )} (${r.private ? 'private' : 'public'})</option>`
      )
      .join('');
    showToast(`Verified GitHub account @${res.user.username}`);
    await loadState();
  });

  document.getElementById('gh-repo-select').addEventListener('change', (e) => {
    const selected = e.target.selectedOptions?.[0];
    const branch = selected?.dataset?.branch;
    if (branch) {
      document.getElementById('gh-branch-input').value = branch;
    }
  });

  document.getElementById('cal-prev-btn').addEventListener('click', () => {
    calendarCursor.month -= 1;
    if (calendarCursor.month < 0) {
      calendarCursor.month = 11;
      calendarCursor.year -= 1;
    }
    renderCalendarSection(
      cachedState.submissions,
      buildContributionCalendar(cachedState.submissions, 182)
    );
  });

  document.getElementById('cal-next-btn').addEventListener('click', () => {
    calendarCursor.month += 1;
    if (calendarCursor.month > 11) {
      calendarCursor.month = 0;
      calendarCursor.year += 1;
    }
    renderCalendarSection(
      cachedState.submissions,
      buildContributionCalendar(cachedState.submissions, 182)
    );
  });

  document.getElementById('cal-today-btn').addEventListener('click', () => {
    const n = new Date();
    calendarCursor = { year: n.getFullYear(), month: n.getMonth() };
    selectedDateKey = `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(
      n.getDate()
    ).padStart(2, '0')}`;
    renderCalendarSection(
      cachedState.submissions,
      buildContributionCalendar(cachedState.submissions, 182)
    );
  });

  const handleRestoreFromGitHub = async (btn) => {
    const prevText = btn?.textContent;
    if (btn) {
      btn.disabled = true;
      btn.textContent = 'Syncing from GitHub...';
    }
    try {
      const res = await browserAPI.runtime.sendMessage({ type: 'RESTORE_FROM_GITHUB' });
      if (!res?.ok) {
        showToast(res?.error || res?.message || 'Could not restore from GitHub', true);
        return;
      }
      showToast(
        res.restoredCount > 0
          ? `Restored ${res.restoredCount} submission(s) from GitHub (${res.source})`
          : 'Connected repo has no saved solutions yet.'
      );
      await loadState();
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = prevText;
      }
    }
  };

  document.getElementById('restore-gh-topbar-btn').addEventListener('click', (e) => {
    handleRestoreFromGitHub(e.currentTarget);
  });

  document.getElementById('restore-gh-btn').addEventListener('click', (e) => {
    handleRestoreFromGitHub(e.currentTarget);
  });

  document.getElementById('backup-gh-btn').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.textContent = 'Backing up...';
    try {
      const res = await browserAPI.runtime.sendMessage({ type: 'BACKUP_STATE_TO_GITHUB' });
      if (!res?.ok) {
        showToast(res?.error || res?.message || 'Backup failed', true);
        return;
      }
      showToast(`Backed up ${res.count} submission(s) & revision notes to GitHub!`);
      await loadState();
    } finally {
      btn.disabled = false;
      btn.textContent = 'Backup & Update GitHub README';
    }
  });

  document.getElementById('save-repo-btn').addEventListener('click', async () => {
    const fullName = document.getElementById('gh-repo-select').value;
    const branch = document.getElementById('gh-branch-input').value.trim() || 'main';
    if (!fullName || !fullName.includes('/')) {
      showToast('Select a repository first.', true);
      return;
    }
    const [repoOwner, repoName] = fullName.split('/');
    await storage.setGitHubAuth({ repoOwner, repoName, branch, connected: true });
    showToast(`Repository set to ${fullName} (${branch}) — checking GitHub backup...`);
    await handleRestoreFromGitHub(null);
  });

  document.getElementById('create-repo-btn').addEventListener('click', async () => {
    const btn = document.getElementById('create-repo-btn');
    const name = document.getElementById('new-repo-name').value.trim();
    const isPrivate = document.getElementById('new-repo-private').checked;
    if (!name) {
      showToast('Enter a repository name.', true);
      return;
    }
    btn.disabled = true;
    btn.textContent = 'Creating & initializing folders...';
    try {
      const res = await browserAPI.runtime.sendMessage({
        type: 'CREATE_GITHUB_REPO',
        name,
        isPrivate,
      });
      if (!res?.ok) {
        showToast(res?.message || 'Failed to create repository', true);
        return;
      }
      await storage.setGitHubAuth({
        repoOwner: res.repo.owner,
        repoName: res.repo.name,
        branch: res.repo.defaultBranch || 'main',
        connected: true,
      });
      showToast(
        res.scaffoldWarning
          ? `Connected ${res.repo.fullName} (${res.scaffoldWarning})`
          : `Created ${res.repo.fullName} with all 29 DSA folders!`
      );
      await loadState();
    } finally {
      btn.disabled = false;
      btn.textContent = 'Create & Connect Repo';
    }
  });

  document.getElementById('init-scaffold-btn').addEventListener('click', async () => {
    const btn = document.getElementById('init-scaffold-btn');
    btn.disabled = true;
    btn.textContent = 'Initializing 29 DSA folders...';
    try {
      const res = await browserAPI.runtime.sendMessage({ type: 'INITIALIZE_REPO_SCAFFOLD' });
      if (!res?.ok) {
        showToast(res?.error || res?.message || 'Scaffold initialization failed', true);
        return;
      }
      showToast('Initialized all 29 DSA + Database/Bash/JS folders & README.md on GitHub!');
      await loadState();
    } finally {
      btn.disabled = false;
      btn.textContent = 'Initialize All DSA & Track Folders + README';
    }
  });

  document.getElementById('disconnect-gh-btn').addEventListener('click', async () => {
    await storage.clearGitHubAuth();
    document.getElementById('gh-token-input').value = '';
    showToast('GitHub disconnected');
    await loadState();
  });

  document.getElementById('retry-all-btn').addEventListener('click', async () => {
    const res = await browserAPI.runtime.sendMessage({ type: 'RETRY_QUEUE_NOW' });
    showToast(`Retried ${res?.processed || 0}, succeeded: ${res?.succeeded || 0}`);
    await loadState();
  });

  document.getElementById('save-settings-btn').addEventListener('click', async () => {
    await storage.updateSettings({
      autoSync: document.getElementById('set-autosync').checked,
      showLeetCodeOverlay: document.getElementById('set-overlay').checked,
      includeProblemNotes: document.getElementById('set-problem-notes').checked,
      includeHeaderComment: document.getElementById('set-header-comment').checked,
      updateRepoReadme: document.getElementById('set-update-readme').checked,
      folderStyle: document.getElementById('set-folder-style').value,
      versioningPolicy: document.getElementById('set-versioning').value,
      commitMessageTemplate: document.getElementById('set-commit-template').value.trim(),
    });
    showToast('Settings saved');
    await loadState();
  });

  document.getElementById('export-data-btn').addEventListener('click', () => {
    const exportPayload = {
      exportedAt: new Date().toISOString(),
      settings: cachedState.settings,
      submissions: cachedState.submissions,
      revisions: cachedState.revisions,
    };
    const blob = new Blob([JSON.stringify(exportPayload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `leetcode-autosync-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  });
}

bindEvents();
loadState();
