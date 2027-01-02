// The world-admin Bots section is the legacy bot panel's component on the BotScripts framework:
// /api/bot-scripts answers in the shape that component reads, asking BotScripts only through
// bots:control.
// Run: node --test tests/world-admin-bot-scripts.test.cjs

const assert = require("node:assert/strict");
const { test } = require("node:test");
const fs = require("node:fs");
const path = require("node:path");
const { Readable } = require("node:stream");
const { scriptBotRoutes } = require("../plugins/tools/worldadmin/BotScripts.WorldAdmin");

const worldAdmin = path.join(__dirname, "../plugins/tools/worldadmin");

/** A fake BotScripts behind bots:control: two bots, two scripts, one plan. */
function fake() {
  const calls = [];
  const state = {
    bots: [
      { username: "sb1", name: "Sb1", at: { x: 3222, y: 3218, z: 0 }, script: { id: "skilling", params: { routine: "oak_trees" } }, state: "running its script", takeover: null, deployedVia: "panel", status: "Chopping", lastError: null },
      { username: "sb2", name: "Sb2", at: { x: 3200, y: 3200, z: 0 }, script: { id: "roam", params: {} }, state: "running its script", takeover: null, deployedVia: "command", lastError: null },
    ],
    plans: [{ id: "crew", name: "Crew", source: "saved", description: "", rows: [{ script: "roam", count: 3, params: {}, location: { x: 1, y: 2, z: 0 } }], deployed: null }],
  };
  const results = {
    list: () => state.bots,
    scripts: () => [
      { id: "skilling", name: "Skilling", params: { routine: { type: "choice", choices: ["normal_trees", "oak_trees"], default: "normal_trees" } } },
      { id: "roam", name: "Roam a place", params: { radius: { type: "number", default: 6 } } },
    ],
    deploy: (event) => ({ ok: true, spawned: Array.from({ length: event.count }, (_, i) => `new${i}`) }),
    remove: (event) => { state.bots = state.bots.filter((bot) => bot.username !== event.username); return { removed: event.username }; },
    plans: () => state.plans,
    "plan-save": (event) => { state.plans = [...state.plans.filter((plan) => plan.id !== event.plan.id), { ...event.plan, source: "saved", deployed: null }]; return event.plan; },
    // As sdk.plan's remove does: every delete says "bots:plan-removed".
    "plan-delete": (event) => { state.plans = state.plans.filter((plan) => plan.id !== event.id); api.emitCustomEvent("bots:plan-removed", { id: event.id }); return { removed: event.id }; },
    "plan-deploy": (event) => ({ plan: event.id, bots: ["p1", "p2"], players: [], problems: [] }),
    "plan-stop": (event) => ({ plan: event.id, removed: ["p1", "p2"] }),
    "plan-categories": () => ["skilling", "world"],
    triggers: () => [{ id: "crowd-waits", name: "A player waits", description: "", question: "Bots?" }],
    "plan-stop-all": () => { state.plans.forEach((plan) => { plan.instances = []; }); return { instances: ["mine_1", "mine_2"], removed: ["p1"], stopped: [] }; },
    "plan-parameters": (event) => [{ row: 0, script: "roam", count: 3, params: [{ key: "radius", label: "Radius", value: 6, variable: null, set: false }] }].map((row) => ({ ...row, id: event.id })),
    "script-triggers": () => [{ id: "crowd-waits", plan: "crew", ask: false }],
    "script-run": (event) => {
      const plan = { id: `script-${event.script}`, name: event.script, auto: true, source: "saved", rows: [{ script: event.script, count: 3, params: event.params }], deployed: null, instances: [{ name: `script-${event.script}`, bots: [], players: [], variables: {}, trigger: { id: event.trigger, ask: event.ask === true } }] };
      state.plans.push(plan);
      return { ok: true, instance: plan.id, waiting: event.trigger, problems: [] };
    },
  };
  const handlers = {};
  const api = {
    onCustomEvent(name, fn) { handlers[name] = fn; },
    emitCustomEvent(name, event) {
      if (name !== "bots:control") return handlers[name]?.(event);
      calls.push(event);
      const action = results[event.action];
      if (!action) event.error = `No action ${event.action}`;
      else event.result = action(event);
    },
  };
  return { api, calls, state };
}

async function request(api, method, pathname, body, routes = scriptBotRoutes) {
  const req = Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]);
  Object.assign(req, { method, url: pathname, headers: { "content-type": "application/json", origin: "http://localhost:49600", host: "localhost:49600", "sec-fetch-site": "same-origin" } });
  let status = 0;
  let text = "";
  const res = { headersSent: false, writeHead(code) { status = code; this.headersSent = true; return this; }, setHeader() {}, end(chunk) { text += chunk ?? ""; } };
  const handled = await routes(req, res, new URL(pathname, "http://localhost:49600"), api);
  return handled ? { status, body: text ? JSON.parse(text) : null } : null;
}

const player = (name, bot = false) => ({
  getUsername: () => name, getDisplayName: () => name, isPlayerBot: () => bot, getHitpoints: () => 7, getRunEnergy: () => 90,
  getLocation: () => ({ getX: () => 3222, getY: () => 3218, getZ: () => 0 }),
  getSkillManager: () => ({ getMaxLevel: () => 10, getCurrentLevel: () => 9, getExperience: () => 1154, getCombatLevel: () => 3, getTotalLevel: () => 240 }),
  getInventory: () => ({ getItems: () => [{ getId: () => 995, getAmount: () => 25, getDefinition: () => ({ getName: () => "Coins" }) }] }),
  getEquipment: () => ({ getItems: () => [] }),
});

test("the snapshot has the shape the legacy panel reads: bots, activities, routine groups, viewers", async () => {
  const { api } = fake();
  const sb1 = player("sb1", true);
  const admin = player("Admin");
  const skill = (name) => ({ getName: () => name });
  api.core = {
    Skill: { HITPOINTS: skill("Hitpoints"), values: () => [skill("Hitpoints"), skill("Mining")] },
    World: { getPlayerByName: (name) => ({ sb1, Admin: admin }[name] ?? null), getPlayers: () => ({ forEach: (fn) => [sb1, admin].forEach(fn) }) },
  };
  const { status, body } = await request(api, "GET", "/api/bot-scripts");
  assert.equal(status, 200);
  assert.deepEqual(body.activities.map((entry) => entry.id), ["skilling:normal_trees", "skilling:oak_trees", "roam"], "a script's routine choices are activities");
  assert.deepEqual(body.activities[0].deploymentOverrides.map((entry) => entry.key), ["location", "skills", "inventory", "equipment"]);
  const family = body.routineGroups.find((group) => group.key === "family:skilling");
  assert.deepEqual(family.profiles.map((entry) => entry.id), ["skilling:normal_trees", "skilling:oak_trees"]);
  assert.equal(family.defaultProfile, "skilling:normal_trees");
  const bot = body.bots.find((entry) => entry.username === "sb1");
  assert.equal(bot.routineId, "skilling:oak_trees");
  assert.equal(bot.routineName, "Skilling · Oak trees");
  assert.equal(bot.managed, true);
  assert.equal(bot.maxHitpoints, 10);
  assert.deepEqual(bot.inventory, [{ slot: 0, id: 995, name: "Coins", amount: 25 }]);
  assert.equal(bot.action.description, "Chopping");
  assert.equal(body.bots.find((entry) => entry.username === "sb2").routineId, "roam");
  assert.deepEqual(body.viewers.map((entry) => entry.username), ["Admin"], "only real players can watch");
  assert.equal(body.managedCount, 2);
});

test("deploy takes an activity id and setup overrides, and despawn logs a bot out", async () => {
  const { api, calls, state } = fake();
  const deployed = await request(api, "POST", "/api/bot-scripts/deploy", {
    activityId: "skilling:oak_trees", count: 2,
    overrides: { location: { x: 3164, y: 3416, z: 0 }, skills: { woodcutting: 30 }, replaceInventory: true, inventory: [{ slot: 0, id: 1351, amount: 1 }] },
  });
  assert.deepEqual(deployed.body.spawned, ["new0", "new1"]);
  const call = calls.find((entry) => entry.action === "deploy");
  assert.equal(call.script, "skilling");
  assert.deepEqual(call.params, { routine: "oak_trees" });
  assert.deepEqual(call.location, { x: 3164, y: 3416, z: 0 });
  assert.deepEqual(call.setup, { skills: { woodcutting: 30 }, inventory: [{ item: 1351, amount: 1, slot: 0 }], replace: ["inventory"] });
  await assert.rejects(request(api, "POST", "/api/bot-scripts/deploy", { activityId: "nope", count: 1 }), { status: 404 });
  await assert.rejects(request(api, "POST", "/api/bot-scripts/deploy", { activityId: "roam", count: 500 }), { status: 400 });
  await request(api, "POST", "/api/bot-scripts/despawn", { bot: "sb2" });
  assert.deepEqual(state.bots.map((bot) => bot.username), ["sb1"]);
});

test("plans: rows are { routine, count }, a saved plan round-trips, deploy passes count changes", async () => {
  const { api, calls, state } = fake();
  const listed = await request(api, "GET", "/api/bot-scripts/plans");
  assert.deepEqual(listed.body.plans[0].rows[0].routine, "roam");
  assert.deepEqual(listed.body.plans[0].launchOverrides, [{ count: true, routines: [] }]);
  assert.deepEqual(listed.body.routineIds, ["skilling", "roam"]);
  await request(api, "POST", "/api/bot-scripts/plans", { id: "crew", name: "Crew", rows: [{ routine: "roam", script: "roam", count: 5, location: { x: 1, y: 2, z: 0 } }] });
  const saved = calls.find((entry) => entry.action === "plan-save").plan.rows[0];
  assert.equal(saved.script, "roam");
  assert.equal(saved.routine, undefined, "the panel's alias is not stored");
  assert.equal(saved.count, 5);

  const result = await request(api, "POST", "/api/bot-scripts/plans/deploy", { id: "crew", rows: [{ count: 9 }] });
  assert.equal(result.body.spawnedCount, 2);
  assert.equal(calls.find((entry) => entry.action === "plan-deploy").rows[0].count, 9);
  await request(api, "POST", "/api/bot-scripts/plans", { id: "crew", remove: true });
  assert.deepEqual(state.plans, []);
});

test("spawn rules are the plans: enabling deploys one, disabling stops it", async () => {
  const { api, calls } = fake();
  const rules = await request(api, "GET", "/api/bot-scripts/activation");
  assert.deepEqual(rules.body.deployments.map((entry) => [entry.id, entry.enabled]), [["crew", false]]);
  const on = await request(api, "POST", "/api/bot-scripts/activation", { id: "crew", enabled: true });
  assert.match(on.body.notice, /Deployed 2 bots/);
  const off = await request(api, "POST", "/api/bot-scripts/activation", { id: "crew", enabled: false });
  assert.match(off.body.notice, /Stopped 2 bots/);
  assert.ok(calls.some((entry) => entry.action === "plan-stop"));
});

test("watching a bot is read only; a viewer watches one bot at a time", async () => {
  const { api } = fake();
  const sb1 = player("sb1", true);
  const admin = player("Admin");
  const controlled = [];
  api.core = {
    World: { getPlayerByName: (name) => ({ sb1, Admin: admin }[name] ?? null) },
    controlPlayer: (by, target, clear, options) => { controlled.push([by.getUsername(), target.getUsername(), options.readOnly]); return true; },
    releasePlayerControl: () => true,
  };
  assert.equal((await request(api, "POST", "/api/bot-scripts/watch", { bot: "sb1", viewer: "Admin" })).status, 200);
  assert.deepEqual(controlled, [["Admin", "sb1", true]]);
  await assert.rejects(request(api, "POST", "/api/bot-scripts/watch", { bot: "sb1", viewer: "Admin" }), { status: 409 });
  assert.equal((await request(api, "POST", "/api/bot-scripts/unwatch", { viewer: "Admin" })).status, 200);
  await assert.rejects(request(api, "POST", "/api/bot-scripts/watch", { bot: "sb1", viewer: "sb1" }), { status: 403 });
});

test("the page's Bots tab is the shared one from the website bundle, on the BotScripts API", () => {
  // The panel is built in rsps-website (host/bots/botScripts*.js, mounted by BotsPanel.tsx in both hosts) and
  // synced here as panel.js; tsps keeps no hand-written panel files.
  const page = fs.readFileSync(path.join(worldAdmin, "panel/page.html"), "utf8");
  assert.match(page, /LocalPanelComponents\.botsPanel\(document\.getElementById\("panel-bots"\)/);
  for (const [, code] of page.matchAll(/<script>([\s\S]*?)<\/script>/g)) assert.doesNotThrow(() => new (require("node:vm").Script)(code));
  const bundle = fs.readFileSync(path.join(worldAdmin, "panel/panel.js"), "utf8");
  assert.match(bundle, /LocalBotsPanel/);
  assert.match(bundle, /\/api\/bot-scripts\/overview/);
  assert.match(bundle, /\/api\/bot-scripts\/watch/, "a bot can be watched from the panel");
});

test("overview, run on bots or players, plans saved, previewed, run on players and stopped", async () => {
  const { api, calls, state } = fake();
  const extra = {
    "play-many": (event) => ({ script: event.script, played: event.players, problems: [] }),
    "plan-players": (event) => [{ script: "roam", params: {}, players: event.players }],
    "plan-preview": (event) => ({ rows: event.rows ?? [], bots: event.rows ? 0 : 3, players: event.rows ? event.rows[0].players.length : 0, problems: [] }),
    "plan-deploy": (event) => ({ plan: event.id, bots: event.players ? [] : ["p1"], players: event.players ?? [], problems: [] }),
    removeall: () => ({ removed: ["sb1", "sb2"] }),
  };
  const base = api.emitCustomEvent;
  api.emitCustomEvent = (name, event) => (extra[event?.action] && name === "bots:control" ? (calls.push(event), (event.result = extra[event.action](event))) : base(name, event));
  api.core = { World: { getPlayers: () => [{ getUsername: () => "Ann", getDisplayName: () => "Ann", isPlayerBot: () => false }, { getUsername: () => "sb1", isPlayerBot: () => true }] } };

  const safe = { tags: ["safe"], minX: 1, maxX: 5, minY: 2, maxY: 9, z: 0 };
  api.core.WorldDefinition = { getWorldDefinition: () => ({ zones: [safe, { tags: ["pvp"] }] }) };
  const overview = (await request(api, "GET", "/api/bot-scripts/overview")).body;
  assert.deepEqual(overview.safeZones, [safe]);
  assert.equal(overview.globalPvp, true);
  api.core.WorldDefinition = { getWorldDefinition: () => ({ zones: [{ ...safe, tags: ["pvp"] }] }) };
  assert.equal((await request(api, "GET", "/api/bot-scripts/overview")).body.globalPvp, false);
  assert.deepEqual(overview.players.map((p) => [p.username, p.bot]), [["Ann", false], ["sb1", true]]);
  assert.equal(overview.scripts[1].params.radius.default, 6);
  assert.equal(overview.plans[0].id, "crew");
  assert.ok(overview.wildernessHotspots.some(spot => spot.id === "edge_low" && spot.area.minX < spot.anchor.x));

  const onBots = (await request(api, "POST", "/api/bot-scripts/run", { script: "roam", params: { radius: 9 }, target: "bots", count: 2, location: { x: 3200, y: 3200, z: 0 } })).body;
  assert.deepEqual(onBots.spawned, ["new0", "new1"]);
  assert.deepEqual(calls.filter((c) => c.action === "deploy").at(-1).params, { radius: 9 });
  const onPlayers = (await request(api, "POST", "/api/bot-scripts/run", { script: "roam", target: "players", players: ["Ann"] })).body;
  assert.deepEqual(onPlayers.played, ["Ann"]);
  await assert.rejects(request(api, "POST", "/api/bot-scripts/run", { script: "roam", target: "players", players: [] }), { status: 400 });
  await assert.rejects(request(api, "POST", "/api/bot-scripts/run", { script: "nope", target: "bots" }), { status: 404 });
  await assert.rejects(request(api, "POST", "/api/bot-scripts/run", { script: "roam", target: "bots", count: 999 }), { status: 400 });

  const saved = (await request(api, "POST", "/api/bot-scripts/plan/save", { id: "mine", name: "Mine", variables: { n: { type: "number", default: 2 } }, trigger: { id: "crowd-waits", ask: true }, rows: [{ script: "roam", count: "$n", params: { radius: 4 } }] })).body;
  assert.ok(saved.plans.some((p) => p.id === "mine"));
  assert.deepEqual(saved.triggers.map((t) => t.id), ["crowd-waits"]);
  assert.deepEqual(state.plans.find((p) => p.id === "mine").trigger, { id: "crowd-waits", ask: true }, "the editor's trigger is saved with the plan");
  assert.deepEqual(state.plans.find((p) => p.id === "mine").variables, { n: { type: "number", default: 2 } });
  const preview = (await request(api, "POST", "/api/bot-scripts/plan/preview", { id: "mine", target: "players", players: ["Ann"] })).body;
  assert.equal(preview.players, 1);
  const run = (await request(api, "POST", "/api/bot-scripts/plan/run", { id: "mine", target: "players", players: ["Ann"] })).body;
  assert.deepEqual(run.players, ["Ann"]);
  assert.deepEqual(calls.filter((c) => c.action === "plan-deploy").at(-1).players, ["Ann"]);
  const waiting = (await request(api, "POST", "/api/bot-scripts/plan/run", { id: "mine", trigger: "crowd-waits", ask: true })).body;
  const sent = calls.filter((c) => c.action === "plan-deploy").at(-1);
  assert.deepEqual([sent.trigger, sent.ask], ["crowd-waits", true], "a run takes the trigger as an argument");
  assert.ok(waiting.plan);
  assert.deepEqual((await request(api, "POST", "/api/bot-scripts/plan/stop", { id: "mine" })).body.removed, ["p1", "p2"]);
  assert.deepEqual((await request(api, "POST", "/api/bot-scripts/plan/stop-all", {})).body.instances, ["mine_1", "mine_2"]);
  assert.ok(!(await request(api, "POST", "/api/bot-scripts/plan/delete", { id: "mine" })).body.plans.some((p) => p.id === "mine"));

  assert.deepEqual((await request(api, "POST", "/api/bot-scripts/bot", { action: "removeall" })).body.removed, ["sb1", "sb2"]);
  await assert.rejects(request(api, "POST", "/api/bot-scripts/bot", { username: "sb1", action: "explode" }), { status: 400 });
});

test("the panel shows every row's script parameters and runs a single script with a trigger", async () => {
  const { api, calls } = fake();
  const parameters = (await request(api, "POST", "/api/bot-scripts/plan/parameters", { id: "crew", variables: {} })).body;
  assert.equal(parameters.rows[0].params[0].key, "radius");
  assert.equal((await request(api, "POST", "/api/bot-scripts/script/triggers", { script: "roam" })).body.triggers[0].id, "crowd-waits");
  const waiting = (await request(api, "POST", "/api/bot-scripts/run", { script: "roam", target: "bots", trigger: "crowd-waits", params: { radius: 2 }, ask: true })).body;
  assert.equal(waiting.waiting, "crowd-waits");
  const sent = calls.find((event) => event.action === "script-run");
  assert.deepEqual([sent.params, sent.ask], [{ radius: 2 }, true]);
});

// ---- the Bots section as the host's plan editor: runs, startup plans, the world map, one player ----

test("plan/put saves the whole plan as sent; plan/update changes part of it and can follow its runs", async () => {
  const { api, calls, state } = fake();
  let put = await request(api, "POST", "/api/bot-scripts/plan/put", { plan: { id: "nested", name: "Nested", rows: [{ script: "roam", count: 1, params: {}, future: { deep: [1, { deeper: true }] } }] } });
  assert.equal(put.status, 200);
  assert.deepEqual(calls.find((call) => call.action === "plan-save").plan.rows[0].future, { deep: [1, { deeper: true }] }, "the plan goes to sdk.plan whole");
  assert.equal(put.body.plans.some((plan) => plan.id === "nested"), true);
  await assert.rejects(request(api, "POST", "/api/bot-scripts/plan/put", { plan: [] }), /Send the plan/);
  state.update = null;
  const results = { "plan-update": (event) => { state.update = event; return { runs: [{ run: "crew_1", added: ["a"], removed: [], restarted: [], params: [], problems: [] }] }; } };
  const original = api.emitCustomEvent;
  api.emitCustomEvent = (name, event) => (event.action === "plan-update" ? (calls.push(event), (event.result = results["plan-update"](event))) : original(name, event));
  const updated = await request(api, "POST", "/api/bot-scripts/plan/update", { id: "crew", changes: { name: "Renamed" }, applyToRuns: true });
  assert.equal(updated.status, 200);
  assert.deepEqual(state.update.changes, { name: "Renamed" });
  assert.equal(state.update.applyToRuns, true);
  assert.equal(updated.body.runs[0].run, "crew_1");
});

test("startup plans: read and write BOT_PLANS_RUN in the .env that has it", async () => {
  const { api } = fake();
  const dir = fs.mkdtempSync(path.join(require("node:os").tmpdir(), "startup-"));
  const server = path.join(dir, "server.env");
  const root = path.join(dir, "root.env");
  fs.writeFileSync(root, "FOO=1\nBOT_PLANS_RUN=castle-wars\nBAR=2\n");
  const { useEnvFiles } = require("../plugins/tools/worldadmin/BotScripts.WorldAdmin");
  useEnvFiles([server, root]);
  const saved = process.env.BOT_PLANS_RUN;
  try {
    process.env.BOT_PLANS_RUN = "castle-wars";
    const first = await request(api, "GET", "/api/bot-scripts/startup");
    assert.deepEqual(first.body.run, [{ id: "castle-wars", now: false }]);
    assert.equal(first.body.file, root);
    const set = await request(api, "POST", "/api/bot-scripts/startup", { run: [{ id: "crew", now: true }, { id: "crew" }] });
    assert.equal(set.status, 200);
    assert.equal(fs.readFileSync(root, "utf8"), "FOO=1\nBOT_PLANS_RUN=crew:now,crew\nBAR=2\n");
    assert.deepEqual(set.body.run, [{ id: "crew", now: true }, { id: "crew", now: false }]);
    await assert.rejects(request(api, "POST", "/api/bot-scripts/startup", { run: [{ id: "nope" }] }), /No plan/);
    await assert.rejects(request(api, "POST", "/api/bot-scripts/startup", { run: [{ id: "Bad Id" }] }), /not a plan id/);
    fs.rmSync(root);
    process.env.BOT_PLANS_RUN = "";
    await request(api, "POST", "/api/bot-scripts/startup", { run: [] });
    assert.equal(fs.readFileSync(root, "utf8"), "BOT_PLANS_RUN=\n", "an empty list runs nothing, and a missing .env is made");
  } finally {
    useEnvFiles(null);
    if (saved === undefined) delete process.env.BOT_PLANS_RUN; else process.env.BOT_PLANS_RUN = saved;
  }
});

test("startup plans: a deleted plan leaves BOT_PLANS_RUN, and a stale id in the list sent back does not 404", async () => {
  const { api, state } = fake();
  state.plans.push({ id: "mine", name: "Mine", source: "saved", description: "", rows: [], deployed: null });
  const dir = fs.mkdtempSync(path.join(require("node:os").tmpdir(), "startup-"));
  const server = path.join(dir, "server.env");
  const root = path.join(dir, "root.env");
  fs.writeFileSync(root, "FOO=1\nBOT_PLANS_RUN=crew:now,mine\n");
  const { useEnvFiles, forgetStartupPlan } = require("../plugins/tools/worldadmin/BotScripts.WorldAdmin");
  useEnvFiles([server, root]);
  api.onCustomEvent("bots:plan-removed", forgetStartupPlan); // as WorldAdmin registers it
  const saved = process.env.BOT_PLANS_RUN;
  try {
    process.env.BOT_PLANS_RUN = "crew:now,mine";
    const before = (await request(api, "GET", "/api/bot-scripts/startup")).body.run; // what the panel holds
    const deleted = await request(api, "POST", "/api/bot-scripts/plan/delete", { id: "crew" });
    assert.equal(deleted.status, 200);
    assert.equal(fs.readFileSync(root, "utf8"), "FOO=1\nBOT_PLANS_RUN=mine\n", "the deleted plan leaves the .env");
    assert.equal(process.env.BOT_PLANS_RUN, "mine");
    // The panel still sends the list it read before the delete (an Active switch, Startup Save).
    const set = await request(api, "POST", "/api/bot-scripts/startup", { run: before.map((entry) => (entry.id === "mine" ? { id: "mine", now: true } : entry)) });
    assert.equal(set.status, 200);
    assert.deepEqual(set.body.run, [{ id: "mine", now: true }]);
    // The legacy panel's remove, and a plan deleted elsewhere (::bot plan delete) with the .env untouched.
    await request(api, "POST", "/api/bot-scripts/plans", { id: "mine", remove: true });
    assert.equal(process.env.BOT_PLANS_RUN, "");
    process.env.BOT_PLANS_RUN = "ghost";
    const stale = await request(api, "POST", "/api/bot-scripts/startup", { run: [{ id: "ghost" }] });
    assert.equal(stale.status, 200);
    assert.deepEqual(stale.body.run, []);
    await assert.rejects(request(api, "POST", "/api/bot-scripts/startup", { run: [{ id: "nope" }] }), /No plan/, "an id never listed is still refused");
    // With no BOT_PLANS_RUN the built-in default runs: deleting one of its plans writes nothing, saving drops it.
    delete process.env.BOT_PLANS_RUN;
    fs.rmSync(root);
    await request(api, "POST", "/api/bot-scripts/plan/delete", { id: "castle-wars" });
    assert.equal(fs.existsSync(root), false);
    const defaults = await request(api, "POST", "/api/bot-scripts/startup", { run: [{ id: "castle-wars" }] });
    assert.equal(defaults.status, 200);
    assert.equal(fs.readFileSync(root, "utf8"), "BOT_PLANS_RUN=\n");
  } finally {
    useEnvFiles(null);
    if (saved === undefined) delete process.env.BOT_PLANS_RUN; else process.env.BOT_PLANS_RUN = saved;
  }
});

test("startup plans: a plan deleted through bots:control (::bot plan delete, the Bots window, sdk.plan.remove) leaves BOT_PLANS_RUN", async () => {
  require("./helpers/sdk-core.cjs"); // the build's core API, bound for the SDK as PlayerSdk does
  const os = require("node:os");
  const Control = require("../plugins/bots/Control.Bots");
  const Host = require("../plugins/bots/Host.Bots");
  const Plans = require("../plugins/player-sdk/plan/Plans.PlayerSdk");
  const WorldAdmin = require("../plugins/tools/WorldAdmin.plugin");
  const { useEnvFiles } = require("../plugins/tools/worldadmin/BotScripts.WorldAdmin");
  Plans.reset();
  Plans._state.file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "plans-")), "bot-plans.json");
  const handlers = {};
  const api = {
    core: { PlayerRights: { ADMINISTRATOR: 2 } },
    emitCustomEvent: (name, payload) => (handlers[name] ?? []).forEach((fn) => fn(payload)),
    onCustomEvent: (name, fn) => { (handlers[name] ??= []).push(fn); },
    onServerStartup() {}, registerCommand() {}, log() {},
  };
  Control.registerControl(api);
  WorldAdmin.register(api);
  Host.host.scripts = new Map([["roam", {}]]);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "startup-"));
  const root = path.join(dir, "root.env");
  fs.writeFileSync(root, "BOT_PLANS_RUN=crew:now,mine\n");
  useEnvFiles([path.join(dir, "server.env"), root]);
  const saved = process.env.BOT_PLANS_RUN;
  const control = (action, args = {}) => {
    const event = { action, ...args };
    Control.answer(event);
    if (event.error) throw new Error(event.error);
    return event.result;
  };
  try {
    process.env.BOT_PLANS_RUN = "crew:now,mine";
    for (const id of ["crew", "mine"]) control("plan-save", { plan: { id, rows: [{ script: "roam", count: 1 }] } });
    assert.deepEqual(control("plan-delete", { id: "crew" }), { removed: "crew" });
    assert.equal(fs.readFileSync(root, "utf8"), "BOT_PLANS_RUN=mine\n", "the deleted plan leaves the .env");
    const startup = await request(api, "GET", "/api/bot-scripts/startup");
    assert.deepEqual(startup.body.run, [{ id: "mine", now: false }], "the panel's startup list no longer names it");
  } finally {
    useEnvFiles(null);
    Plans.reset();
    if (saved === undefined) delete process.env.BOT_PLANS_RUN; else process.env.BOT_PLANS_RUN = saved;
  }
});

test("world: every player online with its run and path; player: one player's stats, items, bank, quests and offers", async () => {
  const { api, state } = fake();
  state.plans = [{ id: "crew", name: "Crew", source: "saved", rows: [], deployed: null, instances: [{ name: "crew_1", bots: ["sb1"], players: [] }] }];
  const sb1 = player("sb1", true);
  const admin = player("Admin");
  admin.getBank = (tab) => ({ getItems: () => (tab === 0 ? [{ getId: () => 4151, getAmount: () => 1, getDefinition: () => ({ getName: () => "Abyssal whip" }) }] : []) });
  admin.getAttribute = () => ({ 0: { item: 1511, amount: 100, buying: true } });
  const skill = (name, index) => ({ getName: () => name, getIndex: () => index });
  api.getPluginConfig = () => true;
  api.emitCustomEvent = ((original) => (name, event) => {
    if (name === "quests:admin") { event.quests = [{ name: "Cook's Assistant", state: "complete" }]; return; }
    original(name, event);
  })(api.emitCustomEvent);
  api.core = {
    Skill: { values: () => [skill("Attack", 0)], HITPOINTS: skill("Hitpoints", 3) }, Bank: { TOTAL_BANK_TABS: 2 },
    SkillManager: { getMaxAchievingLevel: () => 99 }, GameConstants: { DEFAULT_LOCATION: { getX: () => 1, getY: () => 1, getZ: () => 0 } },
    World: { getPlayerByName: (name) => ({ sb1, Admin: admin }[name] ?? null), getPlayers: () => ({ forEach: (fn) => [sb1, admin].forEach(fn) }) },
  };
  const seen = await request(api, "GET", "/api/bot-scripts/world");
  assert.deepEqual(seen.body.players.map((entry) => [entry.username, entry.bot, entry.run, entry.plan, entry.x, entry.y]), [["Admin", false, null, null, 3222, 3218], ["sb1", true, "crew_1", "crew", 3222, 3218]]);
  assert.deepEqual(seen.body.players[0].trail, [[3222, 3218, 0]], "a path starts being recorded when the map is asked for");
  const detail = await request(api, "GET", "/api/bot-scripts/player?name=Admin");
  assert.equal(detail.status, 200);
  assert.deepEqual(detail.body.bank, [{ slot: 0, id: 4151, name: "Abyssal whip", amount: 1, tab: 0 }]);
  assert.deepEqual(detail.body.quests, [{ name: "Cook's Assistant", state: "complete" }]);
  assert.equal(detail.body.grandExchange[0].item, 1511);
  assert.equal(detail.body.inventory[0].name, "Coins");
  await assert.rejects(request(api, "GET", "/api/bot-scripts/player?name=Nobody"), /not online/);
  await assert.rejects(request(api, "GET", "/api/bot-scripts/player?name=%20"), /Name a player/);
});

test("stopped local world edits persisted plans and startup, refuses runs and racing writes", async t => {
  const { offlineBotRoutes } = require("../scripts/bot-catalog.cjs");
  const Plans = require("../plugins/player-sdk/plan/Plans.PlayerSdk");
  const { useEnvFiles } = require("../plugins/tools/worldadmin/BotScripts.WorldAdmin");
  const dir = fs.mkdtempSync(path.join(require("node:os").tmpdir(), "offline-plans-"));
  const before = process.env.BOT_PLANS_RUN;
  const oldFile = Plans._state.file;
  t.after(() => {
    Plans.reset();
    Plans._state.file = oldFile;
    useEnvFiles(null);
    if (before === undefined) delete process.env.BOT_PLANS_RUN; else process.env.BOT_PLANS_RUN = before;
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const file = Plans._state.file = path.join(dir, "bot-plans.json");
  useEnvFiles([path.join(dir, "server.env"), path.join(dir, ".env")]);
  let stopped = true;
  const imported = path.join(dir, "imported");
  const call = (path, body) => request(() => stopped, body ? "POST" : "GET", "/api/bot-scripts/" + path, body,
    (...args) => offlineBotRoutes(...args, imported));
  const overview = (await call("overview")).body;
  assert.ok(overview.plans.some(plan => plan.id === "castle-wars"));
  assert.deepEqual(overview.bots, []);
  assert.equal(typeof overview.globalPvp, "boolean");
  assert.ok(overview.safeZones.every(zone => zone.tags.includes("safe")));
  const plan = { id: "offline", name: "Offline", rows: [{ script: "roam", count: 3 }] };
  await call("plan/put", { plan });
  await call("plan/update", { id: plan.id, changes: { name: "Edited" } });
  assert.equal(JSON.parse(fs.readFileSync(file)).plans[0].name, "Edited");
  await call("startup", { run: [{ id: plan.id, now: true }] });
  assert.match(fs.readFileSync(path.join(dir, ".env"), "utf8"), /BOT_PLANS_RUN=offline:now/);
  assert.equal(await call("plan/run", { id: plan.id }), null);
  await assert.rejects(call("plan/put", { plan: { ...plan, rows: [{ script: "no_such_script" }] } }), { status: 400 });
  t.after(() => Plans.pluginsLoaded({}));
  const plugin = path.join(imported, "sample");
  fs.mkdirSync(plugin, { recursive: true });
  const template = { id: "example", name: "Example", category: "world", rows: [{ script: "example_worker", count: 10 }] };
  fs.writeFileSync(path.join(plugin, "plugin.json"), JSON.stringify({ format: 1, id: "sample", name: "Example", botPlans: [template] }));
  fs.writeFileSync(path.join(plugin, "Example.plugin.js"), "throw Error('must not execute')");
  const listed = (await call("overview")).body;
  assert.equal(listed.plans.find(p => p.id === template.id).source, "default");
  assert.ok(!listed.scripts.some(s => s.id === "example_worker"));
  const edited = (await call("plan/update", { id: template.id, changes: { name: "Edited example" } })).body;
  assert.equal(edited.plans.find(p => p.id === template.id).source, "edited");
  await call("plan/delete", { id: template.id });
  assert.ok(!(await call("overview")).body.plans.some(p => p.id === template.id));
  const pending = call("plan/delete", { id: plan.id });
  stopped = false;
  await assert.rejects(pending, { status: 409 });
  stopped = true;
  assert.ok((await call("overview")).body.plans.some(p => p.name === "Edited"));
  await call("plan/delete", { id: plan.id });
  assert.deepEqual((await call("startup")).body.run, []);
  assert.deepEqual(JSON.parse(fs.readFileSync(file)).plans, []);
  fs.writeFileSync(file, "broken");
  await assert.rejects(call("plan/put", { plan }), { status: 409 });
  assert.equal(fs.readFileSync(file, "utf8"), "broken");
});
