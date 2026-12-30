// Run after `yarn build`: node --test tests/g17-generic-npc-talks.test.cjs
//
// Generic NPC talks through real dispatch (full plugin set, real packets):
// Ulizius waves a Nature-Spirit-complete player through the gate instead of refusing
// them; Darkmeyer's werewolves play their own location talks (Crypt, meat shop), and
// the guard at Lord Myrmel's home guards the tithes before The Blood Moon Rises, then
// sells garlic cocktails (varbit garlic_cocktail_shop_unlocked -> his Trade form);
// David at Fossil Island's Museum Camp talks eggs once the cooking pot is built.
// Evidence: OSRS Wiki transcripts (Ulizius, Werewolf (Darkmeyer),
// David (Fossil Island)) and the cache multinpc 9745 / shop 1417 definitions.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "nature_spirit";
before(async () => { await h.setup([[3444, 3459], [3603, 3321], [3600, 3390], [3627, 3389], [3735, 3815], [3157, 2989]]); });
after(() => h.teardown());

const talkLines = async (f, npc, picks = []) => h.converse(f, () => h.talk(f, npc), picks);
const has = (lines, fragment) => lines.some((line) => line.includes(fragment));

test("Ulizius refuses before Nature Spirit and waves the player through after it", async (t) => {
  const fresh = h.actor(t, { at: [3444, 3460, 0], done: [] });
  const freshLines = await talkLines(fresh, h.spawn(fresh, 947, [3444, 3459, 0]));
  assert.ok(has(freshLines, "Absolutely not!"), JSON.stringify(freshLines));

  const mid = h.actor(t, { at: [3444, 3460, 0], stage: 5 });
  const midLines = await talkLines(mid, h.spawn(mid, 947, [3444, 3459, 0]));
  assert.ok(has(midLines, "But I'm doing a quest for Drezel!"), JSON.stringify(midLines));
  assert.ok(has(midLines, "Ok, on your way then!"), JSON.stringify(midLines));

  const done = h.actor(t, { at: [3444, 3460, 0], stage: h.quest("nature_spirit").completionValue });
  const doneLines = await talkLines(done, h.spawn(done, 947, [3444, 3459, 0]));
  assert.ok(has(doneLines, "Yes of course my friend"), JSON.stringify(doneLines));
  assert.ok(!has(doneLines, "Absolutely not!"), JSON.stringify(doneLines));
});

test("Darkmeyer's Crypt and meat-shop werewolves play their own talks", async (t) => {
  const cryptActor = h.actor(t, { at: [3600, 3391, 0], done: [] });
  const cryptLines = await talkLines(cryptActor, h.spawn(cryptActor, 9744, [3600, 3390, 0]));
  assert.ok(has(cryptLines, "nothing good to drink"), JSON.stringify(cryptLines));

  const shopActor = h.actor(t, { at: [3627, 3390, 0], done: [] });
  const shopLines = await talkLines(shopActor, h.spawn(shopActor, 9743, [3627, 3389, 0]));
  assert.ok(has(shopLines, "For you to go away"), JSON.stringify(shopLines));
});

test("the Myrmel-home werewolf guards the tithes before BMR, then sells garlic cocktails", async (t) => {
  const fresh = h.actor(t, { at: [3603, 3322, 0], done: [] });
  const beforeLines = await talkLines(fresh, h.spawn(fresh, 9745, [3603, 3321, 0]));
  assert.ok(has(beforeLines, "guard the tithes"), JSON.stringify(beforeLines));

  const done = h.actor(t, { at: [3603, 3322, 0], done: ["the_blood_moon_rises"] });
  const guard = h.spawn(done, 9745, [3603, 3321, 0]);
  const firstLines = await talkLines(done, guard, ["No thanks."]);
  assert.ok(has(firstLines, "spice things up"), JSON.stringify(firstLines));

  // The shop unlock varbit is set for a completer, so the cache multinpc resolves
  // to the Trade form (15714) whose Trade opens Garlic Cocktail Supply.
  const sender = done.player.getPacketSender();
  assert.equal(sender.getVarbit(15478), 1, "garlic_cocktail_shop_unlocked set");
  assert.equal(h.core.CacheDefinitions.resolveNpc(9745, sender)?.id, 15714, "resolves to the shopkeeper form");

  const secondLines = await talkLines(done, guard, ["No thanks."]);
  assert.ok(has(secondLines, "Want to buy a garlic cocktail?"), JSON.stringify(secondLines));

  const traded = h.actor(t, { at: [3603, 3322, 0], done: ["the_blood_moon_rises"] });
  const trader = h.spawn(traded, 9745, [3603, 3321, 0]);
  await h.talk(traded, trader); // syncs the varbit via the after-BMR talk
  for (let i = 0; i < 12 && h.shown(traded); i++) await h.continueLine(traded);
  traded.calls.length = 0;
  await h.talk(traded, trader, 3); // Trade option of form 15714
  h.ticks(traded, 3);
  assert.ok(
    traded.calls.some((call) => /Interface|Shop/i.test(call.name)),
    `Trade opens the shop interface: ${JSON.stringify(traded.calls.map((c) => c.name))}`,
  );
});

test("David talks eggs once the Museum Camp cooking pot is built", async (t) => {
  const fresh = h.actor(t, { at: [3735, 3816, 0], done: [] });
  const beforeLines = await talkLines(fresh, h.spawn(fresh, 7791, [3735, 3815, 0]));
  assert.ok(has(beforeLines, "Build us a stove"), JSON.stringify(beforeLines));

  const built = h.actor(t, { at: [3735, 3816, 0], done: [], attributes: { "museum-camp:built": ["cooking-pot"] } });
  const afterLines = await talkLines(built, h.spawn(built, 7791, [3735, 3815, 0]));
  assert.ok(has(afterLines, "About these eggs"), JSON.stringify(afterLines));
  assert.ok(!has(afterLines, "Build us a stove"), JSON.stringify(afterLines));
});

test("Bandit Camp bandits are hostile before Desert Treasure I and grateful after it", async (t) => {
  const fresh = h.actor(t, { at: [3157, 2990, 0], done: [] });
  const beforeLines = await talkLines(fresh, h.spawn(fresh, 691, [3157, 2989, 0]));
  assert.ok(has(beforeLines, "Get out of this village"), JSON.stringify(beforeLines));

  const done = h.actor(t, { at: [3157, 2990, 0], done: ["desert_treasure_i"] });
  const afterLines = await talkLines(done, h.spawn(done, 691, [3157, 2989, 0]));
  assert.ok(has(afterLines, "freed Azzanadra"), JSON.stringify(afterLines));
  assert.ok(!has(afterLines, "Get out of this village"), JSON.stringify(afterLines));

  // Every camp shape (690-695 at their camp spawns) greets a completer the same way.
  for (const [id, x, y] of [[690, 3158, 2977], [692, 3157, 2986], [693, 3159, 2977], [694, 3161, 2977], [695, 3165, 2960]]) {
    const actor = h.actor(t, { at: [x, y + 1, 0], done: ["desert_treasure_i"] });
    const lines = await talkLines(actor, h.spawn(actor, id, [x, y, 0]));
    assert.ok(has(lines, "freed Azzanadra"), `${id}: ${JSON.stringify(lines)}`);
  }

  // 695 also spawns east of the camp (3272, 2977): there the camp greeting does not apply.
  h.core.RegionManager.loadMapFiles(3272, 2977);
  const east = h.actor(t, { at: [3272, 2978, 0], done: ["desert_treasure_i"] });
  const eastLines = await talkLines(east, h.spawn(east, 695, [3272, 2977, 0]));
  assert.ok(!has(eastLines, "freed Azzanadra"), `695 outside camp: ${JSON.stringify(eastLines)}`);
});
