"use strict";

const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
require("./helpers/clean-hook-log.cjs");
const h = require("./quest-capture-harness.cjs");
if (process.platform === "win32") process.env.TSPS_WORLD_ADMIN_SOCKET = "\\\\.\\pipe\\isles-tax-" + process.pid;
const { encodeSound, encodeWidgetSetItem, encodeVarbit, decodeClientPackets } = require("../dist/net/protocol/ClientProtocol");

const SHOP = [2416, 3817, 0];
const CHAT = (162 << 16) | 568;
const answer = () => ({ type: "dialogue_amount", amount: 5000 });
const widget = (groupId, childId) => ({ type: "widget_action", groupId, childId, widgetId: (groupId << 16) | childId,
  buttonNum: 1, slot: 0 });
const next = group => ({ type: "dialogue_continue", widgetId: (group << 16) | (group === 193 ? 0 : 5), childIndex: -1 });

before(async () => {
  h.tick = h.worldTick;
  h.key = "the_fremennik_isles";
  await h.setup([SHOP, [3222, 3218, 0]], { definitions: true });
});
after(h.teardown);

function customer(t, at = [2417, 3817, 0]) {
  const f = h.actor(t, { at, stage: 11, items: [h.core.ItemIdentifiers.EMPTY_TAX_BAG] });
  f.keepa = h.spawn(f, h.core.NpcIdentifiers.KEEPA_KETTILON, SHOP);
  f.keepa.setScriptedMovement(true);
  f.sender = f.player.getPacketSender();
  f.mount = () => f.sender.getSubInterfaceAt(CHAT);
  return f;
}

async function ask(f) {
  await h.talk(f, f.keepa);
  for (let i = 0; i < 10 && h.shown(f); i++) await h.continueLine(f);
  assert.ok(f.player.getEnteredAmountAction(), JSON.stringify(f.said.slice(-3)));
  assert.equal(f.sender.getChatboxGroupId(), -1);
  return f.player.getEnteredAmountAction();
}

async function pay(f) {
  await h.dispatch(f, answer());
  for (let i = 0; i < 6 && h.shown(f)?.who !== "menu"; i++) await h.continueLine(f);
  await h.choose(f, "But rules are rules. Pay up!");
  assert.match(h.shown(f).text, /Pay up!/);
}

test("Keepa stays busy through the count prompt, menu and receipt, including the walk to the shop", async t => {
  const f = customer(t, [2414, 3816, 0]);
  const wire = t.mock.method(f.player.getSession(), "sendClientPacket");
  const count = packet => wire.mock.calls.filter(call => packet.equals(call.arguments[0])).length;
  await ask(f);
  assert.equal(f.sender.getVarbit(12393), 1);
  await pay(f);
  assert.equal(f.sender.getVarbit(12393), 1);
  assert.equal(count(encodeSound(3406, { loops: 1, delay: 0 })), 0);
  await h.continueLine(f);
  assert.equal(f.mount().groupId, 193);
  assert.equal(count(encodeWidgetSetItem((193 << 16) | 1, 10832, 400)), 1);
  assert.equal(count(encodeSound(3406, { loops: 1, delay: 0 })), 1);
  assert.equal(count(encodeVarbit(3312, 5)), 1);
  assert.equal(f.sender.getVarbit(12393), 1);
  await h.continueLine(f);
  assert.equal(f.sender.getVarbit(12393), 0);
  assert.equal(f.sender.getChatboxGroupId(), -1);
});

test("a queued tax answer and a different amount prompt cannot answer one another", async t => {
  const f = customer(t);
  await ask(f);
  await f.connection.dispatch([answer()]);
  let value;
  const foreign = { execute: n => { value = n; } };
  f.player.setEnteredAmountAction(foreign);
  f.sender.sendEnterAmountPrompt("Quantity");
  f.connection.processTurnPackets();
  assert.equal(value, undefined);
  assert.ok(f.player.getEnteredAmountAction() === foreign);
  await h.dispatch(f, answer());
  assert.equal(value, 5000);

  f.player.setEnteredAmountAction(foreign);
  await f.connection.dispatch([answer()]);
  f.sender.abortInputPrompt();
  // Open the replacement before processing the queued answer.
  const npc = f.keepa;
  h.PM.emitNpcInteraction({ player: f.player, npc, npcId: npc.getId(), definition: npc.getCurrentDefinition(f.player), clickType: 1, handled: false });
  for (let n = 0; n < 10 && h.shown(f); n++) f.player.getDialogueManager().advance();
  const action = f.player.getEnteredAmountAction();
  assert.ok(action);
  f.connection.processTurnPackets();
  assert.ok(f.player.getEnteredAmountAction() === action);
  await pay(f);
});

test("changing the offered bag after the menu cancels the payment even with a second bag", async t => {
  const f = customer(t);
  await ask(f);
  await pay(f);
  const inv = f.player.getInventory();
  inv.setItem(0, new h.core.Item(h.core.ItemIdentifiers.EMPTY_TAX_BAG, 1));
  await h.continueLine(f);
  assert.equal(f.sender.getVarbit(3312), 0);
  assert.equal(inv.getAmount(h.core.ItemIdentifiers.EMPTY_TAX_BAG), 1);
  assert.equal(f.sender.getChatboxGroupId(), -1);
  await ask(f);
});

for (const phase of ["opening", "amount", "answer", "receipt"]) {
  test("a called-off shutdown releases " + phase + " without clearing a newer busy write", async t => {
    const f = customer(t);
    if (phase === "opening") await h.talk(f, f.keepa);
    else await ask(f);
    if (phase === "answer") await h.dispatch(f, answer());
    if (phase === "receipt") {
      await pay(f);
      await h.continueLine(f);
    }
    const old = f.player.getEnteredAmountAction();
    f.sender.sendVarbit(12393, 1);
    h.PM.emitServerShutdown({});
    old?.execute(5000);
    assert.equal(f.sender.getChatboxGroupId(), -1);
    assert.ok(!f.player.getEnteredAmountAction());
    assert.equal(f.sender.getVarbit(12393), 1);
    assert.equal(f.sender.getVarbit(3312), phase === "receipt" ? 5 : 0);
    f.sender.sendVarbit(12393, 0);
    if (phase !== "receipt") await ask(f);
  });
}

function interruptions() {
  const { Location, TeleportHandler, TeleportType, ForceMovement } = h.core;
  const away = new Location(3222, 3218, 0);
  return [
    p => p.setLocation(new Location(2417, 3816, 0)),
    p => p.moveTo(p.getLocation().clone()),
    p => { p.setHitpoints(0); p.appendDeath(); },
    p => TeleportHandler.teleport(p, away, TeleportType.NORMAL, false),
    p => TeleportHandler.teleport(p, away, TeleportType.TELE_TAB, false),
    p => { p.setForceMovement(new ForceMovement(p.getLocation(), new Location(1, 0, 0), 0, 30, 0, -1)); p.setForceMovement(null); },
    p => { p.getMovementQueue().setBlockMovement(true); p.getMovementQueue().setBlockMovement(false); },
    p => p.setRemovingNow(),
    p => h.PM.emitPlayerLogout({ player: p, username: p.getUsername() }),
  ];
}

for (const [index, exit] of ["a step", "a same-tile move", "death", "spell", "tablet", "forced movement",
  "a movement block", "world exit", "logout"].entries()) {
  test("a tax answer cannot resume after " + exit, async t => {
    const interrupt = interruptions()[index];
    const f = customer(t), action = await ask(f);
    interrupt(f.player);
    action.execute(5000);
    assert.ok(!f.player.getEnteredAmountAction(), String(interrupt));
    assert.equal(f.sender.getChatboxGroupId(), -1, String(interrupt));
    assert.equal(f.sender.getVarbit(3312), 0);
  });
}

for (const type of ["dialogue_continue", "widget_action"]) {
  test(type + " queued on an old page cannot close another owner's same-group box", async t => {
    for (const group of [217, 231, 193]) {
      const f = customer(t);
      if (group === 193) {
        await ask(f);
        await pay(f);
        await h.continueLine(f);
      } else {
        await h.talk(f, f.keepa);
        if (group === 231) await h.continueLine(f);
      }
      assert.equal(f.mount().groupId, group);
      await f.connection.dispatch([type === "dialogue_continue" ? next(group) : widget(group, group === 193 ? 0 : 5)]);
      const owner = {};
      f.sender.withChatboxOwner(owner, () => f.sender.sendChatboxInterface(group));
      const mounted = f.mount();
      h.tick(f);
      assert.ok(f.mount() === mounted);
      assert.ok(f.sender.getChatboxOwner() === owner);
    }
  });
}

test("Inventory with an occupied slot and Music leave the line usable, an answered text prompt retires it", async t => {
  const f = customer(t);
  await h.talk(f, f.keepa);
  const mounted = f.mount();
  assert.ok(f.player.getInventory().isSlotOccupied(0));
  await h.dispatch(f, widget(161, 62));
  await h.dispatch(f, widget(239, 15));
  assert.ok(f.mount() === mounted);
  await h.continueLine(f);
  assert.equal(f.mount().groupId, 231);
  let text;
  f.player.setEnteredSyntaxAction({ execute: value => { text = value; } });
  f.sender.sendEnterInputPrompt("Name");
  await f.connection.dispatch([{ type: "dialogue_input", value: "ok" }, next(231)]);
  f.connection.processTurnPackets();
  assert.equal(text, "ok");
  assert.equal(f.sender.getChatboxGroupId(), -1);
  await ask(f);
});

test("a player walking away cannot spend another player's prompt or answer their own later", async t => {
  const a = customer(t), b = customer(t);
  const old = await ask(a);
  await ask(b);
  await h.dispatch(a, { type: "move", worldX: 2417, worldY: 3816, modifierFlags: 0 });
  old.execute(5000);
  assert.equal(a.sender.getChatboxGroupId(), -1);
  assert.ok(!a.player.getEnteredAmountAction());
  await pay(b);
  await h.continueLine(b);
  assert.equal(b.sender.getVarbit(3312), 5);
  assert.equal(a.sender.getVarbit(3312), 0);
});

test("a native menu takes over from the tax menu and accepts its own answer", async t => {
  const f = customer(t);
  await ask(f);
  await h.dispatch(f, answer());
  for (let i = 0; i < 6 && h.shown(f)?.who !== "menu"; i++) await h.continueLine(f);
  assert.equal(h.shown(f).who, "menu");
  const reply = () => ({ type: "dialogue_continue", widgetId: (219 << 16) | 1, childIndex: 1 });
  await f.connection.dispatch([reply()]);
  const { OptionDialogue } = require("../dist/game/model/dialogues/entries/impl/OptionDialogue");
  let picked = 0;
  f.player.getDialogueManager().startDialogues(new h.core.DialogueChainBuilder()
    .add(new OptionDialogue(0, { executeOption: () => picked++ }, "One", "Two")));
  h.tick(f);
  assert.equal(picked, 0);
  await h.dispatch(f, reply());
  assert.equal(picked, 1);
});

for (const [name, packet] of [["Escape", { type: "interface_close" }],
  ["an emote", widget(216, 2)], ["the run orb", { type: "varp_transmit", varpId: 173, value: 1 }]]) {
  test(name + " retires a tax prompt and a new attempt still works", async t => {
    const f = customer(t), action = await ask(f);
    await h.dispatch(f, packet);
    action.execute(5000);
    assert.ok(!f.player.getEnteredAmountAction());
    assert.equal(f.sender.getChatboxGroupId(), -1);
    assert.equal(f.sender.getVarbit(3312), 0);
    await ask(f);
  });
}

/** The welcome screen is up, as it is after a login. Its Play button rebuilds the chat pane. */
async function welcomed(f) {
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername(), isNewAccount: false });
  await new Promise(resolve => setImmediate(resolve));
  return f;
}
const PLAY = () => widget(378, 72);
const menuReply = type => type === "dialogue_continue" ? { type, widgetId: (219 << 16) | 1, childIndex: 1 }
  : { ...widget(219, 1), slot: 1 };

async function merchantReceipt(t) {
  const f = await welcomed(customer(t));
  await ask(f);
  await pay(f);
  await h.continueLine(f);
  return f;
}

async function fullPackBox(t) {
  const f = await welcomed(h.actor(t, { at: [2417, 3817, 0], stage: 11, items: Array(28).fill(h.core.ItemIdentifiers.LOGS) }));
  const king = h.spawn(f, h.core.NpcIdentifiers.KING_GJUKI_SORVOTT_IV, SHOP);
  king.setScriptedMovement(true);
  f.sender = f.player.getPacketSender();
  f.mount = () => f.sender.getSubInterfaceAt(CHAT);
  await h.talk(f, king);
  h.tick(f);
  return f;
}

for (const [name, open] of [["the tax receipt", merchantReceipt], ["the King's full-pack box", fullPackBox]]) {
  for (const [behind, stale] of [["nothing", []], ["a Continue", [next(193)]], ["a click on the box", [widget(193, 0)]]]) {
    test(name + " stays up through Play with " + behind + " queued behind it, and a fresh Continue closes it", async t => {
      const f = await open(t);
      const mounted = f.mount(), owner = f.sender.getChatboxOwner(), task = f.sender.getVarbit(3312);
      assert.equal(mounted.groupId, 193);
      assert.equal(f.sender.getVarbit(12393), 1);
      const from = f.calls.length, said = f.messages.length;
      await f.connection.dispatch([PLAY(), ...stale]);
      f.connection.processTurnPackets();
      h.tick(f);
      const redrawn = f.mount();
      assert.equal(redrawn?.groupId, 193);
      assert.ok(redrawn !== mounted, "Play sent the box again");
      assert.ok(f.sender.getChatboxOwner() === owner);
      assert.equal(f.player.getDialogueManager().isActive(), true);
      assert.equal(f.sender.getVarbit(12393), 1);
      assert.equal(f.sender.getVarbit(3312), task);
      assert.equal(f.calls.slice(from).filter(c => c.name === "sendSoundEffect" && c.args[0] === 3406).length, 0);
      assert.ok(!f.messages.slice(said).some(m => /tax bag/.test(m.text)));
      await h.continueLine(f);
      assert.equal(f.mount(), undefined);
      assert.equal(f.sender.getChatboxGroupId(), -1);
      assert.equal(f.sender.getVarbit(12393), 0);
    });
  }
}

for (const [name, open] of [["a line", async t => { const f = await welcomed(customer(t)); await h.talk(f, f.keepa); return f; }], ["the receipt", merchantReceipt]]) {
  test("redrawing " + name + " does not forget a prompt that was opened over it", async t => {
    const f = await open(t);
    let value;
    f.player.setEnteredAmountAction({ execute: n => { value = n; } });
    f.sender.sendEnterAmountPrompt("Quantity");
    await f.connection.dispatch([answer(), PLAY()]);
    f.connection.processTurnPackets();
    assert.equal(value, 5000);
    assert.equal(f.mount(), undefined);
    assert.equal(f.player.getDialogueManager().isActive(), false);
    h.tick(f);
    assert.equal(f.sender.getVarbit(12393), 0);
  });
}

test("Play ends an unanswered amount: neither a queued nor a kept answer counts, and asking again works", async t => {
  for (const stale of [[], [answer()]]) {
    const f = await welcomed(customer(t)), old = await ask(f);
    await f.connection.dispatch([PLAY(), ...stale]);
    f.connection.processTurnPackets();
    h.tick(f);
    old.execute(5000);
    assert.ok(!f.player.getEnteredAmountAction());
    assert.equal(f.sender.getChatboxGroupId(), -1);
    assert.equal(f.sender.getVarbit(12393), 0);
    assert.ok(await ask(f) !== old);
    await pay(f);
    await h.continueLine(f);
    assert.equal(f.sender.getVarbit(3312), 5);
  }
});

for (const type of ["dialogue_continue", "widget_action"]) {
  test("Play ends an unanswered tax menu: a " + type + " queued behind it picks nothing, and asking again works", async t => {
    const f = await welcomed(customer(t));
    const menu = async () => {
      await ask(f);
      await h.dispatch(f, answer());
      for (let i = 0; i < 6 && h.shown(f)?.who !== "menu"; i++) await h.continueLine(f);
      assert.equal(h.shown(f).who, "menu");
    };
    await menu();
    await f.connection.dispatch([PLAY(), menuReply(type)]);
    f.connection.processTurnPackets();
    assert.equal(f.sender.getChatboxGroupId(), -1);
    assert.equal(f.mount(), undefined);
    assert.equal(h.shown(f), null);
    h.tick(f);
    assert.equal(f.sender.getVarbit(12393), 0);
    await menu();
    await h.dispatch(f, menuReply("dialogue_continue"));
    assert.match(h.shown(f).text, /Pay up!/);
  });
}

test("Play leaves another feature's amount prompt and menu alone", async t => {
  const f = await welcomed(customer(t));
  await ask(f);
  let value;
  const foreign = { execute: n => { value = n; } };
  f.player.setEnteredAmountAction(foreign);
  f.sender.sendEnterAmountPrompt("Quantity");
  await f.connection.dispatch([PLAY(), answer()]);
  f.connection.processTurnPackets();
  assert.equal(value, 5000);

  const g = await welcomed(customer(t));
  await ask(g);
  let picked = 0;
  h.core.MultiChatboxPrompt.showPrompt("test", g.player, "Which?", ["One", () => picked++, "Two", () => {}]);
  const mounted = g.mount();
  await h.dispatch(g, PLAY());
  assert.ok(g.mount() === mounted);
  await h.dispatch(g, menuReply("dialogue_continue"));
  assert.equal(picked, 1);
});

test("a line sent again by Play takes a fresh Continue", async t => {
  const f = await welcomed(customer(t));
  await h.talk(f, f.keepa);
  await f.connection.dispatch([PLAY(), next(217)]);
  h.tick(f);
  assert.equal(f.mount().groupId, 217);
  await ask(f);
});

const click = hex => f => f.connection.dispatch(decodeClientPackets(Buffer.from(hex, "hex")));
// The client's own clicks: 116:32, 387:1, 387:5, 387:3 and the XP drops orb's Setup option.
const WINDOWS = [["All Settings", click("1700740020ffffffff"), 134], ["equipment stats", click("1701830001ffffffff"), 84],
  ["items kept on death", click("1701830005ffffffff"), 4], ["the price checker", click("1701830003ffffffff"), 464],
  ["XP drops setup", click("1900a00006ffffffff"), 137], ["a bank", f => f.player.getBank(0).open(), 12]];

for (const [name, show, group] of WINDOWS) {
  test(name + " opened at any point of the talk leaves it usable, and closing it ends the talk", async t => {
    const at = (f, phase) => f.player.getEnteredAmountAction() ? phase === "amount" : h.shown(f)?.who === "menu" ? phase === "menu"
      : f.mount()?.groupId === 193 ? phase === "receipt" : phase === "line";
    const step = f => f.player.getEnteredAmountAction() ? h.dispatch(f, answer())
      : h.shown(f)?.who === "menu" ? h.choose(f, "But rules are rules. Pay up!") : h.continueLine(f);
    const open = async phase => {
      const f = customer(t);
      await h.talk(f, f.keepa);
      for (let i = 0; i < 20 && !at(f, phase); i++) await step(f);
      assert.ok(at(f, phase), phase);
      await show(f);
      h.tick(f);
      assert.equal(f.player.getInterfaceId(), group, phase);
      assert.ok(at(f, phase), phase + " is still up");
      return f;
    };
    for (const phase of ["line", "amount", "menu", "receipt"]) {
      const f = await open(phase);
      for (let i = 0; i < 20 && (h.shown(f) || f.player.getEnteredAmountAction()); i++) await step(f);
      assert.equal(f.sender.getVarbit(3312), 5, phase);
      assert.equal(f.sender.getChatboxGroupId(), -1);
      assert.equal(f.player.getInterfaceId(), group, phase + ": the talk closes only its own box");
      await h.dispatch(f, { type: "interface_close" });
      assert.equal(f.sender.getVarbit(12393), 0, phase);

      const g = await open(phase), action = g.player.getEnteredAmountAction();
      await h.dispatch(g, { type: "interface_close" });
      h.tick(g);
      action?.execute(5000);
      assert.equal(g.sender.getChatboxGroupId(), -1, phase);
      assert.ok(!g.player.getEnteredAmountAction());
      assert.equal(g.sender.getVarbit(12393), 0, phase);
      assert.equal(g.sender.getVarbit(3312), phase === "receipt" ? 5 : 0);
    }
  });
}
