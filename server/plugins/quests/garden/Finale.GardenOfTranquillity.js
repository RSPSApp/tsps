/**
 * The finale: King Roald and Queen Ellamaria in the finished garden, as the user's capture
 * GardenOfTraquility (rev 243) plays it. Ticks count from the continue on Roald's last line of the
 * talking-to-king-roald Charm branch (capture tick 7831), which is what starts it: live plays it
 * straight on from that talk. The timing table is data/cutscenes.json "finale".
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
 * - 189 (8020): Ellamaria's four lines after the scene (the transcript's line steps after BlJddi), as
 *   ordinary chathead lines the player clicks on (8029-8032), the player facing her. `onDone(player)` runs
 *   on the continue of the fourth (8032): live completes the quest on that click (the transcript's
 *   JSUqhR message and SqRZd7 reward follow it).
 *
 * Roald's "Oww!!!" with the hitsplat (7948) is not in the dialogue dump and is kept here. Left out: the beckon's
 * one-cycle delay (an Animation delay of 1 reads as a priority here).
 */
const { createQuestScenes } = require("../QuestScenes");
const { DATA, PAGE, stepsBetween, createCutscene } = require("./Cutscene.GardenOfTranquillity");

const SCENE = "garden-of-tranquillity:finale";
const EXIT_ATTRIBUTE = "garden-of-tranquillity:finale-scene-exit";
const VARIANT = "the-garden-of-tranquillity";
/** Roald's cry with the slap's hitsplat (7948); the dialogue dump doesn't have it. */
const SLAP_CRY = "Oww!!!";
/** The slap's health bar: full (headbar fill 30 of 30, 7948). */
const FULL_HEALTH_BAR = Object.freeze({ current: 1, max: 1 });
/** How far the real Queen may stand from the player to be faced as she speaks. */
const QUEEN_FACE_RANGE = 15;

/**
 * `deps.onAbort(player, logout)` when the scene or the Queen's lines stop before `onDone` (a logout, a
 * death, or the Queen's lines closed some other way).
 */
module.exports = function createFinaleScene(api, deps = {}) {
  const { ActionDialogue, DialogueChainBuilder, NpcDialogue, PlayerDialogue, TaskManager, Task } = api.core;
  const D = DATA.finale;
  const T = D.T;
  const Scenes = createQuestScenes(api, { onEnd: sceneEnded, recoveryAttribute: EXIT_ATTRIBUTE });
  const cut = createCutscene(api, Scenes);
  const playing = new Map();
  const leaving = new WeakSet();

  function variantSteps() {
    const { loadTranscripts } = require("../QuestRuntime");
    return loadTranscripts(api)?.[PAGE]?.variants?.[VARIANT] ?? [];
  }

  /** The scene's spoken lines, 4QExCc to BlJddi (the slap's action between them is not spoken). */
  function lines() {
    return stepsBetween(api, VARIANT, D.steps.from, D.steps.to)
      .filter((step) => step.type === "line" || typeof step.player === "string");
  }

  /** For startTranscript's `select`: the variant's steps after the scene (the Queen's lines, the completion, the reward). */
  function tailSteps(steps) {
    const index = steps.findIndex((step) => step.id === D.steps.to);
    return index < 0 ? [] : steps.slice(index + 1);
  }

  /** The Queen's lines after the scene: the tail's spoken steps up to its first message. */
  function tailLines() {
    const tail = tailSteps(variantSteps());
    const end = tail.findIndex((step) => step.type === "message");
    const spoken = tail.slice(0, end < 0 ? tail.length : end);
    if (spoken.length !== D.tail.length) throw new Error(`${PAGE}: ${spoken.length} lines after the finale, the capture ${D.tail.length}`);
    return spoken;
  }

  /** Plays the scene from the continue on Roald's last line; false while it already plays. */
  function play(player, onDone) {
    if (playing.has(player)) return false;
    const words = { scene: lines(), tail: tailLines() };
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
    const scene = Scenes.open(player, SCENE, D.bounds, { musicTrack: D.song }, { instance: D.instance, at: D.at, exit: D.exit });
    state.scene = scene;
    Scenes.controls(player, true, true);
    cut.sceneVars(player, true);
    Scenes.hideTabs(player);
    cut.music(player, D.song, D.jingle);
    for (const [key, actor] of Object.entries(D.actors)) {
      state.cast[key] = Scenes.actor(scene, cut.npc(actor.npc), actor.tile, actor.face);
    }
    const at = (tick, action) => Scenes.later(scene, tick - T.open, action);
    cut.schedule(player, scene, T.open, state.cast, D.events);
    cut.speak(player, scene, T.open, state.cast, D.cameras, words.scene, D.lines);
    at(D.slapHit.t, () => {
      state.cast.king?.forceChat?.(SLAP_CRY);
      state.cast.king?.showHitsplat?.(D.slapHit.damage, { mine: D.slapHit.splat, others: D.slapHit.splat }, FULL_HEALTH_BAR);
      player.getPacketSender().sendSound(D.slapHit.sound, 1, 0);
    });
    at(T.endFade, () => Scenes.fade(player, true));
    at(T.back, () => back(player, state, words));
  }

  /** The real map behind the fade (178), on the tile the copy's tile stands for; the cutscene comes off at 187. */
  function back(player, state, words) {
    leaving.add(player);
    Scenes.end(player, false, { release: false });
    leaving.delete(player);
    player.getMovementQueue().reset().setBlockMovement(true);
    Scenes.later(player, T.release - T.back, () => {
      cut.release(player);
      player.getMovementQueue().setBlockMovement(true); // still busy until the quest completes
    });
    Scenes.later(player, T.tail - T.back, () => queenTalks(player, state, words.tail));
  }

  /** The real Queen near the player (she wanders the garden), or her recorded tile. */
  function faceQueen(player) {
    const here = player.getLocation();
    const queen = [...(api.core.World.getNpcs?.() ?? [])].find((npc) => npc && npc.getId?.() === cut.npc(D.actors.queen.npc)
      && !npc.__questSceneOwner && npc.getLocation().getZ() === here.getZ()
      && Math.max(Math.abs(npc.getLocation().getX() - here.getX()), Math.abs(npc.getLocation().getY() - here.getY())) <= QUEEN_FACE_RANGE);
    Scenes.face(player, queen ? queen.getLocation() : D.queenFace);
  }

  /** 8020-8032: four clicked lines, then `onDone` on the last continue. */
  function queenTalks(player, state, steps) {
    if (playing.get(player) !== state) return;
    faceQueen(player);
    const queenId = cut.npc(D.actors.queen.npc);
    const chain = new DialogueChainBuilder();
    const entries = steps.map((step, index) => {
      const anim = cut.seq(D.tail[index].anim);
      return typeof step.player === "string"
        ? new PlayerDialogue(index, step.player, anim)
        : new NpcDialogue(index, queenId, step.text, step.speaker, anim);
    });
    const after = new ActionDialogue(entries.length, { execute: () => {
      state.talking = null;
      cut.closeChat(player);
      finish(player, state);
    } });
    for (const entry of [...entries, after]) chain.add(entry);
    state.talking = new Set([...entries, after]);
    player.getDialogueManager().startDialogues(chain);
    watchTalk(player, state);
  }

  /** Lines closed some other way than their last continue (an interface over them): the Queen's talk stops there. */
  function watchTalk(player, state) {
    const manager = player.getDialogueManager();
    TaskManager.submit(new (class extends Task {
      constructor() { super(1, player, false); }
      execute() {
        if (playing.get(player) !== state || !state.talking) return this.stop();
        if (!state.talking.has(manager.getCurrent?.())) {
          this.stop();
          abort(player, false);
        }
      }
    })());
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
    const state = playing.get(player);
    if (!state) return;
    state.talking = null;
    playing.delete(player);
    Scenes.cancel(player);
    player.getMovementQueue().setBlockMovement(false);
    deps.onAbort?.(player, logout);
  }

  function loggedOut({ player }) {
    if (player && !Scenes.get(player)) abort(player, true);
  }

  api.onPlayerLogout(loggedOut);

  return { play, isPlaying: (player) => playing.has(player), tailSteps, T, SCENE, PAGE, VARIANT };
};
