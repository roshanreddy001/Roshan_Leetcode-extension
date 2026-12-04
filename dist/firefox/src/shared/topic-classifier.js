import {
  ALL_TOPICS,
  ALL_TOPIC_BY_ID,
  ALL_TOPIC_BY_LABEL,
  DSA_TOPICS,
  DSA_TOPIC_BY_ID,
  DSA_TOPIC_BY_LABEL,
} from './constants.js';

const SQL_LANGS = new Set(['mysql', 'mssql', 'oraclesql', 'postgresql']);

/**
 * Maps official LeetCode topic tags (lowercased) to one of our 29 DSA topic IDs or 3 specialized tracks.
 */
const LEETCODE_TAG_TO_TOPIC = {
  'database': 'database',
  'sql': 'database',
  'shell': 'bash-shell',
  'bash': 'bash-shell',
  'javascript': 'javascript',
  'closures': 'javascript',
  'promises and time': 'javascript',
  'json': 'javascript',
  'array': 'arrays',
  'arrays': 'arrays',
  'string': 'strings',
  'strings': 'strings',
  'string matching': 'strings',
  'rolling hash': 'hashing',
  'hash table': 'hashing',
  'hash function': 'hashing',
  'counting': 'hashing',
  'two pointers': 'two-pointers',
  'sliding window': 'sliding-window',
  'prefix sum': 'prefix-sum',
  'sorting': 'sorting',
  'merge sort': 'sorting',
  'quickselect': 'sorting',
  'bucket sort': 'sorting',
  'counting sort': 'sorting',
  'radix sort': 'sorting',
  'binary search': 'binary-search',
  'linked list': 'linked-list',
  'doubly-linked list': 'linked-list',
  'stack': 'stack',
  'queue': 'queue',
  'monotonic queue': 'queue',
  'monotonic stack': 'monotonic-stack',
  'heap (priority queue)': 'heap-priority-queue',
  'heap': 'heap-priority-queue',
  'priority queue': 'heap-priority-queue',
  'recursion': 'recursion',
  'divide and conquer': 'recursion',
  'backtracking': 'backtracking',
  'tree': 'trees',
  'trees': 'trees',
  'binary tree': 'trees',
  'binary search tree': 'binary-search-trees',
  'binary search trees': 'binary-search-trees',
  'trie': 'trie',
  'segment tree': 'trees',
  'binary indexed tree': 'trees',
  'graph': 'graphs',
  'graphs': 'graphs',
  'shortest path': 'graphs',
  'minimum spanning tree': 'graphs',
  'eulerian circuit': 'graphs',
  'strongly connected component': 'graphs',
  'biconnected component': 'graphs',
  'breadth-first search': 'bfs-and-dfs',
  'depth-first search': 'bfs-and-dfs',
  'bfs': 'bfs-and-dfs',
  'dfs': 'bfs-and-dfs',
  'topological sort': 'topological-sorting',
  'topological sorting': 'topological-sorting',
  'union find': 'union-find-dsu',
  'disjoint set': 'union-find-dsu',
  'dsu': 'union-find-dsu',
  'greedy': 'greedy',
  'dynamic programming': 'dynamic-programming',
  'memoization': 'dynamic-programming',
  'bit manipulation': 'bit-manipulation',
  'bitmask': 'bit-manipulation',
  'math': 'math-and-number-theory',
  'number theory': 'math-and-number-theory',
  'combinatorics': 'math-and-number-theory',
  'geometry': 'math-and-number-theory',
  'probability and statistics': 'math-and-number-theory',
  'game theory': 'math-and-number-theory',
  'intervals': 'intervals',
  'line sweep': 'intervals',
  'matrix': 'matrix',
  'design': 'design-data-structures',
  'data stream': 'design-data-structures',
  'iterator': 'design-data-structures',
  'ordered set': 'design-data-structures',
  'simulation': 'arrays',
  'enumeration': 'arrays',
};

/**
 * Specificity priority weights (higher wins primary folder when multiple tags exist).
 * Structured so specialized DSA patterns beat generic container tags (Array, String, Math),
 * while primary data structures (Linked List, Trees, Stack) stay cohesive.
 */
const TOPIC_PRIORITY = {
  'design-data-structures': 95,
  'trie': 94,
  'union-find-dsu': 93,
  'topological-sorting': 92,
  'monotonic-stack': 91,
  'sliding-window': 90,
  'intervals': 89,
  'backtracking': 88,
  'binary-search-trees': 87,
  'linked-list': 86,
  'heap-priority-queue': 85,
  'prefix-sum': 84,
  'two-pointers': 83,
  'dynamic-programming': 82,
  'binary-search': 81,
  'trees': 80,
  'graphs': 79,
  'stack': 78,
  'queue': 77,
  'bit-manipulation': 76,
  'bfs-and-dfs': 72,
  'greedy': 70,
  'matrix': 68,
  'sorting': 64,
  'recursion': 60,
  'hashing': 55,
  'math-and-number-theory': 50,
  'strings': 45,
  'arrays': 40,
};

/**
 * Curated slug overrides and title keyword heuristics for well-known edge cases
 * and missing-tag fallbacks.
 */
const SLUG_PRIMARY_HINTS = {
  'two-sum': 'arrays',
  'reverse-linked-list': 'linked-list',
  'valid-parentheses': 'stack',
  'binary-tree-level-order-traversal': 'trees',
  'longest-substring-without-repeating-characters': 'sliding-window',
  'merge-intervals': 'intervals',
  'insert-interval': 'intervals',
  'non-overlapping-intervals': 'intervals',
  'meeting-rooms': 'intervals',
  'meeting-rooms-ii': 'intervals',
  'lru-cache': 'design-data-structures',
  'lfu-cache': 'design-data-structures',
  'min-stack': 'design-data-structures',
};

const TITLE_KEYWORD_RULES = [
  { pattern: /\b(interval|meeting room)\b/i, topicId: 'intervals' },
  { pattern: /\b(trie|prefix tree)\b/i, topicId: 'trie' },
  { pattern: /\b(binary search tree|bst)\b/i, topicId: 'binary-search-trees' },
  { pattern: /\b(linked list|list node)\b/i, topicId: 'linked-list' },
  { pattern: /\b(lru|lfu|iterator|design)\b/i, topicId: 'design-data-structures' },
  { pattern: /\b(matrix|grid|spiral|sudoku)\b/i, topicId: 'matrix' },
  { pattern: /\b(substring|window)\b/i, topicId: 'sliding-window' },
  { pattern: /\b(parenthes|stack)\b/i, topicId: 'stack' },
  { pattern: /\b(queue)\b/i, topicId: 'queue' },
  { pattern: /\b(tree)\b/i, topicId: 'trees' },
  { pattern: /\b(graph|island|course schedule|network delay)\b/i, topicId: 'graphs' },
  { pattern: /\b(bit|xor|hamming)\b/i, topicId: 'bit-manipulation' },
];

export function resolveTopicByInput(input) {
  if (!input) return null;
  const normalized = String(input).trim().toLowerCase();
  if (ALL_TOPIC_BY_ID[normalized]) return ALL_TOPIC_BY_ID[normalized];
  if (ALL_TOPIC_BY_LABEL[normalized]) return ALL_TOPIC_BY_LABEL[normalized];
  if (DSA_TOPIC_BY_ID[normalized]) return DSA_TOPIC_BY_ID[normalized];
  if (DSA_TOPIC_BY_LABEL[normalized]) return DSA_TOPIC_BY_LABEL[normalized];
  const fromTag = LEETCODE_TAG_TO_TOPIC[normalized];
  if (fromTag && ALL_TOPIC_BY_ID[fromTag]) return ALL_TOPIC_BY_ID[fromTag];
  return ALL_TOPICS.find((t) => t.folderName.toLowerCase() === normalized) || null;
}

function detectSpecializedTrack(problem, tagNames) {
  const category = String(problem.categoryTitle || '').trim().toLowerCase();
  if (category === 'database') return 'database';
  if (category === 'shell' || category === 'bash') return 'bash-shell';
  if (category === 'javascript') return 'javascript';

  const lowerTags = new Set(tagNames.map((t) => t.toLowerCase()));
  if (lowerTags.has('database') || lowerTags.has('sql')) return 'database';
  if (lowerTags.has('shell') || lowerTags.has('bash')) return 'bash-shell';
  if (
    lowerTags.has('javascript') ||
    lowerTags.has('closures') ||
    lowerTags.has('promises and time')
  ) {
    return 'javascript';
  }

  const snippetLangs = Array.isArray(problem.codeSnippets)
    ? problem.codeSnippets.map((s) => String(s?.langSlug || s || '').toLowerCase()).filter(Boolean)
    : [];
  const submittedLang = String(problem.language || '').toLowerCase();

  if (
    (snippetLangs.length > 0 && snippetLangs.every((l) => SQL_LANGS.has(l))) ||
    SQL_LANGS.has(submittedLang)
  ) {
    return 'database';
  }
  if (
    (snippetLangs.length > 0 && snippetLangs.every((l) => l === 'bash')) ||
    submittedLang === 'bash'
  ) {
    return 'bash-shell';
  }
  if (
    snippetLangs.length > 0 &&
    snippetLangs.every((l) => l === 'javascript' || l === 'typescript')
  ) {
    return 'javascript';
  }

  return null;
}

/**
 * Classifies a LeetCode problem into a primary DSA topic (or specialized Database/Bash/JS track)
 * and ordered secondary topics.
 *
 * @param {object} problem
 * @param {string} [problem.slug]
 * @param {string} [problem.title]
 * @param {string} [problem.categoryTitle]
 * @param {Array<string|{name:string,slug?:string}>} [problem.topicTags]
 * @param {Record<string,string>} [manualOverrides] Map of slug -> topicId
 */
export function classifyProblem(problem = {}, manualOverrides = {}) {
  const slug = (problem.slug || '').toLowerCase().trim();
  const title = (problem.title || '').trim();
  const rawTags = Array.isArray(problem.topicTags) ? problem.topicTags : [];

  const tagNames = rawTags
    .map((tag) => (typeof tag === 'string' ? tag : tag?.name || tag?.slug || ''))
    .map((s) => s.trim())
    .filter(Boolean);

  // Deduplicated candidate topic IDs mapped from official LeetCode tags
  const mappedTopics = [];
  const seen = new Set();

  for (const tagName of tagNames) {
    const key = tagName.toLowerCase();
    const mappedId = LEETCODE_TAG_TO_TOPIC[key];
    if (mappedId && !seen.has(mappedId)) {
      seen.add(mappedId);
      mappedTopics.push(mappedId);
    }
  }

  // Title heuristic boost for Intervals / Design / Matrix when LeetCode only tags Array/Sorting
  const titleHintMatches = TITLE_KEYWORD_RULES.filter((rule) => rule.pattern.test(title)).map(
    (rule) => rule.topicId
  );

  // 1. Check user manual override first
  const overrideId = slug && manualOverrides[slug] ? resolveTopicByInput(manualOverrides[slug])?.id : null;
  if (overrideId) {
    const primary = ALL_TOPIC_BY_ID[overrideId] || DSA_TOPIC_BY_ID[overrideId];
    const secondary = mappedTopics
      .filter((id) => id !== overrideId)
      .map((id) => ALL_TOPIC_BY_ID[id])
      .filter(Boolean);
    return {
      primaryTopic: primary,
      secondaryTopics: secondary,
      rawTags: tagNames,
      source: 'manual-override',
      confidence: 'high',
      needsManualReview: false,
    };
  }

  // 2. Check Specialized Track (Database, Bash / Shell, JavaScript) via categoryTitle, tags, or snippets
  const specializedId = detectSpecializedTrack(problem, tagNames);

  // 3. Determine Primary Topic
  let primaryId = null;
  let source = 'tags';
  let confidence = 'high';

  if (specializedId) {
    primaryId = specializedId;
    source = 'specialized-track';
    if (!seen.has(primaryId)) {
      seen.add(primaryId);
      mappedTopics.push(primaryId);
    }
  } else if (slug && SLUG_PRIMARY_HINTS[slug]) {
    primaryId = SLUG_PRIMARY_HINTS[slug];
    source = 'curated-mapping';
    if (!seen.has(primaryId)) {
      seen.add(primaryId);
      mappedTopics.push(primaryId);
    }
  } else if (mappedTopics.length > 0) {
    // Include specific title hint like "intervals" if LeetCode only emitted generic tags
    for (const hintedId of titleHintMatches) {
      if (!seen.has(hintedId) && (hintedId === 'intervals' || hintedId === 'design-data-structures')) {
        seen.add(hintedId);
        mappedTopics.push(hintedId);
      }
    }

    const sorted = [...mappedTopics].sort(
      (a, b) => (TOPIC_PRIORITY[b] || 0) - (TOPIC_PRIORITY[a] || 0)
    );
    primaryId = sorted[0];

    // If only generic tags or conflicting high-level paradigms exist, mark medium confidence
    if (mappedTopics.length >= 3 && (TOPIC_PRIORITY[sorted[0]] || 0) - (TOPIC_PRIORITY[sorted[1]] || 0) <= 3) {
      confidence = 'medium';
    }
  } else if (titleHintMatches.length > 0) {
    primaryId = titleHintMatches[0];
    source = 'title-heuristic';
    confidence = 'medium';
  } else {
    primaryId = 'arrays';
    source = 'fallback';
    confidence = 'low';
  }

  const primaryTopic = ALL_TOPIC_BY_ID[primaryId] || DSA_TOPIC_BY_ID.arrays;
  const secondaryTopics = mappedTopics
    .filter((id) => id !== primaryTopic.id)
    .sort((a, b) => (TOPIC_PRIORITY[b] || 0) - (TOPIC_PRIORITY[a] || 0))
    .map((id) => ALL_TOPIC_BY_ID[id])
    .filter(Boolean);

  return {
    primaryTopic,
    secondaryTopics,
    rawTags: tagNames,
    source,
    confidence,
    needsManualReview: confidence === 'low',
  };
}
