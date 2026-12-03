/**
 * The finale: King Roald and Queen Ellamaria in the finished garden, as the user's capture
 * GardenOfTraquility (rev 243) plays it. Ticks count from the continue on Roald's last line of the
 * talking-to-king-roald Charm branch (capture tick 7831), which is what starts it: live plays it straight on from that talk.
 * The timing table is data/cutscenes.json "finale".
 *
 * - 0: the chat closes and the screen fades out.
 * - 3 (7834): the cutscene starts in a copy of the garden (3 x 5 chunks from 3216,3464, every plane)
 *   with the player on 3230,3493: cutscene_status, the minimap off, the menus hidden, the scene
 *   settings, the side tabs closed; Roald (king_roald_cutscene) on 3230,3494 and Ellamaria
 *   (queen_ellamaria) on 3231,3481, both facing south; silence and jingle 8 ("farming final cutscene").
 * - 4 (7835): the camera high over the gate, the fade in, the camera's slow descent; the player walks
 *   south to 3230,3485 with Roald a tile behind (facing the player) and Ellamaria steps north to 3231,3484.
 * - 8-173 (7839-8004): the transcript's 27 lines from 4QExCc to BlJddi, held, each said overhead in the
 *   capture's parts; the player shows each plant in turn, walking from patch to patch with Roald
 *   following; the player bows (22), Ellamaria beckons (14); at 116 (7947) she slaps him
 *   (garden_queen_slap, garden_slap_hit, sound 1129), at 117 a hitsplat (type 17, 1) with a full health
 *   bar and sound 520, at 118 he thinks (emote_think). The camera cuts as recorded.
 * - 175 (8006): the fade out; 178 (8009): the real map, the player on the tile their copy's tile stands
 *   for (3228,3476); 187 (8018): the cutscene comes off behind the fade (tabs, camera, fade in).
 * - 189 (8020): `onDone(player)`. Live opens Ellamaria's first line after the scene here (the
 *   transcript's steps after BlJddi, `tailSteps`, the player facing her on 3230,3478); the quest
 *   completes on the continue of its fourth line (8032, +201 if each line is clicked at once).
 *
 * Left out: Roald's overhead cry with the hitsplat (7948) is not in the dialogue dump.
 */
const { createQuestScenes } = require("../QuestScenes");
const { DATA, PAGE, stepsBetween, createCutscene } = require("./Cutscene.GardenOfTranquillity");

const SCENE = "garden-of-tranquillity:finale";
const EXIT_ATTRIBUTE = "garden-of-tranquillity:finale-scene-exit";
const VARIANT = "the-garden-of-tranquillity";

/** `deps.onAbort(player, logout)` when the scene stops before its end (a logout or a death). */
module.exports = function createFinaleScene(api, deps = {}) {
  const D = DATA.finale;
  const T = D.T;
  const Scenes = createQuestScenes(api, { onEnd: sceneEnded, recoveryAttribute: EXIT_ATTRIBUTE });
  const cut = createCutscene(api, Scenes);
  const playing = new Map();
  const leaving = new WeakSet();

  /** The scene's spoken lines, 4QExCc to BlJddi (the slap's action between them is not spoken). */
  function lines() {
    return stepsBetween(api, VARIANT, D.steps.from, D.steps.to)
      .filter((step) => step.type === "line" || typeof step.player === "string");
  }

  /** Plays the scene from the continue on Roald's last line; false while it already plays. */
  function play(player, onDone) {
    if (playing.has(player)) return false;
    const words = lines();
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
    const scene = Scenes.open(player, SCENE, D.bounds, {}, { instance: D.instance, at: D.at, exit: D.exit });
    state.scene = scene;
    Scenes.controls(player, true, true);
    cut.sceneVars(player, true);
    Scenes.hideTabs(player);
    player.getPacketSender().sendSong(D.song).sendJingle(D.jingle);
    for (const [key, actor] of Object.entries(D.actors)) {
      state.cast[key] = Scenes.actor(scene, cut.npc(actor.npc), actor.tile, actor.face);
    }
    const at = (tick, action) => Scenes.later(scene, tick - T.open, action);
    cut.schedule(player, scene, T.open, state.cast, D.events);
    cut.speak(player, scene, T.open, state.cast, D.cameras, words, D.lines);
    at(D.slapHit.t, () => {
      state.cast.king?.showHitsplat?.(D.slapHit.damage, { mine: D.slapHit.splat, others: D.slapHit.splat }, { current: 1, max: 1 });
      player.getPacketSender().sendSound(D.slapHit.sound, 1, 0);
    });
    at(T.endFade, () => Scenes.fade(player, true));
    at(T.back, () => back(player, state));
  }

  /** The real map behind the fade (178), on the tile the copy's tile stands for; the cutscene comes off at 187. */
  function back(player, state) {
    leaving.add(player);
    Scenes.end(player, false, { release: false });
    leaving.delete(player);
    player.getMovementQueue().reset().setBlockMovement(true);
    Scenes.later(player, T.release - T.back, () => {
      cut.release(player);
      player.getMovementQueue().setBlockMovement(true); // still busy until the Queen speaks
    });
    Scenes.later(player, T.tail - T.back, () => finish(player, state));
  }

  function finish(player, state) {
    if (playing.get(player) !== state) return;
    playing.delete(player);
    player.getMovementQueue().setBlockMovement(false);
    state.onDone?.(player);
  }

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

  function loggedOut({ player }) {
    if (player && !Scenes.get(player)) abort(player, true);
  }

  api.onPlayerLogout(loggedOut);

  /** For startTranscript's `select`: the variant's steps after the scene (Ellamaria's four lines, the completion message and the reward). */
  function tailSteps(steps) {
    const index = steps.findIndex((step) => step.id === D.steps.to);
    return index < 0 ? [] : steps.slice(index + 1);
  }

  return { play, isPlaying: (player) => playing.has(player), tailSteps, T, SCENE, PAGE, VARIANT };
};
