// Trailblazer League (2020) task catalog from the offline Wiki mirror (scripts/generate-league2-tasks.mjs).
// Skips when the mirror is not on this machine.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const WIKI_DB = process.env.WIKI_DB || path.join(os.homedir(), "src/decomp/osrs/wiki/wiki.db");
const SCRIPT = path.join(__dirname, "../scripts/generate-league2-tasks.mjs");

test("the offline catalog has every tier count, unique ids and no wiki markup", { skip: !fs.existsSync(WIKI_DB) }, () => {
  const out = path.join(os.tmpdir(), `league2-${process.pid}.json`);
  execFileSync(process.execPath, [SCRIPT, WIKI_DB, out], { stdio: "ignore" });
  const catalog = JSON.parse(fs.readFileSync(out, "utf8"));
  fs.unlinkSync(out);
  const tasks = catalog.tasks;
  assert.equal(tasks.length, 1020);
  const perTier = {};
  for (const task of tasks) perTier[task.tier] = (perTier[task.tier] ?? 0) + 1;
  assert.deepEqual(perTier, { 1: 208, 2: 268, 3: 246, 4: 267, 5: 31 });
  assert.equal(new Set(tasks.map((task) => task.id)).size, tasks.length);
  const points = { 1: 10, 2: 50, 3: 100, 4: 250, 5: 500 };
  for (const task of tasks) assert.equal(task.points, points[task.tier]);
  for (const task of tasks) assert.doesNotMatch(`${task.name} ${task.description}`, /\{\{|\}\}|\[\[|\]\]/);
});
