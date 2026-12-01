/**
 * game/dungeon/abilities.js — the HERO ABILITY SYSTEM: everything a hero can
 * DO on their turn. Factory mixin on Dungeon.prototype: _useAtwill (Melee/
 * Ranged modes) / _basicAttack / _playerAttack (+ _attackOffsets, cleave,
 * spirit weapon, bow feats), _useAbility + the effect dispatcher, every _ab*
 * handler (spells, maneuvers, domain powers), the castable/loadout/domain
 * plumbing (_computeCastable/_domainSetup/_abilitiesFor + the Spellbook,
 * Domain and progression picker actions), spell math (_spellDC/_spellDice/
 * _rollSpell/_slotLevelFor) and PF1 Spell Resistance (_srBlocks/_srBlocksHero),
 * plus the shared resolution helpers that rode along (_enemyTargets/_enemyAC/
 * _enemySave/_saveVs, dispel checks).
 * PF1CORE: the pure math (_spellDC, SR checks, _spellDice scaling, dispel
 * eligibility) migrates coreward in the consolidation sweep — targeting,
 * narration and turn glue stay here.
 * Factory takes Dungeon tuning consts + tiny shared predicates (see the
 * destructure below). 2026-07-04: born in the Phase-2 mixin split — bodies
 * moved VERBATIM from Dungeon.js (seam 4 of 4).
 */
const db = require('../../persistence/db');
const { weaponOf, SND, dRoll, dRollN, pick } = require('../combat');
const { kitFor, roomUses, isPoolClass, isCaster, isSpontaneous, spellSlots, slotsFor, diceCount, CANTRIPS, CANTRIP_BY_KEY, RACE_SLA, knownCapsFor } = require('../../pf1data/abilities');   // RACE_SLA (v3.37.163) — guarded below: PGM's pf1core may lag
const { babFor, weaponProficient, NON_PROFICIENT_PENALTY } = require('../../pf1data/classes');
const { crToNum, SIZE_RANK, SIZE_NAME, MONK_SFX } = require('../../pf1data/monsters');
const RACES = require('../../pf1data/races');
const { DOMAINS, maxDomainsFor } = require('../../pf1data/domains');
const BLOOD = require('../../pf1data/bloodlines');   // v3.37.169: sorcerer bloodlines (CRB)
const { SPELL: _SPELL } = require('../../pf1data/abilities');
const { fighterFeats, teamworkGrants, TEAMWORK } = require('../../pf1data/feats');
// v3.37.188: a bloodline's bonus spell may be defined only inside a class kit (Bless and Bull's Strength on the cleric,
// Heroism and Hideous Laughter on the bard, Entangle on the druid, Haste and Mage Armor on the wizard). _SPELL alone
// called those 'spells the engine lacks'. _spellAny reads _SPELL first, then the first caster kit that carries the key.
let _kitSpellIdx = null;
function _spellAny(k) {
  if (_SPELL && _SPELL[k]) return _SPELL[k];
  if (!_kitSpellIdx) {
    _kitSpellIdx = {};
    for (const c of ['sorcerer', 'wizard', 'cleric', 'druid', 'bard', 'oracle', 'inquisitor', 'magus', 'witch', 'shaman', 'summoner', 'paladin', 'ranger', 'antipaladin', 'bloodrager']) {
      let kit = null; try { kit = kitFor(c); } catch (_) { kit = null; }
      for (const a of ((kit && kit.abilities) || [])) if (a && a.key && a.slvl != null && !a.char && !_kitSpellIdx[a.key]) _kitSpellIdx[a.key] = a;
    }
  }
  return _kitSpellIdx[k] || null;
}
const loadouts = require('../../pf1data/loadouts');
const banter = require('../../bot/banter');

// BATTLE DANCE (Dawnflower Dervish) — a bard whose Inspire Courage does NOT aid
// allies but affects ONLY himself, at DOUBLE value. Keyed by player_id. Femmik
// Embersword is the Dervish; see _maintainBardSongs. (House style: same shape as
// UNDEAD_HEROES / the finesse-weapon sets.)
const BATTLE_DANCERS = new Set(['femmik embersword']);

// ── DOMAIN granted powers (DOMAINS-DESIGN.md §2/§3.3) ───────────────────────
// The ACTIVE powers, injected as synthetic room-cost abilities AFTER the class
// kit (_abilitiesFor) so the existing slot-index pipeline (buttons, blind menu,
// uses display) carries them for free. Uses = 3 + Wis per room (PF1 "3+Wis/day";
// the room is the game's day). Passive auras (Healing/Sun) and the auto-firing
// Liberation pool are flags set in _domainSetup, not entries here.
const DOM_USES = (lvl, m) => 3 + Math.max(0, (m && m.mods && m.mods.wis) || 0);
const DOMAIN_POWERS = {
  attackbuff: { key: 'dom_strength', name: 'Strength Surge', icon: '💪', cost: 'room', effect: 'domstrike', target: 'self', uses: DOM_USES, sound: '/audio/spell_buff_invoke.mp3', desc: 'Domain (Strength): surge with divine might — +½ level to hit AND damage on your next attack action.' },
  smite:      { key: 'dom_war', name: 'Battle Rage', icon: '⚔️', cost: 'room', effect: 'domsmite', target: 'self', uses: DOM_USES, sound: '/audio/spell_buff_invoke.mp3', desc: 'Domain (War): a battle-blessing — +level damage on your next attack action.' },
  reroll:     { key: 'dom_luck', name: 'Good Fortune', icon: '🍀', cost: 'room', effect: 'domfortune', target: 'self', uses: DOM_USES, sound: '/audio/spell_buff_invoke.mp3', desc: 'Domain (Luck): fortune favors you — your next MISSED attack is rerolled (keep the better).' },
  saveward:   { key: 'dom_protection', name: 'Resistant Touch', icon: '🛡️', cost: 'room', effect: 'domward', target: 'ally', uses: DOM_USES, sound: '/audio/spell_buff_invoke.mp3', desc: 'Domain (Protection): ward an ally (or yourself) — +2 on ALL saves for 3 rounds.' },
  bleed:      { key: 'dom_death', name: 'Bleeding Touch', icon: '💀', cost: 'room', effect: 'dombleed', target: 'self', uses: DOM_USES, sound: '/audio/spell_buff_invoke.mp3', desc: 'Domain (Death): your next hit opens a wound that BLEEDS 1d6 each round until the foe falls.' },
  copycat:    { key: 'dom_trickery', name: 'Copycat', icon: '🎭', cost: 'room', effect: 'mirrorimage', target: 'self', uses: DOM_USES, sound: '/audio/spell_invisibility.mp3', desc: 'Domain (Trickery): conjure shimmering mirror-image decoys that soak incoming attacks (Copycat).' },
};

// THE THEURGE KIT (Kobold Press, Open Design — Tobias 2026-07-04): a dual
// arcane+divine PREPARED caster with the WIDEST spell selection in the game. The
// kit is the UNION of the real cleric (divine, WIS-based DCs) and wizard (arcane,
// INT-based DCs) kits — shallow COPIES tagged with `dcStat` (which ability score
// sets each save DC — see _spellDC) and `side` ('divine'/'arcane', so Spell
// Synthesis can pair one of each). No channel, no domains — a theurge isn't a
// cleric, so those grant paths never fire. Built once and memoized, but it reads
// kitFor() live so it tracks any future kit edit. Buff/dispel-forward by the nature
// of the source kits. Used by ANY cls==='theurge' (Celeb is the archetype; humans
// may now pick theurge) — NOT char-gated, so it works for every theurge.
// Metamagic auto-variants and martial feat-buffs are filtered out.
const THEURGE_SKIP = new Set(['channel', 'deadlyaim', 'powerattack', 'magicmissile_quick', 'fireball_int', 'fireball_emp', 'scorch_emp', 'cone_max', 'disint_max']);   // no channel (he isn't a cleric); drop metamagic auto-variants + martial feat-buffs
// v3.37.167 (Josh, proud-compass: Celeb spent a 6th-level slot on Mass Eagle's Splendor for a party of two
// bloodragers, a cleric and himself — 'we don't need a higher will save… it really made no sense'): the
// PRIMARY casters of each casting stat. The 4-level casters (paladin, antipaladin, ranger, bloodrager)
// cast self-buffs — +2 to a save DC they never roll is nothing — so they don't count; the theurge
// counts for Int and Wis.
const CAST_STAT_PRIMARY = { cha: ['sorcerer', 'bard', 'oracle', 'summoner'], int: ['wizard', 'magus', 'alchemist', 'investigator', 'witch', 'arcanist', 'theurge'], wis: ['cleric', 'druid', 'inquisitor', 'shaman', 'warpriest', 'hunter', 'theurge'] };
let _theurgeKit = null;
function theurgeKit() {
  if (_theurgeKit) return _theurgeKit;
  const cleric = kitFor('cleric').abilities.filter(a => !THEURGE_SKIP.has(a.key));
  const wizard = kitFor('wizard').abilities.filter(a => !THEURGE_SKIP.has(a.key));
  const cKeys = new Set(cleric.map(a => a.key)), wKeys = new Set(wizard.map(a => a.key));
  const seen = new Set(), out = [];
  const add = (a, dfltSide) => {
    if (seen.has(a.key)) return; seen.add(a.key);
    // A spell on BOTH class lists (Dispel Magic, Protection from Evil, Hold
    // Person…) is 'both' — it fills whichever HALF of his prepared casts he needs,
    // and its save DC rides his BETTER casting stat ("counts however he needs it").
    const both = cKeys.has(a.key) && wKeys.has(a.key);
    out.push({ ...a, side: both ? 'both' : dfltSide, dcStat: both ? 'best' : (dfltSide === 'arcane' ? 'int' : 'wis') });   // no char gate — any theurge (Celeb or a human) may cast these
  };
  for (const a of cleric) add(a, 'divine');
  for (const a of wizard) add(a, 'arcane');
  _theurgeKit = out;
  return _theurgeKit;
}

// SLAYER — Studied Target (ACG). A SWIFT-action mark (freeAction, no use limit):
// the slayer reads a foe's guard, and every attack they make against that MARKED
// foe gains +N insight to hit AND damage (N = 1 + 1 per 5 levels → +1/+2/+3/+4/+5
// at 1/5/10/15/20). Re-study any turn to switch foes; it holds until then or the
// room ends. Injected into the slayer kit (see _abilitiesFor); the bonus lands in
// _swingVsAC (attacker.studiedId === target.uid → studiedN).
const STUDIED_TARGET = { key: 'studiedtarget', name: 'Studied Target', icon: '🎯', cost: 'free', effect: 'studytarget', target: 'enemy', freeAction: true, desc: 'SWIFT: study a foe — +N to hit & damage against it (N = 1 + 1 per 5 levels). Re-study any turn to switch marks; lasts until then or the room ends.' };
// CAVALIER — Challenge: swear an oath against ONE foe; every strike against it deals
// +your cavalier level in DAMAGE this room (applied in _swingVsAC via challengedId/
// challengeN). A ROOM-cost ability (uses scale: 1 + 1 per 4 levels), so it's a
// limited, focused kill-order (unlike the slayer's at-will Studied Target).
const CHALLENGE = { key: 'challenge', name: 'Challenge', icon: '⚔️', cost: 'room', uses: (lvl) => ((lvl || 1) >= 4 ? 2 + Math.floor(((lvl || 1) - 4) / 3) : 1), effect: 'challenge', target: 'enemy', freeAction: true, sound: '/audio/taunt_predator.mp3', desc: 'SWIFT ACTION — name ONE foe your quarry, then STILL attack (or act) the same turn: every strike you land on it this room deals +your level in bonus damage. While your challenge stands you take −2 AC against everyone EXCEPT your quarry (PF1). Uses per room: 1, +1 at level 4 and every 3 levels after (RAW).' };
// ORDER OF THE FLAME (Lord Gweyir) — a FREE, unlimited challenge-and-strike in one. Char-gated;
// applies his CURRENT glory stack (+2×N damage / −2×N AC), then attacks; a KILL grows the stack
// for next turn. Chain kills (fodder is fair game!) to pump it, then unleash on a real threat.
const GLORIOUS_CHALLENGE = { key: 'gloriouschallenge', name: 'Glorious Challenge', icon: '🔥', cost: 'free', freeAction: true, effect: 'gloriouschallenge', target: 'enemy', sound: '/audio/draugr_shout03_burning.mp3', char: 'Lord Gweyir', desc: 'ORDER OF THE FLAME — SWIFT ACTION: mark ONE foe with a glorious challenge, then attack or Cleave as usual THE SAME TURN — every blow you land on the mark carries the bonus (spoken as +N challenge). THE LAW: down your marked foe WITH YOUR OWN BLOW to bank a CHARGE, then you may glorious challenge the next — each banked charge escalates the next mark by +2 morale damage and −2 to your AC, compounding. While your mark still stands you cannot bellow at another. An ally stealing the kill frees the mark but banks nothing. Streak resets each room. Free, unlimited, does not spend your Challenge uses.' };
// TACTICIAN (all cavaliers — reworked v3.37.92 to PF1 RAW, Tobias: "function like a
// buff that the cavalier can grant… he chooses which one he shares… lasts the rest
// of that room"): a standard action that SHARES one of the cavalier's own teamwork
// feats with the WHOLE party for the room (everyone counts as having it — see
// _twkActive's share check). Auto-picks his best by priority; an explicit
// payload.featKey wins (the choose-a-feat picker UI rides on this). Uses 1/2/3 at
// L1/9/17 (PF1's per-day, per-room here).
const TACTICIAN = { key: 'tactician', name: 'Tactician: Share a Teamwork Feat', icon: '🚩', cost: 'room', uses: (lvl) => ((lvl || 1) >= 17 ? 3 : (lvl || 1) >= 9 ? 2 : 1), effect: 'tactician', target: 'self', freeAction: true, sound: '/audio/spell_buff_invoke.mp3', desc: 'MOVE ACTION (house rule — PF1 says standard): drill the party and STILL attack this same turn. ONE of YOUR teamwork feats is shared with every ally for the REST OF THIS ROOM ONLY — re-drill each room. The share is announced with what the feat does. Your best is picked automatically for now; a chooser is coming. Your OWN feats always work alongside a partner regardless — the L readout shows what is live.' };
// ORDER OF THE FLAME order ability — BLAZE OF GLORY (L15). PF1: a standard action for Cha-mod
// rounds granting +4 to attack (among movement perks that don't apply on the abstract grid);
// modeled here as a once-per-room self-buff of +4 to hit for the rest of the room. Char-gated +
// minLevel 15 like the other Flame deeds. (Foolhardy Rush L2 & Daunting Success L8 are passives
// wired in Dungeon.js: _isFlameCavalier / openDoor / _rollInitiative / _dauntingSuccess.)
const BLAZE_OF_GLORY = { key: 'blazeofglory', name: 'Blaze of Glory', icon: '☄️', cost: 'room', uses: 1, minLevel: 15, effect: 'buff', target: 'self', buff: { toHit: 4 }, sticky: true, freeAction: true, char: 'Lord Gweyir', sound: '/audio/draugr_shout03_burning.mp3', desc: 'ORDER OF THE FLAME (L15) — SWIFT ACTION (house rule; PF1 says standard): blaze up in a final surge of glory — +4 to ALL your attacks for the rest of the room, and you STILL act this turn. It is a buff on you, not an attack: after lighting it, aim your own strikes as usual. Once per room.' };

// Signature Spell Strike sounds per magus (keyed by dungeon nickname). Human
// magi (and any unlisted magus) fall back to the spell's default electric zap.
const MAGUS_SPELLSTRIKE_SFX = {
  Kate:    '/audio/spellstrike_boudicca.mp3',     // Kate Blackwood — "boudicca" battle cry
  Vaughan: '/audio/spellstrike_vaughan.mp3',      // Vaughan — Genji-style sword ult
  Toni:    '/audio/spellstrike_toni.mp3',         // Toni — arcane sword-lightning yell
};

module.exports = ({ ABILITY_MOD, CAST_MOD, SICKENED_PENALTY, SICKENED_ROUNDS, BLIND_ROUNDS, HIGH_GROUND_AC, EFFECT_CL_FLOOR, mindImmune, fightsNatural, isSneakClass, titleCase, ccd, stepDamage }) => ({
  // ── Ability system ───────────────────────────────────────────────────────
  // At-will: a weapon swing (martials) or a cantrip (full casters), every turn.
  // MELEE / RANGED buttons (Tobias 2026-07-03) send an explicit payload.mode:
  //   'melee'  → your weapon swing; REFUSED (action kept) if your weapon is
  //              ranged — switch weapons at the door instead.
  //   'ranged' → a caster's cantrip ray, a ranged weapon's shot, or the backup
  //              crossbow / signature sidearm for a melee martial.
  //   no mode  → the old smart auto (blind A key, queues, bots, AFK swings).
  _useAtwill(m, payload) {
    if (!m.greaterInvis) m.invisible = false; m.sanctuary = false;   // attacking breaks Invisibility — but NOT Greater Invisibility
    const mode = payload && payload.mode;
    if (mode === 'melee') {
      const w = weaponOf(m.gear, m.weaponKey);
      if (w.ranged) return { ok: false, error: `your ${w.label || m.weaponKey} is a RANGED weapon — use the Ranged attack (or switch weapons between runs)` };
      return this._playerAttack(m, payload.targetUid);
    }
    if (mode === 'ranged') {
      const at = kitFor(m.cls).atwill;
      if (at && at.effect === 'bolt') return this._abBolt(m, this._activeCantrip(m, payload.targetUid, at), payload.targetUid);
      return this._playerAttack(m, payload.targetUid, false, { forceRanged: true });
    }
    return this._basicAttack(m, payload.targetUid);
  },
  // The basic attack for any combatant (human input, bot turn, or AFK auto-swing)
  // — a caster's cantrip ray, or a weapon swing. A barbarian's swing chain-cleaves
  // (drops a foe → carve into a random next one). Chosen foe is first; chains random.
  _basicAttack(m, targetUid) {
    const forced = this._forcedFoe(m);   // taunted → attack is dragged onto the taunter
    if (forced) targetUid = forced.uid;
    const at = kitFor(m.cls).atwill;
    if (at && at.effect === 'bolt') return this._abBolt(m, this._activeCantrip(m, targetUid, at), targetUid);
    // Barbarians, and fighters with Improved Cleave (level 9+), carve through —
    // every foe their swing FELLS grants another swing (chains on kills only).
    // AZWRAITH takes Cleave EARLY (Tobias's spec: "cleave and improved cleave at pretty
    // early points") — he carves from level 4, ahead of the standard fighter ladder.
    if (m.cls === 'barbarian' || fighterFeats(m.cls, m.level, this._isRanged(m)).impCleave || (m.playerId === 'azwraith' && (m.level || 1) >= 4)) {
      const e = this.enemies.find(x => x.uid === targetUid && x.hp > 0) || this._targetableEnemies()[0];   // fall back to a REAL foe, never a summoned ally
      // Cleave is a MELEE sweep — vs an airborne target fall through to the
      // normal attack path (which draws the backup crossbow); no carving at the sky.
      if (e && !this._canReach(m, e)) return this._playerAttack(m, targetUid);
      // v3.37.182 (Josh, run merry-mirror, a level 19-20 fighter with a greataxe: 'I can only cleave… if I wanna really
      // concentrate on a bad boy I don't wanna cleave, I wanna beat the shit out of one guy' — 65 of his 78 actions read
      // 'cleaves', and every plain Attack was ONE swing): a carver's Attack was always the sweep, so a fighter from 9 and
      // a barbarian NEVER got their iterative attacks. PF1: Cleave is a standard action, the full attack is its
      // alternative. Staying on the SAME foe as last turn is now the full attack every other martial gets (iteratives,
      // redirecting when the foe drops); a NEW target is still the sweep that carves on through a kill.
      if (e && m._lastAtkTarget === e.uid) return this._playerAttack(m, e.uid);
      if (e) return this._cleaveSweep(m, e, { followThrough: false });
      return;
    }
    return this._playerAttack(m, targetUid);
  },
  // One of the class's abilities (slot index). Gates on level + cost:
  //   'pool' → spend a shared spell slot; 'room' → spend its own use; 'free' → unlimited.
  _useAbility(m, slot, payload) {
    const ab = this._abilitiesFor(m)[slot];   // class kit + injected domain powers
    if (!ab) return { ok: false, error: 'no such ability' };
    if (!this._charAllows(ab, m)) return { ok: false, error: 'not your ability' };   // char-gated form (e.g. Rissa's Beast Mode)
    if (!this._loadoutAllows(ab, m)) return { ok: false, error: `${ab.name} isn't prepared` };   // PHASE C: prepared/known loadout gate
    const lvl = m.level || 1;
    if (ab.minLevel && lvl < ab.minLevel) return { ok: false, error: `${ab.name} needs level ${ab.minLevel}` };
    if (m.transformed && ab.slvl >= 1) return { ok: false, error: 'Transformation has made you a warrior — no spells until the room ends (PF1).' };   // v3.37.161
    // Raise Dead / Resurrection are powerful rituals — only between rooms (out of
    // combat), EXCEPT the between-rounds ritual window (_endOfRoundRaise).
    if (ab.raiseDead && this.status === 'combat' && !this._roundRaise) return { ok: false, error: `${ab.name} can only be cast between rooms or as a round turns, not mid-round.` };
    // Dropping a Wild Shape form you're already in is FREE (no use spent, always allowed).
    const formOff = ab.effect === 'form' && ab.form && m.form && m.form.key === ab.form.key;
    if (ab.cost === 'pool' && (m.spellPool || 0) <= 0) return { ok: false, error: 'out of spell casts this room' };
    if (ab.cost === 'slot' && !this._slotAvail(m, ab, ab.slvl)) return { ok: false, error: (m.cls === 'theurge' && ab.side && ab.side !== 'both') ? `no ${ab.side} level-${ab.slvl || '?'} casts left this room` : `no level-${ab.slvl || '?'} spell slots left this room` };
    if (ab.cost === 'room' && !formOff && ((m.abilityUses && m.abilityUses[ab.key]) || 0) <= 0) return { ok: false, error: `${ab.name} is spent for this room` };
    if (ab.cost === 'run'  && ((m.runAbilityUses && m.runAbilityUses[ab.key]) || 0) <= 0) return { ok: false, error: `${ab.name} is already cast for this dungeon` };
    // Don't waste Sleep/Fascinate on a foe that's already asleep OR fascinated —
    // they share the same "out of the fight" state, so re-casting either one on
    // an already-entranced foe is wasted. Refuse the cast (the slot is kept) when
    // every chosen target is already down. Bots already pick un-CC'd foes; this
    // guards manual casts and the all-CC'd edge case.
    if (ab.effect === 'sleep' || ab.effect === 'fascinate') {
      const picked = this._enemyTargets(payload, ab.maxTargets || 3);
      if (picked.length && picked.every(e => e.fascinated)) return { ok: false, error: 'those foes are already asleep or fascinated' };
    }
    // EXPLICITLY-TARGETED buff / dispel: refuse — keeping the slot — when the
    // chosen target is invalid (an ally already wearing the buff, or a target
    // with no magic to dispel). The reason goes back to the caster as a toast
    // and is SPOKEN in blind mode. With no explicit target the cast falls
    // through to the same smart auto-pick the AI uses.
    if (payload && (payload.allyUid || payload.targetUid)) {
      const pickedId = payload.allyUid || payload.targetUid;
      if (ab.effect === 'buff' && ab.target === 'ally' && ab.sticky) {
        const t = this.livingParty().find(a => a.playerId === pickedId);
        if (t) {
          const flag = ab.persist ? 'runBuffApplied' : 'buffApplied';
          if (t[flag] && t[flag][ab.key]) return { ok: false, error: `${t.nickname} already has ${ab.name}` };
        }
      }
    }
    // DISPEL MAGIC targeting: an EXPLICIT pick (ally to un-debuff OR foe to
    // un-buff) is honored; an invalid pick is refused. With NO pick the cast
    // auto-targets the smartest option, but is REFUSED — slot kept — when there
    // is nothing to dispel ANYWHERE (no hostile magic on the party, no
    // enchantments on the foes). The reason is toasted + spoken in blind mode.
    if (ab.effect === 'cleanse') {
      const allyAfflicted = (a) => (a.paralyzed > 0) || (a.slowed > 0) || (a.blinded > 0);   // dispel/remove-paralysis candidates: SPELL effects (any paralysis passes here — Remove Paralysis takes non-spell paralysis too; _abCleanse sorts out which spell may clear what)
      const foeEnchanted = (e) => (e.hasted > 0) || !!(e.precast && e.precast.length) || !!e.invisible || (e.images > 0) || !!e.flyCast
        || !!(e.buffs && ((e.buffs.toHit || 0) > 0 || (e.buffs.dmg || 0) > 0 || (e.buffs.ac || 0) > 0 || (e.buffs.bonusDice || 0) > 0));
      const pickedId = payload && (payload.allyUid || payload.targetUid);
      if (pickedId) {
        const ta = this.livingParty().find(a => a.playerId === pickedId);
        const te = !ta && this.enemies.find(e => e.uid === payload.targetUid && e.hp > 0 && !e.summoned);
        if (ta && !allyAfflicted(ta)) return { ok: false, error: `${ta.nickname} has no hostile magic on them to dispel` };
        if (te && !foeEnchanted(te)) return { ok: false, error: `${te.name} has no enchantment to strip` };
      } else if (!this.livingParty().some(allyAfflicted) && !this._targetableEnemies().some(foeEnchanted)) {
        return { ok: false, error: 'nothing to dispel — no hostile magic on the party and no enchantments on the foes' };
      }
    }
    // DISARM only works on a manufactured weapon — refuse (keeping the action) vs a
    // foe that fights with natural weapons / unarmed (claws, fangs, fists). The
    // reason is toasted + spoken in blind mode.
    if (ab.effect === 'disarm') {
      const tgt = this._oneEnemy(payload);
      if (tgt && fightsNatural(tgt)) return { ok: false, error: `${tgt.name} fights with natural weapons — there's nothing to disarm.` };
    }
    // BANISHMENT only works on OUTSIDERS (PF1) — refuse (keeping the slot) vs a
    // creature of this world; the reason is toasted + spoken in blind mode.
    if (ab.onlyOutsiders) {
      const tgt = this._oneEnemy(payload);
      if (tgt && !(tgt.type === 'outsider' || /demon|devil|daemon|fiend/i.test(tgt.name || ''))) {
        return { ok: false, error: `${ab.name} only banishes OUTSIDERS — ${tgt.name} is of this world.` };
      }
    }
    // HOLD PERSON only seizes HUMANOIDS (PF1 RAW, Tobias 2026-07-03) — refuse
    // (keeping the slot) vs beasts, dragons, monstrous humanoids and worse.
    if (ab.onlyHumanoids) {
      const tgt = this._oneEnemy(payload);
      if (tgt && !this._isHumanoid(tgt)) {
        return { ok: false, error: `${ab.name} only holds HUMANOIDS — ${tgt.name} is no person.` };
      }
    }
    // UNDEATH TO DEATH only unmakes the UNDEAD (v3.37.124) — refuse, keeping the slot.
    if (ab.onlyUndead) {
      const tgt = this._oneEnemy(payload);
      if (tgt && tgt.type !== 'undead' && !/skelet|zombie|wraith|ghost|lich|vampire|wight|ghoul|ghast|shadow/i.test(tgt.name || '')) {
        return { ok: false, error: `${ab.name} only unmakes the UNDEAD — ${tgt.name} still lives.` };
      }
    }
    // DEATH EFFECTS need a LIVING target (v3.37.126, Josh, shielded-beaver:
    // Destruction on a Vampire Priest BURNED the slot for 'no living soul
    // answers'): refuse pre-cast — slot kept — and TEACH the PF1 rule.
    if (ab.effect === 'savedie' && !ab.onlyUndead) {
      const tgt = this._oneEnemy(payload);
      if (tgt && (tgt.type === 'undead' || tgt.type === 'construct' || /golem|skelet|zombie|wraith|ghost|lich|vampire|wight|ghoul|ghast|shadow|ooze|elemental/i.test(tgt.name || ''))) {
        return { ok: false, error: `${ab.name} is a death effect — ${tgt.name} has no life to end (PF1: undead, constructs, oozes and elementals are immune). Your slot is kept.` };
      }
    }
    // POWER WORDS reach only so much life (PF1's HP caps, v3.37.124) — an over-cap
    // target refuses the cast, slot kept (enemy HP is already public on the cards).
    if (ab.pwCap) {
      const tgt = this._oneEnemy(payload);
      if (tgt && tgt.hp > ab.pwCap) return { ok: false, error: `${tgt.name} holds too much life (${tgt.hp} HP) — ${ab.name} fells only creatures at ${ab.pwCap} HP or less.` };
    }
    // MELEE MANEUVERS need to physically REACH the foe — a grounded hero can't
    // trip / disarm / bull rush / grapple / feint a flyer on the wing (Josh: you
    // could cheat down airborne sorcerers & dragons with these). Unlike a basic
    // attack there's no ranged fallback for a body-on-body maneuver, so refuse —
    // keeping the action — with a told-to-the-caster reason. (Cleave handles its
    // own reach above by drawing the backup crossbow.)
    const MELEE_MANEUVERS = new Set(['trip', 'disarm', 'bullrush', 'grapple', 'feint', 'reckless']);
    if (MELEE_MANEUVERS.has(ab.effect)) {
      const tgt = this._oneEnemy(payload);
      if (tgt && tgt.flying && !this._canReach(m, tgt)) {
        return { ok: false, error: `${tgt.name} is flying out of reach — you can't ${ab.name.toLowerCase()} a foe on the wing. Use a ranged attack or get airborne.` };
      }
    }
    // v3.37.188: a bloodrager's bloodline powers work only WHILE BLOODRAGING (ACG) — refused with the reason, the use kept.
    if (ab.needsRage && !(m.buffApplied && m.buffApplied.rage)) return { ok: false, error: `${ab.name} wakes only while you bloodrage — press Bloodrage first (it is a free action).` };
    if (ab.effect === 'bloodboon' && m._boonTaken && m._boonTaken[ab.boonGroup]) return { ok: false, error: `You have already made that choice for this bloodrage.` };
    // v3.37.187: bloodline CLAWS and the melee TOUCH powers (Corrupting / Grave Touch) are hand-to-hand — a grounded
    // hero cannot rake or touch a foe on the wing. Refused with the reason, the use kept.
    if (ab.effect === 'claws' || ab.effect === 'touchshaken') {
      const tgt = this._oneEnemy(payload);
      if (tgt && !this._handReach(m, tgt)) return { ok: false, error: `${tgt.name} is flying out of reach — ${ab.name} needs you close enough to touch it. Get airborne, or bring it down first.` };
    }
    // ── PF1: CASTING WHILE GRAPPLED needs a concentration check or the spell is LOST ──
    // DC = 10 + the grappler's CMB + the spell's (metamagic-adjusted) level. The caster
    // rolls d20 + caster level + casting-stat mod (+4 with Combat Casting, which PF1 lets
    // apply to grappled casting). Only SPELLS are gated (cost slot/pool) — not rage /
    // channel / judgment / maneuvers. Inquisitors (Liberation / freedom of movement) are
    // exempt: their grip never holds, so their casting is never disrupted. On a FAIL the
    // slot/pool is still spent (RAW) and the turn is consumed. (Josh, 2026-07-01.)
    if (m.grappled && !this._freedomOfMovement(m) && (ab.cost === 'slot' || ab.cost === 'pool')) {
      const slvl = this._slotLevelFor(m, ab) || ab.slvl || 0;
      const grapCMB = (m.grappleCMB != null) ? m.grappleCMB : (m.grappledCL || 0);
      const dc = 10 + grapCMB + slvl;
      const cc = fighterFeats(m.cls, m.level, this._isRanged(m)).combatCasting ? 4 : 0;
      const shielded = this._twkActive(m, 'shieldedcaster') ? 4 : 0;   // SHIELDED CASTER (teamwork, v3.37.91): allies cover the casting
      const bonus = (m.level || 1) + (m.castingMod != null ? m.castingMod : CAST_MOD) + cc + shielded;
      const roll = dRoll(20), total = roll + bonus;
      if (total < dc) {
        if (ab.cost === 'pool') m.spellPool = Math.max(0, (m.spellPool || 0) - 1);
        else { const _L = this._slotLevelFor(m, ab); this._spendSlot(m, ab, _L); }
        this._note(`🪢 ${m.nickname} is grappled and can't hold the casting of ${ab.name} together — concentration fails. [d20 ${roll}+${bonus} = ${total} vs DC ${dc}] The spell is lost.`, pick(SND.whiffSword));
        this._echoToTable(); this._broadcast();
        return { ok: true, fizzled: true };
      }
    }
    m.flatFooted = false;   // acting ends flat-footed
    const D = {
      trip:        () => this._abTrip(m, payload),
      disarm:      () => this._abDisarm(m, payload),
      bullrush:    () => this._abBullRush(m, payload),
      grapple:     () => this._abGrapple(m, payload),
      spiritweapon: () => this._abSpiritWeapon(m, ab, payload),
      spiritally: () => this._abSpiritAlly(m, ab, payload),
      cleave:      () => this._abCleave(m, ab, payload),
      feint:       () => this._abFeint(m, payload),
      reckless:    () => this._abReckless(m, payload),
      buff:        () => this._abBuff(m, ab, payload),
      form:        () => this._abForm(m, ab),
      taunt:       () => this._abTaunt(m, ab),
      smite:       () => this._abSmite(m, ab),
      detectevil:  () => this._abDetectEvil(m, ab),
      heal:        () => this._abHeal(m, ab, payload),
      channelneg:  () => this._abChannelNeg(m, ab),
      revive:      () => this._abRevive(m, ab, payload),
      haste:       () => this._abHaste(m, ab),
      invisible:   () => this._abInvisible(m, ab, payload),
      magearmor:   () => this._abMageArmor(m, ab),
      overlandflight: () => this._abOverlandFlight(m, ab),
      infernalheal: () => this._abInfernalHeal(m, ab, payload),
      blacktentacles: () => this._abBlackTentacles(m, ab),
      savedie:     () => this._abSaveDie(m, ab, payload),
      powerword:   () => this._abPowerWord(m, ab, payload),
      maze:        () => this._abMaze(m, ab, payload),
      forcecage:   () => this._abForcecage(m, ab, payload),   // v3.37.159
      holyword:    () => this._abHolyWord(m, ab, payload),    // v3.37.159: Holy Word / Blasphemy / Dictum / Word of Chaos
      inflictmass: () => this._abInflictMass(m, ab, payload), // v3.37.160: the Mass Inflict line
      hdladder:    () => this._abHdLadder(m, ab, payload),    // v3.37.162: Color Spray / Scintillating Pattern / Eyebite
      circleofdeath: () => this._abCircleOfDeath(m, ab, payload),   // v3.37.162
      disjunction: () => this._abDisjunction(m, ab, payload), // v3.37.162
      timestop:    () => this._abTimeStop(m, ab),
      wish:        () => this._abWish(m, ab, payload),
      judgment:    () => this._abJudgment(m, ab),
      bane:        () => this._abBane(m, ab, payload),
      cleanse:     () => this._abCleanse(m, ab, payload),
      aoe:         () => this._abAoe(m, ab, payload),
      invispurge:  () => this._abInvisPurge(m, ab),
      disintegrate: () => this._abDisintegrate(m, ab, payload),
      bolt:        () => this._abBolt(m, ab, payload.targetUid),
      missile:     () => this._abMissile(m, ab, payload),
      touch:       () => this._abTouch(m, ab, payload),
      touchshaken: () => this._abTouchShaken(m, ab, payload),
      claws:       () => this._abClaws(m, ab, payload),   // v3.37.187
      bloodboon:   () => this._abBloodBoon(m, ab, payload),   // v3.37.188 bloodrager bloodlines (ACG)
      bloodstrike: () => this._abBloodStrike(m, ab),
      deststrike:  () => this._abDestStrike(m, ab),
      rays:        () => this._abRays(m, ab, payload),
      spellstrike: () => this._abSpellstrike(m, ab, payload),
      glitterdust: () => this._abGlitterdust(m, ab, payload),
      mirrorimage: () => this._abMirrorImage(m, ab),
      bladelash:   () => this._abBladeLash(m, ab, payload),
      bladeddash:  () => this._abBladedDash(m, ab, payload),
      dimensionalblade: () => this._abDimBlade(m, ab),
      save_debuff: () => this._abSaveDebuff(m, ab, payload),
      charm:       () => this._abCharm(m, ab, payload),
      dominate:    () => this._abDominate(m, ab, payload),
      summon:      () => this._abSummon(m, ab, payload),
      forcepush:   () => this._abForcePush(m, ab, payload),
      studytarget: () => this._abStudyTarget(m, ab, payload),
      challenge: () => this._abChallenge(m, ab, payload),
      tactician: () => this._abTactician(m, ab, payload),
      gloriouschallenge: () => this._abGloriousChallenge(m, ab, payload),
      masscharm:   () => this._abMassCharm(m, ab, payload),
      exhaust:     () => this._abExhaust(m, ab, payload),
      wall:        () => this._abWall(m, ab, payload),
      windwall:    () => this._abWindWall(m, ab),   // v3.37.161
      prismatic:   () => this._abPrismatic(m, ab, payload),
      grease:      () => this._abGrease(m, ab, payload),
      fascinate:   () => this._abFascinate(m, ab, payload),
      sleep:       () => this._abSleep(m, ab, payload),
      slow:        () => this._abSlow(m, ab, payload),
      darkness:    () => this._abDarkness(m, ab),
      daylight:    () => this._abDaylight(m, ab),
      rapidshot:   () => this._abRapidShot(m, ab, payload),
      bullseye:    () => this._abBullseye(m, ab, payload),
      stunfist:    () => this._abStunningFist(m, ab, payload),
      // DOMAIN granted powers (DOMAINS-DESIGN.md Phase B)
      domstrike:   () => this._abDomStrike(m, ab),
      domsmite:    () => this._abDomSmite(m, ab),
      domfortune:  () => this._abDomFortune(m, ab),
      domward:     () => this._abDomWard(m, ab, payload),
      dombleed:    () => this._abDomBleed(m, ab),
      tpstrike:    () => this._abTpStrike(m, ab, payload),
      freedommove: () => this._abFreedomMove(m, ab, payload),
      dominfo:     () => this._abDomInfo(m, ab),
      bloodinfo:   () => this._abBloodInfo(m, ab),   // v3.37.169
      upclose:     () => this._abUpClose(m, ab),      // v3.37.172 gunslinger deeds
      deadshot:    () => this._abDeadShot(m, ab, payload),
      deedinfo:    () => this._abDeedInfo(m, ab),
    }[ab.effect];
    if (!D) return { ok: false, error: 'unknown ability' };
    // NEGATIVE ENERGY MENDS THE UNDEAD (PF1, Tobias 2026-07-04): a Touch of
    // Corruption / Vampiric Touch aimed at a vampire would only HEAL it.
    // Refuse the cast with a spoken reason and KEEP the action — same pattern
    // as the Melee/Ranged weapon refusals. (Bot targeting already skips these
    // via _spellWorksOn; this catches an explicit human pick.)
    if (ab.dtype === 'negative' && ab.target === 'enemy') {
      const _tn = this._oneEnemy(payload);
      if (_tn && _tn.type === 'undead') return { ok: false, error: `${ab.name} would only HEAL ${_tn.name} — negative energy mends the undead. Pick a living target.` };
    }
    // An INVISIBILITY PURGE still burning in this room reveals EVERYTHING and does NOT
    // discriminate (Tobias) — a hero can no more hide in it than a foe can. Refuse the cast
    // (and keep the action), same pattern as the negative-energy refusal above. Must live
    // HERE, before the dispatch: the effect handlers' return values are discarded.
    if (ab.effect === 'invisible' && this.invisPurged) {
      return { ok: false, error: `The Invisibility Purge still blazes here — nothing can hide in it, friend or foe. ${ab.name} would be snuffed the instant you cast it.` };
    }
    // PF1 SPELL RESISTANCE — single-target hostile spells test the target's SR
    // BEFORE their handler runs (_abAoe tests per target inside). A blocked
    // cast still spends the slot and the action below, per PF1.
    const SR_SINGLE = new Set(['savedie', 'save_debuff', 'charm', 'dominate', 'touch', 'bolt', 'missile', 'rays', 'disintegrate', 'fascinate', 'slow', 'sleep', 'exhaust']);
    let _srStopped = false;
    if (ab.slvl != null && SR_SINGLE.has(ab.effect)) {
      const _t = this._oneEnemy(payload);
      if (_t && this._srBlocks(m, _t, ab)) { _srStopped = true; this._echoToTable(); this._broadcast(); }
    }
    if (!_srStopped) D();
    if (ab.cost === 'pool') m.spellPool = Math.max(0, (m.spellPool || 0) - 1);
    else if (ab.cost === 'slot') { const _L = this._slotLevelFor(m, ab); this._spendSlot(m, ab, _L); }   // metamagic draws from the HIGHER slot; theurge draws from the arcane/divine half
    else if (ab.cost === 'room' && !formOff) m.abilityUses[ab.key] = Math.max(0, ((m.abilityUses && m.abilityUses[ab.key]) || 0) - 1);
    else if (ab.cost === 'run') m.runAbilityUses[ab.key] = Math.max(0, ((m.runAbilityUses && m.runAbilityUses[ab.key]) || 0) - 1);
    if (ab.target === 'enemy' || ab.target === 'aoe') { m.sanctuary = false; if (!m.greaterInvis) m.invisible = false; }   // attacking breaks Invisibility (Greater persists) and Sanctuary (v3.37.161)
    // A blaster (Elfrip the flame oracle) sometimes whoops "BOOM!" when a big
    // fire spell lands. Throttled like all dungeon banter (≤1/round, a chance).
    if (m.isBot && (ab.key === 'fireball' || ab.key === 'firesnake')) {
      try { this._tryBanter(m, 'cast_fire', { spell: ab.name }); } catch (_) {}
    }
    // ── ONE SWIFT ACTION PER TURN (PF1) — 2026-07-02 audit. The three quickened
    // paths below (Curator, Quicken Channel, metamagic Quicken) each had their own
    // once-flag, so they could STACK into 2-3 free actions a turn. m._swiftUsed is
    // the shared per-turn budget (reset at turn start with _curatorBuffUsed).
    // Curator (Gaspar's bastard sword): the FIRST buff SPELL each turn is quickened
    // to a SWIFT action — it's cast for free and the wielder keeps their turn for a
    // second buff or a strike. The second buff (or any other action) takes the turn
    // as normal. So a Curator-wielder can stack TWO buffs in a single turn.
    if (this._wieldsCurator(m) && this._isBuffSpell(ab) && !m._curatorBuffUsed && !m._swiftUsed) {
      m._curatorBuffUsed = true; m._swiftUsed = true;
      this._note(`📖 ${m.nickname}'s Curator quickens the casting — a swift action! (cast again or strike this turn)`);
      return { ok: true, freeAction: true };
    }
    // Cleric QUICKEN CHANNEL (feat tree n8): the FIRST party-heal channel each room
    // is a SWIFT action — the cleric keeps their turn to strike or cast.
    if (ab.effect === 'heal' && ab.heal === 'party' && !m._qcUsed && !m._swiftUsed && fighterFeats(m.cls, m.level, this._isRanged(m)).quickChannel) {
      m._qcUsed = true; m._swiftUsed = true;
      this._note(`✨ ${m.nickname} QUICKENS the channel — a swift action! (act again this turn)`);
      return { ok: true, freeAction: true };
    }
    // METAMAGIC QUICKEN: a quickened spell is a SWIFT action — the caster acts again
    // (cast a second spell, or strike). PF1: one swift action per turn, so it consumes
    // itself — the quicken toggle / bot one-shot clears after firing. If the swift is
    // already spent this turn, the spell still lands but costs the turn normally.
    if (ab.cost === 'slot' && this._mmForCast(m, ab).quicken) {
      if (m.metamagic) m.metamagic.quicken = false;
      if (m._botMM) m._botMM.quicken = false;
      if (m._swiftUsed) {
        this._note(`⚡ ${m.nickname}'s quickened casting lands — but their swift action is already spent, so the turn is used.`);
      } else {
        m._swiftUsed = true;
        this._note(`⚡ ${m.nickname} QUICKENS the casting — a swift action! (cast again or strike this turn)`);
        this._broadcast();
        return { ok: true, freeAction: true };
      }
    }
    // TIME STOP window (v3.37.125): while it holds, non-offensive casts are FREE
    // actions (each already spent its slot above); aiming at a foe crashes time back.
    // v3.37.190 (found while checking Josh's 'see if timestop is working right'): the counter was cleared only by a hostile
    // SPELL or at the door, so castings left unused when the turn ended on a weapon attack were still free on a LATER turn.
    // The spell says 'this turn': a window stamped with an earlier round is closed, silently.
    if ((m._timeStopCasts || 0) > 0 && m._timeStopRound != null && m._timeStopRound !== this.round) m._timeStopCasts = 0;
    if ((m._timeStopCasts || 0) > 0 && ab.effect !== 'timestop' && !ab.freeAction) {   // already-free actions (Rage, Judgement...) never spend a stolen moment
      if (ab.target === 'enemy' || ab.target === 'aoe') {
        m._timeStopCasts = 0;
        this._note(`⏳ Time CRASHES back into motion — ${m.nickname}'s hostile magic ends the stolen moment.`);
      } else {
        m._timeStopCasts--;
        this._note(`⏳ Cast within the stolen moment — ${m._timeStopCasts} free casting${m._timeStopCasts === 1 ? '' : 's'} left.`);
        this._broadcast();
        return { ok: true, freeAction: true };
      }
    }
    // SWIFT-ACTION FEATURES (v3.37.167 — Josh, plucky-devil: 'bloodline surge is it a swift action or what?
    // cause its acting like a full round action'). ONE swift action a turn (PF1), the same budget
    // Quicken / Curator / Quicken Channel draw on: the first swift keeps the turn, a second costs it.
    if (ab.swift) {
      if (m._swiftUsed) this._note(`⚡ ${m.nickname}'s ${ab.name} lands — but their swift action is already spent this turn, so the turn is used.`);
      else { m._swiftUsed = true; this._note(`⚡ ${ab.name} is a SWIFT action — ${m.nickname} keeps the turn (strike or cast now).`); this._broadcast(); return { ok: true, freeAction: true }; }
    }
    if (ab.effect === 'judgment' || ab.freeAction) return { ok: true, freeAction: true };   // judgement switch / barbarian Rage cost no action
    return { ok: true };
  },
  /** True if this member wields Gaspar's bastard sword "Curator". */
  _wieldsCurator(m) { return !!(m && m.weaponKey === 'curator'); },
  /** A real BUFF SPELL (not a free combat toggle like Power Attack / Rage / Deadly
   *  Aim, and not a 0-cost trick) — what Curator's swift-cast applies to. */
  _isBuffSpell(ab) {
    if (!ab || ab.freeAction || ab.cost === 'free' || ab.swift) return false;   // v3.37.167: a swift-action feature (Bloodline Surge) is not a spell
    return ab.effect === 'buff' || ab.effect === 'haste';
  },
  /** Per-character ability gating: `char` restricts an ability to one named hero
   *  (Rissa's Beast Mode / Promethean); `notChar` hides it from that hero (the
   *  generic Tiger/Bear forms she replaces). Matched by nickname or playerId. */
  _charAllows(ab, m) {
    if (!ab || (!ab.char && !ab.notChar)) return true;
    const who = (m.trueNick || m.nickname || '').toLowerCase();
    const pid = (m.playerId || '').toLowerCase();
    if (ab.char)    { const c = ab.char.toLowerCase();    if (who !== c && pid !== c) return false; }
    if (ab.notChar) { const c = ab.notChar.toLowerCase(); if (who === c || pid === c) return false; }
    return true;
  },
  // ── PHASE C: prepared/known LOADOUT gating (SPELL-LOADOUTS-DESIGN.md). A leveled
  // spell is castable only if it's in the character's loadout — PREPARED casters use
  // their prepared list, SPONTANEOUS casters their known list (default known = the whole
  // implemented kit, so spontaneous casters are unaffected). Cantrips (no slvl) and
  // class FEATURES are always available. m.castableKeys is the precomputed Set of
  // allowed spell keys (null = non-caster / gating off). Built in addMember + refreshed
  // on level-up; the loadout itself comes from db (saved customization or curated default).
  _computeCastable(m) {
    try {
      if (!isCaster(m.cls)) { m.castableKeys = null; return; }
      if (isSpontaneous(m.cls)) {
        if (BLOOD.bloodlineClasses.includes(m.cls)) this._bloodlineSetup(m);   // v3.37.169: the bloodline binds the caps (no +1 free pick) and adds its bonus spells
        m.castableKeys = new Set(this._knownTrim(m, db.getKnownSpells(m.playerId, m.cls) || []));   // v3.37.164: the PF1 spells-known cap binds what reaches the pad
        for (const k of (m._bloodSpellKeys || [])) m.castableKeys.add(k);
      }
      else {
        m.castableKeys = new Set(Object.values(db.getPreparedSpells(m.playerId, m.cls) || {}).flat());
        // DOMAINS Phase C: a cleric's chosen domains' SPELLS ride the +1 domain
        // slot per level (slotsFor already counts it) — castable even when not
        // in the prepared list. Keys missing from the cleric kit (e.g. Divine
        // Power, not yet implemented) are harmless no-ops. Inquisitors get the
        // granted POWER only (PF1) — no domain spells.
        if (m.cls === 'cleric') {
          for (const dk of (db.getDomains(m.playerId, m.cls) || [])) {
            const d = DOMAINS[dk];
            if (d && d.spells) for (const sk of Object.values(d.spells)) m.castableKeys.add(sk);
          }
        }
        // THEURGE: Celeb has no per-day prep sheet in this engine — his whole
        // curated dual list is always "prepared" (slots still gate uses/level).
        if (m.cls === 'theurge') for (const a of theurgeKit()) if (a.slvl != null && a.slvl >= 1) m.castableKeys.add(a.key);
        // CHAR-GATED signature spells (Draymus's necromancy & Summon Undead) are their
        // character's DEFINING kit — always castable by them, not subject to the
        // prepared-list default (the char gate is still enforced by _charAllows at
        // cast). Mirrors the Celeb special-case above; a no-op for anyone with no
        // char-tagged spells in their kit.
        for (const a of (kitFor(m.cls).abilities || [])) {
          if (a.char && a.slvl != null && this._charAllows(a, m)) m.castableKeys.add(a.key);
        }
      }
      // v3.37.177 BOT WILDCARDS (Tobias: 'a little rng'; the ledgers' 4th wiring point, which the
      // APPEND-to-PRIORITY policy had quietly defeated — at any spell level whose default slots were
      // already full a hireling never prepared a batch spell, so the imports never reached the table):
      // a bot caster prepares ONE extra spell per spell level per RUN, drawn at random from the kit
      // spells its default loadout left out (tiers 0-1 only: attack/control/buff — never the resist
      // variants, stat buffs, summons, metamagic copies, char-gated or botAvoid). Slots still cap the
      // casts per level; this only widens the MENU. Humans keep their own Spellbook picks.
      if (m.isBot && m.castableKeys && m.cls !== 'theurge' && !(typeof db.hasSavedSpells === 'function' && db.hasSavedSpells(m.playerId, m.cls))) {   // v3.37.181 (Josh: 'if I alter Olbryn's loadout it persists… whether he is AI ran or not'): a saved loadout is the WHOLE loadout — wildcards are for bots still on the default list
        if (!m._wildcards || m._wildcardsRun !== this.id) {
          m._wildcardsRun = this.id; m._wildcards = [];
          const _byL = {};
          for (const sp of loadouts.kitSpells(m.cls)) if (!m.castableKeys.has(sp.key) && loadouts.spellTier(sp) <= 1 && (m.level || 1) >= (sp.minLevel || 1)) (_byL[sp.slvl] = _byL[sp.slvl] || []).push(sp.key);
          for (const L of Object.keys(_byL)) { const _c = _byL[L]; m._wildcards.push(_c[Math.floor(Math.random() * _c.length)]); }
          if (m._wildcards.length) this._log('ai', { who: m.nickname, wildcards: m._wildcards.slice() });
        }
        for (const k of m._wildcards) m.castableKeys.add(k);
      }
    } catch (_) { m.castableKeys = null; }
  },
  _loadoutAllows(ab, m) {
    if (!ab || ab.sla || ab.blood || ab.slvl == null || ab.slvl < 1) return true;   // cantrips + class features + racial SLAs (v3.37.163) + bloodline powers (v3.37.169): always castable
    if (!m || !m.castableKeys) return true;                   // non-caster / gating disabled
    return m.castableKeys.has(ab.key);
  },
  // ── THEURGE (Celeb) split-slot economy ──────────────────────────────────────
  // A theurge prepares HALF arcane + HALF divine per spell level. A spell tagged
  // side:'arcane' draws only the arcane half, 'divine' only the divine half, and
  // 'both' (on BOTH class lists) draws from whichever half he still has. Everyone
  // else uses the single shared pool (m.slots) — these helpers are transparent for
  // them, so non-theurge behaviour is byte-identical to before.
  _splitTheurgeSlots(m) {
    if (m.cls !== 'theurge' || !m.slots) { m.arcSlots = null; m.divSlots = null; return; }
    m.arcSlots = {}; m.divSlots = {};
    for (const L of Object.keys(m.slots)) { const n = m.slots[L] || 0; m.arcSlots[L] = Math.ceil(n / 2); m.divSlots[L] = Math.floor(n / 2); }   // odd extra → arcane
  },
  _slotAvail(m, ab, L) {
    if (m.cls !== 'theurge' || !m.arcSlots) return (((m.slots && m.slots[L]) || 0) > 0);
    const a = m.arcSlots[L] || 0, d = m.divSlots[L] || 0, side = ab && ab.side;
    if (side === 'arcane') return a > 0;
    if (side === 'divine') return d > 0;
    return (a + d) > 0;   // 'both' / untagged — either half
  },
  _spendSlot(m, ab, L) {
    if (m.cls !== 'theurge' || !m.arcSlots) { m.slots = m.slots || {}; m.slots[L] = Math.max(0, (m.slots[L] || 0) - 1); return; }
    const side = ab && ab.side, a = m.arcSlots[L] || 0, d = m.divSlots[L] || 0;
    if (side === 'arcane') m.arcSlots[L] = Math.max(0, a - 1);
    else if (side === 'divine') m.divSlots[L] = Math.max(0, d - 1);
    else if (d >= a && d > 0) m.divSlots[L] = d - 1;   // 'both' → spend the FULLER half to stay balanced
    else if (a > 0) m.arcSlots[L] = a - 1;
    else if (d > 0) m.divSlots[L] = d - 1;
    m.slots = m.slots || {}; m.slots[L] = Math.max(0, (m.slots[L] || 0) - 1);   // keep the shared total in sync (UI / serialization)
  },
  /** Wild Shape: toggle a druid form on/off. Re-casting the active form reverts;
   *  casting a different form swaps. Forms override the weapon (natural attacks),
   *  add a stat package to m.buffs, and may grant flight / DR / temp HP. */
  _abForm(m, ab) {
    const f = ab.form; if (!f) return;
    const sound = f.sound || pick(SND.flesh);
    m.buffs = m.buffs || { toHit: 0, dmg: 0, bonusDice: 0, acPen: 0, save: 0, ac: 0, deflect: 0 };
    if (m.form && m.form.key === f.key) {   // toggle OFF
      this._revertForm(m);
      this._note(`🔄 ${m.nickname} sheds ${f.label} and returns to their normal shape.`, sound);
      this._echoToTable(sound);
      return;
    }
    if (m.form) this._revertForm(m);        // switching forms — back the old one out first
    m._baseWeaponKey = m._baseWeaponKey || m.weaponKey;
    m.form = { key: f.key, label: f.label, glyph: f.glyph || '🐾', art: f.art || null, sizeSteps: f.sizeSteps || 0 };
    if (f.weapon) { m.weaponKey = f.weapon; m.weapon = weaponOf(m.gear, m.weaponKey); }
    const fb = { toHit: f.toHit || 0, dmg: f.dmg || 0, ac: f.ac || 0 };
    m.buffs.toHit += fb.toHit; m.buffs.dmg += fb.dmg; m.buffs.ac += fb.ac;
    m._formBuff = fb;
    if (f.dr)  { m._formDr = f.dr; m.dr = Math.max(m.dr || 0, f.dr); }
    if (f.fly) { m.flying = true; m.canHitFlyers = true; }   // v3.37.116 (Josh: "a hawk can't wind a crossbow"): a flying form's talons meet wings — no more crossbow draws at airborne foes
    const thp = (f.tempHpPerLevel || 0) * (m.level || 1) + (f.tempHp || 0);
    if (thp > 0) this._grantTempHp(m, thp);
    let atkStr = '';
    if (f.weapon) {
      const w = weaponOf(m.gear, m.weaponKey);
      const steps = (f.sizeSteps || 0) + (fighterFeats(m.cls, m.level, this._isRanged(m)).inw ? 1 : 0);
      const d = w.group === 'natural' && steps > 0 ? stepDamage(w.dmgCount, w.dmgDie, steps) : { count: w.dmgCount, die: w.dmgDie };
      atkStr = `${w.naturalAttacks} × ${d.count}d${d.die} attacks`;
    }
    const extra = [f.dr ? `DR ${f.dr}` : '', f.fly ? 'AIRBORNE' : '', atkStr].filter(Boolean).join(', ');
    this._note(`${ab.icon} ${m.nickname} shifts into ${f.label.toUpperCase()}!${extra ? ` (${extra})` : ''}`, sound);
    this._echoToTable(sound);
  },
  _revertForm(m) {
    if (!m.form) return;
    if (m._formBuff && m.buffs) { m.buffs.toHit -= m._formBuff.toHit; m.buffs.dmg -= m._formBuff.dmg; m.buffs.ac -= m._formBuff.ac; }
    m._formBuff = null;
    if (m._formDr) { m.dr = 0; m._formDr = 0; }   // form DR drops (re-cast Iron Skin if you want DR back)
    if (!m.innateFly) m.flying = false;            // hawk-form flight ends (but real WINGS stay — Strix)
    m.weaponKey = m._baseWeaponKey || m.weaponKey; m._baseWeaponKey = null; m.weapon = null;
    m.form = null;
    // (any temp HP the form granted lingers until the room resets — same as Rage/Bear's Endurance)
  },
  // The member's full action list: class kit + injected DOMAIN powers. Domain
  // entries append AFTER the kit so slot indices (the action payload contract
  // with the client) stay stable within a room; picks only change at the door.
  _abilitiesFor(m) {
    if (m.cls === 'theurge') return theurgeKit();   // THEURGE: full arcane+divine union, no class kit / no domain powers
    const kit = kitFor(m.cls).abilities;
    let list = (m._domPowers && m._domPowers.length) ? kit.concat(m._domPowers) : kit;
    if (m._bloodPowers && m._bloodPowers.length) list = list.concat(m._bloodPowers, m._bloodSpells || []);   // v3.37.169: bloodline powers + off-list bonus spells
    if (m.cls === 'bloodrager' && m.bloodline && m.bloodline !== 'none') list = list.filter(a => a.key !== 'bloodlinesurge');   // v3.37.170: a real bloodline replaces the generic Surge stand-in
    if (m.cls === 'slayer') list = list.concat(STUDIED_TARGET);   // SLAYER: swift Studied Target mark (ACG)
    if (m.cls === 'cavalier') {
      list = list.concat(CHALLENGE, TACTICIAN, GLORIOUS_CHALLENGE, BLAZE_OF_GLORY);
      // SIGNATURE-FIRST (v3.37.92 — Josh, runs nimble-marmot etc.: "I see only a
      // challenge button… nothing about glorious challenge"). The blind numpad
      // reaches NINE entries; the cavalier's class-defining actions sat at slots
      // 10-12 behind eight generic maneuvers — unreachable by key, unheard. The
      // signature actions now lead the pad (Attack=1, Challenge=2, Tactician=3,
      // Glorious=4…); generic trips/disarms follow. Stable sort keeps their order.
      const SIG = ['challenge', 'tactician', 'gloriouschallenge', 'blazeofglory'];
      list.sort((a, b) => ((SIG.indexOf(a.key) + 1) || 99) - ((SIG.indexOf(b.key) + 1) || 99));
    }   // CAVALIER: the Challenge oath (+level damage vs one foe); GLORIOUS_CHALLENGE + BLAZE_OF_GLORY (L15) are char-gated (Lord Gweyir / Order of the Flame) via _charAllows
    // MAGUS: name each Spell Strike by its DELIVERY — a ranged magus (Reese's bow)
    // fires it as an IMBUED SHOT; a melee magus channels it as a SPELL STRIKE. Copy
    // the ability so we never mutate the shared kit. (Same mechanic either way — the
    // touch spell rides the weapon/bow hit; see _abSpellstrike.)
    if (m.cls === 'magus') {
      const rng = this._isRanged(m);
      const pfx = rng ? 'Imbued Shot: ' : 'Spell Strike: ';
      list = list.map(a => a.effect === 'spellstrike' ? { ...a, name: pfx + a.name } : a);
      // A BOW magus (Reese) also gets the ranger's ARCHERY abilities — Rapid Shot +
      // Bullseye Shot — to match his archery feat-track (see fighterFeats magus-ranged).
      // Pulled from the ranger kit so they stay in sync; a melee magus skips them.
      if (rng) list = list.concat(kitFor('ranger').abilities.filter(a => a.key === 'rapidshot' || a.key === 'bullseye'));
    }
    if (m.cls === 'gunslinger') list = list.map(a => (a.effect === 'upclose' || a.effect === 'deadshot' || a.effect === 'deedinfo') ? { ...a, name: `${a.name} (grit ${m.grit || 0}/${m.gritMax || 1})` } : a);   // v3.37.172: the pad shows the grit left
    const _rs = (RACE_SLA && typeof RACE_SLA === 'object') ? RACE_SLA[m.race] : null;   // v3.37.163: racial spell-like abilities (drow Darkness / Faerie Fire, tiefling Darkness, aasimar Daylight, ifrit Burning Hands)
    if (_rs && _rs.length) list = list.concat(_rs);
    return list;
  },
  // ── SORCERER BLOODLINES (v3.37.169 — Tobias: 'start building in the sorcerer bloodlines from the core
  //    rule book and include their powers'). Data: pf1data/bloodlines.js. A power's `kind` picks a
  //    template below; actives become room-cost abilities appended after the kit (like domain
  //    powers), passives fold into m.bloodAC / bloodSave / bloodResist / bloodImmune / dr / flight
  //    (applied at the END of _resetAbilities, after the per-room clears). Bonus spells are always
  //    known (castableKeys) and, when not on the sorcerer list, appended as spontaneous entries. ──
  _bloodlineSetup(m) {
    m._bloodPowers = []; m._bloodSpells = []; m._bloodSpellKeys = []; m._bloodPassive = null; m._bloodRage = null; m._bloodMissing = []; m._bloodArcana = null;
    if (!BLOOD.bloodlineClasses.includes(m.cls)) { m.bloodline = 'none'; return; }
    const stored = (db && typeof db.getBloodline === 'function') ? db.getBloodline(m.playerId) : null;   // null = no row (a test double, or PGM's shim) → keep whatever the member carries
    const key = BLOOD.bloodlineKey(stored != null ? stored : m.bloodline);
    m.bloodline = key;
    const bl = BLOOD.BLOODLINES[key]; if (!bl) return;
    const lvl = m.level || 1;
    if (m.cls === 'sorcerer' && bl.arcanaDtype) m._bloodArcana = bl.arcanaDtype;   // v3.37.187 Draconic arcana: +1 damage per die on spells of the dragon's energy (bloodragers have no arcana)
    // v3.37.188 (Toby: 'use the real acg when it makes sense for our format'): a BLOODRAGER reads the bloodline's own
    // ACG table (powers at 1/4/8/12/16/20, bonus spells at 7/10/13/16). Its powers work only WHILE BLOODRAGING unless
    // marked `constant` — those fold into `rs` and are switched on by _bloodrageOn when the rage starts.
    const rager = (m.cls === 'bloodrager' && bl.rager) ? bl.rager : null;
    const blank = () => ({ ac: 0, save: 0, sr: 0, resist: {}, immune: [], dr: 0, fly: false, hit: 0, dmg: 0, acPen: 0, haste: false, saveVs: [], critShrug: 0, angelic: false, blindsense: 0, crit: [], strike: null, names: [], todo: [] });
    const ps = blank(), rs = rager ? blank() : null;
    const chaUses = (l, mm) => 3 + Math.max(0, (mm && mm.mods && mm.mods.cha) || 0);
    const blastUses = (l) => l >= 20 ? 3 : l >= 17 ? 2 : 1;
    const base = (pw) => ({ key: 'bl_' + pw.key, name: pw.name, icon: bl.icon, blood: true, desc: `Bloodline (${bl.name}), level ${pw.level}: ${pw.desc}` });
    const T = {
      ray:       (pw) => ({ ...base(pw), cost: 'room', uses: chaUses, effect: 'touch', target: 'enemy', die: pw.die || 6, dice: 1, flatHalfCL: true, dtype: pw.dtype || 'acid', vsAlign: pw.vsAlign || null, sound: '/audio/spell_buff_invoke.mp3' }),
      touchfear: (pw) => ({ ...base(pw), cost: 'room', uses: chaUses, effect: 'touchshaken', target: 'enemy', sound: '/audio/spell_buff_invoke.mp3' }),   // v3.37.185 (Toby: 'touch attacks have to roll in pathfinder'): a melee touch ATTACK, no save — was a Will save
      claws:     (pw) => ({ ...base(pw), cost: 'room', uses: chaUses, effect: 'claws', target: 'enemy', dtype: pw.dtype || 'fire' }),   // v3.37.187 (Toby: 'claws as real claw attacks for bloodlines'): two claw attacks a round, 3 + Cha rounds — was a +2 damage room buff
      blast:     (pw) => ({ ...base(pw), cost: 'room', uses: blastUses, effect: 'aoe', target: 'aoe', maxTargets: pw.maxTargets || 4, save: 'reflex', die: 6, dice: 'level', dcap: 20, dtype: pw.dtype || 'fire', sound: '/audio/spell_buff_invoke.mp3' }),
      wings:     (pw) => ({ ...base(pw), cost: 'room', uses: 1, effect: 'buff', target: 'self', sticky: true, fly: true, canHitFlyers: true, sound: '/audio/spell_buff_invoke.mp3' }),
      invis:     (pw) => ({ ...base(pw), cost: 'room', uses: 1, effect: 'invisible', greater: true, selfOnly: true, target: 'self', sound: '/audio/spell_invisibility.mp3' }),
      reroll:    (pw) => ({ ...base(pw), cost: 'room', uses: 1, effect: 'domfortune', target: 'self', sound: '/audio/spell_buff_invoke.mp3' }),
    };
    // The bloodrager's builders (ACG). Everything here needs the rage to be on.
    const RT = {
      claws:      (pw) => [{ ...base(pw), cost: 'free', effect: 'claws', target: 'enemy', dtype: pw.dtype || 'fire', needsRage: true, clawAtWill: true, clawDie: 6, clawStepAt: 8, clawMagicAt: 4, clawEnergyAt: 12 }],
      blast:      (pw) => [{ ...T.blast(pw), uses: pw.uses || ((l) => l >= 20 ? 3 : l >= 16 ? 2 : 1), dcStat: 'con', needsRage: true }],
      reroll:     (pw) => [{ ...T.reroll(pw), needsRage: true }],
      strike:     (pw) => (pw.alwaysAt && lvl >= pw.alwaysAt) ? [] : [{ ...base(pw), cost: 'room', uses: pw.uses, swift: true, effect: 'bloodstrike', target: 'self', needsRage: true, strike: { dtype: pw.dtype, burst: !!(pw.burstAt && lvl >= pw.burstAt), pierce: !!(pw.pierceAt && lvl >= pw.pierceAt) }, sound: '/audio/spell_buff_invoke.mp3' }],
      deststrike: (pw) => [{ ...base(pw), cost: 'room', uses: pw.uses, freeAction: true, effect: 'deststrike', target: 'self', needsRage: true, sound: '/audio/spell_buff_invoke.mp3' }],
      boon:       (pw) => (pw.boons || []).filter(k => k === 'haste' || k === 'bane' || _spellAny(k)).map(k => ({ ...base(pw), key: 'bl_' + pw.key + '_' + k, name: pw.boons.length > 1 ? `${pw.name}: ${k === 'haste' ? 'Haste' : k === 'bane' ? 'Bane' : _spellAny(k).name}` : pw.name,
        cost: 'room', uses: 1, freeAction: true, effect: 'bloodboon', target: k === 'bane' ? 'enemy' : 'self', boon: k, boonGroup: pw.key, needsRage: true, sound: '/audio/spell_buff_invoke.mp3' })),
    };
    const fold = (o, pw) => {
      o.names.push(pw.name);
      if (pw.ac) o.ac += pw.ac(lvl); if (pw.save) o.save += pw.save(lvl); if (pw.sr) o.sr = Math.max(o.sr, pw.sr(lvl)); if (pw.dr) o.dr = Math.max(o.dr, pw.dr(lvl));
      if (pw.hit) o.hit += pw.hit(lvl); if (pw.dmg) o.dmg += pw.dmg(lvl); if (pw.fly) o.fly = true;
      if (pw.resist) for (const [t, n] of Object.entries(pw.resist(lvl))) o.resist[t] = Math.max(o.resist[t] || 0, n);
      if (pw.immune) for (const t of pw.immune) if (!o.immune.includes(t)) o.immune.push(t);
      if (pw.acPen) o.acPen += pw.acPen; if (pw.haste) o.haste = true; if (pw.angelic) o.angelic = true;
      if (pw.saveVs) for (const t of pw.saveVs) if (!o.saveVs.includes(t)) o.saveVs.push(t);
      if (pw.critShrug) o.critShrug = Math.max(o.critShrug, pw.critShrug); if (pw.blindsense) o.blindsense = Math.max(o.blindsense, pw.blindsense);
      if (pw.crit) o.crit.push({ ...pw.crit, name: pw.name });
    };
    for (const pw of (rager ? rager.powers : bl.powers)) {
      if (lvl < pw.level) continue;
      if (pw.kind === 'todo') { ps.todo.push(pw.name); continue; }
      if (pw.kind === 'passive') { fold((rager && !pw.constant) ? rs : ps, pw); continue; }
      if (rager) {
        if (pw.kind === 'strike' && pw.alwaysAt && lvl >= pw.alwaysAt) { rs.names.push(pw.name); rs.strike = { dtype: pw.dtype, burst: !!(pw.burstAt && lvl >= pw.burstAt), pierce: !!(pw.pierceAt && lvl >= pw.pierceAt), name: pw.name }; continue; }
        if (RT[pw.kind]) m._bloodPowers.push(...RT[pw.kind](pw));
        continue;
      }
      if (T[pw.kind]) m._bloodPowers.push(T[pw.kind](pw));
    }
    m._bloodPassive = ps; m._bloodRage = rs;
    // one free INFO entry (like the passive domains): press it and it speaks the always-on powers
    m._bloodPowers.push({ key: 'bl_info', name: `Bloodline: ${bl.name}`, icon: bl.icon, blood: true, cost: 'free', freeAction: true, effect: 'bloodinfo', target: 'self', desc: `${bl.blurb} Press to hear what your blood grants right now.` });
    // BONUS SPELLS — the first implemented candidate per level; not on the class list → appended
    const kitKeys = new Set(kitFor(m.cls).abilities.map(a => a.key));
    for (const [cl, cands] of Object.entries((rager ? rager.spells : BLOOD.bonusSpellsFor(key, m.playerId)) || {})) {   // v3.37.189: a character's ruled swap (Olbryn — Toby's Q19, Josh's picks) replaces the book list
      if (lvl < Number(cl)) continue;
      const k = (cands || []).find(c => _spellAny(c)), _sp = k ? _spellAny(k) : null;
      if (!k) { m._bloodMissing.push(cands[0]); continue; }
      m._bloodSpellKeys.push(k);
      const _en = (rager && rager.spellEnergy && _sp.dtype === 'fire') ? rager.spellEnergy : null;   // ACG elemental: Burning Hands and Scorching Ray deal the element's energy
      if (!kitKeys.has(k) || _en) m._bloodSpells.push({ ..._sp, ...(_en ? { key: k + '_bl', name: `${_sp.name} (${_en})`, dtype: _en } : {}), ...(isSpontaneous(m.cls) ? { cost: 'slot' } : { cost: 'room', uses: 1 }), minLevel: Number(cl), bloodSpell: true, desc: `Bloodline spell (${bl.name}). ${_en ? `It deals ${_en} damage, not fire. ` : ''}${_sp.desc || ''}` });   // v3.37.170: a bloodrager's bonus spells ride its once-a-room model
    }
  },
  /** The always-on part, applied AFTER the per-room clears (spellResist / flight / buffs). A bloodrager's
   *  while-raging powers are cleared here and switched back on by _bloodrageOn when the rage starts. */
  _bloodlineApply(m) {
    const ps = m._bloodPassive;
    m.bloodAC = 0; m.bloodSave = 0; m.bloodResist = null; m.bloodImmune = null;
    m._raged = false; m.bloodSaveVs = null; m.bloodCritShrug = 0; m.bloodAngelic = false; m.bloodCrit = null; m._bloodStrike = null; m._bloodStrikeAlways = null; m._destStrike = 0; m._boonTaken = {};
    if (!ps) return;
    this._bloodFold(m, ps, true);
  },
  _bloodFold(m, ps, constant) {
    m.bloodAC = (m.bloodAC || 0) + ps.ac; m.bloodSave = (m.bloodSave || 0) + ps.save;
    if (Object.keys(ps.resist).length) { m.bloodResist = { ...(m.bloodResist || {}) }; for (const [t, n] of Object.entries(ps.resist)) m.bloodResist[t] = Math.max(m.bloodResist[t] || 0, n); }
    else if (constant) m.bloodResist = ps.resist;
    if (ps.immune.length) m.bloodImmune = [...new Set([...(m.bloodImmune || []), ...ps.immune])];
    if (ps.sr) m.spellResist = Math.max(m.spellResist || 0, ps.sr);
    if (ps.dr) m.dr = Math.max(m.dr || 0, ps.dr);
    if (ps.fly) { m.flying = true; m.canHitFlyers = true; if (constant) m.innateFly = true; }
    if (ps.hit || ps.dmg || ps.acPen) { m.buffs = m.buffs || { toHit: 0, dmg: 0, bonusDice: 0, acPen: 0, save: 0, ac: 0, deflect: 0 }; m.buffs.toHit += ps.hit; m.buffs.dmg += ps.dmg; m.buffs.acPen += ps.acPen; }
    if (ps.haste) { m.hasted = 99; m.hasteFull = true; }
    if (ps.saveVs.length) m.bloodSaveVs = [...new Set([...(m.bloodSaveVs || []), ...ps.saveVs])];
    if (ps.critShrug) m.bloodCritShrug = Math.max(m.bloodCritShrug || 0, ps.critShrug);
    if (ps.blindsense) m.blindsense = Math.max(m.blindsense || 0, ps.blindsense);
    if (ps.angelic) m.bloodAngelic = true;
    if (ps.crit.length) m.bloodCrit = [...(m.bloodCrit || []), ...ps.crit];
    if (ps.strike) m._bloodStrikeAlways = ps.strike;
  },
  // ── BLOODRAGER BLOODLINES, the runtime (v3.37.188). _bloodrageOn fires from the Rage branch of _abBuff: the
  //    while-raging passives land, and a BOT takes the first boon of each of its on-rage choices. Hit riders
  //    (_bloodHitRiders) are called by _playerAttack and _abClaws for every MELEE swing that connects. ──
  _bloodrageOn(m) {
    const rs = m._bloodRage; if (!rs || m._raged) return;
    m._raged = true;
    this._bloodFold(m, rs, false);
    const bits = [];
    if (rs.ac) bits.push(`+${rs.ac} AC`); if (rs.save) bits.push(`+${rs.save} on saves`); if (rs.hit) bits.push(`+${rs.hit} more to hit and damage, another −${rs.acPen} AC`);
    for (const [t, n] of Object.entries(rs.resist)) bits.push(`${t} resistance ${n}`); for (const t of rs.immune) bits.push(`immune to ${t}`);
    if (rs.fly) bits.push('wings — you fly'); if (rs.haste) bits.push('haste'); if (rs.saveVs.length) bits.push(`+4 on saves against ${rs.saveVs.join(' and ')}`);
    if (rs.critShrug) bits.push(rs.critShrug >= 1 ? 'no critical hit can land on you' : 'half the critical hits against you are only hits');
    if (rs.angelic) bits.push('+1d6 against evil outsiders'); for (const c of rs.crit) bits.push(`${c.name} on your critical hits`);
    if (rs.strike) bits.push(`+1d6 ${rs.strike.dtype} on every melee hit`);
    const bl = BLOOD.BLOODLINES[m.bloodline] || {};
    if (bits.length) this._note(`${bl.icon || '🩸'} ${m.nickname}'s ${bl.name || 'bloodline'} blood answers the rage: ${bits.join(', ')}.`);
    if (m.isBot) {   // a hireling takes its on-rage choices at once: the first boon of each group
      for (const ab of (m._bloodPowers || [])) if (ab.effect === 'bloodboon' && !m._boonTaken[ab.boonGroup] && ((m.abilityUses && m.abilityUses[ab.key]) || 0) > 0) { m.abilityUses[ab.key] -= 1; this._abBloodBoon(m, ab, {}); }
    }
  },
  _abBloodBoon(m, ab, payload) {
    m._boonTaken = m._boonTaken || {}; m._boonTaken[ab.boonGroup] = ab.boon;
    if (ab.boon === 'haste') { m.hasted = 99; m.hasteFull = true; this._note(`${ab.icon} ${m.nickname}'s blood quickens — HASTE for as long as the rage lasts (an extra attack, +1 to hit, AC and Reflex).`, ab.sound); this._echoToTable(ab.sound); return; }
    if (ab.boon === 'bane') {
      const e = payload && payload.targetUid ? this.enemies.find(x => x.uid === payload.targetUid && x.hp > 0) : null;
      return this._abBane(m, { icon: ab.icon, sound: ab.sound }, { baneType: (payload && payload.baneType) || (e && e.type) || null });
    }
    const sp = _spellAny(ab.boon); if (!sp) return;
    this._abBuff(m, { ...sp, target: 'self', cost: 'free', sound: ab.sound }, { allyUid: m.playerId });
  },
  _abBloodStrike(m, ab) {
    m._bloodStrike = { ...ab.strike, round: this.round, name: ab.name };
    this._note(`${ab.icon} ${m.nickname} calls up ${ab.name} — every melee hit this round carries +1d6 ${ab.strike.dtype}${ab.strike.burst ? ' (more on a critical hit)' : ''}.`, ab.sound);
    this._echoToTable(ab.sound);
  },
  _abDestStrike(m, ab) {
    m._destStrike = Math.max(1, Math.floor((m.level || 1) / 2));
    this._note(`${ab.icon} ${m.nickname} feels fate lean in — DESTINED STRIKE: +${m._destStrike} to hit on the next melee attack.`, ab.sound);
    this._echoToTable(ab.sound); this._broadcast();
  },
  /** A BOT bloodrager spends its swift / free strike powers as it attacks (no narration of the choice — the power's own line speaks). */
  _bloodBotStrike(m) {
    if (!m.isBot || !(m.buffApplied && m.buffApplied.rage) || !m.weapon || m.weapon.ranged) return;
    for (const ab of (m._bloodPowers || [])) {
      if (((m.abilityUses && m.abilityUses[ab.key]) || 0) <= 0) continue;
      if (ab.effect === 'bloodstrike' && !m._swiftUsed && !(m._bloodStrike && m._bloodStrike.round === this.round)) { m._swiftUsed = true; m.abilityUses[ab.key] -= 1; this._abBloodStrike(m, ab); }
      else if (ab.effect === 'deststrike' && !m._destStrike) { m.abilityUses[ab.key] -= 1; this._abDestStrike(m, ab); }
    }
  },
  _bloodHitRiders(m, tgt, r) {
    if (!r || !r.hit || !tgt || !m || !m.weapon || m.weapon.ranged) return;
    const st = (m._bloodStrike && m._bloodStrike.round === this.round) ? m._bloodStrike : m._bloodStrikeAlways;
    if (st && st.dtype) {
      let n = dRoll(6);
      if (r.crit && st.burst) n += dRollN(Math.max(1, (m.weapon.critMult || 2) - 1), 10);   // flaming burst
      const dealt = st.pierce ? (this._resistMult(tgt, st.dtype) === 0 ? Math.floor(n / 2) : n) : this._resisted(tgt, n, st.dtype);   // Power of the Elements: resistance ignored, the immune take half
      r.damage += dealt; r.drTag = `${r.drTag || ''} (${dealt} ${st.dtype})`;
    }
    if (m.bloodAngelic && tgt.type === 'outsider' && (tgt.evil || tgt.markedEvil)) { const n = dRoll(6); r.damage += n; r.drTag = `${r.drTag || ''} (${n} holy)`; }
    if (r.crit && m.bloodCrit) {
      const dc = 10 + Math.floor((m.level || 1) / 2) + Math.max(0, (m.mods && m.mods.con) || 0);
      for (const c of m.bloodCrit) {
        if (tgt.hp - r.damage <= 0) break;
        if (c.mind && mindImmune(tgt)) { this._note(`${c.name}: ${tgt.name} has no mind to scramble.`); continue; }
        const sv = this._saveVs(this._enemySave(tgt, c.save), dc);
        if (sv.saved) { this._note(`${m.nickname}'s ${c.name}: ${tgt.name} holds firm. [${c.save === 'fort' ? 'Fort' : 'Will'} ${sv.total} vs DC ${dc}]`); continue; }
        if (c.cond === 'staggered') tgt.slowed = Math.max(tgt.slowed || 0, 1); else if (c.cond === 'confused') tgt.confused = Math.max(tgt.confused || 0, 1);
        this._note(`${m.nickname}'s ${c.name}: ${tgt.name} is ${c.cond.toUpperCase()} for 1 round. [${c.save === 'fort' ? 'Fort' : 'Will'} ${sv.total} vs DC ${dc}]`);
      }
    }
  },
  // ── GUNSLINGER DEEDS (v3.37.172 — Tobias, from the Iron Gods sheets) ──────────────────────────────────
  _gunInHand(m) { const w = m.weapon || weaponOf(m.gear, m.weaponKey); return !!(w && w.group === 'firearms'); },
  _abUpClose(m, ab) {
    if (!this._gunInHand(m)) { this._note(`${ab.icon} ${m.nickname} needs a firearm in hand for Up Close & Deadly.`); return; }
    if ((m.grit || 0) < 1) { this._note(`${ab.icon} ${m.nickname} is out of grit — no Up Close & Deadly this room.`); return; }
    if (m._ucdDice) { this._note(`${ab.icon} ${m.nickname} already has a deadly shot lined up — fire it first.`); return; }
    m.grit--; m._ucdDice = 1 + Math.floor(((m.level || 1) - 1) / 4);
    this._note(`${ab.icon} ${m.nickname} spends a grit — UP CLOSE & DEADLY: the next shot carries +${m._ucdDice}d6 (a miss grazes for half). ${m.grit}/${m.gritMax} grit left.`, ab.sound);
    this._broadcast();
  },
  _abDeadShot(m, ab, payload) {
    const e = this._oneEnemy(payload); if (!e) return;
    if (!this._gunInHand(m)) { this._note(`${ab.icon} ${m.nickname} needs a firearm in hand for Dead Shot.`); return; }
    if ((m.grit || 0) < 1) { this._note(`${ab.icon} ${m.nickname} is out of grit — no Dead Shot this room.`); return; }
    m.weapon = m.weapon || weaponOf(m.gear, m.weaponKey);
    const offsets = this._attackOffsets(m, e);
    if (offsets.length < 2) { this._note(`${ab.icon} Dead Shot needs a second iterative (BAB 6) — ${m.nickname} has only one shot to pool.`); return; }
    m.grit--;
    const w = m.weapon, ac = this._enemyAC(e, { touch: true, ranged: true });
    let hits = 0, crit = false, first = null;
    for (const o of offsets) { const r = this._swingVsAC(m, ac, e, o.off, o.oh); if (r.hit) { hits++; if (!first) first = r; if (r.crit) crit = true; } }
    if (!hits) { this._note(`${ab.icon} ${m.nickname} takes careful aim — DEAD SHOT — but none of ${offsets.length} rolls finds ${e.name}. ${m.grit}/${m.gritMax} grit left.`, w.atkSound || ab.sound); this._echoToTable(); return; }
    const extra = hits > 1 ? dRollN(w.dmgCount * (hits - 1), w.dmgDie) : 0;
    const dmg = first.damage + extra;
    this._dmgE(e, dmg);
    this._note(`${ab.icon} ${m.nickname} takes careful aim — DEAD SHOT: ${hits} of ${offsets.length} rolls find ${e.name} — ${dmg} damage${extra ? ` (${first.damage} + ${extra} pooled)` : ''}${first.drTag || ''}${crit ? ' — a CRITICAL' : ''}.${this._afterEnemyHit(e)}${e.hp <= 0 ? ' ☠️ Slain!' : ''} ${m.grit}/${m.gritMax} grit left.`, w.atkSound || ab.sound);
    if ((crit || e.hp <= 0) && m.grit < m.gritMax) { m.grit++; this._note(`🎲 ${m.nickname} regains 1 grit (${m.grit}/${m.gritMax}) — ${crit ? 'a critical hit' : 'a killing shot'}.`); }
    this._echoToTable(w.atkSound || ab.sound);
  },
  _abDeedInfo(m, ab) {
    this._note(`${ab.icon} ${m.nickname}: ${m.grit || 0}/${m.gritMax || 1} grit. Gunslinger's Dodge fires on its own (+2 AC against a ranged shot that would just hit); Deadeye is always on — firearms hit touch AC here.`);
    this._broadcast();
  },
  _abBloodInfo(m, ab) {
    const ps = m._bloodPassive || {}, bits = [];
    if (ps.ac) bits.push(`+${ps.ac} AC`); if (ps.save) bits.push(`+${ps.save} on saves`); if (ps.sr) bits.push(`spell resistance ${ps.sr}`); if (ps.dr) bits.push(`DR ${ps.dr}`);
    if (ps.hit || ps.dmg) bits.push(`+${ps.hit} to hit / +${ps.dmg} damage`); if (ps.fly) bits.push('you fly');
    for (const [t, n] of Object.entries(ps.resist || {})) bits.push(`${t} resistance ${n}`); for (const t of (ps.immune || [])) bits.push(`immune to ${t}`);
    const rs = m._bloodRage, rbits = [];
    if (rs) { if (rs.ac) rbits.push(`+${rs.ac} AC`); if (rs.save) rbits.push(`+${rs.save} on saves`); if (rs.hit) rbits.push(`+${rs.hit} more to hit and damage, another −${rs.acPen} AC`); for (const [t, n] of Object.entries(rs.resist || {})) rbits.push(`${t} resistance ${n}`); for (const t of (rs.immune || [])) rbits.push(`immune to ${t}`); if (rs.fly) rbits.push('you fly'); if (rs.haste) rbits.push('haste'); if (rs.saveVs.length) rbits.push(`+4 on saves against ${rs.saveVs.join(' and ')}`); if (rs.critShrug) rbits.push(rs.critShrug >= 1 ? 'immune to critical hits' : 'half the critical hits against you are only hits'); if (rs.angelic) rbits.push('+1d6 against evil outsiders'); for (const c of rs.crit) rbits.push(c.name); if (rs.strike) rbits.push(`+1d6 ${rs.strike.dtype} on every melee hit`); }
    if (ps.saveVs && ps.saveVs.length) bits.push(`+4 on saves against ${ps.saveVs.join(' and ')}`); if (ps.critShrug) bits.push(ps.critShrug >= 1 ? 'immune to critical hits' : 'half the critical hits against you are only hits'); if (ps.blindsense) bits.push(`blindsight ${ps.blindsense} ft`);
    const sp = (m._bloodSpellKeys || []).map(k => (_spellAny(k) || {}).name || k);
    this._note(`${ab.icon} ${m.nickname}'s ${ab.name}: ${bits.length ? bits.join(', ') : 'no always-on powers yet'}${rs ? `; while you bloodrage: ${rbits.length ? rbits.join(', ') : 'nothing yet'}` : ''}${sp.length ? `; bonus spells known: ${sp.join(', ')}` : ''}${(ps.todo || []).length ? `; not yet in the engine: ${ps.todo.join(', ')}` : ''}${(m._bloodMissing || []).length ? `; bonus spells the engine lacks: ${m._bloodMissing.join(', ')}` : ''}.`);
    this._broadcast();
  },
  // DOMAINS Phase B — re-read the picks (they may change between rooms), rebuild
  // the injected powers, stock the Liberation pool, set the passive auras.
  _domainSetup(m) {
    const lvl = m.level || 1;
    m.domains = maxDomainsFor(m.cls) > 0 ? (db.getDomains(m.playerId, m.cls) || []) : [];
    m._domPowers = []; m._domFoMRounds = 0; m.domainHealBoost = false; m.domainSunVuln = false;
    m._domStrike = 0; m._domSmite = 0; m._domFortune = false; m._domBleed = false; m._domWardRounds = 0;
    m._domAIBuffed = false;   // bot AI: one domain-buff action per room (see _botAbility 1d)
    for (const key of m.domains) {
      const g = DOMAINS[key] && DOMAINS[key].granted;
      if (!g) continue;
      // PASSIVE domains (Liberation / Healing / Sun) grant no button, so after
      // switching to them the pad went silent and Josh concluded domains broke
      // entirely (run lucky-puffin: "they disappear completely"). Each passive now
      // ALSO pushes a free INFO entry — press it and it speaks its live status
      // without costing the turn (freeAction). The mechanics stay auto/passive.
      const _dm = DOMAINS[key] || {};
      const _info = (kind) => m._domPowers.push({ key: 'dom_' + key, name: g.name, icon: _dm.icon, cost: 'free', freeAction: true, effect: 'dominfo', domKind: kind, domName: _dm.name || key, desc: `${_dm.name || key} domain — PASSIVE, always working on its own. Press to hear its current status (free, costs nothing).` });
      if (g.kind === 'fom') { m._domFoMRounds = lvl; _info('fom'); }          // Liberation: level rounds/room, auto-fires
      else if (g.kind === 'healboost') { m.domainHealBoost = true; _info('healboost'); } // Healing: passive — cures & channels +1/die
      else if (g.kind === 'sunvuln') { m.domainSunVuln = true; _info('sunvuln'); }       // Sun: passive — bonus damage vs undead
      else if (DOMAIN_POWERS[g.kind]) {
        // DOMAIN_POWERS is keyed by KIND (smite/reroll/…), so several domains share one
        // template — Fire and War are both `smite`, Law and Luck are both `reroll`. Pushing
        // the raw template meant Jason's Fire+Law showed on the pad as "Battle Rage" (War's
        // name) and "Good Fortune" (Luck's name) — mechanically right, but named for the
        // wrong domain (Josh, run cursed-musket: "his domain spells are Battle Rage/War and
        // Good Fortune/Luck… they do not match those selected domains"). Re-label the
        // template with the ACTUAL picked domain's name/icon/key so the pad matches the
        // picker: Fire → "Fire Bolt", Law → "Touch of Law". A per-domain key also stops two
        // same-kind domains from colliding in the uses ledger.
        const _base = DOMAIN_POWERS[g.kind];
        const _dom = DOMAINS[key] || {};
        m._domPowers.push({ ..._base,
          key: 'dom_' + key,
          name: g.name || _base.name,
          icon: _dom.icon || _base.icon,
          desc: String(_base.desc || '').replace(/Domain \([^)]+\)/, `Domain (${_dom.name || key})`),
        });
      }
    }
    // ANNOUNCE a domain CHANGE when it lands (v3.37.81) — picks save immediately but
    // take effect at the next door, and until now that moment was silent: Josh switched
    // Jason to Liberation+Healing and heard nothing, ever ("Jason has no domain spells
    // now"). One line, once, naming each granted power and whether it's a pad button
    // or an always-on passive.
    const _sig = JSON.stringify(m.domains);
    if (m._domLastSig !== undefined && m._domLastSig !== _sig && m.domains.length) {
      const bits = m.domains.map(k => {
        const d = DOMAINS[k] || {}, gr = d.granted || {};
        const passive = gr.kind === 'fom' || gr.kind === 'healboost' || gr.kind === 'sunvuln';
        return `${d.icon || ''} ${d.name || k} grants ${gr.name || 'a power'} (${passive ? 'works on its own — its pad entry just reports status' : 'a new button on your pad'})`;
      });
      this._note(`⛪ ${m.nickname}'s new domains take effect: ${bits.join('; ')}.`);
    }
    m._domLastSig = _sig;
  },
  // Per-room reset: refill the shared spell pool (full casters) + own-count
  // abilities, and clear sticky room buffs. Called each room and on join.
  // v3.37.173 (Josh, runs stale-missile / silver-gecko — the action log shows Power Attack pressed
  // TWICE in round 1 of every new room, 1-4 s apart: OFF then ON): the stances ride through the
  // door silently (below), so a blind player had no way to know his was still on. A HUMAN now
  // hears which stances came through; bots know already. Called from the room-entry loop only
  // (not from the join or the level-up re-stock).
  _stanceDoorNote(m) {
    if (!m || m.isBot) return;
    const _st = [m.paOn && 'Power Attack', m.aimOn && 'Deadly Aim', m.fdOn && 'Fight Defensively'].filter(Boolean);
    if (_st.length) this._note(`💥 ${m.nickname}'s ${_st.join(' and ')} ${_st.length > 1 ? 'stay' : 'stays'} on through the door — no need to press ${_st.length > 1 ? 'them' : 'it'} again.`);
  },
  _resetAbilities(m) {
    this._domainSetup(m);   // domains first — the uses loop below stocks their pools
    this._bloodlineSetup(m);   // v3.37.169: bloodline powers join the list before the uses loop stocks them
    m.spellPool = isPoolClass(m.cls) ? spellSlots(m.level || 1) : 0;
    m.slots = slotsFor(m.cls, m.level || 1, m.castingMod);   // per-spell-level slots (base + casting-stat bonus + domain/school)
    this._splitTheurgeSlots(m);   // Celeb (theurge): fork each level's pool into HALF arcane / HALF divine
    if (m.cls === 'theurge') { const L = m.level || 1; m.synthUses = L >= 17 ? 3 : L >= 11 ? 2 : L >= 5 ? 1 : 0; }   // SPELL SYNTHESIS (Kobold Press): usable 1/2/3 times per room at L5/11/17
    if (m.cls === 'slayer' || m.cls === 'investigator') { m.studiedId = null; m.studiedN = 0; }   // SLAYER/INVESTIGATOR: the studied mark clears each room (fresh foes)
    m._totalDefense = false;   // v3.37.107: a guard stance never survives the door
    m._ddFerried = false;      // v3.37.109: teleport-tactics ferry is once per ally per ROOM
    m.blinkedBy = null; m._blinkHold = 0; m._tpStrike = 0; m._timeStopCasts = 0;   // v3.37.123: no blink outlives its room — belt for poker, LOAD-BEARING for PGM (its turn loop never cleared blinkedBy); v3.37.125: Time Stop windows close at the door too
    if (m.cls === 'cavalier') { m.challengedId = null; m.challengeN = 0; m.gloriousN = 0; m.gloriousAC = 0; m._gcTargetUid = null; m._dauntedRoom = false; }   // CAVALIER: Challenge oath (and Order of the Flame's glorious-challenge stack + once-per-room Daunting Success) clear each room
    m.abilityUses = {};
    for (const ab of this._abilitiesFor(m)) if (ab.cost === 'room') m.abilityUses[ab.key] = roomUses(ab, m.level || 1, m);
    // Hero's Defiance — a paladin's once-per-room clutch self-rescue (auto-fired
    // from the turn loop when downed). HOME-RULE: paladins (and antipaladins) get
    // their spellcasting from LEVEL 1, not 4 — still the slowest progression in the
    // game, just without the dead first three levels.
    m.heroDefiance = (m.cls === 'paladin' || m.cls === 'antipaladin') ? 1 : 0;
    if (m.cls === 'gunslinger') { m.gritMax = Math.max(1, (m.mods && m.mods.wis) || 0); m.grit = m.gritMax; }   // v3.37.172 GRIT: Wis mod (min 1) a room
    m._ucdDice = 0;
    if (m.tempHp) { m.maxHp -= m.tempHp; if (m.hp > m.maxHp) m.hp = m.maxHp; m.tempHp = 0; }   // rage / Bear's Endurance temp HP fades
    m.buffs = null;          // rage / divine favor / inspire clear
    m.bane = null;           // inquisitor Bane declaration clears between rooms
    m.buffApplied = {};      // which sticky buffs are already active (no stacking)
    m._fomCastRounds = 0;    // cast Freedom of Movement fades between rooms (Liberation's pool refills via _domainSetup above)
    m._qcUsed = false;       // cleric Quicken Channel — one swift channel per room
    m._offDef = false;       // rogue Offensive Defense AC wears off between rooms
    // Power Attack / Deadly Aim are STANCES, not per-room buffs — silently re-assert
    // whichever the hero left on (free, no re-announce). A bot may still ease it off
    // mid-fight against a high-AC foe via _botStance.
    if (m.paOn)  this._applyPowerAttack(m, true, { silent: true });
    if (m.aimOn) this._applyDeadlyAim(m, true, { silent: true });
    m._fdAc = 0; if (m.fdOn) this._applyFightDefensively(m, true, { silent: true });
    m.smiteActive = false; m.smiteGoodActive = false; m._holySword = 0;
    m.hasted = 0; m.hasteFull = false; m._justHasted = false; m._dpSwing = false; m._luck = 0; m.stunned = 0;   // transient round effects clear each room (Divine Power's extra swing + the shared luck channel ride their room-length buffs)
    m._lastAtkTarget = null;   // full-attack (same-target iterative) chain resets each room
    m.paralyzed = 0; m.heldDC = null; m.slowed = 0; m._slowTick = 0; m.sickened = 0; m.nauseated = 0;   // hold / slow / sicken / nausea wear off between rooms
    m.tauntedBy = null; m.grappled = false; m.grappledBy = null; m.grappleRounds = 0; m.prone = false; m.protectFire = false; m.spellResist = 0; m.deathWard = false; m.globeLvl = 0; m.blurred = false; m.entropic = false; m.protArrows = 0; m.sanctuary = false; m._trueStrike = false; m.keenEdge = false; m.blessWeapon = false; m.energyResist = null; m.energyWard = null; m.shieldOtherBy = null; m.spellTurning = 0; m.transformed = false; m.antilife = false; m._aura8 = false; if (!m.innateFly) m.flying = false; m.dr = 0; m.spiritWeapon = null; m.spiritAlly = null; m.storm = null; m.darkvision = false; m._bleeding = false;   // taunt / grapple / prone / fire ward / flight (real WINGS persist — Strix) / stoneskin / spiritual weapon / darkvision / bleeding clear between rooms
    if (m.form) { m.weaponKey = m._baseWeaponKey || m.weaponKey; m._baseWeaponKey = null; m.form = null; m.weapon = null; }   // Wild Shape drops between rooms (re-cast next room)
    m.invisible = false; m.greaterInvis = false; m.judgment = null;   // invisibility (incl. Greater) ends; judgement re-declared per encounter
    m.queuedAction = null;   // pre-loaded actions never carry into a new room (stale targets)
    m.infernalHeal = 0;   // Infernal Healing fast-healing ends between rooms
    // Magus per-room effects clear: mirror images, displacement, fire shield,
    // elemental body, true seeing, touch strikes, blur, blindness, melee-flight.
    m.images = 0; m.displaced = false; m.blinking = false; m.fireShield = null; m.elemBody = false; m.trueSeeing = false; m.seeInvis = false;
    m.touchStrike = 0; m.untargetable = false; m.blinded = 0; m.canHitFlyers = false;
    if (m.overlandFlight) { m.flying = true; m.canHitFlyers = true; }   // Overland Flight is RUN-long — re-assert flight + airborne reach
    if (m.ghost) { m.flying = true; m.canHitFlyers = true; }            // Vesorianna never lands — a ghost drifts over every room
    if (m.form && m.flying) m.canHitFlyers = true;                      // v3.37.116: Hawk Form re-asserts airborne reach each turn, same as Overland Flight
    // v3.37.123 (Toby): 10-min-per-level-and-longer buffs last the WHOLE dungeon —
    // re-apply every run-long buff's payload from its cast-time snapshot (the
    // per-room clears above just wiped the AC/DR/wards/sight/flight they grant).
    for (const _snap of Object.values(m.runBuffPayloads || {})) this._applyRunBuffSnap(m, _snap);
    m.acPenRound = -1; m.acPenAmt = 0;
    this._bloodlineApply(m);   // v3.37.169: the always-on bloodline powers, after every per-room clear above
    this._slaRecharge(m);
  },
  // RACIAL SPELL-LIKES RECHARGE (v3.37.165 — Josh: 'once per day… maybe once every five rooms'): a
  // dungeon has no days, so the blood refills every FIFTH room (rooms 6, 11, 16…). Spoken once.
  _slaRecharge(m) {
    if (!(this.depth > 1) || (this.depth - 1) % 5 !== 0 || m._slaDepth === this.depth) return;
    m._slaDepth = this.depth;
    const names = [];
    for (const ab of this._abilitiesFor(m)) if (ab.sla && ab.cost === 'run') { const max = (typeof ab.uses === 'function' ? ab.uses(m.level || 1) : (ab.uses || 1)); if (((m.runAbilityUses && m.runAbilityUses[ab.key]) || 0) < max) { m.runAbilityUses = m.runAbilityUses || {}; m.runAbilityUses[ab.key] = max; names.push(ab.name); } }
    if (names.length) this._note(`🩸 ${m.nickname}'s blood stirs — ${names.join(' and ')} ${names.length === 1 ? 'is' : 'are'} ready again (racial spell-likes refill every fifth room).`);
  },
  // Inspire Courage is a passive bard AURA — it costs the bard NO action and is
  // simply ALWAYS up while a bard is in the party. Fold its run-long +1/+1 into
  // every ally that doesn't already have it (guarded per-ally so multiple bards
  // or repeated rooms never stack it). Announced + played once per run, when the
  // song first goes up. Called at every room start and on join.
  // PF1 Inspire Courage progression: +1 at 1, +2 at 5, +3 at 11, +4 at 17
  // (Tobias 2026-07-04: "Elodie is a level 17 bard — her inspire courage
  // should be much more than +1"). One formula, used by the auto-aura AND
  // a manual cast.
  _inspireBonus(lvl) { return 1 + Math.floor(((lvl || 1) + 1) / 6); },
  _maintainBardSongs() {
    const bards = this.present().filter(m => m.cls === 'bard' && !m.dead);
    if (!bards.length) return;
    const ab = (kitFor('bard').abilities || []).find(a => a.key === 'inspire');
    if (!ab) return;
    // The guard `a.runBuffApplied.inspire` holds the NUMERIC bonus already folded
    // in (was a boolean) — morale bonuses don't stack, so the HIGHEST wins and we
    // only apply the delta. This lets a Battle Dancer's self-only double coexist
    // with a normal bard's party aura on the same members without double-dipping.
    let bestBonus = 0, bestBard = null, bestBD = false;
    for (const bard of bards) {
      const base = this._inspireBonus(bard.level);
      const bd = BATTLE_DANCERS.has((bard.playerId || '').toLowerCase());
      const bonus = bd ? base * 2 : base;                    // Battle Dance: doubled
      const targets = bd ? [bard] : this.present();          // Battle Dance: self only
      for (const a of targets) {
        if (a.dead) continue;
        a.runBuffApplied = a.runBuffApplied || {};
        const prev = a.runBuffApplied.inspire || 0;
        if (bonus <= prev) continue;                          // a stronger song already covers them
        const delta = bonus - prev;
        a.runBuffs = a.runBuffs || { toHit: 0, dmg: 0 };
        a.runBuffs.toHit += delta;
        a.runBuffs.dmg   += delta;
        a.runBuffApplied.inspire = bonus;
        if (bonus > bestBonus) { bestBonus = bonus; bestBard = bard; bestBD = bd; }
      }
      bard.runAbilityUses = bard.runAbilityUses || {};
      bard.runAbilityUses.inspire = 0;   // the song is up — no manual cast needed (won't be re-picked)
    }
    if (bestBard && !this._inspireAnnounced) {
      this._inspireAnnounced = true;
      if (bestBD) this._note(`${ab.icon} ${bestBard.nickname} whirls into a Dawnflower Dervish's BATTLE DANCE — HE alone burns at +${bestBonus} to hit and damage, all delve!`, ab.sound);
      else this._note(`${ab.icon} ${bestBard.nickname} keeps ${ab.name} up — the whole party fights at +${bestBonus} to hit and damage, all delve!`, ab.sound);
    }
  },
  // (_kitState moved to game/dungeon/serialize.js — Phase-2 seam 2)
  // Spell save DC + caster level for this member (level = 1 + gear).
  // PF1 spell save DC = 10 + SPELL LEVEL + casting-stat mod (+ Spell Focus).
  // Was 10 + CASTER level — a L17 Chain Lightning showed DC 37 (Tobias: "dc
  // should follow normal pf1 convention"); now 10 + 6 + mod ≈ 23. Metamagic
  // never raises it (ab.slvl is the BASE spell level, not the slot it rides
  // in). Class features with no slvl (Stunning Fist, gaze-likes) use PF1's
  // ability-DC shape instead: 10 + ½ level + casting mod.
  _spellDC(m, ab) {
    const base = (ab && ab.slvl >= 1) ? ab.slvl : (ab && ab.slaLevel >= 1) ? ab.slaLevel : Math.floor((m.level || 1) / 2);   // slaLevel (v3.37.163): a racial SLA keeps its spell level for the DC
    // THEURGE dual-stat DCs: an ability tagged dcStat ('int' arcane / 'wis' divine)
    // keys off THAT ability mod; everything else uses the class casting stat.
    const stat = (ab && ab.dcStat === 'best' && m.mods) ? Math.max(m.mods.int || 0, m.mods.wis || 0)   // dual-list spell — his better discipline
               : (ab && ab.dcStat && m.mods && m.mods[ab.dcStat] != null) ? m.mods[ab.dcStat]
               : (m.castingMod != null ? m.castingMod : CAST_MOD);
    return 10 + base + stat + (fighterFeats(m.cls, m.level, this._isRanged(m)).spellDC || 0) + (m._synthActive ? 4 : 0) + ((m.buffs && m.buffs.castMod) || 0);   // Spell Synthesis: −4 to targets' saves == +4 to the DC; castMod: Eagle's/Fox's/Owl's (v3.37.160)
  },
  // ── PF1 SPELL RESISTANCE ──────────────────────────────────────────────────
  // A creature with SR shrugs off SPELLS unless the caster wins a caster-level
  // check: d20 + CL (+2 Spell Penetration, fighterFeats.spellPen) ≥ SR — rolled
  // once per target per cast (Tobias 2026-07-03: "follow pf1 conventions").
  // Only leveled SPELLS (ab.slvl) test SR; weapons, maneuvers and channel
  // energy (PF1: SR does not apply) pass through. A failed check still SPENDS
  // the slot and the action — the spell was cast, it just fails to bite.
  // `quiet` suppresses the per-target note (AoE handlers tally counts instead).
  _srBlocks(m, e, ab, quiet = false) {
    if (!e || !(e.sr > 0) || !ab || (ab.slvl == null && ab.slaLevel == null)) return false;   // racial SLAs test SR too (v3.37.163)
    const pen = fighterFeats(m.cls, m.level, this._isRanged(m)).spellPen || 0;
    const bonus = (m.level || 1) + pen + (m._synthActive ? 4 : 0) + (this._twkActive(m, 'alliedspell') ? 2 : 0);   // Spell Synthesis: +4 CL vs SR; ALLIED SPELLCASTER (teamwork, v3.37.91): +2 more
    const roll = dRoll(20), total = roll + bonus;
    if (total >= e.sr) return false;   // punched through (PF1: caster-level checks have NO auto 20/1)
    if (!quiet) { this._note(`🛡️ ${e.glyph || ''} ${e.name}'s SPELL RESISTANCE turns ${ab.name} aside! [d20 ${roll}+${bonus} = ${total} vs SR ${e.sr}]`); }
    return true;
  },
  // Enemy spell vs a hero with racial SR (drow Olbryn: SR 6 + level). The
  // check is d20 + the foe's caster level vs the hero's SR. Supernatural
  // abilities (gazes, shouts, breath) never test SR — only their spells do.
  _srBlocksHero(e, m, label) {
    if (m.spellTurning > 0) { m.spellTurning--; this._note(`🔁 ${m.nickname}'s SPELL TURNING throws ${label || 'the spell'} back — it fizzles against its caster${m.spellTurning > 0 ? ` (${m.spellTurning} more)` : ' — the turning is spent'}.`); return true; }   // Spell Turning (v3.37.161)
    const sr = Math.max(RACES.raceSR(m.race, m.level) || 0, m.spellResist || 0);   // v3.37.155: the Spell Resistance spell (12 + CL, this room) — the higher of racial/spell SR stands (PF1: SR never stacks)
    if (!(sr > 0)) return false;
    const cl = this._enemyCL(e);
    const roll = dRoll(20), total = roll + cl;
    if (total >= sr) return false;   // (PF1: caster-level checks have NO auto 20/1)
    this._note(`🛡️ ${m.nickname}'s SPELL RESISTANCE turns ${label || 'the spell'} aside! [d20 ${roll}+${cl} = ${total} vs SR ${sr}]`);
    return true;
  },
  // Ranged-touch SPELL attack bonus. HOUSE RULE: casters aim their leveled touch
  // spells (Disintegrate, Scorching Ray, Shocking Grasp, elemental bolts) with their
  // SPELL stat, not Dex — so a wizard's ray lands as reliably as he casts. BAB +
  // casting-stat mod (NOT the legacy Dex-ish ABILITY_MOD). Cantrips already do this
  // (see _abCantrip); the magus's weapon-delivered Spellstrike keeps its weapon stat.
  _spellToHit(m) { return babFor(m.cls || 'fighter', m.level || 1) + (m.castingMod != null ? m.castingMod : CAST_MOD) + ((m.buffs && m.buffs.castMod) || 0); },   // castMod: Eagle's/Fox's/Owl's (v3.37.160)
  // ── METAMAGIC (PF1) ─────────────────────────────────────────────────────────
  // Two paths, mirroring the two spell systems:
  //   • SPONTANEOUS casters (sorcerer/bard/oracle/inquisitor) carry live TOGGLES in
  //     m.metamagic (set via the 'metamagic' action / UI). Toggling is gated on the
  //     caster owning the feat. A metamagic'd spontaneous spell is drawn from a slot
  //     +1/+2/+3/+4 HIGHER (Intensify/Empower/Maximize/Quicken) — see _slotLevelFor.
  //   • PREPARED casters (wizard/druid/magus) bake the flag onto a fixed spell entry
  //     (ab.empowered etc., like the magus); the higher slot cost is baked into the
  //     entry's minLevel, so prepared casts pay no runtime slot bump.
  //   • A bot may set a ONE-SHOT m._botMM for the cast it's about to make.
  // Stacking is allowed (PF1 RAW) — adjustments sum.
  _spontMM(m) {
    const t = (isSpontaneous(m.cls) && m.metamagic) ? m.metamagic : null;
    const b = m._botMM || null;
    if (!t && !b) return null;
    return { intensify: !!((t && t.intensify) || (b && b.intensify)), empower: !!((t && t.empower) || (b && b.empower)),
             maximize: !!((t && t.maximize) || (b && b.maximize)), quicken: !!((t && t.quicken) || (b && b.quicken)) };
  },
  // The metamagic that actually APPLIES to this cast = the spell's baked flags
  // (prepared) ∪ the spontaneous toggles / bot one-shot — but Empower/Maximize/
  // Intensify only do anything to a DICE (damage) spell, while Quicken applies to
  // any spell. So toggling Empower and then casting Haste wastes nothing (no boost,
  // no slot bump); Quicken + Haste still costs +4 and frees the action.
  _mmForCast(m, ab) {
    const s = this._spontMM(m) || {};
    const wantI = !!((ab && ab.intensified) || s.intensify), wantE = !!((ab && ab.empowered) || s.empower);
    const wantM = !!((ab && ab.maximized) || s.maximize), wantQ = !!((ab && ab.quickened) || s.quicken);
    const dice = !!(ab && ab.dice);
    return { intensify: wantI && dice && !!(ab && ab.dcap), empower: wantE && dice, maximize: wantM && dice, quicken: wantQ };
  },
  _mmAdjust(mm) { return mm ? ((mm.intensify ? 1 : 0) + (mm.empower ? 2 : 0) + (mm.maximize ? 3 : 0) + (mm.quicken ? 4 : 0)) : 0; },
  // Effective slot level for a SPONTANEOUS 'slot' cast = base spell level + the
  // adjustment for the toggles that actually APPLY to this spell (so a non-damage
  // spell isn't bumped by Empower). Prepared (room) casts never slot-bump.
  _slotLevelFor(m, ab) {
    if (ab.cost !== 'slot') return ab.slvl || 0;
    const s = this._spontMM(m); if (!s) return ab.slvl || 0;
    const dice = !!(ab && ab.dice);
    const adj = (s.intensify && dice && ab.dcap ? 1 : 0) + (s.empower && dice ? 2 : 0) + (s.maximize && dice ? 3 : 0) + (s.quicken ? 4 : 0);
    return (ab.slvl || 0) + adj;
  },
  // A spontaneous BOT may upgrade a damage spell with Empower/Maximize when it has the
  // feat AND a SURPLUS higher slot to spend (never cannibalises its single top slot).
  // Bots skip Quicken (action economy) and Intensify (marginal). Returns a one-shot
  // metamagic set for the cast, or null. Announces its choice.
  // Expected damage of a dice spell under a metamagic set — PF1 math: Intensify lifts
  // the dice cap by 5; Empower ×1.5; Maximize = all dice max; Maximize + Empower =
  // max + half of an average roll (they stack, RAW). The Staff of Lightning's +2 CL
  // and the caster's level feed the dice count exactly as _spellDice does.
  _mmExpected(m, ab, mm) {
    const eab = (mm.intensify && ab.dcap) ? { ...ab, dcap: ab.dcap + 5 } : ab;
    const clBonus = (m.lightningCL && ab.dtype === 'electricity') ? m.lightningCL : 0;
    const n = diceCount(eab, (m.level || 1) + clBonus), die = ab.die || 6, avg = n * (die + 1) / 2;
    return mm.maximize ? n * die + (mm.empower ? avg / 2 : 0) : avg * (mm.empower ? 1.5 : 1);
  },
  // THE METAMAGIC CALCULUS (v3.37.151 — Josh: 'intensify + empowered gets more damage than
  // maximize... that's better DPS for the same slot cost' / 'he ain't using quicken'): a
  // spontaneous bot no longer reaches for Maximize by reflex. It prices every affordable
  // combination (Intensify +1, Empower +2, Maximize +3, and their stacks) by EXPECTED
  // damage per PF1 and takes the best for the slot it can spare — a capped Fireball at
  // CL 18 comes out Intensified + Empowered (15d6 × 1.5 ≈ 79) over Maximized (60), while
  // a Chain Lightning already at its 20-dice cap comes out Maximized (120) over Empowered
  // (105). Then QUICKEN (+4): if the swift action is free and the caster can spare the
  // higher slot, the spell is quickened and the bot ACTS AGAIN this turn (heroAI). Never
  // cannibalises its single top slot. Announces its choice.
  _botPickMetamagic(m, ab) {
    if (!ab || ab.cost !== 'slot' || !isSpontaneous(m.cls)) return null;
    if (!['bolt', 'aoe', 'touch', 'rays', 'disintegrate'].includes(ab.effect) || !ab.dice) return null;
    const ff = fighterFeats(m.cls, m.level, this._isRanged(m));
    const slots = m.slots || {}, base = ab.slvl || 1;
    const surplus = (adj) => { const L = base + adj; return adj === 0 || (L <= 9 && (slots[L] || 0) > 0 && ((slots[L] || 0) >= 2 || Object.keys(slots).some(k => +k > L && slots[k] > 0))); };
    const canQ = !!ff.quicken && !m._swiftUsed;
    const combos = [];
    for (const Q of [false, true]) for (const I of [false, true]) for (const E of [false, true]) for (const X of [false, true]) {
      if ((Q && !canQ) || (I && !(ff.intensify && ab.dcap)) || (E && !ff.empower) || (X && !ff.maximize)) continue;
      const mm = { intensify: I, empower: E, maximize: X, quicken: Q }, adj = (I ? 1 : 0) + (E ? 2 : 0) + (X ? 3 : 0) + (Q ? 4 : 0);
      if (base + adj > 9 || !surplus(adj)) continue;
      const dmg = this._mmExpected(m, ab, mm);
      if (adj > 0 && !Q && dmg <= this._mmExpected(m, ab, {}) * 1.05) continue;   // a 5% gain is not worth a higher slot
      combos.push({ mm, adj, dmg });
    }
    // A QUICKENED cast is a swift action and the bot acts AGAIN — worth more than any single
    // damage upgrade — so any affordable quickened combo outranks every plain one; within a
    // tier the best expected damage wins, and the cheaper slot breaks ties.
    combos.sort((a, b) => ((b.mm.quicken ? 1 : 0) - (a.mm.quicken ? 1 : 0)) || (b.dmg - a.dmg) || (a.adj - b.adj));
    const best = combos[0];
    if (!best || best.adj === 0) return null;
    const mm = best.mm;
    if (mm.quicken) m._botQuickened = true;
    const words = [mm.quicken && 'QUICKENED', mm.intensify && 'INTENSIFIED', mm.empower && 'EMPOWERED', mm.maximize && 'MAXIMIZED'].filter(Boolean).join(' ');
    // v3.37.182 (Josh, Olbryn's Chain Lightning: 'it's saying he's casting it twice… it says shapes an empowered chain
    // lightning, and then casts it. I don't need to hear that twice'): the choice is no longer its own line. It waits
    // in _mmPend and _note folds it into the cast line itself — 'Olbryn casts an INTENSIFIED EMPOWERED Chain
    // Lightning — Ref DC 27…'. _mmFlush speaks it once, after, only if no cast line carried it.
    this._mmPend = { nick: m.nickname, name: ab.name, words, art: /^[AEIOU]/.test(words) ? 'an' : 'a' };
    return mm;
  },
  _mmNoteFold(text) {
    const p = this._mmPend; if (!p || typeof text !== 'string') return text;
    for (const [needle, out] of [[`${p.nick} casts ${p.name}`, `${p.nick} casts ${p.art} ${p.words} ${p.name}`], [`${p.nick}'s ${p.name}`, `${p.nick}'s ${p.words} ${p.name}`], [`the casting of ${p.name}`, `the casting of ${p.art} ${p.words} ${p.name}`]]) {
      if (text.includes(needle)) { this._mmPend = null; return text.replace(needle, out); }
    }
    return text;
  },
  _mmFlush(m, cast) {
    const p = this._mmPend; this._mmPend = null;
    if (p && cast && m && p.nick === m.nickname) this._note(`✨ ${m.nickname} shapes ${p.art} ${p.words} ${p.name}!`);   // a metamagic'd spell is SHAPED, never channeled (v3.37.152)
  },
  // Spell damage dice — INTENSIFIED SPELL raises a level-scaled spell's dice cap by +5
  // (PF1), so Shocking Grasp keeps growing past 5d6 and Fireball past 10d6.
  _spellDice(ab, m) {
    const mm = this._mmForCast(m, ab);
    const eab = (mm.intensify && ab.dcap && ab.dice) ? { ...ab, dcap: ab.dcap + 5 } : ab;
    // Staff of Lightning (Olbryn): +2 caster level to ELECTRICITY spells → +2 to the
    // level used for dice scaling, so Shocking Grasp / Lightning Bolt / Chain Lightning /
    // Jolt roll more dice and reach their caps two levels sooner.
    const clBonus = (m.lightningCL && ab.dtype === 'electricity') ? m.lightningCL : 0;
    return diceCount(eab, (m.level || 1) + clBonus);
  },
  // Roll a spell's damage dice with METAMAGIC applied. PF1 RAW stacking: MAXIMIZE sets
  // every die to max; EMPOWER adds +50% — and the two STACK (max the dice, then add
  // half of a fresh roll). Metamagic only reaches here if it's a baked spell flag or
  // an active spontaneous toggle (both gated on the caster's feat).
  _rollSpell(m, dice, die, ab) {
    const mm = this._mmForCast(m, ab);
    let dmg = mm.maximize ? dice * die : dRollN(dice, die);
    if (mm.empower) dmg += Math.floor((mm.maximize ? dRollN(dice, die) : dmg) * 0.5);
    if (m && m._bloodArcana && ab && ab.slvl != null && ab.dtype === m._bloodArcana) dmg += dice;   // v3.37.187 Draconic bloodline arcana: +1 per die on SPELLS of your dragon's energy
    return dmg;
  },
  // v3.37.181 (Josh, run proud-sparrow: 'mass spells are having to target one person' — his Mass Hold Monster held ONE
  // foe in a room of eight, his Confusion confused one of twelve, and one Mass Hold was wasted outright on a single
  // mind-immune pick): the blind target prompt sends ONE uid, and the picks used to be the WHOLE target list. Now the
  // picks LEAD and the rest of the field fills the spell's remaining reach. opts.noFill keeps the old exact-picks
  // rule for Magic Missile, where a player concentrates the darts on purpose.
  _enemyTargets(payload, max, opts = {}) {
    const ids = (payload && Array.isArray(payload.targetUids) && payload.targetUids.length) ? payload.targetUids : ((!opts.noFill && payload && payload.targetUid) ? [payload.targetUid] : []);
    let chosen = ids.map(u => this.enemies.find(e => e.uid === u && e.hp > 0 && !(e.darkened > 0) && !e.summoned)).filter(Boolean);
    if (!chosen.length) chosen = this._targetableEnemies();   // Darkness-shrouded foes can't be hit
    else if (!opts.noFill && (!max || chosen.length < max)) chosen = chosen.concat(this._targetableEnemies().filter(e => !chosen.includes(e)));
    return max ? chosen.slice(0, max) : chosen;
  },
  _oneEnemy(payload) {
    const t = this.enemies.find(x => x.uid === (payload && payload.targetUid) && x.hp > 0 && !(x.darkened > 0) && !x.summoned);   // never a friendly summon
    return t || this._targetableEnemies()[0] || null;
  },
  _saveVs(bonus, dc) { const r = dRoll(20); return { roll: r, total: r + bonus, saved: r === 20 ? true : r === 1 ? false : (r + bonus) >= dc }; },
  // Drops the running enemy HP total from ally attack lines (Josh: "Ague hit X for
  // 26, 128 of 154" was too much — he wants who hit whom for how much; he checks a
  // foe's HP with E). Keep only the ☠️ kill marker. Enemy hits on HEROES keep the
  // hero's HP (survival info) via their own line, not this helper.
  _afterEnemyHit(e) { return e.hp <= 0 ? ' ☠️' : ''; },
  // Effective melee AC of an enemy: sickened = +2 to be hit, prone = +4 to be hit.
  // Dimension Door / Teleport cast ON a melee ally (Tobias 2026-07-04): the
  // recipient blinks through folded space — (1) their NEXT turn is a guaranteed
  // full attack on ANY enemy they choose (_canReach always true while the
  // strike-window is up), and (2) NOBODY can target them until the CASTER's
  // next turn comes around (blinkedBy, cleared in _advanceToActor).
  // v3.37.183 (Josh, run blessed-anvil — three casts of Spell Turning that each read only 'Olbryn uses Spell Turning!':
  // 'I'm not exactly sure how [it] is supposed to work as a spell… I'm just kind of ignorant on how to make it work'):
  // a ward whose whole effect is a FLAG (no +hit / +AC number) told its caster nothing. What each flag does, in words;
  // spoken for a HUMAN caster only, so the hirelings' buff lines stay as short as they were.
  _buffSays(ab, lvl) {
    const s = [], L = lvl || 1;
    if (ab.spellTurning) s.push('the next 3 enemy spells aimed at them are turned aside and wasted');
    if (ab.dr) s.push(`damage reduction ${ab.dr} against weapon blows`);
    if (ab.fly) s.push('flying, so grounded foes cannot reach them in melee');
    if (ab.canHitFlyers) s.push('their weapon reaches airborne foes');
    if (ab.displace) s.push('half of all attacks on them miss');
    if (ab.blink) s.push('half of all attacks on them miss, and one in five of their own flickers away');
    if (ab.blur) s.push('one attack in five on them misses');
    if (ab.entropic) s.push('one enemy ranged attack in five misses them');
    if (ab.protArrows) s.push(`ranged hits lose 10 damage each, up to ${Math.min(100, 10 * L)} in all`);
    if (ab.sanctuary) s.push('foes cannot target them until they attack');
    if (ab.fireShield) s.push('any foe that hits them in melee is burned');
    if (ab.spellResist) s.push(`spell resistance ${12 + L} against enemy spells`);
    if (ab.deathWard) s.push('death magic and negative energy cannot touch them');
    if (ab.resistType) s.push(`${ab.resistType} resistance ${L >= 11 ? 30 : L >= 7 ? 20 : 10} on every hit`);
    if (ab.wardType) s.push(`the next ${Math.min(120, 12 * L)} ${ab.wardType} damage is absorbed`);
    if (ab.protectFire) s.push(`the next ${Math.min(120, 12 * L)} fire damage is absorbed`);
    if (ab.trueSeeing) s.push('they see through darkness, illusion and invisibility');
    if (ab.seeInvis) s.push('they can find and strike invisible foes');
    if (ab.darkvision) s.push('they can target foes hidden in magical darkness');
    if (ab.trueStrike) s.push('+20 on their next attack roll');
    if (ab.keenEdge) s.push("their weapon's critical threat range is doubled");
    if (ab.blessWeapon) s.push('their critical threats against evil foes confirm on their own');
    if (ab.holySword) s.push('+2d6 holy damage on every hit against an evil foe');
    if (ab.antilife) s.push('living melee foes cannot close on them');
    if (ab.transform) s.push('no spellcasting');
    return s;
  },
  _abTpStrike(m, ab, payload) {
    const pickedId = payload && (payload.allyUid || payload.targetUid);
    const explicit = pickedId ? this.livingParty().find(a => a.playerId === pickedId) : null;
    const melee = this.livingParty().filter(a => a.hp > 0 && !this._isRanged(a) && !(a._tpStrike > 0) && !a.blinkedBy);
    // v3.37.123 (Toby): the ESCAPE mode — with no explicit pick, a GRAPPLED ally is
    // the most urgent passenger (any class, even a shooter); else the biggest blade.
    const seized = this.livingParty().find(x => x.hp > 0 && x.grappled && !x.blinkedBy);
    // v3.37.183 (Josh, run blessed-anvil: his sorcerer's Teleport landed on HIMSELF — the level-20 caster headed the
    // by-level sort, ahead of the barbarian it was meant for): with no pick the passenger is a melee ALLY first; the
    // caster goes only when no one else can. An explicit pick (now prompted on the blind pad) is always honored.
    const _byLvl = (x, y) => (y.level || 1) - (x.level || 1);
    const a = explicit || seized || melee.filter(x => x.playerId !== m.playerId).sort(_byLvl)[0] || melee.sort(_byLvl)[0];
    if (!a) return { ok: false, error: 'no melee ally to send — everyone is already placed (or ranged)' };
    let freed = '';
    if (a.grappled) {   // Toby: "dimension door can help an ally escape a grapple" — nothing holds a body that isn't there
      a.grappled = false; a.grappledBy = null; a.grappleRounds = 0;
      freed = ` The grapple TEARS LOOSE as ${a.playerId === m.playerId ? 'they vanish' : `${a.nickname} vanishes`}!`;
    }
    a._tpStrike = 2;            // survives the cast round; active through their next attack
    a.blinkedBy = m.playerId;   // untouchable until the CASTER's next turn
    if (ab.key === 'teleport') a._blinkHold = 1;   // Toby: Teleport grants TWO rounds of safe harbor (one extra caster-turn)
    // v3.37.112 (Josh, rowdy-musket: "it does not tell me who I am expected to
    // target"): when a flyer stands, the announce now NAMES the intended prey.
    const _flyer = (this.enemies || []).find(e => e.flying && e.hp > 0);
    this._note(`${ab.icon} ${m.nickname} casts ${ab.name} — ${a.playerId === m.playerId ? 'they blink' : `${a.nickname} blinks`} through folded space!${freed} Untouchable ${ab.key === 'teleport' ? `for TWO full rounds` : `until ${m.nickname} acts again`} — and their next strike reaches ANY foe with a FULL attack${_flyer ? `. The airborne ${_flyer.name} is in reach of ${a.playerId === m.playerId ? 'their' : 'your'} blade now` : ''}.`, ab.sound);
    this._broadcast();
    return { ok: true };
  },
  // FREEDOM OF MOVEMENT (4th-level divine, v3.37.81 — Josh: "not on any spell list").
  // Grants a per-ROOM pool of shrugged impediments (caster-level), spent by the same
  // _fomSpend that powers the Liberation domain — grapples, chain-hooks and holds slip
  // off until the pool runs dry. Casting it on an already-grappled ally frees them NOW.
  _abFreedomMove(m, ab, payload) {
    const pickedId = payload && (payload.allyUid || payload.targetUid || payload.memberId);
    const explicit = pickedId ? this.livingParty().find(a => a.playerId === pickedId) : null;
    const a = explicit || this.livingParty().find(x => x.grappled) || m;   // default: whoever's in a grapple, else self
    const rounds = m.level || 1;
    a._fomCastRounds = Math.max(a._fomCastRounds || 0, rounds);
    let freed = '';
    if (a.grappled) { a.grappled = false; a.grappledBy = null; a.grappleRounds = 0; freed = ` The grapple holding ${a.playerId === m.playerId ? 'them' : a.nickname} slips off instantly!`; }
    this._note(`${ab.icon} ${m.nickname} casts ${ab.name} on ${a.playerId === m.playerId ? 'themselves' : a.nickname} — nothing can bind them: the next ${rounds} grapples, hooks and holds simply slip off.${freed}`, ab.sound);
    this._broadcast();
    return { ok: true };
  },
  // DOMAIN PASSIVE INFO (v3.37.81 — Josh, run lucky-puffin: switching Jason to
  // Liberation+Healing made his domains "disappear completely"). Passive domains
  // (Liberation / Healing / Sun) grant no button, so a blind player heard NOTHING
  // on the pad and concluded the system broke. Each passive now has a free INFO
  // entry that speaks its live status without costing the turn.
  _abDomInfo(m, ab) {
    let status;
    if (ab.domKind === 'fom') status = `${m._domFoMRounds || 0} auto-shrugged grapples/holds left this room — it fires by itself, no action needed`;
    else if (ab.domKind === 'healboost') status = `passive — every cure and channel you cast heals +1 per die, always on`;
    else if (ab.domKind === 'sunvuln') status = `passive — your channels sear the undead for extra damage, always on`;
    else status = 'passive — always on';
    this._note(`${ab.icon} ${ab.name} (${ab.domName} domain): ${status}.`);
    this._broadcast();
    return { ok: true, freeAction: true };
  },
  // A flying creature holds the HIGH GROUND over the grounded party: +2 AC (hard
  // to reach a flyer from the floor). All heroes are grounded, so it always applies.
  // Effective AC for an attack. opts.touch → TOUCH AC (spells & firearms ignore
  // armor / natural armor). A FLAT-FOOTED enemy (hasn't acted yet) loses its Dex
  // (≈ −2). Situational mods (prone/sickened/slowed/flying) apply to every type.
  _enemyAC(e, opts = {}) {
    let base = opts.touch ? (e.touchAC != null ? e.touchAC : Math.max(10, e.ac - 5)) : e.ac;
    if (e.flatFooted) base = Math.max(10, base - 2);   // flat-footed: denied Dex
    // PF1 prone: −4 AC vs MELEE (easier to hit), but +4 AC vs RANGED (harder). Ranged =
    // an explicit ranged weapon OR a ranged-touch spell — every {touch} call except the
    // magus's MELEE touch, which passes {melee:true}. Sickened grants NO AC penalty in
    // PF1 (the old −2 here was really nauseated, now its own flag). Stunned = −2 AC.
    const rangedAtk = !!(opts.ranged || (opts.touch && !opts.melee));
    // GLORIOUS CHALLENGE (Order of the Flame): a cavalier on a kill-streak fights ever more
    // recklessly — −2 AC per consecutive glorious challenge this room (stacks; see _enemyMelee).
    const glory = e.gloriousChallenge ? 2 * (e.gloriousN || 0) : 0;
    return base - glory - (e.stunned > 0 ? 2 : 0) + (e.prone ? (rangedAtk ? 4 : -4) : 0) - (e.slowed > 0 ? 1 : 0) - (e.blinded > 0 ? 2 : 0) - (e.exhausted > 0 ? 3 : (e.fatigued > 0 ? 1 : 0)) + (e.flying ? HIGH_GROUND_AC : 0) + (e.fdOn ? 2 : 0) - (e.grappled ? (e.pinned ? (e.flatFooted ? 4 : 6) : 2) : 0);   // PF1 grappled: Dex −4 (−2 AC); pinned: denied Dex and −4 more (v3.37.185) · Fight Defensively: +2 dodge AC; exhausted/fatigued: Dex −6/−2 (v3.37.145)
  },
  // Energy-resistance multiplier for a damage type (see RESIST_BY_KEY): 0 immune,
  // 0.5 resistant, 1.5 vulnerable, 1 (default) unchanged. Physical/untyped (no
  // dtype) is never modified.
  _resistMult(e, dtype) {
    if (!dtype || !e) return 1;
    if (e.resist && e.resist[dtype] != null) return e.resist[dtype];   // explicit entry wins (e.g. the fire-subtype Fire Skeleton is cold-VULNERABLE)
    // Standard PF1 undead immunities (user rule — vampires and ALL undead): cold
    // and poison simply bounce off, type-driven so every undead — including the
    // whole vampire court — is covered without per-monster bookkeeping.
    // Constructs share the poison immunity (no biology to poison).
    if (e.type === 'undead' && (dtype === 'cold' || dtype === 'poison')) return 0;
    if (e.type === 'construct' && dtype === 'poison') return 0;
    return 1;
  },
  // The damage actually dealt after resistance (vulnerable rounds up, resisted
  // keeps at least 1 unless fully immune).
  _resisted(e, dmg, dtype) {
    const mult = this._resistMult(e, dtype);
    if (mult === 1) return dmg;
    if (mult === 0) return 0;
    return Math.max(1, Math.round(dmg * mult));
  },
  // A short tag for the log when resistance changed the number.
  _resistTag(e, dtype) {
    const mult = this._resistMult(e, dtype);
    if (mult === 0) return ' ⛔immune';
    if (mult > 1) return ` 🔥×${mult}!`;
    if (mult < 1) return ' (resisted)';
    return '';
  },
  // Apply (resisted) damage of `dtype` to an enemy; any hit snaps a Fascinate.
  // Returns the damage actually dealt.
  _dmgE(e, dmg, dtype) {
    let dealt = this._resisted(e, dmg, dtype);
    // Boss pre-cast Protection from Fire: an absorption pool (12/CL) soaks fire
    // after resistance, until it burns out — mirror of the party's _fireSoak.
    if (dtype === 'fire' && e.fireWard > 0 && dealt > 0) {
      const soak = Math.min(e.fireWard, dealt);
      e.fireWard -= soak; dealt -= soak;
      this._note(`🔥🛡 ${e.name}'s fire ward absorbs ${soak}${e.fireWard <= 0 ? ' — the ward BURNS OUT!' : ''}.`);
    }
    e.hp -= dealt; if (e.fascinated) { e.fascinated = false; e.asleep = false; }   // a hit snaps Sleep/Fascinate
    if (e.charmed && dealt > 0 && e.hp > 0) { e.charmed = false; this._note(`💔 ${e.name}'s charm shatters — struck, it turns hostile again!`, null, { side: 'enemy' }); }   // attacking a charmed foe breaks the charm
    // NOTE: a Fire Skeleton does NOT explode when slain — kill it first and it's
    // DEFUSED. It only blows up if it survives to its own turn (see _detonate).
    return dealt;
  },
  // (_detonate moved to game/dungeon/enemyAI.js — Phase-2 seam 3)
  // Enemy save bonus. Monsters carry Fort + Reflex; Will is approximated.
  _enemySave(e, which) {
    const pray = (e.prayed || 0) + (e.sickened > 0 ? SICKENED_PENALTY : 0);   // Prayer −1 + sickened −2 (PF1): both drag every save
    if (which === 'fort') return (e.fort || 0) - pray;
    if (which === 'reflex') return (e.reflex || 0) - pray - (e.slowed > 0 ? 1 : 0) - (e.exhausted > 0 ? 3 : (e.fatigued > 0 ? 1 : 0));   // Slow: −1 Reflex (PF1); exhausted/fatigued: Dex −6/−2 (v3.37.145)
    return Math.floor(((e.fort || 0) + (e.reflex || 0)) / 2) - pray - (e.mindFog ? 10 : 0);   // will (approx); Mind Fog (v3.37.162): −10
  },
  // A bare attack roll (to-hit only, no damage) using the member's weapon.
  // `extraDef` raises the foe's effective defense for this one roll (e.g. the PF1
  // trip-stability bonus for extra legs / larger size).
  _attackRoll(m, e, extraDef = 0) {
    const w = m.weapon || weaponOf(m.gear, m.weaponKey);
    const lvl = m.level || 1, cls = m.cls || 'fighter';
    const notProf = weaponProficient(cls, w) ? 0 : NON_PROFICIENT_PENALTY;   // PF1 proficiency — uniform, no AI exemption
    const toHit = babFor(cls, lvl) + ABILITY_MOD + (w.toHit || 0) + ((m.buffs && m.buffs.toHit) || 0) + this._hasteMod(m) + notProf - (m.sickened > 0 ? SICKENED_PENALTY : 0) - (m.cursed ? 4 : 0) - ((m.race === 'drow' && this._daylightDepth === this.depth) ? 1 : 0);   // Bestow Curse (v3.37.155): −4 to hit until a Remove Curse lifts it; drow LIGHT BLINDNESS (v3.37.163): dazzled −1 under a Daylight
    const roll = dRoll(20), total = roll + toHit;
    return { hit: roll === 20 || (roll !== 1 && total >= this._enemyAC(e) + (extraDef || 0)), roll, total, toHit, weapon: w };
  },

  // ── Effects ──────────────────────────────────────────────────────────────
  // Ranged touch cantrip / single small bolt (Ray of Frost).
  // Public cantrip state for a caster (null for non-ray classes): the chosen
  // element + the choices, for the dungeon UI selector + blind announcement.
  _cantripState(m) {
    const at = kitFor(m.cls).atwill;
    if (!at || at.effect !== 'bolt') return null;
    const choices = this._cantripChoices(m, at);
    const current = choices.some(c => c.key === m.cantrip) ? m.cantrip : at.key;
    return { current, choices: choices.map(c => ({ key: c.key, name: c.name, icon: c.icon, dtype: c.dtype })) };
  },
  // The cantrips a caster may choose among: the universal three (cold/acid/elec)
  // + their class's own at-will if it's a different element (the flame oracle
  // keeps Produce Flame as a 4th).
  _cantripChoices(m, at) {
    at = at || (kitFor(m.cls).atwill);
    const base = CANTRIPS.slice();
    if (at && at.effect === 'bolt' && !base.some(c => c.key === at.key)) base.push(CANTRIP_BY_KEY[at.key] || at);
    return base;
  },
  // Which cantrip fires this swing. Humans use their chosen m.cantrip; bots
  // auto-pick the element the target is LEAST resistant to (prefers vulnerable,
  // never wastes it on an immune foe).
  _activeCantrip(m, targetUid, at) {
    at = at || kitFor(m.cls).atwill;
    const choices = this._cantripChoices(m, at);
    if (m.isBot) {
      const e = this.enemies.find(x => x.uid === targetUid && x.hp > 0) || this._targetableEnemies()[0];   // fall back to a REAL foe, never a summoned ally
      if (e) {
        let best = choices[0], bestMult = -1;
        for (const c of choices) { const mult = this._resistMult(e, c.dtype); if (mult > bestMult) { bestMult = mult; best = c; } }
        return best;
      }
    }
    return CANTRIP_BY_KEY[m.cantrip] || at || choices[0];
  },
  // Set a human caster's chosen at-will cantrip (the dungeon action 'cantrip').
  setCantrip(playerId, key) {
    const m = this.member(playerId);
    if (!m || m.left) return { ok: false, error: 'not in this run' };
    const choices = this._cantripChoices(m);
    const pick2 = choices.find(c => c.key === key);
    if (!pick2) return { ok: false, error: 'not a cantrip you can cast' };
    m.cantrip = key;
    this._broadcast();
    return { ok: true, cantrip: key };
  },
  // Toggle a metamagic on/off for a SPONTANEOUS caster (stacking allowed). Only a
  // metamagic the caster has the FEAT for can be toggled. Active metamagic re-levels
  // the next damaging spell to a higher slot (see _slotLevelFor) and boosts it.
  setMetamagic(playerId, key) {
    const m = this.member(playerId);
    if (!m || m.left) return { ok: false, error: 'not in this run' };
    if (!isSpontaneous(m.cls)) return { ok: false, error: 'prepared casters bake metamagic into prepared spells, not on the fly' };
    const ff = fighterFeats(m.cls, m.level, this._isRanged(m));
    if (!ff[key] || !['intensify', 'empower', 'maximize', 'quicken'].includes(key)) return { ok: false, error: 'you don\'t have that metamagic feat' };
    m.metamagic = m.metamagic || { intensify: false, empower: false, maximize: false, quicken: false };
    m.metamagic[key] = !m.metamagic[key];
    this._broadcast();
    return { ok: true, metamagic: m.metamagic };
  },
  // ── SPELLBOOK PICKER (spell loadouts, Phase D) ────────────────────────────
  // One action, two ops. No `toggle` → return the picker MODEL: the class's
  // implemented spell pool (char-gated, level-gated) grouped by spell level,
  // what's currently prepared/known, and the per-level slot caps. With
  // `toggle: key` → flip that spell in/out of the loadout (per-level cap
  // enforced for prepared casters) and return the updated model. Changes SAVE
  // immediately (per class, like class_xp). Out of combat they are castable at
  // once (v3.37.182); mid-fight they land at the NEXT DOOR — the castable set
  // re-reads the DB in openDoor (PF1: you prepare between fights).
  loadout(playerId, payload = {}) {
    const m = this.member(playerId);
    if (!m || m.left) return { ok: false, error: 'not in this run' };
    if (!isCaster(m.cls)) return { ok: false, error: 'your class has no spells to prepare' };
    if (payload.toggle) {
      const r = this._loadoutToggle(m, String(payload.toggle));
      if (!r.ok) return r;
      // v3.37.182 (Josh: 'when you change spells it says it'll take effect next room. That does not happen' — it did land
      // at the door, but until then the pad kept the OLD list, even standing in the entry hall with no fight on): out of
      // combat the castable set is re-read NOW, so the pad shows the change at once. Mid-fight it still waits for the
      // door (PF1: you prepare between fights). `live` tells the client which sentence to speak.
      if (this.status !== 'combat') { this._computeCastable(m); this._broadcast(); }
      try { if (typeof this._log === 'function') { const _k = String(payload.toggle), _md = this._loadoutModel(m); this._log('loadout', { who: m.playerId, cls: m.cls, toggle: _k, on: _md.spont ? (_md.known || []).includes(_k) : Object.values(_md.prepared || {}).flat().includes(_k), live: this.status !== 'combat' }); } } catch (_) {}   // v3.37.183: a successful Spellbook change is a jsonl row (only refusals were)
    }
    return { ok: true, live: this.status !== 'combat', ...this._loadoutModel(m) };
  },
  // The spell keys a cleric's chosen domains grant (always castable, never a prepared pick). Empty for everyone else.
  _domainSpellKeys(m) {
    const out = new Set();
    if (m && m.cls === 'cleric') for (const dk of (db.getDomains(m.playerId, m.cls) || [])) { const d = DOMAINS[dk]; if (d && d.spells) for (const sk of Object.values(d.spells)) out.add(sk); }
    return out;
  },
  _loadoutModel(m) {
    const spont = isSpontaneous(m.cls);
    // THEURGE (Celeb): the loadout system has no 'theurge' KIT, so his pool is his
    // injected dual kit (theurgeKit) rather than kitSpells(cls) — otherwise the
    // Spellbook shows an empty list at every level.
    const src = (m.cls === 'theurge') ? theurgeKit().filter(ab => ab.slvl != null && ab.slvl >= 1) : loadouts.kitSpells(m.cls).filter(ab => this._charAllows(ab, m));
    // v3.37.181 (Josh, Olbryn: 'it won't let me forget Summon Monster on level eight… and a fire spell on first… it says I
    // know FOUR of THREE'): those two are his ELEMENTAL BLOODLINE's bonus spells — always known by PF1, so a toggle
    // changed nothing — and the menu counted them against a cap that excludes them. They now leave the togglable pool
    // and ride their own always-known list (bloodSpells), exactly like a cleric's domain spells.
    const _bloodKeys = spont ? (m._bloodSpellKeys || []) : [];
    const _kitAll = (m.cls === 'theurge') ? [] : loadouts.kitSpells(m.cls);
    const bloodSpells = _bloodKeys.map(k => { const ab = _kitAll.find(a => a.key === k) || (m._bloodSpells || []).find(a => a.key === k) || {}; return { key: k, name: ab.name || k, slvl: ab.slvl || null }; });
    // v3.37.183 (Josh: 'is there any merit to moving bloodline spells to the V key… and domain spells there too. That
    // would keep them separate and out of your main spell book… and then this is your main spell loadout'): a cleric's
    // domain spells leave the togglable pool exactly as bloodline spells did in v181, and both are read by the V key.
    const _domKeys = spont ? new Set() : this._domainSpellKeys(m);
    const pool = src
      .filter(ab => (m.level || 1) >= (ab.minLevel || 1) && !_bloodKeys.includes(ab.key) && !_domKeys.has(ab.key))   // only spells THIS character can cast at their level; bloodline and domain spells are listed apart (v3.37.183: on the V key)
      .map(ab => ({ key: ab.key, name: ab.name, icon: ab.icon || '✨', slvl: ab.slvl }));
    const caps = spont ? null : (slotsFor(m.cls, m.level || 1, m.castingMod) || {});
    // v3.37.142: a cleric's DOMAIN spells are always castable without occupying a
    // prepared slot (their +1/level domain slot is already in the caps) — the K
    // menu now SAYS so instead of leaving Josh hunting for how Dinvaya kept
    // casting spells he couldn't find in her loadout.
    const domainSpells = [];
    if (m.cls === 'cleric') {
      for (const dk of (db.getDomains(m.playerId, m.cls) || [])) {
        const d = DOMAINS[dk];
        if (d && d.spells) for (const sk of Object.values(d.spells)) { const ab = src.find(a => a.key === sk); if (ab && (m.level || 1) >= (ab.minLevel || 1) && !domainSpells.some(x => x.key === sk)) domainSpells.push({ key: sk, name: ab.name, slvl: ab.slvl || null, domain: d.name || dk }); }   // v3.37.183: only spells the engine has and this level reaches (an unbuilt key used to be read out raw)
      }
    }
    return spont
      ? { spont, pool, caps: this._knownCaps(m), slots: (slotsFor(m.cls, m.level || 1, m.castingMod) || {}), known: this._knownTrim(m, db.getKnownSpells(m.playerId, m.cls) || []), bloodSpells, bloodline: m.bloodline || 'none', bloodlineName: BLOOD.bloodlineName(m.bloodline), bloodlineClass: BLOOD.bloodlineClasses.includes(m.cls) }   // v3.37.164; v3.37.169: bloodline spells are always known
      : { spont, pool, caps, domainSpells, prepared: this._loadoutRebucket(m, db.getPreparedSpells(m.playerId, m.cls) || {}) };
  },
  // Self-heal a stored prepared map when a spell's slot LEVEL changes (e.g. the
  // metamagic-baked variants moving to their PF1-correct effective levels): any
  // key filed under the wrong level is re-bucketed to the spell's CURRENT slvl;
  // unknown keys drop; over-cap overflow trims. Keeps old saves from jamming a
  // level's cap with strays. (View-only here; a toggle persists the clean map.)
  _loadoutRebucket(m, prep) {
    // v3.37.142 (Josh's Dinvaya audit — 'she can carry four... it did not let me
    // [pick a fourth]'): her saved map held ANOTHER CHARACTER'S spells (Jason's
    // summondevil line) — legal kit keys that _charAllows hides from HER menu, so
    // they occupied slots INVISIBLY (menu showed 3 of 4, the 4th slot was a ghost)
    // — and worse, the overflow trim then deleted LEGITIMATE spells to make room
    // for the ghosts (her Summon Monster VIII vanished this way). The rebucket now
    // drops any key this member can't actually cast: wrong character (charAllows)
    // or above their level (a helper leveled DOWN keeps only what it can use).
    // Every kept key is VISIBLE in the menu, so counts always match what's heard.
    const kit = (m.cls === 'theurge' ? theurgeKit() : loadouts.kitSpells(m.cls));
    const byKey = {};
    for (const s of kit) if (s.slvl != null) byKey[s.key] = s;
    const caps = slotsFor(m.cls, m.level || 1, m.castingMod) || {};
    const _dom = this._domainSpellKeys(m);
    const out = {};
    for (const arr of Object.values(prep || {})) {
      for (const key of (Array.isArray(arr) ? arr : [])) {
        const ab = byKey[key];
        if (!ab) continue;                                   // spell no longer exists
        if (_dom.has(key)) continue;                         // v3.37.183: a pick the domain already grants — dropped, the pick comes back (Dinvaya's Heal, Mass Heal, Dispel Magic, Greater Dispel Magic)
        if (!this._charAllows(ab, m)) continue;              // another character's signature spell — a ghost occupant
        if ((m.level || 1) < (ab.minLevel || 1)) continue;   // above this member's level — invisible in the menu, uncastable anyway
        const sl = String(ab.slvl);
        out[sl] = out[sl] || [];
        if (!out[sl].includes(key)) out[sl].push(key);
      }
    }
    for (const sl of Object.keys(out)) {
      const cap = caps[sl] | 0;
      if (out[sl].length > cap) out[sl] = out[sl].slice(0, Math.max(0, cap));
    }
    return out;
  },
  // SPELLS KNOWN (v3.37.164 — Josh: 'I cannot be able to select more spells than I can know. I
  // should get a hard stop'). PF1 tables via knownCapsFor. _knownTrim heals a saved list made
  // before the cap existed (Olbryn's held 100+): saved order wins, ghosts drop (unknown key,
  // another character's spell, above this level), each spell level keeps its first CAP picks.
  _knownCaps(m) {
    const bl = m.bloodline && m.bloodline !== 'none';
    const caps = (typeof knownCapsFor === 'function' && knownCapsFor(m.cls, m.level || 1, bl)) || {};
    if (m.bloodline === 'arcane') for (const [at, sl] of [[9, 4], [13, 6], [17, 8]]) if ((m.level || 1) >= at && caps[sl] != null) caps[sl] += 1;   // v3.37.169: New Arcana — one extra spell known at 9, 13, 17
    return caps;
  },
  _knownTrim(m, list) {
    const caps = this._knownCaps(m), byKey = {}, n = {}, out = [];
    for (const sp of loadouts.kitSpells(m.cls)) byKey[sp.key] = sp;
    for (const key of (Array.isArray(list) ? list : [])) {
      const ab = byKey[key];
      if (!ab || out.includes(key) || !this._charAllows(ab, m) || (m.level || 1) < (ab.minLevel || 1) || (m._bloodSpellKeys || []).includes(key)) continue;   // v3.37.181: a saved pick that the bloodline already grants is dropped — the pick comes back
      const sl = ab.slvl, cap = caps[sl] | 0;
      n[sl] = n[sl] || 0;
      if (n[sl] >= cap) continue;
      n[sl]++; out.push(key);
    }
    return out;
  },
  _loadoutToggle(m, key) {
    const ab = loadouts.kitSpells(m.cls).find(s => s.key === key && this._charAllows(s, m));
    if (!ab) return { ok: false, error: 'not a spell your class can learn' };
    if ((m.level || 1) < (ab.minLevel || 1)) return { ok: false, error: `${ab.name} needs level ${ab.minLevel}` };
    if (isSpontaneous(m.cls) && (m._bloodSpellKeys || []).includes(key)) return { ok: false, error: `${ab.name} is a bloodline spell — always known. It uses none of your picks and cannot be forgotten` };   // v3.37.181
    if (isSpontaneous(m.cls)) {
      const known = this._knownTrim(m, db.getKnownSpells(m.playerId, m.cls) || []);   // heal an over-cap legacy list before toggling (v3.37.164)
      if (!known.includes(key)) {
        const sl = ab.slvl, cap = (this._knownCaps(m)[sl]) | 0;
        const have = known.filter(k => { const x = loadouts.kitSpells(m.cls).find(sp => sp.key === k); return x && x.slvl === sl; }).length;
        if (cap <= 0) return { ok: false, error: `you cannot know level-${sl} spells yet` };
        if (have >= cap) return { ok: false, error: `level ${sl} is full — you know ${have} of ${cap}. Forget one first` };
      }
      const next = known.includes(key) ? known.filter(k => k !== key) : [...known, key];
      if (!next.length) return { ok: false, error: 'you must know at least one spell' };
      db.setKnownSpells(m.playerId, m.cls, next);
    } else {
      const prep = this._loadoutRebucket(m, db.getPreparedSpells(m.playerId, m.cls) || {});   // heal stray levels before toggling
      const sl = String(ab.slvl);
      const list = Array.isArray(prep[sl]) ? [...prep[sl]] : [];
      if (list.includes(key)) prep[sl] = list.filter(k => k !== key);
      else {
        if (m.cls === 'cleric') { const _dk = (db.getDomains(m.playerId, m.cls) || []).find(dk => DOMAINS[dk] && Object.values(DOMAINS[dk].spells || {}).includes(key)); if (_dk) return { ok: false, error: `${ab.name} is a ${DOMAINS[_dk].name || _dk} domain spell — always ready, it needs no prepared slot` }; }   // v3.37.182: never spend a pick on a spell the domain already grants
        const cap = ((slotsFor(m.cls, m.level || 1, m.castingMod) || {})[sl]) | 0;
        if (cap <= 0) return { ok: false, error: `you have no level-${sl} slots yet` };
        if (list.length >= cap) return { ok: false, error: `level ${sl} is full — ${cap} different spell${cap === 1 ? ' is' : 's are'} the most you can prepare there. Unprepare one first. Each prepared spell can already be cast again and again, up to ${cap} casting${cap === 1 ? '' : 's'} a room at that level` };   // v3.37.183 (Josh: 'it's still unknown to me if I have seven slots, if I can prepare more than one slot of the same spell')
        prep[sl] = [...list, key];
      }
      db.setPreparedSpells(m.playerId, m.cls, prep);
    }
    return { ok: true };
  },
  // ── DOMAIN PICKER (Domains Phase C) ───────────────────────────────────────
  // One action, two ops (mirrors the Spellbook). No `toggle` → the picker MODEL:
  // all 8 domains (name/icon/blurb + granted power), the member's current picks
  // and the class cap. With `toggle: key` → flip that domain in/out (cap
  // enforced with a spoken-able reason). Changes SAVE immediately but land at
  // the NEXT DOOR (_domainSetup re-reads the DB each room) — "takes effect next
  // room". Dropping every pick reverts to the class default (a power always
  // exists — DOMAINS-DESIGN.md §5).
  domains(playerId, payload = {}) {
    const m = this.member(playerId);
    if (!m || m.left) return { ok: false, error: 'not in this run' };
    const max = maxDomainsFor(m.cls);
    if (!max) return { ok: false, error: 'your class has no domains' };
    if (payload.toggle) {
      const key = String(payload.toggle);
      if (!DOMAINS[key]) return { ok: false, error: 'no such domain' };
      const cur = db.getDomains(m.playerId, m.cls) || [];
      let next;
      if (cur.includes(key)) next = cur.filter(k => k !== key);
      else {
        if (cur.length >= max) return { ok: false, error: `a ${m.cls} may choose ${max} domain${max === 1 ? '' : 's'} — drop one first` };
        next = [...cur, key];
      }
      const r = db.setDomains(m.playerId, m.cls, next);
      if (!r.ok) return r;
    }
    return { ok: true, ...this._domainModel(m) };
  },
  // ── PAD LOADOUT — the numpad manager (v3.37.93, Josh + Tobias) ─────────────
  // The blind numpad has only 9 slots and ability lists outgrow it (the cavalier
  // pad overflow, v3.37.92). Players now HIDE abilities they don't use: hidden
  // keys are filtered out of the serialized pad (serialize.js), so the numbering
  // compacts immediately — slot indices stay stable because `slot` is the index
  // into the UNfiltered _abilitiesFor array. Purely presentational: a hidden
  // ability is still legal if invoked another way, and bots ignore hiding.
  // Forerunner of the planned feat pick/swap system. 'padpick' action: no
  // payload → model; { toggle: key } → flip + persist per class (db.hidden_pad).
  _padHiddenKeys(m) {
    if (!m._padHidden) {
      try { m._padHidden = new Set(db.getHiddenPad(m.playerId, m.cls) || []); } catch (_) { m._padHidden = new Set(); }
    }
    return m._padHidden;
  },
  _padMapOf(m) {
    if (!m._padMap) {
      try { m._padMap = db.getPadMap(m.playerId, m.cls) || {}; } catch (_) { m._padMap = {}; }
    }
    return m._padMap;
  },
  padPick(playerId, payload = {}) {
    const m = this.member(playerId);
    if (!m || m.left) return { ok: false, error: 'not in this run' };
    // PAD MAP v2 (v3.37.95, Josh's design): { assign: { slot: 1-9, key } } pins an
    // action to a numpad slot. key = ability key | 'attack' | 'spellbook' |
    // 'imbued' | 'none' (dead key) | '' (clear → back to auto-fill). The map is
    // stored raw; the CLIENT resolves it against the live action list, so a key
    // that stops existing (level reset, loadout change) just auto-fills — no
    // validation trap here beyond sanity.
    // v3.37.104 (Josh's ruling, silver-rabbit): { setMap: {1..9: key} } replaces
    // the WHOLE layout in one write — the client pins the current board first,
    // so an assignment changes exactly one key and NOTHING reflows. Hidden
    // abilities being pinned are un-hidden, same as single assigns.
    if (payload.setMap && typeof payload.setMap === 'object') {
      const map = {};
      for (const [k, v] of Object.entries(payload.setMap)) {
        const slot = parseInt(k, 10);
        if (!(slot >= 1 && slot <= 9)) continue;
        const key = String(v == null ? '' : v).slice(0, 40);
        if (key) map[slot] = key;
      }
      const hid2 = this._padHiddenKeys(m); let unhid = false;
      for (const v of Object.values(map)) if (hid2.has(v)) { hid2.delete(v); unhid = true; }
      if (unhid) db.setHiddenPad(m.playerId, m.cls, [...hid2]);
      db.setPadMap(m.playerId, m.cls, map);
      m._padMap = null;
      this._broadcast();
      return { ok: true, ...this._padModel(m) };
    }
    if (payload.assign) {
      const slot = parseInt(payload.assign.slot, 10);
      const key = String(payload.assign.key == null ? '' : payload.assign.key).slice(0, 40);
      if (!(slot >= 1 && slot <= 9)) return { ok: false, error: 'slot must be 1 to 9' };
      // Assigning a HIDDEN ability UN-HIDES it (v3.37.97 — Josh, scrambled-lynx:
      // his v1 hide/show hides emptied the v2 assignment catalog, with no blind
      // way to restore; picking something for a key must always just work).
      const hid = this._padHiddenKeys(m);   // cache-aware: the live set, loaded from db
      if (hid.has(key)) { hid.delete(key); db.setHiddenPad(m.playerId, m.cls, [...hid]); }
      const map = { ...this._padMapOf(m) };
      if (!key) delete map[slot]; else map[slot] = key;
      db.setPadMap(m.playerId, m.cls, map);
      m._padMap = null;
      this._broadcast();   // kit.padMap rides the next state → the pad re-resolves everywhere
      return { ok: true, ...this._padModel(m) };
    }
    if (payload.toggle) {
      const key = String(payload.toggle);
      const ab = this._abilitiesFor(m).find(a => a.key === key && this._charAllows(a, m));
      if (!ab) return { ok: false, error: 'no such ability' };
      const cur = new Set(db.getHiddenPad(m.playerId, m.cls) || []);
      if (cur.has(key)) cur.delete(key); else cur.add(key);
      db.setHiddenPad(m.playerId, m.cls, [...cur]);
      m._padHidden = null;   // lazy-rebuild from db on next read
      this._broadcast();     // the pad renumbers NOW (unlike domains, this is pure UI)
    }
    return { ok: true, ...this._padModel(m) };
  },
  _padModel(m) {
    const hidden = this._padHiddenKeys(m);
    // v3.37.104 (Josh, silver-rabbit: "it wouldn't let me assign Deadly Aim no
    // matter what" — his slayer is melee): the catalog now applies the same
    // stance rule the pad itself uses — no Deadly Aim for a melee wielder, no
    // Power Attack for a ranged one. Never offer what the pad can't show.
    const rangedNow = this._isRanged(m);
    const abs = this._abilitiesFor(m).filter(ab => this._charAllows(ab, m) && this._loadoutAllows(ab, m)
      && !(ab.powerattack && rangedNow) && !(ab.deadlyaim && !rangedNow));
    return {
      abilities: abs.map(ab => ({
        key: ab.key, name: ab.name, icon: ab.icon || '✨',
        desc: ab.desc || '',
        slvl: ab.slvl != null ? ab.slvl : null,   // v3.37.97: lets the N catalog exclude spells (they live in the Spellbook, not on pad keys)
        hidden: hidden.has(ab.key),
        minLevel: ab.minLevel || 1,   // v3.37.135: the catalog must TELL a low-level hero an entry is level-locked —
        locked: (m.level || 1) < (ab.minLevel || 1),   // Josh assigned locked Channel Negative, the pad couldn't show it, and it read as "the manager is broken"
      })),
      shown: abs.filter(ab => !hidden.has(ab.key)).length,
      map: this._padMapOf(m),   // explicit slot assignments (v3.37.95)
    };
  },
  // ── CLASS-PROGRESSION REFERENCE (Josh: "what does each level give me?") ───
  // A pure lookup: per-level gain summaries for the member's class from their
  // next level up to +9 (capped at 20), built from the same _levelGains the
  // level-up announcement uses so the two never drift. The blind X key speaks
  // these ("press 1 for level N+1…"); no state changes.
  progression(playerId) {
    const m = this.member(playerId);
    if (!m || m.left) return { ok: false, error: 'not in this run' };
    const cur = m.level || 1;
    const next = [];
    for (let L = cur + 1; L <= Math.min(20, cur + 9); L++) {
      const gains = this._levelGains(m, L - 1, L);
      next.push({ level: L, gains: gains.length ? gains.join(', ') : 'steady growth' });
    }
    // v3.37.132 (Josh: 'I need a menu that tells me what each level fucking does...
    // I can't go back and look at past levels'): the FULL ladder, levels 2-20,
    // past and future, each labeled — the client's X menu arrows through it.
    const all = [];
    for (let L = 2; L <= 20; L++) {
      const gains = this._levelGains(m, L - 1, L);
      all.push({ level: L, past: L <= cur, gains: gains.length ? gains.join(', ') : 'steady growth' });
    }
    return { ok: true, level: cur, cls: m.cls, next, all };
  },
  _domainModel(m) {
    const picks = db.getDomains(m.playerId, m.cls) || [];
    let spells = [];   // v3.37.183: the V key reads the spells the chosen domains grant (clerics; inquisitors get the power only)
    try { if (m.cls === 'cleric') spells = (this._loadoutModel(m).domainSpells || []).slice().sort((a, b) => (a.slvl || 0) - (b.slvl || 0)); } catch (_) {}
    return {
      max: maxDomainsFor(m.cls),
      picks, spells,
      domains: Object.values(DOMAINS).map(d => ({
        key: d.key, name: d.name, icon: d.icon, blurb: d.blurb,
        power: d.granted ? d.granted.name : null,
        limit: d.granted ? d.granted.limit : null,
        picked: picks.includes(d.key),
      })),
    };
  },
  // Improved at-will: casting stat to-hit AND to-damage (1d6 + casting mod), with
  // BAB-based iteratives (2nd ray at BAB 6, 3rd at 11, 4th at 16). Each ray is a
  // separate ranged touch; if the target drops, later rays carry to the next foe.
  _abCantrip(m, ab, e0) {
    const cm = m.castingMod || 0;
    const offs = (m.iteratives && m.iteratives.length) ? m.iteratives : [0];
    const sound = ab.sound || pick(SND.lightning);
    let target = e0, played = false;
    for (const off of offs) {
      if (!target || target.hp <= 0) target = this._targetableEnemies()[0];   // a real foe, not a summoned ally
      if (!target) break;
      const touchAC = this._enemyAC(target, { touch: true });
      const base = babFor(m.cls || 'fighter', m.level || 1) + cm + off;
      const roll = dRoll(20), total = roll + base;
      const snd = played ? null : sound; played = true;
      if (roll !== 20 && (roll === 1 || total < touchAC)) {
        this._note(`${ab.icon} ${m.nickname}'s ${ab.name} misses ${target.name}. [d20 ${roll} ${this._fmtBonus(base)} = ${total} vs touch ${touchAC}]`, snd);
        continue;
      }
      const raw = Math.max(1, dRollN(ab.dice || 1, ab.die || 6) + cm);
      const dmg = this._dmgE(target, raw, ab.dtype);
      this._note(`${ab.icon} ${m.nickname}'s ${ab.name} hits ${target.name} for ${dmg} ${ab.dtype || ''}${this._resistTag(target, ab.dtype)}.${this._afterEnemyHit(target)}`, snd);
      if (target.hp <= 0) this._tryBanter(m, 'down', { enemy: target.name });
      if (target.hp <= 0 && target.type === 'undead') this._radianceQuip(m, 'radiance_undead_down', { enemy: target.name });   // Vaughan's magus-craft unmakes the dead → Radiance erupts
    }
    this._echoToTable(sound);
  },
  _abBolt(m, ab, targetUid) {
    m.flatFooted = false;
    const e = this.enemies.find(x => x.uid === targetUid && x.hp > 0) || this.livingEnemies()[0];
    if (!e) return;
    if (ab.cantrip) return this._abCantrip(m, ab, e);   // improved model + iteratives
    const touchAC = this._enemyAC(e, { touch: true });   // ranged touch — ignores armor & natural armor
    const toHit = this._spellToHit(m);   // BAB + casting-stat mod (house rule: spell stat, not Dex)
    const roll = dRoll(20), total = roll + toHit;
    const sound = ab.sound || pick(SND.lightning);
    if (roll !== 20 && (roll === 1 || total < touchAC)) { this._note(`${ab.icon} ${m.nickname}'s ${ab.name} misses ${e.name}. [d20 ${roll} ${this._fmtBonus(toHit)} = ${total} vs touch ${touchAC}]`, sound); this._echoToTable(sound); return; }
    const raw = Math.max(1, this._rollSpell(m, this._spellDice(ab, m), ab.die || 3, ab) + (ab.flat || 0));
    const dmg = this._dmgE(e, raw, ab.dtype);
    this._note(`${ab.icon} ${m.nickname}'s ${ab.name} hits ${e.name} for ${dmg} ${ab.dtype || ''}${this._resistTag(e, ab.dtype)}.${this._afterEnemyHit(e)}`, sound);
    if (e.hp <= 0) this._tryBanter(m, 'down', { enemy: e.name });
    if (e.hp <= 0 && e.type === 'undead') this._radianceQuip(m, 'radiance_undead_down', { enemy: e.name });   // undead unmade by Vaughan's bolt → Radiance erupts
    this._echoToTable(sound);
  },
  // Area damage with a save for half — Burning Hands / Holy Smite / Lightning
  // Bolt / Fireball. Hits up to ab.maxTargets foes (chosen or auto).
  _abAoe(m, ab, payload) {
    const dc = this._spellDC(m, ab), dice = this._spellDice(ab, m);
    let chosen;
    if (ab.randFoes || ab.randBase || ab.randN) {
      // Fireball-style: a RANDOM 1dN of the living enemies. Cone of Cold uses
      // randBase+randDie → 2+1d3 foes; Cloudkill uses randN d randDie → 3d4 foes.
      const living = this._targetableEnemies().slice();
      for (let i = living.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [living[i], living[j]] = [living[j], living[i]]; }
      let n;
      if (ab.randN) { n = 0; for (let i = 0; i < ab.randN; i++) n += dRoll(ab.randDie || 4); }
      else if (ab.randBase) n = (ab.randBase || 0) + dRoll(ab.randDie || 1);
      else n = dRoll(ab.randFoes);
      chosen = living.slice(0, n);
    } else {
      chosen = this._enemyTargets(payload, ab.maxTargets || 2);
    }
    const sound = (ab.sounds ? pick(ab.sounds) : ab.sound) || pick(SND.lightning), parts = [];   // Fireball/Lightning alternate from a pool
    const saveStat = ab.save || 'reflex';
    const saveLbl = saveStat === 'fort' ? 'Fort' : saveStat === 'will' ? 'Will' : 'Ref';
    // PF1e: the burst rolls its damage ONCE; every target saves against that same
    // number. Fail = full, save = half — or NONE if they have Evasion (a Reflex-
    // save area effect only). Resistance/vulnerability still applies per target.
    // Metamagic (Empower ×1.5 / Maximize) applies to the one shared roll.
    const full = this._rollSpell(m, dice, ab.die || 6, ab);
    // COUNTS-ONLY report (Josh): the save TYPE + DC + the rolled damage stated ONCE,
    // then a TALLY of how many failed / saved / were slain — NOT a per-enemy list.
    // Keeps mid-combat narration fast; the blind player inspects enemies (E) on their
    // own turn for exactly who's left and how hurt.
    let failN = 0, savedN = 0, slainN = 0, blindN = 0, srN = 0, searedN = 0, proneN = 0, slowN = 0, stunN = 0, immuneN = 0, typeN = 0, fatN = 0, groundN = 0;
    for (const e of chosen) {
      if (!ab.noSR && this._srBlocks(m, e, ab, true)) { srN++; continue; }   // PF1 SR: checked per target, tallied (counts-only for Josh); noSR (v3.37.175): Stone Call is rubble, not magic on the target
      const _am = ab.vsAlign ? (this._alignIs(e, ab.vsAlign) ? 1 : this._alignIs(e, { lawful: 'chaotic', chaotic: 'lawful', good: 'evil', evil: 'good' }[ab.vsAlign]) ? 0 : 0.5) : 1;   // Chaos Hammer / Order's Wrath (v3.37.160): opposed full, neutral half, same-aligned immune (PF1)
      if (_am === 0) { immuneN++; continue; }
      if (ab.onlyType && e.type !== ab.onlyType) { typeN++; continue; }   // Shatter (v3.37.162): constructs only
      const sv = ab.noSave ? { saved: false, total: null } : this._saveVs(this._enemySave(e, saveStat), dc);   // noSave (v3.37.175): Stone Call
      const evaded = sv.saved && saveStat === 'reflex' && e.evasion;
      // SUNLIGHT spells (Sunbeam/Sunburst, v3.37.143 — Josh: 'is it affecting undead
      // to the effect that it needs to?'): the daylight table, per target — UNDEAD
      // take 1d6 per caster level (max 15d6), light-vulnerable undead (vampires)
      // 1d8 per level. Rolled per seared target; the living share the one burst roll.
      let tFull = full;
      if (ab.sunlight && e.hp > 0) {
        const lightVuln = e.lightVuln || /vampire/i.test(e.name || '');
        if (lightVuln || e.type === 'undead') { tFull = this._rollSpell(m, Math.min(15, Math.max(1, m.level || 1)), lightVuln ? 8 : 6, ab); searedN++; }
      }
      const raw = Math.floor((sv.saved ? (evaded ? 0 : Math.floor(tFull / 2)) : tFull) * _am);
      this._dmgE(e, raw, ab.dtype);
      // SUNBURST-style rider: a failed save also BLINDS (3 rounds, like Glitterdust).
      if (ab.blindRider && !sv.saved && e.hp > 0) { e.blinded = Math.max(e.blinded || 0, 3); blindN++; }
      if (ab.proneRider && !sv.saved && e.hp > 0 && !e.flying) { e.prone = true; proneN++; }   // Earthquake (v3.37.159): a failed save throws a grounded foe PRONE
      if (ab.slowRider && !sv.saved && e.hp > 0 && _am === 1) { e.slowed = Math.max(e.slowed || 0, dRoll(6)); slowN++; }   // Chaos Hammer (v3.37.160): lawful foes that fail are SLOWED 1d6
      if (ab.stunRider && !sv.saved && e.hp > 0 && _am === 1) { e.stunned = Math.max(e.stunned || 0, 1); stunN++; }   // Greater Shout / Order's Wrath (v3.37.160): a failed save also STUNS a round
      if (ab.fatigueRider && !sv.saved && e.hp > 0 && e.type !== 'undead' && e.type !== 'construct') { e.fatigued = Math.max(e.fatigued || 0, 99); fatN++; }   // Sirocco (v3.37.175, APG batch A1): FATIGUED for the room (the unliving do not tire)
      if (ab.groundRider && !sv.saved && e.hp > 0 && e.flying) { e.flying = false; e.prone = true; e._downedFlyer = true; groundN++; }   // Sirocco: a flyer is torn from the sky — prone and reachable until it stands (enemyAI re-flies it then)
      if (sv.saved) savedN++; else failN++;
      if (e.hp <= 0) slainN++;
    }
    const tally = `${failN} hit${blindN ? ` (${blindN} BLINDED)` : ''}${proneN ? ` (${proneN} knocked PRONE)` : ''}${slowN ? ` (${slowN} SLOWED)` : ''}${stunN ? ` (${stunN} STUNNED)` : ''}${fatN ? ` (${fatN} FATIGUED)` : ''}${groundN ? ` (${groundN} torn from the sky)` : ''}${searedN ? `, ${searedN} undead SEARED by true daylight` : ''}${savedN ? `, ${savedN} saved` : ''}${srN ? `, ${srN} spell-resisted` : ''}${immuneN ? `, ${immuneN} same-aligned untouched` : ''}${typeN ? `, ${typeN} not ${ab.onlyType} — untouched` : ''}${slainN ? `, ${slainN} slain` : ''}`;
    this._note(`${ab.icon} ${m.nickname} casts ${ab.name} — ${ab.noSave ? 'no save' : `${saveLbl} DC ${dc}`} (${full}${ab.dtype ? ` ${ab.dtype}` : ''}): ${tally}.`, sound);
    this._echoToTable(sound);
    // THE STORM LINGERS (v3.37.143 — Josh: 'they keep going after you cast... you
    // can be doing other things but also causing damage'): Call Lightning (3d6
    // bolts) and Call Lightning Storm (5d6) stay overhead for the room — a free
    // bolt auto-called at the start of each of the caster's turns (_stormStrike),
    // hunting with the caster's senses like the spirit spells.
    // ONE SKY PER CASTER (v3.37.144 — spicy-dumpling: Josh cast Call Lightning under
    // his own 5d6 storm and it silently shrank to 3d6 with the clock reset — "quit
    // sticking around"). The bigger storm stands (the luck-channel doctrine): a
    // lesser cast keeps its opening strike but is swallowed; an equal cast RENEWS
    // the clock; a greater cast replaces. Every outcome is spoken.
    if (ab.stormCall) {
      const dice = ab.stormDice || 3, rounds = Math.min(10, Math.max(1, m.level || 1)), old = m.storm;
      if (old && old.dice > dice) this._note(`⛈️ ${m.nickname}'s greater storm (${old.dice}d6, ${old.rounds} rd left) still rules the sky — the lesser storm is swallowed into it.`);
      else {
        m.storm = { rounds, dice, dc, name: ab.name, dtype: ab.stormType || 'electricity', negates: !!ab.stormNegates };   // Flaming Sphere (v3.37.162): a fire storm, Reflex negates
        this._note(`⛈️ ${old ? (old.dice === dice ? 'The storm is RENEWED' : `The new storm swallows the old ${old.dice}d6 one`) : 'The storm LINGERS over the field'} — a free ${dice}d6 bolt on each of ${m.nickname}'s turns (${rounds} rounds).`);
      }
    }
  },
  // One round of a lingering storm: a single free bolt at the caster's mark
  // (current target first, then unreachable flyers — _spiritTarget's doctrine).
  _stormStrike(m) {
    const st = m.storm; if (!st) return;
    st.rounds -= 1;
    const e = this._spiritTarget(m);
    if (e) {
      const sv = this._saveVs(this._enemySave(e, 'reflex'), st.dc);
      const raw = Math.max(1, this._rollSpell(m, st.dice, 6, {}));
      const dmg = sv.saved ? (st.negates ? 0 : Math.floor(raw / 2)) : raw;
      this._dmgE(e, dmg, st.dtype || 'electricity');
      const snd = pick(SND.lightning);
      // v3.37.145 (Josh: 'on my turn, no sound, no voice report'): the bolt is a
      // turnStart line — the blind narrator folds it into the 'Your turn' prompt — and
      // its sound goes out on the dedicated dungeon:sfx channel, because the state
      // broadcast plays only the first THREE fresh sounds (oldest first) and after a
      // big enemy phase the bolt's lightning was never among them.
      this._note(`${st.dtype === 'fire' ? `🔥 ${m.nickname}'s ${st.name} rolls over ${e.name}` : `🌩️ ${m.nickname}'s storm hurls a bolt at ${e.name}`} — ${dmg} ${st.dtype || 'electricity'}${sv.saved ? (st.negates ? ' (saved — it rolls past)' : ' (saved for half)') : ''}.${this._afterEnemyHit(e)} (${st.rounds} rd left)`, null, { turnStart: true });
      this._emitChainSfx([snd]);
    } else if (st.rounds > 0) this._note(`🌩️ ${m.nickname}'s storm crackles overhead but finds nothing ${m.nickname} can see to strike. (${st.rounds} rd left)`, null, { turnStart: true });   // v3.37.144: a silent round read as "did nothing" to a blind player
    if (st.rounds <= 0) { m.storm = null; this._note(`⛈️ ${m.nickname}'s storm rumbles itself out.`, null, { turnStart: true }); }
    this._broadcast();
  },
  // Disintegrate (PF1e): a ranged TOUCH ATTACK; on a hit, 2d6 per caster level
  // (cap 40d6 at CL20). Fortitude PARTIAL — a made save still takes 5d6 (NOT
  // half). Anything reduced to 0 HP is disintegrated into fine dust.
  // RAYS AND ILLUSIONS (v3.37.148 — Josh: 'make sure disintegrate isn't some cool badass
  // thing that bypasses illusion magic'): an attack-roll spell obeys the same PF1 rules as a
  // sword. An unseen foe has TOTAL CONCEALMENT (50% miss unless the caster sees the unseen);
  // a mirror-imaged foe takes the ray on a figment 1-in-(N+1) times — the figment bursts.
  // True Seeing / blindsense pierce the illusion; See Invisibility beats only the concealment.
  // Used by Disintegrate, the ray spells and the touch spells. He was right: none of them checked.
  _rayEvades(m, e, ab) {
    const pierceInvis = m.trueSeeing || m.seeInvis || (m.blindsense > 0), pierceIllusion = m.trueSeeing || (m.blindsense > 0);
    if (e.invisible && !pierceInvis && dRoll(2) === 1) { this._note(`${ab.icon} ${m.nickname}'s ${ab.name} streaks through where ${e.name} is NOT — the unseen foe's total concealment foils it.`); return true; }
    if (e.images > 0 && !pierceIllusion && dRoll(e.images + 1) !== 1) { e.images -= 1; this._note(`🪞 ${m.nickname}'s ${ab.name} bursts a mirror image of ${e.name} — ${e.images} decoy${e.images === 1 ? '' : 's'} left.`); return true; }
    return false;
  },
  _abDisintegrate(m, ab, payload) {
    const e = this._oneEnemy(payload); if (!e) return;
    const sound = ab.sound || pick(SND.lightning);
    const touchAC = this._enemyAC(e, { touch: true });
    const toHit = this._spellToHit(m);   // BAB + casting-stat mod (house rule: spell stat, not Dex)
    const roll = dRoll(20), total = roll + toHit;
    if (roll !== 20 && (roll === 1 || total < touchAC)) {
      this._note(`${ab.icon} ${m.nickname}'s ${ab.name} ray streaks wide of ${e.name}. [touch d20 ${roll} ${this._fmtBonus(toHit)} = ${total} vs ${touchAC}]`, sound);
      this._echoToTable(sound); return;
    }
    if (this._rayEvades(m, e, ab)) { this._echoToTable(sound); return; }   // v3.37.148: images / concealment (PF1)
    const ndice = 2 * Math.min(20, m.level || 1);          // 2d6 / level, max 40d6
    const dc = this._spellDC(m, ab);
    const sv = this._saveVs(this._enemySave(e, ab.save || 'fort'), dc);
    const raw = sv.saved ? dRollN(5, 6) : dRollN(ndice, 6);   // Fort partial → only 5d6 on a save
    const dmg = this._dmgE(e, raw, ab.dtype);
    const dust = e.hp <= 0;
    this._note(`${ab.icon} ${m.nickname}'s ${ab.name} ray hits ${e.name} — Fort ${sv.total} vs ${dc}: ${sv.saved ? `partial ${dmg}` : `${dmg} force`}${this._resistTag(e, ab.dtype)}.${dust ? ` ☠️ ${e.name} crumbles to DUST!` : ''}`, sound);
    if (dust) this._tryBanter(m, 'down', { enemy: e.name });
    this._echoToTable(sound);
  },
  // Magic Missile — auto-hit force darts (PF1: 1 dart, +1 per 2 caster levels,
  // max 5; each 1d4+1). Darts split across selected foes if more than one.
  _abMissile(m, ab, payload) {
    const darts = Math.min(5, 1 + Math.floor(((m.level || 1) - 1) / 2));   // L1:1 L3:2 L5:3 L7:4 L9:5
    let targets = this._enemyTargets(payload, darts, { noFill: true });   // v3.37.181: the darts go exactly where they were aimed
    if (!targets.length) { const e = this._oneEnemy(payload); if (!e) return; targets = [e]; }
    const sound = ab.sound || pick(SND.lightning), parts = [];
    for (let i = 0; i < darts; i++) {
      const e = targets[i % targets.length];
      if (!e || e.hp <= 0) continue;
      // PF1: the Shield spell stops Magic Missiles cold (boss pre-cast ward).
      if (e.shieldUp) { parts.push(`${e.name} 🛡SHIELDED`); continue; }
      const d = dRoll(4) + 1;
      this._dmgE(e, d);
      parts.push(`${e.name} ${d}${e.hp <= 0 ? ' ☠️' : ''}`);
      if (e.hp <= 0) this._tryBanter(m, 'down', { enemy: e.name });
    }
    this._note(`${ab.icon} ${m.nickname} looses ${darts} Magic Missile${darts > 1 ? 's' : ''} (auto-hit) — ${parts.join(', ')}.`, sound);
    this._echoToTable(sound);
  },
  // Ranged touch rays (Scorching Ray): 1+¼level rays of 4d6 each.
  _abRays(m, ab, payload) {
    let e = this._oneEnemy(payload); if (!e) return;
    // PF1e Scorching Ray: 1 ray, +1 per 4 caster levels past 3rd → 2 rays at CL7,
    // 3 at CL11. Each ray rolls to hit (4d6 fire) and is RESOLVED ONE AT A TIME — if
    // the target drops, the next ray redirects to another foe (you don't pre-commit
    // all rays to one target). When it SPLITS (2+), use the dramatic fire-combo sound.
    const rays = Math.max(1, Math.min(3, 1 + Math.floor(((m.level || 1) - 3) / 4)));
    const toHit = this._spellToHit(m);   // BAB + casting-stat mod (house rule: spell stat, not Dex)
    const sound = (rays >= 2 && ab.splitSound) ? ab.splitSound : (ab.sound || pick(SND.lightning));
    const tally = new Map();   // uid -> { name, dmg, hits }
    let anyHit = false;
    for (let i = 0; i < rays; i++) {
      if (!e || e.hp <= 0) e = this._targetableEnemies()[0];   // redirect to a fresh foe
      if (!e) break;                                            // nothing left to burn
      const rec = tally.get(e.uid) || { name: e.name, dmg: 0, hits: 0 };
      const roll = dRoll(20);
      if ((roll === 20 || (roll !== 1 && roll + toHit >= this._enemyAC(e, { touch: true }))) && !this._rayEvades(m, e, ab)) {   // v3.37.148: each ray can burst a figment / miss the unseen
        const d = this._dmgE(e, dRollN(ab.dice || 4, ab.die || 6), ab.dtype);
        rec.dmg += d; rec.hits++; anyHit = true;
        if (e.hp <= 0) this._tryBanter(m, 'down', { enemy: e.name });
      }
      tally.set(e.uid, rec);
    }
    if (!anyHit) { this._note(`${ab.icon} ${m.nickname}'s ${ab.name} (${rays} ray${rays > 1 ? 's' : ''}) all miss.`, sound); this._echoToTable(sound); return; }
    const parts = [...tally.values()].filter(r => r.hits).map(r => `${r.hits} ray${r.hits > 1 ? 's' : ''} → ${r.name} for ${r.dmg}`);
    const hitN = [...tally.values()].reduce((s, r) => s + r.hits, 0);
    const missed = rays - hitN;
    // State the number of rays FIRED (1 / 2 at CL7 / 3 at CL11), so a missed ray
    // doesn't make it look like fewer rays launched (Tobias: "only seeing 1 ray").
    this._note(`${ab.icon} ${m.nickname}'s ${ab.name} fires ${rays} ray${rays > 1 ? 's' : ''} — ${parts.join('; ')}${missed > 0 ? ` (${missed} miss${missed > 1 ? 'es' : ''})` : ''} ${ab.dtype || 'fire'}.`, sound);
    this._echoToTable(sound);
  },
  // Spellstrike: a weapon hit carrying bonus elemental dice (+ optional debuff).
  _abSpellstrike(m, ab, payload) {
    const e = this._oneEnemy(payload); if (!e) return;
    m.weapon = weaponOf(m.gear, m.weaponKey);
    const r = this._swingVsAC(m, this._enemyAC(e), e);
    const sound = MAGUS_SPELLSTRIKE_SFX[m.nickname] || ab.sound || r.sound;
    if (!r.hit) { this._note(`${ab.icon} ${m.nickname}'s ${ab.name} misses ${e.name}. ${this._atkStr(r)}`, sound); this._echoToTable(sound); return; }
    const dn = this._spellDice(ab, m);
    // MAXIMIZED → every die is its max (no roll). EMPOWERED → ×1.5. CAN-CRIT → the
    // spell damage rides the weapon's crit multiplier too (Maximized Shocking Grasp).
    let bonus = this._rollSpell(m, dn, ab.die || 6, ab);   // per-ability maximized/empowered + the magus's metamagic feats (Intensify raises dn via _spellDice)
    if (r.crit) bonus *= (m.weapon.critMult || 2);       // the channelled spell rides the weapon's crit (×2 scimitar, ×3, …) — EVERY spellstrike, not just the Max one
    const sbonus = this._resisted(e, bonus, ab.dtype);    // spell rider vs the foe's ELEMENTAL resistance (shock, cold, fire…)
    const total = r.damage + sbonus;                      // r.damage already passed PHYSICAL DR (weapon type vs the foe's DR)
    this._dmgE(e, total);
    let extra = '';
    if (r.crit) extra += ' — CRIT!';
    if (ab.debuff === 'sickened' && e.hp > 0) { e.sickened = SICKENED_ROUNDS; extra += ' — sickened (−2 to hit/dmg/saves)!'; }
    // Vampiric Touch: the negative energy heals the magus for what it drained.
    if (ab.lifesteal && bonus > 0) {
      const healed = Math.min(bonus, m.maxHp - m.hp);
      if (healed > 0) { m.hp += healed; extra += ` — drains ${healed} life (${m.hp}/${m.maxHp})!`; }
      else extra += ' — but is already at full vigor.';
    }
    // Forceful Strike — BULL RUSH: the foe is shoved, provoking a free attack from
    // one of the magus's melee allies (the closest stand-in for an attack of opportunity).
    if (ab.allyAOO && e.hp > 0) {
      const allies = this.livingParty().filter(a => a.playerId !== m.playerId && !a.flying);
      const ally = allies.length ? pick(allies) : null;
      if (ally) {
        ally.weapon = weaponOf(ally.gear, ally.weaponKey);
        const ra = this._swingVsAC(ally, this._enemyAC(e), e);
        if (ra.hit) { this._dmgE(e, ra.damage); extra += ` ${ally.nickname} seizes the opening — ${ra.damage}!`; if (e.hp <= 0) this._tryBanter(ally, 'down', { enemy: e.name }); }
        else extra += ` ${ally.nickname}'s free swing misses.`;
      }
    }
    this._note(`${ab.icon} ${m.nickname} ${ab.name}s ${e.name} for ${r.damage}${r.drTag || ''} weapon + ${sbonus}${this._resistTag(e, ab.dtype)} ${ab.dtype || ''} = ${total}.${extra}${this._afterEnemyHit(e)}`, sound);
    if (e.hp <= 0) this._tryBanter(m, 'down', { enemy: e.name });
    this._echoToTable(sound);
  },
  // MONK Stunning Fist (free class feature, 1/room): a precise strike — a normal
  // attack, and on a hit the foe makes a Fort save (DC 10 + ½ level + WIS mod) or
  // is STUNNED, losing its next turn (e.loseTurn — same plumbing as Trip).
  _abStunningFist(m, ab, payload) {
    const e = this._oneEnemy(payload); if (!e) return;
    m.weapon = weaponOf(m.gear, m.weaponKey);
    const r = this._swingVsAC(m, this._enemyAC(e), e);
    const sound = ab.sound || r.sound;
    if (!r.hit) { this._note(`${ab.icon} ${m.nickname}'s Stunning Fist misses ${e.name}. ${this._atkStr(r)}`, sound); this._echoToTable(sound); return; }
    this._dmgE(e, r.damage);
    const dc = 10 + Math.floor((m.level || 1) / 2) + ((m.mods && m.mods.wis) || 0);
    // v3.37.176 (Josh, silver-gecko: 'stunning fist is not saying if it works or not… if they have to make a fort
    // save'): both of his Fists that run KILLED the target, so no save was rolled and nothing was said. The line
    // now always names the Fort save: slain outright (no save needed), immune, FAILS → stunned, or saves.
    let extra = '';
    if (e.hp > 0) {
      if (mindImmune(e)) extra = ` — no Fort save: ${e.name} is immune to stunning (no living body).`;   // PF1: undead & constructs ignore the stun (the strike still hurt)
      else {
        const sv = this._saveVs(this._enemySave(e, 'fort'), dc);
        if (!sv.saved) { e.loseTurn = true; extra = ` — Fort save ${sv.total} vs DC ${dc} FAILS: STUNNED, it loses its next turn!`; }
        else extra = ` — Fort save ${sv.total} vs DC ${dc}: it shakes off the stun.`;
      }
    } else extra = ` — slain outright, no Fort save needed (DC ${dc}).`;
    this._note(`${ab.icon} ${m.nickname}'s Stunning Fist ${r.crit ? 'CRITS' : 'strikes'} ${e.name} for ${r.damage}${r.drTag || ''}.${extra}${this._afterEnemyHit(e)}`, sound);
    if (e.hp <= 0) this._tryBanter(m, 'down', { enemy: e.name });
    this._echoToTable(sound);
  },
  // ── MAGUS spell handlers ───────────────────────────────────────────────────
  // Glitterdust — a burst of clinging dust BLINDS a random 1d4 foes (Will negates).
  // Blinded = −4 to its own attacks, denied Dex (easier to hit, Sneak-Attackable).
  _abGlitterdust(m, ab, payload) {
    const sound = ab.sound;
    if (ab.revealOnly) {   // Faerie Fire (v3.37.160): no save — every invisible foe is limned and REVEALED for the room
      const seen = this.livingEnemies().filter(e => e.invisible && !e.summoned);
      for (const e of seen) e.invisible = false;
      this._note(`${ab.icon} ${m.nickname} casts ${ab.name} — pale light limns every foe${seen.length ? `: ${seen.map(e => e.name).join(', ')} stand${seen.length === 1 ? 's' : ''} REVEALED` : ' (nothing was hidden)'}.`, sound);
      this._echoToTable(sound); return;
    }
    const dc = this._spellDC(m, ab);
    const n = (ab.randBase || 1) + dRoll(ab.randDie || 4);
    const pool = this._targetableEnemies().slice();
    for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
    const targets = pool.slice(0, n);
    if (!targets.length) { this._note(`${ab.icon} ${m.nickname}'s ${ab.name} settles on no one.`, sound); this._echoToTable(sound); return; }
    const parts = []; let failN = 0, saveN = 0;
    for (const e of targets) {
      const sv = this._saveVs(this._enemySave(e, ab.save || 'will'), dc);
      if (!sv.saved) { e.blinded = BLIND_ROUNDS; failN++; parts.push(`${e.name} BLINDED [${sv.total} vs ${dc}]`); }
      else { saveN++; parts.push(`${e.name} resists [${sv.total} vs ${dc}]`); }
    }
    // 3+ targets → a succinct count (kind to chat AND the blind narrator); the
    // per-foe outcome lives on each enemy's condition chips. 1-2 keep detail.
    const detail = targets.length <= 2 ? parts.join('; ') : `${failN} BLINDED, ${saveN} resist [Will DC ${dc}]`;
    this._note(`${ab.icon} ${m.nickname} casts ${ab.name} on ${targets.length} foe${targets.length === 1 ? '' : 's'} — ${detail}.`, sound);
    this._echoToTable(sound);
  },
  // Invisibility Purge (cleric/inquisitor 3rd): a blaze of revealing light that DOES NOT
  // DISCRIMINATE (Tobias). It's an emanation, not a targeted dispel — EVERY invisible
  // creature in the room is dragged into view, YOUR OWN ALLIES INCLUDED, and while it burns
  // NOTHING on either side can turn invisible again this room. So purging while your rogue
  // is set up for a Sneak Attack burns him too — that's the cost, and it's the point.
  // (It does NOT touch mirror image / displacement — those are illusions, not concealment;
  // that's True Seeing's job.) `this.invisPurged` is the room flag: _abInvisible refuses
  // for heroes, and enemyAI checks it before an enemy vanishes. Reset at room start.
  _abInvisPurge(m, ab) {
    const sound = ab.sound || pick(SND.flesh);
    this.invisPurged = true;
    const foes = [], allies = [];
    for (const e of this.livingEnemies()) {
      e._invisPurged = true;
      if (e.invisible) { e.invisible = false; foes.push(e.name); }
    }
    for (const a of this.livingParty()) {
      if (a.invisible || a.greaterInvis) { a.invisible = false; a.greaterInvis = false; allies.push(a.nickname); }
    }
    const parts = [];
    if (foes.length)   parts.push(`${foes.length} hidden foe${foes.length === 1 ? '' : 's'} dragged into the light (${foes.join(', ')})`);
    if (allies.length) parts.push(`but it spares NO ONE — ${allies.join(' & ')} ${allies.length === 1 ? 'is' : 'are'} stripped of invisibility too`);
    const tag = parts.length ? parts.join(', ') : 'nothing was hidden';
    this._note(`${ab.icon} ${m.nickname} casts ${ab.name} — ${tag}. Nothing on EITHER side can vanish for the rest of the room.`, sound);
    this._echoToTable(sound);
  },
  // Mirror Image — shimmering decoys soak incoming attacks (1d4 + 1 per 3 levels, max 8).
  _abMirrorImage(m, ab) {
    const lvl = m.level || 1;
    const cl = ['paladin', 'ranger', 'antipaladin', 'bloodrager'].includes(m.cls) ? Math.max(1, lvl - 3) : lvl;   // v3.37.165: a 4-level caster's CASTER LEVEL is class level − 3 (PF1) — Josh's L9 bloodrager was conjuring 7 images
    m.images = Math.min(8, dRoll(4) + Math.floor(cl / 3));   // PF1: 1d4 + 1 per three caster levels, max 8
    this._note(`${ab.icon} ${m.nickname} conjures ${m.images} mirror image${m.images > 1 ? 's' : ''} — decoys to soak incoming attacks!`, ab.sound);
    this._echoToTable(ab.sound);
  },
  // Blade Lash — strike one foe for weapon damage AND attempt to TRIP it (a combat-
  // maneuver check). On a success it is knocked prone and loses its turn.
  _abBladeLash(m, ab, payload) {
    const e = this._oneEnemy(payload); if (!e) return;
    m.weapon = weaponOf(m.gear, m.weaponKey);
    const r = this._swingVsAC(m, this._enemyAC(e), e);
    const sound = ab.sound || r.sound;
    if (!r.hit) { this._note(`${ab.icon} ${m.nickname}'s ${ab.name} cracks past ${e.name}. ${this._atkStr(r)}`, sound); this._echoToTable(sound); return; }
    this._dmgE(e, r.damage);
    let extra = '';
    if (e.hp > 0) {
      const blocked = this._tripBlocked(e);   // PF1: no legs / airborne / >1 size larger
      if (blocked) extra = ` — ${blocked}, cannot be tripped.`;
      else { const a = this._attackRoll(m, e, this._tripDefBonus(e)); if (a.hit) { e.prone = true; e.loseTurn = true; extra = ' — TRIPPED prone, it loses its turn!'; } else extra = ' — but it keeps its feet.'; }
    }
    this._note(`${ab.icon} ${m.nickname}'s ${ab.name} whips ${e.name} for ${r.damage}${r.drTag || ''}.${extra}${this._afterEnemyHit(e)}`, sound);
    if (e.hp <= 0) this._tryBanter(m, 'down', { enemy: e.name });
    this._echoToTable(sound);
  },
  // Bladed Dash — strike one foe, then the magus blurs out of reach: UNTARGETABLE
  // (by attacks, buffs, or heals) until the start of their next turn.
  _abBladedDash(m, ab, payload) {
    const e = this._oneEnemy(payload); if (!e) return;
    m.weapon = weaponOf(m.gear, m.weaponKey);
    const r = this._swingVsAC(m, this._enemyAC(e), e);
    const sound = ab.sound || r.sound;
    if (r.hit) { this._dmgE(e, r.damage); if (e.hp <= 0) this._tryBanter(m, 'down', { enemy: e.name }); }
    m.untargetable = true;   // cleared at the start of the magus's next turn (see _advanceToActor)
    this._note(r.hit
      ? `${ab.icon} ${m.nickname} DASHES through ${e.name} for ${r.damage}${r.drTag || ''} and blurs out of reach — untargetable until next turn!${this._afterEnemyHit(e)}`
      : `${ab.icon} ${m.nickname} dashes past ${e.name} (a miss) and blurs out of reach — untargetable until next turn. ${this._atkStr(r)}`, sound);
    this._echoToTable(sound);
  },
  // Dimensional Blade — a FREE action: the magus's strikes resolve as TOUCH attacks
  // (ignore armor & natural armor) for 1 round (see touchStrike in _swingVsAC).
  _abDimBlade(m, ab) {
    m.touchStrike = 1;   // active this turn; cleared at the start of the next turn (1 round)
    this._note(`${ab.icon} ${m.nickname} phases the blade half a step sideways — strikes hit on TOUCH this round!`, ab.sound);
    this._echoToTable(ab.sound);
  },
  // Haste — the whole party blurs with speed. Each ally gets ONE extra attack on
  // their turn (see _hasteBonus), consumed when they act.
  _abHaste(m, ab) {
    const sound = ab.sounds ? pick(ab.sounds) : ab.sound;
    // PF1 duration: 1 round per caster level (each hasted turn grants an extra
    // attack; _hasteBonus decrements the counter). It always clears at room end
    // with the other buffs, so a long-enough fight is the only thing that ends it
    // early — which almost never happens (rooms rarely run past ~10 rounds).
    const turns = Math.max(1, m.level || 1);
    // The real HASTE spell (key 'haste') grants the extra attack PLUS +1 to hit,
    // +1 dodge AC, +1 Reflex (via _hasteMod). Blessing of Fervor (key
    // 'blessingoffervor') grants ONLY the extra attack — its PF1 haste choice.
    const full = ab.key === 'haste';
    for (const a of this.livingParty()) { a.hasted = turns; a.hasteFull = full; }
    // The caster spent THIS turn casting — their own extra attack waits until
    // their next turn (so the cast plays the Haste sound, not an immediate swing).
    m._justHasted = true;
    const extra = full ? ' (extra attack, +1 to hit, +1 AC, +1 Reflex)' : ' (an extra attack each turn)';
    this._note(`${ab.icon} ${m.nickname} casts ${ab.name} — the party blurs with speed for ${turns} turn${turns > 1 ? 's' : ''}!${extra}`, sound);
    this._echoToTable(sound);
  },
  // Dispel Magic — strip the worst debuff off an afflicted ally (or self).
  // Dispel Magic auto-targets: the WORST-afflicted ally (strip their debuffs); or
  // if no ally is debuffed, strip the strongest BUFF off a foe (haste / combat
  // bonuses), if any.
  // PF1 dispel check: 1d20 + caster level vs DC 11 + the effect's caster level.
  // (The +10 CL cap is folded into the CL itself; Greater Dispel adds +4 — its
  // superior unweaving.) Returns { ok, roll, total, dc }. NOT auto-success on a 20
  // (caster-level checks aren't, in PF1).
  _dispelCheck(m, effectCL, greater) {
    const cl = (m.level || 1) + (greater ? 4 : 0);
    const roll = dRoll(20), total = roll + cl, dc = 11 + Math.max(1, effectCL | 0);
    return { ok: total >= dc, roll, total, dc, cl };
  },
  // A foe's effective caster level — what its OWN magic (pre-cast wards, self-buffs)
  // is dispelled against. Its CR stands in for its caster level; NO dungeon-depth
  // floor (that was the bug — depth, not the effect, inflated the DC).
  _enemyCL(e) { return Math.max(1, crToNum(e.cr) || (e.level || 0) || 1); },
  // The caster level of the WORST dispellable debuff on a hero — DC = 11 + this.
  // Each debuff is stamped with its source's CL when applied (e.g. paralyzedCL);
  // EFFECT_CL_FLOOR is the minimum (the spell's level), so the DC reflects the
  // EFFECT, not how deep you've delved.
  _dispellableCL(a) {
    let cl = 1;
    for (const k of Object.keys(EFFECT_CL_FLOOR)) {
      const active = (k === 'paralyzed') ? (a.paralyzed > 0 && a.heldDC != null) : (a[k] > 0);   // spell-held only — ghoul paralysis isn't a spell
      if (active) cl = Math.max(cl, a[k + 'CL'] || 0, EFFECT_CL_FLOOR[k]);
    }
    return cl;
  },
  // The foe most WORTH a dispel turn, or null (Tobias's economics, 2026-07-03):
  // SPELL-flight 4 (grounds an untouchable caster — "very valuable"), Invisibility
  // 3, Haste 3, big combat buffs 3, Mirror Image on a boss 2. Static AC wards
  // (Shield / Mage Armor / Shield of Faith / Stoneskin) score 0 — "not worth a
  // turn". Threshold 3. Innate wings (harpy, dragon) are NOT spell-flight.
  _dispelWorthyFoe() {
    // ADAPTIVE ECONOMICS (v3.37.88 — Josh's pushback on the "don't peel AC wards"
    // rule: "if your badass fighter with +15 BAB can't hit, what's your spellcaster
    // with +10 gonna do? At that point does dispelling mage armor become somewhat of
    // a priority?" He's right: against a NIGH-UNHITTABLE warded foe — the AC-38+
    // pit-fiend class — stripping ANY pre-cast ward beats whiffing, so wards rate
    // the turn there. Against ordinary foes the old rule stands: attack, don't peel.
    const worth = (e) => ((e.flyCast || (e.precast && e.precast.includes('fly'))) && e.flying ? 4 : 0)
      + (e.invisible ? 3 : 0) + (e.hasted > 0 ? 3 : 0)
      + ((e.buffs && ((e.buffs.toHit || 0) + (e.buffs.dmg || 0)) >= 3) ? 3 : 0)
      + (e.images > 0 && e.boss ? 2 : 0)
      + ((e.precast && e.precast.length && (e.ac || 0) >= 38) ? 3 : 0);
    return this._targetableEnemies().filter(e => worth(e) >= 3).sort((a, b) => worth(b) - worth(a))[0] || null;
  },
  _abCleanse(m, ab, payload) {
    const sound = ab.sound;
    const FAIL_SOUND = '/audio/vine_boom.mp3';   // a FAILED dispel check (Foundry sting)
    // PF1 (Tobias 2026-07-03): Dispel Magic ends active SPELL effects ONLY —
    // hold/paralysis from a SPELL (heldDC set), Slow, magical blindness. A
    // monster's grapple, a stunning blow, sickness and lingering nausea are
    // PHYSICAL and stay (struggle, Grease, or heal them instead). REMOVE
    // PARALYSIS is the exception spell: it frees paralysis of ANY source —
    // even a ghoul's Su touch, which Dispel can't reach — plus Slow (PF1).
    const isRemovePara = ab.key === 'removeparalysis', isRemoveBlind = !!ab.removeBlind, isRemoveCurse = !!ab.removeCurse, isBreak = !!ab.breakEnchant;   // Remove Blindness/Deafness (v3.37.154, CRB batch 4)
    const sev = isRemovePara
      ? (a) => (a.paralyzed > 0 ? 5 : 0) + (a.slowed > 0 ? 2 : 0)
      : isRemoveBlind ? (a) => (a.blinded > 0 ? 3 : 0)
      : isRemoveCurse ? (a) => (a.cursed ? 4 : 0)   // Remove Curse (v3.37.155, CRB batch 5)
      : isBreak ? (a) => (a.paralyzed > 0 ? 5 : 0) + (a.cursed ? 4 : 0) + (a.slowed > 0 ? 2 : 0) + (a.blinded > 0 ? 2 : 0)   // Break Enchantment (v3.37.162): everything lasting, with a check
      : (a) => ((a.paralyzed > 0 && a.heldDC != null) ? 5 : 0) + (a.slowed > 0 ? 2 : 0) + (a.blinded > 0 ? 2 : 0);
    // EXPLICIT pick (human party-card / enemy selection) — honor it. Invalid
    // explicit targets were already refused in _useAbility with a told-to-the-
    // caster reason, so a resolved pick here is a valid one. No pick → the
    // smart auto logic below (same as the AI).
    const pickId = payload && (payload.allyUid || payload.targetUid);
    const tAlly = pickId ? this.livingParty().find(a => a.playerId === (payload.allyUid || payload.targetUid)) : null;
    const tFoe = (pickId && !tAlly) ? this._targetableEnemies().find(e => e.uid === payload.targetUid) : null;
    const explicit = !!(tAlly || tFoe);
    // 1) Worst debuff on an ally. The hostile magic's caster level ≈ the toughest
    //    foe present (the likely source), floored by the dungeon depth.
    const hurt = (tAlly && sev(tAlly) > 0) ? tAlly
               : (!explicit ? this.livingParty().filter(a => sev(a) > 0).sort((x, y) => sev(y) - sev(x))[0] : null);
    if (hurt) {
      const effectCL = this._dispellableCL(hurt);   // DC = 11 + the EFFECT's caster level (PF1), not depth
      const dc = (isRemovePara || isRemoveBlind || isRemoveCurse) ? { ok: true, roll: '—', cl: 0, total: 'auto', dc: '—' } : this._dispelCheck(m, effectCL, ab.greater);   // the Remove spells need no check (PF1) — v3.37.154
      if (!dc.ok) {   // the weave HOLDS
        this._note(`${ab.icon} ${m.nickname} casts ${ab.name} on ${hurt.nickname} — but the hostile magic HOLDS! [dispel d20 ${dc.roll} +${dc.cl} = ${dc.total} vs DC ${dc.dc}]`, FAIL_SOUND);
        this._echoToTable(FAIL_SOUND); return;
      }
      const cleared = [];
      // Spell effects only (see the ruling above) — grapple/stun/sickness/nausea stay.
      if (hurt.paralyzed > 0 && (isRemovePara || isBreak || (!isRemoveBlind && !isRemoveCurse && hurt.heldDC != null))) { hurt.paralyzed = 0; hurt.heldDC = null; cleared.push('paralysis'); }
      if (!isRemoveBlind && !isRemoveCurse && hurt.slowed > 0)    { hurt.slowed = 0; hurt._slowTick = 0; cleared.push('slow'); }
      if (!isRemovePara && !isRemoveCurse && hurt.blinded > 0) { hurt.blinded = 0; cleared.push('blindness'); }
      if ((isRemoveCurse || isBreak) && hurt.cursed) { hurt.cursed = false; cleared.push('the curse'); }   // v3.37.155: only Remove Curse lifts a Bestow Curse (PF1: it cannot be dispelled)
      // Name what dispel CAN'T touch that's still on them (v3.37.81 — Josh, run
      // proud-waffle: heard "clears paralysis" then still lost his turn to a
      // SEPARATE stun. The clear line now says what remains, so a cleared hold
      // followed by a lost turn is no longer a mystery).
      const _still = [hurt.stunned > 0 && 'stunned', hurt.grappled && 'grappled', hurt.asleep && 'asleep', hurt.sickened > 0 && 'sickened'].filter(Boolean);
      this._note(`${ab.icon} ${m.nickname} casts ${ab.name} on ${hurt.nickname} — clears ${cleared.join(', ')}!${_still.length ? ` (but they are STILL ${_still.join(' and ')} — that's physical, beyond dispel)` : ''} [dispel ${dc.total} vs DC ${dc.dc}]`, sound);
      this._echoToTable(sound); return;
    }
    // The Remove spells cure — they never dispel a foe (v3.37.155: Remove Curse/Blindness/Paralysis aimed at a foe, or with nobody afflicted, find nothing to cure).
    if (isRemovePara || isRemoveBlind || isRemoveCurse || isBreak) { this._note(`${ab.icon} ${m.nickname} casts ${ab.name} — but nobody here is ${isRemoveCurse ? 'cursed' : isRemoveBlind ? 'blinded' : isBreak ? 'under a lasting enchantment' : 'held or slowed'}; the spell finds nothing to cure.`, sound); this._echoToTable(sound); return; }
    // 2) No ally debuff → strip the strongest buff off a foe (dispel check vs ITS CL).
    //    Boss PRE-CAST wards (mage armor / shield / stoneskin / fire ward / fly /
    //    shield of faith) count — plain Dispel peels ONE, Greater sweeps them all.
    const foeScore = (e) => (e.hasted > 0 ? 3 : 0) + ((e.precast && e.precast.length) ? e.precast.length * 2 : 0) + (e.invisible ? 3 : 0) + (e.images > 0 ? 2 : 0) + (e.flyCast ? 2 : 0) + (e.buffs ? ((e.buffs.toHit || 0) + (e.buffs.dmg || 0) + (e.buffs.ac || 0) + (e.buffs.bonusDice || 0)) : 0);
    const foe = (tFoe && foeScore(tFoe) > 0) ? tFoe
              : (!explicit ? this._targetableEnemies().filter(e => foeScore(e) > 0).sort((x, y) => foeScore(y) - foeScore(x))[0] : null);
    if (foe) {
      { const _led = this._ccLedger(m); _led['dispel:' + foe.uid] = (_led['dispel:' + foe.uid] || 0) + 1; }   // v3.37.148: EVERY foe-dispel counts toward the per-foe cap (Josh: the lich re-flew and Olbryn re-stripped it five times — a duel that never ends)
      const dc = this._dispelCheck(m, this._enemyCL(foe), ab.greater);   // DC = 11 + the foe's caster level (PF1), not depth
      if (!dc.ok) {   // its enchantment HOLDS
        // FUTILITY tally (v3.37.84): two of these vs the same foe and the bot's
        // dispel branch stops feeding it turns (Femmik at +18 vs the Pit Fiend's
        // DC 32, four failed casts in a row — run clever-ferret).
        this._note(`${ab.icon} ${m.nickname} casts ${ab.name} on ${foe.name} — but its enchantment HOLDS! [dispel d20 ${dc.roll} +${dc.cl} = ${dc.total} vs DC ${dc.dc}]`, FAIL_SOUND);
        this._echoToTable(FAIL_SOUND); return;
      }
      const stripped = [];
      // Revert one pre-cast ward (Greater: all of them), undoing its mechanics.
      const PRE_NAME = { magearmor: 'Mage Armor', shield: 'Shield', shieldoffaith: 'Shield of Faith', stoneskin: 'Stoneskin', protfire: 'fire ward', fly: 'Fly' };
      const revert = (key) => {
        if (key === 'magearmor') foe.ac -= 4;
        else if (key === 'shield') { foe.ac -= 4; foe.shieldUp = false; }
        else if (key === 'shieldoffaith') { foe.ac -= 3; foe.touchAC -= 3; }
        else if (key === 'stoneskin') { if (typeof foe.dr === 'number') foe.dr = 0; }
        else if (key === 'protfire') foe.fireWard = 0;
        else if (key === 'fly') { foe.flying = false; foe.prone = true; foe.loseTurn = true; }   // dispelled mid-air → CRASHES prone
        stripped.push(PRE_NAME[key] || key);
        if (key === 'fly') stripped[stripped.length - 1] += ' (it CRASHES to the ground!)';
      };
      // Peel ONE enchantment (plain Dispel) or ALL of them (Greater) — HIGH-VALUE
      // first (Tobias 2026-07-03: grounding spell-flight is worth the turn, a
      // static AC ward is not, so wards peel only when nothing better remains):
      // spell-Fly → Invisibility → Haste → Mirror Image → combat buffs → wards.
      const peelOne = () => {
        if (foe.flyCast)   { foe.flyCast = false; foe.flying = !!(foe.precast && foe.precast.includes('fly')); foe.prone = true; foe.loseTurn = true; stripped.push('Fly (it CRASHES to the ground!)'); return true; }
        if (foe.precast && foe.precast.includes('fly')) { foe.precast.splice(foe.precast.indexOf('fly'), 1); revert('fly'); return true; }
        if (foe.invisible) { foe.invisible = false; stripped.push('Invisibility'); return true; }
        if (foe.hasted > 0){ foe.hasted = 0; stripped.push('haste'); return true; }
        if (foe.images > 0){ foe.images = 0; stripped.push('Mirror Image'); return true; }
        if (foe.buffs)     { foe.buffs = null; stripped.push('combat buffs'); return true; }
        if (foe.precast && foe.precast.length) { revert(foe.precast.pop()); return true; }
        return false;
      };
      if (ab.greater) { while (peelOne()) { /* sweep everything */ } } else { peelOne(); }
      this._note(`${ab.icon} ${m.nickname} casts ${ab.name} on ${foe.name} — strips its ${stripped.join(' & ')}! [dispel ${dc.total} vs DC ${dc.dc}]`, sound);
      this._echoToTable(sound); return;
    }
    // Nothing magical to dispel — NOT a failed check, so no fail sting.
    this._note(`${ab.icon} ${m.nickname} casts ${ab.name} — but there's nothing to dispel.`, sound);
    this._echoToTable(sound);
  },
  // Invisibility — enemies can't target you until you attack (see _targetableParty
  // and the m.invisible=false clears in _playerAttack / offensive _useAbility).
  _abInvisible(m, ab, payload) {
    if (ab.greater) {
      // GREATER INVISIBILITY — stays up the whole fight, even when attacking. The
      // caster's CHOSEN ally wins; else best on a ROGUE ally (constant Sneak
      // Attack); else the caster.
      const party = this.livingParty();
      let target = this._pickedAlly(payload, { alive: true });
      if (!target) target = ab.selfOnly ? m : (party.find(a => isSneakClass(a.cls) && a.playerId !== m.playerId) || m);   // v3.37.169: Fleeting Glance (fey) is yourself only
      target.invisible = true; target.greaterInvis = true;
      const who = (target.playerId === m.playerId) ? 'themselves' : target.nickname;
      const bonus = isSneakClass(target.cls) ? ' — and every strike a Sneak Attack!' : '';
      this._note(`${ab.icon} ${m.nickname} wraps ${who} in GREATER INVISIBILITY — unseen for the whole fight${bonus}`, ab.sound);
      this._echoToTable(ab.sound);
      return;
    }
    // The caster's CHOSEN ally (Josh: hide Vaughn, not always Nomkath), else the
    // MOST-HURT ally (least current HP) — not necessarily the caster.
    if (ab.party) {   // Invisibility Sphere / Mass Invisibility (v3.37.160): the whole party, each unseen until they strike
      for (const a of this.livingParty()) a.invisible = true;
      this._note(`${ab.icon} ${m.nickname} casts ${ab.name} — the whole party fades from sight, each unseen until they strike.`, ab.sound);
      this._echoToTable(ab.sound); return;
    }
    const target = this._pickedAlly(payload, { alive: true }) || this.livingParty().slice().sort((a, b) => a.hp - b.hp)[0] || m;
    target.invisible = true;
    const who = (target.playerId === m.playerId) ? 'themselves' : target.nickname;
    this._note(`${ab.icon} ${m.nickname} cloaks ${who} in INVISIBILITY — unseen until they strike.`, ab.sound);
    this._echoToTable(ab.sound);
  },
  // Mage Armor — a run-long +4 armor AC (see _acBonus). A free action; the flag is
  // NOT cleared on room reset, so it lasts the whole dungeon.
  _abMageArmor(m, ab) {
    m.mageArmor = true;
    this._note(`${ab.icon} ${m.nickname} weaves MAGE ARMOR — +4 armor AC for the rest of the dungeon.`, ab.sound);
    this._echoToTable(ab.sound);
  },
  // Overland Flight — a RUN-long flight (m.overlandFlight; re-asserted each room in
  // _resetAbilities). Grounded foes can't reach the caster; they can still cast.
  _abOverlandFlight(m, ab) {
    m.overlandFlight = true; m.flying = true;
    if (ab.canHitFlyers) m.canHitFlyers = true;   // magus version — can also melee airborne foes
    this._note(`${ab.icon} ${m.nickname} rises on OVERLAND FLIGHT — airborne for the rest of the dungeon (grounded foes can't reach them).`, ab.sound);
    this._echoToTable(ab.sound);
  },
  // Infernal Healing, Greater — fast healing 4 on the most-wounded ally (or a chosen
  // ally). Ticks at the start of that ally's turn (see _advanceToActor); lasts the room.
  _abInfernalHeal(m, ab, payload) {
    // The caster's CHOSEN ally wins; else the ally with the LEAST current HP right
    // now — INCLUDING downed/dying allies below 0 HP (the fast healing can knit
    // them back up). If everyone is at full HP, the caster takes it themselves.
    const wounded = this.party.filter(a => !a.left && !a.dead && a.hp < a.maxHp);
    const target = this._pickedAlly(payload) || (wounded.length ? wounded.slice().sort((a, b) => a.hp - b.hp)[0] : m);
    target.infernalHeal = ab.heal || 4;
    const who = (target.playerId === m.playerId) ? 'themselves' : target.nickname;
    this._note(`${ab.icon} ${m.nickname} anoints ${who} with infernal ichor — fast healing ${target.infernalHeal} HP/turn for the rest of the room.`, ab.sound);
    this._echoToTable(ab.sound);
  },
  // Black Tentacles — a room hazard: each round (and on the cast) it grapples a
  // random 1d4+1 ungrappled foes (PF1 grapple: CMB vs CMD). v3.37.185, by the book: a
  // seized foe is GRAPPLED, not helpless (−2 attacks, −2 AC, cannot move — _grappledTurn),
  // and takes 1d6+4; each round the field re-checks the ones it holds at +5 and a success
  // crushes for 1d6+4 again. The tentacles never pin. Lasts the room.
  _abBlackTentacles(m, ab) {
    const cl = m.level || 1;
    this.blackTentacles = { cmb: cl + 5, caster: m.playerId, sound: ab.sound };   // CMB ≈ caster level + Str/size
    this._note(`${ab.icon} ${m.nickname} conjures BLACK TENTACLES — the floor erupts with grasping limbs!`, ab.sound);
    this._echoToTable(ab.sound);
    this._blackTentaclesTick();   // grab immediately on the cast
  },
  _blackTentaclesTick() {
    const bt = this.blackTentacles; if (!bt) return;
    const live = this._targetableEnemies().filter(e => e.hp > 0);
    let crushed = 0, crushDmg = 0, slain = 0;
    for (const e of live.filter(x => x.grappled && x.grappledBy === 'tentacles')) {
      const roll = dRoll(20);
      if (roll === 20 || (roll !== 1 && roll + bt.cmb + 5 >= 10 + (e.toHit || 0) + 2)) { crushDmg += this._dmgE(e, dRoll(6) + 4); crushed++; if (e.hp <= 0) slain++; }
    }
    const free = live.filter(e => !e.grappled && e.hp > 0);
    for (let i = free.length - 1; i > 0; i--) { const j = dRoll(i + 1) - 1; [free[i], free[j]] = [free[j], free[i]]; }
    const grabbed = free.slice(0, dRoll(4) + 1);   // 1d4+1 foes
    let seized = 0, resisted = 0;                   // COUNTS-ONLY report (Josh: consistent AoE narration)
    for (const e of grabbed) {
      const ecmd = 10 + (e.toHit || 0) + 2;                    // foe's CMD (rough)
      const roll = dRoll(20), tot = roll + bt.cmb;
      if (roll === 20 || tot >= ecmd) { e.grappled = true; e.pinned = false; e.grappledBy = 'tentacles'; e.grappleRounds = 99; seized++; crushDmg += this._dmgE(e, dRoll(6) + 4); if (e.hp <= 0) slain++; }
      else resisted++;
    }
    if (seized || resisted || crushed) { this._note(`🦑 The black tentacles lash out — ${seized} seized${resisted ? `, ${resisted} resisted` : ''}${crushed ? `, ${crushed} already held and squeezed` : ''}${crushDmg ? ` — ${crushDmg} crushing damage in all` : ''}${slain ? `, ${slain} slain ☠️` : ''}.`, bt.sound); this._broadcast(); }
  },
  // Suffocation — single living target (not undead/constructs): Fort save or DIE.
  // A made save (or a boss too tough to fell outright) still takes heavy damage.
  // Phantasmal Killer / Weird (v3.37.156, CRB batch 6): a nightmare only a MIND can see —
  // Will to disbelieve (no effect), then Fortitude or DIE of fright; a made Fortitude
  // save still takes 3d6 (Weird: and STUNS a round — PF1's 1 Str damage has no surface
  // here). Mind-affecting fear + death effect: the mindless and the unliving are immune.
  // A boss never drops outright (the savedie boss rule): a failed Fort is half its max HP.
  _abPhantasm(m, ab, payload) {
    const sound = ab.sound || pick(SND.lightning);
    const DEAD = /golem|skelet|zombie|wraith|ghost|lich|vampire|wight|ghoul|ghast|shadow|ooze|elemental|construct|undead/i;
    const all = ab.target === 'aoe' ? this._enemyTargets(payload, ab.maxTargets || 6) : [this._oneEnemy(payload)].filter(Boolean);
    const immuneOf = (e) => mindImmune(e) || e.type === 'undead' || e.type === 'construct' || DEAD.test(e.name || '');
    const picked = all.filter(e => !immuneOf(e));
    if (!picked.length) { const e0 = all[0]; this._note(`${ab.icon} ${m.nickname} casts ${ab.name}${e0 ? ` on ${e0.name}` : ''} — but ${e0 ? (mindImmune(e0) ? this._mindImmuneWhy(e0) : 'nothing there lives to be frightened to death') : 'nothing there has a mind to frighten'}. No effect.`, sound); this._echoToTable(sound); return; }
    const dc = this._spellDC(m, ab); const died = [], shrugged = [], wracked = [];
    for (const e of picked) {
      const will = this._saveVs(this._enemySave(e, 'will'), dc);
      if (will.saved) { shrugged.push(`${e.name} [Will ${will.total}]`); continue; }
      const fort = this._saveVs(this._enemySave(e, 'fort'), dc);
      if (!fort.saved && !e.boss) { this._dmgE(e, e.hp + 20, ab.dtype); died.push(`${e.name} [Fort ${fort.total}]`); continue; }
      const dmg = this._dmgE(e, !fort.saved ? Math.max(6, Math.floor((e.maxHp || 20) * 0.5)) : dRollN(3, 6), ab.dtype);
      if (fort.saved && ab.target === 'aoe') e.stunned = Math.max(e.stunned || 0, 1);   // Weird: a made save still staggers (PF1: stunned 1 round)
      wracked.push(`${e.name} ${dmg}${e.hp <= 0 ? ' ☠️' : ''}${fort.saved && ab.target === 'aoe' ? ' (stunned)' : ''} [Fort ${fort.total}]`);
    }
    const parts = [];
    if (died.length) parts.push(`DIES OF FRIGHT: ${died.join(', ')} ☠️`);
    if (wracked.length) parts.push(`wracked: ${wracked.join(', ')}`);
    if (shrugged.length) parts.push(`disbelieves it: ${shrugged.join(', ')}`);
    this._note(`${ab.icon} ${m.nickname} casts ${ab.name} — DC ${dc}: ${parts.join('; ')}.`, sound);
    this._echoToTable(sound);
  },
  _abSaveDie(m, ab, payload) {
    if (ab.phantasm) return this._abPhantasm(m, ab, payload);   // Phantasmal Killer / Weird (v3.37.156)
    const e = this._oneEnemy(payload); if (!e) return;
    const sound = ab.sound || pick(SND.lightning);
    // Only living, breathing creatures answer a death effect — undead, constructs,
    // oozes and elementals are immune (by type, with a name fallback). Undeath to
    // Death INVERTS the filter (its target gate already refused the living).
    const immune = ab.onlyUndead ? false : (e.type === 'undead' || e.type === 'construct'
      || /golem|skelet|zombie|wraith|ghost|lich|vampire|wight|ghoul|ghast|shadow|ooze|elemental|construct|undead/i.test(e.name || ''));
    if (immune) {
      this._note(`${ab.icon} ${m.nickname} casts ${ab.name} on ${e.name} — but ${ab.killNote ? 'no living soul answers the call' : "it doesn't breathe"}. No effect.`, sound);
      this._echoToTable(sound); return;
    }
    const svLbl = (ab.save || 'fort') === 'will' ? 'Will' : (ab.save === 'reflex' ? 'Ref' : 'Fort');
    const dc = this._spellDC(m, ab);
    const sv = this._saveVs(this._enemySave(e, ab.save || 'fort'), dc);
    if (!sv.saved && !e.boss) {
      this._dmgE(e, e.hp + 20, ab.dtype);   // lethal
      this._note(`${ab.icon} ${m.nickname} ${ab.killNote ? `casts ${ab.name} — ${e.name} ${ab.killNote}` : `SUFFOCATES ${e.name}`}! [${svLbl} ${sv.total} vs ${dc}] ☠️`, sound);
    } else {
      const frac = !sv.saved ? 0.5 : 0.25;   // boss-failed = half max HP; made save = a quarter
      const dmg = this._dmgE(e, Math.max(6, Math.floor((e.maxHp || 20) * frac)), ab.dtype);
      this._note(`${ab.icon} ${m.nickname}'s ${ab.name} ${ab.killNote ? 'wracks' : 'chokes'} ${e.name} — ${!sv.saved ? 'too mighty to fell outright' : 'it endures the worst of it'}: ${dmg} damage. [${svLbl} ${sv.total} vs ${dc}]${e.hp <= 0 ? ' ☠️' : ''}`, sound);
    }
    this._echoToTable(sound);
  },
  // TIME STOP (v3.37.125, Toby: 'basically it's to get some other spells up
  // quickly... it can be used for summoning but the summons cannot attack within
  // the time stop'). PF1's 1d4+1 rounds become 1d4+1 FREE castings: the cast
  // itself is a free action (def flag), and each following non-offensive cast
  // this turn is free too (the tail hook in _useAbility). Aiming at a foe crashes
  // time back. Summons rise on the caster's initiative, so their first act
  // naturally waits for time to resume. Bots get the intent without the UI: an
  // immediate auto-volley of their best unapplied buffs.
  _abTimeStop(m, ab) {
    const n = dRoll(4) + 1;
    if (m.isBot) {
      let castCount = 0;
      const abs = this._abilitiesFor(m);
      for (let i = 0; i < abs.length && castCount < n; i++) {
        const a = abs[i];
        if (!a || a.key === 'timestop' || a.target === 'enemy' || a.target === 'aoe') continue;
        if (!(a.effect === 'buff' || a.effect === 'magearmor' || a.effect === 'overlandflight' || a.effect === 'mirrorimage' || a.effect === 'summon')) continue;
        if (a.sticky && ((m.buffApplied && m.buffApplied[a.key]) || (m.runBuffApplied && m.runBuffApplied[a.key]))) continue;
        const r = this._useAbility(m, i, {});
        if (r && r.ok) castCount++;
      }
      this._note(`${ab.icon} ${m.nickname} STOPS TIME — and layers ${castCount} casting${castCount === 1 ? '' : 's'} into the frozen moment!`, ab.sound);
    } else {
      m._timeStopCasts = n; m._timeStopRound = this.round;   // v3.37.190: the window belongs to the turn it was cast in (one turn a round)
      this._note(`${ab.icon} ${m.nickname} STOPS TIME — the room hangs frozen! ${n} free castings: buffs, healing or summons cost no action this turn (each spends its slot). Striking at a foe restarts time.`, ab.sound);
    }
    this._broadcast();
  },
  // WISH / MIRACLE (v3.37.125, Toby: 'give wish those default choices. including
  // an option to kill a particular enemy unless they save vs it'). The magic
  // reads the party's need: fallen allies → full Resurrection for every one of
  // them; a battered party → a Mass-Heal-sized mending; otherwise the chosen foe
  // saves vs Will or is UNMADE (wish transcends death-effect immunity — undead
  // and constructs are NOT exempt; a boss or a made save takes heavy damage).
  _abWish(m, ab, payload) {
    const anyDead = this.party.some(a => a.dead && !a.left);
    if (anyDead) {
      this._note(`${ab.icon} ${m.nickname} speaks a ${ab.name.toUpperCase()} — reality bends: the fallen are CALLED BACK!`, ab.sound);
      let guard = 0;
      while (this.party.some(a => a.dead && !a.left) && guard++ < 12) { this._abRevive(m, { ...ab, effect: 'revive', raiseDead: true, full: true }, {}); if (ab.limited) break; }   // Limited Wish (v3.37.160): ONE ally
      this._broadcast(); return;
    }
    const battered = this.livingParty().filter(a => a.hp < a.maxHp * 0.6).length >= 2;
    if (battered) {
      this._note(`${ab.icon} ${m.nickname} speaks a ${ab.name.toUpperCase()} — the party is MADE WHOLE!`, ab.sound);
      this._abHeal(m, { ...ab, effect: 'heal', heal: 'party', massHeal: true, healDice: ab.limited ? 10 : 15, healCap: ab.limited ? 15 : 25 }, {});   // Limited Wish (v3.37.160): 10d8 + CL (max +15)
      return;
    }
    const e = this._oneEnemy(payload); if (!e) return;
    const dc = this._spellDC(m, ab);
    const sv = this._saveVs(this._enemySave(e, 'will'), dc);
    if (!sv.saved && !e.boss && !ab.limited) {   // Limited Wish (v3.37.160) cannot unmake anyone
      this._dmgE(e, e.hp + 20, 'force');
      this._note(`${ab.icon} ${m.nickname} speaks a ${ab.name.toUpperCase()} — reality forgets ${e.name} ever existed. [Will ${sv.total} vs ${dc}] ☠️`, ab.sound);
    } else {
      const dmg = this._dmgE(e, Math.max(6, Math.floor((e.maxHp || 20) * (!sv.saved ? 0.5 : 0.25))), 'force');
      this._note(`${ab.icon} ${m.nickname}'s ${ab.name} tears at ${e.name} — ${!sv.saved ? 'too mighty to unmake outright' : 'it clings to existence'}: ${dmg} damage. [Will ${sv.total} vs ${dc}]${e.hp <= 0 ? ' ☠️' : ''}`, ab.sound);
    }
    this._echoToTable(ab.sound);
  },
  // POWER WORDS (v3.37.124, CRB): no save, no roll — raw arcane authority, gated by
  // the target's remaining life. The over-cap refusal lives in _useAbility (slot
  // kept); by the time we're here, the word simply LANDS. PF1 caps: blind ≤200 HP,
  // stun ≤150, kill ≤100 — bosses under the cap die like anything else.
  _abPowerWord(m, ab, payload) {
    const e = this._oneEnemy(payload); if (!e) return;
    const sound = ab.sound || pick(SND.lightning);
    if (ab.pw === 'kill') {
      this._dmgE(e, e.hp + 20, 'negative');
      this._note(`${ab.icon} ${m.nickname} speaks the WORD OF DEATH — ${e.name} simply DIES. No save, no roll. ☠️`, sound);
    } else if (ab.pw === 'stun') {
      const r = dRoll(4);
      e.stunned = Math.max(e.stunned || 0, r);
      this._note(`${ab.icon} ${m.nickname} speaks the WORD OF STUNNING — ${e.name} reels, STUNNED for ${r} turn${r > 1 ? 's' : ''}. No save.`, sound);
    } else {
      e.blinded = Math.max(e.blinded || 0, Math.max(2, Math.min(12, m.level || 1)));
      this._note(`${ab.icon} ${m.nickname} speaks the WORD OF BLINDNESS — ${e.name}'s eyes go DARK (−4 to hit, denied its Dex). No save.`, sound);
    }
    this._echoToTable(sound);
  },
  // HD-LADDER spells (v3.37.162, CRB batch 12): the effect depends on the foe's HD (CR stands in).
  // Color Spray (Will negates), Scintillating Pattern (no save), Eyebite (Fort negates). `tiers` runs
  // weakest-first: the first tier whose hd bound the foe fits under applies. A boss is never put
  // out cold (it is stunned a round instead — the standing save-or-lose boss rule).
  _abHdLadder(m, ab, payload) {
    const lvl = m.level || 1, dc = ab.save ? this._spellDC(m, ab) : null, sound = ab.sound;
    const chosen = this._enemyTargets(payload, ab.maxTargets || 1).filter(e => e.hp > 0 && !(ab.mindAffect && mindImmune(e)));
    if (!chosen.length) { this._note(`${ab.icon} ${m.nickname} casts ${ab.name} — nothing here has a mind to reach.`, sound); this._echoToTable(sound); return; }
    const out = [];
    for (const e of chosen) {
      if (this._srBlocks(m, e, ab, true)) { out.push(`${e.name} spell-resists`); continue; }
      if (dc != null) { const sv = this._saveVs(this._enemySave(e, ab.save), dc); if (sv.saved) { out.push(`${e.name} resists [${sv.total}]`); continue; } }
      const hd = crToNum(e.cr) || 1, tier = ab.tiers.find(t => hd <= t.hd) || ab.tiers[ab.tiers.length - 1], fx = [];
      for (const f of tier.fx) {
        if (f === 'asleep') { if (!e.boss) { e.fascinated = true; e.asleep = true; e.flatFooted = true; fx.push('UNCONSCIOUS'); } else { e.stunned = Math.max(e.stunned || 0, 1); fx.push('stunned (a boss cannot be put out)'); } }
        else if (f === 'blinded') { e.blinded = Math.max(e.blinded || 0, dRoll(4)); fx.push('blinded'); }
        else if (f === 'stunned') { e.stunned = Math.max(e.stunned || 0, 1); fx.push('stunned'); }
        else if (f === 'stunned1d4') { e.stunned = Math.max(e.stunned || 0, dRoll(4)); fx.push('stunned'); }
        else if (f === 'confused') { e.confused = Math.max(e.confused || 0, dRoll(4)); fx.push('confused'); }
        else if (f === 'panicked') { const r = Math.min(10, lvl); e.frightened = Math.max(e.frightened || 0, r); e.sickened = Math.max(e.sickened || 0, r); fx.push('PANICKED'); }
        else if (f === 'sickened') { e.sickened = Math.max(e.sickened || 0, 99); fx.push('sickened'); }
      }
      out.push(`${e.name} (${hd} HD): ${fx.join(', ')}`);
    }
    this._note(`${ab.icon} ${m.nickname} casts ${ab.name}${dc != null ? ` — ${ab.save === 'fort' ? 'Fort' : 'Will'} DC ${dc}` : ' — no save'}: ${out.join('; ')}.`, sound);
    this._echoToTable(sound);
  },
  // CIRCLE OF DEATH (v3.37.162): 4d4 HD of living creatures, weakest first, none above 9 HD —
  // Fortitude negates or dies (a boss loses half its max HP). CR stands in for HD; SR applies.
  _abCircleOfDeath(m, ab, payload) {
    const dc = this._spellDC(m, ab), sound = ab.sound; let budget = dRollN(4, 4);
    const DEAD = /golem|skelet|zombie|wraith|ghost|lich|vampire|wight|ghoul|ghast|shadow|ooze|elemental|construct|undead/i;
    const pool = this._targetableEnemies().filter(e => e.hp > 0 && e.type !== 'undead' && e.type !== 'construct' && !DEAD.test(e.name || '') && (crToNum(e.cr) || 1) <= 9).sort((a, b) => (crToNum(a.cr) || 1) - (crToNum(b.cr) || 1));
    if (!pool.length) { this._note(`${ab.icon} ${m.nickname} casts ${ab.name} — nothing here lives small enough to die of it.`, sound); this._echoToTable(sound); return; }
    const slain = [], saved = [], skipped = []; let srN = 0;
    for (const e of pool) {
      const hd = crToNum(e.cr) || 1;
      if (hd > budget) { skipped.push(e.name); continue; }
      budget -= hd;
      if (this._srBlocks(m, e, ab, true)) { srN++; continue; }
      const sv = this._saveVs(this._enemySave(e, 'fort'), dc);
      if (sv.saved) { saved.push(`${e.name} [${sv.total}]`); continue; }
      if (e.boss) { this._dmgE(e, Math.max(6, Math.floor((e.maxHp || 20) / 2))); slain.push(`${e.name} (too mighty to slay — half its life torn away)`); }
      else { this._dmgE(e, e.hp + 20, 'negative'); slain.push(e.name); }
    }
    const parts = [];
    if (slain.length) parts.push(`DIES: ${slain.join(', ')} ☠️`);
    if (saved.length) parts.push(`endures: ${saved.join(', ')}`);
    if (srN) parts.push(`${srN} spell-resisted`);
    if (skipped.length) parts.push(`beyond the circle's reach: ${skipped.join(', ')}`);
    this._note(`${ab.icon} ${m.nickname} casts ${ab.name} — Fort DC ${dc}, ${budget + pool.filter(e => !skipped.includes(e.name)).reduce((a, e) => a + (crToNum(e.cr) || 1), 0)} HD of death: ${parts.join('; ')}.`, sound);
    this._echoToTable(sound);
  },
  // MAGE'S DISJUNCTION (v3.37.162): a Greater Dispel against every foe on the field.
  _abDisjunction(m, ab, payload) {
    const foes = this._targetableEnemies().filter(e => e.hp > 0);
    this._note(`${ab.icon} ${m.nickname} speaks ${ab.name} — every enchantment on the field strains and TEARS.`, ab.sound);
    for (const e of foes) this._abCleanse(m, { ...ab, effect: 'cleanse', greater: true, icon: '💥' }, { targetUid: e.uid });
    this._echoToTable(ab.sound);
  },
  // MASS INFLICT X WOUNDS (v3.37.160, CRB batch 10): Nd8 + CL (capped) negative energy to up to
  // 6 foes, Will half, SR applies; undead among them are HEALED (PF1). Counts-only report.
  _abInflictMass(m, ab, payload) {
    const lvl = Math.max(1, m.level || 1), dc = this._spellDC(m, ab), sound = ab.sound;
    const chosen = this._enemyTargets(payload, ab.maxTargets || 6);
    if (!chosen.length) { this._note(`${ab.icon} ${m.nickname} casts ${ab.name} — nothing there to wither.`, sound); this._echoToTable(sound); return; }
    let hurtN = 0, savedN = 0, mendN = 0, srN = 0, slainN = 0, total = 0;
    for (const e of chosen) {
      if (this._srBlocks(m, e, ab, true)) { srN++; continue; }
      const amt = dRollN(ab.healDice || 1, 8) + Math.min(ab.healCap || lvl, lvl);
      if (e.type === 'undead') { e.hp = Math.min(e.maxHp || e.hp, e.hp + amt); mendN++; continue; }
      const sv = this._saveVs(this._enemySave(e, 'will'), dc);
      total += this._dmgE(e, sv.saved ? Math.floor(amt / 2) : amt, 'negative');
      if (sv.saved) savedN++; else hurtN++;
      if (e.hp <= 0) slainN++;
    }
    this._note(`${ab.icon} ${m.nickname} casts ${ab.name} — Will DC ${dc}: ${hurtN} withered${savedN ? `, ${savedN} saved for half` : ''}${mendN ? `, ${mendN} undead MENDED by it` : ''}${srN ? `, ${srN} spell-resisted` : ''}${slainN ? `, ${slainN} slain ☠️` : ''} (${total} negative energy in all).`, sound);
    this._echoToTable(sound);
  },
  // FORCECAGE (v3.37.159, CRB batch 9): PF1's windowless cell — no save, no SR; the foe
  // is sealed for 1 round/level: untargetable (Dungeon._targetableEnemies) and its turns
  // are spent battering the walls (_enemyAct decrements e.caged and skips). Bosses too.
  _abForcecage(m, ab, payload) {
    const e = this._oneEnemy(payload); if (!e) return;
    if (e.caged > 0 || e.mazed > 0) { this._note(`${ab.icon} ${e.name} is already sealed away.`); this._echoToTable(); return; }
    if (ab.save) { const dc = this._spellDC(m, ab), sv = this._saveVs(this._enemySave(e, ab.save), dc); if (sv.saved) { this._note(`${ab.icon} ${m.nickname} casts ${ab.name} — ${e.name} leaps clear before it closes. [Reflex ${sv.total} vs DC ${dc}]`, ab.sound); this._echoToTable(ab.sound); return; } }   // Resilient Sphere (v3.37.162): Reflex negates
    e.caged = Math.max(2, Math.min(12, m.level || 1)); e.cagedBy = ab.name.toUpperCase();
    this._note(`${ab.icon} ${m.nickname} casts ${ab.name} — walls of force slam shut around ${e.name}: sealed from the fight, untouchable and unable to act, for ${e.caged} rounds. No save, no spell resistance.`, ab.sound);
    this._broadcast();
  },
  // HOLY WORD / BLASPHEMY / DICTUM / WORD OF CHAOS (v3.37.159, CRB batch 9): every foe NOT of
  // the word's alignment reels — no save (PF1), SR applies. The PF1 ladder by HD vs caster
  // level: above CL untouched; equal → deafened; ≤ CL−1 → blinded 2d4; ≤ CL−5 → paralyzed
  // (1d10 min → 10 rounds here); ≤ CL−10 → slain. Adaptations: CR stands in for HD; deafness
  // has no surface, so the deafened tier RATTLES (sickened 1d4); a boss is never slain
  // outright (half its max HP — the standing save-or-lose boss rule).
  _alignIs(e, a) { const al = (e && e.align) || ''; return a === 'good' ? !!(e.good || /G$/.test(al)) : a === 'evil' ? !!(e.evil || /E$/.test(al)) : a === 'lawful' ? /^L/.test(al) : a === 'chaotic' ? /^C/.test(al) : false; },   // v3.37.160: one alignment reader for the words and the aligned blasts
  _abHolyWord(m, ab, payload) {
    const cl = m.level || 1, sound = ab.sound;
    const isA = (e, a) => this._alignIs(e, a);
    const non = { good: 'nongood', evil: 'nonevil', lawful: 'nonlawful', chaotic: 'nonchaotic' }[ab.wordVs] || 'opposed';
    const hit = this._targetableEnemies().filter(e => e.hp > 0 && !isA(e, ab.wordVs));
    if (!hit.length) { this._note(`${ab.icon} ${m.nickname} speaks ${ab.name} — but no ${non} foe stands here; the word finds no one to judge.`, sound); this._echoToTable(sound); return; }
    const slain = [], held = [], blind = [], rattled = [], spared = []; let srN = 0;
    for (const e of hit) {
      if (this._srBlocks(m, e, ab, true)) { srN++; continue; }
      const hd = crToNum(e.cr) || 1;
      if (hd > cl) { spared.push(e.name); continue; }
      e.sickened = Math.max(e.sickened || 0, dRoll(4));
      if (hd <= cl - 1) e.blinded = Math.max(e.blinded || 0, dRollN(2, 4));
      if (hd <= cl - 5) e.paralyzed = Math.max(e.paralyzed || 0, 10);
      if (hd <= cl - 10) {
        if (e.boss) { this._dmgE(e, Math.max(6, Math.floor((e.maxHp || 20) / 2))); held.push(`${e.name} (too mighty to slay — half its life torn away)`); }
        else { this._dmgE(e, e.hp + 20); slain.push(e.name); }
      }
      else if (hd <= cl - 5) held.push(e.name);
      else if (hd <= cl - 1) blind.push(e.name);
      else rattled.push(e.name);
    }
    const parts = [];
    if (slain.length) parts.push(`SLAIN: ${slain.join(', ')} ☠️`);
    if (held.length) parts.push(`PARALYZED, blinded and rattled: ${held.join(', ')}`);
    if (blind.length) parts.push(`BLINDED and rattled: ${blind.join(', ')}`);
    if (rattled.length) parts.push(`rattled (sickened): ${rattled.join(', ')}`);
    if (spared.length) parts.push(`above your level, untouched: ${spared.join(', ')}`);
    if (srN) parts.push(`${srN} spell-resisted`);
    this._note(`${ab.icon} ${m.nickname} speaks ${ab.name} — the ${non} reel (no save; CL ${cl} vs their HD): ${parts.join('; ')}.`, sound);
    this._echoToTable(sound);
  },
  // MAZE (v3.37.124, CRB): no save — the foe is banished into an extradimensional
  // labyrinth for 1d4+1 rounds: untargetable (Dungeon._targetableEnemies) and its
  // turns are spent wandering (_enemyAct decrements e.mazed and skips).
  _abMaze(m, ab, payload) {
    const e = this._oneEnemy(payload); if (!e) return;
    if (e.mazed > 0) { this._note(`${ab.icon} ${e.name} is already lost in a maze.`); this._echoToTable(); return; }
    e.mazed = dRoll(4) + 1;
    this._note(`${ab.icon} ${m.nickname} casts ${ab.name} — ${e.name} vanishes into an extradimensional LABYRINTH! Gone from the fight while it hunts the exit (~${e.mazed} rounds). No save.`, ab.sound);
    this._broadcast();
  },
  // Judgement (inquisitor): set the one active judgement. Switching is a FREE
  // action (see _useAbility returning freeAction). destruction=+dmg, protection=
  // +AC, healing=regen each of your turns. Applied in combat math + _advanceToActor.
  _abJudgment(m, ab) {
    m.judgment = ab.judgmentType;
    const what = { destruction: '⚔️ Destruction (+damage)', protection: '🛡️ Protection (+AC)', healing: '💗 Healing (regen)' }[ab.judgmentType] || ab.judgmentType;
    this._note(`${ab.icon} ${m.nickname} pronounces Judgement — ${what}.`, ab.sound);
    this._echoToTable(ab.sound);
  },
  // Bane (inquisitor): declare a creature TYPE (a FREE action — see _useAbility
  // returning freeAction; 1 use per 5 levels per room). The bane bonus (+2 to hit,
  // +2d6+2 damage) then applies ONLY to foes of that type, until you re-declare.
  // The bonus math lives in _playerAttack (baneOn). A human picks by selecting a
  // foe (the client sends its type as payload.baneType); bots auto-pick.
  _abBane(m, ab, payload) {
    const type = (payload && payload.baneType) || this._autoBaneType();
    if (!type) { this._note(`🗡️ ${m.nickname} finds no foe worth naming for Bane.`); return; }
    m.bane = { type };
    this._note(`${ab.icon} ${m.nickname} pronounces BANE against ${titleCase(type)} — +2 to hit and +2d6+2 damage vs ${titleCase(type)} this room.`, ab.sound);
    this._echoToTable(ab.sound);
  },
  // Auto-pick a Bane type from the foes on the field: the most COMMON type present,
  // breaking ties toward the TOUGHEST foe's type.
  _autoBaneType() {
    const foes = this.livingEnemies();
    if (!foes.length) return null;
    const counts = new Map();
    for (const e of foes) if (e.type) counts.set(e.type, (counts.get(e.type) || 0) + 1);
    if (!counts.size) return null;
    let best = null, bestN = -1;
    for (const [t, n] of counts) if (n > bestN) { best = t; bestN = n; }
    const toughest = foes.slice().sort((a, b) => b.maxHp - a.maxHp)[0];   // tie-break → toughest foe's type
    if (toughest && toughest.type && counts.get(toughest.type) === bestN) best = toughest.type;
    return best;
  },
  // If `m` is hasted, spend it on one bonus attack against a living foe. Called
  // right after the member's normal action resolves (human + bot paths).
  _hasteBonus(m) {
    if (!m) return;
    // This runs at the very end of the member's turn, so it's also where the
    // taunt compulsion is spent — but the free Haste swing still honors it.
    const forced = this._forcedFoe(m);
    m.tauntedBy = null;
    if (!(m.hasted > 0) || m.hp <= 0 || m.left || m.dead) return;
    // v3.37.120 (Josh, unerring-walnut: 'casting Fly on an ally broke my invis' -
    // the log shows the AUTOMATIC Haste bonus strike fired after his cast, and
    // attacking breaks Invisibility, correctly): a hero hidden under normal
    // Invisibility now HOLDS the hasted blow rather than burning the spell
    // without consent. Greater Invisibility swings freely (it survives attacks),
    // and the held turn does NOT spend a hasted round.
    if (m.invisible && !m.greaterInvis) return;
    if (m._justHasted) { m._justHasted = false; return; }   // cast Haste this turn → bonus starts next turn
    m.hasted -= 1;   // spend one of the hasted turns
    const foes = this._targetableEnemies();   // the bonus swing hits a REAL foe, never a summoned ally
    if (!foes.length) return;
    const tgt = (forced && foes.includes(forced)) ? forced : (this._preferredFoe(m, foes) || foes[0]);
    this._note(`💨 ${m.nickname} blurs with ${m.hasteFull ? 'Haste' : 'Blessing of Fervor'} — an extra strike!`);   // v3.37.166 (Josh: 'did Celeb cast haste multiple times?' — no: ONE Fervor, and this line fired every strike as 'Haste')
    this._playerAttack(m, tgt.uid, true);   // quiet: don't clobber the turn's main-action sound
  },
  // Breath of Life (revive a DYING ally + big heal) / Raise Dead + Resurrection
  // (bring a SLAIN ally back into the run). High-level cleric prayers.
  _abRevive(m, ab, payload) {
    const lvl = m.level || 1;
    const sound = ab.sound;
    const healBig = () => Math.max(1, dRollN(ab.reviveDice || 5, 8) + Math.min(ab.reviveCap || lvl, lvl));
    if (ab.raiseDead) {
      // Raise Dead / Resurrection — cast OUT of combat (end of room). Bring a SLAIN ally
      // back: Raise Dead at 1 HP (the lost level STAYS lost); Resurrection at FULL HP
      // (the lost level is RESTORED — we simply clear the still-pending penalty).
      const dead = this.party.find(a => a.dead && !a.left);
      // Reincarnate (druid) — the soul comes back in a NEW body: the fallen hero
      // is replaced by a random hero from the BENCH (not at the poker table, not
      // in the dungeon), arriving at full health as themselves. Only BOT heroes
      // swap identities (a human's run stays theirs — for them it falls through
      // to a plain raise). No bench available → plain raise too.
      if (ab.reincarnate && dead && dead.isBot) {
        const pool = (typeof this._recruitableFn === 'function' && this._recruitableFn()) || [];
        if (pool.length) {
          const choice = pool[Math.floor(Math.random() * pool.length)];
          const rec = db.getPlayer(choice.playerId)
                   || { player_id: choice.playerId, nickname: choice.nickname, class: choice.cls, avatar_id: choice.avatarId };
          dead.left = true;   // the old body is gone for good — the soul moved house
          this._note(`${ab.icon} ${m.nickname} casts ${ab.name} — ${dead.nickname}'s soul takes root in a new body…`, sound);
          const nm = this.addMember(rec, true);
          this._note(`🌱 …and rises as ${nm.nickname} the ${nm.cls} (Lv ${nm.level}), whole and hale!`);
          this._echoToTable(sound); this._broadcast(); return;
        }
      }
      if (dead) {
        dead.dead = false; dead.downed = false; dead.left = false;
        dead.flatFooted = true; dead.paralyzed = 0; dead.stunned = 0;
        if (ab.full) {
          dead.hp = dead.maxHp;
          dead._deathPending = false;   // Resurrection restores the lost level
          this._note(`${ab.icon} ${m.nickname} casts ${ab.name} — ${dead.nickname} is RESURRECTED at full health, whole again (level restored)!`, sound);
        } else {
          dead.hp = 1;
          this._applyDeathPenalty(dead);   // Raise Dead does NOT restore the lost level
          this._note(`${ab.icon} ${m.nickname} casts ${ab.name} — ${dead.nickname} is dragged back into the run at 1 HP.`, sound);
        }
        if (this.status === 'combat' && !this.turnOrder.some(t => t.kind === 'party' && t.id === dead.playerId)) {
          this.turnOrder.push({ kind: 'party', id: dead.playerId, init: dRoll(20) });
        }
        this._echoToTable(sound); this._broadcast(); return;
      }
      // No corpse to raise → fall through to a big heal.
    } else {
      // Breath of Life — snatch a DYING (downed) OR freshly-SLAIN ally back (castable IN
      // combat). Catching them in time PREVENTS the lost level. The caster's CHOSEN
      // ally (if they picked a downed/slain one) wins; else prefer the dying (cheaper
      // to save) before the dead.
      const picked = this._pickedAlly(payload);
      const target = (picked && (picked.downed || picked.dead) ? picked : null)
                  || this.party.find(a => !a.left && !a.dead && a.downed)
                  || this.party.find(a => !a.left && a.dead);
      if (target) {
        const wasDead = target.dead;
        target.dead = false; target.downed = false;
        target.hp = Math.min(target.maxHp, Math.max(1, healBig()));
        target._deathPending = false;   // revived in time → no level lost
        if (wasDead) {
          target.flatFooted = true; target.paralyzed = 0; target.stunned = 0;
          if (this.status === 'combat' && !this.turnOrder.some(t => t.kind === 'party' && t.id === target.playerId)) {
            this.turnOrder.push({ kind: 'party', id: target.playerId, init: dRoll(20) });
          }
        }
        this._note(`${ab.icon} ${m.nickname} breathes life into ${target.nickname} — back ${wasDead ? 'from the brink of death ' : ''}up at ${target.hp}/${target.maxHp} HP!`, sound);
        this._echoToTable(sound); this._broadcast(); return;
      }
    }
    // Nobody to revive → a big heal on the most-hurt living ally.
    const allies = this.livingParty();
    const target = allies.slice().sort((a, b) => (a.hp / a.maxHp) - (b.hp / b.maxHp))[0] || m;
    const h = healBig(); target.hp = Math.min(target.maxHp, target.hp + h);
    this._note(`${ab.icon} ${m.nickname} casts ${ab.name} — ${target.nickname} heals ${h} (${target.hp}/${target.maxHp}).`, sound);
    this._echoToTable(sound);
  },
  // Mass Suggestion (bard 6th) — up to 3 foes, Will save or CHARMED (the existing
  // charm state: they stop attacking the party; a hit snaps each out).
  _abMassCharm(m, ab, payload) {
    const chosen = this._enemyTargets(payload, ab.maxTargets || 3).filter(e => e.hp > 0 && !mindImmune(e) && !e.charmed && !(e.dominated > 0));
    if (!chosen.length) { this._note(`${ab.icon} ${m.nickname} casts ${ab.name} — but there are no minds there to sway.`); this._echoToTable(); return; }
    const dc = this._spellDC(m, ab);
    let got = 0, held = 0;
    for (const e of chosen) {
      const sv = this._saveVs(this._enemySave(e, 'will'), dc);
      if (!sv.saved) { e.charmed = true; e.taunted = null; got++; } else held++;
    }
    this._note(`${ab.icon} ${m.nickname} casts ${ab.name} (Will DC ${dc}) — ${got} charmed${held ? `, ${held} resisted` : ''}.`, ab.sound);
    this._echoToTable(ab.sound);
  },
  // ── CRB BATCH 2: WALLS & ZONES (v3.37.146 — Toby, 2026-08-31: 'i attack you with 6
  // goblin rogues, you put up a wall so only 2 goblins may attack the same target per
  // turn'; a standing wall also keeps the party from being flanked or sneak-attacked).
  // ONE wall stands per room (a new cast replaces it); it lasts level rounds (max 10)
  // and never carries between rooms (fresh geometry). Flyers cross over it, archers
  // shoot over it, ghosts drift through it; every other melee foe is counted against
  // the per-target cap in _enemyAct and pays the wall's rider in _wallRider.
  _abWall(m, ab, payload) {
    const rounds = Math.max(3, Math.min(10, m.level || 1)), old = this.wall, lvl = m.level || 1;
    this.wall = { key: ab.key, name: ab.name, icon: ab.icon, rounds, caster: m.playerId, cap: ab.wallCap || 2, rider: ab.wallRider || 'none', dc: this._spellDC(m, ab), level: lvl };
    const w = this.wall;
    const riderText = { fire: `any melee foe pressing through burns for 2d6+${lvl} fire`, cold: `breaking through costs 1d6+${lvl} cold`, web: `a foe pressing through must save (Reflex DC ${w.dc}) or stick fast and lose its turn`, fog: 'foes wading through swing at −2 to hit and damage', acidfog: 'foes wading through swing at −2 to hit and damage while the vapor eats 2d6 acid into every foe in it each round', firecloud: `foes wading through swing at −2 to hit and damage while the embers burn every foe in it for 4d6 fire each round (Reflex DC ${w.dc} half)`, thorns: `any foe pressing through is torn for 2d6+${lvl}`, spikes: `a foe pressing through takes 1d8 and must save (Reflex DC ${w.dc}) or be slowed`, prismatic: `a foe pressing through eats a ray — 4d6 of a random energy (Reflex DC ${w.dc} half), or the violet ray (Fort DC ${w.dc} or unmade)`, none: 'nothing burns or breaks it' }[w.rider];
    this._note(`${ab.icon} ${m.nickname} raises a ${ab.name}${old ? ` — it replaces the ${old.name}` : ''}: melee foes can reach at most ${w.cap} of them per target each round, no one can be flanked or sneak-attacked, and ${riderText}. Flyers cross it; archers shoot over it. (${rounds} rounds)`, ab.sound);
    this._echoToTable(ab.sound);
  },
  // One melee foe pressing through the wall this round (once per foe per round).
  // Returns true when the crossing ENDS the foe's turn (webbed, or burned to death).
  _wallRider(e, target) {
    const w = this.wall; if (!w || e._wallRound === this.round) return false;
    e._wallRound = this.round;
    if (w.rider === 'fire' || w.rider === 'cold') {
      const dmg = (w.rider === 'fire' ? dRollN(2, 6) : dRoll(6)) + w.level;
      this._dmgE(e, dmg, w.rider);
      this._note(`${w.icon} ${e.name} presses through the ${w.name} — ${dmg} ${w.rider}.${this._afterEnemyHit(e)}`, null, { side: 'enemy' });
      return e.hp <= 0;
    }
    if (w.rider === 'web') {
      const sv = this._saveVs(this._enemySave(e, 'reflex'), w.dc);
      if (!sv.saved) { this._note(`${w.icon} ${e.name} blunders into the ${w.name} and sticks fast — its turn is lost tearing free. [Reflex ${sv.total} vs DC ${w.dc}]`, null, { side: 'enemy' }); return true; }
      this._note(`${w.icon} ${e.name} picks its way through the ${w.name}. [Reflex ${sv.total} vs DC ${w.dc}]`, null, { side: 'enemy' });
      return false;
    }
    if (w.rider === 'thorns') { const dmg = dRollN(2, 6) + w.level; this._dmgE(e, dmg, 'piercing'); this._note(`${w.icon} ${e.name} tears through the ${w.name} — ${dmg} from the thorns.${this._afterEnemyHit(e)}`, null, { side: 'enemy' }); return e.hp <= 0; }   // v3.37.162
    if (w.rider === 'spikes') { const dmg = this._dmgE(e, dRoll(8)); const sv = this._saveVs(this._enemySave(e, 'reflex'), w.dc); if (!sv.saved) e.slowed = Math.max(e.slowed || 0, dRoll(4)); this._note(`${w.icon} ${e.name} picks across the ${w.name} — ${dmg}${sv.saved ? '' : ' and its feet are torn: SLOWED'}. [Reflex ${sv.total} vs DC ${w.dc}]${this._afterEnemyHit(e)}`, null, { side: 'enemy' }); return false; }   // v3.37.162
    if (w.rider === 'prismatic') {   // v3.37.162: one crossing eats one ray
      if (dRoll(8) === 8 && !(e.type === 'undead' || e.type === 'construct') && !e.boss) { const sv = this._saveVs(this._enemySave(e, 'fort'), w.dc); if (!sv.saved) { this._dmgE(e, e.hp + 10, 'force'); this._note(`${w.icon} ${e.name} steps into the VIOLET band of the ${w.name} — and is UNMADE. [Fort ${sv.total} vs DC ${w.dc}] ☠️`, null, { side: 'enemy' }); return true; } }
      const dt = pick(['fire', 'cold', 'electricity', 'acid']), sv = this._saveVs(this._enemySave(e, 'reflex'), w.dc), full = dRollN(4, 6), dmg = this._dmgE(e, sv.saved ? Math.floor(full / 2) : full, dt);
      this._note(`${w.icon} ${e.name} pushes through the ${w.name} — a ${dt} ray for ${dmg}${sv.saved ? ' (saved for half)' : ''}.${this._afterEnemyHit(e)}`, null, { side: 'enemy' }); return e.hp <= 0;
    }
    if (w.rider === 'fog' || w.rider === 'acidfog' || w.rider === 'firecloud') e._fogRound = this.round;   // −2 to hit and damage this round (_monsterSwing); the clouds obscure like a fog (v3.37.156)
    return false;
  },
  // End of round: the wall burns down a round and the per-target press count resets.
  // WIND WALL (v3.37.161): a field effect of its own — enemy ranged attacks are flung aside
  // while it stands (enemyAI _enemyMelee); it gusts down one round per round-top.
  _abWindWall(m, ab) {
    const rounds = Math.max(3, Math.min(10, m.level || 1));
    this._windWall = Math.max(this._windWall || 0, rounds);
    this._note(`${ab.icon} ${m.nickname} raises a ${ab.name} — every enemy arrow, bolt and thrown weapon is flung aside for ${rounds} rounds; spells and melee pass.`, ab.sound);
    this._echoToTable(ab.sound);
  },
  _wallTick() {
    this._wallPress = {};
    if (this._windWall > 0 && --this._windWall === 0) this._note('🌬️ The Wind Wall gusts itself out — arrows fly true again.');   // v3.37.161
    const w = this.wall; if (!w) return;
    if (w.rider === 'acidfog' || w.rider === 'firecloud') {   // Acid Fog / Incendiary Cloud (v3.37.156): the cloud bites every round it stands
      const hurt = [];
      for (const e of this.livingEnemies()) {
        let dmg = w.rider === 'acidfog' ? dRollN(2, 6) : dRollN(4, 6), tag = '';
        if (w.rider === 'firecloud') { const sv = this._saveVs(this._enemySave(e, 'reflex'), w.dc); if (sv.saved) { dmg = Math.floor(dmg / 2); tag = ' (saved)'; } }
        dmg = this._dmgE(e, dmg, w.rider === 'acidfog' ? 'acid' : 'fire');
        hurt.push(`${e.name} ${dmg}${tag}${e.hp <= 0 ? ' ☠️' : ''}`);
      }
      if (hurt.length) this._note(`${w.icon} The ${w.name} ${w.rider === 'acidfog' ? 'eats at' : 'sears'} everything in it — ${hurt.join(', ')}.`);
    }
    if (--w.rounds <= 0) { this.wall = null; this._note(`${w.icon} The ${w.name} ${({ fire: 'gutters out', cold: 'melts away', web: 'frays to nothing', fog: 'thins and lifts', acidfog: 'thins and lifts', firecloud: 'burns itself out', thorns: 'withers to dust', spikes: 'sink back into the floor', prismatic: 'fades color by color' })[w.rider] || 'winks out'} — the field is open again.`); }
  },
  // Waves of Exhaustion (7th) / Ray of Exhaustion (3rd) / Waves of Fatigue (5th) —
  // the PF1 tiers (v3.37.145, Josh: 'there is a spell waves of exhaustion so what
  // condition does that put on the foe?'): EXHAUSTED = Str/Dex −6 → −3 to hit, damage,
  // AC and Reflex; FATIGUED = Str/Dex −2 → −1 each. PF1's other exhausted rider is
  // HALF SPEED, which our format has no dimension for — it is stood in for by the
  // staggered condition (one action a turn) on the exhausted tier only (documented
  // adaptation). Waves: NO save. Ray: Fortitude partial — fatigued instead.
  // Undead and constructs (no living body) are untouched.
  _abExhaust(m, ab, payload) {
    const chosen = this._enemyTargets(payload, ab.maxTargets || 6).filter(e => e.hp > 0);
    const living = chosen.filter(e => !(e.type === 'undead' || e.type === 'construct'));
    if (!living.length) { this._note(`${ab.icon} ${m.nickname} casts ${ab.name} — nothing there lives to tire.`); this._echoToTable(); return; }
    const dur = Math.max(3, Math.min(8, Math.floor((m.level || 1) / 2)));
    const dc = ab.fortPartial ? this._spellDC(m, ab) : null;
    let exN = 0, fatN = 0;
    for (const e of living) {
      let tier = ab.fatigue ? 'fatigued' : 'exhausted';
      if (dc != null && tier === 'exhausted' && this._saveVs(this._enemySave(e, 'fort'), dc).saved) tier = 'fatigued';
      if (tier === 'exhausted') { e.exhausted = Math.max(e.exhausted || 0, dur); e.slowed = Math.max(e.slowed || 0, dur); exN++; }
      else { e.fatigued = Math.max(e.fatigued || 0, dur); fatN++; }
    }
    const parts = [];
    if (exN) parts.push(`${exN} EXHAUSTED (−3 to hit, damage, AC and Reflex; one action a turn)`);
    if (fatN) parts.push(`${fatN} FATIGUED (−1 to hit, damage, AC and Reflex)`);
    this._note(`${ab.icon} ${m.nickname} casts ${ab.name}${dc != null ? ` (Fort DC ${dc}, partial)` : ' — NO save'}: ${parts.join(', ')} — ${dur} rounds.`, ab.sound);
    this._echoToTable(ab.sound);
  },
  // Prismatic Spray (7th) — every foe in the fan takes a RANDOM ray: one of the
  // four elements for level d6 (Reflex half), or on a violet ray (1-in-8) a
  // Fortitude save or be UNMADE outright (no effect on the unliving).
  _abPrismatic(m, ab, payload) {
    const chosen = this._enemyTargets(payload, ab.maxTargets || 6).filter(e => e.hp > 0);
    if (!chosen.length) return;
    const dc = this._spellDC(m, ab), dice = this._spellDice(ab, m);
    let failN = 0, savedN = 0, slainN = 0;
    const violets = [];
    for (const e of chosen) {
      if (dRoll(8) === 8 && !(e.type === 'undead' || e.type === 'construct')) {
        const sv = this._saveVs(this._enemySave(e, 'fort'), dc);
        if (!sv.saved) { this._dmgE(e, e.hp + 10, 'force'); violets.push(e.name); slainN++; }
        else savedN++;
        continue;
      }
      const dtype = pick(['fire', 'cold', 'electricity', 'acid']);
      const sv = this._saveVs(this._enemySave(e, 'reflex'), dc);
      const full = this._rollSpell(m, dice, ab.die || 6, ab);
      this._dmgE(e, sv.saved ? Math.floor(full / 2) : full, dtype);
      if (sv.saved) savedN++; else failN++;
      if (e.hp <= 0) slainN++;
    }
    const violetNote = violets.length ? ` — the VIOLET RAY unmakes ${violets.join(' & ')}!` : '';
    this._note(`${ab.icon} ${m.nickname} fans a PRISMATIC SPRAY (DC ${dc}) — ${failN} blasted${savedN ? `, ${savedN} saved` : ''}${slainN ? `, ${slainN} slain` : ''}.${violetNote}`, ab.sound);
    this._echoToTable(ab.sound);
  },
  // Dominate Person / Monster — a Will save or the foe FIGHTS FOR THE PARTY:
  // each of its turns it attacks its own allies; a fresh Will save each turn can
  // shake the hold, and it breaks if the caster drops. (Dominate Phase B slides
  // the victim's card across the battlefield; for now the 💫 narration carries it.)
  _abDominate(m, ab, payload) {
    const e = this._oneEnemy(payload); if (!e) return;
    if (ab.onlyType && e.type !== ab.onlyType) { this._note(`${ab.icon} ${ab.name} commands only the ${ab.onlyType} — ${e.name} is untouched.`); this._echoToTable(); return; }   // Control Undead (v3.37.162)
    if (mindImmune(e) && !(ab.onlyType === 'undead' && e.type === 'undead')) { this._note(`${ab.icon} ${e.name} is immune to ${ab.name} — ${this._mindImmuneWhy(e)}.`); this._echoToTable(); return; }
    if (e.dominated > 0) { this._note(`${ab.icon} ${e.name} is already dominated.`); return; }
    const dc = this._spellDC(m, ab);
    const sv = this._saveVs(this._enemySave(e, 'will'), dc);
    if (sv.saved) {
      this._note(`${ab.icon} ${m.nickname} casts ${ab.name} on ${e.name} — its will holds. [Will ${sv.total} vs DC ${dc}]`, ab.sound);
    } else {
      e.dominated = Math.max(2, Math.floor((m.level || 1) / 2));
      e.dominatedBy = m.playerId; e.dominateDC = dc;
      e.charmed = false; e.taunted = null;   // domination supersedes lesser sway
      this._note(`${ab.icon} 💫 ${m.nickname} casts ${ab.name} — ${e.name}'s eyes glaze; it is DOMINATED and turns on its own! [Will ${sv.total} vs DC ${dc}]`, ab.sound);
    }
    this._echoToTable(ab.sound);
  },
  // FORCE PUSH (Jason's Force Pike, à la Dota's Force Staff): Jason forgoes his own
  // strike to SHOVE a foe — every melee ally whose weapon is OUT (they melee'd within
  // the last round) seizes the opening for ONE free attack against it. Reuses the
  // magus Bull-Rush allyAOO pattern, but for ALL qualifying melee allies at once.
  _abForcePush(m, ab, payload) {
    const e = this._oneEnemy(payload); if (!e) return;
    this._note(`${ab.icon} 🌬️ ${m.nickname} FORCE-PUSHES ${e.name} with the Force Pike — into the party's reach!`, ab.sound);
    // EVERY melee ally who can act seizes the opening — that's the whole point of the shove
    // (Jason is a TEAM enabler). The old gate required the ally to have swung within the last
    // round (a "weapon out" proxy via _lastMeleeRound), which whiffed constantly — Freya with a
    // greatsword and J'Mal dual-wielding daggers were told they "had no weapon out" (Josh
    // 2026-07-15). A melee fighter never sheathes mid-fight; only being truly incapacitated
    // (held/stunned/asleep) stops them. Ranged allies get no MELEE attack of opportunity.
    const allies = this.livingParty().filter(a => a.playerId !== m.playerId && a.hp > 0 && !a.left
      && !this._isRanged(a) && !(a.paralyzed > 0) && !(a.stunned > 0) && !a.asleep);
    if (!allies.length) { this._note(`…but no melee ally is in a state to capitalize.`); this._echoToTable(ab.sound); return; }
    for (const ally of allies) {
      if (e.hp <= 0) break;
      ally.weapon = weaponOf(ally.gear, ally.weaponKey);
      const r = this._swingVsAC(ally, this._enemyAC(e), e);
      if (r.hit) { this._dmgE(e, r.damage); this._note(`⚔️ ${ally.nickname} seizes the opening on ${e.name} — ${r.damage}${r.drTag || ''}!${e.hp <= 0 ? ' ☠️ Slain!' : ''}`, r.sound); if (e.hp <= 0) this._tryBanter(ally, 'down', { enemy: e.name }); }
      else this._note(`⚔️ ${ally.nickname}'s free swing at ${e.name} misses. ${this._atkStr(r)}`, r.sound);
    }
    this._echoToTable(ab.sound);
  },
  // SLAYER — Studied Target: mark ONE foe. A swift action (no save, no SR — it's an
  // Ex study of their guard), so the slayer still attacks this turn. Every attack
  // against the marked foe gains +N to hit & damage (applied in _swingVsAC). Any
  // foe, mindless or not — you're reading how it fights, not its thoughts.
  _abStudyTarget(m, ab, payload) {
    const e = this._oneEnemy(payload); if (!e) return;
    m.studiedId = e.uid;
    // v3.37.128 (Toby: 'follow pf1'): the INVESTIGATOR's Studied Combat is +½ level
    // (ACG) — much sharper than the slayer's +1-per-5 track. From L4 their strikes
    // vs the studied foe also carry STUDIED STRIKE dice (see _swingVsAC).
    m.studiedN = m.cls === 'investigator' ? Math.max(1, Math.floor((m.level || 1) / 2)) : 1 + Math.floor((m.level || 1) / 5);
    this._note(`${ab.icon} ${m.nickname} STUDIES ${e.name} — reading its guard for the kill: +${m.studiedN} to hit and damage${m.cls === 'investigator' && (m.level || 1) >= 4 ? ', and STUDIED STRIKE dice on every hit,' : ''} against it. The mark holds until you study another or the room ends.`, ab.sound);
    this._echoToTable(ab.sound);
  },
  // CAVALIER — Challenge: swear an oath against ONE foe. Every strike the cavalier
  // lands on it this room deals +cavalier level in bonus DAMAGE (applied in
  // _swingVsAC via challengedId/challengeN). No save, no SR — it's a martial vow.
  // The room-use is spent by the framework (_useAbility line ~354).
  _abChallenge(m, ab, payload) {
    const e = this._oneEnemy(payload); if (!e) return;
    m.challengedId = e.uid;
    m.challengeN = m.level || 1;
    this._note(`${ab.icon} ${m.nickname} issues a CAVALIER'S CHALLENGE against ${e.name} — sworn to cut it down: +${m.challengeN} damage on every blow against it this room.`, ab.sound);
    this._echoToTable(ab.sound);
  },
  // GLORIOUS CHALLENGE (Order of the Flame — Lord Gweyir): ONE action that challenges a foe AND
  // strikes it at once. Applies his CURRENT glory stack (+2×N damage via challengeN, −2×N AC via
  // gloriousAC), roars the burning shout, then attacks; if the blow FELLS the quarry, the stack
  // grows by one for next turn. FREE and unlimited — chain kills (fodder counts!) to pump it, then
  // loose the accumulated bonus on a real threat. Works identically for a human (the button) and
  // the bot (which targets the weakest foe to keep the streak rolling — see _allyAct).
  // TOBIAS'S LAW (v3.37.105): "he GC a target, he downs that target, he gains a
  // charge and can GC someone else. Repeat." The bellow is now a SWIFT MARK —
  // no built-in strike; the cavalier then attacks or Cleaves freely and every
  // blow on the quarry carries the bonus (tagged "(+N challenge)"). While the
  // marked foe STANDS, no new glorious challenge may be issued. Downing it
  // WITH YOUR OWN BLOW banks the charge (_gcBank, wired into the weapon-kill
  // and cleave-kill sites). An ally stealing the kill frees the mark but banks
  // NOTHING — glory unclaimed (sorry, Kai).
  _abGloriousChallenge(m, ab, payload) {
    const e = this._oneEnemy(payload); if (!e) return;
    if (m._gcTargetUid) {
      const cur = this.enemies.find(x => x.uid === m._gcTargetUid && x.hp > 0);
      if (cur) return { ok: false, error: `Your glorious challenge stands — down ${cur.name} yourself first, then bellow anew.` };
    }
    m.challengedId = e.uid;
    m.challengeN = (m.level || 1) + 2 * ((m.gloriousN || 0) + 1);   // RAW: base challenge + 2 × glorious challenges ISSUED (this one included)
    m.gloriousAC = 2 * ((m.gloriousN || 0) + 1);              // RAW: −2 AC per glorious ISSUED, this one included
    m._gcTargetUid = e.uid;
    const stacked = (m.gloriousN || 0) > 0;
    const gBonus = 2 * ((m.gloriousN || 0) + 1);
    this._note(`🔥 ${m.nickname} bellows a GLORIOUS CHALLENGE at ${e.name}${stacked ? ` — the Flame ROARS (+${gBonus} damage, −${gBonus} AC)!` : ` — the Order of the Flame awakens (+${gBonus} damage, −${gBonus} AC)!`} Down them yourself to bank the charge.`, ab.sound);
    this._echoToTable(ab.sound);
  },
  /** Bank a glorious charge — the cavalier PERSONALLY downed their marked foe. */
  _gcBank(m, tgt) {
    if (!m || !tgt || m._gcTargetUid !== tgt.uid || tgt.hp > 0) return;
    m._gcTargetUid = null;
    m.gloriousN = (m.gloriousN || 0) + 1;
    this._note(`🔥 ${m.nickname} stands triumphant over ${tgt.name} — GLORIOUS! Charge banked (streak ${m.gloriousN}). Your next glorious challenge: +${2 * (m.gloriousN + 1)} morale damage, −${2 * (m.gloriousN + 1)} AC.`);
  },
  // TACTICIAN (v3.37.92, PF1 RAW): share ONE of the cavalier's teamwork feats with
  // the whole party for the room. payload.featKey (or .mode) picks explicitly —
  // the chooser UI plugs in there; otherwise the best available is auto-picked.
  // The announce TEACHES the feat (Tobias: "help text… teach Pathfinder as we go").
  _abTactician(m, ab, payload) {
    // v3.37.119 (Josh, nimble-penguin: bot Gweyir re-drilled the SAME feat twice a
    // room, both rooms): ONE share per room is the design - enforce it at the
    // source so no caller (bot loop or human spam) can re-share. Refusal spends
    // nothing; the bot falls through to its normal attack.
    if (this._twkShare) return { ok: false, error: 'The party is already drilled — the shared feat stands for this room.' };
    const mine = [...teamworkGrants(m.cls, m.level)];
    if (!mine.length) return { ok: false, error: 'You have no teamwork feats to share yet — they unlock as you level.' };
    const want = payload && (payload.featKey || payload.mode);
    const ORDER = ['outflank', 'shakeitoff', 'coordman', 'twkprecise', 'brokenwing', 'lookout', 'shieldedcaster', 'alliedspell'];
    const pick = (want && mine.includes(want)) ? want : (ORDER.find(k => mine.includes(k)) || mine[0]);
    this._twkShare = { key: pick, by: m.playerId };
    const tf = TEAMWORK[pick] || { name: pick, desc: '' };
    this._note(`${ab.icon} ${m.nickname} drills the party — TACTICIAN shares ${tf.name.toUpperCase()} with every ally for this room: ${tf.desc}.`, ab.sound);
    this._broadcast();
    return { ok: true };
  },
  // Charm Person — a living foe, Will save or CHARMED: it stops attacking the
  // party (only tends its own side) until a hero's blow snaps it out. Mindless
  // foes (undead/constructs) are immune; an already-charmed foe is left be.
  _abCharm(m, ab, payload) {
    const e = this._oneEnemy(payload); if (!e) return;
    if (mindImmune(e)) { this._note(`${ab.icon} ${e.name} is immune to ${ab.name} — ${this._mindImmuneWhy(e)}.`); this._echoToTable(); return; }
    if (ab.onlyHumanoids && !this._isHumanoid(e)) { this._note(`${ab.icon} ${e.name} is no humanoid — ${ab.name} cannot reach it (PF1: Charm Monster does).`); this._echoToTable(); return; }   // v3.37.160 RAW
    if (e.charmed) { this._note(`${ab.icon} ${e.name} is already charmed.`); return; }
    const dc = this._spellDC(m, ab);
    const sv = this._saveVs(this._enemySave(e, ab.save || 'will'), dc);
    const sound = ab.sound || pick(SND.stink);
    if (!sv.saved) { e.charmed = true; e.taunted = null; }
    this._note(`${ab.icon} ${m.nickname} casts ${ab.name} on ${e.name} — Will ${sv.total} vs DC ${dc}: ${sv.saved ? 'resists' : "CHARMED! it won't attack your party (until struck)"}`, sound);
    this._echoToTable(sound); this._broadcast();
  },
  // Save-or-be-disabled (Hold Person): Will save or paralyzed.
  // ONE place a save-or-suffer outcome lands (v3.37.153 — CRB batch 3 needed it for the mass
  // versions: Scare, Fear and Confusion hit several foes). Returns true when it took hold.
  // A made save still SHAKES the target for a round when the spell says so (Cause Fear /
  // Scare / Fear — PF1's partial). Rounds scale with caster level (2..12) unless the book
  // says otherwise: frightened 1d4, panicked level (max 10), confused level (max 10).
  _applyDebuff(m, ab, e, sv) {
    const lvl = Math.max(1, m.level || 1), rounds = Math.max(2, Math.min(12, lvl));
    if (sv.saved) { if (ab.shakenOnSave) e.sickened = Math.max(e.sickened || 0, 1); return false; }
    switch (ab.debuff) {
      case 'paralyzed':    e.paralyzed = rounds; e.heldDC = this._spellDC(m, ab); break;
      case 'sickened':     e.nauseated = SICKENED_ROUNDS; break;
      case 'shaken':       e.sickened = Math.max(e.sickened || 0, ab.longShaken ? 99 : SICKENED_ROUNDS); break;   // Crushing Despair (v3.37.162): the room
      case 'mindfogged':   e.mindFog = true; break;   // Mind Fog (v3.37.162): −10 on its Will saves (_enemySave)
      case 'poisoned':     e.poisoned = Math.max(e.poisoned || 0, 6); e.sickened = Math.max(e.sickened || 0, 99); break;   // Poison (v3.37.162): 1d6 a turn for 6 turns + sickened
      case 'blinded':      e.blinded = Math.max(e.blinded || 0, rounds); break;
      case 'dazed':        e.stunned = Math.max(e.stunned || 0, ab.danceRounds ? dRoll(4) + 1 : 1); break;
      case 'silenced':     e.silenced = Math.max(e.silenced || 0, rounds); break;
      case 'cursed':       e.cursed = true; break;
      case 'commanded':    e.stunned = Math.max(e.stunned || 0, 1); e.prone = true; break;
      case 'frightened':   { const r = dRoll(4); e.frightened = Math.max(e.frightened || 0, r); e.sickened = Math.max(e.sickened || 0, r); break; }
      case 'panicked':     { const r = Math.min(10, lvl); e.frightened = Math.max(e.frightened || 0, r); e.sickened = Math.max(e.sickened || 0, r); break; }
      case 'confused':     e.confused = Math.max(e.confused || 0, ab.permanent ? 99 : ab.oneRound ? 1 : Math.min(10, lvl)); break;   // Insanity (v3.37.158): permanent = the room; Lesser Confusion (v3.37.160): one round
      case 'baned':        e.prayed = Math.max(e.prayed || 0, 1); break;   // Bane (v3.37.160): −1 to hit, damage and saves — rides the Prayer penalty
      case 'repulsed':     e.repulsed = Math.max(e.repulsed || 0, rounds); break;   // Repulsion (v3.37.158): melee foes cannot close (enemyAI gate)
      case 'polymorphed': {   // Baleful Polymorph (v3.37.158): a harmless rabbit for the room — HP stay, everything else goes; bosses are immune (gated upstream)
        if (e.boss || e.polymorphed) return false;
        e._poly = { name: e.name, glyph: e.glyph, toHit: e.toHit, dmgDie: e.dmgDie, dmgCount: e.dmgCount, dmgBonus: e.dmgBonus, ac: e.ac, touchAC: e.touchAC, ranged: e.ranged, arcane: e.arcane, caster: e.caster, healer: e.healer, spellstrike: e.spellstrike, flying: e.flying };
        e.polymorphed = true; e.name = `${e.name} (a rabbit)`; e.glyph = '🐇'; e.toHit = 1; e.dmgDie = 3; e.dmgCount = 1; e.dmgBonus = 0; e.ac = 12; if (e.touchAC != null) e.touchAC = 12;
        e.ranged = false; e.arcane = false; e.caster = null; e.healer = false; e.spellstrike = null; e.flying = false; break;
      }
      case 'feebleminded': e.feebleminded = true; break;
      case 'diseased':     e.diseased = true; e.sickened = Math.max(e.sickened || 0, 99); e.fatigued = Math.max(e.fatigued || 0, 99); break;   // Contagion (v3.37.156): sickened + fatigued for the room
      default: return false;
    }
    return true;
  },
  _abSaveDebuff(m, ab, payload) {
    // MASS versions (v3.37.124: Hold Person/Monster, Mass) — the same save-or-held
    // logic per foe, one summary line. Mind-immune and non-humanoid foes are
    // filtered out rather than refused (a mass spell washes over the whole field).
    if ((ab.maxTargets || 1) > 1) {
      const maxN = ab.perLevels ? Math.max(1, Math.min(ab.maxTargets, Math.floor((m.level || 1) / ab.perLevels))) : ab.maxTargets;   // Scare: one foe per 3 levels (v3.37.153)
      const picked = this._enemyTargets(payload, 0)   // v3.37.181: every candidate (picks first), the invalid filtered BEFORE the reach is counted — a mind-immune pick no longer wastes the spell
        .filter(e => !((ab.debuff === 'paralyzed' && !ab.physicalHold || ab.mindAffect) && mindImmune(e)) && !(ab.onlyHumanoids && !this._isHumanoid(e)) && !(ab.hdCap && (crToNum(e.cr) || 0) > ab.hdCap) && !(ab.onlyType && e.type !== ab.onlyType)).slice(0, maxN);   // onlyType: Halt Undead (v3.37.162)
      if (!picked.length) { this._note(`${ab.icon} ${ab.name} finds no valid target on this field.`); this._echoToTable(); return; }
      const dc = this._spellDC(m, ab); const held = [], resisted = [];
      for (const e of picked) {
        const sv = this._saveVs(this._enemySave(e, ab.save || 'will') - (ab.debuff === 'feebleminded' && (e.arcane || e.spellstrike) ? 4 : 0), dc);
        if (this._applyDebuff(m, ab, e, sv)) held.push(e.name); else resisted.push(e.name);
      }
      const sound = ab.sound || pick(SND.stink);
      const word = ab.debuff === 'paralyzed' ? 'HELD' : String(ab.debuff).toUpperCase();
      this._note(`${ab.icon} ${m.nickname} casts ${ab.name} — DC ${dc}: ${held.length ? `${word}: ${held.join(', ')}` : `nobody ${word.toLowerCase()}`}${resisted.length ? `; resisted: ${resisted.join(', ')}${ab.shakenOnSave ? ' (shaken a round)' : ''}` : ''}.`, sound);
      this._echoToTable(sound); return;
    }
    const e = this._oneEnemy(payload); if (!e) return;
    if ((ab.debuff === 'paralyzed' && !ab.physicalHold || ab.mindAffect) && mindImmune(e)) { this._note(`${ab.icon} ${e.name} is immune to ${ab.name} — ${this._mindImmuneWhy(e)}.`); this._echoToTable(); return; }
    if (ab.debuff === 'polymorphed' && (e.boss || e.polymorphed)) { this._note(`${ab.icon} ${e.name} ${e.polymorphed ? 'is already a rabbit' : `is too mighty for ${ab.name} — a boss cannot be unmade (the save-or-lose boss rule)`}.`); this._echoToTable(); return; }   // v3.37.158
    if (ab.onlyType && e.type !== ab.onlyType) { this._note(`${ab.icon} ${ab.name} touches only the ${ab.onlyType} — ${e.name} is untouched.`); this._echoToTable(); return; }   // Halt Undead (v3.37.162)
    if ((ab.debuff === 'diseased' || ab.debuff === 'poisoned') && (e.type === 'undead' || e.type === 'construct')) { this._note(`${ab.icon} ${e.name} is immune to ${ab.name} — it has no living body to sicken (PF1).`); this._echoToTable(); return; }   // Contagion (v3.37.156)
    if (ab.hdCap && (crToNum(e.cr) || 0) > ab.hdCap) { this._note(`${ab.icon} ${e.name} is too mighty for ${ab.name} — it only frightens creatures of ${ab.hdCap} HD or less.`); this._echoToTable(); return; }
    const dc = this._spellDC(m, ab);
    const sv = ab.noSave ? { saved: false, total: null } : this._saveVs(this._enemySave(e, ab.save || 'will') - (ab.debuff === 'feebleminded' && (e.arcane || e.spellstrike) ? 4 : 0), dc);   // Feeblemind: arcane casters save at −4 (PF1)
    const sound = ab.sound || pick(SND.stink);
    this._applyDebuff(m, ab, e, sv);   // v3.37.153: every outcome lands through one applier (the legacy branches below are kept for their comments; they re-apply the same values)
    // Hold Person / Hideous Laughter: HELD for up to 1 round per caster level,
    // but a NEW Will save each of the foe's turns can end it early (the re-save
    // costs its turn either way) — see the heldDC handling in _advanceToActor.
    if (!sv.saved && ab.debuff === 'paralyzed') { e.paralyzed = Math.max(2, Math.min(12, m.level || 1)); e.heldDC = dc; }
    else if (!sv.saved && ab.debuff === 'sickened') e.nauseated = SICKENED_ROUNDS;   // save-or-NAUSEATED (Stinking Cloud): retches, loses turns while it lingers
    // Spell-adaptation batch 1 (v3.37.85) — three more conditions the engine already
    // tracks, now reachable as save-or-suffer spells:
    else if (!sv.saved && ab.debuff === 'shaken')  e.sickened = Math.max(e.sickened || 0, SICKENED_ROUNDS);   // Doom / Ray of Enfeeblement: −2 to hit & damage
    else if (!sv.saved && ab.debuff === 'blinded') e.blinded = Math.max(e.blinded || 0, Math.max(2, Math.min(12, m.level || 1)));   // Blindness: −4 to hit, denied Dex
    else if (!sv.saved && ab.debuff === 'dazed')   e.stunned = Math.max(e.stunned || 0, ab.danceRounds ? dRoll(4) + 1 : 1);   // Daze Monster: ONE turn; Irresistible Dance (v3.37.124): 1d4+1 capering turns, NO save (PF1)
    // ── CRB batch 1 (v3.37.129) ──
    else if (!sv.saved && ab.debuff === 'silenced') e.silenced = Math.max(e.silenced || 0, Math.max(2, Math.min(12, m.level || 1)));   // Silence: no casts while it holds (enemy caster AI falls back to steel)
    else if (!sv.saved && ab.debuff === 'cursed')  e.cursed = true;   // Bestow Curse: −4 on its attacks for the room (the enemyAI swing math)
    else if (!sv.saved && ab.debuff === 'commanded') { e.stunned = Math.max(e.stunned || 0, 1); e.prone = true; }   // Command: "FALL!" — prone + turn lost
    this._note(`${ab.icon} ${m.nickname} casts ${ab.name} on ${e.name} — ${ab.noSave ? `NO save (PF1): ${ab.danceRounds ? `it DANCES helplessly (${e.stunned} turns)!` : `${String(ab.debuff).toUpperCase()}!`}` : `save ${sv.total} vs DC ${dc}: ${sv.saved ? 'resists' : `${(ab.debuff === 'sickened' ? 'NAUSEATED' : ab.debuff === 'commanded' ? 'it FALLS PRONE — turn lost' : String(ab.debuff).toUpperCase())}!`}`}${sv.saved && ab.shakenOnSave ? ' — but the dread lingers: SHAKEN for a round' : ''}`, sound);
    this._echoToTable(sound);
  },
  // ── Bloodline CLAWS (v3.37.187 — Toby: 'claws as real claw attacks for bloodlines'). The book's power, CRB p.72/75:
  //    two claw attacks as a full attack at your FULL base attack bonus, 1d4 + Str each (1d3 Small); magic for DR at
  //    5th; 1d6 (1d4 Small) at 7th; +1d6 energy at 11th (fire for the Abyss, the dragon's own for Draconic). Each use
  //    is ONE ROUND of claws, 3 + Cha rounds a room (the game's day). The claws ride _swingVsAC like any weapon, so
  //    BAB, Strength / Dexterity, buffs, flanking, concealment, crits and DR all apply; a claw is bludgeoning AND
  //    slashing (PF1), so it bypasses either of those DRs. A staggered hero gets one claw. ──
  _handReach(m, e) {   // can m's own HANDS reach e, whatever weapon is carried?
    if (!e || !e.flying || (m && m._tpStrike > 0)) return true;
    if (!(e.incorporeal || e.ghost) && ((e.paralyzed > 0) || e.grappled)) return true;   // held or dragged down — the same rule as _canReach
    return !!(m.canHitFlyers && m.flying);
  },
  _clawWeapon(m, ab) {
    const lvl = m.level || 1, small = RACES.raceSize(m.race) === 'small', big = lvl >= (ab.clawStepAt || 7);
    const LAD = [3, 4, 6, 8], die = LAD[Math.max(0, Math.min(3, LAD.indexOf(ab.clawDie || 4) + (big ? 1 : 0) - (small ? 1 : 0)))];   // sorcerer 1d4 → 1d6 at 7th; bloodrager (ACG) 1d6 → 1d8 at 8th; Small is one step down
    return { key: 'bloodclaws', name: 'Claws', isDagger: false, dmgCount: 1, dmgDie: die, toHit: 0, dmgBonus: 0, critRange: 20, critMult: 2,
      cat: 'light', ranged: false, dtype: 'S', group: 'natural', finesse2h: false, prof: 'simple', custom: lvl >= (ab.clawMagicAt || 5),   // custom ⇒ _physDR reads it as magic
      dual: false, noShield: false, boltAction: false, naturalAttacks: 2, reachFly: false, impCritAt: 0, grapple: false, atkSound: null };
  },
  _abClaws(m, ab, payload) {
    const first = this._oneEnemy(payload); if (!first) return;
    const lvl = m.level || 1, energy = lvl >= (ab.clawEnergyAt || 11) ? (ab.dtype || 'fire') : null;
    const real = m.weapon, claw = this._clawWeapon(m, ab), swings = m.slowed > 0 ? 1 : 2;
    const groups = []; let sound = null;
    m.weapon = claw; m._lastAtkTarget = first.uid;
    try {
      for (let i = 0; i < swings; i++) {
        const tgt = first.hp > 0 ? first : this._targetableEnemies().find(x => this._handReach(m, x));   // the second claw turns on another foe in reach if the first one fell
        if (!tgt) break;
        const _by = tgt.dr && typeof tgt.dr === 'object' ? tgt.dr.bypass : null;
        claw.dtype = _by === 'B' ? 'B' : 'S';
        const r = this._swingVsAC(m, this._enemyAC(tgt), tgt, 0, false);
        this._bloodHitRiders(m, tgt, r);   // v3.37.188
        if (i === 0) sound = r.sound;
        let g = groups[groups.length - 1];
        if (!g || g.tgt !== tgt) { g = { tgt, bits: [] }; groups.push(g); }
        if (r.fumble) g.bits.push('FUMBLE');
        else if (r.hit) {
          const en = energy ? this._resisted(tgt, dRoll(6), energy) : 0;
          this._dmgE(tgt, r.damage + en);
          g.bits.push(`${r.crit ? 'CRIT ' : ''}${r.damage + en}${en ? ` (${en} ${energy})` : ''}${r.drTag || ''}${r.sneakDice ? ` (+${r.sneakDmg} sneak)` : ''}`);
          if (r.crit && typeof this._dauntingSuccess === 'function') this._dauntingSuccess(m);
          if (tgt.hp <= 0 && typeof this._gcBank === 'function') this._gcBank(m, tgt);
        } else g.bits.push(r.conceal ? (r.blink ? 'blinked' : 'unseen') : r.image ? 'a mirror image' : 'miss');
      }
    } finally { m.weapon = real; }
    m._domStrike = 0; m._domSmite = 0;   // one-attack riders are spent with the action, as on a weapon attack
    const left = Math.max(0, ((m.abilityUses && m.abilityUses[ab.key]) || 1) - 1);
    const txt = groups.map(g => `${g.tgt.name}: ${g.bits.join(', ')}${g.tgt.hp <= 0 ? ' ☠️ Slain!' : ''}`).join('; ');
    this._note(`${ab.icon} ${m.nickname} rakes with ${swings === 1 ? 'a claw' : 'both claws'} (1d${claw.dmgDie}${energy ? ` +1d6 ${energy}` : ''}) — ${txt || 'nothing in reach'}.${ab.clawAtWill ? '' : ` ${left} claw round${left === 1 ? '' : 's'} left this room.`}`, sound);
    this._echoToTable(sound);
  },
  // Touch spell (Shocking Grasp): a ranged touch attack for level d6.
  // Corrupting Touch / Grave Touch (v3.37.185): the book's MELEE TOUCH ATTACK — roll to hit
  // touch AC, no save; a hit leaves the foe SHAKEN (−2 to hit and damage) for ½ your level
  // rounds (at least 1). The fearless (undead, constructs, the mindless) feel nothing.
  _abTouchShaken(m, ab, payload) {
    const e = this._oneEnemy(payload); if (!e) return;
    const sound = ab.sound || pick(SND.stink);
    if (mindImmune(e)) { this._note(`${ab.icon} ${e.name} is immune to ${ab.name} — ${this._mindImmuneWhy(e)}.`); this._echoToTable(); return; }
    const touchAC = this._enemyAC(e, { touch: true, melee: true });
    const toHit = this._spellToHit(m) + ((m.buffs && m.buffs.toHit) || 0);
    const roll = dRoll(20), total = roll + toHit;
    if (roll !== 20 && (roll === 1 || total < touchAC)) { this._note(`${ab.icon} ${m.nickname} reaches for ${e.name} with ${ab.name} — and misses. [touch d20 ${roll} ${this._fmtBonus(toHit)} = ${total} vs ${touchAC}]`, sound); this._echoToTable(sound); return; }
    if (this._rayEvades(m, e, ab)) { this._echoToTable(sound); return; }
    const rounds = Math.max(1, Math.floor((m.level || 1) / 2));
    e.sickened = Math.max(e.sickened || 0, rounds);
    this._note(`${ab.icon} ${m.nickname}'s ${ab.name} lands on ${e.name} — SHAKEN for ${rounds} round${rounds === 1 ? '' : 's'} (−2 to hit and damage), no save. [touch d20 ${roll} ${this._fmtBonus(toHit)} = ${total} vs ${touchAC}]`, sound);
    this._echoToTable(sound);
  },
  _abTouch(m, ab, payload) {
    const e = this._oneEnemy(payload); if (!e) return;
    if (ab.onlyType && e.type !== ab.onlyType) { this._note(`${ab.icon} ${ab.name} bites only the ${ab.onlyType} — ${e.name} is no ${ab.onlyType}.`); this._echoToTable(); return; }   // Rusting Grasp (v3.37.162)
    const touchAC = this._enemyAC(e, { touch: true });
    const toHit = this._spellToHit(m) + ((m.buffs && m.buffs.toHit) || 0);   // casting-stat mod (house rule), + any combat buffs (e.g. magus melee touch)
    const roll = dRoll(20), total = roll + toHit;
    const sound = ab.sound || pick(SND.lightning);
    if (roll !== 20 && (roll === 1 || total < touchAC)) { this._note(`${ab.icon} ${m.nickname}'s ${ab.name} misses ${e.name}. [touch d20 ${roll} ${this._fmtBonus(toHit)} = ${total} vs ${touchAC}]`, sound); this._echoToTable(sound); return; }
    if (this._rayEvades(m, e, ab)) { this._echoToTable(sound); return; }   // v3.37.148: images / concealment (PF1)
    if (ab.harm) {   // HARM (v3.37.154, CRB batch 4): 10 per caster level (max 150) negative energy, Will half; the undead are HEALED (PF1)
      const lvl = Math.max(1, m.level || 1), amt = ab.healDice ? dRollN(ab.healDice, 8) + Math.min(ab.healCap || lvl, lvl) : Math.min(150, 10 * lvl);   // Inflict X Wounds (v3.37.160): Nd8 + CL (capped); Harm: 10/level
      if (e.type === 'undead') { const before = e.hp; e.hp = Math.min(e.maxHp || e.hp, e.hp + amt); this._note(`${ab.icon} ${m.nickname}'s ${ab.name} pours negative energy into ${e.name} — the undead thing MENDS ${e.hp - before} HP!`, sound); this._echoToTable(sound); return; }
      const dc = this._spellDC(m, ab), sv = this._saveVs(this._enemySave(e, 'will'), dc);
      const dealt = this._dmgE(e, sv.saved ? Math.floor(amt / 2) : amt, 'negative');
      this._note(`${ab.icon} ${m.nickname}'s ${ab.name} hits ${e.name} — ${dealt} negative energy${sv.saved ? ` (Will ${sv.total} vs DC ${dc}: halved)` : ` [Will ${sv.total} vs DC ${dc}]`}.${this._afterEnemyHit(e)}`, sound);
      this._echoToTable(sound); return;
    }
    // SEARING LIGHT (ab.searing) — PF1's per-target-type damage table:
    //   • normal creature        : 1d8 per 2 levels (max 5d8)  [the ab.die/dice default]
    //   • undead                 : 1d6 per level     (max 10d6)
    //   • light-vulnerable undead: 1d8 per level     (max 10d8)  — vampires (sunlight!)
    //   • construct / object     : 1d6 per 2 levels  (max 5d6)
    let dice, die, undeadTag = '';
    if (ab.searing) {
      const lvl = Math.max(1, m.level || 1);
      const lightVuln = e.lightVuln || /vampire/i.test(e.name || '');   // vampires (sunlight!) — even if the type field is loose
      if (lightVuln)                  { dice = Math.min(10, lvl);                          die = 8; undeadTag = ' — the holy light SCOURGES it!'; }
      else if (e.type === 'undead')   { dice = Math.min(10, lvl);                          die = 6; undeadTag = ' — SEARS the undead!'; }
      else if (e.type === 'construct'){ dice = Math.max(1, Math.min(5, Math.floor(lvl / 2))); die = 6; undeadTag = ' (a construct — the light barely marks it)'; }
      else                            { dice = this._spellDice(ab, m);                     die = ab.die || 8; }
    } else {
      dice = this._spellDice(ab, m); die = ab.die || 6;
    }
    const raw = Math.max(1, this._rollSpell(m, dice, die, ab)) + (ab.flatCL ? Math.min(ab.flatCL, m.level || 1) : 0) + (ab.flatHalfCL ? Math.floor((m.level || 1) / 2) : 0);   // flatCL (v3.37.162): + caster level, capped (Produce Flame, Rusting Grasp); flatHalfCL (v3.37.169): + ½ level (bloodline rays)
    const _am = ab.vsAlign ? (this._alignIs(e, ab.vsAlign) ? 1 : this._alignIs(e, { lawful: 'chaotic', chaotic: 'lawful', good: 'evil', evil: 'good' }[ab.vsAlign]) ? 0 : 0.5) : 1;   // v3.37.185 (Toby: 'heavenly can match holy smite'): opposed full, neutral half, same-aligned nothing
    if (_am === 0) { this._note(`${ab.icon} ${m.nickname}'s ${ab.name} washes over ${e.name} and does nothing — it will not burn the ${{ evil: 'good', good: 'evil', chaotic: 'lawful', lawful: 'chaotic' }[ab.vsAlign]}.`, sound); this._echoToTable(sound); return; }
    const dmg = this._dmgE(e, _am === 1 ? raw : Math.max(1, Math.floor(raw * _am)), ab.dtype);
    let slowNote = '';
    if (ab.slowRider && e.hp > 0 && dmg > 0) { const _rds = roll === 20 ? 10 : 1; e.slowed = Math.max(e.slowed || 0, _rds); slowNote = roll === 20 ? ' The cold CRITICALLY seizes it — STAGGERED for the room!' : ' It is STAGGERED — one action on its next turn.'; }   // Frigid Touch (v3.37.175, UM): staggered = the engine's slowed; a natural 20 holds for the room (PF1: 1 minute)
    // Lifesteal rider (antipaladin Vampiric Touch) — heal the caster by the
    // energy actually dealt, same as the magus spellstrike version.
    let stealNote = '';
    if (ab.lifesteal && dmg > 0 && m.hp > 0) {
      const before = m.hp; m.hp = Math.min(m.maxHp, m.hp + dmg);
      if (m.hp > before) stealNote = ` ${m.nickname} DRINKS ${m.hp - before} HP back.`;
    }
    let dotNote = '';
    if (ab.dot && e.hp > 0) {   // Acid Arrow: it keeps eating away each of the foe's turns.
      const rounds = Math.min(5, Math.max(1, Math.floor((m.level || 1) / 3)));   // 1 round per 3 caster levels
      e.acid = { rounds, dice: Math.max(1, Math.floor(dice / 2)), die: ab.die || 6 };   // a fading burn (half the initial dice)
      dotNote = ` It clings and KEEPS BURNING (${rounds} more round${rounds > 1 ? 's' : ''}).`;
    }
    this._note(`${ab.icon} ${m.nickname}'s ${ab.name} hits ${e.name} for ${dmg} ${ab.dtype || ''}${this._resistTag(e, ab.dtype)}${undeadTag}${_am === 0.5 ? ' (half: it is neither good nor evil)' : ''}.${stealNote}${slowNote}${dotNote}${this._afterEnemyHit(e)}`, sound);
    if (e.hp <= 0) this._tryBanter(m, 'down', { enemy: e.name });
    this._echoToTable(sound);
  },
  // Grease: up to maxTargets foes Reflex-save or slip prone (and lose the turn).
  _abGrease(m, ab, payload) {
    const dc = this._spellDC(m, ab);
    // Grease is slippery enough to let a GRAPPLED ally slither out of the chains.
    if (ab.effect === 'grease') for (const a of this.livingParty()) {
      if (a.grappled) { a.grappled = false; a.grappledBy = null; this._note(`🛢️ ${a.nickname} slips free of the grapple in the grease!`); }
    }
    // Gust of Wind hits a RANDOM 1d3 foes (randFoes); Grease targets the picked
    // ones. Save type is configurable (Grease=Reflex, Gust=Fort).
    let chosen;
    if (ab.randN || ab.randFoes) {
      const living = this._targetableEnemies().slice();
      for (let i = living.length - 1; i > 0; i--) { const j = dRoll(i + 1) - 1; [living[i], living[j]] = [living[j], living[i]]; }
      // randN d randDie (e.g. Entangle = 2d4) OR a single 1dN (randFoes).
      let count = 0;
      if (ab.randN) { for (let i = 0; i < ab.randN; i++) count += dRoll(ab.randDie || 4); }
      else count = dRoll(ab.randFoes);
      chosen = living.slice(0, count);
    } else {
      chosen = this._enemyTargets(payload, ab.maxTargets || 2);
    }
    const saveType = ab.save || 'reflex';
    const lbl = saveType === 'fort' ? 'Fort' : saveType === 'will' ? 'Will' : 'Ref';
    const sound = ab.sound || pick(SND.flesh), parts = [];
    let failN = 0, saveN = 0, airN = 0;
    for (const e of chosen) {
      if (e.flying) { airN++; parts.push(`${e.name}: airborne — can't be tripped (immune to prone)`); continue; }
      const sv = this._saveVs(this._enemySave(e, saveType), dc);
      if (!sv.saved) { e.prone = true; e.loseTurn = true; failN++; } else saveN++;
      parts.push(`${e.name}: ${lbl} ${sv.total} vs ${dc} ${sv.saved ? 'stays up' : 'KNOCKED prone'}`);
    }
    // 3+ targets → counts only; the prone markers tell the rest.
    const detail = chosen.length <= 2 ? parts.join('; ')
      : `${failN} KNOCKED prone, ${saveN} stay up${airN ? `, ${airN} airborne (immune)` : ''} [${lbl} DC ${dc}]`;
    this._note(`${ab.icon} ${m.nickname} casts ${ab.name} on ${chosen.length} foe${chosen.length === 1 ? '' : 's'} — ${detail}.`, sound);
    this._echoToTable(sound);
  },
  // Sleep: the weakest foes (lowest HP) must make a Will save or fall asleep —
  // helpless (flat-footed) and losing turns until something strikes them.
  _abSleep(m, ab, payload) {
    const dc = this._spellDC(m, ab);
    const chosen = this._enemyTargets(payload, ab.maxTargets || 3).filter(e => !ccd(e) && !mindImmune(e)).slice().sort((a, b) => a.hp - b.hp);   // skip already-CC'd foes + mind-immune (undead/construct)
    if (!chosen.length) { this._note(`${ab.icon} ${m.nickname} casts ${ab.name}, but those foes are immune or already entranced.`); this._echoToTable(); return; }
    const sound = ab.sound || pick(SND.flesh), parts = [];
    let failN = 0, saveN = 0;
    for (const e of chosen) {
      const sv = this._saveVs(this._enemySave(e, 'will'), dc);
      if (!sv.saved) { e.fascinated = true; e.asleep = true; e.flatFooted = true; failN++; } else saveN++;   // asleep: skip turns (woken by a hit) + helpless
      parts.push(`${e.name}: Will ${sv.total} vs ${dc} ${sv.saved ? 'shrugs it off' : '💤 ASLEEP'}`);
    }
    // 3+ targets → counts only; the 💤 chips show who's down.
    const detail = chosen.length <= 2 ? parts.join('; ') : `${failN} fall 💤 ASLEEP, ${saveN} shrug it off [Will DC ${dc}]`;
    this._note(`${ab.icon} ${m.nickname} casts ${ab.name} on ${chosen.length} foe${chosen.length === 1 ? '' : 's'} — ${detail}.`, sound);
    this._echoToTable(sound);
  },
  // Slow: a RANDOM 2d4 foes must make a Will save or be SLOWED for ~1 round per
  // caster level — sluggish (acts only every other turn) and a touch easier to
  // hit (−1 AC). Plays the Evil Morty theme.
  _abSlow(m, ab, payload) {
    const dc = this._spellDC(m, ab);
    const living = this._targetableEnemies().slice();
    for (let i = living.length - 1; i > 0; i--) { const j = dRoll(i + 1) - 1; [living[i], living[j]] = [living[j], living[i]]; }
    const n = dRollN(ab.randN || 2, ab.randDie || 4);   // 2d4 targets
    const chosen = living.slice(0, n);
    const dur = Math.max(3, Math.min(10, m.level || 1));
    const sound = ab.sound || pick(SND.flesh), parts = [];
    let failN = 0, saveN = 0;
    for (const e of chosen) {
      const sv = this._saveVs(this._enemySave(e, ab.save || 'will'), dc);
      if (!sv.saved) { e.slowed = Math.max(e.slowed || 0, dur); e._slowTick = 0; failN++; } else saveN++;
      parts.push(`${e.name}: Will ${sv.total} vs ${dc} ${sv.saved ? 'resists' : '🐌 SLOWED'}`);
    }
    // 3+ targets → "Bob casts Slow on 7 foes — 4 SLOWED, 3 resist." The 🐌
    // condition chips carry the per-foe answer for anyone who wants it.
    const detail = chosen.length <= 2 ? parts.join('; ') : `${failN} 🐌 SLOWED, ${saveN} resist [Will DC ${dc}]`;
    this._note(`${ab.icon} ${m.nickname} casts ${ab.name} on ${chosen.length} foe${chosen.length === 1 ? '' : 's'} — ${detail}.`, sound);
    this._echoToTable(sound);
  },
  // Fascinate: up to maxTargets foes stand enthralled, losing turns until struck.
  // Darkness (wizard/sorcerer): shroud a RANDOM 1d3 foes — they can't act AND can't
  // be targeted for 2 of their turns (see _advanceToActor decrement + _targetableEnemies).
  // DAYLIGHT (v3.37.154, CRB batch 4): brilliant light fills the room — every magical darkness
  // on the field lifts, and no LESSER darkness (Darkness 2nd, Obscuring Mist) can form here for
  // the rest of the room. Deeper Darkness (equal level) snuffs it instead (PF1's level duel).
  _abDaylight(m, ab) {
    const lifted = this.enemies.filter(e => e.hp > 0 && e.darkened > 0);
    for (const e of lifted) { e.darkened = 0; e.darkenedDeep = false; }
    this._daylightDepth = this.depth;
    const sound = ab.sound || pick(SND.stink);
    this._note(`${ab.icon} ${m.nickname} calls DAYLIGHT into the room — ${lifted.length ? `the darkness lifts from ${lifted.map(e => e.name).join(', ')}` : 'no darkness to burn away'}; no lesser darkness can form here for the rest of the room.`, sound);
    this._echoToTable(sound);
  },
  // Which foes SEE IN THE DARK (v3.37.163 — Josh: 'that matters who you cast on'). The bestiary
  // carries no vision field, so PF1's type rules stand in: undead, outsiders, constructs,
  // aberrations, giants, monstrous humanoids, vermin, dragons, oozes and magical beasts all have
  // darkvision; animals have low-light only; humanoids by race — goblins, kobolds, orcs,
  // hobgoblins, dwarves, drow, tieflings, dhampirs, sahuagin, charau-ka yes; humans, elves,
  // halflings no. A bestiary entry may pin it with `darkvision: true/false`.
  _hasDarkvision(e) {
    if (!e) return false;
    if (e.darkvision != null) return !!e.darkvision;
    if (e.blindsense) return true;
    if (['undead', 'outsider', 'construct', 'aberration', 'giant', 'monstrous humanoid', 'vermin', 'dragon', 'ooze', 'magical beast'].includes(e.type)) return true;
    return /goblin|kobold|orc\b|hobgoblin|dwar|drow|tiefling|dhampir|duergar|derro|bugbear|troll|gnoll|sahuagin|charau/i.test(e.name || '');
  },
  _abDarkness(m, ab) {
    if (this._daylightDepth === this.depth && !ab.deep) { this._note(`${ab.icon} ${m.nickname}'s ${ab.name} cannot take hold — the DAYLIGHT burns it away before it forms.`); this._echoToTable(); return; }   // v3.37.154
    if (this._daylightDepth === this.depth && ab.deep) { this._daylightDepth = null; this._note(`${ab.icon} ${m.nickname}'s ${ab.name} SNUFFS the Daylight — the room goes dark again.`); }
    const _all = this._targetableEnemies().slice();   // don't re-darken already-shrouded foes
    const seers = ab.deep ? [] : _all.filter(e => this._hasDarkvision(e));   // v3.37.163 (PF1): DARKVISION sees through lesser Darkness — only Deeper Darkness blinds them
    const living = _all.filter(e => ab.deep || !this._hasDarkvision(e));
    for (let i = living.length - 1; i > 0; i--) { const j = dRoll(i + 1) - 1; [living[i], living[j]] = [living[j], living[i]]; }
    const n = (ab.randBase || 0) + dRoll(ab.randDie || ab.randFoes || 3);   // Darkness: 1d4+1 foes
    const chosen = living.slice(0, n);
    if (!chosen.length) { this._note(`${ab.icon} ${m.nickname} conjures ${ab.name}, but ${seers.length ? `every foe here sees in the dark (darkvision) — it shrouds no one` : `there's no one to shroud`}.`); this._echoToTable(); return; }
    const rounds = ab.rounds || 2;   // Deeper Darkness (v3.37.154): 3 rounds, and ordinary darkvision does not pierce it (darkenedDeep)
    for (const e of chosen) { e.darkened = rounds; e.darkenedDeep = !!ab.deep; e.flatFooted = true; }
    const sound = ab.sound || pick(SND.stink);
    this._note(`${ab.icon} ${m.nickname} drowns ${chosen.map(e => e.name).join(', ')} in ${ab.deep ? 'DEEPER DARKNESS' : 'DARKNESS'} — gone for ${rounds} rounds (can't act, can't be hit${ab.deep ? '; only True Seeing or blindsense finds them' : ''}).`, sound);
    if (seers.length) this._note(`👁️ ${seers.map(e => e.name).join(', ')} see${seers.length === 1 ? 's' : ''} through it — darkvision (PF1).`);
    this._echoToTable(sound);
  },
  _abFascinate(m, ab, payload) {
    const chosen = this._enemyTargets(payload, ab.maxTargets || 3).filter(e => !ccd(e) && !mindImmune(e));   // skip already-CC'd foes + mind-immune (undead/construct)
    if (!chosen.length) { this._note(`${ab.icon} ${m.nickname} begins ${ab.name}, but those foes are immune or already entranced.`); return; }
    const dc = ab.save ? this._spellDC(m, ab) : null;   // Hypnotism / Hypnotic Pattern / Rainbow Pattern (v3.37.160): Will negates
    const held = dc == null ? chosen : chosen.filter(e => !this._saveVs(this._enemySave(e, 'will'), dc).saved);
    for (const e of held) e.fascinated = true;
    const sound = ab.sound || pick(SND.flesh);
    if (!held.length) { this._note(`${ab.icon} ${m.nickname} casts ${ab.name} — but every foe shrugs off the pattern. [Will DC ${dc}]`, sound); this._echoToTable(sound); return; }
    this._note(`${ab.icon} ${m.nickname} ${dc == null ? 'performs' : 'casts'} ${ab.name} — ${held.length} foe${held.length === 1 ? '' : 's'} stand${held.length === 1 ? 's' : ''} fascinated (until struck)${dc != null ? ` [Will DC ${dc}${chosen.length > held.length ? `, ${chosen.length - held.length} resist` : ''}]` : ''}.`, sound);   // COUNT, not a per-foe roll call (Josh 2026-07-08 — same as channel/AoE reports)
    this._echoToTable(sound);
  },
  // Heal: 'party' (channel) heals all living allies; 'channel' (lay on hands)
  // heals the most-wounded ally (or self).
  // Hero's Defiance — a downed paladin's clutch self-rescue, auto-fired from the
  // turn loop when they're at 0 HP or below but NOT dead. PF1: they instantly
  // receive a lay-on-hands worth of healing (½ level d6, min 1d6). Once per room,
  // from LEVEL 1 (home-rule: paladin spellcasting starts at 1st). Guaranteed to
  // bring them to at least 1 HP so they return to functionality. Returns true if
  // it fired.
  _tryHeroesDefiance(m) {
    if (!m || (m.cls !== 'paladin' && m.cls !== 'antipaladin')) return false;
    if (!m.heroDefiance || m.heroDefiance <= 0) return false;
    m.heroDefiance -= 1;
    const lvl = m.level || 1;
    const heal = Math.max(1, dRollN(Math.max(1, Math.ceil(lvl / 2)), 6));   // lay-on-hands worth
    m.hp = Math.min(m.maxHp, Math.max(1, m.hp + heal));   // always back on their feet (>= 1 HP)
    m.downed = false;
    this._note(`✨ ${m.nickname} refuses to fall — HERO'S DEFIANCE! Heals ${heal} and rises (${m.hp}/${m.maxHp}).`, '/audio/spell_revive.mp3');
    this._echoToTable('/audio/spell_revive.mp3');
    return true;
  },
  // Adimarus's CHANNEL NEGATIVE — the dark mirror of Channel Positive: the same
  // ½ level d6 burst, but it mends the party's UNDEAD members (who take nothing
  // from positive energy). The living feel only a cold draft.
  // SELECTIVE CHANNELING (feat — every channeler takes it early, see the note at
  // CLERIC_FEAT_AT): both channel handlers below touch ONLY intended targets.
  // Channel Negative mends the undead comrades and the living take nothing;
  // Channel Positive heals the party (never foes) and its sear mode burns only
  // enemy undead, never an undead comrade. The feat slot pays for all of it.
  _abChannelNeg(m, ab) {
    const lvl = m.level || 1;
    const sound = ab.sound || pick(SND.flesh);
    const undead = this.present().filter(a => !a.dead && a.undead);
    if (!undead.length) { this._note(`${ab.icon} ${m.nickname} holds the negative channel — no undead comrades to mend.`); this._echoToTable(); return; }
    const h = Math.max(1, dRollN(Math.max(1, Math.ceil(lvl / 2)), 6));
    const revived = [];   // concise report (Josh): amount + revives, not per-member HP
    for (const a of undead) {
      const wasDown = a.hp <= 0;
      a.hp = Math.min(a.maxHp, a.hp + h);
      if (wasDown && a.hp > 0) { a.downed = false; revived.push(a.nickname); }
    }
    const upNote = revived.length ? ` ${revived.join(' & ')} back up!` : '';
    this._note(`${ab.icon} ${m.nickname} channels NEGATIVE energy — black vitality knits the undead for +${h} HP.${upNote}`, sound);
    this._echoToTable(sound);
  },
  _abHeal(m, ab, payload) {
    const lvl = m.level || 1;
    const sound = ab.sound || pick(SND.flesh);
    // Channel Positive — PF1e positive-energy burst: ½ caster level d6 (1d6 at
    // L1, +1d6 every 2 levels → 6d6 at L11), to the whole party. VESORIANNA
    // (Shelyn / Life — a ghost who PROTECTS life) channels at +2 caster levels,
    // reflecting her healing focus (Tobias).
    const chLvl = lvl + (((m.playerId || '').toLowerCase() === 'vesorianna') ? 2 : 0);
    // HEALING domain (passive — Healer's Blessing): cures & channels heal +1 PER DIE.
    const _hb = m.domainHealBoost ? 1 : 0;
    const _chDice = Math.max(1, Math.ceil(chLvl / 2));
    const channelAmt = () => Math.max(1, dRollN(_chDice, 6) + _hb * _chDice);
    // Cure X Wounds — healDice d8 + caster level (capped: +5 light, +10 moderate).
    const cureAmt = () => Math.max(1, dRollN(ab.healDice || 1, 8) + Math.min(ab.healCap || lvl, lvl) + _hb * (ab.healDice || 1));
    if (ab.heal === 'party') {
      // Offensive channel (PF1 cleric): if NOBODY needs healing but UNDEAD are on
      // the field, channeling positive energy SEARS them instead — ½ level d6, a
      // Will save (DC 10 + ½ level + casting mod) for half. Auto-decided so both
      // bots and humans channel sensibly: heal the living, else harm the undead.
      // UNDEAD party members (Tar Baphon, Vrood, Vesorianna, Farrus) take NOTHING
      // from positive energy — they don't count as wounded here and the burst
      // passes over them below (Infernal Healing / Channel Negative is their cure).
      const woundedAllies = this.present().filter(a => !a.dead && !a.undead && a.hp < a.maxHp);
      const undead = this._targetableEnemies().filter(e => e.type === 'undead');
      // The caster may FORCE the mode (Tobias: channel offensive vs defensive):
      //   'offensive' → sear the undead   ·   'defensive' → heal the party
      // No mode = the old auto-pick (heal if anyone's hurt, else sear undead).
      const mode = payload && payload.mode;
      const wantSear = (mode === 'offensive') || (!mode && !woundedAllies.length);
      if (mode === 'offensive' && !undead.length) {
        this._note(`${ab.icon} ${m.nickname} readies an OFFENSIVE channel — but there are no undead here to sear; the energy mends the party instead.`);
      }
      if (wantSear && undead.length) {
        // COUNTS-ONLY report (Josh): a channel that sears undead lists a tally, not
        // per-enemy damage. Will DC + the burst damage + hit/saved/slain counts.
        // SUN domain (passive — Sun's Blessing, PF1): +cleric level to the sear.
        const dmg = channelAmt() + (m.domainSunVuln ? lvl : 0), dc = 10 + Math.floor(lvl / 2) + CAST_MOD;
        let hitN = 0, savedN = 0, slainN = 0;
        for (const e of undead) {
          const sv = this._saveVs(this._enemySave(e, 'will'), dc);
          this._dmgE(e, sv.saved ? Math.floor(dmg / 2) : dmg, 'positive');
          if (sv.saved) savedN++; else hitN++;
          if (e.hp <= 0) slainN++;
        }
        const tally = `${hitN} seared${savedN ? `, ${savedN} saved` : ''}${slainN ? `, ${slainN} destroyed` : ''}`;
        this._note(`${ab.icon} ${m.nickname} channels positive energy — SEARS the undead, Will DC ${dc} (${dmg}): ${tally}.`, '/audio/spell_holysmite.mp3');   // v3.37.133 (Josh's sound essay): the SEAR gets its own blaze — no longer the heal-charge sound
        this._echoToTable('/audio/spell_holysmite.mp3');
        return;
      }
      // PF1e: a channel rolls its healing ONCE and heals EVERY hero in the burst.
      // That includes the DOWNED/dying (negative HP but not dead at −10) — a
      // channel is positive energy and can pull a dying ally back onto their feet.
      const allies = this.present().filter(a => !a.dead && !a.undead);
      // MASS HEAL (cleric 9th) rides the party-heal path but rolls CURE-sized dice
      // (15d8 + CL) instead of the channel's ½level d6 burst.
      const h = ab.massHeal ? cureAmt() : channelAmt();
      // Concise report (Josh): a channel announces the HEAL AMOUNT + anyone it
      // pulled back to their feet — NOT every member's HP. (The old per-member
      // "Name X/Y" list got read aloud as a full party-health dump that buried
      // the actual combat narration.) Blind players check party HP with the H key.
      const revived = [];
      for (const a of allies) {
        const wasDown = a.hp <= 0;
        a.hp = Math.min(a.maxHp, a.hp + h);
        a._bleeding = false;   // magical healing staunches a Bleeding Touch wound
        if (wasDown && a.hp > 0) { a.downed = false; revived.push(a.nickname); }   // back on their feet
      }
      const upNote = revived.length ? ` ${revived.join(' & ')} back up!` : '';
      const skippedUndead = this.present().filter(a => !a.dead && a.undead);
      const skipNote = skippedUndead.length ? ` The positive energy washes over ${skippedUndead.map(a => a.nickname).join(' & ')} without effect.` : '';
      this._note(`${ab.icon} ${m.nickname} channels positive energy — heals the party for +${h} HP.${upNote}${skipNote}`, sound);
    } else {
      // Target the MOST-HURT ally who is NOT dead — INCLUDING a downed/dying ally
      // (hp <= 0 but not slain at -10). (Was livingParty() = hp>0, so a cure could
      // skip a bleeding-out ally and land on someone barely scratched.) A cure
      // that lifts a downed ally above 0 puts them back on their feet.
      const cands = this.present().filter(a => !a.dead && !a.undead);   // a cure spell can't touch the undead comrades
      // The caster's CHOSEN ally (unless they picked an undead comrade a cure
      // can't touch), else the most-hurt — INCLUDING a downed/dying ally.
      const picked = this._pickedAlly(payload);
      const target = (picked && !picked.undead) ? picked
                   : (cands.slice().sort((a, b) => (a.hp / a.maxHp) - (b.hp / b.maxHp))[0] || m);
      const wasDown = target.hp <= 0;
      const h = cureAmt(); target.hp = Math.min(target.maxHp, target.hp + h);
      target._bleeding = false;   // magical healing staunches a Bleeding Touch wound
      const _washed = [];   // Cleanse (v3.37.175, APG batch A1): the heal also ends the listed conditions on the target
      if (ab.cleanseRider) {
        if (target.blinded > 0)   { target.blinded = 0; _washed.push('blindness'); }
        if (target.stunned > 0)   { target.stunned = 0; _washed.push('the stun'); }
        if (target.sickened > 0)  { target.sickened = 0; _washed.push('sickness'); }
        if (target.nauseated > 0) { target.nauseated = 0; _washed.push('nausea'); }
        if (target.paralyzed > 0) { target.paralyzed = 0; target.heldDC = null; _washed.push('paralysis'); }
        if (target.slowed > 0)    { target.slowed = 0; target._slowTick = 0; _washed.push('slow'); }
      }
      const up = wasDown && target.hp > 0;
      if (up) target.downed = false;   // healed back to consciousness
      this._note(`${ab.icon} ${m.nickname} casts ${ab.name} — ${target.nickname} heals ${h} (${target.hp}/${target.maxHp})${up ? ' ⤴up!' : ''}${_washed.length ? ` and is washed clean of ${_washed.join(', ')}` : ''}.`, sound);
    }
    this._echoToTable(sound);
  },
  // Sticky room buff (Rage / Judgment / Bane / Inspire). `party` spreads it.
  // Grant temporary HP (rage's / Bear's Endurance's Con bonus) — boosts current
  // AND max HP; reverted when the buff ends (room reset, see _resetAbilities).
  _grantTempHp(who, amount) {
    if (!amount) return;
    who.tempHp = (who.tempHp || 0) + amount;
    who.maxHp += amount; who.hp += amount;
  },
  // Pick the single ally a target:'ally' buff lands on — the player's chosen one,
  // else a bot picks by intent (most-hurt for Bear's, a martial for Bull's…).
  // The ally a HUMAN explicitly chose for a targeted spell (party-card click →
  // allyUid; the blind ally-picker and older flows → targetUid as a fallback).
  // Returns the present (not-left) member, or null when nothing valid was picked
  // → the caller falls back to its smart auto-pick, exactly like the AI does.
  // `opts.alive` excludes the dead/dying (e.g. you can't turn a corpse invisible);
  // heals/revives leave it off so they can reach a downed ally.
  _pickedAlly(payload, opts = {}) {
    const id = payload && (payload.allyUid || payload.targetUid);
    if (!id) return null;
    const a = this.present().find(x => x.playerId === id || x.uid === id);
    if (!a) return null;
    if (opts.alive && (a.dead || a.hp <= 0)) return null;
    return a;
  },
  /** v3.37.167: the living allies who would actually GAIN from a casting-stat buff (Eagle's / Fox's /
   *  Owl's, single or Mass) — primary casters of that stat who don't already wear it. Any other buff:
   *  the whole living party. The bot refuses a casting-stat buff nobody gains from. */
  _castModRecipients(ab) {
    const stat = ab && ab.buff && ab.buff.castStat;
    if (!stat) return this.livingParty();
    const prim = CAST_STAT_PRIMARY[stat] || [];
    const has = (a) => (a.buffApplied && a.buffApplied[ab.key]) || (a.runBuffApplied && a.runBuffApplied[ab.key]);
    return this.livingParty().filter(a => prim.includes(a.cls) && !has(a));
  },
  _buffTarget(m, ab, payload) {
    const allies = this.livingParty();
    // Explicit pick first: allyUid is the party-card selection; targetUid is kept
    // as a fallback (older payloads / blind flows). Invalid explicit picks were
    // already refused in _useAbility, so a hit here is a valid recipient.
    if (payload && (payload.allyUid || payload.targetUid)) {
      const t = allies.find(a => a.playerId === (payload.allyUid || payload.targetUid));
      if (t) return t;
    }
    const MARTIAL = ['fighter', 'barbarian', 'paladin', 'antipaladin', 'ranger', 'rogue', 'magus', 'cavalier', 'monk', 'inquisitor'];
    // A sticky buff WON'T stack — re-casting it on an ally who already has it is a
    // wasted slot/turn. So pick only from allies who DON'T have THIS buff yet; if
    // everyone already has it, fall back to the full list (the bot's buffFullyUp
    // gate, which calls this too, then sees the buff is up and skips the cast).
    const _eqK = (ab.key === 'stoneskin' || ab.key === 'stoneskincomm') ? ['stoneskin', 'stoneskincomm'] : [ab.key];   // v3.37.126: the two Stoneskins are ONE ward — DR 10 never stacks
    const has = (a) => _eqK.some(k => (a.buffApplied && a.buffApplied[k]) || (a.runBuffApplied && a.runBuffApplied[k]));   // v3.37.123: run-long buffs count too — never re-pick an ally already carrying the dungeon-long copy
    const eligible = allies.filter(a => !has(a));
    const pool = eligible.length ? eligible : allies;
    const acScore = (a) => this._acOf(a).ac + this._acBonus(a) - this._acPenalty(a);
    if (ab.key === 'shieldoffaith') {   // lowest-AC ally who'd actually GAIN deflection (ring/existing SoF < the spell)
      const def = (ab.buff && ab.buff.deflect) || 0;
      const gains = (a) => (Number(a.gear && a.gear.ring) || 0) < def && ((a.buffs && a.buffs.deflect) || 0) < def;
      const gainers = pool.filter(gains);
      return (gainers.length ? gainers : pool).slice().sort((a, b) => acScore(a) - acScore(b))[0] || m;
    }
    if (ab.key === 'bearsendurance') return pool.slice().sort((a, b) => (a.hp / a.maxHp) - (b.hp / b.maxHp))[0] || m;
    if (ab.key === 'catsgrace')      return pool.find(a => a.cls === 'ranger' || isSneakClass(a.cls)) || pool.find(a => MARTIAL.includes(a.cls)) || m;
    if (ab.key === 'bullsstrength')  return pool.find(a => MARTIAL.includes(a.cls) && a.playerId !== m.playerId) || pool.find(a => MARTIAL.includes(a.cls)) || m;
    if (ab.key === 'stoneskin')      return pool.filter(a => !a.dr).slice().sort((a, b) => a.hp - b.hp)[0] || pool.slice().sort((a, b) => a.hp - b.hp)[0] || m;   // least-HP ally without it
    if (ab.buff && ab.buff.castMod) { const rc = this._castModRecipients(ab); return rc.find(a => a.playerId !== m.playerId) || rc[0] || m; }   // v3.37.167: Eagle's/Fox's/Owl's go to a PRIMARY caster of that stat, never the fighter
    return m;
  },
  // ── STANCE TOGGLES (Power Attack / Deadly Aim) ──────────────────────────────
  // Both are FREE, no-cost stances that stay on until flipped off — including ACROSS
  // rooms (re-asserted silently by _resetAbilities). Shared helpers so the toggle,
  // the silent room re-apply, and the bot's high-AC "ease off" decision all run the
  // same math. on=true applies, on=false backs out exactly what was put on.
  _applyDeadlyAim(m, on, { silent, sound } = {}) {
    m.buffApplied = m.buffApplied || {};
    m.buffs = m.buffs || { toHit: 0, dmg: 0, bonusDice: 0, acPen: 0, save: 0, ac: 0, deflect: 0 };
    if (!on) {
      if (!m.buffApplied.deadlyaim) return;
      m.buffApplied.deadlyaim = false; m.aimOn = false;
      m.buffs.toHit += 2; m.buffs.dmg -= (m._aimBonus || 0); m._aimBonus = 0;
      if (!silent) { this._note(`🎯 ${m.nickname} eases off Deadly Aim — steadier, lighter shots for a surer hit.`, sound); this._echoToTable(sound); }
      return;
    }
    if (m.buffApplied.deadlyaim) return;
    const dmg = 2 + 2 * Math.floor(((m.level || 1) - 1) / 4);   // +2 at 1-4, +4 at 5-8, +6 at 9-12…
    m.buffApplied.deadlyaim = true; m.aimOn = true; m._aimBonus = dmg;
    m.buffs.toHit -= 2; m.buffs.dmg += dmg;
    if (!silent) { this._note(`🎯 ${m.nickname} sets Deadly Aim — −2 to hit, +${dmg} damage on every shot.`, sound); this._echoToTable(sound); }
  },
  _applyPowerAttack(m, on, { silent, sound } = {}) {
    m.buffApplied = m.buffApplied || {};
    m.buffs = m.buffs || { toHit: 0, dmg: 0, bonusDice: 0, acPen: 0, save: 0, ac: 0, deflect: 0 };
    if (!on) {   // back out exactly what we put on
      if (!m.buffApplied.powerattack) return;
      m.buffApplied.powerattack = false; m.paOn = false;
      m.buffs.toHit += (m._paPen || 0); m.buffs.dmg -= (m._paBonus || 0);
      m._paPen = 0; m._paBonus = 0;
      // Toggling OFF plays a distinct "shh" so a (blind) player can hear the
      // difference between turning it ON (rage grunt) and OFF.
      if (!silent) { this._note(`💥 ${m.nickname} eases off Power Attack — a measured guard for a surer hit.`, '/audio/shh.mp3'); this._echoToTable('/audio/shh.mp3'); }
      return;
    }
    if (m.buffApplied.powerattack) return;
    const w = weaponOf(m.gear, m.weaponKey);
    const pen = 1 + Math.floor(babFor(m.cls || 'fighter', m.level || 1) / 4);   // −1 per +4 BAB
    const bonus = Math.floor(pen * 2 * (w.cat === '2h' ? 1.5 : 1));             // +2 per −1, ×1.5 two-handed
    m.buffApplied.powerattack = true; m.paOn = true; m._paPen = pen; m._paBonus = bonus;
    m.buffs.toHit -= pen; m.buffs.dmg += bonus;
    if (!silent) { this._note(`💥 ${m.nickname} hauls into Power Attack — −${pen} to hit, +${bonus} damage on every blow.`, sound); this._echoToTable(sound); }
  },
  // FIGHT DEFENSIVELY — a stance toggle like Power Attack: −4 to all attacks (and
  // combat maneuvers, via buffs.toHit) for a +2 DODGE AC (+3 for the acrobatic
  // classes — monks etc. who'd have the Acrobatics ranks). The dodge bonus is real
  // (summed in _acBonus, dropped when flat-footed in _heroACs). m.fdOn re-asserts
  // the stance across rooms, exactly like paOn/aimOn.
  _applyFightDefensively(m, on, { silent, sound } = {}) {
    m.buffApplied = m.buffApplied || {};
    m.buffs = m.buffs || { toHit: 0, dmg: 0, bonusDice: 0, acPen: 0, save: 0, ac: 0, deflect: 0 };
    if (!on) {
      if (!m.buffApplied.fightdefensively) return;
      m.buffApplied.fightdefensively = false; m.fdOn = false;
      m.buffs.toHit += 4; m._fdAc = 0;
      if (!silent) { this._note(`🛡️ ${m.nickname} drops the defensive guard — back to full commitment.`, '/audio/shh.mp3'); this._echoToTable('/audio/shh.mp3'); }
      return;
    }
    if (m.buffApplied.fightdefensively) return;
    const dodge = ['monk', 'rogue', 'swashbuckler', 'ranger'].includes(m.cls) ? 3 : 2;   // PF1: +2, or +3 with 3 ranks of Acrobatics
    m.buffApplied.fightdefensively = true; m.fdOn = true; m._fdAc = dodge;
    m.buffs.toHit -= 4;
    if (!silent) { this._note(`🛡️ ${m.nickname} fights defensively — −4 to hit, +${dodge} dodge AC.`, sound); this._echoToTable(sound); }
  },
  // Re-apply one run-long buff's non-toHit/dmg payload (v3.37.123, Toby: "10 minute
  // per level buffs should last the whole dungeon"). Called at cast time and again by
  // _resetAbilities each room — the snapshot is plain data, so a buff keeps protecting
  // its wearer even after the caster leaves.
  _applyRunBuffSnap(who, snap) {
    if (!snap) return;
    who.buffs = who.buffs || { toHit: 0, dmg: 0, bonusDice: 0, acPen: 0, save: 0, ac: 0, deflect: 0 };
    who.buffs.ac += snap.ac || 0;
    who.buffs.deflect = Math.max(who.buffs.deflect || 0, snap.deflect || 0);
    who.buffs.save += snap.save || 0;
    who.buffs.dexMod = (who.buffs.dexMod || 0) + (snap.dexMod || 0);
    who.buffs.cmd = (who.buffs.cmd || 0) + (snap.cmd || 0);
    who.buffs.bonusDice += snap.bonusDice || 0;
    if (snap.tempHp) this._grantTempHp(who, snap.tempHp);
    if (snap.dr) who.dr = Math.max(who.dr || 0, snap.dr);
    if (snap.protectFire) who.protectFire = Math.max(who.protectFire || 0, snap.protectFire);
    if (snap.darkvision) who.darkvision = true;
    if (snap.fly) who.flying = true;
    if (snap.canHitFlyers) who.canHitFlyers = true;
    if (snap.seeInvis) who.seeInvis = true;
    if (snap.trueSeeing) who.trueSeeing = true;
    if (snap.displace) who.displaced = true;
    if (snap.mindBlank) who.mindBlank = true;   // Mind Blank (v3.37.124): immune to holds/fear/charms — see the enemyAI guards
    if (snap.foresight) who.foresight = true;   // Foresight (v3.37.124): never flat-footed — see the room-open assignment
    if (snap.fearWard) who.fearWard = true;     // Remove Fear (v3.37.155): Daunting Success finds no purchase; +4 on saves vs fear
  },
  _abBuff(m, ab, payload) {
    const sound = ab.sound || pick(SND.flesh);
    const lvl = m.level || 1;
    // A MANUAL Inspire Courage cast scales like the auto-aura (PF1 progression).
    if (ab.key === 'inspire' && ab.buff) { const b = this._inspireBonus(lvl); ab = { ...ab, buff: { ...ab.buff, toHit: b, dmg: b } }; }
    // Power Attack / Deadly Aim / Fight Defensively — stance toggles; shared helpers.
    if (ab.deadlyaim)        { this._applyDeadlyAim(m, !(m.buffApplied && m.buffApplied.deadlyaim), { sound }); return; }
    if (ab.powerattack)      { this._applyPowerAttack(m, !(m.buffApplied && m.buffApplied.powerattack), { sound }); return; }
    if (ab.fightdefensively) { this._applyFightDefensively(m, !(m.buffApplied && m.buffApplied.fightdefensively), { sound }); return; }
    // RAGE — scales like PF1e (Greater at 11, Mighty at 20) and pumps Con → HP.
    if (ab.key === 'rage') {
      m.buffApplied = m.buffApplied || {};
      if (m.buffApplied.rage) return;   // already raging this room
      m.buffApplied.rage = true;
      const mod = lvl >= 20 ? 4 : lvl >= 11 ? 3 : 2;   // +8/+6/+4 Str & Con → +4/+3/+2 mod
      m.buffs = m.buffs || { toHit: 0, dmg: 0, bonusDice: 0, acPen: 0, save: 0, ac: 0, deflect: 0 };
      m.buffs.toHit += mod;          // Strength to hit
      m.buffs.dmg   += mod + 1;      // Strength to damage (+1 for a two-hander)
      m.buffs.save  += mod;          // morale bonus to Will
      m.buffs.acPen += 2;            // −2 AC while raging
      const hp = mod * lvl;          // +Con mod per Hit Die
      this._grantTempHp(m, hp);
      const tier = lvl >= 20 ? 'MIGHTY ' : lvl >= 11 ? 'GREATER ' : '';
      this._note(`😤 ${m.nickname} flies into a ${tier}RAGE!`, sound);   // the numbers live on the buff chip — the bellow is enough (Josh 2026-07-04)
      this._echoToTable(sound);
      if (m.cls === 'bloodrager' && m._bloodRage) this._bloodrageOn(m);   // v3.37.188: a bloodrager's bloodline powers wake with the rage (ACG)
      return;
    }
    // Inspire Courage scales with BARD level, PF1-style: +1, rising to +2/+3/+4
    // at caster level 5 / 11 / 17. (`lvl` is the caster's level.)
    const inspMod = lvl >= 17 ? 4 : lvl >= 11 ? 3 : lvl >= 5 ? 2 : 1;
    const gmwMod = ab.gmwFlat || Math.min(5, Math.floor(lvl / 4));   // Greater Magic Weapon: +1 enhancement per 4 caster levels (max +5); Magic Weapon (v3.37.160): a flat +1
    const apply = (who) => {
      who.buffApplied = who.buffApplied || {};
      if (ab.sticky && who.buffApplied[ab.key]) return;   // already active this room — don't stack
      if (ab.stackGroup) { if (who['_' + ab.stackGroup]) return; who['_' + ab.stackGroup] = true; }   // v3.37.161: the four 8th-level auras share one slot
      if (ab.gmwFlat && who.runBuffApplied && (who.runBuffApplied.greatermagicweapon || who.runBuffApplied.greatermagicfang)) return;   // Magic Weapon (v3.37.160): an enhancement bonus never stacks with a greater one (PF1)
      if (ab.sticky) who.buffApplied[ab.key] = true;
      if (ab.persist) {   // Bless / Inspire / Magic Vestment / the 10-min-per-level tier: run-long, survives room resets
        who.runBuffApplied = who.runBuffApplied || {};
        if (who.runBuffApplied[ab.key]) return;   // already carried for the run — never double-stack
        const tH = ab.key === 'inspire' ? inspMod : ab.gmw ? gmwMod : ((ab.buff && ab.buff.toHit) || 0);
        const dG = ab.key === 'inspire' ? inspMod : ab.gmw ? gmwMod : ((ab.buff && ab.buff.dmg) || 0);
        who.runBuffs = who.runBuffs || { toHit: 0, dmg: 0 };
        who.runBuffs.toHit += tH;
        who.runBuffs.dmg   += dG;
        who.runBuffApplied[ab.key] = true;
        // v3.37.123: the REST of the payload (AC, saves, DR, wards, sight, flight)
        // used to be silently DROPPED here — Magic Vestment's +3 AC never actually
        // landed (a .120 regression). Snapshot it (caster-level pools frozen at cast
        // time) and apply now; _resetAbilities re-applies it every room.
        const _b = ab.buff || {};
        const snap = {
          toHit: tH, dmg: dG,   // v3.37.134: recorded so an enemy Dispel can REVERSE the run-long to-hit/damage it granted (see enemyAI ripRun)
          ac: _b.ac || 0, deflect: _b.deflect || 0, save: _b.save || 0, dexMod: _b.dexMod || 0,
          cmd: _b.cmd || 0, bonusDice: _b.bonusDice || 0,
          tempHp: _b.conHp ? _b.conHp * (who.level || 1) : 0,
          dr: ab.dr || 0, protectFire: ab.protectFire ? Math.min(120, 12 * (m.level || 1)) : 0,
          darkvision: !!ab.darkvision, fly: !!ab.fly, canHitFlyers: !!ab.canHitFlyers,
          seeInvis: !!ab.seeInvis, trueSeeing: !!ab.trueSeeing, displace: !!ab.displace,
          mindBlank: !!ab.mindBlank, foresight: !!ab.foresight,   // v3.37.124: Mind Blank / Foresight — run-long flags
          fearWard: !!ab.fearWard,   // v3.37.155: Remove Fear — run-long
        };
        who.runBuffPayloads = who.runBuffPayloads || {};
        who.runBuffPayloads[ab.key] = snap;
        this._applyRunBuffSnap(who, snap);
        return;
      }
      who.buffs = who.buffs || { toHit: 0, dmg: 0, bonusDice: 0, acPen: 0, save: 0, ac: 0, deflect: 0 };
      if (ab.key === 'divinepower' || ab.key === 'divinefavor') {
        // PF1 (v3.37.134/.135, Josh's rules-lawyering): Divine Favor is +1 LUCK to hit &
        // damage per 3 CL (max +3); Divine Power the same at max +6, plus temp HP = CL and
        // an extra full-attack swing that yields to Haste (_attackOffsets reads _dpSwing).
        // Both are LUCK bonuses — same type never stacks (RAW): one shared channel, the
        // bigger stands. Toby can veto in TOBY-QUESTIONS.md; until then the book rules.
        const luck = Math.min(ab.key === 'divinepower' ? 6 : 3, Math.max(1, Math.floor(lvl / 3)));
        const cur = who._luck || 0;
        if (luck > cur) { who.buffs.toHit += luck - cur; who.buffs.dmg += luck - cur; who._luck = luck; }
        else this._note(`⚖️ ${ab.name}'s +${luck} luck bonus doesn't stack with the +${cur} already up — the bigger one stands (PF1).`);
        if (ab.key === 'divinepower') { this._grantTempHp(who, lvl); who._dpSwing = true; }
        return;
      }
      who.buffs.toHit += ab.gmw ? gmwMod : ((ab.buff && ab.buff.toHit) || 0);   // Greater Magic Weapon scales the enhancement with caster level
      who.buffs.dmg += ab.gmw ? gmwMod : ((ab.buff && ab.buff.dmg) || 0);
      who.buffs.bonusDice += (ab.buff && ab.buff.bonusDice) || 0;
      who.buffs.acPen += (ab.buff && ab.buff.acPen) || 0;   // rage handled above; here magus Shield etc.
      who.buffs.ac += (ab.buff && ab.buff.ac) || 0;         // Shield / Cat's Grace: +AC armor/dodge bonus (sticky, stacks)
      // DEFLECTION bonus (Shield of Faith): does NOT stack with itself OR a Ring of
      // Protection — take the HIGHEST. The AC math (Dungeon._acBonus) adds only the
      // excess of this over the ring's deflection.
      who.buffs.deflect = Math.max(who.buffs.deflect || 0, (ab.buff && ab.buff.deflect) || 0);
      who.buffs.save += (ab.buff && ab.buff.save) || 0;
      who.buffs.cmd = (who.buffs.cmd || 0) + ((ab.buff && ab.buff.cmd) || 0);   // Righteous Might: Large size + Str — feeds _heroCMD vs grapples/trips/bull rushes
      who.buffs.dexMod = (who.buffs.dexMod || 0) + ((ab.buff && ab.buff.dexMod) || 0);   // Cat's Grace: +Dex modifier — feeds the reach-weapon AoO count (Combat Reflexes)
      if (ab.buff && ab.buff.conHp) this._grantTempHp(who, ab.buff.conHp * (who.level || 1));   // Bear's Endurance
      if (ab.buff && ab.buff.tempHp) this._grantTempHp(who, dRollN(ab.buff.tempHp, 8) + Math.min(10, lvl));   // Aid (v3.37.160): 1d8 + CL (max +10) temporary HP
      if (ab.buff && ab.buff.castMod && ({ cha: ['sorcerer', 'bard', 'oracle', 'paladin', 'antipaladin', 'bloodrager', 'summoner'], int: ['wizard', 'magus', 'alchemist', 'investigator', 'witch', 'arcanist', 'theurge'], wis: ['cleric', 'druid', 'ranger', 'inquisitor', 'shaman', 'warpriest', 'hunter', 'theurge'] }[ab.buff.castStat] || []).includes(who.cls)) who.buffs.castMod = (who.buffs.castMod || 0) + ab.buff.castMod;   // Eagle's/Fox's/Owl's (v3.37.160): +2 spell DC & spell attack for casters of THAT stat
      if (ab.dr) who.dr = Math.max(who.dr || 0, ab.dr);   // Stoneskin — DR vs physical blows
      if (ab.protectFire) who.protectFire = Math.min(120, 12 * (m.level || 1));   // PF1 Protection from Energy: an absorption pool — 12 per caster level, max 120
      if (ab.darkvision) who.darkvision = true;   // Darkvision (Communal): the party can target foes shrouded in magical darkness
      if (ab.fly) who.flying = true;                // Fly — grounded foes can't melee them
      if (ab.canHitFlyers) who.canHitFlyers = true; // Magus Fly/Overland Flight — can melee airborne foes
      if (ab.displace) who.displaced = true;        // Displacement — 50% incoming-miss (this room)
      if (ab.blink) who.blinking = true;            // Blink (v3.37.158) — 50% incoming-miss, 20% of your own attacks flicker away (this room)
      if (ab.fireShield) who.fireShield = { die: 6, bonus: who.level || 1 };   // Fire Shield — retaliate on melee hit
      if (ab.holySword) who._holySword = 2;                                     // Holy Sword — +2d6 HOLY vs evil/marked foes on every hit (v3.37.140)
      if (ab.elemBody) who.elemBody = true;         // Elemental Body — crit + CC immunity
      if (ab.trueSeeing) who.trueSeeing = true;     // True Seeing — pierce darkness/illusion/invisibility
      if (ab.seeInvis) who.seeInvis = true;         // See Invisibility — find/strike the INVISIBLE (but NOT mirror image / displacement)
      if (ab.spellResist) who.spellResist = Math.max(who.spellResist || 0, 12 + (m.level || 1));   // Spell Resistance (v3.37.155): SR 12 + CL vs enemy spells (this room)
      if (ab.deathWard) who.deathWard = true;       // Death Ward (v3.37.155): death magic and negative energy fail (this room)
      if (ab.globe) who.globeLvl = Math.max(who.globeLvl || 0, ab.globe);   // Globe of Invulnerability (v3.37.155): enemy spells of this level or lower cannot reach in (this room)
      // ── CRB batch 11 wards (v3.37.161) ──
      if (ab.blur) who.blurred = true;                 // Blur: 20% incoming-miss (this room)
      if (ab.entropic) who.entropic = true;            // Entropic Shield: enemy ranged attacks miss you 20%
      if (ab.protArrows) who.protArrows = Math.max(who.protArrows || 0, Math.min(100, 10 * lvl));   // Protection from Arrows: DR 10 vs ranged from a 10/CL pool (max 100)
      if (ab.sanctuary) who.sanctuary = true;          // Sanctuary: untargetable until you attack
      if (ab.trueStrike) who._trueStrike = true;       // True Strike: +20 on the next attack roll
      if (ab.keenEdge) who.keenEdge = true;            // Keen Edge: doubled threat range
      if (ab.blessWeapon) who.blessWeapon = true;      // Bless Weapon: crits vs evil auto-confirm
      if (ab.resistType) { who.energyResist = who.energyResist || {}; who.energyResist[ab.resistType] = Math.max(who.energyResist[ab.resistType] || 0, lvl >= 11 ? 30 : lvl >= 7 ? 20 : 10); }   // Resist Energy: 10/20/30 per hit by CL
      if (ab.wardType) { who.energyWard = who.energyWard || {}; who.energyWard[ab.wardType] = Math.max(who.energyWard[ab.wardType] || 0, Math.min(120, 12 * lvl)); }   // Protection from Energy: a 12/CL absorption pool (max 120)
      if (ab.shieldOther) who.shieldOtherBy = m.playerId;   // Shield Other: half of this ally's wounds land on the caster
      if (ab.spellTurning) who.spellTurning = Math.max(who.spellTurning || 0, 3);   // Spell Turning: the next 3 enemy spells aimed at you are turned aside
      if (ab.transform) who.transformed = true;        // Transformation: no spells this room (_useAbility gate)
      if (ab.antilife) who.antilife = true;            // Antilife Shell: living melee foes cannot close on you
    };
    if (ab.fearWard) {   // Remove Fear (v3.37.155): lifts fear-born shakenness now (Daunting Success is the only hero sickening), wards vs fear for the run
      let n = 0; for (const a of this.livingParty()) { apply(a); if (a.sickened > 0) { a.sickened = 0; n++; } }
      this._note(`${ab.icon} ${m.nickname} casts ${ab.name} — the party’s nerve is steel: ${n ? `${n} hero${n > 1 ? 's' : ''} shake off their fear, and ` : ''}Daunting Success and fear gazes find no purchase (+4 vs fear) for the rest of the dungeon.`, sound);
      this._echoToTable(sound); return;
    }
    if (ab.globe) {   // Globe of Invulnerability (v3.37.155): the whole party huddles inside
      for (const a of this.livingParty()) apply(a);
      this._note(`${ab.icon} ${m.nickname} raises ${ab.name} — a shimmering globe swallows the party; enemy spells of ${ab.globe === 3 ? '3rd' : '4th'} level or lower cannot reach inside this room.`, sound);
      this._echoToTable(sound); return;
    }
    if (ab.party) {
      for (const a of this.livingParty()) apply(a);
      // Prayer floods the WHOLE battlefield — allies up, enemies down (−1 to hit,
      // damage & saves for the room). See _monsterSwing / _enemySave.
      if (ab.enemyPenalty) for (const e of this.livingEnemies()) e.prayed = Math.max(e.prayed || 0, ab.enemyPenalty);
      const inspTag = ab.key === 'inspire' ? ` (+${inspMod} to hit & damage)` : ab.gmw ? ` (weapons +${gmwMod} to hit & damage)` : '';
      const _pw = (m.isBot || ab.enemyPenalty || ab.gmw || ab.key === 'inspire') ? [] : this._buffSays(ab, lvl);   // v3.37.183: a human's party ward says what it does
      if (_pw.length) this._note(`${ab.icon} ${m.nickname} casts ${ab.name} on the whole party — ${_pw.join('; ')}, ${ab.persist ? 'for the rest of the dungeon' : 'for the rest of the room'}.`, sound);
      else this._note(`${ab.icon} ${m.nickname} ${ab.enemyPenalty ? `intones ${ab.name} — allies blessed, enemies cursed across the field` : ab.gmw ? `blesses the party's weapons with ${ab.name}` : `strikes up ${ab.name} — the party is emboldened`}${inspTag}!`, sound);
    }
    else if (ab.target === 'ally') { const t = this._buffTarget(m, ab, payload); apply(t); this._note(`${ab.icon} ${m.nickname} casts ${ab.name} on ${t.nickname}.`, sound); }
    // Elemental Body SPEAKS its protections (v3.37.86 — Josh, run dapper-moose: cast it
    // twice, heard only "uses Elemental Body!" and had no idea what it granted).
    else if (ab.elemBody) { apply(m); this._note(`${ab.icon} ${m.nickname} becomes a being of raw element — IMMUNE to critical hits, paralysis and hold, stun, sickening and blinding for the rest of the room!`, sound); }
    else {   // v3.37.166 (Josh, Bloodline Surge: 'I cannot aim it… it just does something'): a SELF buff says what it did and that it is self-only
      apply(m);
      const _b = ab.buff || {}, _bw = [];
      if (_b.toHit) _bw.push(`${_b.toHit > 0 ? '+' : ''}${_b.toHit} to hit`); if (_b.dmg) _bw.push(`${_b.dmg > 0 ? '+' : ''}${_b.dmg} damage`); if (_b.ac) _bw.push(`${_b.ac > 0 ? '+' : ''}${_b.ac} AC`); if (_b.acPen) _bw.push(`−${_b.acPen} AC`); if (_b.save) _bw.push(`${_b.save > 0 ? '+' : ''}${_b.save} on saves`); if (_b.conHp) _bw.push(`+${_b.conHp * lvl} temporary HP`);
      const _fw = m.isBot ? [] : this._buffSays(ab, lvl);   // v3.37.183: Spell Turning, Displacement, Fire Shield… say what they do
      this._note(`${ab.icon} ${m.nickname} uses ${ab.name}${_bw.length ? ` — ${_bw.concat(_fw).join(', ')}, on yourself only, for the rest of the room.` : _fw.length ? ` — ${_fw.join('; ')}${ab.trueStrike ? '' : ab.persist ? ', for the rest of the dungeon' : ', for the rest of the room'}.` : '!'}`, sound);
    }
    this._echoToTable(sound);
  },
  // Taunt (barbarian): a roaring challenge — every enemy makes a Will save or is
  // COMPELLED to attack the barbarian on its next turn (see _enemyAct), pulling
  // fire off the rest of the party. Once per room.
  _abTaunt(m, ab) {
    const dc = 10 + Math.floor((m.level || 1) / 2) + ABILITY_MOD;   // martial intimidation DC
    // Per-character taunt voice: Farrus (the Butcher, Farrah's grandpa ghost)
    // roars by summoning grandpa. Tokala + other barbarians keep the predator
    // yell (ab.sound); goblin barbarians use their own yell via _enemyTaunt.
    const TAUNT_VOICE = { 'farrus richton': '/audio/farrah_summon_grandpa_short.mp3' };   // shorter recording (new URL dodges the 1h browser cache on the old file)
    const sound = TAUNT_VOICE[(m.playerId || '').toLowerCase()] || (ab.sounds ? pick(ab.sounds) : ab.sound);
    // Counts-only result (Josh 2026-07-04: "group them like other multi-target
    // spells" — nobody needs every enemy's save read out one by one).
    let pulled = 0, shrugged = 0;
    for (const e of this.livingEnemies()) {
      const sv = this._saveVs(this._enemySave(e, ab.save || 'will'), dc);
      if (!sv.saved) { e.taunted = m.playerId; pulled++; } else shrugged++;
    }
    this._note(`${ab.icon} ${m.nickname} bellows a furious challenge [Will DC ${dc}] — 📢 ${pulled} enraged and coming for ${m.nickname}${shrugged ? `, ${shrugged} shrug${shrugged === 1 ? 's' : ''} it off` : ''}.`, sound);
    this._echoToTable(sound);
  },
  // Smite Evil — your strikes smite evil foes this room.
  _abSmite(m, ab) {
    // v3.37.139 (Josh: 'antipal also get smite good... should function opposite of
    // smite evil'): ab.smiteGood flips the polarity — extra fury vs GOOD foes only.
    if (ab.smiteGood) m.smiteGoodActive = true; else m.smiteActive = true;
    const sound = ab.sound || pick(SND.flesh);
    this._note(ab.smiteGood
      ? `${ab.icon} ${m.nickname} calls a SMITE GOOD — unholy fury against the righteous this room!`
      : `${ab.icon} ${m.nickname} calls a Smite — righteous fury against evil this room!`, sound);
    this._echoToTable(sound);
  },
  // Detect Evil (paladin) — HONEST since v3.37.89 (Josh, run jumbled-pebble:
  // "surely not everything I face is evil? cause it all detects as evil"). It used
  // to mark EVERY foe smite-able, neutral machines and good celestials included —
  // which both lied as information and contradicted the Heavenly Host's design
  // ("hero Smite Evil finds no purchase"). Now it marks only foes that ARE evil,
  // and the readout says how many are NOT — real intel, especially by ear.
  // v3.37.113 (Josh, by ear: "ARE ALL VAMPIRES CONSIDERED CONSTRUCTS?" — the old
  // one-size refusal said "undead and constructs have no mind to..." and the
  // word he caught was "constructs"; Tobias: "vampires are undead, not
  // constructs"): the refusal now names the foe's ACTUAL nature, so a blind
  // player learns the right category. PF1 RAW is unchanged — undead ARE immune
  // to mind-affecting effects (a vampire keeps its cunning, but its mind is
  // undead and beyond charms, commands, and Hold Person's grip).
  _mindImmuneWhy(e) {
    if (e && e.type === 'construct') return `it is a CONSTRUCT — a mindless machine, nothing in there to reach`;
    if (e && e.type === 'undead') return `it is UNDEAD — the mind behind those eyes is dead, beyond charms and commands`;
    return `it has no mind to reach`;
  },
  _abDetectEvil(m, ab) {
    const foes = this.livingEnemies();
    if (ab.detectGood) {   // the antipaladin mirror (v3.37.139) — same honest scan, opposite polarity
      let good = 0, dull = 0;
      for (const e of foes) { e._dgScanned = true; if (e.good) { e.markedGood = true; good++; } else dull++; }
      const snd2 = ab.sound || '/audio/into_the_light.mp3';
      this._note(`${ab.icon || '🎯'} ${m.nickname} calls DETECT GOOD — ${good} foe${good === 1 ? '' : 's'} RADIATE${good === 1 ? 'S' : ''} good and ${good === 1 ? 'is' : 'are'} MARKED for Smite Good${dull ? `; ${dull} do${dull === 1 ? 'es' : ''} NOT (no purchase for your smite there)` : ''}!`, snd2);
      this._echoToTable(snd2);
      return;
    }
    let evil = 0, clean = 0;
    // Every foe gets stamped SCANNED — evil or not (v3.37.106, run clever-mirror:
    // bot Gabriel re-cast this every round of a clean room because non-evil foes
    // never recorded that they'd already been read). New arrivals scan fresh.
    for (const e of foes) { e._devScanned = true; if (e.evil) { e.markedEvil = true; evil++; } else clean++; }
    const sound = ab.sound || '/audio/into_the_light.mp3';
    this._note(`${ab.icon || '🎯'} ${m.nickname} calls DETECT EVIL — ${evil} foe${evil === 1 ? '' : 's'} RADIATE${evil === 1 ? 'S' : ''} evil and ${evil === 1 ? 'is' : 'are'} MARKED for Smite${clean ? `; ${clean} do${clean === 1 ? 'es' : ''} NOT (no purchase for your smite there)` : ''}!`, sound);
    this._echoToTable(sound);
  },
  // ── DOMAIN granted powers (DOMAINS-DESIGN.md §2) ───────────────────────────
  // Pool-limited actives (3+Wis/room via the normal room-uses pipeline). The
  // attack riders (_domStrike/_domSmite/_domBleed) are consumed by _swingVsAC /
  // _playerAttack on the hero's next attack action; the ward ticks down at the
  // hero's turn start; Good Fortune spends itself on the next missed swing.
  _abDomStrike(m, ab) {
    m._domStrike = Math.max(1, Math.floor((m.level || 1) / 2));
    this._note(`💪 ${m.nickname} SURGES with the Strength domain — +${m._domStrike} to hit and damage on their next attack!`, ab.sound);
    this._echoToTable(ab.sound); this._broadcast();
  },
  _abDomSmite(m, ab) {
    m._domSmite = m.level || 1;
    this._note(`⚔️ ${m.nickname} rouses BATTLE RAGE (War domain) — +${m._domSmite} damage on their next attack!`, ab.sound);
    this._echoToTable(ab.sound); this._broadcast();
  },
  _abDomFortune(m, ab) {
    m._domFortune = true;
    this._note(`🍀 ${m.nickname} courts GOOD FORTUNE (Luck domain) — their next missed attack will be rerolled.`, ab.sound);
    this._echoToTable(ab.sound); this._broadcast();
  },
  _abDomWard(m, ab, payload) {
    const t = (payload && payload.allyUid && this.member(payload.allyUid)) || m;
    t._domWardRounds = 3;
    this._note(`🛡️ ${m.nickname} lays a RESISTANT TOUCH (Protection domain) on ${t === m ? 'themself' : t.nickname} — +2 on all saves for 3 rounds.`, ab.sound);
    this._echoToTable(ab.sound); this._broadcast();
  },
  _abDomBleed(m, ab) {
    m._domBleed = true;
    this._note(`💀 ${m.nickname}'s hand darkens (Death domain) — their next hit will open a BLEEDING wound (1d6/round).`, ab.sound);
    this._echoToTable(ab.sound); this._broadcast();
  },
  // Trip: an ATTACK ROLL (no damage). On a hit the foe is knocked prone, LOSES
  // its turn, and you get an immediate free attack (prone = +4 for all to hit).
  // PF1 trip restrictions for a (Medium) hero tripping `e`. Returns a reason string
  // when the trip is IMPOSSIBLE, else null. Separately, _tripDefBonus is the foe's
  // extra trip defense: +4 per leg beyond two (a quadruped wolf is harder to sweep;
  // an 8-legged spider nearly impossible) + the PF1 special size modifier (+1 Large,
  // +2 Huge) for foes bigger than the tripper.
  _tripBlocked(e) {
    if (e.noTrip || (e.legs != null && e.legs === 0)) return `${e.name} has no legs to sweep`;
    if (e.flying) return `${e.name} is airborne, immune to prone`;
    if ((SIZE_RANK[e.size] || 0) > 1) return `${e.name} is ${SIZE_NAME[e.size] || 'too large'} — more than one size bigger than you`;   // PF1: can trip up to ONE size larger
    return null;
  },
  _tripDefBonus(e) {
    const legs = (e.legs != null ? e.legs : 2);
    return Math.max(0, (legs - 2)) * 4 + Math.max(0, SIZE_RANK[e.size] || 0);
  },
  _abTrip(m, payload) {
    const e = this._oneEnemy(payload); if (!e) return;
    const blocked = this._tripBlocked(e);
    if (blocked) { this._note(`${m.nickname} can't trip ${e.name} — ${blocked}.`); return this._echoToTable(); }
    m.weapon = weaponOf(m.gear, m.weaponKey);
    const tripDef = this._tripDefBonus(e);
    const a = this._attackRoll(m, e, tripDef);   // extra legs + size raise the bar (PF1 CMD vs trip)
    const defTag = tripDef > 0 ? ` (+${tripDef} ${e.legs > 2 ? `${e.legs}-legged ` : ''}${(SIZE_RANK[e.size] || 0) > 0 ? SIZE_NAME[e.size] + ' ' : ''}stability)` : '';
    if (!a.hit) { this._note(`🦵 ${m.nickname} tries to trip ${e.name} but it keeps its footing${defTag}. [d20 ${a.roll} ${this._fmtBonus(a.toHit)} = ${a.total} vs ${this._enemyAC(e) + tripDef}]`, a.weapon.isDagger ? SND.whiffDagger : pick(SND.whiffSword)); return this._echoToTable(); }
    e.prone = true; e.loseTurn = true;
    this._note(`🦵 ${m.nickname} TRIPS ${e.name} prone${defTag} — it loses its turn! Free attack!`);
    const r = this._swingVsAC(m, this._enemyAC(e), e);   // prone (−4 AC) folded into _enemyAC
    if (r.hit) { this._dmgE(e, r.damage); this._note(`⚔️ free hit on ${e.name} for ${r.damage}${r.drTag || ''}.${this._afterEnemyHit(e)}`, r.sound); if (e.hp <= 0) this._tryBanter(m, 'down', { enemy: e.name }); }
    else this._note(`⚔️ the free hit misses. ${this._atkStr(r)}`, r.sound);
    this._echoToTable(r.sound);
  },
  // Disarm (swashbuckler): an opposed maneuver (the duelist's combat roll vs the
  // foe's CMD). On a success the foe loses its next turn scrambling for its weapon
  // and the swashbuckler lands a free strike.
  _abDisarm(m, payload) {
    const e = this._oneEnemy(payload); if (!e) return;
    if (fightsNatural(e)) { this._note(`🌀 ${m.nickname} can't disarm ${e.name} — it fights with natural weapons (claws, fangs, fists); nothing to knock away.`); return this._echoToTable(); }
    m.weapon = weaponOf(m.gear, m.weaponKey);
    const cmb = dRoll(20) + babFor(m.cls || 'swashbuckler', m.level || 1) + ABILITY_MOD + ((m.buffs && m.buffs.toHit) || 0) + this._hasteMod(m);
    const cmd = 10 + (e.toHit || 0);   // rough CMD from the foe's offense (scales with CR via toHit)
    if (cmb < cmd) { this._note(`🌀 ${m.nickname} lunges to disarm ${e.name}, but it keeps its grip. [${cmb} vs CMD ${cmd}]`, pick(SND.whiffSword)); return this._echoToTable(); }
    e.loseTurn = true;
    this._note(`🌀 ${m.nickname} DISARMS ${e.name}! [${cmb} vs CMD ${cmd}] — it scrambles for its weapon (loses its next turn) — free strike!`);
    const r = this._swingVsAC(m, this._enemyAC(e), e);
    if (r.hit) { this._dmgE(e, r.damage); this._note(`🗡️ ${m.nickname} skewers the off-balance ${e.name} for ${r.damage}${r.drTag || ''}.${this._afterEnemyHit(e)}`, r.sound); if (e.hp <= 0) this._tryBanter(m, 'down', { enemy: e.name }); }
    else this._note(`🗡️ the follow-up misses ${e.name}. ${this._atkStr(r)}`, r.sound);
    this._echoToTable(r.sound);
  },
  // ── PF1 COMBAT MANEUVERS (shared math) ──────────────────────────────────────
  // CMB = d20 + BAB + STR mod + the same situational hit mods a swing gets (buffs
  // incl. Power Attack / Fight Defensively penalties, Haste). Real STR from the
  // individualized build, falling back to the legacy +4 when a member has no mods.
  // HOMERULE: a maneuver may be powered by DEX instead of STR when DEX is higher —
  // so nimble, low-STR heroes (rogues, swashbucklers, monks) are just as good at
  // combat maneuvers as bruisers. Used for the STR term of CMB.
  _mnvMod(m) {
    const str = (m.mods && m.mods.str != null) ? m.mods.str : ABILITY_MOD;
    const dex = (m.mods && m.mods.dex != null) ? m.mods.dex : 0;
    return Math.max(str, dex);
  },
  // ── TEAMWORK FEATS (v3.37.91) — live-check + computed bonuses. Kept in this
  // mixin so Dungeon.js stays under its line ratchet; everything calls them via
  // `this`. Pairing rule: a feat is live only while ANOTHER living hero also has
  // it — except inquisitors (Solo Tactics, PF1 RAW: works alone).
  _twkActive(m, key) {
    if (!m) return false;
    // TACTICIAN SHARE (v3.37.92): while the sharing cavalier stands, the shared
    // feat is live for EVERYONE — allies count as having it, pairing satisfied.
    const sh = this._twkShare;
    if (sh && sh.key === key && this.party && this.livingParty().some(p => p.playerId === sh.by)) return true;
    // INITIATIVE-TIMING RULE (Tobias 2026-07-27): a feat that matters at the DOOR
    // (initiative / flat-footed) can't wait for a Tactician cast — the roll already
    // happened. A cavalier who HAS such a feat counts as sharing it ALWAYS. Today
    // that's Lookout; add future init-feats here.
    if (key === 'lookout' && this.party && this.livingParty().some(p => p.cls === 'cavalier' && teamworkGrants('cavalier', p.level).has('lookout'))) return true;
    if (!teamworkGrants(m.cls, m.level).has(key)) return false;
    if (m.cls === 'inquisitor') return true;   // Solo Tactics
    if (!this.party) return false;   // bare test fakes / no roster yet — nobody to pair with
    return this.livingParty().some(p => p !== m && p.playerId !== m.playerId && teamworkGrants(p.cls, p.level).has(key));
  },
  // SHAKE IT OFF: +1 on all saves per OTHER living ally who also has it (cap +3).
  _shakeItOff(m) {
    // v3.37.94: route through _twkActive, not raw grants — a Tactician-SHARED
    // Shake It Off read as "active" everywhere but paid +0 (the sharee never
    // earns the feat by class). Now the share counts, and so does inquisitor
    // Solo Tactics; the natural-grant pairing math is unchanged.
    if (!this._twkActive(m, 'shakeitoff')) return 0;
    const n = this.livingParty().filter(p => p.playerId !== m.playerId && this._twkActive(p, 'shakeitoff')).length;
    return Math.min(3, n);
  },
  _heroCMB(m) {
    return dRoll(20) + babFor(m.cls || 'fighter', m.level || 1) + (this._twkActive(m, 'coordman') ? 2 : 0)   // COORDINATED MANEUVERS (teamwork, v3.37.91): grapples, trips, disarms AND breaking free
         + this._mnvMod(m)                            // DEX-or-STR (homerule)
         + ((m.buffs && m.buffs.toHit) || 0) + this._hasteMod(m);
  },
  // A hero's CMD (10 + BAB + STR + DEX) — what a grappled foe rolls against to slip
  // free. RAW already sums both stats, so a high-DEX hero already defends well.
  _heroCMD(m) {
    return 10 + babFor(m.cls || 'fighter', m.level || 1)
         + ((m.mods && m.mods.str != null) ? m.mods.str : ABILITY_MOD)
         + ((m.mods && m.mods.dex != null) ? m.mods.dex : 0)
         + ((m.buffs && m.buffs.cmd) || 0);   // size/Str buffs (Righteous Might, v3.37.121) — a giant is harder to tackle
  },
  // A foe's CMD vs a maneuver: its offense (toHit ≈ BAB+STR) over 10, plus, for
  // moves that try to upend/move/seize it, stability from extra legs + big size.
  _enemyCMD(e, stability) { return 10 + (e.toHit || 0) + (stability ? this._tripDefBonus(e) : 0); },
  // Bull Rush (STR maneuver): shove the foe back. On a success it's driven out of
  // reach and loses its next turn recovering ground; a hard shove (≥5 over its CMD)
  // slams it prone. No free attack — you've pushed it AWAY, not set it up.
  _abBullRush(m, payload) {
    const e = this._oneEnemy(payload); if (!e) return;
    m.weapon = weaponOf(m.gear, m.weaponKey);
    const cmb = this._heroCMB(m), cmd = this._enemyCMD(e, true);
    if (cmb < cmd) { this._note(`💪 ${m.nickname} throws a shoulder into ${e.name}, but it holds its ground. [CMB ${cmb} vs CMD ${cmd}]`, pick(SND.whiffSword)); return this._echoToTable(); }
    e.loseTurn = true;
    const hard = cmb - cmd >= 5;
    if (hard) e.prone = true;
    this._note(`💪 ${m.nickname} BULL RUSHES ${e.name}${hard ? ' — a brutal shove that SLAMS it prone' : ''} — driven back, it loses its turn closing the distance! [CMB ${cmb} vs CMD ${cmd}]`, '/audio/spell_revive.mp3');
    this._echoToTable('/audio/spell_revive.mp3');
  },
  // Grapple — PF1's two tiers (v3.37.185, Toby: 'use the book's rules for grapple'; it was
  // one tier: any grab = helpless, plus a free strike that is not in the book).
  //   GRAB   your CMB vs its CMD. It is GRAPPLED: −2 on its attacks, −2 AC, it cannot leave
  //          you, and on its turn it fights you or tries to break out (_grappledTurn). The
  //          grab itself deals no damage.
  //   RENEW  the hold lasts ONE of its turns. Grapple the SAME foe on your next turn — the
  //          book's maintain check, +5 — and a success PINS it (it can only struggle, −6 AC);
  //          on a foe already pinned a success deals your weapon damage with no attack roll.
  //          A failed renewal breaks the hold; doing anything else lets it lapse.
  //   While you hold a foe you are in the clinch as well: −2 AC (_acPenalty).
  _holdingFoe(m) { return !!m && (this.enemies || []).some(e => e.hp > 0 && e.grappled && e.grappledBy === m.playerId); },
  _abGrapple(m, payload) {
    const e = this._oneEnemy(payload); if (!e) return;
    if (e.incorporeal) { this._note(`🤼 ${m.nickname} can't grapple ${e.name} — it's incorporeal, hands pass right through.`); return this._echoToTable(); }
    const mine = !!e.grappled && e.grappledBy === m.playerId;
    if (e.grappled && !mine) {
      const by = e.grappledBy === 'tentacles' ? 'the black tentacles' : ((this.member(e.grappledBy) || {}).nickname || 'someone else');
      this._note(`🤼 ${e.name} is already held by ${by} — there is no second grip to take.`); return this._echoToTable();
    }
    m.weapon = weaponOf(m.gear, m.weaponKey);
    const cmb = this._heroCMB(m) + (mine ? 5 : 0), cmd = this._enemyCMD(e, true);
    const tag = `[CMB ${cmb}${mine ? ' (+5 to keep a hold)' : ''} vs CMD ${cmd}]`;
    if (cmb < cmd) {
      if (mine) { e.grappled = false; e.pinned = false; e.grappledBy = null; e.grappleRounds = 0; this._note(`🤼 ${m.nickname} fights to keep hold of ${e.name} — and LOSES it. It breaks loose. ${tag}`, pick(SND.whiffSword)); }
      else this._note(`🤼 ${m.nickname} grabs at ${e.name}, but it twists out of the hold. ${tag}`, pick(SND.whiffSword));
      return this._echoToTable();
    }
    const snd = '/audio/spell_revive.mp3';
    if (!mine) {
      e.grappled = true; e.pinned = false; e.grappledBy = m.playerId; e.grappleRounds = 1;
      this._note(`🤼 ${m.nickname} GRAPPLES ${e.name} — it is held: −2 to its attacks, −2 to its AC, and it cannot get away from ${m.nickname}. Grapple it again next turn to PIN it; otherwise the hold ends. ${tag}`, snd);
      return this._echoToTable(snd);
    }
    e.grappleRounds = 1;
    if (!e.pinned) {
      e.pinned = true;
      this._note(`🤼 ${m.nickname} PINS ${e.name} — helpless: it can only struggle, and it is −6 AC to everyone. Grapple again next turn to crush it. ${tag}`, snd);
      return this._echoToTable(snd);
    }
    let r = null;
    for (let i = 0; i < 8; i++) { r = this._swingVsAC(m, -99, e); if (r.hit) break; }   // PF1: a maintained grapple deals the damage — no attack roll
    if (r && r.hit) {
      this._dmgE(e, r.damage);
      this._note(`🤼 ${m.nickname} keeps ${e.name} pinned and CRUSHES it for ${r.damage}${r.drTag || ''}.${this._afterEnemyHit(e)} ${tag}`, r.sound || snd);
      if (e.hp <= 0) this._tryBanter(m, 'down', { enemy: e.name });
      return this._echoToTable(r.sound || snd);
    }
    this._note(`🤼 ${m.nickname} keeps ${e.name} pinned. ${tag}`, snd);
    this._echoToTable(snd);
  },
  // Spiritual Weapon (cleric): conjure a force-blade over a chosen foe. It strikes
  // that foe on EACH of the cleric's turns — see _spiritWeaponStrike, fired from
  // _advanceToActor — so the cleric can do other things while it fights on. Lasts
  // 1 round per caster level (PF1 RAW, v3.37.119), swinging the moment it's summoned.
  // A divine caster's SPIRITUAL WEAPON takes the shape of their GOD's favored
  // weapon: Besmara's rapier (Rhyarca), Sarenrae's scimitar (Elfrip), Brigh's
  // multitool (Dinvaya — closest staple: battleaxe), Vesorianna's lash (whip).
  // Everyone else conjures a force-copy of their own weapon, as before.
  _spiritWeaponKey(m) {
    const BY_CHAR = { rhyarca: 'rapier', elfrip: 'scimitar', dinvaya: 'battleaxe', vesorianna: 'whip' };
    return BY_CHAR[(m.playerId || '').toLowerCase()] || m.weaponKey;
  },
  _abSpiritWeapon(m, ab, payload) {
    const e = this._oneEnemy(payload); if (!e) return;
    const rounds = Math.max(1, (m.level || 1));   // v3.37.119: 1 round per CASTER LEVEL - PF1 RAW (was a half-level house nerf; Josh caught it at cleric 2: 'went one round and disappeared')
    m.spiritWeapon = { targetUid: e.uid, rounds, bonusHit: (ab.spiritBonus && ab.spiritBonus.hit) || 0, bonusDmg: (ab.spiritBonus && ab.spiritBonus.dmg) || 0, label: ab.spiritBonus ? ab.name : null };   // Mage's Sword (v3.37.162) rides the spirit engine with its own edge
    const shape = weaponOf({}, this._spiritWeaponKey(m)).name.replace(/^Masterwork /, '');
    this._note(`🗡️✨ ${m.nickname} conjures a SPIRITUAL ${shape.toUpperCase()} over ${e.name} — it will strike on every turn for ${rounds} rounds!`, ab.sound || '/audio/spell_holy_smite.mp3');
    this._echoToTable(ab.sound || '/audio/spell_holy_smite.mp3');
    this._spiritWeaponStrike(m);   // it lashes out the instant it appears
  },
  // SPIRITUAL ALLY (APG, v3.37.136 — Toby: 'it should be an angel of some type',
  // and both spirit spells may fight side by side). An angel with a blazing
  // longsword; same engine as the weapon — one round per caster level, rides the
  // caster's buffs (Toby's home rule; _spiritStrike uses _swingVsAC), retargets.
  _abSpiritAlly(m, ab, payload) {
    const e = this._oneEnemy(payload); if (!e) return;
    const rounds = Math.max(1, (m.level || 1));
    m.spiritAlly = { targetUid: e.uid, rounds };
    this._note(`👼 A guardian ANGEL descends at ${m.nickname}'s call, blazing longsword over ${e.name} — it will strike on every turn for ${rounds} rounds!`, ab.sound || '/audio/spell_holy_smite.mp3');
    this._echoToTable(ab.sound || '/audio/spell_holy_smite.mp3');
    this._spiritStrike(m, 'spiritAlly');
  },
  // One round of the spiritual weapon's attacks. It uses the cleric's weapon and
  // ALL their combat math (buffs, feats, Prayer/Bless/Divine Favor) via _swingVsAC,
  // and gets an extra swing while the cleric is Hasted. Re-targets if its foe dies,
  // so the blade keeps fighting until its duration runs out.
  // When a spiritual weapon outlives its target it re-acquires (Tobias). It's a
  // FORCE blade — no reach problem — so it PREFERS airborne foes the party's melee
  // can't touch, then the MOST DANGEROUS of those (boss > caster > CR/threat),
  // rather than mopping up the weakest. Falls back to the deadliest grounded foe
  // when nothing's flying.
  _spiritTarget(m) {
    // Toby (2026-08-30): a spirit hunts with its CASTER'S senses — it can only
    // acquire what the caster can perceive (magical darkness needs Darkvision or
    // True Seeing; invisibility needs See Invisibility or True Seeing). Preference:
    // the caster's CURRENT target first, then foes the caster can't reach (flyers
    // — a force blade has no reach problem), then the biggest visible threat.
    const sees = (e) => !(e.darkened > 0 && !(m && (m.darkvision || m.trueSeeing))) && !(e.invisible && !(m && (m.seeInvis || m.trueSeeing)));
    const foes = this._targetableEnemies().filter(sees);   // never re-acquire onto a summoned ally
    if (!foes.length) return null;
    const cur = m && m._lastAtkTarget ? foes.find(e => e.uid === m._lastAtkTarget) : null;
    if (cur) return cur;
    const flyers = foes.filter(e => e.flying);
    const pool = flyers.length ? flyers : foes;
    const threat = (e) => (e.boss ? 100 : 0)
      + ((e.arcane || e.healer || e.caster || e.spellstrike) ? 30 : 0)
      + (crToNum(e.cr) || 0) * 4 + (e.toHit || 0);
    return pool.slice().sort((a, b) => threat(b) - threat(a))[0];
  },
  _spiritWeaponStrike(m) { this._spiritStrike(m, 'spiritWeapon'); },   // kept as the PGM-facing name (its turn loop calls this)
  // One spirit's round — shared by Spiritual Weapon and Spiritual Ally (v3.37.136).
  _spiritStrike(m, field) {
    const ally = field === 'spiritAlly';
    const sw = m[field]; if (!sw) return;
    const label = ally ? 'Spiritual Ally' : 'Spiritual Weapon', tag = ally ? '👼' : '🗡️✨';
    sw.rounds -= 1;
    let e = this.enemies.find(x => x.uid === sw.targetUid && x.hp > 0);
    if (!e) {
      e = this._spiritTarget(m);
      if (e) { sw.targetUid = e.uid; this._note(`${tag} ${m.nickname}'s ${label} seeks a new mark — ${e.name}${e.flying ? ' on the wing' : ''}!`, null, { turnStart: true }); }
    }
    if (e) {
      m.weapon = weaponOf(ally ? {} : m.gear, ally ? 'longsword' : this._spiritWeaponKey(m));   // the god's weapon rides the caster's enhancement; the angel bears its own blade
      const swings = 1 + (m.hasted > 0 ? 1 : 0);   // benefits from Haste — an extra strike
      const snd = '/audio/spell_holy_smite.mp3';    // its own ringing note
      const parts = [];
      for (let i = 0; i < swings && e.hp > 0; i++) {
        const r = this._swingVsAC(m, this._enemyAC(e), e, sw.bonusHit || 0);   // the caster's full math — Toby's home rule: active buffs (Divine Favor, Prayer) ride BOTH spirit spells; Mage's Sword adds its edge (v3.37.162)
        if (r.hit) { const _d = r.damage + (sw.bonusDmg || 0); this._dmgE(e, _d); parts.push(`${r.crit ? 'CRIT ' : ''}${_d}`); }
        else parts.push('miss');
      }
      this._note(`${tag} ${m.nickname}'s ${label} strikes ${e.name} — ${parts.join(', ')}.${this._afterEnemyHit(e)} (${sw.rounds} rd left)`, null, { turnStart: true });   // turnStart + own sfx channel (v3.37.145) — see _stormStrike
      this._emitChainSfx([snd]);
      if (e.hp <= 0) this._tryBanter(m, 'down', { enemy: e.name });
    }
    if (sw.rounds <= 0) { m[field] = null; this._note(ally ? `👼 ${m.nickname}'s guardian angel bows and ascends in a column of light.` : `🗡️✨ ${m.nickname}'s Spiritual Weapon dissolves into motes of light.`, null, { turnStart: true }); }
    this._broadcast();
  },
  // Cleave: hit the target; then swing at a second foe (−2). A barbarian's
  // cleave (ab.acPen) also drops their guard −2 AC until their next turn.
  _abCleave(m, ab, payload) {
    const e = this._oneEnemy(payload); if (!e) return;
    this._cleaveSweep(m, e, { followThrough: true, acPen: ab && ab.acPen });
  },
  // A random living foe not already struck this sweep (chain cleaves jump around).
  _randomLivingFoe(exclude) {
    const pool = this.livingEnemies().filter(x => !exclude.has(x.uid) && !x.summoned);   // never chain onto a summoned ally
    return pool.length ? pool[Math.floor(Math.random() * pool.length)] : null;
  },
  // Play ONE report for the whole cleave sweep — a chain shouldn't machine-gun a
  // sound per swing (too noisy). The notes carry no log sound, so this is the
  // single sound the dungeon (clear) and the table (muffled echo) hear.
  _emitChainSfx(sounds) {
    const snd = sounds.find(Boolean);
    if (!snd || !this.io) return;
    try {
      this.io.to(this.roomName()).emit('dungeon:sfx', { sound: snd });
      this.io.to(`table:${this.tableId}`).emit('dungeon:echo', { sound: snd });
    } catch (_) {}
  },
  // Cleave / Great Cleave sweep — shared by the Cleave ability AND any barbarian
  // attack. Swings at firstTarget (the player-chosen foe); with `followThrough`
  // the Cleave ability always gets one extra swing after a connecting hit; ANY
  // swing that DROPS a foe chains onto a RANDOM fresh enemy, continuing while it
  // keeps felling them. Each swing's attack sound is queued (staggered) so the
  // chain is audible; the notes themselves carry no sound to avoid a double-play.
  _cleaveSweep(m, firstTarget, opts = {}) {
    const forced = this._forcedFoe(m);   // taunted → the FIRST cleave is dragged onto the taunter (chains stay random)
    if (forced) firstTarget = forced;
    m.flatFooted = false; m.invisible = false;
    if (opts.acPen) { m.acPenRound = this.round; m.acPenAmt = opts.acPen; }
    m.weapon = weaponOf(m.gear, m.weaponKey);
    // A cleave can only sweep through foes the blade can REACH — if the chosen
    // target is airborne, redirect to a grounded foe; if EVERYTHING flies, hand
    // the turn to the normal attack (its backup crossbow can at least shoot).
    if (!this._canReach(m, firstTarget)) {
      const grounded = this.livingEnemies().filter(x => !x.summoned && this._canReach(m, x));
      if (!grounded.length) return this._playerAttack(m, firstTarget.uid);
      firstTarget = pick(grounded);
    }
    m._lastAtkTarget = firstTarget.uid;   // v3.37.182: the sweep closes with its first target — attacking that same foe next turn is a FULL attack
    const baseSound = (m.cls === 'monk' && !m.weapon.atkSound) ? pick(MONK_SFX) : (m.weapon.atkSound || (m.weapon.dtype === 'B' ? '/audio/weapon_blunt.mp3' : null));   // monks alternate bruce/punisher/bamboo per swing (Tobias 2026-07-04)
    const struck = new Set();
    const sounds = [];
    let target = firstTarget, bonus = false, kills = 0;
    const MAX = 24;   // safety cap so a freak run can't loop forever
    // The whole sweep reports as ONE line — "Josh cleaves — Skeleton 35 ☠️, Zombie
    // 28 ☠️, Shadow miss. 2 foes felled!" — instead of a line per swing (a 9-kill
    // Great Cleave used to flood 10+ lines and trip the blind narrator's cap).
    const bits = [];
    for (let swings = 0; target && swings < MAX; swings++) {
      struck.add(target.uid);
      const r = this._swingVsAC(m, this._enemyAC(target) + (bonus ? 2 : 0), target);
      sounds.push(baseSound || r.sound || null);
      let downed = false;
      if (r.fumble) {
        bits.push(`${target.name} FUMBLE`);
      } else if (r.hit) {
        this._dmgE(target, r.damage); downed = target.hp <= 0;
        bits.push(`${target.name} ${r.damage}${r.drTag || ''}${this._afterEnemyHit(target)}`);   // _afterEnemyHit already adds ☠️ or (hp/max) — don't print the total twice (Josh: "66 of 95 66 of 95")
        if (downed) { kills++; this._gcBank(m, target); this._tryBanter(m, 'down', { enemy: target.name }); }   // a Cleave kill of the glorious mark banks the charge too (v3.37.105)
      } else {
        bits.push(`${target.name} miss`);
      }
      // Continue if this swing FELLED a foe (Great Cleave chain), or — once — to
      // grant the Cleave ability's standard follow-through after a connecting hit.
      const keepGoing = downed || (opts.followThrough && r.hit && !bonus);
      bonus = true;
      if (!keepGoing) break;
      // 2nd + chain targets are RANDOM — but only foes the blade can REACH
      // (a Great Cleave never chains up into a flyer).
      const pool = this.livingEnemies().filter(x => !x.summoned && !struck.has(x.uid) && this._canReach(m, x));   // chains sweep foes only, never summoned allies
      target = pool.length ? pick(pool) : null;
    }
    if (bits.length) this._note(`🪓 ${m.nickname} ${(bits.length > 1 || opts.followThrough) ? 'cleaves' : 'strikes'} — ${bits.join(', ')}.${kills >= 3 ? ` ${kills} foes felled in one furious sweep!` : ''}`, null);
    this._emitChainSfx(sounds);
  },
  // Feint: an opposed roll. On success the foe is flat-footed → a free
  // Sneak-Attack strike (the rogue's Sneak Attack rides on the denied defense).
  _abFeint(m, payload) {
    const e = this._oneEnemy(payload); if (!e) return;
    const bluff = dRoll(20) + (m.level || 1) + ABILITY_MOD;
    const sense = dRoll(20) + (e.toHit || 0);
    if (bluff < sense) { this._note(`🎭 ${m.nickname} feints ${e.name}, but it doesn't bite. [${bluff} vs ${sense}]`, pick(SND.whiffSword)); return this._echoToTable(); }
    e.flatFooted = true;
    this._note(`🎭 ${m.nickname} feints ${e.name} flat-footed! [${bluff} vs ${sense}] — free strike!`);
    m.weapon = weaponOf(m.gear, m.weaponKey);
    const r = this._swingVsAC(m, this._enemyAC(e), e);
    const tag = r.sneakDice ? ` (+${r.sneakDmg} sneak)` : '';
    if (r.hit) { this._dmgE(e, r.damage); this._note(`🗡️ ${m.nickname} strikes ${e.name} for ${r.damage}${r.drTag || ''}.${tag}${this._afterEnemyHit(e)}`, r.sound); if (e.hp <= 0) this._tryBanter(m, 'down', { enemy: e.name }); }
    else this._note(`🗡️ the strike misses ${e.name}. ${this._atkStr(r)}`, r.sound);
    this._echoToTable(r.sound);
  },
  // Reckless Blow: +4 damage this swing, but −4 AC until your next turn.
  _abReckless(m, payload) {
    const e = this._oneEnemy(payload); if (!e) return;
    m.acPenRound = this.round; m.acPenAmt = 4;
    m.weapon = weaponOf(m.gear, m.weaponKey);
    const r = this._swingVsAC(m, this._enemyAC(e), e);
    if (r.hit) { const dmg = r.damage + 4; this._dmgE(e, dmg); this._note(`💥 ${m.nickname} swings recklessly at ${e.name} for ${dmg}! (guard dropped)${this._afterEnemyHit(e)}`, r.sound); if (e.hp <= 0) this._tryBanter(m, 'down', { enemy: e.name }); }
    else this._note(`💥 ${m.nickname}'s reckless swing misses ${e.name}. ${this._atkStr(r)}`, r.sound);
    this._echoToTable(r.sound);
  },

  // One ranged shot at a to-hit modifier (rangers). The WEAPON's signature report
  // wins (so a rifle cracks like a rifle — e.g. Duristan's bolt-action Lapua);
  // the ability's generic bow sound is only the fallback for a plain bow.
  _bowShot(m, ab, payload, hitMod, label) {
    const e = this._oneEnemy(payload); if (!e) return;
    m.weapon = weaponOf(m.gear, m.weaponKey);
    const r = this._swingVsAC(m, this._enemyAC(e, { touch: m.weapon.group === 'firearms' }), e, hitMod);   // firearms hit vs touch AC
    if (m.weapon.atkSound) r.sound = m.weapon.atkSound; else if (ab.sound) r.sound = ab.sound;
    if (r.hit) { this._dmgE(e, r.damage); this._note(`${ab.icon} ${m.nickname}${label} ${r.crit ? 'CRITS' : 'hits'} ${e.name} for ${r.damage}${r.drTag || ''}. ${this._atkStr(r)}${this._afterEnemyHit(e)}`, r.sound); if (e.hp <= 0) this._tryBanter(m, 'down', { enemy: e.name }); }
    else this._note(`${ab.icon} ${m.nickname}${label} misses ${e.name}. ${this._atkStr(r)}`, r.sound);
    this._echoToTable(r.sound);
  },
  // Rapid Shot: two arrows this turn, each at −2.
  _abRapidShot(m, ab, payload) {
    // A bolt-action sniper rifle can't fire twice — fall back to a single shot.
    if (weaponOf(m.gear, m.weaponKey).boltAction) { this._bowShot(m, ab, payload, 0, ''); return; }
    this._bowShot(m, ab, payload, -2, ' (rapid 1)');
    this._bowShot(m, ab, payload, -2, ' (rapid 2)');
  },
  // Bullseye Shot: one carefully-aimed arrow at +4.
  _abBullseye(m, ab, payload) {
    this._bowShot(m, ab, payload, 4, ' takes aim and');
  },

  // At-will attack. Rogues with daggers strike TWICE (two-weapon style); a rogue
  // with any other weapon strikes once. Sneak Attack applies via _swingVsAC.
  // Per-swing to-hit OFFSETS for a hero's basic attack. A standard attack on a
  // NEW target is a single swing (a dual-wielder still gets their off-hand). On a
  // FULL attack — staying on the SAME target as last turn — every martial adds PF1
  // iteratives (−5/−10/−15 as BAB reaches 6/11/16), and a dual-wielder adds their
  // Two-Weapon Fighting / Improved Two-Weapon Fighting off-hand swing. The TWF
  // penalty (−6, or −2 with the Two-Weapon Fighting feat) rides on every swing.
  _attackOffsets(m, e) {
    const bab = babFor(m.cls || 'fighter', m.level || 1);
    const ff = fighterFeats(m.cls, m.level, this._isRanged(m));
    // Natural multi-attackers (Crisp the deinonychus: bite + 2 talons) make their
    // FULL natural routine every turn — Pounce-style, even on a fresh target — all
    // at full BAB. No iteratives/TWF on top.
    if (m.weapon && m.weapon.naturalAttacks > 1) return Array(m.weapon.naturalAttacks).fill(0).map(off => ({ off, oh: false }));
    const dual = this._isDualWielding(m);
    // RANGED attackers (bows, crossbows, guns) can ALWAYS full-attack — they don't
    // move to reach a foe. MELEE only get their iteratives when they stay on the SAME
    // target as last turn (a proxy for not having to charge/move to a new one).
    const isRanged = !!(m.weapon && m.weapon.ranged);
    const fullAttack = isRanged || (m._lastAtkTarget === e.uid);
    // RAPID SHOT (feat, ranged ladder g3): one extra shot on a full attack, at −2 to
    // ALL shots this turn (PF1). Bolt-action rifles can't cycle that fast. Manyshot
    // (g12, BOWS only) nocks a 2nd arrow on the first shot — an extra arrow at FULL BAB.
    const rapidOn = isRanged && fullAttack && ff.rapidShot && !(m.weapon && m.weapon.boltAction);
    const twfPen = (dual ? (ff.twf ? -2 : -6) : 0) + (rapidOn ? -2 : 0);
    // Each swing carries `oh` (off-hand) → ½ ability mod to damage (PF1). Only the
    // SECOND weapon's swings are off-hand; main-hand iteratives and ranged extras
    // are full-mod.
    const off = [{ off: twfPen, oh: false }];                  // primary / main-hand swing
    if (dual) off.push({ off: twfPen, oh: true });             // base off-hand swing (the 2nd weapon)
    if (rapidOn) off.push({ off: twfPen, oh: false });         // Rapid Shot's extra shot (full BAB, −2 like the rest)
    if (isRanged && fullAttack && ff.manyshot && m.weapon && m.weapon.group === 'bows') off.push({ off: twfPen, oh: false });   // Manyshot's 2nd arrow
    if (fullAttack) {
      if (m._dpSwing && !(m.hasted > 0)) off.push({ off: twfPen, oh: false });   // Divine Power's extra attack (PF1, v3.37.134) — suppressed while Hasted (they don't stack)
      if (bab >= 6)  off.push({ off: twfPen - 5,  oh: false });   // main-hand iterative
      if (bab >= 11) off.push({ off: twfPen - 10, oh: false });
      if (bab >= 16) off.push({ off: twfPen - 15, oh: false });
      if (dual && ff.itwf && bab >= 6) off.push({ off: twfPen - 5, oh: true });   // Improved Two-Weapon Fighting (2nd off-hand swing)
    }
    return off;
  },
  _playerAttack(m, targetUid, quiet = false, opts = {}) {
    m.flatFooted = false;   // acting ends flat-footed
    if (!quiet) m._offDef = false;   // Offensive Defense lasts until the rogue next acts
    if (!m.greaterInvis) m.invisible = false; m.sanctuary = false;    // attacking breaks Invisibility (Greater persists)
    let e = this.enemies.find(x => x.uid === targetUid && x.hp > 0) || this.livingEnemies()[0];
    if (!e) return;
    m.weapon = weaponOf(m.gear, m.weaponKey);
    if (e.darkened > 0) { this._note(`🌑 ${m.nickname} can't find ${e.name} in the magical darkness!`); this._broadcast(); return; }
    // Melee can't reach a flyer. Rather than waste the turn, a melee character draws
    // their BACKUP ranged weapon and shoots — the generic masterwork light crossbow
    // for most (plain, so always worse than the real weapon), or a SIGNATURE sidearm
    // for the gunfighters: El Guapo's pistol and Gaspar's paired pistols (firearms —
    // TOUCH AC, and they ride the wielder's weapon enchant + every buff/Bane).
    // A flyer-reaching hero (Overland Flight magus) just melees as normal.
    const _realWeapon = m.weapon;
    // GASPAR's 60/40: facing a MIXED field (flyers AND grounded), bot Gaspar draws
    // the paired pistols 40% of the time — bane-boosted touch-AC full attacks at
    // whatever he's targeting — and works the Curator the other 60%.
    let forceRanged = !!(opts && opts.forceRanged && !m.weapon.ranged);   // the Ranged button: a melee martial draws the backup crossbow / sidearm (a real ranged weapon just shoots normally)
    if (!quiet && m.isBot && (m.playerId || '').toLowerCase() === 'gaspar' && !m.weapon.ranged) {
      const foes = this._targetableEnemies();
      if (foes.some(f => f.flying) && foes.some(f => !f.flying) && dRoll(10) <= 4) forceRanged = true;
    }
    let drewCrossbow = false;
    // v3.37.123 (Toby): a SHOOTER seized in a grapple doesn't fire point-blank from
    // inside the scrum — that's an attack of opportunity begging to happen. They draw
    // backup steel (a boot dagger) and fight the GRAPPLER hand-to-hand until they
    // wrench free. Freedom of Movement shrugs the grab entirely — those keep shooting.
    let drewBlade = false;
    if (m.weapon.ranged && m.grappled && !this._freedomOfMovement(m)) {
      m.weapon = weaponOf({}, 'dagger');   // plain steel — always worse than the real bow, that's the cost of being caught
      drewBlade = true; forceRanged = false;
      const _gr = (this.enemies || []).find(x => x.uid === m.grappledBy && x.hp > 0);
      if (_gr) e = _gr;   // the fight is with whoever's holding you
      if (!quiet) this._note(`🗡️ ${m.nickname} is locked in the grapple — no room to draw a bead! They pull a boot dagger and fight in close.`);
    }
    // v3.37.112 (Josh, rowdy-musket: ferried by Dimension Door, his sword worked
    // on flyers "about 50-50"): the blink window (_tpStrike — "next strike
    // reaches ANY foe") was honored by _canReach (bots) but NOT here — the
    // human attack path still drew the backup crossbow at a flyer unless it
    // happened to be grappled/held (the groundable rule). A blinked melee hero
    // now swings steel, exactly as the announce promises.
    if (!drewBlade && (forceRanged || (e.flying && !(m._tpStrike > 0) && !m.weapon.ranged && !m.weapon.reachFly && !(m.canHitFlyers && m.flying)))) {
      const bk = this._backupRangedKey(m);
      m.weapon = weaponOf(bk === 'lightcrossbow' ? {} : m.gear, bk);   // signature sidearms keep the wielder's enchant; the generic crossbow stays plain
      // The improvised LIGHT CROSSBOW fires a SINGLE shot — PF1: a crossbow can't
      // full-attack without Rapid Reload/Crossbow Mastery, so no iterative volley up
      // at a flyer (Josh: "my primary can't hit a flyer but my secondary and tertiary
      // can"). Signature SIDEARMS (Gaspar's/El Guapo's guns) keep their full volley.
      if (bk === 'lightcrossbow') drewCrossbow = true;
      if (!quiet) this._note(`🔫 ${m.nickname} ${forceRanged ? 'draws' : `can't reach the airborne ${e.name} in melee — draws`} ${bk === 'lightcrossbow' ? 'a light crossbow' : (bk === 'gasparpistols' ? 'his paired pistols' : 'his pistol')}!`);
    }
    // Build the swing sequence as a list of to-hit OFFSETS (see _attackOffsets):
    // dual-wielders attack twice; staying on the same target adds PF1 iteratives.
    // A Haste bonus swing (quiet) — or an improvised crossbow — is a single strike.
    if (!quiet) this._bloodBotStrike(m);   // v3.37.188: a hireling bloodrager spends its strike powers as it swings
    const offsets = (quiet || drewCrossbow || m.slowed > 0) ? [{ off: 0, oh: false }] : this._attackOffsets(m, e);   // slowed/staggered → a SINGLE attack, no full-attack iteratives (PF1)
    if (!quiet) m._lastAtkTarget = e.uid;   // remember the target → next turn's full-attack check
    const swings = offsets.length;
    // Sound: signature atkSound > a blunt "bap" for B-type weapons (quarterstaff,
    // warhammer…) > the swing's own hit/whiff. Plays ONCE for the whole flurry.
    let baseSound = (m.cls === 'monk' && !m.weapon.atkSound) ? pick(MONK_SFX) : (m.weapon.atkSound || (m.weapon.dtype === 'B' ? '/audio/weapon_blunt.mp3' : null));   // monks alternate bruce/punisher/bamboo per swing (Tobias 2026-07-04)
    if (m.smiteActive && m.weaponKey === 'warhammer') baseSound = '/audio/weapon_warhammer_smite.mp3';   // holy hammer-ring on a smite
    // MULTI-SWING flurries collapse into ONE line — "Josh attacks Lich: 35, CRIT 62,
    // miss — Slain!" — instead of a name-prefixed line per swing (Josh's TTS report).
    // Single swings (and the Haste bonus strike) keep the classic one-liner with roll detail.
    const multi = swings > 1;
    const groups = [];   // consecutive same-target swings → one segment each
    let flurrySound = null;
    let landed = false;   // did ANY swing connect this action? (Radiance roasts a total whiff)
    for (let i = 0; i < swings; i++) {
      // Resolve swings ONE AT A TIME: if the target has dropped, the next swing
      // redirects to another foe (PF1 — you don't pre-commit a full attack) —
      // but only one this weapon can REACH (no melee iteratives up at flyers;
      // a backup crossbow, being ranged, redirects freely).
      const tgt = (e.hp > 0) ? e : this._targetableEnemies().find(x => this._canReach(m, x));
      if (!tgt) break;
      const _ds = (i === 0 && !quiet && m._destStrike && !m.weapon.ranged) ? m._destStrike : 0; if (_ds) m._destStrike = 0;   // v3.37.188 Destined Strike rides the first melee swing
      const r = this._swingVsAC(m, this._enemyAC(tgt, { touch: m.weapon.group === 'firearms', ranged: !!m.weapon.ranged }), tgt, offsets[i].off + _ds, offsets[i].oh);
      this._bloodHitRiders(m, tgt, r);   // v3.37.188: Elemental / Hellfire Strike, Angelic Attacks, the critical-hit riders   // firearms hit vs touch AC; ranged flag drives prone ±4; offset = iterative/TWF penalty; oh = off-hand (½ mod)
      if (i > 0 || quiet) r.sound = null;            // one report for the whole flurry; haste swing silent
      else if (baseSound) r.sound = baseSound;       // signature / blunt report on the first swing
      // Rogue Sneak Attack with a light blade (dagger/kukri/shortsword) → Riki.
      if (r.sneakDice && isSneakClass(m.cls) && ['dagger', 'kukri', 'shortsword'].includes(m.weaponKey) && i === 0) r.sound = '/audio/sneak_riki.mp3';
      if (i === 0) flurrySound = r.sound;
      // v3.37.104 (Josh, lucky-moose: "it did not say it was applying my
      // challenge bonus"): hits on YOUR challenged quarry now carry the bonus
      // tag, same as sneak/teamwork — the number was always in the damage;
      // now the line says so.
      const tag = (r.smite ? ' ⚔️Smite!' : '') + (r.sneakDice ? ` (+${r.sneakDmg} sneak)` : '')
        + ((r.hit && tgt.uid === m.challengedId && (m.challengeN || 0) > 0) ? ` (+${m.challengeN} challenge)` : '')
        + ((r.hit && tgt.uid === m.studiedId && (m.studiedN || 0) > 0) ? ` (+${m.studiedN} studied)` : '') + (r.ucdTag || '');   // v3.37.172: the deadly dice
      // Name the improvised weapon on the strike line (v3.37.95, Josh): the HASTE
      // bonus strike is `quiet`, so its crossbow swap was silent — he heard a bare
      // "Gabriel hits [flying foe]" and reasonably concluded a greatsword was
      // reaching into the sky. Now every backup-crossbow strike says so.
      const wTag = drewCrossbow ? ' with the crossbow' : '';
      if (i === 0 && m._ucdDice && m.weapon && m.weapon.group === 'firearms') {   // v3.37.172 UP CLOSE & DEADLY: the lined-up shot
        const _ucd = dRollN(m._ucdDice, 6); m._ucdDice = 0;
        if (r.hit) { r.damage += _ucd; r.ucdTag = ` (+${_ucd} deadly)`; }
        else if (!r.fumble) { const _g = Math.floor(_ucd / 2); if (_g > 0 && tgt.hp > 0) { this._dmgE(tgt, _g); r.grazeTag = _g; } }
      }
      if (!multi) {
        if (r.fumble) this._note(`${m.nickname} fumbles the attack! ${this._atkStr(r)}`, r.sound);
        else if (r.hit) { this._dmgE(tgt, r.damage); this._note(`${m.nickname} ${r.crit ? 'CRITS' : 'hits'} ${tgt.name}${wTag} for ${r.damage}${r.drTag || ''}.${tag} ${this._atkStr(r)}${tgt.hp <= 0 ? ' ☠️ Slain!' : ''}`, r.sound); }
        else this._note(`${m.nickname} misses ${tgt.name}${wTag}. ${this._atkStr(r)}`, r.sound);
        if (r.grazeTag) this._note(`💥 …but the deadly shot GRAZES ${tgt.name} for ${r.grazeTag}.${tgt.hp <= 0 ? ' ☠️ Slain!' : ''}`);   // v3.37.172
      } else {
        let g = groups[groups.length - 1];
        if (!g || g.tgt !== tgt) { g = { tgt, bits: [] }; groups.push(g); }
        if (r.fumble) g.bits.push('FUMBLE');
        else if (r.hit) { this._dmgE(tgt, r.damage); g.bits.push(`${r.crit ? 'CRIT ' : ''}${r.damage}${r.drTag || ''}${tag}`); }
        else g.bits.push(r.conceal ? (r.blink ? 'blinked' : 'unseen') : 'miss');   // v3.37.178: a full-attack miss against an invisible foe says WHY (the single-swing line already did)
      }
      if (r.hit) {
        landed = true;
        if (r.crit) this._dauntingSuccess(m);
        if (m.cls === 'gunslinger' && m.weapon && m.weapon.group === 'firearms' && (r.crit || tgt.hp <= 0) && (m.grit || 0) < (m.gritMax || 1)) { m.grit++; this._note(`🎲 ${m.nickname} regains 1 grit (${m.grit}/${m.gritMax}) — ${r.crit ? 'a critical hit' : 'a killing shot'}.`); }   // v3.37.172   // Order of the Flame (L8): a confirmed crit daunts the room
        // OUTFLANK rider (teamwork, v3.37.91): a confirmed crit while flanking lets a
        // paired flanking ally seize the opening — one free strike at the same foe.
        if (r.crit && e.hp > 0 && this._twkActive(m, 'outflank')) {
          const wing = this.livingParty().find(p => p.playerId !== m.playerId && this._twkActive(p, 'outflank') && !this._isRanged(p) && !(p.paralyzed > 0) && !(p.stunned > 0) && !p.asleep);
          if (wing) {
            wing.weapon = weaponOf(wing.gear, wing.weaponKey);
            const wr = this._swingVsAC(wing, this._enemyAC(e), e);
            if (wr.hit) { this._dmgE(e, wr.damage); this._note(`🗡️ OUTFLANK — ${m.nickname}'s crit opens the line and ${wing.nickname} strikes for ${wr.damage}${wr.drTag || ''}!${this._afterEnemyHit(e)}`, wr.sound); }
            else this._note(`🗡️ OUTFLANK — ${wing.nickname} lunges into the opening but misses. ${this._atkStr(wr)}`, wr.sound);
          }
        }
        // Rogue Offensive Defense (feat tree n8): landing a sneak attack grants +2 AC
        // until they next act — the strike leaves the foe off-balance.
        if (r.sneakDice && fighterFeats(m.cls, m.level, this._isRanged(m)).offDef && !m._offDef) { m._offDef = true; this._note(`🤸 ${m.nickname}'s strike leaves them covered — +2 AC until their next move (Offensive Defense).`); }
        // Promethean tentacles GRAB on a hit (PF1 grab). v3.37.185, the book's two tiers: the first hit GRAPPLES
        // (−2 attacks, −2 AC, it can still fight); a later hit on the foe it already holds renews the grip and PINS.
        if (m.weapon.grapple && tgt.hp > 0 && !tgt.grappled) { tgt.grappled = true; tgt.pinned = false; tgt.grappledBy = m.playerId; tgt.grappleRounds = 1; this._note(`🐙 ${tgt.name} is SEIZED in ${m.nickname}'s tentacles — grappled: −2 to its attacks and AC, and it cannot get away.`); }
        else if (m.weapon.grapple && tgt.hp > 0 && tgt.grappled && tgt.grappledBy === m.playerId) { tgt.grappleRounds = 1; if (!tgt.pinned) { tgt.pinned = true; this._note(`🐙 ${m.nickname}'s tentacles tighten — ${tgt.name} is PINNED: it can only struggle.`); } }
        if (tgt.hp <= 0) this._gcBank(m, tgt);   // his own blow downed his glorious mark → the charge banks (v3.37.105)
        if (tgt.hp <= 0) this._tryBanter(m, 'down', { enemy: tgt.name });
        if (tgt.hp <= 0 && tgt.type === 'undead') this._radianceQuip(m, 'radiance_undead_down', { enemy: tgt.name });   // Radiance HATES undead — she erupts
        // TON BOKIRI: the demon spear drinks a kill and floods its wielder with a barbarian rage.
        if (tgt.hp <= 0 && m.weaponKey === 'tonbokiri' && !(m.buffApplied && m.buffApplied.rage)) { this._abBuff(m, { key: 'rage', effect: 'buff', target: 'self' }); this._note(`🗡️ Ton Bokiri drinks the kill — "KUROSE!" — flooding ${m.nickname} with a DEMONIC RAGE.`); }
      }
      this._echoToTable(r.sound);
    }
    if (multi && groups.length) {
      const txt = groups.map(g => `${g.tgt.name}: ${g.bits.join(', ')}${g.tgt.hp <= 0 ? ' ☠️ Slain!' : ''}`).join('; ');
      this._note(`⚔️ ${m.nickname} attacks — ${txt}`, flurrySound);
    }
    if (!landed && !quiet) this._radianceQuip(m, 'radiance_miss');   // the whole attack whiffed → Radiance: "Oops."
    m._domStrike = 0; m._domSmite = 0;   // Strength Surge / Battle Rage last ONE attack action — spent now, hit or miss
    m.weapon = _realWeapon;   // drop any backup crossbow — restore the real weapon for later reads (e.g. next turn's target pick)
  },
});
