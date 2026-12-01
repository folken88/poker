/* Folken Poker — client v0.4 (full hand UI).
   Renders the hand state machine: hole cards, community board, pot,
   current-actor highlight, action bar, showdown reveal. */
(() => {
  const $  = (sel) => document.querySelector(sel);
  const $$ = (sel) => Array.from(document.querySelectorAll(sel));
  const PLAYER_KEY = 'folken-poker.playerId';
  const ALL_AVATARS = ['fox','owl','raccoon','knight','wizard','robot','cat','bear','frog','lion','wolf','dragon'];

  const state = {
    me: null,
    roster: [],
    table: null,            // { id, seats:[...], hand:{...} | null, ... }
    defaultStack: 5000,
    myHole: null,           // [card, card] for me (private)
    myHoleHandStartedAt: null,
    pendingPlayerId: null,
    pendingAvatar: null,
    winnerBannerTimer: null,
    /** Player avatar gallery — lazy-loaded from /tokens/manifest.json on
     *  first roster pick. Array of { id, name, art }. */
    tokens: null,
    /** User's drag offset for the action panel — persisted per tab in
     *  sessionStorage so it survives refresh/re-deal within the session.
     *  Null = use the CSS default placement (centered under/over seat). */
    actpanelOffset: null,
    /** Which collapsible section inside the action panel is open right
     *  now: 'bank' | 'leaderboard' | null. */
    actpanelSection: null,
  };

  // (Initial restore happens lazily via readActpanelOffset on first apply.)

  const ACTPANEL_OFFSET_KEY = 'folken-poker.actpanelOffset';

  function saveActpanelOffset() {
    try {
      if (state.actpanelOffset) {
        sessionStorage.setItem(ACTPANEL_OFFSET_KEY, JSON.stringify(state.actpanelOffset));
      } else {
        sessionStorage.removeItem(ACTPANEL_OFFSET_KEY);
      }
    } catch (_) { /* quota? ignore */ }
  }

  /** Read the current offset. sessionStorage is the source of truth; the
   *  in-memory state.actpanelOffset is a cache. If they diverge (a render
   *  fires before init reseed completes, for example) we fall back to
   *  sessionStorage and refresh the cache. */
  function readActpanelOffset() {
    if (state.actpanelOffset) return state.actpanelOffset;
    try {
      const raw = sessionStorage.getItem(ACTPANEL_OFFSET_KEY);
      if (!raw) return null;
      const o = JSON.parse(raw);
      if (!Number.isFinite(o?.dx) || !Number.isFinite(o?.dy)) return null;
      state.actpanelOffset = o;
      return o;
    } catch (_) { return null; }
  }

  /** Apply the saved offset to whatever .actpanel exists in the current DOM. */
  function applyActpanelOffset() {
    const panel = document.querySelector('[data-actpanel]');
    if (!panel) return;
    const o = readActpanelOffset();
    if (o) {
      panel.style.setProperty('--drag-x', o.dx + 'px');
      panel.style.setProperty('--drag-y', o.dy + 'px');
    } else {
      panel.style.removeProperty('--drag-x');
      panel.style.removeProperty('--drag-y');
    }
  }

  // ===== Mobile detection =====
  // Tags <body> with `is-mobile` when the viewport is phone-sized OR
  // the device only has touch input (and the window is moderately
  // small). CSS keys major layout shifts off `.is-mobile` so we can
  // tweak responsiveness in one place. Re-evaluated on resize /
  // orientation change.
  function detectMobile() {
    const narrow = window.matchMedia('(max-width: 720px)').matches;
    const touchOnly = (window.matchMedia('(pointer: coarse)').matches
                       && !window.matchMedia('(pointer: fine)').matches);
    return narrow || (touchOnly && window.innerWidth < 900);
  }
  function syncMobileClass() {
    document.body.classList.toggle('is-mobile', detectMobile());
  }
  syncMobileClass();
  window.addEventListener('resize', syncMobileClass);
  window.addEventListener('orientationchange', syncMobileClass);

  // ===== Card sound effects =====
  // Two pools:
  //   SHUFFLE_POOL — plays once when a NEW hand begins (between rounds).
  //   DEAL_POOL    — plays each time the community board grows (flop,
  //                  turn, river — flop is the loudest event).
  // Random choice within pool gives audible variety. Each play creates
  // a fresh Audio so overlapping events don't cut each other off.
  // Mute toggle persists per tab in sessionStorage.
  const SHUFFLE_POOL = ['/audio/shuffle_01.mp3', '/audio/shuffle_03.mp3'];
  const DEAL_POOL    = ['/audio/shuffle_02_deal.mp3', '/audio/shuffle_04_deal_short.mp3', '/audio/shuffle_05_deal_again.mp3'];
  // Solo chime — only this client plays it, only when state.me becomes
  // the current actor. Everyone else is silent for that event.
  const YOUR_TURN_POOL = ['/audio/your-turn.mp3'];
  // Soft tick — plays for EVERYONE every time the actor advances to
  // the next player (bot or human). Subtler than the SHUFFLE / DEAL
  // hits so it doesn't fatigue across long hands.
  const TURN_TICK_POOL = ['/audio/card_slip_once.mp3'];
  // Single-card "flick / pitch" SFX — one plays per card during the
  // dealer-pitch animation, fired as the card LEAVES the dealer's hand.
  // Cut from the real deal recording (shuffle_05_deal_again) with ffmpeg —
  // six individual card hits, level-matched, so the pitch matches the
  // actual cards and the rapid stagger doesn't sound looped.
  const DEAL_CARD_POOL = [
    '/audio/deal_pitch_01.mp3', '/audio/deal_pitch_02.mp3', '/audio/deal_pitch_03.mp3',
    '/audio/deal_pitch_04.mp3', '/audio/deal_pitch_05.mp3', '/audio/deal_pitch_06.mp3',
  ];
  // Default volumes — overridden per-player by loadAudioSettings().
  // _cardVolume drives all card SFX (shuffle/deal/your-turn/tick).
  // _voiceVolume drives the 11labs MP3 playback (playBase64Mp3).
  let _cardVolume  = 0.45;
  let _voiceVolume = 0.85;
  // Audio prefs are PER-PLAYER (keyed by player_id in localStorage)
  // so they survive refreshes and tab swaps for as long as the same
  // player is sitting at this browser, but reset for a new player.
  // Defaults: card sounds ON, AI character voices OFF. The "off"
  // default for voice is deliberate — banter chat still shows but
  // the room stays quiet unless the player opts in via the audio menu.
  let _audioMuted = false;          // false = sounds ON
  let _bannerVoiceEnabled = false;  // false = AI voices OFF
  // Combat-gag SFX — three INDEPENDENT on/off switches so a player can
  // silence farts and/or swords without touching the others. All default
  // ON for a new player; persisted per-player like the rest.
  // Combat sounds — ONE channel now (sword + lightning + fart + dungeon),
  // with its own on/off + volume, mirroring the card-sound / voice channels.
  let _combatSoundEnabled = true;
  let _combatVolume       = 0.6;
  // 🃏 Card-deal animation — cards pitched from the dealer to each seat at
  // the start of a hand. Cosmetic; default ON, persisted per-player.
  let _dealAnimEnabled       = true;
  // True while this client is down in the dungeon side-game — poker SFX play
  // muffled (0.3×) as if heard through the floor.
  let _inDungeon = false;

  function audioSettingsKey(field) {
    const pid = state.me?.player_id;
    return pid ? `audio.${field}.${pid}` : null;
  }
  function loadAudioSettings() {
    const km = audioSettingsKey('muted');
    const kv = audioSettingsKey('bannerVoice');
    const kcv = audioSettingsKey('cardVol');
    const kvv = audioSettingsKey('voiceVol');
    // No state.me yet? Use defaults (don't read the unscoped keys).
    if (km) {
      const raw = localStorage.getItem(km);
      _audioMuted = raw === '1';   // missing → false (sounds on)
    } else _audioMuted = false;
    if (kv) {
      const raw = localStorage.getItem(kv);
      _bannerVoiceEnabled = raw === '1'; // missing → false (voices off)
    } else _bannerVoiceEnabled = false;
    // Volumes stored as integer percent 0..100; convert to 0..1 for
    // <audio>.volume. Missing → defaults defined at the top of the
    // SFX block so a brand-new player still gets sensible levels.
    if (kcv) {
      const raw = parseInt(localStorage.getItem(kcv), 10);
      _cardVolume = Number.isFinite(raw) ? Math.max(0, Math.min(100, raw)) / 100 : 0.45;
    } else _cardVolume = 0.45;
    if (kvv) {
      const raw = parseInt(localStorage.getItem(kvv), 10);
      _voiceVolume = Number.isFinite(raw) ? Math.max(0, Math.min(100, raw)) / 100 : 0.85;
    } else _voiceVolume = 0.85;
    // Combat toggles — stored as '1'/'0'. Anything other than the explicit
    // '0' (including a missing key for a brand-new player) means ON.
    const kce = audioSettingsKey('combatEnabled');
    _combatSoundEnabled = kce ? localStorage.getItem(kce) !== '0' : true;
    const kcvv = audioSettingsKey('combatVol');
    if (kcvv) { const raw = parseInt(localStorage.getItem(kcvv), 10); _combatVolume = Number.isFinite(raw) ? Math.max(0, Math.min(100, raw)) / 100 : 0.6; }
    else _combatVolume = 0.6;
    const kda = audioSettingsKey('dealAnim');
    _dealAnimEnabled       = kda ? localStorage.getItem(kda) !== '0' : true;
    applyMuteUI();
    // After load, republish to server so a fresh reconnect / new
    // player login carries the right preference into the listener
    // count. (Server defaults to false on every connect.)
    pushVoicePrefToServer();
  }
  function saveAudioSettings() {
    const km = audioSettingsKey('muted');
    const kv = audioSettingsKey('bannerVoice');
    const kcv = audioSettingsKey('cardVol');
    const kvv = audioSettingsKey('voiceVol');
    if (km) localStorage.setItem(km, _audioMuted ? '1' : '0');
    if (kv) localStorage.setItem(kv, _bannerVoiceEnabled ? '1' : '0');
    if (kcv) localStorage.setItem(kcv, String(Math.round(_cardVolume  * 100)));
    if (kvv) localStorage.setItem(kvv, String(Math.round(_voiceVolume * 100)));
    const kce = audioSettingsKey('combatEnabled');
    const kcvv = audioSettingsKey('combatVol');
    if (kce) localStorage.setItem(kce, _combatSoundEnabled ? '1' : '0');
    if (kcvv) localStorage.setItem(kcvv, String(Math.round(_combatVolume * 100)));
    const kda = audioSettingsKey('dealAnim');
    if (kda) localStorage.setItem(kda, _dealAnimEnabled ? '1' : '0');
    pushVoicePrefToServer();
  }
  // Inform the server whenever the banter-voice setting changes (and
  // once at boot). The server uses this to skip 11labs synthesis when
  // NO client at the table has voice on — saves API tokens. Cheap
  // ack-less emit; reconnects republish on the next loadAudioSettings.
  function pushVoicePrefToServer() {
    try { socket.emit('lobby:setVoicePref', { enabled: _bannerVoiceEnabled }); }
    catch (_) {}
  }

  // Single combat-sound switch — covers all fight SFX (sword / lightning /
  // fart) and dungeon combat. (`url` param kept for callsite compatibility.)
  function combatSoundEnabled(_url) { return _combatSoundEnabled; }

  function applyMuteUI() {
    const btn = $('#muteBtn');
    if (btn) btn.textContent = _audioMuted ? '🔇' : '🔊';
    // Checkboxes read intuitively: ☑ means "this sound is ON".
    // `_audioMuted` is the inverse (mute = NOT on), hence the negation.
    const m = $('#audioMute');         if (m) m.checked = !_audioMuted;
    const v = $('#bannerVoiceToggle'); if (v) v.checked = _bannerVoiceEnabled;
    // Volume sliders — render the 0..1 internal value back as an 0..100
    // integer so the slider position and the % label both reflect the
    // persisted setting. Guarded null-safe because old cached
    // index.html may not have these elements yet.
    const cv  = $('#cardVolume');     if (cv)  cv.value  = String(Math.round(_cardVolume  * 100));
    const cvl = $('#cardVolumeVal');  if (cvl) cvl.textContent = `${Math.round(_cardVolume  * 100)}%`;
    const vv  = $('#voiceVolume');    if (vv)  vv.value  = String(Math.round(_voiceVolume * 100));
    const vvl = $('#voiceVolumeVal'); if (vvl) vvl.textContent = `${Math.round(_voiceVolume * 100)}%`;
    const cbt = $('#combatToggle');     if (cbt) cbt.checked = _combatSoundEnabled;
    const cbv = $('#combatVolume');     if (cbv) cbv.value = String(Math.round(_combatVolume * 100));
    const cbvl = $('#combatVolumeVal'); if (cbvl) cbvl.textContent = `${Math.round(_combatVolume * 100)}%`;
    const dat = $('#dealAnimToggle');   if (dat) dat.checked = _dealAnimEnabled;
  }
  applyMuteUI();

  // Play a base64-encoded MP3 (from the 11labs synthesis path).
  // Bypasses _audioMuted on purpose — card SFX and voice are
  // controlled independently. Caller is responsible for honoring
  // _bannerVoiceEnabled.
  //
  // Also notifies BlindMode that a banter clip is in flight so its
  // TTS queue can hold non-urgent narration until the audio ends
  // (prevents the screen-reader voice from talking over the
  // character voice or vice versa).
  // Shared "through the floor" SPEECH muffle — used IDENTICALLY both directions
  // (dungeon voices overheard at the table, and table banter overheard from the
  // dungeon). Lower Hz = more muffled.
  const VOICE_MUFFLE_HZ = 480;
  const VOICE_MUFFLE_VOL = 0.62;
  function playBase64Mp3(b64, mime = 'audio/mpeg', muffle = false, onEnded = null) {
    const done = () => { if (onEnded) { const cb = onEnded; onEnded = null; try { cb(); } catch (_) {} } };
    try {
      const bin = atob(b64);
      const len = bin.length;
      const bytes = new Uint8Array(len);
      for (let i = 0; i < len; i++) bytes[i] = bin.charCodeAt(i);
      const blob = new Blob([bytes], { type: mime });
      const url = URL.createObjectURL(blob);
      // Heard through the floor (dungeon voices at the table, or table banter from
      // the dungeon) → low-pass + quieter. ONE shared setting (VOICE_MUFFLE_*) so
      // both directions sound identical. 378Hz was inaudible, 820 too clear, 600
      // a touch clear — 480Hz reads as muddy-but-clearly-talking through a floor.
      if (muffle) {
        const ctx = audioCtx();
        if (ctx) {
          try {
            const a = new Audio(url);
            const srcNode = ctx.createMediaElementSource(a);
            const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = VOICE_MUFFLE_HZ; lp.Q.value = 0.7;
            const mBase = _voiceVolume * VOICE_MUFFLE_VOL;
            const g = ctx.createGain(); g.gain.value = mBase;
            srcNode.connect(lp); lp.connect(g); g.connect(ctx.destination);
            a._duckApply = (f) => { try { g.gain.value = mBase * f; } catch (_) {} };   // ducked under narration
            a.addEventListener('ended', () => { URL.revokeObjectURL(url); try { srcNode.disconnect(); lp.disconnect(); g.disconnect(); } catch (_) {} done(); });
            window.BlindMode?.notifyBanterStart?.(a);   // register clip for ducking + serialize
            a.play().catch(() => { URL.revokeObjectURL(url); done(); });
            return;
          } catch (_) { /* fall through to plain playback */ }
        }
      }
      const a = new Audio(url);
      const pBase = _voiceVolume;
      a.volume = pBase;
      a._duckApply = (f) => { try { a.volume = pBase * f; } catch (_) {} };   // ducked under narration
      a.addEventListener('ended', () => { URL.revokeObjectURL(url); done(); });
      window.BlindMode?.notifyBanterStart?.(a);
      a.play().catch(() => { URL.revokeObjectURL(url); done(); });
    } catch (_) { done(); }
  }

  // EVERY character-voice clip (11labs base64 or pre-cached URL, dungeon or table)
  // funnels through the clip serializer in blindMode.js so two AI voices never talk
  // over each other, and each clip gets a `_duckApply` handle so the ducking
  // controller can lower its volume while the screen reader talks (the narrator is
  // priority; the clip ducks but keeps playing). The bus calls back into `playClip`
  // (registered on first use) to emit a clip. If BlindMode isn't present (shouldn't
  // happen — it loads first), we fall back to a local serialize.
  const _voiceQueue = [];
  let _voiceBusy = false, _voiceFallback = null, _clipPlayerReg = false;
  // The bus's clip player: emit one clip and call onEnded when it finishes (or fails).
  function playClip(item, onEnded) {
    const done = () => { if (onEnded) { const cb = onEnded; onEnded = null; try { cb(); } catch (_) {} } };
    try {
      if (item.b64) { playBase64Mp3(item.b64, item.mime, item.muffle, done); return; }
      if (item.url) {
        const a = new Audio(item.url);
        const uBase = _voiceVolume;
        a.volume = uBase;
        a._duckApply = (f) => { try { a.volume = uBase * f; } catch (_) {} };   // ducked under narration
        a.addEventListener('ended', done, { once: true });
        a.addEventListener('error', done, { once: true });
        window.BlindMode?.notifyBanterStart?.(a);   // register clip for ducking + serialize
        a.play().catch(() => done());
        return;
      }
    } catch (_) {}
    done();
  }
  function _enqueueClip(item) {
    if (!item || !(item.b64 || item.url)) return;
    const bus = window.BlindMode;
    if (bus?.enqueueClip) {
      if (!_clipPlayerReg && bus.registerPlayer) { bus.registerPlayer(playClip); _clipPlayerReg = true; }
      bus.enqueueClip(item);
      return;
    }
    // Fallback (BlindMode absent): local one-at-a-time serialize.
    _voiceQueue.push(item);
    while (_voiceQueue.length > 4) _voiceQueue.shift();   // don't pile up stale lines
    _drainVoiceQueue();
  }
  function enqueueVoice(b64, mime, muffle = false) { _enqueueClip({ b64, mime: mime || 'audio/mpeg', muffle: !!muffle }); }
  function enqueueVoiceUrl(url, muffle = false) { _enqueueClip({ url, muffle: !!muffle }); }
  function _drainVoiceQueue() {
    if (_voiceBusy) return;
    const next = _voiceQueue.shift();
    if (!next) return;
    _voiceBusy = true;
    let advanced = false;
    const advance = () => { if (advanced) return; advanced = true; clearTimeout(_voiceFallback); _voiceBusy = false; _drainVoiceQueue(); };
    _voiceFallback = setTimeout(advance, 15000);   // hard safety so the queue can never stall
    playClip(next, advance);
  }

  // Warm up the cache so the first deal isn't a noticeable buffer
  // delay. Browsers will fetch lazily otherwise.
  for (const url of [...SHUFFLE_POOL, ...DEAL_POOL, ...YOUR_TURN_POOL, ...TURN_TICK_POOL, ...DEAL_CARD_POOL]) {
    try { new Audio(url).preload = 'auto'; } catch (_) {}
  }

  // Per-pool volume scalar — turn-tick is half the master volume so the
  // every-action tick doesn't drown out the bigger shuffle/deal hits.
  // Other pools use the master card-volume 1:1.
  // ── Web Audio "through the floor" muffle ────────────────────────────────
  // A LOW-PASS filter passes the bass and cuts the highs — a real muffled
  // sound, not just quieter. Used for poker SFX heard from down in the dungeon
  // and dungeon combat thumps heard back up at the table. Falls back to a plain
  // <audio> element if the Web Audio API is unavailable or errors.
  let _ac = null;
  function audioCtx() {
    if (_ac === null) { try { _ac = new (window.AudioContext || window.webkitAudioContext)(); } catch (_) { _ac = false; } }
    if (_ac && _ac.state === 'suspended') { try { _ac.resume(); } catch (_) {} }
    return _ac || null;
  }
  /** Play a URL at `volume` (0..1). If `muffle`, route through a low-pass
   *  biquad at `cutoff` Hz so it sounds distant/through-a-wall. */
  function playUrl(url, volume, muffle, cutoff = 460) {
    volume = Math.max(0, Math.min(1, volume));
    if (!url || volume <= 0) return;
    if (muffle) {
      const ctx = audioCtx();
      if (ctx) {
        try {
          const a = new Audio(url);
          const src = ctx.createMediaElementSource(a);
          const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = cutoff; lp.Q.value = 0.7;
          const g = ctx.createGain(); g.gain.value = volume;
          src.connect(lp); lp.connect(g); g.connect(ctx.destination);
          a.addEventListener('ended', () => { try { src.disconnect(); lp.disconnect(); g.disconnect(); } catch (_) {} });
          a.play().catch(() => {});
          return;
        } catch (_) { /* fall through to plain playback */ }
      }
    }
    try { const a = new Audio(url); a.volume = volume; a.play().catch(() => {}); } catch (_) {}
  }

  function playFromPool(pool, scale = 1) {
    if (_audioMuted || !pool.length) return;
    const url = pool[Math.floor(Math.random() * pool.length)];
    // Poker SFX are muffled (low-pass + quieter) ONLY while you're actually
    // VIEWING the dungeon screen — heard through the floor. Keyed on the current
    // screen, not the _inDungeon flag, so a stale flag can never muffle the table.
    if (document.body.dataset.screen === 'dungeon') playUrl(url, _cardVolume * scale * 0.6, true, 414);
    else playUrl(url, _cardVolume * scale, false);
  }

  // Trigger state — closed over by maybePlayCardSounds, reset between hands.
  let _audLastHandStartedAt = null;
  let _audLastBoardLen = 0;
  // Tracks whether THIS client was the actor on the previous render.
  // The your-turn chime fires only on the transition false → true so
  // we don't re-chime every render while the player is sitting on
  // their decision.
  let _audWasMyTurn = false;
  // Tracks the previous hand.actor playerId. The turn-tick fires
  // every time this changes to a different non-null actor — so every
  // player (bot or human) gets a soft "card slip" cue as the action
  // moves to them. Reset on hand-start so the first actor of a new
  // hand still triggers a tick (previous value would be stale).
  let _audLastActor = null;
  // Tracks whether a hand was live last tick, to fire the shuffle once on the
  // round's end (live → not-live transition).
  let _audWasLive = false;
  // Card-deal animation fires once per hand on the fresh PREFLOP edge.
  // Tracks the last hand.startedAt we animated (or chose to skip).
  let _dealAnimLastHand = null;
  // Deal pitch timing (ms): gap between cards + per-card flight. Shared by the
  // flying-card visual AND the "hold the hole card hidden until it lands" logic
  // so the two stay perfectly in step.
  const DEAL_STAGGER = 153, DEAL_FLIGHT = 790;
  // Reveal schedule: while a deal is animating, each in-hand seat's hole cards
  // start hidden and fade in as their flying card lands. _dealRevealMap maps
  // playerId -> [card0LandMs, card1LandMs] (absolute Date.now() timestamps).
  let _dealRevealPrepHand = null, _dealRevealHand = null, _dealRevealMap = null, _dealRevealUntil = 0;
  function maybePlayCardSounds(hand) {
    // Card audio is deliberately sparse: SHUFFLE at the END of a round, ONE
    // DEAL sound at the START, and a single card slip as the action reaches
    // each player. No more sound on every flop/turn/river card.
    const live = !!(hand && hand.state !== 'COMPLETE');
    // End of round → shuffle (deck gathered up at showdown / hand end).
    if (_audWasLive && !live) playFromPool(SHUFFLE_POOL);
    _audWasLive = live;

    if (!hand) {
      _audLastHandStartedAt = null;
      _audWasMyTurn = false;
      _audLastActor = null;
      return;
    }
    // Start of round → ONE deal sound. When the card-deal animation is on it
    // already plays its own composite deal sound, so only play here when the
    // animation is off (avoids a double).
    if (hand.startedAt && hand.startedAt !== _audLastHandStartedAt) {
      _audLastHandStartedAt = hand.startedAt;
      _audWasMyTurn = false;
      _audLastActor = null;
      if (!_dealAnimEnabled) playFromPool(DEAL_POOL);
    }
    // Single card slip as the action moves to a new player (bot or human).
    if (hand.actor && hand.actor !== _audLastActor) {
      _audLastActor = hand.actor;
      playFromPool(TURN_TICK_POOL, 0.7);
    } else if (!hand.actor) {
      _audLastActor = null;
    }
    // Solo your-turn chime — only this client, only on the edge.
    // hand.actor is the playerId currently on the clock. Other
    // clients won't satisfy `actor === state.me.player_id` so they
    // hear nothing — exactly what we want.
    const isMyTurn = !!(state.me && hand.actor && hand.actor === state.me.player_id);
    if (isMyTurn && !_audWasMyTurn) {
      playFromPool(YOUR_TURN_POOL);
    }
    _audWasMyTurn = isMyTurn;
  }

  // Null-safe: a stale cached index.html may not have the mute button
  // yet. Without the guard, addEventListener throws here and the rest
  // of the IIFE (socket handlers, render wiring, EVERYTHING below)
  // never runs — chat log freezes, table goes static. Same defensive
  // pattern any new DOM hook in this file should use.
  // Speaker icon no longer toggles mute on click — it would collide
  // with the checkboxes that control the same setting. Clicking the
  // icon now just opens the audio menu (the wrapper handler below
  // does the toggle). Mute state is changed exclusively via the
  // "Card sounds" checkbox to keep the model unambiguous.
  // (Hover users see the menu automatically; this click handler is
  // for touch / keyboard.)

  // Card-sounds checkbox — ☑ means "sounds ON" (so _audioMuted is
  // the INVERSE of checkbox state). Reads correctly off the label.
  const audioMuteCheckbox = $('#audioMute');
  if (audioMuteCheckbox) {
    audioMuteCheckbox.addEventListener('change', (e) => {
      _audioMuted = !e.target.checked;
      saveAudioSettings();
      applyMuteUI();
      // Audible confirmation when toggling sounds back ON.
      if (!_audioMuted) playFromPool(DEAL_POOL);
    });
  }
  // AI-character-voice checkbox — toggles 11labs banter playback.
  // Doesn't affect the server (banter audio still streams in); we just
  // skip playback on this client. Stop propagation so clicking the
  // checkbox doesn't also toggle the mute button via bubble.
  const voiceCheckbox = $('#bannerVoiceToggle');
  if (voiceCheckbox) {
    voiceCheckbox.addEventListener('change', (e) => {
      _bannerVoiceEnabled = !!e.target.checked;
      saveAudioSettings();
    });
  }
  // Combat-sound channel — one on/off toggle + a volume slider.
  const combatToggle = $('#combatToggle');
  if (combatToggle) combatToggle.addEventListener('change', (e) => { _combatSoundEnabled = !!e.target.checked; saveAudioSettings(); });
  const combatVolSlider = $('#combatVolume');
  if (combatVolSlider) {
    combatVolSlider.addEventListener('input', (e) => {
      const pct = parseInt(e.target.value, 10) || 0;
      _combatVolume = Math.max(0, Math.min(100, pct)) / 100;
      const lbl = $('#combatVolumeVal'); if (lbl) lbl.textContent = `${pct}%`;
      saveAudioSettings();
    });
  }
  // 🃏 Card-deal animation toggle.
  const dealAnimToggle = $('#dealAnimToggle');
  if (dealAnimToggle) {
    dealAnimToggle.addEventListener('change', (e) => { _dealAnimEnabled = !!e.target.checked; saveAudioSettings(); });
  }
  // Volume sliders — 0..100 integer percent. `input` event fires on
  // every drag tick for live feedback (the % label updates in real
  // time); `change` would only fire on release. Saving on every tick
  // is fine — localStorage writes are cheap and the saveAudioSettings
  // server roundtrip only fires for the AI-voice toggle, not volume.
  const cardVolSlider = $('#cardVolume');
  if (cardVolSlider) {
    cardVolSlider.addEventListener('input', (e) => {
      const pct = parseInt(e.target.value, 10) || 0;
      _cardVolume = Math.max(0, Math.min(100, pct)) / 100;
      const lbl = $('#cardVolumeVal'); if (lbl) lbl.textContent = `${pct}%`;
      saveAudioSettings();
    });
    // Audible preview on release so the player can hear the level they
    // just picked. `change` (not `input`) so we don't fire every tick.
    cardVolSlider.addEventListener('change', () => {
      if (!_audioMuted) playFromPool(TURN_TICK_POOL, 0.5);
    });
  }
  const voiceVolSlider = $('#voiceVolume');
  if (voiceVolSlider) {
    voiceVolSlider.addEventListener('input', (e) => {
      const pct = parseInt(e.target.value, 10) || 0;
      _voiceVolume = Math.max(0, Math.min(100, pct)) / 100;
      const lbl = $('#voiceVolumeVal'); if (lbl) lbl.textContent = `${pct}%`;
      saveAudioSettings();
    });
  }
  // Stop label/checkbox clicks inside the popover from bubbling to the
  // mute button (which would toggle SFX every time the user changed a
  // voice setting — surprising and annoying).
  const audioMenuPop = $('#audioMenuPop');
  if (audioMenuPop) {
    audioMenuPop.addEventListener('click', (e) => e.stopPropagation());
  }
  // Topbar popover coordination (Josh 2026-07-10 — a "royal pain" for VoiceOver):
  // the audio menu, table menu and bank purse are independent disclosures that EACH
  // stopPropagation() their own toggle click. That blocked the OTHERS' document-level
  // outside-click-close handlers — so opening the table menu while the audio menu was
  // open left the audio menu STUCK OPEN, overlapping the topbar and eating clicks
  // ("once expanded it never collapses; the table menu won't open; buttons disappear").
  // Now opening any one popover first CLOSES the other two — only one is ever open —
  // and every close resets BOTH `.is-open` AND `aria-expanded` (VoiceOver was hearing
  // "expanded" forever because aria-expanded lingered on the button after the class cleared).
  const closeTopbarPopovers = (except) => {
    if (except !== 'audio') { const a = $('#audioMenu'), b = $('#muteBtn'); if (a) a.classList.remove('is-open'); if (b) b.setAttribute('aria-expanded', 'false'); }
    if (except !== 'table') { const t = $('#topbarMenu'), tt = $('#topbarMenuToggle'); if (t) t.classList.remove('is-open'); if (tt) tt.setAttribute('aria-expanded', 'false'); }
    if (except !== 'bank')  { const p = $('#mePurse'); if (p) { p.classList.remove('is-open'); p.setAttribute('aria-expanded', 'false'); } }
  };
  // Touch / keyboard: tap anywhere on the wrapper (including the
  // speaker icon) to reveal the menu. Outside click closes it.
  const audioMenu = $('#audioMenu');
  if (audioMenu) {
    const audioBtn = $('#muteBtn');
    // Proper disclosure semantics for screen readers: the 🔊 button reports
    // aria-expanded, opening MOVES FOCUS into the panel (so a SR user is
    // "inside" the dropdown), and Escape closes it + returns focus to the button.
    const setAudioOpen = (open) => {
      if (open) closeTopbarPopovers('audio');   // close the table menu / bank first — only one popover open at a time
      audioMenu.classList.toggle('is-open', open);
      if (audioBtn) audioBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
      if (open) { const f = audioMenuPop && audioMenuPop.querySelector('input, a, button, select'); if (f) f.focus(); }
    };
    (audioBtn || audioMenu).addEventListener('click', (e) => {
      e.stopPropagation();
      setAudioOpen(!audioMenu.classList.contains('is-open'));
    });
    audioMenu.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && audioMenu.classList.contains('is-open')) {
        e.stopPropagation(); setAudioOpen(false); if (audioBtn) audioBtn.focus();
      }
    });
    document.addEventListener('click', (e) => {
      if (audioMenu.contains(e.target)) return;
      setAudioOpen(false);
    });
  }

  // ===== Help modal — consolidates the side-panel content. Always
  //       available from the topbar "?" button; auto-discoverable on
  //       mobile where the side panels are hidden. =====
  $('#helpBtn').addEventListener('click', () => {
    const m = $('#helpModal'); if (m) m.hidden = false;
  });
  document.addEventListener('click', (e) => {
    if (e.target.closest('[data-close-help]')) {
      const m = $('#helpModal'); if (m) m.hidden = true;
    }
  });

  // ===== Topbar overflow menu (mobile) — hamburger toggles the
  //       management-button row that's collapsed into a dropdown on
  //       narrow viewports. Desktop CSS keeps the row inline and
  //       hides the toggle, so these handlers are inert there. =====
  const topbarMenu       = $('#topbarMenu');
  const topbarMenuToggle = $('#topbarMenuToggle');
  if (topbarMenu && topbarMenuToggle) {
    const closeMenu = () => {
      topbarMenu.classList.remove('is-open');
      topbarMenuToggle.setAttribute('aria-expanded', 'false');
    };
    topbarMenuToggle.addEventListener('click', (e) => {
      e.stopPropagation();
      const open = !topbarMenu.classList.contains('is-open');
      if (open) closeTopbarPopovers('table');   // close the audio menu / bank first (they no longer block each other)
      topbarMenu.classList.toggle('is-open', open);
      topbarMenuToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
    // Tap a menu item → close the menu. Use capture so the close runs
    // before the item's own handler (which often opens a modal that
    // would otherwise be hidden underneath the still-open menu).
    topbarMenu.addEventListener('click', (e) => {
      if (e.target.closest('button')) closeMenu();
    });
    // ── Credits (v3.37.180, Tobias: 'ensure that poker includes Josh Morrison as co-developer'). A toast for
    //    sighted players; spoken in blind mode. Same text as the README and the version header.
    const CREDITS = "Folken Poker — created and designed by Tobias Merriman; co-developed with Josh Morrison, whose testing, reports, questions and ideas shaped the dungeon, the bots and the whole play-by-ear layer; engineering by Claude Code (Anthropic).";
    const creditsBtn = $('#creditsBtn');
    if (creditsBtn) creditsBtn.addEventListener('click', () => { try { toast(CREDITS); } catch (_) {} try { if (window.BlindMode?.isOn?.()) window.BlindMode.speak(CREDITS, 'urgent'); } catch (_) {} });
    // Tap outside the menu (and not the toggle) → close.
    document.addEventListener('click', (e) => {
      if (topbarMenu.contains(e.target) || topbarMenuToggle.contains(e.target)) return;
      if (topbarMenu.classList.contains('is-open')) closeMenu();
    });
    // Escape closes it for keyboard users.
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && topbarMenu.classList.contains('is-open')) closeMenu();
    });

    // ── Abadar bank purse (#mePurse) — keyboard/VoiceOver access (Josh 2026-07-05).
    // The debt + pay-down popover was revealed ONLY on :hover, so a blind player
    // could focus the chips badge and hear the balance, then get STRANDED (the
    // popover never opened, so he couldn't see or pay his debt). Wire it as a
    // proper click / Enter disclosure — `.is-open` already reveals the popover
    // (the same class the touch path uses); move focus into it on open.
    const mePurse = $('#mePurse'), mePursePop = $('#mePursePop');
    if (mePurse) {
      mePurse.setAttribute('role', 'button');
      mePurse.setAttribute('aria-haspopup', 'dialog');
      mePurse.setAttribute('aria-expanded', 'false');
      const setPurse = (o) => {
        if (o) closeTopbarPopovers('bank');   // close the audio / table menus first
        mePurse.classList.toggle('is-open', o);
        mePurse.setAttribute('aria-expanded', o ? 'true' : 'false');
        if (o && mePursePop) { const f = mePursePop.querySelector('button, a, [tabindex]'); if (f) f.focus(); }
      };
      mePurse.addEventListener('click', (e) => { e.stopPropagation(); setPurse(!mePurse.classList.contains('is-open')); });
      mePurse.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setPurse(!mePurse.classList.contains('is-open')); }
        else if (e.key === 'Escape' && mePurse.classList.contains('is-open')) { setPurse(false); mePurse.focus(); }
      });
      document.addEventListener('click', (e) => { if (!mePurse.contains(e.target) && mePurse.classList.contains('is-open')) setPurse(false); });
    }

    // ── Blind-mode toggle living inside this options menu — a tap-friendly
    //    equivalent of the backtick keyboard shortcut, so phone/tablet users
    //    (who have no backtick key) can engage spoken play-by-play. ──
    const blindBtn = $('#blindModeBtn');
    if (blindBtn) {
      const syncBlindBtn = () => {
        const on = !!(window.BlindMode && window.BlindMode.isOn && window.BlindMode.isOn());
        blindBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
        blindBtn.classList.toggle('is-active', on);
        blindBtn.textContent = on ? '👂 Blind Mode: On' : '👂 Blind Mode';
      };
      blindBtn.addEventListener('click', () => {
        if (window.BlindMode && window.BlindMode.toggle) window.BlindMode.toggle();
        syncBlindBtn();
      });
      // Re-sync the label each time the menu opens, so it stays honest even if
      // blind mode was toggled elsewhere (backtick key, voice command).
      topbarMenuToggle.addEventListener('click', syncBlindBtn);
      syncBlindBtn();
    }
  }

  let _chatIdleTimer = null;   // drifts the chat back to newest after the reader idles
  let _chatStuck = true;       // sticky-to-bottom; only a deliberate scroll-up clears it
  // The audio-settings menu (#audioMenu) is a SINGLE shared element. We move it
  // into the dungeon header while delving and back to the poker topbar otherwise,
  // so both screens get the identical control with one set of handlers (no
  // duplicate IDs). Only one screen is visible at a time, so one menu suffices.
  let _audioHome = null;
  function placeAudioMenu(name) {
    const am = $('#audioMenu'); if (!am) return;
    if (!_audioHome) _audioHome = am.parentNode;   // its table-topbar home (captured before any move)
    const slot = name === 'dungeon' ? $('#dungeonAudioSlot') : _audioHome;
    if (slot && am.parentNode !== slot) { slot.appendChild(am); am.classList.remove('is-open'); const mb = $('#muteBtn'); if (mb) mb.setAttribute('aria-expanded', 'false'); }   // reset aria too — else VoiceOver hears "expanded" forever after a screen change (Josh)
  }
  function setScreen(name) {
    document.body.dataset.screen = name;
    placeAudioMenu(name);
    // Landing on the table (incl. returning from the dungeon) → snap chat to newest.
    if (name === 'table') requestAnimationFrame(scrollChatToBottom);
  }
  function toast(msg, isError = false) {
    const t = $('#toast');
    t.textContent = msg;
    t.classList.toggle('is-error', !!isError);
    t.hidden = false;
    clearTimeout(toast._t);
    toast._t = setTimeout(() => { t.hidden = true; }, 3000);
  }
  // In-app confirmation dialog. Used instead of native confirm() — confirm()
  // blocks the JS thread and is NOT narrated by BlindMode (Josh would get a
  // silent, invisible-to-TTS popup). Reuses the .modal CSS. Returns a Promise
  // resolving true (confirmed) / false (cancelled). Backdrop / Escape / Cancel →
  // false; focus defaults to Cancel (the safe choice for destructive actions).
  function confirmDialog({ title = 'Are you sure?', body = '', confirmLabel = 'Confirm', cancelLabel = 'Cancel', danger = false } = {}) {
    return new Promise((resolve) => {
      let el = $('#confirmDialog');
      if (!el) {
        el = document.createElement('div');
        el.id = 'confirmDialog';
        el.className = 'modal';
        el.setAttribute('role', 'dialog');
        el.setAttribute('aria-modal', 'true');
        el.setAttribute('aria-labelledby', 'confirmDialogTitle');
        el.innerHTML =
          '<div class="modal__backdrop"></div>' +
          '<div class="modal__panel">' +
            '<h2 class="modal__title" id="confirmDialogTitle"></h2>' +
            '<p class="modal__body" id="confirmDialogBody"></p>' +
            '<div class="modal__actions">' +
              '<button class="btn btn--ghost" id="confirmDialogNo"></button>' +
              '<button class="btn" id="confirmDialogYes"></button>' +
            '</div>' +
          '</div>';
        document.body.appendChild(el);
      }
      const yes = $('#confirmDialogYes'), no = $('#confirmDialogNo'), backdrop = el.querySelector('.modal__backdrop');
      const bodyEl = $('#confirmDialogBody');
      $('#confirmDialogTitle').textContent = title;
      bodyEl.textContent = body; bodyEl.hidden = !body;
      yes.textContent = confirmLabel; no.textContent = cancelLabel;
      yes.className = 'btn ' + (danger ? 'btn--danger' : 'btn--primary');
      el.hidden = false;
      if (window.BlindMode?.isOn?.()) window.BlindMode.speak(`${title} ${body} ${confirmLabel}, or ${cancelLabel}.`, 'urgent');
      const close = (val) => {
        el.hidden = true;
        yes.onclick = no.onclick = backdrop.onclick = null;
        document.removeEventListener('keydown', onKey, true);
        resolve(val);
      };
      const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(false); } };
      yes.onclick = () => close(true);
      no.onclick = () => close(false);
      backdrop.onclick = () => close(false);
      document.addEventListener('keydown', onKey, true);
      setTimeout(() => no.focus(), 0);   // safe default for keyboard / screen-reader users
    });
  }

  const socket = io({ autoConnect: false });
  socket.on('connect_error', () => toast('Connection lost — the server is rebooting for an update. Reconnecting…', true));   // 'xhr poll error' meant nothing to anyone (Tobias 2026-07-04)

  socket.on('roster', ({ players, defaultStack }) => {
    state.roster = players || [];
    state.defaultStack = defaultStack || state.defaultStack;
    if (state.me) {
      const fresh = state.roster.find(p => p.player_id === state.me.player_id);
      if (fresh) { state.me = fresh; paintMe(); }
    }
    if (document.body.dataset.screen === 'roster') renderRoster();
    if (document.body.dataset.screen === 'confirm') renderConfirm();
    // The right-side sidebar leaderboard updates whenever the roster
    // changes (chip totals, gear purchases, bot wins, etc.).
    renderSidebarLeaderboard();
    // Left sidebar bank reflects my own gear + chips after roster
    // events (which fire on hand completion, gear purchases, etc.).
    renderSidebarBank();
  });

  socket.on('table:state', (st) => {
    state.table = st;
    // Remember the AI personalities seated alongside me — this browser's human —
    // for the poker bot-picker's "↻ Last party" button (seating bots is free).
    try {
      const meId = state.me?.player_id;
      const seats = st.seats || [];
      const myId = (s) => s.playerId || s.player_id;
      if (meId && seats.some(s => s && s.occupied && !s.isBot && myId(s) === meId)) {
        const bots = seats.filter(s => s && s.occupied && s.isBot && myId(s)).map(myId);
        if (bots.length) localStorage.setItem('fp_lastPokerParty', JSON.stringify(bots));
      }
    } catch (_) {}
    if (!st.hand) {
      state.myHole = null;
    } else if (state.me && st.hand.state !== 'COMPLETE') {
      // Defensive: if I'm a participant in this hand but I don't have my
      // hole cards locally yet, ask the server to re-send them. Handles any
      // edge case where the deal-time emit raced a reconnect.
      const meInHand = st.hand.players?.find(p => p.playerId === state.me.player_id);
      if (meInHand && !state.myHole) {
        socket.emit('table:requestHole', null, () => {});
      }
    }
    if (document.body.dataset.screen === 'table') {
      _inDungeon = false;   // you're looking at the table → not in the dungeon (self-heal any stale flag)
      renderTable();
      // Keep topbar / sit-out button label in sync with seat state.
      if (state.me) paintMe();
    } else if (_inDungeon) {
      // Down in the dungeon: don't render the felt, but still fire the poker
      // SFX so they drift down muffled (playFromPool damps them to 0.3×).
      maybePlayCardSounds(st.hand);
    }
    // Forward to blind-mode for TTS narration of state deltas. Module
    // no-ops when mode is off, so this is safe to call unconditionally.
    window.BlindMode?.onState?.(st);
  });

  socket.on('table:hole', ({ playerId, hole }) => {
    if (state.me && playerId === state.me.player_id) {
      state.myHole = hole;
      if (document.body.dataset.screen === 'table') renderTable();
      // Speak my hole cards (only to me — the emit is private already).
      window.BlindMode?.onHole?.(hole);
    }
  });

  // ===== 🗡️ Dungeon side-game =====
  let _dungeonSel = [];        // selected enemy uids (combat targeting)
  let _dungeonAllySel = null;  // selected ALLY playerId (buff / dispel targeting — click a party card)
  let _dungeonSoundSeen = 0;   // highest dungeon-log id whose sound we've played
  let _iFellInDungeon = false;  // my hero is dead-but-present (spectating, awaiting revive)
  let _recruitOpen = false;    // dungeon "Recruit AI ▾" dropdown open/closed
  let _recruitFocus = null;    // VO focus pin: {kind:'card',id,idx} or {kind:'bar'} — set by a recruit click, consumed by the next panel rebuild (v3.37.63, same fix as the loot bank)
  let _spellbookOpen = false;  // caster "📖 Spellbook ▾" dropdown open/closed
  let _blindHelp = false;      // blind "learn mode" (?): keys are SPOKEN, not fired
  let _raiseMenu = null;       // blind poker: R opened the raise menu — {minTo, halfTo, potTo, cap}; numbers 1-4 pick a bet
  let _cardReader = false;     // blind poker: 0 toggled card-reader mode — numbers read single cards instead of seats
  let _dunCancelArm = 0;       // blind dungeon: timestamp of an armed "." cancel-run confirm
  let _dunTarget = null;       // blind dungeon: pending action awaiting an enemy pick ({kind, slot, label})
  let _dunEnemyMode = false;   // blind dungeon: "inspect enemies" browse mode (E toggles; Tab cycles)
  let _dunEnemyIdx = -1;       // current enemy index while inspecting
  let _dunQueuedAttack = null; // blind dungeon: enemy uid chosen (Return in E-mode) to attack when your turn comes
  let _dunPrevMyTurn = false;  // edge-detect the start of the blind player's dungeon turn
  let _dunSbMode = false;      // blind dungeon: spellbook open (numbers pick a spell LEVEL, Tab cycles spells)
  let _dunImbuedMode = false;  // blind dungeon: magus Imbued Shots submenu open (numbers fire a shot) — Josh's Reese layout
  let _dunManeuvers = false;   // blind dungeon: Combat Maneuvers submenu open (v3.37.138, Josh's stable-pad design)
  let _dunMvIdx = -1;          // Tab/arrow cursor inside the maneuvers submenu
  let _dunRacial = false;      // blind dungeon: Racial Abilities submenu open (v3.37.165)
  let _dunRcIdx = -1;
  let _dunMmMenu = null;       // blind dungeon: metamagic toggle menu open ([{key,name,adj,on}] or null) — numbers toggle
  let _sbpOpen = false;        // caster "🧠 Prepare ▾" spell-LOADOUT picker popover open/closed (sighted)
  let _sbpModel = null;        // fetched loadout model { spont, pool, caps, prepared|known } — shared by sighted panel + blind S menu
  let _dunSbp = null;          // blind dungeon: prepare-spells menu open — { lvl: null|number } (S opens; number picks a level, then toggles; 0 back; Escape closes)
  let _dmpOpen = false;        // "⛪ Domains ▾" DOMAIN picker popover open/closed (sighted, Domains Phase C)
  let _dmpModel = null;        // fetched domain model { max, picks, domains } — shared by the sighted panel + blind V menu
  let _dunDmp = false;         // blind dungeon: domain menu open (V opens; 1-9 toggles, Tab cycles + Enter toggles, Escape closes)
  let _dunVsp = false, _dunVspIdx = -1;   // v3.37.184: blind dungeon — the V menu of domain / bloodline spells (numbers cast, Tab browses, Enter casts)
  let _sbApartSaid = false;   // v3.37.184: the Spellbook says once per page load that those spells moved to V
  let _dunDmpIdx = -1;         // Tab cursor within the domain menu (the catalog outgrew the number row — 11 domains)
  let _padOpen = false;        // "🎛 My Pad ▾" numpad-manager popover open/closed (sighted, v3.37.93)
  let _padMgrModel = null;     // fetched pad model { abilities:[{key,name,icon,desc,hidden}], shown } — shared by the sighted panel + blind N menu
  let _dunPad = false;         // blind dungeon: numpad manager open — SLOT view (N opens; Tab steps keys 1-9, a digit/Enter opens that key's assignment menu, Escape closes) — PAD MAP v2, v3.37.95
  let _dunPadIdx = -1;         // Tab cursor within the slot view (0-8)
  let _dunPadAssign = null;    // assignment submenu for one key — { slot: 1-9, idx } (digits/Tab+Enter pick the action, Escape backs out)
  let _dunProg = null;         // blind dungeon: class-progression reference open — the fetched { level, cls, next } (X opens; 1-9 speak later levels; Escape closes)
  let _dactArm = { act: null, ts: 0 };   // blind-mode two-tap confirm for run-ending buttons (leave/bail/cancel) — guards a stray VoiceOver Enter from nuking the run (Josh, brave-walnut)
  let _dunAllyPick = null;     // blind dungeon: an ally-targeted spell awaiting an ALLY choice — {slot,label,allies:[playerId]} (numbers pick, Return = smart auto)
  let _dunDispelPick = null;   // blind dungeon: Dispel Magic awaiting a target — {slot,label,targets:[{kind:'ally'|'foe',id,name}]} (numbers pick, Return = smart auto)
  let _dunModePick = null;     // blind dungeon: Channel awaiting a mode — {slot,label} (1 = heal/defensive, 2 = sear/offensive, Return = auto)
  // Full-art PORTRAITS (paired from each token's Foundry source) used as the
  // background of hero/villain cards. The manifest lists which basenames have a
  // portrait; tokens without one keep the plain card background.
  let _portraitSet = null;
  (function loadPortraits() {
    fetch('/portraits/manifest.json', { cache: 'no-cache' })   // revalidate — new enemies pair portraits often (was force-cache, which hid them)
      .then(r => (r.ok ? r.json() : []))
      .then(arr => { _portraitSet = new Set(Array.isArray(arr) ? arr : []); if (state.dungeon) renderDungeon(); })
      .catch(() => { _portraitSet = new Set(); });
  })();
  // Token path / avatar id → its portrait URL, or null when none was paired.
  function portraitFor(pathOrId) {
    if (!_portraitSet || !pathOrId || typeof pathOrId !== 'string') return null;
    const mm = pathOrId.match(/([^/]+?)(?:\.\w+)?$/);
    const base = mm && mm[1];
    return (base && _portraitSet.has(base)) ? `/portraits/${base}.webp` : null;
  }
  // Inline style for a card whose backdrop is a full-art portrait — a dark
  // gradient over the cover keeps the name/HP/AC text legible on any art.
  // Per-portrait framing nudges (Tobias 2026-07-04): a bigger Y% slides the
  // visible crop band DOWN the source image, so the face sits HIGHER on the
  // card. Keyed by token filename substring; unlisted art keeps 'center top'.
  const PORTRAIT_FRAME = {
    'rhyarca-jillyr': 'center 22%',   // crown filled the card — face was below the fold (image also padded server-side to zoom out)
    'elfrip':         'center 28%',   // goblin sat too low
    'chief':          'center 14%',   // Tobis — slightly too low
  };
  function portraitBg(url) {
    // Lighter scrim so the portrait shows through (was .60→.84, which crushed dark
    // art like the vampires). Stays darker toward the BOTTOM, where the name/HP
    // text sits, so legibility holds (text also carries its own shadow).
    if (!url) return '';
    const fk = Object.keys(PORTRAIT_FRAME).find(k => url.includes(k));
    const pos = fk ? PORTRAIT_FRAME[fk] : 'center top';
    return `;background-image:linear-gradient(rgba(8,10,8,.20),rgba(8,10,8,.40) 55%,rgba(8,10,8,.78)),url('${escapeAttr(url)}');background-size:cover;background-position:${pos}`;
  }
  let _dunSbLevel = null;      // blind spellbook: currently-chosen spell level
  let _dunSbIdx = -1;          // blind spellbook: current spell index within the chosen level (Tab cycles)
  let _dunSessionMode = false; // blind dungeon: Esc "session menu" open (Tab cycles spectate/leave/cancel)
  let _dunSessionIdx = 0;      // blind session menu: current item index
  let _dunLootClaiming = 0;    // blind dungeon: timestamp throttle so won loot is auto-claimed without spamming
  let _spectating = false;     // watching the dungeon (not a combatant) — heckle-only

  // Per-clip loudness trim (v3.37.79) — some source clips are baked much hotter than
  // others (the Tarkov gun samples especially), so they'd bury the quieter hits and the
  // narration. A light normalization pass: scale the flat combat volume per clip. Tune by
  // ear; anything not listed plays at 1.0. (Josh: "some SFX get lost in the shuffle.")
  const _SFX_GAIN = {
    '/audio/tarkov_mp153_shotgun.mp3': 0.6, '/audio/tarkov_revolver_357_shot.mp3': 0.68,
    '/audio/tarkov_sr25_silenced_3shot_burst.mp3': 0.7, '/audio/rovadra_dragonrifle.mp3': 0.7,
    '/audio/rifle_sv98.mp3': 0.72, '/audio/rifle_longue_carabine.mp3': 0.8,
    '/audio/spell_hellfire.mp3': 0.85, '/audio/wolf_bite_big.mp3': 0.9,
    '/audio/bone_slam.mp3': 1.15, '/audio/metal_clank.mp3': 1.2,   // quieter clips — lift them
  };
  // ±10% pitch/speed jitter applies ONLY to WEAPON-IMPACT clips (v3.37.80, Tobias:
  // "don't alter the pitch of spell noises, they are distinct enough. just weapon
  // attacks."). These are the archetype hit pools + generic melee whiff/flesh that
  // REPEAT blow after blow, so a stream of hits reads as many blows, not one clip on
  // a loop. Spells are one-offs and already distinct — they play at true pitch. Named
  // signature/gun sounds also pass through unaltered.
  const _JITTER_SND = /\/audio\/(sword_hit|sword_slash|sword_slice|sword_smack|fight_flesh|fight_whiff|whiff_dagger|wolf_bite|bear_growl_hit|bone_slam|zombie_growl|metal_clank|enemy_caimon_bite|mjolnir_short_hitd)/;
  function playDungeonSound(url, vol) {
    if (!url || !combatSoundEnabled(url)) return;   // honors the combat-sound toggles
    try {
      const a = new Audio(url);
      const v = Math.max(0, Math.min(1, vol * (_SFX_GAIN[url] || 1)));
      a.volume = v;
      // ±10% speed+pitch jitter (Tobias) — WEAPON impacts only (see _JITTER_SND). Even
      // the SAME clip sounds a little different every time, so a stream of hits in a big
      // fight reads as many blows, not a loop. preservesPitch=false makes playbackRate
      // shift PITCH too (default keeps pitch fixed). Spells keep their true pitch.
      if (_JITTER_SND.test(url)) {
        try { a.preservesPitch = false; a.mozPreservesPitch = false; a.webkitPreservesPitch = false; } catch (_) {}
        a.playbackRate = 0.9 + Math.random() * 0.2;
      }
      a.play().catch(() => {});
      // Long clips (the music-flavored spell sounds — ABBA's Haste, the Hetfield
      // bolt, ghosts n stuff…) start FADING at 4s and are silent by 5s. Short
      // weapon/spell hits end on their own long before the fade ever fires.
      setTimeout(() => {
        if (a.paused || a.ended) return;
        const t0 = Date.now();
        const iv = setInterval(() => {
          const k = 1 - (Date.now() - t0) / 1000;   // 1 → 0 across one second
          if (k <= 0 || a.ended) { clearInterval(iv); try { a.pause(); } catch (_) {} }
          else a.volume = v * k;
        }, 50);
      }, 4000);
    } catch (_) {}
  }
  function enterDungeon() {
    socket.emit('dungeon:enter', null, (resp) => {
      if (!resp?.ok) { toast(resp?.error || 'Could not enter the dungeon.', true); return; }
      _inDungeon = true; _spectating = false; _dungeonSel = []; _dungeonSoundSeen = 0; _iFellInDungeon = false;
      state.dungeon = resp.state || null;
      setScreen('dungeon');
      renderDungeon();
    });
  }
  // Spectate the run — watch + heckle without leaving your seat or fighting.
  function spectateDungeon() {
    socket.emit('dungeon:spectate', null, (resp) => {
      if (!resp?.ok) { toast(resp?.error || 'Nobody is in the dungeon right now.', true); return; }
      _inDungeon = true; _spectating = true; _dungeonSel = []; _dungeonSoundSeen = 0;
      state.dungeon = resp.state || null;
      setScreen('dungeon');
      renderDungeon();
    });
  }
  // Telegraph my current target to the rest of the party — the server rebroadcasts
  // it as d.targeting and everyone sees a colored 🎯 aim ring on that monster.
  // Covers the sighted click-select AND the blind E-mode lock (deduped here).
  let _lastAim = null;
  function emitAim(uid) {
    const u = (typeof uid === 'string' && uid) ? uid : null;
    if (u === _lastAim) return;
    _lastAim = u;
    socket.emit('dungeon:target', { uid: u });
  }
  // App VERSION badge — the topbar brand shows "Folken Poker v3.1.0" (semver from
  // /api/version; see backend src/version.js and the living-docs mandate). Fails
  // silent on old backends that lack the route.
  // ── STALE-TAB DETECTOR (v3.37.113) ──────────────────────────────────────────
  // Josh's SPA tab lives for DAYS without a page load, so deployed client fixes
  // never reach him until a hard refresh he only does when a patch note says so
  // ("still cannot cast per lvl spells" — his presses produced ZERO server
  // traffic because his tab still ran the pre-fix bundle). CLIENT_BUILD is this
  // bundle's baked stamp; the server reports which bundle it SHIPPED. On
  // mismatch: toast + SPOKEN nag ("press Command Option R"), repeated every ten
  // minutes while stale — a blind player must never miss it.
  const CLIENT_BUILD = 33889;
  let _staleNaggedAt = 0;
  const _checkVersion = () => fetch('/api/version').then(r => r.json()).then(v => {
    if (!v || !v.version) return;
    document.querySelectorAll('.topbar__brand').forEach(el => {
      if (!el.querySelector('.topbar__ver')) el.insertAdjacentHTML('beforeend', ` <span class="topbar__ver" style="font-size:.62em;opacity:.55;font-weight:400" title="App version — see src/version.js">v${String(v.version).replace(/[^0-9a-z.\-]/gi, '')}</span>`);
    });
    // Hand the build to blind mode so it can announce it ONCE at startup (Josh has no
    // way to SEE the badge; this is the reliable trigger since the fetch usually
    // resolves after blind mode has already restored on cold load).
    try { window.BlindMode?.setBuild?.(v.version); } catch (_) {}
    if (v.clientBuild && v.clientBuild !== CLIENT_BUILD && Date.now() - _staleNaggedAt > 10 * 60 * 1000) {
      _staleNaggedAt = Date.now();
      toast('🔄 A new game version is live — press Command Option R (or Ctrl F5) to load it. Some fixes will not work until you do.', true);
      try { if (window.BlindMode?.isOn?.()) window.BlindMode.speak('A new game version is live. Press Command Option R to load it. Some fixes will not work until you refresh.', 'event'); } catch (_) {}
    }
  }).catch(() => {});
  _checkVersion();
  setInterval(_checkVersion, 5 * 60 * 1000);   // a live tab re-checks every 5 minutes — deploys announce themselves
  // SPELL-LOADOUT picker I/O ('loadout' action). No payload → fetch the model;
  // { toggle: key } → flip that spell and get the updated model back. Errors
  // toast + speak (slot caps: "level 3 is full…"); success stores the model,
  // calls `spoken(model)` for the blind menu's announcement, and re-renders.
  let _sbpRuleSaid = false;   // v3.37.183: the K menu explains the prepared-caster rule in full once per page load, briefly after
  function sbpickSend(payload, spoken) {
    socket.emit('dungeon:action', { kind: 'loadout', ...(payload || {}) }, (resp) => {
      if (resp && resp.ok === false) {
        if (resp.error) {
          toast(resp.error, true);
          try { if (window.BlindMode?.isOn?.()) window.BlindMode.speak(resp.error, 'urgent'); } catch (_) {}
        }
        return;
      }
      if (resp && resp.ok) {
        _sbpModel = resp;
        try { if (spoken) spoken(resp); } catch (_) {}
        if (document.body.dataset.screen === 'dungeon') _sbpKeepScroll(renderDungeon);
      }
    });
  }
  // Re-render WITHOUT the scroll jump: innerHTML-rebuilding the action panel
  // destroys the focused toggle button and zeroes the popover's scroll, which
  // yanked the view to the top on every click (Tobias). Capture the page +
  // panel scroll, re-render, restore both.
  function _sbpKeepScroll(rerender) {
    const sc = document.querySelector('.dungeon__sbp-wrap .dungeon__sb-scroll');
    const panelY = sc ? sc.scrollTop : 0;
    const pageX = window.scrollX, pageY = window.scrollY;
    rerender();
    const sc2 = document.querySelector('.dungeon__sbp-wrap .dungeon__sb-scroll');
    if (sc2) sc2.scrollTop = panelY;
    window.scrollTo(pageX, pageY);
  }
  // Sighted "🧠 Prepare ▾" popover: choose which spells are PREPARED (per level,
  // capped by your slots) or KNOWN (spontaneous). Reuses the Spellbook popover's
  // CSS; its own wrap class keeps its open state independent of the viewer.
  // Changes save instantly and land at the NEXT DOOR. Blind players: the S key.
  function _sbpickHtml() {
    let body;
    if (!_sbpModel) body = `<div class="dungeon__sb-head">Loading your spell list…</div>`;
    else {
      const mdl = _sbpModel;
      const byLvl = {};
      for (const s of (mdl.pool || [])) (byLvl[s.slvl] = byLvl[s.slvl] || []).push(s);
      for (const L of Object.keys(byLvl)) byLvl[L].sort((a, b) => String(a.name).localeCompare(String(b.name)));   // alphabetical, matching the blind menu's numbering
      const lvls = Object.keys(byLvl).map(Number).sort((a, b) => a - b);
      const picked = (s) => mdl.spont ? (mdl.known || []).includes(s.key) : (((mdl.prepared || {})[s.slvl]) || []).includes(s.key);
      body = `<div class="dungeon__sb-head">${mdl.spont ? 'Spells KNOWN — each level has a limit; forget one to learn another' : 'Prepared spells — a level\'s number is its castings per room AND the most different spells you may prepare there; any prepared spell can use any casting'} · ready at once between fights; mid-fight it lands at the next door</div>` +
        (((mdl.bloodSpells || []).length) ? `<div class="dungeon__sb-head">🩸 Bloodline spells — always known, they use none of your picks: ${mdl.bloodSpells.map(b => escapeText(b.name)).join(', ')}</div>` : '') +   // v3.37.181
        (((!mdl.spont && (mdl.domainSpells || []).length)) ? `<div class="dungeon__sb-head">⛪ Domain spells — always ready, they need no prepared slot: ${mdl.domainSpells.map(d => escapeText(d.name)).join(', ')}</div>` : '') +   // v3.37.183
        `<div class="dungeon__sb-scroll">` + lvls.map(L => {
          const cnt = byLvl[L].filter(picked).length;
          const cap = (mdl.caps && mdl.caps[L] != null) ? (mdl.caps[L] | 0) : null;   // v3.37.164: spontaneous casters have a spells-KNOWN cap too
          // ICON-ONLY toggles (Tobias: full-width name buttons wasted space) — the
          // spell's name lives in the hover tooltip + aria-label; lit = in the loadout.
          // The popover lays children out as a stretched column, so each level's
          // icons sit in their own flex-wrap ROW and the buttons size to the icon.
          return `<div class="dungeon__sb-head">Level ${L} — ${cnt}${cap != null ? ` of ${cap} ${mdl.spont ? 'known' : `prepared · ${cap} castings a room`}` : ' known'}</div>` +
            `<div style="display:flex;flex-wrap:wrap;gap:4px;justify-content:center">` +
            byLvl[L].map(s =>
              `<button class="btn ${picked(s) ? 'btn--primary' : 'btn--ghost'} btn--sm" style="flex:0 0 auto;width:auto;min-width:0;padding:4px 9px;font-size:1.15em" data-dact="sbpick" data-sbkey="${escapeAttr(s.key)}" aria-pressed="${picked(s)}" aria-label="${escapeAttr(s.name)}${picked(s) ? ' — in your loadout' : ''}" title="${escapeAttr(s.name)} — ${picked(s) ? 'remove from' : 'add to'} your loadout (ready at once between fights; mid-fight, at the next door)">${s.icon || '✨'}</button>`
            ).join('') + `</div>`;
        }).join('') + `</div>`;
    }
    return `<span class="dungeon__sb-wrap dungeon__sbp-wrap">` +
      `<button type="button" class="btn ${_sbpOpen ? 'btn--primary' : 'btn--ghost'}" data-sbp-toggle aria-expanded="${_sbpOpen}" title="Choose which spells you have prepared or known — changes are ready at once between fights, or at the next door mid-fight (blind: K key)">🧠 Prepare ▾</button>` +
      `<div class="dungeon__spellbook ${_sbpOpen ? 'is-open' : ''}">${body}</div>` +
    `</span>`;
  }
  // DOMAIN picker I/O ('domains' action, Domains Phase C). Mirrors sbpickSend:
  // no payload → fetch the model; { toggle: key } → flip a domain (server
  // enforces the cleric-2/inquisitor-1 cap and speaks refusals). Changes save
  // instantly and land at the NEXT ROOM (_domainSetup re-reads at the door).
  function dmpickSend(payload, spoken) {
    socket.emit('dungeon:action', { kind: 'domains', ...(payload || {}) }, (resp) => {
      if (resp && resp.ok === false) {
        if (resp.error) {
          toast(resp.error, true);
          try { if (window.BlindMode?.isOn?.()) window.BlindMode.speak(resp.error, 'urgent'); } catch (_) {}
        }
        return;
      }
      if (resp && resp.ok) {
        _dmpModel = resp;
        try { if (spoken) spoken(resp); } catch (_) {}
        if (document.body.dataset.screen === 'dungeon') _sbpKeepScroll(renderDungeon);
      }
    });
  }
  // Sighted "⛪ Domains ▾" popover (clerics pick 2, inquisitors 1). Reuses the
  // Spellbook popover CSS; name+icon tiles (only 8, so names fit); the blurb +
  // granted power live in the tooltip. Blind players: the V key.
  function _dmpickHtml() {
    let body;
    if (!_dmpModel) body = `<div class="dungeon__sb-head">Loading domains…</div>`;
    else {
      const mdl = _dmpModel;
      body = `<div class="dungeon__sb-head">Choose ${mdl.max} domain${mdl.max === 1 ? '' : 's'} — ${(mdl.picks || []).length} picked · powers land at the next room</div>` +
        `<div class="dungeon__sb-scroll"><div style="display:flex;flex-wrap:wrap;gap:4px;justify-content:center">` +
        (mdl.domains || []).map(d =>
          `<button class="btn ${d.picked ? 'btn--primary' : 'btn--ghost'} btn--sm" style="flex:0 0 auto;width:auto;min-width:0;padding:4px 9px" data-dact="dmpick" data-dmkey="${escapeAttr(d.key)}" aria-pressed="${d.picked}" title="${escapeAttr(d.name)}: ${escapeAttr(d.blurb || '')} Granted power: ${escapeAttr(d.power || '—')}. Click to ${d.picked ? 'drop' : 'pick'} — takes effect next room.">${d.icon || '⛪'} ${escapeText(d.name)}</button>`
        ).join('') + `</div></div>`;
    }
    return `<span class="dungeon__sb-wrap dungeon__dmp-wrap">` +
      `<button type="button" class="btn ${_dmpOpen ? 'btn--primary' : 'btn--ghost'}" data-dmp-toggle aria-expanded="${_dmpOpen}" title="Choose your divine domains — granted powers (and, for clerics, domain spells); changes land at the next room (blind: V key)">⛪ Domains ▾</button>` +
      `<div class="dungeon__spellbook ${_dmpOpen ? 'is-open' : ''}">${body}</div>` +
    `</span>`;
  }
  // NUMPAD MANAGER I/O ('padpick' action, v3.37.93 — Josh: "we only have 9 keys").
  // Mirrors dmpickSend: no payload → fetch the model; { toggle: key } → hide/show
  // an ability on YOUR pad. Unlike domains this lands IMMEDIATELY — the pad
  // renumbers on the spot (the server rebroadcasts). Forerunner of feat swapping.
  function padpickSend(payload, spoken) {
    socket.emit('dungeon:action', { kind: 'padpick', ...(payload || {}) }, (resp) => {
      if (resp && resp.ok === false) {
        if (resp.error) {
          toast(resp.error, true);
          try { if (window.BlindMode?.isOn?.()) window.BlindMode.speak(resp.error, 'urgent'); } catch (_) {}
        }
        return;
      }
      if (resp && resp.ok) {
        _padMgrModel = resp;
        try { if (spoken) spoken(resp); } catch (_) {}
        if (document.body.dataset.screen === 'dungeon') _sbpKeepScroll(renderDungeon);
      }
    });
  }
  // Sighted "🎛 My Pad ▾" popover: every ability as a tile — lit = on your pad,
  // dim = hidden. The tooltip TEACHES the ability (name + full effect text) per
  // the teach-as-you-go mandate; click flips it. Blind players: the N key.
  function _padMgrHtml() {
    let body;
    if (!_padMgrModel) body = `<div class="dungeon__sb-head">Loading your pad…</div>`;
    else {
      const mdl = _padMgrModel;
      // PAD MAP v2 (v3.37.95): per-key numpad assignments. Options beyond your
      // real kit (Spellbook/Imbued) are harmless — an assignment the character
      // can't honor simply auto-fills. '' = Auto (natural order).
      const _slotOpts = (cur) => {
        const opts = [['', 'Auto'], ['attack', '⚔ Attack'], ['spellbook', '📖 Spellbook (casters)'], ['imbued', '🏹 Imbued Shots (magus)'], ['none', '🚫 Nothing (dead key)']]
          .concat((mdl.abilities || []).filter(a => !a.hidden).map(a => [a.key, `${a.icon} ${a.name}`]));
        return opts.map(([v, l]) => `<option value="${escapeAttr(v)}"${v === cur ? ' selected' : ''}>${escapeText(l)}</option>`).join('');
      };
      const map = mdl.map || {};
      body = `<div class="dungeon__sb-head">Your action pad — ${mdl.shown} of ${(mdl.abilities || []).length} shown · click to hide/show (takes effect instantly; the blind numpad renumbers)</div>` +
        `<div class="dungeon__sb-scroll"><div style="display:flex;flex-wrap:wrap;gap:4px;justify-content:center">` +
        (mdl.abilities || []).map(a =>
          `<button class="btn ${a.hidden ? 'btn--ghost' : 'btn--primary'} btn--sm" style="flex:0 0 auto;width:auto;min-width:0;padding:4px 9px${a.hidden ? ';opacity:.55' : ''}" data-dact="padpick" data-padkey="${escapeAttr(a.key)}" aria-pressed="${!a.hidden}" title="${escapeAttr(a.name)}${a.desc ? ': ' + escapeAttr(a.desc) : ''} — click to ${a.hidden ? 'RESTORE to' : 'HIDE from'} your pad.">${a.icon} ${escapeText(a.name)}${a.hidden ? ' (hidden)' : ''}</button>`
        ).join('') + `</div>` +
        `<div class="dungeon__sb-head" style="margin-top:8px" title="Pin any action to a specific numpad key — Auto keeps the natural order; unpinned actions fill the remaining keys, so there are never gaps. Blind: the N key does the same by ear.">Numpad keys — pin an action to a key</div>` +
        `<div style="display:flex;flex-wrap:wrap;gap:4px;justify-content:center">` +
        [1, 2, 3, 4, 5, 6, 7, 8, 9].map(s =>
          `<label style="display:flex;align-items:center;gap:3px;font-size:.85em">${s}<select data-pad-slot="${s}" aria-label="Numpad key ${s} assignment">${_slotOpts(map[s] ?? map[String(s)] ?? '')}</select></label>`
        ).join('') + `</div></div>`;
    }
    return `<span class="dungeon__sb-wrap dungeon__pad-wrap">` +
      `<button type="button" class="btn ${_padOpen ? 'btn--primary' : 'btn--ghost'}" data-pad-toggle aria-expanded="${_padOpen}" title="Manage your action pad — hide abilities you don't use so the 9-key blind numpad fits your favorites; hidden ones can always be restored here (blind: N key)">🎛 My Pad ▾</button>` +
      `<div class="dungeon__spellbook ${_padOpen ? 'is-open' : ''}">${body}</div>` +
    `</span>`;
  }
  function dungeonAction(kind, payload) {
    if (payload && typeof payload.targetUid === 'string') emitAim(payload.targetUid);   // acting on a foe IS targeting it
    socket.emit('dungeon:action', { kind, ...(payload || {}) }, (resp) => {
      if (resp && resp.ok === false && resp.error) {
        toast(resp.error, true);
        // Blind mode: the refusal reason is SPOKEN ("Gabriel already has Bull's
        // Strength", "no level-3 slots left") — silence told Josh nothing.
        try { if (window.BlindMode?.isOn?.()) window.BlindMode.speak(resp.error, 'urgent'); } catch (_) {}
      }
      else if (resp && resp.queued) {
        // Off-turn act → the server PRE-LOADED it; it fires when the turn comes.
        toast(`⏳ ${resp.label} queued — fires the moment your turn begins (queue again to replace it)`);
        // Blind: E-mode attack locks announce themselves with the enemy's name,
        // so only speak the generic line for queued ABILITIES.
        try { if (kind !== 'attack' && window.BlindMode?.isOn?.()) window.BlindMode.speak(`${resp.label} queued — it fires when your turn comes.`, 'polite'); } catch (_) {}
      }
    });
  }
  // Bail out of the fight but keep watching — banks gold, drops to spectator,
  // stays on the dungeon screen. (_spectating is set first so the dungeon:exit
  // our own bail triggers won't bounce us back to the poker table.)
  function bailToSpectate() {
    _spectating = true; _dungeonSel = [];
    socket.emit('dungeon:bailWatch', null, (resp) => {
      if (!resp?.ok) { _spectating = false; toast(resp?.error || 'Could not bail.', true); renderDungeon(); return; }
      if (resp.state) state.dungeon = resp.state;
      toast('👁 Bailed out — you bank your gold and keep watching.');
      renderDungeon();
    });
  }
  function returnFromDungeon() {
    // Spectators never left their seat and aren't combatants — just drop out of
    // the dungeon room and go back to the table view (no bail, no re-seat).
    if (_spectating) {
      _spectating = false; _inDungeon = false;
      socket.emit('dungeon:leave', null, () => {});
      setScreen('table');
      return;
    }
    _inDungeon = false;
    socket.emit('dungeon:leave', null, () => {});      // banks gold if still active
    // fromDungeon: come back as a spectator without evicting an AI from its seat.
    socket.emit('table:join', { tableId: 'main', fromDungeon: true }, () => {});
    setScreen('table');
  }
  // Force-cancel the ENTIRE run for everyone (escape hatch for a stuck run).
  // The server bails out every delver — each banks their share — and ends the
  // run; our own dungeon:exit then surfaces us back to the table.
  function cancelDungeon() {
    socket.emit('dungeon:cancel', null, (resp) => {
      if (!resp?.ok) { toast(resp?.error || 'Could not cancel the dungeon.', true); return; }
      toast('🛑 Dungeon run cancelled — everyone heads back upstairs.');
    });
  }

  socket.on('dungeon:state', (st) => {
    state.dungeon = st;
    // Remember THIS BROWSER's last dungeon crew (i.e. the human behind whatever
    // persona is logged in — localStorage is per-human memory): the AI allies in
    // my current run feed the recruit panel's "↻ Last party" button.
    try {
      const meId = state.me?.player_id;
      if (meId && (st.party || []).some(p => p.playerId === meId && !p.left)) {
        const allies = (st.party || []).filter(p => p.isBot && !p.left).map(p => p.playerId).slice(0, 3);
        if (allies.length) localStorage.setItem('fp_lastDunParty', JSON.stringify(allies));
      }
    } catch (_) {}
    // Play the fresh log sounds (this client is IN the dungeon, so it hears
    // combat clearly — the table hears the muffled echo). Up to the first THREE
    // DISTINCT new sounds, staggered — the old "newest only" rule silently ATE a
    // spell's blast whenever the kill ended the room, because the victory/level-up
    // notes (with their own chime) landed after it in the same broadcast.
    if (st.log && st.log.length) {
      let maxT = _dungeonSoundSeen;
      const fresh = [];
      for (const e of st.log) {
        if (e.t > maxT) maxT = e.t;
        if (e.t > _dungeonSoundSeen && e.sound) fresh.push(e);   // log order: oldest first → the kill-shot plays before the fanfare
      }
      const seen = new Set();
      let i = 0;
      for (const e of fresh) {
        if (seen.has(e.sound)) continue;
        seen.add(e.sound);
        if (i < 3) { const snd = e.sound, delay = i * 350; setTimeout(() => playDungeonSound(snd, _combatVolume), delay); }
        i++;
      }
      _dungeonSoundSeen = maxT;
    }
    if (document.body.dataset.screen === 'dungeon') renderDungeon();
    // Fallen-but-present: my hero died yet the run continues. We are NO LONGER kicked
    // out — we stay and spectate, and a cleric/oracle may still revive us (Breath of
    // Life now, Resurrection at the end of the room). Announce the transitions so a
    // blind player knows what happened instead of going silent.
    try {
      const meId2 = state.me?.player_id;
      const mine = meId2 && (st.party || []).find(x => x.playerId === meId2);
      const fellNow = !!(mine && mine.dead && !mine.left);
      if (fellNow && !_iFellInDungeon) {
        _iFellInDungeon = true;
        toast('☠️ You have fallen. Your allies may yet revive you — keep watching.', true);
        window.BlindMode?.speak?.('You have fallen in the dungeon. You are now spectating. A cleric or oracle may still revive you with a Breath of Life, or raise you at the end of the room.', 'urgent');
      } else if (!fellNow && _iFellInDungeon && mine && !mine.left && mine.hp > 0) {
        _iFellInDungeon = false;
        toast('✨ You are back on your feet!');
        window.BlindMode?.speak?.('You have been revived and are back in the fight.', 'urgent');
      } else if (!mine) {
        _iFellInDungeon = false;
      }
    } catch (_) {}
    // Blind-mode narration (no-ops when blind mode is off).
    window.BlindMode?.onDungeonState?.(st);
  });

  // A run started/changed/ended somewhere on this table. Tracked so the money
  // menu can offer "Spectate the Dungeon" only while there's something to watch.
  socket.on('dungeon:active', (summary) => {
    const wasActive = state.dungeonActive;
    state.dungeonActive = !!(summary && summary.active);
    state.dungeonSummary = summary || null;
    if (state.dungeonActive !== wasActive && document.body.dataset.screen === 'table' && state.me) paintMe();
  });

  socket.on('dungeon:say', ({ audio, audioMime } = {}) => {
    // AI ally trash-talk voice clip — CLEAR, only when you're actually in the
    // dungeon. At the table you hear the muffled echo below instead (so a stale
    // dungeon-room membership can't leak a full-clarity voice up to the table).
    // Queued so two allies never talk over each other.
    if (_inDungeon && _bannerVoiceEnabled && audio) enqueueVoice(audio, audioMime || 'audio/mpeg', false);
  });

  socket.on('dungeon:voiceecho', ({ audio, audioMime } = {}) => {
    // Dungeon ally voices overheard from up at the table — muffled through the
    // floor, like the combat echo. Dungeon players skip it (they got it clear).
    if (_inDungeon || !_bannerVoiceEnabled || !audio) return;
    enqueueVoice(audio, audioMime || 'audio/mpeg', true);
  });

  socket.on('dungeon:echo', ({ sound } = {}) => {
    // Muffled basement thumps for players still at the table. The dungeon
    // player hears full combat via dungeon:state, so they skip this.
    if (_inDungeon || !sound || !combatSoundEnabled(sound)) return;
    playUrl(sound, _combatVolume * 0.5, true, 378);   // low-pass ~378Hz: distant, through the floor (10% more muffled)
  });

  socket.on('dungeon:sfx', ({ sound } = {}) => {
    // A single staggered swing sound for the IN-DUNGEON player — used by chain
    // cleaves so each hit is heard distinctly (the state broadcast only plays
    // the newest log sound). Spectators in the room hear it too.
    if (!_inDungeon || !sound) return;
    playDungeonSound(sound, _combatVolume);
  });

  socket.on('dungeon:exit', (exit) => {
    // Per-player now: only surface back to the table if this exit is MINE.
    if (!exit || exit.playerId !== state.me?.player_id) return;
    // If I chose to bail-but-keep-watching, my own bail's exit shouldn't yank me
    // back to the poker table — stay on the dungeon screen as a spectator.
    if (_spectating) { renderDungeon(); return; }
    state.dungeonExit = exit;
    if (document.body.dataset.screen === 'dungeon') renderDungeon();
    setTimeout(() => {
      const dead = exit.reason === 'dead';
      // AFTERMATH (Tobias 2026-07-04): dying used to yank you back to the table
      // before you could read what killed you. Now the final battle log stays
      // on screen — the run's last broadcast (status 'over') keeps rendering,
      // and its '↩ Back to the table' button leaves whenever you're ready.
      if (dead && document.body.dataset.screen === 'dungeon') {
        toast('☠️ You fell — read how it ended, then ↩ Back to the table when ready.', true);
        try { window.BlindMode?.speak?.('You have fallen. The battle log stays open — review it, then choose Back to the table.', 'polite'); } catch (_) {}
        return;
      }
      toast(dead ? '☠️ You fell in the dungeon — your share is lost.'
                 : `🪜 Back at the table with ${formatChips(exit.goldBanked || 0)} gp.`, dead);
      returnFromDungeon();
    }, 1400);
  });

  // Magic-item summary for a bot's gear, e.g. "+2 Longsword · +1 Ring of
  // Protection" — same labels the poker table uses (GEAR_META, defined below).
  function dungeonGearTip(gear) {
    if (!gear) return 'no magic items';
    const parts = GEAR_SLOTS.map(slot => { const t = gear[slot]; return t ? `+${t} ${GEAR_META[slot].label}` : null; }).filter(Boolean);
    return parts.length ? parts.join(' · ') : 'no magic items';
  }
  // A strip of PF1-system debuff icons (sickened / paralyzed / asleep / prone)
  // shown on a hero or monster card. Each is a small badge with a hover label.
  // Hover title = "Name — short summary" (falls back to just the name).
  const statusTitle = (c) => c.desc ? `${c.label} — ${c.desc}` : c.label;
  function condIcons(list) {
    if (!list || !list.length) return '';
    return `<div class="dcond">` + list.map(c => {
      const img = `<img class="dcond__i" src="${escapeAttr(c.icon)}" alt="${escapeAttr(c.label)}" title="${escapeAttr(statusTitle(c))}" loading="lazy" />`;
      // A COUNT badge (e.g. Mirror Image decoys remaining) — overlaid on the icon so
      // you can watch it tick down as decoys pop. Inline-styled to avoid a CSS dep.
      if (c.n != null && c.n >= 1) {
        return `<span style="position:relative;display:inline-block;line-height:0">${img}`
          + `<span title="${escapeAttr(statusTitle(c))}" style="position:absolute;bottom:-3px;right:-3px;min-width:11px;height:13px;padding:0 2px;background:#1a1208;border:1px solid var(--brass-bright,#c9a44a);color:var(--brass-bright,#c9a44a);font-size:9px;font-weight:800;line-height:12px;text-align:center;border-radius:7px">${c.n}</span>`
          + `</span>`;
      }
      return img;
    }).join('') + `</div>`;
  }
  // A strip of active BUFF icons (rage / shield / bless / smite / judgement…) at
  // the top-left of a hero token — green ring marks a boon (vs the red debuff ring).
  function buffIcons(list) {
    list = (list || []).filter(c => !c.hidden);   // OBSERVABILITY (Tobias 2026-07-12): drop buffs a player can't verifiably see (Bull's Strength / Mage Armor / Shield of Faith / Fire Ward) — they stay in the data for the dispel picker, just aren't shown/read.
    if (!list || !list.length) return '';
    // A chip with a `n` count (Mirror Image decoys, Glorious Challenge stack) shows a tiny
    // corner badge; others render as a bare icon. The icon keeps its native title tooltip.
    return `<div class="dbuff">` + list.map(c =>
      c.n != null
        ? `<span class="dbuff__w"><img class="dbuff__i" src="${escapeAttr(c.icon)}" alt="${escapeAttr(c.label)}" title="${escapeAttr(statusTitle(c))}" loading="lazy" /><span class="dbuff__n">${escapeAttr(String(c.n))}</span></span>`
        : `<img class="dbuff__i" src="${escapeAttr(c.icon)}" alt="${escapeAttr(c.label)}" title="${escapeAttr(statusTitle(c))}" loading="lazy" />`
    ).join('') + `</div>`;
  }
  // Live-tick the dungeon auto-skip countdown badges (set by renderDungeon) so
  // the seconds visibly tick down between server state updates. Started once.
  setInterval(() => {
    const now = Date.now();
    document.querySelectorAll('.dpc__afk[data-afk-at]').forEach(el => {
      const at = Number(el.getAttribute('data-afk-at')) || 0;
      const s = Math.max(0, Math.ceil((at - now) / 1000));
      el.textContent = `⏱ ${s}s`;
      el.classList.toggle('is-urgent', (at - now) < 3000);
    });
  }, 250);
  // ── Initiative re-order (FLIP) ──────────────────────────────────────────────
  // Cards sort by initiative (highest → left); when that order changes — every
  // room, as new initiative is rolled — they SLIDE to their new slots via a FLIP
  // animation instead of snapping. Positions that don't change don't animate.
  const _byInit = (a, b) => ((b.init ?? -Infinity) - (a.init ?? -Infinity));
  function _flipCapture(container, attr) {
    const m = {};
    if (container) container.querySelectorAll('[' + attr + ']').forEach(el => { m[el.getAttribute(attr)] = el.getBoundingClientRect(); });
    return m;
  }
  function _flipPlay(container, attr, old) {
    if (!container) return;
    container.querySelectorAll('[' + attr + ']').forEach(el => {
      const o = old[el.getAttribute(attr)]; if (!o) return;
      const n = el.getBoundingClientRect();
      const dx = o.left - n.left, dy = o.top - n.top;
      if ((dx || dy) && el.animate) el.animate(
        [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'translate(0,0)' }],
        { duration: 340, easing: 'cubic-bezier(.2,.75,.3,1)' });
    });
  }
  let _dunEneSig = null;   // last initiative signature → drives the villains' two-phase reveal
  function renderDungeon() {
    const d = state.dungeon;
    if (!d) return;
    const meId = state.me?.player_id;
    const turnId = (d.turn && d.turn.kind === 'party') ? d.turn.id : null;
    const isMyTurn = turnId === meId;
    // Blind: target locks now ride the SERVER-side action queue (the E-menu lock
    // sends the attack early; the server fires it when the turn comes), so the
    // old client-side edge-fire is gone — it would double-attack. Just tidy the
    // local mirror once the turn arrives.
    if (isMyTurn && !_dunPrevMyTurn) _dunQueuedAttack = null;
    // NO blind sub-menu survives a TURN BOUNDARY. A prompt/submenu left half-open from
    // a prior turn (target select, ally pick, dispel pick, channel mode, spellbook,
    // imbued shots) is checked BEFORE the normal action keys — so a stale one silently
    // SWALLOWS the first action key of the next turn, and the turn passes with no action
    // (Josh 2026-07-19: "the bell said my turn, D said no debuffs, yet I could not act and
    // the battle kept going — we got railed"). Clearing only _dunTarget (its original bug)
    // left the other five armed. Now every turn starts with a clean input state.
    if (isMyTurn !== _dunPrevMyTurn) {
      _dunTarget = null; _dunAllyPick = null; _dunDispelPick = null; _dunModePick = null;
      _dunSbMode = false; _dunSbLevel = null; _dunSbIdx = -1; _dunVsp = false; _dunVspIdx = -1;
      _dunImbuedMode = false; _dunManeuvers = false; _dunMvIdx = -1; _dunRacial = false; _dunRcIdx = -1;
    }
    _dunPrevMyTurn = isMyTurn;
    const turnName = turnId ? ((d.party || []).find(m => m.playerId === turnId)?.nickname || 'someone') : null;

    const meta = $('#dungeonMeta');
    if (meta) {
      // Run codename (v3.37.70) leads the meta line so it's easy to read off when
      // reporting a bug — "run: pickle-otter" maps a session to its logged ground truth.
      // v3.37.103: the codename is now a LINK to the run's live transcript (the
      // in-game way in — blind players use the T key for the same page).
      const _metaTail = `Depth ${d.depth} · Round ${d.round || 0} · 💰 ${formatChips(d.runGold)} gp pool`;
      if (d.runName) {
        meta.innerHTML = `<a href="/api/transcript/${escapeAttr(d.runName)}" target="_blank" rel="noopener" title="Open this run's full written play-by-play — every line, in order (blind: the T key)" style="color:inherit">📜 ${escapeText(d.runName)}</a> · ${escapeText(_metaTail)}`;
      } else {
        meta.textContent = _metaTail;
      }
    }

    // Stable per-player aim color (same hash on every client → everyone sees the
    // same color for the same person's 🎯 ring).
    const aimHue = (pid) => { let h = 7; for (const ch of String(pid)) h = (h * 31 + ch.charCodeAt(0)) % 360; return h; };
    const ene = $('#dungeonEnemies');
    const _buildEnemies = (list) => list.length
      ? list.map(e => {
          const dead = !e.alive;
          const shrouded = !!e.darkened;   // Darkness — can't be targeted
          const sel = !dead && !shrouded && _dungeonSel.includes(e.uid);
          const isTurn = !dead && d.turn && d.turn.kind === 'enemy' && d.turn.id === e.uid;
          // Who's aiming at this monster (other humans — my own pick is the brass
          // is-sel ring). One colored ring + name per targeting human.
          const aimedBy = (!dead && d.targeting)
            ? Object.entries(d.targeting).filter(([pid, u]) => u === e.uid && pid !== meId)
                .map(([pid]) => (d.party || []).find(p => p.playerId === pid && !p.left)).filter(Boolean)
            : [];
          const shadows = aimedBy.map((p, i) => `0 0 0 ${2 + i * 3}px hsla(${aimHue(p.playerId)},85%,60%,.85)`);
          // Inline box-shadow would override the .is-turn CSS glow — fold it in.
          if (isTurn && shadows.length) shadows.unshift('0 0 12px 3px rgba(255,110,70,.65)');
          const artBg = portraitFor(e.art);   // full-art backdrop when one was paired
          const styles = [];
          if (shrouded) styles.push('opacity:.45');
          if (e.dominated && !dead) styles.push('outline:2px solid #a78bfa;box-shadow:0 0 14px 3px rgba(167,139,250,.75)');   // 💫 possessed glow
          if (e.summoned && !dead) styles.push('outline:2px solid #6ee7a8;box-shadow:0 0 14px 3px rgba(110,231,168,.7)');   // ☠️ summoned-ally glow (green)
          if (shadows.length) styles.push(`box-shadow:${shadows.join(', ')}`);
          if (artBg) styles.push(portraitBg(artBg).replace(/^;/, ''));
          const aimChip = aimedBy.length
            ? `<div class="dmon__aim">${aimedBy.map(p => `<span style="color:hsl(${aimHue(p.playerId)},85%,70%)">🎯${escapeText(p.nickname)}</span>`).join(' ')}</div>`
            : '';
          const pct = e.maxHp ? Math.max(0, Math.round(100 * e.hp / e.maxHp)) : 0;
          const portrait = e.art
            ? `<div class="dmon__art" style="background-image:url('${escapeAttr(e.art)}')${e.artPos ? `;background-position:${escapeAttr(e.artPos)}` : ''}">${e.boss ? '<span class="dmon__crown" title="Boss">☠️</span>' : ''}</div>`
            : `<div class="dmon__glyph">${e.glyph || '❓'}${e.boss ? ' ☠️' : ''}</div>`;
          return `<button type="button" class="dmon ${dead ? 'is-dead' : ''} ${sel ? 'is-sel' : ''} ${e.boss ? 'is-boss' : ''} ${isTurn ? 'is-turn' : ''} ${e.dominated && !dead ? 'is-dominated' : ''} ${e.summoned && !dead ? 'is-summoned' : ''} ${artBg ? 'has-portrait' : ''}"${styles.length ? ` style="${styles.join(';')}"` : ''} data-enemy="${escapeAttr(e.uid)}" ${(dead || shrouded || e.summoned) ? 'disabled' : ''} title="${shrouded ? 'Shrouded in darkness — cannot be targeted' : (e.summoned && !dead ? 'YOUR UNDEAD — a summoned ally fighting for you' + (e.summonExpiry ? ` (${e.summonExpiry} rounds left)` : '') : (e.dominated && !dead ? 'DOMINATED — fighting for the party (Will re-save each of its turns)' : ''))}">
            ${portrait}
            <div class="dmon__name">${e.summoned && !dead ? '☠️ ' : (e.dominated && !dead ? '💫 ' : '')}${escapeText(e.name)}${e.flying ? ` <span class="dmon__fly" title="Flying — immune to prone (can't be tripped); holds the high ground: +1 to hit and +2 AC vs grounded heroes">🪽</span>` : ''}</div>
            ${aimChip}
            ${condIcons(e.conditions)}${buffIcons(e.buffs)}
            <div class="dmon__hpbar" title="${dead ? 'Slain' : `${e.hp}/${e.maxHp} HP`}"><span style="width:${pct}%"></span></div>
            ${dead ? '<div class="dmon__hp">☠️</div>' : ''}
          </button>`;
        }).join('')
      : '<div class="dmon__none">— the room is quiet —</div>';
    // Static battlefield box: shrink the cards as the field fills so a crowded
    // room never spills past the box / pushes the spellbook off-screen. Only
    // the LIVING count — the dead collapse to tiny corpse chips (CSS .is-dead),
    // so a half-cleared room relaxes back to full-size cards.
    const _eneCompact = () => {
      if (!ene) return;
      const n = (d.enemies || []).filter(e => e.alive && !_isAllyCard(e)).length;   // only cards actually IN the enemy grid (summons render as ALLIES, not here) — v3.37.74
      ene.classList.toggle('is-compact', n > 6 && n <= 12);
      ene.classList.toggle('is-packed', n > 12);
    };
    // Villains line up left→right by initiative. They spawn fresh each room, so on
    // a newly-rolled initiative we paint them in SPAWN order for one frame, then
    // FLIP them into init order (the "settle into initiative" reveal). Within a
    // room the order is stable, so subsequent renders just re-paint sorted.
    const _enemiesSorted = [...(d.enemies || [])].sort(_byInit);
    const _eneSig = (d.status === 'combat' && _enemiesSorted.length)
      ? 'd' + d.depth + ':' + (d.enemies || []).map(e => e.uid).join(',')
      : null;
    // Phase B (Dominate): a dominated foe's card LEAVES the villain row and renders
    // among the heroes. Capture every enemy card's position DOC-WIDE before any
    // re-render, so the card visibly GLIDES between the rows (_playCross, after the
    // party row renders below). Dead dominated foes fall back to the villain row
    // as corpse chips like everyone else.
    const _crossOld = _flipCapture(document, 'data-enemy');
    // A dominated foe OR a friendly SUMMONED undead leaves the villain row and renders among the heroes.
    const _isAllyCard = (e) => (e.dominated || e.summoned) && e.alive;
    const _domFoes = _enemiesSorted.filter(_isAllyCard);
    const _eneList = _enemiesSorted.filter(e => !_isAllyCard(e));
    if (ene) {
      if (_eneSig && _eneSig !== _dunEneSig) {
        ene.innerHTML = _buildEnemies([...(d.enemies || [])].filter(e => !_isAllyCard(e)));   // spawn order
        _eneCompact();
        requestAnimationFrame(() => {
          const _old = _flipCapture(ene, 'data-enemy');
          ene.innerHTML = _buildEnemies(_eneList);                // init order
          _eneCompact();
          _flipPlay(ene, 'data-enemy', _old);
        });
      } else {
        const _old = _flipCapture(ene, 'data-enemy');
        ene.innerHTML = _buildEnemies(_eneList);
        _eneCompact();
        _flipPlay(ene, 'data-enemy', _old);
      }
    }
    _dunEneSig = _eneSig;

    const party = $('#dungeonParty');
    const meInRun = (d.party || []).some(x => x.playerId === meId && !x.left);
    const _buildParty = (list) => list.map(m => {
      const pct = m.maxHp ? Math.max(0, Math.round(100 * m.hp / m.maxHp)) : 0;
      const isMe = m.playerId === meId;
      const isTurn = m.playerId === turnId;
      const cls = ['dpc']; if (pct <= 30) cls.push('is-low'); if (m.dead || m.left) cls.push('is-out'); if (m.downed) cls.push('is-down'); if (isMe) cls.push('is-me'); if (isTurn) cls.push('is-turn');
      if (_dungeonAllySel === m.playerId) cls.push('is-target');   // my buff/dispel aim
      // Full-art portrait backdrop (the hero's avatar, or their Wild Shape form).
      const heroPortrait = portraitFor((m.form && m.form.art) ? m.form.art : m.avatarId);
      if (heroPortrait) cls.push('has-portrait');
      const tag = m.dead ? ' ☠️' : m.downed ? ' 🩸' : m.left ? ' 🪜' : '';
      // HP + level only — XP-to-next moved to the blue XP bar below (saves the text
      // space). The exact "XP→next" figure rides on the XP bar's hover tooltip.
      const hpText = m.downed
        ? `${typeof m.dyingHp === 'number' ? m.dyingHp : 0}/${m.maxHp} HP · 🩸 DYING`
        : `${Math.max(0, m.hp)}/${m.maxHp} HP${m.level ? ` · Lv ${m.level}${m.maxLevel ? ' (max)' : ''}` : ''}`;
      // XP progress to next level → the blue bar under the green HP bar.
      const xpPct = m.maxLevel ? 100 : (m.xpSpan ? Math.max(0, Math.min(100, Math.round(100 * (m.xpInto || 0) / m.xpSpan))) : 0);
      const xpTitle = m.maxLevel ? 'Max level' : (typeof m.xpToNext === 'number' ? `${m.xpToNext.toLocaleString()} XP to next level` : 'Experience');
      // Auto-skip countdown badge — only on the human whose turn it is, just to
      // the right of their token. Live-ticked by the interval below.
      const afk = m.afkAt
        ? `<span class="dpc__afk" data-afk-at="${m.afkAt}" title="You'll auto-skip if idle">⏱ ${Math.max(0, Math.ceil((m.afkAt - Date.now()) / 1000))}s</span>`
        : '';
      // ⏳ pre-loaded action chip — everyone can see this player has queued their turn.
      const queuedChip = m.queued
        ? `<span class="dpc__queued" title="Pre-loaded — fires automatically the moment their turn begins">⏳ ${escapeText(m.queued)}</span>`
        : '';
      // × kick: any human delver in the run can dismiss an AI ally (same idea as
      // the poker "× kick"). Hidden for yourself, humans, and already-departed.
      const canKick = m.isBot && meInRun && !_spectating && !m.left;
      const kickHtml = canKick
        ? `<button type="button" class="dpc__remove" data-dungeon-kick="${escapeAttr(m.playerId)}" title="Dismiss ${escapeAttr(m.nickname)} from the party" aria-label="Dismiss ${escapeAttr(m.nickname)} from the party">×</button>`
        : '';
      return `<div class="${cls.join(' ')}" data-pid="${escapeAttr(m.playerId)}" style="position:relative${portraitBg(heroPortrait)}"${(!m.dead && !m.left) ? ` data-ally="${escapeAttr(m.playerId)}" title="Click to target ${escapeAttr(m.nickname)} with your next buff or dispel (click again to clear)"` : ''}>${kickHtml}
        <div class="dpc__ac" title="${escapeAttr(m.acBreak || 'Armor Class — current total')}" style="position:absolute;bottom:3px;right:5px;font-size:0.7rem;font-weight:700;color:var(--brass-bright);background:rgba(0,0,0,0.55);border-radius:6px;padding:0 5px;line-height:1.45;cursor:help;z-index:6">🛡 ${Number.isFinite(m.ac) ? m.ac : '?'}</div>
        <div class="dpc__avatar"${m.crowned ? ' style="position:relative"' : ''}>${renderAvatar((m.form && m.form.art) ? m.form.art : m.avatarId)}${m.form ? `<span class="dpc__form" title="Wild Shape: ${escapeAttr(m.form.label)}" style="position:absolute;bottom:-4px;right:-2px;font-size:1.05em;line-height:1;z-index:6;pointer-events:none;filter:drop-shadow(0 1px 1px rgba(0,0,0,.8))">${m.form.glyph || '🐾'}</span>` : ''}${m.crowned ? `<span class="dpc__crown" title="Loot Lord" style="position:absolute;top:-8px;left:50%;transform:translateX(-50%);font-size:1.05em;line-height:1;z-index:6;pointer-events:none;filter:drop-shadow(0 1px 1px rgba(0,0,0,.7))">👑</span>` : ''}</div>${afk}${queuedChip}
        <div class="dpc__name">${escapeText(m.nickname)}${isMe ? ' (you)' : ''}${m.isBot ? ' 🤖' : ''}${m.form ? ` <span class="dpc__formtag" style="color:var(--brass-bright);font-size:.82em">${escapeText(m.form.label)}</span>` : ''}${tag}</div>
        ${condIcons(m.conditions)}${buffIcons(m.buffs)}
        <div class="dpc__hpbar"><span style="width:${pct}%"></span></div>
        <div class="dpc__xpbar" title="${escapeAttr(xpTitle)}"><span style="width:${xpPct}%"></span></div>
        <div class="dpc__hp">${hpText}</div>
      </div>`;
    }).join('');
    // Heroes line up left→right by initiative too. Their cards PERSIST across
    // rooms, so they visibly SLIDE into the new order each room (no two-phase
    // needed — they're already on screen). is-compact / is-packed shrink them as
    // the party grows, exactly as before.
    const _partySorted = [...(d.party || [])].sort(_byInit);
    if (party) {
      const _old = _flipCapture(party, 'data-pid');
      // DOMINATED foes fight for the party — their cards join the HERO row (💫
      // purple glow), and glide back to the villains when the hold breaks.
      party.innerHTML = _buildParty(_partySorted) + (_domFoes.length ? _buildEnemies(_domFoes) : '');
      const np = (d.party || []).filter(x => !x.dead && !x.left).length;
      party.classList.toggle('is-compact', np > 4 && np <= 6);
      party.classList.toggle('is-packed', np > 6);
      _flipPlay(party, 'data-pid', _old);
      // Cross-row GLIDE: any enemy card whose position jumped a row's worth of
      // height since _crossOld was captured just crossed between the villain and
      // hero rows — animate the crossing. In-row shuffles were already animated
      // by the per-row FLIPs above, so small deltas are skipped.
      document.querySelectorAll('#dungeonParty [data-enemy], #dungeonEnemies [data-enemy]').forEach(el => {
        const o = _crossOld[el.getAttribute('data-enemy')]; if (!o) return;
        const n = el.getBoundingClientRect();
        const dx = o.left - n.left, dy = o.top - n.top;
        if (Math.abs(dy) < 60) return;   // same row — the per-row FLIP handled it
        if (el.animate) el.animate(
          [{ transform: `translate(${dx}px, ${dy}px)`, zIndex: 50 }, { transform: 'translate(0,0)', zIndex: 50 }],
          { duration: 700, easing: 'cubic-bezier(.2,.75,.3,1)' });
      });
    }

    const turn = $('#dungeonTurn');
    if (turn) {
      turn.textContent =
        d.status === 'exploring' ? '🚪 The way deeper is clear — open the next door (anyone), or bail with your share.'
        : d.status === 'combat'  ? (isMyTurn ? '⚔️ Your turn — select a target, then act.' : `… ${turnName || 'the enemies'}'s turn …`)
        : '🪜 The run is over.';
    }

    const loot = $('#dungeonLoot');
    if (loot) {
      let html = '';
      // Active roll-off for a freshly-dropped magic item.
      const lr = d.lootRoll;
      if (lr) {
        const decided = lr.decided || {};
        const amEligible = (lr.eligible || []).includes(meId);
        const mine = decided[meId];
        if (amEligible && mine === undefined) {
          html += `<div class="dlootroll">
            <span class="dlootroll__head">💎 +${lr.tier} ${escapeText(lr.label)} dropped — roll for it?</span>
            <button class="btn btn--primary btn--sm" data-dact="roll">🎲 Roll d20</button>
            <button class="btn btn--ghost btn--sm" data-dact="pass">Pass</button>
          </div>`;
        } else {
          const waiting = (lr.pending || []).length;
          const mineTxt = mine === undefined ? '' : (mine === 'pass' ? ' · you passed' : ` · you rolled ${mine}`);
          html += `<div class="dlootroll dlootroll--wait">💎 +${lr.tier} ${escapeText(lr.label)} — rolling…${waiting ? ` waiting on ${waiting}` : ' resolving'}${mineTxt}</div>`;
        }
      }
      // Your own won loot drops to equip / hock.
      html += (d.pendingLoot || []).filter(l => l.owner === meId).map(l => `
        <div class="dloot">
          <span class="dloot__name">💎 +${l.tier} ${escapeText(l.label)}</span>
          <button class="btn btn--ghost btn--sm" data-loot-equip="${l.idx}">Equip</button>
          <button class="btn btn--ghost btn--sm" data-loot-hock="${l.idx}">Hock ${formatChips(l.hockValue)} gp</button>
        </div>`).join('');
      loot.innerHTML = html;
      // BLIND auto-claim: sighted players click Equip/Hock, but a blind player has no
      // pointer — so claim won loot for them. The backend equips a real upgrade or
      // hocks a redundant one for gold (never discards), and narrates the result.
      // Throttled so a render storm can't double-send, while still claiming multiple
      // drops one after another.
      if (window.BlindMode?.isOn?.()) {
        const myLoot = (d.pendingLoot || []).filter(l => l.owner === meId);
        if (myLoot.length && !d.lootRoll && (Date.now() - _dunLootClaiming > 1500)) {
          _dunLootClaiming = Date.now();
          window.BlindMode.speak(`You won the plus ${myLoot[0].tier} ${escapeText(myLoot[0].label)} — claiming it.`, 'event');   // EVENT not urgent — winning loot must not cancel the queued level-up report (Josh)
          dungeonAction('equip', { idx: myLoot[0].idx });
        }
      }
    }

    // Spectators heckle from the gallery — no combat controls, just a banner.
    const chatInput = $('#dungeonChatInput');
    if (chatInput) chatInput.placeholder = _spectating
      ? 'Heckle the delvers… (Enter to send)'
      : 'Say something to the party… (Enter to send)';

    const acts = $('#dungeonActions');
    if (acts && _spectating) {
      // Is there a live run to join, or just an empty/over dungeon to (re)start?
      const delvers = (d.party || []).filter(m => !m.left && m.hp > 0);
      const active = d.status !== 'over' && delvers.length > 0;
      const status = active
        ? `👁 Spectating ${escapeText(delvers.map(m => m.nickname).join(', '))} — you can heckle in chat below.`
        : `👁 The dungeon is quiet — no one is delving right now.`;
      const actionBtn = active
        ? `<button class="btn btn--primary btn--sm" data-dact="join" title="Leave your poker seat and join the delve">⚔️ Join the delve</button>`
        : `<button class="btn btn--primary btn--sm" data-dact="join" title="Leave your poker seat and kick off a fresh dungeon run">🗡️ Start Dungeon</button>`;
      acts.innerHTML =
        `<div class="dungeon__actstatus dungeon__spectating">${status}</div>` +
        `<div class="dungeon__actrow">` +
          actionBtn +
          `<button class="btn btn--ghost btn--sm" data-dact="leave">↩ Back to the table</button>` +
        `</div>`;
    } else if (acts) {
      const me = (d.party || []).find(m => m.playerId === meId) || {};
      if (d.status === 'over') {
        acts.innerHTML = `<div class="dungeon__actstatus">The run is over.</div>` +
          `<div class="dungeon__actrow"><button class="btn btn--primary" data-dact="leave">↩ Back to the table</button></div>`;
      } else {
        const combat = d.status === 'combat';
        const myTurn = combat && isMyTurn;
        // v3.37.111 (Josh, flying-anvil: "Confirmed. I could not cast our per
        // level spells before door opened"): the SERVER has accepted run-long
        // buffs at the door since forever (and raise rituals since .109), but
        // the client disabled every ability control outside combat — nobody
        // could ever ASK. While exploring the buttons now send; the server
        // answers ineligible casts with its own clear refusal (toasted+spoken).
        const preDoor = d.status === 'exploring';
        // Players can OPEN their spellbook any time (to read what they have) — the
        // spell tiles themselves stay disabled until their turn, so it's view-only
        // off-turn. It's still freely closeable (the toggle, an outside click, or
        // Escape), so an open popover never soft-locks the action bar.
        const rolling = !!d.lootRoll;
        const B = (act, label, on, primary) =>
          `<button class="btn ${primary ? 'btn--primary' : 'btn--ghost'}" data-dact="${act}"${on ? '' : ' disabled'}>${label}</button>`;
        const kit = me.kit || { atwill: { name: 'Attack', icon: '⚔️' }, abilities: [], spellPool: null };
        // An ability's glyph: its art icon if present, else its emoji.
        const ic = (ab) => ab.img ? `<img class="spell-ic" src="${escapeAttr(ab.img)}" alt="" />` : `${ab.icon || ''} `;
        // A single ability/spell button. Level-locked → greyed 🔒. 'pool' spells
        // draw from the shared cast pool; 'room' abilities show their own count;
        // 'free' maneuvers are always on (your turn).
        const abilBtn = (ab, slot) => {
          if (!ab.available) {
            return `<button class="btn btn--ghost" disabled title="${escapeAttr(ab.desc || '')}\n(unlocks at level ${ab.minLevel})">🔒 ${ic(ab)}${escapeText(ab.name)} <span class="dungeon__uses">Lv${ab.minLevel}</span></button>`;
          }
          // An active Wild Shape form stays clickable (to revert) even at 0 uses.
          const ok = ab.active ? true : (ab.cost === 'free' ? true : (ab.remaining > 0));
          const count = (ab.cost === 'room' || ab.cost === 'run')
            ? ` <span class="dungeon__uses" title="${ab.cost === 'run' ? 'once per dungeon' : 'per room'}">${ab.remaining}/${ab.max}</span>` : '';
          const tgt = ab.maxTargets > 1 ? ` <span class="dungeon__uses">×${ab.maxTargets}</span>` : '';
          const cls = ab.active ? 'btn btn--primary' : 'btn btn--ghost';
          const mark = ab.active ? '✓ ' : '';
          let ttl = ab.active ? `${ab.desc || ''}\n(${ab.effect === 'form' ? 'active — click to revert to normal' : 'ON — click to switch it off'})` : (ab.desc || '');   // v3.37.173: stances show ✓ too
          if (combat && !myTurn) ttl += '\n(⏳ not your turn — clicking QUEUES it to fire the moment your turn begins)';
          // CHANNEL — offensive vs defensive: two buttons sharing the slot + use pool
          // (Tobias). Heal mends the party; Sear blasts the undead instead.
          if (ab.modePick) {
            const dis = (combat && ok) ? '' : ' disabled';
            const a = `${ab.key || ''}`;
            return `<button class="${cls}" data-dact="ability" data-slot="${slot}" data-abkey="${escapeAttr(a)}" data-mode="defensive"${dis} title="${escapeAttr(ttl)}\nHeal the whole party.">${mark}💖 ${escapeText(ab.name)}: Heal${count}</button>`
                 + `<button class="btn btn--ghost" data-dact="ability" data-slot="${slot}" data-abkey="${escapeAttr(a)}" data-mode="offensive"${dis} title="Channel offensively — SEAR the undead instead of healing.">🔥 ${escapeText(ab.name)}: Sear${count}</button>`;
          }
          return `<button class="${cls}" data-dact="ability" data-slot="${slot}" data-abkey="${escapeAttr(ab.key || '')}"${((combat || preDoor) && ok) ? '' : ' disabled'} title="${escapeAttr(ttl)}${preDoor ? '\n(before the door: only run-long buffs — Mage Armor, Bless, Overland Flight — and Raise rituals will cast)' : ''}">${mark}${ic(ab)}${escapeText(ab.name)}${tgt}${count}</button>`;
        };
        // Spellbook tile: icon ONLY (name + short description show on hover).
        // A corner badge carries the uses-left count, or 🔒 when level-locked.
        const spellIcon = (ab, slot) => {
          const locked = !ab.available;
          const ok = !locked && (ab.cost === 'free' ? true : (ab.remaining > 0));
          const dis = !(combat || preDoor) || !ok;   // off-turn casts QUEUE (fire at turn start); pre-door sends too — the server refuses non-run-long casts with a spoken reason (v3.37.111)
          const cnt = (ab.cost === 'room' || ab.cost === 'run') && ab.max ? `${ab.remaining}/${ab.max}` : '';
          const badge = locked ? `<span class="dungeon__sb-badge dungeon__sb-lock">🔒</span>`
                      : (cnt ? `<span class="dungeon__sb-badge">${cnt}</span>` : '');
          const tgt = ab.maxTargets > 1 ? ` · up to ${ab.maxTargets} foes` : '';
          const lk  = locked ? ` — unlocks at level ${ab.minLevel}` : '';
          // Metamagic active → this slot spell draws a HIGHER slot; show which.
          const mmSlot = (ab.cost === 'slot' && ab.slvlEff && ab.slvlEff !== ab.slvl) ? ` — METAMAGIC: draws a ${ab.slvlEff}th-level slot` : '';
          const title = `${ab.name}${tgt}${lk}${mmSlot}${ab.desc ? ' — ' + ab.desc : ''}`;
          return `<button class="dungeon__sb-spell${locked ? ' is-locked' : ''}" data-dact="ability" data-slot="${slot}"${dis ? ' disabled' : ''} title="${escapeAttr(title)}" aria-label="${escapeAttr(ab.name)}">${ic(ab)}${badge}</button>`;
        };
        const atName = `${kit.atwill.img ? ic(kit.atwill) : (kit.atwill.icon || '⚔️') + ' '}${escapeText(kit.atwill.name || 'Attack')}`;
        const pool = kit.spellPool ? ` · ✨ ${kit.spellPool.remaining}/${kit.spellPool.max} casts` : '';
        const status = combat
          ? (myTurn ? `⚔️ Your turn${pool}` : `${turnName ? escapeText(turnName) + ' is acting…' : 'Enemies acting…'} <span class="dungeon__queuehint" title="Pick an action now and it pre-loads — it fires automatically the moment your turn begins. Picking another replaces it.">⏳ clicks queue for your turn</span>`)
          : '🚪 Pick a door — or bail.';
        // Casters collapse their spells into an expandable Spellbook ▾; everyone
        // else shows their maneuvers inline. The badge/header differ by caster:
        // cleric shows a shared cast pool; wizard/sorcerer show their own note
        // ("one cast of each spell per room" / "cast freely").
        let abilHtml;
        if (kit.caster) {
          const ord = (n) => { const s = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); };
          // Class FEATURES (no spell level — bardic performance, Channel…) show as
          // inline buttons; SPELLS (with a spell level) live in the Spellbook ▾,
          // grouped by level. Keep each ability's ORIGINAL index for data-slot.
          const features = [], spellsByLvl = new Map();
          (kit.abilities || []).forEach((ab, i) => {
            const sl = ab.slot != null ? ab.slot : i;   // server-provided stable index (survives char filtering)
            if (ab.slvl == null) { features.push({ ab, i: sl }); return; }
            if (!spellsByLvl.has(ab.slvl)) spellsByLvl.set(ab.slvl, []);
            spellsByLvl.get(ab.slvl).push(spellIcon(ab, sl));
          });
          const sections = [...spellsByLvl.keys()].sort((a, b) => a - b).map(k => {
            const sl = kit.slots && kit.slots[k];   // spontaneous: per-level slot count
            const slotTxt = sl ? ` <span class="dungeon__sb-slots">${sl.remaining}/${sl.max} slots</span>` : '';
            return `<div class="dungeon__sb-lvl">` +
              `<div class="dungeon__sb-lvlhead">${ord(k)}-Level${slotTxt}</div>` +
              `<div class="dungeon__sb-row">${spellsByLvl.get(k).join('')}</div>` +
            `</div>`;
          }).join('');
          // Slot summary (spontaneous) → e.g. "1st:6 2nd:5 3rd:3"; cleric shows its pool.
          const slotSummary = kit.slots ? Object.keys(kit.slots).sort((a, b) => a - b).map(L => `${ord(+L)}:${kit.slots[L].remaining}`).join(' ') : '';
          const badge = kit.spellPool ? ` <span class="dungeon__uses">✨${kit.spellPool.remaining}/${kit.spellPool.max}</span>`
                      : (kit.slots ? ` <span class="dungeon__uses">✨${slotSummary}</span>` : '');
          const head  = kit.slots ? `✨ Spell slots — ${slotSummary}`
                      : (kit.spellPool ? `✨ ${kit.spellPool.remaining}/${kit.spellPool.max} casts left this room` : (kit.spellNote || 'Spells'));
          const featureBtns = features.map(({ ab, i }) => abilBtn(ab, i)).join('');
          // Wrap the toggle + popover so the popover anchors to the BUTTON (drops
          // straight down-and-right from it), not to the whole action panel.
          abilHtml =
            featureBtns +
            `<span class="dungeon__sb-wrap">` +
              `<button type="button" class="btn ${_spellbookOpen ? 'btn--primary' : 'btn--ghost'}" data-spellbook-toggle aria-expanded="${_spellbookOpen}">📖 Spellbook ▾${badge}</button>` +
              `<div class="dungeon__spellbook ${_spellbookOpen ? 'is-open' : ''}">` +
                `<div class="dungeon__sb-head">${escapeText(head)}</div>` +
                `<div class="dungeon__sb-scroll">${sections}</div>` +
              `</div>` +
            `</span>`;
        } else {
          abilHtml = (kit.abilities || []).map((ab, i) => abilBtn(ab, ab.slot != null ? ab.slot : i)).join('');
        }
        acts.innerHTML =
          `<div class="dungeon__actstatus">${status}</div>` +
          // Two labelled groups (with screen-reader headings) so a blind player can
          // jump by heading and tab through each set on its own: the combat/play
          // actions, then the navigation/session controls.
          `<div class="dungeon__actrow dungeon__actrow--abilities" role="group" aria-label="Combat actions">` +
            `<h2 class="sr-only">Combat actions</h2>` +
            // MELEE / RANGED split (Tobias 2026-07-03): two explicit attack
            // buttons. Melee = your weapon swing (server refuses, turn kept, if
            // your weapon is ranged); Ranged = a caster's cantrip (it wears the
            // cantrip's name), a ranged weapon's shot, or the backup crossbow /
            // sidearm for melee martials. Off-turn clicks queue either one.
            B('attackmelee', '⚔️ Melee', combat, combat) +
            B('attackranged', kit.caster && kit.atwill && kit.atwill.name !== 'Attack' ? atName : '🏹 Ranged', combat, combat) +
            // Caster cantrip ELEMENT selector (cold/acid/electricity, + the class's
            // own if distinct) — free, clickable any time, current pick highlighted.
            // Blind: the C key cycles the same choices.
            (me.cantrip ? `<span class="dungeon__cantrips" role="group" aria-label="At-will cantrip element (C cycles)">` +
              me.cantrip.choices.map(c =>
                `<button class="btn ${c.key === me.cantrip.current ? 'btn--primary' : 'btn--ghost'}" data-dact="cantrip" data-cankey="${escapeAttr(c.key)}" aria-pressed="${c.key === me.cantrip.current}" title="${escapeAttr(c.name)} — your at-will ray deals ${escapeAttr(c.dtype)} (free to switch, any time)">${c.icon}</button>`
              ).join('') + `</span>` : '') +
            // Spontaneous-caster METAMAGIC toggles (one per feat owned). Toggling on
            // raises your next damaging spell's slot cost and boosts it; stacking is
            // allowed. Lit = active.
            ((kit.metamagic && kit.metamagic.length) ? `<span class="dungeon__metamagic" role="group" aria-label="Metamagic — toggle before casting">` +
              kit.metamagic.map(mm =>
                `<button class="btn ${mm.on ? 'btn--primary' : 'btn--ghost'} btn--sm" data-dact="metamagic" data-mmkey="${escapeAttr(mm.key)}" aria-pressed="${!!mm.on}" title="${escapeAttr(mm.name)} (${mm.adj} slot level) — toggle before you cast; stacks with others">✨${escapeText(mm.name)} ${mm.adj}</button>`
              ).join('') + `</span>` : '') +
            // Spell-LOADOUT picker ("🧠 Prepare ▾") — casters choose their prepared/
            // known spells; server enforces per-level slot caps; lands at the next
            // door. Blind players use the S key (same model, spoken).
            (kit.caster ? _sbpickHtml() : '') +
            // Domain picker (Phase C) — clerics & inquisitors choose their domains;
            // granted powers/spells land at the next room. Blind: the V key.
            (kit.domainsMax ? _dmpickHtml() : '') +
            _padMgrHtml() +
            abilHtml +
          `</div>` +
          `<div class="dungeon__actrow dungeon__actrow--nav" role="group" aria-label="Navigation and session controls">` +
            `<h2 class="sr-only">Navigation and session controls</h2>` +
            B('door', '🚪 Open door', !combat && !rolling, !combat) +
            `<button class="btn btn--ghost" data-dact="spectate" title="Bank your gold and leave the fight — but keep watching from the sidelines">👁 Spectate</button>` +
            `<button class="btn btn--ghost" data-dact="leave" title="Bank your gold and go back to the poker table">↩ Leave dungeon</button>` +
            `<button class="btn btn--ghost" data-dact="resetHelpers" title="Bring the AI helpers DOWN to your character level (helpers already at or below you are untouched). Their gear and gold are NOT changed.">⚖️ Reset helpers to my level</button>` +
            `<button class="btn btn--ghost" data-dact="cancel" title="End the whole run for everyone — all delvers bank their share and return upstairs">🛑 Cancel run</button>` +
          `</div>`;
      }
    }

    // Recruit panel — unseated AI bots you can bring along (50g each). Uses
    // the same card style as the poker "Pick AI" picker.
    const recruit = $('#dungeonRecruit');
    if (recruit) {
      const list = d.recruitable || [];
      const full = (d.botCount || 0) >= 3;
      // "↻ Last party": this browser's remembered crew from the previous run —
      // only offered when every remembered ally is currently recruitable.
      const _lastDun = (() => { try { return JSON.parse(localStorage.getItem('fp_lastDunParty') || '[]'); } catch (_) { return []; } })();
      const lastCards = _lastDun.map(id => list.find(b => b.playerId === id)).filter(Boolean);
      const lastFee = lastCards.reduce((s, b) => s + (b.fee || 0), 0);
      const lastBtn = lastCards.length
        ? `<button type="button" class="btn btn--ghost btn--sm dungeon__recruit-last" data-recruit-last ${full ? 'disabled' : ''} aria-label="Recruit last party: ${escapeAttr(lastCards.map(b => `${b.nickname} the ${b.cls}`).join(', '))}. ${lastFee} gold total." title="Recruit the same crew as last run — ${escapeAttr(lastCards.map(b => `${b.nickname} (${b.cls})`).join(', '))} — ${lastFee}g total">↻ Last party (${lastCards.length}) · ${lastFee}g</button>`
        : '';
      if (d.status === 'over' || !list.length || _spectating) { recruit.innerHTML = ''; _recruitOpen = false; _recruitFocus = null; }
      else recruit.innerHTML =
        `<button type="button" class="btn btn--ghost btn--sm dungeon__recruit-toggle" data-recruit-toggle aria-expanded="${_recruitOpen}">🤝 Recruit AI ▾ <span class="dungeon__recruit-count">${list.length}</span></button>` +
        lastBtn +
        `<button type="button" class="btn btn--ghost btn--sm dungeon__recruit-random" data-recruit-random ${full ? 'disabled' : ''} title="Hire up to 3 random allies — fee scales with each ally's level (50g + 10g/level)">🎲 Random helpers</button>` +
        `<div class="dungeon__recruit-pop ${_recruitOpen ? 'is-open' : ''}">` +
          `<div class="dungeon__recruit-head">Unseated allies — 50g + 10g per level${full ? ' · party full' : ''}</div>` +
          `<div class="bot-picker__grid bot-picker__grid--dungeon">` +
          list.map(b => `<button type="button" class="bot-picker__card" data-recruit="${escapeAttr(b.playerId)}" ${full ? 'disabled' : ''} title="${escapeAttr(b.nickname)}, ${escapeAttr(b.cls || '')} — ${escapeAttr(dungeonGearTip(b.gear))} · 💰 ${formatChips(b.wealth)} gp · recruit for ${b.fee}g">
              <div class="bot-picker__avatar">${renderAvatar(b.avatarId)}</div>
              <div class="bot-picker__nick">${escapeText(b.nickname)}</div>
              <div class="bot-picker__worth">${escapeText(b.cls || '')} · 🤝 ${b.fee}g</div>
            </button>`).join('') +
          `</div>` +
        `</div>`;
      // VO focus pinning (same fix as the loot bank, v3.37.62): the innerHTML rebuild
      // above destroys the node the VoiceOver cursor was parked on, so a recruit click
      // dumped Josh out of the window entirely — item-chooser re-navigation after every
      // single hire. If this rebuild was triggered by his own click (a state push lands
      // within ~100ms of it), pin real DOM focus back onto the equivalent control:
      // the same card if still hireable, the card in the same grid spot otherwise (the
      // next candidate), then the 🤝 toggle, then the panel itself.
      if (_recruitFocus && recruit.innerHTML !== '') {
        const want = _recruitFocus; _recruitFocus = null;
        let pin = null;
        if (want.kind === 'card') {
          try { pin = recruit.querySelector(`[data-recruit="${CSS.escape(want.id)}"]:not([disabled])`); } catch (_) {}
          if (!pin) {
            const cards = [...recruit.querySelectorAll('[data-recruit]:not([disabled])')];
            pin = cards[Math.min(want.idx, cards.length - 1)] || null;
          }
        }
        if (!pin) pin = recruit.querySelector('[data-recruit-toggle]');
        if (!pin) { recruit.tabIndex = -1; pin = recruit; }
        try { pin.focus(); } catch (_) {}
      }
    }

    // Two independent panes: party (hero + run/loot/chat) on the left, monsters
    // on the right, each scrolling on its own. Newest-first; we only snap a pane
    // back to the top when it was already near the top, so a player reading
    // earlier events isn't yanked away mid-fight. `side`/`kind` come from the
    // server (fall back to text sniffing for older entries).
    const heroLog = $('#dungeonLogHero'), enemyLog = $('#dungeonLogEnemy');
    if (heroLog && enemyLog) {
      const row = e => {
        const txt = e.text || '';
        const say = txt.startsWith('💬');
        const kind = e.kind || 'normal';
        const body = escapeText(txt).replace(/d20 (\d+)/g, 'd20 <b class="droll">$1</b>');
        return `<li><span class="dlog__b dlog-k--${kind}${say ? ' dlog-say' : ''}">${body}</span></li>`;
      };
      const sideOf = e => e.side || ((e.text || '').startsWith('💬') ? 'system' : 'hero');
      const all = (d.log || []).slice().reverse();
      const paint = (el, html) => {
        const atTop = el.scrollTop < 24;
        el.innerHTML = html;
        if (atTop) el.scrollTop = 0;
      };
      paint(heroLog,  all.filter(e => sideOf(e) !== 'enemy').map(row).join(''));
      paint(enemyLog, all.filter(e => sideOf(e) === 'enemy').map(row).join(''));
    }
  }

  // ---- Dungeon UI wiring (delegated; elements are static in index.html) ----
  // "Hit the Dungeon" lives in the money dropdown (#mePursePop), which is
  // re-rendered each paintMe — so delegate the click.
  $('#mePursePop')?.addEventListener('click', (ev) => {
    if (ev.target.closest('[data-enter-dungeon]')) enterDungeon();
    else if (ev.target.closest('[data-spectate-dungeon]')) spectateDungeon();
  });
  // Screen-reader mirrors of the two dungeon actions (index.html #srEnterDungeon /
  // #srSpectateDungeon) — always in the a11y tree, so a blind player can find the
  // dungeon even though the sighted button is inside the hidden bank dialog.
  $('#srEnterDungeon')?.addEventListener('click', enterDungeon);
  $('#srSpectateDungeon')?.addEventListener('click', spectateDungeon);
  // Same lesson, same fix for the LOAN (v3.37.66, Josh: couldn't find the loan
  // button): the sighted 🏛️ Loan button also lives inside the hidden bank dialog,
  // so the item chooser never surfaced it. Always-present SR mirror → doRebuy()
  // (the same confirm-then-borrow flow the sighted button uses).
  $('#srLoanAbadar')?.addEventListener('click', () => doRebuy());
  $('#dungeonLeaveBtn')?.addEventListener('click', returnFromDungeon);
  // × kick on an AI party member — dismiss them from the dungeon run.
  $('#dungeonParty')?.addEventListener('click', (ev) => {
    const k = ev.target.closest?.('[data-dungeon-kick]');
    if (k) {
      ev.preventDefault();
      // v3.37.104 (Josh, silver-rabbit: "Binch just disappeared" — he had
      // dismissed her himself with a stray VoiceOver Enter mid-fight and never
      // knew): dismissing an ally is run-altering, so blind mode gets the same
      // two-tap confirm as Leave/Bail/Cancel — spoken WITH the ally's name.
      if (window.BlindMode?.isOn?.()) {
        const nick = ((state.dungeon && state.dungeon.party) || []).find(p => p.playerId === k.dataset.dungeonKick)?.nickname || 'this ally';
        const akey = 'kick:' + k.dataset.dungeonKick;
        const now = Date.now();
        if (!(_dactArm.act === akey && (now - _dactArm.ts) < 4000)) {
          _dactArm = { act: akey, ts: now };
          try { window.BlindMode.speak(`Hold on — press again to DISMISS ${nick} from the party.`, 'urgent'); } catch (_) {}
          return;
        }
        _dactArm = { act: null, ts: 0 };
      }
      socket.emit('dungeon:kick', { botId: k.dataset.dungeonKick }, (resp) => {
        if (!resp?.ok) toast(resp?.error || 'Could not dismiss ally', true);
      });
      return;
    }
    // A DOMINATED foe's card lives in the party row (Phase B) — clicking it still
    // TARGETS it like any enemy (heroes may cut a dominated foe down early).
    const domCard = ev.target.closest?.('[data-enemy]');
    if (domCard && !domCard.disabled) {
      const uid = domCard.dataset.enemy;
      const i = _dungeonSel.indexOf(uid);
      if (i >= 0) _dungeonSel.splice(i, 1);
      else { _dungeonSel.push(uid); if (_dungeonSel.length > 2) _dungeonSel.shift(); }
      emitAim(_dungeonSel[0] || null);
      renderDungeon();
      return;
    }
    // Click a party card to TARGET an ally — buffs / dispels aim at them
    // (invalid picks are refused with a reason; no pick = smart auto-cast).
    // Click again to deselect.
    const card = ev.target.closest?.('[data-ally]');
    if (!card) return;
    const pid = card.dataset.ally;
    _dungeonAllySel = (_dungeonAllySel === pid) ? null : pid;
    renderDungeon();
  });
  $('#dungeonEnemies')?.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-enemy]'); if (!b) return;
    const uid = b.dataset.enemy;
    const i = _dungeonSel.indexOf(uid);
    if (i >= 0) _dungeonSel.splice(i, 1);
    else { _dungeonSel.push(uid); if (_dungeonSel.length > 2) _dungeonSel.shift(); }
    emitAim(_dungeonSel[0] || null);   // telegraph the pick to the party
    renderDungeon();
  });
  $('#dungeonActions')?.addEventListener('click', (ev) => {
    // Spellbook expand/collapse (caster classes).
    if (ev.target.closest('[data-spellbook-toggle]')) { _spellbookOpen = !_spellbookOpen; renderDungeon(); return; }
    // Prepare (spell-loadout) picker expand/collapse — fetches the model on first open.
    if (ev.target.closest('[data-sbp-toggle]')) { _sbpOpen = !_sbpOpen; if (_sbpOpen) sbpickSend(); _sbpKeepScroll(renderDungeon); return; }   // ALWAYS re-fetch on open (v3.37.121) — a cached model goes stale across level-ups/deploys
    if (ev.target.closest('[data-dmp-toggle]')) { _dmpOpen = !_dmpOpen; if (_dmpOpen && !_dmpModel) dmpickSend(); _sbpKeepScroll(renderDungeon); return; }
    if (ev.target.closest('[data-pad-toggle]')) { _padOpen = !_padOpen; if (_padOpen) padpickSend(); _sbpKeepScroll(renderDungeon); return; }   // always refetch — the ability list shifts with level/loadout
    const b = ev.target.closest('[data-dact]'); if (!b || b.disabled) return;
    const act = b.dataset.dact;
    // RUN-ENDING BUTTONS need a two-tap confirm IN BLIND MODE (Josh, run brave-walnut:
    // pressing Enter at an ally-pick prompt "just exited me out of the dungeon"). Cause:
    // VoiceOver's Return activates whatever button holds its cursor, and Leave / Bail /
    // Cancel are one-click exits — so a stray Enter during a spoken prompt nukes the run.
    // First click just ARMS + warns; a second click on the SAME action within 4s executes.
    // Sighted play is untouched (guard only when blind mode is on).
    const DESTRUCTIVE = { leave: 'leave the dungeon', bail: 'bail out with your share', cancel: 'cancel the whole run for everyone' };
    if (DESTRUCTIVE[act] && window.BlindMode?.isOn?.()) {
      const now = Date.now();
      if (!(_dactArm.act === act && (now - _dactArm.ts) < 4000)) {
        _dactArm = { act, ts: now };
        try { window.BlindMode.speak(`Hold on — press again to confirm: ${DESTRUCTIVE[act]}.`, 'urgent'); } catch (_) {}
        return;
      }
      _dactArm = { act: null, ts: 0 };   // confirmed — fall through and execute
    }
    if (act === 'attack')       dungeonAction('attack', { targetUid: _dungeonSel[0] });
    else if (act === 'attackmelee')  dungeonAction('attack', { targetUid: _dungeonSel[0], mode: 'melee' });
    else if (act === 'attackranged') dungeonAction('attack', { targetUid: _dungeonSel[0], mode: 'ranged' });
    else if (act === 'ability') {
      const payload = { slot: Number(b.dataset.slot) || 0, targetUid: _dungeonSel[0], targetUids: _dungeonSel.slice(0, 6), allyUid: _dungeonAllySel || undefined, mode: b.dataset.mode || undefined };
      // Inquisitor Bane declares a creature TYPE: take it from the selected foe
      // (if any). With nothing selected the server auto-picks the commonest type.
      if (b.dataset.abkey === 'bane') {
        const sel = (state.dungeon?.enemies || []).find(e => e.uid === _dungeonSel[0] && e.alive);
        if (sel && sel.type) payload.baneType = sel.type;
      }
      dungeonAction('ability', payload); _spellbookOpen = false;
    }
    else if (act === 'cantrip') dungeonAction('cantrip', { key: b.dataset.cankey });   // switch at-will element — free, any time
    else if (act === 'metamagic') dungeonAction('metamagic', { key: b.dataset.mmkey });   // toggle a metamagic on/off (spontaneous casters)
    else if (act === 'sbpick')  sbpickSend({ toggle: b.dataset.sbkey });   // toggle a spell in the loadout picker (server enforces slot caps)
    else if (act === 'dmpick')  dmpickSend({ toggle: b.dataset.dmkey });   // toggle a domain (server enforces the 2/1 cap)
    else if (act === 'padpick') padpickSend({ toggle: b.dataset.padkey }); // hide/show a pad ability (instant — the pad renumbers)
    else if (act === 'door')    dungeonAction('door');
    else if (act === 'bail')    dungeonAction('bail');
    else if (act === 'join')    enterDungeon();        // spectator → combatant
    else if (act === 'spectate') bailToSpectate();     // combatant → spectator (keeps watching)
    else if (act === 'leave')   returnFromDungeon();   // self bails + back to table
    else if (act === 'cancel')  cancelDungeon();       // force-end the whole run
    else if (act === 'resetHelpers') dungeonAction('resetHelpers');   // lower AI helpers to my level (gear/gold untouched)
    // Clear the target pick only after a LIVE action — an off-turn click QUEUES,
    // and clearing then meant a replacement queue went out target-less (the spell
    // fired at the auto-pick, not the selected foe — Tobias, 2026-07-02).
    const _live = !!(state.dungeon && state.dungeon.turn && state.me && state.dungeon.turn.id === state.me.player_id);
    if ((act === 'attack' || act === 'attackmelee' || act === 'attackranged' || act === 'ability') && _live) _dungeonSel = [];
  });
  // The Spellbook is a popover that overlays the other action buttons, so it
  // must always be dismissable: a click anywhere outside its wrap — or Escape —
  // closes it. (This is what keeps an open popover from soft-locking the action
  // bar now that it can stay open off-turn for viewing.)
  document.addEventListener('click', (ev) => {
    if (!_spellbookOpen || document.body.dataset.screen !== 'dungeon') return;
    if (ev.target.closest('.dungeon__sb-wrap')) return;   // inside the spellbook/toggle — keep it
    _spellbookOpen = false;
    renderDungeon();
  });
  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape' && _spellbookOpen && document.body.dataset.screen === 'dungeon') {
      _spellbookOpen = false;
      renderDungeon();
    }
  });
  // The Prepare (loadout) popover follows the same dismissal rules as the
  // Spellbook viewer: click anywhere outside its wrap — or Escape — closes it.
  document.addEventListener('click', (ev) => {
    if (!_sbpOpen || document.body.dataset.screen !== 'dungeon') return;
    if (ev.target.closest('.dungeon__sbp-wrap')) return;   // inside the picker/toggle — keep it
    _sbpOpen = false;
    renderDungeon();
  });
  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape' && _sbpOpen && document.body.dataset.screen === 'dungeon') {
      _sbpOpen = false;
      renderDungeon();
    }
  });
  // The Domain popover follows the same dismissal rules.
  document.addEventListener('click', (ev) => {
    if (!_dmpOpen || document.body.dataset.screen !== 'dungeon') return;
    if (ev.target.closest('.dungeon__dmp-wrap')) return;   // inside the picker/toggle — keep it
    _dmpOpen = false;
    renderDungeon();
  });
  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape' && _dmpOpen && document.body.dataset.screen === 'dungeon') {
      _dmpOpen = false;
      renderDungeon();
    }
  });
  // The numpad-manager popover follows the same dismissal rules.
  document.addEventListener('click', (ev) => {
    if (!_padOpen || document.body.dataset.screen !== 'dungeon') return;
    if (ev.target.closest('.dungeon__pad-wrap')) return;   // inside the picker/toggle — keep it
    _padOpen = false;
    renderDungeon();
  });
  // Sighted numpad-key selects (PAD MAP v2): a change pins that key ('' = Auto).
  document.addEventListener('change', (ev) => {
    const sel = ev.target.closest && ev.target.closest('[data-pad-slot]');
    if (!sel) return;
    padpickSend({ assign: { slot: parseInt(sel.dataset.padSlot, 10), key: sel.value } });
  });
  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape' && _padOpen && document.body.dataset.screen === 'dungeon') {
      _padOpen = false;
      renderDungeon();
    }
  });
  // The recruit picker now centers on screen (modal-like with a dim backdrop), so
  // it must be dismissable by clicking outside it or pressing Escape.
  const closeRecruit = () => {
    _recruitOpen = false;
    const pop = $('#dungeonRecruit')?.querySelector('.dungeon__recruit-pop');
    if (pop) pop.classList.remove('is-open');
    const tog = $('#dungeonRecruit')?.querySelector('[data-recruit-toggle]');
    if (tog) tog.setAttribute('aria-expanded', 'false');
  };
  document.addEventListener('click', (ev) => {
    if (!_recruitOpen || document.body.dataset.screen !== 'dungeon') return;
    if (ev.target.closest('.dungeon__recruit')) return;   // inside the panel/popover/toggle — keep it
    closeRecruit();
  });
  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape' && _recruitOpen && document.body.dataset.screen === 'dungeon') closeRecruit();
  });
  $('#dungeonRecruit')?.addEventListener('click', (ev) => {
    if (ev.target.closest('[data-recruit-toggle]')) {
      _recruitOpen = !_recruitOpen;
      const pop = $('#dungeonRecruit')?.querySelector('.dungeon__recruit-pop');
      if (pop) pop.classList.toggle('is-open', _recruitOpen);
      const tog = $('#dungeonRecruit')?.querySelector('[data-recruit-toggle]');
      if (tog) tog.setAttribute('aria-expanded', String(_recruitOpen));
      return;
    }
    if (ev.target.closest('[data-recruit-random]')) {
      _recruitFocus = { kind: 'bar' };   // rebuild incoming — land VO back on the 🤝 toggle
      socket.emit('dungeon:recruitRandom', null, (resp) => {
        if (!resp?.ok) { toast(resp?.error || 'Could not hire helpers', true); return; }
        toast(`🎲 Hired ${resp.hired} random ${resp.hired === 1 ? 'helper' : 'helpers'} (50g each).`);
      });
      return;
    }
    if (ev.target.closest('[data-recruit-last]')) {
      let ids = []; try { ids = JSON.parse(localStorage.getItem('fp_lastDunParty') || '[]'); } catch (_) {}
      if (!ids.length) { toast('No remembered party yet — finish a run with allies first.', true); return; }
      // Hire one at a time (chained acks) so each fee debits before the next check.
      const hire = (i, ok) => {
        // Re-arm the VO pin on EVERY step — each hire's state push rebuilds the panel,
        // including the push that lands after the terminal call. The Last-party button
        // itself disappears once they're hired, so 'bar' → the 🤝 toggle.
        _recruitFocus = { kind: 'bar' };
        if (i >= ids.length) { toast(ok ? `↻ Recruited ${ok} of ${ids.length} from your last party.` : 'Could not recruit your last party.', !ok); return; }
        socket.emit('dungeon:recruit', { botId: ids[i] }, (resp) => hire(i + 1, ok + (resp && resp.ok ? 1 : 0)));
      };
      hire(0, 0);
      return;
    }
    const b = ev.target.closest('[data-recruit]'); if (!b) return;
    // Remember WHICH card was clicked and where it sat in the grid — the hired ally
    // vanishes from the recruitable list, so the rebuild pins focus to the card that
    // slid into that spot (the natural "next candidate" when hiring several in a row).
    const _cards = [...$('#dungeonRecruit').querySelectorAll('[data-recruit]')];
    _recruitFocus = { kind: 'card', id: b.dataset.recruit, idx: Math.max(0, _cards.indexOf(b)) };
    socket.emit('dungeon:recruit', { botId: b.dataset.recruit }, (resp) => {
      if (resp && resp.ok === false) toast(resp.error || 'Could not recruit', true);
    });
  });
  // Dungeon party chat — mirrors the poker chat form. The message round-trips
  // through dungeon:say and shows up in everyone's log via the state broadcast.
  $('#dungeonChatForm')?.addEventListener('submit', (ev) => {
    ev.preventDefault();
    const input = $('#dungeonChatInput');
    if (!input) return;
    const text = input.value.trim();
    if (!text) return;
    socket.emit('dungeon:say', { text }, (resp) => {
      if (resp?.ok) {
        input.value = '';
        // Blind players land back in combat after talking — Backslash brought them
        // here, a sent message bounces them out so the dungeon hotkeys work again.
        if (window.BlindMode?.isOn?.()) { try { input.blur(); } catch (_) {} window.BlindMode.speak('Message sent.', 'urgent'); }
      } else toast(resp?.error || 'Could not send', true);
    });
  });
  // Escape inside the message field = bail back to the dungeon without sending
  // (blind players use Backslash to enter, Escape to leave). The dungeon keydown
  // handler bails while an INPUT is focused, so this is the only listener that sees it.
  $('#dungeonChatInput')?.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') {
      ev.preventDefault();
      ev.target.value = '';
      try { ev.target.blur(); } catch (_) {}
      if (window.BlindMode?.isOn?.()) window.BlindMode.speak('Cancelled. Back to the dungeon.', 'urgent');
    }
  });
  $('#dungeonLoot')?.addEventListener('click', (ev) => {
    const dr = ev.target.closest('[data-dact]');
    if (dr) { const a = dr.dataset.dact; if (a === 'roll') dungeonAction('lootroll', { roll: true }); else if (a === 'pass') dungeonAction('lootroll', { roll: false }); return; }
    const eq = ev.target.closest('[data-loot-equip]');
    const ho = ev.target.closest('[data-loot-hock]');
    if (eq) dungeonAction('equip', { idx: Number(eq.dataset.lootEquip) });
    else if (ho) dungeonAction('hock', { idx: Number(ho.dataset.lootHock) });
  });
  // Keyboard play on the dungeon screen (mouse-free; aids blind players):
  //   1-9 target an enemy · A attack · L lightning · S stink · O/Enter door · B bail
  document.addEventListener('keydown', (e) => {
    if (document.body.dataset.screen !== 'dungeon') return;
    // v3.37.189 KEY TRACE (Josh: 'tab is not working in the bloodline/domain spell (V) menu… in combat'). Tab and the
    // arrows DO step through V on this build in every state tried here, so the cause is on his machine and unseen.
    // With blind mode on, each dungeon key is noted to the blind log BEFORE any guard below can drop it: the key, the
    // element that had focus, any modifier, the open menu and the run status. A key typed into a text field is noted
    // without the key itself.
    if (window.BlindMode?.isOn?.() && !e.repeat) {
      try {
        const _tg = e.target?.tagName || '?', _typing = (_tg === 'INPUT' || _tg === 'TEXTAREA' || _tg === 'SELECT' || !!e.target?.isContentEditable);
        const _open = [_dunVsp && 'V', _dunSbMode && 'Spellbook', _dunSbp && 'K', _dunDmp && 'Domains', _dunProg && 'X', _dunMmMenu && 'G', _dunPadAssign && 'N-assign', _dunPad && 'N', _dunEnemyMode && 'E', _dunSessionMode && 'Session', _dunTarget && 'Target', _dunAllyPick && 'AllyPick', _dunDispelPick && 'DispelPick', _dunModePick && 'ModePick', _dunRacial && 'Racial', _dunManeuvers && 'Maneuvers', _dunImbuedMode && 'Imbued', _blindHelp && 'Help'].filter(Boolean).join('+') || 'none';
        window.BlindMode.log?.('key', _typing ? '(typing)' : e.key, 'on ' + _tg + ((e.metaKey || e.ctrlKey || e.altKey) ? ' +modifier' : ''), 'menu ' + _open, 'status ' + (state.dungeon?.status || '?'));
      } catch (_) {}
    }
    const tag = e.target?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target?.isContentEditable) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const d = state.dungeon; if (!d) return;
    const k = (e.key || '').toLowerCase();
    // ----- Blind keyboard play (only when blind mode is on; the sighted scheme
    //       below never runs in blind mode — the branch ends with a hard return).
    //       1 = Attack, 2..N = abilities, 0 = open door (row or numpad), B = bail,
    //       . = cancel run (confirm), ? = help mode (speak keys without firing). -----
    if (window.BlindMode?.isOn?.()) {
      if (e.key !== '.') _dunCancelArm = 0;   // any non-"." key aborts a pending cancel-run confirm
      if (e.key === '?') { e.preventDefault(); _blindHelp = !_blindHelp; window.BlindMode.speak(`Help mode ${_blindHelp ? 'on' : 'off'}.`, 'urgent'); return; }
      const sayU = (t) => window.BlindMode.speak(t, 'urgent');
      // Backslash = jump INTO the dungeon message field. A blind player can't mouse
      // over to the chat box mid-combat (Josh, playing with Harry over dungeon
      // messaging), so this drops focus straight into it: type, Enter sends and
      // bounces you back to combat, Escape cancels. (\\ is otherwise unused in the
      // dungeon, and the INPUT-focus guard above means it never fires combat keys.)
      if (e.key === '\\') {
        e.preventDefault();
        if (_blindHelp) { sayU('Backslash: open the message field to type to the party. Enter sends, Escape cancels.'); return; }
        const input = document.getElementById('dungeonChatInput');
        if (!input) { sayU('No message field here.'); return; }
        input.focus(); try { input.select(); } catch (_) {}
        sayU('Message field. Type your message, Enter to send, Escape to cancel.');
        return;
      }
      // Order foes by CR (highest threat first) for blind enumeration + targeting,
      // so "enemy 1" is always the most dangerous. Handles fractional CRs ("1/3").
      const crNum = (cr) => { const s = String(cr ?? ''); if (s.includes('/')) { const p = s.split('/'); const a = parseFloat(p[0]), b = parseFloat(p[1]); return b ? a / b : 0; } const n = parseFloat(s); return Number.isFinite(n) ? n : 0; };
      const byCr = (a, b) => crNum(b.cr) - crNum(a.cr);
      // TARGETABLE foes only (v3.37.64, Josh): ally SUMMONS live in d.enemies (flagged
      // `summoned`) and a big devil sorts FIRST by CR — so the blind target picker led
      // with Jason's own devil, which the server then refuses to attack. Pure time-waste.
      // Darkness-shrouded foes are equally untargetable (the sighted grid disables both).
      const aliveE = (d.enemies || []).filter(x => x.alive && !x.summoned && !x.darkened).sort(byCr);
      const enemyDesc = (en, i) => {
        const c = (en.conditions || []).map(x => String(x.label || '').toLowerCase()).filter(Boolean);
        let s = `${i + 1}: ${en.name}, ${Math.max(0, en.hp | 0)} of ${en.maxHp | 0} HP`;
        if (en.flying) s += ', flying';
        if (en.boss) s += ', boss';
        if (en.cr) s += `, CR ${en.cr}`;   // CR lives in the INSPECTOR (Josh 2026-07-05), not the quick target list
        if (en.drDesc) s += `, ${en.drDesc}`;   // e.g. "DR 15/bludgeoning — slashing glances off" (why hits run low)
        if (c.length) s += ', ' + c.join(', ');
        return s;
      };
      const meId = state.me?.player_id;
      const meM = (d.party || []).find(m => m.playerId === meId) || {};
      const kit = meM.kit || { atwill: { name: 'Attack' }, abilities: [] };
      const myTurn = d.status === 'combat' && d.turn && d.turn.kind === 'party' && d.turn.id === meId;
      // ----- Metamagic menu (G) — blind access to the metamagic toggles -------
      // A spontaneous caster (e.g. Olbryn) toggles metamagic feats before casting.
      // Blind players had no way to reach the on-screen toggle buttons (Josh, L20
      // sorcerer). G opens/closes a little menu; while it's open a number toggles
      // that feat on/off. The toggles re-level the next damaging spell, same as the UI.
      // ----- Prepare-spells (spell loadout) menu — S ---------------------------
      // Two levels, mirroring the metamagic G-menu: S opens and speaks a per-
      // level summary ("level 2, 3 of 4 prepared"); a NUMBER picks a spell level
      // and lists its spells; then numbers TOGGLE spells in/out (the server
      // enforces slot caps and speaks refusals); 0 backs up to the level list;
      // Escape closes. Changes save instantly and land at the NEXT DOOR.
      const _sbpLvls = (mdl) => {
        const set = new Set(); for (const s of (mdl.pool || [])) set.add(s.slvl);
        return [...set].sort((a, b) => a - b);
      };
      // ALPHABETICAL within each level (Josh) — the numbers follow this order.
      const _sbpAt = (mdl, L) => (mdl.pool || []).filter(s => s.slvl === L).slice().sort((a, b) => String(a.name).localeCompare(String(b.name)));
      const _sbpPicked = (mdl, s) => mdl.spont ? (mdl.known || []).includes(s.key) : (((mdl.prepared || {})[s.slvl]) || []).includes(s.key);
      const _sbpSpeakLevels = () => {
        const mdl = _sbpModel; if (!mdl) { sayU('Still loading your spell list.'); return; }
        const parts = _sbpLvls(mdl).map(L => {
          const at = _sbpAt(mdl, L);
          const picked = at.filter(s => _sbpPicked(mdl, s)).length;
          const cap = (mdl.caps && mdl.caps[L] != null) ? (mdl.caps[L] | 0) : null;   // v3.37.164: spontaneous casters have a spells-KNOWN cap too
          return mdl.spont ? `level ${L}, ${picked}${cap != null ? ` of ${cap} known` : ' known'}` : `level ${L}, ${cap != null ? `${cap} castings, ` : ''}${picked} prepared`;
        });
        // v3.37.183 (Josh: 'is there any merit to moving bloodline spells to the V key… and domain spells there too… and
        // then this is your main spell loadout'): the always-on spells are no longer read out here — one pointer to V.
        const nD = mdl.spont ? 0 : (mdl.domainSpells || []).length, nB = (mdl.bloodSpells || []).length;
        const apart = nD ? ` Your ${nD} domain spells are always ready and are kept out of this list — the V key reads and casts them.` : nB ? ` Your ${nB} bloodline spells are always known and are kept out of this list — the V key reads and casts them.` : '';
        if (mdl.spont) { sayU(`Spells known: ${parts.join('; ')}. Those are the spells you may KNOW at each level — a hard limit: forget one to learn another. Your castings per room are separate: ${Object.keys(mdl.slots || {}).map(L => `level ${L}, ${mdl.slots[L]}`).join('; ')}.${apart} Press a level number (or Tab through the levels), Escape to close.`); return; }
        // v3.37.183 (Josh: 'it's still rather confusing knowing what you're preparing. It's still unknown to me if I
        // have seven slots, if I can prepare more than one slot of the same spell, or if I have to carry four spells'):
        // the rule now comes FIRST, in plain words — in full the first time, in one line after that.
        const rule = _sbpRuleSaid ? 'For each level: its castings per room, then how many different spells you have prepared there.' : 'How it works: every spell level gives you a number of castings per room. You may prepare up to that many DIFFERENT spells at the level — fewer is fine — and any prepared spell can be cast again and again until that level\'s castings run out. Never prepare the same spell twice; there is no need.';
        _sbpRuleSaid = true;
        sayU(`Prepare spells. ${rule} ${parts.join('; ')}.${apart} Press a level number (or Tab through the levels), Escape to close.`);
      };
      const _sbpSpeakLevel = (L) => {
        const mdl = _sbpModel; if (!mdl) return;
        const at = _sbpAt(mdl, L);
        const capL = (mdl.caps && mdl.caps[L] != null) ? (mdl.caps[L] | 0) : null;
        const nP = at.filter(s => _sbpPicked(mdl, s)).length;
        sayU(`Level ${L}${capL != null ? (mdl.spont ? ` — you know ${nP} of ${capL}` : ` — ${capL} castings per room, and ${nP} of ${capL} different spells prepared`) : ''}: ` + at.map((s, i) => `${i + 1} ${s.name}, ${_sbpPicked(mdl, s) ? (mdl.spont ? 'known' : 'prepared') : 'available'}`).join('; ') + '. Number toggles; Tab or arrows step one at a time, Enter toggles the one you are on; 0 goes back, Escape closes.');
      };
      // One toggle path for BOTH the number keys and Tab+Enter (Josh 2026-07-16: "being
      // able to tab through and see what the possibilities are would be helpful... right
      // now you have to listen and memorize the entire list, and if you don't, you're
      // fucked"). Feedback carries the slot count — his "how many prepared in this level".
      const _sbpToggle = (sp, L) => {
        sbpickSend({ toggle: sp.key }, (m2) => {
          const on = m2.spont ? (m2.known || []).includes(sp.key) : (((m2.prepared || {})[L]) || []).includes(sp.key);
          const at = _sbpAt(m2, L);
          const cnt = at.filter(s => m2.spont ? (m2.known || []).includes(s.key) : (((m2.prepared || {})[L]) || []).includes(s.key)).length;
          const cap = (m2.caps && m2.caps[L] != null) ? (m2.caps[L] | 0) : null;
          sayU(`${sp.name} ${on ? (m2.spont ? 'known' : 'prepared') : 'removed'}. ${m2.spont ? `${cnt}${cap != null ? ` of ${cap}` : ''} known at level ${L}` : `Level ${L}: ${cnt} of ${cap} different spells prepared${cnt >= cap ? ', full' : `, room for ${cap - cnt} more`}`}. ${m2.live ? 'Ready now.' : 'Takes effect at the next door.'}`);   // v3.37.182 (Josh: 'it says it'll take effect next room. That does not happen'): between fights the server applies it at once and says so
        });
      };
      if (_dunSbp) {
        if (e.key === 'Escape') { e.preventDefault(); _dunSbp = null; sayU('Prepare menu closed.'); return; }
        if (k === '0') { e.preventDefault(); _dunSbp.lvl = null; _dunSbp.idx = -1; _sbpSpeakLevels(); return; }
        // TAB browses the current level's spells ONE at a time (Shift-Tab back), so
        // nothing has to be memorized and spells past #9 are reachable; ENTER toggles
        // the one under the cursor. Same browse pattern as the V domain menu.
        if ((e.key === 'Tab' || e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Home' || e.key === 'End') && _dunSbp.lvl == null) {
          // v3.37.142 (Josh: 'the arrow keys do not work in the spell menu'): the LEVEL
          // stage only answered to digits — arrows now browse the levels too, Enter opens.
          e.preventDefault();
          const mdl2 = _sbpModel; if (!mdl2) { sayU('Still loading your spell list.'); return; }
          const lvls = _sbpLvls(mdl2); const nL = lvls.length;
          if (!nL) { sayU('No spell levels yet.'); return; }
          _dunSbp.lidx = _dunSbp.lidx == null ? -1 : _dunSbp.lidx;
          if (e.key === 'Home') _dunSbp.lidx = 0; else if (e.key === 'End') _dunSbp.lidx = nL - 1;
          else _dunSbp.lidx = ((_dunSbp.lidx + ((e.shiftKey || e.key === 'ArrowUp') ? -1 : 1)) % nL + nL) % nL;
          const Lx = lvls[_dunSbp.lidx];
          const atx = _sbpAt(mdl2, Lx);
          const pickedx = atx.filter(sp2 => _sbpPicked(mdl2, sp2)).length;
          const capx = mdl2.spont ? null : (((mdl2.caps || {})[Lx]) | 0);
          sayU(`Level ${Lx}, ${capx != null ? `${capx} castings, ${pickedx} prepared` : `${pickedx} known`}. Enter to open it.`);
          return;
        }
        if (e.key === 'Enter' && _dunSbp.lvl == null && _dunSbp.lidx != null && _dunSbp.lidx >= 0) {
          e.preventDefault();
          const mdl2 = _sbpModel; const lvls = mdl2 ? _sbpLvls(mdl2) : [];
          const Lx = lvls[_dunSbp.lidx];
          if (Lx != null) { _dunSbp.lvl = Lx; _dunSbp.idx = -1; _sbpSpeakLevel(Lx); }
          return;
        }
        if ((e.key === 'Tab' || e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Home' || e.key === 'End') && _dunSbp.lvl != null) {   // v3.37.134 (Josh): arrows + Home/End in every browse menu
          e.preventDefault();
          const mdl = _sbpModel;
          const at = mdl ? _sbpAt(mdl, _dunSbp.lvl) : [];
          if (!at.length) { sayU('Still loading your spell list.'); return; }
          const n = at.length;
          if (e.key === 'Home') _dunSbp.idx = 0; else if (e.key === 'End') _dunSbp.idx = n - 1;
          else _dunSbp.idx = (((_dunSbp.idx == null ? -1 : _dunSbp.idx) + ((e.shiftKey || e.key === 'ArrowUp') ? -1 : 1)) % n + n) % n;
          const sp = at[_dunSbp.idx];
          const picked = _sbpPicked(mdl, sp);
          sayU(`${_dunSbp.idx + 1}, ${sp.name}, ${picked ? (mdl.spont ? 'known' : 'prepared') : 'available'}. Enter to ${picked ? 'remove' : (mdl.spont ? 'learn' : 'prepare')}.`);
          return;
        }
        if (e.key === 'Enter' && _dunSbp.lvl != null && _dunSbp.idx != null && _dunSbp.idx >= 0) {
          e.preventDefault();
          const mdl = _sbpModel;
          const sp = mdl && _sbpAt(mdl, _dunSbp.lvl)[_dunSbp.idx];
          if (!sp) { sayU('Still loading your spell list.'); return; }
          _sbpToggle(sp, _dunSbp.lvl);
          return;
        }
        if (/^[1-9]$/.test(k)) {
          e.preventDefault();
          const mdl = _sbpModel;
          if (!mdl) { sayU('Still loading your spell list.'); return; }
          if (_dunSbp.lvl == null) {
            const L = parseInt(k, 10);
            if (!(mdl.pool || []).some(s => s.slvl === L)) { sayU(`No level ${L} spells.`); return; }
            _dunSbp.lvl = L; _dunSbp.idx = -1; _sbpSpeakLevel(L);
            return;
          }
          const L = _dunSbp.lvl;
          const sp = _sbpAt(mdl, L)[parseInt(k, 10) - 1];
          if (!sp) { sayU(`No spell ${k} at level ${L}. Tab steps through them all.`); return; }
          _sbpToggle(sp, L);
          return;
        }
      }
      // K (spell KIT) — NOT S: S is the global "stop talking" key, and the first
      // Prepare build sat on it — Josh pressed S to silence a report and silently
      // un-prepared spells instead (2026-07-03). K is free in the dungeon.
      // ----- Inventory readout — I (v3.37.127, Josh: 'Can we map letter I to read
      // out my inventory. So I know if I have a +5 or +1 ring etc?') ------------
      if (k === 'i') {
        e.preventDefault();
        if (_blindHelp) { sayU('I: inventory. Speaks your magic items and their bonuses — weapon, armor, ring, cloak and the rest.'); return; }
        const _gearTxt = dungeonGearTip(meM.gear);
        const _wpn = (meM.weapon && meM.weapon.name) || meM.weaponName || null;
        sayU(`Inventory: ${_wpn ? `wielding ${_wpn}. ` : ''}${_gearTxt}.`);
        return;
      }
      if (k === 'k') {
        e.preventDefault();
        if (_blindHelp) { sayU('K: prepare spells, your spell kit. Press a level number, then a number toggles a spell — or Tab steps through the level one spell at a time and Enter toggles the one you are on. Changes are ready at once between fights; in a fight they land at the next door. If you prepare spells: each spell level gives you a number of castings per room, and you may prepare up to that many different spells there. Any prepared spell can be cast again and again until the castings run out, so never prepare one twice. Domain and bloodline spells are always ready; they are read and cast from the V key.'); return; }
        if (!kit.caster) { sayU('Your class has no spells to prepare.'); return; }
        if (_dunSbp) { _dunSbp = null; sayU('Prepare menu closed.'); return; }
        _dunSbp = { lvl: null, idx: -1 }; _dunVsp = false; _dunVspIdx = -1;
        // v3.37.121 (Josh, blessed-puffin: "Level 15 cleric. No true site? Doesn't
        // appear in the prepare menu at all"): the loadout model was fetched ONCE and
        // cached for the tab's whole life, so spells unlocked by LEVEL-UPS mid-run
        // (level 1 → 15 in one delve!) and spells added by a deploy never reached
        // the menu. ALWAYS re-fetch on open — the model is tiny and the fetch is fast.
        sayU('Opening your spell loadout.');
        sbpickSend({}, () => { if (_dunSbp && _dunSbp.lvl == null) _sbpSpeakLevels(); });
        return;
      }
      // ----- Domain menu — V (Domains Phase C) -------------------------------
      // V opens and speaks EVERY domain numbered, with your current picks. Numbers
      // 1-9 toggle directly; TAB steps through the WHOLE list (Shift-Tab back) and
      // ENTER toggles the one you're on. The catalog outgrew the number row — 11
      // domains, and Jason's auto-picked Fire and Law sat at #10 and #11, literally
      // UNREACHABLE: with both slots full every other pick refused with "drop one
      // first" and Josh was hard-stuck (2026-07-15). The server enforces the
      // cleric-2 / inquisitor-1 cap and speaks the refusal; Escape closes. Changes
      // land at the NEXT ROOM (the pad shows this room's ACTIVE domains until then).
      // v3.37.184 (Josh: 'Let's try moving domain and bloodline spells under the V key. That way it's very clearly
      // defined to the user. These are not part of your normal spell loadout'): V is now where those spells are CAST.
      // The server flags each one (`apart`: 'domain' | 'bloodline'); the Spellbook further down leaves them out.
      const _vSpells = (kit.abilities || []).filter(a => a.slvl != null && a.apart).slice().sort((a, b) => ((a.slvl || 0) - (b.slvl || 0)) || String(a.name).localeCompare(String(b.name)));
      const _vKind = _vSpells.some(a => a.apart === 'domain') ? 'Domain' : 'Bloodline';
      const _vspSpeak = () => sayU(`${kit.apartLabel ? kit.apartLabel + '. ' : ''}${_vKind} spells — ${_vKind === 'Domain' ? 'always ready' : 'always known'}, and cast from here, not from your Spellbook: ${_vSpells.map((sp, i) => `${i + 1} ${sp.name}, level ${sp.slvl}${sp.available === false ? ', no slots' : ''}`).join('; ')}. Press a number to cast, or Tab through them and Enter casts the one you are on.${kit.domainsMax ? ' 0 changes your domains.' : ''} Escape closes.`);
      const _dmpSpeak = () => {
        const mdl = _dmpModel; if (!mdl) { sayU('Still loading your domains.'); return; }
        const list = (mdl.domains || []).map((d, i) => `${i + 1} ${d.name}${d.picked ? ', picked' : ''}`).join('; ');
        const mine = (mdl.domains || []).filter(d => d.picked).map(d => d.name);   // v3.37.183: your picks come FIRST (v3.37.184: the spells they grant are read and cast one step up, on V itself)
        sayU(`Domains — choose ${mdl.max}, ${mine.length} picked${mine.length ? `: ${mine.join(' and ')}` : ''}. All domains: ${list}. Numbers 1 through 9 toggle; Tab steps through them all, Enter toggles the one you are on; Escape closes. Changes take effect next room — your number pad keeps this room's domains until then.`);
      };
      const _dmpToggle = (d) => {
        dmpickSend({ toggle: d.key }, (m2) => {
          const now = (m2.picks || []).includes(d.key);
          sayU(`${d.name} ${now ? 'picked' : 'dropped'}. ${(m2.picks || []).length} of ${m2.max} picked. Takes effect next room.`);
        });
      };
      if (_dunDmp) {
        if (e.key === 'Escape') { e.preventDefault(); _dunDmp = false; _dunDmpIdx = -1; sayU('Domain menu closed.'); return; }
        if ((e.key === 'Tab' || e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Home' || e.key === 'End')) {
          e.preventDefault();
          const mdl = _dmpModel;
          if (!mdl || !(mdl.domains || []).length) { sayU('Still loading your domains.'); return; }
          const n = mdl.domains.length;
          if (e.key === 'Home') _dunDmpIdx = 0; else if (e.key === 'End') _dunDmpIdx = n - 1;
          else _dunDmpIdx = ((_dunDmpIdx + ((e.shiftKey || e.key === 'ArrowUp') ? -1 : 1)) % n + n) % n;
          const d = mdl.domains[_dunDmpIdx];
          sayU(`${_dunDmpIdx + 1}, ${d.name}${d.picked ? ', picked' : ''}. Enter to ${d.picked ? 'drop' : 'pick'}.`);
          return;
        }
        if (e.key === 'Enter' && _dunDmpIdx >= 0) {
          e.preventDefault();
          const mdl = _dmpModel;
          const d = mdl && (mdl.domains || [])[_dunDmpIdx];
          if (!d) { sayU('Still loading your domains.'); return; }
          _dmpToggle(d);
          return;
        }
        if (/^[1-9]$/.test(k)) {
          e.preventDefault();
          const mdl = _dmpModel;
          if (!mdl) { sayU('Still loading your domains.'); return; }
          const d = (mdl.domains || [])[parseInt(k, 10) - 1];
          if (!d) { sayU(`No domain ${k}.`); return; }
          _dmpToggle(d);
          return;
        }
      }
      if (k === 'v') {
        e.preventDefault();
        if (_blindHelp) { sayU('V: domain and bloodline spells. The spells your domains or your bloodline give you are always ready, and they live here, not in your Spellbook. Press V, then a number casts one — or Tab steps through them and Enter casts the one you are on. To choose domains, a cleric presses V and then 0, an inquisitor presses V: a number toggles a domain, and the change lands at the next room.'); return; }
        if (_dunVsp) { _dunVsp = false; _dunVspIdx = -1; sayU(`${_vKind} spells closed.`); return; }
        if (_dunDmp) { _dunDmp = false; _dunDmpIdx = -1; sayU('Domain menu closed.'); return; }
        if (_vSpells.length) {
          // v3.37.184: the always-on spells are cast from here (the handler sits below castSpell, by the Spellbook's).
          _dunSbMode = false; _dunSbLevel = null; _dunSbIdx = -1; _dunSbp = null;
          _dunVsp = true; _dunVspIdx = -1;
          _vspSpeak();
          return;
        }
        if (!kit.domainsMax) {
          // No always-on spells on the pad right now (no bloodline, or none at this level yet): say what there is.
          if (!kit.caster) { sayU((kit.abilities || []).some(a => a.key === 'bl_info') ? 'Your bloodline is on your number pad: press its entry to hear what it grants.' : 'Your class has no domains or bloodline spells.'); return; }
          sbpickSend({}, (mdl) => {
            if (!mdl.bloodlineClass) { sayU('Your class has no domains or bloodline spells.'); return; }
            if (!mdl.bloodline || mdl.bloodline === 'none') { sayU('You have no bloodline. Choose one with the bloodline picker beside your class in your profile; it applies to your next run.'); return; }
            const bs = (mdl.bloodSpells || []).slice().sort((a, b) => (a.slvl || 0) - (b.slvl || 0));
            sayU(`Bloodline: ${mdl.bloodlineName || mdl.bloodline}. ${bs.length ? `Bloodline spells — always known, they use none of your picks and cannot be forgotten: ${bs.map(b => `${b.name}${b.slvl ? `, level ${b.slvl}` : ''}`).join('; ')}. They will be castable from this key at the next door.` : 'No bloodline spells yet at your level.'} Your bloodline powers are on your number pad. To change bloodline, use the picker beside your class in your profile; it applies to your next run.`);
          });
          return;
        }
        _dunDmp = true; _dunDmpIdx = -1;
        if (_dmpModel) _dmpSpeak();
        else { sayU('Opening your domains.'); dmpickSend({}, () => { if (_dunDmp) _dmpSpeak(); }); }
        return;
      }
      // ----- Numpad manager — N: MOVED below the pad build (v3.37.95). The v2
      // slot-assignment menu (Josh's own design) needs `naturalActions` /
      // `blindActions`, which are const-declared further down this handler —
      // referencing them here would be a temporal-dead-zone crash. -----
      // ----- Transcript — T (v3.37.103): the in-game door to this run's full
      // written play-by-play. Opens the plain-text page in a new tab; VoiceOver
      // reads it like a book. Works mid-run (transcript so far) and after.
      if (k === 't') {
        e.preventDefault();
        if (_blindHelp) { sayU('T: transcript. Opens this run\'s full written play-by-play in a new browser tab — every line in order, with the room and round in front, no symbols. Read along mid-run or study it after.'); return; }
        if (!d.runName) { sayU('No transcript yet — it starts when a run begins.'); return; }
        try { window.open('/api/transcript/' + encodeURIComponent(d.runName), '_blank'); } catch (_) {}
        sayU('Transcript for ' + d.runName + ' opened in a new tab. Switch tabs to read it.');
        return;
      }
      // ----- Class-progression reference — X (Josh: "what does each level give
      // me?"). X speaks your level + what the NEXT level grants; while open,
      // digits 1-9 speak the gains at current+N; Escape closes. Pure lookup —
      // the data comes from the same _levelGains the level-up announcer uses.
      // (X audited free across global + poker + dungeon handlers.)
      if (_dunProg) {
        if (e.key === 'Escape') { e.preventDefault(); _dunProg = null; sayU('Progression closed.'); return; }
        // v3.37.132 (Josh: 'I need a menu that tells me what each level fucking does...
        // I can't go back and look at past levels'): Tab / arrows BROWSE the whole
        // ladder, levels 2-20 — past levels say "you gained", future say "you will
        // gain", one level per breath. Digits still jump to your next levels.
        const _progSpeak = (entry) => {
          if (!entry) { sayU('Nothing there.'); return; }
          sayU(entry.past ? `At level ${entry.level} you gained: ${entry.gains}.` : `When you reach level ${entry.level}, you will gain: ${entry.gains}.`);
        };
        if (e.key === 'Tab' || e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault();
          const allP = _dunProg.all || [];
          if (!allP.length) { sayU('Progression list unavailable — hard refresh for the new menu.'); return; }
          const back = (e.key === 'ArrowUp' || (e.key === 'Tab' && e.shiftKey));
          if (_dunProg._idx == null) _dunProg._idx = allP.findIndex(x => !x.past);   // start at your NEXT level
          else _dunProg._idx = (((_dunProg._idx + (back ? -1 : 1)) % allP.length) + allP.length) % allP.length;
          if (_dunProg._idx < 0) _dunProg._idx = 0;
          _progSpeak(allP[_dunProg._idx]);
          return;
        }
        if (/^[1-9]$/.test(k)) {
          e.preventDefault();
          const entry = (_dunProg.next || [])[parseInt(k, 10) - 1];
          if (!entry) { sayU(`Nothing that far — you cap at level 20.`); return; }
          // v3.37.131: every spoken entry binds the level to the FUTURE tense (the
          // "you are level 15… level 16 grants" weld); v3.37.132 adds the browse.
          sayU(`When you reach level ${entry.level}, you will gain: ${entry.gains}.`);
          return;
        }
      }
      if (k === 'x') {
        e.preventDefault();
        if (_blindHelp) { sayU('X: class progression. Speaks your level, then Tab or the arrow keys browse EVERY level, 2 through 20 — past levels say what you gained, future levels what you will gain. Digits 1 through 9 jump to your next levels. Escape closes.'); return; }
        if (_dunProg) { _dunProg = null; sayU('Progression closed.'); return; }
        sayU('Looking up your progression.');
        socket.emit('dungeon:action', { kind: 'progression' }, (resp) => {
          if (!resp || resp.ok === false) { sayU((resp && resp.error) || 'Progression unavailable.'); return; }
          _dunProg = resp;
          const first = (resp.next || [])[0];
          sayU(`You are level ${resp.level} ${resp.cls}. Tab or arrows browse every level from 2 to 20 — past and future. ` + (first ? `Your NEXT level — when you reach level ${first.level} — will grant: ${first.gains}.` : 'You are at the level cap.'));
        });
        return;
      }
      const _mm = kit.metamagic || [];
      if (_dunMmMenu) {
        if (e.key === 'Escape') { e.preventDefault(); _dunMmMenu = null; sayU('Metamagic menu closed.'); return; }
        if (/^[1-9]$/.test(k)) {
          e.preventDefault();
          const mm = _dunMmMenu[parseInt(k, 10) - 1];
          if (!mm) { sayU(`No metamagic ${k}.`); return; }
          dungeonAction('metamagic', { key: mm.key });
          mm.on = !mm.on;   // keep the captured menu in sync so repeat toggles stay accurate
          sayU(`${mm.name} ${mm.on ? 'on' : 'off'}.`);
          return;
        }
      }
      if (k === 'g') {
        e.preventDefault();
        if (_blindHelp) { sayU('G: metamagic. If you have metamagic feats, press G then a number to toggle one on or off before you cast. A prepared caster has no toggles — G tells you which metamagic is baked into your spells.'); return; }
        if (!_mm.length) {
          // A PREPARED caster (wizard) owns metamagic feats but has NO toggles — they're
          // pre-baked into dedicated spell entries. Saying "you have no metamagic feats"
          // was simply FALSE (Josh: Estovion, a level-17 wizard). Report what he owns.
          const _owned = kit.metamagicOwned || [];
          if (kit.metamagicBaked && _owned.length) {
            sayU(`You have ${_owned.join(', ')}. As a prepared caster there is nothing to toggle — your metamagic is already built into your spell list, as the Intensified, Empowered, Maximized and Quickened versions of your spells. Open your spellbook and cast those directly.`);
            return;
          }
          sayU('You have no metamagic feats.'); return;
        }
        if (_dunMmMenu) { _dunMmMenu = null; sayU('Metamagic menu closed.'); return; }
        _dunMmMenu = _mm.map(x => ({ ...x }));
        sayU('Metamagic: ' + _dunMmMenu.map((x, i) => `${i + 1} ${x.name} ${x.on ? 'on' : 'off'}`).join(', ') + '. Press a number to toggle, Escape to close.');
        return;
      }
      // ----- Blind action list -----------------------------------------------
      // 1 = Attack, then each class FEATURE (no spell level), then a single
      // "Spellbook" entry for casters. Spells are NOT individually numbered —
      // they're reached by opening the spellbook and picking a spell LEVEL.
      const ord = (nn) => { const s = ['th', 'st', 'nd', 'rd'], v = nn % 100; return nn + (s[(v - 20) % 10] || s[v] || s[0]); };
      const spells = (kit.abilities || []).filter(a => a.slvl != null && !a.apart);   // v3.37.184: domain and bloodline spells are cast from V (Josh: 'not part of your normal spell loadout')
      const hasSpellbook = (kit.abilities || []).some(a => a.slvl != null);   // v3.37.138 (Josh, twice: 'spell book appears nowhere'): ANY class whose kit carries spells gets the book — paladin/antipaladin/ranger/bloodrager included, and it shows BEFORE the unlock level (stable pad; inside it says when spells unlock)
      const spellLevels = [...new Set(spells.map(s => s.slvl))].sort((a, b) => a - b);
      // Spellbook order is ALPHABETICAL within each level (Josh: "no discernible
      // order... alphabetical just makes sense") — numbering follows this sort.
      const sbAt = (L) => spells.filter(s => s.slvl === L).slice().sort((a, b) => String(a.name).localeCompare(String(b.name)));
      // The AVAILABLE magus Imbued Shots (spellstrikes) — pulled OUT of the top-level pad
      // into their own submenu (Josh: "give me my main bow function on top, then submenus
      // for the complex shit. I don't know how many imbued shots there'll be, so cramming
      // them on top is a bad idea"). Locked ones don't appear until unlocked.
      const imbued = (kit.abilities || []).filter(a => a.effect === 'spellstrike' && a.available !== false)
        .map(a => ({ ab: a, slot: (a.slot != null ? a.slot : 0), label: a.name }));
      // Spoken name inside the Imbued Shots menu — drop the redundant "Imbued Shot"
      // wrapper so it reads "Shocking Grasp" not "Imbued Shot Shocking Grasp" (Josh
      // 2026-07-17: he's already in the imbued menu, the prefix is dead weight). A
      // no-op for names that don't carry the prefix.
      const imbuedName = (ab) => String((ab && ab.name) || '').replace(/^\s*imbued\s*shot\s*[:\-–(]*\s*/i, '').replace(/\s*\)\s*$/, '').trim() || (ab && ab.name) || '';
      const naturalActions = [{ kind: 'attack', label: kit.atwill?.name || 'Attack' }];
      const feats = [];
      const racial = [];   // v3.37.165: racial spell-likes (drow Darkness…) — they were pad FEATURES and pushed the Spellbook past key 9 (Josh's antipaladin)
      (kit.abilities || []).forEach((ab, i) => {   // class FEATURES only (spells → spellbook, imbued shots → their submenu)
        if (ab.slvl != null) return;
        if (ab.effect === 'spellstrike') return;   // Imbued Shots live in their own submenu (below)
        if (ab.sla) { if (ab.available !== false) racial.push({ kind: 'ability', ab, slot: (ab.slot != null ? ab.slot : i), label: ab.name }); return; }   // racial abilities: one entry AFTER the
        if (ab.blood) { if (ab.available !== false) racial.push({ kind: 'ability', ab, slot: (ab.slot != null ? ab.slot : i), label: ab.name }); return; }   // v3.37.169: bloodline powers share that entry (legacy test 283 pins the sla line above verbatim) Spellbook
        // LEVEL-LOCKED abilities don't eat numpad numbers (they still show in the sighted
        // bar greyed 🔒 and in the X progression). General win for every character.
        if (ab.available === false) return;
        feats.push({ kind: 'ability', ab, slot: (ab.slot != null ? ab.slot : i), label: ab.name + (ab.active && (ab.key === 'powerattack' || ab.key === 'deadlyaim' || ab.key === 'fightdefensively') ? ', on' : '') });   // v3.37.173: a stance that is ON says so on the pad (Josh pressed Power Attack at every door and switched it OFF)
      });
      // BOW-FIRST ordering (Josh's Reese layout): Deadly Aim, then Rapid Shot, then Bullseye
      // Shot, then anything else — but ONLY when the hero has Imbued Shots (a magus), so no
      // other class's feature numbering shifts. Sort is stable, so unranked feats keep order.
      if (imbued.length) {
        const RANK = { deadlyaim: 0, powerattack: 0, piranhastrike: 0, rapidshot: 1, bullseye: 2 };
        feats.sort((a, b) => (RANK[a.ab.key] ?? 9) - (RANK[b.ab.key] ?? 9));
      }
      const MANEUVER_FX = ['trip', 'disarm', 'bullrush', 'grapple', 'feint'];
      const maneuvers = feats.filter(f => f.ab && MANEUVER_FX.includes(f.ab.effect));
      const featsOut = maneuvers.length >= 2 ? feats.filter(f => !(f.ab && MANEUVER_FX.includes(f.ab.effect))) : feats;
      featsOut.forEach(f => naturalActions.push(f));
      if (maneuvers.length >= 2) naturalActions.push({ kind: 'maneuvers', label: 'Combat Maneuvers' });   // v3.37.138 (Josh's stable-pad design): trip/disarm/bull rush/grapple/feint live in ONE menu — the pad stops reflowing as classes grow
      if (imbued.length) naturalActions.push({ kind: 'imbued', label: 'Imbued Shots' });   // magus submenu — numpad opens it, then a number fires a shot
      if (hasSpellbook) naturalActions.push({ kind: 'spellbook', label: 'Spellbook' });
      if (racial.length === 1) naturalActions.push(racial[0]);
      else if (racial.length > 1 && racial.some(f => f.ab && f.ab.blood)) naturalActions.push({ kind: 'racial', label: racial.some(f => f.ab && f.ab.sla) ? 'Blood & Racial Abilities' : 'Bloodline Powers' });   // v3.37.169: bloodline powers share the submenu
      else if (racial.length > 1) naturalActions.push({ kind: 'racial', label: 'Racial Abilities' });   // v3.37.165: never ahead of the class's own keys
      // ── PAD MAP v2 (v3.37.95, Josh's own design): explicit slot assignments ──
      // kit.padMap = { "3": "gloriouschallenge", "7": "none", … } pins actions to
      // numpad slots. Resolution: explicit slots first (first claim wins; unknown
      // or unavailable keys are ignored), then unplaced actions AUTO-FILL the
      // remaining slots in natural order — so there are never accidental gaps,
      // only deliberate 'none' dead keys. No map = the natural order, unchanged.
      const _padIdOf = (it) => it.kind === 'ability' ? it.ab.key : it.kind;
      let blindActions = naturalActions;
      const _padMapK = kit.padMap || {};
      if (Object.keys(_padMapK).length) {
        const byId = new Map(naturalActions.map(it => [_padIdOf(it), it]));
        const slots = new Array(9).fill(undefined);
        const used = new Set();
        for (let s = 1; s <= 9; s++) {
          const k = _padMapK[s] ?? _padMapK[String(s)];
          if (!k) continue;
          if (k === 'none') { slots[s - 1] = null; continue; }   // deliberately dead key
          const it = byId.get(k);
          if (it && !used.has(k)) { slots[s - 1] = it; used.add(k); }
        }
        const rest = naturalActions.filter(it => !used.has(_padIdOf(it)));
        for (let s = 0; s < 9; s++) if (slots[s] === undefined) slots[s] = rest.shift() || null;
        blindActions = slots;
      }
      // ----- Numpad manager — N (v3.37.95, PAD MAP v2 — Josh's own design).
      // N opens a SLOT view: Tab steps numpad keys 1-9 speaking what each is
      // mapped to; pressing a DIGIT (or Enter on a Tab stop) opens the
      // assignment menu for that key — every pad action numbered (plus
      // "Nothing" to disable the key), Tab steps them with their effect text
      // (teach-as-you-go), a digit or Enter assigns. Assignments persist per
      // class and land instantly; unassigned keys auto-fill in natural order,
      // so there are never accidental gaps. Escape backs out one level.
      const _padSlotLabel = (s) => { const it = blindActions[s - 1]; return it ? it.label : 'unassigned'; };
      // v3.37.97: the assignment catalog comes from the SERVER pad model, which
      // includes HIDDEN abilities — Josh's v1 hide/show hides had emptied the
      // catalog (only attack/challenge/tactician/cleave survived on Gweyir) with
      // no blind way to restore. Assigning a hidden ability un-hides it
      // server-side. Spells stay off the catalog (they live in the Spellbook).
      const _padChoices = () => {
        const ch = [{ id: 'attack', label: (kit.atwill && kit.atwill.name) || 'Attack', desc: '' }];
        (((_padMgrModel || {}).abilities) || []).filter(a => a.slvl == null && !(maneuvers.length >= 2 && maneuvers.some(f => f.ab && f.ab.key === a.key))).forEach(a => ch.push({ id: a.key, locked: !!a.locked, minLevel: a.minLevel || 1, label: a.name + (a.hidden ? ' — hidden, assigning restores it' : '') + (a.locked ? ` — unlocks at level ${a.minLevel}` : ''), desc: a.desc || '' }));   // v3.37.135: locked entries SAY so; v3.37.138: maneuvers assign as ONE entry, not five
        if (naturalActions.some(it => it.kind === 'maneuvers')) ch.push({ id: 'maneuvers', label: 'Combat Maneuvers', desc: 'Trip, disarm, bull rush, grapple and feint — one menu, one key.' });
        if (naturalActions.some(it => it.kind === 'imbued')) ch.push({ id: 'imbued', label: 'Imbued Shots', desc: '' });
        if (naturalActions.some(it => it.kind === 'spellbook')) ch.push({ id: 'spellbook', label: 'Spellbook', desc: 'Opens your leveled spell list.' });
        if (naturalActions.some(it => it.kind === 'racial')) ch.push({ id: 'racial', label: 'Racial Abilities', desc: 'Opens your racial spell-like abilities.' });
        ch.push({ id: 'none', label: 'Nothing — disable this key', desc: 'The key does nothing, so a stray press can never waste your turn.' });
        return ch;
      };
      const _padSpeakSlots = () => {
        const list = []; for (let s = 1; s <= 9; s++) list.push(`${s}, ${_padSlotLabel(s)}`);
        sayU(`Pad manager — your numpad: ${list.join('; ')}. Press a number to choose what lives on that key; Tab steps through the keys, Enter re-maps the one you are on; Escape closes.`);
      };
      const _padOpenAssign = (s) => {
        _dunPadAssign = { slot: s, idx: -1 };
        const list = _padChoices().map((c, i) => `${i + 1} ${c.label}`).join('; ');
        sayU(`Key ${s} is ${_padSlotLabel(s)}. Choose its new action: ${list}. Numbers pick; Tab steps through with descriptions and Enter picks; Escape backs out.`);
      };
      const _padAssign = (s, c) => {
        _dunPadAssign = null; _dunPadIdx = s - 1;
        // v3.37.104 (Josh, silver-rabbit: "stop trying to think through things
        // and reassign everything — you should just assign each number"): PIN
        // the current layout as explicit before the swap so NOTHING reflows —
        // assignment changes exactly one key. If the chosen action already sat
        // on another key, that key goes empty: one action, one key, no cascade.
        // v3.37.135 (Josh's antipaladin session): pin only OCCUPIED slots. The old
        // pin wrote 'none' for merely-EMPTY slots too, permanently killing their
        // auto-fill — his key 9 went dead and Touch of Corruption had nowhere to
        // land when it unlocked. Empty ≠ deliberately disabled: only the explicit
        // "Nothing" choice writes 'none' now.
        const map = {};
        for (let i9 = 0; i9 < 9; i9++) { const it9 = blindActions[i9]; if (it9) map[i9 + 1] = _padIdOf(it9); }
        for (let j9 = 1; j9 <= 9; j9++) if (j9 !== s && map[j9] === c.id) delete map[j9];
        map[s] = c.id;
        padpickSend({ setMap: map }, () => {
          // A LEVEL-LOCKED pick "succeeds" server-side but the pad can't show it
          // until the level arrives — say so instead of lying (his Channel
          // Negative at level ~2 sounded assigned and then "didn't work").
          if (c.locked) sayU(`Key ${s} is saved for ${c.label} — it unlocks at level ${c.minLevel}. Until then the key fills in automatically.`);
          else sayU(`Key ${s} is now ${c.label}. Nothing else moved.`);
        });
      };
      if (_dunPadAssign) {
        if (e.key === 'Escape') { e.preventDefault(); const s = _dunPadAssign.slot; _dunPadAssign = null; sayU(`Key ${s} unchanged.`); return; }
        if ((e.key === 'Tab' || e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Home' || e.key === 'End')) {
          e.preventDefault();
          const ch = _padChoices(); const n = ch.length;
          if (e.key === 'Home') _dunPadAssign.idx = 0; else if (e.key === 'End') _dunPadAssign.idx = n - 1;
          else _dunPadAssign.idx = ((_dunPadAssign.idx + ((e.shiftKey || e.key === 'ArrowUp') ? -1 : 1)) % n + n) % n;
          const c = ch[_dunPadAssign.idx];
          sayU(`${_dunPadAssign.idx + 1}, ${c.label}. ${c.desc ? c.desc + ' ' : ''}Enter to put it on key ${_dunPadAssign.slot}.`);
          return;
        }
        if (e.key === 'Enter' && _dunPadAssign.idx >= 0) { e.preventDefault(); const c = _padChoices()[_dunPadAssign.idx]; if (c) _padAssign(_dunPadAssign.slot, c); return; }
        if (/^[1-9]$/.test(k)) {
          e.preventDefault();
          const c = _padChoices()[parseInt(k, 10) - 1];
          if (!c) { sayU(`No choice ${k}.`); return; }
          _padAssign(_dunPadAssign.slot, c);
          return;
        }
        return;   // swallow anything else while the assignment menu is open
      }
      if (_dunPad) {
        if (e.key === 'Escape') { e.preventDefault(); _dunPad = false; _dunPadIdx = -1; sayU('Pad manager closed.'); return; }
        if ((e.key === 'Tab' || e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Home' || e.key === 'End')) {
          e.preventDefault();
          if (e.key === 'Home') _dunPadIdx = 0; else if (e.key === 'End') _dunPadIdx = 8;
          else _dunPadIdx = ((_dunPadIdx + ((e.shiftKey || e.key === 'ArrowUp') ? -1 : 1)) % 9 + 9) % 9;
          sayU(`Key ${_dunPadIdx + 1}: ${_padSlotLabel(_dunPadIdx + 1)}. Enter to re-map it.`);
          return;
        }
        if (e.key === 'Enter' && _dunPadIdx >= 0) { e.preventDefault(); _padOpenAssign(_dunPadIdx + 1); return; }
        if (/^[1-9]$/.test(k)) { e.preventDefault(); _padOpenAssign(parseInt(k, 10)); return; }
      }
      if (k === 'n') {
        e.preventDefault();
        if (_blindHelp) { sayU('N: pad manager. Press N, then Tab through your nine numpad keys to hear what each does; press a key\'s number to choose what lives on it — any of your actions, or Nothing to disable the key. Your layout is saved for this class and every key you leave alone fills in automatically.'); return; }
        if (_dunPad) { _dunPad = false; _dunPadIdx = -1; _dunPadAssign = null; sayU('Pad manager closed.'); return; }
        _dunPad = true; _dunPadIdx = -1; _dunPadAssign = null;
        _padSpeakSlots();
        padpickSend({});   // fetch the full catalog (hidden included) for the assignment menus
        return;
      }
      // Fire a spell with sensible auto-targeting: single-enemy spells hit your
      // locked target (or the deadliest foe); AoE hits everything; self/ally let
      // the server pick (e.g. healing finds the lowest-HP ally).
      const castSpell = (ab) => {
        // v3.37.111 (Josh, flying-anvil): while EXPLORING the press goes through —
        // the server accepts run-long buffs / raise rituals at the door and
        // refuses everything else with a spoken reason. Only combat stays
        // turn-gated.
        if (!myTurn && d.status !== 'exploring') { window.BlindMode.speak('Not your turn.', 'ambient'); return; }   // hard gate; AMBIENT so it can't cut off the end-of-room report (Josh)
        const slot = (ab.slot != null ? ab.slot : 0);
        if (ab.target === 'enemy') {
          // Single-target enemy spells (Suffocation, Hold Person, Disintegrate,
          // Searing Ray…) let you AIM at a specific foe — Josh wasted a Suffocate
          // on a lich because it auto-locked the deadliest. Prompt to pick when
          // 2+ foes are up. v3.37.114: MAGIC MISSILE prompts too — Josh: "it's a
          // directly targeted spell... not being able to choose who I'm hitting
          // is absurd" (the old auto-snap-to-deadliest note is superseded).
          if (aliveE.length > 1) {
            _dunTarget = { kind: 'ability', slot, label: ab.name };
            // Percentages, not raw HP (Josh 2026-07-17: this ability/imbued-shot target
            // prompt read "160 HP" while the F quick-list reads percentages — the SAME
            // foes should sound the same everywhere). aliveE is already the targetable
            // set (no summons / no shrouded, deadliest-first), matching the F list.
            const list = aliveE.slice(0, 9).map((x, i) => `${i + 1}, ${x.name}${x.flying ? ', flying' : ''}, ${Math.round(100 * Math.max(0, x.hp | 0) / (x.maxHp || 1))}%`).join('; ');
            sayU(`${ab.name} — select ${(ab.maxTargets || 1) > 1 ? `the lead target (it reaches up to ${ab.maxTargets} foes, your pick first)` : 'a target'}, deadliest first: ${list}.`);   // v3.37.181
            return;
          }
          const locked = _dunQueuedAttack && aliveE.find(x => x.uid === _dunQueuedAttack);
          const tgt = locked || aliveE[0];
          dungeonAction('ability', { slot, targetUid: tgt?.uid, targetUids: tgt ? [tgt.uid] : [] });
        } else if (ab.target === 'aoe') {
          if (ab.aimAoe && aliveE.length > 1) {   // v3.37.143 (Josh: 'should sunbeam have the ability to aim it?'): a BEAM is aimed — pick the primary, the sweep follows
            _dunTarget = { kind: 'ability', slot, label: ab.name, aoeAll: true };
            const list = aliveE.slice(0, 9).map((x, i) => `${i + 1}, ${x.name}${x.flying ? ', flying' : ''}, ${Math.round(100 * Math.max(0, x.hp | 0) / (x.maxHp || 1))}%`).join('; ');
            sayU(`${ab.name} — AIM the beam, deadliest first: ${list}. The sweep catches others near your pick.`);
            return;
          }
          dungeonAction('ability', { slot, targetUid: aliveE[0]?.uid, targetUids: aliveE.slice(0, 6).map(x => x.uid) });
        } else if (ab.allyPick) {
          // Aimed at a CHOSEN ally (Josh: hide Vaughn, not always Nomkath). Prompt
          // for one — numbers pick a party member, Return takes the smart auto-pick.
          const party = (d.party || []).filter(p => !p.left && !p.dead);
          const allies = party.map(p => p.playerId);
          _dunAllyPick = { slot, label: ab.name, allies };
          const list = party.map((p, i) => `${i + 1} ${p.nickname}${p.playerId === meId ? ', you' : ''}`).join(', ');
          sayU(`${ab.name} on whom? ${list}. Press a number, or Return for the best target.`);
        } else if (ab.dispelPick) {
          // Dispel Magic — pick an afflicted ALLY (strip a debuff) or an enchanted
          // FOE (strip a buff). Numbers pick; Return = smart auto. If the client
          // sees no candidate, let the server decide (it sees boss wards too) — it
          // auto-casts or refuses + speaks "nothing to dispel".
          const CC = ['held', 'paralyzed', 'slowed', 'blinded'];   // v3.37.77: DISPEL-clearable only — grapple/stun/sickness are PHYSICAL, not spell effects, so the server refuses them (Josh: "it says I can strip grapple but won't let me")
          const allies = (d.party || []).filter(p => !p.left && !p.dead && (p.conditions || []).some(c => CC.includes(c.key)));
          const foes = aliveE.filter(e => (e.buffs || []).length);
          const targets = allies.map(p => ({ kind: 'ally', id: p.playerId, name: p.nickname }))
                       .concat(foes.map(e => ({ kind: 'foe', id: e.uid, name: e.name })));
          if (!targets.length) { dungeonAction('ability', { slot }); return; }   // server auto/refuses
          _dunDispelPick = { slot, label: ab.name, targets };
          const list = targets.map((t, i) => `${i + 1} ${t.name}${t.kind === 'ally' ? ' (cleanse)' : ' (strip)'}`).join(', ');
          sayU(`${ab.name} on whom? ${list}. Press a number, or Return for the best target.`);
        } else if (ab.modePick) {
          // Channel: 1 = heal the party (defensive), 2 = sear the undead (offensive),
          // Return = the smart auto-pick (heal if anyone's hurt, else sear undead).
          _dunModePick = { slot, label: ab.name };
          sayU(`${ab.name}: press 1 to heal the party, 2 to sear the undead, or Return for the smart choice.`);
        } else {
          dungeonAction('ability', { slot });   // self / ally — server chooses
        }
      };
      // ----- V: the domain / bloodline spell menu (v3.37.184) ----------------
      // Open once V is pressed on a hero who has such spells. Numbers 1-9 CAST, Tab / arrows browse the whole list
      // and Enter casts the one under the cursor, 0 steps on to the domain picker (cleric), Escape closes. It lives
      // HERE because it needs castSpell, which is const-declared just above (the V key itself is handled earlier).
      if (_dunVsp && !_vSpells.length) { _dunVsp = false; _dunVspIdx = -1; }   // the kit changed under the menu
      if (_dunVsp) {
        const _vClose = () => { _dunVsp = false; _dunVspIdx = -1; };
        const _vCast = (sp) => {
          if (!myTurn && d.status !== 'exploring') { sayU('Not your turn.'); return; }   // same gates as the Spellbook: the SERVER judges what is door-legal
          if (sp.available === false) { sayU(`${sp.name} is out of slots.`); return; }
          _vClose();
          const willPrompt = sp.allyPick || sp.dispelPick || sp.modePick || (sp.target === 'enemy' && aliveE.length > 1) || (sp.target === 'aoe' && sp.aimAoe && aliveE.length > 1);
          if (!willPrompt) sayU(`Casting ${sp.name}.`);
          castSpell(sp);
        };
        if (e.key === 'Escape') { e.preventDefault(); _vClose(); sayU(`${_vKind} spells closed.`); return; }
        if (k === '0') {
          e.preventDefault();
          if (!kit.domainsMax) { sayU('Nothing on 0 here. Escape closes.'); return; }
          _vClose(); _dunDmp = true; _dunDmpIdx = -1;
          if (_dmpModel) _dmpSpeak();
          else { sayU('Opening your domains.'); dmpickSend({}, () => { if (_dunDmp) _dmpSpeak(); }); }
          return;
        }
        if (e.key === 'Tab' || e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Home' || e.key === 'End') {
          e.preventDefault();
          const nV = _vSpells.length;
          if (e.key === 'Home') _dunVspIdx = 0; else if (e.key === 'End') _dunVspIdx = nV - 1;
          else _dunVspIdx = ((_dunVspIdx + ((e.shiftKey || e.key === 'ArrowUp') ? -1 : 1)) % nV + nV) % nV;
          const sp = _vSpells[_dunVspIdx];
          sayU(`${_dunVspIdx + 1}, ${sp.name}, level ${sp.slvl}${sp.available === false ? ', no slots' : ''}. Enter to cast.`);
          return;
        }
        if (e.key === 'Enter' || e.code === 'NumpadEnter') {
          e.preventDefault();
          const sp = _dunVspIdx >= 0 ? _vSpells[_dunVspIdx] : null;
          if (!sp) { sayU('Tab to a spell first, then Enter to cast — or just press its number.'); return; }
          _vCast(sp);
          return;
        }
        if (/^[1-9]$/.test(k)) {
          e.preventDefault();
          const sp = _vSpells[parseInt(k, 10) - 1];
          if (!sp) { sayU(`No spell ${k} here. Tab steps through them all.`); return; }
          _vCast(sp);
          return;
        }
      }
      // ----- Spellbook sub-mode ----------------------------------------------
      // Active once the player opens the spellbook. Numbers pick a spell LEVEL,
      // Tab cycles the spells at that level (spoken by name), Return casts the
      // focused spell and closes the book, Escape backs out.
      const closeSb = () => {
        _dunSbMode = false; _dunSbLevel = null; _dunSbIdx = -1; _spellbookOpen = false;
        if (document.body.dataset.screen === 'dungeon') renderDungeon();
      };
      if (_dunSbMode) {
        if (e.key === 'Escape') {
          e.preventDefault();
          if (_dunSbLevel != null) { _dunSbLevel = null; _dunSbIdx = -1; sayU(`Spellbook. Levels: ${spellLevels.map(ord).join(', ')}. Pick a level, or Escape to close.`); }
          else { closeSb(); sayU('Spellbook closed.'); }
          return;
        }
        if (/^[1-9]$/.test(k)) {
          e.preventDefault();
          const n = parseInt(k, 10);
          if (_dunSbLevel == null) {
            // First number picks the spell LEVEL; the spells read back NUMBERED,
            // alphabetically — then a number CASTS (Josh's long-standing ask).
            const at = sbAt(n);
            if (!at.length) { sayU(`No level ${ord(n)} spells.`); return; }
            _dunSbLevel = n; _dunSbIdx = -1;
            sayU(`${ord(n)} level: ` + at.map((s, i) => `${i + 1} ${s.name}${s.available === false ? ', no slots' : ''}`).join(', ') + '. Press a number to cast, Tab to browse, 0 to go back.');
            return;
          }
          // Level already chosen → the number CASTS that spell.
          const at = sbAt(_dunSbLevel);
          const sp = at[n - 1];
          if (!sp) { sayU(`No spell ${n} at this level.`); return; }
          if (!myTurn && d.status !== 'exploring') { sayU('Not your turn.'); return; }   // v3.37.114: EVERY cast gate passes through while exploring — the SERVER is the one judge of what's door-legal (three rounds of missed client gates taught us)
          if (sp.available === false) { sayU(`${sp.name} is out of slots.`); return; }
          closeSb();
          const willPrompt = sp.allyPick || sp.dispelPick
            || (sp.target === 'enemy' && aliveE.length > 1);   // v3.37.114: missile prompts too
          if (!willPrompt) sayU(`Casting ${sp.name}.`);
          castSpell(sp);
          return;
        }
        if (k === '0') {
          e.preventDefault();
          if (_dunSbLevel != null) { _dunSbLevel = null; _dunSbIdx = -1; sayU(`Spellbook. Levels: ${spellLevels.map(ord).join(', ')}. Pick a level.`); }
          return;
        }
        if ((e.key === 'Tab' || e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Home' || e.key === 'End')) {
          e.preventDefault();
          if (_dunSbLevel == null) { sayU(`Pick a spell level first: ${spellLevels.map(ord).join(', ')}.`); return; }
          const at = sbAt(_dunSbLevel);
          if (!at.length) { sayU('No spells at this level.'); return; }
          if (e.key === 'Home') _dunSbIdx = 0; else if (e.key === 'End') _dunSbIdx = at.length - 1;
          else {
            _dunSbIdx = (e.shiftKey || e.key === 'ArrowUp') ? _dunSbIdx - 1 : _dunSbIdx + 1;
            if (_dunSbIdx < 0) _dunSbIdx = at.length - 1;
            if (_dunSbIdx >= at.length) _dunSbIdx = 0;
          }
          const sp = at[_dunSbIdx];
          sayU(`${sp.name}${sp.available === false ? (sp.minLevel && (meM.level || 1) < sp.minLevel ? `, unlocks at level ${sp.minLevel}` : ', no slots') : ''}.`);
          return;
        }
        if (e.key === 'Enter' || e.code === 'NumpadEnter') {
          e.preventDefault();
          if (_dunSbLevel == null || _dunSbIdx < 0) { sayU('Tab to a spell first, then Return to cast — or just press its number.'); return; }
          const at = sbAt(_dunSbLevel);
          const sp = at[_dunSbIdx];
          if (!sp) { sayU('No spell selected.'); return; }
          if (!myTurn && d.status !== 'exploring') { sayU('Not your turn.'); return; }   // v3.37.114: EVERY cast gate passes through while exploring — the SERVER is the one judge of what's door-legal (three rounds of missed client gates taught us)
          if (sp.available === false) { sayU(`${sp.name} is out of slots.`); return; }
          closeSb();
          // Skip the pre-announce when castSpell will PROMPT for a target (ally
          // pick, dispel pick, or a single-target enemy spell with 2+ foes) — the
          // picker speaks its own "on whom?" / "select a target" line.
          const willPrompt = sp.allyPick || sp.dispelPick
            || (sp.target === 'enemy' && aliveE.length > 1);   // v3.37.114: missile prompts too
          if (!willPrompt) sayU(`Casting ${sp.name}.`);
          castSpell(sp);
          return;
        }
        // Any other key falls through to the normal handlers below.
      }
      // ----- Imbued Shots sub-mode (magus — Josh's Reese layout) ----------------
      //   A flat, single-level submenu: numbers 1..N fire the unlocked Imbued Shots
      //   (Shocking Grasp, Frigid Touch, …); Escape (or 0) backs out. castSpell handles
      //   the target prompt just like a spell. Only the shots you can USE are listed, so
      //   the numbering is short and stable — new ones slot in as Reese levels.
      if (_dunRacial) {   // v3.37.165: Racial Abilities submenu — same keys as Combat Maneuvers
        if (e.key === 'Escape' || k === '0') { e.preventDefault(); _dunRacial = false; _dunRcIdx = -1; sayU('Racial abilities closed.'); return; }
        if (e.key === 'Tab' || e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Home' || e.key === 'End') {
          e.preventDefault();
          const n = racial.length; if (!n) { _dunRacial = false; return; }
          if (e.key === 'Home') _dunRcIdx = 0; else if (e.key === 'End') _dunRcIdx = n - 1;
          else _dunRcIdx = ((_dunRcIdx + ((e.shiftKey || e.key === 'ArrowUp') ? -1 : 1)) % n + n) % n;
          const f = racial[_dunRcIdx];
          sayU(`${_dunRcIdx + 1}, ${f.label}. ${(f.ab && f.ab.desc) || ''} Enter to use it.`);
          return;
        }
        if (e.key === 'Enter' && _dunRcIdx >= 0) { e.preventDefault(); const f = racial[_dunRcIdx]; _dunRacial = false; _dunRcIdx = -1; castSpell(f.ab); return; }
        if (/^[1-9]$/.test(k)) {
          e.preventDefault();
          const f = racial[parseInt(k, 10) - 1];
          if (!f) { sayU(`No racial ability ${k}.`); return; }
          _dunRacial = false; _dunRcIdx = -1;
          castSpell(f.ab);
          return;
        }
        e.preventDefault(); return;
      }
      if (_dunManeuvers) {
        if (e.key === 'Escape' || k === '0') { e.preventDefault(); _dunManeuvers = false; _dunMvIdx = -1; sayU('Combat maneuvers closed.'); return; }
        if (e.key === 'Tab' || e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Home' || e.key === 'End') {
          e.preventDefault();
          const n = maneuvers.length;
          if (e.key === 'Home') _dunMvIdx = 0; else if (e.key === 'End') _dunMvIdx = n - 1;
          else _dunMvIdx = ((_dunMvIdx + ((e.shiftKey || e.key === 'ArrowUp') ? -1 : 1)) % n + n) % n;
          const f = maneuvers[_dunMvIdx];
          sayU(`${_dunMvIdx + 1}, ${f.label}. ${(f.ab && f.ab.desc) || ''} Enter to use it.`);
          return;
        }
        if (e.key === 'Enter' && _dunMvIdx >= 0) { e.preventDefault(); const f = maneuvers[_dunMvIdx]; _dunManeuvers = false; _dunMvIdx = -1; castSpell(f.ab); return; }
        if (/^[1-9]$/.test(k)) {
          e.preventDefault();
          const f = maneuvers[parseInt(k, 10) - 1];
          if (!f) { sayU(`No maneuver ${k}.`); return; }
          _dunManeuvers = false; _dunMvIdx = -1;
          castSpell(f.ab);
          return;
        }
        e.preventDefault(); return;   // swallow the rest — no stray attacks while choosing
      }
      if (_dunImbuedMode) {
        if (e.key === 'Escape' || k === '0') { e.preventDefault(); _dunImbuedMode = false; sayU('Imbued shots closed.'); return; }
        if (/^[1-9]$/.test(k)) {
          e.preventDefault();
          const n = parseInt(k, 10);
          const sh = imbued[n - 1];
          if (!sh) { sayU(`No imbued shot ${n}.`); return; }
          if (!myTurn && d.status !== 'exploring') { sayU('Not your turn.'); return; }   // v3.37.114: EVERY cast gate passes through while exploring — the SERVER is the one judge of what's door-legal (three rounds of missed client gates taught us)
          _dunImbuedMode = false;
          const willPrompt = sh.ab.target === 'enemy' && aliveE.length > 1;   // v3.37.114: no missile exception anywhere
          if (!willPrompt) sayU(`Firing ${imbuedName(sh.ab)}.`);
          castSpell(sh.ab);
          return;
        }
        // Any other key falls through to the normal handlers below.
      }
      // ----- Ally-pick sub-mode (a targeted ally spell awaiting its target) ----
      //   A number picks that party member; Return casts on the smart auto-pick;
      //   Escape cancels (the slot is NOT spent — nothing was sent yet).
      if (_dunAllyPick) {
        if (e.key === 'Escape') { e.preventDefault(); _dunAllyPick = null; sayU('Cancelled.'); return; }
        if (e.key === 'Enter' || e.code === 'NumpadEnter') {
          e.preventDefault();
          const p = _dunAllyPick; _dunAllyPick = null;
          if (!myTurn && d.status !== 'exploring') { sayU('Not your turn.'); return; }   // v3.37.114: EVERY cast gate passes through while exploring — the SERVER is the one judge of what's door-legal (three rounds of missed client gates taught us)
          sayU(`Casting ${p.label} on the best target.`);
          dungeonAction('ability', { slot: p.slot });   // no allyUid → server smart-picks
          return;
        }
        const am = (e.key || '').match(/^[1-9]$/);
        if (am) {
          e.preventDefault();
          const p = _dunAllyPick;
          const pid = p.allies[parseInt(e.key, 10) - 1];
          if (!pid) { sayU(`No ally ${e.key}.`); return; }
          _dunAllyPick = null;
          if (!myTurn && d.status !== 'exploring') { sayU('Not your turn.'); return; }   // v3.37.114: EVERY cast gate passes through while exploring — the SERVER is the one judge of what's door-legal (three rounds of missed client gates taught us)
          const who = (d.party || []).find(x => x.playerId === pid);
          sayU(`Casting ${p.label} on ${who ? who.nickname : 'them'}.`);
          dungeonAction('ability', { slot: p.slot, allyUid: pid });
          return;
        }
        // any other key cancels the pending pick and falls through
        _dunAllyPick = null;
      }
      // ----- Dispel-pick sub-mode (Dispel Magic awaiting an ally OR foe) -------
      //   A number picks that target; Return = smart auto-pick; Escape cancels.
      if (_dunDispelPick) {
        if (e.key === 'Escape') { e.preventDefault(); _dunDispelPick = null; sayU('Cancelled.'); return; }
        if (e.key === 'Enter' || e.code === 'NumpadEnter') {
          e.preventDefault();
          const p = _dunDispelPick; _dunDispelPick = null;
          if (!myTurn && d.status !== 'exploring') { sayU('Not your turn.'); return; }   // v3.37.114: EVERY cast gate passes through while exploring — the SERVER is the one judge of what's door-legal (three rounds of missed client gates taught us)
          sayU(`Casting ${p.label} on the best target.`);
          dungeonAction('ability', { slot: p.slot });   // no target → server smart-picks / refuses
          return;
        }
        const dm = (e.key || '').match(/^[1-9]$/);
        if (dm) {
          e.preventDefault();
          const p = _dunDispelPick;
          const t = p.targets[parseInt(e.key, 10) - 1];
          if (!t) { sayU(`No target ${e.key}.`); return; }
          _dunDispelPick = null;
          if (!myTurn && d.status !== 'exploring') { sayU('Not your turn.'); return; }   // v3.37.114: EVERY cast gate passes through while exploring — the SERVER is the one judge of what's door-legal (three rounds of missed client gates taught us)
          sayU(`Casting ${p.label} on ${t.name}.`);
          dungeonAction('ability', t.kind === 'ally' ? { slot: p.slot, allyUid: t.id } : { slot: p.slot, targetUid: t.id });
          return;
        }
        _dunDispelPick = null;   // any other key cancels + falls through
      }
      // ----- Channel mode sub-mode (Channel awaiting offensive/defensive) -----
      //   1 = heal the party · 2 = sear the undead · Return = smart auto · Esc cancels.
      if (_dunModePick) {
        if (e.key === 'Escape') { e.preventDefault(); _dunModePick = null; sayU('Cancelled.'); return; }
        if (e.key === 'Enter' || e.code === 'NumpadEnter') {
          e.preventDefault();
          const p = _dunModePick; _dunModePick = null;
          if (!myTurn && d.status !== 'exploring') { sayU('Not your turn.'); return; }   // v3.37.114: EVERY cast gate passes through while exploring — the SERVER is the one judge of what's door-legal (three rounds of missed client gates taught us)
          sayU(`Channeling — the smart choice.`);
          dungeonAction('ability', { slot: p.slot });   // no mode → server auto-decides
          return;
        }
        if (e.key === '1' || e.key === '2') {
          e.preventDefault();
          const p = _dunModePick; _dunModePick = null;
          if (!myTurn && d.status !== 'exploring') { sayU('Not your turn.'); return; }   // v3.37.114: EVERY cast gate passes through while exploring — the SERVER is the one judge of what's door-legal (three rounds of missed client gates taught us)
          const mode = e.key === '1' ? 'defensive' : 'offensive';
          sayU(e.key === '1' ? 'Channeling to heal the party.' : 'Channeling to sear the undead.');
          dungeonAction('ability', { slot: p.slot, mode });
          return;
        }
        _dunModePick = null;   // any other key cancels + falls through
      }
      // ----- Session menu (opened by Esc) ------------------------------------
      // A self-contained sub-mode for the spectate / leave / cancel controls. Done
      // as a key-driven menu (not DOM focus) because the dungeon re-renders
      // constantly — which blew away button focus so Tab/Enter never worked — and
      // because Return would otherwise be hijacked by the open-door hotkey below.
      const SESSION_ITEMS = [
        { label: 'Spectate', fn: () => bailToSpectate() },
        { label: 'Bail out with your share', fn: () => { sayU('Bailing out with your gold.'); dungeonAction('bail'); } },
        { label: 'Leave dungeon', fn: () => returnFromDungeon() },
        { label: 'Cancel run', fn: () => cancelDungeon() },
      ];
      if (_dunSessionMode) {
        if (e.key === 'Tab' || e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault();
          _dunSessionIdx = ((e.shiftKey || e.key === 'ArrowUp') ? _dunSessionIdx - 1 + SESSION_ITEMS.length : _dunSessionIdx + 1) % SESSION_ITEMS.length;
          sayU(SESSION_ITEMS[_dunSessionIdx].label + '.'); return;
        }
        // Numbers are deliberately NOT mapped here (Josh: a stray number after Esc
        // bailed/cancelled his run). The session menu is Tab-to-cycle, Return-to-
        // activate ONLY; everything else is swallowed below.
        if (e.key === 'Enter' || e.code === 'NumpadEnter') { e.preventDefault(); const it = SESSION_ITEMS[_dunSessionIdx]; _dunSessionMode = false; sayU(it.label + '.'); it.fn(); return; }
        if (e.key === 'Escape') { e.preventDefault(); _dunSessionMode = false; sayU('Session menu closed.'); return; }
        // Swallow anything else so you can't accidentally attack while deciding.
        e.preventDefault(); return;
      }
      // F = read the FOES again (Josh 2026-07-13): the quick enemy hot-list (name, HP
      // percent, flying, party-landed debuffs) on demand — the SAME snapshot as the turn
      // prompt — so he can re-hear who to target when he's "lost in the woods," without
      // opening the full E-inspector. Same source as the turn prompt (_dunEnemyPhrase).
      if (k === 'f') {
        e.preventDefault();
        if (_blindHelp) { sayU('F: read the foes again — the quick enemy list (name, HP percent, and any debuff your party landed) for a fast target pick.'); return; }
        window.BlindMode.readEnemies?.(d);
        return;
      }
      // E = toggle "inspect enemies" browse mode.
      if (k === 'e') {
        e.preventDefault();
        if (_blindHelp) { sayU('E: inspect enemies — Tab to cycle, Return to target, E to exit.'); return; }
        _dunEnemyMode = !_dunEnemyMode; _dunEnemyIdx = -1;
        if (_dunEnemyMode) sayU(`Enemy inspect: ${aliveE.length} ${aliveE.length === 1 ? 'enemy' : 'enemies'}. Tab or arrows to cycle, Home for the first, End for the last, a number to jump, Return to target it, E to exit.`);
        else sayU('Exited enemy inspect.');
        return;
      }
      // In inspect mode: Tab / Shift+Tab cycle through enemies; Esc or E exits.
      // v3.37.133 (Josh: 'make the enemy selector navigable with arrows as well as
      // the tab key... home should take you to the top, end to the bottom — it
      // becomes whichever is more comfortable for how you position your hands').
      if (_dunEnemyMode && (e.key === 'Tab' || e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'ArrowRight' || e.key === 'ArrowLeft' || e.key === 'Home' || e.key === 'End')) {
        e.preventDefault();
        if (!aliveE.length) { sayU('No enemies.'); return; }
        if (e.key === 'Home') _dunEnemyIdx = 0;
        else if (e.key === 'End') _dunEnemyIdx = aliveE.length - 1;
        else {
          const back = e.key === 'ArrowUp' || e.key === 'ArrowLeft' || (e.key === 'Tab' && e.shiftKey);
          _dunEnemyIdx = (back ? _dunEnemyIdx - 1 : _dunEnemyIdx + 1);
          if (_dunEnemyIdx < 0) _dunEnemyIdx = aliveE.length - 1;
          if (_dunEnemyIdx >= aliveE.length) _dunEnemyIdx = 0;
        }
        sayU(enemyDesc(aliveE[_dunEnemyIdx], _dunEnemyIdx));
        return;
      }
      if (_dunEnemyMode && e.key === 'Escape') { e.preventDefault(); _dunEnemyMode = false; sayU('Exited enemy inspect.'); return; }
      // In help mode R and P announce themselves even when no treasure is on the
      // table (the real handler below only fires during a loot roll).
      if (_blindHelp && (k === 'r' || k === 'p')) {
        e.preventDefault();
        sayU(k === 'r' ? 'R: roll a d20 for dropped treasure.' : 'P: pass on dropped treasure.');
        return;
      }
      // Treasure: R = roll a d20, P = pass — when it's mine to decide (spoken).
      if ((k === 'r' || k === 'p') && d.lootRoll && (d.lootRoll.eligible || []).includes(meId) && (d.lootRoll.decided || {})[meId] === undefined) {
        e.preventDefault();
        if (k === 'r') { sayU('Rolling for it.'); dungeonAction('lootroll', { roll: true }); }
        else { sayU('Passing.'); dungeonAction('lootroll', { roll: false }); }
        return;
      }
      // Return while INSPECTING enemies (E mode): lock the current enemy as your
      // target — attack it now if it's your turn, otherwise queue it to auto-attack
      // the moment your turn begins.
      if ((e.key === 'Enter' || e.code === 'NumpadEnter') && _dunEnemyMode) {
        e.preventDefault();
        if (!aliveE.length) { sayU('No enemies.'); return; }
        const en = aliveE[_dunEnemyIdx >= 0 ? _dunEnemyIdx : 0];
        _dunEnemyMode = false;
        if (_blindHelp) { sayU(`Return: target ${en.name}.`); return; }
        // An action is already ARMED and waiting for a target (e.g. you pressed
        // Cleave, then browsed here to pick the victim): fire THAT action on this
        // enemy — and clear it, so it can't go stale and swallow next turn's keys.
        if (_dunTarget && myTurn) {
          const pend = _dunTarget; _dunTarget = null;
          sayU(`${pend.label} ${en.name}.`);
          if (pend.kind === 'attack') dungeonAction('attack', { targetUid: en.uid });
          else dungeonAction('ability', { slot: pend.slot, targetUid: en.uid, targetUids: [en.uid] });
          return;
        }
        // v3.37.132 (Josh, the Lich with 27 buffs: 'I tried to dispel it, but the bug
        // makes me shoot it with a fucking crossbow'): a pending DISPEL pick was only
        // honored by its own number menu — picking the foe through THIS enemy browser
        // fell through to the attack below. Now Enter here fires the armed dispel.
        if (_dunDispelPick && myTurn) {
          const p = _dunDispelPick; _dunDispelPick = null;
          sayU(`Casting ${p.label} on ${en.name}.`);
          dungeonAction('ability', { slot: p.slot, targetUid: en.uid });
          return;
        }
        _dunTarget = null;   // never leave a stale pending action behind this path
        if (myTurn) { _dunQueuedAttack = null; sayU(`Attacking ${en.name}.`); dungeonAction('attack', { targetUid: en.uid }); }
        else {
          // Off-turn lock → the SERVER queues the attack and fires it the moment
          // the turn comes (re-locking replaces it). Local mirror only feeds the
          // E-menu "locked" readout.
          _dunQueuedAttack = en.uid; emitAim(en.uid);
          dungeonAction('attack', { targetUid: en.uid });
          sayU(`${en.name} locked in — your attack fires the moment your turn comes.`);
        }
        return;
      }
      // C = Cantrip: cycle your at-will ray's element (cold → acid → electricity →
      // …) — a free action, any time. Casters only; announces the new element.
      if (k === 'c') {
        e.preventDefault();
        if (_blindHelp) { window.BlindMode.speak('C: switch your cantrip element.', 'urgent'); return; }
        const ct = meM.cantrip;
        if (!ct || !(ct.choices || []).length) { window.BlindMode.speak('You have no cantrip to switch.', 'urgent'); return; }
        const idx = ct.choices.findIndex(x => x.key === ct.current);
        const next = ct.choices[(idx + 1) % ct.choices.length];
        window.BlindMode.speak(`Cantrip: ${next.name}, ${next.dtype}.`, 'urgent');
        dungeonAction('cantrip', { key: next.key });
        return;
      }
      // M = Money: the gold this run has piled up so far (the run pool), plus depth.
      if (k === 'm') {
        e.preventDefault();
        if (_blindHelp) { window.BlindMode.speak('M: gold earned this run.', 'urgent'); return; }
        const pool = d.runGold | 0;
        window.BlindMode.speak(`${pool} gold in the run pool, depth ${d.depth | 0}.`, 'urgent');
        return;
      }
      // L = Life: your current HP and any status (e.g. "5 of 35 HP, paralyzed").
      if (k === 'l') {
        e.preventDefault();
        if (_blindHelp) { window.BlindMode.speak('L: your life and status.', 'urgent'); return; }
        if (!meM.playerId) { window.BlindMode.speak('You are not in the party.', 'urgent'); return; }
        const hp = Math.max(0, meM.hp | 0), max = meM.maxHp | 0;
        const buffs = (meM.buffs || []).map(b => String(b.label || '').toLowerCase()).filter(Boolean);
        const conds = (meM.conditions || []).map(c => String(c.label || '').toLowerCase()).filter(Boolean);
        // Lead with LEVEL + class so a blind player can confirm what level they are at
        // any time (Josh: "I cannot confirm my level by any means in the dungeon").
        const lvl = meM.level ? `Level ${meM.level}${meM.cls ? ' ' + meM.cls : ''}, ` : '';
        let s = `${lvl}${hp} of ${max} HP`;
        if (meM.dead) s += ', dead';
        else if (meM.downed || hp <= 0) s += ', downed';
        const statuses = [...buffs, ...conds];   // buffs (boons) then conditions (debuffs)
        if (statuses.length) s += ', ' + statuses.join(', ');
        window.BlindMode.speak(s + '.', 'urgent');
        return;
      }
      // H = party Health: a quick HP run-down of every delver (dungeon only — at the
      // poker table H re-reads your hand; the two key sets are separate by screen).
      if (k === 'h') {
        e.preventDefault();
        if (_blindHelp) { window.BlindMode.speak('H: party health summary.', 'urgent'); return; }
        const party = (d.party || []).filter(p => !p.left);
        if (!party.length) { window.BlindMode.speak('No party.', 'urgent'); return; }
        const parts = party.map(p => {
          const hp = Math.max(0, p.hp | 0), max = p.maxHp | 0;
          let s = `${p.nickname} ${hp} of ${max}`;   // no "you," self-label — Josh knows which character he plays
          if (p.dead) s += ', dead';
          else if (p.downed || hp <= 0) s += ', down';
          return s;
        });
        window.BlindMode.speak('Party: ' + parts.join('; ') + '.', 'urgent');
        return;
      }
      if (/^[1-9]$/.test(k)) {
        e.preventDefault();
        const n = parseInt(k, 10);
        // MUST be the SAME filtered, deadliest-first list the spoken prompt reads (aliveE)
        // — not a fresh unfiltered rebuild. v3.37.64 filtered ally SUMMONS + darkness out of
        // aliveE and every spoken list, but THIS number-key picker still rebuilt its own
        // unfiltered `alive`, so pressing "1" indexed a DIFFERENT list than the one Josh
        // heard: Jason's bone devil (a summon) still occupied a slot here and shifted every
        // number, so "attack the Elite Greenbrier" fired at the wrong foe — or at the devil
        // (Josh 2026-07-21, runs mellow-walnut / golden-biscuit / invisible-biscuit, 100%
        // confirmed). Reusing aliveE makes the numbers he hears the numbers he presses.
        const alive = aliveE;
        // (0) In enemy-inspect mode, a number jumps to + describes that enemy.
        if (_dunEnemyMode) {
          const en = alive[n - 1];
          if (!en) { sayU(`No enemy ${n}.`); return; }
          _dunEnemyIdx = n - 1; sayU(enemyDesc(en, n - 1)); return;
        }
        // (a) In "select a target" mode, the number picks the enemy and fires the
        //     pending action on it.
        if (_dunTarget) {
          // The turn may have ended while a target was pending — never fire off-turn.
          if (!myTurn && d.status !== 'exploring') { _dunTarget = null; window.BlindMode.speak('Not your turn.', 'urgent'); return; }   // v3.37.114: uniform exploring pass-through
          const tgt = alive[n - 1];
          if (!tgt) { window.BlindMode.speak(`No enemy ${n}.`, 'urgent'); return; }
          const pend = _dunTarget; _dunTarget = null;
          window.BlindMode.speak(`${pend.label} ${tgt.name}.`, 'urgent');
          if (pend.kind === 'attack') dungeonAction('attack', { targetUid: tgt.uid });
          else if (pend.aoeAll) dungeonAction('ability', { slot: pend.slot, targetUid: tgt.uid, targetUids: [tgt.uid, ...alive.filter(x => x.uid !== tgt.uid).slice(0, 5).map(x => x.uid)] });   // aimed AoE (Sunbeam): the pick leads, the sweep follows
          else dungeonAction('ability', { slot: pend.slot, targetUid: tgt.uid, targetUids: [tgt.uid] });
          return;
        }
        // (b) Otherwise the number chooses an action from the blind action list:
        //     1 = Attack, then each class FEATURE, then "Spellbook" (casters).
        const act = blindActions[n - 1];
        if (!act) { window.BlindMode.speak(`Key ${n} is unassigned. Press N to map it.`, 'urgent'); return; }
        if (_blindHelp) { window.BlindMode.speak(`${n}: ${act.label}.`, 'urgent'); return; }
        // Spellbook → open the sub-mode (numbers pick a spell LEVEL, Tab cycles
        // spells, Return casts). Browsable off-turn; the cast itself checks turn.
        if (act.kind === 'spellbook') {
          const _sbLocked = spells.every(sp => sp.available === false);
          if (_sbLocked && spells.length) {   // v3.37.138 (Josh): the book shows from level 1 — and says when it wakes
            const _sbMin = Math.min(...spells.map(sp => sp.minLevel || 1));
            sayU(`Spellbook. No spells available yet — your first spells unlock at level ${_sbMin}. The X key reads your whole progression.`);
            return;
          }
          _dunSbMode = true; _dunSbLevel = null; _dunSbIdx = -1; _spellbookOpen = true;
          if (document.body.dataset.screen === 'dungeon') renderDungeon();
          const _sbTail = (_vSpells.length && !_sbApartSaid) ? ` Your ${_vKind.toLowerCase()} spells are not in here: they are cast from the V key.` : '';   // v3.37.184: said once per page load
          if (_sbTail) _sbApartSaid = true;
          sayU(`Spellbook. Levels: ${spellLevels.map(ord).join(', ')}. Pick a level, then press a spell's number to cast it. Escape to close.${_sbTail}`);
          return;
        }
        if (act.kind === 'maneuvers') {   // Combat Maneuvers submenu (v3.37.138, Josh's stable-pad design)
          if (!maneuvers.length) { sayU('No combat maneuvers available.'); return; }
          _dunManeuvers = true; _dunMvIdx = -1;
          sayU('Combat maneuvers: ' + maneuvers.map((f, i) => `${i + 1} ${f.label}`).join(', ') + '. Press a number to use one, Tab or arrows to hear what each does, Escape to close.');
          return;
        }
        if (act.kind === 'racial') {   // v3.37.165: Racial Abilities submenu
          if (!racial.length) { sayU('No racial abilities available.'); return; }
          _dunRacial = true; _dunRcIdx = -1;
          sayU((racial.some(f => f.ab && f.ab.blood) ? 'Bloodline and racial abilities: ' : 'Racial abilities: ') + racial.map((f, i) => `${i + 1} ${f.label}${f.ab && f.ab.usesLeft === 0 ? ', spent' : ''}`).join(', ') + '. Press a number to use one, Tab or arrows to hear what each does, Escape to close. They refill every fifth room.');
          return;
        }
        if (act.kind === 'imbued') {   // magus Imbued Shots submenu (Josh's Reese layout)
          if (!imbued.length) { sayU('No imbued shots available yet.'); return; }
          _dunImbuedMode = true;
          sayU('Imbued shots: ' + imbued.map((s, i) => `${i + 1} ${imbuedName(s.ab)}`).join(', ') + '. Press a number to fire, Escape to close.');
          return;
        }
        if (!myTurn && d.status !== 'exploring') { window.BlindMode.speak('Not your turn.', 'ambient'); return; }   // AMBIENT — never cut off the end-of-room report (Josh); pre-door casts pass through (v3.37.111)
        const ab = act.ab || null;
        const label = act.label;
        // Ally-targeted FEATURE (a druid's Cure, Barkskin, Bull's Strength…) →
        // prompt for the ally (numbers pick, Return = smart auto-pick).
        if (ab && ab.allyPick) {
          const party = (d.party || []).filter(p => !p.left && !p.dead);
          _dunAllyPick = { slot: act.slot, label, allies: party.map(p => p.playerId) };
          const list = party.map((p, i) => `${i + 1} ${p.nickname}${p.playerId === meId ? ', you' : ''}`).join(', ');
          sayU(`${label} on whom? ${list}. Press a number, or Return for the best target.`);
          return;
        }
        // Dispel Magic feature (e.g. druid) — pick an afflicted ally or enchanted foe.
        if (ab && ab.dispelPick) {
          const CC = ['held', 'paralyzed', 'slowed', 'blinded'];   // v3.37.77: DISPEL-clearable only — grapple/stun/sickness are PHYSICAL, not spell effects, so the server refuses them (Josh: "it says I can strip grapple but won't let me")
          const allies = (d.party || []).filter(p => !p.left && !p.dead && (p.conditions || []).some(c => CC.includes(c.key)));
          const foes = alive.filter(e => (e.buffs || []).length);
          const targets = allies.map(p => ({ kind: 'ally', id: p.playerId, name: p.nickname }))
                       .concat(foes.map(e => ({ kind: 'foe', id: e.uid, name: e.name })));
          if (!targets.length) { sayU(`Casting ${label}.`); dungeonAction('ability', { slot: act.slot }); return; }
          _dunDispelPick = { slot: act.slot, label, targets };
          const list = targets.map((t, i) => `${i + 1} ${t.name}${t.kind === 'ally' ? ' (cleanse)' : ' (strip)'}`).join(', ');
          sayU(`${label} on whom? ${list}. Press a number, or Return for the best target.`);
          return;
        }
        // Channel feature — offensive (sear undead) vs defensive (heal party).
        if (ab && ab.modePick) {
          _dunModePick = { slot: act.slot, label };
          sayU(`${label}: press 1 to heal the party, 2 to sear the undead, or Return for the smart choice.`);
          return;
        }
        // Single-enemy-target actions (basic attack, or an ability that targets one
        // enemy) with MORE THAN ONE foe alive → ask which enemy; the next number
        // selects it. One foe (or an AoE/self/ally action) just fires.
        const singleEnemyTarget = act.kind === 'attack' || (ab && ab.target === 'enemy');
        if (singleEnemyTarget && alive.length > 1) {
          _dunTarget = { kind: act.kind === 'attack' ? 'attack' : 'ability', slot: act.slot, label };
          // Same terse format as the hot-list (Josh 2026-07-12): HP as a PERCENT, flying
          // only if flying, and any DEBUFF the party has landed — NOT HP totals or enemy
          // buffs (deep detail lives in the E-inspector; this is a snap-decision pick).
          const list = alive.slice(0, 9).map((x, i) => {
            const pct = Math.round(100 * Math.max(0, x.hp | 0) / (x.maxHp || 1));
            const debs = (x.conditions || []).map(c => c.label).filter(Boolean);
            return `${i + 1}, ${x.name}, ${pct}%${x.flying ? ', flying' : ''}${debs.length ? ', ' + debs.join(', ') : ''}`;
          }).join('; ');
          window.BlindMode.speak(`${label} — select ${(ab && (ab.maxTargets || 1) > 1) ? `the lead target (it reaches up to ${ab.maxTargets} foes, your pick first)` : 'a target'}, deadliest first: ${list}.`, 'urgent');   // v3.37.181
          return;
        }
        const targetUid = alive[0]?.uid;
        window.BlindMode.speak(`${label}.`, 'urgent');
        if (act.kind === 'attack') dungeonAction('attack', { targetUid });
        else dungeonAction('ability', { slot: act.slot, targetUid, targetUids: alive.slice(0, 6).map(x => x.uid) });
        return;
      }
      // 0 = open the next door. Number-row zero AND numpad zero both land here
      // (Numpad0's e.key is '0'). Return and O are deliberately NOT door keys in
      // blind mode (Josh's report): Return's only job is confirming inside the
      // spellbook / session menu / enemy inspect sub-modes.
      if (k === '0') {
        e.preventDefault();
        if (_blindHelp) { window.BlindMode.speak('0: open the next door. Number row or numpad.', 'urgent'); return; }
        if (d.status === 'combat') { window.BlindMode.speak('Cannot open a door during combat.', 'urgent'); return; }
        window.BlindMode.speak('Opening the door.', 'urgent'); dungeonAction('door'); return;
      }
      // . (period) is UNMAPPED (Josh: kept cancelling his run by fat-fingering it
      // while moving fast). Cancel-run now lives ONLY in the Escape session menu.
      if (e.key === '.') {
        e.preventDefault();
        if (_blindHelp) window.BlindMode.speak('Period: unassigned.', 'urgent');   // (Josh: no need to re-explain where cancel-run went)
        return;
      }
      // Esc → session controls. If a dropdown/overlay is open, let the global Esc
      // handler close that first; otherwise jump focus to the Spectate / Leave /
      // Cancel group and announce it.
      if (e.key === 'Escape') {
        if (_dunTarget) { e.preventDefault(); _dunTarget = null; window.BlindMode.speak('Target selection cancelled.', 'urgent'); return; }
        const overlayOpen = _spellbookOpen || _recruitOpen || _bankDollOpen
          || !!document.querySelector('.modal:not([hidden])')
          || !!$('#audioMenu')?.classList.contains('is-open');
        if (overlayOpen) return;
        e.preventDefault();
        if (_blindHelp) { window.BlindMode.speak('Escape: open the session menu — spectate, bail out with your share, leave, or cancel.', 'urgent'); return; }
        _dunSessionMode = true; _dunSessionIdx = 0;
        window.BlindMode.speak('Session menu. Tab through spectate, bail out with your share, leave dungeon, and cancel run; Return to choose; Escape to exit. Spectate.', 'urgent');
        return;
      }
      // B = read out the whole party's active buffs and conditions (Josh: L
      // already reads HIS own HP + buffs; B covers the rest of the team). Bail
      // moved to the Escape session menu so a stray B can't end your run.
      if (k === 'b') {
        e.preventDefault();
        if (_blindHelp) { sayU('B: read every party member’s active buffs. Debuffs are on the D key now. Bail lives in the Escape menu.'); return; }
        const liveP = (d.party || []).filter(p => !p.left && !p.dead);
        if (!liveP.length) { sayU('No party members.'); return; }
        // Streamlined (Josh): report buffs that matter to the PARTY — haste, communal/
        // party buffs, and notable conditions — but skip each character's personal
        // attack toggles (Power Attack / Deadly Aim / Rapid Shot), which are their
        // own business, not party info.
        const PERSONAL = new Set(['powerattack', 'deadlyaim', 'rapidshot', 'fightdefensively']);
        const lines = liveP.map(p => {
          const items = (p.buffs || []).filter(b => !PERSONAL.has(b.key)).map(b => b.label);   // BUFFS only — debuffs moved to the D key (Josh), keeps B short
          return `${p.nickname}: ${items.length ? items.join(', ') : 'no buffs'}`;   // no "you," self-label (Josh knows which character he plays)
        });
        sayU('Party buffs. ' + lines.join('. ') + '.');
        return;
      }
      // D = DEBUFFS ONLY, on you and the party (Josh): a fast "who's held / what bad
      // thing is up" without wading through everyone's buffs (the B report). Lists only
      // members who actually HAVE a debuff (conditions), so it stays short mid-fight.
      if (k === 'd') {
        e.preventDefault();
        if (_blindHelp) { sayU('D: debuffs only — bad conditions on you and the party, like held or sickened.'); return; }
        const liveP = (d.party || []).filter(p => !p.left && !p.dead);
        if (!liveP.length) { sayU('No party members.'); return; }
        const lines = liveP.map(p => {
          const debs = (p.conditions || []).map(c => c.label).filter(Boolean);
          return debs.length ? `${p.nickname}: ${debs.join(', ')}` : null;
        }).filter(Boolean);
        sayU(lines.length ? 'Debuffs. ' + lines.join('. ') + '.' : 'No debuffs on the party.');
        return;
      }
      // Blind mode NEVER falls through to the sighted letter scheme below — that
      // leak is how O and Return opened doors, B bailed from inside help mode, and
      // Q/W fired abilities (all Josh's 6/11 report). Unassigned letters answer in
      // help mode ("S: not assigned") and otherwise point at the real keys.
      if (/^[a-z]$/.test(k)) {
        if (k === 's' || k === 'a') return;   // S (stop/silence) and A (repeat) are GLOBAL keys — their own handlers own them (describe in help mode, act otherwise). Don't bucket them as "not assigned" (Josh 2026-07-11/12).
        e.preventDefault();
        // Terse (Josh 2026-07-11): a stray key just needs "not mapped," not the whole
        // where-the-actions-live spiel every time.
        if (_blindHelp) sayU(`${k.toUpperCase()}: not mapped.`);
        else if (['q', 'w', 'o'].includes(k)) sayU('Not mapped.');
        return;
      }
      // Return outside the sub-modes has no job (it confirms in the spellbook,
      // session menu, and enemy inspect). Swallow it when nothing has focus so it
      // can't leak into the sighted door binding; leave it alone on a focused
      // control so buttons still click.
      if ((e.key === 'Enter' || e.code === 'NumpadEnter') && (!document.activeElement || document.activeElement === document.body)) {
        e.preventDefault();
        if (_blindHelp) sayU('Return: confirms inside the spellbook, session menu, and enemy inspect. 0 opens doors.');
        return;
      }
      return;   // anything else: ignored in blind mode (Tab keeps its browser default)
    }
    // Loot roll: R = roll d20, P = pass (only when it's mine to decide).
    if (d.lootRoll) {
      const mine = (d.lootRoll.decided || {})[state.me?.player_id];
      const elig = (d.lootRoll.eligible || []).includes(state.me?.player_id);
      if (elig && mine === undefined) {
        if (k === 'r') { e.preventDefault(); dungeonAction('lootroll', { roll: true }); return; }
        if (k === 'p') { e.preventDefault(); dungeonAction('lootroll', { roll: false }); return; }
      }
    }
    if (/^[1-9]$/.test(k)) {
      // Sighted number-target select — same targetable filter as the blind picker and the
      // on-screen grid (summons/darkened aren't targetable foes), v3.37.74.
      const alive = (d.enemies || []).filter(x => x.alive && !x.summoned && !x.darkened);
      const uid = alive[parseInt(k, 10) - 1]?.uid;
      if (uid) {
        const i = _dungeonSel.indexOf(uid);
        if (i >= 0) _dungeonSel.splice(i, 1);
        else { _dungeonSel.push(uid); if (_dungeonSel.length > 2) _dungeonSel.shift(); }
        renderDungeon();
      }
      e.preventDefault(); return;
    }
    // A = at-will attack, Q/W = the two class abilities, O/Enter = door, B = bail.
    let act = null, slot = 0;
    if (k === 'a') act = 'attack';
    else if (k === 'q') { act = 'ability'; slot = 0; }
    else if (k === 'w') { act = 'ability'; slot = 1; }
    else if (k === 'o' || k === 'enter') act = 'door';
    else if (k === 'b') act = 'bail';
    if (!act) return;
    e.preventDefault();
    if (act === 'attack') dungeonAction('attack', { targetUid: _dungeonSel[0] });
    else if (act === 'ability') dungeonAction('ability', { slot, targetUid: _dungeonSel[0], targetUids: _dungeonSel.slice(0, 6) });
    else dungeonAction(act);
    // Keep the pick when the action QUEUED (off-turn) — see the click handler above.
    const _live2 = !!(state.dungeon && state.dungeon.turn && state.me && state.dungeon.turn.id === state.me.player_id);
    if ((act === 'attack' || act === 'ability') && _live2) _dungeonSel = [];
  });

  // Incremental chat events (in addition to the snapshot in table:state).
  socket.on('table:chat', (entry) => {
    if (entry && typeof entry === 'object') {
      appendChatEntry(entry);
      window.BlindMode?.onChat?.(entry);
      // Banter audio attached server-side. Two flavours:
      //   - entry.audioUrl  static MP3 from public/audio/ (Crisp's
      //                     chirps, Elfrip's burps — no 11labs call)
      //   - entry.audio     base64 MP3 from 11labs synthesis
      // Both gated by the same banter-voice toggle.
      if (_bannerVoiceEnabled && entry.kind === 'banter') {
        if (entry.audioUrl) {
          // In the dungeon, table banter (incl. Crisp/Elfrip chirps) is muffled —
          // SAME muffle as the 11labs voices (shared VOICE_MUFFLE_* constants).
          if (_inDungeon) { playUrl(entry.audioUrl, _voiceVolume * VOICE_MUFFLE_VOL, true, VOICE_MUFFLE_HZ); }
          else { enqueueVoiceUrl(entry.audioUrl); }   // through the SpeechBus — no overlap with narration
        } else if (entry.audio) {
          enqueueVoice(entry.audio, entry.audioMime || 'audio/mpeg', _inDungeon);   // muffle when down in the dungeon
        }
      }
      // Fight-gag SFX play for EVERYONE at the table, independent of the
      // banter-voice toggle — it's a shared event, like a card sound. Gated
      // by the per-category combat toggle (sword / lightning / fart).
      if (entry.kind === 'fight' && entry.audioUrl && combatSoundEnabled(entry.audioUrl)) {
        try { const fx = new Audio(entry.audioUrl); fx.volume = _combatVolume; fx.play().catch(()=>{}); } catch (_) {}
      }
    }
  });

  // ===== Roster picker =====
  /** Compute total worth = chips + market value of every gear slot. */
  function rosterWealth(p) {
    let total = Number(p.chips || 0);
    try {
      const gear = JSON.parse(p.gear || '{}') || {};
      for (const slot of GEAR_SLOTS) {
        const tier = gear[slot] || 0;
        if (tier) total += gearPrice(slot, tier);
      }
    } catch (_) {}
    return total;
  }
  /** Count how many of the 6 gear slots a player owns. */
  function rosterGearCount(p) {
    try {
      const gear = JSON.parse(p.gear || '{}') || {};
      return GEAR_SLOTS.filter(s => gear[s]).length;
    } catch { return 0; }
  }

  function rosterCardHtml(p) {
    const wealth = rosterWealth(p);
    const gearCount = rosterGearCount(p);
    const badge = p.is_bot
      ? `<span class="roster-pick__badge roster-pick__badge--bot" title="AI-playable character — superseded while a human controls the seat">🤖 AI</span>`
      : `<span class="roster-pick__badge roster-pick__badge--human" title="Reserved human seat — AI never plays this identity">👤 Human</span>`;
    // Show chips on first line; total worth + gear count on second line
    // when there's gear or accumulated wealth beyond the buy-in.
    const chipsLine = `<div class="roster-pick__chips">💰 ${formatChips(p.chips)} gp</div>`;
    const wealthLine = (wealth > Number(p.chips || 0))
      ? `<div class="roster-pick__worth" title="Total wealth (chips + market value of gear)">⚔️ ${formatChips(wealth)} gp${gearCount ? ' · ' + gearCount + '/6' : ''}</div>`
      : '';
    return `
      ${badge}
      <div class="roster-pick__avatar">${renderAvatar(p.avatar_id)}</div>
      <div class="roster-pick__nick">${escapeText(p.nickname)}</div>
      ${chipsLine}
      ${wealthLine}`;
  }

  function renderRoster() {
    const host = $('#rosterGrid');
    host.innerHTML = '';
    // "Create New Player" — ALWAYS the first option (Tobias). Prompts for a name,
    // creates a fresh human identity server-side, then drops into the avatar/confirm
    // screen like any other pick.
    {
      const wrap = document.createElement('div');
      wrap.className = 'roster-section-grid';
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'roster-pick roster-pick--create';
      btn.innerHTML = `<span class="roster-pick__badge roster-pick__badge--human" title="Make a brand-new human seat">✨ New</span>
        <div class="roster-pick__avatar" style="font-size:2em;display:flex;align-items:center;justify-content:center">➕</div>
        <div class="roster-pick__nick">Create New Player</div>
        <div class="roster-pick__chips">Start a fresh seat</div>`;
      btn.addEventListener('click', () => {
        const name = (window.prompt('New player name:') || '').trim();
        if (!name) return;
        socket.emit('lobby:createPlayer', { name }, (resp) => {
          if (!resp?.ok) { toast(resp?.error || 'Could not create player', true); return; }
          state.roster = [...(state.roster || []).filter(r => r.player_id !== resp.player.player_id), resp.player];
          onPickName(resp.player.player_id);
        });
      });
      wrap.appendChild(btn);
      host.appendChild(wrap);
    }
    const all = state.roster || [];
    const humans = all.filter(p => !p.is_bot)
      .sort((a, b) => (a.nickname || '').localeCompare(b.nickname || '', undefined, { sensitivity: 'base' }));
    // AI characters sorted by wealth (richest first) — makes the list a
    // mini secondary leaderboard right in the picker.
    const bots = all.filter(p => p.is_bot)
      .map(p => ({ p, w: rosterWealth(p) }))
      .sort((a, b) => b.w - a.w)
      .map(x => x.p);

    function makeCard(p) {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'roster-pick ' + (p.is_bot ? 'roster-pick--bot' : 'roster-pick--reserved');
      card.dataset.playerId = p.player_id;
      card.innerHTML = rosterCardHtml(p);
      card.addEventListener('click', () => onPickName(p.player_id));
      return card;
    }

    function section(title, subtitle, players, kind) {
      const head = document.createElement('div');
      head.className = 'roster-section-head roster-section-head--' + kind;
      head.innerHTML = `<h2>${title}</h2><p>${subtitle}</p>`;
      host.appendChild(head);
      const grid = document.createElement('div');
      grid.className = 'roster-section-grid';
      for (const p of players) grid.appendChild(makeCard(p));
      host.appendChild(grid);
    }

    if (humans.length) {
      section('👤 Reserved Humans',
        `${humans.length} seats saved for real friends — AI never plays these.`,
        humans, 'human');
    }
    if (bots.length) {
      section('🤖 AI Characters',
        `${bots.length} personalities you can sit in for. Pick one and you take over their fortune, gear, and seat. Ranked by current worth.`,
        bots, 'bot');
    }
  }

  function onPickName(playerId) {
    const p = state.roster.find(r => r.player_id === playerId);
    if (!p) return;
    state.pendingPlayerId = playerId;
    state.pendingAvatar = p.avatar_id;
    setScreen('confirm');
    renderConfirm();
  }

  // ===== Confirm — token gallery picker =====
  async function ensureTokensLoaded() {
    if (state.tokens) return state.tokens;
    try {
      const r = await fetch('/tokens/manifest.json', { cache: 'no-cache' });
      if (!r.ok) throw new Error('manifest ' + r.status);
      const data = await r.json();
      if (!Array.isArray(data)) throw new Error('bad manifest shape');
      // Sort order: PCs first (most-pickable), then iconic villains,
      // then NPCs (allied / non-antagonist named characters), then
      // generic recent tokens. Inside each tier, alphabetical.
      const rank = t => t.pc ? 0 : (t.villain ? 1 : (t.npc ? 2 : 3));
      data.sort((a, b) => {
        const r = rank(a) - rank(b);
        if (r) return r;
        return (a.name || '').localeCompare(b.name || '', undefined, { sensitivity: 'base' });
      });
      state.tokens = data;
    } catch (e) {
      console.warn('[tokens] could not load gallery:', e);
      state.tokens = [];   // sentinel so we don't refetch on every render
    }
    return state.tokens;
  }

  /** Render the visible subset of the gallery, optionally filtered by `query`. */
  function renderTokenGrid(query = '') {
    const grid = $('#confirmAvatarGrid');
    if (!grid) return;
    const tokens = state.tokens || [];
    const q = query.trim().toLowerCase();
    const matched = q
      ? tokens.filter(t =>
          t.name.toLowerCase().includes(q)
          || t.id.toLowerCase().includes(q)
          || (t.class    || '').toLowerCase().includes(q)
          || (t.race     || '').toLowerCase().includes(q)
          || (t.player   || '').toLowerCase().includes(q)
          || (t.campaign || '').toLowerCase().includes(q))
      : tokens;
    const counter = $('#tokenCount');
    if (counter) counter.textContent =
      q ? `${matched.length} of ${tokens.length} match "${query}"` : `${tokens.length} tokens`;
    grid.innerHTML = '';

    // ALWAYS render the simple preset avatars first. They need no gallery
    // fetch, so the picker is never empty (even if the token manifest fails
    // to load), and they give a short, easy list for quick or blind picks.
    const presetClick = (id) => () => {
      state.pendingAvatar = id;
      $('#confirmAvatarBig').innerHTML = renderAvatar(id);
      $$('#confirmAvatarGrid .avatar-pick').forEach(el =>
        el.setAttribute('aria-checked', el.dataset.avatar === id ? 'true' : 'false'));
    };
    const presetIds = q ? ALL_AVATARS.filter(a => a.includes(q)) : ALL_AVATARS;
    for (const id of presetIds) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'avatar-pick avatar-pick--preset';
      b.setAttribute('role', 'radio');
      b.dataset.avatar = id;
      const label = id.charAt(0).toUpperCase() + id.slice(1);
      b.title = label;
      b.setAttribute('aria-checked', id === state.pendingAvatar ? 'true' : 'false');
      b.innerHTML = renderAvatar(id) + `<span class="avatar-pick__label">${label}</span>`;
      b.addEventListener('click', presetClick(id));
      grid.appendChild(b);
    }
    // Pin the player's currently-selected token (= last-used, since we
    // initialise pendingAvatar from their persisted avatar_id when the
    // confirm screen opens) to the very top of the visible list, no
    // matter where it falls alphabetically or in the tier ranking.
    // Makes re-selecting the same avatar a one-tap operation.
    let ordered = matched;
    if (state.pendingAvatar) {
      const pinIdx = matched.findIndex(t => t.art === state.pendingAvatar);
      if (pinIdx > 0) {
        ordered = [matched[pinIdx], ...matched.slice(0, pinIdx), ...matched.slice(pinIdx + 1)];
      }
    }
    // Cap rendered items at 200 to keep the DOM snappy; if filter narrows it,
    // they all show.
    const slice = ordered.slice(0, 200);
    for (const tok of slice) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'avatar-pick avatar-pick--token';
      btn.role = 'radio';
      btn.dataset.avatar = tok.art;
      btn.title = tok.name;
      btn.setAttribute('aria-checked', tok.art === state.pendingAvatar ? 'true' : 'false');
      const CAMPAIGN_NAMES = {
        CC: 'Carrion Crown', TG: 'Tyrant\'s Grasp', IG: 'Iron Gods',
        HV: 'Hell\'s Vengeance', HR: 'Hell\'s Rebels', SS: 'Skull & Shackles',
        JG: 'Justice Gorls',
      };
      const subBits = [tok.race, tok.class].filter(Boolean);
      const subLine = (tok.pc || tok.villain) && subBits.length
        ? `<span class="avatar-pick__sub">${escapeText(subBits.join(' · '))}</span>`
        : '';
      const campaignName = tok.campaign ? (CAMPAIGN_NAMES[tok.campaign] || tok.campaign) : '';
      let pcBadge = '';
      if (tok.villain) {
        pcBadge = `<span class="avatar-pick__pcbadge avatar-pick__pcbadge--villain" title="${escapeAttr([campaignName, 'Villain'].filter(Boolean).join(' · '))}">${escapeText(tok.campaign || 'V')}</span>`;
      } else if (tok.npc) {
        pcBadge = `<span class="avatar-pick__pcbadge avatar-pick__pcbadge--npc" title="${escapeAttr([campaignName, 'Named NPC'].filter(Boolean).join(' · '))}">${escapeText(tok.campaign || 'NPC')}</span>`;
      } else if (tok.pc) {
        pcBadge = `<span class="avatar-pick__pcbadge" title="${escapeAttr([campaignName, tok.player ? 'Player: ' + tok.player : ''].filter(Boolean).join(' · '))}">${escapeText(tok.campaign || 'PC')}</span>`;
      }
      btn.innerHTML = `<img class="avatar-img" src="${tok.art}" alt="${escapeAttr(tok.name)}" loading="lazy" />`
                    + pcBadge
                    + `<span class="avatar-pick__label">${escapeText(tok.name)}</span>`
                    + subLine;
      btn.addEventListener('click', () => {
        state.pendingAvatar = tok.art;
        $('#confirmAvatarBig').innerHTML = `<img class="avatar-img" src="${tok.art}" alt="${tok.name}" />`;
        $$('#confirmAvatarGrid .avatar-pick').forEach(el => {
          el.setAttribute('aria-checked', el.dataset.avatar === tok.art ? 'true' : 'false');
        });
      });
      grid.appendChild(btn);
    }
    if (matched.length > slice.length) {
      const more = document.createElement('div');
      more.className = 'avatar-pick__more';
      more.textContent = `(+${matched.length - slice.length} more — narrow your search)`;
      grid.appendChild(more);
    }
  }

  async function renderConfirm() {
    const p = state.roster.find(r => r.player_id === state.pendingPlayerId);
    if (!p) { setScreen('roster'); return; }
    $('#confirmNick').textContent = p.nickname;
    $('#confirmAvatarBig').innerHTML = renderAvatar(state.pendingAvatar);
    // Wire the search box once.
    const search = $('#confirmAvatarSearch');
    if (search && !search._wired) {
      search._wired = true;
      search.addEventListener('input', (e) => renderTokenGrid(e.target.value));
    }
    if (search) search.value = '';
    // Load gallery + render.
    const grid = $('#confirmAvatarGrid');
    grid.innerHTML = '<div class="avatar-pick__more">Loading gallery…</div>';
    await ensureTokensLoaded();
    renderTokenGrid('');
  }
  $('#confirmBackBtn').addEventListener('click', () => {
    state.pendingPlayerId = null;
    setScreen('roster');
    renderRoster();
  });
  $('#confirmGoBtn').addEventListener('click', () => {
    const playerId = state.pendingPlayerId;
    const avatarId = state.pendingAvatar;
    if (!playerId) return;
    socket.emit('lobby:choosePlayer', { playerId }, (resp) => {
      if (!resp?.ok) { toast(resp?.error || 'Could not pick player', true); return; }
      state.me = resp.player;
      try { sessionStorage.setItem(PLAYER_KEY, playerId); } catch (_) {}
      const enter = () => enterTable();
      if (avatarId && avatarId !== state.me.avatar_id) {
        socket.emit('lobby:setAvatar', { avatarId }, (r2) => {
          if (r2?.ok && r2.player) state.me = r2.player;
          enter();
        });
      } else enter();
    });
  });
  // Keyboard shortcut: ENTER on the confirm screen takes the seat right away
  // with the current avatar — no need to scroll the gallery. Great for quick
  // picks and blind users (the avatar search is type-ahead, so Enter there
  // has no other purpose).
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.isComposing) return;
    if (document.body.dataset.screen !== 'confirm') return;
    e.preventDefault();
    $('#confirmGoBtn')?.click();
  });

  // ===== Enter table =====
  function enterTable() {
    setScreen('table');
    paintMe();
    socket.emit('table:join', { tableId: 'main' }, (resp) => {
      if (!resp?.ok) { toast(resp?.error || 'Could not join table', true); return; }
      state.table = resp.state;
      renderTable();
      // Reloaded mid-run? The server says our hero is STILL standing in this
      // table's live dungeon (reconnect grace) — take the player straight back
      // into the run instead of stranding them at the table.
      if (resp.inDungeon) {
        toast('You are still in the dungeon — rejoining your run…');
        window.BlindMode?.speak?.('Reconnected. You are still in the dungeon — rejoining your run.', 'urgent');
        enterDungeon();
      }
    });
  }

  function paintMe() {
    const p = state.me; if (!p) return;
    // Pull this player's stored audio prefs on every paint — handles
    // initial login, switch-player, and refresh-with-restored-session.
    // No-ops cleanly when the keys aren't present yet (defaults kick in).
    loadAudioSettings();
    $('#meNick').textContent = p.nickname;
    // Sync the pronoun dropdown to the player's stored value. Defaults
    // to 'they' if the column is missing (legacy rows / old backend).
    const gsel = $('#meGender');
    if (gsel) gsel.value = (p.gender === 'he' || p.gender === 'she') ? p.gender : 'they';
    // Sync the PF1e class + weapon dropdowns (populated from lobby:pf1meta).
    syncClassWeapon(p);
    $('#meChips').textContent = '💰 ' + formatChips(p.chips) + ' gp';
    // Name the purse badge for screen readers (v3.37.66, Josh): with no label its
    // accessible name was just the raw chip count, so the item chooser found nothing
    // for "money", "bank", or "loan" — the help text says "open your money menu" but
    // no control carried that name. Keep the balance in the label so focusing the
    // badge still reads his gold.
    $('#mePurse')?.setAttribute('aria-label',
      `Money menu — ${formatChips(p.chips)} gp on hand. Opens the Bank of Abadar: loans, debt, and the dungeon.`);
    $('#meAvatar').innerHTML = renderAvatar(p.avatar_id);
    // Chat input becomes available once a character is chosen.
    const chatInput = $('#chatInput');
    const chatSend  = $('#chatSendBtn');
    if (chatInput) { chatInput.disabled = false; chatInput.placeholder = `Say something as ${p.nickname}… (Enter to send)`; }
    if (chatSend)  chatSend.disabled = false;
    // Sit out / Rejoin button label reflects current seat state.
    const mySeat = state.table?.seats?.find(s => s.playerId === p.player_id);
    const sitBtn = $('#sitOutBtn');
    if (sitBtn) {
      if (mySeat?.sittingOut) {
        sitBtn.textContent = 'Rejoin';
        sitBtn.title = 'Come back into the next deal.';
        sitBtn.classList.add('btn--sit-out-active');
      } else {
        sitBtn.textContent = 'Sit out';
        sitBtn.title = 'Keep your seat but skip upcoming deals. Click Rejoin to come back. Cannot undo bets in a hand already in progress.';
        sitBtn.classList.remove('btn--sit-out-active');
      }
    }
    // ---- Abadar-bank hover popover off the chips badge ----
    // Shows the player's outstanding debt and pay-down buttons. Hidden
    // by default; revealed by :hover on desktop, by tap-toggling
    // .is-open on touch. Only this client sees their own debt amount —
    // others get a red dot in the leaderboard but never the number.
    const pop = $('#mePursePop');
    if (pop) {
      const debt = Number(p.rebuy_debt || 0);
      const chips = Number(p.chips || 0);
      // Re-buy now lives in the money dropdown (moved out of the ≡ menu): it's
      // a money action, so it belongs with the bank. It's a LOAN added to debt.
      const rebuyRow = `<div class="purse__actions"><button type="button" class="purse__btn purse__btn--rebuy" data-rebuy aria-label="Loan ${formatChips(state.defaultStack)} gp from the Bank of Abadar — added to your debt" title="Borrow a fresh ${formatChips(state.defaultStack)} gp stack from the Bank of Abadar — a loan added to your debt, paid down with winnings">🏛️ Loan from Abadar · ${formatChips(state.defaultStack)} gp</button></div>`;
      // 🏋️ "Hit the Dungeon" lives tucked inside the money dropdown (a play on
      // "hit the gym"). Clicking it leaves your seat and descends.
      const dungeonRow = `<div class="purse__actions"><button type="button" class="purse__btn purse__btn--dungeon" data-enter-dungeon title="Leave the table and descend into the dungeon to fight monsters for gold">🏋️ Hit the Dungeon</button></div>`;
      // 👁 Spectate — watch + heckle without leaving your seat or joining the
      // fight. Always offered; if nobody's delving the server says so. When a
      // run IS live we tag the button with who's down there.
      const watching = state.dungeonActive && state.dungeonSummary?.party?.length
        ? ` (${escapeText(state.dungeonSummary.party.join(', '))})` : '';
      const spectateRow = `<div class="purse__actions"><button type="button" class="purse__btn purse__btn--spectate" data-spectate-dungeon title="Watch the current dungeon run and heckle the delvers in chat">👁 Spectate the Dungeon${watching}</button></div>`;
      if (debt > 0) {
        const maxAffordable = Math.min(debt, chips);
        const smallPayment = Math.min(maxAffordable, 1000);
        // Render two buttons only if they'd be different amounts.
        const buttons = [];
        if (smallPayment >= 1) {
          buttons.push(`<button type="button" class="purse__btn" data-pay-debt="${smallPayment}">Pay ${formatChips(smallPayment)} gp</button>`);
        }
        if (maxAffordable > smallPayment) {
          buttons.push(`<button type="button" class="purse__btn purse__btn--max" data-pay-debt="${maxAffordable}">Pay ${formatChips(maxAffordable)} gp (max)</button>`);
        }
        const payBlock = buttons.length
          ? `<div class="purse__actions">${buttons.join('')}</div>`
          : `<div class="purse__hint">No chips to spare — keep playing.</div>`;
        pop.innerHTML = `
          <div class="purse__head">🏦 First Bank of Abadar</div>
          <div class="purse__row"><span>Chips on hand</span><span>${formatChips(chips)} gp</span></div>
          <div class="purse__row purse__row--debt"><span>Outstanding loan</span><span>${formatChips(debt)} gp</span></div>
          ${payBlock}
          <div class="purse__foot">Pay it down to clear the red dot from the leaderboard. Full settlement happens automatically on the next Loot Lord reset.</div>
          ${rebuyRow}
          ${dungeonRow}
          ${spectateRow}
        `;
        pop.classList.add('has-content');
      } else {
        pop.innerHTML = `
          <div class="purse__head">🏦 First Bank of Abadar</div>
          <div class="purse__row"><span>Chips on hand</span><span>${formatChips(chips)} gp</span></div>
          <div class="purse__row purse__row--clear"><span>Loan balance</span><span>—</span></div>
          <div class="purse__foot">You owe nothing. Abadar approves.</div>
          ${rebuyRow}
          ${dungeonRow}
          ${spectateRow}
        `;
        pop.classList.add('has-content');
      }
    }
  }

  // ===== Table render =====
  // ── Card-dealing animation ───────────────────────────────────────────
  // On the fresh PREFLOP deal, pitch two card-backs from the dealer's seat
  // out to every player in the hand — real-dealer order (one card to each
  // clockwise from the dealer's left, then a second pass), with a soft
  // flick per card. Purely cosmetic: the real face-down hole cards render
  // normally underneath and the flying backs fade out on landing.
  function _prefersReducedMotion() {
    try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (_) { return false; }
  }
  function spawnDealCard(overlay, ox, oy, tx, ty, delay, flight, withSound) {
    const W = 34, H = W * 106 / 70;
    const card = document.createElement('div');
    card.className = 'deal-card';
    card.innerHTML = window.FolkenCards.faceDown();
    card.style.left = (ox - W / 2) + 'px';
    card.style.top  = (oy - H / 2) + 'px';
    card.style.opacity = '0';
    overlay.appendChild(card);
    const dx = tx - ox, dy = ty - oy;
    const spin = (Math.random() * 36 - 18);  // a little flip/tumble
    let anim;
    try {
      anim = card.animate([
        { transform: 'translate(0,0) rotate(0deg) scale(.66)', opacity: 0.15 },
        { transform: `translate(${dx * 0.5}px, ${dy * 0.5 - 16}px) rotate(${spin * 0.6}deg) scale(1.06)`, opacity: 1, offset: 0.55 },
        { transform: `translate(${dx}px, ${dy}px) rotate(${spin}deg) scale(1)`, opacity: 1 },
      ], { duration: flight, delay, easing: 'cubic-bezier(.25,.6,.3,1)', fill: 'forwards' });
    } catch (_) {
      // No Web Animations API — just drop the card at the target.
      card.style.transform = `translate(${dx}px, ${dy}px)`; card.style.opacity = '1';
    }
    // (Per-card flicks were aurally cluttered even at one-per-player; the deal
    // now uses a single composite sound played once in maybeDealAnimation.
    // `withSound` is retained so per-card audio can be re-enabled later.)
    void withSound;
    const cleanup = () => {
      try {
        const fade = card.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 150, easing: 'ease-out', fill: 'forwards' });
        fade.onfinish = () => card.remove();
      } catch (_) { card.remove(); }
      setTimeout(() => card.remove(), 320);  // safety
    };
    if (anim) anim.onfinish = cleanup; else setTimeout(cleanup, delay + flight);
  }
  function maybeDealAnimation(hand) {
    if (!hand || !hand.startedAt) return;
    if (hand.startedAt === _dealAnimLastHand) return;   // already handled this hand
    const boardLen = hand.board?.length || 0;
    const isPreflopDeal = (hand.state === 'PREFLOP') || boardLen === 0;
    // Mark as seen regardless, so a mid-hand reconnect doesn't animate late.
    _dealAnimLastHand = hand.startedAt;
    if (!isPreflopDeal) return;
    if (!_dealAnimEnabled || _prefersReducedMotion()) return;
    const overlay = $('#dealOverlay');
    const ring = $('#seatRing');
    const players = hand.players || [];
    if (!overlay || !ring || !players.length) return;

    // One composite deal sound for the whole pitch (honors the card mute) —
    // cleaner than per-card flicks overlapping.
    playFromPool(DEAL_POOL);

    // Defer one frame so the collision-avoidance rAF (queued just above)
    // has nudged seats into their final positions before we measure.
    requestAnimationFrame(() => {
      const overlayRect = overlay.getBoundingClientRect();
      if (!overlayRect.width) return;
      // Map rendered seat elements by player id.
      const seatByPid = {};
      for (const el of ring.children) {
        const pid = el.dataset && el.dataset.playerId;
        if (pid) seatByPid[pid] = el;
      }
      const N = players.length;
      const btn = Number.isInteger(hand.dealerButton) ? hand.dealerButton : 0;
      // Origin = the dealer's seat (fallback: ring center).
      const dealerEl = seatByPid[players[btn]?.playerId];
      const oRect = (dealerEl || ring).getBoundingClientRect();
      const ox = oRect.left + oRect.width / 2 - overlayRect.left;
      const oy = oRect.top  + oRect.height / 2 - overlayRect.top;
      // Deal order: player to the dealer's left (SB) first, clockwise,
      // dealer last — exactly how a live dealer pitches.
      const order = [];
      for (let k = 1; k <= N; k++) {
        const p = players[(btn + k) % N];
        const el = p && seatByPid[p.playerId];
        const hole = el && (el.querySelector('.seat__hole') || el.querySelector('.seat__plate') || el);
        if (hole) order.push(hole);
      }
      if (!order.length) return;
      const W = 34;
      let idx = 0;
      // Two passes — one card to each, then the second card. Timing constants
      // (DEAL_STAGGER/DEAL_FLIGHT) are shared with the hole-reveal schedule.
      for (let pass = 0; pass < 2; pass++) {
        for (const hole of order) {
          const r = hole.getBoundingClientRect();
          // Nudge the two cards apart so they land side-by-side, not stacked.
          const offset = (pass === 0 ? -W * 0.33 : W * 0.33);
          const tx = r.left + r.width / 2 - overlayRect.left + offset;
          const ty = r.top  + r.height / 2 - overlayRect.top;
          // One sound per player: only the first card (pass 0) plays a flick.
          spawnDealCard(overlay, ox, oy, tx, ty, idx * DEAL_STAGGER, DEAL_FLIGHT, pass === 0);
          idx++;
        }
      }
    });
  }

  // Build the reveal schedule at the START of a hand so renderTable can hide
  // each in-hand seat's hole cards until their flying card lands. Runs synchronously
  // (no DOM needed) so the first render of the new hand already hides them — no flash.
  function prepareDealReveal(hand) {
    if (!hand || !hand.startedAt) return;
    if (hand.startedAt === _dealRevealPrepHand) return;   // prepped this hand already
    _dealRevealPrepHand = hand.startedAt;
    _dealRevealMap = null; _dealRevealHand = null; _dealRevealUntil = 0;
    const boardLen = hand.board?.length || 0;
    const isPreflopDeal = (hand.state === 'PREFLOP') || boardLen === 0;
    if (!isPreflopDeal) return;
    if (!_dealAnimEnabled || _prefersReducedMotion()) return;
    const players = hand.players || [];
    const N = players.length;
    if (!N) return;
    const btn = Number.isInteger(hand.dealerButton) ? hand.dealerButton : 0;
    const order = [];
    for (let k = 1; k <= N; k++) {
      const p = players[(btn + k) % N];
      if (p && p.playerId) order.push(p.playerId);
    }
    if (!order.length) return;
    const base = Date.now();
    const map = new Map();
    order.forEach((pid, k) => {
      map.set(pid, [
        base + (k) * DEAL_STAGGER + DEAL_FLIGHT,                 // first card lands
        base + (order.length + k) * DEAL_STAGGER + DEAL_FLIGHT,  // second card lands
      ]);
    });
    _dealRevealMap = map;
    _dealRevealHand = hand.startedAt;
    _dealRevealUntil = base + order.length * 2 * DEAL_STAGGER + DEAL_FLIGHT + 300;
    // Timed reveals so cards appear on schedule even without a state event
    // between renders. revealDealtCard re-queries the live DOM each time.
    for (const [pid, lands] of map) {
      lands.forEach((t, ci) => setTimeout(() => revealDealtCard(pid, ci), Math.max(0, t - Date.now())));
    }
    // Safety net: clear the schedule + un-hide anything still hidden.
    setTimeout(() => {
      if (_dealRevealHand === hand.startedAt) { _dealRevealMap = null; _dealRevealHand = null; }
      document.querySelectorAll('.seat__hole .card-svg.card--predeal').forEach(el => el.classList.remove('card--predeal'));
    }, (_dealRevealUntil - base) + 150);
  }
  function revealDealtCard(pid, cardIdx) {
    const ring = $('#seatRing');
    if (!ring) return;
    const seat = [...ring.children].find(el => el.dataset && el.dataset.playerId === pid);
    if (!seat) return;
    const cards = seat.querySelectorAll('.seat__hole .card-svg');
    if (cards[cardIdx]) cards[cardIdx].classList.remove('card--predeal');
  }
  // Given a seat's two card HTML strings, hide (card--predeal) any whose flying
  // card hasn't landed yet, so they fade in on landing. No-op when no deal is
  // animating for the current hand.
  function applyDealPredeal(pid, cardArr, hand) {
    const predeal = (_dealRevealMap && hand && _dealRevealHand === hand.startedAt) ? _dealRevealMap.get(pid) : null;
    if (!predeal) return cardArr.join('');
    const now = Date.now();
    return cardArr.map((h, i) =>
      (i < predeal.length && now < predeal[i])
        ? h.replace('class="card-svg', 'class="card-svg card--predeal')
        : h
    ).join('');
  }

  function renderTable() {
    const t = state.table; if (!t) return;
    renderRecords();   // sidebar "Hall of Records" (biggest single-hand win/loss)
    const hand = t.hand;
    // Fire shuffle/deal SFX based on hand + board transitions. Cheap
    // no-op when nothing changed (compares cached timestamps).
    maybePlayCardSounds(hand);
    // Build the deal-reveal schedule BEFORE seats render, so in-hand hole
    // cards start hidden and fade in as their flying card lands.
    prepareDealReveal(hand);
    const ring = $('#seatRing');
    ring.innerHTML = '';
    const n = t.seats.length;
    const myId = state.me?.player_id;

    t.seats.forEach((seat, i) => {
      // Position seats on an ellipse around the center (board/pot/stage).
      // ry was originally 33 (very flat) but adjacent side-seats overlapped
      // each other vertically. 38 spreads them enough that their plates
      // breathe without pushing the corner seats off the felt.
      const angle = (Math.PI * 2 * i) / n + Math.PI / 2;
      const cx = 50 + Math.cos(angle) * 44;
      const cy = 50 + Math.sin(angle) * 38;
      const isBottomHalf = cy > 50;
      const el = document.createElement('div');
      const isMe = seat.occupied && seat.playerId === myId;
      const handPlayer = hand?.players?.find(p => p.playerId === seat.playerId);
      const isActor = hand && hand.actor && hand.actor === seat.playerId;
      const isFolded = !!handPlayer?.folded;
      const isAllIn = !!handPlayer?.allIn;

      const classes = ['seat'];
      classes.push(seat.occupied ? 'is-taken' : 'is-empty');
      if (isMe) classes.push('is-me');
      if (isActor) classes.push('is-acting');
      if (isFolded) classes.push('is-folded');
      if (seat.isAfk) classes.push('is-afk');
      if (isBottomHalf) classes.push('seat--bottom');
      el.className = classes.join(' ');
      el.style.left = cx + '%'; el.style.top = cy + '%';
      // Tag occupied seats with their player id so the deal animation can
      // locate the dealer seat (origin) and each target hole after render.
      if (seat.occupied && seat.playerId) el.dataset.playerId = seat.playerId;

      if (seat.occupied) {
        // Determine hole-card display
        let holeHtml = '';
        if (handPlayer) {
          let cards = null;
          if (isMe && state.myHole) cards = state.myHole;
          else if (handPlayer.hole) cards = handPlayer.hole;  // exposed at showdown
          if (cards) {
            const cardArr = cards.map(c => window.FolkenCards.card(c).replace('class="card-svg"', 'class="card-svg ' + (isMe ? 'card-svg--mine' : '') + '"'));
            holeHtml = `<div class="seat__hole">${applyDealPredeal(seat.playerId, cardArr, hand)}</div>`;
          } else if (!isFolded) {
            const cardArr = [window.FolkenCards.faceDown(), window.FolkenCards.faceDown()];
            holeHtml = `<div class="seat__hole">${applyDealPredeal(seat.playerId, cardArr, hand)}</div>`;
          }
        } else if (hand) {
          // Seated but NOT in the current hand (joined mid-hand). Make this
          // clear so the player isn't confused about "where are my cards".
          holeHtml = `<div class="seat__waiting">Waiting · next hand</div>`;
        }
        // Determine badge (D, SB, BB)
        let badge = '';
        if (hand) {
          const pIdx = hand.players.findIndex(p => p.playerId === seat.playerId);
          if (pIdx === hand.dealerButton) badge = 'D';
          else if (pIdx === hand.sbIndex) badge = 'SB';
          else if (pIdx === hand.bbIndex) badge = 'BB';
        }
        const badgeHtml = badge ? `<div class="seat__badge">${badge}</div>` : '';
        // Bet display
        const betHtml = handPlayer?.invested
          ? `<div class="seat__bet">bet ${formatChips(handPlayer.invested)}</div>` : '';

        // AI badge is now an avatar-corner overlay (see below) — no
        // longer a line of body text. Inline pills stay for the
        // edge-case statuses: AFK (disconnected) and SIT-OUT (user
        // chose to skip deals).
        const botTag = seat.sittingOut
          ? `<span class="seat__afk-tag" title="Sat out — skipping deals until they Rejoin">sitting out</span>`
          : (!seat.isBot && seat.isAfk
              ? `<span class="seat__afk-tag" title="Disconnected — sitting out until they return">AFK</span>`
              : '');
        const avatarBadge = seat.controlledHuman
          ? `<span class="seat__avatar-ai" style="background:#2e7d32;border-color:#43a047" title="Human-controlled">${escapeText(seat.controllerName || 'Human')}</span>`
          : seat.isBot
            ? `<span class="seat__avatar-ai" title="AI player">AI</span>`
            : '';
        // Subtle intelligence-tier ring on AI tokens — bronze = low,
        // silver = average, gold = high. Intelligence comes from the roster
        // broadcast (state.roster carries bot_intelligence). Humans keep the
        // default brass frame.
        let intelClass = '';
        if (seat.isBot) {
          const rp = (state.roster || []).find(r => r.player_id === seat.playerId);
          const it = rp && rp.bot_intelligence;
          if (it === 'high')         intelClass = ' seat__avatar--intel-high';
          else if (it === 'average') intelClass = ' seat__avatar--intel-avg';
          else if (it === 'low')     intelClass = ' seat__avatar--intel-low';
        }
        // Per-seat kick button. Any seated player can click × on any OTHER
        // occupied seat (human or bot) to kick them — takes effect at end
        // of the current hand, and posts a chat line naming who kicked
        // whom. The pendingStand label shows once the kick is queued.
        const canKick = state.me && seat.playerId !== state.me.player_id;
        const removeBotHtml = canKick
          ? (seat.pendingStand
              ? `<span class="seat__leaving" title="Leaves at end of current hand">leaving after hand</span>`
              : `<button type="button" class="seat__remove" data-kick-player="${escapeAttr(seat.playerId)}" title="Kick ${escapeAttr(seat.nickname)} — takes effect at end of this hand">×</button>`)
          : '';
        // Per-seat FIGHT button (cosmetic gag). Only when I'm seated and the
        // target is someone else — hover the seat to reveal the ⚔️. Purely
        // flavor: it never affects chips or the hand.
        const canFight = state.me && seat.playerId !== state.me.player_id
          && t.seats.some(s => s.occupied && s.playerId === state.me.player_id);
        const pid = escapeAttr(seat.playerId);
        const tnick = escapeAttr(seat.nickname);
        const fightBtnHtml = canFight
          ? `<div class="seat__attacks">`
            + `<button type="button" class="seat__fight" data-fight-player="${pid}" data-attack="melee" title="Melee — swing your weapon at ${tnick}">⚔️</button>`
            + `<button type="button" class="seat__fight seat__fight--bolt" data-fight-player="${pid}" data-attack="lightning" title="Lightning Bolt at ${tnick} (Reflex save)">⚡</button>`
            + `<button type="button" class="seat__fight seat__fight--stink" data-fight-player="${pid}" data-attack="stinking" title="Stinking Cloud on ${tnick} (Fort save)">💨</button>`
            + `</div>`
          : '';
        const sickenedHtml = (seat.sickenedUntil && seat.sickenedUntil > Date.now())
          ? `<span class="seat__sickened" title="Sickened — failed a Stinking Cloud save">🤢</span>`
          : '';
        // Action timer countdown — shown on ANY acting seat now (human
        // OR bot). Tag with data-seat-timer-bot so tickTimers can label
        // it differently for bots ("thinking…") vs humans ("⏱ 0:42").
        const showTimer = isActor && t.actionDeadline;
        const timerHtml = showTimer
          ? `<div class="seat__timer" data-deadline="${t.actionDeadline}" data-seat-timer data-seat-timer-bot="${seat.isBot ? '1' : '0'}"></div>`
          : '';
        // Compact gear summary on the seat plate — small icons + total
        // value. Full bank UI is the bottom-right widget.
        const seatGear = seat.gear || {};
        const seatGearTotal = seat.gearValue || 0;
        const gearIconsHtml = renderSeatGearStrip(seatGear, seatGearTotal);
        // Keep the variable from the old code path to avoid touching every
        // template literal — bank renders gear separately now.
        let swordsHtml = gearIconsHtml;
        // No more in-seat action panel — it lives in #actpanelHost.
        const actionPanelHtml = '';
        // myTurn used by .seat__plate--acting class below.
        const myTurn = isMe && isActor && handPlayer && !handPlayer.folded && !handPlayer.allIn
          && hand.state !== 'SHOWDOWN' && hand.state !== 'COMPLETE';
        // removeBotHtml, badgeHtml, and swordsHtml (gear popup) live
        // OUTSIDE seat__plate so they aren't clipped by the plate's
        // overflow:hidden (which exists to enforce max-height for
        // overlap prevention). They anchor to .seat itself — gear pops
        // up below the plate on hover; badges anchor at the corners.
        el.innerHTML = `
          ${removeBotHtml}
          ${fightBtnHtml}
          ${sickenedHtml}
          ${badgeHtml}
          ${swordsHtml}
          <div class="seat__plate ${myTurn ? 'seat__plate--acting' : ''}">
            <div class="seat__avatar${intelClass}">${renderAvatar(seat.avatarId)}${avatarBadge}${seat.crowned ? `<span class="seat__crown" title="Loot Lord — assembled a full +5 set" style="position:absolute;top:-9px;left:50%;transform:translateX(-50%);font-size:1.15em;line-height:1;z-index:6;pointer-events:none;filter:drop-shadow(0 1px 1px rgba(0,0,0,.7))">👑</span>` : ''}</div>
            <div class="seat__nick" title="${escapeAttr(seat.nickname)}">${escapeText(seat.nickname)}${isAllIn ? ' · ALL-IN' : ''}</div>
            ${botTag}
            <div class="seat__chips">💰 ${formatChips(handPlayer ? handPlayer.stack : seat.chips)} gp</div>
            ${betHtml}
            ${timerHtml}
            ${holeHtml}
            ${actionPanelHtml}
          </div>`;
      } else {
        // Empty seat = a real, focusable button so a screen reader can
        // land on it and announce "Sit down in seat N, button". A bare
        // clickable <div> (the old markup) is invisible to AT and was
        // hard for blind players to select. role/tabindex/aria + Enter
        // and Space activation give full keyboard + SR operability.
        el.innerHTML = `
          <div class="seat__plate seat__plate--empty" role="button" tabindex="0"
               aria-label="Sit down in seat ${seat.index + 1}" title="Sit here">
            <div class="seat__empty">Sit ${seat.index + 1}</div>
          </div>`;
        const plate = el.querySelector('.seat__plate');
        const sit = () => sitDown(seat.index);
        plate.addEventListener('click', sit);
        plate.addEventListener('keydown', (ev) => {
          if (ev.key === 'Enter' || ev.key === ' ' || ev.code === 'Space') {
            ev.preventDefault();
            sit();
          }
        });
      }
      ring.appendChild(el);
    });

    // ----- Collision-avoidance pass -----
    // After all seats are placed via percentage-based (cx, cy), measure
    // their actual pixel rects and nudge any pair that overlaps along
    // their connecting line until they clear. Iterates a few times so
    // multi-seat clusters settle. The CSS max-height on .seat already
    // caps growth; this is the last-line-of-defense for the cramped
    // side-rail positions where vertical centers are only ~150 px apart.
    requestAnimationFrame(() => {
      const seatEls = [...ring.children];
      const ringRect = ring.getBoundingClientRect();
      const PAD = 6;  // breathing-space px between plates
      const MAX_PASSES = 4;
      for (let pass = 0; pass < MAX_PASSES; pass++) {
        let anyMoved = false;
        const rects = seatEls.map(e => e.getBoundingClientRect());
        for (let i = 0; i < seatEls.length; i++) {
          for (let j = i + 1; j < seatEls.length; j++) {
            const a = rects[i], b = rects[j];
            const overlapX = Math.min(a.right, b.right) - Math.max(a.left, b.left);
            const overlapY = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
            if (overlapX <= -PAD || overlapY <= -PAD) continue;
            // Push apart along the line between centers. Resolve along
            // the SHORTER overlap dimension for minimal disturbance.
            const ax = (a.left + a.right) / 2, ay = (a.top + a.bottom) / 2;
            const bx = (b.left + b.right) / 2, by = (b.top + b.bottom) / 2;
            const dx = bx - ax, dy = by - ay;
            const dist = Math.hypot(dx, dy) || 1;
            const need = (Math.abs(overlapX) < Math.abs(overlapY))
              ? overlapX + PAD
              : overlapY + PAD;
            const nudge = need / 2;
            const ux = (dx / dist) * nudge;
            const uy = (dy / dist) * nudge;
            // Apply nudges by adjusting % position relative to the ring.
            const ringW = ringRect.width || 1, ringH = ringRect.height || 1;
            const ax_pct = parseFloat(seatEls[i].style.left) - (ux / ringW * 100);
            const ay_pct = parseFloat(seatEls[i].style.top)  - (uy / ringH * 100);
            const bx_pct = parseFloat(seatEls[j].style.left) + (ux / ringW * 100);
            const by_pct = parseFloat(seatEls[j].style.top)  + (uy / ringH * 100);
            seatEls[i].style.left = ax_pct + '%';
            seatEls[i].style.top  = ay_pct + '%';
            seatEls[j].style.left = bx_pct + '%';
            seatEls[j].style.top  = by_pct + '%';
            anyMoved = true;
          }
        }
        if (!anyMoved) break;
      }
    });

    // Card-dealing animation — fires once on the fresh PREFLOP deal. Runs
    // after the collision pass (queued later) so it reads settled seat
    // positions. Reads `hand` + the just-rendered seat DOM.
    maybeDealAnimation(hand);

    // Community board
    const board = $('#board');
    board.innerHTML = '';
    const dealt = hand?.board || [];
    const totalSlots = hand ? 5 : 0;
    for (let i = 0; i < totalSlots; i++) {
      if (dealt[i]) board.insertAdjacentHTML('beforeend', window.FolkenCards.card(dealt[i]));
      else board.insertAdjacentHTML('beforeend', window.FolkenCards.emptySlot());
    }

    // Pot + stage
    const potTotal = hand?.potTotal || 0;
    $('#pot').textContent = 'Pot ' + formatGp(potTotal);
    $('#pot').style.opacity = hand ? 1 : 0.3;

    const seated = t.seats.filter(s => s.occupied).length;
    const stage = hand ? hand.state : 'WAITING';
    $('#stageBanner').textContent = stageLabel(stage, seated, t.spectatorCount);

    // Spectators (connected but not seated) in the top bar, between the
    // clock and the user profile — rendered as tokens, falling back to
    // comma-joined names when the tokens don't fit the slot.
    renderSpectators(t.spectators);

    // Winner banner
    renderWinnerBanner(hand);

    // Action bar
    renderActionBar(hand);

    // Replace the chat-log render with whatever the server snapshot has.
    // Subsequent `table:chat` events append incrementally without a full redo.
    if (Array.isArray(t.chatLog)) renderChatLog(t.chatLog);

    // Fire the timer text once immediately (otherwise it'd show blank for ~1s).
    tickTimers();

    // The action panel + gear bank live OUTSIDE the seat ring so they
    // survive these full-DOM re-renders. We just refresh their inner
    // content here.
    renderActionPanel();
    renderBank();
    renderSidebarBank();   // left-side gear/purchase column reflects live chip totals
    renderLootLord();

    // Re-apply the saved action-panel drag offset. The panel host element
    // itself is permanent now, but its inline CSS vars can get cleared
    // when innerHTML is set inside it — re-apply defensively.
    applyActpanelOffset();
  }

  // ===== Gear bank (bottom-right of felt) =====
  const GEAR_SVGS = {
    weapon: '<svg viewBox="0 0 24 24" width="22" height="22" stroke="currentColor" stroke-width="1.6" fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="M15 4l5 5-9 9-5-5z"/><path d="M9 11l4 4"/><path d="M4 20l3-3"/></svg>',
    armor:  '<svg viewBox="0 0 24 24" width="22" height="22" stroke="currentColor" stroke-width="1.6" fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/></svg>',
    shield: '<svg viewBox="0 0 24 24" width="22" height="22" stroke="currentColor" stroke-width="1.6" fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l7 3v5c0 5-3 8-7 10-4-2-7-5-7-10V6z"/><path d="M9 11l2 2 4-4"/></svg>',
    cloak:  '<svg viewBox="0 0 24 24" width="22" height="22" stroke="currentColor" stroke-width="1.6" fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="M6 4l-3 7 4 2v9h10v-9l4-2-3-7"/><path d="M9 4c0 2 1 3 3 3s3-1 3-3"/></svg>',
    ring:   '<svg viewBox="0 0 24 24" width="22" height="22" stroke="currentColor" stroke-width="1.6" fill="none" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="15" r="5"/><path d="M9 7l-2-4h10l-2 4"/></svg>',
  };
  // PF1e price formulas, mirrored from backend so we can compute upgrade
  // costs without a round-trip. Keep in sync with db.js GEAR_SLOTS.
  // `short` is the column label used in the bank UI.
  const GEAR_META = {
    weapon: { label: 'Weapon', short: 'Weapon', mw: 315,  mult: 2000 },
    armor:  { label: 'Armor',  short: 'Armor',  mw: 1650, mult: 1000 },
    shield: { label: 'Shield', short: 'Shield', mw: 170,  mult: 1000 },
    cloak:  { label: 'Cloak of Resistance',    short: 'Cloak',  mw: 0,    mult: 1000 },
    ring:   { label: 'Ring of Protection',     short: 'Ring',   mw: 0,    mult: 2000 },
  };
  const GEAR_SLOTS = ['weapon', 'armor', 'shield', 'cloak', 'ring'];
  function gearPrice(slot, tier) {
    const m = GEAR_META[slot];
    if (!m || tier < 1 || tier > 5) return 0;
    return m.mw + tier * tier * m.mult;
  }
  /** Compact strip of the gear icons a player owns, shown under their
   *  chip count. Greys out empty slots. Highlights +5. */
  function renderSeatGearStrip(gear, total) {
    if (!gear) return '';
    const cells = GEAR_SLOTS.map(slot => {
      const tier = gear[slot] || 0;
      if (!tier) {
        const t = slot === 'armor' ? 'Masterwork armor (your class baseline) — no magic enhancement yet' : `${GEAR_META[slot].label}: not owned`;
        return `<span class="seat__gear-cell seat__gear-cell--empty" title="${t}">${GEAR_SVGS[slot]}</span>`;
      }
      const cls = tier === 5 ? 'seat__gear-cell--max' : '';
      return `<span class="seat__gear-cell ${cls}" title="+${tier} ${GEAR_META[slot].label}">${GEAR_SVGS[slot]}<sup>+${tier}</sup></span>`;
    }).join('');
    const totalStr = total ? `<span class="seat__gear-total" title="Total gear value">${formatChips(total)} gp</span>` : '';
    return `<div class="seat__gear">${cells}${totalStr}</div>`;
  }

  const LOOT_LORD_TOTAL = 177135;   // +5 in all 5 slots, PF1e prices

  /** Build the bank rows + progress HTML — used inline inside the
   *  action panel when state.actpanelSection === 'bank'. */
  function buildBankHtml() {
    if (!state.me) return '';
    const t = state.table;
    const mySeat = t?.seats?.find(s => s.playerId === state.me.player_id);
    // Prefer the live seat data (mid-hand updates), but fall back to the
    // roster record when not currently seated — that record carries the
    // persisted gear JSON so the bank doesn't go blank between hands or
    // while sitting out.
    let gear = mySeat?.gear;
    if (!gear) {
      try { gear = JSON.parse(state.me.gear || '{}') || {}; }
      catch (_) { gear = {}; }
    }
    const chips = mySeat?.chips ?? state.me.chips ?? 0;

    const rows = GEAR_SLOTS.map(slot => {
      const cur = gear[slot] || 0;
      const meta = GEAR_META[slot];
      const next = cur < 5 ? cur + 1 : null;
      const upgradeCost = next ? gearPrice(slot, next) - (cur ? gearPrice(slot, cur) : 0) : 0;
      const canAfford = upgradeCost > 0 && chips >= upgradeCost;
      const sellValue = cur ? Math.floor(gearPrice(slot, cur) / 2) : 0;
      const tierBadge = cur
        ? `<span class="bank__tier bank__tier--${cur===5?'max':'on'}">+${cur}</span>`
        : (slot === 'armor'
            ? `<span class="bank__tier bank__tier--off" title="Masterwork armor — your class baseline; buy +N to add a magic enhancement">MW</span>`
            : `<span class="bank__tier bank__tier--off">—</span>`);
      const upgradeBtn = next
        ? `<button type="button" class="bank__btn bank__btn--buy" ${canAfford?'':'disabled'} data-buy-slot="${slot}" data-buy-tier="${next}" title="${cur?'Upgrade to':'Buy a'} +${next} ${meta.label} for ${upgradeCost.toLocaleString()} gp">${cur?'+':'Buy +'}${next}<br><small>${formatChips(upgradeCost)} gp</small></button>`
        : `<button type="button" class="bank__btn bank__btn--max" disabled title="Maxed">+5 ✓</button>`;
      const sellBtn = cur
        ? `<button type="button" class="bank__btn bank__btn--sell" data-sell-slot="${slot}" title="Hock for ${sellValue.toLocaleString()} gp (50% market)">Hock<br><small>+${formatChips(sellValue)}</small></button>`
        : '';
      return `
        <div class="bank__row">
          <div class="bank__icon" title="${meta.label}">${GEAR_SVGS[slot]}</div>
          <div class="bank__label">${meta.short}</div>
          ${tierBadge}
          <div class="bank__actions">${upgradeBtn}${sellBtn}</div>
        </div>`;
    }).join('');

    const totalValue = GEAR_SLOTS.reduce((sum, slot) => {
      const t = gear[slot] || 0;
      return sum + (t ? gearPrice(slot, t) : 0);
    }, 0);
    const progressPct = Math.min(100, Math.round((totalValue / LOOT_LORD_TOTAL) * 100));

    // (The Abadar-debt readout + pay-down buttons live in the hover
    // popover off the topbar #meChips badge, not in this panel. Keeps
    // the gear bank focused on gear.)

    return `
      <div class="bank">
        ${rows}
        <div class="bank__progress" title="Progress to LOOT LORD (full +5 set)">
          <div class="bank__progress-bar" style="width:${progressPct}%"></div>
          <span class="bank__progress-text">${formatChips(totalValue)} / ${formatChips(LOOT_LORD_TOTAL)} · ${progressPct}%</span>
        </div>
      </div>`;
  }

  /** Wealth ranking — chips + total gear value, descending. Returns HTML.
   *  Pulls from state.roster (which carries all humans + bots after the
   *  lobby:roster broadcast). Top 10 only — keeps the panel compact. */
  function buildLeaderboardHtml() {
    const all = (state.roster || []).slice();
    const meId = state.me?.player_id;
    // NET POKER RESULT — money won minus money lost across every logged hand
    // (server-computed from hands.jsonl; survives restarts, resets with the
    // records era). Ranks RESULTS, not bankroll: a loan from Abadar or a
    // dungeon haul doesn't move this board — only poker does.
    function scoreOf(p) { return Number(p.pokerNet || 0); }
    const ranked = all
      .map(p => ({ p, net: scoreOf(p) }))
      .filter(({ p }) => Number(p.pokerHands || 0) > 0)   // never dealt a hand → off the board
      .sort((a, b) => b.net - a.net)
      .slice(0, 10);

    const rows = ranked.map((row, i) => {
      const p = row.p;
      const mine = p.player_id === meId ? 'is-me' : '';
      const rankMedal = i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : (i+1) + '.';
      const lord = p.is_bot ? 'AI' : '';
      // Red dot ⏺ next to indebted players so others know why they're
      // ranked low. Exact amount only shown to the player themselves
      // (see buildBankHtml). Tooltip differs accordingly.
      const debt = Number(p.rebuy_debt || 0);
      const isMine = p.player_id === meId;
      const debtDot = debt > 0
        ? `<span class="lb__debt" title="${isMine ? ('Owe '+debt.toLocaleString()+' gp to the First Bank of Abadar') : 'In debt to the First Bank of Abadar'}">●</span>`
        : '';
      return `
        <li class="lb__row ${mine}">
          <span class="lb__rank">${rankMedal}</span>
          <span class="lb__avatar">${renderAvatar(p.avatar_id)}</span>
          <span class="lb__name">${escapeText(p.nickname)}${lord?'<span class="lb__bot">'+lord+'</span>':''}${debtDot}</span>
          <span class="lb__wealth" style="${row.net < 0 ? 'color:#cc5544' : ''}" title="poker won − lost over ${Number(p.pokerHands || 0).toLocaleString()} hands · cash on hand ${formatChips(p.chips || 0)} gp">${row.net < 0 ? '−' : '+'}${formatChips(Math.abs(row.net))} gp</span>
        </li>`;
    }).join('');
    return `<ol class="lb">${rows}</ol>`;
  }

  /** Refresh the right-side perimeter leaderboard. Same data as the
   *  in-actpanel leaderboard but always visible. */
  // "Hall of Records" under the leaderboard — all-time per-hand extremes
  // (server-tracked in state.table.records, split into all/human/ai). The
  // filter buttons pick which population to show.
  // Both the leaderboard and the Hall of Records default to HUMANS-only, and
  // remember the player's choice across sessions (localStorage).
  const _prefGet = (k, dflt) => { try { return localStorage.getItem(k) || dflt; } catch (_) { return dflt; } };
  const _prefSet = (k, v) => { try { localStorage.setItem(k, v); } catch (_) {} };
  let _recordsFilter = _prefGet('fp_recFilter', 'human');
  function renderRecords() {
    const recs = (state.table && state.table.records) || {};
    // Back-compat: older servers sent a flat object (no all/human/ai split).
    const r = recs[_recordsFilter] || recs.all || recs;
    // id, label, record, value-formatter, optional color class
    const ROWS = [
      ['#recordBiggestWin',   '🥇 Gain',   r.biggestWin,    (x) => '+' + formatChips(x.amount), 'is-win'],
      ['#recordBiggestLoss',  '💀 Loss',   r.biggestLoss,   (x) => '−' + formatChips(x.amount), 'is-loss'],
      ['#recordBiggestPot',   '💰 Pot',    r.biggestPot,    (x) => formatChips(x.amount), ''],
      ['#recordLongestWar',   '⚔️ War',    r.longestWar,    (x) => x.count + ' raises', ''],
      ['#recordBiggestBluff', '🃏 Bluff',  r.biggestBluff,  (x) => formatChips(x.amount), 'is-win'],
      ['#recordUgliestWin',   '🐟 Ugliest', r.ugliestWinner, (x) => escapeText(String(x.hand || '').split(',')[0]), ''],
    ];
    for (const [id, label, rec, valFn, cls] of ROWS) {
      const el = $(id);
      if (!el) continue;
      // Skip identical re-writes — DOM churn here stranded the VoiceOver cursor.
      const put = (html) => { if (el._lastHtml !== html) { el._lastHtml = html; el.innerHTML = html; } };
      if (!rec) {
        put(`<span class="lb-records__label">${label}</span><span class="lb-records__empty">—</span>`);
        continue;
      }
      const when = rec.ts ? new Date(rec.ts).toLocaleDateString() : '';
      const tip = `${rec.nick}${rec.hand ? ' · ' + rec.hand : ''}${when ? ' · ' + when : ''}`;
      put(`<span class="lb-records__label">${label}</span>`
        + `<span class="lb-records__who" title="${escapeAttr(tip)}">${escapeText(rec.nick)}</span>`
        + `<span class="lb-records__amt ${cls}">${valFn(rec)}</span>`);
    }
  }
  // Hu / All filter for the Hall of Records (remembers the choice).
  function _syncRecFilterButtons() {
    $('#sidebarRecords')?.querySelectorAll('[data-rec-filter]').forEach(x => x.classList.toggle('is-active', x.dataset.recFilter === _recordsFilter));
  }
  $('#sidebarRecords')?.addEventListener('click', (e) => {
    const b = e.target.closest('[data-rec-filter]');
    if (!b) return;
    _recordsFilter = b.dataset.recFilter || 'human';
    _prefSet('fp_recFilter', _recordsFilter);
    _syncRecFilterButtons();
    renderRecords();
  });
  _syncRecFilterButtons();   // reflect the stored preference on load

  // Hu / All filter for the leaderboard (remembers the choice).
  let _lbFilter = _prefGet('fp_lbFilter', 'human');
  function _syncLbFilterButtons() {
    $('#sidebarLbFilter')?.querySelectorAll('[data-lb-filter]').forEach(x => x.classList.toggle('is-active', x.dataset.lbFilter === _lbFilter));
  }
  $('#sidebarLbFilter')?.addEventListener('click', (e) => {
    const b = e.target.closest('[data-lb-filter]');
    if (!b) return;
    _lbFilter = b.dataset.lbFilter || 'human';
    _prefSet('fp_lbFilter', _lbFilter);
    _syncLbFilterButtons();
    renderSidebarLeaderboard();
  });
  _syncLbFilterButtons();

  function renderSidebarLeaderboard() {
    const el = $('#sidebarLeaderboard');
    if (!el) return;
    // Only touch the DOM when the board actually CHANGED. Rebuilding identical
    // HTML every broadcast yanked the rug out from under VoiceOver — the
    // cursor got stranded on dead nodes and the macOS Item Chooser went blind.
    const put = (html) => { if (el._lastHtml !== html) { el._lastHtml = html; el.innerHTML = html; } };
    const all = (state.roster || []).slice();
    if (all.length === 0) { put('<li class="lb__empty">No players yet…</li>'); return; }
    const meId = state.me?.player_id;
    // NET POKER RESULT — won minus lost across every logged hand (server-fed
    // pokerNet; same metric as the popup board). Loans, gear and dungeon gold
    // don't move this board — only poker results do.
    function scoreOf(p) { return Number(p.pokerNet || 0); }
    const ranked = all
      .map(p => ({ p, net: scoreOf(p) }))
      .filter(({ p }) => Number(p.pokerHands || 0) > 0)      // never dealt a hand → off the board
      .filter(({ p }) => _lbFilter === 'all' || !p.is_bot)   // Hu = humans only (default)
      .sort((a, b) => b.net - a.net);
    if (!ranked.length) { put(`<li class="lb__empty">${_lbFilter === 'all' ? 'No players yet…' : 'No human players yet…'}</li>`); return; }
    put(ranked.map((row, i) => {
      const p = row.p;
      const mine = p.player_id === meId ? 'is-me' : '';
      const rankMedal = i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : (i+1) + '.';
      const lord = p.is_bot ? '<span class="lb__bot">AI</span>' : '';
      const debt = Number(p.rebuy_debt || 0);
      const isMine = p.player_id === meId;
      const debtDot = debt > 0
        ? `<span class="lb__debt" title="${isMine ? ('Owe '+debt.toLocaleString()+' gp to the First Bank of Abadar') : 'In debt to the First Bank of Abadar'}">●</span>`
        : '';
      return `
        <li class="lb__row ${mine}">
          <span class="lb__rank">${rankMedal}</span>
          <span class="lb__avatar">${renderAvatar(p.avatar_id)}</span>
          <span class="lb__name">${escapeText(p.nickname)}${lord}${debtDot}</span>
          <span class="lb__wealth" style="${row.net < 0 ? 'color:#cc5544' : ''}" title="poker won − lost over ${Number(p.pokerHands || 0).toLocaleString()} hands · cash ${formatChips(p.chips || 0)} gp">${row.net < 0 ? '−' : '+'}${formatChips(Math.abs(row.net))}</span>
        </li>`;
    }).join(''));
  }

  // ===== Loot Bank "paper doll" popover =====
  // The "🎒 My Loot Bank" button stays collapsed; clicking it pops up a paper
  // doll of the player's equipped gear (buy / hock per slot). Dismisses on a
  // click outside, the ✕, or Escape.
  let _bankDollOpen = false;
  let _bankOpener = null;   // the toggle that opened the doll — focus returns here on close
  // A compact equipment-slot card: icon + tier badge + buy/hock buttons.
  function bankSlotCard(slot, gear, chips) {
    const meta = GEAR_META[slot];
    const cur = gear[slot] || 0;
    const next = cur < 5 ? cur + 1 : null;
    const upgradeCost = next ? gearPrice(slot, next) - (cur ? gearPrice(slot, cur) : 0) : 0;
    const canAfford = upgradeCost > 0 && chips >= upgradeCost;
    const sellValue = cur ? Math.floor(gearPrice(slot, cur) / 2) : 0;
    const tierTxt = cur ? `+${cur}` : (slot === 'armor' ? 'Chain' : '—');
    const tierCls = cur === 5 ? 'is-max' : cur ? 'is-on' : 'is-off';
    const buyBtn = next
      ? `<button type="button" class="bank__btn bank__btn--buy" ${canAfford ? '' : 'disabled'} data-buy-slot="${slot}" data-buy-tier="${next}" aria-label="${cur ? 'Upgrade to' : 'Buy'} +${next} ${meta.label}, ${upgradeCost.toLocaleString()} gold${canAfford ? '' : ' — not enough gold'}" title="${cur ? 'Upgrade to' : 'Buy a'} +${next} ${meta.label} — ${upgradeCost.toLocaleString()} gp">${cur ? '⬆ +' : 'Buy +'}${next} · ${formatChips(upgradeCost)}</button>`
      : `<button type="button" class="bank__btn bank__btn--max" disabled aria-label="${meta.label} at maximum, plus 5">+5 ✓</button>`;
    const sellBtn = cur
      ? `<button type="button" class="bank__btn bank__btn--sell" data-sell-slot="${slot}" aria-label="Hock +${cur} ${meta.label} for ${sellValue.toLocaleString()} gold" title="Hock for ${sellValue.toLocaleString()} gp (50% market)">Hock +${formatChips(sellValue)}</button>`
      : '';
    return `<div class="doll-slot">
        <div class="doll-slot__icon" title="${meta.label}">${GEAR_SVGS[slot]}<span class="doll-slot__tier ${tierCls}">${tierTxt}</span></div>
        <div class="doll-slot__label">${meta.short}</div>
        <div class="doll-slot__btns">${buyBtn}${sellBtn}</div>
      </div>`;
  }
  function buildPaperDollHtml() {
    const head = `<div class="bank-doll__head"><span>🎒 My Loot Bank</span><button type="button" class="bank-doll__close" data-bank-close aria-label="Close">✕</button></div>`;
    if (!state.me) return head + '<p class="sidebar-bank__empty">Pick a character to start your collection.</p>';
    const mySeat = state.table?.seats?.find(s => s.playerId === state.me.player_id);
    let gear = mySeat?.gear;
    if (!gear) { try { gear = JSON.parse(state.me.gear || '{}') || {}; } catch (_) { gear = {}; } }
    const chips = mySeat?.chips ?? state.me.chips ?? 0;
    const totalValue = GEAR_SLOTS.reduce((s, slot) => s + ((gear[slot] || 0) ? gearPrice(slot, gear[slot]) : 0), 0);
    const pct = Math.min(100, Math.round(totalValue / LOOT_LORD_TOTAL * 100));
    const avatar = renderAvatar(state.me.avatar_id || mySeat?.avatarId);
    const c = (s) => bankSlotCard(s, gear, chips);
    return head + `
      <div class="bank-doll__grid">
        <div class="bank-doll__col">${c('weapon')}${c('armor')}</div>
        <div class="bank-doll__figure"><div class="bank-doll__avatar">${avatar}</div><div class="bank-doll__chips">💰 ${formatChips(chips)} gp</div></div>
        <div class="bank-doll__col">${c('shield')}${c('cloak')}</div>
      </div>
      <div class="bank-doll__ringrow">${c('ring')}</div>
      <div class="bank__progress" title="Progress to LOOT LORD (full +5 set)"><div class="bank__progress-bar" style="width:${pct}%"></div><span class="bank__progress-text">${formatChips(totalValue)} / ${formatChips(LOOT_LORD_TOTAL)} · ${pct}%</span></div>`;
  }
  // Both the table sidebar button and the dungeon header button open the same
  // (top-level, position:fixed) popover; we anchor it under whichever was used.
  const _bankToggles = () => [$('#sidebarBankToggle'), $('#dungeonBankToggle')].filter(Boolean);
  function openBankDoll(btn) {
    const el = $('#bankDoll'); if (!el) return;
    // RE-ENGAGE, don't rebuild, when it's already open (v3.37.76). A wholesale innerHTML
    // rebuild resets VoiceOver's virtual cursor to the top of the page — so if Josh taps
    // the toggle to "find" a bank that's actually still open, rebuilding would throw his
    // cursor out again. Only build the contents when we're truly opening it; otherwise
    // just re-focus him inside.
    const wasOpen = _bankDollOpen && !el.hidden;
    _bankDollOpen = true; el.hidden = false;
    if (!wasOpen) el.innerHTML = buildPaperDollHtml();
    // Anchor (fixed) just below the button, clamped so it can't run off-screen
    // (the dungeon button sits on the right side of its header).
    const anchor = btn || $('#dungeonBankToggle') || $('#sidebarBankToggle');
    if (anchor) {
      const r = anchor.getBoundingClientRect();
      el.style.top = `${Math.round(r.bottom + 6)}px`;
      el.style.left = `${Math.round(Math.max(8, Math.min(r.left, window.innerWidth - 312)))}px`;
    }
    _bankToggles().forEach(b => b.setAttribute('aria-expanded', 'true'));
    // Accessibility: move keyboard/screen-reader focus INTO the dialog so it can
    // be tabbed through (it lives at the end of the DOM, far from the toggle).
    _bankOpener = anchor || null;
    const first = el.querySelector('button:not([disabled]), [href], input, select, [tabindex]:not([tabindex="-1"])') || el;
    // VoiceOver commonly IGNORES a focus() that fires synchronously inside its own
    // activation (VO+Space), which is why Josh's first click seemed to do nothing and he
    // had to click-away-and-back for it to "reappear" (2026-07-21, persistent). Focus once
    // now for keyboard users, then AGAIN on the next frame — by then the doll has settled
    // and VO honours the move, landing his cursor inside the bank on the FIRST activation.
    // el itself is made focusable as a fallback so focus always lands somewhere inside.
    try { el.tabIndex = -1; } catch (_) {}
    if (first) { try { first.focus(); } catch (_) {} }
    setTimeout(() => { if (_bankDollOpen && el && !el.hidden) { try { (el.querySelector('button:not([disabled]), [href], input, select, [tabindex]:not([tabindex="-1"])') || el).focus(); } catch (_) {} } }, 60);
  }
  function closeBankDoll() {
    const el = $('#bankDoll'); if (el) el.hidden = true;
    _bankDollOpen = false;
    _bankToggles().forEach(b => b.setAttribute('aria-expanded', 'false'));
    // Return focus to whichever toggle opened it (Escape / ✕ / outside-click).
    if (_bankOpener) { try { _bankOpener.focus(); } catch (_) {} _bankOpener = null; }
  }
  // Re-render the open doll when chips/gear change — PRESERVING which control was
  // focused, so a keyboard/SR user isn't kicked out when the table state updates.
  let _bankDirty = false;   // a rebuild was skipped while the user was inside the bank
  function renderSidebarBank(force = false, focusKey = null) {
    if (!_bankDollOpen) return;
    const el = $('#bankDoll'); if (!el) return;
    const a = document.activeElement;
    const focusedInside = !!(a && el.contains(a));
    const html = buildPaperDollHtml();
    if (html === el.innerHTML) { _bankDirty = false; return; }   // nothing changed — leave the DOM (and the SR cursor) alone
    // While the user is INSIDE the bank (tabbing / screen-reader browsing), a live
    // table broadcast must NOT rebuild it — replacing innerHTML resets a screen
    // reader's virtual cursor every couple of seconds ("the store bounces me
    // around"). Defer; the rebuild happens when focus leaves, or immediately after
    // the user's OWN buy/sell (force=true), with focus restored to the same button.
    if (focusedInside && !force) { _bankDirty = true; return; }
    // focusKey: the buy/sell handlers pass the slot they just acted on EXPLICITLY.
    // A VoiceOver activation often leaves document.activeElement on <body> (VO clicks
    // through its own cursor, not DOM focus), so the old focused-element sniffing found
    // nothing, the rebuild restored no focus, and the VO cursor was stranded on dead
    // nodes — "after I buy it jumps me out of there" (Josh 2026-07-15).
    let key = focusKey;
    if (!key && focusedInside) {
      key = a.dataset.buySlot ? 'buy:' + a.dataset.buySlot
          : a.dataset.sellSlot ? 'sell:' + a.dataset.sellSlot
          : a.hasAttribute('data-bank-close') ? 'close' : null;
    }
    el.innerHTML = html;
    _bankDirty = false;
    if (key) {
      const sel = key === 'close' ? '[data-bank-close]'
                : key.startsWith('buy:') ? `[data-buy-slot="${key.slice(4)}"]`
                : `[data-sell-slot="${key.slice(5)}"]`;
      // The acted-on button can legitimately VANISH (bought to max tier → no next buy;
      // hocked → nothing to sell). Fall back to the close button, then the dialog
      // itself, so real DOM focus stays INSIDE the doll and the SR cursor follows.
      const next = el.querySelector(sel) || el.querySelector('[data-bank-close]') || el;
      try { el.tabIndex = -1; next.focus(); } catch (_) {}
    }
  }
  // When focus leaves the bank, apply any rebuild we deferred while browsing it.
  $('#bankDoll')?.addEventListener('focusout', () => {
    setTimeout(() => {
      const el = $('#bankDoll');
      if (_bankDirty && el && !el.contains(document.activeElement)) renderSidebarBank(true);
    }, 0);
  });
  function renderBank() { /* legacy no-op — gear bank also lives in the action panel */ }

  // Toggle on the element's ACTUAL visibility, not just the flag — if the flag ever
  // desyncs from the DOM (a re-render, an SR-driven oddity), the flag-only toggle made
  // the first click "close" an already-hidden doll, forcing a second click to open it
  // (Josh's "click it, move away, click it again before it shows up" dance).
  const _bankToggle = (opener) => {
    const el = $('#bankDoll');
    const reallyOpen = _bankDollOpen && el && !el.hidden;
    // BLIND MODE: the toggle only ever OPENS / re-engages — it never CLOSES (v3.37.76,
    // Josh's detailed loot-bank report). He can't see that the bank is still open after a
    // buy (his VO cursor got kicked to the top), so tapping the toggle to "find" it was
    // actually closing it — the two-click dance. Now the toggle always lands him back
    // inside the bank; closing is the ✕ button or Escape. Sighted play toggles as before.
    if (window.BlindMode?.isOn?.()) { openBankDoll(opener); return; }
    reallyOpen ? closeBankDoll() : openBankDoll(opener);
  };
  $('#sidebarBankToggle')?.addEventListener('click', (e) => { e.stopPropagation(); _bankToggle($('#sidebarBankToggle')); });
  $('#dungeonBankToggle')?.addEventListener('click', (e) => { e.stopPropagation(); _bankToggle($('#dungeonBankToggle')); });
  $('#bankDoll')?.addEventListener('click', (e) => { if (e.target.closest('[data-bank-close]')) closeBankDoll(); });
  // Keep keyboard focus INSIDE the open bank dialog (Tab wraps), and let Escape
  // close it from anywhere within. So a SR/keyboard user is "contained" in the
  // bank and tabs cleanly through its controls until they Escape back out.
  $('#bankDoll')?.addEventListener('keydown', (e) => {
    if (!_bankDollOpen) return;
    const el = $('#bankDoll'); if (!el) return;
    if (e.key === 'Escape') { e.stopPropagation(); closeBankDoll(); return; }
    if (e.key !== 'Tab') return;
    const f = [...el.querySelectorAll('button:not([disabled]), [href], input, select, [tabindex]:not([tabindex="-1"])')].filter(x => x.offsetParent !== null);
    if (!f.length) return;
    const first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  });
  // Click anywhere outside the doll (and not a toggle / a gear button) closes it.
  document.addEventListener('click', (e) => {
    if (!_bankDollOpen) return;
    // BLIND MODE: do NOT auto-close on an outside click (v3.37.76). VoiceOver activates
    // (VO+Space) whatever its cursor is on, so navigating to and reading ANY element while
    // the bank is open would fire an "outside click" and dismiss the bank — Josh's "that
    // window just disappears if I disengage with it at all." He closes it with ✕ / Escape.
    if (window.BlindMode?.isOn?.()) return;
    if (e.target.closest('#bankDoll') || e.target.closest('#sidebarBankToggle') || e.target.closest('#dungeonBankToggle')) return;
    closeBankDoll();
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && _bankDollOpen) closeBankDoll(); });

  // ===== LOOT LORD ceremony overlay =====
  function renderLootLord() {
    const overlay = $('#lootlordOverlay');
    if (!overlay) return;
    const ll = state.table?.lootLord;
    if (!ll) { overlay.hidden = true; return; }
    overlay.hidden = false;
    $('#lootlordPortrait').innerHTML = renderAvatar(ll.avatarId);
    $('#lootlordName').textContent = ll.nickname.toUpperCase();
    $('#lootlordStats').textContent = `Crowned after ${ll.handCount} hand${ll.handCount===1?'':'s'} · ${formatChips(ll.finalChips)} gp in the bank`;
    // Initial countdown text; tickTimers updates it every 250ms.
    const remain = Math.max(0, Math.ceil((ll.resetAt - Date.now()) / 1000));
    $('#lootlordCountdown').textContent = remain + 's';
  }

  // ===== Action panel host (permanent — never destroyed) =====
  // Tracks whether it was my turn on the previous render, so we only
  // move focus on the false→true transition (not every state tick).
  let _actpanelPrevCanAct = false;
  function renderActionPanel() {
    const host = $('#actpanelHost');
    const panel = $('#actionPanel');
    if (!host || !panel) return;
    if (!state.me || !state.table) { host.hidden = true; return; }
    const t = state.table;
    const hand = t.hand;
    const mySeat = t.seats?.find(s => s.playerId === state.me.player_id);
    if (!mySeat) { host.hidden = true; return; }
    host.hidden = false;
    // Find me in the hand (if active).
    const meInHand = hand?.players?.find(p => p.playerId === state.me.player_id);
    const isActor = hand && hand.actor === state.me.player_id;
    const canAct = !!(isActor && meInHand && !meInHand.folded && !meInHand.allIn
                     && hand.state !== 'SHOWDOWN' && hand.state !== 'COMPLETE');
    panel.classList.toggle('actpanel--idle', !canAct);
    panel.innerHTML = buildActionPanelInner(hand, meInHand, canAct);
    // Blind support: when it becomes MY turn, move keyboard focus onto
    // the action controls so a screen reader lands on Check/Call (and the
    // player can Tab to Fold/Raise) without hunting. Only on the
    // false→true edge — re-focusing every tick would fight the user.
    // The push-to-talk keydown handler calls preventDefault on the talk
    // key, so holding Space here won't accidentally click this button.
    if (window.BlindMode?.isOn?.() && canAct && !_actpanelPrevCanAct) {
      // Land on Check/Call specifically — NOT the Fold button (which is
      // first in DOM order), so an accidental Enter doesn't fold the hand.
      const primary = panel.querySelector('.actpanel__btn[data-act="check"], .actpanel__btn[data-act="call"]');
      if (primary) { try { primary.focus(); } catch (_) {} }
    }
    _actpanelPrevCanAct = canAct;
  }

  // ===== Chat log (bottom panel) =====
  const KIND_CLASS = { hand: 'hand', win: 'win', rebuy: 'rebuy', leave: 'leave', join: 'leave', debt: 'debt', info: 'info', action: 'action', lootlord: 'lootlord', banter: 'banter', human: 'human', fight: 'fight' };
  const _seenChatIds = new Set();
  function fmtClock(ts) {
    const d = new Date(ts);
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    return `${hh}:${mm}`;
  }
  // Map of chat-entry id → audio payload, retained so the user can
  // click a banter line later to replay it. Stored in JS (not the
  // DOM) because base64 11labs audio can be 10-30kB per line and
  // shoving that into data attributes balloons the DOM tree.
  const _chatAudioById = new Map();
  function appendChatEntry(entry) {
    if (_seenChatIds.has(entry.id)) return;
    _seenChatIds.add(entry.id);
    const list = $('#chatList');
    if (!list) return;
    const li = document.createElement('li');
    li.className = 'chat-entry chat-entry--' + (KIND_CLASS[entry.kind] || 'info');
    li.dataset.chatId = entry.id;
    // Stash audio so we can replay on click. audioUrl is a static
    // path (Crisp/Elfrip sound pools); audio is base64 11labs MP3.
    if (entry.audioUrl || entry.audio) {
      _chatAudioById.set(entry.id, {
        audioUrl: entry.audioUrl || null,
        audio: entry.audio || null,
        audioMime: entry.audioMime || 'audio/mpeg',
      });
      li.classList.add('chat-entry--has-audio');
      li.title = 'Click to replay';
    }
    li.innerHTML =
      `<span class="chat-entry__time">${fmtClock(entry.ts)}</span>` +
      `<span class="chat-entry__text">${escapeText(entry.text)}</span>`;
    list.appendChild(li);
    // STICKY: while stuck to the bottom, pin to the newest INSTANTLY on every
    // message (no smooth chase, no re-deriving "near bottom" — incidental nudges
    // can't knock it loose). While unstuck (the reader deliberately scrolled up),
    // just flag the jump arrow so they keep their place.
    if (_chatStuck) list.scrollTop = list.scrollHeight;
    else { const jb = $('#chatJump'); if (jb) jb.classList.add('chat-jump--new'); }
    updateChatJump();
  }
  // Snap the chat to the newest message, re-stick, and cancel any idle-return.
  const CHAT_IDLE_RETURN_MS = 20000;   // a scrolled-up reader drifts back to bottom after this
  const CHAT_STICK_PX = 48;            // within this of the bottom counts as "at the bottom" — generous so small nudges don't unstick
  function scrollChatToBottom() {
    const list = $('#chatList');
    if (!list) return;
    clearTimeout(_chatIdleTimer); _chatIdleTimer = null;
    _chatStuck = true;
    list.scrollTop = list.scrollHeight;
    const jb = $('#chatJump');
    if (jb) jb.classList.remove('chat-jump--new');
    updateChatJump();
  }
  // ── Chat "jump to present" arrow ────────────────────────────────────
  // Shown only when unstuck (the reader scrolled up); click re-sticks to newest.
  function updateChatJump() {
    const jb = $('#chatJump');
    if (!jb) return;
    jb.hidden = _chatStuck;
    if (_chatStuck) jb.classList.remove('chat-jump--new');
  }
  (function wireChatJump() {
    const list = $('#chatList');
    const jb = $('#chatJump');
    if (!list || !jb) return;
    jb.addEventListener('click', scrollChatToBottom);
    let raf = 0;
    list.addEventListener('scroll', () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        // Stuck iff at/within a hair of the bottom. A deliberate scroll-up moves
        // well past CHAT_STICK_PX → unstick; landing back at the bottom re-sticks.
        // Our own instant pin lands at the bottom, so it stays stuck.
        const dist = list.scrollHeight - list.scrollTop - list.clientHeight;
        _chatStuck = dist <= CHAT_STICK_PX;
        clearTimeout(_chatIdleTimer); _chatIdleTimer = null;
        if (!_chatStuck) _chatIdleTimer = setTimeout(scrollChatToBottom, CHAT_IDLE_RETURN_MS);
        updateChatJump();
      });
    }, { passive: true });
    updateChatJump();
  })();
  // Click-to-replay: any chat entry with stored audio re-plays on
  // click. Ignores the voice-toggle gate on the assumption that an
  // explicit user click overrides the global preference — they're
  // asking for this specific line, right now.
  const _chatList = $('#chatList');
  if (_chatList) {
    _chatList.addEventListener('click', (e) => {
      const li = e.target.closest('li.chat-entry');
      if (!li) return;
      // Chat ids are unique STRINGS (e.g. "c<tag>-main-5"), not numbers —
      // look them up as-is (a stray Number() here used to NaN-out replay).
      const id = li.dataset.chatId;
      if (!id) return;
      const a = _chatAudioById.get(id);
      if (!a) return;
      if (a.audioUrl) { enqueueVoiceUrl(a.audioUrl); }            // through the SpeechBus — no overlap
      else if (a.audio) { enqueueVoice(a.audio, a.audioMime || 'audio/mpeg'); }
    });
  }
  function renderChatLog(entries) {
    const list = $('#chatList');
    if (!list) return;
    // Only render entries we haven't already seen (e.g. on a state snapshot,
    // many will already be there from earlier events).
    for (const e of entries) appendChatEntry(e);
  }

  // ===== Spectators (top bar, between the clock and the user profile) =====
  // Connected-but-not-seated watchers as a row of small tokens. If the tokens
  // don't fit the slot, fall back to compact comma-joined names. The topbar is
  // a single short row, so tokens carry the name in a tooltip (no label under).
  function renderSpectators(specs) {
    const el = document.getElementById('topSpectators');
    if (!el) return;
    const list = Array.isArray(specs) ? specs : [];
    if (list.length === 0) {
      el.hidden = true;
      el.innerHTML = '';
      el.removeAttribute('title');
      el.classList.remove('topbar__spectators--names');
      return;
    }
    el.hidden = false;
    const names = list.map(s => s.nickname || s.playerId);
    el.title = `Watching (${names.length}): ${names.join(', ')}`;
    // Token + name chips first.
    el.classList.remove('topbar__spectators--names');
    el.innerHTML = list.map(s =>
      `<span class="topbar__spec-chip" title="${escapeAttr(s.nickname || '')}">`
      + `<span class="topbar__spec-token">${renderAvatar(s.avatarId)}</span>`
      + `<span class="topbar__spec-name">${escapeText(s.nickname || s.playerId)}</span>`
      + `</span>`
    ).join('');
    // If the chips overflow the slot, drop to compact comma-joined names.
    if (el.scrollWidth > el.clientWidth + 2) {
      el.classList.add('topbar__spectators--names');
      el.textContent = names.join(', ');
    }
  }

  // ===== SVG 7-segment digit renderer for the big topbar clock =====
  // Segment layout (a = top, then clockwise; g = middle):
  //    aaa
  //   f   b
  //    ggg
  //   e   c
  //    ddd
  const DIGIT_SEGS = {
    0: 'abcdef', 1: 'bc', 2: 'abged', 3: 'abgcd', 4: 'fgbc',
    5: 'afgcd', 6: 'afgecd', 7: 'abc', 8: 'abcdefg', 9: 'abfgcd',
  };
  // Each segment's drawn rectangle (h = horiz, v = vert). Coords assume
  // a 26 × 46 viewBox per digit (so total clock with colon ≈ 130 × 46).
  const SEG_PATHS = {
    // x, y, w, h
    a: 'M 4 1   L 22 1   L 20 5   L 6 5  Z',
    b: 'M 23 2  L 25 4   L 25 21  L 22 22 L 21 20 L 21 6 Z',
    c: 'M 25 25 L 25 42  L 23 44  L 21 41 L 21 26 L 22 24 Z',
    d: 'M 4 45  L 6 41   L 20 41  L 22 45 Z',
    e: 'M 3 25  L 5 24   L 5 41   L 3 44  L 1 42  L 1 26 Z',
    f: 'M 3 1   L 5 5    L 5 20   L 3 22  L 1 21  L 1 4  Z',
    g: 'M 4 23  L 6 21   L 20 21  L 22 23 L 20 25 L 6 25 Z',
  };
  function digitSvg(n) {
    const on = new Set((DIGIT_SEGS[n] || '').split(''));
    const segs = Object.entries(SEG_PATHS).map(([k, d]) =>
      `<path d="${d}" class="topbar__clock-digit-seg-${on.has(k) ? 'on' : 'off'}" />`
    ).join('');
    return `<svg viewBox="0 0 26 46" width="22" height="38">${segs}</svg>`;
  }
  function colonSvg() {
    return `<svg viewBox="0 0 8 46" width="6" height="38">`
      + `<circle cx="4" cy="17" r="3" class="topbar__clock-digit-seg-on"/>`
      + `<circle cx="4" cy="32" r="3" class="topbar__clock-digit-seg-on"/>`
      + `</svg>`;
  }
  /** Build SVG digits HTML for "M:SS" or "MM:SS". Shared by both
   *  the action timer and the hand-elapsed timer so they look
   *  visually identical (only color differs via container class). */
  function buildClockDigitsHtml(secs) {
    const total = Math.max(0, Math.floor(secs));
    const m = Math.floor(total / 60);
    const s = total % 60;
    const ss = String(s).padStart(2, '0');
    const mStr = String(m);
    return [...mStr].map(c => digitSvg(Number(c))).join('')
         + colonSvg()
         + [...ss].map(c => digitSvg(Number(c))).join('');
  }
  /** Render the action-timer digits into the main topbar slot. */
  function renderClockDigits(secs) {
    const el = document.getElementById('topClockDigits');
    if (!el) return;
    el.innerHTML = buildClockDigitsHtml(secs);
  }

  // Top-center turn banner for the DUNGEON: whose turn it is + (for a human on
  // the clock) their countdown. Reuses the shared #actionTimerBanner element; it
  // shows ONLY on the dungeon screen during combat, and is hidden everywhere else.
  function updateDungeonTurnBanner() {
    const atb = document.getElementById('actionTimerBanner');
    if (!atb) return;
    const d = state.dungeon;
    if (document.body.dataset.screen !== 'dungeon' || !d || d.status !== 'combat' || !d.turn) { atb.hidden = true; return; }
    const turn = d.turn;
    let who = 'Acting…', secs = null, mode = 'next';
    if (turn.kind === 'party') {
      const m = (d.party || []).find(p => p.playerId === turn.id);
      const isMe = state.me && turn.id === state.me.player_id;
      who = isMe ? 'Your turn' : (m?.nickname || 'Acting…');
      if (m && m.afkAt) {   // a human is on the clock → live countdown
        const rem = Math.max(0, m.afkAt - Date.now());
        secs = Math.ceil(rem / 1000);
        mode = (isMe && rem < 10000) ? 'urgent' : 'action';
      } else {
        mode = 'next';   // an AI party member — quick, no precise deadline
        who = (m?.nickname || 'Ally') + ' acting…';
      }
    } else {
      who = 'Enemies acting…';
      mode = 'next';
    }
    atb.dataset.mode = mode;
    atb.innerHTML = `<span class="at-who">${escapeText(who)}</span>` + (secs != null ? `<span class="at-secs">${secs}s</span>` : '');
    atb.hidden = false;
  }

  // ===== Combined timer tick: seat countdowns AND the big topbar clock =====
  function tickTimers() {
    updateDungeonTurnBanner();   // dungeon top-center turn/timer banner
    // Per-seat countdowns. Bots show "🤔 thinking…" with no urgency
    // pulse — they're not going to time out, they're just deciding.
    // Humans show a precise mm:ss with red pulse under 10s.
    const els = $$('[data-seat-timer]');
    for (const el of els) {
      const deadline = Number(el.dataset.deadline);
      const remaining = Math.max(0, deadline - Date.now());
      const s = Math.ceil(remaining / 1000);
      const isBot = el.dataset.seatTimerBot === '1';
      if (isBot) {
        // Fixed 3-character dot frame so the pill never reflows mid-think.
        // The previous '...' / '..' / '.' rotation grew/shrank the timer
        // box every 350ms, which jostled the surrounding seat layout.
        const cycle = Math.floor(Date.now() / 350) % 3;
        const dots = ['.  ', '.. ', '...'][cycle];
        el.textContent = `🤔 thinking${dots}`;
        el.classList.remove('is-urgent');
      } else {
        const mm = Math.floor(s / 60);
        const ss = String(s % 60).padStart(2, '0');
        el.textContent = `⏱ ${mm}:${ss}`;
        el.classList.toggle('is-urgent', remaining < 10000);
      }
    }
    // Topbar digital clock — three modes:
    //   action: a human is on the clock (state.table.actionDeadline > now)
    //   next:   between hands (state.table.nextHandAt > now)
    //   idle:   waiting / no countdown
    const clock = document.getElementById('topClock');
    const label = document.getElementById('topClockLabel');
    if (!clock || !label) return;
    const t = state.table;
    const now = Date.now();
    const actionMs = t?.actionDeadline ? t.actionDeadline - now : 0;
    const nextMs   = t?.nextHandAt ? t.nextHandAt - now : 0;

    // If a Loot Lord ceremony is running, the topbar clock shows the
    // reset countdown and the overlay's countdown updates here too.
    const llMs = t?.lootLord?.resetAt ? t.lootLord.resetAt - now : 0;
    if (t?.lootLord) {
      const lc = document.getElementById('lootlordCountdown');
      if (lc) lc.textContent = Math.max(0, Math.ceil(llMs/1000)) + 's';
      clock.dataset.mode = 'urgent';
      label.textContent = 'GAME RESETS IN';
      renderClockDigits(Math.max(0, Math.ceil(llMs/1000)));
      return;
    }
    if (actionMs > 0) {
      const secs = Math.ceil(actionMs / 1000);
      // Bots show "thinking", humans show "auto-fold in" with urgency
      // colors only when the auto-fold clock is real (i.e. it's a
      // human who'll actually be folded by the server).
      const actorId = t.hand?.actor;
      const actorSeat = t.seats.find(s => s.playerId === actorId);
      const isBot = !!actorSeat?.isBot;
      const isMe  = actorId && state.me && actorId === state.me.player_id;
      const mode = isBot
        ? 'next'                                        // cyan, no urgency pulse
        : (actionMs < 10000 ? 'urgent' : 'action');     // brass → red pulse
      clock.dataset.mode = mode;
      label.textContent = isMe
        ? `Your turn · auto-fold in`
        : isBot
          ? `${actorSeat?.nickname || 'Bot'} · thinking`
          : `${actorSeat?.nickname || 'Acting'} · auto-fold in`;
      renderClockDigits(secs);
    } else if (nextMs > 0) {
      clock.dataset.mode = 'next';
      label.textContent = 'Next hand in';
      renderClockDigits(Math.ceil(nextMs / 1000));
    } else {
      clock.dataset.mode = 'idle';
      label.textContent = t?.hand ? 'In hand' : 'Waiting for players';
      renderClockDigits(0);
    }

    // ----- Hand-elapsed cell (right of divider) -----
    // Whole cell (label + digits) shows/hides as a unit so the "HAND
    // TIMER" label and the divider both appear only when a hand is
    // live. Same SVG digit renderer as the action timer for visual
    // consistency; CSS colors the hand-timer brass.
    const handEl    = document.getElementById('topClockHand');
    const dividerEl = document.getElementById('topClockDivider');
    const handCell  = document.getElementById('topClockHandCell');
    if (handEl && dividerEl && handCell) {
      if (t?.hand?.startedAt) {
        const elapsedSec = Math.max(0, Math.floor((now - t.hand.startedAt) / 1000));
        handEl.innerHTML = buildClockDigitsHtml(elapsedSec);
        handCell.hidden = false;
        dividerEl.hidden = false;
      } else {
        handCell.hidden = true;
        dividerEl.hidden = true;
      }
    }
  }
  setInterval(tickTimers, 250);

  function stageLabel(stage, seated, watching) {
    const t = state.table;
    const watchPart = watching > 0 ? ` · ${watching} watching` : '';
    if (stage === 'WAITING') {
      // Need ≥2 seated AND ≥2 with chips to actually deal.
      const ready = (t?.seats || []).filter(s => s.occupied && (s.chips || 0) > 0).length;
      if (ready < 2) return `Need ${2 - ready} more player${ready === 1 ? '' : 's'} with chips${watchPart}`;
      return `Dealing in…${watchPart}`;
    }
    if (stage === 'COMPLETE') return 'Hand complete' + watchPart;
    if (stage === 'SHOWDOWN') return 'Showdown' + watchPart;
    return stage + watchPart;
  }

  /** Big centered winner display, shown during the post-hand pause.
   *  One block per pot winner (covers side-pot scenarios). Pulls
   *  avatar from the seat, nickname + amount + hand description from
   *  the winners[] entry. Hidden whenever the hand isn't at
   *  SHOWDOWN / COMPLETE — clears on the next deal. */
  function renderWinnerBanner(hand) {
    const banner = $('#handBanner');
    if (!banner) return;
    if (!hand || (hand.state !== 'COMPLETE' && hand.state !== 'SHOWDOWN')
        || !hand.winners?.length) {
      banner.hidden = true;
      banner.innerHTML = '';
      return;
    }
    const blocks = hand.winners.map(w => {
      const seat = state.table?.seats?.find(s => s.playerId === w.playerId);
      const nick = seat?.nickname || w.playerId;
      const avatar = seat?.avatarId ? renderAvatar(seat.avatarId) : '';
      const desc = w.handDesc || '';
      // The cards that won, low→high. Backend sends 2-5 cards depending
      // on whether the board was out — we just render whatever's there.
      const cardsHtml = (w.winningCards || []).length
        ? `<div class="hand-banner__cards">${
            w.winningCards.map(c => window.FolkenCards.card(c)).join('')
          }</div>`
        : '';
      return `
        <div class="hand-banner__win">
          <div class="hand-banner__avatar">${avatar}</div>
          <div class="hand-banner__text">
            <div class="hand-banner__nick">${escapeText(nick)}</div>
            <div class="hand-banner__amount">+ ${formatGp(w.amount)}</div>
            ${desc ? `<div class="hand-banner__hand">${escapeText(desc)}</div>` : ''}
            ${cardsHtml}
          </div>
        </div>`;
    }).join('');
    banner.innerHTML = `<div class="hand-banner__inner">${blocks}</div>`;
    banner.hidden = false;
  }

  /**
   * Inline action panel HTML, rendered under the player's own seat when
   * it's their turn. Compact layout with Fold / Check|Call / Raise / All-in
   * and a row of preset raise-to amounts that fill the editable input.
   */
  /** Build the INNER markup of the action panel — the outer .actpanel
   *  element is permanent in the DOM (#actionPanel), so we never wrap
   *  with another. `canAct` toggles disabled state on the buttons so the
   *  panel stays visible even when it's not the user's turn. */
  function buildActionPanelInner(hand, me, canAct) {
    // If no live hand / no seat, show a minimal "Waiting" panel. The
    // bank + leaderboard live in the perimeter columns now, so the
    // panel itself is just a status header here.
    if (!hand || !me) {
      return `
        <div class="actpanel__drag" data-actpanel-drag title="Drag to move · click reset to recenter">
          <span class="actpanel__drag-grip">⋮⋮</span>
          <span class="actpanel__status">${hand ? 'Spectating' : 'Waiting for next hand'}</span>
          <button type="button" class="actpanel__drag-reset" data-actpanel-reset title="Reset to default position">reset</button>
        </div>`;
    }
    const toCall = Math.max(0, hand.currentBet - me.invested);
    const minRaiseTo = Math.max(hand.currentBet + hand.minRaise, hand.currentBet + 1);
    const maxRaiseTo = me.invested + me.stack;        // shove
    const potNow = hand.potTotal;

    // Adaptive presets — different sizings for opening vs. facing a bet.
    let presets;
    if (hand.currentBet === 0) {
      // Opening bet — pot-relative
      presets = [
        { label: '½ pot',  value: Math.max(minRaiseTo, Math.round(potNow / 2)) },
        { label: '¾ pot',  value: Math.max(minRaiseTo, Math.round(potNow * 0.75)) },
        { label: 'Pot',    value: Math.max(minRaiseTo, potNow) },
        { label: '2× pot', value: Math.max(minRaiseTo, potNow * 2) },
      ];
    } else if (hand.board.length === 0) {
      // Pre-flop facing a bet (typically the blinds) — BB multiples
      presets = [
        { label: '2.5×', value: Math.round(hand.currentBet * 2.5) },
        { label: '3×',   value: hand.currentBet * 3 },
        { label: '4×',   value: hand.currentBet * 4 },
        { label: 'Pot',  value: Math.max(minRaiseTo, potNow + toCall) },
      ];
    } else {
      // Facing a postflop bet — re-raise sizings
      presets = [
        { label: 'Min',   value: minRaiseTo },
        { label: '½ pot', value: Math.max(minRaiseTo, Math.round((potNow + toCall) / 2 + hand.currentBet)) },
        { label: 'Pot',   value: Math.max(minRaiseTo, potNow + toCall + hand.currentBet) },
        { label: '2× pot',value: Math.max(minRaiseTo, (potNow + toCall) * 2 + hand.currentBet) },
      ];
    }
    // Clamp every preset to legal max (can't raise more than you have).
    presets = presets.map(p => ({ ...p, value: Math.min(p.value, maxRaiseTo) }));
    // Dedupe by value (when several presets squash to the same legal max)
    const seen = new Set();
    presets = presets.filter(p => {
      if (seen.has(p.value)) return false;
      seen.add(p.value); return true;
    });

    const dis = canAct ? '' : 'disabled';
    const callOrCheck = toCall === 0
      ? `<button class="btn btn--primary actpanel__btn" data-act="check" ${dis}>Check</button>`
      : `<button class="btn btn--primary actpanel__btn" data-act="call" ${dis}>Call ${formatGp(Math.min(toCall, me.stack))}</button>`;

    const presetHtml = presets.map(p =>
      `<button type="button" class="actpanel__preset" data-raise="${p.value}" ${dis}>${p.label} · ${formatGp(p.value)}</button>`
    ).join('');

    const status = canAct
      ? `to call ${formatChips(toCall)} · pot ${formatChips(potNow)}`
      : `pot ${formatChips(potNow)} · waiting on opponent`;

    // Bank + leaderboard now live in the perimeter sidebars, so the
    // in-panel toggles are gone — the action panel is purely action
    // buttons + the raise input.

    // ----- Mobile "my hand" strip -----
    // On mobile, seats are tiny (token + name only) so the player's own
    // hole cards + chips live here in the action panel. Hidden on desktop
    // via CSS (.actpanel__myhand display none) but always rendered so
    // toggling viewport doesn't need a re-render.
    const myHoleCards = (state.myHole && state.myHole.length === 2)
      ? state.myHole.map(c => window.FolkenCards.card(c)).join('')
      : `${window.FolkenCards.faceDown()}${window.FolkenCards.faceDown()}`;
    const myHandStrip = `
      <div class="actpanel__myhand">
        <div class="actpanel__myhand-cards">${myHoleCards}</div>
        <div class="actpanel__myhand-info">
          <div class="actpanel__myhand-chips">💰 ${formatGp(me.stack)}</div>
          ${me.invested ? `<div class="actpanel__myhand-bet">bet ${formatGp(me.invested)}</div>` : ''}
        </div>
      </div>`;

    return `
      <div class="actpanel__drag" data-actpanel-drag title="Drag to move · click reset to recenter">
        <span class="actpanel__drag-grip">⋮⋮</span>
        <span class="actpanel__status">${status}</span>
        <button type="button" class="actpanel__drag-reset" data-actpanel-reset title="Reset to default position">reset</button>
      </div>
      ${myHandStrip}
      <div class="actpanel__row">
        <button class="btn btn--ghost actpanel__btn" data-act="fold" ${dis}>Fold</button>
        ${callOrCheck}
        <button class="btn btn--danger actpanel__btn" data-act="allin" ${dis}>All-in</button>
      </div>
      <div class="actpanel__row actpanel__row--raise">
        <input type="number" class="actpanel__amount" data-raise-input
               min="${minRaiseTo}" max="${maxRaiseTo}"
               placeholder="≥ ${formatChips(minRaiseTo)}" ${dis} />
        <button class="btn btn--accent actpanel__btn" data-act="raise" ${dis}>Raise to</button>
      </div>
      <div class="actpanel__presets">${presetHtml}</div>
    `;
  }

  /** Legacy no-op. The actionWait footer was replaced by the chat panel
   *  + the persistent actpanel host; "waiting on X" lives in the
   *  topbar clock label and the actpanel status now. */
  function renderActionBar(_hand) { /* intentionally empty */ }

  function sitDown(seatIndex) {
    socket.emit('table:sit', { seatIndex }, (resp) => {
      if (!resp?.ok) { toast(resp?.error || 'Could not sit', true); return; }
      toast(`Seated at #${resp.seatIndex + 1}`);
    });
  }

  // ===== Action panel drag wiring =====
  // The action panel lives in #actpanelHost (sibling of #seatRing) so
  // pointerdown on its drag handle does NOT bubble to seatRing. Listen
  // on the document instead — that catches drags anywhere the user
  // moves their mouse, including off the panel mid-drag.
  let _dragState = null;
  document.addEventListener('pointerdown', (e) => {
    const handle = e.target.closest('[data-actpanel-drag]');
    if (!handle) return;
    if (e.target.closest('[data-actpanel-reset]')) return;
    const panel = handle.closest('[data-actpanel]');
    if (!panel) return;
    e.preventDefault();
    const start = readActpanelOffset() || { dx: 0, dy: 0 };
    _dragState = {
      panel,
      startX: e.clientX,
      startY: e.clientY,
      origDx: start.dx,
      origDy: start.dy,
      pointerId: e.pointerId,
    };
    panel.classList.add('is-dragging');
    try { handle.setPointerCapture(e.pointerId); } catch (_) { /* not supported here */ }
  });
  document.addEventListener('pointermove', (e) => {
    if (!_dragState || e.pointerId !== _dragState.pointerId) return;
    const dx = _dragState.origDx + (e.clientX - _dragState.startX);
    const dy = _dragState.origDy + (e.clientY - _dragState.startY);
    state.actpanelOffset = { dx, dy };
    applyActpanelOffset();
    saveActpanelOffset();
  });
  const endDrag = (e) => {
    if (!_dragState) return;
    if (e && e.pointerId !== _dragState.pointerId) return;
    _dragState.panel.classList.remove('is-dragging');
    _dragState = null;
    saveActpanelOffset();
  };
  document.addEventListener('pointerup', endDrag);
  document.addEventListener('pointercancel', endDrag);

  // The reset link inside the drag handle (separate from the seat-ring
  // click delegate below).
  document.addEventListener('click', (e) => {
    const reset = e.target.closest('[data-actpanel-reset]');
    if (!reset) return;
    e.stopPropagation();
    state.actpanelOffset = null;
    applyActpanelOffset();
    saveActpanelOffset();
  });

  // ===== Action panel click wiring (delegated; panel is re-rendered each turn) =====
  // Seat-ring clicks (sit-down on empty seat, × to kick a player/bot).
  $('#seatRing').addEventListener('click', (e) => {
    // New unified kick (humans + bots). Also accept the legacy data-remove-bot
    // attribute so any in-flight DOM from a stale render still works.
    const kickBtn = e.target.closest('button[data-kick-player], button[data-remove-bot]');
    if (kickBtn) {
      e.stopPropagation();
      const playerId = kickBtn.dataset.kickPlayer || kickBtn.dataset.removeBot;
      const seat = state.table?.seats?.find(s => s.playerId === playerId);
      const nick = seat?.nickname || playerId;
      socket.emit('table:kickPlayer', { playerId }, (resp) => {
        if (!resp?.ok) { toast(resp?.error || 'Could not kick player', true); return; }
        toast(state.table?.hand ? `${nick} will leave after this hand` : `${nick} left the table`);
      });
      return;
    }
    // Attack buttons — cosmetic combat gag (melee / lightning / stinking cloud).
    const fightBtn = e.target.closest('button[data-fight-player]');
    if (fightBtn) {
      e.stopPropagation();
      const targetPlayerId = fightBtn.dataset.fightPlayer;
      const attack = fightBtn.dataset.attack || 'melee';
      socket.emit('table:fight', { targetPlayerId, attack }, (resp) => {
        if (!resp?.ok) { toast(resp?.error || 'Cannot attack right now', true); return; }
      });
      return;
    }
  });

  // Action panel clicks (now OUTSIDE the seat ring — delegate on document).
  document.addEventListener('click', (e) => {
    // Bank / Leaderboard toggle buttons inside the actpanel.
    const toggle = e.target.closest('[data-toggle-section]');
    if (toggle) {
      e.preventDefault();
      const section = toggle.dataset.toggleSection;
      state.actpanelSection = (state.actpanelSection === section) ? null : section;
      renderActionPanel();
      applyActpanelOffset();
      return;
    }
    // Bank: buy / upgrade
    const buy = e.target.closest('[data-buy-slot]');
    if (buy) {
      e.preventDefault();
      const slot = buy.dataset.buySlot;
      const tier = Number(buy.dataset.buyTier);
      socket.emit('lobby:buyGear', { slot, tier }, (resp) => {
        if (!resp?.ok) { toast(resp?.error || 'Could not buy', true); window.BlindMode?.speak?.(resp?.error || 'Could not buy.', 'urgent'); return; }
        window.BlindMode?.speak?.(`Bought plus ${tier} ${GEAR_META[slot]?.label || slot}.`, 'urgent');
        renderSidebarBank(true, 'buy:' + slot);   // user's own action — rebuild now, focus PINNED to this slot (VoiceOver activations don't set DOM focus)
      });
      return;
    }
    // Bank: sell / hock
    const sell = e.target.closest('[data-sell-slot]');
    if (sell) {
      e.preventDefault();
      const slot = sell.dataset.sellSlot;
      socket.emit('lobby:sellGear', { slot }, (resp) => {
        if (!resp?.ok) { toast(resp?.error || 'Could not sell', true); window.BlindMode?.speak?.(resp?.error || 'Could not sell.', 'urgent'); return; }
        toast(`Hocked your ${GEAR_META[slot].label} for ${formatChips(resp.refund)} gp`);
        window.BlindMode?.speak?.(`Hocked your ${GEAR_META[slot].label} for ${formatChips(resp.refund)} gold.`, 'urgent');
        renderSidebarBank(true, 'sell:' + slot);   // user's own action — rebuild now, focus pinned (falls back to close/dialog if the sell button vanished)
      });
      return;
    }
    // Abadar bank: pay down debt (popover button)
    const pay = e.target.closest('[data-pay-debt]');
    if (pay) {
      e.preventDefault();
      const amount = Number(pay.dataset.payDebt);
      if (!Number.isFinite(amount) || amount < 1) return;
      socket.emit('lobby:payDebt', { amount }, (resp) => {
        if (!resp?.ok) { toast(resp?.error || 'Could not pay debt', true); return; }
        if (state.me) {
          state.me.chips = resp.chips;
          state.me.rebuy_debt = resp.rebuyDebt;
        }
        paintMe();
        toast(`Paid ${formatChips(amount)} gp to the First Bank of Abadar`);
      });
      return;
    }
    // Abadar bank: re-buy a fresh stack (moved here from the ≡ options menu).
    if (e.target.closest('[data-rebuy]')) {
      e.preventDefault();
      doRebuy();
      return;
    }
    // Preset chip → fill the raise input
    const preset = e.target.closest('button[data-raise]');
    if (preset) {
      const panel = preset.closest('[data-actpanel]');
      const inp = panel?.querySelector('[data-raise-input]');
      if (inp) {
        inp.value = preset.dataset.raise;
        inp.focus();
      }
      return;
    }
    // Action button (fold/check/call/raise/allin)
    const btn = e.target.closest('button[data-act]');
    if (!btn) return;
    e.stopPropagation();
    const act = btn.dataset.act;
    const payload = { action: act };
    if (act === 'raise') {
      const panel = btn.closest('[data-actpanel]');
      const inp = panel?.querySelector('[data-raise-input]');
      const v = parseInt(inp?.value, 10);
      if (!Number.isFinite(v)) { toast('Pick a raise amount (use a preset or type one)', true); return; }
      payload.amount = v;
    }
    socket.emit('table:action', payload, (resp) => {
      if (!resp?.ok) toast(resp?.error || 'Action rejected', true);
    });
  });
  // Pressing Enter inside the raise-amount field submits the raise — powers the
  // blind "V = raise custom" prompt (V focuses the box, type the number, press
  // Return) and is handy for any keyboard player.
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    const inp = e.target?.closest?.('[data-raise-input]'); if (!inp) return;
    e.preventDefault();
    const v = parseInt(inp.value, 10);
    const blind = window.BlindMode?.isOn?.();
    if (!Number.isFinite(v)) { if (blind) window.BlindMode.speak('Enter a number first.', 'urgent'); return; }
    socket.emit('table:action', { action: 'raise', amount: v }, (r) => {
      if (!r?.ok) { toast(r?.error || 'Raise rejected', true); if (blind) window.BlindMode.speak(r?.error || 'Raise rejected.', 'urgent'); }
      else if (blind) window.BlindMode.speak(`Raised to ${v.toLocaleString()}.`, 'urgent');
    });
  });

  // Pronoun dropdown — pushes the selection up to the server so the
  // banter LLM can use the correct pronouns when referring to this
  // player. Server validates against 'he'|'she'|'they'; anything else
  // falls back silently to 'they'.
  (function wireGenderDropdown() {
    const sel = $('#meGender');
    if (!sel) return;
    sel.addEventListener('change', (e) => {
      const v = e.target.value;
      socket.emit('lobby:setGender', { gender: v }, (resp) => {
        if (!resp?.ok) { toast(resp?.error || 'Could not save pronouns', true); return; }
        if (state.me) state.me.gender = resp.gender;
      });
    });
  })();

  // PF1e class + weapon dropdowns — same profile cluster as pronouns. Options
  // come from the server (lobby:pf1meta) so the class roster / staple weapon
  // list stays single-sourced. These pick BAB + weapon dice for the dungeon
  // and the cosmetic bar-brawl; they never touch poker.
  function fillSelect(sel, items, value) {
    if (!sel) return;
    sel.innerHTML = items.map(i => `<option value="${i.key}">${i.label}</option>`).join('');
    if (value != null) sel.value = value;
  }
  // Mirror of the server's weaponProficient() so the dropdown can sort/colour
  // without a round-trip. `w` is a {key, prof} from pf1meta.
  function isProficient(classKey, w) {
    if (!w) return true;
    if (w.key === 'unarmed') return true;
    const p = (state.pf1meta?.proficiency || {})[classKey] || { cats: ['simple', 'martial'] };
    if (w.prof && (p.cats || []).includes(w.prof)) return true;
    if ((p.weapons || []).includes(w.key)) return true;
    return false;
  }
  // Build the weapon <select> for a class: proficient weapons grouped at the
  // top, non-proficient ones below in burnt orange with the −4 penalty spelled
  // out (inline colour for reliable rendering inside native option lists).
  function buildWeaponSelect(wsel, cls, value) {
    const meta = state.pf1meta;
    if (!wsel || !meta) return;
    const pen = meta.profPenalty || -4;
    const prof = [], non = [];
    for (const w of meta.weapons) (isProficient(cls, w) ? prof : non).push(w);
    // Damage type now matters vs DR (skeletons shrug off blades, zombies shrug
    // off everything but slashing…) — spell it out next to the dice.
    const TYPE_NAME = { S: 'slashing', P: 'piercing', B: 'bludgeoning', 'P/S': 'pierce/slash' };
    const opt = (w, bad) =>
      `<option value="${w.key}"${bad ? ' class="weapon-nonprof" style="color:#cc5500"' : ''}>`
      + `${w.name} (${w.dmg}${TYPE_NAME[w.type] ? ' ' + TYPE_NAME[w.type] : ''})${bad ? ` — ${pen} non-prof` : ''}</option>`;
    let html = '';
    // SIGNATURE weapon (Redeemer, Stormcaller…): not a dropdown staple, so if the
    // character wields one, show it FIRST as a selected, labelled entry with its
    // intrinsic qualities — no more blank slot (Josh 2026-07-06). It's always
    // proficient (it's their iconic weapon).
    const sig = value != null && !meta.weapons.some(w => w.key === value)
      && (meta.signatures || []).find(s => s.key === value);
    if (sig) {
      const TN = { S: 'slashing', P: 'piercing', B: 'bludgeoning', 'P/S': 'pierce/slash' };
      html += `<optgroup label="★ Signature weapon">`
        + `<option value="${sig.key}">${sig.name} (${sig.dmg}${TN[sig.type] ? ' ' + TN[sig.type] : ''})${sig.note ? ' — ' + sig.note : ''}</option></optgroup>`;
    }
    if (prof.length) html += `<optgroup label="✔ Proficient">${prof.map(w => opt(w, false)).join('')}</optgroup>`;
    if (non.length)  html += `<optgroup label="✘ Not proficient (${pen} to hit)">${non.map(w => opt(w, true)).join('')}</optgroup>`;
    wsel.innerHTML = html;
    if (value != null) wsel.value = value;
    // Tint the closed select burnt-orange when the chosen weapon is one this
    // class isn't proficient with, so the penalty is visible without opening it.
    const selected = meta.weapons.find(w => w.key === wsel.value);
    wsel.classList.toggle('is-nonprof', !!selected && !isProficient(cls, selected));
  }
  // Per-class level from that class's XP, using the thresholds shipped in pf1meta.
  function classLevelFromXp(xp) {
    const tbl = state.pf1meta && state.pf1meta.xpToLevel; if (!tbl) return 1;
    xp = Math.max(0, Number(xp) || 0); let lvl = 1;
    for (let L = 2; L <= 20; L++) { if (tbl[L] != null && xp >= tbl[L]) lvl = L; else break; }
    return lvl;
  }
  function syncClassWeapon(p) {
    const meta = state.pf1meta;
    if (!meta || !p) return;
    let cxp = {}; try { cxp = JSON.parse(p.class_xp || '{}') || {}; } catch (_) {}
    const cur = p.class || 'fighter';
    // Label each class with the player's LEVEL in that class (XP is per-class). The
    // closed select shows the current class's level too. Current class shows Lv 1
    // even before earning any XP; others only if the player has played them.
    fillSelect($('#meClass'), meta.classes.map(c => {
      const lvl = (cxp[c.key] != null) ? classLevelFromXp(cxp[c.key]) : (c.key === cur ? 1 : null);
      return { key: c.key, label: c.name + (lvl != null ? ` · Lv ${lvl}` : '') };
    }), cur);
    buildWeaponSelect($('#meWeapon'), cur, p.weapon || 'dagger');
    fillSelect($('#meRace'), (meta.races || []).map(r => ({ key: r.key, label: r.name })), p.race || 'none');   // v3.37.163: the race picker
    fillSelect($('#meBloodline'), (meta.bloodlines || []).map(b => ({ key: b.key, label: b.key === 'none' ? 'No bloodline' : `${b.icon} ${b.name}` })), p.bloodline || 'none');   // v3.37.169: the sorcerer bloodline picker
    { const _bs = $('#meBloodline'); if (_bs) _bs.style.display = (meta.bloodlineClasses || ['sorcerer']).includes(cur) ? '' : 'none'; }
  }
  (function wireClassWeaponDropdowns() {
    const csel = $('#meClass'), wsel = $('#meWeapon'), rsel = $('#meRace'), bsel = $('#meBloodline');
    socket.emit('lobby:pf1meta', null, (resp) => {
      if (!resp?.ok) return;
      state.pf1meta = resp;
      if (state.me) syncClassWeapon(state.me);
    });
    csel?.addEventListener('change', (e) => {
      socket.emit('lobby:setClass', { cls: e.target.value }, (resp) => {
        if (!resp?.ok) { toast(resp?.error || 'Could not save class', true); return; }
        if (state.me) state.me.class = resp.cls;
        if (bsel) bsel.style.display = (state.pf1meta?.bloodlineClasses || ['sorcerer']).includes(resp.cls) ? '' : 'none';   // v3.37.169: the bloodline picker shows for sorcerers only
        // Re-sort/re-colour the weapon list for the new class' proficiencies.
        if (state.me) buildWeaponSelect($('#meWeapon'), resp.cls, state.me.weapon || 'dagger');
        // Blind hint: confirm the switch + your level in that class (XP is per-class,
        // so a class you've never played starts at level 1 — gear & gold carry over).
        if (window.BlindMode?.isOn?.()) {
          let cxp = {}; try { cxp = JSON.parse(state.me?.class_xp || '{}') || {}; } catch (_) {}
          const lvl = (cxp[resp.cls] != null) ? classLevelFromXp(cxp[resp.cls]) : 1;
          const name = state.pf1meta?.classes?.find(c => c.key === resp.cls)?.name || resp.cls;
          window.BlindMode.speak(`You are now a level ${lvl} ${name}.`, 'urgent');
        }
      });
    });
    // v3.37.163: RACE — saved like class/weapon; it applies to the NEXT dungeon run (a live run keeps its entry snapshot).
    rsel?.addEventListener('change', (e) => {
      socket.emit('lobby:setRace', { race: e.target.value }, (resp) => {
        if (!resp?.ok) { toast(resp?.error || 'Could not save race', true); return; }
        if (state.me) state.me.race = resp.race;
        const r = state.pf1meta?.races?.find(x => x.key === resp.race);
        toast(`Race saved: ${r?.name || resp.race} — it applies to your next dungeon run.`);
        if (window.BlindMode?.isOn?.()) window.BlindMode.speak(`You are now ${/^[aeiou]/i.test(r?.name || '') ? 'an' : 'a'} ${r?.name || resp.race}. ${(resp.traits || []).join('. ')}. It applies to your next dungeon run.`, 'urgent');
      });
    });
    // v3.37.169: BLOODLINE — saved like race; it applies to the NEXT dungeon run.
    bsel?.addEventListener('change', (e) => {
      socket.emit('lobby:setBloodline', { bloodline: e.target.value }, (resp) => {
        if (!resp?.ok) { toast(resp?.error || 'Could not save bloodline', true); return; }
        if (state.me) state.me.bloodline = resp.bloodline;
        toast(`Bloodline saved: ${resp.name} — it applies to your next dungeon run.`);
        if (window.BlindMode?.isOn?.()) window.BlindMode.speak(`Bloodline ${resp.name}. Powers: ${(resp.powers || []).join('; ') || 'none'}. It applies to your next dungeon run.`, 'urgent');
      });
    });
    wsel?.addEventListener('change', (e) => {
      socket.emit('lobby:setWeapon', { weapon: e.target.value }, (resp) => {
        if (!resp?.ok) { toast(resp?.error || 'Could not save weapon', true); return; }
        if (state.me) state.me.weapon = resp.weapon;
        const w = state.pf1meta?.weapons?.find(x => x.key === resp.weapon);
        e.target.classList.toggle('is-nonprof', !!w && !isProficient(state.me?.class || 'fighter', w));
      });
    });
    // Reset the CURRENT class back to Level 1 (0 XP). Destructive but bounded —
    // keeps gear, gold, and every OTHER class's progress (XP is per-class). Guarded
    // by a confirm; takes effect on the next dungeon run, not a fight in progress.
    const rbtn = $('#meResetLevel');
    rbtn?.addEventListener('click', async () => {
      const clsName = state.pf1meta?.classes?.find(c => c.key === (state.me?.class || 'fighter'))?.name || 'this class';
      const ok = await confirmDialog({
        title: `Reset your ${clsName} to Level 1?`,
        body: `This wipes your ${clsName} XP only — your gear, gold, and any other classes you've leveled are kept.`,
        confirmLabel: 'Reset to Level 1', cancelLabel: 'Never mind', danger: true,
      });
      if (!ok) return;
      socket.emit('lobby:resetLevel', null, (resp) => {
        if (!resp?.ok) { toast(resp?.error || 'Could not reset level', true); return; }
        if (state.me) state.me.class_xp = resp.class_xp;
        if (state.me) syncClassWeapon(state.me);   // re-label the class dropdown (now · Lv 1)
        const name = state.pf1meta?.classes?.find(c => c.key === resp.cls)?.name || resp.cls;
        toast(`Your ${name} is back to Level 1.`);
        if (window.BlindMode?.isOn?.()) window.BlindMode.speak(`Your ${name} has been reset to level 1.`, 'urgent');
      });
    });
  })();

  // ===== Topbar — Abadar purse popover tap-to-toggle =====
  // Hover handles desktop via CSS. For touch users (no :hover), tap
  // the chips badge to toggle .is-open on the wrapper; a click anywhere
  // outside closes it. Keyboard users can also Tab onto it (it has
  // tabindex=0) and CSS :focus-within will reveal the popover.
  (function wirePursePopover() {
    const purse = $('#mePurse');
    if (!purse) return;
    purse.addEventListener('click', (e) => {
      // Don't toggle when the click is on a button inside the popover.
      if (e.target.closest('[data-pay-debt]')) return;
      purse.classList.toggle('is-open');
    });
    document.addEventListener('click', (e) => {
      if (purse.contains(e.target)) return;
      purse.classList.remove('is-open');
    });
  })();

  // ===== Global Escape — collapse the topmost open dropdown / popover / modal,
  //       for keyboard AND screen-reader users (one layer per press). This is the
  //       catch-all so EVERY overlay closes on Esc — including the modals/popovers
  //       that previously only closed via a click (Help, Reset, Pick-AI, purse) and
  //       the audio menu (which only closed on Esc when focus was inside it). =====
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    // 1) Modal dialogs (Help, Reset, Pick-AI).
    const modal = document.querySelector('.modal:not([hidden])');
    if (modal) {
      if (modal.id === 'botPickerModal' && typeof closeBotPicker === 'function') closeBotPicker();
      else modal.hidden = true;
      return;
    }
    // 2) Loot Bank dialog (returns focus to its toggle).
    if (_bankDollOpen) { closeBankDoll(); return; }
    // 3) Money / Bank-of-Abadar purse popover.
    const purseEl = $('#mePurse');
    if (purseEl && purseEl.classList.contains('is-open')) { purseEl.classList.remove('is-open'); return; }
    // 4) Dungeon spellbook / recruit dropdowns (module state → re-render to reflect).
    if (_spellbookOpen) { _spellbookOpen = false; if (document.body.dataset.screen === 'dungeon') renderDungeon(); return; }
    if (_recruitOpen) {
      _recruitOpen = false;
      const pop = $('#dungeonRecruit')?.querySelector('.dungeon__recruit-pop'); if (pop) pop.classList.remove('is-open');
      const tog = $('#dungeonRecruit')?.querySelector('[data-recruit-toggle]'); if (tog) tog.setAttribute('aria-expanded', 'false');
      return;
    }
    // 5) Audio settings menu (close regardless of where focus is).
    const am = $('#audioMenu');
    if (am && am.classList.contains('is-open')) { am.classList.remove('is-open'); const b = $('#muteBtn'); if (b) b.setAttribute('aria-expanded', 'false'); return; }
    // 6) Topbar overflow (hamburger) menu.
    const tm = $('#topbarMenu');
    if (tm && tm.classList.contains('is-open')) { tm.classList.remove('is-open'); const t = $('#topbarMenuToggle'); if (t) t.setAttribute('aria-expanded', 'false'); return; }
  });

  // ===== Topbar =====
  // Re-buy a fresh stack — invoked from the 💰 money-menu button (see the
  // [data-rebuy] delegate above). A function declaration so that earlier-bound
  // delegate is free to call it regardless of source order.
  function doRebuy() {
    const debtNow = Number(state.me?.rebuy_debt || 0);
    const newDebt = debtNow + state.defaultStack;
    const msg = `Loan ${state.defaultStack.toLocaleString()} gp from Abadar?\n\n`
              + `You keep your gear — this is a LOAN added to your stack. Your `
              + `long-term debt goes from ${debtNow.toLocaleString()} → ${newDebt.toLocaleString()} gp.\n`
              + `Pay it down later with winnings.`;
    if (!confirm(msg)) return;
    socket.emit('lobby:resetStack', null, (resp) => {
      if (!resp?.ok) { toast(resp?.error || 'Could not borrow', true); return; }
      state.me.chips = resp.chips;
      state.me.rebuy_debt = resp.rebuyDebt;
      paintMe();
      toast(`Borrowed ${state.defaultStack.toLocaleString()} gp — stack now ${resp.chips.toLocaleString()} gp. Debt: ${resp.rebuyDebt.toLocaleString()} gp`);
    });
  }

  // (Pay-Debt button removed — debt tracking is no longer a thing.
  // Old client tabs that still have the button just won't see anything
  // happen because the button no longer exists in the rendered DOM.)
  // ===== Human chat input (trash talk) =====
  // Submit on Enter or Send-button click. Echo is via the normal
  // table:chat broadcast — we don't optimistically render locally,
  // so what you see is what the server actually relayed.
  const chatForm = $('#chatForm');
  if (chatForm) {
    chatForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const input = $('#chatInput');
      if (!input || !state.me) return;
      const text = input.value.trim();
      if (!text) return;
      socket.emit('table:say', { text }, (resp) => {
        if (resp?.ok) {
          input.value = '';
          // Blind: confirm and hand the keys back to the game (mirrors the dungeon chat, v3.37.115).
          if (window.BlindMode?.isOn?.()) { try { input.blur(); } catch (_) {} window.BlindMode.speak('Message sent.', 'urgent'); }
        }
        else toast(resp?.error || 'Could not send chat', true);
      });
    });
  }
  // Escape in the table chat box cancels and returns the keys to the game —
  // exactly like the dungeon's chat field (v3.37.115, Josh's parity ask).
  $('#chatInput')?.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') {
      ev.preventDefault(); ev.target.value = ''; ev.target.blur();
      if (window.BlindMode?.isOn?.()) window.BlindMode.speak('Cancelled. Back to the table.', 'urgent');
    }
  });

  $('#switchBtn').addEventListener('click', () => {
    socket.emit('table:stand', null, () => {});
    try { sessionStorage.removeItem(PLAYER_KEY); } catch (_) {}
    state.me = null;
    state.pendingPlayerId = null;
    state.myHole = null;
    setScreen('roster');
    renderRoster();
  });
  $('#leaveBtn').addEventListener('click', () => {
    socket.emit('table:stand', null, () => toast('Left the table'));
  });

  // Sit out / Rejoin — toggles based on current seat state. Label and
  // tooltip update in paintMe() so the button always reflects reality.
  $('#sitOutBtn').addEventListener('click', () => {
    const mySeat = state.table?.seats?.find(s => s.playerId === state.me?.player_id);
    if (!mySeat) { toast('Not at a table.', true); return; }
    if (mySeat.sittingOut) {
      socket.emit('table:rejoin', null, (resp) => {
        if (resp?.ok) toast('Back in for the next deal.');
        else toast(resp?.error || 'Could not rejoin', true);
      });
    } else {
      socket.emit('table:sitOut', null, (resp) => {
        if (resp?.ok) toast(state.table?.hand ? 'You\'ll sit out starting next hand.' : 'Sitting out.');
        else toast(resp?.error || 'Could not sit out', true);
      });
    }
  });

  // + Bot opens a picker modal. The user can pick a specific AI or
  // hit Random. table:addBot accepts either an explicit playerId or
  // null (server-side random).
  //
  // The bot list is kept in a module-scoped variable so the search input
  // can re-filter without re-fetching from state.roster. Sort is
  // alphabetical by nickname for ease of finding a known character.
  let _botPickerData = []; // Array<{p, w}>, alphabetized

  function renderBotPickerGrid(query = '') {
    const grid = $('#botPickerGrid');
    const count = $('#botPickerCount');
    if (!grid) return;
    const q = query.trim().toLowerCase();
    const matches = q
      ? _botPickerData.filter(({ p }) => (p.nickname || '').toLowerCase().includes(q))
      : _botPickerData;
    if (matches.length === 0) {
      grid.innerHTML = `<div class="bot-picker__empty">No AI characters match "${escapeText(query)}".</div>`;
    } else {
      grid.innerHTML = matches.map(({ p, w }) => `
        <button type="button" class="bot-picker__card" data-bot-id="${escapeAttr(p.player_id)}" title="${escapeAttr(p.nickname)} · ${formatChips(w)} gp current wealth">
          <div class="bot-picker__avatar">${renderAvatar(p.avatar_id)}</div>
          <div class="bot-picker__nick">${escapeText(p.nickname)}</div>
          <div class="bot-picker__worth">💰 ${formatChips(w)} gp</div>
        </button>
      `).join('');
    }
    if (count) {
      count.textContent = q
        ? `${matches.length} of ${_botPickerData.length}`
        : `${_botPickerData.length} available`;
    }
  }

  function openBotPicker() {
    const modal = $('#botPickerModal');
    const grid  = $('#botPickerGrid');
    if (!modal || !grid) return;
    const seatedIds = new Set((state.table?.seats || []).filter(s => s.playerId).map(s => s.playerId));
    const allBots = (state.roster || []).filter(p => p.is_bot);
    _botPickerData = allBots
      .filter(p => !seatedIds.has(p.player_id))
      .map(p => ({ p, w: rosterWealth(p) }))
      // Alphabetize by nickname (case-insensitive, locale-aware for accented chars).
      .sort((a, b) => (a.p.nickname || '').localeCompare(b.p.nickname || '', undefined, { sensitivity: 'base' }));
    if (_botPickerData.length === 0) {
      toast(`All ${allBots.length} AI characters are already seated.`, true);
      return;
    }
    // Reset search input on each open so the picker is always pristine.
    const searchInput = $('#botPickerSearch');
    if (searchInput) searchInput.value = '';
    renderBotPickerGrid('');
    modal.hidden = false;
    // Focus the search input so the user can immediately start typing.
    if (searchInput) setTimeout(() => searchInput.focus(), 50);
  }
  function closeBotPicker() {
    const m = $('#botPickerModal');
    if (m) m.hidden = true;
  }
  // Seat one AI. When `keepOpen` is true (picker card / Random), the modal
  // stays open and the just-seated character is dropped from the grid — same
  // feel as the dungeon's "Recruit AI" panel, so you can click several in a
  // row. When false (or the table just filled), the picker closes.
  function emitAddBot(playerId, keepOpen = false) {
    socket.emit('table:addBot', playerId ? { playerId } : null, (resp) => {
      if (!resp?.ok) {
        toast(resp?.error || 'Could not add bot', true);
        // A "table full" failure means there's nothing left to do here.
        if (/full|no empty|no available|no seat/i.test(resp?.error || '')) closeBotPicker();
        return;
      }
      const seated = state.roster?.find(p => p.player_id === resp.playerId);
      toast(`${seated?.nickname || 'Bot'} joined the table`);
      if (!keepOpen) { closeBotPicker(); return; }
      // Drop the seated character and re-render; close once the bench is empty.
      _botPickerData = _botPickerData.filter(({ p }) => p.player_id !== resp.playerId);
      if (_botPickerData.length === 0) { closeBotPicker(); return; }
      renderBotPickerGrid($('#botPickerSearch')?.value || '');
    });
  }
  // Fill every empty seat with random AI in one request.
  function emitFillBots() {
    socket.emit('table:fillBots', null, (resp) => {
      if (!resp?.ok) { toast(resp?.error || 'Could not fill seats', true); return; }
      toast(`Filled ${resp.seated} seat${resp.seated === 1 ? '' : 's'} with AI`);
    });
    closeBotPicker();
  }
  // "+ Bot" = random AI (fast path), "Pick AI ▾" opens the modal picker.
  $('#addBotBtn').addEventListener('click', () => emitAddBot(null));
  // "Fill 4" (Tobias 2026-07-04): random AI until the table holds 4 TOTAL
  // players (humans included) — the one-click small-game setup.
  $('#fill4Btn')?.addEventListener('click', () => {
    socket.emit('table:fillBots', { upTo: 4 }, (resp) => {
      if (!resp?.ok) { toast(resp?.error || 'Could not fill to 4', true); return; }
      toast(`🤖 Seated ${resp.seated} AI — table's at 4. Shuffle up!`);
      try { window.BlindMode?.speak?.(`Seated ${resp.seated} A I players. The table is now four-handed.`, 'polite'); } catch (_) {}
    });
  });
  // ↻ Last party — re-seat the AI lineup this browser's human last played with
  // (stored in localStorage by the table:state handler; seating bots is free).
  $('#botPickerLast')?.addEventListener('click', () => {
    let ids = []; try { ids = JSON.parse(localStorage.getItem('fp_lastPokerParty') || '[]'); } catch (_) {}
    if (!ids.length) { toast('No remembered table party yet — play a hand with AI seated first.', true); return; }
    const add = (i, ok) => {
      if (i >= ids.length) { toast(ok ? `↻ Seated ${ok} of ${ids.length} from your last table.` : 'Could not seat your last party (table full or already seated).', !ok); return; }
      socket.emit('table:addBot', { playerId: ids[i] }, (resp) => add(i + 1, ok + (resp && resp.ok !== false ? 1 : 0)));
    };
    add(0, 0);
  });
  $('#pickBotBtn').addEventListener('click', openBotPicker);
  $('#botPickerModal').addEventListener('click', (e) => {
    if (e.target.closest('[data-close-bot-picker]')) { closeBotPicker(); return; }
    if (e.target.closest('#botPickerFill')) { emitFillBots(); return; }   // fills all → closes
    if (e.target.closest('#botPickerRandom')) { emitAddBot(null, true); return; }   // stays open
    const card = e.target.closest('[data-bot-id]');
    if (card) emitAddBot(card.dataset.botId, true);   // stays open — click several
  });
  // Live search-filter for the bot picker grid. `input` fires on every
  // keystroke (including paste / clear), so the grid stays in sync.
  // Enter on the search input picks the first match (quick keyboard flow).
  $('#botPickerSearch')?.addEventListener('input', (e) => {
    renderBotPickerGrid(e.target.value || '');
  });
  $('#botPickerSearch')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      const first = $('#botPickerGrid [data-bot-id]');
      if (first) {
        e.preventDefault();
        emitAddBot(first.dataset.botId, true);   // seat + keep picker open
      }
    } else if (e.key === 'Escape') {
      // Let Escape close the modal even when focus is in the search box.
      closeBotPicker();
    }
  });
  // (Per-bot × buttons handle removal — wired in the seatRing delegate above.)

  // (Bank buy/sell handlers now live in the document-level click delegate
  // above — bank UI is inline inside the actpanel.)

  // ---- Reset modal ----
  const resetModal = $('#resetModal');
  function openResetModal() { resetModal.hidden = false; }
  function closeResetModal() { resetModal.hidden = true; }

  $('#resetGameBtn').addEventListener('click', openResetModal);
  $('#resetCancelBtn').addEventListener('click', closeResetModal);
  resetModal.querySelector('.modal__backdrop').addEventListener('click', closeResetModal);
  resetModal.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-reset]');
    if (!btn) return;
    const choice = btn.dataset.reset;
    closeResetModal();
    if (choice === 'cancelHand') {
      socket.emit('lobby:cancelHand', null, (resp) => {
        if (resp?.ok) toast('Hand cancelled. New hand starting…');
        else toast(resp?.error || 'Cancel failed', true);
      });
    } else if (choice === 'resetGame') {
      socket.emit('lobby:resetGame', null, (resp) => {
        if (resp?.ok) toast('Game reset — everyone back to ' + formatGp(state.defaultStack));
        else toast(resp?.error || 'Reset failed', true);
      });
    }
  });

  // ===== Helpers =====
  function escapeText(s) { return String(s ?? '').replace(/[&<>]/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;' }[c])); }
  function escapeAttr(s) { return String(s ?? '').replace(/["&<>]/g, c => ({ '"':'&quot;','&':'&amp;','<':'&lt;','>':'&gt;' }[c])); }
  function formatChips(n) { return Number(n || 0).toLocaleString(); }
  /** Same number, with "gp" suffix — for places where the currency
   *  shouldn't be implicit (pot, chat lines, dialogs). */
  function formatGp(n)    { return formatChips(n) + ' gp'; }
  /** Render an avatar: URL → <img>, short key → inline SVG from FolkenAvatars. */
  function renderAvatar(id) {
    if (!id) return '';
    if (id.startsWith('/') || id.startsWith('http')) {
      return `<img class="avatar-img" src="${escapeAttr(id)}" alt="" loading="lazy" />`;
    }
    return window.FolkenAvatars[id] || '';
  }

  // ===== CROP STATION (Tobias 2026-07-04) =====
  // Settings-menu-only panel: pick any card image (enemy portraits + hero
  // tokens), drag to pan / scroll to zoom inside a REAL dungeon-card preview
  // (name + HP bar + level + AC chip), Save bakes the crop server-side
  // (first save keeps a .orig on disk). Tokenator-style pan/zoom math.
  (() => {
    const btn = document.getElementById('cropArtBtn');
    if (!btn) return;
    const CW = 190, CH = 200, SCALE = 2;              // true card size + editor magnification
    let items = [], cur = -1, img = null, cover = 1, zoom = 1, minZoom = 0.3, ox = 0, oy = 0, dirty = false;
    let root = null, edArt = null, trueArt = null, sel = null, saveBtn = null, nameEls = [];
    // ALWAYS edit the pristine ORIGINAL — the server serves the untouched .orig
    // (if a crop was ever baked) so re-cropping never compounds quality loss and
    // you can always zoom back out to the whole source image.
    const origUrl = (it) => '/api/croporig?kind=' + it.kind + '&name=' + encodeURIComponent(it.name);
    const clampPan = () => {
      // When the image is LARGER than the card (zoomed in past cover) clamp so no gap
      // shows — it fills. When SMALLER (zoomed OUT to reframe — Tobias needs room to
      // shrink a tight face and CENTER it) let it sit anywhere INSIDE the card; margins
      // are fine and bake correctly. The allowed range flips sign gracefully at cover.
      const bw = img.naturalWidth * cover * zoom, bh = img.naturalHeight * cover * zoom;
      ox = Math.min(Math.max(0, CW - bw), Math.max(Math.min(0, CW - bw), ox));
      oy = Math.min(Math.max(0, CH - bh), Math.max(Math.min(0, CH - bh), oy));
    };
    const paint = () => {
      if (!img) return;
      const bw = img.naturalWidth * cover * zoom, bh = img.naturalHeight * cover * zoom;
      for (const [el, k] of [[edArt, SCALE], [trueArt, 1]]) {
        el.style.backgroundImage = 'url("' + origUrl(items[cur]) + '")';
        el.style.backgroundSize = (bw * k) + 'px ' + (bh * k) + 'px';
        el.style.backgroundPosition = (ox * k) + 'px ' + (oy * k) + 'px';
      }
    };
    const load = (i) => {
      cur = ((i % items.length) + items.length) % items.length;
      const it = items[cur];
      sel.value = cur;
      for (const el of nameEls) el.textContent = it.name.replace(/[_-]+/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
      dirty = false; saveBtn.textContent = '💾 Save crop';
      img = new Image();
      img.onload = () => {
        cover = Math.max(CW / img.naturalWidth, CH / img.naturalHeight);   // background-size: cover
        // Zoom FLOOR: you can now pull WAY back — below "cover", down to ~60% past the
        // whole-image-fits point — so a tight face can be shrunk and CENTERED with breathing
        // room (Tobias: "starts so zoomed in I can't center his face — relax these constraints").
        const containZoom = Math.min(CW / img.naturalWidth, CH / img.naturalHeight) / cover;   // <=1: the image just fits inside the card
        minZoom = Math.max(0.05, containZoom * 0.6);
        const g = it.geom;
        if (g && g.nw > 0) {
          // RESTORE the last saved framing so re-cropping starts where you left off.
          zoom = Math.min(6, Math.max(minZoom, (CW / (g.nw * img.naturalWidth)) / cover));
          const s = cover * zoom;
          ox = -(g.nx * img.naturalWidth) * s; oy = -(g.ny * img.naturalHeight) * s;
        } else {
          zoom = 1; ox = (CW - img.naturalWidth * cover) / 2; oy = 0;        // no saved crop → cover, centered X, top Y (the game default)
        }
        clampPan(); paint();
      };
      img.onerror = () => toast('Could not load ' + it.name, true);
      img.src = origUrl(it);
    };
    const save = () => {
      if (!img || cur < 0) return;
      const it = items[cur];
      // Bake the visible card window from the ORIGINAL at its NATIVE resolution —
      // crop, never downsample. `img` is always the pristine .orig, so re-cropping
      // never compounds. The server still keeps the .orig, so nothing is destroyed.
      const scale = cover * zoom;                                  // original px -> card px
      const winX = -ox / scale, winY = -oy / scale;                // card window's top-left in ORIGINAL px (goes NEGATIVE when zoomed out past the image edge)
      const srcW = CW / scale, srcH = CH / scale;                  // card window in ORIGINAL px (always card aspect)
      // Remember the FRAMING (normalized to the original) so reopening restores it (Tobias).
      // winX/winY can be negative and nw/nh can exceed 1 when zoomed OUT — that's fine.
      const geom = { nx: winX / img.naturalWidth, ny: winY / img.naturalHeight, nw: srcW / img.naturalWidth, nh: srcH / img.naturalHeight };
      const cap = 1000;                                            // bound the output long side
      const os = Math.min(1, cap / Math.max(srcW, srcH));
      const outW = Math.max(1, Math.round(srcW * os)), outH = Math.max(1, Math.round(srcH * os));
      const c = document.createElement('canvas');
      c.width = outW; c.height = outH;
      const g = c.getContext('2d');
      g.imageSmoothingQuality = 'high';
      // Draw the WHOLE image into the card window by its DEST rect (not a clamped SOURCE
      // rect). This bakes zoom-OUT correctly: the image lands scaled + positioned with
      // transparent MARGINS around it (which read as the card's backdrop) instead of being
      // stretched. Zoom-IN is unchanged — the image overflows the canvas and is clipped.
      g.drawImage(img, -winX * os, -winY * os, img.naturalWidth * os, img.naturalHeight * os);
      const dataUrl = c.toDataURL('image/webp', 0.92);
      saveBtn.disabled = true; saveBtn.textContent = 'Saving…';
      fetch('/api/cropsave', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind: it.kind, name: it.name, dataUrl, geom }) })
        .then(r => r.json())
        .then(r => {
          saveBtn.disabled = false;
          if (!r.ok) { saveBtn.textContent = '💾 Save crop'; toast(r.error || 'Save failed', true); return; }
          dirty = false; it.geom = geom;   // reopen restores this framing (this session AND, via the sidecar, future ones)
          if (!/^✓ /.test(sel.options[cur].textContent)) sel.options[cur].textContent = '✓ ' + sel.options[cur].textContent;
          toast('🖼 ' + it.name + ' framed at ' + outW + '×' + outH + '. Original kept — re-crop anytime. Refresh to see it in the dungeon.');
          load(cur + 1);   // auto-advance to the NEXT image (Tobias) — crop straight down the roster; wraps to the first after the last
        })
        .catch(() => { saveBtn.disabled = false; saveBtn.textContent = '💾 Save crop'; toast('Save failed', true); });
    };
    const cardChrome = (k) => '<div style="position:absolute;inset:0;background:linear-gradient(rgba(8,10,8,.20),rgba(8,10,8,.40) 55%,rgba(8,10,8,.78));pointer-events:none"></div>' +
      '<div style="position:absolute;left:' + 8 * k + 'px;right:' + 8 * k + 'px;bottom:' + 8 * k + 'px;pointer-events:none;text-align:left">' +
      '<div data-cropname style="color:#fff;font-weight:700;font-size:' + 0.85 * k + 'rem;text-shadow:0 1px 2px #000">Name</div>' +
      '<div style="height:' + 5 * k + 'px;border-radius:' + 3 * k + 'px;background:#243324;margin:' + 3 * k + 'px 0"><div style="width:82%;height:100%;border-radius:inherit;background:#7fc97f"></div></div>' +
      '<div style="height:' + 4 * k + 'px;border-radius:' + 2 * k + 'px;background:#1f2a3a;margin-bottom:' + 3 * k + 'px"><div style="width:55%;height:100%;border-radius:inherit;background:#7aa7e0"></div></div>' +
      '<div style="display:flex;justify-content:space-between;align-items:center;color:#cfc9bd;font-size:' + 0.68 * k + 'rem;text-shadow:0 1px 2px #000"><span>162/162 HP · Lv 18</span><span style="background:rgba(0,0,0,.55);border:1px solid rgba(217,176,106,.4);border-radius:' + 6 * k + 'px;padding:0 ' + 5 * k + 'px">🛡 24</span></div></div>';
    const build = () => {
      root = document.createElement('div');
      root.id = 'cropStation';
      root.style.cssText = 'position:fixed;inset:0;z-index:4000;background:rgba(6,8,10,.88);display:flex;align-items:center;justify-content:center';
      root.innerHTML =
        '<div style="background:#15181d;border:1px solid rgba(217,176,106,.35);border-radius:12px;padding:16px;max-width:720px;width:94vw">' +
        '<div style="display:flex;gap:8px;align-items:center;margin-bottom:10px;flex-wrap:wrap">' +
        '<strong style="color:#d9b06a">🖼 Crop Station</strong>' +
        '<select id="cropSel" style="flex:1;min-width:180px;background:#0e1013;color:#eee;border:1px solid #333;border-radius:6px;padding:4px"></select>' +
        '<button class="btn btn--ghost btn--sm" id="cropPrev">◀</button><button class="btn btn--ghost btn--sm" id="cropNext">▶</button>' +
        '<button class="btn btn--primary btn--sm" id="cropSave">💾 Save crop</button>' +
        '<button class="btn btn--ghost btn--sm" id="cropClose">✕</button></div>' +
        '<div style="display:flex;gap:16px;align-items:flex-start;justify-content:center;flex-wrap:wrap">' +
        '<div><div style="color:#888;font-size:.7rem;margin-bottom:4px">EDITOR — drag to pan · scroll to zoom</div>' +
        '<div id="cropEd" style="position:relative;width:' + CW * SCALE + 'px;height:' + CH * SCALE + 'px;border-radius:14px;overflow:hidden;border:1px solid rgba(217,176,106,.5);cursor:grab;background:#4a4a4a">' +
        '<div id="cropEdArt" style="position:absolute;inset:0;background-repeat:no-repeat"></div>' + cardChrome(SCALE) + '</div></div>' +
        '<div><div style="color:#888;font-size:.7rem;margin-bottom:4px">IN-GAME SIZE</div>' +
        '<div style="position:relative;width:' + CW + 'px;height:' + CH + 'px;border-radius:10px;overflow:hidden;border:1px solid rgba(217,176,106,.3);background:#4a4a4a">' +
        '<div id="cropTrueArt" style="position:absolute;inset:0;background-repeat:no-repeat"></div>' + cardChrome(1) + '</div>' +
        '<div style="color:#666;font-size:.65rem;margin-top:6px;max-width:190px">Editor always shows the untouched original. Save bakes this framing at full resolution and keeps the original on the server — re-crop any image anytime, nothing is lost. Scroll = zoom in OR out (pull back to center a tight face), drag = reframe.</div></div></div></div>';
      document.body.appendChild(root);
      sel = root.querySelector('#cropSel'); saveBtn = root.querySelector('#cropSave');
      edArt = root.querySelector('#cropEdArt'); trueArt = root.querySelector('#cropTrueArt');
      nameEls = [...root.querySelectorAll('[data-cropname]')];
      const og = { portraits: '— ENEMY PORTRAITS —', tokens: '— HERO TOKENS —' };
      for (const kind of ['portraits', 'tokens']) {
        const grp = document.createElement('optgroup'); grp.label = og[kind];
        items.forEach((it, i) => { if (it.kind === kind) { const o = document.createElement('option'); o.value = i; o.textContent = (it.geom ? '✓ ' : '') + it.name; grp.appendChild(o); } });   // ✓ = a saved crop framing exists (reopens on it)
        sel.appendChild(grp);
      }
      sel.addEventListener('change', () => load(Number(sel.value)));
      root.querySelector('#cropPrev').addEventListener('click', () => load(cur - 1));
      root.querySelector('#cropNext').addEventListener('click', () => load(cur + 1));
      root.querySelector('#cropClose').addEventListener('click', () => { root.remove(); root = null; });
      saveBtn.addEventListener('click', save);
      const ed = root.querySelector('#cropEd');
      let drag = null;
      ed.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY, ox, oy }; ed.setPointerCapture(e.pointerId); ed.style.cursor = 'grabbing'; });
      ed.addEventListener('pointermove', (e) => { if (!drag) return; ox = drag.ox + (e.clientX - drag.x) / SCALE; oy = drag.oy + (e.clientY - drag.y) / SCALE; clampPan(); paint(); dirty = true; });
      ed.addEventListener('pointerup', () => { drag = null; ed.style.cursor = 'grab'; });
      ed.addEventListener('wheel', (e) => {
        e.preventDefault();
        if (!img) return;
        const r = ed.getBoundingClientRect();
        const px = (e.clientX - r.left) / SCALE, py = (e.clientY - r.top) / SCALE;   // cursor point in card coords
        const old = zoom;
        zoom = Math.min(6, Math.max(minZoom, zoom * (e.deltaY < 0 ? 1.08 : 1 / 1.08)));   // zoom IN to crop tighter, or OUT below cover to shrink a tight subject and center it with margins
        const f = (cover * zoom) / (cover * old);
        ox = px - (px - ox) * f; oy = py - (py - oy) * f;   // zoom about the cursor (tokenator-style)
        clampPan(); paint(); dirty = true;
      }, { passive: false });
      document.addEventListener('keydown', function esc(e) { if (e.key === 'Escape' && root) { root.remove(); root = null; document.removeEventListener('keydown', esc); } });
    };
    btn.addEventListener('click', () => {
      fetch('/api/croplist').then(r => r.json()).then(d => {
        const gm = d.geom || {};   // saved framings so the editor reopens on your last crop
        items = [
          ...(d.portraits || []).map(n => ({ kind: 'portraits', name: n, geom: (gm.portraits && gm.portraits[n]) || null })),
          ...(d.tokens || []).map(n => ({ kind: 'tokens', name: n, geom: (gm.tokens && gm.tokens[n]) || null })),
        ];
        if (!items.length) { toast('No images found (is the crop endpoint deployed?)', true); return; }
        if (root) root.remove();
        build();
        load(0);
      }).catch(() => toast('Crop Station needs the new server build (queued behind the gate)', true));
    });
  })();

  // ===== Error beacon (v3.37.179) =====
  // Josh's 'locked up on me mid run' (spicy-otter) left nothing in the server log: the server had cleared the room and
  // was waiting for the door. If the browser side throws, say so to the server (throttled: 6 a minute), so the next
  // freeze is diagnosable. Wrapped so the beacon can never itself break the page.
  (() => {
    let _errN = 0, _errT = 0;
    const beacon = (msg, where, stack) => {
      try {
        const now = Date.now(); if (now - _errT > 60000) { _errT = now; _errN = 0; } if (++_errN > 6) return;
        if (socket && socket.connected) socket.emit('client:error', { build: CLIENT_BUILD, msg: String(msg || '').slice(0, 300), where: String(where || '').slice(0, 200), stack: String(stack || '').slice(0, 800) });
      } catch (_) {}
    };
    try { window.addEventListener('error', (e) => beacon(e && e.message, `${(e && e.filename) || ''}:${(e && e.lineno) || 0}`, e && e.error && e.error.stack)); } catch (_) {}
    try { window.addEventListener('unhandledrejection', (e) => { const r = e && e.reason; beacon((r && r.message) || String(r), 'promise', r && r.stack); }); } catch (_) {}
  })();
  // ===== Boot =====
  socket.on('connect', () => {
    const savedId = (() => { try { return sessionStorage.getItem(PLAYER_KEY); } catch (_) { return null; } })();
    if (savedId) {
      socket.emit('lobby:choosePlayer', { playerId: savedId }, (resp) => {
        if (resp?.ok) { state.me = resp.player; enterTable(); }
        else { try { sessionStorage.removeItem(PLAYER_KEY); } catch (_) {}; setScreen('roster'); renderRoster(); }
      });
    } else { setScreen('roster'); renderRoster(); }
  });

  // ===== Blind-mode accessibility wiring =====
  // Backtick toggles the mode. Space (held) is push-to-talk while the
  // mode is on — non-blind tabs never trigger speech recognition.
  // Both shortcuts ignore presses originating from typeable elements
  // so the existing chat box / raise input still work normally.
  (function wireBlindMode() {
    if (!window.BlindMode?.init) return;
    // sit() lets blind mode seat the player by voice ("sit" / "sit seat 3").
    window.BlindMode.init({ state, socket, toast, $, sit: (idx) => sitDown(idx), enterDungeon: () => enterDungeon() });
    const isTypingTarget = (el) => {
      if (!el) return false;
      const tag = el.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
      return el.isContentEditable === true;
    };
    // Is focus on something a Space press is meant to ACTIVATE? Push-to-talk must keep
    // its hands off those, or a screen-reader user can never click anything (see the
    // PTT branch below). Broader than isTypingTarget: buttons, links, ARIA widgets.
    const isActionableTarget = (el) => {
      if (!el || el === document.body) return false;
      const tag = (el.tagName || '').toUpperCase();
      if (tag === 'BUTTON' || tag === 'A' || tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || tag === 'SUMMARY') return true;
      if (el.isContentEditable === true) return true;
      const role = (el.getAttribute?.('role') || '').toLowerCase();
      return ['button', 'link', 'checkbox', 'radio', 'menuitem', 'menuitemcheckbox', 'tab', 'option', 'switch'].includes(role);
    };
    let _pttActive = false;   // did WE capture this PTT press? (keyup only stops what we started)
    const pttCode = () => window.BlindMode.getPttCode?.() || 'Space';
    document.addEventListener('keydown', (e) => {
      // PTT rebind capture takes priority: the very next key (other than
      // a modifier) becomes the new push-to-talk binding. Runs even over
      // typing targets so the user can pick any key. Escape cancels.
      if (window.BlindMode.isRebinding?.()) {
        if (window.BlindMode.consumeRebind(e.code)) { e.preventDefault(); return; }
      }
      if (e.repeat) return;
      if (e.code === 'Backquote' && !isTypingTarget(e.target)) {
        e.preventDefault();
        window.BlindMode.toggle();
        return;
      }
      // F (fold) / K (checK / call) work as plain poker HOTKEYS even with blind
      // mode OFF — only on YOUR turn, on the table, and never while typing. When
      // blind mode is ON the speaking block below handles F/K instead (no double-fire).
      if (!window.BlindMode.isOn() && !isTypingTarget(e.target)
          && document.body.dataset.screen !== 'dungeon'
          && (e.code === 'KeyF' || e.code === 'KeyK')) {
        const h = state.table?.hand;
        const meId = state.me?.player_id;
        const meP = h?.players?.find(p => p.playerId === meId);
        if (h && h.actor === meId && meP && !meP.folded && !meP.allIn) {
          e.preventDefault();
          const toCall = Math.max(0, (h.currentBet || 0) - (meP.invested || 0));
          const action = e.code === 'KeyF' ? 'fold' : (toCall === 0 ? 'check' : 'call');
          socket.emit('table:action', { action }, (r) => { if (!r?.ok) { try { toast(r?.error || 'Action rejected.', true); } catch (_) {} } });
          return;
        }
      }
      if (!window.BlindMode.isOn() || isTypingTarget(e.target)) return;
      // Push-to-talk (configurable key; default Space). Checked before H
      // so a player who rebinds PTT to H still gets the mic, not a re-read.
      // BUT never steal the key from a screen reader or a focused control: VoiceOver
      // ACTIVATES with VO+Space (Ctrl+Option+Space), and a bare Space on a focused
      // button/link must click it. We used to preventDefault() every Space, so a
      // VoiceOver user couldn't press anything (Josh: "anytime I hit spacebar it wants
      // to capture sound — it doesn't activate anything"). Only grab a BARE press on a
      // non-actionable target. _pttActive tracks it so keyup can't swallow one we let through.
      if (e.code === pttCode() && !e.ctrlKey && !e.altKey && !e.metaKey && !isActionableTarget(document.activeElement)) {
        e.preventDefault();
        _pttActive = true;
        const chip = $('#blindModeChip');
        if (chip) chip.classList.add('is-listening');
        window.BlindMode.startListening();
        return;
      }
      // H — re-read my hand (hole cards + board). POKER TABLE ONLY: in the dungeon H
      // is party-health (handled in the dungeon key set), so the two stay separate.
      if (e.code === 'KeyH' && document.body.dataset.screen !== 'dungeon') {
        e.preventDefault();
        window.BlindMode.readHand?.();
        return;
      }
      // [ / ] — adjust the reading speed live (persisted). Gives a blind
      // player a way to slow the voice down WITHOUT needing speech
      // recognition (which may be unavailable in their browser).
      if (e.code === 'BracketLeft')  { e.preventDefault(); window.BlindMode.nudgeRate?.(-0.1); return; }
      if (e.code === 'BracketRight') { e.preventDefault(); window.BlindMode.nudgeRate?.(+0.1); return; }
      // - / = (and numpad -/+) adjust the SCREEN-READER VOLUME live (Josh) — same idea
      // as [ / ] for speed, so he can balance the narration against Discord / game audio.
      if (e.code === 'Minus' || e.code === 'NumpadSubtract') { e.preventDefault(); window.BlindMode.nudgeVolume?.(-0.1); return; }
      if (e.code === 'Equal' || e.code === 'NumpadAdd')      { e.preventDefault(); window.BlindMode.nudgeVolume?.(+0.1); return; }
      // S — stop/silence the current report (works on every screen). In help mode it
      // DESCRIBES itself instead of firing, so Josh can learn it (it used to fall through
      // and report "not assigned" in the dungeon, or just make the noise at poker).
      if (e.code === 'KeyS') {
        e.preventDefault();
        if (_blindHelp) { window.BlindMode.speak('S: stop or silence the current report. Press it again to skip to the next one.', 'urgent'); return; }
        window.BlindMode.stopSpeaking?.();
        return;
      }
      // A — REPEAT the last report (Josh 2026-07-12: moved here from the apostrophe, which
      // was awkward to reach). Re-hear the last thing said — a level-up, a foe's action, a
      // line you moved past too fast. Works on every screen; describes itself in help mode.
      // (A is free: it was unmapped from all-in at the poker table, and excluded from the
      // dungeon "not mapped" letters so it routes here.)
      if (e.code === 'KeyA') {
        e.preventDefault();
        if (_blindHelp) { window.BlindMode.speak('A: repeat the last report — re-hear the last thing said, like a level-up you moved past.', 'urgent'); return; }
        window.BlindMode.repeatLast?.();
        return;
      }
      // ----- Explore hotkeys (poker table only) -----
      // C / B / P read your cards / the board / the pot. Number keys 1–9 read a
      // seat: the occupant's name, or (if empty) arm it and say "Sit N" so
      // Return takes the seat. Skipped on the dungeon screen, which has its own
      // command set.
      if (document.body.dataset.screen !== 'dungeon') {
        if ((e.code === 'Enter' || e.code === 'NumpadEnter') && window.BlindMode.confirmPendingSit?.()) {
          e.preventDefault();
          return;
        }
        // ? — toggle help/learn mode: keys are spoken, not fired.
        if (e.key === '?') { e.preventDefault(); _blindHelp = !_blindHelp; window.BlindMode.speak(`Help mode ${_blindHelp ? 'on' : 'off'}.`, 'urgent'); return; }
        // Betting actions are on LETTER keys so the NUMBER keys (1–9) stay reserved
        // for the seat reader / "sit in seat N" — those must work even on your turn,
        // when a blind player most needs to re-read the table before acting. Bets
        // only fire on your turn:
        //   F Fold · K checK/Call · R Raise (min) · T raise to poT · A All-in ·
        //   V raise to a custom Value (focuses the raise box).
        const _h = state.table?.hand;
        const _meId = state.me?.player_id;
        const _meP = _h?.players?.find(p => p.playerId === _meId);
        const _myTurn = !!(_h && _h.actor === _meId && _meP && !_meP.folded && !_meP.allIn);
        const _bSay = (t) => window.BlindMode.speak(t, 'urgent');
        const _bSend = (action, amount) => socket.emit('table:action', amount != null ? { action, amount } : { action }, (r) => { if (!r?.ok) _bSay(r?.error || 'Action rejected.'); });
        // ── R RAISE MENU (Josh) ── while open, 1-4 pick a standardized bet:
        // 1 minimum, 2 half pot, 3 pot, 4 all-in. Escape closes; any other key
        // closes it and does its normal job. Dies if the turn moved on.
        if (_raiseMenu) {
          if (!_myTurn) { _raiseMenu = null; }
          else if (e.key === 'Escape') { e.preventDefault(); _raiseMenu = null; _bSay('Raise menu closed.'); return; }
          else {
            const rm = e.code.match(/^(?:Digit|Numpad)([1-4])$/);
            if (rm) {
              e.preventDefault();
              const q = _raiseMenu; _raiseMenu = null;
              const to = [q.minTo, q.halfTo, q.potTo, q.cap][+rm[1] - 1];
              if (to >= q.cap) { _bSay(`All in, ${q.cap.toLocaleString()}.`); _bSend('allin'); }
              else { _bSay(`Raise to ${to.toLocaleString()}.`); _bSend('raise', to); }
              return;
            }
            _raiseMenu = null;
          }
        }
        // ── 0 CARD READER (Josh) ── numbers read SINGLE cards while it's on:
        // 1, 2 your pocket cards; 4, 5, 6 the flop; 7 the turn; 8 the river.
        // 0 or Escape exits; seats read normally again afterwards.
        if (e.code === 'Digit0' || e.code === 'Numpad0') {
          e.preventDefault();
          if (_blindHelp) return _bSay('Zero: toggle card reader — numbers read single cards, one at a time.');
          _cardReader = !_cardReader;
          _bSay(_cardReader
            ? 'Card reader on. 1 and 2 your pocket cards. 4, 5, 6 the flop. 7 the turn. 8 the river. Press 0 to exit.'
            : 'Card reader off. Numbers read seats again.');
          return;
        }
        if (_cardReader) {
          if (e.key === 'Escape') { e.preventDefault(); _cardReader = false; _bSay('Card reader off.'); return; }
          const ck = e.code.match(/^(?:Digit|Numpad)([1-9])$/);
          if (ck) {
            e.preventDefault();
            // HELP mode teaches what each number reads; ACTIVE mode just speaks the
            // card itself (Josh: you know which key you pressed, so no slot label).
            if (_blindHelp) {
              const SLOT_HELP = { 1: 'your first pocket card', 2: 'your second pocket card', 4: 'first flop card', 5: 'second flop card', 6: 'third flop card', 7: 'the turn', 8: 'the river' };
              _bSay(SLOT_HELP[+ck[1]] ? `${ck[1]}: ${SLOT_HELP[+ck[1]]}.` : `${ck[1]}: no card on that key.`);
              return;
            }
            window.BlindMode.readCardSlot?.(+ck[1]);
            return;
          }
        }
        // ── \ TABLE CHAT (v3.37.115, Josh: "the chat to work like it does in the
        // dungeon, please") ── backslash focuses the chat box exactly like the
        // dungeon's: type, Enter sends (spoken "Message sent."), Escape cancels
        // and returns the keys to the game. Incoming chat was already spoken.
        if (e.key === '\\') {
          e.preventDefault();
          if (_blindHelp) { window.BlindMode.speak('Backslash: open the chat to type to the table. Enter sends, Escape cancels.', 'urgent'); return; }
          const _ci = $('#chatInput');
          if (!_ci || _ci.disabled) { window.BlindMode.speak('No chat here — sit at the table first.', 'urgent'); return; }
          _ci.focus();
          window.BlindMode.speak('Type your message. Enter sends, Escape cancels.', 'urgent');
          return;
        }
        // ── W WHO'S STILL IN (v3.37.115, Josh: "a key to tell me who is still in
        // on the hand") ── the live hand roster by ear: names (you and all-ins
        // tagged), the count, and who has folded.
        if (e.code === 'KeyW') {
          e.preventDefault();
          if (_blindHelp) { window.BlindMode.speak('W: who is still in the hand — names, all-ins, and the count.', 'urgent'); return; }
          const _ps = (_h && _h.players) || [];
          if (!_h || !_ps.length) { window.BlindMode.speak('No hand running.', 'urgent'); return; }
          const _alive = _ps.filter(p => !p.folded);
          const _nm = (p) => `${p.nickname || p.name || p.playerId}${p.playerId === _meId ? ', you' : ''}${p.allIn ? ', all in' : ''}`;
          const _folded = _ps.filter(p => p.folded).map(p => p.nickname || p.name || p.playerId);
          window.BlindMode.speak(`Still in: ${_alive.map(_nm).join('; ')} — ${_alive.length} of ${_ps.length}.${_folded.length ? ` Folded: ${_folded.join(', ')}.` : ''}`, 'urgent');
          return;
        }
        const BET_KEYS = ['KeyF', 'KeyK', 'KeyR', 'KeyT', 'KeyV'];   // A (all-in) UNMAPPED per Josh 2026-07-08 — accidental one-key shoves; all-in is now via R→4 (raise menu) or T (pot, which caps at all-in)
        // HELP MODE describes the bet keys even when it's NOT your turn (Josh:
        // F/K/R reported nothing in help because the act-block below is turn-gated).
        // Static descriptions — no live hand math, so they're safe off-turn.
        if (_blindHelp && BET_KEYS.includes(e.code)) {
          e.preventDefault();
          const H = {
            KeyF: 'F: Fold.', KeyK: 'K: Check, or call the current bet.',
            KeyR: 'R: open the raise menu — then 1 minimum, 2 half pot, 3 pot, 4 all in.',
            KeyT: 'T: Raise to the pot.', KeyV: 'V: Raise a custom amount.',
          };
          window.BlindMode.speak(H[e.code], 'urgent');
          return;
        }
        if (_myTurn && BET_KEYS.includes(e.code)) {
          e.preventDefault();
          const cur = _h.currentBet || 0, inv = _meP.invested || 0, stack = _meP.stack || 0, pot = _h.potTotal || 0;
          const toCall = Math.max(0, cur - inv);
          const minTo = Math.max(cur + (_h.minRaise || 1), cur + 1);
          const potTo = Math.max(minTo, cur === 0 ? pot : pot + toCall + cur);
          const cap = inv + stack;   // a raise to the cap = all-in
          const say = (t) => window.BlindMode.speak(t, 'urgent');
          const send = (action, amount) => socket.emit('table:action', amount != null ? { action, amount } : { action }, (r) => { if (!r?.ok) say(r?.error || 'Action rejected.'); });
          if (e.code === 'KeyF') { if (_blindHelp) return say('F: Fold.'); say('Fold.'); send('fold'); return; }
          if (e.code === 'KeyK') { const lbl = toCall === 0 ? 'Check' : `Call ${Math.min(toCall, stack).toLocaleString()}`; if (_blindHelp) return say(`K: ${lbl}.`); say(`${lbl}.`); send(toCall === 0 ? 'check' : 'call'); return; }
          // A-key all-in intentionally removed (Josh: too easy to shove by accident when moving fast). All-in stays reachable via R→4 or T.
          if (e.code === 'KeyR') {
            // R opens the RAISE MENU (Josh's design): standardized bets on 1-4.
            if (_blindHelp) return say('R: open the raise menu — then 1 minimum, 2 half pot, 3 pot, 4 all in.');
            const halfTo = Math.min(Math.max(minTo, cur === 0 ? Math.max(1, Math.floor(pot / 2)) : cur + Math.floor((pot + toCall) / 2)), cap);
            const q = { minTo: Math.min(minTo, cap), halfTo, potTo: Math.min(potTo, cap), cap };
            _raiseMenu = q;
            say(`Raise menu: 1, minimum, ${q.minTo.toLocaleString()}. 2, half pot, ${q.halfTo.toLocaleString()}. 3, pot, ${q.potTo.toLocaleString()}. 4, all in, ${q.cap.toLocaleString()}. Escape to cancel.`);
            return;
          }
          if (e.code === 'KeyT') { const to = Math.min(potTo, cap); const lbl = to >= cap ? `All in, ${cap.toLocaleString()}` : `Raise to ${to.toLocaleString()}, pot`; if (_blindHelp) return say(`T: ${lbl}.`); say(`${lbl}.`); if (to >= cap) send('allin'); else send('raise', to); return; }
          if (e.code === 'KeyV') {
            if (_blindHelp) return say('V: Raise a custom amount.');
            const ri = document.querySelector('[data-raise-input]');
            if (ri) { ri.focus(); ri.select?.(); say(`Enter raise amount, minimum ${minTo.toLocaleString()}, then press Return.`); }
            else say('Raise input not available.');
            return;
          }
        }
        if (e.code === 'KeyC') { e.preventDefault(); window.BlindMode.readMyCards?.();  return; }
        if (e.code === 'KeyB') { e.preventDefault(); window.BlindMode.announceBoard?.(); return; }
        if (e.code === 'KeyP') { e.preventDefault(); window.BlindMode.announcePot?.();   return; }
        if (e.code === 'KeyM') { e.preventDefault(); window.BlindMode.announceStack?.();  return; }  // money: total cash
        if (e.code === 'KeyN') { e.preventDefault(); window.BlindMode.announceMyBet?.();  return; }  // bet invested this hand
        const seatKey = e.code.match(/^(?:Digit|Numpad)([1-9])$/);
        if (seatKey) { e.preventDefault(); window.BlindMode.announceSeat?.(parseInt(seatKey[1], 10)); return; }
      }
    });
    document.addEventListener('keyup', (e) => {
      if (!window.BlindMode.isOn() || isTypingTarget(e.target)) return;
      // Only release a push-to-talk we actually CAPTURED — a Space we deliberately let
      // through (VoiceOver activation, a focused button) must not be swallowed here.
      if (e.code === pttCode() && _pttActive) {
        _pttActive = false;
        e.preventDefault();
        const chip = $('#blindModeChip');
        if (chip) chip.classList.remove('is-listening');
        window.BlindMode.stopListening();
      }
    });
  })();

  socket.connect();
})();
