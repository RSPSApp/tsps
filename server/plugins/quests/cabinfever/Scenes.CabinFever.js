/**
 * Cabin Fever's end cutscene, as live plays it (the user's RSProx capture `CabinFever`, rev 242.1,
 * a whole run; ticks below are that recording's, counted from the third hull hole, 2124):
 *
 * - 0 and 3: Bill's two lines on the deck, held (no "Click here to continue"); the player is held.
 * - 6: the screen fades out. 9: the cutscene starts (cutscene_status, minimap off, NPC/loc/obj ops
 *   hidden, fov_clamp, draw_distance_max_override, the area-sound overrides, the side tabs closed)
 *   in a copy of The Other Inn (5 x 5 chunks from 3656,2976) with the player on 3665,2980.
 * - 12: Bill (4012, fever_cutscene_teach) on 3665,2982 and Mama (4021) on 3663,2982 face each other,
 *   the player faces Bill, and the camera sits at 3664,2979 (height 290) looking at 3664,2983
 *   (height 160), rates 232/232. 16: the fade back in.
 * - 19-169: the transcript's 23 inn lines, each held and spoken overhead in parts three ticks apart.
 *   58: the camera moves to 3668,2983 (310; rates 12/1) looking at 3664,2980 (20; rates 17/1).
 *   62-65: Mama walks four tiles south and faces west (66); Bill faces the player (67).
 *   100: "Here, have this book." hands over the Book o' Piracy (fever_given_book 1763 = 1).
 * - 175: fade out. 178: back on the real map at 3665,2980, facing west, the camera reset.
 *   183: the cutscene ends (tabs back, fade in). 186: the quest completes (varp 655 = 140 at 2310).
 *
 * The words are the transcript's ("Cabin Fever", end-of-quest-cutscene); the chathead animations
 * and the overhead split are the capture's.
 */
const { createQuestScenes } = require("../QuestScenes");
const { loadTranscripts } = require("../QuestRuntime");
const CameraShake = require("../../interface/CameraShake.plugin");

const PAGE = "Cabin Fever";
const VARIANT = "end-of-quest-cutscene";
const SCENE = "cabin-fever:end";
const EXIT_ATTRIBUTE = "cabin-fever:scene-exit";

const BILL_SHIP_HEAD = 4014; // fever_quest_ship_teach
const BILL_CUTSCENE = 4012; // fever_cutscene_teach
const MAMA_CUTSCENE = 4021; // fever_cutscene_mama_la_fiette

const INN = {
  sourceChunk: [3656 >> 3, 2976 >> 3],
  size: 5,
  bounds: [[3656, 3695, 2976, 3015, 0]],
  at: [3665, 2980, 0],
  exit: [3665, 2980, 0],
  bill: [3665, 2982, 0],
  mama: [3663, 2982, 0],
  mamaTo: [3663, 2978, 0],
  mamaFaces: [3662, 2978],
  camera: { move: [3664, 2979, 290], look: [3664, 2983, 160], rates: { rate: 232, rate2: 232 } },
  pan: {
    move: [3668, 2983, 310], moveRates: { rate: 12, rate2: 1 },
    look: [3664, 2980, 20], lookRates: { rate: 17, rate2: 1 },
  },
};

/**
 * One row per transcript line, in order: the tick it shows, its chathead animation and how many
 * words of the transcript's text (split on spaces, before the player's name is put in) each
 * overhead part takes. The deck's two lines have no overhead.
 */
const LINES = [
  { t: 0, anim: 567 },
  { t: 3, anim: 567 },
  { t: 19, anim: 573, say: [5, 4, 3] },
  { t: 28, anim: 611, say: [5, 4] },
  { t: 34, anim: 591, say: [5, 4, 3, 1] },
  { t: 46, anim: 611, say: [6, 3] },
  { t: 52, anim: 592, say: [6] },
  { t: 55, anim: 588, say: [4] },
  { t: 61, anim: 605, say: [5] },
  { t: 64, anim: 588, say: [2] },
  { t: 67, anim: 589, say: [7, 1] },
  { t: 73, anim: 567, say: [1] },
  { t: 76, anim: 616, say: [5, 4, 5] },
  { t: 85, anim: 615, say: [3, 4] },
  { t: 91, anim: 594, say: [4, 5, 1] },
  { t: 100, anim: 590, say: [5, 6, 1] },
  { t: 109, anim: 593, say: [7, 3] },
  { t: 115, anim: 555, say: [8, 6] },
  { t: 121, anim: 593, say: [6, 1] },
  { t: 127, anim: 590, say: [6, 6, 4] },
  { t: 136, anim: 590, say: [4, 4, 3] },
  { t: 145, anim: 568, say: [4, 4] },
  { t: 151, anim: 569, say: [6, 6, 2] },
  { t: 160, anim: 569, say: [6, 5, 3] },
  { t: 169, anim: 568, say: [7, 6] },
];
const SAY_GAP = 3;

const T = {
  fadeOut: 6, open: 9, actors: 12, fadeIn: 16, pan: 58, mamaWalks: 62, mamaFaces: 66, billFaces: 67,
  book: 100, fadeOutEnd: 175, back: 178, release: 183, complete: 186,
};

/**
 * The encounter at sea after "Let's go Cap'n!" (recording 930052, rev 242.1, ticks 602-765; ticks
 * below count from 602, the continue on "Let's go Cap'n!", when varp 655 goes to 30):
 *
 * - 2: the screen fades out and fever_cannon (1741) = 1. 5: the cutscene starts (as the end
 *   scene's) in a copy of the Adventurous' hold (5 x 5 chunks from 1808,4816) with the player on
 *   1815,4833,0.
 * - 8: Bill (4012) on 1815,4831 faces the player, who faces him; three hull locs (11250, rotation
 *   2) on 1816,4830/4832/4834; the camera at 1812,4832 (310) looks at 1817,4832 (20), rates
 *   232/232, and shakes (axis 1, amplitude 4, rate 4). 12: the fade back in.
 * - 15-145: the transcript's 18 lines, each held and spoken overhead in parts three ticks apart.
 *   21, 59 and 115: a shot hits (both play 425, map anim 547 at height 5 and cf_cannonhit 1425 on
 *   1816,4832 / 4830 / 4834, each hull loc turning into the leak 11317). 120: the middle leak
 *   becomes the hole loc 11222.
 * - 153: fade out. 156: back on the real map at 1815,4833,0 (the hold), facing south, the camera
 *   reset. 160: the cutscene ends (tabs back, fade in) on "Now to take care of that cannon!",
 *   which the player clicks on.
 */
const ENCOUNTER = {
  scene: "cabin-fever:encounter",
  variant: "cutscene-on-the-ship",
  sourceChunk: [1808 >> 3, 4816 >> 3],
  size: 5,
  bounds: [[1808, 1847, 4816, 4855, 0]],
  at: [1815, 4833, 0],
  exit: [1815, 4833, 0],
  exitFaces: [1815, 4832],
  bill: [1815, 4831, 0],
  hull: 11250, // fever_cutscene_shiphull
  leak: 11317, // toms_fever_shiphull_leak
  hole: 11222, // fever_multi_hole_2
  hullTiles: [[1816, 4832], [1816, 4834], [1816, 4830]],
  camera: { move: [1812, 4832, 310], look: [1817, 4832, 20], rates: { rate: 232, rate2: 232 } },
  shake: [1, 0, 4, 4],
  /** [tick, tile]: the three shots. */
  shots: [[21, [1816, 4832]], [59, [1816, 4830]], [115, [1816, 4834]]],
  holeAt: [120, [1816, 4832]],
  defend: 425, // human_unarmed_def
  explosion: 547, // fever_explosion
  explosionHeight: 5,
  cannonHit: 1425, // cf_cannonhit
};

/** The encounter's lines as LINES above; the last is the clickable one back on the real map. */
const ENCOUNTER_LINES = [
  { t: 15, anim: 589, say: [5, 3] },
  { t: 24, anim: 554, say: [4] },
  { t: 27, anim: 591, say: [4, 6, 6, 5, 5] },
  { t: 42, anim: 554, say: [5] },
  { t: 45, anim: 617, say: [5, 4, 5, 2] },
  { t: 62, anim: 616, say: [6, 6, 2] },
  { t: 71, anim: 554, say: [1] },
  { t: 74, anim: 591, say: [6, 6, 5, 7, 6, 3] },
  { t: 92, anim: 591, say: [6, 5, 5, 5] },
  { t: 104, anim: 589, say: [5, 2] },
  { t: 110, anim: 588, say: [3] },
  { t: 115, anim: 554, say: [5] },
  { t: 118, anim: 589, say: [5, 2] },
  { t: 124, anim: 590, say: [5, 5, 4] },
  { t: 133, anim: 567, say: [6] },
  { t: 136, anim: 614, say: [3] },
  { t: 139, anim: 615, say: [7, 2] },
  { t: 145, anim: 589, say: [7, 1] },
  { t: 160, anim: 567 },
];

const ET = { fadeOut: 2, open: 5, actors: 8, fadeIn: 12, fadeOutEnd: 153, back: 156, release: 160 };

/** Set with cutscene_status for the scene and cleared with it (capture ticks 2133, 2307). */
const SCENE_VARBITS = [["fov_clamp", 1], ["draw_distance_max_override", 1]];
const SCENE_VARPS = [["option_areasounds_override", 56], ["areasounds_override", 1]];

module.exports = function createCabinFeverScenes(api, { onBook, onFinished } = {}) {
  const { ActionDialogue, DialogueChainBuilder, NpcDialogue, PlayerDialogue } = api.core;
  const { formatPlayerText } = require("../../npcs/NpcDialogues.plugin.js");
  const Scenes = createQuestScenes(api, { onEnd: sceneEnded, recoveryAttribute: EXIT_ATTRIBUTE });
  /** Players between the third hole and the quest's completion. */
  const playing = new WeakSet();
  /** Players the scene itself is putting back on the real map (tick 178). */
  const leaving = new WeakSet();

  function lines() {
    const steps = loadTranscripts(api)?.[PAGE]?.variants?.[VARIANT];
    if (!Array.isArray(steps)) throw new Error(`${PAGE}: no "${VARIANT}" transcript`);
    const spoken = steps.filter((step) => step.type === "line" || typeof step.player === "string");
    if (spoken.length !== LINES.length) {
      throw new Error(`${PAGE}: "${VARIANT}" has ${spoken.length} lines, the capture ${LINES.length}`);
    }
    return spoken.map((step, index) => ({
      ...LINES[index],
      player: typeof step.player === "string",
      speaker: step.speaker,
      text: step.player ?? step.text,
    }));
  }

  function headOf(line, index) {
    if (index < 2) return BILL_SHIP_HEAD;
    return line.speaker === "Mama" ? MAMA_CUTSCENE : BILL_CUTSCENE;
  }

  /** A held chathead line: nothing to click, the next one replaces it. */
  function showLine(player, line, index) {
    const text = formatPlayerText(line.text, player);
    const entry = line.player
      ? new PlayerDialogue(0, text, line.anim)
      : new NpcDialogue(0, headOf(line, index), text, line.speaker, line.anim);
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
      new ActionDialogue(0, { execute: () => entry.sendHeld(player) }, true)
    ));
  }

  /** The line's overhead parts, as the capture splits them. */
  function sayParts(text, words) {
    const all = String(text).split(" ");
    let start = 0;
    return words.map((count) => {
      const part = all.slice(start, start + count).join(" ");
      start += count;
      return part;
    });
  }

  function sendSceneVars(player, on) {
    const sender = player.getPacketSender();
    const cache = api.core.CacheDefinitions;
    for (const [name, value] of SCENE_VARBITS) sender.sendVarbit(cache.getVarbitId(name), on ? value : 0);
    for (const [name, value] of SCENE_VARPS) sender.sendConfig(cache.getVarpId(name), on ? value : 0);
  }

  /** Plays the scene from the third hull hole; false while it already plays. */
  function playEnd(player) {
    if (playing.has(player)) return false;
    const all = lines();
    playing.add(player);
    // Held on the deck (busy from the shot, 2123); the minimap and the cutscene wait for the inn.
    player.getMovementQueue().reset().setBlockMovement(true);
    showLine(player, all[0], 0);
    Scenes.later(player, all[1].t, () => showLine(player, all[1], 1));
    Scenes.later(player, T.fadeOut, () => Scenes.fade(player, true));
    Scenes.later(player, T.open, () => openInn(player, all));
    return true;
  }

  function openInn(player, all) {
    player.getPacketSender().sendInterfaceRemoval();
    const scene = Scenes.open(player, SCENE, INN.bounds, {}, {
      instance: { sourceChunk: INN.sourceChunk, size: INN.size }, at: INN.at, exit: INN.exit,
    });
    Scenes.controls(player, true, true);
    sendSceneVars(player, true);
    Scenes.hideTabs(player);
    const at = (t, action) => Scenes.later(scene, t - T.open, action);
    const cast = {};
    at(T.actors, () => {
      cast.bill = Scenes.actor(scene, BILL_CUTSCENE, INN.bill, INN.mama);
      cast.mama = Scenes.actor(scene, MAMA_CUTSCENE, INN.mama, INN.bill);
      Scenes.face(player, INN.bill);
      Scenes.camera(player, INN.camera.move, INN.camera.look, INN.camera.rates);
    });
    at(T.fadeIn, () => Scenes.fade(player, false));
    all.forEach((line, index) => {
      if (index < 2) return;
      at(line.t, () => showLine(player, line, index));
      sayParts(line.text, line.say).forEach((part, n) => at(line.t + n * SAY_GAP, () => {
        const speaker = line.player ? player : line.speaker === "Mama" ? cast.mama : cast.bill;
        speaker?.forceChat?.(formatPlayerText(part, player));
      }));
    });
    at(T.pan, () => Scenes.camera(player, INN.pan.move, INN.pan.look, INN.pan.moveRates, INN.pan.lookRates));
    at(T.mamaWalks, () => Scenes.walk(cast.mama, INN.mamaTo));
    at(T.mamaFaces, () => cast.mama && Scenes.face(cast.mama, INN.mamaFaces));
    at(T.billFaces, () => cast.bill && Scenes.face(cast.bill, INN.at));
    at(T.book, () => onBook?.(player));
    at(T.fadeOutEnd, () => Scenes.fade(player, true));
    at(T.back, () => leaveInn(player));
  }

  function leaveInn(player) {
    player.getPacketSender().sendInterfaceRemoval();
    leaving.add(player);
    Scenes.end(player, false);
    leaving.delete(player);
    Scenes.face(player, [INN.at[0] - 1, INN.at[1]]);
    // Live keeps the player in the cutscene five more ticks behind the fade (2302-2307).
    player.getMovementQueue().reset().setBlockMovement(true);
    Scenes.later(player, T.release - T.back, () => {
      player.getMovementQueue().reset().setBlockMovement(false);
      sendSceneVars(player, false);
      Scenes.restoreTabs(player);
      Scenes.fade(player, false);
    });
    Scenes.later(player, T.complete - T.back, () => finish(player));
  }

  function finish(player) {
    playing.delete(player);
    onFinished?.(player);
  }

  /** The encounter's transcript lines with the capture's timing, as lines() does for the inn. */
  function encounterLines() {
    const steps = loadTranscripts(api)?.[PAGE]?.variants?.[ENCOUNTER.variant];
    if (!Array.isArray(steps)) throw new Error(`${PAGE}: no "${ENCOUNTER.variant}" transcript`);
    const spoken = steps.filter((step) => step.type === "line" || typeof step.player === "string");
    if (spoken.length !== ENCOUNTER_LINES.length) {
      throw new Error(`${PAGE}: "${ENCOUNTER.variant}" has ${spoken.length} lines, the capture ${ENCOUNTER_LINES.length}`);
    }
    return spoken.map((step, index) => ({
      ...ENCOUNTER_LINES[index],
      player: typeof step.player === "string",
      speaker: step.speaker,
      text: step.player ?? step.text,
    }));
  }

  /**
   * Plays the encounter once the chat is clear after "Let's go Cap'n!" (ours: a tick or two after
   * the continue, so this call counts as tick 1 of ET); the quest has set its arrival state.
   */
  function playEncounter(player) {
    if (playing.has(player) || Scenes.get(player)) return false;
    // The area's song and its unlock wait for the last line's click (930052 ticks 765: the unlock message and
    // midi_song_v2 545 come with the resume_pausebutton), not the copy's entry at 607.
    holdMusic(player, true);
    const all = encounterLines();
    const at = (t, action) => Scenes.later(player, t - 1, action);
    player.getMovementQueue().reset().setBlockMovement(true);
    at(ET.fadeOut, () => Scenes.fade(player, true));
    at(ET.open, () => openEncounter(player, all));
    return true;
  }

  function openEncounter(player, all) {
    player.getPacketSender().sendInterfaceRemoval();
    const scene = Scenes.open(player, ENCOUNTER.scene, ENCOUNTER.bounds, {}, {
      instance: { sourceChunk: ENCOUNTER.sourceChunk, size: ENCOUNTER.size }, at: ENCOUNTER.at, exit: ENCOUNTER.exit,
    });
    Scenes.controls(player, true, true);
    sendSceneVars(player, true);
    Scenes.hideTabs(player);
    const at = (t, action) => Scenes.later(scene, t - ET.open, action);
    const cast = {};
    const hullLoc = (id, [x, y]) => Scenes.loc(scene, { id, x, y, z: 0, type: 10, face: 2 });
    at(ET.actors, () => {
      cast.bill = Scenes.actor(scene, BILL_CUTSCENE, ENCOUNTER.bill, ENCOUNTER.at);
      Scenes.face(player, ENCOUNTER.bill);
      for (const tile of ENCOUNTER.hullTiles) hullLoc(ENCOUNTER.hull, tile);
      Scenes.camera(player, ENCOUNTER.camera.move, ENCOUNTER.camera.look, ENCOUNTER.camera.rates);
      CameraShake.send(player.getPacketSender(), "atmospheric", ...ENCOUNTER.shake);
    });
    at(ET.fadeIn, () => Scenes.fade(player, false));
    for (const [t, tile] of ENCOUNTER.shots) at(t, () => {
      player.performAnimation(new api.core.Animation(ENCOUNTER.defend));
      cast.bill?.performAnimation?.(new api.core.Animation(ENCOUNTER.defend));
      const where = Scenes.tileFor(scene, [tile[0], tile[1], 0]);
      player.getPacketSender()
        .sendGlobalGraphic(api.core.Graphic.delayed(ENCOUNTER.explosion, 0, ENCOUNTER.explosionHeight), where)
        .sendSound(ENCOUNTER.cannonHit, 1, 0);
      hullLoc(ENCOUNTER.leak, tile);
    });
    at(ENCOUNTER.holeAt[0], () => hullLoc(ENCOUNTER.hole, ENCOUNTER.holeAt[1]));
    all.forEach((line, index) => {
      if (index === all.length - 1) return; // the last line is on the real map
      at(line.t, () => showEncounterLine(player, line));
      sayParts(line.text, line.say).forEach((part, n) => at(line.t + n * SAY_GAP, () => {
        const speaker = line.player ? player : cast.bill;
        speaker?.forceChat?.(formatPlayerText(part, player));
      }));
    });
    at(ET.fadeOutEnd, () => Scenes.fade(player, true));
    at(ET.back, () => leaveEncounter(player, all.at(-1)));
  }

  function holdMusic(player, held) {
    player.setAttribute(api.core.PlayerSession.MUSIC_HOLD_ATTRIBUTE, held);
  }

  /** A held line: Bill's head is the cutscene Bill's (4012), as live's chat_left shows. */
  function showEncounterLine(player, line) {
    const text = formatPlayerText(line.text, player);
    const entry = line.player
      ? new PlayerDialogue(0, text, line.anim)
      : new NpcDialogue(0, BILL_CUTSCENE, text, line.speaker, line.anim);
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
      new ActionDialogue(0, { execute: () => entry.sendHeld(player) }, true)
    ));
  }

  function leaveEncounter(player, last) {
    player.getPacketSender().sendInterfaceRemoval();
    leaving.add(player);
    Scenes.end(player, false);
    leaving.delete(player);
    Scenes.face(player, ENCOUNTER.exitFaces);
    // Held behind the fade until the cutscene ends (ticks 758-762).
    player.getMovementQueue().reset().setBlockMovement(true);
    Scenes.later(player, ET.release - ET.back, () => {
      player.getMovementQueue().reset().setBlockMovement(false);
      sendSceneVars(player, false);
      Scenes.restoreTabs(player);
      Scenes.fade(player, false);
      player.getDialogueManager().startDialogues(new DialogueChainBuilder()
        .add(new PlayerDialogue(0, formatPlayerText(last.text, player), last.anim))
        .add(new ActionDialogue(1, { execute: () => holdMusic(player, false) })));
      // Ours: a line closed some other way (walked off, interrupted) releases the music too.
      const release = () => {
        if (player.isRegistered?.() === false) return;
        if (player.getDialogueManager().isActive()) { Scenes.later(player, 1, release); return; }
        holdMusic(player, false);
      };
      Scenes.later(player, 1, release);
    });
  }

  /**
   * A logout in the inn finishes the quest: the player comes back at the inn (the scene's exit).
   * Ours: so does any other early end (a death), with the scene's settings and tabs put back.
   * An encounter ended early (a logout) leaves the player in the hold, its exit, with the
   * settings and tabs put back; the quest has already moved on to the cannon.
   */
  function sceneEnded(player, scene, logout) {
    if (scene?.name === ENCOUNTER.scene && !leaving.has(player)) {
      holdMusic(player, false);
      sendSceneVars(player, false);
      if (!logout) {
        Scenes.restoreTabs(player);
        Scenes.closeFade(player);
      }
      return;
    }
    if (scene?.name !== SCENE || leaving.has(player)) return;
    sendSceneVars(player, false);
    if (!logout) {
      Scenes.restoreTabs(player);
      Scenes.closeFade(player);
    }
    finish(player);
  }

  /** A logout before the inn opens (or before the completion lands) leaves nothing pending. */
  function interrupted({ player }) {
    if (!player || Scenes.get(player)) return;
    playing.delete(player);
  }

  api.onPlayerLogout(interrupted);

  return { playEnd, playEncounter, isPlaying: (player) => playing.has(player), LINES, T, ENCOUNTER_LINES, ET };
};
