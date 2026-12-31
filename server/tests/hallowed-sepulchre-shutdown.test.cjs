process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
require("./helpers/isolated-plugin-runtime.cjs")("hallowed-sepulchre-shutdown");
require("./helpers/clean-hook-log.cjs");
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, beforeEach, afterEach, test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { World } = require("../dist/game/World");
const { GameEngine } = require("../dist/game/GameEngine");
const { GameConstants } = require("../dist/game/GameConstants");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");

const Run = require("../plugins/minigames/hallowedsepulchre/Run.HallowedSepulchre");
const Common = require("../plugins/minigames/hallowedsepulchre/Common.HallowedSepulchre");
let core, engine, exit;
let next = 0;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  require("./helpers/without-tutorial-island.cjs")();
  new NpcDefinitionLoader().load();
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  core.RegionManager.init();
  PM.emitServerStartup({});
  engine = new GameEngine();
  engine.scheduleNextRun = () => {}; // ticks are driven by hand
});
beforeEach((t) => {
  // The process lives on here after a stop, so it may not end and the world keeps its objects and NPCs.
  exit = t.mock.method(process, "exit", () => {});
  t.mock.method(core.ObjectManager, "removePluginObjects", () => 0);
  t.mock.method(PM, "removeUnownedPluginNpcs", () => 0);
});
afterEach(async () => {
  goOn();
  for (const player of [...World.getPlayers()]) if (player) await leave(player);
  await saves().flush();
});

const saves = () => GameConstants.PLAYER_PERSISTENCE;
const ticks = async (n) => { for (let i = 0; i < n; i++) await engine.run(); };
const count = ({ player }, id) => player.getInventory().getAmount(id);

/** After a stop: the world goes on. */
function goOn() {
  Server.shuttingDown = false;
  saves().resumeSaves();
}

async function leave(player) {
  player.getSession().getChannel().close();
  for (let i = 0; i < 200 && player.isRegistered(); i++) { player.getCombat().reset(); await engine.run(); }
  assert.equal(player.isRegistered(), false);
}

function connect(name, save) {
  const listeners = [];
  const connection = new ClientConnection({
    kind: "test", remoteAddress: "127.0.0.1", readyState: 1, connected: true,
    isOpen() { return this.readyState === 1; },
    send() { return true; }, onData() {}, onError() {}, onClose(listener) { listeners.push(listener); },
    close() {
      if (this.readyState !== 1) return;
      this.readyState = 3;
      this.connected = false;
      for (const listener of listeners) listener(1006, "");
    },
    disconnect() { this.close(); },
  });
  connection.pending = {
    username: name, credentialName: name, isNewLoginAccount: !save, profile: "main",
    passwordHash: "x", save, loginTokens: null, reconnect: false,
  };
  connection.enterWorld(0, 0);
  return { name, connection, player: connection.player };
}

async function enter() {
  const at = Common.data.lobby.exitTile;
  const client = connect(`activity${next++}`, null);
  const { player } = client;
  player.getSkillManager().setMaxLevels(core.Skill.HITPOINTS, 80, false).setCurrentLevel(core.Skill.HITPOINTS, 80, false);
  PM.emitCustomEvent("account:skip-onboarding", { player });
  core.RegionManager.loadMapFiles(at[0], at[1], true);
  player.moveTo(new core.Location(...at));
  player.needsPlacement = false;
  await new Promise((resolve) => setImmediate(resolve));
  player.getPacketSender().sendInterfaceRemoval();
  player.getInventory().resetItems();
  player.getEquipment().resetItems();
  await ticks(2);
  return client;
}

async function until(done, what, limit = 20) {
  for (let i = 0; i < limit && !done(); i++) await ticks(1);
  assert.ok(done(), what);
}
async function stopAndLogIn({ name, player }) {
  await Server.gracefulShutdown("test");
  assert.equal(exit.mock.callCount(), 1);
  assert.equal(saves().listSnapshots(name, 1)[0].reason, "shutdown");
  const saved = saves().load(name);
  goOn();
  await leave(player);
  const back = connect(name, saved);
  back.player.needsPlacement = false;
  await ticks(3);
  return back;
}

test("Sepulchre shutdown saves the lobby, cancellation keeps the live floor and timer", async (t) => {
  const { data } = Common;
  const client = await enter();
  const { player, name } = client;
  const run = Run.start(player, 0);
  t.after(() => run.finish());
  await until(() => run.running, "entered the first floor");
  const area = run.area, tile = player.getLocation().clone(), remaining = run.remaining;
  const sender = player.getPacketSender();
  play(player);
  assert.ok(sender.isSubInterfaceOpen(data.interfaces.overlay));
  const cancelled = [];
  const failure = new Error("cancel after the snapshot");
  const report = console.error;
  const log = t.mock.method(console, "error", (...args) => {
    if (args[1] !== failure) report(...args);
  });
  try {
    await Server.gracefulShutdown("test", "exit", {
      afterPersist() { throw failure; },
      onCancelled(reason) { cancelled.push(reason); },
    });
  } finally {
    log.mock.restore();
  }
  assert.match(cancelled.join(), /cancel after the snapshot/);
  assert.equal(exit.mock.callCount(), 0);
  const lobby = new core.Location(...data.lobby.exitTile);
  const saved = saves().load(name);
  assert.ok(saved.getPosition().equals(lobby));
  assert.equal(saved.attributes[data.attributes.return], undefined);
  assert.equal(Run.runOf(player), run);
  assert.equal(run.area, area);
  assert.ok(player.getLocation().equals(tile));
  await ticks(1);
  assert.equal(run.remaining, remaining - 1);
  const back = await stopAndLogIn(client);
  assert.ok(back.player.getLocation().equals(lobby));
  assert.equal(Run.runOf(back.player), null);
  assert.equal(Run.runOf(player), null);
  assert.ok(area.isDestroyed());
  assert.equal(sender.isSubInterfaceOpen(data.interfaces.overlay), false);
});

for (const floor of [1, 2]) test("Sepulchre interrupted descent at +2 on floor " + floor, async () => {
  const client = await enter(), { player, name } = client;
  const lobby = player.getLocation().clone(), outside = player.getArea();
  const run = Run.start(player, 0);
  if (floor === 2) {
    await ticks(8);
    run.descend(2);
  }
  await ticks(2);
  const area = run.area;
  assert.ok(area && player.getArea() === area && area.contains(player.getLocation()));
  assert.equal(run.floorNumber, floor);
  assert.ok(!run.traps);
  player.getMovementQueue().setBlockMovement(true);
  await ticks(6);
  assert.ok(player.getArea() === outside && player.getLocation().equals(lobby));
  assert.ok(player.getMovementQueue().isMovementBlocked());
  assert.ok(area.isDestroyed());
  assert.equal(Run.runOf(player), null);
  saves().save(player, "autosave");
  await saves().flush();
  assert.ok(saves().load(name).getPosition().equals(lobby));
  const back = await stopAndLogIn(client);
  assert.ok(back.player.getLocation().equals(lobby) && back.player.getArea() === outside);
});

function play(player) {
  player.getPacketSender().forgetClosedSubInterfaces();
  player.getDialogueManager().refreshCurrent();
  PM.emitCustomEvent("gameframe:ready", { player });
}

function stranger(player, clickType) {
  const npc = core.NPC.create(9639, player.getLocation().clone());
  assert.ok(PM.emitNpcInteraction({ player, npc, npcId: 9639, clickType, handled: false,
    definition: { getName: () => "Mysterious Stranger", getActions: () => ["Talk-to", null, "Trade", "Collect", "Exchange"] } }));
}

async function send(connection, ...packets) {
  await connection.dispatch(packets);
  connection.processTurnPackets();
}

const amount = () => ({ type: "dialogue_amount", amount: 2 });
async function exchange() {
  const client = await enter(), { player } = client;
  player.getInventory().add(new core.Item(24719, 10), false);
  stranger(player, 5);
  const arm = () => {
    PM.emitInterfaceActionClick({ player, buttonId: core.CacheDefinitions.getComponentId("hallowed_tool_side:token"),
      action: 3, opId: 3, handled: false });
    assert.ok(player.getEnteredAmountAction());
  };
  return { ...client, arm };
}

test("Sepulchre queued amounts cannot answer new, foreign or previously absent prompts", async () => {
  const client = await exchange(), { player, connection, arm } = client;
  let received = 0;
  const foreign = () => player.setEnteredAmountAction({ execute(n) { received += n; } });
  for (const [first, second] of [[arm, arm], [arm, foreign], [foreign, arm], [() => {}, arm]]) {
    first();
    await connection.dispatch([amount()]);
    second();
    const current = player.getEnteredAmountAction(), before = count(client, 24719);
    connection.processTurnPackets();
    assert.ok(player.getEnteredAmountAction() === current);
    assert.equal(count(client, 24719), before);
    await send(connection, amount());
    assert.equal(count(client, 24719), before - (second === arm ? 2 : 0));
    assert.equal(received, 2 * (second === foreign ? 1 : 0));
    received = 0;
  }
});

test("Sepulchre an intervening chatbox invalidates Store-X across Play", async () => {
  const client = await exchange(), { player, connection, arm } = client;
  for (const id of [217, 229, 231, 193, 219, 270]) {
    arm();
    await connection.dispatch([amount()]);
    player.getPacketSender().sendChatboxInterface(id, true);
    play(player);
    connection.processTurnPackets();
    assert.equal(count(client, 24719), 10, String(id));
  }
  arm();
  await send(connection, amount());
  assert.equal(count(client, 24719), 8);
});

const reply = (group, child) => ({ type: "dialogue_continue", widgetId: group << 16 | child, childIndex: group === 193 ? 0 : -1 });
const click = (groupId, childId) => ({ type: "widget_action", groupId, childId, widgetId: groupId << 16 | childId, buttonNum: 1, slot: -1 });

for (const tick of [false, true]) test("Sepulchre replaced lines reject queued replies " + (tick ? "next tick" : "immediately"), async () => {
  const { player, connection } = await enter();
  const sender = player.getPacketSender();
  let answers = 0;
  const done = () => answers++;
  for (const [group, child, open] of [
    [229, 4, () => Common.box(player, "Line", done)],
    [231, 5, () => Common.npcChat(player, 9639, "Line", done)],
    [193, 0, () => Common.itemBox(player, 995, "Line", done)],
  ]) {
    for (const packet of [reply(group, child), click(group, child), { ...click(group, child), widgetId: undefined }]) {
      open();
      await connection.dispatch([packet]);
      open();
      const before = answers;
      if (tick) await ticks(1);
      else connection.processTurnPackets();
      assert.equal(answers, before);
      assert.ok(sender.isChatboxInterface(group));
      await send(connection, reply(group, child));
      assert.equal(answers, before + 1);
    }
  }
});

test("Sepulchre malformed Stranger replies never grant shards", async () => {
  const client = await enter(), { player, connection } = client;
  stranger(player, 1);
  await connection.dispatch([reply(231, 5)]);
  stranger(player, 1);
  connection.processTurnPackets();
  assert.equal(count(client, 24709), 0);
  for (const packet of [reply(231, 0), reply(231, 999), { ...reply(231, 5), childIndex: 42 }, { ...click(231, 5), slot: 0 },
    { ...click(231, 5), widgetId: 219 << 16 | 1 }, { ...click(219, 1), widgetId: 231 << 16 | 5 },
    click(239, 15), click(161, 62)]) {
    await send(connection, packet);
    assert.equal(count(client, 24709), 0);
    assert.ok(player.getPacketSender().isChatboxInterface(231));
    assert.ok(!player.getAttribute(Common.data.attributes.tutorial));
  }
  await send(connection, { ...reply(231, 5), childIndex: 0xffff });
  assert.equal(count(client, 24709), 5);
  assert.ok(player.getAttribute(Common.data.attributes.tutorial));
});

test("Sepulchre Continue leaves an overlaid foreign amount intact", async () => {
  const { player, connection } = await enter();
  let total = 0;
  Common.box(player, "Line", () => total++);
  await connection.dispatch([reply(229, 4)]);
  const action = { execute(n) { total += n; } };
  player.setEnteredAmountAction(action);
  player.getPacketSender().sendEnterAmountPrompt("Amount?");
  connection.processTurnPackets();
  assert.equal(total, 0);
  assert.equal(player.getEnteredAmountAction(), action);
  await send(connection, amount());
  assert.equal(total, 2);
});

test("Sepulchre Play retires old replies and accepts fresh Stranger and statement replies", async () => {
  const client = await enter(), { player, connection } = client;
  let answers = 0;
  Common.box(player, "Old", () => answers++);
  await connection.dispatch([reply(229, 4)]);
  const foreign = new core.DialogueChainBuilder().add(new core.StatementDialogue(0, "Replacement"));
  player.getDialogueManager().startDialogues(foreign, {});
  play(player);
  connection.processTurnPackets();
  assert.ok(player.getPacketSender().isChatboxInterface(229));
  await send(connection, reply(229, 4));
  assert.equal(answers, 0);
  for (const [group, child, open, result] of [
    [231, 5, () => stranger(player, 1), () => count(client, 24709) / 5],
    [229, 4, () => Common.box(player, "Line", () => answers++), () => answers],
  ]) {
    open();
    await connection.dispatch([reply(group, child)]);
    play(player);
    connection.processTurnPackets();
    assert.equal(result(), 0);
    await send(connection, reply(group, child));
    assert.equal(result(), 1);
  }
});

test("Sepulchre worn Book of Balance, Peaceful blessing and Ancient gear exclude restoration", async () => {
  for (const [item, slot, op, loss] of [[3844, 5, 1, 1], [core.ItemIdentifiers.PEACEFUL_BLESSING, 13, 1, 1],
    [12460, 4, 1, 0], [3844, 5, 2, 0], [3844, 5, 3, 0], [null, 5, 1, 0]]) {
    const { player, connection } = await enter();
    const run = Run.start(player, 0);
    await ticks(8);
    player.getEquipment().setItem(1, new core.Item(2412, 1));
    if (item) player.getEquipment().setItem(slot, new core.Item(item, 1));
    player.setRunEnergy(6);
    const hp = player.getHitpoints(), at = player.getLocation();
    const definition = core.ObjectDefinition.forPlayer(38451, player);
    assert.ok(PM.emitObjectInteraction({ player, object: new core.GameObject(38451, at.clone(), 10, 0, run.area), objectId: 38451, clickType: op, definition,
      option: definition.interactions[op - 1], location: { x: at.getX(), y: at.getY(), z: at.getZ() }, handled: false }));
    if (op === 2) await send(connection, { ...reply(219, 1), childIndex: 1 });
    await ticks(4);
    assert.equal(player.getRunEnergy() === 100, !item, String(item));
    assert.equal(hp - player.getHitpoints(), loss);
    if (op !== 1) assert.ok(run.ended);
    await leave(player);
  }
});

// NetworkBuilder resolves event.item from the live slot. Record that shared limit separately.
test("Inventory dispatch supplies the live token or shard even after same-id replacement", async () => {
  for (const swap of [false, true]) {
    const { player, connection } = await enter();
    const run = Run.start(player, 0);
    await ticks(8);
    const bag = player.getInventory(), time = run.remaining;
    for (const itemId of [24719, 24709]) {
      bag.setItem(0, new core.Item(itemId, 1));
      await connection.dispatch([{ type: "inventory_action", widgetId: 149 << 16, slot: 0, itemId, option: "Activate" }]);
      if (swap) bag.setItem(0, new core.Item(itemId, 1));
      connection.processTurnPackets();
      assert.equal(bag.getAmount(itemId), 0);
      assert.equal(run.remaining, time + 100);
    }
    await ticks(3);
    assert.ok(run.ended);
    await leave(player);
  }
});

// The player SDK's Continue and the agent MCP's are the two that press it for somebody.
const Messages = require("../plugins/player-sdk/client/write/Messages.PlayerSdk");
const { createContext } = require("../plugins/agent/mcp/Context.AgentMcp");
const registerDialogueTools = require("../plugins/agent/mcp/Dialogue.AgentMcp");

const CONTINUES = {
  SDK: ({ player, connection }) => () => send(connection, Messages.continueDialogue(player)),
  MCP: ({ player, connection }) => {
    const ctx = createContext(core, { registerTool() {} }), tools = new Map();
    let sent;
    ctx.find = () => player;
    ctx.send = (_player, packet) => { sent = packet; };
    ctx.sleepTicks = () => send(connection, sent);
    ctx.tool = (name, _description, _schema, handler) => tools.set(name, handler);
    registerDialogueTools(ctx);
    return () => tools.get("dialogue_continue")({ player: player.getUsername() });
  },
};

for (const [name, continuing] of Object.entries(CONTINUES)) {
  test(`Sepulchre ${name} Continue advances the Stranger, a statement and a plain item box`, async () => {
    const client = await enter(), { player } = client;
    require("../plugins/player-sdk/client/mirror/ClientView.PlayerSdk").track(player, World);
    const press = continuing(client);
    stranger(player, 1);
    await press();
    assert.equal(count(client, 24709), 5);
    let answers = 0;
    Common.box(player, "Line", () => answers++);
    await press();
    assert.equal(answers, 1);
    Common.itemBox(player, 995, "Line", () => answers++);
    await press();
    assert.equal(answers, 2);
  });

  test(`Sepulchre ${name} Continue never answers an item box with buttons`, async () => {
    const client = await enter(), { player, connection } = client;
    require("../plugins/player-sdk/client/mirror/ClientView.PlayerSdk").track(player, World);
    const press = continuing(client), picks = [];
    player.getDialogueManager().startDialogues(new core.DialogueChainBuilder()
      .add(new core.ItemStatementDialogue(0, 995, "Search it?", ["No", "Yes"], (slot) => picks.push(slot))));
    await press();
    assert.deepEqual(picks, []);
    assert.ok(player.getPacketSender().isChatboxInterface(193));
    await send(connection, { ...reply(193, 0), childIndex: 1 });
    assert.deepEqual(picks, [1]);
  });
}

const { decodeClientPackets } = require("../dist/net/protocol/ClientProtocol");
const frame = (client, hex) => send(client.connection, ...decodeClientPackets(Buffer.from(hex, "hex")));
const CLOSE = "37";
const WINDOWS = [
  ["equipment stats", () => "5b01830001ffffffff01"],
  ["All Settings", () => "5b00740020ffffffff01"],
  ["the XP drops setup", () => `5b${core.CacheDefinitions.getComponentId("orbs:xp_drops").toString(16).padStart(8, "0")}ffffffff02`],
];
async function onFloor(t) {
  const client = await enter(), { player } = client;
  // The first of the floor's four layouts, whose start has open ground to the south.
  const random = t.mock.method(Math, "random", () => 0);
  const run = Run.start(player, 0);
  await ticks(9);
  random.mock.restore();
  player.getEquipment().setItem(1, new core.Item(2412, 1));
  player.setRunEnergy(6);
  const obelisk = (clickType) => {
    const at = player.getLocation(), definition = core.ObjectDefinition.forPlayer(38451, player);
    PM.emitObjectInteraction({ player, object: new core.GameObject(38451, at.clone(), 10, 0, run.area), objectId: 38451, clickType,
      definition, option: definition.interactions[clickType - 1], location: { x: at.getX(), y: at.getY(), z: at.getZ() }, handled: false });
  };
  return { ...client, run, obelisk };
}

for (const [name, open] of WINDOWS) test(`Sepulchre ${name} stops neither a talk, the exit question nor the obelisk`, async (t) => {
  const talk = await enter();
  stranger(talk.player, 1);
  await frame(talk, open());
  assert.ok(talk.player.getInterfaceId() > 0);
  await send(talk.connection, reply(231, 5));
  assert.equal(count(talk, 24709), 5);

  const client = await onFloor(t), { player, connection, run, obelisk } = client;
  obelisk(1);
  await frame(client, open());
  assert.ok(player.getInterfaceId() > 0);
  await frame(client, CLOSE);
  await ticks(4);
  assert.equal(player.getRunEnergy(), 100);
  obelisk(2);
  await frame(client, open());
  await send(connection, { ...reply(219, 1), childIndex: 1 });
  await ticks(4);
  assert.ok(run.ended);
});

test("Sepulchre a walked step does not cancel the obelisk", async (t) => {
  const { player, connection, obelisk } = await onFloor(t);
  const from = player.getLocation().clone();
  obelisk(1);
  await send(connection, Messages.walk(from.getX(), from.getY() - 1));
  await ticks(4);
  assert.ok(!player.getLocation().equals(from));
  assert.equal(player.getRunEnergy(), 100);
});

test("Sepulchre a reply leaves an open bank alone", async () => {
  const client = await enter(), { player, connection } = client;
  stranger(player, 1);
  player.getBank(0).open();
  await send(connection, reply(231, 5));
  assert.equal(count(client, 24709), 0);
  assert.equal(player.getInterfaceId(), core.Bank.MAIN_INTERFACE_ID);
});
