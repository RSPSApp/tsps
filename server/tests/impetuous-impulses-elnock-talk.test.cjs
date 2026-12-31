// Elnock Inquisitor's Talk-to, driven through the real dialogue engine and packets with a real
// Player, on the current Wiki transcript (revision 15420201, osrsreboxed-db #225): the new greeting
// leads straight to his menu, "Can I have an impling collector's scroll, please?" gives one only when
// none is carried, Yes to the wheat prompt flips the Strength XP toggle, and claiming the free kit
// does not also play his "already given" answer in the same conversation. His menu's trade and storage
// options open Elnock's Exchange (540) and his equipment storage (661) a tick after the chat closes.
//
// From server/ after `yarn build`: node --test tests/impetuous-impulses-elnock-talk.test.cjs
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { MultiChatboxPrompt } = require("../dist/game/model/menu/MultiChatboxPrompt");

let core;
const ELNOCK = 5734;
const AT = [2586, 4314];
const TAUGHT = "impetuous-impulses:taught";
const CLAIMED = "impetuous-impulses:gift-claimed";
const REMIND = "Can you remind me how to catch implings again?";
const SPARE = "Do you have some spare equipment I can use?";
const ALREADY = "I have already given you some equipment.";
const THERE_YOU_GO = "There you go. You have everything you need now.";
const GREETING = "Ah, good day, it's you again. Would you like to trade, or get an impling collector's scroll? " +
  "Or can I help you some other way?";
const SCROLL_OPTION = "Can I have an impling collector's scroll, please?";
const ALREADY_CARRYING = "You've already got one with you - carrying more won't help! You can always get " +
  "replacements from me if you lost it.";
const WHEAT_OPTION = "Can you tell me about the wheat?";
const WHEAT_XP = "impetuous-impulses:wheat-xp";
const MORE = "More...";

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PM.getCoreApi();
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  PM.emitServerStartup({});
});

after(() => PM.emitServerShutdown({}));

let index = 9930;
function fixture(t) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true,
    send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(index++);
  player.setUsername("elnock-talk-" + player.getIndex());
  player.setRegistered(true);
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(new core.Location(AT[0] + 1, AT[1]));
  core.RegionManager.loadMapFiles(AT[0], AT[1]);
  const npc = core.NPC.create(ELNOCK, new core.Location(AT[0], AT[1]));
  core.World.getNpcs().add(npc);
  npc.setRegistered(true);
  const connection = new ClientConnection(channel);
  connection.player = player;
  t.after(() => {
    player.closeInterruptibleInterfaces();
    npc.setRegistered(false);
    core.World.getNpcs().remove(npc);
    player.setRegistered(false);
    core.TaskManager.cancelTasks(player.getIndex());
  });
  return { player, npc, connection, manager: player.getDialogueManager(), lines: [] };
}

/** Records the line on screen, then continues it. */
async function nextLine(f) {
  const text = f.manager.getCurrent()?.getText?.();
  if (text) f.lines.push(text);
  const group = f.player.getPacketSender().getChatboxGroupId();
  await f.connection.dispatch([{ type: "dialogue_continue", widgetId: (group << 16) | 5, childIndex: -1 }]);
  f.connection.processTurnPackets();
}

/** Plays lines until a menu waits (returned) or the conversation ends (null). */
async function play(f) {
  for (let i = 0; i < 80; i++) {
    const pending = MultiChatboxPrompt.getPending(f.player);
    if (pending) return pending;
    if (!f.manager.getCurrent()) {
      // A self-advancing step may wait a tick before the next line shows.
      core.TaskManager.process();
      if (!f.manager.getCurrent() && !MultiChatboxPrompt.getPending(f.player)) return null;
      continue;
    }
    await nextLine(f);
  }
  assert.fail("the conversation neither reached a menu nor ended");
}

async function choose(f, option) {
  let pending = MultiChatboxPrompt.getPending(f.player);
  assert.ok(pending, "a menu is open");
  // His later menu has seven options: the last ones are on the page behind "More...".
  if (!pending.options.includes(option) && pending.options.includes(MORE)) {
    await choose(f, MORE);
    pending = MultiChatboxPrompt.getPending(f.player);
  }
  const slot = pending.options.indexOf(option);
  assert.ok(slot >= 0, `menu offers ${option}: ${JSON.stringify(pending.options)}`);
  await f.connection.dispatch([{ type: "dialogue_continue", widgetId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: slot + 1 }]);
  f.connection.processTurnPackets();
}

function talk(f) {
  f.lines.length = 0;
  f.player.closeInterruptibleInterfaces();
  PM.emitNpcInteraction({ player: f.player, npc: f.npc, npcId: ELNOCK, action: "Talk-to", clickType: 1, handled: false });
}

async function askForKit(f) {
  talk(f);
  await play(f);
  await choose(f, REMIND);
  await play(f);
  await choose(f, SPARE);
  await play(f);
}

const held = (f, id) => f.player.getInventory().getAmount(id);

test("his new greeting leads straight to his menu, with no scroll offer", async (t) => {
  const f = fixture(t);
  f.player.setAttribute(TAUGHT, true);
  for (let round = 0; round < 2; round++) {
    talk(f);
    const menu = await play(f);
    assert.ok(menu, `talk ${round + 1} reaches a menu`);
    assert.deepEqual(f.lines, [GREETING], `talk ${round + 1} plays only the greeting first`);
    assert.ok(menu.options.includes(REMIND), `talk ${round + 1} shows his menu: ${JSON.stringify(menu.options)}`);
    assert.ok(!menu.options.includes("No, thanks."), "no scroll offer");
  }
  assert.equal(held(f, core.ItemIdentifiers.IMPLING_SCROLL), 0);
});

test("the scroll option gives one when none is carried, claimed or not, and refuses when one is", async (t) => {
  const f = fixture(t);
  const scroll = core.ItemIdentifiers.IMPLING_SCROLL;
  f.player.setAttribute(TAUGHT, true);
  // A player who claimed the kit long ago and lost the (untradeable) scroll.
  f.player.setAttribute(CLAIMED, true);

  talk(f);
  await play(f);
  await choose(f, SCROLL_OPTION);
  const back = await play(f);
  assert.equal(held(f, scroll), 1, "a replacement scroll");
  assert.ok(f.lines.some((line) => line.includes("Elnock gives you a scroll.")), `the hand-over box: ${JSON.stringify(f.lines)}`);
  assert.ok(back?.options.includes(REMIND), "then his menu again (the Wiki's {{tact|initial}})");

  f.lines.length = 0;
  await choose(f, SCROLL_OPTION);
  const again = await play(f);
  assert.ok(f.lines.includes(ALREADY_CARRYING), `refused while carrying one: ${JSON.stringify(f.lines)}`);
  assert.equal(held(f, scroll), 1, "no second scroll");
  assert.ok(again?.options.includes(REMIND), "then his menu again");
});

function recordVarbit(t, player, id) {
  const values = [];
  const session = player.getSession();
  const send = session.sendClientPacket.bind(session);
  t.mock.method(session, "sendClientPacket", (frame) => {
    if (frame[0] === 42 && frame.readUInt16BE(1) === id) values.push(frame.readInt32BE(3));
    return send(frame);
  });
  return values;
}

test("login sends the wheat XP opt-out independently for each player", (t) => {
  const first = fixture(t).player;
  const second = fixture(t).player;
  second.setAttribute(WHEAT_XP, true);
  const off = recordVarbit(t, first, 11766);
  const on = recordVarbit(t, second, 11766);
  for (const player of [first, second]) {
    PM.emitPlayerLogin({ player, username: player.getUsername(), isNewAccount: false });
  }
  assert.deepEqual(off, [1]);
  assert.deepEqual(on, []);
  assert.equal(first.getPacketSender().getVarp(1018) & (1 << 22), 1 << 22);
  assert.equal(second.getPacketSender().getVarbit(11766), 0);
});

test("Yes to his wheat question turns the Strength XP on, and the next time off", async (t) => {
  const f = fixture(t);
  f.player.setAttribute(TAUGHT, true);
  const flags = recordVarbit(t, f.player, 11766);
  f.player.getPacketSender().sendVarbit(11766, 1);
  assert.notEqual(f.player.getAttribute(WHEAT_XP), true, "off by default since 1 March 2023");

  talk(f);
  await play(f);
  await choose(f, WHEAT_OPTION);
  const on = await play(f);
  assert.equal(on?.title, "Turn wheat Strengh XP ON?");
  assert.ok(f.lines.includes("I want to become stronger pushing through the wheat."), JSON.stringify(f.lines));
  await choose(f, "Yes");
  assert.equal(await play(f), null, "the Wiki's Yes ends the talk");
  assert.equal(f.player.getAttribute(WHEAT_XP), true);

  talk(f);
  await play(f);
  await choose(f, WHEAT_OPTION);
  await play(f);
  assert.ok(f.lines.includes("What if I didn't want to become stronger pushing through the wheat?"), JSON.stringify(f.lines));
  await choose(f, "No");
  assert.equal(await play(f), null);
  assert.equal(f.player.getAttribute(WHEAT_XP), true, "No leaves it on");

  talk(f);
  await play(f);
  await choose(f, WHEAT_OPTION);
  await play(f);
  await choose(f, "Yes");
  await play(f);
  assert.equal(f.player.getAttribute(WHEAT_XP), false);
  assert.deepEqual(flags, [1, 0, 1], "only Yes changes the client flag");
});

test("claiming the kit plays only the hand-over; a later conversation says it was already given", async (t) => {
  const f = fixture(t);
  const I = core.ItemIdentifiers;
  f.player.setAttribute(TAUGHT, true);

  await askForKit(f);
  assert.ok(f.lines.includes(THERE_YOU_GO), `the hand-over plays: ${JSON.stringify(f.lines)}`);
  assert.ok(!f.lines.includes(ALREADY), `no "already given" right after the hand-over: ${JSON.stringify(f.lines)}`);
  assert.deepEqual([held(f, I.INSECT_NET), held(f, I.IMPLING_JAR), held(f, I.IMPLING_SCROLL)], [1, 7, 1],
    "the kit is the net, seven jars and the scroll");
  assert.equal(f.player.getAttribute(CLAIMED), true);

  await askForKit(f);
  assert.ok(f.lines.includes(ALREADY), `a later conversation says it was already given: ${JSON.stringify(f.lines)}`);
  assert.ok(!f.lines.includes(THERE_YOU_GO));
  assert.deepEqual([held(f, I.INSECT_NET), held(f, I.IMPLING_JAR), held(f, I.IMPLING_SCROLL)], [1, 7, 1], "nothing more given");
});

test("with eight free slots the kit does not fit: nothing given or claimed, and the no-room message", async (t) => {
  const f = fixture(t);
  const I = core.ItemIdentifiers;
  f.player.setAttribute(TAUGHT, true);
  for (let slot = 0; slot < 20; slot++) f.player.getInventory().adds(I.BABY_IMPLING_JAR, 1);
  assert.equal(f.player.getInventory().getFreeSlots(), 8);
  await askForKit(f);
  assert.ok(!f.lines.includes(ALREADY), JSON.stringify(f.lines));
  assert.deepEqual([held(f, I.INSECT_NET), held(f, I.IMPLING_JAR), held(f, I.IMPLING_SCROLL)], [0, 0, 0]);
  assert.equal(f.player.getAttribute(CLAIMED), undefined);
});

test("his menu's trade option ends the chat and opens Elnock's Exchange a tick later", async (t) => {
  const f = fixture(t);
  f.player.setAttribute(TAUGHT, true);
  talk(f);
  await play(f);
  await choose(f, "Can I trade some jarred implings please?");
  assert.equal(await play(f), null, "the chat ends");
  // play() has already processed the tick after the chat closed.
  assert.equal(f.player.getInterfaceId(), 540, "Elnock's Exchange (the transcript's open_interface 5EprBl)");
});

test("his menu's storage option plays his lines, then opens his equipment storage a tick later", async (t) => {
  const f = fixture(t);
  f.player.setAttribute(TAUGHT, true);
  talk(f);
  await play(f);
  await choose(f, "Could you store some equipment for me?");
  assert.equal(await play(f), null, "the chat ends");
  assert.deepEqual(f.lines, [GREETING, "Could you store some equipment for me?",
    "I suppose I could keep hold of a net and a few empty jars for you. Just give me what you want me to hold."]);
  // play() has already processed the tick after the chat closed.
  assert.equal(f.player.getInterfaceId(), 661, "his equipment storage (the transcript's open_interface Kzan6f)");
});

async function send(f, packet) {
  await f.connection.dispatch([packet]);
  f.connection.processTurnPackets();
}

async function menu(f) {
  f.player.setAttribute(TAUGHT, true);
  talk(f);
  await play(f);
  await choose(f, MORE);
  const pending = MultiChatboxPrompt.getPending(f.player);
  assert.ok(pending?.options.includes(SCROLL_OPTION));
  return { type: "dialogue_continue", widgetId: MultiChatboxPrompt.OPTIONS_WIDGET_ID,
    childIndex: pending.options.indexOf(SCROLL_OPTION) + 1 };
}

for (const separate of [false, true]) {
  test(separate ? "queued scroll pick from another connection" : "queued More and scroll pick on page one", async t => {
    const f = fixture(t);
    if (separate) {
      const pick = await menu(f);
      await f.connection.dispatch([pick]);
      await menu({ ...f, connection: secondConnection(f) });
    } else {
      f.player.setAttribute(TAUGHT, true);
      talk(f);
      assert.equal((await play(f)).options[4], MORE);
      await f.connection.dispatch([5, 1].map(childIndex => ({
        type: "dialogue_continue", widgetId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex,
      })));
    }
    f.connection.processTurnPackets();
    const pending = await play(f);
    assert.equal(held(f, core.ItemIdentifiers.IMPLING_SCROLL), 0);
    assert.equal(pending?.options[0], SCROLL_OPTION);
    await choose(f, SCROLL_OPTION);
    await play(f);
    assert.equal(held(f, core.ItemIdentifiers.IMPLING_SCROLL), 1);
  });
}

test("a same-group remount survives a stale Elnock selection", async t => {
  const f = fixture(t);
  const pick = await menu(f);
  const sender = f.player.getPacketSender(), target = (162 << 16) | 568;
  sender.sendSubInterface(target, 219, 0);
  const replacement = sender.getSubInterfaceAt(target);
  await send(f, pick);
  assert.equal(sender.getSubInterfaceAt(target), replacement);
  assert.equal(held(f, core.ItemIdentifiers.IMPLING_SCROLL), 0);
});

test("instant and held text and amount replies belong to the covering prompt", async t => {
  for (const number of [true, false]) for (const heldOpen of [true, false]) {
    const f = fixture(t);
    const pick = await menu(f);
    const sender = f.player.getPacketSender();
    let result;
    const action = { execute(value) { result = value; } };
    if (number) {
      f.player.setEnteredAmountAction(action);
      sender.sendEnterAmountPrompt("How many?");
    } else {
      f.player.setEnteredSyntaxAction(action);
      sender.sendEnterInputPrompt("Which?");
    }
    if (heldOpen) core.TaskManager.process();
    await send(f, number ? { type: "dialogue_amount", amount: 3 } : { type: "dialogue_input", value: "hello" });
    assert.equal(result, number ? 3 : "hello");
    await send(f, pick);
    assert.equal(f.manager.isActive(), false);
    assert.equal(MultiChatboxPrompt.getPending(f.player), null);
    await menu(f);
  }
});

test("a competing busy write and an unwatched bot modal retire only the covered menu", async t => {
  for (const kind of ["packed", "bit", "bot", "move", "walk", "escape"]) {
    const f = fixture(t);
    if (kind === "bot") f.player.setPlayerBot(true);
    const pick = await menu(f);
    const sender = f.player.getPacketSender();
    if (kind === "packed") sender.sendConfig(3077, sender.getVarp(3077));
    if (kind === "bit") sender.sendVarbit(12393, 1);
    if (kind === "bot") {
      assert.ok(f.player.isUnwatchedBot());
      sender.sendInterface(540);
      f.player.setInterfaceId(-1);
    }
    if (kind === "move") f.player.moveTo(f.player.getLocation().clone());
    if (kind === "walk") await send(f, { type: "move", worldX: AT[0] + 2, worldY: AT[1], modifierFlags: 0 });
    if (kind === "escape") await send(f, { type: "interface_close" });
    await send(f, pick);
    assert.equal(f.manager.isActive(), false, kind);
    assert.equal(MultiChatboxPrompt.getPending(f.player), null, kind);
    if (kind === "bit") assert.equal(sender.getVarbit(12393), 1);
  }
});

test("Inventory with an occupied slot leaves Elnock usable by each player", async t => {
  const a = fixture(t), b = fixture(t);
  for (const f of [a, b]) {
    f.player.getInventory().adds(core.ItemIdentifiers.COINS, 1);
    await menu(f);
    await send(f, { type: "widget_action", widgetId: (161 << 16) | 62, groupId: 161, childId: 62, buttonNum: 1 });
  }
  core.TaskManager.process();
  for (const f of [a, b]) {
    await choose(f, SCROLL_OPTION);
    await play(f);
    assert.equal(held(f, core.ItemIdentifiers.IMPLING_SCROLL), 1);
  }
});

async function askQuantity(f) {
  f.player.getInventory().adds(core.ItemIdentifiers.COINS, 6000);
  await menu(f);
  await choose(f, "Can I buy a few impling jars?");
  for (let i = 0; i < 10 && !f.player.getEnteredAmountAction(); i++) {
    if (f.manager.getCurrent()?.getText?.()) await nextLine(f);
    else core.TaskManager.process();
  }
  assert.ok(f.player.getEnteredAmountAction());
}

test("the sale checks the quoted coin slot and a fresh payment succeeds", async t => {
  for (const swap of [true, false]) {
    const f = fixture(t);
    await askQuantity(f);
    await send(f, { type: "dialogue_amount", amount: 2 });
    core.TaskManager.process();
    await nextLine(f);
    core.TaskManager.process();
    if (swap) f.player.getInventory().setItem(0, new core.Item(core.ItemIdentifiers.COINS, 6000));
    await choose(f, "Yes");
    assert.equal(held(f, core.ItemIdentifiers.COINS), swap ? 6000 : 2000);
    assert.equal(held(f, core.ItemIdentifiers.IMPLING_JAR), swap ? 0 : 2);
  }
});

test("a replacement dialogue or modal survives the one tick before Exchange", async t => {
  for (const kind of ["modal", "talk", "move", "escape", "stop"]) {
    const f = fixture(t);
    f.player.setAttribute(TAUGHT, true);
    talk(f);
    await play(f);
    await choose(f, "Can I trade some jarred implings please?");
    for (let i = 0; i < 8 && f.manager.getCurrent(); i++) await nextLine(f);
    assert.ok(!f.manager.getCurrent());
    if (kind === "modal") f.player.getPacketSender().sendInterface(683);
    if (kind === "talk") talk(f);
    if (kind === "move") f.player.moveTo(f.player.getLocation().clone());
    if (kind === "escape") await send(f, { type: "interface_close" });
    if (kind === "stop") PM.emitServerShutdown({ stopCalledOff: true });
    core.TaskManager.process();
    assert.equal(f.player.getInterfaceId(), kind === "modal" ? 683 : -1, kind);
    if (kind === "talk") assert.equal(f.manager.getCurrent()?.getText(), GREETING);
  }
});

test("logout and a called-off stop discard the sale prompt and delayed answer", async t => {
  for (const logout of [true, false]) {
    const f = fixture(t);
    await askQuantity(f);
    const stale = f.player.getEnteredAmountAction();
    if (logout) {
      f.player.saveLast = () => {};
      f.player.onLogout();
    } else PM.emitServerShutdown({ stopCalledOff: true });
    assert.ok(!f.player.getEnteredAmountAction());
    stale.execute(2);
    core.TaskManager.process();
    assert.ok(!f.manager.isActive());
    assert.equal(held(f, core.ItemIdentifiers.COINS), 6000);
    if (!logout) await menu(f);
  }
});

function actionButton(groupId, childId) {
  return { type: "widget_action", widgetId: (groupId << 16) | childId, groupId, childId, slot: 0, buttonNum: 1 };
}

function openTrade(f) {
  PM.emitNpcInteraction({ player: f.player, npc: f.npc, npcId: ELNOCK, action: "Trade",
    clickType: f.npc.getCurrentDefinition(f.player).getActions().indexOf("Trade") + 1, handled: false });
}

for (const mode of ["unchanged", "reopened", "reopened with fresh selection"]) {
  test(`queued Trade on ${mode} panel`, async t => {
    const f = fixture(t);
    const { BABY_IMPLING_JAR, IMPLING_JAR } = core.ItemIdentifiers;
    for (let i = 0; i < 2; i++) f.player.getInventory().adds(BABY_IMPLING_JAR, 1);
    openTrade(f);
    const mount = () => f.player.getPacketSender().getSubInterfaceAt((161 << 16) | 16);
    const original = mount();
    assert.equal(original.groupId, 540);
    const select = { ...actionButton(540, 4), slot: 9 };
    await f.connection.dispatch([select, actionButton(540, 7)]);
    const unchanged = mode === "unchanged";
    if (!unchanged) openTrade(f);
    assert.equal(mount() === original, unchanged);
    if (mode === "reopened with fresh selection") {
      await send({ ...f, connection: secondConnection(f) }, { ...select });
      assert.equal(f.player.getAttribute("impetuous-impulses:elnex"), 4);
    }
    f.connection.processTurnPackets();
    assert.equal(f.player.getAttribute("impetuous-impulses:elnex"), mode === "reopened" ? 0 : 4);
    assert.equal(held(f, BABY_IMPLING_JAR), unchanged ? 1 : 2);
    assert.equal(held(f, IMPLING_JAR), unchanged ? 3 : 0);
  });
}

function secondConnection(f) {
  const connection = new ClientConnection(f.player.getSession().getChannel());
  connection.player = f.player;
  return connection;
}

async function finishPurchase(f) {
  await send(f, { type: "dialogue_amount", amount: 1 });
  core.TaskManager.process();
  if (f.manager.getCurrent()) await nextLine(f);
  core.TaskManager.process();
  if (MultiChatboxPrompt.getPending(f.player)) await choose(f, "Yes");
}

for (const [name, packet] of [["prayer", actionButton(541, 9)], ["quick prayer", actionButton(541, 4)],
  ["emote button", actionButton(216, 2)], ["emote packet", { type: "emote", index: 0, loop: false }]]) {
  for (const delay of [false, true]) {
    test(`${name} interrupts a jar sale before a${delay ? " next-tick" : "n instant"} reply`, async t => {
      const f = fixture(t);
      await askQuantity(f);
      await send(f, packet);
      if (delay) core.TaskManager.process();
      await finishPurchase(f);
      assert.equal(held(f, core.ItemIdentifiers.COINS), 6000);
      assert.equal(held(f, core.ItemIdentifiers.IMPLING_JAR), 0);
      assert.ok(!f.player.getEnteredAmountAction());
    });
  }
}

test("occupied Inventory leaves a jar purchase usable", async t => {
  const f = fixture(t);
  await askQuantity(f);
  await send(f, actionButton(161, 62));
  await finishPurchase(f);
  assert.equal(held(f, core.ItemIdentifiers.COINS), 4000);
  assert.equal(held(f, core.ItemIdentifiers.IMPLING_JAR), 1);
});

test("malformed daily jar counts cannot authorize a purchase", t => {
  const { player } = fixture(t);
  const sales = require("../plugins/minigames/impetuousimpulses/JarSales.ImpetuousImpulses")._test;
  const day = new Date().toISOString().slice(0, 10);
  for (const count of [JSON.parse('{"toString":null}'), [1], true, null, "", " ", -1, 1.5, Infinity, 11, "1e99"]) {
    player.setAttribute(sales.BOUGHT_ATTRIBUTE, { day, count });
    assert.equal(sales.remaining(player), 0);
  }
  for (const invalid of [false, {}, { day: "2000-02-31", count: 1 }, { day: "2999-01-01", count: 1 }]) {
    player.setAttribute(sales.BOUGHT_ATTRIBUTE, invalid);
    assert.equal(sales.remaining(player), 0);
  }
  player.setAttribute(sales.BOUGHT_ATTRIBUTE, { day, count: "9" });
  assert.equal(sales.remaining(player), 1);
});

for (const widget of [false, true]) test("a queued greeting " + (widget ? "button" : "Continue") + " cannot advance a new greeting", async t => {
  const f = fixture(t);
  f.player.setAttribute(TAUGHT, true);
  talk(f);
  const sender = f.player.getPacketSender();
  const mount = () => sender.getSubInterfaceAt((162 << 16) | 568);
  const original = mount();
  assert.ok(original);
  const click = widget ? actionButton(original.groupId, 5)
    : { type: "dialogue_continue", widgetId: (original.groupId << 16) | 5, childIndex: -1 };
  await f.connection.dispatch([click]);
  talk(f);
  const fresh = mount();
  assert.ok(fresh && fresh !== original);
  f.connection.processTurnPackets();
  assert.equal(mount(), fresh);
  assert.equal(f.manager.getCurrent()?.getText(), GREETING);
  await send(f, { ...click });
  assert.notEqual(mount(), fresh);
  if (!widget) assert.ok((await play(f)).options.includes(MORE));
});

test("covering panels survive an old scroll selection and a fresh menu still works", async t => {
  for (const group of [84, 12, 335, 270]) {
    const f = fixture(t);
    const pick = await menu(f);
    if (group === 84) await send(f, { ...actionButton(387, 1), simple: true });
    else f.player.getPacketSender().sendInterface(group);
    assert.equal(f.player.getInterfaceId(), group);
    await send(f, pick);
    assert.equal(f.player.getInterfaceId(), group);
    assert.equal(held(f, core.ItemIdentifiers.IMPLING_SCROLL), 0);
    f.player.closeInterruptibleInterfaces();
    await menu(f);
    await choose(f, SCROLL_OPTION);
    await play(f);
    assert.equal(held(f, core.ItemIdentifiers.IMPLING_SCROLL), 1);
  }
});

for (const [from, to] of [["menu", "recharge"], ["recharge", "menu"], ["recharge", "recharge"]]) {
  for (const kind of ["continue", "button", "dismiss"]) {
    test(`queued ${kind} from ${from} leaves a new ${to} usable`, async t => {
      const f = fixture(t), I = core.ItemIdentifiers;
      const elnock = require("../plugins/minigames/impetuousimpulses/Elnock.ImpetuousImpulses");
      const ids = [I.JAR_GENERATOR, I.ESSENCE_IMPLING_JAR, I.ESSENCE_IMPLING_JAR, I.ESSENCE_IMPLING_JAR,
        I.ECLECTIC_IMPLING_JAR, I.ECLECTIC_IMPLING_JAR, I.NATURE_IMPLING_JAR];
      ids.forEach((id, slot) => f.player.getInventory().setItem(slot, new core.Item(id, 1)));
      const open = async page => {
        if (page === "menu") return menu({ ...f, connection: secondConnection(f) });
        assert.ok(elnock.trade(f.player, "generator"));
        return { type: "dialogue_continue", widgetId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: 1 };
      };
      const pick = await open(from);
      const packet = slot => kind === "continue" ? { ...pick, childIndex: slot }
        : { ...actionButton(219, 1), slot, buttonNum: kind === "button" ? 2 : 1 };
      await f.connection.dispatch([packet(1)]);
      const fresh = await open(to);
      const mount = () => f.player.getPacketSender().getSubInterfaceAt((162 << 16) | 568);
      const replacement = mount();
      f.connection.processTurnPackets();
      assert.equal(held(f, I.NATURE_IMPLING_JAR), 1);
      assert.equal(mount(), replacement);
      assert.ok(MultiChatboxPrompt.getPending(f.player));
      await send(f, packet(fresh.childIndex));
      await play(f);
      assert.equal(held(f, I.NATURE_IMPLING_JAR), to === "menu" ? 1 : 0);
      assert.equal(held(f, I.IMPLING_SCROLL), to === "menu" ? 1 : 0);
    });
  }
}

test("only the shared prompt handles queued choices across Elnock menu pages", async t => {
  const f = fixture(t), other = { ...f, connection: secondConnection(f) };
  const observed = [];
  PM.createApi("Elnock input observer").onCustomEvent("player:input", input => {
    if (input.player === f.player && input.clickedMount?.groupId === 219) observed.push(!!input.handled);
  });
  for (const scrollFirst of [true, false]) {
    const first = async () => {
      f.player.setAttribute(TAUGHT, true);
      talk(other);
      await play(other);
      return { type: "dialogue_continue", widgetId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: 5 };
    };
    const pick = scrollFirst ? await menu(other) : await first();
    await f.connection.dispatch([pick]);
    if (scrollFirst) await first();
    else await menu(other);
    observed.length = 0;
    f.connection.processTurnPackets();
    assert.deepEqual(observed, [false]);
    assert.equal(held(f, core.ItemIdentifiers.IMPLING_SCROLL), 0);
    assert.ok(MultiChatboxPrompt.getPending(f.player).options.includes(scrollFirst ? MORE : SCROLL_OPTION));
  }
});
