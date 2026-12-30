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
  if (info.active) return "We believe the meeting is in progress now.";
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
  if (typeof inventory.getItems !== "function") {
    const held = inventory.getAmount(GANG_MEETING_INFO);
    if (held > 0) inventory.deleteNumber(GANG_MEETING_INFO, held);
    return;
  }
  inventory.getItems().forEach((item, slot) => {
    if (item?.getId?.() === GANG_MEETING_INFO && noteSlot(item) !== currentSlot) inventory.deleteAtSlot(slot, item.getAmount());
  });
}

/** Reading a note shows what was recorded when it was taken, even after that meeting has concluded (Wiki transcript). */
function readNote(event) {
  const { player } = event;
  const item = event.item?.getId?.() === GANG_MEETING_INFO ? event.item
    : typeof player.getInventory().getItems === "function"
      ? player.getInventory().getItems().find((entry) => entry?.getId?.() === GANG_MEETING_INFO)
      : null;
  const recorded = noteSlot(item);
  const location = recorded === null ? status().location : MEETINGS[recorded % MEETINGS.length];
  player.getDialogueManager().startDialogues(new core.DialogueChainBuilder().add(
    new core.StatementDialogue(0, `${location.message}<br><br>Information was correct at the time of writing, but will go out of date.`),
    new core.EndDialogue(1),
  ));
}

function hasTalked(player) {
  return player.getAttribute?.(TALKED_ATTRIBUTE) === true;
}

function checkBoard(event) {
  const { player } = event;
  if (event.objectId !== INFORMATION) return false;
  if (!hasTalked(player)) {
    // She calls the player over herself (transcript): her dialogue box, not a game message.
    player.getDialogueManager().startDialogues(new core.DialogueChainBuilder().add(
      new core.NpcDialogue(0, GINEA, "Come over here and talk to me before you mess around with that."),
      new core.EndDialogue(1),
    ));
    event.handled = true;
    return true;
  }
  const info = status();
  removeNote(player, info.slot);
  player.sendMessage(info.location.message);
  player.sendMessage(statusLine(info));
  const inventory = player.getInventory();
  // A note for this meeting is only handed out when none is left in the pack: checking again
  // in the same slot gives the information, not another note (Wiki: bank each note first).
  const hasCurrentNote = typeof inventory.getItems === "function"
    && inventory.getItems().some((entry) => entry?.getId?.() === GANG_MEETING_INFO && noteSlot(entry) === info.slot);
  if (!hasCurrentNote) {
    if (inventory.isFull()) {
      inventory.full();
    } else {
      const note = new core.Item(GANG_MEETING_INFO, 1);
      note.setMetaValue?.(NOTE_SLOT_META, info.slot);
      inventory.addItem(note);
      player.sendMessage("You take a note.");
    }
  }
  event.handled = true;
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
function readManual({ player }) {
  const inventory = player.getInventory();
  if (inventory.getAmount(TRAINING_MANUAL) <= 0) return;
  player.getDialogueManager().startDialogues(new core.DialogueChainBuilder().add(
    new core.OptionDialogue(0, {
      executeOption(option) {
        // Close the menu on any choice, so a repeated click cannot spend a second manual.
        player.getPacketSender().sendInterfaceRemoval();
        const skill = core.Skill[MANUAL_SKILLS[Number(option) - 1]];
        if (!skill) return;
        if (player.getInventory().getAmount(TRAINING_MANUAL) <= 0) return;
        player.getInventory().deleteNumber(TRAINING_MANUAL, 1);
        const level = player.getSkillManager().getMaxLevel(skill);
        player.getSkillManager().addExperiences(skill, trainingXp(level));
      },
    }, ...MANUAL_LABELS),
  ));
}

function deliveryText(count) {
  return `Captain Ginea exchanges your ${count} intelligence ${count === 1 ? "document" : "documents"}`
    + ` for ${count === 1 ? "a training manual" : "training manuals"}.`;
}

function onDialogueVariant(context) {
  if (!isGinea(context.npcId)) return null;
  context.player.setAttribute?.(TALKED_ATTRIBUTE, true);
  return held(context.player) > 0 ? DELIVERING_VARIANT : null;
}

function onItemOnNpc(event) {
  if (event.handled || !isGinea(event.npcId) || event.itemId !== INTELLIGENCE) return;
  event.handled = true;
  api.emitCustomEvent("npc-dialogue:start", {
    player: event.player, npc: event.target, npcId: event.npcId, variant: DELIVERING_VARIANT, handled: false,
  });
}

function onDialogueAction(request) {
  if (!isGinea(request.npcId) || request.stepId !== DELIVER_STEP) return;
  const count = held(request.player);
  if (count <= 0) return;
  const inventory = request.player.getInventory();
  inventory.deleteNumber(INTELLIGENCE, count);
  for (let i = 0; i < count; i++) inventory.addItem(new core.Item(TRAINING_MANUAL, 1));
  request.player.sendMessage(deliveryText(count));
  request.handled = true;
  api.emitCustomEvent("intelligence-gathering:delivered", {
    player: request.player, npcId: request.npcId, count,
  });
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
  pluginApi.onServerShutdown(despawn);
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
