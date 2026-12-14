// The host panel's Bots views (panel/BotsPlans.WorldAdmin.js, panel/BotsWorld.WorldAdmin.js) run in the browser;
// these load them against a stub page and check the parts that are logic: the diff a plan edit sends to
// bot_plan update, and the colour a plan's players share on the map.
// Run: node --test tests/world-admin-bots-panel.test.cjs

const assert = require("node:assert/strict");
const { test } = require("node:test");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const plain = (value) => JSON.parse(JSON.stringify(value)); // across the vm's realm
const panel = path.join(__dirname, "../plugins/tools/worldadmin/panel");
function load(file) {
  const node = () => ({ setAttribute() {}, append() {}, addEventListener() {}, style: {}, children: [] });
  const window = {};
  const context = { window, document: { getElementById: () => null, head: { append() {} }, createElement: node, createElementNS: node, createTextNode: (text) => ({ nodeType: 3, text }) } };
  vm.runInNewContext(fs.readFileSync(path.join(panel, file), "utf8"), context);
  return window;
}

test("the panel serves its new files and the page loads them", () => {
  const http = fs.readFileSync(path.join(__dirname, "../plugins/tools/worldadmin/Http.WorldAdmin.js"), "utf8");
  const page = fs.readFileSync(path.join(panel, "page.html"), "utf8");
  for (const file of ["BotsPlans.WorldAdmin.js", "BotsWorld.WorldAdmin.js"]) {
    assert.ok(http.includes(`"${file}"`), `${file} is served`);
    assert.ok(page.includes(`/panel/${file}`), `${file} is loaded by the page`);
  }
});

test("changesFor: only what an edit changed goes to bot_plan update; a removed variable or trigger is null", () => {
  const { changesFor } = load("BotsPlans.WorldAdmin.js").LocalBotsPlans;
  const original = { id: "p", name: "P", description: "", category: "world", rows: [{ script: "roam", count: 1, params: {} }], variables: { a: { type: "number", default: 1 }, b: { type: "number", default: 2 } }, trigger: { id: "t", ask: true } };
  assert.deepEqual(plain(changesFor(original, plain(original))), {}, "nothing changed");
  const edited = JSON.parse(JSON.stringify(original));
  edited.name = "Renamed";
  edited.rows[0].count = 3;
  delete edited.variables.b;
  edited.variables.c = { type: "boolean", default: false };
  delete edited.trigger;
  delete edited.category;
  assert.deepEqual(plain(changesFor(original, edited)), {
    name: "Renamed", rows: [{ script: "roam", count: 3, params: {} }], category: null, trigger: null, variables: { c: { type: "boolean", default: false }, b: null },
  });
});

test("colours: a plan's run has one colour everywhere; players without a plan are grey", () => {
  const { colourOf } = load("BotsWorld.WorldAdmin.js").LocalBotsWorld;
  assert.equal(colourOf("castle-wars_1"), colourOf("castle-wars_1"));
  assert.notEqual(colourOf("castle-wars_1"), colourOf("castle-wars_2"));
  assert.equal(colourOf(null), "#9aa0a6");
  const hue = (run) => Number(/hsl\((\d+)/.exec(colourOf(run))[1]);
  const apart = Math.abs(hue("varrock-oaks_1") - hue("varrock-oaks_2"));
  assert.ok(Math.min(apart, 360 - apart) >= 30, "two runs of one plan are told apart (" + apart + "° apart)");
});

test("a run reads as its plan's name, a second copy with #2; an unknown run as its id", () => {
  const { runName } = load("BotsWorld.WorldAdmin.js").LocalBotsWorld;
  const world = { runs: [{ run: "castle-wars_1", name: "Castle Wars game" }, { run: "castle-wars_2", name: "Castle Wars game" }] };
  assert.equal(runName(world, "castle-wars_1"), "Castle Wars game");
  assert.equal(runName(world, "castle-wars_2"), "Castle Wars game #2");
  assert.equal(runName(world, "gone_3"), "gone_3");
  assert.equal(runName(world, null), "No plan");
});

test("the Bots section has four tabs: World (map, players and a bot's controls in one), Plans, Running, Startup", () => {
  const source = fs.readFileSync(path.join(panel, "Bots.WorldAdmin.js"), "utf8");
  const tabs = /var TABS = (\[\[.*\]\]);/.exec(source);
  assert.ok(tabs, "TABS is declared");
  assert.deepEqual(JSON.parse(tabs[1]).map((tab) => tab[0]), ["world", "plans", "runs", "startup"]);
  assert.deepEqual(JSON.parse(tabs[1]).map((tab) => tab[1]), ["World", "Plans", "Running", "Startup"]);
  const world = load("BotsWorld.WorldAdmin.js").LocalBotsWorld;
  assert.equal(typeof world.worldView, "function");
  assert.ok(/botControls/.test(source), "the world view gets the bot controls from the panel");
});

test("a script's plain list param (no item spec, e.g. loot) gets a comma-separated input, not a crash", () => {
  const { valueInput } = load("BotsPlans.WorldAdmin.js").LocalBotsPlans;
  let got;
  assert.doesNotThrow(() => valueInput({ type: "list", label: "Loot", default: ["Coins"] }, undefined, (next) => { got = next; }, "loot"));
  assert.doesNotThrow(() => valueInput({ type: "list", label: "Keep", default: [] }, ["axe", "net"], (next) => { got = next; }, "keep"));
});
