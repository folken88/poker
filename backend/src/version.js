// Folken Poker — created and designed by Tobias Merriman; co-developed with Josh Morrison, whose testing, reports, questions and ideas shaped the dungeon, the bots and the whole play-by-ear layer; engineering by Claude Code (Anthropic).
//
// Folken Poker — the ONE app version (semver). The boot log, /api/health,
// /api/version and the client topbar all read this. MANDATE (Tobias 2026-07-03):
// bump MINOR for each feature batch, PATCH for fix-only batches, and note the
// change in one line below. Newest first; keep each line short.
//
//  3.37.92 2026-07-27 THE PAD JOSH COULDN'T REACH + FLAME DOCTRINE + CELEB THROWS RAYS. (1) Josh:
//                     "I see only a challenge button" — server-side the cavalier pad was CORRECT
//                     (verified live), but Glorious Challenge/Tactician sat at slots 10-12 behind
//                     eight generic maneuvers and the blind numpad reaches NINE. Signature actions
//                     now lead: Attack=1, Challenge=2, Tactician=3, Glorious=4 (Blaze appears at 15).
//                     (2) FLAME DOCTRINE for bot Gweyir (Tobias): build the streak on the weakest
//                     reachable foe, then at 2+ stacks TURN on the biggest target; and he eases
//                     Power Attack OFF at 2+ stacks — the morale damage is already huge, protect the
//                     to-hit. (3) Run dapper-marmot room 10 analyzed: futility ledger WORKED (Femmik
//                     quit the failed dispel after exactly 2), but Celeb whiffed melee at an AC-31
//                     boss rounds 6-8 and died to Magic Missiles — his at-will was the cleric HAMMER.
//                     Theurge at-will is now the caster cantrip (ranged touch). His Shield trigger
//                     was fine (witch IS arcane) — he was out of 1st-level arcane slots, which is
//                     just PF1. (4) silent-pickle "crash": server logs show the room CLEARED, then a
//                     connection drop — no server error; client-side hang or network, watching for
//                     a repeat.
//  3.37.91 2026-07-26 TEAMWORK FEATS (Tobias: "5-10 that would work well in our dungeon... usable by
//                     anyone"). Eight PF1 APG/UC feats on existing engine hooks, granted by class/
//                     level tables (pf1data/feats TEAMWORK). THE PAIRING RULE keeps the PF1 soul: a
//                     feat is live only while ANOTHER living hero also has it — except inquisitors,
//                     whose Solo Tactics (RAW) works alone. The eight: OUTFLANK (flank +4, crits give
//                     a paired ally a free strike), PRECISE STRIKE teamwork (+1d6 while flanking),
//                     LOOKOUT (never flat-footed at the door), SHAKE IT OFF (+1 saves per paired ally,
//                     cap +3), BROKEN WING GAMBIT (a foe that hits you eats a paired ally's AoO),
//                     COORDINATED MANEUVERS (+2 CMB incl. BREAKING grapples — the Scraper answer),
//                     SHIELDED CASTER (+4 concentration casting grappled), ALLIED SPELLCASTER
//                     (+2 CL vs SR — the pit-fiend answer). Active feats show as buff-strip chips
//                     (L/B keys speak them); triggered ones (Outflank/Broken Wing) narrate their
//                     strikes. domtest 102 pins grants, pairing, Solo Tactics and all 8 wire-points.
//  3.37.90 2026-07-26 ORDER OF THE FLAME = PF1 RAW (Tobias posted the order's full text: "make our
//                     game match pf1 everywhere we possibly can"). (1) Glorious to-hit REVERTED —
//                     RAW grants melee DAMAGE only (the .89 +1/stack was a house rule; one line
//                     restores it if wanted). Prince parity reverted too. (2) Glorious math counts
//                     challenges ISSUED (kills+1): the FIRST glorious is already +2 morale dmg/−2 AC;
//                     the RAW example (3rd = +6/−6, +11 total dmg at L5) now falls out exactly.
//                     Kill announces speak the NEXT challenge's numbers. (3) NEW RAW rule: an active
//                     Challenge costs −2 AC vs every attacker EXCEPT the quarry (_foeTargetAC gains
//                     the attacker — the S1b chokepoint made this a 1-line rule). (4) Challenge
//                     uses/room now RAW: 1, +1 at L4 and every 3 thereafter (was 1+1/4 levels) —
//                     JOSH READ HIS SHEET RIGHT ("every three levels") and I told him he misread;
//                     the formula was wrong, not him. Foolhardy Rush (L2 passive) / hero Daunting
//                     Success (L8, live since crits exist) / Blaze of Glory (L15) audited: already
//                     present and RAW-shaped.
//  3.37.89 2026-07-26 THE CAVALIER BATCH + HONEST DETECT EVIL (Josh runs jumbled-pebble +
//                     golden-biscuit; Tobias's Flame-cavalier doctrine). (1) DETECT EVIL was marking
//                     EVERY foe smite-able — neutral machines and good celestials included — lying as
//                     intel and contradicting the Heavenly Host design. Now marks only truly-evil
//                     foes and SAYS how many do NOT radiate ("no purchase for your smite there").
//                     Hero nerf vs neutrals, named here. (2) GLORIOUS CHALLENGE stacks now grant
//                     +1 TO HIT each (with the +2 damage / -2 AC) — Tobias: "whap easy foes to build
//                     charges, then go after the hardest-to-hit target." Kill announces speak the
//                     full running total; the L-readout chip shows the numbers; enemy prince gets the
//                     same to-hit (parity). (3) NEW: TACTICIAN — Coordinated Strike (ALL cavaliers,
//                     the first PF1 teamwork-tactics slice): standard action, rest of room, every
//                     ALLY hits the cavalier's CHALLENGED foe at +2 (1/2/3 uses at L1/9/17).
//                     Synergizes with the challenged hot-list chip. Josh's Challenge-uses question:
//                     1 + 1 per 4 levels (L5 = 2/room) — the sheet was right, his read of it wasn't.
//  3.37.88 2026-07-25 ENEMIES CAN CRIT NOW (Josh, verbatim: "it seems kind of stupid to only allow
//                     me to crit while not allowing the enemy to get a lucky shot" — task #61 closed
//                     his way). PF1 shape: nat 20 threatens, confirmation roll vs the same AC, x2
//                     damage; ~2.5% of enemy hits. Every attack surface narrates it (CRITS /
//                     CRITICALLY BITES / CRITICALLY rips) so it's audible blind. Daunting Success
//                     (sahuagin prince) comes ALIVE — it was dead code without crits. Elemental
//                     Body's crit immunity is back and REAL (opts.critImmune). Plus ADAPTIVE DISPEL
//                     ECONOMICS (Josh's pushback): vs a warded AC-38+ foe — the pit-fiend class —
//                     stripping ANY pre-cast ward now rates the turn ("if the +15 BAB fighter can't
//                     hit, peeling mage armor becomes a priority"); ordinary foes keep the old
//                     attack-don't-peel rule. Summon Devil counts confirmed working as designed
//                     (I-III + VI roll multiples of lesser devils; IV/V/VII trade count for ONE
//                     strong devil — shiny-penguin's lone Barbed Devil was a 1 on VI's 1d3).
//  3.37.87 2026-07-25 STABILIZATION S1b (plan extended with approved phases S4-S6: semantic events /
//                     trait-driven resolution / enemy-caster unification — docs/project/
//                     STABILIZATION-PLAN.md). _foeTargetAC = THE one effective-AC stack for foe
//                     attacks on heroes; was copy-pasted 3x with DRIFTING terms — melee applied the
//                     stunned -2 / slowed -1 penalties, the chain-hook and vampiric spellstrike
//                     didn't. Unified on the full list (rules-correct; slight foe buff vs CC'd
//                     heroes). Hook + spellstrike rolls now go through the _foeSwing chokepoint too.
//  3.37.86 2026-07-24 ELEMENTAL BODY KEPT ITS PROMISES CHECKED (Josh, run dapper-moose: "make sure
//                     it's applying and working correctly according to the rules"). Audit of the five
//                     promised immunities: stun ✓ (shout/gaze), melee-rider paralysis ✓, but HOLD
//                     spells ignored it — a body of raw element cannot be paralyzed, so Hold Monster/
//                     Person now slide off (both caster paths; counts as permanently futile so the
//                     caster stops trying), sicken guard added, and "immune to crits" was promising
//                     NOTHING (enemy attacks never roll crits in this engine — logged as task #61,
//                     which also means the sahuagin prince's Daunting Success has never fired). The
//                     cast line now SPEAKS the protections instead of a bare "uses Elemental Body!"
//                     — he cast it twice blind with no idea what it granted.
//  3.37.85 2026-07-24 SPELL-ADAPTATION BATCH 1 — 18 CRB/UM "low hanging fruit" spells (Tobias: "look
//                     for spells that very easily translate… for clerics/druids/wizards/bards/
//                     everyone"). All expressible with EXISTING effect handlers; class lists read
//                     from the content DB (PZO1110/PZO1117). Three one-line save_debuff arms unlock
//                     conditions the engine already tracks: shaken (e.sickened), blinded (e.blinded),
//                     dazed (e.stunned=1). NEW: Doom, Ray of Enfeeblement, Enlarge Person, Blindness,
//                     Daze Monster, False Life, Flame Blade, Stinking Cloud, Magic Vestment, Sleet
//                     Storm, Force Punch (UM — the wizard/magus version of Jason's Force Push),
//                     Air Walk (the divine Fly), Divine Power, Ice Storm, Shout, Unholy Blight (the
//                     dark Holy Smite — bites the Heavenly Host), Call Lightning Storm, Righteous
//                     Might. Injected per real PF1 class/levels (cleric/druid/wizard/sorcerer/bard/
//                     inquisitor/magus; theurge inherits cleric); PRIORITY lists updated so default
//                     preps + bot AI use them. domtest 96 pins the batch.
//  3.37.84 2026-07-24 HERO AI LEARNS FROM FAILURE + PROTECTS ITSELF (Josh's tactics reports, runs
//                     clever-ferret + golden-panda + lucky-puffin; task #56). (1) FUTILITY LEDGER
//                     (_ccLedger, per-hero per-ROOM, lazily re-keyed by depth — no reset-list wiring):
//                     bots stop re-rolling proven-bad bets. Dispel: 2 FAILED checks vs a foe → that
//                     foe stops being "worthy" this room (Femmik +18 vs the Pit Fiend's DC 32, 4 in a
//                     row). Slow / Hideous Laughter / charm / dominate / save-or-die: 2 attempts at a
//                     foe (success makes it ineligible anyway, so attempts ≈ failures) → leave it out
//                     of the target pool. Mirrors the enemy-side _holdResists (v3.37.83).
//                     (2) SELF-PRESERVATION: a caster under 45% HP spends the turn NOT dying — one
//                     defensive self-cast per room (Greater Invis > Displacement > Mirror Image >
//                     Stoneskin > Fire Shield, whichever the kit has). "Celeb never casts invis even
//                     when it would save his ass" — now he does; so would Draymus in the scraper room.
//  3.37.83 2026-07-24 REESE GETS HIS SPELLBOOK BACK + THE PIT FIEND STOPS BEING A HOLD-BOT (Josh runs
//                     nimble-puffin / clever-ferret / golden-panda, all read first). (1) THE MAGUS WAS
//                     MISSING from slotsFor AND loadouts.PRIORITY → buildDefaultPrepared returned {} →
//                     castableKeys EMPTY → every one of Reese's 23 slvl spells (Shield, Mirror Image,
//                     Haste, Fly, Stoneskin, Disintegrate, Chain Lightning…) was filtered out server-
//                     side: no Spellbook button, nothing anywhere — most of why "Reese feels flat".
//                     Fixed: magus rides the INQ per-day table (PF1-identical) + a defense-first
//                     priority list; the default prep, Spellbook button and K prepare menu all light
//                     up via the existing pipeline. (2) LEVEL-UP GAINS split correctly for the magus:
//                     spellstrikes → "new IMBUED SHOTS on your action pad", slvl spells → "new spells
//                     in your SPELLBOOK" (my .81 relabel called everything an imbued shot — Josh
//                     checked the imbue menu and rightly found no Disintegrate). (3) ANTI-HOLD-BOT
//                     FUTILITY: _lichCast's Hold-a-bruiser branch fires FIRST and returns, so vs a
//                     high-Will martial who kept saving (Azwraith +23 vs DC 22) the Pit Fiend cast
//                     Hold Monster EVERY round for 61 rounds and never reached its fireball/cone/
//                     chain-lightning artillery. Now 2 resists by a hero (or one SR turn) = stop
//                     betting on them; all bruisers futile → it BLASTS. Boss fights get shorter and
//                     meaner. (4) RUN CODENAMES no longer repeat within a server process (reroll on
//                     collision; cross-restart repeats stay possible — timestamps disambiguate).
//  3.37.82 2026-07-23 STABILIZATION S1a (plan: docs/project/STABILIZATION-PLAN.md, Tobias: "stabilize
//                     & optimize, go for it"). New _foeSwing/_foeMissText CHOKEPOINT in enemyAI: THE
//                     one place an enemy attack roll gets its sound (pool > single+ranged-miss rule >
//                     archetype) and its ranged/melee verbs — previously copy-pasted at the enemy-vs-
//                     hero and enemy-vs-summon sites, which is exactly how they drifted (the Erinyes
//                     "smashes your Ghoul while a bow twangs" bug class). Both generic sites rewired;
//                     hook/spellstrike (bespoke flavor) and the Dungeon.js dominated/party-summon
//                     blocks are S1b/S1c. One deliberate narration change: summon melee miss
//                     "swings at your X — and misses" → "misses your X" (unified, terser). domtest 93
//                     ratchets the chokepoint so the duplication can't come back.
//  3.37.81 2026-07-23 THE LUCKY-PUFFIN / PROUD-WAFFLE / SHIELDED-LANTERN BATCH — every item read from
//                     Josh's named run logs first. (1) DOMAIN PASSIVES VISIBLE: switching Jason to
//                     Liberation+Healing made his domains "disappear completely" — those domains grant
//                     PASSIVES with no pad button. Passive domains now push a free dominfo pad entry
//                     (speaks live status, freeAction), and a domain CHANGE is announced when it lands
//                     at the next door. (2) FREEDOM OF MOVEMENT is now a real castable spell (cleric
//                     prepared L7, inquisitor spontaneous L10; theurge inherits): caster-level pool of
//                     shrugged grapples/hooks/holds via the same _fomSpend as Liberation; casting on a
//                     grappled ally frees them instantly; fades between rooms. (3) ERINYES VS SUMMONS:
//                     the enemy-vs-summon path said "smashes/swings" even for archers while the bow
//                     sound played (proud-waffle) — verb now follows e.ranged (shoots / shot flies
//                     wide), and "your undead X" → "your X" (devil summons exist). (4) HELD-FLYER
//                     GRAPPLE EXPLAINED: a grounded ogre grappling flying Reese was the held-flyer
//                     grounding rule working — the grapple line now says "held rigid mid-air, they
//                     hang in easy reach". (5) DISPEL NAMES WHAT REMAINS: "clears paralysis (but they
//                     are STILL stunned — that's physical, beyond dispel)" — no more cleared-then-
//                     skipped mystery. (6) CHALLENGED chip on enemy conditions: hot-list + picker now
//                     speak "challenged" so a cavalier knows their sworn foe still stands
//                     (shielded-lantern). (7) MAGUS LEVEL-UPS say "new IMBUED SHOTS on your action
//                     pad" instead of "spells" — Reese's L16 "spells" sent Josh hunting for a
//                     spellbook a magus doesn't have.
//  3.37.80 2026-07-22 PITCH JITTER = WEAPON ATTACKS ONLY (Tobias: "don't alter the pitch of spell
//                     noises, they are distinct enough. just weapon attacks."). The ±10% speed+pitch
//                     jitter from .79 was hitting EVERY clip, including spell casts — which are one-offs
//                     and already distinct, so shifting their pitch only muddied them. Now gated behind
//                     _JITTER_SND (client playDungeonSound): only the WEAPON-IMPACT pools that REPEAT
//                     blow-after-blow jitter (sword/flesh/whiff hits + the archetype beast/undead/
//                     construct pools). Spells, guns, and named signature sounds play at true pitch.
//  3.37.79 2026-07-22 FOES SOUND DIFFERENT NOW — combat SFX diversity + normalization (Tobias, for
//                     Josh's aural observability). Before, ~86% of the 380 monsters had NO distinct
//                     attack sound and fell back to ONE generic flesh-thunk, so a Medusa Sorceress,
//                     Archer, and Swashbuckler in one room were indistinguishable by ear. Three parts:
//                     (1) 14 more clips pulled from the foundry-media library into /audio (crunchy
//                     sword variants, wolf/bear bites, bone slam, zombie growl, metal clank). (2)
//                     ARCHETYPE HIT POOLS in combat.js + enemyAI `_foeHitSound(e)` — a foe with no
//                     explicit sound now hits with a pool chosen by e.type: undead = dry bone/moan,
//                     construct = metal & current, beast/dragon = teeth & claws, humanoid = varied
//                     weapon impacts. (3) ±10% SPEED+PITCH JITTER per clip (client playDungeonSound,
//                     preservesPitch=false) so even the same clip varies each time — a stream of hits
//                     reads as many blows, not a loop. Plus a per-clip GAIN table trimming the baked-
//                     hot Tarkov gun samples and lifting the quiet ones ("some SFX get lost in the
//                     shuffle"). domtest 90 pins the pools + that every referenced clip exists on disk.
//  3.37.78 2026-07-22 THE TWO BUGS I ACTUALLY MISSED, now read from the logs Josh gave me. (1) TILDE
//                     DOUBLE-FIRE — the real "won't stay on" bug (not the v3.37.77 earcon cosmetic).
//                     VoiceOver double-dispatches a keypress and toggle() had no re-entry guard, so
//                     one press flipped ON then OFF. Added a 350 ms debounce → one physical press =
//                     one net flip. (2) INVISIBILITY DID NOTHING vs melee/grapple — run nimble-gecko
//                     PROVES it: Gearsman Scrapers grappled GREATER-INVISIBLE J'Mal/Draymus on
//                     straight rolls (`d20 +21 vs AC 37`), zero concealment miss. PF1: attacking a
//                     totally-concealed (invisible) target is a 50% miss unless you can see the
//                     unseen. New `_concealed(e, target)` gates enemy melee, grapple/trip/bull-rush,
//                     the chain HOOK, and Magic Missiles — 50% whiff vs an invisible hero (foes with
//                     true-seeing / blindsense / see-invisibility still connect; a foe already
//                     GRAPPLING the hero keeps crushing — contact beats concealment). Mass invisibility
//                     now actually halves incoming hits. domtest 89. (NOTE to self: I lectured Josh on
//                     regular-vs-greater invis instead of grepping the run he named — he was right and
//                     I was wrong. Read the log first, always.)
//  3.37.77 2026-07-21 BLIND-MODE FEEDBACK BATCH (Josh). (1) TILDE TOGGLE — blind mode ON and OFF now
//                     make DISTINCT sounds (a rising tone vs a falling tone). Both used the same blip,
//                     so on first login (before TTS voices load and the spoken "Blind support on"
//                     fires) Josh couldn't tell which state he was in and over-pressed: "I have to hit
//                     tilde 2 to 6 times for it to turn on and STAY ON." Now it's unmistakable by ear,
//                     no working TTS required. (2) DISPEL only offers what it can actually strip — the
//                     ally target list dropped grapple/stun/sickness (PHYSICAL, not spell effects), so
//                     it no longer offers a grappled ally the server then refuses ("it says I can
//                     strip grapple but won't let me"). (3) TURN CUE says WHY a turn is lost: a Held /
//                     Paralyzed / Stunned / Asleep hero now hears "your turn — but you are held and
//                     lose it" instead of a bare "your turn" then a silent skip. Run cozy-otter:
//                     Gabriel was Hold-Monstered repeatedly and an ally dispelled it a beat later, so
//                     his D readout showed clean and the skip looked random.
//  3.37.76 2026-07-21 LOOT BANK STAYS PUT + CAVALIER CHALLENGE IS A SWIFT ACTION (Josh, detailed
//                     loot-bank report + run mellow-missile). (1) LOOT BANK, three blind-mode fixes
//                     off his precise VoiceOver walkthrough: the bank no longer auto-closes on an
//                     outside click (VO+Space on any element was dismissing it — "that window just
//                     disappears if I disengage with it at all"); the 🎒 toggle now only OPENS /
//                     re-engages, never closes (he couldn't tell the bank was still open after a buy,
//                     so his "reopen" tap was closing it — the two-click dance); and re-opening an
//                     already-open bank no longer rebuilds its innerHTML (which reset his VO cursor to
//                     the top). Close is the ✕ or Escape. Sighted play unchanged. (2) CHALLENGE: PF1
//                     Challenge is a SWIFT action, and the AI already challenges-and-strikes in one
//                     round — but the PLAYER path ate the whole turn ("it acted like a taunt, I
//                     couldn't attack the thing I challenged"). Added freeAction:true so a player
//                     cavalier challenges AND still attacks; the room-use limit is unchanged, and the
//                     bot (which inlines its own challenge) is untouched. domtest 88.
//  3.37.75 2026-07-21 A STRAY ENTER NO LONGER ENDS YOUR RUN + domain powers named for the RIGHT domain
//                     (Josh, runs brave-walnut / cursed-musket). (1) RUN-ENDING BUTTONS: casting Fly
//                     on an ally, then pressing Enter for "best target", "just exited me out of the
//                     dungeon" — VoiceOver's Return ACTIVATES whatever button holds its cursor, and
//                     Leave / Bail / Cancel are one-click exits, so a stray Enter during a spoken
//                     prompt nuked the run. In blind mode those three now need a SECOND click within
//                     4s to confirm (first click just arms + warns); sighted play untouched. (2)
//                     DOMAIN POWER NAMES: DOMAIN_POWERS is keyed by KIND, and Fire+War are both
//                     'smite', Law+Luck both 'reroll' — so Jason's Fire+Law domains showed on the pad
//                     as "Battle Rage" (War) and "Good Fortune" (Luck). Mechanically right, wrong
//                     names. _domainSetup now re-labels each power with the PICKED domain's own
//                     name/icon/key: Fire → "Fire Bolt", Law → "Touch of Law", matching the picker.
//                     (Note for Josh: swapping to Liberation/Healing shows NO pad power because those
//                     grants are passive/auto by design, not a bug.) domtest 87.
//  3.37.74 2026-07-21 THE BONE DEVIL LEAVES THE TARGET PICKER FOR GOOD + entry list matches the hot
//                     list (Josh, runs mellow-walnut / golden-biscuit / invisible-biscuit, 100%
//                     confirmed: "Jason's bone devil is still appearing in the hot list… I meant to
//                     attack an Elite Greenbrier, it shot at some flying thing that wasn't even my
//                     list"). ROOT CAUSE: v3.37.64 filtered ally SUMMONS + darkness out of aliveE and
//                     every spoken list, but the blind NUMBER-KEY picker (client.js) still rebuilt its
//                     OWN unfiltered `alive`, so the number he PRESSED indexed a different list than
//                     the one he HEARD — the devil kept a slot and shifted every foe's number. The
//                     picker now reuses aliveE, so hear-number == press-number. Same unfiltered leak
//                     fixed in the SIGHTED number-select and the enemy-grid layout count. ALSO: the
//                     room-ENTRY readout now speaks the same deadliest-first NUMBERED list as F / the
//                     hot list (was a grouped "5 sorceresses, 3 archers" tally whose numbers matched
//                     nothing — "I can't use that information"). ALSO: loot-bank open now re-focuses
//                     on the next frame — VoiceOver ignores a focus() fired inside its own activation,
//                     which is why the bank needed the click-away-click-back dance to appear (best-
//                     effort VO fix; awaiting Josh's confirmation).
//  3.37.73 2026-07-20 RUNS OPEN ONE CR EASIER (Tobias: "lower starting-point difficulty by 1 CR… Josh
//                     is playing high level characters and getting smacked around in the first 1 or 2
//                     rooms; the game would be more fun if it started 1 CR lower, so your first round
//                     has a higher chance of success, and the others increase from that starting
//                     point"). Difficulty auto-scales with party level — a L13 party met CR-13 rooms
//                     from room ONE. The ramp ORIGIN now sits one CR lower (new `_baseCR()` =
//                     minLevel − 1 + depth/4), so that party opens at CR 12 and climbs from there.
//                     The ramp SHAPE is untouched: still +1 CR every 4 depths, still +2 for a boss.
//                     LEVEL-1 PARTIES ARE UNAFFECTED — 1 − 1 = 0 and the existing Math.max(1, …) floor
//                     pins them at CR 1 exactly as before. Boss-room minion budgets share the same
//                     origin (they had a hand-rolled duplicate of the formula that would have drifted).
//                     Evidence: run jolly-gecko put TWELVE foes (5 of them sorceresses) against Josh's
//                     four heroes in room 2 — see domtest 85.
//  3.37.72 2026-07-20 CODENAMES BECOME IN-JOKES (Tobias: "the codenames can be cheeky cute references
//                     to previous patches or complaints"). The run-name word lists now call back to
//                     our own bug history — silent-musket (the Holy Gun that fired in silence),
//                     unerring-missile ("magic missile that just don't fucking miss"), scrambled-
//                     dumpling (the out-of-order narrator + the TINY DUMPLING mixup), grumpy-goat
//                     ("I just kept hearing goats"), sneaky-devil (Jason's summons squatting on the
//                     target list), flying-harpy, shielded-*, stale-* … The speech-safety rule still
//                     wins: no near-homophones, nothing obscure, since Josh round-trips these through
//                     TTS and dictation. domtest asserts both (banned-word list + the callbacks
//                     survive). VERIFIED same version, no code change needed: PF1 Shield is already
//                     wizard/magus/sorcerer only, self-only, +4 AC, and divine casters get Shield of
//                     Faith (deflection) which correctly does NOT stop Magic Missile — the v3.37.71
//                     immunity keys on the arcane `shield` buff alone. NOTE: enemies have no dispel-a-
//                     hero-buff path at all today, so Shield being dispellable is moot in practice.
//  3.37.71 2026-07-20 SHIELD ACTUALLY STOPS MAGIC MISSILE — for HEROES too (Josh, run tidy-dumpling:
//                     "our spell casters are too dumb to cast Shield... magic missile that just don't
//                     fucking miss"). The new run-codename log proved him right on every count, and
//                     found TWO faults. (1) PARITY BUG: a hero's Magic Missile has always bounced off
//                     a shielded FOE (abilities.js `e.shieldUp`), but the enemy→hero path never
//                     checked — a shielded hero still ate every unerring dart. The harpies' own
//                     precast Shield blocked the party's missiles while the party had no such
//                     protection; Tar Baphon (L14 wizard) died to two volleys. `_enemyMissiles` now
//                     honours the hero's Shield. (2) AI GAP: the buff "potency floor" writes off a
//                     lvl-1 buff for a high-level caster ("a L12 wizard opens Stoneskin, never
//                     Shield") — correct normally, fatal against six arcane casters, where Shield's
//                     worth is MM immunity, not +4 AC. heroAI now casts Shield REACTIVELY when arcane
//                     foes are up (same carve-out Protection from Fire already had). Also: dropped
//                     'tidy' + obscure critters from the codename lists — Josh heard "tidy-dumpling"
//                     as "TINY DUMPLING", so near-homophones break the very lookup they enable.
//  3.37.70 2026-07-19 RUN CODENAMES + FULL COMBAT LOG (Tobias: "name each session 'pickle session' so
//                     Josh just says 'it was pickle session and the fighter grappled a flying dragon'
//                     and you both know you're talking about the same run"). Each dungeon run (a fresh
//                     Dungeon instance) now gets a two-word codename (adj-noun, e.g. "pickle-otter"),
//                     SPOKEN to blind players when the run starts + shown on the dungeon meta line +
//                     re-askable via the "run" voice command. AND: every narration line (`_note`) is
//                     now PERSISTED to dungeon.jsonl stamped with the codename — previously the
//                     blow-by-blow (grapples, trips, flying-state, hit/miss) lived only in memory and
//                     died with the run, so a report like "swashbuckler grappled flying Reese" was
//                     unverifiable. Now `grep pickle-otter dungeon.jsonl` yields the exact server-side
//                     truth. Turns fuzzy through-scrambled-audio reports into ground truth we can read
//                     instead of guess at. domtest 83 guards the codename + log wiring.
//  3.37.69 2026-07-19 BLIND MODE ANNOUNCES THE BUILD ONCE AT STARTUP (Tobias: "have blind mode announce
//                     the version at the start just one time, so Josh hears 'dungeon 1.57' or whatever
//                     and you both know what code you're working with"). Josh runs one browser (blind
//                     constraint) and a long-open tab silently runs stale JS after a deploy — the #1
//                     source of "still broken" reports that were already fixed. Now, as soon as blind
//                     mode is on AND /api/version has resolved, it speaks "Folken Poker 3.37.69." exactly
//                     ONCE per page load (client.js hands the version to BlindMode.setBuild(); fires from
//                     whichever of restore-on-load / fetch-resolve / manual-toggle completes the pair).
//                     The "version" voice command still re-checks on demand. Replaces v3.37.68's
//                     say-it-on-every-toggle behavior.
//  3.37.68 2026-07-19 "MY TURN BUT I CAN'T ACT" + A SPOKEN BUILD NUMBER (Josh: "the bell said my turn,
//                     D said no debuffs, yet I could not act and the battle kept going — we got
//                     railed"). Two parts: (1) STALE SUBMENU SWALLOWED HIS ACTION KEY. A blind
//                     sub-menu left half-open from a prior turn (ally pick, dispel pick, channel mode,
//                     spellbook, imbued shots) is checked BEFORE the normal action keys, so a stale
//                     one silently ate the first action key of the next turn and the turn passed with
//                     no action. The turn-boundary reset cleared only _dunTarget; now it clears ALL
//                     six, so every turn starts with a clean input state. (2) SPOKEN BUILD NUMBER:
//                     blind mode now says the build on toggle-on ("Blind support on. Build 3.37.68.")
//                     and answers the "version" voice command — so a stale open tab (which keeps
//                     running old code after a deploy until a hard refresh) can be caught instead of
//                     mistaken for a live bug. NOTE: much of the 7/19 report (reports out of order,
//                     swashbuckler grappling flying Reese) traces to running pre-3.37.67 code on a
//                     tab that was never refreshed — the ordering fix is live; this makes it verifiable.
//  3.37.67 2026-07-17 VOICE REPORTS STOP SCRAMBLING (Josh: "voice reporting is bonkers out of order...
//                     I'm for sure never hearing whether my shot hits or misses... reports loop back
//                     around") — a regression from v3.37.59. Every blind menu keypress speaks via
//                     sayU = 'urgent', and v3.37.59 made 'urgent' cancel the engine AND re-queue the
//                     captured backlog AFTER the spoken line. Chrome's cancel()-then-respeak reorders
//                     those lines, drops the one mid-sentence (his hit/miss result), and a second
//                     keypress before they drained re-queued them AGAIN — so the combat report
//                     reshuffled and looped every time he touched a key. Fix: 'urgent' stays a clean
//                     INTERRUPT (cancel + clear, speak one line) but NO LONGER re-queues — the backlog
//                     is dropped, nothing is re-spoken, order can't scramble. Automatic dungeon cues
//                     (combat results, the turn prompt, loot) are 'event' → native FIFO, untouched.
//                     ALSO: (a) the ability/imbued-shot target prompt now reads HP as a PERCENT like
//                     the F quick-list (was raw "160 HP"); (b) the Imbued Shots menu drops the
//                     redundant "Imbued Shot" prefix — "Shocking Grasp", not "Imbued Shot Shocking
//                     Grasp" (he's already in the imbued menu).
//  3.37.66 2026-07-16 THE LOAN BUTTON IS FINDABLE (Josh: blind player can't find the loan button —
//                     it's mislabelled) — two holes: (1) the purse badge (#mePurse) had NO aria-label,
//                     so its accessible name was just the raw chip count; item-chooser searches for
//                     "money"/"bank"/"loan" found NOTHING even though the help text says "open your
//                     money menu". The badge now carries "Money menu — N gp on hand. Opens the Bank
//                     of Abadar…" (balance kept in the name). (2) The 🏛️ Loan button lives inside the
//                     hidden #mePursePop dialog, which VoiceOver's item chooser cannot surface — the
//                     EXACT lesson from the dungeon-entry fix (2026-07-06). Added the same fix: an
//                     always-present sr-only "Loan from the Bank of Abadar" mirror → doRebuy().
//                     Sighted Loan button also gets a clean aria-label.
//  3.37.65 2026-07-16 THE HOLY GUN FINALLY FIRES — ranged flag never reached the live enemy (Josh:
//                     "fought an entire battle with an enemy named something something holy gun.
//                     Never heard a gunshot the entire battle") — v3.37.48 taught enemyAI to read
//                     e.ranged ("shoots" narration, bow/gun SFX on a MISS too, archers don't
//                     wrestle) but _makeEnemy NEVER COPIED the flag off the base entry, so the whole
//                     feature shipped dead: misses were silent (a losing gunner = a silent battle),
//                     foes said "hits" not "shoots", and archers still wrestled. One line: `ranged:
//                     !!base.ranged`. BONUS: a grounded archer/gunner now REACHES flying heroes
//                     (e.flying || e.ranged) instead of "clawing at the air" — mirrors the heroes'
//                     _canReach. domtest 82 pins all of it.
//  3.37.64 2026-07-16 TARGET LISTS SKIP ALLY SUMMONS (Josh: Jason's summoned devil listed FIRST when
//                     picking targets — the server refuses the attack, but browsing past your own
//                     devil wastes his time every fight) — ally summons ride in d.enemies (flagged
//                     `summoned`) and a big devil sorts first by CR, so every blind target surface
//                     led with it. Now the E-inspector, F quick-list, number jumps, ability target
//                     prompts, AOE targetUids and VOICE commands all filter to TARGETABLE foes
//                     (alive, not summoned, not darkness-shrouded; shrouded get a "plus N shrouded —
//                     untargetable" tail instead). Room/enemy counts stop counting your own summons.
//                     BONUS latent bug: the voice-command list was never CR-sorted, so a spoken
//                     "attack two" could hit a different foe than the "2" he'd just heard — now the
//                     same deadliest-first order everywhere.
//  3.37.63 2026-07-16 FLY ON ALLIES, FOR REAL THIS TIME + RECRUIT PANEL KEEPS VO FOCUS (Josh, playing
//                     Draymus: "I just cast fly. It gave me no option to apply it to anyone else but
//                     myself") — (1) v3.37.55 fixed SPELL.fly to target:'ally', but the GENERATED kits
//                     bake their own copies of every entry and those still said target:'self' — the
//                     same override trap as See Invisibility (v3.37.51). A post-override pass now
//                     normalizes every kit-borne Fly to target:'ally' + canHitFlyers; this also
//                     un-blocks the AI fly-an-ally branch, which filtered on target:'ally' and could
//                     never fire. (2) The recruit panel is rebuilt on every state push, destroying the
//                     node the VoiceOver cursor sat on — every hire dumped Josh out of the window
//                     ("I have to open item chooser and find the recruit section" each time). Recruit
//                     clicks now pin DOM focus back onto the equivalent control after the rebuild:
//                     same card, else the card that slid into its grid spot, else the 🤝 toggle
//                     (the loot-bank fix pattern, v3.37.62). Also: Force Push desc no longer cites
//                     the removed weapon-out rule.
//  3.37.62 2026-07-16 THE LOOT-BANK SHOP STOPS EJECTING YOU (Josh: "after I buy a piece of equipment,
//                     it jumps me out of there... I have to click on my loot, move away, and click it
//                     again before it shows up") — (1) a VoiceOver activation doesn't set DOM focus, so
//                     the post-buy rebuild found nothing focused inside the doll and restored NOTHING;
//                     the buy/sell handlers now pass the acted-on slot EXPLICITLY and focus is pinned
//                     back onto it (falling back to Close, then the dialog, if the button vanished —
//                     maxed tier / hocked away). (2) The bank toggle now checks the element's ACTUAL
//                     visibility, not just the open flag, killing the click-away-click-again dance.
//  3.37.61 2026-07-16 PREPARE-SPELLS MENU BROWSES (Josh: "being able to tab through and see what the
//                     possibilities are would be helpful... right now you have to listen and memorize
//                     the entire list") — inside a spell level of the K menu, TAB now steps through the
//                     spells ONE at a time (Shift-Tab back) speaking "N, name, prepared/available", and
//                     ENTER toggles the one under the cursor. Numbers 1-9 still jump-toggle; spells past
//                     #9 are finally reachable. Same browse pattern as the V domain menu; toggle feedback
//                     still carries the per-level slot count ("3 of 4 at level 2").
//  3.37.60 2026-07-16 JASON SUMMONS HIS DEVILS (Josh: "played so many rounds with Jason on AI and he
//                     hardly ever did shit other than holy smite and force pike — he had Summon Devil
//                     2") — the AI's summoner opener sat DEAD LAST in the decision tree, after heals/
//                     buffs/haste/force-push and the whole offense cascade, so a cleric never reached
//                     it. Moved to the round-1 openers (0e): a caster with a summon and no minion up
//                     calls the biggest one NOW, when extra bodies are worth the most. Draymus raises
//                     his undead promptly for the same reason. Revives + severe heals still outrank it.
//  3.37.59 2026-07-16 URGENT SPEECH PREEMPTS, NO LONGER DESTROYS (Josh: "ceasing to speak rather than
//                     announce a loot roll" + speech "getting caught and cutting off" elsewhere) — any
//                     'urgent' TTS cue (your-turn, refusals, key readouts) used to cancel the engine AND
//                     wipe the queued-line spool, silently eating every not-yet-spoken report line: the
//                     loot drop, XP, level-ups. Now the urgent cue captures the unstarted lines first,
//                     speaks, then RE-QUEUES them — the report resumes where it left off. Only the line
//                     actually mid-sentence is lost (that's what an interruption is).
//  3.37.58 2026-07-16 THE DOMAIN MENU DEAD-END (Josh) — the blind V menu only accepted numbers 1-8, but
//                     the catalog has grown to 11 domains and Jason's auto-picked Fire and Law sit at
//                     #10 and #11: literally unreachable, so he couldn't DROP them, and with both slots
//                     full every other pick refused with "drop one first." Hard-stuck. Now: numbers 1-9
//                     toggle directly, TAB steps through the whole list (Shift-Tab back) speaking each
//                     domain + picked state, and ENTER toggles the one you're on. The intro also says
//                     plainly that changes land NEXT ROOM and the pad keeps this room's domains until
//                     then (his "picker says Fire but the pad shows other domain spells" confusion).
//  3.37.57 2026-07-16 New death cry (Tobias) — a hero dropping past −10 now CYCLES its death sound from a
//                     small pool (the old hero_death.mp3 + the new ack.mp3), so the SLAIN moment isn't
//                     the same clip every time. The log line and the table echo pick the SAME clip so
//                     you don't hear two overlapping cries.
//  3.37.56 2026-07-16 TAB-AWAY NO LONGER EATS YOUR RUN (Josh) — backgrounding the tab throttles it into
//                     a socket ping-timeout, which counts as a disconnect; the dungeon's reconnect grace
//                     was only 3 minutes, so a blind tester writing detailed notes in another app blew
//                     past it and got bailed back to the poker table. Grace is now 15 minutes. The party
//                     keeps fighting via the AFK auto-attack while you're away, and you slot right back
//                     into the same run at the same depth when you return. (The reconnect path itself was
//                     already correct — this just stops the timer from firing while you take notes.)
//  3.37.55 2026-07-16 FLY IS A TOUCH SPELL — cast it on ALLIES, not just yourself (Josh: Fly is range
//                     touch). A wizard/sorcerer/Draymus can now send Freya or J'Mal aloft to engage the
//                     flying angels that used to kite the whole party from 30 ft with no answer. The
//                     flown ally also gains airborne reach (canHitFlyers), so they actually close in —
//                     Fly used to only make the CASTER fly and didn't grant reach. AI casters now
//                     proactively fly a grounded melee ally when flyers threaten. (Overland Flight stays
//                     self-only — it's Personal range, RAW.)
//  3.37.54 2026-07-15 JASON'S FORCE PUSH now actually feeds the team (Josh) — shoving a foe into the
//                     party grants EVERY melee ally who can act a free swing, as intended. It was gated
//                     on the ally having melee'd within the last round (a "weapon out" proxy) which
//                     whiffed constantly: Freya with a greatsword and J'Mal dual-wielding daggers were
//                     told they "had no weapon out." A melee fighter never sheathes mid-fight — now only
//                     being held / stunned / asleep stops them. Fixed on BOTH the human cast and the AI
//                     decision (Jason's bot no longer skips the push when allies plainly could strike).
//  3.37.53 2026-07-14 INVISIBILITY PURGE DOES NOT DISCRIMINATE (Tobias) — it's an emanation, not a
//                     targeted dispel. It now strips invisibility from EVERY creature in the room,
//                     YOUR OWN ALLIES INCLUDED (Greater Invisibility too), and while it burns NOTHING on
//                     either side can vanish: a hero's Invisibility/Vanish is refused outright, and no
//                     foe (even one summoned after) can turn invisible. Purge while your rogue lies in
//                     wait and you burn him too — that's the cost, and it's the point. Room-scoped
//                     (this.invisPurged, cleared at the next door); AI-heroes no longer waste a turn
//                     casting invisibility into it.
//  3.37.52 2026-07-14 ACCESSIBILITY FIXES (Josh, VoiceOver) — (1) SPACEBAR no longer steals VoiceOver's
//                     activation: push-to-talk used to preventDefault() EVERY space, so VO+Space (how a
//                     VoiceOver user clicks) and Space on a focused button did nothing but "capture
//                     sound". PTT now only grabs a BARE space on a non-actionable target, and keyup only
//                     releases a press we actually captured. (2) METAMAGIC readout: a PREPARED caster
//                     (Estovion, L17 WIZARD) was told "you have no metamagic feats" — flat wrong. He has
//                     all four; a prepared caster just has no TOGGLES (they're baked into the Intensified/
//                     Empowered/Maximized/Quickened spell entries). G now names what he owns and says so.
//  3.37.51 2026-07-14 See Invisibility / Invisibility Purge WIRED INTO THE KITS — v3.37.50 added the
//                     spells + mechanics, but the class lists it edited were the hand-coded FALLBACK;
//                     the live kits come from the content-DB-generated file (which overrides it). Added
//                     a post-override injection (same pattern as the magus/rogue/Olbryn re-attachments)
//                     so the two spells are actually castable now. Idempotent — no-ops once the DB regen
//                     carries them. (DB migration TODO noted in abilities.js.)
//  3.37.50 2026-07-14 SEEING THE UNSEEN — casters get real counters to enemy invisibility. NEW SEE
//                     INVISIBILITY (2nd-level: wizard/sorcerer/magus/inquisitor ~L3-4, bard L7) — a self
//                     buff that lets you find, target and STRIKE invisible foes with no concealment miss
//                     (does NOT pierce mirror image / displacement — that's still True Seeing). NEW
//                     INVISIBILITY PURGE (3rd-level cleric L5 / inquisitor L7) — a party-wide reveal that
//                     drags every invisible enemy into view AND bars them from vanishing again the room.
//                     (True Seeing already existed at L16; this fills the gap below it.)
//  3.37.49 2026-07-13 ERINYES TRUE SEEING — the fallen-angel archers now see the unseen (canon): they
//                     TARGET invisible heroes and are never fooled by Mirror Image or Displacement /
//                     Blur (their arrows find the real body through the illusions). They still can't
//                     touch a truly incorporeal ghost. Generic `trueSeeing` flag for future true-seers.
//  3.37.48 2026-07-13 JOSH FIXES — (1) ERINYES (and every ranged foe) now SHOOT: enemy archers/gunners
//                     read "shoots / shot flies wide" instead of "hits / misses", and the Erinyes finally
//                     twangs an AUDIBLE bow (was a silent sound file — "aint making bow noises"). (2) HOLD
//                     PERSON spam trimmed: several angel casters (Sword Knights, Graxus) each cast it in a
//                     round; dropped the verbose [Will d20…vs DC] roll bracket, keeping the outcome + DC.
//  3.37.47 2026-07-13 CRITICAL FIX — the bestiary was being edited in an ORPHAN file. The app loads
//                     `pf1data/monsters.js`, but every monster change since ~v3.37.37 had been deployed
//                     to `game/monsters.js` (a stale duplicate NOTHING imports; domtest read it too, so
//                     it passed blind). So NONE of it was actually live: Master Uke, the Sahuagin
//                     Reefstalker, the Illneas renames (August/Nash/Chadriel), the gun-angel SFX
//                     (RANGED_KEYS + atkSounds — why Josh STILL heard silence), the enemy Blaze of Glory
//                     flag, Chen, the Fist of Iomedae, and the whole Glorious Reclamation pack. FIX:
//                     `game/monsters.js` promoted to the canonical `pf1data/monsters.js` (verified a
//                     superset — 0 keys lost, 12 gained), the orphan deleted, and domtest repointed to
//                     the real path. ALL of the above is now genuinely in the game. (Weapons/mechanics
//                     were in the correct files all along and were already live.)
//  3.37.46 2026-07-13 THE GLORIOUS RECLAMATION — the FULL PACK (its own gang). Iomedae's good-aligned
//                     crusade now marches as its own faction (all smite-exempt): the three SWORD KNIGHTS
//                     (a rank — several per room: the 4th an inquisitor-ARCHER, the 5th a battle-cleric,
//                     the 6th a greatsword paladin), the INHERITOR'S HOLY GUN (a holy MUSKET), SILVERMANE
//                     (a lioness), and the champions KNIGHT COMMANDER GRAXUS PHAND (warpriest boss),
//                     SEVESTRA HANAIL (an archer paladin-cavalier boss), and PARNONERYX — a fire-breathing
//                     GOLD DRAGON (CR15 boss). They ride with Chen + the Fist of Iomedae (moved from the
//                     Heavenly Host into their own 'reclamation' gang). Real Foundry art all round. domtest +6.
//  3.37.45 2026-07-13 THE GLORIOUS RECLAMATION arrives — two new celestial-faction BOSSES from the
//                     hellsvengeance world (Iomedae's good-aligned crusade; both smite-exempt). CHEN, a
//                     half-elf CONJURER (CR13), calls GREAT BEASTS to the field — dire bears, boars, apes,
//                     blood caimans burst in to fight for her — and blasts with arcane fire. THE FIST OF
//                     IOMEDAE, a CLOUD GIANT monk-paladin (CR16, STR 38), rains a flurry of house-sized
//                     fists (2d10+18 ×4) and a ground-shaking STOMP, with Evasion + Lay on Hands. Both
//                     ride the celestial gang. Also: the enemy summon narration is now FLAVOR-AWARE (a
//                     beast-summoner reads "answer the call and charge," not the undead "claw up from the
//                     grave"). Real Foundry art. domtest +4.
//  3.37.44 2026-07-13 THE ILLNEAS DEFENDERS get their real names (Tobias, from the FVTT world). The two
//                     gun-angels aren't generic "aasimars" — they're named celestials from the hells-
//                     vengeance angel band: the pistol gunslinger is AUGUST (his golden pistols "Hark the
//                     Herald Angel Kills"), the shotgunner is NASH (a gun-magus with the golden holy
//                     shotgun "Holy Night"), and CHAD the paladin boss is really CHADRIEL (with The
//                     Goldenrod). Display-name + flavor only; stat keys unchanged. (Bianca the
//                     swashbuckler + Jophiel the oracle are in the band too, not yet built as foes.)
//  3.37.43 2026-07-13 GUN-ANGEL SFX audit + F=read-foes (Josh). (1) The AASIMAR SHOTGUNNER's scatter
//                     blast was SILENT — it attacks through the "hellfire" AoE path, whose sound field
//                     was empty (the ONE hellfire config missing a sound). Now it BOOMS a real Tarkov
//                     shotgun (mp153) with a "spray of holy buckshot" line. (2) The AASIMAR GUNSLINGER's
//                     sound was a Tarkov RELOAD clip (rsh-12 empty reload), not a gunshot — so it clicked,
//                     never banged. Now it fires an actual revolver shot. So four gun-angels no longer
//                     blaze away in silence. (3) NEW BLIND KEY F = READ THE FOES: re-reads the quick
//                     enemy hot-list (name, HP %, debuffs) on demand — the same snapshot as the turn
//                     prompt — so you can re-hear who to target without opening the full E-inspector.
//                     domtest +3 (incl. an audit guard: every hellfire/AoE config must carry a sound).
//  3.37.42 2026-07-12 JOSH/TOBIAS BATCH — enemy-info honesty + blind polish. (1) OBSERVABILITY (Tobias):
//                     an enemy's INVISIBLE buffs (Bull's Strength, Mage Armor, Shield of Faith, Fire
//                     Ward — "Strengthened"/"Warded") are no longer shown or read out — you only learn a
//                     buff if it's verifiably visible (Mirror Image, Flying, Invisible, Hasted stay). The
//                     buffs remain in the data so the Dispel picker still works. (2) TARGET-PICKER now
//                     matches the hot-list: name + HP PERCENT + any debuff your party landed (was HP
//                     totals) — flying only if flying. (3) FLYING FOES DON'T WRESTLE (Josh): a swooping
//                     flyer STRIKES or casts — no trip / grapple / bull-rush from the air (angel clerics
//                     were grappling). (4) REPEAT KEY moved from ' to the A key (Josh: easier to reach).
//                     domtest +3. (Static client + backend serialize/enemyAI.)
//  3.37.41 2026-07-11 COMBAT BATCH (Tobias todo). (1) ENEMY BLAZE OF GLORY — the Sahuagin Prince now has
//                     the 3rd Order-of-the-Flame deed: the instant it's BLOODIED (≤ half HP) it flares
//                     up ONCE per room, +4 to ALL its attacks for the rest of the room (mirrors Lord
//                     Gweyir's hero deed). Left alive and wounded, it gets dangerous. (2) PRECISION BLEED
//                     — a rogue's Sneak Attack or a swashbuckler's Precise Strike now opens a BLEEDING
//                     wound: the foe bleeds 1d6 at the top of each of its turns until it drops (same tick
//                     as the Death domain's Bleeding Touch). First precision hit per foe (no stacking);
//                     bloodless foes (undead/constructs/oozes) can't bleed. (3) NEW ENEMY — the SAHUAGIN
//                     REEFSTALKER (CR5), a coral-bow sea-devil archer for the sahuagin gang: two barbed
//                     shots a round, real bow SFX, real Foundry art. domtest +5.
//  3.37.40 2026-07-11 TWO BLIND QoL adds (Josh's standing asks). (1) REPEAT KEY: the ' (quote/apostrophe)
//                     key now re-speaks the LAST report — a level-up, a foe's action, any line you moved
//                     past too fast (it replays the last event line; transient "your turn" prompts don't
//                     count, so you get the real report back). Works on every screen; the "repeat" voice
//                     command routes through the same thing. (2) RECRUIT-LAST BUTTON now names the crew:
//                     the "↻ Last party" button gained an aria-label so VoiceOver reads "Recruit last
//                     party: Femmik the bard, Azwraith the fighter… — 550 gold total" instead of just
//                     the count — so a blind player knows WHO the remembered crew is before recruiting
//                     (someone else may have swapped it). (Client-only — hard refresh.)
//  3.37.39 2026-07-11 JOSH BATCH — enemy SOUND consistency + blind key-message cleanup + enemy HP%.
//                     (1) ENEMY RANGED SFX: archers & gunslingers were clanging like SWORDS — a missed
//                     shot fell back to a sword-whiff, and some (aasimar gun/shotgunner, bralani) had no
//                     shot sound at all. Now every ranged foe is flagged `ranged` (RANGED_KEYS) with a
//                     real bow/gun `atkSound` that fires on a HIT OR a MISS (a missed arrow/bullet no
//                     longer clangs). Bonus: a flagged archer "doesn't wrestle" (skips grapple/trip).
//                     (2) BLIND KEY MESSAGES trimmed (Josh): a stray unmapped key now just says "not
//                     mapped" (no where-the-actions-live spiel); "." says only "Period: unassigned"; and
//                     the S key no longer misreports as "not assigned" in the dungeon — it's owned by its
//                     stop/silence handler, which DESCRIBES itself in help mode instead of firing.
//                     (3) ENEMY HOT-LIST now reads HP as a PERCENT + any debuffs ("Elite Vampire, 80%,
//                     prone"), flying only if flying — quicker to scan than "105 of 160 HP"; full HP stays
//                     in the E-inspector. domtest +4. (Static client + backend monsters/enemyAI.)
//  3.37.38 2026-07-10 AUDIO-MENU a11y fix (Josh — "a royal pain"). The 🔊 audio menu could get STUCK OPEN
//                     for a VoiceOver user and then break the rest of the topbar: he'd open it to lower a
//                     volume, then couldn't open the Table menu to sit out — "buttons disappear or don't
//                     work." Two causes: (1) the audio menu, Table menu and bank purse each
//                     stopPropagation()'d their own toggle click, which BLOCKED the others' outside-click-
//                     close — so opening one left the others stuck open, overlapping the topbar. Now
//                     opening any one popover first CLOSES the other two (only one open at a time). (2) On
//                     a poker↔dungeon screen change the menu cleared its `.is-open` class but NOT
//                     `aria-expanded`, so VoiceOver kept announcing it as "expanded" forever — now both
//                     reset together. (Client-only — hard refresh.)
//  3.37.37 2026-07-09 NEW BOSS — MASTER UKE, the katana master (from the Foundry roster). A gestalt
//                     Paladin/Unchained-Monk/Samurai (CR 16) who wields HANZO STEEL, his +5 keen mithral
//                     katana: a blinding 4-strike flurry of blade and fist (d8+13), Evasion (shrugs off
//                     AoE), and Lay on Hands to mend himself mid-duel. He is LAWFUL GOOD — a righteous
//                     foe, so hero Smite Evil finds no purchase (he rides with the Heavenly Host as a
//                     mortal champion) — and a monk-master's integrated blade/hand can't be disarmed.
//                     Real Foundry portrait + token art. domtest +4.
//  3.37.36 2026-07-09 SIGNATURE WEAPONS, batch 3b (two more Foundry blades). EL GUAPO now fights with his
//                     MITHRAL SCIMITAR (mithral + magic, no elemental rider — his pistol backup is
//                     unchanged, keyed to him); and DURISTAN's rarely-drawn DARK SILVER SCIMITAR is now
//                     a pickable ★ signature blade (bot-Duristan still snipes with the Longue Carabine).
//                     domtest +4.
//  3.37.35 2026-07-09 SIGNATURE WEAPONS, batch 3 (drawn from the Foundry builds). Four heroes trade
//                     their generic gear for the named blade they actually carried: CELEB now wields
//                     the KAGERO SANSETSUKON (a three-section staff — always magic, no elemental rider);
//                     ELODIE gets RAISON D'ACIER ("Reason of Steel"), a KEEN duelist's rapier; LOU
//                     CANDLEBEAN's gnome hooked hammer is now HAMMERTIME (renamed, still her twin-swing
//                     magic hammer); and LIRIENNE's repeating crossbow is LIGHT OF THE DAWN — HOLY, its
//                     bolts sear the wicked (+2d6 vs evil). The shared generic rapier/quarterstaff are
//                     untouched (still selectable by everyone else). Also: the character sheet now spells
//                     out FREEZING BURST and CRITICAL FOCUS on the weapons that had them (Voidshard,
//                     Lammas, the Sawtooth Sabers). domtest +7.
//  3.37.34 2026-07-09 BLIND-NARRATION fix (Josh): a Fascinate/Sleep on a few foes made the narrator
//                     read out EVERY entranced foe BY NAME, EVERY round ("Goblin A stands fascinated —
//                     does nothing", ×3, each turn) — he wanted it like a channel/AoE report: how MANY
//                     stand idle, not WHO. In small/medium rooms the narrator now COLLAPSES the pure
//                     no-op CC skips (fascinated / asleep / held / paralyzed / nauseated / off-balance
//                     losing a turn) into a single "N foes stand idle — entranced or held — and do
//                     nothing" line per round; a dominated foe SAVAGING an ally is a real action and is
//                     still spoken in full. Big rooms already tallied enemy actions. (Blind client only —
//                     hard refresh. No balance change; sighted log unchanged.)
//  3.37.33 2026-07-08 TON BOKIRI — Azwraith's demon-infused legendary spear (Josh's "Ton Bokiri"). His
//                     fauchard is now the cursed blade that constantly hisses "KUROSE": (1) RAGE ON A
//                     KILL — the moment Azwraith drops a foe, the spear floods him with a barbarian
//                     RAGE (it drinks the death). (2) THE DEMON WON'T LET GO — when the LAST foe falls
//                     while he's still raging, he must make a WILL save (DC 10 + ½ level) or the demon
//                     turns him on a RANDOM ally; he re-rolls the save each round until he MASTERS it,
//                     no ally still stands, or he's alone. This is WHY he spends feats on Iron Will &
//                     Improved Iron Will — those save bonuses (folded into _partySaveMod) are the leash.
//                     Weapon also rides its reach (10' AoO) + unholy + keen. domtest +7.
//  3.37.32 2026-07-08 BUFF COUNT BADGES (Tobias): buff chips can now show a tiny corner NUMBER. Order
//                     of the Flame cavaliers (Lord Gweyir, the sahuagin prince) show their current
//                     GLORIOUS CHALLENGE stack level, and MIRROR IMAGE shows the number of decoys
//                     remaining. Serialize adds an `n` to those chips; the client renders it as a
//                     badge (heroes AND enemies — the enemy mirror-image count now shows too). The
//                     count is also in each chip's tooltip/desc, so the blind narrator reads it.
//  3.37.31 2026-07-08 REACH WEAPONS THREATEN — attacks of opportunity (Tobias). A hero wielding a REACH
//                     melee weapon (polearm / Azwraith's fauchard / Kai Ginn's bastard's blade) now
//                     lands a FREE strike when a foe MOVES to engage — charging in, or switching its
//                     melee target. Combat Reflexes gives 1 + Dex-mod AoO per round (min 1), refreshed
//                     at the hero's turn; Cat's Grace bumps the count (+1). A reach AoO can drop a
//                     charger before its own blow lands. Wired: _provokeReachAoO (enemyAI) off the
//                     move-detect in _enemyMelee; the per-round budget (m._aooLeft) in _advanceToActor;
//                     a dexMod buff field feeds Cat's Grace into the count. domtest +5.
//  3.37.30 2026-07-08 JOSH FIXES BATCH. (1) POKER: the A key no longer shoves you ALL-IN — Josh kept
//                     accidentally jamming it while moving fast; all-in stays reachable via the raise
//                     menu (R→4) or T. (2) BLIND-MODE: Fascinate now reports a COUNT ("3 foes stand
//                     fascinated") instead of reading out every foe by name, matching the channel/AoE
//                     fail-save style. (3) SPELL SYNTHESIS (Celeb / theurge): the paired cast is now
//                     strictly ONE arcane + ONE divine leveled spell — cantrips/non-spells can no
//                     longer sneak in and let both picks be the same type.
//  3.37.29 2026-07-08 ORDER OF THE FLAME ENEMY PARITY (sahuagin prince), part 1. The prince now shares
//                     two of Lord Gweyir's order deeds: FOOLHARDY RUSH — it moves during initiative,
//                     so it acts FIRST (+4 init); and DAUNTING SUCCESS — a confirmed CRIT from the
//                     prince DAUNTS the whole party, sickening every (non-undead) hero −2 to hit,
//                     damage & saves for a few rounds, once per room. Reuses the hero `sickened`
//                     debuff (temporary, ticks down). The self-buff (enemy Blaze of Glory) is held for
//                     Tobias's balance sign-off. domtest +4.
//  3.37.28 2026-07-08 REBOOT NOTES (Tobias): on startup the server now posts the CURRENT VERSION plus a
//                     one-line summary of what changed into the poker table chat — automatically, from
//                     the new HEADLINE field in version.js (no DEPLOY_NOTE env needed; DEPLOY_NOTE still
//                     overrides for a custom multi-line note). So every reboot tells the table what just
//                     shipped. Bump HEADLINE with each version.
//  3.37.27 2026-07-08 BLIND-MODE fix (Josh): the S key ("silence the line now reading") was nuking a
//                     whole SLEW of reports at once instead of one at a time — e.g. at a dungeon's
//                     end, skipping the combat line ALSO killed the trailing XP + gold summary. Cause:
//                     stopSpeaking kept only lines with a DIFFERENT tagged section (`r.section &&
//                     r.section !== cur`), so every UNTAGGED line got dropped, and an untagged current
//                     line silenced everything. Now: skipping a tagged section keeps every other line
//                     INCLUDING untagged ones; an untagged current line skips only itself. S steps one
//                     report/section at a time, reliably. (Client-only — hard refresh to pick it up.)
//  3.37.26 2026-07-07 CRITICAL HOTFIX — party dungeon runs were CRASHING players back to the poker
//                     table (Josh, all day: "as soon as I open the door it kicks me back... I can
//                     solo run but not with a team"). The v3.37.22 heroAI.js extraction left a bare
//                     `Dungeon.BLASTER_OPENERS` in _botAbility; `Dungeon` isn't in scope inside the
//                     mixin, so EVERY bot turn threw "ReferenceError: Dungeon is not defined" → an
//                     uncaught exception killed the run. Solo worked (no bots → _botAbility never
//                     ran). Fixed: reach the class static via this.constructor.BLASTER_OPENERS.
//                     domtest + a live bot-turn smoke check now guard against it.
//  3.37.25 2026-07-07 ORDER OF THE FLAME — the other three order deeds (beyond Glorious Challenge),
//                     for Lord Gweyir. FOOLHARDY RUSH (L2): he charges in ready — +4 initiative and
//                     never caught flat-footed at a room's start. DAUNTING SUCCESS (L8): a confirmed
//                     CRIT daunts the whole room — every foe −2 to hit/damage/saves (the Prayer
//                     penalty) for the rest of the room, once per room. BLAZE OF GLORY (L15): a
//                     once-per-room glory surge, +4 to ALL his attacks for the room. Adapted from the
//                     3pp order (movement/charge parts don't apply on the abstract grid). Char-gated
//                     like Glorious Challenge; enemy Order-of-the-Flame parity (sahuagin prince) is a
//                     follow-up. domtest +7.
//  3.37.24 2026-07-07 THEURGE is now human-selectable + RADIANCE at the poker table. (1) The
//                     THEURGE (Celeb's dual arcane+divine prepared caster) is added to the class
//                     dropdown — its kit (the cleric+wizard spell union, side/dcStat-tagged) was
//                     hard-gated to playerId 'celeb'; generalized to ANY cls==='theurge' (dropped
//                     the char:'celeb' tag, celebKit→theurgeKit, all the celeb slot/synthesis gates
//                     → cls gates), so a human theurge gets the full dual spellbook + Spell Synthesis.
//                     Cavalier was already selectable (rides the fighter kit + Challenge). (2) RADIANCE
//                     now needles Vaughan's BIG BETS at the poker table — "Can you actually cover
//                     that, Vaughan?" (her canned line + Tresdin voice via banter.radianceQuip),
//                     completing her miss/drop/undead/big-bet set. domtest +6.
//  3.37.23 2026-07-07 RADIANCE SPEAKS — Vaughan's SENTIENT scimitar (voice "Tresdin") is now a
//                     second personality of Vaughan: on his events she pipes up in her own voice,
//                     shown as "💬 Radiance:" and heard by the table (in-fiction only Vaughan hears
//                     her; everyone plays along). She ROASTS his blunders — a whiffed attack →
//                     "Oops."; getting dropped → "Here we go again." (his endless reincarnation) —
//                     but she's a caged INQUISITOR OF PHARASMA who HATES undead, so when Vaughan
//                     cuts one down she ERUPTS: "Back in the ground, dead-face!", "GET OUT!". Wired
//                     as _radianceQuip (gated to the radiance-wielder, one line/round) off the
//                     miss / drop / undead-kill hooks (melee + magus bolts). Poker big-bet quip
//                     ("Can you cover that, Vaughan?") is staged in her line pool for a follow-up.
//                     domtest +6.
//  3.37.22 2026-07-07 REFACTOR (no behavior change): the HERO-BOT BRAIN — the AI-ally decision
//                     system (_allyAct, the 584-line _botAbility, _botStance, _preferredFoe,
//                     _sneakPrey, _forcedFoe, _drBlocksWeapon) — is extracted VERBATIM from
//                     Dungeon.js into game/dungeon/heroAI.js, the exact mirror of enemyAI.js
//                     (the villain brain). Dungeon.js 2923→2094 (down from 2997 at the start of
//                     this pass; the engine core is now constructor/rooms/turn-loop/action-router
//                     /party). Line ratchet re-tightened 3000→2300. domtest +2.
//  3.37.21 2026-07-07 REFACTOR (no behavior change): the SUMMONING system (_abSummon allied
//                     summons + _enemySummon reinforcements) is extracted VERBATIM from
//                     Dungeon.js into a new game/dungeon/summons.js mixin — the same factory-
//                     mixin pattern as loot/serialize/enemyAI/abilities. Dungeon.js 2997→2923.
//                     First of two seams this pass (heroAI.js next). domtest +2.
//  3.37.20 2026-07-07 SUMMON FIXES (Tobias). (1) NO MORE FRIENDLY FIRE: a Cleave / Great Cleave
//                     chain can no longer sweep into your OWN summoned allies, and neither can
//                     a Haste bonus swing, a spiritual weapon's re-acquire, or any attack that
//                     falls back to "the first foe" — every hero attack path now skips summoned
//                     allies (they already couldn't be clicked as a target; now the auto-target
//                     paths agree). (2) SUMMONS ACT IMMEDIATELY: per PF1 a summoned creature
//                     takes its turn the moment it appears, on the SUMMONER'S initiative — the
//                     minions now slot into the turn order right after the caster (this round and
//                     every round after) instead of being tacked onto the end. Applies to both
//                     Draymus/Jason's allied summons and enemy necromancer reinforcements. domtest +.
//  3.37.19 2026-07-07 MORE TURN CHOICES FOR THE FINESSE MELEE + summon-flavor fix. The
//                     SWASHBUCKLER and ROGUE each had only one active button; both now get
//                     FEINT (bluff a foe flat-footed → a free strike — the swashbuckler's Precise
//                     Strike / the rogue's Sneak Attack then lands on a Dex-denied target) and
//                     FIGHT DEFENSIVELY (a free −4-to-hit / +2-AC footwork toggle). Rogue keeps its
//                     own Feint. SUMMONS confirmed: they DO take a turn every round and strike the
//                     weakest foe (Draymus's undead, Jason's devils) — and Jason's devils are no
//                     longer mislabeled "your undead"; they now rend as "your devil" (😈) and are
//                     "banished back to Hell" when the pact expires. domtest +.
//  3.37.18 2026-07-07 DRAYMUS ART: the dhampir necromancer wears his real portrait now
//                     (dhampir_draymus_mortiar_necromancer2.webp) instead of a tiny token — and,
//                     like Femmik before him, he was MISSING from the portraits manifest, so his
//                     card never resolved the full art. Swapped the portrait + token and added
//                     "draymus-necromancer" to the manifest. (Static art.)
//  3.37.17 2026-07-06 GLORIOUS CHALLENGE is now a BUTTON (Tobias). Select a foe → Glorious
//                     Challenge → Lord Gweyir CHALLENGES it AND strikes at once (you hear the
//                     burning battle-shout, then his estoc). Drop the foe and the stack GROWS
//                     for next turn (+2 dmg / −2 AC per consecutive KILL this room). It's FREE &
//                     unlimited, and FODDER counts — pick off the weak to pump the Flame a few
//                     times, then loose the accumulated bonus on a real threat. Bot-Gweyir does
//                     exactly that (targets the weakest foe to keep the streak rolling). Both the
//                     hero button and the sahuagin prince now roar draugr_shout03_burning.mp3 on a
//                     glorious challenge. domtest +2.
//  3.37.16 2026-07-06 NEW AI-HERO LORD GWEYIR — an elf CAVALIER of the ORDER OF THE FLAME (a
//                     former Josh PC). A DEX duelist: his ESTOC (2d4, 18-20 thrusting blade)
//                     rides his Dexterity (finesse2h). His order brings the GLORIOUS CHALLENGE
//                     to the HERO side (the mechanic the sahuagin prince debuted): when his
//                     challenged foe FALLS, he immediately roars a fresh challenge at the next —
//                     FREE, and each consecutive glorious challenge this room stacks +2 damage
//                     AND −2 AC (he duels ever more recklessly). A kill streak makes him a
//                     glass-cannon terror; it all resets between rooms. Voice: Conor (young,
//                     smarmy, well-spoken British). Art: the elf sword-knight. domtest +5.
//  3.37.15 2026-07-06 SAHUAGIN PRINCE gets ORDER OF THE FLAME — a GLORIOUS CHALLENGE mechanic.
//                     The sea-devils' crowned cavalier (already in the 'sahuagin' pack) now
//                     goes berserk on a kill-streak: every hero it DROPS lets it roar a fresh
//                     glorious challenge, stacking +2 melee damage AND −2 AC per consecutive
//                     kill THIS ROOM (compounding — a prince left to carve the party becomes a
//                     runaway threat, but ever easier to hit). Resets between rooms. Generic
//                     `gloriousChallenge` flag on the MON — ready to reuse for a future PLAYER
//                     cavalier of this order. domtest +3.
//  3.37.14 2026-07-06 JASON'S SUMMON DEVIL line (Cleric of Asmodeus) — the infernal mirror of
//                     Draymus's Summon Undead. Seven char-gated cleric spells (Summon Devil
//                     I–VII, spell levels 3–9): 1d3 IMPS → accusers → an ERINYES archer → a
//                     BONE DEVIL → 1d3 barbed/bomb devils → a HORNED DEVIL (CR16) capstone.
//                     They're called up from Hell (LE), soak hits, and fight for the party,
//                     bringing their own SR/DR/flight. The summon engine is now flavor-aware
//                     (undead claw from the grave; devils march up from Hell) and the bot
//                     summoner-opener is generic, so bot-Jason calls up his biggest devil.
//                     domtest +3.
//  3.37.13 2026-07-06 REESE NUMPAD, Josh's layout: bow functions on TOP, Imbued Shots in a
//                     SUBMENU. The blind pad is now 1 = bow attack, 2 = Deadly Aim, 3 = Rapid
//                     Shot, 4 = Bullseye Shot (just like a ranger), then 5 = IMBUED SHOTS — a
//                     submenu that lists only the shots he can use (Shocking Grasp, Frigid
//                     Touch, …); press a number to fire, Escape to back out. New shots slot in
//                     as he levels, so the top of the pad never gets crammed. (Blind client
//                     only; sighted buttons unchanged. Only reorders for a magus.)
//  3.37.12 2026-07-06 BUGFIX — REESE'S IMBUED SHOTS FIRE AGAIN (Josh: "shocking grasp / frigid
//                     touch are there but say no such attack exists"). The magus renames its
//                     spellstrikes into FRESH objects on every _abilitiesFor call, so _kitState
//                     computed each shot's action `slot` with a SECOND call's indexOf(ab) — which
//                     couldn't find those objects and handed back slot -1. Firing slot -1 hit
//                     "no such ability". Now the ability list is captured ONCE and indexOf runs
//                     against it, so every Imbued Shot resolves to its real slot and casts.
//                     (Reese-only bug — only the magus re-maps its abilities.) domtest +2.
//  3.37.11 2026-07-06 ART: the FIRE SKELETON now wears real burning-skeleton art
//                     (undead_burning_skeleton.webp) instead of the old placeholder. Also
//                     removed the ORPHANED "field-marshal-freya-kusanagi" enemy portrait —
//                     Freya's been a HERO (not an enemy) since 2026-07-05, so that art was dead
//                     and was cluttering the Crop Station. (Static art + portraits manifest.)
//  3.37.10 2026-07-06 CROP STATION: RELAXED the zoom/pan constraints (Tobias: "conchobar/crisp
//                     start so zoomed in I can't center the face — relax these fucking
//                     constraints"). You can now zoom OUT past "cover" (down to ~60% below the
//                     whole-image-fits point) and pan freely INSIDE the card, so a tight face
//                     shrinks and centers with margins. The bake was reworked to draw the image
//                     by its dest rect, so a zoomed-out crop bakes with clean transparent
//                     margins (the card backdrop) instead of stretching. Zoom-in unchanged.
//  3.37.9 2026-07-06  CROP STATION: "Save crop" now AUTO-ADVANCES to the next image (Tobias),
//                     so you can crop straight down the roster without reaching for the ▶.
//                     Wraps back to the first after the last.
//  3.37.8 2026-07-06  CROP STATION remembers your framing (Tobias: "I crop it, save, close,
//                     reopen — and it's uncropped again"). The save ALWAYS worked (the crop was
//                     baked into the card), but the EDITOR reset to the whole original every
//                     time, so it LOOKED lost. Now Save also stores the crop framing (a
//                     normalized `.webp.crop` sidecar) and reopening the editor RESTORES it —
//                     you land on your last crop and can tweak from there. Cropped images get a
//                     ✓ in the picker. Non-destructive as ever (the .orig is still the source).
//  3.37.7 2026-07-06  NEW AI-HERO AZWRAITH + construct-repair fix. AZWRAITH: a Hell's Rebels
//                     human FIGHTER built around a REACH FAUCHARD and TRIPPING. His whole game
//                     is the fighter's Trip — sweep a foe prone (it LOSES its turn) and land a
//                     FREE attack; that free strike is the engine's stand-in for his Combat-
//                     Reflexes reach AoO (this gridless engine has no literal opportunity
//                     attacks). Bot-Azwraith auto-trips the biggest still-standing, trippable
//                     foe each turn, then cleaves (Cleave early, from L4) and confirms crits
//                     with Improved Critical (L8, PF1-correct). Voice: Sean (the id Femmik just
//                     vacated). Art: the full-plate glaive-master portrait. CONSTRUCTS REPAIR
//                     ONLY CONSTRUCTS (Tobias): a Gearghost/repair-drone's drills & welders can
//                     no longer "mend" an organic ally, living OR dead — the healer target
//                     filter now gates construct repair to machine allies. domtest +6.
//  3.37.6 2026-07-06  VOICES (user picks): FEMMIK → "Henry - Charming Pro" (a smooth, cocky
//                     charmer — fits the Ifrit fire-dancer; was Sean). CELEB → "Daniel"
//                     (steady, authoritative BRITISH broadcaster, middle-aged male — suits the
//                     Nethys scholar-cleric; was the American "Adam"). Both 11labs voice-id
//                     swaps in bot/character_voices.js.
//  3.37.5 2026-07-06  FEMMIK CARD ART FIX (Josh): his hero card showed the tiny round token
//                     instead of his full portrait. The blue-coat portrait was already at
//                     /portraits/femmik.webp, but the portraits MANIFEST listed only
//                     "femmik-embersword" — so portraitFor("femmik") (his avatar base) missed
//                     and fell back to the token. Added "femmik" to portraits/manifest.json;
//                     his card now shows the Ifrit-in-the-blue-coat art. (Static manifest.)
//  3.37.4 2026-07-06  REESE NUMPAD DECLUTTER (Josh): level-LOCKED abilities no longer eat blind
//                     numpad numbers. Reese at L4 had his not-yet-usable Imbued Shots (Vampiric
//                     Touch, Forceful Strike, Polar Ray) burying Rapid Shot & Bullseye Shot off
//                     the pad. Now the blind action list only numbers what you can actually use;
//                     locked abilities still show in the sighted bar (greyed 🔒) and the X
//                     progression view, so nothing is hidden — they just don't clutter the pad
//                     until unlocked. Helps every character, not just Reese. (Client-only.)
//  3.37.3 2026-07-06  CHAIN-HOOK GRAB SFX (Josh): every metal chain-hook grapple — the Slorr's
//                     barbed chain AND the Gearsman Scraper's rail-hook (plus any future chain
//                     grappler) — now yanks its victim in with a "come here!" chain-rattle
//                     (slorr_come_here_grapple_chain.mp3). The grab plays the chain; each foe's
//                     own sound stays its CRUSH/constrict noise (the Scraper's live current, the
//                     Slorr's grapple line). Great over the new flyer-yank line from 3.37.2.
//  3.37.2 2026-07-06  JOSH BUG BATCH. (1) INVISIBLE HEROES NO LONGER TURTLE: a normal-
//                     invisible hero who isn't a sneak-attacker used to hide "for the right
//                     moment" that never came — Femmik (bard) & Savage (bloodrager) sat
//                     invisible & idle at 80-90% HP for whole rooms while the party got
//                     mauled. Now, after any worthwhile hidden support action, they BREAK
//                     COVER AND FIGHT; the opening blow catches the foe unseen (denies its
//                     Dex — which also fixes a latent gap where sneak heroes weren't getting
//                     that bonus from normal invisibility). (2) ENEMY NAME "+N" GONE: an
//                     advanced foe read as "Elite Deathblade Monk +3" — the raw level count
//                     is noise (Josh); now just "Elite …"/"Boss: …" (the levels still drive
//                     the stats). (3) ADVANCED-CR FLOAT FIXED: a CR-1/3 creature made Elite
//                     showed "CR 1.3333333333333335" in the inspector — now rounded ("1.33").
//                     (4) FLYER-HOOK CLARITY: a grounded mech's chain-hook that yanks a flying
//                     hero down now SAYS so ("the chain snatches them out of the air") — Josh
//                     couldn't tell how a non-flying Scraper grappled his airborne Olbryn.
//  3.37.1 2026-07-06  DANGER'S BOW is an ORCISH WARBOW: base damage 2d6 (was a 1d8 composite
//                     longbow), ×3 crit. An exotic hornbow, but Danger is trained with it
//                     (custom weapon → always proficient). Weapon key stays 'longbow' so his
//                     saved weapon row survives the rename.
//  3.37.0 2026-07-06  SIGNATURE-WEAPON QUALITIES, round 2 (Josh's roster question). Named
//                     blades now carry the magic their owners describe, always on: ROVADRA
//                     (Dismas's dragon-rifle) is a FLAMING BURST gun that's "a little bit
//                     holy" — +1d6 fire/shot, +2d10 fire on its ×4 crit, +1d6 vs evil.
//                     VOIDSHARD (Ulfred) is FREEZING BURST — +1d6 cold, +2d10 cold on a
//                     crit. CHAINSAW (Tokala), CURATOR (Gaspar), BASTARD'S BLADE (Kai) and
//                     the ELVEN CURVED BLADE (Toche) are KEEN. TWIN BATTLEAXES (Farrus) are
//                     UNHOLY (bite the good). GHOST TOUCH (Vesorianna) is FROST. New rider
//                     tiers: FROST BURST (extra cold on a crit) + GRADED holy/unholy (a
//                     weapon can be "a little" holy — 1d6 — not just the full 2d6). RADIANCE
//                     (Vaughan) stays element-free by design: she's a SENTIENT blade (voice
//                     "Tresdin", reincarnated at his side) who is always ≥+1 and scales with
//                     his magus levels + gear — the arcane pool already handles that. Her
//                     banter is a future feature. domtest +6.
//  3.36.0 2026-07-06  REESE archery feat-track + WHISPERING WAY undead summoning. A BOW
//                     magus now climbs the RANGER archery ladder on top of his magus
//                     metamagic core — Point Blank Shot, Rapid Shot, Bullseye (and
//                     Manyshot up high) as passives, plus the RAPID SHOT + BULLSEYE SHOT
//                     actions (Reese "always shoots"). A melee magus is unchanged. And the
//                     WHISPERING WAY casters (Gravecaller, Necromancer, Death Priest,
//                     Archnecromancer) now RAISE UNDEAD reinforcements onto their own side
//                     — real foes, front-loaded then an occasional fresh wave — the enemy
//                     mirror of Draymus's Summon Undead (_enemySummon). domtest +6.
//  3.35.0 2026-07-06  REESE / MAGUS rework (Josh's confusing "SS …" list). Spell Strikes
//                     are now ONE clean entry per spell that AUTO-SCALES with the magus's
//                     metamagic feats — the 4 redundant metamagic variants (SS Max SG /
//                     SS Emp SG / SS Max! / SS Emp Vamp) are gone (the feats already apply
//                     via _mmForCast). Kept + clearly named: Shocking Grasp (L1) → Frigid
//                     Touch (L4) → Vampiric Touch (L7) → Forceful Strike (L10) → POLAR RAY
//                     (L13, new). Each is named by DELIVERY: a bow magus (Reese) fires an
//                     "Imbued Shot: <spell>", a melee magus a "Spell Strike: <spell>". They
//                     unlock slowly like real spellstrike, and the same touch spell works
//                     for melee OR ranged (Eldritch-Archer house rule).
//  3.34.2 2026-07-06  FLAILS are now STR-only 2H (join axes & hammers as brute weapons).
//                     RESET-TO-LEVEL-1 button RESTORED: the "↺ Reset to Lv 1" control was
//                     wired in the client + server but the BUTTON was missing from the
//                     page (Josh & Toby couldn't find it). Added it beside your class /
//                     weapon on the character bar — clear label, danger tint, and a real
//                     <button> with an aria-label so VoiceOver's item chooser surfaces it.
//                     Busts your current class back to L1 (keeps gear, gold, other classes).
//  3.34.1 2026-07-06  FINESSE HOUSE RULE extended to 2H (Tobias): free Weapon Finesse +
//                     Slashing/Fencing Grace now covers MOST two-handed weapons too —
//                     greatsword, glaive, fauchard, quarterstaff, spears, polearms,
//                     estoc… swing off the BETTER of STR/DEX for hit & damage (×1.5
//                     preserved). Only BRUTE 2H — the AXE and HAMMER weapon groups —
//                     stay strength-only. (weapon.finesse2h/str2h override per-weapon.)
//  3.34.0 2026-07-06  WEAPON REFINEMENTS + JASON'S FORCE PUSH (user picks). Freya's
//                     Balrog's Blessed Blade upgraded to FLAMING BURST. Femmik's Lammas
//                     and J'Mal's Sawtooth Sabers now ALSO carry CRITICAL FOCUS (+4 to
//                     confirm crits) on top of keen (new weapon.critFocus prop; J'Mal's
//                     blades already ride his DEX for hit & damage via the 1h house
//                     rule). Jason's FORCE PIKE is no longer unholy — it's a plain magic
//                     weapon PLUS a new FORCE PUSH ability (Dota Force-Staff style,
//                     3×/room): shove a foe and EVERY melee ally with their weapon out
//                     (melee'd within the last round) gets a FREE attack; Jason forgoes
//                     his own strike. Bot-Jason force-pushes when 2+ melee allies are
//                     ready. domtest +4.
//  3.33.1 2026-07-06  Draymus's voice: DRACULA (11labs, user pick) — the dhampir
//                     necromancer now speaks with a cold, aristocratic menace.
//  3.33.0 2026-07-06  SUMMONING Phase 2 — the summons now SOAK: an enemy's melee can
//                     swing at a summoned undead instead of a hero (mixed into its
//                     random target pool; resolved as an enemy-vs-summon blow, the
//                     dominate-kin pattern). Drawing fire is half the point of raising
//                     them. Plus PF1 SUMMON NUMBERS: each Summon Undead raises the PF1
//                     count — 1 (I), 1d3 (II), then 1d4+1 (III–IX) — of a CR-appropriate
//                     undead, with ONE kind picked at random from the choices at that CR
//                     (no extra player step). So Summon Undead V = 1d4+1 CR-3 undead,
//                     IX = 1d4+1 CR-8/9 undead, etc. domtest updated.
//  3.32.0 2026-07-06  SUMMONING SYSTEM (experiment) — Draymus's SUMMON UNDEAD I–IX: a
//                     Summon Monster line that raises UNDEAD to fight for the party.
//                     Summoned minions ride in the enemy array flagged ALLIED — they
//                     take turns striking real foes, render in the PARTY ROW (green ☠️
//                     card, not targetable by the party), don't block room-clear, and
//                     crumble after ~rounds/level. New SKELETAL OGRE (CR 6) fills the
//                     undead CR gap. Draymus prepares one summon at EVERY spell level;
//                     bot-Draymus opens a fight by raising his strongest undead. Char-
//                     gated signature spells are now always castable by their character.
//                     PHASE 1: foes don't yet target the summons back (no soak) — next
//                     pass. domtest +7.
//  3.31.0 2026-07-06  DRAYMUS the NECROMANCER — a playable dhampir wizard AI-hero
//                     (Agent of the Grave, author of the Mortiari Manifesto). New
//                     DHAMPIR race (+2 Dex/+2 Cha/−2 Con, darkvision 60, negative
//                     energy heals). He wields the ANGELBONE SCYTHE (2d4 ×4, unholy —
//                     bites the good). As a necromancer SPECIALIST he gets a char-gated
//                     death arsenal a normal wizard lacks: CHILL TOUCH + ENERVATION
//                     (new negative-energy touch spells) + SLAY LIVING, on top of the
//                     wizard's own death spells (darkness, cloudkill, finger of death,
//                     horrid wilting, wail of the banshee). FUTURE: a summoning system
//                     so casters can raise fodder to the battlefield. domtest +7.
//  3.30.0 2026-07-06  SIGNATURE WEAPON QUALITIES: named blades now carry their own
//                     magic INTRINSICALLY — always on, no matter the wielder's class,
//                     level or +N tier (the +N still rides the in-game gear). Gabriel's
//                     REDEEMER is flaming burst + holy; Freya's Balrog's Blade flaming;
//                     Femmik's Lammas & J'Mal's Sabers keen; Jason's Force Pike unholy
//                     (bites the Heavenly Host); Reese's Stormcaller shock. New weapon
//                     riders: shock (+1d6 elec) & frost (+1d6 cold), routed through the
//                     foe's resistances like flaming. J'MAL'S DRAGON SHIELD: a bashing
//                     heavy shield he attacks WITH — two swings a round AND he keeps his
//                     shield AC (+2, unlike a normal dual-wielder). CLIENT: a character's
//                     signature weapon now shows on the sheet as "★ Redeemer (flaming
//                     burst · holy)" instead of a blank slot (Josh's report). domtest +7.
//  3.29.0 2026-07-06  CHARACTER BATCH (1 hero + 7 foes): SAVAGE — a playable
//                     tiefling BLOODRAGER (greataxe; cleave + magic-fueled Rage +
//                     a self Bloodline Surge; slow spell progression), voice Sanjay,
//                     zoomer-brute banter. Seven new enemies: the HEAVENLY HOST gains
//                     Angel Bro (Erelim CR8), two aasimar gunslingers (twin PISTOLS
//                     CR10 ranged; a SHOTGUN CR10 that scatters the whole party), an
//                     angel field-CLERIC (CR11, big channel healing), an angel
//                     CAVALIER knight (BOSS CR14), and CHAD — an aasimar PALADIN
//                     champion (BOSS CR17) swinging THE GOLDENROD (+5 holy 2H hammer,
//                     3d6+18). Plus SOIRSE — a succubus BARD boss (CR10, CE) whose
//                     Dominate is modeled as Hold Person (DC 20). Movanic Deva art
//                     refreshed. All wired into every MON map (gang/art/type/align/
//                     boss/natural) + domtest coverage.
//  3.28.6 2026-07-06  DEFLECTION bonuses modeled: Shield of Faith is now a deflection
//                     bonus — it stacks with armor + Mage Armor but takes the HIGHER
//                     vs a Ring of Protection (they don't stack), and the caster bot
//                     no longer wastes a cast when it grants no AC increase (e.g.
//                     Celeb, who has a +2 ring). Itemized in the AC tooltip.
//  3.28.5 2026-07-06  Reese token cache-bust: the token art was swapped under the
//                     same /tokens/reese.webp URL, so browsers kept the old cached
//                     image (even on hard refresh). His avatar URL is now
//                     /tokens/reese.webp?v=2 so it re-fetches. (Server image was
//                     always correct — a blue winged Strix archer.)
//  3.28.4 2026-07-06  CELEB Mage Armor fix: _preDoorBuffs + run-ability stocking
//                     used kitFor(m.cls), which for a Theurge is the fighter
//                     DEFAULT_KIT (no Mage Armor) — so Celeb never auto-cast Mage
//                     Armor and fell back to Shield of Faith. Both now use his real
//                     ability list (celebKit). Also: new Reese token/portrait art.
//  3.28.3 2026-07-06  BLIND ACCESS fix: the only dungeon entry ("Hit the Dungeon")
//                     was buried in the opacity:0 role="dialog" bank popover, which
//                     VoiceOver's item chooser can't surface — Josh couldn't find
//                     any way in. Added always-present sr-only "Enter the Dungeon" /
//                     "Spectate the Dungeon" buttons (client-static). Sighted button
//                     unchanged. LESSON: never bury a mode's sole entry in a hidden dialog.
//  3.28.2 2026-07-05  BANTER anti-repeat: linePool.choose never replays the same
//                     bark twice in a row for a (char,kind) — a one-line pool now
//                     rerolls fresh instead of parroting (Reese said the same
//                     line 3× in a row). Also de-tersed Reese's persona (his
//                     "clipped, few words" prompt was collapsing the LLM output).
//  3.28.1 2026-07-05  VOICES: Binch → Tresdin (was Grace). The Tresdin trio (Freya,
//                     Sirona, Binch) now shares a SURLY/GRUMPY/FIRM delivery tuning
//                     (steadier, less theatrical, a touch slow) + Binch reworked to
//                     a cantankerous, easily-annoyed old Besmara sea-dog.
//  3.28.0 2026-07-05  CELEB unarmored defense: he wears no armor but adds BOTH his
//                     DEX and his WIS modifier to AC (monk-like, Nethys balance),
//                     stacking with his auto-cast Mage Armor. (Mage Armor was
//                     already a L1 arcane spell in his kit + auto-cast pre-fight.)
//  3.27.2 2026-07-05  VOICES (user picks): Femmik=Sean, Freya=Tresdin, J'Mal=Ultron,
//                     Jason=Okole, Reese=Felix. Also fixed Sirona → Tresdin (was Sarah).
//  3.27.1 2026-07-05  FLIGHT vs CONTROL fix: a corporeal flyer that is HELD
//                     (paralyzed / Hold Person) or GRAPPLED (Black Tentacles &c.)
//                     is dropped/dragged down — grounded melee can now reach it
//                     (_canReach + the enemy target filter). Real wings (Reese)
//                     still beat DISPEL, but not control. Incorporeal ghosts
//                     (Vesorianna) still drift out of reach.
//  3.27.0 2026-07-05  DUNGEON QoL + class/hero pass: (1) new SETTINGS action
//                     "Reset helpers to my level" — lowers AI helpers DOWN to the
//                     invoking human's level (never up; gear & gold untouched).
//                     (2) CAVALIER now fully selectable, with its CHALLENGE feature
//                     (name a foe → +cavalier level bonus damage vs it this room);
//                     Freya is now a Cavalier. (3) FIRE + LAW domains added; Jason
//                     now runs Fire+Law (was Trickery+War). (4) New AI-hero REESE —
//                     a Strix Eldritch-Archer MAGUS: INNATE undispellable flight
//                     (real wings) + spellstrike through his bow "Stormcaller".
//                     Added the Strix race. (Heroes already start L1 with no gear.)
//  3.26.0 2026-07-05  TWO VILLAIN FACTIONS imported from the Hell's worlds, each
//                     its OWN gang (they never share a room). HELL'S LEGIONS
//                     (gang 'devil', fills the low-mid CR gap): Imp (CR2), Accuser
//                     (CR3), Erinyes (CR8 archer), Bone Devil (CR9), Horned Devil
//                     (CR16 boss), Pit Fiend (CR20 boss). THE HEAVENLY HOST (new
//                     gang 'celestial', GOOD-aligned so hero Smite Evil misses):
//                     Hound Archon (CR4), Bralani Azata (CR6 ranged), Lillend
//                     Azata (CR7 support/heal), Movanic Deva (CR10), Ghaele Azata
//                     (CR13 boss), Astral Deva (CR14 boss). Real Foundry art.
//  3.25.0 2026-07-05  HELL'S VENGEANCE/REBELS PCs → 4 PLAYABLE AI-HEROES (real
//                     Foundry builds): Femmik Embersword (Ifrit Dawnflower Dervish
//                     bard — new BATTLE DANCE: his Inspire Courage is self-only &
//                     DOUBLED; DEX-finesse scimitar "Lammas Aeternum"), Freya
//                     Kusanagi (half-elf Samurai/Hellknight, flaming katana),
//                     J'Mal (hobgoblin Red Mantis Assassin/Rogue, twin sawtooth
//                     sabers), Jason (tiefling Cleric of Asmodeus, reach force
//                     pike, trickery/war domains). Added Ifrit + Hobgoblin races.
//                     REMOVED the old freya/jason/jmal ENEMY stat blocks (they're
//                     heroes now, not villains).
//  3.24.0 2026-07-05  SLAYER Studied Target (Stage 2, completes the class): a
//                     SWIFT/free-action mark on ONE foe — every attack the slayer
//                     makes against it gains +N insight to hit AND damage
//                     (N = 1 + 1 per 5 levels → +1/+2/+3/+4/+5 at 1/5/10/15/20).
//                     Re-study any turn to switch marks; clears each room. Bonus
//                     mirrors Smite in _swingVsAC; the slayer bot auto-studies its
//                     prey. Kai Ginn now marks his quarry.
//  3.23.2 2026-07-05  Reporting pass 3 (Josh): cut the DR FLUFF — the once-
//                     per-fight reveal is now terse "DR 10/magic" (was "…only an
//                     enchanted weapon bites through / rely on spell damage"),
//                     and the per-hit "−N DR" tag is gone everywhere (DR still
//                     soaks; the reduced number speaks for itself). Blind TURN
//                     PROMPT restored to "Your turn." + the terse enemy list
//                     (name, N of M HP, flying) so he can numpad-target — I'd
//                     over-trimmed it to just "Your turn."
//  3.23.1 2026-07-05  Reporting pass 2 (Josh, mostly client/live): blind TURN
//                     PROMPT is now just "Your turn." (no HP/enemy/spell dump —
//                     he uses H/E/?); the quick TARGET LIST is name + HP + flying
//                     only, with CR moved into the E-inspector (enemyDesc). Plus:
//                     the CR-16 devil-rogue '???' (unspeakable for TTS) is now
//                     the "Nameless Horror". (Still open: segmented S, rage trim,
//                     dominated-foe turns.)
//  3.23.0 2026-07-05  CONSISTENT/SUCCINCT REPORTING (Josh) — pass 1: dropped HP
//                     totals from every attack line (enemy→hero hits, damage
//                     spells, spellstrikes, missiles, rays) — text AND TTS now
//                     read "X hits Y for N", no "(45/80)"; the rogue Sneak rider
//                     reads "(+21 sneak)" (base vs bonus clear, no die count);
//                     TAUNT now reports grouped counts like every other
//                     multi-target result. (More passes: turn prompt, terse
//                     target list, segmented S, rage-desc trim, dominated foes.)
//  3.22.0 2026-07-05  CELEB STAGE 2 — SPELL SYNTHESIS (Kobold Press): a limited
//                     number of times per room (1/2/3 at L5/11/17) he casts ONE
//                     arcane + ONE divine spell in a single turn. His AI lines up
//                     the pair by consulting his own brain once per school, so he
//                     favors party buffs (two of them) or a buff + a debuff. The
//                     pair lands at −4 to enemy saves / +4 caster level vs SR.
//  3.21.0 2026-07-04  FLANKING (Tobias): once a SECOND melee ally joins the same
//                     foe, both flank it — +2 to hit, and Sneak Attack turns on
//                     for rogue-likes (Kelda + Kai). The first to close gets
//                     nothing (moved up alone); tracked per-room on the foe.
//  3.20.0 2026-07-04  SLAYER is a playable class (ACG, ranger+rogue) — Stage 1:
//                     now human-selectable, DEX-finesse build, and Kai Ginn is a
//                     Slayer. He already had the chassis (d10/full-BAB/good
//                     Fort+Ref), martial weapons, an 8-ability maneuver kit, and
//                     Sneak Attack (SNEAK_CLASSES) — this wires it up. Studied
//                     Target (swift per-foe mark) lands in Stage 2.
//  3.19.3 2026-07-04  Theurge spellbook fix: the loadout system has no 'theurge'
//                     KIT, so Celeb's Spellbook pool read EMPTY at every level
//                     (looked like "no level-1 spells"). _loadoutModel/_rebucket
//                     now source his injected celebKit for the display; his
//                     in-combat casting was already correct.
//  3.19.2 2026-07-04  Theurge PREP SPLIT: Celeb's casts each spell level are now
//                     HALF arcane / HALF divine (two pools). Spells on BOTH class
//                     lists (Dispel Magic, Prot. Evil, Hold Person…) are 'both' —
//                     they fill whichever half he needs and their save DC rides
//                     his BETTER stat. Non-theurges keep one shared pool.
//  3.19.1 2026-07-04  Theurge fix: the runtime cleric kit carries a `channel`
//                     ability that leaked into Celeb's union — skip it (a
//                     theurge does NOT channel energy).
//  3.19.0 2026-07-04  CELEB IS A THEURGE (Kobold Press 3pp) — Stage 1: dual
//                     arcane+divine PREPARED caster on the true d6/½-BAB chassis
//                     (glass cannon, no armor). His kit is the UNION of the real
//                     cleric (divine, WIS DCs) + wizard (arcane, INT DCs) lists —
//                     the widest spell selection in the game, buff/dispel-forward
//                     (Tim's playstyle). Dual-stat DCs via per-spell dcStat. NO
//                     channel, NO domains (he isn't a cleric). Spell Synthesis
//                     (double-cast) lands in Stage 2.
//  3.18.1 2026-07-04  ART FIX + POLICY: the v3.17.1 "remove token-* files"
//                     also stripped 63 HERO-AVATAR tokens the picker uses —
//                     un-archived; pruned 3 dead manifest entries (Clenchjaw/
//                     Kelda Rogue/Nigel). NEW asset standard (Tobias): keep
//                     full art, just webp + max 1920 wide — downscaled 48
//                     oversized portraits to 1920w and converted the last 2
//                     PNGs (gabriel, form_tiger) to webp (DB kit_json + refs).
//  3.18.0 2026-07-04  CROP STATION made NON-DESTRUCTIVE (after the earlier
//                     display bug caused silent repeat-saves that baked 215
//                     portraits down to 570×600): all 216 restored from their
//                     .orig. Now the editor ALWAYS loads the pristine original
//                     (new /api/croporig serves the .orig), Save bakes the crop
//                     at the ORIGINAL's NATIVE resolution (no downsample, no
//                     compounding), and the zoom floor is "fill" (no confusing
//                     letterbox — the game card always covers). Re-crop anything
//                     forever; the original is never touched.
//  3.17.3 2026-07-04  CROP STATION zoom-out floor = "contain" (SUPERSEDED by
//                     3.18.0's fill floor): scrolling out stopped at the whole
//                     image fitting instead of shrinking into a void
//  3.17.2 2026-07-04  GEARGHOST grounded: the haunted war-chassis is a HEAVY
//                     mech, NOT a flyer — flight removed, reprofiled slow/tanky
//                     (Large, 4-legged, HP 45→60, one 1d10+6 spectral slam,
//                     Fort↑/Reflex↓) keeping its weird powers (DR 10/magic +
//                     poltergeist kin-repair) plus a new glitch-wail (fear DC 15)
//  3.17.1 2026-07-04  Zombie → GHOUL ANTIPALADIN (Antipaladin 13 risen as a
//                     ghoul: paralysis, Touch of Corruption drain, dread aura,
//                     channels negative for undead). CROP-SAVE FIX: editor now
//                     cache-busts the background so saves stick + reflect;
//                     zoom-out bakes grey letterbox. token-* art archived,
//                     abrogail-thrune-ii removed.
//  3.17.0 2026-07-04  TWO NEW AI HEROES: BINCH (Cleric of Besmara —
//                     Trickery[new domain]+Liberation, older-woman voice) and
//                     CELEB (Cleric of Nethys — wears NO armor, wields arcane
//                     Stoneskin/Overland Flight/Dimension Door/Teleport his
//                     brethren lack). NEW Trickery domain (Copycat power).
//  3.16.0 2026-07-04  ROSTER SURGERY: ghast→Ghoul Crusader (fallen Shining
//                     Crusade cleric-ghoul), gargoyle→Mecha Gargoyle (Unity
//                     construct, elec-vuln), medusa→3 classed medusa-kin
//                     (archer/swashbuckler/sorceress, Shudderwood), Port Peril
//                     Kingsguard (F12), Vampire Monk (Mnk17), NEW Hellknight
//                     warband Freya(F15 +5 flaming katana)/Jason(Asmodean
//                     cleric)/Jmal(hobgoblin rogue, 8d6 sneak)
//  3.15.0 2026-07-04  CROP STATION: settings-menu panel — pick any card
//                     image (enemy portraits + hero tokens), drag/scroll to
//                     reframe inside a live dungeon-card preview (name, HP
//                     bar, level, AC), Save bakes the crop server-side
//                     (/api/croplist + /api/cropsave; first save keeps .orig;
//                     NEW ./public:/app/public volume)
//  3.14.2 2026-07-04  FULL-CARD ART FOR EVERYONE: every monster token now
//                     pairs a /portraits/ entry (no more circular-mask
//                     fallback on fungal/charau-ka/robots/new bosses);
//                     CONSTRUCT healers REPAIR with drills (drill SFX),
//                     no more black-magic prayers from the Gearghost
//  3.14.1 2026-07-04  INSPIRE COURAGE scales per PF1 (+1/+2/+3/+4 at
//                     1/5/11/17) — Elodie at 17 sings the party to +4 hit
//                     and damage (aura + manual cast; one _inspireBonus)
//  3.14.0 2026-07-04  FILL 4: one click seats random AI until the poker
//                     table holds 4 total players (table:fillBots upTo) —
//                     the quick small-game setup. + banter variety rule
//                     (BANNED STOCK OPENERS: no more "well well look who")
//  3.13.3 2026-07-04  MONK STRIKE POOL: every monk (hero AND villain, plus
//                     the Pugilist robot and Bent-Beak) alternates bruce kiai
//                     / punisher yell / bamboo smacks per attack (MONK_SFX,
//                     11 sounds, exported from monsters.js)
//  3.13.2 2026-07-04  NEGATIVE ENERGY MENDS UNDEAD: antipaladin bots skip
//                     undead targets for Touch of Corruption/Vampiric Touch
//                     (_spellWorksOn), humans get a spoken refusal (action
//                     kept); vamp_bodyguard token recentered on his helmet
//                     (new per-monster artPos field)
//  3.13.1 2026-07-04  KAI'S BASTARD'S BLADE (fauchard: 1d10 18-20/×2 REACH,
//                     rides his DEX for hit+dmg, Improved Crit at L9+) +
//                     Josh quick wins (taunt results counts-only, RAGE line
//                     trimmed) + honest reboot toast (no more 'xhr poll error')
//  3.13.0 2026-07-04  TELEPORT TACTICS + THE THRUNE PAIR: Dimension Door/
//                     Teleport (wiz/sorc/magus) blink a melee ally —
//                     untouchable until the caster's next turn, next strike
//                     reaches ANY foe w/ full attack (bots use it on flyers);
//                     WW Deathblade spellstrikes = Inflict Critical Wounds
//                     4d8+11 (HEALS undead struck); Barzillai RAW I16 w/ +5
//                     flaming-burst mace + cover art, ALWAYS paired with
//                     Rivozair, devil-bound blue dragon (18 HD boss: 12d8
//                     lightning breath, arcane fire, her own roar as hype)
//  3.12.0 2026-07-04  HYPE TRACKS: Maestro themes extracted from the FVTT
//                     worlds play when a boss room opens (echoes to the poker
//                     table) — Kevoth-Kul/Tool, Brogwort/Backstreet, Vrood/
//                     Radiohead, Ikualo'a/roar, Saurian/gibberish. PLUS the
//                     Black Sovereign draws BURNING HATE (+5 VICIOUS
//                     greatsword: 4d6+17, 1d6 recoil/hit, disarmable,
//                     flaming-eviscerate SFX). ALL 10 imported bosses
//                     recomputed PF1-LEGIT from source-actor scores, even
//                     where OP (Kevoth +30/AC 19 raging, T-rex 4d6+16,
//                     wizard-HP wizards, Tar-Baphon paralyzing touch DC 25).
//                     ADVANCEMENT: bosses always +2..4 levels (+1-2 CR, all
//                     stats); ELITE regular spawns fill thin CR bands; boss
//                     cap 13→20 (Warden/Abrogail/Kevoth/Overlord/Amalokla/
//                     Brogwort/Tar-Baphon were unreachable!); boss marker is
//                     now a ☠️ + blood-red ring (crown = Loot Lord only)
//  3.11.0 2026-07-04  BOSS EXPANSION 8→18: Golden Saurian rename+gibberish SFX,
//                     dragons get the FULL kit (melee+arcane+divine, boss-only),
//                     ex-PCs Blackout (drow slayer, SR-25 rifle) & Ragh (orc,
//                     return-beam+mjolnir), Palace Uniques (Kevoth-Kul CN,
//                     Amalokla, Brogwort), CC canon (Vrood 14, Vorkstag 10,
//                     TAR-BAPHON W20 capstone)
//  3.10.1 2026-07-04  ART PURGE + boss enforcement: badger removed (no real
//                     token exists), goblin rogue/shaman get real tokens
//                     (Commando + cleric-priest) — 124/124 enemies have art;
//                     zernibeth & abrogail now IN BOSS_KEYS (were boss-only
//                     by comment, spawnable in fact)
//  3.10.0 2026-07-04  THE SHACKLES (task #61 batch 2): 21 imports from the
//                     03-shackletastic world — 'pirate' gang (lubber→Capt.
//                     Maris + the Fungal zombie crew), 'sahuagin' + 'charauka'
//                     warbands, bosses Ikualo'a (Huge T-rex) & Capt. Thrune
//  3.9.1  2026-07-04  POST-RESTRUCTURE AUDIT (Tobias mandate → CLAUDE.md #9):
//                     require graph + destructured exports verified clean;
//                     fixed 7 refs to nonexistent spell_invoke.mp3 (pre-cast
//                     + enemy mirror/fly/invis casts were MUTE); docs synced
//                     to the split (ARCHITECTURE/DUNGEON/AI-NOTES/map)
//  3.9.0  2026-07-04  THE MACHINES (task #61): 17 Iron Gods robots imported
//                     from the f1 Foundry world — gearsmen/drones/mechas CR
//                     1/3→17, construct gang, elec-vulnerable, repair drones,
//                     Thought Harvester holds, Scraper grab-shock-crush,
//                     Warden + Overlord bosses; tokens from foundry-media
//  3.8.2  2026-07-04  HOTFIX: 4 mixin free-variable crashes from the Phase-2
//                     split — BUFF_META (Power Attack toast, the live one),
//                     titleCase (Bane badge), PARALYZE_DC (ghoul melee),
//                     MAGUS_SPELLSTRIKE_SFX (spellstrike) + sweep test
//  3.8.1  2026-07-04  pf1core façade: src/pf1core/index.js — THE one door to
//                     the rules engine (13 concept namespaces), purity gate in
//                     the suite; PGM (pgm.folkengames.com) consumes this
//  3.8.0  2026-07-04  Phase-2 COMPLETE — seam 4: HERO-ABILITIES mixin (attacks,
//                     every _ab* handler, pickers, spell math, SR — 2,686
//                     lines) to game/dungeon/abilities.js. Dungeon.js is now
//                     2,675 lines: turn loop + rooms + party + bot AI only
//  3.7.5  2026-07-04  concept split: pf1data/feats.js — feat trees, gating +
//                     *_FEAT_AT tables out of Dungeon.js module scope (pure
//                     pf1core, PGM-shared); Dungeon 5,697 → 5,325 lines
//  3.7.4  2026-07-04  Phase-2 seam 3: ENEMY-AI mixin — the whole villain brain
//                     (_monsterSwing/_enemyAct/maneuvers/caster brains/
//                     _detonate, 28 methods) moved VERBATIM to
//                     game/dungeon/enemyAI.js (factory: tuning consts)
//  3.7.3  2026-07-03  dispel ECONOMICS (bards fight/buff/heal too — foe-dispel
//                     only for spell-Fly/Invis/Haste-tier, never AC wards;
//                     peel order high-value-first) · Melee/Ranged attack
//                     buttons (mode param; bow+Melee refused turn kept)
//  3.7.2  2026-07-03  Dispel Magic = SPELL effects only (PF1, Tobias): clears
//                     spell-hold/slow/blindness; grapple/stun/sickness/nausea
//                     are physical and stay; Remove Paralysis frees ANY
//                     paralysis (even ghoul Su) + slow; bots pick accordingly
//  3.7.1  2026-07-03  Phase-2 seam 2: SERIALIZE mixin — publicState + cond/buff
//                     strips + _kitState/_heroACs/_xpInfo moved VERBATIM to
//                     game/dungeon/serialize.js (factory: takes fighterFeats)
//  3.7.0  2026-07-03  Phase-2 restructure seam 1: LOOT mixin — drops/roll-offs/
//                     equip/hock/potions + loot tuning moved VERBATIM to
//                     game/dungeon/loot.js (Object.assign onto the prototype)
//  3.6.0  2026-07-03  PF1 SPELL RESISTANCE: devils/demon + vampire court CR8+
//                     carry SR (11+CR-ish); hero spells test d20+CL(+Spell Pen)
//                     per target (slot spent on failure, AoE tallies); drow
//                     heroes (Olbryn) get SR 6+level vs enemy spells; AI skips
//                     unbeatable SR; supernatural gazes/shouts/channel exempt
//  3.5.3  2026-07-03  Chain Lightning joins the SND.lightning rotation (the
//                     Hetfield one-off stays on Storm of Vengeance)
//  3.5.2  2026-07-03  hero-card names left-justified (clear the face) ·
//                     Inspire Courage waits for the FIRST door (was singing
//                     at character selection) · Dismas real art (3.5.1 tail)
//  3.5.1  2026-07-03  PF1 spell DCs: 10 + SPELL level + mod (was 10 + CASTER
//                     level — L17 Chain Lightning read DC 37, now ~23) ·
//                     bots sear-channel only vs 2+ undead, paladins never
//  3.5.0  2026-07-03  class-progression reference (Josh): 'progression' action
//                     + blind X key — next-9-levels gains from _levelGains
//  3.4.0  2026-07-03  Domains Phase C: Domain picker — sighted "⛪ Domains ▾"
//                     panel + blind V menu (toggle picks, cap-enforced, lands
//                     next room) · cleric domain SPELLS join the castable set
//  3.3.2  2026-07-03  Selective Channeling codified for all channelers (feat
//                     tables + descs); undead-court priests burst-mend ALL
//                     wounded undead allies selectively (living spared)
//  3.3.1  2026-07-03  AI uses domain powers: bot 1d stage (ward/rage/bleed vs
//                     real fights, once/room) · enemy priests get Healer's
//                     Blessing (CR5+) + Death Priest/Vampire Priest Bleeding
//                     Touch (heroes bleed 1d6/turn until magically healed) ·
//                     Surge/Rage tightened to ONE swing/hit per PF1
//  3.3.0  2026-07-03  Domains Phase B: runtime granted powers — Liberation pool
//                     (level rounds/room, auto), Strength/War/Luck/Protection/
//                     Death actives (3+Wis/room, injected into the action list),
//                     Healing/Sun passives; hardcoded inquisitor FoM replaced
//  3.2.1  2026-07-03  Hold Person humanoid-only (PF1 RAW, Tobias's call) —
//                     _isHumanoid gate + AI knowledge + kit descs
//  3.2.0  2026-07-03  enemy metamagic parity (lich/arcane blasts+nukes Empower
//                     CL12+/Maximize CL16+, once each per room) · Slow now −1
//                     Reflex (both sides) · prone attacker −4 melee
//  3.1.1  2026-07-03  lightning SFX rotation trimmed (Mjolnir→thrown-weapon
//                     reserve, umbral bolt→umbral spells) per Josh/Tobias
//  3.1.0  2026-07-03  versioning formalized · wave-2 spells (Sunburst/Prismatic/
//                     Waves of Exhaustion/Banishment/Greater Heroism/Mass
//                     Suggestion/inq Greater Dispel) · Domains Phase A data
//  3.0.x  ≤2026-07-03 the informal "v3" era (see git history)
// HEADLINE — a very succinct (one or two sentence) summary of the LATEST version's change,
// posted to the poker table chat on every reboot (see server.js boot note). Rewrite this with
// each version bump; keep it player-facing and short (Tobias 2026-07-08).
//  3.37.93 2026-07-27 NUMPAD MANAGER (Josh: "we only have 9 keys" + Tobias: enable/disable features).
//                     New 'padpick' action + per-class db.hidden_pad: players hide abilities they
//                     don't use, and the pad renumbers instantly (slot indices stay stable — they
//                     index the UNfiltered _abilitiesFor array). Sighted: "🎛 My Pad ▾" popover with
//                     teach-as-you-go tooltips; blind: the N key (numbers toggle, Tab+Enter reach the
//                     whole list, Tab stops speak each ability's effect). Forerunner of feat swapping.
//                     Also: the GLORIOUS CHALLENGE bellow now announces the numbers actually APPLIED
//                     — 2×(streak+1) — and the first "awakens" cast admits its +2/−2 (silver-mirror
//                     showed "next: +4" then a bellow claiming +2; the math was right, the words lied).
//  3.37.94 2026-07-28 SHARED SHAKE IT OFF PAYS UP (found by the PGM parity smoke test): _shakeItOff
//                     checked raw class grants, so a Tactician-SHARED Shake It Off read as active
//                     everywhere but paid +0 saves to the sharee. Now routed through _twkActive —
//                     the share counts, inquisitor Solo Tactics counts, natural pairing unchanged.
//  3.37.95 2026-07-28 THE PAD IS TRULY YOURS + CELEB UN-BROKEN (Josh's nimble-wombat batch).
//                     (1) PAD MAP v2 (Josh's own design): N now opens a SLOT view — Tab reads numpad
//                     1-9 with what's mapped; pressing a digit opens an assignment menu (every pad
//                     action + Nothing to kill a key); assignments persist per class (db.pad_map),
//                     auto-fill covers unassigned slots in natural order, no gaps. Sighted: 9 slot
//                     dropdowns in the My Pad popover. Attack is finally announced (and movable).
//                     (2) BOT CELEB FIXED: _botAbility early-outed on kitFor().abilities.length —
//                     KITS.theurge (v3.37.85) has an empty abilities[], so Celeb was cantrip-locked
//                     for two weeks. Guard now uses _abilitiesFor (the real list). (3) PF1 RAW:
//                     Power Attack no longer applies to the backup crossbow (melee-only), Deadly Aim
//                     no longer applies to melee swings. (4) Backup-crossbow strikes SAY "with the
//                     crossbow" — the silent haste bonus shot sounded like a greatsword reaching a
//                     flyer (it never was; the reach rule held).
//  3.37.96 2026-07-28 MANEUVERS = FIGHTER-TYPE ONLY (Tobias's ruling on Josh's "does a bard need
//                     bull rush?"): standing rule codified in pf1data/abilities.js — combat maneuvers
//                     belong to FULL-BAB classes ("fighter" in the PF1 sense: fighter, ranger,
//                     paladin…), never ¾-BAB skirmishers/casters. Monk keeps them (RAW Maneuver
//                     Training); swashbuckler stays disarm-only by design. RANGER + ANTIPALADIN
//                     were full-BAB but missing the suite — ranger's kit now gets Trip/Disarm/
//                     Bull Rush/Grapple/Fight Defensively (antipaladin already rode the fighter
//                     kit). Bards never had Bull Rush — Josh's worry was hypothetical, now a
//                     domtest-guarded invariant.
//  3.37.97 2026-07-29 SCRAMBLED-LYNX BATCH (Josh, both notes verified in the log). (1) PAD CATALOG
//                     UN-HIDE: his v1 hide/show hides emptied the v2 assignment menu (Gweyir showed
//                     only attack/challenge/tactician/cleave) — the N catalog now comes from the
//                     SERVER pad model incl. hidden abilities (marked, assigning restores; spells
//                     excluded via new model slvl), and padPick assign un-hides server-side.
//                     (2) HOLD FUTILITY, ROOM-WIDE: per-hero 2-strike ledger let a boss waste
//                     ~2×party turns holding down the line — now 3 failed holds TOTAL abandon the
//                     tactic ("he should've brought out the big boy spells quicker"). (3) HOPELESS-
//                     CANTRIP ESCALATION: Celeb zapped Jolt at touch 32 for NINE rounds needing an
//                     18 while holding Slay Living (landed later for 125) — when the at-will needs
//                     17+ vs the deadliest foe, the bot now reaches for its highest SAVE-based
//                     leveled spell (no attack roll — ignores AC and mirror images), SR risk and
//                     all. Gabriel-vs-flyers re-verified: crossbow every time, now clearly narrated.
//  3.37.98 2026-07-29 SILENT OVERFLOW CAP (Josh, sunny-musket/jazzy-acorn: "the voice says
//                     'skipping X number of lines'… if this is the backend compensating it
//                     shouldn't be reported to the user"). He's right — blindMode's >8-line
//                     backlog cap (fires on joining a run / busy rounds) kept its CAP but lost
//                     its NARRATION: the voice now just starts at the fresh news, the capped
//                     lines stay on screen. The big-room "Plus N more enemy actions" tally
//                     stays — that's condensed CONTENT, not plumbing. PRINCIPLE (his words):
//                     compensation happens behind the scenes; the player should never hear it.
//  3.37.99 2026-07-30 TWO NEW BOT PRINCIPLES (Josh, plucky-gecko d5 — log truth: his casters were
//                     EXCELLENT R1-7, stripping 4 boss wards incl. crashing its Fly, and Suffocation
//                     killed Vakra; but once Celeb ran dry of save spells he Jolt-spammed touch AC 30
//                     needing a 20, and Femmik charmed the boss — Will +17 vs DC 20 — near the end).
//                     (1) WHEN YOU CAN'T HURT IT, HELP SOMEONE: a caster whose at-will is hopeless
//                     (17+ to hit) vs EVERY standing foe now heals the most-hurt ally (even chip
//                     damage) or raises a missing defensive buff instead of 5%-zapping. (2) MIND-
//                     CONTROL SANITY: never charm/dominate the LAST standing foe (its only value is
//                     attacking allies), and never even attempt it on a target that saves on a 4+
//                     — hold/laughter keep their try-twice gamble ledger.
//  3.37.100 2026-07-30 THE PROVEN-SAVER RULE (Tobias: "generally don't have either hero or villain
//                     ai attempt 'save or lose' type spells on targets that have already proven they
//                     have greater than 50% chance of making it"). Both brains now share the
//                     evidence rule: the FIRST attempt is always fair (you haven't seen the roll);
//                     after ONE observed save, retry only if the target still fails on an 11+
//                     (known save bonus vs the caster's DC). Hero side: the _ccLedger filter for
//                     savedie/save_debuff/charm/dominate (2-attempt cap stays as the floor).
//                     Villain side: _futileHold goes odds-aware after the first shrug (room-wide
//                     3-fail cap stays). Supersedes pure attempt-counting with real odds.
//  3.37.101 2026-08-01 TACTICIAN = MOVE ACTION + RUN TRANSCRIPTS (Josh's clarity batch + Tobias).
//                     (1) TACTICIAN is a MOVE action (Tobias's house rule — PF1 says standard; it
//                     was acting as the whole turn): drill the party AND still attack the same
//                     turn — freeAction plumbing, same as Challenge's swift; bot cavaliers now
//                     drill-then-fight in one turn. Desc states the scope plainly: the share lasts
//                     THIS ROOM ONLY, re-drill each room. (2) GLORIOUS CHALLENGE desc now states
//                     THE BONUS STICKS — every blow on the bellowed foe keeps it until it falls;
//                     re-bellow only to switch targets or bank a kill (Josh: "do I have to hit
//                     glorious every time?" — no, and the code always worked that way, challengeN
//                     rides every swing vs challengedId). (3) RUN TRANSCRIPTS (Tobias: "provide
//                     josh a text transcript of every run"): GET /transcript = dated index of
//                     recent runs (rescues erased codenames), GET /transcript/<name> = the full
//                     play-by-play, plain text, emoji-stripped, VoiceOver-friendly; streams the
//                     jsonl. Also verified from logs: unerring-moose was a DEATH not a stall (the
//                     bots cleared room 8 without him; the silence was his client dropping).
//  3.37.103 2026-08-01 TRANSCRIPTS LIVE IN THE GAME (Tobias: "redesign the transcript system to
//                     exist within poker dungeon"): the run codename on the meta bar is now a LINK
//                     (📜 name → this run's transcript page), and blind mode gets the T KEY — opens
//                     the current run's full written play-by-play in a new tab, mid-run or after.
//                     The pages were always served by the poker backend itself (never external);
//                     this makes them reachable from INSIDE the dungeon instead of by typed URL.
//  3.37.102 2026-08-01 TRANSCRIPT HOTFIX: /transcript was swallowed by the SPA fallback (served
//                     index.html) — routes moved under /api/transcript (+ /api/transcript/<name>),
//                     which the fallback excludes and nginx proxies to the backend.
//  3.37.105 2026-08-01 GLORIOUS CHALLENGE — TOBIAS'S LAW ("he GC a target, he downs that target,
//                     he gains a charge and can GC someone else. repeat"): the bellow is now a
//                     SWIFT MARK (freeAction — mark, then attack/Cleave the same turn, answering
//                     Josh's action-economy question); while the marked foe stands NO new glorious
//                     may be issued; downing the mark WITH YOUR OWN BLOW banks the charge (_gcBank,
//                     wired into the weapon-kill + cleave-kill sites); an ally stealing the kill
//                     frees the mark but banks NOTHING. Bot Gweyir marks-then-fights (falls
//                     through) and always finishes his live mark (_preferredFoe). Streak still
//                     resets each room; numbers unchanged (level + 2x(streak+1) dmg, -2x(streak+1) AC).
//  3.37.104 2026-08-01 THE SILVER-RABBIT/LUCKY-MOOSE BATCH (all four Josh reports log-verified).
//                     (1) PAD ASSIGNMENT = EXACTLY ONE KEY (his ruling: "stop reassigning
//                     everything"): the client PINS the current layout before a swap (padpick
//                     setMap writes the whole map atomically); a duplicate action's old key goes
//                     empty; nothing reflows — editing key 9 can never move key 8 again. Catalog
//                     now stance-filtered (no Deadly Aim offered to a melee slayer — his
//                     "wouldn't let me" was the pad refusing what it could never show).
//                     (2) KICK CONFIRM: "Binch just disappeared" = he dismissed her himself with
//                     a stray VoiceOver Enter — ally-dismiss now gets the Leave/Bail two-tap
//                     confirm, spoken with the ally's NAME. (3) BLAZE OF GLORY = SWIFT (house
//                     rule; PF1 standard): it's a +4-to-hit self-buff, never an auto-attack —
//                     now it keeps your turn, and the desc says to aim your own strikes after.
//                     (4) CHALLENGE TAG: hits on your challenged quarry say "(+N challenge)"
//                     like sneak/teamwork — lucky-moose's "bonus not applying" was nat-1s + the
//                     Scraper's chain-grapple eating turns; the damage was always in, now the
//                     line SAYS so. OPEN DESIGN Q (Tobias): RAW glorious gating (must down the
//                     challenged foe first?) + glorious-as-swift — awaiting his call.
//  3.37.106 2026-08-02 THE SUNNY-KETTLE/CLEVER-MIRROR PAIR (both log-verified). (1) GABRIEL'S
//                     DETECT-EVIL SPAM (Josh: "he casted it maybe four times... nothing evil in
//                     the room" — clever-mirror room 4 was worse: EVERY round, 8+ casts, 0 evil
//                     each time): _abDetectEvil only stamped markedEvil on EVIL foes, so a clean
//                     room never recorded it had been read and the bot re-burned a standard
//                     action forever. Every scanned foe now gets _devScanned; the bot only casts
//                     when an UNSCANNED foe stands (new waves scan fresh; per-room objects
//                     self-clean). (2) STUDIED TARGET VISIBILITY (Josh: "needs to be identified
//                     in the hot list just like the Cavalier challenge... unclear if it survives
//                     round to round" — sunny-kettle shows him re-pressing STUDY nearly every
//                     round on the SAME foe): it always persisted; now it SHOWS — the studied
//                     foe carries a Studied chip in the condition strip (spoken by the hot list
//                     and target picker exactly like Challenged), hits on the mark are tagged
//                     "(+N studied)" like challenge/sneak, and the STUDY announce states the
//                     duration ("holds until you study another or the room ends").
//  3.37.107 2026-08-04 SAVE YOURSELF (Josh, sneaky-dumpling + furious-penguin: "thought Celeb was
//                     suposed to save himself... no invis... and gavreial didn't heal"). Log verdict
//                     was HALF right: Gabriel healed CONSTANTLY (8 channels in the deva room, twice
//                     "Celeb back up!") — but Celeb truly never saved himself: slot-dry from round 4,
//                     he stood in an Elite Movanic Deva's reach (hits him on a 5) plinking resisted
//                     5-point rays for 12 rounds until SLAIN. ROOT CAUSE: no rule in the bot brain
//                     ever read the bot's OWN life bar — the "when you can't hurt it, help someone"
//                     branch (v3.37.99) only fires when the cantrip can't hit ANYTHING (17+), and
//                     his rays needed 13-15. NEW RULE: a PURE CASTER below 35% HP now (1) heals
//                     ITSELF if any heal is castable, (2) raises an unused sticky defensive buff,
//                     (3) dry of both with only a long-shot cantrip left (10+ to touch), gives
//                     ground on TOTAL DEFENSE — +4 dodge AC until it next acts ({guard:true}
//                     sentinel → m._totalDefense, applied in _foeTargetAC, cleared at its next turn
//                     and at the door). Martials/hybrids excluded on purpose — their sword IS their
//                     self-preservation. Guard sentinel is ignored while invisible and inside the
//                     synthesis pairing (never _useAbility'd).
//  3.37.108 2026-08-06 THE GUNSLINGER GAP (Josh: "when I run him... close to 100 routinely. When
//                     the AI runs it he's printing 30 to 40" — log-verified EXACTLY: bot Duristan
//                     in silent-salmon/fuzzy-pickle fired ONE "takes aim" shot (~35) every round;
//                     Josh piloting the same character in proud-otter threw 4-shot volleys for
//                     ~140). ROOT CAUSE: the single-shot ranged deeds predate the full-attack
//                     engine — Bullseye is ONE shot at +4, the Rapid Shot DEED two at −2 — but a
//                     BAB-6+ shooter's BASIC attack is a 4-5 shot volley (Rapid Shot FEAT already
//                     rides _attackOffsets), and the bot brain preferred ANY offense ability over
//                     the basic attack, every round, forever. Bots now skip both deeds once
//                     iteratives exist ((m.iteratives).length > 1); the buttons remain for humans
//                     and for low-level shooters (where 2@−2 really does beat 1@0). Affects every
//                     ranged bot: Duristan, Reese, Danger, hired rangers. Enemy-side gunslinger
//                     damage (Josh's "20-30") is CR-budgeted stat-block damage, not this bug.
//  3.37.109 2026-08-08 THE LOST-NOTES BATCH (Josh's three overnight reports, all log-verified on
//                     spicy-marmot). (1) THE .108 GUNSLINGER FIX NEVER ENGAGED for HIRED bots:
//                     the gate keyed on m.iteratives, which recruited AI-heroes don't carry (no
//                     derived scores) — Duristan was STILL "takes aim"-ing every round two days
//                     after the fix. Gate now also accepts level 6+ (every deed-holding class is
//                     full-BAB, so level ⇔ BAB). (2) THE FLYING LICH NOBODY SHOT: two causes —
//                     Farrah spent rounds 1-4 Dimension-Dooring allies at the flyer (a delivered
//                     ally's blink flags clear on strike, so the ferry branch re-fired forever;
//                     now ONE ferry per ally per room, then she casts again), and ranged bots had
//                     no flyer preference (now: a ranged/flyer-reaching hero prefers airborne foes
//                     — they're the ones nobody else can bite). (3) RAISE DEAD BETWEEN ROOMS WAS
//                     A LIE (Josh asked TWICE over a month): the death message + _useAbility gate
//                     both promise it, but the exploring-status router only ever passed run-long
//                     buffs — the ritual was refused at the door since the day it shipped. Raise
//                     rituals now pass while exploring. OPEN (Toby's call): Danger the ranger is
//                     bow-only but holds melee maneuver feats — backup blade, or archer purist?
//  3.37.110 2026-08-12 THE SHIELDED-WOMBAT VERDICT (Josh: "check your work... shooting a spider
//                     rather than a flying gargoyle"). Log says the run was mostly INNOCENT:
//                     Duristan is Lv 2 there (helpers scale to Josh's level) — at BAB 2 one shot
//                     IS the full attack, and the aimed +4 shot is his best play; and the Mecha
//                     Gargoyle never flew (it traded melee blows with Dismas from round 1 — Josh
//                     heard "gargoyle" and fairly assumed wings). The spiders he shot were the
//                     ones GRAPPLING his allies. BUT one real gap fell out: the ranged deeds'
//                     aim was hard-coded weakest-first, BYPASSING _preferredFoe and its .109
//                     flyer preference — in d4 Lv-2 Duristan aimed at grounded drones while the
//                     Collector flew. Deeds now aim through _preferredFoe. Also: domtest 120
//                     answers Josh's "have you TESTED the between-rooms tooltip?" — Mage Armor /
//                     Overland Flight / persistent buffs pass the door gate behaviorally,
//                     room-scoped buffs are correctly refused.
//  3.37.111 2026-08-12 THE DOOR WAS LOCKED FROM THE CLIENT SIDE (Josh, flying-anvil, testing as
//                     Olbryn: "Confirmed. I could not cast our per level spells before door
//                     opened"). He was right and the .110 test was HALF a test: domtest 120
//                     proved the SERVER accepts run-long buffs at the door — but the client
//                     disabled every ability control outside combat (sighted action bar + spell
//                     tiles hard-disabled; blind castSpell + pad digits hard-gated "Not your
//                     turn") — so no human could ever ASK. The server's door gate has been
//                     reachable only by BOTS (_preDoorBuffs) since the day it shipped. Now:
//                     while EXPLORING, sighted buttons/tiles enable and blind presses pass
//                     through; the server refuses ineligible casts with its toasted+SPOKEN
//                     reason, and the sighted tooltip teaches the door rule. Combat turn-gating
//                     unchanged. LESSON (again): test the full path the PLAYER walks, not the
//                     layer the fix lives in. Also from the same note, queued for next batches:
//                     prep-menu slot counts ("4 of 7 prepared"), player-facing Dimension Door
//                     targeting (ally/foe pickers) — tracked.
//  3.37.112 2026-08-13 THE ORACLE WAS NEVER SPONTANEOUS + THE 50/50 BLINK (both Josh, cozy-pebble
//                     + rowdy-musket). (1) "Hold person is spent for this room????? It's a 2nd lvl
//                     spel... I think not!" — dead right, and bigger than Hold Person: the oracle
//                     kit CLONED the cleric's prayer list as-is, prepared-style once-per-room caps
//                     included, despite the comment declaring oracle a full spontaneous caster.
//                     Every leveled prayer now converts to cost:'slot' on the clone (cast while
//                     slots remain); Channel stays a room-metered feature, Bless stays the
//                     cast-once run blessing. Vasoriana/Rhyarca/Casandalee/Elfrip all affected
//                     since oracles shipped. (2) Ferried by Dimension Door, Josh's sword worked on
//                     flyers "about 50-50": the blink window (_tpStrike) was honored by _canReach
//                     (bots) but NOT by _playerAttack's crossbow-draw branch — a blinked human
//                     still drew the crossbow at a flyer unless it happened to be grappled/held.
//                     Blinked melee now swings steel, as the announce promises — and the announce
//                     NAMES the airborne prey ("The airborne Lich is in reach of your blade now"),
//                     answering "it does not tell me who I am expected to target."
//  3.37.113 2026-08-16 STALE CLIENTS FINALLY ANNOUNCE THEMSELVES + VAMPIRES ARE UNDEAD (Tobias's
//                     ruling). (1) THE PRE-DOOR MYSTERY, third round: Josh "still cannot cast per
//                     lvl spells before door" — but his 1:25 AM attempts produced ZERO server
//                     traffic while the deployed client provably carries the .111 pass-through
//                     gates. Verdict: a STALE CLIENT — his SPA tab lives for days without a page
//                     load, so no deploy ever reaches him until a hard refresh he only does when
//                     a patch note says so. Durable fix: the client bakes CLIENT_BUILD and
//                     compares it against /api/version's clientBuild every few minutes — on
//                     mismatch it toasts AND SPEAKS "a new game version is live — press Command
//                     Option R". No more silent staleness, ever. (2) VAMPIRES (Tobias: "vampires
//                     are undead, not constructs"): the base 'Vampire' was the only one of 13
//                     missing type:'undead' (also making it inconsistently dominable — fixed),
//                     and the mind-immune refusal now names the foe's ACTUAL nature ("it is
//                     UNDEAD — the mind behind those eyes is dead") instead of the one-size
//                     "undead and constructs" line Josh mis-heard. RAW unchanged: undead are
//                     immune to mind-affecting. (3) fuzzy-salmon synthesis audit: LEGAL — every
//                     pair was arcane+divine (Tentacles+Air Walk/ProtFire/RM; Slow+RM/Holy
//                     Smite); Josh heard consecutive rounds as one pair.
//  3.37.114 2026-08-17 THE THIRD GATE — AND AN APOLOGY OWED (Josh, invisible-anvil, testing on a
//                     FRESH browser with CURRENT files: "It is not your turn!... there is a
//                     fallacy in your testing"). He was right and the stale-tab theory was WRONG
//                     for him: his spellbook cast path had its OWN turn gate (the digit-casts and
//                     Enter-casts checks inside the sb submenu) sitting UPSTREAM of the castSpell
//                     gate .111 fixed — so the fix was real but unreachable from the spellbook,
//                     which is exactly where a sorcerer's Mage Armor lives. NEW RULE, no more
//                     whack-a-mole: EVERY blind turn-gate (spellbook, imbued, ally-pick, dispel-
//                     pick, mode-pick, pending-target, features, castSpell) passes through while
//                     EXPLORING — the SERVER is the single judge of what's door-legal, and its
//                     refusal is spoken. ALSO: MAGIC MISSILE IS TARGETABLE (Josh's day-one ask,
//                     re-reported: "it's a directly targeted spell... absurd") — the auto-snap-
//                     to-deadliest exception is gone; missile prompts for its target like every
//                     other single-target spell. Balance check from his flyer run (stale-anvil):
//                     the "maximized fireball" at level 6 was an EMPOWERED one (46 fire, CL~7)
//                     at DEPTH FOURTEEN — the deep-run ramp, working as intended.
//  3.37.115 2026-08-17 THE POKER-SIDE PAIR (Josh's two asks, same-day): (1) TABLE CHAT works like
//                     the dungeon's — backslash focuses the chat box ("Type your message. Enter
//                     sends, Escape cancels."), a sent message confirms out loud ("Message
//                     sent.") and hands the keys back to the game, Escape cancels the same way.
//                     Incoming table chat was already spoken (BlindMode.onChat). (2) W = WHO'S
//                     STILL IN THE HAND: "Still in: Josh, you; Fred, all in; Concetta — 3 of 6.
//                     Folded: Kate, Vaughan, Chef." Names tag YOU and all-ins, then the folded
//                     list. Both keys are blind-mode-only, table-screen-only, and teach
//                     themselves in help mode. Both were free keys (W unused; backslash mirrors
//                     the dungeon's own chat key — same muscle memory both screens).
//  3.37.116 2026-08-20 THE PROUD-MIRROR GRAB-BAG (Josh's overnight six-pack, log-verified).
//                     (1) GROUNDED SUMMONS STOP PUNCHING THE SKY: his raised dead were "rending"
//                     airborne Bone Devils — the summon turn at Dungeon.js picked weakest-first
//                     with NO flying check. A flightless summon now claws at the air ("the
//                     survivors are airborne, out of its reach") like everyone else. (2) THE
//                     GOATS ARE GONE: Tiger/Bear wild shapes (shift AND attack) played the yak
//                     placeholder — tiger now ROARS, bear GROWLS (staples atkSound + kit form
//                     sound, normalized post-override — trap instance #4). (3) HAWK FORM GETS
//                     TALONS + AIRBORNE REACH: it had NO natural weapon and never set
//                     canHitFlyers, so a FLYING druid drew the CROSSBOW at flyers ("they ain't
//                     got no hands to be windin that crossbow"). form_hawk talons (2×1d6) +
//                     _abForm sets canHitFlyers + per-turn re-assert like Overland Flight.
//                     (4) GLAIVE (and longspear) GET REACH: the SRD staple rows never carried
//                     reachFly, so the "representative polearm" fought like a shortsword while
//                     every custom fauchard plucked flyers. NOT bugs (explained in the notes):
//                     Greater Rage exists and bellows its tier (log receipts, numbers on the L
//                     buff chip per Josh's own 2026-07-04 ruling); the "rending Erinyes" were
//                     his OWN summons; no teamwork feats = 3 casters + a barb (pairing rule,
//                     working correctly); wild-shape duration self-answered.
//  3.37.117 2026-08-20 THE BOALI CURSED CREW SETS SAIL (Tobias: imported live from his Shackles
//                     FOUNDRY world via the MCP bridge — get-world-info/get-character straight off
//                     the running server). Six new UNDEAD pirates join the bestiary, statted from
//                     their actual Foundry sheets: Boali Reaper (CR2, the Cursed Scythe), Boali
//                     Sworn Soldier (CR4, raging falchion), Boali Stormcaller (CR6, storm-sorcerer
//                     arcane caster), Cursed Able (CR3 rank-and-file), Cursed Bos'n (CR6 brawler —
//                     his to-hit drives the generic grapple AI), Cursed Captain (CR7 swashbuckler,
//                     evasion + high reflex for the parry feel). All type:'undead' (mind-immune,
//                     unsuffocatable, Searing Light bites), all in the 'undead' gang so they room
//                     with the restless dead AND each other — themed drowned-crew rooms. Also in
//                     UNDEAD_KEYS (cold immunity). The Boali Charau-Ka actor turned out to be a
//                     GM loot chest, not a monster — skipped. Rides the sync to PGM's bestiary.
//  3.37.118 2026-08-21 REACH IS A POLEARM PROPERTY (Tobias's ruling, after Josh pushed back on the
//                     v3.37.116 glaive change: "take the glaive question back to Tobi... make sure
//                     we're not cheating the system"). Ruling: "glaive is a polearm, it normally has
//                     10-foot reach, which we represent as additional opportunity for attacks so
//                     its normal reach power isn't disabled by our lack of positioning. This should
//                     be an advantage for ALL polearms (fauchard, longspear, etc). Home rule: reach
//                     weapons also function in direct melee (RAW needs 5 feet)." So the .116 one-off
//                     became a GENERIC rule in staples: every polearms-group staple (+ longspear)
//                     gets reachFly — which already carries the whole model (strike low flyers +
//                     the reach AoO on movers, enemyAI._provokeReachAoO keys on it). Any polearm
//                     added to the staple list inherits it. Signature polearms (Bastard's Blade,
//                     Fauchard, Ton Bokiri, Force Pike) were already flagged — unchanged.
//  3.37.119 2026-08-23 THE SUNDAY FOUR-PACK (Josh, all log/code-verified). (1) SPIRITUAL WEAPON =
//                     1 ROUND PER CASTER LEVEL (PF1 RAW) - the code ran a half-level house nerf
//                     and the descs taught it; Josh caught it at cleric 2 ("went one round and
//                     disappeared. Pretty damn sure!"). He was. (2) THE RAGE CHIP TELLS THE TRUTH:
//                     the L-key buff chip was hard-coded "Rage +2 hit & damage" at EVERY tier - so
//                     a Greater-Rage barbarian heard plain "Rage" from his buff list (the bellow
//                     was already correct). The chip now states the tier and this level's real
//                     numbers. (3) ONE DRILL PER ROOM, ENFORCED AT THE SOURCE: nimble-penguin
//                     showed bot Gweyir re-sharing the same TACTICIAN feat twice a room (rounds
//                     1 AND 2, both rooms) - _abTactician itself now refuses while a share
//                     stands, whatever the calling path. (4) TRUE SEEING FOR DIVINE CASTERS:
//                     Josh's Mirror-Image counter - cleric (prepared) + oracle (spontaneous) get
//                     True Seeing at 5th level / char 9 (arcane keeps 6th); the engine's
//                     ab.trueSeeing already pierces images, displacement, and invisibility.
//                     TRACKED, not shipped: the "a potion could save them" revive tease vs
//                     no-potion-carrying economy (Toby design call) + dungeon sluggishness after
//                     long poker sessions (3+ sightings, needs profiling) + Dismas pad (task 74).
//  3.37.120 2026-08-24 THE HELD BLOW + THE WRESTLING ARCHER (Josh's evening batch, log-verified).
//                     (1) 'Casting Fly broke my invis' (unerring-walnut) - the log acquits Fly:
//                     the AUTOMATIC Haste bonus strike fired right after his cast, and attacking
//                     breaks Invisibility (RAW, working as designed). The real bug was AGENCY: a
//                     hero hidden under normal Invisibility now HOLDS the hasted blow (no forced
//                     attack, no spent haste round); Greater Invisibility swings freely. (2) THE
//                     WRESTLING ARCHER (proud-kettle: 'deadly aim and then bull rushed a goddamn
//                     large ass robot'): bot Danger spent rounds 4-12 tripping/grappling bosses
//                     with a BOW in hand - effective cheese, incoherent flavor. Ranged bots now
//                     never pick melee maneuvers; they shoot. (3) MAGIC VESTMENT = HOUR/LEVEL:
//                     Josh caught the inconsistency - it sat room-only while Mage Armor ran the
//                     dungeon. Now persist (run-long) + door-castable, baked copies normalized.
//                     ANSWERED not changed: prepared-cleric loadouts (each prepared prayer casts
//                     once/room; stacking = task 54), 10-min/level tier (Toby design Q), sluggish-
//                     after-poker parameters logged for the profiling pass.
//  3.37.121 2026-08-24 THE ARCHMAGE KOBOLD-DECKHAND + THE HALFLING GIANT + THE FROZEN SPELLBOOK
//                     (Josh's two late-night reports, log-verified). (1) eager-marmot d12: a CR-5
//                     Elite Shackles Sea-Caster loosed MAXIMIZED 16d6 CHAIN LIGHTNING (DC 24, 96
//                     electricity, '4 hit, 4 down') at a party of LEVEL TWOS - "reallly???". Enemy
//                     caster level was pure depth with a FLOOR of 12 (+4 elite advancement = CL 16,
//                     crossing both the chain-lightning gate at 11 AND the Maximize gate at 16 -
//                     every number in his log line reproduced). Now the foe's own CR caps it
//                     (~wizard of CR+2): the deck wizard casts 7d6 fireballs at DC 18, and real
//                     high-CR casters are unchanged (their cap sits above the depth term).
//                     (2) blessed-puffin: 'Is righteous Mike functioning correctly... If I am now
//                     large. That means my CMD would be higher.' - HE'S RIGHT. Righteous Might was
//                     a flat +2/+4/+2 with NO size payload; the giant cleric grappled like a
//                     halfling (the actual r1 knockdown was the CR-14 Assassin's CMB-36 bull rush,
//                     and Liberation DID shrug the vampire grabs - but the spell was still lying).
//                     Now buff.cmd +2 (PF1: Str +2, size +1, Dex -1) flows through _heroCMD, desc
//                     tells the truth. (3) 'Level 15 cleric. No true site? Doesn't appear in the
//                     prepare menu at all' - server pool was CORRECT (True Seeing sat in L5);
//                     the CLIENT cached the loadout model for the tab's whole life, so spells
//                     unlocked by MID-RUN LEVEL-UPS (level 1 -> 15 in one delve!) or by a deploy
//                     never reached the K menu. Prepare now re-fetches on every open (sighted
//                     popover too). Tests 131-135; CLIENT_BUILD 33816.
//  3.37.122 2026-08-24 RANGE TOUCH MEANS ANY ALLY + CASTERS AND ROGUES DON'T WRESTLE (Josh's
//                     afternoon pair, log-verified). (1) True Seeing was imported target:'self' -
//                     Josh: 'You have fallen into a trap that seems to be consistently a trap for
//                     you... True seeing is range touch... I can see through the seven mirror
//                     images of the Lich. But the fighter who can swing at it five times cannot.'
//                     He's right. Now target:'ally' (self or anyone), all baked/injected copies
//                     normalized; the desc teaches it. LESSON GENERALIZED for future imports:
//                     range personal -> self, touch -> ally, close+ -> enemy/aoe. See Invisibility
//                     stays self (genuinely personal in PF1). (2) salty-harpy: Kobold/Goblin
//                     SHAMANS (caster statblocks: Hold Person + a heal) were grappling and Elite-
//                     grappling heroes, and _pickEnemyManeuver offered wrestle weights to EVERY
//                     corporeal melee foe. Now caster/arcane statblocks and sneak-attackers
//                     (sneakDice - the rogues Josh flagged) always just attack; animals (spiders,
//                     centipedes) keep their grabs - that's their schtick. His 11:43 'does Toby
//                     WANT deep runs to wreck you' question logged for Toby - design, not a bug.
//                     BONUS (test 136 caught it): wizard/sorcerer had NO True Seeing at all -
//                     the wizard spellbook SOURCE lists it but the baked kit predates it (only
//                     the magus carried a copy). Injected: wizard prepared 6th (L11), sorcerer
//                     spontaneous 6th (L12). Tests 136-138. Backend only; CLIENT_BUILD 33816.
//  3.37.123 2026-08-24 SIX RULINGS FROM TOBY, LANDED. (1) THE +2 CEILING: enemy CR may never
//                     exceed the HIGHEST hero level +2 - _encounterCR clamps the pick band AND
//                     elite/boss advancement respects the headroom ('you can outnumber the heroes
//                     but you should not be much higher level than them or you will kill them,
//                     and that's not fun'). Depth now raises NUMBERS via the XP budget, never the
//                     ceiling. (2) PREPARED DUPLICATES: already the engine's behavior - slots are
//                     a per-LEVEL cast budget (m.slots refills each room; any prepared spell can
//                     spend every slot of its level), so 3x Shield of Faith needs no sheet
//                     duplicates; test 141 pins it. (3) RANGED BACKUP STEEL: a shooter seized in
//                     a grapple draws a boot dagger and fights the GRAPPLER in close (AoO logic
//                     abstracted; Freedom of Movement keeps shooting). (4) DD/TELEPORT UTILITY:
//                     both now TEAR a grappled ally free (auto-picked as the most urgent
//                     passenger, bots prioritize it); Teleport grants TWO caster-turns of safe
//                     harbor via _blinkHold. (5) THE 10-MIN/LEVEL TIER IS RUN-LONG: airwalk,
//                     stoneskin(+comm), GMW, false life, see invis, darkvision comm, protect
//                     fire, heroism, barkskin persist for the DUNGEON, door-castable. Fixing
//                     that exposed a .120 REGRESSION: the persist branch dropped everything but
//                     toHit/dmg - Magic Vestment's +3 AC never actually landed. New snapshot
//                     machinery (runBuffPayloads + _applyRunBuffSnap) applies the full payload
//                     at cast AND re-applies it every room. (6) POTIONS/ITEM STORE: scoped for
//                     the next cycle (port of PGM's items.js store; needs blind-first UX design).
//                     Tests 139-146. Backend only; CLIENT_BUILD stays 33816.
//  3.37.124 2026-08-24 THE HIGH-LEVEL SPELL EXPANSION (Toby: 'we need more spells for spellcasters.
//                     use core rulebook and ultimate magic... adapt them to our dungeon but use pf1
//                     rules & parameters wherever possible'). 21 NEW SPELLS, PF1 numbers kept:
//                     ARCANE - Hold Monster (5, +bard 4), Flesh to Stone (6), Undeath to Death
//                     (6, +cleric/oracle), Mass Hold Person (7), Firebrand (UM 7, party +1d6
//                     fire), Power Word Blind/Stun/Kill (7/8/9, NO save, PF1 HP caps 200/150/100
//                     - over-cap REFUSES and keeps the slot), Mind Blank (8, run-long immunity
//                     to holds/fear - new guards at every enemy mind-assault site), Maze (8, no
//                     save, 1d4+1 rounds in the labyrinth - untargetable, turns skipped), Mass
//                     Hold Monster (9), Foresight (9, +druid: run-long never-flat-footed +2
//                     AC/saves). DIVINE - Mass Cure Light/Mod/Serious/Critical (5-8, +druid/bard
//                     get Mass CLW), Chains of Light (UM 6, Reflex-save FORCE hold that binds
//                     even undead/constructs), Destruction (7), Plague Storm (UM 6, +druid),
//                     Sunbeam (druid 7), druid Finger of Death at 8 (PF1). BARD - Irresistible
//                     Dance (6, NO save, 1d4+1 lost turns, PF1). ENGINE: save_debuff grows mass/
//                     noSave/physicalHold/mindAffect branches; savedie grows killNote + the
//                     onlyUndead inverse filter; new powerword + maze handlers; PRIORITY lists
//                     extended so bots actually cast them. Tests 147-153. Backend only.
//  3.37.125 2026-08-24 THE CAPSTONES + THE SUMMON LADDER + FOUR NEW FORMS (Toby's follow-up
//                     rulings). (1) TIME STOP (wiz/sorc 9): PF1's 1d4+1 rounds become 1d4+1 FREE
//                     castings - the cast itself is a free action and each following non-offensive
//                     cast this turn is too (each spends its own slot); hostile magic CRASHES time
//                     back; summons rise inside the stop but act only when time resumes (Toby's
//                     rule, naturally enforced by initiative). Bots auto-layer their best buffs.
//                     (2) WISH (arcane) + MIRACLE (divine) 9th: the magic reads the need - fallen
//                     allies get full Resurrection (all of them), a battered party gets a
//                     Mass-Heal-sized mending, else the CHOSEN FOE saves vs Will or is UNMADE
//                     (Toby: 'kill a particular enemy unless they save' - transcends death-effect
//                     immunity; boss/made-save takes heavy damage). (3) SUMMON MONSTER IV/VI/VIII
//                     + SUMMON NATURE'S ALLY IV/VI/VIII: the bestiary's own beasts (dire ape/boar,
//                     blood caiman, lioness, dire bear, winter wolf) as celestial/wild summons -
//                     Toby: 'simpler versions of existing monsters'. New non-evil summon flavors.
//                     (4) FOUR NEW DRUID FORMS from the bestiary's animals: Lion (pounce blades),
//                     Dire Ape (rending arms, swats flyers), Dire Boar (ferocity +1 HP/level),
//                     Crocodile (the biggest single bite) - pushed post-override; Rissa keeps her
//                     customs. Tests 154-158. Backend only; CLIENT_BUILD stays 33816.
//  3.37.126 2026-08-24 THE FIRST CAPSTONE FIELD REPORT (Josh, shielded-beaver, log-verified).
//                     (1) DESTRUCTION vs Vampire Priest burned the slot for 'no living soul
//                     answers' - the refusal was RULES-CORRECT (PF1: death effects need the
//                     living; his casts on living foes worked, incl. finishing Boss Rivozair) but
//                     the cast was consumed. Death effects now REFUSE pre-cast (slot kept) with a
//                     teaching message. (2) STONESKIN + STONESKIN (COMMUNAL) both pre-door-cast on
//                     Kovira - DR 10 never stacks, pure slot waste. The two are now ONE ward
//                     everywhere (bot picker, pre-door spread, ally auto-target). Communal's
//                     duration ruling (split = room-only?) referred to Toby. (3) DANGER'S -6
//                     RAPID SHOT: the generic bot buff-picker was grabbing Fight Defensively as
//                     an unapplied 'buff' every round while _botStance turned it off - a stance
//                     tug-of-war ('he wasn't in extreme danger'). FD is now stance-managed ONLY
//                     (>35% HP bots never raise it). (4) ENEMY HASTE (Josh: 'they fucking
//                     should') - a CL5+ caster with a crew of 3+ hastens its side once a room:
//                     +1 to hit and an extra full-attack swing for 3 rounds; Dispel already
//                     prioritizes it. (5) DINVAYA'S MATH audited clean: Lv 16 swinging at +25/+27
//                     vs AC 26-32 - she hits on ~3+; the misses Josh felt were an AC-32 witch and
//                     a mirror-image decoy. Tests 159-162. Backend only; CLIENT_BUILD 33816.
//  3.37.127 2026-08-26 SIX FROM JOSH'S AFTERNOON THREAD (clever-anvil, log-verified). (1) INVISIBLE
//                     RUN-BUFFS: 'magic vestment does not appear in the buff lines' - the chip walk
//                     skips keys with no BUFF_META entry, so EVERY run-long buff shipped since .120
//                     (vestment, GMW, airwalk, see invis, false life, darkvision comm, firebrand,
//                     mindblank, foresight) was invisible to the L and B readouts. All labeled now,
//                     and the run-long tier says '(this dungeon)'. (2) SPIRITUAL WEAPON AUDIT: it
//                     already rides ALL the caster's combat math via _swingVsAC - Divine Favor,
//                     Divine Power, Prayer, GMW, weapon enhancement, Haste extra swing AND Bane
//                     (baneHit lives in the swing chokepoint) - exactly Josh's table rule; no code
//                     change, receipts in the email. Inquisitor is 3/4 BAB (PF1). (3) INQUISITOR
//                     4TH-LEVEL SPELLS: the progression menu is RIGHT - it says LEVEL 10 ('new
//                     4th-level spell slots'), PF1's 6-level track (1/4/7/10/13). At 9 the K menu
//                     correctly offers none. (4) THE FULL-HP CHANNEL (clever-anvil: Binch channeled
//                     EVERY round of d2 into a near-full party): the pickHeal fallthrough fired on
//                     ANY scratch. Now the patch-up needs a REAL dent - someone under 75% or party
//                     missing HP >= 6x level - preserving Josh's own 'valid pre-top tactic' case.
//                     (5) THE INVESTIGATOR GETS AN IDENTITY: KITS.investigator never existed
//                     (fighter DEFAULT fallback). Now an INT skirmisher: STUDIED COMBAT (slayer
//                     machinery) + six alchemical EXTRACTS on the 6-level track (cure/shield/see
//                     invis/heroism/displacement/stoneskin brews). (6) THE I KEY reads your
//                     inventory: 'wielding <weapon>. +N Weapon · +N Ring...' - gear + weaponName
//                     now ride the party payload. Tests 163-166; CLIENT_BUILD 33817.
//  3.37.128 2026-08-26 THE INVESTIGATOR, PF1-TRUE (Toby: 'pf1 has an investigator class, it's half
//                     rogue half alchemist, sort of. follow pf1'). The .127 kit borrowed the
//                     slayer's numbers; the ACG class is sharper: STUDIED COMBAT is +HALF LEVEL
//                     to hit and damage vs the studied foe (not +1-per-5), and from L4 every hit
//                     on the mark carries STUDIED STRIKE dice (1d6, +1d6 per 2 levels — the rogue
//                     half, riding the sneak-dice channel in _swingVsAC). Bots study now too
//                     (the slayer auto-mark extended to investigators; it never fired for them).
//                     Fighter feats trimmed from the kit (no Cleave/Power Attack/Deadly Aim — an
//                     ACG investigator doesn't take those); universal maneuvers + Feint + the six
//                     extracts stay. Tests 167-169. Backend only; CLIENT_BUILD stays 33817.
//  3.37.129 2026-08-26 CRB PARITY, BATCH 1 (Toby: 'make a plan... include all core rulebook
//                     spells... 5 spells at a time until we have full CRB parity'). THE LEDGER is
//                     docs/CRB-SPELL-PARITY.md — every CRB spell tracked as in-game / adapted /
//                     queued (10 batches sketched) / impractical-with-reason (divination, travel,
//                     social, downtime, object-target and figment families, each explained).
//                     BATCH 1, control & anti-caster: OBSCURING MIST (rides the magical-darkness
//                     system), SILENCE (Will or caster-level rounds of no casts - a muted enemy
//                     caster falls back on steel, announced; the anti-Tech-Witch tool), RAY OF
//                     EXHAUSTION (single-target Waves), BESTOW CURSE (Will or -4 attacks for the
//                     room, new cursed chip), COMMAND ('FALL!' - Will or prone + turn lost,
//                     mind-affecting). New enemy chips: Silenced (with rounds left), Cursed.
//                     Bots learn all five via PRIORITY. Tests 170-173. Backend only.
//  3.37.130 2026-08-26 THE CLASS-LIST COVERAGE PASS (Toby's confirmed parity rules: (1) as-PF1-as-
//                     possible, (2) EVERY correct caster gets it - class/domain/specialty, prepared
//                     AND spontaneous, (3) adaptation allowed when named). Auditing batch 1 + the
//                     expansions against the CRB lists found owed casters: INQUISITOR gets Silence
//                     (Inq 2 - Josh's own class was owed the anti-caster tool) and Command (Inq 1);
//                     ORACLE gets Obscuring Mist; WIZARD/SORCERER get Heroism (Sor/Wiz 3) and
//                     Irresistible Dance (Sor/Wiz 8); DRUID gets True Seeing (Drd 7), Freedom of
//                     Movement (Drd 4) and Mass Cure Moderate (Drd 7); BARD gets Hold Person
//                     (Brd 2) and Mass Cure Moderate (Brd 6). All at PF1 unlock levels; PRIORITY
//                     extended so bots use them. Rule 2 is now a standing checklist item for every
//                     future batch. Tests 174-175. Backend only; CLIENT_BUILD stays 33817.
//  3.37.131 2026-08-28 THE PROGRESSION MISPARSE (Josh, grumpy-raven: 'your progression menu is
//                     wrong... 15th level grants new six level slots'). The LOG acquits the data:
//                     his own L15 inquisitor announce carried NO slot text, and the '8th-level
//                     slots at 15' line was BINCH THE CLERIC (full caster - correct). The real
//                     bug was the SENTENCE SHAPE: the X menu opened with 'You are level 15...
//                     Level 16 grants: new 6th-level spell slots' - one TTS breath, two levels,
//                     begging to be welded ('you are dead to rights bitch' - he was, about the
//                     UX). Every spoken progression line now binds level to FUTURE tense: 'When
//                     you reach level 16, you will gain...'. His original 4th-at-9 report was the
//                     SAME misparse - my earlier 'the menu is right' answer missed it; owned in
//                     the email. Boundary tests pin the PF1 tables he asked audited: inquisitor/
//                     bard 6th at 16 not 15, cleric 8th at 15, sorcerer 9th at 18, paladin 1st
//                     at 4. Tests 176-177; CLIENT_BUILD 33818.
//  3.37.132 2026-08-28 THE PARITY-OF-ARMS RELEASE (Josh's evening triple). (1) THE CROSSBOW
//                     DISPEL (v130 thread: 'instead of dispelling a Lich with 27 buffs the bug
//                     makes me shoot it with a fucking crossbow'): a pending DISPEL pick was only
//                     honored by its own number menu — confirming the foe through the E enemy
//                     BROWSER fell through to the attack path. Enter there now fires the armed
//                     dispel. (2) MIRROR IMAGE FOR THE PARTY (Josh: 'enemy folks use this to
//                     their great advantage all the fucking time... all sorcerers can take
//                     mirror image' — rule-2 audit agreed: only magus/oracle carried it): wizard
//                     prepared Sor/Wiz 2, sorcerer + bard spontaneous, bots prioritize it. (3)
//                     ENEMY CHANNEL: a living enemy priest with 2+ wounded living allies now
//                     CHANNELS positive energy over its whole flock (mirror of the undead
//                     court's negative burst). (4) ENEMY DISPEL ('I should be dispelled...
//                     that's part of the game'): once a room a CL9+ caster strips the shiniest
//                     hero — haste, images, displacement, invisibility, flight, stoneskin, mage
//                     armor, wards, magical sight; CL13+ = GREATER, sweeps them all; run-long
//                     snapshots deleted so dispelled dungeon-buffs stay gone until re-cast.
//                     (5) THE FULL PROGRESSION LADDER (his thrice-made ask): X now browses ALL
//                     levels 2-20 with Tab/arrows — past levels say 'you gained', future 'you
//                     will gain'; digits still jump ahead. Mass Hold confirmed vs PF1 (chain-
//                     lightning-style multi-target, 30-ft geometry has no grid — desc says so);
//                     Maze he self-corrected (DC 20 INT ≈ our no-save; the exit announce exists).
//                     Tests 178-181; CLIENT_BUILD 33819.
//  3.37.133 2026-08-28 THE BACKLOG SWEEP + ERGONOMICS (Josh's 'wonderful great job' reply + the
//                     unprocessed tail of the v127 thread). (1) ENEMY SELECTOR ERGONOMICS: arrows
//                     now cycle it (up/left back, down/right forward), HOME jumps to the first
//                     foe, END to the last; Tab still works ('whichever is more comfortable for
//                     how you position your hands'). (2) FREEDOM OF MOVEMENT ON AN ALLY ('why can
//                     i not cast this on someone else... I carry it to unfuck the spellcaster
//                     from grapple'): the effect isn't 'buff', so the client's allyPick flag
//                     never offered the prompt — the server honored allyUid all along. Prompt
//                     wired. (3) BOT CLERICS NEVER CAST AIR WALK ('inconceivable... a cleric has
//                     a similar yet ghetto ability'): airwalk sat so LATE in the cleric PRIORITY
//                     that default preps never included it — the bot legally couldn't cast what
//                     its kit 'had'. Promoted above the blast line; the pre-door spread and the
//                     fly-an-ally branch both light up. (4) THE SOUND DIFFERENTIATION PASS (his
//                     essay): Divine Power now rings the god-hammer (was the same charge as
//                     channel AND righteous might), the channel SEAR blazes with holy fire (was
//                     the heal sound), the six investigator EXTRACTS mix a drink (were the
//                     invisibility sound) - his hypo-gun idea noted for Toby. (5) Answered:
//                     Spiritual Weapon is one-at-a-time (recast re-aims; PF1 multiples queued),
//                     Spirit Ally is APG (parity ledger queue), Divine Power + Favor DO stack
//                     (verified additive). Tests 182-185; CLIENT_BUILD 33820.
//  3.37.134 2026-08-28 JOSH'S MIDNIGHT TRIPLE (his three late replies). (1) THE CHIP AUDIT ('not
//                     sure divine favor nor divine power are showing up... similar issue as magic
//                     investment?'): five sticky buffs had NO BUFF_META entry — Divine Power,
//                     Righteous Might, Enlarge Person, Greater Heroism, Bloodline Surge — all
//                     invisible to L/B readouts. Added, plus a coverage domtest that fails the
//                     build on any future chip-less buff. (2) DIVINE POWER goes full PF1: +1 luck
//                     per 3 CL (max +6) to hit & damage, temp HP = level, and an EXTRA full-attack
//                     swing that doesn't stack with Haste; GMW's cleric copy is 4th-level (PF1 —
//                     his table audit again). (3) ENEMY DISPEL v2 ('make sure dispel works for
//                     good AND bad people'): ripRun now REVERSES each snapshot's numerics (AC,
//                     saves, run-long hit/damage, temp HP) and Vestment/GMW/Heroism/False Life/
//                     Bless/Barkskin/Mind Blank/Foresight are strippable; a dispelled buff is
//                     RE-CASTABLE the same room (no more 'already up' after the strip). (4) ARROWS
//                     + HOME/END in EVERY browse menu ('the domain list. And the prepare menu'):
//                     K-prepare, V-domains, spellbook, pad manager, pad assign, session menu.
//                     (5) SOUND ROUND 2: Righteous Might BOOMS, See Invisibility goes spectral,
//                     Divine Favor rings mjolnir, Shield of Faith clanks, Prot-from-Evil shines.
//                     Tests 186+; CLIENT_BUILD 33821.
//  3.37.135 2026-08-30 THE PAD MANAGER VERDICT + THE LUCK CHANNEL. (1) Josh's antipaladin pad
//                     report SOLVED via his live db row: the assignment DID save ("8":"channelneg"
//                     is right there) — but his antipaladin was under level 4, the N catalog
//                     offered the level-locked ability with no warning, the pad (correctly)
//                     drops locked abilities, and the key auto-filled: "it didn't work." Now the
//                     catalog says "unlocks at level N", the assignment speech says the key is
//                     SAVED and will light up at that level. (2) The pin bug: pinning wrote
//                     'none' for merely-EMPTY slots, permanently killing their auto-fill (his
//                     key 9 went dead; Touch of Corruption would have had nowhere to land).
//                     Empty slots are left unpinned now — only the explicit Nothing choice
//                     writes 'none'. (3) LUCK IS ONE CHANNEL (his rules-lawyering + the PF1
//                     standing rule): Divine Favor scales +1/3 CL (max +3), Divine Power max +6,
//                     both LUCK — the bigger stands, never the sum; DP's temp HP + extra swing
//                     always apply; the refusal is spoken. (4) docs/TOBY-QUESTIONS.md — the
//                     consolidated ruling queue (his process complaint: Toby never saw the
//                     stacked questions). (5) Chip receipts: divinefavor/divinepower/
//                     righteousmight all proven SHOWN by behavioral test 195.
//                     Tests 193+; CLIENT_BUILD 33822.
//  3.37.136 2026-08-30 TOBY'S SIX RULINGS LAND. (1) THE MARTIAL CASTERS: paladin, antipaladin,
//                     ranger and bloodrager get their PF1 spell lists on the PF1 four-level
//                     ladder (1st@4, 2nd@7, 3rd@10, 4th@13 — the spells-from-level-1 paladin
//                     home rule is RETIRED): ranger gets entangle/magic fang/cures/barkskin/
//                     freedom of movement, bloodrager gets shield/enlarge/mirror image/bull's
//                     strength/displacement/HASTE/stoneskin, antipaladin gets doom/invisibility/
//                     darkness/dispel, paladin adds divine favor + the cure line. (2) SPIRITUAL
//                     ALLY (APG): an ANGEL with a blazing longsword — same engine as Spiritual
//                     Weapon (rides the caster's buffs per Toby's home rule), and the two fight
//                     SIDE BY SIDE. Cleric prepared + oracle spontaneous, 4th level. (3)
//                     STONESKIN COMMUNAL is room-only (PF1: the communal cast divides the
//                     duration); solo Stoneskin stays dungeon-long. (4) Bonus-typing policy
//                     recorded (same type never stacks; categorize instead — racial vs
//                     enhancement natural armor DO stack). (5) The extracts fire Toby's
//                     tarkov_stim hypo (Josh's idea, was mix_drink). (6) TOBY-QUESTIONS.md:
//                     all six questions ruled and archived. Tests 199+; backend-only.
//  3.37.137 2026-08-30 SPIRIT DOCTRINE (Toby's follow-ups, same evening): both spirit spells
//                     re-acquire when their mark falls with duration left (already true —
//                     now PINNED by tests for weapon AND angel separately), and the retarget
//                     brain follows his exact doctrine: the caster's CURRENT target first,
//                     then foes the caster can't reach (flyers), then the biggest threat —
//                     and the spirits hunt with the CASTER'S SENSES: they cannot acquire an
//                     invisible foe without the caster's See Invisibility / True Seeing, nor
//                     a darkness-shrouded one without Darkvision / True Seeing. Tests 203+.
//  3.37.138 2026-08-30 JOSH'S STABLE PAD + THE MARTIAL RANGE AUDIT. (1) THE MISSING SPELLBOOK
//                     (his L4 antipaladin + paladin reports): hasSpellbook required kit.caster,
//                     and the four martial casters aren't in CASTER_CLASSES — their new spells
//                     were invisible to the blind pad. The book now appears for ANY class whose
//                     kit carries spells, from LEVEL 1 (his design: never hide the button);
//                     opening it early says 'your first spells unlock at level 4', and locked
//                     spells in the browse say their unlock level. (2) COMBAT MANEUVERS SUBMENU
//                     (his design, verbatim): trip/disarm/bull rush/grapple/feint collapse into
//                     ONE pad entry with its own browsable menu — the pad stops reflowing as
//                     classes grow; the N catalog offers 'Combat Maneuvers' as one assignable
//                     entry. (3) RANGE AUDIT of the martial lists (his demand): Magic Fang and
//                     Displacement are RANGE TOUCH per PF1 — now ally-castable everywhere (the
//                     drunk extract stays self). (4) BUFF SPELLS SOUND LIKE BUFFS: Divine Favor
//                     and Divine Power lose Toby's ATTACK sounds (the mjolnir/warhammer reads as
//                     'someone got hit') for buff-family sounds — interim until dedicated assets;
//                     ghosts_n_stuff also left the Haste rotation (it's See Invisibility's now).
//                     Tests 205+; CLIENT_BUILD 33823.
//  3.37.139 2026-08-31 THE DARK MIRROR (Josh: 'antipal also get detect good... also get smite
//                     good. These are standard anti-paladin features'). (1) SMITE GOOD + DETECT
//                     GOOD lead the antipaladin pad — the honest-scan mirror of the paladin's
//                     pair: extra fury ONLY vs good-aligned foes, Detect Good marks what
//                     radiates good and says how many do not; bot antipaladins smite-good only
//                     when a good foe is actually fielded. (2) THE LATENT BUG his report
//                     exposed: NO monster ever carried good:true — the Heavenly Host and the
//                     Glorious Reclamation are now flagged, which also wakes the Fiendish
//                     Boon's unholy weapon rider (it checked target.good and had NEVER fired).
//                     Detect Good marks feed the unholy rider too. (3) His spell-list links
//                     acknowledged — per-class lists at per-class levels is exactly how the
//                     martial kits were built (and audited, v138). Tests 209+; backend-only.
//  3.37.140 2026-08-31 THE SPEED RACE + THE BOOK'S PALADIN. (1) Josh's caster-tactics audit
//                     (flying-noodle, six medusa sorceresses): nimble-salmon ACQUITS the bots
//                     (Fervor round 1, three rooms running), but flying-noodle convicts them —
//                     Fervor landed at depth-1 ROUND SIX (fight over) and NEVER fired in the
//                     medusa room while Dinvaya ground flyers and the elites hasted their own
//                     side twice. THE SPEED RACE rule: vs a big (4+) or caster-heavy (2+) field,
//                     party haste/Fervor now outranks the summon opener, ward setup and dispel
//                     duels. (2) His d20pfsrd link settles the paladin list: HOLY SWORD (pal 4,
//                     the class signature) ships — +2/+2 and +2d6 HOLY vs evil/marked foes on
//                     every hit (the Redeemer's channel); Bear's Endurance (v136 import error)
//                     REMOVED; BoF + Shield of Faith flagged as off-book legacies for Toby.
//                     (3) His alignment-weapon audit: the three UNHOLY blades (Ton Bokiri, Twin
//                     Battleaxes, Angelbone Scythe) were dead vs celestials until v139's good
//                     flags — receipts in the email; the holy trio always worked. Tests 212+.
//  3.37.141 2026-08-31 TOBY'S RULINGS ROUND TWO. (1) THE INVOKER SET — his three dedicated buff
//                     assets land: Divine Favor invokes (invoke.mp3), Divine Power surges with
//                     alacrity, Greater Invisibility walks like a ghost (sound round 3 item one;
//                     mage armor + shield still queued). The interim prayer-chant/buff-invoke
//                     loans are retired. (2) PALADIN HOME RULES STAMPED: Blessing of Fervor and
//                     Shield of Faith stay on the paladin by Toby's explicit home rule (descs
//                     say so — no more re-audits); Hero's Defiance untouched, as beloved. (3)
//                     THE SPEED RACE gets Toby's dice: haste-first fires 4 rounds in 5 (re-
//                     rolling every round) so bot openers keep 'a little rng'. (4) The WALL
//                     mechanic is RULED for CRB batch 2 (queued next): a standing wall blocks
//                     flanking + sneak attacks on the party and caps melee attackers at TWO per
//                     target per turn. Tests updated; backend-only.
//  3.37.142 2026-09-01 THE GHOST IN THE SPELLBOOK (Josh's prepare dossier, finally cracked with
//                     his own saved data). His Dinvaya map held ANOTHER CHARACTER'S spells —
//                     Jason's summondevil line — legal kit keys that _charAllows hides from her
//                     menu: they occupied slots INVISIBLY ('she can carry four... currently she
//                     has three. I tried to select a fourth and it did not let me' — the 4th slot
//                     was a ghost), and the overflow trim then DELETED her legitimate Summon
//                     Monster VIII to make room. The rebucket now drops every key the member
//                     can't actually cast (wrong character, or above their level after a helper
//                     levels down) — menu counts always match what's heard, and one toggle heals
//                     a corrupted save. THE K MENU now teaches the model: each level's count is
//                     CASTINGS PER ROOM shared across the prepared picks (duplicates automatic —
//                     Toby's ruling, now spoken), DOMAIN spells are announced as always-ready
//                     (the 'how does she keep summoning' mystery: domain + prep are different
//                     pools), and ARROWS work at the LEVEL stage too (his 'arrows do not work in
//                     the spell menu' — they only worked after picking a level). Tests 216+;
//                     CLIENT_BUILD 33824.
//  3.37.143 2026-09-01 THE DRUID DOSSIER (Josh played Drew deep and asked three book questions).
//                     (1) THE STORM LINGERS: Call Lightning and Call Lightning Storm now stay
//                     overhead for the room — a free bolt (3d6 / 5d6, Reflex half) auto-called at
//                     the start of each of the caster's turns, hunting with the caster's senses
//                     like the spirit spells (his own analogy; PF1's lingering-storm mechanic,
//                     auto-called as our adaptation — flagged for Toby's veto). (2) TRUE DAYLIGHT:
//                     Sunbeam and Sunburst now run the PF1 undead table per target — 1d6 per
//                     level (max 15d6) vs undead, 1d8 per level vs light-vulnerable undead
//                     (vampires) — with the seared count spoken in the tally. (3) SUNBEAM IS
//                     AIMED ('should sunbeam have the ability to aim it?' — yes, it's a beam):
//                     the blind flow prompts for the primary target and the sweep follows it.
//                     Tests 219+; CLIENT_BUILD 33825.
//  3.37.144 2026-09-03 BLIND SWINGS + ONE SKY PER CASTER (Josh's fuzzy-penguin / spicy-dumpling
//                     reports). (1) BLINDED ATTACKERS MISS: a blinded foe's attacks carry PF1's
//                     50% total-concealment miss chance (was a silent flat −4 — fuzzy-penguin's
//                     blinded Vampire Monks landed three straight hits on the Winter Wolf).
//                     Spoken as a blind miss; blindsense creatures (dragons, oozes) ignore it;
//                     blindness wearing off is announced. (2) ONE SKY: a lesser Call Lightning
//                     no longer overwrites a greater storm (spicy-dumpling: his 5d6 storm
//                     silently became 3d6 with the clock reset) — bigger stands, equal renews,
//                     greater replaces, all spoken; a storm round with no visible target is
//                     narrated instead of silent; bot druids stop re-casting a riding storm.
//                     (3) THE ORPHAN BESTIARY, AGAIN — v3.37.47's trap recurred: since v139 the
//                     deploy template copied the bestiary to `game/monsters.js`, which NOTHING
//                     requires (the engine resolves `../pf1data/monsters`), and domtest read the
//                     orphan, so the gate passed blind. The v139 good-alignment flags (Smite Good,
//                     Detect Good, the unholy rider) were therefore dead in prod for four releases.
//                     The bestiary now ships to its canonical path, the orphan is deleted, the test
//                     is repointed, and a guard test fails the build if the orphan ever returns.
//                     Tests 222+; CLIENT_BUILD unchanged.
//  3.37.145 2026-09-03 THE STORM YOU COULDN'T HEAR + THE FATIGUE TIERS (Josh's v144 replies).
//                     (1) Josh was right twice over: the server fired a bolt on every one of his
//                     turns, but the BLIND CLIENT never delivered it — the dungeon plays only the
//                     first THREE distinct fresh sounds per broadcast, oldest first, so after a
//                     nine-monster enemy phase the bolt's lightning (newest) was cut; and the
//                     spoken line rode the combat section, where the 8-line cap or the S key ate
//                     it. Fix: storm bolts and spirit strikes now sound through the dedicated
//                     dungeon:sfx channel (like chain cleaves) and carry a turnStart flag the
//                     narrator folds INTO the 'Your turn' prompt — unskippable, uncappable.
//                     (2) Correcting v144's answer: Waves/Ray of Exhaustion WERE imported (as
//                     staggered). Now the PF1 tiers are real: exhausted = Str/Dex −6 (−3 to hit,
//                     damage, AC and Reflex, + staggered as the half-speed stand-in), fatigued =
//                     −2 (−1 each); Ray of Exhaustion gets its Fortitude partial (fatigued);
//                     Waves of Fatigue (CRB 5th) joins wizard/sorcerer; chips for both tiers.
//                     Tests 226+; CLIENT_BUILD 33826 (blindMode.js + client.js stamp).
//  3.37.146 2026-09-04 CRB BATCH 2 — WALLS & ZONES (Toby's ruling 2026-08-31: 'six goblin rogues
//                     attack; you put up a wall so only 2 may attack the same target per turn';
//                     a standing wall also denies flanking and sneak attacks). Wall of Fire, Wall
//                     of Ice, Wall of Force, Web and Solid Fog on the PF1 lists (Web wiz/sorc 2;
//                     Fire/Ice/Fog 4, Fire druid 5; Force 5). ONE wall per room, level rounds
//                     (max 10), never carries between rooms. Melee foes are capped at 2 per
//                     target per round (Force: 1); a capped-out foe finds another gap or is held
//                     back; flyers cross, archers shoot over, ghosts drift through. Riders on the
//                     foes that press through: Fire 2d6+level, Ice 1d6+level, Web Reflex-or-lose-
//                     the-turn, Fog −2 to hit and damage. Enemy sneak attacks are denied while a
//                     wall stands. Bot casters raise a wall vs a melee-heavy field (≥4 grounded
//                     melee foes, 7-in-10) after the speed race; loadout priorities carry them.
//                     Tests 228+; CLIENT_BUILD unchanged.
//  3.37.147 2026-09-05 NO ENCORE (Josh: 'room after room after room of nameless horrors... once I
//                     start a dungeon run, that's my dungeon run'). He was right and it was NOT by
//                     design: the per-ROOM gang lock is intended (one family per room), but the
//                     room's ANCHOR pick used the same 1/xp mook weighting as the fills, so the
//                     cheapest monster in the CR band anchored nearly every room and dragged its
//                     family in behind it (brave-noodle: 9 undead rooms of 11; salty-harpy: 4 devil
//                     rooms in a row). Fix: the anchor is drawn FLAT and avoids the last two rooms'
//                     families whenever the band offers another, and widens its band by two CR
//                     when it holds fewer than three families (the CR 16-20 band has TWO monsters —
//                     the deeper cause at Josh's level); boss rooms draw from the top FIVE
//                     and never repeat the boss you just fought. Fills keep the swarm bias.
//                     Tests 233+; CLIENT_BUILD unchanged.
//  3.37.148 2026-09-06 THE CASTER BRAIN (Josh's lucky-gecko / shielded-osprey batch). (1) RAYS OBEY
//                     ILLUSIONS: Disintegrate, the ray spells and the touch spells never checked
//                     mirror images or concealment — a straight touch roll (Josh: 'make sure
//                     disintegrate isn't bypassing illusion magic' — it was). Now the figment
//                     bursts 1-in-(N+1) and the unseen foe has 50% concealment; True Seeing /
//                     blindsense pierce. (2) THE SEER: a bot with True Seeing casts it on the
//                     party's best melee striker (touch, PF1) when a foe is imaged or invisible and
//                     nobody sees true — never once cast before. (3) LIBERATION: Freedom of Movement
//                     goes onto a grappled ally, or a squishy caster on a field of hook-grapplers.
//                     (4) GET OFF THE GROUND: a caster whose flight was stripped re-flies before
//                     any dispel duel; a stripped Overland Flight / Fly now clears its run-buff
//                     flag so the pre-door pass recasts it (Olbryn never re-flew). (5) THE SMITER
//                     FIRST: a divine melee caster casts Divine Power, then a spirit spell, before
//                     the summon opener; the opener fires ONCE per room (Dinvaya: 16 summons, 0
//                     Divine Power across two runs). (6) Every foe-dispel counts toward the two-
//                     per-foe cap (Olbryn stripped the lich's Fly five times as it re-flew).
//                     (7) Greater Dispel Magic joins cleric, wizard, sorcerer and bard (PF1).
//                     Tests 236+; CLIENT_BUILD unchanged.
//  3.37.149 2026-09-06 PLAY STYLES + THE LIST AUDIT (Josh's spicy-lantern replies). (1) THE DOOR PASS
//                     NO-OP: an ally-buff (Heroism, Stoneskin) cast at the door defaulted to the
//                     caster himself, so Olbryn re-cast Heroism on HIMSELF at every door — a no-op
//                     that burned a 3rd-level slot each room (what Josh heard as '3rd-level Fly';
//                     he cast zero Fly). The door pass now sends it to the first ally who lacks it.
//                     (2) THE KNIFE IN THE DARK: an arcane caster wraps the party's sneak-attacker
//                     in Greater Invisibility (touch), once per rogue per room, 7-in-10 — it never
//                     existed (sunny-noodle was Josh at the keys). (3) PLAY STYLES: characterBuilds
//                     gains `style` — Jason/Draymus 'summoner' (call help whenever it falls, no
//                     smiter-first), Dinvaya 'guardian' (heals at 70%, never summons), Olbryn
//                     'storm' (electricity blasts weighed 1.5x, coverage × power — 12 fireballs,
//                     0 Chain Lightning in spicy-lantern; the lightning staff counts too).
//                     (4) THE PF1 LIST AUDIT: every SPELL walked against the CRB class lists —
//                     37 missing class entries added (Burning Hands/Cat's Grace/Displacement/
//                     Fire Shield/Greater Heroism/GMW on the arcanists, Darkness/Banishment/Storm
//                     of Vengeance on the cleric, Flame Strike/Stoneskin/Heal on the druid, the
//                     bard's Invisibility pair, Dimension Door, Freedom of Movement…).
//                     Tests 239+; CLIENT_BUILD unchanged.
//  3.37.150 2026-09-07 OVERLAND FLIGHT IS A SPELL (Josh was right and v149's answer was wrong: the raw
//                     log has 'Olbryn casts Fly on Olbryn' three times in spicy-lantern and once in
//                     merry-sparrow — my probe cut its output at 70 lines and the casts fell below
//                     the cut). Cause: every kit copy of Overland Flight was cost 'run', uses 1 —
//                     ONE cast per dungeon. After the first enemy dispel grounded him it was spent,
//                     and the re-fly rule's only wings left were 3rd-level Fly — room-long, so re-
//                     cast at every door. PF1: it is a 5th-level spell cast as often as you have
//                     slots. Now it costs like any other 5th (slot / room casting) and is a
//                     standard action; the re-fly rule and the door pass reach for it first.
//                     Tests 241+; CLIENT_BUILD unchanged.
//  3.37.151 2026-09-07 THE METAMAGIC CALCULUS (Josh: 'intensify + empowered gets more damage than
//                     maximize for the same slot cost... he ain't using quicken... we both should').
//                     (1) A spontaneous bot no longer reaches for Maximize by reflex: it prices every
//                     affordable Intensify/Empower/Maximize combination by EXPECTED damage per PF1
//                     (max + half-roll when they stack) and takes the best for the slot it can spare
//                     — a capped Fireball at CL 18 is Intensified + Empowered (~79) over Maximized
//                     (60); a Chain Lightning at its 20-dice cap is Maximized (120) over Empowered
//                     (105). merry-sparrow: 14 of 14 Chain Lightnings were Maximized by reflex.
//                     (2) QUICKEN, both sides: a bot with the feat and a spare slot quickens a blast
//                     (swift, +4 levels) and ACTS AGAIN — picks and casts its real spell; a CL17+
//                     enemy caster quickens a 5th-or-lower blast once per room and keeps its turn.
//                     (3) The guardian style heals at 60% (Josh: '55 to 60% seems reasonable').
//                     Tests 242+; CLIENT_BUILD unchanged.
//  3.37.152 2026-09-09 SEMANTICS (Josh: 'Olbryn would not and can not channel anything — that is a
//                     cleric's feature'): a metamagic'd spell is announced as SHAPED ('Olbryn shapes
//                     an INTENSIFIED EMPOWERED Chain Lightning!'), never 'channeled' — the verb is
//                     the cleric's alone. Test 245; CLIENT_BUILD unchanged.
//  3.37.153 2026-09-15 CRB BATCH 3 — FEAR & THE MIND (Toby: 'continue importing spells from the CRB
//                     until all CRB spells are available to the proper classes'). Cause Fear (Brd/
//                     Clr/Sor/Wiz 1), Scare (Brd/Sor/Wiz 2, one foe per 3 levels), Fear (Brd 3, Sor/
//                     Wiz 4, a cone of up to 6), Confusion (Brd 3, Sor/Wiz 4, up to 4) and
//                     Feeblemind (Sor/Wiz 5). New conditions per PF1: FRIGHTENED / PANICKED (the foe
//                     flees — loses its turns — and is shaken; a made save still shakes it a
//                     round), CONFUSED (the book's d100 table each turn: act / babble / hurt itself
//                     / attack its own ally), FEEBLEMINDED (no casting for the room; arcane casters
//                     save at −4). Cause Fear / Scare bite only ≤5 HD (CR ≤ 5). Fear is mind-
//                     affecting (undead/constructs immune). One applier now lands every save-or-
//                     suffer outcome (single and mass); bots sweep the field with the mass ones.
//                     Chips for all three. Tests 246+; CLIENT_BUILD unchanged.
//  3.37.190 2026-12-01 TIME STOP'S FREE CASTINGS END WITH THE TURN (found while checking Josh's 'see if timestop is working
//                     right' against silent-compass, where it behaved). The counter was cleared only by a hostile SPELL or
//                     at the door: cast Time Stop, use two of five, end the turn with a staff swing, and the other three
//                     were still free on the next turn — the spell's own text says 'this turn'. _abTimeStop stamps the
//                     round; _useAbility closes a window stamped with an earlier round, silently. Mixin only (PGM gets it
//                     by sync). Test 351. CLIENT_BUILD unchanged.
//  3.37.189 2026-12-01 OLBRYN'S BLOODLINE SPELLS ARE JOSH'S PICKS (Toby's ruling Q19: 'we generally replace Olbryn's weird
//                     bloodline spells with electricity/time/teleport type spells. I like to give Josh some choices';
//                     Josh chose 2026-11-30). bloodlines.js BONUS_SPELL_SWAPS, read through bonusSpellsFor(key, playerId):
//                     for player 'olbryn' on the elemental bloodline the bonus spells are Shocking Grasp, Scorching Ray
//                     (kept), Haste, Dimension Door, Teleport, Chain Lightning, Elemental Body (kept — the engine has one,
//                     a 4th-level spell), STORMBOLTS and Time Stop. Any other elemental sorcerer keeps the book list; the
//                     bloodrager table is untouched. The five he already knew (Shocking Grasp, Haste, Teleport, Chain
//                     Lightning, Time Stop) leave his counted list, so five picks come back. Burning Hands, Protection
//                     from Electricity (Communal) and Summon Monster VIII are no longer his unless he learns them.
//                     NEW SPELL — STORMBOLTS (APG: Clr/Drd/Sor-Wiz 8): up to 6 foes, 1d8 electricity per level (max 20d8),
//                     Fortitude half, a failed save stuns a round. On the cleric, oracle, druid, wizard and sorcerer lists.
//                     TIME STOP checked against Josh's run silent-compass (room 2): it rolled 5 free castings and counted
//                     five non-hostile casts down to 0 — no change. THE V MENU: Josh reports Tab and the arrows do not step
//                     through it in combat; NOT reproduced on this build (door, his turn, off turn, inside Time Stop, focus
//                     on the page or on a button), so NO fix. The blind log had been gated to player 'josh' and recorded
//                     nothing since 2026-11-18 (he pilots Olbryn): it now ships for any character while blind mode is on,
//                     and every dungeon key is traced with its focus element and the open menu. Tests 346-350.
//                     CLIENT_BUILD 33889.
//  3.37.188 2026-11-19 TOBY'S RULINGS, THIRD BATCH — BLOODRAGER BLOODLINES FROM THE ADVANCED CLASS GUIDE (14i: 'use the real acg
//                     when it makes sense for our format'). A bloodrager no longer borrows the sorcerer's ladder: every
//                     bloodline carries a `rager` table with the ACG powers at 1 / 4 / 8 / 12 / 16 / 20 and the ACG bonus
//                     spells at 7 / 10 / 13 / 16. As in the book the powers work only WHILE BLOODRAGING (the level-20 ones
//                     always); _bloodrageOn switches them on from the Rage branch of _abBuff and says what woke.
//                     In the engine: Claws (1d6, magic at 4th, 1d8 at 8th, energy at 12th, at will while raging), the
//                     resistances / natural armor / luck bonuses / immunities, wings (celestial, draconic, infernal, air),
//                     Breath Weapon on a Constitution DC, Certain Strike, Abyssal Bloodrage, Quickling Bloodrage (haste),
//                     Staggering Strike and Confusing Critical (riders on a confirmed critical hit), Elemental Strikes and
//                     Hellfire Strike (swift, one round, +1d6; flaming burst and resistance-piercing at 12th), Destined
//                     Strike, Angelic Attacks, Diabolical Arrogance (+4 vs enchantment and fear), Unusual Anatomy and the
//                     level-20 critical-hit immunities, and the on-rage choices as free-action buttons (Demonic Bulk,
//                     Arcane / Greater / True Arcane Bloodrage, Fury of the Fey). Hirelings take their choices and
//                     spend their strike powers by themselves. 21 powers with no surface here are listed as 'not yet'.
//                     An elemental bloodrager's Burning Hands and Scorching Ray deal electricity (ACG). A hireling
//                     bloodrager with a bloodline now bloodrages at the top of its first turn (it is free; the sims
//                     showed bots fighting whole rooms unraged). FIX, sorcerers too: a bloodline bonus spell defined
//                     only inside a class kit (Bless, Bull's Strength, Heroism, Haste, Mage Armor, Entangle, Hideous
//                     Laughter, Flame Strike…) was reported as 'a spell the engine lacks' and never granted.
//  3.37.187 2026-11-19 TOBY'S RULINGS, SECOND BATCH — the bloodlines.
//                     (14a) CLAWS ARE REAL CLAW ATTACKS ('claws as real claw attacks for bloodlines'). Abyssal and Draconic
//                     Claws were a +2 damage room buff; they are the book's power now: each use is one round of two claw
//                     attacks at full BAB, 1d4 + Str (1d3 Small), magic for DR at 5th, 1d6 (1d4 Small) at 7th, +1d6 energy
//                     at 11th; 3 + Cha rounds a room. They ride _swingVsAC (buffs, flanking, crits, DR, concealment) and
//                     bypass DR/bludgeoning or /slashing. A staggered hero gets one claw.
//                     (14g) DRACONIC PICKS A DRAGON ('draconic chooses a type of dragon and that dictates type of elemental
//                     damage and resistance so its important'). The ten CRB dragons are ten entries in the bloodline picker;
//                     the type sets the claw energy, the resistance, the breath (energy and shape: a cone reaches 4 foes, a
//                     line 2, the Lightning Bolt convention), the level-20 immunity, the Resist Energy bonus spell and the
//                     ARCANA, now modelled: a sorcerer's spells of that energy deal +1 damage per die. 'draconic' stays red.
//                     Book fix: Dragon Resistances stop at 10 (the stand-in gave 20 at 15th; the book raises only the armor).
//                     Claws and the melee touch powers (Corrupting / Grave Touch) refuse a foe flying out of reach, use kept.
//                     Bots do not use Claws (their weapons and spells are better). No client change.
//  3.37.186 2026-11-18 A GRAPPLED FOE FIGHTS ITS HOLDER, wherever its turn is resolved: _enemyAct now forces the holder as the target
//                     when a foe held by a hero reaches it. Poker settles the clinch earlier (_grappledTurn), so nothing changes
//                     here; PGM's own turn loop calls _enemyAct directly and needed the rule (PGM v1.20.71).
//  3.37.185 2026-11-18 TOBY'S RULINGS, FIRST BATCH (his answers to the queue, 2026-11-18; the rest are queued in docs/TOBY-QUESTIONS.md).
//                     (17) SIDEARMS — 'most enemies would have some manner of ranged option but it would be less potent
//                     than their melee'. A grounded melee foe that can see only flyers no longer 'claws at the air': it
//                     throws. Javelin (d6), thrown dagger for the sneaks (d4), sling for casters (d4), darts for the
//                     unarmed martial artists (d4), a boulder for giants (d8, full damage bonus). −4 to hit, one die plus
//                     HALF the melee damage bonus, one shot on a new target and half the melee routine (rounded up) when
//                     it stays on the same one; none of its melee riders travel. Beasts, vermin, oozes, aberrations,
//                     constructs and claw-and-tooth fighters have none. Bots stop treating such a room as untouchable.
//                     Fire Shield now scorches MELEE attackers only (it was burning archers too).
//                     (5) GRAPPLE BY THE BOOK — two tiers. A grab GRAPPLES (−2 attacks, −2 AC, cannot get away; the foe
//                     fights its holder or tries to break out) and deals no damage; the hold lasts one enemy turn and is
//                     renewed with Grapple (+5): the first renewal PINS (helpless, −6 AC, sneak-attackable), later ones
//                     crush for weapon damage with no attack roll. The holder is −2 AC. Black Tentacles grapple (never
//                     pin) and deal the book's 1d6+4 on the seize and each round they keep their grip. Promethean
//                     tentacles: first hit grapples, a later hit pins. Enemy grapples on heroes are unchanged (they were
//                     already the grappled tier). The enemy-turn logic moved from Dungeon.js to enemyAI._grappledTurn.
//                     (14b) Corrupting Touch / Grave Touch are a melee touch ATTACK with no save (shaken ½ level rounds) —
//                     they were a Will save. (14c) Heavenly Fire follows the Holy Smite table: full vs evil, half vs
//                     neutral, nothing vs good. (7) Gaspar gets the new 'melee' bot style (80% attack).
//  3.37.184 2026-11-17 JOSH'S FOURTH PASS (his reply to the v183 note; runs dapper-acorn, plucky-badger, haunted-gecko read first —
//                     v183 is doing its job there: his Teleport carried Tokala, Spell Turning and Stoneskin (Communal)
//                     explain themselves). (1) COMMUNAL NAMES: 'the protection spells Olbryn carries at third level…
//                     are communal spells. But they do not say so. So I didn't prepare them because I thought, well,
//                     that's only for me… if it is going to act as a communal spell, it says so. If it is not, it does
//                     not.' An audit of all 92 buffs found six that cover the WHOLE party under a single-target name:
//                     Protection from Cold / Acid / Electricity / Sonic / Fire and Greater Magic Weapon. All six now
//                     carry '(Communal)' — renamed in one pass after the kits.generated override, so SPELL, every kit
//                     copy and a bloodline's bonus copy agree. Resist Energy, Stoneskin and Protection from Arrows are
//                     one-ally spells and keep their plain names; spells the book already makes party-wide (Bless,
//                     Prayer, Haste, the Mass spells) keep theirs. The descs name the book's levels (single 3rd,
//                     communal 4th) — the level question is TOBY-QUESTIONS 22. (2) THE V KEY CASTS: 'Let's try moving
//                     domain and bloodline spells under the V key… These are not part of your normal spell loadout.'
//                     The kit payload flags each spell `apart` ('domain' | 'bloodline'); on the blind pad V opens a
//                     menu of exactly those spells — a number casts, Tab browses, Enter casts, 0 goes on to the
//                     domain picker — and the Spellbook leaves them out (it says so once per page load). The sighted
//                     Spellbook is unchanged. Also: a self buff's line ends with its full stop. Tests 329-331 (328's
//                     V pin moved with the wording). CLIENT_BUILD 33884. TOBY-QUESTIONS 21 (extended), 22.
//  3.37.183 2026-11-17 JOSH'S THIRD PASS (two mails after v182; run blessed-anvil, playing Olbryn the sorcerer to room 15).
//                     (1) TELEPORT / DIMENSION DOOR COULD NOT BE AIMED: 'I cannot target somebody with teleport or
//                     dimension door… this has been a bug for a while and has not been fixed.' Right — the server
//                     always honored an ally pick and the sighted party card sent one, but the blind pad never
//                     ASKED (allyPick left tpstrike out; v3.37.111 logged it as 'tracked' and it was never wired).
//                     His one Teleport of the run landed on HIMSELF: with no pick the by-level sort put the level-20
//                     caster ahead of the barbarian. Both spells now prompt 'on whom?', and with no pick a melee
//                     ALLY goes first, the caster last. (2) 'HOW IS SPELL TURNING SUPPOSED TO WORK': three casts
//                     each read only 'Olbryn uses Spell Turning!'. A ward whose whole effect is a flag now says
//                     what it does (_buffSays: turning, displacement, blur, fire shield, resist/protection pools,
//                     true seeing, stoneskin DR…), for a HUMAN caster only — the hirelings' buff lines stay short.
//                     (3) THE V KEY (his idea): bloodline and domain spells are 'kept separate and out of your main
//                     spell book'. A cleric's domain spells leave the K pool as bloodline spells did in v181 (a
//                     saved pick a domain already grants is dropped and the pick comes back — Dinvaya gets four);
//                     V reads a cleric's picked domains and granted spells first, and a sorcerer's bloodline and
//                     its always-known spells; K carries one pointer line. (4) 'IT'S STILL UNKNOWN TO ME IF I
//                     HAVE SEVEN SLOTS, IF I CAN PREPARE MORE THAN ONE SLOT OF THE SAME SPELL': the K menu now
//                     leads with the rule (castings per room at a level = the most DIFFERENT spells you may
//                     prepare there; any prepared spell can spend every casting; never prepare one twice), every
//                     count reads 'N castings, M prepared', and the full-level refusal says the same. Also: the
//                     area line lost its dangling space ('(46 )' for Sunburst); a refused cast logs the spell's
//                     name and a successful Spellbook change is a jsonl row. Tests 325-328 (older wording pins
//                     moved with the wording). CLIENT_BUILD 33883. TOBY-QUESTIONS 21.
//  3.37.182 2026-11-17 JOSH'S SECOND PASS (two mails; runs invisible-pickle, golden-anvil, merry-mirror as his fighter).
//                     (1) THE FIGHTER WHO COULD ONLY CLEAVE: 65 of his 78 actions read 'cleaves' and every plain Attack
//                     was ONE swing — a carver's Attack was always the sweep, so a fighter from 9 and a barbarian never
//                     got iteratives. Staying on the SAME foe is now the full attack (PF1: Cleave is a standard action,
//                     the full attack its alternative); a new target is still the sweep; one foe struck reads
//                     'strikes', not 'cleaves'. (2) THE SPELL 'CAST TWICE': a bot's metamagic no longer has its own
//                     'shapes…' line — _note folds it into the cast line ('casts an INTENSIFIED EMPOWERED Chain
//                     Lightning — Ref DC 27…'); _mmFlush speaks it once, after, only if no cast line carried it.
//                     (3) 'IT SAYS NEXT ROOM, THAT DOES NOT HAPPEN': changes did land at the door (simulated), but the
//                     pad kept the old list until then even with no fight on. Out of combat a Spellbook change is
//                     castable AT ONCE and says 'Ready now'; mid-fight it still waits for the door. A cleric cannot
//                     spend a pick on a spell the domain already grants. Tests 321-324 (243 updated).
//                     CLIENT_BUILD 33882. TOBY-QUESTIONS 20.
//  3.37.181 2026-11-17 JOSH'S CASTER PASS (three mails; run proud-sparrow, played as Olbryn). (1) MASS SPELLS HIT ONE FOE:
//                     the blind target prompt sends one uid and the picks were the whole target list — his Mass Hold
//                     Monster held 1 of 8, Confusion 1 of 12, one Mass Hold was wasted on a mind-immune pick. The picks
//                     now LEAD and the field fills the reach (_enemyTargets; Magic Missile keeps exact picks); the mass
//                     save path filters the invalid before counting; the prompt says 'lead target, reaches up to N'.
//                     (2) 'CAN'T FORGET SUMMON MONSTER VIII / BURNING HANDS… FOUR OF THREE': they are Olbryn's ELEMENTAL
//                     BLOODLINE spells — always known (PF1), but the Spellbook listed them as togglable and counted
//                     them against the cap. They leave the pool for their own always-known list (like domain spells),
//                     a toggle is refused with the reason, and a saved pick the bloodline already grants is dropped
//                     (his 1st level gets a pick back). (3) EVERYONE SUMMONS: 59 bot summons in ten runs — only a
//                     'summoner' style (Jason, Draymus) opens with it now; others summon in BOSS rooms only.
//                     (4) A SAVED LOADOUT IS THE WHOLE LOADOUT: bots with a human-saved list get no wildcard spells
//                     (db.hasSavedSpells). Tests 317-320. CLIENT_BUILD 33881. TOBY-QUESTIONS 19.
//  3.37.180 2026-10-07 CREDITS (Tobias: 'ensure that poker includes Josh Morrison as co-developer — he has put in so
//                     much work and thought and testing and ideas'). README credits, package.json contributors, this
//                     header, a Credits entry in the table menu (toast + spoken in blind mode), <meta name=author>; PGM
//                     carries the same in its manifest and version header. Test 316. CLIENT_BUILD 33880.
//  3.37.179 2026-10-07 THE FREEZE THAT LEFT NO TRACE (Josh, run spicy-otter 00:08 local: 'Poker dungeon just locked up on
//                     me mid run'). The log: room 7 cleared at 05:06:57Z, loot auto-passed, XP, Farrah L17, status
//                     'exploring' — then nothing for 55 s until his socket dropped; no uncaughtException (server.js logs
//                     them), no restart (RestartCount 0), the door-time routines re-run clean for a L13/16/17 sorcerer.
//                     So the server waited for a door press that never came: a browser-side freeze with no evidence.
//                     Now there will be: (1) the client reports window.onerror / unhandledrejection to the server
//                     (throttled 6/min) → jsonl 'clienterr' rows against the live run; (2) a REFUSED dungeon action
//                     (ok:false) and a handler exception are jsonl 'refused' / 'error' rows. Test 315. CLIENT_BUILD 33879.
//  3.37.178 2026-10-06 THE UNSEEN BOSS SAYS WHAT IT IS (Josh, crimson-mirror: 'I was able to shoot it. I thought he was
//                     invisible… I shouldn't have been able to shoot him'). The engine was right — PF1 lets you strike
//                     an invisible foe's square at 50% concealment, and his full attack went miss, FUMBLE, CRIT 105 —
//                     but the 'winks out of sight' line said 'you'll need See Invisibility… to strike it', which is not
//                     the rule, and the full-attack summary printed a concealment miss as a plain 'miss'. Both fixed:
//                     the line states the 50% rule, the summary says 'unseen' (or 'blinked'). Log pass for his other
//                     two mails (guns, stale enemies, enemy casters) found no engine bug — the numbers are in TOBY-
//                     QUESTIONS 17-18 (553 enemy swings at the air in 7 runs; 5-8% enemy hit rate at L1-8 under +5 gear
//                     on a level-1 character). Test 314. Backend only; CLIENT_BUILD stays 33873.
//  3.37.177 2026-10-04 THE IMPORTS REACH THE TABLE + THE QUEUED STANCE. Log pass over the ten runs since 09-30: not
//                     one of the five A1 spells was ever cast by a bot. Cause: the loadout PRIORITY appends batch
//                     spells at the back, and at every spell level whose default slots are full (wizard L1-L9,
//                     cleric L1-L6, sorcerer everywhere) an unlisted spell is never prepared or known — true of most
//                     of CRB batches 3-12 too, not just A1. (1) loadouts.js: `spellTier` (0 attack/control, 1 buff/
//                     heal, 2 resist/stat/summon copies, 3 metamagic/botAvoid/char) and the unlisted fallback now
//                     sorts by tier instead of alphabetically. (2) _computeCastable: a BOT caster prepares one extra
//                     tier-0/1 spell per spell level per RUN, drawn at random from what its default left out (logged
//                     as an 'ai' event); slots still cap casts; humans untouched. (3) Dungeon.js (same-line fold):
//                     a queued press of a stance that is already ON is refused with a spoken reason — flying-pickle
//                     had a pre-loaded Deadly Aim fire at turn start and ease it OFF. Tests 311-313; CLIENT_BUILD 33873.
//  3.37.176 2026-10-04 STUNNING FIST SAYS ITS SAVE (Josh, run silver-gecko: 'it doesn't say if they have to make a
//                     fort save… so i guess its just acting like a single attack?'). Verified: both Fists in that run
//                     KILLED the target (41 on a Chelish Marine), so no save was rolled and the line said nothing about
//                     one; the one survivor in stale-missile did get 'shakes off the stun [32 vs DC 23]'. The mechanic
//                     was right; the line now always names the Fort save: 'slain outright, no Fort save needed (DC N)',
//                     'no Fort save: immune', 'Fort save X vs DC N FAILS: STUNNED, it loses its next turn!', or
//                     'Fort save X vs DC N: it shakes off the stun'. Test 310. Backend only; CLIENT_BUILD stays 33873.
//  3.37.175 2026-09-29 APG/UM BATCH A1 — THE OPENING FIVE (Tobias: 'start bringing in spells from APG and UM').
//                     New ledger docs/APG-UM-SPELL-PARITY.md, same rules as the CRB one. Ear-Piercing Scream
//                     (UM 1: ½-level d6 sonic + dazed→stunned, Fort partial), Frigid Touch (UM 2: 4d6 cold touch +
//                     staggered→slowed, nat 20 = the room), Stone Call (APG 2: 2d6 bludgeoning, NO save, no SR), Sirocco
//                     (APG 6: 4d6 fire + fatigued for the room, flyers torn from the sky until they stand), Cleanse (APG
//                     5: 4d8+CL and ends blind/stun/sick/nausea/paralysis/slow). Engine: aoe noSave/noSR/fatigueRider/
//                     groundRider, touch slowRider, heal cleanseRider, enemyAI re-flies a downed flyer on standing.
//                     Also: the CRB ledger's 'queue empty' was wrong — a spot-check found ~24 CRB combat spells never
//                     ported nor ruled out; recorded as batches 13-16 (queued). TOBY-QUESTIONS 14-16 (bloodline
//                     translations, CRB leftovers, APG/UM scope). Tests 306-309. Backend + docs; CLIENT_BUILD stays 33873.
//  3.37.174 2026-09-25 THE ROLL GOES QUIET (Josh, run nimble-salmon: 'I don't need to hear the bot actually rolling what
//                     it's going to do' — 140 spoken '🎲 Meyanda rolls BUFF (doctrine: 40% buff…)' lines in one run.
//                     Tobias's ruling: the choice calculation of any AI happens behind the scenes). The doctrine roll
//                     and the v168 'reads the room' call are now `_log('ai', …)` events in dungeon.jsonl only — no
//                     note, so nothing on screen and nothing voiced. The bots' decisions are unchanged. Tests 296
//                     rewritten to read the jsonl event, 305 added. Backend only; CLIENT_BUILD stays 33873.
//  3.37.173 2026-09-24 THE STANCE THAT RODE THROUGH THE DOOR (log pass, runs stale-missile / silver-gecko — no mail
//                     from Josh; the action log showed Power Attack pressed TWICE in round 1 of every new room,
//                     1-4 s apart, OFF then ON). Power Attack / Deadly Aim / Fight Defensively ride through the
//                     door silently, and the pad gave a blind player no on/off — so he switched his OFF and back
//                     on every room. (1) The ability payload marks a stance `active` (sighted ✓ + 'ON — click to
//                     switch it off'; the blind pad says 'Power Attack, on'). (2) A HUMAN hears which stances came
//                     through the door (`_stanceDoorNote`, room-entry loop only). (3) The THEURGE is squishy: Celeb
//                     (160 hp, the flyer every Scraper hooks) cast Freedom of Movement on Casandalee instead of
//                     himself. (4) A second chain on an already-held hero no longer 'SNATCHES them out of the air'
//                     (eight times in one round). (5) 'an Ikualo'a'. Tests 301-304; CLIENT_BUILD 33873.
//  3.37.172 2026-09-24 THE IRON GODS FIREARMS (Tobias, from his Foundry world via the MCP bridge: Gearsman 5.0 / 5.5,
//                     Silverhawk Shooter, Torch City Guard, Taylor Blackwood, Dral-Mok, Isuma, Buran's deed list). His
//                     rules: every firearm is MARTIAL, every shot hits TOUCH AC (first range increment assumed), no ammo
//                     or reloads, Dex to damage (the house better-of-STR/DEX rule already gives it). The five Paizo
//                     black-powder staples are gone; the picker offers Revolver 1d8 x4, FN Five-seveN 1d10 19-20/x4,
//                     Equivocator 1d12 19-20/x4, Silverhawk Bolty 1d12 x4 (bolt), DVL-10 Saboteur 3d6 x3 (bolt), Zero
//                     Rifle 1d6 +1d6 cold 19-20/x3, Arc Pistol 1d4 +1d6 electricity x3, Laser Pistol 1d4 +1d6 fire x2;
//                     saved rows on the old keys migrate. GRIT: Wis mod (min 1) a room, +1 on a firearm kill or crit.
//                     DEEDS on the gunslinger pad: Up Close & Deadly (swift, 1 grit: +Nd6 on the next shot, a miss
//                     grazes for half), Dead Shot (full round, 1 grit: pool the iteratives into one shot), Gunslinger's
//                     Dodge (automatic, 1 grit: +2 AC against a ranged shot that would just hit); Deadeye is always on.
//                     Bots spend grit (Dead Shot at a standout foe, else Up Close). ENEMY GUNS hit touch AC too (gun
//                     flag: the Gearsmen, the mecha turrets, August, Nash, Blackout, the Holy Gun) and three Numerian
//                     shooters join the bestiary: Silverhawk Shooter CR7, Torch City Guard CR4, Drone 8.0 Myrmidon CR14.
//                     Tests 297-300 (291 rewritten). Backend + data + 3 token files; CLIENT_BUILD stays 33869.
//  3.37.171 2026-09-23 THE DOCTRINE ROLL (Tobias: 'give them each a % chance between their possible actions…
//                     40% buff, 30% control, 30% attack for a support caster. 100% attack for a fighter. 70/30
//                     attack/dispel for characters like Bujon. Give them some randomness but make it make sense').
//                     Each turn a bot with more than one intent rolls one (weighted), takes the ladder's best
//                     action of that kind, and falls through the other intents by weight when the roll has
//                     nothing worth doing. Reactive play ignores the roll: heals, revives, wards, free/swift
//                     features, a Dispel when an ally is spell-bound. First decision of a room = best buff; an
//                     untouchable room = attack only. Mixes: theurge 35/30/20/15 buff/control/dispel/attack
//                     (Celeb), support casters 40/30/0/30, arcane 15/35/10/40 (storm style 10/25/10/55), magus
//                     and inquisitor 20/0/10/70, the four-level casters 25/0/0/75, everyone else 100% attack;
//                     Bujon 70/30 attack/dispel (characterBuilds.MIX). Spell Synthesis rolls each half. The roll
//                     is spoken ('🎲 Celeb rolls CONTROL'). Tests 294-296. Backend only; CLIENT_BUILD stays 33869.
//  3.37.170 2026-09-23 TOBY'S RULINGS + JOSH'S SEPT 23 MAIL. (1) GUNS: the weapon picker offers Pistol, Revolver,
//                     Musket, Rifle and Shotgun (staples, prof 'firearms'); the gunslinger is trained, everyone else
//                     eats the −4; firearms hit touch AC and full-attack as before (Josh: 'no guns to choose').
//                     (2) ALIGNMENT TABLE: Holy Smite (vs evil) and Unholy Blight (vs good) follow PF1 like Chaos
//                     Hammer / Order's Wrath — opposed full, neutral half, same-aligned nothing; bots skip a cast
//                     with no eligible target. (3) GABRIEL is a bloodrager (full levels until multiclassing), aasimar
//                     with the celestial bloodline. (4) SPELLS FROM LEVEL 1 for paladin / antipaladin / ranger /
//                     bloodrager: one 1st-level casting a room from L1 (table rows 1-4 = [1]), 1st-level list entries
//                     minLevel 1; 2nd/3rd/4th keep the slow ladder (7/10/13). (5) THE BLOODRAGER LIST GROWS: the ACG
//                     list, every implemented entry (Magic Missile, Shocking Grasp, Blur, Scorching Ray, Fireball,
//                     Fly, Haste, Dimension Door, Fear…), once a room each. (6) BLOODRAGERS PICK BLOODLINES: same
//                     picker, bonus spells once a room, the generic Surge disappears once a bloodline is picked.
//                     Verified, no change: displacement on allies is announced and rolled only after a hit would
//                     land; enemies full-attack a hero they stay on (62 such rounds in the last three runs). Toby
//                     questions 8-13 ruled. Tests 291-293 (281 updated). Backend + data; CLIENT_BUILD stays 33869.
//  3.37.169 2026-09-23 SORCERER BLOODLINES, PART 1 (Tobias: 'start building in the sorcerer bloodlines from the
//                     core rule book and include their powers'). New pf1data/bloodlines.js: all ten CRB bloodlines
//                     (aberrant, abyssal, arcane, celestial, destined, draconic, elemental, fey, infernal, undead)
//                     with their bonus spells (always known, replacing the +1 free pick) and their 1/3/9/15/20
//                     powers. In the engine now: the rays (Acidic / Elemental / Heavenly Fire), the shaken
//                     touches, Claws (a room-long damage stand-in), the level-d6 blasts (Breath Weapon, Elemental
//                     Blast, Hellfire, Grasp of the Dead), Wings of Heaven, Fleeting Glance, Conviction / It Was
//                     Meant To Be (the Luck reroll), New Arcana, and every passive: resistances, immunities,
//                     natural armor, Fated luck, Strength of the Abyss, Alien Resistance SR, DR, permanent wings.
//                     Written down but NOT modelled (the info entry says so): Arcane Bond, Metamagic Adept,
//                     School Power, Apotheosis, Long Limbs, Unusual Anatomy, Touch of Destiny, Within Reach,
//                     Destiny Realized, Laughing Touch, Fey Magic, Incorporeal Form, Added Summonings, the
//                     arcana and bonus feats. Picker: a lobby dropdown next to race (sorcerers only); Olbryn is
//                     pinned elemental (air). Pad: bloodline powers share the Racial Abilities submenu ('Bloodline
//                     Powers' / 'Blood & Racial Abilities'). docs/BLOODLINES.md. Tests 288-290. CLIENT_BUILD 33869.
//  3.37.168 2026-09-23 READ THE ROOM (Tobias: 'bots should intelligently read the room and choose their
//                     strategy based on the challenges in front of them'; Josh, proud-compass: 'we were all
//                     flying, so it really made no sense'). When no living foe can reach any hero — the whole
//                     party airborne and not held/grappled, and no foe flies, shoots, casts, shouts, hooks,
//                     summons or hurls hellfire — a bot skips every buff, ward, Haste/Fervor and lockdown
//                     (Slow, Black Tentacles, Hold, Sleep, Grease…) and spends the turn on damage. Said once
//                     per room. proud-compass: foes swung at empty air 94 times in rooms 4-10, never touched
//                     the party, while Celeb cast Slow x6, Tentacles x5 and Mass Eagle's Splendor. Test 287.
//                     Backend only; CLIENT_BUILD stays 33865.
//  3.37.167 2026-09-23 JOSH'S SEPT 22-23 NOTES. (1) BLOODLINE SURGE IS A SWIFT ACTION — his plucky-devil
//                     turns show Rage (free), Surge, then only the Fervor extra strike: Surge was eating the
//                     standard action. It now shares the one-swift-a-turn budget with Quicken / Curator (first
//                     swift keeps the turn, a second costs it); bots chain a free/swift feature into a real
//                     action the same turn. (2) THE WASTED 6TH — proud-compass room 7: Celeb cast Mass Eagle's
//                     Splendor (+2 spell DC for CHARISMA casters) on a party of two bloodragers, a cleric and
//                     himself, and Mass Owl's Wisdom twice before it. The bot now refuses a casting-stat buff
//                     (Eagle's/Fox's/Owl's, single or Mass) unless a PRIMARY caster of that stat would gain
//                     (4-level casters don't count), ranks a to-hit/AC/HP mass buff above a casting-stat one at
//                     equal level, and aims the single ones at a caster of that stat. The theurge now counts as
//                     an Int and a Wis caster for Fox's/Owl's (he got nothing from his own Owl's). Toby question
//                     13 (standing orders for the bot casters). Tests 285-286. Backend only; CLIENT_BUILD stays 33865.
//  3.37.166 2026-09-22 JOSH'S SEPT 22 NOTES. (1) A SELF buff now says what it did and that it is self-only
//                     ('uses Bloodline Surge — +1 to hit, +3 damage, +2 AC, on yourself only, for the rest
//                     of the room') — he pressed it and heard nothing he could use. (2) The extra-strike
//                     line names its source: Blessing of Fervor no longer narrates as 'Haste' every strike
//                     ('did Celeb cast haste multiple times?' — he cast Fervor once). Verified, no change:
//                     Greater Rage arrives at 11 for the bloodrager as for the barbarian (his log shows it
//                     in every room of shielded-puffin). Test 284.
//  3.37.165 2026-09-21 JOSH'S SEPT 20-21 PASS. (1) THE SPELLBOOK KEY: v163's racial spell-likes were
//                     pad FEATURES, so a drow antipaladin had 11 actions and the Spellbook fell past
//                     key 9. Racial abilities now take ONE entry AFTER the Spellbook (a 'Racial
//                     Abilities' submenu when there are two). (2) MIRROR IMAGE now ROLLS (PF1): a hit
//                     picks at random among you + N figments (it always popped an image), a miss by
//                     5 or less pops one, the log shows the roll, and the count uses CASTER level (a
//                     4-level caster's is level−3). (3) Bots never summon ground-bound creatures at
//                     an all-airborne field (Draymus). (4) Racial spell-likes refill every FIFTH room.
//                     (5) THE CASTER-TABLE AUDIT: inquisitor + magus castings had drifted 1-2 over the
//                     book at every level (now the bard table, per APG/UM); paladin/ranger/antipaladin
//                     L14-20 were one step ahead of CRB 3-11. Cleric/druid/wizard, sorcerer/oracle and
//                     bard match the book. (6) Bloodline Surge's text says what it is (a home stand-in).
//                     Toby questions 9-12 queued. Tests 281-283; CLIENT_BUILD 33865.
//  3.37.164 2026-09-18 SPELLS KNOWN ARE A HARD LIMIT (Josh, on .163: 'it lets me choose every spell in
//                     that level… I should get a hard stop'). Verified: spontaneous casters had NO
//                     cap — Olbryn's saved known list held 100+ spells. Now the PF1 tables bind:
//                     sorcerer/oracle (CRB 3-15, + one bloodline/mystery pick per spell level) and
//                     bard/inquisitor (CRB 3-4). Learning past the cap is refused ('level 5 is full
//                     — you know 5 of 5. Forget one first'); over-cap saved lists heal to their first
//                     CAP picks per level; bots' default known lists obey it too. The menus say
//                     'N of CAP known' and speak castings-per-room separately. Tests 279-280; CLIENT_BUILD 33864.
//  3.37.163 2026-09-15 RACES THAT MATTER (Josh, batch-4 reply: 'are you making sure to bake in racial
//                     traits such as darkvision where they matter… I've not seen anything related to
//                     race'). (1) A hero's RACIAL darkvision now counts for targeting foes in lesser
//                     magical darkness — it was set on the hero (vision) but the gate only read the
//                     Darkvision spell flag, so Olbryn's drow eyes never mattered. (2) Lesser Darkness
//                     no longer shrouds foes that see in the dark (PF1): undead, outsiders, constructs,
//                     giants, goblins, kobolds, orcs, dwarves… — the cast names who sees through it;
//                     Deeper Darkness still blinds them. (3) Racial spell-likes, once per dungeon:
//                     drow Darkness + Faerie Fire, tiefling Darkness, aasimar Daylight, ifrit Burning
//                     Hands. (4) Drow light blindness: −1 to hit under a Daylight. (5) A RACE PICKER
//                     in the profile row (next to class/weapon) for every character — it applies to
//                     the next run; a Darkvision / Low-Light chip on the hero card. Tests 277-278.
//  3.37.162 2026-09-15 CRB BATCH 12 — OFFENSE (26 spells, the last straggler sweep). Color Spray /
//                     Scintillating Pattern / Eyebite (HD ladders — CR stands in), Crushing Despair, Mind
//                     Fog (−10 Will), Ghoul Touch, Halt Undead, Resilient Sphere (Reflex negates), Circle
//                     of Death (4d4 HD, weakest first), Song of Discord, Mage's Sword (spirit engine +4/+6),
//                     Flaming Sphere (a fire storm, Reflex negates), Produce Flame, Wall of Thorns / Spike
//                     Stones / Prismatic Wall (wall riders), Mage's Disjunction (Greater Dispel on every
//                     foe), Poison (1d6/turn ×6 + sickened), Rusting Grasp and Shatter (constructs only),
//                     Telekinesis (force push), Whirlwind, Break Enchantment (every lasting enchantment,
//                     one check), Animate Dead (summon undead), Control Undead (dominate the dead). The
//                     CRB parity ledger's queue is now EMPTY — every remaining spell is a documented 🚫.
//                     Tests 274-276.
//  3.37.161 2026-09-15 CRB BATCH 11 — WARDS (28 spells, new hero-side mechanics). Blur (20% miss),
//                     Entropic Shield (ranged miss 20%), Protection from Arrows (DR 10 vs ranged, a
//                     10/CL pool), Wind Wall (enemy arrows flung aside 1 rd/level), Sanctuary (untarget-
//                     able until you attack), True Strike (+20 next attack), Keen Edge (doubled threat),
//                     Bless Weapon (crits vs evil auto-confirm), Resist Energy ×5 (10/20/30 per hit) and
//                     Protection from Energy ×4 (typed 12/CL pools — one energy soak for every type),
//                     Shield Other (half an ally's wounds land on the caster), Spell Turning (the next
//                     3 enemy spells at you fizzle), the four 8th-level auras (+4 AC/saves + SR, one slot),
//                     Transformation (a warrior, no spells — bots never cast it), Antilife Shell (living
//                     melee foes cannot close). Tests 271-273.
//  3.37.160 2026-09-15 CRB BATCH 10 — CLONES & STAPLES (43 spells, all riding existing effects). The
//                     Inflict line + Mass Inflict (negative energy, Will half, undead mended), Magic
//                     Weapon (+1, never stacks with a greater enhancement), Greater Magic Fang, Charm
//                     Monster + Mass, Deep Slumber, Suggestion, Dismissal, Greater Command, Lesser
//                     Confusion, Greater Shout (10d6 + stun), True Resurrection, Regenerate, Fog Cloud,
//                     Faerie Fire (reveals the invisible), Hypnotism / Hypnotic Pattern / Rainbow Pattern
//                     (fascinate with a Will save), Invisibility Sphere / Mass Invisibility (party),
//                     Mass Enlarge Person, Eagle's/Fox's/Owl's (+Mass: +2 spell DC & spell attack for
//                     casters of that stat), Mass Bear's/Bull's/Cat's, Energy Drain, Chaos Hammer /
//                     Order's Wrath (opposed full, neutral half, same-aligned immune + slow/daze), Bane,
//                     Aid, Rage, Limited Wish. RAW fix: Charm Person reaches HUMANOIDS only. Protection
//                     from Chaos/Good/Law + the Magic Circles fold into Prot. from Evil (Communal). Tests 268-270.
//  3.37.159 2026-09-15 CRB BATCH 9 — CAGES & WORDS. Forcecage (Sor/Wiz 7: the windowless cell — no
//                     save, no SR, one foe sealed and untargetable for 1 round/level, bosses too), Holy
//                     Word / Blasphemy / Dictum / Word of Chaos (Clr 7: every foe not of the word's
//                     alignment reels, no save, SR applies — slain / paralyzed / blinded / rattled by
//                     HD vs caster level per the PF1 ladder; CR stands in for HD, deafness rattles),
//                     Earthquake (Clr/Drd 8: up to 8 foes, 8d6 Reflex half, a failed save throws a
//                     grounded foe prone). Binding and the Symbols are deferred. Tests 265-267.
//  3.37.158 2026-09-15 CRB BATCH 8 — TRICKS & SAVE-OR-SUFFER. Blink (Brd/Sor/Wiz 3: 50% of attacks
//                     on you miss, 20% of yours flicker away; True Seeing pierces it), Repulsion (Clr 7,
//                     Sor/Wiz 6: up to 8 foes, Will negates, or melee-only foes cannot close for 1 round/
//                     level — archers and casters still act), Insanity (Sor/Wiz 7: Will or CONFUSED for
//                     the room), Baleful Polymorph (Drd/Sor/Wiz 5: Fort or a harmless rabbit — AC 12, 1d3
//                     nibble, no spells/flight/bow, HP stay; bosses immune). Enemy Dispel can rip Blink.
//                     Deferred with reasons: Gaseous Form, Spider Climb, Dimensional Anchor. Tests 262-264.
//  3.37.157 2026-09-15 CRB BATCH 7 — THE SUMMON LADDER. Summon Monster I/II/III/V/VII/IX (bard I-VI,
//                     cleric/oracle/sorcerer/wizard I-IX) and Summon Nature's Ally I/II/III/V/VII/IX
//                     (druid I-IX, ranger I-IV) — pool data only, the bestiary's own beasts (rats,
//                     centipedes, spiders, apes, basilisks, lionesses, bears, chimeras, Ikualo'a, a
//                     movanic deva). SM IV/VI/VIII gain a hound archon / bralani / erelim. The summon-
//                     turn log names celestials and beasts instead of calling every summon undead.
//                     Bots: a puny summon (pool CR under a third of the toughest foe) no longer
//                     outranks a heal — summoner-style casters exempt. Tests 260-261.
//  3.37.156 2026-09-15 CRB BATCH 6 — CLOUDS & PHANTASMS. Acid Fog (Sor/Wiz 6: a Solid Fog that eats
//                     2d6 acid into every foe each round), Incendiary Cloud (Sor/Wiz 8: 4d6 fire a
//                     round, Reflex half), Phantasmal Killer (Sor/Wiz 4: Will to disbelieve, then Fort
//                     or DIE; a made Fort takes 3d6), Weird (Sor/Wiz 9: the same on up to 6 foes, a
//                     made Fort also stuns a round), Contagion (Clr/Drd 3, Sor/Wiz 4: Fort or DISEASED
//                     — sickened + fatigued for the room; undead/constructs immune). A cloud that
//                     clears the room ends the fight at round-top. Tests 257-259.
//  3.37.155 2026-09-15 CRB BATCH 5 — CONDITION REMOVAL & WARDS. Remove Curse (Brd/Clr/Pal 3, Sor/Wiz
//                     4: lifts a curse, no check), Remove Fear (Brd/Clr 1: lifts fear-born shakenness,
//                     party immune to Daunting Success and +4 vs fear for the run), Spell Resistance
//                     (Clr 5: SR 12+CL on an ally for the room — enemy spells must beat it), Lesser
//                     Globe / Globe of Invulnerability (Sor/Wiz 4/6: enemy spells of 3rd/4th level or
//                     lower cannot reach the party — fireball, magic missile, hold person, bestow
//                     curse, plain dispel), Death Ward (Clr/Pal 4, Drd 5: Finger of Death fails, a
//                     vampire's drain finds no life). ENEMY BESTOW CURSE: CL5+ casters lay a curse
//                     (Will negates) that follows the hero room to room (−4 to hit and on saves)
//                     until Remove Curse. Hold Person now tests SR. Bots: the wards answer the field,
//                     Remove Curse for the cursed, and the Remove spells never aim at a foe.
//                     Restoration/Lesser Restoration deferred (no hero fatigue/drain to cure). Tests 253-256.
//  3.37.154 2026-09-15 CRB BATCH 4 — DIVINE STAPLES. Deeper Darkness (Clr/Sor/Wiz 3: 1d4+2 foes, 3
//                     rounds, ordinary darkvision does NOT pierce it — True Seeing / blindsense only;
//                     snuffs a Daylight), Daylight (Brd/Clr/Drd/Sor/Wiz 3: lifts every magical
//                     darkness and blocks lesser darkness for the room), Remove Blindness/Deafness
//                     (Clr 3, Pal 3: cures blindness, no check — and Remove Paralysis never needed
//                     one either; the paladin gets his Remove Paralysis at 2nd), Harm (Clr 6: 10/
//                     level negative energy, max 150, Will half; the undead are HEALED by it). Bots
//                     now pick the right cleanse for the affliction. Neutralize Poison deferred —
//                     the engine has no poison condition to cure. Tests 250+; CLIENT_BUILD unchanged.
const VERSION = '3.37.190';
// The client bundle stamp — bumped with EVERY client.js deploy; /api/version
// serves it so a live tab can hear that its files are stale (v3.37.113).
const CLIENT_BUILD = 33889;   // v3.37.189: the blind key trace (every dungeon key, with focus and open menu) and the blind log for any character while blind mode is on
const HEADLINE = "Olbryn's bloodline spells are now Josh's picks, with Stormbolts new from the Advanced Player's Guide. Time Stop's unused free castings now end with your turn.";
module.exports = { VERSION, HEADLINE, CLIENT_BUILD };
