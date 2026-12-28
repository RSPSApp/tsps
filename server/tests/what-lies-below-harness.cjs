// Shared by the What Lies Below tests: the quest-capture harness (real packets, dialogue, plugins, cache and map) set up
// where the quest plays, with every packet the client gets kept by tick.
const assert = require("node:assert/strict");
const h = require("./quest-capture-harness.cjs");

const RAT = [3266, 3333, 0], LIBRARY = [3210, 3494, 0], SHOP = [3202, 3432, 0], STATUE = [3283, 3466, 0];
const CAMP = [3118, 3474, 0], TUNNEL = [3179, 5191, 0], ALTAR = [2271, 4840, 0];
const PLAYER_HEAD = (217 << 16) | 2, NPC_HEAD = (231 << 16) | 2;
const TEXT = 4; // a chat line's words, components after its head
const INVENTORY = 149 << 16;
const MAX_LINES = 120, MAX_IDLE = 25;

async function setup() {
  h.key = "what_lies_below";
  await h.setup([RAT, LIBRARY, SHOP, STATUE, CAMP, TUNNEL, ALTAR], { definitions: true });
}

/** What the packets last put on each chat box: `heads` by head component, `words` by text component. */
function readChatPacket(f, packet) {
  const { encodeWidgetSetAnimation, encodeWidgetSetText } = require("../dist/net/protocol/ClientProtocol");
  for (const head of [PLAYER_HEAD, NPC_HEAD]) {
    const animation = encodeWidgetSetAnimation(head, 0), text = encodeWidgetSetText(head + TEXT, "");
    if (packet.length === animation.length && packet.subarray(0, -2).equals(animation.subarray(0, -2))) f.heads[head] = packet.readInt16BE(packet.length - 2);
    if (packet[0] !== text[0] || packet.readInt32BE(text.length - 5) !== head + TEXT) continue;
    const from = text.length - 1;
    f.words[head + TEXT] = packet.toString("latin1", from, packet.indexOf(0, from)).replace(/<br>/g, " ").replace(/\s+/g, " ").trim();
  }
}

/** A player at `stage`, ready to play the quest; every packet the client gets is kept by tick, and what it puts on the chat boxes is read. */
function enter(t, { stage = 0, items = [], at = RAT, name, attributes = {}, done = ["rune_mysteries"], level = 50 } = {}) {
  const { core } = h;
  const f = h.actor(t, { stage, at, done, items: items.map((item) => typeof item === "number" ? item : core.ItemIdentifiers[item]),
    attributes: { "what-lies-below:stage-version": 2, ...attributes } });
  if (name) f.player.setUsername(name);
  for (const skill of [core.Skill.RUNECRAFTING, core.Skill.MINING]) {
    f.player.getSkillManager().setMaxLevels(skill, level);
    f.player.getSkillManager().setCurrentLevel(skill, level, false);
  }
  f.packets = [];
  const session = f.player.getSession();
  const send = session.sendClientPacket.bind(session);
  f.heads = {};
  f.words = {};
  session.sendClientPacket = (packet) => {
    f.packets.push({ tick: f.tick, packet: Buffer.from(packet) });
    readChatPacket(f, Buffer.from(packet));
    return send(packet);
  };
  h.tick(f);
  return f;
}

/** The ticks at which exactly this packet reached the client. */
const sentAt = (f, packet) => f.packets.filter((entry) => entry.packet.equals(Buffer.from(packet))).map(({ tick }) => tick);

/** An NPC of the quest beside the player. */
const beside = (f, id, dx = 1, dy = 0) => {
  const at = f.player.getLocation();
  return h.spawn(f, id, [at.getX() + dx, at.getY() + dy, at.getZ()]);
};

const headUid = (line) => line.who === "PLAYER" ? PLAYER_HEAD : NPC_HEAD;

/** Continues an open conversation, answering menus with `picks`, until `stop(line)` or the chat has closed. */
async function play(f, picks = [], stop = () => false) {
  const queue = [...picks], lines = [];
  for (let i = 0, idle = 0; i < MAX_LINES && idle < MAX_IDLE;) {
    const line = h.shown(f);
    if (!line || (line.who !== "menu" && !line.text)) {
      idle++;
      h.tick(f);
      continue;
    }
    if (line.who === "menu") {
      if (!queue.length) { lines.menu = line.text; return lines; }
      await h.choose(f, queue.shift());
      continue;
    }
    idle = 0;
    i++;
    lines.push({ ...line, tick: f.tick, head: f.heads[headUid(line)], sent: f.words[headUid(line) + TEXT] });
    if (stop(line)) return lines;
    await h.continueLine(f);
  }
  return lines;
}

/** Uses an item from the inventory on an NPC and waits for what it says. */
async function use(f, npc, itemId) {
  await f.connection.dispatch([{ type: "item_on_npc", targetIndex: npc.getIndex(), itemId, slot: f.player.getInventory().getSlotForItemId(itemId), widgetId: INVENTORY }]);
  for (let i = 0; i < 20 && !h.shown(f); i++) h.tick(f);
}

module.exports = { h, assert, RAT, LIBRARY, SHOP, STATUE, CAMP, TUNNEL, ALTAR, PLAYER_HEAD, NPC_HEAD, setup, enter, sentAt, beside, play, use };
