const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const h = require("./quest-capture-harness.cjs");
const { encodeWidgetOpenSub, encodeWidgetCloseSub } = require("../dist/net/protocol/ClientProtocol");

const SLOT = (161 << 16) | 1;
const CAVE = [3167, 9573, 0];
const EXIT = [3219, 9532, 2];

const BASEMENT = [3412, 9932, 3];
const UPSTAIRS = [3417, 3536, 0];

before(() => h.setup([CAVE, EXIT, BASEMENT, UPSTAIRS], { definitions: true }));
after(() => h.teardown());

function enter(t) {
  const f = h.actor(t, { at: CAVE, items: [h.core.ItemIdentifiers.SAPPHIRE_LANTERN_3] });
  const sender = f.player.getPacketSender();
  const session = f.player.getSession();
  const wire = t.mock.method(session, "sendClientPacket");
  const count = packet => wire.mock.calls.filter(c => packet.equals(c.arguments[0])).length;
  h.ticks(f, 2);
  assert.equal(sender.getVarbit(278), 1);
  assert.equal(count(encodeWidgetOpenSub(SLOT, 97, 1)), 1);
  return { f, sender, count };
}

function leave(f) {
  f.player.moveTo(new h.core.Location(...EXIT));
  h.ticks(f, 2);
  assert.equal(f.player.getPacketSender().getVarbit(278), 0);
}

// rsprox.com 162a4e1eb2d446bd91eed60a3a507608 t19220,19336. The interference cases below
// exercise local mount ownership, which the recording doesn't establish.
test("the sapphire lantern overlay survives Inventory and closes once outside the cave", async t => {
  const { f, sender, count } = enter(t);
  const own = sender.getSubInterfaceAt(SLOT);
  assert.equal(f.player.getInventory().getItems()[0].getId(), h.core.ItemIdentifiers.SAPPHIRE_LANTERN_3);
  await h.dispatch(f, { type: "widget_action", widgetId: (161 << 16) | 62, groupId: 161, childId: 62, buttonNum: 1 });
  h.tick(f);
  assert.equal(sender.getSubInterfaceAt(SLOT), own);
  leave(f);
  assert.equal(sender.getSubInterfaceAt(SLOT), undefined);
  assert.equal(count(encodeWidgetCloseSub(SLOT)), 1);
});

for (const group of [96, 97, 98, 174]) {
  test(`leaving the cave preserves replacement overlay ${group}`, t => {
    const { f, sender, count } = enter(t);
    const replacement = sender.mountSubInterface(SLOT, group);
    leave(f);
    assert.equal(sender.getSubInterfaceAt(SLOT), replacement);
    assert.equal(count(encodeWidgetCloseSub(SLOT)), 0);
  });

  test(`changing light waits for replacement overlay ${group} to clear`, t => {
    const { f, sender } = enter(t);
    const replacement = sender.mountSubInterface(SLOT, group);
    f.player.getInventory().resetItems();
    h.ticks(f, 2);
    assert.equal(sender.getVarbit(278), 3);
    assert.equal(sender.getSubInterfaceAt(SLOT), replacement);
    sender.closeSubInterfaceMount(replacement);
    h.tick(f);
    assert.equal(sender.getSubInterfaceAt(SLOT)?.groupId, 96);
    leave(f);
    assert.equal(sender.getSubInterfaceAt(SLOT), undefined);
  });
}

test("darkness never moves another window's group to the atmosphere slot", t => {
  const { f, sender } = enter(t);
  const other = sender.mountSubInterface((161 << 16) | 2, 97);
  h.tick(f);
  assert.equal(sender.getSubInterfaceAt(other.targetUid), other);
  assert.equal(sender.getSubInterfaceAt(SLOT), undefined);
  sender.closeSubInterfaceMount(other);
  h.tick(f);
  assert.equal(sender.getSubInterfaceAt(SLOT)?.groupId, 97);
});

test("a replacement mounted by the open hook is never adopted by darkness", t => {
  const f = h.actor(t, { at: CAVE, items: [h.core.ItemIdentifiers.SAPPHIRE_LANTERN_3] });
  const sender = f.player.getPacketSender();
  const emit = h.PM.emitCustomEvent.bind(h.PM);
  let replacement;
  t.mock.method(h.PM, "emitCustomEvent", (name, event, ...rest) => {
    if (name === "interface:opened" && event.player === f.player && event.targetUid === SLOT && !replacement) {
      replacement = true;
      replacement = sender.mountSubInterface(SLOT, 97);
    }
    return emit(name, event, ...rest);
  });
  h.ticks(f, 2);
  assert.equal(replacement?.groupId, 97);
  leave(f);
  assert.equal(sender.getSubInterfaceAt(SLOT), replacement);
});

// The Slayer Tower basement shares the slot and group with the caves, but has no insect timer.
for (const group of [97, 174]) {
  test(`the basement waits for overlay ${group} and preserves its replacement on exit`, async t => {
    const f = h.actor(t, { at: BASEMENT, items: [h.core.ItemIdentifiers.TINDERBOX] });
    const sender = f.player.getPacketSender();
    const cover = sender.mountSubInterface(SLOT, group);
    h.ticks(f, 2);
    assert.equal(sender.getVarbit(278), 1);
    assert.equal(sender.getSubInterfaceAt(SLOT), cover);
    sender.closeSubInterfaceMount(cover);
    h.tick(f);
    const dim = sender.getSubInterfaceAt(SLOT);
    assert.equal(dim?.groupId, 97);
    assert.equal(f.player.getInventory().getItems()[0].getId(), h.core.ItemIdentifiers.TINDERBOX);
    await h.dispatch(f, { type: "widget_action", widgetId: (161 << 16) | 62, groupId: 161, childId: 62, buttonNum: 1 });
    h.tick(f);
    assert.equal(sender.getSubInterfaceAt(SLOT), dim);
    const replacement = sender.mountSubInterface(SLOT, group);
    f.player.moveTo(new h.core.Location(...UPSTAIRS));
    h.ticks(f, 2);
    assert.equal(sender.getVarbit(278), 0);
    assert.equal(sender.getSubInterfaceAt(SLOT), replacement);
  });
}

test("a basement light change preserves a replacement and never takes group 97 from another slot", t => {
  const f = h.actor(t, { at: BASEMENT });
  const sender = f.player.getPacketSender();
  h.ticks(f, 2);
  assert.equal(sender.getSubInterfaceAt(SLOT)?.groupId, 97);
  const replacement = sender.mountSubInterface(SLOT, 97);
  f.player.getInventory().setItem(0, new h.core.Item(h.core.ItemIdentifiers.LIT_TORCH, 1));
  h.tick(f);
  assert.equal(sender.getVarbit(278), 0);
  assert.equal(sender.getSubInterfaceAt(SLOT), replacement);
  const other = sender.mountSubInterface((161 << 16) | 2, 97);
  f.player.getInventory().resetItems();
  h.tick(f);
  assert.equal(sender.getSubInterfaceAt(other.targetUid), other);
  assert.equal(sender.getSubInterfaceAt(SLOT), undefined);
  sender.closeSubInterfaceMount(other);
  h.tick(f);
  assert.equal(sender.getSubInterfaceAt(SLOT)?.groupId, 97);
  f.player.moveTo(new h.core.Location(...UPSTAIRS));
  h.ticks(f, 2);
  assert.equal(sender.getSubInterfaceAt(SLOT), undefined);
});

test("entering and leaving the lit basement leaves a covering fade alone", t => {
  const f = h.actor(t, { at: BASEMENT, items: [h.core.ItemIdentifiers.LIT_TORCH] });
  const sender = f.player.getPacketSender();
  const fade = sender.mountSubInterface(SLOT, 174);
  h.ticks(f, 2);
  assert.equal(sender.getSubInterfaceAt(SLOT), fade);
  f.player.moveTo(new h.core.Location(...UPSTAIRS));
  h.ticks(f, 2);
  assert.equal(sender.getSubInterfaceAt(SLOT), fade);
});
