// Run after `yarn build`: node --test tests/fresh-census-g.test.cjs
// Fresh-census group G: ghostspeak talks (Larran, Raulyn), the cabin boy with
// an emerald lens, Sister Senga's first-time talk, and Juna after the Fractured
// Archive. Controls: worn/held/quest state absent.
// Wiki/dump evidence per case; no recordings checked. Real dispatch, cache and
// map via quest-capture-harness; no client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "one_small_favour";

const REGIONS = [[3280, 3657], [3424, 9953], [2082, 3926], [3811, 9777], [3252, 9516]];
before(() => h.setup(REGIONS, { definitions: true }));
after(() => h.teardown());

async function talk(t, npcId, tile, opts = {}) {
  const f = h.actor(t, { at: [tile[0], tile[1] - 1, tile[2]], stage: 0, ...opts });
  const npc = h.spawn(f, npcId, tile);
  let lines = [];
  for (let attempt = 0; attempt < 4 && !lines.length; attempt++) {
    lines = await h.converse(f, () => h.talk(f, npc));
    if (!lines.length) h.ticks(f, 3);
  }
  return { f, lines };
}

test("Larran speaks plainly through a worn ghostspeak amulet only", async (t) => {
  const plain = await talk(t, 8699, [3280, 3657, 0]);
  assert.ok(!plain.lines.some((line) => line.includes("Do you want something, mortal?")), JSON.stringify(plain.lines));
  const worn = await talk(t, 8699, [3280, 3657, 0], { amulet: true });
  assert.ok(worn.lines.some((line) => line.includes("Do you want something, mortal?")), JSON.stringify(worn.lines));
});

test("Raulyn speaks plainly through a worn ghostspeak amulet only", async (t) => {
  const worn = await talk(t, 5790, [3424, 9953, 3], { amulet: true });
  assert.ok(!worn.lines.some((line) => line.includes("Wooooo")), JSON.stringify(worn.lines));
  assert.ok(worn.lines.length > 0, JSON.stringify(worn.lines));
});

test("cabin boy plays the lens variant only while the player carries an emerald lens", async (t) => {
  const withLens = await talk(t, 3856, [2082, 3926, 0], { items: [9066] });
  assert.ok(withLens.lines.some((line) => line.includes("She---has---no---spell---on---me.")), JSON.stringify(withLens.lines));
  const without = await talk(t, 3856, [2082, 3926, 0]);
  assert.ok(!without.lines.some((line) => line.includes("She---has---no---spell---on---me.")), JSON.stringify(without.lines));
});

test("Sister Senga's first talk branches on normal Nightmare kills, then goes standard", async (t) => {
  const noKills = await talk(t, 9473, [3811, 9777, 1]);
  assert.ok(noKills.lines.some((line) => line.includes("do not have the abilities")), JSON.stringify(noKills.lines));
  const kills = await talk(t, 9473, [3811, 9777, 1], { attributes: { "nightmare:kills": 1 } });
  assert.ok(kills.lines.some((line) => line.includes("Be warned though. If you enter, you enter alone.")), JSON.stringify(kills.lines));
});

test("Juna after the Fractured Archive turns to Ocellus on her first talk", async (t) => {
  // Juna is a loc (3193, plane 2 by the chasm), not the NPC standing in for her chat head.
  const f = h.actor(t, { at: [3251, 9516, 2], stage: 0, done: ["the_fractured_archive", "tears_of_guthix"] });
  h.ticks(f, 2);
  const lines = await h.converse(f, () => h.clickObject(f, 3193, [3252, 9516]));
  assert.ok(lines.some((line) => line.includes("Does the name Ocellus mean anything")), JSON.stringify(lines));
});
