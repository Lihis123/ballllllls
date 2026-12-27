import test from 'node:test';
import assert from 'node:assert/strict';
import {
  STATIC_BOARDS,
  boardBaseId,
  compareLeaderboardEntries,
  dailyBoardKey,
  formatDailyBoardDate,
  formatLeaderboardMetric,
  isBetterScore,
  normalizeBoardKey,
  normalizePlayerId,
  rankAheadWhereClause,
  sqlOrderByForBoard,
  validateScoreSubmission,
} from '../src/net/leaderboardLogic.js';

test('board keys and daily board helpers', () => {
  for (const b of STATIC_BOARDS) {
    assert.equal(normalizeBoardKey(b), b);
    assert.equal(normalizeBoardKey(`  ${b}  `), b);
    assert.equal(boardBaseId(b), b);
  }
  const day = new Date(Date.UTC(2026, 11, 22, 10, 0, 0));
  const key = dailyBoardKey(day);
  assert.equal(key, 'endless-duel:20261222');
  assert.equal(normalizeBoardKey(key), key);
  assert.equal(boardBaseId(key), 'endless-duel');
  assert.equal(formatDailyBoardDate(key), '2026-12-22');
  assert.equal(formatDailyBoardDate('endless'), null);

  // Invalid dates rejected
  assert.equal(normalizeBoardKey('endless-duel:20260230'), null);
  assert.equal(normalizeBoardKey('endless-duel:20261301'), null);
  assert.equal(normalizeBoardKey('unknown-board'), null);
  assert.equal(normalizeBoardKey(''), null);
  assert.equal(normalizeBoardKey(null), null);
});

test('normalizePlayerId validates format and length', () => {
  assert.equal(normalizePlayerId('p_0123456789abcdef'), 'p_0123456789abcdef');
  assert.equal(normalizePlayerId('  abc-123_def  '), 'abc-123_def');
  assert.equal(normalizePlayerId('short'), null);
  assert.equal(normalizePlayerId('bad id with spaces'), null);
  assert.equal(normalizePlayerId('a'.repeat(49)), null);
  assert.equal(normalizePlayerId(null), null);
});

test('validateScoreSubmission accepts valid payloads and rejects invalid ones', () => {
  const pid = 'p_abcdef0123456789';

  const endless = validateScoreSubmission({
    board: 'endless',
    playerId: pid,
    name: '  Alice   One  ',
    depth: 12,
    score: 48200,
  }, 1234);
  assert.equal(endless.ok, true);
  assert.equal(endless.entry.name, 'Alice One');
  assert.equal(endless.entry.depth, 12);
  assert.equal(endless.entry.score, 48200);
  assert.equal(endless.entry.updatedAt, 1234);

  const daily = validateScoreSubmission({
    board: 'endless-duel:20261222',
    playerId: pid,
    name: 'Bob',
    depth: 3,
    score: 9000,
  });
  assert.equal(daily.ok, true);
  assert.equal(daily.entry.baseBoard, 'endless-duel');

  const sr = validateScoreSubmission({
    board: 'score-rush',
    playerId: pid,
    score: 12345,
    clears: 4,
  });
  assert.equal(sr.ok, true);

  const gauntlet = validateScoreSubmission({
    board: 'gauntlet',
    playerId: pid,
    score: 15000,
    clears: 7,
  });
  assert.equal(gauntlet.ok, true);

  const target = validateScoreSubmission({
    board: 'target-hunt',
    playerId: pid,
    score: 8000,
    clears: 5,
  });
  assert.equal(target.ok, true);

  const campaign = validateScoreSubmission({
    board: 'campaign',
    playerId: pid,
    score: 250000,
    clears: 42,
    stars: 99,
  });
  assert.equal(campaign.ok, true);

  const forge = validateScoreSubmission({
    board: 'forge-duel',
    playerId: pid,
    score: 4200,
    clears: 3,
  });
  assert.equal(forge.ok, true);

  // Rejections
  assert.equal(validateScoreSubmission({ board: 'endless', playerId: pid, depth: 0, score: 500 }).ok, false);
  assert.equal(validateScoreSubmission({ board: 'score-rush', playerId: pid, score: 0, clears: 0 }).ok, false);
  assert.equal(validateScoreSubmission({ board: 'score-rush', playerId: pid, score: -10 }).ok, false);
  assert.equal(validateScoreSubmission({ board: 'score-rush', playerId: pid, score: 999_999_999 }).ok, false);
  assert.equal(validateScoreSubmission({ board: 'campaign', playerId: pid, score: 100, clears: 151 }).ok, false);
  assert.equal(validateScoreSubmission({ board: 'invasion', playerId: pid, score: 5000, clears: 50, stars: 120 }).ok, true);
  assert.equal(validateScoreSubmission({ board: 'invasion', playerId: pid, score: 5000, clears: 51, stars: 120 }).ok, false);
  assert.equal(validateScoreSubmission({ board: 'campaign', playerId: pid, score: 100, stars: 451 }).ok, false);
  assert.equal(validateScoreSubmission({ board: 'campaign', playerId: 'bad', score: 100 }).ok, false);
  assert.equal(validateScoreSubmission({ board: 'nope', playerId: pid, score: 100 }).ok, false);
});

test('compareLeaderboardEntries, isBetterScore, SQL order and rank clauses', () => {
  // Endless: depth DESC, score DESC, updatedAt ASC
  assert.ok(compareLeaderboardEntries('endless', { depth: 5, score: 100, updatedAt: 2 }, { depth: 4, score: 9999, updatedAt: 1 }) < 0);
  assert.ok(compareLeaderboardEntries('endless', { depth: 5, score: 500, updatedAt: 2 }, { depth: 5, score: 100, updatedAt: 1 }) < 0);
  assert.ok(compareLeaderboardEntries('endless', { depth: 5, score: 500, updatedAt: 1 }, { depth: 5, score: 500, updatedAt: 2 }) < 0);
  // Equal performance must NOT replace earlier timestamp
  assert.equal(isBetterScore('endless', { depth: 5, score: 500, updatedAt: 999 }, { depth: 5, score: 500, updatedAt: 1 }), false);
  assert.equal(isBetterScore('endless', { depth: 5, score: 501, updatedAt: 999 }, { depth: 5, score: 500, updatedAt: 1 }), true);
  assert.equal(isBetterScore('endless', { depth: 1, score: 10 }, null), true);

  // Gauntlet / Target Hunt: clears DESC, score DESC, updatedAt ASC
  assert.ok(compareLeaderboardEntries('gauntlet', { clears: 8, score: 100, updatedAt: 2 }, { clears: 7, score: 9000, updatedAt: 1 }) < 0);
  assert.equal(isBetterScore('target-hunt', { clears: 5, score: 1000, updatedAt: 9 }, { clears: 5, score: 1000, updatedAt: 1 }), false);

  // Score Rush / Forge Duel: score DESC, clears DESC, updatedAt ASC
  assert.ok(compareLeaderboardEntries('score-rush', { score: 2000, clears: 1, updatedAt: 2 }, { score: 1999, clears: 5, updatedAt: 1 }) < 0);
  assert.equal(isBetterScore('forge-duel', { score: 2000, clears: 2, updatedAt: 9 }, { score: 2000, clears: 2, updatedAt: 1 }), false);

  // Campaign: score DESC, clears DESC, stars DESC, updatedAt ASC
  assert.ok(compareLeaderboardEntries('campaign', { score: 5000, clears: 10, stars: 30, updatedAt: 2 }, { score: 5000, clears: 10, stars: 29, updatedAt: 1 }) < 0);
  assert.equal(isBetterScore('campaign', { score: 5000, clears: 10, stars: 30, updatedAt: 9 }, { score: 5000, clears: 10, stars: 30, updatedAt: 1 }), false);

  // SQL order & rank clauses produce matching placeholder counts
  for (const b of ['endless', 'endless-duel', 'gauntlet', 'target-hunt', 'score-rush', 'forge-duel', 'campaign']) {
    const orderBy = sqlOrderByForBoard(b);
    assert.ok(orderBy.includes('updated_at ASC'));
    const clause = rankAheadWhereClause(b, { score: 100, depth: 2, clears: 3, stars: 4, updated_at: 500 });
    const placeholders = (clause.sql.match(/\?/g) || []).length;
    assert.equal(placeholders, clause.params.length);
  }
});

test('formatLeaderboardMetric formats all board types', () => {
  assert.equal(formatLeaderboardMetric('endless', { depth: 7, score: 12000 }).primary, 'Depth 7');
  assert.equal(formatLeaderboardMetric('endless-duel', { depth: 3, score: 4500 }).primary, 'Depth 3');
  assert.equal(formatLeaderboardMetric('gauntlet', { clears: 6, score: 8000 }).primary, '6/10 cleared');
  assert.equal(formatLeaderboardMetric('target-hunt', { clears: 5, score: 9000 }).primary, '5/5 targets');
  assert.equal(formatLeaderboardMetric('score-rush', { score: 15000, clears: 4 }).secondary, '4/5 clears');
  assert.equal(formatLeaderboardMetric('forge-duel', { score: 3000, clears: 1 }).secondary, '1 board');
  assert.equal(formatLeaderboardMetric('forge-duel', { score: 3000, clears: 2 }).secondary, '2 boards');
  assert.equal(formatLeaderboardMetric('invasion', { score: 24500, clears: 28, stars: 72 }).secondary, '28/50 cleared · 72★');
  assert.equal(formatLeaderboardMetric('campaign', { score: 25000, clears: 12, stars: 30 }).secondary, '12/150 lvls · 30★');
});
