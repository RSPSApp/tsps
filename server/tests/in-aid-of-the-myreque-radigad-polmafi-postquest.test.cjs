// Run after `yarn build`: node --test tests/in-aid-of-the-myreque-radigad-polmafi-postquest.test.cjs
// In Aid of the Myreque / Darkness of Hallowvale: after In Aid, Radigad Ponfit (route
// parent spawn 9626 at (3509, 9831, 0), resolving to 5051) and Polmafi Ferdygris (route
// parent spawn 9628 at (3514, 9838, 0), resolving to 5052) talk from their own pages'
// after-finishing variants; after Darkness
// Polmafi's talk advances again. With only In Search complete they still give the
// In Search after-completion talks (controls). Real dispatch, cache and map; no client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "in_search_of_the_myreque";

const RADIGAD_SPAWN = 9626, RADIGAD = 5051, POLMAFI_SPAWN = 9628, POLMAFI = 5052;
const RADIGAD_TILE = [3509, 9831, 0], RADIGAD_PLAYER = [3509, 9832, 0];
const POLMAFI_TILE = [3514, 9838, 0], POLMAFI_PLAYER = [3514, 9839, 0];
before(() => h.setup([[3509, 9832], [3514, 9839]], { definitions: true }));
after(() => h.teardown());

async function talk(t, spawn, npcTile, playerTile, attributes = {}) {
  const f = h.actor(t, { at: playerTile, stage: h.quest().completionValue, attributes });
  const npc = h.spawn(f, spawn, npcTile);
  const form = npc.getContentId?.(f.player) ?? npc.getId?.();
  const acts = h.core.NpcDefinition?.forId?.(form)?.getActions?.();
  const click = (acts?.indexOf("Talk-to") ?? 0) + 1;
  return { form, lines: await h.converse(f, () => h.talk(f, npc, click)) };
}

test("after In Aid Radigad gives the after-finishing talk", async (t) => {
  const { form, lines } = await talk(t, RADIGAD_SPAWN, RADIGAD_TILE, RADIGAD_PLAYER, { "quest.in_aid_of_the_myreque.stage": 999 });
  assert.equal(form, RADIGAD);
  assert.ok(lines.some((line) => line.includes("Thanks for doing such good work on the new hideout.")), JSON.stringify(lines));
});

test("after In Aid Polmafi gives the after-finishing talk", async (t) => {
  const { form, lines } = await talk(t, POLMAFI_SPAWN, POLMAFI_TILE, POLMAFI_PLAYER, { "quest.in_aid_of_the_myreque.stage": 999 });
  assert.equal(form, POLMAFI);
  assert.ok(lines.some((line) => line.includes("It's great of you to do all this work for Veliaf.")), JSON.stringify(lines));
});

test("after Darkness Polmafi gives the Darkness after-finishing talk", async (t) => {
  const attrs = { "quest.in_aid_of_the_myreque.stage": 999, "quest.darkness_of_hallowvale.stage": 999 };
  const { lines } = await talk(t, POLMAFI_SPAWN, POLMAFI_TILE, POLMAFI_PLAYER, attrs);
  assert.ok(lines.some((line) => line.includes("It's brilliant that you've been made into a full member of the Myreque!")), JSON.stringify(lines));
});

test("after A Taste of Hope (Sins not started) Polmafi asks after Veliaf", async (t) => {
  const attrs = { "quest.in_aid_of_the_myreque.stage": 999, "quest.darkness_of_hallowvale.stage": 999, "quest.taste_of_hope.stage": 999 };
  const { lines } = await talk(t, POLMAFI_SPAWN, POLMAFI_TILE, POLMAFI_PLAYER, attrs);
  assert.ok(lines.some((line) => line.includes("Speaking of Veliaf, where is he?")), JSON.stringify(lines));
  assert.ok(lines.some((line) => line.includes("He's out on business.")), JSON.stringify(lines));
});

test("once Sins of the Father has started Polmafi is back to the Darkness talk", async (t) => {
  const attrs = { "quest.in_aid_of_the_myreque.stage": 999, "quest.darkness_of_hallowvale.stage": 999, "quest.taste_of_hope.stage": 999, "quest.sins_of_the_father.stage": 2 };
  const { lines } = await talk(t, POLMAFI_SPAWN, POLMAFI_TILE, POLMAFI_PLAYER, attrs);
  assert.ok(lines.some((line) => line.includes("It's brilliant that you've been made into a full member of the Myreque!")), JSON.stringify(lines));
  assert.ok(!lines.some((line) => line.includes("out on business")), JSON.stringify(lines));
});

test("controls: with only In Search complete both give the In Search talks", async (t) => {
  const radigad = await talk(t, RADIGAD_SPAWN, RADIGAD_TILE, RADIGAD_PLAYER);
  assert.ok(radigad.lines.some((line) => line.includes("doing some important work for Veliaf")), JSON.stringify(radigad.lines));
  const polmafi = await talk(t, POLMAFI_SPAWN, POLMAFI_TILE, POLMAFI_PLAYER);
  assert.ok(polmafi.lines.some((line) => line.includes("Not so good. It's great to see you're helping us out though.")), JSON.stringify(polmafi.lines));
});
