// From server/: node --test tests/slayers-enchantment.test.cjs (after yarn build).
//
// Krystilia's Slayer's enchantment (docs/slayer.md, Keys). A whole world: every plugin loaded, a real player and
// World.process ticks, hits through the engine's own queue, the monster's own death and loot.
process.env.DISABLE_PLAYER_BOTS = "1";
require("./helpers/with-hub-plugins.cjs")("interface/LootTracker");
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
const Araxxor = require("../plugins/bosses/araxxor/Area.Araxxor");
const { CORPSE_ID, ATTR_DESTROY_NO_PROMPT } = require("../plugins/bosses/araxxor/Shared.Araxxor");
const { CombatFactory } = require("../dist/game/content/combat/CombatFactory");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
const Data = require("../plugins/skills/slayer/Data.Slayer");

const KONAR = 8, KRYSTILIA = 7, VANNAKA = 3;
const BANDIT = 6605, ENT = 6594, GRIZZLY_BEAR = 2838, CALLISTO = 6609, REVENANT_IMP = 7881, SCURRIUS = 7221;
const LOAR_SHADE = 1277, UNDEAD_LUMBERJACK = 5648, FERAL_VAMPYRE = 3137;
const ENCHANTMENT = 21257, LARRANS_KEY = 23490, BRIMSTONE_KEY = 23083, BONES = 526;
const LOOT_TRACKER_SCRIPT = 7192;
/** The Bandit Camp in the Wilderness, and open ground outside it. */
const WILDERNESS = [3035, 3703], OUTSIDE = [3222, 3300], CALLISTOS_DEN = [3358, 10330], ARAXXORS_LAIR = [3633, 9815];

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
  for (const at of [WILDERNESS, OUTSIDE, CALLISTOS_DEN, ARAXXORS_LAIR]) core.RegionManager.loadMapFiles(at[0], at[1], true);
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

function spawnBeside(player, id) {
  const at = player.getLocation();
  const npc = api.spawnNpc({ id, x: at.getX() + 1, y: at.getY(), z: 0, wanderRadius: 0 });
  npc.__skipDefaultRespawn = true;
  return npc;
}

/** Kills `npc` (or a new one of that id beside the player) while every roll comes up `roll`; how many of each item it left them. */
function kill(t, player, target, roll) {
  const npc = typeof target === "number" ? spawnBeside(player, target) : target;
  const id = npc.getId();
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
  assert.ok(count(BONES) > 0 || ![BANDIT, GRIZZLY_BEAR].includes(id), "its own loot came too");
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

test("an ent on the task leaves no Larran's key, alone among the enchantment's monsters", (t) => {
  // Wiki (Ent): "they do not drop looting bags or Larran's keys".
  assert.deepEqual(kill(t, slayer(t, WILDERNESS, "Ents", KRYSTILIA), ENT, LUCKY), { enchantments: 1, keys: 0 });
  assert.deepEqual(kill(t, slayer(t, WILDERNESS, "Bandits", KRYSTILIA), BANDIT, LUCKY), { enchantments: 1, keys: 1 });
});

// Live: a brimstone key in rsprox 2960 t1149, the enchantment in 1545 t6262 (main game); both items in rsprox.com (rev 241, Deadman
// worlds) 387b0757f46c45e29ae209dbb689dc90 t4567 and c16ac862f61549bda93b1ec202095cef t4956.
test("a key and an enchantment are part of the kill's own loot, before and after the bones, told to the loot tracker once", (t) => {
  const player = slayer(t, WILDERNESS, "Bears", KRYSTILIA);
  const [rolled, told] = [rolls.length, tracked.length];
  kill(t, player, GRIZZLY_BEAR, LUCKY);
  assert.equal(rolls.length, rolled + 1, "one roll: one kill for whatever counts them");
  const { items } = rolls.at(-1);
  assert.deepEqual(items.slice(0, 3), [LARRANS_KEY, BONES, ENCHANTMENT]);
  const lines = toldToTracker(told);
  assert.deepEqual(lines.slice(0, 3), items.slice(0, 3));
  assert.equal(lines.length, items.length);
});

/** Turns the player's loot messages on; what they are told from here on. */
function lootMessages(t, player) {
  for (const name of ["option_lootnotification_on", "option_lootnotification_untradeables"]) {
    player.getPacketSender().sendVarbit(CacheDefinitions.getVarbitId(name), 1);
  }
  const said = t.mock.method(player, "sendMessage");
  return () => said.mock.calls.map(({ arguments: [line] }) => String(line).replace(/<[^>]*>/g, ""));
}

test("a brimstone key too, with its \"Untradeable drop\" line in the chat", async (t) => {
  const player = slayer(t, OUTSIDE, "Bears", KONAR);
  const said = lootMessages(t, player);
  const told = tracked.length;
  kill(t, player, GRIZZLY_BEAR, LUCKY);
  assert.equal(toldToTracker(told)[0], BRIMSTONE_KEY);
  await null; // ValueWarnings reads the roll once its other listeners have
  assert.equal(said().filter((line) => line === "Untradeable drop: Brimstone key").length, 1);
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

// Live: rsprox 3395 t539, a revenant dragon.
test("a revenant's key has its \"Valuable drop\" line, once", (t) => {
  const player = slayer(t, WILDERNESS, "Revenants", KRYSTILIA);
  const said = lootMessages(t, player);
  kill(t, player, REVENANT_IMP, LUCKY);
  assert.equal(said().filter((line) => /^Valuable drop: Larran's key \([\d,]+ coins\)$/.test(line)).length, 1);
});

// Live: rsprox 829 t2901 (Artio) and 3376 t2796 (Venenatis) tell the key to its owner alone.
test("the others in a Wilderness boss's lair hear of its own loot, not of the killer's key or enchantment", (t) => {
  const player = slayer(t, WILDERNESS, "Bears", KRYSTILIA);
  const other = slayer(t, WILDERNESS, null, 0);
  for (const each of [player, other]) each.moveTo(new core.Location(...CALLISTOS_DEN)); // a login in there ends outside
  core.World.process();
  const heard = [player, other].map((each) => lootMessages(t, each));
  assert.deepEqual(kill(t, player, CALLISTO, LUCKY), { enchantments: 1, keys: 1 });
  for (const said of heard) {
    const announced = said().filter((line) => line.includes(" received a drop: "));
    assert.ok(announced.some((line) => line.endsWith("(Callisto)")), "his own loot");
    assert.deepEqual(announced.filter((line) => /Larran's key|Slayer's enchantment/.test(line)), []);
  }
});

/** Raging Echoes' Slayer Master relic: any Slayer monster may leave this player a Brimstone key. */
function slayerMasterRelic(player) {
  const own = PM.createApi(`SlayersEnchantmentRelic${player.getUsername()}`);
  own.onCustomEvent("slayer:always-on-task", (request) => { if (request.player === player) request.onTask = true; });
  own.onCustomEvent("slayer:keys-anywhere", (request) => { if (request.player === player) request.masters.push(KONAR); });
}

test("Scurrius' loot in his public lair, rolled anew for whoever dealt the most damage, keeps a key", (t) => {
  const player = slayer(t, OUTSIDE, null, 0);
  slayerMasterRelic(player);
  const told = tracked.length;
  kill(t, player, SCURRIUS, LUCKY);
  const lines = toldToTracker(told);
  assert.equal(lines.filter((itemId) => itemId === BRIMSTONE_KEY).length, 1, String(lines));
  assert.ok(lines.length > 1, "with his own loot");
});

test("so do a shade's remains, an undead lumberjack's plank and a feral vampyre's dust", (t) => {
  const player = slayer(t, OUTSIDE, null, 0);
  slayerMasterRelic(player);
  for (const [name, id, own] of [["a Loar shade", LOAR_SHADE, 3396], ["a lumberjack", UNDEAD_LUMBERJACK, 960], ["a vampyre", FERAL_VAMPYRE, 3325]]) {
    const npc = spawnBeside(player, id);
    if (id === UNDEAD_LUMBERJACK) Object.assign(npc, { __templeTrek: { player }, __trekLumberjack: true });
    const told = tracked.length;
    kill(t, player, npc, LUCKY);
    const lines = toldToTracker(told);
    assert.equal(lines.filter((itemId) => itemId === BRIMSTONE_KEY).length, 1, `${name}: ${lines}`);
    assert.ok(lines.includes(own), `${name}: ${lines}`);
  }
});

test("Araxxor's key lies where she died: it is no part of her corpse, so Destroy leaves it", (t) => {
  const player = slayer(t, OUTSIDE, "Araxytes", KONAR);
  PM.createApi("SlayersEnchantmentQuest").onCustomEvent("quest:is-complete", (request) => {
    if (request.player === player && request.key === "priest_in_peril") request.complete = true;
  });
  player.moveTo(new core.Location(...ARAXXORS_LAIR));
  const tick = () => { player.setHitpoints(99); core.World.process(); };
  for (let i = 0; i < 30 && !Araxxor.sessions.get(player)?.npc?.isRegistered(); i++) tick();
  const araxxor = Araxxor.sessions.get(player).npc;
  kill(t, player, araxxor, LUCKY);
  const keys = () => core.World.getItems().filter((pile) => pile.getItem().getId() === BRIMSTONE_KEY && pile.getOwner() === player.getUsername()).length;
  assert.equal(keys(), 1, "on the floor");
  for (let i = 0; i < 10 && araxxor.getId() !== CORPSE_ID; i++) tick();
  const clickType = 1 + CacheDefinitions.getNpc(CORPSE_ID).actions.indexOf("Destroy");
  player.setAttribute(ATTR_DESTROY_NO_PROMPT, true);
  assert.equal(PM.emitNpcInteraction({ player, npc: araxxor, npcId: CORPSE_ID, clickType, handled: false }), true);
  for (let i = 0; i < 6; i++) tick();
  assert.equal(keys(), 1, "still there");
  assert.equal(player.getInventory().getAmount(BRIMSTONE_KEY), 0);
});
