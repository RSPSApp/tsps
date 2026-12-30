// Run after `yarn build`: node --test tests/making-friends-weiss-itemons.test.cjs
// Item-on reactions on Weiss (Wiki transcripts only; no recording checked):
// Goat Poo (8452 at 2876,3927) jokes off a bucket, goat dung and ugthanki
// dung; Snowflake (8433 at 2872,3934, her post-quest form) notes basalt and
// refuses goat dung. Before this every one of these did nothing.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "making_friends_with_my_arm";

const GOAT_POO = 8452, GOAT_POO_TILE = [2876, 3927, 0], GOAT_POO_SPOT = [2876, 3926, 0];
const SNOWFLAKE = 8433, SNOWFLAKE_TILE = [2872, 3934, 0], SNOWFLAKE_SPOT = [2872, 3933, 0];
before(() => h.setup([[2876, 3927], [2872, 3934]], { definitions: true }));
after(() => h.teardown());

async function useOnNpc(t, { npcId, tile, spot, itemId, stage = 0 }) {
  const f = h.actor(t, { at: spot, stage, done: stage ? ["lost_city", "nature_spirit", "fremennik_trials", "giant_dwarf"] : [] });
  const npc = h.spawn(f, npcId, tile);
  f.player.getInventory().add(new h.core.Item(itemId, 1));
  const slot = f.player.getInventory().getSlotForItemId(itemId);
  await h.dispatch(f, { type: "item_on_npc", targetIndex: npc.getIndex(), itemId, slot, widgetId: 149 << 16 });
  const lines = [];
  for (let idle = 0, i = 0; i < 300 && idle < 4; i++) {
    const line = h.shown(f);
    if (!line) { idle++; h.tick(f); continue; }
    idle = 0;
    if (line.who === "menu") break;
    lines.push(`${line.who}: ${line.text}`);
    await h.continueLine(f);
  }
  return { f, lines };
}

test("using goat dung on Goat Poo gets the one-time joke", async (t) => {
  const { f, lines } = await useOnNpc(t, { npcId: GOAT_POO, tile: GOAT_POO_TILE, spot: GOAT_POO_SPOT, itemId: h.core.ItemIdentifiers.GOAT_DUNG });
  assert.ok(lines.some((line) => line.includes("it were one time. Just once")), JSON.stringify(lines));
  assert.equal(f.player.getInventory().getAmount(h.core.ItemIdentifiers.GOAT_DUNG), 1);
});

test("using ugthanki dung on Goat Poo gets the not-from-a-goat line", async (t) => {
  const { f, lines } = await useOnNpc(t, { npcId: GOAT_POO, tile: GOAT_POO_TILE, spot: GOAT_POO_SPOT, itemId: h.core.ItemIdentifiers.UGTHANKI_DUNG });
  assert.ok(lines.some((line) => line.includes("It not even from goat!")), JSON.stringify(lines));
  assert.equal(f.player.getInventory().getAmount(h.core.ItemIdentifiers.UGTHANKI_DUNG), 1);
});

test("using Basalt on Snowflake after the quest notes it all", async (t) => {
  const I = h.core.ItemIdentifiers;
  const stage = h.quest().completionValue;
  const f = h.actor(t, { at: SNOWFLAKE_SPOT, stage, done: ["lost_city", "nature_spirit", "fremennik_trials", "giant_dwarf"] });
  const npc = h.spawn(f, SNOWFLAKE, SNOWFLAKE_TILE);
  f.player.getInventory().add(new h.core.Item(I.BASALT, 2));
  const slot = f.player.getInventory().getSlotForItemId(I.BASALT);
  await h.dispatch(f, { type: "item_on_npc", targetIndex: npc.getIndex(), itemId: I.BASALT, slot, widgetId: 149 << 16 });
  h.ticks(f, 5);
  const shownText = f.messages.map((m) => m.text).join(" | ");
  assert.ok(shownText.includes("Snowflake converts your items to banknotes."), shownText);
  assert.equal(f.player.getInventory().getAmount(I.BASALT), 0);
  assert.equal(f.player.getInventory().getAmount(22604), 2);
});

test("using goat dung on Snowflake after the quest is refused", async (t) => {
  const I = h.core.ItemIdentifiers;
  const stage = h.quest().completionValue;
  const f = h.actor(t, { at: SNOWFLAKE_SPOT, stage, done: ["lost_city", "nature_spirit", "fremennik_trials", "giant_dwarf"] });
  const npc = h.spawn(f, SNOWFLAKE, SNOWFLAKE_TILE);
  f.player.getInventory().add(new h.core.Item(I.GOAT_DUNG, 1));
  const slot = f.player.getInventory().getSlotForItemId(I.GOAT_DUNG);
  await h.dispatch(f, { type: "item_on_npc", targetIndex: npc.getIndex(), itemId: I.GOAT_DUNG, slot, widgetId: 149 << 16 });
  h.ticks(f, 5);
  const shownText = f.messages.map((m) => m.text).join(" | ");
  assert.ok(shownText.includes("I do not need more poo in a bucket from you."), shownText);
  assert.equal(f.player.getInventory().getAmount(I.GOAT_DUNG), 1);
});

test("Snowflake noting a full pack that cannot fit the notes preserves the basalt", async (t) => {
  const I = h.core.ItemIdentifiers;
  const stage = h.quest().completionValue;
  const f = h.actor(t, { at: SNOWFLAKE_SPOT, stage, done: ["lost_city", "nature_spirit", "fremennik_trials", "giant_dwarf"] });
  const npc = h.spawn(f, SNOWFLAKE, SNOWFLAKE_TILE);
  const inv = f.player.getInventory();
  const fillers = [];
  for (let id = 4000; fillers.length < 26 && id < 6000; id++) {
    if (h.core.ItemDefinition.forId(id)) fillers.push(id);
  }
  // Two max-size Basalt stacks plus 26 fillers: a full pack whose notes
  // (one stack, capped at the maximum stack amount) cannot all fit, so the
  // whole conversion must be refused rather than losing basalt.
  inv.setItems([new h.core.Item(I.BASALT, 2147483647), new h.core.Item(I.BASALT, 2147483647), ...fillers.map((id) => new h.core.Item(id, 1))]);
  const slot = inv.getSlotForItemId(I.BASALT);
  await h.dispatch(f, { type: "item_on_npc", targetIndex: npc.getIndex(), itemId: I.BASALT, slot, widgetId: 149 << 16 });
  h.ticks(f, 5);
  assert.equal(inv.getAmount(I.BASALT), 4294967294);
  assert.equal(inv.getAmount(22604), 0);
  assert.ok(f.messages.some((m) => m.text.includes("Not enough space in your inventory.")), JSON.stringify(f.messages.slice(-3)));
});

test("Snowflake's note option in Secrets of the North refuses a full pack without losing basalt", async (t) => {
  const I = h.core.ItemIdentifiers;
  h.key = "secrets_of_the_north";
  try {
    const f = h.actor(t, {
      at: SNOWFLAKE_SPOT, stage: 54,
      done: ["lost_city", "nature_spirit", "fremennik_trials", "giant_dwarf", "making_friends_with_my_arm"],
    });
    const inv = f.player.getInventory();
    const fillers = [];
    for (let id = 4000; fillers.length < 26 && id < 6000; id++) {
      if (h.core.ItemDefinition.forId(id)) fillers.push(id);
    }
    inv.setItems([new h.core.Item(I.BASALT, 2147483647), new h.core.Item(I.BASALT, 2147483647), ...fillers.map((id) => new h.core.Item(id, 1))]);
    const npc = h.spawn(f, 8431, SNOWFLAKE_TILE);
    const lines = await h.converse(f, () => h.talk(f, npc), ["Can you note this basalt for me?"]);
    assert.ok(lines.some((line) => line.includes("Not enough space in your inventory.")), JSON.stringify(lines));
    assert.ok(!lines.some((line) => line.includes("converts your")), JSON.stringify(lines));
    assert.equal(inv.getAmount(I.BASALT), 4294967294);
    assert.equal(inv.getAmount(22604), 0);
  } finally {
    h.key = "making_friends_with_my_arm";
  }
});

test("using a bucket on Goat Poo gets his joke", async (t) => {
  const { f, lines } = await useOnNpc(t, { npcId: GOAT_POO, tile: GOAT_POO_TILE, spot: GOAT_POO_SPOT, itemId: h.core.ItemIdentifiers.BUCKET });
  assert.ok(lines.some((line) => line.includes("go find goat pen")), JSON.stringify(lines));
  assert.equal(f.player.getInventory().getAmount(h.core.ItemIdentifiers.BUCKET), 1);
});
