import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_GAME_CONFIG,
  DEFAULT_RACE_LEVELS,
  MAX_ROOM_PLAYERS,
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
  buildRaceLevelIds,
  formatGameConfigSummary,
  formatRaceTime,
  formatRaceTimePrecise,
  generateRoomCode,
  hashSeedString,
  isDefaultGameConfig,
  normalizeRoomCode,
  sanitizeGameConfig,
  sanitizePlayerName,
  sortRaceStandings,
} from '../src/net/protocol.js';
import {
  createInitialRoom,
  handlePlayerDisconnect,
  isRoomActiveForCollision,
  joinRoomPlayer,
  recordLevelCleared,
  returnToLobby,
  startRace,
  toPublicRoom,
  updateLobbyConfig,
} from '../src/net/roomLogic.js';
import { LEVELS } from '../src/levels.js';

function makeIdFactory() {
  let n = 1;
  return (prefix) => `${prefix}-${n++}`;
}

test('room code generation and normalization', () => {
  for (let i = 0; i < 30; i++) {
    const code = generateRoomCode();
    assert.equal(code.length, ROOM_CODE_LENGTH);
    for (const ch of code) {
      assert.ok(ROOM_CODE_ALPHABET.includes(ch), `Unexpected char ${ch}`);
    }
  }
  assert.equal(normalizeRoomCode(' ab12 '), 'AB12');
  assert.equal(normalizeRoomCode('a-b 34'), 'AB34');
  assert.equal(normalizeRoomCode('ABC'), null);
  assert.equal(normalizeRoomCode('ABCDE'), null);
  assert.equal(normalizeRoomCode(''), null);
  assert.equal(normalizeRoomCode(null), null);
});

test('sanitizePlayerName and hashSeedString', () => {
  assert.equal(sanitizePlayerName('  Alice   Bob  '), 'Alice Bob');
  assert.equal(sanitizePlayerName('   '), 'Player');
  assert.equal(sanitizePlayerName('A'.repeat(40)).length, 16);
  assert.equal(hashSeedString('42', 99), 42);
  assert.equal(hashSeedString('', 99), 99);
  assert.equal(hashSeedString('weekly-cup'), hashSeedString('weekly-cup'));
  assert.notEqual(hashSeedString('cup-a'), hashSeedString('cup-b'));
});

test('buildRaceLevelIds: campaign, escalating, random all valid and unique', () => {
  const validIds = new Set(LEVELS.map((l) => l.id));

  const seq = buildRaceLevelIds({ levelCount: 5, courseMode: 'campaign', startLevel: 148 });
  assert.deepEqual(seq, [148, 149, 150, 1, 2]);
  for (const id of seq) assert.ok(validIds.has(id));

  const esc1 = buildRaceLevelIds({ levelCount: 10, courseMode: 'escalating', seed: 12345 });
  const esc2 = buildRaceLevelIds({ levelCount: 10, courseMode: 'escalating', seed: 12345 });
  const esc3 = buildRaceLevelIds({ levelCount: 10, courseMode: 'escalating', seed: 99999 });
  assert.deepEqual(esc1, esc2);
  assert.notDeepEqual(esc1, esc3);
  assert.equal(esc1.length, 10);
  assert.equal(new Set(esc1).size, 10);
  for (let i = 1; i < esc1.length; i++) assert.ok(esc1[i] > esc1[i - 1]);
  for (const id of esc1) assert.ok(validIds.has(id));

  const rnd1 = buildRaceLevelIds({ levelCount: 15, courseMode: 'random', seed: 777 });
  const rnd2 = buildRaceLevelIds({ levelCount: 15, courseMode: 'random', seed: 777 });
  assert.deepEqual(rnd1, rnd2);
  assert.equal(rnd1.length, 15);
  assert.equal(new Set(rnd1).size, 15);
  for (const id of rnd1) assert.ok(validIds.has(id));
});

test('formatRaceTime and formatRaceTimePrecise', () => {
  assert.equal(formatRaceTime(0), '00:00');
  assert.equal(formatRaceTime(65_400), '01:05');
  assert.equal(formatRaceTimePrecise(65_430), '01:05.4');
});

test('game config persistence helpers: defaults, sanitize, equality, summary', () => {
  const room = createInitialRoom('TEST', 0);
  assert.deepEqual(DEFAULT_GAME_CONFIG, room.config);

  assert.deepEqual(sanitizeGameConfig(null), DEFAULT_GAME_CONFIG);
  assert.deepEqual(sanitizeGameConfig(undefined), DEFAULT_GAME_CONFIG);
  assert.equal(isDefaultGameConfig({}), true);
  assert.equal(isDefaultGameConfig({ ...DEFAULT_GAME_CONFIG }), true);

  const sanitized = sanitizeGameConfig({
    gameMode: 'gauntlet',
    levelCount: 999,
    courseMode: 'random',
    startLevel: -5,
    seedRaw: `  ${'X'.repeat(40)}  `,
    budgetPct: 50,
    loadoutPreset: 'heavy',
    lockLoadout: true,
  });
  assert.deepEqual(sanitized, {
    gameMode: 'gauntlet',
    levelCount: 150,
    courseMode: 'random',
    startLevel: 1,
    seedRaw: 'X'.repeat(32),
    budgetPct: 50,
    loadoutPreset: 'heavy',
    lockLoadout: true,
  });
  assert.equal(isDefaultGameConfig(sanitized), false);

  const invalid = sanitizeGameConfig({
    gameMode: 'bogus',
    levelCount: 'nope',
    courseMode: 'invalid',
    startLevel: 500,
    seedRaw: 123,
    budgetPct: 33,
    loadoutPreset: 'mythic',
    lockLoadout: 'yes',
  });
  assert.deepEqual(invalid, {
    ...DEFAULT_GAME_CONFIG,
    startLevel: 150,
  });

  assert.equal(formatGameConfigSummary(DEFAULT_GAME_CONFIG), 'Race · 10 levels · Campaign (Lv 1)');
  assert.equal(
    formatGameConfigSummary({ gameMode: 'score-rush', levelCount: 5, courseMode: 'escalating', seedRaw: 'cup-1' }),
    'Score Rush · 5 levels · Escalating · Seed "cup-1"',
  );
  assert.equal(
    formatGameConfigSummary({ gameMode: 'gauntlet', levelCount: 10, budgetPct: 75, lockLoadout: false }),
    'Gauntlet · 10 levels · 75% burst · Free loadout',
  );
  assert.equal(
    formatGameConfigSummary({ gameMode: 'gauntlet', levelCount: 15, budgetPct: 50, loadoutPreset: 'heavy', lockLoadout: true }),
    'Gauntlet · 15 levels · 50% burst · Locked: Heavy',
  );
  assert.equal(
    formatGameConfigSummary({ gameMode: 'target-hunt', levelCount: 3, courseMode: 'campaign', startLevel: 12 }),
    'Target Hunt · 3 levels · Campaign',
  );
  assert.equal(formatGameConfigSummary({ gameMode: 'endless-duel' }), 'Endless Duel · Shared seed');
  assert.equal(formatGameConfigSummary({ gameMode: 'forge-duel' }), 'Forge Duel · Build & break');
});

test('roomLogic: uninitialized room rejected and 1-4P capacity enforced', () => {
  const makeId = makeIdFactory();
  const bad = joinRoomPlayer(null, { name: 'A', makeId });
  assert.equal(bad.ok, false);
  assert.match(bad.error, /not found/i);

  const room = createInitialRoom('ABCD', 1000);
  assert.equal(isRoomActiveForCollision(room, 1000), false);
  const colors = new Set();
  for (let i = 0; i < MAX_ROOM_PLAYERS; i++) {
    const res = joinRoomPlayer(room, { name: `P${i + 1}`, makeId, now: 1000 + i });
    assert.equal(res.ok, true);
    colors.add(res.player.color);
  }
  assert.equal(colors.size, MAX_ROOM_PLAYERS);
  assert.equal(isRoomActiveForCollision(room, 2000), true);
  assert.equal(isRoomActiveForCollision(room, 1000 + 7 * 3600 * 1000), false);

  const fifth = joinRoomPlayer(room, { name: 'P5', makeId });
  assert.equal(fifth.ok, false);
  assert.match(fifth.error, /full/i);
});

test('roomLogic: host config permissions, solo start, and guest ready gate', () => {
  const makeId = makeIdFactory();
  const room = createInitialRoom('RACE', 0);
  const p1 = joinRoomPlayer(room, { name: 'Host', makeId }).player;
  assert.equal(room.hostId, p1.id);
  assert.equal(room.config.levelCount, DEFAULT_RACE_LEVELS);

  // Solo 1P race can start immediately
  updateLobbyConfig(room, p1.id, { levelCount: 3, courseMode: 'escalating', seedRaw: 'cup1' });
  const soloStart = startRace(room, p1.id, 1000);
  assert.equal(soloStart.ok, true);
  assert.equal(room.status, 'RACING');
  assert.equal(room.race.levelIds.length, 3);
  assert.equal(returnToLobby(room, p1.id).ok, true);

  // Add guest; guest cannot alter host config and must ready before start
  const p2 = joinRoomPlayer(room, { name: 'Guest', makeId }).player;
  assert.equal(p2.ready, false);
  updateLobbyConfig(room, p2.id, { levelCount: 50, courseMode: 'random' });
  assert.equal(room.config.levelCount, 3);
  assert.equal(room.config.courseMode, 'escalating');

  const blocked = startRace(room, p1.id, 2000);
  assert.equal(blocked.ok, false);
  assert.match(blocked.error, /ready/i);

  assert.equal(startRace(room, p2.id, 2000).ok, false);
  updateLobbyConfig(room, p2.id, { ready: true });
  assert.equal(startRace(room, p1.id, 2000).ok, true);
  assert.equal(room.status, 'RACING');
});

test('roomLogic: race progression, idempotency, reconnect, winner, and standings', () => {
  const makeId = makeIdFactory();
  const room = createInitialRoom('FAST', 0);
  const p1 = joinRoomPlayer(room, { name: 'Alpha', makeId }).player;
  const p2 = joinRoomPlayer(room, { name: 'Beta', makeId }).player;
  const p3 = joinRoomPlayer(room, { name: 'Gamma', makeId }).player;
  updateLobbyConfig(room, p1.id, { levelCount: 3, courseMode: 'campaign', startLevel: 1 });
  updateLobbyConfig(room, p2.id, { ready: true });
  updateLobbyConfig(room, p3.id, { ready: true });
  assert.equal(startRace(room, p1.id, 1000).ok, true);

  // Mid-race new join rejected; reconnect with token succeeds
  const late = joinRoomPlayer(room, { name: 'Late', makeId });
  assert.equal(late.ok, false);
  assert.match(late.error, /in progress/i);

  handlePlayerDisconnect(room, p2.id, { explicitLeave: false });
  assert.equal(p2.connected, false);
  const recon = joinRoomPlayer(room, { name: 'Beta', reconnectToken: p2.reconnectToken, makeId });
  assert.equal(recon.ok, true);
  assert.equal(recon.reconnected, true);
  assert.equal(p2.connected, true);

  // Out-of-order stage report rejected
  assert.equal(recordLevelCleared(room, p1.id, { stageIndex: 2, score: 100 }, 2000).ok, false);

  // Valid advances + duplicate idempotency
  const a1 = recordLevelCleared(room, p1.id, { stageIndex: 0, score: 500, attemptsDelta: 2 }, 3000);
  assert.equal(a1.advanced, true);
  assert.equal(a1.finishedRace, false);
  const dup = recordLevelCleared(room, p1.id, { stageIndex: 0, score: 999 }, 3100);
  assert.equal(dup.ok, true);
  assert.equal(dup.advanced, false);
  assert.equal(p1.completedLevels, 1);
  assert.equal(p1.score, 500);

  // Beta advances faster to stage 1, Gamma stays at 0
  recordLevelCleared(room, p2.id, { stageIndex: 0, score: 400, attemptsDelta: 1 }, 2500);
  recordLevelCleared(room, p1.id, { stageIndex: 1, score: 600, attemptsDelta: 1 }, 5000);

  // Beta finishes stage 1 then 2 to win first? No, Alpha hits stage 2 first
  const win = recordLevelCleared(room, p1.id, { stageIndex: 2, score: 700, attemptsDelta: 1 }, 8000);
  assert.equal(win.finishedRace, true);
  assert.equal(room.status, 'FINISHED');
  assert.equal(room.race.winnerId, p1.id);
  assert.equal(p1.finishRank, 1);
  assert.equal(p1.finishMs, 7000);
  assert.equal(p1.score, 1800);
  assert.equal(p1.attempts, 4);

  const pub = toPublicRoom(room, 9000);
  for (const p of pub.players) assert.equal('reconnectToken' in p, false);

  const standings = sortRaceStandings(pub.players);
  assert.deepEqual(standings.map((p) => p.name), ['Alpha', 'Beta', 'Gamma']);

  // Host disconnect promotes next connected player so rematch never soft-locks
  handlePlayerDisconnect(room, p1.id, { explicitLeave: true });
  assert.equal(room.hostId, p2.id);
  assert.equal(returnToLobby(room, p2.id).ok, true);
  assert.equal(room.status, 'LOBBY');
  assert.equal(room.players.length, 2); // p1 pruned
  assert.equal(room.players[0].ready, true); // new host ready
});
