/**
 * The Final Dawn: the archive behind the entrance to the Ruins of Mokhaiotl, where Furia kills Metzli (stage 64 to 65).
 *
 * From rsprox 232/3128 ticks 4360-4439 (a normal world) and 237/1162 ticks 10501-10573 (Leagues), which agree tick for tick
 * between the player's own clicks: the entrance starts it, two copies of the map, the three camera views, who stands where,
 * every walk, Furia's knife, the fades and the music.
 *
 * Ours: a scene left some other way leaves the player before the entrance, which starts it again.
 */
"use strict";

const VARIANT = "crypt-assault-entering-the-archive";
const ACTION_FURIA = "6JUMsU"; // "Furia Tullus appears from the entrance."
const ACTION_KNIFE = "L46JLp"; // "Furia launches a throwing knife toward Metzli, killing her."
const COME_WITH_US = /^Furia, come with us/;
const LAST_LINE = /^Fair enough\. Don't take too long\.$/;
const AFTERWARDS = "I wonder what these statues mean...";

const ITZLA = 14278; // vmq4_itzla_combat_cs
const METZLI = 14319, METZLI_NO_STAFF = 14320, METZLI_DEAD = 14321; // vmq4_metzli_cs, _nostaff, _nostaff_dead
const FURIA_KNIFE = 14326, FURIA = 14327; // vmq4_furia_cs_knife, vmq4_furia_cs_alt

const SCENE = "archive";
const ARCHIVE = { sourceChunk: [160, 1192], size: 8 }; // live's copy: the map square from 1280,9536
const ARCHIVE_BOUNDS = [[1300, 1322, 9560, 9580, 0]];
const PLAYER_TILE = [1310, 9566, 0], ITZLA_TILE = [1312, 9566, 0], METZLI_TILE = [1311, 9573, 0], FURIA_TILE = [1311, 9566, 0];
const RUINS = { sourceChunk: [158, 1184] };
const RUINS_BOUNDS = [[1300, 1322, 9515, 9535, 1]];
const ENTRANCE_TILE = [1311, 9532, 1];
const WALK_IN = 5, WALK_OUT = 6; // tiles
const ARCHIVE_CAMERA = [[1311, 9563, 540], [1311, 9576, 539]];
const FURIA_CAMERA = [[1318, 9570, 450], [1302, 9572, 449]];
const RUINS_CAMERA = [[1318, 9524, 455], [1302, 9526, 454]];

const ANIMATION = { THROW: 7617, HIT: 425, FALL: 9101 };
const KNIFE = 218; // rune_tknife_travel
const SOUND = { THROW: 2707, HIT: 2813, HURT: 513, FALL: 512 };
const SONG_FADES = { fadeOutDelay: 0, fadeOutSpeed: 60, fadeInDelay: 60, fadeInSpeed: 0 };

/** `talkId`: the NPC the transcript is played by. `ready(player)`: at the stage. `explore(player)`: the ruins are to be explored. */
module.exports = function attach(api, { Scenes, play, talkId, ready, explore }) {
  const { Animation, DialogueChainBuilder, Location, PlayerDialogue, Projectile } = api.core;
  /** Who is on the way in or in the scene: { scene, metzli, itzla, furia, playing, ending, out }. */
  const inside = new WeakMap();

  const sound = (player, id, delay = 0) => { player.getPacketSender().sendSoundEffect(id, 1, delay); };

  function areaSong(player) {
    const track = player.getSession().getCurrentMusicTrack();
    if (track >= 0) player.getPacketSender().sendSong(track, SONG_FADES);
  }

  function begin(player) {
    if (inside.has(player) || !ready(player)) return;
    const state = { scene: null, metzli: null, itzla: null, furia: null, playing: false, ending: false, out: false };
    inside.set(player, state);
    const from = player.getLocation().clone();
    player.getPacketSender().sendInterfaceRemoval();
    player.getMovementQueue().reset().setBlockMovement(true);
    Scenes.fade(player, true);
    Scenes.later(player, 2, () => {
      if (inside.get(player) !== state) return;
      // Dead, or taken somewhere else, while the screen went dark.
      if (player.getHitpoints() <= 0 || !player.getLocation().equals(from)) {
        inside.delete(player);
        player.getMovementQueue().setBlockMovement(false);
        Scenes.fade(player, false);
        return;
      }
      open(player, state);
    });
  }

  function open(player, state) {
    const rules = {
      barsFollowers: true,
      process: (mobile) => attend(mobile, player, state),
      afterEnd: (logout) => ended(player, state, logout),
    };
    const scene = state.scene = Scenes.open(player, SCENE, ARCHIVE_BOUNDS, rules, { instance: ARCHIVE, at: PLAYER_TILE, exit: ENTRANCE_TILE });
    Scenes.controls(player, true, true);
    state.metzli = Scenes.actor(scene, METZLI, METZLI_TILE, [1311, 9574]);
    state.itzla = Scenes.actor(scene, ITZLA, ITZLA_TILE, [1312, 9567]);
    areaSong(player);
    Scenes.later(scene, 1, () => Scenes.camera(player, ...ARCHIVE_CAMERA));
    Scenes.later(scene, 2, () => {
      Scenes.fade(player, false);
      Scenes.walk(state.itzla, [1312, 9566 + WALK_IN, 0]);
    });
    steps(player, scene, 2, WALK_IN, [0, 1]);
    Scenes.later(scene, 8, () => {
      play(player, talkId, VARIANT);
      state.playing = true;
    });
  }

  /** The player is held throughout, so a click on the way moves nobody. */
  function steps(player, scene, from, count, [x, y]) {
    for (let step = 0; step < count; step++) Scenes.later(scene, from + step, () => player.getMovementQueue().stepWhileHeld(x, y));
  }

  function furiaAppears(player, state, resume) {
    Scenes.camera(player, ...FURIA_CAMERA);
    state.furia = Scenes.actor(state.scene, FURIA_KNIFE, FURIA_TILE, [1311, 9567]);
    Scenes.later(state.scene, 1, () => Scenes.walk(state.furia, [1311, 9569, 0]));
    Scenes.later(state.scene, 3, resume);
  }

  function throwKnife(player, { scene, metzli, furia }, resume) {
    furia?.performAnimation(new Animation(ANIMATION.THROW, 20));
    if (furia && metzli) Projectile.createProjectile(furia, metzli, KNIFE, 60, 90, 163, 146).withAngle(15).withProgress(18).sendProjectile();
    sound(player, SOUND.THROW, 20);
    Scenes.later(scene, 2, () => furia?.setNpcTransformationId(FURIA));
    Scenes.later(scene, 3, () => {
      metzli?.performAnimation(new Animation(ANIMATION.HIT));
      sound(player, SOUND.HIT);
      sound(player, SOUND.HURT, 10);
    });
    Scenes.later(scene, 4, () => {
      metzli?.setNpcTransformationId(METZLI_NO_STAFF);
      metzli?.performAnimation(new Animation(ANIMATION.FALL));
      sound(player, SOUND.FALL);
    });
    Scenes.later(scene, 7, () => metzli?.setNpcTransformationId(METZLI_DEAD));
    Scenes.later(scene, 8, resume);
  }

  /** The three walk out of the archive, and the third view has them come down from the entrance to the ruins. */
  function walkOut(player, state) {
    const { scene } = state;
    if (state.itzla) Scenes.walk(state.itzla, [1311, 9564, 0]);
    if (state.furia) Scenes.walk(state.furia, [1311, 9562, 0]);
    steps(player, scene, 2, 1, [1, -1]);
    steps(player, scene, 3, 4, [0, -1]);
    Scenes.later(scene, 4, () => Scenes.fade(player, true));
    Scenes.later(scene, 7, () => {
      Scenes.swap(scene, RUINS, ENTRANCE_TILE, RUINS_BOUNDS);
      state.metzli = null;
      state.itzla = Scenes.actor(scene, ITZLA, [1311, 9531, 1], [1311, 9530]);
      state.furia = Scenes.actor(scene, FURIA, [1311, 9530, 1], [1311, 9529]);
    });
    Scenes.later(scene, 8, () => Scenes.camera(player, ...RUINS_CAMERA));
    Scenes.later(scene, 9, () => {
      Scenes.fade(player, false);
      if (state.itzla) Scenes.walk(state.itzla, [1311, 9523, 1]);
      if (state.furia) Scenes.walk(state.furia, [1311, 9522, 1]);
    });
    steps(player, scene, 10, WALK_OUT, [0, -1]);
  }

  /** Itzla and Furia go on; the ruins are the player's own again. */
  function finish(player, state) {
    const { scene } = state;
    state.ending = true;
    if (state.itzla) Scenes.walk(state.itzla, [1311, 9519, 1]);
    if (state.furia) Scenes.walk(state.furia, [1311, 9518, 1]);
    Scenes.later(scene, 2, () => {
      explore(player);
      Scenes.fade(player, true);
    });
    Scenes.later(scene, 4, () => {
      state.out = true;
      Scenes.end(player, false);
      areaSong(player);
      const at = player.getLocation().clone();
      Scenes.later(player, 2, () => Scenes.fade(player, false));
      Scenes.later(player, 4, () => {
        if (!player.getLocation().equals(at) || Scenes.chatOpen(player) || player.getHitpoints() <= 0) return;
        player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new PlayerDialogue(0, AFTERWARDS)));
      });
    });
  }

  /** The clicks are held, so only something else can have closed the talk; the player would stay held for good. */
  function attend(mobile, player, state) {
    if (mobile !== player || !state.playing || state.ending || inside.get(player) !== state) return;
    if (player.getHitpoints() <= 0 || Scenes.chatOpen(player)) return;
    Scenes.end(player, false);
    player.moveTo(new Location(...ENTRANCE_TILE));
  }

  function ended(player, state, logout) {
    if (inside.get(player) === state) inside.delete(player);
    player.getMovementQueue().clearHeldStep?.();
    if (logout || state.out) return;
    player.getDialogueManager().reset();
    player.getPacketSender().sendInterfaceRemoval();
    Scenes.closeFade(player);
  }

  const playing = (player, npcId) => {
    const state = npcId === talkId ? inside.get(player) : null;
    return state?.playing || state?.scene ? state : null;
  };

  function onAction(event) {
    const { player, npcId, stepId } = event;
    const state = playing(player, npcId);
    if (!state) return;
    if (stepId === ACTION_FURIA) event.wait = (resume) => furiaAppears(player, state, resume);
    if (stepId === ACTION_KNIFE) event.wait = (resume) => throwKnife(player, state, resume);
  }

  function onLine(event) {
    const { player, npcId, step } = event;
    const state = playing(player, npcId);
    if (!state) return;
    if (step.speaker === "Augur Metzli") event.speakerId = METZLI;
    if (step.speaker === "Prince Itzla Arkan") event.speakerId = ITZLA;
    if (step.speaker === "Furia Tullus") event.speakerId = state.furia?.getNpcTransformationId?.() === FURIA ? FURIA : FURIA_KNIFE;
    if (COME_WITH_US.test(step.text ?? "")) {
      event.pauseTicks = 18;
      event.after = () => walkOut(player, state);
    }
    if (LAST_LINE.test(step.text ?? "")) event.after = () => finish(player, state);
  }

  api.onCustomEvent("npc-dialogue:action", onAction);
  api.onCustomEvent("npc-dialogue:line", onLine);
  /** `holds(player)`: the player's clicks are the scene's, from the moment the screen starts to go dark. */
  return { begin, holds: (player) => inside.has(player) };
};