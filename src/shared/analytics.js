import { DSA_TOPICS, SPECIALIZED_TRACKS } from './constants.js';
import { normalizeDifficulty } from './file-formatter.js';

export const DEFAULT_MASTERY_CONFIG = {
  difficultyWeights: {
    Easy: 1,
    Medium: 3,
    Hard: 5,
  },
  targetPoints: 100,
  importanceWeights: {
    Critical: 1.5,
    High: 1.2,
    Medium: 1.0,
  },
  topicImportance: {
    arrays: 'Critical',
    strings: 'Critical',
    hashing: 'Critical',
    'two-pointers': 'Critical',
    'sliding-window': 'Critical',
    'binary-search': 'Critical',
    'linked-list': 'Critical',
    trees: 'Critical',
    graphs: 'Critical',
    'bfs-and-dfs': 'Critical',
    'dynamic-programming': 'Critical',
    'prefix-sum': 'High',
    sorting: 'High',
    stack: 'High',
    queue: 'High',
    'monotonic-stack': 'High',
    'heap-priority-queue': 'High',
    recursion: 'High',
    backtracking: 'High',
    'binary-search-trees': 'High',
    greedy: 'High',
    intervals: 'High',
    'design-data-structures': 'High',
    trie: 'Medium',
    'topological-sorting': 'Medium',
    'union-find-dsu': 'Medium',
    'bit-manipulation': 'Medium',
    'math-and-number-theory': 'Medium',
    matrix: 'Medium',
  },
  // Ordered highest -> lowest; ALL conditions in a tier are mandatory.
  tiers: [
    { level: 'Hero', minTotal: 45, minPoints: 85, minMedium: 20, minHard: 10, minHardRatio: 0.15 },
    { level: 'Master', minTotal: 30, minPoints: 65, minMedium: 15, minHard: 5, minHardRatio: 0.12 },
    { level: 'Proficient', minTotal: 18, minPoints: 40, minMedium: 8, minHard: 2, minHardRatio: 0.08 },
    { level: 'Developing', minTotal: 8, minPoints: 15, minMedium: 3, minHard: 0, minHardRatio: 0 },
    { level: 'Beginner', minTotal: 1, minPoints: 0, minMedium: 0, minHard: 0, minHardRatio: 0 },
  ],
};

function isAcceptedSyncedSubmission(sub) {
  if (!sub) return false;
  if (sub.syncStatus && sub.syncStatus !== 'synced') return false;
  if (sub.isAccepted === false) return false;
  if (sub.statusCode != null && Number(sub.statusCode) !== 10) return false;
  if (sub.statusMsg && String(sub.statusMsg).toLowerCase() !== 'accepted') return false;
  return true;
}

/**
 * Deduplicates accepted, synced submissions into unique solved problems (latest submission wins for metadata).
 * Guarantees each unique problem belongs to a single primary topic without duplicate-assignment inflation.
 */
export function buildUniqueProblemsMap(submissions = []) {
  const map = new Map();
  for (const sub of submissions) {
    if (!isAcceptedSyncedSubmission(sub)) continue;
    const key = (sub.slug || sub.title || String(sub.number || '')).toLowerCase().trim();
    if (!key) continue;

    const existing = map.get(key);
    const difficulty = normalizeDifficulty(sub.difficulty);
    if (!existing) {
      map.set(key, {
        slug: sub.slug,
        number: sub.number,
        title: sub.title,
        difficulty,
        primaryTopicId: sub.primaryTopicId || 'arrays',
        primaryTopicLabel: sub.primaryTopicLabel || 'Arrays',
        secondaryTopics: sub.secondaryTopics || [],
        languages: [sub.languageLabel || sub.language],
        versions: [sub],
        latestAt: sub.submittedAt || sub.syncedAt || new Date().toISOString(),
        latestFilePath: sub.filePath,
        latestRuntime: sub.runtime || null,
        latestRuntimePercentile: sub.runtimePercentile ?? null,
        latestMemory: sub.memory || null,
        latestMemoryPercentile: sub.memoryPercentile ?? null,
        url: sub.url || `https://leetcode.com/problems/${sub.slug}/`,
      });
    } else {
      const langLabel = sub.languageLabel || sub.language;
      if (langLabel && !existing.languages.includes(langLabel)) {
        existing.languages.push(langLabel);
      }
      existing.versions.push(sub);
      const subTime = new Date(sub.submittedAt || sub.syncedAt || 0).getTime();
      const prevTime = new Date(existing.latestAt || 0).getTime();
      if (subTime >= prevTime) {
        existing.latestAt = sub.submittedAt || sub.syncedAt;
        existing.difficulty = difficulty;
        existing.primaryTopicId = sub.primaryTopicId || existing.primaryTopicId;
        existing.primaryTopicLabel = sub.primaryTopicLabel || existing.primaryTopicLabel;
        existing.latestFilePath = sub.filePath || existing.latestFilePath;
        existing.latestRuntime = sub.runtime || existing.latestRuntime;
        existing.latestRuntimePercentile =
          sub.runtimePercentile ?? existing.latestRuntimePercentile;
        existing.latestMemory = sub.memory || existing.latestMemory;
        existing.latestMemoryPercentile = sub.memoryPercentile ?? existing.latestMemoryPercentile;
      }
    }
  }
  return map;
}

export function computeOverviewStats(submissions = []) {
  const uniqueMap = buildUniqueProblemsMap(submissions);
  const problems = Array.from(uniqueMap.values());
  const byDifficulty = { Easy: 0, Medium: 0, Hard: 0 };
  const byLanguage = {};

  for (const p of problems) {
    byDifficulty[p.difficulty] = (byDifficulty[p.difficulty] || 0) + 1;
    for (const lang of p.languages) {
      byLanguage[lang] = (byLanguage[lang] || 0) + 1;
    }
  }

  return {
    totalSolved: problems.length,
    totalSubmissionsSynced: submissions.filter(isAcceptedSyncedSubmission).length,
    easy: byDifficulty.Easy,
    medium: byDifficulty.Medium,
    hard: byDifficulty.Hard,
    byLanguage,
    problems,
  };
}

function mergeMasteryConfig(customConfig = {}) {
  return {
    difficultyWeights: {
      ...DEFAULT_MASTERY_CONFIG.difficultyWeights,
      ...(customConfig.difficultyWeights || {}),
    },
    targetPoints: customConfig.targetPoints ?? DEFAULT_MASTERY_CONFIG.targetPoints,
    importanceWeights: {
      ...DEFAULT_MASTERY_CONFIG.importanceWeights,
      ...(customConfig.importanceWeights || {}),
    },
    topicImportance: {
      ...DEFAULT_MASTERY_CONFIG.topicImportance,
      ...(customConfig.topicImportance || {}),
    },
    tiers: Array.isArray(customConfig.tiers) ? customConfig.tiers : DEFAULT_MASTERY_CONFIG.tiers,
  };
}

function meetsTier(stats, tier) {
  const hardRatio = stats.total > 0 ? stats.hard / stats.total : 0;
  return (
    stats.total >= tier.minTotal &&
    stats.weightedScore >= tier.minPoints &&
    stats.medium >= tier.minMedium &&
    stats.hard >= tier.minHard &&
    hardRatio + 1e-12 >= (tier.minHardRatio || 0)
  );
}

function computeNextTierInfo(stats, tiers, difficultyWeights) {
  // Tiers are ordered Hero -> Beginner; find current index
  const currentIdx = tiers.findIndex((t) => meetsTier(stats, t));
  if (currentIdx === 0) {
    return null; // Already Hero
  }
  const nextTier = currentIdx === -1 ? tiers[tiers.length - 1] : tiers[currentIdx - 1];

  const mediumNeeded = Math.max(0, nextTier.minMedium - stats.medium);
  const hardCountNeeded = Math.max(0, nextTier.minHard - stats.hard);
  const r = nextTier.minHardRatio || 0;
  let hardForRatio = 0;
  if (r > 0 && r < 1) {
    const byCurrentTotal = Math.ceil((r * stats.total - stats.hard) / (1 - r) - 1e-12);
    const byMinTotal = Math.ceil(r * nextTier.minTotal - stats.hard - 1e-12);
    hardForRatio = Math.max(0, byCurrentTotal, byMinTotal);
  }
  const hardNeeded = Math.max(hardCountNeeded, hardForRatio);

  const totalAfterMH = stats.total + mediumNeeded + hardNeeded;
  const pointsAfterMH =
    stats.weightedScore +
    mediumNeeded * difficultyWeights.Medium +
    hardNeeded * difficultyWeights.Hard;

  const extraTotalNeeded = Math.max(0, nextTier.minTotal - totalAfterMH);
  const extraPointsNeeded = Math.max(0, nextTier.minPoints - pointsAfterMH);
  const easyWeight = Math.max(1, difficultyWeights.Easy || 1);
  const easyNeeded = Math.max(extraTotalNeeded, Math.ceil(extraPointsNeeded / easyWeight));

  return {
    level: nextTier.level,
    requirements: {
      minTotal: nextTier.minTotal,
      minPoints: nextTier.minPoints,
      minMedium: nextTier.minMedium,
      minHard: nextTier.minHard,
      minHardRatioPercent: Math.round((nextTier.minHardRatio || 0) * 100),
    },
    remaining: {
      total: Math.max(0, nextTier.minTotal - stats.total),
      points: Math.max(0, nextTier.minPoints - stats.weightedScore),
      easy: easyNeeded,
      medium: mediumNeeded,
      hard: hardNeeded,
    },
  };
}

/**
 * Computes strict difficulty-weighted Topic Mastery across all 29 DSA categories,
 * overall importance-weighted DSA readiness, separate topic coverage, and next-tier gaps.
 */
export function computeTopicMastery(submissions = [], customConfig = {}) {
  const cfg = mergeMasteryConfig(customConfig);
  const uniqueMap = buildUniqueProblemsMap(submissions);

  const counts = Object.fromEntries(
    DSA_TOPICS.map((t) => {
      const importance = cfg.topicImportance[t.id] || 'Medium';
      const importanceWeight = cfg.importanceWeights[importance] ?? 1.0;
      return [
        t.id,
        {
          ...t,
          importance,
          importanceWeight,
          easy: 0,
          medium: 0,
          hard: 0,
          total: 0,
          weightedScore: 0,
          easyPercent: 0,
          mediumPercent: 0,
          hardPercent: 0,
          hardRatio: 0,
          hardRatioPercent: 0,
          masteryLevel: 'Unexplored',
          masteryPercent: 0,
          nextTier: null,
        },
      ];
    })
  );

  for (const problem of uniqueMap.values()) {
    const entry = counts[problem.primaryTopicId];
    if (!entry) continue;
    entry.total += 1;
    if (problem.difficulty === 'Easy') {
      entry.easy += 1;
      entry.weightedScore += cfg.difficultyWeights.Easy;
    } else if (problem.difficulty === 'Medium') {
      entry.medium += 1;
      entry.weightedScore += cfg.difficultyWeights.Medium;
    } else {
      entry.hard += 1;
      entry.weightedScore += cfg.difficultyWeights.Hard;
    }
  }

  const tierCounts = {
    Unexplored: 0,
    Beginner: 0,
    Developing: 0,
    Proficient: 0,
    Master: 0,
    Hero: 0,
  };

  let weightedReadinessNumerator = 0;
  let weightedReadinessDenominator = 0;
  let coveredTopicsCount = 0;

  const topics = DSA_TOPICS.map((t) => {
    const entry = counts[t.id];
    const pct = Math.min(
      100,
      Math.round((entry.weightedScore / Math.max(1, cfg.targetPoints)) * 100)
    );
    const matchedTier = cfg.tiers.find((tier) => meetsTier(entry, tier));
    const level = matchedTier ? matchedTier.level : 'Unexplored';

    const easyPercent = entry.total > 0 ? Math.round((entry.easy / entry.total) * 1000) / 10 : 0;
    const mediumPercent =
      entry.total > 0 ? Math.round((entry.medium / entry.total) * 1000) / 10 : 0;
    const hardPercent = entry.total > 0 ? Math.round((entry.hard / entry.total) * 1000) / 10 : 0;
    const hardRatio = entry.total > 0 ? entry.hard / entry.total : 0;
    const hardRatioPercent = Math.round(hardRatio * 1000) / 10;

    tierCounts[level] = (tierCounts[level] || 0) + 1;
    if (entry.total > 0) coveredTopicsCount += 1;

    weightedReadinessNumerator += pct * entry.importanceWeight;
    weightedReadinessDenominator += entry.importanceWeight;

    const enriched = {
      ...entry,
      easyPercent,
      mediumPercent,
      hardPercent,
      hardRatio,
      hardRatioPercent,
      masteryPercent: pct,
      masteryLevel: level,
      nextTier: computeNextTierInfo(entry, cfg.tiers, cfg.difficultyWeights),
    };
    return enriched;
  });

  const overallReadinessPercent =
    weightedReadinessDenominator > 0
      ? Math.round((weightedReadinessNumerator / weightedReadinessDenominator) * 10) / 10
      : 0;
  const totalTopicsCount = DSA_TOPICS.length;
  const coveragePercent =
    totalTopicsCount > 0 ? Math.round((coveredTopicsCount / totalTopicsCount) * 1000) / 10 : 0;

  const practiced = topics.filter((t) => t.total > 0);
  const strongest = [...practiced].sort((a, b) => b.weightedScore - a.weightedScore).slice(0, 5);
  const weakest = [...topics]
    .sort((a, b) => a.weightedScore - b.weightedScore || b.importanceWeight - a.importanceWeight)
    .slice(0, 5);

  return {
    topics,
    strongest,
    weakest,
    overallReadinessPercent,
    coveredTopicsCount,
    totalTopicsCount,
    coveragePercent,
    tierCounts,
    config: cfg,
  };
}

export const DEFAULT_SPECIALIZED_TRACKS_CONFIG = {
  database: {
    readinessLabel: 'SQL & Query Readiness',
    totalAvailable: 323,
    difficultyWeights: { Easy: 1, Medium: 3, Hard: 5 },
    targetPoints: 100,
    tiers: [
      { level: 'Hero', minTotal: 45, minPoints: 85, minMedium: 20, minHard: 10, minHardRatio: 0.15 },
      { level: 'Master', minTotal: 30, minPoints: 65, minMedium: 15, minHard: 5, minHardRatio: 0.12 },
      { level: 'Proficient', minTotal: 18, minPoints: 40, minMedium: 8, minHard: 2, minHardRatio: 0.08 },
      { level: 'Developing', minTotal: 8, minPoints: 15, minMedium: 3, minHard: 0, minHardRatio: 0 },
      { level: 'Beginner', minTotal: 1, minPoints: 0, minMedium: 0, minHard: 0, minHardRatio: 0 },
    ],
  },
  'bash-shell': {
    readinessLabel: 'Shell Scripting Readiness',
    totalAvailable: 4,
    difficultyWeights: { Easy: 1, Medium: 3, Hard: 5 },
    targetPoints: 8,
    tiers: [
      { level: 'Hero', minTotal: 4, minPoints: 8, minMedium: 2, minHard: 0, minHardRatio: 0 },
      { level: 'Master', minTotal: 4, minPoints: 6, minMedium: 1, minHard: 0, minHardRatio: 0 },
      { level: 'Proficient', minTotal: 3, minPoints: 5, minMedium: 1, minHard: 0, minHardRatio: 0 },
      { level: 'Developing', minTotal: 2, minPoints: 2, minMedium: 0, minHard: 0, minHardRatio: 0 },
      { level: 'Beginner', minTotal: 1, minPoints: 0, minMedium: 0, minHard: 0, minHardRatio: 0 },
    ],
  },
  javascript: {
    readinessLabel: 'JavaScript Runtime Readiness',
    totalAvailable: 67,
    difficultyWeights: { Easy: 1, Medium: 3, Hard: 5 },
    targetPoints: 65,
    tiers: [
      { level: 'Hero', minTotal: 35, minPoints: 65, minMedium: 18, minHard: 3, minHardRatio: 0.08 },
      { level: 'Master', minTotal: 24, minPoints: 45, minMedium: 12, minHard: 2, minHardRatio: 0.07 },
      { level: 'Proficient', minTotal: 14, minPoints: 24, minMedium: 6, minHard: 1, minHardRatio: 0.05 },
      { level: 'Developing', minTotal: 6, minPoints: 10, minMedium: 2, minHard: 0, minHardRatio: 0 },
      { level: 'Beginner', minTotal: 1, minPoints: 0, minMedium: 0, minHard: 0, minHardRatio: 0 },
    ],
  },
};

/**
 * Computes individual mastery and readiness metrics for Database, Bash / Shell, and JavaScript
 * completely independent from the 29-topic DSA Mastery block.
 */
export function computeSpecializedTracksMastery(submissions = [], customTrackConfigs = {}) {
  const uniqueMap = buildUniqueProblemsMap(submissions);
  const trackById = new Map(
    SPECIALIZED_TRACKS.map((track) => {
      const defaults = DEFAULT_SPECIALIZED_TRACKS_CONFIG[track.id];
      const override = customTrackConfigs[track.id] || {};
      const cfg = {
        readinessLabel: override.readinessLabel || defaults.readinessLabel,
        totalAvailable: override.totalAvailable ?? defaults.totalAvailable ?? track.totalAvailable ?? 0,
        difficultyWeights: {
          ...defaults.difficultyWeights,
          ...(override.difficultyWeights || {}),
        },
        targetPoints: override.targetPoints ?? defaults.targetPoints,
        tiers: Array.isArray(override.tiers) ? override.tiers : defaults.tiers,
      };
      return [
        track.id,
        {
          ...track,
          ...cfg,
          easy: 0,
          medium: 0,
          hard: 0,
          total: 0,
          weightedScore: 0,
        },
      ];
    })
  );

  for (const problem of uniqueMap.values()) {
    const entry = trackById.get(problem.primaryTopicId);
    if (!entry) continue;
    entry.total += 1;
    if (problem.difficulty === 'Easy') {
      entry.easy += 1;
      entry.weightedScore += entry.difficultyWeights.Easy;
    } else if (problem.difficulty === 'Medium') {
      entry.medium += 1;
      entry.weightedScore += entry.difficultyWeights.Medium;
    } else {
      entry.hard += 1;
      entry.weightedScore += entry.difficultyWeights.Hard;
    }
  }

  let totalSolved = 0;
  let coveredTracksCount = 0;
  let readinessSum = 0;

  const tracks = SPECIALIZED_TRACKS.map((t) => {
    const entry = trackById.get(t.id);
    const readinessPercent = Math.min(
      100,
      Math.round((entry.weightedScore / Math.max(1, entry.targetPoints)) * 100)
    );
    const matchedTier = entry.tiers.find((tier) => meetsTier(entry, tier));
    const masteryLevel = matchedTier ? matchedTier.level : 'Unexplored';

    const easyPercent = entry.total > 0 ? Math.round((entry.easy / entry.total) * 1000) / 10 : 0;
    const mediumPercent =
      entry.total > 0 ? Math.round((entry.medium / entry.total) * 1000) / 10 : 0;
    const hardPercent = entry.total > 0 ? Math.round((entry.hard / entry.total) * 1000) / 10 : 0;
    const hardRatio = entry.total > 0 ? entry.hard / entry.total : 0;
    const hardRatioPercent = Math.round(hardRatio * 1000) / 10;

    totalSolved += entry.total;
    if (entry.total > 0) coveredTracksCount += 1;
    readinessSum += readinessPercent;

    const poolCoveragePercent =
      entry.totalAvailable > 0
        ? Math.min(100, Math.round((entry.total / entry.totalAvailable) * 1000) / 10)
        : 0;

    return {
      ...entry,
      easyPercent,
      mediumPercent,
      hardPercent,
      hardRatio,
      hardRatioPercent,
      poolCoveragePercent,
      readinessPercent,
      masteryPercent: readinessPercent,
      masteryLevel,
      nextTier: computeNextTierInfo(entry, entry.tiers, entry.difficultyWeights),
    };
  });

  return {
    tracks,
    totalSolved,
    coveredTracksCount,
    totalTracksCount: tracks.length,
    overallTrackReadinessPercent:
      tracks.length > 0 ? Math.round((readinessSum / tracks.length) * 10) / 10 : 0,
  };
}

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const SHORT_DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function groupSubmissionsByDate(submissions = []) {
  const dailyMap = new Map();
  for (const sub of submissions) {
    if (sub.syncStatus && sub.syncStatus !== 'synced') continue;
    const rawDate = sub.submittedAt || sub.syncedAt;
    if (!rawDate) continue;
    const d = new Date(rawDate);
    if (Number.isNaN(d.getTime())) continue;
    const key = toLocalDateKey(d);
    if (!dailyMap.has(key)) dailyMap.set(key, new Map());

    const problemKey = (sub.slug || sub.title || String(sub.number || sub.id || '')).toLowerCase();
    if (!problemKey) continue;

    const dayProblems = dailyMap.get(key);
    const lang = sub.languageLabel || sub.language || '';
    const existing = dayProblems.get(problemKey);
    if (!existing) {
      dayProblems.set(problemKey, {
        number: sub.number || '',
        title: sub.title || sub.slug,
        slug: sub.slug,
        difficulty: normalizeDifficulty(sub.difficulty),
        language: lang,
        languages: lang ? [lang] : [],
      });
    } else if (lang && !existing.languages.includes(lang)) {
      existing.languages.push(lang);
      existing.language = existing.languages.join(', ');
    }
  }

  const normalized = new Map();
  for (const [dateKey, probMap] of dailyMap.entries()) {
    normalized.set(dateKey, Array.from(probMap.values()));
  }
  return normalized;
}

/**
 * Builds a daily contribution calendar for the last `days` days (default 182 = 26 weeks),
 * including week columns, month/year headers, and per-day problem metadata.
 */
export function buildContributionCalendar(submissions = [], days = 182, now = new Date()) {
  const dailyMap = groupSubmissionsByDate(submissions);

  const cells = [];
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  for (let offset = days - 1; offset >= 0; offset--) {
    const d = new Date(end);
    d.setDate(end.getDate() - offset);
    const dateKey = toLocalDateKey(d);
    const problems = dailyMap.get(dateKey) || [];
    const count = problems.length;
    cells.push({
      date: dateKey,
      year: d.getFullYear(),
      month: d.getMonth(),
      monthShort: SHORT_MONTHS[d.getMonth()],
      dayOfMonth: d.getDate(),
      dayName: SHORT_DAYS[d.getDay()],
      dayOfWeek: d.getDay(),
      count,
      level: count === 0 ? 0 : count === 1 ? 1 : count <= 3 ? 2 : count <= 5 ? 3 : 4,
      problems,
    });
  }

  // Group into calendar week columns (Sunday-Saturday) so month & day axes align accurately
  const weeks = [];
  let currentWeek = new Array(7).fill(null);
  for (const cell of cells) {
    if (cell.dayOfWeek === 0 && currentWeek.some((c) => c !== null)) {
      weeks.push(currentWeek);
      currentWeek = new Array(7).fill(null);
    }
    currentWeek[cell.dayOfWeek] = cell;
  }
  if (currentWeek.some((c) => c !== null)) {
    weeks.push(currentWeek);
  }

  let lastMonthKey = '';
  const monthLabels = weeks.map((week) => {
    const firstValid = week.find(Boolean);
    if (!firstValid) return '';
    const mKey = `${firstValid.year}-${firstValid.month}`;
    if (mKey !== lastMonthKey) {
      lastMonthKey = mKey;
      return firstValid.month === 0 ? `${firstValid.monthShort} ${firstValid.year}` : firstValid.monthShort;
    }
    return '';
  });

  // Compute streaks from all recorded days
  let currentStreak = 0;
  let longestStreak = 0;
  let running = 0;

  for (const cell of cells) {
    if (cell.count > 0) {
      running += 1;
      if (running > longestStreak) longestStreak = running;
    } else {
      running = 0;
    }
  }

  // Current streak counts backwards from today (or yesterday if today has 0 yet)
  for (let i = cells.length - 1; i >= 0; i--) {
    if (cells[i].count > 0) {
      currentStreak += 1;
    } else if (i === cells.length - 1) {
      continue;
    } else {
      break;
    }
  }

  const activeDays = cells.filter((c) => c.count > 0).length;
  return { cells, weeks, monthLabels, currentStreak, longestStreak, activeDays };
}

/**
 * Builds a full Month & Date calendar view for a given year & month (0-indexed).
 */
export function buildMonthlyCalendar(submissions = [], year, month) {
  const now = new Date();
  const targetYear = Number.isInteger(year) ? year : now.getFullYear();
  const targetMonth = Number.isInteger(month) ? month : now.getMonth();
  const dailyMap = groupSubmissionsByDate(submissions);

  const firstDay = new Date(targetYear, targetMonth, 1);
  const daysInMonth = new Date(targetYear, targetMonth + 1, 0).getDate();
  const startDayOfWeek = firstDay.getDay();
  const todayKey = toLocalDateKey(now);

  const days = [];
  let totalInMonth = 0;

  for (let dayNum = 1; dayNum <= daysInMonth; dayNum++) {
    const d = new Date(targetYear, targetMonth, dayNum);
    const dateKey = toLocalDateKey(d);
    const problems = dailyMap.get(dateKey) || [];
    const count = problems.length;
    totalInMonth += count;
    days.push({
      dateKey,
      dayNumber: dayNum,
      dayOfWeek: d.getDay(),
      dayName: SHORT_DAYS[d.getDay()],
      monthName: MONTH_NAMES[targetMonth],
      year: targetYear,
      count,
      level: count === 0 ? 0 : count === 1 ? 1 : count <= 3 ? 2 : count <= 5 ? 3 : 4,
      isToday: dateKey === todayKey,
      problems,
    });
  }

  return {
    year: targetYear,
    month: targetMonth,
    monthName: MONTH_NAMES[targetMonth],
    daysInMonth,
    startDayOfWeek,
    totalInMonth,
    days,
  };
}

function toLocalDateKey(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseNumericMetric(raw) {
  if (raw == null) return null;
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  const match = String(raw).match(/[\d.]+/);
  return match ? Number.parseFloat(match[0]) : null;
}

export function computePerformanceMetrics(submissions = []) {
  const valid = submissions
    .filter((s) => (!s.syncStatus || s.syncStatus === 'synced') && (s.runtime || s.memory))
    .map((s) => ({
      id: s.submissionId || s.id,
      slug: s.slug,
      title: s.title,
      number: s.number,
      language: s.languageLabel || s.language,
      runtimeMs: parseNumericMetric(s.runtime),
      runtimePercentile: s.runtimePercentile ?? null,
      memoryMb: parseNumericMetric(s.memory),
      memoryPercentile: s.memoryPercentile ?? null,
      syncedAt: s.syncedAt || s.submittedAt,
    }));

  const runtimeBeatVals = valid.map((v) => v.runtimePercentile).filter((v) => v != null);
  const memoryBeatVals = valid.map((v) => v.memoryPercentile).filter((v) => v != null);

  const avgRuntimeBeat =
    runtimeBeatVals.length > 0
      ? Number((runtimeBeatVals.reduce((a, b) => a + b, 0) / runtimeBeatVals.length).toFixed(1))
      : null;
  const avgMemoryBeat =
    memoryBeatVals.length > 0
      ? Number((memoryBeatVals.reduce((a, b) => a + b, 0) / memoryBeatVals.length).toFixed(1))
      : null;

  return {
    entries: valid.slice(-30).reverse(),
    avgRuntimeBeat,
    avgMemoryBeat,
    measuredCount: valid.length,
  };
}

export function buildRevisionList(submissions = [], revisions = {}, now = new Date()) {
  const uniqueMap = buildUniqueProblemsMap(submissions);
  const nowMs = now.getTime();
  const items = [];

  for (const problem of uniqueMap.values()) {
    const rev = revisions[problem.slug] || null;
    if (!rev || !rev.flagged) continue;
    const nextMs = rev.nextReviewAt ? new Date(rev.nextReviewAt).getTime() : 0;
    items.push({
      ...problem,
      flagged: true,
      notes: rev.notes || '',
      reviewCount: rev.reviewCount || 0,
      lastReviewedAt: rev.lastReviewedAt || null,
      nextReviewAt: rev.nextReviewAt || null,
      isDue: !nextMs || nextMs <= nowMs,
    });
  }

  return items.sort((a, b) => Number(b.isDue) - Number(a.isDue));
}

/**
 * Groups problems chronologically by local date (Today, Yesterday, or formatted date).
 */
export function groupProblemsByDate(problems = [], now = new Date()) {
  const todayKey = toLocalDateKey(now);
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  const yesterdayKey = toLocalDateKey(yesterday);

  const sorted = [...problems].sort(
    (a, b) => new Date(b.latestAt || 0).getTime() - new Date(a.latestAt || 0).getTime()
  );

  const groupsMap = new Map();
  for (const problem of sorted) {
    const d = new Date(problem.latestAt || 0);
    const valid = !Number.isNaN(d.getTime()) && d.getTime() > 0;
    const dateKey = valid ? toLocalDateKey(d) : 'unknown';

    if (!groupsMap.has(dateKey)) {
      let label = 'Unknown Date';
      let dateSubtitle = '';
      if (valid) {
        const formatted = `${SHORT_DAYS[d.getDay()]}, ${SHORT_MONTHS[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;
        if (dateKey === todayKey) {
          label = 'Today';
          dateSubtitle = formatted;
        } else if (dateKey === yesterdayKey) {
          label = 'Yesterday';
          dateSubtitle = formatted;
        } else {
          label = formatted;
        }
      }
      groupsMap.set(dateKey, {
        dateKey,
        label,
        dateSubtitle,
        items: [],
      });
    }
    groupsMap.get(dateKey).items.push(problem);
  }

  return Array.from(groupsMap.values());
}

/**
 * Computes weekly solved velocity (unique problems per week) over the last `weeksCount` weeks.
 */
export function computeWeeklyVelocity(submissions = [], weeksCount = 8, now = new Date()) {
  const dailyMap = groupSubmissionsByDate(submissions);
  const currentDay = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const currentWeekStart = new Date(currentDay);
  currentWeekStart.setDate(currentDay.getDate() - currentDay.getDay());

  const weeks = [];
  for (let w = weeksCount - 1; w >= 0; w--) {
    const start = new Date(currentWeekStart);
    start.setDate(currentWeekStart.getDate() - w * 7);
    const seenSlugs = new Set();
    let easy = 0;
    let medium = 0;
    let hard = 0;

    for (let dOffset = 0; dOffset < 7; dOffset++) {
      const d = new Date(start);
      d.setDate(start.getDate() + dOffset);
      const dayItems = dailyMap.get(toLocalDateKey(d)) || [];
      for (const item of dayItems) {
        const key = (item.slug || item.title || '').toLowerCase();
        if (!key || seenSlugs.has(key)) continue;
        seenSlugs.add(key);
        if (item.difficulty === 'Easy') easy += 1;
        else if (item.difficulty === 'Hard') hard += 1;
        else medium += 1;
      }
    }

    const label = `${SHORT_MONTHS[start.getMonth()]} ${start.getDate()}`;
    weeks.push({
      weekStart: toLocalDateKey(start),
      label,
      count: seenSlugs.size,
      easy,
      medium,
      hard,
    });
  }

  const totalInWindow = weeks.reduce((acc, w) => acc + w.count, 0);
  const currentWeekCount = weeks.length ? weeks[weeks.length - 1].count : 0;
  const previousWeekCount = weeks.length > 1 ? weeks[weeks.length - 2].count : 0;

  return {
    weeks,
    totalInWindow,
    currentWeekCount,
    previousWeekCount,
    delta: currentWeekCount - previousWeekCount,
  };
}

const STREAK_MILESTONES = [3, 7, 14, 30, 50, 100, 180, 365];

const ROMAN_TIERS = ['0', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII'];

function evaluateTieredMilestone({
  id,
  title,
  current,
  tiers,
  describeNext,
  describeMaxed,
}) {
  const maxTier = tiers.length;
  let tierLevel = 0;
  for (const t of tiers) {
    if (current >= t) tierLevel += 1;
    else break;
  }
  const maxed = tierLevel >= maxTier;
  const nextTarget = maxed ? tiers[maxTier - 1] : tiers[tierLevel];
  const progressPercent = maxed
    ? 100
    : Math.min(100, Math.round((current / Math.max(1, nextTarget)) * 100));

  return {
    id,
    title,
    description: maxed ? describeMaxed(nextTarget) : describeNext(nextTarget),
    unlocked: tierLevel > 0,
    maxed,
    tierLevel,
    maxTier,
    tierLabel: maxed ? 'Maxed' : tierLevel > 0 ? `Tier ${ROMAN_TIERS[tierLevel] || tierLevel}` : 'Locked',
    current,
    target: nextTarget,
    progressPercent,
  };
}

function countWeeksHittingTarget(submissions = [], weeklyTarget = 7) {
  const dailyMap = groupSubmissionsByDate(submissions);
  const weekTotals = new Map();
  for (const [dateKey, problems] of dailyMap.entries()) {
    const parts = dateKey.split('-').map(Number);
    if (parts.length !== 3) continue;
    const d = new Date(parts[0], parts[1] - 1, parts[2]);
    const weekStart = new Date(d);
    weekStart.setDate(d.getDate() - d.getDay());
    const wkKey = toLocalDateKey(weekStart);
    if (!weekTotals.has(wkKey)) weekTotals.set(wkKey, new Set());
    const set = weekTotals.get(wkKey);
    for (const p of problems) {
      const slug = (p.slug || p.title || '').toLowerCase();
      if (slug) set.add(slug);
    }
  }
  let count = 0;
  for (const set of weekTotals.values()) {
    if (set.size >= weeklyTarget) count += 1;
  }
  return count;
}

/**
 * Computes daily/weekly solve targets, streak protection state, recommended next focus,
 * and multi-tier unlockable engagement milestones so progression never stalls.
 */
export function computeEngagementProgress({
  submissions = [],
  settings = {},
  overview = null,
  mastery = null,
  calendar = null,
  velocity = null,
  revisions = {},
  now = new Date(),
} = {}) {
  const ov = overview || computeOverviewStats(submissions);
  const mast = mastery || computeTopicMastery(submissions);
  const cal = calendar || buildContributionCalendar(submissions, 182, now);
  const vel = velocity || computeWeeklyVelocity(submissions, 8, now);

  const dailyTarget = Math.max(1, Math.min(50, Number(settings.dailyTarget) || 1));
  const weeklyTarget = Math.max(1, Math.min(200, Number(settings.weeklyTarget) || 7));
  const weeklyMediumHardTarget = Math.max(
    0,
    Math.min(100, settings.weeklyMediumHardTarget != null ? Number(settings.weeklyMediumHardTarget) : 3)
  );

  const todayCell = cal.cells?.[cal.cells.length - 1];
  const todaySolved = todayCell?.count || 0;
  const dailyPercent = Math.min(100, Math.round((todaySolved / dailyTarget) * 100));
  const dailyRemaining = Math.max(0, dailyTarget - todaySolved);
  const dailyComplete = todaySolved >= dailyTarget;

  const currentWeek = vel.weeks?.[vel.weeks.length - 1] || { count: 0, medium: 0, hard: 0 };
  const weekSolved = currentWeek.count || 0;
  const weeklyPercent = Math.min(100, Math.round((weekSolved / weeklyTarget) * 100));
  const weeklyRemaining = Math.max(0, weeklyTarget - weekSolved);
  const weeklyComplete = weekSolved >= weeklyTarget;

  const weekMediumHardSolved = (currentWeek.medium || 0) + (currentWeek.hard || 0);
  const weeklyMediumHardPercent =
    weeklyMediumHardTarget > 0
      ? Math.min(100, Math.round((weekMediumHardSolved / weeklyMediumHardTarget) * 100))
      : 100;
  const weeklyMediumHardRemaining = Math.max(0, weeklyMediumHardTarget - weekMediumHardSolved);
  const weeklyMediumHardComplete = weekMediumHardSolved >= weeklyMediumHardTarget;

  const allTargetsComplete = dailyComplete && weeklyComplete && weeklyMediumHardComplete;

  // Live remaining time for current day (until local midnight) and current week (Sun-Sat)
  const endOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
  const msLeftToday = Math.max(0, endOfDay.getTime() - now.getTime());
  const hoursLeftToday = Math.floor(msLeftToday / 3600000);
  const minutesLeftToday = Math.floor((msLeftToday % 3600000) / 60000);
  const dayTimeLeftLabel =
    hoursLeftToday > 0 ? `${hoursLeftToday}h ${minutesLeftToday}m left today` : `${minutesLeftToday}m left today`;

  const daysUntilSaturday = 6 - now.getDay();
  const endOfWeek = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() + daysUntilSaturday,
    23,
    59,
    59,
    999
  );
  const msLeftInWeek = Math.max(0, endOfWeek.getTime() - now.getTime());
  const daysLeftInWeek = Math.floor(msLeftInWeek / 86400000);
  const hoursLeftInWeek = Math.floor((msLeftInWeek % 86400000) / 3600000);
  const weekTimeLeftLabel =
    daysLeftInWeek > 0
      ? `${daysLeftInWeek}d ${hoursLeftInWeek}h left in week`
      : `${hoursLeftInWeek}h ${minutesLeftToday}m left in week`;
  const activeWeekDaysLeft = daysLeftInWeek + 1;
  const requiredDailyPaceForWeekly =
    weeklyRemaining > 0 ? Math.ceil(weeklyRemaining / Math.max(1, activeWeekDaysLeft)) : 0;

  const currentStreak = cal.currentStreak || 0;
  const longestStreak = cal.longestStreak || 0;
  const streakAtRisk = currentStreak > 0 && todaySolved === 0;
  const nextStreakMilestone =
    STREAK_MILESTONES.find((m) => m > currentStreak) || currentStreak + 30;
  const daysToStreakMilestone = Math.max(0, nextStreakMilestone - currentStreak);

  // Recommend highest-impact next action (due revision, closest/critical topic gap, or mastery upkeep)
  const revItems = buildRevisionList(submissions, revisions, now);
  const dueRevisions = revItems.filter((r) => r.isDue);

  const importanceRank = { Critical: 3, High: 2, Medium: 1 };
  const candidateTopics = (mast.topics || [])
    .filter((t) => t.nextTier)
    .sort((a, b) => {
      const aStarted = a.total > 0 ? 1 : 0;
      const bStarted = b.total > 0 ? 1 : 0;
      if (aStarted !== bStarted) return bStarted - aStarted;
      const aImp = importanceRank[a.importance] || 1;
      const bImp = importanceRank[b.importance] || 1;
      if (aImp !== bImp) return bImp - aImp;
      const aGap = a.nextTier?.remaining?.total ?? 99;
      const bGap = b.nextTier?.remaining?.total ?? 99;
      return aGap - bGap;
    });

  const focusTopic = candidateTopics[0] || null;
  let recommendedTarget = null;
  if (dueRevisions.length > 0 && todaySolved > 0) {
    recommendedTarget = {
      type: 'revision',
      title: `Review ${dueRevisions.length} due problem(s)`,
      subtitle: `Spaced repetition keeps retention sharp (${dueRevisions[0].title})`,
      slug: dueRevisions[0].slug,
    };
  } else if (focusTopic && focusTopic.nextTier) {
    const rem = focusTopic.nextTier.remaining;
    const parts = [];
    if (rem.hard > 0) parts.push(`${rem.hard} Hard`);
    if (rem.medium > 0) parts.push(`${rem.medium} Medium`);
    if (rem.easy > 0) parts.push(`${rem.easy} Easy`);
    const gapText = parts.length > 0 ? parts.join(' + ') : `${Math.max(1, rem.total)} problem(s)`;
    recommendedTarget = {
      type: 'topic',
      topicId: focusTopic.id,
      topicLabel: focusTopic.label,
      importance: focusTopic.importance,
      nextLevel: focusTopic.nextTier.level,
      title: `${focusTopic.label} → ${focusTopic.nextTier.level}`,
      subtitle: `Solve ${gapText} to unlock ${focusTopic.nextTier.level} tier`,
    };
  } else {
    recommendedTarget = {
      type: 'mastered',
      title: 'All 29 DSA Categories at Hero Tier!',
      subtitle:
        dueRevisions.length > 0
          ? `${dueRevisions.length} spaced review(s) ready — or explore Database / JS tracks.`
          : 'Maintain your daily streak, tackle Hard problems, or explore Specialized Tracks.',
    };
  }

  const languageCount = Object.keys(ov.byLanguage || {}).length;
  const masterOrHeroCount = (mast.tierCounts?.Master || 0) + (mast.tierCounts?.Hero || 0);
  const heroCount = mast.tierCounts?.Hero || 0;
  const weeksHitCount = countWeeksHittingTarget(submissions, weeklyTarget);
  const totalReviewsCompleted = Object.values(revisions || {}).reduce(
    (sum, r) => sum + (Number(r?.reviewCount) || 0),
    0
  );

  const milestones = [
    evaluateTieredMilestone({
      id: 'first-solve',
      title: 'Problem Volume',
      current: ov.totalSolved || 0,
      tiers: [1, 25, 50, 100, 250, 500, 1000],
      describeNext: (t) => `Solve ${t} unique LeetCode problem${t === 1 ? '' : 's'}`,
      describeMaxed: (t) => `Grandmaster volume achieved (${t}+ unique solved)!`,
    }),
    evaluateTieredMilestone({
      id: 'weekly-goal',
      title: 'Weekly Pace',
      current: weeksHitCount,
      tiers: [1, 2, 4, 8, 12, 26, 52],
      describeNext: (t) => `Hit your ${weeklyTarget}/wk target in ${t} week${t === 1 ? '' : 's'}`,
      describeMaxed: (t) => `Full year of weekly targets conquered (${t}+ weeks)!`,
    }),
    evaluateTieredMilestone({
      id: 'streak-ladder',
      title: 'Streak Builder',
      current: longestStreak,
      tiers: [3, 7, 14, 30, 60, 100, 180, 365],
      describeNext: (t) => `Reach a ${t}-day solving streak`,
      describeMaxed: (t) => `365+ day unbroken consistency legend (${t}d)!`,
    }),
    evaluateTieredMilestone({
      id: 'topic-explorer',
      title: 'DSA Explorer',
      current: mast.coveredTopicsCount || 0,
      tiers: [5, 10, 15, 22, 29],
      describeNext: (t) => `Practice ${t} of the 29 DSA categories`,
      describeMaxed: () => 'All 29 DSA categories explored!',
    }),
    evaluateTieredMilestone({
      id: 'hard-hitter',
      title: 'Hard Hitter',
      current: ov.hard || 0,
      tiers: [1, 5, 10, 25, 50, 100, 200],
      describeNext: (t) => `Solve ${t} Hard problem${t === 1 ? '' : 's'}`,
      describeMaxed: (t) => `Hard problem powerhouse (${t}+ Hard solved)!`,
    }),
    evaluateTieredMilestone({
      id: 'polyglot',
      title: 'Polyglot Coder',
      current: languageCount,
      tiers: [2, 3, 5, 7],
      describeNext: (t) => `Sync accepted solutions in ${t} languages`,
      describeMaxed: (t) => `Polyglot master across ${t}+ languages!`,
    }),
    evaluateTieredMilestone({
      id: 'category-master',
      title: 'Category Master',
      current: masterOrHeroCount,
      tiers: [1, 3, 5, 10, 20, 29],
      describeNext: (t) => `Reach Master/Hero tier in ${t} DSA topic${t === 1 ? '' : 's'}`,
      describeMaxed: () => 'Mastered all 29 DSA categories!',
    }),
    evaluateTieredMilestone({
      id: 'heroic-depth',
      title: 'Heroic Depth',
      current: heroCount,
      tiers: [1, 3, 5, 10, 20, 29],
      describeNext: (t) => `Reach Hero tier in ${t} DSA topic${t === 1 ? '' : 's'}`,
      describeMaxed: () => 'All 29 DSA categories at Hero tier!',
    }),
    evaluateTieredMilestone({
      id: 'spaced-reviewer',
      title: 'Retention Master',
      current: totalReviewsCompleted,
      tiers: [1, 5, 15, 30, 60, 120],
      describeNext: (t) => `Complete ${t} spaced-repetition review${t === 1 ? '' : 's'}`,
      describeMaxed: (t) => `Spaced-repetition veteran (${t}+ reviews)!`,
    }),
  ];

  const unlockedTiersCount = milestones.reduce((sum, m) => sum + m.tierLevel, 0);
  const totalTiersCount = milestones.reduce((sum, m) => sum + m.maxTier, 0);
  const allMilestonesMaxed = totalTiersCount > 0 && unlockedTiersCount >= totalTiersCount;
  const tierRatio = totalTiersCount > 0 ? unlockedTiersCount / totalTiersCount : 0;
  const rankTitle = allMilestonesMaxed
    ? 'Grandmaster Legend'
    : tierRatio >= 0.75
      ? 'Grandmaster'
      : tierRatio >= 0.5
        ? 'Veteran'
        : tierRatio >= 0.25
          ? 'Challenger'
          : unlockedTiersCount > 0
            ? 'Builder'
            : 'Initiate';

  return {
    dailyTarget,
    todaySolved,
    dailyPercent,
    dailyRemaining,
    dailyComplete,
    weeklyTarget,
    weekSolved,
    weeklyPercent,
    weeklyRemaining,
    weeklyComplete,
    weeklyMediumHardTarget,
    weekMediumHardSolved,
    weeklyMediumHardPercent,
    weeklyMediumHardRemaining,
    weeklyMediumHardComplete,
    allTargetsComplete,
    hoursLeftToday,
    minutesLeftToday,
    dayTimeLeftLabel,
    daysLeftInWeek,
    hoursLeftInWeek,
    weekTimeLeftLabel,
    activeWeekDaysLeft,
    requiredDailyPaceForWeekly,
    currentStreak,
    longestStreak,
    streakAtRisk,
    nextStreakMilestone,
    daysToStreakMilestone,
    dueRevisionsCount: dueRevisions.length,
    recommendedTarget,
    milestones,
    unlockedCount: milestones.filter((m) => m.unlocked).length,
    totalMilestones: milestones.length,
    unlockedTiersCount,
    totalTiersCount,
    allMilestonesMaxed,
    rankTitle,
  };
}
