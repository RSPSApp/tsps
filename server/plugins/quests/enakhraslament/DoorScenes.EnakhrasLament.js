/**
 * Enakhra's Lament: the four scenes a limb door plays as its lock opens (rsprox 243/923317), the pedestal's as its head
 * is fitted, and the last one, once Akthanakos has given the Camulet (rsprox.com 545344dee44043a1aa9cb3153306871d).
 *
 * Continuing "Ow, my head..." fades the screen out with the scene's jingle. Three ticks later the player stands in a
 * copy of the temple's top floor (plane 3) near that door, the cast appears, and the screen fades in under the
 * "enakh_film" overlay. The lines carry no "Click here to continue": each comes at its own tick. At the last tick
 * the player is back on the tile they opened the door from, with the screen clear, and the door has taken its limb.
 *
 * Events are [ticks after that continue, kind, ...]; tiles are the temple's own. The recorded ticks start at 1773 (right
 * arm), 1833 (left leg), 1917 (left arm) and 1994 (right leg); in 545344de they are 3920 (the pedestal) and 4304 (the
 * last). The words are the transcript's; the heads' animations are the recording's. The player is drawn as the invisible
 * NPC while the scene is up.
 *
 * Any other way out (a logout, a death, a move, another chat) leaves the limb or head with the player, and fitting it plays the scene
 * again; the last scene plays again from Akthanakos's talk. One who dies in a scene is back on that tile at once, where
 * the death goes on as any other.
 * Ours: hidelocops has no sender here.
 */
const { createQuestScenes, holdSceneClicks } = require("../QuestScenes");
const { died } = require("../../world/Landing.js");
const { createSceneChat } = require("./SceneChat.EnakhrasLament");

const PAGE = "Enakhra's Lament";
const EXIT_ATTRIBUTE = "enakhras-lament:scene-exit";
const FLOOR = 3;
const OPEN_TICK = 3;
const ENAKHRA = 3581, AKTHANAKOS = 3582, KNIGHT = 3583, SKELETON = 3584;
const BONEPILE = 11157;
const BONES = 526;
const CAMERA = { rate: 100, rate2: 0 };
const ATMOSPHERE_UID = (161 << 16) | 1;
const FILM_INTERFACE = 117; // enakh_film
const HEAD_GROUP = 231; // chat_left
const SILENCE = 147;
const INVISIBLE_NPC = 716; // desert_treasure_invisible_npc
const VISIBLE = -1;
const RUMBLE_SOUND = 1557; // enak_interference_loop
const DEATH_ANIMATION = 836;
const BLOOD_IMPACT = 377, ICE_IMPACT = 369;
/** Each impact's area sound: blood_barrage_impact and ice_barrage_impact. */
const IMPACT_SOUNDS = new Map([[BLOOD_IMPACT, 102], [ICE_IMPACT, 168]]);
const IMPACT_SOUND_RANGE = 5;
/** The spell Enakhra casts in the first and last scenes: client cycles, and heights as the packet has them. */
const SPELL = { start: 51, end: 151, startHeight: 172, endHeight: 0, angle: 16, progress: 64 };
const HIT = { damage: 50, splat: 17 };
/** The last scene's cast, and how a Mahjarrat changes form or leaves: the varbits follow each change. */
const FREED_AKTHANAKOS = 12397, HOODED_ENAKHRA = 12395, MAHJARRAT_AKTHANAKOS = 12398, MAHJARRAT_ENAKHRA = 3576;
const VANISH_ANIMATION = 10136, TELEPORT_IN_SOUND = 6767, TELEPORT_OUT_SOUND = 6833;
const AKTHANAKOS_GLOW = 2391, ENAKHRA_GLOW = 2389;
const WALL_VARBIT = "enakh_largewall_multivar", ENAKHRA_FORM = "enakh_enakhra_form", AKTHANAKOS_FORM = "enakh_akthanakos_form";
const VARBITS = ["fov_clamp", "draw_distance_max_override"];
const VARPS = [["option_areasounds_override", 25], ["areasounds_override", 1]];

/**
 * `chunks`: the copied block's south-west chunk and its size; `at`: the player; `planes`: the temple's planes the copy
 * holds, the lowest first (the top floor alone when it is not given). A speaker is named by the head it shows.
 */
const SCENES = {
  north: {
    variant: "bottom-floor-of-enakhra-s-temple-open-door-to-the-north",
    jingle: 125, jingleLengthMs: 17100, rumble: 9, chunks: [390, 1165, 2, 3], at: [3129, 9327],
    events: [
      [6, "add", "enakhra", ENAKHRA, 3130, 9328, "south"],
      [6, "camera", [3129, 9322, 600], [3130, 9332, 250]],
      [7, "fadeIn"],
      [8, "face", "enakhra", 3131, 9330],
      [8, "anim", "enakhra", 1978],
      [8, "spell", 380, [3130, 9328], [3130, 9328], "enakhra"],
      [11, "line", 0, ENAKHRA, 567],
      [11, "anim", "enakhra", 862],
      [19, "end"],
    ],
  },
  "north-west": {
    variant: "bottom-floor-of-enakhra-s-temple-open-door-to-the-north-west",
    jingle: 127, jingleLengthMs: 25100, rumble: 19, chunks: [384, 1166, 3, 2], at: [3079, 9337],
    events: [
      [5, "add", "leader", KNIGHT, 3089, 9337, "south"],
      [5, "add", "first", KNIGHT, 3089, 9338, "south"],
      [5, "add", "second", KNIGHT, 3090, 9337, "south"],
      [5, "add", "third", KNIGHT, 3090, 9338, "south"],
      [5, "camera", [3090, 9332, 700], [3088, 9336, 300]],
      [6, "fadeIn"],
      [7, "line", 0, KNIGHT, 615],
      [11, "add", "enakhra", ENAKHRA, 3085, 9337, "east"],
      ...["leader", "first", "second", "third"].map((knight) => [13, "face", knight, 3085, 9337]),
      [15, "line", 1, ENAKHRA, 614],
      [18, "anim", "enakhra", 1979],
      [21, "bones", 3089, 9338], [21, "gfx", BLOOD_IMPACT, 3089, 9338],
      [22, "bones", 3090, 9337], [22, "gfx", BLOOD_IMPACT, 3090, 9337],
      [22, "hit", "first"],
      [23, "bones", 3090, 9338], [23, "gfx", BLOOD_IMPACT, 3090, 9338],
      [23, "anim", "first", DEATH_ANIMATION], [23, "hit", "second"],
      [24, "line", 2, KNIGHT, 596],
      [24, "anim", "second", DEATH_ANIMATION], [24, "hit", "third"],
      [25, "remove", "first"], [25, "anim", "third", DEATH_ANIMATION],
      [26, "remove", "second"],
      [27, "remove", "third"],
      [28, "line", 3, ENAKHRA, 13963],
      [28, "anim", "leader", 410], [28, "anim", "enakhra", 1979],
      [34, "gfx", ICE_IMPACT, 3089, 9337],
      [34, "line", 4, KNIGHT, 596],
      [41, "end"],
    ],
  },
  "south-west": {
    variant: "bottom-floor-of-enakhra-s-temple-open-door-to-the-south-west",
    jingle: 128, jingleLengthMs: 23100, rumble: 19, chunks: [384, 1160, 3, 3], at: [3079, 9297],
    events: [
      [5, "add", "enakhra", ENAKHRA, 3079, 9296, "south"],
      [5, "add", "akthanakos", AKTHANAKOS, 3079, 9294, "south"],
      [5, "camera", [3083, 9298, 350], [3080, 9296, 300]],
      [6, "fadeIn"],
      [7, "face", "akthanakos", 3079, 9296],
      [9, "line", 0, AKTHANAKOS, 589],
      [14, "line", 1, ENAKHRA, 610],
      [19, "line", 2, AKTHANAKOS, 567],
      [24, "line", 3, ENAKHRA, 592],
      [30, "walk", "akthanakos", 3079, 9291],
      [33, "line", 4, ENAKHRA, 13963],
      [33, "anim", "enakhra", 861, 5],
      [38, "end"],
    ],
  },
  "south-east": {
    variant: "bottom-floor-of-enakhra-s-temple-open-door-to-the-south-east",
    jingle: 126, jingleLengthMs: 18200, rumble: 13, chunks: [389, 1160, 3, 3], at: [3128, 9286],
    events: [
      [6, "add", "enakhra", ENAKHRA, 3129, 9286, "north"],
      [6, "loc", "bonepile", BONEPILE, 3129, 9287],
      [6, "camera", [3129, 9292, 850], [3129, 9288, 300]],
      [7, "fadeIn"],
      [8, "anim", "enakhra", 1978],
      [8, "spell", 374, [3129, 9286], [3129, 9287], null],
      [10, "line", 0, ENAKHRA, 588],
      [14, "removeLoc", "bonepile"],
      [14, "add", "skeleton", SKELETON, 3129, 9287, "south"],
      [19, "remove", "skeleton"],
      [19, "loc", "bonepile", BONEPILE, 3129, 9287],
      [21, "line", 1, ENAKHRA, 614],
      [21, "anim", "enakhra", 859],
      [27, "end"],
    ],
  },
  pedestal: {
    variant: "middle-floor-of-enakhra-s-temple-using-the-stone-head-cavity-on-the-pedestal",
    jingle: 129, jingleLengthMs: 21100, rumble: 17, chunks: [386, 1163, 4, 3], at: [3104, 9310],
    events: [
      [4, "add", "akthanakos", AKTHANAKOS, 3104, 9311, "south"],
      [4, "add", "enakhra", ENAKHRA, 3105, 9312, "south"],
      [4, "camera", [3100, 9309, 400], [3104, 9311, 225]],
      [5, "fadeIn"],
      [6, "face", "akthanakos", 3104, 9312],
      [6, "face", "enakhra", 3104, 9311],
      [6, "line", 0, ENAKHRA, 588],
      [11, "anim", "akthanakos", 856],
      [11, "line", 1, AKTHANAKOS, 596],
      [15, "anim", "enakhra", 1978], [15, "areaSound", 171, 3105, 9312],
      [18, "line", 2, ENAKHRA, 13963],
      [22, "line", 3, ENAKHRA, 614],
      [26, "glow", "akthanakos", ICE_IMPACT], [26, "glow", "enakhra", 366, 124],
      [26, "areaSound", IMPACT_SOUNDS.get(ICE_IMPACT), 3105, 9312],
      [29, "end"],
    ],
  },
  ending: {
    variant: "middle-floor-of-enakhra-s-temple-enakhra-cutscene",
    jingle: 130, jingleLengthMs: 42150, chunks: [387, 1160, 3, 3], planes: [1, 2], at: [3104, 9292],
    events: [
      [5, "add", "akthanakos", FREED_AKTHANAKOS, 3105, 9297, "south"],
      [5, "camera", [3098, 9297, 500], [3104, 9295, 350]],
      [6, "clear"],
      [7, "wallFalls"],
      [9, "varbit", WALL_VARBIT, 5],
      [11, "add", "enakhra", HOODED_ENAKHRA, 3104, 9294, "north"],
      [11, "glow", "enakhra", 392], [11, "face", "enakhra", 3105, 9297], [11, "sound", 197, 18],
      [13, "line", 0, HOODED_ENAKHRA, 554],
      [17, "line", 1, HOODED_ENAKHRA, 614],
      [22, "walk", "akthanakos", 3105, 9296],
      [23, "face", "akthanakos", 3104, 9294],
      [24, "line", 2, FREED_AKTHANAKOS, 568],
      [30, "anim", "akthanakos", VANISH_ANIMATION],
      [30, "add", "mahjarrat", MAHJARRAT_AKTHANAKOS, 3105, 9296, "south-west"],
      [30, "glow", "mahjarrat", AKTHANAKOS_GLOW], [30, "face", "mahjarrat", 3104, 9294],
      [30, "anim", "mahjarrat", 9880], [30, "sound", TELEPORT_IN_SOUND],
      [32, "varbit", AKTHANAKOS_FORM, 2], [32, "remove", "akthanakos"],
      [35, "anim", "enakhra", VANISH_ANIMATION],
      [35, "add", "rival", MAHJARRAT_ENAKHRA, 3104, 9294, "north"],
      [35, "glow", "rival", ENAKHRA_GLOW], [35, "face", "rival", 3105, 9297],
      [35, "anim", "rival", 10126], [35, "sound", TELEPORT_IN_SOUND],
      [37, "varbit", ENAKHRA_FORM, 2], [37, "remove", "enakhra"],
      [40, "line", 3, MAHJARRAT_ENAKHRA, 614],
      [47, "glow", "rival", ENAKHRA_GLOW], [47, "anim", "rival", 10127], [47, "sound", TELEPORT_OUT_SOUND],
      [49, "remove", "rival"],
      [51, "line", 4, MAHJARRAT_AKTHANAKOS, 567],
      [55, "glow", "mahjarrat", AKTHANAKOS_GLOW], [55, "anim", "mahjarrat", 9881], [55, "sound", TELEPORT_OUT_SOUND],
      [57, "varbit", AKTHANAKOS_FORM, 3], [57, "remove", "mahjarrat"],
      [60, "end"],
    ],
  },
};
/** The two halves of the wall Akthanakos had built, which the last scene brings down. */
const WALL_HALVES = [{ id: 11027, x: 3105, y: 9291, face: 2 }, { id: 11026, x: 3100, y: 9291, face: 0 }];
const WALL_FALL_ANIMATION = 3098, WALL_FALL_SOUND = 1563;

/**
 * `released(player, seen)` sends the quest's own varbits again: the last scene has shown its actors' forms and the fallen
 * wall. `seen`: the scene played to its last tick.
 */
function createDoorScenes(api, { released = () => {} } = {}) {
  const {
    ActionDialogue, Animation, DialogueChainBuilder, Direction, GameObject, Graphic, Item, ItemOnGroundManager, Location, NpcDialogue, ObjectManager,
  } = api.core;
  const cache = api.core.CacheDefinitions;
  const { loadTranscripts } = require("../QuestRuntime");
  const playing = new Map();
  const Scenes = createQuestScenes(api, { onEnd: ended, recoveryAttribute: EXIT_ATTRIBUTE });
  const FACING = { north: Direction.NORTH, east: Direction.EAST, south: Direction.SOUTH, "south-west": Direction.SOUTH_WEST };

  /** The scene's lines: what the transcript has after "A cutscene begins.", or all of a scene with a page of its own. */
  function linesOf(variant) {
    const steps = loadTranscripts(api)?.[PAGE]?.variants?.[variant] ?? [];
    const start = steps.findIndex((step) => step.text === "A cutscene begins.");
    return steps.slice(start + 1).filter((step) => step.type === "line");
  }

  function sceneVars(player, on) {
    const sender = player.getPacketSender();
    for (const name of VARBITS) sender.sendVarbit(cache.getVarbitId(name), on ? 1 : 0);
    for (const [name, value] of VARPS) sender.sendConfig(cache.getVarpId(name), on ? value : 0);
  }

  /** Silence, then the jingle; the copy's own track is silence too, so the temple's music waits for the end. */
  function music(player, { jingle, jingleLengthMs }) {
    const session = player.getSession?.();
    if (typeof session?.setCurrentMusicTrack === "function") session.setCurrentMusicTrack(SILENCE);
    else player.getPacketSender().sendSong(SILENCE);
    player.getPacketSender().sendJingle(jingle, jingleLengthMs);
  }

  /** A line without "Click here to continue". */
  function line(player, state, index, head, animation) {
    const { speaker, text } = state.lines[index];
    const component = (child) => (HEAD_GROUP << 16) | child;
    const show = () => state.chat.present(() => {
      const sender = player.getPacketSender();
      NpcDialogue.sendDialogueChatLine(player, speaker, text);
      sender.sendChatboxInterface(HEAD_GROUP).sendString(text, component(6)).sendString("", component(5))
        .sendInterfaceFlagsRange(component(5), -1, -1, 0);
      sender.sendNpcHeadOnInterface(head, component(2)).sendString(speaker, component(4));
      sender.sendInterfaceAnimation(component(2), animation);
    });
    state.chat.start(new DialogueChainBuilder().add(new ActionDialogue(0, { execute: show }, true)));
  }

  function apply(player, state, [, kind, ...args]) {
    const sender = player.getPacketSender();
    const { scene, cast } = state;
    const tile = ([x, y]) => Scenes.tileFor(player, [x, y, 0]);
    switch (kind) {
      case "add": {
        const [key, id, x, y, facing] = args;
        cast[key] = Scenes.actor(scene, id, [x, y, 0], null, { direction: FACING[facing].getId() });
        return;
      }
      case "remove":
        if (cast[args[0]]) Scenes.removeActor(scene, cast[args[0]]);
        delete cast[args[0]];
        return;
      case "loc": {
        const [key, id, x, y] = args;
        cast[key] = Scenes.loc(scene, { id, x, y });
        return;
      }
      case "removeLoc":
        scene.locs.splice(scene.locs.indexOf(cast[args[0]]), 1);
        ObjectManager.deregister(cast[args[0]], true);
        delete cast[args[0]];
        return;
      case "camera": return Scenes.camera(player, args[0], args[1], CAMERA);
      case "fadeIn":
        // The film takes the fade's place at once.
        Scenes.fade(player, false);
        sender.mountSubInterface(ATMOSPHERE_UID, FILM_INTERFACE, 1);
        return;
      case "clear": return Scenes.fade(player, false);
      case "face": return cast[args[0]] && Scenes.face(cast[args[0]], [args[1], args[2]]);
      case "walk": return cast[args[0]] && Scenes.walk(cast[args[0]], [args[1], args[2], 0]);
      case "anim": return cast[args[0]]?.performAnimation(new Animation(args[1], args[2] ?? 0));
      case "glow": return cast[args[0]]?.performGraphic(Graphic.atHeight(args[1], args[2] ?? 0));
      case "sound": return sender.sendSoundEffect(args[0], args[1] ?? 1, 0, 255);
      case "areaSound": {
        const at = tile([args[1], args[2]]);
        return sender.sendAreaSound(args[0], at.getX(), at.getY(), at.getZ(), 1, 0, IMPACT_SOUND_RANGE);
      }
      case "varbit": return sender.sendVarbit(cache.getVarbitId(args[0]), args[1]);
      case "wallFalls":
        for (const { id, x, y, face } of WALL_HALVES) {
          sender.sendObjectAnimation(new GameObject(id, tile([x, y]), 10, face, scene.area), new Animation(WALL_FALL_ANIMATION));
          sender.sendSoundEffect(WALL_FALL_SOUND, 1, 0, 255);
        }
        return;
      case "gfx": {
        const at = tile([args[1], args[2]]);
        sender.sendGraphic(new Graphic(args[0]), at);
        return sender.sendAreaSound(IMPACT_SOUNDS.get(args[0]), at.getX(), at.getY(), at.getZ(), 1, 0, IMPACT_SOUND_RANGE);
      }
      case "hit":
        return cast[args[0]]?.showHitsplat(HIT.damage, { mine: HIT.splat, others: HIT.splat }, { current: 0, max: HIT.damage });
      case "bones":
        Scenes.prop(ItemOnGroundManager.registerLocation(player, new Item(BONES, 1), tile([args[0], args[1]]), scene.area));
        return;
      case "spell": {
        const [id, from, to, target] = args;
        return sender.sendProjectile(tile(from), tile(to), 0, SPELL.end, id, SPELL.startHeight / 4, SPELL.endHeight / 4,
          target ? cast[target] : null, SPELL.start, SPELL.angle, SPELL.progress);
      }
      case "line": return line(player, state, args[0], args[1], args[2]);
      case "end":
        // Moved out on this very tick: leaving the copy ends the scene, and they stay where they were put.
        if (!scene.area?.contains(player.getLocation())) return;
        state.seen = true;
        state.finished?.();
        return Scenes.end(player, false);
      default: throw new Error(`${PAGE}: unknown scene event ${kind}`);
    }
  }

  function open(player, state) {
    const { chunks: [chunkX, chunkY, width, height], at, rumble, events, planes = [FLOOR] } = state.spec;
    const chunks = [];
    for (const [level, plane] of planes.entries()) {
      for (let x = 0; x < width; x++) for (let y = 0; y < height; y++) chunks.push([x, y, level, chunkX + x, chunkY + y, plane]);
    }
    state.scene = Scenes.open(player, `enakhra-${state.kind}`,
      [[chunkX * 8, (chunkX + width) * 8 - 1, chunkY * 8, (chunkY + height) * 8 - 1, 0]],
      { musicTrack: SILENCE, canAttack: () => false },
      {
        instance: { sourceChunk: [chunkX, chunkY], layout: { size: [width, height], filler: [chunkX, chunkY, planes[0]], chunks } },
        at: [...at, 0], exit: state.exit,
      });
    if (rumble) player.getPacketSender().sendSoundEffect(RUMBLE_SOUND, rumble, 0, 255);
    player.setNpcTransformationId(INVISIBLE_NPC);
    const byTick = Map.groupBy(events, ([tick]) => tick);
    const step = (tick) => Scenes.later(state.scene, 1, () => {
      if (playing.get(player) !== state) return;
      if (died(player) || state.chat.replaced()) return stop(player);
      for (const event of byTick.get(tick) ?? []) if (playing.get(player) === state) apply(player, state, event);
      if (playing.get(player) === state) step(tick + 1);
    });
    step(OPEN_TICK + 1);
  }

  function release(player, state) {
    player.setNpcTransformationId(VISIBLE);
    Scenes.cancel(player);
    state.chat.close();
    Scenes.controls(player, false);
    if (died(player)) {
      // The death holds them until the respawn, and lets go itself.
      player.getMovementQueue().setBlockMovement(true);
      player.setUntargetable(true);
    }
    sceneVars(player, false);
    Scenes.closeFade(player);
    released(player, state.seen === true);
  }

  /** The player has died in it, or has another chat up: nothing more of it plays. */
  function stop(player) {
    const state = playing.get(player);
    if (!state) return;
    if (state.scene) return Scenes.end(player, false);
    playing.delete(player);
    release(player, state);
  }

  /** Runs for every way out: the last event, a logout, or leaving the copy (a death), who stays where they are. */
  function ended(player, scene, logout) {
    const state = playing.get(player);
    if (!state || state.scene !== scene) return;
    playing.delete(player);
    if (logout) return;
    release(player, state);
    if (!scene.leftArea) player.moveTo(new Location(...state.exit));
  }

  /** Called on "A cutscene begins."; false when the player is in one already. `finished` runs only at the last tick. */
  function play(player, kind, finished) {
    if (playing.has(player) || died(player)) return false;
    const from = player.getLocation();
    const spec = SCENES[kind];
    const state = { kind, spec, finished, scene: null, cast: {}, chat: createSceneChat(player), lines: linesOf(spec.variant), exit: [from.getX(), from.getY(), from.getZ()] };
    playing.set(player, state);
    player.getPacketSender().sendInterfaceRemoval(); // the talk that led to it
    Scenes.controls(player, true, true);
    sceneVars(player, true);
    Scenes.fade(player, true);
    music(player, spec);
    darken(player, state, from, 1);
    return true;
  }

  /** The ticks the screen takes to go dark: one who is moved, killed or spoken to in them is let go. */
  function darken(player, state, from, tick) {
    Scenes.later(player, 1, () => {
      if (playing.get(player) !== state) return;
      if (died(player) || !player.getLocation().equals(from) || state.chat.replaced()) return stop(player);
      if (tick === OPEN_TICK) open(player, state);
      else darken(player, state, from, tick + 1);
    });
  }

  /** Before the copy opens there is no scene to end; the player is still at the door. */
  function loggedOut(player) {
    const state = playing.get(player);
    if (!state || state.scene) return;
    playing.delete(player);
    Scenes.cancel(player);
  }

  holdSceneClicks(api, (player) => playing.has(player), stop);
  api.onCustomEvent("player:death-held", ({ player }) => stop(player));

  return { play, loggedOut, isPlaying: (player) => playing.has(player), SCENES };
}

module.exports = { createDoorScenes };
