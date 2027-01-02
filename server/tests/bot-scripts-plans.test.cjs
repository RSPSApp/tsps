// bot plans (plugins/player-sdk/plan/Plans.PlayerSdk.js) through the control surface,
// Run after `yarn build`: node --test tests/bot-scripts-plans.test.cjs

const assert = require("node:assert/strict");
const { test, beforeEach } = require("node:test");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
require("./helpers/sdk-core.cjs"); // the build's core API, bound for the SDK as PlayerSdk does
const Control = require("../plugins/bots/Control.Bots");
const Host = require("../plugins/bots/Host.Bots");
const Plans = require("../plugins/player-sdk/plan/Plans.PlayerSdk");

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
  Host.host.scripts = new Map([["gather", {}], ["roam", {}]]);
  return api;
}

const control = (action, args = {}) => {
  const event = { action, ...args };
  Control.answer(event);
  if (event.error) throw new Error(event.error);
  return event.result;
};

beforeEach(setup);

test("default plans are listed", () => {
  const ids = control("plans").map((plan) => plan.id);
  for (const id of ["castle-wars", "wilderness-pvp"]) assert.ok(ids.includes(id), id);
});

function exchangePlan() {
  const plan = Plans.get("wilderness-pvp");
  return { ...plan, rows: plan.rows.find(row => row.id === "grand-exchange").rows };
}

test("edited hotspots keep their outline and wait for a player near the drawn tiles", t => {
  Host.host.scripts.set("pvp_fighter", {});
  const spawnArea = { name: "Corner", polygon: [[3000,3500],[3100,3500],[3100,3503],[3003,3503],[3003,3600],[3000,3600]], z: 1 };
  const row = { script: "pvp_fighter", count: 3, near: "wilderness-hotspot", spawnArea };
  const plan = { id: "drawn", name: "Drawn", rows: [row] };
  control("plan-save", { plan });
  assert.deepEqual(Plans.get(plan.id).rows[0].spawnArea, spawnArea);
  const rect = { minX: 3090, maxX: 3100, minY: 3530, maxY: 3540, z: 0 };
  const normalize = area => Plans.normalize({ ...plan, rows: [{ ...row, spawnArea: area }] });
  assert.deepEqual(Plans.expand(normalize(rect), {})[0].location, { x: 3095, y: 3535, z: 0 });
  assert.throws(() => normalize({ ...rect, maxX: 12000 }), /65,536/);
  assert.throws(() => normalize({ polygon: [], z: 0 }), /polygon/);
  const spots = require("../plugins/player-sdk/plan/pvp/Hotspots.PlanPvp");
  const draw = spots.polygonSpawns;
  t.mock.method(spots, "polygonSpawns", (area, count) => draw(area, count, {
    client: { queries: { wildernessTile: tile => tile.x === 3000, tileBlocked: () => false } },
    data: { cache: { water: () => false } },
  }));
  control("plan-deploy", { id: plan.id });
  const player = { x: 3099, y: 3599, z: 1 };
  const world = { realPlayersInWilderness: () => [], realPlayers: () => [player], location: p => p,
    log: (_, e) => assert.fail(e.error) };
  const deps = { deployBots: ({ location, params }) => {
    spawned.push({ location, params });
    return { spawned: ["Bot" + spawned.length] };
  } };
  Plans.keepPlans(world, deps);
  assert.equal(spawned.length, 0);
  player.x = 3000;
  Plans.keepPlans(world, deps);
  assert.equal(spawned.length, 3);
  for (const { location, params } of spawned) {
    assert.equal(location.x, 3000);
    assert.equal(location.z, 1);
    assert.ok(spots.hotspotContainsLocation({ area: params.patrolArea }, location));
  }
});

test("Grand Exchange fills only near players on PvP worlds and clears after a minute", async t => {
  const { core } = require("./helpers/sdk-core.cjs");
  const { RegionManager } = require("../dist/game/collision/RegionManager");
  await require("../dist/game/cache/CachePipeline").CachePipeline.initialize(path.resolve(__dirname, ".."));
  RegionManager.init();
  const zones = core.WorldDefinition.WORLD_ZONE_BOUNDARIES;
  const originalZones = { pvp: zones.pvp, safe: zones.safe };
  t.after(() => Object.assign(zones, originalZones));
  zones.pvp = [new core.Boundary(3140, 3190, 3465, 3515, 0)];
  zones.safe = [core.WorldDefinition.polygonBoundary(core.WorldDefinition.parseWorldZone(require("../docs/agents/grand-exchange-safe-zone.json")))];
  Host.host.scripts.set("pvp_fighter", {});
  const deployed = control("plan-deploy", { id: "wilderness-pvp" });
  assert.deepEqual(deployed.problems, []);
  assert.equal(deployed.bots.length, 0);
  const player = { x: 3164, y: 3490, z: 0 };
  let pvp = false;
  const world = { realPlayersInWilderness: () => [], realPlayers: () => [player], worldTag: tag => tag === "pvp" && pvp,
    location: p => p, playerNamed: name => spawned.find(bot => bot.name === name), log: (_, e) => assert.fail(e.error) };
  const deps = { deployBots: ({ count, script, location }) => {
    const name = "GE" + spawned.length;
    spawned.push({ name, script, at: location });
    return { spawned: [name] };
  }, removeBot: name => removed.push(name) };
  Plans.keepPlans(world, deps, 0);
  assert.equal(spawned.length, 0);
  pvp = true;
  player.x += 33;
  Plans.keepPlans(world, deps, 1000);
  assert.equal(spawned.length, 0);
  player.x--;
  Plans.keepPlans(world, deps, 2000);
  assert.equal(spawned.length, 84);
  assert.equal(new Set(spawned.map(bot => JSON.stringify(bot.at))).size, 84);
  player.x++;
  Plans.keepPlans(world, deps, 63000);
  assert.equal(removed.length, 84);
  const rows = Plans.expand(exchangePlan(), {});
  assert.deepEqual(rows.map(r => [r.params.engagement, r.count]), [["wait for attack", 72], ["stand and seek", 12]]);
  const hotspot = require("../plugins/player-sdk/plan/pvp/Hotspots.PlanPvp");
  for (const { script, at } of spawned) {
    assert.equal(script, "pvp_fighter");
    assert.ok(hotspot.hotspotContainsLocation(hotspot.getWildernessHotspot("grand_exchange"), at));
    const tile = new core.Location(at.x, at.y, at.z);
    assert.ok(!zones.safe.some(b => b.inside(tile)) && !RegionManager.blocked(tile));
  }
});

test("Exchange density supports Empty through Mayhem and caps free worlds at Busy", t => {
  const plan = exchangePlan();
  const original = process.env;
  t.after(() => { process.env = original; });
  for (const multiplier of [0, 1, 2]) {
    const saved = Plans.normalize({ ...plan, rows: plan.rows.map(row => ({ ...row, count: row.count * multiplier })) });
    for (const premium of ["0", "1"]) {
      process.env = { ...original, BROWSER_HOST: "1", BROWSER_HOST_PREMIUM: premium };
      const rows = Plans.expand(saved, {});
      assert.equal(rows.reduce((n, row) => n + row.count, 0), premium === "1" ? 84 * multiplier : multiplier ? 20 : 0);
    }
  }
});

test("save, deploy where the admin stands, stop: bots log out", () => {
  const plan = {
    id: "market", name: "Market day",
    rows: [
      { script: "roam", count: 3, params: {}, prefix: "Shopper" },
      { script: "gather", count: 2, params: { routine: "oak_trees" }, location: { x: 3164, y: 3416, z: 0 } },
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
  assert.equal(deployed.instance, "market_1", "a deploy is a copy of the plan with a name of its own");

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
  control("plan-delete", { id: "castle-wars" });
  control("plan-save", { plan: { id: "kept", rows: [{ script: "roam", count: 1 }] } });
  const file = Plans._state.file;
  Plans.reset();
  Plans._state.file = file;
  const ids = control("plans").map((plan) => plan.id);
  assert.ok(!ids.includes("castle-wars"));
  assert.ok(ids.includes("kept"));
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
  assert.deepEqual(runs.map((run) => [run.username, run.id, run.origin]), [["Ann", "roam", "plan:crew_1"], ["Bob", "roam", "plan:crew_1"]]);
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
    rows: [{ script: "roam", count: "$skillers", params: { radius: 4, mode: "$mode" } }, { script: "gather", count: "$skillers", params: {} }],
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

test("plan-preview: rows with variables filled in, the bots that would log in, what would stop it; nothing starts", () => {
  setup();
  control("plan-save", { plan: {
    id: "pv", name: "Preview",
    variables: { n: { type: "number", default: 3, min: 0, max: 10 } },
    rows: [{ script: "roam", count: "$n", params: { radius: 4 } }, { script: "gather", count: 2, params: {}, location: { x: 5, y: 5, z: 0 } }],
  } });
  const ok = control("plan-preview", { id: "pv", location: { x: 1, y: 1, z: 0 }, variables: { n: "5" } });
  assert.equal(ok.ok, true);
  assert.equal(ok.bots, 7);
  assert.deepEqual(ok.rows.map((row) => [row.script, row.count, row.where]), [["roam", 5, { x: 1, y: 1, z: 0 }], ["gather", 2, { x: 5, y: 5, z: 0 }]]);
  assert.equal(spawned.length, 0, "previewing logs nobody in");
  assert.equal(control("plan-preview", { id: "pv" }).problems.length, 1, "a row with no place to log in");
  control("plan-deploy", { id: "pv", location: { x: 1, y: 1, z: 0 } });
  assert.deepEqual(control("plan-preview", { id: "pv", location: { x: 1, y: 1, z: 0 } }).problems, [], "a deployed plan can be deployed again");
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
    core: { World: { getPlayers: () => ({ spaceLeft: () => 2049 }), getAddPlayerQueue: () => [] } },
    realPlayersInWilderness: () => players,
    location: (handle) => handle.at ?? where.get(handle.name),
    playerNamed: (name) => (where.has(name) ? { name } : null),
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

test("a solo plan (one bot) runs on one player; a plan of several bots does not take the argument", () => {
  const api = setup();
  const runs = [];
  api.onCustomEvent("sdk:run-script", (event) => {
    runs.push(event);
    event.execution = { params: event.params, summary: () => ({ status: "running" }) };
  });
  // Every script has a solo plan of its own, named <script>_solo.
  const roamSolo = control("plans").find((plan) => plan.id === "roam_solo");
  assert.equal(roamSolo.solo, true);
  assert.deepEqual(roamSolo.rows.map((row) => [row.script, row.count]), [["roam", 1]]);
  const deployed = control("plan-deploy", { id: "roam_solo", players: ["Ann"] });
  assert.deepEqual(deployed.players, ["Ann"]);
  assert.deepEqual(deployed.bots, []);
  assert.deepEqual(runs.map((run) => [run.username, run.id]), [["Ann", "roam"]]);
  assert.deepEqual(spawned, [], "no new bots are logged in");
  assert.throws(() => control("plan-deploy", { id: "roam_solo", players: ["Ann", "Bob"] }), /solo: name exactly one player/);
  control("plan-stop", { id: "roam_solo" });
  // Several bots (two rows, or a count above 1) or a plan that fills itself have no such argument.
  control("plan-save", { plan: { id: "duo", name: "Duo", rows: [
    { script: "roam", count: 2, params: { radius: 5 } },
    { script: "gather", count: 1, params: { routine: "oak_trees" } },
  ] } });
  assert.equal(control("plans").find((plan) => plan.id === "duo").solo, false);
  assert.throws(() => control("plan-players", { id: "duo", players: ["Ann", "Bob", "Cy"] }), /only a solo plan/);
  assert.throws(() => control("plan-deploy", { id: "duo", players: ["Ann"] }), /only a solo plan/);
  control("plan-save", { plan: { id: "hunt", name: "Hunt", rows: [{ script: "roam", count: 1, near: "wilderness-players" }] } });
  assert.throws(() => control("plan-players", { id: "hunt", players: ["Ann"] }), /only a solo plan/);
  assert.equal(control("plans").find((plan) => plan.id === "hunt").solo, false);
  // A script on several players is one solo plan per player (the script runs on each one, one brain each).
  assert.equal(control("script-run", { script: "roam", players: ["Ann", "Bob"] }).players.length, 2, "several names: one solo run each");
  assert.equal(control("play-many", { players: ["Ann", "Bob"], script: "roam" }).played.length, 2);
});

test("the default minigame plans name real scripts and parameters, with the bot count as a variable", () => {
  const { castleWars } = require("../plugins/bots/bot-scripts/minigames/CastleWars.BotScripts");
  const { soulWars } = require("../plugins/bots/bot-scripts/minigames/SoulWars.BotScripts");
  const { pestControl } = require("../plugins/bots/bot-scripts/minigames/PestControl.BotScripts");
  const { lastManStanding } = require("../plugins/bots/bot-scripts/minigames/LastManStanding.BotScripts");
  const { bountyHunter } = require("../plugins/bots/bot-scripts/minigames/BountyHunter.BotScripts");
  const real = new Map([castleWars, soulWars, pestControl, lastManStanding, bountyHunter].map((script) => [script.id, script]));
  const ids = ["castle-wars", "soul-wars", "pest-control", "last-man-standing", "bounty-hunter"];
  for (const plan of control("plans").filter((entry) => ids.includes(entry.id))) {
    const counts = plan.id === "pest-control" ? ["novice", "intermediate", "veteran"] : plan.id === "last-man-standing" ? ["casual", "competitive"] : plan.id === "castle-wars" ? ["doormen", "guards", "runners", "attackers"] : plan.id === "bounty-hunter" ? ["perBand"] : ["bots"];
    for (const name of counts) assert.ok(plan.variables[name], `${plan.id} has a ${name} variable`);
    for (const row of plan.rows) {
      const script = real.get(row.script);
      assert.ok(script, `${plan.id}: ${row.script} is a script`);
      for (const key of Object.keys(row.params ?? {})) assert.ok(script.params[key], `${plan.id}: ${row.script} has a ${key} parameter`);
    }
  }
  assert.deepEqual(ids.filter((id) => !control("plans").some((plan) => plan.id === id)), []);
  // Each names its trigger: a run waits for it (the .env runs all five at startup).
  assert.ok(control("plans").filter((plan) => ids.includes(plan.id)).every((plan) => plan.trigger?.id));
  // Castle Wars covers the whole game: a row for each team and role, 30 a team (a busy world) unless set.
  const game = control("plan-preview", { id: "castle-wars" });
  const sara = [["saradomin", "doorman", 1], ["saradomin", "guard", 5], ["saradomin", "flag", 6], ["saradomin", "attacker", 18]];
  assert.deepEqual(game.rows.map((row) => [row.params.team, row.params.role, row.count]), [...sara, ...sara.map(([, role, count]) => ["zamorak", role, count])]);
  assert.equal(game.bots, 60);
  const preview = control("plan-preview", { id: "castle-wars", variables: { doormen: 0, guards: 1, runners: 1, attackers: 4 } });
  assert.equal(preview.bots, 12);
  // Pest Control bots log in aboard their own lander (its deck), not on the novice jetty.
  const landers = control("plan-preview", { id: "pest-control", variables: { novice: 0, intermediate: 5, veteran: 3 } });
  assert.equal(landers.bots, 8);
  const decks = control("plans").find((plan) => plan.id === "pest-control").rows.map((row) => [row.params.lander, row.location.x, row.location.y]);
  assert.deepEqual(decks, [["novice", 2661, 2639], ["intermediate", 2640, 2644], ["veteran", 2634, 2653]]);
});

test("a plan with a trigger runs waiting for it: a copy with no bots, side by side, stopped by name or all at once", () => {
  const control = (action, args = {}) => Control.actions[action](args);
  assert.ok(control("triggers").some((trigger) => trigger.id === "castle-wars-waiting"));
  const first = control("plan-deploy", { id: "castle-wars", variables: { attackers: "8", guards: "2" } });
  assert.equal(first.instance, "castle-wars_1");
  assert.equal(first.waiting, "castle-wars-waiting", "the plan's own trigger by default");
  assert.deepEqual(first.bots, [], "nothing logs in until the trigger fires");
  assert.equal(spawned.length, 0);
  const plan = () => control("plans").find((entry) => entry.id === "castle-wars");
  assert.deepEqual(plan().instances.map((entry) => [entry.name, entry.trigger.id, entry.trigger.ask, entry.variables.attackers]), [["castle-wars_1", "castle-wars-waiting", true, 8]]);
  assert.equal(plan().armed, undefined, "there is no armed state: a run is running or not");
  // Two identical runs just run side by side.
  const second = control("plan-deploy", { id: "castle-wars" });
  assert.equal(second.instance, "castle-wars_2");
  assert.deepEqual(Plans.triggered().map((entry) => entry.name), ["castle-wars_1", "castle-wars_2"]);
  // "now" ignores the trigger and logs the bots in at once; ask is the trigger's own unless given.
  const now = control("plan-deploy", { id: "castle-wars", trigger: "now", location: { x: 2440, y: 3089, z: 0 }, variables: { doormen: 0, guards: 0, runners: 0, attackers: 1 } });
  assert.equal(now.waiting, undefined);
  assert.equal(now.bots.length, 2, "one attacker a team");
  assert.equal(control("plan-deploy", { id: "soul-wars", ask: false }).waiting, "soul-wars-waiting");
  assert.equal(Plans.triggered().find((entry) => entry.name === "soul-wars_1").trigger.ask, false);
  assert.throws(() => control("plan-deploy", { id: "castle-wars", trigger: "nope" }), /No trigger 'nope'/);
  assert.throws(() => control("plan-deploy", { id: "castle-wars", players: ["Ann", "Bob", "Cy"], trigger: "lms-waiting" }), /run on players now/);
  // Stopping: one copy by its name, a plan's name stops all its copies, stop-all everything.
  assert.deepEqual(control("plan-stop", { id: "castle-wars_1" }).instances, ["castle-wars_1"]);
  assert.deepEqual(plan().instances.map((entry) => entry.name).sort(), ["castle-wars_2", "castle-wars_3"]);
  assert.deepEqual(control("plan-stop", { id: "castle-wars" }).instances.sort(), ["castle-wars_2", "castle-wars_3"]);
  const all = control("plan-stop-all");
  assert.deepEqual(all.instances, ["soul-wars_1"]);
  assert.deepEqual(Plans.triggered(), []);
  assert.throws(() => control("plan-stop", { id: "castle-wars" }), /not deployed/);
  // A plan with no trigger just runs; a trigger can be chosen for any plan.
  control("plan-save", { plan: { id: "cw-mine", rows: [{ script: "gather", count: 4, location: { x: 2440, y: 3089, z: 0 } }] } });
  assert.equal(control("plan-deploy", { id: "cw-mine" }).bots.length, 4, "no trigger: it runs at once");
  assert.equal(control("plan-deploy", { id: "cw-mine", trigger: "castle-wars-waiting" }).waiting, "castle-wars-waiting");
  assert.throws(() => control("plan-save", { plan: { id: "bad", rows: [{ script: "gather", count: 1 }], trigger: { id: "nope" } } }), /no trigger 'nope'/);
  const own = control("plan-save", { plan: { id: "cw-own", rows: [{ script: "gather", count: 4, location: { x: 2440, y: 3089, z: 0 } }], trigger: { id: "castle-wars-waiting", ask: true, question: "Bots?" } } });
  assert.deepEqual(own.trigger, { id: "castle-wars-waiting", ask: true, question: "Bots?" });
  assert.equal(own.instances.length, 0, "a saved plan does not run until someone runs it");
  control("plan-deploy", { id: "cw-own" });
  control("plan-delete", { id: "cw-own" });
  assert.ok(!Plans.triggered().some((entry) => entry.plan === "cw-own"), "a deleted plan's runs stop");
  // Runs are not saved: a restart starts only what the .env lists.
  const file = Plans._state.file;
  Plans.reset();
  Plans._state.file = file;
  assert.deepEqual(Plans.triggered(), []);
});

test("the agent MCP's bot_plan does everything with plans: save, get, update, preview, run, stop, delete, triggers", async () => {
  const registerSdkTools = require("../plugins/agent/mcp/Sdk.AgentMcp");
  const { z } = require("zod");
  const tools = new Map();
  const ctx = { tool: (name, _description, _schema, handler) => tools.set(name, handler), z, player: z.string(), find: () => ({}) };
  const emit = (name, event) => {
    if (name === "bots:control") Control.answer(event);
  };
  registerSdkTools(ctx, { emit });
  const plan = (args) => tools.get("bot_plan")(args);

  assert.ok((await plan({ op: "triggers" })).some((trigger) => trigger.id === "lms-waiting"));
  await tools.get("bot_plan")({ op: "save", plan: { id: "lms-crew", name: "LMS crew", rows: [{ script: "gather", count: 2, location: { x: 3141, y: 3635, z: 0 } }] } });
  const updated = await plan({ op: "update", id: "lms-crew", changes: {
    name: "LMS crowd", variables: { n: { type: "number", default: 3, min: 0, max: 9 } },
    rows: [{ script: "gather", count: "$n", location: { x: 3141, y: 3635, z: 0 } }], trigger: { id: "lms-waiting", ask: true },
  } });
  assert.equal(updated.name, "LMS crowd");
  assert.deepEqual(updated.trigger, { id: "lms-waiting", ask: true });
  const got = await plan({ op: "get", id: "lms-crew" });
  assert.equal(got.rows[0].count, "$n");
  assert.deepEqual(got.instances, []);
  const run = await tools.get("bot_plan")({ op: "run", id: "lms-crew", variables: { n: 5 } });
  assert.equal(run.waiting, "lms-waiting", "the plan's trigger: the run waits");
  assert.equal(run.variables.n, 5);
  const still = await plan({ op: "update", id: "lms-crew", changes: { description: "tuned", variables: { m: { type: "number", default: 1 } } } });
  assert.equal(still.instances[0].variables.n, 5, "an update does not change a running copy");
  assert.ok(still.variables.n && still.variables.m, "variables merge");
  const removedVar = await plan({ op: "update", id: "lms-crew", changes: { variables: { m: null } } });
  assert.equal(removedVar.variables.m, undefined, "a variable set to null is removed");
  await assert.rejects(plan({ op: "preview", id: "lms-crew", players: ["Ann"] }), /only a solo plan/, "a plan of several bots has no run-on-a-player argument");
  const solo = (await plan({ op: "get", id: "gather_solo" }));
  assert.equal(solo.solo, true, "every script has a solo plan of its own");
  assert.equal((await plan({ op: "preview", id: "gather_solo", players: ["Ann"] })).rows[0].players[0], "Ann");
  assert.equal((await plan({ op: "stop", id: "lms-crew" })).instances[0], "lms-crew_1");
  assert.equal((await tools.get("bot_plan")({ op: "run", id: "lms-crew", trigger: "now", location: { x: 3141, y: 3635, z: 0 } })).waiting, undefined);
  assert.deepEqual((await plan({ op: "stop_all" })).instances, ["lms-crew_1"]);
  // (Saved without the script check: this test loads no minigame scripts.)
  const pest = Plans.save(registerSdkTools.updatedPlan(await plan({ op: "get", id: "pest-control" }), { description: "busier" }));
  assert.equal(pest.description, "busier");
  await plan({ op: "delete", id: "lms-crew" });
  await assert.rejects(plan({ op: "get", id: "lms-crew" }), /No plan/);
});

test("the shipped plans (plans, one file each) are valid plans and name real triggers", () => {
  const Triggers = require("../plugins/player-sdk/plan/Triggers.PlayerSdk");
  const triggers = new Set(Triggers.list().map((trigger) => trigger.id));
  for (const plan of Plans.DEFAULTS) {
    const checked = Plans.normalize(plan, { triggers });
    assert.equal(checked.id, plan.id);
    if (plan.armed) assert.ok(plan.trigger, `${plan.id}: armed by itself needs a trigger`);
  }
});

test("a shipped plan is one self-describing file: named after its id, `requires` lists exactly its scripts, triggers and generators", () => {
  const fs = require("node:fs");
  const path = require("node:path");
  const folder = path.join(__dirname, "../plugins/bots/plans");
  const files = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => entry.isDirectory() ? files(path.join(dir, entry.name)) : [path.join(dir, entry.name)]);
  const all = files(folder);
  assert.ok(all.every((file) => file.endsWith(".json")), "only plan files in plans");
  assert.equal(all.length, Plans.DEFAULTS.length, "one plan per file, no duplicate ids");
  const generators = (value, out = new Set()) => {
    if (Array.isArray(value)) value.forEach((entry) => generators(entry, out));
    else if (value && typeof value === "object") for (const [key, entry] of Object.entries(value)) { if (key === "generate" && entry?.id) out.add(entry.id); generators(entry, out); }
    return out;
  };
  for (const file of all) {
    const plan = JSON.parse(fs.readFileSync(file, "utf8"));
    assert.equal(path.basename(file), `${plan.id}.json`, `${file} is named after its plan`);
    const expected = { scripts: [...new Set(plan.rows.map((row) => row.script).filter(Boolean))].sort() };
    if (plan.trigger) expected.triggers = [plan.trigger.id];
    if (generators(plan.rows).size) expected.generators = [...generators(plan.rows)].sort();
    assert.deepEqual(plan.requires, expected, `${plan.id}: requires`);
  }
});

test("every login is a plan's: a single script run is an automatic plan, listed while its bots play and stopped like any plan", () => {
  setup();
  const control = (action, args = {}) => Control.actions[action](args);
  const result = control("deploy", { script: "roam", count: 3, params: { radius: 4 }, location: { x: 3200, y: 3200, z: 0 }, source: "command" });
  assert.equal(result.spawned.length, 3);
  assert.match(result.plan, /^run-roam-\d+$/);
  const auto = control("plans").find((plan) => plan.id === result.plan);
  assert.ok(auto.auto, "an automatic plan");
  assert.equal(auto.source, "auto");
  assert.deepEqual(auto.rows[0].params, { radius: 4 });
  assert.equal(auto.deployed.bots.length, 3);
  control("plan-stop", { id: result.plan });
  assert.equal(removed.length, 3);
  assert.ok(!control("plans").some((plan) => plan.id === result.plan), "gone with its bots");
  // Its bots logging out some other way end it too.
  const second = control("deploy", { script: "roam", count: 1, location: { x: 3200, y: 3200, z: 0 } });
  Plans.forget(second.spawned[0]);
  assert.ok(!control("plans").some((plan) => plan.id === second.plan));
  // More than one row holds (a stress test) takes several rows.
  const big = control("deploy", { script: "roam", count: 150, location: { x: 3200, y: 3200, z: 0 } });
  assert.equal(big.spawned.length, 150);
  assert.equal(control("plans").find((plan) => plan.id === big.plan).rows.length, 2);
});

test("player rows set players up and/or run a script on them: real players and yourself, through a plan", () => {
  const api = setup();
  const setUps = [];
  const played = [];
  api.core.World = { getPlayerByName: (name) => (["Ann", "Me"].includes(name) ? { getUsername: () => name, getLocation: () => ({ getX: () => 1, getY: () => 2, getZ: () => 0 }) } : null) };
  const Plan = require("../plugins/player-sdk/plan/Plan.PlayerSdk");
  api.onCustomEvent("sdk:run-script", (event) => {
    played.push(event.username);
    event.execution = { params: event.params };
  });
  const control = (action, args = {}) => Control.actions[action](args);
  // The host applies the setup (accounts/setup); recorded here.
  const host = Plan._host();
  const hostSetup = host.setup;
  host.setup = ({ username, setup: given }) => setUps.push([username, given]);
  try {
    const onlySetup = control("script-run", { players: ["Ann", "Me"], setup: { skills: { attack: 50 } } });
    assert.deepEqual(onlySetup.setUp, ["Ann", "Me"]);
    assert.equal(setUps.length, 2);
    assert.deepEqual(played, [], "no script, nothing runs");
    const both = control("script-run", { script: "roam", players: ["Me"], setup: { skills: { attack: 60 } }, params: { radius: 2 } });
    assert.deepEqual(both.players, ["Me"]);
    assert.deepEqual(played, ["Me"]);
    assert.equal(setUps.length, 3, "set up first, then the script runs");
    assert.throws(() => control("script-run", { players: ["Ann"] }), /Name a script/);
  } finally {
    host.setup = hostSetup;
  }
});

test("a single script run with a trigger is an automatic plan that waits and takes its place from the trigger's plan", () => {
  setup();
  Host.host.scripts = new Map([["gather", {}], ["roam", { params: { radius: { type: "number", default: 6, label: "Radius" } } }]]);
  const control = (action, args = {}) => Control.actions[action](args);
  control("plan-save", { plan: { id: "cw-roam", rows: [{ script: "roam", count: 6, location: { x: 2440, y: 3089, z: 0 }, params: { radius: 2 } }], trigger: { id: "castle-wars-waiting", ask: true } } });
  const choices = control("script-triggers", { script: "roam" });
  assert.equal(choices[0].id, "castle-wars-waiting");
  assert.equal(choices[0].plan, "cw-roam");
  const run = control("script-run", { script: "roam", params: { radius: 3 }, trigger: "castle-wars-waiting" });
  assert.ok(run.ok);
  assert.equal(run.waiting, "castle-wars-waiting");
  assert.equal(run.spawned.length, 0, "nothing logs in until the trigger fires");
  const plan = control("plans").find((entry) => entry.id === run.plan);
  assert.ok(plan.auto, "an automatic plan, listed while it runs");
  assert.deepEqual(plan.rows[0].location, { x: 2440, y: 3089, z: 0 }, "the trigger's plan gives the place");
  assert.equal(plan.rows[0].count, 6);
  assert.deepEqual(plan.rows[0].params, { radius: 3 });
  assert.deepEqual(plan.trigger, { id: "castle-wars-waiting", ask: true });
  // The same script run twice runs twice, side by side.
  const again = control("script-run", { script: "roam", trigger: "castle-wars-waiting", ask: false });
  assert.notEqual(again.plan, run.plan);
  assert.equal(Plans.triggered().find((entry) => entry.plan === again.plan).trigger.ask, false);
  // Stopping the run removes its automatic plan too.
  control("plan-stop", { id: run.instance });
  assert.ok(!control("plans").some((entry) => entry.id === run.plan));
  control("plan-stop-all");
  assert.deepEqual(Plans.triggered(), []);
});

test("a trigger copied from a hotspot plan keeps the polygon spawn rule", () => {
  setup();
  Host.host.scripts = new Map([["pvp_fighter", {}]]);
  const control = (action, args) => Control.actions[action](args);
  const trigger = "castle-wars-waiting";
  control("plan-save", { plan: { id: "fighters", rows: [{ script: "pvp_fighter", count: 3, spawnHotspot: "grand_exchange" }], trigger: { id: trigger } } });
  const run = control("script-run", { script: "pvp_fighter", trigger });
  assert.equal(Plans.triggered().find(entry => entry.plan === run.plan).rows[0].spawnHotspot, "grand_exchange");
  control("plan-stop-all", {});
});

test("a single script run with a trigger copies every row of the trigger's plan that runs it (each lander, each mode)", () => {
  setup();
  Host.host.scripts = new Map([["lander", { params: { lander: { type: "string", default: "novice" }, radius: { type: "number", default: 6 } } }]]);
  const control = (action, args = {}) => Control.actions[action](args);
  const place = { x: 2660, y: 2640, z: 0 };
  control("plan-save", { plan: { id: "pest-x", variables: { vet: { type: "number", default: 0, min: 0, max: 10 } }, rows: [
    { script: "lander", count: 5, location: place, params: { lander: "novice" } },
    { script: "lander", count: 7, location: place, params: { lander: "intermediate" } },
    { script: "lander", count: "$vet", location: place, params: { lander: "veteran" } },
  ], trigger: { id: "castle-wars-waiting", ask: true } } });
  const run = control("script-run", { script: "lander", params: { radius: 3 }, count: 99, trigger: "castle-wars-waiting" });
  const rows = control("plans").find((entry) => entry.id === run.plan).rows;
  assert.deepEqual(rows.map((row) => [row.params.lander, row.count, row.params.radius]), [["novice", 5, 3], ["intermediate", 7, 3]]);
  control("plan-stop", { id: run.instance });
});

test("plan parameters: every row's script parameters next to the plan's own, with where each value comes from", () => {
  setup();
  Host.host.scripts = new Map([["gather", { params: {} }], ["roam", { name: "Roam", params: { radius: { type: "number", default: 6, label: "Radius" }, run: { type: "boolean", default: false } } }]]);
  const control = (action, args = {}) => Control.actions[action](args);
  control("plan-save", { plan: { id: "mixed", variables: { r: { type: "number", default: 9 }, n: { type: "number", default: 2 } }, rows: [{ script: "roam", count: "$n", params: { radius: "$r" } }, { script: "gather", count: 1 }] } });
  const [roam, skilling] = control("plan-parameters", { id: "mixed", variables: { r: 4 } });
  assert.equal(roam.name, "Roam");
  assert.equal(roam.count, 2);
  assert.equal(roam.countVariable, "n");
  assert.deepEqual(roam.params.map((p) => [p.key, p.value, p.variable, p.set]), [["radius", 4, "r", true], ["run", false, null, false]]);
  assert.deepEqual(skilling.params, []);
  const changed = control("plan-parameters", { id: "mixed", rows: [{ script: "roam", count: 3, params: { radius: 1, run: true } }] });
  assert.deepEqual(changed[0].params.map((p) => p.value), [1, true]);
});

test("the agent MCP's bot_plan op run runs and sets up one script, now or waiting for a trigger, through plans", async () => {
  setup();
  const registerSdkTools = require("../plugins/agent/mcp/Sdk.AgentMcp");
  const { z } = require("zod");
  const tools = new Map();
  const ctx = { tool: (name, _description, _schema, handler) => tools.set(name, handler), z, player: z.string(), find: () => ({}) };
  registerSdkTools(ctx, { emit: (name, event) => name === "bots:control" && Control.answer(event) });
  assert.ok(!tools.has("setup_player") && !tools.has("deploy_bots") && !tools.has("run_script_on_players") && !tools.has("run_script") && !tools.has("bot_script") && !tools.has("set_bot_routine") && !tools.has("list_bot_scripts"), "one tool for one script, run or armed");
  const script = (args) => tools.get("bot_plan")({ op: "run", params: {}, ...args });
  const ran = await script({ script: "roam", count: 2, location: { x: 1, y: 1, z: 0 } });
  assert.equal(ran.bots.length, 2);
  assert.ok((await tools.get("list_bot_plans")({})).some((plan) => plan.id === ran.plan));
  await tools.get("bot_plan")({ op: "stop", id: ran.plan });
  await assert.rejects(script({ script: "roam" }), /Give player\(s\), or count and location/);
  control("plan-save", { plan: { id: "cw-roam", rows: [{ script: "roam", count: 4, location: { x: 2440, y: 3089, z: 0 } }], trigger: { id: "castle-wars-waiting" } } });
  assert.equal((await tools.get("bot_plan")({ op: "triggers", script: "roam" }))[0].id, "castle-wars-waiting");
  const waiting = await script({ script: "roam", trigger: "castle-wars-waiting", ask: true });
  assert.equal(waiting.waiting, "castle-wars-waiting");
  assert.equal(Plans.triggered().find((entry) => entry.plan === waiting.plan).trigger.ask, true);
  await tools.get("bot_plan")({ op: "stop", id: waiting.instance });
  const got = await tools.get("bot_plan")({ op: "get", id: "cw-roam" });
  assert.equal(got.parameters[0].script, "roam", "get includes every row's script parameters");
});

test("a script's account setup is its default plan: default-<script> holds it, the row's own goes on top, players only ask for it", () => {
  const fs = require("node:fs");
  const path = require("node:path");
  const Plan = require("../plugins/player-sdk/plan/Plan.PlayerSdk");
  const root = path.join(__dirname, "../plugins/bots/bot-scripts");
  const files = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(path.join(dir, e.name)) : [path.join(dir, e.name)]));
  const sources = files(root).filter((f) => f.endsWith(".js"));
  const ids = new Set(sources.flatMap((f) => [...fs.readFileSync(f, "utf8").matchAll(/^\s+id: "([a-z_]+)",/gm)].map((m) => m[1])));
  for (const f of sources) assert.doesNotMatch(fs.readFileSync(f, "utf8"), /^  setup\s*[:(]/m, `${path.basename(f)} has no setup of its own`);
  const defaults = Plans.list().filter((plan) => plan.id.startsWith("default-"));
  assert.ok(defaults.length >= 4);
  for (const plan of defaults) assert.ok(ids.has(plan.rows[0].script), `${plan.id} names a script that exists`);
  Host.host.scripts = new Map([["pvp_fighter", { params: {} }], ["bounty_hunter", { params: {} }], ["last_man_standing", { params: { mode: { type: "choice", default: "casual" } } }]]);
  const fighter = Plan.expandSetup({ script: "pvp_fighter", params: {} })[0];
  assert.deepEqual(fighter.quests, { all: "complete" });
  assert.equal(fighter.postQuestEquipment, true);
  assert.deepEqual(Plan.expandSetup({ script: "pvp_fighter", params: {}, players: true }), []);
  const draw = { postQuestEquipment: true, quests: { all: "complete" }, pvpKit: { band: null, game: "bounty_hunter", index: null, profile: null, style: null } };
  const coins = [{ inventory: [["Coins", 300000]] }, draw];
  assert.deepEqual(Plan.expandSetup({ script: "bounty_hunter", params: {} }), coins, "the script's default plan (coins, quests and the plan's kit draw)");
  assert.deepEqual(Plan.expandSetup({ script: "last_man_standing", params: {} }), []);
  assert.equal(Plan.expandSetup({ script: "last_man_standing", params: { mode: "highstakes" } })[0].skills.agility, 70);
  assert.deepEqual(Plan.expandSetup({ script: "roam", params: {}, setup: { skills: { attack: 5 } } }), [{ skills: { attack: 5 } }], "no default plan: the row's own");
  assert.deepEqual(Plan.expandSetup({ script: "bounty_hunter", params: {}, setup: { skills: { attack: 5 } } }), [...coins, { skills: { attack: 5 } }], "the row goes on top");
  assert.deepEqual(Plan.expandSetup({ script: "bounty_hunter", params: {}, players: true }), [], "players ask for it");
  assert.deepEqual(Plan.expandSetup({ script: "bounty_hunter", params: {}, players: true, setup: ["default", { skills: { attack: 5 } }] }), [...coins, { skills: { attack: 5 } }]);
  assert.throws(() => require("../plugins/player-sdk/runtime/Script.PlayerSdk").defineBotScript({ id: "x", name: "x", setup: {}, run() {} }), /no setup/);
});

test("a plan deployed again is a copy of its own: market_1, market_2; stopping a plan stops every copy", () => {
  control("plan-save", { plan: { id: "market", name: "Market day", rows: [{ script: "roam", count: 2, params: {}, prefix: "M" }] } });
  const at = { x: 3200, y: 3200, z: 0 };
  const first = control("plan-deploy", { id: "market", location: at });
  const second = control("plan-deploy", { id: "market", location: at });
  assert.deepEqual([first.instance, second.instance], ["market_1", "market_2"]);
  assert.notDeepEqual(first.bots, second.bots);
  const plan = control("plans").find((entry) => entry.id === "market");
  assert.deepEqual(plan.instances.map((entry) => entry.name), ["market_1", "market_2"]);
  assert.equal(plan.deployed.bots.length, 4, "deployed is every copy together");
  assert.deepEqual(control("plan-stop", { id: "market_1" }).removed, first.bots, "a copy stops by its own name");
  assert.deepEqual(control("plans").find((entry) => entry.id === "market").instances.map((entry) => entry.name), ["market_2"]);
  assert.equal(control("plan-deploy", { id: "market", location: at }).instance, "market_1", "a freed name is used again");
  const stopped = control("plan-stop", { id: "market" });
  assert.deepEqual(stopped.instances.sort(), ["market_1", "market_2"], "a plan's name stops all its copies");
  assert.throws(() => control("plan-stop", { id: "market" }), /not deployed/);
});

test("a local panel restart uses the latest saved plans, including an empty list", (t) => {
  const Bots = require("../plugins/bots/Startup.Bots");
  const env = process.env;
  t.after(() => { process.env = env; });
  process.env = { ...env, TSPS_WORLD_ADMIN_SOCKET: "test", BOT_PLANS_RUN: "castle-wars" };
  const root = path.resolve(__dirname, "../../.env");
  const server = path.resolve(__dirname, "../.env");
  const contents = new Map([[root, "BOT_PLANS_RUN=wilderness-pvp"], [server, "PORT=1234"]]);
  const read = fs.readFileSync;
  t.mock.method(fs, "readFileSync", (file, ...args) => contents.get(file) ?? read(file, ...args));
  assert.deepEqual(Bots.startupPlans().run, [{ id: "wilderness-pvp", now: false }]);
  assert.equal(process.env.BOT_PLANS_RUN, "wilderness-pvp", "the panel sees the same plans as the server");
  contents.set(server, "BOT_PLANS_RUN=");
  assert.deepEqual(Bots.startupPlans().run, [], "server settings take precedence, even when disabled");
  delete process.env.TSPS_WORLD_ADMIN_SOCKET;
  process.env.BOT_PLANS_RUN = "castle-wars";
  assert.deepEqual(Bots.startupPlans().run, [{ id: "castle-wars", now: false }]);
});

test("the .env runs plans by id with their default variables: BOT_PLANS_RUN, id:now, twice for two copies", () => {
  const Bots = require("../plugins/bots/Startup.Bots");
  const ids = (run) => run.map((entry) => entry.now ? `${entry.id}:now` : entry.id);
  assert.deepEqual(ids(Bots.startupPlans({}).run), Bots.DEFAULT_RUN, "the five minigame plans unless set");
  assert.deepEqual(ids(Bots.startupPlans({ BOT_PLANS_RUN: "castle-wars, Soul-Wars, wilderness-pvp:now, castle-wars" }).run), ["castle-wars", "soul-wars", "wilderness-pvp:now", "castle-wars"]);
  assert.deepEqual(Bots.startupPlans({ BOT_PLANS_RUN: "" }).run, [], "set empty: none");
  // The old names still work: armed ones wait for their trigger, deployed ones run now.
  const legacy = Bots.startupPlans({ BOT_PLANS_ARMED: "castle-wars", BOT_PLANS_DEPLOYED: "wilderness-pvp" });
  assert.deepEqual([ids(legacy.run), legacy.legacy], [["castle-wars", "wilderness-pvp:now"], true]);
  // Each starts as a copy of its own, waiting for its trigger; two entries are two copies side by side.
  for (const { id, now } of Bots.startupPlans({ BOT_PLANS_RUN: "castle-wars,castle-wars,soul-wars" }).run) control("plan-deploy", { id, source: "startup", ...(now ? { trigger: "now" } : {}) });
  assert.deepEqual(Plans.triggered().map((entry) => entry.name), ["castle-wars_1", "castle-wars_2", "soul-wars_1"]);
  assert.throws(() => control("plan-deploy", { id: "nope", source: "startup" }), /No plan 'nope'/);
});

test("only plans have categories; every shipped plan has one; a script's solo plan is named <script>_solo", () => {
  const fs = require("node:fs");
  const path = require("node:path");
  const shipped = Plans.DEFAULTS;
  for (const plan of shipped) assert.ok(Plans.CATEGORIES.includes(plan.category), `${plan.id} has a category`);
  const solos = shipped.filter((plan) => plan.id.endsWith("_solo"));
  assert.ok(solos.length >= 10);
  for (const plan of solos) {
    assert.equal(plan.rows.length, 1);
    assert.equal(plan.rows[0].count, 1);
    assert.equal(plan.id, `${plan.rows[0].script}_solo`, "named after its script");
  }
  // A script file declares no `group`: the category is the plan's.
  const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? walk(path.join(dir, entry.name)) : [path.join(dir, entry.name)]));
  for (const file of walk(path.join(__dirname, "../plugins/bots/bot-scripts")).filter((name) => name.endsWith(".js"))) {
    assert.ok(!/^\s*group: "/m.test(fs.readFileSync(file, "utf8")), `${path.basename(file)} has no group`);
  }
  assert.throws(() => Plans.normalize({ id: "x", rows: [{ script: "roam", count: 1 }], category: "nonsense" }), /category must be one of/);
});

test("plan-params changes a run's script parameters live: its bots, and the rows a trigger logs later bots in with; the saved plan stays", () => {
  setup();
  const control = (action, args = {}) => Control.actions[action](args);
  const Scripts = require("../plugins/player-sdk/runtime/Script.PlayerSdk");
  const roam = Scripts.defineBotScript({ id: "roam_params", name: "Roam", params: { radius: { type: "number", default: 1, min: 0, max: 99 } }, style: "tick", tick() {} });
  const players = new Map();
  Host.entryOf = (name) => {
    if (!players.has(name)) {
      const attrs = {};
      players.set(name, { username: name, script: roam, player: {
        getUsername: () => name, getLocation: () => ({ getX: () => 1, getY: () => 1, getZ: () => 0 }),
        getAttribute: (key) => attrs[key], setAttribute: (key, value) => { attrs[key] = value; },
      } });
    }
    return players.get(name);
  };
  const ran = control("script-run", { script: "roam", params: { radius: 2 }, count: 2, location: { x: 3200, y: 3200, z: 0 }, source: "test" });
  const result = control("plan-params", { id: ran.plan, params: { radius: 9 } });
  assert.deepEqual(result.runs, [ran.plan]);
  assert.equal(result.changed.length, 2, "both bots' scripts start again");
  for (const bot of result.changed) assert.equal(Host.entryOf(bot).player.getAttribute("bots:params").radius, 9);
  assert.equal(control("plans").find((plan) => plan.id === ran.plan).rows[0].params.radius, 2, "the plan as saved is unchanged");
  const one = control("plan-params", { id: ran.plan, params: { radius: 4 }, bots: [result.changed[0]] });
  assert.deepEqual(one.changed, [result.changed[0]]);
  assert.throws(() => control("plan-params", { id: "no-such-run_1", params: {} }), /No run/);
  // a run waiting for its trigger carries the new values for the bots it logs in later
  const waiting = control("script-run", { script: "roam", params: { radius: 2 }, trigger: "castle-wars-waiting", location: { x: 2440, y: 3089, z: 0 }, source: "test" });
  control("plan-params", { id: waiting.plan, params: { radius: 6 } });
  assert.equal(Plans.triggered().find((entry) => entry.name === waiting.instance || entry.plan === waiting.plan).rows[0].params.radius, 6);
});

test("bot_plan op run runs a plan you give without saving it, and bot_plan op save keeps a run (its live-changed rows included) under a name", async () => {
  setup();
  const registerSdkTools = require("../plugins/agent/mcp/Sdk.AgentMcp");
  const { z } = require("zod");
  const tools = new Map();
  registerSdkTools({ tool: (name, _d, _s, handler) => tools.set(name, handler), z, player: z.string(), find: () => ({}) }, { emit: (name, event) => name === "bots:control" && Control.answer(event) });
  const near = await tools.get("bot_plan")({ op: "run", plan: { id: "near", rows: [{ script: "roam", near: "wilderness-players", density: "quiet" }] } });
  assert.ok(near.ok && !near.bots.length);
  assert.ok(Plans.list().some((plan) => plan.id === near.instance), "waiting for the first occupied region");
  await tools.get("bot_plan")({ op: "stop", id: near.instance });
  const roamRow = (count, radius) => ({ script: "roam", count, params: { radius }, location: { x: 3200, y: 3200, z: 0 } });
  const ran = await tools.get("bot_plan")({ op: "run", plan: { id: "swarm", rows: [roamRow(2, 3), roamRow(1, 5)], category: "tools" }, params: {} });
  assert.equal(ran.bots.length, 3, "all rows log in");
  assert.match(ran.instance, /^run-swarm-\d+$/);
  const listed = await tools.get("list_bot_plans")({});
  assert.ok(listed.some((entry) => entry.id === ran.plan && entry.source === "auto"), "listed while it runs");
  assert.ok(!(await tools.get("list_bot_plans")({})).some((entry) => entry.id === "swarm"), "nothing is saved by running");
  await assert.rejects(tools.get("bot_plan")({ op: "save", run: ran.instance }), /new plan's id/);
  await assert.rejects(tools.get("bot_plan")({ op: "save" }), /plan \(to save\) or run/);
  await assert.rejects(tools.get("bot_plan")({ op: "run", plan: { id: "x", rows: [roamRow(1, 1)] }, id: "lms-crew" }), /one of id/);
  // saved from the run, with the rows as they are now
  const saved = await tools.get("bot_plan")({ op: "save", run: ran.instance, id: "swarm-v1", name: "Swarm v1" });
  assert.equal(saved.id, "swarm-v1");
  assert.equal(saved.category, "tools");
  assert.equal(saved.rows.length, 2);
  assert.equal(saved.rows[1].params.radius, 5);
  assert.ok((await tools.get("list_bot_plans")({})).some((entry) => entry.id === "swarm-v1"), "now it is saved");
  await tools.get("bot_plan")({ op: "stop", id: ran.instance });
  await assert.rejects(tools.get("bot_plan")({ op: "run", plan: { id: "bad", rows: [{ script: "no_such_script", count: 1, location: { x: 1, y: 1, z: 0 } }] } }), /no script/);
});

test("roaming density is shared, stable while occupied, and limited by player slots and /host membership", (t) => {
  const original = process.env;
  t.after(() => { process.env = original; });
  process.env = { ...original, BROWSER_HOST: "1", BROWSER_HOST_PREMIUM: "1" };
  const near = "wilderness-players";
  const row = { script: "roam", near };
  const scripts = new Set(["roam"]);
  const save = (id, settings) => Plans.save({ id, rows: [{ ...row, ...settings }] }, { scripts });
  assert.throws(() => save("invalid", { density: "high" }), /unknown roaming density/);
  save("old", { count: 845, perRegion: 16 });
  assert.equal(Plans.preview("old").rows[0].density, "busy");
  const random = t.mock.method(Math, "random", () => 0);
  const players = [{ x: 3100, y: 3600 }, { x: 3101, y: 3600 }];
  const positions = new Map();
  const queue = [{}];
  const S = {
    core: { World: { getPlayers: () => ({ spaceLeft: () => 2049 - positions.size - players.length }), getAddPlayerQueue: () => queue } },
    realPlayersInWilderness: () => players, location: (p) => p, playerNamed: (name) => positions.get(name),
    wildernessTile: () => true, tileBlocked: () => false, water: () => false,
    log: (_, data) => assert.fail(data.error),
  };
  const deps = {
    deployBots: ({ count, location }) => ({
      spawned: Array.from({ length: count }, () => {
        const name = "bot" + spawned.length;
        spawned.push(name);
        positions.set(name, location);
        return name;
      }),
    }),
    removeBot: (name) => positions.delete(name),
  };
  function run(density) {
    save(density, { density });
    return Plans.deploy(density, { deploy: deps.deployBots, play() {} }).instance;
  }
  function fill(now) {
    for (let tick = 0; tick < 300; tick++) {
      const before = positions.size;
      const more = Plans.keepPlans(S, deps, now);
      assert.ok(positions.size - before <= 8, "login budget is shared across regions");
      if (!more) return;
    }
    assert.fail("roamers did not settle");
  }
  const shipped = Plans.deploy("pvp-roaming", { deploy: deps.deployBots });
  assert.equal(positions.size, 0);
  fill(0);
  assert.equal(positions.size, 13, "the unedited shipped row shares one Busy target across two players");
  Plans.stop(shipped.instance, deps);
  for (const [density, min, max] of [["empty", 0, 0], ["quiet", 1, 5], ["moderate", 6, 12], ["busy", 13, 25], ["packed", 61, 120], ["mayhem", 121, 200]]) {
    random.mock.mockImplementation(() => 0);
    const id = run(density);
    fill(0);
    assert.equal(positions.size, min);
    random.mock.mockImplementation(() => 0.999);
    Plans.keepPlans(S, deps, 1000);
    assert.equal(positions.size, min);
    players.push({ x: 3300, y: 3700 });
    fill(2000);
    assert.equal(positions.size, min + max);
    players.pop();
    Plans.keepPlans(S, deps, 63000);
    assert.equal(positions.size, min);
    Plans.stop(id, deps);
    assert.equal(positions.size, 0);
  }
  process.env.BROWSER_HOST_PREMIUM = "0";
  save("fixed", { count: 40, perRegion: 40 });
  assert.equal(Plans.preview("fixed").rows[0].perRegion, 25);
  const fixed = Plans.deploy("fixed", { deploy: deps.deployBots });
  fill(0);
  assert.equal(positions.size, 25);
  Plans.stop(fixed.instance, deps);
  const free = run("mayhem");
  assert.equal(control("plan-parameters", { id: "mayhem" })[0].density, "busy");
  fill(Date.now());
  assert.equal(positions.size, 25);
  Plans.applyRows(free, [{ ...row, keep: true, density: "empty" }], deps);
  fill(Date.now());
  assert.equal(positions.size, 0, "changing to Empty removes the roamers from a live run");
  Plans.stop(free, deps);
  process.env.BROWSER_HOST = "0";
  assert.equal(Plans.preview("fixed").rows[0].perRegion, 40);
  assert.equal(control("plan-parameters", { id: "mayhem" })[0].density, "mayhem");
  const full = run("mayhem");
  for (let i = 0; i < 45; i++) players.push({ x: i * 64, y: 3600 });
  fill(Date.now());
  assert.equal(positions.size, 2048 - players.length - queue.length - 10, "past 845 with queued logins and ten slots reserved");
  Plans.stop(full, deps);
  players.length = 2;
  // Only a few bots log in each tick: roamers that wait behind another plan's bots are not logged in again.
  const lining = { ...deps, deployBots: ({ count, location }) => {
    const names = Array.from({ length: count }, (_, i) => `Waiting ${queue.length + i}`);
    for (const name of names) queue.push({ getUsername: () => name, getLocation: () => ({ getX: () => location.x, getY: () => location.y, getZ: () => location.z ?? 0 }) });
    return { spawned: names };
  } };
  run("busy");
  for (let tick = 0; tick < 20; tick++) Plans.keepPlans(S, lining, Date.now());
  assert.equal(queue.length - 1, 25, "the square's target, and no more");
});

test("PvP hotspots and roaming wait and activate independently", () => {
  setup();
  const id = "wilderness-pvp";
  const plan = Plans.get(id);
  assert.equal(plan.name, "PvP - Hotspots");
  assert.equal(plan.rows.length, 5);
  assert.equal(plan.rows[4].name, "Grand Exchange");
  assert.equal(Plans.get("pvp-roaming").name, "PvP - Roaming");
  assert.equal(Plans.preview("pvp-roaming").waitingFor, "A player enters the Wilderness");
  const preview = Plans.preview(id);
  assert.equal(preview.bots, 0);
  assert.equal(preview.waitingFor, "A player is near a hotspot");
  assert.deepEqual(preview.rows[0].where, plan.rows[0].location);
  const here = new Map();
  const players = [];
  let serial = 0;
  const deployBots = ({ count, location, params }) => ({
    spawned: Array.from({ length: count }, () => {
      const name = "PK" + ++serial;
      here.set(name, { location, hotspot: params.hotspot });
      return name;
    }),
  });
  const deps = { deployBots, removeBot: name => here.delete(name) };
  const world = {
    core: { World: { getAddPlayerQueue: () => [], getPlayers: () => ({ spaceLeft: () => 500 }) } },
    worldTag: () => false, realPlayersInWilderness: () => players, location: p => p.location, playerNamed: name => here.get(name),
    tileBlocked: () => false, water: () => false, wildernessTile: () => true, log: (_, error) => assert.fail(error.error),
  };
  const run = Plans.deploy(id, { deploy: deployBots });
  const roaming = Plans.deploy("pvp-roaming", { deploy: deployBots });
  assert.equal(roaming.waiting, "A player enters the Wilderness");
  const roam = () => Plans.get("pvp-roaming").instances[0];
  const current = () => Plans.get(id).instances[0];
  const count = hotspot => [...here.values()].filter(bot => bot.hotspot === hotspot).length;
  assert.equal(run.waiting, preview.waitingFor);
  assert.equal(current().waitingFor, run.waiting);
  const rows = structuredClone(current().rows);
  rows[3].count = 7;
  Plans.applyRows(run.instance, rows, deps);
  Plans.keepPlans(world, deps, 0);
  assert.equal(here.size, 0);
  const at = rows[3].location;
  players.push({ location: { ...at, x: at.x + 33 } }, { location: { ...at, z: 1 } });
  Plans.keepPlans(world, deps, 1000);
  assert.equal(count("roaming"), 8, "the shared login budget applies");
  assert.equal(roam().waitingFor, undefined);
  assert.equal(current().waitingFor, run.waiting);
  assert.equal(count("varrock_ditch"), 0);
  players.splice(0, 2, { location: { ...at, x: at.x + 32 } });
  Plans.keepPlans(world, deps, 2000);
  assert.equal(count("varrock_ditch"), 7);
  assert.equal(count("edge_low"), 0);
  assert.equal(current().waitingFor, undefined);
  players.length = 0;
  const victim = [...here].find(([, bot]) => bot.hotspot === "varrock_ditch")[0];
  Plans._keeper.died.add(victim.toLowerCase());
  Plans.keepPlans(world, deps, 3000);
  assert.equal(count("varrock_ditch"), 6, "no replacements during the grace period");
  Plans.keepPlans(world, deps, 63000);
  assert.equal(here.size, 0);
  assert.equal(current().waitingFor, run.waiting);
  assert.equal(roam().waitingFor, roaming.waiting);
  players.push({ location: rows[0].location });
  Plans.keepPlans(world, deps, 64000);
  assert.equal(count("edge_low"), 5);
  assert.equal(count("edge_mid"), 5);
  assert.equal(count("edge_mains"), 0);
  assert.equal(count("varrock_ditch"), 0);
});
