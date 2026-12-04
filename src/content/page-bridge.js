(() => {
  if (window.__LC_AUTOSYNC_BRIDGE_INSTALLED__) return;
  window.__LC_AUTOSYNC_BRIDGE_INSTALLED__ = true;

  const BRIDGE_SOURCE = 'LC_AUTOSYNC_BRIDGE';
  const pendingSubmissions = new Map();
  let lastSubmitAttempt = null;

  function emit(type, payload) {
    try {
      window.postMessage({ source: BRIDGE_SOURCE, type, payload }, window.location.origin);
    } catch {
      // Ignore cross-origin or detached frame errors
    }
  }

  function extractSlugFromUrl(urlStr) {
    try {
      const u = new URL(urlStr, window.location.origin);
      const match = u.pathname.match(/^\/problems\/([a-z0-9-]+)(?:\/|$)/i);
      return match ? match[1].toLowerCase() : null;
    } catch {
      return null;
    }
  }

  function safeParseJson(text) {
    if (typeof text !== 'string' || !text.trim()) return null;
    try {
      return JSON.parse(text);
    } catch {
      return null;
    }
  }

  function captureSubmitRequest(url, bodyText) {
    if (!/\/problems\/[a-z0-9-]+\/submit\/?/i.test(url)) return;
    const payload = safeParseJson(bodyText);
    if (!payload || typeof payload.typed_code !== 'string') return;
    lastSubmitAttempt = {
      slug: extractSlugFromUrl(url) || extractSlugFromUrl(window.location.href),
      language: payload.lang || '',
      code: payload.typed_code,
      questionId: payload.question_id ? String(payload.question_id) : null,
      submittedAt: new Date().toISOString(),
    };
  }

  function handleSubmitResponse(url, data) {
    if (!/\/problems\/[a-z0-9-]+\/submit\/?/i.test(url)) return;
    if (!data || !data.submission_id) return;
    const id = String(data.submission_id);
    const attempt = lastSubmitAttempt ? { ...lastSubmitAttempt, submissionId: id } : { submissionId: id };
    pendingSubmissions.set(id, attempt);
    emit('SUBMISSION_STARTED', {
      submissionId: id,
      slug: attempt.slug || extractSlugFromUrl(url),
      language: attempt.language || '',
      code: attempt.code || '',
      submittedAt: attempt.submittedAt || new Date().toISOString(),
    });
  }

  function emitNormalizedResult(submissionId, raw) {
    const pending = pendingSubmissions.get(submissionId) || {};
    pendingSubmissions.delete(submissionId);

    const statusCode = Number(raw.status_code ?? raw.statusCode);
    const statusMsg = String(raw.status_msg ?? raw.statusDisplay ?? '');
    const isAccepted = statusCode === 10 || statusMsg.toLowerCase() === 'accepted';

    emit('SUBMISSION_RESULT', {
      submissionId,
      slug: pending.slug || raw.question?.titleSlug || extractSlugFromUrl(window.location.href),
      language: raw.lang?.name || raw.lang || pending.language || '',
      languagePretty: raw.lang?.verboseName || raw.pretty_lang || '',
      code: pending.code || raw.code || '',
      statusCode,
      statusMsg,
      isAccepted,
      runtime:
        raw.status_runtime && raw.status_runtime !== 'N/A'
          ? raw.status_runtime
          : raw.runtimeDisplay && raw.runtimeDisplay !== 'N/A'
            ? raw.runtimeDisplay
            : null,
      runtimePercentile:
        typeof raw.runtime_percentile === 'number'
          ? raw.runtime_percentile
          : typeof raw.runtimePercentile === 'number'
            ? raw.runtimePercentile
            : null,
      memory:
        raw.status_memory && raw.status_memory !== 'N/A'
          ? raw.status_memory
          : raw.memoryDisplay && raw.memoryDisplay !== 'N/A'
            ? raw.memoryDisplay
            : null,
      memoryPercentile:
        typeof raw.memory_percentile === 'number'
          ? raw.memory_percentile
          : typeof raw.memoryPercentile === 'number'
            ? raw.memoryPercentile
            : null,
      totalCorrect: raw.total_correct ?? raw.totalCorrect ?? null,
      totalTestcases: raw.total_testcases ?? raw.totalTestcases ?? null,
      submittedAt: pending.submittedAt || new Date().toISOString(),
    });
  }

  function handleCheckResponse(url, data) {
    const match = String(url).match(/\/submissions\/detail\/(\d+)\/check\/?/i);
    if (!match || !data) return;

    const state = String(data.state || '').toUpperCase();
    const isDone =
      state === 'SUCCESS' ||
      state === 'FINISHED' ||
      (state !== 'PENDING' && state !== 'STARTED' && data.status_code != null && data.status_msg);

    if (!isDone) return;
    emitNormalizedResult(match[1], data);
  }

  function handleGraphQLResponse(url, data) {
    if (!/\/graphql\/?$/i.test(url.split('?')[0])) return;
    const details = data?.data?.submissionDetails;
    if (!details || details.statusCode == null) return;
    const submissionId = String(details.id || details.submissionId || '');
    if (!submissionId) return;
    emitNormalizedResult(submissionId, details);
  }

  // Wrap fetch passively without disturbing LeetCode's requests
  const originalFetch = window.fetch;
  if (typeof originalFetch === 'function') {
    window.fetch = async function wrappedFetch(input, init) {
      const url = typeof input === 'string' ? input : input?.url || '';
      try {
        const bodyText =
          init && typeof init.body === 'string'
            ? init.body
            : typeof Request !== 'undefined' && input instanceof Request
              ? await input.clone().text().catch(() => null)
              : null;
        if (bodyText && url) {
          captureSubmitRequest(url, bodyText);
        }
      } catch {
        // Never block request
      }

      const response = await originalFetch.apply(this, arguments);

      try {
        if (
          url &&
          (/\/problems\/[a-z0-9-]+\/submit\/?/i.test(url) ||
            /\/submissions\/detail\/\d+\/check\/?/i.test(url) ||
            /\/graphql\/?$/i.test(url.split('?')[0]))
        ) {
          const clone = response.clone();
          clone
            .json()
            .then((data) => {
              handleSubmitResponse(url, data);
              handleCheckResponse(url, data);
              handleGraphQLResponse(url, data);
            })
            .catch(() => {});
        }
      } catch {
        // Ignore observer errors
      }

      return response;
    };
  }

  // Wrap XMLHttpRequest passively as fallback
  const origOpen = XMLHttpRequest.prototype.open;
  const origSend = XMLHttpRequest.prototype.send;

  XMLHttpRequest.prototype.open = function wrappedOpen(method, url) {
    this.__lcAutoSyncUrl = typeof url === 'string' ? url : '';
    return origOpen.apply(this, arguments);
  };

  XMLHttpRequest.prototype.send = function wrappedSend(body) {
    try {
      const url = this.__lcAutoSyncUrl || '';
      if (typeof body === 'string' && url) {
        captureSubmitRequest(url, body);
      }
      if (
        url &&
        (/\/problems\/[a-z0-9-]+\/submit\/?/i.test(url) ||
          /\/submissions\/detail\/\d+\/check\/?/i.test(url) ||
          /\/graphql\/?$/i.test(url.split('?')[0]))
      ) {
        this.addEventListener('load', () => {
          try {
            const data = safeParseJson(this.responseText);
            if (data) {
              handleSubmitResponse(url, data);
              handleCheckResponse(url, data);
              handleGraphQLResponse(url, data);
            }
          } catch {
            // Ignore
          }
        });
      }
    } catch {
      // Never interfere with XHR
    }
    return origSend.apply(this, arguments);
  };

  // SPA route change notifications
  const origPushState = history.pushState;
  const origReplaceState = history.replaceState;
  history.pushState = function wrappedPushState() {
    const res = origPushState.apply(this, arguments);
    emit('URL_CHANGED', { href: window.location.href });
    return res;
  };
  history.replaceState = function wrappedReplaceState() {
    const res = origReplaceState.apply(this, arguments);
    emit('URL_CHANGED', { href: window.location.href });
    return res;
  };
  window.addEventListener('popstate', () => {
    emit('URL_CHANGED', { href: window.location.href });
  });
})();
