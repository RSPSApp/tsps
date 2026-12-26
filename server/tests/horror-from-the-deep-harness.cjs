// Shared by Horror from the Deep's tests: the quest-capture harness (real packets, dialogue, every plugin, cache and map),
// with the definitions loaded in the server's boot order, at the lighthouse, its quest copy, the cave and the basement.
// `world(f)` runs one tick of the whole world, NPCs and fights included.
const assert = require("node:assert/strict");
require("./helpers/clean-hook-log.cjs");
const h = require("./quest-capture-harness.cjs");

const PAGE = "Horror from the Deep";
const OUTSIDE = [2508, 3634, 0], DOORSTEP = [2509, 3635, 0], COPY = [2446, 4602, 0], TOP = [2442, 4600, 2];
const CAVE = [2514, 4626, 0], JOSSIK = [2517, 4633, 0], UPSTAIRS = [2508, 3641, 1], OUTPOST = [2541, 3549, 0], BRIDGE = [2595, 3608, 0];
const VARROCK = [3213, 3424, 0];
const NPC = { LARRISSA: 4425, LARRISSA_INSIDE: 4426, JOSSIK_HURT: 4424, JOSSIK: 4423, GUNNJORN: 2153 };
const FLAGS = "quest.horror_from_the_deep.flags";
const FLAG = { BRIDGE_LEFT: 1 << 0, BRIDGE_RIGHT: 1 << 1, KEY_GIVEN: 1 << 2, DOOR: 1 << 3, TAR: 1 << 4, GLASS: 1 << 5, LIGHT: 1 << 6,
  WALL: 0b111111 << 7, BOOK: 1 << 13 };
const BRIDGES = FLAG.BRIDGE_LEFT | FLAG.BRIDGE_RIGHT;
const REPAIRED = BRIDGES | FLAG.KEY_GIVEN | FLAG.DOOR | FLAG.TAR | FLAG.GLASS | FLAG.LIGHT;
const PLAYER_HEAD = (217 << 16) | 2, NPC_HEAD = (231 << 16) | 2;
const BUSY = 12393, STAGE = 34;
const MAX_LINES = 60, MAX_IDLE = 8;

async function setup() {
  // These files tick for hours of the game: a star that lands meanwhile stays out of the save file every test shares.
  require("../plugins/skills/shootingstars/Noticeboard.ShootingStars").resetForTests();
  h.key = "horror_from_the_deep";
  await h.setup([OUTSIDE, COPY, CAVE, [2509, 4646], [2515, 10001], OUTPOST, BRIDGE, [2522, 3595], VARROCK], { definitions: true });
}

/** A player at `stage` with `flags` set; every packet the client gets is kept, with its tick. */
function enter(t, { stage = 0, flags = 0, items = [], at = OUTSIDE, done = ["alfred-grimhands-barcrawl"], attributes = {} } = {}) {
  const { core } = h;
  const f = h.actor(t, { stage, at, done: done.filter((key) => h.quest(key)), items: items.map(idOf), attributes: { [FLAGS]: flags, ...attributes } });
  for (const skill of ["HITPOINTS", "MAGIC", "RANGED", "ATTACK", "STRENGTH", "DEFENCE", "PRAYER", "AGILITY"]) train(f, skill, 99);
  f.player.setAutoRetaliate(false);
  h.core.World.refreshActiveRegions(); // the NPCs around the player move and fight
  f.packets = [];
  const session = f.player.getSession();
  const send = session.sendClientPacket.bind(session);
  session.sendClientPacket = (packet) => { f.packets.push({ tick: f.tick, packet: Buffer.from(packet) }); return send(packet); };
  f.sent = [];
  const sender = f.player.getPacketSender();
  for (const name of ["sendInterfaceAnimation", "sendCameraMoveTo", "sendCameraLookAt", "sendCameraReset", "sendEntityHint", "sendEntityHintRemoval",
    "sendAreaSound", "sendJingle", "sendInterface", "closeSubInterface", "sendInterfaceModel", "sendInterfacePosition", "sendInterfaceComponentPosition"]) {
    if (typeof sender[name] !== "function") continue;
    const original = sender[name].bind(sender);
    sender[name] = (...args) => { f.sent.push({ tick: f.tick, name, args }); return original(...args); };
  }
  h.tick(f);
  f.messages.length = 0;
  return f;
}

const idOf = (item) => typeof item === "number" ? item : h.core.ItemIdentifiers[item];
const train = (f, skill, level) => {
  f.player.getSkillManager().setMaxLevels(h.core.Skill[skill], level, false).setCurrentLevels(h.core.Skill[skill], level, false);
};
const where = (f) => { const at = f.player.getLocation(); return [at.getX(), at.getY(), at.getZ()]; };
const has = (f, item) => f.player.getInventory().getAmount(idOf(item));
const flags = (f) => Number(f.player.getAttribute(FLAGS)) || 0;
const varbit = (f, id) => f.player.getPacketSender().getVarbit(id);
const said = (f) => f.messages.map(({ text }) => String(text));
/** The head the client was last told to animate, for a line of `who`. */
const headOf = (f, who) => f.sent.findLast(({ name, args }) => name === "sendInterfaceAnimation" && args[0] === (who === "PLAYER" ? PLAYER_HEAD : NPC_HEAD))?.args[1];

/** One tick of the whole world: NPCs move and fight. */
function world(f, count = 1) {
  for (let i = 0; i < count; i++) {
    f.tick++;
    f.connection.processTurnPackets();
    h.core.World.process();
    h.PM.updatePlayerZones(f.player);
    const line = h.shown(f), last = f.said.at(-1);
    if (line && (last?.text !== line.text || last?.who !== line.who)) f.said.push({ tick: f.tick, ...line });
  }
}
function until(f, done, limit = 60, step = h.tick) {
  for (let i = 0; i < limit; i++) {
    if (done()) return;
    step(f);
  }
  assert.fail(`still waiting after ${limit} ticks; shown: ${JSON.stringify(h.shown(f))}, last said: ${JSON.stringify(f.said.slice(-3))}, messages: ${said(f).slice(-3)}`);
}

/** The world's own NPC `id` nearest the player, or one put beside them. */
function npcFor(f, id) {
  const at = f.player.getLocation();
  const near = [...h.core.World.getNpcs()].filter((npc) => npc?.isRegistered?.() && npc.getId() === id && npc.getLocation().getZ() === at.getZ()
    && at.getDistance(npc.getLocation()) < 12 && (!npc.getOwner?.() || npc.getOwner() === f.player));
  return near[0] ?? h.spawn(f, id, [at.getX() + 1, at.getY(), at.getZ()]);
}
/** The bosses of this player's own, in the world or about to be. */
const bosses = (f) => [...new Set([...h.core.World.getNpcs(), ...(h.core.World.getAddNPCQueue?.() ?? [])])]
  .filter((npc) => npc && npc.getOwner?.() === f.player && npc.getId() !== NPC.JOSSIK && npc.getRealId?.() !== NPC.JOSSIK);

/** Continues an open conversation, answering menus with `picks`, until `stop(line)` or the chat has closed. */
async function play(f, picks = [], stop = () => false) {
  const queue = [...picks], lines = [];
  for (let i = 0, idle = 0; i < MAX_LINES && idle < MAX_IDLE;) {
    const line = h.shown(f);
    if (!line) { idle++; h.tick(f); continue; }
    idle = 0;
    i++;
    if (line.who === "menu") {
      lines.push({ who: "menu", title: line.title, text: line.text, tick: f.tick, stage: h.stage(f) });
      if (!queue.length || stop(line)) return lines;
      await h.choose(f, queue.shift());
      continue;
    }
    lines.push({ ...line, tick: f.tick, stage: h.stage(f), head: headOf(f, line.who) });
    if (stop(line)) return lines;
    await h.continueLine(f);
  }
  return lines;
}

const slotOf = (f, itemId) => f.player.getInventory().getSlotForItemId(itemId);
const clickLoc = (f, id, [x, y], clickType = 1) => f.connection.dispatch([{ type: "object_option", id, x, y, clickType }]);
const useOnLoc = (f, item, objectId, [x, y]) => f.connection.dispatch([{ type: "item_on_object", objectId, x, y, itemId: idOf(item),
  slot: slotOf(f, idOf(item)), widgetId: 149 << 16 }]);
const walk = (f, [x, y], run = false) => f.connection.dispatch([{ type: "move", worldX: x, worldY: y, modifierFlags: 0, run }]);
/** A forced move of `ticks` ticks, as a push or a shortcut's: the player's tile changes only as it lands. */
const shove = (f, [dx, dy] = [2, 0], ticks = 5) => {
  const { ForceMovement, ForceMovementTask, Location, TaskManager } = h.core;
  TaskManager.submit(new ForceMovementTask(f.player, ticks, new ForceMovement(f.player.getLocation().clone(), new Location(dx, dy, 0), 0, ticks * 30, 0, -1)));
};
const fill = (f) => { while (f.player.getInventory().getFreeSlots() > 0) f.player.getInventory().add(new h.core.Item(idOf("BRONZE_DAGGER"), 1), false); };
const moveTo = (f, tile) => f.player.moveTo(new h.core.Location(...tile));
/** A step of the transcript the talk has reached, as NpcDialogues sends it. */
const action = (f, npcId, stepId) => h.PM.emitCustomEvent("npc-dialogue:action", { player: f.player, npcId, stepId,
  step: { type: "action", id: stepId }, playing: { page: PAGE }, startedOn: f.player.getLocation().clone() });
const JR_STEP = "fhKQH9", MOTHER_STEP = "yh8sGI";

/**
 * Runs `body` with a stand-in for `t` whose actors leave the world as it ends, not with the whole file; the world's cycle,
 * which most tests do not run, frees the slots of the NPCs that left.
 */
async function alone(body) {
  const leaving = [];
  try { return await body({ after: (leave) => leaving.push(leave) }); } finally {
    for (const leave of leaving.reverse()) leave();
    h.core.World.getNpcs().releaseHeldSlots();
  }
}

module.exports = { h, alone, PAGE, OUTSIDE, DOORSTEP, COPY, TOP, CAVE, JOSSIK, UPSTAIRS, OUTPOST, BRIDGE, VARROCK, NPC, FLAG, FLAGS, BRIDGES, REPAIRED, BUSY, STAGE,
  setup, enter, train, where, has, flags, varbit, said, headOf, world, until, npcFor, bosses, play, clickLoc, useOnLoc, walk, shove, fill, moveTo, action, idOf, JR_STEP, MOTHER_STEP };
