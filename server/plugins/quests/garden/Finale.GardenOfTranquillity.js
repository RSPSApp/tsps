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

const { gone } = require("../../world/ScopedTalks");
const { onNextLine } = require("../../world/NextLine");
const { onTheWay } = require("../../world/Landing");

const CHATBOX = (162 << 16) | 568;
const LINES = new Set([231, 217]);
/** A message box and an object box: what an item or an answered prompt says. */
const MESSAGE_BOXES = new Set([229, 193]);
/** Packets that bring no message box of their own: a Continue, a window closed, a step, a look, chat, and what no hand sends. */
const PASSIVE = new Set(["dialogue_continue", "interface_close", "interaction_stop", "move", "pathfind", "movement_input", "face",
  "set_heading", "examine_npc", "examine_object", "examine_world_entity", "chat", "chat_filter", "clan_chat", "private_message",
  "hello", "ping", "login", "handshake", "logout", "raw", "varp_transmit", "plugin_message", "local_trigger"]);
const BUSY = 12393;
const COMPLETION_SCROLL = 153;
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
  const Scenes = createQuestScenes(api, { onEnd: sceneEnded, recoveryAttribute: EXIT_ATTRIBUTE, ownHold: true });
  const cut = createCutscene(api, Scenes, (player, current) => {
    playing.get(player).camera = current;
  });
  const playing = new Map();
  const leaving = new WeakSet();
  const retired = new WeakSet();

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
    if (playing.has(player) || unavailable(player)) return false;
    const words = { scene: lines(), tail: tailLines() };
    const state = { scene: null, cast: {}, onDone, there: onTheWay(player) };
    playing.set(player, state);
    cut.closeChat(player);
    player.getMovementQueue().reset().setBlockMovement(true);
    Scenes.adopt(player);
    state.hold = player.getMovementQueue().getBlockMovementGeneration();
    Scenes.fade(player, true);
    Scenes.later(player, T.open, () => open(player, state, words));
    return true;
  }

  function open(player, state, words) {
    if (playing.get(player) !== state) return;
    // A server stop that is called off ends a death early: the respawned player is alive, and no longer in the garden.
    if (!state.there()) {
      Scenes.closeFade(player);
      return abort(player, false);
    }
    const scene = Scenes.open(player, SCENE, D.bounds, { musicTrack: D.song }, { instance: D.instance, at: D.at, exit: D.exit });
    state.scene = scene;
    // An item used in the fade can have put its own hold in the place of this one.
    Scenes.adopt(player);
    Scenes.controls(player, true, true);
    state.hold = player.getMovementQueue().getBlockMovementGeneration();
    state.map = player.getPacketSender().getMinimapStateWrites();
    cut.sceneVars(player, true);
    Scenes.hideTabs(player);
    state.cinematic = Scenes.watchCinematic(player);
    cut.music(player, D.song, D.jingle);
    for (const [key, actor] of Object.entries(D.actors)) {
      state.cast[key] = Scenes.actor(scene, cut.npc(actor.npc), actor.tile, actor.face);
    }
    const at = (tick, action) => Scenes.later(scene, tick - T.open, action);
    cut.schedule(player, scene, T.open, state.cast, D.events);
    cut.speak(player, scene, T.open, state.cast, D.cameras, words.scene, D.lines, () => {
      state.mount = player.getPacketSender().getSubInterfaceAt(CHATBOX);
    });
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
    const queue = player.getMovementQueue(), sender = player.getPacketSender();
    // Another scene keeps its own hold. An item's hold for a few ticks is no reason to stop.
    if (state.cinematic()) {
      queue.reset().setBlockMovement(true);
      Scenes.adopt(player);
      state.hold = queue.getBlockMovementGeneration();
    }
    const serial = player.getTeleportSerial(), starts = player.getTeleportStarts();
    const forced = player.getForceMovementGeneration?.();
    Scenes.later(player, T.release - T.back, () => {
      // An item used or a prompt answered before now may have its message box up: the Queen speaks over that. Another talk or
      // menu stays.
      const chat = sender.getSubInterfaceAt(CHATBOX), keepChat = chat !== state.mount && !messageBox(player);
      const keepMinimap = sender.getMinimapStateWrites() !== state.map;
      // A close click empties the chatbox; only another chatbox window took the scene's place.
      const ownScene = state.cinematic();
      const displaced = (keepChat && chat) || keepMinimap || !ownScene
        || player.getTeleportSerial() !== serial || player.getTeleportStarts() !== starts
        || player.getForceMovementGeneration?.() !== forced;
      if (ownScene) Scenes.adopt(player);
      const released = cut.release(player, { keepChat, keepMinimap, camera: state.camera, cinematic: state.cinematic });
      if (!released || displaced || unavailable(player)
        || !player.getLocation().equals(new api.core.Location(...D.exit))) return abort(player, false);
      queue.setBlockMovement(true);
      sender.sendVarbit(BUSY, 1);
      state.tail = {
        released: cut.watchRelease(player),
        blocks: queue.getBlockMovementGeneration(), busy: sender.getBusyWrites(),
        tile: player.getLocation().clone(), serial: player.getTeleportSerial(), starts: player.getTeleportStarts(),
        forced: player.getForceMovementGeneration?.(), map: sender.getMinimapStateWrites(), line: 0,
      };
      watchTail(player, state);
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

  function unavailable(player) {
    return gone(player) || player.isLeavingWorld?.() || api.core.Server?.isShuttingDown() || deps.eligible?.(player) === false;
  }

  function messageBox(player) {
    return MESSAGE_BOXES.has(player.getPacketSender().getChatboxGroupId()) && !player.getDialogueManager().isAwaitingAnswer();
  }

  function valid(player, state) {
    const tail = state.tail, sender = player.getPacketSender();
    if (!tail || unavailable(player) || !tail.tile.equals(player.getLocation())
      || tail.serial !== player.getTeleportSerial() || tail.starts !== player.getTeleportStarts()
      || tail.forced !== player.getForceMovementGeneration?.()
      || tail.map !== sender.getMinimapStateWrites()) return false;
    // A window over her line does not end the talk, and a message box from before the release only covers it. A box from
    // something the player has done since ends it, as another talk or menu in its place does (the Wiki guide: "Don't open any
    // interfaces after the end of the cutscene [...] otherwise you will have to fetch the king again").
    if (messageBox(player)) {
      const box = sender.getSubInterfaceAt(CHATBOX);
      if (tail.acted && box !== tail.box) return false;
      tail.box = box;
      if (tail.mount) {
        retired.add(tail.mount);
        tail.covered = true;
      }
      return true;
    }
    if (!tail.mount || tail.covered) return sender.getChatboxGroupId() < 0;
    return sender.getChatboxOwner() === tail && player.getDialogueManager().getOwner() === tail
      && sender.getSubInterfaceAt(CHATBOX) === tail.mount;
  }

  function closeTail(player, tail, complete = false) {
    const sender = player.getPacketSender(), manager = player.getDialogueManager();
    // Play can redraw the same line. Closing the old mount first would clear ownership.
    const live = sender.getChatboxOwner() === tail && sender.getSubInterfaceAt(CHATBOX);
    if (live && live !== tail.mount && live.groupId === sender.getChatboxGroupId() && LINES.has(live.groupId)) {
      retired.add(live);
      sender.closeChatboxFor(tail, live);
    }
    if (tail.mount) {
      retired.add(tail.mount);
      sender.closeChatboxFor(tail, tail.mount);
    }
    if (manager.getOwner() === tail) manager.reset();
    const queue = player.getMovementQueue();
    if (queue.getBlockMovementGeneration() === tail.blocks) queue.setBlockMovement(false);
    if (!complete && sender.getBusyWrites() === tail.busy && !sender.isBusyModal()) sender.sendVarbit(BUSY, 0);
  }

  // A queued answer can outlive both the line and the tick that retired it.
  function beforeReply(event) {
    const { player, packet, clickedMount } = event;
    const state = playing.get(player);
    if (state?.tail && !valid(player, state)) abort(player, false);
    const group = packet.type === "widget_action" ? packet.groupId : packet.widgetId >>> 16;
    const onBox = packet.type === "widget_action" && (LINES.has(group) || MESSAGE_BOXES.has(group));
    if (state?.tail && !onBox && !PASSIVE.has(packet.type)) state.tail.acted = true;
    if (packet.type !== "dialogue_continue" && packet.type !== "widget_action") return;
    if (LINES.has(group) && !onNextLine(event) && retired.has(clickedMount)) event.handled = true;
  }

  function continueTail(event) {
    const { player, groupId, clickedMount } = event;
    const state = playing.get(player), tail = state?.tail;
    if (!tail?.mount || !LINES.has(groupId)) return;
    if (!valid(player, state)) return abort(player, false);
    event.handled = true;
    if (tail.covered) return;
    if (groupId !== tail.mount.groupId || (!onNextLine(event) && clickedMount !== undefined && clickedMount !== tail.mount)) return;
    retired.add(tail.mount);
    tail.answering = true;
    try {
      player.getDialogueManager().handleResume(event.buttonId, event.action);
    } finally {
      tail.answering = false;
    }
    if (playing.get(player) === state) {
      tail.line++;
      tail.mount = player.getPacketSender().getSubInterfaceAt(CHATBOX);
    }
  }

  api.onCustomEvent("player:input", beforeReply);
  api.onInterfaceActionClick(continueTail);

  /** 8020-8032: four clicked lines, then `onDone` on the last continue. */
  function queenTalks(player, state, steps) {
    if (playing.get(player) !== state) return;
    if (!valid(player, state) || !state.tail.released()) return abort(player, false);
    // A window opened or closed since the release has had its own say on busy.
    const sender = player.getPacketSender(), tail = state.tail;
    if (tail.busy !== sender.getBusyWrites() && !sender.isBusyModal()) sender.sendVarbit(BUSY, 1);
    tail.busy = sender.getBusyWrites();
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
      if (!state.tail.answering || !valid(player, state)) return abort(player, false);
      finish(player, state);
    } });
    for (const entry of [...entries, after]) chain.add(entry);
    tail.show = () => {
      tail.covered = false;
      player.getDialogueManager().startDialog(chain, tail.line, tail);
      tail.mount = sender.getSubInterfaceAt(CHATBOX);
    };
    tail.show();
  }

  /**
   * From the release on. Lines closed some other way than their last continue (the client's close, another talk or menu): the
   * Queen's talk stops there. A line covered by a message box from before comes back once that box is gone. An item that held the
   * player meanwhile lets them go when it is done: they stay held until the Queen is.
   */
  function watchTail(player, state) {
    TaskManager.submit(new (class extends Task {
      constructor() { super(1, state, false); }
      execute() {
        if (playing.get(player) !== state) return this.stop();
        if (!valid(player, state)) {
          this.stop();
          return abort(player, false);
        }
        const tail = state.tail, queue = player.getMovementQueue();
        if (!queue.isMovementBlocked()) tail.blocks = queue.reset().setBlockMovement(true).getBlockMovementGeneration();
        if (tail.covered && !messageBox(player)) tail.show();
      }
    })());
  }

  function finish(player, state) {
    if (playing.get(player) !== state) return;
    playing.delete(player);
    closeTail(player, state.tail, true);
    const sender = player.getPacketSender();
    try {
      state.onDone?.(player);
    } finally {
      // Carry busy into the completion scroll. Its normal close paths release it.
      if (sender.getBusyWrites() === state.tail.busy) {
        if (player.getInterfaceId() === COMPLETION_SCROLL) sender.setBusyModal(true);
        else sender.sendVarbit(BUSY, 0);
      }
    }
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
    playing.delete(player);
    Scenes.cancel(player);
    if (state.tail) closeTail(player, state.tail);
    else if (player.getMovementQueue().getBlockMovementGeneration() === state.hold) player.getMovementQueue().setBlockMovement(false);
    deps.onAbort?.(player, logout);
  }

  function loggedOut({ player }) {
    if (player && !Scenes.get(player)) abort(player, true);
  }

  api.onPlayerLogout(loggedOut);
  // Live holds a level-up while the player is busy and announces it once the scroll is closed (6104be83 t7744-7747,
  // e8f98858 t3164-3167). Its pop-up would take the chatbox before the Queen's first line.
  api.onCustomEvent("skill-level-up:hold", (request) => { if (playing.has(request.player)) request.hold = true; });

  return { play, isPlaying: (player) => playing.has(player), tailSteps, T, SCENE, PAGE, VARIANT };
};
