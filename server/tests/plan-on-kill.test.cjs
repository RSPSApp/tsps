// onKill: what a plan does for a bot that has killed a player (restore its loadout, restock), once it has been out of combat for
// 50 ticks, restarted by an attack on it. Run by the plan machinery, never by a script or the host. A plan without onKill behaves as before.
// And onOutOfFood: the same for a bot that has eaten the last of its food and got away.
// Run after `yarn build`: node --test tests/plan-on-kill.test.cjs
const assert = require("node:assert/strict");
const { test, beforeEach } = require("node:test");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
require("./helpers/sdk-core.cjs");
const Plan = require("../plugins/player-sdk/plan/Plan.PlayerSdk");
const Plans = require("../plugins/player-sdk/plan/Plans.PlayerSdk");

const log = [];
let n = 0;
let cycle = 1000;
const AT = { x: 3200, y: 3200, z: 0 };
beforeEach(() => {
  Plans.reset();
  Plans._keeper.kills.clear();
  Plans._state.file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "onkill-")), "bot-plans.json");
  log.length = 0; n = 0; cycle = 1000;
  Plan.useHost({
    deployBots: ({ count }) => ({ spawned: Array.from({ length: count }, () => `Bot${++n}`) }),
    removeBot: () => {}, setParams: () => {}, entries: () => [], play: () => {}, unplay: () => {},
    setup: () => {}, scripts: () => new Map([["fighter", {}]]), runs: () => true, api: null,
  });
});
const deps = () => ({
  setup: (a) => log.push(["setup", a.username, JSON.stringify(a.setup)]), removeBot: () => {}, unplay: () => {},
  restore: (name) => log.push(["restore", name]),
});
/** A world for the keeper: handles are the players themselves; `quiet` is what the killer's combat says. */
function world(players) {
  const handlers = {};
  const S = {
    on: (event, fn) => { handlers[event] = fn; }, every: () => () => {}, log: () => {},
    name: (h) => h.name, resolve: (h) => h, worldCycle: () => cycle,
  };
  return { S, handlers, players };
}
const player = (name, extra = {}) => ({
  name, isPlayer: () => true, isRegistered: () => true, isDyingReturn: () => false, getHitpoints: () => 50,
  getCombat: () => ({ getTarget: () => null, getAttacker: () => null, ticksSinceAttacked: () => 999, getHitQueue: () => ({ hasIncomingPlayerHit: () => false }) }),
  ...extra,
});
const start = (plan) => { Plan.save({ id: "crew", name: "Crew", ...plan }); return Plan.deploy("crew", { location: AT, trigger: "now" }); };

test("a kill restores the bot after 50 quiet ticks, once; an attack on it restarts the wait", () => {
  start({ onKill: ["restore"], rows: [{ script: "fighter", count: 1 }] });
  const bot = player("Bot1"), victim = player("Victim");
  const { S, handlers } = world();
  Plans.startKeeper(S, deps());
  handlers["player:defeated"]({ killer: bot, victim });
  assert.deepEqual(log, []);
  cycle = 1049; Plans.runKills(S, deps());
  assert.deepEqual(log.filter((e) => e[0] === "restore"), []);
  handlers["combat:hit-prepare"]({ target: bot });
  cycle = 1050; Plans.runKills(S, deps());
  cycle = 1098; Plans.runKills(S, deps());
  assert.deepEqual(log.filter((e) => e[0] === "restore"), [], "the attack at tick 49 moved the restore to tick 99");
  cycle = 1099; Plans.runKills(S, deps());
  assert.deepEqual(log.filter((e) => e[0] === "restore"), [["restore", "Bot1"]]);
  cycle = 1200; Plans.runKills(S, deps());
  assert.equal(log.filter((e) => e[0] === "restore").length, 1, "once per kill");
});

test("a restock that throws is not retried", () => {
  start({ onKill: [{ restock: { items: [["Shark", 5]] } }], rows: [{ script: "fighter", count: 1 }] });
  const bot = player("Bot1"), victim = player("Victim");
  const { S, handlers } = world();
  const failing = { ...deps(), setup: () => { throw new Error("setup failed"); } };
  Plans.startKeeper(S, failing);
  handlers["player:defeated"]({ killer: bot, victim });
  log.length = 0;
  cycle = 1050; Plans.runKills(S, failing);
  assert.deepEqual(log, []);
  cycle = 1200; Plans.runKills(S, failing);
  assert.equal(log.length, 0, "the kill is gone: no second attempt");
});

test("it waits while the bot fights, is dying or has been hit lately", () => {
  start({ onKill: ["restore"], rows: [{ script: "fighter", count: 1 }] });
  let combat = { target: true, attacker: false, since: 999, hit: false };
  const bot = player("Bot1", { getCombat: () => ({ getTarget: () => combat.target, getAttacker: () => combat.attacker, ticksSinceAttacked: () => combat.since, getHitQueue: () => ({ hasIncomingPlayerHit: () => combat.hit }) }) });
  const { S, handlers } = world();
  Plans.startKeeper(S, deps());
  handlers["player:defeated"]({ killer: bot, victim: player("V") });
  cycle = 1100;
  for (const next of [{ target: true }, { target: false, attacker: true }, { attacker: false, since: 10 }, { since: 999, hit: true }]) {
    combat = { ...combat, ...next }; Plans.runKills(S, deps());
    assert.deepEqual(log.filter((e) => e[0] === "restore"), []);
  }
  combat = { ...combat, hit: false }; Plans.runKills(S, deps());
  assert.deepEqual(log.filter((e) => e[0] === "restore"), [["restore", "Bot1"]]);
});

test("the killer dying clears the wait; a kill of a non-player and a suicide start none", () => {
  start({ onKill: ["restore"], rows: [{ script: "fighter", count: 1 }] });
  const bot = player("Bot1");
  const { S, handlers } = world();
  Plans.startKeeper(S, deps());
  handlers["player:defeated"]({ killer: bot, victim: { ...player("Npc"), isPlayer: () => false, name: "Npc" } });
  handlers["player:defeated"]({ killer: bot, victim: bot });
  assert.equal(Plans._keeper.kills.size, 0);
  handlers["player:defeated"]({ killer: bot, victim: player("V") });
  assert.equal(Plans._keeper.kills.size, 1);
  handlers["player:defeated"]({ killer: player("V"), victim: bot });
  assert.equal(Plans._keeper.kills.size, 0);
});

test("onKill restock runs the listed setup; a row's own onKill wins over the plan's", () => {
  start({ onKill: ["restore"], rows: [{ script: "fighter", count: 1, onKill: [{ restock: { items: [["Shark", 5]] } }] }] });
  assert.deepEqual(Plans.runKill("Bot1", deps()), ["restock"]);
  assert.deepEqual(log, [["setup", "Bot1", JSON.stringify({ items: [["Shark", 5]] })]]);
});

test("a plan without onKill behaves as before: nothing waits, nothing runs", () => {
  start({ rows: [{ script: "fighter", count: 1 }] });
  assert.equal(Plans.killActions("Bot1"), null);
  const { S, handlers } = world();
  Plans.startKeeper(S, deps());
  handlers["player:defeated"]({ killer: player("Bot1"), victim: player("V") });
  assert.equal(Plans._keeper.kills.size, 0);
  assert.deepEqual(log, []);
});

test("onKill is checked: restore and restock only", () => {
  assert.deepEqual(Plans.normalizeOnKill("restore", "x"), ["restore"]);
  assert.throws(() => Plans.normalizeOnKill(["return"], "x"), /onKill action/);
  assert.throws(() => Plans.normalizeOnKill([], "x"), /1-4 actions/);
  assert.equal(Plans.normalizeOnKill(undefined, "x"), undefined);
});

test("the shipped PvP default plan carries the refill: every pvp_fighter is restored after a kill; a death restores and returns it", () => {
  const shipped = JSON.parse(fs.readFileSync(path.join(__dirname, "../plugins/bots/plans/default/default-pvp_fighter.json"), "utf8"));
  assert.deepEqual(shipped.onKill, ["restore"]);
  assert.deepEqual(shipped.onDeath, ["restore", "return"], "the plan re-gears a fighter after a death");
  assert.deepEqual(Plans.normalizeOnKill(shipped.onKill, "default"), ["restore"]);
});

// ---- onOutOfFood ----

const SHARK = 385;
/** A bot with `food` sharks whose combat says `fighting`, and the pass over the runs. */
function hungry(plan, at = { x: 3213, y: 3424, z: 0 }) {
  start(plan);
  const world = { food: 2, fighting: false, at };
  const bot = player("Bot1", {
    getInventory: () => ({ getItems: () => Array.from({ length: world.food }, () => ({ getId: () => SHARK })) }),
    getCombat: () => ({ getTarget: () => null, getAttacker: () => (world.fighting ? {} : null), ticksSinceAttacked: () => (world.fighting ? 1 : 999), getHitQueue: () => ({ hasIncomingPlayerHit: () => false }) }),
  });
  const S = { resolve: (h) => h, worldCycle: () => cycle, playerNamed: (name) => (name === "Bot1" ? bot : null), location: () => world.at, wildernessTile: (tile) => tile.y >= 3525, log: () => {} };
  log.length = 0;
  const passes = (state) => { Object.assign(world, state); Plans.runOutOfFood(S, deps(), (id) => id === SHARK); return [...log]; };
  return passes;
}
const RETURN = JSON.stringify({ teleport: AT });

test("out of food and out of combat, a bot is restored and returned, once", () => {
  const pass = hungry({ onOutOfFood: ["restore", "return"], rows: [{ script: "fighter", count: 1, location: AT }] });
  assert.deepEqual(pass({}), [], "it has food");
  assert.deepEqual(pass({ food: 0, fighting: true }), [], "still in a fight");
  assert.deepEqual(pass({ fighting: false }), [["restore", "Bot1"], ["setup", "Bot1", RETURN]]);
  assert.equal(pass({}).length, 2, "once, whether the restore brought food or not");
  pass({ food: 2 });
  assert.equal(pass({ food: 0 }).length, 4, "again the next time it runs out");
});

/** A bot of the shipped fighter's plan that has just killed a player and eaten its last food, with both keeper passes. */
function fedKiller(onKill) {
  start({ onKill, onOutOfFood: ["restore", "return"], rows: [{ script: "fighter", count: 1, location: AT }] });
  const bag = { food: 1 };
  let tile = { x: 3090, y: 3530, z: 0 };
  const bot = player("Bot1", { getInventory: () => ({ getItems: () => (bag.food ? [{ getId: () => SHARK }] : []) }) });
  const { S, handlers } = world();
  Object.assign(S, { playerNamed: () => bot, location: () => tile, wildernessTile: () => false });
  const host = { ...deps(), restore: (name) => { log.push(["restore", name]); bag.food = 1; } };
  Plans.startKeeper(S, host);
  log.length = 0;
  const at = (tick) => { cycle = tick; Plans.runKills(S, host); Plans.runOutOfFood(S, host, (id) => id === SHARK); return [...log]; };
  at(1000);
  handlers["player:defeated"]({ killer: bot, victim: player("Victim") });
  bag.food = 0;
  return { bot, handlers, at, move: (to) => { tile = to; } };
}

test("out of food after a kill, a bot waits for the kill's quiet time, is restored once, and is returned", () => {
  const { bot, handlers, at } = fedKiller(["restore"]);
  assert.deepEqual(at(1010), [], "the kill's 50 ticks are not over");
  handlers["combat:hit-prepare"]({ target: bot });
  assert.deepEqual(at(1050), [], "the attack at tick 1010 put them back");
  assert.deepEqual(at(1060), [["restore", "Bot1"], ["setup", "Bot1", RETURN]]);
  assert.equal(at(1070).length, 2);
  assert.equal(at(1200).length, 2, "one restore and one return");
});

test("a kill's action that brings no food leaves the rest to onOutOfFood", () => {
  const { at } = fedKiller([{ restock: { items: [["Coins", 5]] } }]);
  assert.deepEqual(at(1049), []);
  assert.deepEqual(at(1050).map(([what]) => what), ["setup", "restore", "setup"], "the restock, then the restore and the return");
  assert.equal(at(1200).length, 3);
});

test("a bot that dies after its last food is the death's: it is not returned a second time", () => {
  const { bot, handlers, at } = fedKiller(["restore"]);
  at(1010);
  handlers["player:defeated"]({ killer: player("Victim"), victim: bot });
  bot.getInventory = () => ({ getItems: () => [{ getId: () => SHARK }] });
  assert.deepEqual(at(1100), []);
});

test("a bot whose kit never had food is left alone, and so is every bot of a plan without onOutOfFood", () => {
  assert.deepEqual(hungry({ onOutOfFood: ["restore"], rows: [{ script: "fighter", count: 1 }] })({ food: 0 }), []);
  Plans.reset();
  n = 0;
  const pass = hungry({ rows: [{ script: "fighter", count: 1 }] });
  pass({});
  assert.deepEqual(pass({ food: 0 }), []);
});

test("a roaming bot that got out of the Wilderness is replaced; one still in it is restored where it stands", () => {
  const plan = { onOutOfFood: ["restore", "return"], rows: [{ script: "fighter", count: 1, near: "wilderness-players", perRegion: 1 }] };
  Plan.save({ id: "roam", name: "Roam", ...plan });
  Plans._state.deployed.set("roam", { bots: ["Bot1"], players: [], setUp: [], onOutOfFood: plan.onOutOfFood, rows: plan.rows, rowOf: new Map([["Bot1", 0]]), at: AT });
  Plans._keeper.died.clear();
  const world = { food: 1, y: 3424 };
  const bot = player("Bot1", { getInventory: () => ({ getItems: () => (world.food ? [{ getId: () => SHARK }] : []) }) });
  const S = { resolve: (h) => h, worldCycle: () => cycle, playerNamed: () => bot, location: () => ({ x: 3213, y: world.y, z: 0 }), wildernessTile: (tile) => tile.y >= 3525, log: () => {} };
  const pass = () => Plans.runOutOfFood(S, deps(), (id) => id === SHARK);
  pass(); world.food = 0; pass();
  assert.deepEqual(log, []);
  assert.ok(Plans._keeper.died.has("bot1"), "the next keep pass logs it out and brings another");
  Plans._keeper.died.clear();
  world.food = 1; world.y = 3600; pass(); world.food = 0; pass();
  assert.deepEqual(log, [["restore", "Bot1"]]);
  assert.equal(Plans._keeper.died.size, 0);
});

// A bot that teleported out is brought back shortly after it lands, also while players follow and attack it there (issue 8420: on a
// PvP world Varrock is PvP ground, and attacks kept a bot standing there).
const FIGHT = { x: 3090, y: 3530, z: 0 }, VARROCK = { x: 3213, y: 3424, z: 0 };
const ATTACKED = () => ({ getTarget: () => null, getAttacker: () => ({}), ticksSinceAttacked: () => 1, getHitQueue: () => ({ hasIncomingPlayerHit: () => true }) });

test("a bot that teleported out is restored and returned about 8 ticks later, whoever attacks it there", () => {
  const pass = hungry({ onOutOfFood: ["restore", "return"], rows: [{ script: "fighter", count: 1, location: AT }] }, FIGHT);
  pass({});
  assert.deepEqual(pass({ food: 0, fighting: true }), [], "still in its fight");
  cycle = 1004;
  assert.deepEqual(pass({ at: VARROCK }), [], "just landed");
  cycle = 1011;
  assert.deepEqual(pass({}), []);
  cycle = 1012;
  assert.deepEqual(pass({}), [["restore", "Bot1"], ["setup", "Bot1", RETURN]]);
  cycle = 1100;
  assert.equal(pass({}).length, 2, "once");
});

test("a bot that runs away on foot still waits until nobody has attacked it for 50 ticks", () => {
  const pass = hungry({ onOutOfFood: ["restore", "return"], rows: [{ script: "fighter", count: 1, location: AT }] }, FIGHT);
  pass({});
  for (let i = 1; i < 30; i++) { cycle = 1000 + i * 4; pass({ food: 0, fighting: true, at: { ...FIGHT, y: FIGHT.y - i * 8 } }); }
  assert.deepEqual(log, []);
});

test("a bot that teleported out after a kill does not wait for the kill either: one restore, one return", () => {
  const { bot, handlers, at, move } = fedKiller(["restore"]);
  assert.deepEqual(at(1004), []);
  move(VARROCK);
  assert.deepEqual(at(1008), []);
  bot.getCombat = ATTACKED;
  handlers["combat:hit-prepare"]({ target: bot });
  assert.deepEqual(at(1016), [["restore", "Bot1"], ["setup", "Bot1", RETURN]]);
  bot.getCombat = player("x").getCombat;
  assert.equal(at(1200).length, 2);
  assert.equal(Plans._keeper.kills.size, 0);
});

test("a respawn is not taken for a teleport", () => {
  const { bot, handlers, at, move } = fedKiller(["restore"]);
  at(1004);
  handlers["player:defeated"]({ killer: player("Victim"), victim: bot });
  bot.getHitpoints = () => 0;
  at(1008);
  bot.getHitpoints = () => 50;
  bot.getCombat = ATTACKED;
  move(VARROCK);
  at(1012);
  assert.deepEqual(at(1030), []);
});

test("a roaming bot that teleported out is replaced, also where the town is PvP ground", () => {
  const plan = { onOutOfFood: ["restore", "return"], rows: [{ script: "fighter", count: 1, near: "wilderness-players", perRegion: 1 }] };
  Plan.save({ id: "roam", name: "Roam", ...plan });
  Plans._state.deployed.set("roam", { bots: ["Bot1"], players: [], setUp: [], onOutOfFood: plan.onOutOfFood, rows: plan.rows, rowOf: new Map([["Bot1", 0]]), at: AT });
  Plans._keeper.died.clear();
  const world = { food: 1, at: FIGHT };
  const bot = player("Bot1", { getInventory: () => ({ getItems: () => (world.food ? [{ getId: () => SHARK }] : []) }), getCombat: ATTACKED });
  const S = { resolve: (h) => h, worldCycle: () => cycle, playerNamed: () => bot, location: () => world.at, wildernessTile: () => true, log: () => {} };
  const pass = (tick) => { cycle = tick; Plans.runOutOfFood(S, deps(), (id) => id === SHARK); };
  pass(1000); world.food = 0; pass(1004); world.at = VARROCK; pass(1008); pass(1016);
  assert.deepEqual(log, []);
  assert.ok(Plans._keeper.died.has("bot1"));
  Plans._keeper.died.clear();
});

test("onOutOfFood is checked, and the shipped PvP plan has it", () => {
  assert.deepEqual(Plans.normalizeOnOutOfFood("return", "x"), ["return"]);
  assert.throws(() => Plans.normalizeOnOutOfFood(["stop"], "x"), /onOutOfFood/);
  assert.equal(Plans.normalizeOnOutOfFood(undefined, "x"), undefined);
  const shipped = JSON.parse(fs.readFileSync(path.join(__dirname, "../plugins/bots/plans/default/default-pvp_fighter.json"), "utf8"));
  assert.deepEqual(shipped.onOutOfFood, ["restore", "return"]);
  assert.equal(shipped.rows[0].setup.pvpKit.escape, true);
});
