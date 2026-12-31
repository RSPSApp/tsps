/**
 * What Garden of Tranquillity's two cutscenes share (Falador.GardenOfTranquillity.js and
 * Finale.GardenOfTranquillity.js), as the user's capture GardenOfTraquility (rev 243) plays them:
 *
 * - A spoken line is a held chathead (no "Click here to continue", nothing to click) that writes
 *   nothing to the chat history (no message_game for any of them, ticks 6539-6637 and 7839-8004),
 *   while its speaker says it overhead in parts two ticks apart. The parts are the capture's,
 *   stored as word counts of the transcript's text (data/cutscenes.json); the chatbox text breaks
 *   after every second part, as every recorded "<br>" does (6559, 6581, 6598, 6626, 7950, 7958, 7996).
 * - The scene's own settings go on with cutscene_status and off with it: fov_clamp,
 *   draw_distance_max_override and the two area-sound overrides (6516/6657, 7834/8018).
 *   hidelocops has no sender here; npc and obj ops are hidden with cutscene_status by QuestScenes.
 * - The words come from the dialogue dump ("Garden of Tranquillity"), never from this file.
 */
const DATA = require("./data/cutscenes.json");

const PAGE = "Garden of Tranquillity";
const CHAT_LEFT = 231;
const CHAT_RIGHT = 217;
const HEAD = 2;
const NAME = 4;
const CONTINUE = 5;
const TEXT = 6;
const SET_TEXT_ALIGN = 600; // if_settextalign
const CHAT_WIDTH = 380;
/** chat_left/chat_right line heights by drawn lines (two 28, three 20, else 16), as Dialogue sends them. */
const LINE_HEIGHTS = { 2: 28, 3: 20 };
const LINE_HEIGHT = 16;
/** The camera rates of every cut to a speaker (cam_moveto/cam_lookat rate 232, rate2 232). */
const CUT_RATES = [232, 232];
/** Ticks between a line's overhead parts. */
const SAY_GAP = 2;
const SCENE_VARBITS = [["fov_clamp", 1], ["draw_distance_max_override", 1]];
const SCENE_VARPS = [["option_areasounds_override", 56], ["areasounds_override", 1]];

/** The steps of `variant` after the step `from` and before the step `to` (both by id). */
function stepsBetween(api, variant, from, to) {
  const { loadTranscripts } = require("../QuestRuntime");
  const steps = loadTranscripts(api)?.[PAGE]?.variants?.[variant];
  if (!Array.isArray(steps)) throw new Error(`${PAGE}: no "${variant}" transcript`);
  const holder = findHolder(steps, from);
  if (!holder) throw new Error(`${PAGE}: "${variant}" has no step ${from}`);
  const start = holder.indexOf(holder.find((step) => step.id === from)) + 1;
  const end = holder.findIndex((step, index) => index >= start && step.id === to);
  return holder.slice(start, end < 0 ? holder.length : end);
}

/** The step list (the variant's own, or a condition's) that holds the step `id`. */
function findHolder(steps, id) {
  if (!Array.isArray(steps)) return null;
  if (steps.some((step) => step?.id === id)) return steps;
  for (const step of steps) {
    const found = findHolder(step?.steps, id) ?? (step?.options ?? []).reduce((hit, option) => hit ?? findHolder(option.steps, id), null);
    if (found) return found;
  }
  return null;
}

/** `text` in the capture's overhead parts: `counts` words each (they must cover the line). */
function overheadParts(text, counts) {
  const words = String(text).split(" ");
  if (!Array.isArray(counts) || counts.reduce((sum, count) => sum + count, 0) !== words.length) {
    throw new Error(`${PAGE}: overhead parts ${JSON.stringify(counts)} do not cover the ${words.length} words of a scene line`);
  }
  let start = 0;
  return counts.map((count) => {
    const part = words.slice(start, start + count).join(" ");
    start += count;
    return part;
  });
}

/** The chatbox text: the parts two to a line. */
function chatText(parts) {
  const lines = [];
  for (let index = 0; index < parts.length; index += 2) lines.push(parts.slice(index, index + 2).join(" "));
  return lines.join("<br>");
}

function createCutscene(api, Scenes, onCamera) {
  const { ActionDialogue, Animation, ChatTextLayout, DialogueChainBuilder, PlayerDialogue, StatementDialogue } = api.core;
  const cache = api.core.CacheDefinitions;

  function seq(name) {
    const id = cache.getSeqId(name);
    if (id == null) throw new Error(`${PAGE}: no seq ${name}`);
    return id;
  }

  function npc(name) {
    const id = cache.getNpcId(name);
    if (id == null) throw new Error(`${PAGE}: no npc ${name}`);
    return id;
  }

  function sceneVars(player, on, ownedOnly = false) {
    const sender = player.getPacketSender();
    for (const [name, value] of SCENE_VARBITS) sender.sendVarbit(cache.getVarbitId(name), on ? value : 0);
    let intact = true;
    for (const [name, value] of SCENE_VARPS) {
      const id = cache.getVarpId(name);
      if (ownedOnly && sender.getVarp(id) !== value) intact = false;
      else sender.sendConfig(id, on ? value : 0);
    }
    return intact;
  }

  /** Shows `send` as the chatbox's only entry, with nothing to continue. */
  function hold(player, send) {
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new ActionDialogue(0, { execute: send }, true)));
  }

  /** A held chathead line with no chat-history copy: `npcId` null is the player's own head. */
  function heldLine(player, { npcId = null, name, anim, text }) {
    hold(player, () => {
      const group = npcId == null ? CHAT_RIGHT : CHAT_LEFT;
      const uid = (child) => (group << 16) | child;
      const sender = player.getPacketSender().sendChatboxInterface(group);
      if (npcId == null) sender.sendPlayerHeadOnInterface(uid(HEAD));
      else sender.sendNpcHeadOnInterface(npcId, uid(HEAD));
      const lines = ChatTextLayout.lineCount(text, CHAT_WIDTH);
      sender.sendInterfaceAnimation(uid(HEAD), anim);
      sender.sendString(name, uid(NAME))
        .sendString(text, uid(TEXT))
        .sendClientScript(SET_TEXT_ALIGN, 1, 1, LINE_HEIGHTS[lines] ?? LINE_HEIGHT, uid(TEXT))
        .sendString("", uid(CONTINUE))
        .sendInterfaceFlagsRange(uid(CONTINUE), -1, -1, 0);
    });
  }

  /** The player's held line that does go to the chat history (the thought before Falador's scene, 6517). */
  function heldThought(player, text, anim) {
    hold(player, () => new PlayerDialogue(0, text, anim).sendHeld(player));
  }

  /** A held message box (it goes to the chat as a mesbox line, a blank one as " "). */
  function heldBox(player, text) {
    hold(player, () => StatementDialogue.send(player, text, false));
  }

  function closeChat(player) {
    const sender = player.getPacketSender();
    const open = sender.getChatboxGroupId?.() ?? -1;
    if (open >= 0) sender.closeInterface(open);
    player.getDialogueManager().reset();
  }

  /** Camera packets on scene tiles; `lookFirst` sends the look-at first, as 6521 and 6524 do. */
  function camera(player, [mx, my, mh], [lx, ly, lh], [rate, rate2], lookFirst = false) {
    const sender = player.getPacketSender();
    const move = Scenes.tileFor(player, [mx, my, 0]);
    const look = Scenes.tileFor(player, [lx, ly, 0]);
    const rates = { rate, rate2 };
    const sendMove = () => sender.sendCameraMoveTo(move.getX(), move.getY(), mh, rates);
    const sendLook = () => sender.sendCameraLookAt(look.getX(), look.getY(), lh, rates);
    if (lookFirst) { sendLook(); sendMove(); } else { sendMove(); sendLook(); }
    onCamera?.(player, sender.watchCamera());
  }

  /** One data event: `cast` maps the actors' keys (and "player") to mobiles. */
  function apply(player, cast, [, kind, ...args]) {
    const who = (key) => (key === "player" ? player : cast[key]);
    switch (kind) {
      case "camera": return camera(player, args[0], args[1], args[2], args[3] === "lookFirst");
      case "fadeIn": return Scenes.fade(player, false);
      case "anim": return who(args[0])?.performAnimation(new Animation(seq(args[1])));
      case "face": return who(args[0]) && Scenes.face(who(args[0]), args[1]);
      case "step": {
        const mobile = who(args[0]);
        if (!mobile) return;
        if (mobile !== player) return Scenes.walk(mobile, [args[1][0], args[1][1], mobile.getLocation().getZ()]);
        // The player is held all scene: one scripted tile through the hold.
        const from = Scenes.toSource(player);
        return player.getMovementQueue().stepWhileHeld(args[1][0] - from.getX(), args[1][1] - from.getY());
      }
      case "follow": return who(args[0])?.setMobileInteraction(args[1] ? who(args[1]) : null);
      case "sound": return player.getPacketSender().sendSound(args[0], 1, 0);
      case "place": return Scenes.place(player, args[0]);
      default: throw new Error(`${PAGE}: unknown cutscene event ${kind}`);
    }
  }

  /** Runs `events` ([tick, kind, ...]) on `key`'s clock, `base` being the tick that clock starts at; one task per tick, in order. */
  function schedule(player, key, base, cast, events) {
    const byTick = new Map();
    for (const event of events) {
      if (!byTick.has(event[0])) byTick.set(event[0], []);
      byTick.get(event[0]).push(event);
    }
    for (const [tick, list] of byTick) {
      const run = () => list.forEach((event) => apply(player, cast, event));
      if (tick === base) run();
      else Scenes.later(key, tick - base, run);
    }
  }

  /**
   * The spoken lines: `steps` are the transcript's line steps in order (a step with `player` is the
   * player's), `rows` the capture's timing for each. Speakers are the cast member whose NPC is the
   * step's first speaker id.
   */
  function speak(player, key, base, cast, cameras, steps, rows, onLine) {
    if (steps.length !== rows.length) throw new Error(`${PAGE}: the transcript has ${steps.length} scene lines, the capture ${rows.length}`);
    steps.forEach((step, index) => {
      const row = rows[index];
      const own = typeof step.player === "string";
      const text = own ? step.player : step.text;
      const parts = overheadParts(text, row.say);
      const headId = own ? null : step.speaker_ids?.[0];
      Scenes.later(key, row.t - base, () => {
        const speaker = own ? player : Object.values(cast).find((mobile) => mobile?.getId?.() === headId);
        if (row.camera) camera(player, cameras[row.camera].move, cameras[row.camera].look, CUT_RATES);
        heldLine(player, { npcId: headId, name: own ? player.getDisplayName() : step.speaker, anim: seq(row.anim), text: chatText(parts) });
        onLine?.();
        parts.forEach((part, n) => {
          const say = () => speaker?.forceChat?.(part);
          if (n === 0) say();
          else Scenes.later(key, n * SAY_GAP, say);
        });
      });
    });
  }

  // Normal world e8f98858bda646abb57ad2bc9351e800, Falador at 1958 and the garden at 2969.
  const jingleLengthMs = { 26: 112363, 8: 110097 };

  /**
   * Silence, then the scene's jingle, as live starts both scenes (6516, 7834). The scene's area plays silence
   * (`rules.musicTrack`), so the area music does not start over it; leaving the copy brings the area's own back.
   */
  function music(player, silence, jingle) {
    // The jingle goes out after the current track with no fades: in Area mode that track is now silence.
    Scenes.song(player, silence);
    player.getPacketSender().sendJingle(jingle, jingleLengthMs[jingle]);
  }

  /** The cutscene state comes off behind the fade: settings, minimap, menus, tabs, camera and chat, then the fade in. */
  function release(player, { keepChat = false, keepMinimap = false, cinematic, camera } = {}) {
    if (!keepChat) closeChat(player);
    const keepCinematic = cinematic && !cinematic();
    Scenes.controls(player, false, false, { keepMinimap, keepCinematic });
    const sound = sceneVars(player, false, !!cinematic);
    const tabs = !keepCinematic && Scenes.restoreTabs(player, { vacantOnly: !!cinematic }) !== false;
    const reset = !camera || camera();
    if (reset) player.getPacketSender().sendCameraReset();
    Scenes.fade(player, false);
    return sound && tabs && reset;
  }

  function watchRelease(player) {
    const sender = player.getPacketSender(), camera = sender.watchCamera(), cinematic = Scenes.watchCinematic(player);
    const magic = sender.getSubInterfaceAt((161 << 16) | 82);
    return () => camera() && cinematic() && sender.getSubInterfaceAt((161 << 16) | 82) === magic
      && SCENE_VARPS.every(([name]) => sender.getVarp(cache.getVarpId(name)) === 0);
  }

  return { seq, npc, sceneVars, watchRelease, music, hold, heldLine, heldThought, heldBox, closeChat, camera, schedule, speak, release };
}

module.exports = { DATA, PAGE, SAY_GAP, stepsBetween, overheadParts, chatText, createCutscene };
