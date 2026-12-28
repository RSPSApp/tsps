// Run after `yarn build`: node --test tests/league-region-rules.test.cjs
// The leagues' region rules (Wiki): no Revenant Caves fee in Trailblazer Reloaded, Raging Echoes and Demonic Pacts;
// in the last two no Wilderness Agility Course fee either, and a death there keeps the reward streak; in Trailblazer
// Reloaded no marks of grace over-level penalty and the Blast Furnace Ore seller disabled. Real engine: every plugin,
// real Players.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerDeathTask } = require("../dist/game/task/impl/PlayerDeath");
const { PlayerSession } = require("../dist/net/PlayerSession");

let core, next = 9820;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function character(t, type) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++); p.setUsername("rules" + p.getIndex()); p.setRegistered(true);
  p.setAttribute("bot-skip-persistence", true);
  if (type) { p.setProfile("league"); p.setAttribute("league:type", type); }
  t.after(() => { p.setRegistered(false); core.TaskManager.cancelTasks(p); });
  return p;
}
const asked = (name, payload) => { PM.emitCustomEvent(name, payload); return payload; };

test("the caves are free from Trailblazer Reloaded on, and only its own characters have the marks uncut", (t) => {
  const paid = [[null, 100_000, true], [1, 100_000, true], [2, 100_000, true], [3, 100_000, true]];
  for (const [type, fee, applies] of [...paid, [4, 0, false], [5, 0, true], [6, 0, true]]) {
    const player = character(t, type);
    assert.equal(asked("revenant-caves:fee", { player, fee: 100_000 }).fee, fee, `${type}`);
    assert.equal(asked("agility:mark-overlevel", { player, applies: true }).applies, applies, `${type}`);
  }
});

test("the Blast Furnace Ore seller does not open for a Trailblazer Reloaded character", (t) => {
  assert.equal(PM.emitCanShop(character(t, 4), 1260), false);
  assert.equal(PM.emitCanShop(character(t, null), 1260), null);
});

const DISPENSER = "agility-dispenser:";
const DISPENSER_ID = 53224;
const onCourse = () => new core.Location(3004, 3936, 0);
/** `t` ticks of the engine's tasks: the dispenser's watch over who has left the course, a death. */
const tick = (n) => { for (let i = 0; i < n; i++) core.TaskManager.process(); };

function die(p) {
  const death = new PlayerDeathTask(p);
  for (let i = 0; i < 5; i++) death.execute(); // the animation, then the respawn four ticks on
  tick(2);
  assert.notEqual(p.getLocation().getY(), 3936, "they respawned");
}
const coinsOf = (p) => p.getInventory().getAmount(995);

function runner(t, type, { coins = 0 } = {}) {
  const p = character(t, type);
  p.setLocation(onCourse());
  if (coins) p.getInventory().adds(995, coins);
  p.lines = [];
  const send = p.sendMessage.bind(p);
  p.sendMessage = (line) => { p.lines.push(line); return send(line); };
  p.state = (name) => Number(p.getAttribute(DISPENSER + name)) || 0;
  p.use = (option) => {
    const definition = core.ObjectDefinition.forId(DISPENSER_ID), at = new core.Location(3005, 3936, 0);
    PM.emitObjectInteraction({
      player: p, object: new core.GameObject(DISPENSER_ID, at, 10, 0, null), objectId: DISPENSER_ID, location: at,
      definition, option, clickType: definition.getInteractions().indexOf(option) + 1,
    });
  };
  p.lap = () => PM.emitCustomEvent("agility:lap", { player: p, course: "wilderness", laps: 1 });
  return p;
}

for (const type of [5, 6]) test(`league ${type}: the course's Pay takes no coins, and a death on the course keeps the streak`, (t) => {
  const p = runner(t, type, { coins: 200_000 });
  p.use("Tag");
  assert.match(p.lines.at(-1), /Pay is free in this league/);
  p.use("Pay");
  assert.equal(p.state("deposit"), 1);
  assert.equal(p.getInventory().getAmount(995), 200_000, "nothing is taken");
  assert.ok(p.lines.includes("You will receive a reward after each lap."));
  assert.equal(p.getInventory().getAmount(11941), 1, "the looting bag still comes with it");
  p.lap(); p.lap();
  assert.deepEqual([p.state("streak"), p.state("reward")], [2, 1]);

  die(p);
  assert.deepEqual([p.state("streak"), p.state("deposit"), p.state("reward")], [2, 0, 0]);
  assert.ok(coinsOf(p) <= 200_000, "no payment comes back");

  p.setLocation(onCourse());
  p.use("Pay");
  p.lap();
  assert.equal(p.state("streak"), 3, "the count goes on");
  p.setLocation(new core.Location(2998, 3916, 0));
  tick(2);
  assert.deepEqual([p.state("streak"), p.state("deposit")], [0, 0], "walking out still ends it");
});

for (const type of [4, null]) test(`${type ? `league ${type}` : "main game"}: the course's Pay takes 150,000 coins, and a death ends the streak`, (t) => {
  const p = runner(t, type, { coins: 200_000 });
  p.setAttribute(`${DISPENSER}payment-warning`, 1);
  p.use("Pay");
  assert.equal(coinsOf(p), 50_000);
  assert.ok(p.lines.includes("You have paid 150,000 coins to receive a reward after each lap."));
  p.lap();
  assert.equal(p.state("streak"), 1);
  die(p);
  assert.deepEqual([p.state("streak"), p.state("deposit"), p.state("reward")], [0, 0, 0]);
});

test("a Raging Echoes character who paid before the course was free: the payment holds, and isn't paid back on leaving", (t) => {
  const p = runner(t, 5, { coins: 1_000 });
  p.setAttribute(`${DISPENSER}deposit`, 1);
  p.setAttribute(`${DISPENSER}streak`, 20);
  PM.emitPlayerLogin({ player: p, username: p.getUsername(), isNewAccount: false, profile: "league" });
  p.setLocation(onCourse());
  p.lap();
  assert.equal(p.state("streak"), 21);
  p.use("Pay");
  assert.equal(coinsOf(p), 1_000);
  p.setLocation(new core.Location(2998, 3916, 0));
  tick(2);
  assert.deepEqual([p.state("deposit"), p.state("streak"), coinsOf(p)], [0, 0, 1_000]);
});
