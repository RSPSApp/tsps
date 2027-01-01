const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const { h, setup, actor } = require("./helpers/tower-of-life-interruptions.cjs");
const { decodeClientPackets } = require("../dist/net/protocol/ClientProtocol");

if (process.platform === "win32") process.env.TSPS_WORLD_ADMIN_SOCKET = "\\\\.\\pipe\\creature-creation-" + process.pid;
before(setup);
after(h.teardown);

// Independent of the plugin's recipe table. In inscription order, not ID order.
const symbols = [
  [3058, 4410, 3605, 314, 221, "Feather of chicken and eye of newt..."],
  [3018, 4410, 3601, 237, 1739, "Horn of unicorn and hide of cow..."],
  [3034, 4361, 3603, 371, 2138, "Swordfish raw and chicken uncooked..."],
  [3043, 4361, 3602, 223, 327, "Red spider's eggs and a sardine raw..."],
  [3012, 4380, 3600, 4517, 5001, "Legs of giant frog and a cave eel uncooked..."],
  [3066, 4380, 3604, 7566, 377, "Raw meat of jubbly bird and a lobster raw..."],
];
const sword = symbols[2], CHAT = (162 << 16) | 568;
const group = (f) => f.player.getPacketSender().getChatboxGroupId();
const owned = (f) => [...h.core.World.getNpcs()].filter((n) => n?.getOwner() === f.player);
const count = (f, id) => f.player.getInventory().getAmount(id);
function arrive(t, [x, y], items = [], stage = 18) {
  const at = y === 4410 ? [x + 1, y - 1, 0] : [x + (x === 3012 || x === 3043 ? 3 : -1), y + 1, 0];
  return actor(t, stage, { at, items });
}
async function click(f, [x, y], clickType = 1) {
  await h.dispatch(f, { type: "object_option", id: 21893, x, y, clickType });
  for (let i = 0; i < 10 && group(f) < 0; ++i) h.tick(f);
}
const use = (itemId, slot = 0) => ({ type: "item_on_object", objectId: 21893, widgetId: 149 << 16,
  itemId, slot, x: sword[0], y: sword[1] });

for (const symbol of symbols) {
  const [x, y, npc, first, second, words] = symbol;
  test(`Inspect ${x},${y} shows both ingredients in inscription order`, async (t) => {
    const f = arrive(t, symbol);
    await click(f, symbol, 2);
    assert.equal(group(f), 11);
    assert.equal(h.shown(f).text, "You see some text scrolled above the altar on a symbol: " + words);
    assert.deepEqual(f.player.getDialogueManager().getCurrent().getItemIds(), [first, second]);
    for (const [child, id] of [[1, first], [3, second]]) {
      assert.ok(f.calls.some(({ name, args }) => name === "sendItemOnInterfaces" && args[0] === (11 << 16 | child) && args[1] === id));
    }
  });

  test(`Activate ${npc} only auto-places the leading material alone`, async (t) => {
    for (const id of [second, first]) {
      const f = arrive(t, symbol, [id]);
      await click(f, symbol);
      assert.equal(count(f, id), Number(id === second));
      assert.equal(group(f), 193);
      assert.match(h.shown(f).text, /^You need .* to do that\.$/);
      assert.ok(f.calls.some(({ name, args }) => name === "sendItemOnInterfaces" && args[1] === (id === first ? second : first)));
      await h.continueLine(f);
      await click(f, symbol, 2);
      if (id === first) {
        assert.match(h.shown(f).text, /^There is .* placed on the altar\.$/);
        await h.continueLine(f);
      }
      assert.equal(group(f), 11);
      assert.equal(owned(f).length, 0);
    }
  });

  test(`Activate at ${x},${y} creates only ${npc} and releases the held chat`, async (t) => {
    const f = arrive(t, symbol, [second, first, first, second]);
    const sender = f.player.getPacketSender();
    const sound = t.mock.method(sender, "sendSound");
    const face = t.mock.method(sender, "sendInterfaceAnimation");
    await click(f, symbol);
    assert.deepEqual(owned(f).map((n) => n.getId()), [npc]);
    assert.equal(count(f, first), 1);
    assert.equal(count(f, second), 1);
    assert.equal(h.shown(f).text, "You haveee materials need. Here goes!");
    assert.equal(h.shown(f).npcId, 3588);
    assert.ok(sound.mock.calls.some(({ arguments: args }) => args[0] === 3417));
    assert.ok(face.mock.calls.some(({ arguments: args }) => args[0] === (231 << 16 | 2) && args[1] === 589));
    assert.ok(f.animations.some(({ id }) => id === 827));
    h.tick(f);
    assert.equal(f.view.varbits[12393], 1);
    h.tick(f);
    assert.equal(f.view.varbits[12393], 0);
    assert.equal(group(f), -1);
    await click(f, symbol);
    assert.equal(count(f, second), 1);
    assert.equal(owned(f).length, 1);
    h.PM.emitPlayerDisconnect({ player: f.player, username: f.player.getUsername(), source: "removed" });
    assert.equal(owned(f).length, 0);
  });
}

test("manual reverse placement, wrong item and a fully primed inspection", async (t) => {
  const f = arrive(t, sword, [314, 2138, 371]);
  await h.dispatch(f, use(314));
  assert.ok(f.messages.some(({ text }) => text === "That's not the right item to add."));
  assert.equal(count(f, 314), 1);
  await h.dispatch(f, use(2138, 1));
  assert.equal(h.shown(f).text, "You place a raw chicken on the altar.");
  await h.continueLine(f);
  await h.dispatch(f, use(371, 2));
  assert.match(h.shown(f).text, /^You place a raw swordfish on the altar. You have all/);
  await h.continueLine(f);
  await click(f, sword, 2);
  assert.equal(h.shown(f).text, "You have all the materials necessary to activate this altar!");
  await h.continueLine(f);
  assert.ok(h.shown(f).text.endsWith(sword[5]));
  await h.continueLine(f);
  await click(f, sword);
  assert.deepEqual(owned(f).map((n) => n.getId()), [3603]);
});

test("empty activation and the Tower of Life gate", async (t) => {
  const f = arrive(t, sword);
  await click(f, sword);
  assert.equal(h.shown(f).text, "You no haveee the two materials need.");
  const locked = arrive(t, sword, [371, 2138], 17);
  await click(locked, sword);
  assert.equal(count(locked, 371), 1);
  const inspecting = arrive(t, sword, [], 17);
  await click(inspecting, sword, 2);
  assert.ok(inspecting.messages.some(({ text }) => text === "You need to complete the Tower of Life quest first."));
  assert.equal(owned(locked).length, 0);
});

test("windows, prompts and a moved stack on the walk leave the click alone", async (t) => {
  const bytes = (...data) => decodeClientPackets(Buffer.from(data));
  const button = (group, child) => bytes(23, group >> 8, group & 255, 0, child, 255, 255, 255, 255);
  // Raw swordfish in slot 0 on the symbol at 3034,4361, and its Activate, as the client sends them.
  const clicks = {
    use: bytes(86, 0, 128, 5, 85, 0, 0, 149, 0, 128, 218, 11, 17, 9, 1, 243),
    activate: bytes(96, 90, 11, 9, 17, 0, 85, 5),
  };
  const ways = {
    "All Settings": async (f) => {
      await f.connection.dispatch(button(116, 32));
      h.worldTick(f);
      assert.equal(f.player.getInterfaceId(), 134);
    },
    "items kept on death, closed again": async (f) => {
      await f.connection.dispatch(button(387, 5));
      h.worldTick(f);
      assert.equal(f.player.getInterfaceId(), 4);
      await f.connection.dispatch(bytes(55));
    },
    "an amount prompt": async (f) => {
      f.player.setEnteredAmountAction({ execute() {} });
      f.player.getPacketSender().sendEnterAmountPrompt("How many?");
    },
    "a moved stack": async (f) => f.player.getInventory().setItem(0, new h.core.Item(371, 1)),
  };
  for (const [name, happen] of Object.entries(ways)) {
    for (const [click, packets] of Object.entries(clicks)) {
      const label = `${name}: ${click}`;
      const f = actor(t, 18, { at: [3029, 4365, 0], items: [371, 2138] });
      f.player.setRunning(false);
      h.worldTick(f);
      h.worldTick(f);
      await f.connection.dispatch(packets);
      h.worldTick(f);
      assert.equal(count(f, 371), 1, `${label}: still walking`);
      await happen(f);
      for (let i = 0; i < 12; i++) h.worldTick(f);
      assert.equal(count(f, 371), 0, label);
      assert.equal(count(f, 2138), Number(click === "use"), label);
      assert.equal(owned(f).length, Number(click === "activate"), label);
    }
  }
});

test("Play redraws, old replies and native options have separate owners", async (t) => {
  const f = arrive(t, sword, [314]);
  await click(f, sword, 2);
  const sender = f.player.getPacketSender(), manager = f.player.getDialogueManager();
  const first = sender.getSubInterfaceAt(CHAT);
  assert.equal(first.groupId, 11);
  const reply = { type: "dialogue_continue", widgetId: (11 << 16) | 4, childIndex: -1 };
  await f.connection.dispatch([reply]);
  manager.refreshCurrent();
  const redraw = sender.getSubInterfaceAt(CHAT);
  assert.notEqual(first, redraw);
  h.tick(f);
  assert.equal(group(f), 11);
  await h.dispatch(f, { type: "widget_action", groupId: 161, childId: 62, widgetId: (161 << 16) | 62, slot: 0, buttonNum: 1 });
  assert.equal(group(f), 11);
  await f.connection.dispatch([{ ...reply }]);
  const other = new h.core.DoubleItemStatementDialogue(0, 314, 221, "Another activity.");
  manager.startDialogues(new h.core.DialogueChainBuilder().add(other));
  h.tick(f);
  assert.equal(h.shown(f)?.text, "Another activity.");
  for (const type of ["widget_action", "dialogue_continue"]) {
    const input = { player: f.player, packet: { type, widgetId: 0, groupId: 11 }, clickedMount: redraw, handled: false };
    if (type === "dialogue_continue") input.packet.widgetId = 11 << 16;
    h.PM.emitCustomEvent("player:input", input);
    assert.equal(input.handled, true);
    input.packet.groupId = 219;
    input.packet.widgetId = (219 << 16) | 1;
    input.handled = false;
    h.PM.emitCustomEvent("player:input", input);
    assert.equal(input.handled, false);
  }
  await h.dispatch(f, { ...reply });
  assert.equal(group(f), -1);
});

test("movement, a lock, death and a teleport end only the altar chat", async (t) => {
  for (const interrupt of [
    (p) => p.moveTo(p.getLocation().clone().add(-1, 0)),
    (p) => {
      const tile = p.getLocation();
      p.setForceMovement(new h.core.ForceMovement(tile, tile, 1, 0, 0, -1));
      p.setForceMovement(null);
    },
    (p) => p.setAttribute("agility.obstacle", true),
    (p) => p.setHitpoints(0),
    (p) => p.setTeleporting(true),
  ]) {
    const f = arrive(t, sword);
    await click(f, sword, 2);
    assert.equal(group(f), 11);
    interrupt(f.player);
    f.player.getDialogueManager().refreshCurrent();
    h.tick(f);
    assert.equal(group(f), -1, String(interrupt));
  }
});

test("windows, prompts and a movement hold leave the altar boxes up", async (t) => {
  const button = (group, child) => (f) => f.connection.dispatch(
    decodeClientPackets(Buffer.from([23, group >> 8, group & 255, 0, child, 255, 255, 255, 255])));
  const ways = {
    "All Settings": button(116, 32),
    "equipment stats": button(387, 1),
    "items kept on death": button(387, 5),
    "an amount prompt": (f) => {
      f.player.setEnteredAmountAction({ execute() {} });
      f.player.getPacketSender().sendEnterAmountPrompt("How many?");
    },
    "a busy write": (f) => f.player.getPacketSender().sendVarbit(12393, 1),
    "a movement hold": (f) => f.player.getMovementQueue().setBlockMovement(true).setBlockMovement(false),
  };
  for (const [name, happen] of Object.entries(ways)) {
    for (const [option, box] of [[1, 193], [2, 11]]) {
      const f = arrive(t, sword, [371]);
      await click(f, sword, option);
      assert.equal(group(f), box);
      await happen(f);
      h.ticks(f, 5);
      assert.equal(group(f), box, `${name}: still up`);
      f.player.getDialogueManager().refreshCurrent();
      await h.continueLine(f);
      assert.equal(group(f), -1, `${name}: Continue`);
    }
  }
  // The creation's own chat still goes after two ticks, and leaves the window's busy state alone.
  const f = arrive(t, sword, [371, 2138]);
  await click(f, sword);
  await ways["equipment stats"](f);
  h.ticks(f, 3);
  assert.equal(group(f), -1);
  assert.equal(f.player.getInterfaceId(), 84);
  assert.equal(f.view.varbits[12393], 1);
});

test("a newer busy write and replacement chat survive the end of the creation", async (t) => {
  const f = arrive(t, sword, [371, 2138]);
  await click(f, sword);
  h.tick(f);
  assert.equal(f.view.varbits[12393], 1);
  f.player.getPacketSender().sendVarbit(12393, 1);
  h.core.ItemStatementDialogue.send(f.player, 314, "Other.");
  h.ticks(f, 2);
  assert.equal(group(f), 193);
  assert.equal(f.view.varbits[12393], 1);
});

test("a full pack loses exactly one capped feather and one eye", async (t) => {
  const f = arrive(t, symbols[0], [314, 221, ...Array(26).fill(371)]);
  const inv = f.player.getInventory();
  inv.setItem(0, new h.core.Item(314, 2147483647));
  assert.equal(inv.getFreeSlots(), 0);
  assert.equal(inv.getAddableAmount(new h.core.Item(314, 1)), 0);
  await click(f, symbols[0]);
  assert.equal(count(f, 314), 2147483646);
  assert.equal(count(f, 221), 0);
  assert.deepEqual(owned(f).map((n) => n.getId()), [3605]);
  assert.equal(group(f), 231);
});

test("a walk somewhere else cannot spend a pair", async (t) => {
  for (const how of ["arrive", "walk"]) {
    const f = actor(t, 18, { at: [3029, 4365, 0], items: [371, 2138] });
    await h.dispatch(f, { type: "object_option", id: 21893, x: 3034, y: 4361, clickType: 1 });
    assert.equal(count(f, 371), 1);
    if (how === "walk") await h.dispatch(f, { type: "move", worldX: 3028, worldY: 4366, modifierFlags: 0, run: false });
    h.ticks(f, 12);
    assert.equal(count(f, 371), Number(how !== "arrive"), how);
    assert.equal(owned(f).length, Number(how === "arrive"), how);
  }
});
