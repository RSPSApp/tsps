/**
 * The Falador guards cutscene: the trolley used on the statue of Saradomin in Falador's square, as
 * the user's capture GardenOfTraquility (rev 243) plays it. Ticks count from the click (capture
 * tick 6513); the timing table is data/cutscenes.json "falador".
 *
 * - 0: the screen fades out (busy from 6514); the player is held.
 * - 3 (6516): the cutscene starts in a copy of the square and the north gate (3 x 6 chunks from
 *   2952,3368, every plane) with the player on 2964,3381: cutscene_status, the minimap off, the menus
 *   hidden, the scene settings, the side tabs closed; Billy (garden_cutscene_guard_1) on 2964,3396 and
 *   Bob (garden_cutscene_guard_2) on 2967,3396, both facing north; silence and jingle 26
 *   ("tranquility cutscene").
 * - 4 (6517): the player's thought, held, the fade in and the camera on the statue; 8 and 11 the
 *   camera pans north to the gate. 20 (6533): message box 3Syn3c, held.
 * - 26-124 (6539-6637): the guards' eighteen lines, held, each spoken overhead in the capture's
 *   parts; the camera cuts to the speaker; Billy yawns (26), says no (53) and shrugs (83), Bob laughs
 *   (34). 91-92 (6604-6605): message box 4tTaSS over the player pushing the statue
 *   (garden_statue_push_for_cutscene, sound 1126). 100 and 108: blank boxes. 101 (6614): the player
 *   is moved to 2970,3398 (126: 2970,3394) and the aggressor appears at 2966,3410 and walks south to
 *   2967,3400 in the recorded steps (102-127).
 * - 135 (6648): the fade out; 138 (6651): the real map, the player on 2965,3382, the cast gone; the
 *   cutscene settings stay on behind the fade until 144 (6657), when they come off with the tabs,
 *   the camera reset and the fade in. Live ends the scene before the rest of the transcript (the killings)
 *   (the Wiki's bug note, step SOKMDa): so does this.
 * - 146 (6659): garden_cutscene_billybob (962) = 1 (`onSeen`); the player steps east and turns west
 *   (147), picks up (150, human_pickupfloor); 152 (6665): the trolley leaves the inventory and stands
 *   on 2965,3382, sound 1130 (`onTrolley`); the player walks round to 2965,3380 (153-156), faces the
 *   statue (157), pushes it (158, garden_statue_push); 159 (6672): garden_trolley_varbit (965) = 1,
 *   garden_saradomin_statue_varbit (963) = 1, the hint arrow on the trolley and busy off (`onDone`).
 */
const { createQuestScenes } = require("../QuestScenes");
const { DATA, stepsBetween, createCutscene } = require("./Cutscene.GardenOfTranquillity");

const SCENE = "garden-of-tranquillity:falador";
const EXIT_ATTRIBUTE = "garden-of-tranquillity:falador-scene-exit";
const VARIANT = "pushing-the-statues-statue-of-saradomin-falador";
const BLANK_BOX = " ";

/**
 * `deps.onSeen(player)` at 146, `deps.onTrolley(player)` at 152 and `deps.onAbort(player, logout)` when the
 * scene stops before its end (a logout or a death): see the header for what each stands for.
 */
module.exports = function createFaladorScene(api, deps = {}) {
  const { Location } = api.core;
  const D = DATA.falador;
  const T = D.T;
  const Scenes = createQuestScenes(api, { onEnd: sceneEnded, recoveryAttribute: EXIT_ATTRIBUTE });
  const cut = createCutscene(api, Scenes);
  /** Players between the click and the trolley loaded, and their state. */
  const playing = new Map();
  /** Players the scene itself is putting back on the real map (138). */
  const leaving = new WeakSet();

  /** The transcript's part: the thought, the two boxes and the guards' lines, from ddEalu to the bug note. */
  function script() {
    const steps = stepsBetween(api, VARIANT, D.steps.from, D.steps.to);
    const thought = steps.find((step) => typeof step.player === "string");
    const lines = steps.filter((step) => step.type === "line");
    const boxes = new Map(steps.filter((step) => step.type === "message").map((step) => [step.id, step.text]));
    if (!thought) throw new Error(`${VARIANT}: no thought line`);
    return { thought: thought.player, lines, boxes };
  }

  /** Plays the scene from the click; false while it already plays. */
  function play(player, onDone) {
    if (playing.has(player)) return false;
    const words = script();
    const state = { scene: null, cast: {}, onDone };
    playing.set(player, state);
    cut.closeChat(player);
    player.getMovementQueue().reset().setBlockMovement(true);
    Scenes.fade(player, true);
    Scenes.later(player, T.open, () => open(player, state, words));
    return true;
  }

  function open(player, state, words) {
    if (playing.get(player) !== state) return;
    const scene = Scenes.open(player, SCENE, D.bounds, {}, { instance: D.instance, at: D.at, exit: D.back });
    state.scene = scene;
    Scenes.controls(player, true, true);
    cut.sceneVars(player, true);
    Scenes.hideTabs(player);
    player.getPacketSender().sendSong(D.song).sendJingle(D.jingle);
    for (const [key, actor] of Object.entries(D.actors)) {
      if (actor.spawn) continue;
      state.cast[key] = Scenes.actor(scene, cut.npc(actor.npc), actor.tile, actor.face);
    }
    const at = (tick, action) => Scenes.later(scene, tick - T.open, action);
    at(D.thought.t, () => cut.heldThought(player, words.thought, cut.seq(D.thought.anim)));
    for (const box of D.boxes) at(box.t, () => cut.heldBox(player, box.blank ? BLANK_BOX : words.boxes.get(box.step)));
    for (const [key, actor] of Object.entries(D.actors)) {
      if (actor.spawn) at(actor.spawn, () => { state.cast[key] = Scenes.actor(scene, cut.npc(actor.npc), actor.tile, actor.face); });
    }
    cut.schedule(player, scene, T.open, state.cast, D.events);
    cut.speak(player, scene, T.open, state.cast, D.cameras, words.lines, D.lines);
    at(T.endFade, () => Scenes.fade(player, true));
    at(T.back, () => back(player, state));
  }

  /** The real map behind the fade (138); the cutscene settings come off at 144. */
  function back(player, state) {
    leaving.add(player);
    Scenes.end(player, false, { release: false });
    leaving.delete(player);
    player.moveTo(new Location(...D.back));
    player.getMovementQueue().reset().setBlockMovement(true);
    const at = (tick, action) => Scenes.later(player, tick - T.back, action);
    at(T.release, () => {
      cut.release(player);
      // The trolley's loading is still scripted (busy until 159).
      player.getMovementQueue().setBlockMovement(true);
    });
    at(T.seen, () => deps.onSeen?.(player));
    at(T.trolley, () => deps.onTrolley?.(player));
    cut.schedule(player, player, T.back, {}, D.after);
    at(T.done, () => finish(player, state));
  }

  function finish(player, state) {
    if (playing.get(player) !== state) return;
    playing.delete(player);
    player.getMovementQueue().setBlockMovement(false);
    state.onDone?.(player);
  }

  /** A logout or death in the copy: the player is back at the statue (the exit), the scene's settings put back. */
  function sceneEnded(player, scene, logout) {
    if (scene?.name !== SCENE || leaving.has(player)) return;
    cut.sceneVars(player, false);
    if (!logout) {
      cut.closeChat(player);
      Scenes.restoreTabs(player);
      Scenes.closeFade(player);
    }
    abort(player, logout);
  }

  function abort(player, logout) {
    if (!playing.has(player)) return;
    playing.delete(player);
    Scenes.cancel(player);
    player.getMovementQueue().setBlockMovement(false);
    deps.onAbort?.(player, logout);
  }

  /** A logout before the copy opens or after it closes (before 159) leaves nothing pending. */
  function loggedOut({ player }) {
    if (player && !Scenes.get(player)) abort(player, true);
  }

  api.onPlayerLogout(loggedOut);

  return { play, isPlaying: (player) => playing.has(player), T, SCENE };
};
