"use strict";

/**
 * Arrav's heart in the vault of Zemouregal's Base (The Curse of Arrav): Zemouregal catches the player at the pedestal, Arrav
 * fights them (Fight.CurseOfArrav), and Elias gets them out to the oasis. Each part plays in a copy of the vault.
 *
 * RSProx capture 20261225T122747-4522a0d (rev 243), ticks 11133-11841; every tick, tile, animation, sound and camera move
 * below is from it. The words are the transcript's, and a part starts on the line live starts it on.
 *
 * Whoever leaves the fight goes on with it at the vault's doors: "the rematch with Arrav starts immediately after entering
 * the doors to the grapple room" (Wiki), as does the ending for one who left between his fall and the oasis (Wiki: "If you
 * die at the same time you kill Arrav, you don't have to fight him again"). Teleports are allowed in the fight only.
 *
 * Ours: the kitchen, for the grave and for a logout in here. The Wiki has the grave "in the caves past the zombies", where the
 * insulated boots are not needed yet; no source shows its tile.
 */
const { createQuestScenes, holdSceneClicks } = require("../QuestScenes");
const { curePoisonAndVenom } = require("../../items/ConsumableEffects");

const PAGE = "The Curse of Arrav";
const TAKING = "heart-heist-taking-the-heart";
const ESCAPING = "heart-heist-escaping-and-finishing-up";
const STEP = { SPELL: "HxVnxr", ELIAS: "90R3JT", RESCUE: "On2cZY", DEPARTS: "XAUrht" };

const EXIT = [3609, 4600, 0]; // the kitchen
const OASIS = { landing: [3505, 3038, 0], elias: [3505, 3037], npc: 14123 };
const VAULT = { sourceChunk: [448, 566], bounds: [[3621, 3641, 4578, 4587, 0]] };
const NPC = { ZEMOUREGAL: 14127, SHARATHTEERK: 14128, ARRAV: 14130, ARRAV_HURT: 14131, ELIAS: 12611 };
/** Whose head each line has in the vault. */
const HEADS = { Zemouregal: NPC.ZEMOUREGAL, Sharathteerk: NPC.SHARATHTEERK, Arrav: NPC.ARRAV_HURT, "Elias White": NPC.ELIAS };
const PEDESTAL = { withHeart: 55777, empty: 50540, x: 3638, y: 4582 };
/** What keeps the player from the way out while Zemouregal and Sharathteerk stand in it. */
const BLOCKER = 47348;
const MUSIC = 779; // undead army
const JINGLE = 304;
const VARBIT = { ELIAS_VIS: 9658, FOV_CLAMP: 4606, DRAW_DISTANCE: 18141, ROOFTOPS: 17775 };
const ELIAS_GONE = 7;
const FORCE_ANGLE = [143, 270, 512]; // cam_forceangle
const SEQ = { SPELL: 10739, ARRAV_FALLS: 10394, ELIAS_IN: 715, TAKE: 9401, ELIAS_CAST: 1818, TELEPORT: 1816 };
const SOUND = { SPELL_FAILS: 191, ARRAV_FALLS: 512, ELIAS_IN: 201, TAKE: 2582, HEART: 7808, ELIAS_CAST: 199, TELEPORT: 200 };
const GFX = { ELIAS_IN: 504, ELIAS_CAST: 343, TELEPORT: 342 };
/** Elias' chains: [npc, animation, spotanim]. */
const BIND = [["zemouregal", 11777, 3025], ["sharathteerk", 11802, 3023], ["elias", 11792, 3022]];

module.exports = function registerHeart(api, heist) {
  const { Animation, Graphic, Location, PrayerHandler } = api.core;
  const { startTranscript } = require("../QuestRuntime");
  const Scenes = createQuestScenes(api, { onEnd: sceneEnded, recoveryAttribute: "curse-of-arrav:vault-exit" });
  const fights = require("./Fight.CurseOfArrav")(api);
  /** player -> { scene, cast, fight, talking, done } from the first fade to the oasis. */
  const playing = new Map();
  /** Players Elias is leaving at the oasis, for the few ticks of the last fade. */
  const parting = new Set();

  // ------------------------------------------------------------------ helpers

  const inCutscene = (player) => parting.has(player) || (playing.has(player) && !playing.get(player).fight);
  const sound = (player, id, delay = 0) => player.getPacketSender().sendSoundEffect(id, 1, delay, 255);
  const animate = (mobile, id) => mobile.performAnimation(new Animation(id));

  /** Runs `callback` `ticks` from now, as long as `state` still plays. */
  function at(player, state, ticks, callback) {
    Scenes.later(state.scene ?? player, ticks, () => { if (playing.get(player) === state) callback(); });
  }

  function cinematic(player, on) {
    Scenes.controls(player, on, true);
    player.getPacketSender().sendVarbit(VARBIT.FOV_CLAMP, on ? 3 : 0).sendVarbit(VARBIT.DRAW_DISTANCE, on ? 1 : 0).sendVarbit(VARBIT.ROOFTOPS, on ? 1 : 0);
  }

  function closeChat(player) {
    const sender = player.getPacketSender(), open = sender.getChatboxGroupId();
    if (open >= 0) sender.closeInterface(open);
    player.getDialogueManager().reset();
  }

  /** The steps `select` picks from `variant`; `then` runs as the last of them is continued. */
  function talk(player, state, variant, select, then) {
    startTranscript(api, player, NPC.ZEMOUREGAL, PAGE, variant, (steps) => {
      const part = select(steps);
      state.talking = { last: part.at(-1), then };
      return part;
    });
  }
  /** The ending's steps after `from` and before `to`. */
  const escapeLines = (from, to) => (steps) => steps.slice(steps.findIndex((step) => step.id === from) + 1, steps.findIndex((step) => step.id === to));

  function handleLine(request) {
    const { player, step, playing: played } = request;
    const state = playing.get(player);
    if (!state?.talking || played?.page !== PAGE) return;
    request.speakerId = HEADS[step.speaker] ?? request.speakerId;
    if (step !== state.talking.last) return;
    const { then } = state.talking;
    request.after = () => {
      if (playing.get(player) !== state) return;
      state.talking = null;
      Scenes.hold(player);
      then();
    };
  }

  /** Dark, held and with an empty box from this tick on. */
  function blackOut(player) {
    player.getMovementQueue().reset().setBlockMovement(true);
    Scenes.hold(player);
    Scenes.fade(player, true);
  }

  function begin(player) {
    const state = { scene: null, cast: {}, fight: null, talking: null, done: false };
    playing.set(player, state);
    blackOut(player);
    return state;
  }

  /** A new copy of the vault with `actors` ({ name: [id, x, y, faceX, faceY] }) in it. */
  function setScene(player, state, name, place, actors) {
    const instance = { sourceChunk: VAULT.sourceChunk };
    if (state.scene) Scenes.swap(state.scene, instance, place);
    else state.scene = Scenes.open(player, name, VAULT.bounds, { musicTrack: MUSIC, multi: true }, { instance, at: place, exit: EXIT });
    state.cast = {};
    for (const [key, [id, x, y, ...facing]] of Object.entries(actors)) state.cast[key] = Scenes.actor(state.scene, id, [x, y, 0], facing);
  }

  function cutscene(player, state, place, actors) {
    PrayerHandler.deactivatePrayers(player);
    setScene(player, state, "vault", place, actors);
    cinematic(player, true);
    Scenes.loc(state.scene, { id: PEDESTAL.withHeart, x: PEDESTAL.x, y: PEDESTAL.y }, 0);
  }

  /** Lets the player walk to `target`, running where the capture has them run, and holds them again `ticks` later. */
  function walkTo(player, state, target, ticks, run) {
    const queue = player.getMovementQueue(), running = player.isRunningReturn();
    player.setRunning(run);
    queue.setBlockMovement(false);
    Scenes.walk(player, target);
    at(player, state, ticks, () => {
      queue.reset().setBlockMovement(true);
      player.setRunning(running);
    });
  }

  // ------------------------------------------------------------------ caught at the pedestal (11133-11157)

  function capture(player) {
    const state = begin(player);
    at(player, state, 2, () => {
      cutscene(player, state, [3637, 4582, 0], {
        zemouregal: [NPC.ZEMOUREGAL, 3622, 4582, 3642, 4582],
        arrav: [NPC.ARRAV, 3627, 4580, 3647, 4584],
        sharathteerk: [NPC.SHARATHTEERK, 3627, 4584, 3647, 4581],
      });
      Scenes.face(player, [3641, 4583]);
      at(player, state, 1, () => Scenes.camera(player, [3628, 4581, 600], [3641, 4583, 400]));
      at(player, state, 2, () => {
        player.getPacketSender().sendJingle(JINGLE);
        Scenes.fade(player, false);
      });
      at(player, state, 5, () => {
        Scenes.face(player, [3634, 4582]);
        talk(player, state, TAKING, (steps) => steps.slice(0, 1), () => zemouregalComesCloser(player, state));
      });
    });
  }

  /** After "Well, look what we have here...". */
  function zemouregalComesCloser(player, state) {
    const arcCentre = Scenes.tileFor(player, [3633, 4578, 0]), arcEnd = Scenes.tileFor(player, [3638, 4581, 0]);
    const look = Scenes.tileFor(player, [3615, 4583, 0]);
    player.getPacketSender()
      .sendCameraMoveArc(arcCentre.getX(), arcCentre.getY(), arcEnd.getX(), arcEnd.getY(), 600, 300, "ease_out_sine", true)
      .sendCameraRotateToCoordinate(look.getX(), look.getY(), 400, 300, "ease_out_sine");
    at(player, state, 4, () => Scenes.walk(state.cast.zemouregal, [3626, 4582, 0]));
    at(player, state, 8, () => walkTo(player, state, [3636, 4582, 0], 1, false));
    at(player, state, 10, () => talk(player, state, TAKING, (steps) => steps.slice(1), () => {
      heist.caught(player);
      Scenes.fade(player, true);
      at(player, state, 2, () => enterFight(player, state));
    }));
  }

  // ------------------------------------------------------------------ the fight (11159-11766)

  function rematch(player) {
    const state = begin(player);
    at(player, state, 2, () => enterFight(player, state));
  }

  function enterFight(player, state) {
    if (player.getHitpoints() <= 0) return void abandon(player);
    setScene(player, state, "vault", [3636, 4582, 0], {
      zemouregal: [NPC.ZEMOUREGAL, 3626, 4582, 3646, 4582],
      arrav: [fights.NPC.ARRAV, 3629, 4582, 3639, 4582],
      sharathteerk: [NPC.SHARATHTEERK, 3627, 4584, 3647, 4581],
    });
    Object.assign(state.scene.rules, { canTeleport: () => null });
    for (const [x, y] of [[3626, 4582], [3627, 4584]]) Scenes.loc(state.scene, { id: BLOCKER, x, y }, 0);
    cinematic(player, false);
    player.getMovementQueue().setBlockMovement(true);
    Scenes.face(player, [3626, 4582]);
    player.getPacketSender().sendCameraReset().sendClientScript(...FORCE_ANGLE);
    at(player, state, 2, () => {
      player.getMovementQueue().setBlockMovement(false);
      closeChat(player);
      Scenes.fade(player, false);
      state.fight = fights.start(Scenes, state.scene, state.cast.arrav, () => arravFalls(player, state));
    });
  }

  /** The tick after his last hitpoint (11764). */
  function arravFalls(player, state) {
    animate(state.cast.arrav, SEQ.ARRAV_FALLS);
    sound(player, SOUND.ARRAV_FALLS);
    at(player, state, 1, () => state.fight.zombiesFall());
    at(player, state, 2, () => {
      heist.beaten(player);
      state.fight.stop();
      if (player.getHitpoints() <= 0) return; // the death ends the scene
      state.fight = null;
      delete state.scene.rules.canTeleport;
      blackOut(player);
      at(player, state, 2, () => escape(player, state));
    });
  }

  // ------------------------------------------------------------------ Elias (11768-11811)

  function finale(player) {
    const state = begin(player);
    at(player, state, 2, () => escape(player, state));
  }

  function escape(player, state) {
    if (player.getHitpoints() <= 0) return void abandon(player);
    cutscene(player, state, [3634, 4583, 0], {
      arrav: [NPC.ARRAV_HURT, 3631, 4582, 3635, 4582],
      zemouregal: [NPC.ZEMOUREGAL, 3626, 4582, 3646, 4582],
      sharathteerk: [NPC.SHARATHTEERK, 3627, 4584, 3647, 4577],
    });
    Scenes.face(player, [3626, 4581]);
    at(player, state, 1, () => Scenes.camera(player, [3639, 4580, 510], [3625, 4583, 400]));
    at(player, state, 2, () => Scenes.fade(player, false));
    at(player, state, 4, () => talk(player, state, ESCAPING, escapeLines(null, STEP.SPELL), () => spellFails(player, state)));
  }

  function spellFails(player, state) {
    animate(state.cast.sharathteerk, SEQ.SPELL);
    for (const delay of [30, 60]) sound(player, SOUND.SPELL_FAILS, delay);
    at(player, state, 3, () => talk(player, state, ESCAPING, escapeLines(STEP.SPELL, STEP.ELIAS), () => eliasArrives(player, state)));
  }

  function eliasArrives(player, state) {
    const elias = state.cast.elias = Scenes.actor(state.scene, NPC.ELIAS, [3630, 4581, 0], [3626, 4584]);
    elias.performGraphic(new Graphic(GFX.ELIAS_IN));
    animate(elias, SEQ.ELIAS_IN);
    sound(player, SOUND.ELIAS_IN);
    Scenes.face(state.cast.zemouregal, [3630, 4581]);
    Scenes.face(state.cast.sharathteerk, [3630, 4582]);
    at(player, state, 1, () => talk(player, state, ESCAPING, escapeLines(STEP.ELIAS, STEP.RESCUE), () => grabHeart(player, state)));
  }

  function grabHeart(player, state) {
    const { cast } = state, sender = player.getPacketSender();
    for (const [name, seq, graphic] of BIND) {
      animate(cast[name], seq);
      cast[name].performGraphic(new Graphic(graphic));
    }
    at(player, state, 5, () => {
      const centre = Scenes.tileFor(player, [3638, 4579, 0]), end = Scenes.tileFor(player, [3636, 4578, 0]);
      sender.sendCameraMoveArc(centre.getX(), centre.getY(), end.getX(), end.getY(), 510, 150, "ease_in_out_sine", true)
        .sendCameraRotateBy(63, -528, 150, "ease_in_out_sine");
    });
    at(player, state, 6, () => walkTo(player, state, [3637, 4583, 0], 2, true));
    at(player, state, 8, () => Scenes.face(player, [3639, 4582]));
    at(player, state, 9, () => Scenes.walk(cast.elias, [3633, 4581, 0]));
    at(player, state, 10, () => animate(player, SEQ.TAKE));
    at(player, state, 11, () => {
      Scenes.loc(state.scene, { id: PEDESTAL.empty, x: PEDESTAL.x, y: PEDESTAL.y }, 0);
      sound(player, SOUND.TAKE);
      sound(player, SOUND.HEART);
    });
    at(player, state, 12, () => {
      Scenes.face(player, [3634, 4583]);
      Scenes.walk(cast.elias, [3635, 4583, 0]);
      sender.sendCameraRotateBy(0, 86, 90, "ease_out_sine");
    });
    at(player, state, 14, () => Scenes.face(cast.elias, [3639, 4583]));
    at(player, state, 15, () => {
      cast.elias.performGraphic(new Graphic(GFX.ELIAS_CAST));
      animate(cast.elias, SEQ.ELIAS_CAST);
      sound(player, SOUND.ELIAS_CAST);
    });
    at(player, state, 17, () => {
      for (const mobile of [player, cast.elias]) {
        mobile.performGraphic(Graphic.atHeight(GFX.TELEPORT, 92));
        animate(mobile, SEQ.TELEPORT);
      }
      sound(player, SOUND.TELEPORT);
    });
    at(player, state, 20, () => {
      heist.rescued(player);
      state.scene.exit = OASIS.landing; // a logout from here on is saved with Elias
      Scenes.removeActor(state.scene, cast.elias);
      Scenes.fade(player, true);
    });
    at(player, state, 22, () => toOasis(player, state));
  }

  /** Wiki: "The player is healed and cured of venom when Arrav is defeated and the subsequent cutscene finishes." */
  function toOasis(player, state) {
    state.done = true;
    Scenes.end(player, false, { release: false });
    player.moveTo(new Location(...OASIS.landing));
    cinematic(player, false);
    player.getPacketSender().sendCameraReset();
    player.setHitpoints(Math.max(player.getHitpoints(), player.getSkillManager().getMaxLevel(api.core.Skill.HITPOINTS)));
    curePoisonAndVenom(player);
    Scenes.face(player, [OASIS.elias[0], OASIS.elias[1] - 9]);
    Scenes.later(player, 2, () => Scenes.fade(player, false));
    Scenes.later(player, 4, () => talkAtOasis(player));
  }

  // ------------------------------------------------------------------ the oasis (11817-11841)

  /** From the first line after the teleport on, now or when the player comes back to him. */
  function talkAtOasis(player, npc = null) {
    Scenes.face(player, OASIS.elias);
    return startTranscript(api, player, OASIS.npc, PAGE, ESCAPING, (steps) => steps.slice(steps.findIndex((step) => step.id === STEP.RESCUE) + 1), npc);
  }

  /** "Elias departs.": he is gone when the screen comes back. */
  function eliasDeparts(message) {
    const { player, stepId } = message;
    if (stepId !== STEP.DEPARTS) return;
    message.handled = true;
    message.box = { statement: true, holdTicks: 6, advance: true };
    parting.add(player);
    Scenes.fade(player, true);
    Scenes.later(player, 3, () => player.getPacketSender().sendVarbit(VARBIT.ELIAS_VIS, ELIAS_GONE));
    Scenes.later(player, 4, () => Scenes.fade(player, false));
    Scenes.later(player, 6, () => parting.delete(player));
  }

  // ------------------------------------------------------------------ ways out

  /** Dead behind the black screen before a copy opened. */
  function abandon(player) {
    const state = playing.get(player);
    if (state?.scene) return; // the death itself ends the scene
    playing.delete(player);
    closeChat(player);
    player.getMovementQueue().setBlockMovement(false);
    Scenes.fade(player, false);
  }

  /** The copy went before the oasis: a teleport or a death in the fight, or a logout anywhere. */
  function sceneEnded(player, scene, logout) {
    const state = playing.get(player);
    if (state?.scene !== scene) return;
    playing.delete(player);
    Scenes.cancel(player);
    if (state.done) return;
    const { fight } = state;
    if (fight) {
      fight.stop();
      if (fight.beaten) heist.beaten(player);
      return;
    }
    if (logout) return;
    closeChat(player);
    cinematic(player, false);
    Scenes.fade(player, false);
  }

  function loggedOut({ player }) {
    parting.delete(player);
    if (playing.get(player)?.scene) return; // its area's logout ends it
    playing.delete(player);
    Scenes.cancel(player);
  }

  api.onCustomEvent("npc-dialogue:line", handleLine);
  api.onCustomEvent("npc-dialogue:action", eliasDeparts);
  api.onPlayerLogout(loggedOut);
  holdSceneClicks(api, inCutscene, (player) => { if (!playing.get(player)?.scene) abandon(player); });

  /** The pedestal, or the vault's doors once Zemouregal knows: whatever comes next for the player. */
  function play(player) {
    if (playing.has(player)) return;
    const part = { capture, fight: rematch, finale }[heist.heartPart(player)];
    part?.(player);
  }

  return { play, talkAtOasis, isPlaying: (player) => playing.has(player) };
};

module.exports._test = { EXIT, OASIS, NPC, VAULT };
