"use strict";
// Run: node --test tests/bot-plans-reload.test.cjs
// The shipped plan files read again without a server restart (sdk.plan prepareShipped).
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { test } = require("node:test");
const Plan = require("../plugins/player-sdk/plan/Plan.PlayerSdk");
const Plans = require("../plugins/player-sdk/plan/Plans.PlayerSdk");
const Triggers = require("../plugins/player-sdk/plan/Triggers.PlayerSdk");

const plan = (id, more = {}) => ({ id, name: id, category: "tools", rows: [{ script: "roam", count: 1 }], ...more });
const trigger = (id, more = {}) => ({ id, name: id, uses: "fill-areas", args: { areas: [{ box: [1, 1, 5, 5] }] }, ...more });

/** A folder with plan `a` and plan `b`, which defines a trigger of its own. */
function setup(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "bot-plans-"));
  const folder = path.join(root, "plans");
  fs.mkdirSync(folder);
  const write = (id, value) => fs.writeFileSync(path.join(folder, `${id}.json`), typeof value === "string" ? value : JSON.stringify(value));
  write("a", plan("a"));
  write("b", plan("b", { trigger: trigger("b-area") }));
  Plans.reset();
  Plans._state.file = path.join(root, "saved.json");
  Plan.configure({ shipped: folder });
  t.after(() => {
    Plans.reset();
    fs.rmSync(root, { recursive: true, force: true });
  });
  const prepare = (scripts = ["roam"]) => Plan.prepareShipped({ scripts });
  const reload = (scripts) => {
    const { commit, ...result } = prepare(scripts);
    commit();
    return result;
  };
  const run = (id) => Plans._state.deployed.set(`${id}_1`, { template: id, bots: ["Bot 1"], players: [], values: {}, rows: [], trigger: null });
  return { folder, write, prepare, reload, run };
}

const nothing = { added: [], changed: [], removed: [], edited: [], running: [] };
const triggerIds = () => Triggers.list().map((entry) => entry.id);

test("new, changed and deleted plan files, and their own triggers, come and go; nothing changes before commit", (t) => {
  const { folder, write, prepare, reload } = setup(t);
  assert.deepEqual(reload(), nothing);
  write("a", plan("a", { name: "Other" }));
  write("c", plan("c", { rows: [{ script: "fresh", count: 1 }], trigger: trigger("c-area") }));
  fs.rmSync(path.join(folder, "b.json"));
  prepare(["roam", "fresh"]);
  assert.equal(Plans.get("a").name, "a");
  assert.ok(triggerIds().includes("b-area") && !triggerIds().includes("c-area"));
  assert.deepEqual(reload(["roam", "fresh"]), { ...nothing, added: ["c"], changed: ["a"], removed: ["b"] });
  assert.equal(Plans.get("a").name, "Other");
  assert.throws(() => Plans.get("b"), /No plan/);
  assert.ok(!triggerIds().includes("b-area") && triggerIds().includes("c-area"));
});

test("a file that is no valid plan refuses the reload, and names what is wrong", (t) => {
  const { write, reload } = setup(t);
  for (const [bad, message] of [["{", /^Error: c\.json: /], [plan("c", { rows: [] }), /needs 1-/], [plan("c", { rows: [{ script: "nope", count: 1 }] }), /no script 'nope'/],
    [plan("a"), /two files/], [plan("c", { trigger: { id: "nope" } }), /no trigger 'nope'/], [plan("c", { trigger: trigger("c-area", { args: {} }) }), /./],
    [plan("c", { trigger: trigger("Bad Id") }), /Trigger ids/]]) {
    write("c", bad);
    assert.throws(() => reload(), message);
    assert.deepEqual(Plans.list().filter((entry) => entry.source === "default").map((entry) => entry.id).sort(), ["a", "b"]);
  }
});

test("a running plan keeps its plan and is named; its file cannot go while it runs", (t) => {
  const { folder, write, reload, run } = setup(t);
  run("a");
  write("a", plan("a", { name: "Other" }));
  assert.deepEqual(reload(), { ...nothing, changed: ["a"], running: ["a_1"] });
  fs.rmSync(path.join(folder, "a.json"));
  assert.throws(() => reload(), /a_1 still run a plan whose file is gone/);
  assert.equal(Plans.get("a").name, "Other");
});

test("an edit saved on this server stays over a changed file", (t) => {
  const { write, reload } = setup(t);
  Plans.save(plan("a", { name: "Edited" }));
  write("a", plan("a", { name: "File" }));
  assert.deepEqual(reload(), { ...nothing, changed: ["a"], edited: ["a"] });
  assert.equal(Plans.get("a").name, "Edited");
});

test("Hub ZIP templates belong to loaded entries only and preserve owner edits and deletions", t => {
  const { folder } = setup(t);
  const { readPluginZip, savePluginZip } = require("../plugins/tools/worldadmin/PluginZip.WorldAdmin");
  const AdmZip = require("adm-zip");
  const root = path.dirname(folder);
  const archive = (id, botPlans) => {
    const zip = new AdmZip();
    zip.addFile("plugin.json", Buffer.from(JSON.stringify({ format: 1, name: id, id, version: "1.0.0", description: id, botPlans })));
    zip.addFile(id + ".plugin.js", Buffer.from("throw new Error('do not execute a plan manifest');"));
    return readPluginZip(zip.toBuffer());
  };
  const install = (id, plans) => {
    const bundle = archive(id, plans);
    savePluginZip(root, bundle, []);
    return path.join(root, "imported", id, bundle.file);
  };
  t.after(() => Plans.pluginsLoaded({ files: [] }));
  assert.throws(() => archive("bad", [plan("valid"), plan("invalid", { rows: [] })]), /Invalid plugin ZIP/);
  assert.throws(() => archive("bad", [plan("duplicate"), plan("duplicate")]), /Invalid plugin ZIP/);
  const first = install("first", [plan("town")]);
  const second = install("second", [plan("other"), plan("town", { name: "Other" })]);
  const shadow = install("shadow", [plan("a", { name: "Override" })]);
  Plans.pluginsLoaded({ files: new Set([second, shadow, first]) });
  assert.equal(Plans.get("a").name, "a");
  assert.equal(Plans.get("town").name, "town");
  assert.equal(Plans.get("town").deployed, null);
  assert.throws(() => Plans.get("other"), /No plan/);
  Plans.pluginsLoaded({ files: [second] });
  assert.equal(Plans.get("town").name, "Other");
  Plans.save(plan("town", { name: "Edited" }));
  Plans.remove("other");
  Plans.pluginsLoaded({ files: [] });
  assert.equal(Plans.get("town").source, "saved");
  Plans.pluginsLoaded({ files: [second] });
  assert.equal(Plans.get("town").name, "Edited");
  assert.throws(() => Plans.get("other"), /No plan/);
});
