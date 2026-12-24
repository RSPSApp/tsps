"use strict";

/**
 * Falador shouting about the Party Room (Wiki: Falador Party Room, and the overhead sections of
 * Transcript:Banker, Guard, Man, Norman, Emily, Kaylee, Tina and Drunken man). While the chest holds a
 * party's worth (Npcs.PartyRoom.js) the city's people call out that a party is on; once the lever is
 * pulled they call everyone to it instead. Overhead only, never in the chatbox.
 *
 * The words are the generated transcripts' (data/definitions/npc-dialogues.json), read at startup, so
 * each speaker says its own page's lines. Banker, guard and man stand in other cities too: only those
 * inside Falador shout.
 *
 * Ours: how often. The Wiki gives no interval and no recording read has one of these lines. The gap before
 * the drop is about a town crier's (npc-captured-chatter.json: 22-57 ticks); during it half that, for
 * the Wiki's "with even greater urgency when it is in progress".
 * Docs: server/docs/party-room.md.
 */
const Npcs = require("./Npcs.PartyRoom");
const { loadTranscripts } = require("../../quests/QuestRuntime");

/** The city, and the houses by its south wall (Man 3109). Edgeville's guards and the other towns' bankers are outside it. */
const FALADOR = { minX: 2935, maxX: 3070, minY: 3300, maxY: 3400 };
/** The transcript pages with these lines; each is also its NPCs' name. */
const PAGES = ["Banker", "Guard", "Man", "Norman", "Emily", "Kaylee", "Tina", "Drunken man"];
/** How the generated variants of the two sections are told apart. */
const SECTIONS = { planned: "party-room-chest-contains", dropping: "lever-is-pulled" };
/** Ticks between two shouts of one NPC: lowest and highest, each as likely (ours). */
const GAPS = { planned: [22, 57], dropping: [11, 28] };
/** Ticks between looks for speakers near a player, as NpcChatter's. */
const DISCOVER_TICKS = 8;
/** Ticks an NPC in a talk or a fight waits before trying again. */
const BUSY_RETRY_TICKS = 5;

let core = null;
let nextDiscover = 0;
/** NPC name -> { planned: [text], dropping: [text] }. */
const lines = new Map();
/** NPC -> { state, next }: which kind of shout it is on, and the tick of its next one. */
const speakers = new Map();

/** The overhead lines of the page's section: one option each of its random pick. */
function sectionLines(record, page, section) {
  const name = Object.keys(record?.variants ?? {})
    .find((key) => key.startsWith("overhead-dialogue") && key.includes(section));
  const options = (record?.variants?.[name] ?? []).flatMap((step) => step.options ?? []);
  const texts = options.flatMap((option) => option.steps ?? []).map((step) => step.npc ?? step.text);
  if (texts.length === 0 || texts.some((text) => typeof text !== "string")) {
    throw new Error(`PartyRoom: Transcript:${page} has no "${section}" shouts`);
  }
  return texts;
}

function loadLines(pluginApi) {
  const transcripts = loadTranscripts(pluginApi);
  lines.clear();
  for (const page of PAGES) {
    lines.set(page, {
      planned: sectionLines(transcripts?.[page], page, SECTIONS.planned),
      dropping: sectionLines(transcripts?.[page], page, SECTIONS.dropping),
    });
  }
}

function inFalador(npc) {
  const at = npc.getLocation();
  return at.getX() >= FALADOR.minX && at.getX() <= FALADOR.maxX && at.getY() >= FALADOR.minY && at.getY() <= FALADOR.maxY;
}

const nameOf = (npc) => npc.getDefinition()?.getName?.();
const gapFor = (state) => {
  const [low, high] = GAPS[state];
  return low + Math.floor(Math.random() * (high - low + 1));
};

const atLineOrMenu = (player) => player.getDialogueManager().isActive() || !!core.MultiChatboxPrompt.getPending(player);

/**
 * Whether the NPC is talking to or fighting a player, dying, or hidden. An NPC goes on facing the last
 * player it talked to for as long as they stay near, so facing one counts only while a line or a menu is
 * open. One that finishes a step as the talk begins no longer faces the player, who did click it last.
 */
function busy(npc) {
  if (npc.isDyingFunction?.() || npc.isVisible?.() === false) return true;
  const facing = npc.getInteractingMobile();
  if (facing?.isPlayer?.() === true && atLineOrMenu(facing)) return true;
  for (const player of core.World.getPlayers()) {
    if (player && player.getLastInteractedNpc() === npc && atLineOrMenu(player)) return true;
  }
  const combat = npc.getCombat();
  return [combat.getTarget(), combat.getAttacker()].some((mobile) => mobile?.isPlayer?.() === true);
}

/** New speakers start somewhere in their first gap, so a street does not shout in unison. */
function discover(state, now) {
  for (const npc of core.World.getActiveNpcsForUpdate()) {
    if (!npc || speakers.has(npc) || !lines.has(nameOf(npc)) || !inFalador(npc)) continue;
    speakers.set(npc, { state, next: now + 1 + Math.floor(Math.random() * gapFor(state)) });
  }
}

function shout(npc, state) {
  const texts = lines.get(nameOf(npc))?.[state];
  if (texts) npc.forceChat(texts[Math.floor(Math.random() * texts.length)]);
}

function tick(now) {
  const looking = now >= nextDiscover;
  if (looking) nextDiscover = now + DISCOVER_TICKS;
  else if (speakers.size === 0) return;
  const state = Npcs.partyState();
  if (!state) return speakers.clear();
  if (looking) discover(state, now);
  for (const [npc, turn] of speakers) {
    if (!npc.isRegistered() || !core.World.isLocationActive(npc.getLocation())) {
      speakers.delete(npc);
      continue;
    }
    if (turn.state !== state) {
      // The lever was pulled, or the last balloon is gone: the new call comes within its own gap.
      turn.state = state;
      turn.next = Math.min(turn.next, now + 1 + Math.floor(Math.random() * gapFor(state)));
    }
    if (now < turn.next) continue;
    if (busy(npc)) {
      turn.next = now + BUSY_RETRY_TICKS;
      continue;
    }
    shout(npc, state);
    turn.next = now + gapFor(state);
  }
}

function start(pluginApi) {
  core = pluginApi.core;
  loadLines(pluginApi);
  core.TaskManager.submit(new (class PartyRoomShoutsTask extends core.Task {
    constructor() {
      super(1, null, false);
    }

    execute() {
      tick(core.World.getProcessCycle());
    }
  })());
}

function attach(pluginApi) {
  pluginApi.onServerStartup(start.bind(null, pluginApi));
}

module.exports = { attach, FALADOR, GAPS };
