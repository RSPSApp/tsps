process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
require("./helpers/isolated-plugin-runtime.cjs")("motherlode-sack");
require("./helpers/clean-hook-log.cjs");
require("./helpers/with-hub-plugins.cjs")("interface/LootTracker");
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
const { decodeClientPackets, encodeRunClientScript, encodeWidgetOpenSub } = require("../dist/net/protocol/ClientProtocol");
const { MAX_STACK_AMOUNT } = require("../dist/game/model/container/StackType");
const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
const Mine = require("../plugins/areas/motherlode/State.MotherlodeMine");
const Machine = require("../plugins/areas/motherlode/Machine.MotherlodeMine");

let core, engine, exit, I;
let next = 0;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  require("./helpers/without-tutorial-island.cjs")();
  new NpcDefinitionLoader().load();
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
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

const HUD = (161 << 16) | 8;
const search = async ({ connection }, times = 1) => {
  await connection.dispatch(Array.from({ length: times }, () => ({
    type: "object_option", id: Machine.SACK, x: 3748, y: 5659, clickType: 1,
  })));
  await ticks(7);
};

async function enter(t, sack, x = 3748) {
  const client = connect(`sack${next++}`, null);
  const { player } = client;
  PM.emitCustomEvent("account:skip-onboarding", { player });
  core.RegionManager.loadMapFiles(x, 5658, true);
  player.moveTo(new core.Location(x, 5658, 0));
  player.needsPlacement = false;
  await new Promise((resolve) => setImmediate(resolve));
  const sender = player.getPacketSender();
  sender.sendInterfaceRemoval();
  const inventory = player.getInventory();
  inventory.resetItems();
  const state = Mine.stateOf(player);
  state.sack = sack;
  Mine.syncVarbits(player);
  await ticks(2);
  const sent = t.mock.method(player.getSession(), "sendClientPacket");
  const packets = () => sent.mock.calls.map((call) => call.arguments[0]);
  return { ...client, inventory, state, sender, packets };
}

function tracker(client, items) {
  const source = encodeRunClientScript(7193, [26678, 1, 8, -1]);
  const expected = items === null ? [] : [source,
    ...items.map(([item, amount]) => encodeRunClientScript(7194, [26678, 1, item, amount]))];
  const scripts = client.packets().filter((packet) => packet[0] === source[0]
    && [7193, 7194].includes(packet.readUInt16BE(3)));
  assert.deepEqual(scripts, expected);
}

test("Search from three tiles away groups the actual rewards under one sack key", async (t) => {
  const client = await enter(t, { nugget: 2, mithril: 2, gold: 7, coal: 17 }, 3745);
  await search(client);
  assert.equal(count(client, I.GOLDEN_NUGGET), 2);
  assert.equal(count(client, I.MITHRIL_ORE), 2);
  assert.equal(count(client, I.GOLD_ORE), 7);
  assert.equal(count(client, I.COAL), 17);
  assert.equal(client.sender.getVarbit(Mine.VARBIT_SACK), 0);
  tracker(client, [[I.GOLDEN_NUGGET, 2], [I.COAL, 17], [I.GOLD_ORE, 7], [I.MITHRIL_ORE, 2]]);
});

test("Two clicks leave an overflowing nugget award in the sack and track only the ore", async (t) => {
  const client = await enter(t, { nugget: 3, coal: 1 });
  client.inventory.adds(I.GOLDEN_NUGGET, MAX_STACK_AMOUNT - 1);
  await search(client, 2);
  assert.equal(count(client, I.GOLDEN_NUGGET), MAX_STACK_AMOUNT - 1);
  assert.equal(count(client, I.COAL), 1);
  assert.equal(client.state.sack.nugget, 3);
  assert.equal(client.sender.getVarbit(Mine.VARBIT_SACK), 3);
  tracker(client, [[I.COAL, 1]]);
  client.inventory.delete(I.GOLDEN_NUGGET, 2);
  await search(client);
  assert.equal(count(client, I.GOLDEN_NUGGET), MAX_STACK_AMOUNT);
  assert.equal(Mine.sackTotal(client.state), 0);
});

test("A full pack with a matching nugget stack tracks only the nuggets", async (t) => {
  const client = await enter(t, { nugget: 2, coal: 2 });
  client.inventory.adds(I.GOLDEN_NUGGET, 1);
  client.inventory.adds(I.BUCKET, 27);
  await search(client);
  assert.equal(count(client, I.GOLDEN_NUGGET), 3);
  assert.equal(client.state.sack.coal, 2);
  tracker(client, [[I.GOLDEN_NUGGET, 2]]);
});

function play({ player, sender }) {
  sender.forgetClosedSubInterfaces();
  player.getDialogueManager().refreshCurrent();
  PM.emitCustomEvent("gameframe:ready", { player });
}

test("Play redraws the mine HUD with the remaining count and exit closes the redraw", async (t) => {
  const client = await enter(t, { coal: 104 });
  const { player, sender } = client;
  const original = sender.getSubInterfaceAt(HUD);
  assert.equal(original?.groupId, 382);
  play(client);
  assert.notEqual(sender.getSubInterfaceAt(HUD), original);
  assert.ok(client.packets().some((packet) => packet.equals(encodeWidgetOpenSub(HUD, 382, 1))));
  assert.equal(sender.getVarbit(Mine.VARBIT_SACK), 104);
  player.moveTo(new core.Location(3200, 3200, 0));
  await ticks(2);
  assert.equal(sender.getSubInterfaceAt(HUD), undefined);
});

test("A teleport from the Tempoross lobby to the mine replaces the lobby's overlay with the mine HUD", async (t) => {
  const client = await enter(t, { coal: 1 });
  const { player, sender } = client;
  core.RegionManager.loadMapFiles(3137, 2840, true);
  player.moveTo(new core.Location(3137, 2840, 0));
  await ticks(3);
  assert.equal(sender.getSubInterfaceAt(HUD)?.groupId, 687, "the lobby's overlay");
  player.moveTo(new core.Location(3728, 5692, 0)); // where the mine's own teleport lands
  await ticks(3);
  assert.equal(sender.getSubInterfaceAt(HUD)?.groupId, 382);
  player.moveTo(new core.Location(3200, 3200, 0));
  await ticks(2);
  assert.equal(sender.getSubInterfaceAt(HUD), undefined);
});

for (const group of [382, 385]) {
  test(`Play and mine exit preserve a replacement overlay in group ${group}`, async (t) => {
    const client = await enter(t, { coal: 1 });
    const replacement = client.sender.mountSubInterface(HUD, group, 1);
    play(client);
    assert.equal(client.sender.getSubInterfaceAt(HUD), replacement);
    client.player.moveTo(new core.Location(3200, 3200, 0));
    await ticks(2);
    assert.equal(client.sender.getSubInterfaceAt(HUD), replacement);
    client.sender.closeSubInterfaceMount(replacement);
  });
}

test("Cancelled stop, collection and completed shutdown keep both stores through login", async (t) => {
  const client = await enter(t, { coal: 32 });
  const { name, player, state } = client;
  state.machine.push("gold");
  Machine.resume(player);
  await ticks(1);
  const cancelled = [];
  const report = console.error;
  const errors = t.mock.method(console, "error", (message, ...args) => {
    if (!String(message).startsWith("[shutdown] afterPersist hook failed")) report(message, ...args);
  });
  await Server.gracefulShutdown("test", "exit", {
    afterPersist() { throw new Error("cancel mine stop"); },
    onCancelled(reason) { cancelled.push(reason); },
  });
  errors.mock.restore();
  assert.match(cancelled.join(), /cancel mine stop/);
  assert.equal(Server.isShuttingDown(), false);
  assert.equal(exit.mock.callCount(), 0);
  assert.deepEqual(state.machine, ["gold"]);
  assert.equal(client.sender.getSubInterfaceAt(HUD)?.groupId, 382);
  await search(client);
  assert.equal(count(client, I.COAL), 28);
  assert.equal(state.sack.coal, 4);
  await Server.gracefulShutdown("test");
  assert.equal(exit.mock.callCount(), 1);
  const saved = saves().load(name);
  goOn();
  await leave(player);
  assert.equal(Machine.batches.has(player), false);
  const back = connect(name, saved);
  await ticks(16);
  assert.equal(count(back, I.COAL), 28);
  const resumed = Mine.stateOf(back.player);
  assert.deepEqual(resumed.machine, []);
  assert.equal(resumed.sack.gold, 1);
  assert.equal(resumed.sack.coal, 4);
  assert.equal(Machine.batches.has(back.player), false);
  tracker(client, [[I.COAL, 28]]);
});

for (const [group, child] of [[193, 0], [229, 4]]) {
  test(`Queued group ${group} replies cannot dismiss a redraw or a replacement`, async (t) => {
    const client = await enter(t, { coal: 1 });
    const { player, sender, connection } = client;
    if (group === 229) client.inventory.adds(I.BUCKET, 28);
    await search(client);
    const mount = () => sender.getSubInterfaceAt((162 << 16) | 568);
    const first = mount();
    assert.equal(first?.groupId, group);
    const widgetId = (group << 16) | child;
    const reply = () => ({ type: "dialogue_continue", widgetId, childIndex: 0 });
    await connection.dispatch([reply()]);
    play(client);
    const redraw = mount();
    assert.ok(redraw && redraw !== first);
    await ticks(1);
    assert.equal(mount(), redraw);
    const widget = { type: "widget_action", groupId: group, childId: child, widgetId, buttonNum: 1, slot: 0 };
    for (const bad of [{ ...widget, widgetId: (217 << 16) | child }, { ...widget, childId: child + 1 }]) {
      await connection.dispatch([bad]);
      await ticks(1);
      assert.equal(mount(), redraw);
    }
    for (const type of ["dialogue_continue", "widget_action"]) {
      const input = { player, packet: { type, groupId: 219, widgetId: (219 << 16) | 1 }, clickedMount: first, handled: false };
      PM.emitCustomEvent("player:input", input);
      assert.equal(input.handled, false);
    }
    await connection.dispatch([widget, reply()]);
    const line = group === 193 ? new core.ItemStatementDialogue(0, I.BUCKET, "Replacement")
      : new core.StatementDialogue(0, "Replacement");
    player.getDialogueManager().startDialogues(new core.DialogueChainBuilder().add(line));
    const replacement = mount();
    await ticks(2);
    assert.equal(mount(), replacement);
    await connection.dispatch([reply()]);
    await ticks(1);
    assert.equal(mount(), undefined);
    assert.equal(count(client, I.COAL), group === 193 ? 1 : 0);
  });
}

test("Searching an empty sack shows a message box without a loot entry", async (t) => {
  const client = await enter(t, {});
  await search(client);
  assert.equal(client.sender.getChatboxGroupId(), 229);
  assert.equal(client.player.getDialogueManager().getCurrent().text, "The sack is empty.");
  assert.equal(client.sender.getVarbit(Mine.VARBIT_SACK), 0);
  const opcode = encodeRunClientScript(7193)[0];
  assert.ok(!client.packets().some((packet) => packet[0] === opcode && [7193, 7194].includes(packet.readUInt16BE(3))));
});

const chatbox = ({ sender }) => sender.getSubInterfaceAt((162 << 16) | 568);
const CONTINUE = { 193: 0, 229: 4 };
/** A fresh sack box: ore collected (193) or an empty sack (229). */
async function sackBox(client, group) {
  client.inventory.resetItems();
  client.state.sack = group === 193 ? { coal: 1 } : {};
  await search(client);
  assert.equal(chatbox(client)?.groupId, group);
  return chatbox(client);
}

// The client's own frames. An unused index is sent as 65535.
const u16 = (value) => [value >> 8 & 0xff, value & 0xff];
const u32 = (value) => [...u16(value >>> 16), ...u16(value)];
const frames = {
  resume: (group, child, index) => [62, index >> 8, (index + 128) & 0xff, ...u32((group << 16) | child)],
  resumeHigh: (group, child, index) => [252, ...u32((group << 16) | child), ...u16(index)],
  button: (group, child, index, opcode = 23) => [opcode, ...u32((group << 16) | child), ...u16(index), ...u16(0xffff)],
  simple: (group, child) => [13, ...u32((group << 16) | child)],
  submenu: (group, child, index) => [89, ...u32((group << 16) | child), ...u16(index), ...u16(0xffff), 1, 0],
  split: (group, child, packedGroup, packedChild) => {
    const body = [...u32((packedGroup << 16) | packedChild), ...u16(group), ...u16(child), 0, 0, 1, 1,
      0, 0, 0, 0, 0, ...u16(0xffff), ...u16(0xffff)];
    return [251, body.length, ...body];
  },
};
const decode = (bytes) => decodeClientPackets(Buffer.from(bytes));

for (const group of [193, 229]) {
  const child = CONTINUE[group];

  test(`A queued Continue on box ${group} closes only that box when a bank or All Settings opened since`, async (t) => {
    const client = await enter(t, {});
    const { player, sender, connection } = client;
    for (const [id, open] of [[12, () => player.getBank(0).open()], [134, () => sender.sendInterface(134)]]) {
      for (const reply of [null, frames.resume(group, child, 0), frames.button(group, child, 0xffff)]) {
        const box = await sackBox(client, group);
        if (reply) await connection.dispatch(decode(reply));
        open();
        assert.equal(player.getInterfaceId(), id);
        assert.equal(chatbox(client), box);
        await ticks(1);
        assert.equal(player.getInterfaceId(), id, `${id} ${reply}`);
        if (id === 12) assert.ok(sender.getOpenSubInterfaces().some((mount) => mount.groupId === 12));
        assert.equal(chatbox(client), reply ? undefined : box);
        sender.sendInterfaceRemoval();
      }
    }
    await sackBox(client, group);
    await connection.dispatch(decode(frames.resume(group, child, 0)));
    await ticks(1);
    assert.equal(chatbox(client), undefined);
  });

  test(`Box ${group} takes every Continue the client sends and refuses other fields`, async (t) => {
    const client = await enter(t, {});
    const { connection } = client;
    const good = [
      ...[0, 0xffff].flatMap((index) => ["resume", "resumeHigh", "button", "submenu"]
        .map((kind) => decode(frames[kind](group, child, index)))),
      decode(frames.simple(group, child)), decode(frames.split(group, child, group, child)),
      ...[undefined, null, -1].flatMap((index) => [
        [{ type: "dialogue_continue", widgetId: (group << 16) | child, childIndex: index }],
        [{ type: "widget_action", groupId: group, childId: child, buttonNum: 1, slot: index }],
      ]),
    ];
    const bad = [
      frames.resume(group, child, 99), frames.resumeHigh(group, child, 99), frames.button(group, child, 99),
      frames.resume(group, 99, 0), frames.button(group, 99, 0), frames.simple(group, 99),
      frames.button(group, child, 0, 25), // the second option
      frames.split(group, child, group, 99), frames.split(group, 99, group, child), frames.split(group, child, 217, child),
    ].map(decode);
    for (const reply of good) {
      const box = await sackBox(client, group);
      for (const wrong of reply === good[0] ? bad : []) {
        await connection.dispatch(wrong);
        await ticks(1);
        assert.equal(chatbox(client), box, JSON.stringify(wrong));
      }
      await connection.dispatch(reply);
      await ticks(1);
      assert.equal(chatbox(client), undefined, JSON.stringify(reply));
    }
  });
}

const interruptions = {
  "a movement hold": (p) => p.getMovementQueue().setBlockMovement(true).setBlockMovement(false),
  "a cancelled teleport": (p) => { p.setTeleporting(true); p.setTeleporting(false); },
  "a move to the same tile": (p) => p.moveTo(p.getLocation().clone()),
  "a forced movement": (p) => {
    const here = p.getLocation().clone();
    p.setForceMovement(new core.ForceMovement(here, new core.Location(0, 0), 0, 0, 0, 0));
    p.setForceMovement(null);
  },
  "a bank": (p) => p.getBank(0).open(),
  "leaving the world": (p) => p.setRemovingNow(),
};
for (const [name, interrupt] of Object.entries(interruptions)) {
  test(`An interrupted points reply pays nothing: ${name}`, async (t) => {
    const client = await enter(t, { nugget: 3, coal: 2 });
    const { player, state, inventory } = client;
    const emit = PM.emitCustomEvent.bind(PM);
    let seen = 0;
    t.mock.method(PM, "emitCustomEvent", (event, input, ...rest) => {
      const result = emit(event, input, ...rest);
      if (event === "minigame:points" && input.player === player && seen++ === 0) interrupt(player);
      return result;
    });
    await search(client);
    assert.equal(seen, 1);
    assert.deepEqual(state.sack, { nugget: 3, coal: 2 });
    assert.equal(inventory.getFreeSlots(), 28);
    assert.equal(chatbox(client), undefined);
    const opcode = encodeRunClientScript(7193)[0];
    assert.ok(!client.packets().some((packet) => packet[0] === opcode && [7193, 7194].includes(packet.readUInt16BE(3))));
    if (name === "leaving the world") return;
    assert.equal(player.getInterfaceId(), name === "a bank" ? 12 : -1);
    client.sender.sendInterfaceRemoval();
    await search(client);
    assert.equal(count(client, I.GOLDEN_NUGGET), 3);
    assert.equal(count(client, I.COAL), 2);
    assert.equal(Mine.sackTotal(state), 0);
  });
}

test("A level-up box that opens on the walk to the sack does not stop the search", async (t) => {
  const client = await enter(t, { coal: 5 });
  const { player, state, connection } = client;
  const skills = player.getSkillManager();
  skills.setMaxLevel(core.Skill.MINING, 40);
  skills.setCurrentLevel(core.Skill.MINING, 40, true);
  skills.setExperience(core.Skill.MINING, core.SkillManager.getExperienceForLevel(41) - 1);
  player.moveTo(new core.Location(3748, 5652, 0));
  for (const strut of Machine.struts) Object.assign(strut, { broken: false, breaksAt: Infinity });
  state.machine = Array(6).fill("coal");
  Machine.resume(player);
  const [batch] = Machine.batches.get(player);
  for (let i = 0; i < 20 && batch.tiles < Machine.CHANNEL_TILES - 2; i++) await ticks(1);
  assert.equal(chatbox(client), undefined);
  await connection.dispatch([{ type: "object_option", id: Machine.SACK, x: 3748, y: 5659, clickType: 1 }]);
  let levelUp = false;
  for (let i = 0; i < 12 && !count(client, I.COAL); i++) {
    levelUp ||= chatbox(client)?.groupId === 233;
    await ticks(1);
  }
  assert.ok(levelUp, "the level-up box was open before the player reached the sack");
  assert.equal(skills.getMaxLevel(core.Skill.MINING), 41);
  assert.equal(count(client, I.COAL), 11);
  assert.equal(Mine.sackTotal(state), 0);
  assert.equal(chatbox(client)?.groupId, 193);
});

/** Saves the player with this state, logs them out and in again, and searches the sack. */
async function relogAndSearch(t, sack, machine = []) {
  const client = await enter(t, sack);
  client.state.machine = machine;
  // The world has run a while: a jammed wheel would hold the batch back.
  for (const strut of Machine.struts) Object.assign(strut, { broken: false, breaksAt: Infinity });
  const save = PlayerSave.fromPlayer(client.player);
  await leave(client.player);
  const back = connect(client.name, save);
  const sent = t.mock.method(back.player.getSession(), "sendClientPacket");
  await ticks(16);
  Object.assign(back, {
    sender: back.player.getPacketSender(), state: Mine.stateOf(back.player), inventory: back.player.getInventory(),
    packets: () => sent.mock.calls.map((call) => call.arguments[0]),
  });
  back.sender.sendInterfaceRemoval();
  return back;
}

test("Digit strings in a saved sack count and other bad values are left alone", async (t) => {
  const back = await relogAndSearch(t, { nugget: "3", coal: "02", runite: true, adamantite: 0.5, mithril: "1e0", gold: -1 },
    ["coal", "gold"]);
  assert.deepEqual(back.state.machine, []);
  assert.equal(back.sender.getVarbit(Mine.VARBIT_SACK), 7);
  await search(back);
  tracker(back, [[I.GOLDEN_NUGGET, 3], [I.COAL, 3], [I.GOLD_ORE, 1]]);
  assert.equal(count(back, I.GOLDEN_NUGGET), 3);
  assert.equal(count(back, I.COAL), 3);
  assert.equal(count(back, I.GOLD_ORE), 1);
  assert.equal(back.inventory.getFreeSlots(), 23);
  assert.deepEqual(back.state.sack, { nugget: 0, coal: 0, gold: 0, runite: true, adamantite: 0.5, mithril: "1e0" });
});

test("A saved sack of only bad values is empty", async (t) => {
  const sack = { nugget: "9007199254740993", runite: " 1 ", adamantite: "", mithril: {}, gold: "+1", coal: 0.5 };
  const back = await relogAndSearch(t, sack);
  await search(back);
  assert.equal(back.sender.getVarbit(Mine.VARBIT_SACK), 0);
  assert.equal(chatbox(back)?.groupId, 229);
  assert.equal(back.inventory.getFreeSlots(), 28);
  tracker(back, null);
  assert.deepEqual(back.state.sack, sack);
});
