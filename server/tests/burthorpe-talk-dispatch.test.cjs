// Run after `yarn build`: node --test tests/burthorpe-talk-dispatch.test.cjs
//
// Burthorpe Talk-to refusals through the real plugin dispatch (the full plugin set, real
// packets): the eating, drilling and sparring soldiers and both sergeants refuse as
// captured (rsprox 3250 ticks 10903-11396); the ground-floor archer (4097) and guard
// (4100) refuse the on-duty lines (rsprox 3252 ticks 3663 and 3730). Three controls must
// still talk: the upstairs archer 4097 (Death Plateau's equipment-room talk), a guard
// elsewhere (1099) and a soldier outside the refusal set (the wanderer 4088, recorded
// talking at 3250 tick 11149, and the Shayzien soldier 6868).
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

h.key = "death_plateau";
let N;
before(async () => { await h.setup([[2893, 3540]]); N = h.core.NpcIdentifiers; });
after(() => h.teardown());

test("the ids the refusals key on are the cached Burthorpe ones", () => {
  assert.deepEqual(
    [N.SERGEANT, N.SERGEANT_2, N.SOLDIER_2, N.SOLDIER_3, N.SOLDIER_4, N.SOLDIER_5, N.SOLDIER_6, N.SOLDIER_7, N.ARCHER_4, N.GUARD_51],
    [4084, 4085, 4086, 4087, 4088, 4089, 4090, 4091, 4097, 4100]);
});

const actorAt = (t, at) => h.actor(t, { at, done: [] });
const refusal = async (t, id, tile, at, line) => {
  const f = actorAt(t, at);
  const npc = h.spawn(f, id, tile);
  await h.talk(f, npc);
  assert.ok(f.messages.some((m) => m.text === line), `${id} at ${tile}: ${JSON.stringify(f.messages.slice(-3))}`);
  assert.equal(h.shown(f), null, `${id} at ${tile}: no dialogue opens`);
};

test("eating, training soldiers and sergeants refuse through real dispatch", async (t) => {
  await refusal(t, N.SOLDIER_5, [2893, 3533, 0], [2893, 3540, 0], "The soldier is busy eating.");
  await refusal(t, N.SOLDIER_2, [2893, 3538, 0], [2893, 3540, 0], "The soldier is busy training.");
  await refusal(t, N.SOLDIER_3, [2900, 3531, 0], [2900, 3533, 0], "The soldier is busy training.");
  await refusal(t, N.SERGEANT, [2893, 3541, 0], [2893, 3540, 0], "The Sergeant is busy training the soldiers.");
  await refusal(t, N.SERGEANT_2, [2900, 3532, 0], [2900, 3533, 0], "The Sergeant is busy training the soldiers.");
});

test("the ground-floor archer and guard refuse through real dispatch", async (t) => {
  await refusal(t, N.ARCHER_4, [2900, 3549, 0], [2900, 3551, 0], "The archer won't talk whilst on duty.");
  await refusal(t, N.GUARD_51, [2900, 3556, 0], [2901, 3556, 0], "The guard won't talk whilst on duty.");
});

test("the upstairs archer 4097 still gets Death Plateau's talk", async (t) => {
  const f = actorAt(t, [2893, 3560, 1]);
  const npc = h.spawn(f, N.ARCHER_4, [2893, 3559, 1]);
  await h.talk(f, npc);
  for (let i = 0; i < 6 && !f.said.some((s) => s.text.includes("Thank goodness you opened that door")); i++) await h.continueLine(f);
  assert.ok(f.said.some((s) => s.text.includes("Thank goodness you opened that door")), JSON.stringify(f.said));
  assert.ok(!f.messages.some((m) => m.text.includes("won't talk whilst on duty")), JSON.stringify(f.messages));
});

test("a guard elsewhere still opens its normal talk", async (t) => {
  const f = actorAt(t, [2893, 3540, 0]);
  const npc = h.spawn(f, 1099, [2893, 3539, 0]);
  await h.talk(f, npc);
  assert.ok(h.shown(f) || f.said.length > 0, "1099 opens a dialogue");
  assert.equal(f.said[0]?.npcId ?? h.shown(f)?.npcId, 1099);
  assert.ok(!f.messages.some((m) => m.text.includes("won't talk whilst on duty")), JSON.stringify(f.messages));
});

test("soldiers outside the refusal set still talk", async (t) => {
  const wanderer = actorAt(t, [2899, 3538, 0]);
  const soldier = h.spawn(wanderer, N.SOLDIER_4, [2900, 3538, 0]);
  await h.talk(wanderer, soldier);
  assert.ok(h.shown(wanderer) || wanderer.said.length > 0, "4088 opens a dialogue");
  assert.ok(!wanderer.messages.some((m) => m.text.includes("busy")), JSON.stringify(wanderer.messages));

  const shayzien = actorAt(t, [2893, 3540, 0]);
  const lizardman = h.spawn(shayzien, 6868, [2893, 3539, 0]);
  await h.talk(shayzien, lizardman);
  assert.ok(h.shown(shayzien) || shayzien.said.length > 0, "6868 opens a dialogue");
  assert.ok(!shayzien.messages.some((m) => m.text.includes("busy")), JSON.stringify(shayzien.messages));
});
