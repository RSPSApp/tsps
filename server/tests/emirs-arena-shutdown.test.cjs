process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
require("./helpers/isolated-plugin-runtime.cjs")("emirs-arena");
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
const { decodeClientPackets } = require("../dist/net/protocol/ClientProtocol");
const { ClientPacketId: NativeClientPacketId } = require("../dist/net/protocol/NativeClientPackets");
const { GameConstants } = require("../dist/game/GameConstants");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");

const Duel = require("../plugins/minigames/duelarena/UnrankedDuel.DuelArena");
const Stash = require("../plugins/minigames/duelarena/Stash.DuelArena");
const Common = require("../plugins/minigames/duelarena/Common.DuelArena");
const Battle = require("../plugins/minigames/duelarena/Battle.DuelArena");
const Loadouts = require("../plugins/minigames/duelarena/Loadouts.DuelArena");
const { sessions, accept, cancel } = Duel._test;
let core, engine, exit, I, next = 0;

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
  Server.shuttingDown = false;
  saves().resumeSaves();
  for (const player of [...World.getPlayers()]) if (player) await leave(player);
  await saves().flush();
});

const saves = () => GameConstants.PLAYER_PERSISTENCE;
const ticks = async (n) => { for (let i = 0; i < n; i++) await engine.run(); };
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
  const at = [3366, 3270, 0];
  const client = connect(`activity${next++}`, null);
  const { player } = client;
  const skill = core.Skill.HITPOINTS;
  player.getSkillManager().setExperience(skill, core.SkillManager.getExperienceForLevel(80)).setMaxLevels(skill, 80, false).setCurrentLevel(skill, 80, false);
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

// Every packet below is the client's own bytes put through the server's decoder.
const DUEL = "pvp_arena_unrankedduel:";
const SUPPLIES = "pvp_arena_stagingarea_supplies:";
/** The short the client writes for a button, or a drag target, without a slot. */
const NO_SLOT = 0xffff;
const EQUIPMENT_STATS = (387 << 16) | 1;
const BUSY = 12393;

function decode(bytes) {
  const packets = decodeClientPackets(Buffer.from(bytes));
  assert.equal(packets.length, 1);
  return packets[0];
}
const u16 = value => [(value >> 8) & 255, value & 255];
const u32 = value => [...u16(value >>> 16), ...u16(value & 65535)];
const u16le = value => u16(value).reverse();
const u16addLe = value => [(value >> 8) & 255, (value + 128) & 255];

/** IF_BUTTON1: widget, slot, item. */
function button(name, slot = NO_SLOT) {
  return decode([23, ...u32(Common.component(DUEL + name)), ...u16(slot), ...u16(NO_SLOT)]);
}
/** IF_BUTTON: the short form, with no slot at all. */
const simpleButton = widgetId => decode([13, ...u32(widgetId)]);
/** WIDGET_ACTION: the one form that names the group and child apart from the widget. */
function widgetAction(widgetId, groupId, childId) {
  const body = [...u32(widgetId), ...u16(groupId), ...u16(childId), 0, 0, 1, 1, 0, 0, 0, 0, 0, ...u16(NO_SLOT), ...u16(NO_SLOT)];
  return decode([251, body.length, ...body]);
}
/** IF_BUTTOND: target item, target widget, source item, source slot, source widget, target slot. */
function drag(source, sourceSlot, target, targetSlot = NO_SLOT) {
  const from = u32(Common.component(source));
  return decode([1, ...u16le(NO_SLOT), ...u32(Common.component(target)).reverse(), ...u16(NO_SLOT), ...u16addLe(sourceSlot),
    from[2], from[3], from[0], from[1], ...u16le(targetSlot)]);
}
/** RESUME_COUNTDIALOG. */
const amount = value => decode([192, ...u32(value)]);
/** RESUME_STRINGDIALOG. */
const text = value => decode([194, value.length + 1, ...Buffer.from(value), 0]);
/** RESUME_PAUSEBUTTON on the duel-type menu's option. */
const option = index => decode([62, ...u16addLe(index), ...u32((219 << 16) | 1)]);
/** OPPLAYER1: Challenge, in the Emir's Arena. */
const challengeOption = target => decode([44, 128, ...u16(target.getIndex())]);
/** IF_CLOSE: Escape, or a window's close button. */
const closeWindow = () => decode([NativeClientPacketId.IF_CLOSE]);

async function click(client, ...packets) {
  await client.connection.dispatch(packets);
  client.connection.processTurnPackets();
}

// Compared as booleans: a failed assert.equal prints both players whole, which takes gigabytes.
const invited = (from, to) => Duel._test.invites.get(from.player)?.target === to.player;

async function pair() {
  const a = await enter(), b = await enter();
  accept(a.player, b.player);
  return [a, b];
}

async function loadouts(a, b) {
  for (const client of [a, b]) await click(client, button("build_confirm"));
  assert.equal(sessions.get(a.player)?.stage, "loadout");
}

test("a cancelled shutdown retires both acceptances and the copy question without taking either full pack", async (t) => {
  const [a, b] = await pair();
  await loadouts(a, b);
  for (const { player } of [a, b]) {
    for (let slot = 0; slot < 28; slot++) player.getInventory().add(new core.Item(I.BUCKET, 1), false);
    assert.equal(player.getInventory().getFreeSlots(), 0);
  }
  await click(a, button("opponent_copy"));
  assert.ok(a.player.getEnteredAmountAction());
  await click(b, button("opponent_confirm"));
  const session = sessions.get(a.player);
  assert.ok(session.acceptedLoadout.has(b.player));
  await a.connection.dispatch([button("opponent_confirm")]);
  const reasons = [];
  const failure = new Error("arena stop cancelled");
  const report = console.error;
  const log = t.mock.method(console, "error", (...args) => {
    if (!args.includes(failure)) report(...args);
  });
  try {
    await Server.gracefulShutdown("test", "exit", {
      afterPersist() { throw failure; },
      onCancelled(reason) { reasons.push(reason); },
    });
  } finally {
    log.mock.restore();
  }
  assert.match(reasons.join(), /arena stop cancelled/);
  assert.equal(exit.mock.callCount(), 0);
  assert.equal(Server.isShuttingDown(), false);
  assert.equal(sessions.has(a.player), false);
  assert.equal(session.watch.isRunning(), false);
  assert.ok(!a.player.getEnteredAmountAction());
  a.connection.processTurnPackets();
  await ticks(2);
  for (const { name, player } of [a, b]) {
    assert.equal(sessions.has(player), false);
    assert.ok(!Stash.stashed(player));
    assert.equal(player.getMovementQueue().isMovementBlocked(), false);
    assert.equal(player.getInventory().getAmount(I.BUCKET), 28);
    assert.equal(saves().load(name).getInventory().filter(item => item.getId() === I.BUCKET).length, 28);
    assert.equal(World.getItems().some(item => item.getOwner() === name), false);
  }
});

test("queued accepts from a retired duel cannot answer the next duel", async () => {
  const [a, b] = await pair();
  await a.connection.dispatch([button("build_confirm")]);
  cancel(b.player);
  accept(a.player, b.player);
  await ticks(1);
  a.connection.processTurnPackets();
  const session = sessions.get(a.player);
  assert.equal(session.acceptedBuild.size, 0);
  await click(a, button("build_confirm"));
  assert.ok(session.acceptedBuild.has(a.player));
});

test("malformed components and slots leave the build open, a fresh click works", async () => {
  const [a] = await pair();
  const widgetId = Common.component(DUEL + "build_confirm");
  const group = widgetId >>> 16, child = widgetId & 65535;
  const session = sessions.get(a.player);
  for (const packet of [widgetAction(widgetId, 239, child), widgetAction(widgetId, group, 15),
    widgetAction((239 << 16) | 15, group, child), button("build_confirm", 0), button("build_confirm", 1)]) {
    await click(a, packet);
    assert.equal(session.acceptedBuild.size, 0);
  }
  await click(a, widgetAction(widgetId, group, child));
  assert.equal(session.acceptedBuild.size, 1);
});

test("a queued Yes cannot answer the replacement amount action", async () => {
  const [a, b] = await pair();
  await loadouts(a, b);
  await click(a, button("opponent_copy"));
  assert.ok(a.player.getEnteredAmountAction());
  const answer = amount(1);
  await a.connection.dispatch([answer]);
  const calls = [];
  const next = { execute(value) { calls.push(value); } };
  a.player.setEnteredAmountAction(next);
  a.connection.processTurnPackets();
  assert.deepEqual(calls, []);
  assert.ok(a.player.getEnteredAmountAction() === next);
  await click(a, amount(1));
  assert.deepEqual(calls, [1]);
});

test("a replacement duel screen and bank survive the other player's cancellation", async () => {
  const [a, b] = await pair();
  const sender = a.player.getPacketSender();
  const group = a.player.getInterfaceId();
  sender.sendInterface(group);
  cancel(b.player);
  assert.equal(a.player.getInterfaceId(), group);
  accept(a.player, b.player);
  sender.sendInterface(12);
  cancel(b.player);
  assert.equal(a.player.getInterfaceId(), 12);
});

for (const [name, interrupt] of [
  ["released movement hold", p => p.getMovementQueue().setBlockMovement(true).setBlockMovement(false)],
  ["stopped forced movement", p => p.setForceMovement({}).setForceMovement(null)],
  ["cancelled teleport", p => { p.setTeleporting(true); p.setTeleporting(false); }],
  ["BUSY write", p => p.getPacketSender().sendVarbit(BUSY, 1)],
  ["zero HP", p => p.setHitpoints(0)],
  ["unregistration", p => p.setRegistered(false)],
]) {
  test(name + " interrupts the other player's queued build acceptance", async () => {
    const [a, b] = await pair();
    await a.connection.dispatch([button("build_confirm")]);
    const player = b.player;
    try {
      interrupt(player);
      a.connection.processTurnPackets();
      assert.equal(sessions.has(a.player), false);
      assert.equal(sessions.has(player), false);
      assert.ok(!Stash.stashed(player));
      if (name === "BUSY write") assert.equal(player.getPacketSender().getVarbit(BUSY), 1);
    } finally {
      player.setRegistered(true);
      player.setHitpoints(80);
      player.getPacketSender().sendVarbit(BUSY, 0);
    }
  });
}

test("an answer sent before Copy cannot change a load-out or dismiss the new question", async () => {
  const [a, b] = await pair();
  await loadouts(a, b);
  const answer = amount(1);
  await a.connection.dispatch([button("opponent_copy"), answer]);
  a.connection.processTurnPackets();
  assert.ok(a.player.getEnteredAmountAction());
  assert.ok(!a.player.getAttribute(Common.LOADOUTS_ATTRIBUTE));
  await click(a, amount(1));
  assert.ok(a.player.getAttribute(Common.LOADOUTS_ATTRIBUTE));
});

test("an opponent's edit dismisses the old Copy question and clears both accepts", async () => {
  const [a, b] = await pair();
  await loadouts(a, b);
  const session = sessions.get(a.player);
  await click(a, button("opponent_confirm"), button("opponent_copy"));
  assert.ok(a.player.getEnteredAmountAction());
  const copy = a.player.getEnteredAmountAction();
  await click(b, button(session.build + "spellbook_menu", 2));
  assert.equal(session.acceptedLoadout.size, 0);
  assert.ok(!a.player.getEnteredAmountAction());
  copy.execute(1);
  assert.ok(!a.player.getAttribute(Common.LOADOUTS_ATTRIBUTE));
});

test("a newer overlay survives cancellation and both unrelated tabs pass through", async () => {
  const [a, b] = await pair();
  const player = a.player, sender = player.getPacketSender();
  const target = Common.component("toplevel_osrs_stretch:overlay_atmosphere");
  sender.sendSubInterface(target, 77, 0);
  const overlay = sender.getSubInterfaceAt(target);
  player.getInventory().adds(I.BUCKET, 1);
  for (const [groupId, childId] of [[239, 15], [161, 62]]) {
    const packet = simpleButton((groupId << 16) | childId);
    const event = { player, packet, handled: false };
    PM.emitCustomEvent("player:input", event);
    assert.equal(event.handled, false);
  }
  cancel(b.player);
  assert.equal(sender.getSubInterfaceAt(target), overlay);
});

test("a cancelled cast while choosing a duel invalidates the invitation, a fresh choice opens both screens", async () => {
  const a = await enter(), b = await enter();
  Duel.challenge(a.player, b.player);
  await a.connection.dispatch([option(1)]);
  b.player.setTeleporting(true);
  b.player.setTeleporting(false);
  a.connection.processTurnPackets();
  assert.equal(Duel._test.invites.has(a.player), false);
  Duel.challenge(a.player, b.player);
  await click(a, option(1));
  assert.ok(invited(a, b));
  Duel.challenge(b.player, a.player);
  assert.ok(sessions.has(a.player));
  assert.ok(sessions.get(a.player) === sessions.get(b.player));
});

test("a stopped movement hold after an invitation prevents a challenge back from accepting it", async () => {
  const a = await enter(), b = await enter();
  Duel.challenge(a.player, b.player);
  await click(a, option(1));
  assert.ok(invited(a, b));
  a.player.getMovementQueue().setBlockMovement(true).setBlockMovement(false);
  Duel.challenge(b.player, a.player);
  assert.equal(sessions.has(a.player), false);
});

test("a late build click across Welcome Play cannot accept a replacement challenge", async (t) => {
  const first = await enter(), b = await enter();
  first.player.setAttribute("account:onboarded", false);
  await leave(first.player);
  await saves().flush();
  const a = connect(first.name, saves().load(first.name));
  await new Promise(resolve => setImmediate(resolve));
  const ready = t.mock.method(PM, "emitCustomEvent");
  accept(a.player, b.player);
  const old = button("build_confirm");
  await a.connection.dispatch([old]);
  cancel(b.player);
  PM.emitInterfaceActionClick({ player: a.player, buttonId: (378 << 16) | 72, groupId: 378, childId: 72,
    action: 1, opId: 1, slot: -1 });
  assert.ok(ready.mock.calls.some(call => call.arguments[0] === "gameframe:ready"));
  accept(a.player, b.player);
  a.connection.processTurnPackets();
  assert.equal(sessions.get(a.player).acceptedBuild.size, 0);
  await click(a, button("build_confirm"));
  assert.ok(sessions.get(a.player).acceptedBuild.has(a.player));
});

test("the load-out editor refuses an invalid worn slot and closes only its own search", async () => {
  const [a, b] = await pair();
  await loadouts(a, b);
  const build = sessions.get(a.player).build;
  const before = Loadouts.loadout(a.player, build);
  const slot = Object.keys(before.worn)[0];
  const id = build + "slot" + Common.data.wornSlots[slot];
  assert.ok(before.worn[slot]);
  await click(a, button(id, 99));
  assert.deepEqual(Loadouts.loadout(a.player, build), before);
  await click(a, button(id, 1));
  assert.ok(!Loadouts.loadout(a.player, build).worn[slot]);
  await click(a, button(build + "seek"));
  assert.ok(a.player.getEnteredSyntaxAction());
  cancel(b.player);
  assert.ok(!a.player.getEnteredSyntaxAction());
});

test("a whole unranked duel, from the challenge to the start of the fight", async () => {
  const a = await enter(), b = await enter();
  for (const { player } of [a, b]) player.getInventory().add(new core.Item(I.BUCKET, 3), false);
  await click(a, challengeOption(b.player));
  await ticks(2);
  await click(a, option(1));
  assert.ok(invited(a, b));
  await click(b, challengeOption(a.player));
  await ticks(2);
  const session = sessions.get(a.player);
  assert.ok(session);
  assert.ok(sessions.get(b.player) === session);

  const build = (session.build + 1) % 3;
  await click(a, button("build_confirm"));
  assert.ok(session.acceptedBuild.has(a.player));
  await click(b, button("buildtypes", build));
  assert.equal(session.build, build);
  assert.equal(session.acceptedBuild.size, 0, "a changed build is accepted again by both");
  // One player's button carries the empty slot, the other's is the short form without one.
  await click(a, button("build_confirm"));
  await click(b, simpleButton(Common.component(DUEL + "build_confirm")));
  assert.equal(session.stage, "loadout");

  const slot = Loadouts.loadout(b.player, build).inventory.findIndex(value => value > 0);
  await click(b, button(build + "inventory", slot));
  const edited = Loadouts.loadout(b.player, build);
  assert.equal(edited.inventory[slot], 0);
  assert.notDeepEqual(Loadouts.loadout(a.player, build), edited);
  await click(a, button("opponent_copy", 1));
  assert.ok(!a.player.getEnteredAmountAction(), "an occupied slot is refused");
  await click(a, button("opponent_copy"));
  assert.ok(a.player.getEnteredAmountAction());
  await ticks(1);
  await click(a, amount(1));
  assert.deepEqual(Loadouts.loadout(a.player, build), edited);

  await click(a, button("opponent_confirm", 1));
  assert.equal(session.acceptedLoadout.size, 0, "an occupied slot is refused");
  await click(a, button("opponent_confirm"));
  assert.ok(session.acceptedLoadout.has(a.player));
  await ticks(1);
  await click(b, button("opponent_confirm"));
  const fight = Battle.fightFor(a.player);
  assert.ok(fight);
  assert.ok(Battle.fightFor(b.player) === fight);
  assert.equal(fight.build, build);
  assert.equal(sessions.size, 0);
  assert.equal(fight.begun, false);
  for (const { player } of [a, b]) {
    assert.ok(Stash.stashed(player));
    assert.equal(player.getInventory().getAmount(I.BUCKET), 0);
  }
  for (let i = 0; i < 30 && !fight.begun; i++) await ticks(1);
  assert.equal(fight.begun, true);
  assert.equal(fight.canAttack(a.player, b.player), true);

  for (const client of [a, b]) await leave(client.player);
  await saves().flush();
  for (const { name } of [a, b]) {
    assert.equal(saves().load(name).getInventory().filter(item => item.getId() === I.BUCKET).length, 3);
  }
});

for (const [where, prefix] of [["duel screen", DUEL], ["supplies chest", SUPPLIES]]) {
  test(`dragging an item to the trash discards it on the ${where}`, async () => {
    const [a, b] = where === "duel screen" ? await pair() : [await enter()];
    if (b) await loadouts(a, b);
    else Loadouts.openChest({ player: a.player });
    const build = b ? sessions.get(a.player).build : 0;
    const part = name => prefix + build + name;
    const before = Loadouts.loadout(a.player, build);
    const slot = before.inventory.findIndex(value => value > 0);
    const worn = Object.keys(before.worn)[0];
    await click(a, drag(part("inventory"), slot, part("trash"), 3));
    assert.deepEqual(Loadouts.loadout(a.player, build), before, "the trash has no slot 3");
    await click(a, drag(part("inventory"), slot, part("trash")));
    assert.equal(Loadouts.loadout(a.player, build).inventory[slot], 0);
    await click(a, drag(part("slot" + Common.data.wornSlots[worn]), 1, part("trash")));
    assert.ok(!Loadouts.loadout(a.player, build).worn[worn]);
  });
}

test("Seek opens its search before the build is agreed and changes nothing", async (t) => {
  const [a] = await pair();
  const build = sessions.get(a.player).build;
  const before = Loadouts.loadout(a.player, build);
  await click(a, button(build + "seek"));
  assert.equal(a.player.getEnteredSyntaxAction()?.search, "item");
  const scripts = t.mock.method(a.player.getPacketSender(), "sendClientScript");
  await click(a, text(String(core.CacheDefinitions.getEnumValues(Common.data.itemEnum).get(1))));
  assert.equal(scripts.mock.calls.filter(call => call.arguments[0] === 6319).length, 1);
  assert.deepEqual(Loadouts.loadout(a.player, build), before);
  assert.ok(sessions.has(a.player));
});

const WINDOWS = [
  ["equipment stats", client => click(client, simpleButton(EQUIPMENT_STATS))],
  ["a bank", async client => client.player.getBank(client.player.getCurrentBankTab()).open()],
];
for (const [name, open] of WINDOWS) {
  for (const who of ["challenger", "challenged player"]) {
    test(`an invitation outlives ${name} opened by the ${who}`, async () => {
      for (const close of [true, false]) {
        const a = await enter(), b = await enter();
        Duel.challenge(a.player, b.player);
        await click(a, option(1));
        const client = who === "challenger" ? a : b;
        const writes = client.player.getPacketSender().getBusyWrites();
        await open(client);
        assert.ok(client.player.getInterfaceId() >= 0);
        assert.ok(client.player.getPacketSender().getBusyWrites() > writes);
        await ticks(1);
        if (close) await click(client, closeWindow());
        await ticks(1);
        assert.equal(client.player.getInterfaceId() >= 0, !close);
        await click(b, challengeOption(a.player));
        await ticks(2);
        const session = sessions.get(a.player);
        assert.ok(session, close ? "closed again" : "still open");
        assert.ok(sessions.get(b.player) === session);
        for (const c of [a, b]) await click(c, button("build_confirm"));
        assert.equal(session.stage, "loadout");
        cancel(a.player);
      }
    });
  }

  test(`a player with ${name} open can be challenged`, async () => {
    const a = await enter(), b = await enter();
    await open(b);
    await ticks(1);
    const window = b.player.getInterfaceId();
    assert.ok(window >= 0);
    await click(a, challengeOption(b.player));
    await ticks(2);
    await click(a, option(1));
    assert.ok(invited(a, b));
    assert.equal(b.player.getInterfaceId(), window);
  });

  test(`${name} opened over the duel screen cancels it for both and stays open`, async () => {
    const [a, b] = await pair();
    await a.connection.dispatch([button("build_confirm")]);
    await open(b);
    const window = b.player.getInterfaceId();
    a.connection.processTurnPackets();
    await ticks(1);
    assert.equal(sessions.has(a.player), false);
    assert.equal(sessions.has(b.player), false);
    assert.equal(b.player.getInterfaceId(), window);
    assert.notEqual(window, Common.interfaceId("pvp_arena_unrankedduel"));
  });
}
