// Normal world 551, rev 243 f9b30c6f79494ebc8a358e863230864c t3188–3245.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const h = require("./quest-capture-harness.cjs");
h.key = "a_tail_of_two_cats";
before(() => h.setup([[2919, 3560]]));
after(() => h.teardown());

const water = f => f.player.getInventory().getAmount(227);
async function reach(f, text) {
  for (let i = 0; i < 35; i++) {
    if (h.shown(f)?.text.includes(text)) return;
    if (!h.shown(f)) break;
    await h.continueLine(f);
  }
  assert.fail("Missing " + text + " after " + JSON.stringify(f.said.slice(-3)));
}
async function visit(t) {
  const f = h.actor(t, { stage: 40, at: [2919, 3560, 0], items: [227, 227],
    done: ["gertrudes_cat", "ictlharins_little_helper"],
    attributes: { "quest.a_tail_of_two_cats.chores": 8 << 6 } });
  const { Equipment: E, Item, ItemIdentifiers: I } = h.core;
  for (const [slot, id] of [[E.HEAD_SLOT, I.NURSE_HAT], [E.BODY_SLOT, I.DESERT_SHIRT],
    [E.LEG_SLOT, I.DESERT_ROBE], [E.AMULET_SLOT, 4677]]) f.player.getEquipment().setItem(slot, new Item(id, 1));
  f.npc = h.spawn(f, 6202, [2918, 3560, 0]);
  const animate = f.npc.performAnimation.bind(f.npc);
  f.drinks = [];
  f.npc.performAnimation = a => {
    if (a.getId() === 829) f.drinks.push(f.tick);
    return animate(a);
  };
  f.expressions = [];
  const sender = f.player.getPacketSender();
  const send = sender.sendInterfaceAnimation.bind(sender);
  sender.sendInterfaceAnimation = (widget, id) => {
    if (widget === ((217 << 16) | 2) || widget === ((231 << 16) | 2)) f.expressions.push(id);
    return send(widget, id);
  };
  await h.talk(f, f.npc);
  await reach(f, "All you need to do is take this potion.");
  await h.continueLine(f);
  return f;
}

test("Unferth keeps the vial in the backpack through the offer and drinks before the cure", async t => {
  const f = await visit(t);
  assert.equal(water(f), 2);
  assert.equal(h.stage(f), 40);
  assert.equal(f.player.getPacketSender().getChatboxGroupId(), 193);
  assert.equal(h.shown(f).text, "You give Unferth the 'potion'.");
  await reach(f, "I feel special!");
  await h.continueLine(f);
  const start = f.tick;
  h.ticks(f, 2);
  assert.deepEqual(f.drinks, [start + 2]);
  assert.deepEqual(f.calls.filter(c => c.name === "sendSoundEffect" && c.args[0] === 2401)
    .map(c => [c.tick, ...c.args]), [[start + 2, 2401, 1, 0]]);
  h.ticks(f, 2);
  assert.equal(water(f), 2);
  assert.equal(h.stage(f), 40);
  h.tick(f);
  assert.equal(water(f), 1);
  assert.equal(h.stage(f), 50);
  assert.equal(h.shown(f).text, "Do you feel better?");
  await reach(f, "Wait! I feel something!");
  for (const line of ["Wait! I feel something!", "Yes! I can feel the potion working...",
    "The pain has gone... I can walk on my leg...", "Nurse! I'm cured!", "That's... great!", "Phew!"]) {
    assert.equal(h.shown(f).text, line);
    await h.continueLine(f);
  }
  assert.equal(water(f), 1);
  assert.equal(h.shown(f).text, "Indeed! Bob should be back by now, let's go find him.");
  assert.deepEqual(f.expressions, [
    588, 567, 600, 588, 614, 600, 588, 600, 588, 600, 575, 600, 614,
    614, 615, 605, 614, 591, 571, 554, 575, 614, 588, 567, 567, 567, 588, 567, 567,
  ]);
});

test("walking away before the drink cancels the cure", async t => {
  const f = await visit(t);
  await reach(f, "I feel special!");
  await h.continueLine(f);
  await h.dispatch(f, { type: "move", x: 2919, y: 3559, running: false });
  h.ticks(f, 6);
  assert.equal(h.stage(f), 40);
  assert.equal(water(f), 2);
  assert.deepEqual(f.drinks, []);
});

for (const lost of ["vial", "hat"]) {
  test("losing the " + lost + " after the drink cue prevents stale progress", async t => {
    const f = await visit(t);
    await reach(f, "I feel special!");
    await h.continueLine(f);
    h.ticks(f, 2);
    assert.equal(f.drinks.length, 1);
    if (lost === "vial") f.player.getInventory().deleteNumber(227, 2);
    else f.player.getEquipment().deleteNumber(h.core.ItemIdentifiers.NURSE_HAT, 1);
    h.ticks(f, 4);
    assert.equal(h.stage(f), 40);
    assert.equal(water(f), lost === "vial" ? 0 : 2);
    assert.equal(f.player.getDialogueManager().isActive(), false);
  });
}

test("losing the offered slot at the handover box prevents even the drink cue", async t => {
  const f = await visit(t);
  assert.equal(h.shown(f).text, "You give Unferth the 'potion'.");
  f.player.getInventory().deleteAtSlot(0, 1);
  await reach(f, "I feel special!");
  await h.continueLine(f);
  h.ticks(f, 6);
  assert.deepEqual(f.drinks, []);
  assert.ok(!f.calls.some(c => c.name === "sendSoundEffect" && c.args[0] === 2401));
  assert.equal(f.player.getInventory().getItems()[1]?.getId(), 227);
  assert.deepEqual([h.stage(f), water(f), f.player.getDialogueManager().isActive()], [40, 1, false]);
});

test("only the vial he was given is drunk: with that one gone, the other stays and he is not cured", async t => {
  const f = await visit(t);
  await reach(f, "I feel special!");
  await h.continueLine(f);
  h.ticks(f, 2);
  f.player.getInventory().deleteAtSlot(0, 1);
  h.ticks(f, 4);
  assert.deepEqual([h.stage(f), water(f), f.player.getDialogueManager().isActive()], [40, 1, false]);
});

test("starting a fresh conversation while waiting leaves the new chat alone", async t => {
  const f = await visit(t);
  await reach(f, "I feel special!");
  await h.continueLine(f);
  await h.talk(f, f.npc);
  const greeting = h.shown(f).text;
  assert.match(greeting, /Good day Unferth/);
  h.ticks(f, 6);
  assert.equal(h.shown(f).text, greeting);
  assert.equal(h.stage(f), 40);
  assert.equal(water(f), 2);
  assert.deepEqual(f.drinks, []);
});
