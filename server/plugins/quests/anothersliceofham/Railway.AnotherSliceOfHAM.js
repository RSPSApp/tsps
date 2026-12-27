/**
 * Another Slice of H.A.M.: Sigmund on the railway, and the train line's opening (rsprox recording AnotherSliceOfHAM.bin,
 * rev 243.1, private: docs/quests/another-slice-of-ham/README.md; bracketed ticks are its).
 *
 * - The descent [3739-3859]: a copy of the tracks, Zanik tied across them, Sigmund's speech; then he attacks.
 * - The fight [3860-3904]: whatever style the player uses, Sigmund calls on Saradomin, takes the form with that prayer
 *   and loses nothing, until the ancient mace's special takes his prayer away. Untying Zanik meanwhile costs 10 (Wiki).
 * - His defeat [3904-3932]: he vanishes, the player unties Zanik and both jump clear as the train goes by.
 * - The opening [3935-3982] in a copy of the station, the completion scroll over it, then the real station.
 *
 * rsprox.com 70d75f90624e4db28046ffbd5c264556 t1941-2113 and f46dc50168b44648b4c41aea7090c7d0 t2005-2181 play all of it twice more; a "t"
 * tick is of the first of those two.
 *
 * Ours: climbing back up the tracks' ladder leads out to the swamp caves, and a player who has heard the speech is not
 * made to hear it again on their next way down; neither is in the recording.
 */
const SIGMUND_ID = 5142; // slice_sigmund_showdown
const SIGMUND_MELEE_ID = 5143;
const SIGMUND_RANGED_ID = 5144;
const SIGMUND_MAGIC_ID = 5145;
const SIGMUND_NO_PRAYER_ID = 5146;
const INVISIBLE_ID = 716;
const TIED_ZANIK_HEAD = 5140;
const FREED_ZANIK_ID = 5155; // slice_zanik_jumping_clear
const ZANIK_ID = 5148; // slice_zanik_cutscene
const UR_TAG_ID = 5156; // slice_urtag_cutscene
const TIED_ZANIK_LOC = 23284;

const TRACKS = { source: [2528 >> 3, 5504 >> 3], size: [4, 3] };
const STATION = { source: [2472 >> 3, 5512 >> 3], size: [3, 6] };
const BOUNDS = [[2528, 2559, 5504, 5527, 0], [2472, 2495, 5512, 5559, 0]];
const CAVE_TILE = [3171, 9569, 0];
const STATION_TILE = [2483, 5538, 0];
const LADDER_TOP = [2544, 5504, 0];
const LADDER_FOOT = [2544, 5510, 0];
const SIGMUND_TILE = [2542, 5511, 0];
const SIGMUND_FIGHT_TILE = [2543, 5510];
const ZANIK_TILE = [2542, 5512];
const UNTIE_TILE = [2543, 5512];
const CLEAR_TILE = [2543, 5511];

const MUSIC_TRACKS = 281; // Slice of Silent Movie
const MUSIC_DIG = 389; // Cave of the Goblins, until the opening's own jingle (t2074)
const MUSIC_STATION = 275; // Slice of Station
const OPENING_JINGLE = 78;
const OPENING_JINGLE_MS = 22400;
const SCROLL_GROUP = 153; // questscroll
const SCROLL_WAIT = 5; // ticks before leaving anyway, should no scroll open
/** From the scroll to the real station, for one who closes it at once (t2104-2107, f46dc501 t2170-2173). */
const SCROLL_TICKS = 3;
/** From the view's return to the station's own song (t2111-2113). */
const STATION_SONG_TICKS = 2;
/** Sigmund's first swing at a player with their controls back (t1977-1980), or done with his line (t1991-1994). */
const SWING_WAIT = 3;
/** From his defeat to his vanishing, and from that to his going (t2034-2038-2044). */
const VANISH_TICKS = 4;
const VANISHED_TICKS = 6;
const VANISH_SOUND = 200;
const VANISH_SOUND_RADIUS = 5;

const DESCENT_VARIANT = "climbing-down-to-the-railway";
const UNTIE_EARLY_VARIANT = "climbing-down-to-the-railway-attempting-to-untie-zanik-during-the-fight";
const SPECIAL_VARIANT = "attacking-him-with-the-ancient-mace-special";
const DEFEAT_VARIANT = "defeating-sigmund";
const UNTIE_ACTION = "VcaIcO";
const OPENING_MESSAGE = "grand opening of the Dorgesh-Kaan";

const CLIMB_ANIM = 828;
const VANISH_SPOTANIM = 691; // dttd_sigmund_vanish
const UNTIE_ANIM = 6209;
const ZANIK_UP_ANIM = 6212;
const PLAYER_JUMP_ANIM = 6213;
const ZANIK_JUMP_ANIM = 6210;
const UNTIE_SOUND = 3589;
const TRAIN_COMING_SOUND = 3582;
const TRAIN_SOUND = 3583;
const TRAIN_OVERLAY = 258; // slice_train_driveby
const MACE_SOUND = 3592;
const EARLY_UNTIE_DAMAGE = 10;
const SHAKE_AXIS = 1;
const SHAKE = { idle: 3, special: 6, defeat: 9 };
const ZANIK_LOOK_RATES = { rate: 44, rate2: 232, heightRelative: false };

/** The prayer Sigmund turns to for each style: its form, words and sound [3862, 3866]. */
const PROTECTIONS = {
  melee: { id: SIGMUND_MELEE_ID, sound: 2676, variant: `${DESCENT_VARIANT}-if-sigmund-is-attacked-with-melee` },
  ranged: { id: SIGMUND_RANGED_ID, sound: 2677, variant: `${DESCENT_VARIANT}-if-sigmund-is-attacked-with-ranged` },
  magic: { id: SIGMUND_MAGIC_ID, sound: 2675, variant: `${DESCENT_VARIANT}-if-sigmund-is-attacked-with-magic` },
};

const CROWD = [[23315, 5527], [23316, 5525], [23317, 5523], [23319, 5531], [23318, 5529]];
const CROWD_X = 2486;

/**
 * `hooks`: stage(player), STAGE, setStage(player, value), isMaceSpecial(hit), prayerBroken(player), setPrayerBroken(player),
 * metSigmund(player), setMetSigmund(player), complete(player), talks.
 */
module.exports = function createSliceRailway(api, stage, hooks) {
  const { CombatType, Sound, Sounds } = api.core;
  const { loadTranscripts } = require("../QuestRuntime");
  const { STAGE } = hooks;
  const PAGE = "Another Slice of H.A.M.";
  const TRACK_HEADS = { Sigmund: SIGMUND_ID, Zanik: TIED_ZANIK_HEAD };
  const PRAYERLESS_HEADS = { ...TRACK_HEADS, Sigmund: SIGMUND_NO_PRAYER_ID };

  /** Onto the tracks: the speech the first time, the fight after it, or Zanik alone once Sigmund is beaten. */
  function descend(player) {
    const beaten = hooks.stage(player) >= STAGE.RAILWAY;
    const fresh = !beaten && !hooks.metSigmund(player);
    const state = stage.open(player, {
      kind: "railway", ...TRACKS, bounds: BOUNDS, at: fresh ? LADDER_TOP : LADDER_FOOT, exit: CAVE_TILE, music: MUSIC_TRACKS, dark: true, canAttack, onTick, onEnd,
    });
    if (!beaten) stage.actor(state, "sigmund", SIGMUND_ID, SIGMUND_TILE, [2542, 5513]);
    if (!fresh) {
      stage.fade(state, false);
      if (!beaten) startFight(state);
      return state;
    }
    stage.cutscene(state, true);
    stage.face(player, [2542, 5511]);
    const ready = hooks.talks.waitingForMap(player);
    stage.later(state, stage.MAP_TICKS, () => {
      stage.fade(state, false);
      if (!ready()) return introDone(state);
      stage.shake(state, SHAKE_AXIS, SHAKE.idle);
      stage.play(state, {
        npcId: SIGMUND_ID, variant: DESCENT_VARIANT, heads: TRACK_HEADS, cast: { Sigmund: "sigmund" }, lost: introDone,
        cues: [
          { text: "At last I have defeated you", move: [2546, 5519, 350], look: [2543, 5513, 300] },
          { text: "We meet again", run: comeDown },
        ],
        actions: { "8Z0JIH": introDone },
      });
    });
    return state;
  }

  function comeDown(state) {
    stage.place(state, LADDER_FOOT);
    stage.anim(state.player, CLIMB_ANIM);
    stage.face(state.actors.sigmund, LADDER_FOOT);
  }

  function introDone(state) {
    stage.endTalk(state);
    if (stage.distance(stage.at(state.player), LADDER_FOOT) > 0) stage.place(state, LADDER_FOOT);
    hooks.setMetSigmund(state.player);
    stage.cutscene(state, false);
    stage.shake(state, SHAKE_AXIS, SHAKE.idle);
    startFight(state);
  }

  // ---- the fight -------------------------------------------------------------------------------------------

  function startFight(state) {
    const { sigmund } = state.actors;
    if (!sigmund) return;
    state.phase = "fight";
    if (hooks.prayerBroken(state.player)) sigmund.setNpcTransformationId(SIGMUND_NO_PRAYER_ID);
    stage.walk(sigmund, SIGMUND_FIGHT_TILE);
    stage.later(state, SWING_WAIT, () => {
      if (state.phase !== "fight") return;
      sigmund.setScriptedMovement(false);
      sigmund.setFlag("movement:ignore-clipping", false);
      sigmund.getCombat().attack(state.player);
    });
  }

  function canAttack(attacker, target) {
    const player = attacker?.isPlayer?.() ? attacker : target;
    const state = player?.isPlayer?.() ? stage.stateOf(player) : null;
    if (state?.phase !== "fight") return false;
    const other = player === attacker ? target : attacker;
    return other === state.actors.sigmund ? null : false;
  }

  /** The fight a hit on Sigmund belongs to. */
  function fightOf(npc) {
    const state = npc?.__questSceneOwner ? stage.stateOf(npc.__questSceneOwner) : null;
    return state?.actors.sigmund === npc && state.kind === "railway" ? state : null;
  }

  function styleOf(hit) {
    const type = hit?.getCombatType?.();
    return type === CombatType.MAGIC ? "magic" : type === CombatType.RANGED ? "ranged" : "melee";
  }

  /**
   * Each swing at Sigmund: he prays against it, unless it is the mace's special and will land. He turns on the swing's own tick
   * (t1980, t1985).
   */
  function handleSwing({ player, target, hit }) {
    const state = target?.isNpc?.() ? fightOf(target) : null;
    if (state?.player === player) answer(state, target, hit);
  }

  /** And the hit itself, a tick or more later: what he prayed against does nothing. */
  function handleHit({ npc, hit }) {
    const state = fightOf(npc);
    if (state) answer(state, npc, hit);
  }

  function answer(state, npc, hit) {
    if (hooks.prayerBroken(state.player)) return;
    if (hooks.isMaceSpecial(hit) && hit.isAccurate?.() !== false) return breakPrayer(state, npc);
    hit.setTotalDamage?.(0);
    const style = styleOf(hit);
    if (state.protection === style) return;
    state.protection = style;
    const protection = PROTECTIONS[style];
    npc.setNpcTransformationId(protection.id);
    npc.forceChat(words(protection.variant));
    stage.sound(state, protection.sound);
  }

  /** Nothing else hurts him while he prays: poison, recoil, a thrall. */
  function handleDamage({ target, hit }) {
    const state = target?.isNpc?.() ? fightOf(target) : null;
    if (state && !hooks.prayerBroken(state.player) && hit.getDamage() > 0) hit.setDamage(0);
  }

  function breakPrayer(state, npc) {
    const { player } = state;
    hooks.setPrayerBroken(player);
    npc.setNpcTransformationId(SIGMUND_NO_PRAYER_ID);
    stage.sound(state, MACE_SOUND);
    stage.shake(state, SHAKE_AXIS, SHAKE.special);
    // The chat is not opened from inside the swing.
    stage.later(state, 1, () => {
      if (state.phase !== "fight") return;
      state.listening = true;
      hold(state);
      say(state, SPECIAL_VARIANT, undefined, {
        heads: PRAYERLESS_HEADS, cues: [{ text: "What's happening?", after: () => goOn(state, true) }],
      });
    });
  }

  /** Neither strikes while his line is up (t1985-1991, f46dc501 t2053-2061). */
  function hold(state) {
    state.actors.sigmund.getCombat().reset();
    state.player.getCombat().reset();
  }

  /** The player's Continue goes on with the fight, and Sigmund follows; one who has closed the line has him back all the same. */
  function goOn(state, attacking) {
    const { player } = state;
    if (!state.listening) return;
    state.listening = false;
    if (state.phase !== "fight") return;
    if (attacking) player.getCombat().attack(state.actors.sigmund);
    stage.later(state, SWING_WAIT, () => { if (state.phase === "fight") state.actors.sigmund.getCombat().attack(player); });
  }

  function onTick(state) {
    if (!state.listening) return;
    if (state.phase === "fight" && state.actors.sigmund?.isRegistered()
      && state.talk?.variant === SPECIAL_VARIANT && hooks.talks.isOn(state.player)) hold(state);
    else goOn(state, false);
  }

  function say(state, variant, select, extra = {}) {
    stage.play(state, { npcId: SIGMUND_ID, variant, heads: TRACK_HEADS, select, ...extra });
  }

  function words(variant) {
    return loadTranscripts(api)[PAGE].variants[variant][0].text;
  }

  /** Sigmund does not die: at no health he swears revenge and is gone. */
  function handleBeforeDeath(event) {
    const state = fightOf(event.npc);
    if (!state) return;
    event.preventDeath = true;
    event.npc.setHitpoints(1);
    if (state.phase !== "fight") return;
    state.phase = "beaten";
    state.listening = false;
    const { player } = state;
    const { sigmund } = state.actors;
    sigmund.getCombat().reset();
    sigmund.setScriptedMovement(true);
    player.getCombat().reset();
    stage.later(state, 1, () => {
      hooks.setStage(player, STAGE.RAILWAY);
      stage.shake(state, SHAKE_AXIS, SHAKE.defeat);
      stage.later(state, VANISH_TICKS, () => vanish(state));
      say(state, DEFEAT_VARIANT, (steps) => steps.slice(0, steps.findIndex((step) => step.id === UNTIE_ACTION)), {
        heads: PRAYERLESS_HEADS, cast: { Sigmund: "sigmund" }, lost: stage.endTalk,
        cues: [{ text: "Quick,", after: (current) => stage.endTalk(current) }],
      });
    });
  }

  function vanish(state) {
    const { sigmund } = state.actors;
    if (!sigmund || state.vanished) return;
    state.vanished = true;
    stage.spotanim(sigmund, VANISH_SPOTANIM);
    Sounds.playAreaSoundAt(sigmund, new Sound(VANISH_SOUND, 1, 0, 1), VANISH_SOUND_RADIUS);
    sigmund.setNpcTransformationId(INVISIBLE_ID);
    stage.later(state, VANISHED_TICKS, () => stage.remove(state, "sigmund"));
  }

  // ---- untying Zanik ---------------------------------------------------------------------------------------

  function untie(player) {
    const state = stage.stateOf(player);
    if (state?.kind !== "railway") return false;
    if (state.phase === "fight") {
      stage.hit(player, Math.min(EARLY_UNTIE_DAMAGE, Math.max(0, player.getHitpoints() - 1)));
      say(state, UNTIE_EARLY_VARIANT);
      return true;
    }
    if (hooks.stage(player) < STAGE.RAILWAY || state.phase === "untying") return true;
    state.phase = "untying";
    stage.endTalk(state);
    vanish(state);
    const here = stage.at(player);
    if (stage.distance(here, UNTIE_TILE) === 0) cutRopes(state);
    else stage.walkPlayer(state, [UNTIE_TILE], () => cutRopes(state));
    return true;
  }

  /** The escape [3915-3935], counted from the first tug at the ropes. */
  function cutRopes(state) {
    const { player } = state;
    hooks.talks.end(player);
    player.getMovementQueue().reset().setBlockMovement(true);
    stage.face(player, ZANIK_TILE);
    stage.anim(player, UNTIE_ANIM);
    stage.sound(state, UNTIE_SOUND);
    stage.sound(state, TRAIN_COMING_SOUND);
    stage.later(state, 4, () => {
      const tied = state.scene.area.getTemplateObject?.(stage.Scenes.tileFor(state.scene, [...ZANIK_TILE, 0]), 10);
      if (tied?.getId() === TIED_ZANIK_LOC) api.core.ObjectManager.deregister(tied, true);
      stage.actor(state, "zanik", FREED_ZANIK_ID, [2542, 5513, 0], [2542, 5503]);
      stage.anim(state.actors.zanik, ZANIK_UP_ANIM);
    });
    stage.later(state, 7, () => {
      stage.walkPlayer(state, [CLEAR_TILE], () => player.getMovementQueue().setBlockMovement(true));
      stage.move(state, [2542, 5514, 350]);
      stage.look(state, [2542, 5511, 100], ZANIK_LOOK_RATES);
    });
    stage.later(state, 8, () => stage.walk(state.actors.zanik, [2542, 5511]));
    stage.later(state, 11, () => {
      stage.face(player, [2543, 5512]);
      stage.face(state.actors.zanik, [2542, 5512]);
      stage.anim(player, PLAYER_JUMP_ANIM);
      stage.anim(state.actors.zanik, ZANIK_JUMP_ANIM);
      stage.sound(state, TRAIN_SOUND);
      stage.overlay(state, TRAIN_OVERLAY);
    });
    stage.later(state, 17, () => stage.fade(state, true));
    stage.later(state, 20, () => opening(state));
  }

  // ---- the opening -----------------------------------------------------------------------------------------

  function opening(state) {
    const { player } = state;
    state.phase = "opening";
    stage.swap(state, { kind: "opening", ...STATION, at: [2483, 5527, 0], exit: STATION_TILE, music: MUSIC_DIG });
    stage.cutscene(state, true);
    const ready = hooks.talks.waitingForMap(player);
    stage.later(state, stage.MAP_TICKS, () => {
      stage.actor(state, "zanik", ZANIK_ID, [2483, 5529, 0], [2484, 5529]);
      stage.actor(state, "urTag", UR_TAG_ID, [2483, 5528, 0], [2484, 5528]);
      for (const [id, y] of CROWD) stage.loc(state, id, CROWD_X, y, { rotation: 1 });
      stage.face(player, [2484, 5527]);
    });
    stage.later(state, stage.MAP_TICKS + 1, () => {
      stage.fade(state, false);
      if (!ready()) return stage.leave(state, STATION_TILE);
      stage.move(state, [2483, 5516, 500]);
      stage.look(state, [2473, 5537, 300]);
      stage.look(state, [2487, 5537, 300], stage.DRIFT);
      player.getPacketSender().sendJingle?.(OPENING_JINGLE, OPENING_JINGLE_MS);
      stage.play(state, {
        npcId: UR_TAG_ID, variant: DEFEAT_VARIANT, heads: { "Ur-tag": UR_TAG_ID }, cast: {},
        select: (steps) => steps.slice(steps.findIndex((step) => step.type === "message" && step.text.includes(OPENING_MESSAGE))),
        cues: [
          { text: "It gives me great pleasure", move: [2477, 5530, 500], look: [2485, 5528, 300] },
          { text: "[player name], Zanik has told me", faces: "urTag", run: ({ actors }) => stage.face(actors.urTag, [2483, 5527]) },
        ],
        actions: {
          [openingMessageId()]: (current, event) => { event.box = { statement: true }; },
          jiiizC: (current, event) => {
            stage.endTalk(current);
            hooks.talks.stop(event, () => finish(current));
          },
        },
        // Something else has taken the chat: no reward, and Zanik can be untied again.
        lost: (current) => stage.leave(current, STATION_TILE),
      });
    });
  }

  function openingMessageId() {
    return loadTranscripts(api)[PAGE].variants[DEFEAT_VARIANT].find((step) => step.type === "message" && step.text.includes(OPENING_MESSAGE)).id;
  }

  /**
   * The scroll over a faded screen; the real station three ticks later, or once it is closed (t2104-2113, f46dc501 t2170-2181,
   * where it was closed by then), and the station's song after the view.
   */
  function finish(state) {
    const { player } = state;
    stage.endTalk(state);
    state.phase = "complete";
    stage.fade(state, true);
    hooks.complete(player);
    // The quest system opens the scroll a tick or more after the completion.
    let seen = false;
    let waited = 0;
    state.onTick = (current) => {
      waited++;
      if (player.getInterfaceId() === SCROLL_GROUP) {
        seen = true;
        return;
      }
      if (waited < (seen ? SCROLL_TICKS : SCROLL_WAIT)) return;
      stage.leaveFaded(current, STATION_TILE);
      stage.Scenes.later(player, stage.MAP_TICKS + STATION_SONG_TICKS, () => {
        api.emitCustomEvent("music:unlock-track", { player, trackId: MUSIC_STATION });
      });
    };
  }

  function climbOut(player) {
    const state = stage.stateOf(player);
    if (state?.kind !== "railway") return false;
    if (state.phase === "untying" || state.phase === "opening") return true;
    stage.anim(player, CLIMB_ANIM);
    stage.later(state, 1, () => stage.leave(state, CAVE_TILE));
    return true;
  }

  function onEnd(state) {
    state.actors = {};
  }

  api.onCustomEvent("combat:hit-queued", handleSwing);
  api.onNpcHitModify(handleHit);
  api.onNpcBeforeDeath(handleBeforeDeath);
  api.onCustomEvent("combat:damage-apply", handleDamage);

  return { descend, untie, climbOut };
};
