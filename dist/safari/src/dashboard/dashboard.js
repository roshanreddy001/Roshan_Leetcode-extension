import { browserAPI, detectBrowserFamily } from '../shared/browser-api.js';
import {
  buildContributionCalendar,
  buildMonthlyCalendar,
  buildRevisionList,
  computeEngagementProgress,
  computeOverviewStats,
  computePerformanceMetrics,
  computeSpecializedTracksMastery,
  computeTopicMastery,
  computeWeeklyVelocity,
  groupProblemsByDate,
} from '../shared/analytics.js';
import {
  ALL_TOPICS,
  DSA_TOPICS,
  SPECIALIZED_TRACKS,
  STORAGE_KEYS,
  THEME_PALETTES,
} from '../shared/constants.js';
import { computeLineDiff } from '../shared/diff-engine.js';
import { buildGitHubFileUrl, getLanguageMeta } from '../shared/file-formatter.js';
import { StorageManager } from '../shared/storage.js';

const storage = new StorageManager();
let cachedState = null;
const collapsedDateKeys = new Set();
let activeTopicTierFilter = '';
let activeTopicSort = 'default';
let activeRevisionFilter = 'due';
let activeLogLevelFilter = '';
let diffSplitMode = false;
const VALID_TABS = new Set(['overview', 'topics', 'history', 'revisions', 'github', 'errors', 'settings']);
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

function switchTab(tabId, { updateHash = true } = {}) {
  const targetTab = VALID_TABS.has(tabId) ? tabId : 'overview';
  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === targetTab);
  });
  document.querySelectorAll('.tab-panel').forEach((panel) => {
    panel.classList.toggle('active', panel.id === `tab-${targetTab}`);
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
  const [title, sub] = titles[targetTab] || ['Dashboard', ''];
  document.getElementById('page-title').textContent = title;
  document.getElementById('page-subtitle').textContent = sub;
  if (updateHash && window.location.hash !== `#${targetTab}`) {
    history.replaceState(null, '', `#${targetTab}`);
  }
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

const VALID_PALETTE_IDS = new Set(THEME_PALETTES.map((p) => p.id));

function applyThemeToDom(settings = {}) {
  const mode = settings.theme === 'light' ? 'light' : 'dark';
  const palette = VALID_PALETTE_IDS.has(settings.themePalette) ? settings.themePalette : 'emerald';
  document.body.className = mode === 'light' ? 'theme-light' : 'theme-dark';
  document.body.dataset.palette = palette;

  const toggleBtn = document.getElementById('theme-toggle-btn');
  if (toggleBtn) {
    toggleBtn.textContent = mode === 'light' ? 'Dark Mode' : 'Light Mode';
  }
  const darkBtn = document.getElementById('mode-dark-btn');
  const lightBtn = document.getElementById('mode-light-btn');
  darkBtn?.classList.toggle('active', mode === 'dark');
  lightBtn?.classList.toggle('active', mode === 'light');
  return { mode, palette };
}

function renderPaletteControls(settings = {}) {
  const { mode, palette } = applyThemeToDom(settings);
  const currentPaletteObj = THEME_PALETTES.find((p) => p.id === palette) || THEME_PALETTES[0];

  const swatchEl = document.getElementById('topbar-palette-swatch');
  if (swatchEl && currentPaletteObj) {
    const shade = currentPaletteObj[mode];
    swatchEl.style.background = `linear-gradient(135deg, ${shade.accent}, ${shade.secondary})`;
  }

  const selectEl = document.getElementById('topbar-palette-select');
  if (selectEl) {
    if (selectEl.options.length !== THEME_PALETTES.length) {
      selectEl.innerHTML = THEME_PALETTES.map(
        (p) => `<option value="${p.id}">${escapeHtml(p.name)}</option>`
      ).join('');
      selectEl.onchange = async () => {
        const nextPalette = selectEl.value;
        await storage.updateSettings({ themePalette: nextPalette });
        cachedState.settings = { ...cachedState.settings, themePalette: nextPalette };
        renderPaletteControls(cachedState.settings);
        showToast(`Theme palette → ${THEME_PALETTES.find((p) => p.id === nextPalette)?.name || nextPalette}`);
      };
    }
    selectEl.value = palette;
  }

  const gridEl = document.getElementById('settings-palette-grid');
  if (gridEl) {
    gridEl.innerHTML = THEME_PALETTES.map((p) => {
      const isSelected = p.id === palette;
      return `
        <button type="button" class="palette-card ${isSelected ? 'active' : ''}" data-palette-id="${p.id}">
          <div class="palette-card-title">
            <span>${escapeHtml(p.name)}</span>
            ${isSelected ? '<span class="badge success">Active</span>' : ''}
          </div>
          <div class="palette-card-sub">${escapeHtml(p.tagline)}</div>
          <div class="palette-preview-pair">
            <div class="palette-mini-mode" style="background:${p.dark.bg}; color:#f8fafc">
              <span class="palette-mini-label">Dark</span>
              <span class="palette-mini-swatches">
                <span class="palette-swatch-chip" style="background:${p.dark.surface}"></span>
                <span class="palette-swatch-chip" style="background:${p.dark.accent}"></span>
                <span class="palette-swatch-chip" style="background:${p.dark.secondary}"></span>
              </span>
            </div>
            <div class="palette-mini-mode" style="background:${p.light.bg}; color:#0f172a">
              <span class="palette-mini-label">Light</span>
              <span class="palette-mini-swatches">
                <span class="palette-swatch-chip" style="background:${p.light.surface}"></span>
                <span class="palette-swatch-chip" style="background:${p.light.accent}"></span>
                <span class="palette-swatch-chip" style="background:${p.light.secondary}"></span>
              </span>
            </div>
          </div>
        </button>`;
    }).join('');

    gridEl.querySelectorAll('.palette-card').forEach((card) => {
      card.addEventListener('click', async () => {
        const nextPalette = card.dataset.paletteId;
        await storage.updateSettings({ themePalette: nextPalette });
        cachedState.settings = { ...cachedState.settings, themePalette: nextPalette };
        renderPaletteControls(cachedState.settings);
        showToast(`Palette applied: ${THEME_PALETTES.find((p) => p.id === nextPalette)?.name || nextPalette}`);
      });
    });
  }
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
  renderPaletteControls(settings);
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

function buildDashboardMetrics(state) {
  const { settings, submissions, revisions } = state;
  const overview = computeOverviewStats(submissions);
  const mastery = computeTopicMastery(submissions);
  const calendar = buildContributionCalendar(submissions, 182);
  const velocity = computeWeeklyVelocity(submissions, 8);
  const perf = computePerformanceMetrics(submissions);
  const revList = buildRevisionList(submissions, revisions);
  const engagement = computeEngagementProgress({
    submissions,
    settings,
    overview,
    mastery,
    calendar,
    velocity,
    revisions,
  });
  return { overview, mastery, calendar, velocity, perf, revList, engagement };
}

function renderAll() {
  const { settings, auth, submissions, retryQueue, syncLogs } = cachedState;
  const { overview, mastery, calendar, velocity, perf, revList, engagement } =
    buildDashboardMetrics(cachedState);

  // Sidebar & badges (Revision badge tracks only actionable due items)
  const dueRevisionCount = revList.filter((r) => r.isDue).length;
  document.getElementById('sidebar-browser').textContent = `${detectBrowserFamily()} · MV3`;
  const navRevBadge = document.getElementById('nav-rev-count');
  if (navRevBadge) {
    navRevBadge.textContent = String(dueRevisionCount);
    navRevBadge.classList.toggle('warn', dueRevisionCount > 0);
  }
  document.getElementById('nav-err-count').textContent = String(retryQueue.length);
  renderSidebarFooter(auth);

  // Overview KPIs
  document.getElementById('kpi-total').textContent = String(overview.totalSolved);
  document.getElementById('kpi-submissions').textContent = `${overview.totalSubmissionsSynced} synced commits`;
  document.getElementById('kpi-easy').textContent = String(overview.easy);
  document.getElementById('kpi-medium').textContent = String(overview.medium);
  document.getElementById('kpi-hard').textContent = String(overview.hard);

  const totalDenom = overview.totalSolved || 1;
  const easyPct = overview.totalSolved ? Math.round((overview.easy / totalDenom) * 100) : 0;
  const mediumPct = overview.totalSolved ? Math.round((overview.medium / totalDenom) * 100) : 0;
  const hardPct = overview.totalSolved ? Math.round((overview.hard / totalDenom) * 100) : 0;
  document.getElementById('kpi-easy-pct').textContent = `${easyPct}% Easy questions solved till now`;
  document.getElementById('kpi-medium-pct').textContent = `${mediumPct}% Medium questions solved till now`;
  document.getElementById('kpi-hard-pct').textContent = `${hardPct}% Hard questions solved till now`;
  document.getElementById('kpi-streak').textContent = `${calendar.currentStreak}d`;
  document.getElementById('kpi-longest-streak').textContent = engagement.streakAtRisk
    ? `Longest: ${calendar.longestStreak}d · ${engagement.dayTimeLeftLabel}`
    : `Longest: ${calendar.longestStreak}d · Next: ${engagement.nextStreakMilestone}d`;

  renderOverviewActionStrip(overview, revList, retryQueue, calendar, engagement);
  renderWeeklyVelocityChart(velocity, engagement);
  renderDifficultyDonut(overview);
  renderReadinessGauge(mastery);
  renderTargetsAndMilestones(engagement);

  // Contribution Calendar (Monthly Grid + 26-Week Heatmap with Month/Day/Year labels)
  document.getElementById('calendar-active-days').textContent = `${calendar.activeDays} active days`;
  renderCalendarSection(submissions, calendar);

  // Difficulty Bar & Language Mix & Recent Feed & Performance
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

  renderRecentActivityFeed(overview.problems);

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
          <button type="button" class="recent-feed-item overview-topic-jump" data-topic-id="${escapeHtml(t.id)}">
            <span><strong>${escapeHtml(t.label)}</strong></span>
            <span class="mastery-pill ${escapeHtml(t.masteryLevel)}">${t.total} solved · ${t.weightedScore} pts (${escapeHtml(t.masteryLevel)})</span>
          </button>`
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
  document.querySelectorAll('.overview-topic-jump').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.getElementById('history-topic-filter').value = btn.dataset.topicId;
      switchTab('history');
      renderHistorySection(computeOverviewStats(cachedState.submissions).problems);
    });
  });

  renderTopicsSummary(mastery);
  renderTopicsGrid(mastery.topics);
  renderSpecializedTracksSection(computeSpecializedTracksMastery(submissions));
  renderHistorySection(overview.problems);
  renderRevisionsSection(revList);
  renderGitHubSection(auth);
  renderErrorsAndLogs(retryQueue, syncLogs);
  renderSettingsSection(settings);
}

function renderOverviewActionStrip(overview, revList, retryQueue, calendar, engagement) {
  const strip = document.getElementById('overview-action-strip');
  if (!strip) return;
  const dueCount = revList.filter((r) => r.isDue).length;
  const todayCell = calendar.cells?.[calendar.cells.length - 1];
  const solvedToday = todayCell?.count || 0;

  if (!dueCount && !retryQueue.length && !overview.totalSolved && !engagement?.streakAtRisk) {
    strip.className = 'action-strip hidden';
    strip.innerHTML = '';
    return;
  }

  const parts = [];
  if (engagement) {
    parts.push(
      `<span><strong>Today:</strong> ${solvedToday} / ${engagement.dailyTarget} target · <span class="time-left-pill">${escapeHtml(
        engagement.dayTimeLeftLabel
      )}</span></span>`
    );
    parts.push(
      `<span><strong>Week:</strong> ${engagement.weekSolved} / ${engagement.weeklyTarget} · <span class="time-left-pill">${escapeHtml(
        engagement.weekTimeLeftLabel
      )}</span></span>`
    );
  } else {
    parts.push(`<span><strong>Today:</strong> ${solvedToday} problem(s) synced</span>`);
  }
  if (engagement?.streakAtRisk) {
    parts.push(
      `<span class="badge warning">Protect ${engagement.currentStreak}d streak (${escapeHtml(
        engagement.dayTimeLeftLabel
      )})</span>`
    );
  }
  if (dueCount > 0) {
    parts.push(`<span class="badge warning">${dueCount} due for spaced review</span>`);
  }
  if (retryQueue.length > 0) {
    parts.push(`<span class="badge error">${retryQueue.length} queued upload(s) need attention</span>`);
  }

  strip.className = `action-strip${
    retryQueue.length > 0 || dueCount > 0 || engagement?.streakAtRisk ? ' has-warning' : ''
  }`;
  strip.innerHTML = `
    <div class="action-strip-items">${parts.join('')}</div>
    <div class="action-strip-btns">
      ${
        dueCount > 0
          ? '<button type="button" class="btn btn-secondary btn-xs" id="strip-review-btn">Review Due Now →</button>'
          : ''
      }
      ${
        retryQueue.length > 0
          ? '<button type="button" class="btn btn-danger btn-xs" id="strip-errors-btn">Inspect Errors →</button>'
          : ''
      }
      <button type="button" class="btn btn-secondary btn-xs" id="strip-mobile-sync-btn">Sync Missed Mobile</button>
    </div>
  `;

  document.getElementById('strip-review-btn')?.addEventListener('click', () => switchTab('revisions'));
  document.getElementById('strip-errors-btn')?.addEventListener('click', () => switchTab('errors'));
  document.getElementById('strip-mobile-sync-btn')?.addEventListener('click', () => switchTab('history'));
}

function renderWeeklyVelocityChart(velocity, engagement = {}) {
  const chartEl = document.getElementById('weekly-velocity-chart');
  const metaEl = document.getElementById('velocity-meta');
  const deltaEl = document.getElementById('velocity-delta-badge');
  if (!chartEl) return;

  const weeklyTarget = engagement.weeklyTarget || 7;
  const weekTimeLeftLabel = engagement.weekTimeLeftLabel || '';
  const paceNeeded = engagement.requiredDailyPaceForWeekly || 0;

  const maxCount = Math.max(1, weeklyTarget, ...velocity.weeks.map((w) => w.count));
  // .velocity-bar-track is 82px tall and sits 21px above bottom (16px label + 5px gap)
  const targetLineBottomPx = 21 + Math.round((weeklyTarget / maxCount) * 82);

  if (metaEl) {
    metaEl.textContent = `${velocity.totalInWindow} solved in last 8 weeks · ${
      weekTimeLeftLabel || `Target: ${weeklyTarget}/wk`
    }`;
  }
  if (deltaEl) {
    const sign = velocity.delta > 0 ? '+' : '';
    deltaEl.textContent = `${velocity.currentWeekCount}/${weeklyTarget} this week (${sign}${velocity.delta} vs prev)`;
    deltaEl.className = `badge ${
      velocity.currentWeekCount >= weeklyTarget
        ? 'success'
        : velocity.delta > 0
          ? 'success'
          : velocity.delta < 0
            ? 'warning'
            : ''
    }`;
  }

  const paceNote =
    velocity.currentWeekCount >= weeklyTarget
      ? 'Weekly goal hit ✓'
      : paceNeeded > 0
        ? `${engagement.weeklyRemaining} left · ~${paceNeeded}/day needed`
        : `${engagement.weeklyRemaining ?? weeklyTarget} left`;

  chartEl.innerHTML = `
    <div class="velocity-legend-row">
      <span class="velocity-legend-goal"><span class="velocity-legend-swatch"></span>Goal: ${weeklyTarget}/wk</span>
      <span class="velocity-legend-time">${escapeHtml(paceNote)}</span>
    </div>
    <div class="velocity-bars">
      <div class="velocity-target-line" style="bottom: ${targetLineBottomPx}px"></div>
      ${velocity.weeks
        .map((w, idx) => {
          const hPct = w.count > 0 ? Math.max(8, Math.round((w.count / maxCount) * 100)) : 0;
          const isCurrent = idx === velocity.weeks.length - 1;
          return `
            <div class="velocity-col" title="Week of ${escapeHtml(w.label)}: ${w.count} solved (E:${w.easy} M:${w.medium} H:${w.hard})">
              <span class="velocity-count">${w.count}</span>
              <div class="velocity-bar-track">
                ${
                  w.count > 0
                    ? `<div class="velocity-bar-fill ${isCurrent ? 'is-current' : ''}" style="height:${hPct}%"></div>`
                    : ''
                }
              </div>
              <span class="velocity-label">${escapeHtml(w.label)}</span>
            </div>`;
        })
        .join('')}
    </div>
  `;
}

function renderTargetsAndMilestones(engagement) {
  const targetsWrap = document.getElementById('overview-targets-wrap');
  const targetsMeta = document.getElementById('overview-targets-meta');
  const milestonesGrid = document.getElementById('overview-milestones-grid');
  const milestonesBadge = document.getElementById('overview-milestones-badge');

  if (targetsMeta) {
    targetsMeta.textContent = engagement.streakAtRisk
      ? `Protect your ${engagement.currentStreak}d streak (${engagement.dayTimeLeftLabel}) · Next badge: ${engagement.nextStreakMilestone}d`
      : `${engagement.dayTimeLeftLabel} · ${engagement.weekTimeLeftLabel}`;
  }

  if (targetsWrap) {
    const rec = engagement.recommendedTarget;
    const renderGoalBar = (label, timePill, current, target, pct, done, sub) => `
      <div class="target-goal-item">
        <div class="target-goal-head">
          <span class="target-goal-head-left">
            <span>${escapeHtml(label)}</span>
            ${timePill ? `<span class="time-left-pill">${escapeHtml(timePill)}</span>` : ''}
          </span>
          <span><strong>${current} / ${target}</strong> ${
            done ? '<span class="badge success">Hit</span>' : `<span class="badge">${pct}%</span>`
          }</span>
        </div>
        <div class="progress-track"><div class="progress-fill" style="width:${pct}%"></div></div>
        <div class="target-goal-sub">${escapeHtml(sub)}</div>
      </div>`;

    const weeklyPaceSub = engagement.weeklyComplete
      ? `Weekly volume target reached! Next streak badge: ${engagement.nextStreakMilestone}d (${engagement.daysToStreakMilestone}d left)`
      : `${engagement.weeklyRemaining} more this week (~${engagement.requiredDailyPaceForWeekly}/day across ${engagement.activeWeekDaysLeft} day(s) left)`;

    targetsWrap.innerHTML = `
      ${renderGoalBar(
        'Daily Solve Target',
        engagement.dayTimeLeftLabel,
        engagement.todaySolved,
        engagement.dailyTarget,
        engagement.dailyPercent,
        engagement.dailyComplete,
        engagement.dailyComplete
          ? 'Today’s target complete — keep the momentum going!'
          : `${engagement.dailyRemaining} more problem(s) before midnight`
      )}
      ${renderGoalBar(
        'Weekly Solve Target',
        engagement.weekTimeLeftLabel,
        engagement.weekSolved,
        engagement.weeklyTarget,
        engagement.weeklyPercent,
        engagement.weeklyComplete,
        weeklyPaceSub
      )}
      ${
        engagement.weeklyMediumHardTarget > 0
          ? renderGoalBar(
              'Weekly Medium / Hard Challenge',
              engagement.weekTimeLeftLabel,
              engagement.weekMediumHardSolved,
              engagement.weeklyMediumHardTarget,
              engagement.weeklyMediumHardPercent,
              engagement.weeklyMediumHardComplete,
              engagement.weeklyMediumHardComplete
                ? 'Weekly Medium/Hard quality challenge complete!'
                : `${engagement.weeklyMediumHardRemaining} more Medium or Hard problem(s) before week ends`
            )
          : ''
      }
      ${
        engagement.allTargetsComplete
          ? `<div class="target-stretch-banner">
              <span><strong>All targets hit!</strong> Want a bigger challenge? Raise your daily/weekly goals or push into Hard &amp; Specialized Tracks.</span>
              <button type="button" class="btn btn-secondary btn-xs" id="stretch-raise-targets-btn">Raise Targets</button>
            </div>`
          : ''
      }
      ${
        rec
          ? `<button type="button" class="target-recommend-card" id="overview-next-focus-btn">
              <div>
                <div class="target-recommend-label">Suggested Next Target</div>
                <div class="target-recommend-title">${escapeHtml(rec.title)}</div>
                <div class="target-recommend-sub">${escapeHtml(rec.subtitle)}</div>
              </div>
              <span class="badge success">${
                rec.type === 'revision'
                  ? 'Review →'
                  : rec.type === 'mastered'
                    ? 'Tracks →'
                    : 'Explore →'
              }</span>
            </button>`
          : ''
      }
    `;

    document.getElementById('stretch-raise-targets-btn')?.addEventListener('click', () => {
      switchTab('settings');
    });

    document.getElementById('overview-next-focus-btn')?.addEventListener('click', () => {
      if (!rec) return;
      if (rec.type === 'revision') {
        switchTab('revisions');
      } else if (rec.type === 'mastered') {
        if (engagement.dueRevisionsCount > 0) {
          switchTab('revisions');
        } else {
          switchTab('topics');
          document.getElementById('specialized-tracks-panel')?.scrollIntoView({ behavior: 'smooth' });
        }
      } else if (rec.topicId) {
        document.getElementById('topic-search').value = rec.topicLabel || '';
        switchTab('topics');
        renderTopicsGrid(computeTopicMastery(cachedState.submissions).topics);
      }
    });
  }

  if (milestonesBadge) {
    milestonesBadge.textContent = engagement.allMilestonesMaxed
      ? `${engagement.rankTitle} · All ${engagement.totalTiersCount} Tiers Maxed`
      : `${engagement.rankTitle} · ${engagement.unlockedTiersCount} / ${engagement.totalTiersCount} Tiers`;
    milestonesBadge.className = `badge ${
      engagement.allMilestonesMaxed ? 'gold' : engagement.unlockedTiersCount > 0 ? 'success' : ''
    }`;
  }

  if (milestonesGrid) {
    milestonesGrid.innerHTML = engagement.milestones
      .map(
        (m) => `
      <div class="milestone-card ${m.maxed ? 'maxed' : m.unlocked ? 'unlocked' : ''}">
        <div class="milestone-head">
          <span class="milestone-title">${escapeHtml(m.title)}</span>
          <span class="badge ${m.maxed ? 'gold' : m.unlocked ? 'success' : ''}">${escapeHtml(
            m.tierLabel
          )}</span>
        </div>
        <div class="milestone-desc">${escapeHtml(m.description)}</div>
        <div class="milestone-foot">
          <div class="progress-track"><div class="progress-fill" style="width:${m.progressPercent}%"></div></div>
          <span>${m.maxed ? `${m.current}✓` : `${m.current}/${m.target}`}</span>
        </div>
      </div>`
      )
      .join('');
  }
}

function renderDifficultyDonut(overview) {
  const wrap = document.getElementById('difficulty-donut-wrap');
  if (!wrap) return;
  const total = overview.totalSolved || 0;
  const r = 38;
  const c = 2 * Math.PI * r;
  const easyLen = total ? (overview.easy / total) * c : 0;
  const medLen = total ? (overview.medium / total) * c : 0;
  const hardLen = total ? (overview.hard / total) * c : 0;

  wrap.innerHTML = `
    <svg width="96" height="96" viewBox="0 0 96 96" aria-label="Difficulty distribution">
      <circle cx="48" cy="48" r="${r}" fill="none" stroke="rgba(148,163,184,0.14)" stroke-width="10" />
      ${
        total > 0
          ? `<g transform="rotate(-90 48 48)">
              <circle cx="48" cy="48" r="${r}" fill="none" stroke="var(--easy)" stroke-width="10"
                stroke-dasharray="${easyLen.toFixed(2)} ${c.toFixed(2)}" stroke-dashoffset="0" />
              <circle cx="48" cy="48" r="${r}" fill="none" stroke="var(--medium)" stroke-width="10"
                stroke-dasharray="${medLen.toFixed(2)} ${c.toFixed(2)}" stroke-dashoffset="${(-easyLen).toFixed(2)}" />
              <circle cx="48" cy="48" r="${r}" fill="none" stroke="var(--hard)" stroke-width="10"
                stroke-dasharray="${hardLen.toFixed(2)} ${c.toFixed(2)}" stroke-dashoffset="${(-(easyLen + medLen)).toFixed(2)}" />
            </g>`
          : ''
      }
    </svg>
    <div class="donut-center-text">
      <strong>${total}</strong>
      <span>Solved</span>
    </div>
  `;
}

function renderReadinessGauge(mastery) {
  const wrap = document.getElementById('overview-readiness-gauge');
  const subEl = document.getElementById('overview-readiness-sub');
  if (!wrap) return;

  const pct = Math.min(100, Math.max(0, Number(mastery.overallReadinessPercent || 0)));
  const r = 38;
  const c = 2 * Math.PI * r;
  const fillLen = (pct / 100) * c;
  const heroMasterCount = (mastery.tierCounts?.Hero || 0) + (mastery.tierCounts?.Master || 0);

  if (subEl) {
    subEl.textContent = `${mastery.coveredTopicsCount} / ${mastery.totalTopicsCount} categories explored`;
  }

  wrap.innerHTML = `
    <div class="difficulty-donut-wrap">
      <svg width="96" height="96" viewBox="0 0 96 96" aria-label="Overall DSA readiness">
        <circle cx="48" cy="48" r="${r}" fill="none" stroke="rgba(148,163,184,0.14)" stroke-width="10" />
        <g transform="rotate(-90 48 48)">
          <circle cx="48" cy="48" r="${r}" fill="none" stroke="var(--accent)" stroke-width="10"
            stroke-linecap="round"
            stroke-dasharray="${fillLen.toFixed(2)} ${c.toFixed(2)}" />
        </g>
      </svg>
      <div class="donut-center-text">
        <strong>${pct}%</strong>
        <span>Ready</span>
      </div>
    </div>
    <div class="readiness-gauge-stats">
      <div class="readiness-gauge-stat-row"><span>Coverage</span><strong>${mastery.coveragePercent}%</strong></div>
      <div class="readiness-gauge-stat-row"><span>Proficient+</span><strong>${(mastery.tierCounts?.Proficient || 0) + heroMasterCount}</strong></div>
      <div class="readiness-gauge-stat-row"><span>Master / Hero</span><strong>${heroMasterCount}</strong></div>
    </div>
  `;
}

function renderRecentActivityFeed(problems = []) {
  const feedEl = document.getElementById('overview-recent-feed');
  if (!feedEl) return;
  const recent = [...problems]
    .sort((a, b) => new Date(b.latestAt || 0) - new Date(a.latestAt || 0))
    .slice(0, 5);

  if (!recent.length) {
    feedEl.innerHTML = '<div class="panel-meta">No accepted submissions synced yet.</div>';
    return;
  }

  feedEl.innerHTML = recent
    .map(
      (p) => `
    <button type="button" class="recent-feed-item recent-feed-open-btn" data-slug="${escapeHtml(p.slug)}" title="Inspect code &amp; versions">
      <div class="recent-feed-left">
        <span class="badge ${escapeHtml(p.difficulty)}">${escapeHtml(p.difficulty)}</span>
        <span class="recent-feed-title">${escapeHtml(p.number ? `#${p.number} ` : '')}${escapeHtml(p.title)}</span>
      </div>
      <span class="panel-meta">${escapeHtml(p.primaryTopicLabel)} · ${escapeHtml(p.languages.join(', '))}</span>
    </button>`
    )
    .join('');

  feedEl.querySelectorAll('.recent-feed-open-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      switchTab('history');
      openDiffViewer(btn.dataset.slug);
    });
  });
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

  const syncImporterDates = (dateKey) => {
    const startInput = document.getElementById('import-start-date');
    const endInput = document.getElementById('import-end-date');
    if (startInput) startInput.value = dateKey;
    if (endInput) endInput.value = dateKey;
  };

  monthlyEl.querySelectorAll('.cal-day-cell[data-date-key]').forEach((btn) => {
    btn.addEventListener('click', () => {
      selectedDateKey = btn.dataset.dateKey;
      syncImporterDates(selectedDateKey);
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
    const summaryHtml = probs.length
      ? `<strong>${escapeHtml(formattedDate)}</strong> — ${probs.length} problem(s): ${probs
          .map(
            (p) =>
              `<button type="button" class="chip chip-btn cal-problem-chip" data-slug="${escapeHtml(
                p.slug
              )}" title="Inspect code &amp; versions">${escapeHtml(p.number ? `#${p.number} ` : '')}${escapeHtml(
                p.title
              )} (${escapeHtml(p.difficulty)})</button>`
          )
          .join(' ')}`
      : `<strong>${escapeHtml(formattedDate)}</strong> — No synced submissions on this date.`;
    detailEl.innerHTML = `
      <div>${summaryHtml}</div>
      <button type="button" class="btn btn-secondary btn-xs" id="cal-import-date-btn" data-date="${escapeHtml(
        selectedDateKey
      )}">Sync Missed on ${escapeHtml(selectedDateKey)}</button>
    `;
    detailEl.querySelectorAll('.cal-problem-chip').forEach((chipBtn) => {
      chipBtn.addEventListener('click', () => {
        switchTab('history');
        openDiffViewer(chipBtn.dataset.slug);
      });
    });
    document.getElementById('cal-import-date-btn')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      const dateStr = btn.dataset.date;
      btn.disabled = true;
      btn.textContent = 'Scanning...';
      try {
        const res = await browserAPI.runtime.sendMessage({
          type: 'IMPORT_MISSED_SUBMISSIONS',
          startDate: dateStr,
          endDate: dateStr,
          origin: document.getElementById('import-origin-select')?.value || 'https://leetcode.com',
        });
        if (!res?.ok) {
          showToast(res?.message || res?.error || 'Could not scan LeetCode submissions', true);
          return;
        }
        showToast(
          res.syncedCount > 0
            ? `Imported ${res.syncedCount} missed submission(s) from ${dateStr}!`
            : `Scanned ${dateStr}: ${res.foundCount} accepted found, all already synced.`
        );
        await loadState();
      } finally {
        btn.disabled = false;
        btn.textContent = `Sync Missed on ${dateStr}`;
      }
    });
  } else {
    detailEl.textContent = `Month total: ${monthly.totalInMonth} problem(s) in ${monthly.monthName} ${monthly.year}`;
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
      syncImporterDates(selectedDateKey);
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
  const importanceRank = { Critical: 3, High: 2, Medium: 1 };
  let filtered = topics.filter((t) => {
    if (activeTopicTierFilter && t.masteryLevel !== activeTopicTierFilter) return false;
    if (filter && !t.label.toLowerCase().includes(filter)) return false;
    return true;
  });

  if (activeTopicSort === 'mastery-desc') {
    filtered = [...filtered].sort((a, b) => b.weightedScore - a.weightedScore || b.total - a.total);
  } else if (activeTopicSort === 'solved-desc') {
    filtered = [...filtered].sort((a, b) => b.total - a.total || b.weightedScore - a.weightedScore);
  } else if (activeTopicSort === 'critical-first') {
    filtered = [...filtered].sort(
      (a, b) =>
        (importanceRank[b.importance] || 0) - (importanceRank[a.importance] || 0) ||
        b.weightedScore - a.weightedScore
    );
  } else if (activeTopicSort === 'needs-focus') {
    filtered = [...filtered].sort(
      (a, b) =>
        a.weightedScore - b.weightedScore ||
        (importanceRank[b.importance] || 0) - (importanceRank[a.importance] || 0)
    );
  }

  const metaEl = document.getElementById('topics-filtered-meta');
  if (metaEl) {
    metaEl.textContent = `Showing ${filtered.length} of ${topics.length} DSA categories · Click any card to inspect solved problems`;
  }

  document.getElementById('topics-grid').innerHTML =
    filtered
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
      .join('') || '<div class="panel-meta">No topics match your current filter.</div>';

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

  const langSelect = document.getElementById('history-lang-filter');
  if (langSelect) {
    const prevLang = langSelect.value;
    const allLangs = Array.from(
      new Set(problems.flatMap((p) => p.languages || []).filter(Boolean))
    ).sort();
    langSelect.innerHTML =
      '<option value="">All Languages</option>' +
      allLangs.map((l) => `<option value="${escapeHtml(l)}">${escapeHtml(l)}</option>`).join('');
    if (allLangs.includes(prevLang)) langSelect.value = prevLang;
  }

  const q = (document.getElementById('history-search').value || '').toLowerCase();
  const diffFilter = document.getElementById('history-diff-filter').value;
  const topicFilter = topicSelect.value;
  const langFilter = langSelect ? langSelect.value : '';
  const hasFilters = Boolean(q || diffFilter || topicFilter || langFilter);

  const filtered = problems
    .filter((p) => {
      if (diffFilter && p.difficulty !== diffFilter) return false;
      if (topicFilter && p.primaryTopicId !== topicFilter) return false;
      if (langFilter && !(p.languages || []).includes(langFilter)) return false;
      if (q) {
        const hay = `${p.number || ''} ${p.title || ''} ${p.slug || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    })
    .sort((a, b) => new Date(b.latestAt || 0) - new Date(a.latestAt || 0));

  const revisions = cachedState.revisions || {};
  const auth = cachedState.auth || {};
  const dateGroups = groupProblemsByDate(filtered);

  const toggleAllBtn = document.getElementById('history-toggle-all-dates-btn');
  if (toggleAllBtn) {
    const allCollapsed =
      dateGroups.length > 0 && dateGroups.every((g) => collapsedDateKeys.has(g.dateKey));
    toggleAllBtn.textContent = allCollapsed ? 'Expand All' : 'Collapse All';
  }

  const countMetaEl = document.getElementById('history-count-meta');
  if (countMetaEl) {
    countMetaEl.textContent = hasFilters
      ? `Showing ${filtered.length} of ${problems.length} problem(s) across ${dateGroups.length} day(s)`
      : `${problems.length} unique solved problem(s) across ${dateGroups.length} day(s)`;
  }
  const clearBtn = document.getElementById('history-clear-filters-btn');
  if (clearBtn) {
    clearBtn.classList.toggle('hidden', !hasFilters);
  }

  const renderProblemRow = (p) => {
    const isFlagged = Boolean(revisions[p.slug]?.flagged);
    const ghUrl = buildGitHubFileUrl(auth, p.latestFilePath);
    const repoPathHtml = p.latestFilePath
      ? ghUrl
        ? `<a href="${escapeHtml(ghUrl)}" target="_blank" rel="noreferrer" class="repo-path-link" title="${escapeHtml(
            p.latestFilePath
          )}"><code>${escapeHtml(p.latestFilePath)}</code></a>`
        : `<code title="${escapeHtml(p.latestFilePath)}">${escapeHtml(p.latestFilePath)}</code>`
      : '<code>-</code>';
    return `
        <tr>
          <td><a href="${escapeHtml(p.url)}" target="_blank" rel="noreferrer" style="color:var(--text);text-decoration:none;font-weight:600">${escapeHtml(
      p.number ? `#${p.number} ` : ''
    )}${escapeHtml(p.title)}</a></td>
          <td><span class="badge ${p.difficulty}">${p.difficulty}</span></td>
          <td>${escapeHtml(p.primaryTopicLabel)}</td>
          <td>${escapeHtml(p.languages.join(', '))}</td>
          <td>${repoPathHtml}</td>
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
  };

  document.getElementById('history-tbody').innerHTML =
    dateGroups
      .map((group) => {
        const easyCount = group.items.filter((i) => i.difficulty === 'Easy').length;
        const medCount = group.items.filter((i) => i.difficulty === 'Medium').length;
        const hardCount = group.items.filter((i) => i.difficulty === 'Hard').length;
        const isCollapsed = collapsedDateKeys.has(group.dateKey);
        const labelClass =
          group.label === 'Today'
            ? 'is-today'
            : group.label === 'Yesterday'
              ? 'is-yesterday'
              : '';
        return `
        <tr class="history-date-row">
          <td colspan="7">
            <button type="button" class="history-date-toggle" data-date-key="${escapeHtml(
              group.dateKey
            )}" aria-expanded="${isCollapsed ? 'false' : 'true'}">
              <div class="history-date-banner">
                <div class="history-date-title">
                  <svg class="lucide-icon history-date-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <path d="m6 9 6 6 6-6"/>
                  </svg>
                  <span class="history-date-label ${labelClass}">${escapeHtml(group.label)}</span>
                  ${
                    group.dateSubtitle
                      ? `<span class="history-date-sub">· ${escapeHtml(group.dateSubtitle)}</span>`
                      : ''
                  }
                </div>
                <div class="history-date-meta">
                  ${easyCount ? `<span class="badge Easy">${easyCount} Easy</span>` : ''}
                  ${medCount ? `<span class="badge Medium">${medCount} Medium</span>` : ''}
                  ${hardCount ? `<span class="badge Hard">${hardCount} Hard</span>` : ''}
                  <span class="badge">${group.items.length} solved</span>
                </div>
              </div>
            </button>
          </td>
        </tr>
        ${isCollapsed ? '' : group.items.map(renderProblemRow).join('')}`;
      })
      .join('') || '<tr><td colspan="7" class="panel-meta">No matching synced problems found.</td></tr>';

  document.querySelectorAll('.history-date-toggle').forEach((btn) => {
    btn.addEventListener('click', () => {
      const key = btn.dataset.dateKey;
      if (collapsedDateKeys.has(key)) collapsedDateKeys.delete(key);
      else collapsedDateKeys.add(key);
      renderHistorySection(computeOverviewStats(cachedState.submissions).problems);
    });
  });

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
  const modeToggleBtn = document.getElementById('diff-mode-toggle');
  const copyBtn = document.getElementById('copy-diff-code-btn');
  const ghLink = document.getElementById('diff-github-link');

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
  if (modeToggleBtn) {
    modeToggleBtn.classList.toggle('hidden', !hasMultiple);
    modeToggleBtn.textContent = diffSplitMode ? 'Unified View' : 'Split View';
  }

  const renderDiff = async () => {
    const oldVer = problem.versions[Number(oldSel.value)];
    const newVer = problem.versions[Number(newSel.value)];
    const ghUrl = buildGitHubFileUrl(cachedState.auth, newVer?.filePath);
    if (ghLink) {
      if (ghUrl) {
        ghLink.href = ghUrl;
        ghLink.classList.remove('hidden');
      } else {
        ghLink.classList.add('hidden');
      }
    }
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
    if (diffSplitMode) {
      const leftLines = [];
      const rightLines = [];
      for (const l of diff.lines) {
        if (l.type === 'remove') {
          leftLines.push(`<div class="diff-split-line diff-line-remove"><span class="diff-ln">${l.oldLine ?? ''}</span><span>${escapeHtml(l.text)}</span></div>`);
        } else if (l.type === 'add') {
          rightLines.push(`<div class="diff-split-line diff-line-add"><span class="diff-ln">${l.newLine ?? ''}</span><span>${escapeHtml(l.text)}</span></div>`);
        } else {
          leftLines.push(`<div class="diff-split-line diff-line-equal"><span class="diff-ln">${l.oldLine ?? ''}</span><span>${escapeHtml(l.text)}</span></div>`);
          rightLines.push(`<div class="diff-split-line diff-line-equal"><span class="diff-ln">${l.newLine ?? ''}</span><span>${escapeHtml(l.text)}</span></div>`);
        }
      }
      outputEl.innerHTML = `
        <div class="diff-split-grid">
          <div class="diff-split-col">
            <div class="diff-split-header">Base (v${escapeHtml(String(oldVer?.version || 1))})</div>
            ${leftLines.join('') || '<div class="diff-split-line diff-line-equal"><span class="diff-ln"></span><span>(empty)</span></div>'}
          </div>
          <div class="diff-split-col">
            <div class="diff-split-header">Target (v${escapeHtml(String(newVer?.version || 1))})</div>
            ${rightLines.join('') || '<div class="diff-split-line diff-line-equal"><span class="diff-ln"></span><span>(empty)</span></div>'}
          </div>
        </div>`;
      return;
    }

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
  if (modeToggleBtn) {
    modeToggleBtn.onclick = () => {
      diffSplitMode = !diffSplitMode;
      modeToggleBtn.textContent = diffSplitMode ? 'Unified View' : 'Split View';
      renderDiff();
    };
  }
  oldSel.onchange = renderDiff;
  newSel.onchange = renderDiff;
  renderDiff();
  panel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function renderRevisionsSection(revList) {
  const container = document.getElementById('revisions-list');
  const summaryEl = document.getElementById('revisions-summary-meta');
  const dueItems = revList.filter((r) => r.isDue);
  const reviewedItems = revList.filter((r) => !r.isDue);
  const dueCount = dueItems.length;
  const reviewedCount = reviewedItems.length;

  const duePill = document.getElementById('rev-pill-due');
  const reviewedPill = document.getElementById('rev-pill-reviewed');
  if (duePill) duePill.textContent = `Due (${dueCount})`;
  if (reviewedPill) reviewedPill.textContent = `Reviewed (${reviewedCount})`;

  if (summaryEl) {
    summaryEl.textContent = revList.length
      ? `${dueCount} due · ${reviewedCount} reviewed (${revList.length} total)`
      : 'Flag problems from History to schedule spaced review';
  }

  if (!revList.length) {
    container.innerHTML = '<div class="panel-meta">No problems flagged for revision yet. Flag any problem from History!</div>';
    return;
  }

  const q = (document.getElementById('revision-search')?.value || '').toLowerCase();
  const baseList = activeRevisionFilter === 'reviewed' ? reviewedItems : dueItems;
  const filtered = baseList.filter((item) => {
    if (q) {
      const hay = `${item.number || ''} ${item.title || ''} ${item.primaryTopicLabel || ''} ${item.notes || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  if (!filtered.length) {
    if (!q && activeRevisionFilter === 'due' && dueCount === 0) {
      container.innerHTML = `<div class="panel-meta">All caught up! <strong>0 due</strong> right now — ${reviewedCount} scheduled in <strong>Reviewed (${reviewedCount})</strong>.</div>`;
    } else if (!q && activeRevisionFilter === 'reviewed' && reviewedCount === 0) {
      container.innerHTML = `<div class="panel-meta">No reviewed problems scheduled yet — mark items reviewed in <strong>Due (${dueCount})</strong>.</div>`;
    } else {
      container.innerHTML = '<div class="panel-meta">No revisions match your search.</div>';
    }
    return;
  }

  container.innerHTML = filtered
    .map((item) => {
      const nextDays = Math.min(30, (item.reviewCount || 0) * 3 + 3);
      return `
    <div class="revision-card">
      <div class="panel-head" style="margin-bottom:0">
        <div>
          <strong>${escapeHtml(item.number ? `#${item.number} ` : '')}${escapeHtml(item.title)}</strong>
          <span class="badge ${item.difficulty}">${item.difficulty}</span>
          <span class="badge">${escapeHtml(item.primaryTopicLabel)}</span>
          <span class="badge ${item.isDue ? 'warning' : 'success'}">${
        item.isDue
          ? 'Due for review'
          : `Reviewed · Next: ${new Date(item.nextReviewAt).toLocaleDateString()}`
      }</span>
          <span class="badge">Reviews: ${item.reviewCount || 0}</span>
        </div>
        <div class="action-btn-group">
          <a class="btn btn-secondary btn-xs" href="${escapeHtml(item.url)}" target="_blank" rel="noreferrer">Open on LeetCode</a>
          <button class="btn btn-secondary btn-xs rev-view-code-btn" data-slug="${escapeHtml(item.slug)}" type="button">View Code</button>
          ${
            item.isDue
              ? `<button class="btn btn-primary btn-xs mark-reviewed-btn" data-slug="${escapeHtml(
                  item.slug
                )}" type="button">Mark Reviewed (+${nextDays}d)</button>`
              : `<button class="btn btn-secondary btn-xs mark-due-btn" data-slug="${escapeHtml(
                  item.slug
                )}" type="button">Mark Due</button>`
          }
          <button class="btn btn-danger btn-xs unflag-rev-btn" data-slug="${escapeHtml(item.slug)}" type="button">Remove</button>
        </div>
      </div>
      <textarea class="revision-notes" data-slug="${escapeHtml(item.slug)}" placeholder="Write key intuition, edge cases, or complexity notes...">${escapeHtml(
        item.notes
      )}</textarea>
    </div>`;
    })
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
      showToast(`Moved to Reviewed — next review in ${nextDays} days`);
      await loadState();
    });
  });

  container.querySelectorAll('.mark-due-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const slug = btn.dataset.slug;
      await storage.updateRevision(slug, {
        nextReviewAt: new Date(Date.now() - 1000).toISOString(),
      });
      showToast('Moved back to Due');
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
  const tokenInput = document.getElementById('gh-token-input');
  const repoSel = document.getElementById('gh-repo-select');

  if (tokenInput) {
    tokenInput.placeholder = auth?.token
      ? 'Saved token on file — paste new token to replace'
      : 'github_pat_...';
  }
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
      .map((item) => {
        const exhausted = Boolean(item.maxRetriesReached || item.attempts >= 5);
        const retryMeta = exhausted
          ? '<span class="badge warning">Max auto-retries reached — click Retry All Now</span>'
          : item.nextRetryAt
            ? `<span class="panel-meta">Next auto-retry: ${escapeHtml(new Date(item.nextRetryAt).toLocaleString())}</span>`
            : '';
        return `
      <div class="retry-item-card">
        <div class="retry-item-meta">
          <strong>${escapeHtml(item.submission?.title || item.key)}</strong>
          <div class="panel-meta">${escapeHtml(item.lastError)} (Attempts: ${item.attempts})</div>
          ${retryMeta}
        </div>
        <button class="btn btn-danger btn-xs discard-retry-btn" data-key="${escapeHtml(item.key)}">Discard</button>
      </div>`;
      })
      .join('');
    qEl.querySelectorAll('.discard-retry-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        await browserAPI.runtime.sendMessage({ type: 'REMOVE_RETRY_ITEM', key: btn.dataset.key });
        await loadState();
      });
    });
  }

  const logQuery = (document.getElementById('logs-search')?.value || '').toLowerCase();
  const filteredLogs = syncLogs.filter((l) => {
    if (activeLogLevelFilter && (l.level || '') !== activeLogLevelFilter) return false;
    if (logQuery) {
      const hay = `${l.action || ''} ${l.title || ''} ${l.slug || ''} ${l.message || ''}`.toLowerCase();
      if (!hay.includes(logQuery)) return false;
    }
    return true;
  });

  document.getElementById('logs-tbody').innerHTML =
    filteredLogs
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
      .join('') || '<tr><td colspan="5" class="panel-meta">No matching synchronization logs.</td></tr>';
}

function renderSettingsSection(settings) {
  document.getElementById('set-autosync').checked = settings.autoSync !== false;
  document.getElementById('set-overlay').checked = settings.showLeetCodeOverlay !== false;
  document.getElementById('set-problem-notes').checked = settings.includeProblemNotes !== false;
  document.getElementById('set-header-comment').checked = Boolean(settings.includeHeaderComment);
  document.getElementById('set-update-readme').checked = settings.updateRepoReadme !== false;
  document.getElementById('set-folder-style').value = settings.folderStyle || 'title';
  document.getElementById('set-versioning').value = settings.versioningPolicy || 'overwrite';
  document.getElementById('set-daily-target').value = String(settings.dailyTarget ?? 1);
  document.getElementById('set-weekly-target').value = String(settings.weeklyTarget ?? 7);
  document.getElementById('set-weekly-mh-target').value = String(settings.weeklyMediumHardTarget ?? 3);
  document.getElementById('set-commit-template').value =
    settings.commitMessageTemplate || '[{difficulty}] {number}. {title} ({topic}) - {language}';
  const originSel = document.getElementById('import-origin-select');
  if (originSel && settings.leetcodeOrigin) {
    originSel.value = settings.leetcodeOrigin;
  }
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
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      openCommandPalette();
      return;
    }
    if (e.key === 'Escape') {
      closeProfileMenu();
      closeCommandPalette();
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
    cachedState.settings = { ...cachedState.settings, theme: next };
    renderPaletteControls(cachedState.settings);
  });
  document.getElementById('mode-dark-btn')?.addEventListener('click', async () => {
    await storage.updateSettings({ theme: 'dark' });
    cachedState.settings = { ...cachedState.settings, theme: 'dark' };
    renderPaletteControls(cachedState.settings);
  });
  document.getElementById('mode-light-btn')?.addEventListener('click', async () => {
    await storage.updateSettings({ theme: 'light' });
    cachedState.settings = { ...cachedState.settings, theme: 'light' };
    renderPaletteControls(cachedState.settings);
  });

  document.getElementById('topic-search').addEventListener('input', () => {
    renderTopicsGrid(computeTopicMastery(cachedState.submissions).topics);
  });

  document.getElementById('topic-sort-select')?.addEventListener('change', (e) => {
    activeTopicSort = e.target.value;
    renderTopicsGrid(computeTopicMastery(cachedState.submissions).topics);
  });

  document.querySelectorAll('#topic-tier-filters .filter-pill').forEach((pill) => {
    pill.addEventListener('click', () => {
      activeTopicTierFilter = pill.dataset.tier || '';
      document.querySelectorAll('#topic-tier-filters .filter-pill').forEach((p) => {
        p.classList.toggle('active', p === pill);
      });
      renderTopicsGrid(computeTopicMastery(cachedState.submissions).topics);
    });
  });

  ['history-search', 'history-diff-filter', 'history-topic-filter', 'history-lang-filter'].forEach((id) => {
    document.getElementById(id)?.addEventListener('input', () => {
      renderHistorySection(computeOverviewStats(cachedState.submissions).problems);
    });
  });

  document.getElementById('history-toggle-all-dates-btn')?.addEventListener('click', () => {
    const problems = computeOverviewStats(cachedState.submissions).problems;
    const groups = groupProblemsByDate(problems);
    const allCollapsed = groups.length > 0 && groups.every((g) => collapsedDateKeys.has(g.dateKey));
    collapsedDateKeys.clear();
    if (!allCollapsed) {
      for (const g of groups) collapsedDateKeys.add(g.dateKey);
    }
    renderHistorySection(problems);
  });

  document.getElementById('history-clear-filters-btn')?.addEventListener('click', () => {
    document.getElementById('history-search').value = '';
    document.getElementById('history-diff-filter').value = '';
    document.getElementById('history-topic-filter').value = '';
    const langSel = document.getElementById('history-lang-filter');
    if (langSel) langSel.value = '';
    renderHistorySection(computeOverviewStats(cachedState.submissions).problems);
  });

  document.querySelectorAll('.import-preset-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const daysBack = Number(btn.dataset.days || 0);
      const end = new Date();
      const start = new Date();
      start.setDate(end.getDate() - daysBack);
      const fmt = (d) =>
        `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
          d.getDate()
        ).padStart(2, '0')}`;
      const startEl = document.getElementById('import-start-date');
      const endEl = document.getElementById('import-end-date');
      if (startEl) startEl.value = fmt(start);
      if (endEl) endEl.value = fmt(end);
    });
  });

  document.getElementById('revision-search')?.addEventListener('input', () => {
    renderRevisionsSection(buildRevisionList(cachedState.submissions, cachedState.revisions));
  });

  document.querySelectorAll('#revision-filter-pills .filter-pill').forEach((pill) => {
    pill.addEventListener('click', () => {
      activeRevisionFilter = pill.dataset.revFilter === 'reviewed' ? 'reviewed' : 'due';
      document.querySelectorAll('#revision-filter-pills .filter-pill').forEach((p) => {
        p.classList.toggle('active', p === pill);
      });
      renderRevisionsSection(buildRevisionList(cachedState.submissions, cachedState.revisions));
    });
  });

  document.getElementById('logs-search')?.addEventListener('input', () => {
    renderErrorsAndLogs(cachedState.retryQueue, cachedState.syncLogs);
  });

  document.querySelectorAll('#logs-level-filters .filter-pill').forEach((pill) => {
    pill.addEventListener('click', () => {
      activeLogLevelFilter = pill.dataset.level || '';
      document.querySelectorAll('#logs-level-filters .filter-pill').forEach((p) => {
        p.classList.toggle('active', p === pill);
      });
      renderErrorsAndLogs(cachedState.retryQueue, cachedState.syncLogs);
    });
  });

  setupCommandPalette();

  document.getElementById('close-diff-btn').addEventListener('click', () => {
    document.getElementById('diff-viewer-panel').classList.add('hidden');
  });

  // GitHub verification
  document.getElementById('verify-token-btn').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    const token = document.getElementById('gh-token-input').value.trim();
    if (!token) {
      showToast('Enter a GitHub Personal Access Token first.', true);
      return;
    }
    btn.disabled = true;
    btn.textContent = 'Verifying...';
    try {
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
      const repos = res.repos || [];
      repoSel.innerHTML = repos
        .map(
          (r) =>
            `<option value="${escapeHtml(r.fullName)}" data-branch="${escapeHtml(r.defaultBranch)}">${escapeHtml(
              r.fullName
            )} (${r.private ? 'private' : 'public'})</option>`
        )
        .join('');
      showToast(
        repos.length > 0
          ? `Verified @${res.user.username} (${repos.length} repo(s) loaded)`
          : `Verified @${res.user.username} — no repos listed, enter owner/repo manually or create one`
      );
      await loadState();
    } finally {
      btn.disabled = false;
      btn.textContent = 'Verify & Load Repos';
    }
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

  // Mobile / Missed Submission Date Importer
  const startDateInput = document.getElementById('import-start-date');
  const endDateInput = document.getElementById('import-end-date');
  if (startDateInput && !startDateInput.value) startDateInput.value = selectedDateKey;
  if (endDateInput && !endDateInput.value) endDateInput.value = selectedDateKey;

  document.getElementById('import-origin-select')?.addEventListener('change', async (e) => {
    await storage.updateSettings({ leetcodeOrigin: e.target.value });
  });

  document.getElementById('scan-missed-btn')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    const startDate = startDateInput.value;
    const endDate = endDateInput.value || startDate;
    const origin = document.getElementById('import-origin-select').value;
    if (!startDate) {
      showToast('Select a start date first.', true);
      return;
    }
    btn.disabled = true;
    btn.textContent = 'Scanning LeetCode...';
    const previewEl = document.getElementById('missed-preview-list');
    try {
      const res = await browserAPI.runtime.sendMessage({
        type: 'SCAN_MISSED_SUBMISSIONS',
        startDate,
        endDate,
        origin,
      });
      if (!res?.ok) {
        showToast(res?.message || res?.error || 'Scan failed', true);
        previewEl.innerHTML = `<div class="panel-meta">${escapeHtml(
          res?.message || res?.error || 'Sign in to LeetCode in this browser and try again.'
        )}</div>`;
        return;
      }
      if (!res.items.length) {
        previewEl.innerHTML = `<div class="panel-meta">No Accepted submissions found on LeetCode between ${escapeHtml(
          startDate
        )} and ${escapeHtml(endDate)} (scanned ${res.pagesScanned} page(s)).</div>`;
        return;
      }
      previewEl.innerHTML = res.items
        .map(
          (item) => `
        <div class="perf-item">
          <span><strong>${escapeHtml(item.title)}</strong> (${escapeHtml(
            item.languagePretty || item.language
          )}) · ${escapeHtml(new Date(item.submittedAt).toLocaleString())}</span>
          <span class="badge ${item.shouldUpload ? 'warning' : 'success'}">${
            item.shouldUpload ? 'Missed — Ready to Import' : 'Already Synced'
          }</span>
        </div>`
        )
        .join('');
      showToast(`Found ${res.totalFound} accepted (${res.pendingCount} missed)`);
    } finally {
      btn.disabled = false;
      btn.textContent = 'Scan Date(s)';
    }
  });

  document.getElementById('import-missed-btn')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    const startDate = startDateInput.value;
    const endDate = endDateInput.value || startDate;
    const origin = document.getElementById('import-origin-select').value;
    if (!startDate) {
      showToast('Select a start date first.', true);
      return;
    }
    btn.disabled = true;
    btn.textContent = 'Importing to GitHub...';
    try {
      const res = await browserAPI.runtime.sendMessage({
        type: 'IMPORT_MISSED_SUBMISSIONS',
        startDate,
        endDate,
        origin,
      });
      if (!res?.ok) {
        showToast(res?.message || res?.error || 'Import failed', true);
        return;
      }
      showToast(
        `Imported ${res.syncedCount} missed submission(s), skipped ${res.skippedCount}, failed ${res.failedCount}${
          res.metadataWarningCount > 0 ? ` (${res.metadataWarningCount} used fallback topic)` : ''
        }`,
        res.failedCount > 0 || res.metadataWarningCount > 0
      );
      document.getElementById('missed-preview-list').innerHTML = (res.results || [])
        .map(
          (r) => `
        <div class="perf-item">
          <span><strong>${escapeHtml(r.title)}</strong> · ${escapeHtml(
            new Date(r.submittedAt).toLocaleString()
          )}</span>
          <span class="badge ${r.status === 'synced' ? 'success' : r.status === 'error' ? 'error' : ''}">${escapeHtml(
            r.filePath || r.message || r.status
          )}</span>
        </div>`
        )
        .join('');
      await loadState();
    } finally {
      btn.disabled = false;
      btn.textContent = 'Import Missed to GitHub';
    }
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
    const manualInput = document.getElementById('gh-manual-repo-input');
    const manualValue = manualInput?.value.trim() || '';
    const fullName = manualValue || document.getElementById('gh-repo-select').value;
    const branch = document.getElementById('gh-branch-input').value.trim() || 'main';
    if (!fullName || !/^[^/\s]+\/[^/\s]+$/.test(fullName)) {
      showToast('Select a repository or enter a valid owner/repo name.', true);
      return;
    }
    const [repoOwner, repoName] = fullName.split('/');
    await storage.setGitHubAuth({ repoOwner, repoName, branch, connected: true });
    if (manualInput) manualInput.value = '';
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
      dailyTarget: Math.max(1, Math.min(50, Number(document.getElementById('set-daily-target').value) || 1)),
      weeklyTarget: Math.max(1, Math.min(200, Number(document.getElementById('set-weekly-target').value) || 7)),
      weeklyMediumHardTarget: Math.max(
        0,
        Math.min(100, Number(document.getElementById('set-weekly-mh-target').value || 0))
      ),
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

function closeCommandPalette() {
  document.getElementById('cmd-palette-modal')?.classList.add('hidden');
}

function openCommandPalette() {
  const modal = document.getElementById('cmd-palette-modal');
  const input = document.getElementById('cmd-palette-input');
  if (!modal || !input) return;
  modal.classList.remove('hidden');
  input.value = '';
  renderCommandPaletteResults('');
  setTimeout(() => input.focus(), 10);
}

let cmdPaletteIndex = 0;
let cmdPaletteItems = [];

function renderCommandPaletteResults(query = '') {
  const resultsEl = document.getElementById('cmd-palette-results');
  if (!resultsEl) return;
  const q = query.trim().toLowerCase();

  const tabEntries = [
    { group: 'Navigation', label: 'Overview Telemetry', sub: 'KPIs, Weekly Velocity & Calendar', run: () => switchTab('overview') },
    { group: 'Navigation', label: 'Topics & Mastery', sub: '29 DSA categories & Specialized Tracks', run: () => switchTab('topics') },
    { group: 'Navigation', label: 'History & Version Diffs', sub: 'Browse solutions & mobile import', run: () => switchTab('history') },
    { group: 'Navigation', label: 'Revision Notebook', sub: 'Spaced repetition review cards', run: () => switchTab('revisions') },
    { group: 'Navigation', label: 'GitHub Synchronization', sub: 'Repository, backup & restore', run: () => switchTab('github') },
    { group: 'Navigation', label: 'Errors & Logs', sub: 'Retry queue & immutable sync ledger', run: () => switchTab('errors') },
    { group: 'Navigation', label: 'Settings', sub: 'Folder style, versioning & commit format', run: () => switchTab('settings') },
    {
      group: 'Actions',
      label: 'Toggle Light / Dark Theme',
      sub: 'Switch dashboard appearance',
      run: () => document.getElementById('theme-toggle-btn')?.click(),
    },
    ...THEME_PALETTES.map((p) => ({
      group: 'Color Palettes',
      label: `Palette: ${p.name}`,
      sub: p.tagline,
      run: async () => {
        await storage.updateSettings({ themePalette: p.id });
        cachedState.settings = { ...cachedState.settings, themePalette: p.id };
        renderPaletteControls(cachedState.settings);
        showToast(`Palette applied: ${p.name}`);
      },
    })),
    {
      group: 'Actions',
      label: 'Sync from GitHub',
      sub: 'Restore solved history & revision notes',
      run: () => document.getElementById('restore-gh-topbar-btn')?.click(),
    },
  ];

  const topicEntries = ALL_TOPICS.map((t) => ({
    group: t.group === 'Specialized Track' ? 'Specialized Tracks' : 'DSA Categories',
    label: t.label,
    sub: `Filter History → ${t.folderName}`,
    run: () => {
      document.getElementById('history-topic-filter').value = t.id;
      switchTab('history');
      renderHistorySection(computeOverviewStats(cachedState?.submissions || []).problems);
    },
  }));

  const problemEntries = (cachedState?.submissions ? computeOverviewStats(cachedState.submissions).problems : [])
    .slice(0, 120)
    .map((p) => ({
      group: 'Solved Problems',
      label: `${p.number ? `#${p.number} ` : ''}${p.title}`,
      sub: `${p.difficulty} · ${p.primaryTopicLabel} · ${p.languages.join(', ')}`,
      run: () => {
        switchTab('history');
        openDiffViewer(p.slug);
      },
    }));

  const all = [...problemEntries, ...topicEntries, ...tabEntries];
  const matched = (q
    ? all.filter((item) => `${item.label} ${item.sub} ${item.group}`.toLowerCase().includes(q))
    : [...tabEntries, ...topicEntries.slice(0, 5), ...problemEntries.slice(0, 6)]
  ).slice(0, 24);

  cmdPaletteItems = matched;
  cmdPaletteIndex = 0;

  if (!matched.length) {
    resultsEl.innerHTML = '<div class="panel-meta" style="padding:12px">No matching tabs, topics, or solved problems.</div>';
    return;
  }

  let currentGroup = '';
  const html = [];
  matched.forEach((item, idx) => {
    if (item.group !== currentGroup) {
      currentGroup = item.group;
      html.push(`<div class="cmd-group-title">${escapeHtml(currentGroup)}</div>`);
    }
    html.push(`
      <button type="button" class="cmd-item ${idx === 0 ? 'selected' : ''}" data-cmd-idx="${idx}">
        <span>${escapeHtml(item.label)}</span>
        <span class="cmd-item-sub">${escapeHtml(item.sub)}</span>
      </button>`);
  });

  resultsEl.innerHTML = html.join('');
  resultsEl.querySelectorAll('.cmd-item').forEach((btn) => {
    btn.addEventListener('click', () => {
      const item = cmdPaletteItems[Number(btn.dataset.cmdIdx)];
      closeCommandPalette();
      item?.run();
    });
  });
}

function setupCommandPalette() {
  document.getElementById('open-cmd-palette-btn')?.addEventListener('click', openCommandPalette);
  const modal = document.getElementById('cmd-palette-modal');
  const input = document.getElementById('cmd-palette-input');
  modal?.addEventListener('click', (e) => {
    if (e.target.id === 'cmd-palette-modal') closeCommandPalette();
  });
  input?.addEventListener('input', () => renderCommandPaletteResults(input.value));
  input?.addEventListener('keydown', (e) => {
    if (!cmdPaletteItems.length) return;
    const resultsEl = document.getElementById('cmd-palette-results');
    const items = resultsEl ? Array.from(resultsEl.querySelectorAll('.cmd-item')) : [];
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      cmdPaletteIndex = (cmdPaletteIndex + 1) % cmdPaletteItems.length;
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      cmdPaletteIndex = (cmdPaletteIndex - 1 + cmdPaletteItems.length) % cmdPaletteItems.length;
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const target = cmdPaletteItems[cmdPaletteIndex];
      closeCommandPalette();
      target?.run();
      return;
    } else {
      return;
    }
    items.forEach((el, idx) => el.classList.toggle('selected', idx === cmdPaletteIndex));
    items[cmdPaletteIndex]?.scrollIntoView({ block: 'nearest' });
  });
}

const initialHashTab = window.location.hash.replace(/^#/, '');
if (VALID_TABS.has(initialHashTab)) {
  switchTab(initialHashTab, { updateHash: false });
}

window.addEventListener('hashchange', () => {
  const hashTab = window.location.hash.replace(/^#/, '');
  if (VALID_TABS.has(hashTab)) {
    switchTab(hashTab, { updateHash: false });
  }
});

bindEvents();
loadState();

// Keep day/week countdown timers fresh while Dashboard remains open
setInterval(() => {
  if (!cachedState || document.hidden) return;
  const activeTag = document.activeElement?.tagName;
  if (activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT') return;
  const { overview, calendar, velocity, revList, engagement } = buildDashboardMetrics(cachedState);
  document.getElementById('kpi-longest-streak').textContent = engagement.streakAtRisk
    ? `Longest: ${calendar.longestStreak}d · ${engagement.dayTimeLeftLabel}`
    : `Longest: ${calendar.longestStreak}d · Next: ${engagement.nextStreakMilestone}d`;
  renderOverviewActionStrip(overview, revList, cachedState.retryQueue, calendar, engagement);
  renderWeeklyVelocityChart(velocity, engagement);
  renderTargetsAndMilestones(engagement);
}, 60000);
