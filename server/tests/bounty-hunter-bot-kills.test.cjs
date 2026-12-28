// Run after `yarn build`: node --test tests/bounty-hunter-bot-kills.test.cjs
//
// A Bounty Hunter bot's kill of a bot pays no currency (its default plan's noBotDrops): no repair coins, no carried
// coins, no coffer cost. A player's kill of a bot, and a bot's kill of a player, pay as any arena kill does.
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
  p.setUsername("bhk" + p.getIndex());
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

/** A skulled victim dies in the arena to `killer`; bots play in a run of the shipped `bounty_hunter` script. */
function kill(t, { killerIsBot, victimIsBot }) {
  const [killer, victim] = [actor(t, killerIsBot), actor(t, victimIsBot)];
  const bots = [killer, victim].filter((p) => p.isPlayerBot()).map((p) => p.getUsername());
  const run = `bh_kills_${killer.getIndex()}`;
  Plans._state.deployed.set(run, { bots, rowOf: new Map(bots.map((name) => [name, { script: "bounty_hunter" }])), rows: [] });
  t.after(() => Plans._state.deployed.delete(run));
  [[I.FIGHTER_TORSO, 1], [I.ABYSSAL_WHIP, 1], [I.COINS, CARRIED]].forEach(([id, amount], slot) => victim.getInventory().setItem(slot, new core.Item(id, amount)));
  victim.setAttribute(COFFER, COFFER_COINS);
  core.CombatFactory.skull(victim, core.SkullType.WHITE_SKULL, core.CombatFactory.PVP_SKULL_SECONDS);
  const floor = new Set(); // a stack that merges is the same ground item
  const register = core.ItemOnGroundManager.registerLocation;
  const mock = t.mock.method(core.ItemOnGroundManager, "registerLocation", (...args) => {
    const item = register.call(core.ItemOnGroundManager, ...args);
    floor.add(item);
    return item;
  });
  victim.getCombat().addDamage(killer, 99);
  victim.setHitpoints(0);
  for (let tick = 0; tick < 20 && victim.isDyingReturn(); tick++) core.TaskManager.process(); // until the respawn
  mock.mock.restore();
  const dropped = [...floor];
  t.after(() => dropped.forEach((item) => core.ItemOnGroundManager.deregister(item)));
  return {
    killer, victim, floor: dropped,
    floorCoins: dropped.filter((g) => g.getItem().getId() === I.COINS).reduce((sum, g) => sum + g.getItem().getAmount(), 0),
    paid: killer.getInventory().getAmount(I.COINS),
    coffer: victim.getAttribute(COFFER),
  };
}

test("a bot's kill of a bot pays no currency; its other items drop for the killer", (t) => {
  const { killer, victim, floor, floorCoins, paid, coffer } = kill(t, { killerIsBot: true, victimIsBot: true });
  assert.deepEqual([floorCoins, paid, coffer], [0, 0, COFFER_COINS]);
  assert.deepEqual([...new Set(floor.map((g) => g.getItem().getId()))].sort((a, b) => a - b), [I.BONES, I.ABYSSAL_WHIP]);
  assert.ok(floor.every((g) => g.getOwner() === killer.getUsername()));
  assert.ok(victim.getInventory().contains(I.FIGHTER_TORSO_BROKEN_), "the torso breaks as in any arena kill");
});

for (const [name, sides] of [
  ["a player's kill of a bot", { killerIsBot: false, victimIsBot: true }],
  ["a bot's kill of a player", { killerIsBot: true, victimIsBot: false }],
]) {
  test(`${name} pays the repair cost, the carried coins and the coffer cost`, (t) => {
    const { floorCoins, paid, coffer, floor } = kill(t, sides);
    assert.deepEqual([floorCoins, paid, coffer], [REPAIR + CARRIED, 10_000, COFFER_COINS - 10_000]);
    assert.ok(floor.some((g) => g.getItem().getId() === I.ABYSSAL_WHIP));
  });
}
