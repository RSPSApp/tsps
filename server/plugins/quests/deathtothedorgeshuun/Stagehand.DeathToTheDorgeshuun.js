/**
 * What Death to the Dorgeshuun's scenes share: one scene per player, live's cut scene state, its sounds, and
 * the ways a scene can go wrong (a logout, a death, a conversation that was closed).
 *
 * A cut scene holds the player; the store room and the mill cellar are copies of the map the player walks about in
 * (`hold: false`), with `busy` set while a shot or a conversation plays out in them.
 */
const { createQuestScenes } = require("../QuestScenes");
const CameraShake = require("../../interface/CameraShake.plugin");

const EXIT_ATTRIBUTE = "death-to-the-dorgeshuun:scene-exit";
const AREA_SOUND_VOLUME_VARP = 872; // option_areasounds
const SILENCE = 147;
/** Ticks a cut scene that waits on its conversation goes without one before it moves on by itself. */
const STUCK_TICKS = 5;

const WALKS_THROUGH = "movement:walk-through-entities";

function createStagehand(api, script) {
  const { Animation, CacheDefinitions, GameObject, Graphic, Location } = api.core;
  const Scenes = createQuestScenes(api, { onEnd: sceneEnded, recoveryAttribute: EXIT_ATTRIBUTE });
  /** player -> { kind, scene, cast, hold, busy, done, onEnd }. */
  const playing = new Map();
  const listeners = [];

  const sender = (player) => player.getPacketSender();
  const varbit = (name) => CacheDefinitions?.getVarbitId?.(name);
  const varp = (name) => CacheDefinitions?.getVarpId?.(name);

  /** The cut scene state live sets as a scene opens and clears as it ends (the same in all six captured). */
  function cinematic(player, on) {
    const packets = sender(player);
    Scenes.controls(player, on, true);
    for (const name of ["fov_clamp", "draw_distance_max_override"]) {
      const id = varbit(name);
      if (id != null) packets.sendVarbit(id, on ? 1 : 0);
    }
    const volume = Number(packets.getVarp?.(AREA_SOUND_VOLUME_VARP)) || 0;
    const override = varp("option_areasounds_override"), active = varp("areasounds_override");
    if (override != null) packets.sendConfig(override, on ? volume : 0);
    if (active != null) packets.sendConfig(active, on ? 1 : 0);
    if (on) {
      Scenes.hideTabs(player);
      for (let axis = 0; axis < 5; axis++) CameraShake.send(packets, "atmospheric", axis, 0, 0, 0);
    } else {
      Scenes.restoreTabs(player);
      packets.sendCameraReset();
    }
  }

  const sound = (player, id, delay = 0) => sender(player).sendSoundEffect(id, 1, delay, 255);
  const jingle = (player, id) => {
    song(player, SILENCE);
    sender(player).sendJingle(id);
  };

  /** In a scene the track is its area's, which the music tab would otherwise put back. */
  function song(player, id) {
    const scene = playing.get(player)?.scene;
    if (scene) scene.rules.musicTrack = id;
    const session = player.getSession?.();
    if (typeof session?.setCurrentMusicTrack === "function") session.setCurrentMusicTrack(id);
    else sender(player).sendSong(id);
  }

  const unlockMusic = (player, trackId) => api.emitCustomEvent("music:unlock-track", { player, trackId });
  const mapAnim = (player, id, [x, y, z = 0]) => sender(player).sendGraphic(new Graphic(id), Scenes.tileFor(player, [x, y, z]));

  function areaSound(player, id, tile, delay = 0) {
    const at = Scenes.tileFor(player, tile);
    sender(player).sendAreaSound(id, at.getX(), at.getY(), at.getZ(), 1, delay, 10);
  }

  const anim = (mobile, id, delay = 0) => mobile?.performAnimation?.(new Animation(id, delay));

  /** Plays `id` on a loc of the map (or of a scene's copy of it). */
  function locAnim(player, { id, x, y, z = 0, type = 10, face = 0 }, animation) {
    sender(player).sendObjectAnimation(new GameObject(id, Scenes.tileFor(player, [x, y, z]), type, face, null), new Animation(animation));
  }

  /** Times are client cycles from now, heights the packet's own (the sender counts them in fours). */
  function projectile(player, { from, to, id, start, end, startHeight, endHeight, angle, progress, target = null }) {
    sender(player).sendProjectile(Scenes.tileFor(player, from), Scenes.tileFor(player, to), 0, end, id,
      startHeight / 4, endHeight / 4, target, start, angle, progress, null);
  }

  function closeChat(player) {
    const packets = sender(player);
    const open = packets.getChatboxGroupId?.() ?? -1;
    if (open >= 0) packets.closeInterface(open);
    player.getDialogueManager().reset();
  }

  function begin(player, kind, { hold = true, onEnd = null, withFollower = false } = {}) {
    // `withFollower`: Zanik stays at the player's side as their follower instead of being one of the cast.
    const state = { kind, player, scene: null, cast: {}, hold, withFollower, busy: false, done: false, waiting: false, onEnd };
    playing.set(player, state);
    if (hold) player.getMovementQueue().reset().setBlockMovement(true);
    for (const listener of listeners) listener(player);
    return state;
  }

  function open(player, state, { name, bounds, instance, at: start, exit, rules = {} }) {
    state.scene = Scenes.open(player, name, bounds, rules, { instance, at: start, exit });
    return state.scene;
  }

  /** Runs `callback` `ticks` from now while `state` still plays. */
  function at(player, state, ticks, callback) {
    const run = () => {
      if (playing.get(player) === state) callback();
    };
    if (ticks <= 0) run();
    else Scenes.later(state.scene ?? player, ticks, run);
  }

  /**
   * Fades out and runs `then` `ticks` later, with the screen black and the player still where they were. One who has
   * got away meanwhile (a teleport, a death) gets the picture back instead.
   */
  function blackout(player, state, ticks, then) {
    const from = player.getLocation().clone();
    Scenes.fade(player, true);
    at(player, state, ticks, () => {
      if (player.getLocation().equals(from) && player.getHitpoints() > 0) {
        then();
        return;
      }
      leave(player, state);
      cinematic(player, false);
      Scenes.closeFade(player);
    });
  }

  /** Whether `npc` blocks others and is blocked, as anyone in a fight; a scene's actors pass through each other. */
  const solid = (npc, on) => npc?.setFlag?.(WALKS_THROUGH, !on);

  function actor(state, key, id, tile, face, options) {
    const npc = Scenes.actor(state.scene, id, tile, face, options);
    npc?.setFlag?.(WALKS_THROUGH);
    if (key) state.cast[key] = npc;
    return npc;
  }

  function remove(state, key) {
    const npc = state.cast[key];
    delete state.cast[key];
    if (npc) Scenes.removeActor(state.scene, npc);
  }

  /**
   * Plays `steps` in a scene and then `done`, once. The scene can't be left behind by its conversation: if the
   * chatbox goes some other way, `done` runs a few ticks later all the same.
   */
  function speak(player, state, npcId, steps, done = () => {}, npc = null) {
    let finished = false;
    const finish = () => {
      if (finished || playing.get(player) !== state) return;
      finished = true;
      done();
    };
    script.play(player, npcId, [...steps, script.run(finish)], npc);
    let quiet = 0;
    const watch = () => {
      if (finished) return;
      quiet = script.chatOpen(player) ? 0 : quiet + 1;
      if (quiet >= STUCK_TICKS) finish();
      else at(player, state, 1, watch);
    };
    at(player, state, 1, watch);
  }

  /**
   * A line shown with no "Click here to continue", until the scene puts up the next (live's server-timed lines): an NPC
   * line with `npcId`'s head and the chathead animation `expression`, or a message box when `npcId` is null.
   */
  function heldLine(player, npcId, text, expression) {
    const { ActionDialogue, DialogueChainBuilder, NpcDialogue, StatementDialogue } = api.core;
    const show = () => (npcId == null ? StatementDialogue.send(player, text, false)
      : new NpcDialogue(0, npcId, text, undefined, expression).sendHeld(player));
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new ActionDialogue(0, { execute: show }, true)));
  }

  /**
   * Ends the scene with the player on `tile` of the real map, the screen and controls as the scene left them.
   * `keepChat`: not the chatbox either, where the quest's rating box is up.
   */
  function leave(player, state, tile, { keepChat = false } = {}) {
    if (playing.get(player) !== state) return false;
    state.done = true;
    if (state.scene) Scenes.end(player, false, { release: false });
    playing.delete(player);
    if (tile) player.moveTo(new Location(...tile));
    if (!keepChat) closeChat(player);
    for (const listener of listeners) listener(player);
    return true;
  }

  /** Ends a moment that only held the player and the camera. */
  function free(player, state) {
    if (!leave(player, state)) return;
    Scenes.controls(player, false);
    sender(player).sendCameraReset();
  }

  /** The scene went some other way (a teleport, a logout, a death, a step out of its copy). */
  function sceneEnded(player, scene, logout) {
    const state = playing.get(player);
    if (!state || state.scene !== scene) return;
    playing.delete(player);
    Scenes.cancel(player);
    if (state.done) return;
    if (!logout) {
      closeChat(player);
      cinematic(player, false);
      Scenes.closeFade(player);
    }
    state.onEnd?.(player, logout);
    if (!logout) for (const listener of listeners) listener(player);
  }

  /** A logout before the scene's copy opened (the fade out): nothing else ends it. */
  function loggedOut({ player }) {
    const state = playing.get(player);
    if (!state || state.scene) return;
    playing.delete(player);
    Scenes.cancel(player);
    state.onEnd?.(player, true);
  }

  /** Escape or a click on the world during a scene's conversation would leave the scene stuck. */
  function protect(event) {
    const state = playing.get(event.player);
    if (state && (state.hold || state.busy) && script.chatOpen(event.player)) event.handled = true;
  }

  return {
    Scenes, cinematic, sound, jingle, song, unlockMusic, mapAnim, areaSound, anim, locAnim, projectile, closeChat,
    begin, open, at, blackout, actor, solid, remove, speak, heldLine, leave, free, loggedOut, protect,
    get: (player) => playing.get(player) ?? null,
    isPlaying: (player) => playing.has(player),
    /** `listener(player)` runs as a scene starts and as it ends. */
    onChange: (listener) => listeners.push(listener),
  };
}

module.exports = { createStagehand, EXIT_ATTRIBUTE };
