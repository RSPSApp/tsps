// Run after `yarn build`: node --test tests/dorgesh-kaan-agility.test.cjs
//
// Dorgesh-Kaan Agility Course (#8335): the starting cable, a pylon, Turgall's requested parts and spanner, the old
// generator's parts and the delivery bonus. Real engine: every plugin loaded, the real map and locs, real Players,
// the real click entries (ObjectActionPacketListener, NPCOptionPacketListener, UseItemPacketListener) and the real
// dialogue manager; only the network is stubbed. Sources: rsprox capture 1843 (rev 227) ticks 4949-5146 for the
// obstacles; the Wiki for XP, the parts and Turgall's transcript.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test, mock } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { Location } = require("../dist/game/model/Location");
const { RegionManager } = require("../dist/game/collision/RegionManager");
const { ObjectDefinition } = require("../dist/game/definition/ObjectDefinition");
const { TaskManager } = require("../dist/game/task/TaskManager");
const { ObjectActionPacketListener } = require("../dist/net/packet/impl/ObjectActionPacketListener");
const { NPCOptionPacketListener } = require("../dist/net/packet/impl/NPCOptionPacketListener");
const { UseItemPacketListener } = require("../dist/net/packet/impl/UseItemPacketListener");
const { MultiChatboxPrompt } = require("../dist/game/model/menu/MultiChatboxPrompt");

const CABLE = 22569;
const LADDER = 22564;
const PYLON = 22664;
const BOILER = 22635;
const TURGALL = 2295;
const SPANNER = 10975;
const POWERBOX = 10993;
const FUSE = 10985;
const MITH_GRAPPLE = 9419;
const RUNE_CROSSBOW = 9185;
const ROUTE = "dorgesh-kaan-agility:last-route";
const REQUEST = "dorgesh-kaan-agility:request";

let core;
let index = 13600;
const npcs = [];
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  const config = require("../dist/game/definition/WorldDefinition");
  const readConfig = config.readWorldConfig;
  const noAdmin = mock.method(config, "readWorldConfig", (...args) => {
    const actual = readConfig(...args);
    return { ...actual, plugins: { ...actual.plugins, WorldAdmin: false } };
  });
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  noAdmin.mock.restore();
  core = PM.getCoreApi();
  RegionManager.init();
  for (const [x, y] of [[2721, 5240], [2703, 5195], [2741, 5241]]) RegionManager.loadMapFiles(x, y);
  ObjectDefinition.init();
  PM.emitServerStartup({});
});
after(() => {
  for (const npc of npcs) if (npc.isRegistered()) core.World.getNpcs().removes(npc);
  PM.emitServerShutdown({});
});

function actor(t, x, y, z, levels = {}) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel), new Location(x, y, z));
  p.setIndex(index++);
  p.setUsername("dorgeshagility" + p.getIndex());
  p.setLongUsername(core.Misc.stringToLongBigInt(p.getUsername()));
  p.setRegistered(true);
  p.setAttribute("bot-skip-persistence", true);
  p.needsPlacement = false;
  for (const [skill, level] of Object.entries({ agility: 70, ...levels })) {
    const id = core.Skill[skill.toUpperCase()];
    p.getSkillManager().setMaxLevels(id, level, false).setCurrentLevels(id, level, false);
  }
  const messages = [];
  const sender = p.getPacketSender();
  t.mock.method(sender, "sendMessage", (message) => { messages.push(message); return sender; });
  const sendTyped = sender.sendTypedMessage.bind(sender);
  t.mock.method(sender, "sendTypedMessage", (type, message, ...rest) => { messages.push(message); return sendTyped(type, message, ...rest); });
  t.after(() => {
    p.setRegistered(false);
    TaskManager.cancelTasks(p.getIndex());
  });
  return { p, messages };
}

/** Fixture: puts the player on a tile, placed as after a world tick. */
function place(f, x, y, z) {
  f.p.moveTo(new Location(x, y, z));
  f.p.resetUpdating();
}

const tile = (p) => [p.getLocation().getX(), p.getLocation().getY(), p.getLocation().getZ()];
const xp = (p, skill) => p.getSkillManager().getExperience(core.Skill[skill.toUpperCase()]);

/** Plays owner turns (tasks, movement, then the update reset) until `done` or the cap. */
function play(f, done, cap = 40) {
  for (let i = 0; i < cap && !done(); i++) {
    TaskManager.process();
    const mq = f.p.getMovementQueue();
    mq.beginCycle();
    mq.processEntityPursuit();
    if (mq.hasPendingWork()) mq.process();
    TaskManager.processWalkTo(f.p.getIndex());
    f.p.resetUpdating(); // the end of the world tick, after the player update
  }
}

/** Clicks the loc's first option and plays until the crossing has started and finished. */
function cross(f, id, x, y) {
  new ObjectActionPacketListener().executeAction(f.p, id, x, y, 1);
  let started = false;
  play(f, () => {
    if (f.p.getAttribute("agility.obstacle") != null) started = true;
    return started && f.p.getAttribute("agility.obstacle") == null;
  });
  assert.ok(started, "the click started the crossing: " + f.messages.join(" / ") + " at " + tile(f.p));
}

function turgall() {
  const npc = core.NPC.create(TURGALL, new Location(2741, 5241, 2));
  npc.setScriptedMovement(true);
  assert.equal(core.World.getNpcs().add(npc), true);
  npc.needsPlacement = false;
  npcs.push(npc);
  assert.equal(npc.getCurrentDefinition().getName(), "Turgall");
  return npc;
}

function talk(p, npc) {
  const click = npc.getCurrentDefinition(p).getActions().indexOf("Talk-to") + 1;
  assert.ok(click > 0);
  let queued;
  const movement = p.getMovementQueue();
  const original = movement.walkToEntity;
  movement.walkToEntity = (_target, callback) => { queued = callback; return true; };
  try { new NPCOptionPacketListener().executeOption(p, npc.getIndex(), click); } finally { movement.walkToEntity = original; }
  assert.equal(typeof queued, "function", "the NPC listener queued Talk-to");
  queued();
}

/** Continues every line and answers each menu with the next of `choices`, until the chat closes; returns the lines shown. */
function converse(p, choices = []) {
  const manager = p.getDialogueManager();
  const lines = [];
  for (let guard = 0, idle = 0; guard < 80 && idle < 4; guard++) {
    const menu = MultiChatboxPrompt.getPending(p);
    if (menu) {
      idle = 0;
      if (!choices.length) break;
      const wanted = choices.shift();
      const at = menu.options.indexOf(wanted);
      assert.ok(at >= 0, `option "${wanted}" in ${menu.options.join(" | ")}`);
      assert.equal(MultiChatboxPrompt.selectOption(p, at), true);
      continue;
    }
    const current = manager.getCurrent?.();
    if (current && typeof current.getText === "function") {
      idle = 0;
      lines.push(current.getText());
      const group = p.getPacketSender().getChatboxGroupId();
      assert.equal(manager.handleResume(group << 16, 0), true, `continue "${current.getText()}"`);
      continue;
    }
    idle++;
    TaskManager.process();
    p.resetUpdating();
  }
  return lines;
}

test("the starting cable is walked across both ways, with the captured lines and 25 XP a crossing (1843 t4949-4965)", (t) => {
  const f = actor(t, 2721, 5243, 3);
  cross(f, CABLE, 2721, 5240);
  assert.deepEqual(tile(f.p), [2721, 5230, 3]);
  assert.equal(xp(f.p, "agility"), 25);
  assert.ok(f.messages.includes("You attempt to balance on the cable..."));
  assert.ok(f.messages.includes("...and safely reach the other side."));
  assert.equal(f.p.getAttribute(ROUTE), "agility");
  cross(f, CABLE, 2721, 5231);
  assert.deepEqual(tile(f.p), [2721, 5241, 3], "back to the start, the mirror of the captured crossing");
  assert.equal(xp(f.p, "agility"), 50);
});

test("below 70 Agility the cable refuses", (t) => {
  const f = actor(t, 2721, 5241, 3, { agility: 69 });
  new ObjectActionPacketListener().executeAction(f.p, CABLE, 2721, 5240, 1);
  play(f, () => f.messages.length > 0, 6);
  assert.deepEqual(f.messages, ["You need an Agility level of at least 70 to attempt this."]);
  assert.deepEqual(tile(f.p), [2721, 5241, 3]);
});

test("a pylon needs the mith grapple (1843 t5077), then swings across both ways for 18 Agility, Ranged and Strength", (t) => {
  const f = actor(t, 2709, 5241, 3, { strength: 70, ranged: 70 });
  new ObjectActionPacketListener().executeAction(f.p, PYLON, 2710, 5242, 1);
  play(f, () => f.messages.length > 0, 6);
  assert.deepEqual(f.messages, ["You need a mithril grapple-tipped bolt with a rope to do that."]);
  f.messages.length = 0;
  f.p.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(RUNE_CROSSBOW, 1));
  f.p.getEquipment().setItem(core.Equipment.AMMUNITION_SLOT, new core.Item(MITH_GRAPPLE, 1));
  cross(f, PYLON, 2710, 5242);
  assert.deepEqual(tile(f.p), [2719, 5241, 3]);
  assert.deepEqual(["agility", "ranged", "strength"].map((skill) => xp(f.p, skill)), [18, 18, 18]);
  assert.ok(f.messages.includes("You fire your grapple at the pylon..."));
  assert.ok(f.messages.includes("...and swing safely to the other side."));
  assert.equal(f.p.getAttribute(ROUTE), "grapple");
  cross(f, PYLON, 2710, 5242);
  assert.deepEqual(tile(f.p), [2709, 5241, 3], "and back, as captured (t5139-5146)");
});

test("Turgall names two real parts and hands over a spanner; its part from the old boiler pays the delivery bonus", (t) => {
  const npc = turgall();
  const f = actor(t, 2742, 5241, 2);
  talk(f.p, npc);
  const lines = converse(f.p, ["What help?", "Okay"]);
  const request = lines.find((line) => line.startsWith("Excellent! Now, at the moment, I need a"));
  assert.ok(request, lines.join(" / "));
  assert.doesNotMatch(lines.join(" "), /\[|\{/, "no placeholder left in his lines");
  assert.match(request, /I need a (powerbox|lever|cog) and a (capacitor|fuse|meter)\./);
  assert.equal(f.p.getInventory().getAmount(SPANNER), 1, "the spanner handed over");

  // Fixture: he asks for the powerbox this time (each part is one of three, picked at random).
  f.p.setAttribute(REQUEST, { heavy: 0, delicate: 1 });
  // There by the Agility route: its last fallen ladder, crossed natively to the old generator's side.
  place(f, 2718, 5192, 3);
  cross(f, LADDER, 2717, 5192);
  assert.deepEqual(tile(f.p), [2707, 5192, 3]);
  // Fixture: down the generator's stairs to the boiler's floor.
  place(f, 2703, 5192, 2);
  const slot = f.p.getInventory().getItems().findIndex((item) => item?.getId() === SPANNER);
  UseItemPacketListener.itemOnObject(f.p, 149, BOILER, SPANNER, slot, 2702, 5190);
  play(f, () => f.p.getInventory().contains(POWERBOX), 10);
  assert.equal(f.p.getInventory().getAmount(POWERBOX), 1, "the spanner on the boiler gives the requested heavy part");
  // And back by the Agility route: the starting cable crossed natively towards the power station.
  place(f, 2721, 5230, 3);
  cross(f, CABLE, 2721, 5231);
  const beforeDelivery = xp(f.p, "agility");
  place(f, 2742, 5241, 2);
  talk(f.p, npc);
  const thanks = converse(f.p, ["Goodbye."]);
  assert.ok(thanks.includes("I've got the powerbox!"), thanks.join(" / "));
  assert.ok(thanks.includes("I got there and back by balancing on cables and things."));
  assert.equal(f.p.getInventory().getAmount(POWERBOX), 0, "he takes it");
  assert.equal(xp(f.p, "agility") - beforeDelivery, 2432, "both ways by Agility: 2 x 1,216 (Wiki)");
  assert.equal(f.p.getAttribute(ROUTE), null);
});

/** Uses an inventory item on the NPC through the real item-on-NPC entry (the walk callback run directly). */
function useOn(p, itemId, npc) {
  const slot = p.getInventory().getItems().findIndex((item) => item?.getId() === itemId);
  let queued;
  const movement = p.getMovementQueue();
  const original = movement.walkToEntity;
  movement.walkToEntity = (_target, callback) => { queued = callback; return true; };
  try { UseItemPacketListener.itemOnNpc(p, 149, npc.getIndex(), itemId, slot); } finally { movement.walkToEntity = original; }
  assert.equal(typeof queued, "function", "the item-on-NPC listener queued the use");
  queued();
}

test("a part he did not ask for gets his wrong-part line, naming the two he wants", (t) => {
  const npc = turgall();
  const f = actor(t, 2742, 5241, 2);
  f.p.setAttribute(REQUEST, { heavy: 1, delicate: 2 });
  f.p.getInventory().add(new core.Item(POWERBOX, 1), true);
  useOn(f.p, POWERBOX, npc);
  assert.deepEqual(converse(f.p), ["Thanks, but I've got plenty of those. At the moment I need a lever and a meter."]);
  assert.equal(f.p.getInventory().getAmount(POWERBOX), 1, "kept");
});

test("the requested part used on him is the one he takes; both ways by grapple pay 2 x 571 Ranged", (t) => {
  const npc = turgall();
  const f = actor(t, 2742, 5241, 2);
  f.p.setAttribute(REQUEST, { heavy: 0, delicate: 1 }); // powerbox and fuse
  f.p.getInventory().add(new core.Item(POWERBOX, 1), true);
  f.p.getInventory().add(new core.Item(FUSE, 1), true);
  // Fixture: the ways across as the pylons record them (crossings are covered above).
  f.p.setAttribute("dorgesh-kaan-agility:way-there", "grapple");
  f.p.setAttribute(ROUTE, "grapple");
  useOn(f.p, FUSE, npc);
  const lines = converse(f.p, ["Goodbye."]);
  assert.ok(lines.includes("I've got the fuse!"), lines.join(" / "));
  assert.ok(lines.includes("I got there and back by swinging across the cavern with a crossbow."));
  assert.equal(f.p.getInventory().getAmount(FUSE), 0);
  assert.equal(f.p.getInventory().getAmount(POWERBOX), 1, "the other part stays");
  assert.equal(xp(f.p, "ranged"), 1142, "Wiki: 1,142 Ranged both ways by grapple");
  assert.equal(xp(f.p, "agility"), 0);
});
