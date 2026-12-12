/**
 * Core domain constants for LeetCode AutoSync.
 * Defines all 29 DSA categories, 3 difficulty levels, supported languages, and default settings.
 */

export const DIFFICULTIES = ['Easy', 'Medium', 'Hard'];

/**
 * Complete 29 DSA categories from the Master Plan.
 * `folderName` avoids '/' so folder paths never nest unintentionally.
 */
export const DSA_TOPICS = [
  { id: 'arrays', label: 'Arrays', folderName: 'Arrays', slug: 'arrays', group: 'Foundations' },
  { id: 'strings', label: 'Strings', folderName: 'Strings', slug: 'strings', group: 'Foundations' },
  { id: 'hashing', label: 'Hashing', folderName: 'Hashing', slug: 'hashing', group: 'Foundations' },
  { id: 'two-pointers', label: 'Two Pointers', folderName: 'Two Pointers', slug: 'two-pointers', group: 'Linear Techniques' },
  { id: 'sliding-window', label: 'Sliding Window', folderName: 'Sliding Window', slug: 'sliding-window', group: 'Linear Techniques' },
  { id: 'prefix-sum', label: 'Prefix Sum', folderName: 'Prefix Sum', slug: 'prefix-sum', group: 'Linear Techniques' },
  { id: 'sorting', label: 'Sorting', folderName: 'Sorting', slug: 'sorting', group: 'Linear Techniques' },
  { id: 'binary-search', label: 'Binary Search', folderName: 'Binary Search', slug: 'binary-search', group: 'Linear Techniques' },
  { id: 'linked-list', label: 'Linked List', folderName: 'Linked List', slug: 'linked-list', group: 'Linear Structures' },
  { id: 'stack', label: 'Stack', folderName: 'Stack', slug: 'stack', group: 'Linear Structures' },
  { id: 'queue', label: 'Queue', folderName: 'Queue', slug: 'queue', group: 'Linear Structures' },
  { id: 'monotonic-stack', label: 'Monotonic Stack', folderName: 'Monotonic Stack', slug: 'monotonic-stack', group: 'Linear Structures' },
  { id: 'heap-priority-queue', label: 'Heap / Priority Queue', folderName: 'Heap and Priority Queue', slug: 'heap-priority-queue', group: 'Trees & Heaps' },
  { id: 'recursion', label: 'Recursion', folderName: 'Recursion', slug: 'recursion', group: 'Recursion & Search' },
  { id: 'backtracking', label: 'Backtracking', folderName: 'Backtracking', slug: 'backtracking', group: 'Recursion & Search' },
  { id: 'trees', label: 'Trees', folderName: 'Trees', slug: 'trees', group: 'Trees & Heaps' },
  { id: 'binary-search-trees', label: 'Binary Search Trees', folderName: 'Binary Search Trees', slug: 'binary-search-trees', group: 'Trees & Heaps' },
  { id: 'trie', label: 'Trie', folderName: 'Trie', slug: 'trie', group: 'Trees & Heaps' },
  { id: 'graphs', label: 'Graphs', folderName: 'Graphs', slug: 'graphs', group: 'Graphs' },
  { id: 'bfs-and-dfs', label: 'BFS and DFS', folderName: 'BFS and DFS', slug: 'bfs-and-dfs', group: 'Graphs' },
  { id: 'topological-sorting', label: 'Topological Sorting', folderName: 'Topological Sorting', slug: 'topological-sorting', group: 'Graphs' },
  { id: 'union-find-dsu', label: 'Union Find / DSU', folderName: 'Union Find (DSU)', slug: 'union-find-dsu', group: 'Graphs' },
  { id: 'greedy', label: 'Greedy', folderName: 'Greedy', slug: 'greedy', group: 'Optimization' },
  { id: 'dynamic-programming', label: 'Dynamic Programming', folderName: 'Dynamic Programming', slug: 'dynamic-programming', group: 'Optimization' },
  { id: 'bit-manipulation', label: 'Bit Manipulation', folderName: 'Bit Manipulation', slug: 'bit-manipulation', group: 'Math & Bits' },
  { id: 'math-and-number-theory', label: 'Math and Number Theory', folderName: 'Math and Number Theory', slug: 'math-and-number-theory', group: 'Math & Bits' },
  { id: 'intervals', label: 'Intervals', folderName: 'Intervals', slug: 'intervals', group: 'Specialized' },
  { id: 'matrix', label: 'Matrix', folderName: 'Matrix', slug: 'matrix', group: 'Specialized' },
  { id: 'design-data-structures', label: 'Design Data Structures', folderName: 'Design Data Structures', slug: 'design-data-structures', group: 'Specialized' },
];

export const DSA_TOPIC_BY_ID = Object.fromEntries(DSA_TOPICS.map((t) => [t.id, t]));
export const DSA_TOPIC_BY_LABEL = Object.fromEntries(DSA_TOPICS.map((t) => [t.label.toLowerCase(), t]));

/**
 * Separate non-DSA LeetCode tracks (Database, Bash / Shell, JavaScript).
 * Tracked independently from the 29 DSA categories.
 */
export const SPECIALIZED_TRACKS = [
  {
    id: 'database',
    label: 'Database',
    folderName: 'Database',
    slug: 'database',
    group: 'Specialized Track',
    totalAvailable: 323,
    skillsFocus: 'SQL Joins · Aggregations · Window Functions · CTEs',
  },
  {
    id: 'bash-shell',
    label: 'Bash / Shell',
    folderName: 'Bash and Shell',
    slug: 'bash-shell',
    group: 'Specialized Track',
    totalAvailable: 4,
    skillsFocus: 'awk · sed · grep · Shell Pipelines',
  },
  {
    id: 'javascript',
    label: 'JavaScript',
    folderName: 'JavaScript',
    slug: 'javascript',
    group: 'Specialized Track',
    totalAvailable: 67,
    skillsFocus: 'Closures · Promises & Async · Prototypes · Array Transforms',
  },
];

export const ALL_TOPICS = [...DSA_TOPICS, ...SPECIALIZED_TRACKS];
export const ALL_TOPIC_BY_ID = Object.fromEntries(ALL_TOPICS.map((t) => [t.id, t]));
export const ALL_TOPIC_BY_LABEL = Object.fromEntries(ALL_TOPICS.map((t) => [t.label.toLowerCase(), t]));

export const LANGUAGES = {
  cpp: { label: 'C++', ext: 'cpp', comment: '//' },
  'c++': { label: 'C++', ext: 'cpp', comment: '//' },
  java: { label: 'Java', ext: 'java', comment: '//' },
  python: { label: 'Python', ext: 'py', comment: '#' },
  python3: { label: 'Python3', ext: 'py', comment: '#' },
  c: { label: 'C', ext: 'c', comment: '//' },
  csharp: { label: 'C#', ext: 'cs', comment: '//' },
  'c#': { label: 'C#', ext: 'cs', comment: '//' },
  javascript: { label: 'JavaScript', ext: 'js', comment: '//' },
  typescript: { label: 'TypeScript', ext: 'ts', comment: '//' },
  php: { label: 'PHP', ext: 'php', comment: '//' },
  swift: { label: 'Swift', ext: 'swift', comment: '//' },
  kotlin: { label: 'Kotlin', ext: 'kt', comment: '//' },
  dart: { label: 'Dart', ext: 'dart', comment: '//' },
  golang: { label: 'Go', ext: 'go', comment: '//' },
  go: { label: 'Go', ext: 'go', comment: '//' },
  ruby: { label: 'Ruby', ext: 'rb', comment: '#' },
  scala: { label: 'Scala', ext: 'scala', comment: '//' },
  rust: { label: 'Rust', ext: 'rs', comment: '//' },
  racket: { label: 'Racket', ext: 'rkt', comment: ';' },
  erlang: { label: 'Erlang', ext: 'erl', comment: '%' },
  elixir: { label: 'Elixir', ext: 'ex', comment: '#' },
  mysql: { label: 'MySQL', ext: 'sql', comment: '--' },
  mssql: { label: 'MS SQL Server', ext: 'sql', comment: '--' },
  oraclesql: { label: 'Oracle', ext: 'sql', comment: '--' },
  postgresql: { label: 'PostgreSQL', ext: 'sql', comment: '--' },
  pythondata: { label: 'Pandas', ext: 'py', comment: '#' },
  bash: { label: 'Bash', ext: 'sh', comment: '#' },
};

export const ACCEPTED_STATUS_CODES = new Set([10]);
export const NON_ACCEPTED_STATUSES = [
  'Wrong Answer',
  'Time Limit Exceeded',
  'Memory Limit Exceeded',
  'Output Limit Exceeded',
  'Runtime Error',
  'Compile Error',
  'Compilation Error',
  'Internal Error',
];

export const STORAGE_KEYS = {
  SETTINGS: 'lc_autosync_settings',
  GITHUB_AUTH: 'lc_autosync_github_auth',
  SUBMISSIONS: 'lc_autosync_submissions',
  PROBLEM_INDEX: 'lc_autosync_problem_index',
  RETRY_QUEUE: 'lc_autosync_retry_queue',
  SYNC_LOGS: 'lc_autosync_sync_logs',
  TOPIC_OVERRIDES: 'lc_autosync_topic_overrides',
  REVISIONS: 'lc_autosync_revisions',
  CURRENT_PROBLEM: 'lc_autosync_current_problem',
};

export const DEFAULT_SETTINGS = {
  autoSync: true,
  syncOnlyAccepted: true,
  folderStyle: 'title', // 'title' -> "Arrays/Easy" | 'kebab' -> "arrays/easy"
  versioningPolicy: 'overwrite', // 'overwrite' | 'versioned' | 'skip-if-language-exists'
  includeHeaderComment: false,
  includeProblemNotes: true,
  updateRepoReadme: true,
  commitMessageTemplate: '[{difficulty}] {number}. {title} ({topic}) - {language}',
  preferredLanguages: [],
  theme: 'dark',
  themePalette: 'emerald',
  showLeetCodeOverlay: true,
  defaultBranch: 'main',
  leetcodeOrigin: 'https://leetcode.com',
  dailyTarget: 1,
  weeklyTarget: 7,
  weeklyMediumHardTarget: 3,
};

export const THEME_PALETTES = [
  {
    id: 'emerald',
    name: 'Emerald Slate',
    tagline: 'Crisp forest green & sky cyan',
    dark: { bg: '#070b14', surface: '#11192b', accent: '#22c55e', secondary: '#38bdf8' },
    light: { bg: '#eef5f1', surface: '#ffffff', accent: '#16a34a', secondary: '#0284c7' },
  },
  {
    id: 'indigo',
    name: 'Midnight Indigo',
    tagline: 'Electric indigo & cyan highlights',
    dark: { bg: '#08091a', surface: '#131735', accent: '#818cf8', secondary: '#22d3ee' },
    light: { bg: '#eef0fb', surface: '#ffffff', accent: '#4f46e5', secondary: '#0891b2' },
  },
  {
    id: 'ocean',
    name: 'Oceanic Teal',
    tagline: 'Deep abyssal teal & aqua glow',
    dark: { bg: '#051118', surface: '#0e222e', accent: '#2dd4bf', secondary: '#38bdf8' },
    light: { bg: '#ebf7f7', surface: '#ffffff', accent: '#0d9488', secondary: '#0284c7' },
  },
  {
    id: 'sunset',
    name: 'Sunset Amber',
    tagline: 'Warm espresso & golden coral',
    dark: { bg: '#130c08', surface: '#241811', accent: '#f59e0b', secondary: '#fb7185' },
    light: { bg: '#fdf5ed', surface: '#ffffff', accent: '#d97706', secondary: '#e11d48' },
  },
  {
    id: 'rose',
    name: 'Rose Quartz',
    tagline: 'Velvet plum & luminous rose',
    dark: { bg: '#140914', surface: '#271329', accent: '#f472b6', secondary: '#a78bfa' },
    light: { bg: '#fcf0f6', surface: '#ffffff', accent: '#db2777', secondary: '#7c3aed' },
  },
];

export const RETRY_ALARM_NAME = 'leetcode-autosync-retry';
export const MAX_SYNC_LOGS = 2000;
export const MAX_HISTORY_VERSIONS_PER_KEY = 10;
