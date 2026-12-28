// Run after `yarn build`: node --test tests/dorgesh-kaan-agility.test.cjs
//
// Dorgesh-Kaan Agility Course (#8335): the starting cable, a pylon, Turgall's requested parts and spanner, the old
// generator's parts and the delivery bonus. Real engine: every plugin loaded, the real map and locs, real Players,
// the real click entries (ObjectActionPacketListener, NPCOptionPacketListener, UseItemPacketListener) and the real
// dialogue manager; only the network is stubbed. Sources: rsprox capture 1843 (rev 227) ticks 4949-5146 for the
// obstacles; the Wiki for XP, the parts, the routes they come back by, the mark spot and Turgall's transcript.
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
const { ItemOnGroundManager } = require("../dist/game/entity/impl/grounditem/ItemOnGroundManager");
const { MultiChatboxPrompt } = require("../dist/game/model/menu/MultiChatboxPrompt");
const MithGrapple = require("../plugins/skills/agility/MithGrapple.Agility");

MithGrapple.breakChance = 0; // no grapple breaks but where a test says so (catherby-grapple.test.cjs)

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
const LAST_WAY = "dorgesh-kaan-agility:last-way";
const CONSOLE = 22634;
const SWING_CABLE = 22572;
const JUTTING_WALL = 22552;
const TUNNEL = 22557;
const MARK_OF_GRACE = 11849;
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
  // The elite Lumbridge task comes with that line (1843 t5093).
  const lumbridge = require("../plugins/achievements/diaries/Data.AchievementDiaries").BY_KEY.get("lumbridge");
  assert.ok(require("../plugins/achievements/diaries/Progress.AchievementDiaries").doneTasks(f.p, lumbridge)
    .has("grapple-across-a-pylon-on-the-dorgesh-kaan-agili"));
  cross(f, PYLON, 2710, 5242);
  assert.deepEqual(tile(f.p), [2709, 5241, 3], "and back, as captured (t5139-5146)");
});

/** The Agility route towards the old generator, every obstacle clicked natively in order: [loc, x, y]. */
const AGILITY_OUT = [[CABLE, 2721, 5240], [SWING_CABLE, 2729, 5228], [LADDER, 2740, 5224], [SWING_CABLE, 2728, 5216],
  [JUTTING_WALL, 2721, 5214], [TUNNEL, 2721, 5206], [CABLE, 2720, 5204], [LADDER, 2717, 5192]];
/** And back towards Turgall. */
const AGILITY_BACK = [[LADDER, 2708, 5192], [CABLE, 2720, 5195], [TUNNEL, 2721, 5206], [JUTTING_WALL, 2721, 5214],
  [SWING_CABLE, 2728, 5215], [LADDER, 2740, 5215], [SWING_CABLE, 2729, 5229], [CABLE, 2721, 5231]];
/** The pylons, each clicked twice from its nearer end: towards the generator (reverse) or towards Turgall (as captured). */
const PYLONS_OUT = [[PYLON, 2710, 5242], [PYLON, 2704, 5224], [PYLON, 2703, 5212]];
const PYLONS_BACK = [[PYLON, 2703, 5212], [PYLON, 2704, 5224], [PYLON, 2710, 5242]];

function crossAll(f, way) {
  for (const [id, x, y] of way) cross(f, id, x, y);
}

function grappler(f) {
  for (const skill of ["STRENGTH", "RANGED"]) f.p.getSkillManager().setMaxLevels(core.Skill[skill], 70, false).setCurrentLevels(core.Skill[skill], 70, false);
  f.p.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(RUNE_CROSSBOW, 1));
  f.p.getEquipment().setItem(core.Equipment.AMMUNITION_SLOT, new core.Item(MITH_GRAPPLE, 10));
}

/** The spanner used natively on the old generator's Boiler or Console, from the floor beside it (fixture). */
function unscrew(f, id, x, y) {
  place(f, 2703, 5192, 2);
  const slot = f.p.getInventory().getItems().findIndex((item) => item?.getId() === SPANNER);
  f.messages.length = 0;
  UseItemPacketListener.itemOnObject(f.p, 149, id, SPANNER, slot, x, y);
  play(f, () => f.messages.length > 0, 10);
}

/** Hands the part in by Talk-to and returns his lines. */
function handIn(f, npc) {
  place(f, 2742, 5241, 2);
  talk(f.p, npc);
  return converse(f.p, ["Goodbye."]);
}

/** The marks of grace on the floor that belong to the player. */
const marksAt = (p) => ItemOnGroundManager.ownedBy(p.getUsername()).filter((g) => g.getItem().getId() === MARK_OF_GRACE)
  .map((g) => [g.getPosition().getX(), g.getPosition().getY(), g.getPosition().getZ()]);

test("Turgall names two real parts and hands over a spanner; one part per request, paid for the Agility route both ways, with a mark roll", (t) => {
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
  place(f, 2721, 5243, 3);
  crossAll(f, AGILITY_OUT);
  assert.deepEqual(tile(f.p), [2707, 5192, 3]);
  assert.deepEqual(f.p.getAttribute(LAST_WAY), { route: "agility", dir: "out" });
  unscrew(f, BOILER, 2702, 5190);
  assert.equal(f.p.getInventory().getAmount(POWERBOX), 1, "the spanner on the boiler gives the requested heavy part");
  unscrew(f, BOILER, 2702, 5190);
  assert.equal(f.p.getInventory().getAmount(POWERBOX), 1, "and only one per request");
  assert.deepEqual(f.messages, ["Nothing interesting happens."]);
  place(f, 2707, 5192, 3);
  crossAll(f, AGILITY_BACK);
  assert.deepEqual(tile(f.p), [2721, 5241, 3]);

  // Fixture: the mark's roll always lands (its chance is the course's; the cooldown is fresh).
  const control = PM.createApi("DorgeshKaanMarkControl");
  let forced = true;
  control.onCustomEvent("agility:mark-chance", (event) => { if (forced && event.player === f.p) event.chance = 1; });
  const tracked = [];
  control.onCustomEvent("loot-tracker:add", (event) => { if (event.player === f.p) tracked.push(event.source); });
  t.after(() => { forced = false; });
  const beforeDelivery = xp(f.p, "agility");
  const thanks = handIn(f, npc);
  assert.ok(thanks.includes("I've got the powerbox!"), thanks.join(" / "));
  assert.ok(thanks.includes("I got there and back by balancing on cables and things."));
  assert.equal(f.p.getInventory().getAmount(POWERBOX), 0, "he takes it");
  assert.equal(xp(f.p, "agility") - beforeDelivery, 2432, "both ways by Agility: 2 x 1,216 (Wiki)");
  assert.deepEqual(marksAt(f.p), [[2736, 5214, 3]], "a mark south of the eastern monkey bars (Wiki)");
  assert.equal(RegionManager.blocked(new Location(2736, 5214, 3), null), false, "on a walkable tile of the route");
  assert.deepEqual(tracked, [19], "in the loot tracker as Dorgesh-Kaan (enum 4976)");
  assert.equal(f.p.getAttribute(LAST_WAY), null);
});

test("crossing only the starting cable out and back pays nothing", (t) => {
  const npc = turgall();
  const f = actor(t, 2721, 5243, 3);
  f.p.setAttribute(REQUEST, { heavy: 0, delicate: 1, taken: true });
  f.p.getInventory().add(new core.Item(POWERBOX, 1), true);
  cross(f, CABLE, 2721, 5240);
  cross(f, CABLE, 2721, 5231);
  assert.deepEqual(tile(f.p), [2721, 5241, 3]);
  const before = xp(f.p, "agility");
  const thanks = handIn(f, npc);
  assert.ok(thanks.includes("I've got the powerbox!"), thanks.join(" / "));
  assert.equal(xp(f.p, "agility") - before, 0, "no whole way across: no bonus");
  assert.equal(xp(f.p, "ranged"), 0);
});

test("a powerbox carried back over the pylons pays nothing (Wiki: heavy parts only by the Agility route)", (t) => {
  const npc = turgall();
  const f = actor(t, 2719, 5241, 3);
  grappler(f);
  f.p.getInventory().add(new core.Item(SPANNER, 1), true);
  f.p.setAttribute(REQUEST, { heavy: 0, delicate: 1 });
  crossAll(f, PYLONS_OUT);
  assert.deepEqual(tile(f.p), [2704, 5211, 3]);
  unscrew(f, BOILER, 2702, 5190);
  assert.equal(f.p.getInventory().getAmount(POWERBOX), 1);
  place(f, 2704, 5211, 3);
  crossAll(f, PYLONS_BACK);
  assert.deepEqual(tile(f.p), [2719, 5241, 3]);
  const before = ["agility", "ranged"].map((skill) => xp(f.p, skill));
  const thanks = handIn(f, npc);
  assert.ok(thanks.includes("I've got the powerbox!"), thanks.join(" / "));
  assert.equal(f.p.getInventory().getAmount(POWERBOX), 0);
  assert.deepEqual(["agility", "ranged"].map((skill) => xp(f.p, skill)), before, "the wrong route back pays nothing (ours)");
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

test("a fuse from the console, by grapple both ways and used on him, pays 2 x 571 Ranged; the other part he asked for stays", (t) => {
  const npc = turgall();
  const f = actor(t, 2719, 5241, 3);
  grappler(f);
  f.p.getInventory().add(new core.Item(SPANNER, 1), true);
  f.p.getInventory().add(new core.Item(POWERBOX, 1), true); // carried from an earlier request (fixture)
  f.p.setAttribute(REQUEST, { heavy: 0, delicate: 1 }); // powerbox and fuse
  crossAll(f, PYLONS_OUT);
  unscrew(f, CONSOLE, 2701, 5191);
  assert.equal(f.p.getInventory().getAmount(FUSE), 1, "the spanner on the console gives the requested delicate part");
  place(f, 2704, 5211, 3);
  crossAll(f, PYLONS_BACK);
  const before = ["agility", "ranged"].map((skill) => xp(f.p, skill));
  place(f, 2742, 5241, 2);
  useOn(f.p, FUSE, npc);
  const lines = converse(f.p, ["Goodbye."]);
  assert.ok(lines.includes("I've got the fuse!"), lines.join(" / "));
  assert.ok(lines.includes("I got there and back by swinging across the cavern with a crossbow."));
  assert.equal(f.p.getInventory().getAmount(FUSE), 0);
  assert.equal(f.p.getInventory().getAmount(POWERBOX), 1, "the other part stays");
  assert.equal(xp(f.p, "ranged") - before[1], 1142, "Wiki: 1,142 Ranged both ways by grapple");
  assert.equal(xp(f.p, "agility") - before[0], 0);
});

const CAPACITOR = 10989, METER = 10987;
const BROKEN = { [POWERBOX]: 10994, [CAPACITOR]: 10990, [FUSE]: 10986, [METER]: 10988 };
const slots = (p) => p.getInventory().getItems().slice(0, 5).map((item) => (item && item.getId() > 0 ? item.getId() : null));
const carry = (f, ids) => { for (const id of ids) f.p.getInventory().add(new core.Item(id, 1), true); };

test("teleporting with parts breaks them (Wiki), each in its slot, and Turgall takes them and picks two new ones", (t) => {
  const npc = turgall();
  const f = actor(t, 2707, 5192, 3);
  carry(f, [SPANNER, POWERBOX, FUSE]);
  f.p.setAttribute(REQUEST, { heavy: 0, delicate: 2, taken: true });
  core.TeleportHandler.teleport(f.p, new Location(2742, 5241, 2), core.TeleportType.NORMAL, false);
  assert.deepEqual(slots(f.p).slice(0, 3), [SPANNER, POWERBOX, FUSE], "whole until the landing");
  play(f, () => tile(f.p)[0] === 2742, 10);
  assert.deepEqual(slots(f.p).slice(0, 3), [SPANNER, BROKEN[POWERBOX], BROKEN[FUSE]]);
  const lines = handIn(f, npc);
  assert.ok(lines.includes("Oh, look at those broken parts. Let me take them off you."), lines.join(" / "));
  assert.deepEqual(slots(f.p).slice(0, 3), [SPANNER, null, null]);
  assert.ok(!f.p.getAttribute(REQUEST).taken, "a new request");
});

test("the tunnel crushes delicate parts (Wiki: a narrow gap) and leaves heavy ones whole", (t) => {
  const f = actor(t, 2721, 5205, 3);
  carry(f, [CAPACITOR, FUSE, METER, POWERBOX]);
  cross(f, TUNNEL, 2721, 5206);
  assert.deepEqual(tile(f.p), [2721, 5209, 3]);
  assert.deepEqual(slots(f.p), [BROKEN[CAPACITOR], BROKEN[FUSE], BROKEN[METER], POWERBOX, null]);
});

test("a pylon can break the grapple, 1 time in 25 (Wiki)", (t) => {
  const f = actor(t, 2709, 5241, 3);
  grappler(f);
  MithGrapple.breakChance = 1;
  t.after(() => { MithGrapple.breakChance = 0; });
  cross(f, PYLON, 2710, 5242);
  assert.deepEqual(tile(f.p), [2719, 5241, 3]);
  assert.ok(f.messages.includes(MithGrapple.BROKEN));
});

test("a delivery's mark rolls at 2/3, the chance the Wiki's 10-14 marks an hour gives at a 156-second lap", () => {
  const course = require("../plugins/skills/agility/courses/DorgeshKaan.Agility.js");
  assert.equal(course.marks.chance, 2 / 3);
  // Agility.plugin.js's rule: after a mark, no roll until the clock minute is 3 past the mark's minute
  // (so 2-3 minutes). Laps every 156 s (the Wiki's lap), rolls from a seeded generator.
  let seed = 12345;
  const random = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  const lap = 156, hours = 2000;
  let marks = 0, nextMinute = 0;
  for (let t = lap; t <= hours * 3600; t += lap) {
    const minute = Math.floor(t / 60);
    if (minute < nextMinute || random() >= course.marks.chance) continue;
    marks++;
    nextMinute = minute + 3;
  }
  const perHour = marks / hours;
  assert.ok(perHour >= 10 && perHour <= 14, `${perHour.toFixed(1)} marks an hour`);
});
