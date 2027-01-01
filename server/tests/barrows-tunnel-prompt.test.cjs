// Run after `yarn build`: node --test tests/barrows-tunnel-prompt.test.cjs
//
// The hidden tunnel's sarcophagus, as recorded (rsprox_transcripts/226/01694.txt:169415-169442, a normal world): a
// message box "You've found a hidden tunnel, do you want to enter?" (and its mesbox chat line), then on continue the
// menu "Select an option": "Yeah I'm fearless!" / "No way, that looks scary!". Real plugins, a real Player, native
// dialogue_continue packets.
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before, after } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { MultiChatboxPrompt } = require("../dist/game/model/menu/MultiChatboxPrompt");
const { decodeClientPackets } = require("../dist/net/protocol/ClientProtocol");
const { ClientPacketId } = require("../dist/net/protocol/NativeClientPackets");

const AHRIM = 0;
const AHRIM_MOUND = [3565, 3289, 0];
const TEXT = "You've found a hidden tunnel, do you want to enter?";
let core, Barrows, next = 9900;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(3551, 9694);
  PM.emitServerStartup({});
  Barrows = require("../plugins/minigames/Barrows.plugin");
});
after(() => PM.emitServerShutdown({}));

function inAhrimsCrypt(t, desktop = false) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  const index = next++;
  p.setUsername("tunnel" + index);
  p.setAttribute("bot-skip-persistence", true);
  p.setLocation(new core.Location(...AHRIM_MOUND)); p.needsPlacement = false;
  const c = new ClientConnection(channel); c.player = p;
  if (desktop) {
    p.setLongUsername(core.Misc.stringToLongBigInt(p.getUsername()));
    assert.equal(core.World.getPlayers().add(p), true);
  } else {
    p.setIndex(index);
    p.setRegistered(true);
  }
  t.after(() => {
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    if (desktop) core.World.getPlayers().remove(p);
    else p.setRegistered(false);
    core.TaskManager.cancelTasks(p);
  });
  const typed = [];
  const sender = p.getPacketSender(), sendTyped = sender.sendTypedMessage.bind(sender);
  t.mock.method(sender, "sendTypedMessage", (type, text, ...rest) => { typed.push([type, text]); return sendTyped(type, text, ...rest); });
  Barrows._test.processPlayer({ player: p });
  Barrows._test.dig({ player: p });
  for (let i = 0; i < 6 && p.getLocation().getZ() === 0; i++) Barrows._test.processPlayer({ player: p });
  assert.equal(p.getLocation().getZ(), 3, "in the crypt");
  p.setNeedsPlacement(false); // as the tick of the landing ends; until then the worn-items screens refuse the click
  p.getAttribute("barrows").tunnel = AHRIM;
  typed.length = 0;
  const send = async (packet) => { await c.dispatch([packet]); c.processTurnPackets(); for (let i = 0; i < 2; i++) core.TaskManager.process(); };
  const group = () => p.getPacketSender().getChatboxGroupId();
  const continueBox = () => send({ type: "dialogue_continue", widgetId: (group() << 16) | 4, childIndex: -1 });
  const answer = (option) => send({ type: "dialogue_continue", widgetId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: option });
  return { p, c, typed, continueBox, answer };
}

test("the box, then 'Yeah I'm fearless!' enters the tunnels", async (t) => {
  const f = inAhrimsCrypt(t);
  Barrows._test.searchCrypt(f.p, AHRIM);
  assert.deepEqual(f.typed, [[core.ChatType.MESBOX, TEXT]], "the mesbox chat line");
  assert.equal(f.p.getDialogueManager().getCurrent()?.getText?.(), TEXT, "the message box");
  assert.equal(MultiChatboxPrompt.getPending(f.p), null, "no menu before continue");
  await f.continueBox();
  const prompt = MultiChatboxPrompt.getPending(f.p);
  assert.equal(prompt?.title, "Select an option");
  assert.deepEqual(prompt.options, ["Yeah I'm fearless!", "No way, that looks scary!"]);
  await f.answer(1);
  assert.equal(f.p.getLocation().getZ(), 0, "down in the tunnels");
  assert.ok(f.p.getLocation().getY() > 9600);
});

test("'No way, that looks scary!' stays in the crypt", async (t) => {
  const f = inAhrimsCrypt(t);
  Barrows._test.searchCrypt(f.p, AHRIM);
  await f.continueBox();
  await f.answer(2);
  assert.equal(f.p.getLocation().getZ(), 3);
});

const CHAT = (162 << 16) | 568;
const STATEMENT = 229;
const ask = (p) => Barrows._test.searchCrypt(p, AHRIM);
const tick = (p) => Barrows._test.processPlayer({ player: p });
const mount = (p) => p.getPacketSender().getSubInterfaceAt(CHAT);

test("condensed warnings use the tunnel question as the title without a statement", async (t) => {
  const { p, answer, typed } = inAhrimsCrypt(t);
  p.setAttribute(Barrows._test.WARNINGS_ATTRIBUTE, 1);
  ask(p);
  assert.deepEqual(typed, []);
  assert.deepEqual(MultiChatboxPrompt.getPending(p), {
    title: TEXT, options: ["Yeah I'm fearless!", "No way, that looks scary!"],
  });
  assert.equal(p.getDialogueManager().getCurrent() ?? null, null);
  await answer(1);
  assert.equal(p.getLocation().getZ(), 0);
});

test("Torag: Inventory preserves the box, drinking closes it and Search works again (ebbf322b t2621-2640)", async (t) => {
  const { p, c, continueBox, answer } = inAhrimsCrypt(t);
  const torag = Barrows._test.BROTHERS.findIndex(b => b.npcId === core.NpcIdentifiers.TORAG_THE_CORRUPTED);
  p.setLocation(Barrows._test.BROTHERS[torag].crypt.clone());
  p.getAttribute("barrows").tunnel = torag;
  const potion = core.ItemIdentifiers.PRAYER_POTION_4_;
  p.getInventory().add(new core.Item(potion, 1));
  Barrows._test.searchCrypt(p, torag);
  const box = mount(p);
  assert.equal(box.groupId, STATEMENT);
  assert.equal(p.getInventory().getItems()[0].getId(), potion);
  await c.dispatch([{ type: "widget_action", groupId: 161, childId: 62, widgetId: (161 << 16) | 62, buttonNum: 1, slot: -1 }]);
  c.processTurnPackets();
  tick(p);
  assert.ok(mount(p) === box);
  await c.dispatch([{ type: "inventory_action", widgetId: core.CacheDefinitions.getComponentId("inventory:items"),
    itemId: potion, slot: 0, option: "Drink", optionIndex: 1 }]);
  c.processTurnPackets();
  assert.equal(p.getInventory().getItems()[0].getId(), core.ItemIdentifiers.PRAYER_POTION_3_);
  assert.equal(mount(p), undefined);
  Barrows._test.searchCrypt(p, torag);
  await continueBox();
  await answer(1);
  assert.equal(p.getLocation().getZ(), 0);
});

for (const amount of [true, false]) for (const instant of [true, false]) {
  test(`a covering ${amount ? "amount" : "text"} prompt answered ${instant ? "immediately" : "later"} leaves the box to be answered`, async (t) => {
    const { p, c, continueBox, answer } = inAhrimsCrypt(t);
    ask(p);
    const box = mount(p);
    let replies = 0;
    const action = { execute() { replies++; } };
    if (amount) {
      p.setEnteredAmountAction(action);
      p.getPacketSender().sendEnterAmountPrompt("Amount?");
    } else {
      p.setEnteredSyntaxAction(action);
      p.getPacketSender().sendEnterInputPrompt("Text?");
    }
    if (!instant) tick(p);
    await c.dispatch([amount ? { type: "dialogue_amount", amount: 2 } : { type: "dialogue_input", value: "oak" }]);
    c.processTurnPackets();
    assert.equal(replies, 1);
    tick(p);
    assert.ok(box && mount(p) === box);
    await continueBox();
    await answer(1);
    assert.equal(p.getLocation().getZ(), 0);
  });
}

const ATMOSPHERE = (161 << 16) | 1;
const HUD = 24;
const FADE = 174;
const MINIMAP = 6719;

test("a covering fade survives the crypt transition and the brothers return when it lifts", (t) => {
  const { p } = inAhrimsCrypt(t), sender = p.getPacketSender();
  const fade = sender.mountSubInterface(ATMOSPHERE, FADE, 1);
  p.setLocation(new core.Location(...AHRIM_MOUND));
  tick(p);
  assert.ok(sender.getSubInterfaceAt(ATMOSPHERE) === fade);
  sender.closeSubInterfaceMount(fade);
  tick(p);
  assert.equal(sender.getSubInterfaceAt(ATMOSPHERE)?.groupId, HUD);
});

test("leaving respects a new mount of the same HUD and a newer minimap write", (t) => {
  const { p } = inAhrimsCrypt(t), sender = p.getPacketSender();
  assert.equal(sender.getVarbit(MINIMAP), 2);
  const other = sender.mountSubInterface(ATMOSPHERE, HUD, 1);
  sender.sendVarbit(MINIMAP, 2);
  const writes = sender.getMinimapStateWrites();
  p.setLocation(new core.Location(3200, 3200, 0));
  tick(p);
  assert.ok(sender.getSubInterfaceAt(ATMOSPHERE) === other);
  assert.equal(sender.getMinimapStateWrites(), writes);
  sender.closeSubInterfaceMount(other);
});

test("Play cannot restore the HUD over a later layer or a retired session", async (t) => {
  const { p } = inAhrimsCrypt(t), sender = p.getPacketSender();
  const play = PM.interfaceActionClickHooks.find(hook => hook.handlerName === "restoreOverlayAfterWelcome");
  const redraw = () => play.handler({ player: p, buttonId: (378 << 16) | 72, handled: false });
  redraw();
  const fade = sender.mountSubInterface(ATMOSPHERE, FADE, 1);
  await Promise.resolve();
  assert.ok(sender.getSubInterfaceAt(ATMOSPHERE) === fade);
  sender.closeSubInterfaceMount(fade);
  redraw();
  await Promise.resolve();
  assert.equal(sender.getSubInterfaceAt(ATMOSPHERE)?.groupId, HUD);
  sender.closeInterface(HUD);
  redraw();
  PM.emitPlayerLogout({ player: p, username: p.getUsername() });
  await Promise.resolve();
  assert.equal(sender.getSubInterfaceAt(ATMOSPHERE), undefined);
});

test("a new camera scene survives leaving looted tunnels", (t) => {
  const { p } = inAhrimsCrypt(t), sender = p.getPacketSender();
  p.getAttribute("barrows").looted = true;
  p.setLocation(new core.Location(3551, 9694, 0));
  const shakes = t.mock.method(sender, "sendCameraShake");
  tick(p);
  assert.equal(shakes.mock.callCount(), 1);
  sender.sendCameraMoveTo(3551, 9694, 200);
  const current = sender.watchCamera();
  p.setLocation(new core.Location(...AHRIM_MOUND));
  tick(p);
  assert.ok(current());
  sender.sendCameraReset();
});

test("a cancelled shutdown retires the old answer without disabling a new search", async (t) => {
  const { p, continueBox, answer } = inAhrimsCrypt(t);
  ask(p);
  await continueBox();
  const shutdown = PM.serverShutdownHooks.find(({ handler }) => handler.name === "stopBarrowsEntries");
  shutdown?.handler({});
  await answer(1);
  assert.equal(p.getLocation().getZ(), 3);
  ask(p);
  await continueBox();
  await answer(1);
  assert.equal(p.getLocation().getZ(), 0);
});

test("disconnect retires the tunnel question before a late answer", async (t) => {
  const { p, continueBox, answer } = inAhrimsCrypt(t);
  ask(p);
  await continueBox();
  PM.emitPlayerDisconnect({ player: p, username: p.getUsername() });
  assert.equal(MultiChatboxPrompt.getPending(p), null);
  await answer(1);
  assert.equal(p.getLocation().getZ(), 3);
});

const interruptions = {
  "a step within the crypt": p => p.setLocation(new core.Location(3556, 9703, 3)),
  "a finished forced movement": p => p.setForceMovement({}).setForceMovement(null),
  "leaving the world": (p, t) => t.mock.method(p, "isLeavingWorld", () => true),
  "death": p => p.setHitpoints(0),
  "a replacement run": p => p.setAttribute("barrows", { ...p.getAttribute("barrows") }),
};

for (const [name, interrupt] of Object.entries(interruptions)) {
  test("the tunnel answer expires on " + name, async (t) => {
    const { p, continueBox, answer } = inAhrimsCrypt(t);
    ask(p);
    await continueBox();
    assert.ok(MultiChatboxPrompt.getPending(p));
    interrupt(p, t);
    await answer(1);
    assert.equal(p.getLocation().getZ(), 3);
    assert.equal(MultiChatboxPrompt.getPending(p), null);
  });
}

test("a forced movement between dig and landing cancels only that dig", (t) => {
  const { p } = inAhrimsCrypt(t);
  p.setLocation(new core.Location(...AHRIM_MOUND));
  tick(p);
  Barrows._test.dig({ player: p });
  tick(p);
  interruptions["a finished forced movement"](p);
  tick(p);
  assert.equal(p.getLocation().getZ(), 0);
  Barrows._test.dig({ player: p });
  tick(p);
  assert.equal(p.getLocation().getZ(), 0);
  tick(p);
  assert.equal(p.getLocation().getZ(), 3);
});

// The client's own bytes: IF_BUTTON<op> and RESUME_PAUSEBUTTON.
function button(op, widgetId, slot = 0xffff, itemId = 0xffff) {
  const frame = Buffer.alloc(9);
  frame[0] = ClientPacketId["IF_BUTTON" + op];
  frame.writeInt32BE(widgetId, 1);
  frame.writeUInt16BE(slot, 5);
  frame.writeUInt16BE(itemId, 7);
  return frame;
}
function resume(widgetId, option = 0xffff) {
  const frame = Buffer.alloc(7);
  frame[0] = ClientPacketId.RESUME_PAUSEBUTTON;
  frame[1] = option >>> 8;
  frame[2] = (option + 128) & 255;
  frame.writeInt32BE(widgetId, 3);
  return frame;
}
async function click(f, ...frames) {
  for (const frame of frames) await f.c.dispatch(decodeClientPackets(frame));
  f.c.processTurnPackets();
}
const inventory = (slot, itemId) => button(2, core.CacheDefinitions.getComponentId("inventory:items"), slot, itemId);
const spade = () => inventory(0, core.ItemIdentifiers.SPADE);
const potion = () => inventory(1, core.ItemIdentifiers.PRAYER_POTION_4_);

/** [the click that opens it, the window]. */
const WINDOWS = {
  "All Settings": [() => button(1, (116 << 16) | 32), 134],
  "equipment stats": [() => button(1, (387 << 16) | 1), 84],
  "items kept on death": [() => button(1, (387 << 16) | 5), 4],
  "the XP drops setup": [() => button(2, core.CacheDefinitions.getComponentId("orbs:xp_drops")), 137],
};

function onTheMound(t, desktop = false) {
  const f = inAhrimsCrypt(t, desktop);
  f.p.setLocation(new core.Location(...AHRIM_MOUND));
  tick(f.p);
  f.p.getInventory().add(new core.Item(core.ItemIdentifiers.SPADE, 1));
  f.p.getInventory().add(new core.Item(core.ItemIdentifiers.PRAYER_POTION_4_, 1));
  return f;
}
function lands({ p }) {
  for (let i = 0; i < 3 && p.getLocation().getZ() === 0; i++) tick(p);
  assert.equal(p.getLocation().getZ(), 3, "down in the crypt");
}

for (const [name, second] of [["another Dig", spade], ["a drink", potion]]) for (const sameTurn of [true, false]) {
  test(`${name} ${sameTurn ? "in the same turn" : "on the next tick"} leaves the dig going`, async (t) => {
    const f = onTheMound(t);
    if (sameTurn) await click(f, spade(), second());
    else {
      await click(f, spade());
      tick(f.p);
      await click(f, second());
    }
    lands(f);
  });
}

/** On the mound after a looted chest, with the real chest, packets and World.process(). */
function afterTheChest(t) {
  const f = onTheMound(t, true), { p } = f;
  p.setLocation(new core.Location(3551, 9694, 0));
  core.World.process();
  Object.assign(p.getAttribute("barrows"), { killed: [0, 1, 2, 3, 4, 5], kills: 6, points: 600, chestOpen: true });
  Barrows._test.searchChest(p, 1);
  assert.equal(p.getAttribute("barrows").looted, true);
  p.setLocation(new core.Location(...AHRIM_MOUND));
  const state = () => [p.getLocation().getZ(), p.getPacketSender().getSubInterfaceAt(ATMOSPHERE)?.groupId ?? null];
  const ticks = (count) => Array.from({ length: count }, () => { core.World.process(); return state(); });
  assert.deepEqual(ticks(2), [[0, null], [0, null]], "no brothers on the surface after the chest");
  return { ...f, state, ticks };
}
const stepOnTheMound = (p) => p.setLocation(new core.Location(AHRIM_MOUND[0] - 1, AHRIM_MOUND[1], 0));

test("the run after a looted chest: the brothers open with the landing, not on the mound", async (t) => {
  const f = afterTheChest(t);
  await click(f, spade());
  assert.equal(f.p.getAttribute("barrows").looted, false);
  assert.deepEqual(f.state(), [0, null], "the dig's click");
  assert.deepEqual(f.ticks(3), [[0, null], [3, HUD], [3, HUD]]);
});

test("the run after a looted chest: a dig broken off by a step keeps the brothers shut until a crypt", async (t) => {
  const f = afterTheChest(t);
  await click(f, spade());
  stepOnTheMound(f.p);
  assert.deepEqual(f.ticks(3), [[0, null], [0, null], [0, null]]);
  await click(f, spade());
  assert.deepEqual(f.ticks(2), [[0, null], [3, HUD]]);
});

for (const looted of [false, true]) {
  test(`a Dig right after a step away from the last one starts anew${looted ? " after a looted chest" : ""}`, async (t) => {
    const f = looted ? afterTheChest(t) : onTheMound(t, true), { p, typed } = f;
    const lines = () => typed.filter(([, text]) => text === "You've broken into a crypt!").length;
    typed.length = 0;
    await click(f, spade());
    stepOnTheMound(p);
    await click(f, spade());
    assert.equal(lines(), 2);
    core.World.process();
    assert.equal(p.getLocation().getZ(), 0);
    core.World.process();
    assert.equal(p.getLocation().getZ(), 3);
  });
}

test("a Dig which replaces a broken-off one can still be refused", async (t) => {
  const f = onTheMound(t, true), { p } = f;
  await click(f, spade());
  stepOnTheMound(p);
  let asked = 0;
  const real = PM.emitCustomEvent;
  t.mock.method(PM, "emitCustomEvent", function (name, event) {
    if (name === "barrows:dig") { asked++; event.blocked = true; }
    return real.call(this, name, event);
  });
  await click(f, spade());
  assert.equal(asked, 1);
  core.World.process(); core.World.process(); core.World.process();
  assert.equal(p.getLocation().getZ(), 0);
});

// The backpack items which hold the player where they stand for a few ticks.
for (const [name, itemId, op] of [["a bullroarer's Swing", 716, "Swing"], ["a dossier's Read", 9589, "Read"], ["a corpse's Bury", 610, "Bury"]]) {
  for (const when of ["before the dig", "in the same turn", "on the next tick"]) {
    test(`${name} ${when} leaves the dig going`, async (t) => {
      const f = onTheMound(t, true), { p } = f;
      p.getInventory().add(new core.Item(itemId, 1));
      const slot = p.getInventory().getItems().findIndex(item => item?.getId() === itemId);
      const hold = button(core.CacheDefinitions.getItem(itemId).inventoryActions.indexOf(op) + 2, core.CacheDefinitions.getComponentId("inventory:items"), slot, itemId);
      const held = () => assert.equal(p.getMovementQueue().isMovementBlocked(), true, "held");
      if (when === "before the dig") {
        await click(f, hold);
        held();
        await click(f, spade());
      } else {
        await click(f, spade());
        if (when === "on the next tick") core.World.process();
        await click(f, hold);
        held();
      }
      for (let i = 0; i < 3 && p.getLocation().getZ() === 0; i++) core.World.process();
      assert.equal(p.getLocation().getZ(), 3, "down in the crypt");
      for (let i = 0; i < 10; i++) core.World.process();
      assert.equal(p.getMovementQueue().isMovementBlocked(), false, "free again");
    });
  }
}

for (const [name, [open, group]] of Object.entries(WINDOWS)) {
  test(`${name}, open before a dig or opened during it, leaves the dig going`, async (t) => {
    const before = onTheMound(t);
    await click(before, open());
    assert.equal(before.p.getInterfaceId(), group);
    await click(before, spade());
    lands(before);
    const during = onTheMound(t);
    await click(during, spade());
    tick(during.p);
    await click(during, open());
    assert.equal(during.p.getInterfaceId(), group);
    lands(during);
  });

  for (const stage of ["statement", "menu", "condensed menu"]) {
    test(`${name} opened over the tunnel ${stage} leaves the question to be answered`, async (t) => {
      const f = inAhrimsCrypt(t), { p } = f;
      if (stage === "condensed menu") p.setAttribute(Barrows._test.WARNINGS_ATTRIBUTE, 1);
      ask(p);
      if (stage === "menu") await click(f, resume((STATEMENT << 16) | 4));
      const question = mount(p);
      await click(f, open());
      assert.equal(p.getInterfaceId(), group);
      tick(p);
      assert.ok(question && mount(p) === question, "still on screen");
      if (stage === "statement") await click(f, resume((STATEMENT << 16) | 4));
      await click(f, resume(MultiChatboxPrompt.OPTIONS_WIDGET_ID, 1));
      assert.equal(p.getLocation().getZ(), 0, "down in the tunnels");
    });
  }
}

const play = () => ({ type: "widget_action", widgetId: (378 << 16) | 72, groupId: 378, childId: 72, buttonNum: 1, slot: -1, itemId: -1 });

async function welcomeMenu(t, condensed) {
  const f = inAhrimsCrypt(t, true);
  const { p } = f;
  PM.emitPlayerLogin({ player: p, username: p.getUsername(), isNewAccount: false });
  await new Promise(resolve => setImmediate(resolve));
  if (condensed) p.setAttribute(Barrows._test.WARNINGS_ATTRIBUTE, 1);
  ask(p);
  if (!condensed) await f.continueBox();
  assert.equal(MultiChatboxPrompt.getPending(p)?.title, condensed ? TEXT : "Select an option");
  return f;
}

for (const reason of ["movement", "shutdown", "replacement", "prompt expiry"]) {
  test("Play redraw after " + reason + " cannot revive a tunnel menu", async (t) => {
    const { p, answer } = inAhrimsCrypt(t);
    p.setAttribute(Barrows._test.WARNINGS_ATTRIBUTE, 1);
    ask(p);
    assert.equal(MultiChatboxPrompt.getPending(p)?.title, TEXT);
    let calls = 0;
    if (reason === "prompt expiry") MultiChatboxPrompt.forget(p);
    if (reason === "movement") interruptions["a finished forced movement"](p);
    if (reason === "shutdown") PM.serverShutdownHooks.find(h => h.handler.name === "stopBarrowsEntries")?.handler({});
    if (reason === "replacement") MultiChatboxPrompt.showPrompt("Other", p, "Other menu", ["Choose", () => calls++]);
    const previous = mount(p);
    // Interrupt between the Play input check and the gameframe listener.
    PM.emitCustomEvent("gameframe:ready", { player: p });
    if (reason === "replacement") {
      assert.ok(mount(p) === previous);
      assert.equal(MultiChatboxPrompt.getPending(p)?.title, "Other menu");
      await answer(1);
      assert.equal(calls, 1);
    } else {
      assert.equal(MultiChatboxPrompt.getPending(p), null);
      assert.equal(mount(p), undefined);
    }
    assert.equal(p.getLocation().getZ(), 3);
  });
}

for (const type of ["dialogue_continue", "widget_action"]) {
  const reply = (widgetId, option = -1) => type === "dialogue_continue"
    ? { type, widgetId, childIndex: option }
    : { type, widgetId, groupId: widgetId >>> 16, childId: widgetId & 65535, buttonNum: 1, slot: option };

  for (const condensed of [false, true]) for (const option of [1, 2]) {
    test(type + ": Play redraw rejects queued Yes, then accepts fresh " + (option === 1 ? "Yes" : "No")
      + (condensed ? " (condensed)" : " (after Continue)"), async (t) => {
      const { p, c } = await welcomeMenu(t, condensed);
      const old = mount(p), menu = MultiChatboxPrompt.getPending(p);
      const answer = n => type === "widget_action"
        ? { type, widgetId: 0, groupId: 219, childId: 1, buttonNum: 1, slot: n }
        : reply(MultiChatboxPrompt.OPTIONS_WIDGET_ID, n);
      const events = t.mock.method(PM, "emitCustomEvent");
      await c.dispatch([play(), answer(1)]);
      c.processTurnPackets();
      assert.equal(events.mock.calls.filter(({ arguments: [name, event] }) => name === "gameframe:ready" && event.player === p).length, 1);
      assert.equal(p.getLocation().getZ(), 3);
      const current = mount(p);
      assert.ok(current && current !== old);
      assert.deepEqual(MultiChatboxPrompt.getPending(p), menu);
      const input = { player: p, packet: answer(1), clickedMount: old, handled: false };
      PM.emitCustomEvent("player:input", input);
      assert.equal(input.handled, false);
      tick(p);
      assert.ok(mount(p) === current);
      await c.dispatch([answer(option)]);
      c.processTurnPackets();
      assert.equal(p.getLocation().getZ(), option === 1 ? 0 : 3);
      assert.equal(MultiChatboxPrompt.getPending(p), null);
    });
  }

  test(type + ": Play redraw rejects the queued statement reply but accepts a fresh Continue", async (t) => {
    const { p, c, continueBox, typed } = inAhrimsCrypt(t);
    ask(p);
    const old = mount(p);
    await c.dispatch([reply((STATEMENT << 16) | 4)]);
    p.getPacketSender().forgetClosedSubInterfaces();
    p.getDialogueManager().refreshCurrent();
    const current = mount(p);
    assert.ok(current && current !== old);
    c.processTurnPackets();
    tick(p);
    assert.ok(mount(p) === current);
    assert.equal(typed.length, 1);
    await continueBox();
    assert.ok(MultiChatboxPrompt.getPending(p));
  });

  test(type + ": a retired statement cannot advance a replacement statement", async (t) => {
    const { p, c, continueBox } = inAhrimsCrypt(t);
    ask(p);
    const old = mount(p);
    await c.dispatch([reply((STATEMENT << 16) | 4)]);
    interruptions["a finished forced movement"](p);
    tick(p);
    let calls = 0;
    p.getDialogueManager().startDialogues(new core.DialogueChainBuilder()
      .add(new core.StatementDialogue(0, "Another question."))
      .add(new core.ActionDialogue(1, { execute: () => calls++ })));
    const replacement = mount(p);
    assert.ok(replacement && replacement !== old);
    c.processTurnPackets();
    tick(p);
    assert.equal(calls, 0);
    assert.ok(mount(p) === replacement);
    await continueBox();
    assert.equal(calls, 1);
  });

  test(type + ": a queued tunnel answer leaves a new native menu to core", async (t) => {
    const { p, c, continueBox } = inAhrimsCrypt(t);
    ask(p);
    await continueBox();
    const old = mount(p);
    const packet = reply(MultiChatboxPrompt.OPTIONS_WIDGET_ID, 1);
    await c.dispatch([packet]);
    let calls = 0;
    const menu = new core.OptionDialogue(0, { executeOption: () => calls++ }, "First", "Second");
    p.getDialogueManager().startDialogues(new core.DialogueChainBuilder().add(menu));
    const current = mount(p);
    const input = { player: p, packet, clickedMount: old, handled: false };
    PM.emitCustomEvent("player:input", input);
    assert.equal(input.handled, false);
    c.processTurnPackets();
    tick(p);
    assert.ok(mount(p) === current && current !== old);
    assert.equal(calls, 0);
    await c.dispatch([reply(MultiChatboxPrompt.OPTIONS_WIDGET_ID, 1)]);
    c.processTurnPackets();
    assert.equal(calls, 1);
  });
}

// Normal-world rev 243 capture 617bcca1 (World 622, 2026-12-14): looting the chest at t1357 triggers
// spotanim `rockfall` (60, height 92) + synth 1384 at t1407 (+50) and t1457 (+100), with the 1-5
// damage hitsplat landing one tick later at t1408 (+51) and t1458 (+101) through real World.process().
test("real World.process: looted Barrows chest drops rockfall at +50t/+100t with hit landing 1 tick later (617bcca1)", (t) => {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setUsername("rockfall" + (next++));
  p.setAttribute("bot-skip-persistence", true);
  assert.equal(core.World.getPlayers().add(p), true, "registered in World.getPlayers()");
  p.setLocation(new core.Location(3551, 9694, 0));
  p.setNeedsPlacement(false);
  p.getPacketSender().sendInterfaceRemoval();
  p.getSkillManager().setMaxLevels(core.Skill.HITPOINTS, 99, false);
  p.getSkillManager().setCurrentLevel(core.Skill.HITPOINTS, 99, false);
  p.setHitpoints(99);

  const rockfallEvents = [];
  const sounds = [];
  const origGfx = p.performGraphic.bind(p);
  p.performGraphic = (g) => {
    if (g && g.getId() === 60) rockfallEvents.push({ cycle: core.World.getProcessCycle(), id: g.getId(), delay: g.getDelay(), height: g.getHeight() });
    return origGfx(g);
  };
  const sender = p.getPacketSender();
  const origSound = sender.sendSoundEffect.bind(sender);
  t.mock.method(sender, "sendSoundEffect", (id, loops, delay) => {
    if (id === 1384) sounds.push({ cycle: core.World.getProcessCycle(), id, loops, delay });
    return origSound(id, loops, delay);
  });

  try {
    // Establish tunnels session on an initial engine tick, then open and loot the chest before the loot tick's World.process().
    core.World.process();
    const run = p.getAttribute("barrows");
    assert.ok(run, "Barrows run initialized in tunnels");
    Object.assign(run, { killed: [0, 1, 2, 3, 4, 5], kills: 6, points: 600, chestOpen: true });

    // Simulate chest search packet arriving right before the loot tick's World.process().
    Barrows._test.searchChest(p, 1);
    const lootCycle = core.World.getProcessCycle() + 1;
    core.World.process(); // loot tick (offset 0)

    for (let offset = 1; offset <= 49; offset++) {
      core.World.process();
      assert.equal(rockfallEvents.length, 0, `no rockfall graphic at +${offset}t`);
      assert.equal(sounds.length, 0, `no rockfall sound at +${offset}t`);
      assert.equal(p.getHitpoints(), 99, `HP untouched at +${offset}t`);
    }

    // +50t: rockfall graphic + sound fire; hit lands on +51t (617bcca1 t1407 -> t1408).
    core.World.process();
    assert.equal(rockfallEvents.length, 1, "rockfall graphic at +50t");
    assert.deepEqual(rockfallEvents[0], { cycle: lootCycle + 50, id: 60, delay: 0, height: 92 });
    assert.deepEqual(sounds, [{ cycle: lootCycle + 50, id: 1384, loops: 1, delay: 0 }]);
    assert.equal(p.getHitpoints(), 99, "HP still untouched on +50t before next-tick HitQueue reveal");

    // +51t: 1-5 damage hitsplat lands.
    core.World.process();
    const hpAfterFirst = p.getHitpoints();
    assert.ok(hpAfterFirst >= 94 && hpAfterFirst <= 98, `expected 1-5 damage at +51t, got ${99 - hpAfterFirst}`);

    for (let offset = 52; offset <= 99; offset++) {
      core.World.process();
      assert.equal(rockfallEvents.length, 1, `still 1 rockfall graphic at +${offset}t`);
    }

    // +100t: second rockfall graphic + sound; +101t: second hit lands (617bcca1 t1457 -> t1458).
    // Snapshot HP right before +100t because natural HP regen can restore 1 HP during the 49-tick gap.
    const hpBeforeSecond = p.getHitpoints();
    core.World.process();
    assert.equal(rockfallEvents.length, 2, "second rockfall graphic at +100t");
    assert.equal(rockfallEvents[1].cycle, lootCycle + 100);
    assert.equal(sounds.length, 2, "second synth 1384 at +100t");
    assert.equal(sounds[1].cycle, lootCycle + 100);
    assert.equal(p.getHitpoints(), hpBeforeSecond, "HP unchanged on +100t before +101t reveal");

    core.World.process();
    const hpAfterSecond = p.getHitpoints();
    assert.ok(hpAfterSecond >= hpBeforeSecond - 5 && hpAfterSecond <= hpBeforeSecond - 1,
      `expected 1-5 damage at +101t, got ${hpBeforeSecond - hpAfterSecond}`);
  } finally {
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    core.World.getPlayers().remove(p);
    core.TaskManager.cancelTasks(p);
  }
});
