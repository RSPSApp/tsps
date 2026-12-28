// onDeath: what a plan does when one of its bots dies (regear, restock, return, stop), run by the plan machinery, never by a script.
// A plan without onDeath behaves as before. Run after `yarn build`: node --test tests/plan-on-death.test.cjs
const assert = require("node:assert/strict");
const { test, beforeEach } = require("node:test");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
require("./helpers/sdk-core.cjs");
const { ClientQueries } = require("../plugins/player-sdk/runtime/Queries.PlayerSdk");
const Plan = require("../plugins/player-sdk/plan/Plan.PlayerSdk");
const Plans = require("../plugins/player-sdk/plan/Plans.PlayerSdk");

const log = [];
let n = 0;
const AT = { x: 3200, y: 3200, z: 0 };
const KIT = { items: ["Rune scimitar"] };
beforeEach(() => {
  Plans.reset();
  Plans._state.file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "ondeath-")), "bot-plans.json");
  log.length = 0;
  n = 0;
  Plan.useHost({
    deployBots: ({ count }) => ({ spawned: Array.from({ length: count }, () => `Bot${++n}`) }),
    removeBot: (name) => log.push(["logout", name]),
    setParams: () => {}, entries: () => [], play: () => {}, unplay: (name) => log.push(["unplay", name]),
    setup: (args) => log.push(["setup", args.username, JSON.stringify(args.setup)]),
    scripts: () => new Map([["fighter", {}]]), runs: () => true, api: null,
  });
});
const deps = () => ({ setup: (a) => log.push(["setup", a.username, JSON.stringify(a.setup)]), removeBot: (b) => log.push(["logout", b]), unplay: (b) => log.push(["unplay", b]) });
const start = (plan) => { Plan.save({ id: "crew", name: "Crew", ...plan }); return Plan.deploy("crew", { location: AT, trigger: "now" }); };

test("a bot dying gets regeared, restocked and sent back, in the order the plan lists", () => {
  start({ rows: [{ script: "fighter", count: 1, setup: KIT, onDeath: ["regear", { restock: { items: [["Shark", 10]] } }, "return"] }] });
  assert.deepEqual(Plans.runDeath("Bot1", deps()), ["regear", "restock", "return"]);
  assert.deepEqual(log, [
    ["setup", "Bot1", JSON.stringify(KIT)],
    ["setup", "Bot1", JSON.stringify({ items: [["Shark", 10]] })],
    ["setup", "Bot1", JSON.stringify({ teleport: AT })],
  ]);
});

test("a plan-wide onDeath is the default; a row's own wins", () => {
  start({ onDeath: ["return"], rows: [{ script: "fighter", count: 1 }, { script: "fighter", count: 1, onDeath: ["stop"] }] });
  assert.deepEqual(Plans.runDeath("Bot1", deps()), ["return"]);
  assert.deepEqual(Plans.runDeath("Bot2", deps()), ["stop"]);
  assert.deepEqual(log.at(-1), ["logout", "Bot2"]);
  assert.equal(Plans.deathActions("Bot2"), null, "a bot that stopped is no longer in the run");
});

test("onDeath false is nothing at all, also where the script's default plan says something", () => {
  const { onDeath } = JSON.parse(fs.readFileSync(path.join(__dirname, "../plugins/bots/plans/default/default-pvp_fighter.json"), "utf8"));
  assert.ok(onDeath.length, "the default plan has something to do after a death");
  const own = { id: "crew", name: "Crew", rows: [{ script: "pvp_fighter", count: 1 }] };
  const saved = Plans.normalize({ ...own, onDeath: false });
  assert.equal(saved.onDeath, false);
  assert.equal(Plans.normalize(saved).onDeath, false, "and it stays so once saved");
  start({ onDeath: ["return"], rows: [{ script: "fighter", count: 1, onDeath: false }] });
  assert.equal(Plans.deathActions("crew 1"), null);
});

test("without onDeath a death changes nothing: no actions, no setup, the bot stays", () => {
  start({ rows: [{ script: "fighter", count: 1, setup: KIT }] });
  assert.equal(Plans.deathActions("Bot1"), null);
  assert.deepEqual(Plans.runDeath("Bot1", deps()), []);
  assert.deepEqual(log, []);
  assert.equal(Plans.get("crew").onDeath, undefined);
  assert.equal(Plans.get("crew").rows[0].onDeath, undefined);
});

test("the keeper runs a death's actions once the player is back up, not while it is dying", () => {
  start({ rows: [{ script: "fighter", count: 1, setup: KIT, onDeath: ["regear"] }] });
  const handlers = {}; const timers = [];
  const S = { on: (name, fn) => { handlers[name] = fn; }, every: (_n, fn) => { timers.push(fn); return () => {}; }, name: (p) => p.name, resolve: ClientQueries.playerOf, log: () => {}, players: () => [], location: () => null, realPlayersInWilderness: () => [] };
  const stop = Plans.startKeeper(S, deps());
  const victim = { getUsername: () => "Bot1", hp: 0, dying: true, getHitpoints() { return this.hp; }, isDyingReturn() { return this.dying; }, isRegistered: () => true };
  handlers["player:defeated"]({ victim: ClientQueries.handleOf(victim) });
  for (const tick of timers) tick();
  assert.deepEqual(log, [], "still dying: nothing yet");
  victim.hp = 10;
  for (const tick of timers) tick();
  assert.deepEqual(log, [], "health restored but still dying");
  victim.dying = false;
  for (const tick of timers) tick();
  assert.deepEqual(log, [["setup", "Bot1", JSON.stringify(KIT)]]);
  for (const tick of timers) tick();
  assert.equal(log.length, 1, "once per death");
  stop();
});

test("the options are checked: an unknown action, a bare restock and a stop that is not last fail", () => {
  const bad = (onDeath) => assert.throws(() => Plans.normalize({ id: "x", rows: [{ script: "fighter", count: 1, onDeath }] }), /onDeath/);
  bad(["dance"]); bad(["restock"]); bad(["stop", "regear"]); bad([]);
  assert.deepEqual(Plans.normalize({ id: "x", rows: [{ script: "fighter", count: 1, onDeath: "regear" }] }).rows[0].onDeath, ["regear"]);
});

test("restore puts the bot back as it logged in (the host's loadout), through the plan; the shipped PvP plan re-gears after a death", () => {
  start({ rows: [{ script: "fighter", count: 1, onDeath: ["restore", "return"] }] });
  const restored = [];
  assert.deepEqual(Plans.runDeath("Bot1", { ...deps(), restore: (name) => restored.push(name) }), ["restore", "return"]);
  assert.deepEqual(restored, ["Bot1"]);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(__dirname, "../plugins/bots/plans/default/default-pvp_fighter.json"), "utf8")).onDeath, ["restore", "return"]);
});

test("live edits replace and clear plan defaults while keeping row overrides", () => {
  start({ noBotDrops: true, rows: [{ script: "fighter", count: 1 }, { script: "fighter", count: 1, noBotDrops: true, onDeath: "stop" }] });
  const live = { applyToRuns: true };
  Plan.update("crew", { onDeath: "return", onKill: "restore", noBotDrops: false }, live);
  assert.deepEqual(Plans.runDeath("Bot1", deps()), ["return"]);
  assert.deepEqual(Plans.runKill("Bot1", deps()), ["restore"]);
  assert.equal(Plans.noBotDrops("Bot1"), false);
  assert.equal(Plans.noBotDrops("Bot2"), true);
  Plan.update("crew", { onDeath: null, onKill: null, noBotDrops: true }, live);
  assert.equal(Plans.deathActions("Bot1"), null);
  assert.equal(Plans.killActions("Bot1"), null);
  assert.equal(Plans.noBotDrops("Bot1"), true);
  assert.deepEqual(Plans.runDeath("Bot2", deps()), ["stop"]);
});
