import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_SETTINGS, THEMES, loadSettings, saveSettings } from '../settings.mjs';
import { HIND_ZAT, loadMatch, matchConfig, changeMatchRules, recordRound, saveMatch, scoreRound, standings } from '../scoring.mjs';
import { archiveMatch } from '../archive.mjs';
import { decodeLiveSnapshot, liveSnapshot } from '../live.mjs';

function memoryStorage() {
  const entries = new Map();
  return { getItem: key => entries.get(key), setItem: (key, value) => entries.set(key, value) };
}

test('six themes, local persistence and default restoration', () => {
  const first = memoryStorage();
  const second = memoryStorage();
  assert.deepEqual(loadSettings(first), DEFAULT_SETTINGS);
  assert.equal(Object.keys(THEMES).length, 6);
  for (const theme of Object.keys(THEMES)) {
    const settings = saveSettings(first, { name: '  الديوانية  ', theme, baseRounds: 7, jokers: 2, penaltyEnabled: false, noExtension: true });
    assert.deepEqual(loadSettings(first), settings);
    assert.equal(settings.name, 'الديوانية');
    assert.equal(settings.noExtension, true);
  }
  assert.deepEqual(loadSettings(second), DEFAULT_SETTINGS);
  assert.deepEqual(saveSettings(first, DEFAULT_SETTINGS), DEFAULT_SETTINGS);
  assert.deepEqual(loadSettings(first), DEFAULT_SETTINGS);
});

for (const [mode, count] of [['teams', 2], ['teams', 3], ['solo', 3], ['solo', 4], ['solo', 5]]) {
  const names = Array.from({ length: count }, (_, i) => 'اسم ' + (i + 1));
  const round = type => ({ type, winner: 0, down: names.map(() => []), penalty: 1 });
  test(`${mode}/${count} supports both schedules, final-round restrictions, and archive/viewer scores`, () => {
    for (const baseRounds of [5, 7]) {
      for (const { specialRound, noExtension } of [
        { specialRound: false, noExtension: false },
        { specialRound: true, noExtension: false },
        { specialRound: true, noExtension: true },
      ]) {
        const match = { id: 'sample', mode, names, baseRounds, jokers: 2, penaltyEnabled: false, noExtension, rounds: [] };
        const config = matchConfig(match);
        const limit = baseRounds + (specialRound && !noExtension ? 2 : 0);
        for (let i = 0; i < limit; i++) {
          if (i === limit - 1) assert.throws(() => recordRound(match.rounds, round(0), i, config), /الخالصة/);
          const next = round(specialRound && (i === baseRounds - 1 || (noExtension && i === 0)) ? 2 : 1);
          if (i === limit - 1) next.down[1] = [10];
          match.rounds = recordRound(match.rounds, next, i, config);
        }
        assert.deepEqual(match.rounds.at(-1).down[1], []);
        assert.equal(standings(match.rounds, config).limit, limit);
        assert.equal(standings(match.rounds, config).complete, true);
        assert.throws(() => recordRound(match.rounds, round(1), limit, config));
        const archived = archiveMatch([], match).entries[0];
        assert.equal(archived.limit, limit);
        const storage = memoryStorage();
        saveMatch(storage, match);
        assert.deepEqual(loadMatch(storage), match);
        const snapshot = decodeLiveSnapshot(JSON.stringify(liveSnapshot(match, undefined,
          { name: 'ديوانية الاختبار', theme: 'navy' })));
        assert.equal(snapshot.limit, limit);
        assert.deepEqual(snapshot.totals, archived.totals);
        assert.deepEqual(snapshot.scores, archived.scores);
        assert.deepEqual(snapshot.brand, { name: 'ديوانية الاختبار', theme: 'navy' });
      }
    }
  });

  test(`${mode}/${count} controls joker wins, loser declarations and penalty independently`, () => {
    const base = { mode, count };
    const off = { ...base, jokers: 2, penaltyEnabled: false };
    const on = { ...base, jokers: 3, penaltyEnabled: true };
    const noPenalty = (mode === 'teams' ? 400 : 200);
    assert.equal(scoreRound(round(1), off)[1], noPenalty);
    assert.equal(scoreRound(round(1), on)[1], noPenalty + (mode === 'teams' && count === 2 ? 0 : 50));
    for (const type of [5, 8]) {
      assert.throws(() => recordRound([], round(type), 0, off), /الجياكر/);
      assert.doesNotThrow(() => recordRound([], round(type), 0, on));
    }
    for (const declaration of [2, 6]) {
      const failed = { ...round(1), failed: [null, declaration] };
      assert.throws(() => recordRound([], failed, 0, off), /الجياكر/);
      assert.doesNotThrow(() => recordRound([], failed, 0, on));
    }
    assert.doesNotThrow(() => recordRound([], { ...round(1), failed: [null, 1] }, 0, off));
  });
}

test('legacy saves keep their rules and nine-round undo and early television finish survive', () => {
  const storage = memoryStorage();
  const round = { type: 2, winner: 0, down: [[], []] };
  const match = { mode: 'teams', names: ['ألف', 'باء'], jokers: 2, rounds: [round] };
  saveMatch(storage, match);
  assert.deepEqual(loadMatch(storage), match);
  const nine = { ...match, baseRounds: 7, rounds: Array(8).fill(round), redo: [round] };
  saveMatch(storage, nine);
  assert.deepEqual(loadMatch(storage), nine);
  const early = { ...nine, rounds: [round, { type: HIND_ZAT, winner: 1 }] };
  assert.equal(decodeLiveSnapshot(JSON.stringify(liveSnapshot(early))).scheduledLimit, 9);
});

test('mid-match rule changes preserve the ledger, redo, and previous scoring rules', () => {
  const special = { type: 5, winner: 0, penalty: 1, down: [[], [10], []] };
  const ordinary = { type: 1, winner: 2 };
  const original = { id: 'mid-match', names: ['ألف', 'باء', 'جيم'], rounds: [special, ...Array(5).fill(ordinary)], redo: [ordinary] };
  const originalConfig = matchConfig(original);
  const changed = changeMatchRules(original, { baseRounds: 9, jokers: 2, penaltyEnabled: false, noExtension: false });
  const storage = memoryStorage();
  saveMatch(storage, changed);
  const restored = loadMatch(storage);
  const config = matchConfig(restored);
  assert.deepEqual(restored.names, original.names);
  assert.equal(restored.redo.length, 1);
  assert.deepEqual(standings(restored.rounds, config).totals, standings(original.rounds, originalConfig).totals);
  assert.doesNotThrow(() => recordRound(restored.rounds, special, 0, config));
  assert.throws(() => recordRound(restored.rounds, special, 6, config), /الجياكر/);
  const shortened = changeMatchRules(restored, { baseRounds: 5, jokers: 2, penaltyEnabled: false, noExtension: true });
  saveMatch(storage, shortened);
  const reopenedFromStorage = loadMatch(storage);
  assert.equal(reopenedFromStorage.rounds.length, 6);
  assert.equal(reopenedFromStorage.redo.length, 1);
  const snapshot = decodeLiveSnapshot(JSON.stringify(liveSnapshot(reopenedFromStorage)));
  assert.equal(snapshot.complete, true);
  assert.equal(snapshot.limit, 5);
  assert.equal(snapshot.scores.length, 6);
  assert.deepEqual(snapshot.scores[0], scoreRound(special, originalConfig));
});
