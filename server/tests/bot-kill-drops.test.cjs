// Run after `yarn build`: node --test tests/bounty-hunter-bot-kills.test.cjs
//
// Deaths between bots and killers who are gone, in the Bounty Hunter arena. A bot's kill of a bot leaves its items for the
// killer alone and, in a run that withholds currency, pays none of it even if the run ends while the death plays out; a killer
// who has left the world is paid neither the coffer nor a ring's coins. Kills by and of players pay as before.
// Real engine: every plugin loaded, the shipped default plan, the arena, and the real death task from 0 hitpoints
// to the respawn.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { AreaManager } = require("../dist/game/model/areas/AreaManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");

const ARENA = [3446, 4005];
const COFFER = "bounty-hunter:coffer";
const COFFER_COINS = 300_000;
const REPAIR = 150_000; // a Fighter torso's
const CARRIED = 5_000;

let core, I, Plans;
let next = 9800;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  PM.emitServerStartup({});
  Plans = require("../plugins/player-sdk/plan/Plans.PlayerSdk");
});
after(() => PM.emitServerShutdown({}));

function actor(t, bot) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername("bkd" + p.getIndex());
  p.setPlayerBot(bot);
  p.setRegistered(true);
  p.setAttribute("bot-skip-persistence", true);
  p.setLocation(new core.Location(...ARENA, 0));
  p.needsPlacement = false;
  p.getSkillManager().setMaxLevels(core.Skill.HITPOINTS, 99, false).setCurrentLevels(core.Skill.HITPOINTS, 99, false);
  AreaManager.process(p);
  t.after(() => { p.setRegistered(false); core.TaskManager.cancelTasks(p); });
  return p;
}


const RING = 12785; // a ring of wealth (i)
const LOOTING_BAG = 22586;
const LootingBag = require("../plugins/items/LootingBag.plugin")._test;

/** A skulled victim in the arena dies to `killer`; `during(tick)` runs before each of the death's ticks. */
function kill(t, { killerIsBot, victimIsBot, run = true, flags = {}, ring = false, gone = false, bag = false, afterBlow = () => {}, during = () => {} }) {
  const [killer, victim] = [actor(t, killerIsBot), actor(t, victimIsBot)];
  const bots = [killer, victim].filter((p) => p.isPlayerBot()).map((p) => p.getUsername());
  const name = `bkd_run_${killer.getIndex()}`;
  if (run) {
    Plans._state.deployed.set(name, { bots, rowOf: new Map(bots.map((bot) => [bot, { script: "bounty_hunter" }])), rows: [], ...flags });
    t.after(() => Plans._state.deployed.delete(name));
  }
  [[I.FIGHTER_TORSO, 1], [I.ABYSSAL_WHIP, 1], [I.COINS, CARRIED]].forEach(([id, amount], slot) => victim.getInventory().setItem(slot, new core.Item(id, amount)));
  if (ring) victim.getInventory().setItem(3, new core.Item(RING, 1));
  if (bag) {
    const looting = new core.Item(LOOTING_BAG, 1);
    victim.getInventory().setItem(4, looting);
    assert.equal(LootingBag.store(looting, new core.Item(I.DRAGON_SCIMITAR, 1)), 1, "the bag holds a scimitar");
  }
  victim.setAttribute(COFFER, COFFER_COINS);
  core.CombatFactory.skull(victim, core.SkullType.WHITE_SKULL, core.CombatFactory.PVP_SKULL_SECONDS);
  const floor = new Set();
  const register = core.ItemOnGroundManager.registerLocation;
  const mock = t.mock.method(core.ItemOnGroundManager, "registerLocation", (...args) => {
    const item = register.call(core.ItemOnGroundManager, ...args);
    floor.add(item);
    return item;
  });
  victim.getCombat().addDamage(killer, 99);
  if (gone) killer.leftWorld = true;
  victim.setHitpoints(0);
  afterBlow({ killer, victim, name });
  for (let tick = 0; tick < 20 && victim.isDyingReturn(); tick++) { during(tick, { killer, victim, name }); core.TaskManager.process(); }
  mock.mock.restore();
  const dropped = [...floor];
  t.after(() => dropped.forEach((item) => core.ItemOnGroundManager.deregister(item)));
  const coins = dropped.filter((g) => g.getItem().getId() === I.COINS).reduce((sum, g) => sum + g.getItem().getAmount(), 0);
  return { killer, victim, floor: dropped, floorCoins: coins, paid: killer.getInventory().getAmount(I.COINS), coffer: victim.getAttribute(COFFER) };
}

test("what a bot leaves after killing a bot never goes public", (t) => {
  const { floor, killer } = kill(t, { killerIsBot: true, victimIsBot: true });
  const items = new Set(floor.map((g) => g.getItem().getId()));
  assert.ok(items.has(I.ABYSSAL_WHIP) && items.has(I.BONES), `the whip and the bones lie there: ${[...items]}`);
  assert.ok(floor.every((g) => g.getOwner() === killer.getUsername() && g.getgoesGlobal() === false));
});

test("with publicBotLoot in its run, what a bot leaves after killing a bot goes public, also when the run ends meanwhile", (t) => {
  for (const stopAt of [null, 1]) {
    const { floor } = kill(t, { killerIsBot: true, victimIsBot: true, flags: { publicBotLoot: true },
      during: (tick, { name }) => { if (tick === stopAt) Plans._state.deployed.delete(name); } });
    const items = new Set(floor.map((g) => g.getItem().getId()));
    assert.ok(items.has(I.ABYSSAL_WHIP) && items.has(I.BONES));
    assert.ok(floor.every((g) => g.getgoesGlobal() === true), `run ended on tick ${stopAt}`);
  }
});

for (const [name, sides] of [
  ["a player's kill of a bot", { killerIsBot: false, victimIsBot: true }],
  ["a bot's kill of a player", { killerIsBot: true, victimIsBot: false }],
  ["a player's kill of a player", { killerIsBot: false, victimIsBot: false }],
]) {
  test(`${name} leaves its items to go public as before`, (t) => {
    const { floor } = kill(t, sides);
    assert.ok(floor.some((g) => g.getItem().getId() === I.ABYSSAL_WHIP));
    assert.ok(floor.every((g) => g.getgoesGlobal() === true));
  });
}

test("the run ending while a bot's kill of a bot plays out still withholds its currency", (t) => {
  for (const stopAt of [1, 3, 5]) {
    const { floorCoins, paid, coffer } = kill(t, {
      killerIsBot: true, victimIsBot: true,
      during: (tick, { name }) => { if (tick === stopAt) Plans._state.deployed.delete(name); },
    });
    assert.deepEqual([floorCoins, paid, coffer], [0, 0, COFFER_COINS], `the run ended on tick ${stopAt}`);
  }
});

test("a killer who had left the world before the death is paid no coffer cost and no ring coins", (t) => {
  for (const killerIsBot of [false, true]) {
    const { floorCoins, paid, coffer } = kill(t, { killerIsBot, victimIsBot: false, run: false, ring: true, gone: true });
    assert.equal(coffer, COFFER_COINS, "the coffer keeps its coins");
    assert.equal(paid, 0);
    assert.equal(floorCoins, REPAIR + CARRIED, "only the repair cost and the carried coins lie there, not the 10,000 or the ring's 50,000");
  }
});

test("a killer who is still here is paid the coffer cost and the ring's coins as before", (t) => {
  const { floorCoins, paid, coffer } = kill(t, { killerIsBot: false, victimIsBot: false, run: false, ring: true });
  assert.deepEqual([floorCoins, paid, coffer], [REPAIR + CARRIED, 10_000 + 50_000, COFFER_COINS - 10_000]);
});

test("a bot's kill of a bot leaves a looting bag's gear and a plugin's own loot to the killer alone", (t) => {
  const { floor, killer } = kill(t, { killerIsBot: true, victimIsBot: true, bag: true });
  const scimitars = floor.filter((g) => g.getItem().getId() === I.DRAGON_SCIMITAR);
  assert.equal(scimitars.length, 1, "the bag's scimitar lies there once");
  assert.ok(floor.every((g) => g.getOwner() === killer.getUsername() && g.getgoesGlobal() === false), "nothing is public");
  const [a, b] = [actor(t, true), actor(t, true)];
  const placed = core.ItemOnGroundManager.registerLocation;
  const seen = [];
  const mock = t.mock.method(core.ItemOnGroundManager, "registerLocation", (...args) => { const g = placed.call(core.ItemOnGroundManager, ...args); seen.push(g); return g; });
  core.PlayerDeathTask.dropLoot({ player: b, killer: a }, new core.Item(I.REVENANT_ETHER, 100));
  core.PlayerDeathTask.dropLoot({ player: b, killer: a }, new core.Item(I.COINS, 5), { goesGlobal: true });
  mock.mock.restore();
  t.after(() => seen.forEach((g) => core.ItemOnGroundManager.deregister(g)));
  assert.deepEqual(seen.map((g) => g.getgoesGlobal()), [false, true], "the default follows the bot rule, a caller's own choice stands");
});

test("a player's kill of a bot, and a bot's of a player, leave a looting bag's gear public as before", (t) => {
  for (const sides of [{ killerIsBot: false, victimIsBot: true }, { killerIsBot: true, victimIsBot: false }, { killerIsBot: false, victimIsBot: false }]) {
    const { floor } = kill(t, { ...sides, bag: true });
    const scimitar = floor.find((g) => g.getItem().getId() === I.DRAGON_SCIMITAR);
    assert.ok(scimitar && scimitar.getgoesGlobal() === true, JSON.stringify(sides));
  }
});

test("the run ending on the tick of the killing blow still withholds a bot-on-bot kill's currency", (t) => {
  const { floorCoins, paid, coffer } = kill(t, {
    killerIsBot: true, victimIsBot: true,
    afterBlow: ({ name }) => Plans._state.deployed.delete(name),
  });
  assert.deepEqual([floorCoins, paid, coffer], [0, 0, COFFER_COINS]);
});
