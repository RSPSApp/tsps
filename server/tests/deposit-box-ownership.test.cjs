const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const World = require("./helpers/boss-world.cjs");

const MAIN = (161 << 16) | 16;
const SIDE = (161 << 16) | 79;
const ITEMS = (192 << 16) | 24;
let core, PM, rune, diaryDone = false;
before(async () => {
  ({ core } = await World.start([[3222, 3218]]));
  PM = core.PluginManager;
  PM.createApi("deposit-box-test").onCustomEvent("diary:is-complete", (request) => { if (diaryDone) request.complete = true; });
  rune = core.ItemIdentifiers.NATURE_RUNE;
});
after(() => World.stop());

function actor(t) {
  const p = World.player(t, [3222, 3218, 0]);
  p.getInventory().setItem(0, new core.Item(rune, 40));
  return p;
}
const open = (player) => PM.emitCustomEvent("bank:open-deposit-box", { player });
const held = (p) => p.getInventory().getAmount(rune);
const banked = (p) => p.getBank(0).getAmount(rune);
async function click(p, op, child = 24) {
  await World.click(p, 192, child, child === 24 ? 0 : -1, { op, itemId: child === 24 ? rune : -1 });
  World.tick();
}
async function prompt(p, child = 24) {
  open(p);
  await click(p, child === 24 ? 5 : 1, child);
  const action = p.getEnteredAmountAction();
  assert.ok(action);
  return action;
}

test("normal world 475 t2829-2839: modal size, inventory overlay, slot events and restoration", async (t) => {
  const p = actor(t), sender = p.getPacketSender();
  const scripts = t.mock.method(sender, "sendInterfaceScript");
  const flags = t.mock.method(sender, "sendInterfaceFlagsRange");
  open(p);
  assert.ok(scripts.mock.calls.some(({ arguments: [id, args] }) => id === 2524 && args.join() === "-1,-1"));
  assert.equal(sender.getSubInterfaceAt(SIDE)?.groupId, 907);
  assert.ok(flags.mock.calls.some(({ arguments: [uid, start, end, mask] }) =>
    uid === ITEMS && start === 0 && end === 27 && mask === 0x12067e));
  for (const [op, left] of [[2, 39], [3, 34], [4, 24], [6, 0]]) {
    await click(p, op);
    assert.deepEqual([held(p), banked(p)], [left, 40 - left]);
  }
  sender.sendInterfaceRemoval();
  assert.equal(sender.getSubInterfaceAt(SIDE)?.groupId, 149);
});

for (const [name, interrupt] of [
  ["close and reopen", (p) => { p.getPacketSender().sendInterfaceRemoval(); open(p); }],
  ["disconnect", (p) => PM.emitPlayerDisconnect({ player: p, username: p.getUsername(), source: "channel" })],
  ["logout", (p) => PM.emitPlayerLogout({ player: p, username: p.getUsername() })],
  ["death", (p) => PM.emitCustomEvent("player:died", { player: p })],
  ["teleport", (p) => p.setTeleporting(true)],
  ["completed forced movement", (p) => { p.setForceMovement({}); p.setForceMovement(null); }],
  ["replacement dialogue", (p) => p.getPacketSender().sendChatboxInterface(231)],
  ["Play redraw", (p) => {
    p.getPacketSender().forgetClosedSubInterfaces();
    p.getDialogueManager().refreshCurrent();
    PM.emitCustomEvent("gameframe:ready", { player: p });
  }],
]) {
  test("Deposit-X loses ownership after " + name, async (t) => {
    const p = actor(t), action = await prompt(p);
    interrupt(p);
    action.execute(7);
    assert.deepEqual([held(p), banked(p)], [40, 0]);
    assert.notEqual(p.getEnteredAmountAction(), action);
    if (name === "replacement dialogue") assert.equal(p.getPacketSender().getChatboxGroupId(), 231);
  });
}

for (const [name, before, after] of [
  ["a notice that comes up over it", () => {}, (p) => p.getPacketSender().sendChatboxInterface(229)],
  ["a locked prayer's notice", () => {}, (p) => World.click(p, 541, 35, -1)],
  ["the end of a talk that was up as it opened", (p) => p.getPacketSender().sendChatboxInterface(231),
    (p) => p.getPacketSender().closeSubInterface((162 << 16) | 568)],
]) {
  test(`the box stays open and banks after ${name}`, async (t) => {
    const p = actor(t), chat = () => p.getPacketSender().getSubInterfaceAt((162 << 16) | 568);
    before(p);
    open(p);
    const was = chat();
    await after(p);
    World.tick();
    assert.notEqual(chat(), was);
    await click(p, 3);
    assert.deepEqual([held(p), banked(p)], [35, 5]);
    assert.equal(p.getInterfaceId(), 192);
    await click(p, 1, 31);
    assert.equal(held(p), 0);
  });
}

test("Deposit-X binds the original item and a single answer", async (t) => {
  const p = actor(t), stale = await prompt(p);
  p.getInventory().setItem(0, new core.Item(rune, 40));
  stale.execute(7);
  assert.equal(held(p), 40);
  await click(p, 5);
  const fresh = p.getEnteredAmountAction();
  fresh.execute(7);
  fresh.execute(7);
  assert.deepEqual([held(p), banked(p)], [33, 7]);
});

test("old amount packet cannot answer the replacement quantity prompt", async (t) => {
  const p = actor(t);
  await prompt(p);
  await World.send(p, { type: "dialogue_amount", amount: 7 });
  p.getPacketSender().sendInterfaceRemoval();
  open(p);
  PM.emitInterfaceActionClick({ player: p, buttonId: (192 << 16) | 38, groupId: 192, childId: 38, action: 1 });
  const fresh = p.getEnteredAmountAction();
  assert.ok(fresh);
  World.tick();
  assert.equal(p.getEnteredAmountAction(), fresh);
  fresh.execute(5);
  await click(p, 1);
  assert.equal(held(p), 35);
});

test("queued bulk click belongs to the old mount, even if reopened on the same tick", async (t) => {
  const p = actor(t);
  open(p);
  await World.click(p, 192, 31, -1);
  p.getPacketSender().sendInterfaceRemoval();
  open(p);
  World.tick();
  assert.equal(held(p), 40);
  PM.emitCustomEvent("bank:set-deposit-locks", { player: p, locks: 1 });
  await click(p, 1, 31);
  assert.equal(held(p), 40);
  await click(p, 2);
  assert.equal(held(p), 39, "the lock is only for bulk deposits");
  t.mock.method(core.Bank, "getCapacity", () => 1);
  p.getBank(0).setItem(0, new core.Item(rune, 0x7fffffff));
  await click(p, 6);
  assert.deepEqual([held(p), banked(p)], [39, 0x7fffffff]);
  p.getBank(0).setItem(0, new core.Item(core.ItemIdentifiers.COINS, 1));
  await click(p, 6);
  assert.equal(held(p), 39, "full bank");
  t.mock.method(PM, "emitCanBankItem", () => false);
  p.getBank(0).resetItems();
  await click(p, 6);
  assert.equal(held(p), 39, "unbankable");
});

test("contradictory box groups are rejected and native options stay with core", (t) => {
  const p = actor(t);
  open(p);
  function blocked(packet) {
    const event = { player: p, packet, clickedMount: p.getPacketSender().getSubInterfaceAt(MAIN), handled: false };
    PM.emitCustomEvent("player:input", event);
    return event.handled;
  }
  assert.equal(blocked({ type: "widget_action", groupId: 192, widgetId: 12 << 16 }), true);
  assert.equal(blocked({ type: "widget_action", groupId: 12, widgetId: ITEMS }), true);
  for (const type of ["widget_action", "dialogue_continue"]) {
    assert.equal(blocked({ type, groupId: 219, widgetId: 219 << 16 }), false);
  }
});

function useItem(p) {
  const object = new core.GameObject(25937, new core.Location(3222, 3219, 0), 10, 0, null);
  PM.emitItemOnObject({ player: p, object, objectId: 25937, item: p.getInventory().forSlot(0),
    itemId: rune, itemSlot: 0, location: object.getLocation(), handled: false });
}

test("item used on a box cannot deposit a replacement stack through X", (t) => {
  const p = actor(t);
  useItem(p);
  const prompt = core.MultiChatboxPrompt;
  assert.equal(prompt.handleInterfaceActionClick({
    player: p, buttonId: prompt.OPTIONS_WIDGET_ID, groupId: 219, slot: 4, action: 1,
  }), true);
  const action = p.getEnteredAmountAction();
  assert.ok(action);
  p.getInventory().setItem(0, new core.Item(rune, 40));
  action.execute(7);
  assert.deepEqual([held(p), banked(p)], [40, 0]);
});

test("shutdown retires box prompts, preserves replacements and permits a fresh open on resume", async (t) => {
  const p = actor(t), stale = await prompt(p);
  const other = actor(t), previous = await prompt(other, 38);
  const sender = other.getPacketSender();
  const replacement = { execute() {} };
  other.setEnteredAmountAction(replacement);
  const main = sender.mountSubInterface(MAIN, 12, 0);
  const side = sender.mountSubInterface(SIDE, 15, 1);
  PM.emitServerShutdown({});
  assert.equal(p.getEnteredAmountAction(), null);
  assert.equal(p.getPacketSender().getSubInterfaceAt(MAIN), undefined);
  stale.execute(9);
  previous.execute(9);
  assert.equal(held(p), 40);
  assert.equal(other.getEnteredAmountAction(), replacement);
  assert.equal(other.getAttribute("bank-deposit-box:quantity"), 1);
  assert.equal(sender.getSubInterfaceAt(MAIN), main);
  assert.equal(sender.getSubInterfaceAt(SIDE), side);
  open(p);
  assert.equal(p.getInterfaceId(), 192);
});

async function choose(p, slot, widget = false) {
  const widgetId = core.MultiChatboxPrompt.OPTIONS_WIDGET_ID;
  await World.send(p, widget
    ? { type: "widget_action", widgetId, groupId: 219, childId: widgetId & 0xffff, slot, buttonNum: 1 }
    : { type: "dialogue_continue", widgetId, childIndex: slot });
}

async function answer(p) {
  await World.send(p, { type: "dialogue_amount", amount: 7 });
  World.tick();
}

async function itemX(p) {
  useItem(p);
  await choose(p, 4);
  World.tick();
  assert.ok(p.getEnteredAmountAction());
}

for (const [route, count, option, moved] of [
  ["one rune", 1, 0, 1], ["deposit all setting", 40, 0, 40],
  ["option 1", 40, 1, 1], ["option X", 40, 4, 7],
]) {
  test("walk to box keeps the clicked item for " + route, async (t) => {
    const { UseItemPacketListener } = require("../dist/net/packet/impl/UseItemPacketListener");
    const object = new core.GameObject(25937, new core.Location(3222, 3219, 0), 10, 0, null);
    t.mock.method(core.MapObjects, "getPrivateArea", () => object);
    t.mock.method(core.MapObjects, "stillStands", () => true);
    for (const swap of [false, true]) {
      const p = actor(t);
      p.getInventory().setItem(0, new core.Item(rune, count));
      p.getPacketSender().sendVarbit(15958, route === "deposit all setting" ? 1 : 0);
      const walk = t.mock.method(p.getMovementQueue(), "walkToObject", () => {});
      UseItemPacketListener.itemOnObject(p, 149, 25937, rune, 0, 3222, 3219);
      if (swap) p.getInventory().setItem(0, new core.Item(rune, count));
      walk.mock.calls[0].arguments[1].execute();
      if (option) {
        await choose(p, option);
        World.tick();
        if (option === 4) await answer(p);
      }
      const expected = swap ? 0 : moved;
      assert.deepEqual([held(p), banked(p)], [count - expected, expected]);
    }
  });
}

for (const [name, interrupt] of [
  ["Play redraw", (p) => {
    p.getPacketSender().forgetClosedSubInterfaces();
    p.getDialogueManager().refreshCurrent();
    PM.emitCustomEvent("gameframe:ready", { player: p });
  }],
  ["death", (p) => PM.emitCustomEvent("player:died", { player: p })],
  ["disconnect", (p) => PM.emitPlayerDisconnect({ player: p, username: p.getUsername(), source: "channel" })],
  ["logout", (p) => PM.emitPlayerLogout({ player: p, username: p.getUsername() })],
  ["same-id replacement", (p) => p.getInventory().setItem(0, new core.Item(rune, 40))],
  ["cancelled shutdown", async () => {
    let persisted = false;
    await core.Server.gracefulShutdown("probe", "exit", {
      afterPersist() { persisted = true; throw Error("intentional"); },
    });
    assert.ok(persisted);
    assert.equal(core.Server.isShuttingDown(), false);
  }],
]) {
  test("item menu rejects queued choices after " + name, async (t) => {
    const players = [];
    for (const widget of [false, true]) {
      for (const slot of [1, 4]) {
        const p = actor(t);
        players.push(p);
        useItem(p);
        await choose(p, slot, widget);
        if (name !== "cancelled shutdown") interrupt(p);
      }
    }
    if (name === "cancelled shutdown") await interrupt();
    World.tick();
    for (const p of players) {
      assert.ok(p.getEnteredAmountAction() == null);
      assert.deepEqual([held(p), banked(p)], [40, 0]);
      assert.notEqual(p.getPacketSender().getChatboxGroupId(), 219, "a refused menu does not stay up unanswerable");
      p.getPacketSender().sendInterfaceRemoval();
      await itemX(p);
      await answer(p);
      assert.deepEqual([held(p), banked(p)], [33, 7]);
    }
  });
}

for (const [route, start] of [["slot", prompt], ["item", itemX]]) {
  test(route + " X expires after cancelled teleport", async (t) => {
    const p = actor(t);
    await start(p);
    const before = p.getTeleportStarts(), serial = p.getTeleportSerial();
    p.setTeleporting(true);
    p.setTeleporting(false);
    assert.ok(p.getTeleportStarts() > before);
    assert.equal(p.getTeleportSerial(), serial);
    await answer(p);
    assert.deepEqual([held(p), banked(p)], [40, 0]);
    await start(p);
    await answer(p);
    assert.deepEqual([held(p), banked(p)], [33, 7]);
  });
}

for (const [name, id, option] of [["a bullroarer swung", 716, "Swing"], ["a dossier read", 9589, "Read"]]) {
  test(name + " over the amount prompt of an item used on a box does not void the deposit", async (t) => {
    const p = actor(t), queue = p.getMovementQueue();
    p.getInventory().setItem(1, new core.Item(id, 1));
    await itemX(p);
    const before = queue.getBlockMovementGeneration();
    await World.clickItem(p, id, option);
    World.tick();
    assert.ok(queue.getBlockMovementGeneration() > before, "it holds the player still");
    await answer(p);
    assert.deepEqual([held(p), banked(p)], [33, 7]);
  });
}

test("a box opened during a movement hold stays open as the hold ends", async (t) => {
  const p = actor(t), queue = p.getMovementQueue();
  p.getInventory().setItem(1, new core.Item(716, 1));
  await World.clickItem(p, 716, "Swing");
  World.tick();
  assert.equal(queue.isMovementBlocked(), true);
  open(p);
  assert.ok(World.until(() => !queue.isMovementBlocked()));
  await click(p, 2);
  assert.equal(p.getInterfaceId(), 192);
  assert.deepEqual([held(p), banked(p)], [39, 1]);
});

for (const [child, buttonNum] of [[31, 1], [24, 2], [24, 5], [38, 1]]) {
  test("reject contradictory child for packed " + child + " op " + buttonNum, async (t) => {
    const p = actor(t);
    open(p);
    await World.send(p, { type: "widget_action", groupId: 192, childId: 99,
      widgetId: (192 << 16) | child, slot: 0, itemId: rune, buttonNum });
    World.tick();
    assert.deepEqual([held(p), banked(p)], [40, 0]);
    assert.ok(p.getEnteredAmountAction() == null);
  });
}

for (const [name, group, child] of [
  ["Equipment stats", 387, 1], ["Items kept on death", 387, 5], ["All Settings", 116, 32],
]) {
  const openWindow = async (p) => {
    await World.click(p, group, child, -1);
    World.tick();
    assert.ok(p.getInterfaceId() > 0);
  };
  test(name + " opened over the item menu or its amount prompt does not void the deposit", async (t) => {
    for (const widget of [false, true]) {
      const p = actor(t);
      useItem(p);
      await openWindow(p);
      await choose(p, 1, widget);
      World.tick();
      assert.deepEqual([held(p), banked(p)], [39, 1]);
      useItem(p);
      await openWindow(p);
      await choose(p, 4, widget);
      World.tick();
      await answer(p);
      assert.deepEqual([held(p), banked(p)], [32, 8]);
      await itemX(p);
      await openWindow(p);
      await answer(p);
      assert.deepEqual([held(p), banked(p)], [25, 15]);
    }
    const p = actor(t);
    useItem(p);
    await openWindow(p);
    p.getInventory().setItem(0, new core.Item(rune, 40));
    await choose(p, 1);
    World.tick();
    assert.deepEqual([held(p), banked(p)], [40, 0]);
    assert.notEqual(p.getPacketSender().getChatboxGroupId(), 219);
  });
}

test("a window that replaces the box takes its amount prompt off the screen", async (t) => {
  const p = actor(t);
  await prompt(p);
  const aborts = t.mock.method(p.getPacketSender(), "abortInputPrompt");
  await World.click(p, 116, 32, -1);
  World.tick();
  assert.equal(p.getEnteredAmountAction(), null);
  assert.equal(aborts.mock.callCount(), 1);
  await answer(p);
  assert.equal(held(p), 40);
});

test("an item dropped on another slot of the box moves there, and a refused drop is redrawn", async (t) => {
  const p = actor(t), sender = p.getPacketSender(), logs = core.ItemIdentifiers.LOGS;
  const slots = () => [0, 1, 5].map((slot) => {
    const item = p.getInventory().forSlot(slot);
    return item?.getAmount() > 0 ? [item.getId(), item.getAmount()] : null;
  });
  const drag = async (from, to, sourceItemId, targetWidgetId = ITEMS) => {
    await World.send(p, {
      type: "widget_drag", sourceWidgetId: ITEMS, sourceSlot: from, sourceItemId, targetWidgetId, targetSlot: to, targetItemId: -1,
    });
    World.tick();
  };
  p.getInventory().setItem(1, new core.Item(logs, 1));
  open(p);
  const drawn = t.mock.method(sender, "sendItemContainer");
  const redrawn = () => {
    const count = drawn.mock.calls.filter(({ arguments: [, uid] }) => uid === ITEMS).length;
    drawn.mock.resetCalls();
    return count;
  };
  await drag(0, 1, rune);
  assert.deepEqual(slots(), [[logs, 1], [rune, 40], null]);
  assert.equal(redrawn(), 1);
  await drag(1, 5, rune);
  assert.deepEqual(slots(), [[logs, 1], null, [rune, 40]]);
  assert.equal(redrawn(), 1);
  for (const [from, to, id, target] of [[5, 28, rune], [5, 65535, rune], [5, 5, rune], [1, 0, -1], [0, 5, rune], [5, 0, rune, (192 << 16) | 31]]) {
    await drag(from, to, id, target);
    assert.deepEqual(slots(), [[logs, 1], null, [rune, 40]]);
    assert.equal(redrawn(), 1);
  }
  await World.click(p, 192, 24, 5, { op: 4, itemId: rune });
  World.tick();
  assert.deepEqual([held(p), banked(p)], [30, 10]);
  sender.sendInterfaceRemoval();
  await drag(5, 0, rune);
  assert.deepEqual(slots(), [[logs, 1], null, [rune, 30]]);
});

// What the client sends for a dragged item: INVENTORY_MOVE in the backpack, IF_BUTTOND in the box (192:24).
const { decodeClientPackets, encodeTriggerOnDialogAbort } = require("../dist/net/protocol/ClientProtocol");
const packDrag = (from, to) => [242, 0, from, 0, to];
const boxDrag = (from, to, id) => [1, 255, 255, 24, 0, 192, 0, id >> 8, id & 255, 0, from + 128, 0, 24, 0, 192, to, 0];
const DRAGS = {
  "dragged to a free slot": [0, 9], "dragged onto another item": [0, 1], "with another item dragged onto it": [1, 0],
  "dragged onto an equal one": [0, 2], "with an equal one dragged onto it": [2, 0],
};
function countAborts(t, p) {
  const sent = t.mock.method(p.getSession(), "sendClientPacket");
  return () => sent.mock.calls.filter(({ arguments: [packet] }) => Buffer.from(packet).equals(encodeTriggerOnDialogAbort())).length;
}
function dragActor(t) {
  const p = actor(t), { LOGS, TINDERBOX } = core.ItemIdentifiers, pack = p.getInventory();
  [LOGS, TINDERBOX, LOGS].forEach((id, slot) => pack.setItem(slot, new core.Item(id, 1)));
  const items = pack.getItems();
  return {
    p, pack, LOGS,
    async drag(bytes, from, to) {
      const item = items[from], [packet] = decodeClientPackets(Buffer.from(bytes));
      await World.send(p, packet);
      World.tick();
      assert.ok(items[to] === item, "the item moved");
    },
    useLogs() {
      const object = new core.GameObject(25937, new core.Location(3222, 3219, 0), 10, 0, null);
      PM.emitItemOnObject({ player: p, object, objectId: 25937, item: items[0], itemId: LOGS, itemSlot: 0, location: object.getLocation(), handled: false });
    },
    banked() {
      assert.deepEqual([p.getBank(0).getAmount(LOGS), pack.getAmount(LOGS), pack.getAmount(TINDERBOX)], [1, 1, 1]);
    },
  };
}
for (const [name, [from, to]] of Object.entries(DRAGS)) {
  for (const when of ["quantity question", "amount prompt"]) {
    test(`logs used on a box and ${name} beside the ${when} are still deposited`, async (t) => {
      const f = dragActor(t), { p } = f;
      f.useLogs();
      if (when === "quantity question") {
        await f.drag(packDrag(from, to), from, to);
        await choose(p, 1);
        World.tick();
      } else {
        await choose(p, 2);
        World.tick();
        assert.ok(p.getEnteredAmountAction());
        await f.drag(packDrag(from, to), from, to);
        await World.send(p, { type: "dialogue_amount", amount: 1 });
        World.tick();
      }
      f.banked();
    });
  }

  // rsprox.net 2249: "Enter amount:" at t261, a drag at t265 that moves the items and then aborts it, and one at t267 with nothing to abort.
  test(`logs ${name} in the box end its Deposit-X prompt`, async (t) => {
    const f = dragActor(t), { p, pack } = f;
    const aborts = countAborts(t, p);
    open(p);
    await World.click(p, 192, 24, 0, { op: 5, itemId: f.LOGS });
    World.tick();
    assert.ok(p.getEnteredAmountAction());
    assert.equal(aborts(), 0);
    await f.drag(boxDrag(from, to, pack.forSlot(from).getId()), from, to);
    assert.equal(p.getEnteredAmountAction(), null);
    assert.equal(aborts(), 1);
    await World.send(p, { type: "dialogue_amount", amount: 1 });
    World.tick();
    assert.deepEqual([p.getBank(0).getAmount(f.LOGS), pack.getAmount(f.LOGS)], [0, 2]);
    assert.equal(p.getInterfaceId(), 192);
    await f.drag(boxDrag(to, from, pack.forSlot(to).getId()), to, from);
    assert.equal(aborts(), 1);
    await World.click(p, 192, 24, 0, { op: 2, itemId: f.LOGS });
    World.tick();
    f.banked();
  });
}

test("two equal items swapped on the walk to a box still bring up the question", async (t) => {
  const { UseItemPacketListener } = require("../dist/net/packet/impl/UseItemPacketListener");
  const object = new core.GameObject(25937, new core.Location(3222, 3219, 0), 10, 0, null);
  t.mock.method(core.MapObjects, "getPrivateArea", () => object);
  t.mock.method(core.MapObjects, "stillStands", () => true);
  const f = dragActor(t), { p } = f;
  const walk = t.mock.method(p.getMovementQueue(), "walkToObject", () => {});
  UseItemPacketListener.itemOnObject(p, 149, 25937, f.LOGS, 0, 3222, 3219);
  await f.drag(packDrag(0, 2), 0, 2);
  walk.mock.calls[0].arguments[1].execute();
  await choose(p, 1);
  World.tick();
  f.banked();
});

const busy = (p) => p.getPacketSender().getVarbit(12393);

test("the box makes the player busy from the tick after it opens until it closes", (t) => {
  const p = actor(t), sender = p.getPacketSender();
  const closes = [
    ["its close button", () => sender.sendInterfaceRemoval()],
    ["a Play redraw", () => PM.emitCustomEvent("gameframe:ready", { player: p })],
    ["another window", () => sender.sendInterface(134)],
  ];
  for (const [name, close] of closes) {
    World.tick();
    open(p);
    assert.equal(busy(p), 0, name);
    World.tick();
    assert.equal(busy(p), 1, name);
    close();
    assert.equal(busy(p), 0, name);
    World.tick(2);
    assert.equal(busy(p), 0, name);
    sender.sendInterfaceRemoval();
  }
  open(p);
  sender.sendInterfaceRemoval();
  World.tick(2);
  assert.equal(busy(p), 0, "closed before its first tick is over");
});

// Both screens claim busy before their window takes the box's place.
for (const [name, group, child, slot] of [["the diary journal", 259, 2, 1], ["the Combat Achievements screens", 712, 3, 5]]) {
  for (const ticks of [0, 3]) {
    test(`${name} opened ${ticks} ticks after the box keep the player busy until they close`, async (t) => {
      const p = actor(t), sender = p.getPacketSender();
      open(p);
      World.tick(ticks);
      await World.click(p, group, child, slot);
      World.tick(3);
      assert.ok(![-1, 192].includes(p.getInterfaceId()));
      assert.deepEqual([busy(p), sender.isBusyModal()], [1, true]);
      sender.sendInterfaceRemoval();
      World.tick(2);
      assert.deepEqual([busy(p), sender.isBusyModal()], [0, false]);
    });
  }
}

test("busy that something else took while the box was open stays when it closes", (t) => {
  for (const ticks of [0, 3]) {
    const p = actor(t), sender = p.getPacketSender();
    open(p);
    World.tick(ticks);
    sender.sendVarbit(12393, 1);
    World.tick(2);
    sender.sendInterfaceRemoval();
    World.tick();
    assert.equal(busy(p), 1, `taken ${ticks} ticks after the opening`);
  }
});

for (const [name, ahead] of [
  ["on the tick after it opened", () => {}],
  ["later", () => World.tick(3)],
  ["over its Deposit-X prompt", async (p) => { World.tick(3); await click(p, 5); }],
]) {
  test(`a spell's Configure question can be answered when it is asked ${name}, with the box open`, async (t) => {
    const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
    const [child] = [...CacheDefinitions.getInterfaceComponents(218)].find(([, each]) => each === "varrock_teleport");
    const p = actor(t), pending = () => core.MultiChatboxPrompt.getPending(p);
    diaryDone = true;
    t.after(() => { diaryDone = false; });
    open(p);
    await ahead(p);
    await World.click(p, 218, child, -1, { op: 10 });
    World.tick(4);
    assert.ok(pending());
    assert.equal(p.getInterfaceId(), 192);
    await World.click(p, 219, 1, 1);
    World.tick(2);
    assert.equal(pending(), null);
    assert.ok(p.messages.includes("Your default option is now the Grand Exchange teleport."));
  });
}

test("busy waits for a question that is up, and comes after it", async (t) => {
  const p = actor(t), sender = p.getPacketSender(), owner = {};
  open(p);
  sender.withChatboxOwner(owner, () => sender.sendChatboxInterface(229));
  World.tick(3);
  assert.equal(busy(p), 0);
  sender.closeChatboxFor(owner, sender.getSubInterfaceAt((162 << 16) | 568));
  World.tick();
  assert.deepEqual([busy(p), p.getInterfaceId()], [1, 192]);
});

test("both X prompts of the box say Enter amount: (rsprox.net 2249 t261-290)", async (t) => {
  for (const child of [24, 38]) {
    const p = actor(t), titles = t.mock.method(p.getPacketSender(), "sendEnterAmountPrompt");
    await prompt(p, child);
    assert.deepEqual(titles.mock.calls.map(({ arguments: [title] }) => title), ["Enter amount:"]);
  }
});

// rsprox.net 2249: an open "Enter amount:" is aborted by Deposit inventory (t278) and by a quantity button (t291).
for (const [name, child, left] of [["Deposit inventory", 31, 0], ["the 1 button", 35, 40], ["the All button", 39, 40]]) {
  test(`${name} ends an open Deposit-X prompt`, async (t) => {
    const p = actor(t), stale = await prompt(p), aborts = countAborts(t, p);
    await click(p, 1, child);
    assert.equal(p.getEnteredAmountAction(), null);
    assert.equal(aborts(), 1);
    stale.execute(7);
    await World.send(p, { type: "dialogue_amount", amount: 7 });
    World.tick();
    assert.deepEqual([held(p), banked(p)], [left, 40 - left]);
    assert.equal(p.getInterfaceId(), 192);
    await click(p, 1, child);
    assert.equal(aborts(), 1);
  });
}

test("a second X in the box takes over from the prompt that is open", async (t) => {
  const p = actor(t), coal = core.ItemIdentifiers.COAL;
  for (let slot = 1; slot < 4; slot++) p.getInventory().setItem(slot, new core.Item(coal, 1));
  const stale = await prompt(p), aborts = countAborts(t, p);
  await World.click(p, 192, 24, 1, { op: 5, itemId: coal });
  World.tick();
  assert.ok(p.getEnteredAmountAction());
  assert.notEqual(p.getEnteredAmountAction(), stale);
  assert.equal(aborts(), 0);
  stale.execute(7);
  await World.send(p, { type: "dialogue_amount", amount: 2 });
  World.tick();
  assert.deepEqual([held(p), banked(p), p.getInventory().getAmount(coal)], [40, 0, 1]);
});
