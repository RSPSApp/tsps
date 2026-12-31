// Run after `yarn build`: node --test tests/eblis-after-staff.test.cjs
//
// Eblis (688) at his real spawn (3185,2983): once Desert Treasure I is complete and his
// ancient staff bought, his Talk-to is his own standard talk — show him the ancient icon
// and he offers to combine staff and icon into an Ancient sceptre (Transcript:Eblis).
// Real packets, every plugin.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const EBLIS = 688;
const PLAYER_AT = [3186, 2983, 0], NPC_AT = [3185, 2983, 0];

before(async () => {
  h.key = "desert_treasure_i";
  await h.setup([[3185, 2983]], { definitions: true });
});
after(() => h.teardown());

function actor(t, items, bought = true) {
  const f = h.actor(t, { at: PLAYER_AT, stage: h.quest().completionValue, done: ["desert_treasure_i"], items });
  if (bought) f.player.setAttribute("desert-treasure-i:staff-bought", 1);
  return f;
}

test("with staff and icon Eblis combines them into an Ancient sceptre", async (t) => {
  const I = h.core.ItemIdentifiers;
  const f = actor(t, [I.ANCIENT_STAFF, I.ANCIENT_ICON]);
  const said = await h.converse(f, () => h.talk(f, h.spawn(f, EBLIS, NPC_AT)),
    ["I found this weird icon. Do you know what it is?", "Yes, please!"]);
  assert.ok(said.includes("Eblis: Greetings!"), said.join(" | "));
  assert.ok(said.some((line) => line.includes("combine your Ancient staff with the icon to create an Ancient sceptre")), said.join(" | "));
  assert.equal(f.player.getInventory().getAmount(I.ANCIENT_SCEPTRE), 1, "the sceptre is in the pack");
  assert.equal(f.player.getInventory().getAmount(I.ANCIENT_STAFF), 0, "the staff was consumed");
  assert.equal(f.player.getInventory().getAmount(I.ANCIENT_ICON), 0, "the icon was consumed");
});

test("the symbols branch hands over one Ancient signet, unless the pack is full or already carried", async (t) => {
  const I = h.core.ItemIdentifiers;
  const f = actor(t, [I.ANCIENT_STAFF]);
  await h.converse(f, () => h.talk(f, h.spawn(f, EBLIS, NPC_AT)), ["Have you got any symbols of your god?"]);
  assert.equal(f.player.getInventory().getAmount(I.ANCIENT_SIGNET), 1, "the signet is in the pack");

  const held = actor(t, [I.ANCIENT_STAFF, I.ANCIENT_SIGNET]);
  const heldSaid = await h.converse(held, () => h.talk(held, h.spawn(held, EBLIS, NPC_AT)), ["Have you got any symbols of your god?"]);
  assert.equal(held.player.getInventory().getAmount(I.ANCIENT_SIGNET), 1, "still one signet");
  assert.ok(!heldSaid.some((line) => line.includes("Eblis gives you a little signet")) && !held.messages.some((m) => m.text.includes("Eblis gives you a little signet")), heldSaid.join(" | "));
  assert.ok(held.messages.some((m) => m.text.includes("You already have an Ancient signet.")), JSON.stringify(held.messages));

  const full = actor(t, [I.ANCIENT_STAFF]);
  for (let i = 0; i < 27; i++) full.player.getInventory().add(new h.core.Item(1511, 1), false);
  assert.ok(full.player.getInventory().isFull(), "pack is full");
  const said = await h.converse(full, () => h.talk(full, h.spawn(full, EBLIS, NPC_AT)), ["Have you got any symbols of your god?"]);
  assert.equal(full.player.getInventory().getAmount(I.ANCIENT_SIGNET), 0, "no signet claimed into a full pack");
  assert.ok(!said.some((line) => line.includes("Eblis gives you a little signet")) && !full.messages.some((m) => m.text.includes("Eblis gives you a little signet")), said.join(" | "));
  assert.ok(full.messages.some((m) => m.text.includes("You haven't got enough room for it.")), JSON.stringify(full.messages));
});

for (const decline of [false, true]) {
  test(`before buying the staff, Eblis gives one signet ${decline ? "after No thanks" : "directly"}`, async (t) => {
    const I = h.core.ItemIdentifiers;
    const f = actor(t, [], false);
    const npc = h.spawn(f, EBLIS, NPC_AT);
    const symbols = "Have you got any symbols of your god?";
    const ask = () => h.converse(f, () => h.talk(f, npc), decline ? ["No thanks", symbols] : [symbols]);
    const said = await ask();
    assert.ok(said.some(line => line.includes("Are you interested?")), said.join(" | "));
    assert.equal(f.player.getInventory().getAmount(I.ANCIENT_SIGNET), 1, said.join(" | "));
    assert.equal(f.player.getInventory().getAmount(I.ANCIENT_STAFF), 0);
    await ask();
    assert.equal(f.player.getInventory().getAmount(I.ANCIENT_SIGNET), 1);
    assert.ok(f.messages.some(m => m.text.includes("You already have an Ancient signet.")));
  });
}

test("before buying the staff, a full pack stops the signet handover", async (t) => {
  const f = actor(t, Array(28).fill(1511), false);
  assert.ok(f.player.getInventory().isFull());
  const said = await h.converse(f, () => h.talk(f, h.spawn(f, EBLIS, NPC_AT)), ["Have you got any symbols of your god?"]);
  assert.equal(f.player.getInventory().getAmount(h.core.ItemIdentifiers.ANCIENT_SIGNET), 0);
  assert.ok(!said.some(line => line.includes("Eblis gives you a little signet")));
  assert.ok(!f.messages.some(m => m.text.includes("Eblis gives you a little signet")));
  assert.ok(f.messages.some(m => m.text.includes("You haven't got enough room for it.")));
});

test("without the icon the offer is not made", async (t) => {
  const I = h.core.ItemIdentifiers;
  const f = actor(t, [I.ANCIENT_STAFF]);
  const said = await h.converse(f, () => h.talk(f, h.spawn(f, EBLIS, NPC_AT)));
  assert.ok(said.includes("Eblis: Greetings!"), said.join(" | "));
  assert.ok(!said.some((line) => line.includes("I found this weird icon")), said.join(" | "));
  assert.equal(f.player.getInventory().getAmount(I.ANCIENT_STAFF), 1, "the staff stays");
});
