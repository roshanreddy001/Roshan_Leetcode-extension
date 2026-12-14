import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildContributionCalendar,
  buildMonthlyCalendar,
  buildRevisionList,
  computeEngagementProgress,
  computeOverviewStats,
  computePerformanceMetrics,
  computeTopicMastery,
  computeWeeklyVelocity,
  groupProblemsByDate,
} from '../src/shared/analytics.js';
import { computeLineDiff } from '../src/shared/diff-engine.js';
import {
  generateCloudStateJson,
  generateConfigurationDoc,
  generateProblemMetadataJson,
  generateRepositoryReadme,
} from '../src/shared/readme-generator.js';

const SAMPLE_SUBMISSIONS = [
  {
    submissionId: '1',
    number: '1',
    slug: 'two-sum',
    title: 'Two Sum',
    difficulty: 'Easy',
    primaryTopicId: 'arrays',
    primaryTopicLabel: 'Arrays',
    language: 'python3',
    languageLabel: 'Python3',
    filePath: 'Arrays/Easy/0001-two-sum.py',
    runtime: '42 ms',
    runtimePercentile: 88.5,
    memory: '17.4 MB',
    memoryPercentile: 71.2,
    syncedAt: '2026-11-30T10:00:00.000Z',
    syncStatus: 'synced',
  },
  {
    submissionId: '2',
    number: '1',
    slug: 'two-sum',
    title: 'Two Sum',
    difficulty: 'Easy',
    primaryTopicId: 'arrays',
    primaryTopicLabel: 'Arrays',
    language: 'cpp',
    languageLabel: 'C++',
    filePath: 'Arrays/Easy/0001-two-sum.cpp',
    runtime: '4 ms',
    runtimePercentile: 97.1,
    memory: '12.1 MB',
    memoryPercentile: 90.0,
    syncedAt: '2026-12-01T08:00:00.000Z',
    syncStatus: 'synced',
  },
  {
    submissionId: '3',
    number: '42',
    slug: 'trapping-rain-water',
    title: 'Trapping Rain Water',
    difficulty: 'Hard',
    primaryTopicId: 'two-pointers',
    primaryTopicLabel: 'Two Pointers',
    language: 'java',
    languageLabel: 'Java',
    filePath: 'Two Pointers/Hard/0042-trapping-rain-water.java',
    runtime: '1 ms',
    runtimePercentile: 99.0,
    memory: '45.2 MB',
    memoryPercentile: 80.0,
    syncedAt: '2026-12-01T09:00:00.000Z',
    syncStatus: 'synced',
  },
];

describe('Analytics, Diff Engine & README Generator', () => {
  it('computes unique problem counts without double-counting multi-language submissions', () => {
    const overview = computeOverviewStats(SAMPLE_SUBMISSIONS);
    assert.equal(overview.totalSolved, 2);
    assert.equal(overview.totalSubmissionsSynced, 3);
    assert.equal(overview.easy, 1);
    assert.equal(overview.medium, 0);
    assert.equal(overview.hard, 1);
  });

  it('computes 29-topic mastery, contribution streaks, revisions, and performance averages', () => {
    const mastery = computeTopicMastery(SAMPLE_SUBMISSIONS);
    assert.equal(mastery.topics.length, 29);
    assert.ok(mastery.strongest.some((t) => t.id === 'two-pointers'));

    // 4 linked-list problems (2 Easy, 2 Medium = 8 pts) stays Beginner under strict Developing (8+ solved, 15+ pts, 3+ M)
    const fourLinked = [
      { slug: 'll-1', difficulty: 'Easy', primaryTopicId: 'linked-list', language: 'py' },
      { slug: 'll-2', difficulty: 'Easy', primaryTopicId: 'linked-list', language: 'py' },
      { slug: 'll-3', difficulty: 'Medium', primaryTopicId: 'linked-list', language: 'py' },
      { slug: 'll-4', difficulty: 'Medium', primaryTopicId: 'linked-list', language: 'py' },
    ];
    const fourMastery = computeTopicMastery(fourLinked).topics.find((t) => t.id === 'linked-list');
    assert.equal(fourMastery.masteryLevel, 'Beginner');
    assert.equal(fourMastery.weightedScore, 8);

    // Duplicate submissions for the same problem on the same date count once
    const withDuplicate = [
      ...SAMPLE_SUBMISSIONS,
      { ...SAMPLE_SUBMISSIONS[0], submissionId: '999', syncedAt: '2026-12-01T09:30:00.000Z' },
    ];
    const cal = buildContributionCalendar(
      withDuplicate,
      30,
      new Date('2026-12-01T12:00:00.000Z')
    );
    assert.equal(cal.cells.length, 30);
    assert.equal(cal.activeDays, 2);
    assert.equal(cal.currentStreak, 2);
    const dec1Cell = cal.cells.find((c) => c.date === '2026-12-01');
    assert.equal(dec1Cell.count, 2); // Two Sum + Trapping Rain Water (not 3)

    const perf = computePerformanceMetrics(SAMPLE_SUBMISSIONS);
    assert.equal(perf.measuredCount, 3);
    assert.ok(perf.avgRuntimeBeat > 90);

    const rev = buildRevisionList(SAMPLE_SUBMISSIONS, {
      'trapping-rain-water': { flagged: true, notes: 'Review monotonic stack alternative' },
    });
    assert.equal(rev.length, 1);
    assert.equal(rev[0].slug, 'trapping-rain-water');
  });

  it('computes accurate line-level diffs for version history', () => {
    const diff = computeLineDiff('a\nb\nc', 'a\nb2\nc\nd');
    assert.equal(diff.additions, 2);
    assert.equal(diff.deletions, 1);
  });

  it('generates GitHub README dashboard, metadata JSON, and configuration docs', () => {
    const readme = generateRepositoryReadme(SAMPLE_SUBMISSIONS, {}, { fullName: 'dev/dsa-repo' });
    assert.ok(readme.includes('# dev/dsa-repo'));
    assert.ok(readme.includes('**Total Unique Solved** | **2**'));
    assert.ok(readme.includes('**Overall DSA Readiness**'));
    assert.ok(readme.includes('Trapping Rain Water'));

    // Verify 4 Linked List problems (2 Easy, 2 Medium = 8 pts) show 8 / 100, Beginner, and 8% in README (never 40%)
    const fourLinkedReadme = generateRepositoryReadme(
      [
        { slug: 'll-1', difficulty: 'Easy', primaryTopicId: 'linked-list', language: 'java', syncStatus: 'synced' },
        { slug: 'll-2', difficulty: 'Easy', primaryTopicId: 'linked-list', language: 'java', syncStatus: 'synced' },
        { slug: 'll-3', difficulty: 'Medium', primaryTopicId: 'linked-list', language: 'java', syncStatus: 'synced' },
        { slug: 'll-4', difficulty: 'Medium', primaryTopicId: 'linked-list', language: 'java', syncStatus: 'synced' },
      ],
      {},
      { fullName: 'dev/dsa-repo' }
    );
    assert.ok(fourLinkedReadme.includes('| 2 | 2 | 0 | **4** | 8 / 100 | Beginner |'));
    assert.ok(fourLinkedReadme.includes('8% |'));
    assert.ok(!fourLinkedReadme.includes('40%'));

    const meta = JSON.parse(generateProblemMetadataJson(SAMPLE_SUBMISSIONS));
    assert.equal(meta.summary.totalSolved, 2);
    assert.equal(meta.problems.length, 2);

    const doc = generateConfigurationDoc({});
    assert.ok(doc.includes('LeetCode AutoSync'));

    const monthly = buildMonthlyCalendar(SAMPLE_SUBMISSIONS, 2026, 11); // Dec 2026
    assert.equal(monthly.monthName, 'December');
    assert.equal(monthly.year, 2026);
    assert.equal(monthly.daysInMonth, 31);
    assert.equal(monthly.totalInMonth, 2);
    assert.equal(monthly.days[0].dayNumber, 1);
    assert.equal(monthly.days[0].count, 2);

    const cloudState = JSON.parse(
      generateCloudStateJson({
        submissions: SAMPLE_SUBMISSIONS,
        revisions: { 'two-sum': { flagged: true, notes: 'Hash map' } },
        settings: { token: 'SECRET_SHOULD_NOT_APPEAR', theme: 'dark' },
      })
    );
    assert.equal(cloudState.submissions.length, 3);
    assert.equal(cloudState.revisions['two-sum'].notes, 'Hash map');
    assert.equal(cloudState.settings.token, undefined);

    const groups = groupProblemsByDate(
      [
        { slug: 'p1', latestAt: new Date(2026, 11, 9, 15, 0, 0).toISOString() },
        { slug: 'p2', latestAt: new Date(2026, 11, 9, 11, 0, 0).toISOString() },
        { slug: 'p3', latestAt: new Date(2026, 11, 8, 19, 0, 0).toISOString() },
        { slug: 'p4', latestAt: new Date(2026, 11, 4, 10, 0, 0).toISOString() },
      ],
      new Date(2026, 11, 9, 18, 0, 0)
    );
    assert.equal(groups.length, 3);
    assert.equal(groups[0].label, 'Today');
    assert.equal(groups[0].items.length, 2);
    assert.equal(groups[1].label, 'Yesterday');
    assert.equal(groups[1].items.length, 1);
    assert.equal(groups[2].label, 'Fri, Dec 4, 2026');
    assert.equal(groups[2].items.length, 1);

    const velocity = computeWeeklyVelocity(SAMPLE_SUBMISSIONS, 4, new Date(2026, 11, 9, 12, 0, 0));
    assert.equal(velocity.weeks.length, 4);
    assert.equal(velocity.totalInWindow, 2);
    assert.equal(velocity.previousWeekCount, 2);
    assert.equal(velocity.currentWeekCount, 0);
    assert.equal(velocity.delta, -2);
    assert.ok(readme.includes('Current Streak'));
    assert.ok(readme.includes('Weekly Target'));
    assert.ok(readme.includes('Milestones Unlocked'));
  });

  it('computes daily/weekly targets, streak protection, recommended next focus, and milestones', () => {
    const now = new Date(2026, 11, 10, 14, 0, 0);
    const yesterday = new Date(2026, 11, 9, 18, 0, 0);
    const twoDaysAgo = new Date(2026, 11, 8, 18, 0, 0);

    const streakSubs = [
      {
        submissionId: 'a1',
        slug: 'two-sum',
        title: 'Two Sum',
        difficulty: 'Easy',
        primaryTopicId: 'arrays',
        language: 'python3',
        syncedAt: twoDaysAgo.toISOString(),
        syncStatus: 'synced',
      },
      {
        submissionId: 'a2',
        slug: 'best-time-to-buy-and-sell-stock',
        title: 'Best Time to Buy and Sell Stock',
        difficulty: 'Medium',
        primaryTopicId: 'arrays',
        language: 'cpp',
        syncedAt: yesterday.toISOString(),
        syncStatus: 'synced',
      },
    ];

    // Solved yesterday and 2 days ago, 0 today -> streakAtRisk should be true
    const atRisk = computeEngagementProgress({
      submissions: streakSubs,
      settings: { dailyTarget: 1, weeklyTarget: 3, weeklyMediumHardTarget: 2 },
      now,
    });
    assert.equal(atRisk.todaySolved, 0);
    assert.equal(atRisk.dailyRemaining, 1);
    assert.equal(atRisk.dailyComplete, false);
    assert.equal(atRisk.hoursLeftToday, 9);
    assert.equal(atRisk.minutesLeftToday, 59);
    assert.equal(atRisk.dayTimeLeftLabel, '9h 59m left today');
    assert.equal(atRisk.daysLeftInWeek, 2); // Thu Dec 10 -> Fri + Sat left
    assert.equal(atRisk.weekTimeLeftLabel, '2d 9h left in week');
    assert.equal(atRisk.requiredDailyPaceForWeekly, 1);
    assert.equal(atRisk.weekSolved, 2);
    assert.equal(atRisk.weeklyRemaining, 1);
    assert.equal(atRisk.weekMediumHardSolved, 1);
    assert.equal(atRisk.weeklyMediumHardRemaining, 1);
    assert.equal(atRisk.currentStreak, 2);
    assert.equal(atRisk.streakAtRisk, true);
    assert.equal(atRisk.nextStreakMilestone, 3);
    assert.equal(atRisk.daysToStreakMilestone, 1);
    assert.ok(atRisk.recommendedTarget);
    assert.equal(atRisk.recommendedTarget.type, 'topic');
    assert.equal(atRisk.recommendedTarget.topicId, 'arrays');
    assert.ok(atRisk.milestones.find((m) => m.id === 'first-solve').unlocked);

    // Solve 1 Hard problem today -> hits daily, weekly, and weekly Medium/Hard targets + clears streakAtRisk
    const hitTargets = computeEngagementProgress({
      submissions: [
        ...streakSubs,
        {
          submissionId: 'a3',
          slug: 'trapping-rain-water',
          title: 'Trapping Rain Water',
          difficulty: 'Hard',
          primaryTopicId: 'two-pointers',
          language: 'java',
          syncedAt: now.toISOString(),
          syncStatus: 'synced',
        },
      ],
      settings: { dailyTarget: 1, weeklyTarget: 3, weeklyMediumHardTarget: 2 },
      now,
    });
    assert.equal(hitTargets.todaySolved, 1);
    assert.equal(hitTargets.dailyComplete, true);
    assert.equal(hitTargets.weeklyComplete, true);
    assert.equal(hitTargets.weeklyMediumHardComplete, true);
    assert.equal(hitTargets.allTargetsComplete, true);
    assert.equal(hitTargets.streakAtRisk, false);
    assert.equal(hitTargets.currentStreak, 3);
    assert.equal(hitTargets.nextStreakMilestone, 7);
    assert.ok(hitTargets.milestones.find((m) => m.id === 'weekly-goal').unlocked);
    assert.ok(hitTargets.milestones.find((m) => m.id === 'polyglot').unlocked);

    // Progressive tiering: 31 unique problems unlocks Tier I (1) & Tier II (25) and targets 50 next
    const thirtyOneSubs = Array.from({ length: 31 }, (_, i) => ({
      submissionId: `p-${i}`,
      slug: `prob-${i}`,
      title: `Prob ${i}`,
      difficulty: i < 5 ? 'Hard' : 'Medium',
      primaryTopicId: 'arrays',
      language: i % 2 === 0 ? 'python3' : 'cpp',
      syncedAt: now.toISOString(),
      syncStatus: 'synced',
    }));
    const midProgress = computeEngagementProgress({
      submissions: thirtyOneSubs,
      settings: { dailyTarget: 1, weeklyTarget: 7, weeklyMediumHardTarget: 3 },
      now,
    });
    const vol = midProgress.milestones.find((m) => m.id === 'first-solve');
    assert.equal(vol.tierLevel, 2);
    assert.equal(vol.tierLabel, 'Tier II');
    assert.equal(vol.target, 50);
    assert.equal(vol.maxed, false);
    assert.ok(midProgress.unlockedTiersCount > 0);
    assert.ok(midProgress.totalTiersCount > midProgress.milestones.length);

    // Mastered fallback when all 29 DSA topics have reached Hero tier
    const masteredTopics = Array.from({ length: 29 }, (_, i) => ({
      id: `topic-${i}`,
      label: `Topic ${i}`,
      masteryLevel: 'Hero',
      nextTier: null,
    }));
    const endgame = computeEngagementProgress({
      submissions: thirtyOneSubs,
      mastery: {
        topics: masteredTopics,
        coveredTopicsCount: 29,
        tierCounts: { Hero: 29, Master: 0 },
      },
      settings: { dailyTarget: 1, weeklyTarget: 7, weeklyMediumHardTarget: 3 },
      now,
    });
    assert.equal(endgame.recommendedTarget.type, 'mastered');
    assert.equal(endgame.milestones.find((m) => m.id === 'heroic-depth').maxed, true);
    assert.equal(endgame.milestones.find((m) => m.id === 'heroic-depth').tierLabel, 'Maxed');
  });
});
