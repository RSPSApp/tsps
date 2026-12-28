"use strict";

/**
 * Making History's held scenes, which play inside Jorral's talks: the camera tour of the outpost after his "That's what I
 * like to hear. Let me tell you about the outpost...", and the black screen after "Well..." (Dron's story) and "I can now
 * continue with my plans for this place. Thank you." (the finale). Recordings: docs/quests/making-history/README.md.
 *
 * The tour, in ticks from the continue past that line (rsprox.com 577cff7c3c554709a8a85bb1017992dc ticks 324-381):
 * - 0: an empty message box the player cannot continue takes the chat until 57 (the talk's own box) and the screen fades
 *   out (fade_overlay 174, script 948 [0, 255, 0, 0, 50]).
 * - 2: the cutscene starts: cutscene_status, the hidden ops, minimap_state 2, fov_clamp, draw_distance_max_override and the
 *   area-sound overrides; the side tabs close; the song goes silent and the "outpost cutscene" jingle (141) plays; the camera
 *   jumps north of the outpost.
 * - 4, 14, 24, 34, 48: a caption in the fade overlay; 12, 22, 32, 42, 54: the caption clears. The first caption fades the
 *   screen in ([0, 0, 0, 255, 30]), the others show at once. The camera pans at 4, 14, 24, 34 and 44.
 * - 54: the screen fades out again; 57: the cutscene ends, the camera resets, the tabs come back, the screen fades in and
 *   Jorral asks "If all goes well...". The song stays silent until the player goes where another plays.
 *
 * The captions are the transcript's Narration lines, so the words stay the transcript's.
 */
const { createQuestScenes, holdSceneClicks, playsOwnSong, setCutsceneInterface } = require("../QuestScenes");

const FADE_UID = (161 << 16) | 1;
const FADE_INTERFACE = 174;
const FADE_MESSAGE = (174 << 16) | 4;
const FADE_SCRIPT = 948;
const SCROLL = 153; // questscroll
const FADE_OUT = [0, 255, 0, 0, 50];
const FADE_IN = [0, 0, 0, 255, 50];
const CAPTION_FADE_IN = [0, 0, 0, 255, 30];
const CLEAR = [0, 255, 0, 255, 0];

const OUTPOST_JINGLE = 141; // "outpost cutscene"
const SCENE_VARBITS = [["fov_clamp", 1], ["draw_distance_max_override", 1]];
const SCENE_VARPS = [["option_areasounds_override", 25], ["areasounds_override", 1]];

const FAST = { rate: 100, rate2: 100 };
const SLOW = { rate: 5, rate2: 5 };

const START_TICK = 2;
const END_TICK = 57;
/** [tick, caption index]; a caption stays until the clear tick after it. */
const CAPTIONS = [[4, 0], [14, 1], [24, 2], [34, 3], [48, 4]];
const CLEARS = [12, 22, 32, 42];
const LAST_FADE_TICK = 54;
/** [tick, camera]: a moveto ([x, y, height]) and an optional lookat. */
const CAMERA = [
  [START_TICK, { move: [2432, 3380, 1000], look: [2436, 3346, 500], rates: FAST }],
  [4, { move: [2432, 3361, 1000], rates: SLOW }],
  [14, { move: [2445, 3361, 1000], rates: SLOW }],
  [24, { move: [2445, 3330, 1000], rates: SLOW }],
  [34, { move: [2432, 3330, 1000], rates: SLOW }],
  [44, { look: [2438, 3350, 525], move: [2435, 3347, 800], rates: SLOW }],
];
/** The black screen in a talk: out on the continue, in 3 ticks on, the next line 3 after (577cff7c ticks 1303-1309, 1635-1641). */
const PAUSE_FADE_IN_TICK = 3;
const PAUSE_TICKS = 6;

module.exports = function createMakingHistoryScenes(api) {
  const Scenes = createQuestScenes(api);
  /** Player -> the scene that holds them: { tour (whether the cutscene's controls and camera are on), hold (of their feet) }. */
  const playing = new Map();
  /** Players whose fade overlay is up: clear once the screen is back, but there until the talk ends (577cff7c tick 1374). */
  const faded = new Set();
  /** Those whose completion scroll it goes with (577cff7c tick 1647). */
  const underScroll = new Set();
  // The preview lasts through the last line, beyond the pause's movement hold.
  const museumPreview = new WeakMap();

  /** Live re-opens the overlay with its caption each time, then runs the fade (script 948). */
  function sendFade(player, args, text = "") {
    const sender = player.getPacketSender();
    sender.mountSubInterface(FADE_UID, FADE_INTERFACE, 1, { postScripts: [{ scriptId: FADE_SCRIPT, args }] });
    sender.sendString(text, FADE_MESSAGE);
    faded.add(player);
  }

  function closeFade(player) {
    if (faded.delete(player)) Scenes.closeFade(player);
  }

  function sendSceneVars(player, on) {
    const sender = player.getPacketSender();
    const cache = api.core.CacheDefinitions;
    for (const [name, value] of SCENE_VARBITS) sender.sendVarbit(cache.getVarbitId(name), on ? value : 0);
    for (const [name, value] of SCENE_VARPS) sender.sendConfig(cache.getVarpId(name), on ? value : 0);
  }

  function camera(player, { move, look, rates }) {
    const sender = player.getPacketSender();
    if (move) sender.sendCameraMoveTo(move[0], move[1], move[2], rates);
    if (look) sender.sendCameraLookAt(look[0], look[1], look[2], rates);
  }

  function begin(player) {
    const feet = player.getMovementQueue().reset().setBlockMovement(true);
    const scene = { tour: false, hold: feet.getBlockMovementGeneration() };
    playing.set(player, scene);
    return (tick, action) => Scenes.later(player, tick, () => {
      if (playing.get(player) === scene) action(scene);
    });
  }

  /** Lets the player go: their feet, and after a tour its controls, camera and settings. */
  function release(player) {
    const scene = playing.get(player);
    if (!scene) return;
    playing.delete(player);
    // A teleport or death can take the movement lock while the camera is active.
    const feet = player.getMovementQueue();
    if (feet.getBlockMovementGeneration() === scene.hold) feet.setBlockMovement(false);
    if (!scene.tour) return;
    sendSceneVars(player, false);
    setCutsceneInterface(player, false);
    if (!player.isTeleportingReturn() && !player.isDyingReturn()) player.setUntargetable(false);
    player.getPacketSender().sendCameraReset();
  }

  function startTour(player, scene) {
    scene.tour = true;
    // begin already holds movement. Toggle only the camera interface, keeping that generation.
    setCutsceneInterface(player, true);
    player.setUntargetable(true);
    sendSceneVars(player, true);
    if (!playsOwnSong(api, player)) player.getSession().silenceMusic();
    player.getPacketSender().sendJingle(OUTPOST_JINGLE, 0);
  }

  /** Plays the tour with these captions; the talk holds its empty box for TOUR_TICKS and goes on by itself. */
  function tour(player, captions) {
    const at = begin(player);
    sendFade(player, FADE_OUT);
    at(START_TICK, (scene) => startTour(player, scene));
    for (const [tick, view] of CAMERA) at(tick, () => camera(player, view));
    CAPTIONS.forEach(([tick, index], order) => at(tick, () =>
      sendFade(player, order === 0 ? CAPTION_FADE_IN : CLEAR, String(captions[index] ?? ""))));
    for (const tick of CLEARS) at(tick, () => sendFade(player, CLEAR));
    at(LAST_FADE_TICK, () => sendFade(player, FADE_OUT));
    at(END_TICK, () => {
      release(player);
      sendFade(player, FADE_IN);
    });
  }

  /** The black screen; the talk itself waits PAUSE_TICKS. The finale previews the museum at fade-in. */
  function pause(player, museumVarbit) {
    const at = begin(player);
    sendFade(player, FADE_OUT);
    at(PAUSE_FADE_IN_TICK, () => {
      if (museumVarbit !== undefined) {
        const sender = player.getPacketSender();
        museumPreview.set(player, { id: museumVarbit, previous: sender.getVarbit(museumVarbit) });
        sender.sendVarbit(museumVarbit, 1);
      }
      sendFade(player, FADE_IN);
    });
    at(PAUSE_TICKS, () => release(player));
  }

  function restoreMuseum(player) {
    const preview = museumPreview.get(player);
    if (!preview) return;
    museumPreview.delete(player);
    player.getPacketSender().sendVarbit(preview.id, preview.previous);
  }

  /** The talk is over, or its player gone: whatever still plays of its scenes stops, and its overlay goes. */
  function end(player) {
    restoreMuseum(player);
    release(player);
    if (!underScroll.has(player)) closeFade(player);
  }

  /** The quest is about to complete: the overlay stays under the scroll. */
  function completing(player) {
    museumPreview.delete(player);
    if (faded.has(player)) underScroll.add(player);
  }

  function scrollClosed({ player, interfaceId }) {
    if (interfaceId === SCROLL && underScroll.delete(player)) closeFade(player);
  }

  function drop(player) {
    restoreMuseum(player);
    playing.delete(player);
    faded.delete(player);
    underScroll.delete(player);
  }

  api.onCustomEvent("interface:closed", scrollClosed);
  // Escape, the run orb, an emote or a side tab would close the talk the scene plays in.
  holdSceneClicks(api, (player) => playing.has(player), end);

  return { TOUR_TICKS: END_TICK, PAUSE_TICKS, tour, pause, end, closeFade, completing, drop };
};
