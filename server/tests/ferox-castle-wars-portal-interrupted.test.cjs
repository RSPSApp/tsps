// Run after `yarn build`: node --test tests/ferox-castle-wars-portal-interrupted.test.cjs
//
// Real turn packets with every plugin loaded. Interruption behaviour is a TSPS safety rule.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { BUSY_VARBIT } = require("../plugins/areas/ferox/Common.FeroxEnclave");

const { decodeClientPacket, decodeClientPackets } = require("../dist/net/protocol/ClientProtocol");
const { World } = require("../dist/game/World");
const { CustomInterfaceRegistry } = require("../dist/game/interfaces/CustomInterfaceRegistry");
const { ItemOnGroundManager } = require("../dist/game/entity/impl/grounditem/ItemOnGroundManager");

const PORTAL = 30386;
const INVENTORY_WIDGET = 149 << 16;
const STATEMENT_CONTINUE = (229 << 16) | 2;
const RING_MENU = "Where would you like to teleport to?";

let core;
let next = 7600;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PluginManager.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PluginManager.getCoreApi();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(3146, 3638);
  PluginManager.emitServerStartup({});
});
after(() => PluginManager.emitServerShutdown({}));

function portalBones() {
  return World.getItems().filter(x => !x.isStaticSpawn() && x.getItem().getId() === core.ItemIdentifiers.BONES
    && x.getPosition().getX() === 3147 && x.getPosition().getY() === 3638);
}
after(() => assert.equal(portalBones().length, 0));

/** A player who has clicked the portal and, for "question", continued past its warning. */
async function atPortal(t, stage) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername("portal" + p.getIndex());
  p.setRegistered(true);
  p.setLocation(new core.Location(3146, 3637, 0));
  p.needsPlacement = false;
  const connection = new ClientConnection(channel);
  connection.player = p;
  t.after(() => {
    if (p.getHitpoints() <= 0) {
      for (let i = 0; i < 6 && p.getHitpoints() <= 0; i++) core.TaskManager.process();
      const piles = portalBones().filter(x => x.getOwner() === p.getUsername());
      for (const pile of piles) ItemOnGroundManager.deregister(pile);
      ItemOnGroundManager.process();
      assert.ok(p.getHitpoints() > 0);
      assert.equal(piles.length, 1);
    }
    PluginManager.emitPlayerLogout({ player: p, username: p.getUsername() });
    p.setRegistered(false);
    core.TaskManager.cancelTasks(p.getIndex());
    core.TaskManager.cancelTasks(p);
  });
  const { RING_OF_DUELING_8_, VARROCK_TELEPORT } = core.ItemIdentifiers;
  p.getInventory().add(new core.Item(RING_OF_DUELING_8_, 1), false);
  p.getInventory().add(new core.Item(VARROCK_TELEPORT, 1), false);

  let ticks = 0;
  let busy = [];
  const sender = p.getPacketSender();
  const sendVarbit = sender.sendVarbit.bind(sender);
  t.mock.method(sender, "sendVarbit", (id, value) => {
    if (id === BUSY_VARBIT) busy.push([ticks, value]);
    return sendVarbit(id, value);
  });
  /** One server tick: this player's packets are read, then tasks, packets and movement run. */
  const tick = async (packet) => {
    if (packet) await connection.dispatch([packet]);
    core.TaskManager.process();
    connection.processTurnPackets();
    p.getMovementQueue().process();
    core.TaskManager.processWalkTo(p.getIndex());
    ticks++;
  };
  const item = (slot, itemId, option) => ({ type: "inventory_action", slot, itemId, widgetId: INVENTORY_WIDGET, option });
  const f = {
    p, tick, connection, sender, busy,
    rub: item(0, RING_OF_DUELING_8_, "Rub"),
    breakTablet: item(1, VARROCK_TELEPORT, "Break"),
    menu: () => core.MultiChatboxPrompt.getPending(p)?.title,
    /** Sends `packet`, runs eight ticks and gives busy as [ticks after the packet, value]. */
    trace: async (packet) => {
      ticks = 0;
      busy = [];
      await tick(packet);
      for (let i = 0; i < 7; i++) await tick();
      return busy;
    },
  };

  await tick({ type: "object_option", id: PORTAL, x: 3146, y: 3638, clickType: 1 });
  for (let i = 0; i < 5 && !p.getDialogueManager().getCurrent(); i++) await tick();
  assert.ok(p.getDialogueManager().getCurrent(), "the warning is up");
  f.origin = p.getLocation().clone();
  if (stage === "opening") return f;
  await tick();
  if (stage === "question") {
    await tick({ type: "dialogue_continue", widgetId: STATEMENT_CONTINUE, childIndex: -1 });
    assert.match(f.menu(), /Castle Wars/);
    await tick();
  }

  return f;
}

for (const stage of ["warning", "question"]) {
  test(`a tablet takes over busy at the portal ${stage} until its own landing`, async (t) => {
    const f = await atPortal(t, stage);
    assert.deepEqual(await f.trace(f.breakTablet), [[0, 0], [0, 1], [4, 0]]);
    assert.ok(f.p.getLocation().getY() < 3500, "in Varrock");
  });

  test(`a ring menu replaces the portal ${stage} without inheriting busy`, async (t) => {
    const f = await atPortal(t, stage);
    assert.deepEqual(await f.trace(f.rub), [[0, 0]]);
    assert.equal(f.menu(), RING_MENU);
  });
}

const CHAT = (162 << 16) | 568;
const resume = () => ({ type: "dialogue_continue", widgetId: STATEMENT_CONTINUE, childIndex: -1 });
const yes = () => ({ type: "dialogue_continue", widgetId: core.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: 1 });
const widget = (groupId, childId) => ({ type: "widget_action", groupId, childId,
  widgetId: (groupId << 16) | childId, buttonNum: 1, slot: 1 });
function play(f) {
  f.sender.forgetClosedSubInterfaces();
  f.p.getDialogueManager().refreshCurrent();
  PluginManager.emitCustomEvent("gameframe:ready", { player: f.p });
}

/** The client's own bytes for a button: IF_BUTTONX with no slot and no item. */
function button(group, child, op = 1) {
  return decodeClientPackets(Buffer.from([91, group >> 8, group & 255, child >> 8, child & 255, 255, 255, 255, 255, op]))[0];
}
const WINDOWS = {
  "All Settings": { group: 134, click: () => button(116, 32) },
  "equipment stats": { group: 84, click: () => button(387, 1) },
  "items kept on death": { group: 4, click: () => button(387, 5) },
  "the XP drops setup": { group: 137, click: () => button(160, core.CacheDefinitions.getComponentId("orbs:xp_drops") & 0xffff, 2) },
};
const PANEL = 31999;

/** Enter with a window that lets the player act already up: the warning, the question and the landing all work. */
for (const name of ["All Settings", "a panel that allows play"]) {
  test(`Enter works with ${name} open`, async t => {
    const f = await atPortal(t, "opening");
    await f.tick({ type: "interface_close" });
    f.p.setLocation(new core.Location(3146, 3632, 0));
    f.p.needsPlacement = false;
    await f.tick({ type: "object_option", id: PORTAL, x: 3146, y: 3638, clickType: 1 });
    if (name === "All Settings") await f.tick(WINDOWS[name].click());
    else {
      CustomInterfaceRegistry.register({ groupId: PANEL, widgets: [], lifecycle: { persistOnWorldInteraction: true, blocksGameplay: false } });
      f.sender.sendSubInterface((161 << 16) | 16, PANEL, 0);
      f.p.setInterfaceId(PANEL);
    }
    const open = f.p.getInterfaceId();
    assert.ok(open > 0);
    for (let i = 0; i < 12 && f.sender.getChatboxGroupId() < 0; i++) await f.tick();
    assert.equal(f.sender.getChatboxGroupId(), 229);
    assert.equal(f.p.getInterfaceId(), open);
    await f.tick();
    await f.tick(resume());
    await f.tick(yes());
    assert.ok(f.p.getLocation().getY() < 3100);
  });
}

test("busy starts one tick after Enter and clears once on a double Yes", async t => {
  const f = await atPortal(t, "opening");
  assert.deepEqual(f.busy, []);
  await f.tick();
  assert.deepEqual(f.busy.map(row => row[1]), [1]);
  assert.equal((f.sender.getVarp(3077) >>> 16) & 1, 1);
  await f.tick(resume());
  assert.match(f.menu(), /Castle Wars/);
  await f.connection.dispatch([yes(), yes()]);
  f.connection.processTurnPackets();
  assert.deepEqual(f.busy.map(row => row[1]), [1, 0]);
  assert.ok(f.p.getLocation().getY() < 3100);
});

for (const [child, packed] of [[2, 219 << 16 | 1], [1, 219 << 16 | 2], [1, 229 << 16 | 4], [1, 239 << 16 | 15]]) {
  test(`conflicting widget fields cannot accept 219:${child} with packed ${packed >>> 16}:${packed & 0xffff}`, async t => {
    const f = await atPortal(t, "question");
    const frame = Buffer.alloc(23);
    frame[0] = 251;
    frame[1] = 21;
    frame.writeInt32BE(packed, 2);
    frame.writeUInt16BE(219, 6);
    frame.writeUInt16BE(child, 8);
    frame[12] = frame[13] = 1;
    frame.writeUInt16BE(1, 19);
    frame.writeUInt16BE(65535, 21);
    await f.tick(decodeClientPacket(frame));
    assert.ok(f.p.getLocation().equals(f.origin));
    assert.equal(f.sender.getChatboxGroupId(), 219);
    assert.match(f.menu(), /Castle Wars/);
  });
}

test("re-entry leaves another busy owner alone until it releases", async t => {
  const f = await atPortal(t, "warning");
  const enter = { type: "object_option", id: PORTAL, x: 3146, y: 3638, clickType: 1 };
  f.sender.sendVarbit(BUSY_VARBIT, 1);
  f.sender.sendVarbit(BUSY_VARBIT, 1);
  const writes = f.sender.getBusyWrites();
  await f.tick(enter);
  await f.tick();
  f.sender.closeInterruptibleInterfaces();
  await f.tick();
  assert.equal(f.sender.getVarbit(BUSY_VARBIT), 1);
  assert.equal(f.sender.getBusyWrites(), writes);
  f.sender.sendVarbit(BUSY_VARBIT, 0);
  await f.tick(enter);
  await f.tick();
  assert.equal(f.sender.getChatboxGroupId(), 229);
  assert.equal(f.sender.getVarbit(BUSY_VARBIT), 1);
  await f.tick(resume());
  await f.tick(yes());
  assert.ok(f.p.getLocation().getY() < 3100);
  assert.equal(f.sender.getVarbit(BUSY_VARBIT), 0);
});

test("closing before the first tick never takes busy", async t => {
  const f = await atPortal(t, "opening");
  f.sender.closeInterruptibleInterfaces();
  await f.tick();
  assert.deepEqual(f.busy, []);
});

for (const stage of ["warning", "question"]) {
  const reply = () => stage === "warning" ? resume() : yes();
  for (const [name, interrupt] of Object.entries({
    death: f => f.p.setHitpoints(0),
    force: f => f.p.setForceMovement(new core.ForceMovement(f.origin, new core.Location(2, 0), 0, 300, 1, -1)),
    move: f => f.p.moveTo(f.origin.clone()),
    Escape: f => f.tick({ type: "interface_close" }),
    walk: f => f.tick({ type: "move", worldX: 3146, worldY: 3636, modifierFlags: 0, run: false }),
    run: f => f.tick({ type: "varp_transmit", varpId: 173, value: f.p.isRunningReturn() ? 0 : 1 }),
    emote: f => f.tick({ type: "emote", index: 2 }),
  })) test(`${name} ends the ${stage} before a late reply`, async t => {
    const f = await atPortal(t, stage);
    await interrupt(f);
    await f.tick(reply());
    assert.equal(f.sender.getChatboxGroupId(), -1);
    assert.ok(f.p.getLocation().getY() > 3500);
    assert.equal(f.sender.getVarbit(BUSY_VARBIT), 0);
  });
  test(`Play redraws the ${stage} and only a fresh reply works`, async t => {
    const f = await atPortal(t, stage);
    const old = f.sender.getSubInterfaceAt(CHAT);
    await f.connection.dispatch([reply()]);
    play(f);
    const fresh = f.sender.getSubInterfaceAt(CHAT);
    assert.ok(fresh && fresh !== old);
    f.connection.processTurnPackets();
    assert.equal(f.sender.getSubInterfaceAt(CHAT), fresh);
    await f.tick(widget(161, 62));
    assert.equal(f.sender.getSubInterfaceAt(CHAT), fresh);
    await f.tick(reply());
    if (stage === "warning") await f.tick(yes());
    assert.ok(f.p.getLocation().getY() < 3100);
  });

  for (const released of [true, false]) test(`a movement hold ${released ? "given back" : "still on"} at the ${stage} leaves it answerable, also after Play`, async t => {
    const f = await atPortal(t, stage);
    f.p.getMovementQueue().setBlockMovement(true);
    if (released) f.p.getMovementQueue().setBlockMovement(false);
    await f.tick();
    play(f);
    await f.tick(reply());
    if (stage === "warning") await f.tick(yes());
    assert.ok(f.p.getLocation().getY() < 3100);
    assert.equal(f.sender.getVarbit(BUSY_VARBIT), 0);
  });

  test(`a newer busy write at the ${stage} is left alone and the trip goes on`, async t => {
    const f = await atPortal(t, stage);
    f.sender.sendVarbit(BUSY_VARBIT, 1);
    const writes = f.sender.getBusyWrites();
    await f.tick(reply());
    if (stage === "warning") await f.tick(yes());
    assert.ok(f.p.getLocation().getY() < 3100);
    assert.equal(f.sender.getBusyWrites(), writes);
    assert.equal(f.sender.getVarbit(BUSY_VARBIT), 1);
  });

  for (const name of Object.keys(WINDOWS)) test(`${name} opened at the ${stage} leaves it answerable`, async t => {
    const f = await atPortal(t, stage);
    const box = f.sender.getSubInterfaceAt(CHAT);
    await f.tick(WINDOWS[name].click());
    assert.equal(f.p.getInterfaceId(), WINDOWS[name].group);
    await f.tick();
    assert.equal(f.sender.getSubInterfaceAt(CHAT), box);
    await f.tick(reply());
    if (stage === "warning") await f.tick(yes());
    assert.ok(f.p.getLocation().getY() < 3100);
    assert.equal(f.sender.getVarbit(BUSY_VARBIT), 0);
  });

  for (const amount of [true, false]) test(`an answered ${amount ? "amount" : "text"} prompt leaves the ${stage} answerable`, async t => {
    const f = await atPortal(t, stage);
    const answers = [], action = { execute: value => answers.push(value) };
    if (amount) {
      f.p.setEnteredAmountAction(action);
      f.sender.sendEnterAmountPrompt("How many?");
    } else {
      f.p.setEnteredSyntaxAction(action);
      f.sender.sendEnterInputPrompt("Who?");
    }
    await f.tick(amount ? { type: "dialogue_amount", amount: 7 } : { type: "dialogue_input", value: "abc" });
    assert.deepEqual(answers, [amount ? 7 : "abc"]);
    await f.tick(reply());
    if (stage === "warning") await f.tick(yes());
    assert.ok(f.p.getLocation().getY() < 3100);
  });

  test(`logout retires the ${stage} without moving the saved character`, async t => {
    const f = await atPortal(t, stage);
    const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
    const save = PlayerSave.fromPlayer(f.p);
    assert.ok(save.getPosition().equals(f.p.getLocation()));
    PluginManager.emitPlayerLogout({ player: f.p, username: f.p.getUsername() });
    assert.equal(f.sender.getChatboxGroupId(), -1);
    assert.equal(f.sender.getVarbit(BUSY_VARBIT), 0);
  });
}

for (const packet of [resume, () => widget(229, 4)]) {
  test(`${packet().type} from a retired warning cannot dismiss another statement`, async t => {
    const f = await atPortal(t, "warning");
    await f.connection.dispatch([packet()]);
    f.p.getDialogueManager().startDialogues(new core.DialogueChainBuilder().add(new core.StatementDialogue(0, "Another box")));
    const replacement = f.sender.getSubInterfaceAt(CHAT);
    await f.tick();
    assert.equal(f.sender.getSubInterfaceAt(CHAT), replacement);
    await f.tick(resume());
    assert.equal(f.sender.getChatboxGroupId(), -1);
  });
}

for (const reply of [yes, () => widget(219, 1)]) {
  test(`${reply === yes ? "dialogue_continue" : "widget_action"} leaves a replacement native menu to core`, async t => {
    const f = await atPortal(t, "question");
    const answers = [];
    await f.connection.dispatch([reply()]);
    const native = new core.OptionDialogue(0, { executeOption: n => answers.push(n) }, "First", "Second");
    f.p.getDialogueManager().startDialogues(new core.DialogueChainBuilder().add(native));
    await f.tick();
    assert.deepEqual(answers, []);
    assert.equal(f.p.getDialogueManager().getCurrent(), native);
    await f.tick(reply());
    assert.equal(answers.length, 1);
  });
}

test("Play leaves a replacement creation menu mounted", async t => {
  const f = await atPortal(t, "warning");
  const replacement = f.sender.mountSubInterface(CHAT, 270, 0);
  play(f);
  await f.tick(resume());
  assert.equal(f.sender.getSubInterfaceAt(CHAT), replacement);
});

test("conflicting widget fields cannot continue the warning", async t => {
  const f = await atPortal(t, "warning");
  for (const packet of [{ ...widget(229, 4), childId: 3 }, { ...widget(229, 4), widgetId: 231 << 16 },
    { ...resume(), groupId: 231 }]) {
    await f.tick(packet);
    assert.equal(f.sender.getChatboxGroupId(), 229);
  }
  await f.tick(resume());
  assert.match(f.menu(), /Castle Wars/);
});

test("a cancelled shutdown releases both stages and allows a fresh trip", async t => {
  const { Server } = require("../dist/Server");
  const warning = await atPortal(t, "warning"), question = await atPortal(t, "question");
  let reached = false;
  const exit = t.mock.method(process, "exit", () => {});
  const error = console.error;
  t.mock.method(console, "error", (...args) => {
    if (!String(args[0]).startsWith("[shutdown] afterPersist hook failed")) error(...args);
  });
  await Server.gracefulShutdown("test", "exit", { afterPersist() { reached = true; throw new Error("cancel"); } });
  assert.ok(reached && !Server.isShuttingDown());
  assert.equal(exit.mock.callCount(), 0);
  for (const f of [warning, question]) {
    assert.equal(f.sender.getChatboxGroupId(), -1);
    assert.equal(f.sender.getVarbit(BUSY_VARBIT), 0);
  }
  const fresh = await atPortal(t, "question");
  await fresh.tick(yes());
  assert.ok(fresh.p.getLocation().getY() < 3100);
});

test("completed shutdown closes the warning and question before persistence", async t => {
  const { Server } = require("../dist/Server");
  const warning = await atPortal(t, "warning"), question = await atPortal(t, "question");
  const exit = t.mock.method(process, "exit", () => {});
  const states = [];
  await Server.gracefulShutdown("test", "exit", { afterPersist() {
    for (const f of [warning, question]) states.push([f.sender.getChatboxGroupId(), f.sender.getVarbit(BUSY_VARBIT)]);
  } });
  assert.deepEqual(states, [[-1, 0], [-1, 0]]);
  assert.equal(exit.mock.callCount(), 1);
});
