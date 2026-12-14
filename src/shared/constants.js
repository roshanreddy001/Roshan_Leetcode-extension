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
    name: 'Emerald OLED',
    tagline: 'Pure OLED black & vivid emerald neon',
    dark: { bg: '#000000', surface: '#0a120e', accent: '#00e676', secondary: '#00e5ff' },
    light: { bg: '#edf7f2', surface: '#ffffff', accent: '#059669', secondary: '#0284c7' },
  },
  {
    id: 'indigo',
    name: 'Midnight Indigo',
    tagline: 'True OLED black & electric indigo',
    dark: { bg: '#000000', surface: '#0b0d1c', accent: '#818cf8', secondary: '#00e5ff' },
    light: { bg: '#eef0ff', surface: '#ffffff', accent: '#4338ca', secondary: '#0891b2' },
  },
  {
    id: 'ocean',
    name: 'Oceanic Teal',
    tagline: 'True OLED black & luminous aqua',
    dark: { bg: '#000000', surface: '#071318', accent: '#00f5d4', secondary: '#38bdf8' },
    light: { bg: '#eaf8f8', surface: '#ffffff', accent: '#0d9488', secondary: '#0284c7' },
  },
  {
    id: 'sunset',
    name: 'Sunset Amber',
    tagline: 'True OLED black & blazing gold-coral',
    dark: { bg: '#000000', surface: '#140c06', accent: '#ffb703', secondary: '#ff4d6d' },
    light: { bg: '#fff4ea', surface: '#ffffff', accent: '#d97706', secondary: '#e11d48' },
  },
  {
    id: 'rose',
    name: 'Rose Quartz',
    tagline: 'True OLED black & luminous rose',
    dark: { bg: '#000000', surface: '#140812', accent: '#ff4da6', secondary: '#a78bfa' },
    light: { bg: '#fdf0f6', surface: '#ffffff', accent: '#db2777', secondary: '#7c3aed' },
  },
  {
    id: 'nord',
    name: 'Arctic Cyan',
    tagline: 'True OLED black & crisp laser sky',
    dark: { bg: '#000000', surface: '#08121f', accent: '#38bdf8', secondary: '#2dd4bf' },
    light: { bg: '#eef6ff', surface: '#ffffff', accent: '#0284c7', secondary: '#0d9488' },
  },
  {
    id: 'sage',
    name: 'Forest Mint',
    tagline: 'True OLED black & crisp mint green',
    dark: { bg: '#000000', surface: '#08140f', accent: '#10b981', secondary: '#38bdf8' },
    light: { bg: '#ecfaf3', surface: '#ffffff', accent: '#059669', secondary: '#0284c7' },
  },
  {
    id: 'catppuccin',
    name: 'Royal Violet',
    tagline: 'True OLED black & glowing violet',
    dark: { bg: '#000000', surface: '#0f0a1f', accent: '#b366ff', secondary: '#38bdf8' },
    light: { bg: '#f4f0ff', surface: '#ffffff', accent: '#6d28d9', secondary: '#0284c7' },
  },
  {
    id: 'everforest',
    name: 'Jade Lime',
    tagline: 'True OLED black & vibrant lime jade',
    dark: { bg: '#000000', surface: '#09140b', accent: '#4ade80', secondary: '#00e5ff' },
    light: { bg: '#effcf2', surface: '#ffffff', accent: '#15803d', secondary: '#0891b2' },
  },
  {
    id: 'tokyo',
    name: 'Tokyo Electric',
    tagline: 'True OLED black & hyper blue-violet',
    dark: { bg: '#000000', surface: '#090e21', accent: '#3b82f6', secondary: '#c084fc' },
    light: { bg: '#edf3ff', surface: '#ffffff', accent: '#1d4ed8', secondary: '#7c3aed' },
  },
  {
    id: 'gruvbox',
    name: 'Copper Blaze',
    tagline: 'True OLED black & fiery tangerine',
    dark: { bg: '#000000', surface: '#170c06', accent: '#ff7b29', secondary: '#facc15' },
    light: { bg: '#fff5ec', surface: '#ffffff', accent: '#ea580c', secondary: '#ca8a04' },
  },
  {
    id: 'dracula',
    name: 'Neon Orchid',
    tagline: 'True OLED black & bright orchid pink',
    dark: { bg: '#000000', surface: '#11091f', accent: '#c084fc', secondary: '#ff4da6' },
    light: { bg: '#faf2ff', surface: '#ffffff', accent: '#9333ea', secondary: '#db2777' },
  },
  {
    id: 'solarized',
    name: 'Cyber Cyan',
    tagline: 'True OLED black & pure cyber cyan',
    dark: { bg: '#000000', surface: '#05141a', accent: '#00e5ff', secondary: '#3b82f6' },
    light: { bg: '#eafcfe', surface: '#ffffff', accent: '#0891b2', secondary: '#2563eb' },
  },
  {
    id: 'lavender',
    name: 'Amethyst Glow',
    tagline: 'True OLED black & vivid amethyst',
    dark: { bg: '#000000', surface: '#100924', accent: '#9d4edd', secondary: '#ff4da6' },
    light: { bg: '#f4f0ff', surface: '#ffffff', accent: '#6d28d9', secondary: '#db2777' },
  },
  {
    id: 'sand',
    name: 'Crimson Coral',
    tagline: 'True OLED black & sharp ruby coral',
    dark: { bg: '#000000', surface: '#18070c', accent: '#ff4d6d', secondary: '#ffb703' },
    light: { bg: '#fff0f2', surface: '#ffffff', accent: '#e11d48', secondary: '#d97706' },
  },
  {
    id: 'cobalt',
    name: 'Cobalt Azure',
    tagline: 'True OLED black & deep cobalt ice',
    dark: { bg: '#000000', surface: '#061124', accent: '#60a5fa', secondary: '#00e5ff' },
    light: { bg: '#edf5ff', surface: '#ffffff', accent: '#1d4ed8', secondary: '#0891b2' },
  },
  {
    id: 'pine',
    name: 'Aurora Teal',
    tagline: 'True OLED black & aurora emerald',
    dark: { bg: '#000000', surface: '#051412', accent: '#14b8a6', secondary: '#c084fc' },
    light: { bg: '#eefcf9', surface: '#ffffff', accent: '#0f766e', secondary: '#7c3aed' },
  },
  {
    id: 'cherry',
    name: 'Ruby Magenta',
    tagline: 'True OLED black & electric magenta',
    dark: { bg: '#000000', surface: '#170712', accent: '#f43f8e', secondary: '#fb7185' },
    light: { bg: '#fdf0f7', surface: '#ffffff', accent: '#be185d', secondary: '#e11d48' },
  },
  {
    id: 'slate',
    name: 'OLED Pure Monochrome',
    tagline: 'Infinite black & razor-sharp white',
    dark: { bg: '#000000', surface: '#0d0d10', accent: '#ffffff', secondary: '#38bdf8' },
    light: { bg: '#f3f4f6', surface: '#ffffff', accent: '#09090b', secondary: '#2563eb' },
  },
  {
    id: 'amberwood',
    name: 'Solar Gold',
    tagline: 'True OLED black & radiant solar gold',
    dark: { bg: '#000000', surface: '#141004', accent: '#ffd60a', secondary: '#ff7b29' },
    light: { bg: '#fefbe6', surface: '#ffffff', accent: '#b45309', secondary: '#ea580c' },
  },
];

export const RETRY_ALARM_NAME = 'leetcode-autosync-retry';
export const MAX_SYNC_LOGS = 2000;
export const MAX_HISTORY_VERSIONS_PER_KEY = 10;
