// From server after yarn build: node --test tests/bank-pin-interruptions.test.cjs
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const CHAT = (162 << 16) | 568, MAIN = (161 << 16) | 16, TAB = (161 << 16) | 79;
let Common, Settings, u, initial;
const players = new Set(), spawned = [];
function resources() {
  const { World, TaskManager } = h.core;
  return {
    items: World.getItems().length,
    listeners: [...h.PM.customEventHooks].map(([name, hooks]) => [name, hooks.length]),
    timers: [...TaskManager.activeTasks, ...TaskManager.pendingTasks.toArray()]
      .filter(task => task.isRunning() && players.has(task.key)).length,
    npcs: spawned.filter(npc => npc.isRegistered()).length,
  };
}
before(async () => {
  await h.setup([[3222, 3218]]);
  Common = require("../plugins/interface/bankpin/Common.BankPin");
  Settings = require("../plugins/interface/bankpin/Settings.BankPin");
  u = Common.ids.uids.settings;
  initial = resources();
});
after(() => {
  try { assert.deepEqual(resources(), initial); } finally { h.teardown(); }
});

function actor(t, locked = true) {
  const f = h.actor(t, { at: [3222, 3218, 0], done: [] });
  players.add(f.player);
  f.sender = f.player.getPacketSender();
  if (locked) Common.set(f.player, "hash", Common.hash(f.player, "1739"));
  f.resumed = 0;
  return f;
}
function guard(f, feature = "grand-exchange", delay) {
  const request = { player: f.player, feature, delay, resume: () => f.resumed++ };
  h.PM.emitCustomEvent("bank-pin:guard", request);
  return request;
}
function play({ player, sender }) {
  sender.forgetClosedSubInterfaces();
  player.getDialogueManager().refreshCurrent();
  h.PM.emitCustomEvent("gameframe:ready", { player });
}
const amount = (amount = 1739) => ({ type: "dialogue_amount", amount });
const button = widgetId => ({ type: "widget_action", widgetId, groupId: widgetId >>> 16,
  childId: widgetId & 65535, buttonNum: 1, opId: 1, slot: -1, itemId: -1 });
async function answer(f, packet) {
  await f.connection.dispatch([packet]);
  f.connection.processTurnPackets();
}

test("Tool Leprechaun Exchange opens on the success tick with the recorded keypad and inventory", async t => {
  // rsprox.com 6d317d496ad5423caa69833f97fe1cab, revision 243, normal world 429, t381-386.
  const f = actor(t), { player, sender } = f;
  const order = [];
  for (const [object, name, record] of [
    [sender, "sendClientScript", id => id], [sender, "mountSubInterface", (_, id) => id],
    [sender, "sendInterfaceDisplayState", (uid, hide) => [uid, hide]], [sender, "sendString", text => text],
    [player, "sendMessage", text => text], [sender, "closeSubInterface", target => target],
    [sender, "sendSoundEffect", id => id],
  ]) {
    const original = object[name];
    t.mock.method(object, name, function (...args) {
      order.push(record(...args));
      return original.apply(this, args);
    });
  }
  const npc = h.spawn(f, 0, [3223, 3218, 0]);
  spawned.push(npc);
  require("../plugins/skills/farming/Services.Farming").farmingNpc({ player, npc, clickType: 3,
    definition: { getName: () => "Tool Leprechaun", getActions: () => [null, null, "Exchange"] } });
  assert.deepEqual(order.slice(-6), [2524, 213, 907, [(213 << 16) | 14, false], "Leprechaun Protection",
    "Please enter your PIN using the buttons below."]);
  h.tick(f);
  assert.equal(sender.isBusyModal(), true);
  order.length = 0;
  await answer(f, amount());
  assert.deepEqual(order.filter(value => ["You have correctly entered your PIN.", MAIN, 149, 2274, 125, 126].includes(value)),
    ["You have correctly entered your PIN.", MAIN, 149, 2274, 125, 126]);
  assert.equal(player.getInterfaceId(), 125);
  sender.sendInterfaceRemoval();
});

test("Exit restores inventory but leaves a replacement tab alone", async t => {
  const f = actor(t);
  guard(f, "tool-leprechaun");
  await answer(f, amount(12345));
  assert.equal(f.sender.getSubInterfaceAt(TAB)?.groupId, 149);
  guard(f, "tool-leprechaun");
  const replacement = f.sender.mountSubInterface(TAB, 593, 1);
  f.sender.sendInterfaceRemoval();
  h.tick(f);
  assert.equal(f.sender.getSubInterfaceAt(TAB), replacement);
  assert.equal(f.sender.isBusyModal(), false);
  assert.equal(f.resumed, 0);
});

for (const redraw of [false, true]) test(`queued keypad answer cannot transfer across ${redraw ? "Play" : "replacement"}`, async t => {
  const f = actor(t);
  guard(f);
  const old = f.player.getEnteredAmountAction();
  await f.connection.dispatch([amount()]);
  if (redraw) play(f);
  else guard(f, "bond");
  f.connection.processTurnPackets();
  old.execute(1739);
  assert.equal(Common.isUnlocked(f.player), false);
  assert.equal(f.player.getInterfaceId(), 213);
  await answer(f, amount());
  h.tick(f);
  assert.equal(f.resumed, 1);
});

test("a queued keypad answer cannot feed another amount prompt", async t => {
  const f = actor(t);
  guard(f);
  await f.connection.dispatch([amount()]);
  f.sender.sendInterfaceRemoval();
  const received = [];
  const next = { execute: value => received.push(value) };
  f.player.setEnteredAmountAction(next);
  f.connection.processTurnPackets();
  assert.deepEqual(received, []);
  assert.equal(f.player.getEnteredAmountAction(), next);
});

test("a settings question hides all ordinary buttons", async t => {
  const f = actor(t, false);
  Settings.show(f.player);
  await answer(f, button(u.setPin));
  await answer(f, button(u.noPinDelay));
  assert.equal(Common.delayDays(f.player), 3);
  await answer(f, button(u.yes));
  assert.equal(f.player.getInterfaceId(), 213);
});

for (const redraw of [false, true]) test(`queued Yes expires on settings ${redraw ? "Play" : "reopen"}`, async t => {
  const f = actor(t, false);
  Settings.show(f.player);
  await answer(f, button(u.setPin));
  await f.connection.dispatch([button(u.yes)]);
  if (redraw) play(f);
  else {
    Settings.show(f.player);
    Settings.onClick({ player: f.player, groupId: 14, childId: u.setPin & 65535 });
  }
  f.connection.processTurnPackets();
  assert.equal(f.player.getInterfaceId(), 14);
  await answer(f, button(u.yes));
  assert.equal(f.player.getInterfaceId(), 213);
});

for (const type of ["dialogue_continue", "widget_action"]) test(`${type} from a wrong-entry box cannot advance its replacement`, async t => {
  const f = actor(t);
  guard(f);
  await answer(f, amount(9988));
  const before = f.sender.getSubInterfaceAt(CHAT);
  play(f);
  const clickedMount = f.sender.getSubInterfaceAt(CHAT);
  assert.notEqual(clickedMount, before);
  h.core.StatementDialogue.send(f.player, "Another message");
  const widgetId = (229 << 16) | 4;
  const packet = type === "widget_action" ? { type, groupId: 229, childId: 4 } : { type, widgetId };
  const input = { player: f.player, packet, clickedMount, handled: false };
  h.PM.emitCustomEvent("player:input", input);
  assert.equal(input.handled, true);
  assert.notEqual(f.sender.getSubInterfaceAt(CHAT), clickedMount);
  const options = { ...input, handled: false, packet: { type, groupId: 219, widgetId: 219 << 16 } };
  h.PM.emitCustomEvent("player:input", options);
  assert.equal(options.handled, false);
});

for (const [name, interrupt] of Object.entries({
  logout: f => Settings.logout(f),
  death: f => f.t.mock.method(f.player, "isDyingReturn", () => true),
  leaving: f => f.t.mock.method(f.player, "isLeavingWorld", () => true),
  teleport: f => { f.player.setTeleporting(true); f.player.setTeleporting(false); },
  dialogue: f => h.core.StatementDialogue.send(f.player, "Another message"),
  replaced: f => { f.sender.sendInterface(77); f.sender.sendInterfaceRemoval(); },
  guard: f => guard(f, "bond"),
  close: f => h.PM.emitCustomEvent("player:input", { player: f.player, packet: { type: "interface_close" } }),
})) test(`a delayed guard expires on ${name}`, async t => {
  const f = actor(t);
  guard(f, "grand-exchange", 2);
  await answer(f, amount());
  assert.equal(Common.isUnlocked(f.player), true);
  interrupt(f);
  h.tick(f); h.tick(f); h.tick(f);
  assert.equal(f.resumed, 0);
});

test("an interrupted bank does not replace a dialogue", async t => {
  const f = actor(t);
  f.player.getBank(0).open();
  await answer(f, amount());
  h.core.StatementDialogue.send(f.player, "Another message");
  const mount = f.sender.getSubInterfaceAt(CHAT);
  h.tick(f);
  assert.equal(f.sender.getSubInterfaceAt(CHAT), mount);
  assert.notEqual(f.player.getInterfaceId(), 12);
});

test("the second setup keypad cannot replace a newer interface", async t => {
  const f = actor(t, false);
  Settings.setup({ player: f.player });
  await answer(f, amount());
  f.sender.sendInterface(77);
  const next = f.sender.getSubInterfaceAt(MAIN);
  h.tick(f);
  assert.equal(f.sender.getSubInterfaceAt(MAIN), next);
});

test("logout retires the keypad before a retained action can unlock it", t => {
  const f = actor(t);
  guard(f);
  const action = f.player.getEnteredAmountAction();
  Settings.logout(f);
  action.execute(1739);
  assert.equal(Common.isUnlocked(f.player), false);
});

test("a teleport between settings draw and answer invalidates the question", async t => {
  const f = actor(t, false);
  Settings.show(f.player);
  await answer(f, button(u.setPin));
  f.player.setTeleporting(true);
  f.player.setTeleporting(false);
  await answer(f, button(u.yes));
  assert.notEqual(f.player.getInterfaceId(), 213);
});

test("an amount queued with no prompt cannot unlock a later keypad", async t => {
  const f = actor(t);
  await f.connection.dispatch([amount()]);
  guard(f);
  f.connection.processTurnPackets();
  assert.equal(Common.isUnlocked(f.player), false);
  assert.equal(f.player.getInterfaceId(), 213);
});

test("a replacement opened while the keypad closes owns the next action", async t => {
  const f = actor(t);
  guard(f, "grand-exchange", 0);
  const remove = f.sender.sendInterfaceRemoval.bind(f.sender);
  t.mock.method(f.sender, "sendInterfaceRemoval", () => {
    remove();
    h.core.StatementDialogue.send(f.player, "Another message");
    return f.sender;
  });
  await answer(f, amount());
  assert.equal(f.resumed, 0);
  assert.equal(f.sender.getChatboxGroupId(), 229);
});

test("a delayed guard cannot run after the session is locked again", async t => {
  const f = actor(t);
  guard(f);
  await answer(f, amount());
  Common.lock(f.player);
  h.tick(f);
  assert.equal(f.resumed, 0);
});

test("a pending-PIN Yes cannot open the Exchange over a new dialogue", async t => {
  const f = actor(t, false);
  Common.set(f.player, "pendingHash", Common.hash(f.player, "1739"));
  Common.set(f.player, "pendingAt", Common.now() + Common.MS_PER_DAY);
  guard(f);
  const remove = f.sender.sendInterfaceRemoval.bind(f.sender);
  t.mock.method(f.sender, "sendInterfaceRemoval", () => {
    remove();
    h.core.StatementDialogue.send(f.player, "Another message");
    return f.sender;
  });
  await answer(f, button(u.yes));
  assert.equal(f.resumed, 0);
  assert.equal(f.sender.getChatboxGroupId(), 229);
});

test("a countdown redrawn by Play stops when another modal opens", async t => {
  const f = actor(t);
  Common.set(f.player, "failures", 1);
  guard(f);
  await answer(f, amount(9988));
  const old = f.sender.getSubInterfaceAt(CHAT);
  play(f);
  const drawn = f.sender.getSubInterfaceAt(CHAT);
  assert.notEqual(drawn, old);
  f.sender.sendInterface(77);
  h.tick(f); h.tick(f);
  assert.equal(f.sender.getSubInterfaceAt(CHAT), drawn);
  assert.equal(f.player.getInterfaceId(), 77);
});

for (const reason of ["replacement", "interrupt", "teleport", "logout"]) test(`setup cancels once between keypads on ${reason}`, async t => {
  const f = actor(t, false), { player, sender } = f;
  let done = 0, cancelled = 0;
  Settings.setup({ player, done: () => done++, cancelled: () => cancelled++ });
  await answer(f, amount());
  if (reason === "replacement") sender.sendInterface(77);
  if (reason === "interrupt") h.PM.emitCustomEvent("player:input", { player, packet: { type: "interaction_stop" } });
  if (reason === "teleport") { player.setTeleporting(true); player.setTeleporting(false); }
  if (reason === "logout") Settings.logout(f);
  const mount = sender.getSubInterfaceAt(MAIN);
  h.tick(f); h.tick(f); h.tick(f);
  assert.deepEqual([done, cancelled], [0, 1]);
  assert.equal(sender.getSubInterfaceAt(MAIN), mount);
  if (reason === "replacement") assert.equal(player.getInterfaceId(), 77);
  assert.equal(Common.hasPin(player), false);
});

for (const group of [77, 229]) test(`settings close hook keeps replacement ${group} instead of opening the keypad`, async t => {
  const f = actor(t, false), { player, sender } = f;
  Settings.show(player);
  await answer(f, button(u.setPin));
  const emit = h.PM.emitCustomEvent;
  let replacement;
  t.mock.method(h.PM, "emitCustomEvent", function (name, event) {
    const result = emit.apply(this, arguments);
    if (name === "interface:closed" && event.player === player && event.interfaceId === 14) {
      if (group === 77) sender.sendInterface(77);
      else h.core.StatementDialogue.send(player, "replacement");
      replacement = sender.getSubInterfaceAt(group === 77 ? MAIN : CHAT);
    }
    return result;
  });
  await answer(f, button(u.yes));
  assert.equal(replacement?.groupId, group);
  assert.equal(sender.getSubInterfaceAt(group === 77 ? MAIN : CHAT), replacement);
  assert.notEqual(player.getInterfaceId(), 213);
});

test("a retained keypad action yields to a different live amount action", t => {
  const f = actor(t), { player } = f;
  guard(f, "tool-leprechaun");
  const retained = player.getEnteredAmountAction(), next = { execute() {} };
  player.setEnteredAmountAction(next);
  retained.execute(1739);
  assert.equal(Common.isUnlocked(player), false);
  assert.equal(f.resumed, 0);
  assert.equal(player.getEnteredAmountAction(), next);
  player.setEnteredAmountAction(null);
  retained.execute(1739);
  assert.equal(f.resumed, 1);
});

test("expiry repaints the pending layer before Delete PIN becomes available", async t => {
  const f = actor(t), { player, sender } = f;
  Common.set(player, "pendingHash", Common.hash(player, "9284"));
  Common.set(player, "pendingAt", Common.now() + Common.MS_PER_DAY);
  Settings.show(player);
  const pending = sender.getSubInterfaceAt(MAIN);
  Common.set(player, "pendingAt", Common.now() - 1);
  await answer(f, button(u.deletePin));
  assert.equal(player.getInterfaceId(), 14);
  assert.notEqual(sender.getSubInterfaceAt(MAIN), pending);
  assert.equal(Common.pendingPin(player), false);
  await answer(f, button(u.deletePin));
  assert.equal(player.getInterfaceId(), 213);
});
