/**
 * Enakhra's Lament: the four scenes a limb door plays as its lock opens (rsprox 243/923317).
 *
 * Continuing "Ow, my head..." fades the screen out with the scene's jingle. Three ticks later the player stands in a
 * copy of the temple's top floor (plane 3) near that door, the cast appears, and the screen fades in under the
 * "enakh_film" overlay. The lines carry no "Click here to continue": each comes at its own tick. At the last tick
 * the player is back on the tile they opened the door from, with the screen clear, and the door has taken its limb.
 *
 * Events are [ticks after that continue, kind, ...]; tiles are the temple's own. The recorded ticks start at 1773 (right
 * arm), 1833 (left leg), 1917 (left arm) and 1994 (right leg). The words are the transcript's; the heads' animations
 * are the recording's.
 *
 * Any other way out (a logout, a death, a move) leaves the limb with the player, and fitting it plays the scene again.
 * Ours: hidelocops has no sender here.
 */
const { createQuestScenes, holdSceneClicks } = require("../QuestScenes");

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
const RUMBLE_SOUND = 1557; // enak_interference_loop
const DEATH_ANIMATION = 836;
const BLOOD_IMPACT = 377, ICE_IMPACT = 369;
/** Each impact's area sound: blood_barrage_impact and ice_barrage_impact. */
const IMPACT_SOUNDS = new Map([[BLOOD_IMPACT, 102], [ICE_IMPACT, 168]]);
const IMPACT_SOUND_RANGE = 5;
/** The spell Enakhra casts in the first and last scenes: client cycles, and heights as the packet has them. */
const SPELL = { start: 51, end: 151, startHeight: 172, endHeight: 0, angle: 16, progress: 64 };
const HIT = { damage: 50, splat: 17 };
const VARBITS = ["fov_clamp", "draw_distance_max_override"];
const VARPS = [["option_areasounds_override", 25], ["areasounds_override", 1]];

/** `chunks`: the copied block's south-west chunk and its size; `at`: the player. */
const SCENES = {
  north: {
    variant: "bottom-floor-of-enakhra-s-temple-open-door-to-the-north",
    jingle: 125, rumble: 9, chunks: [390, 1165, 2, 3], at: [3129, 9327],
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
    jingle: 127, rumble: 19, chunks: [384, 1166, 3, 2], at: [3079, 9337],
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
    jingle: 128, rumble: 19, chunks: [384, 1160, 3, 3], at: [3079, 9297],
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
    jingle: 126, rumble: 13, chunks: [389, 1160, 3, 3], at: [3128, 9286],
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
};

function createDoorScenes(api) {
  const {
    ActionDialogue, Animation, DialogueChainBuilder, Direction, Graphic, Item, ItemOnGroundManager, Location, NpcDialogue, ObjectManager,
  } = api.core;
  const cache = api.core.CacheDefinitions;
  const { loadTranscripts } = require("../QuestRuntime");
  const playing = new Map();
  const Scenes = createQuestScenes(api, { onEnd: ended, recoveryAttribute: EXIT_ATTRIBUTE });
  const FACING = { north: Direction.NORTH, east: Direction.EAST, south: Direction.SOUTH };

  /** The scene's lines: what the transcript has after "A cutscene begins." */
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
  function music(player, jingle) {
    const session = player.getSession?.();
    if (typeof session?.setCurrentMusicTrack === "function") session.setCurrentMusicTrack(SILENCE);
    else player.getPacketSender().sendSong(SILENCE);
    player.getPacketSender().sendJingle(jingle);
  }

  function closeChat(player) {
    const sender = player.getPacketSender();
    const open = sender.getChatboxGroupId?.() ?? -1;
    if (open >= 0) sender.closeInterface(open);
    player.getDialogueManager().reset();
  }

  /** A line without "Click here to continue". */
  function line(player, state, index, head, animation) {
    const { speaker, text } = state.lines[index];
    const component = (child) => (HEAD_GROUP << 16) | child;
    const show = () => {
      const sender = player.getPacketSender();
      NpcDialogue.sendDialogueChatLine(player, speaker, text);
      sender.sendChatboxInterface(HEAD_GROUP).sendString(text, component(6)).sendString("", component(5))
        .sendInterfaceFlagsRange(component(5), -1, -1, 0);
      sender.sendNpcHeadOnInterface(head, component(2)).sendString(speaker, component(4));
      sender.sendInterfaceAnimation(component(2), animation);
    };
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new ActionDialogue(0, { execute: show }, true)));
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
      case "face": return cast[args[0]] && Scenes.face(cast[args[0]], [args[1], args[2]]);
      case "walk": return cast[args[0]] && Scenes.walk(cast[args[0]], [args[1], args[2], 0]);
      case "anim": return cast[args[0]]?.performAnimation(new Animation(args[1], args[2] ?? 0));
      case "gfx": {
        const at = tile([args[1], args[2]]);
        sender.sendGraphic(new Graphic(args[0]), at);
        return sender.sendAreaSound(IMPACT_SOUNDS.get(args[0]), at.getX(), at.getY(), at.getZ(), 1, 0, IMPACT_SOUND_RANGE);
      }
      case "hit":
        return cast[args[0]]?.showHitsplat(HIT.damage, { mine: HIT.splat, others: HIT.splat }, { current: 0, max: HIT.damage });
      case "bones":
        Scenes.prop(ItemOnGroundManager.registerLocation(player, new Item(BONES, 1), tile([args[0], args[1]]), scene.area, { goesGlobal: false }));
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
        state.finished?.();
        return Scenes.end(player, false);
      default: throw new Error(`${PAGE}: unknown scene event ${kind}`);
    }
  }

  function open(player, state) {
    const { chunks: [chunkX, chunkY, width, height], at, rumble, events } = state.spec;
    const chunks = [];
    for (let x = 0; x < width; x++) for (let y = 0; y < height; y++) chunks.push([x, y, 0, chunkX + x, chunkY + y, FLOOR]);
    state.scene = Scenes.open(player, `enakhra-${state.kind}`,
      [[chunkX * 8, (chunkX + width) * 8 - 1, chunkY * 8, (chunkY + height) * 8 - 1, 0]],
      { musicTrack: SILENCE, canAttack: () => false },
      {
        instance: { sourceChunk: [chunkX, chunkY], layout: { size: [width, height], filler: [chunkX, chunkY, FLOOR], chunks } },
        at: [...at, 0], exit: state.exit,
      });
    player.getPacketSender().sendSoundEffect(RUMBLE_SOUND, rumble, 0, 255);
    const byTick = Map.groupBy(events, ([tick]) => tick);
    for (const [tick, due] of byTick) {
      Scenes.later(state.scene, tick - OPEN_TICK, () => {
        for (const event of due) if (playing.get(player) === state) apply(player, state, event);
      });
    }
  }

  function release(player) {
    Scenes.cancel(player);
    closeChat(player);
    Scenes.controls(player, false);
    sceneVars(player, false);
    Scenes.closeFade(player);
  }

  /** Runs for every way out: the last event, a logout, or leaving the copy (a death), who stays where they are. */
  function ended(player, scene, logout) {
    const state = playing.get(player);
    if (!state || state.scene !== scene) return;
    playing.delete(player);
    if (logout) return;
    release(player);
    if (!scene.leftArea) player.moveTo(new Location(...state.exit));
  }

  /** Called on "A cutscene begins."; false when the player is in one already. `finished` runs only at the last tick. */
  function play(player, kind, finished) {
    if (playing.has(player)) return false;
    const from = player.getLocation();
    const spec = SCENES[kind];
    const state = { kind, spec, finished, scene: null, cast: {}, lines: linesOf(spec.variant), exit: [from.getX(), from.getY(), from.getZ()] };
    playing.set(player, state);
    closeChat(player);
    Scenes.controls(player, true, true);
    sceneVars(player, true);
    Scenes.fade(player, true);
    music(player, spec.jingle);
    Scenes.later(player, OPEN_TICK, () => {
      if (playing.get(player) !== state) return;
      if (player.getHitpoints() > 0 && player.getLocation().equals(from)) {
        open(player, state);
        return;
      }
      // Moved or killed while the screen went dark.
      playing.delete(player);
      release(player);
    });
    return true;
  }

  /** Before the copy opens there is no scene to end; the player is still at the door. */
  function loggedOut(player) {
    const state = playing.get(player);
    if (!state || state.scene) return;
    playing.delete(player);
    Scenes.cancel(player);
  }

  holdSceneClicks(api, (player) => playing.has(player));

  return { play, loggedOut, isPlaying: (player) => playing.has(player), SCENES };
}

module.exports = { createDoorScenes };
