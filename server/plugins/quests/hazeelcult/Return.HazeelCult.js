/**
 * Hazeel Cult: Lord Hazeel's return, as rsprox.com d4cf049a51874054b417a1a712bddfcc (revision 243, a normal world) shows it
 * at ticks 2459-2510. The transcript's own lines play in a copy of the hideout; its three action steps hold the chat with an
 * empty box while the scene moves on. The ticks count from the one that box is sent on:
 *
 * - `begin`, the fade out: +2 the copy with Alomone and five cultists, +3 the camera, +4 the fade in, +6 his first line.
 * - `rise`, his second line continued: +0 Hazeel, +3 Hazeel's first line.
 * - `leave`, Hazeel's last line continued: +1 he teleports, +3 he is gone, +6 the fade out, +8 the real hideout, +10 the fade
 *   in, +12 the reward.
 *
 * Any other way out (the chat gone, a death, a logout) ends the scene; `given` is saved by the quest, so Alomone starts the
 * rite again on the next talk.
 */
const { createQuestScenes, holdSceneClicks } = require("../QuestScenes");

const SCENE = "hazeel-return";
const EXIT_ATTRIBUTE = "hazeel-cult:return-exit";
const HIDEOUT_COPY = { sourceChunk: [320, 1203], size: 13 };
const BOUNDS = [[2600, 2615, 9664, 9682, 0]];
const PLAYER_TILE = [2606, 9672, 0];
const COFFIN_SIDE = [2607, 9668];
const ALOMONE_TILE = [2607, 9671, 0];
const CULTISTS = [
  ["HAZEEL_CULTIST_4", [2605, 9675, 0]],
  ["HAZEEL_CULTIST_5", [2606, 9674, 0]],
  ["HAZEEL_CULTIST_4", [2607, 9675, 0]],
  ["HAZEEL_CULTIST_4", [2608, 9674, 0]],
  ["HAZEEL_CULTIST_5", [2609, 9675, 0]],
];
const CHEST = { x: 2611, y: 9674, z: 0, type: 10, face: 3 };
const CAMERA = [2603, 9680, 660];
const CAMERA_LOOK = [2608, 9666, 460];
const HAZEEL_TILE = [2606, 9668, 0];
const HAZEEL_FACES = [2607, 9687];
const MAHJARRAT_TELEPORT = 2385; // vfx_mahjarrat_teleport_hazeel
const RISE = { animation: 9871, sound: 6767 };
const VANISH = { animation: 9872, sound: 6833 };

/** `cutsceneSeen(player)`: as the last fade starts; `reward(player)`: the quest's own completion. */
module.exports = function createHazeelReturn(api, { cutsceneSeen, reward }) {
  const { Animation, Graphic, NpcIdentifiers, ObjectIdentifiers, StatementDialogue } = api.core;
  const Scenes = createQuestScenes(api, { onEnd: ended, recoveryAttribute: EXIT_ATTRIBUTE });
  /** Players from the first fade to the reward: their clicks wait, as live marks them busy. */
  const returning = new Set();

  const alive = (player) => player.isRegistered?.() !== false && player.getHitpoints() > 0;
  const emptyBox = (player) => StatementDialogue.send(player, "", false);

  function sceneOf(player) {
    const scene = Scenes.get(player);
    return scene?.name === SCENE ? scene : null;
  }

  function begin(player, resume) {
    returning.add(player);
    Scenes.fade(player, true);
    emptyBox(player);
    Scenes.later(player, 2, () => {
      if (!alive(player) || !Scenes.chatOpen(player)) {
        returning.delete(player);
        Scenes.closeFade(player);
        return;
      }
      const scene = Scenes.open(player, SCENE, BOUNDS, {}, { instance: HIDEOUT_COPY, at: PLAYER_TILE, exit: PLAYER_TILE });
      Scenes.controls(player, true, true);
      Scenes.face(player, COFFIN_SIDE);
      Scenes.actor(scene, NpcIdentifiers.ALOMONE_3, ALOMONE_TILE, COFFIN_SIDE);
      for (const [id, tile] of CULTISTS) Scenes.actor(scene, NpcIdentifiers[id], tile, COFFIN_SIDE);
      Scenes.loc(scene, { id: ObjectIdentifiers.CHEST_180, ...CHEST });
      Scenes.later(scene, 1, () => Scenes.camera(player, CAMERA, CAMERA_LOOK));
      Scenes.later(scene, 2, () => Scenes.fade(player, false));
      Scenes.later(scene, 4, resume);
      watchChat(scene);
    });
  }

  /** The scene is its conversation: without one it is over. */
  function watchChat(scene) {
    Scenes.later(scene, 1, () => {
      if (Scenes.chatOpen(scene.owner)) watchChat(scene);
      else Scenes.end(scene.owner, false);
    });
  }

  function teleport(player, hazeel, { animation, sound }) {
    hazeel?.performGraphic(new Graphic(MAHJARRAT_TELEPORT));
    hazeel?.performAnimation(new Animation(animation));
    player.getPacketSender().sendSoundEffect(sound, 1, 0);
  }

  function rise(player, resume) {
    const scene = sceneOf(player);
    if (!scene) return;
    emptyBox(player);
    scene.hazeel = Scenes.actor(scene, NpcIdentifiers.HAZEEL, HAZEEL_TILE, HAZEEL_FACES);
    teleport(player, scene.hazeel, RISE);
    Scenes.later(scene, 3, resume);
  }

  function leave(player, resume) {
    const scene = sceneOf(player);
    if (!scene) return;
    emptyBox(player);
    Scenes.later(scene, 1, () => teleport(player, scene.hazeel, VANISH));
    Scenes.later(scene, 3, () => Scenes.removeActor(scene, scene.hazeel));
    Scenes.later(scene, 6, () => {
      cutsceneSeen(player);
      Scenes.fade(player, true);
    });
    Scenes.later(scene, 8, () => {
      scene.completed = true;
      Scenes.end(player, false);
      Scenes.face(player, COFFIN_SIDE);
      Scenes.later(player, 2, () => Scenes.fade(player, false));
      Scenes.later(player, 4, () => {
        returning.delete(player);
        if (!alive(player)) return;
        reward(player);
        resume();
      });
    });
  }

  function ended(player, scene) {
    if (scene.completed) return;
    returning.delete(player);
    if (player.isRegistered?.() === false) return;
    Scenes.closeFade(player);
    player.getPacketSender().sendInterfaceRemoval();
  }

  /** A logout or a death anywhere between the first fade and the reward. */
  function breakOff(player) {
    returning.delete(player);
    Scenes.cancel(player);
    if (sceneOf(player)) Scenes.end(player, false);
    else Scenes.closeFade(player);
  }

  holdSceneClicks(api, (player) => returning.has(player), breakOff);

  return { begin, rise, leave, forget: (player) => returning.delete(player) };
};
