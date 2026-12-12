/**
 * LeetCode Content Script (runs in isolated world on leetcode.com / leetcode.cn).
 * - Injects page-bridge.js into MAIN world to observe exact submitted code & check responses
 * - Detects opened problem metadata (via GraphQL + DOM fallback)
 * - Displays a non-intrusive status pill with manual topic override capability
 */
(() => {
  const api = globalThis.browser ?? globalThis.chrome;
  const BRIDGE_SOURCE = 'LC_AUTOSYNC_BRIDGE';

  let currentSlug = null;
  let currentProblem = null;
  let lastSyncBanner = { state: 'idle', message: 'Ready' };
  let pillDismissed = false;
  let pillVisible = true;
  let topicsCatalog = [];
  let engagementSummary = null;
  let pillTheme = { mode: 'dark', palette: 'emerald' };
  let pendingSyncIds = new Set();
  const activePollers = new Map();

  function isContextInvalidated(err) {
    const msg = String(err?.message || err || '');
    return /Extension context invalidated/i.test(msg);
  }

  async function sendMessageOnce(payload) {
    if (!api?.runtime?.id) {
      return { _connectionError: 'Extension reloaded — refresh this LeetCode tab' };
    }

    if (globalThis.browser?.runtime?.sendMessage) {
      const reply = await globalThis.browser.runtime.sendMessage(payload);
      return reply || null;
    }

    return new Promise((resolve, reject) => {
      let settled = false;
      const result = api.runtime.sendMessage(payload, (reply) => {
        if (settled) return;
        settled = true;
        const lastErr = api.runtime?.lastError;
        if (lastErr) {
          reject(new Error(lastErr.message || String(lastErr)));
        } else {
          resolve(reply || null);
        }
      });

      if (result && typeof result.then === 'function') {
        result.then(
          (val) => {
            if (!settled) {
              settled = true;
              resolve(val || null);
            }
          },
          (err) => {
            if (!settled) {
              settled = true;
              reject(err);
            }
          }
        );
      }
    });
  }

  async function sendRuntimeMessage(payload) {
    const retryDelays = [250, 600, 1200];
    let lastError = null;

    for (let attempt = 0; attempt <= retryDelays.length; attempt++) {
      try {
        return await sendMessageOnce(payload);
      } catch (err) {
        lastError = err;
        if (isContextInvalidated(err)) {
          return { _connectionError: 'Extension reloaded — refresh this LeetCode tab' };
        }
        if (attempt < retryDelays.length) {
          await new Promise((r) => setTimeout(r, retryDelays[attempt]));
        }
      }
    }

    return {
      _connectionError: lastError?.message
        ? `Background worker unreachable (${lastError.message})`
        : 'Extension background worker did not respond — refresh tab',
    };
  }

  function injectPageBridge() {
    if (document.getElementById('lc-autosync-bridge-script')) return;
    const script = document.createElement('script');
    script.id = 'lc-autosync-bridge-script';
    script.src = api.runtime.getURL('src/content/page-bridge.js');
    script.onload = () => script.remove();
    (document.head || document.documentElement).appendChild(script);
  }

  function extractSlugFromHref(href = window.location.href) {
    try {
      const u = new URL(href);
      const match = u.pathname.match(/^\/problems\/([a-z0-9-]+)(?:\/|$)/i);
      if (!match) return null;
      const slug = match[1].toLowerCase();
      if (slug === 'all') return null;
      return slug;
    } catch {
      return null;
    }
  }

  async function fetchProblemGraphQL(titleSlug) {
    const query = `
      query questionData($titleSlug: String!) {
        question(titleSlug: $titleSlug) {
          questionId
          questionFrontendId
          title
          titleSlug
          difficulty
          categoryTitle
          content
          exampleTestcaseList
          hints
          codeSnippets {
            langSlug
          }
          topicTags {
            name
            slug
          }
        }
      }
    `;
    try {
      const response = await fetch(`${window.location.origin}/graphql`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          operationName: 'questionData',
          variables: { titleSlug },
          query,
        }),
      });
      if (!response.ok) return null;
      const json = await response.json();
      const q = json?.data?.question;
      if (!q) return null;
      return {
        questionId: q.questionId,
        number: q.questionFrontendId,
        title: q.title,
        slug: q.titleSlug || titleSlug,
        difficulty: q.difficulty,
        categoryTitle: q.categoryTitle || '',
        contentHtml: q.content || '',
        exampleTestcaseList: Array.isArray(q.exampleTestcaseList) ? q.exampleTestcaseList : [],
        hints: Array.isArray(q.hints) ? q.hints : [],
        codeSnippets: Array.isArray(q.codeSnippets) ? q.codeSnippets : [],
        topicTags: (q.topicTags || []).map((t) => t.name),
        url: `${window.location.origin}/problems/${q.titleSlug || titleSlug}/`,
      };
    } catch {
      return null;
    }
  }

  function scrapeProblemFromDOM(slug) {
    const titleEl =
      document.querySelector('[data-cy="question-title"]') ||
      document.querySelector(`a[href="/problems/${slug}/"]`) ||
      document.querySelector('div.text-title-large a');

    const rawTitle = titleEl?.textContent?.trim() || '';
    const titleMatch = rawTitle.match(/^(\d+)\.\s*(.+)$/);
    const number = titleMatch ? titleMatch[1] : '';
    const title = titleMatch ? titleMatch[2] : rawTitle || slug.replace(/-/g, ' ');

    let difficulty = 'Medium';
    const headerScope =
      titleEl?.closest('div[class*="flex"]')?.parentElement ||
      document.querySelector('[data-track-load="description_content"]')?.parentElement ||
      document;
    const diffSelectors = [
      'div[diff]',
      '[data-difficulty]',
      'div[class*="difficulty"]',
      'div[class*="text-difficulty"]',
      'span[class*="text-difficulty"]',
    ];
    let matchedDiff = false;
    for (const sel of diffSelectors) {
      const el = headerScope.querySelector(sel) || document.querySelector(sel);
      const txt = el?.textContent?.trim();
      if (txt === 'Easy' || txt === 'Medium' || txt === 'Hard') {
        difficulty = txt;
        matchedDiff = true;
        break;
      }
    }
    if (!matchedDiff && headerScope !== document) {
      const scopedCandidates = headerScope.querySelectorAll('span, div');
      for (const el of scopedCandidates) {
        if (el.children.length === 0) {
          const txt = el.textContent.trim();
          if (txt === 'Easy' || txt === 'Medium' || txt === 'Hard') {
            difficulty = txt;
            break;
          }
        }
      }
    }

    const tagLinks = Array.from(document.querySelectorAll('a[href*="/tag/"]'))
      .map((a) => a.textContent.trim())
      .filter(Boolean);

    let categoryTitle = '';
    const lowerTags = new Set(tagLinks.map((t) => t.toLowerCase()));
    if (lowerTags.has('database') || lowerTags.has('sql')) categoryTitle = 'Database';
    else if (lowerTags.has('shell') || lowerTags.has('bash')) categoryTitle = 'Shell';
    else if (lowerTags.has('javascript')) categoryTitle = 'JavaScript';

    return {
      number,
      title,
      slug,
      difficulty,
      categoryTitle,
      topicTags: Array.from(new Set(tagLinks)),
      url: `${window.location.origin}/problems/${slug}/`,
    };
  }

  async function detectCurrentProblem(force = false) {
    const slug = extractSlugFromHref();
    if (!slug) {
      currentSlug = null;
      currentProblem = null;
      removePill();
      return;
    }
    if (!force && slug === currentSlug && currentProblem) return;

    currentSlug = slug;
    lastSyncBanner = { state: 'idle', message: 'Ready' };

    let meta = await fetchProblemGraphQL(slug);
    if (!meta) {
      // Wait briefly for SPA DOM hydration if GraphQL failed
      await new Promise((r) => setTimeout(r, 700));
      meta = scrapeProblemFromDOM(slug);
    }

    const response = await sendRuntimeMessage({
      type: 'PROBLEM_DETECTED',
      problem: meta,
    });

    if (response?.ok) {
      currentProblem = response.problem;
      topicsCatalog = response.topics || topicsCatalog;
      engagementSummary = response.engagement || engagementSummary;
      if (response.theme || response.themePalette) {
        pillTheme = {
          mode: response.theme === 'light' ? 'light' : 'dark',
          palette: response.themePalette || 'emerald',
        };
      }
      pillVisible = response.showOverlay !== false;
      renderPill();
    }
  }

  function stopSubmissionPoller(submissionId) {
    const id = String(submissionId || '');
    const timer = activePollers.get(id);
    if (timer) {
      clearTimeout(timer);
      activePollers.delete(id);
    }
  }

  async function fetchSubmissionCheckRest(submissionId) {
    try {
      const res = await fetch(`${window.location.origin}/submissions/detail/${submissionId}/check/`, {
        credentials: 'same-origin',
      });
      if (!res.ok) return null;
      const data = await res.json();
      const state = String(data?.state || '').toUpperCase();
      const isDone =
        state === 'SUCCESS' ||
        state === 'FINISHED' ||
        (state !== 'PENDING' && state !== 'STARTED' && data?.status_code != null && data?.status_msg);
      if (!isDone) return null;
      const statusCode = Number(data.status_code);
      const statusMsg = String(data.status_msg || '');
      return {
        submissionId: String(submissionId),
        language: data.lang || '',
        languagePretty: data.pretty_lang || '',
        code: data.code || '',
        statusCode,
        statusMsg,
        isAccepted: statusCode === 10 || statusMsg.toLowerCase() === 'accepted',
        runtime: data.status_runtime && data.status_runtime !== 'N/A' ? data.status_runtime : null,
        runtimePercentile: typeof data.runtime_percentile === 'number' ? data.runtime_percentile : null,
        memory: data.status_memory && data.status_memory !== 'N/A' ? data.status_memory : null,
        memoryPercentile: typeof data.memory_percentile === 'number' ? data.memory_percentile : null,
        totalCorrect: data.total_correct ?? null,
        totalTestcases: data.total_testcases ?? null,
      };
    } catch {
      return null;
    }
  }

  function getCsrfToken() {
    const match = document.cookie.match(/(?:^|;\s*)csrftoken=([^;]+)/);
    return match ? decodeURIComponent(match[1]) : '';
  }

  async function fetchSubmissionDetailsGraphQL(submissionId) {
    const query = `
      query submissionDetails($submissionId: Int!) {
        submissionDetails(submissionId: $submissionId) {
          id
          code
          statusCode
          statusDisplay
          runtimeDisplay
          runtimePercentile
          memoryDisplay
          memoryPercentile
          lang {
            name
            verboseName
          }
          question {
            titleSlug
          }
          totalCorrect
          totalTestcases
        }
      }
    `;
    try {
      const csrf = getCsrfToken();
      const res = await fetch(`${window.location.origin}/graphql`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(csrf ? { 'x-csrftoken': csrf } : {}),
        },
        credentials: 'same-origin',
        body: JSON.stringify({
          operationName: 'submissionDetails',
          variables: { submissionId: Number(submissionId) },
          query,
        }),
      });
      if (!res.ok) return null;
      const json = await res.json();
      const d = json?.data?.submissionDetails;
      if (!d || d.statusCode == null) return null;
      const statusCode = Number(d.statusCode);
      const statusMsg = String(d.statusDisplay || '');
      return {
        submissionId: String(submissionId),
        slug: d.question?.titleSlug || null,
        language: d.lang?.name || '',
        languagePretty: d.lang?.verboseName || '',
        code: d.code || '',
        statusCode,
        statusMsg,
        isAccepted: statusCode === 10 || statusMsg.toLowerCase() === 'accepted',
        runtime: d.runtimeDisplay && d.runtimeDisplay !== 'N/A' ? d.runtimeDisplay : null,
        runtimePercentile: typeof d.runtimePercentile === 'number' ? d.runtimePercentile : null,
        memory: d.memoryDisplay && d.memoryDisplay !== 'N/A' ? d.memoryDisplay : null,
        memoryPercentile: typeof d.memoryPercentile === 'number' ? d.memoryPercentile : null,
        totalCorrect: d.totalCorrect ?? null,
        totalTestcases: d.totalTestcases ?? null,
      };
    } catch {
      return null;
    }
  }

  function startSubmissionPoller(startedPayload) {
    const submissionId = String(startedPayload?.submissionId || '');
    if (!submissionId || pendingSyncIds.has(submissionId) || activePollers.has(submissionId)) {
      return;
    }

    let attempts = 0;
    const maxAttempts = 25;

    const poll = async () => {
      if (pendingSyncIds.has(submissionId)) {
        stopSubmissionPoller(submissionId);
        return;
      }
      attempts += 1;

      const result =
        (await fetchSubmissionCheckRest(submissionId)) ||
        (attempts >= 2 ? await fetchSubmissionDetailsGraphQL(submissionId) : null);

      if (result) {
        stopSubmissionPoller(submissionId);
        await handleSubmissionResult({
          ...result,
          slug: result.slug || startedPayload.slug || currentSlug,
          language: result.language || startedPayload.language || '',
          code: startedPayload.code || result.code || '',
          submittedAt: startedPayload.submittedAt || new Date().toISOString(),
        });
        return;
      }

      if (attempts >= maxAttempts) {
        stopSubmissionPoller(submissionId);
        lastSyncBanner = {
          state: 'warning',
          message: 'Result timeout — resubmit if needed',
        };
        renderPill();
        return;
      }

      const timer = setTimeout(poll, 1200);
      activePollers.set(submissionId, timer);
    };

    const initialTimer = setTimeout(poll, 1200);
    activePollers.set(submissionId, initialTimer);
  }

  async function handleSubmissionResult(payload) {
    if (!payload) return;
    if (payload.submissionId) {
      stopSubmissionPoller(payload.submissionId);
    }
    const dedupKey = String(payload.submissionId || `${payload.slug}:${payload.submittedAt}`);
    if (pendingSyncIds.has(dedupKey)) return;
    pendingSyncIds.add(dedupKey);

    const slug = payload.slug || currentSlug || extractSlugFromHref();
    if (!currentProblem || currentProblem.slug !== slug) {
      await detectCurrentProblem(true);
    }

    if (!payload.isAccepted) {
      lastSyncBanner = {
        state: 'skipped',
        message: `${payload.statusMsg || 'Not Accepted'} — not uploaded`,
      };
      renderPill();
      await sendRuntimeMessage({
        type: 'SUBMISSION_NON_ACCEPTED',
        submission: {
          ...payload,
          slug,
          number: currentProblem?.number,
          title: currentProblem?.title,
          difficulty: currentProblem?.difficulty,
        },
      });
      return;
    }

    lastSyncBanner = { state: 'syncing', message: 'Syncing accepted solution...' };
    renderPill();

    const merged = {
      ...currentProblem,
      ...payload,
      slug,
      number: currentProblem?.number || payload.number || '',
      title: currentProblem?.title || payload.title || slug,
      difficulty: currentProblem?.difficulty || payload.difficulty || 'Medium',
      topicTags: currentProblem?.topicTags || [],
      url: currentProblem?.url || `${window.location.origin}/problems/${slug}/`,
    };

    const reply = await sendRuntimeMessage({
      type: 'SYNC_ACCEPTED_SUBMISSION',
      submission: merged,
    });

    if (reply?.engagement) {
      engagementSummary = reply.engagement;
    }

    if (!reply) {
      pendingSyncIds.delete(dedupKey);
      lastSyncBanner = { state: 'error', message: 'Extension connection lost — refresh tab' };
    } else if (reply._connectionError) {
      pendingSyncIds.delete(dedupKey);
      lastSyncBanner = { state: 'error', message: reply._connectionError };
    } else if (reply.status === 'synced') {
      lastSyncBanner = {
        state: 'success',
        message: `Synced → ${reply.filePath}`,
      };
    } else if (reply.status === 'duplicate' || reply.status === 'skipped') {
      lastSyncBanner = {
        state: 'skipped',
        message: reply.message || 'Already synced',
      };
    } else if (reply.status === 'queued') {
      lastSyncBanner = {
        state: 'warning',
        message: reply.message || 'Queued for retry',
      };
    } else {
      if (!reply.queued) {
        pendingSyncIds.delete(dedupKey);
      }
      lastSyncBanner = {
        state: 'error',
        message: reply.message || 'Sync failed',
      };
    }
    renderPill();
  }

  function removePill() {
    document.getElementById('lc-autosync-pill-root')?.remove();
  }

  function renderPill() {
    if (!pillVisible || pillDismissed || !currentProblem || !document.body) {
      removePill();
      return;
    }

    let root = document.getElementById('lc-autosync-pill-root');
    if (!root) {
      root = document.createElement('div');
      root.id = 'lc-autosync-pill-root';
      document.body.appendChild(root);
    }
    root.className = pillTheme.mode === 'light' ? 'lcas-theme-light' : '';
    root.dataset.palette = pillTheme.palette || 'emerald';

    const diffClass = (currentProblem.difficulty || 'Medium').toLowerCase();
    const primary = currentProblem.classification?.primaryTopic;
    const confidence = currentProblem.classification?.confidence || 'high';
    const needsReview = currentProblem.classification?.needsManualReview;

    const dsaTopics = topicsCatalog.filter((t) => t.group !== 'Specialized Track');
    const trackTopics = topicsCatalog.filter((t) => t.group === 'Specialized Track');
    const renderOpts = (list) =>
      list
        .map(
          (t) =>
            `<option value="${t.id}" ${primary?.id === t.id ? 'selected' : ''}>${escapeHtml(
              t.label
            )}</option>`
        )
        .join('');
    const optionsHtml = trackTopics.length
      ? `<optgroup label="DSA Categories (29)">${renderOpts(
          dsaTopics
        )}</optgroup><optgroup label="Specialized Tracks">${renderOpts(trackTopics)}</optgroup>`
      : renderOpts(topicsCatalog);

    root.innerHTML = `
      <div class="lcas-card lcas-state-${lastSyncBanner.state}">
        <div class="lcas-header">
          <div class="lcas-brand">
            <span class="lcas-dot"></span>
            <span class="lcas-title">AutoSync</span>
            <span class="lcas-badge lcas-diff-${diffClass}">${escapeHtml(
              currentProblem.difficulty || 'Medium'
            )}</span>
          </div>
          <div class="lcas-actions">
            <button type="button" class="lcas-icon-btn" id="lcas-open-dashboard" title="Open Dashboard">↗</button>
            <button type="button" class="lcas-icon-btn" id="lcas-dismiss-pill" title="Hide">✕</button>
          </div>
        </div>
        <div class="lcas-problem">${escapeHtml(
          currentProblem.number ? `#${currentProblem.number} ` : ''
        )}${escapeHtml(currentProblem.title || currentProblem.slug)}</div>
        <div class="lcas-topic-row">
          <label for="lcas-topic-select" class="lcas-label">Topic${
            needsReview ? ' (Review)' : confidence === 'medium' ? ' (Auto)' : ''
          }:</label>
          <select id="lcas-topic-select" class="lcas-select">${optionsHtml}</select>
        </div>
        <div class="lcas-status">${escapeHtml(lastSyncBanner.message)}</div>
        ${
          engagementSummary
            ? `<div class="lcas-goal-row ${
                engagementSummary.streakAtRisk
                  ? 'is-risk'
                  : engagementSummary.dailyComplete
                    ? 'is-done'
                    : ''
              }">
                <span>Today: <strong>${engagementSummary.todaySolved}/${engagementSummary.dailyTarget}</strong>${
                  engagementSummary.dailyComplete ? ' ✓' : ''
                } · Week: <strong>${engagementSummary.weekSolved}/${engagementSummary.weeklyTarget}</strong></span>
                <span>${
                  engagementSummary.streakAtRisk
                    ? `Keep ${engagementSummary.currentStreak}d streak!`
                    : `${engagementSummary.currentStreak}d streak`
                }</span>
              </div>`
            : ''
        }
      </div>
    `;

    root.querySelector('#lcas-dismiss-pill')?.addEventListener('click', () => {
      pillDismissed = true;
      removePill();
    });

    root.querySelector('#lcas-open-dashboard')?.addEventListener('click', () => {
      sendRuntimeMessage({ type: 'OPEN_DASHBOARD' });
    });

    root.querySelector('#lcas-topic-select')?.addEventListener('change', async (e) => {
      const topicId = e.target.value;
      const res = await sendRuntimeMessage({
        type: 'SET_TOPIC_OVERRIDE',
        slug: currentProblem.slug,
        topicId,
        problem: currentProblem,
      });
      if (res?.ok && res.problem) {
        currentProblem = res.problem;
        lastSyncBanner = {
          state: res.alreadySyncedFilePath ? 'warning' : 'idle',
          message: res.alreadySyncedFilePath
            ? `Future syncs → ${currentProblem.classification?.primaryTopic?.folderName} (existing file remains at ${res.alreadySyncedFilePath})`
            : `Folder set → ${currentProblem.classification?.primaryTopic?.folderName}`,
        };
        renderPill();
      }
    });
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  window.addEventListener('message', (event) => {
    if (event.source !== window || event.data?.source !== BRIDGE_SOURCE) return;
    const { type, payload } = event.data;
    if (type === 'URL_CHANGED') {
      pillDismissed = false;
      setTimeout(() => detectCurrentProblem(false), 400);
    } else if (type === 'SUBMISSION_STARTED') {
      lastSyncBanner = { state: 'syncing', message: 'Judging submission...' };
      renderPill();
      startSubmissionPoller(payload);
    } else if (type === 'SUBMISSION_RESULT') {
      handleSubmissionResult(payload);
    }
  });

  api?.storage?.onChanged?.addListener((changes, areaName) => {
    if (areaName !== 'local') return;
    const settingsChange = changes?.lc_autosync_settings?.newValue;
    if (settingsChange) {
      pillTheme = {
        mode: settingsChange.theme === 'light' ? 'light' : 'dark',
        palette: settingsChange.themePalette || 'emerald',
      };
      pillVisible = settingsChange.showLeetCodeOverlay !== false;
      renderPill();
    }
  });

  // Boot sequence
  injectPageBridge();
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => detectCurrentProblem(true), { once: true });
  } else {
    detectCurrentProblem(true);
  }
})();
