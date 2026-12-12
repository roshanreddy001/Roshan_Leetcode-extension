import {
  buildContributionCalendar,
  computeEngagementProgress,
  computeOverviewStats,
  computeSpecializedTracksMastery,
  computeTopicMastery,
} from './analytics.js';
import { getTopicFolderName } from './file-formatter.js';

/**
 * Generates the central GitHub repository README.md featuring:
 * - Progress dashboard (Total, Easy, Medium, Hard)
 * - 29-topic DSA breakdown table
 * - Recent submission history
 */
export function generateRepositoryReadme(submissions = [], settings = {}, repoInfo = {}) {
  const overview = computeOverviewStats(submissions);
  const mastery = computeTopicMastery(submissions);
  const specialized = computeSpecializedTracksMastery(submissions);
  const calendar = buildContributionCalendar(submissions, 182);
  const engagement = computeEngagementProgress({
    submissions,
    settings,
    overview,
    mastery,
    calendar,
  });
  const folderStyle = settings.folderStyle || 'title';
  const repoTitle = repoInfo.fullName || repoInfo.name || 'LeetCode DSA Solutions';

  const recentRows = [...overview.problems]
    .sort((a, b) => new Date(b.latestAt || 0) - new Date(a.latestAt || 0))
    .slice(0, 25)
    .map((p) => {
      const numTitle = p.number ? `${p.number}. ${p.title}` : p.title;
      const fileLink = p.latestFilePath ? `[Solution](${encodeURIPath(p.latestFilePath)})` : '-';
      const langs = p.languages.join(', ');
      const perf = [p.latestRuntime, p.latestMemory].filter(Boolean).join(' / ') || '-';
      return `| [${escapeMd(numTitle)}](${p.url}) | ${p.difficulty} | ${escapeMd(p.primaryTopicLabel)} | ${escapeMd(langs)} | ${escapeMd(perf)} | ${fileLink} |`;
    });

  const topicRows = mastery.topics.map((t) => {
    const folder = getTopicFolderName(t, folderStyle);
    const bar = renderProgressBar(t.masteryPercent);
    return `| [${escapeMd(t.label)}](${encodeURIPath(folder)}) | ${t.easy} | ${t.medium} | ${t.hard} | **${t.total}** | ${t.weightedScore} / ${mastery.config.targetPoints} | ${t.masteryLevel} | ${bar} ${t.masteryPercent}% |`;
  });

  const specializedRows = specialized.tracks.map((t) => {
    const folder = getTopicFolderName(t, folderStyle);
    const bar = renderProgressBar(t.readinessPercent);
    return `| [${escapeMd(t.label)}](${encodeURIPath(folder)}) | ${t.easy} | ${t.medium} | ${t.hard} | **${t.total}** / ${t.totalAvailable} | ${t.weightedScore} / ${t.targetPoints} | ${t.masteryLevel} | ${bar} ${t.readinessPercent}% |`;
  });

  const totalDifficultyBar = renderDifficultyDistribution(overview);

  return `# ${repoTitle}

> Automatically organized by **LeetCode AutoSync** — structured across 29 DSA categories, 3 specialized tracks (\`Database\`, \`Bash / Shell\`, \`JavaScript\`), and 3 difficulty levels (\`Easy\`, \`Medium\`, \`Hard\`).

## Progress Dashboard

| Metric | Value |
| --- | ---: |
| **Total Unique Solved** | **${overview.totalSolved}** |
| Easy | ${overview.easy} |
| Medium | ${overview.medium} |
| Hard | ${overview.hard} |
| **Overall DSA Readiness** | **${mastery.overallReadinessPercent}%** |
| **DSA Topic Coverage** | **${mastery.coveredTopicsCount} / ${mastery.totalTopicsCount}** (${mastery.coveragePercent}%) |
| Current Streak | ${calendar.currentStreak}d (Longest: ${calendar.longestStreak}d) |
| Weekly Target | ${engagement.weekSolved} / ${engagement.weeklyTarget} solved |
| Milestones Unlocked | ${engagement.rankTitle} (${engagement.unlockedTiersCount} / ${engagement.totalTiersCount} tiers) |
| Synced Submissions | ${overview.totalSubmissionsSynced} |

${totalDifficultyBar}

## DSA Topics Breakdown (29 Categories)

| Topic | Easy | Medium | Hard | Total | Points | Tier | Mastery |
| --- | ---: | ---: | ---: | ---: | ---: | --- | --- |
${topicRows.join('\n')}

## Specialized Tracks (Database, Bash / Shell, JavaScript)

| Track | Easy | Medium | Hard | Solved / Pool | Points | Tier | Readiness |
| --- | ---: | ---: | ---: | ---: | ---: | --- | --- |
${specializedRows.join('\n')}

## Recent Submissions

| Problem | Difficulty | Primary Topic | Languages | Performance | File |
| --- | --- | --- | --- | --- | --- |
${recentRows.length > 0 ? recentRows.join('\n') : '| _No accepted submissions synced yet_ | - | - | - | - | - |'}

---

### Repository Metadata & Configuration
- Problem metadata index: [\`.leetcode-autosync/metadata.json\`](.leetcode-autosync/metadata.json)
- Synchronization logs: [\`.leetcode-autosync/sync-logs.json\`](.leetcode-autosync/sync-logs.json)
- Extension configuration guide: [\`CONFIGURATION.md\`](CONFIGURATION.md)
`;
}

export function generateProblemMetadataJson(submissions = []) {
  const overview = computeOverviewStats(submissions);
  const records = overview.problems.map((p) => ({
    number: p.number,
    slug: p.slug,
    title: p.title,
    difficulty: p.difficulty,
    primaryTopic: p.primaryTopicLabel,
    secondaryTopics: p.secondaryTopics,
    languages: p.languages,
    filePath: p.latestFilePath,
    runtime: p.latestRuntime,
    memory: p.latestMemory,
    url: p.url,
    lastSyncedAt: p.latestAt,
    versionsCount: p.versions.length,
  }));

  return JSON.stringify(
    {
      generatedBy: 'LeetCode AutoSync',
      updatedAt: new Date().toISOString(),
      summary: {
        totalSolved: overview.totalSolved,
        easy: overview.easy,
        medium: overview.medium,
        hard: overview.hard,
      },
      problems: records,
    },
    null,
    2
  );
}

/**
 * Generates restorable dashboard state (.leetcode-autosync/state.json) without any secrets/tokens.
 */
export function generateCloudStateJson({
  submissions = [],
  revisions = {},
  topicOverrides = {},
  settings = {},
} = {}) {
  const sanitizedSubmissions = submissions.map((s) => ({
    id: s.id,
    submissionId: s.submissionId || null,
    number: s.number || '',
    slug: s.slug,
    title: s.title,
    difficulty: s.difficulty,
    primaryTopicId: s.primaryTopicId,
    primaryTopicLabel: s.primaryTopicLabel,
    secondaryTopics: s.secondaryTopics || [],
    rawTags: s.rawTags || [],
    language: s.language,
    languageLabel: s.languageLabel,
    codeHash: s.codeHash || null,
    version: s.version || 1,
    duplicateStatus: s.duplicateStatus || 'new-problem',
    filePath: s.filePath || '',
    runtime: s.runtime || null,
    runtimePercentile: s.runtimePercentile ?? null,
    memory: s.memory || null,
    memoryPercentile: s.memoryPercentile ?? null,
    url: s.url || '',
    submittedAt: s.submittedAt || null,
    syncedAt: s.syncedAt || null,
    syncStatus: s.syncStatus || 'synced',
    commitSha: s.commitSha || null,
  }));

  const safeSettings = {
    autoSync: settings.autoSync !== false,
    syncOnlyAccepted: settings.syncOnlyAccepted !== false,
    folderStyle: settings.folderStyle || 'title',
    versioningPolicy: settings.versioningPolicy || 'overwrite',
    includeHeaderComment: Boolean(settings.includeHeaderComment),
    includeProblemNotes: settings.includeProblemNotes !== false,
    updateRepoReadme: settings.updateRepoReadme !== false,
    commitMessageTemplate: settings.commitMessageTemplate,
    theme: settings.theme || 'dark',
    themePalette: settings.themePalette || 'emerald',
    showLeetCodeOverlay: settings.showLeetCodeOverlay !== false,
    defaultBranch: settings.defaultBranch || 'main',
    leetcodeOrigin: settings.leetcodeOrigin || 'https://leetcode.com',
    dailyTarget: settings.dailyTarget ?? 1,
    weeklyTarget: settings.weeklyTarget ?? 7,
    weeklyMediumHardTarget: settings.weeklyMediumHardTarget ?? 3,
  };

  return JSON.stringify(
    {
      schemaVersion: 1,
      generatedBy: 'LeetCode AutoSync',
      updatedAt: new Date().toISOString(),
      submissions: sanitizedSubmissions,
      revisions,
      topicOverrides,
      settings: safeSettings,
    },
    null,
    2
  );
}

export function generateConfigurationDoc(settings = {}) {
  return `# LeetCode AutoSync — Repository Configuration

This repository is managed automatically by **LeetCode AutoSync** (Manifest V3 cross-browser extension).

## Folder Architecture
Every DSA category contains three difficulty subfolders, and each solved problem gets its own folder with a visual \`README.md\` and the exact submitted code file:
\`\`\`text
<Topic>/
├── Easy/
│   └── 0001-two-sum/
│       ├── README.md
│       └── 0001-two-sum.py
├── Medium/
└── Hard/
\`\`\`

## Current Sync Policy
- **Auto-Sync Accepted Solutions**: \`${settings.autoSync !== false}\`
- **Folder Naming Style**: \`${settings.folderStyle || 'title'}\`
- **Versioning Policy**: \`${settings.versioningPolicy || 'overwrite'}\`
- **Commit Message Template**: \`${settings.commitMessageTemplate || '[{difficulty}] {number}. {title} ({topic}) - {language}'}\`
- **Header Metadata Comments**: \`${settings.includeHeaderComment !== false}\`
- **Auto-Update README Dashboard**: \`${settings.updateRepoReadme !== false}\`

## Security Guarantees
- Only accepted LeetCode submissions are synchronized.
- Fine-grained GitHub Personal Access Tokens are stored locally in browser extension storage and never committed to this repository.
`;
}

function renderProgressBar(percent) {
  const filled = Math.round((percent / 100) * 8);
  return '`' + '█'.repeat(filled) + '░'.repeat(8 - filled) + '`';
}

function renderDifficultyDistribution(overview) {
  if (overview.totalSolved === 0) return '_Solve your first problem on LeetCode to populate progress bars._';
  const easyPct = Math.round((overview.easy / overview.totalSolved) * 100);
  const medPct = Math.round((overview.medium / overview.totalSolved) * 100);
  const hardPct = Math.max(0, 100 - easyPct - medPct);
  return `Distribution: **Easy ${easyPct}%** · **Medium ${medPct}%** · **Hard ${hardPct}%**`;
}

function encodeURIPath(path) {
  return String(path)
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');
}

function escapeMd(str) {
  return String(str || '').replace(/\|/g, '\\|');
}
