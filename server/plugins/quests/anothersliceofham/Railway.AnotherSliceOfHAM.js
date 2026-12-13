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
const MUSIC_STATION = 275; // Slice of Station
const OPENING_JINGLE = 78;
const SCROLL_GROUP = 153; // questscroll
const SCROLL_WAIT = 5; // ticks before leaving anyway, should no scroll open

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
 * metSigmund(player), setMetSigmund(player), complete(player).
 */
module.exports = function createSliceRailway(api, stage, hooks) {
  const { CombatType } = api.core;
  const { loadTranscripts } = require("../QuestRuntime");
  const { STAGE } = hooks;
  const PAGE = "Another Slice of H.A.M.";
  const TRACK_HEADS = { Sigmund: SIGMUND_ID, Zanik: TIED_ZANIK_HEAD };

  /** Onto the tracks: the speech the first time, the fight after it, or Zanik alone once Sigmund is beaten. */
  function descend(player) {
    const beaten = hooks.stage(player) >= STAGE.RAILWAY;
    const fresh = !beaten && !hooks.metSigmund(player);
    const state = stage.open(player, {
      kind: "railway", ...TRACKS, bounds: BOUNDS, at: fresh ? LADDER_TOP : LADDER_FOOT, exit: CAVE_TILE, music: MUSIC_TRACKS, canAttack, onEnd,
    });
    if (!beaten) stage.actor(state, "sigmund", SIGMUND_ID, SIGMUND_TILE, [2542, 5513]);
    if (!fresh) {
      stage.Scenes.fade(player, false);
      if (!beaten) startFight(state);
      return state;
    }
    stage.cutscene(state, true);
    stage.face(player, [2542, 5511]);
    stage.later(state, 1, () => {
      stage.Scenes.fade(player, false);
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
    stage.later(state, 2, () => {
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

  /** Each swing at Sigmund: he prays against it, unless it is the mace's special landing. */
  function handleHit({ npc, hit }) {
    const state = fightOf(npc);
    if (!state) return;
    const { player } = state;
    if (hooks.prayerBroken(player)) return;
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
    // A tick later: the chat is not opened from inside the hit pipeline.
    stage.later(state, 1, () => say(state, SPECIAL_VARIANT));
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
    const { player } = state;
    const { sigmund } = state.actors;
    sigmund.getCombat().reset();
    sigmund.setScriptedMovement(true);
    player.getCombat().reset();
    stage.later(state, 1, () => {
      hooks.setStage(player, STAGE.RAILWAY);
      stage.shake(state, SHAKE_AXIS, SHAKE.defeat);
      const done = (current) => {
        vanish(current);
        stage.endTalk(current);
      };
      say(state, DEFEAT_VARIANT, (steps) => steps.slice(0, steps.findIndex((step) => step.id === UNTIE_ACTION)), {
        cast: { Sigmund: "sigmund" }, lost: done,
        cues: [{ text: "Bah! You win again", after: vanish }, { text: "Quick,", after: (current) => stage.endTalk(current) }],
      });
    });
  }

  function vanish(state) {
    const { sigmund } = state.actors;
    if (!sigmund) return;
    stage.spotanim(sigmund, VANISH_SPOTANIM);
    sigmund.setNpcTransformationId(INVISIBLE_ID);
    stage.later(state, 3, () => stage.remove(state, "sigmund"));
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
    player.getPacketSender().sendInterfaceRemoval();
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
    stage.later(state, 17, () => stage.Scenes.fade(player, true));
    stage.later(state, 20, () => opening(state));
  }

  // ---- the opening -----------------------------------------------------------------------------------------

  function opening(state) {
    const { player } = state;
    state.phase = "opening";
    stage.swap(state, { kind: "opening", ...STATION, at: [2483, 5527, 0], exit: STATION_TILE, music: MUSIC_STATION });
    stage.cutscene(state, true);
    stage.actor(state, "zanik", ZANIK_ID, [2483, 5529, 0], [2484, 5529]);
    stage.actor(state, "urTag", UR_TAG_ID, [2483, 5528, 0], [2484, 5528]);
    for (const [id, y] of CROWD) stage.loc(state, id, CROWD_X, y, { rotation: 1 });
    stage.face(player, [2484, 5527]);
    stage.later(state, 2, () => {
      stage.Scenes.fade(player, false);
      stage.move(state, [2483, 5516, 500]);
      stage.look(state, [2473, 5537, 300]);
      stage.look(state, [2487, 5537, 300], stage.DRIFT);
      player.getPacketSender().sendJingle?.(OPENING_JINGLE);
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
            event.handled = true;
            event.end = true;
            finish(current);
          },
        },
        lost: finish,
      });
    });
  }

  function openingMessageId() {
    return loadTranscripts(api)[PAGE].variants[DEFEAT_VARIANT].find((step) => step.type === "message" && step.text.includes(OPENING_MESSAGE)).id;
  }

  /** The scroll over a faded screen; the real station once it is closed [3979-3986]. */
  function finish(state) {
    const { player } = state;
    stage.endTalk(state);
    state.phase = "complete";
    stage.Scenes.fade(player, true);
    hooks.complete(player);
    // The quest system opens the scroll a tick or more after the completion.
    let seen = false;
    let waited = 0;
    state.onTick = (current) => {
      if (current.leaving) return;
      if (player.getInterfaceId() === SCROLL_GROUP) {
        seen = true;
        return;
      }
      if (!seen && ++waited < SCROLL_WAIT) return;
      current.leaving = true;
      stage.later(current, 1, () => {
        stage.leave(current, STATION_TILE);
        player.getMovementQueue().setBlockMovement(true);
        api.emitCustomEvent("music:unlock-track", { player, trackId: MUSIC_STATION });
        stage.Scenes.later(player, 2, () => {
          player.getMovementQueue().setBlockMovement(false);
          stage.Scenes.fade(player, false);
        });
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

  api.onNpcHitModify(handleHit);
  api.onNpcBeforeDeath(handleBeforeDeath);
  api.onCustomEvent("combat:damage-apply", handleDamage);

  return { descend, untie, climbOut };
};
