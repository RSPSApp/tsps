/**
 * Hallowed Sepulchre: what the units share - the plugin api, the data from
 * plugins/minigames/data/hallowed-sepulchre.json, tick timing, the recorded fades, the timer HUD
 * and the chat helpers.
 */
const { gone } = require("../../world/ScopedTalks");
const fs = require("fs");
const path = require("path");
const { playsOwnSong } = require("../../quests/QuestScenes");

const OVERLAY_ATMOSPHERE_UID = (161 << 16) | 1;
const OVERLAY_HUD_UID = (161 << 16) | 8;
const FADE_CYCLES = 50;
const AGILITY_REQUIREMENTS_CONFIG = "HallowedSepulchre:agilityRequirements";

let api = null;
let core = null;
let data = null;
const seqIds = new Map();

/** Set once by the plugin before any unit attaches. */
function init(pluginApi) {
  api = pluginApi;
  api.onCustomEvent("player:input", beforeContinue);
  api.onCustomEvent("gameframe:ready", redrawTalk);
  core = pluginApi.core;
  data = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "data", "hallowed-sepulchre.json"), "utf8"));
}

/**
 * Whether entering and each floor's stairs need the floor's Agility level (the Wiki's); world.json
 * pluginConfig `HallowedSepulchre:agilityRequirements` false lets any level through.
 */
function agilityRequired() {
  return api.getPluginConfig(AGILITY_REQUIREMENTS_CONFIG, true) !== false;
}

/** Runs `action` `ticks` ticks from now (at least one). */
function later(player, ticks, action, tasks) {
  const { Task, TaskManager } = core;
  const task = new (class extends Task {
    constructor() {
      super(Math.max(1, ticks), player, false);
    }
    execute() {
      this.stop();
      action();
    }
    stop() {
      super.stop();
      tasks?.delete(this);
    }
  })();
  tasks?.add(task);
  TaskManager.submit(task);
  return task;
}

function disconnected(player) {
  const channel = player.getSession?.()?.getChannel?.();
  const open = typeof channel?.isOpen === "function" ? channel.isOpen() : channel?.isOpen;
  return open === false || player.isLeavingWorld?.() || player.hasLeftWorld?.() || player.isRegistered?.() === false;
}

/** Even a teleport back to the same tile, a cancelled cast or a short-lived hold interrupts a reply. */
function journey(player, ownedMove = null) {
  const serial = player.getTeleportSerial?.(), starts = player.getTeleportStarts?.();
  const force = player.getForceMovementGeneration?.(), block = player.getMovementQueue().getBlockMovementGeneration?.();
  return () => !disconnected(player) && (!gone(player) || (ownedMove && player.getForceMovement() === ownedMove))
    && serial === player.getTeleportSerial?.()
    && starts === player.getTeleportStarts?.() && force === player.getForceMovementGeneration?.()
    && block === player.getMovementQueue().getBlockMovementGeneration?.();
}

/** A reply leaves an open bank alone. Other windows over the chat (All Settings, equipment stats) do not stop it. */
function question(player) {
  const present = journey(player);
  return () => present() && player.getInterfaceId() !== core.Bank.MAIN_INTERFACE_ID;
}

const toLocation = ([x, y, z]) => new core.Location(x, y, z ?? 0);
const key = (x, y, z) => `${x},${y},${z}`;

function varbit(player, name, value) {
  player.getPacketSender().sendVarbit(data.varbits[name], value);
}

/** A sequence id from its gameval name in `data.seqs`, or -1 if the cache lacks it. */
function seq(name) {
  if (!seqIds.has(name)) seqIds.set(name, core.CacheDefinitions.getSeqId(data.seqs[name] ?? name) ?? -1);
  return seqIds.get(name);
}

function animate(player, name, delay = 0) {
  const id = seq(name);
  player.performAnimation(new core.Animation(id, delay));
}

/** Ends the player's sequence (live sends seq -1 as an obstacle's animation finishes). */
function resetAnimation(player) {
  player.performAnimation(new core.Animation(-1));
}

function graphic(player, name, height = 0, delay = 0) {
  player.performGraphic(new core.Graphic(data.spotanims[name], delay, height));
}

/** Clears the player's spotanim (live sends spotanim -1). */
function clearGraphic(player) {
  player.performGraphic(new core.Graphic(-1, 0, 0));
}

/** A recorded sound from `data.sounds`, `delay` client cycles on. */
function sound(player, name, delay = 0) {
  player.getPacketSender().sendSound(data.sounds[name], 1, delay);
}

/** Turns the player the named way (`data.facing`): the tile one step that way is faced. */
function face(player, name) {
  const step = data.facing[name];
  if (!step) return;
  const here = player.getLocation();
  player.forcePositionToFace(new core.Location(here.getX() + step[0], here.getY() + step[1], here.getZ()));
}

/** The name of the way from template tile `from` to `to` (the longer axis), for `face`. */
function facingName(from, to) {
  const dx = to[0] - from[0];
  const dy = to[1] - from[1];
  if (Math.abs(dx) >= Math.abs(dy) && dx !== 0) return dx > 0 ? "east" : "west";
  return dy > 0 ? "north" : "south";
}

/** Fade to black (`out`) or back in, as live: fade_overlay with script 948. */
/** Returns the mount, so a delayed close can take down only this fade and never a replacement. */
function fade(player, out) {
  const args = out ? [0, 255, 0, 0, FADE_CYCLES] : [0, 0, 0, 255, FADE_CYCLES];
  return player.getPacketSender().mountSubInterface(OVERLAY_ATMOSPHERE_UID, data.interfaces.fade, 1, {
    postScripts: [{ scriptId: data.scripts.fade, args }],
  });
}

/** The stairs' fade: fade_overlay with script 951 (fade_overlay_legacy). */
function legacyFade(player) {
  return player.getPacketSender().mountSubInterface(OVERLAY_ATMOSPHERE_UID, data.interfaces.fade, 1, {
    postScripts: [{ scriptId: data.scripts.legacyFade, args: [] }],
  });
}

function minimap(player, off) {
  varbit(player, "minimap_state", off ? 2 : 0);
}

/** The Sepulchre's songs and its silence are the Area mode's, as recorded: on Single or Shuffle the player's own song goes on. */
function song(player, name) {
  if (!playsOwnSong(api, player)) player.getPacketSender().sendSong(data.songs[name]);
}

function jingle(player, name) {
  player.getPacketSender().sendJingle(data.jingles[name], 0);
}

function message(name, values = {}) {
  return String(data.messages[name]).replace(/\{(\w+)\}/g, (_, field) => String(values[field] ?? ""));
}

/** A filterable line, as live sends the obstacle lines. */
function spam(player, text) {
  player.getPacketSender().sendTypedMessage(core.ChatType.SPAM, text);
}

function xp(player, skill, amount) {
  if (amount > 0) player.getSkillManager().addExperience(core.Skill[skill], amount);
}

function level(player, skill) {
  return player.getSkillManager().getCurrentLevel(core.Skill[skill]);
}

/** A message box, then `onEnd` once it is continued. */
function box(player, text, onEnd = null) {
  const { DialogueChainBuilder, StatementDialogue } = core;
  const builder = new DialogueChainBuilder().add(new StatementDialogue(0, text));
  show(player, builder, onEnd);
}

function itemBox(player, itemId, text, onEnd = null) {
  const { DialogueChainBuilder, ItemStatementDialogue } = core;
  const builder = new DialogueChainBuilder().add(new ItemStatementDialogue(0, itemId, text));
  show(player, builder, onEnd);
}

function npcChat(player, npcId, text, onEnd = null) {
  const { DialogueChainBuilder, NpcDialogue } = core;
  const builder = new DialogueChainBuilder().add(new NpcDialogue(0, npcId, text));
  show(player, builder, onEnd);
}

/** A chatbox menu: options are [text, action] pairs. */
function menu(player, title, options) {
  core.MultiChatboxPrompt.showPrompt("HallowedSepulchre", player, title, options.flat(), question(player));
}

const CHAT = (162 << 16) | 568;
const CONTINUE = new Map([[231, 5], [217, 5], [229, 4], [193, 0]]);
const talks = new WeakMap();
const mounts = new WeakSet();

function pinTalk(player, talk) {
  const sender = player.getPacketSender();
  talk.mount = sender.getSubInterfaceAt(CHAT);
  if (CONTINUE.has(talk.mount?.groupId)) mounts.add(talk.mount);
}

function ownsLine(player, talk) {
  const manager = player.getDialogueManager();
  return manager.getOwner() === talk && manager.getCurrent() === talk.entry
    && player.getPacketSender().getChatboxOwner() === talk;
}

function redrawTalk({ player }) {
  const talk = talks.get(player);
  if (talk && ownsLine(player, talk) && !player.getPacketSender().hasInputPrompt()) pinTalk(player, talk);
}

function beforeContinue(input) {
  const { player, packet, clickedMount } = input;
  const resume = packet.type === "dialogue_continue";
  if (!resume && packet.type !== "widget_action") return;
  const talk = talks.get(player);
  if (!talk && !mounts.has(clickedMount)) return;
  const sender = player.getPacketSender(), current = sender.getSubInterfaceAt(CHAT);
  const group = current?.groupId;
  if (!mounts.has(clickedMount) && !(mounts.has(current)
      && (packet.groupId === group || packet.widgetId >>> 16 === group))) return;
  if (clickedMount !== current) {
    input.handled = true;
    return;
  }
  if (!talk || talk.mount !== current || !ownsLine(player, talk) || !talk.valid()
      || sender.hasInputPrompt()) {
    input.handled = true;
    if (talk && talk.mount === current) {
      talks.delete(player);
      if (player.getDialogueManager().getOwner() === talk) player.getDialogueManager().reset();
      sender.closeChatboxFor(talk, current);
    }
    return;
  }
  const child = CONTINUE.get(group);
  const unused = (value) => value == null || value === -1;
  // RESUME_PAUSEBUTTON decodes the static component sentinel as an unsigned short.
  const index = packet.childIndex;
  const validIndex = index === -1 || index === 0xffff || (group === 193 && index === 0);
  if (((resume || packet.widgetId != null) && packet.widgetId !== ((group << 16) | child))
      || (packet.groupId != null && packet.groupId !== group)
      || (packet.childId != null && packet.childId !== child)
      || (resume ? !validIndex
        : packet.buttonNum !== 1 || packet.groupId !== group || packet.childId !== child)
      || !unused(packet.slot) || (!resume && !unused(packet.childIndex))) input.handled = true;
}

function show(player, builder, onEnd) {
  const { ActionDialogue, EndDialogue } = core;
  const manager = player.getDialogueManager(), sender = player.getPacketSender();
  const talk = { valid: question(player) };
  function execute() {
    if (talks.get(player) !== talk || !talk.valid() || sender.getSubInterfaceAt(CHAT) !== talk.mount
        || sender.hasInputPrompt?.()) return;
    talks.delete(player);
    closeChat(player);
    onEnd();
  }
  builder.add(onEnd ? new ActionDialogue(1, { execute }) : new EndDialogue(1));
  manager.startDialogues(builder, talk);
  talk.entry = manager.getCurrent?.();
  talks.set(player, talk);
  pinTalk(player, talk);
}

function closeChat(player) {
  player.getDialogueManager().reset();
  player.getPacketSender().sendInterfaceRemoval();
}

const randomInt = (low, high) => low + Math.floor(Math.random() * (high - low + 1));
const randomOf = (list) => list[Math.floor(Math.random() * list.length)];

/** One of `entries` by weight: [value, weight] pairs. */
function weighted(entries) {
  const total = entries.reduce((sum, [, weight]) => sum + weight, 0);
  let roll = Math.random() * total;
  for (const [value, weight] of entries) {
    roll -= weight;
    if (roll < 0) return value;
  }
  return entries[entries.length - 1]?.[0] ?? null;
}

/** "M:SS" for a number of game ticks, rounded to the second (rev 234). */
function formatTime(ticks) {
  const seconds = Math.round(ticks * 0.6);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/** A persisted object attribute (completions or personal bests per floor). */
function record(player, name) {
  const value = player.getAttribute(data.attributes[name]);
  return value && typeof value === "object" ? { ...value } : {};
}

module.exports = {
  init,
  agilityRequired,
  later,
  toLocation,
  key,
  varbit,
  seq,
  animate,
  resetAnimation,
  graphic,
  clearGraphic,
  sound,
  face,
  facingName,
  fade,
  legacyFade,
  OVERLAY_ATMOSPHERE_UID,
  minimap,
  OVERLAY_HUD_UID,
  disconnected,
  journey,
  question,
  song,
  jingle,
  message,
  spam,
  xp,
  level,
  box,
  itemBox,
  npcChat,
  menu,
  closeChat,
  randomInt,
  randomOf,
  weighted,
  formatTime,
  record,
  get api() {
    return api;
  },
  get core() {
    return core;
  },
  get data() {
    return data;
  },
};
