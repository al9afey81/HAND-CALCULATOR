import assert from 'node:assert/strict';
import { test } from 'node:test';
import { liveSnapshot, decodeLiveSnapshot } from '../live.mjs';
import { loadMatch, matchConfig, recommendationText, recordRound, saveMatch, scoreGaps, scoreRound, standings } from '../scoring.mjs';
import { loadSettings, matchRules, saveSettings } from '../settings.mjs';

const names = ['العمدة', 'الزعيم', 'النخبة'];
const teams = { mode: 'teams', count: 3 };
const game = (type = 1) => ({ winner: 0, type, down: [[], [], []] });
const roundsWith = (totals, played, extended = false) =>
  Array.from({ length: played }, (_, i) => ({ ...game(extended && i === 0 ? 2 : 1), overrides: i === 0 ? totals : [0, 0, 0] }));

function wording(rounds, config = teams, labels = names) {
  const current = standings(rounds, config);
  const leaders = current.totals.flatMap((total, index) => total === Math.min(...current.totals) ? [index] : []);
  return scoreGaps(rounds, config, current)?.map((entry, index) => {
    if (!entry.gap) return '';
    const { advice, chase } = recommendationText(labels, entry, config, leaders);
    return `يا ${labels[index]}، ${advice}${chase ? ' ' + chase : ''}`;
  });
}

test('all nine named winning recommendations use actual team names and the simplest legal win', () => {
  const cases = [
    [200,'خالصة'],[300,'هند عادي'],[600,'هند جيكر أو لون'],[1000,'إعلان جيكر'],
    [2000,'إعلان جيكر ولون'],[3000,'إعلان جيكرين'],[4000,'إعلان جيكرين ولون'],
    [5000,'إعلان ثلاث جياكر'],[6000,'إعلان ثلاث جياكر ولون'],
  ];
  for (const [gap,label] of cases) {
    assert.equal(wording(roundsWith([0, gap, gap + 1], 3), { ...teams, penaltyEnabled: false })[1], `يا الزعيم، يبيلكم ${label} وتصيدون العمدة`);
  }
  assert.equal(wording(roundsWith([0, 460, 900], 3))[1], 'يا الزعيم، يبيلكم هند عادي وعطوا الشرهة للعمدة وتصيدون العمدة');
  assert.equal(wording(roundsWith([400, 0, 300], 3), teams, ['النور', 'الصقر', 'الرعد'])[2],
    'يا الرعد، يبيلكم هند عادي وتصيدون الصقر');
  assert.equal(wording(roundsWith([0, 0, 300], 3))[2], 'يا النخبة، يبيلكم هند عادي وتصيدون العمدة والزعيم');
  assert.equal(wording(roundsWith([0, 200, 400], 3), { mode: 'solo', count: 3 })[1],
    'يا الزعيم، يبيلك هند عادي وتصيد العمدة');
  assert.equal(wording(roundsWith([0, 100, 200], 2)), undefined);
  assert.equal(wording(roundsWith([0, 230, 400], 3))[1], 'يا الزعيم، يبيلكم هند عادي وتصيدون العمدة');
  const beforeEdit = roundsWith([0, 300, 400], 3);
  const edited = recordRound(beforeEdit, { ...game(), overrides: [400, 0, 300] }, 0, teams);
  assert.equal(wording(edited)[2], 'يا النخبة، يبيلكم هند عادي وتصيدون الزعيم');
});

test('last place jokes use real names, strict overtaking, exact emoji, and the scheduled last round', () => {
  for (const [baseRounds, played, extended] of [[5,4,false],[5,6,true],[7,6,false],[7,8,true],[9,8,false]]) {
    const config = { ...teams, baseRounds };
    const round = totals => wording(roundsWith(totals, played, extended), config)[2];
    assert.equal(round([0,1100,1500]), 'يا النخبة، يبيلكم إعلان جيكر وتصيدون العمدة');
    assert.equal(round([0,2750,3200]), 'يا النخبة، يبيلكم إعلان جيكرين وتصيدون العمدة، وإذا تبون تقعدون على الطاولة هنّدوا هند عادي 😜');
    assert.equal(round([0,2710,3200]), baseRounds === 9
      ? 'يا النخبة، يبيلكم إعلان جيكرين وتصيدون العمدة'
      : 'يا النخبة، يبيلكم إعلان جيكرين وتصيدون العمدة، وإذا تبون تقعدون على الطاولة هنّدوا هند عادي وعطوا الشرهة للزعيم 😜');
    assert.equal(round([0,500,10000]), 'يا النخبة، يمدحون التيك توك، روحوا تفرجوا عليه 🤣');
    assert.doesNotMatch(wording(roundsWith([0,2750,3200], played-1, extended), config)[2], /😜|🤣/);
    assert.doesNotMatch(wording(roundsWith([0,3200,3200], played, extended), config)[2], /😜|🤣/);
    assert.equal(wording(roundsWith([0,2750,3200], played+1, extended), config), undefined);
  }
  const lines = wording(roundsWith([0,3450,3900], 4));
  assert.doesNotMatch(lines[1], /😜|🤣/);
  assert.equal(lines[2], 'يا النخبة، يبيلكم إعلان جيكرين وعطوا الشرهة للعمدة وتصيدون العمدة، وإذا تبون تقعدون على الطاولة هنّدوا هند عادي 😜');
});

test('a fixed nine-round match suppresses penalty and third joker independently of settings or extensions', () => {
  const store = new Map();
  const storage = { getItem: key => store.get(key), setItem: (key,value) => store.set(key,value) };
  saveSettings(storage, { baseRounds: 9, jokers: 3, penaltyEnabled: true });
  assert.equal(loadSettings(storage).baseRounds, 9);
  assert.deepEqual(matchRules(loadSettings(storage)), {baseRounds:9,jokers:2,penaltyEnabled:false,noExtension:false});
  const fixed = { ...teams, baseRounds: 9, jokers: 3, penaltyEnabled: true };
  assert.equal(scoreRound({ ...game(), penalty:1 },fixed)[1],400);
  for (const illegal of [game(5), game(8), { ...game(), failed: [null,2] }, { ...game(), failed: [null,6] }]) {
    assert.throws(()=>recordRound([],illegal,0,fixed),/الجياكر/);
  }
  const rounds = Array.from({length:9},()=>game(4));
  assert.equal(standings(rounds,fixed).limit,9);
  assert.throws(()=>recordRound(rounds,game(),9,fixed));
  const match = { ...fixed, names, rounds };
  saveMatch(storage,match);
  assert.deepEqual(loadMatch(storage).rounds,rounds);
  assert.equal(matchConfig(loadMatch(storage)).baseRounds,9);
  const extended = { ...teams, baseRounds: 7, jokers: 3, penaltyEnabled: true };
  assert.equal(standings([game(5)],extended).limit,9);
  assert.equal(scoreRound({ ...game(), penalty:1 },extended)[1],450);
  const paths = roundsWith([0,2710,3200],8);
  const snapshot = decodeLiveSnapshot(JSON.stringify(liveSnapshot({ ...match, rounds:paths })));
  assert.equal(snapshot.limit,9);
  assert.deepEqual(snapshot.gaps,scoreGaps(paths,fixed));
  assert.doesNotMatch(wording(roundsWith([0,4900,5300],8),fixed).join(' '),/الشرهة|ثلاث جياكر/);
});
