// Run after `yarn build`: node --test tests/addin-definitions.test.cjs (needs no cache)
//
// What addins change in main's items, NPCs and objects (AddinDefinitions.ts): an addin whose change is refused is named, and the changes
// of the others stay. The same goes for the stats that Addins.plugin.js gives their items.
"use strict";

const assert = require("node:assert/strict");
const { test, afterEach } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const { applyAddinDefinitions } = require("../dist/game/cache/AddinDefinitions");
const { mergeLayers, refusal } = require("../../addins/engine/plan.cjs");
const AddinsPlugin = require("../plugins/world/Addins.plugin.js");

afterEach(() => { delete globalThis.__tspsAddins; });

/**
 * Runs the changes `layers` and registers the plugin; `refuse(rows)` is what CacheDefinitions refuses. Returns the fields per item, the
 * addins that failed and the items that got stats.
 */
function apply(t, layers, refuse = () => false, { added = new Map(), stats = [] } = {}) {
  let registered = [];
  t.mock.method(CacheDefinitions, "getItem", () => ({ name: "base", stackable: 0 }));
  t.mock.method(CacheDefinitions, "registerCustomDefinitions", (rows, source) => {
    if (refuse(rows)) throw new Error("refused");
    if (source === "addins:changes") registered = rows;
  });
  const failed = [];
  globalThis.__tspsAddins = {
    rows: { added, layers, changed: mergeLayers(layers) }, mergeLayers, stats, ...refusal,
    fail: (name) => failed.push(name),
  };
  applyAddinDefinitions();
  assert.deepEqual(globalThis.__tspsAddins.rows.changed, registered, "what the server uses later is what was registered");
  const withStats = [];
  const api = new Proxy({ core: { ItemDefinition: { registerCustom: (id, baseId, raw) => withStats.push([id, raw.standAnim]) } } },
    { get: (target, key) => target[key] ?? (() => {}) });
  AddinsPlugin.register(api);
  return { withStats, fields: Object.fromEntries(registered.map((row) => [row.id, row.fields])), failed };
}
const change = (addin, id, fields) => ({ addin, kind: "item", id, fields });

test("an unknown field only takes its own addin's changes along, also in a row that both change", (t) => {
  const { fields, failed } = apply(t, [change("good", 1, { name: "New" }), change("bad", 2, { nonsense: 1 }), change("bad", 1, { stackable: 1 })]);
  assert.deepEqual(fields, { 1: { name: "New" } });
  assert.deepEqual(failed, ["bad"]);
});

test("a change that the cache's definitions refuse is that addin's too", (t) => {
  const { fields, failed } = apply(t, [change("bad", 2, { name: "x" }), change("good", 1, { name: "New" })], (rows) => rows.some((row) => row.id === 2));
  assert.deepEqual(fields, { 1: { name: "New" } });
  assert.deepEqual(failed, ["bad"]);
});

test("without a refusal every change is used, in one row per item", (t) => {
  const { fields, failed } = apply(t, [change("one", 1, { name: "New" }), change("two", 1, { stackable: 1 })]);
  assert.deepEqual(fields, { 1: { name: "New", stackable: 1 } });
  assert.deepEqual(failed, []);
});

test("the stats of a refused change aren't used either", (t) => {
  const stats = [{ addin: "good", id: 1, baseId: 1, stats: { standAnim: 5 } }, { addin: "bad", id: 2, baseId: 2, stats: { standAnim: 1234 } }];
  const { withStats, failed } = apply(t, [change("good", 1, { name: "New" }), change("bad", 2, { nonsense: 1 })], undefined, { stats });
  assert.deepEqual(withStats, [[1, 5]]);
  assert.deepEqual(failed, ["bad"]);
});

test("a new item that is refused gets no stats, and its addin's changes stay", (t) => {
  const added = new Map([["one", [{ kind: "item", id: 60000, baseId: null, fields: { nonsense: 1 } }]]]);
  const stats = [{ addin: "one", added: true, id: 60000, baseId: -1, stats: { standAnim: 7 } }, { addin: "one", id: 1, baseId: 1, stats: { standAnim: 5 } }];
  const { withStats, fields, failed } = apply(t, [change("one", 1, { name: "New" })], undefined, { added, stats });
  assert.deepEqual(withStats, [[1, 5]]);
  assert.deepEqual(fields, { 1: { name: "New" } });
  assert.deepEqual(failed, ["one"]);
});
