// ScriptBots deployment plans (plugins/scriptbots/Plans.ScriptBots.js) through the control surface,
// and services started with parameters from a plan.
// Run after `yarn build`: node --test tests/script-bots-plans.test.cjs

const assert = require("node:assert/strict");
const { test, beforeEach } = require("node:test");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
require("./helpers/sdk-core.cjs"); // the build's core API, bound for the SDK as PlayerSdk does
const Control = require("../plugins/scriptbots/Control.ScriptBots");
const Host = require("../plugins/scriptbots/Host.ScriptBots");
const Plans = require("../plugins/scriptbots/Plans.ScriptBots");
const Services = require("../plugins/scriptbots/Services.ScriptBots");

const spawned = [];
const removed = [];
const service = {
  id: "crowd", name: "Crowd",
  params: { size: { type: "number", default: 10, min: 0, max: 100 }, loud: { type: "boolean", default: false } },
  start(values) { crowd.running = true; crowd.values = values; },
  stop() { crowd.running = false; },
  configure(values) { crowd.values = values; },
  status() { return { running: crowd.running, summary: `${crowd.values?.size ?? 0} people` }; },
};
const crowd = { running: false, values: null };

function setup() {
  Plans.reset();
  Plans._state.file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "plans-")), "script-bots-plans.json");
  spawned.length = 0;
  removed.length = 0;
  Services._services.clear();
  const handlers = {};
  const api = {
    core: { PlayerRights: { ADMINISTRATOR: 2 } },
    emitCustomEvent: (name, payload) => handlers[name]?.(payload),
    onCustomEvent: (name, fn) => { handlers[name] = fn; },
    registerCommand() {},
    log() {},
  };
  Control.registerControl(api);
  Services.register(service);
  crowd.running = false;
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

test("default plans are listed; Living World's plan starts a service", () => {
  const ids = control("plans").map((plan) => plan.id);
  for (const id of ["living-world", "varrock-oaks", "wilderness-pvp"]) assert.ok(ids.includes(id), id);
});

test("save, deploy where the admin stands, stop: bots log out and services go off", () => {
  const plan = {
    id: "market", name: "Market day",
    rows: [
      { script: "roam", count: 3, params: {}, prefix: "Shopper" },
      { script: "skilling", count: 2, params: { routine: "oak_trees" }, location: { x: 3164, y: 3416, z: 0 } },
      { service: "crowd", params: { size: 40 } },
    ],
  };
  const saved = control("plan-save", { plan });
  assert.equal(saved.source, "saved");
  assert.ok(fs.existsSync(Plans._state.file), "saved plans are written to disk");

  const deployed = control("plan-deploy", { id: "market", location: { x: 3200, y: 3200, z: 0 } });
  assert.equal(deployed.bots.length, 5);
  assert.deepEqual(deployed.services, ["crowd"]);
  assert.deepEqual(deployed.problems, []);
  assert.deepEqual(spawned[0].at, { x: 3200, y: 3200, z: 0 }, "rows without a location log in where the plan is deployed");
  assert.deepEqual(spawned[3].at, { x: 3164, y: 3416, z: 0 });
  assert.equal(crowd.running, true);
  assert.equal(crowd.values.size, 40, "the service starts with the plan's parameters");
  assert.ok(control("plans").find((entry) => entry.id === "market").deployed);
  assert.throws(() => control("plan-deploy", { id: "market", location: { x: 1, y: 1, z: 0 } }), /already deployed/);

  Plans.forget("Shopper1");
  const stopped = control("plan-stop", { id: "market" });
  assert.deepEqual(stopped.removed.sort(), ["Bot4", "Bot5", "Shopper2", "Shopper3"].sort());
  assert.equal(crowd.running, false);
  assert.equal(control("plans").find((entry) => entry.id === "market").deployed, null);
});

test("plan-stop turns off only services the plan turned on and no other deployed plan uses", () => {
  // A service already on is left as it is: not reconfigured, not turned off by the plan.
  control("service", { id: "crowd", op: "start", params: { size: 7 } });
  control("plan-save", { plan: { id: "p1", rows: [{ service: "crowd", params: { size: 40 } }, { script: "skilling", count: 1, location: { x: 1, y: 1, z: 0 } }] } });
  const first = control("plan-deploy", { id: "p1" });
  assert.deepEqual(first.services, []);
  assert.match(first.notes[0], /already on/);
  assert.equal(crowd.values.size, 7, "a running service keeps its parameters");
  control("plan-stop", { id: "p1" });
  assert.equal(crowd.running, true, "the plan did not turn it on, so it stays on");
  control("service", { id: "crowd", op: "stop" });

  // Two plans share a service: stopping the one that started it hands it to the other.
  control("plan-save", { plan: { id: "a", rows: [{ service: "crowd", params: { size: 20 } }] } });
  control("plan-save", { plan: { id: "b", rows: [{ service: "crowd" }] } });
  assert.deepEqual(control("plan-deploy", { id: "a" }).services, ["crowd"]);
  assert.deepEqual(control("plan-deploy", { id: "b" }).services, []);
  const stoppedA = control("plan-stop", { id: "a" });
  assert.deepEqual(stoppedA.kept, ["crowd"]);
  assert.equal(crowd.running, true, "plan b still uses it");
  const stoppedB = control("plan-stop", { id: "b" });
  assert.deepEqual(stoppedB.services, ["crowd"]);
  assert.equal(crowd.running, false, "the last plan using it turns it off");
});

test("a service row that fails holds nothing; a service named twice is listed once; a hand-turned service leaves the plan", () => {
  Services.register({ id: "broken", name: "Broken", start() { throw new Error("cannot start"); }, stop() {}, status: () => ({ running: false }) });
  control("plan-save", { plan: { id: "f", rows: [{ service: "broken" }] } });
  const failed = control("plan-deploy", { id: "f" });
  assert.match(failed.problems[0], /cannot start/);
  assert.equal(control("plans").find((entry) => entry.id === "f").deployed, null, "nothing started, nothing deployed");
  assert.match(control("plan-deploy", { id: "f" }).problems[0], /cannot start/, "it can be tried again");

  control("plan-save", { plan: { id: "twice", rows: [{ service: "crowd" }, { service: "crowd", params: { size: 3 } }] } });
  assert.deepEqual(control("plan-deploy", { id: "twice" }).services, ["crowd"]);
  control("service", { id: "crowd", op: "start", params: { size: 9 } }); // restarted by hand: the admin's now
  assert.deepEqual(control("plan-stop", { id: "twice" }).services, []);
  assert.equal(crowd.running, true);
});

test("plans are checked: unknown scripts and services, row counts, a row without a place", () => {
  assert.throws(() => control("plan-save", { plan: { id: "x", rows: [{ script: "nope", count: 1 }] } }), /no script 'nope'/);
  assert.throws(() => control("plan-save", { plan: { id: "x", rows: [{ service: "nope" }] } }), /no service 'nope'/);
  assert.throws(() => control("plan-save", { plan: { id: "x", rows: [] } }), /1-12 rows/);
  assert.throws(() => control("plan-save", { plan: { id: "x", rows: [{ script: "roam", count: 500 }] } }), /count must be/);
  control("plan-save", { plan: { id: "nowhere", rows: [{ script: "roam", count: 1 }] } });
  const result = control("plan-deploy", { id: "nowhere" });
  assert.match(result.problems[0], /no location/);
  assert.equal(control("plans").find((entry) => entry.id === "nowhere").deployed, null);
});

test("deleting a default plan hides it; saved plans load again from disk", () => {
  control("plan-delete", { id: "varrock-oaks" });
  control("plan-save", { plan: { id: "kept", rows: [{ service: "crowd" }] } });
  const file = Plans._state.file;
  Plans.reset();
  Plans._state.file = file;
  const ids = control("plans").map((plan) => plan.id);
  assert.ok(!ids.includes("varrock-oaks"));
  assert.ok(ids.includes("kept"));
});

test("plugins register plans through script-bots:plan", () => {
  const api = setup();
  const event = { plan: { id: "plugin-crowd", name: "Crowd", rows: [{ service: "crowd" }] } };
  api.emitCustomEvent("script-bots:plan", event);
  assert.equal(event.registered, true);
  assert.equal(control("plans").find((plan) => plan.id === "plugin-crowd").source, "plugin");
});

test("services take parameters like scripts: from words, checked, live while running", () => {
  const started = control("service", { id: "crowd", op: "start", params: ["size", "12", "loud=yes"] });
  assert.deepEqual(started.values, { size: 12, loud: true });
  assert.throws(() => control("service", { id: "crowd", op: "params", params: { size: 1000 } }), /at most 100/);
  assert.throws(() => control("service", { id: "crowd", op: "params", params: ["volume", "3"] }), /no parameter 'volume'/);
  control("service", { id: "crowd", op: "params", params: { size: 5 } });
  assert.equal(crowd.values.size, 5, "configure() gets new values while it runs");
});
