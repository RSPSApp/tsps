// Run after `yarn build`: node --test tests/collection-log-packs.test.cjs
//
// Packs and pickpockets that hand over an item of the collection log fill its slot: the Volcanic Mine's ore pack
// (rsprox 227/910574 t7697), the Frozen cache, a pickpocketed blood shard (rsprox 234/3273 t9939) or enhanced crystal
// teleport seed (234/3273 t10510), and Mairin's Market. Real Players, the client's own packets and the loaded plugins.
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

const HOME = [3222, 3218];
const LINE = "New item added to your collection log";
const ORE_PACK = 27693, BROKEN_PICKAXE = 27695, DRAGON_PICKAXE = 11920;
const FROZEN_CACHE = 27622, ANCIENT_ICON = 27627, VENATOR_SHARD = 27614, ANCIENT_ESSENCE = 27616;
const BLOOD_SHARD = 24777, TELEPORT_SEED = 23959, MERFOLK_TRIDENT = 21649;
const DATA = require("../plugins/skills/data/pickpocketing.json");
const realRandom = Math.random;
let core, api, next = 5900;
let forcedLoot = null;

/** An NPC of one of `names` with a Pickpocket option. */
function npcOf(names) {
  const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
  for (let id = 0; id < 16000; id++) {
    const npc = CacheDefinitions.getNpc(id);
    if (names.includes(npc?.name) && npc.actions?.[2] === "Pickpocket") return id;
  }
  throw new Error(`no NPC to pickpocket: ${names[0]}`);
}

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(...HOME);
  PM.emitServerStartup({});
  api = PM.createApi("ClogPacksProbe");
  // The vyres and the elves of Prifddinas are behind quests.
  api.onCustomEvent("quest:is-complete", (request) => { request.complete = true; });
  api.onCustomEvent("thieving:loot", (event) => { if (forcedLoot) event.loot = forcedLoot; });
});
after(() => PM.emitServerShutdown({}));
afterEach(() => { Math.random = realRandom; });

function actor(t, { league = null } = {}) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername("clogpack" + p.getIndex());
  p.setRegistered(true);
  p.setAttribute("bot-skip-persistence", true);
  p.setAttribute("ironman:initial-setup-pending", false);
  if (league !== null) {
    p.setProfile("league");
    p.setAttribute("league:type", league);
  }
  p.setLocation(new core.Location(HOME[0], HOME[1], 0));
  p.needsPlacement = false;
  p.getSkillManager().setMaxLevel(core.Skill.THIEVING, 99);
  p.getSkillManager().setCurrentLevel(core.Skill.THIEVING, 99);
  const c = new ClientConnection(channel);
  c.player = p;
  const sent = [];
  const sender = p.getPacketSender();
  const at = () => core.World.getProcessCycle();
  for (const name of ["sendMessage", "sendTypedMessage"]) {
    const send = sender[name].bind(sender);
    t.mock.method(sender, name, (...args) => { sent.push([at(), String(name === "sendMessage" ? args[0] : args[1])]); return send(...args); });
  }
  const script = sender.sendInterfaceScript.bind(sender);
  t.mock.method(sender, "sendInterfaceScript", (id, args, ...rest) => { if (id === 3343 && args?.[0] === "Collection Log") sent.push([at(), "popup"]); return script(id, args, ...rest); });
  t.after(() => {
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    p.setRegistered(false);
    core.TaskManager.cancelTasks(p);
    core.TaskManager.cancelTasks(p.getIndex());
  });
  return { p, c, sent };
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

/** The inventory's Open on `itemId`, with every roll `roll`. */
async function open(f, itemId, roll) {
  f.p.getInventory().adds(itemId, 1);
  const slot = f.p.getInventory().getSlotForItemId(itemId);
  await f.c.dispatch([{ type: "inventory_action", itemId, slot, option: "Open", clickType: 1 }]);
  Math.random = () => roll;
  tick(f);
  Math.random = realRandom;
  tick(f);
}

const lines = (f) => f.sent.filter(([, text]) => text.startsWith(LINE));
const popups = (f) => f.sent.filter(([, text]) => text === "popup");

for (const [world, league, given] of [["main", null, BROKEN_PICKAXE], ["Raging Echoes", 5, DRAGON_PICKAXE], ["Demonic Pacts", 6, BROKEN_PICKAXE]]) {
  test(`an ore pack's pickaxe fills the broken pickaxe's slot (${world})`, async (t) => {
    const f = actor(t, { league });
    await open(f, ORE_PACK, 0);
    assert.equal(f.p.getInventory().getAmount(given), 1, "the pickaxe is given");
    assert.equal(Progress.obtained(f.p, BROKEN_PICKAXE), 1);
    assert.equal(Progress.obtained(f.p, DRAGON_PICKAXE), 0, "not the finished pickaxe's slot (Wiki: Dragon pickaxe (broken))");
    assert.deepEqual(lines(f).map(([, text]) => text), [`${LINE}: <col=ff0000>Dragon pickaxe (broken)</col>`]);
    assert.deepEqual(popups(f).map(([at]) => at), [lines(f)[0][0]], "the popup on the pack's own tick (227/910574 t7697)");
    assert.ok(f.sent.some(([, text]) => text === "You find something unexpected in the ore pack... it's a broken pickaxe!"));
  });
}

test("an ore pack without the pickaxe, or one that does not open, logs nothing", async (t) => {
  const f = actor(t);
  await open(f, ORE_PACK, 0.5);
  assert.equal(f.p.getInventory().contains(ORE_PACK), false, "opened");
  assert.equal(lines(f).length, 0);
  const full = actor(t);
  for (let i = 0; i < 27; i++) full.p.getInventory().add(new core.Item(1351, 1), false);
  await open(full, ORE_PACK, 0);
  assert.equal(full.p.getInventory().contains(ORE_PACK), true, "no room: it stays shut");
  assert.equal(Progress.obtained(full.p, BROKEN_PICKAXE), 0);
});

test("a Frozen cache's reward fills its slot, once for each cache", async (t) => {
  // The pre-roll of 500: 7 another cache, 2 the icon, 1 a Venator shard (docs/phantom-muspah.md).
  const { preRoll } = require("../plugins/bosses/phantommuspah/Common.PhantomMuspah").data.frozenCache;
  let below = 0;
  const rolls = new Map(preRoll.entries.map(({ item, weight }) => { const roll = (below + 0.5) / preRoll.outOf; below += weight; return [item, roll]; }));
  for (const [name, itemId] of [["FROZEN_CACHE", FROZEN_CACHE], ["ANCIENT_ICON", ANCIENT_ICON], ["VENATOR_SHARD", VENATOR_SHARD]]) {
    const f = actor(t);
    await open(f, FROZEN_CACHE, rolls.get(name));
    assert.equal(f.p.getInventory().getAmount(itemId), 1, name);
    assert.equal(Progress.obtained(f.p, itemId), 1, name);
    assert.equal(lines(f).length, 1, name);
    assert.equal(popups(f).length, 1, name);
  }
});

test("Raging Echoes' ancient sceptre from a Frozen cache fills the ancient icon's slot", async (t) => {
  const f = actor(t, { league: 5 });
  await open(f, FROZEN_CACHE, 7.5 / 500); // the icon's roll
  assert.equal(f.p.getInventory().contains(ANCIENT_ICON), false, "it comes finished");
  assert.equal(Progress.obtained(f.p, ANCIENT_ICON), 1);
  assert.deepEqual(lines(f).map(([, text]) => text), [`${LINE}: <col=ff0000>Ancient icon</col>`]);
});

test("a Frozen cache's ancient essence counts the whole stack", async (t) => {
  const f = actor(t);
  for (let i = 0; i < 60 && !f.p.getInventory().contains(ANCIENT_ESSENCE); i++) await open(f, FROZEN_CACHE, 0.03 + i * 0.016);
  const amount = f.p.getInventory().getAmount(ANCIENT_ESSENCE);
  assert.ok(amount > 1, `essence: ${amount}`);
  assert.equal(Progress.obtained(f.p, ANCIENT_ESSENCE), amount);
});

/** Picks one NPC's pocket with every roll 0 (a sure success), `loot` replacing what was rolled. */
async function pickpocket(t, f, npcId, loot = null) {
  const npc = PM.spawnNpc({ id: npcId, x: HOME[0] + 1, y: HOME[1], z: 0, wanderRadius: 0 }, "ClogPacksProbe");
  t.after(() => core.World.getNpcs().remove(npc));
  forcedLoot = loot;
  Math.random = () => 0;
  await f.c.dispatch([{ type: "npc_option", index: npc.getIndex(), clickType: 3 }]);
  tick(f, 5);
  Math.random = realRandom;
  forcedLoot = null;
}

// An elf's first roll is the crystal shard's, so the seed is handed to "thieving:loot" as a relic changes loot.
for (const [name, itemId, loot] of [
  ["blood shard", BLOOD_SHARD, null],
  ["enhanced crystal teleport seed", TELEPORT_SEED, [{ id: TELEPORT_SEED, amount: 1 }]],
]) {
  test(`a pickpocketed ${name} fills its slot on the loot's tick`, async (t) => {
    const f = actor(t);
    const target = DATA.targets.find(({ first }) => first?.some(({ id }) => id === itemId));
    await pickpocket(t, f, npcOf(target.npcs), loot);
    assert.equal(f.p.getInventory().getAmount(itemId), 1, "stolen");
    assert.equal(Progress.obtained(f.p, itemId), 1);
    const pick = f.sent.find(([, text]) => /^You pick .* pocket\.$/.test(text));
    // Every roll is 0, so Rocky comes too: his line is not this one, and his popup waits behind this one.
    const own = lines(f).filter(([, text]) => !text.includes("Rocky"));
    assert.deepEqual(own.map(([at]) => at), [pick[0]], "the line with the loot");
    assert.equal(popups(f)[0][0], pick[0], "and the popup (rsprox 234/3273 t9939, t10510)");
  });
}

test("a relic's noted loot still fills the slot of the item", async (t) => {
  const f = actor(t);
  const noted = core.ItemDefinition.forId(BLOOD_SHARD).getNoteId();
  assert.ok(noted > 0 && noted !== BLOOD_SHARD, `note: ${noted}`);
  await pickpocket(t, f, npcOf(["Anaire"]), [{ id: noted, amount: 2 }]);
  assert.equal(Progress.obtained(f.p, BLOOD_SHARD), 2);
});

test("Mairin's Market credits the merfolk trident, which nothing else gives", (t) => {
  const f = actor(t);
  PM.emitCustomEvent("shop:purchase", { player: f.p, shopName: "Mairin's Market", itemId: MERFOLK_TRIDENT, amount: 1, originalStock: true });
  assert.equal(Progress.obtained(f.p, MERFOLK_TRIDENT), 1);
});
