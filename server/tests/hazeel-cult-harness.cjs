// Shared by the Hazeel Cult tests: the quest-capture harness (real packets, dialogue, plugins, cache and map) set up in
// the mansion and the sewer, with the quest's own actors.
const assert = require("node:assert/strict");
const h = require("./quest-capture-harness.cjs");

const CARNILLEAN = 0, HAZEEL = 1;
const SIDE = "quest.hazeel_cult.side";
const MANSION = [2567, 3269, 0], CAVE = [2567, 9681, 0], HIDEOUT = [2607, 9672, 0];
const MAX_LINES = 80, MAX_IDLE = 40;

async function setup() {
  h.key = "hazeel_cult";
  await h.setup([MANSION, CAVE, HIDEOUT, [2587, 3237], [2538, 9698]], { definitions: true });
}

/** A player at `stage` on `side`; the quest's own actors have appeared, and every packet the client gets is kept. */
function enter(t, { stage = 0, side = CARNILLEAN, items = [], at = MANSION, name, attributes = {} } = {}) {
  const { core } = h;
  const f = h.actor(t, { stage, at, done: [], items: items.map((item) => core.ItemIdentifiers[item]), attributes: { [SIDE]: side, ...attributes } });
  if (name) f.player.setUsername(name);
  f.packets = [];
  const session = f.player.getSession();
  const send = session.sendClientPacket.bind(session);
  session.sendClientPacket = (packet) => { f.packets.push({ tick: f.tick, packet: Buffer.from(packet) }); return send(packet); };
  f.heads = {};
  const sender = f.player.getPacketSender();
  const animate = sender.sendInterfaceAnimation.bind(sender);
  sender.sendInterfaceAnimation = (uid, animation) => { f.heads[uid] = animation; return animate(uid, animation); };
  h.tick(f);
  return f;
}

/** The player's own copy of a quest NPC, as the plugin spawned it, or undefined once it is gone. */
const own = (f, id) => [...h.core.World.getNpcs().stream()].find((npc) => npc && npc.getId() === id && npc.getOwner?.() === f.player);

/** The ticks at which exactly this packet reached the client. */
const sentAt = (f, packet) => f.packets.filter((entry) => entry.packet.equals(Buffer.from(packet))).map(({ tick }) => tick);

/** Ticks until `done()`, at most `limit`; fails the test otherwise. */
function until(f, done, limit = 60) {
  for (let i = 0; i < limit; i++) {
    if (done()) return;
    h.tick(f);
  }
  assert.fail(`still waiting after ${limit} ticks; shown: ${JSON.stringify(h.shown(f))}, last said: ${JSON.stringify(f.said.slice(-3))}`);
}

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
      if (!queue.length) return lines;
      await h.choose(f, queue.shift());
      continue;
    }
    idle = 0;
    i++;
    lines.push({ ...line, tick: f.tick, head: f.heads[((line.who === "PLAYER" ? 217 : 231) << 16) | 2] });
    if (stop(line)) return lines;
    await h.continueLine(f);
  }
  return lines;
}

/** A click on the ground, as the client sends it. */
const walk = (f, [x, y], run = false) => f.connection.dispatch([{ type: "move", worldX: x, worldY: y, modifierFlags: 0, run }]);

module.exports = { h, CARNILLEAN, HAZEEL, SIDE, MANSION, CAVE, HIDEOUT, setup, enter, own, sentAt, until, play, walk };
