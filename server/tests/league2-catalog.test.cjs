// Trailblazer League (2020) task catalog from the offline Wiki mirror (scripts/generate-league2-tasks.mjs).
// The parser is tested on a fixture; the whole-catalog test skips when the mirror is not on this machine.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const WIKI_DB = process.env.WIKI_DB || path.join(os.homedir(), "src/decomp/osrs/wiki/wiki.db");
const SCRIPT = path.join(__dirname, "../scripts/generate-league2-tasks.mjs");

test("the parser reads multi-line rows, strips markup, skips the Clues view and refuses an unknown tier", async () => {
  const { parsePages, plain, withIds } = await import(require("node:url").pathToFileURL(SCRIPT).href);
  const page = (region, text) => ({ title: `Trailblazer League (2020)/Tasks/${region}`, text });
  const clue = "{{LeagueTaskRow|Open a Casket|Open a [[Reward casket|casket]].}}";
  const general = `===Easy===\n${clue}\n===Hard===\n{{LeagueTaskRow|Find the Tribe\n|Finish ''it''.\n|s={{SCP|Thieving|21}} {{Boostable|no}}\n|other={{SCP|Quest|[[The Lost Tribe]]}}}}`;
  const tasks = withIds(parsePages([
    page("Clues", `===Easy===\n${clue}`),
    page("General", general),
    page("Misthalin", "===Easy===\n{{LeagueTaskRow|Open a Casket|Again.}}"),
  ]));
  assert.deepEqual(tasks.map((t) => [t.id, t.tier, t.points, t.region]), [
    ["open-a-casket-general", 1, 10, "General"],
    ["find-the-tribe", 3, 100, "General"],
    ["open-a-casket-misthalin", 1, 10, "Misthalin"],
  ]);
  assert.equal(tasks[0].description, "Open a casket.");
  assert.equal(tasks[1].description, "Finish it.");
  assert.equal(tasks[1].requirements, "Thieving 21; Quest The Lost Tribe");
  assert.equal(plain("{{Coins|10}} Coins or {{SCP|Diary}} Desert diary, {{SCP|Slayer}}"), "10 coins or Desert diary, Slayer");
  assert.equal(plain("Requires {{TB|Asgarnia}}"), "Requires Asgarnia");
  assert.throws(() => parsePages([page("General", "===Grand===\n" + clue)]), /unknown tier/);
});

test("the offline catalog has every tier count, unique ids and no wiki markup", { skip: !fs.existsSync(WIKI_DB) }, () => {
  const out = path.join(os.tmpdir(), `league2-${process.pid}.json`);
  execFileSync(process.execPath, [SCRIPT, WIKI_DB, out], { stdio: "ignore" });
  const catalog = JSON.parse(fs.readFileSync(out, "utf8"));
  fs.unlinkSync(out);
  const tasks = catalog.tasks;
  // The totals of the Wiki's Trailblazer League (2020)/Tasks summary table.
  assert.equal(tasks.length, 963);
  const perTier = {};
  for (const task of tasks) perTier[task.tier] = (perTier[task.tier] ?? 0) + 1;
  assert.deepEqual(perTier, { 1: 202, 2: 254, 3: 223, 4: 253, 5: 31 });
  assert.equal(new Set(tasks.map((task) => task.id)).size, tasks.length);
  const points = { 1: 10, 2: 50, 3: 100, 4: 250, 5: 500 };
  for (const task of tasks) assert.equal(task.points, points[task.tier]);
  assert.equal(tasks.reduce((sum, task) => sum + task.points, 0), 115770);
  for (const task of tasks) assert.doesNotMatch(`${task.name} ${task.description} ${task.requirements}`, /\{\{|\}\}|\[\[|\]\]/);
});
