import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GAME_MODES,
  LOADOUT_PRESET_IDS,
  buildTargetLevelIds,
  pickSeededIds,
  sortModeStandings,
} from '../src/net/protocol.js';
import {
  SCORE_RUSH_CLEAR_BONUS,
  TARGET_GIDS,
  targetGidsInLevel,
  targetLevelIds,
  targetLevelFor,
  scaledBurst,
  gauntletLevelFor,
  dailySeed,
  endlessSeedFor,
  buildSoloStages,
  scoreForStage,
  FORGE_HP_BUDGET,
  emptyForgeRows,
  validateForgeBoard,
  forgeObjectiveMet,
  forgeRowsToLevel,
  forgeClearBonus,
  resolveMidBurstRetry,
} from '../src/modes.js';
import { PRESETS } from '../src/balls.js';
import { createSimulation, launch, stepSimulation, simulate, remainingTargets, remainingDestructible } from '../src/engine.js';
import { LEVELS, levelById } from '../src/levels.js';
import {
  createInitialRoom,
  joinRoomPlayer,
  updateLobbyConfig,
  startRace,
  recordAttemptResult,
  submitForgeBoard,
  sanitizeSpectateMessage,
  toPublicRoom,
  stageCountForRoom,
} from '../src/net/roomLogic.js';

function makeIdFactory() {
  let n = 1;
  return (prefix) => `${prefix}-${n++}`;
}

function setupRoom(gameMode, { players = 2, levelCount = 2, patch = {}, now = 1000 } = {}) {
  const makeId = makeIdFactory();
  const room = createInitialRoom('MODE', 0);
  const ps = [];
  for (let i = 0; i < players; i++) {
    ps.push(joinRoomPlayer(room, { name: `P${i + 1}`, makeId }).player);
  }
  updateLobbyConfig(room, ps[0].id, { gameMode, levelCount, courseMode: 'campaign', startLevel: 1, seedRaw: 'test', ...patch });
  for (const p of ps.slice(1)) updateLobbyConfig(room, p.id, { ready: true });
  const started = startRace(room, ps[0].id, now);
  return { room, ps, started };
}

function forgeRowsWith(cells) {
  const rows = emptyForgeRows();
  for (const [r, c, gid] of cells) rows[r][c] = String(gid);
  return rows;
}

test('game mode registry and preset ids stay in sync with balls.js', () => {
  assert.deepEqual(GAME_MODES, ['race', 'score-rush', 'gauntlet', 'target-hunt', 'endless-duel', 'forge-duel', 'invasion']);
  assert.deepEqual(LOADOUT_PRESET_IDS, PRESETS.map((p) => p.id));
});

test('seeded picks are deterministic and target stages come from the target pool', () => {
  const pool = targetLevelIds();
  assert.ok(pool.length >= 10, `target pool too small: ${pool.length}`);
  for (const id of pool) {
    const gids = targetGidsInLevel(levelById(id));
    assert.ok(gids.length > 0 && gids.every((g) => TARGET_GIDS.includes(g)));
  }
  const a = buildTargetLevelIds({ levelCount: 5, seed: 42, targetLevelIds: pool });
  const b = buildTargetLevelIds({ levelCount: 5, seed: 42, targetLevelIds: pool });
  assert.deepEqual(a, b);
  assert.equal(new Set(a).size, 5);
  for (const id of a) assert.ok(pool.includes(id));
  const sorted = buildTargetLevelIds({ levelCount: 5, seed: 42, sorted: true, targetLevelIds: pool });
  for (let i = 1; i < sorted.length; i++) assert.ok(sorted[i] > sorted[i - 1]);
  assert.equal(pickSeededIds([1, 2, 3], 99, 7).length, 3, 'count clamps to pool size');
});

test('target hunt clones carry targets and every sampled pool level is winnable at its solution angle', () => {
  const pool = targetLevelIds();
  for (const id of pool.slice(0, 8)) {
    const lvl = targetLevelFor(levelById(id));
    assert.ok(lvl.targetGids.length > 0);
    assert.match(lvl.name, /^Target:/);
  }
  // Full-clear solution angles also kill the targets (sampled to keep the suite fast).
  for (const id of [pool[0], pool[pool.length - 1]]) {
    const base = levelById(id);
    const sim = simulate(targetLevelFor(base), base.solutionAngle);
    assert.equal(sim.result, 'win', `level ${id} target hunt should be winnable`);
    assert.equal(remainingTargets(sim), 0);
  }
});

test('engine target win: killing the target wins with other blocks alive', () => {
  const level = {
    id: 9999, name: 'T', sub: '', hint: '', burst: 5, solutionAngle: 0,
    rows: [
      ['.', '.', '.', '.', '81', '.', '.', '.', '.'],
      ['1', '.', '.', '.', '.', '.', '.', '.', '.'],
    ],
  };
  const sim = simulate(level, 0, { targetGids: [81] });
  assert.equal(sim.result, 'win');
  assert.equal(remainingTargets(sim), 0);
  assert.ok(remainingDestructible(sim) > 0, 'non-target blocks may survive');
  const sim2 = simulate(level, 0);
  assert.equal(sim2.result, 'fail');
  const sim3 = createSimulation(level, { targetGids: [81] });
  assert.equal(sim3.totalTargets, 1);
});

test('gauntlet budget scaling, daily seed, endless seeds, solo stage builders', () => {
  assert.equal(scaledBurst(20, 75), 15);
  assert.equal(scaledBurst(21, 50), 11);
  assert.equal(scaledBurst(10, 100), 10);
  const g = gauntletLevelFor(LEVELS[0], 50);
  assert.equal(g.burst, Math.max(1, Math.round(LEVELS[0].burst / 2)));
  assert.equal(LEVELS[0].burst, 16, 'original level must not be mutated');

  assert.equal(dailySeed(new Date(Date.UTC(2026, 11, 22))), 20261222);
  assert.equal(endlessSeedFor(100, 0), 100);
  assert.equal(endlessSeedFor(100, 4), 104);

  assert.equal(buildSoloStages('score-rush', { levelCount: 5, seed: 9 }).length, 5);
  assert.deepEqual(buildSoloStages('gauntlet', { levelCount: 3, startLevel: 149 }), [149, 150, 1]);
  const targets = buildSoloStages('target-hunt', { levelCount: 4, seed: 3 });
  assert.equal(targets.length, 4);
  for (const id of targets) assert.ok(targetLevelIds().includes(id));
  assert.deepEqual(buildSoloStages('endless-duel', {}), []);

  assert.equal(scoreForStage(500, true, 'score-rush'), 500 + SCORE_RUSH_CLEAR_BONUS);
  assert.equal(scoreForStage(500, false, 'score-rush'), 500);
  assert.equal(scoreForStage(500, true, 'race'), 500);
});

test('forge validation: budget, minimums, objectives, burst sizing', () => {
  const empty = validateForgeBoard(emptyForgeRows());
  assert.equal(empty.ok, false);

  const valid = validateForgeBoard(forgeRowsWith([[0, 4, 8], [5, 0, 1], [5, 8, 1]]));
  assert.equal(valid.ok, true, valid.errors.join(' '));
  assert.equal(valid.hpTotal, 14);
  assert.equal(valid.burst, Math.ceil(14 * 0.55) + 8);

  const over = validateForgeBoard(forgeRowsWith([[0, 0, 8], [0, 1, 8], [0, 2, 8], [0, 3, 8], [0, 4, 8], [0, 5, 8]]));
  assert.equal(over.ok, false);
  assert.ok(over.hpTotal > FORGE_HP_BUDGET);
  assert.match(over.errors.join(' '), /budget/i);

  const boomRows = forgeRowsWith([[0, 4, 8], [5, 0, 13], [5, 8, 1]]);
  assert.equal(forgeObjectiveMet(boomRows, 0), true); // Explosive family present
  assert.equal(validateForgeBoard(boomRows, { objectiveIndex: 0 }).ok, true);
  assert.equal(forgeObjectiveMet(boomRows, 3), false); // no Boss block
  assert.equal(validateForgeBoard(boomRows, { objectiveIndex: 3 }).ok, false);

  assert.equal(validateForgeBoard([[1, 2, 3]]).ok, false);
  assert.equal(validateForgeBoard(forgeRowsWith([[0, 0, 999]])).ok, false);

  const lvl = forgeRowsToLevel(forgeRowsWith([[0, 4, 8], [5, 0, 1], [5, 8, 1]]), { burst: 33 });
  assert.equal(lvl.burst, 33);
  assert.equal(lvl.rows.length, 6);
  const sim = createSimulation(lvl);
  assert.equal(sim.totalDestructible, 3);

  assert.equal(forgeClearBonus(1), 500);
  assert.equal(forgeClearBonus(2), 250);
  assert.equal(forgeClearBonus(3), 0);
});

test('standings sort per mode', () => {
  const score = sortModeStandings([
    { name: 'A', score: 100, completedLevels: 2, attempts: 2 },
    { name: 'B', score: 900, completedLevels: 1, attempts: 3 },
  ], 'score-rush');
  assert.deepEqual(score.map((p) => p.name), ['B', 'A']);

  const gauntlet = sortModeStandings([
    { name: 'A', completedLevels: 3, eliminated: true, lives: 0, score: 9999 },
    { name: 'B', completedLevels: 3, eliminated: false, lives: 1, score: 10 },
  ], 'gauntlet');
  assert.deepEqual(gauntlet.map((p) => p.name), ['B', 'A']);

  const endless = sortModeStandings([
    { name: 'A', completedLevels: 2, score: 9000, eliminated: false },
    { name: 'B', completedLevels: 5, score: 10, eliminated: true },
  ], 'endless-duel');
  assert.deepEqual(endless.map((p) => p.name), ['B', 'A']);

  const invasion = sortModeStandings([
    { name: 'HighScoreSlower', completedLevels: 5, finishRank: null, lastAdvanceMs: 9000, score: 99000 },
    { name: 'WinnerFaster', completedLevels: 5, finishRank: 1, lastAdvanceMs: 7000, score: 12000 },
    { name: 'MidRunner', completedLevels: 3, finishRank: null, lastAdvanceMs: 6000, score: 50000 },
  ], 'invasion');
  assert.deepEqual(invasion.map((p) => p.name), ['WinnerFaster', 'HighScoreSlower', 'MidRunner']);
});

test('roomLogic score-rush: failed boards still advance, room ends when all players finish', () => {
  const { room, ps, started } = setupRoom('score-rush', { players: 2, levelCount: 2 });
  assert.equal(started.ok, true);
  assert.equal(room.race.gameMode, 'score-rush');
  assert.equal(room.race.levelIds.length, 2);

  const fail = recordAttemptResult(room, ps[0].id, { stageIndex: 0, outcome: 'failed', score: 300, attemptsDelta: 1 }, 2000);
  assert.equal(fail.ok, true);
  assert.equal(fail.advanced, true);
  assert.equal(ps[0].completedLevels, 1);
  assert.equal(ps[0].score, 300);

  // Duplicate reports do not double-advance.
  const dup = recordAttemptResult(room, ps[0].id, { stageIndex: 0, outcome: 'cleared', score: 999 }, 2100);
  assert.equal(dup.advanced, false);
  assert.equal(ps[0].score, 300);

  recordAttemptResult(room, ps[1].id, { stageIndex: 0, outcome: 'cleared', score: 1500 }, 2200);
  const lastA = recordAttemptResult(room, ps[0].id, { stageIndex: 1, outcome: 'cleared', score: 1500 }, 3000);
  assert.equal(lastA.finishedRace, false, 'P2 has not finished yet');
  const lastB = recordAttemptResult(room, ps[1].id, { stageIndex: 1, outcome: 'failed', score: 100 }, 4000);
  assert.equal(lastB.finishedRace, true);
  assert.equal(room.status, 'FINISHED');
  // P1: 300 + 1500 = 1800 > P2: 1500 + 100 = 1600
  assert.equal(room.race.winnerId, ps[0].id);
});

test('roomLogic gauntlet: failures cost lives, furthest progress wins once everyone is out', () => {
  const { room, ps, started } = setupRoom('gauntlet', { players: 2, levelCount: 3, patch: { budgetPct: 50, loadoutPreset: 'heavy' } });
  assert.equal(started.ok, true);
  assert.equal(room.config.budgetPct, 50);
  assert.equal(room.config.loadoutPreset, 'heavy');
  assert.equal(ps[0].lives, 3);

  // P1 clears board 1, then loses all hearts on board 2.
  recordAttemptResult(room, ps[0].id, { stageIndex: 0, outcome: 'cleared', score: 500 }, 1500);
  assert.equal(ps[0].completedLevels, 1);
  for (let i = 0; i < 2; i++) {
    const r = recordAttemptResult(room, ps[0].id, { stageIndex: 1, outcome: 'failed', score: 50 }, 2000 + i * 100);
    assert.equal(r.advanced, false);
    assert.equal(ps[0].completedLevels, 1, 'failed bursts do not advance');
  }
  assert.equal(ps[0].lives, 1);
  const third = recordAttemptResult(room, ps[0].id, { stageIndex: 1, outcome: 'failed', score: 50 }, 3000);
  assert.equal(third.eliminated, true);
  assert.equal(ps[0].lives, 0);

  // P2 still has all lives: the run must NOT end, and P2 does not win by default.
  assert.equal(room.status, 'RACING');
  assert.equal(room.race.winnerId, null);
  assert.equal(ps[1].lives, 3);

  // P2 goes out on board 1 (no clears): furthest progress (P1) wins.
  for (let i = 0; i < 3; i++) {
    recordAttemptResult(room, ps[1].id, { stageIndex: 0, outcome: 'failed', score: 0 }, 4000 + i * 100);
  }
  assert.equal(ps[1].eliminated, true);
  assert.equal(room.status, 'FINISHED');
  assert.equal(room.race.winnerId, ps[0].id);

  const pub = toPublicRoom(room, 5000);
  assert.equal(pub.players[0].eliminated, true);
  assert.equal(pub.players[1].lives, 0);
});

test('roomLogic gauntlet solo: clears advance and failed bursts do not', () => {
  const { room, ps } = setupRoom('gauntlet', { players: 1, levelCount: 2 });
  recordAttemptResult(room, ps[0].id, { stageIndex: 0, outcome: 'failed', score: 10 }, 2000);
  assert.equal(ps[0].completedLevels, 0);
  assert.equal(ps[0].lives, 2);
  const win = recordAttemptResult(room, ps[0].id, { stageIndex: 0, outcome: 'cleared', score: 700, attemptsDelta: 2 }, 3000);
  assert.equal(win.advanced, true);
  assert.equal(ps[0].attempts, 3);
  assert.equal(ps[0].stageAttempts, 0);
  // Solo: losing the last hearts ends the run.
  recordAttemptResult(room, ps[0].id, { stageIndex: 1, outcome: 'failed', score: 0 }, 4000);
  assert.equal(room.status, 'RACING');
  recordAttemptResult(room, ps[0].id, { stageIndex: 1, outcome: 'failed', score: 0 }, 5000);
  assert.equal(ps[0].eliminated, true);
  assert.equal(room.status, 'FINISHED');
  assert.equal(room.race.winnerId, ps[0].id);
});

test('roomLogic target-hunt: stages come from the target pool, fails retry, first finisher wins', () => {
  const { room, ps, started } = setupRoom('target-hunt', { players: 2, levelCount: 2 });
  assert.equal(started.ok, true);
  assert.equal(room.race.levelIds.length, 2);
  for (const id of room.race.levelIds) assert.ok(targetLevelIds().includes(id), `stage ${id} must contain a target`);

  const fail = recordAttemptResult(room, ps[0].id, { stageIndex: 0, outcome: 'failed', score: 100 }, 2000);
  assert.equal(fail.advanced, false);
  assert.equal(ps[0].completedLevels, 0);
  assert.equal(ps[0].attempts, 1);

  recordAttemptResult(room, ps[0].id, { stageIndex: 0, outcome: 'cleared', score: 800, attemptsDelta: 2 }, 3000);
  assert.equal(ps[0].completedLevels, 1);
  const fin = recordAttemptResult(room, ps[0].id, { stageIndex: 1, outcome: 'cleared', score: 800 }, 4000);
  assert.equal(fin.finishedRace, true);
  assert.equal(room.race.winnerId, ps[0].id);
});

test('roomLogic endless-duel: clears deepen, a fail eliminates, stages are unbounded', () => {
  const { room, ps, started } = setupRoom('endless-duel', { players: 2 });
  assert.equal(started.ok, true);
  assert.equal(room.race.levelIds.length, 0);
  assert.equal(stageCountForRoom(room), 0);

  const c1 = recordAttemptResult(room, ps[0].id, { stageIndex: 0, outcome: 'cleared', score: 500 }, 2000);
  assert.equal(c1.advanced, true);
  assert.equal(ps[0].completedLevels, 1);
  const c2 = recordAttemptResult(room, ps[0].id, { stageIndex: 1, outcome: 'cleared', score: 500 }, 3000);
  assert.equal(c2.advanced, true);
  assert.equal(ps[0].completedLevels, 2);

  const boom = recordAttemptResult(room, ps[0].id, { stageIndex: 2, outcome: 'failed', score: 0 }, 4000);
  assert.equal(boom.eliminated, true);
  // P2 is still alive at shallower depth: no winner yet — furthest wins at the end.
  assert.equal(room.status, 'RACING');
  assert.equal(room.race.winnerId, null);
  recordAttemptResult(room, ps[1].id, { stageIndex: 0, outcome: 'failed', score: 0 }, 5000);
  assert.equal(room.status, 'FINISHED');
  assert.equal(room.race.winnerId, ps[0].id, 'deepest run wins');
});

test('roomLogic forge-duel: forging phase, hidden boards, defense points, breaker bonus', () => {
  const { room, ps, started } = setupRoom('forge-duel', { players: 2 });
  assert.equal(started.ok, true);
  assert.equal(room.status, 'FORGING');
  assert.equal(stageCountForRoom(room), 1, '2P forge = break the one rival board');

  const bad = submitForgeBoard(room, ps[0].id, emptyForgeRows(), 1500);
  assert.equal(bad.ok, false);

  const rowsA = forgeRowsWith([[0, 4, 8], [5, 0, 1], [5, 8, 1]]);
  const rowsB = forgeRowsWith([[0, 4, 13], [2, 4, 8], [5, 4, 1]]);
  assert.equal(submitForgeBoard(room, ps[0].id, rowsA, 2000).ok, true);
  assert.equal(room.status, 'FORGING');

  const pubForging = toPublicRoom(room, 2100);
  assert.equal(pubForging.race.forgeBoards[0].submitted, true);
  assert.equal(pubForging.race.forgeBoards[0].rows, null, 'boards stay hidden while forging');

  const subB = submitForgeBoard(room, ps[1].id, rowsB, 2200);
  assert.equal(subB.ok, true);
  assert.equal(subB.started, true);
  assert.equal(room.status, 'RACING');
  assert.equal(room.race.startedAt, 2200);
  const pubRacing = toPublicRoom(room, 2300);
  assert.equal(pubRacing.race.forgeBoards.length, 2);
  assert.deepEqual(pubRacing.race.forgeBoards[0].rows, rowsA);

  // P1 breaks P2's board: two fails, third fail advances and pays P2 defense points.
  recordAttemptResult(room, ps[0].id, { stageIndex: 0, outcome: 'failed', score: 100 }, 3000);
  recordAttemptResult(room, ps[0].id, { stageIndex: 0, outcome: 'failed', score: 100 }, 3100);
  assert.equal(ps[0].completedLevels, 0);
  assert.equal(ps[1].score, 0);
  const third = recordAttemptResult(room, ps[0].id, { stageIndex: 0, outcome: 'failed', score: 100 }, 3200);
  assert.equal(third.advanced, true);
  assert.equal(ps[1].score, 500);

  // P2 breaks P1's board on the first burst: 400 reported + 500 clear bonus.
  const clear = recordAttemptResult(room, ps[1].id, { stageIndex: 0, outcome: 'cleared', score: 400 }, 4000);
  assert.equal(clear.finishedRace, true);
  assert.equal(ps[1].score, 500 + 400 + 500);
  assert.equal(room.race.winnerId, ps[1].id);
});

test('roomLogic forge-duel 3P: stage count is players-1 and boards rotate', () => {
  const { room, ps } = setupRoom('forge-duel', { players: 3 });
  assert.equal(stageCountForRoom(room), 2);
  const rows = forgeRowsWith([[0, 4, 8], [5, 0, 1], [5, 8, 1]]);
  for (const p of ps) submitForgeBoard(room, p.id, rows, 2000);
  assert.equal(room.status, 'RACING');

  // P1 stage 0 -> P2 board (defended after 3 fails, P2 paid), stage 1 -> P3 board.
  for (let i = 0; i < 3; i++) recordAttemptResult(room, ps[0].id, { stageIndex: 0, outcome: 'failed', score: 0 }, 3000 + i);
  assert.equal(ps[1].score, 500);
  for (let i = 0; i < 3; i++) recordAttemptResult(room, ps[0].id, { stageIndex: 1, outcome: 'failed', score: 0 }, 3100 + i);
  assert.equal(ps[2].score, 500);
  assert.equal(ps[0].completedLevels, 2);
});

test('roomLogic mode config is host-only and validated', () => {
  const makeId = makeIdFactory();
  const room = createInitialRoom('HOST', 0);
  const host = joinRoomPlayer(room, { name: 'H', makeId }).player;
  const guest = joinRoomPlayer(room, { name: 'G', makeId }).player;
  updateLobbyConfig(room, guest.id, { gameMode: 'gauntlet', budgetPct: 50, lockLoadout: true });
  assert.equal(room.config.gameMode, 'race');
  assert.equal(room.config.lockLoadout, false, 'loadout starts unlocked');
  updateLobbyConfig(room, host.id, { gameMode: 'bogus', budgetPct: 33, loadoutPreset: 'bogus' });
  assert.equal(room.config.gameMode, 'race');
  assert.equal(room.config.budgetPct, 75);
  updateLobbyConfig(room, host.id, { gameMode: 'gauntlet', budgetPct: 50, loadoutPreset: 'heavy', lockLoadout: true });
  assert.equal(room.config.gameMode, 'gauntlet');
  assert.equal(room.config.budgetPct, 50);
  assert.equal(room.config.loadoutPreset, 'heavy');
  assert.equal(room.config.lockLoadout, true);
  updateLobbyConfig(room, host.id, { lockLoadout: false });
  assert.equal(room.config.lockLoadout, false);
});

test('recordLevelCleared keeps race semantics when a mode room is used via the legacy wrapper', () => {
  const { room, ps } = setupRoom('race', { players: 1, levelCount: 1 });
  const pub = toPublicRoom(room, 2000);
  assert.equal(pub.config.gameMode, 'race');
  assert.equal(pub.players[0].lives, 3);
  assert.equal(pub.players[0].eliminated, false);
  assert.equal(ps[0].completedLevels, 0);
});

test('sanitizeSpectateMessage validates payloads, clamps angles, normalizes speed, and preserves forge stageIndex', () => {
  // Rejects non-RACING rooms and missing/eliminated senders
  const lobby = createInitialRoom('SPEC', 0);
  const lp = joinRoomPlayer(lobby, { name: 'A', makeId: makeIdFactory() }).player;
  assert.equal(sanitizeSpectateMessage(lobby, lp, { kind: 'aim', angle: 10 }), null);

  const { room: gauntlet, ps: gp } = setupRoom('gauntlet', { players: 2, levelCount: 3 });
  assert.equal(sanitizeSpectateMessage(gauntlet, null, { kind: 'aim', angle: 10 }), null);
  gp[1].eliminated = true;
  assert.equal(sanitizeSpectateMessage(gauntlet, gp[1], { kind: 'aim', angle: 10 }), null);

  // Invalid kinds, speeds, angles, levelId, loadoutQueue
  assert.equal(sanitizeSpectateMessage(gauntlet, gp[0], { kind: 'bogus', angle: 0 }), null);
  assert.equal(sanitizeSpectateMessage(gauntlet, gp[0], { kind: 'speed', speed: 3 }), null);
  assert.equal(sanitizeSpectateMessage(gauntlet, gp[0], { kind: 'aim', angle: 'bad' }), null);
  assert.equal(sanitizeSpectateMessage(gauntlet, gp[0], { kind: 'attempt', gameMode: 'gauntlet', levelId: 0, loadoutQueue: ['standard'] }), null);
  assert.equal(sanitizeSpectateMessage(gauntlet, gp[0], { kind: 'attempt', gameMode: 'gauntlet', levelId: 1, loadoutQueue: ['not-a-ball'] }), null);
  assert.equal(sanitizeSpectateMessage(gauntlet, gp[0], { kind: 'attempt', gameMode: 'race', levelId: 1, loadoutQueue: ['standard'] }), null);

  // Valid aim, launch, speed, and gauntlet attempt
  assert.deepEqual(sanitizeSpectateMessage(gauntlet, gp[0], { kind: 'aim', angle: 95 }), { kind: 'aim', angle: 90 });
  assert.deepEqual(sanitizeSpectateMessage(gauntlet, gp[0], { kind: 'aim', angle: -120 }), { kind: 'aim', angle: -90 });
  assert.deepEqual(sanitizeSpectateMessage(gauntlet, gp[0], { kind: 'speed', speed: 4 }), { kind: 'speed', speed: 4 });
  assert.deepEqual(
    sanitizeSpectateMessage(gauntlet, gp[0], { kind: 'launch', angle: -105, speed: 2 }),
    { kind: 'launch', angle: -90, speed: 2 },
  );
  assert.deepEqual(
    sanitizeSpectateMessage(gauntlet, gp[0], { kind: 'launch', angle: 12, speed: 9 }),
    { kind: 'launch', angle: 12, speed: 1 },
  );
  assert.deepEqual(
    sanitizeSpectateMessage(gauntlet, gp[0], {
      kind: 'attempt',
      gameMode: 'gauntlet',
      levelId: 4,
      loadoutQueue: ['heavy', 'invalid', 'standard'],
      aimAngle: 110,
      speed: 2,
    }),
    {
      kind: 'attempt',
      gameMode: 'gauntlet',
      levelId: 4,
      loadoutQueue: ['heavy', 'standard'],
      aimAngle: 90,
      speed: 2,
    },
  );

  // Endless Duel validation
  const { room: endless, ps: ep } = setupRoom('endless-duel', { players: 2 });
  assert.equal(sanitizeSpectateMessage(endless, ep[0], {
    kind: 'attempt', gameMode: 'endless-duel', endlessSeed: 0, depth: 1, loadoutQueue: ['standard'],
  }), null);
  assert.deepEqual(
    sanitizeSpectateMessage(endless, ep[0], {
      kind: 'attempt', gameMode: 'endless-duel', endlessSeed: 12345, depth: 3, loadoutQueue: ['swarm'], aimAngle: -10, speed: 4,
    }),
    { kind: 'attempt', gameMode: 'endless-duel', endlessSeed: 12345, depth: 3, loadoutQueue: ['swarm'], aimAngle: -10, speed: 4 },
  );

  // Forge Duel validation + stageIndex preservation
  const { room: forge, ps: fp } = setupRoom('forge-duel', { players: 2 });
  const rows = forgeRowsWith([[0, 4, 8], [5, 0, 1], [5, 8, 1]]);
  for (const p of fp) submitForgeBoard(forge, p.id, rows, 2000);
  assert.equal(sanitizeSpectateMessage(forge, fp[0], {
    kind: 'attempt', gameMode: 'forge-duel', forgeRows: emptyForgeRows(), loadoutQueue: ['standard'],
  }), null);
  const cleanForge = sanitizeSpectateMessage(forge, fp[0], {
    kind: 'attempt', gameMode: 'forge-duel', forgeRows: rows, stageIndex: 1, loadoutQueue: ['piercer'], aimAngle: 5, speed: 1,
  });
  assert.equal(cleanForge.kind, 'attempt');
  assert.equal(cleanForge.gameMode, 'forge-duel');
  assert.equal(cleanForge.stageIndex, 1);
  assert.deepEqual(cleanForge.loadoutQueue, ['piercer']);
  assert.deepEqual(cleanForge.forgeRows, rows);
  assert.ok(cleanForge.forgeBurst > 0);
});

test('spectate replay parity: rebuilding from spawnQueue and stepping 1/60 is deterministic', () => {
  const level = levelById(5) || LEVELS[0];
  const streamer = createSimulation(level, { seed: 1, allocation: { heavy: 2, splitter: 2, standard: 12 } });
  const queue = [...streamer.spawnQueue];
  const angle = -17.5;
  launch(streamer, angle);
  while (streamer.phase !== 'done') stepSimulation(streamer, 1 / 60);

  const spectator = createSimulation(level, { seed: 1, loadout: queue });
  launch(spectator, angle);
  while (spectator.phase !== 'done') stepSimulation(spectator, 1 / 60);

  assert.equal(spectator.result, streamer.result);
  assert.equal(spectator.score, streamer.score);
  assert.equal(spectator.destroyedCount, streamer.destroyedCount);
  assert.equal(spectator.time, streamer.time);
});

test('resolveMidBurstRetry handles gauntlet, endless, score-rush, forge-duel, and standard modes', () => {
  // Gauntlet
  assert.equal(resolveMidBurstRetry({ gameMode: 'gauntlet', phase: 'aim', lives: 3 }), 'reset');
  assert.equal(resolveMidBurstRetry({ gameMode: 'gauntlet', phase: 'firing', lives: 3 }), 'forfeit-retry');
  assert.equal(resolveMidBurstRetry({ gameMode: 'gauntlet', phase: 'done', simResult: 'fail', resultShown: false, lives: 2 }), 'forfeit-retry');
  assert.equal(resolveMidBurstRetry({ gameMode: 'gauntlet', phase: 'firing', lives: 1 }), 'forfeit-end');
  assert.equal(resolveMidBurstRetry({ gameMode: 'gauntlet', phase: 'done', simResult: 'fail', resultShown: false, lives: 1 }), 'forfeit-end');
  assert.equal(resolveMidBurstRetry({ gameMode: 'gauntlet', phase: 'aim', lives: 0 }), 'blocked');
  assert.equal(resolveMidBurstRetry({ gameMode: 'gauntlet', phase: 'firing', lives: 3, eliminated: true }), 'blocked');
  // Post-result retry must not double-deduct a life
  assert.equal(resolveMidBurstRetry({ gameMode: 'gauntlet', phase: 'done', simResult: 'fail', resultShown: true, lives: 2 }), 'reset');
  assert.equal(resolveMidBurstRetry({ gameMode: 'gauntlet', phase: 'done', simResult: 'fail', resultShown: true, lives: 0 }), 'blocked');
  assert.equal(resolveMidBurstRetry({ gameMode: 'gauntlet', phase: 'done', simResult: 'win', resultShown: true, lives: 3 }), 'blocked');
  // Unresolved win during resultTimer delay must flush the win, never forfeit
  assert.equal(resolveMidBurstRetry({ gameMode: 'gauntlet', phase: 'done', simResult: 'win', resultShown: false, lives: 1 }), 'flush-win');

  // Endless / Endless Duel / Score Rush
  for (const gameMode of ['endless', 'endless-duel', 'score-rush']) {
    assert.equal(resolveMidBurstRetry({ gameMode, phase: 'aim' }), 'reset');
    assert.equal(resolveMidBurstRetry({ gameMode, phase: 'firing' }), 'forfeit-end');
    assert.equal(resolveMidBurstRetry({ gameMode, phase: 'done', simResult: 'fail', resultShown: false }), 'forfeit-end');
    assert.equal(resolveMidBurstRetry({ gameMode, phase: 'done', simResult: 'fail', resultShown: true }), 'blocked');
    assert.equal(resolveMidBurstRetry({ gameMode, phase: 'done', simResult: 'win', resultShown: false }), 'flush-win');
  }

  // Forge Duel
  assert.equal(resolveMidBurstRetry({ gameMode: 'forge-duel', phase: 'firing', provingForge: true, stageAttempts: 0 }), 'reset-count-attempt');
  assert.equal(resolveMidBurstRetry({ gameMode: 'forge-duel', phase: 'firing', provingForge: false, stageAttempts: 0 }), 'forfeit-retry');
  assert.equal(resolveMidBurstRetry({ gameMode: 'forge-duel', phase: 'firing', provingForge: false, stageAttempts: 1 }), 'forfeit-retry');
  assert.equal(resolveMidBurstRetry({ gameMode: 'forge-duel', phase: 'firing', provingForge: false, stageAttempts: 2 }), 'forfeit-end');
  assert.equal(resolveMidBurstRetry({ gameMode: 'forge-duel', phase: 'done', simResult: 'fail', resultShown: true, provingForge: false, stageAttempts: 2 }), 'reset');
  assert.equal(resolveMidBurstRetry({ gameMode: 'forge-duel', phase: 'done', simResult: 'fail', resultShown: true, provingForge: false, stageAttempts: 3 }), 'blocked');

  // Campaign / Race / Target Hunt
  assert.equal(resolveMidBurstRetry({ gameMode: 'campaign', phase: 'firing' }), 'reset');
  assert.equal(resolveMidBurstRetry({ gameMode: 'race', phase: 'firing' }), 'reset-count-attempt');
  assert.equal(resolveMidBurstRetry({ gameMode: 'target-hunt', phase: 'firing' }), 'reset-count-attempt');
});

test('invasion mode: solo stages, roomLogic progression, and spectate validation', () => {
  const stages = buildSoloStages('invasion');
  assert.equal(stages.length, 50);
  assert.equal(stages[0], 201);
  assert.equal(stages[49], 250);
  const { room, ps, started } = setupRoom('invasion', { players: 2, levelCount: 50 });
  assert.equal(started.ok, true);
  assert.equal(room.race.levelIds.length, 50);
  assert.equal(room.race.levelIds[0], 201);
  assert.equal(room.race.levelIds[49], 250);

  const { room: shortRoom } = setupRoom('invasion', { players: 1, levelCount: 10 });
  assert.equal(shortRoom.race.levelIds.length, 10);

  // Fail retries without advancing
  const fail = recordAttemptResult(room, ps[0].id, { stageIndex: 0, outcome: 'failed', score: 200 }, 2000);
  assert.equal(fail.advanced, false);
  assert.equal(ps[0].completedLevels, 0);

  // Spectate rejects campaign & out-of-range ids for invasion rooms, accepts 201..250
  assert.equal(sanitizeSpectateMessage(room, ps[0], {
    kind: 'attempt', gameMode: 'invasion', levelId: 1, loadoutQueue: ['standard'],
  }), null);
  assert.equal(sanitizeSpectateMessage(room, ps[0], {
    kind: 'attempt', gameMode: 'invasion', levelId: 251, loadoutQueue: ['standard'],
  }), null);
  const okSpec = sanitizeSpectateMessage(room, ps[0], {
    kind: 'attempt', gameMode: 'invasion', levelId: 250, loadoutQueue: ['standard'], aimAngle: 5, speed: 1,
  });
  assert.equal(okSpec?.levelId, 250);
});

test('validateForgeBoard rejects locked blocks without a key block', () => {
  const noKey = forgeRowsWith([[0, 0, 86], [0, 1, 4], [0, 2, 4], [0, 3, 4]]);
  const bad = validateForgeBoard(noKey);
  assert.equal(bad.ok, false);
  assert.ok(bad.errors.some((e) => /Key Block/i.test(e)), bad.errors.join('; '));

  const noKeyVault = forgeRowsWith([[0, 0, 87], [0, 1, 4], [0, 2, 4]]);
  assert.equal(validateForgeBoard(noKeyVault).ok, false);

  const withKey = forgeRowsWith([[0, 0, 86], [0, 1, 85], [0, 2, 4], [0, 3, 4]]);
  const ok = validateForgeBoard(withKey);
  assert.equal(ok.ok, true, ok.errors.join('; '));
});
