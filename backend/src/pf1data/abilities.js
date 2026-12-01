/**
 * Per-class dungeon ABILITY KITS — our lightweight PF1 "spellbook".
 *
 * Every class has ONE at-will attack (a weapon swing, or a cantrip for full
 * casters) plus a list of special abilities. Three cost models:
 *
 *   cost: 'free'  → MARTIAL maneuvers (fighter trip/cleave, rogue feint, bard
 *                   performances). Usable whenever it's your turn; no hard cap.
 *   cost: 'room'  → an ability with its OWN per-room use count (paladin smite,
 *                   channels, and every WIZARD spell). Refreshes each room. A
 *                   wizard is a PREPARED caster: ONE casting of each spell he
 *                   knows per room (uses:1), so his volume grows as he unlocks
 *                   more spells with level.
 *   cost: 'pool'  → a SPELL drawn from the class's shared per-room spell pool
 *                   (SORCERER / CLERIC). Each cast spends one slot; the pool
 *                   refreshes each room and grows with level. A SORCERER is a
 *                   spontaneous caster: he knows FEW spells but has limited
 *                   casts/day — and we treat one room as one day, so the pool IS
 *                   his casts-per-room, freely split across his known spells.
 *                   Spells may be level-gated via `minLevel`.
 *
 * Effects are interpreted by Dungeon._useAbility(). Only the CORE classes are
 * wired; others keep stats/proficiency but are hidden from the dropdown.
 */

// Shared per-room cast pool = a PF1 sorcerer's 1st-level spell slots/day
// (3/4/5/6, capped 6) PLUS 1 bonus slot for an 18 casting stat. So L1:4 L2:5
// L3:6 L4+:7. (We treat one adventuring "day" as one room.)
function spellSlots(level) { return Math.min(6, 2 + Math.max(1, level)) + 1; }
// Per-room count for a self-counted ability (paladin channel etc.).
function channelUses(level) { return Math.max(1, Math.floor(Math.max(1, level) / 2)); }   // L2:1 L4:2 …
function smiteUses(level)   { return Math.max(1, Math.floor(Math.max(1, level) / 5)); }    // 1 per 5 levels (min 1)

// SPONTANEOUS casters (sorcerer, bard, oracle) get SPELL SLOTS PER SPELL LEVEL,
// following the PF1 sorcerer spells/day table (no ability-bonus slots). A spell
// of level N spends a slot of level N. (We treat one adventuring "day" as one
// room — slots refresh each room.)
const SPONTANEOUS_CLASSES = new Set(['sorcerer', 'bard', 'oracle', 'inquisitor']);
const SORC_SLOTS_BY_LEVEL = {
  1: [3], 2: [4], 3: [5], 4: [6, 3], 5: [6, 4], 6: [6, 5, 3], 7: [6, 6, 4], 8: [6, 6, 5, 3],
  9: [6, 6, 6, 4], 10: [6, 6, 6, 5, 3], 11: [6, 6, 6, 6, 4], 12: [6, 6, 6, 6, 5, 3],
  13: [6, 6, 6, 6, 6, 4], 14: [6, 6, 6, 6, 6, 5, 3], 15: [6, 6, 6, 6, 6, 6, 4], 16: [6, 6, 6, 6, 6, 6, 5, 3],
  17: [6, 6, 6, 6, 6, 6, 6, 4], 18: [6, 6, 6, 6, 6, 6, 6, 5, 3], 19: [6, 6, 6, 6, 6, 6, 6, 6, 4], 20: [6, 6, 6, 6, 6, 6, 6, 6, 6],
};
// PF1 CLERIC base spells/day (prepared divine). Clerics prepare a number of
// spells of each level; spare slots get filled with more cures.
// PF1 full-caster BASE spells/day (cleric/druid/wizard share it) — caps at 4 per spell
// level. This is the BASE only: the +1 domain/school and the casting-stat bonus spells
// are added in slotsFor (NOT baked in here), so a high-Wis cleric with a domain ends up
// at the real PF1 totals.
const CLERIC_SLOTS_BY_LEVEL = {
  1: [1], 2: [2], 3: [2, 1], 4: [3, 2], 5: [3, 2, 1], 6: [3, 3, 2], 7: [4, 3, 2, 1], 8: [4, 3, 3, 2],
  9: [4, 4, 3, 2, 1], 10: [4, 4, 3, 3, 2], 11: [4, 4, 4, 3, 2, 1], 12: [4, 4, 4, 3, 3, 2],
  13: [4, 4, 4, 4, 3, 2, 1], 14: [4, 4, 4, 4, 3, 3, 2], 15: [4, 4, 4, 4, 4, 3, 2, 1], 16: [4, 4, 4, 4, 4, 3, 3, 2],
  17: [4, 4, 4, 4, 4, 4, 3, 2, 1], 18: [4, 4, 4, 4, 4, 4, 3, 3, 2], 19: [4, 4, 4, 4, 4, 4, 4, 3, 3], 20: [4, 4, 4, 4, 4, 4, 4, 4, 4],
};
// PF1 INQUISITOR spells/day — a 6-level SPONTANEOUS divine caster (Wisdom). He
// draws from the cleric list but progresses SLOWER than a cleric: he only ever
// reaches 6th-level spells, and gains each spell level later (2nd at L4, 3rd at
// L7, 4th at L10…). Base table (no ability-bonus slots), one room = one "day".
// PF1 BARD spells per day (CRB Table 3-3) — v3.37.131: the bard had been riding
// the SORCERER'S 9-level table (6th-level slots at 12 instead of 16, over-slotted
// throughout). Caught by the boundary audit Josh demanded in grumpy-raven.
const BARD_SLOTS_BY_LEVEL = {
  1: [1], 2: [2], 3: [3], 4: [3, 1], 5: [4, 2], 6: [4, 3], 7: [4, 3, 1], 8: [4, 4, 2],
  9: [5, 4, 3], 10: [5, 4, 3, 1], 11: [5, 4, 4, 2], 12: [5, 5, 4, 3],
  13: [5, 5, 4, 3, 1], 14: [5, 5, 4, 4, 2], 15: [5, 5, 5, 4, 3], 16: [5, 5, 5, 4, 3, 1],
  17: [5, 5, 5, 4, 4, 2], 18: [5, 5, 5, 5, 4, 3], 19: [5, 5, 5, 5, 5, 4], 20: [5, 5, 5, 5, 5, 5],
};
// v3.37.165 (the caster-table audit Josh asked for): the inquisitor (APG Table 2-3) and the magus
// (UM Table 1-1) cast on the SAME spells-per-day table as the bard. This table had drifted to a
// garbled copy of the spells-KNOWN table — one to two extra castings at every level.
const INQ_SLOTS_BY_LEVEL = {
  1: [1], 2: [2], 3: [3], 4: [3, 1], 5: [4, 2], 6: [4, 3], 7: [4, 3, 1], 8: [4, 4, 2],
  9: [5, 4, 3], 10: [5, 4, 3, 1], 11: [5, 4, 4, 2], 12: [5, 5, 4, 3],
  13: [5, 5, 4, 3, 1], 14: [5, 5, 4, 4, 2], 15: [5, 5, 5, 4, 3], 16: [5, 5, 5, 4, 3, 1],
  17: [5, 5, 5, 4, 4, 2], 18: [5, 5, 5, 5, 4, 3], 19: [5, 5, 5, 5, 5, 4], 20: [5, 5, 5, 5, 5, 5],
};
// PF1 PALADIN / RANGER / ANTIPALADIN spells per day — 4th-level prepared casters:
// no spells until L4, max 4th-level spells. Base values ('0' = a slot only the
// 18-stat bonus grants); _tableSlots folds in the +1/level (1-4) bonus. Empty
// arrays for L1-3 = cannot cast yet.
const PALADIN_SLOTS_BY_LEVEL = {
  1: [1], 2: [1], 3: [1],   // v3.37.170 (Tobias): 1st-level spells from level 1 — one casting a room until the PF1 table takes over
  4: [1], 5: [1], 6: [1], 7: [1, 0], 8: [1, 1], 9: [2, 1], 10: [2, 1, 0],
  11: [2, 1, 1], 12: [2, 2, 1], 13: [3, 2, 1, 0], 14: [3, 2, 1, 1], 15: [3, 2, 2, 1],
  16: [3, 3, 2, 1], 17: [4, 3, 2, 1], 18: [4, 3, 2, 2], 19: [4, 3, 3, 2], 20: [4, 4, 3, 3],   // v3.37.165 audit: L14-20 were one step ahead of CRB Table 3-11
};
function _tableSlots(table, level) {
  const arr = table[Math.max(1, Math.min(20, level || 1))] || table[1];
  const out = {};
  arr.forEach((n, i) => { out[i + 1] = n; });   // PURE base spells/day; stat-bonus + domain added in slotsFor
  return out;   // { 1: n, 2: n, … } base slots per spell level
}
// PF1 BONUS SPELLS from a casting-ability MODIFIER (CRB Table 1-3): you gain a bonus
// spell of a given spell level only if your modifier is at least that spell level, plus
// one more for every +4 of modifier beyond it. e.g. a +5 mod → +2 at 1st, +1 at 2nd–5th,
// nothing at 6th+. A 0/'0'-base slot (paladin/ranger at-the-edge) only exists if the
// stat grants it — exactly PF1.
function bonusSpells(spellLevel, mod) {
  if (!mod || mod < spellLevel) return 0;
  return 1 + Math.floor((mod - spellLevel) / 4);
}
function spontaneousSlots(level) { return _tableSlots(SORC_SLOTS_BY_LEVEL, level); }
// Slot table for any per-level slot caster (null = not a slot caster).
const FULL_PREPARED   = new Set(['cleric', 'druid', 'wizard', 'theurge']);          // full 9-level prepared casters (share the cleric/druid/wizard progression)
const FOURTH_PREPARED = new Set(['paladin', 'ranger', 'antipaladin']);   // 4th-level prepared casters (v3.37.170: one 1st-level casting from L1 — Tobias)
function slotsFor(cls, level, castMod = 0) {
  let base;
  if (FULL_PREPARED.has(cls))            base = _tableSlots(CLERIC_SLOTS_BY_LEVEL, level);
  else if (FOURTH_PREPARED.has(cls))     base = _tableSlots(PALADIN_SLOTS_BY_LEVEL, level);
  else if (cls === 'inquisitor' || cls === 'magus') base = _tableSlots(INQ_SLOTS_BY_LEVEL, level);   // 6-level casters, same PF1 per-day table: inquisitor (spontaneous divine) + magus (PREPARED arcane). The magus was missing entirely → buildDefaultPrepared returned {} → castableKeys EMPTY → Reese's whole 23-spell book filtered out server-side, no Spellbook button, nothing (Josh, runs nimble-puffin/proud-waffle: "no spell book or access to a spell book… no chain lightening shot, no disintegrate")
  else if (cls === 'bard')               base = _tableSlots(BARD_SLOTS_BY_LEVEL, level);   // v3.37.131: the bard is a 6-LEVEL caster (CRB Table 3-3) — it had been riding the sorcerer's 9-level table
  else if (SPONTANEOUS_CLASSES.has(cls)) base = _tableSlots(SORC_SLOTS_BY_LEVEL, level);
  else return null;
  // ABILITY-SCORE BONUS SPELLS — the caster's Int/Wis/Cha modifier grants extra spells
  // per day (PF1 Table 1-3). castMod is the casting-stat modifier (m.castingMod).
  const mod = castMod | 0;
  if (mod > 0) for (const sl of Object.keys(base)) base[sl] += bonusSpells(+sl, mod);
  // DOMAIN (cleric) / arcane SCHOOL (wizard): +1 spell slot per spell level — we do
  // NOT model opposition schools (Tobias 2026-06-22).
  if (cls === 'cleric' || cls === 'wizard') for (const sl of Object.keys(base)) base[sl] += 1;
  return base;
}

const POOL_CLASSES   = new Set([]);   // (sorcerer is spontaneous-per-level now)
const CASTER_CLASSES = new Set(['wizard', 'sorcerer', 'cleric', 'druid', 'bard', 'inquisitor', 'magus', 'oracle', 'theurge']);   // oracle was missing → its spells rendered as flat buttons instead of the spellbook
const isSpontaneous = (cls) => SPONTANEOUS_CLASSES.has(cls);

// Spell-damage dice count from a level scale.
function diceCount(ab, level) {
  const lvl = Math.max(1, level || 1);
  if (ab.dice === 'level')     return Math.min(ab.dcap || 10, lvl);
  if (ab.dice === 'halflevel') return Math.min(ab.dcap || 5, Math.max(1, Math.floor(lvl / 2)));
  return ab.dice || 1;
}
// How many own-pool uses a 'room' ability gets at a level.
function roomUses(ability, level, m) {
  if (!ability || ability.cost !== 'room') return 0;
  if (typeof ability.uses === 'function') return ability.uses(level, m);   // uses fns may read the member's ability mods (e.g. Channel = 3 + WIS)
  if (typeof ability.uses === 'number') return ability.uses;
  return channelUses(level);
}

// sound shorthands (files live in public/audio/)
const S = {
  fire: '/audio/spell_fireball.mp3', light: '/audio/spell_lightning.mp3', shock: '/audio/spell_shock.mp3',
  frost: '/audio/spell_frost_ray.mp3', scorch: '/audio/spell_dragonslave.mp3', umbral: '/audio/spell_umbral_bolt.mp3',
  holy: '/audio/spell_holy_smite.mp3', cure: '/audio/spell_cure.mp3', anchor: '/audio/spell_dimensional_anchor.mp3',
  laugh: '/audio/spell_laughter.mp3', inspire: '/audio/spell_inspire.mp3', rage: '/audio/spell_rage_roar.mp3',
  grease: '/audio/spell_grease.mp3', fascinate: '/audio/spell_fascinate.mp3', missile: '/audio/spell_magicmissile.mp3',
  // Scorching Ray now incants Lina Inverse's "Dragon Slave"; Sleep gets a short
  // "shh" instead of the long fascinate cue (which the bard still uses).
  sleep: '/audio/spell_sleep.mp3',
  bow: '/audio/bow_shot.mp3', bowmulti: '/audio/bow_multishot.mp3',
  charge: '/audio/spell_channel_charge.mp3',   // Channel Positive — holy charge-up
  revive: '/audio/spell_revive.mp3',           // Breath of Life / Raise Dead / Resurrection
  boneshatter: '/audio/spell_boneshatter.mp3', // Boneshatter (cleric / undead caster)
  gust: '/audio/spell_gustofwind.mp3',         // Gust of Wind (sorcerer knockdown)
  scorchsplit: '/audio/spell_scorchray_split.mp3', // Scorching Ray when it splits (CL7+)
  haste: '/audio/spell_haste.mp3',             // Haste (party extra attack)
  invis: '/audio/spell_invisibility.mp3',      // Invisibility
  coldcone: '/audio/spell_coneofcold.mp3',     // Cone of Cold
  disintegrate: '/audio/spell_disintegrate.mp3',
  prayer: '/audio/spell_prayer.mp3',           // cleric Prayer (drums)
  invoke: '/audio/spell_buff_invoke.mp3',      // misc self-buffs (Divine Favor, Shield of Faith…)
  sunstrike: '/audio/spell_holysmite.mp3',     // cleric Holy Smite (Invoker sun strike)
  searing: '/audio/spell_searinglight.mp3',    // Searing Light
  judgment: '/audio/spell_judgement.mp3',      // inquisitor Judgement toggle
  bardsong: '/audio/spell_bardsong.mp3',       // bard Inspire Courage (plays once)
  hideous: '/audio/spell_hideouslaughter.mp3', // bard Hideous Laughter
  frostbite: '/audio/spellstrike_frigid.mp3',  // magus Frigid Touch spellstrike
  dispel: '/audio/spell_dispel.mp3',           // Dispel Magic
  acid: '/audio/spell_acidarrow.mp3',          // Acid Arrow
  entangle: '/audio/spell_entangle.mp3',       // druid Entangle
  slow: '/audio/spell_slow.mp3',               // Slow (the Evil Morty theme)
  glitter: '/audio/40mm_glitter_grenade_sound_effect.mp3',   // Glitterdust (blinding sparkle)
  chainlight: '/audio/wizard_lightningbolt_hetfield_metallica_james.mp3',   // Chain Lightning (Foundry SFX — Hetfield lightning bolt)
};
// Sound POOLS — abilities with `sounds: [...]` pick one at random per cast, so a
// repeated spell doesn't drone the same clip (Fireball / Lightning Bolt / Haste).
const FIREBALL_SFX = ['/audio/fireball_1.mp3', '/audio/fireball_2.mp3', '/audio/fireball_3.mp3', '/audio/fireball_4.mp3'];
const THUNDER_SFX  = ['/audio/thunder_1.mp3', '/audio/thunder_2.mp3', '/audio/thunder_3.mp3', '/audio/thunder_4.mp3', '/audio/thunder_5.mp3', '/audio/thunderclap_slow.mp3'];   // slow clap retired from Chain Lightning into the Lightning Bolt pool
const HASTE_SFX    = ['/audio/spell_haste.mp3', '/audio/spell_haste2.mp3'];   // v3.37.138: ghosts_n_stuff_intro left the rotation — it became See Invisibility's identity in v134 (no re-shares, Josh's rule)
// Blessing of Fervor incants ABBA's "Gimme! Gimme! Gimme!" — one of three clips.
const FERVOR_SFX   = ['/audio/abba_gimme_intro.mp3', '/audio/abba_gimme_chorus.mp3', '/audio/abba_gimme_chorus2.mp3'];

// Reusable spell defs (shared by wizard + sorcerer). `slvl` = the PF1e SPELL
// level (1st–9th), used to organise the spellbook; `minLevel` is the CHARACTER
// level at which this kit unlocks it (they differ — e.g. Cone of Cold is a 5th-
// level spell a wizard can't cast until character level 9).
const SPELL = {
  burninghands:  { key: 'burninghands',  name: 'Burning Hands',  icon: '🔥', cost: 'pool', effect: 'aoe', target: 'aoe', maxTargets: 2, save: 'reflex', die: 4, dice: 'level', dcap: 5, dtype: 'fire', slvl: 1, sound: S.fire, desc: 'A cone of flame — 2 foes, Reflex for half (level d4, cap 5d4).' },
  shockinggrasp: { key: 'shockinggrasp', name: 'Shocking Grasp', icon: '⚡', cost: 'pool', effect: 'touch', target: 'enemy', die: 6, dice: 'level', dcap: 5, dtype: 'electricity', slvl: 1, sound: S.shock, desc: 'A charged touch — ranged touch attack (level d6, cap 5d6).' },
  scorchingray:  { key: 'scorchingray',  name: 'Scorching Ray',  icon: '☄️', cost: 'pool', effect: 'rays', target: 'enemy', die: 6, dice: 4, minLevel: 4, dtype: 'fire', slvl: 2, sound: S.scorch, splitSound: S.scorchsplit, desc: 'A searing ray (4d6 fire) — SPLITS into 2 rays at caster level 7, 3 at 11; each rolls to hit.' },
  lightningbolt: { key: 'lightningbolt', name: 'Lightning Bolt',  icon: '⚡', cost: 'pool', effect: 'aoe', target: 'aoe', maxTargets: 2, save: 'reflex', die: 6, dice: 'level', dcap: 10, minLevel: 7, dtype: 'electricity', slvl: 3, sounds: THUNDER_SFX, desc: 'A bolt skewering 2 foes — Reflex for half (level d6).' },
  fireball:      { key: 'fireball',      name: 'Fireball',       icon: '💥', cost: 'pool', effect: 'aoe', target: 'aoe', maxTargets: 6, randFoes: 6, save: 'reflex', die: 6, dice: 'level', dcap: 10, minLevel: 7, dtype: 'fire', slvl: 3, sounds: FIREBALL_SFX, desc: 'A roaring blast that engulfs a RANDOM 1d6 enemies — Reflex for half (level d6).' },
  aciddart:      { key: 'aciddart',      name: 'Acid Arrow',     icon: '🟢', cost: 'pool', effect: 'touch', target: 'enemy', die: 6, dice: 'halflevel', dcap: 5, minLevel: 3, dtype: 'acid', slvl: 2, dot: true, sound: S.acid, desc: 'A bolt of acid — ranged touch for ½level d6, and it KEEPS BURNING for ½level d6 more each of the foe\'s turns (1 round per 3 caster levels).' },
  dispelmagic:   { key: 'dispelmagic',   name: 'Dispel Magic',   icon: '🌀', cost: 'pool', effect: 'cleanse', target: 'ally', minLevel: 5, slvl: 3, sound: S.dispel, desc: 'End hostile SPELL effects on an ally (hold, slow, magical blindness) — or strip a buff off a foe. Physical grapple/stun/sickness are beyond it (PF1).' },
  dimensiondoor: { key: 'dimensiondoor', name: 'Dimension Door', icon: '🌀', cost: 'pool', effect: 'tpstrike', target: 'ally', minLevel: 7, slvl: 4, sound: S.invoke, desc: 'Fold space around an ally (or yourself): a GRAPPLED ally is torn free of the hold, they\'re UNTOUCHABLE until your next turn, and their next strike reaches ANY foe (even flyers) with a FULL attack.' },
  teleport:      { key: 'teleport',      name: 'Teleport',       icon: '✨', cost: 'pool', effect: 'tpstrike', target: 'ally', minLevel: 9, slvl: 5, sound: S.invoke, desc: 'Blink an ally (or yourself) across the battlefield: a GRAPPLED ally is torn free, they\'re UNTOUCHABLE for TWO full rounds of safe harbor, and their next strike reaches ANY foe with a FULL attack.' },
  holdperson:    { key: 'holdperson',    name: 'Hold Person',    icon: '🖐️', cost: 'pool', effect: 'save_debuff', target: 'enemy', save: 'will', debuff: 'paralyzed', onlyHumanoids: true, slvl: 3, sound: S.anchor, desc: 'A HUMANOID foe must save or be HELD (helpless). Each of its turns it may re-save to break free — but the attempt costs its turn either way. Humanoids only (PF1).' },
  grease:        { key: 'grease',        name: 'Grease',         icon: '🛢️', cost: 'pool', effect: 'grease', target: 'aoe', maxTargets: 2, save: 'reflex', minLevel: 1, slvl: 1, sound: S.grease, desc: 'Slick the floor — 2 foes Reflex or fall prone (splat!).' },
  sleep:         { key: 'sleep',         name: 'Sleep',          icon: '💤', cost: 'pool', effect: 'sleep',  target: 'aoe', maxTargets: 3, save: 'will',   minLevel: 1, slvl: 1, sound: S.sleep, desc: 'Up to 3 weaker foes must save or fall asleep — helpless, losing turns until struck.' },
  magicmissile:  { key: 'magicmissile',  name: 'Magic Missile',  icon: '🔮', cost: 'pool', effect: 'missile', target: 'enemy', minLevel: 1, slvl: 1, sound: S.missile, desc: 'Unerring darts of force — 1 dart +1 per 2 levels (max 5), 1d4+1 each, auto-hit.' },
  slow:          { key: 'slow',          name: 'Slow',           icon: '🐌', cost: 'pool', effect: 'slow',   target: 'aoe', randN: 2, randDie: 4, maxTargets: 8, save: 'will', minLevel: 5, slvl: 3, sound: S.slow, desc: 'Time drags for a RANDOM 2d4 foes — Will save or be SLOWED (PF1 staggered): one single action a turn — move OR attack, never both, never a full attack — and −1 AC.' },
  gustofwind:    { key: 'gustofwind',    name: 'Gust of Wind',   icon: '🌪️', cost: 'pool', effect: 'grease', target: 'aoe', randFoes: 3, save: 'fort', minLevel: 4, slvl: 2, sound: S.gust, desc: 'A roaring gale blasts a RANDOM 1d3 foes — Fort save or be knocked prone.' },
  invisibility:  { key: 'invisibility',  name: 'Invisibility',   icon: '👻', img: '/dungeon/buffs/invisible.webp', cost: 'pool', effect: 'invisible', target: 'self', minLevel: 3, slvl: 2, sound: S.invis, desc: "Vanish from sight — enemies can't target you until you attack." },
  charmperson:   { key: 'charmperson',   name: 'Charm Person',    icon: '💞', cost: 'pool', effect: 'charm', target: 'enemy', save: 'will', onlyHumanoids: true, minLevel: 1, slvl: 1, sound: S.fascinate, desc: 'A living HUMANOID (PF1 RAW — Charm Monster reaches the rest), Will save or CHARMED — it regards your party as friends and WON\'T attack you (it only tends its own side). A hit from your party snaps it out. No effect on the mindless (undead / constructs).' },
  shield:        { key: 'shield',        name: 'Shield',         icon: '🛡️', cost: 'pool', effect: 'buff', target: 'self', buff: { ac: 4 }, slvl: 1, sticky: true, sound: S.invoke, desc: 'A wall of force — +4 shield AC for the rest of the room.' },
  catsgrace:     { key: 'catsgrace',     name: "Cat's Grace",    icon: '🐈', cost: 'pool', effect: 'buff', target: 'ally', buff: { ac: 2, toHit: 1, dexMod: 1 }, slvl: 2, sticky: true, sound: S.invoke, desc: 'Feline-quick — one ally gets +2 AC and +1 ranged to-hit (Dex) for the rest of the room.' },
  fly:           { key: 'fly',           name: 'Fly',            icon: '🪽', cost: 'pool', effect: 'buff', target: 'ally', fly: true, canHitFlyers: true, slvl: 3, sticky: true, sound: S.invis, desc: 'Take to the air, or send an ALLY aloft (Fly is a touch spell — Josh). Grounded foes cannot reach the flyer, and the flyer CAN close with airborne enemies — cast it on Freya or J\'Mal to send them up after the flying angels. Lasts the room.' },
  coneofcold:    { key: 'coneofcold',    name: 'Cone of Cold',   icon: '🥶', cost: 'pool', effect: 'aoe', target: 'aoe', randBase: 2, randDie: 3, save: 'reflex', die: 6, dice: 'level', dcap: 15, minLevel: 9, dtype: 'cold', slvl: 5, sound: S.coldcone, desc: 'A blast of frost engulfs 2+1d3 foes — Reflex for half (level d6).' },
  disintegrate:  { key: 'disintegrate',  name: 'Disintegrate',   icon: '☢️', cost: 'pool', effect: 'disintegrate', target: 'enemy', maxTargets: 1, save: 'fort', die: 6, dice: 'level', dcap: 20, minLevel: 11, dtype: 'force', slvl: 6, sound: S.disintegrate, desc: 'A thin green ray — ranged touch attack, then 2d6 per caster level (max 40d6). Fort partial: a made save still takes 5d6. Reduced to 0 HP → disintegrated to dust.' },
  firesnake:     { key: 'firesnake',     name: 'Fire Snake',     icon: '🐍', cost: 'pool', effect: 'aoe', target: 'aoe', maxTargets: 4, save: 'reflex', die: 6, dice: 'level', dcap: 15, minLevel: 7, dtype: 'fire', slvl: 5, sounds: FIREBALL_SFX, desc: 'A serpent of flame weaves through up to 4 foes — 1d6 fire per caster level (max 15d6), Reflex for half.' },
  stoneskin:     { key: 'stoneskin',     name: 'Stoneskin',      icon: '🪨', cost: 'pool', effect: 'buff', target: 'ally', buff: {}, dr: 10, slvl: 4, minLevel: 7, sticky: true, sound: S.invoke, desc: 'An ally\'s skin turns to stone — DR 10 against physical blows (melee/claws/chains) for the rest of the room.' },
  // Protection from Evil (Communal) — a 2nd-level party ward. No cost key here;
  // each kit sets it (wizard prepared 'room', sorcerer/cleric/inquisitor 'slot').
  protevil:      { key: 'protevil',      name: 'Protection from Evil (Communal)', icon: '🛡️', img: '/dungeon/buffs/protevil.webp', effect: 'buff', target: 'self', party: true, sticky: true, buff: { ac: 2, save: 2 }, slvl: 2, sound: S.invoke, desc: 'Ward the whole party — +2 AC and +2 to all saves for EVERY ally, for the rest of the room.' },
  darkness:      { key: 'darkness',      name: 'Darkness',       icon: '🌑', effect: 'darkness', target: 'aoe', randBase: 1, randDie: 4, slvl: 2, sound: S.umbral, desc: 'Shroud a RANDOM 1d4+1 foes in magical darkness — they CANNOT attack and CANNOT be attacked for 2 rounds.' },
  // ── 4th-level ──
  blacktentacles: { key: 'blacktentacles', name: 'Black Tentacles', icon: '🦑', effect: 'blacktentacles', target: 'aoe', slvl: 4, sound: '/audio/kraken_crush.mp3', desc: 'Writhing tentacles erupt across the room — EACH ROUND they grapple a random 1d4+1 foes (CMB vs CMD); the grappled are helpless until they tear free. Lasts the room.' },
  infernalhealgreater: { key: 'infernalhealgreater', name: 'Infernal Healing, Greater', icon: '🩸', effect: 'infernalheal', target: 'ally', heal: 4, sticky: true, slvl: 4, sound: S.cure, desc: 'Diabolic ichor knits the ally with the LEAST HP (or the caster, if everyone is at full health) — fast healing 4 (heals 4 HP at the start of each of their turns) for the rest of the room.' },
  freedommove:   { key: 'freedommove',   name: 'Freedom of Movement', icon: '🕊️', effect: 'freedommove', target: 'ally', slvl: 4, sticky: true, sound: S.invoke, desc: 'Nothing can bind the target: grapples, chain-hooks and holds simply slip off — one impediment shrugged per round of freedom (caster-level rounds this room). Casting it on a grappled ally frees them at once. THE counter to grapple rooms (the Gearsman Scrapers).' },
  // ── SPELL-ADAPTATION BATCH 1 (v3.37.85, Tobias: "low hanging fruit" from CRB +
  //    Ultimate Magic) — 18 spells expressible with EXISTING effect handlers (plus
  //    three one-line save_debuff arms: shaken / blinded / dazed). Class levels are
  //    the REAL PF1 lists, read from the content DB (PZO1110 / PZO1117). ──
  doom:          { key: 'doom',          name: 'Doom',            icon: '🥀', effect: 'save_debuff', debuff: 'shaken', save: 'will', target: 'enemy', slvl: 1, sound: S.umbral, desc: 'A dread word saps a foe\'s nerve — Will save or SHAKEN (−2 to hit and damage) for the fight\'s opening.' },
  rayenfeeble:   { key: 'rayenfeeble',   name: 'Ray of Enfeeblement', icon: '🦴', effect: 'save_debuff', debuff: 'shaken', save: 'fort', target: 'enemy', slvl: 1, sound: S.umbral, desc: 'A black ray saps a foe\'s strength — Fortitude save or its blows weaken (−2 to hit and damage).' },
  enlargeperson: { key: 'enlargeperson', name: 'Enlarge Person',  icon: '🦣', effect: 'buff', target: 'ally', buff: { dmg: 2 }, slvl: 1, sticky: true, sound: S.invoke, desc: 'One ally grows a size category — heavier blows (+2 damage) for the rest of the room. Put it on the fighter.' },
  blindness:     { key: 'blindness',     name: 'Blindness',       icon: '🙈', effect: 'save_debuff', debuff: 'blinded', save: 'fort', target: 'enemy', slvl: 2, sound: S.umbral, desc: 'Fortitude save or STRUCK BLIND — −4 to hit and denied its Dex (easier to hit, Sneak-Attackable) for caster-level rounds.' },
  dazemonster:   { key: 'dazemonster',   name: 'Daze Monster',    icon: '💫', effect: 'save_debuff', debuff: 'dazed', save: 'will', target: 'enemy', slvl: 2, sound: S.invoke, desc: 'Will save or DAZED — the creature loses its next turn outright. Cheap, reliable turn-denial.' },
  falselife:     { key: 'falselife',     name: 'False Life',      icon: '🫀', effect: 'buff', target: 'self', buff: { conHp: 1 }, slvl: 2, sticky: true, sound: S.umbral, desc: 'Necromantic vigor — the caster gains temporary HP (+1 per level) for the rest of the room.' },
  flameblade:    { key: 'flameblade',    name: 'Flame Blade',     icon: '🗡️', effect: 'touch', die: 8, dice: 'halflevel', dcap: 10, dtype: 'fire', target: 'enemy', slvl: 2, sound: S.fire, desc: 'A scimitar of pure fire — a touch attack for ½level d8 FIRE (max 10d8).' },
  stinkingcloud: { key: 'stinkingcloud', name: 'Stinking Cloud',  icon: '🤢', effect: 'save_debuff', debuff: 'sickened', save: 'fort', target: 'enemy', slvl: 3, desc: 'A choking miasma envelops one foe — Fortitude save or NAUSEATED: retching, losing turns while it lingers.' },
  magicvestment: { key: 'magicvestment', name: 'Magic Vestment',  icon: '🥋', effect: 'buff', target: 'ally', buff: { ac: 3 }, slvl: 3, sticky: true, persist: true, sound: S.invoke, desc: 'An ally\'s armor drinks in enchantment — +3 AC for the rest of the DUNGEON (an hour-per-level blessing, castable at the door like Mage Armor).' },
  sleetstorm:    { key: 'sleetstorm',    name: 'Sleet Storm',     icon: '🌨️', effect: 'grease', target: 'aoe', randN: 2, randDie: 4, save: 'reflex', slvl: 3, sound: S.gust, desc: 'Driving ice sheets the ground — a RANDOM 2d4 foes save Reflex or slip PRONE.' },
  forcepunch:    { key: 'forcepunch',    name: 'Force Punch',     icon: '👊', effect: 'forcepush', target: 'enemy', slvl: 3, sound: S.gust, desc: 'A fist of pure force SLAMS a foe backward — every melee ally who can act gets a FREE attack against it as it reels. You forgo your own strike.' },
  airwalk:       { key: 'airwalk',       name: 'Air Walk',        icon: '🌤️', effect: 'buff', target: 'ally', buff: {}, fly: true, canHitFlyers: true, slvl: 4, sticky: true, sound: S.invoke, desc: 'One ally treads the air itself — airborne for the room: grounded foes can\'t reach them, and they CAN close with flyers. The divine answer to Fly.' },
  divinepower:   { key: 'divinepower',   name: 'Divine Power',    icon: '⚡', effect: 'buff', target: 'self', buff: { toHit: 4, dmg: 4, conHp: 1 }, slvl: 4, sticky: true, sound: S.charge, desc: 'The caster channels their god\'s might — +1 to hit and damage per 3 caster levels (max +6), temporary HP equal to your level, and an EXTRA attack whenever you full attack (doesn\'t stack with Haste\'s). Lasts the room — the battle-cleric switch. (PF1)' },
  icestorm:      { key: 'icestorm',      name: 'Ice Storm',       icon: '🧊', effect: 'aoe', target: 'aoe', maxTargets: 4, save: 'reflex', die: 6, dice: 5, dtype: 'cold', slvl: 4, sound: S.coldcone, desc: 'Fist-sized hail hammers up to 4 foes — 5d6 COLD, Reflex for half.' },
  shout:         { key: 'shout',         name: 'Shout',           icon: '📢', effect: 'aoe', target: 'aoe', maxTargets: 3, save: 'fort', die: 6, dice: 5, dtype: 'sonic', slvl: 4, sound: '/audio/draugr_shout03_burning.mp3', desc: 'A devastating sonic BOOM staggers up to 3 foes — 5d6 SONIC, Fortitude for half.' },
  unholyblight:  { key: 'unholyblight',  name: 'Unholy Blight',   icon: '☠️', effect: 'aoe', target: 'aoe', maxTargets: 2, save: 'will', die: 8, dice: 'halflevel', dcap: 5, dtype: 'unholy', vsAlign: 'good', slvl: 4, sound: S.umbral, desc: 'A cold cloud of evil sears 2 foes — Will for half (½level d8). PF1 alignment table (v3.37.170, Toby): GOOD foes take it all, neutral foes half, EVIL foes nothing — in an all-evil room it has no target, and bots skip it.' },
  callstorm:     { key: 'callstorm',     name: 'Call Lightning Storm', icon: '⛈️', effect: 'aoe', target: 'aoe', maxTargets: 3, stormCall: true, stormDice: 5, save: 'reflex', die: 6, dice: 'level', dcap: 15, dtype: 'electricity', slvl: 5, sound: null, desc: 'The sky itself opens — bolts hammer up to 3 foes for level d6 ELECTRICITY (max 15d6), Reflex for half — and the STORM LINGERS: a free 5d6 bolt strikes on each of your turns for the rest of the room (the PF1 lingering storm, auto-called; v3.37.143).' },
  righteousmight:{ key: 'righteousmight',name: 'Righteous Might', icon: '💪', effect: 'buff', target: 'self', buff: { toHit: 2, dmg: 4, ac: 2, cmd: 2 }, slvl: 5, sticky: true, sound: S.charge, desc: 'The caster swells into a GIANT of the faith — +2 to hit, +4 damage, +2 AC, and Large size that anchors you against grabs: +2 CMD vs grapples, trips and bull rushes. Lasts the room.' },
  invisgreater:  { key: 'invisgreater',  name: 'Invisibility, Greater', icon: '🫥', img: '/dungeon/buffs/invisible.webp', effect: 'invisible', greater: true, target: 'ally', slvl: 4, sound: S.invis, desc: 'Total concealment for the whole fight — you STAY invisible even when you attack. Cast it on a rogue ally and they Sneak Attack every foe that cannot see them.' },
  riverofwind:   { key: 'riverofwind',   name: 'River of Wind',  icon: '🌬️', effect: 'grease', target: 'aoe', randN: 3, randDie: 4, save: 'fort', slvl: 4, sound: S.gust, desc: 'A roaring torrent of air bowls over a RANDOM 3d4 foes — Fortitude save or be knocked prone.' },
  // ── 5th-level ──
  stoneskincomm: { key: 'stoneskincomm', name: 'Stoneskin (Communal)', icon: '🪨', effect: 'buff', target: 'self', party: true, buff: {}, dr: 10, sticky: true, slvl: 5, sound: S.invoke, desc: 'The WHOLE party\'s skin turns to stone — DR 10 vs physical blows for every ally, for the rest of the room.' },
  // Greater Magic Weapon — the CRAFT priests' (Brigh/Casandalee) signature team buff: it
  // bumps the party's weapon potency. +1 enhancement per 4 caster levels (max +5), applied
  // as +N to hit & +N damage to EVERY ally for the room. The `gmw` flag drives the level
  // scaling in Dungeon._abBuff (like Inspire Courage).
  greatermagicweapon: { key: 'greatermagicweapon', name: 'Greater Magic Weapon', icon: '🗡️', img: '/dungeon/buffs/bullsstrength.webp', effect: 'buff', target: 'self', party: true, sticky: true, gmw: true, slvl: 3, sound: S.invoke, desc: 'Bless the party\'s weapons — +1 enhancement per 4 caster levels (max +5): +N to hit and +N damage for EVERY ally, for the rest of the room.' },
  cloudkill:     { key: 'cloudkill',     name: 'Cloudkill',      icon: '☠️', effect: 'aoe', target: 'aoe', randN: 3, randDie: 4, maxTargets: 8, save: 'fort', die: 4, dice: 'level', dcap: 10, dtype: 'poison', slvl: 5, sound: S.acid, desc: 'A roiling bank of poison gas engulfs a RANDOM 3d4 foes — Fortitude for half (level d4 poison).' },
  suffocation:   { key: 'suffocation',   name: 'Suffocation',    icon: '🫁', effect: 'savedie', target: 'enemy', save: 'fort', slvl: 5, sound: S.umbral, desc: 'Rip the air from one creature\'s lungs (no effect on undead/constructs) — Fortitude save or DIE; a made save still takes heavy damage.' },
  overlandflight:{ key: 'overlandflight',name: 'Overland Flight', icon: '🕊️', effect: 'overlandflight', target: 'self', slvl: 5, sound: S.invis, desc: 'Soar for the REST OF THE DUNGEON — grounded foes cannot reach you, and you can still cast on the wing. A FREE action, cast once per dungeon (like Mage Armor).' },
  // ── MAGUS spellbook additions (also reuse grease/shield/scorchingray/fly/haste/
  //    dispelmagic/stoneskin/disintegrate/overlandflight from above) ──
  vanish:        { key: 'vanish',        name: 'Vanish',         icon: '👻', effect: 'invisible', target: 'self', slvl: 1, sound: S.invis, desc: "Wink out of sight — enemies can't target you until you attack (a short-lived Invisibility)." },
  bladelash:     { key: 'bladelash',     name: 'Blade Lash',     icon: '🌀', effect: 'bladelash', target: 'enemy', slvl: 1, sound: S.shock, desc: 'Your blade lashes out like a whip — strike one foe and TRIP it (combat-maneuver check); on a success it is knocked prone and loses its turn.' },
  glitterdust:   { key: 'glitterdust',   name: 'Glitterdust',    icon: '✨', effect: 'glitterdust', target: 'aoe', randBase: 1, randDie: 4, save: 'will', slvl: 2, sound: S.glitter, desc: 'A burst of clinging gold dust — a RANDOM 1d4 foes must make a Will save or be BLINDED: −4 to hit and denied their Dex (easier to hit, Sneak-Attackable) for a few rounds.' },
  mirrorimage:   { key: 'mirrorimage',   name: 'Mirror Image',   icon: '🪞', effect: 'mirrorimage', target: 'self', slvl: 2, sound: S.invis, desc: 'Conjure shimmering duplicates (1d4 + 1 per 3 levels, max 8) — each enemy attack that would hit you instead destroys an image, until they are all gone. Lasts the room.' },
  bladeddash:    { key: 'bladeddash',    name: 'Bladed Dash',    icon: '💨', effect: 'bladeddash', target: 'enemy', slvl: 2, sound: S.haste, desc: 'Dash through the fray with a single deadly cut — strike one foe, then you become UNTARGETABLE (no attack, buff, or heal can reach you) until your next turn.' },
  displacement:  { key: 'displacement',  name: 'Displacement',   icon: '🌫️', effect: 'buff', target: 'ally', displace: true, sticky: true, slvl: 3, sound: S.invis, desc: 'An ally\'s form blurs and slips aside (range touch — yours or any ally\'s) — 50% of attacks that would hit them MISS instead, for the rest of the room.' },   // v3.37.138: RANGE TOUCH per PF1 (Josh's range audit) — was locked to self
  fireshield:    { key: 'fireshield',    name: 'Fire Shield',    icon: '🔥', effect: 'buff', target: 'self', fireShield: true, sticky: true, slvl: 4, sound: S.invoke, desc: 'Wreathe yourself in flame — any foe that hits you in melee is scorched for 1d6 + level fire. Lasts the room.' },
  // v3.37.88: enemy crits EXIST now (Josh's ask), so Elemental Body's crit immunity
  // is back and REAL — enforced via opts.critImmune in _monsterSwing. Desc = the
  // enforced set, nothing more (the .86 honesty rule).
  elementalbody: { key: 'elementalbody', name: 'Elemental Body',  icon: '🌪️', effect: 'buff', target: 'self', elemBody: true, sticky: true, slvl: 4, sound: S.invoke, desc: 'Become a being of raw element — IMMUNE to critical hits, paralysis and hold, stun, sickening & blinding, for the rest of the room.' },
  dimensionalblade: { key: 'dimensionalblade', name: 'Dimensional Blade', icon: '🗡️', effect: 'dimensionalblade', target: 'self', freeAction: true, slvl: 5, sound: S.anchor, desc: 'Fold your weapon a half-step out of phase — a FREE action: your strikes resolve as TOUCH attacks (ignoring armor & natural armor) for 1 round.' },
  chainlightning:{ key: 'chainlightning',name: 'Chain Lightning', icon: '⚡', effect: 'aoe', target: 'aoe', maxTargets: 10, randBase: 4, randDie: 6, save: 'reflex', die: 6, dice: 'level', dcap: 15, dtype: 'electricity', slvl: 6, sound: null, desc: 'A bolt forks from foe to foe — 4 + 1d6 enemies (5–10), Reflex for half (level d6, cap 15d6).' },   // no fixed sound → rotates through the SND.lightning playlist like Lightning Bolt (Tobias 2026-07-03; the Hetfield one-off stays on Storm of Vengeance)
  dispelmagicgreater: { key: 'dispelmagicgreater', name: 'Dispel Magic, Greater', icon: '🌀', effect: 'cleanse', greater: true, target: 'ally', slvl: 6, sound: S.dispel, desc: 'A sweeping unweaving — end ALL hostile SPELL effects on an ally (hold, slow, magical blindness), or tear every buff off a foe. Physical conditions stay (PF1).' },
  trueseeing:    { key: 'trueseeing',    name: 'True Seeing',     icon: '👁️', effect: 'buff', target: 'ally', trueSeeing: true, sticky: true, slvl: 6, sound: S.invoke, desc: 'Range TOUCH — cast it on yourself or ANY ally. The target\'s eyes pierce all deception: see through darkness, ignore illusions and mirror images, and strike the invisible. Put it on the fighter with the most swings. Lasts the room.' },
  seeinvisibility: { key: 'seeinvisibility', name: 'See Invisibility', icon: '🔎', effect: 'buff', target: 'self', seeInvis: true, sticky: true, slvl: 2, sound: S.invoke, desc: 'Your eyes catch the unseen — you can find, target and strike INVISIBLE foes with no concealment miss. (It does NOT pierce mirror images or a displaced blur — that needs True Seeing.) Lasts the room.' },
  invisibilitypurge: { key: 'invisibilitypurge', name: 'Invisibility Purge', icon: '🔦', effect: 'invispurge', target: 'self', slvl: 3, sound: S.dispel, desc: 'A blaze of revealing light that does NOT DISCRIMINATE — EVERY invisible creature in the room is dragged into view, YOUR OWN ALLIES INCLUDED, and nothing on either side can turn invisible again this room. Purge while your rogue lies in wait and you burn him too. (It does not touch mirror image or displacement — that needs True Seeing.)' },
  // ── HIGH ARCANE (7th–9th) — without these, a sorcerer past L13 had the SLOTS
  //    but no spells to put in them (Josh: "L15, never got my 7th-level spells").
  delayedfireball: { key: 'delayedfireball', name: 'Delayed Blast Fireball', icon: '🔥', effect: 'aoe', target: 'aoe', maxTargets: 8, save: 'reflex', die: 6, dice: 'level', dcap: 20, dtype: 'fire', slvl: 7, sounds: FIREBALL_SFX, desc: 'A roiling fireball engulfs up to 8 foes — 1d6 fire per caster level (max 20d6), Reflex for half.' },
  fingerofdeath: { key: 'fingerofdeath', name: 'Finger of Death', icon: '💀', effect: 'savedie', target: 'enemy', save: 'fort', slvl: 7, sound: S.umbral, desc: 'A word of death stops one heart (no effect on undead/constructs) — Fortitude save or DIE; a made save still takes heavy negative damage.' },
  horridwilting: { key: 'horridwilting', name: 'Horrid Wilting', icon: '🥀', effect: 'aoe', target: 'aoe', maxTargets: 10, save: 'fort', die: 6, dice: 'level', dcap: 20, dtype: 'negative', slvl: 8, sound: S.umbral, desc: 'Moisture is ripped from up to 10 foes — 1d6 per caster level (max 20d6), Fortitude for half.' },
  polarray: { key: 'polarray', name: 'Polar Ray', icon: '❄️', effect: 'touch', target: 'enemy', die: 6, dice: 'level', dcap: 25, dtype: 'cold', slvl: 8, sound: S.coldcone, desc: 'A lance of utter cold — ranged touch, 1d6 per caster level (max 25d6).' },
  meteorswarm: { key: 'meteorswarm', name: 'Meteor Swarm', icon: '☄️', effect: 'aoe', target: 'aoe', maxTargets: 12, save: 'reflex', die: 6, dice: 'level', dcap: 24, dtype: 'fire', slvl: 9, sounds: FIREBALL_SFX, desc: 'Four blazing meteors scatter the room — up to 12 foes, 1d6 fire per caster level (max 24d6), Reflex for half.' },
  wailbanshee: { key: 'wailbanshee', name: 'Wail of the Banshee', icon: '😱', effect: 'savedie', target: 'enemy', save: 'fort', slvl: 9, sound: S.umbral, desc: 'A keening cry of death (no effect on undead/constructs) — Fortitude save or DIE; a made save still takes heavy damage.' },
  // ── HIGH-LEVEL LIST EXPANSION (Tobias approved 2026-07-02) — CRB staples riding
  // existing effects, filling the cliff above 5th (cleric had NO 6/8/9th spells).
  flamestrike:    { key: 'flamestrike',    name: 'Flame Strike',      icon: '🔥', effect: 'aoe', target: 'aoe', maxTargets: 4, save: 'reflex', die: 6, dice: 'level', dcap: 15, dtype: 'fire', slvl: 5, sounds: FIREBALL_SFX, desc: 'A column of divine fire scours up to 4 foes — 1d6 per caster level (max 15d6), Reflex for half.' },
  slayliving:     { key: 'slayliving',     name: 'Slay Living',       icon: '☠️', effect: 'savedie', target: 'enemy', save: 'fort', slvl: 5, sound: S.umbral, desc: 'A death-touch stops one living heart (no effect on undead/constructs) — Fortitude save or DIE; a made save still takes heavy damage.' },
  healspell:      { key: 'healspell',      name: 'Heal',              icon: '💖', effect: 'heal', heal: 'single', healDice: 15, healCap: 25, target: 'ally', slvl: 6, sound: '/audio/spell_cure.mp3', desc: 'A torrent of positive energy knits the most-hurt ally — 15d8 + caster level (max +25).' },
  // ── CRB BATCH 2: WALLS & ZONES (v3.37.146 — Toby's ruling 2026-08-31: a standing wall
  // keeps the party from being flanked or sneak-attacked and caps melee attackers at TWO
  // per target per round; each wall adds its own rider on the foes that press through).
  wallfire:  { key: 'wallfire',  name: 'Wall of Fire',  icon: '🔥', effect: 'wall', target: 'self', slvl: 4, wallCap: 2, wallRider: 'fire', sound: '/audio/spell_fireball.mp3',  desc: 'A curtain of flame across the field. While it stands, melee foes can reach at most 2 of them per target each round, no one can be flanked or sneak-attacked, and any melee foe pressing through it burns for 2d6 + caster level fire. Flyers cross over it; archers shoot over it. Lasts the room (level rounds, max 10); a new wall replaces the old.' },
  wallice:   { key: 'wallice',   name: 'Wall of Ice',   icon: '🧊', effect: 'wall', target: 'self', slvl: 4, wallCap: 2, wallRider: 'cold', sound: '/audio/spell_frost_ray.mp3', desc: 'A sheet of solid ice across the field. Melee foes can reach at most 2 of them per target each round, no one can be flanked or sneak-attacked, and a melee foe breaking through it takes 1d6 + caster level cold. Flyers cross over it; archers shoot over it. Lasts the room (level rounds, max 10).' },
  wallforce: { key: 'wallforce', name: 'Wall of Force', icon: '🟦', effect: 'wall', target: 'self', slvl: 5, wallCap: 1, wallRider: 'none', sound: S.invoke,                       desc: 'An invisible, impassable pane of force. Nothing burns or breaks it: only ONE melee foe per target can find a way around it each round, and no one can be flanked or sneak-attacked. Flyers cross over it; archers shoot over it. Lasts the room (level rounds, max 10).' },
  web:       { key: 'web',       name: 'Web',           icon: '🕸️', effect: 'wall', target: 'self', slvl: 2, wallCap: 2, wallRider: 'web',  save: 'reflex', sound: '/audio/spell_umbral_bolt.mp3', desc: 'Sticky strands fill the field. Melee foes can reach at most 2 of them per target each round, no one can be flanked or sneak-attacked, and a melee foe pressing through must save (Reflex) or stick fast and lose its turn. Flyers cross over it; archers shoot over it. Lasts the room (level rounds, max 10).' },
  solidfog:  { key: 'solidfog',  name: 'Solid Fog',     icon: '🌫️', effect: 'wall', target: 'self', slvl: 4, wallCap: 2, wallRider: 'fog',  sound: S.invoke,                       desc: 'A bank of thick, clinging vapor. Melee foes can reach at most 2 of them per target each round, no one can be flanked or sneak-attacked, and foes wading through it swing at −2 to hit and damage (PF1). Flyers cross over it; archers shoot over it. Lasts the room (level rounds, max 10).' },
  // ── CRB BATCH 3: FEAR & THE MIND (v3.37.153) — fear is mind-affecting (undead/constructs
  // immune); Cause Fear and Scare only bite creatures of 5 HD or less (CR ≤ 5 here).
  causefear:  { key: 'causefear',  name: 'Cause Fear',  icon: '😱', effect: 'save_debuff', debuff: 'frightened', save: 'will', mindAffect: true, hdCap: 5, shakenOnSave: true, target: 'enemy', slvl: 1, sound: '/audio/enemy_lich_gaze.mp3', desc: 'One living foe of 5 HD or less: Will save or it FLEES in terror for 1d4 rounds (loses its turns, and is shaken); a made save leaves it shaken for one round. Mind-affecting: the undead and constructs are immune.' },
  scare:      { key: 'scare',      name: 'Scare',       icon: '👻', effect: 'save_debuff', debuff: 'frightened', save: 'will', mindAffect: true, hdCap: 5, shakenOnSave: true, target: 'enemy', maxTargets: 6, perLevels: 3, slvl: 2, sound: '/audio/enemy_lich_gaze.mp3', desc: 'Up to one foe per three caster levels (max 6), each of 5 HD or less: Will save or it FLEES in terror for 1d4 rounds; a made save leaves it shaken for one round. Mind-affecting.' },
  fear:       { key: 'fear',       name: 'Fear',        icon: '😨', effect: 'save_debuff', debuff: 'panicked', save: 'will', mindAffect: true, shakenOnSave: true, target: 'enemy', maxTargets: 6, slvl: 4, sound: '/audio/enemy_lich_gaze.mp3', desc: 'A cone of dread — up to 6 foes, any size: Will save or each is PANICKED for one round per caster level (max 10) — it flees and loses its turns; a made save leaves it shaken for one round. Mind-affecting. (Adaptation: the cone is the field, no grid.)' },
  confusion:  { key: 'confusion',  name: 'Confusion',   icon: '🤪', effect: 'save_debuff', debuff: 'confused', save: 'will', mindAffect: true, target: 'enemy', maxTargets: 4, slvl: 4, sound: '/audio/spell_umbral_bolt.mp3', desc: 'Up to 4 foes: Will save or CONFUSED for one round per caster level (max 10) — each turn it rolls the book\'s table: 25% acts normally, 25% babbles, 25% hurts itself (1d8 + Str), 25% attacks its nearest ally. Mind-affecting.' },
  feeblemind: { key: 'feeblemind', name: 'Feeblemind',  icon: '🧠', effect: 'save_debuff', debuff: 'feebleminded', save: 'will', mindAffect: true, target: 'enemy', slvl: 5, sound: '/audio/spell_umbral_bolt.mp3', desc: 'One foe: Will save (arcane casters take −4) or its Intelligence and Charisma drop to 1 for the rest of the room — it cannot cast spells at all. The anti-caster hammer. Mind-affecting.' },
  // ── CRB BATCH 4: DIVINE STAPLES (v3.37.154) ──
  deeperdarkness: { key: 'deeperdarkness', name: 'Deeper Darkness', icon: '🌑', effect: 'darkness', deep: true, target: 'aoe', randBase: 2, randDie: 4, rounds: 3, slvl: 3, sound: S.umbral, desc: 'Supernatural darkness swallows a RANDOM 1d4+2 foes for 3 rounds: they cannot act and cannot be hit. Unlike Darkness, ordinary darkvision does NOT pierce it — only True Seeing or blindsense can find them. Snuffs a Daylight in the room (equal level, PF1).' },
  daylight:       { key: 'daylight',       name: 'Daylight',        icon: '🌞', effect: 'daylight', target: 'self', slvl: 3, sound: S.invoke, desc: 'Brilliant light fills the room: every magical darkness on the field (Darkness, Obscuring Mist) is dispelled, and no lesser darkness can form here for the rest of the room. Not true sunlight — it does not burn the undead (PF1). (Adaptation: the room is the area; no foe casts darkness today, so this is the counter waiting for its foe.)' },
  removeparalysis:{ key: 'removeparalysis',name: 'Remove Paralysis', icon: '🩹', effect: 'cleanse', target: 'ally', slvl: 2, sound: S.cure, desc: 'Free an ally from paralysis or slow — ANY source, even a ghoul’s touch, no check needed (PF1).' },
  removeblindness:{ key: 'removeblindness',name: 'Remove Blindness/Deafness', icon: '👁️', effect: 'cleanse', removeBlind: true, target: 'ally', slvl: 3, sound: S.cure, desc: 'Cure an ally of blindness — any source, no check needed (PF1). Deafness has no surface in this dungeon.' },
  harm:           { key: 'harm',           name: 'Harm',            icon: '🖤', effect: 'touch', harm: true, dtype: 'negative', save: 'will', target: 'enemy', slvl: 6, sound: S.umbral, desc: 'A touch that charges a living foe with negative energy: 10 damage per caster level (max 150), Will save for half. The undead are HEALED by it instead — never aim it at them (PF1).' },
  // ── CRB BATCH 5: CONDITION REMOVAL & WARDS (v3.37.155) ──
  removecurse:    { key: 'removecurse',    name: 'Remove Curse',    icon: '🧿', effect: 'cleanse', removeCurse: true, target: 'ally', slvl: 3, sound: S.cure, desc: 'Lift a curse from an ally — no check needed (PF1). A Bestow Curse (−4 to hit and on saves) otherwise clings from room to room for the whole dungeon; Dispel Magic cannot touch it.' },
  removefear:     { key: 'removefear',     name: 'Remove Fear',     icon: '🦁', effect: 'buff', target: 'self', party: true, persist: true, sticky: true, fearWard: true, buff: {}, slvl: 1, sound: S.invoke, desc: 'Steady the party’s nerve: any fear-born shakenness lifts at once, and for the rest of the dungeon each ally shrugs off Daunting Success and takes +4 on saves against fear. (Adaptation: the whole party, not one creature per four levels.)' },
  spellresistance:{ key: 'spellresistance',name: 'Spell Resistance',icon: '🛡️', effect: 'buff', target: 'ally', sticky: true, spellResist: true, buff: {}, slvl: 5, sound: S.invoke, desc: 'Grant an ally spell resistance 12 + your caster level for the room: every enemy SPELL (fireball, hold, magic missile, bestow curse, finger of death…) must beat it or fail. Friendly magic passes freely (harmless spells, PF1).' },
  globelesser:    { key: 'globelesser',    name: 'Lesser Globe of Invulnerability', icon: '🔮', effect: 'buff', target: 'self', party: true, sticky: true, globe: 3, buff: {}, slvl: 4, sound: S.invoke, desc: 'A shimmering globe around the party: enemy spells of 3rd level or lower (fireball, hold person, magic missile, bestow curse, dispel magic) cannot reach anyone inside for the room. Your own spells pass out freely (PF1). (Adaptation: the whole party huddles inside.)' },
  globeofinvuln:  { key: 'globeofinvuln',  name: 'Globe of Invulnerability', icon: '🔮', effect: 'buff', target: 'self', party: true, sticky: true, globe: 4, buff: {}, slvl: 6, sound: S.invoke, desc: 'As the lesser globe, but it turns aside enemy spells of 4th level or lower for the room; Cone of Cold, Hold Monster, Chain Lightning, Disintegrate and Finger of Death still get through (PF1).' },
  deathward:      { key: 'deathward',      name: 'Death Ward',      icon: '⚰️', effect: 'buff', target: 'ally', sticky: true, deathWard: true, buff: {}, slvl: 4, sound: S.invoke, desc: 'Shield an ally from death magic and negative energy for the room: a Finger of Death fails outright and a vampire’s draining touch finds no life to drink (PF1).' },
  // ── CRB BATCH 6: CLOUDS & PHANTASMS (v3.37.156) ──
  acidfog:        { key: 'acidfog',        name: 'Acid Fog',        icon: '🧪', effect: 'wall', target: 'self', slvl: 6, wallCap: 2, wallRider: 'acidfog', sound: S.acid, desc: 'A bank of caustic vapor fills the field: it clings like Solid Fog (melee foes reach at most 2 of them per target each round, no flanking or sneak attacks, foes wading through swing at −2), and every round it eats 2d6 acid into each foe standing in it (PF1). (Adaptation: the fog covers the whole field.)' },
  incendiarycloud:{ key: 'incendiarycloud',name: 'Incendiary Cloud', icon: '🌋', effect: 'wall', target: 'self', slvl: 8, wallCap: 2, wallRider: 'firecloud', save: 'reflex', sound: '/audio/spell_fireball.mp3', desc: 'A roiling cloud of smoke and embers fills the field: it obscures like a fog (melee foes reach at most 2 of them per target each round, no flanking or sneak attacks, foes wading through swing at −2), and every round it burns each foe in it for 4d6 fire, Reflex half (PF1). (Adaptation: the cloud covers the whole field.)' },
  phantasmalkiller:{ key: 'phantasmalkiller', name: 'Phantasmal Killer', icon: '👻', effect: 'savedie', phantasm: true, mindAffect: true, target: 'enemy', save: 'fort', slvl: 4, sound: S.umbral, desc: 'One foe sees its worst nightmare made flesh: Will to disbelieve, then Fortitude or DIE of fright; a made Fortitude save still takes 3d6. Mind-affecting fear and a death effect — the mindless and the unliving are immune (PF1).' },
  weird:          { key: 'weird',          name: 'Weird',           icon: '💀', effect: 'savedie', phantasm: true, mindAffect: true, target: 'aoe', maxTargets: 6, save: 'fort', slvl: 9, sound: S.umbral, desc: 'Phantasmal Killer for the whole field: up to 6 foes each face their nightmare — Will to disbelieve, then Fortitude or DIE; a made Fortitude save still takes 3d6 and leaves them STUNNED a round (PF1; the Strength damage has no surface here).' },
  contagion:      { key: 'contagion',      name: 'Contagion',       icon: '🦠', effect: 'save_debuff', debuff: 'diseased', save: 'fort', target: 'enemy', slvl: 3, sound: S.acid, desc: 'A touch of disease: Fortitude negates, or the foe is DISEASED for the rest of the room — sickened and fatigued (−3 to hit and damage, −1 AC and Reflex, −2 on saves). Undead and constructs do not sicken. (Adaptation: PF1’s diseases deal ability damage over days; here the onset is immediate.)' },
  // ── CRB BATCH 7: THE SUMMON LADDER (v3.37.157) — pool data only, the bestiary's own beasts (v3.37.125 rule) ──
  summonmonster1: { key: 'summonmonster1', name: 'Summon Monster I',    icon: '🐀', effect: 'summon', target: 'self', slvl: 1, summon: { pool: ['dire_rat', 'giant_centipede', 'giant_spider'], count: 1, flavor: 'celestial' }, sound: S.invoke, desc: 'Call ONE celestial vermin — a dire rat, giant centipede or giant spider — to fight for the party. It acts on your initiative and fades after ~1 round per level.' },
  summonmonster2: { key: 'summonmonster2', name: 'Summon Monster II',   icon: '🕷️', effect: 'summon', target: 'self', slvl: 2, summon: { pool: ['dire_rat', 'giant_centipede', 'giant_spider'], count: '1d3', flavor: 'celestial' }, sound: S.invoke, desc: 'Call 1d3 celestial vermin of one kind — dire rats, giant centipedes or giant spiders — to fight for the party (~1 round per level).' },
  summonmonster3: { key: 'summonmonster3', name: 'Summon Monster III',  icon: '🦍', effect: 'summon', target: 'self', slvl: 3, summon: { pool: ['dire_ape'], count: 1, flavor: 'celestial' }, sound: S.invoke, desc: 'Call a celestial dire ape to fight for the party (~1 round per level).' },
  summonmonster5: { key: 'summonmonster5', name: 'Summon Monster V',    icon: '🦎', effect: 'summon', target: 'self', slvl: 5, summon: { pool: ['basilisk', 'silvermane'], count: 1, flavor: 'celestial' }, sound: S.invoke, desc: 'Call a celestial beast — a basilisk or a lioness — to fight for the party (~1 round per level).' },
  summonmonster7: { key: 'summonmonster7', name: 'Summon Monster VII',  icon: '🐻', effect: 'summon', target: 'self', slvl: 7, summon: { pool: ['dire_bear', 'chimera'], count: 1, flavor: 'celestial' }, sound: S.invoke, desc: 'Call a great celestial beast — a dire bear or a chimera — to fight for the party (~1 round per level).' },
  summonmonster9: { key: 'summonmonster9', name: 'Summon Monster IX',   icon: '👼', effect: 'summon', target: 'self', slvl: 9, summon: { pool: ['movanic_deva', 'ikualoa'], count: 1, flavor: 'celestial' }, sound: S.invoke, desc: 'Call down a champion of the heavens — a movanic deva or the great beast Ikualo’a — to fight for the party (~1 round per level).' },
  summonnature1:  { key: 'summonnature1',  name: "Summon Nature's Ally I",   icon: '🐀', effect: 'summon', target: 'self', slvl: 1, summon: { pool: ['dire_rat', 'giant_centipede', 'giant_spider'], count: 1, flavor: 'nature' }, sound: S.invoke, desc: 'The wild answers — ONE dire rat, giant centipede or giant spider scuttles in to fight for the party (~1 round per level).' },
  summonnature2:  { key: 'summonnature2',  name: "Summon Nature's Ally II",  icon: '🕷️', effect: 'summon', target: 'self', slvl: 2, summon: { pool: ['dire_rat', 'giant_centipede', 'giant_spider'], count: '1d3', flavor: 'nature' }, sound: S.invoke, desc: 'The wild answers — 1d3 vermin of one kind (dire rats, giant centipedes or giant spiders) swarm in to fight for the party (~1 round per level).' },
  summonnature3:  { key: 'summonnature3',  name: "Summon Nature's Ally III", icon: '🦍', effect: 'summon', target: 'self', slvl: 3, summon: { pool: ['dire_ape'], count: 1, flavor: 'nature' }, sound: S.invoke, desc: 'The wild answers — a dire ape crashes in to fight for the party (~1 round per level).' },
  summonnature5:  { key: 'summonnature5',  name: "Summon Nature's Ally V",   icon: '🦎', effect: 'summon', target: 'self', slvl: 5, summon: { pool: ['basilisk', 'silvermane'], count: 1, flavor: 'nature' }, sound: S.invoke, desc: 'The wild answers — a basilisk or a lioness stalks in to fight for the party (~1 round per level).' },
  summonnature7:  { key: 'summonnature7',  name: "Summon Nature's Ally VII", icon: '🐻', effect: 'summon', target: 'self', slvl: 7, summon: { pool: ['dire_bear', 'chimera'], count: 1, flavor: 'nature' }, sound: S.invoke, desc: 'The wild answers — a dire bear or a chimera thunders in to fight for the party (~1 round per level).' },
  summonnature9:  { key: 'summonnature9',  name: "Summon Nature's Ally IX",  icon: '🦖', effect: 'summon', target: 'self', slvl: 9, summon: { pool: ['ikualoa'], count: 1, flavor: 'nature' }, sound: S.invoke, desc: 'The wild answers with its greatest — Ikualo’a itself shakes the ground to fight for the party (~1 round per level).' },
  // ── CRB BATCH 8: TRICKS & SAVE-OR-SUFFER (v3.37.158) ──
  blinkspell:      { key: 'blinkspell',      name: 'Blink',             icon: '✨', effect: 'buff', target: 'self', sticky: true, blink: true, buff: {}, slvl: 3, sound: S.invis, desc: 'You flicker between the Material and Ethereal planes for the room: half of the attacks that would hit you pass through nothing, and one in five of your own attacks flickers away (PF1: 50% / 20%). (Adaptation: True Seeing pierces it like Displacement; the ethereal side has no other surface here.)' },
  repulsion:       { key: 'repulsion',       name: 'Repulsion',         icon: '🚫', effect: 'save_debuff', debuff: 'repulsed', save: 'will', target: 'aoe', maxTargets: 8, slvl: 6, sound: S.invoke, desc: 'An invisible field holds the enemy at bay: up to 8 foes, Will negates, or for 1 round per level they cannot close to melee — archers and casters still shoot and cast over it (PF1).' },
  insanity:        { key: 'insanity',        name: 'Insanity',          icon: '🌀', effect: 'save_debuff', debuff: 'confused', permanent: true, mindAffect: true, save: 'will', target: 'enemy', slvl: 7, sound: '/audio/spell_umbral_bolt.mp3', desc: 'A foe’s mind shatters — Will negates, or it is CONFUSED for the rest of the room (permanent, PF1): each turn it acts, babbles, hurts itself or savages its own ally. No effect on the mindless.' },
  balefulpolymorph:{ key: 'balefulpolymorph',name: 'Baleful Polymorph', icon: '🐇', effect: 'save_debuff', debuff: 'polymorphed', save: 'fort', target: 'enemy', slvl: 5, sound: S.invoke, desc: 'Fortitude negates, or the foe becomes a harmless rabbit for the rest of the room: AC 12, a 1d3 nibble, no spells, no flight, no bow — its hit points stay. A boss is too mighty to unmake (the standing save-or-lose boss rule).' },
  // ── CRB BATCH 9: CAGES & WORDS (v3.37.159) ──
  forcecage:      { key: 'forcecage',      name: 'Forcecage',       icon: '🔲', effect: 'forcecage', target: 'enemy', slvl: 7, sound: S.invoke, desc: 'Seal one foe — even a boss — in a windowless cell of force for 1 round per level: NO save, no spell resistance; it can neither act nor be targeted until the cage winks out (PF1’s windowless-cell option).' },
  holyword:       { key: 'holyword',       name: 'Holy Word',       icon: '📯', effect: 'holyword', wordVs: 'good', target: 'aoe', slvl: 7, sound: S.holy, desc: 'A word of pure good: every NONGOOD foe reels, no save (spell resistance applies). Weaker than you by 10 HD: SLAIN; by 5: paralyzed, blinded and rattled; by 1: blinded and rattled; your equal: rattled (sickened 1d4). Above your level: untouched. (Adaptation: CR stands in for HD; deafness has no surface, so it rattles instead.)' },
  blasphemy:      { key: 'blasphemy',      name: 'Blasphemy',       icon: '🗣️', effect: 'holyword', wordVs: 'evil', target: 'aoe', slvl: 7, sound: S.umbral, desc: 'A word of pure evil: every NONEVIL foe reels, no save (SR applies) — slain / paralyzed / blinded / rattled by how far below your level it is, as Holy Word. (Adaptation: any cleric may speak it — heroes carry no alignment; CR stands in for HD.)' },
  dictum:         { key: 'dictum',         name: 'Dictum',          icon: '⚖️', effect: 'holyword', wordVs: 'lawful', target: 'aoe', slvl: 7, sound: S.holy, desc: 'A word of pure law: every NONLAWFUL foe reels, no save (SR applies) — slain / paralyzed / blinded / rattled by how far below your level it is, as Holy Word. (Adaptation: CR stands in for HD.)' },
  wordofchaos:    { key: 'wordofchaos',    name: 'Word of Chaos',   icon: '🌪️', effect: 'holyword', wordVs: 'chaotic', target: 'aoe', slvl: 7, sound: S.umbral, desc: 'A word of pure chaos: every NONCHAOTIC foe reels, no save (SR applies) — slain / paralyzed / blinded / rattled by how far below your level it is, as Holy Word. (Adaptation: CR stands in for HD.)' },
  earthquake:     { key: 'earthquake',     name: 'Earthquake',      icon: '🌋', effect: 'aoe', target: 'aoe', maxTargets: 8, save: 'reflex', die: 6, dice: 8, proneRider: true, slvl: 8, sound: '/audio/spell_fireball.mp3', desc: 'The dungeon floor heaves: up to 8 foes take 8d6 from the collapsing stone (PF1’s cavern result), Reflex half, and a failed save also throws a grounded foe PRONE — its next turn is spent standing. (Adaptation: the caster shapes the quake around the party.)' },
  // ── CRB BATCH 10: CLONES & STAPLES (v3.37.160) ──
  inflictlight:    { key: 'inflictlight', name: 'Inflict Light Wounds', icon: '🖤', effect: 'touch', harm: true, healDice: 1, healCap: 5, dtype: 'negative', save: 'will', target: 'enemy', slvl: 1, sound: S.umbral, desc: 'A touch of negative energy: 1d8 + caster level (max +5) to a living foe, Will half. The undead are HEALED by it instead (PF1).' },
  inflictmoderate: { key: 'inflictmoderate', name: 'Inflict Moderate Wounds', icon: '🖤', effect: 'touch', harm: true, healDice: 2, healCap: 10, dtype: 'negative', save: 'will', target: 'enemy', slvl: 2, sound: S.umbral, desc: 'A touch of negative energy: 2d8 + caster level (max +10) to a living foe, Will half. The undead are HEALED by it instead (PF1).' },
  inflictserious:  { key: 'inflictserious', name: 'Inflict Serious Wounds', icon: '🖤', effect: 'touch', harm: true, healDice: 3, healCap: 15, dtype: 'negative', save: 'will', target: 'enemy', slvl: 3, sound: S.umbral, desc: 'A touch of negative energy: 3d8 + caster level (max +15) to a living foe, Will half. The undead are HEALED by it instead (PF1).' },
  inflictcritical: { key: 'inflictcritical', name: 'Inflict Critical Wounds', icon: '🖤', effect: 'touch', harm: true, healDice: 4, healCap: 20, dtype: 'negative', save: 'will', target: 'enemy', slvl: 4, sound: S.umbral, desc: 'A touch of negative energy: 4d8 + caster level (max +20) to a living foe, Will half. The undead are HEALED by it instead (PF1).' },
  massinflictlight: { key: 'massinflictlight', name: 'Mass Inflict Light Wounds', icon: '🖤', effect: 'inflictmass', healDice: 1, healCap: 25, dtype: 'negative', save: 'will', target: 'aoe', maxTargets: 6, slvl: 5, sound: S.umbral, desc: 'Negative energy washes over up to 6 foes: 1d8 + caster level (max +25) each, Will half; undead among them are HEALED instead (PF1).' },
  massinflictmoderate: { key: 'massinflictmoderate', name: 'Mass Inflict Moderate Wounds', icon: '🖤', effect: 'inflictmass', healDice: 2, healCap: 30, dtype: 'negative', save: 'will', target: 'aoe', maxTargets: 6, slvl: 6, sound: S.umbral, desc: 'Negative energy washes over up to 6 foes: 2d8 + caster level (max +30) each, Will half; undead among them are HEALED instead (PF1).' },
  massinflictserious: { key: 'massinflictserious', name: 'Mass Inflict Serious Wounds', icon: '🖤', effect: 'inflictmass', healDice: 3, healCap: 35, dtype: 'negative', save: 'will', target: 'aoe', maxTargets: 6, slvl: 7, sound: S.umbral, desc: 'Negative energy washes over up to 6 foes: 3d8 + caster level (max +35) each, Will half; undead among them are HEALED instead (PF1).' },
  massinflictcritical: { key: 'massinflictcritical', name: 'Mass Inflict Critical Wounds', icon: '🖤', effect: 'inflictmass', healDice: 4, healCap: 40, dtype: 'negative', save: 'will', target: 'aoe', maxTargets: 6, slvl: 8, sound: S.umbral, desc: 'Negative energy washes over up to 6 foes: 4d8 + caster level (max +40) each, Will half; undead among them are HEALED instead (PF1).' },
  magicweapon:    { key: 'magicweapon',    name: 'Magic Weapon',    icon: '🗡️', effect: 'buff', target: 'ally', sticky: true, gmw: true, gmwFlat: 1, buff: {}, slvl: 1, sound: S.invoke, desc: 'One ally’s weapon gains a +1 enhancement bonus (+1 to hit and damage) for the room. An enhancement bonus never stacks — a Greater Magic Weapon or Greater Magic Fang already up makes this a wasted slot (PF1).' },
  greatermagicfang:{ key: 'greatermagicfang', name: 'Greater Magic Fang', icon: '🐾', effect: 'buff', target: 'ally', persist: true, sticky: true, gmw: true, buff: {}, slvl: 3, sound: S.invoke, desc: 'Bless an ally’s natural weapons — +1 enhancement per 4 caster levels (max +5) to hit and damage for the rest of the dungeon (PF1: 1 hour/level). Cast it on the druid in wild shape or a claw-fighting ally; it does not stack with Greater Magic Weapon.' },
  charmmonster:   { key: 'charmmonster',   name: 'Charm Monster',   icon: '💞', effect: 'charm', target: 'enemy', save: 'will', slvl: 4, sound: S.fascinate, desc: 'ANY living creature, Will save or CHARMED — it regards your party as friends and will not attack you (it only tends its own side); a hit snaps it out. No effect on the mindless.' },
  masscharmmonster:{ key: 'masscharmmonster', name: 'Mass Charm Monster', icon: '💞', effect: 'masscharm', target: 'aoe', maxTargets: 6, save: 'will', slvl: 8, sound: S.fascinate, desc: 'Up to 6 living creatures, Will save or CHARMED — they stop attacking the party; a hit snaps each out. No effect on the mindless.' },
  deepslumber:    { key: 'deepslumber',    name: 'Deep Slumber',    icon: '💤', effect: 'sleep', target: 'aoe', maxTargets: 5, save: 'will', slvl: 3, sound: S.sleep, desc: 'Up to 5 foes must save or fall ASLEEP — helpless, losing turns until struck (PF1: 10 HD of creatures; here the count stands in for the HD).' },
  suggestion:     { key: 'suggestion',     name: 'Suggestion',      icon: '🗣️', effect: 'charm', target: 'enemy', save: 'will', slvl: 3, sound: S.fascinate, desc: 'A reasonable-sounding course of action: one foe, Will save or it stops attacking the party until struck (the charm mechanics stand in for the suggestion). No effect on the mindless.' },
  dismissal:      { key: 'dismissal',      name: 'Dismissal',       icon: '🚪', effect: 'savedie', target: 'enemy', save: 'will', onlyOutsiders: true, slvl: 4, sound: '/audio/spell_dimensional_anchor.mp3', desc: 'Send ONE outsider back to its home plane — Will save or GONE; a made save still wracks it. Only works on outsiders (demons, devils, fiends). Banishment is the greater version.' },
  commandgreater: { key: 'commandgreater', name: 'Greater Command', icon: '🗣️', effect: 'save_debuff', target: 'aoe', maxTargets: 5, save: 'will', debuff: 'commanded', mindAffect: true, slvl: 5, sound: S.anchor, desc: '"FALL!" — up to 5 foes, Will save or each drops PRONE and loses its next turn. Mind-affecting and language-driven: the mindless dead and constructs don’t listen.' },
  confusionlesser:{ key: 'confusionlesser',name: 'Lesser Confusion', icon: '🤪', effect: 'save_debuff', debuff: 'confused', oneRound: true, mindAffect: true, save: 'will', target: 'enemy', slvl: 1, sound: '/audio/spell_umbral_bolt.mp3', desc: 'One foe, Will save or CONFUSED for a single round — it rolls the confusion table once. No effect on the mindless.' },
  shoutgreater:   { key: 'shoutgreater',   name: 'Greater Shout',   icon: '📢', effect: 'aoe', target: 'aoe', maxTargets: 3, save: 'fort', die: 6, dice: 10, dtype: 'sonic', stunRider: true, slvl: 8, sound: '/audio/draugr_shout03_burning.mp3', desc: 'A devastating sonic BOOM staggers up to 3 foes — 10d6 SONIC, Fortitude for half, and a failed save also STUNS for a round (PF1).' },
  trueresurrection:{ key: 'trueresurrection', name: 'True Resurrection', icon: '✨', effect: 'revive', raiseDead: true, full: true, target: 'ally', slvl: 9, sound: S.revive, desc: 'Fully resurrect a SLAIN ally — back in the run at FULL health. (As Resurrection: the no-body, any-age clause has no surface here.)' },
  regenerate:     { key: 'regenerate',     name: 'Regenerate',      icon: '🌿', effect: 'heal', heal: 'single', healDice: 4, healCap: 35, target: 'ally', slvl: 7, sound: S.cure, desc: 'Regrow what was lost: heal an ally 4d8 + caster level (max +35). (The severed-limb clause has no surface here.)' },
  faeriefire:     { key: 'faeriefire',     name: 'Faerie Fire',     icon: '🔥', effect: 'glitterdust', revealOnly: true, target: 'aoe', slvl: 1, sound: S.glitter, desc: 'Pale light limns every foe: any INVISIBLE foe is revealed for the room, no save. (PF1: it also negates blur and displacement — no foe here has either.)' },
  hypnotism:      { key: 'hypnotism',      name: 'Hypnotism',       icon: '🌀', effect: 'fascinate', target: 'aoe', maxTargets: 1, save: 'will', slvl: 1, sound: S.fascinate, desc: 'One foe, Will save or it stands FASCINATED — losing its turns until something hits it. (PF1: 2d4 HD; here one foe.) No effect on the mindless.' },
  hypnoticpattern:{ key: 'hypnoticpattern',name: 'Hypnotic Pattern', icon: '🌀', effect: 'fascinate', target: 'aoe', maxTargets: 3, save: 'will', slvl: 2, sound: S.fascinate, desc: 'Up to 3 foes, Will save or FASCINATED — losing their turns until something hits them. (PF1: 2d4 + CL HD; here three foes.) No effect on the mindless.' },
  rainbowpattern: { key: 'rainbowpattern', name: 'Rainbow Pattern', icon: '🌈', effect: 'fascinate', target: 'aoe', maxTargets: 5, save: 'will', slvl: 4, sound: S.fascinate, desc: 'Up to 5 foes, Will save or FASCINATED — losing their turns until something hits them. (PF1: 24 HD; here five foes.) No effect on the mindless.' },
  invisibilitysphere: { key: 'invisibilitysphere', name: 'Invisibility Sphere', icon: '👻', effect: 'invisible', party: true, target: 'self', slvl: 3, sound: S.invis, desc: 'The whole party fades from sight — each ally unseen until they strike.' },
  massinvisibility: { key: 'massinvisibility', name: 'Mass Invisibility', icon: '👻', effect: 'invisible', party: true, target: 'self', slvl: 7, sound: S.invis, desc: 'The whole party fades from sight — each ally unseen until they strike. (As Invisibility Sphere; PF1’s wider area has no surface here.)' },
  massenlarge:     { key: 'massenlarge', name: "Mass Enlarge Person", icon: '🦣', effect: 'buff', target: 'self', party: true, sticky: true, buff: { dmg: 2 }, slvl: 4, sound: S.invoke, desc: 'Every ally grows a size category — heavier blows (+2 damage) for the rest of the room.' },
  eaglessplendor:  { key: 'eaglessplendor', name: "Eagle’s Splendor", icon: '🦅', effect: 'buff', target: 'ally', sticky: true, buff: { castMod: 2, castStat: 'cha' }, slvl: 2, sound: S.invoke, desc: '+4 Charisma: a CHARISMA caster (sorcerer, bard, oracle, paladin) gets +2 to spell DCs and spell attacks for the room. On anyone else it only shines (adaptation: no other Charisma surface here).' },
  foxscunning:     { key: 'foxscunning', name: "Fox’s Cunning", icon: '🦊', effect: 'buff', target: 'ally', sticky: true, buff: { castMod: 2, castStat: 'int' }, slvl: 2, sound: S.invoke, desc: '+4 Intelligence: an INTELLIGENCE caster (wizard, magus, witch) gets +2 to spell DCs and spell attacks for the room. On anyone else it only sharpens wit (adaptation: no other Intelligence surface here).' },
  owlswisdom:      { key: 'owlswisdom', name: "Owl’s Wisdom", icon: '🦉', effect: 'buff', target: 'ally', sticky: true, buff: { castMod: 2, castStat: 'wis' }, slvl: 2, sound: S.invoke, desc: '+4 Wisdom: a WISDOM caster (cleric, druid, ranger, inquisitor) gets +2 to spell DCs and spell attacks for the room. On anyone else it only steadies (adaptation: no other Wisdom surface here).' },
  masseagles:      { key: 'masseagles', name: "Mass Eagle’s Splendor", icon: '🦅', effect: 'buff', target: 'self', party: true, sticky: true, buff: { castMod: 2, castStat: 'cha' }, slvl: 6, sound: S.invoke, desc: 'Eagle’s Splendor on the whole party: every Charisma caster gets +2 to spell DCs and spell attacks for the room.' },
  massfoxes:       { key: 'massfoxes', name: "Mass Fox’s Cunning", icon: '🦊', effect: 'buff', target: 'self', party: true, sticky: true, buff: { castMod: 2, castStat: 'int' }, slvl: 6, sound: S.invoke, desc: 'Fox’s Cunning on the whole party: every Intelligence caster gets +2 to spell DCs and spell attacks for the room.' },
  massowls:        { key: 'massowls', name: "Mass Owl’s Wisdom", icon: '🦉', effect: 'buff', target: 'self', party: true, sticky: true, buff: { castMod: 2, castStat: 'wis' }, slvl: 6, sound: S.invoke, desc: 'Owl’s Wisdom on the whole party: every Wisdom caster gets +2 to spell DCs and spell attacks for the room.' },
  massbears:       { key: 'massbears', name: "Mass Bear’s Endurance", icon: '🐻', effect: 'buff', target: 'self', party: true, sticky: true, buff: { conHp: 2 }, slvl: 6, sound: S.invoke, desc: 'Bear-hardy, all of you — every ally gains temporary HP (+2 per level) for the rest of the room.' },
  massbulls:       { key: 'massbulls', name: "Mass Bull’s Strength", icon: '💪', effect: 'buff', target: 'self', party: true, sticky: true, buff: { toHit: 2, dmg: 2 }, slvl: 6, sound: S.invoke, desc: 'Every ally gets +2 to hit and +2 melee damage for the rest of the room.' },
  masscats:        { key: 'masscats', name: "Mass Cat’s Grace", icon: '🐈', effect: 'buff', target: 'self', party: true, sticky: true, buff: { ac: 2, toHit: 1, dexMod: 1 }, slvl: 6, sound: S.invoke, desc: 'Feline-quick, all of you — every ally gets +2 AC and +1 ranged to-hit (Dex) for the rest of the room.' },
  energydrain:    { key: 'energydrain',    name: 'Energy Drain',    icon: '🩸', effect: 'touch', target: 'enemy', die: 4, dice: 'level', dcap: 16, dtype: 'negative', slvl: 9, sound: S.umbral, desc: 'A black ray that drinks the soul — ranged touch, 1d4 per caster level (max 16d4) negative energy (PF1’s 2d4 negative levels have no surface — the drain is damage here). No effect on undead.' },
  chaoshammer:    { key: 'chaoshammer',    name: 'Chaos Hammer',    icon: '🔨', effect: 'aoe', target: 'aoe', maxTargets: 3, save: 'will', die: 8, dice: 'halflevel', dcap: 5, vsAlign: 'lawful', slowRider: true, slvl: 4, sound: S.umbral, desc: 'Anarchic energy batters up to 3 foes — 1d8 per 2 levels (max 5d8), Will half: LAWFUL foes take it all and a failed save also SLOWS them 1d6 rounds; neutral foes take half; chaotic foes are untouched (PF1).' },
  orderswrath:    { key: 'orderswrath',    name: 'Order’s Wrath',   icon: '⚖️', effect: 'aoe', target: 'aoe', maxTargets: 3, save: 'will', die: 8, dice: 'halflevel', dcap: 5, vsAlign: 'chaotic', stunRider: true, slvl: 4, sound: S.holy, desc: 'Axiomatic energy hammers up to 3 foes — 1d8 per 2 levels (max 5d8), Will half: CHAOTIC foes take it all and a failed save also DAZES them a round; neutral foes take half; lawful foes are untouched (PF1).' },
  bane:           { key: 'bane',           name: 'Bane',            icon: '🕯️', effect: 'save_debuff', debuff: 'baned', mindAffect: true, save: 'will', target: 'aoe', maxTargets: 8, slvl: 1, sound: S.umbral, desc: 'Dread saps the enemy line: up to 8 foes, Will negates, or −1 to hit, damage and saves for the room (PF1: −1 attacks and −1 on saves vs fear; it rides the Prayer penalty here). Mind-affecting.' },
  aid:            { key: 'aid',            name: 'Aid',             icon: '🛡️', effect: 'buff', target: 'ally', sticky: true, buff: { toHit: 1, save: 1, tempHp: 1 }, slvl: 2, sound: S.invoke, desc: 'One ally takes heart: +1 to hit, +1 on saves and 1d8 + caster level (max +10) temporary HP for the room (PF1: the +1 saves is vs fear only).' },
  ragespell:      { key: 'ragespell',      name: 'Rage',            icon: '😤', effect: 'buff', target: 'self', party: true, sticky: true, buff: { toHit: 1, dmg: 1, save: 1, acPen: 2, conHp: 1 }, slvl: 3, sound: S.invoke, desc: 'The whole party flies into a rage: +2 Str and Con (+1 to hit and damage, +1 HP per level), +1 on Will saves, −2 AC for the room (PF1).' },
  limitedwish:    { key: 'limitedwish',    name: 'Limited Wish',    icon: '🌠', effect: 'wish', limited: true, target: 'enemy', slvl: 7, sound: S.invoke, desc: 'Bend reality a little. The magic reads your need: ONE fallen ally is called back; else a badly-hurt party is mended (10d8 + caster level, max +15, to everyone); else it tears at your chosen foe — Will save for a lighter wound (it cannot unmake anyone: that is Wish).' },
  // ── CRB BATCH 11: WARDS (v3.37.161) ──
  blur:            { key: 'blur', name: "Blur", icon: '🌫️', effect: 'buff', target: 'ally', sticky: true, blur: true, buff: {}, slvl: 2, sound: S.invoke, desc: 'An ally’s outline wavers: 20% of the attacks that would hit them miss for the room (PF1). True Seeing pierces it, like Displacement; an enemy Dispel can rip it.' },
  entropicshield:  { key: 'entropicshield', name: "Entropic Shield", icon: '🌀', effect: 'buff', target: 'self', sticky: true, entropic: true, buff: {}, slvl: 1, sound: S.invoke, desc: 'A shimmering field around you: enemy ARROWS, bolts and thrown weapons miss you 20% of the time for the room (PF1: ranged attacks only — melee and spells are unaffected).' },
  protarrows:      { key: 'protarrows', name: "Protection from Arrows", icon: '🏹', effect: 'buff', target: 'ally', sticky: true, protArrows: true, buff: {}, slvl: 2, sound: S.invoke, desc: 'An ally shrugs off ranged weapons: DR 10 against every arrow, bolt and thrown blade, from a pool of 10 per caster level (max 100) for the room (PF1: DR 10/magic).' },
  windwall:       { key: 'windwall',       name: 'Wind Wall',       icon: '🌬️', effect: 'windwall', target: 'self', slvl: 3, sound: S.invoke, desc: 'A curtain of roaring wind across the field for 1 round per level (max 10): every enemy arrow, bolt and thrown weapon is flung aside — spells and melee pass (PF1).' },
  sanctuary:       { key: 'sanctuary', name: "Sanctuary", icon: '🕊️', effect: 'buff', target: 'self', sticky: true, sanctuary: true, buff: {}, slvl: 1, sound: S.invoke, desc: 'Foes cannot bring themselves to attack you — you are untargetable until YOU attack or cast at a foe, which ends it (PF1: Will negates per attacker; here the ward simply holds until you break it).' },
  truestrike:     { key: 'truestrike',     name: 'True Strike',     icon: '🎯', effect: 'buff', target: 'self', trueStrike: true, buff: {}, slvl: 1, sound: S.invoke, desc: 'Your next attack roll gains +20 (PF1 insight). Spent by the next swing or ray.' },
  keenedge:        { key: 'keenedge', name: "Keen Edge", icon: '🔪', effect: 'buff', target: 'ally', sticky: true, keenEdge: true, buff: {}, slvl: 3, sound: S.invoke, desc: 'An ally’s blade bites deeper: its critical threat range is DOUBLED for the room (PF1). It does not stack with Improved Critical or a magus’s keen pool.' },
  blessweapon:     { key: 'blessweapon', name: "Bless Weapon", icon: '✝️', effect: 'buff', target: 'self', sticky: true, blessWeapon: true, buff: {}, slvl: 1, sound: S.invoke, desc: 'Your weapon shines with holy power for the room: every critical threat against an EVIL foe confirms automatically (PF1). The good-alignment DR clause has no surface here — no foe carries DR/good.' },
  resistfire:      { key: 'resistfire', name: "Resist Energy (Fire)", icon: '🔥', effect: 'buff', target: 'ally', sticky: true, resistType: 'fire', buff: {}, slvl: 2, sound: S.invoke, desc: 'An ally ignores the first 10 points of fire damage from each attack or spell for the room — 20 at caster level 7, 30 at 11 (PF1). One energy type per casting; this is the fire version.' },
  resistcold:      { key: 'resistcold', name: "Resist Energy (Cold)", icon: '❄️', effect: 'buff', target: 'ally', sticky: true, resistType: 'cold', buff: {}, slvl: 2, sound: S.invoke, desc: 'An ally ignores the first 10 points of cold damage from each attack or spell for the room — 20 at caster level 7, 30 at 11 (PF1). One energy type per casting; this is the cold version.' },
  resistacid:      { key: 'resistacid', name: "Resist Energy (Acid)", icon: '🧪', effect: 'buff', target: 'ally', sticky: true, resistType: 'acid', buff: {}, slvl: 2, sound: S.invoke, desc: 'An ally ignores the first 10 points of acid damage from each attack or spell for the room — 20 at caster level 7, 30 at 11 (PF1). One energy type per casting; this is the acid version.' },
  resistelectricity: { key: 'resistelectricity', name: "Resist Energy (Electricity)", icon: '⚡', effect: 'buff', target: 'ally', sticky: true, resistType: 'electricity', buff: {}, slvl: 2, sound: S.invoke, desc: 'An ally ignores the first 10 points of electricity damage from each attack or spell for the room — 20 at caster level 7, 30 at 11 (PF1). One energy type per casting; this is the electricity version.' },
  resistsonic:     { key: 'resistsonic', name: "Resist Energy (Sonic)", icon: '📢', effect: 'buff', target: 'ally', sticky: true, resistType: 'sonic', buff: {}, slvl: 2, sound: S.invoke, desc: 'An ally ignores the first 10 points of sonic damage from each attack or spell for the room — 20 at caster level 7, 30 at 11 (PF1). One energy type per casting; this is the sonic version.' },
  protectcold:     { key: 'protectcold', name: "Protection from Cold", icon: '❄️', effect: 'buff', target: 'self', party: true, sticky: true, wardType: 'cold', buff: {}, slvl: 3, sound: S.invoke, desc: 'Ward the whole party against COLD: each ally gains a ward that absorbs the next 12 points per caster level (max 120) of cold damage, then burns out (PF1 Protection from Energy — the cold version).' },
  protectacid:     { key: 'protectacid', name: "Protection from Acid", icon: '🧪', effect: 'buff', target: 'self', party: true, sticky: true, wardType: 'acid', buff: {}, slvl: 3, sound: S.invoke, desc: 'Ward the whole party against ACID: each ally gains a ward that absorbs the next 12 points per caster level (max 120) of acid damage, then burns out (PF1 Protection from Energy — the acid version).' },
  protectelectricity: { key: 'protectelectricity', name: "Protection from Electricity", icon: '⚡', effect: 'buff', target: 'self', party: true, sticky: true, wardType: 'electricity', buff: {}, slvl: 3, sound: S.invoke, desc: 'Ward the whole party against ELECTRICITY: each ally gains a ward that absorbs the next 12 points per caster level (max 120) of electricity damage, then burns out (PF1 Protection from Energy — the electricity version).' },
  protectsonic:    { key: 'protectsonic', name: "Protection from Sonic", icon: '📢', effect: 'buff', target: 'self', party: true, sticky: true, wardType: 'sonic', buff: {}, slvl: 3, sound: S.invoke, desc: 'Ward the whole party against SONIC: each ally gains a ward that absorbs the next 12 points per caster level (max 120) of sonic damage, then burns out (PF1 Protection from Energy — the sonic version).' },
  shieldother:     { key: 'shieldother', name: "Shield Other", icon: '🛡️', effect: 'buff', target: 'ally', sticky: true, shieldOther: true, buff: {}, slvl: 2, sound: S.invoke, desc: 'You take the blows meant for an ally: HALF of every wound they suffer lands on you instead for the room (PF1: 1 hour/level, +1 AC and saves — the ward is the damage share here).' },
  spellturning:    { key: 'spellturning', name: "Spell Turning", icon: '🔁', effect: 'buff', target: 'self', sticky: true, spellTurning: true, buff: {}, slvl: 7, sound: S.invoke, desc: 'The next 3 enemy spells aimed at you are turned aside for the room (PF1: 1d4+6 spell levels reflected at the caster — here they fizzle; the reflection has no surface).' },
  cloakofchaos:    { key: 'cloakofchaos', name: "Cloak of Chaos", icon: '🌀', effect: 'buff', target: 'self', party: true, sticky: true, spellResist: true, stackGroup: 'aura8', buff: { ac: 4, save: 4 }, slvl: 8, sound: S.invoke, desc: 'An aura of pure chaos wraps the whole party for the room: +4 AC, +4 on all saves and spell resistance 12 + caster level against enemy magic (PF1: vs lawful sources only; here against everything). The four 8th-level auras share one slot — a second aura does not stack.' },
  holyaura:        { key: 'holyaura', name: "Holy Aura", icon: '✨', effect: 'buff', target: 'self', party: true, sticky: true, spellResist: true, stackGroup: 'aura8', buff: { ac: 4, save: 4 }, slvl: 8, sound: S.invoke, desc: 'An aura of holy light wraps the whole party for the room: +4 AC, +4 on all saves and spell resistance 12 + caster level against enemy magic (PF1: vs evil sources only; here against everything). The four 8th-level auras share one slot — a second aura does not stack.' },
  shieldoflaw:     { key: 'shieldoflaw', name: "Shield of Law", icon: '⚖️', effect: 'buff', target: 'self', party: true, sticky: true, spellResist: true, stackGroup: 'aura8', buff: { ac: 4, save: 4 }, slvl: 8, sound: S.invoke, desc: 'An aura of perfect order wraps the whole party for the room: +4 AC, +4 on all saves and spell resistance 12 + caster level against enemy magic (PF1: vs chaotic sources only; here against everything). The four 8th-level auras share one slot — a second aura does not stack.' },
  unholyaura:      { key: 'unholyaura', name: "Unholy Aura", icon: '🕯️', effect: 'buff', target: 'self', party: true, sticky: true, spellResist: true, stackGroup: 'aura8', buff: { ac: 4, save: 4 }, slvl: 8, sound: S.invoke, desc: 'An aura of unholy dread wraps the whole party for the room: +4 AC, +4 on all saves and spell resistance 12 + caster level against enemy magic (PF1: vs good sources only; here against everything). The four 8th-level auras share one slot — a second aura does not stack.' },
  transformation: { key: 'transformation', name: 'Transformation', icon: '⚔️', effect: 'buff', target: 'self', sticky: true, transform: true, botAvoid: true, buff: { toHit: 2, dmg: 2, ac: 4, conHp: 2 }, slvl: 6, sound: S.invoke, desc: 'You become a warrior for the room: +4 Str, Dex and Con (+2 to hit and damage, +2 HP per level), +4 AC — and NO SPELLS until the room ends (PF1). Bots never cast it.' },
  antilifeshell:   { key: 'antilifeshell', name: "Antilife Shell", icon: '⭕', effect: 'buff', target: 'self', sticky: true, antilife: true, buff: {}, slvl: 6, sound: S.invoke, desc: 'A barrier no living thing can cross: living melee foes cannot close on you for the room — they turn on another ally or strain at the shell. Undead, constructs, archers and spells pass (PF1).' },
  // ── CRB BATCH 12: OFFENSE (v3.37.162) ──
  colorspray:     { key: 'colorspray',     name: 'Color Spray',     icon: '🌈', effect: 'hdladder', mindAffect: true, target: 'aoe', maxTargets: 4, save: 'will', tiers: [{ hd: 2, fx: ['asleep', 'blinded', 'stunned'] }, { hd: 4, fx: ['blinded', 'stunned'] }, { hd: 999, fx: ['stunned'] }], slvl: 1, sound: S.glitter, desc: 'A cone of clashing color, up to 4 foes, Will negates: 2 HD or less fall UNCONSCIOUS, blinded and stunned; 3-4 HD are blinded and stunned; 5 HD and up are stunned a round (PF1). CR stands in for HD; the mindless are immune.' },
  scintillatingpattern: { key: 'scintillatingpattern', name: 'Scintillating Pattern', icon: '🎇', effect: 'hdladder', mindAffect: true, target: 'aoe', maxTargets: 6, tiers: [{ hd: 6, fx: ['asleep'] }, { hd: 12, fx: ['stunned1d4'] }, { hd: 999, fx: ['confused'] }], slvl: 8, sound: S.glitter, desc: 'A twisting pattern no mind can look away from — NO save (PF1): up to 6 foes; 6 HD or less fall UNCONSCIOUS, 7-12 HD are stunned 1d4 rounds, 13 HD and up are confused 1d4 rounds. CR stands in for HD; the mindless are immune.' },
  crushingdespair:{ key: 'crushingdespair',name: 'Crushing Despair', icon: '😞', effect: 'save_debuff', debuff: 'shaken', longShaken: true, mindAffect: true, save: 'will', target: 'aoe', maxTargets: 6, slvl: 4, sound: '/audio/spell_umbral_bolt.mp3', desc: 'A wave of hopelessness: up to 6 foes, Will negates, or −2 to hit, damage and saves for the rest of the room (PF1). Mind-affecting.' },
  mindfog:        { key: 'mindfog',        name: 'Mind Fog',        icon: '🌫️', effect: 'save_debuff', debuff: 'mindfogged', mindAffect: true, save: 'will', target: 'aoe', maxTargets: 6, slvl: 5, sound: S.invoke, desc: 'A bank of mind-numbing fog: up to 6 foes, Will negates, or −10 on all their Will saves for the rest of the room (PF1). Cast it first, then the save-or-suffer spells land. Mind-affecting.' },
  ghoultouch:     { key: 'ghoultouch',     name: 'Ghoul Touch',     icon: '🧟', effect: 'save_debuff', debuff: 'paralyzed', physicalHold: true, save: 'fort', target: 'enemy', slvl: 2, sound: S.umbral, desc: 'A touch of the grave: one living foe, Fortitude negates, or it is PARALYZED (up to 1 round per level; it can shake free on its turns). Physical, not mind-affecting — but the undead do not fear it (adaptation: the touch is assumed to land).' },
  haltundead:     { key: 'haltundead',     name: 'Halt Undead',     icon: '✋', effect: 'save_debuff', debuff: 'paralyzed', physicalHold: true, onlyType: 'undead', save: 'will', target: 'aoe', maxTargets: 3, slvl: 3, sound: S.holy, desc: 'Up to 3 UNDEAD, Will negates (the mindless dead do not save — they simply stop), or they stand HELD for up to 1 round per level. Nothing else is affected (PF1).' },
  resilientsphere:{ key: 'resilientsphere',name: 'Resilient Sphere', icon: '🔮', effect: 'forcecage', save: 'reflex', target: 'enemy', slvl: 4, sound: S.invoke, desc: 'A globe of force snaps shut around one foe — Reflex negates, or it is sealed for 1 round per level: it can neither act nor be targeted until the sphere winks out (PF1). Even a boss.' },
  circleofdeath:  { key: 'circleofdeath',  name: 'Circle of Death', icon: '💀', effect: 'circleofdeath', target: 'aoe', slvl: 6, sound: S.umbral, desc: 'A ripple of negative energy slays 4d4 HD worth of living creatures, weakest first, none above 9 HD: each must make a Fortitude save or DIE (a boss loses half its life instead). CR stands in for HD (PF1).' },
  songofdiscord:  { key: 'songofdiscord',  name: 'Song of Discord', icon: '🎶', effect: 'save_debuff', debuff: 'confused', mindAffect: true, save: 'will', target: 'aoe', maxTargets: 6, slvl: 5, sound: S.fascinate, desc: 'A song that turns the enemy line on itself: up to 6 foes, Will negates, or CONFUSED for 1 round per level — each turn they babble, hurt themselves or savage their own allies (PF1: 50% attack their nearest ally; the confusion table stands in). Mind-affecting.' },
  eyebite:        { key: 'eyebite',        name: 'Eyebite',         icon: '👁️', effect: 'hdladder', target: 'enemy', maxTargets: 1, save: 'fort', tiers: [{ hd: 4, fx: ['asleep'] }, { hd: 9, fx: ['panicked'] }, { hd: 999, fx: ['sickened'] }], slvl: 6, sound: S.umbral, desc: 'Your gaze withers one foe, Fortitude negates: 4 HD or less fall COMATOSE, 5-9 HD are PANICKED (they flee for 1 round per level), 10 HD and up are SICKENED for the room (PF1). CR stands in for HD. (Adaptation: one foe per cast, not one per round.)' },
  magessword:     { key: 'magessword',     name: 'Mage’s Sword',    icon: '⚔️', effect: 'spiritweapon', spiritBonus: { hit: 4, dmg: 6 }, target: 'enemy', slvl: 7, sound: S.holy, desc: 'A blade of pure force hangs over a foe and strikes on each of your turns for 1 round per level — like Spiritual Weapon, but with +4 to hit and +6 damage (PF1: 4d6+3 force, +CL to hit). Never misses for want of a weapon.' },
  flamingsphere:  { key: 'flamingsphere',  name: 'Flaming Sphere',  icon: '🔥', effect: 'aoe', target: 'aoe', maxTargets: 1, save: 'reflex', die: 6, dice: 3, dtype: 'fire', stormCall: true, stormDice: 3, stormType: 'fire', stormNegates: true, slvl: 2, sound: '/audio/spell_fireball.mp3', desc: 'A rolling ball of fire: 3d6 fire to one foe now (Reflex half), and it keeps ROLLING — on each of your turns it burns your mark for 3d6, Reflex negates, for 1 round per level (PF1). It rides the lingering-storm engine; a bigger storm swallows it.' },
  produceflame:   { key: 'produceflame',   name: 'Produce Flame',   icon: '🔥', effect: 'touch', target: 'enemy', die: 6, dice: 1, flatCL: 5, dtype: 'fire', slvl: 1, sound: '/audio/spell_fireball.mp3', desc: 'Flames dance in your palm — a ranged touch for 1d6 + caster level (max +5) fire (PF1; the minute-per-level of repeat throws is one throw per cast here).' },
  wallofthorns:   { key: 'wallofthorns',   name: 'Wall of Thorns',  icon: '🌵', effect: 'wall', target: 'self', slvl: 5, wallCap: 2, wallRider: 'thorns', sound: S.invoke, desc: 'A hedge of tearing thorns across the field: melee foes can reach at most 2 of them per target each round, no one can be flanked or sneak-attacked, and any foe pressing through is torn for 2d6 + caster level (PF1: 25 − AC per 10 ft — the fixed roll stands in).' },
  spikestones:    { key: 'spikestones',    name: 'Spike Stones',    icon: '🪨', effect: 'wall', target: 'self', slvl: 4, wallCap: 2, wallRider: 'spikes', save: 'reflex', sound: S.invoke, desc: 'The floor sprouts stone spikes: melee foes can reach at most 2 of them per target each round, no one can be flanked or sneak-attacked, and a foe pressing through takes 1d8 and must save (Reflex) or be SLOWED 1d4 rounds by its wounded feet (PF1: half speed).' },
  prismaticwall:  { key: 'prismaticwall',  name: 'Prismatic Wall',  icon: '🌈', effect: 'wall', target: 'self', slvl: 8, wallCap: 2, wallRider: 'prismatic', sound: S.glitter, desc: 'A shimmering wall of seven colors: melee foes can reach at most 2 of them per target each round, and any foe pressing through eats a ray — 4d6 of a random energy (Reflex half), or 1 in 8 the VIOLET ray: Fortitude or it is unmade (bosses and the unliving shrug the violet). PF1’s seven-layer wall, folded into one crossing.' },
  disjunction:    { key: 'disjunction',    name: 'Mage’s Disjunction', icon: '💥', effect: 'disjunction', target: 'aoe', slvl: 9, sound: '/audio/spell_dispel.mp3', desc: 'Every magic on every foe comes apart: a Greater Dispel against each foe on the field (PF1: automatic — here each foe still gets its dispel check; the item-destroying clause has no surface).' },
  poison:         { key: 'poison',         name: 'Poison',          icon: '☠️', effect: 'save_debuff', debuff: 'poisoned', save: 'fort', target: 'enemy', slvl: 4, sound: S.acid, desc: 'A touch of virulent poison: one living foe, Fortitude negates, or it is POISONED — sickened for the room and 1d6 poison at the start of each of its next 6 turns (PF1: 1d3 Con per round for 6 rounds; the damage stands in). The undead and constructs are immune.' },
  rustinggrasp:   { key: 'rustinggrasp',   name: 'Rusting Grasp',   icon: '🦀', effect: 'touch', onlyType: 'construct', target: 'enemy', die: 6, dice: 3, flatCL: 15, dtype: 'rust', slvl: 4, sound: S.acid, desc: 'Your touch corrodes metal: a CONSTRUCT takes 3d6 + caster level (max +15), no save (PF1). Against flesh it does nothing — the armor- and weapon-rusting clauses have no surface here.' },
  shatter:        { key: 'shatter',        name: 'Shatter',         icon: '💢', effect: 'aoe', target: 'aoe', maxTargets: 1, onlyType: 'construct', save: 'fort', die: 6, dice: 'level', dcap: 10, dtype: 'sonic', slvl: 2, sound: '/audio/draugr_shout03_burning.mp3', desc: 'A sonic ring that shivers crystal and metal: one CONSTRUCT takes 1d6 per caster level (max 10d6) sonic, Fortitude half (PF1). Living foes and their gear are untouched here.' },
  telekinesis:    { key: 'telekinesis',    name: 'Telekinesis',     icon: '🫳', effect: 'forcepush', target: 'enemy', slvl: 5, sound: S.gust, desc: 'A violent telekinetic thrust hurls a foe backward — every melee ally who can act gets a FREE attack against it as it reels (PF1’s violent thrust / bull rush; the thrown-object damage has no surface). You forgo your own strike.' },
  whirlwind:      { key: 'whirlwind',      name: 'Whirlwind',       icon: '🌪️', effect: 'aoe', target: 'aoe', maxTargets: 6, save: 'reflex', die: 6, dice: 3, stunRider: true, slvl: 8, sound: S.gust, desc: 'A cyclone tears across the field: up to 6 foes take 3d6, Reflex half, and a failed save also lifts and batters them — STUNNED a round (PF1: picked up and flung).' },
  breakenchantment:{ key: 'breakenchantment', name: 'Break Enchantment', icon: '🔓', effect: 'cleanse', breakEnchant: true, target: 'ally', slvl: 5, sound: S.cure, desc: 'Free an ally from every lasting enchantment at once — curse, paralysis, slow, blindness — with one caster-level check against the hostile magic (PF1: 1d20 + CL vs 11 + the effect’s CL). It never dispels a foe.' },
  animatedead:    { key: 'animatedead',    name: 'Animate Dead',    icon: '🧟', effect: 'summon', target: 'self', slvl: 4, summon: { pool: ['skeleton', 'ghoul'], count: '1d4+1', flavor: 'undead' }, sound: S.umbral, desc: 'Raise 1d4+1 lesser undead (skeletons or ghouls) from the room’s dead to fight for the party (PF1: 2 HD per caster level of skeletons/zombies; they crumble when the summoning ends).' },
  controlundead:  { key: 'controlundead',  name: 'Control Undead',  icon: '🕯️', effect: 'dominate', onlyType: 'undead', target: 'enemy', save: 'will', slvl: 7, sound: S.umbral, desc: 'Seize an UNDEAD creature — Will negates, or it FIGHTS FOR YOU, savaging its own allies each turn (it re-saves each turn; breaks if you fall). Nothing living answers it (PF1).' },
  // ── APG/UM BATCH A1: THE OPENING FIVE (v3.37.175) — Tobias (2026-09-29): 'start bringing in spells from APG and UM'.
  //    Same ground rules as the CRB ledger (docs/APG-UM-SPELL-PARITY.md): PF1 numbers, adaptations named in the desc.
  earpiercingscream: { key: 'earpiercingscream', name: 'Ear-Piercing Scream', icon: '😱', effect: 'aoe', target: 'aoe', maxTargets: 1, save: 'fort', die: 6, dice: 'halflevel', dcap: 5, dtype: 'sonic', stunRider: true, slvl: 1, sound: '/audio/draugr_shout03_burning.mp3', desc: 'A shriek of pure sound at one foe: 1d6 sonic per two caster levels (max 5d6) and it is DAZED a round; Fortitude for half and no daze (UM). Adaptation: dazed is the engine\'s stunned — the turn is lost either way.' },
  frigidtouch:       { key: 'frigidtouch',       name: 'Frigid Touch',        icon: '🧊', effect: 'touch', target: 'enemy', die: 6, dice: 4, dtype: 'cold', slowRider: true, slvl: 2, sound: S.frost, desc: 'A melee touch of killing cold: 4d6 cold and the foe is STAGGERED a round — one action on its next turn; a natural 20 leaves it staggered for the rest of the room (UM: 1 minute). Adaptation: staggered is the engine\'s slowed. The undead do not feel the cold.' },
  stonecall:         { key: 'stonecall',         name: 'Stone Call',          icon: '🪨', effect: 'aoe', target: 'aoe', maxTargets: 6, noSave: true, noSR: true, die: 6, dice: 2, dtype: 'bludgeoning', slvl: 2, sound: S.boneshatter, desc: 'A rain of dirt, gravel and small stones on up to 6 foes: 2d6 bludgeoning, NO save and no spell resistance (APG). The rubble that lingers as difficult terrain has no surface here.' },
  sirocco:           { key: 'sirocco',           name: 'Sirocco',             icon: '🌬️', effect: 'aoe', target: 'aoe', maxTargets: 6, save: 'fort', die: 6, dice: 4, dtype: 'fire', fatigueRider: true, groundRider: true, slvl: 6, sounds: FIREBALL_SFX, desc: 'A blast of furnace-hot desert wind over up to 6 foes: 4d6 fire and they are FATIGUED for the room (−1 to hit and damage); a flyer that fails is torn from the sky — knocked PRONE, and it takes wing again only once it has stood up. Fortitude halves the damage and negates the rest (APG). Adaptation: the wind covers the field, and the fatigue holds for the room instead of the spell\'s duration.' },
  stormbolts:        { key: 'stormbolts',        name: 'Stormbolts',          icon: '🌩️', effect: 'aoe', target: 'aoe', maxTargets: 6, save: 'fort', die: 8, dice: 'level', dcap: 20, dtype: 'electricity', stunRider: true, slvl: 8, sound: null, desc: 'Lightning spills from your body in every direction and strikes up to 6 foes, never your allies — 1d8 ELECTRICITY per caster level (max 20d8). Fortitude for half; a failed save also STUNS for a round (PF1, Advanced Player\'s Guide).' },   // v3.37.189 (APG): Josh's pick for Olbryn's 8th-level bloodline spell. No fixed sound → the SND.lightning playlist, like Chain Lightning.
  cleanse:           { key: 'cleanse',           name: 'Cleanse',             icon: '🫧', effect: 'heal', heal: 'single', healDice: 4, healCap: 25, cleanseRider: true, target: 'ally', slvl: 5, sound: '/audio/spell_channel_charge.mp3', desc: 'Wash one ally clean: heal 4d8 + caster level (max +25) and end every one of blindness, stun, sickness, nausea, paralysis and slow on them (APG). A curse is not a condition — Remove Curse for that. The ability-damage clause has no surface here.' },
  bladebarrier:   { key: 'bladebarrier',   name: 'Blade Barrier',     icon: '🌪️', effect: 'aoe', target: 'aoe', maxTargets: 4, save: 'reflex', die: 6, dice: 'level', dcap: 15, slvl: 6, sound: '/audio/spell_holysmite.mp3', desc: 'A whirling wall of blades slices through up to 4 foes — 1d6 per caster level (max 15d6), Reflex for half.' },
  firestorm:      { key: 'firestorm',      name: 'Fire Storm',        icon: '🌋', effect: 'aoe', target: 'aoe', maxTargets: 6, save: 'reflex', die: 6, dice: 'level', dcap: 20, dtype: 'fire', slvl: 8, sounds: FIREBALL_SFX, desc: 'Sheets of divine flame roar over up to 6 foes — 1d6 per caster level (max 20d6), Reflex for half.' },
  massheal:       { key: 'massheal',       name: 'Mass Heal',         icon: '💗', effect: 'heal', heal: 'party', massHeal: true, healDice: 15, healCap: 25, target: 'ally', slvl: 9, sound: '/audio/spell_channel_charge.mp3', desc: 'A tidal wave of positive energy — the WHOLE party heals 15d8 + caster level (max +25).' },
  implosion:      { key: 'implosion',      name: 'Implosion',         icon: '🕳️', effect: 'savedie', target: 'enemy', save: 'fort', slvl: 9, sound: S.umbral, desc: 'A creature\'s body collapses in on itself (no effect on undead/constructs) — Fortitude save or DIE; a made save still takes heavy damage.' },
  freezingsphere: { key: 'freezingsphere', name: 'Freezing Sphere',   icon: '🧊', effect: 'aoe', target: 'aoe', maxTargets: 6, save: 'reflex', die: 6, dice: 'level', dcap: 15, dtype: 'cold', slvl: 6, sound: '/audio/spell_coneofcold.mp3', desc: 'A globe of absolute cold detonates among up to 6 foes — 1d6 per caster level (max 15d6), Reflex for half.' },
  stormofvengeance: { key: 'stormofvengeance', name: 'Storm of Vengeance', icon: '🌩️', effect: 'aoe', target: 'aoe', maxTargets: 6, save: 'reflex', die: 6, dice: 'level', dcap: 20, dtype: 'electricity', slvl: 9, sound: '/audio/wizard_lightningbolt_hetfield_metallica_james.mp3', desc: 'A black tempest of hail and lightning batters up to 6 foes — 1d6 per caster level (max 20d6), Reflex for half.' },
  dominateperson:  { key: 'dominateperson',  name: 'Dominate Person',  icon: '💫', effect: 'dominate', target: 'enemy', save: 'will', slvl: 5, sound: '/audio/spell_fascinate.mp3', desc: 'Seize a foe\'s mind — Will save or it FIGHTS FOR YOU, savaging its own allies each turn (it re-saves each turn; breaks if you fall). No effect on the mindless.' },
  dominatemonster: { key: 'dominatemonster', name: 'Dominate Monster', icon: '🌀', effect: 'dominate', target: 'enemy', save: 'will', slvl: 9, sound: '/audio/spell_fascinate.mp3', desc: 'Seize ANY creature\'s mind — Will save or it FIGHTS FOR YOU, savaging its own allies each turn (re-saves each turn; breaks if you fall). No effect on the mindless.' },
  // ── Wave-2 expansion (Tobias approved 2026-07-03) ──
  heroismgreater:  { key: 'heroismgreater',  name: 'Greater Heroism',     icon: '🦸', effect: 'buff', target: 'ally', buff: { toHit: 4, save: 4 }, sticky: true, slvl: 5, sound: '/audio/spell_buff_invoke.mp3', desc: 'One ally becomes a LEGEND — +4 to hit and +4 to saves for the rest of the room.' },
  masssuggestion:  { key: 'masssuggestion',  name: 'Mass Suggestion',     icon: '🗣️', effect: 'masscharm', target: 'aoe', maxTargets: 3, save: 'will', slvl: 6, sound: '/audio/spell_fascinate.mp3', desc: 'Up to 3 foes, Will save or CHARMED — they stop attacking the party; a hit snaps each out. No effect on the mindless.' },
  banishment:      { key: 'banishment',      name: 'Banishment',          icon: '🚪', effect: 'savedie', target: 'enemy', save: 'will', onlyOutsiders: true, slvl: 5, sound: '/audio/spell_dimensional_anchor.mp3', desc: 'Hurl an OUTSIDER back to its home plane — Will save or GONE; a made save still wracks it. Only works on outsiders (demons, devils, fiends).' },
  waveexhaustion:  { key: 'waveexhaustion',  name: 'Waves of Exhaustion', icon: '🌊', effect: 'exhaust', target: 'aoe', maxTargets: 6, slvl: 7, sound: '/audio/spell_umbral_bolt.mp3', desc: 'A wave of crushing fatigue — up to 6 LIVING foes are EXHAUSTED, NO save (PF1: Str and Dex −6 → −3 to hit, damage, AC and Reflex; the half-speed rider is stood in for by one action a turn). Undead and constructs are untouched.' },
  wavesfatigue:    { key: 'wavesfatigue',    name: 'Waves of Fatigue',    icon: '🌊', effect: 'exhaust', fatigue: true, target: 'aoe', maxTargets: 6, slvl: 5, sound: '/audio/spell_umbral_bolt.mp3', desc: 'A wave of weariness — up to 6 LIVING foes are FATIGUED, NO save (PF1: Str and Dex −2 → −1 to hit, damage, AC and Reflex). The 5th-level little sister of Waves of Exhaustion. Undead and constructs are untouched.' },
  // ── HIGH-LEVEL EXPANSION (v3.37.124, Toby: 'we need more spells for spellcasters.
  //    use core rulebook and ultimate magic spells from pathfinder 1... adapt them to
  //    our dungeon but use pf1 rules & parameters wherever possible'). CRB unless
  //    tagged (UM). PF1 numbers kept: Power Word HP caps, Maze's no-save banishment,
  //    mass cure dice, Hold Monster's any-living reach. ──
  holdmonster:    { key: 'holdmonster',    name: 'Hold Monster',       icon: '✋', effect: 'save_debuff', target: 'enemy', save: 'will', debuff: 'paralyzed', slvl: 5, sound: S.anchor, desc: 'ANY living foe must save or be HELD helpless — Hold Person\'s big brother, no humanoid restriction. It re-saves each turn to break free (the attempt costs its turn). Mindless undead and constructs are immune.' },
  massholdperson: { key: 'massholdperson', name: 'Hold Person, Mass',  icon: '🖐️', effect: 'save_debuff', target: 'enemy', save: 'will', debuff: 'paralyzed', onlyHumanoids: true, maxTargets: 4, slvl: 7, sound: S.anchor, desc: 'Up to FOUR humanoid foes must each save or be HELD helpless (each re-saves on its turn to break free). Humanoids only (PF1).' },
  massholdmonster:{ key: 'massholdmonster',name: 'Hold Monster, Mass', icon: '✋', effect: 'save_debuff', target: 'enemy', save: 'will', debuff: 'paralyzed', maxTargets: 4, slvl: 9, sound: S.anchor, desc: 'Up to FOUR foes of any living kind must each save or be HELD helpless. The 9th-level lockdown.' },
  chainsoflight:  { key: 'chainsoflight',  name: 'Chains of Light',    icon: '⛓️', effect: 'save_debuff', target: 'enemy', save: 'reflex', debuff: 'paralyzed', physicalHold: true, slvl: 6, sound: S.anchor, desc: 'Blazing chains of pure force erupt and BIND one foe — Reflex save or held fast (it struggles free on a later turn\'s save; the struggle costs the turn). FORCE, not mind-magic: it binds undead, constructs, anything with a body. (UM)' },
  irresistibledance:{ key: 'irresistibledance', name: 'Irresistible Dance', icon: '💃', effect: 'save_debuff', target: 'enemy', debuff: 'dazed', noSave: true, mindAffect: true, danceRounds: true, slvl: 6, sound: S.invoke, desc: 'The foe MUST dance — NO SAVE (PF1): capering helplessly for 1d4+1 rounds, no actions. Mindless undead and constructs don\'t hear the tune.' },
  fleshtostone:   { key: 'fleshtostone',   name: 'Flesh to Stone',     icon: '🗿', effect: 'savedie', target: 'enemy', save: 'fort', killNote: 'greys, stiffens and TURNS TO LIFELESS STONE', slvl: 6, sound: S.anchor, desc: 'Fortitude save or the foe is a STATUE — out of the fight for good. A made save (or a boss too mighty to fell outright) still cracks and calcifies for heavy damage. Flesh only — no effect on undead, constructs, oozes or elementals.' },
  undeathtodeath: { key: 'undeathtodeath', name: 'Undeath to Death',   icon: '⚰️', effect: 'savedie', target: 'enemy', save: 'will', onlyUndead: true, killNote: 'collapses into inert GRAVE-DUST', slvl: 6, sound: S.umbral, desc: 'The animating necromancy is TORN OUT of one undead — Will save or it is DESTROYED; a made save (or a boss lich) still takes heavy damage. Undead only.' },
  destruction:    { key: 'destruction',    name: 'Destruction',        icon: '💥', effect: 'savedie', target: 'enemy', save: 'fort', killNote: 'is UNMADE in a flash of consuming holy fire', slvl: 7, sound: S.umbral, desc: 'A word of pure annihilation — Fortitude save or the foe is destroyed utterly; a made save (or a boss) still takes heavy damage. A death effect — no purchase on undead or constructs.' },
  pwblind:        { key: 'pwblind',        name: 'Power Word Blind',   icon: '🕶️', effect: 'powerword', target: 'enemy', pw: 'blind', pwCap: 200, slvl: 7, sound: S.umbral, desc: 'One word of raw authority — NO SAVE: a foe at 200 HP or less is struck BLIND (−4 to hit, denied its Dex). A mightier foe is beyond the word\'s reach — the cast refuses and keeps your slot (PF1 HP cap).' },
  pwstun:         { key: 'pwstun',         name: 'Power Word Stun',    icon: '💫', effect: 'powerword', target: 'enemy', pw: 'stun', pwCap: 150, slvl: 8, sound: S.umbral, desc: 'One word — NO SAVE: a foe at 150 HP or less is STUNNED for 1d4 turns. Over the cap, the word refuses and keeps your slot (PF1).' },
  pwkill:         { key: 'pwkill',         name: 'Power Word Kill',    icon: '⚫', effect: 'powerword', target: 'enemy', pw: 'kill', pwCap: 100, slvl: 9, sound: S.umbral, desc: 'The last word — NO SAVE, no roll: a foe at 100 HP or less simply DIES. Over the cap, the word refuses and keeps your slot (PF1).' },
  maze:           { key: 'maze',           name: 'Maze',               icon: '🌀', effect: 'maze', target: 'enemy', slvl: 8, sound: S.invoke, desc: 'Banish one foe — even a boss — into an extradimensional LABYRINTH. NO SAVE: it is simply GONE (untargetable, no turns) for 1d4+1 rounds while it hunts the exit. The ultimate stall.' },
  mindblank:      { key: 'mindblank',      name: 'Mind Blank',         icon: '🧠', effect: 'buff', target: 'ally', persist: true, sticky: true, mindBlank: true, buff: {}, slvl: 8, sound: S.invoke, desc: 'Seal an ally\'s mind — IMMUNE to holds, fear and every mind-affecting assault for the REST OF THE DUNGEON (a day-long ward).' },
  foresight:      { key: 'foresight',      name: 'Foresight',          icon: '🔮', effect: 'buff', target: 'ally', persist: true, sticky: true, foresight: true, buff: { ac: 2, save: 2 }, slvl: 9, sound: S.invoke, desc: 'A sixth sense whispers of each danger before it lands — +2 insight AC and saves, and NEVER caught flat-footed, for the REST OF THE DUNGEON (10 min/level).' },
  firebrand:      { key: 'firebrand',      name: 'Firebrand',          icon: '🔥', effect: 'buff', target: 'self', party: true, sticky: true, buff: { bonusDice: 1 }, slvl: 7, sound: S.scorch, desc: 'Every ally\'s weapon IGNITES — +1d6 fire on every hit for the rest of the room. (UM)' },
  // ── v3.37.125 (Toby's follow-up rulings): Time Stop, Wish/Miracle, the Summon
  //    Monster / Nature's Ally ladder ("simpler versions of existing monsters" —
  //    the bestiary's own beasts, unadvanced), and more druid forms. ──
  timestop:       { key: 'timestop',       name: 'Time Stop',          icon: '⏳', effect: 'timestop', target: 'self', freeAction: true, slvl: 9, sound: S.invoke, desc: 'Time freezes for everyone but YOU — 1d4+1 stolen moments (PF1 roll): casting it costs no action, and your next casts this turn are FREE actions too (buffs, healing, summons — anything not aimed at a foe; each still spends its own slot). Striking at a foe CRASHES time back into motion. Summons rise inside the stop but cannot strike until time resumes.' },
  wish:           { key: 'wish',           name: 'Wish',               icon: '🌠', effect: 'wish', target: 'enemy', slvl: 9, sound: S.invoke, desc: 'Bend reality itself. The magic reads your need: fallen allies are CALLED BACK to life; else a badly-hurt party is MADE WHOLE (15d8+25 to everyone); else it strikes at your chosen foe — Will save or be UNMADE (a boss or a made save still suffers grievously).' },
  miracle:        { key: 'miracle',        name: 'Miracle',            icon: '🙏', effect: 'wish', target: 'enemy', slvl: 9, sound: '/audio/spell_channel_charge.mp3', desc: 'Call directly upon your god. The divine will reads your need: the fallen are RAISED; else the party is MADE WHOLE (15d8+25 to everyone); else your god strikes your chosen foe — Will save or be UNMADE (a boss or a made save still suffers grievously).' },
  summonmonster4: { key: 'summonmonster4', name: 'Summon Monster IV',  icon: '🦍', effect: 'summon', target: 'self', slvl: 4, summon: { pool: ['dire_ape', 'dire_boar', 'hound_archon'], count: 1, flavor: 'celestial' }, sound: S.invoke, desc: 'Call a celestial ally — a dire ape, a dire boar or a hound archon — to fight for the party. It acts on your initiative and fades after ~1 round per level.' },
  summonmonster6: { key: 'summonmonster6', name: 'Summon Monster VI',  icon: '🦁', effect: 'summon', target: 'self', slvl: 6, summon: { pool: ['blood_caimon', 'silvermane', 'bralani_azata'], count: 1, flavor: 'celestial' }, sound: S.invoke, desc: 'Call a greater celestial ally — a blood caiman, a lioness or a bralani azata — to fight for the party (~1 round per level).' },
  summonmonster8: { key: 'summonmonster8', name: 'Summon Monster VIII',icon: '🐻', effect: 'summon', target: 'self', slvl: 8, summon: { pool: ['dire_bear', 'winter_wolf', 'angel_bro'], count: 1, flavor: 'celestial' }, sound: S.invoke, desc: 'Call a mighty celestial ally — a dire bear, a winter wolf or an erelim angel — to fight for the party (~1 round per level).' },
  summonnature4:  { key: 'summonnature4',  name: "Summon Nature's Ally IV",  icon: '🐗', effect: 'summon', target: 'self', slvl: 4, summon: { pool: ['dire_ape', 'dire_boar'], count: 1, flavor: 'nature' }, sound: S.invoke, desc: 'The wild answers — a dire ape or dire boar charges in to fight for the party (~1 round per level).' },
  summonnature6:  { key: 'summonnature6',  name: "Summon Nature's Ally VI",  icon: '🐊', effect: 'summon', target: 'self', slvl: 6, summon: { pool: ['blood_caimon', 'silvermane'], count: 1, flavor: 'nature' }, sound: S.invoke, desc: 'The wild answers — a blood caiman or a lioness joins the fight (~1 round per level).' },
  summonnature8:  { key: 'summonnature8',  name: "Summon Nature's Ally VIII", icon: '🐺', effect: 'summon', target: 'self', slvl: 8, summon: { pool: ['dire_bear', 'winter_wolf'], count: 1, flavor: 'nature' }, sound: S.invoke, desc: 'The wild answers with its greatest — a dire bear or a winter wolf (~1 round per level).' },
  masscurelight:  { key: 'masscurelight',  name: 'Mass Cure Light Wounds',    icon: '💞', effect: 'heal', heal: 'party', massHeal: true, healDice: 1, healCap: 25, target: 'ally', slvl: 5, sound: '/audio/spell_channel_charge.mp3', desc: 'A wave of healing washes the WHOLE party — 1d8 + caster level (max +25) to every ally.' },
  masscuremoderate:{ key: 'masscuremoderate', name: 'Mass Cure Moderate Wounds', icon: '💞', effect: 'heal', heal: 'party', massHeal: true, healDice: 2, healCap: 30, target: 'ally', slvl: 6, sound: '/audio/spell_channel_charge.mp3', desc: 'A stronger wave — the WHOLE party heals 2d8 + caster level (max +30).' },
  masscureserious:{ key: 'masscureserious', name: 'Mass Cure Serious Wounds',  icon: '💞', effect: 'heal', heal: 'party', massHeal: true, healDice: 3, healCap: 35, target: 'ally', slvl: 7, sound: '/audio/spell_channel_charge.mp3', desc: 'A surging tide — the WHOLE party heals 3d8 + caster level (max +35).' },
  masscurecritical:{ key: 'masscurecritical', name: 'Mass Cure Critical Wounds', icon: '💞', effect: 'heal', heal: 'party', massHeal: true, healDice: 4, healCap: 40, target: 'ally', slvl: 8, sound: '/audio/spell_channel_charge.mp3', desc: 'A flood of positive energy — the WHOLE party heals 4d8 + caster level (max +40).' },
  plaguestorm:    { key: 'plaguestorm',    name: 'Plague Storm',       icon: '🦠', effect: 'aoe', target: 'aoe', randN: 2, randDie: 4, maxTargets: 8, save: 'fort', die: 6, dice: 'halflevel', dcap: 10, dtype: 'poison', slvl: 6, sound: S.acid, desc: 'A rolling bank of windborne disease engulfs a RANDOM 2d4 foes — Fortitude for half (½-level d6, max 10d6). Cloudkill\'s festering cousin. (UM)' },
  sunbeam:        { key: 'sunbeam',        name: 'Sunbeam',            icon: '🌅', effect: 'aoe', target: 'aoe', maxTargets: 4, aimAoe: true, sunlight: true, save: 'reflex', die: 8, dice: 'halflevel', dcap: 10, dtype: 'fire', slvl: 7, sound: S.scorch, desc: 'AIM a shaft of concentrated daylight — it sweeps your chosen foe and up to 3 more, Reflex for half (½-level d8, max 10d8). UNDEAD take 1d6 per level (max 15d6) and light-vulnerable undead (vampires) 1d8 per level — true DAYLIGHT (PF1). (v3.37.143: aimable + the undead table, per the Josh druid questions)' },
  // ── CRB PARITY BATCH 1 (v3.37.129, Toby: 'do 5 spells at a time until we have
  //    full corerulebook parity' — the ledger is docs/CRB-SPELL-PARITY.md).
  //    Control & anti-caster. ──
  silence:       { key: 'silence',       name: 'Silence',            icon: '🤫', effect: 'save_debuff', target: 'enemy', save: 'will', debuff: 'silenced', slvl: 2, sound: S.anchor, desc: 'Will save or the foe is wrapped in perfect SILENCE for caster-level rounds — no spells, no holds, no healing words: an enemy caster falls back on its weapons. THE anti-caster tool. (Adapted: single target, not an area — no grid.)' },
  bestowcurse:   { key: 'bestowcurse',   name: 'Bestow Curse',       icon: '🕯️', effect: 'save_debuff', target: 'enemy', save: 'will', debuff: 'cursed', slvl: 3, sound: S.umbral, desc: 'Will save or CURSED — −4 on all its attacks for the rest of the room. (PF1 offers three curse shapes; the attack-rot is the one that matters in here.)' },
  command:       { key: 'command',       name: 'Command',            icon: '🗣️', effect: 'save_debuff', target: 'enemy', save: 'will', debuff: 'commanded', mindAffect: true, slvl: 1, sound: S.anchor, desc: '"FALL!" — Will save or the foe drops PRONE and loses its next turn. Mind-affecting and language-driven: the mindless dead and constructs don\'t listen.' },
  rayofexhaustion: { key: 'rayofexhaustion', name: 'Ray of Exhaustion', icon: '🩶', effect: 'exhaust', fortPartial: true, target: 'aoe', maxTargets: 1, slvl: 3, sound: '/audio/spell_umbral_bolt.mp3', desc: 'A grey beam drains one LIVING foe — EXHAUSTED (PF1: Str and Dex −6 → −3 to hit, damage, AC and Reflex, plus one action a turn); a Fortitude save leaves it merely FATIGUED (−1 each). The single-target little brother of Waves of Exhaustion. Undead and constructs are untouched.' },
  prismaticspray:  { key: 'prismaticspray',  name: 'Prismatic Spray',     icon: '🌈', effect: 'prismatic', target: 'aoe', maxTargets: 6, die: 6, dice: 'level', dcap: 12, slvl: 7, sound: '/audio/spell_holysmite.mp3', desc: 'A fan of clashing rays — every foe struck takes a RANDOM element for level d6 (Reflex half, max 12d6), and a violet ray (1-in-8) UNMAKES the living outright on a failed Fortitude save.' },
  sunburst:        { key: 'sunburst',        name: 'Sunburst',            icon: '☀️', effect: 'aoe', target: 'aoe', maxTargets: 6, sunlight: true, save: 'reflex', die: 6, dice: 'level', dcap: 12, blindRider: true, slvl: 8, sound: '/audio/spell_searinglight.mp3', desc: 'A globe of blazing daylight — up to 6 foes take level d6 (max 12d6, Reflex half); a failed save also BLINDS for 3 rounds. UNDEAD take 1d6 per level (max 15d6), vampires 1d8 per level — the sun itself (PF1).' },
  // ── NECROMANCY (Draymus's specialty; char-gated to him in the wizard kit) ──
  chilltouch:      { key: 'chilltouch',      name: 'Chill Touch',         icon: '🖐️', effect: 'touch', target: 'enemy', die: 6, dice: 'halflevel', dcap: 5, dtype: 'negative', slvl: 1, sound: S.umbral, desc: 'A ghostly touch of the grave — ranged touch for ½level d6 negative energy (max 5d6); the chill of undeath. No effect on undead.' },
  enervation:      { key: 'enervation',      name: 'Enervation',          icon: '🩸', effect: 'touch', target: 'enemy', die: 4, dice: 'halflevel', dcap: 8, dtype: 'negative', slvl: 4, sound: S.umbral, desc: 'A black ray of soul-draining negative energy — ranged touch, ½level d4 (max 8d4); the grave saps the living. No effect on undead.' },
  // ── SUMMON UNDEAD I–IX (Draymus) — the necromancer's Summon Monster line, but he
  //    raises UNDEAD. Each summons a CR-appropriate undead that fights FOR the party
  //    for ~rounds/level, does NOT block room-clear, and isn't targetable by the party.
  //    (Phase 1: foes don't yet turn on the summons — no soak.) `summon` = {key,count}.
  //   PF1 Summon Monster counts (the "most bodies" default — no player choice step):
  //   1 at 1st, 1d3 at 2nd, then 1d4+1 of an escalating undead tier. `pool` = the
  //   critters at that CR; ONE kind is picked at random per cast, then `count` rolled.
  summonundead1: { key: 'summonundead1', name: 'Summon Undead I',    icon: '☠️', effect: 'summon', target: 'self', slvl: 1, summon: { pool: ['skeleton', 'ghoul'], count: 1 },        sound: S.umbral, desc: 'Tear ONE lesser undead (CR ⅓–1) from the grave to fight for the party for a few rounds. (Doesn\'t block clearing the room; foes CAN turn on it — it soaks.)' },
  summonundead2: { key: 'summonundead2', name: 'Summon Undead II',   icon: '☠️', effect: 'summon', target: 'self', slvl: 2, summon: { pool: ['skeleton', 'ghoul'], count: '1d3' },     sound: S.umbral, desc: 'Raise 1d3 lesser undead (CR ⅓–1) to fight for the party for a few rounds.' },
  summonundead3: { key: 'summonundead3', name: 'Summon Undead III',  icon: '☠️', effect: 'summon', target: 'self', slvl: 3, summon: { pool: ['skeleton', 'ghoul'], count: '1d4+1' },   sound: S.umbral, desc: 'Raise 1d4+1 lesser undead (CR ⅓–1) — a shambling horde — to fight for the party for a few rounds.' },
  summonundead4: { key: 'summonundead4', name: 'Summon Undead IV',   icon: '☠️', effect: 'summon', target: 'self', slvl: 4, summon: { pool: ['skeletal_champion'], count: '1d4+1' },   sound: S.umbral, desc: 'Raise 1d4+1 SKELETAL CHAMPIONS (CR 2) to fight for the party for a few rounds.' },
  summonundead5: { key: 'summonundead5', name: 'Summon Undead V',    icon: '☠️', effect: 'summon', target: 'self', slvl: 5, summon: { pool: ['wight', 'shadow', 'fire_skeleton'], count: '1d4+1' }, sound: S.umbral, desc: 'Raise 1d4+1 CR-3 undead (wight / shadow / fire skeleton) to fight for the party for a few rounds.' },
  summonundead6: { key: 'summonundead6', name: 'Summon Undead VI',   icon: '☠️', effect: 'summon', target: 'self', slvl: 6, summon: { pool: ['vampire_spawn', 'fungal_pirate'], count: '1d4+1' }, sound: S.umbral, desc: 'Raise 1d4+1 CR-4/5 undead (vampire spawn / fungal dead) to fight for the party for a few rounds.' },
  summonundead7: { key: 'summonundead7', name: 'Summon Undead VII',  icon: '☠️', effect: 'summon', target: 'self', slvl: 7, summon: { pool: ['fungal_pirate', 'skeletal_ogre'], count: '1d4+1' }, sound: S.umbral, desc: 'Raise 1d4+1 CR-5/6 undead (fungal dead / skeletal ogre) to fight for the party for a few rounds.' },
  summonundead8: { key: 'summonundead8', name: 'Summon Undead VIII', icon: '☠️', effect: 'summon', target: 'self', slvl: 8, summon: { pool: ['fungal_oracle'], count: '1d4+1' },        sound: S.umbral, desc: 'Raise 1d4+1 FUNGAL ORACLES (CR 7) to fight for the party for a few rounds.' },
  summonundead9: { key: 'summonundead9', name: 'Summon Undead IX',   icon: '☠️', effect: 'summon', target: 'self', slvl: 9, summon: { pool: ['vampire', 'ghoul_crusader'], count: '1d4+1' }, sound: S.umbral, desc: 'Raise 1d4+1 CR-8/9 undead (vampires / ghoul crusaders) — an army of the dead — to fight for the party for a few rounds.' },
  // SUMMON DEVIL I–VII — Jason's Asmodean pact (flavor:'devil' → called up from Hell, LE).
  // Built on the same summon engine as Summon Undead; the devils bring their own SR / DR /
  // flight / resistances (from _makeEnemy) — tough allies that SOAK and fight for the party.
  summondevil1: { key: 'summondevil1', name: 'Summon Devil I',    icon: '😈', effect: 'summon', target: 'self', slvl: 3, summon: { flavor: 'devil', pool: ['imp'],                          count: '1d3' },   sound: S.invoke, desc: 'Seal an infernal pact — 1d3 IMPS (CR 2) march up from Hell to fight for the party for a few rounds. (They soak hits; foes CAN turn on them.)' },
  summondevil2: { key: 'summondevil2', name: 'Summon Devil II',   icon: '😈', effect: 'summon', target: 'self', slvl: 4, summon: { flavor: 'devil', pool: ['imp', 'accuser_devil'],         count: '1d4+1' }, sound: S.invoke, desc: 'Call up 1d4+1 lesser devils (imps / accusers, CR 2–3) to fight for the party for a few rounds.' },
  summondevil3: { key: 'summondevil3', name: 'Summon Devil III',  icon: '😈', effect: 'summon', target: 'self', slvl: 5, summon: { flavor: 'devil', pool: ['accuser_devil'],                count: '1d4+1' }, sound: S.invoke, desc: 'Call up 1d4+1 ACCUSER DEVILS (CR 3) — spying, hexing fiends — to fight for the party for a few rounds.' },
  summondevil4: { key: 'summondevil4', name: 'Summon Devil IV',   icon: '😈', effect: 'summon', target: 'self', slvl: 6, summon: { flavor: 'devil', pool: ['erinyes'],                      count: 1 },       sound: S.invoke, desc: 'Call up an ERINYES (CR 8) — a fallen-angel archer — to fight for the party for a few rounds.' },
  summondevil5: { key: 'summondevil5', name: 'Summon Devil V',    icon: '😈', effect: 'summon', target: 'self', slvl: 7, summon: { flavor: 'devil', pool: ['bone_devil'],                    count: 1 },       sound: S.invoke, desc: 'Call up a BONE DEVIL (CR 9) — a skeletal osyluth — to fight for the party for a few rounds.' },
  summondevil6: { key: 'summondevil6', name: 'Summon Devil VI',   icon: '😈', effect: 'summon', target: 'self', slvl: 8, summon: { flavor: 'devil', pool: ['barbed_devil', 'bomb_devil'],    count: '1d3' },   sound: S.invoke, desc: 'Call up 1d3 greater devils (barbed / bomb devils, CR 11) to fight for the party for a few rounds.' },
  summondevil7: { key: 'summondevil7', name: 'Summon Devil VII',  icon: '😈', effect: 'summon', target: 'self', slvl: 9, summon: { flavor: 'devil', pool: ['horned_devil'],                  count: 1 },       sound: S.invoke, desc: 'Seal the ultimate pact — a HORNED DEVIL (CR 16), a cornugon champion of Hell, marches up to fight for the party for a few rounds.' },
};
// Mage Armor — a free-action, run-long +4 armor AC (cast once per dungeon). Shared
// by wizard + sorcerer. Its own 'magearmor' effect (see Dungeon._abMageArmor).
const MAGE_ARMOR = { key: 'magearmor', name: 'Mage Armor', img: '/dungeon/buffs/magearmor.webp', icon: '🛡️', cost: 'run', uses: 1, freeAction: true, slvl: 1, effect: 'magearmor', target: 'self', sound: S.invoke, desc: '+4 armor AC for the ENTIRE dungeon — a FREE action (no turn cost), cast once.' };
const ATTACK = (icon) => ({ key: 'attack', name: 'Attack', icon: icon || '⚔️', effect: 'attack', target: 'enemy' });
// A WIZARD's prepared spell: one casting per room (own 'room' use of 1).
const preparedSpell   = (spell, minLevel) => ({ ...spell, cost: 'room', uses: 1, minLevel });
// A SORCERER's known spell: spontaneous — drawn from the shared per-room cast
// pool ('pool'), so any of his few known spells can be cast until slots run out.
const spontaneousSpell = (spell, minLevel) => ({ ...spell, cost: 'slot', minLevel });
// Wizard/Sorcerer at-will is NOT a weapon swing — it's an Elemental Ray: an
// unlimited ranged touch attack for 1d6+4 (cold). Used in the dungeon AND for
// poker-table harassment. (Ice-punch sound.)
// At-will CANTRIPS — a caster's unlimited ranged-touch attack. The caster CHOOSES
// among them (cold / acid / electricity); each uses the improved model: casting
// stat to-hit AND to-damage (1d6 + casting mod), with BAB-based iterative attacks
// (see Dungeon._abCantrip). cantrip:true flags the improved path.
const RAY_OF_FROST = { key: 'rayoffrost', name: 'Ray of Frost', icon: '❄️', effect: 'bolt', target: 'enemy', die: 6, dice: 1, dtype: 'cold', sound: S.frost, cantrip: true, desc: 'At-will ranged touch — 1d6 + casting mod COLD (iterates with BAB).' };
const ACID_SPLASH  = { key: 'acidsplash', name: 'Acid Splash', icon: '🟢', effect: 'bolt', target: 'enemy', die: 6, dice: 1, dtype: 'acid', sound: '/audio/spell_acidsplash.mp3', cantrip: true, desc: 'At-will ranged touch — 1d6 + casting mod ACID (iterates with BAB).' };
const JOLT         = { key: 'jolt', name: 'Jolt', icon: '⚡', effect: 'bolt', target: 'enemy', die: 6, dice: 1, dtype: 'electricity', sound: '/audio/spell_jolt.mp3', cantrip: true, desc: 'At-will ranged touch — 1d6 + casting mod ELECTRICITY (iterates with BAB).' };
// Flame-oracle at-will — the fiery counterpart (Produce Flame); a 4th cantrip kept
// for flame casters (Elfrip) on top of the universal three.
const PRODUCE_FLAME = { key: 'produceflame', name: 'Produce Flame', icon: '🔥', effect: 'bolt', target: 'enemy', die: 6, dice: 1, dtype: 'fire', sound: S.fire, cantrip: true, desc: 'At-will ranged touch — 1d6 + casting mod FIRE (iterates with BAB).' };
// The universal cantrip choices every caster picks among (cold / acid / electricity).
const CANTRIPS = [RAY_OF_FROST, ACID_SPLASH, JOLT];
const CANTRIP_BY_KEY = { rayoffrost: RAY_OF_FROST, acidsplash: ACID_SPLASH, jolt: JOLT, produceflame: PRODUCE_FLAME };

let KITS = {   // 'let' so the DB-generated kits can override it below (Phase 3); hand-coded block is the FALLBACK
  // ── Martials (conditional maneuvers) ──
  // FIGHTER — earns PF1 bonus feats as it levels (Weapon Focus/Specialization,
  // Dodge, Toughness, the save feats, Improved Initiative, Improved Cleave) folded
  // into its combat numbers automatically. Power Attack is a toggle it can throw on.
  fighter: { atwill: ATTACK('⚔️'), abilities: [
    { key: 'powerattack', name: 'Power Attack', icon: '💥', cost: 'free', freeAction: true, effect: 'buff', target: 'self', powerattack: true, sticky: true, sound: S.rage, desc: 'Throw your weight into every blow — trade accuracy for power (−1 to hit per +4 BAB, +2 damage each, ×1.5 with a two-handed weapon). A FREE toggle: flip it on or off without spending your turn.' },
    { key: 'trip',   name: 'Trip',   icon: '🦵', cost: 'free', effect: 'trip',   target: 'enemy', desc: 'Attack to trip (no damage). On a hit the foe is knocked prone, loses its turn, and you get a free attack. Prone = +4 for everyone to hit it.' },
    { key: 'cleave', name: 'Cleave', icon: '🪓', cost: 'free', effect: 'cleave', target: 'enemy', desc: 'Swing through — hit your target, then a second foe (−2). Great Cleave: every foe you DROP grants another swing, chaining until you stop felling them.' },
  ] },
  // SWASHBUCKLER — a finesse duelist. Passively (with a finessable blade): Weapon
  // Focus/Specialization, Precise Strike (+level damage after L3), and Improved
  // Critical at L5. It auto-PARRIES the first attack on it each round (success →
  // no damage + a free riposte). Disarm is its active deed.
  swashbuckler: { atwill: ATTACK('🤺'), abilities: [
    { key: 'disarm', name: 'Disarm', icon: '🌀', cost: 'free', effect: 'disarm', target: 'enemy', desc: 'A flick of the blade — an opposed roll to DISARM a foe. On a success it scrambles for its weapon (loses its next turn) and you land a free strike. (You also auto-parry the first attack on you each round → riposte, and Precise Strike adds your level to damage with a finesse blade.)' },
  ] },
  barbarian: { atwill: ATTACK('⚔️'), abilities: [
    { key: 'cleave', name: 'Cleave', icon: '🪓', cost: 'free', effect: 'cleave', target: 'enemy', acPen: 2, desc: 'Hit your target and a second foe (−2) — every foe you DROP grants another swing, chaining until you stop felling them — but you drop your guard (−2 AC) this turn.' },
    { key: 'rage',   name: 'Rage',   icon: '😤', cost: 'free', freeAction: true, effect: 'buff', target: 'self', buff: { toHit: 2, dmg: 2, acPen: 2, save: 1 }, sticky: true, sound: S.rage, desc: 'Fly into a rage for the rest of the room (FREE action — still attack this turn): +2 to hit & damage and +1 Will, but −2 AC.' },
    { key: 'taunt',  name: 'Taunt',  icon: '📢', cost: 'room', uses: 1, effect: 'taunt', target: 'aoe', save: 'will', sound: '/audio/taunt_predator.mp3', desc: 'A furious challenge — EVERY enemy must make a Will save or be forced to attack YOU on its next turn (drawing fire off your allies). Once per room.' },
  ] },
  // BLOODRAGER (ACG) — a raging arcane warrior: Rage + Cleave like a barbarian, and
  // SLOW spontaneous self-buff spells (a bloodline surge). Full BAB, d10; his spells
  // come late & few (PF1 bloodrager: 1st spell at L4), modeled here as a room-cost
  // personal Bloodline Surge that unlocks at L4.
  bloodrager: { atwill: ATTACK('⚔️'), abilities: [
    { key: 'cleave', name: 'Cleave', icon: '🪓', cost: 'free', effect: 'cleave', target: 'enemy', acPen: 2, desc: 'Hit your target and a second foe (−2) — every foe you DROP grants another swing, chaining until you stop felling them — but you drop your guard (−2 AC) this turn.' },
    { key: 'rage',   name: 'Bloodrage', icon: '🩸', cost: 'free', freeAction: true, effect: 'buff', target: 'self', buff: { toHit: 2, dmg: 2, acPen: 2, save: 1 }, sticky: true, sound: S.rage, desc: 'Fly into a BLOODRAGE for the rest of the room (FREE action — still attack this turn): +2 to hit & damage and +1 Will, but −2 AC.' },
    { key: 'bloodlinesurge', name: 'Bloodline Surge', icon: '💥', cost: 'room', uses: 1, minLevel: 4, swift: true, effect: 'buff', target: 'self', buff: { toHit: 1, dmg: 3, ac: 2 }, sticky: true, sound: S.invoke, desc: 'HOME ADAPTATION — not a book power. It stands in for your BLOODLINE POWERS (PF1 bloodragers pick a bloodline — aberrant, abyssal, arcane, celestial, draconic… — and each grants its own powers at 1st, 4th, 8th, 12th, 16th and 20th level). The dungeon has no bloodline choice yet, so one generic surge covers them: +1 to hit, +3 damage, +2 AC for the rest of the room, self only, once per room, from level 4. SWIFT ACTION (v3.37.167): press it and you still strike or cast this turn — one swift action a turn, shared with Quicken.' },
    { key: 'taunt',  name: 'Taunt',  icon: '📢', cost: 'room', uses: 1, effect: 'taunt', target: 'aoe', save: 'will', sound: '/audio/taunt_predator.mp3', desc: 'A furious challenge — EVERY enemy must make a Will save or be forced to attack YOU on its next turn. Once per room.' },
  ] },
  ranger: { atwill: ATTACK('🏹'), abilities: [
    { key: 'rapidshot', name: 'Rapid Shot',    icon: '🏹', cost: 'free', effect: 'rapidshot', target: 'enemy', needsRepeating: true, sound: S.bowmulti, desc: 'Loose 2 shots this turn — each at −2 to hit. (Needs a weapon that can fire repeatedly — NOT a bolt-action sniper rifle.)' },
    { key: 'bullseye',  name: 'Bullseye Shot',  icon: '🎯', cost: 'free', effect: 'bullseye',  target: 'enemy', sound: S.bow,      desc: 'A carefully aimed shot at +4 to hit.' },
    { key: 'deadlyaim', name: 'Deadly Aim',     icon: '🎯', cost: 'free', freeAction: true, effect: 'buff', target: 'self', deadlyaim: true, sticky: true, sound: S.bow, desc: 'A feat (toggle): trade −2 to hit for heavy bonus damage on every shot this room (scales with level).' },
  ] },
  rogue: { atwill: ATTACK('🗡️'), abilities: [
    { key: 'feint', name: 'Feint', icon: '🎭', cost: 'free', effect: 'feint', target: 'enemy', desc: 'Bluff a foe flat-footed; on success, a free Sneak-Attack strike. (You also Sneak Attack any prone/sickened/paralyzed/flat-footed foe, and strike twice with daggers.)' },
  ] },
  // ── Divine (channels) ──
  paladin: { atwill: ATTACK('⚔️'), abilities: [
    { key: 'powerattack', name: 'Power Attack', icon: '💥', cost: 'free', freeAction: true, effect: 'buff', target: 'self', powerattack: true, sticky: true, minLevel: 3, sound: S.rage, desc: 'Throw your weight into every blow — trade accuracy for power (−1 to hit per +4 BAB, +2 damage each, ×1.5 two-handed). A FREE toggle, flip it on or off without spending your turn. (Paladin bonus feat, gained at level 3.)' },
    { key: 'smite',   name: 'Smite Evil',     icon: '⚜️', cost: 'room', uses: smiteUses, freeAction: true, effect: 'smite', target: 'self', sound: S.holy, desc: 'A FREE action (no action cost): your strikes smite EVIL foes this room — +to-hit and +double your level to damage, but ONLY vs creatures of evil alignment. Use Detect Evil first to mark neutral foes (animals, constructs). Once per 5 levels per room.' },
    { key: 'detectevil', name: 'Detect Evil', img: '/dungeon/conditions/markedevil.webp', icon: '🎯', cost: 'free', freeAction: true, effect: 'detectevil', target: 'aoe', sound: '/audio/into_the_light.mp3', desc: 'Bathe the room in revealing light (a FREE action — no action cost) — MARK every enemy as evil, so your Smite strikes ALL of them, even animals and constructs. Lasts the room.' },
    { key: 'channel', name: 'Channel Positive', icon: '💖', cost: 'room', uses: channelUses, effect: 'heal', heal: 'party', target: 'ally', sound: S.charge, desc: 'Channel positive energy — heal the whole party (scales with level). Selective Channeling (feat, taken early): the burst touches only whom you intend.' },
    // ── Paladin spells (home-rule: spellcasting from level 1, the slowest pace —
    //    a new spell level every 3 character levels). One casting each per room. ──
    { key: 'shieldoffaith',    name: 'Shield of Faith',     icon: '🛡️', cost: 'room', uses: 1, minLevel: 1,  slvl: 1, effect: 'buff', target: 'ally', buff: { deflect: 2 }, sticky: true, sound: S.invoke, desc: '+2 DEFLECTION AC to the lowest-AC ally who\'d actually gain (deflection does NOT stack with a Ring of Protection) for the rest of the room. (1st-level paladin spell.)' },
    { key: 'bullsstrength',    name: "Bull's Strength",     icon: '💪', cost: 'room', uses: 1, minLevel: 4,  slvl: 2, effect: 'buff', target: 'ally', buff: { toHit: 2, dmg: 2 }, sticky: true, sound: S.invoke, desc: 'One martial ally gets +2 to hit and +2 melee damage for the rest of the room. (2nd-level paladin spell, level 4.)' },
    { key: 'prayer',           name: 'Prayer',              icon: '📿', cost: 'room', uses: 1, minLevel: 7,  slvl: 3, effect: 'buff', target: 'self', party: true, buff: { toHit: 1, dmg: 1, save: 1 }, enemyPenalty: 1, sticky: true, sound: S.prayer, desc: 'ALL allies +1 to hit, damage & saves; ALL enemies −1, for the rest of the room. (3rd-level paladin spell, level 7.)' },
    { key: 'blessingoffervor', name: 'Blessing of Fervor',  icon: '💨', cost: 'room', uses: 1, minLevel: 10, slvl: 4, effect: 'haste', target: 'self', party: true, sounds: FERVOR_SFX, desc: 'The party surges with fervor — an EXTRA attack each turn for 1 turn per 5 levels (the haste choice). (4th-level paladin spell, level 10.)' },
  ] },
  // CLERIC — PREPARED divine caster (Tobias): a WIDE prayer list, each spell
  // castable ONCE PER ROOM (cost:'room', uses:1) — like the wizard's spellbook,
  // NOT a shared spontaneous slot pool. CHANNEL is a class feature (3 + WIS uses);
  // BLESS is run-long (cast once). slvl drives the save DC + the buff-priority
  // ranking; minLevel gates when each prayer becomes available.
  cleric: { atwill: ATTACK('🔨'), abilities: [
    { key: 'channel',      name: 'Channel Positive',     icon: '💖', cost: 'room', uses: (level, m) => 3 + Math.max(0, (m && m.mods && m.mods.wis) || 0), effect: 'heal', heal: 'party', target: 'ally', sound: S.charge, desc: 'Channel positive energy — heal the whole party for ½level d6 (PF1e). 3 + WIS mod uses per room (PF1\'s 3 + CHA, keyed to Wisdom so clerics stay SAD). Selective Channeling (feat, taken early): the burst touches only whom you intend.' },
    // ── 1st-level prayers ──
    { key: 'curelight',    name: 'Cure Light Wounds',    icon: '💚', cost: 'room', uses: 1, slvl: 1, effect: 'heal', heal: 'single', healDice: 1, healCap: 5,  target: 'ally', sound: S.cure,    desc: 'Heal the most-hurt ally — 1d8 + caster level (max +5). Once per room.' },
    { key: 'shieldoffaith',name: 'Shield of Faith',      icon: '🛡️', cost: 'room', uses: 1, slvl: 1, effect: 'buff', target: 'ally', buff: { deflect: 2 }, sticky: true, sound: S.invoke, desc: '+2 DEFLECTION AC to the lowest-AC ally who\'d gain (no stack with a Ring of Protection) for the rest of the room.' },
    { key: 'divinefavor',  name: 'Divine Favor',         icon: '🙏', cost: 'room', uses: 1, slvl: 1, effect: 'buff', target: 'self', buff: { toHit: 3, dmg: 3 }, sticky: true, sound: S.invoke,   desc: '+3 to hit and +3 damage to yourself for the rest of the room.' },
    { key: 'bless',        name: 'Bless',                icon: '✨', cost: 'run',  uses: 1, slvl: 1, effect: 'buff', target: 'self', party: true, persist: true, buff: { toHit: 1 }, sticky: true, sound: S.cure, desc: 'All allies gain +1 to hit for the ENTIRE dungeon — cast once; it never fades between rooms.' },
    // ── 2nd-level prayers ──
    { ...SPELL.protevil, cost: 'room', uses: 1, minLevel: 3 },
    { key: 'curemoderate', name: 'Cure Moderate Wounds', icon: '💚', cost: 'room', uses: 1, slvl: 2, minLevel: 3, effect: 'heal', heal: 'single', healDice: 2, healCap: 10, target: 'ally', sound: S.cure, desc: 'Heal the most-hurt ally — 2d8 + caster level (max +10). Once per room.' },
    { key: 'holdperson',   name: 'Hold Person',          icon: '🖐️', cost: 'room', uses: 1, slvl: 2, minLevel: 3, effect: 'save_debuff', target: 'enemy', save: 'will', debuff: 'paralyzed', sound: S.anchor, desc: 'A foe must save or be HELD (helpless). Each turn it may re-save to break free — the attempt costs its turn.' },
    { key: 'bullsstrength', name: "Bull's Strength",     icon: '💪', cost: 'room', uses: 1, slvl: 2, minLevel: 3, effect: 'buff', target: 'ally', buff: { toHit: 2, dmg: 2 }, sticky: true, sound: S.invoke, desc: 'Bull-strong — one ally gets +2 to hit and +2 melee damage for the rest of the room.' },
    { key: 'bearsendurance', name: "Bear's Endurance",   icon: '🐻', cost: 'room', uses: 1, slvl: 2, minLevel: 3, effect: 'buff', target: 'ally', buff: { conHp: 2 }, sticky: true, sound: S.invoke, desc: 'Bear-hardy — one ally gains temporary HP (+2 per level) for the rest of the room.' },
    { key: 'spiritweapon', name: 'Spiritual Weapon',     icon: '🗡️', cost: 'room', uses: 1, slvl: 2, minLevel: 3, effect: 'spiritweapon', target: 'enemy', sound: S.holy, desc: 'Conjure a force-weapon shaped like your own over a foe — it strikes that foe on EACH of your turns (with your buffs, feats & Haste) for 1 round per 2 caster levels, while you do other things.' },
    // ── 3rd-level prayers ──
    { key: 'prayer',       name: 'Prayer',               icon: '📿', cost: 'room', uses: 1, slvl: 3, minLevel: 5, effect: 'buff', target: 'self', party: true, buff: { toHit: 1, dmg: 1, save: 1 }, enemyPenalty: 1, sticky: true, sound: S.prayer, desc: 'Fills the whole battlefield: ALL allies +1 to hit, damage & saves; ALL enemies −1, for the rest of the room. (Only one is ever needed.)' },
    { key: 'searinglight', name: 'Searing Light',        icon: '🔆', cost: 'room', uses: 1, slvl: 3, minLevel: 5, effect: 'touch', target: 'enemy', die: 8, dice: 'halflevel', dcap: 5, searing: true, dtype: 'holy', sound: S.searing, desc: 'A ray of divine light — ranged touch. 1d8 per 2 levels (max 5d8); UNDEAD take 1d6 per level (max 10d6), and light-vulnerable undead (vampires) 1d8 per level (max 10d8); a construct/object takes only 1d6 per 2 levels (max 5d6). (PF1)' },
    { key: 'cureserious',  name: 'Cure Serious Wounds',  icon: '💚', cost: 'room', uses: 1, slvl: 3, minLevel: 5, effect: 'heal', heal: 'single', healDice: 3, healCap: 15, target: 'ally', sound: S.cure, desc: 'Heal the most-hurt ally — 3d8 + caster level (max +15). Once per room.' },
    { key: 'dispelmagic',  name: 'Dispel Magic',         icon: '🌀', cost: 'room', uses: 1, slvl: 3, minLevel: 5, effect: 'cleanse', target: 'ally', sound: S.dispel, desc: 'End hostile SPELL effects on an ally (hold, slow, magical blindness) — or strip a buff off a foe. Physical grapple/stun/sickness are beyond it (PF1).' },
    preparedSpell(SPELL.invisibilitypurge, 5),   // 3rd-level prayer — reveal every invisible foe for the party + lock out re-vanishing
    { ...SPELL.greatermagicweapon, slvl: 4, cost: 'room', uses: 1, minLevel: 7 },   // craft priests' team buff: party weapons +1/4 levels (max +5). PF1: cleric FOURTH (the base slvl 3 is the Sor/Wiz line) — v3.37.134, Josh's table audit
    // ── 4th-level prayers ──
    { key: 'curecritical', name: 'Cure Critical Wounds', icon: '💚', cost: 'room', uses: 1, slvl: 4, minLevel: 7, effect: 'heal', heal: 'single', healDice: 4, healCap: 20, target: 'ally', sound: S.cure, desc: 'Heal the most-hurt ally — 4d8 + caster level (max +20). Once per room.' },
    { key: 'protectfire',  name: 'Protection from Fire',  icon: '🔥', cost: 'room', uses: 1, slvl: 4, minLevel: 7, effect: 'buff', target: 'self', party: true, protectFire: true, sticky: true, sound: S.invoke, desc: 'Ward the whole party against FIRE — each ally gains a ward that ABSORBS the next 12 fire damage per caster level (max 120), soaked before it burns, until spent. (PF1 Protection from Energy — cast it when fiery foes loom.)' },
    { key: 'blessingoffervor', name: 'Blessing of Fervor', icon: '💨', cost: 'room', uses: 1, slvl: 4, minLevel: 7, effect: 'haste', target: 'self', party: true, sounds: FERVOR_SFX, desc: 'The party surges with fervor — an EXTRA attack each turn for 1 turn per 5 levels (like Haste).' },
    { key: 'holysmite',    name: 'Holy Smite',           icon: '🌟', cost: 'room', uses: 1, slvl: 4, minLevel: 7, effect: 'aoe', target: 'aoe', maxTargets: 2, save: 'will', die: 8, dice: 'halflevel', dcap: 5, dtype: 'holy', vsAlign: 'evil', sound: S.sunstrike, desc: 'Searing light scourges 2 foes — Will for half (½level d8). PF1 alignment table (v3.37.170, Toby): EVIL foes take it all, neutral foes half, GOOD foes nothing.' },
    // ── High-level prayers (revives), gated by level ──
    { key: 'breathoflife', name: 'Breath of Life',       icon: '🌬️', cost: 'room', uses: 1, slvl: 5, minLevel: 9,  effect: 'revive', reviveDice: 5, reviveCap: 25, target: 'ally', sound: S.revive, desc: 'Snatch a DYING ally back — revive & heal them 5d8 + caster level (max +25).' },
    { key: 'raisedead',    name: 'Raise Dead',           icon: '⚰️', cost: 'room', uses: 1, slvl: 5, minLevel: 9,  effect: 'revive', raiseDead: true, target: 'ally', sound: S.revive, desc: 'Call a SLAIN ally back into the run, restored to half health.' },
    { key: 'resurrection', name: 'Resurrection',         icon: '✨', cost: 'room', uses: 1, slvl: 7, minLevel: 13, effect: 'revive', raiseDead: true, full: true, target: 'ally', sound: S.revive, desc: 'Fully resurrect a SLAIN ally — back in the run at FULL health.' },
    // High-level expansion (2026-07-02): the cleric finally has 5th–9th picks.
    preparedSpell(SPELL.flamestrike,  9),
    preparedSpell(SPELL.slayliving,   9),
    preparedSpell(SPELL.healspell,   11),
    preparedSpell(SPELL.bladebarrier, 11),
    preparedSpell(SPELL.firestorm,   15),
    preparedSpell(SPELL.massheal,    17),
    preparedSpell(SPELL.implosion,   17),
  ] },
  // ── Full arcane casters ──
  // WIZARD — prepared caster: a BROAD spellbook, but ONE casting of each spell
  // per room (cost:'room', uses:1). Wired via a helper so every spell is single-
  // shot per room without repeating the override on each line.
  wizard: { atwill: { ...RAY_OF_FROST }, note: 'One casting of each spell, per room.', abilities: [
    preparedSpell(SPELL.shockinggrasp, 1),
    preparedSpell(SPELL.magicmissile,  1),
    preparedSpell(SPELL.grease,        1),
    preparedSpell(SPELL.sleep,         1),
    preparedSpell(SPELL.shield,        1),
    { ...MAGE_ARMOR },
    preparedSpell(SPELL.protevil,      3),
    preparedSpell(SPELL.darkness,      3),
    preparedSpell(SPELL.invisibility,  3),
    preparedSpell(SPELL.glitterdust,   3),
    preparedSpell(SPELL.seeinvisibility, 3),
    preparedSpell(SPELL.aciddart,      3),
    preparedSpell(SPELL.scorchingray,  3),
    preparedSpell(SPELL.holdperson,    5),   // arcane Hold Person is a 3RD-level spell (divine casters get it at 2nd) — 3rd-level slots arrive at wizard 5
    preparedSpell(SPELL.fly,           5),
    preparedSpell(SPELL.dispelmagic,   5),
    { key: 'haste', name: 'Haste', icon: '💨', cost: 'room', uses: 1, minLevel: 5, slvl: 3, effect: 'haste', target: 'self', party: true, sounds: HASTE_SFX, desc: 'The whole party blurs with speed — every ally gets an EXTRA attack each turn for 1 turn per 5 caster levels (on top of their action).' },
    preparedSpell(SPELL.slow,          5),
    preparedSpell(SPELL.fireball,      5),
    preparedSpell(SPELL.lightningbolt, 5),
    preparedSpell(SPELL.stoneskin,     7),
    // 4th-level additions
    preparedSpell(SPELL.blacktentacles,      7),
    preparedSpell(SPELL.infernalhealgreater, 7),
    preparedSpell(SPELL.invisgreater,        7),
    preparedSpell(SPELL.riverofwind,         7),
    // 5th-level additions (Fire Snake is now a 5th-level spell)
    preparedSpell(SPELL.firesnake,     9),
    preparedSpell(SPELL.stoneskincomm, 9),
    preparedSpell(SPELL.cloudkill,     9),
    preparedSpell(SPELL.suffocation,   9),
    { ...SPELL.overlandflight, cost: 'run', uses: 1, freeAction: true, minLevel: 9 },   // once per dungeon (run-long, like Mage Armor)
    preparedSpell(SPELL.coneofcold,    9),
    preparedSpell(SPELL.disintegrate,  11),
    preparedSpell(SPELL.chainlightning, 11),
    // 7th (wizard gains 7th-level spells at L13), 8th at L15, 9th at L17
    preparedSpell(SPELL.delayedfireball, 13),
    preparedSpell(SPELL.fingerofdeath,   13),
    preparedSpell(SPELL.horridwilting,   15),
    preparedSpell(SPELL.polarray,        15),
    preparedSpell(SPELL.meteorswarm,     17),
    preparedSpell(SPELL.wailbanshee,     17),
    preparedSpell(SPELL.freezingsphere,  11),   // high-level expansion (2026-07-02)
    preparedSpell(SPELL.dominatemonster, 17),   // Dominate Phase A (2026-07-03)
    preparedSpell(SPELL.waveexhaustion, 13),    // wave-2 expansion (2026-07-03)
    preparedSpell(SPELL.prismaticspray, 13),
    preparedSpell(SPELL.sunburst,       15),
    // ── METAMAGIC prepared spells (PF1: the wizard prepares the metamagic version
    //    in a HIGHER slot — modelled here as separate once-per-room entries gated to
    //    the level that slot opens up; each carries its boost flag). Gated on having
    //    both the spell and the metamagic feat (Intensify n6/L11, Empower n7/L13,
    //    Maximize n9/L17 in casterFeats). ──
    { ...SPELL.magicmissile,  key: 'magicmissile_quick', name: 'Quickened Magic Missile', icon: '⚡', cost: 'room', uses: 1, minLevel: 9, slvl: 5, freeAction: true, desc: 'Magic Missile crammed into a 5th-level slot — a SWIFT action: the darts fly unerringly and you STILL cast or act this turn. Once per room. (Needs 5th-level slots — wizard 9.)' },
    // Metamagic-baked variants carry their PF1 EFFECTIVE slot level (base + adjust)
    // — the spread inherits the BASE spell's slvl, which filed Empowered Fireball
    // as 3rd (Tobias, 2026-07-02). Explicit slvl overrides the spread.
    { ...SPELL.fireball,      key: 'fireball_int',  name: 'Intensified Fireball',  icon: '💥', cost: 'room', uses: 1, minLevel: 11, slvl: 4, intensified: true, desc: 'Fireball in a 4th-level slot — the damage cap climbs +5 dice (level d6 to 15, Reflex half).' },
    { ...SPELL.fireball,      key: 'fireball_emp',  name: 'Empowered Fireball',    icon: '🔥', cost: 'room', uses: 1, minLevel: 13, slvl: 5, empowered: true,   desc: 'Fireball in a 5th-level slot — ×1.5 damage (Reflex half).' },
    { ...SPELL.scorchingray,  key: 'scorch_emp',    name: 'Empowered Scorching Ray', icon: '🔥', cost: 'room', uses: 1, minLevel: 13, slvl: 4, empowered: true, desc: 'Scorching Ray in a 4th-level slot — ×1.5 fire on every ray.' },
    { ...SPELL.coneofcold,    key: 'cone_max',      name: 'Maximized Cone of Cold', icon: '🥶', cost: 'room', uses: 1, minLevel: 17, slvl: 8, maximized: true,  desc: 'Cone of Cold in an 8th-level slot — every die maxed (Reflex half).' },
    { ...SPELL.disintegrate,  key: 'disint_max',    name: 'Maximized Disintegrate', icon: '☢️', cost: 'room', uses: 1, minLevel: 17, slvl: 9, maximized: true,  desc: 'Disintegrate in a 9th-level slot — every die maxed on a hit.' },
    // (Draymus's char-gated NECROMANCY suite is injected AFTER the kits.generated.js
    //  override — see the Draymus block near Olbryn's storm spec below, so it survives
    //  regeneration.)
  ] },
  // SORCERER — spontaneous caster: knows FEWER spells, drawn from a shared
  // per-room cast pool (his limited casts/day = casts/room). A focused blaster's
  // signature repertoire he can recast freely until the pool empties.
  sorcerer: { atwill: { ...RAY_OF_FROST }, abilities: [
    spontaneousSpell(SPELL.magicmissile, 1),
    spontaneousSpell(SPELL.burninghands, 1),
    spontaneousSpell(SPELL.shield,       1),
    { ...MAGE_ARMOR },
    spontaneousSpell(SPELL.protevil,     4),
    spontaneousSpell(SPELL.darkness,     4),
    spontaneousSpell(SPELL.sleep,        1),
    spontaneousSpell(SPELL.aciddart,     4),
    spontaneousSpell(SPELL.gustofwind,   4),
    spontaneousSpell(SPELL.glitterdust,  4),
    spontaneousSpell(SPELL.seeinvisibility, 4),
    spontaneousSpell(SPELL.scorchingray, 4),
    spontaneousSpell(SPELL.catsgrace,    4),
    spontaneousSpell(SPELL.dispelmagic,  6),
    spontaneousSpell(SPELL.fly,          6),
    spontaneousSpell(SPELL.slow,         6),
    spontaneousSpell(SPELL.fireball,     6),
    spontaneousSpell(SPELL.holdperson,   6),   // 3rd-level for arcane casters (counterintuitive — divine get it at 2nd)
    { key: 'haste', name: 'Haste', icon: '💨', cost: 'slot', slvl: 3, minLevel: 6, effect: 'haste', target: 'self', party: true, sounds: HASTE_SFX, desc: 'The whole party blurs with speed — an EXTRA attack each turn for 1 turn per 5 caster levels.' },
    spontaneousSpell(SPELL.stoneskin,    8),
    // 4th-level additions
    spontaneousSpell(SPELL.blacktentacles,      8),
    spontaneousSpell(SPELL.infernalhealgreater, 8),
    spontaneousSpell(SPELL.invisgreater,        8),
    spontaneousSpell(SPELL.riverofwind,         8),
    // 5th-level additions (Fire Snake is now a 5th-level spell)
    spontaneousSpell(SPELL.firesnake,    10),
    spontaneousSpell(SPELL.stoneskincomm, 10),
    spontaneousSpell(SPELL.cloudkill,    10),
    spontaneousSpell(SPELL.suffocation,  10),
    { ...SPELL.overlandflight, cost: 'run', uses: 1, freeAction: true, minLevel: 10 },   // once per dungeon (run-long, like Mage Armor)
    spontaneousSpell(SPELL.coneofcold,   10),
    spontaneousSpell(SPELL.disintegrate, 12),
    spontaneousSpell(SPELL.chainlightning, 12),
    // 7th (sorcerer gains 7th-level spells at L14), 8th at L16, 9th at L18
    spontaneousSpell(SPELL.delayedfireball, 14),
    spontaneousSpell(SPELL.fingerofdeath,   14),
    spontaneousSpell(SPELL.horridwilting,   16),
    spontaneousSpell(SPELL.polarray,        16),
    spontaneousSpell(SPELL.meteorswarm,     18),
    spontaneousSpell(SPELL.wailbanshee,     18),
    spontaneousSpell(SPELL.freezingsphere,  12),   // high-level expansion (2026-07-02)
    spontaneousSpell(SPELL.dominatemonster, 18),   // Dominate Phase A (2026-07-03)
    spontaneousSpell(SPELL.waveexhaustion, 14),    // wave-2 expansion (2026-07-03)
    spontaneousSpell(SPELL.prismaticspray, 14),
    spontaneousSpell(SPELL.sunburst,       16),
  ] },
  // ORACLE — spontaneous DIVINE caster on the CLERIC spell list, at oracle (full
  // spontaneous caster) progression: per-spell-level slots from the SORC table via
  // slotsFor(). Its repertoire is built right after this KITS literal (a clone of
  // the cleric list + Channel Positive + Flame-mystery fire spells + Haste/Slow),
  // so cleric and oracle stay in sync. Elfrip (Flame) leans on the fire blasts;
  // Rhyarca & Casandalee play the full divine toolkit. At-will: Produce Flame.
  oracle: { atwill: { ...PRODUCE_FLAME }, abilities: [] },
  // ── Hybrids ──
  // MAGUS — basic attack with the player's chosen weapon (martial proficiency).
  // Spell Strike = that same attack PLUS Shocking Grasp (+level d6 electricity,
  // cap 5d6), usable once per room per 5 levels (like Smite). Shield = a sticky
  // +4 AC ward for the rest of the room. (Per-magus Spell Strike SFX — Kate's
  // "boudicca", Vaughan's anime sword, Toni's axe — are wired in Dungeon.js.)
  // SPELL STRIKE = channel a touch spell through the weapon hit. The magus picks
  // which spell to fire each strike; the buttons use short "SS …" labels to fit:
  //   SS Shock (Shocking Grasp, 1st) · SS Frigid (Frigid Touch, 2nd) ·
  //   SS Max SG (Intensified Shocking Grasp, 3rd) · SS Vamp (Vampiric Touch, 4th).
  // MAGUS — a gish: martial weapon attacks fused with arcane magic. THREE layers:
  //   (1) SPELL STRIKES — channel a touch spell through a weapon hit (1 use per 5
  //       levels per room, like Smite). New metamagic strikes unlock with level.
  //   (2) SPELLBOOK — a prepared arcane repertoire (one casting of each per room),
  //       gaining a new spell LEVEL at character levels 1/4/7/10/13/16 (the PF1
  //       Magus advancement: 6th-level spells by 16th).
  //   (3) ARCANE POOL — an automatic, level-scaled weapon enhancement applied in
  //       _swingVsAC: +1@1, +2@5, keen@6, flaming@8, +3@9, flaming burst@11,
  //       +4@13, +5@17 (the player's real weapon enchant wins if it's higher).
  // (Per-magus Spell Strike SFX — Kate's "boudicca", Vaughan's anime sword, Toni's
  // axe — are wired in Dungeon.js via MAGUS_SPELLSTRIKE_SFX.)
  magus: { atwill: ATTACK('⚔️'), note: 'Channel a touch spell through your weapon (Spell Strike) — or, with a bow, through the shot (Imbued Shot). One clean entry per spell; each unlocks with level and auto-scales with your metamagic feats.', abilities: [
    // ── SPELL STRIKE / IMBUED SHOT (class feature; 1 use per 5 levels per room). ONE
    //    entry per touch spell, named "Spell Strike: X" (melee) or "Imbued Shot: X"
    //    (bow) in _abilitiesFor by weapon. NO metamagic clutter — the magus's Intensify/
    //    Empower/Maximize feats auto-apply via _mmForCast, so a single Shocking Grasp
    //    scales all the way up (Josh 2026-07-06: the old 8-shot "SS …" list was baffling).
    //    They unlock slowly, like real spellstrike: Shocking Grasp → Frigid → Vampiric →
    //    Forceful → Polar Ray. ──
    { key: 'spellstrike',    name: 'Shocking Grasp',  icon: '⚡',  cost: 'room', uses: smiteUses, minLevel: 1,  effect: 'spellstrike', target: 'enemy', die: 6, dice: 'level',     dcap: 5,  dtype: 'electricity', sound: S.shock,     desc: 'Channel SHOCKING GRASP through the hit — +level d6 electricity (cap 5d6; your Intensify/Empower/Maximize feats push it higher automatically).' },
    { key: 'frigidtouch',    name: 'Frigid Touch',    icon: '🧊', cost: 'room', uses: smiteUses, minLevel: 4,  effect: 'spellstrike', target: 'enemy', die: 6, dice: 4,            dtype: 'cold', debuff: 'sickened', sound: S.frostbite, desc: 'Channel FRIGID TOUCH — +4d6 cold, and the foe is staggered (sickened).' },
    { key: 'vampirictouch',  name: 'Vampiric Touch',  icon: '🩸', cost: 'room', uses: smiteUses, minLevel: 7,  effect: 'spellstrike', target: 'enemy', die: 6, dice: 'halflevel', dcap: 10, dtype: 'negative', lifesteal: true, sound: S.umbral, desc: 'Channel VAMPIRIC TOUCH — +½level d6 negative energy (cap 10d6); you HEAL the damage dealt.' },
    { key: 'forcefulstrike', name: 'Forceful Strike', icon: '💪', cost: 'room', uses: smiteUses, minLevel: 10, effect: 'spellstrike', target: 'enemy', die: 6, dice: 'halflevel', dcap: 5,  dtype: 'force', bullRush: true, allyAOO: true, sound: S.shock, desc: 'Channel FORCEFUL STRIKE — +½level d6 force and a BULL RUSH: the foe is shoved, provoking a free attack from one of your melee allies.' },
    { key: 'polarstrike',    name: 'Polar Ray',       icon: '❄️', cost: 'room', uses: smiteUses, minLevel: 13, effect: 'spellstrike', target: 'enemy', die: 6, dice: 'level',     dcap: 15, dtype: 'cold', sound: S.frostbite, desc: 'Channel POLAR RAY — a lance of utter cold: +level d6 cold (cap 15d6).' },
    // ── SPELLBOOK (prepared; one casting of each per room) ──
    // 1st level (character level 1)
    preparedSpell(SPELL.bladelash,    1),
    preparedSpell(SPELL.grease,       1),
    preparedSpell(SPELL.shield,       1),
    preparedSpell(SPELL.vanish,       1),
    // 2nd level (character level 4)
    preparedSpell(SPELL.bladeddash,   4),
    preparedSpell(SPELL.glitterdust,  4),
    preparedSpell(SPELL.mirrorimage,  4),
    preparedSpell(SPELL.seeinvisibility, 4),
    preparedSpell(SPELL.scorchingray, 4),
    // 3rd level (character level 7)
    preparedSpell(SPELL.displacement, 7),
    { ...preparedSpell(SPELL.fly, 7), canHitFlyers: true },
    { key: 'haste', name: 'Haste', icon: '💨', cost: 'room', uses: 1, minLevel: 7, slvl: 3, effect: 'haste', target: 'self', party: true, sounds: HASTE_SFX, desc: 'The whole party blurs with speed — an EXTRA attack each turn for 1 turn per 5 caster levels.' },
    preparedSpell(SPELL.dispelmagic,  7),
    // 4th level (character level 10)
    preparedSpell(SPELL.elementalbody, 10),
    preparedSpell(SPELL.fireshield,    10),
    preparedSpell(SPELL.stoneskin,     10),
    // 5th level (character level 13)
    preparedSpell(SPELL.dimensionalblade, 13),
    { ...SPELL.overlandflight, cost: 'run', uses: 1, freeAction: true, minLevel: 13, canHitFlyers: true },
    // 6th level (character level 16)
    preparedSpell(SPELL.disintegrate,       16),
    preparedSpell(SPELL.chainlightning,     16),
    preparedSpell(SPELL.dispelmagicgreater, 16),
    preparedSpell(SPELL.trueseeing,         16),
  ] },
  // INQUISITOR — a SPONTANEOUS divine caster (cleric-list spellbook, slower 6-level
  // progression — see INQ_SLOTS_BY_LEVEL) who fights with steel and zeal. His class
  // FEATURES sit beside the spellbook: BANE (declare a creature TYPE — a free action,
  // 1 use per 5 levels/room — then +2 hit / +2d6+2 vs THAT type only) and three
  // JUDGEMENTS (free-action toggle, only one active, lasts the whole room). He also
  // earns fighter bonus feats at HALF rate (see fighterFeats in Dungeon.js).
  inquisitor: { atwill: ATTACK('⚔️'), note: 'Spontaneous divine caster — cleric-list spells at a slower 6-level progression.', abilities: [
    // ── Class features (no spell level → inline buttons) ──
    { key: 'bane', name: 'Bane', icon: '🗡️', cost: 'room', uses: smiteUses, freeAction: true, effect: 'bane', target: 'self', sound: '/audio/dredd_i_am_the_law.mp3', desc: 'Declare a foe TYPE: SELECT an enemy, then click Bane (a FREE action — 1 use per 5 levels per room). Your weapon turns bane against THAT creature type only — +2 to hit and +2d6+2 damage vs it for the rest of the room. Re-declare (spends another use) to switch types.' },
    { key: 'judg_destruction', name: 'Judgement: Destruction', icon: '⚔️', cost: 'free', effect: 'judgment', judgmentType: 'destruction', sound: S.judgment, desc: 'JUDGEMENT (free to choose, only one active, lasts the whole room): +damage on your strikes.' },
    { key: 'judg_protection',  name: 'Judgement: Protection',  icon: '🛡️', cost: 'free', effect: 'judgment', judgmentType: 'protection',  sound: S.judgment, desc: 'JUDGEMENT (free to choose, only one active, lasts the room): +AC against your foes.' },
    { key: 'judg_healing',     name: 'Judgement: Healing',     icon: '💗', cost: 'free', effect: 'judgment', judgmentType: 'healing',     sound: S.judgment, desc: 'JUDGEMENT (free to choose, only one active, lasts the room): regenerate HP each of your turns.' },
    // ── Spellbook: curated cleric-list repertoire, spontaneous, gated to his slower slot progression ──
    // 1st level (slots from L1)
    { key: 'curelight',     name: 'Cure Light Wounds',    icon: '💚', cost: 'slot', slvl: 1, effect: 'heal', heal: 'single', healDice: 1, healCap: 5,  target: 'ally', sound: S.cure,   desc: 'Heal the most-hurt ally — 1d8 + caster level (max +5).' },
    { key: 'shieldoffaith', name: 'Shield of Faith',      icon: '🛡️', cost: 'slot', slvl: 1, effect: 'buff', target: 'ally', buff: { deflect: 2 }, sticky: true, sound: S.invoke, desc: '+2 DEFLECTION AC to the lowest-AC ally who\'d gain (no stack with a Ring of Protection) for the rest of the room.' },
    { key: 'divinefavor',   name: 'Divine Favor',         icon: '🙏', cost: 'slot', slvl: 1, effect: 'buff', target: 'self', buff: { toHit: 3, dmg: 3 }, sticky: true, sound: S.invoke, desc: '+3 to hit and +3 damage to yourself for the rest of the room.' },
    { key: 'bless',         name: 'Bless',                icon: '✨', cost: 'run',  uses: 1, slvl: 1, effect: 'buff', target: 'self', party: true, persist: true, buff: { toHit: 1 }, sticky: true, sound: S.cure, desc: 'All allies gain +1 to hit for the ENTIRE dungeon — cast once; it never fades between rooms.' },
    // 2nd level (slots from L4)
    { ...SPELL.protevil, cost: 'slot', minLevel: 4 },
    { key: 'curemoderate',  name: 'Cure Moderate Wounds', icon: '💚', cost: 'slot', slvl: 2, minLevel: 4, effect: 'heal', heal: 'single', healDice: 2, healCap: 10, target: 'ally', sound: S.cure, desc: 'Heal the most-hurt ally — 2d8 + caster level (max +10).' },
    { key: 'holdperson',    name: 'Hold Person',          icon: '🖐️', cost: 'slot', slvl: 2, minLevel: 4, effect: 'save_debuff', target: 'enemy', save: 'will', debuff: 'paralyzed', sound: S.anchor, desc: 'A foe must save or be HELD (helpless). Each turn it may re-save to break free — the attempt costs its turn.' },
    { key: 'bullsstrength', name: "Bull's Strength",       icon: '💪', cost: 'slot', slvl: 2, minLevel: 4, effect: 'buff', target: 'ally', buff: { toHit: 2, dmg: 2 }, sticky: true, sound: S.invoke, desc: 'Bull-strong — one ally gets +2 to hit and +2 melee damage for the rest of the room.' },
    { key: 'spiritweapon',  name: 'Spiritual Weapon',     icon: '🗡️', cost: 'slot', slvl: 2, minLevel: 4, effect: 'spiritweapon', target: 'enemy', sound: S.holy, desc: 'Conjure a force-weapon that strikes a foe on EACH of your turns (with your buffs & feats) for 1 round per 2 caster levels, while you do other things.' },
    // 3rd level (slots from L7)
    { key: 'cureserious',   name: 'Cure Serious Wounds',  icon: '💚', cost: 'slot', slvl: 3, minLevel: 7, effect: 'heal', heal: 'single', healDice: 3, healCap: 15, target: 'ally', sound: S.cure, desc: 'Heal the most-hurt ally — 3d8 + caster level (max +15).' },
    { key: 'dispelmagic',   name: 'Dispel Magic',         icon: '🌀', cost: 'slot', slvl: 3, minLevel: 7, effect: 'cleanse', target: 'ally', sound: S.dispel, desc: 'End hostile SPELL effects on an ally (hold, slow, magical blindness) — or strip a buff off a foe. Physical grapple/stun/sickness are beyond it (PF1).' },
    { key: 'prayer',        name: 'Prayer',               icon: '📿', cost: 'slot', slvl: 3, minLevel: 7, effect: 'buff', target: 'self', party: true, buff: { toHit: 1, dmg: 1, save: 1 }, enemyPenalty: 1, sticky: true, sound: S.prayer, desc: 'ALL allies +1 to hit, damage & saves; ALL enemies −1, for the rest of the room.' },
    { key: 'searinglight',  name: 'Searing Light',        icon: '🔆', cost: 'slot', slvl: 3, minLevel: 7, effect: 'touch', target: 'enemy', die: 8, dice: 'halflevel', dcap: 5, dtype: 'holy', sound: S.searing, desc: 'A ray of divine light — ranged touch for ½level d8 (extra vs undead).' },
    spontaneousSpell(SPELL.seeinvisibility, 4),    // 2nd level — the inquisitor's early counter to invisible foes
    spontaneousSpell(SPELL.invisibilitypurge, 7),  // 3rd level — reveal the whole room + lock out re-vanishing
    // 4th level (slots from L10)
    { key: 'curecritical',  name: 'Cure Critical Wounds', icon: '💚', cost: 'slot', slvl: 4, minLevel: 10, effect: 'heal', heal: 'single', healDice: 4, healCap: 20, target: 'ally', sound: S.cure, desc: 'Heal the most-hurt ally — 4d8 + caster level (max +20).' },
    { key: 'holysmite',     name: 'Holy Smite',           icon: '🌟', cost: 'slot', slvl: 4, minLevel: 10, effect: 'aoe', target: 'aoe', maxTargets: 2, save: 'will', die: 8, dice: 'halflevel', dcap: 5, dtype: 'holy', vsAlign: 'evil', sound: S.sunstrike, desc: 'Searing light scourges 2 foes — Will for half (½level d8). PF1 alignment table (v3.37.170, Toby): EVIL foes take it all, neutral foes half, GOOD foes nothing.' },
    { key: 'blessingoffervor', name: 'Blessing of Fervor', icon: '💨', cost: 'slot', slvl: 4, minLevel: 10, effect: 'haste', target: 'self', party: true, sounds: FERVOR_SFX, desc: 'The party surges with fervor — an EXTRA attack each turn for 1 turn per 5 levels (the haste choice).' },
    // ── AGU — assassin/spy of Norgorber: stealth + single-target disable (Hold Person
    //    is on the shared list above). char-gated to Agu via Dungeon._charAllows. ──
    { ...SPELL.sleep,        cost: 'slot', char: 'Agu' },
    { ...SPELL.displacement, cost: 'slot', minLevel: 7,  char: 'Agu' },
    { ...SPELL.invisgreater, cost: 'slot', minLevel: 10, char: 'Agu' },
    // ── Wave-2 expansion (2026-07-03): the inquisitor's 5th–6th finally exist ──
    spontaneousSpell(SPELL.banishment, 13),
    { key: 'dispelmagicgreater', name: 'Dispel Magic, Greater', icon: '🌀', effect: 'cleanse', greater: true, target: 'ally', slvl: 6, cost: 'slot', minLevel: 16, sound: S.dispel, desc: 'A sweeping unweaving — end ALL hostile SPELL effects on an ally (hold, slow, magical blindness), or tear every buff off a foe. Physical conditions stay (PF1).' },
  ] },
  // BARD — spontaneous caster (spell SLOTS per level). The bardic-performance
  // CLASS FEATURES (Inspire Courage, Fascinate) are NOT spells and sit beside the
  // spellbook; everything with a spell level (slvl) is a spell that spends a slot.
  bard: { atwill: ATTACK('🗡️'), abilities: [
    // ── Bardic performance (class features) ──
    { key: 'inspire',   name: 'Inspire Courage', icon: '🎶', cost: 'run', uses: 1, effect: 'buff', target: 'self', party: true, persist: true, buff: { toHit: 1, dmg: 1 }, sticky: true, sound: S.bardsong, desc: 'Strike up a song — you and all allies get +1 to hit and damage for the ENTIRE dungeon (struck up once).' },
    { key: 'fascinate', name: 'Fascinate',       icon: '🎵', cost: 'free', effect: 'fascinate', target: 'aoe', maxTargets: 3, sound: S.fascinate, desc: 'Up to 3 foes stand fascinated and lose their turns — until something hits them.' },
    // ── 1st-level spells ──
    { key: 'curelight',    name: 'Cure Light Wounds',    icon: '💚', cost: 'slot', slvl: 1, minLevel: 1, effect: 'heal', heal: 'single', healDice: 1, healCap: 5,  target: 'ally', sound: S.cure, desc: 'Heal the most-hurt ally — 1d8 + caster level (max +5).' },
    { ...SPELL.grease, cost: 'slot', minLevel: 1 },
    { ...SPELL.sleep,  cost: 'slot', minLevel: 1 },
    { key: 'vanish', name: 'Vanish', icon: '👻', cost: 'slot', slvl: 1, minLevel: 1, effect: 'invisible', target: 'ally', sound: S.invis, desc: 'A touched ally vanishes from sight — enemies can\'t target them until they attack (a brief bard\'s Vanish).' },
    { ...SPELL.charmperson, cost: 'slot', minLevel: 1 },
    // ── 2nd-level spells ──
    { key: 'hideouslaughter', name: 'Hideous Laughter', icon: '😂', cost: 'slot', slvl: 2, minLevel: 4, effect: 'save_debuff', target: 'enemy', save: 'will', debuff: 'paralyzed', sound: S.hideous, desc: 'A foe collapses in helpless laughter — Will save or HELD (helpless, Sneak-Attackable). Each turn it may re-save to recover, but the attempt costs its turn.' },
    { key: 'curemoderate', name: 'Cure Moderate Wounds', icon: '💚', cost: 'slot', slvl: 2, minLevel: 4, effect: 'heal', heal: 'single', healDice: 2, healCap: 10, target: 'ally', sound: S.cure, desc: 'Heal the most-hurt ally — 2d8 + caster level (max +10).' },
    { key: 'soundburst',   name: 'Sound Burst',          icon: '🔊', cost: 'slot', slvl: 2, minLevel: 4, effect: 'aoe', target: 'aoe', maxTargets: 3, save: 'fort', die: 8, dice: 1, dtype: 'sonic', sounds: THUNDER_SFX, desc: 'A concussive blast of sound — 1d8 sonic to up to 3 foes, Fort for half.' },
    { ...SPELL.glitterdust, cost: 'slot', minLevel: 4 },
    { key: 'bullsstrength', name: "Bull's Strength",     icon: '💪', cost: 'slot', slvl: 2, minLevel: 4, effect: 'buff', target: 'ally', buff: { toHit: 2, dmg: 2 }, sticky: true, sound: S.invoke, desc: 'Bull-strong — one ally gets +2 to hit and +2 melee damage for the rest of the room.' },
    { key: 'catsgrace',     name: "Cat's Grace",         icon: '🐈', cost: 'slot', slvl: 2, minLevel: 4, effect: 'buff', target: 'ally', buff: { ac: 2, toHit: 1, dexMod: 1 }, sticky: true, sound: S.invoke, desc: 'Feline-quick — one ally gets +2 AC and +1 ranged to-hit (Dex) for the rest of the room.' },
    { key: 'bearsendurance', name: "Bear's Endurance",   icon: '🐻', cost: 'slot', slvl: 2, minLevel: 4, effect: 'buff', target: 'ally', buff: { conHp: 2 }, sticky: true, sound: S.invoke, desc: 'Bear-hardy — one ally gains temporary HP (+2 per level, from +4 Con) for the rest of the room.' },
    // ── 3rd-level spells ──
    { key: 'haste',     name: 'Haste',           icon: '💨', cost: 'slot', slvl: 3, minLevel: 7, effect: 'haste', target: 'self', party: true, sounds: HASTE_SFX, desc: 'The whole party blurs with speed — an EXTRA attack each turn for 1 turn per 5 caster levels.' },
    { key: 'slow',      name: 'Slow',            icon: '🐌', cost: 'slot', slvl: 3, minLevel: 7, effect: 'slow', target: 'aoe', randN: 2, randDie: 4, maxTargets: 8, save: 'will', sound: S.slow, desc: 'Time drags for a RANDOM 2d4 foes — Will save or be SLOWED (acts only every other turn, easier to hit).' },
    { key: 'goodhope',  name: 'Good Hope',       icon: '🌟', cost: 'slot', slvl: 3, minLevel: 7, effect: 'buff', target: 'self', party: true, buff: { toHit: 2, dmg: 2, save: 2 }, sticky: true, sound: S.bardsong, desc: 'Fill the party with hope — all allies get +2 to hit, damage, and saves for the rest of the room.' },
    { key: 'heroism',   name: 'Heroism',         icon: '🦸', cost: 'slot', slvl: 3, minLevel: 7, effect: 'buff', target: 'ally', buff: { toHit: 2, save: 2 }, sticky: true, sound: S.invoke, desc: 'One ally becomes heroic — +2 to hit and +2 to saves for the rest of the room.' },
    { key: 'dispelmagic', name: 'Dispel Magic',  icon: '🌀', cost: 'slot', slvl: 3, minLevel: 7, effect: 'cleanse', target: 'ally', sound: S.dispel, desc: 'End hostile SPELL effects on an ally (hold, slow, magical blindness) — or strip a buff off a foe. Physical grapple/stun/sickness are beyond it (PF1).' },
    { ...SPELL.seeinvisibility, cost: 'slot', minLevel: 7 },   // bard 3rd — find & strike invisible foes (no mirror-image pierce)
    spontaneousSpell(SPELL.dominateperson, 13),   // Dominate Phase A (2026-07-03): bard 5th, turns a foe against its own
    spontaneousSpell(SPELL.heroismgreater, 13),   // wave-2 expansion (2026-07-03)
    spontaneousSpell(SPELL.masssuggestion, 16),
  ] },
  // DRUID — prepared nature caster: one casting of each spell per room.
  druid: { atwill: ATTACK('🌿'), note: 'One casting of each spell, per room. WILD SHAPE forms last until you drop them (each usable once per room).', abilities: [
    // ── WILD SHAPE forms (effect:'form'; see Dungeon._abForm). Toggle on/off; each
    // form is usable once per room. Generic druids get Tiger/Bear/Hawk; Rissa gets
    // her own Beast Mode + Promethean in place of Tiger/Bear (Hawk is shared). ──
    { key: 'tigerform', name: 'Tiger Form', icon: '🐯', cost: 'room', uses: 1, effect: 'form', freeAction: true, target: 'self', notChar: 'Rissa',
      form: { key: 'tiger', label: 'Tiger Form', glyph: '🐯', art: '/tokens/form_tiger.webp', weapon: 'form_tiger', sizeSteps: 1, ac: 1, toHit: 2, dmg: 4, sound: '/audio/tyrannosaur_low_roar_reverb.mp3' },
      desc: 'Become a DIRE TIGER — pounce on prey with claws + bite (3 attacks at full strength), +2 to hit, +4 damage, +1 AC. Lasts until you change back.' },
    { key: 'bearform', name: 'Bear Form', icon: '🐻', cost: 'room', uses: 1, effect: 'form', freeAction: true, target: 'self', notChar: 'Rissa',
      form: { key: 'bear', label: 'Bear Form', glyph: '🐻', art: '/tokens/token-animal-great-spirit-bear-dd-monster-resembles-griz.webp', weapon: 'form_bear', sizeSteps: 1, ac: 3, toHit: 2, dmg: 4, tempHpPerLevel: 2, sound: '/audio/bear_growl_hit.mp3' },
      desc: 'Become a DIRE BEAR — a wall of muscle: claws + bite (3 attacks), +2 to hit, +4 damage, +3 natural-armor AC, and +2 HP per level. Lasts until you change back.' },
    { key: 'hawkform', name: 'Hawk Form', icon: '🦅', cost: 'room', uses: 1, effect: 'form', freeAction: true, target: 'self',
      form: { key: 'hawk', label: 'Hawk Form', glyph: '🦅', fly: true, weapon: 'form_hawk', ac: 1, toHit: 1, sound: S.invis },
      desc: 'Take to the sky — FLY out of reach of grounded foes (they cannot hit you), with +1 to hit & AC. You can STILL cast your spells from the air. Lasts until you change back.' },
    { key: 'beastmode', name: 'Beast Mode', icon: '🐲', cost: 'room', uses: 1, effect: 'form', freeAction: true, target: 'self', char: 'Rissa',
      form: { key: 'beast', label: 'Beast Mode', glyph: '🐲', art: '/tokens/beast-of-lepidstadt.webp', weapon: 'form_beast', sizeSteps: 1, ac: 2, toHit: 3, dmg: 6, tempHpPerLevel: 2, dr: 10, sound: '/audio/rissa_beast.mp3' },
      desc: 'Rissa becomes the BEAST OF LEPIDSTADT — LARGE and monstrously strong: +3 to hit, +6 damage, +2 AC, +2 HP/level, DR 10/adamantine (like Stoneskin), and she can SWAT airborne foes out of the sky. Lasts until she changes back.' },
    { key: 'promethean', name: 'Promethean', icon: '🐙', cost: 'room', uses: 1, effect: 'form', freeAction: true, target: 'self', char: 'Rissa',
      form: { key: 'promethean', label: 'Promethean', glyph: '🐙', art: '/tokens/form_promethean.webp', weapon: 'form_promethean', sizeSteps: 2, ac: 1, toHit: 2, dmg: 4, sound: '/audio/dragon_roar_rivozair.mp3' },
      desc: 'Rissa unfurls into a MULTI-TENTACLED HORROR — 15-ft reach (strikes flyers too), FOUR tentacle attacks, and every hit GRAPPLES the foe: helpless until it breaks free. Lasts until she changes back.' },
    // ── Buff prayers (sticky room buffs) ──
    { key: 'barkskin',     name: 'Barkskin',         icon: '🌳', cost: 'room', uses: 1, minLevel: 1, effect: 'buff', target: 'ally', buff: { ac: 3 }, sticky: true, sound: S.invoke, desc: 'Bark-tough hide — +3 natural-armor AC to an ally for the rest of the room.' },
    { key: 'magicfang',    name: 'Magic Fang',       icon: '🐾', cost: 'room', uses: 1, minLevel: 1, effect: 'buff', target: 'self', buff: { toHit: 1, dmg: 1 }, sticky: true, sound: S.invoke, desc: 'Bless your natural weapons — +1 to hit and +1 damage for the rest of the room.' },
    { key: 'bullsstrength',name: "Bull's Strength",  icon: '💪', cost: 'room', uses: 1, minLevel: 3, effect: 'buff', target: 'ally', buff: { toHit: 2, dmg: 2 }, sticky: true, sound: S.invoke, desc: 'One ally gets +2 to hit and +2 melee damage for the rest of the room.' },
    { key: 'bearsendurance',name: "Bear's Endurance",icon: '🐻', cost: 'room', uses: 1, minLevel: 3, effect: 'buff', target: 'ally', buff: { conHp: 2 }, sticky: true, sound: S.invoke, desc: 'Bear-hardy — one ally gains temporary HP (+2 per level) for the rest of the room.' },
    { key: 'catsgrace',    name: "Cat's Grace",      icon: '🐈', cost: 'room', uses: 1, minLevel: 3, effect: 'buff', target: 'ally', buff: { ac: 2, toHit: 1, dexMod: 1 }, sticky: true, sound: S.invoke, desc: 'Feline-quick — one ally gets +2 AC and +1 to hit for the rest of the room.' },
    { key: 'ironskin',     name: 'Iron Skin',        icon: '🪨', cost: 'room', uses: 1, minLevel: 7, effect: 'buff', target: 'ally', buff: {}, dr: 10, sticky: true, sound: S.invoke, desc: "An ally's skin turns to iron — DR 10 against physical blows for the rest of the room." },
    // ── Offensive nature magic ──
    { key: 'entangle',   name: 'Entangle',          icon: '🌿', cost: 'room', uses: 1, effect: 'grease', target: 'aoe', randN: 2, randDie: 4, save: 'reflex', sound: S.entangle, desc: 'Grasping vines erupt — a RANDOM 2d4 foes must make a Reflex save or be ROOTED (rendered prone, losing the turn).' },
    { key: 'shockinggrasp', name: 'Shocking Grasp', icon: '⚡', cost: 'room', uses: 1, minLevel: 1, effect: 'touch', target: 'enemy', die: 6, dice: 'level', dcap: 5, dtype: 'electricity', slvl: 1, sound: S.shock, desc: 'A charged touch — ranged touch attack (level d6, cap 5d6 electricity).' },
    { key: 'lightningbolt', name: 'Lightning Bolt', icon: '⚡', cost: 'room', uses: 1, minLevel: 5, effect: 'aoe', target: 'aoe', maxTargets: 2, save: 'reflex', die: 6, dice: 'level', dcap: 10, dtype: 'electricity', sounds: THUNDER_SFX, desc: 'A bolt skewering 2 foes — Reflex for half (level d6).' },
    { key: 'calllightning', name: 'Call Lightning', icon: '🌩️', cost: 'room', uses: 1, minLevel: 5, effect: 'aoe', target: 'aoe', maxTargets: 2, stormCall: true, stormDice: 3, save: 'reflex', die: 6, dice: 'halflevel', dcap: 5, dtype: 'electricity', sounds: THUNDER_SFX, desc: 'A bolt from the storm strikes 2 foes — Reflex for half (½level d6) — and the STORM LINGERS: a free 3d6 bolt strikes on each of your turns for the rest of the room (the PF1 lingering storm, auto-called; v3.37.143).' },
    { key: 'riverofwind', name: 'River of Wind', icon: '🌬️', cost: 'room', uses: 1, minLevel: 5, effect: 'grease', target: 'aoe', randN: 3, randDie: 4, save: 'fort', slvl: 4, sound: S.gust, desc: 'A roaring torrent of air bowls over a RANDOM 3d4 foes — Fortitude save or be knocked prone.' },
    { key: 'firesnake', name: 'Fire Snake', icon: '🐍', cost: 'room', uses: 1, minLevel: 7, effect: 'aoe', target: 'aoe', maxTargets: 4, save: 'reflex', die: 6, dice: 'level', dcap: 15, dtype: 'fire', slvl: 5, sounds: FIREBALL_SFX, desc: 'A serpent of flame weaves through up to 4 foes — 1d6 fire per caster level (max 15d6), Reflex for half.' },
    { ...SPELL.chainlightning, cost: 'room', uses: 1, minLevel: 11 },
    // ── Healing & restoration ──
    { key: 'curelight',  name: 'Cure Light Wounds', icon: '💚', cost: 'room', uses: 1, effect: 'heal', heal: 'single', healDice: 1, healCap: 5, target: 'ally', sound: S.cure, desc: 'Heal the most-hurt ally — 1d8 + caster level (max +5).' },
    { key: 'curemoderate',name: 'Cure Moderate Wounds', icon: '💚', cost: 'room', uses: 1, minLevel: 4, effect: 'heal', heal: 'single', healDice: 2, healCap: 10, target: 'ally', sound: S.cure, desc: 'Heal the most-hurt ally — 2d8 + caster level (max +10).' },
    { key: 'removeparalysis', name: 'Remove Paralysis', icon: '🩹', cost: 'room', uses: 1, minLevel: 3, effect: 'cleanse', target: 'ally', sound: S.cure, desc: 'Free an ally from paralysis or slow — ANY source, even a ghoul’s touch (PF1).' },
    { key: 'dispelmagic', name: 'Dispel Magic',     icon: '🌀', cost: 'room', uses: 1, minLevel: 5, effect: 'cleanse', target: 'ally', sound: S.dispel, desc: 'End hostile SPELL effects on an ally (hold, slow, magical blindness) — or strip a buff off a foe. Physical grapple/stun/sickness are beyond it (PF1).' },
    // Reincarnate — the druid's raise-dead (PF1: druid 4th-level spell, level 7).
    // The soul returns, but in a NEW body: instead of PF1's random-race table,
    // the fallen hero is REPLACED by a random hero from the bench (one who is
    // not seated at the poker table and not already in the dungeon).
    { key: 'reincarnate', name: 'Reincarnate', icon: '🌱', cost: 'room', uses: 1, minLevel: 7, slvl: 4, effect: 'revive', raiseDead: true, reincarnate: true, target: 'ally', sound: S.revive, desc: 'Grow a SLAIN ally a new body — their soul returns as a DIFFERENT hero (random, from those not at the table or in the dungeon), at full health.' },
    // High-level expansion (2026-07-02): druid tops out with real 7th/9th picks.
    { ...preparedSpell(SPELL.firestorm, 13), slvl: 7 },   // PF1: Fire Storm is druid 7 (cleric 8)
    preparedSpell(SPELL.stormofvengeance, 17),
    preparedSpell(SPELL.sunburst, 15),   // wave-2 expansion (2026-07-03): druid 8th
  ] },
};

// ── ORACLE repertoire = the CLERIC spell list (cloned so the two stay in sync)
// PLUS the Flame-mystery fire spells and Haste/Slow. Channel Positive rides along
// with the cleric list, so oracles channel exactly like a cleric of their level.
// Oracle is a full SPONTANEOUS caster: cost:'slot' + slotsFor('oracle') already
// gives the oracle (SORC-table) slot progression. Built here, before the img/slvl
// post-processing loop below, so the new abilities are processed too. Oracles KEEP
// Blessing of Fervor from the cleric list (its haste-choice extra attack) AND get
// the full Haste spell below — two distinct options.
KITS.oracle.abilities = [
  // v3.37.112 (Josh, cozy-pebble, playing Vasoriana: "Hold person is spent for
  // this room????? It's a 2nd lvl spel... I think not!"): the clone used to copy
  // the cleric entries AS-IS — including their prepared-style once-per-room
  // caps — despite the comment above declaring the oracle a full SPONTANEOUS
  // caster. Every leveled prayer now converts to cost:'slot' (cast it as often
  // as 2nd-level slots remain, like any spontaneous caster); Channel stays a
  // room-metered class feature and Bless stays the cast-once run-long blessing.
  ...KITS.cleric.abilities.map(a => (a.cost === 'room' && a.slvl >= 1) ? { ...a, cost: 'slot', uses: undefined } : { ...a }),
  // ── FLAME mystery — Elfrip ONLY (most oracles never see fire spells; the
  //    char tag is enforced by Dungeon._charAllows in the UI, bot AI and casts).
  { ...spontaneousSpell(SPELL.burninghands, 1), char: 'Elfrip' },
  { ...spontaneousSpell(SPELL.scorchingray, 3), char: 'Elfrip' },
  { ...spontaneousSpell(SPELL.fireball,  5),    char: 'Elfrip' },
  { ...spontaneousSpell(SPELL.firesnake, 10),   char: 'Elfrip' },
  { ...spontaneousSpell(SPELL.fireshield, 7),   char: 'Elfrip' },   // Elfrip team buff (Protection from Fire communal already comes from the cleric list)
  // ── TIME mystery — Casandalee: she bends the battle's tempo (Haste/Slow) and
  //    her own timeline (Mirror Image's might-have-beens, Displacement's
  //    half-second sidestep). Other oracles keep the plain cleric list.
  { key: 'haste', name: 'Haste', icon: '💨', cost: 'slot', slvl: 3, minLevel: 5, effect: 'haste', target: 'self', party: true, sounds: HASTE_SFX, char: 'Casandalee', desc: 'The whole party blurs with speed — an EXTRA attack each turn for 1 round per caster level.' },
  { ...spontaneousSpell(SPELL.slow, 5),         char: 'Casandalee' },
  { ...spontaneousSpell(SPELL.mirrorimage, 4),  char: 'Casandalee' },
  { ...spontaneousSpell(SPELL.displacement, 6), char: 'Casandalee' },
  // ── TRICKERY (Deception) mystery — Rhyarca: the pirate-queen's bag of dirty
  //    tricks. Darkness shrouds foes; her Communal Darkvision lets the WHOLE
  //    party keep targeting them while they stumble blind (see
  //    Dungeon._targetableEnemies). Greater Invisibility loves a rogue ally.
  { ...spontaneousSpell(SPELL.invisibility, 4),  char: 'Rhyarca' },
  { ...spontaneousSpell(SPELL.darkness, 4),      char: 'Rhyarca' },
  { key: 'darkvisioncomm', name: 'Darkvision (Communal)', icon: '👁️', cost: 'slot', slvl: 3, minLevel: 6, effect: 'buff', target: 'self', party: true, sticky: true, darkvision: true, sound: S.invoke, char: 'Rhyarca', desc: 'The whole party sees through magical darkness — shrouded foes can be TARGETED again (they still stumble, losing their turns). Lasts the room.' },
  { ...spontaneousSpell(SPELL.invisgreater, 8),  char: 'Rhyarca' },
];

// GUNSLINGER (Taelys, Duristan) — a PF1 firearms specialist. Gun Training is the
// house baseline already (DEX to hit AND damage with ranged); the kit carries the
// shooting maneuvers, and the class gets its own ranged feat ladder (see
// gunslingerFeats in Dungeon.js: Weapon Focus → Rapid Shot → Bullseye → Weapon
// Specialization, per the user). Deadly Aim arrives via the universal loop below.
KITS.gunslinger = { atwill: ATTACK('🔫'), note: 'Gun Training: DEX to hit and damage with firearms. Feats: Weapon Focus, Rapid Shot, Bullseye Shot, Weapon Specialization.', abilities: [
  { key: 'rapidshot', name: 'Rapid Shot',   icon: '🔫', cost: 'free', effect: 'rapidshot', target: 'enemy', needsRepeating: true, sound: S.bowmulti, desc: 'Fire 2 shots this turn — each at −2 to hit. (Needs a repeating firearm — NOT a bolt-action rifle.)' },
  { key: 'bullseye',  name: 'Bullseye Shot', icon: '🎯', cost: 'free', effect: 'bullseye',  target: 'enemy', sound: S.bow, desc: 'A carefully aimed shot at +4 to hit.' },
] };

// MONK — its own kit at last (it used to borrow the fighter's wholesale). FREE class
// features: Improved Unarmed Strike (fists scale 1d6 → 1d8@4 → 1d10@8 → 2d6@12 →
// 2d8@16 → 2d10@20 — see the monk block in Dungeon._swingVsAC), Stunning Fist, and
// FLURRY OF BLOWS (every melee turn is two strikes at −2/−2 — see _isDualWielding +
// monkFeats). Evasion comes with the class. Trip kept from the fighter kit — very monk.
KITS.monk = { atwill: ATTACK('👊'), note: 'Free: Improved Unarmed Strike (scaling fists), Stunning Fist, Flurry of Blows (two strikes every turn).', abilities: [
  { key: 'stunningfist', name: 'Stunning Fist', icon: '🌀', cost: 'room', uses: 1, effect: 'stunfist', target: 'enemy', sound: '/audio/weapon_blunt.mp3', desc: 'Once per room: a precise strike — your normal attack, and on a hit the foe must save (Fort, DC 10 + ½ level + WIS) or be STUNNED and lose its next turn.' },
  { key: 'trip', name: 'Trip', icon: '🦵', cost: 'free', effect: 'trip', target: 'enemy', desc: 'Attack to trip (no damage). On a hit the foe is knocked prone, loses its turn, and you get a free attack. Prone = +4 for everyone to hit it.' },
] };

// ── ANTIPALADIN — the paladin's dark mirror (Adimarus). Was the last kit-less
// class (it fell back to the fighter kit). FIENDISH BOON already auto-enchants
// the weapon in Dungeon._swingVsAC (+1@5 … +6@20; UNHOLY +2d6 vs good from 8).
// Touch of Corruption is PF1 RAW (1d6 per 2 levels, melee touch); Bull's
// Strength (2nd) and Vampiric Touch (3rd) are on the antipaladin spell list.
KITS.antipaladin = { atwill: ATTACK('🗡️'), note: 'Unholy champion — your Fiendish Boon auto-enchants your weapon (+1 at 5 up to +6 at 20; UNHOLY vs good foes from 8). Antipaladin spells unlock at 4th.', abilities: [
  { key: 'channelneg', name: 'Channel Negative', icon: '🌑', cost: 'room', uses: channelUses, minLevel: 4, effect: 'channelneg', target: 'ally', sound: S.umbral, desc: 'Channel NEGATIVE energy — mends the party\'s UNDEAD comrades (Tar Baphon, Vrood, Vesorianna, Farrus) for ½ level d6. Selective Channeling: the living take nothing; positive energy can\'t help these four, but this can.' },
  { key: 'touchofcorruption', name: 'Touch of Corruption', icon: '🖤', cost: 'room', uses: smiteUses, minLevel: 2, effect: 'touch', target: 'enemy', die: 6, dice: 'halflevel', dcap: 10, dtype: 'negative', sound: S.umbral, desc: 'A melee touch crackling with profane energy — ½ level d6 negative damage (cap 10d6). Once per 5 levels per room.' },
  { key: 'bullsstrength', name: "Bull's Strength", icon: '💪', cost: 'room', uses: 1, minLevel: 7, slvl: 2, effect: 'buff', target: 'ally', buff: { toHit: 2, dmg: 2 }, sticky: true, sound: S.invoke, desc: 'One martial ally gets +2 to hit and +2 melee damage for the rest of the room. (2nd-level antipaladin spell, level 7.)' },
  { key: 'vampirictouch', name: 'Vampiric Touch', icon: '🩸', cost: 'room', uses: 1, minLevel: 10, slvl: 3, effect: 'touch', target: 'enemy', die: 6, dice: 'halflevel', dcap: 10, dtype: 'negative', lifesteal: true, sound: S.umbral, desc: 'A draining melee touch — ½ level d6 negative (cap 10d6); you HEAL the energy dealt. (3rd-level antipaladin spell, level 10.)' },
] };

// ── Power Attack (melee) + Deadly Aim (ranged) on EVERY class, free, from L1 ──
// House rule to empower martials & hybrids: both are FREE −hit/+damage toggles (see
// Dungeon._abBuff). A character uses whichever matches their weapon; the dungeon AI
// only auto-throws the matching one AND only for weapon-fighters (pure casters never
// auto-toggle — they'd waste the turn on a basic attack instead of a spell; see the
// weapon-aware buff pick in _botAbility). Granted to every kit; classes without their
// own kit (monk, antipaladin) pick them up via the fighter DEFAULT_KIT. Casters get
// them too (a human caster may toggle if they choose to swing a weapon).
const _POWER_ATTACK = { key: 'powerattack', name: 'Power Attack', icon: '💥', cost: 'free', freeAction: true, effect: 'buff', target: 'self', powerattack: true, sticky: true, minLevel: 1, sound: S.rage, desc: 'A FREE toggle — trade accuracy for power with a MELEE weapon: −1 to hit per +4 BAB, +2 damage each (×1.5 two-handed). Flip on or off without spending your turn.' };
const _DEADLY_AIM  = { key: 'deadlyaim',  name: 'Deadly Aim',  icon: '🎯', cost: 'free', freeAction: true, effect: 'buff', target: 'self', deadlyaim: true,  sticky: true, minLevel: 1, sound: S.bow,  desc: 'A FREE toggle — the ranged Power Attack: with a bow, crossbow or firearm, trade −2 to hit for heavy bonus damage every shot (scales with level).' };
for (const _kit of Object.values(KITS)) {
  if (!_kit || !_kit.abilities) continue;
  _kit.abilities = _kit.abilities.filter(a => a.key !== 'powerattack' && a.key !== 'deadlyaim');
  _kit.abilities.unshift({ ..._DEADLY_AIM }, { ..._POWER_ATTACK });   // both, available from level 1
}

// ── PF1 COMBAT MANEUVERS + FIGHT DEFENSIVELY on the STR front-liners ──────────
// The heavy melee get the full opposed-maneuver suite (CMB vs CMD; see the _ab*
// handlers + _heroCMB/_enemyCMD in Dungeon.js) plus a Fight Defensively stance.
// Each maneuver is its OWN button (Tobias's call). cavalier shares the fighter
// DEFAULT_KIT, so injecting into 'fighter' covers it too. We skip any a class
// already owns (fighter & monk keep their existing Trip).
const _TRIP_MV    = { key: 'trip',    name: 'Trip',     icon: '🦵', cost: 'free', effect: 'trip',    target: 'enemy', desc: 'Attack to trip (no damage). On a hit the foe is knocked prone, loses its turn, and you get a free attack. Prone = +4 for everyone to hit it.' };
const _DISARM_MV  = { key: 'disarm',  name: 'Disarm',   icon: '🌀', cost: 'free', effect: 'disarm',  target: 'enemy', desc: 'An opposed maneuver (your CMB vs its CMD) to knock a foe\'s weapon away. On a success it scrambles for its weapon (loses its next turn) and you land a free strike. (No effect on claws/fangs/fists — nothing to drop.)' };
const _BULLRUSH_MV= { key: 'bullrush',name: 'Bull Rush',icon: '💪', cost: 'free', effect: 'bullrush',target: 'enemy', desc: 'Shove a foe back — an opposed maneuver (your CMB vs its CMD). On a success it\'s driven out of reach and loses its turn closing again; a hard shove (5+ over its CMD) slams it prone. No free attack — you\'ve pushed it away.' };
const _GRAPPLE_MV = { key: 'grapple', name: 'Grapple',  icon: '🤼', cost: 'free', effect: 'grapple', target: 'enemy', desc: 'Seize a foe — an opposed maneuver (your CMB vs its CMD). On a success it\'s grappled and helpless, burning its turns struggling free (~2 rounds), and your grip crushes for a free strike. Can\'t grapple incorporeal foes.' };
const _FIGHT_DEF  = { key: 'fightdefensively', name: 'Fight Defensively', icon: '🛡️', cost: 'free', freeAction: true, effect: 'buff', target: 'self', fightdefensively: true, sticky: true, minLevel: 1, sound: S.invoke, desc: 'A FREE toggle — −4 to all your attacks (and combat maneuvers) for a +2 dodge AC (+3 if you\'re acrobatic, e.g. a monk). Flip on or off without spending your turn.' };
// STANDING RULE (Tobias 2026-07-28, answering Josh's "does a bard need bull
// rush?"): combat maneuvers are a FIGHTER-CLASS thing — and in PF1 "fighter"
// means any FULL-BAB class (fighter, ranger, paladin…), not just the fighter
// class itself. So: full-BAB classes get the maneuver suite; ¾-BAB skirmishers
// and casters (bard, rogue, cleric…) never see these buttons. Exceptions:
//   · monk keeps them by PF1 RAW — Maneuver Training is a real monk feature;
//   · swashbuckler stays DISARM-only by design (a precision fencer, not a
//     shover — its kit hand-picks the one maneuver that fits).
const _MANEUVER_CLASSES = ['fighter', 'barbarian', 'paladin', 'antipaladin', 'ranger', 'monk'];   // cavalier + slayer ride the fighter DEFAULT_KIT / their own kits; ranger + antipaladin added v3.37.96 (full BAB, were missing the suite entirely)
// The injection itself runs AFTER the kits.generated override (below) — injecting
// here got WIPED when `KITS = _gen` swapped the object (v3.37.96: ranger's new
// maneuvers vanished; the older classes only kept theirs because the generated
// kits happened to already contain them). Idempotent, so it's a no-op for those.
const _injectManeuvers = () => {
  for (const _ck of _MANEUVER_CLASSES) {
    const _k = KITS[_ck]; if (!_k || !_k.abilities) continue;
    const _have = new Set(_k.abilities.map(a => a.key));
    for (const _mv of [_TRIP_MV, _DISARM_MV, _BULLRUSH_MV, _GRAPPLE_MV, _FIGHT_DEF]) {
      if (!_have.has(_mv.key)) _k.abilities.push({ ..._mv });
    }
  }
};
_injectManeuvers();   // hand-coded fallback kits (in case the generated file is ever missing)
// Wizards & sorcerers get Scribe Scroll + Eschew Materials free (the caster "tax"
// feats), so their feat budget goes straight to Spell Focus / metamagic. Neither has
// a dungeon-combat effect (no component tracking here — spells already cast freely),
// so they're surfaced as flavor on the kit note rather than wired into combat math.
for (const _ck of ['wizard', 'sorcerer']) {
  const _k = KITS[_ck]; if (!_k) continue;
  _k.freeFeats = ['Scribe Scroll', 'Eschew Materials'];
  _k.note = (_k.note ? _k.note + ' ' : '') + 'Free feats: Scribe Scroll & Eschew Materials.';
}

// Spell/ability art (PF1 stock icons copied into public/icons/spells/). Keyed
// by ability key; anything not listed falls back to its emoji glyph.
const ICON_KEYS = new Set([
  'rayoffrost', 'burninghands', 'shockinggrasp', 'grease', 'sleep', 'magicmissile', 'scorchingray', 'holdperson',
  'lightningbolt', 'fireball', 'holysmite', 'channel', 'smite', 'frigidtouch',
  'judgment', 'bane', 'inspire', 'fascinate',
]);
const imgFor = (key) => (ICON_KEYS.has(key) ? `/icons/spells/${key}.jpg` : null);
// PF1e SPELL level (1st–9th) for the divine prayers / nature spells defined
// inline (the shared arcane SPELL defs already carry their own `slvl`). Drives
// the spellbook's level grouping. Class features with no spell level (Channel)
// are intentionally omitted → they bucket under "Other".
const SLVL_BY_KEY = {
  curelight: 1, curemoderate: 2, divinefavor: 1, bless: 1, prayer: 3, searinglight: 3,
  holysmite: 4, boneshatter: 4, breathoflife: 5, raisedead: 5, resurrection: 7,
  entangle: 1, calllightning: 3,
  barkskin: 2, magicfang: 1, bullsstrength: 2, bearsendurance: 2, catsgrace: 2, ironskin: 6,
  shockinggrasp: 1, lightningbolt: 3, curemoderate: 2, removeparalysis: 2, dispelmagic: 3,
};
// Attach an `img` (and a divine `slvl` fallback) to every ability + at-will.
for (const kit of Object.values(KITS)) {
  if (kit.atwill) kit.atwill.img = imgFor(kit.atwill.key);
  for (const ab of kit.abilities) {
    ab.img = ab.img || imgFor(ab.key);   // keep an explicitly-set img (e.g. Detect Evil's bullseye)
    if (!ab.img && ab.key === 'haste') ab.img = '/dungeon/buffs/haste.webp';   // Haste spell reuses the green-boots buff icon for consistency
    if (ab.slvl == null && SLVL_BY_KEY[ab.key] != null) ab.slvl = SLVL_BY_KEY[ab.key];
  }
}

// ── DB-AS-SOURCE-OF-TRUTH (Phase 3) ──────────────────────────────────────────
// The kit DATA above is now codified in the content DB (kit_abilities) and
// codegen'd into kits.generated.js by scripts/gen-kits.js. At runtime the
// GENERATED file WINS — the hand-coded KITS above remains only as a fallback for
// if the generated file is ever missing. To change a spell/kit: edit the DB →
// regenerate kits.generated.js → commit it. (Don't hand-edit the block above.)
const _bloodragerKit = KITS.bloodrager;   // capture the (img-processed) hand-coded kit before the override swaps KITS
const _gunslingerKit = KITS.gunslinger;   // v3.37.172: same insurance for the gunslinger (the deeds inject after the override)
const _magusSpellstrikes = ((KITS.magus && KITS.magus.abilities) || []).filter(a => a.effect === 'spellstrike');   // v3.35.0: capture the CLEAN 5-strike list before the override (the generated kit still has the old 8)
try {
  const _gen = require('./kits.generated');
  if (_gen && Object.keys(_gen).length) KITS = _gen;
} catch (_) { /* no generated file — keep the hand-coded fallback */ }

// BLOODRAGER isn't in the content DB yet (kit_abilities), so the generated file
// omits it — re-attach the hand-coded kit AFTER the override (same pattern as
// Olbryn's storm spec below). TODO: migrate into kit_abilities on the next regen.
if (_bloodragerKit && !KITS.bloodrager) KITS.bloodrager = _bloodragerKit;
if (_gunslingerKit && !KITS.gunslinger) KITS.gunslinger = _gunslingerKit;   // v3.37.172

// MANEUVERS re-injection (v3.37.96, Tobias's fighter-type ruling): the generated
// kits carry maneuvers only for the classes that had them at generation time —
// ranger's were missing entirely. Idempotent re-run against the LIVE KITS object.
_injectManeuvers();

// MAGUS spellstrike rework (v3.35.0): the generated kit still carries the OLD 8-shot
// "SS …" list. Swap in the clean hand-coded 5 (Shocking Grasp / Frigid / Vampiric /
// Forceful / Polar Ray) — metamagic auto-applies via _mmForCast, and _abilitiesFor
// names them "Imbued Shot: …" (bow) / "Spell Strike: …" (melee). Post-override so it
// survives regeneration. TODO: migrate into kit_abilities on the next DB regen.
if (KITS.magus && Array.isArray(KITS.magus.abilities) && _magusSpellstrikes.length) {
  KITS.magus.abilities = KITS.magus.abilities.filter(a => a.effect !== 'spellstrike').concat(_magusSpellstrikes);
}

// ── SWASHBUCKLER + ROGUE round-to-round options (Tobias: "too few choices") ──
// Injected AFTER the generated-kit override (so it survives regeneration, like the magus/
// Olbryn re-attachments above). The two finesse skirmishers each had ONE active button
// (swashbuckler=Disarm, rogue=Feint). Both now also get FEINT (bluff a foe flat-footed → a
// free strike; the swashbuckler's Precise Strike / the rogue's Sneak Attack then lands on a
// Dex-denied target) and FIGHT DEFENSIVELY (a free −4-to-hit / +2-AC footwork toggle). Reuses
// existing effect handlers (feint, buff/fightdefensively) — no new mechanics. Skips anything a
// class already owns (rogue keeps its Feint). TODO: migrate into kit_abilities on the next regen.
const _FEINT_MV = { key: 'feint', name: 'Feint', icon: '🎭', cost: 'free', effect: 'feint', target: 'enemy', desc: 'Bluff a foe FLAT-FOOTED (an opposed check) — on a success it loses its Dex to AC and your next strike lands for FREE. A duelist opens a gap; a rogue turns it into a Sneak Attack.' };
for (const _ck of ['swashbuckler', 'rogue']) {
  const _k = KITS[_ck]; if (!_k || !Array.isArray(_k.abilities)) continue;
  const _have = new Set(_k.abilities.map(a => a.key));
  for (const _mv of [_FEINT_MV, _FIGHT_DEF]) {
    if (!_have.has(_mv.key)) _k.abilities.push({ ..._mv });
  }
}

// ── SEE INVISIBILITY + INVISIBILITY PURGE (2026-07-14) ─────────────────────────────
// Counters to enemy invisibility (Josh/Tobias). They ARE in the SPELL registry + the
// hand-coded fallback above, but the content DB doesn't carry them yet — so inject AFTER
// the generated-kit override, exactly like the magus/rogue/Olbryn re-attachments. The
// guard makes it IDEMPOTENT: it skips a class that already has the spell, so it silently
// no-ops the moment the DB regen picks them up. See Invisibility (2nd) beats the invisible
// concealment miss but NOT mirror image; Invisibility Purge (3rd) reveals the whole room.
// TODO: migrate into kit_abilities on the next DB regen, then delete this block.
const _injectKitSpell = (cls, entry) => {
  const _k = KITS[cls];
  if (!_k || !Array.isArray(_k.abilities) || _k.abilities.some(a => a.key === entry.key)) return;
  _k.abilities.push(entry);
};
_injectKitSpell('wizard',     preparedSpell(SPELL.seeinvisibility, 3));
_injectKitSpell('magus',      preparedSpell(SPELL.seeinvisibility, 4));
_injectKitSpell('sorcerer',   spontaneousSpell(SPELL.seeinvisibility, 4));
_injectKitSpell('inquisitor', spontaneousSpell(SPELL.seeinvisibility, 4));
_injectKitSpell('bard',       spontaneousSpell(SPELL.seeinvisibility, 7));
// THEURGE AT-WILL = the caster cantrip (v3.37.92 — run dapper-marmot: Celeb, a
// 64-HP full caster, spent rounds 6-8 WHIFFING melee at an AC-31 boss because his
// at-will was the cleric's hammer swing. A dual-school archmage throws rays: the
// wizard's at-will cantrip (ranged TOUCH — hits the witch on a ~3+) replaces it.
// KITS.theurge doesn't exist (Celeb's ability list is built by theurgeKit() in the
// dungeon layer; kitFor('theurge') fell back to the DEFAULT weapon kit — hence the
// hammer). Give the theurge a real kit entry whose at-will is the caster cantrip.
if (!KITS.theurge) KITS.theurge = { atwill: KITS.wizard.atwill, note: 'Dual-school theurge — spells via his curated arcane+divine book.', abilities: [] };
else if (KITS.wizard && KITS.wizard.atwill) KITS.theurge.atwill = KITS.wizard.atwill;
_injectKitSpell('cleric',     preparedSpell(SPELL.invisibilitypurge, 5));
_injectKitSpell('inquisitor', spontaneousSpell(SPELL.invisibilitypurge, 7));
// Freedom of Movement (4th-level divine) — Josh 2026-07-22, run lucky-puffin: "I don't
// even think I've seen freedom of movement anywhere on spell lists." He was right — it
// existed only as the Liberation domain's auto pool. Now castable: cleric (prepared,
// 4th-level prayers at L7) + inquisitor (spontaneous, 4th-level at L10). The theurge
// inherits the cleric list automatically.
_injectKitSpell('cleric',     preparedSpell(SPELL.freedommove, 7));
_injectKitSpell('inquisitor', spontaneousSpell(SPELL.freedommove, 10));
// ── SPELL-ADAPTATION BATCH 1 (v3.37.85) — class lists straight from the content
//    DB (CRB PZO1110 + UM PZO1117); minLevel = when that class reaches the slot
//    level (full prepared: 2×slvl−1; sorcerer: 2×slvl; bard/inquisitor 6-level:
//    1/4/7/10/13). The theurge inherits the cleric list automatically. ──
_injectKitSpell('cleric',     preparedSpell(SPELL.doom, 1));
_injectKitSpell('inquisitor', spontaneousSpell(SPELL.doom, 1));
_injectKitSpell('wizard',     preparedSpell(SPELL.rayenfeeble, 1));
_injectKitSpell('sorcerer',   spontaneousSpell(SPELL.rayenfeeble, 2));
_injectKitSpell('wizard',     preparedSpell(SPELL.enlargeperson, 1));
_injectKitSpell('sorcerer',   spontaneousSpell(SPELL.enlargeperson, 2));
_injectKitSpell('wizard',     preparedSpell(SPELL.blindness, 3));
_injectKitSpell('sorcerer',   spontaneousSpell(SPELL.blindness, 4));
_injectKitSpell('bard',       spontaneousSpell(SPELL.blindness, 4));
_injectKitSpell('cleric',     preparedSpell({ ...SPELL.blindness, slvl: 3 }, 5));   // cleric gets it a level later (PF1)
_injectKitSpell('wizard',     preparedSpell(SPELL.dazemonster, 3));
_injectKitSpell('sorcerer',   spontaneousSpell(SPELL.dazemonster, 4));
_injectKitSpell('bard',       spontaneousSpell(SPELL.dazemonster, 4));
_injectKitSpell('wizard',     preparedSpell(SPELL.falselife, 3));
_injectKitSpell('sorcerer',   spontaneousSpell(SPELL.falselife, 4));
_injectKitSpell('druid',      preparedSpell(SPELL.flameblade, 3));
_injectKitSpell('wizard',     preparedSpell(SPELL.stinkingcloud, 5));
_injectKitSpell('sorcerer',   spontaneousSpell(SPELL.stinkingcloud, 6));
_injectKitSpell('cleric',     preparedSpell(SPELL.magicvestment, 5));
_injectKitSpell('inquisitor', spontaneousSpell(SPELL.magicvestment, 7));
_injectKitSpell('druid',      preparedSpell(SPELL.sleetstorm, 5));
_injectKitSpell('wizard',     preparedSpell(SPELL.sleetstorm, 5));
_injectKitSpell('wizard',     preparedSpell(SPELL.forcepunch, 5));
_injectKitSpell('magus',      preparedSpell(SPELL.forcepunch, 7));   // UM magus 3rd-level
_injectKitSpell('cleric',     preparedSpell({ ...SPELL.airwalk, slvl: 4 }, 7));
_injectKitSpell('druid',      preparedSpell({ ...SPELL.airwalk, slvl: 4 }, 7));
_injectKitSpell('cleric',     preparedSpell({ ...SPELL.divinepower, slvl: 4 }, 7));
_injectKitSpell('inquisitor', spontaneousSpell({ ...SPELL.divinepower, slvl: 4 }, 10));
_injectKitSpell('druid',      preparedSpell(SPELL.icestorm, 7));
_injectKitSpell('wizard',     preparedSpell(SPELL.icestorm, 7));
_injectKitSpell('sorcerer',   spontaneousSpell(SPELL.icestorm, 8));
_injectKitSpell('bard',       spontaneousSpell(SPELL.shout, 10));
_injectKitSpell('wizard',     preparedSpell(SPELL.shout, 7));
_injectKitSpell('sorcerer',   spontaneousSpell(SPELL.shout, 8));
_injectKitSpell('cleric',     preparedSpell({ ...SPELL.unholyblight, slvl: 4 }, 7));
_injectKitSpell('inquisitor', spontaneousSpell({ ...SPELL.unholyblight, slvl: 4 }, 10));
_injectKitSpell('druid',      preparedSpell({ ...SPELL.callstorm, slvl: 5 }, 9));
_injectKitSpell('cleric',     preparedSpell({ ...SPELL.righteousmight, slvl: 5 }, 9));
// TRUE SEEING for the divine casters (v3.37.119, Josh: 'my cleric could
// theoretically prepare True Seeing... the only way to defeat mirror image'):
// divine True Seeing is a 5TH-level spell (cleric 9; arcane keeps it at 6th).
// The engine already pierces images/displacement/invisibility off ab.trueSeeing.
_injectKitSpell('cleric', preparedSpell({ ...SPELL.trueseeing, slvl: 5 }, 9));
_injectKitSpell('oracle', spontaneousSpell({ ...SPELL.trueseeing, slvl: 5 }, 9));
// v3.37.122: the ARCANE book had it only on paper — the wizard spellbook SOURCE
// lists True Seeing but the baked kit predates it, so wizards/sorcerers had NO
// True Seeing at all (the magus alone carried a baked copy). Arcane keeps it at
// 6th (wizard 11 = 2×6−1; sorcerer 12 = 2×6 per the v3.37.85 convention).
_injectKitSpell('wizard',   preparedSpell(SPELL.trueseeing, 11));
_injectKitSpell('sorcerer', spontaneousSpell(SPELL.trueseeing, 12));
// ── HIGH-LEVEL EXPANSION injections (v3.37.124, Toby). minLevels follow the
//    house convention: full prepared 2×slvl−1, sorcerer 2×slvl, bard 6-level
//    (1/4/7/10/13/16). The theurge inherits the cleric list automatically. ──
_injectKitSpell('wizard',   preparedSpell(SPELL.holdmonster, 9));
_injectKitSpell('sorcerer', spontaneousSpell(SPELL.holdmonster, 10));
_injectKitSpell('bard',     spontaneousSpell({ ...SPELL.holdmonster, slvl: 4 }, 10));
_injectKitSpell('wizard',   preparedSpell(SPELL.fleshtostone, 11));
_injectKitSpell('sorcerer', spontaneousSpell(SPELL.fleshtostone, 12));
_injectKitSpell('wizard',   preparedSpell(SPELL.undeathtodeath, 11));
_injectKitSpell('sorcerer', spontaneousSpell(SPELL.undeathtodeath, 12));
_injectKitSpell('cleric',   preparedSpell(SPELL.undeathtodeath, 11));
_injectKitSpell('oracle',   spontaneousSpell(SPELL.undeathtodeath, 11));
_injectKitSpell('wizard',   preparedSpell(SPELL.massholdperson, 13));
_injectKitSpell('sorcerer', spontaneousSpell(SPELL.massholdperson, 14));
_injectKitSpell('wizard',   preparedSpell(SPELL.firebrand, 13));
_injectKitSpell('sorcerer', spontaneousSpell(SPELL.firebrand, 14));
_injectKitSpell('wizard',   preparedSpell(SPELL.pwblind, 13));
_injectKitSpell('sorcerer', spontaneousSpell(SPELL.pwblind, 14));
_injectKitSpell('wizard',   preparedSpell(SPELL.mindblank, 15));
_injectKitSpell('sorcerer', spontaneousSpell(SPELL.mindblank, 16));
_injectKitSpell('wizard',   preparedSpell(SPELL.maze, 15));
_injectKitSpell('sorcerer', spontaneousSpell(SPELL.maze, 16));
_injectKitSpell('wizard',   preparedSpell(SPELL.pwstun, 15));
_injectKitSpell('sorcerer', spontaneousSpell(SPELL.pwstun, 16));
_injectKitSpell('wizard',   preparedSpell(SPELL.massholdmonster, 17));
_injectKitSpell('sorcerer', spontaneousSpell(SPELL.massholdmonster, 18));
_injectKitSpell('wizard',   preparedSpell(SPELL.pwkill, 17));
_injectKitSpell('sorcerer', spontaneousSpell(SPELL.pwkill, 18));
_injectKitSpell('wizard',   preparedSpell(SPELL.foresight, 17));
_injectKitSpell('sorcerer', spontaneousSpell(SPELL.foresight, 18));
_injectKitSpell('druid',    preparedSpell(SPELL.foresight, 17));
_injectKitSpell('cleric',   preparedSpell(SPELL.masscurelight, 9));
_injectKitSpell('oracle',   spontaneousSpell(SPELL.masscurelight, 9));
_injectKitSpell('druid',    preparedSpell({ ...SPELL.masscurelight, slvl: 6 }, 11));
_injectKitSpell('bard',     spontaneousSpell({ ...SPELL.masscurelight, slvl: 5 }, 13));
_injectKitSpell('cleric',   preparedSpell(SPELL.chainsoflight, 11));
_injectKitSpell('oracle',   spontaneousSpell(SPELL.chainsoflight, 11));
_injectKitSpell('cleric',   preparedSpell(SPELL.masscuremoderate, 11));
_injectKitSpell('oracle',   spontaneousSpell(SPELL.masscuremoderate, 11));
_injectKitSpell('cleric',   preparedSpell(SPELL.destruction, 13));
_injectKitSpell('oracle',   spontaneousSpell(SPELL.destruction, 13));
_injectKitSpell('cleric',   preparedSpell(SPELL.masscureserious, 13));
_injectKitSpell('oracle',   spontaneousSpell(SPELL.masscureserious, 13));
_injectKitSpell('cleric',   preparedSpell(SPELL.masscurecritical, 15));
_injectKitSpell('oracle',   spontaneousSpell(SPELL.masscurecritical, 15));
_injectKitSpell('cleric',   preparedSpell(SPELL.plaguestorm, 11));
_injectKitSpell('oracle',   spontaneousSpell(SPELL.plaguestorm, 11));
_injectKitSpell('druid',    preparedSpell(SPELL.plaguestorm, 11));
_injectKitSpell('druid',    preparedSpell(SPELL.sunbeam, 13));
_injectKitSpell('bard',     spontaneousSpell(SPELL.irresistibledance, 16));
_injectKitSpell('druid',    preparedSpell({ ...SPELL.fingerofdeath, slvl: 8 }, 15));   // PF1: Finger of Death is DRUID 8
// ── v3.37.125 injections: the capstones + the summon ladder ──
_injectKitSpell('wizard',   preparedSpell(SPELL.timestop, 17));
_injectKitSpell('sorcerer', spontaneousSpell(SPELL.timestop, 18));
_injectKitSpell('wizard',   preparedSpell(SPELL.wish, 17));
_injectKitSpell('sorcerer', spontaneousSpell(SPELL.wish, 18));
_injectKitSpell('cleric',   preparedSpell(SPELL.miracle, 17));
_injectKitSpell('oracle',   spontaneousSpell(SPELL.miracle, 17));
_injectKitSpell('wizard',   preparedSpell(SPELL.summonmonster4, 7));
_injectKitSpell('sorcerer', spontaneousSpell(SPELL.summonmonster4, 8));
_injectKitSpell('cleric',   preparedSpell(SPELL.summonmonster4, 7));
_injectKitSpell('oracle',   spontaneousSpell(SPELL.summonmonster4, 7));
_injectKitSpell('wizard',   preparedSpell(SPELL.summonmonster6, 11));
_injectKitSpell('sorcerer', spontaneousSpell(SPELL.summonmonster6, 12));
_injectKitSpell('cleric',   preparedSpell(SPELL.summonmonster6, 11));
_injectKitSpell('oracle',   spontaneousSpell(SPELL.summonmonster6, 11));
_injectKitSpell('wizard',   preparedSpell(SPELL.summonmonster8, 15));
_injectKitSpell('sorcerer', spontaneousSpell(SPELL.summonmonster8, 16));
_injectKitSpell('cleric',   preparedSpell(SPELL.summonmonster8, 15));
_injectKitSpell('oracle',   spontaneousSpell(SPELL.summonmonster8, 15));
_injectKitSpell('druid',    preparedSpell(SPELL.summonnature4, 7));
_injectKitSpell('druid',    preparedSpell(SPELL.summonnature6, 11));
_injectKitSpell('druid',    preparedSpell(SPELL.summonnature8, 15));
// ── CRB PARITY BATCH 1 injections (v3.37.129): control & anti-caster ──
const _MIST = { ...SPELL.darkness, key: 'obscuringmist', name: 'Obscuring Mist', icon: '🌫️', slvl: 1, desc: 'A bank of fog swallows the enemy line — shrouded foes stumble blindly (losing turns, your blows landing easier) until it disperses. Rides the magical-darkness rules.' };
_injectKitSpell('cleric',   preparedSpell(_MIST, 1));
_injectKitSpell('druid',    preparedSpell(_MIST, 1));
_injectKitSpell('wizard',   preparedSpell(_MIST, 1));
_injectKitSpell('sorcerer', spontaneousSpell(_MIST, 2));
_injectKitSpell('cleric',   preparedSpell(SPELL.silence, 3));
_injectKitSpell('oracle',   spontaneousSpell(SPELL.silence, 3));
_injectKitSpell('bard',     spontaneousSpell(SPELL.silence, 4));
_injectKitSpell('wizard',   preparedSpell(SPELL.rayofexhaustion, 5));
_injectKitSpell('sorcerer', spontaneousSpell(SPELL.rayofexhaustion, 6));
// THE FATIGUE TIERS (v3.37.145): Waves of Fatigue (CRB 5th) joins the arcane lists, and
// every generated kit copy of the exhaustion spells takes the PF1 tier text + the Ray's
// Fortitude-partial flag (kits.generated bakes descs — normalize post-override).
_injectKitSpell('wizard',   preparedSpell(SPELL.wavesfatigue, 9));
_injectKitSpell('sorcerer', spontaneousSpell(SPELL.wavesfatigue, 10));
for (const _k of Object.values(KITS)) for (const _a of _k.abilities) if (_a.key === 'waveexhaustion' || _a.key === 'rayofexhaustion') { _a.desc = SPELL[_a.key].desc; if (_a.key === 'rayofexhaustion') _a.fortPartial = true; }
// CRB BATCH 2 — WALLS & ZONES (v3.37.146): the PF1 lists — Web (wiz/sorc 2); Wall of Fire
// (wiz/sorc 4, druid 5); Wall of Ice, Solid Fog (wiz/sorc 4); Wall of Force (wiz/sorc 5).
_injectKitSpell('wizard',   preparedSpell(SPELL.web, 3));
_injectKitSpell('sorcerer', spontaneousSpell(SPELL.web, 4));
_injectKitSpell('wizard',   preparedSpell(SPELL.wallfire, 7));
_injectKitSpell('sorcerer', spontaneousSpell(SPELL.wallfire, 8));
_injectKitSpell('druid',    preparedSpell({ ...SPELL.wallfire, slvl: 5 }, 9));
_injectKitSpell('wizard',   preparedSpell(SPELL.wallice, 7));
_injectKitSpell('sorcerer', spontaneousSpell(SPELL.wallice, 8));
_injectKitSpell('wizard',   preparedSpell(SPELL.solidfog, 7));
_injectKitSpell('sorcerer', spontaneousSpell(SPELL.solidfog, 8));
_injectKitSpell('wizard',   preparedSpell(SPELL.wallforce, 9));
_injectKitSpell('sorcerer', spontaneousSpell(SPELL.wallforce, 10));
// GREATER DISPEL MAGIC ON THE LISTS (v3.37.148 — Josh: 'it's a wizard sorcerer and cleric spell,
// not just druid'): PF1 — Clr 6, Sor/Wiz 6, Brd 5 (the inquisitor already carries it).
_injectKitSpell('cleric',   preparedSpell(SPELL.dispelmagicgreater, 11));
_injectKitSpell('wizard',   preparedSpell(SPELL.dispelmagicgreater, 11));
_injectKitSpell('sorcerer', spontaneousSpell(SPELL.dispelmagicgreater, 12));
_injectKitSpell('bard',     spontaneousSpell({ ...SPELL.dispelmagicgreater, slvl: 5 }, 13));
// THE PF1 LIST AUDIT (v3.37.149 — Josh: 'go through all of your spells and look up their
// descriptions and see what classes they are available to'): every SPELL was walked against
// the CRB class lists; these are the entries that were missing. Home additions beyond the
// book (druid Chain Lightning, wizard Slay Living, oracle Fireball) were left in place.
_injectKitSpell('wizard',   preparedSpell(SPELL.burninghands, 1));
_injectKitSpell('wizard',   preparedSpell(SPELL.charmperson, 1));
_injectKitSpell('wizard',   preparedSpell(SPELL.catsgrace, 3));
_injectKitSpell('wizard',   preparedSpell(SPELL.gustofwind, 3));
_injectKitSpell('wizard',   preparedSpell({ ...SPELL.displacement, slvl: 3 }, 5));
_injectKitSpell('wizard',   preparedSpell({ ...SPELL.greatermagicweapon, slvl: 3 }, 5));
_injectKitSpell('wizard',   preparedSpell(SPELL.fireshield, 7));
_injectKitSpell('wizard',   preparedSpell(SPELL.dominateperson, 9));
_injectKitSpell('wizard',   preparedSpell({ ...SPELL.heroismgreater, slvl: 6 }, 11));
_injectKitSpell('wizard',   preparedSpell({ ...SPELL.banishment, slvl: 7 }, 13));
_injectKitSpell('sorcerer', spontaneousSpell(SPELL.charmperson, 2));
_injectKitSpell('sorcerer', spontaneousSpell(SPELL.chilltouch, 2));
_injectKitSpell('sorcerer', spontaneousSpell(SPELL.grease, 2));
_injectKitSpell('sorcerer', spontaneousSpell(SPELL.invisibility, 4));
_injectKitSpell('sorcerer', spontaneousSpell({ ...SPELL.displacement, slvl: 3 }, 6));
_injectKitSpell('sorcerer', spontaneousSpell({ ...SPELL.greatermagicweapon, slvl: 3 }, 6));
_injectKitSpell('sorcerer', spontaneousSpell(SPELL.sleetstorm, 6));
_injectKitSpell('sorcerer', spontaneousSpell(SPELL.enervation, 8));
_injectKitSpell('sorcerer', spontaneousSpell(SPELL.fireshield, 8));
_injectKitSpell('sorcerer', spontaneousSpell(SPELL.dominateperson, 10));
_injectKitSpell('sorcerer', spontaneousSpell({ ...SPELL.heroismgreater, slvl: 6 }, 12));
_injectKitSpell('sorcerer', spontaneousSpell({ ...SPELL.banishment, slvl: 7 }, 14));
_injectKitSpell('cleric',   preparedSpell(SPELL.darkness, 3));
_injectKitSpell('cleric',   preparedSpell({ ...SPELL.banishment, slvl: 6 }, 11));
_injectKitSpell('cleric',   preparedSpell(SPELL.stormofvengeance, 17));
_injectKitSpell('oracle',   spontaneousSpell(SPELL.darkness, 4));
_injectKitSpell('oracle',   spontaneousSpell({ ...SPELL.banishment, slvl: 6 }, 12));
_injectKitSpell('oracle',   spontaneousSpell(SPELL.stormofvengeance, 18));
_injectKitSpell('druid',    preparedSpell(SPELL.gustofwind, 3));
_injectKitSpell('druid',    preparedSpell({ ...SPELL.flamestrike, slvl: 4 }, 7));
_injectKitSpell('druid',    preparedSpell({ ...SPELL.stoneskin, slvl: 5 }, 9));
_injectKitSpell('druid',    preparedSpell({ ...SPELL.healspell, slvl: 7 }, 13));
_injectKitSpell('bard',     spontaneousSpell(SPELL.darkness, 4));
_injectKitSpell('bard',     spontaneousSpell(SPELL.invisibility, 4));
_injectKitSpell('bard',     spontaneousSpell(SPELL.dimensiondoor, 10));
_injectKitSpell('bard',     spontaneousSpell(SPELL.freedommove, 10));
_injectKitSpell('bard',     spontaneousSpell(SPELL.invisgreater, 10));
// CRB BATCH 3 — FEAR & THE MIND (v3.37.153): Cause Fear (Brd/Clr/Sor/Wiz 1), Scare (Brd/Sor/Wiz 2),
// Fear (Brd 3, Sor/Wiz 4), Confusion (Brd 3, Sor/Wiz 4), Feeblemind (Sor/Wiz 5).
_injectKitSpell('bard',     spontaneousSpell(SPELL.causefear, 1));
_injectKitSpell('cleric',   preparedSpell(SPELL.causefear, 1));
_injectKitSpell('oracle',   spontaneousSpell(SPELL.causefear, 2));
_injectKitSpell('wizard',   preparedSpell(SPELL.causefear, 1));
_injectKitSpell('sorcerer', spontaneousSpell(SPELL.causefear, 2));
_injectKitSpell('bard',     spontaneousSpell(SPELL.scare, 4));
_injectKitSpell('wizard',   preparedSpell(SPELL.scare, 3));
_injectKitSpell('sorcerer', spontaneousSpell(SPELL.scare, 4));
_injectKitSpell('bard',     spontaneousSpell({ ...SPELL.fear, slvl: 3 }, 7));
_injectKitSpell('wizard',   preparedSpell(SPELL.fear, 7));
_injectKitSpell('sorcerer', spontaneousSpell(SPELL.fear, 8));
_injectKitSpell('bard',     spontaneousSpell({ ...SPELL.confusion, slvl: 3 }, 7));
_injectKitSpell('wizard',   preparedSpell(SPELL.confusion, 7));
_injectKitSpell('sorcerer', spontaneousSpell(SPELL.confusion, 8));
_injectKitSpell('wizard',   preparedSpell(SPELL.feeblemind, 9));
_injectKitSpell('sorcerer', spontaneousSpell(SPELL.feeblemind, 10));
// CRB BATCH 4 — DIVINE STAPLES (v3.37.154): Deeper Darkness (Clr/Sor/Wiz 3), Daylight (Brd/Clr/Drd/
// Sor/Wiz 3), Remove Blindness/Deafness (Clr 3, Pal 3), Remove Paralysis owed to the paladin (Pal 2),
// Harm (Clr 6). Neutralize Poison is deferred — the engine has no poison condition to cure.
_injectKitSpell('cleric',   preparedSpell(SPELL.deeperdarkness, 5));
_injectKitSpell('oracle',   spontaneousSpell(SPELL.deeperdarkness, 6));
_injectKitSpell('wizard',   preparedSpell(SPELL.deeperdarkness, 5));
_injectKitSpell('sorcerer', spontaneousSpell(SPELL.deeperdarkness, 6));
_injectKitSpell('bard',     spontaneousSpell(SPELL.daylight, 7));
_injectKitSpell('cleric',   preparedSpell(SPELL.daylight, 5));
_injectKitSpell('oracle',   spontaneousSpell(SPELL.daylight, 6));
_injectKitSpell('druid',    preparedSpell(SPELL.daylight, 5));
_injectKitSpell('wizard',   preparedSpell(SPELL.daylight, 5));
_injectKitSpell('sorcerer', spontaneousSpell(SPELL.daylight, 6));
_injectKitSpell('cleric',   preparedSpell(SPELL.removeblindness, 5));
_injectKitSpell('oracle',   spontaneousSpell(SPELL.removeblindness, 6));
_injectKitSpell('paladin',  preparedSpell(SPELL.removeblindness, 10));
_injectKitSpell('cleric',   preparedSpell(SPELL.removeparalysis, 3));    // Clr 2 — the old kit literal was baked over by kits.generated (v3.37.154 audit)
_injectKitSpell('oracle',   spontaneousSpell(SPELL.removeparalysis, 4));
_injectKitSpell('paladin',  preparedSpell(SPELL.removeparalysis, 7));    // Pal 2
_injectKitSpell('cleric',   preparedSpell(SPELL.harm, 11));
_injectKitSpell('oracle',   spontaneousSpell(SPELL.harm, 12));
// (end batch 4)
// CRB BATCH 5 — CONDITION REMOVAL & WARDS (v3.37.155): Remove Curse (Brd 3/Clr 3/Pal 3/Sor-Wiz 4),
// Remove Fear (Brd 1/Clr 1), Spell Resistance (Clr 5), Lesser Globe of Invulnerability (Sor/Wiz 4),
// Globe of Invulnerability (Sor/Wiz 6), Death Ward (Clr 4/Drd 5/Pal 4). Restoration and Lesser
// Restoration are deferred — heroes have no fatigue, ability damage or negative levels to cure.
_injectKitSpell('bard',     spontaneousSpell(SPELL.removecurse, 7));
_injectKitSpell('cleric',   preparedSpell(SPELL.removecurse, 5));
_injectKitSpell('oracle',   spontaneousSpell(SPELL.removecurse, 6));
_injectKitSpell('paladin',  preparedSpell(SPELL.removecurse, 10));
_injectKitSpell('wizard',   preparedSpell(SPELL.removecurse, 7));
_injectKitSpell('sorcerer', spontaneousSpell(SPELL.removecurse, 8));
_injectKitSpell('bard',     spontaneousSpell(SPELL.removefear, 1));
_injectKitSpell('cleric',   preparedSpell(SPELL.removefear, 1));
_injectKitSpell('oracle',   spontaneousSpell(SPELL.removefear, 1));
_injectKitSpell('cleric',   preparedSpell(SPELL.spellresistance, 9));
_injectKitSpell('oracle',   spontaneousSpell(SPELL.spellresistance, 10));
_injectKitSpell('wizard',   preparedSpell(SPELL.globelesser, 7));
_injectKitSpell('sorcerer', spontaneousSpell(SPELL.globelesser, 8));
_injectKitSpell('wizard',   preparedSpell(SPELL.globeofinvuln, 11));
_injectKitSpell('sorcerer', spontaneousSpell(SPELL.globeofinvuln, 12));
_injectKitSpell('cleric',   preparedSpell(SPELL.deathward, 7));
_injectKitSpell('oracle',   spontaneousSpell(SPELL.deathward, 8));
_injectKitSpell('druid',    preparedSpell(SPELL.deathward, 9));
_injectKitSpell('paladin',  preparedSpell(SPELL.deathward, 13));
// (end batch 5)
// CRB BATCH 6 — CLOUDS & PHANTASMS (v3.37.156): Acid Fog (Sor/Wiz 6), Incendiary Cloud (Sor/Wiz 8),
// Phantasmal Killer (Sor/Wiz 4), Weird (Sor/Wiz 9), Contagion (Clr 3/Drd 3/Sor-Wiz 4).
_injectKitSpell('wizard',   preparedSpell(SPELL.acidfog, 11));
_injectKitSpell('sorcerer', spontaneousSpell(SPELL.acidfog, 12));
_injectKitSpell('wizard',   preparedSpell(SPELL.incendiarycloud, 15));
_injectKitSpell('sorcerer', spontaneousSpell(SPELL.incendiarycloud, 16));
_injectKitSpell('wizard',   preparedSpell(SPELL.phantasmalkiller, 7));
_injectKitSpell('sorcerer', spontaneousSpell(SPELL.phantasmalkiller, 8));
_injectKitSpell('wizard',   preparedSpell(SPELL.weird, 17));
_injectKitSpell('sorcerer', spontaneousSpell(SPELL.weird, 18));
_injectKitSpell('cleric',   preparedSpell(SPELL.contagion, 5));
_injectKitSpell('oracle',   spontaneousSpell(SPELL.contagion, 6));
_injectKitSpell('druid',    preparedSpell(SPELL.contagion, 5));
_injectKitSpell('wizard',   preparedSpell({ ...SPELL.contagion, slvl: 4 }, 7));    // PF1: Contagion is Sor/Wiz 4
_injectKitSpell('sorcerer', spontaneousSpell({ ...SPELL.contagion, slvl: 4 }, 8));
// (end batch 6)
// CRB BATCH 7 — THE SUMMON LADDER (v3.37.157): Summon Monster I/II/III/V/VII/IX (Brd 1-6, Clr/Orc/Sor/
// Wiz 1-9) and Summon Nature's Ally I/II/III/V/VII/IX (Drd 1-9, Rgr 1-4). Pool data only — the
// bestiary's own beasts, celestial-touched or wild (v3.37.125). SM IV/VI/VIII gain an archon/azata/angel.
const _SM = (n) => SPELL['summonmonster' + n], _SN = (n) => SPELL['summonnature' + n];
for (const [n, wl, sl, cl, ol] of [[1, 1, 1, 1, 1], [2, 3, 4, 3, 4], [3, 5, 6, 5, 6], [5, 9, 10, 9, 10], [7, 13, 14, 13, 14], [9, 17, 18, 17, 18]]) {
  _injectKitSpell('wizard',   preparedSpell(_SM(n), wl));
  _injectKitSpell('sorcerer', spontaneousSpell(_SM(n), sl));
  _injectKitSpell('cleric',   preparedSpell(_SM(n), cl));
  _injectKitSpell('oracle',   spontaneousSpell(_SM(n), ol));
  _injectKitSpell('druid',    preparedSpell(_SN(n), wl));
}
for (const [n, l] of [[1, 1], [2, 4], [3, 7], [4, 10], [5, 13], [6, 16]]) _injectKitSpell('bard', spontaneousSpell(_SM(n), l));   // PF1: the bard's ladder stops at VI
for (const [n, l] of [[1, 4], [2, 7], [3, 10], [4, 13]]) _injectKitSpell('ranger', preparedSpell(_SN(n), l));               // PF1: the ranger's stops at IV
// (end batch 7)
// CRB BATCH 8 — TRICKS & SAVE-OR-SUFFER (v3.37.158): Blink (Brd/Sor/Wiz 3), Repulsion (Clr 7, Sor/Wiz 6),
// Insanity (Sor/Wiz 7), Baleful Polymorph (Drd 5, Sor/Wiz 5). Deferred with reasons in the ledger:
// Gaseous Form, Spider Climb, Dimensional Anchor.
_injectKitSpell('bard',     spontaneousSpell(SPELL.blinkspell, 7));
_injectKitSpell('wizard',   preparedSpell(SPELL.blinkspell, 5));
_injectKitSpell('sorcerer', spontaneousSpell(SPELL.blinkspell, 6));
_injectKitSpell('cleric',   preparedSpell({ ...SPELL.repulsion, slvl: 7 }, 13));    // PF1: Repulsion is CLERIC 7
_injectKitSpell('oracle',   spontaneousSpell({ ...SPELL.repulsion, slvl: 7 }, 14));
_injectKitSpell('wizard',   preparedSpell(SPELL.repulsion, 11));
_injectKitSpell('sorcerer', spontaneousSpell(SPELL.repulsion, 12));
_injectKitSpell('wizard',   preparedSpell(SPELL.insanity, 13));
_injectKitSpell('sorcerer', spontaneousSpell(SPELL.insanity, 14));
_injectKitSpell('druid',    preparedSpell(SPELL.balefulpolymorph, 9));
_injectKitSpell('wizard',   preparedSpell(SPELL.balefulpolymorph, 9));
_injectKitSpell('sorcerer', spontaneousSpell(SPELL.balefulpolymorph, 10));
// (end batch 8)
// CRB BATCH 9 — CAGES & WORDS (v3.37.159): Forcecage (Sor/Wiz 7), Holy Word / Blasphemy / Dictum /
// Word of Chaos (Clr 7), Earthquake (Clr 8, Drd 8). Binding and the Symbol family are 🚫 in the ledger.
_injectKitSpell('wizard',   preparedSpell(SPELL.forcecage, 13));
_injectKitSpell('sorcerer', spontaneousSpell(SPELL.forcecage, 14));
for (const _w of ['holyword', 'blasphemy', 'dictum', 'wordofchaos']) { _injectKitSpell('cleric', preparedSpell(SPELL[_w], 13)); _injectKitSpell('oracle', spontaneousSpell(SPELL[_w], 14)); }
_injectKitSpell('cleric',   preparedSpell(SPELL.earthquake, 15));
_injectKitSpell('oracle',   spontaneousSpell(SPELL.earthquake, 16));
_injectKitSpell('druid',    preparedSpell(SPELL.earthquake, 15));
// (end batch 9)
// CRB BATCH 10 — CLONES & STAPLES (v3.37.160): the Inflict line (Clr 1-4, Mass 5-8), Magic Weapon (Clr/
// Pal/Sor-Wiz 1), Greater Magic Fang (Drd/Rgr 3), Charm Monster (Brd 3, Sor/Wiz 4), Mass Charm Monster
// (Sor/Wiz 8), Deep Slumber (Brd/Sor-Wiz 3), Suggestion (Brd 2, Sor/Wiz 3), Dismissal (Clr 4, Sor/Wiz 5),
// Greater Command (Clr 5), Lesser Confusion (Brd 1), Greater Shout (Brd 6, Sor/Wiz 8), True Resurrection
// (Clr 9), Regenerate (Clr 7, Drd 9), Fog Cloud (Drd/Sor-Wiz 2), Faerie Fire (Drd 1), Hypnotism / Hypnotic
// Pattern / Rainbow Pattern (Brd 1/2/4, Sor-Wiz 1/2/4), Invisibility Sphere (Brd/Sor-Wiz 3), Mass
// Invisibility (Sor/Wiz 7), Mass Enlarge Person (Sor/Wiz 4), Eagle's Splendor / Fox's Cunning / Owl's
// Wisdom (+ Mass, 2nd/6th on their PF1 lists), Mass Bear's/Bull's/Cat's (6th), Energy Drain (Clr/Sor-Wiz
// 9), Chaos Hammer / Order's Wrath (Clr 4), Bane (Clr 1), Aid (Clr 2), Rage (Brd 2, Sor/Wiz 3), Limited
// Wish (Sor/Wiz 7). Protection from Chaos/Good/Law and the four Magic Circles are FOLDED into
// Protection from Evil (Communal) — one ward covers every alignment here (ledger).
const _FOG = { ...SPELL.darkness, key: 'fogcloud', name: 'Fog Cloud', icon: '🌫️', slvl: 2, desc: 'A bank of fog swallows the enemy line — shrouded foes stumble blindly (losing turns, your blows landing easier) until it disperses. Rides the magical-darkness rules, like Obscuring Mist.' };
for (const [k, l] of [['inflictlight', 1], ['inflictmoderate', 3], ['inflictserious', 5], ['inflictcritical', 7], ['massinflictlight', 9], ['massinflictmoderate', 11], ['massinflictserious', 13], ['massinflictcritical', 15]]) { _injectKitSpell('cleric', preparedSpell(SPELL[k], l)); _injectKitSpell('oracle', spontaneousSpell(SPELL[k], l === 1 ? 1 : l + 1)); }
_injectKitSpell('cleric',   preparedSpell(SPELL.magicweapon, 1));
_injectKitSpell('oracle',   spontaneousSpell(SPELL.magicweapon, 1));
_injectKitSpell('paladin',  preparedSpell(SPELL.magicweapon, 4));
_injectKitSpell('wizard',   preparedSpell(SPELL.magicweapon, 1));
_injectKitSpell('sorcerer', spontaneousSpell(SPELL.magicweapon, 1));
_injectKitSpell('druid',    preparedSpell(SPELL.greatermagicfang, 5));
_injectKitSpell('ranger',   preparedSpell(SPELL.greatermagicfang, 10));
_injectKitSpell('bard',     spontaneousSpell({ ...SPELL.charmmonster, slvl: 3 }, 7));
_injectKitSpell('wizard',   preparedSpell(SPELL.charmmonster, 7));
_injectKitSpell('sorcerer', spontaneousSpell(SPELL.charmmonster, 8));
_injectKitSpell('wizard',   preparedSpell(SPELL.masscharmmonster, 15));
_injectKitSpell('sorcerer', spontaneousSpell(SPELL.masscharmmonster, 16));
_injectKitSpell('bard',     spontaneousSpell(SPELL.deepslumber, 7));
_injectKitSpell('wizard',   preparedSpell(SPELL.deepslumber, 5));
_injectKitSpell('sorcerer', spontaneousSpell(SPELL.deepslumber, 6));
_injectKitSpell('bard',     spontaneousSpell({ ...SPELL.suggestion, slvl: 2 }, 4));
_injectKitSpell('wizard',   preparedSpell(SPELL.suggestion, 5));
_injectKitSpell('sorcerer', spontaneousSpell(SPELL.suggestion, 6));
_injectKitSpell('cleric',   preparedSpell(SPELL.dismissal, 7));
_injectKitSpell('oracle',   spontaneousSpell(SPELL.dismissal, 8));
_injectKitSpell('wizard',   preparedSpell({ ...SPELL.dismissal, slvl: 5 }, 9));
_injectKitSpell('sorcerer', spontaneousSpell({ ...SPELL.dismissal, slvl: 5 }, 10));
_injectKitSpell('cleric',   preparedSpell(SPELL.commandgreater, 9));
_injectKitSpell('oracle',   spontaneousSpell(SPELL.commandgreater, 10));
_injectKitSpell('bard',     spontaneousSpell(SPELL.confusionlesser, 1));
_injectKitSpell('bard',     spontaneousSpell({ ...SPELL.shoutgreater, slvl: 6 }, 16));
_injectKitSpell('wizard',   preparedSpell(SPELL.shoutgreater, 15));
_injectKitSpell('sorcerer', spontaneousSpell(SPELL.shoutgreater, 16));
_injectKitSpell('cleric',   preparedSpell(SPELL.trueresurrection, 17));
_injectKitSpell('oracle',   spontaneousSpell(SPELL.trueresurrection, 18));
_injectKitSpell('cleric',   preparedSpell(SPELL.regenerate, 13));
_injectKitSpell('oracle',   spontaneousSpell(SPELL.regenerate, 14));
_injectKitSpell('druid',    preparedSpell({ ...SPELL.regenerate, slvl: 9 }, 17));
_injectKitSpell('druid',    preparedSpell(_FOG, 3));
_injectKitSpell('wizard',   preparedSpell(_FOG, 3));
_injectKitSpell('sorcerer', spontaneousSpell(_FOG, 4));
_injectKitSpell('druid',    preparedSpell(SPELL.faeriefire, 1));
for (const [k, bl, wl, sl] of [['hypnotism', 1, 1, 1], ['hypnoticpattern', 4, 3, 4], ['rainbowpattern', 10, 7, 8]]) { _injectKitSpell('bard', spontaneousSpell(SPELL[k], bl)); _injectKitSpell('wizard', preparedSpell(SPELL[k], wl)); _injectKitSpell('sorcerer', spontaneousSpell(SPELL[k], sl)); }
_injectKitSpell('bard',     spontaneousSpell(SPELL.invisibilitysphere, 7));
_injectKitSpell('wizard',   preparedSpell(SPELL.invisibilitysphere, 5));
_injectKitSpell('sorcerer', spontaneousSpell(SPELL.invisibilitysphere, 6));
_injectKitSpell('wizard',   preparedSpell(SPELL.massinvisibility, 13));
_injectKitSpell('sorcerer', spontaneousSpell(SPELL.massinvisibility, 14));
_injectKitSpell('wizard',   preparedSpell(SPELL.massenlarge, 7));
_injectKitSpell('sorcerer', spontaneousSpell(SPELL.massenlarge, 8));
for (const [k, cls, l] of [['eaglessplendor', 'bard', 4], ['eaglessplendor', 'cleric', 3], ['eaglessplendor', 'oracle', 4], ['eaglessplendor', 'paladin', 7], ['eaglessplendor', 'wizard', 3], ['eaglessplendor', 'sorcerer', 4],
                          ['foxscunning', 'bard', 4], ['foxscunning', 'wizard', 3], ['foxscunning', 'sorcerer', 4],
                          ['owlswisdom', 'cleric', 3], ['owlswisdom', 'oracle', 4], ['owlswisdom', 'druid', 3], ['owlswisdom', 'paladin', 7], ['owlswisdom', 'ranger', 7], ['owlswisdom', 'wizard', 3], ['owlswisdom', 'sorcerer', 4],
                          ['masseagles', 'bard', 16], ['masseagles', 'cleric', 11], ['masseagles', 'oracle', 12], ['masseagles', 'wizard', 11], ['masseagles', 'sorcerer', 12],
                          ['massfoxes', 'bard', 16], ['massfoxes', 'wizard', 11], ['massfoxes', 'sorcerer', 12],
                          ['massowls', 'cleric', 11], ['massowls', 'oracle', 12], ['massowls', 'druid', 11], ['massowls', 'wizard', 11], ['massowls', 'sorcerer', 12],
                          ['massbears', 'cleric', 11], ['massbears', 'oracle', 12], ['massbears', 'druid', 11], ['massbears', 'wizard', 11], ['massbears', 'sorcerer', 12],
                          ['massbulls', 'cleric', 11], ['massbulls', 'oracle', 12], ['massbulls', 'druid', 11], ['massbulls', 'wizard', 11], ['massbulls', 'sorcerer', 12],
                          ['masscats', 'bard', 16], ['masscats', 'druid', 11], ['masscats', 'wizard', 11], ['masscats', 'sorcerer', 12]]) {
  _injectKitSpell(cls, isSpontaneous(cls) ? spontaneousSpell(SPELL[k], l) : preparedSpell(SPELL[k], l));
}
_injectKitSpell('cleric',   preparedSpell(SPELL.energydrain, 17));
_injectKitSpell('oracle',   spontaneousSpell(SPELL.energydrain, 18));
_injectKitSpell('wizard',   preparedSpell(SPELL.energydrain, 17));
_injectKitSpell('sorcerer', spontaneousSpell(SPELL.energydrain, 18));
for (const k of ['chaoshammer', 'orderswrath']) { _injectKitSpell('cleric', preparedSpell(SPELL[k], 7)); _injectKitSpell('oracle', spontaneousSpell(SPELL[k], 8)); }
_injectKitSpell('cleric',   preparedSpell(SPELL.bane, 1));
_injectKitSpell('oracle',   spontaneousSpell(SPELL.bane, 1));
_injectKitSpell('cleric',   preparedSpell(SPELL.aid, 3));
_injectKitSpell('oracle',   spontaneousSpell(SPELL.aid, 4));
_injectKitSpell('bard',     spontaneousSpell({ ...SPELL.ragespell, slvl: 2 }, 4));
_injectKitSpell('wizard',   preparedSpell(SPELL.ragespell, 5));
_injectKitSpell('sorcerer', spontaneousSpell(SPELL.ragespell, 6));
_injectKitSpell('wizard',   preparedSpell(SPELL.limitedwish, 13));
_injectKitSpell('sorcerer', spontaneousSpell(SPELL.limitedwish, 14));
// (end batch 10)
// CRB BATCH 11 — WARDS (v3.37.161): Blur (Brd/Sor-Wiz 2), Entropic Shield (Clr 1), Protection from Arrows
// (Sor/Wiz 2), Wind Wall (Clr 3, Drd 2, Rgr 2, Sor/Wiz 3), Sanctuary (Clr 1), True Strike (Sor/Wiz 1, Magus 1),
// Keen Edge (Sor/Wiz 3, Magus 3), Bless Weapon (Pal 1), Resist Energy ×5 (Clr/Drd/Pal/Sor-Wiz 2, Rgr 1),
// Protection from Energy ×4 (Clr/Drd/Sor-Wiz 3, Rgr 2; fire already existed), Shield Other (Clr/Pal 2),
// Spell Turning (Sor/Wiz 7), the four 8th-level auras (Clr 8), Transformation (Sor/Wiz 6), Antilife
// Shell (Clr/Drd 6).
const _P11 = (cls, ab, l) => _injectKitSpell(cls, isSpontaneous(cls) ? spontaneousSpell(ab, l) : preparedSpell(ab, l));
_P11('bard', SPELL.blur, 4); _P11('wizard', SPELL.blur, 3); _P11('sorcerer', SPELL.blur, 4);
_P11('cleric', SPELL.entropicshield, 1); _P11('oracle', SPELL.entropicshield, 1);
_P11('wizard', SPELL.protarrows, 3); _P11('sorcerer', SPELL.protarrows, 4);
_P11('cleric', SPELL.windwall, 5); _P11('oracle', SPELL.windwall, 6); _P11('druid', { ...SPELL.windwall, slvl: 2 }, 3); _P11('ranger', { ...SPELL.windwall, slvl: 2 }, 7); _P11('wizard', SPELL.windwall, 5); _P11('sorcerer', SPELL.windwall, 6);
_P11('cleric', SPELL.sanctuary, 1); _P11('oracle', SPELL.sanctuary, 1);
_P11('wizard', SPELL.truestrike, 1); _P11('sorcerer', SPELL.truestrike, 1); _P11('magus', SPELL.truestrike, 1);
_P11('wizard', SPELL.keenedge, 5); _P11('sorcerer', SPELL.keenedge, 6); _P11('magus', SPELL.keenedge, 7);
_P11('paladin', SPELL.blessweapon, 4);
for (const t of ['fire', 'cold', 'acid', 'electricity', 'sonic']) { const ab = SPELL['resist' + t]; _P11('cleric', ab, 3); _P11('oracle', ab, 4); _P11('druid', ab, 3); _P11('paladin', ab, 7); _P11('ranger', { ...ab, slvl: 1 }, 4); _P11('wizard', ab, 3); _P11('sorcerer', ab, 4); }
for (const t of ['cold', 'acid', 'electricity', 'sonic']) { const ab = SPELL['protect' + t]; _P11('cleric', ab, 5); _P11('oracle', ab, 6); _P11('druid', ab, 5); _P11('ranger', { ...ab, slvl: 2 }, 7); _P11('wizard', ab, 5); _P11('sorcerer', ab, 6); }
_P11('cleric', SPELL.shieldother, 3); _P11('oracle', SPELL.shieldother, 4); _P11('paladin', SPELL.shieldother, 7);
_P11('wizard', SPELL.spellturning, 13); _P11('sorcerer', SPELL.spellturning, 14);
for (const k of ['cloakofchaos', 'holyaura', 'shieldoflaw', 'unholyaura']) { _P11('cleric', SPELL[k], 15); _P11('oracle', SPELL[k], 16); }
_P11('wizard', SPELL.transformation, 11); _P11('sorcerer', SPELL.transformation, 12);
_P11('cleric', SPELL.antilifeshell, 11); _P11('oracle', SPELL.antilifeshell, 12); _P11('druid', SPELL.antilifeshell, 11);
// (end batch 11)
// CRB BATCH 12 — OFFENSE (v3.37.162): Color Spray (Sor/Wiz 1), Scintillating Pattern (Sor/Wiz 8), Crushing
// Despair (Brd 3, Sor/Wiz 4), Mind Fog (Brd/Sor-Wiz 5), Ghoul Touch (Sor/Wiz 2), Halt Undead (Sor/Wiz 3),
// Resilient Sphere (Sor/Wiz 4), Circle of Death (Clr/Sor-Wiz 6), Song of Discord (Brd 5), Eyebite (Brd/Sor-
// Wiz 6), Mage's Sword (Sor/Wiz 7), Flaming Sphere (Drd/Sor-Wiz 2), Produce Flame (Drd 1), Wall of Thorns
// (Drd 5), Spike Stones (Drd 4), Prismatic Wall (Sor/Wiz 8), Mage's Disjunction (Sor/Wiz 9), Poison (Clr 4,
// Drd 3), Rusting Grasp (Drd 4), Shatter (Brd/Clr/Sor-Wiz 2), Telekinesis (Sor/Wiz 5), Whirlwind (Drd 8),
// Break Enchantment (Brd/Pal 4, Clr/Sor-Wiz 5), Animate Dead (Clr 3, Sor/Wiz 4), Control Undead (Sor/Wiz 7).
const _P12 = (cls, ab, l) => _injectKitSpell(cls, isSpontaneous(cls) ? spontaneousSpell(ab, l) : preparedSpell(ab, l));
_P12('wizard', SPELL.colorspray, 1); _P12('sorcerer', SPELL.colorspray, 1);
_P12('wizard', SPELL.scintillatingpattern, 15); _P12('sorcerer', SPELL.scintillatingpattern, 16);
_P12('bard', { ...SPELL.crushingdespair, slvl: 3 }, 7); _P12('wizard', SPELL.crushingdespair, 7); _P12('sorcerer', SPELL.crushingdespair, 8);
_P12('bard', SPELL.mindfog, 13); _P12('wizard', SPELL.mindfog, 9); _P12('sorcerer', SPELL.mindfog, 10);
_P12('wizard', SPELL.ghoultouch, 3); _P12('sorcerer', SPELL.ghoultouch, 4);
_P12('wizard', SPELL.haltundead, 5); _P12('sorcerer', SPELL.haltundead, 6);
_P12('wizard', SPELL.resilientsphere, 7); _P12('sorcerer', SPELL.resilientsphere, 8);
_P12('cleric', SPELL.circleofdeath, 11); _P12('oracle', SPELL.circleofdeath, 12); _P12('wizard', SPELL.circleofdeath, 11); _P12('sorcerer', SPELL.circleofdeath, 12);
_P12('bard', SPELL.songofdiscord, 13);
_P12('bard', SPELL.eyebite, 16); _P12('wizard', SPELL.eyebite, 11); _P12('sorcerer', SPELL.eyebite, 12);
_P12('wizard', SPELL.magessword, 13); _P12('sorcerer', SPELL.magessword, 14);
_P12('druid', SPELL.flamingsphere, 3); _P12('wizard', SPELL.flamingsphere, 3); _P12('sorcerer', SPELL.flamingsphere, 4);
_P12('druid', SPELL.produceflame, 1);
_P12('druid', SPELL.wallofthorns, 9); _P12('druid', SPELL.spikestones, 7);
_P12('wizard', SPELL.prismaticwall, 15); _P12('sorcerer', SPELL.prismaticwall, 16);
_P12('wizard', SPELL.disjunction, 17); _P12('sorcerer', SPELL.disjunction, 18);
_P12('cleric', SPELL.poison, 7); _P12('oracle', SPELL.poison, 8); _P12('druid', { ...SPELL.poison, slvl: 3 }, 5);
_P12('druid', SPELL.rustinggrasp, 7);
_P12('bard', SPELL.shatter, 4); _P12('cleric', SPELL.shatter, 3); _P12('oracle', SPELL.shatter, 4); _P12('wizard', SPELL.shatter, 3); _P12('sorcerer', SPELL.shatter, 4);
_P12('wizard', SPELL.telekinesis, 9); _P12('sorcerer', SPELL.telekinesis, 10);
_P12('druid', SPELL.whirlwind, 15);
_P12('bard', { ...SPELL.breakenchantment, slvl: 4 }, 10); _P12('cleric', SPELL.breakenchantment, 9); _P12('oracle', SPELL.breakenchantment, 10); _P12('paladin', { ...SPELL.breakenchantment, slvl: 4 }, 13); _P12('wizard', SPELL.breakenchantment, 9); _P12('sorcerer', SPELL.breakenchantment, 10);
_P12('cleric', { ...SPELL.animatedead, slvl: 3 }, 5); _P12('oracle', { ...SPELL.animatedead, slvl: 3 }, 6); _P12('wizard', SPELL.animatedead, 7); _P12('sorcerer', SPELL.animatedead, 8);
_P12('wizard', SPELL.controlundead, 13); _P12('sorcerer', SPELL.controlundead, 14);
// (end batch 12)
// APG/UM BATCH A1 — THE OPENING FIVE (v3.37.175). Tobias (2026-09-29): 'start bringing in spells from APG and
// UM'. On the PF1 class lists at the PF1 levels (magus/inquisitor: 2nd at 4, 5th at 13; ranger: 2nd at 7 —
// Toby's slow-caster ruling keeps 1st-level from L1 only). Ear-Piercing Scream (UM: Brd/Inq/Magus/Sor-Wiz 1),
// Frigid Touch (UM: Magus/Sor-Wiz 2), Stone Call (APG: Drd/Rgr/Sor-Wiz 2), Sirocco (APG: Drd/Sor-Wiz 6),
// Cleanse (APG: Clr/Inq/Orc 5).
const _A1 = (cls, ab, l) => _injectKitSpell(cls, isSpontaneous(cls) ? spontaneousSpell(ab, l) : preparedSpell(ab, l));
_A1('bard', SPELL.earpiercingscream, 1); _A1('inquisitor', SPELL.earpiercingscream, 1); _A1('magus', SPELL.earpiercingscream, 1); _A1('wizard', SPELL.earpiercingscream, 1); _A1('sorcerer', SPELL.earpiercingscream, 1);
_A1('magus', SPELL.frigidtouch, 4); _A1('wizard', SPELL.frigidtouch, 3); _A1('sorcerer', SPELL.frigidtouch, 4);
_A1('druid', SPELL.stonecall, 3); _A1('ranger', SPELL.stonecall, 7); _A1('wizard', SPELL.stonecall, 3); _A1('sorcerer', SPELL.stonecall, 4);
_A1('druid', SPELL.sirocco, 11); _A1('wizard', SPELL.sirocco, 11); _A1('sorcerer', SPELL.sirocco, 12);
_A1('cleric', SPELL.cleanse, 9); _A1('oracle', SPELL.cleanse, 10); _A1('inquisitor', SPELL.cleanse, 13);
// (end batch A1)
// STORMBOLTS (v3.37.189 — APG: Clr 8, Drd 8, Sor/Wiz 8, Witch 8; the oracle reads the cleric list). Brought in as Josh's
// pick for Olbryn's 8th-level bloodline spell (Toby's ruling Q19) and put on its book lists at the 8th-level unlock.
_A1('cleric', SPELL.stormbolts, 15); _A1('oracle', SPELL.stormbolts, 16); _A1('druid', SPELL.stormbolts, 15); _A1('wizard', SPELL.stormbolts, 15); _A1('sorcerer', SPELL.stormbolts, 16);
// OVERLAND FLIGHT IS A SPELL (v3.37.150 — Josh, spicy-lantern / merry-sparrow: 'why is he casting
// third-level Fly on himself again and again when he has fifth-level Overland Flight?'): every
// kit copy carried cost 'run', uses 1 — ONE cast per dungeon. The moment an enemy dispel (or a
// hook) grounded the caster, Overland Flight was spent for the run and the re-fly rule's only
// wings left were 3rd-level Fly — room-long, so re-cast at every door. PF1: it is a 5th-level
// spell you cast as often as you have slots. Now it costs like any other 5th (slot for the
// spontaneous, a room casting for the prepared), a standard action like every other spell.
for (const [_cls, _k] of Object.entries(KITS)) for (const _a of (_k && _k.abilities) || []) if (_a && _a.key === 'overlandflight') {
  if (isSpontaneous(_cls)) { _a.cost = 'slot'; delete _a.uses; } else { _a.cost = 'room'; _a.uses = 1; }
  delete _a.freeAction;
}
_injectKitSpell('cleric',   preparedSpell(SPELL.bestowcurse, 5));
_injectKitSpell('oracle',   spontaneousSpell(SPELL.bestowcurse, 5));
_injectKitSpell('wizard',   preparedSpell({ ...SPELL.bestowcurse, slvl: 4 }, 7));
_injectKitSpell('sorcerer', spontaneousSpell({ ...SPELL.bestowcurse, slvl: 4 }, 8));
_injectKitSpell('cleric',   preparedSpell(SPELL.command, 1));
_injectKitSpell('oracle',   spontaneousSpell(SPELL.command, 1));
// ── THE CLASS-LIST COVERAGE PASS (v3.37.130, Toby's confirmed rule 2: 'the
//    appropriate casters must have access to it due to their class or domain or
//    specialty... both prepared and spontaneous'). Audit of batch 1 + the recent
//    expansions against the PF1 CRB class lists found these owed casters: ──
_injectKitSpell('inquisitor', spontaneousSpell(SPELL.silence, 4));       // PF1 Inq 2 — Josh's own class was owed the anti-caster tool
_injectKitSpell('inquisitor', spontaneousSpell(SPELL.command, 1));       // PF1 Inq 1
_injectKitSpell('oracle',     spontaneousSpell(_MIST, 1));               // oracles cast the cleric list
const _HEROISM = { key: 'heroism', name: 'Heroism', icon: '🦸', effect: 'buff', target: 'ally', buff: { toHit: 2, save: 2 }, sticky: true, persist: true, slvl: 3, sound: '/audio/spell_buff_invoke.mp3', desc: 'One ally becomes heroic — +2 to hit and +2 on saves for the rest of the DUNGEON (10 min/level).' };
_injectKitSpell('wizard',     preparedSpell(_HEROISM, 5));               // PF1 Sor/Wiz 3 — only the bard carried it
_injectKitSpell('sorcerer',   spontaneousSpell(_HEROISM, 6));
_injectKitSpell('wizard',     preparedSpell({ ...SPELL.irresistibledance, slvl: 8 }, 15));   // PF1 Sor/Wiz 8
_injectKitSpell('sorcerer',   spontaneousSpell({ ...SPELL.irresistibledance, slvl: 8 }, 16));
_injectKitSpell('druid',      preparedSpell({ ...SPELL.trueseeing, slvl: 7 }, 13));          // PF1 Drd 7
_injectKitSpell('druid',      preparedSpell({ ...SPELL.freedommove, slvl: 4 }, 7));          // PF1 Drd 4
_injectKitSpell('druid',      preparedSpell({ ...SPELL.masscuremoderate, slvl: 7 }, 13));    // PF1 Drd 7
_injectKitSpell('bard',       spontaneousSpell({ ...SPELL.holdperson, slvl: 2 }, 4));        // PF1 Brd 2
_injectKitSpell('bard',       spontaneousSpell({ ...SPELL.masscuremoderate, slvl: 6 }, 16)); // PF1 Brd 6
// v3.37.132 (Josh: 'I've never seen the ability for one of my spellcasters to use
// mirror image. Yet enemy folks use this to their great advantage all the fucking
// time... all sorcerers can take mirror image if they want it.' — he's right:
// PF1 Mirror Image is Sor/Wiz 2 and Brd 2, and only the magus/oracle carried it):
_injectKitSpell('wizard',   preparedSpell({ ...SPELL.mirrorimage, slvl: 2 }, 3));
_injectKitSpell('sorcerer', spontaneousSpell({ ...SPELL.mirrorimage, slvl: 2 }, 4));
_injectKitSpell('bard',     spontaneousSpell({ ...SPELL.mirrorimage, slvl: 2 }, 4));
// ── v3.37.125 (Toby: 'druid does need more shapeshift forms, including any
//    animals we have'): four new WILD SHAPE forms modeled on the bestiary's own
//    animals (lioness, dire ape, dire boar, blood caiman). Pushed post-override
//    (forms live in the baked kit, so source-list additions never reach it).
//    Rissa keeps her customs (notChar); each has a niche: lion = pounce blades,
//    ape = rending arms, boar = tough gore (+1 HP/level ferocity), croc = the
//    single biggest bite. ──
for (const _f of [
  { key: 'lionform', name: 'Lion Form', icon: '🦁', cost: 'room', uses: 1, effect: 'form', freeAction: true, target: 'self', notChar: 'Rissa',
    form: { key: 'lion', label: 'Lion Form', glyph: '🦁', weapon: 'form_lion', sizeSteps: 1, ac: 1, toHit: 2, dmg: 3, sound: '/audio/enemy_yak.mp3' },
    desc: 'Become a LION — a pounce of claw/claw/bite (3 attacks), +2 to hit, +3 damage, +1 AC. Lasts until you change back.' },
  { key: 'apeform', name: 'Dire Ape Form', icon: '🦍', cost: 'room', uses: 1, effect: 'form', freeAction: true, target: 'self', notChar: 'Rissa',
    form: { key: 'ape', label: 'Dire Ape Form', glyph: '🦍', weapon: 'form_ape', sizeSteps: 1, ac: 1, toHit: 2, dmg: 3, sound: '/audio/bear_growl_hit.mp3' },
    desc: 'Become a DIRE APE — long rending arms (2 attacks that can BATTER flyers from the air), +2 to hit, +3 damage, +1 AC. Lasts until you change back.' },
  { key: 'boarform', name: 'Dire Boar Form', icon: '🐗', cost: 'room', uses: 1, effect: 'form', freeAction: true, target: 'self', notChar: 'Rissa',
    form: { key: 'boar', label: 'Dire Boar Form', glyph: '🐗', weapon: 'form_boar', sizeSteps: 1, ac: 2, toHit: 1, dmg: 4, tempHpPerLevel: 1, sound: '/audio/bear_growl_hit.mp3' },
    desc: 'Become a DIRE BOAR — a goring tusker with FEROCITY: +1 to hit, +4 damage, +2 AC and +1 HP per level. Lasts until you change back.' },
  { key: 'crocform', name: 'Crocodile Form', icon: '🐊', cost: 'room', uses: 1, effect: 'form', freeAction: true, target: 'self', notChar: 'Rissa',
    form: { key: 'croc', label: 'Crocodile Form', glyph: '🐊', weapon: 'form_croc', sizeSteps: 1, ac: 2, toHit: 2, dmg: 5, sound: '/audio/enemy_caimon_bite.mp3' },
    desc: 'Become a GREAT CROCODILE — one colossal vice-grip bite (the hardest single hit of any form), +2 to hit, +5 damage, +2 AC. Lasts until you change back.' },
]) {
  if (KITS.druid && Array.isArray(KITS.druid.abilities) && !KITS.druid.abilities.some(a => a.key === _f.key)) KITS.druid.abilities.push(_f);
}
// ── THE INVESTIGATOR GETS AN IDENTITY (v3.37.127, Josh: 'Investigator sucks. It
//    looks like a vanilla fighter. What is it supposed to be?') — he was right:
//    KITS.investigator never existed, so kitFor fell back to the fighter DEFAULT
//    kit. The PF1 investigator is an INT-fueled skirmisher: STUDIED COMBAT (the
//    slayer's swift-action mark machinery, reused) and alchemical EXTRACTS —
//    self-brewed spell-effects on the 6-level alchemist track (1st at 1, 2nd at
//    4, 3rd at 7, 4th at 10). Simplified here as per-room brews. ──
if (!KITS.investigator) {
  // Base = the martial basics COPIED from the fighter kit by key (kitFor is
  // unusable here — DEFAULT_KIT initializes later in the module, TDZ).
  const _IKEYS = ['trip', 'disarm', 'bullrush', 'grapple', 'feint', 'fightdefensively'];   // v3.37.128 (Toby: 'follow pf1'): universal maneuvers only — no Cleave/Power Attack/Deadly Aim (fighter feats an ACG investigator doesn't take)
  const _ibase = ((KITS.fighter && KITS.fighter.abilities) || []).filter(a => a && _IKEYS.includes(a.key)).map(a => ({ ...a }));
  KITS.investigator = { atwill: KITS.fighter && KITS.fighter.atwill, note: 'INT-fueled skirmisher: Studied Combat + alchemical extracts.', abilities: _ibase };
  KITS.investigator.abilities.push(
    { key: 'studiedtarget', name: 'Studied Combat', icon: '🎯', cost: 'free', effect: 'studytarget', target: 'enemy', freeAction: true, desc: 'STUDIED COMBAT (PF1 investigator) — SWIFT: study a foe for +HALF YOUR LEVEL to hit and damage against it, and from level 4 every hit on it carries STUDIED STRIKE dice (1d6, +1d6 per 2 levels). Re-study any turn to switch marks; lasts until then or the room ends.' },   // the slayer's studytarget machinery, PF1-tuned per class
    { key: 'ext_curelight', name: 'Extract: Cure Light Wounds', icon: '🧪', cost: 'room', uses: 2, minLevel: 1, effect: 'heal', heal: 'single', healDice: 1, healCap: 5, target: 'ally', sound: '/audio/spell_cure.mp3', desc: 'Drink (or share) a healing brew — 1d8 + level (max +5). Two vials per room.' },
    { ...SPELL.shield,          key: 'ext_shield',   name: 'Extract: Shield',           icon: '🧪', cost: 'room', uses: 1, minLevel: 1,  desc: 'A brewed ward — +4 AC for the rest of the room, and IMMUNE to Magic Missile.' },
    { ...SPELL.seeinvisibility, key: 'ext_seeinvis', name: 'Extract: See Invisibility', icon: '🧪', cost: 'room', uses: 1, minLevel: 4, persist: true, desc: 'A drop in each eye — find, target and strike INVISIBLE foes. Lasts the whole DUNGEON (10 min/level).' },
    { key: 'ext_heroism', name: 'Extract: Heroism', icon: '🧪', cost: 'room', uses: 1, minLevel: 7, effect: 'buff', target: 'self', buff: { toHit: 2, save: 2 }, sticky: true, persist: true, sound: S.invoke, desc: 'Liquid courage — +2 to hit and +2 on saves for the rest of the DUNGEON (10 min/level).' },
    { ...SPELL.displacement,    key: 'ext_displace', name: 'Extract: Displacement',     icon: '🧪', cost: 'room', uses: 1, minLevel: 7,  target: 'self', desc: 'Your outline swims — 50% of incoming blows miss outright for the rest of the room.' },
    { ...SPELL.stoneskin,       key: 'ext_stoneskin',name: 'Extract: Stoneskin',        icon: '🧪', cost: 'room', uses: 1, minLevel: 10, persist: true, target: 'self', desc: 'Your skin drinks the brew and hardens — DR 10 vs physical blows for the rest of the DUNGEON (10 min/level).' }
  );
}
// MAGIC VESTMENT is HOUR/LEVEL (v3.37.120, Josh: 'why wouldn't you do the same
// for magic vestment?' - he's right, it sat room-only while Mage Armor ran the
// dungeon): baked kit copies get persist + the run-long desc, door-castable.
for (const _k of Object.values(KITS)) {
  if (!_k || !Array.isArray(_k.abilities)) continue;
  for (const _a of _k.abilities) {
    if (_a && _a.key === 'magicvestment') { _a.persist = true; _a.desc = 'An ally\'s armor drinks in enchantment — +3 AC for the rest of the DUNGEON (an hour-per-level blessing, castable at the door like Mage Armor).'; }
  }
}
// THE 10-MINUTE-PER-LEVEL TIER IS RUN-LONG (v3.37.123, Toby: '10 minute per
// level buffs should last the whole dungeon once cast. you do not need to
// recast them between rooms. any longer buffs same thing. we will only expire
// minute per level or round per level type buffs at the end of a room').
// Every baked/injected copy of a >=10-min/level PF1 buff gets persist (which
// also makes it door-castable and bot-pre-door-castable via _isRunLongBuff);
// the desc's room language turns into DUNGEON language. Minute- and round-per-
// level spells (Haste, Divine Favor, Righteous Might, True Seeing...) stay room.
// v3.37.136 (Toby): stoneskincomm REMOVED from the run-long tier — PF1's communal
// casting DIVIDES the 10-min/level duration among targets, dropping it below the
// dungeon-long bar. Solo Stoneskin keeps the full duration and stays run-long.
const _RUNLONG_KEYS = ['airwalk', 'stoneskin', 'greatermagicweapon', 'falselife', 'seeinvisibility', 'darkvisioncomm', 'protectfire', 'heroism', 'barkskin'];
for (const _k of Object.values(KITS)) {
  if (!_k || !Array.isArray(_k.abilities)) continue;
  for (const _a of _k.abilities) {
    if (_a && _a.key === 'stoneskincomm') { _a.persist = false; _a.desc = 'The WHOLE party\'s skin turns to stone — DR 10 vs physical blows for every ally, for the rest of the ROOM. (The communal casting divides the duration among its targets — PF1; the solo Stoneskin lasts the whole dungeon.)'; }
  }
}
for (const _k of Object.values(KITS)) {
  if (!_k || !Array.isArray(_k.abilities)) continue;
  for (const _a of _k.abilities) {
    if (_a && _RUNLONG_KEYS.includes(_a.key)) {
      _a.persist = true;
      if (typeof _a.desc === 'string') _a.desc = _a.desc.replace(/for the rest of the room/g, 'for the rest of the DUNGEON').replace(/Lasts the room\./g, 'Lasts the whole DUNGEON.').replace(/until spent\./g, 'until spent (and it lasts the whole DUNGEON).');
    }
  }
}
// SOUND DIFFERENTIATION PASS (v3.37.133, Josh's sound-design essay: 'the same
// sound is used for channel positive, righteous might, divine power... blind
// users pick up on sounds and process that more quickly than a line of speech').
// Distinct sonic tags from the existing pool: DIVINE POWER rings the god-hammer,
// the six EXTRACTS mix a drink (his hypo-gun idea noted for Toby if the Iron
// Gods asset surfaces), the channel SEAR blazes (in _abHeal). Channel-heal and
// Righteous Might keep the identities Josh already knows.
for (const _k of Object.values(KITS)) {
  if (!_k || !Array.isArray(_k.abilities)) continue;
  for (const _a of _k.abilities) {
    if (_a && _a.key === 'divinepower') _a.sound = '/audio/Invoker_Alacrity.mp3';   // v3.37.141: Toby's dedicated buff asset (the interim prayer-chant retired) — a surge of divine alacrity
    if (_a && typeof _a.key === 'string' && _a.key.startsWith('ext_')) _a.sound = '/audio/tarkov_stim.mp3';   // v3.37.136: Josh's hypo-gun idea, granted by Toby — the Tarkov stim inject IS the extract identity (was mix_drink)
    // ROUND 2 (v3.37.134, Josh: 'Righteous might is still sounding the same as
    // channel... divine favor, shield of faith both have the same sound... I think
    // see invisibility [too]'): five more distinct identities. Extracts keep their
    // drink-mix (round 1) — only the PLAIN See Invisibility gets the new tag.
    if (_a && _a.key === 'righteousmight') _a.sound = '/audio/vine_boom.mp3';
    if (_a && _a.key === 'seeinvisibility') _a.sound = '/audio/ghosts_n_stuff_intro.mp3';
    if (_a && _a.key === 'divinefavor') { _a.sound = '/audio/invoke.mp3'; _a.desc = 'Your god\'s luck rides your blows — +1 to hit and damage per 3 caster levels (max +3, LUCK — doesn\'t stack with Divine Power\'s luck; the bigger stands) for the rest of the room.'; }   // v3.37.135: PF1 scaling + the non-stack warning in the desc itself
    if (_a && _a.key === 'shieldoffaith') _a.sound = '/audio/metal_clank.mp3';
    if (_a && _a.key === 'protevil') _a.sound = '/audio/radiohead_everything_intro.mp3';   // NOT into_the_light — that's already Detect Evil's identity (the exact re-share Josh flags)
  }
}
// THE DRUID DOSSIER (v3.37.143) — post-override normalization (the baked kit
// copies are DEAD once KITS = _gen swaps the object; the generated druid kit
// carried flag-less copies): lingering storms + the daylight undead table +
// the aimable beam reach EVERY kit copy.
for (const _k of Object.values(KITS)) {
  if (!_k || !Array.isArray(_k.abilities)) continue;
  for (const _a of _k.abilities) {
    if (!_a) continue;
    if (_a.key === 'calllightning') { _a.stormCall = true; _a.stormDice = 3; _a.desc = 'A bolt from the storm strikes 2 foes — Reflex for half (half-level d6) — and the STORM LINGERS: a free 3d6 bolt strikes on each of your turns for the rest of the room (the PF1 lingering storm, auto-called).'; }
    if (_a.key === 'callstorm') { _a.stormCall = true; _a.stormDice = 5; _a.desc = SPELL.callstorm.desc; }
    if (_a.key === 'sunbeam') { _a.sunlight = true; _a.aimAoe = true; _a.desc = SPELL.sunbeam.desc; }
    if (_a.key === 'sunburst') { _a.sunlight = true; _a.desc = SPELL.sunburst.desc; }
  }
}
// TOBY'S INVOKER SET (v3.37.141 — he pointed at three dedicated buff assets from
// the Foundry library): Greater Invisibility walks like a ghost; Divine Favor and
// Divine Power take the other two (assigned in the sound pass above). And the
// PALADIN HOME RULES are stamped: Toby keeps Blessing of Fervor and Shield of
// Faith on the paladin ('this is a home rule') even though the book's list lacks
// them — the descs say so, so nobody re-audits them into a bug report.
for (const [_ivName, _ivK] of Object.entries(KITS)) {
  if (!_ivK || !Array.isArray(_ivK.abilities)) continue;
  for (const _a of _ivK.abilities) {
    if (_a && _a.key === 'invisgreater') _a.sound = '/audio/invoker_ghost_walk.mp3';
    if (_ivName === 'paladin' && _a && (_a.key === 'blessingoffervor' || _a.key === 'shieldoffaith') && typeof _a.desc === 'string' && !_a.desc.includes('home rule')) _a.desc += ' (Kept on the paladin by home rule.)';
  }
}
// TRUE SEEING is RANGE TOUCH (v3.37.122, Josh: 'You have fallen into a trap
// that seems to be consistently a trap for you... look at the range. True
// seeing is range touch... I should be able to put it on any of my allies I
// wish.' — he's right, and the lesson generalizes: personal → self, touch →
// ally). Every baked or injected copy (wizard/magus bake it; cleric/oracle get
// it injected) becomes ally-targetable. See Invisibility stays SELF — that one
// really is range personal in PF1.
for (const _k of Object.values(KITS)) {
  if (!_k || !Array.isArray(_k.abilities)) continue;
  for (const _a of _k.abilities) {
    if (_a && _a.key === 'trueseeing') { _a.target = 'ally'; _a.desc = SPELL.trueseeing.desc; }
  }
}
// GMW IS A 4TH-LEVEL PRAYER on the divine lists (v3.37.134, Josh's table audit
// strikes again): PF1 puts Greater Magic Weapon at cleric 4 / Sor+Wiz 3, and the
// generated divine kits inherited the arcane slvl. Post-override normalization —
// the baked kit literal is DEAD once `KITS = _gen` swaps the object.
for (const [_gmwName, _k] of Object.entries(KITS)) {
  if (!_k || !Array.isArray(_k.abilities)) continue;
  if (_gmwName !== 'cleric' && _gmwName !== 'oracle') continue;
  for (const _a of _k.abilities) {
    if (_a && _a.key === 'greatermagicweapon') { _a.slvl = 4; _a.minLevel = 7; }
  }
}
// MAGIC FANG + DISPLACEMENT are RANGE TOUCH (v3.37.138 — Josh's martial-list
// range audit: 'we have come across some range issues before... read the range').
// PF1: both target a creature TOUCHED — ally-castable, not personal. The
// investigator's Extract: Displacement stays SELF (an extract is drunk).
for (const _k of Object.values(KITS)) {
  if (!_k || !Array.isArray(_k.abilities)) continue;
  for (const _a of _k.abilities) {
    if (_a && _a.key === 'magicfang') { _a.target = 'ally'; _a.desc = 'Bless an ally\'s natural weapons (claws, fangs, fists — range touch) — +1 to hit and +1 damage for the rest of the room.'; }
    if (_a && _a.key === 'displacement') { _a.target = 'ally'; _a.desc = 'An ally\'s form blurs and slips aside (range touch — yours or any ally\'s) — 50% of attacks that would hit them MISS instead, for the rest of the room.'; }
  }
}
// RIGHTEOUS MIGHT is a SIZE spell (v3.37.121, Josh, blessed-puffin: 'If I am
// now large. That means my CMD would be higher.' — he's right): Large size +4
// Str nets +2 CMD per PF1 (Str +2, size +1, Dex −1), which the old flat
// +2/+4/+2 payload never carried, so a freshly-giant cleric grappled like a
// halfling. Every baked or injected copy gets the cmd payload + the honest desc
// (the +4 damage already abstracts the weapon-size step).
for (const _k of Object.values(KITS)) {
  if (!_k || !Array.isArray(_k.abilities)) continue;
  for (const _a of _k.abilities) {
    if (_a && _a.key === 'righteousmight' && _a.buff) { _a.buff.cmd = 2; _a.desc = SPELL.righteousmight.desc; }
  }
}
// SPIRITUAL WEAPON desc normalization (v3.37.119): the baked kit descs still
// taught the old half-level duration - the spell is 1 round per caster level (RAW).
for (const _k of Object.values(KITS)) {
  if (!_k || !Array.isArray(_k.abilities)) continue;
  for (const _a of _k.abilities) {
    if (_a && typeof _a.desc === 'string' && _a.desc.includes('1 round per 2 caster levels')) _a.desc = _a.desc.replace('1 round per 2 caster levels', '1 round per caster level (PF1)');
  }
}
_injectKitSpell('inquisitor', spontaneousSpell({ ...SPELL.righteousmight, slvl: 5 }, 13));
// ── THE MARTIAL CASTERS (v3.37.136, Toby's ruling on Josh's "flat like a fighter"
// complaint: "normally paladin, bloodrager, etc don't get spells until level 4 and
// they get very slow progression. use pathfinder 1e rules... so use them!"):
// paladin / antipaladin / ranger / bloodrager get their PF1 class spell lists on
// the PF1 four-level ladder — 1st at character level 4, 2nd at 7, 3rd at 10,
// 4th at 13. This RETIRES the old spells-from-level-1 paladin home rule. Entries
// are cloned from the kits that already carry each spell (cures from the cleric,
// woodcraft from the druid, Haste from the wizard) so mechanics stay identical.
const _findKitAb = (cls, key) => ((KITS[cls] && KITS[cls].abilities) || []).find(a => a && a.key === key);
// v3.37.170 (Tobias, 2026-09-23: 'I don't want any classes that normally wait until level X to get spells to
// wait. Paladins, bloodragers etc. have access to at least their 1st-level spells from 1st level. Their
// progression is still slow.'): 1st-level spells at level 1; 2nd at 7, 3rd at 10, 4th at 13 as before.
const _mcMin = (slvl) => slvl === 1 ? 1 : 3 * slvl + 1;
const _mcClone = (srcCls, key, slvl) => {
  const b = _findKitAb(srcCls, key);
  return b ? { ...b, cost: 'room', uses: 1, slvl, minLevel: _mcMin(slvl) } : null;
};
const _mcSpell = (spell, slvl) => ({ ...spell, cost: 'room', uses: 1, slvl, minLevel: _mcMin(slvl) });
const _MARTIAL_LISTS = {
  //          PF1 list source:  Pal = CRB paladin, Antipal = ARG/UM antipaladin, Rgr = CRB ranger, Br = ACG bloodrager
  paladin:     [_mcClone('cleric', 'divinefavor', 1), _mcClone('cleric', 'curelight', 1), _mcClone('cleric', 'curemoderate', 3), _mcClone('cleric', 'cureserious', 4)],   // v3.37.140: bearsendurance REMOVED — not on the paladin list (d20pfsrd; a v136 import error Josh's link caught). CMW is paladin THIRD per the book
  antipaladin: [_mcSpell(SPELL.doom, 1), _mcSpell(SPELL.invisibility, 2), _mcSpell(SPELL.darkness, 2), _mcSpell(SPELL.dispelmagic, 3)],
  ranger:      [_mcClone('druid', 'entangle', 1), _mcClone('druid', 'magicfang', 1), _mcClone('cleric', 'curelight', 2), _mcClone('druid', 'barkskin', 2), _mcClone('cleric', 'curemoderate', 3), _mcClone('cleric', 'cureserious', 4), _mcSpell(SPELL.freedommove, 4)],
  bloodrager:  [_mcSpell(SPELL.shield, 1), _mcSpell(SPELL.enlargeperson, 1), _mcSpell(SPELL.mirrorimage, 2), _mcClone('cleric', 'bullsstrength', 2), _mcSpell(SPELL.displacement, 3), _mcClone('wizard', 'haste', 3), { ..._mcSpell(SPELL.stoneskin, 4), persist: true, desc: SPELL.stoneskin.desc.replace('for the rest of the room', 'for the rest of the DUNGEON') }],   // stoneskin is 10 min/level → dungeon-long everywhere (the _RUNLONG loop ran before this injection)
};
for (const [_mcCls, _mcList] of Object.entries(_MARTIAL_LISTS)) {
  for (const _mcAb of _mcList) if (_mcAb) _injectKitSpell(_mcCls, _mcAb);
}
// The PALADIN's four baked spells move onto the same PF1 ladder (they sat on the
// retired every-3-levels-from-1 home ladder: 1/4/7/10 → 4/7/10/13).
for (const _a of ((KITS.paladin || {}).abilities || [])) {
  if (_a && _a.slvl != null && ['shieldoffaith', 'bullsstrength', 'prayer', 'blessingoffervor'].includes(_a.key)) _a.minLevel = _mcMin(_a.slvl);
}
// v3.37.170 THE BLOODRAGER LIST GROWS (Tobias: 'the bloodrager spell table is dogshit. we will probably add some
// more to it'; Josh: 'is it as limited as the bloodrager spell table is?'): the ACG bloodrager list, every entry
// the engine already implements, on the same once-a-room model and the same ladder (1st at 1, 2nd at 7, 3rd at
// 10, 4th at 13). Cloned from the kits that carry each spell so mechanics stay identical.
const _mcAny = (key, slvl) => SPELL[key] ? _mcSpell(SPELL[key], slvl) : (_mcClone('wizard', key, slvl) || _mcClone('cleric', key, slvl) || _mcClone('sorcerer', key, slvl));
const _BR_MORE = [['burninghands', 1], ['causefear', 1], ['chilltouch', 1], ['magicmissile', 1], ['rayenfeeble', 1], ['shockinggrasp', 1], ['truestrike', 1], ['protevil', 1], ['grease', 1], ['colorspray', 1],
  ['blur', 2], ['bearsendurance', 2], ['catsgrace', 2], ['falselife', 2], ['glitterdust', 2], ['invisibility', 2], ['scorchingray', 2], ['seeinvisibility', 2], ['resistfire', 2], ['flamingsphere', 2],
  ['fireball', 3], ['fly', 3], ['heroism', 3], ['keenedge', 3], ['lightningbolt', 3], ['slow', 3], ['stinkingcloud', 3], ['protectfire', 3],
  ['blacktentacles', 4], ['dimensiondoor', 4], ['fear', 4], ['fireshield', 4], ['invisgreater', 4], ['enervation', 4], ['shout', 4], ['icestorm', 4], ['bestowcurse', 4]];
const _brHas = new Set(((KITS.bloodrager || {}).abilities || []).map(a => a && a.key));
for (const [_k, _sl] of _BR_MORE) { if (_brHas.has(_k)) continue; const _ab = _mcAny(_k, _sl); if (_ab && _ab.effect !== 'spellstrike') { _injectKitSpell('bloodrager', _ab); _brHas.add(_k); } }
// v3.37.170 THE ALIGNMENT TABLE (Toby: 'alignment based damage spells should consider alignment as pf1 specifies'):
// Holy Smite (vs evil) / Unholy Blight (vs good) join Chaos Hammer / Order's Wrath. Patched onto EVERY kit copy
// here, AFTER the kits.generated override — the cleric's Holy Smite comes from the generated file, not the
// hand-coded block above (the override trap).
for (const _cls of Object.keys(KITS)) for (const _a of ((KITS[_cls] || {}).abilities || [])) {
  if (_a && _a.key === 'holysmite') { _a.vsAlign = 'evil'; _a.desc = 'Searing light scourges 2 foes — Will for half (½level d8). PF1 alignment table (v3.37.170, Toby): EVIL foes take it all, neutral foes half, GOOD foes nothing.'; }
  if (_a && _a.key === 'unholyblight') { _a.vsAlign = 'good'; _a.desc = SPELL.unholyblight.desc; }
}
// v3.37.172 GUNSLINGER DEEDS (Tobias, 2026-09-24, from the Iron Gods sheets — Buran's deed list, the Gearsman's Up
// Close & Deadly). GRIT = Wis modifier (min 1) per room, +1 back on a firearm kill or critical (never above max).
// Deadeye needs no deed here: every firearm shot already hits touch AC (his 'first range increment' rule).
const _DEEDS = [
  { key: 'deed_ucd',      name: 'Up Close & Deadly',  icon: '💥', cost: 'free', freeAction: true, effect: 'upclose',  target: 'self',  desc: 'DEED, 1 grit (swift): your next shot this turn deals +Nd6 (N = 1, +1 at 5, 9, 13 and 17); a MISS still grazes for half those dice. Needs a firearm in hand.' },
  { key: 'deed_deadshot', name: 'Dead Shot',          icon: '🎯', cost: 'free', effect: 'deadshot', target: 'enemy', minLevel: 7, desc: 'DEED, 1 grit (full round): pool every iterative into ONE shot — roll each attack; if any hits the shot lands, and every extra hit adds the gun\u2019s base dice again. Needs a firearm and a second iterative (BAB 6).' },
  { key: 'deed_dodge',    name: 'Gunslinger\u2019s Dodge', icon: '🤸', cost: 'free', freeAction: true, effect: 'deedinfo', target: 'self', desc: 'DEED, 1 grit (automatic): a ranged attack that would hit you by less than 2 is dodged (+2 AC, spent as it happens). Press to hear your grit.' },
];
for (const _d of _DEEDS) _injectKitSpell('gunslinger', _d);
// SPIRITUAL ALLY (APG; Toby: "it should be an angel of some type", and his home
// rule stands — a caster's spiritual weapon AND ally both ride the caster's
// active buffs, which _spiritStrike already does via _swingVsAC. Weapon + Ally
// may fight side by side; only a second copy of the SAME spell replaces itself.)
const _SPIRITALLY = { key: 'spiritally', name: 'Spiritual Ally', icon: '👼', slvl: 4, effect: 'spiritally', target: 'enemy', sound: S.holy, desc: 'Call a guardian ANGEL bearing a blazing longsword over a foe — it strikes on EACH of your turns (riding your buffs: Divine Favor, Prayer, Haste) for 1 round per caster level, retargeting when its mark falls. It fights happily alongside your Spiritual Weapon. (APG — the ally is an angel, per Toby.)' };
_injectKitSpell('cleric', preparedSpell(_SPIRITALLY, 7));
_injectKitSpell('oracle', spontaneousSpell(_SPIRITALLY, 7));
// HOLY SWORD (v3.37.140 — Josh's d20pfsrd link: paladin 4th, the class
// signature the kit lacked while carrying two off-book spells): the blade
// blazes with holy wrath — flat +2/+2 plus a +2d6 HOLY rider on every hit
// against EVIL (and Detect-Evil-marked) foes, riding the same channel as the
// Redeemer's enchantment (_holySword -> arcHoly in the swing).
_injectKitSpell('paladin', { key: 'holysword', name: 'Holy Sword', icon: '⚔️', cost: 'room', uses: 1, slvl: 4, minLevel: 13, effect: 'buff', target: 'self', sticky: true, buff: { toHit: 2, dmg: 2 }, holySword: true, sound: S.holy, desc: 'Your weapon BLAZES with holy wrath — +2 to hit and damage, and +2d6 HOLY on every hit against EVIL foes (Detect Evil marks count), for the rest of the room. (Paladin 4th — the class signature.)' });
// ANTIPALADIN SIGNATURE PAIR (v3.37.139 — Josh: 'antipal also get detect good...
// also get smite good. This should function opposite of smite evil. These are
// standard anti-paladin features'): the dark mirror of the paladin's pair,
// UNSHIFTED so the signature actions lead the pad (the v3.37.92 mandate).
// Smite Good bites only GOOD-aligned foes (the Heavenly Host, the Glorious
// Reclamation); Detect Good is the same honest scan as Detect Evil — it marks
// what actually radiates good and says how many foes do NOT.
if (KITS.antipaladin && Array.isArray(KITS.antipaladin.abilities) && !KITS.antipaladin.abilities.some(a => a && a.key === 'smitegood')) {
  KITS.antipaladin.abilities.unshift(
    { key: 'smitegood', name: 'Smite Good', icon: '🗡️', cost: 'room', uses: smiteUses, freeAction: true, effect: 'smite', smiteGood: true, target: 'self', sound: S.umbral, desc: 'A FREE action (no action cost): your strikes smite GOOD foes this room — +to-hit and +double your level to damage, but ONLY vs creatures of good alignment (angels, azatas, the Reclamation\'s crusaders). Use Detect Good first to see who qualifies. Once per 5 levels per room. (The dark mirror of Smite Evil.)' },
    { key: 'detectgood', name: 'Detect Good', img: '/dungeon/conditions/markedevil.webp', icon: '🎯', cost: 'free', freeAction: true, effect: 'detectevil', detectGood: true, target: 'aoe', sound: S.umbral, desc: 'Sweep the room with profane sight (a FREE action) — every foe that RADIATES GOOD is marked for your Smite Good, and you hear how many do not (no purchase for your smite there).' },
  );
}

// ── ORACLE SPONTANEITY — kit-copy normalization (v3.37.112) ────────────────────────
// Josh (cozy-pebble, playing Vasoriana): "Hold person is spent for this room?????
// It's a 2nd lvl spel... I think not!" The generated oracle kit bakes the CLERIC
// prayer list with its prepared-style 1/room caps — same override trap as Fly
// below (the hand-coded clone at KITS.oracle above converts them, then `KITS =
// _gen` swaps the object and the caps come back). An oracle is a full SPONTANEOUS
// caster: every leveled prayer converts to cost:'slot' here, AFTER the override,
// so it survives regeneration. Channel (no slvl) stays a room-metered class
// feature; Bless (cost:'run') stays the cast-once run-long blessing. Idempotent.
// TODO: fix the oracle rows in kit_abilities on the next DB regen, then delete.
if (KITS.oracle && Array.isArray(KITS.oracle.abilities)) {
  KITS.oracle.abilities = KITS.oracle.abilities.map(a =>
    (a && a.cost === 'room' && (a.slvl || 0) >= 1) ? { ...a, cost: 'slot', uses: undefined } : a);
}

// ── DRUID FORM SOUNDS + HAWK TALONS — kit-copy normalization (v3.37.116) ───────────
// Josh: "Wild shape is a goat. Attack in wild shape is a goat... a hawk can't
// wind a crossbow." The generated kits bake the yak placeholder into Tiger and
// Bear and leave Hawk Form WEAPONLESS (so an airborne druid drew the crossbow).
// Same override trap as Fly/oracle above — normalize AFTER the swap. Idempotent.
for (const _k of Object.values(KITS)) {
  if (!_k || !Array.isArray(_k.abilities)) continue;
  for (const _a of _k.abilities) {
    const _f = _a && _a.form; if (!_f) continue;
    if (_f.key === 'tiger') _f.sound = '/audio/tyrannosaur_low_roar_reverb.mp3';
    if (_f.key === 'bear')  _f.sound = '/audio/bear_growl_hit.mp3';
    if (_f.key === 'hawk')  _f.weapon = _f.weapon || 'form_hawk';
  }
}

// ── FLY IS A TOUCH SPELL — kit-copy normalization (2026-07-16) ─────────────────────
// v3.37.55 fixed SPELL.fly to target:'ally' (castable on allies, canHitFlyers), but the
// generated kits bake their OWN copies of every entry, and those still said
// target:'self' — so the fix never reached actual play. Same override trap as See
// Invisibility (v3.37.51). Josh, playing Draymus: "It gave me no option to apply it to
// anyone else but myself." Normalize every kit-borne Fly in place, keeping each kit's
// own cost/uses/minLevel; this also un-blocks the AI fly-an-ally branch, which looks
// for target:'ally' and could never fire. Idempotent: a regen'd DB entry that already
// says 'ally' passes through unchanged.
// TODO: fix the entries in kit_abilities on the next DB regen, then delete this block.
for (const _k of Object.values(KITS)) {
  if (!_k || !Array.isArray(_k.abilities)) continue;
  for (const _a of _k.abilities) {
    if (_a.key !== 'fly') continue;
    _a.target = 'ally';
    _a.canHitFlyers = true;
    _a.desc = SPELL.fly.desc;
  }
}

// Olbryn's STORM specialization — injected AFTER the generated-kit override so it
// survives regeneration. Base sorcerers are fire/force themed; these char-tagged
// lightning spells (only Olbryn sees them, gated by Dungeon._charAllows) make him the
// Staff-of-Lightning storm-sorcerer. Chain Lightning he already shares with every
// sorcerer. TODO: migrate into kit_abilities (char='Olbryn') when the DB is next regen'd.
if (KITS.sorcerer && Array.isArray(KITS.sorcerer.abilities)) {
  KITS.sorcerer.abilities.push(
    { ...spontaneousSpell(SPELL.shockinggrasp, 1), char: 'Olbryn' },
    { ...spontaneousSpell(SPELL.lightningbolt, 6), char: 'Olbryn' },
  );
}

// Draymus's NECROMANCY specialization — injected AFTER the generated-kit override (so
// it survives regeneration, like Olbryn's storm spec) and BEFORE the prepared→slot
// conversion below (so these leveled spells spend a slot like the rest of his book).
// char-gated to Draymus via Dungeon._charAllows: a deeper death arsenal than a generic
// wizard — Chill Touch, Enervation, Slay Living, ON TOP of the wizard's own death spells
// (darkness, cloudkill, finger of death, horrid wilting, wail of the banshee…).
// TODO: migrate into kit_abilities (char='Draymus') when the DB is next regen'd.
if (KITS.wizard && Array.isArray(KITS.wizard.abilities)) {
  KITS.wizard.abilities.push(
    { ...preparedSpell(SPELL.chilltouch, 1),  char: 'Draymus' },
    { ...preparedSpell(SPELL.enervation, 7),  char: 'Draymus' },
    { ...preparedSpell(SPELL.slayliving, 9),  char: 'Draymus' },
    // SUMMON UNDEAD I–IX — at least one summon at every spell level (Tobias). The
    // minLevel is the wizard character level that unlocks that spell level (2N−1).
    { ...preparedSpell(SPELL.summonundead1, 1),  char: 'Draymus' },
    { ...preparedSpell(SPELL.summonundead2, 3),  char: 'Draymus' },
    { ...preparedSpell(SPELL.summonundead3, 5),  char: 'Draymus' },
    { ...preparedSpell(SPELL.summonundead4, 7),  char: 'Draymus' },
    { ...preparedSpell(SPELL.summonundead5, 9),  char: 'Draymus' },
    { ...preparedSpell(SPELL.summonundead6, 11), char: 'Draymus' },
    { ...preparedSpell(SPELL.summonundead7, 13), char: 'Draymus' },
    { ...preparedSpell(SPELL.summonundead8, 15), char: 'Draymus' },
    { ...preparedSpell(SPELL.summonundead9, 17), char: 'Draymus' },
  );
}

// Jason's FORCE PUSH — the Force Pike's Dota-Force-Staff trick, char-gated to Jason.
// Injected after the generated-kit override (like Olbryn/Draymus) so it survives
// regeneration. He forgoes his own strike to shove a foe and set up his melee allies
// for free attacks. No slvl → not a spell slot; a room-limited class-feature-style
// action (3×/room; tune `uses` to taste).
if (KITS.cleric && Array.isArray(KITS.cleric.abilities)) {
  KITS.cleric.abilities.push(
    { key: 'forcepush', name: 'Force Push', icon: '🌬️', cost: 'room', uses: 3, effect: 'forcepush', target: 'enemy', sound: S.gust, char: 'Jason',
      desc: 'Shove a foe with the Force Pike — every melee ally who can act (not held, stunned, or asleep) gets a FREE attack against it. You forgo your own strike. 3× per room.' },
    // JASON'S SUMMON DEVIL line (Cleric of Asmodeus) — the infernal mirror of Draymus's
    // Summon Undead. Char-gated; leveled spells, so the prepared→slot conversion below turns
    // them into proper cleric-slot casts. minLevel = 2N−1 (the char level a cleric first casts
    // that spell level). Bot-Jason opens a fight by calling up his biggest devil (see the
    // generic summoner check in Dungeon._botAbility).
    { ...preparedSpell(SPELL.summondevil1, 5),  char: 'Jason' },
    { ...preparedSpell(SPELL.summondevil2, 7),  char: 'Jason' },
    { ...preparedSpell(SPELL.summondevil3, 9),  char: 'Jason' },
    { ...preparedSpell(SPELL.summondevil4, 11), char: 'Jason' },
    { ...preparedSpell(SPELL.summondevil5, 13), char: 'Jason' },
    { ...preparedSpell(SPELL.summondevil6, 15), char: 'Jason' },
    { ...preparedSpell(SPELL.summondevil7, 17), char: 'Jason' },
  );
}

// PF1 CAST LIMITS (prepared casters): a leveled spell spends a SLOT of its level
// (budget from slotsFor), NOT a per-room "one of each". Convert the prepared casters'
// leveled spells (cost:'room' WITH an slvl) to cost:'slot'; class FEATURES (Channel,
// Wild Shape, Smite, Lay on Hands — no slvl) and run/free spells (Bless, Mage Armor)
// are left alone. Applied to the LIVE kits, so it works whether they came from the
// DB-generated set or the hand-coded fallback. (Tobias 2026-06-22 — "more choices,
// fewer casts.")
const _PREPARED_CASTERS = new Set(['cleric', 'druid', 'wizard', 'paladin', 'ranger', 'antipaladin']);
for (const _cls of _PREPARED_CASTERS) {
  const _k = KITS[_cls]; if (!_k || !_k.abilities) continue;
  for (const _ab of _k.abilities) {
    if (_ab.cost === 'room' && _ab.slvl != null) { _ab.cost = 'slot'; delete _ab.uses; }
  }
}

const DEFAULT_KIT = KITS.fighter;
// Classes a human may pick in the dropdown. Ranger has a kit (Danger uses it)
// but isn't offered — its bow isn't in the staple weapon list.
// Every class with a real kit + feat tree is pickable (Josh asked where ranger was).
const SELECTABLE_CLASSES = ['fighter', 'barbarian', 'ranger', 'rogue', 'paladin', 'antipaladin', 'cleric', 'wizard', 'sorcerer', 'magus', 'inquisitor', 'bard', 'druid', 'oracle', 'monk', 'swashbuckler', 'gunslinger', 'slayer', 'cavalier', 'bloodrager', 'theurge'];   // theurge = the dual arcane+divine prepared caster (Celeb's class); its kit is the cleric+wizard union, built in game/dungeon/abilities.js for any cls==='theurge'
function kitFor(classKey) { return KITS[classKey] || DEFAULT_KIT; }
const isPoolClass = (cls) => POOL_CLASSES.has(cls);
const isCaster    = (cls) => CASTER_CLASSES.has(cls);

// ── COMMUNAL NAMES (v3.37.184 — Josh: 'the protection spells Olbryn carries at third level… are communal spells. But
// they do not say so. So I didn't prepare them because I thought, well, that's only for me… if it is going to act as
// a communal spell, it says so. If it is not, it does not'). Six buffs covered the WHOLE party under a single-target
// name. The rule: a spell whose book version protects ONE creature but which covers the party here carries
// '(Communal)', as Stoneskin / Protection from Evil / Darkvision already did; a buff without it is aimed at one ally
// or is the caster's own. Spells the book already makes party-wide (Bless, Prayer, Haste, the Mass spells) keep their
// book names. Runs AFTER the kits.generated override and every injection, over SPELL and every kit copy (the baked
// literals above are dead once KITS = _gen swaps the object). ──
// (communal names start)
const _COMMUNAL_KEYS = new Set(['protectcold', 'protectacid', 'protectelectricity', 'protectsonic', 'protectfire', 'greatermagicweapon']);
const _communalName = (a) => {
  if (!a || !a.party || !_COMMUNAL_KEYS.has(a.key) || /\(Communal\)/.test(String(a.name))) return;
  a.name = `${a.name} (Communal)`;
  a.desc = a.key === 'greatermagicweapon'
    ? `${a.desc || ''} (The book's Greater Magic Weapon enchants ONE weapon; this casting covers every ally's — a house version, hence the Communal name.)`
    : `${String(a.desc || '').replace('PF1 Protection from Energy', 'PF1 Communal Protection from Energy')} In the book the single-target spell is 3rd level and the communal one 4th (ranger: 2nd and 3rd).`;
};
for (const _a of Object.values(SPELL)) _communalName(_a);
for (const _k of Object.values(KITS)) { if (_k && Array.isArray(_k.abilities)) for (const _a of _k.abilities) _communalName(_a); }
// (end communal names)
// (grapple words start) v3.37.185 — PF1's two tiers (Toby: 'use the book's rules for grapple'). The kit copies come
// from kits.generated.js, so the words are set here, after the override.
const _GRAPPLE_DESC = 'Seize a foe: your CMB against its CMD. A success GRAPPLES it: minus 2 to its attacks, minus 2 to its AC, and it cannot get away from you; on its turn it fights you or tries to break out. The grab deals no damage. The hold lasts one of its turns: Grapple the same foe again on your next turn (plus 5 to keep a hold) to PIN it, helpless, minus 6 AC, able only to struggle; Grapple a pinned foe again to crush it for your weapon damage with no attack roll. Fail a renewal and it breaks loose; do anything else and the hold ends. While you hold a foe you are minus 2 AC yourself. No grappling the incorporeal.';
for (const _k of Object.values(KITS)) { if (_k && Array.isArray(_k.abilities)) for (const _a of _k.abilities) if (_a && _a.effect === 'grapple') _a.desc = _GRAPPLE_DESC; }
_GRAPPLE_MV.desc = _GRAPPLE_DESC;
// (end grapple words)
// ── SPELLS KNOWN (v3.37.164 — Josh: 'it lets me choose every spell in that level… I should get a hard
// stop'). PF1 CRB Table 3-15 (sorcerer; the oracle shares it) and Table 3-4 (bard; the inquisitor
// shares it) — spells KNOWN per spell level 1..9, cantrips excluded. A sorcerer's BLOODLINE spell
// (one per spell level, gained at class level 2×slvl+1) and an oracle's MYSTERY spell (at 2×slvl)
// are modeled as one extra free pick at that level — the engine has no bloodline/mystery lists.
// (spells known start)
const SORC_KNOWN_BY_LEVEL = {
  1: [2], 2: [2], 3: [3], 4: [3, 1], 5: [4, 2], 6: [4, 2, 1], 7: [5, 3, 2], 8: [5, 3, 2, 1], 9: [5, 4, 3, 2], 10: [5, 4, 3, 2, 1],
  11: [5, 5, 4, 3, 2], 12: [5, 5, 4, 3, 2, 1], 13: [5, 5, 4, 4, 3, 2], 14: [5, 5, 4, 4, 3, 2, 1], 15: [5, 5, 4, 4, 4, 3, 2],
  16: [5, 5, 4, 4, 4, 3, 2, 1], 17: [5, 5, 4, 4, 4, 3, 3, 2], 18: [5, 5, 4, 4, 4, 3, 3, 2, 1], 19: [5, 5, 4, 4, 4, 3, 3, 3, 2], 20: [5, 5, 4, 4, 4, 3, 3, 3, 3],
};
const BARD_KNOWN_BY_LEVEL = {
  1: [2], 2: [3], 3: [4], 4: [4, 2], 5: [4, 3], 6: [4, 4], 7: [5, 4, 2], 8: [5, 4, 3], 9: [5, 4, 4], 10: [5, 5, 4, 2],
  11: [6, 5, 4, 3], 12: [6, 5, 4, 4], 13: [6, 5, 5, 4, 2], 14: [6, 6, 5, 4, 3], 15: [6, 6, 5, 4, 4],
  16: [6, 6, 5, 5, 4, 2], 17: [6, 6, 6, 5, 4, 3], 18: [6, 6, 6, 5, 4, 4], 19: [6, 6, 6, 5, 5, 4], 20: [6, 6, 6, 6, 5, 5],
};
/** { <spellLevel>: spells KNOWN cap } for a spontaneous caster at a class level (null = not spontaneous). */
function knownCapsFor(cls, level, bloodline) {   // v3.37.169: bloodline = a real CRB bloodline is picked (its bonus spells replace the +1 free pick)
  if (!SPONTANEOUS_CLASSES.has(cls)) return null;
  const lvl = Math.max(1, Math.min(20, level || 1));
  const row = ((cls === 'bard' || cls === 'inquisitor') ? BARD_KNOWN_BY_LEVEL : SORC_KNOWN_BY_LEVEL)[lvl] || [];
  const out = {};
  row.forEach((n, i) => { const sl = i + 1; let cap = n; if (cls === 'sorcerer' && !bloodline && lvl >= 2 * sl + 1) cap += 1; if (cls === 'oracle' && lvl >= 2 * sl) cap += 1; out[sl] = cap; });
  return out;
}
// (end spells known)
// ── RACIAL SPELL-LIKE ABILITIES (v3.37.163 — Josh: 'I also have a racial feature where they can cast
// darkness once per day'). Once per DUNGEON here (PF1: 1/day). Not spellbook entries — no slot, no
// prep: `sla: true` bypasses the loadout gate; `slaLevel` keeps the PF1 spell level for the DC and SR.
// (race sla start)
const _sla = (base, patch) => { const o = { ...base, ...patch, sla: true, cost: 'run', uses: 1, slaLevel: base.slvl }; delete o.slvl; delete o.minLevel; return o; };
const RACE_SLA = {
  drow:     [_sla(SPELL.darkness,     { key: 'sla_darkness',     name: 'Darkness (drow blood)',      desc: 'Your drow blood calls down Darkness once per dungeon (PF1: 1/day) — a RANDOM 1d4+1 foes are swallowed for two rounds, unable to act or be hit. Foes with darkvision see through it; your own darkvision does too.' }),
             _sla(SPELL.faeriefire,   { key: 'sla_faeriefire',   name: 'Faerie Fire (drow blood)',   desc: 'Your drow blood limns every foe in pale light once per dungeon (PF1: 1/day) — any INVISIBLE foe is revealed for the room, no save.' })],
  tiefling: [_sla(SPELL.darkness,     { key: 'sla_darkness',     name: 'Darkness (tiefling blood)',  desc: 'Your fiendish blood calls down Darkness once per dungeon (PF1: 1/day) — a RANDOM 1d4+1 foes are swallowed for two rounds, unable to act or be hit. Foes with darkvision see through it; so do you.' })],
  aasimar:  [_sla(SPELL.daylight,     { key: 'sla_daylight',     name: 'Daylight (aasimar blood)',   desc: 'Your celestial blood calls up Daylight once per dungeon (PF1: 1/day): every magical darkness on the field lifts, and no lesser darkness can form here for the rest of the room.' })],
  ifrit:    [_sla(SPELL.burninghands, { key: 'sla_burninghands', name: 'Burning Hands (ifrit blood)', desc: 'Your elemental blood breathes a fan of flame once per dungeon (PF1: 1/day) — Burning Hands at your level.' })],
};
// (end race sla)
module.exports = {
  RACE_SLA, knownCapsFor, SORC_KNOWN_BY_LEVEL, BARD_KNOWN_BY_LEVEL,
  KITS, SPELL, DEFAULT_KIT, SELECTABLE_CLASSES, CASTER_CLASSES, SPONTANEOUS_CLASSES, SLVL_BY_KEY,
  CANTRIPS, CANTRIP_BY_KEY,
  kitFor, isPoolClass, isCaster, isSpontaneous, imgFor,
  spellSlots, spontaneousSlots, slotsFor, roomUses, diceCount, channelUses, smiteUses,
};
