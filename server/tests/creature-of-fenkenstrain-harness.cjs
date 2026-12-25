// Shared by the Creature of Fenkenstrain tests named after one recorded difference each: the quest-capture harness (real
// packets, dialogue, plugins, cache and map) in the server's boot order, with every packet the client is sent kept.
const assert = require("node:assert/strict");
require("./helpers/clean-hook-log.cjs");
const h = require("./quest-capture-harness.cjs");
const { encodeWidgetOpenSub } = require("../dist/net/protocol/ClientProtocol");

const PLACES = {
  signpost: [3488, 3484, 0], pub: [3492, 3473, 0], castle: [3552, 3551, 0], garden: [3548, 3561, 0], roof: [3548, 3538, 2],
  tower: [3548, 3554, 2], chimney: [3543, 3555, 1], head: [3608, 3490, 0], torso: [3503, 3576, 0], memorial: [3578, 3526, 0],
};
const STAGE = { NOT_STARTED: 0, PARTS: 1, SEWING: 2, CONDUCTOR: 3, REPAIRED: 4, LOOSE: 5, CONVINCED: 6, COMPLETE: 7 };
const VARP_QUEST = 399, VARP_STATE = 400;
const VARBIT = { DIRECTIONS: 185, DIG_RESULT: 197, READ_SIGNPOST: 203, BUSY: 12393, QUEST_LIST: 13715 };
const MAX_LINES = 80, MAX_IDLE = 12;

async function setup() {
  h.key = "creature_of_fenkenstrain";
  // These long suites let a star land: the world's noticeboard save stays as it was.
  require("../plugins/skills/shootingstars/Noticeboard.ShootingStars").resetForTests();
  await h.setup([...Object.values(PLACES), [3577, 9927]], { definitions: true });
}

const itemId = (item) => typeof item === "number" ? item : h.core.ItemIdentifiers[item];
const npcId = (name) => h.core.CacheDefinitions.getNpcId(name);
const locId = (name) => h.core.CacheDefinitions.getLocId(name);
const seqId = (name) => h.core.CacheDefinitions.getSeqId(name);

/** A player in `place` at `stage`; `bits` is the saved varp 400. */
function enter(t, { place = "castle", stage = STAGE.NOT_STARTED, items = [], bits = 0, level = 50, ...options } = {}) {
  const f = h.actor(t, { at: PLACES[place], stage, done: [], items: items.map(itemId), attributes: { "creature-of-fenkenstrain:state": bits | 0 }, ...options });
  const link = f.connection, session = f.player.getSession();
  session.setTurnPacketProcessor(() => link.processTurnPackets(), () => link.hasTurnInput(), () => link.lastQueuedWorldClick());
  for (const skill of ["CRAFTING", "THIEVING"]) {
    f.player.getSkillManager().setMaxLevels(h.core.Skill[skill], level);
    f.player.getSkillManager().setCurrentLevel(h.core.Skill[skill], level, false);
  }
  f.packets = [];
  const send = session.sendClientPacket.bind(session);
  session.sendClientPacket = (packet) => { f.packets.push({ tick: f.tick, packet: Buffer.from(packet) }); return send(packet); };
  h.tick(f);
  return f;
}

/** One of the castle's people beside the player. */
const beside = (f, name) => {
  const at = f.player.getLocation();
  return h.spawn(f, typeof name === "number" ? name : npcId(name), [at.getX() + 1, at.getY(), at.getZ()]);
};

/** The ticks at which exactly this packet reached the client. */
const sentAt = (f, packet) => f.packets.filter((entry) => entry.packet.equals(Buffer.from(packet))).map(({ tick }) => tick);

/** The values the client was sent for a varbit, from tick `from` on: [tick, value]. */
const varbitsSent = (f, varbit, from = 0) => f.calls.filter((call) => call.name === "sendVarbit" && call.args[0] === varbit && call.tick >= from).map((call) => [call.tick, call.args[1]]);

/** Continues an open conversation, answering menus with `picks`, until `stop(line)` or the chat has closed; `lines.menus` has the menus. */
async function play(f, picks = [], stop = () => false) {
  const queue = [...picks], lines = [];
  lines.menus = [];
  for (let i = 0, idle = 0; i < MAX_LINES && idle < MAX_IDLE;) {
    const line = h.shown(f);
    if (!line || (line.who !== "menu" && !line.text)) {
      idle++;
      h.tick(f);
      continue;
    }
    if (line.who === "menu") {
      lines.menus.push(line.text);
      if (!queue.length) return lines;
      await h.choose(f, queue.shift());
      continue;
    }
    idle = 0;
    i++;
    lines.push({ ...line, tick: f.tick });
    if (stop(line)) return lines;
    await h.continueLine(f);
  }
  return lines;
}

/** Sends a packet as it is and lets the tick run: unlike h.dispatch it does not wait for a busy player. */
async function send(f, packet) {
  await f.connection.dispatch([packet]);
  h.tick(f);
}

const slotOf = (f, item) => f.player.getInventory().getSlotForItemId(itemId(item));
const amount = (f, item) => f.player.getInventory().getAmount(itemId(item));
const spadeDig = (f) => send(f, { type: "inventory_action", slot: slotOf(f, "SPADE"), itemId: itemId("SPADE"), widgetId: 149 << 16, option: "Dig" });
const useOnLoc = (f, item, id, [x, y]) => send(f, { type: "item_on_object", itemId: itemId(item), slot: slotOf(f, item), widgetId: 149 << 16, objectId: id, x, y });
const useOnItem = (f, item, onto) => send(f, { type: "inventory_use_on", slot: slotOf(f, item), itemId: itemId(item), target: { kind: "inventory", slot: slotOf(f, onto) } });
const clickLoc = (f, id, [x, y], clickType = 1) => send(f, { type: "object_option", id, x, y, clickType });
/** The item boxes (193) and message boxes (229) the client was told to open in the chat, from tick `from` on: their groups. */
const CHAT_MODAL = (162 << 16) | 568, BOXES = [193, 229];
const boxesSent = (f, from = 0) => f.packets.filter(({ tick }) => tick >= from)
  .flatMap(({ packet }) => BOXES.filter((group) => packet.equals(Buffer.from(encodeWidgetOpenSub(CHAT_MODAL, group, 0)))));
/** Drops an item from the pack as the client does. */
const drop = (f, item) => send(f, { type: "inventory_action", slot: slotOf(f, item), itemId: itemId(item), widgetId: 149 << 16, option: "Drop", optionIndex: 5 });
const OWN_DROP_TICKS = 200, REVEAL_TICKS = 100;
/** A stack on the ground as live's quest drops lie there: its owner's alone for 200 ticks, then gone (369 2716-2915, 3623). */
function assertOwnDrop(f, stack) {
  assert.deepEqual([stack.getOwner(), stack.getgoesGlobal(), stack.getDespawnDelay()], [f.player.getUsername(), false, OWN_DROP_TICKS]);
  const state = stack.getState();
  for (let age = stack.getTick() + 1; age < OWN_DROP_TICKS; age++) {
    stack.process();
    if (age === REVEAL_TICKS || age === OWN_DROP_TICKS - 1) {
      assert.deepEqual([stack.getState(), stack.getOwner(), stack.isPendingRemoval()], [state, f.player.getUsername(), false], `still theirs at ${age}`);
    }
  }
  stack.process();
  assert.equal(stack.isPendingRemoval(), true, "gone at 200");
}
/** Fills the pack, and leaves `free` slots. */
const fill = (f, free = 0) => { while (f.player.getInventory().getFreeSlots() > free) f.player.getInventory().add(new h.core.Item(itemId("VIAL"), 1), false); };
/** The game messages in the chat, without those a box copies there (their type is the box's). */
const said = (f, from = 0) => f.messages.filter(({ tick, type }) => tick >= from && type === undefined).map(({ text }) => text);

/** Another chat than the quest's: a talk's line, a menu and a lone box. */
const OTHER_CHATS = [
  ["another talk", (f) => f.player.getDialogueManager().startDialogues(new h.core.DialogueChainBuilder().add(new h.core.StatementDialogue(0, "Another matter.")))],
  ["a menu", (f) => h.MultiChatboxPrompt.showPrompt("test", f.player, "Another matter?", ["Yes.", () => {}, "No.", () => {}])],
  ["a lone box", (f) => h.core.StatementDialogue.send(f.player, "Another matter.")],
];
/** The animations the client was sent for the player, from tick `from` on, read from its player updates; -1 stops one. */
const PLAYER_SYNC = 20, ANIMATION_MASK = 0x08, LONG_MASK = 0x80;
const animationSent = (f, id, from = 0) => {
  const value = id & 0xffff, block = Buffer.from([(value + 128) & 0xff, value >>> 8, 0]);
  // The mask is just before it, in one byte or two.
  const has = (packet) => {
    for (let i = packet.indexOf(block); i > 1; i = packet.indexOf(block, i + 1)) {
      if (packet[i - 1] === ANIMATION_MASK || (packet[i - 2] & LONG_MASK && packet[i - 2] & ANIMATION_MASK)) return true;
    }
    return false;
  };
  return f.packets.filter(({ tick, packet }) => tick >= from && packet[0] === PLAYER_SYNC && has(packet)).map(({ tick }) => tick);
};

module.exports = { h, assert, PLACES, STAGE, VARP_QUEST, VARP_STATE, VARBIT, setup, enter, beside, sentAt, varbitsSent, play, send, spadeDig, useOnItem, useOnLoc, clickLoc, amount, boxesSent, animationSent, OTHER_CHATS, assertOwnDrop, drop, fill, said, itemId, npcId, locId, seqId };
