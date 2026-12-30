// Regicide leaves approach routing and replacement of an unrelated chat to the packet listeners.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const king = [2579, 3292, 1], guard = [2183, 3188, 0], tar = [2263, 3127, 0];
const actor = (t, at, items = [], stage = 11) => h.actor(t, { at, items, stage, done: ["underground_pass"] });
before(async () => {
  h.tick = h.worldTick;
  h.key = "regicide";
  await h.setup([king, guard, tar, [2600, 3297]].map(([x, y]) => [x, y]));
});
after(() => h.teardown());

const walk = (f, x) => h.dispatch(f, { type: "move", worldX: x, worldY: 3297, modifierFlags: 0, run: false });
test("walk first, then use the item: queued steps carry on under the letter", async (t) => {
  const f = actor(t, [2600, 3297, 0], [3206], 1);
  await walk(f, 2594);
  assert.ok(f.player.getMovementQueue().hasPendingWork());
  await h.dispatch(f, { type: "inventory_action", slot: 0, itemId: 3206, option: "Read" });
  assert.equal(f.player.getInterfaceId(), 463);
  const x = f.player.getLocation().getX();
  h.ticks(f, 7);
  assert.ok(f.player.getLocation().getX() < x);
  assert.equal(f.player.getInterfaceId(), 463);
  await walk(f, 2600);
  assert.notEqual(f.player.getInterfaceId(), 463);
});

test("a Regicide message box survives the rest of the walk already in progress", async (t) => {
  const f = actor(t, [2600, 3297, 0]);
  const { createCommon } = require("../plugins/quests/regicide/Common.Regicide");
  const common = createCommon({ core: h.core, onCustomEvent() {} });
  await walk(f, 2594);
  const x = f.player.getLocation().getX();
  common.mesbox(f.player, "The journey continues.");
  h.ticks(f, 7);
  assert.ok(f.player.getLocation().getX() < x);
  assert.equal(f.player.getPacketSender().getChatboxGroupId(), 229);
  await walk(f, 2600);
  assert.notEqual(f.player.getPacketSender().getChatboxGroupId(), 229);
});

test("Talk-to over another open box goes straight to Lathas", async (t) => {
  const f = actor(t, [2580, 3292, 1], [], 1);
  const npc = h.spawn(f, 9228, king);
  h.core.StatementDialogue.send(f.player, "Another matter.");
  assert.equal(f.player.getPacketSender().getChatboxGroupId(), 229);
  await h.dispatch(f, { type: "npc_option", index: npc.getIndex(), clickType: 1 });
  h.ticks(f, 3);
  assert.match(h.shown(f)?.text ?? "", /^I received your message my liege/);
});

for (const distance of [2, 3, 5]) {
  const start = ([x, y, z]) => [x, y + distance, z];
  test(`Talk-to from ${distance} tiles away walks to the catapult guard`, async (t) => {
    const f = actor(t, start(guard));
    await h.talk(f, h.spawn(f, 1114, guard));
    assert.ok(h.shown(f)?.text);
    assert.ok(f.player.getLocation().getY() <= guard[1] + 1);
  });
  test(`Use from ${distance} tiles away walks to the rabbit handover`, async (t) => {
    const f = actor(t, start(guard), [3228]);
    const npc = h.spawn(f, 1114, guard);
    await h.dispatch(f, { type: "inventory_use_on", slot: 0, itemId: 3228, target: { kind: "npc", id: npc.getIndex() } });
    h.ticks(f, 14);
    assert.equal(h.shown(f)?.text, "Here, I cooked this for you.");
    assert.ok(f.player.getLocation().getY() <= guard[1] + 1);
  });
  for (const use of [false, true]) test(`tar ${use ? "Use" : "click"} from ${distance} tiles away fills the barrel`, async (t) => {
    const f = actor(t, start(tar), [3216]);
    const [x, y] = tar;
    await h.dispatch(f, use
      ? { type: "inventory_use_on", slot: 0, itemId: 3216, target: { kind: "loc", id: 3975, x, y } }
      : { type: "object_option", id: 3975, x, y, clickType: 1 });
    h.ticks(f, 14);
    assert.equal(f.player.getInventory().getAmount(3220), 1, String(f.player.getLocation()));
    assert.ok(f.player.getLocation().getY() <= y + 1);
  });
}
