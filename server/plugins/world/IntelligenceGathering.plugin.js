"use strict";

/**
 * Intelligence Gathering: the information board, Ginea's hand-in, and the gang meeting itself.
 *
 * https://oldschool.runescape.wiki/w/Intelligence_Gathering
 * https://oldschool.runescape.wiki/w/Information
 * https://oldschool.runescape.wiki/w/Transcript:Captain_Ginea
 *
 * The Wiki gives a 30-minute board cycle, a five-minute meeting (remaining gang members leave
 * five minutes after it starts), one gang boss and 4-10 gangsters, and a pin for every meeting
 * location; those pins and the board lines are data/gang-meetings.json. A boss always drops
 * Intelligence in the canonical npc-drops.json, so the drop is left to the ordinary drop table.
 * The board's position in the 30-minute cycle is not documented; the meeting starts on the
 * half-hour boundary and lasts five minutes. Gang members do not respawn after the meeting.
 */

const { gone } = require("./ScopedTalks");
const MEETINGS = require("./data/gang-meetings.json");
const { CONTACT_SELECTED, CONTACTS, answerContact } = require("../interface/npccontact/Contacts.NpcContact");

const GINEA = 6895;
/** Set once the player has talked to Captain Ginea; the board refuses before that (Wiki transcript). */
const TALKED_ATTRIBUTE = "intelligence-gathering:talked-to-ginea";
const INFORMATION = 27230;
const GANG_MEETING_INFO = 13394;
/** Item meta key holding the meeting slot a note recorded when it was taken from the board. */
const NOTE_SLOT_META = "intelligence-gathering:note-slot";
const INTELLIGENCE = 13395;
const TRAINING_MANUAL = 13396;

const GANGSTERS = [6896, 6897, 6898, 6899];
const BOSS_FEMALE = [6900, 6901];
const BOSS_MALE = [6902, 6903];
const SLOT_MS = 30 * 60_000;
const MEETING_MS = 5 * 60_000;
const GANGSTER_MIN = 4;
const GANGSTER_MAX = 10;
const CHECK_TICKS = 20;
const SPAWN_OFFSETS = [
  [0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1], [2, 0], [0, 2],
];

/** Transcript message step: "Captain Ginea exchanges your [x] intelligence documents...". */
const DELIVER_STEP = "Vefpv_";
const DELIVERING_VARIANT = "delivering-intelligence";
/** Her Talk-to once the player has offered to help, whose first option is all NPC Contact gets from her. */
const HELPING_VARIANT = "standard-dialogue-subsequent-dialogue";
const MEETINGS_OPTION = "Do you know of any meetings now?";

let api;
let core;
let current = null;
let bossType = null;

const isGinea = (npcId) => npcId === GINEA;

function pick(list, random) {
  return list[Math.floor(random() * list.length)];
}

/** The meeting in progress, or the next one, for a wall-clock instant. */
function status(now = Date.now()) {
  const slot = Math.floor(now / SLOT_MS);
  const startAt = slot * SLOT_MS;
  if (now < startAt + MEETING_MS) {
    return { active: true, slot, location: MEETINGS[slot % MEETINGS.length], startAt, endsAt: startAt + MEETING_MS };
  }
  const nextSlot = slot + 1;
  return {
    active: false,
    slot: nextSlot,
    location: MEETINGS[nextSlot % MEETINGS.length],
    startAt: nextSlot * SLOT_MS,
    minutes: Math.max(1, Math.ceil((nextSlot * SLOT_MS - now) / 60_000)),
  };
}

function statusLine(info) {
  if (info.active) return "The meeting is expected to be in progress now.";
  if (info.minutes <= 1) return "The meeting is expected to start imminently.";
  return `The meeting is expected to start in ${info.minutes} minutes.`;
}

/** The meeting slot recorded on a note when it was taken from the board, or null for a note without one. */
function noteSlot(item) {
  const slot = item?.getMetaValue?.(NOTE_SLOT_META);
  return Number.isInteger(slot) ? slot : null;
}

/** The board deletes inventory notes that do not match the current meeting; banked notes are kept (Wiki). */
function removeNote(player, currentSlot) {
  const inventory = player.getInventory();
  inventory.getItems().forEach((item, slot) => {
    if (item?.getId?.() === GANG_MEETING_INFO && noteSlot(item) !== currentSlot) inventory.deleteAtSlot(slot, item.getAmount());
  });
}

// Only the note and the board refusal have their own Continue. Native option
// replies belong to the dialogue manager. A redraw can retire a box before
// the next input, so remember each presentation, including the first.
const CHATBOX = (162 << 16) | 568;
const BANK = 12;
const OPTION_BOX = 219;
const MESSAGE_BOX = 229;
const NPC_BOX = 231;
const CONTINUE = new Map([[MESSAGE_BOX, 4], [NPC_BOX, 5]]);
const boxes = new WeakSet();
const prompts = new WeakMap();
const deliveries = new WeakMap();
let shutdowns = 0;

// Equipment stats, All Settings and other windows leave the pack and the world
// clickable, so only a bank is refused here. A window that opens after the
// prompt still ends it: snapshot() counts each open and busy write.
function available(player) {
  const sender = player.getPacketSender();
  return !gone(player) && !player.isLeavingWorld() && !core.Server.isShuttingDown()
    && !player.isLocked() && !player.getMovementQueue().isMovementBlocked()
    && player.getInterfaceId() !== BANK && !sender.hasInputPrompt();
}

// The tile is left out: a manual can be read on the move, and the walk goes on under the
// question. A new walk closes the chatbox by itself.
function snapshot(player) {
  const sender = player.getPacketSender();
  return {
    player, shutdowns, serial: player.getTeleportSerial(),
    starts: player.getTeleportStarts(), forced: player.getForceMovementGeneration(),
    blocked: player.getMovementQueue().getBlockMovementGeneration(),
    opens: player.getInterfaceOpens(), interruptions: sender.getInterruptibleInterfaceOpens(),
    writes: sender.getBusyWrites(),
  };
}

function uninterrupted(state) {
  const { player } = state, sender = player.getPacketSender();
  return !state.interrupted && available(player) && state.shutdowns === shutdowns
    && state.serial === player.getTeleportSerial() && state.starts === player.getTeleportStarts()
    && state.forced === player.getForceMovementGeneration()
    && state.blocked === player.getMovementQueue().getBlockMovementGeneration()
    && state.opens === player.getInterfaceOpens() && state.interruptions === sender.getInterruptibleInterfaceOpens()
    && state.writes === sender.getBusyWrites();
}

function dismiss(state) {
  const { player } = state;
  if (prompts.get(player) !== state) return;
  prompts.delete(player);
  player.getPacketSender().closeChatboxFor(state, state.mount);
  if (player.getDialogueManager().getOwner() === state) player.getDialogueManager().reset();
}

function leave({ player }) {
  deliveries.delete(player);
  const state = prompts.get(player);
  if (state) dismiss(state);
}

function remember(state, box) {
  const sender = state.player.getPacketSender();
  if (sender.getChatboxOwner() !== state) return;
  state.interruptions++;
  if (!box) return;
  state.mount = sender.getSubInterfaceAt(CHATBOX);
  if (state.mount) boxes.add(state.mount);
}

function present(state, entry, box) {
  const { player } = state;
  prompts.set(player, state);
  const redraw = entry.redisplay.bind(entry);
  entry.redisplay = function redisplay(viewer) {
    // Play reopens this dialogue. A completed input prompt between draws still interrupts it.
    if (state.interruptions !== viewer.getPacketSender().getInterruptibleInterfaceOpens()) state.interrupted = true;
    redraw(viewer);
    remember(state, box);
  };
  const chain = new core.DialogueChainBuilder().add(entry);
  if (box) chain.add(new core.EndDialogue(1));
  player.getDialogueManager().startDialogues(chain, state);
  remember(state, box);
}

function showBox(player, entry) {
  if (available(player)) present(snapshot(player), entry, true);
}

function continueBox(event) {
  const { player, packet, clickedMount } = event;
  const widget = packet.type === "widget_action";
  if (event.handled || (!widget && packet.type !== "dialogue_continue")) return;
  const packed = packet.widgetId >>> 16, child = packet.widgetId & 0xffff;
  const group = widget ? packet.groupId : packed;
  if (widget && (group === OPTION_BOX || packed === OPTION_BOX)) {
    const menu = prompts.get(player);
    if (menu?.choices && player.getPacketSender().getChatboxOwner() === menu && player.getDialogueManager().getOwner() === menu) {
      if (group !== OPTION_BOX || packet.childId !== 1 || packet.widgetId !== core.OptionDialogue.OPTIONS_WIDGET_ID
          || packet.buttonNum !== 1 || !Number.isInteger(packet.slot) || packet.slot < 1 || packet.slot > menu.choices) {
        event.handled = true;
        return;
      }
      // Keep the original packet as the key for core's queued option check.
      packet.type = "dialogue_continue";
      packet.childIndex = packet.slot;
      return;
    }
  }
  if (!CONTINUE.has(group) && !CONTINUE.has(packed)) return;
  const state = prompts.get(player), sender = player.getPacketSender();
  const ours = state?.mount && sender.getChatboxOwner() === state && sender.getSubInterfaceAt(CHATBOX) === state.mount;
  if (!ours && !boxes.has(clickedMount)) return;
  event.handled = true;
  // The SDK sends a plain Continue with child zero. Widget buttons must match the exact component.
  if (!ours || (clickedMount !== undefined && clickedMount !== state.mount)
      || group !== state.mount.groupId || packed !== group
      || (child !== CONTINUE.get(group) && (widget || child !== 0))
      || (widget && (packet.childId !== CONTINUE.get(group) || packet.buttonNum !== 1
        || (packet.slot != null && packet.slot !== -1 && packet.slot !== 65535)))) return;
  if (!uninterrupted(state) || player.getDialogueManager().getOwner() !== state) return dismiss(state);
  prompts.delete(player);
  player.getDialogueManager().handleResume(packet.widgetId, packet.childIndex ?? -1);
}

function ask(player, title, labels, answer) {
  if (!available(player)) return;
  const state = snapshot(player);
  state.choices = labels.length;
  const entry = new core.OptionDialogue(0, {
    executeOption(option) {
      if (prompts.get(player) !== state || player.getDialogueManager().getOwner() !== state) return;
      const valid = player.getPacketSender().getChatboxOwner() === state && uninterrupted(state);
      dismiss(state);
      if (valid) answer(option);
    },
  }, ...labels).setTitle(title);
  present(state, entry, false);
}

function clicked({ player, slot, item }, id) {
  const items = player.getInventory().getItems();
  const held = items[slot];
  if (!Number.isInteger(slot) || held?.getId() !== id || item !== held || held.getAmount() <= 0) return null;
  return { slot, item: held };
}

/** The note keeps its location even after that meeting has concluded. */
function readNote(event) {
  const note = clicked(event, GANG_MEETING_INFO);
  if (!note) return;
  const recorded = noteSlot(note.item);
  const location = recorded === null ? status().location : MEETINGS[recorded % MEETINGS.length];
  showBox(event.player, new core.StatementDialogue(0,
    location.message + "<br><br>Information was correct at the time of writing, but will go out of date."));
}

function hasTalked(player) {
  return player.getAttribute?.(TALKED_ATTRIBUTE) === true;
}

function checkBoard(event) {
  const { player } = event;
  if (event.objectId !== INFORMATION) return false;
  if (!hasTalked(player)) {
    // She calls the player over herself (transcript): her dialogue box, not a game message.
    showBox(player, new core.NpcDialogue(0, GINEA, "Come over here and talk to me before you mess around with that."));
    event.handled = true;
    return true;
  }
  event.handled = true;
  if (!available(player)) return true;
  const info = status();
  removeNote(player, info.slot);
  player.sendMessage(info.location.message);
  player.sendMessage(statusLine(info));
  const inventory = player.getInventory();
  // Transcript:Information, revision 14975880. A reply belongs to the
  // report shown, even if the meeting changes before the player answers.
  if (!inventory.getAmount(GANG_MEETING_INFO)) {
    ask(player, "Take a note to remind you of the location?", ["Yes, take a note.", "No, leave it."], (choice) => {
      if (choice !== 1 || status().slot !== info.slot || inventory.getAmount(GANG_MEETING_INFO)) return;
      if (inventory.isFull()) return inventory.full();
      const note = new core.Item(GANG_MEETING_INFO, 1);
      note.setMetaValue(NOTE_SLOT_META, info.slot);
      inventory.addItem(note);
      player.sendMessage("You take a note.");
    });
  }
  return true;
}

function spawn(info, random = Math.random) {
  if (!info?.location) return null;
  const members = [];
  const spawnOne = (id, offset) => {
    const [dx, dy] = SPAWN_OFFSETS[offset % SPAWN_OFFSETS.length];
    const npc = api.spawnNpc({
      id,
      x: info.location.x + dx,
      y: info.location.y + dy,
      z: info.location.z,
      wanderRadius: 2,
    });
    if (!npc) return;
    npc.__skipDefaultRespawn = true;
    members.push(npc);
  };
  const bossId = pick(bossType ?? BOSS_FEMALE, random);
  spawnOne(bossId, 0);
  const gangsters = GANGSTER_MIN + Math.floor(random() * (GANGSTER_MAX - GANGSTER_MIN + 1));
  for (let i = 0; i < gangsters; i++) spawnOne(pick(GANGSTERS, random), i + 1);
  current = { slot: info.slot, location: info.location, members };
  return current;
}

function despawn() {
  if (!current) return;
  for (const npc of current.members) api.removeNpc?.(npc);
  current = null;
}

/** Keeps the world's single meeting in step with the wall clock. */
function tick(now = Date.now(), random = Math.random) {
  const info = status(now);
  if (info.active) {
    if (!current || current.slot !== info.slot) {
      despawn();
      spawn(info, random);
    }
  } else if (current) {
    despawn();
  }
  return current;
}

/** Attacking any gang member turns the whole meeting on the attacker. */
function playerAttack({ player, target }) {
  if (!current || !target || !current.members.includes(target)) return;
  for (const member of current.members) {
    if (member === target || member.isDying || member.getHitpoints?.() <= 0) continue;
    member.getCombat?.()?.setTarget?.(player);
  }
}

function held(player) {
  return player.getInventory().getAmount(INTELLIGENCE);
}

const MANUAL_SKILLS = ["ATTACK", "STRENGTH", "DEFENCE", "HITPOINTS"];
const MANUAL_LABELS = ["Attack", "Strength", "Defence", "Hitpoints"];

/** Wiki experience table: floor(5/4 * (level^2/4 + 7*level)) under 72, floor(5/4 * 25 * level) from 72. */
function trainingXp(level) {
  return level < 72
    ? Math.floor(5 / 4 * (level * level / 4 + 7 * level))
    : Math.floor(5 / 4 * 25 * level);
}

/** Reading the manual offers one combat skill; the chosen one gains the table XP for its base level and the manual is used up. Base, not current: drained or boosted stats (and Hitpoints health left) must not change the reward. */
function readManual(event) {
  const { player } = event, manual = clicked(event, TRAINING_MANUAL);
  if (!manual) return;
  // Transcript:Training manual, revision 14694648.
  ask(player, "What kind of training will you pursue?", MANUAL_LABELS, (choice) => {
    const inventory = player.getInventory(), skills = player.getSkillManager();
    const name = MANUAL_SKILLS[choice - 1];
    // The manual read may have been dragged to another slot while the question was up.
    const held = clicked({ player, item: manual.item, slot: inventory.getItems().indexOf(manual.item) }, TRAINING_MANUAL);
    if (!name || !held) return;
    const skill = core.Skill[name], xp = trainingXp(skills.getMaxLevel(skill));
    if (!skills.canGainExperience(skill, xp)) return;
    inventory.deleteAtSlot(held.slot, 1);
    skills.addExperiences(skill, xp);
    player.sendMessage(name === "HITPOINTS" ? "You improve your stamina."
      : "You learn some " + MANUAL_LABELS[choice - 1] + " techniques.");
  });
}

function deliveryText(count) {
  return `Captain Ginea exchanges your ${count} intelligence ${count === 1 ? "document" : "documents"}`
    + ` for ${count === 1 ? "a training manual" : "training manuals"}.`;
}

// Both entry routes exchange the whole pack (Transcript:Captain Ginea,
// revision 14975881). The delivery message is the first transcript step.
function offer(player) {
  const documents = [];
  player.getInventory().getItems().forEach((item, slot) => {
    if (item?.getId() === INTELLIGENCE) documents.push({ item, slot });
  });
  deliveries.delete(player);
  if (!documents.length || !available(player)) return null;
  deliveries.set(player, { ...snapshot(player), documents });
  return DELIVERING_VARIANT;
}

function onDialogueVariant({ player, npcId }) {
  if (!isGinea(npcId)) return null;
  if (!available(player)) return null;
  player.setAttribute(TALKED_ATTRIBUTE, true);
  return offer(player);
}

function onItemOnNpc(event) {
  if (event.handled || !isGinea(event.npcId) || event.itemId !== INTELLIGENCE) return;
  event.handled = true;
  if (!clicked(event, INTELLIGENCE) || !offer(event.player)) return;
  api.emitCustomEvent("npc-dialogue:start", {
    player: event.player, npc: event.target, npcId: event.npcId, variant: DELIVERING_VARIANT, handled: false,
  });
}

function onDialogueAction(request) {
  if (request.handled || !isGinea(request.npcId) || request.stepId !== DELIVER_STEP) return;
  const { player } = request, state = deliveries.get(player);
  deliveries.delete(player);
  request.handled = true;
  if (!state || !uninterrupted(state) || state.documents.length !== held(player)
      || !state.documents.every((doc) => clicked({ player, ...doc }, INTELLIGENCE) && doc.item.getAmount() === 1)) {
    request.end = true;
    return;
  }
  // Both items are unstackable. Replace in place, with no overflow path to the floor.
  const inventory = player.getInventory(), count = state.documents.length;
  for (const { slot } of state.documents) inventory.setItem(slot, new core.Item(TRAINING_MANUAL, 1));
  inventory.refreshItems();
  player.sendMessage(deliveryText(count));
  api.emitCustomEvent("intelligence-gathering:delivered", { player, npcId: request.npcId, count });
}

function shutdown() {
  shutdowns++;
  despawn();
}

function answerCondition({ npcId, text }) {
  if (npcId !== GINEA || typeof text !== "string") return null;
  const value = text.toLowerCase();
  const info = status();
  if (value.includes("no gang meetings active")) return false;
  if (value.includes("are gang meetings active")) return true;
  if (value.includes("meeting is in progress")) return info.active;
  if (value.includes("about to start")) return !info.active && info.minutes <= 1;
  if (value.includes("will start in about")) return !info.active && info.minutes > 1;
  return null;
}

/** By NPC Contact (docs/npc-contact.md) she reports the next meeting at once, without being asked. */
function contacted() {
  return {
    variant: HELPING_VARIANT,
    select(steps) {
      const { options } = steps.find((step) => step.type === "choice");
      return options.find((option) => option.text === MEETINGS_OPTION).steps.filter((step) => step.player !== MEETINGS_OPTION);
    },
  };
}

function onDialogueLine(event) {
  if (event.npcId !== GINEA || typeof event.text !== "string") return;
  const info = status();
  if (event.text.includes("[in location]")) {
    event.text = info.location.message;
    return;
  }
  if (event.text.includes("[number]")) {
    event.text = `We believe the meeting will start in about ${info.minutes ?? 0} minutes.`;
  }
}

function attach(pluginApi) {
  api = pluginApi;
  core = pluginApi.core;
  pluginApi.persistAttribute?.(TALKED_ATTRIBUTE, false);
  bossType = Math.random() < 0.5 ? BOSS_FEMALE : BOSS_MALE;
  pluginApi.onObjectInteraction("Information", { Check: checkBoard });
  pluginApi.onItemAction("Gang meeting info", { Read: readNote });
  pluginApi.onItemAction("Training manual", { Read: readManual });
  pluginApi.onPlayerDealtDamage(playerAttack);
  pluginApi.onNpcDialogueVariant(onDialogueVariant);
  pluginApi.onNpcDialogueCondition(answerCondition);
  pluginApi.onCustomEvent("npc-dialogue:line", onDialogueLine);
  pluginApi.onCustomEvent(CONTACT_SELECTED, answerContact.bind(null, pluginApi, CONTACTS.CAPTAIN_GINEA, contacted));
  pluginApi.onItemOnNpc(onItemOnNpc);
  pluginApi.onCustomEvent("npc-dialogue:action", onDialogueAction);
  pluginApi.onCustomEvent("player:input", continueBox);
  pluginApi.onPlayerDisconnect(leave);
  pluginApi.onPlayerLogout(leave);
  pluginApi.onServerShutdown(shutdown);
  pluginApi.getTaskManager().submit(new (class GangMeetingTask extends core.Task {
    constructor() { super(CHECK_TICKS); }
    execute() { tick(); }
  })());
}

module.exports = {
  name: "IntelligenceGathering",
  description: "Intelligence Gathering: the information board, Captain Ginea's hand-in and the timed gang meetings with a boss and gangsters.",
  members: true,
  register(pluginApi) {
    attach(pluginApi);
  },
  _test: {
    GINEA, INFORMATION, GANG_MEETING_INFO, INTELLIGENCE, TRAINING_MANUAL, GANGSTERS,
    BOSS_FEMALE, BOSS_MALE, SLOT_MS, MEETING_MS, DELIVER_STEP, DELIVERING_VARIANT, MEETINGS,
    isGinea, status, statusLine, checkBoard, spawn, despawn, tick, playerAttack, TALKED_ATTRIBUTE, hasTalked,
    held, noteSlot, readNote, deliveryText, onDialogueVariant, onItemOnNpc, onDialogueAction, answerCondition, onDialogueLine,
    trainingXp, readManual, MANUAL_SKILLS, MANUAL_LABELS,
    get current() { return current; },
    set bossType(value) { bossType = value; },
  },
};
