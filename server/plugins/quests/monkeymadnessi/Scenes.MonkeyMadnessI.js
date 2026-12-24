/**
 * Monkey Madness I's staged moments: the chapter plaques, the "Meanwhile..." cards, the faded trips
 * (hangar, boat, glider), the gliders unfolding and the three cutscenes.
 *
 * Source: rsprox capture local 1003132 (rev 243, one whole run of the quest). Ticks below are that
 * recording's, counted from the continue that starts each scene:
 *
 * - Every ordinary trip: fade out, four ticks later the teleport, four more the fade in.
 * - Waydar's flight (tick 1380): the glider map over a 20-cycle fade, the landing a tick later, the
 *   fade in four ticks after that.
 * - A cutscene (ticks 1600, 6579, 8259): the card opens over the fade out; five ticks later the player
 *   stands in a copy of the map with the cutscene state on; four more ticks and the camera moves, the
 *   screen fades in and the first line shows. After the last line: fade out, four ticks to the real
 *   landing tile, four to the fade in and four to the next chapter's plaque.
 * - The gliders unfold (ticks 1275-1305) with no lines at all.
 *
 * The words of the lines are the transcript's: the scene holds the conversation with the action's
 * `wait`, and the transcript's `end` step closes the scene.
 */
const { createQuestScenes } = require("../QuestScenes");
const { aboard, died } = require("../../world/Landing");
const CameraShake = require("../../interface/CameraShake.plugin");

const SCENE_EXIT_ATTRIBUTE = "monkey-madness-i:scene-exit";

/** mm_message: the title line, four red lines below it and the button. */
const PLAQUE = Object.freeze({
  lines: Array.from({ length: 12 }, (_, index) => index + 1),
  title: 3, // mm_message:mm_ms2
  card: 6, // mm_message:mm_ms5
  body: [5, 6, 7, 8], // mm_message:mm_ms4-mm_ms7
  button: 14, // mm_message:mm_upright
  titleColour: 32767,
  bodyColour: 30653,
});
const CARD_JINGLE = 135; // "mm message"
const CHAPTER_JINGLE = 136; // "mm title"
const OOKS_SOUND = 1679;
/** The plaque breaks its sentence over two lines. "himself" is the recorded (he/him) player's. */
const CHAPTERS = Object.freeze({
  1: ["In which our hero finds {self} drawn back into Glough's web", "of deception and deceit."],
  2: ["In which our hero finds {self} engaging in severe quantities", "of monkey business."],
  3: ["In which our hero finds {self} contending with life as a", "monkey."],
  4: ["The Final Battle", ""],
});
const SELF = ["himself", "herself", "themselves"];

const GLIDER_MAP = 138;
const PILOT_JOURNEY_VARP = 153;
/** pilot_journey (from << 14 | to) as Waydar's flight from the hangar to Crash Island sends it. */
const WAYDAR_JOURNEY = 147464;
const FLIGHT_COLOUR = 1512708;
const FLIGHT_CYCLES = 20;

const FADE_TICKS = 4;
/** From the fade out to the copy of the map, and from there to the camera and the first line. */
const STAGE_TICKS = 5;

const WAYDAR = 6675; // mm_waydar_1op
const DAERO = 1444; // mm_daero_1op
const CARANOCK = 1460;
const FOREMAN = 1429;
const AWOWOGEI = 5264;
const SHARK = 1830;
const SEABIRD = 281;

const RATES = Object.freeze({ rate: 232, rate2: 232 });
const PANEL_RATES = Object.freeze({ rate: 232, rate2: 100 });
const SLOW = Object.freeze({ rate: 1, rate2: 1 });
const SUSPICIOUS = 308; // the shipyard cutscene's track

/** Live copies 13 x 13 chunks around the player; `at` sits in the middle of them. */
const around = ([x, y]) => [(x >> 3) - 6, (y >> 3) - 6];
const box = ([x, y, z]) => [[x - 20, x + 20, y - 20, y + 20, z]];

const CUTSCENES = Object.freeze({
  karamja: {
    card: "Meanwhile, far away in Karamja...",
    at: [2596, 4581, 0],
    music: SUSPICIOUS,
    actors: [
      { id: FOREMAN, at: [2603, 4582, 0], face: [2603, 4581] },
      { id: CARANOCK, at: [2603, 4580, 0], face: [2603, 4581] },
      { id: SHARK, at: [2604, 4577, 0], wander: 2 },
      { id: SHARK, at: [2607, 4577, 0], wander: 2 },
      { id: SEABIRD, at: [2593, 4588, 0], wander: 3 },
      { id: SEABIRD, at: [2608, 4576, 0], wander: 3 },
    ],
    camera: { move: [2599, 4581, 400], look: [2609, 4581, 160] },
    chapter: 2,
  },
  waydar: {
    card: "Meanwhile, somewhere far below the Ape Atoll...",
    at: [2671, 4572, 0],
    actors: [
      { id: WAYDAR, at: [2670, 4559, 0], face: [2670, 4558] },
      { id: CARANOCK, at: [2672, 4559, 0], face: [2672, 4558] },
    ],
    camera: { move: [2671, 4568, 600], look: [2671, 4559, 160] },
    chapter: 3,
  },
  alliance: {
    card: "Somewhere far below the Ape Atoll...",
    at: [2671, 4572, 1],
    actors: [
      { id: AWOWOGEI, at: [2678, 4579, 1], face: [2677, 4579] },
      { id: CARANOCK, at: [2677, 4580, 1], face: [2678, 4579] },
      { id: WAYDAR, at: [2677, 4578, 1], face: [2678, 4579] },
    ],
    camera: { move: [2671, 4580, 600], look: [2677, 4579, 160] },
    chapter: 4,
  },
});

/** The panel's low rumble and the four gliders, with the tick (from the last piece) each unfolds on. */
const GLIDERS = Object.freeze({
  text: "As you slide the final piece into place you begin to hear a low rumbling sound...",
  shake: 10,
  rumble: { id: 1686, loops: 5, delay: 15 },
  stage: 3,
  curtain: 11,
  at: [2585, 4507, 0],
  actors: [
    { id: WAYDAR, at: [2585, 4511, 0], face: [2584, 4512] },
    { id: DAERO, at: [2583, 4510, 0], face: [2582, 4511] },
  ],
  camera: { move: [2585, 4505, 600], look: [2576, 4521, 350] },
  pan: { tick: 12, to: [2586, 4510, 550] },
  unfold: [[12, 4510], [13, 4514], [14, 4518], [15, 4526]],
  x: 2576,
  animation: 1410, // m_glider_unfold
  sound: 1689,
  fadeOut: 22,
  land: 25,
  fadeIn: 30,
});

module.exports = function createMonkeyMadnessScenes(api, { hangar }) {
  const { Animation, CacheDefinitions, GameObject, StatementDialogue } = api.core;
  const Scenes = createQuestScenes(api, { onEnd: sceneEnded, recoveryAttribute: SCENE_EXIT_ATTRIBUTE });
  const MESSAGE = CacheDefinitions.getInterfaceId("mm_message");
  if (MESSAGE == null) throw new Error("Monkey Madness I: the cache has no mm_message interface");
  const AREA_SOUND_VOLUME_VARP = 872; // option_areasounds
  const component = (child) => (MESSAGE << 16) | child;
  /** player -> the cutscene on their screen: { spec, done, finishing }. */
  const playing = new Map();
  /** Players held still between a fade out and its landing. */
  const travelling = new Set();

  // ==========================================================================
  // Plaques and cards
  // ==========================================================================

  function silence(player, jingle) {
    player.getPacketSender().sendJingle(jingle);
  }

  function clearMessage(player) {
    const sender = player.getPacketSender();
    sender.sendString("", component(PLAQUE.button));
    for (const line of PLAQUE.lines) sender.sendString("", component(line));
  }

  function write(player, line, text, colour) {
    player.getPacketSender().sendInterfaceColour(component(line), colour);
    player.getPacketSender().sendString(text, component(line));
  }

  /** The chapter's title plaque, closed by the player. */
  function plaque(player, chapter) {
    const appearance = player.getAppearance?.();
    const pronouns = appearance?.getPronouns?.() ?? (appearance?.isMale?.() === false ? 1 : 0);
    const [first, second] = CHAPTERS[chapter].map((line) => line.replace("{self}", SELF[pronouns] ?? SELF[2]));
    silence(player, CHAPTER_JINGLE);
    clearMessage(player);
    write(player, PLAQUE.title, `Monkey Madness: Chapter ${chapter}`, PLAQUE.titleColour);
    ["", first, second, ""].forEach((text, index) => write(player, PLAQUE.body[index], text, PLAQUE.bodyColour));
    player.getPacketSender().sendString("Close Window", component(PLAQUE.button));
    player.getPacketSender().sendSoundEffect(OOKS_SOUND, 1, 0, 255);
    player.getPacketSender().sendInterface(MESSAGE);
  }

  /** The one-line card shown while the screen goes black. */
  function card(player, text) {
    silence(player, CARD_JINGLE);
    Scenes.fade(player, true);
    clearMessage(player);
    write(player, PLAQUE.card, text, PLAQUE.titleColour);
    player.getPacketSender().sendInterface(MESSAGE);
  }

  function closeCard(player) {
    if (player.getInterfaceId?.() === MESSAGE) player.getPacketSender().closeInterface(MESSAGE);
  }

  // ==========================================================================
  // Trips
  // ==========================================================================

  function holdStill(player, held) {
    player.getMovementQueue().reset().setBlockMovement(held);
    if (held) travelling.add(player);
    else travelling.delete(player);
  }

  /**
   * A faded trip: out, the teleport four ticks on, in again four ticks later. `landed` runs with the
   * teleport and `arrived` with the fade in. `teleportTicks`/`fadeInTicks` for the trips live paces otherwise.
   */
  function travel(player, to, { landed, arrived, teleportTicks = FADE_TICKS, fadeInTicks = FADE_TICKS } = {}) {
    if (travelling.has(player) || playing.has(player)) return false;
    const stillAboard = aboard(player);
    holdStill(player, true);
    Scenes.fade(player, true);
    Scenes.later(player, teleportTicks, () => {
      const travelled = stillAboard();
      if (travelled) {
        player.moveTo(to);
        landed?.();
      }
      Scenes.later(player, fadeInTicks, () => {
        Scenes.fade(player, false);
        holdStill(player, false);
        if (travelled) arrived?.();
      });
    });
    return true;
  }

  /** Waydar's glider: the map draws the flight while the screen turns the sky's colour. */
  function fly(player, to, { landed, journey = WAYDAR_JOURNEY } = {}) {
    if (travelling.has(player) || playing.has(player)) return false;
    const sender = player.getPacketSender();
    holdStill(player, true);
    sender.sendConfig(PILOT_JOURNEY_VARP, journey);
    sender.sendInterface(GLIDER_MAP);
    Scenes.fade(player, true, FLIGHT_CYCLES, 255, FLIGHT_COLOUR);
    Scenes.later(player, 1, () => {
      if (!died(player)) {
        player.moveTo(to);
        landed?.();
      }
      Scenes.later(player, FADE_TICKS, () => {
        Scenes.fade(player, false, FLIGHT_CYCLES, 255, FLIGHT_COLOUR);
        if (player.getInterfaceId?.() === GLIDER_MAP) sender.closeInterface(GLIDER_MAP);
        holdStill(player, false);
      });
    });
    return true;
  }

  // ==========================================================================
  // Cutscenes
  // ==========================================================================

  /** The state live sets as a scene starts and clears as it ends (see Scenes.CorsairCurse). */
  function cutsceneState(player, on) {
    const sender = player.getPacketSender();
    Scenes.controls(player, on, true);
    for (const name of ["fov_clamp", "draw_distance_max_override"]) {
      const id = CacheDefinitions.getVarbitId(name);
      if (id != null) sender.sendVarbit(id, on ? 1 : 0);
    }
    const volume = Number(sender.getVarp?.(AREA_SOUND_VOLUME_VARP)) || 0;
    const override = CacheDefinitions.getVarpId("option_areasounds_override");
    const active = CacheDefinitions.getVarpId("areasounds_override");
    if (override != null) sender.sendConfig(override, on ? volume : 0);
    if (active != null) sender.sendConfig(active, on ? 1 : 0);
    for (let axis = 0; axis < 5; axis++) CameraShake.send(sender, "atmospheric", axis, 0, 0, 0);
    if (on) {
      Scenes.hideTabs(player);
      return;
    }
    sender.sendCameraReset();
    Scenes.restoreTabs(player);
  }

  function raise(player, spec, name, exit) {
    const scene = Scenes.open(player, name, box(spec.at), { musicTrack: spec.music ?? null }, {
      instance: { sourceChunk: around(spec.at) }, at: spec.at, exit: [exit.getX(), exit.getY(), exit.getZ()],
    });
    cutsceneState(player, true);
    for (const actor of spec.actors) {
      Scenes.actor(scene, actor.id, actor.at, actor.face, { wanderRadius: actor.wander ?? 0 });
    }
    return scene;
  }

  function aim(player, { move, look }, rates) {
    Scenes.camera(player, move, look, { ...rates, heightRelative: false });
  }

  /**
   * Plays cutscene `name` around the transcript: `resume` carries the conversation on when the screen
   * is back, and finish() (the transcript's `end`) lands the player on `to`. `landed` runs on that
   * tick, so a cutscene cut off by a logout leaves the quest where it was.
   */
  function play(player, name, { to, resume, landed, plaqued }) {
    if (playing.has(player) || travelling.has(player)) return false;
    const spec = CUTSCENES[name];
    const state = { spec, to, landed, plaqued, finishing: false };
    playing.set(player, state);
    const exit = player.getLocation().clone();
    player.getMovementQueue().reset().setBlockMovement(true);
    card(player, spec.card);
    Scenes.later(player, STAGE_TICKS, () => {
      if (playing.get(player) !== state) return;
      raise(player, spec, `monkey-madness-i-${name}`, exit);
      Scenes.later(player, FADE_TICKS, () => {
        if (playing.get(player) !== state) return;
        closeCard(player);
        aim(player, spec.camera, RATES);
        Scenes.fade(player, false);
        resume();
        watch(player, state);
      });
    });
    return true;
  }

  /** Ours: a conversation dropped by anything but its last line still ends the scene, so nobody is stuck in the copy. */
  function watch(player, state) {
    Scenes.later(player, 1, () => {
      if (playing.get(player) !== state || state.finishing) return;
      if (!Scenes.chatOpen(player)) finish(player);
      else watch(player, state);
    });
  }

  /** The last line was continued: out, the landing, in, and the next chapter. */
  function finish(player) {
    const state = playing.get(player);
    if (!state || state.finishing) return false;
    state.finishing = true;
    Scenes.fade(player, true);
    Scenes.later(player, FADE_TICKS, () => {
      if (playing.get(player) !== state) return;
      Scenes.end(player, false, { release: false });
      player.moveTo(state.to);
      state.landed?.();
      Scenes.later(player, FADE_TICKS, () => {
        playing.delete(player);
        cutsceneState(player, false);
        Scenes.fade(player, false);
        Scenes.later(player, FADE_TICKS, () => {
          plaque(player, state.spec.chapter);
          state.plaqued?.();
        });
      });
    });
    return true;
  }

  function isPlaying(player) {
    return playing.has(player) || travelling.has(player);
  }

  // ==========================================================================
  // The gliders unfold
  // ==========================================================================

  /** The panel is solved: the hangar shakes and its four gliders open. `landed` runs back in the hangar. */
  function unfoldGliders(player, landed) {
    if (playing.has(player) || travelling.has(player)) return false;
    const state = { finishing: true };
    const sender = player.getPacketSender();
    const sound = ({ id, loops, delay }) => sender.sendSoundEffect(id, loops, delay, 255);
    const at = (ticks, step) => Scenes.later(player, ticks, () => { if (playing.get(player) === state) step(); });
    playing.set(player, state);
    const exit = player.getLocation().clone();
    player.getMovementQueue().reset().setBlockMovement(true);
    StatementDialogue.send(player, GLIDERS.text, false);
    CameraShake.send(sender, "atmospheric", 0, GLIDERS.shake, 0, 0);
    sound(GLIDERS.rumble);
    Scenes.fade(player, true);
    at(GLIDERS.stage, () => raise(player, GLIDERS, "monkey-madness-i-gliders", exit));
    at(GLIDERS.curtain, () => {
      aim(player, GLIDERS.camera, PANEL_RATES);
      CameraShake.send(sender, "atmospheric", 0, GLIDERS.shake, 0, 0);
      sound(GLIDERS.rumble);
      Scenes.fade(player, false);
    });
    for (const [tick, y] of GLIDERS.unfold) {
      at(tick, () => {
        const glider = new GameObject(0, Scenes.tileFor(player, [GLIDERS.x, y, 0]), 10, 3, player.getPrivateArea());
        sender.sendObjectAnimation(glider, new Animation(GLIDERS.animation));
        sender.sendSoundEffect(GLIDERS.sound, 1, 0, 255);
      });
    }
    at(GLIDERS.pan.tick, () => {
      const [x, y, height] = GLIDERS.pan.to;
      const to = Scenes.tileFor(player, [x, y, 0]);
      sender.sendCameraMoveTo(to.getX(), to.getY(), height, { ...SLOW, heightRelative: false });
    });
    at(GLIDERS.fadeOut, () => Scenes.fade(player, true));
    at(GLIDERS.land, () => {
      Scenes.end(player, false, { release: false });
      player.moveTo(hangar);
      landed();
    });
    at(GLIDERS.fadeIn, () => {
      playing.delete(player);
      closeRumble(player);
      cutsceneState(player, false);
      Scenes.fade(player, false);
    });
    return true;
  }

  function closeRumble(player) {
    const sender = player.getPacketSender();
    const open = sender.getChatboxGroupId?.() ?? -1;
    if (open >= 0) sender.closeInterface(open);
  }

  // ==========================================================================
  // Leaving
  // ==========================================================================

  /** A scene that ended any other way (the player was moved out of the copy) gives the controls back. */
  function sceneEnded(player, _scene, logout) {
    const state = playing.get(player);
    if (!state || (state.finishing && !logout)) return;
    playing.delete(player);
    if (!logout) cutsceneState(player, false);
  }

  function leave({ player }) {
    playing.delete(player);
    if (travelling.delete(player)) player.getMovementQueue().setBlockMovement(false);
    Scenes.cancel(player);
    Scenes.end(player, true);
  }

  api.onPlayerLogout(leave);

  return { Scenes, plaque, travel, fly, play, finish, isPlaying, unfoldGliders, cutsceneState };
};

module.exports._test = { CUTSCENES, GLIDERS, CHAPTERS, SCENE_EXIT_ATTRIBUTE };
