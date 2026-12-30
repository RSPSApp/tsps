// Run after `yarn build`: node --test tests/ramarno-subsequent-talks.test.cjs
// Ramarno's talks after he has been met in Below Ice Mountain: the subsequent variant by
// whether Thurgo has been met (The Giant Dwarf), and the after-Desert-Treasure-II variant
// once that is complete (Wiki Transcript:Ramarno); real dispatch via quest-capture-harness;
// no client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "one_small_favour";

const TILE = [3222, 3218, 0];
const RAMARNO = 10684;
before(() => h.setup([TILE], { definitions: true }));
after(() => h.teardown());

async function talk(t, opts, picks = []) {
  const f = h.actor(t, { at: [TILE[0], TILE[1] - 1, 0], stage: 0, ...opts });
  const npc = h.spawn(f, RAMARNO, TILE);
  return h.converse(f, () => h.talk(f, npc), picks);
}

const MET = { done: ["below_ice_mountain"], attributes: { "quest.below_ice_mountain.met-ramarno": 2 } };

test("met Ramarno, Thurgo not yet met: the not-yet-met subsequent talk", async (t) => {
  const lines = await talk(t, MET);
  assert.ok(lines.some((line) => line.includes("plenty of questions")), JSON.stringify(lines));
  assert.ok(!lines.some((line) => line.includes("another dwarf")), JSON.stringify(lines));
});

test("met Ramarno, Thurgo met (the Giant Dwarf's pie): the met-Thurgo subsequent talk", async (t) => {
  const lines = await talk(t, { done: ["below_ice_mountain"], attributes: { ...MET.attributes, "quest.giant_dwarf.pie": 1 } }, ["What can I do here?"]);
  assert.ok(lines.some((line) => line.includes("isn't the city it once was")), JSON.stringify(lines));
});

test("met Ramarno, Giant Dwarf complete (registered key): the met-Thurgo talk", async (t) => {
  // Pie cleared: completing Giant Dwarf in the harness sets it, which would mask a wrong quest key.
  const lines = await talk(t, { done: ["below_ice_mountain", "giant_dwarf"], attributes: { ...MET.attributes, "quest.giant_dwarf.pie": 0 } });
  assert.ok(lines.some((line) => line.includes("What happened to the other Imcando Dwarves?")), JSON.stringify(lines));
  assert.ok(!lines.some((line) => line.includes("make me a knight's sword")), JSON.stringify(lines));
});

test("after Desert Treasure II: the Imcando option appears", async (t) => {
  const lines = await talk(t, { ...MET, done: ["below_ice_mountain", "desert_treasure_ii"] });
  assert.ok(lines.some((line) => line.includes("It's about another dwarf")), JSON.stringify(lines));
});

test("control: before meeting him the opening talk plays", async (t) => {
  const lines = await talk(t, {});
  assert.ok(lines.some((line) => line.includes("You made it")), JSON.stringify(lines));
  assert.ok(!lines.some((line) => line.includes("plenty of questions")), JSON.stringify(lines));
});
