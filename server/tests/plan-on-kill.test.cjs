// onKill: what a plan does for a bot that has killed a player (restore its loadout, restock), once it has been out of combat for
// 50 ticks, restarted by an attack on it. Run by the plan machinery, never by a script or the host. A plan without onKill behaves as before.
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
  restore: (name) => log.push(["restore", name]), restoreWait: (name, waiting) => log.push(["wait", name, waiting]),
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
  assert.deepEqual(log, [["wait", "Bot1", true]]);
  cycle = 1049; Plans.runKills(S, deps());
  assert.deepEqual(log.filter((e) => e[0] === "restore"), []);
  handlers["combat:hit-prepare"]({ target: bot });
  cycle = 1050; Plans.runKills(S, deps());
  cycle = 1098; Plans.runKills(S, deps());
  assert.deepEqual(log.filter((e) => e[0] === "restore"), [], "the attack at tick 49 moved the restore to tick 99");
  cycle = 1099; Plans.runKills(S, deps());
  assert.deepEqual(log.filter((e) => e[0] === "restore"), [["restore", "Bot1"]]);
  assert.deepEqual(log.at(-1), ["wait", "Bot1", false]);
  cycle = 1200; Plans.runKills(S, deps());
  assert.equal(log.filter((e) => e[0] === "restore").length, 1, "once per kill");
});

test("a restock that throws still releases the wait, once, and the kill is not retried", () => {
  start({ onKill: [{ restock: { items: [["Shark", 5]] } }], rows: [{ script: "fighter", count: 1 }] });
  const bot = player("Bot1"), victim = player("Victim");
  const { S, handlers } = world();
  const failing = { ...deps(), setup: () => { throw new Error("setup failed"); } };
  Plans.startKeeper(S, failing);
  handlers["player:defeated"]({ killer: bot, victim });
  log.length = 0;
  cycle = 1050; Plans.runKills(S, failing);
  assert.deepEqual(log, [["wait", "Bot1", false]], "released although the restock threw");
  cycle = 1200; Plans.runKills(S, failing);
  assert.equal(log.length, 1, "the kill is gone: no second attempt, no second release");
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

test("the shipped PvP default plan carries the refill: every pvp_fighter is restored after a kill; a death changes nothing", () => {
  const shipped = JSON.parse(fs.readFileSync(path.join(__dirname, "../plugins/bots/plans/default/default-pvp_fighter.json"), "utf8"));
  assert.deepEqual(shipped.onKill, ["restore"]);
  assert.equal(shipped.onDeath, undefined, "a death left a fighter as it was: no regear unless a plan asks (the PvP goldens)");
  assert.deepEqual(Plans.normalizeOnKill(shipped.onKill, "default"), ["restore"]);
});
