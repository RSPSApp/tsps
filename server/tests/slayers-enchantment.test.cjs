// From server/: node --test tests/slayers-enchantment.test.cjs (after yarn build).
//
// Krystilia's Slayer's enchantment (docs/slayer.md, Keys). A whole world: every plugin loaded, a real player and
// World.process ticks, hits through the engine's own queue, the monster's own death and loot.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { after, before, test } = require("node:test");
require("./helpers/isolated-plugin-runtime.cjs")("slayers-enchantment");
require("../dist/Server").Server.installProductionPathResolver();
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { AreaManager } = require("../dist/game/model/areas/AreaManager");
const { CombatFactory } = require("../dist/game/content/combat/CombatFactory");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
const Data = require("../plugins/skills/slayer/Data.Slayer");

const KONAR = 8, KRYSTILIA = 7, VANNAKA = 3;
const BANDIT = 6605, ENT = 6594, GRIZZLY_BEAR = 2838, CALLISTO = 6609, REVENANT_IMP = 7881, SCURRIUS = 7221;
const ENCHANTMENT = 21257, LARRANS_KEY = 23490, BRIMSTONE_KEY = 23083, BONES = 526;
const LOOT_TRACKER_SCRIPT = 7192;
/** The Bandit Camp in the Wilderness, and open ground outside it. */
const WILDERNESS = [3035, 3703], OUTSIDE = [3222, 3300];

let core, api;
const landed = [];
/** Every kill's loot as its listeners hear it, and what the players' loot trackers are told: [npcId, kill, itemId, amount]. */
const rolls = [];
const tracked = [];
const died = new Set();
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  new NpcDefinitionLoader().load();
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  PM.emitServerStartup({});
  api = PM.createApi("SlayersEnchantmentTest");
  api.onCustomEvent("npc-drops:landing", ({ player, drops }) => {
    for (const { itemId, amount } of drops) landed.push({ player, itemId, amount });
  });
  api.onCustomEvent("npc-drops:roll", ({ npc, player, drops }) => rolls.push({ npc, player, items: drops.map(({ itemId }) => itemId) }));
  api.onNpcDeath(({ npc }) => died.add(npc));
  for (const at of [WILDERNESS, OUTSIDE]) core.RegionManager.loadMapFiles(at[0], at[1], true);
});
after(() => PM.emitServerShutdown({}));

function slayer(t, at, task, master) {
  const transport = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(transport));
  player.setUsername(`enchant${slayer.count = (slayer.count ?? 0) + 1}`);
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(new core.Location(...at));
  assert.ok(core.World.getPlayers().add(player), "in the world");
  player.needsPlacement = false;
  player.setRegistered(true);
  player.setArea(AreaManager.get(player.getLocation()));
  PM.emitPlayerLogin({ player, username: player.getUsername() });
  for (const skill of ["HITPOINTS", "SLAYER", "ATTACK", "STRENGTH", "DEFENCE"]) {
    player.getSkillManager().setMaxLevels(core.Skill[skill], 99, false).setCurrentLevel(core.Skill[skill], 99, false);
  }
  player.setAutoRetaliate(false);
  const sender = player.getPacketSender(), script = sender.sendClientScript;
  sender.sendClientScript = (id, ...args) => {
    if (id === LOOT_TRACKER_SCRIPT) tracked.push(args);
    return script.call(sender, id, ...args);
  };
  if (task) {
    const id = [...Data.get().taskById.values()].find((entry) => entry.displayName === task).id;
    for (const [name, value] of [["slayer_target", id], ["slayer_count", 50], ["slayer_count_original", 50]]) {
      player.getPacketSender().sendConfig(CacheDefinitions.getVarpId(name), value);
    }
    player.getPacketSender().sendVarbit(CacheDefinitions.getVarbitId("slayer_master"), master);
  }
  t.after(() => {
    core.TaskManager.cancelTasks(player.getIndex());
    core.World.getPlayers().remove(player);
    player.setRegistered(false);
    player.getCombat().forgetFights();
  });
  return player;
}

/** Kills an `id` beside the player while every roll comes up `roll`; how many of each item it left them. */
function kill(t, player, id, roll) {
  const at = player.getLocation();
  const npc = api.spawnNpc({ id, x: at.getX() + 1, y: at.getY(), z: 0, wanderRadius: 0 });
  npc.__skipDefaultRespawn = true;
  npc.setFlag("combat:no-regen");
  const tick = () => { player.setHitpoints(99); core.World.process(); };
  tick();
  const before = landed.length;
  CombatFactory.addPendingHit(new core.PendingHit(player, npc, CombatFactory.getMethod(player), { delay: 0, damage: npc.getHitpoints(), rollAccuracy: false }));
  const random = t.mock.method(Math, "random", () => roll);
  // An ent's body stays as a trunk, so wait for the death itself, and a few ticks for whatever comes with it.
  for (let i = 0; i < 30 && !died.has(npc); i++) tick();
  for (let i = 0; i < 5; i++) tick();
  random.mock.restore();
  assert.ok(died.has(npc), "dead");
  const count = (itemId) => landed.slice(before).filter((drop) => drop.player === player && drop.itemId === itemId)
    .reduce((sum, { amount }) => sum + amount, 0);
  assert.ok(count(BONES) > 0 || [ENT, CALLISTO, REVENANT_IMP, SCURRIUS].includes(id), "its own loot came too");
  return { enchantments: count(ENCHANTMENT), keys: count(LARRANS_KEY) };
}

/** What the last kill's loot tracker lines name, once it is sure that they are all one kill's. */
function toldToTracker(before) {
  const lines = tracked.slice(before);
  assert.equal(new Set(lines.map(([, key]) => key)).size, 1, "one kill");
  return lines.map(([, , itemId]) => itemId);
}

const LUCKY = 0, UNLUCKY = 0.9999;

test("a kill on Krystilia's task in the Wilderness may leave a Slayer's enchantment, as it may a Larran's key", (t) => {
  const player = slayer(t, WILDERNESS, "Bears", KRYSTILIA);
  assert.deepEqual(kill(t, player, GRIZZLY_BEAR, LUCKY), { enchantments: 1, keys: 1 });
  assert.deepEqual(kill(t, player, GRIZZLY_BEAR, UNLUCKY), { enchantments: 0, keys: 0 });
});

test("no enchantment from another master's task, off task, or outside the Wilderness", (t) => {
  for (const [why, at, task, master] of [
    ["Vannaka's task", WILDERNESS, "Bears", VANNAKA],
    ["no task", WILDERNESS, null, 0],
    ["another monster's task", WILDERNESS, "Bandits", KRYSTILIA],
    ["outside the Wilderness", OUTSIDE, "Bears", KRYSTILIA],
  ]) {
    assert.deepEqual(kill(t, slayer(t, at, task, master), GRIZZLY_BEAR, LUCKY), { enchantments: 0, keys: 0 }, why);
  }
});

test("the level 130 bandit, whose table gave one to anybody, and the ent: one on the task, none off it", (t) => {
  assert.equal(kill(t, slayer(t, WILDERNESS, "Bandits", KRYSTILIA), BANDIT, LUCKY).enchantments, 1);
  assert.equal(kill(t, slayer(t, WILDERNESS, null, 0), BANDIT, LUCKY).enchantments, 0);
  assert.equal(kill(t, slayer(t, WILDERNESS, "Ents", KRYSTILIA), ENT, LUCKY).enchantments, 1);
  assert.equal(kill(t, slayer(t, WILDERNESS, null, 0), ENT, LUCKY).enchantments, 0);
});

// Live: a brimstone key in rsprox 2960 t1149 (main game); Larran's key and the enchantment in rsprox.com (rev 241, Deadman
// worlds) 387b0757f46c45e29ae209dbb689dc90 t4567 and c16ac862f61549bda93b1ec202095cef t4956.
test("a key and an enchantment are part of the kill's own loot, first in it and told to the loot tracker once", (t) => {
  const player = slayer(t, WILDERNESS, "Bears", KRYSTILIA);
  const [rolled, told] = [rolls.length, tracked.length];
  kill(t, player, GRIZZLY_BEAR, LUCKY);
  assert.equal(rolls.length, rolled + 1, "one roll: one kill for whatever counts them");
  const { items } = rolls.at(-1);
  assert.deepEqual(items.slice(0, 2), [LARRANS_KEY, ENCHANTMENT]);
  const lines = toldToTracker(told);
  assert.deepEqual(lines.slice(0, 2), [LARRANS_KEY, ENCHANTMENT]);
  assert.equal(lines.length, items.length);
  assert.ok(lines.includes(BONES));
});

test("a brimstone key too, with its \"Untradeable drop\" line in the chat", async (t) => {
  const player = slayer(t, OUTSIDE, "Bears", KONAR);
  for (const name of ["option_lootnotification_on", "option_lootnotification_untradeables"]) {
    player.getPacketSender().sendVarbit(CacheDefinitions.getVarbitId(name), 1);
  }
  const said = t.mock.method(player, "sendMessage");
  const told = tracked.length;
  kill(t, player, GRIZZLY_BEAR, LUCKY);
  assert.equal(toldToTracker(told)[0], BRIMSTONE_KEY);
  await null; // ValueWarnings reads the roll once its other listeners have
  assert.equal(said.mock.calls.filter(({ arguments: [line] }) => line === "<col=ef1020>Untradeable drop: Brimstone key</col>").length, 1);
});

test("so they are in the loot of a Wilderness boss and of a revenant, which their own plugins roll", (t) => {
  for (const [name, task, id] of [["Callisto", "Bears", CALLISTO], ["a revenant imp", "Revenants", REVENANT_IMP]]) {
    const player = slayer(t, WILDERNESS, task, KRYSTILIA);
    const told = tracked.length;
    assert.deepEqual(kill(t, player, id, LUCKY), { enchantments: 1, keys: 1 }, name);
    const lines = toldToTracker(told);
    assert.ok(lines.includes(LARRANS_KEY) && lines.includes(ENCHANTMENT) && lines.length > 2, `${name}: ${lines}`);
  }
});

test("Scurrius' loot in his public lair, rolled anew for whoever dealt the most damage, keeps a key", (t) => {
  // Raging Echoes' Slayer Master relic: any Slayer monster may leave a Brimstone key.
  const player = slayer(t, OUTSIDE, null, 0);
  const own = PM.createApi("SlayersEnchantmentRelic");
  own.onCustomEvent("slayer:always-on-task", (request) => { if (request.player === player) request.onTask = true; });
  own.onCustomEvent("slayer:keys-anywhere", (request) => { if (request.player === player) request.masters.push(KONAR); });
  const told = tracked.length;
  kill(t, player, SCURRIUS, LUCKY);
  const lines = toldToTracker(told);
  assert.equal(lines.filter((itemId) => itemId === BRIMSTONE_KEY).length, 1, String(lines));
  assert.ok(lines.length > 1, "with his own loot");
});
