export const TYPES = [
  { label: 'خالصة', factor: 1, jokers: 0 },
  { label: 'هند عادي', factor: 2, jokers: 0 },
  { label: 'هند جيكر أو لون', factor: 4, jokers: null },
  ...[
    [1, false, 'جوكر'], [2, false, 'جوكرين'], [3, false, 'ثلاث جواكر'],
    [1, true, 'جوكر'], [2, true, 'جوكرين'], [3, true, 'ثلاث جواكر'],
  ].map(([jokers, color, label]) => ({
    label: `إعلان ${label}${color ? ' ولون' : ''}`,
    jokers,
    factor: jokers * 8 + (color ? 4 : 0),
  })),
  { label: 'هند زات', factor: 0, jokers: 0 },
];

export const HIND_ZAT = TYPES.length - 1;

export function latinDigits(value) {
  const digits = '٠١٢٣٤٥٦٧٨٩';
  return String(value ?? '').replace(/[٠-٩۰-۹]/g, digit =>
    String(digits.includes(digit) ? digits.indexOf(digit) : digit.charCodeAt(0) - 1776)
  );
}

function normalizedNumber(value) {
  return latinDigits(value).trim().replace('٫', '.');
}

export function cardValue(value) {
  const normalized = normalizedNumber(value);
  const number = Number(normalized);
  if (!/^\d+(?:\.\d+)?$/.test(normalized) || !Number.isFinite(number)) {
    throw new Error('أدخل نقاط الورق بقيمة رقمية غير سالبة لكل لاعب نازل.');
  }
  return number;
}

export function manualValue(value) {
  const normalized = normalizedNumber(value).replace('−', '-');
  const number = Number(normalized);
  if (!/^[+-]?\d+(?:\.\d+)?$/.test(normalized) || !Number.isFinite(number)) {
    throw new Error('أدخل قيمة رقمية صالحة للتعديل اليدوي.');
  }
  return number;
}

export const FAILED_DECLARATIONS = [
  { label: 'جوكر', jokers: 1, units: 1 },
  { label: 'جوكرين', jokers: 2, units: 2 },
  { label: 'ثلاث جواكر', jokers: 3, units: 3 },
  { label: 'لون', jokers: 0, units: 1 },
  { label: 'جوكر ولون', jokers: 1, units: 2 },
  { label: 'جوكرين ولون', jokers: 2, units: 3 },
  { label: 'ثلاث جواكر ولون', jokers: 3, units: 4 },
];

export function failedDeclarationPenalty(declaration) {
  if (declaration == null) return 0;
  return FAILED_DECLARATIONS[declaration]?.units * 200;
}

export function jokerLimit({ jokers, baseRounds } = {}) {
  return baseRounds === 9 || jokers === 2 ? 2 : 3;
}

export function jokerCapacity(round, config) {
  const rule = TYPES[round.type];
  if (!rule) return null;
  if (round.type === HIND_ZAT) return 0;
  // A combined win does not reserve a joker unless an older round recorded one.
  const jokers = rule.jokers ?? round.jokerCount ?? 0;
  return rule.jokers !== null || jokers === 0 || jokers === 1 ? jokerLimit(config) - jokers : null;
}

export function hasLoserDeclaration({ failed, winner }) {
  return failed?.some((value, index) => index !== winner && value != null) ?? false;
}

export function declaredJokers(round, except) {
  return (round.failed ?? []).reduce((sum, declaration, index) =>
    index === round.winner || index === except ? sum : sum + (FAILED_DECLARATIONS[declaration]?.jokers ?? 0), 0);
}

export function roundLimit(rounds, { baseRounds, noExtension = false } = {}) {
  if (baseRounds === 9) return 9;
  const base = baseRounds === 7 ? 7 : 5;
  return base + (!noExtension && rounds.some(round => TYPES[round.type]?.factor >= 4) ? 2 : 0);
}

export function allowsKhalasa(rounds, index, config) {
  const limit = roundLimit(rounds.filter((_, position) => position !== index), config);
  return rounds[index]?.scoring?.khalasaAllowed ?? (index !== limit - 1);
}

export function allowsDown(index, limit) {
  return index !== limit - 1;
}

function participants({ mode = 'teams', count = 3 } = {}) {
  const allowed = mode === 'teams' ? [2, 3] : mode === 'solo' ? [3, 4, 5] : [];
  if (!allowed.includes(count)) throw new Error('عدد المشاركين غير صالح.');
  return Array.from({ length: count }, (_, index) => index);
}

export function allowsPenalty({ mode = 'teams', count = 3, penaltyEnabled = true, baseRounds } = {}) {
  return baseRounds !== 9 && penaltyEnabled && (mode !== 'teams' || count !== 2);
}

export function scoreRound(round, config, downAllowed = true) {
  if (round.scoring) {
    config = { ...config, ...round.scoring };
    downAllowed = round.scoring.downAllowed;
  }
  const { winner, type, failed = [], overrides = [] } = round;
  const penalty = allowsPenalty(config) ? round.penalty ?? null : null;
  const positions = participants(config);
  const seats = config?.mode === 'solo' ? 1 : 2;
  const down = round.down ?? positions.map(() => []);
  const rule = TYPES[type];
  if (!Number.isInteger(type) || !rule || !positions.includes(winner)) throw new Error('اختر الفائز ونوع الفوز.');
  if (type === HIND_ZAT) return positions.map(() => 0);
  if (jokerLimit(config) === 2 && (rule.jokers === 3
      || failed.some((declaration, index) => index !== winner && FAILED_DECLARATIONS[declaration]?.jokers === 3)
      || (hasLoserDeclaration(round) && (declaredJokers(round) > (jokerCapacity(round, config) ?? -1)
        || jokerCapacity(round, config) === 0)))) {
    throw new Error('الإعلان يتجاوز عدد الجياكر المتاحة.');
  }
  if (!Array.isArray(down) || down.length !== positions.length || (penalty !== null && !positions.includes(penalty))) {
    throw new Error('بيانات اللعبة غير صالحة.');
  }
  const { factor } = rule;
  return positions.map(index => {
    const hands = downAllowed ? down[index] : [];
    if (!Array.isArray(hands) || hands.length > seats) throw new Error('عدد النازلين غير صالح.');
    let score = -30 * factor;
    if (index !== winner) {
      score = (seats - hands.length) * 100 * factor
        + hands.reduce((sum, hand) => sum + cardValue(hand), 0) * factor
        + (factor > 1 && penalty === index ? 25 * factor : 0)
        + failedDeclarationPenalty(failed[index]);
    }
    if (!Number.isFinite(score)) throw new Error('نقاط اللعبة غير صالحة أو كبيرة جداً.');
    return overrides[index] == null ? score : manualValue(overrides[index]);
  });
}

export function rankScores(totals, scores) {
  const history = [];
  let previous = totals.map(() => 0);
  for (const scoresInRound of scores.slice(0, -1)) {
    previous = previous.map((total, index) => total + scoresInRound[index]);
    history.unshift(previous);
  }
  const snapshots = [totals, ...history];
  return totals.map((_, player) => totals.filter((_, other) => {
    const distinct = snapshots.find(points => points[other] !== points[player]);
    return distinct && distinct[other] < distinct[player];
  }).length);
}

export function standings(rounds, config) {
  const positions = participants(config);
  const scoringLimit = roundLimit(rounds, config);
  const zatIndex = rounds.slice(0, scoringLimit).findIndex(round => round.type === HIND_ZAT);
  const limit = zatIndex === -1 ? scoringLimit : zatIndex + 1;
  const active = rounds.slice(0, limit);
  const scores = active.map((round, index) => scoreRound(round, config, allowsDown(index, scoringLimit)));
  const totals = scores.reduce((totals, row) => row.map((score, index) => totals[index] + score), positions.map(() => 0));
  const ranks = rankScores(totals, scores);
  const complete = active.length === limit;
  const winners = zatIndex !== -1 ? [rounds[zatIndex].winner] : complete ? positions.filter(index => ranks[index] === 0) : [];
  return { limit, totals, ranks, complete, winners, ...(zatIndex !== -1 ? { reason: 'hind-zat' } : {}) };
}

export function recordRound(rounds, round, index = rounds.length, config) {
  if (!Number.isInteger(index) || index < 0 || index > rounds.length
      || (index === rounds.length && standings(rounds, config).complete)) {
    throw new Error('لا يمكن إضافة هذه اللعبة.');
  }
  if (round.type === 0 && !allowsKhalasa(rounds, index, config)) {
    throw new Error('لا يمكن اعتماد الخالصة في اللعبة الأخيرة.');
  }
  const updated = rounds.slice();
  if (round.type === HIND_ZAT) {
    if (index >= standings(rounds, config).limit) throw new Error('هند زات متاح للعبات النشطة.');
    round = { type: HIND_ZAT, winner: round.winner };
  }
  const scoring = rounds[index]?.scoring;
  if (scoring) round = { ...round, scoring };
  const capacity = jokerCapacity(round, scoring ? { ...config, ...scoring } : config);
  if (hasLoserDeclaration(round)) {
    if (capacity === null || capacity === 0 || declaredJokers(round) > capacity) {
      throw new Error('الإعلان يتجاوز عدد الجياكر المتاحة.');
    }
  }
  updated[index] = round;
  const downAllowed = scoring?.downAllowed ?? allowsDown(index, roundLimit(updated, config));
  updated[index] = downAllowed ? round : { ...round, down: participants(config).map(() => []) };
  scoreRound(updated[index], config, downAllowed);
  if (standings(updated, config).totals.some(total => !Number.isFinite(total))) {
    throw new Error('مجموع النقاط كبير جداً.');
  }
  return updated;
}

// Compare a fully scored next round with every opponent. Unentered down cards
// and failed declarations are omitted from the forecast.
export function scoreGaps(rounds, config, current = standings(rounds, config)) {
  if (current.complete || rounds.length < 3) return;
  const { totals } = current;
  const leaderTotal = Math.min(...totals);
  const positions = participants(config);
  const penaltyAllowed = allowsPenalty(config);
  const lastRound = rounds.length === current.limit - 1;
  const types = TYPES.map((rule, type) => ({ ...rule, type }))
    .filter(({ type, jokers }) => type !== HIND_ZAT && (type !== 0 || allowsKhalasa(rounds, rounds.length, config))
      && (jokers === null || jokers <= jokerLimit(config)))
    .sort((a, b) => a.factor - b.factor);

  return totals.map((total, winner) => {
    const gap = Math.min(Number.MAX_VALUE, total - leaderTotal);
    if (gap === 0) return { gap };

    const opponents = positions.filter(index => index !== winner)
      .sort((a, b) => totals[a] - totals[b]);
    const canStay = lastRound && opponents.length >= 2 && opponents.every(index => totals[index] < total)
      && totals[opponents[0]] < totals[opponents[1]];
    let tableWin;
    for (const { type, factor } of types) {
      for (const penalty of penaltyAllowed && factor > 1 ? [null, ...opponents] : [null]) {
        const round = { winner, type, penalty };
        try {
          const next = standings(recordRound(rounds, round, rounds.length, config), config);
          const outcome = { gap, type, ...(penalty === null ? {} : { penalty }) };
            if (opponents.every(index => next.totals[winner] < next.totals[index])) {
            if (canStay && config.mode === 'teams' && config.count === 3 && factor > TYPES[3].factor) {
              const second = opponents[1];
              for (const stayPenalty of penaltyAllowed ? [null, second] : [null]) {
                const ordinary = scoreRound({ type: 1, winner, penalty: stayPenalty }, config, false);
                const lastTotal = total + ordinary[winner];
                const secondTotal = totals[second] + ordinary[second];
                if (Number.isFinite(lastTotal) && Number.isFinite(secondTotal) && lastTotal < secondTotal) {
                  return { ...outcome, stay: { ...(stayPenalty === null ? {} : { penalty: stayPenalty }) } };
                }
              }
            }
            return outcome;
          }
          if (canStay && next.totals[winner] < next.totals[opponents[1]]) {
            tableWin ??= { ...outcome, table: true };
          }
        } catch (error) {
          // A hypothetical score can overflow when existing totals include very large manual adjustments.
          if (error.message !== 'مجموع النقاط كبير جداً.') throw error;
        }
      }
    }
    return tableWin ?? { gap, ...(canStay ? { out: true } : {}) };
  });
}

export function recommendationText(names, entry, config, leader) {
  const plural = config.mode === 'teams';
  if (entry.out) {
    return { advice: plural ? 'يمدحون التيك توك، روحوا تفرجوا عليه 🤣' : 'يمدحون التيك توك، روح تفرج عليه 🤣' };
  }
  const leaders = Array.isArray(leader) ? leader.map(index => names[index]).join(' و') : names[leader];
  if (entry.type === undefined || entry.table) {
    return { advice: `ما يكفي${plural ? 'كم' : 'ك'} فوز واحد بالنقاط لتجاوز ${leaders ?? 'المتصدر'}` };
  }
  const penaltyText = index => {
    const recipient = allowsPenalty(config) ? names[index] : undefined;
    if (!recipient) return '';
    return ` و${plural ? 'عطوا' : 'عط'} الشرهة ${recipient.startsWith('ال') ? 'ل' + recipient.slice(1) : 'لـ' + recipient}`;
  };
  const rule = TYPES[entry.type].label.replace('جوكر', 'جيكر').replace('ثلاث جواكر', 'ثلاث جياكر');
  const advice = `${plural ? 'يبيلكم' : 'يبيلك'} ${rule}${penaltyText(entry.penalty)}`;
  const stay = entry.stay
    ? `، وإذا تبون تقعدون على الطاولة هنّدوا هند عادي${penaltyText(entry.stay.penalty)} 😜` : '';
  const chase = leaders ? `وتصيد${plural ? 'ون' : ''} ${leaders}${stay}` : '';
  return { advice, chase };
}

export function removeRound(rounds, index = rounds.length - 1) {
  return rounds.filter((_, position) => position !== index);
}

export const STORAGE_KEY = 'hind-calculator.v1';

export function matchConfig(match) {
  return {
    mode: match.mode ?? 'teams', count: match.names.length, jokers: match.jokers,
    baseRounds: match.baseRounds, penaltyEnabled: match.penaltyEnabled, noExtension: match.noExtension,
  };
}

export function changeMatchRules(match, rules) {
  if (Object.keys(rules).every(key => match[key] === rules[key])) return match;

  const config = matchConfig(match);
  const redo = match.redo ?? [];
  const all = [...match.rounds, ...redo];
  const currentLimit = roundLimit(match.rounds, config);
  const redoLimit = roundLimit(all, config);
  const preserveRound = (round, index) => round.scoring ? round : {
    ...round,
    scoring: {
      baseRounds: config.baseRounds ?? 5,
      jokers: jokerLimit(config),
      penaltyEnabled: allowsPenalty(config),
      downAllowed: allowsDown(index, index < match.rounds.length ? currentLimit : redoLimit),
      khalasaAllowed: round.type === 0 || allowsKhalasa(index < match.rounds.length ? match.rounds : all, index, config),
    },
  };

  return {
    ...match, ...rules,
    rounds: match.rounds.map(preserveRound),
    ...(redo.length ? { redo: redo.map((round, index) => preserveRound(round, match.rounds.length + index)) } : {}),
  };
}

export function validMembers(members, count) {
  return Array.isArray(members) && members.length === count && members.every(team =>
    Array.isArray(team) && team.length === 2 && team.every(name =>
      typeof name === 'string' && name.length <= 40 && name === name.trim()));
}

export function saveMatch(storage, match) {
  storage.setItem(STORAGE_KEY, JSON.stringify({ ...match, ...standings(match.rounds, matchConfig(match)) }));
}

export function loadMatch(storage) {
  try {
    const match = JSON.parse(storage.getItem(STORAGE_KEY));
    if (!Array.isArray(match?.names) || !match.names.every(name => typeof name === 'string' && name.trim())
        || !Array.isArray(match.rounds)) return null;
    const config = matchConfig(match);
    const maxRounds = 9;
    if (match.rounds.length > maxRounds) return null;
    for (const round of match.rounds) scoreRound(round, config);
    if (standings(match.rounds, config).totals.some(total => !Number.isFinite(total))) return null;
    const { names, rounds, mode, pending, id, endedAt, jokers, members, baseRounds, penaltyEnabled, noExtension } = match;
    const redo = Array.isArray(match.redo) && rounds.length + match.redo.length <= maxRounds ? match.redo : [];
    for (const round of redo) scoreRound(round, config);
    return { names, rounds, ...(mode === undefined ? {} : { mode }), ...(pending ? { pending } : {}),
      ...(config.mode === 'teams' && validMembers(members, names.length) ? { members } : {}),
      ...(jokers === 2 || jokers === 3 ? { jokers } : {}),
      ...([5, 7, 9].includes(baseRounds) ? { baseRounds } : {}),
      ...(typeof penaltyEnabled === 'boolean' ? { penaltyEnabled } : {}),
      ...(typeof noExtension === 'boolean' ? { noExtension } : {}),
      ...(typeof id === 'string' ? { id } : {}),
      ...(Number.isFinite(endedAt) ? { endedAt } : {}),
      ...(redo.length ? { redo } : {}) };
  } catch {
    return null;
  }
}
