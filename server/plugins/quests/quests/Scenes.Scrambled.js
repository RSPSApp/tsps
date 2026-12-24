/**
 * Scrambled!: the egg's fall, the judging and the ending, each in a copy of the temple as live
 * rebuilds it, and the short fade a King's man or an egg gets when handed over. Timings are
 * capture 3072's ticks (cross-checked with 1106); tiles are source tiles.
 *
 * A cutscene is driven by its transcript: the quest calls in from a line or an action, and the
 * action's `resume` carries the words on once the pictures have played.
 */
const { createQuestScenes } = require("../QuestScenes");

const EXIT_ATTRIBUTE = "scrambled:scene-exit";
const VARBIT_MINIMAP_STATE = 6719;
const MINIMAP_OFF = 2;
const INSTANCE = { sourceChunk: [149, 389] };
const BOUNDS = [[1225, 1270, 3145, 3200, 0]];
/** Ticks with no chatbox before a cutscene's talk counts as shut (ours; no capture closes one). */
const SHUT_TICKS = 8;

const ALAN_CUTSCENE_NPC_ID = 14476;
const ALAN_PROUD_NPC_ID = 14477; // scrambled_alan_cutscene_alt, hands on hips
const EGG_VISIBLE_NPC_ID = 14487;
const EGG_SPLAT_NPC_ID = 14488;
const MEN_NPC_IDS = [14506, 14507, 14508]; // Nezketi, Kauayotl, Acatzin, cutscene forms
/** The set-up eggs, left to right: [whole, broken, splat animation]. */
const JUDGED_EGGS = [
  { whole: 14490, broken: 14491, animation: 12309, x: 1246 }, // chicken
  { whole: 14492, broken: 14493, animation: 12308, x: 1247 }, // dragon
  { whole: 14494, broken: 14495, animation: 12310, x: 1248 }, // jaguar
];
const EGG_SPLAT_ANIMATION = 12308;
const ALAN_ARRIVES_ANIMATION = 12316;
const ALAN_FALL_ANIMATION = 12314;
const ALAN_FALL_SOUND = 10518;
const CROWD_SHOUT = "Bollocks.";
/** The player's walk behind Alan to the top of the steps is at walking pace, whatever their run setting. */
const POSE_WALK = "scrambled:alan-poses";

const EGG_SHOT = [[1251, 3165, 340], [1246, 3168, 140]];
const WIDE_SHOT = [[1247, 3163, 370], [1247, 3196, 20]];
const PORTRAIT_SHOT = [[1249, 3167, 360], [1247, 3162, 300]];
const JUDGED_SHOTS = JUDGED_EGGS.map(({ x }) => [[x, 3168, 225], [x, 3170, 215]]);

module.exports = function createScrambledScenes(api, { names }) {
  const { Animation, Direction, Location, Sound, Sounds } = api.core;
  const Scenes = createQuestScenes(api, { recoveryAttribute: EXIT_ATTRIBUTE });
  /** The running cutscene per player: { kind, scene, cast }. */
  const playing = new WeakMap();

  const later = (key, ticks, callback) => (ticks ? Scenes.later(key, ticks, callback) : callback());
  const kind = (player) => playing.get(player)?.kind ?? null;
  const minimap = (player, state) => player.getPacketSender().sendVarbit(VARBIT_MINIMAP_STATE, state);

  /** Fade to black and take the controls, as every cutscene starts. */
  function blackOut(player, name) {
    playing.set(player, { kind: name, scene: null, cast: {} });
    Scenes.fade(player, true);
    Scenes.controls(player, true, true);
    Scenes.hideTabs(player);
  }

  function openCopy(player, at) {
    const current = playing.get(player);
    current.scene = Scenes.open(player, `scrambled-${current.kind}`, BOUNDS, {}, {
      instance: INSTANCE, at: [...at, 0], exit: [...at, 0],
    });
    // Opening ends any earlier scene, which hands the controls back.
    Scenes.controls(player, true, true);
    return current;
  }

  /** Back to the real map at `at`, with the controls, camera and tabs returned. */
  function leave(player, at) {
    player.setWalkOnly?.(POSE_WALK, false);
    Scenes.end(player, false);
    playing.delete(player);
    Scenes.restoreTabs(player);
    if (at) player.moveTo(new Location(at[0], at[1], 0));
  }

  /** A talk shut while a cutscene waits on it would hold the player for good. */
  function watch(player, current, shut) {
    let idle = 0;
    const check = () => {
      if (playing.get(player) !== current) return;
      idle = Scenes.chatOpen(player) ? 0 : idle + 1;
      if (idle >= SHUT_TICKS) return shut();
      Scenes.later(current.scene, 1, check);
    };
    Scenes.later(current.scene, 1, check);
  }

  function shot(player, [from, to]) {
    Scenes.camera(player, from, to);
  }

  function menCast(scene) {
    return [1245, 1248, 1249].map((x, index) => Scenes.actor(scene, MEN_NPC_IDS[index], [x, 3167, 0], [x, 3172]));
  }

  // --- The egg's fall --------------------------------------------------------

  function intro(player, resume, shut) {
    blackOut(player, "intro");
    later(player, 2, () => {
      const current = openCopy(player, [1247, 3167]);
      const { scene, cast } = current;
      cast.alan = Scenes.actor(scene, ALAN_CUTSCENE_NPC_ID, [1247, 3166, 0], [1247, 3170]);
      cast.egg = Scenes.actor(scene, EGG_VISIBLE_NPC_ID, [1247, 3170, 0], [1247, 3165]);
      Scenes.face(player, [1247, 3164]);
      later(scene, 1, () => {
        names.start(cast.egg);
        shot(player, EGG_SHOT);
      });
      later(scene, 2, () => Scenes.fade(player, false));
      later(scene, 4, () => {
        resume();
        watch(player, current, shut);
      });
    });
  }

  /** Alan heads off down the steps and the player turns to the egg. */
  function alanLeaves(player) {
    const current = playing.get(player);
    if (current?.kind !== "intro" || !current.scene) return;
    Scenes.walk(current.cast.alan, [1247, 3146, 0]);
    later(current.scene, 1, () => names.rename(current.cast.egg));
    later(current.scene, 5, () => Scenes.face(player, [1247, 3170]));
  }

  function eggFalls(player, resume) {
    const current = playing.get(player);
    if (current?.kind !== "intro" || !current.scene) return resume();
    const { scene, cast } = current;
    later(scene, 2, () => {
      names.rename(cast.egg);
      cast.egg.performAnimation(new Animation(EGG_SPLAT_ANIMATION));
    });
    later(scene, 7, () => cast.egg.setNpcTransformationId(EGG_SPLAT_NPC_ID));
    later(scene, 9, resume);
  }

  /** `fallen` records the fall as the screen goes black. */
  function introEnds(player, fallen) {
    later(player, 1, () => {
      fallen();
      Scenes.fade(player, true);
    });
    later(player, 3, () => leave(player, [1247, 3167]));
    later(player, 5, () => Scenes.fade(player, false));
  }

  // --- The judging -----------------------------------------------------------

  function judging(player, talk, shut) {
    later(player, 1, () => blackOut(player, "judging"));
    later(player, 3, () => {
      const current = openCopy(player, [1246, 3167]);
      const { scene, cast } = current;
      cast.men = menCast(scene);
      cast.eggs = JUDGED_EGGS.map((egg) => Scenes.actor(scene, egg.whole, [egg.x, 3170, 0], [egg.x, 3165]));
      Scenes.face(player, [1246, 3172]);
      later(scene, 1, () => shot(player, WIDE_SHOT));
      later(scene, 2, () => Scenes.fade(player, false));
      later(scene, 4, () => {
        talk();
        watch(player, current, shut);
      });
    });
  }

  /** A close-up of one of the three eggs, or with no index the whole table. */
  function judgingShot(player, egg) {
    if (kind(player) === "judging") shot(player, egg === undefined ? WIDE_SHOT : JUDGED_SHOTS[egg]);
  }

  /** All three eggs fall and everyone says the same thing; `broken` records it. */
  function eggsFall(player, resume, broken) {
    const current = playing.get(player);
    if (current?.kind !== "judging" || !current.scene) {
      broken();
      return resume();
    }
    const { scene, cast } = current;
    const shout = () => cast.men.forEach((man) => man?.forceChat(CROWD_SHOUT));
    later(scene, 2, () => JUDGED_EGGS.forEach((egg, i) => cast.eggs[i]?.performAnimation(new Animation(egg.animation))));
    later(scene, 7, () => JUDGED_EGGS.forEach((egg, i) => cast.eggs[i]?.setNpcTransformationId(egg.broken)));
    later(scene, 9, () => {
      player.forceChat(CROWD_SHOUT);
      shout();
    });
    later(scene, 11, shout);
    later(scene, 12, () => {
      broken();
      Scenes.fade(player, true);
      later(player, 2, () => leave(player, [1247, 3167]));
      later(player, 4, () => Scenes.fade(player, false));
      later(player, 6, resume);
    });
  }

  // --- The ending ------------------------------------------------------------

  function finale(player, talk, shut) {
    blackOut(player, "finale");
    later(player, 2, () => {
      const current = openCopy(player, [1246, 3167]);
      const { scene, cast } = current;
      cast.men = menCast(scene);
      cast.egg = Scenes.actor(scene, EGG_VISIBLE_NPC_ID, [1247, 3170, 0], [1247, 3165]);
      Scenes.face(player, [1247, 3170]);
      later(scene, 1, () => {
        names.start(cast.egg);
        shot(player, WIDE_SHOT);
      });
      later(scene, 2, () => Scenes.fade(player, false));
      later(scene, 4, () => {
        talk();
        watch(player, current, shut);
      });
    });
  }

  /** The three men walk away and Alan comes up the steps. */
  function alanReturns(player, resume) {
    const current = playing.get(player);
    if (current?.kind !== "finale" || !current.scene) return resume();
    const { scene, cast } = current;
    cast.men.forEach((man, i) => Scenes.walk(man, [[1245, 1248, 1249][i], 3163, 0]));
    later(scene, 8, () => Scenes.fade(player, true));
    later(scene, 11, () => {
      cast.men.forEach((man) => Scenes.removeActor(scene, man));
      cast.alan = Scenes.actor(scene, ALAN_CUTSCENE_NPC_ID, [1247, 3162, 0], [1247, 3170]);
      shot(player, EGG_SHOT);
    });
    later(scene, 12, () => Scenes.walk(cast.alan, [1247, 3166, 0]));
    later(scene, 13, () => Scenes.fade(player, false));
    later(scene, 16, () => {
      player.setPositionToFace(cast.alan.getLocation());
      cast.alan.setPositionToFace(player.getLocation());
    });
    later(scene, 17, resume);
  }

  /**
   * Alan leads the way back to the top of the steps and strikes a pose there, his back to the
   * player, so he falls down them. Capture 3072 (ticks 3146-3149): he steps south from (1247, 3166)
   * to (1247, 3162), one tile a tick, and the player sets off a tick behind him at walking pace to
   * (1247, 3164); both end facing the steps. A player who ran, or set off with him, stood in his way:
   * he stopped a tile on, and the player stood below him facing back up the hill (#8253).
   */
  function alanPoses(player) {
    const current = playing.get(player);
    if (current?.kind !== "finale" || !current.cast.alan) return;
    const { scene, cast } = current;
    Scenes.walk(cast.alan, [1247, 3162, 0]);
    later(scene, 2, () => {
      player.setWalkOnly?.(POSE_WALK, true);
      player.getMovementQueue().setBlockMovement(false);
      Scenes.walk(player, [1247, 3164, 0]);
    });
    // Live poses him on his last step. Here a new type re-adds him, which would jump a walker to his
    // tile, facing his spawn direction: so he poses a tick later, standing, and faces down the steps.
    later(scene, 5, () => {
      player.setWalkOnly?.(POSE_WALK, false);
      player.getMovementQueue().setBlockMovement(true);
      cast.alan.setFace(Direction.SOUTH);
      cast.alan.setNpcTransformationId(ALAN_PROUD_NPC_ID);
      cast.alan.performAnimation(new Animation(ALAN_ARRIVES_ANIMATION));
      shot(player, PORTRAIT_SHOT);
    });
  }

  function alanFalls(player, resume) {
    const current = playing.get(player);
    if (current?.kind !== "finale" || !current.cast.alan) return resume();
    const { scene, cast } = current;
    later(scene, 2, () => cast.alan.performAnimation(new Animation(ALAN_FALL_ANIMATION)));
    later(scene, 5, () => Sounds.sendSound(player, new Sound(ALAN_FALL_SOUND, 1, 0, 0)));
    later(scene, 6, () => Scenes.removeActor(scene, cast.alan));
    later(scene, 9, resume);
  }

  /** `settle` puts the world right behind the black screen, `complete` hands over the reward. */
  function finaleEnds(player, settle, arrive, complete) {
    later(player, 1, () => {
      Scenes.fade(player, true);
      later(player, 2, () => {
        leave(player, [1247, 3164]);
        arrive();
      });
      later(player, 4, () => Scenes.fade(player, false));
      later(player, 6, complete);
      settle();
    });
  }

  // --- A hand-over ------------------------------------------------------------

  /**
   * The screen blinks while a King's man leaves or an egg is set up: black `fadeAt` ticks on,
   * `apply` behind it, back four ticks later. Returns the ticks until the screen is back.
   */
  function handOver(player, apply, fadeAt = 0) {
    later(player, fadeAt, () => Scenes.fade(player, true));
    later(player, fadeAt + 1, () => minimap(player, MINIMAP_OFF));
    later(player, fadeAt + 3, apply);
    later(player, fadeAt + 4, () => {
      Scenes.fade(player, false);
      minimap(player, 0);
    });
    return fadeAt + 4;
  }

  /** Logout or death: drop the pending ticks and give the screen back. */
  function cancel(player, logout = false) {
    player.setWalkOnly?.(POSE_WALK, false);
    Scenes.cancel(player);
    if (Scenes.get(player)) Scenes.end(player, logout);
    else if (playing.has(player)) {
      Scenes.closeFade(player);
      Scenes.controls(player, false);
      player.getPacketSender().sendCameraReset();
    }
    if (playing.delete(player) && !logout) Scenes.restoreTabs(player);
  }

  return {
    kind, intro, alanLeaves, eggFalls, introEnds, judging, judgingShot, eggsFall,
    finale, alanReturns, alanPoses, alanFalls, finaleEnds, handOver, cancel, later,
  };
};
