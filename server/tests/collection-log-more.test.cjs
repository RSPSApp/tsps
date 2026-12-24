// Run after `yarn build`: node --test tests/collection-log-more.test.cjs
//
// Rewards that hand over an item of the collection log fill its slot, once each: the raids' capes (Sinhaza shrouds:
// rsprox 231/410 t877; Icthlarin's shrouds; Xeric's capes), a port task's shark paint (rsprox 242/912183 t1742,
// 242/900167 t8538, 243/922355 t1558), the big fish, the golden tench, a sacred eel's scales, impling jars and bounty
// crates. The golem's chisel, Camdozaal and the Thieving chests are tested with their own files' helpers.
// Real Players and the loaded plugins.
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, afterEach, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const Progress = require("../plugins/achievements/collectionlog/Progress.CollectionLog");

const HOME = [3222, 3218], TOA_LOBBY = [3359, 9110], MOLCH = [1367, 3631];
const LINE = "New item added to your collection log";
const realRandom = Math.random;
let core, I, next = 5800;
let onGather = null;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  core.RegionManager.init();
  for (const at of [HOME, TOA_LOBBY, MOLCH]) core.RegionManager.loadMapFiles(...at);
  PM.emitServerStartup({});
  PM.createApi("ClogMoreProbe").onCustomEvent("storage:gather", (request) => onGather?.(request));
});
after(() => PM.emitServerShutdown({}));
afterEach(() => { Math.random = realRandom; onGather = null; });

function actor(t, at = HOME) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername("clogmore" + p.getIndex());
  p.setRegistered(true);
  p.setAttribute("bot-skip-persistence", true);
  p.setAttribute("ironman:initial-setup-pending", false);
  p.setLocation(new core.Location(at[0], at[1], 0));
  p.needsPlacement = false;
  for (const skill of [core.Skill.HITPOINTS, core.Skill.FISHING, core.Skill.HUNTER, core.Skill.COOKING]) {
    p.getSkillManager().setMaxLevel(skill, 99);
    p.getSkillManager().setCurrentLevel(skill, 99);
  }
  const c = new ClientConnection(channel);
  c.player = p;
  const sent = [];
  const sender = p.getPacketSender();
  for (const name of ["sendMessage", "sendTypedMessage"]) {
    const send = sender[name].bind(sender);
    t.mock.method(sender, name, (...args) => { sent.push(String(name === "sendMessage" ? args[0] : args[1])); return send(...args); });
  }
  t.after(() => {
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    p.setRegistered(false);
    core.TaskManager.cancelTasks(p);
    core.TaskManager.cancelTasks(p.getIndex());
  });
  return { p, c, inv: p.getInventory(), lines: () => sent.filter((text) => text.startsWith(LINE)) };
}

function tick(f, count = 1) {
  for (let i = 0; i < count; i++) {
    core.World.processCycle++;
    core.TaskManager.process();
    f.c.processTurnPackets();
    core.TaskManager.processWalkTo(f.p.getIndex());
    f.p.getMovementQueue().process();
  }
}
const fill = (f, free = 0) => { while (f.inv.getFreeSlots() > free) f.inv.adds(I.BRONZE_DAGGER, 1); };

/** The Stranger's dialogue: the tier picked, then "hands you a cape". */
function takeSinhaza(f, tier) {
  const pages = [{ page: "Mysterious Stranger" }];
  PM.emitCustomEvent("npc-dialogue:choice", { player: f.p, option: `Take Sinhaza shroud tier ${tier}.`, pages });
  PM.emitCustomEvent("npc-dialogue:action", { player: f.p, text: "The Mysterious Stranger hands you a cape.", pages });
}

test("a Sinhaza shroud fills its tier's slot, once however often it is claimed", (t) => {
  const f = actor(t);
  f.p.setAttribute("tob:completions", 500);
  takeSinhaza(f, 3);
  assert.equal(Progress.obtained(f.p, 22498), 0, "a tier not earned is not given or logged");
  takeSinhaza(f, 2);
  assert.equal(f.inv.getAmount(22496), 1);
  assert.equal(Progress.obtained(f.p, 22496), 1);
  assert.equal(Progress.obtained(f.p, 22494), 0, "only the tier taken");
  takeSinhaza(f, 2);
  assert.equal(f.inv.getAmount(22496), 2, "a second one is given");
  assert.equal(Progress.obtained(f.p, 22496), 1, "and counts no more");
  assert.equal(f.lines().length, 1);
  fill(f);
  takeSinhaza(f, 1);
  assert.equal(Progress.obtained(f.p, 22494), 0, "no room, no cape, no slot");
});

test("Icthlarin's shroud fills its slot from the lobby's chest, once", async (t) => {
  const chest = [...core.MapObjects.mapObjects.values()].flat().find((o) => o.getId() === 46080);
  assert.ok(chest, "the map places the chest");
  const at = chest.getLocation();
  const f = actor(t, [at.getX(), at.getY() - 1]);
  for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0], [0, 2], [2, 0]]) {
    const tile = new core.Location(at.getX() + dx, at.getY() + dy, 0);
    if (core.RegionManager.blocked(tile, null)) continue;
    f.p.setLocation(tile);
    break;
  }
  f.p.setAttribute("toa:completions", { normal: 100 });
  const shroud = 27257; // tier 1
  const search = async () => {
    await f.c.dispatch([{ type: "object_option", id: 46080, x: at.getX(), y: at.getY(), clickType: 1 }]);
    tick(f, 6);
  };
  await search();
  assert.equal(f.inv.getAmount(shroud), 1, "the chest gives the first tier");
  assert.equal(Progress.obtained(f.p, shroud), 1);
  await search();
  assert.equal(f.inv.getAmount(shroud), 2);
  assert.equal(Progress.obtained(f.p, shroud), 1);
  assert.equal(f.lines().length, 1);
});

test("a Xeric's cape from Captain Rimor fills its slot; a lost one's replacement counts no more", (t) => {
  const f = actor(t);
  const Rewards = require("../plugins/minigames/cox/Rewards.ChambersOfXeric");
  f.p.setAttribute("cox:challenge-kills", 100);
  Rewards.claimCape({ player: f.p });
  assert.equal(Progress.obtained(f.p, 22388), 1);
  Rewards.claimCape({ player: f.p });
  assert.equal(f.inv.getAmount(22388), 1, "one at a time");
  f.inv.deleteNumber(22388, 1);
  Rewards.claimCape({ player: f.p });
  assert.equal(f.inv.getAmount(22388), 1);
  assert.equal(Progress.obtained(f.p, 22388), 1);
  assert.equal(f.lines().length, 1);
});

/** Claim-rewards on a port master beside the player. */
function claimAtPortMaster(f) {
  const { CacheDefinitions } = core;
  let id = 0;
  while (CacheDefinitions.getNpc(id)?.name !== "Port master" || !CacheDefinitions.getNpc(id).actions?.includes("Claim-rewards")) {
    if (++id > 20000) throw new Error("no port master");
  }
  const npc = core.NPC.create(id, f.p.getLocation().clone());
  const at = npc.getLocation();
  PM.emitNpcInteraction({ player: f.p, npc, npcId: id, npcIndex: npc.getIndex(), clickType: [...CacheDefinitions.getNpc(id).actions].indexOf("Claim-rewards") + 1,
    location: { x: at.getX(), y: at.getY(), z: 0 }, handled: false });
}

test("a port task's shark paint fills its slot as it is won, not again when it is claimed", (t) => {
  const common = require("../plugins/skills/sailing/porttasks/Common.PortTasks");
  const ledger = require("../plugins/skills/sailing/porttasks/Ledger.PortTasks");
  const paint = ledger.SHARK_PAINT;
  const task = common.taskById(20);
  const f = actor(t);
  const finish = ({ p }, roll) => {
    common.setSlots(p, [{ id: task.id, taken: 0, delivered: task.amount }]);
    ledger.complete(p, 0, task, () => roll);
  };
  finish(f, 0.5);
  assert.equal(Progress.obtained(f.p, paint), 0, "no paint won");
  finish(f, 0);
  assert.equal(f.inv.getAmount(paint), 1);
  assert.equal(Progress.obtained(f.p, paint), 1);

  const full = actor(t);
  fill(full);
  finish(full, 0);
  assert.equal(full.inv.getAmount(paint), 0);
  assert.ok(full.p.getAttribute(common.UNCLAIMED_ATTRIBUTE).includes(paint), "it waits at the port master");
  assert.equal(Progress.obtained(full.p, paint), 1);
  full.inv.deleteNumber(I.BRONZE_DAGGER, 5);
  claimAtPortMaster(full);
  assert.equal(full.inv.getAmount(paint), 1, "claimed");
  assert.equal(Progress.obtained(full.p, paint), 1);
  assert.equal(full.lines().length, 1);
});

test("a finished bounty's shark paint fills its slot", (t) => {
  const common = require("../plugins/skills/sailing/porttasks/Common.PortTasks");
  const bounty = require("../plugins/skills/sailing/porttasks/Bounty.PortTasks");
  const ledger = require("../plugins/skills/sailing/porttasks/Ledger.PortTasks");
  const f = actor(t);
  const task = common.DATA.tasks.find((row) => bounty.bountyOf(row)?.creature === 15210);
  const { part, amount } = bounty.bountyOf(task);
  common.setSlots(f.p, [{ id: task.id, taken: 0, delivered: 0 }]);
  f.inv.adds(part, amount);
  PM.emitCustomEvent("port-tasks:bounty-accepted", { player: f.p, task, index: 0 });
  const event = { player: f.p };
  bounty.claim(event, () => 0);
  assert.equal(event.handedIn, true);
  assert.equal(f.inv.getAmount(ledger.SHARK_PAINT), 1);
  assert.equal(Progress.obtained(f.p, ledger.SHARK_PAINT), 1);
});

test("a big fish fills its slot, also one a bank or container took; a Stranglewood chromium ingot does not", (t) => {
  const { giveCatch } = require("../plugins/skills/Fishing.plugin");
  const f = actor(t);
  for (const id of [I.BIG_BASS, I.BIG_SWORDFISH, I.BIG_SHARK]) {
    giveCatch(f.p, id, 1);
    assert.equal(Progress.obtained(f.p, id), 1);
  }
  onGather = (request) => { request.stored = request.amount; };
  giveCatch(f.p, I.BIG_SHARK, 1);
  assert.equal(f.inv.getAmount(I.BIG_SHARK), 1, "the container took the second");
  assert.equal(Progress.obtained(f.p, I.BIG_SHARK), 2);
  onGather = null;
  giveCatch(f.p, I.CHROMIUM_INGOT, 1);
  assert.equal(f.inv.getAmount(I.CHROMIUM_INGOT), 1);
  assert.equal(Progress.obtained(f.p, I.CHROMIUM_INGOT), 0, "Wiki: Chromium ingot");
  fill(f);
  giveCatch(f.p, I.BIG_BASS, 1);
  assert.equal(Progress.obtained(f.p, I.BIG_BASS), 1, "a catch with no room is not the player's");
  assert.equal(f.lines().length, 3);
});

for (const full of [false, true]) {
  test(`a golden tench fills its slot (${full ? "dropped, the inventory full" : "in the inventory"})`, (t) => {
    const C = require("../plugins/skills/hunter/Context.Hunter");
    const Aerial = require("../plugins/skills/hunter/Aerial.Hunter");
    const f = actor(t, MOLCH);
    Aerial.borrow({ player: f.p });
    f.inv.adds(I.FISH_OFFCUTS, 10);
    if (full) fill(f);
    const at = new core.Location(MOLCH[0] + 2, MOLCH[1], 0);
    // 0 rolls the tench (1/20,000) and every other chance too.
    Math.random = () => 0;
    Aerial.fish({ player: f.p, npc: { getLocation: () => at, getPrivateArea: () => null }, npcId: core.NpcIdentifiers.FISHING_SPOT_12 });
    C.H.tick++;
    C.processActions();
    Math.random = realRandom;
    assert.equal(f.inv.getAmount(I.GOLDEN_TENCH), full ? 0 : 1);
    assert.equal(Progress.obtained(f.p, I.GOLDEN_TENCH), 1);
    assert.equal(f.lines().filter((text) => text.includes("Golden tench")).length, 1); // the roll gives the pet too
    Aerial.cleanup({ player: f.p });
  });
}

test("a dissected sacred eel's scales fill the Zulrah's scales slot", async (t) => {
  const f = actor(t);
  f.inv.adds(I.KNIFE, 1);
  f.inv.adds(I.SACRED_EEL, 1);
  Math.random = () => 0;
  require("../dist/net/packet/impl/UseItemPacketListener").UseItemPacketListener.itemOnItem(f.p, f.inv.getSlotForItemId(I.KNIFE), f.inv.getSlotForItemId(I.SACRED_EEL));
  const scales = f.inv.getAmount(I.ZULRAHS_SCALES);
  assert.equal(scales, 6, "level 99 gives at least 6");
  assert.equal(Progress.obtained(f.p, I.ZULRAHS_SCALES), scales);
});

test("a crystal impling jar's elven signet fills its slot when the jar is looted", (t) => {
  const { loot } = require("../plugins/skills/hunter/Catching.Hunter");
  const f = actor(t);
  f.inv.adds(I.CRYSTAL_IMPLING_JAR, 1);
  fill(f);
  Math.random = () => 0; // the signet's 1 in 128, and the rest
  loot({ player: f.p, itemId: I.CRYSTAL_IMPLING_JAR });
  assert.equal(f.inv.getAmount(I.ELVEN_SIGNET), 0, "no room: the loot waits in the jar");
  assert.equal(Progress.obtained(f.p, I.ELVEN_SIGNET), 0);
  f.inv.deleteNumber(I.BRONZE_DAGGER, 10);
  loot({ player: f.p, itemId: I.CRYSTAL_IMPLING_JAR });
  assert.equal(f.inv.getAmount(I.ELVEN_SIGNET), 1);
  assert.equal(Progress.obtained(f.p, I.ELVEN_SIGNET), 1);
});

test("a bounty crate's ancient artefact fills its slot", async (t) => {
  const crate = Object.keys(I).map((key) => I[key]).find((id) => typeof id === "number" && core.ItemDefinition.forId(id)?.getName?.() === "Bounty crate (tier 1)");
  const f = actor(t);
  const open = async (roll) => {
    f.inv.adds(crate, 1);
    await f.c.dispatch([{ type: "inventory_action", itemId: crate, slot: f.inv.getSlotForItemId(crate), option: "Open", clickType: 1 }]);
    Math.random = () => roll;
    tick(f);
    Math.random = realRandom;
    tick(f);
    assert.equal(f.inv.contains(crate), false, "opened");
  };
  await open(0.5);
  assert.equal(f.lines().length, 0, "no artefact, no line");
  await open(0);
  assert.equal(f.inv.getAmount(I.ANCIENT_EMBLEM), 1);
  assert.equal(Progress.obtained(f.p, I.ANCIENT_EMBLEM), 1);
  assert.equal(f.lines().length, 1);
});
