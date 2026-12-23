// Run after `yarn build`: node --test tests/world-admin-plan-options.test.cjs
// A plan saved from the world-admin panel keeps what the panel does not show: its on/off options (noBotDrops...), its actions
// after a death or a kill, its retries and its rows' own. The real panel routes on the real sdk.plan.
const assert = require("node:assert/strict");
const { test, beforeEach } = require("node:test");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { Readable } = require("node:stream");
require("./helpers/sdk-core.cjs");
const Plan = require("../plugins/player-sdk/plan/Plan.PlayerSdk");
const Plans = require("../plugins/player-sdk/plan/Plans.PlayerSdk");
require("../plugins/bots/Startup.Bots").configureDeployment(); // the shipped plans' triggers
const { scriptBotRoutes } = require("../plugins/tools/worldadmin/BotScripts.WorldAdmin");

const OPTIONS = {
  noBotDrops: true, publicBotLoot: true, randomEvents: false, fullSpeed: true,
  onDeath: ["regear", "return"], onKill: ["restore"], retry: { max: 3, backoffSeconds: [10] },
};
const ROW = { setup: { onboarded: true }, noBotDrops: false, retry: { max: 2 }, onKill: ["restore"], persistent: true, activity: "world", prefix: "Crew" };
const CREW = { id: "crew", name: "Crew", description: "A crew", category: "world", variables: { n: { type: "number", default: 2 } }, ...OPTIONS, rows: [{ script: "walker", count: "$n", params: {}, ...ROW }] };

const scripts = new Map([["walker", { id: "walker", name: "Walker", params: {} }]]);
const actions = {
  list: () => [], scripts: () => [...scripts.values()], triggers: () => [], "plan-categories": () => [...Plans.CATEGORIES],
  plans: () => Plan.list(), "plan-save": ({ plan }) => Plan.save(plan), "plan-update": ({ id, changes }) => Plan.update(id, changes),
};
const api = { core: { World: { getPlayers: () => [] } }, emitCustomEvent: (_name, event) => { event.result = actions[event.action](event); } };

async function post(pathname, body, method = "POST") {
  const req = Readable.from(body ? [Buffer.from(JSON.stringify(body))] : []);
  Object.assign(req, { method, url: pathname, headers: { "content-type": "application/json", origin: "http://localhost:49600", host: "localhost:49600", "sec-fetch-site": "same-origin" } });
  let text = "";
  const res = { writeHead() { return this; }, setHeader() {}, end(chunk) { text += chunk ?? ""; } };
  await scriptBotRoutes(req, res, new URL(pathname, "http://localhost:49600"), api);
  return JSON.parse(text);
}

const optionsOf = (plan) => Object.fromEntries(Object.keys(OPTIONS).filter((key) => plan[key] !== undefined).map((key) => [key, plan[key]]));

beforeEach(() => {
  Plans.reset();
  Plans._state.file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "plan-options-")), "bot-plans.json");
  Plan.useHost({ scripts: () => scripts, api: null });
  Plan.save(CREW);
});

test("the plan form keeps the plan's options, and its rows'", async () => {
  const before = Plan.get("crew");
  const listed = (await post("/api/bot-scripts/overview", null, "GET")).plans.find((plan) => plan.id === "crew");
  assert.deepEqual(optionsOf(listed), OPTIONS, "the editor gets them");
  const { name: _name, ...shown } = JSON.parse(JSON.stringify({ id: listed.id, name: "", description: listed.description, category: listed.category, variables: listed.variables, rows: listed.rows }));
  await post("/api/bot-scripts/plan/save", { ...shown, name: "Renamed" });
  assert.deepEqual(Plan.get("crew"), { ...before, name: "Renamed" });
  await post("/api/bot-scripts/plan/save", { ...shown, name: "Renamed", noBotDrops: false });
  assert.equal(Plan.get("crew").noBotDrops, false, "one the editor does send is taken");
});

test("the plan form keeps the trigger's own settings, on every trigger", async () => {
  const areas = [{ box: [3200, 3200, 3210, 3210], plane: 0, perTick: 1 }];
  const variables = { asks: { type: "boolean", default: true }, says: { type: "string", default: "Bots?" }, where: { type: "choice", choices: ["fill-areas"], default: "fill-areas" } };
  const plain = Plan.triggers().map(({ id }) => ({ id, ask: true, question: "Bring in bots?" }));
  for (const id of ["fill-areas", "bounty-hunter-crater", "castle-wars-waiting", "lms-waiting", "pest-control-landers", "soul-wars-waiting"]) assert.ok(plain.some((trigger) => trigger.id === id), id);
  const triggers = [...plain.map((trigger) => ({ ...trigger, args: { areas } })), { id: "fill-areas", ask: "$asks", question: "$says", args: { areas } }, { id: "$where", ask: false, args: { areas } }];
  for (const trigger of triggers) {
    Plan.save({ ...CREW, variables: { ...CREW.variables, ...variables }, trigger });
    const before = Plan.get("crew");
    assert.deepEqual(before.trigger, trigger);
    const { deployed: _d, instances: _i, source: _s, solo: _solo, auto: _a, ...form } = (await post("/api/bot-scripts/overview", null, "GET")).plans.find((plan) => plan.id === "crew");
    const save = async (sent) => { await post("/api/bot-scripts/plan/save", { ...form, trigger: sent }); return Plan.get("crew").trigger; };
    assert.deepEqual(await save(form.trigger), trigger, "sent as it came");
    assert.deepEqual(await save({ id: trigger.id }), trigger, "a form that shows only the trigger's name");
    assert.deepEqual(await save({ ...form.trigger, ask: false, question: "" }), { id: trigger.id, ask: false, args: { areas } }, "changed in the form");
    const moved = [{ ...areas[0], box: [3300, 3300, 3310, 3310] }];
    assert.deepEqual((await save({ id: trigger.id, args: { areas: moved } })).args, { areas: moved });
    assert.equal(await save(null), undefined, "none");
  }
});

test("the plan list's form keeps them too, with the category, the variables and the groups", async () => {
  const grouped = { ...CREW, id: "grouped", rows: [{ name: "Fields", id: "fields", variables: { r: { type: "number", default: 4 } }, rows: [{ script: "walker", count: 1, params: { radius: "$r" } }, { script: "walker", count: 2, params: {} }] }] };
  Plan.save(grouped);
  for (const id of ["crew", "grouped"]) {
    const before = Plan.get(id);
    const shown = (await post("/api/bot-scripts/plans", null, "GET")).plans.find((plan) => plan.id === id);
    await post("/api/bot-scripts/plans", { id, name: "Renamed", rows: shown.rows });
    assert.deepEqual(Plan.get(id), { ...before, name: "Renamed" }, id);
  }
});

test("a copy made in the panel has them, and changing part of a plan leaves them", async () => {
  // What the panel's Duplicate sends: the listed plan without what is not the plan's own.
  const { deployed: _d, instances: _i, source: _s, solo: _solo, auto: _a, ...copy } = (await post("/api/bot-scripts/overview", null, "GET")).plans.find((plan) => plan.id === "crew");
  await post("/api/bot-scripts/plan/put", { plan: { ...copy, id: "crew-copy", name: "Crew (copy)" } });
  assert.deepEqual(optionsOf(Plan.get("crew-copy")), OPTIONS);
  await post("/api/bot-scripts/plan/update", { id: "crew", changes: { name: "Renamed" } });
  assert.deepEqual(optionsOf(Plan.get("crew")), OPTIONS);
});

test("a plan without options gets none", async () => {
  await post("/api/bot-scripts/plan/save", { id: "plain", name: "Plain", rows: [{ script: "walker", count: 1 }] });
  assert.deepEqual(optionsOf(Plan.get("plain")), {});
  // A player row turned into bots leaves the time limit that is only a player row's.
  await post("/api/bot-scripts/plan/save", { id: "plain", name: "Plain", rows: [{ script: "walker", count: 1, minutes: 5 }] });
  assert.equal(Plan.get("plain").rows[0].minutes, undefined);
});
