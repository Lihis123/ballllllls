// BALLLLLLLS! — burst ball types + loadout expansion (pure data/logic, no DOM).
// A level's `burst` is a POINT BUDGET: a Standard ball costs 1pt, a Heavy
// costs 3pts, etc. The player mixes types freely before firing (nothing is
// mandatory); the default/empty loadout is all-Standard, which reproduces the
// original single-type burst exactly (solver-verified levels stay winnable).
//
// Loadout forms accepted by expandLoadout(budget, loadout):
//   null/undefined        -> budget Standard balls (the classic burst)
//   'heavy'               -> as many Heavy as fit, remainder topped up Standard
//   ['heavy', 'standard'] -> explicit queue, entries kept while they fit
//   { heavy: 2, ... }     -> allocation counts, interleaved round-robin in
//                            BALL_TYPES order and trimmed to the budget
// An allocation that buys nothing (empty/zero) falls back to all-Standard so
// a burst is never accidentally empty.

export const BALL_TYPES = [
  { id: 'standard', name: 'Standard', color: '#ffd23f', cost: 1, radius: 9, speedFactor: 1, dmgBonus: 0, life: 12,
    desc: 'The classic burst ball. No tricks, full count.' },
  { id: 'swarm', name: 'Swarm', color: '#4da3ff', cost: 1, radius: 6, speedFactor: 1.28, dmgBonus: 0, life: 11,
    desc: 'Tiny and fast (×1.28 speed). Slips through gaps standard balls cannot fit.' },
  { id: 'heavy', name: 'Heavy', color: '#d7deea', cost: 2, radius: 12, speedFactor: 0.92, dmgBonus: 2, life: 12,
    armorPierce: true, shieldMul: 1.5,
    desc: 'Huge 3-damage hits that ignore armor and chew shields (×1.5). Slower, big body.' },
  { id: 'piercer', name: 'Piercer', color: '#c77dff', cost: 2, radius: 9, speedFactor: 1.02, dmgBonus: 1, life: 10, pierceLimit: 3,
    desc: 'Sniper bolt (2 dmg): phases through the first 3 destructible blocks, then bounces normally.' },
  { id: 'explosive', name: 'Explosive', color: '#ff3860', cost: 2, radius: 10, speedFactor: 1.0, dmgBonus: 0, life: 12,
    explodeOnHit: { r: 145, dmg: 3, selfDmg: 2, noFalloff: false, charges: 2 },
    desc: 'First 2 hits detonate: 3 dmg to struck target & adjacent blocks, 1 dmg to outer ring (145px).' },
  { id: 'splitter', name: 'Splitter', color: '#8affc1', cost: 2, radius: 9, speedFactor: 1, dmgBonus: 0, life: 12,
    splitOnHit: { n: 2, childLife: 4.0 },
    desc: 'First hit births 2 short-lived Standard balls (4s). Children cannot chain-split.' },
  { id: 'frost', name: 'Frost', color: '#a8ecff', cost: 2, radius: 9, speedFactor: 1.15, dmgBonus: 0, life: 13,
    chillOnHit: { dur: 6.0, bonus: 2, r: 155, shatterDmg: 1 },
    desc: 'Fast pocket chill: chills target & neighbours (155px) for +2 hit dmg (6s); chilled blocks shatter on death for 1 adjacent dmg.' },
  { id: 'ember', name: 'Ember', color: '#ff8a3d', cost: 2, radius: 9, speedFactor: 1.06, dmgBonus: 0, life: 12,
    burnOnHit: { dur: 3.6, dps: 1.3, maxDps: 3.0, splashR: 90, splashDps: 0.7, splashDur: 2.2 },
    desc: 'Arsonist: 1.3/s burn (stacks to 3/s, +1 vs wood) and splashes embers onto adjacent blocks.' },
];

export const BALL_MAP = Object.fromEntries(BALL_TYPES.map(t => [t.id, t]));
export const ballTypeById = id => BALL_MAP[id] || BALL_MAP.standard;

const saneBudget = b => Math.max(0, Math.floor(b) || 0);

export function sanitizeAllocation(alloc) {
  const out = {};
  if (!alloc || typeof alloc !== 'object' || Array.isArray(alloc)) return out;
  for (const def of BALL_TYPES) {
    const n = Math.floor(alloc[def.id]);
    if (Number.isFinite(n) && n > 0) out[def.id] = n;
  }
  return out;
}

export function allocationCost(alloc) {
  const clean = sanitizeAllocation(alloc);
  return BALL_TYPES.reduce((s, d) => s + (clean[d.id] || 0) * d.cost, 0);
}

// Top an allocation up with Standard balls so it spends the whole budget.
export function fillStandard(alloc, budget) {
  const out = sanitizeAllocation(alloc);
  const rem = saneBudget(budget) - allocationCost(out);
  if (rem > 0) out.standard = (out.standard || 0) + rem;
  return out;
}

function expandAllocation(budget, alloc) {
  const remaining = sanitizeAllocation(alloc);
  const queue = [];
  let cost = 0, progressed = true;
  while (progressed) {
    progressed = false;
    for (const def of BALL_TYPES) {
      if (!remaining[def.id]) continue;
      if (cost + def.cost <= budget) {
        queue.push(def.id); cost += def.cost; remaining[def.id]--; progressed = true;
      } else remaining[def.id] = 0; // unaffordable forever: cost only grows
    }
  }
  return { queue, cost };
}

export function expandLoadout(budget, loadout) {
  budget = saneBudget(budget);
  let queue = [], cost = 0;
  if (typeof loadout === 'string') {
    const def = ballTypeById(loadout);
    const n = Math.floor(budget / def.cost);
    ({ queue, cost } = expandAllocation(budget, fillStandard({ [def.id]: n }, budget)));
  } else if (Array.isArray(loadout)) {
    for (const id of loadout) {
      const def = ballTypeById(id);
      if (cost + def.cost > budget) continue; // skip entries that no longer fit
      queue.push(def.id); cost += def.cost;
    }
    if (!queue.length && budget > 0) { queue = Array(budget).fill('standard'); cost = budget; }
  } else {
    ({ queue, cost } = expandAllocation(budget, loadout));
    if (!queue.length && budget > 0) { queue = Array(budget).fill('standard'); cost = budget; }
  }
  const counts = {};
  for (const id of queue) counts[id] = (counts[id] || 0) + 1;
  return { queue, counts, cost, budget, remaining: budget - cost };
}

// One-click mixes. Each fills the budget (solo types top up with Standard).
const solo = id => ({
  id, label: BALL_MAP[id].name,
  make: b => fillStandard({ [id]: Math.floor(saneBudget(b) / BALL_MAP[id].cost) }, b),
});

export const PRESETS = [
  { id: 'standard', label: 'Standard', make: b => ({ standard: saneBudget(b) }) },
  {
    id: 'balanced', label: 'Balanced',
    make: b => {
      b = saneBudget(b);
      return fillStandard({
        swarm: Math.floor(b * 0.10),
        heavy: Math.floor(b * 0.12 / 2),
        piercer: Math.floor(b * 0.12 / 2),
        explosive: Math.floor(b * 0.10 / 2),
        splitter: Math.floor(b * 0.12 / 2),
        frost: Math.floor(b * 0.10 / 2),
        ember: Math.floor(b * 0.10 / 2),
      }, b);
    },
  },
  solo('swarm'), solo('heavy'), solo('piercer'), solo('explosive'),
  solo('splitter'), solo('frost'), solo('ember'),
];

export function presetAllocation(id, budget) {
  const p = PRESETS.find(x => x.id === id) || PRESETS[0];
  return p.make(budget);
}

export const MAX_LOADOUT_TYPES = 3;

// Normalize saved/user ball-type picks into 1..MAX_LOADOUT_TYPES unique valid IDs in order.
// Accepts an array of IDs, a single ID string, or a legacy allocation object ({ heavy: 2 }).
export function sanitizeSelectedTypes(input) {
  const picked = [];
  const add = id => {
    if (picked.length >= MAX_LOADOUT_TYPES) return;
    if (BALL_MAP[id] && !picked.includes(id)) picked.push(id);
  };
  if (Array.isArray(input)) {
    for (const id of input) add(id);
  } else if (typeof input === 'string') {
    add(input);
  } else if (input && typeof input === 'object') {
    for (const def of BALL_TYPES) {
      const n = Math.floor(input[def.id]);
      if (Number.isFinite(n) && n > 0) add(def.id);
    }
  }
  return picked.length ? picked : ['standard'];
}

// Interleave up to MAX_LOADOUT_TYPES selected types in exact pick order
// (1,2,3,1,2,3... or 1,2,1,2...) until no selected type fits the remaining budget.
// Falls back to all-Standard only when budget > 0 and nothing selected can be afforded once.
export function mixBallTypes(budget, types) {
  budget = saneBudget(budget);
  if (budget <= 0) return [];
  const picks = sanitizeSelectedTypes(types);
  const queue = [];
  let cost = 0, progressed = true;
  while (progressed) {
    progressed = false;
    for (const id of picks) {
      const def = BALL_MAP[id];
      if (cost + def.cost <= budget) {
        queue.push(id);
        cost += def.cost;
        progressed = true;
      }
    }
  }
  if (!queue.length) return Array(budget).fill('standard');
  return queue;
}
