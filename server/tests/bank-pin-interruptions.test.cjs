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

for (const late of [0, 1, 3]) test(`a guarded feature goes on once, on the PIN's own tick, for a PIN typed ${late} ticks after the keypad`, async t => {
  const f = actor(t);
  guard(f, "stash");
  for (let i = 0; i < late; i++) h.tick(f);
  assert.equal(f.sender.isBusyModal(), late > 0, "busy rises a tick after the keypad");
  await answer(f, amount());
  assert.equal(f.resumed, 1);
  assert.equal(f.player.getInterfaceId(), -1, "the keypad has closed");
  assert.equal(f.sender.isBusyModal(), false);
  h.ticks(f, 3);
  assert.equal(f.resumed, 1);
});

// The keypad opens, raises busy a tick later and closes, and each moves a count. A feature that compares those counts after the PIN
// opens nothing for a player who takes a tick to type, while a test that answers at once passes. Each has this test in its own suite.
test("every guarded feature that compares window counts is tried with a PIN that takes three ticks to type", () => {
  const fs = require("node:fs"), path = require("node:path");
  const plugins = path.resolve(__dirname, "../plugins"), suites = {
    "GiantsFoundry": "giants-foundry-shop", "ImpetuousImpulses": "impetuous-impulses-storage", "BlastFurnace": "blast-furnace-prompts",
  };
  const comparing = fs.readdirSync(plugins, { recursive: true }).filter(file => file.endsWith(".js") && !file.includes("bankpin"))
    .filter(file => {
      const source = fs.readFileSync(path.join(plugins, file), "utf8");
      return source.includes('"bank-pin:guard"') && /getBusyWrites|getInterfaceOpens|getInterruptibleInterfaceOpens/.test(source);
    }).map(file => path.basename(file).split(".")[1]);
  for (const feature of comparing) {
    assert.ok(suites[feature], `${feature}: add its suite here, with a PIN that takes three ticks to type`);
    assert.match(fs.readFileSync(path.join(__dirname, `${suites[feature]}.test.cjs`), "utf8"), /PIN that takes three ticks to type/, feature);
  }
  assert.deepEqual(comparing.sort(), Object.keys(suites).sort());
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

test("two clicks on the delay button in one tick change it twice", async t => {
  const f = actor(t, false);
  Settings.show(f.player);
  await f.connection.dispatch([button(u.noPinDelay)]);
  await f.connection.dispatch([button(u.noPinDelay)]);
  f.connection.processTurnPackets();
  assert.equal(Common.delayDays(f.player), 3);
  await answer(f, button(u.noPinDelay));
  assert.equal(Common.delayDays(f.player), 7);
});

test("a click queued before Play or a reopening does not reach the new settings", async t => {
  for (const again of [play, f => Settings.show(f.player)]) {
    const f = actor(t, false);
    Settings.show(f.player);
    await f.connection.dispatch([button(u.noPinDelay)]);
    again(f);
    f.connection.processTurnPackets();
    assert.equal(Common.delayDays(f.player), 3);
  }
});

test("the settings answer an unwatched bot, whose window has no mount", async t => {
  const f = actor(t, false);
  t.mock.method(f.player, "isUnwatchedBot", () => true);
  Settings.show(f.player);
  assert.equal(f.sender.getSubInterfaceAt(MAIN), undefined);
  await answer(f, button(u.noPinDelay));
  assert.equal(Common.delayDays(f.player), 7);
  await answer(f, button(u.setPin));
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
})) test(`a delayed guard expires on ${name}`, async t => {
  const f = actor(t);
  guard(f, "grand-exchange", 2);
  await answer(f, amount());
  assert.equal(Common.isUnlocked(f.player), true);
  interrupt(f);
  h.tick(f); h.tick(f); h.tick(f);
  assert.equal(f.resumed, 0);
});

for (const [name, act] of Object.entries({
  dialogue: f => h.core.StatementDialogue.send(f.player, "Another message"),
  window: f => f.sender.sendInterface(77),
  guard: f => guard(f, "bond"),
})) test(`a delayed guard and a second setup keypad go on after another ${name}`, async t => {
  const f = actor(t);
  guard(f, "grand-exchange", 1);
  await answer(f, amount());
  await act(f);
  h.worldTick(f);
  assert.equal(f.resumed, 1);

  const setup = actor(t, false), results = [];
  Settings.setup({ player: setup.player, done: () => results.push("done"), cancelled: () => results.push("cancelled") });
  await answer(setup, amount());
  await act(setup);
  h.tick(setup);
  assert.equal(setup.player.getInterfaceId(), 213);
  await answer(setup, amount());
  assert.deepEqual(results, ["done"]);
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
  guard(f, "grand-exchange", 1);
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

for (const reason of ["teleport", "logout"]) test(`setup cancels once between keypads on ${reason}`, async t => {
  const f = actor(t, false), { player, sender } = f;
  let done = 0, cancelled = 0;
  Settings.setup({ player, done: () => done++, cancelled: () => cancelled++ });
  await answer(f, amount());
  if (reason === "teleport") { player.setTeleporting(true); player.setTeleporting(false); }
  if (reason === "logout") Settings.logout(f);
  const mount = sender.getSubInterfaceAt(MAIN);
  h.tick(f); h.tick(f); h.tick(f);
  assert.deepEqual([done, cancelled], [0, 1]);
  assert.equal(sender.getSubInterfaceAt(MAIN), mount);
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

// Real client bytes: what upstream lets a player do around the PIN still leads where it was asked to go.
const decode = (...bytes) => require("../dist/net/protocol/ClientProtocol").decodeClientPackets(Buffer.from(bytes));
const int = n => [n >>> 24, n >>> 16 & 255, n >>> 8 & 255, n & 255];
const OP1 = 23, OP2 = 25, COUNT = 192, CONTINUE = 252;
const click = (uid, op = OP1) => decode(op, ...int(uid), 255, 255, 255, 255);
const pin = n => decode(COUNT, ...int(n));
const named = name => h.core.CacheDefinitions.getComponentId(name);
async function turn(f, packets = []) {
  await f.connection.dispatch(packets);
  h.worldTick(f);
}
const WINDOWS = {
  "All Settings": f => turn(f, click(named("settings_side:settings_open"))),
  "equipment stats": f => turn(f, click((387 << 16) | 1)),
  "items kept on death": f => turn(f, click((387 << 16) | 5)),
  "the XP drops setup": f => turn(f, click(named("orbs:xp_drops"), OP2)),
  "a text prompt": async f => {
    f.player.setEnteredSyntaxAction({ execute() {} });
    f.sender.sendEnterInputPrompt("Text");
  },
};
function clock(t) {
  let now = Date.now();
  Common.setClock(() => now);
  t.after(() => Common.setClock(() => Date.now()));
  return (f, n) => { for (let i = 0; i < n; i++) { now += 600; h.worldTick(f); } };
}

test("the keypad and the settings still answer after a text prompt", async t => {
  const name = "a text prompt";
  const f = actor(t);
  f.player.getBank(0).open();
  await WINDOWS[name](f);
  await turn(f, pin(1739));
  h.worldTick(f);
  assert.equal(f.player.getInterfaceId(), 12);
  const g = actor(t, false);
  Settings.show(g.player);
  await WINDOWS[name](g);
  await turn(g, click(u.setPin));
  await turn(g, click(u.yes));
  assert.equal(g.player.getInterfaceId(), 213);
});

for (const [name, open] of Object.entries(WINDOWS)) test(`a wrong entry's box and a lockout's countdown go on after ${name}`, async t => {
  const f = actor(t);
  f.player.getBank(0).open();
  await turn(f, pin(9988));
  await open(f);
  assert.equal(f.sender.getChatboxGroupId(), 229);
  await turn(f, decode(CONTINUE, ...int((229 << 16) | 4), 255, 255));
  assert.equal(f.sender.getChatboxGroupId(), -1);

  const g = actor(t), pass = clock(t);
  Common.set(g.player, "failures", 1);
  g.player.getBank(0).open();
  await turn(g, pin(9988));
  await open(g);
  pass(g, 30);
  assert.equal(g.player.getInterfaceId(), 213);
  await turn(g, pin(1739));
  h.worldTick(g);
  assert.equal(g.player.getInterfaceId(), 12);
});

for (const name of ["All Settings", "the XP drops setup"]) test(`the Banker's PIN settings open with ${name} up over the talk`, async t => {
  const f = actor(t, false);
  h.core.StatementDialogue.send(f.player, "Talk");
  await WINDOWS[name](f);
  assert.equal(f.sender.getChatboxGroupId(), 229);
  Settings.onAction({ player: f.player, action: "open_interface", target: "Bank PIN" });
  f.sender.closeInterface(229);
  h.worldTick(f);
  assert.equal(f.player.getInterfaceId(), 14);
});

test("after a teleport the next answer or click closes the keypad or the settings, and a countdown ends, so each can be asked for again", async t => {
  const away = f => f.player.moveTo(new h.core.Location(3222, 3219));
  const f = actor(t);
  f.player.getBank(0).open();
  away(f);
  await turn(f, pin(1739));
  assert.deepEqual([f.player.getInterfaceId(), Common.isUnlocked(f.player)], [-1, false]);
  f.player.getBank(0).open();
  await turn(f, pin(1739));
  h.worldTick(f);
  assert.equal(f.player.getInterfaceId(), 12);

  const g = actor(t, false);
  Settings.show(g.player);
  away(g);
  await turn(g, click(u.setPin));
  assert.equal(g.player.getInterfaceId(), -1);

  const k = actor(t), pass = clock(t);
  Common.set(k.player, "failures", 1);
  k.player.getBank(0).open();
  await turn(k, pin(9988));
  away(k);
  pass(k, 30);
  assert.deepEqual([k.player.getInterfaceId(), k.sender.getChatboxGroupId()], [-1, -1]);
});

// rsprox.net 4280 t10-12, 4085 t23-25, 3949 t356-359 (bank), 689 t37-40, 4254 t62-66 (Exchange), 2593 t6-9 (Build mode),
// 1037 t58-61 (Recover-boat), 2778 t38-42 (Clan Info), 2517 t32-35 (bonds), 4222 t149-156 (Seed Vault),
// 712 t650-701 (Fossil Storage), 934 t354-360 (Customise-boat), 2808 t23-26 (the costume room),
// 303 t73-76, 2935 t294-299, 2937 t66-69 (a servant's fetch). The other names take the same path; no recording we know has their keypad.
for (const feature of ["bank", "grand-exchange", "poh-building-mode", "boat-recovery", "clan-info", "bond", "seed-vault", "fossil-storage", "customise-boat",
  "poh-costume-room", "servant", "stash", "a shop"])
  test(`the right PIN opens ${feature} on its own tick, with the inventory covered until then`, async t => {
    const f = actor(t), { player, sender } = f, order = [];
    for (const [object, name, record] of [
      [sender, "sendClientScript", id => id], [sender, "mountSubInterface", (_, id) => id],
      [player, "sendMessage", text => text], [sender, "closeSubInterface", target => target], [sender, "sendSoundEffect", id => id],
    ]) {
      const original = object[name];
      t.mock.method(object, name, function (...args) { order.push(record(...args)); return original.apply(this, args); });
    }
    const resume = () => { order.push("opened"); f.resumed++; };
    if (feature === "bank") {
      const bank = player.getBank(0), open = bank.open;
      bank.open();
      t.mock.method(bank, "open", function () { resume(); return open.call(this); });
    } else if (feature === "a shop") {
      t.mock.method(h.core.ShopManager, "open", resume);
      const event = { player, shopId: 1481, allow: null };
      require("../plugins/interface/bankpin/Guard.BankPin").canShop(event);
      assert.equal(event.allow, false);
    } else h.PM.emitCustomEvent("bank-pin:guard", { player, feature, resume });
    assert.deepEqual(order.filter(id => [2524, 213, 907].includes(id)), [2524, 213, 907]);
    assert.equal(sender.isBusyModal(), false);
    h.worldTick(f);
    assert.equal(sender.isBusyModal(), true);
    play(f);
    assert.equal(sender.getSubInterfaceAt(TAB)?.groupId, 907);
    order.length = 0;
    await f.connection.dispatch([...pin(1739), ...pin(1739)]);
    f.connection.processTurnPackets();
    assert.deepEqual(order.filter(value => ["You have correctly entered your PIN.", MAIN, 149, 2274, "opened"].includes(value)).slice(0, 5),
      ["You have correctly entered your PIN.", MAIN, 149, 2274, "opened"]);
    for (let i = 0; i < 3; i++) h.worldTick(f);
    assert.equal(f.resumed, 1);
    assert.equal(sender.getSubInterfaceAt(TAB)?.groupId, 149);
  });

for (const [name, interrupt] of Object.entries({
  death: f => f.t.mock.method(f.player, "isDyingReturn", () => true),
  leaving: f => f.t.mock.method(f.player, "isLeavingWorld", () => true),
  "a teleport": f => { f.player.setTeleporting(true); f.player.setTeleporting(false); },
  "a forced move": f => f.t.mock.method(f.player, "getForceMovementGeneration", () => -1),
  logout: f => Settings.logout(f),
})) test(`${name} before the PIN in its turn opens nothing and leaves it locked; after it, it opened once`, async t => {
  for (const before of [true, false]) {
    const f = { ...actor(t), t };
    guard(f);
    await f.connection.dispatch([...pin(1739)]);
    if (before) interrupt(f);
    f.connection.processTurnPackets();
    if (!before) interrupt(f);
    h.tick(f); h.tick(f);
    assert.deepEqual([f.resumed, Common.isUnlocked(f.player)], before ? [0, false] : [1, name !== "logout"]);
  }
});

for (const [name, value] of Object.entries({ "a wrong PIN": 9988, Exit: 12345, "I don't know it.": 54321 }))
  test(`${name} gives the inventory back and opens neither the bank nor a guarded feature`, async t => {
    const bank = actor(t), feature = actor(t);
    bank.player.getBank(0).open();
    guard(feature);
    for (const f of [bank, feature]) {
      await turn(f, [...pin(value), ...pin(1739)]);
      for (let i = 0; i < 3; i++) h.worldTick(f);
      assert.deepEqual([f.resumed, Common.isUnlocked(f.player), f.player.getInterfaceId() === 12, f.sender.getSubInterfaceAt(TAB)?.groupId],
        [0, false, false, 149]);
    }
  });

test("an amount prompt the PIN opens is not answered by the PIN's own turn", async t => {
  const f = actor(t), received = [];
  const next = { acceptsZero: true, execute: value => received.push(value) };
  h.PM.emitCustomEvent("bank-pin:guard", { player: f.player, feature: "bond", resume: () => f.player.setEnteredAmountAction(next) });
  await turn(f, [...pin(1739), ...pin(1739)]);
  assert.deepEqual(received, []);
  assert.equal(f.player.getEnteredAmountAction(), next);
  await turn(f, pin(7));
  assert.deepEqual(received, [7]);
});

// The click comes in the same turn as the PIN: the PIN opens first, then the click does what it does to an open window.
const ACTS = {
  "a walk": () => [{ type: "move", worldX: 3225, worldY: 3218, modifierFlags: 0 }],
  "a dossier read": () => decode(OP2, ...int(149 << 16), 0, 0, 9589 >>> 8, 9589 & 255),
  "an item dropped": () => [{ type: "inventory_action", itemId: 1511, slot: 1, widgetId: 149 << 16, option: "Drop", optionIndex: 5 }],
  "a talk": ({ npcs: [npc] }) => [{ type: "npc_option", npcIndex: npc.getIndex(), npcId: npc.getId(), option: 1, optionIndex: 1 }],
  "All Settings": () => click(named("settings_side:settings_open")),
  "equipment stats": () => click((387 << 16) | 1),
  "items kept on death": () => click((387 << 16) | 5),
  "Esc": () => [{ type: "interface_close" }],
};
for (const [name, act] of Object.entries(ACTS)) test(`the right PIN opens the bank once and pays the typed coffer deposit once before ${name}`, async t => {
  const { deposit, balance } = require("../plugins/minigames/bountyhunter/Coffer.BountyHunter");
  const ready = () => {
    const f = actor(t), { Item } = h.core;
    [9589, 1511].forEach((id, slot) => f.player.getInventory().setItem(slot, new Item(id, 1)));
    f.player.getBank(0).add(new Item(995, 500), false);
    spawned.push(h.spawn(f, 3106, [3223, 3219, 0]));
    return f;
  };
  const bank = ready();
  bank.player.getBank(0).open();
  h.worldTick(bank);
  const open = bank.player.getBank(0).open, opened = [];
  t.mock.method(bank.player.getBank(0), "open", function () { opened.push(1); return open.call(this); });
  await turn(bank, [...pin(1739), ...act(bank)]);
  for (let i = 0; i < 3; i++) h.worldTick(bank);
  assert.deepEqual(opened, [1]);
  assert.equal(bank.sender.getSubInterfaceAt(TAB)?.groupId, 149);

  const coffer = ready();
  deposit(coffer.player, 250);
  h.worldTick(coffer);
  await turn(coffer, [...pin(1739), ...act(coffer)]);
  for (let i = 0; i < 3; i++) h.worldTick(coffer);
  assert.equal(balance(coffer.player), 250);
  assert.equal(coffer.player.getBank(0).getAmount(995), 250);
  const { World, ItemOnGroundManager } = h.core;
  for (const item of World.getItems().filter(item => item.getItem().getId() === 1511)) ItemOnGroundManager.deregister(item);
});
