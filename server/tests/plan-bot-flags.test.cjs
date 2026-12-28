// Run after `yarn build`: node --test tests/plan-bot-flags.test.cjs
//
// publicBotLoot, randomEvents and fullSpeed: plan options for where the server treats bots apart, all off by default (row, then
// plan, then the script's default plan). Also: a bot leaving the world gives plugins the same signals a player does.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { test, beforeEach } = require("node:test");
require("./helpers/sdk-core.cjs");
const Plan = require("../plugins/player-sdk/plan/Plan.PlayerSdk");
const Plans = require("../plugins/player-sdk/plan/Plans.PlayerSdk");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { World } = require("../dist/game/World");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Location } = require("../dist/game/model/Location");
const { Area } = require("../dist/game/model/areas/Area");
const { PrivateArea } = require("../dist/game/model/areas/impl/PrivateArea");
const { AreaManager } = require("../dist/game/model/areas/AreaManager");

const FLAGS = ["publicBotLoot", "randomEvents", "fullSpeed"];
let n = 0;
beforeEach(() => {
  Plans.reset();
  Plans._keeper.ruled.clear();
  Plans._state.file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "botflags-")), "bot-plans.json");
  n = 0;
  Plan.useHost({
    deployBots: ({ count }) => ({ spawned: Array.from({ length: count }, () => `Bot${++n}`) }),
    removeBot: () => {}, setParams: () => {}, entries: () => [], play: () => {}, unplay: () => {},
    setup: () => {}, scripts: () => new Map([["fighter", {}]]), runs: () => true, api: null,
  });
});
const start = (plan) => { Plan.save({ id: "crew", name: "Crew", ...plan }); return Plan.deploy("crew", { location: { x: 3200, y: 3200, z: 0 }, trigger: "now" }); };

function actor(name, bot) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setUsername(name);
  player.setPlayerBot(bot);
  player.setLocation(new Location(3200, 3200, 0));
  return player;
}

/** The keeper over real Player objects; `sync()` runs the pass that puts the options on the bots. */
function keeper(players) {
  const byName = new Map(players.map((player) => [player.getUsername(), player]));
  const passes = [];
  const S = {
    on: () => {}, every: (ticks, fn) => { if (ticks === 5) passes.push(fn); return () => {}; }, log: () => {}, worldCycle: () => 0,
    name: (h) => h.getUsername(), playerNamed: (name) => byName.get(name) ?? null, resolve: (h) => h, isBot: (h) => h.isPlayerBot(),
  };
  Plans.startKeeper(S, { setup() {}, removeBot() {}, unplay() {}, restore() {} });
  assert.equal(passes.length, 1);
  return passes[0];
}

test("off when nothing says so; a row beats the plan", () => {
  start({ rows: [{ script: "fighter", count: 1 }] });
  for (const flag of FLAGS) assert.equal(Plans.botFlag("Bot1", flag), false);
  Plans.reset(); n = 0;
  start({ randomEvents: true, fullSpeed: true, publicBotLoot: true, rows: [{ script: "fighter", count: 1 }, { script: "fighter", count: 1, randomEvents: false, fullSpeed: false, publicBotLoot: false }] });
  for (const flag of FLAGS) assert.deepEqual([Plans.botFlag("Bot1", flag), Plans.botFlag("Bot2", flag), Plans.botFlag("Stranger", flag)], [true, false, false], flag);
});

test("checked, kept by save, changed live by update, and carried by a saved run", () => {
  for (const flag of FLAGS) {
    assert.throws(() => Plan.save({ id: "bad", name: "Bad", [flag]: "yes", rows: [{ script: "fighter", count: 1 }] }), new RegExp(`${flag} is true or false`));
    assert.throws(() => Plan.save({ id: "bad", name: "Bad", rows: [{ script: "fighter", count: 1, [flag]: 1 }] }), new RegExp(`${flag} is true or false`));
  }
  start({ rows: [{ script: "fighter", count: 1 }] });
  const [[run]] = Plans.instancesOf("crew");
  for (const flag of FLAGS) {
    Plan.update("crew", { [flag]: true }, { applyToRuns: true });
    assert.deepEqual([Plans.get("crew")[flag], Plans.botFlag("Bot1", flag)], [true, true], flag);
  }
  assert.equal(Plan.saveRun(run, { id: "copy" }).fullSpeed, true);
  for (const flag of FLAGS) {
    Plan.update("crew", { [flag]: null }, { applyToRuns: true });
    assert.deepEqual([Plans.get("crew")[flag], Plans.botFlag("Bot1", flag)], [undefined, false], flag);
  }
});

test("the keeper puts randomEvents and fullSpeed on the run's bots, and takes them off when the plan or the run ends them", () => {
  const [bot, other] = [actor("Bot1", true), actor("Bot2", true)];
  const sync = keeper([bot, other]);
  start({ fullSpeed: true, rows: [{ script: "fighter", count: 1, randomEvents: true }, { script: "fighter", count: 1, fullSpeed: false }] });
  sync();
  assert.deepEqual([bot.botRule("fullSpeed"), bot.botRule("randomEvents")], [true, true]);
  assert.deepEqual([other.botRule("fullSpeed"), other.botRule("randomEvents")], [false, false]);
  Plan.update("crew", { fullSpeed: null }, { applyToRuns: true });
  sync();
  assert.deepEqual([bot.botRule("fullSpeed"), bot.botRule("randomEvents")], [false, true]);
  Plans._state.deployed.clear();
  sync();
  assert.equal(bot.botRule("randomEvents"), false);
});

test("fullSpeed gives an idle bot every turn; without it an idle bot far from players skips some", () => {
  const bot = actor("Idle", true);
  const turns = () => Array.from({ length: 40 }, (_, cycle) => World.shouldProcessBotPlayerThisTick(bot, cycle)).filter(Boolean).length;
  assert.ok(turns() < 40);
  bot.setBotRules({ fullSpeed: true });
  assert.equal(turns(), 40);
});

test("a room of its own has its clock every turn for a bot too: no turn or area tick is skipped there", (t) => {
  const bot = actor("Smith", true);
  const turns = () => Array.from({ length: 40 }, (_, cycle) => World.shouldProcessBotPlayerThisTick(bot, cycle)).filter(Boolean).length;
  let ticks = 0;
  t.mock.method(AreaManager, "process", () => { ticks++; });
  const areaTicks = () => { ticks = 0; for (let i = 0; i < 30; i++) bot.process(); return ticks; };
  bot.setArea(new Area([]));
  assert.equal(areaTicks(), 10, "an ordinary area: every third turn while it stands still");
  assert.ok(turns() < 40);
  bot.setArea(new PrivateArea([]));
  assert.equal(areaTicks(), 30);
  assert.equal(turns(), 40);
});

test("the options mean nothing on a real player", () => {
  const player = actor("Human", false);
  player.setBotRules({ fullSpeed: true, randomEvents: true });
  assert.deepEqual([player.botRule("fullSpeed"), player.botRule("randomEvents")], [false, false]);
});

test("a bot leaving the world gives plugins the leaving and disconnect signals, once", (t) => {
  const seen = [];
  t.mock.method(PM, "emitCustomEvent", (name) => { if (name === "player:leaving-world") seen.push("leaving"); });
  t.mock.method(PM, "emitPlayerDisconnect", () => { seen.push("disconnect"); });
  t.mock.method(World.players, "remove", () => {});
  const bot = actor("Leaver", true);
  bot.setRegistered(true);
  World.deregister(bot);
  bot.setRegistered(false);
  World.deregister(bot);
  assert.deepEqual(seen, ["leaving", "disconnect"]);
});

test("a bot leaving with a kill's rewards due waits for them, as a player does", (t) => {
  const { TaskManager } = require("../dist/game/task/TaskManager");
  let owed = true;
  t.mock.method(TaskManager, "owesRewards", () => owed);
  for (const bot of [true, false]) {
    owed = true;
    const player = actor("Leaver", bot);
    assert.equal(player.readyToLeaveWorld(), false, `bot ${bot}: rewards due`);
    owed = false;
    assert.equal(player.readyToLeaveWorld(), true, `bot ${bot}: settled`);
  }
});
