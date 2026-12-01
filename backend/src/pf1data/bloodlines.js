// pf1data/bloodlines.js — SORCERER BLOODLINES (PF1 Core Rulebook, the ten of them).
// v3.37.169 (Tobias, 2026-09-23: "start building in the sorcerer bloodlines from the core
// rule book and include their powers"). Data only — the runtime templates live in
// game/dungeon/abilities.js (_bloodlineSetup / BL_TEMPLATES), the picker in the lobby
// profile row (lobby:setBloodline), persistence in db.players.bloodline.
//
// What a bloodline gives a sorcerer (CRB p.71-79):
//   • BONUS SPELLS — one extra spell KNOWN per spell level, at class levels 3/5/7/…/19.
//     They are ALWAYS known (they do not count against Table 3-15), so a sorcerer with a
//     bloodline loses the "+1 free pick" the engine modelled before (knownCapsFor).
//   • POWERS at 1st, 3rd, 9th, 15th and 20th level. "Per day" = per ROOM (the game's
//     day, same as domains); "3 + Cha modifier uses" reads the sorcerer's Cha mod.
//   • ARCANA (a passive tweak to their spellcasting) and BONUS FEATS — not modelled yet.
//
// power.kind (runtime vocabulary — see BL_TEMPLATES in abilities.js):
//   ray        a ranged touch attack, 1d6 (or d4) + ½ level of `dtype`, 3+Cha uses/room
//   touchfear  a melee touch ATTACK that leaves the foe SHAKEN ½ level rounds, no save (PF1; v3.37.185), 3+Cha uses
//   claws      REAL claw attacks (v3.37.187): each use is one round — two claws at full BAB, 1d4 + Str (1d6 at 7th),
//              magic at 5th, +1d6 `dtype` at 11th; 3 + Cha rounds a room
//   blast      a level d6 area burst, Reflex half, `dtype`, 1/room (2 at 17, 3 at 20)
//   wings      a room-long self Fly, 1/room (Wings of Heaven)
//   invis      Greater Invisibility on yourself, 1/room (Fleeting Glance)
//   reroll     re-roll your next failed attack or save (rides the Luck domain engine), 1/room
//   passive    always on: ac / save / sr / resist / immune / dr / fly / hit / dmg (functions of level)
//   todo       written down, NOT in the engine yet (the picker and the info entry say so)
//
// BLOODRAGERS (v3.37.188 — Toby: 'use the real acg when it makes sense for our format'): each bloodline carries a
// second table, `rager`, the Advanced Class Guide bloodrager bloodline — powers at 1 / 4 / 8 / 12 / 16 / 20 and
// bonus spells at 7 / 10 / 13 / 16. A bloodrager's powers work only WHILE BLOODRAGING (the book's rule) unless the
// entry says `constant: true`. Their save DC is 10 + ½ level + CON. Extra kinds on that table:
//   claws      as above with the ACG numbers: 1d6 (1d8 at 8th), magic at 4th, energy at 12th, at will while raging
//   blast      the same burst, DC on Constitution, uses from `uses(level)`
//   passive    also: acPen / haste / saveVs [tags] (+4) / critShrug (chance to ignore a critical hit) / angelic /
//              blindsense / crit { save, cond, mind } (a rider on your confirmed critical hits)
//   strike     a SWIFT action: for one round your melee hits carry +1d6 `dtype` (burst on a crit from `burstAt`,
//              through resistance from `pierceAt`, always on from `alwaysAt`)
//   deststrike a FREE action: + ½ level to hit on your next melee attack
//   boon       a FREE action once per bloodrage: put one of `boons` (a spell, haste, or bane) on yourself
//
// spells: class level → CANDIDATE spell keys (the first one the engine implements wins;
// none implemented → that bonus spell is skipped and the info entry says which).
//
// HOUSE RULE — BONUS_SPELL_SWAPS (v3.37.189, Toby's ruling Q19): one character may carry its own bonus-spell table
// for one bloodline. The engine reads bonus spells through bonusSpellsFor(key, playerId), never `bl.spells` directly.

const R = (n) => () => n;   // constant-by-level helper

const _BASE = {
  aberrant: {
    key: 'aberrant', name: 'Aberrant', icon: '🐙',
    blurb: 'Something alien twists your blood — acid, reach and a body that refuses to die.',
    arcana: 'Polymorph spells last 50% longer (not modelled).',
    powers: [
      { level: 1,  key: 'acidicray',       name: 'Acidic Ray',        kind: 'ray',     die: 6, dtype: 'acid', desc: 'A ranged touch of acid: 1d6 + ½ your level acid damage, 3 + Cha uses per room.' },
      { level: 3,  key: 'longlimbs',       name: 'Long Limbs',        kind: 'todo',    desc: 'Your melee touch spells reach 5 ft further (10 at 11, 15 at 17). No grid here — nothing to model yet.' },
      { level: 9,  key: 'unusualanatomy',  name: 'Unusual Anatomy',   kind: 'todo',    desc: 'A 25% chance (50% at 13) to ignore a critical hit or sneak attack. Not in the engine yet.' },
      { level: 15, key: 'alienresistance', name: 'Alien Resistance',  kind: 'passive', sr: (l) => l + 10, desc: 'Spell resistance equal to your level + 10, always on.' },
      { level: 20, key: 'aberrantform',    name: 'Aberrant Form',     kind: 'passive', dr: R(5), desc: 'DR 5/— always on (the book also grants immunity to critical hits and sneak attacks and blindsight 60 ft — not modelled yet).' },
    ],
    spells: { 3: ['enlargeperson'], 5: ['seeinvisibility'], 7: ['tongues'], 9: ['blacktentacles'], 11: ['feeblemind'], 13: ['veil'], 15: ['planeshift'], 17: ['mindblank'], 19: ['shapechange'] },
    rager: {
      powers: [
        { level: 1,  key: 'staggeringstrike', name: 'Staggering Strike',  kind: 'passive', crit: { save: 'fort', cond: 'staggered' }, desc: 'When you confirm a critical hit in melee, the foe makes a Fortitude save (DC 10 + ½ level + Con) or is STAGGERED for 1 round (one action on its next turn).' },
        { level: 4,  key: 'abnormalreach',    name: 'Abnormal Reach',     kind: 'todo',    desc: 'Your reach grows by 5 ft. No grid here — nothing to model yet.' },
        { level: 8,  key: 'aberrantfort',     name: 'Aberrant Fortitude', kind: 'todo',    desc: 'Immune to the sickened and nauseated conditions. Not in the engine yet.' },
        { level: 12, key: 'unusualanatomy',   name: 'Unusual Anatomy',    kind: 'passive', critShrug: 0.5, desc: 'A 50% chance that a critical hit against you is only a normal hit. (The book also covers sneak attacks — not modelled.)' },
        { level: 16, key: 'aberrantresist',   name: 'Aberrant Resistance', kind: 'passive', immune: ['poison'], desc: 'Immune to poison. (Immunity to disease, exhaustion, fatigue and the staggered condition is not modelled — heroes do not suffer the first three here.)' },
        { level: 20, key: 'aberrantform',     name: 'Aberrant Form',      kind: 'passive', constant: true, critShrug: 1, blindsense: 60, desc: 'Always, even outside a bloodrage: immune to critical hits, and blindsight 60 ft (you strike the unseen and ignore illusions). (Sneak-attack immunity and the +1 damage reduction are not modelled.)' },
      ],
      spells: { 7: ['enlargeperson'], 10: ['seeinvisibility'], 13: ['displacement'], 16: ['blacktentacles'] },
    },
  },
  abyssal: {
    key: 'abyssal', name: 'Abyssal', icon: '😈',
    blurb: 'Demon blood — claws, hardened flesh and the strength of the Abyss.',
    arcana: 'Your summoned creatures gain DR/good (not modelled).',
    powers: [
      { level: 1,  key: 'claws',           name: 'Claws',             kind: 'claws',   dtype: 'fire', desc: 'Grow claws and attack: two claw attacks at your full attack bonus, 1d4 + Strength each (1d3 if you are Small). They count as magic from 5th level, deal 1d6 (1d4 Small) from 7th, and burn for +1d6 fire from 11th. Each use is one round of claws; 3 + Cha rounds per room. As the book has it.' },
      { level: 3,  key: 'demonresist',     name: 'Demon Resistances', kind: 'passive', resist: (l) => ({ electricity: l >= 9 ? 10 : 5 }), save: R(0), desc: 'Electricity resistance 5 (10 at 9), always on. (+2 vs poison at 3, +4 at 9 — poison saves are not typed yet.)' },
      { level: 9,  key: 'abyssstrength',   name: 'Strength of the Abyss', kind: 'passive', hit: (l) => l >= 17 ? 3 : l >= 13 ? 2 : 1, dmg: (l) => l >= 17 ? 3 : l >= 13 ? 2 : 1, desc: '+2 Strength (+4 at 13, +6 at 17): +1/+2/+3 to hit and melee damage, always on.' },
      { level: 15, key: 'addedsummonings', name: 'Added Summonings',  kind: 'todo',    desc: 'Summon Monster brings one extra creature. Not in the engine yet.' },
      { level: 20, key: 'demonicmight',    name: 'Demonic Might',     kind: 'passive', immune: ['electricity', 'poison'], resist: () => ({ acid: 10, cold: 10, fire: 10 }), desc: 'Immune to electricity and poison; acid, cold and fire resistance 10. Always on.' },
    ],
    spells: { 3: ['causefear'], 5: ['bullsstrength', 'bullstrength'], 7: ['rage', 'ragespell'], 9: ['stoneskin'], 11: ['dismissal'], 13: ['transformation'], 15: ['greaterteleport', 'teleportgreater', 'teleport'], 17: ['unholyaura'], 19: ['summonmonster9'] },
    rager: {
      powers: [
        { level: 1,  key: 'claws',            name: 'Claws',              kind: 'claws',   dtype: 'fire', desc: 'While bloodraging you have claws: two claw attacks at your full attack bonus, 1d6 + Strength each (1d4 if you are Small), as often as you like. They count as magic from 4th level, deal 1d8 (1d6 Small) from 8th, and burn for +1d6 fire from 12th. As the book has it.' },
        { level: 4,  key: 'demonicbulk',      name: 'Demonic Bulk',       kind: 'boon',    boons: ['enlargeperson'], desc: 'When you bloodrage you may grow one size larger, as Enlarge Person. A free action, once per bloodrage.' },
        { level: 8,  key: 'demonresist',      name: 'Demon Resistances',  kind: 'passive', resist: (l) => ({ acid: l >= 16 ? 10 : 5, cold: l >= 16 ? 10 : 5, fire: l >= 16 ? 10 : 5 }), desc: 'Acid, cold and fire resistance 5 (10 at 16th).' },
        { level: 12, key: 'abyssalbloodrage', name: 'Abyssal Bloodrage',  kind: 'passive', hit: (l) => l >= 20 ? 3 : l >= 16 ? 2 : 1, dmg: (l) => l >= 20 ? 3 : l >= 16 ? 2 : 1, acPen: 2, desc: 'Your bloodrage is stronger and wilder: +2 more Strength (+4 at 16th, +6 at 20th) — +1 / +2 / +3 to hit and damage — and the AC penalty of the rage becomes −4.' },
        { level: 16, key: 'demonicaura',      name: 'Demonic Aura',       kind: 'todo',    desc: 'A 5-ft aura of fire: 2d6 + Con to every creature that ends its turn beside you. Not in the engine yet — no positions.' },
        { level: 20, key: 'demonicimmune',    name: 'Demonic Immunities', kind: 'passive', constant: true, immune: ['electricity', 'poison'], desc: 'Always, even outside a bloodrage: immune to electricity and poison.' },
      ],
      spells: { 7: ['rayofenfeeblement', 'rayenfeeble'], 10: ['bullsstrength', 'bullstrength'], 13: ['ragespell'], 16: ['stoneskin'] },
    },
  },
  arcane: {
    key: 'arcane', name: 'Arcane', icon: '📘',
    blurb: 'Pure magic runs in the family — more spells known and metamagic in your bones.',
    arcana: 'A metamagic spell has +1 to its save DC (not modelled).',
    powers: [
      { level: 1,  key: 'arcanebond',      name: 'Arcane Bond',       kind: 'todo',    desc: 'A familiar or a bonded object (one free extra cast a day). Not in the engine yet — ask Toby how it should read here.' },
      { level: 3,  key: 'metamagicadept',  name: 'Metamagic Adept',   kind: 'todo',    desc: 'Apply a metamagic feat without the longer casting time, 1/day (+1 per 4 levels). Not in the engine yet.' },
      { level: 9,  key: 'newarcana',       name: 'New Arcana',        kind: 'passive', newArcana: true, desc: 'One extra spell KNOWN at 9, 13 and 17 (the engine adds it to the cap of your newest spell level).' },
      { level: 15, key: 'schoolpower',     name: 'School Power',      kind: 'todo',    desc: '+2 to the save DC of one school of magic. The engine has no schools on spells yet.' },
      { level: 20, key: 'apotheosis',      name: 'Arcane Apotheosis', kind: 'todo',    desc: 'Metamagic paid with lower-level slots instead of time. Not in the engine yet.' },
    ],
    spells: { 3: ['identify'], 5: ['invisibility'], 7: ['dispelmagic'], 9: ['dimensiondoor'], 11: ['overlandflight'], 13: ['trueseeing'], 15: ['greaterteleport', 'teleportgreater', 'teleport'], 17: ['powerwordstun'], 19: ['wish'] },
    rager: {
      powers: [
        { level: 1,  key: 'disruptive',       name: 'Disruptive Bloodrage', kind: 'todo',  desc: 'Foes you threaten find casting defensively harder (+2 DC). Enemy casters make no concentration checks here — nothing to model yet.' },
        { level: 4,  key: 'arcanebloodrage',  name: 'Arcane Bloodrage',   kind: 'boon',    boons: ['blur', 'protarrows'], desc: 'When you bloodrage you may put ONE of Blur or Protection from Arrows on yourself for as long as you rage. A free action, once per bloodrage. (The book also offers Resist Energy and Spider Climb.)' },
        { level: 8,  key: 'greaterarcane',    name: 'Greater Arcane Bloodrage', kind: 'boon', boons: ['displacement', 'haste'], desc: 'When you bloodrage you may also put ONE of Displacement or Haste on yourself. A free action, once per bloodrage.' },
        { level: 12, key: 'casterscourge',    name: "Caster's Scourge",   kind: 'todo',    desc: 'Extra attacks of opportunity against foes who cast near you. No attacks of opportunity against casters here — nothing to model yet.' },
        { level: 16, key: 'truearcane',       name: 'True Arcane Bloodrage', kind: 'boon', boons: ['transformation'], desc: 'When you bloodrage you may also take on Transformation. A free action, once per bloodrage. (The book also offers Beast Shape IV and Form of the Dragon I — not in the engine.)' },
        { level: 20, key: 'castersbane',      name: "Caster's Bane",      kind: 'todo',    desc: 'Weaker casters always provoke from you. Not in the engine yet.' },
      ],
      spells: { 7: ['magicmissile'], 10: ['invisibility'], 13: ['lightningbolt'], 16: ['dimensiondoor'] },
    },
  },
  celestial: {
    key: 'celestial', name: 'Celestial', icon: '😇',
    blurb: 'Heaven-born — holy fire, resistances and wings of light.',
    arcana: 'Your summoned creatures gain DR/evil (not modelled).',
    powers: [
      { level: 1,  key: 'heavenlyfire',    name: 'Heavenly Fire',     kind: 'ray',     die: 4, dtype: 'holy', vsAlign: 'evil', desc: 'A ray of holy fire, a ranged touch attack: 1d4 + ½ your level divine damage to an EVIL creature, half to one that is neither good nor evil, nothing to a good one (the Holy Smite table). 3 + Cha uses per room. (The book also heals good creatures with it; here it only burns.)' },
      { level: 3,  key: 'celestialresist', name: 'Celestial Resistances', kind: 'passive', resist: (l) => ({ acid: l >= 9 ? 10 : 5, cold: l >= 9 ? 10 : 5 }), desc: 'Acid and cold resistance 5 (10 at 9), always on.' },
      { level: 9,  key: 'wingsofheaven',   name: 'Wings of Heaven',   kind: 'wings',   desc: 'Wings of light: fly for the rest of the room (the book: level minutes a day). Grounded foes cannot reach you; once per room.' },
      { level: 15, key: 'conviction',      name: 'Conviction',        kind: 'reroll',  desc: 'Once per room, re-roll your next MISSED attack (the same engine as the Luck domain; saves are not covered yet).' },
      { level: 20, key: 'ascension',       name: 'Ascension',         kind: 'passive', immune: ['acid', 'cold'], resist: () => ({ electricity: 10, fire: 10 }), desc: 'Immune to acid and cold; electricity and fire resistance 10. Always on. (Petrification immunity and +4 vs poison not modelled.)' },
    ],
    spells: { 3: ['bless'], 5: ['resistenergy', 'resistfire'], 7: ['magiccircleevil', 'magiccircleagainstevil', 'protevilcomm'], 9: ['removecurse'], 11: ['flamestrike'], 13: ['dispelmagicgreater', 'greaterdispel'], 15: ['banishment'], 17: ['sunburst'], 19: ['gate'] },
    rager: {
      powers: [
        { level: 1,  key: 'angelicattacks',   name: 'Angelic Attacks',    kind: 'passive', angelic: true, desc: 'Your melee hits deal +1d6 to EVIL OUTSIDERS (devils, demons and their kin). (The book also lets them count as good against damage reduction — no aligned DR here.)' },
        { level: 4,  key: 'celestialresist',  name: 'Celestial Resistances', kind: 'passive', resist: (l) => ({ acid: l >= 12 ? 10 : 5, cold: l >= 12 ? 10 : 5 }), desc: 'Acid and cold resistance 5 (10 at 12th).' },
        { level: 8,  key: 'conviction',       name: 'Conviction',         kind: 'todo',    desc: 'Once per bloodrage, re-roll a saving throw (or an ability or skill check). Not in the engine yet — hero saves have no re-roll hook.' },
        { level: 12, key: 'wingsofheaven',    name: 'Wings of Heaven',    kind: 'passive', fly: true, desc: 'Feathered wings: you fly while you bloodrage. Grounded foes cannot reach you.' },
        { level: 16, key: 'angelicprotect',   name: 'Angelic Protection', kind: 'todo',    desc: '+4 to AC and saves against evil creatures. Not in the engine yet.' },
        { level: 20, key: 'ascension',        name: 'Ascension',          kind: 'passive', constant: true, immune: ['acid', 'cold'], resist: () => ({ electricity: 10, fire: 10 }), desc: 'Always, even outside a bloodrage: immune to acid and cold; electricity and fire resistance 10. (Petrification immunity and +4 vs poison not modelled.)' },
      ],
      spells: { 7: ['bless'], 10: ['resistenergy', 'resistfire'], 13: ['heroism'], 16: ['holysmite'] },
    },
  },
  destined: {
    key: 'destined', name: 'Destined', icon: '🌠',
    blurb: 'Fate itself favours you — luck on your saves and a second roll when it matters.',
    arcana: 'Personal-range spells give +1 luck to saves for a round per spell level (not modelled).',
    powers: [
      { level: 1,  key: 'touchofdestiny',  name: 'Touch of Destiny',  kind: 'todo',    desc: 'Touch an ally: +½ your level on attacks, saves and checks for one round, 3 + Cha uses. Not in the engine yet — one-round buffs need a new hook.' },
      { level: 3,  key: 'fated',           name: 'Fated',             kind: 'passive', ac: (l) => 1 + Math.floor((l - 3) / 4), save: (l) => 1 + Math.floor((l - 3) / 4), desc: '+1 luck bonus to AC and saves (+1 more every 4 levels after 3rd). The book limits it to the first round of a fight; here it is always on.' },
      { level: 9,  key: 'meanttobe',       name: 'It Was Meant To Be', kind: 'reroll', desc: 'Once per room (twice at 17 in the book), re-roll your next MISSED attack (the same engine as the Luck domain; saves are not covered yet).' },
      { level: 15, key: 'withinreach',     name: 'Within Reach',      kind: 'todo',    desc: 'Once a day a blow that would kill you leaves you at −1 and stable on a DC 20 Will save. Not in the engine yet.' },
      { level: 20, key: 'destinyrealized', name: 'Destiny Realized',  kind: 'todo',    desc: 'Foes confirm criticals against you only on a natural 20; yours confirm automatically. Not in the engine yet.' },
    ],
    spells: { 3: ['alarm'], 5: ['blur'], 7: ['protectenergy', 'protectfire', 'protectelectricity', 'protectcold', 'protectacid'], 9: ['freedommove'], 11: ['breakenchantment'], 13: ['mislead'], 15: ['spellturning'], 17: ['momentofprescience', 'momentprescience'], 19: ['foresight'] },
    rager: {
      powers: [
        { level: 1,  key: 'destinedstrike',   name: 'Destined Strike',    kind: 'deststrike', uses: (l) => l >= 12 ? 5 : 3, desc: 'A free action: + ½ your level (at least +1) to hit on your next melee attack. 3 uses per room (5 from 12th).' },
        { level: 4,  key: 'fatedbloodrager',  name: 'Fated Bloodrager',   kind: 'passive', ac: (l) => Math.floor(l / 4), save: (l) => Math.floor(l / 4), desc: '+1 luck bonus to AC and saves (+2 at 8th, +3 at 12th, +4 at 16th, +5 at 20th).' },
        { level: 8,  key: 'certainstrike',    name: 'Certain Strike',     kind: 'reroll',  desc: 'Once per bloodrage, re-roll an attack roll: your next MISSED attack is rolled again.' },
        { level: 12, key: 'defydeath',        name: 'Defy Death',         kind: 'todo',    desc: 'Once a day a killing blow leaves you at 1 HP on a DC 20 Fortitude save. Not in the engine yet.' },
        { level: 16, key: 'unstoppable',      name: 'Unstoppable',        kind: 'todo',    desc: 'Your critical threats confirm by themselves; threats against you confirm only on a natural 20. Not in the engine yet.' },
        { level: 20, key: 'victoryordeath',   name: 'Victory or Death',   kind: 'todo',    desc: 'Immune to paralysis, petrification and the stunned, dazed and staggered conditions, always. Not in the engine yet.' },
      ],
      spells: { 7: ['shield'], 10: ['blur'], 13: ['protectenergy', 'protectfire', 'protectelectricity', 'protectcold', 'protectacid'], 16: ['freedommove'] },
    },
  },
  elemental: {
    key: 'elemental', name: 'Elemental (air — electricity)', icon: '⚡',
    blurb: 'The storm is in your veins: lightning rays, a thunderous blast and the wind under you.',
    arcana: 'You may change the energy type of any energy spell to electricity (not modelled). Earth (acid), fire and water (cold) on request.',
    energy: 'electricity',
    powers: [
      { level: 1,  key: 'elementalray',    name: 'Elemental Ray',     kind: 'ray',     die: 6, dtype: 'electricity', desc: 'A ranged touch of lightning: 1d6 + ½ your level electricity damage, 3 + Cha uses per room.' },
      { level: 3,  key: 'elementalresist', name: 'Elemental Resistance', kind: 'passive', resist: (l) => ({ electricity: l >= 9 ? 20 : 10 }), desc: 'Electricity resistance 10 (20 at 9), always on.' },
      { level: 9,  key: 'elementalblast',  name: 'Elemental Blast',   kind: 'blast',   dtype: 'electricity', maxTargets: 4, desc: 'A 20-ft burst of lightning: your level d6 electricity on up to 4 foes, Reflex half. Once per room (twice at 17, three times at 20).' },
      { level: 15, key: 'elementalmove',   name: 'Elemental Movement', kind: 'passive', fly: true, desc: 'Air: you fly at 60 ft, always. Grounded foes cannot reach you.' },
      { level: 20, key: 'elementalbodycap', name: 'Elemental Body',   kind: 'passive', immune: ['electricity'], desc: 'Immune to electricity, always on. (Immunity to critical hits and sneak attacks not modelled.)' },
    ],
    spells: { 3: ['burninghands'], 5: ['scorchingray'], 7: ['protectenergy', 'protectelectricity', 'protectfire'], 9: ['elementalbody', 'elementalbody1'], 11: ['elementalbody2'], 13: ['elementalbody3'], 15: ['elementalbody4'], 17: ['summonmonster8'], 19: ['elementalswarm'] },
    rager: {
      powers: [
        { level: 1,  key: 'elementalstrikes', name: 'Elemental Strikes',  kind: 'strike',  dtype: 'electricity', uses: (l) => l >= 8 ? 5 : 3, pierceAt: 12, alwaysAt: 20, desc: 'A swift action: for one round your melee hits deal +1d6 electricity. 3 uses per room (5 from 8th). At 20th level it is always on.' },
        { level: 4,  key: 'elementalresist',  name: 'Elemental Resistance', kind: 'passive', resist: () => ({ electricity: 10 }), desc: 'Electricity resistance 10.' },
        { level: 8,  key: 'elementalmove',    name: 'Elemental Movement', kind: 'passive', fly: true, desc: 'Air: you fly while you bloodrage. Grounded foes cannot reach you.' },
        { level: 12, key: 'powerofelements',  name: 'Power of the Elements', kind: 'passive', desc: 'Your Elemental Strikes ignore electricity resistance, and a foe immune to it still takes half.' },
        { level: 16, key: 'elementalform',    name: 'Elemental Form',     kind: 'todo',    desc: 'Once a day, take the form of Elemental Body IV when you bloodrage. Not in the engine yet.' },
        { level: 20, key: 'elementalbodycap', name: 'Elemental Body',     kind: 'passive', constant: true, immune: ['electricity'], critShrug: 1, desc: 'Always, even outside a bloodrage: immune to electricity and to critical hits. (Sneak-attack immunity not modelled.)' },
      ],
      spells: { 7: ['burninghands'], 10: ['scorchingray'], 13: ['protectenergy', 'protectelectricity', 'protectfire'], 16: ['elementalbody', 'elementalbody1'] },
      spellEnergy: 'electricity',   // the book: a bloodrager's Burning Hands and Scorching Ray deal the element's energy
    },
  },
  fey: {
    key: 'fey', name: 'Fey', icon: '🧚',
    blurb: 'Faerie blood — laughter, vanishing and magic that slips past resistance.',
    arcana: '+2 to the save DC of your compulsion spells (not modelled).',
    powers: [
      { level: 1,  key: 'laughingtouch',   name: 'Laughing Touch',    kind: 'todo',    desc: 'Touch a foe: it can only take a move action next turn, 3 + Cha uses. Not in the engine yet — needs a lose-your-attack hook.' },
      { level: 3,  key: 'woodlandstride',  name: 'Woodland Stride',   kind: 'todo',    desc: 'Undergrowth never slows you. No terrain here — nothing to model.' },
      { level: 9,  key: 'fleetingglance',  name: 'Fleeting Glance',   kind: 'invis',   desc: 'Turn invisible for the rest of the room even while you cast and attack (Greater Invisibility on yourself), once per room.' },
      { level: 15, key: 'feymagic',        name: 'Fey Magic',         kind: 'todo',    desc: 'Re-roll a caster level check to beat spell resistance, 1/day. Not in the engine yet.' },
      { level: 20, key: 'souloffey',       name: 'Soul of the Fey',   kind: 'passive', immune: ['poison'], dr: R(10), desc: 'Immune to poison; DR 10/— (the book: /cold iron). Always on. (Shadow Walk 1/day not modelled.)' },
    ],
    spells: { 3: ['entangle'], 5: ['hideouslaughter'], 7: ['deepslumber'], 9: ['poison'], 11: ['treestride'], 13: ['mislead'], 15: ['phasedoor'], 17: ['irresistibledance'], 19: ['shapechange'] },
    rager: {
      powers: [
        { level: 1,  key: 'confusingcrit',    name: 'Confusing Critical', kind: 'passive', crit: { save: 'will', cond: 'confused', mind: true }, desc: 'When you confirm a critical hit in melee, the foe makes a Will save (DC 10 + ½ level + Con) or is CONFUSED for 1 round. Mind-affecting: the mindless shrug it off.' },
        { level: 4,  key: 'leapingcharger',   name: 'Leaping Charger',    kind: 'todo',    desc: 'Charge through difficult terrain. No terrain here — nothing to model.' },
        { level: 8,  key: 'blurringmove',     name: 'Blurring Movement',  kind: 'todo',    desc: 'Blur for a round whenever you move 10 ft. No movement here — awaiting a ruling on how it should read.' },
        { level: 12, key: 'quickling',        name: 'Quickling Bloodrage', kind: 'passive', haste: true, desc: 'While you bloodrage you are under Haste: an extra attack, +1 to hit, +1 AC and Reflex.' },
        { level: 16, key: 'onewithnature',    name: 'One with Nature',    kind: 'todo',    desc: 'Animals and plants do not attack you unless you strike first. Not in the engine yet.' },
        { level: 20, key: 'furyofthefey',     name: 'Fury of the Fey',    kind: 'boon',    boons: ['bane'], desc: 'When you bloodrage, name one kind of creature (the kind you are aiming at, or the most common in the room): your melee attacks are BANE against it, +2 to hit and +2d6+2 damage. A free action, once per bloodrage.' },
      ],
      spells: { 7: ['entangle'], 10: ['hideouslaughter'], 13: ['haste'], 16: ['confusion'] },
    },
  },
  infernal: {
    key: 'infernal', name: 'Infernal', icon: '🔥',
    blurb: 'Devil blood — a corrupting touch, hellfire and, in time, dark wings.',
    arcana: '+2 to the save DC of your charm spells (not modelled).',
    powers: [
      { level: 1,  key: 'corruptingtouch', name: 'Corrupting Touch',  kind: 'touchfear', desc: 'A melee touch attack (roll to hit touch AC, no save): a hit leaves the foe SHAKEN (−2 to hit and damage) for ½ your level rounds, at least 1. 3 + Cha uses per room. As the book has it.' },
      { level: 3,  key: 'infernalresist',  name: 'Infernal Resistances', kind: 'passive', resist: (l) => ({ fire: l >= 9 ? 10 : 5 }), desc: 'Fire resistance 5 (10 at 9), always on. (+2/+4 vs poison not typed yet.)' },
      { level: 9,  key: 'hellfire',        name: 'Hellfire',          kind: 'blast',   dtype: 'fire', maxTargets: 3, desc: 'A column of hellfire: your level d6 fire on up to 3 foes, Reflex half. Once per room (twice at 17, three times at 20).' },
      { level: 15, key: 'ondarkwings',     name: 'On Dark Wings',     kind: 'passive', fly: true, desc: 'Bat-like wings: you fly, always. Grounded foes cannot reach you.' },
      { level: 20, key: 'powerofthepit',   name: 'Power of the Pit',  kind: 'passive', immune: ['fire', 'poison'], resist: () => ({ acid: 10, cold: 10 }), desc: 'Immune to fire and poison; acid and cold resistance 10. Always on. (Seeing in darkness not modelled.)' },
    ],
    spells: { 3: ['protgood', 'protectionfromgood', 'protevil'], 5: ['scorchingray'], 7: ['suggestion'], 9: ['charmmonster'], 11: ['dominateperson'], 13: ['planarbinding'], 15: ['greaterteleport', 'teleportgreater', 'teleport'], 17: ['powerwordstun'], 19: ['meteorswarm'] },
    rager: {
      powers: [
        { level: 1,  key: 'hellfirestrike',   name: 'Hellfire Strike',    kind: 'strike',  dtype: 'fire', uses: (l) => l >= 12 ? 5 : 3, burstAt: 12, desc: 'A swift action: for one round your melee attacks are FLAMING, +1d6 fire on each hit. 3 uses per room. From 12th: 5 uses, and flaming burst (extra fire on a critical hit).' },
        { level: 4,  key: 'infernalresist',   name: 'Infernal Resistance', kind: 'passive', resist: (l) => ({ fire: l >= 8 ? 10 : 5 }), desc: 'Fire resistance 5 (10 at 8th). (+2 / +4 on saves against poison is not typed here.)' },
        { level: 8,  key: 'diabolicalarrog',  name: 'Diabolical Arrogance', kind: 'passive', saveVs: ['enchantment', 'fear'], desc: '+4 on saves against enchantment and fear effects.' },
        { level: 12, key: 'darkwings',        name: 'Dark Wings',         kind: 'passive', fly: true, desc: 'Batlike wings: you fly while you bloodrage. Grounded foes cannot reach you.' },
        { level: 16, key: 'hellfirecharge',   name: 'Hellfire Charge',    kind: 'todo',    desc: 'A charge carries Hellfire Strike for free. No charge here — nothing to model yet.' },
        { level: 20, key: 'fiendofthepit',    name: 'Fiend of the Pit',   kind: 'passive', constant: true, immune: ['fire', 'poison'], resist: () => ({ acid: 10, cold: 10 }), desc: 'Always, even outside a bloodrage: immune to fire and poison; acid and cold resistance 10. (Seeing in darkness not modelled.)' },
      ],
      spells: { 7: ['protgood', 'protectionfromgood', 'protevil'], 10: ['scorchingray'], 13: ['suggestion'], 16: ['fireshield'] },
    },
  },
  undead: {
    key: 'undead', name: 'Undead', icon: '💀',
    blurb: 'The grave calls — a frightening touch, cold resistance and the arms of the dead.',
    arcana: 'Your mind-affecting spells work on corporeal undead (not modelled).',
    powers: [
      { level: 1,  key: 'gravetouch',      name: 'Grave Touch',       kind: 'touchfear', desc: 'A melee touch attack (roll to hit touch AC, no save): a hit leaves the foe SHAKEN (−2 to hit and damage) for ½ your level rounds, at least 1. 3 + Cha uses per room. As the book has it.' },
      { level: 3,  key: 'deathsgift',      name: "Death's Gift",      kind: 'passive', resist: (l) => ({ cold: l >= 9 ? 10 : 5 }), desc: 'Cold resistance 5 (10 at 9), always on. (DR vs nonlethal not modelled — no nonlethal damage here.)' },
      { level: 9,  key: 'graspofthedead',  name: 'Grasp of the Dead', kind: 'blast',   dtype: 'slashing', maxTargets: 4, desc: 'Skeletal arms erupt from the ground: your level d6 slashing on up to 4 foes, Reflex half. Once per room (twice at 17, three times at 20).' },
      { level: 15, key: 'incorporealform', name: 'Incorporeal Form',  kind: 'todo',    desc: 'Become incorporeal for level rounds, 1/day. Not in the engine yet.' },
      { level: 20, key: 'oneofthedead',    name: 'One of the Dead',   kind: 'passive', immune: ['cold'], dr: R(5), desc: 'Immune to cold; DR 5/—. Always on. (Immunity to paralysis, sleep and nonlethal not modelled.)' },
    ],
    spells: { 3: ['chilltouch'], 5: ['falselife'], 7: ['vampirictouch'], 9: ['animatedead'], 11: ['wavesfatigue', 'wavesoffatigue'], 13: ['undeathtodeath'], 15: ['fingerofdeath'], 17: ['horridwilting'], 19: ['energydrain'] },
    rager: {
      powers: [
        { level: 1,  key: 'frightfulcharger', name: 'Frightful Charger',  kind: 'todo',    desc: 'A foe you hit on a charge is shaken for ½ your level rounds. No charge here — awaiting a ruling on what stands in for one.' },
        { level: 4,  key: 'ghoststrike',      name: 'Ghost Strike',       kind: 'todo',    desc: 'Your melee attacks are ghost touch. Incorporeal foes take weapon hits in full here already — nothing to model.' },
        { level: 8,  key: 'deathsgift',       name: "Death's Gift",       kind: 'passive', resist: () => ({ cold: 10 }), desc: 'Cold resistance 10. (DR against nonlethal damage not modelled — no nonlethal damage here.)' },
        { level: 12, key: 'frightfulstrikes', name: 'Frightful Strikes',  kind: 'todo',    desc: 'Once per bloodrage, for one round your hits leave foes shaken (the shaken become frightened). Not in the engine yet.' },
        { level: 16, key: 'incorporealrager', name: 'Incorporeal Bloodrager', kind: 'todo', desc: 'Once a day, become incorporeal. Not in the engine yet.' },
        { level: 20, key: 'onefootgrave',     name: 'One Foot in the Grave', kind: 'passive', constant: true, immune: ['cold'], desc: 'Always, even outside a bloodrage: immune to cold. (Immunity to paralysis, sleep and nonlethal damage not modelled.)' },
      ],
      spells: { 7: ['chilltouch'], 10: ['falselife'], 13: ['vampirictouch'], 16: ['enervation'] },
    },
  },
};

// ── DRACONIC, by dragon type (v3.37.187 — Toby: 'draconic chooses a type of dragon and that dictates type of
//    elemental damage and resistance so its important'). CRB table: the type sets the ENERGY (claws at 11th, the
//    resistance, the breath, the level-20 immunity, the arcana) and the breath SHAPE. No grid here, so a 30-ft
//    cone reaches up to 4 foes (as the breath always did) and a 60-ft line up to 2 (the engine's Lightning Bolt
//    convention). Stored key: 'draconic' is RED (every row saved before v187), the others 'draconic_<colour>'.
const DRAGONS = {
  black:  { energy: 'acid',        shape: 'line' },
  blue:   { energy: 'electricity', shape: 'line' },
  green:  { energy: 'acid',        shape: 'cone' },
  red:    { energy: 'fire',        shape: 'cone' },
  white:  { energy: 'cold',        shape: 'cone' },
  brass:  { energy: 'fire',        shape: 'line' },
  bronze: { energy: 'electricity', shape: 'line' },
  copper: { energy: 'acid',        shape: 'line' },
  gold:   { energy: 'fire',        shape: 'cone' },
  silver: { energy: 'cold',        shape: 'cone' },
};
const _BREATH_WORD = { fire: 'dragonfire', acid: 'acid', cold: 'frost', electricity: 'lightning' };
function draconic(colour) {
  const d = DRAGONS[colour], en = d.energy, cone = d.shape === 'cone';
  return {
    key: colour === 'red' ? 'draconic' : 'draconic_' + colour, name: `Draconic (${colour} — ${en}, ${d.shape})`, icon: '🐉',
    dragon: colour, energy: en, arcanaDtype: en,
    blurb: `A ${colour} dragon in the family tree: claws, scales, a breath of ${_BREATH_WORD[en]} and, in time, wings.`,
    arcana: `Your ${en} spells deal +1 damage per die rolled (sorcerers only, as the book has it).`,
    powers: [
      { level: 1,  key: 'dragonclaws',  name: 'Claws',              kind: 'claws',   dtype: en, desc: `Grow claws and attack: two claw attacks at your full attack bonus, 1d4 + Strength each (1d3 if you are Small). They count as magic from 5th level, deal 1d6 (1d4 Small) from 7th, and carry +1d6 ${en} from 11th. Each use is one round of claws; 3 + Cha rounds per room. As the book has it.` },
      { level: 3,  key: 'dragonresist', name: 'Dragon Resistances', kind: 'passive', resist: (l) => ({ [en]: l >= 9 ? 10 : 5 }), ac: (l) => l >= 15 ? 4 : l >= 9 ? 2 : 1, desc: `${en[0].toUpperCase() + en.slice(1)} resistance 5 and +1 natural armor (10 and +2 at 9th, +4 natural armor at 15th), always on.` },
      { level: 9,  key: 'breathweapon', name: 'Breath Weapon',      kind: 'blast',   dtype: en, maxTargets: cone ? 4 : 2, desc: cone ? `A 30-ft cone of ${_BREATH_WORD[en]}: your level d6 ${en} on up to 4 foes, Reflex half. Once per room (twice at 17, three times at 20).` : `A 60-ft line of ${_BREATH_WORD[en]}: your level d6 ${en} on up to 2 foes (a line catches fewer than a cone, as Lightning Bolt does here), Reflex half. Once per room (twice at 17, three times at 20).` },
      { level: 15, key: 'dragonwings',  name: 'Wings',              kind: 'passive', fly: true, desc: 'Leathery wings: you fly, always. Grounded foes cannot reach you.' },
      { level: 20, key: 'powerofwyrms', name: 'Power of Wyrms',     kind: 'passive', immune: [en], desc: `Immune to ${en}, always on. (Immunity to paralysis and sleep, and blindsense 60 ft, not modelled.)` },
    ],
    spells: { 3: ['magearmor'], 5: ['resistenergy', 'resist' + en], 7: ['fly'], 9: ['fear'], 11: ['spellresistance'], 13: ['formofthedragon1', 'formdragon1'], 15: ['formofthedragon2', 'formdragon2'], 17: ['formofthedragon3', 'formdragon3'], 19: ['wish'] },
    rager: {
      powers: [
        { level: 1,  key: 'dragonclaws',  name: 'Claws',              kind: 'claws',   dtype: en, desc: `While bloodraging you have claws: two claw attacks at your full attack bonus, 1d6 + Strength each (1d4 if you are Small), as often as you like. They count as magic from 4th level, deal 1d8 (1d6 Small) from 8th, and carry +1d6 ${en} from 12th. As the book has it.` },
        { level: 4,  key: 'dragonresist', name: 'Draconic Resistance', kind: 'passive', resist: (l) => ({ [en]: l >= 8 ? 10 : 5 }), ac: (l) => l >= 16 ? 4 : l >= 8 ? 2 : 1, desc: `${en[0].toUpperCase() + en.slice(1)} resistance 5 and +1 natural armor (10 and +2 at 8th, +4 natural armor at 16th).` },
        { level: 8,  key: 'breathweapon', name: 'Breath Weapon',      kind: 'blast',   dtype: en, maxTargets: cone ? 4 : 2, uses: (l) => l >= 20 ? 3 : l >= 16 ? 2 : 1, desc: (cone ? `A 30-ft cone of ${_BREATH_WORD[en]}: your level d6 ${en} on up to 4 foes` : `A 60-ft line of ${_BREATH_WORD[en]}: your level d6 ${en} on up to 2 foes`) + ', Reflex half (DC 10 + ½ level + Con). Once per room (twice at 16th, three times at 20th).' },
        { level: 12, key: 'dragonwings',  name: 'Dragon Wings',       kind: 'passive', fly: true, desc: 'Leathery wings: you fly while you bloodrage. Grounded foes cannot reach you.' },
        { level: 16, key: 'dragonform',   name: 'Dragon Form',        kind: 'todo',    desc: 'Take the form of your dragon when you bloodrage (Form of the Dragon II). Not in the engine yet.' },
        { level: 20, key: 'powerofwyrms', name: 'Power of Wyrms',     kind: 'passive', constant: true, immune: [en], desc: `Always, even outside a bloodrage: immune to ${en}. (Immunity to paralysis and sleep, and blindsense 60 ft, not modelled.)` },
      ],
      spells: { 7: ['shield'], 10: ['resistenergy', 'resist' + en], 13: ['fly'], 16: ['fear'] },
    },
  };
}
const DRAGON_KEYS = Object.keys(DRAGONS);   // the book's table order: chromatic, then metallic
const BLOODLINES = {};
for (const k of Object.keys(_BASE)) {
  BLOODLINES[k] = _BASE[k];
  if (k === 'destined') for (const c of DRAGON_KEYS) { const b = draconic(c); BLOODLINES[b.key] = b; }   // the ten dragons sit where 'draconic' always sat
}

const BLOODLINE_KEYS = Object.keys(BLOODLINES);
// HOUSE RULE (Toby, ruling Q19, 2026-11-18: 'we generally replace Olbryn's weird bloodline spells with
// electricity/time/teleport type spells. I like to give Josh some choices.'). Josh chose on 2026-11-30, one spell
// level at a time: Shocking Grasp for Burning Hands, Scorching Ray kept, Haste for Protection from Electricity
// (Communal), Dimension Door / Teleport / Chain Lightning for Elemental Body I-III, Elemental Body IV kept 'for now'
// (the engine has ONE Elemental Body, a 4th-level spell — it is the fallback candidate), Stormbolts (APG) for Summon
// Monster VIII, Time Stop for Elemental Swarm. Keyed by player id; it applies only while that character holds the
// named bloodline as a SORCERER (a bloodrager reads the ACG `rager` table). Everyone else with the elemental
// bloodline keeps the book's list.
const BONUS_SPELL_SWAPS = {
  olbryn: { bloodline: 'elemental', spells: { 3: ['shockinggrasp'], 5: ['scorchingray'], 7: ['haste'], 9: ['dimensiondoor'], 11: ['teleport'], 13: ['chainlightning'], 15: ['elementalbody4', 'elementalbody'], 17: ['stormbolts'], 19: ['timestop'] } },
};
/** Normalize any stored value to a real bloodline key or 'none'. */
const bloodlineKey = (k) => (k && BLOODLINES[String(k).toLowerCase()]) ? String(k).toLowerCase() : 'none';
const bloodlineName = (k) => (BLOODLINES[bloodlineKey(k)] || {}).name || 'None';
/** A SORCERER's bonus-spell table (class level → candidate keys) for this bloodline: the character's ruled swap
 *  (BONUS_SPELL_SWAPS, by player id) when it names this bloodline, else the bloodline's own book list. */
function bonusSpellsFor(k, playerId) {
  const bl = BLOODLINES[bloodlineKey(k)]; if (!bl) return {};
  const sw = BONUS_SPELL_SWAPS[String(playerId || '').toLowerCase()];
  return (sw && sw.bloodline === bl.key) ? sw.spells : (bl.spells || {});
}
/** Picker rows for the lobby (pf1meta): key, name, icon, blurb, the power names by level. */
function bloodlineList() {
  return [{ key: 'none', name: 'None (no bloodline)', icon: '—', blurb: 'The engine’s old model: one extra free spell pick per spell level, no powers.' }]
    .concat(BLOODLINE_KEYS.map(k => { const b = BLOODLINES[k]; return { key: k, name: b.name, icon: b.icon, blurb: b.blurb, powers: b.powers.map(p => `${p.level}: ${p.name}${p.kind === 'todo' ? ' (not yet)' : ''}`), ragerPowers: (b.rager ? b.rager.powers : []).map(p => `${p.level}: ${p.name}${p.kind === 'todo' ? ' (not yet)' : ''}`) }; }));
}
/** Which classes pick a bloodline. v3.37.170 (Tobias: 'bloodragers utilize them too'): the bloodrager picks from the
 *  same list. v3.37.188: a bloodrager reads the bloodline's `rager` table (the ACG ladder, 1/4/8/12/16/20), a sorcerer
 *  its `powers`; a picked bloodline replaces the generic Bloodline Surge. */
const bloodlineClasses = ['sorcerer', 'bloodrager'];

module.exports = { BLOODLINES, BLOODLINE_KEYS, DRAGONS, BONUS_SPELL_SWAPS, bloodlineKey, bloodlineName, bonusSpellsFor, bloodlineList, bloodlineClasses };
