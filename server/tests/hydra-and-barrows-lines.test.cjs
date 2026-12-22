// Run after `yarn build`: node --test tests/hydra-and-barrows-lines.test.cjs
// The Alchemical Hydra's and Barrows' lines in live's order, on the real core with every plugin loaded: real players in
// the real chamber, the Hydra killed by a real hit, its own death and loot, and the real chest.
// rsprox: 227/910504 ticks 10027-10037 and 11057-11067, 910506 tick 8642 and 910530 tick 14516 (the Hydra; all 155
// recorded kills drop their loot with the count, 10 ticks after the killing hit); 227/910176 ticks 504-546 (the next
// Hydra on a main world); 227/910466 tick 16687, 01754 tick 10470 and 237/04057 tick 4318 (Barrows). No client ran.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { World } = require("../dist/game/World");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
const { CombatFactory } = require("../dist/game/content/combat/CombatFactory");
const { PendingHit } = require("../dist/game/content/combat/hit/PendingHit");
const { MeleeCombatMethod } = require("../dist/game/content/combat/method/impl/MeleeCombatMethod");
const Kills = require("../plugins/achievements/combatachievements/Kills.CombatAchievements");
const Data = require("../plugins/achievements/combatachievements/Data.CombatAchievements");
const Common = require("../plugins/bosses/alchemicalhydra/Common.AlchemicalHydra");
const Lair = require("../plugins/bosses/alchemicalhydra/Lair.AlchemicalHydra");
const Barrows = require("../plugins/minigames/Barrows.plugin");

const HYDRA_BONES = 22786;
const KONAR = 8;
const KEY = 23083;
const SLAYER_XP = 1320;
let core;
let next = 9700;
let cycle = 70000;
/** player -> [cycle, line]: what they were told, "loot" for a kill's drops. */
const told = new Map();
/** player -> [cycle, x, y, private area] of each Hydra bone that fell for them. */
const bones = new Map();
/** [cycle, player, x, y] of each brimstone key put down. */
const keys = [];

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  new NpcDefinitionLoader().load();
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(1364, 10265);
  PM.emitServerStartup({});
  const api = PM.createApi("HydraAndBarrowsLinesTest");
  api.onCustomEvent("npc-drops:place", ({ player, drops, location }) => {
    if (drops.some((drop) => drop.itemId === KEY)) keys.push([cycle, player, location.getX(), location.getY()]);
  });
  api.onCustomEvent("npc-drops:placed", ({ player, items }) => {
    told.get(player)?.push([cycle, "loot"]);
    for (const item of items) {
      if (item.getItem().getId() !== HYDRA_BONES) continue;
      const at = item.getPosition();
      bones.get(player)?.push([cycle, at.getX(), at.getY(), item.getPrivateArea()]);
    }
  });
});
after(() => PM.emitServerShutdown({}));

function character(t) {
  t.mock.method(World, "getProcessCycle", () => cycle);
  t.mock.method(Common, "onTask", () => true);
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++);
  player.setUsername(`hydralines${player.getIndex()}`);
  player.setRegistered(true);
  player.setAttribute("bot-skip-persistence", true);
  player.needsPlacement = false;
  player.setLocation(new core.Location(3222, 3222, 0));
  for (const skill of core.Skill.values()) player.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevels(skill, 99, false);
  player.setHitpoints(99);
  told.set(player, []);
  bones.set(player, []);
  const sender = player.getPacketSender();
  const send = sender.sendMessage.bind(sender);
  sender.sendMessage = (message, ...rest) => { told.get(player).push([cycle, String(message)]); return send(message, ...rest); };
  t.after(() => {
    Lair.leaveLair(player);
    told.delete(player);
    bones.delete(player);
    player.setRegistered(false);
    core.TaskManager.cancelTasks(player.getIndex());
  });
  return player;
}

/** One tick of tasks, with the world's NPC queues settled after it as World.process does. */
function tick(n = 1) {
  for (let i = 0; i < n; i++) {
    cycle += 1;
    core.TaskManager.process();
    for (const npc of World.getAddNPCQueue().splice(0)) { World.getNpcs().add(npc); npc.setRegistered(true); }
    for (const npc of World.getRemoveNPCQueue().splice(0)) { World.getNpcs().remove(npc); npc.setRegistered(false); }
  }
}

/** What the player was told since `from`, as [ticks after it, kind]; a task by its name. */
function lines(player, from) {
  return told.get(player).map(([at, line]) => {
    const task = /combat task: <col=\w+>(.*?)<\/col>/.exec(line);
    const kind = task ? task[1]
      : /kill count is|chest count is/.test(line) ? "count"
      : /Fight duration/.test(line) ? "duration"
      : /collection log/.test(line) ? "log"
      : /You receive more runes/.test(line) ? "runes"
      : line === "loot" ? line : null;
    return kind && [at - from, kind];
  }).filter(Boolean);
}

/** The enraged Hydra in the player's own chamber, `ticks` into the fight, dying to the player's hit: the killing tick. */
function slay(player, ticks) {
  const lair = Lair.enterLair(player);
  player.setNeedsPlacement(false);
  tick();
  return { lair, hydra: lair.hydra, at: strikeDown(player, lair, ticks) };
}

function strikeDown(player, lair, ticks) {
  const hydra = lair.hydra;
  hydra.setNeedsPlacement(false);
  lair.fight.counted("ranged");
  const hit = (damage) => {
    CombatFactory.addPendingHit(new PendingHit(player, hydra, new MeleeCombatMethod(), { delay: 0, damage, rollAccuracy: false, experience: false, bypassProtectionPrayer: true }));
    hydra.getCombat().getHitQueue().process(cycle + 1);
  };
  hit(1);
  cycle += ticks;
  lair.fight.phase = 3;
  lair.fight.shielded = false;
  hydra.setNpcTransformationId(Common.ids.npcs.enraged);
  hydra.setHitpoints(5);
  hit(5);
  assert.equal(hydra.getHitpoints(), 0);
  return cycle;
}

const setKills = (player, monster, kills) => Kills.setCount(player, Data.monsterNamed(monster), kills);
const HOW = ["Alcleanical Hydra", "Don't Flame Me", "Lightning Lure", "Mixing Correctly", "The Flame Skipper", "Unrequired Antipoisons"];

test("the Hydra: how it was fought is told with the killing hit; duration, count, tasks and loot 10 ticks later, as it goes", (t) => {
  const player = character(t);
  setKills(player, "Alchemical Hydra", 74);
  const { hydra, at } = slay(player, 60);
  assert.deepEqual(lines(player, at).map(([ticks, kind]) => (assert.equal(ticks, 0), kind)).sort(), HOW);
  const before = told.get(player).length;
  tick(9);
  assert.equal(told.get(player).slice(before).length, 0, "nothing more until it goes");
  assert.equal(hydra.isRegistered(), true);
  tick();
  assert.equal(hydra.isRegistered(), false);
  const after = lines(player, at).slice(HOW.length);
  assert.deepEqual(after.map(([ticks]) => ticks), [10, 10, 10, 10, 10, 10].slice(0, after.length));
  const kinds = after.map(([, kind]) => kind).filter((kind) => kind !== "log");
  assert.deepEqual(kinds.slice(0, 2), ["duration", "count"]);
  assert.deepEqual(kinds.slice(2, -1).sort(), ["Alchemical Speed-Chaser", "Alchemical Speed-Runner", "Alchemical Veteran"]);
  assert.equal(kinds.at(-1), "loot");
  tick(5);
  assert.equal(lines(player, at).filter(([, kind]) => kind === "loot").length, 1);
});

test("the next Hydra stands there 42 ticks after the dead one goes on a main world, 12 on a league world", (t) => {
  for (const [league, wait] of [[0, 42], [5, 12]]) {
    const getConfig = PM.getPluginConfig.bind(PM);
    const mock = t.mock.method(PM, "getPluginConfig", (key, fallback) => key === "league:type" ? league : getConfig(key, fallback));
    const { lair, hydra } = slay(character(t), 60);
    tick(10);
    assert.equal(hydra.isRegistered(), false);
    let waited = 0;
    while (!(lair.hydra !== hydra && lair.hydra.isRegistered()) && waited < 60) { tick(); waited++; }
    assert.equal(waited, wait, `league ${league}`);
    mock.mock.restore();
  }
});

test("a player out of the chamber before it goes still gets the count and the loot, once, at their feet", (t) => {
  const outside = (player) => Lair.openDoor({ player, objectId: Common.ids.locs.door[0] });
  const teleport = (player) => { player.moveTo(new core.Location(3222, 3218, 0)); player.getArea()?.leave?.(player, false); Lair.leaveLair(player); };
  const again = (player) => { outside(player); Lair.enterLair(player); };
  for (const [name, leave] of Object.entries({ outside, teleport, again })) {
    for (const wait of [0, 5, 9]) {
      const player = character(t);
      const { at } = slay(player, 60);
      tick(wait);
      leave(player);
      player.setNeedsPlacement(false);
      tick(20);
      const later = lines(player, at).filter(([, kind]) => ["count", "duration", "loot"].includes(kind));
      assert.deepEqual(later, [[10, "duration"], [10, "count"], [10, "loot"]], `${name} after ${wait}`);
      const here = player.getLocation();
      assert.equal(bones.get(player).length, 2, `${name} after ${wait}: two hydra bones`);
      for (const [, x, y, area] of bones.get(player)) {
        assert.deepEqual([x, y], [here.getX(), here.getY()], `${name} after ${wait}`);
        assert.ok(area === player.getPrivateArea(), "where the player can see it");
      }
    }
  }
});

test("on Konar's task: the Slayer credit with the killing hit, once, and the brimstone key with the loot, wherever that lies", (t) => {
  const varp = (name) => core.CacheDefinitions.getVarpId(name);
  const data = require("../plugins/skills/slayer/Data.Slayer").get();
  const hydras = [...data.taskById.entries()].find(([, task]) => /hydra/i.test(JSON.stringify(task.name ?? task)))[0];
  for (const [count, out] of [[5, false], [5, true], [1, true]]) {
    const player = character(t);
    const sender = player.getPacketSender();
    sender.sendConfig(varp("slayer_target"), hydras);
    sender.sendConfig(varp("slayer_count"), count);
    sender.sendConfig(varp("slayer_count_original"), count);
    sender.sendVarbit(core.CacheDefinitions.getVarbitId("slayer_master"), KONAR);
    const xp = () => player.getSkillManager().getExperience(core.Skill.SLAYER);
    const left = () => require("../plugins/skills/slayer/Tasks.Slayer").current(player)?.count ?? 0;
    const before = xp();
    const lucky = t.mock.method(Math, "random", () => 0);
    const { at } = slay(player, 60);
    lucky.mock.restore();
    const name = `${count} left, ${out ? "out" : "in"}`;
    assert.equal(xp() - before, SLAYER_XP, name);
    assert.equal(left(), count - 1, name);
    if (out) Lair.openDoor({ player, objectId: Common.ids.locs.door[0] });
    player.setNeedsPlacement(false);
    tick(20);
    assert.equal(xp() - before, SLAYER_XP, `${name}: no second credit`);
    assert.equal(left(), count - 1, name);
    const mine = keys.filter(([, owner]) => owner === player);
    const [, x, y] = bones.get(player)[0];
    assert.deepEqual(mine.map(([when, , ...tile]) => [when - at, ...tile]), [[10, x, y]], name);
  }
});

test("a player leaving the game waits for the Hydra's loot, then goes", (t) => {
  const player = character(t);
  const { at } = slay(player, 60);
  for (let i = 1; i < 10; i++) { tick(); assert.equal(player.heldByRewards(), true, `+${i}`); }
  tick();
  assert.equal(player.heldByRewards(), false);
  assert.deepEqual(lines(player, at).at(-1), [10, "loot"]);
});

test("Barrows: the run's tasks before the chest's other lines, the count's tasks after the count", (t) => {
  const player = character(t);
  player.setLocation(new core.Location(3551, 9695, 0));
  const run = { killed: [0, 1, 2, 3, 4, 5], kills: 6, points: 1000, chestOpen: true, looted: false, chests: 9, tunnel: 0, brotherDamage: false, hadPrayer: false, meleeBrotherAttacked: false };
  player.setAttribute("barrows", { ...(player.getAttribute("barrows") ?? {}), ...run });
  Barrows._test.searchChest(player, 1);
  const kinds = lines(player, cycle).map(([, kind]) => kind).filter((kind) => kind !== "log");
  assert.deepEqual(kinds, ["Can't Touch Me", "Pray for Success", "Faithless Crypt Run", "count", "Barrows Novice"]);
  const all = lines(player, cycle).map(([, kind]) => kind);
  if (all.includes("log")) assert.ok(all.indexOf("log") > all.indexOf("Faithless Crypt Run") && all.lastIndexOf("log") < all.indexOf("count"));
});
