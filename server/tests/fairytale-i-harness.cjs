// Shared by the Fairytale I tests named after one recorded difference each: the quest-capture harness (real packets,
// dialogue, plugins, cache and map) in the server's boot order, with every packet the client is sent kept.
const assert = require("node:assert/strict");
const h = require("./quest-capture-harness.cjs");

const PLACES = {
  martin: [3077, 3256, 0], gardener: [3058, 3258, 0], godfather: [2446, 4427, 0], nuff: [2388, 4470, 0], zandar: [2905, 3334, 2],
  malignius: [2991, 3269, 0], spirit: [3441, 9738, 0], grove: [2401, 4378, 0],
};
const OUTSIDE_GROVE = [2400, 4379, 0], GROVE_WALL = [2399, 4379], GROVE_WALL_LOC = 11999;
const NATURE_ITEMS = "quest.fairytale-i-growing-pains:nature-items";
const PLAYER_GROUP = 217, NPC_GROUP = 231, HEAD_CHILD = 2;
const MAX_LINES = 80, MAX_IDLE = 40;

async function setup() {
  h.key = "fairytale_i_growing_pains";
  await h.setup([...Object.values(PLACES), [2375, 4385], [3217, 3176], [3222, 3218]], { definitions: true });
  h.core.CombatPoisonData.init(); // GameBuilder does this at startup
}

const beside = ([x, y, z]) => [x, y - 1, z];

/** A player next to `place`, with every packet the client gets and the head animations it is sent. */
function enter(t, { place = "martin", name, items = [], ...options } = {}) {
  const f = h.actor(t, { at: beside(PLACES[place]), items: items.map((item) => h.core.ItemIdentifiers[item]), ...options });
  if (name) f.player.setUsername(name);
  const link = f.connection, session = f.player.getSession();
  session.setTurnPacketProcessor(() => link.processTurnPackets(), () => link.hasTurnInput(), () => link.lastQueuedWorldClick());
  f.packets = [];
  const send = session.sendClientPacket.bind(session);
  session.sendClientPacket = (packet) => { f.packets.push({ tick: f.tick, packet: Buffer.from(packet) }); return send(packet); };
  f.heads = {};
  const sender = f.player.getPacketSender();
  const animate = sender.sendInterfaceAnimation.bind(sender);
  sender.sendInterfaceAnimation = (uid, animation) => { f.heads[uid] = animation; return animate(uid, animation); };
  h.tick(f);
  return f;
}

/** The NPC named by its `NpcIdentifiers` constant, standing in `place`. */
const npc = (f, id, place) => h.spawn(f, h.core.NpcIdentifiers[id], PLACES[place]);

/** The ticks at which exactly this packet reached the client. */
const sentAt = (f, packet) => f.packets.filter((entry) => entry.packet.equals(Buffer.from(packet))).map(({ tick }) => tick);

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
    lines.push({ ...line, tick: f.tick, head: f.heads[((line.who === "PLAYER" ? PLAYER_GROUP : NPC_GROUP) << 16) | HEAD_CHILD] });
    if (stop(line)) return lines;
    await h.continueLine(f);
  }
  return lines;
}

/** Whole world ticks, as the server runs them: fights need them. */
async function worldTicks(f, count = 1) {
  for (let i = 0; i < count; i++) {
    f.tick++;
    await h.core.World.process();
    f.each?.();
  }
}

/** Wields an item from the inventory by its own option. */
async function wield(f, item) {
  const itemId = h.core.ItemIdentifiers[item];
  const slot = f.player.getInventory().getSlotForItemId(itemId);
  await f.connection.dispatch([{ type: "inventory_action", widgetId: h.core.CacheDefinitions.getComponentId("inventory:items"), itemId, slot, option: "Wield", optionIndex: 2 }]);
  h.ticks(f, 2);
  assert.equal(f.player.getEquipment().get(h.core.Equipment.WEAPON_SLOT)?.getId(), itemId, `${item} is wielded`);
}

const owned = (f) => [...h.core.World.getNpcs()].filter((one) => one?.getOwner?.() === f.player);

/** Through the thorns into the player's own copy of the grove, with the secateurs wielded; returns its Tanglefoot. */
async function enterGrove(t, options = {}) {
  const f = enter(t, { stage: 70, at: OUTSIDE_GROVE, items: ["MAGIC_SECATEURS"], ...options });
  await wield(f, "MAGIC_SECATEURS");
  await h.clickObject(f, GROVE_WALL_LOC, GROVE_WALL);
  await h.continueLine(f);
  await h.continueLine(f);
  h.ticks(f, 2);
  f.tanglefoot = owned(f).find((one) => one.getId() === h.core.NpcIdentifiers.TANGLEFOOT);
  assert.ok(f.tanglefoot, "the copy has its Tanglefoot");
  t.after(() => { f.tanglefoot.getCombat().reset(); f.player.getCombat().reset(); });
  return f;
}

module.exports = { h, PLACES, OUTSIDE_GROVE, GROVE_WALL, GROVE_WALL_LOC, NATURE_ITEMS, setup, enter, npc, sentAt, play, worldTicks, wield, owned, enterGrove };
