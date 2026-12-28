/**
 * The Giant Dwarf's opening: Keldagrim, the boat into King Alvis' statue and the arrest on the dock.
 *
 * Timing, cameras, interfaces, lines, sounds and songs are live's, from nine recordings of the whole scene (rsprox
 * local 1001573, 1001613, 1001788, 1002149, 1002180, 1002207, 1002693, 1003123, 1003143; revisions 241-243, normal
 * worlds). Seven agree on every tick; 1001573 runs a tick late in places and 1003143 up to three off. Ticks count from the quest's start, which
 * is when the screen starts to fade (1003123 tick 383).
 *
 * - The titles (152) open on the HUD overlay, the story (151) as the main modal, and the map with the boat (172) on the
 *   full-screen overlay the fade uses, so nothing shows around it. 172 plays its own animation (seq 2138): live never
 *   sends one, so the boat sails from the tick the map opens, under the lines, and hits the statue as they shout.
 * - No line has a "Click here to continue": each stays up until the next, and the scene never waits for the player.
 *
 * Ours: live plays it on the real map, with Keldagrim's traders walking through the picture; here it is a private copy
 * without them, so nobody sees or meets the player on the palace floor. The two guards face west onto the player as
 * live's do. A click or Escape does nothing until it ends, and a scene broken off some other way (a logout, a death, an
 * interface over it) leaves the player at the Black Guard's headquarters without Veldaban's offer, which he makes again.
 */
const { createQuestScenes, holdSceneClicks } = require("../QuestScenes");

const TOPLEVEL = 161 << 16;
const ATMOSPHERE_UID = TOPLEVEL | 1;
const HUD_UID = TOPLEVEL | 8;
const MODAL_UID = TOPLEVEL | 16;
const TITLES = 152;
const STORY = 151;
const BOAT_MAP = 172;
const FADE = 174;
const FADE_SCRIPT = 948;
/** chat_both: the line the boatman and the player shout together. */
const CHAT_BOTH = 60;
const CHAT_BOTH_CHILD = { NPC_HEAD: 2, PLAYER_HEAD: 3, NAMES: 5, CONTINUE: 6, TEXT: 7 };
const SET_TEXT_ALIGN = 600; // if_settextalign
const MUSIC_HOLD_ATTRIBUTE = "music:hold"; // the core's: no area song starts over the scene's
const RECOVERY_ATTRIBUTE = "giant-dwarf:boat-scene-exit";
/** Live's view and sound beside cutscene_status, the same in all nine: the field of view, the draw distance, area sounds at 25%. */
const FOV_CLAMP_VARBIT = 4606;
const DRAW_DISTANCE_OVERRIDE_VARBIT = 18141;
const AREA_SOUNDS_VOLUME_VARP = 5589;
const AREA_SOUNDS_OVERRIDE_VARP = 5588;
const AREA_SOUNDS_VOLUME = 25;
const SET_DRAW_DISTANCE_SCRIPT = 6021;

const SONG = { SILENCE: 147, CREST_OF_A_WAVE: 350 };
/** The dock's song is either of Keldagrim's: Tale of Keldagrim (395) in six recordings, Land of the Dwarves (396) in three. */
const DOCK_SONGS = [395, 396];
/** Whichever the dock had, the headquarters open to Land of the Dwarves as the controls come back, in all nine. */
const HEADQUARTERS_SONG = 396;
const songFades = (fadeOutSpeed) => ({ fadeOutDelay: 0, fadeOutSpeed, fadeInDelay: 0, fadeInSpeed: 0 });
const SOUND = { STEAMSHIP: 1153, STEAMSHIP_CRASHES: 1154 };
const HEAD = { HAPPY_1: 567, HAPPY_2: 568, SHOCKED: 571, NEUTRAL_1: 588, NEUTRAL_2: 589 };

/** 13 x 13 chunks from 2816,10144: every tile live's camera uses, the palace, the statue and the dock. */
const SOURCE_CHUNK = [352, 1268];
const CHUNKS = 13;
const BOUNDS = [[2816, 2919, 10144, 10247, 0], [2816, 2919, 10144, 10247, 1]];
const PALACE = [2866, 10198, 1];
const DOCK = [2888, 10225, 0];
/** In the order they shout "Halt!". */
const GUARD_TILES = [[2890, 10226, 0], [2890, 10224, 0]];
/** Between them, where the player looks. */
const BETWEEN_GUARDS = [2890, 10225];
const HEADQUARTERS = [2827, 10216, 0];
const SAFE_EXIT = [2827, 10214, 0];

const OPEN = 4;
const HEADQUARTERS_AT = 214;
const RELEASE = 216;
const VELDABAN = 219;

/** [tick, "move" | "look", x, y, height, rate, rate2] */
const CAMERAS = [
  [6, "move", 2851, 10199, 800, 100, 100], [6, "look", 2879, 10199, 300, 100, 100],
  [80, "look", 2821, 10181, 300, 3, 3], [81, "move", 2851, 10219, 800, 6, 6],
  [86, "move", 2879, 10239, 800, 3, 3], [90, "look", 2879, 10229, 300, 3, 3],
  [103, "look", 2879, 10229, 25, 4, 4], [103, "move", 2879, 10239, 120, 6, 6],
  [105, "look", 2879, 10177, 25, 3, 3], [105, "move", 2879, 10184, 120, 3, 3],
  [107, "look", 2879, 10177, 200, 3, 3], [107, "move", 2879, 10184, 200, 3, 3],
  [126, "move", 2888, 10172, 900, 3, 3], [132, "move", 2874, 10167, 900, 3, 3],
  [184, "move", 2897, 10220, 650, 32, 232], [184, "look", 2889, 10223, 425, 44, 232],
];
/** [shown, hidden, layer] of keldagrim_titles; the overlay opens and closes with each. */
const TITLE_CARDS = [[9, 20, 0], [110, 123, 3], [132, 147, 6]];
const STORY_OPEN = 23;
const STORY_CLOSE = 77;
/** [shown, hidden, text] of keldagrim_story1's nine lines, as live sends them; layer n holds text 9 + n. */
const STORY_LINES = [
  [23, 32, "Five hundred years have passed since the rule of King Alvis, "],
  [25, 34, "saviour of Keldagrim, victim of his own inventions."],
  [36, 47, "He founded the Consortium: the gathering of mining companies"],
  [38, 49, "that were to serve the monarchy. But eventually the monarchy came"],
  [40, 51, "to serve the Consortium."],
  [53, 69, "By the time of his death, the monarchy was all but abolished."],
  [55, 71, "Now the Kings in Keldagrim are but a distant memory..."],
  [57, 73, "with only the statue of King Alvis to remind the people of the"],
  [59, 75, "old days. The dark days."],
];
const STORY_TEXT_CHILD = 9;
const MAP_OPEN = 147;
/** [tick, head animation] of the transcript's lines, in its order: on the boat, then on the dock. */
const BOAT_LINES = [[148, HEAD.HAPPY_2], [155, HEAD.HAPPY_1], [162, HEAD.HAPPY_1], [166, HEAD.NEUTRAL_1], [171, HEAD.SHOCKED]];
const DOCK_LINES = [[187, HEAD.NEUTRAL_2], [195, HEAD.SHOCKED], [202, HEAD.NEUTRAL_2]];
const CRASH_OVER = 179;
const DOCK_SONG = 181;
const TO_DOCK = 183;
const DOCK_SHOWN = 184;
const DOCK_FADE_OUT = 211;

/**
 * `deps`: `canPlay(player)`; `lines(player)` the transcript's steps `{ boat, dock }`; `onHeadquarters(player)` once the
 * whole scene has played and Veldaban is to speak.
 */
function createOpening(api, deps) {
  const {
    ActionDialogue, DialogueChainBuilder, Location, NpcDialogue, NpcIdentifiers, ObjectIdentifiers, PlayerDialogue,
  } = api.core;
  // Live's heads: the boatman's own NPC on his lines, the one he is before the quest on the shared one.
  const boatman = () => api.core.CacheDefinitions.getNpcId("dwarf_city_boatman_mines");
  const BOATMAN_BOTH_ID = NpcIdentifiers.DWARVEN_BOATMAN_3; // 7725
  const GUARD_ID = NpcIdentifiers.BLACK_GUARD_BERSERKER; // 2232
  // The statue's concrete parts, on the map's own (2878, 10177): the player's quest state already hides the real ones.
  const STATUE_PARTS = [
    { id: ObjectIdentifiers.GIANT_DWARF_4, x: 2878, y: 10177, z: 2, type: 10, face: 0 },
    { id: ObjectIdentifiers.GIANT_DWARF_12, x: 2878, y: 10177, z: 1, type: 10, face: 0 },
    { id: ObjectIdentifiers.GIANT_DWARF_13, x: 2878, y: 10177, z: 0, type: 10, face: 0 },
  ];

  const Scenes = createQuestScenes(api, { onEnd: sceneEnded, recoveryAttribute: RECOVERY_ATTRIBUTE });
  /** player -> { owner, serial } from the start's fade until the copy opens, and from the headquarters to Veldaban. */
  const waiting = new Map();

  /** player -> the scene's latest mount on the full-screen overlay: its fades, never another feature's interface there. */
  const fades = new WeakMap();

  const isPlaying = (player) => waiting.has(player) || !!Scenes.get(player);

  // ------------------------------------------------------------------ the chat

  /** Shuts the open chatbox. The dialogue manager's chain goes with it, so the next chain starts after. */
  function closeChat(player) {
    const sender = player.getPacketSender();
    const open = sender.getChatboxGroupId();
    if (open >= 0) sender.closeInterface(open);
  }

  /** `present` (or an empty screen) as the chat, with nothing to continue, under `state.owner`. */
  function holdChat(player, state, present = null) {
    if (!present) closeChat(player);
    state.owner ??= Object.freeze({});
    state.boxed = !!present;
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new ActionDialogue(0, {
      execute: () => present && player.getPacketSender().withChatboxOwner(state.owner, present),
    }, true)), state.owner);
    state.held = player.getDialogueManager().getCurrent();
  }

  /** Whether the chat is still as the scene left it: its own line, or none. */
  function holdsChat(player, state) {
    const manager = player.getDialogueManager(), sender = player.getPacketSender();
    if (!manager.isActive() || manager.getOwner() !== state.owner || manager.getCurrent() !== state.held) return false;
    return state.boxed
      ? sender.getChatboxGroupId() >= 0 && sender.getChatboxOwner() === state.owner
      : sender.getChatboxGroupId() < 0;
  }

  /** Drops the scene's own chat and chain; another feature's stays. */
  function dropChat(player, state) {
    if (!state.owner) return;
    const manager = player.getDialogueManager();
    player.getPacketSender().closeChatboxFor(state.owner);
    if (manager.getOwner() === state.owner) manager.reset();
  }

  function sendBoth(player, name, text, anim) {
    const uid = (child) => (CHAT_BOTH << 16) | child;
    const sender = player.getPacketSender();
    NpcDialogue.sendDialogueChatLine(player, name, text);
    sender.sendChatboxInterface(CHAT_BOTH)
      .sendNpcHeadOnInterface(BOATMAN_BOTH_ID, uid(CHAT_BOTH_CHILD.NPC_HEAD))
      .sendPlayerHeadOnInterface(uid(CHAT_BOTH_CHILD.PLAYER_HEAD))
      .sendInterfaceAnimation(uid(CHAT_BOTH_CHILD.NPC_HEAD), anim)
      .sendInterfaceAnimation(uid(CHAT_BOTH_CHILD.PLAYER_HEAD), anim)
      .sendString(name, uid(CHAT_BOTH_CHILD.NAMES))
      .sendString(text, uid(CHAT_BOTH_CHILD.TEXT))
      .sendClientScript(SET_TEXT_ALIGN, 1, 1, NpcDialogue.chatLineHeight(text), uid(CHAT_BOTH_CHILD.TEXT))
      .sendString("", uid(CHAT_BOTH_CHILD.CONTINUE))
      .sendInterfaceFlagsRange(uid(CHAT_BOTH_CHILD.CONTINUE), -1, -1, 0);
  }

  /** A transcript step as a held line. A step without speaker ids is the one both shout. */
  function say(scene, step, npcId, anim) {
    const player = scene.owner;
    holdChat(player, scene.chat, () => {
      if (typeof step.player === "string") new PlayerDialogue(0, step.player, anim).sendHeld(player);
      else if (!step.speaker_ids) sendBoth(player, step.speaker, step.text, anim);
      else new NpcDialogue(0, npcId, step.text, step.speaker, anim).sendHeld(player);
    });
  }

  // ------------------------------------------------------------------ the picture

  function fade(player, out) {
    fades.set(player, Scenes.fade(player, out));
  }

  function closeFade(player) {
    const mount = fades.get(player);
    if (mount) player.getPacketSender().closeSubInterfaceMount(mount);
    fades.delete(player);
  }

  /** Whether the three slots the scene draws on hold nothing but its own fade and `overlay`. */
  function ownsScreen(player, overlay = null) {
    return [ATMOSPHERE_UID, HUD_UID, MODAL_UID].every((uid) => {
      const mount = player.getPacketSender().getSubInterfaceAt(uid);
      return !mount || mount === overlay || mount === fades.get(player);
    });
  }

  function closeOverlay(scene) {
    if (scene.overlay) scene.owner.getPacketSender().closeSubInterfaceMount(scene.overlay);
    scene.overlay = null;
  }

  /** Opens `group` at `uid`; false when a hook on its opening ended the scene or put something else there. */
  function openOverlay(scene, uid, group) {
    closeOverlay(scene);
    if (!goesOn(scene)) return false;
    const sender = scene.owner.getPacketSender();
    const mounted = sender.mountSubInterface(uid, group, 1);
    if (Scenes.get(scene.owner) !== scene) {
      sender.closeSubInterfaceMount(mounted);
      return false;
    }
    scene.overlay = mounted;
    scene.overlayUid = uid;
    return goesOn(scene);
  }

  const layer = (scene, group, child, hidden) =>
    scene.owner.getPacketSender().sendInterfaceDisplayState((group << 16) | child, hidden);

  function camera(scene, [, kind, x, y, height, rate, rate2]) {
    const at = Scenes.tileFor(scene, [x, y, 0]);
    const sender = scene.owner.getPacketSender();
    if (kind === "move") sender.sendCameraMoveTo(at.getX(), at.getY(), height, { rate, rate2 });
    else sender.sendCameraLookAt(at.getX(), at.getY(), height, { rate, rate2 });
  }

  // ------------------------------------------------------------------ the scene

  /** Whether the scene still has its player's screen; ends it otherwise. A stale step never ends a newer scene. */
  function goesOn(scene) {
    const player = scene.owner;
    if (Scenes.get(player) !== scene) return false;
    if (holdsChat(player, scene.chat) && ownsScreen(player, scene.overlay)
      && (!scene.overlay || player.getPacketSender().getSubInterfaceAt(scene.overlayUid) === scene.overlay)) return true;
    Scenes.end(player, false);
    return false;
  }

  /** The scene's steps by tick, each tick's in order. */
  function timeline(scene, words) {
    const player = scene.owner, sender = player.getPacketSender();
    const steps = new Map();
    const at = (tick, run) => steps.set(tick, [...(steps.get(tick) ?? []), run]);

    for (const row of CAMERAS) at(row[0], () => camera(scene, row));
    at(CAMERAS[0][0], () => fade(player, false));
    for (const [shown, hidden, child] of TITLE_CARDS) {
      at(shown, () => openOverlay(scene, HUD_UID, TITLES) && layer(scene, TITLES, child, false));
      at(hidden, () => {
        layer(scene, TITLES, child, true);
        closeOverlay(scene);
      });
    }
    at(STORY_OPEN, () => openOverlay(scene, MODAL_UID, STORY));
    STORY_LINES.forEach(([shown, hidden, text], line) => {
      at(shown, () => {
        sender.sendString(text, (STORY << 16) | (STORY_TEXT_CHILD + line));
        layer(scene, STORY, line, false);
      });
      at(hidden, () => layer(scene, STORY, line, true));
    });
    at(STORY_CLOSE, () => closeOverlay(scene));

    at(MAP_OPEN, () => openOverlay(scene, ATMOSPHERE_UID, BOAT_MAP));
    BOAT_LINES.forEach(([tick, anim], index) => at(tick, () => say(scene, words.boat[index], boatman(), anim)));
    at(BOAT_LINES[1][0], () => sender.sendSound(SOUND.STEAMSHIP, 1, 0));
    at(BOAT_LINES[4][0], () => sender.sendSound(SOUND.STEAMSHIP_CRASHES, 1, 0));
    at(CRASH_OVER, () => {
      holdChat(player, scene.chat);
      sender.sendSong(SONG.SILENCE, songFades(20));
    });
    at(DOCK_SONG, () => sender.sendSong(DOCK_SONGS[Math.floor(Math.random() * DOCK_SONGS.length)], songFades(0)));

    at(TO_DOCK, () => {
      Scenes.place(player, DOCK);
      closeOverlay(scene);
      if (!goesOn(scene)) return;
      fades.set(player, sender.mountSubInterface(ATMOSPHERE_UID, FADE, 1, { postScripts: [{ scriptId: FADE_SCRIPT, args: [0, 0, 0, 0, 0] }] }));
    });
    at(DOCK_SHOWN, () => {
      for (const part of scene.statue.splice(0)) api.core.ObjectManager.deregister(part, true);
      scene.guards = GUARD_TILES.map((tile) => Scenes.actor(scene, GUARD_ID, tile, [tile[0] - 1, tile[1]]));
      Scenes.face(player, BETWEEN_GUARDS);
      fade(player, false);
    });
    GUARD_TILES.forEach((_, index) => at(DOCK_SHOWN + 1 + index, () => scene.guards[index]?.forceChat(words.dock[0].text)));
    DOCK_LINES.forEach(([tick, anim], index) => at(tick, () => say(scene, words.dock[index + 1], GUARD_ID, anim)));
    at(DOCK_FADE_OUT, () => {
      holdChat(player, scene.chat);
      fade(player, true);
    });
    at(HEADQUARTERS_AT, () => leaveForHeadquarters(scene));
    return steps;
  }

  /** Plays the opening from the start's fade; false (and nothing done) when the player can't be taken now. */
  function play(player) {
    if (isPlaying(player) || !deps.canPlay(player) || player.getPrivateArea?.()
      || [HUD_UID, MODAL_UID].some((uid) => player.getPacketSender().getSubInterfaceAt(uid))) return false;
    const words = deps.lines(player);
    if (words?.boat?.length !== BOAT_LINES.length || words.dock?.length !== DOCK_LINES.length + 1) return false;
    const state = { owner: null, serial: player.getTeleportSerial() };
    waiting.set(player, state);
    player.setAttribute(MUSIC_HOLD_ATTRIBUTE, true);
    player.getMovementQueue().reset().setBlockMovement(true);
    holdChat(player, state);
    player.getPacketSender().sendSong(SONG.SILENCE, songFades(50));
    fade(player, true);
    Scenes.later(player, OPEN, () => {
      if (waiting.get(player) !== state) return;
      const ready = holdsChat(player, state) && ownsScreen(player) && stillHere(player, state);
      waiting.delete(player);
      dropChat(player, state);
      if (ready) open(player, words);
      else letGo(player);
    });
    return true;
  }

  function open(player, words) {
    const scene = Scenes.open(player, "giant-dwarf-boat", BOUNDS, {
      barsFollowers: true, allowSummonPet: false,
      process: (mobile) => { if (mobile === player && Scenes.get(player)) goesOn(Scenes.get(player)); },
    }, { instance: { sourceChunk: SOURCE_CHUNK, size: CHUNKS }, at: PALACE, exit: SAFE_EXIT });
    scene.chat = { owner: null };
    scene.statue = STATUE_PARTS.map((part) => Scenes.loc(scene, part));
    Scenes.controls(player, true, true);
    holdChat(player, scene.chat);
    view(player, true);
    player.setPositionToFace(null);
    player.getPacketSender().sendSong(SONG.CREST_OF_A_WAVE, songFades(0));
    for (const [tick, run] of timeline(scene, words)) {
      Scenes.later(scene, tick - OPEN, () => {
        // Tasks run before the area's own check, and a step can end the scene for the next one.
        for (const step of run) {
          if (!goesOn(scene)) return;
          step();
        }
      });
    }
  }

  /** The real headquarters behind the fade; the cutscene comes off two ticks later and Veldaban speaks three after. */
  function leaveForHeadquarters(scene) {
    const player = scene.owner;
    scene.finished = true;
    Scenes.end(player, false, { release: false });
    player.moveTo(new Location(...HEADQUARTERS));
    player.setPositionToFace(null);
    player.getPacketSender().sendCameraReset();
    const state = { owner: null, serial: player.getTeleportSerial() };
    waiting.set(player, state);
    holdChat(player, state);
    const ours = () => waiting.get(player) === state && stillHere(player, state);
    Scenes.later(player, RELEASE - HEADQUARTERS_AT, () => {
      if (waiting.get(player) !== state) return;
      release(player);
      headquartersSong(player);
      if (ours()) player.getMovementQueue().setBlockMovement(true); // until he speaks
      if (ownsScreen(player)) fade(player, false);
      else closeFade(player);
    });
    Scenes.later(player, VELDABAN - HEADQUARTERS_AT, () => {
      if (waiting.get(player) !== state) return;
      const speaks = ours() && holdsChat(player, state) && ownsScreen(player);
      waiting.delete(player);
      dropChat(player, state);
      player.getMovementQueue().setBlockMovement(false);
      if (speaks) deps.onHeadquarters(player);
    });
  }

  /** The area's song, chosen for it: marked as the one playing, the area keeps it and moves on when it ends. Shuffle and Single play their own. */
  function headquartersSong(player) {
    const { Music } = api.core;
    if ((player.getAudioSettings?.()?.[Music.MODE_VARP] ?? Music.AREA_MODE) !== Music.AREA_MODE) return;
    player.getSession?.()?.setCurrentMusicTrack?.(HEADQUARTERS_SONG);
    player.getPacketSender().sendSong(HEADQUARTERS_SONG);
  }

  /** Where the scene last put the player, and alive. */
  const stillHere = (player, state) => player.getTeleportSerial() === state.serial && player.getHitpoints() > 0;

  function view(player, on) {
    player.getPacketSender().sendVarbit(FOV_CLAMP_VARBIT, on ? 1 : 0)
      .sendConfig(AREA_SOUNDS_VOLUME_VARP, on ? AREA_SOUNDS_VOLUME : 0).sendConfig(AREA_SOUNDS_OVERRIDE_VARP, on ? 1 : 0)
      .sendVarbit(DRAW_DISTANCE_OVERRIDE_VARBIT, on ? 1 : 0).sendInterfaceScript(SET_DRAW_DISTANCE_SCRIPT);
  }

  /** The controls, tabs, camera and music back. */
  function release(player) {
    Scenes.controls(player, false);
    view(player, false);
    player.getPacketSender().sendCameraReset();
    player.setAttribute(MUSIC_HOLD_ATTRIBUTE, false);
  }

  function letGo(player) {
    release(player);
    closeFade(player);
  }

  function sceneEnded(player, scene, logout) {
    closeOverlay(scene);
    dropChat(player, scene.chat);
    if (scene.finished) return;
    player.setAttribute(MUSIC_HOLD_ATTRIBUTE, false);
    if (logout) return;
    view(player, false);
    closeFade(player);
    // The copy is gone: never the tile beside it.
    player.moveTo(new Location(...SAFE_EXIT));
  }

  /** Dead, or gone, between the scene's two real-map stretches. */
  function stopWaiting(player) {
    const state = waiting.get(player);
    if (!state) return;
    waiting.delete(player);
    Scenes.cancel(player);
    dropChat(player, state);
    letGo(player);
  }

  function loggedOut({ player }) {
    if (!player || !waiting.delete(player)) return;
    Scenes.cancel(player);
    player.setAttribute(MUSIC_HOLD_ATTRIBUTE, false);
  }

  holdSceneClicks(api, isPlaying, stopWaiting);
  api.onPlayerLogout(loggedOut);

  return { play, isPlaying };
}

module.exports = { createOpening };
