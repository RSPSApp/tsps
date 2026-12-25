// Shared by The Tourist Trap's tests: the quest-capture harness (real packets, dialogue, every plugin, cache and map),
// with the definitions loaded in the server's boot order, set up at the camp, the mine, the Bedabin Camp and the pass.
const assert = require("node:assert/strict");
const h = require("./quest-capture-harness.cjs");

const PASS = [3304, 3112, 0], CAMP = [3302, 3028, 0], GATE = [3272, 3029, 0], MINE = [3278, 9429, 0], BEDABIN = [3172, 3027, 0];
const PLAYER_HEAD = (217 << 16) | 2, NPC_HEAD = (231 << 16) | 2;
const MAX_LINES = 80, MAX_IDLE = 25;

async function setup() {
  // These files tick for hours of the game: a star that lands meanwhile stays out of the save file every test shares.
  require("../plugins/skills/shootingstars/Noticeboard.ShootingStars").resetForTests();
  h.key = "the_tourist_trap";
  await h.setup([PASS, CAMP, GATE, MINE, BEDABIN, [3318, 9430], [3303, 9417], [3302, 9465], [3170, 3046], [3279, 3018]], { definitions: true });
}

/** A player at `stage`, dressed as a slave with `robes`, and logged in with `login` (which sends the quest's varbits); every packet the client gets is kept, with its tick. */
function enter(t, { stage = 0, items = [], at = CAMP, robes = false, login = false, attributes = {} } = {}) {
  const { core } = h;
  const f = h.actor(t, { stage, at, done: [], items: items.map((item) => core.ItemIdentifiers[item]), attributes });
  if (robes) {
    const { Equipment: E, ItemIdentifiers: I } = core;
    for (const [slot, id] of [[E.BODY_SLOT, I.SLAVE_SHIRT], [E.LEG_SLOT, I.SLAVE_ROBE], [E.FEET_SLOT, I.SLAVE_BOOTS]]) {
      f.player.getEquipment().setItem(slot, new core.Item(id, 1));
    }
  }
  f.packets = [];
  const session = f.player.getSession();
  const send = session.sendClientPacket.bind(session);
  session.sendClientPacket = (packet) => { f.packets.push({ tick: f.tick, packet: Buffer.from(packet) }); return send(packet); };
  f.heads = {};
  const sender = f.player.getPacketSender();
  const animate = sender.sendInterfaceAnimation.bind(sender);
  sender.sendInterfaceAnimation = (uid, animation) => { f.heads[uid] = animation; return animate(uid, animation); };
  const close = sender.closeSubInterface.bind(sender);
  sender.closeSubInterface = (target) => { f.calls.push({ tick: f.tick, name: "closeSubInterface", args: [target] }); return close(target); };
  if (login) {
    f.player.setAttribute("the-tourist-trap:stage-version", attributes["the-tourist-trap:stage-version"] ?? 2);
    h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  }
  h.tick(f);
  f.messages.length = 0;
  return f;
}

const where = (f) => { const at = f.player.getLocation(); return [at.getX(), at.getY(), at.getZ()]; };
const has = (f, item) => f.player.getInventory().getAmount(h.core.ItemIdentifiers[item]);
/** The world's own NPC `id` nearest the player. */
function nearest(f, id) {
  const at = f.player.getLocation();
  return [...h.core.World.getNpcs().stream()].filter((npc) => npc && npc.getId() === id && npc.getLocation().getZ() === at.getZ())
    .sort((a, b) => at.getDistance(a.getLocation()) - at.getDistance(b.getLocation()))[0];
}
/** Ticks at which exactly this packet reached the client. */
const sentAt = (f, packet) => f.packets.filter((entry) => entry.packet.equals(Buffer.from(packet))).map(({ tick }) => tick);
/** When a chat line was sent, or -1. */
const saidAt = (f, text) => f.messages.find((message) => String(message.text) === text)?.tick ?? -1;

/** When a box without a continue (one a scene moves on by itself) was written, or -1. */
const writtenAt = (f, text) => f.calls.find(({ name, args }) => name === "sendString" && args.includes(text))?.tick ?? -1;

function until(f, done, limit = 60) {
  for (let i = 0; i < limit; i++) {
    if (done()) return;
    h.tick(f);
  }
  assert.fail(`still waiting after ${limit} ticks; shown: ${JSON.stringify(h.shown(f))}, last said: ${JSON.stringify(f.said.slice(-3))}`);
}

/** The item an open item box shows. */
const boxItem = (f) => f.player.getDialogueManager().getCurrent()?.itemId;
const train = (f, skill, level) => {
  f.player.getSkillManager().setMaxLevels(h.core.Skill[skill], level, false);
  f.player.getSkillManager().setCurrentLevels(h.core.Skill[skill], level, false);
};
/** The player leaves mid-scene, one way each: what must let go of them. */
const LEAVING = {
  teleports: (f) => f.player.moveTo(new h.core.Location(3222, 3218, 0)),
  dies: (f) => f.player.setHitpoints(0),
  "has tasks cancelled": (f) => h.core.TaskManager.cancelTasks(f.player),
  "logs out": (f) => {
    h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
    f.player.setRegistered(false);
    h.core.TaskManager.cancelTasks(f.player);
  },
};

const FADE_OVERLAY = 174;
const QUEST_SCROLL = 153, RATING_BOX = 983;
/** Whether a fade's overlay is still up on the client: opened in its slot, and not closed since. */
function fadeOpen(f) {
  let slot = null;
  for (const { name, args } of f.calls) {
    if (name === "sendSubInterface" && args[1] === FADE_OVERLAY) slot = args[0];
    if (name === "closeSubInterface" && args[0] === slot) slot = null;
  }
  return slot !== null;
}
/** The box that asks to rate the quest is up, beside its scroll: it holds nobody, and closes with the scroll. */
const rating = (f) => f.player.getInterfaceId() === QUEST_SCROLL && f.player.getPacketSender().getChatboxGroupId() === RATING_BOX;
/** A scene is over and has let go: not busy, free to walk, the screen not black, and no box up that has no continue. */
function letGo(f, label) {
  assert.equal(f.player.getPacketSender().getVarbit(12393), 0, `busy: ${label}`);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, `movement: ${label}`);
  assert.equal(fadeOpen(f), false, `fade: ${label}`);
  // A player who has logged out has no client left to close a box on.
  if (f.player.isRegistered()) assert.ok(f.player.getPacketSender().getChatboxGroupId() === -1 || h.shown(f) || rating(f), `a box with no continue: ${label}`);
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
      lines.push({ who: "menu", title: line.title, text: line.text, tick: f.tick, stage: h.stage(f) });
      await h.choose(f, queue.shift());
      continue;
    }
    idle = 0;
    i++;
    lines.push({ ...line, item: boxItem(f), tick: f.tick, stage: h.stage(f), head: f.heads[line.who === "PLAYER" ? PLAYER_HEAD : NPC_HEAD] });
    if (stop(line)) return lines;
    await h.continueLine(f);
  }
  return lines;
}

const walk = (f, [x, y], run = false) => f.connection.dispatch([{ type: "move", worldX: x, worldY: y, modifierFlags: 0, run }]);
const slotOf = (f, itemId) => f.player.getInventory().getSlotForItemId(itemId);
/** Uses an inventory item on a loc, on another item, or on an NPC, as the client sends it. */
const useOnLoc = (f, item, objectId, [x, y]) => {
  const itemId = h.core.ItemIdentifiers[item];
  return f.connection.dispatch([{ type: "item_on_object", objectId, x, y, itemId, slot: slotOf(f, itemId), widgetId: 149 << 16 }]);
};
const useOnItem = (f, item, other) => {
  const [a, b] = [h.core.ItemIdentifiers[item], h.core.ItemIdentifiers[other]];
  return f.connection.dispatch([{ type: "inventory_use_on", slot: slotOf(f, a), itemId: a, target: { kind: "inventory", slot: slotOf(f, b), id: b } }]);
};
const useOnNpc = (f, item, npc) => {
  const itemId = h.core.ItemIdentifiers[item];
  return f.connection.dispatch([{ type: "item_on_npc", targetIndex: npc.getIndex(), itemId, slot: slotOf(f, itemId), widgetId: 149 << 16 }]);
};
const clickLoc = (f, id, [x, y], clickType = 1) => f.connection.dispatch([{ type: "object_option", id, x, y, clickType }]);
/** Math.random answers `value` for the rest of the test. */
const roll = (t, value) => t.mock.method(Math, "random", () => value);

module.exports = { h, PASS, CAMP, GATE, MINE, BEDABIN, PLAYER_HEAD, NPC_HEAD, setup, enter, where, has, nearest, sentAt, saidAt, writtenAt, until, play, walk, roll, train, LEAVING, fadeOpen, letGo, QUEST_SCROLL, RATING_BOX, useOnLoc, useOnItem, useOnNpc, clickLoc };
