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
  { id: 'swarm', name: 'Swarm', color: '#4da3ff', cost: 1, radius: 6, speedFactor: 1.25, dmgBonus: 0, life: 10,
    desc: 'Tiny and fast (×1.25 speed). Slips through gaps standard balls cannot fit, slightly shorter life.' },
  { id: 'heavy', name: 'Heavy', color: '#d7deea', cost: 2, radius: 12, speedFactor: 0.92, dmgBonus: 2, life: 12,
    armorPierce: true, shieldMul: 1.5,
    desc: 'Huge 3-damage hits that ignore armor and chew shields (×1.5). Slower, big body.' },
  { id: 'piercer', name: 'Piercer', color: '#c77dff', cost: 2, radius: 9, speedFactor: 1.08, dmgBonus: 0, life: 12, pierceLimit: 5,
    desc: 'Fast sniper: phases through the first 5 destructible blocks it touches, dealing 1 damage to each.' },
  { id: 'explosive', name: 'Explosive', color: '#ff3860', cost: 2, radius: 10, speedFactor: 1.0, dmgBonus: 0, life: 12,
    explodeOnHit: { r: 140, dmg: 3, noFalloff: true },
    desc: 'First hit detonates: full 3 damage to every neighbouring block within 140px (incl. diagonals).' },
  { id: 'splitter', name: 'Splitter', color: '#8affc1', cost: 2, radius: 9, speedFactor: 1, dmgBonus: 0, life: 12,
    splitOnHit: { n: 2, childLife: 4.0 },
    desc: 'First hit births 2 short-lived Standard balls (4s). Children cannot chain-split.' },
  { id: 'frost', name: 'Frost', color: '#a8ecff', cost: 2, radius: 9, speedFactor: 1, dmgBonus: 0, life: 12,
    chillOnHit: { dur: 4.5, bonus: 2, r: 115 },
    desc: 'Chills the struck block and neighbours (115px): hits against them deal +2 damage for 4.5s.' },
  { id: 'ember', name: 'Ember', color: '#ff8a3d', cost: 2, radius: 9, speedFactor: 1, dmgBonus: 0, life: 12,
    burnOnHit: { dur: 4, dps: 1.5, maxDps: 3.5 },
    desc: 'Ignites struck blocks: 1.5 dmg/sec for 4s (stacks up to 3.5/s, +1 vs wood). Keeps killing after drain.' },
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
