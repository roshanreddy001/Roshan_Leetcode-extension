/**
 * Fetches historical Accepted submissions from the user's authenticated LeetCode account
 * (e.g. submissions made from mobile or other devices) for a specific date or date range.
 */

const DEFAULT_PAGE_LIMIT = 20;
const MAX_PAGES_GUARD = 30;

export function parseLocalDateBounds(startDateStr, endDateStr = startDateStr) {
  const parsePart = (str, isEnd) => {
    const match = String(str || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!match) return null;
    const year = Number(match[1]);
    const month = Number(match[2]) - 1;
    const day = Number(match[3]);
    const d = isEnd
      ? new Date(year, month, day, 23, 59, 59, 999)
      : new Date(year, month, day, 0, 0, 0, 0);
    return Number.isNaN(d.getTime()) ? null : d.getTime();
  };

  const startMs = parsePart(startDateStr, false);
  const endMs = parsePart(endDateStr || startDateStr, true);
  if (startMs == null || endMs == null || startMs > endMs) {
    throw new Error('Invalid date range. Use YYYY-MM-DD format with start <= end.');
  }
  return { startMs, endMs };
}

export class LeetCodeImporter {
  constructor({
    fetchImpl = globalThis.fetch?.bind(globalThis),
    origin = 'https://leetcode.com',
    pageDelayMs = 450,
  } = {}) {
    this.fetch = fetchImpl;
    this.origin = origin.replace(/\/+$/, '');
    this.pageDelayMs = pageDelayMs;
  }

  async fetchSubmissionsPage(offset = 0, limit = DEFAULT_PAGE_LIMIT) {
    const url = `${this.origin}/api/submissions/?offset=${offset}&limit=${limit}`;
    let res;
    try {
      res = await this.fetch(url, {
        method: 'GET',
        credentials: 'include',
        cache: 'no-store',
        headers: {
          Accept: 'application/json',
          Referer: `${this.origin}/submissions/`,
        },
      });
    } catch (err) {
      throw new Error(`Network error reaching ${this.origin}: ${err?.message || 'offline'}`);
    }

    if (res.status === 401 || res.status === 403) {
      throw new Error(
        `Not signed in to ${this.origin}. Open ${this.origin} in this browser and sign in first.`
      );
    }
    if (res.status === 429) {
      throw new Error('LeetCode rate limit reached while scanning history. Wait a moment and retry.');
    }
    if (!res.ok) {
      throw new Error(`LeetCode submissions API returned HTTP ${res.status}`);
    }

    const data = await res.json();
    if (!Array.isArray(data?.submissions_dump)) {
      throw new Error(
        `Unexpected response from ${this.origin}. Ensure you are logged into LeetCode in this browser.`
      );
    }

    return {
      items: data.submissions_dump,
      hasNext: Boolean(data.has_next),
    };
  }

  async fetchSubmissionsInDateRange({ startDate, endDate = startDate, maxPages = MAX_PAGES_GUARD }) {
    const { startMs, endMs } = parseLocalDateBounds(startDate, endDate);
    const collected = [];
    let offset = 0;
    let pagesScanned = 0;

    for (let page = 0; page < maxPages; page++) {
      if (page > 0 && this.pageDelayMs > 0) {
        await new Promise((r) => setTimeout(r, this.pageDelayMs));
      }

      const { items, hasNext } = await this.fetchSubmissionsPage(offset, DEFAULT_PAGE_LIMIT);
      pagesScanned += 1;
      if (items.length === 0) break;

      let reachedBeforeStart = false;
      for (const item of items) {
        const tsMs = Number(item.timestamp || 0) * 1000;
        if (!tsMs) continue;
        if (tsMs < startMs) {
          reachedBeforeStart = true;
          continue;
        }
        if (tsMs > endMs) continue;

        const isAccepted =
          Number(item.status) === 10 || String(item.status_display || '').toLowerCase() === 'accepted';
        if (!isAccepted) continue;
        if (typeof item.code !== 'string' || !item.code.trim()) continue;

        const slug = String(item.title_slug || '').toLowerCase().trim();
        if (!slug) continue;

        collected.push({
          submissionId: String(item.id),
          slug,
          title: item.title || slug,
          language: item.lang || item.lang_name || '',
          languagePretty: item.lang_name || item.lang || '',
          code: item.code,
          statusCode: 10,
          statusMsg: 'Accepted',
          isAccepted: true,
          runtime: item.runtime && item.runtime !== 'N/A' ? item.runtime : null,
          memory: item.memory && item.memory !== 'N/A' ? item.memory : null,
          submittedAt: new Date(tsMs).toISOString(),
          url: `${this.origin}/problems/${slug}/`,
          source: 'leetcode-history-import',
        });
      }

      if (reachedBeforeStart || !hasNext) break;
      offset += items.length;
    }

    // Sort oldest -> newest and keep latest accepted per (slug, language) on that range
    const sorted = collected.sort(
      (a, b) => new Date(a.submittedAt).getTime() - new Date(b.submittedAt).getTime()
    );
    return {
      ok: true,
      startDate,
      endDate,
      pagesScanned,
      submissions: sorted,
    };
  }

  async fetchQuestionMetadata(titleSlug) {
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
      const res = await this.fetch(`${this.origin}/graphql`, {
        method: 'POST',
        credentials: 'include',
        cache: 'no-store',
        headers: {
          'Content-Type': 'application/json',
          Referer: `${this.origin}/problems/${titleSlug}/`,
        },
        body: JSON.stringify({
          operationName: 'questionData',
          variables: { titleSlug },
          query,
        }),
      });
      if (!res.ok) return null;
      const json = await res.json();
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
        url: `${this.origin}/problems/${q.titleSlug || titleSlug}/`,
      };
    } catch {
      return null;
    }
  }
}
