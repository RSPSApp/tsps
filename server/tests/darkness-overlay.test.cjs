const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const h = require("./quest-capture-harness.cjs");
const { encodeWidgetOpenSub, encodeWidgetCloseSub } = require("../dist/net/protocol/ClientProtocol");

const Cave = require("../plugins/minigames/tearsofguthix/Cave.TearsOfGuthix");
const SLOT = (161 << 16) | 1;
const CAVE = [3167, 9573, 0];
const EXIT = [3219, 9532, 2];

const CHASM = [3243, 9500, 2];
const NECKLACE = [3245, 9501, 2];
const BY_JUNA = [3251, 9516, 2];
const BELOW = [3243, 9500, 1];

const BASEMENT = [3412, 9932, 3];
const UPSTAIRS = [3417, 3536, 0];

before(() => h.setup([CAVE, EXIT, CHASM, NECKLACE, BY_JUNA, BELOW, BASEMENT, UPSTAIRS], { definitions: true }));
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

function leave(f, destination = EXIT) {
  f.player.moveTo(new h.core.Location(...destination));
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
    // The Chasm itself now dims without a light. Leave both areas to check teardown.
    leave(f, BELOW);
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

// rsprox.com 8fff276fa0 t141 and 7e9a566868 t104. The long stay and interruptions are local checks.
for (const at of [CHASM, NECKLACE]) {
  test(`unlit Chasm arrival at ${at} dims without insects or a hidden minimap`, t => {
    const f = h.actor(t, { at });
    const sender = f.player.getPacketSender();
    h.tick(f);
    assert.equal(sender.getVarbit(278), 2);
    const dim = sender.getSubInterfaceAt(SLOT);
    assert.equal(dim?.groupId, 98);
    h.ticks(f, 34);
    assert.equal(sender.getSubInterfaceAt(SLOT), dim);
    assert.equal(sender.getVarbit(6719) ?? 0, 0);
    assert.equal(f.player.getAttribute("darkness:no-light-ticks"), undefined);
    assert.equal(f.player.busy(), false);
    f.player.moveTo(new h.core.Location(...BELOW));
    h.ticks(f, 2);
    assert.equal(sender.getVarbit(278), 0);
    assert.equal(sender.getSubInterfaceAt(SLOT), undefined);
  });
}

test("leaving the unlit swamp resets the swarm and the minigame keeps its own area", t => {
  const f = h.actor(t, { at: CAVE });
  const sender = f.player.getPacketSender();
  h.ticks(f, 30);
  assert.equal(sender.getVarbit(6719), 2);
  assert.ok(f.player.getAttribute("darkness:no-light-ticks") >= 29);
  f.player.moveTo(new h.core.Location(...EXIT));
  h.ticks(f, 2);
  assert.equal(sender.getVarbit(278), 2);
  assert.equal(sender.getVarbit(6719), 0);
  assert.equal(f.player.getAttribute("darkness:no-light-ticks"), undefined);
  f.player.moveTo(new h.core.Location(...BY_JUNA));
  h.ticks(f, 2);
  assert.equal(sender.getVarbit(278), 2);
  assert.equal(sender.getSubInterfaceAt(SLOT)?.groupId, 98);
  assert.equal(f.player.getArea().constructor.name, "TearsOfGuthixCave");
});

function watchChasm(t, f) {
  const sender = f.player.getPacketSender();
  const bits = t.mock.method(sender, "sendVarbit");
  const wire = t.mock.method(f.player.getSession(), "sendClientPacket");
  const levels = () => bits.mock.calls.filter(c => c.arguments[0] === 278).map(c => c.arguments[1]);
  const closes = () => wire.mock.calls.filter(c => encodeWidgetCloseSub(SLOT).equals(c.arguments[0])).length;
  return { sender, levels, closes };
}

// rsprox.com 8d970671 t14-301, then teleport at t302.
test("the unlit walk past Juna and back keeps one dim layer until teleport", t => {
  const f = h.actor(t, { at: [3249, 9514, 2] });
  const { sender, levels, closes } = watchChasm(t, f);
  h.tick(f);
  const dim = sender.getSubInterfaceAt(SLOT);
  assert.equal(dim?.groupId, 98);
  for (const at of [BY_JUNA, [3253, 9516, 2], [3258, 9516, 2], BY_JUNA]) {
    f.player.moveTo(new h.core.Location(...at));
    h.ticks(f, 2);
    assert.equal(f.player.getArea().constructor.name, "TearsOfGuthixCave");
    assert.equal(sender.getVarbit(278), 2);
    assert.equal(sender.getSubInterfaceAt(SLOT), dim);
    assert.deepEqual(levels(), [2]);
    assert.equal(closes(), 0);
  }
  leave(f, BELOW);
  assert.deepEqual(levels(), [2, 0]);
  assert.equal(closes(), 1);
  assert.equal(sender.getSubInterfaceAt(SLOT), undefined);
});

test("login at Juna dims without starting a game", t => {
  const f = h.actor(t, { at: BY_JUNA });
  const { player } = f;
  h.PM.emitPlayerLogin({ player, username: player.getUsername(), isNewAccount: false });
  h.ticks(f, 2);
  assert.equal(Cave.isPlaying(player), false);
  assert.equal(player.getPacketSender().getVarbit(278), 2);
  assert.equal(player.getPacketSender().getSubInterfaceAt(SLOT)?.groupId, 98);
  leave(f, BELOW);
  assert.equal(player.getPacketSender().getSubInterfaceAt(SLOT), undefined);
});

test("the active Tears of Guthix game and return to Juna stay dim", t => {
  const f = h.actor(t, { at: BY_JUNA, attributes: { "quest.points": 5 } });
  const { sender, levels, closes } = watchChasm(t, f);
  h.tick(f);
  Cave.enter(f.player);
  assert.ok(Cave.isPlaying(f.player));
  let inside = false;
  for (let i = 0; i < 60 && Cave.isPlaying(f.player); i++) {
    h.tick(f);
    if (f.player.getLocation().getX() >= 3257) inside = true;
    assert.equal(sender.getVarbit(278), 2);
    assert.equal(sender.getSubInterfaceAt(SLOT)?.groupId, 98);
  }
  assert.ok(inside);
  assert.equal(Cave.isPlaying(f.player), false);
  assert.ok(f.player.getLocation().equals(new h.core.Location(...BY_JUNA)));
  assert.deepEqual(levels(), [2]);
  assert.equal(closes(), 0);
});

test("walking west from Juna preserves the dim layer until the lantern clears it", t => {
  const f = h.actor(t, { at: BY_JUNA });
  const { sender, levels, closes } = watchChasm(t, f);
  h.tick(f);
  const dim = sender.getSubInterfaceAt(SLOT);
  assert.equal(dim?.groupId, 98);
  for (const x of [3250, 3251]) {
    f.player.moveTo(new h.core.Location(x, 9516, 2));
    h.tick(f);
    assert.equal(sender.getSubInterfaceAt(SLOT), dim);
    assert.deepEqual(levels(), [2]);
    assert.equal(closes(), 0);
  }
  f.player.getInventory().setItem(0, new h.core.Item(h.core.ItemIdentifiers.SAPPHIRE_LANTERN_3, 1));
  h.tick(f);
  assert.deepEqual(levels(), [2, 0]);
  assert.equal(sender.getSubInterfaceAt(SLOT), undefined);
  assert.equal(closes(), 1);
});

test("a foreign layer survives both directions across the Juna seam", t => {
  const west = [3250, 9516, 2];
  const f = h.actor(t, { at: west });
  const { sender, levels, closes } = watchChasm(t, f);
  const cover = sender.mountSubInterface(SLOT, 174);
  h.tick(f);
  for (const at of [BY_JUNA, west]) {
    f.player.moveTo(new h.core.Location(...at));
    h.ticks(f, 2);
    assert.deepEqual(levels(), [2]);
    assert.equal(sender.getSubInterfaceAt(SLOT), cover);
    assert.equal(closes(), 0);
  }
});

test("the last candle can be put out and relit in the Chasm under a covering interface", async t => {
  const I = h.core.ItemIdentifiers;
  const f = h.actor(t, { at: CHASM, items: [I.LIT_CANDLE, I.TINDERBOX] });
  const sender = f.player.getPacketSender();
  h.tick(f);
  assert.equal(sender.getVarbit(278), 1);
  const cover = sender.mountSubInterface(SLOT, 174);
  await h.dispatch(f, { type: "inventory_action", slot: 0, itemId: I.LIT_CANDLE, widgetId: 3214, option: "Extinguish" });
  assert.equal(f.player.getInventory().getItems()[0].getId(), I.CANDLE);
  assert.equal(sender.getVarbit(278), 2);
  assert.equal(sender.getSubInterfaceAt(SLOT), cover);
  sender.closeSubInterfaceMount(cover);
  h.tick(f);
  assert.equal(sender.getSubInterfaceAt(SLOT)?.groupId, 98);
  await h.dispatch(f, { type: "inventory_use_on", slot: 1, itemId: I.TINDERBOX,
    target: { kind: "inventory", slot: 0, itemId: I.CANDLE } });
  h.tick(f);
  assert.equal(f.player.getInventory().getItems()[0].getId(), I.LIT_CANDLE);
  assert.equal(sender.getSubInterfaceAt(SLOT)?.groupId, 97);
  const replacement = sender.mountSubInterface(SLOT, 98);
  f.player.moveTo(new h.core.Location(...BELOW));
  h.ticks(f, 2);
  assert.equal(sender.getSubInterfaceAt(SLOT), replacement);
});
