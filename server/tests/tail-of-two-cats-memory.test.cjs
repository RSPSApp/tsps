// Normal world 551 rev 243 f9b30c6f79494ebc8a358e863230864c t695–758 and t928–947.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "a_tail_of_two_cats";
before(() => h.setup([[2853, 3459], [3300, 2785]]));
after(() => h.teardown());

function actor(t, stage) {
  const f = h.actor(t, { stage, at: stage === 5 ? [2853, 3459, 0] : [3300, 2785, 0],
    done: ["gertrudes_cat", "ictlharins_little_helper"] });
  f.player.getEquipment().setItem(h.core.Equipment.AMULET_SLOT, new h.core.Item(6544, 1));
  const request = { player: f.player, itemId: 7583, following: false };
  h.PM.emitCustomEvent("pets:summon", request);
  assert.equal(request.following, true);
  return f;
}
const group = f => f.player.getPacketSender().getChatboxGroupId();
const chores = f => f.player.getInventory().getAmount(6545);

function recordHeads(f) {
  const heads = [];
  const sender = f.player.getPacketSender();
  const send = sender.sendInterfaceAnimation.bind(sender);
  sender.sendInterfaceAnimation = (widget, id) => {
    if (widget === ((217 << 16) | 2) || widget === ((231 << 16) | 2)) heads.push(id);
    return send(widget, id);
  };
  return heads;
}

test("Bob unlocks the Sphinx on the cat's laugh, after the Devourer exchange", async t => {
  const f = actor(t, 5);
  const bob = h.spawn(f, 4113, [2852, 3459, 0]);
  await h.talk(f, bob);
  assert.equal(h.shown(f)?.text, "Hi Bob!");
  assert.equal(h.stage(f), 5);
  await h.dispatch(f, { type: "move", x: 2853, y: 3460, running: false });
  assert.equal(h.stage(f), 5);
  const heads = recordHeads(f);
  await h.talk(f, bob);
  for (let i = 0; i < 16; i++) {
    assert.equal(h.stage(f), 5);
    await h.continueLine(f);
  }
  assert.equal(h.shown(f)?.text, "Hehe!");
  assert.equal(h.shown(f)?.npcId, 5597);
  assert.equal(h.stage(f), 6);
  for (let i = 0; i < 4; i++) await h.continueLine(f);
  assert.equal(h.shown(f)?.text, "Bye.");
  assert.equal(h.shown(f)?.npcId, 4113);
  assert.deepEqual(heads, [567, 610, 575, 567, 610, 588, 589, 610, 588, 610, 589, 610, 610, 588, 589, 605, 605, 590, 575, 588, 610]);
});

async function summary(t) {
  const f = actor(t, 6);
  const sphinx = h.spawn(f, 4209, [3300, 2783, 0]);
  await h.talk(f, sphinx);
  f.heads = recordHeads(f);
  for (let i = 0; i < 35; i++) {
    const line = h.shown(f);
    if (!line) assert.fail(JSON.stringify(f.said.slice(-3)));
    if (line.who !== "menu") await h.continueLine(f);
    else if (line.text.includes("Skip cutscene")) {
      await h.choose(f, "Skip cutscene and view summary.");
      return f;
    } else await h.choose(f, "Ask the Sphinx for help for Bob.");
  }
  assert.fail("No cutscene choice");
}

test("the two summary boxes lead directly to one chore list without a teleport", async t => {
  const f = await summary(t);
  assert.deepEqual(f.heads, [588, 588, 571, 571, 589, 554, 567, 590, 575, 605, 567, 554, 588, 610, 588, 590, 610, 614, 588]);
  assert.equal(group(f), 229, JSON.stringify(h.shown(f)));
  assert.match(h.shown(f).text, /Cutscene Summary.*Bob has$/);
  assert.equal(chores(f), 0);
  await h.continueLine(f);
  assert.equal(h.shown(f).text, "asked you to look after Unferth whilst he is away.");
  assert.equal(h.stage(f), 6);
  await h.continueLine(f);
  assert.equal(group(f), 193);
  assert.ok(f.calls.some(c => c.tick === f.tick && c.name === "sendItemOnInterfaces" &&
    c.args[0] === ((193 << 16) | 1) && c.args[1] === 6545 && c.args[2] === 400));
  assert.equal(h.shown(f).text, "Bob has given you a list of chores to help look after Unferth.");
  assert.equal(h.stage(f), 10);
  assert.equal(chores(f), 1);
  await h.continueLine(f);
  assert.equal(h.shown(f), null);
  assert.equal(f.player.getLocation().getX(), 3300);
  assert.equal(chores(f), 1);
});

test("walking away from the summary keeps the Sphinx conversation available", async t => {
  const f = await summary(t);
  await h.continueLine(f);
  await h.dispatch(f, { type: "move", x: 3301, y: 2785, running: false });
  await h.dispatch(f, { type: "dialogue_continue", widgetId: (229 << 16) | 4, childIndex: -1 });
  assert.equal(h.stage(f), 6);
  assert.equal(chores(f), 0);
});

test("no room for the chore list leaves the summary retryable", async t => {
  const f = await summary(t);
  await h.continueLine(f);
  const inv = f.player.getInventory();
  for (let i = 0; i < 28; i++) inv.add(new h.core.Item(1511, 1), false);
  assert.equal(inv.getFreeSlots(), 0);
  await h.continueLine(f);
  assert.equal(h.stage(f), 6);
  assert.equal(chores(f), 0);
  assert.notEqual(group(f), 193);
});
