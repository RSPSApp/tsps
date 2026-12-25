// Run after `yarn build`: node --test tests/npc-examines.test.cjs
const assert = require("node:assert/strict");
const { test } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { NpcDefinition } = require("../dist/game/definition/NpcDefinition");
const examines = require("../data/definitions/npc-examines.json");
const gaps = require("../data/definitions/npc-examine-gaps.json");

test("an NPC with no Attack option gets its Wiki examine, not the generic line (#2127)", () => {
  const wiseOldMan = new NpcDefinition();
  Object.assign(wiseOldMan, { id: 2108, name: "Wise Old Man" });
  assert.equal(wiseOldMan.getExamine(), "A venerable and rich sage.");
});

test("the osrs-examines gap fill covers NPCs the Wiki dump misses", () => {
  const rocks = new NpcDefinition();
  Object.assign(rocks, { id: 101, name: "Rocks" });
  assert.equal(rocks.getExamine(), "A rocky outcrop.");
});

test("the gap file only holds ids the Wiki dump does not", () => {
  const overlapping = Object.keys(gaps).filter((id) => examines[id] !== undefined);
  assert.deepEqual(overlapping, []);
});

test("the gap file is minified and has no wiki markup", () => {
  const fs = require("node:fs");
  const path = require("node:path");
  const text = fs.readFileSync(path.join(__dirname, "../data/definitions/npc-examine-gaps.json"), "utf8");
  assert.doesNotMatch(text, /\n|": "/);
  assert.deepEqual(Object.entries(gaps).filter(([, value]) => /\[\[|\]\]|\{\{|\}\}|<[a-z/]|''|^N\/A$|^\*/i.test(value)), []);
});

test("an NPC the Wiki dump misses keeps the generic line", () => {
  const unknown = new NpcDefinition();
  Object.assign(unknown, { id: -5, name: "Wise Old Man" });
  assert.equal(unknown.getExamine(), "It's a Wise Old Man.");
});

test("the four ids the source has no text for still fall back", () => {
  // Both source rows exist, but their examine column is empty.
  for (const [id, name] of [[12110, "Hallowed Sepulchre Coffin"], [12111, "Hallowed Sepulchre Grand Coffin"],
    [13423, "Hunter guild member"], [13424, "Hunter guild member"]]) {
    const definition = new NpcDefinition();
    Object.assign(definition, { id, name });
    assert.equal(definition.getExamine(), `It's ${/^[AEIOU]/i.test(name) ? "an" : "a"} ${name}.`, String(id));
  }
});
