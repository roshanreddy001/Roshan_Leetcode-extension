import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeSpecializedTracksMastery,
  computeTopicMastery,
} from '../src/shared/analytics.js';

function makeSolved(topicId, easy, medium, hard, prefix = topicId) {
  const list = [];
  for (let i = 0; i < easy; i++) {
    list.push({
      slug: `${prefix}-e-${i}`,
      difficulty: 'Easy',
      primaryTopicId: topicId,
      language: 'python3',
      syncStatus: 'synced',
      isAccepted: true,
    });
  }
  for (let i = 0; i < medium; i++) {
    list.push({
      slug: `${prefix}-m-${i}`,
      difficulty: 'Medium',
      primaryTopicId: topicId,
      language: 'python3',
      syncStatus: 'synced',
      isAccepted: true,
    });
  }
  for (let i = 0; i < hard; i++) {
    list.push({
      slug: `${prefix}-h-${i}`,
      difficulty: 'Hard',
      primaryTopicId: topicId,
      language: 'python3',
      syncStatus: 'synced',
      isAccepted: true,
    });
  }
  return list;
}

describe('Strict Difficulty-Weighted DSA Topic Mastery Engine', () => {
  it('evaluates Unexplored, Beginner, Developing, Proficient, Master, and Hero boundaries accurately', () => {
    const subs = [
      // Unexplored: stack (0)
      // Beginner: sorting (5 Easy, 2 Medium = 7 total, 11 pts)
      ...makeSolved('sorting', 5, 2, 0),
      // Developing: queue (5 Easy, 3 Medium = 8 total, 14 pts -> still Beginner; make 4 Easy, 4 Medium = 8 total, 16 pts!)
      ...makeSolved('queue', 4, 4, 0),
      // Proficient: arrays (8 Easy, 8 Medium, 2 Hard = 18 total, 8+24+10 = 42 pts, Hard ratio 2/18 = 11.1% >= 8%)
      ...makeSolved('arrays', 8, 8, 2),
      // Master: trees (10 Easy, 15 Medium, 5 Hard = 30 total, 10+45+25 = 80 pts, Hard ratio 5/30 = 16.7% >= 12%)
      ...makeSolved('trees', 10, 15, 5),
      // Hero: graphs (15 Easy, 20 Medium, 10 Hard = 45 total, 15+60+50 = 125 pts -> 100%, Hard ratio 10/45 = 22.2% >= 15%)
      ...makeSolved('graphs', 15, 20, 10),
    ];

    const res = computeTopicMastery(subs);
    const byId = Object.fromEntries(res.topics.map((t) => [t.id, t]));

    assert.equal(byId.stack.masteryLevel, 'Unexplored');
    assert.equal(byId.stack.masteryPercent, 0);

    assert.equal(byId.sorting.masteryLevel, 'Beginner');
    assert.equal(byId.sorting.weightedScore, 11);

    assert.equal(byId.queue.masteryLevel, 'Developing');
    assert.equal(byId.queue.weightedScore, 16);
    assert.equal(byId.queue.masteryPercent, 16);

    assert.equal(byId.arrays.masteryLevel, 'Proficient');
    assert.equal(byId.arrays.weightedScore, 42);
    assert.equal(byId.arrays.masteryPercent, 42);

    assert.equal(byId.trees.masteryLevel, 'Master');
    assert.equal(byId.trees.weightedScore, 80);
    assert.equal(byId.trees.masteryPercent, 80);

    assert.equal(byId.graphs.masteryLevel, 'Hero');
    assert.equal(byId.graphs.weightedScore, 125);
    assert.equal(byId.graphs.masteryPercent, 100);
    assert.equal(byId.graphs.nextTier, null);
  });

  it('prevents Easy-problem spamming or low Hard ratio from qualifying for higher tiers', () => {
    // 100 Easy problems = 100 points, 0 Medium, 0 Hard -> MUST remain Beginner
    const hundredEasy = makeSolved('arrays', 100, 0, 0);
    // 70 total (40 Easy, 20 Medium, 10 Hard) = 150 pts, 20 M, 10 H, BUT Hard ratio = 10/70 = 14.3% < 15% -> Master, NOT Hero!
    const lowHardRatio = makeSolved('graphs', 40, 20, 10);
    // 30 total (10 Easy, 17 Medium, 3 Hard) = 76 pts, 17 M, 3 H (10% < 12% and H < 5) -> Proficient, NOT Master!
    const lowHardCount = makeSolved('trees', 10, 17, 3);

    const res = computeTopicMastery([...hundredEasy, ...lowHardRatio, ...lowHardCount]);
    const byId = Object.fromEntries(res.topics.map((t) => [t.id, t]));

    assert.equal(byId.arrays.masteryPercent, 100);
    assert.equal(byId.arrays.masteryLevel, 'Beginner');

    assert.equal(byId.graphs.masteryLevel, 'Master');
    assert.equal(byId.trees.masteryLevel, 'Proficient');
  });

  it('ignores non-accepted submissions and prevents duplicate/multi-language inflation', () => {
    const subs = [
      {
        submissionId: '1',
        slug: 'two-sum',
        difficulty: 'Easy',
        primaryTopicId: 'arrays',
        language: 'python3',
        syncStatus: 'synced',
        isAccepted: true,
        statusCode: 10,
      },
      // Same problem, different language
      {
        submissionId: '2',
        slug: 'two-sum',
        difficulty: 'Easy',
        primaryTopicId: 'arrays',
        language: 'cpp',
        syncStatus: 'synced',
        isAccepted: true,
        statusCode: 10,
      },
      // Duplicate submission claiming a second topic
      {
        submissionId: '3',
        slug: 'two-sum',
        difficulty: 'Easy',
        primaryTopicId: 'hashing',
        language: 'java',
        syncStatus: 'synced',
        isAccepted: true,
        statusCode: 10,
        syncedAt: '2026-12-01T00:00:00.000Z',
      },
      // Wrong Answer must be ignored
      {
        submissionId: '4',
        slug: 'three-sum',
        difficulty: 'Medium',
        primaryTopicId: 'arrays',
        language: 'python3',
        syncStatus: 'synced',
        isAccepted: false,
        statusCode: 11,
      },
      // Queued / failed sync must be ignored
      {
        submissionId: '5',
        slug: 'four-sum',
        difficulty: 'Medium',
        primaryTopicId: 'arrays',
        language: 'python3',
        syncStatus: 'failed',
        isAccepted: true,
      },
    ];

    const res = computeTopicMastery(subs);
    const totalAcrossTopics = res.topics.reduce((acc, t) => acc + t.total, 0);
    assert.equal(totalAcrossTopics, 1);
    assert.equal(res.coveredTopicsCount, 1);
  });

  it('computes Easy/Medium/Hard percentages, importance-weighted readiness, separate coverage, and next-tier gaps', () => {
    // 100 points in Critical topic (`arrays`, 1.5x) vs 100 points in Medium-importance topic (`matrix`, 1.0x)
    const criticalOnly = computeTopicMastery(makeSolved('arrays', 15, 20, 10));
    const mediumOnly = computeTopicMastery(makeSolved('matrix', 15, 20, 10));

    assert.equal(criticalOnly.coveredTopicsCount, 1);
    assert.equal(mediumOnly.coveredTopicsCount, 1);
    assert.equal(criticalOnly.coveragePercent, mediumOnly.coveragePercent);
    assert.ok(criticalOnly.overallReadinessPercent > mediumOnly.overallReadinessPercent);

    // Check Easy/Medium/Hard percentages & next-tier gap
    const mixed = computeTopicMastery(makeSolved('arrays', 2, 1, 1)); // 4 total: 50% E, 25% M, 25% H; 10 pts
    const arrays = mixed.topics.find((t) => t.id === 'arrays');
    assert.equal(arrays.easyPercent, 50);
    assert.equal(arrays.mediumPercent, 25);
    assert.equal(arrays.hardPercent, 25);
    assert.equal(arrays.masteryLevel, 'Beginner');
    assert.equal(arrays.nextTier.level, 'Developing');
    assert.equal(arrays.nextTier.remaining.total, 4); // needs 8 - 4 = 4 more
    assert.equal(arrays.nextTier.remaining.points, 5); // needs 15 - 10 = 5 more
    assert.equal(arrays.nextTier.remaining.medium, 2); // needs 3 - 1 = 2 M
    assert.equal(arrays.nextTier.remaining.hard, 0);

    // Check Hard ratio gap for Hero when total=60, M=20, H=10 (10/60 = 16.7% OK) vs total=80, M=20, H=10 (10/80 = 12.5% < 15%)
    const heroRatioGap = computeTopicMastery(makeSolved('graphs', 50, 20, 10));
    const graphs = heroRatioGap.topics.find((t) => t.id === 'graphs');
    assert.equal(graphs.masteryLevel, 'Master');
    assert.equal(graphs.nextTier.level, 'Hero');
    // Need (10 + x) / (80 + x) >= 0.15 => 10 + x >= 12 + 0.15x => 0.85x >= 2 => x >= 3 Hard
    assert.equal(graphs.nextTier.remaining.hard, 3);
  });

  it('supports configurable difficulty weights and tier thresholds', () => {
    const custom = computeTopicMastery(makeSolved('arrays', 2, 1, 0), {
      difficultyWeights: { Easy: 5, Medium: 10, Hard: 20 },
      targetPoints: 50,
      tiers: [
        { level: 'Hero', minTotal: 3, minPoints: 20, minMedium: 1, minHard: 0, minHardRatio: 0 },
        { level: 'Beginner', minTotal: 1, minPoints: 0, minMedium: 0, minHard: 0, minHardRatio: 0 },
      ],
    });
    const arrays = custom.topics.find((t) => t.id === 'arrays');
    assert.equal(arrays.weightedScore, 20);
    assert.equal(arrays.masteryPercent, 40);
    assert.equal(arrays.masteryLevel, 'Hero');
  });

  it('tracks Database (323), Bash / Shell (4), and JavaScript (67) independently without altering the 29 DSA block', () => {
    const specializedSubs = [
      ...makeSolved('database', 5, 4, 0), // 9 solved (323 pool) -> 5 + 12 = 17 pts -> Developing (8+ solved, 15+ pts, 3+ M)
      ...makeSolved('bash-shell', 2, 2, 0), // 4 solved (4 pool) -> 2 + 6 = 8 pts -> Hero (100% Shell track)
      ...makeSolved('javascript', 4, 2, 0), // 6 solved (67 pool) -> 4 + 6 = 10 pts -> Developing (6+ solved, 10+ pts, 2+ M)
    ];

    // DSA block must remain completely unaffected (0 solved, 0% readiness)
    const dsa = computeTopicMastery(specializedSubs);
    assert.equal(dsa.topics.length, 29);
    assert.equal(dsa.coveredTopicsCount, 0);
    assert.equal(dsa.overallReadinessPercent, 0);
    assert.equal(dsa.topics.find((t) => t.id === 'arrays').total, 0);

    // Specialized tracks block computes individual readiness & mastery parameters
    const tracksRes = computeSpecializedTracksMastery(specializedSubs);
    assert.equal(tracksRes.totalTracksCount, 3);
    assert.equal(tracksRes.coveredTracksCount, 3);

    const db = tracksRes.tracks.find((t) => t.id === 'database');
    assert.equal(db.totalAvailable, 323);
    assert.equal(db.total, 9);
    assert.equal(db.weightedScore, 17);
    assert.equal(db.readinessPercent, 17); // 17 / 100 = 17%
    assert.equal(db.masteryLevel, 'Developing');
    assert.equal(db.nextTier.level, 'Proficient');

    const bash = tracksRes.tracks.find((t) => t.id === 'bash-shell');
    assert.equal(bash.totalAvailable, 4);
    assert.equal(bash.total, 4);
    assert.equal(bash.weightedScore, 8);
    assert.equal(bash.readinessPercent, 100);
    assert.equal(bash.poolCoveragePercent, 100);
    assert.equal(bash.masteryLevel, 'Hero');
    assert.equal(bash.nextTier, null);

    const js = tracksRes.tracks.find((t) => t.id === 'javascript');
    assert.equal(js.totalAvailable, 67);
    assert.equal(js.total, 6);
    assert.equal(js.weightedScore, 10);
    assert.equal(js.readinessPercent, 15); // 10 / 65 = 15.38% -> 15%
    assert.equal(js.masteryLevel, 'Developing');
    assert.equal(js.nextTier.level, 'Proficient');
    assert.equal(js.nextTier.remaining.total, 8); // 14 - 6 = 8
    assert.equal(js.nextTier.remaining.points, 14); // 24 - 10 = 14
    assert.equal(js.nextTier.remaining.medium, 4); // 6 - 2 = 4
    assert.equal(js.nextTier.remaining.hard, 1);
  });
});
