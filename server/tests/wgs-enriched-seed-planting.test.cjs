// Run after `yarn build`: node --test tests/wgs-enriched-seed-planting.test.cjs
// While Guthix Sleeps: planting the enriched snapdragon seed on the castle roof, with a dibber or as Otto teaches.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

h.key = "while_guthix_sleeps";
const DIBBER = 5343, SEED = 29538;
const PATCH = 43838, PATCH_AT = [2962, 3338]; // a varying object, "Herb patch" (53290) until something is planted

before(() => h.setup([[2962, 3338]], { definitions: true }));
after(() => h.teardown());

/** Otto's planting section as Farming keeps it: 0 not started, 1 tasked, 2 done, 3 told. */
async function plant(t, { planting = 0, items = [SEED] } = {}) {
  const f = h.actor(t, { stage: 270, at: [2963, 3338, 3], items });
  if (planting) require("../plugins/skills/farming/Patches.Farming").farmFor(f.player).barbarian = { planting, smashing: 0, autoSmash: false };
  const inventory = f.player.getInventory();
  await h.dispatch(f, { type: "item_on_object", itemId: SEED, slot: inventory.getItems().findIndex((item) => item?.getId() === SEED), widgetId: 149 << 16, objectId: PATCH, x: PATCH_AT[0], y: PATCH_AT[1] });
  h.ticks(f, 4);
  return { f, left: inventory.getAmount(SEED), stage: h.stage(f), said: f.messages.map(({ text }) => text) };
}

test("without a dibber the seed stays, before and during Otto's lesson", async (t) => {
  for (const planting of [0, 1, 2]) {
    const { left, stage, said } = await plant(t, { planting });
    assert.deepEqual([left, stage], [1, 270], `planting ${planting}`);
    assert.ok(said.includes("You need a seed dibber to plant this seed."), `planting ${planting}`);
  }
});

test("with a dibber, or with Otto's lesson finished, the seed is planted", async (t) => {
  for (const how of [{ items: [SEED, DIBBER] }, { planting: 3 }]) {
    const { f, left, stage } = await plant(t, how);
    assert.deepEqual([left, stage], [0, 280], JSON.stringify(how));
    // rsprox 226/1698 ticks 3108-3111: seq 2291 and synth 2432 on the click, the seed's object box three ticks on.
    assert.ok(f.animations.some(({ id }) => id === 2291), JSON.stringify(f.animations));
    assert.ok(f.calls.some(({ name, args }) => name === "sendSoundEffect" && args[0] === 2432), JSON.stringify(f.calls));
    assert.ok(f.said.some(({ text }) => text === "You plant the enriched snapdragon seed in the specially prepared herb patch."), JSON.stringify(f.said));
  }
});

const HERB = 29530, SERUM = 29532, SUPER_SERUM = 29531;
test("harvesting the grown herb: seq 10094 at click, synth 2581 delay 15 at +1, its box at +2 (rsprox 226/1698 t3427-3429)", async (t) => {
  const f = h.actor(t, { stage: 300, at: [2963, 3338, 3], items: [] });
  f.player.getPacketSender().sendVarbit(10781, 2); // Fellowship sync at stage 300: the patch shows as ready Herbs (Pick)
  await h.dispatch(f, { type: "object_option", id: PATCH, x: PATCH_AT[0], y: PATCH_AT[1], clickType: 1 });
  h.ticks(f, 3);
  assert.equal(f.player.getInventory().getAmount(HERB), 1);
  const anim = f.animations.find(({ id }) => id === 10094);
  const sound = f.calls.find(({ name, args }) => name === "sendSoundEffect" && args[0] === 2581);
  const box = f.said.find(({ text }) => text === "You harvest the enriched snapdragon.");
  assert.ok(anim && sound && box, JSON.stringify({ animations: f.animations, calls: f.calls, said: f.said }));
  assert.equal(sound.args[2], 15);
  assert.equal(sound.tick - anim.tick, 1, "synth packet one tick after the sequence (t3428 vs t3427)");
  assert.equal(box.tick - anim.tick, 2, "confirmation two ticks after the sequence (t3429)");
});

test("a repeat harvest while carrying the herb plays no second feedback and awards nothing", async (t) => {
  const f = h.actor(t, { stage: 300, at: [2963, 3338, 3], items: [] });
  f.player.getPacketSender().sendVarbit(10781, 2);
  const pick = async () => {
    await h.dispatch(f, { type: "object_option", id: PATCH, x: PATCH_AT[0], y: PATCH_AT[1], clickType: 1 });
    h.ticks(f, 3);
    if (h.shown(f)) await h.continueLine(f);
  };
  await pick();
  await pick();
  assert.equal(f.player.getInventory().getAmount(HERB), 1);
  assert.equal(f.animations.filter(({ id }) => id === 10094).length, 1, JSON.stringify(f.animations));
  assert.equal(f.calls.filter(({ name, args }) => name === "sendSoundEffect" && args[0] === 2581).length, 1, JSON.stringify(f.calls));
  assert.equal(f.said.filter(({ text }) => text === "You harvest the enriched snapdragon.").length, 1, JSON.stringify(f.said));
});

test("a newer dialogue on the same tile suppresses the pending mix confirmation, keeping the serum", async (t) => {
  const f = h.actor(t, { stage: 290, at: [2987, 3341, 0], items: [HERB, SERUM] });
  await h.dispatch(f, { type: "inventory_use_on", slot: 0, itemId: HERB, target: { kind: "inventory", slot: 1, itemId: SERUM } });
  const { DialogueChainBuilder, StatementDialogue, EndDialogue } = h.core;
  f.player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new StatementDialogue(0, "A newer conversation.")).add(new EndDialogue(1)));
  h.ticks(f, 3);
  assert.equal(f.player.getInventory().getAmount(SUPER_SERUM), 1, "the mix transfer already happened");
  assert.equal(h.shown(f)?.text, "A newer conversation.", JSON.stringify(f.said));
  assert.ok(!f.said.some(({ text }) => text.startsWith("You mix the enriched snapdragon")), JSON.stringify(f.said));
});

test("taking the enriched seed from Betty's counter: synth 2582 and its box (rsprox 226/1698 t2828)", async (t) => {
  const f = h.actor(t, { stage: 250, at: [3014, 3259, 0], items: [], attributes: { "while-guthix-sleeps:seed-on-counter": 2 } });
  f.player.getPacketSender().sendVarbit(1537, 3); // Fellowship sync: seed on the counter shows the Take-from counter
  await h.dispatch(f, { type: "object_option", id: 10812, x: 3013, y: 3258, clickType: 1 });
  h.ticks(f, 2);
  assert.equal(f.player.getInventory().getAmount(SEED), 1);
  assert.equal(h.stage(f), 270);
  assert.ok(f.calls.some(({ name, args }) => name === "sendSoundEffect" && args[0] === 2582), JSON.stringify(f.calls));
  assert.ok(f.said.some(({ text }) => text === "You take the enriched snapdragon seed from the counter."), JSON.stringify(f.said));
});

test("mixing the herb into the serum: seq 363, synth 2608, its box two ticks on (rsprox 226/1698 t3469-3471)", async (t) => {
  const f = h.actor(t, { stage: 290, at: [2987, 3341, 0], items: [HERB, SERUM] });
  await h.dispatch(f, { type: "inventory_use_on", slot: 0, itemId: HERB, target: { kind: "inventory", slot: 1, itemId: SERUM } });
  h.ticks(f, 3);
  assert.equal(f.player.getInventory().getAmount(SUPER_SERUM), 1);
  assert.ok(f.animations.some(({ id }) => id === 363), JSON.stringify(f.animations));
  assert.ok(f.calls.some(({ name, args }) => name === "sendSoundEffect" && args[0] === 2608), JSON.stringify(f.calls));
  assert.ok(f.said.some(({ text }) => text.startsWith("You mix the enriched snapdragon into the truth serum.")), JSON.stringify(f.said));
});