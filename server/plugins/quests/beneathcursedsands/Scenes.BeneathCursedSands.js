/**
 * Beneath Cursed Sands: the cut scenes above ground and the two fights they lead into, as the user's capture
 * "BeneathCursedSands" (rev 243) plays them. Each plays in a copy of the map (rebuild_region), its actors and
 * locs in source coordinates; the words are the dump's and each part starts on the line live starts it on.
 *
 * 1. The necropolis (t398-t431): "Let's go." at Maisa's camp shows an empty box and fades out; two ticks later
 *    stage 12, the copy around 3324,2743 with the working citizens and guards (their _noop forms) and Maisa
 *    (bcs_maisa_cutscene), camera (3322,2743,480) looking at (3332,2735,290); the fade in two ticks after. The
 *    lines from "Look at them!"; continuing "Hmm..." sets 14 and fades; two ticks later the player stands on
 *    3326,2740 by Maisa (bcs_maisa_necropolis_outer) and she carries on.
 * 2. The head guard (t549-t1017): fade, stage 16, the copy around 3346,2723: the head guard and two guards in
 *    their cutscene forms, Maisa armed, the citizens; camera (3338,2722,390) at (3343,2732,90). Maisa walks up
 *    and strikes (seq 929, t572-t578), the first guard dies (seq 836, sound 512) and goes (t577); "Die..."
 *    continued: stage 18, the head guard is bcs_necropolis_headguard_combat (11529), the guard and Maisa trade
 *    blows (seq 390 every four ticks). The fight stays in the copy. The guard down (death seq 9101, t929): the
 *    other guard dies three ticks later, stage 20 and a fade; a new copy around 3342,2728 with the unconscious
 *    guard and Maisa, camera (3331,2730,580) at (3349,2726,280); "Urgh..." shows him injured (11532, seq 9434,
 *    t967); "Will do." continued: stage 22, fade, back on 3344,2726.
 * 3. The finale (t8451-t8746): fade, the copy around 3336,2734 with Maisa, two guards and seven citizens; Maisa
 *    walks up; the freed people walk off west and go (t8487-t8498); the camera pans to the blocked pyramid
 *    (t8502); two citizens come back (t8511); "Alright." continued: stage 96, bcs_excavation_status 2, fade; the
 *    copy around 3368,2788 (Maisa's camp) with Maisa, the noop camping equipment and spade; Osman fades in
 *    (t8563, seq 12216, music The Spymaster); the ground shakes, lightning lands and the fires burn (t8719-t8725);
 *    Osman fades out (t8730); the Akh rises (11491 then 11490, t8732-t8737); "Great! Here we go again."
 *    continued: stage 98, the Akh fights (11492) in the same copy, the fire's escape loc 44026 at 3370,2796.
 * 4. After the Akh (t9105-t9178): stage 100, Osman (11488) fades in at 3370,2801 and the player's "Nice of you
 *    to help." starts their talk; "Osman departs." fades, stage 102, the player stands on 3369,2801.
 * 5. Sophanem (t9320-t9447): fade, stage 104, the copy around 3284,2784 with Maisa, the priests, the High Priest
 *    and Pharaoh Kemesis' party at the bridge, camera (3280,2790,400) at (3288,2777,180); the keris partisan and
 *    the circlet shown (t9358, t9376); the pan to the bridge unlocks The Pharaoh (t9384); "Alright, I'll see you
 *    soon." continued: stage 106 and a fade; the player on 3282,2784, the fade in four ticks later and the quest
 *    complete (t9447).
 *
 * Ours (no capture): fleeing the head guard (leaving the copy) and Maisa's "Come on..." restarting it straight in
 * the fight copy; the order the freed citizens leave in; walking the Akh fight's escape fire (Wiki: Osman restarts it).
 */
const { createQuestScenes, holdSceneClicks } = require("../QuestScenes");
const CameraShake = require("../../interface/CameraShake.plugin");

const RECOVERY_ATTRIBUTE = "quest.beneath_cursed_sands.scene-exit";

/** The copy live builds around `at`: 13 x 13 zones, `at`'s zone in the middle (Contact's rebuilds). */
function copyAround([x, y]) {
  const cx = (x >> 3) - 6;
  const cy = (y >> 3) - 6;
  return {
    instance: { sourceChunk: [cx, cy], size: 13 },
    bounds: [[cx * 8, cx * 8 + 103, cy * 8, cy * 8 + 103, 0]],
  };
}

const ARRIVAL = {
  name: "bcs-necropolis", at: [3324, 2743, 0],
  camera: { move: [3322, 2743, 480], look: [3332, 2735, 290] },
  maisa: [11475, 3325, 2744], exit: [3326, 2740, 0], walk: [3327, 2740, 0],
  noops: [
    [11547, 3333, 2741, "S"], [11521, 3331, 2736, "SE"], [11546, 3333, 2730, "E"], [11519, 3342, 2729, "SW"],
    [11520, 3337, 2734, "SE"], [11543, 3343, 2741, "N"], [11543, 3337, 2723, "S"], [11541, 3351, 2722, "S"],
    [11522, 3344, 2723, "S"], [11548, 3344, 2735, "E"], [11542, 3348, 2730, "E"], [11544, 3342, 2718, "S"],
    [11545, 3347, 2718, "S"],
  ],
};
const CITIZEN_NOOPS = ARRIVAL.noops.filter(([id]) => id >= 11541);
const GUARD_SCENE = {
  name: "bcs-head-guard", at: [3346, 2723, 0],
  camera: { move: [3338, 2722, 390], look: [3343, 2732, 90] },
  strikeCamera: { move: [3341, 2721, 440], look: [3340, 2735, 140], rates: { rate: 3, rate2: 0 }, lookRates: { rate: 2, rate2: 0 } },
  headguard: [11528, 3340, 2729], guard2: [11524, 3339, 2729], guard1: [11523, 3340, 2730], maisa: [11476, 3334, 2736],
  maisaStrike: [3339, 2731, 0], guard2Stand: [3339, 2730, 0], walk: [3342, 2727, 0],
  blocked: { id: 44009, x: 3357, y: 2711, type: 10, face: 0 },
  exit: [3344, 2726, 0],
};
const AFTERMATH = {
  name: "bcs-head-guard-down", at: [3342, 2728, 0],
  camera: { move: [3331, 2730, 580], look: [3349, 2726, 280] },
  maisa: [11476, 3337, 2732], guard: [11531, 3341, 2726], exit: [3344, 2726, 0],
};
const FINALE = {
  name: "bcs-finale", at: [3336, 2734, 0], exit: [3325, 2742, 0],
  camera: { move: [3331, 2731, 630], look: [3349, 2724, 310] },
  maisa: [11475, 3335, 2733], maisaWalk: [3339, 2729, 0],
  cast: [
    ["citizen3", 11551, 3345, 2728], ["guard1", 11525, 3342, 2726], ["guard2", 11526, 3343, 2727],
    ["citizen2", 11550, 3342, 2725], ["citizen8", 11556, 3341, 2724], ["citizen7", 11555, 3343, 2724],
    ["citizen5", 11553, 3344, 2727], ["citizen4", 11552, 3344, 2725], ["citizen6", 11554, 3345, 2726],
  ],
  walk: [3340, 2730, 0], panWalk: [3347, 2723, 0],
  // The freed walk off to two tiles and go in pairs, seven to eleven ticks after the freed citizen's thanks is continued (t8487-t8498).
  leave: [
    ["citizen3", [3339, 2734, 0], 7], ["citizen8", [3335, 2730, 0], 7], ["guard2", [3339, 2734, 0], 8],
    ["guard1", [3335, 2730, 0], 8], ["citizen5", [3339, 2734, 0], 9], ["citizen2", [3335, 2730, 0], 9],
    ["citizen6", [3339, 2734, 0], 10], ["citizen7", [3335, 2730, 0], 10], ["citizen4", [3339, 2734, 0], 11],
  ],
  blocked: { id: 44009, x: 3357, y: 2711, type: 10, face: 0 },
  panCamera: { move: [3339, 2730, 630], look: [3349, 2724, 310], rates: { rate: 3, rate2: 0 }, lookRates: { rate: 1, rate2: 0 } },
  panLook: { move: [3339, 2730, 630], look: [3348, 2721, 310], rates: { rate: 3, rate2: 0 }, lookRates: { rate: 1, rate2: 0 } },
  entryCamera: { move: [3345, 2724, 1700], look: [3360, 2709, 700] },
  helpers: [["citizen6", 11554, 3342, 2728, [3346, 2725, 0]], ["citizen2", 11550, 3341, 2727, [3344, 2723, 0]]],
  helpCamera: { move: [3342, 2717, 390], look: [3351, 2731, 90] },
  helpLook: { move: [3342, 2717, 390], look: [3353, 2729, 90], rates: { rate: 1, rate2: 0 } },
};
const CAMP = {
  name: "bcs-camp", at: [3368, 2788, 0], exit: [3369, 2801, 0],
  camera: { move: [3366, 2786, 1000], look: [3370, 2794, 10] },
  osmanCamera: { move: [3367, 2810, 460], look: [3371, 2793, 260] },
  talkCamera: { move: [3363, 2804, 300], look: [3374, 2800, 200] },
  fireCamera: { move: [3368, 2797, 440], look: [3370, 2811, 340] },
  maisa: [11475, 3370, 2788], maisaLeave: [3370, 2787, 0],
  maisaStop: [3370, 2793, 0], playerStop: [3368, 2793, 0],
  maisaFire: [[3370, 2797, 0], [3369, 2798, 0], [3369, 2801, 0]],
  playerFire: [[3369, 2793, 0], [3370, 2794, 0], [3370, 2797, 0], [3368, 2799, 0], [3368, 2800, 0]],
  playerAkh: [[3369, 2801, 0], [3369, 2803, 0]], akhStop: [3369, 2805, 0],
  osman: [11487, 3369, 2804], akh: [11491, 3369, 2809],
  locs: [{ id: 43890, x: 3379, y: 2791, type: 11, face: 1 }, { id: 43886, x: 3379, y: 2797, type: 10, face: 0 }],
  lightning: [[3371, 2796], [3375, 2802], [3374, 2807], [3364, 2800]],
  fires: [
    [0, 44022, 3371, 2796, 3], [0, 44024, 3375, 2802, 1], [0, 44024, 3374, 2807, 2], [0, 44023, 3364, 2800, 0],
    [0, 44023, 3364, 2803, 2], [0, 44023, 3370, 2809, 0], [0, 44022, 3367, 2809, 3], [1, 44023, 3372, 2799, 1],
    [1, 44024, 3378, 2804, 2], [1, 44024, 3364, 2804, 1], [1, 44022, 3371, 2808, 1], [2, 44022, 3376, 2805, 2],
  ],
  escapeNoop: { id: 44025, x: 3370, y: 2796, type: 10, face: 3 },
  escape: { id: 44026, x: 3370, y: 2796, type: 10, face: 3 },
  leave: { id: 44027, x: 3370, y: 2796, type: 10, face: 3 },
  osmanAfter: [11488, 3370, 2801],
};
const ENDING = {
  name: "bcs-ending", at: [3284, 2784, 0], exit: [3282, 2784, 0],
  camera: { move: [3280, 2790, 400], look: [3288, 2777, 180] },
  bridgeCamera: { move: [3273, 2796, 750], look: [3273, 2779, 700] },
  kemesisCamera: { move: [3280, 2786, 500], look: [3263, 2783, 340] },
  cast: [
    ["priest1", 11503, 3281, 2786, "W"], ["maisa", 11475, 3284, 2785, "W"], ["priest2", 11503, 3279, 2784, "W"],
    ["priest3", 11503, 3279, 2785, "W"], ["highPriest", 11502, 3275, 2784, "W"], ["priest4", 11503, 3281, 2783, "W"],
    ["guard1", 11504, 3264, 2784, "E"], ["guard2", 11505, 3264, 2785, "E"], ["guard3", 11505, 3266, 2784, "E"],
    ["guard4", 11507, 3266, 2785, "E"], ["guard5", 11504, 3266, 2786, "E"], ["jabari", 11500, 3267, 2784, "E"],
    ["coenus", 11499, 3267, 2785, "E"], ["kemesis", 11501, 3268, 2784, "E"], ["guard6", 11506, 3266, 2783, "E"],
  ],
  locs: [
    { id: 29733, x: 3280, y: 2787, type: 10, face: 0 }, { id: 29733, x: 3279, y: 2786, type: 10, face: 0 },
    { id: 29733, x: 3280, y: 2782, type: 10, face: 0 }, { id: 43880, x: 3291, y: 2780, type: 10, face: 2 },
    { id: 44065, x: 3294, y: 2778, type: 10, face: 2 }, { id: 44049, x: 3265, y: 2784, type: 10, face: 3 },
    { id: 44033, x: 3280, y: 2774, type: 10, face: 0 },
  ],
};
const MUSIC = { SPYMASTER: 728, COMBAT: 726, PHARAOH: 723, SILENCE: 147, SPHINX: 387 };
const FACING = { N: [0, 5], S: [0, -5], E: [5, 0], W: [-5, 0], NE: [5, 5], NW: [-5, 5], SE: [5, -5], SW: [-5, -5] };

function createScenes(api, common, talk) {
  const { Location, Graphic } = api.core;
  const { STAGE, NPC, SEQ, SOUND } = common;
  const { V, STEP } = talk;
  const Scenes = createQuestScenes(api, { onEnd: sceneEnded, recoveryAttribute: RECOVERY_ATTRIBUTE });
  /** player -> { kind, scene, cast, fight, ... } while a scene of this unit plays. */
  const playing = new Map();

  // ---- helpers ---------------------------------------------------------------------------------
  const fade = (player, out) => Scenes.fade(player, out, 50, 255);
  function at(player, state, ticks, callback) {
    const run = () => { if (playing.get(player) === state) callback(); };
    if (ticks <= 0) run();
    else Scenes.later(state.scene ?? player, ticks, run);
  }
  function actor(state, key, [id, x, y, z = 0], face) {
    const tile = Array.isArray(face) ? face : FACING[face] ? [x + FACING[face][0], y + FACING[face][1]] : undefined;
    const npc = Scenes.actor(state.scene, id, [x, y, z], tile);
    npc?.setFlag?.("movement:walk-through-entities");
    if (key) state.cast[key] = npc;
    return npc;
  }
  /** The player walks a scene's path at walking speed; movement is held again once there while the scene plays. */
  function walkPlayer(player, state, tiles) {
    common.sceneWalk(Scenes, player, tiles, () => playing.get(player) === state);
  }
  function remove(state, key) {
    const npc = state.cast[key];
    delete state.cast[key];
    if (npc) Scenes.removeActor(state.scene, npc);
  }
  /** An actor becomes another NPC on its own tile, as live's transform (the combat forms carry their stats). */
  function become(state, key, id, face) {
    const old = state.cast[key];
    if (!old) return null;
    const location = Scenes.toSource(old);
    remove(state, key);
    return actor(state, key, [id, location.getX(), location.getY(), location.getZ()], face);
  }
  function open(player, state, data, rules = {}) {
    const { instance, bounds } = copyAround(data.at);
    state.scene = Scenes.open(player, data.name, bounds, { ...rules }, { instance, at: data.at, exit: data.exit });
    Scenes.controls(player, true, true);
    return state.scene;
  }
  function swap(player, state, data) {
    const { instance, bounds } = copyAround(data.at);
    Scenes.swap(state.scene, instance, data.at, bounds);
    state.cast = {};
  }
  function begin(player, kind, extra = {}) {
    const state = { kind, scene: null, cast: {}, ...extra };
    playing.set(player, state);
    return state;
  }
  /**
   * The scene ends: the move, then the fade in `fadeIn` ticks later (4: t431-t435, t1017-t1021, t9441-t9445) and
   * `then` two ticks after it (t437). `keepChat` leaves the box that ended it up (Osman's departure, t9169-t9177).
   */
  function finish(player, state, exit, then, { fadeIn = 4, keepChat = false } = {}) {
    state.done = true;
    common.endSceneWalk(player);
    talk.setHeads(player, null);
    // A held moment's empty box goes with the scene (else the chatbox stays up and the quest scroll waits on it).
    if (!keepChat) common.closeChat(player);
    Scenes.end(player, false, { release: true });
    playing.delete(player);
    if (exit) player.moveTo(new Location(...exit));
    player.getPacketSender().sendCameraReset();
    Scenes.restoreTabs(player);
    common.later(player, fadeIn, () => fade(player, false));
    if (then) common.later(player, fadeIn + 2, () => then(player));
  }
  /** Plays `steps` as one conversation, then `next` (a closing `bcs:` action carries the cue). */
  let segmentIds = 0;
  const segments = new Map();
  function say(player, npcId, steps, next) {
    const id = `bcs:segment:${++segmentIds}`;
    if (next) segments.set(id, next);
    talk.play(player, V.MAISA_START, { npcId, select: () => [...steps, { type: "action", id, text: "" }] });
  }
  function camera(player, view) {
    Scenes.camera(player, view.move, view.look, view.rates, view.lookRates ?? view.rates);
  }
  function areaSound(player, id, [x, y], delay = 0) {
    const tile = Scenes.tileFor(player, [x, y, 0]);
    player.getPacketSender().sendAreaSound(id, tile.getX(), tile.getY(), tile.getZ(), 1, delay, 10);
  }
  function mapAnim(player, id, [x, y], delay = 0) {
    player.getPacketSender().sendGraphic(new Graphic(id, delay), Scenes.tileFor(player, [x, y, 0]));
  }
  const song = (player, id) => common.song(player, id);
  /** The fire on the camp's way out, one loc at a time: the no-op, then Escape (44026), then Leave (44027, t9105). */
  function fireLoc(state, def) {
    const old = state.fire;
    if (old) {
      api.core.ObjectManager.deregister(old, true);
      const index = state.scene.locs.indexOf(old);
      if (index >= 0) state.scene.locs.splice(index, 1);
    }
    state.fire = Scenes.loc(state.scene, def, 0);
  }
  function emptyBox(player) {
    common.chain(player, [{ text: "" }]);
  }
  /** A step list with its calls and jumps played inline (a scene runs straight through them). */
  function flatten(list, branches, depth = 0) {
    const out = [];
    for (const step of list ?? []) {
      if (depth < 8 && step?.type === "call" && branches?.[step.branch]) out.push(...flatten(branches[step.branch], branches, depth + 1));
      else if (depth < 8 && step?.type === "jump" && Array.isArray(step.steps)) out.push(...flatten(step.steps, branches, depth + 1));
      else if (step?.type !== "end") out.push(step);
    }
    return out;
  }
  const matches = (step, key) => step?.id === key || (key instanceof RegExp && key.test(step?.player ?? step?.text ?? ""));
  /**
   * The steps from `from` (after it, for a step id) up to `to`, in the variant or else in the page branch that has
   * `from` (the arrival is a branch both of Maisa's camp variants call from their "Let's go.").
   */
  function slice(variant, from, to) {
    const { loadTranscripts } = require("../QuestRuntime");
    const branches = loadTranscripts(api)?.[common.PAGE]?.branches ?? {};
    let list = flatten(talk.steps(variant), branches);
    if (from != null && !list.some((step) => matches(step, from))) {
      const found = Object.values(branches).map((branch) => flatten(branch, branches)).find((steps) => steps.some((step) => matches(step, from)));
      if (found) list = found;
    }
    const find = (key) => list.findIndex((step) => matches(step, key));
    const start = from == null ? 0 : find(from) + (typeof from === "string" ? 1 : 0);
    // A step id ends the slice with that action included: it is the scene's next beat (ACTIONS).
    const end = to == null ? list.length : find(to) + (typeof to === "string" && find(to) >= 0 ? 1 : 0);
    return list.slice(Math.max(0, start), end < 0 ? list.length : end);
  }

  // =====================================================================================================
  // 1. The necropolis
  // =====================================================================================================
  function arrival(player) {
    if (playing.has(player)) return;
    const state = begin(player, "arrival");
    Scenes.hold(player);
    emptyBox(player);
    fade(player, true);
    at(player, state, 2, () => {
      common.advance(player, STAGE.NECROPOLIS_SCENE);
      open(player, state, ARRIVAL);
      Scenes.hideTabs(player);
      for (const [id, x, y, face] of ARRIVAL.noops) actor(state, null, [id, x, y], face);
      actor(state, "maisa", ARRIVAL.maisa, "SE");
      at(player, state, 1, () => camera(player, ARRIVAL.camera));
      talk.setHeads(player, { Maisa: NPC.MAISA_SCENE });
      at(player, state, 2, () => {
        fade(player, false);
        walkPlayer(player, state, [ARRIVAL.walk]);
      });
      at(player, state, 6, () => say(player, NPC.MAISA_SCENE, slice(V.MAISA_START, STEP.ARRIVAL, STEP.ARRIVAL_END)));
    });
  }
  /** "Hmm..." continued (jclHjw): stage 14, fade, and Maisa carries on at the necropolis (t429-t437). */
  function arrivalEnds(player) {
    const state = playing.get(player);
    if (state?.kind !== "arrival") return;
    common.advance(player, STAGE.NECROPOLIS);
    Scenes.hold(player);
    fade(player, true);
    at(player, state, 2, () => finish(player, state, ARRIVAL.exit, (who) => {
      talk.play(who, V.MAISA_START, { npcId: NPC.MAISA_OUTER, select: () => slice(V.MAISA_START, STEP.ARRIVAL_END) });
    }));
  }

  // =====================================================================================================
  // 2. The head guard
  // =====================================================================================================
  function guardRules() {
    return { canTeleport: () => null, npcAggression: () => null };
  }
  function guardScene(player) {
    if (playing.has(player)) return;
    const state = begin(player, "guard");
    Scenes.hold(player);
    emptyBox(player);
    fade(player, true);
    at(player, state, 2, () => {
      common.advance(player, STAGE.GUARD_SCENE);
      open(player, state, GUARD_SCENE, guardRules());
      Scenes.hideTabs(player);
      for (const [id, x, y, face] of CITIZEN_NOOPS) actor(state, null, [id, x, y], face);
      actor(state, "headguard", GUARD_SCENE.headguard, "SE");
      actor(state, "guard2", GUARD_SCENE.guard2, "SE");
      actor(state, "guard1", GUARD_SCENE.guard1, "SE");
      actor(state, "maisa", GUARD_SCENE.maisa, "SE");
      Scenes.loc(state.scene, GUARD_SCENE.blocked, 0);
      Scenes.face(player, [3340, 2729]);
      at(player, state, 1, () => {
        camera(player, GUARD_SCENE.camera);
        walkPlayer(player, state, [GUARD_SCENE.walk]);
      });
      talk.setHeads(player, { Maisa: NPC.MAISA_ARMED, "Head Menaphite Guard": NPC.HEADGUARD_SCENE });
      at(player, state, 2, () => fade(player, false));
      at(player, state, 6, () => say(player, NPC.HEADGUARD_SCENE, slice(V.GUARD_SCENE, STEP.GUARD_SCENE_START, STEP.MAISA_KILLS)));
    });
  }
  /**
   * H9ZpS7 (t572-t579): Maisa throws from where she stands (seq 929, sound 2707) as the line is continued; two ticks
   * later the hit sound and she walks up to the guards; the first guard dies on the third (seq 836, sound 512), the
   * camera moves on the fourth, he goes on the fifth, the guards turn to her, and her line on the
   * seventh, as the other guard steps up beside her and stays (rsprox 227/00101 t8997).
   */
  function maisaStrikes(player) {
    const state = playing.get(player);
    if (state?.kind !== "guard") return;
    Scenes.hold(player);
    Scenes.face(state.cast.maisa, [3340, 2730]);
    common.anim(state.cast.maisa, SEQ.STAKE);
    common.sound(player, SOUND.THROWING_KNIFE);
    at(player, state, 2, () => {
      common.sound(player, SOUND.LEATHER_HIT, 15);
      Scenes.walk(state.cast.maisa, GUARD_SCENE.maisaStrike);
    });
    at(player, state, 3, () => {
      common.anim(state.cast.guard1, SEQ.DEATH);
      common.sound(player, SOUND.HUMAN_DEATH);
    });
    at(player, state, 4, () => camera(player, GUARD_SCENE.strikeCamera));
    at(player, state, 5, () => remove(state, "guard1"));
    at(player, state, 6, () => {
      Scenes.face(state.cast.headguard, [3339, 2731]);
      Scenes.face(state.cast.guard2, [3339, 2732]);
    });
    at(player, state, 7, () => {
      Scenes.walk(state.cast.guard2, GUARD_SCENE.guard2Stand);
      say(player, NPC.MAISA_ARMED, slice(V.GUARD_SCENE, STEP.MAISA_KILLS, STEP.FIGHT));
    });
  }
  /** V9HUjH: stage 18 and the fight, in the copy (t582-t583). */
  function guardFight(player, restart = false) {
    let state = playing.get(player);
    if (restart) {
      if (state) return;
      state = begin(player, "guard");
      Scenes.hold(player);
      fade(player, true);
      at(player, state, 2, () => {
        open(player, state, GUARD_SCENE, guardRules());
        for (const [id, x, y, face] of CITIZEN_NOOPS) actor(state, null, [id, x, y], face);
        actor(state, "headguard", GUARD_SCENE.headguard, "SE");
        actor(state, "guard2", [GUARD_SCENE.guard2[0], ...GUARD_SCENE.guard2Stand.slice(0, 2)], "SE");
        actor(state, "maisa", [11476, ...GUARD_SCENE.maisaStrike.slice(0, 2)], "SE");
        Scenes.loc(state.scene, GUARD_SCENE.blocked, 0);
        at(player, state, 2, () => fade(player, false));
        startGuardFight(player, state);
      });
      return;
    }
    if (state?.kind !== "guard") return;
    startGuardFight(player, state);
  }
  function startGuardFight(player, state) {
    common.endSceneWalk(player);
    // The chatbox is clear for the fight (t583); a restart's blank hold box would otherwise stay up through it.
    common.closeChat(player);
    common.advance(player, STAGE.GUARD_FIGHT);
    talk.setHeads(player, null);
    const guard = become(state, "headguard", NPC.HEADGUARD, "SE");
    // The Wiki (Head Menaphite Guard): "He is able to use routefinding, and as such will walk around obstacles".
    guard?.setFlag?.("combat:smart-pathing");
    become(state, "guard2", NPC.GUARD_2_COMBAT, "SE");
    become(state, "maisa", NPC.MAISA_COMBAT, "SE");
    state.fight = { guard, ticks: 0 };
    common.later(player, 1, () => {
      if (playing.get(player) !== state) return;
      Scenes.controls(player, false);
      Scenes.restoreTabs(player);
      player.getPacketSender().sendCameraReset();
      guard?.getCombat?.().attack(player);
    });
    const swing = () => at(player, state, 4, () => {
      if (!state.fight || state.fight.over) return;
      const { guard2, maisa } = state.cast;
      Scenes.face(guard2, Scenes.toSource(maisa));
      Scenes.face(maisa, Scenes.toSource(guard2));
      common.anim(guard2, 390);
      common.later(player, 2, () => common.anim(maisa, 390));
      swing();
    });
    swing();
  }
  /**
   * The head guard falls; called two ticks later, when his death is settled: on the next the other guard falls, with
   * his scream where he stands, stage 20 and the fade, the aftermath's copy two after that. He lies where he fell
   * until that copy takes him, five ticks after his fall (rsprox 227/00101 t9015, t9019, t9020).
   */
  function guardDefeated(player, state) {
    state.fight.over = true;
    at(player, state, 1, () => {
      common.anim(state.cast.guard2, SEQ.DEATH);
      areaSound(player, SOUND.HUMAN_DEATH, [3339, 2730]);
      common.advance(player, STAGE.GUARD_DEFEATED);
      Scenes.hold(player);
      emptyBox(player);
      fade(player, true);
    });
    at(player, state, 3, () => aftermath(player, state));
  }
  function aftermath(player, state, fresh = false) {
    state.kind = "aftermath";
    state.fight = null;
    if (fresh) open(player, state, AFTERMATH);
    else swap(player, state, AFTERMATH);
    Scenes.controls(player, true, true);
    Scenes.hideTabs(player);
    for (const [id, x, y, face] of CITIZEN_NOOPS) actor(state, null, [id, x, y], face);
    actor(state, "maisa", AFTERMATH.maisa, "SE");
    actor(state, "guard", AFTERMATH.guard, "N");
    Scenes.face(player, [3341, 2726]);
    at(player, state, 2, () => camera(player, AFTERMATH.camera));
    talk.setHeads(player, { Maisa: NPC.MAISA_ARMED, "Head Menaphite Guard": NPC.HEADGUARD_INJURED });
    at(player, state, 3, () => fade(player, false));
    at(player, state, 5, () => say(player, NPC.MAISA_ARMED, talk.steps(V.AFTERMATH), (who) => aftermathEnds(who)));
  }
  function guardWakes(player) {
    const state = playing.get(player);
    if (state?.kind !== "aftermath") return;
    const guard = become(state, "guard", NPC.HEADGUARD_INJURED, "N");
    common.anim(guard, SEQ.UNCONSCIOUS);
  }
  function aftermathEnds(player) {
    const state = playing.get(player);
    if (state?.kind !== "aftermath") return;
    common.advance(player, STAGE.GUARD_TALKED);
    Scenes.hold(player);
    fade(player, true);
    at(player, state, 2, () => finish(player, state, AFTERMATH.exit));
  }

  // =====================================================================================================
  // 3. The finale and the Akh
  // =====================================================================================================
  const CITIZEN_HEADS = new Map();
  function finaleHeads(speaker, text) {
    if (speaker === "Maisa") return NPC.MAISA_SCENE;
    if (speaker === "Guard") return NPC.GUARD_2_SCENE_ALT;
    if (speaker === "Osman") return NPC.OSMAN_SCENE;
    if (speaker === "Menaphite Akh") return NPC.AKH_SCENE;
    if (speaker === "Citizen") return CITIZEN_HEADS.get(String(text).trim()) ?? NPC.CITIZEN_SCENE[1];
    return undefined;
  }
  function citizenHeads() {
    if (CITIZEN_HEADS.size) return;
    // t8466-t8527: which citizen speaks each line (if_setnpchead).
    const byLine = [
      [/^My\.\.\. my head/, 11550], [/^What happened\?/, 11554], [/^The Devourer\? It can't be!/, 11551],
      [/^You saved us!/, 11555], [/^Thank you!/, 11552], [/^Excuse me\.\.\./, 11550],
      [/^Sorry to interrupt/, 11550], [/^We can mine away/, 11554], [/^The Devourer made us her slaves/, 11550],
      [/^We'll get to work at once/, 11554],
    ];
    for (const step of talk.steps(V.FINALE)) {
      if (step.speaker !== "Citizen" || typeof step.text !== "string") continue;
      const hit = byLine.find(([match]) => match.test(step.text));
      if (hit) CITIZEN_HEADS.set(step.text.trim(), hit[1]);
    }
  }
  function finale(player) {
    if (playing.has(player)) return;
    const state = begin(player, "finale");
    citizenHeads();
    Scenes.hold(player);
    emptyBox(player);
    fade(player, true);
    at(player, state, 2, () => {
      open(player, state, FINALE);
      Scenes.hideTabs(player);
      for (const [key, id, x, y] of FINALE.cast) actor(state, key, [id, x, y], "NW");
      actor(state, "maisa", FINALE.maisa, "SE");
      Scenes.loc(state.scene, FINALE.blocked, 0);
      talk.setHeads(player, finaleHeads);
      at(player, state, 1, () => {
        camera(player, FINALE.camera);
        Scenes.walk(state.cast.maisa, FINALE.maisaWalk);
        walkPlayer(player, state, [FINALE.walk]);
      });
      at(player, state, 2, () => fade(player, false));
      at(player, state, 5, () => say(player, NPC.MAISA_SCENE, slice(V.FINALE, STEP.FINALE_SCENE, STEP.PAN_ENTRY)));
    });
  }
  /**
   * wZfoQl (the thanks continued, t8487-t8502): the camera pans at once and looks on to the pyramid five ticks later;
   * Maisa and the player walk down to it from the second (t8489-t8495) while the freed walk off and go in pairs;
   * Maisa's line on the blockage on the thirteenth, the camera on the blockage with the next line.
   */
  function panEntry(player) {
    const state = playing.get(player);
    if (state?.kind !== "finale") return;
    camera(player, FINALE.panCamera);
    at(player, state, 5, () => camera(player, FINALE.panLook));
    for (const [key, to, gone] of FINALE.leave) {
      Scenes.walk(state.cast[key], to);
      at(player, state, gone, () => remove(state, key));
    }
    at(player, state, 2, () => {
      Scenes.walk(state.cast.maisa, [3346, 2722, 0]);
      walkPlayer(player, state, [FINALE.panWalk]);
    });
    const CLEARING = /^Clearing it is going to take work/;
    at(player, state, 13, () => say(player, NPC.MAISA_SCENE, slice(V.FINALE, STEP.PAN_ENTRY, CLEARING), (who) => {
      camera(who, FINALE.entryCamera);
      say(who, NPC.MAISA_SCENE, slice(V.FINALE, CLEARING, STEP.CITIZENS_APPROACH));
    }));
  }
  /**
   * 8Ely5Q: the citizen's first line; continued, the two citizens are back and the camera on them, his next line
   * four ticks later (t8509-t8515). His last line continued: the camera turns a tick later and Maisa's line two
   * after that (t8528-t8531).
   */
  function citizensApproach(player) {
    const state = playing.get(player);
    if (state?.kind !== "finale") return;
    const SORRY = /^Sorry to interrupt/, STILL = /^It's still going to be a bit longer/;
    say(player, NPC.CITIZEN_SCENE[1], slice(V.FINALE, STEP.CITIZENS_APPROACH, SORRY), (who) => {
      Scenes.hold(who);
      for (const [key, id, x, y, to] of FINALE.helpers) {
        actor(state, key, [id, x, y], "SE");
        Scenes.walk(state.cast[key], to);
      }
      camera(who, FINALE.helpCamera);
      at(who, state, 4, () => say(who, NPC.CITIZEN_SCENE[1], slice(V.FINALE, SORRY, STILL), (next) => {
        Scenes.hold(next);
        at(next, state, 1, () => camera(next, FINALE.helpLook));
        at(next, state, 3, () => say(next, NPC.MAISA_SCENE, slice(V.FINALE, STILL, STEP.PAN_CAMP)));
      }));
    });
  }
  /** 31LmTQ: stage 96 and Maisa's camp (t8534-t8537). */
  function panCamp(player) {
    const state = playing.get(player);
    if (state?.kind !== "finale") return;
    common.advance(player, STAGE.CAMP_SCENE);
    common.setField(player, "EXCAVATION", 2);
    Scenes.hold(player);
    emptyBox(player);
    fade(player, true);
    at(player, state, 2, () => camp(player, state));
  }
  function camp(player, state) {
    state.kind = "camp";
    swap(player, state, CAMP);
    Scenes.controls(player, true, true);
    Scenes.hideTabs(player);
    actor(state, "maisa", CAMP.maisa, "N");
    for (const loc of CAMP.locs) Scenes.loc(state.scene, loc, 0);
    for (let axis = 0; axis < 5; axis++) CameraShake.send(player.getPacketSender(), "atmospheric", axis, 0, 0, 0);
    song(player, MUSIC.SILENCE);
    talk.setHeads(player, finaleHeads);
    at(player, state, 1, () => camera(player, CAMP.camera));
    // Maisa and the player walk up into the camp (t8538-t8542) before "Stop!".
    at(player, state, 2, () => { fade(player, false); Scenes.walk(state.cast.maisa, CAMP.maisaStop); });
    at(player, state, 3, () => walkPlayer(player, state, [CAMP.playerStop]));
    at(player, state, 7, () => say(player, NPC.MAISA_SCENE, slice(V.FINALE, STEP.PAN_CAMP, /^What's going on\?/), (who) => {
      // "Stay quiet!" continued (t8549): both on to the fire, Maisa first (t8549-t8558); the camera at t8554.
      for (const tile of CAMP.maisaFire) Scenes.walk(state.cast.maisa, tile);
      at(who, state, 2, () => walkPlayer(who, state, CAMP.playerFire));
      at(who, state, 5, () => camera(who, CAMP.osmanCamera));
      at(who, state, 10, () => say(who, NPC.MAISA_SCENE, slice(V.FINALE, /^What's going on\?/, STEP.OSMAN_VISIBLE)));
    }));
  }
  /** tZvVKm: Osman fades in (t8563). */
  function osmanVisible(player) {
    const state = playing.get(player);
    if (state?.kind !== "camp") return;
    const osman = actor(state, "osman", CAMP.osman, "S");
    common.anim(osman, SEQ.FADE_IN);
    song(player, MUSIC.SPYMASTER);
    common.unlockMusic(player, MUSIC.SPYMASTER);
    say(player, NPC.OSMAN_SCENE, slice(V.FINALE, STEP.OSMAN_VISIBLE, STEP.MAISA_WALKS));
  }
  /** sAArCQ: Maisa walks off (t8620), then "Soooo..." with the camera on Osman (t8626). */
  function maisaWalks(player) {
    const state = playing.get(player);
    if (state?.kind !== "camp") return;
    Scenes.walk(state.cast.maisa, CAMP.maisaLeave);
    at(player, state, 6, () => {
      camera(player, CAMP.talkCamera);
      say(player, NPC.OSMAN_SCENE, slice(V.FINALE, STEP.MAISA_WALKS, STEP.GROUND_SHAKES));
    });
  }
  /** sNbW5e: the ground shakes, lightning and fire (t8719-t8725), "What the..." and "Time to go..." */
  function groundShakes(player) {
    const state = playing.get(player);
    if (state?.kind !== "camp") return;
    CameraShake.send(player.getPacketSender(), "atmospheric", 0, 0, 5, 0);
    common.sound(player, 1465);
    at(player, state, 2, () => {
      remove(state, "maisa");
      song(player, MUSIC.COMBAT);
      camera(player, CAMP.fireCamera);
    });
    at(player, state, 3, () => {
      for (const tile of CAMP.lightning) mapAnim(player, 2080, tile, 15);
      common.sound(player, 3887, 15);
    });
    for (const [delay, id, x, y, face] of CAMP.fires) {
      at(player, state, 4 + delay, () => Scenes.loc(state.scene, { id, x, y, type: 10, face }, 0));
    }
    at(player, state, 6, () => fireLoc(state, CAMP.escapeNoop));
    at(player, state, 7, () => {
      CameraShake.send(player.getPacketSender(), "atmospheric", 0, 0, 0, 0);
      camera(player, CAMP.fireCamera);
      say(player, NPC.OSMAN_SCENE, slice(V.FINALE, STEP.GROUND_SHAKES, /^The mistress has tired/), (who) => osmanLeaves(who));
    });
  }
  /** Osman fades out (t8730) and the Akh rises (t8732-t8737). */
  function osmanLeaves(player) {
    const state = playing.get(player);
    if (state?.kind !== "camp") return;
    common.anim(state.cast.osman, SEQ.FADE_OUT);
    emptyBox(player);
    // The player steps up to the Akh's side of the fire (t8731-t8733), the Akh walks out of it (t8734-t8737).
    at(player, state, 1, () => walkPlayer(player, state, CAMP.playerAkh));
    at(player, state, 2, () => {
      remove(state, "osman");
      actor(state, "akh", CAMP.akh, "S");
    });
    at(player, state, 4, () => Scenes.walk(state.cast.akh, CAMP.akhStop));
    at(player, state, 7, () => {
      become(state, "akh", NPC.AKH_SCENE, "S");
      say(player, NPC.AKH_SCENE, slice(V.FINALE, /^The mistress has tired/, STEP.AKH_FIGHT));
    });
  }
  /** VNowdJ: stage 98, the Akh fights in the camp copy (t8745-t8746). */
  function akhFight(player, restart = false) {
    let state = playing.get(player);
    if (restart) {
      if (state) return;
      state = begin(player, "camp");
      Scenes.hold(player);
      fade(player, true);
      at(player, state, 2, () => {
        open(player, state, CAMP, akhRules());
        for (const loc of CAMP.locs) Scenes.loc(state.scene, loc, 0);
        for (const [, id, x, y, face] of CAMP.fires) Scenes.loc(state.scene, { id, x, y, type: 10, face }, 0);
        // Ours: where the scene leaves the two of them (the player's walk, her stop), so Osman comes up beside.
        Scenes.place(player, CAMP.playerAkh.at(-1));
        actor(state, "akh", [NPC.AKH_SCENE, CAMP.akhStop[0], CAMP.akhStop[1]], "S");
        at(player, state, 2, () => fade(player, false));
        startAkh(player, state);
      });
      return;
    }
    if (state?.kind !== "camp") return;
    state.scene.rules = { ...state.scene.rules, ...akhRules() };
    startAkh(player, state);
  }
  function akhRules() {
    return { canTeleport: () => null, npcAggression: () => null, multi: true };
  }
  function startAkh(player, state) {
    common.endSceneWalk(player);
    common.advance(player, STAGE.AKH_FIGHT);
    talk.setHeads(player, null);
    const akh = become(state, "akh", NPC.AKH, "S");
    state.kind = "akh";
    state.fight = { akh };
    fireLoc(state, CAMP.escape);
    player.getPacketSender().sendVarbit(common.VARBIT.MULTIWAY, 1);
    common.later(player, 1, () => {
      if (playing.get(player) !== state) return;
      Scenes.controls(player, false);
      Scenes.restoreTabs(player);
      player.getPacketSender().sendCameraReset();
      api.emitCustomEvent("bcs:akh-started", { player, akh, scene: state.scene, Scenes });
    });
  }
  /** The Akh falls (removed two ticks after her fall): stage 100, the fire's Leave (44027), Osman (t9103-t9109). */
  function akhDefeated(player, state) {
    state.fight = null;
    state.kind = "osman";
    common.advance(player, STAGE.AKH_DEAD);
    api.emitCustomEvent("bcs:akh-ended", { player });
    fireLoc(state, CAMP.leave);
    at(player, state, 1, () => song(player, MUSIC.SPHINX));
    at(player, state, 3, () => {
      const osman = actor(state, "osman", CAMP.osmanAfter, "SW");
      common.anim(osman, SEQ.FADE_IN);
    });
    at(player, state, 4, () => talk.play(player, V.OSMAN, { npcId: NPC.OSMAN, npc: state.cast.osman }));
  }
  /**
   * Osman's departure box (1WDBi3): fade; stage 102 and the real camp three ticks later, the fade in on the next (t9169-
   * t9173). The box stays up through it; continued, the player's last line (t9177).
   */
  function osmanDeparts(player) {
    const state = playing.get(player);
    if (state?.kind !== "osman") return osmanDepartsOutside(player);
    // Run from the box's own step: the box stays up through the fade and the move (t9169-t9177).
    fade(player, true);
    at(player, state, 3, () => {
      common.advance(player, STAGE.OSMAN_LEFT);
      player.getPacketSender().sendVarbit(common.VARBIT.MULTIWAY, 0);
      finish(player, state, CAMP.exit, null, { fadeIn: 1, keepChat: true });
    });
  }

  /** Ours: his talk at 100 out of the copy (a logout, or the fire's Leave): the same fade, at the camp. */
  function osmanDepartsOutside(player) {
    if (common.stage(player) !== STAGE.AKH_DEAD || playing.has(player)) return;
    fade(player, true);
    common.later(player, 3, () => {
      common.advance(player, STAGE.OSMAN_LEFT);
      common.later(player, 1, () => fade(player, false));
    });
  }

  // =====================================================================================================
  // 5. Sophanem
  // =====================================================================================================
  function ending(player) {
    if (playing.has(player)) return;
    const state = begin(player, "ending");
    Scenes.hold(player);
    emptyBox(player);
    fade(player, true);
    at(player, state, 2, () => {
      open(player, state, ENDING);
      Scenes.hideTabs(player);
      for (const [key, id, x, y, face] of ENDING.cast) actor(state, key, [id, x, y], face);
      for (const loc of ENDING.locs) Scenes.loc(state.scene, loc, 0);
      Scenes.face(player, [3280, 2784]);
      at(player, state, 1, () => camera(player, ENDING.camera));
      talk.setHeads(player, { Maisa: NPC.MAISA_SCENE, "High Priest": NPC.ENDING_HIGH_PRIEST, "Pharaoh Kemesis": NPC.KEMESIS });
      at(player, state, 2, () => fade(player, false));
      at(player, state, 7, () => say(player, NPC.MAISA_SCENE, slice(V.ENDING, STEP.ENDING_SCENE, STEP.PAN_BRIDGE)));
    });
  }
  /** jcNb9Q: The Pharaoh, the camera on the bridge, then on Kemesis (t9384-t9410). */
  function panBridge(player) {
    const state = playing.get(player);
    if (state?.kind !== "ending") return;
    common.unlockMusic(player, MUSIC.PHARAOH);
    song(player, MUSIC.PHARAOH);
    camera(player, ENDING.bridgeCamera);
    emptyBox(player);
    at(player, state, 4, () => say(player, NPC.ENDING_HIGH_PRIEST, slice(V.ENDING, STEP.PAN_BRIDGE, /^Pharaoh Kemesis\?$/), (who) => {
      camera(who, ENDING.kemesisCamera);
      say(who, NPC.KEMESIS, slice(V.ENDING, /^Pharaoh Kemesis\?$/, /^Well that was anticlimactic/), (third) => {
        camera(third, ENDING.camera);
        say(third, NPC.MAISA_SCENE, slice(V.ENDING, /^Well that was anticlimactic/));
      });
    }));
  }
  /** oyt_LF: stage 106 and a fade; the real Sophanem, the fade in and the completion (t9439-t9447). */
  function endingEnds(player) {
    const state = playing.get(player);
    if (state?.kind !== "ending") return;
    common.advance(player, STAGE.ENDING);
    Scenes.hold(player);
    fade(player, true);
    at(player, state, 2, () => finish(player, state, ENDING.exit));
    common.later(player, 8, () => api.emitCustomEvent("bcs:complete", { player }));
  }

  // ---- events ---------------------------------------------------------------------------------------
  const ACTIONS = new Map([
    [STEP.ARRIVAL, arrival], [STEP.ARRIVAL_END, arrivalEnds],
    [STEP.ENTRY_SCENE, guardScene], [STEP.CITIZEN_SCENE, guardScene], [STEP.GUARD_SCENE, guardScene],
    [STEP.MAISA_KILLS, maisaStrikes], [STEP.FIGHT, (player) => guardFight(player)],
    [STEP.FINALE_SCENE, finale], [STEP.PAN_ENTRY, panEntry], [STEP.CITIZENS_APPROACH, citizensApproach],
    [STEP.PAN_CAMP, panCamp], [STEP.OSMAN_VISIBLE, osmanVisible], [STEP.MAISA_WALKS, maisaWalks],
    [STEP.GROUND_SHAKES, groundShakes], [STEP.AKH_FIGHT, (player) => akhFight(player)],
    [STEP.ENDING_SCENE, ending], [STEP.PAN_BRIDGE, panBridge], [STEP.COMPLETE, endingEnds],
  ]);
  api.onCustomEvent("bcs:action", ({ player, stepId }) => {
    if (!player) return;
    const next = segments.get(stepId);
    if (next) {
      segments.delete(stepId);
      return next(player);
    }
    ACTIONS.get(stepId)?.(player);
  });
  api.onCustomEvent("bcs:cue", ({ player, cue }) => {
    if (cue === "guard-wakes") guardWakes(player);
    if (cue === "guard-restart") common.later(player, 1, () => guardFight(player, true));
  });
  api.onCustomEvent("bcs:osman-departs", ({ player }) => osmanDeparts(player));
  api.onCustomEvent("bcs:restart-akh", ({ player }) => akhFight(player, true));
  api.onCustomEvent("bcs:restart-arrival", ({ player }) => arrival(player));
  // Ours: the aftermath cut off (a logout at 20) plays again in its own copy from Maisa outside the necropolis.
  api.onCustomEvent("bcs:restart-aftermath", ({ player }) => {
    if (playing.has(player)) return;
    const state = begin(player, "aftermath");
    Scenes.hold(player);
    emptyBox(player);
    fade(player, true);
    at(player, state, 2, () => aftermath(player, state, true));
  });
  api.onCustomEvent("bcs:restart-camp", ({ player }) => {
    if (playing.has(player)) return;
    const state = begin(player, "finale");
    Scenes.hold(player);
    fade(player, true);
    at(player, state, 2, () => {
      open(player, state, CAMP);
      camp(player, state);
    });
  });

  // The fire's way out of the Akh fight (loc 44026): "Are you sure you want to leave?"; Yes leaves the copy (the Wiki:
  // Osman outside the camp starts the fight again).
  api.onBeforeObjectInteraction((event) => {
    const { player, objectId } = event;
    if (!player || event.handled || objectId !== common.LOC.FIRE_ESCAPE) return;
    if (playing.get(player)?.kind !== "akh") return;
    event.handled = true;
    talk.play(player, V.ESCAPE_FIRE, { npcId: NPC.OSMAN });
  });
  // Ours (no recording clicks it): the fire's Leave after the Akh (44027, t9105) takes the player out to the camp; Osman
  // there finishes the talk (osmanDepartsOutside).
  api.onBeforeObjectInteraction((event) => {
    const { player, objectId } = event;
    if (!player || event.handled || objectId !== common.LOC.FIRE_LEAVE || playing.get(player)?.kind !== "osman") return;
    event.handled = true;
    Scenes.end(player, false);
    player.getPacketSender().sendVarbit(common.VARBIT.MULTIWAY, 0);
    player.moveTo(new Location(...CAMP.exit));
  });
  api.onCustomEvent("npc-dialogue:choice", (choice) => {
    const { player } = choice;
    if (!player || choice.playing?.variant !== V.ESCAPE_FIRE || choice.option !== "Yes.") return;
    const state = playing.get(player);
    if (state?.kind !== "akh") return;
    Scenes.end(player, false);
    player.moveTo(new Location(...CAMP.exit));
  });

  /**
   * Each scene goes on only from its lines' continues, so its clicks are held. Not in the fights, nor with Osman after
   * the Akh, where the player is free.
   */
  holdSceneClicks(api, (player) => {
    const state = playing.get(player);
    return !!state && !state.fight && state.kind !== "osman";
  });

  api.onNpcDeath((event) => {
    const npc = event.npc;
    for (const [player, state] of playing) {
      if (state.fight?.guard === npc && !state.fight.over) {
        // A tick longer than the aftermath's copy is away: the copy, or whatever else ends the scene, takes him.
        event.remains = { ticks: 4 };
        return guardDefeated(player, state);
      }
      if (state.fight?.akh === npc) return akhDefeated(player, state);
    }
  });

  /** Out of a fight copy any other way: the fight is fled (stage kept; Maisa or Osman starts it again). */
  function sceneEnded(player, scene, logout) {
    const state = playing.get(player);
    if (!state || state.scene !== scene || state.done) return;
    playing.delete(player);
    common.endSceneWalk(player);
    talk.setHeads(player, null);
    Scenes.restoreTabs(player);
    if (state.kind === "osman") player.getPacketSender().sendVarbit(common.VARBIT.MULTIWAY, 0);
    if (state.kind === "guard" && state.fight && !logout) talk.play(player, V.GUARD_FLEE, { npcId: NPC.HEADGUARD });
    if (state.kind === "akh") {
      api.emitCustomEvent("bcs:akh-ended", { player });
      player.getPacketSender().sendVarbit(common.VARBIT.MULTIWAY, 0);
    }
  }

  return {
    Scenes, playing, arrival, guardScene, guardFight, finale, akhFight, ending,
    inFight: (player) => !!playing.get(player)?.fight,
    stateOf: (player) => playing.get(player),
  };
}

module.exports = { createScenes, copyAround, ARRIVAL, GUARD_SCENE, AFTERMATH, FINALE, CAMP, ENDING, RECOVERY_ATTRIBUTE };
