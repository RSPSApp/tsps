const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const h = require("./quest-capture-harness.cjs");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { decodeClientPackets } = require("../dist/net/protocol/ClientProtocol");
const { ClientPacketId } = require("../dist/net/protocol/NativeClientPackets");

const CAPE = 6570, TOKKUL = 6529, JAD = 13225, MAX = 0x7fffffff;
const SALE_CONFIRM = "Yes, exchange the fire cape for 8,000 TokKul.";
const SELL = "Yes, sell it for 8,000 TokKul.";
const BARGAIN = "Bargain for TzRek-Jad.";
const CONFIRM = "Yes, I know I won't get my cape back.";
const at = [2438, 5168, 0];
const answer = childIndex => ({ type: "dialogue_continue", widgetId: (219 << 16) | 1, childIndex });
const click = (groupId, childId) => ({ type: "widget_action", groupId, childId, widgetId: (groupId << 16) | childId, buttonNum: 1 });

before(async () => {
  if (process.platform === "win32") process.env.TSPS_WORLD_ADMIN_SOCKET = String.raw`\\.\pipe\cave-test-${process.pid}`;
  h.key = "giant_dwarf";
  h.tick = h.worldTick;
  await h.setup([at], { definitions: true });
});
after(() => h.teardown());

function fixture(t, distance = 1) {
  const f = h.actor(t, { at, items: [CAPE], done: [] });
  f.player.getPacketSender().sendInterfaceRemoval();
  f.mej = h.spawn(f, 2180, [at[0] + distance, at[1], 0]);
  f.bag = f.player.getInventory();
  return f;
}

async function offer(f, slot = 0) {
  await h.dispatch(f, { type: "item_on_npc", targetIndex: f.mej.getIndex(), itemId: CAPE, slot, widgetId: 149 << 16 });
  for (let i = 0; i < 12 && !h.shown(f); i++) h.tick(f);
  assert.equal(h.shown(f)?.text, "I have a fire cape here.");
}

async function menu(f) {
  await offer(f);
  await h.continueLine(f);
  assert.equal(h.shown(f)?.title, "Sell your fire cape?");
}

for (const distance of [1, 2, 3, 5]) test("sell from distance " + distance + " with only the cape slot freeable", async t => {
  const f = fixture(t, distance);
  f.bag.adds(4151, 27);
  await menu(f);
  await h.choose(f, SELL);
  await h.choose(f, SALE_CONFIRM);
  assert.equal(f.bag.getAmount(CAPE), 0);
  assert.equal(f.bag.getAmount(TOKKUL), 8000);
});

/** The bytes of a click on a component, which has no slot and no item. */
function press(f, widgetId, opcode) {
  const frame = Buffer.alloc(9);
  frame[0] = opcode;
  frame.writeInt32BE(widgetId, 1);
  frame.writeInt32BE(-1, 5);
  return f.connection.dispatch(decodeClientPackets(frame));
}

// Neither window closes the chat, so the sale goes on, as it did before the offer had its own checks.
for (const window of ["All Settings", "XP drops setup"]) for (const when of ["line", "menu", "confirm"]) {
  test(window + " opened over the " + when + " leaves the sale going", async t => {
    const f = fixture(t), xp = window !== "All Settings";
    const open = async () => {
      const widget = xp ? h.core.CacheDefinitions.getComponentId("orbs:xp_drops") : (116 << 16) | 32;
      await press(f, widget, xp ? ClientPacketId.IF_BUTTON2 : ClientPacketId.IF_BUTTON1);
      h.tick(f);
      assert.equal(f.player.getInterfaceId(), xp ? 137 : 134);
    };
    await offer(f);
    if (when === "line") await open();
    await h.continueLine(f);
    if (when === "menu") await open();
    await h.choose(f, SELL);
    if (when === "confirm") await open();
    await h.choose(f, SALE_CONFIRM);
    assert.equal(f.bag.getAmount(CAPE), 0);
    assert.equal(f.bag.getAmount(TOKKUL), 8000);
  });
}

for (const space of [7999, 8000]) test("sale with space for " + space + " TokKul", async t => {
  const f = fixture(t);
  f.bag.adds(TOKKUL, MAX - space);
  await menu(f);
  await h.choose(f, SELL);
  await h.choose(f, SALE_CONFIRM);
  assert.equal(f.bag.getAmount(CAPE), Number(space < 8000));
  assert.equal(f.bag.getAmount(TOKKUL), space < 8000 ? MAX - space : MAX);
});

test("pet acquired after the offer keeps the cape", async t => {
  const f = fixture(t);
  await menu(f);
  await h.choose(f, BARGAIN);
  f.player.setAttribute("pets.owned", [JAD]);
  await h.choose(f, CONFIRM);
  assert.equal(f.bag.getAmount(CAPE), 1);
});

test("a second answer to sell cannot confirm the sacrifice", async t => {
  const f = fixture(t);
  await menu(f);
  await f.connection.dispatch([answer(3), answer(1)]);
  h.tick(f);
  assert.ok(h.shown(f)?.text.includes(CONFIRM));
  assert.equal(f.bag.getAmount(CAPE), 1);
  await h.choose(f, "No, I like my cape!");
  assert.equal(f.bag.getAmount(CAPE), 1);
});

for (const change of ["hold", "leave", "shutdown", "move", "cape"]) {
  test(change + " before the sale leaves no payment", async t => {
    const f = fixture(t), p = f.player;
    await menu(f);
    await h.choose(f, SELL);
    await f.connection.dispatch([answer(2)]);
    if (change === "hold") p.getMovementQueue().setBlockMovement(true).setBlockMovement(false);
    if (change === "leave") PM.emitCustomEvent("player:leaving-world", { player: p });
    if (change === "shutdown") {
      for (const hook of PM.serverShutdownHooks.filter(hook => hook.pluginName === "TzhaarFightCaves")) hook.handler({});
    }
    if (change === "move") p.moveTo(new h.core.Location(3222, 3218, 0));
    if (change === "cape") f.bag.delete(CAPE, 1);
    h.tick(f);
    assert.equal(f.bag.getAmount(TOKKUL), 0);
    assert.equal(f.bag.getAmount(CAPE), Number(change !== "cape"));
    if (change === "shutdown") await menu(f);
  });
}

for (const change of ["block", "force", "none"]) for (const redraw of [false, true]) {
  test("offer interruption=" + change + ", redraw=" + redraw, async t => {
    const f = fixture(t), p = f.player, sender = p.getPacketSender();
    await offer(f);
    if (change === "block") p.getMovementQueue().setBlockMovement(true).setBlockMovement(false);
    if (change === "force") {
      p.setForceMovement(new h.core.ForceMovement(p.getLocation().clone(), new h.core.Location(0, 2), 0, 60, 0, 819));
      p.setForceMovement(null);
    }
    if (redraw) {
      sender.forgetClosedSubInterfaces();
      p.getDialogueManager().refreshCurrent();
    }
    await h.dispatch(f, { type: "dialogue_continue", widgetId: (217 << 16) | 5, childIndex: -1 });
    if (h.shown(f)?.title === "Sell your fire cape?") {
      await h.choose(f, SELL);
      await h.choose(f, SALE_CONFIRM);
    }
    assert.equal(f.bag.getAmount(CAPE), Number(change !== "none"));
    assert.equal(f.bag.getAmount(TOKKUL), change === "none" ? 8000 : 0);
  });
}

for (const [group, child] of [[161, 62], [239, 15]]) test("side tab " + group + " leaves a usable offer", async t => {
  const f = fixture(t);
  await offer(f);
  assert.equal(f.bag.getAmount(CAPE), 1);
  await h.dispatch(f, click(group, child));
  assert.equal(h.shown(f)?.text, "I have a fire cape here.");
  await h.continueLine(f);
  assert.equal(h.shown(f)?.title, "Sell your fire cape?");
});

for (const wait of [0, 1]) for (const widget of [false, true, "independent"]) {
  test("stale player reply, widget=" + widget + ", delay=" + wait, async t => {
    const f = fixture(t), p = f.player, c = h.core;
    await offer(f);
    const packet = widget ? click(217, 5) : { type: "dialogue_continue", widgetId: (217 << 16) | 5, childIndex: -1 };
    if (widget === "independent") packet.widgetId = 0;
    await f.connection.dispatch([packet]);
    p.getDialogueManager().startDialogues(new c.DialogueChainBuilder().add(
      new c.PlayerDialogue(0, "Another conversation."), new c.EndDialogue(1)));
    for (let i = 0; i < wait; i++) c.TaskManager.process();
    h.tick(f);
    assert.equal(h.shown(f)?.text, "Another conversation.");
    await h.continueLine(f);
    assert.equal(h.shown(f), null);
  });
}

for (const held of [true, false]) for (const amount of [false, true]) {
  test("covering prompt survives the old talk, held=" + held + ", amount=" + amount, async t => {
    const f = fixture(t), p = f.player, sender = p.getPacketSender(), received = [];
    await offer(f);
    const action = { execute(...args) { received.push(args); } };
    if (amount) {
      p.setEnteredAmountAction(action);
      sender.sendEnterAmountPrompt("How many?");
    } else {
      p.setEnteredSyntaxAction(action);
      sender.sendEnterInputPrompt("Name?");
    }
    if (held) h.tick(f);
    const reply = amount ? { type: "dialogue_amount", amount: 4 } : { type: "dialogue_input", value: "test" };
    await f.connection.dispatch([reply, { type: "dialogue_continue", widgetId: (217 << 16) | 5, childIndex: -1 }]);
    h.ticks(f, 2);
    assert.equal(received.length, 1);
    assert.ok(received[0].includes(amount ? 4 : "test"));
    assert.equal(h.shown(f), null);
    await menu(f);
  });
}

for (const native of [true, false]) test("queued answer cannot select a replacement, native=" + native, async t => {
  const f = fixture(t), p = f.player;
  await menu(f);
  await f.connection.dispatch([answer(1)]);
  let count = 0;
  const select = () => { count++; };
  if (native) p.getDialogueManager().startDialogues(new h.core.DialogueChainBuilder()
    .add(new h.core.OptionDialogue(0, { executeOption: select }, "One", "Two")));
  else h.MultiChatboxPrompt.showPrompt("test", p, "Other?", ["One", select, "Two", select]);
  h.tick(f);
  assert.equal(count, 0);
  await h.dispatch(f, answer(1));
  assert.equal(count, 1);
});

test("Talk-to replaces another box and the right-click exchange offers a working sale", async t => {
  const f = fixture(t), p = f.player;
  p.getDialogueManager().startDialogues(new h.core.DialogueChainBuilder()
    .add(new h.core.PlayerDialogue(0, "Other."), new h.core.EndDialogue(1)));
  await h.talk(f, f.mej);
  h.ticks(f, 4);
  assert.notEqual(h.shown(f)?.text, "Other.");
  p.getPacketSender().sendInterfaceRemoval();
  const index = f.mej.getDefinition().getActions().findIndex(a => /exchange fire cape/i.test(a));
  assert.ok(index >= 0);
  await h.talk(f, f.mej, index + 1);
  assert.equal(h.shown(f)?.text, "I have a fire cape here.");
  await h.continueLine(f);
  await h.choose(f, SELL);
  await h.choose(f, SALE_CONFIRM);
  assert.equal(f.bag.getAmount(TOKKUL), 8000);
});

for (const removed of [false, true]) test("only the second cape was offered, removed=" + removed, async t => {
  const f = fixture(t);
  f.bag.adds(CAPE, 1);
  await offer(f, 1);
  await h.continueLine(f);
  await h.choose(f, SELL);
  if (removed) f.bag.deleteAtSlot(1);
  await f.connection.dispatch([answer(2), answer(2)]);
  h.tick(f);
  assert.equal(f.bag.getItems()[0].getId(), CAPE);
  assert.equal(f.bag.getAmount(CAPE), 1);
  assert.equal(f.bag.getAmount(TOKKUL), removed ? 0 : 8000);
});

/** Answers the offer until its last box: the sale's, or the sacrifice's. `change` happens over the named box. */
async function answerOffer(f, sale, when, change) {
  await offer(f);
  if (when === "line") await change();
  await h.continueLine(f);
  if (when === "menu") await change();
  await h.choose(f, sale ? SELL : BARGAIN);
  if (when === "confirm") await change();
  await h.choose(f, sale ? SALE_CONFIRM : CONFIRM);
}

async function drag(f, from, to) {
  const item = f.bag.getItems()[from];
  await f.connection.dispatch([{ type: "inventory_move", from, to, widgetId: h.core.Inventory.INTERFACE_ID }]);
  h.tick(f);
  assert.equal(f.bag.getItems()[to], item, "moved");
}
const WHIP = 4151;
// Dragging leaves the chat open, so the offer follows the cape itself.
const MOVES = {
  "dragged to an empty slot": [[0, 5]],
  "dragged away and back": [[0, 5], [5, 0]],
  "swapped with another cape": [[0, 1]],
  "another item dropped on its slot": [[2, 0]],
  "dragged away, another cape put in its slot": [[0, 5], [1, 0]],
};
for (const sale of [true, false]) for (const when of ["line", "menu", "confirm"]) for (const [name, drags] of Object.entries(MOVES)) {
  test("sale=" + sale + ", over the " + when + " the offered cape is " + name, async t => {
    const f = fixture(t);
    f.bag.adds(CAPE, 1);
    f.bag.adds(WHIP, 1);
    const kept = f.bag.getItems()[1];
    await answerOffer(f, sale, when, async () => { for (const [from, to] of drags) await drag(f, from, to); });
    assert.equal(f.bag.getAmount(CAPE), 1, "one cape went");
    assert.equal(f.bag.getItems().find(item => item.getId() === CAPE), kept, "the offered one");
    assert.equal(f.bag.getAmount(WHIP), 1);
    assert.equal(f.bag.getAmount(TOKKUL), sale ? 8000 : 0);
  });
}

for (const sale of [true, false]) for (const way of ["dropped", "banked"]) for (const other of [false, true]) {
  test("sale=" + sale + ": the offered cape " + way + " before the answer buys nothing, another cape carried=" + other, async t => {
    const f = fixture(t), p = f.player;
    if (other) f.bag.adds(CAPE, 1);
    await offer(f);
    await h.continueLine(f);
    await h.choose(f, sale ? SELL : BARGAIN);
    if (way === "dropped") await h.dispatch(f, { type: "inventory_action", itemId: CAPE, slot: 0, widgetId: 149 << 16, option: "Drop" });
    else {
      p.getBank(0).adds(CAPE, 1);
      f.bag.deleteAtSlot(0);
    }
    assert.equal(f.bag.getAmount(CAPE), Number(other), "gone from the inventory");
    await f.connection.dispatch([answer(sale ? 2 : 1)]);
    h.ticks(f, 2);
    assert.equal(f.bag.getAmount(CAPE), Number(other));
    assert.equal(f.bag.getAmount(TOKKUL), 0);
    assert.equal(f.bag.getAmount(JAD), 0);
  });
}
