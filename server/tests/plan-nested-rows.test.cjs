// Plans: variables in the trigger, variables on a row, and groups of rows nested to any depth (innermost variable wins).
// Run after `yarn build`: node --test tests/plan-nested-rows.test.cjs

const assert = require("node:assert/strict");
const { test, beforeEach } = require("node:test");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
require("./helpers/sdk-core.cjs");
const Plan = require("../plugins/player-sdk/plan/Plan.PlayerSdk");
const Plans = require("../plugins/player-sdk/plan/Plans.PlayerSdk");
const Triggers = require("../plugins/player-sdk/plan/Triggers.PlayerSdk");

const log = [];
const AT = { x: 3200, y: 3200, z: 0 };
beforeEach(() => {
  Plans.reset();
  Plans._state.file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "nested-")), "bot-plans.json");
  log.length = 0;
  Plan.useHost({
    deployBots: ({ script, count, params }) => ({ spawned: Array.from({ length: count }, (_, i) => { log.push([script, JSON.stringify(params)]); return `B${log.length}_${i}`; }) }),
    removeBot: () => {}, setParams: () => {}, entries: () => [], play: () => {}, unplay: () => {}, setup: () => {},
    scripts: () => new Map([["skilling", {}], ["roam", {}]]), runs: () => true, api: null,
  });
});

const leaf = (script, count, params = {}) => ({ script, count, params });
const num = (def) => ({ type: "number", default: def });

test("a flat plan is unchanged", () => {
  const plan = Plans.normalize({ id: "flat", rows: [leaf("skilling", 2), leaf("roam", 1)] });
  assert.deepEqual(plan.rows.map((r) => r.script), ["skilling", "roam"]);
  assert.equal(Plans.leaves(plan.rows).length, 2);
});

test("a group's variables override the plan's and the row's own override the group's", () => {
  Plan.save({
    id: "tree", variables: { n: num(1) },
    rows: [
      leaf("skilling", "$n", { level: "$n" }),
      { id: "squad", variables: { n: num(5) }, rows: [
        leaf("skilling", "$n"),
        { variables: { n: num(7) }, rows: [leaf("roam", "$n"), { ...leaf("roam", "$n"), variables: { n: num(9) } }] },
      ] },
    ],
  });
  const plan = Plans.get("tree");
  assert.deepEqual(Plans.expand(plan, Plans.resolveVariables(plan, {})).map((r) => r.count), [1, 5, 7, 9]);
  // a run sets a scoped variable by "<scope>.<name>": an id, or the path of positions (below an id: "squad.2")
  const set = Plans.resolveVariables(plan, { n: 2, "squad.n": 3, "squad.2.n": 4 });
  assert.deepEqual(Plans.expand(plan, set).map((r) => r.count), [2, 3, 4, 9]);
  const result = Plan.deploy("tree", { location: AT, trigger: "now", variables: { "squad.n": "6" } });
  assert.equal(result.bots.length, 1 + 6 + 7 + 9);
  assert.deepEqual(Plan.preview("tree", { location: AT, trigger: "now" }).rows.map((r) => r.count), [1, 5, 7, 9]);
});

test("rows are counted over the leaves, an undeclared variable and a deep nest are rejected", () => {
  assert.throws(() => Plans.normalize({ id: "x", rows: [{ rows: [leaf("skilling", "$gone")] }] }), /not declared/);
  assert.throws(() => Plans.normalize({ id: "x", variables: { a: num(1) }, rows: [{ variables: { b: num(1) }, rows: [leaf("skilling", 1)] }, leaf("skilling", "$b")] }), /not declared/);
  assert.throws(() => Plans.normalize({ id: "x", rows: Array.from({ length: 13 }, () => leaf("skilling", 1)) }), /1-12 rows/);
  assert.throws(() => Plans.normalize({ id: "x", rows: [{ rows: Array.from({ length: 13 }, () => leaf("skilling", 1)) }] }), /1-12 rows/);
  let deep = [leaf("skilling", 1)];
  for (let i = 0; i < 7; i++) deep = [{ rows: deep }];
  assert.throws(() => Plans.normalize({ id: "x", rows: deep }), /nest at most/);
  assert.throws(() => Plans.normalize({ id: "x", rows: [{ id: "a", rows: [leaf("skilling", 1)] }, { id: "a", rows: [leaf("skilling", 1)] }] }), /used twice/);
  assert.throws(() => Plans.normalize({ id: "x", rows: [{ rows: [] }] }), /needs rows/);
});

test("parameters and solo detection see through groups", () => {
  Plan.save({ id: "g", variables: { n: num(1) }, rows: [{ variables: { n: num(4) }, rows: [leaf("skilling", "$n", { level: "$n" })] }] });
  const [row] = Plan.parameters("g");
  assert.equal(row.count, 4);
  assert.equal(row.params.find((p) => p.key === "level").value, 4);
  assert.equal(Plans.list().find((p) => p.id === "g").rows.length, 1);
});

test("the trigger takes variables in its args and a choice variable picks it", () => {
  const seen = [];
  for (const id of ["tone-a", "tone-b"]) Triggers.registerTrigger({ id, name: id, check: (args) => seen.push([id, JSON.stringify(args)]), tick: () => {} });
  Plan.save({
    id: "wait", variables: { which: { type: "choice", choices: ["tone-a", "tone-b"], default: "tone-a" }, size: num(3) },
    trigger: { id: "$which", args: { size: "$size", fixed: 1 } }, rows: [leaf("skilling", "$size")],
  });
  assert.throws(() => Plans.normalize({ id: "bad", trigger: { id: "$nope" }, rows: [leaf("skilling", 1)] }), /not declared/);
  assert.throws(() => Plans.normalize({ id: "bad", variables: { n: num(1) }, trigger: { id: "$n" }, rows: [leaf("skilling", 1)] }), /must be a choice/);
  const run = Plan.deploy("wait", { location: AT, variables: { which: "tone-b", size: "8" } });
  assert.equal(run.waiting, "tone-b");
  const waiting = [...Plans._state.deployed.values()][0];
  assert.deepEqual(waiting.trigger.args, { size: 8, fixed: 1 });
  assert.equal(waiting.rows[0].count, 8);
});

test("the whole trigger is one setting; its ask and question can be settings too", () => {
  const seen = [];
  for (const id of ["whole-a", "whole-b"]) Triggers.registerTrigger({ id, name: id, check: (args) => seen.push([id, JSON.stringify(args)]), tick: () => {} });
  const trigger = {
    type: "object", fields: {
      id: { type: "choice", choices: ["whole-a", "whole-b"], default: "whole-a" }, ask: { type: "boolean", default: true },
      question: { type: "string", default: "Fill it?" }, args: { type: "object", fields: { size: num(4) } },
    },
  };
  Plan.save({ id: "whole", variables: { trigger }, trigger: "$trigger", rows: [leaf("skilling", 2)] });
  assert.equal(Plans.get("whole").trigger, "$trigger");
  assert.ok(seen.some(([id, args]) => id === "whole-b" && args.includes('"size":4')), "checked for every trigger the id allows");
  assert.deepEqual(Plans.triggerOf(Plans.get("whole")), { id: "whole-a", ask: true, question: "Fill it?", args: { size: 4 } });
  assert.throws(() => Plans.normalize({ id: "bad", variables: { t: num(1) }, trigger: "$t", rows: [leaf("skilling", 1)] }), /object variable/);
  assert.throws(() => Plans.normalize({ id: "bad", variables: { t: { ...trigger, fields: { ...trigger.fields, ask: num(1) } } }, trigger: "$t", rows: [leaf("skilling", 1)] }), /ask must be a boolean/);
  Plan.deploy("whole", { location: AT, variables: { trigger: { id: "whole-b", ask: false, question: "Go?", args: { size: 9 } } } });
  const waiting = [...Plans._state.deployed.values()][0];
  assert.deepEqual([waiting.trigger.id, waiting.trigger.ask, waiting.trigger.question, waiting.trigger.args], ["whole-b", false, "Go?", { size: 9 }]);
  assert.equal(Plan.scriptTriggers("skilling").find((entry) => entry.plan === "whole").id, "whole-a");

  Plan.save({ id: "texts", variables: { go: { type: "boolean", default: true }, say: { type: "string", default: "Join?" } }, trigger: { id: "whole-a", ask: "$go", question: "$say", args: {} }, rows: [leaf("skilling", 1)] });
  assert.deepEqual(Plans.triggerOf(Plans.get("texts")), { id: "whole-a", ask: true, question: "Join?", args: {} });
  assert.throws(() => Plans.normalize({ id: "bad", variables: { go: num(1) }, trigger: { id: "whole-a", ask: "$go" }, rows: [leaf("skilling", 1)] }), /must be a boolean/);
});

test("variables inside variables: object, list, tile and box, with path references", () => {
  const checked = [];
  Triggers.registerTrigger({ id: "areas-t", name: "areas", check: (args) => checked.push(JSON.stringify(args)), tick: () => {} });
  Plan.save({
    id: "areas",
    variables: {
      home: { type: "tile", default: { x: 3222, y: 3218, z: 0 } },
      areas: { type: "list", min: 1, max: 4, item: { type: "object", fields: {
        box: { type: "box", default: [3200, 3200, 3210, 3210] },
        players: { type: "number", default: 5, min: 1, max: 50 },
      } } },
      crew: { type: "object", fields: { size: { type: "number", default: 2, min: 0, max: 9 }, tile: { type: "tile", default: { x: 3000, y: 3000, z: 0 } } } },
    },
    trigger: { id: "areas-t", args: { areas: "$areas", first: "$areas.1.players" } },
    rows: [{ script: "roam", count: "$crew.size", location: "$crew.tile", params: { around: "$home", n: "$areas.1.players" } }],
  });
  const plan = Plans.get("areas");
  assert.deepEqual(plan.variables.areas.default, [{ box: [3200, 3200, 3210, 3210], players: 5 }]); // `min` items of the item's defaults
  assert.ok(checked.some((text) => text.includes('"first":5')), "the trigger's args are checked with the defaults filled in");
  const values = Plans.resolveVariables(plan, { crew: { size: 4 }, areas: [{ box: [1, 2, 3, 4], players: 7 }, { players: 9 }] });
  assert.deepEqual(values.crew, { size: 4, tile: { x: 3000, y: 3000, z: 0 } }); // an object value names only some fields
  const [row] = Plans.expand(plan, values);
  assert.equal(row.count, 4);
  assert.deepEqual(row.location, { x: 3000, y: 3000, z: 0 });
  assert.deepEqual(row.params, { around: { x: 3222, y: 3218, z: 0 }, n: 7 });
  assert.deepEqual(Plans.triggerWith(plan.trigger, values).args, { areas: values.areas, first: 7 });
  // values are checked as deeply as the specs
  assert.throws(() => Plans.resolveVariables(plan, { areas: [] }), /1-4 items/);
  assert.throws(() => Plans.resolveVariables(plan, { areas: [{ players: 99 }] }), /1-50/);
  assert.throws(() => Plans.resolveVariables(plan, { areas: [{ box: [5, 5, 1, 1] }] }), /box/);
  assert.throws(() => Plans.resolveVariables(plan, { crew: { nope: 1 } }), /no field 'nope'/);
  assert.throws(() => Plans.resolveVariables(plan, { home: { x: -1, y: 0 } }), /tile/);
  // a path must lead somewhere
  assert.throws(() => Plans.normalize({ id: "x", variables: plan.variables, rows: [{ script: "roam", count: "$crew.nope" }] }), /no part 'nope'/);
  assert.throws(() => Plans.normalize({ id: "x", variables: plan.variables, rows: [{ script: "roam", params: { a: "$home.w" } }] }), /no part 'w'/);
  // text from a form: JSON
  assert.deepEqual(Plans.coerceVariables(plan, { home: '{"x":1,"y":2}' }), { home: { x: 1, y: 2 } });
  // it deploys
  const run = Plan.deploy("areas", { location: AT, trigger: "now", variables: { crew: { size: 3 } } });
  assert.equal(run.bots.length, 3);
  assert.equal(Plan.parameters("areas").length, 1);
});

test("a group can declare an object variable that overrides the plan's", () => {
  const spec = (size) => ({ type: "object", fields: { size: { type: "number", default: size } } });
  const plan = Plans.normalize({ id: "o", variables: { crew: spec(1) }, rows: [
    { script: "roam", count: "$crew.size" }, { variables: { crew: spec(6) }, rows: [{ script: "roam", count: "$crew.size" }] } ] });
  assert.deepEqual(Plans.expand(plan, Plans.resolveVariables(plan, {})).map((r) => r.count), [1, 6]);
});
