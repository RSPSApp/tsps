// Run after `yarn build`: node --test tests/osrs-examines-import.test.cjs
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test, before } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const objectGaps = require("../data/definitions/object-examine-gaps.json");
const npcGaps = require("../data/definitions/npc-examine-gaps.json");
const objectExamines = require("../data/definitions/object-examines.json");
const objectOverrides = require("../data/definitions/object-examine-overrides.json");
const npcExamines = require("../data/definitions/npc-examines.json");
const monsters = require("../data/definitions/monsters-complete.json");

const normalizeName = (value) => (value ?? "").replace(/\s+/g, " ").trim().toLowerCase();
const named = (definition) => Boolean(definition?.name) && definition.name !== "null";
const markup = /\[\[|\]\]|\{\{|\}\}|<[a-z/]|''|^N\/A$|^\(Unlit\)/i;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
});

test("the gap files are minified, sorted, and contain only real text", () => {
  for (const [file, gaps] of [["object-examine-gaps.json", objectGaps], ["npc-examine-gaps.json", npcGaps]]) {
    const text = fs.readFileSync(path.join(__dirname, "../data/definitions", file), "utf8");
    assert.doesNotMatch(text, /\n|": "/, file);
    const ids = Object.keys(gaps).map(Number);
    assert.deepEqual(ids, [...ids].sort((a, b) => a - b), `${file} ids`);
    for (const [id, examine] of Object.entries(gaps)) {
      assert.match(id, /^\d+$/, file);
      assert.equal(typeof examine, "string", `${file} ${id}`);
      assert.ok(examine.trim().length > 0, `${file} ${id}`);
      assert.doesNotMatch(examine, markup, `${file} ${id}`);
    }
  }
});

test("every object gap is a named cache object with no text from the other sources", () => {
  const count = CacheDefinitions.getCounts().objects;
  for (const id of Object.keys(objectGaps).map(Number)) {
    assert.ok(id < count, `object ${id} is out of range`);
    const definition = CacheDefinitions.getObject(id);
    assert.ok(named(definition), `object ${id} has no name`);
    assert.equal(objectExamines[String(id)], undefined, `object ${id} is in the Wiki dump`);
    assert.equal(objectOverrides[String(id)], undefined, `object ${id} is in the overrides`);
    assert.ok(!definition.desc || !definition.desc.trim(), `object ${id} has a cache desc`);
  }
});

test("every NPC gap is a named cache NPC with no text from the other sources", () => {
  const count = CacheDefinitions.getCounts().npcs;
  for (const id of Object.keys(npcGaps).map(Number)) {
    assert.ok(id < count, `npc ${id} is out of range`);
    const definition = CacheDefinitions.getNpc(id);
    assert.ok(named(definition), `npc ${id} has no name`);
    assert.equal(npcExamines[String(id)], undefined, `npc ${id} is in the Wiki dump`);
    const monster = monsters[String(id)];
    if (monster && normalizeName(monster.name) === normalizeName(definition.name)) {
      assert.ok(!(monster.examine ?? "").trim(), `npc ${id} is in monsters-complete.json`);
    }
    assert.ok(!definition.desc || !definition.desc.trim(), `npc ${id} has a cache desc`);
  }
});

test("every named NPC has examine text except the four empty source rows", () => {
  const count = CacheDefinitions.getCounts().npcs;
  const uncovered = [];
  for (let id = 0; id < count; id++) {
    const definition = CacheDefinitions.getNpc(id);
    if (!named(definition)) continue;
    if (npcExamines[String(id)] || npcGaps[String(id)]) continue;
    const monster = monsters[String(id)];
    if (monster && normalizeName(monster.name) === normalizeName(definition.name) && (monster.examine ?? "").trim()) continue;
    if (definition.desc && definition.desc.trim()) continue;
    uncovered.push(id);
  }
  assert.deepEqual(uncovered, [12110, 12111, 13423, 13424]);
});
