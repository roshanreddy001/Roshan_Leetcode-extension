import { getLanguageMeta, normalizeDifficulty } from './file-formatter.js';

/**
 * Decodes common HTML entities found in LeetCode GraphQL question content.
 */
function decodeHtmlEntities(text) {
  return String(text || '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&le;/gi, '<=')
    .replace(/&ge;/gi, '>=')
    .replace(/&minus;/gi, '-')
    .replace(/&times;/gi, '×')
    .replace(/&#x([0-9a-f]+);/gi, (full, hex) => {
      const cp = Number.parseInt(hex, 16);
      return cp >= 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : full;
    })
    .replace(/&#(\d+);/g, (full, code) => {
      const cp = Number(code);
      return cp >= 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : full;
    });
}

/**
 * Converts LeetCode's HTML question content into clean GitHub-flavored Markdown.
 */
export function htmlToMarkdown(html) {
  if (!html || typeof html !== 'string') return '';

  let md = html.replace(/\r\n/g, '\n');

  // Preserve <pre> blocks as fenced code blocks first
  md = md.replace(/<pre[^>]*>([\s\S]*?)<\/pre>/gi, (_, inner) => {
    const cleaned = decodeHtmlEntities(
      inner
        .replace(/<strong[^>]*>/gi, '')
        .replace(/<\/strong>/gi, '')
        .replace(/<b[^>]*>/gi, '')
        .replace(/<\/b>/gi, '')
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<[^>]+>/g, '')
    ).trim();
    return `\n\`\`\`text\n${cleaned}\n\`\`\`\n`;
  });

  // Exponents & subscripts
  md = md.replace(/<sup[^>]*>(.*?)<\/sup>/gi, '^($1)');
  md = md.replace(/<sub[^>]*>(.*?)<\/sub>/gi, '_($1)');

  // Inline formatting
  md = md.replace(/<code[^>]*>([\s\S]*?)<\/code>/gi, (_, c) => `\`${decodeHtmlEntities(c)}\``);
  md = md.replace(/<(strong|b)[^>]*>([\s\S]*?)<\/\1>/gi, (_, __, inner) => `**${inner.trim()}**`);
  md = md.replace(/<(em|i)[^>]*>([\s\S]*?)<\/\1>/gi, (_, __, inner) => `*${inner.trim()}*`);

  // Images
  md = md.replace(/<img[^>]*src=["']([^"']+)["'][^>]*alt=["']([^"']*)["'][^>]*\/?>/gi, '![$2]($1)');
  md = md.replace(/<img[^>]*src=["']([^"']+)["'][^>]*\/?>/gi, '![Problem Diagram]($1)');

  // Lists & paragraphs
  md = md.replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, (_, item) => `- ${item.trim()}\n`);
  md = md.replace(/<\/?(ul|ol)[^>]*>/gi, '\n');
  md = md.replace(/<br\s*\/?>/gi, '\n');
  md = md.replace(/<\/p>/gi, '\n\n');
  md = md.replace(/<p[^>]*>/gi, '');

  // Strip remaining HTML tags
  md = md.replace(/<[^>]+>/g, '');
  md = decodeHtmlEntities(md);

  // Clean excessive blank lines
  return md.replace(/\n{3,}/g, '\n\n').trim();
}

/**
 * Splits converted problem Markdown into Description, Examples, Constraints, and Follow-up.
 */
export function parseProblemSections(contentHtml) {
  const fullMd = htmlToMarkdown(contentHtml);
  if (!fullMd) {
    return {
      description: '_Problem description unavailable (synced offline or via fallback)._',
      examples: [],
      constraints: [],
      followUp: '',
    };
  }

  // Locate Constraints and Follow-up markers
  const followUpMatch = fullMd.match(/\n\*\*Follow[- ]?up:?\*\*[\s\S]*$/i);
  const followUp = followUpMatch ? followUpMatch[0].trim() : '';
  const withoutFollowUp = followUpMatch ? fullMd.slice(0, followUpMatch.index).trim() : fullMd;

  const constraintsMatch = withoutFollowUp.match(/\n\*\*Constraints:?\*\*([\s\S]*)$/i);
  const constraintsRaw = constraintsMatch ? constraintsMatch[1].trim() : '';
  const bodyBeforeConstraints = constraintsMatch
    ? withoutFollowUp.slice(0, constraintsMatch.index).trim()
    : withoutFollowUp;

  // Split Examples (`**Example 1:**`, `**Example:**`)
  const firstExampleIdx = bodyBeforeConstraints.search(/\*\*Example(?:\s+\d+)?\s*:?\*\*/i);
  let description = bodyBeforeConstraints;
  const examples = [];

  if (firstExampleIdx !== -1) {
    description = bodyBeforeConstraints.slice(0, firstExampleIdx).trim();
    const examplesBlock = bodyBeforeConstraints.slice(firstExampleIdx).trim();
    const chunks = examplesBlock.split(/(?=\*\*Example(?:\s+\d+)?\s*:?\*\*)/i).filter(Boolean);
    for (const chunk of chunks) {
      examples.push(chunk.trim());
    }
  }

  const constraints = constraintsRaw
    .split('\n')
    .map((line) => line.replace(/^[-*]\s*/, '').trim())
    .filter(Boolean);

  return {
    description: description || fullMd,
    examples,
    constraints,
    followUp,
  };
}

/**
 * Extracts explicit Time/Space complexity from solution comments or provides a static heuristic estimate.
 */
export function analyzeComplexity(code = '', classification = {}) {
  const src = String(code || '');

  // 1. Respect explicit user annotations in comments (e.g., "Time Complexity: O(n log n)")
  const timeExplicit = src.match(/time(?:\s+complexity)?\s*[:=-]\s*(O\([^)\n]+\))/i);
  const spaceExplicit = src.match(/space(?:\s+complexity)?\s*[:=-]\s*(O\([^)\n]+\))/i);

  if (timeExplicit && spaceExplicit) {
    return {
      time: `\`${timeExplicit[1].trim()}\``,
      space: `\`${spaceExplicit[1].trim()}\``,
      source: 'annotated',
    };
  }

  // 2. Heuristic static estimation based on loops, sorting, recursion, and data structures
  const lines = src.split('\n');
  let maxLoopDepth = 0;
  let currentIndent = 0;
  const loopIndents = [];

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('//') || trimmed.startsWith('#')) continue;
    const indent = rawLine.search(/\S/);
    while (loopIndents.length > 0 && indent <= loopIndents[loopIndents.length - 1]) {
      loopIndents.pop();
    }
    if (/^(for|while)\b/.test(trimmed) || /\.\s*(forEach|map|filter|reduce)\s*\(/.test(trimmed)) {
      loopIndents.push(indent);
      if (loopIndents.length > maxLoopDepth) maxLoopDepth = loopIndents.length;
    }
    currentIndent = indent;
  }
  void currentIndent;

  const hasSort = /(\.sort\s*\(|Arrays\.sort|Collections\.sort|sorted\s*\(|std::sort|sort\.Slice)/.test(
    src
  );
  const hasBinarySearch =
    /(mid\s*=|>>\s*1|bisect|lower_bound|upper_bound)/.test(src) && maxLoopDepth <= 1;
  const hasAuxCollection =
    /(new\s+(Map|Set|HashMap|HashSet|ArrayList|Array)|unordered_map|unordered_set|vector<|\{\}|dict\(|set\(|defaultdict|Counter|deque|heapq|PriorityQueue|dp\s*=)/.test(
      src
    );
  const topicId = classification.primaryTopic?.id || '';

  let time = timeExplicit ? `\`${timeExplicit[1].trim()}\`` : '`O(n)` *(estimated)*';
  let space = spaceExplicit ? `\`${spaceExplicit[1].trim()}\`` : '`O(1)` *(estimated)*';

  if (!timeExplicit) {
    if (hasBinarySearch && !hasSort) {
      time = '`O(log n)` *(estimated)*';
    } else if (maxLoopDepth >= 3) {
      time = '`O(n^3)` *(estimated)*';
    } else if (maxLoopDepth === 2) {
      time = '`O(n^2)` *(estimated)*';
    } else if (hasSort) {
      time = '`O(n log n)` *(estimated)*';
    } else if (maxLoopDepth === 1) {
      time = '`O(n)` *(estimated)*';
    } else if (topicId === 'backtracking') {
      time = '`O(2^n)` *(estimated)*';
    } else {
      time = '`O(1)` *(estimated)*';
    }
  }

  if (!spaceExplicit) {
    if (hasAuxCollection || topicId === 'dynamic-programming' || topicId === 'hashing') {
      space = '`O(n)` *(estimated)*';
    } else if (topicId === 'trees' || topicId === 'recursion' || topicId === 'backtracking') {
      space = '`O(h)` *(estimated recursion stack)*';
    } else {
      space = '`O(1)` *(estimated)*';
    }
  }

  return { time, space, source: 'estimated' };
}

/**
 * Generates a rich visual README.md for an individual problem folder:
 * <Topic>/<Difficulty>/<0001-problem-slug>/README.md
 */
export function generateProblemReadme({
  problem,
  classification,
  solutionFileName,
  complexity = null,
}) {
  const num = problem.number ? `${problem.number}. ` : '';
  const title = problem.title || problem.slug || 'Problem';
  const difficulty = normalizeDifficulty(problem.difficulty);
  const url = problem.url || `https://leetcode.com/problems/${problem.slug}/`;
  const langMeta = getLanguageMeta(problem.language);
  const primaryTopic = classification.primaryTopic?.label || 'Arrays';
  const secondaryTopics =
    (classification.secondaryTopics || []).map((t) => `\`${t.label}\``).join(', ') || 'None';
  const tags = (classification.rawTags || []).map((t) => `\`${t}\``).join(' · ') || 'None';

  const sections = parseProblemSections(problem.contentHtml || problem.content || '');
  const comp = complexity || analyzeComplexity(problem.code, classification);

  const diffColor =
    difficulty === 'Easy' ? '22c55e' : difficulty === 'Medium' ? 'f59e0b' : 'ef4444';
  const diffBadge = `![Difficulty](https://img.shields.io/badge/Difficulty-${encodeURIComponent(
    difficulty
  )}-${diffColor}?style=flat-square)`;
  const topicBadge = `![Topic](https://img.shields.io/badge/Topic-${encodeURIComponent(
    primaryTopic
  )}-3b82f6?style=flat-square)`;
  const langBadge = `![Language](https://img.shields.io/badge/Language-${encodeURIComponent(
    langMeta.label
  )}-6366f1?style=flat-square)`;

  const runtimeStr = problem.runtime
    ? `${problem.runtime}${
        problem.runtimePercentile != null
          ? ` (Beats ${Number(problem.runtimePercentile).toFixed(1)}%)`
          : ''
      }`
    : 'N/A';
  const memoryStr = problem.memory
    ? `${problem.memory}${
        problem.memoryPercentile != null
          ? ` (Beats ${Number(problem.memoryPercentile).toFixed(1)}%)`
          : ''
      }`
    : 'N/A';

  const examplesSection =
    sections.examples.length > 0
      ? sections.examples.join('\n\n')
      : Array.isArray(problem.exampleTestcaseList) && problem.exampleTestcaseList.length > 0
        ? problem.exampleTestcaseList
            .map((tc, idx) => `**Example ${idx + 1} Input:**\n\`\`\`text\n${tc}\n\`\`\``)
            .join('\n\n')
        : '_No sample examples captured._';

  const constraintsSection =
    sections.constraints.length > 0
      ? sections.constraints.map((c) => `- ${c}`).join('\n')
      : '_See problem statement on LeetCode for constraints._';

  const extraTestCasesBlock =
    Array.isArray(problem.exampleTestcaseList) && problem.exampleTestcaseList.length > 0
      ? `\n### Raw Sample Test Cases\n\`\`\`text\n${problem.exampleTestcaseList.join('\n---\n')}\n\`\`\`\n`
      : '';

  const hintsBlock =
    Array.isArray(problem.hints) && problem.hints.length > 0
      ? `\n## Hints\n${problem.hints
          .map(
            (h, idx) =>
              `<details>\n<summary>Hint ${idx + 1}</summary>\n\n${htmlToMarkdown(h)}\n\n</details>`
          )
          .join('\n\n')}\n`
      : '';

  return `# [${num}${title}](${url})

${diffBadge} ${topicBadge} ${langBadge}

| Attribute | Details |
| --- | --- |
| **Difficulty** | ${difficulty} |
| **Primary Topic** | ${primaryTopic} |
| **Secondary Topics** | ${secondaryTopics} |
| **LeetCode Tags** | ${tags} |
| **Solution File** | [\`${solutionFileName}\`](./${encodeURIComponent(solutionFileName)}) |

---

## Problem Description

${sections.description}

## Examples & Test Cases

${examplesSection}
${extraTestCasesBlock}
## Constraints

${constraintsSection}
${sections.followUp ? `\n${sections.followUp}\n` : ''}
---

## Complexity & Submission Metrics

| Metric | Value |
| --- | --- |
| **Time Complexity** | ${comp.time} |
| **Space Complexity** | ${comp.space} |
| **Runtime** | ${runtimeStr} |
| **Memory** | ${memoryStr} |
| **Language** | ${langMeta.label} |
| **Synced At** | ${problem.syncedAt || problem.submittedAt || new Date().toISOString()} |
${hintsBlock}
---

[← Back to Repository Dashboard](../../../README.md)
`;
}
