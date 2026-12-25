// Run after `yarn build`: node --test tests/object-examines.test.cjs
const assert = require("node:assert/strict");
const { test, before } = require("node:test");
const path = require("node:path");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { ObjectDefinition } = require("../dist/game/definition/ObjectDefinition");
const examines = require("../data/definitions/object-examines.json");
const overrides = require("../data/definitions/object-examine-overrides.json");
const gaps = require("../data/definitions/object-examine-gaps.json");

before(async () => {
  const { CachePipeline } = require("../dist/game/cache/CachePipeline");
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  ObjectDefinition.init();
});

test("a tree's examine is the Wiki's, per version of the tree", () => {
  assert.equal(ObjectDefinition.forId(1276).getExamine(), "One of the most common trees in Gielinor.");
  assert.equal(ObjectDefinition.forId(1278).getExamine(), "A commonly found tree.");
});

test("an examine captured live wins over the Wiki's and covers ids its pages miss", () => {
  for (const [id, text] of Object.entries(overrides)) assert.equal(ObjectDefinition.examineText(Number(id)), text, `object ${id}`);
  assert.equal(ObjectDefinition.forId(6768).getExamine(), "A good source of books!", "poh_bookcase1, on no Wiki page");
});

test("the osrs-examines gap fill covers ids the Wiki dump and captures miss", () => {
  // A door, a ladder and a rock pile, none of them on a Wiki scenery page.
  assert.equal(ObjectDefinition.forId(4).getExamine(), "The door is closed.");
  assert.equal(ObjectDefinition.forId(10).getExamine(), "I can climb down this.");
  assert.equal(ObjectDefinition.forId(12).getExamine(), "A pile of rocks is blocking my path.");
});

test("every named object has examine text except five missing from the pinned capture", () => {
  const missing = [];
  for (let id = 0; id < ObjectDefinition.totalObjects; id++) {
    const definition = ObjectDefinition.forId(id);
    if (!definition || !definition.getName() || definition.getName() === "null") continue;
    if (!ObjectDefinition.examineText(id) && !definition.description) missing.push(id);
  }
  assert.deepEqual(missing, [63484, 63485, 63929, 63935, 63941]);
});

test("an object with no recorded examine keeps the generic line", () => {
  const original = ObjectDefinition.examineText;
  ObjectDefinition.examineText = () => null;
  try {
    assert.equal(ObjectDefinition.forId(1).getExamine(), "It's a Crate.");
    assert.equal(ObjectDefinition.forId(0).getExamine(), "It's nothing special.");
  } finally {
    ObjectDefinition.examineText = original;
  }
});

test("the gap file only holds ids the Wiki dump and captures do not", () => {
  const overlapping = Object.keys(gaps).filter((id) => examines[id] !== undefined || overrides[id] !== undefined);
  assert.deepEqual(overlapping, []);
});

test("all three files are minified, and no wiki markup or placeholders are left in the texts", () => {
  const fs = require("node:fs");
  for (const file of ["object-examines.json", "object-examine-overrides.json", "object-examine-gaps.json"]) {
    assert.doesNotMatch(fs.readFileSync(path.join(__dirname, "../data/definitions", file), "utf8"), /\n|": "/, file);
  }
  const leftovers = Object.entries({ ...examines, ...overrides }).filter(([, text]) => /\[\[|\]\]|\{\{|\}\}|<[a-z/]|''|^N\/A$|^\(Unlit\)|^\*/i.test(text));
  assert.deepEqual(leftovers, []);
  // The capture may legitimately start with an asterisk ("*cough*"), so only markup is rejected there.
  const gapLeftovers = Object.entries(gaps).filter(([, text]) => /\[\[|\]\]|\{\{|\}\}|<[a-z/]|''|^N\/A$|^\(Unlit\)/i.test(text));
  assert.deepEqual(gapLeftovers, []);
});

test("every override still differs from the dump (an override the dump caught up with can go)", () => {
  const same = Object.entries(overrides).filter(([id, text]) => examines[id] === text).map(([id]) => id);
  assert.deepEqual(same, []);
});
