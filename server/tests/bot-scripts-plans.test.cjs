// bot plans (plugins/bot-scripts/Plans.BotScripts.js) through the control surface,
// Run after `yarn build`: node --test tests/bot-scripts-plans.test.cjs

const assert = require("node:assert/strict");
const { test, beforeEach } = require("node:test");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
require("./helpers/sdk-core.cjs"); // the build's core API, bound for the SDK as PlayerSdk does
const Control = require("../plugins/bot-scripts/Control.BotScripts");
const Host = require("../plugins/bot-scripts/Host.BotScripts");
const Plans = require("../plugins/bot-scripts/Plans.BotScripts");

const spawned = [];
const removed = [];

function setup() {
  Plans.reset();
  Plans._state.file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "plans-")), "bot-plans.json");
  spawned.length = 0;
  removed.length = 0;
  const handlers = {};
  const api = {
    core: { PlayerRights: { ADMINISTRATOR: 2 } },
    emitCustomEvent: (name, payload) => handlers[name]?.(payload),
    onCustomEvent: (name, fn) => { handlers[name] = fn; },
    registerCommand() {},
    log() {},
  };
  Control.registerControl(api);
  Host.deploy = ({ script, count, prefix, at }) => {
    const names = Array.from({ length: count }, (_, i) => `${prefix}${spawned.length + i + 1}`);
    spawned.push(...names.map((name) => ({ name, script, at })));
    return names;
  };
  Host.remove = (name) => removed.push(name);
  Host.host.scripts = new Map([["skilling", {}], ["roam", {}]]);
  return api;
}

const control = (action, args = {}) => {
  const event = { action, ...args };
  Control.answer(event);
  if (event.error) throw new Error(event.error);
  return event.result;
};

beforeEach(setup);

test("default plans are listed; Living World's plan logs living_world accounts in", () => {
  const ids = control("plans").map((plan) => plan.id);
  for (const id of ["varrock-oaks", "wilderness-pvp"]) assert.ok(ids.includes(id), id);
});

test("save, deploy where the admin stands, stop: bots log out", () => {
  const plan = {
    id: "market", name: "Market day",
    rows: [
      { script: "roam", count: 3, params: {}, prefix: "Shopper" },
      { script: "skilling", count: 2, params: { routine: "oak_trees" }, location: { x: 3164, y: 3416, z: 0 } },
    ],
  };
  const saved = control("plan-save", { plan });
  assert.equal(saved.source, "saved");
  assert.ok(fs.existsSync(Plans._state.file), "saved plans are written to disk");

  const deployed = control("plan-deploy", { id: "market", location: { x: 3200, y: 3200, z: 0 } });
  assert.equal(deployed.bots.length, 5);
  assert.deepEqual(deployed.problems, []);
  assert.deepEqual(spawned[0].at, { x: 3200, y: 3200, z: 0 }, "rows without a location log in where the plan is deployed");
  assert.deepEqual(spawned[3].at, { x: 3164, y: 3416, z: 0 });
  assert.ok(control("plans").find((entry) => entry.id === "market").deployed);
  assert.throws(() => control("plan-deploy", { id: "market", location: { x: 1, y: 1, z: 0 } }), /already deployed/);

  Plans.forget("Shopper1");
  const stopped = control("plan-stop", { id: "market" });
  assert.deepEqual(stopped.removed.sort(), ["Bot4", "Bot5", "Shopper2", "Shopper3"].sort());
  assert.equal(control("plans").find((entry) => entry.id === "market").deployed, null);
});

test("plans are checked: unknown scripts, rows that are not scripts, row counts, a row without a place", () => {
  assert.throws(() => control("plan-save", { plan: { id: "x", rows: [{ script: "nope", count: 1 }] } }), /no script 'nope'/);
  assert.throws(() => control("plan-save", { plan: { id: "x", rows: [{ service: "living" }] } }), /name a script/);
  assert.throws(() => control("plan-save", { plan: { id: "x", rows: [] } }), /1-12 rows/);
  assert.throws(() => control("plan-save", { plan: { id: "x", rows: [{ script: "roam", count: 500 }] } }), /count must be/);
  control("plan-save", { plan: { id: "nowhere", rows: [{ script: "roam", count: 1 }] } });
  const result = control("plan-deploy", { id: "nowhere" });
  assert.match(result.problems[0], /no location/);
  assert.equal(control("plans").find((entry) => entry.id === "nowhere").deployed, null);
});

test("deleting a default plan hides it; saved plans load again from disk", () => {
  control("plan-delete", { id: "varrock-oaks" });
  control("plan-save", { plan: { id: "kept", rows: [{ script: "roam", count: 1 }] } });
  const file = Plans._state.file;
  Plans.reset();
  Plans._state.file = file;
  const ids = control("plans").map((plan) => plan.id);
  assert.ok(!ids.includes("varrock-oaks"));
  assert.ok(ids.includes("kept"));
});

test("plugins register plans through bot-scripts:plan", () => {
  const api = setup();
  const event = { plan: { id: "plugin-crowd", name: "Crowd", rows: [{ script: "roam", count: 2 }] } };
  api.emitCustomEvent("bot-scripts:plan", event);
  assert.equal(event.registered, true);
  assert.equal(control("plans").find((plan) => plan.id === "plugin-crowd").source, "plugin");
});

test("a row with players runs the script on players already online; stopping ends it there", () => {
  const api = setup();
  const runs = [];
  const stops = [];
  api.onCustomEvent("sdk:run-script", (event) => {
    runs.push(event);
    event.execution = { params: event.params, summary: () => ({ status: "running" }) };
  });
  api.onCustomEvent("sdk:stop", (event) => stops.push(event.username));
  control("plan-save", { plan: { id: "crew", name: "Crew", rows: [{ script: "roam", players: ["Ann", "Bob", "Ann"], params: { radius: 5 } }] } });
  const deployed = control("plan-deploy", { id: "crew" });
  assert.deepEqual(deployed.players, ["Ann", "Bob"]);
  assert.deepEqual(runs.map((run) => [run.username, run.id, run.origin]), [["Ann", "roam", "plan:crew"], ["Bob", "roam", "plan:crew"]]);
  assert.deepEqual(spawned, [], "no new bots are logged in");
  const stopped = control("plan-stop", { id: "crew" });
  assert.deepEqual(stopped.stopped, ["Ann", "Bob"]);
  assert.deepEqual(stops, ["Ann", "Bob"]);
});

test("play-many reports the players that could not take the script", () => {
  const api = setup();
  api.onCustomEvent("sdk:run-script", (event) => {
    if (event.username === "Bad") event.error = "offline";
    else event.execution = { params: event.params };
  });
  const result = control("play-many", { players: ["Ann", "Bad"], script: "roam" });
  assert.deepEqual(result.played, ["Ann"]);
  assert.match(result.problems[0], /Bad: offline/);
});

test("plan variables: defaults, set at deploy, checked, and a count of none skips the row", () => {
  setup();
  const plan = {
    id: "mix", name: "Mix",
    variables: { skillers: { type: "number", label: "Skillers", default: 3, min: 0, max: 10 }, mode: { type: "choice", choices: ["a", "b"], default: "a" } },
    rows: [{ script: "roam", count: "$skillers", params: { radius: 4, mode: "$mode" } }, { script: "skilling", count: "$skillers", params: {} }],
  };
  control("plan-save", { plan });
  const first = control("plan-deploy", { id: "mix", location: { x: 1, y: 1, z: 0 } });
  assert.equal(first.bots.length, 6, "defaults: 3 + 3");
  assert.deepEqual(first.variables, { skillers: 3, mode: "a" });
  assert.equal(spawned[0].script, "roam");
  control("plan-stop", { id: "mix" });
  spawned.length = 0;
  const second = control("plan-deploy", { id: "mix", location: { x: 1, y: 1, z: 0 }, variables: { skillers: "0", mode: "b" } });
  assert.equal(second.bots.length, 0, "none of them: nobody logs in");
  assert.deepEqual(second.variables, { skillers: 0, mode: "b" });
  assert.throws(() => control("plan-deploy", { id: "mix", location: { x: 1, y: 1, z: 0 }, variables: { skillers: 99 } }), /must be 0-10/);
  assert.throws(() => control("plan-deploy", { id: "mix", location: { x: 1, y: 1, z: 0 }, variables: { nope: 1 } }), /no variable/);
  assert.throws(() => control("plan-save", { plan: { id: "bad", name: "Bad", rows: [{ script: "roam", count: "$missing" }] } }), /not declared/);
  assert.ok(control("plans").find((entry) => entry.id === "mix").variables.skillers, "listed with its variables");
});

test('the Living World plans are rows of plain scripts that exist, with variables for the counts', () => {
  const { PLANS } = require('../plugins/bot-scripts/living/Plans.LivingWorld');
  const known = new Set(['skilling', 'make', 'train_combat', 'slayer', 'boss', 'quest', 'pvp_fighter', 'pest_control', 'castle_wars', 'soul_wars', 'last_man_standing', 'bounty_hunter', 'ge_life', 'living_world']);
  for (const plan of PLANS) {
    assert.ok(plan.rows.length <= Plans.MAX_ROWS, plan.id);
    for (const row of plan.rows) {
      assert.ok(known.has(row.script), `${plan.id}: ${row.script}`);
      assert.match(String(row.count), /^\$/, `${plan.id}: ${row.script} count is a variable`);
    }
    assert.doesNotThrow(() => Plans.normalize(plan, Object.fromEntries([...known].map((id) => [id, {}]))), plan.id);
  }
  assert.ok(PLANS.find((plan) => plan.id === 'living-world').rows.every((row) => row.script !== 'living_world'));
});

test("plan-preview: rows with variables filled in, the bots that would log in, what would stop it; nothing starts", () => {
  setup();
  control("plan-save", { plan: {
    id: "pv", name: "Preview",
    variables: { n: { type: "number", default: 3, min: 0, max: 10 } },
    rows: [{ script: "roam", count: "$n", params: { radius: 4 } }, { script: "skilling", count: 2, params: {}, location: { x: 5, y: 5, z: 0 } }],
  } });
  const ok = control("plan-preview", { id: "pv", location: { x: 1, y: 1, z: 0 }, variables: { n: "5" } });
  assert.equal(ok.ok, true);
  assert.equal(ok.bots, 7);
  assert.deepEqual(ok.rows.map((row) => [row.script, row.count, row.where]), [["roam", 5, { x: 1, y: 1, z: 0 }], ["skilling", 2, { x: 5, y: 5, z: 0 }]]);
  assert.equal(spawned.length, 0, "previewing logs nobody in");
  assert.equal(control("plan-preview", { id: "pv" }).problems.length, 1, "a row with no place to log in");
  control("plan-deploy", { id: "pv", location: { x: 1, y: 1, z: 0 } });
  assert.match(control("plan-preview", { id: "pv", location: { x: 1, y: 1, z: 0 } }).problems[0], /already deployed/);
  assert.throws(() => control("plan-preview", { id: "pv", variables: { n: 99 } }), /must be 0-10/);
});

test("kept rows replace a bot that dies; near rows keep bots around Wilderness players and let them go", () => {
  setup();
  const where = new Map();
  const players = [];
  const gone = [];
  const deployBots = ({ count, location, prefix }) => ({
    spawned: Array.from({ length: count }, () => {
      const name = `${prefix}${spawned.length + 1}`;
      spawned.push({ name, at: location });
      where.set(name, location);
      return name;
    }),
  });
  const deps = { deployBots, removeBot: (name) => { gone.push(name); where.delete(name); } };
  const S = {
    realPlayersInWilderness: () => players,
    location: (handle) => handle.at ?? where.get(handle.name),
    player: (name) => (where.has(name) ? { name } : null),
    wildernessTile: (tile) => tile.y >= 3525,
    tileBlocked: () => false,
    water: () => false,
    log() {},
  };
  const hotspot = { x: 3090, y: 3531, z: 0 };
  Plans.save({ id: "keep-test", rows: [
    { script: "roam", count: 2, location: hotspot, keep: true },
    { script: "roam", count: 4, near: "wilderness-players", perRegion: 3, prefix: "Pker" },
  ] }, { scripts: new Set(["roam"]) });
  const deployed = Plans.deploy("keep-test", { deploy: deployBots, play() {}, source: "test" });
  assert.equal(deployed.bots.length, 2, "a near row logs nobody in until players come");

  Plans.keepPlans(S, deps, 0);
  assert.equal(spawned.length, 2, "full rows and no Wilderness players: nothing to do");

  Plans._keeper.died.add(deployed.bots[0].toLowerCase());
  Plans.keepPlans(S, deps, 1000);
  assert.deepEqual(gone, [deployed.bots[0]], "the dead bot logs out");
  assert.equal(spawned.length, 3);
  assert.deepEqual(spawned[2].at, hotspot, "and a new one logs in at the row's place");

  players.push({ at: { x: 3100, y: 3600, z: 0 } });
  Plans.keepPlans(S, deps, 2000);
  const roamers = spawned.slice(3);
  assert.equal(roamers.length, 3, "perRegion roamers around the player");
  for (const { at } of roamers) assert.equal(`${at.x >> 6}:${at.y >> 6}`, "48:56");

  players.push({ at: { x: 3300, y: 3700, z: 0 } });
  Plans.keepPlans(S, deps, 3000);
  assert.equal(spawned.length - 3, 4, "count caps the row: one more, in the second player's square");

  players.length = 0;
  Plans.keepPlans(S, deps, 30_000);
  assert.equal(gone.length, 1, "roamers stay a while after the players leave");
  Plans.keepPlans(S, deps, 64_000);
  assert.deepEqual(gone.slice(1).sort(), spawned.slice(3).map((bot) => bot.name).sort(), "then log out");
  assert.equal(Plans.list().find((plan) => plan.id === "keep-test").deployed.bots.length, 2, "the kept row stays full");
});

test("a plan on players: each player takes one bot's place and runs that row's script on itself", () => {
  const api = setup();
  const runs = [];
  api.onCustomEvent("sdk:run-script", (event) => {
    runs.push(event);
    event.execution = { params: event.params, summary: () => ({ status: "running" }) };
  });
  control("plan-save", { plan: { id: "duo", name: "Duo", rows: [
    { script: "roam", count: 2, params: { radius: 5 } },
    { script: "skilling", count: 1, params: { routine: "oak_trees" } },
  ] } });
  assert.throws(() => control("plan-players", { id: "duo", players: ["Ann", "Bob"] }), /needs 3\+ players, 2 named/);
  assert.throws(() => control("plan-players", { id: "duo", players: [] }), /Name the players/);
  assert.deepEqual(control("plan-players", { id: "duo", players: ["Ann", "Bob", "Cy"] }).map((row) => [row.script, row.players]), [["roam", ["Ann", "Bob"]], ["skilling", ["Cy"]]]);
  const deployed = control("plan-deploy", { id: "duo", players: ["Ann", "Bob", "Cy"] });
  assert.deepEqual(deployed.players, ["Ann", "Bob", "Cy"]);
  assert.deepEqual(deployed.bots, []);
  assert.deepEqual(runs.map((run) => [run.username, run.id]), [["Ann", "roam"], ["Bob", "roam"], ["Cy", "skilling"]]);
  assert.deepEqual(spawned, [], "no new bots are logged in");
  control("plan-stop", { id: "duo" });
  // A plan that fills itself from where players are has no one to give to players.
  control("plan-save", { plan: { id: "hunt", name: "Hunt", rows: [{ script: "roam", count: 1, near: "wilderness-players" }] } });
  assert.throws(() => control("plan-players", { id: "hunt", players: ["Ann"] }), /deploy it as bots/);
});

test("the default minigame plans name real scripts and parameters, with the bot count as a variable", () => {
  const { castleWars } = require("../plugins/bot-scripts/scripts/minigames/CastleWars.BotScripts");
  const { soulWars } = require("../plugins/bot-scripts/scripts/minigames/SoulWars.BotScripts");
  const { pestControl } = require("../plugins/bot-scripts/scripts/minigames/PestControl.BotScripts");
  const { lastManStanding } = require("../plugins/bot-scripts/scripts/minigames/LastManStanding.BotScripts");
  const { bountyHunter } = require("../plugins/bot-scripts/scripts/minigames/BountyHunter.BotScripts");
  const real = new Map([castleWars, soulWars, pestControl, lastManStanding, bountyHunter].map((script) => [script.id, script]));
  const ids = ["castle-wars", "soul-wars", "pest-control", "last-man-standing", "bounty-hunter"];
  for (const plan of control("plans").filter((entry) => ids.includes(entry.id))) {
    const counts = plan.id === "pest-control" ? ["novice", "intermediate", "veteran"] : ["bots"];
    for (const name of counts) assert.ok(plan.variables[name], `${plan.id} has a ${name} variable`);
    for (const row of plan.rows) {
      const script = real.get(row.script);
      assert.ok(script, `${plan.id}: ${row.script} is a script`);
      for (const key of Object.keys(row.params ?? {})) assert.ok(script.params[key], `${plan.id}: ${row.script} has a ${key} parameter`);
    }
  }
  assert.deepEqual(ids.filter((id) => !control("plans").some((plan) => plan.id === id)), []);
  const preview = control("plan-preview", { id: "castle-wars", variables: { bots: 12 } });
  assert.equal(preview.bots, 12);
  // Pest Control bots log in aboard their own lander (its deck), not on the novice jetty.
  const landers = control("plan-preview", { id: "pest-control", variables: { novice: 0, intermediate: 5, veteran: 3 } });
  assert.equal(landers.bots, 8);
  const decks = control("plans").find((plan) => plan.id === "pest-control").rows.map((row) => [row.params.lander, row.location.x, row.location.y]);
  assert.deepEqual(decks, [["novice", 2661, 2639], ["intermediate", 2640, 2644], ["veteran", 2634, 2653]]);
});
