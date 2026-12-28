/**
 * Animal Magnetism: Malcolm catches a chicken (the user's capture AnimalMagnetism, rev 243, ticks 1674-1842;
 * issue 3300 item 1, where only the lines played). Continuing "Stand back while I catches 'em..." sets
 * anma_main 90 and fades out; three ticks later the farm is a private copy with the cutscene state on
 * (cutscene_status, minimap, tabs, ops, fov_clamp, the draw distance and area sound overrides) and Malcolm
 * (4414) and the fowl (4419) in it. The ten lines are ordinary click-to-continue chat lines and every part of
 * the chase starts when the line before it is continued (data/scene.json holds each part's events by the
 * ticks after that continue). anma_main becomes 100 three ticks after the fowl's line is continued (1821),
 * while Malcolm bags it; the last continue plays the closing jingle, fades out and puts the player back on
 * the tile the chase began from (rsprox.com 6a2e12566b9e46298af1fce846130f3c, ticks 1196 and 1313: 3621,3530;
 * five more recordings, each on its own tile, are in docs/quests/animal-magnetism/README.md).
 *
 * The words are the dump's "...returning-to-alice-catching-the-chicken" lines; the heads and chat
 * animations per line are the capture's.
 *
 * Ours: talking to Malcolm again at stage 90 (a logout inside the scene) plays the scene again; live's
 * answer to that was not recorded. hidelocops has no sender here.
 */
const DATA = require("./data/scene.json");
const { createQuestScenes, holdSceneClicks } = require("../QuestScenes");

const VARIANT = "the-alive-undead-chickens-returning-to-alice-catching-the-chicken";
const SCENE = "animal-magnetism-chicken-chase";
const EXIT_ATTRIBUTE = "animal-magnetism:scene-exit";

/** The engine's flag for an NPC whose steps ignore collision (movement/Noclip.ts). */
const NOCLIP_FLAG = "movement:flying";

function createScene(api, common) {
  const { ActionDialogue, Animation, DialogueChainBuilder, Direction, Graphic, Location, NpcDialogue, PlayerDialogue } = api.core;
  const cache = api.core.CacheDefinitions;
  const { loadTranscripts } = require("../QuestRuntime");
  const { PAGE, STAGE } = common;
  const playing = new Map();
  const Scenes = createQuestScenes(api, { onEnd: ended, recoveryAttribute: EXIT_ATTRIBUTE });
  const FACING = { north: Direction.NORTH, east: Direction.EAST, south: Direction.SOUTH, west: Direction.WEST };

  function lines() {
    const steps = loadTranscripts(api)?.[PAGE]?.variants?.[VARIANT];
    if (!Array.isArray(steps) || steps.length !== DATA.lines.length) {
      throw new Error(`${PAGE}: the "${VARIANT}" transcript has ${steps?.length ?? 0} lines, the capture ${DATA.lines.length}`);
    }
    return steps;
  }

  function sceneVars(player, on) {
    const sender = player.getPacketSender();
    for (const [name, value] of DATA.varbits) sender.sendVarbit(cache.getVarbitId(name), on ? value : 0);
    for (const [name, value] of DATA.varps) sender.sendConfig(cache.getVarpId(name), on ? value : 0);
  }

  // Normal world 6a2e12566b9e46298af1fce846130f3c, ticks 1199 and 1304.
  const jingleLengthMs = { 235: 104000, 236: 5000 };

  /** Silence, then the jingle (1679 and 1833); the copy's own track is silence, so the farm's music stays off. */
  function music(player, jingle) {
    const session = player.getSession?.();
    if (typeof session?.setCurrentMusicTrack === "function") {
      session.setCurrentMusicTrack(DATA.silence);
    } else {
      player.getPacketSender().sendSong(DATA.silence);
    }
    player.getPacketSender().sendJingle(jingle, jingleLengthMs[jingle]);
  }

  function closeChat(player) {
    const sender = player.getPacketSender();
    const open = sender.getChatboxGroupId?.() ?? -1;
    if (open >= 0) sender.closeInterface(open);
    player.getDialogueManager().reset();
  }

  /** One of the scene's lines; continuing it closes the chat and starts the next part. */
  function line(player, state, index) {
    const step = state.words[index];
    const [head, anim] = DATA.lines[index];
    const own = typeof step.player === "string";
    const chain = new DialogueChainBuilder();
    chain.add(own ? new PlayerDialogue(0, step.player, anim) : new NpcDialogue(0, head, step.text, step.speaker, anim));
    chain.add(new ActionDialogue(1, { execute: () => {
      if (playing.get(player) !== state) return;
      closeChat(player);
      run(player, state, index + 1);
    } }, true));
    player.getDialogueManager().startDialogues(chain);
  }

  function add(state, key, npcKey, x, y, facing) {
    const npc = Scenes.actor(state.scene, DATA.npcs[npcKey], [x, y, 0], null, { direction: FACING[facing]?.getId?.() });
    npc?.setScriptedMovement?.(true);
    // Every step is a recorded tile: the cow walks over the fowl's and Malcolm's tiles (1754-1759) and, two tiles
    // wide, along the pen's fence, which our collision would not let it do.
    if (npc) {
      npc.setFlag("movement:walk-through-entities");
      npc.setFlag(NOCLIP_FLAG, true);
    }
    state.cast[key] = npc;
  }

  function apply(player, state, [, kind, ...args]) {
    const who = (key) => (key === "player" ? player : state.cast[key]);
    const sender = player.getPacketSender();
    switch (kind) {
      case "stage": return common.advance(player, args[0]);
      case "fadeOut": return Scenes.fade(player, true);
      case "fadeIn": return Scenes.fade(player, false);
      case "open": return open(player, state);
      case "camera": return Scenes.camera(player, DATA.camera.move, DATA.camera.look, { rate: DATA.camera.rates[0], rate2: DATA.camera.rates[1] });
      case "music": return music(player, args[0]);
      case "walk": return who(args[0]) && Scenes.walk(who(args[0]), [args[1], args[2], 0]);
      case "face": return who(args[0]) && Scenes.face(who(args[0]), [args[1], args[2]]);
      case "anim": return who(args[0])?.performAnimation(new Animation(args[1], args[2] ?? 0));
      case "gfx": return who(args[0])?.performGraphic(Graphic.delayed(args[1], args[2] ?? 0));
      case "sound": return sender.sendSound(args[0], 1, args[1] ?? 0);
      case "areaSound": {
        const at = Scenes.tileFor(player, [args[1], args[2], 0]);
        return sender.sendAreaSound(args[0], at.getX(), at.getY(), 0);
      }
      case "add": return add(state, args[0], args[1], args[2], args[3], args[4]);
      case "remove": {
        const npc = state.cast[args[0]];
        delete state.cast[args[0]];
        return npc && Scenes.removeActor(state.scene, npc);
      }
      case "say": return who(args[0])?.forceChat?.(args[1]);
      case "hit": return who(args[0])?.showHitsplat?.(args[1], { mine: args[2], others: args[2] }, { current: args[3], max: args[4] });
      case "line": return line(player, state, args[0]);
      case "camReset": return sender.sendCameraReset();
      case "end": return finish(player, state);
      default: throw new Error(`${PAGE}: unknown scene event ${kind}`);
    }
  }

  /** Runs segment `index` on the scene's clock (the player's own before the copy exists). */
  function run(player, state, index) {
    const byTick = new Map();
    for (const event of DATA.segments[index]) {
      if (!byTick.has(event[0])) byTick.set(event[0], []);
      byTick.get(event[0]).push(event);
    }
    for (const [tick, events] of byTick) {
      const act = () => {
        if (playing.get(player) !== state) return;
        events.forEach((event) => apply(player, state, event));
      };
      if (tick === 0) act();
      else Scenes.later(state.scene ?? player, tick, act);
    }
  }

  function open(player, state) {
    state.scene = Scenes.open(player, SCENE, DATA.bounds, { musicTrack: DATA.silence }, { instance: DATA.instance, at: DATA.at, exit: state.exit });
    Scenes.controls(player, true, true);
    sceneVars(player, true);
    Scenes.hideTabs(player);
    Scenes.face(player, DATA.playerFaces);
    for (const [key, npcKey, x, y, facing] of DATA.actors) add(state, key, npcKey, x, y, facing);
    // The later events of the opening segment were queued on the player; nothing else to move over.
  }

  /** Behind the fade: the real farm where the chase began, the cutscene state off, then the fade in (1842). */
  function finish(player, state) {
    playing.delete(player);
    state.done = true;
    Scenes.end(player, false, { release: false });
    player.moveTo(new Location(...state.exit));
    release(player);
  }

  function release(player) {
    closeChat(player);
    Scenes.controls(player, false);
    sceneVars(player, false);
    Scenes.restoreTabs(player);
    player.getPacketSender().sendCameraReset();
    Scenes.fade(player, false);
  }

  /** The scene went some other way (a logout, a death): nothing of it may keep running. */
  function ended(player, scene, logout) {
    const state = playing.get(player);
    if (!state || state.done) return;
    playing.delete(player);
    Scenes.cancel(player);
    if (!logout) {
      release(player);
      player.moveTo(new Location(...state.exit));
    }
  }

  /** Starts the chase: called when "Stand back while I catches 'em..." is continued. */
  function play(player) {
    if (playing.has(player)) return false;
    const from = player.getLocation();
    const state = { scene: null, cast: {}, words: lines(), done: false, exit: [from.getX(), from.getY(), from.getZ()] };
    playing.set(player, state);
    closeChat(player);
    player.getMovementQueue().reset().setBlockMovement(true);
    run(player, state, 0);
    return true;
  }

  function loggedOut({ player }) {
    const state = playing.get(player);
    if (!state || state.scene) return; // inside the copy the scene's own end handles it
    playing.delete(player);
    Scenes.cancel(player);
  }

  /**
   * The chase moves on from the continue of its own lines: a click that dropped the chat would leave the player in
   * the copy with movement locked.
   */
  holdSceneClicks(api, (player) => playing.has(player));

  return { play, loggedOut, isPlaying: (player) => playing.has(player), DATA, VARIANT, STAGE_AFTER: STAGE.CHICKENS };
}

module.exports = { createScene };
