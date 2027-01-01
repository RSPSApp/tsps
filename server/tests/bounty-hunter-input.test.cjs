"use strict";
process.env.NODE_ENV = "test";
require("./helpers/isolated-plugin-runtime.cjs")("bounty-hunter-input");
require("./helpers/clean-hook-log.cjs");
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
const { decodeClientPackets } = require("../dist/net/protocol/ClientProtocol");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { MAX_STACK_AMOUNT } = require("../dist/game/model/container/StackType");
const { World } = require("../dist/game/World");
const BH_COFFER = "bounty-hunter:coffer", POINTS = "bounty-hunter:points";
const HOME = [3426, 4064];
let core, I, next = 5500;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  require("./helpers/without-tutorial-island.cjs")();
  new (require("../dist/game/definition/loader/impl/NpcDefinitionLoader").NpcDefinitionLoader)().load();
  new (require("../dist/game/definition/loader/impl/ShopDefinitionLoader").ShopDefinitionLoader)().load();
  core = PM.getCoreApi();
  core.ShopManager.initialize();
  I = core.ItemIdentifiers;
  core.RegionManager.init();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function actor(t, at = HOME) {
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername("bhinput" + p.getIndex());
  p.setRegistered(true);
  p.setLocation(new core.Location(at[0], at[1], 0));
  p.needsPlacement = false;
  const messages = [], say = p.sendMessage.bind(p);
  p.sendMessage = (line) => { messages.push(line); return say(line); };
  const c = new ClientConnection(channel);
  c.player = p;
  t.after(() => {
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    p.setRegistered(false);
    core.TaskManager.cancelTasks(p.getIndex());
  });
  return { p, c, channel, messages, inv: p.getInventory() };
}

async function send(f, packet) {
  await f.c.dispatch([packet]);
  f.c.processTurnPackets();
}

const answer = (f, option) => send(f, {
  type: "dialogue_continue", widgetId: core.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: option,
});
const plain = (id, count = 1) => new core.Item(id, count);
const pending = (f) => core.MultiChatboxPrompt.getPending(f.p);


const widget = (groupId, childId, slot = -1, itemId = -1) => ({
  type: "widget_action", groupId, childId, widgetId: (groupId << 16) | childId, buttonNum: 1, slot, itemId,
});

function use(f, itemId, option, slot = 0) {
  return PM.emitItemAction({ player: f.p, itemId, slot, item: f.inv.get(slot), option,
    interfaceId: core.Inventory.INTERFACE_ID, clickType: 1, handled: false });
}

function offer(f) {
  const npcId = core.NpcIdentifiers.EMBLEM_TRADER_2, npc = new core.NPC(npcId, f.p.getLocation().clone());
  assert.ok(PM.emitItemOnNpc({ player: f.p, target: npc, item: f.inv.get(0), npcId, definition: npc.getDefinition(),
    itemId: f.inv.get(0).getId(), slot: 0, handled: false }));
  assert.match(pending(f).title, /Sell/);
}

test("only the offered emblem earns points, once, with room in the balance", async t => {
  const f = actor(t), id = I.ESOTERIC_EMBLEM_TIER_1_;
  f.inv.setItem(0, plain(id));
  f.p.setAttribute(POINTS, 0);
  offer(f);
  f.inv.setItem(0, plain(id));
  await answer(f, 1);
  assert.equal(f.inv.getAmount(id), 1);
  assert.equal(f.p.getAttribute(POINTS), 0);
  f.p.setAttribute(POINTS, MAX_STACK_AMOUNT - 1);
  offer(f);
  await answer(f, 1);
  assert.equal(f.inv.getAmount(id), 1);
  assert.equal(f.messages.at(-1), "You can't hold that many points.");
  f.p.setAttribute(POINTS, MAX_STACK_AMOUNT - 2);
  offer(f);
  await answer(f, 1);
  assert.equal(f.inv.getAmount(id), 0);
  assert.equal(f.p.getAttribute(POINTS), MAX_STACK_AMOUNT);
  assert.equal(f.p.getPacketSender().getChatboxGroupId(), 193);
  await send(f, widget(193, 0, 0));
  assert.equal(f.p.getPacketSender().getChatboxGroupId(), 231);
});

test("an old scroll continue cannot answer a redraw or a replacement. A new bank survives", async t => {
  const f = actor(t, [3222, 3218]), sender = f.p.getPacketSender(), id = I.TARGET_TELEPORT_SCROLL;
  PM.emitPlayerLogin({ player: f.p, username: f.p.getUsername(), isNewAccount: false });
  await Promise.resolve();
  f.inv.setItem(0, plain(id));
  assert.ok(use(f, id, "Read"));
  const click = widget(193, 0, 0);
  assert.equal(sender.getChatboxGroupId(), 193);
  const mount = () => sender.getSubInterfaceAt((162 << 16) | 568);
  const old = mount();
  await f.c.dispatch([widget(378, 72), click]);
  f.c.processTurnPackets();
  assert.notEqual(mount(), old);
  assert.equal(sender.getChatboxGroupId(), 193);
  for (const bad of [{ ...click, slot: 9 }, { ...click, widgetId: 239 << 16 | 15 }, { ...click, groupId: 161, childId: 62 }]) {
    await send(f, bad);
    assert.equal(sender.getChatboxGroupId(), 193);
  }
  await send(f, { ...click });
  assert.match(pending(f).title, /learn/);
  f.inv.setItem(0, plain(id));
  await answer(f, 1);
  assert.equal(f.inv.getAmount(id), 1);
  use(f, id, "Read");
  await f.c.dispatch([{ ...click }]);
  sender.sendInterface(12);
  f.c.processTurnPackets();
  assert.equal(f.p.getInterfaceId(), 12);
  assert.equal(f.inv.getAmount(id), 1);
});

test("reading the target teleport scroll unlocks the spell after the confirmation", async t => {
  const f = actor(t), id = I.TARGET_TELEPORT_SCROLL;
  f.inv.setItem(3, plain(id));
  assert.ok(use(f, id, "Read", 3));
  await send(f, { type: "dialogue_continue", widgetId: 193 << 16, childIndex: 0 });
  await answer(f, 1);
  assert.equal(f.p.getAttribute("bounty-hunter:target-teleport-unlocked"), true);
  assert.equal(f.inv.getAmount(id), 0);
  assert.equal(f.p.getDialogueManager().getCurrent().getText(), "You have learnt the 'Teleport to Target' spell.");
});

test("the crate hook checks the supplied item and simulates the whole roll including coin headroom", t => {
  const f = actor(t), id = I.BOUNTY_CRATE_TIER_1_, floor = World.getItems().length;
  f.inv.setItem(0, plain(id));
  f.inv.setItem(1, plain(I.COINS, MAX_STACK_AMOUNT));
  assert.ok(use(f, id, "Open"));
  assert.equal(f.inv.getAmount(id), 1);
  assert.equal(f.inv.getAmount(I.COINS), MAX_STACK_AMOUNT);
  for (let i = 1; i < 28; i++) f.inv.setItem(i, plain(I.RAKE));
  use(f, id, "Open");
  assert.equal(f.inv.getAmount(id), 1);
  assert.equal(World.getItems().length, floor);
  for (let i = 1; i < 28; i++) f.inv.setItem(i, plain(-1, 0));
  use(f, id, "Open", 2);
  const stale = f.inv.get(0);
  f.inv.setItem(0, plain(id));
  PM.emitItemAction({ player: f.p, itemId: id, slot: 0, item: stale, option: "Open",
    interfaceId: core.Inventory.INTERFACE_ID, clickType: 1, handled: false });
  assert.equal(f.inv.getAmount(id), 1);
  assert.equal(f.inv.getAmount(I.COINS), 0);
  use(f, id, "Open");
  assert.equal(f.inv.getAmount(id), 0);
  assert.ok(f.inv.getAmount(I.COINS) > 0);
  assert.equal(World.getItems().length, floor);
});

test("a crate without room for the fullest roll is refused before it rolls", t => {
  const f = actor(t), id = I.BOUNTY_CRATE_TIER_1_, floor = World.getItems().length;
  const fill = free => {
    for (let i = 1; i < 28; i++) f.inv.setItem(i, i < 28 - free ? plain(I.RAKE) : plain(-1, 0));
    f.inv.setItem(0, plain(id));
  };
  let rolls = 0;
  t.mock.method(Math, "random", () => { rolls++; return 0.05; });
  // Two free slots and the crate's own hold the coins and supplies, not the artefact.
  fill(2);
  rolls = 0;
  use(f, id, "Open");
  assert.equal(rolls, 0, "a refusal must not cost the player an artefact roll");
  assert.equal(f.inv.getAmount(id), 1);
  fill(3);
  use(f, id, "Open");
  assert.equal(f.inv.getAmount(id), 0);
  assert.equal(f.inv.getAmount(I.ANCIENT_EMBLEM), 1);
  assert.equal(World.getItems().length, floor);
});

// A walk under way goes on under a question. Each tick runs tasks, then movement, as the world does.
function tick(f) {
  core.TaskManager.process();
  f.p.getMovementQueue().process();
}
async function walking(f, x, y) {
  await send(f, { type: "move", worldX: x, worldY: y, modifierFlags: 0 });
  f.p.getMovementQueue().process();
  return f.p.getLocation().clone();
}
const moved = (f, from) => assert.equal(from.equals(f.p.getLocation()), false, "the walk went on");

test("a scroll read on the move still teaches the spell", async t => {
  const f = actor(t, [3222, 3218]), id = I.TARGET_TELEPORT_SCROLL;
  f.inv.setItem(0, plain(id));
  const from = await walking(f, 3222, 3230);
  await send(f, { ...widget(149, 0, 0, id), buttonNum: 2 });
  tick(f);
  await send(f, wire("3e008000c10000"));
  tick(f);
  moved(f, from);
  await answer(f, 1);
  assert.equal(f.p.getAttribute("bounty-hunter:target-teleport-unlocked"), true);
  assert.equal(f.inv.getAmount(id), 0);
});

test("Teleport to Target confirmed on the move still casts", async t => {
  const f = actor(t), other = actor(t), player = f.p;
  const state = require("../plugins/minigames/bountyhunter/State.BountyHunter");
  const spell = core.CacheDefinitions.getSpellByName("Teleport to Target");
  player.getSkillManager().setCurrentLevel(core.Skill.MAGIC, 99, false);
  player.setAttribute("bounty-hunter:target-teleport-unlocked", true);
  player.getPacketSender().sendVarbit(core.CacheDefinitions.getVarbitId("bounty_teleport_warning"), 1);
  for (const id of [I.LAW_RUNE, I.DEATH_RUNE, I.CHAOS_RUNE]) f.inv.add(plain(id), false);
  state.targets.set(player, other.p);
  t.after(() => state.targets.delete(player));
  const from = await walking(f, 3426, 4056);
  await send(f, widget(spell.widgetId >>> 16, spell.widgetId & 65535, -1, spell.itemId));
  assert.ok(pending(f));
  tick(f);
  moved(f, from);
  await answer(f, 1);
  assert.equal(player.isTeleportingReturn(), true);
  assert.equal(f.inv.getAmount(I.LAW_RUNE), 0);
});

test("walking away right after the bank PIN still pays the coffer", async t => {
  const pin = require("../plugins/interface/bankpin/Common.BankPin");
  const f = actor(t), bank = f.p.getBank(0);
  f.p.setAttribute(BH_COFFER, 0);
  pin.set(f.p, "hash", pin.hash(f.p, "2468"));
  bank.add(plain(I.COINS, 500), false);
  coffer(f);
  await answer(f, 1);
  await send(f, { type: "dialogue_amount", amount: 250 });
  const from = f.p.getLocation().clone();
  await send(f, { type: "dialogue_amount", amount: 2468 });
  await walking(f, 3426, 4056);
  moved(f, from);
  tick(f);
  assert.equal(f.p.getAttribute(BH_COFFER), 250);
  assert.equal(bank.getAmount(I.COINS), 250);
});

test("a store click belongs to its displayed row", async t => {
  const f = actor(t), shop = core.ShopManager;
  f.p.setAttribute(POINTS, 1200);
  assert.ok(shop.open(f.p, 1430));
  const row = shop.getOpenShop(f.p).stock[0];
  const buy = { ...widget(300, 16, 1, row.itemId), buttonNum: 2, option: "Buy 1" };
  for (const bad of [{ ...buy, slot: 0 }, { ...buy, itemId: -1 }, { ...buy, widgetId: 161 << 16 | 62 }]) await send(f, bad);
  assert.equal(f.p.getAttribute(POINTS), 1200);
  for (let i = 0; i < f.inv.capacity(); i++) f.inv.setItem(i, plain(I.RAKE));
  await send(f, { ...buy });
  assert.equal(f.p.getAttribute(POINTS), 1200);
  f.inv.setItem(0, plain(-1, 0));
  await send(f, { ...buy });
  assert.equal(f.inv.getAmount(row.itemId), 1);
  assert.equal(f.p.getAttribute(POINTS), 1200 - row.price);
  shop.close(f.p);
});

function coffer(f) {
  const objectId = core.ObjectIdentifiers.COFFER_4, at = f.p.getLocation();
  assert.ok(PM.emitObjectInteraction({ player: f.p, object: new core.GameObject(objectId, at, 10, 0, null),
    objectId, clickType: 1, option: "use", definition: core.ObjectDefinition.forId(objectId),
    location: { x: at.getX(), y: at.getY(), z: 0 }, handled: false }));
  assert.match(pending(f).title, /coffer/);
}

const interrupted = {
  "cancelled teleport": p => { p.setTeleporting(true); p.setTeleporting(false); },
  "zero HP": p => p.setHitpoints(0),
  "unregistration": p => p.setRegistered(false),
  "replacement coins": p => p.getInventory().setItem(0, plain(I.COINS, 100)),
};
for (const [reason, interrupt] of Object.entries(interrupted)) {
  test("coffer amount expires after " + reason, async t => {
    const f = actor(t);
    f.p.setAttribute(BH_COFFER, 10);
    f.inv.setItem(0, plain(I.COINS, 100));
    coffer(f);
    await answer(f, 1);
    assert.ok(f.p.getEnteredAmountAction());
    await f.c.dispatch([{ type: "dialogue_amount", amount: 50 }]);
    interrupt(f.p);
    f.c.processTurnPackets();
    assert.equal(f.inv.getAmount(I.COINS), 100);
    assert.equal(f.p.getAttribute(BH_COFFER), 10);
    assert.equal(f.messages.includes("Your coins have changed. Open the coffer again."), reason === "replacement coins");
  });
}

test("an old amount cannot withdraw from a new prompt, and a fresh reply works", async t => {
  const f = actor(t);
  f.p.setAttribute(BH_COFFER, 100);
  coffer(f);
  await answer(f, 2);
  const first = f.p.getEnteredAmountAction();
  assert.ok(first);
  await f.c.dispatch([{ type: "dialogue_amount", amount: 70 }]);
  f.p.getPacketSender().sendInterfaceRemoval();
  coffer(f);
  const c = new ClientConnection(f.channel);
  c.player = f.p;
  await answer({ c }, 2);
  const second = f.p.getEnteredAmountAction();
  assert.ok(second);
  assert.notEqual(second, first);
  assert.equal(f.c.turnPackets.length, 1);
  f.c.processTurnPackets();
  assert.equal(f.p.getEnteredAmountAction(), second);
  assert.equal(f.p.getAttribute(BH_COFFER), 100);
  await send(f, { type: "dialogue_amount", amount: 20 });
  assert.equal(f.inv.getAmount(I.COINS), 20);
  assert.equal(f.p.getAttribute(BH_COFFER), 80);
});

test("a coffer reply leaves a replacement amount action and a bank alone", async t => {
  const f = actor(t);
  f.p.setAttribute(BH_COFFER, 100);
  coffer(f);
  await answer(f, 2);
  await f.c.dispatch([{ type: "dialogue_amount", amount: 60 }]);
  f.p.getPacketSender().sendInterface(12);
  const action = { execute() { assert.fail("the bank did not ask for this amount"); } };
  f.p.setEnteredAmountAction(action);
  f.c.processTurnPackets();
  assert.equal(f.p.getEnteredAmountAction(), action);
  assert.equal(f.p.getInterfaceId(), 12);
  assert.equal(f.p.getAttribute(BH_COFFER), 100);
});

test("all exit gates cross into the lobby and logout clears the pair, hint and timers", t => {
  const { AreaManager } = require("../dist/game/model/areas/AreaManager");
  const state = require("../plugins/minigames/bountyhunter/State.BountyHunter");
  const f = actor(t), other = actor(t), sender = f.p.getPacketSender();
  function enter(x, y, arena) {
    f.p.setLocation(new core.Location(x, y));
    AreaManager.process(f.p);
    assert.deepEqual([state.inArena(f.p), state.inLobby(f.p)], [arena, !arena]);
  }
  enter(3423, 4050, true);
  for (const exit of state.CRATER.exits) {
    enter(exit.to.x, exit.to.y, false);
    enter(exit.x, exit.y, true);
  }
  state.targets.set(f.p, other.p);
  state.targets.set(other.p, f.p);
  state.lobbyTicks.set(f.p, 55);
  const Hud = require("../plugins/minigames/bountyhunter/Hud.BountyHunter");
  Hud.sync(f.p);
  const hint = sender.getHintArrowGeneration();
  f.p.getArea().leave(f.p, true);
  assert.equal(state.targetOf(f.p), null);
  assert.equal(state.targetOf(other.p), null);
  assert.equal(state.lobbyTicks.has(f.p), false);
  assert.equal(state.inCrater(f.p), false);
  assert.ok(sender.getHintArrowGeneration() > hint);
  for (const key of ["bh_in_bh", "bh_in_lobby", "target_exists", "bh_lobby_timer", "target_pj_countdown"]) {
    assert.equal(sender.getVarbit(core.CacheDefinitions.getVarbitId(key)), 0, key);
  }
});

test("a replacement arrow and overlay outlive target loss", t => {
  const f = actor(t), other = actor(t), sender = f.p.getPacketSender();
  const state = require("../plugins/minigames/bountyhunter/State.BountyHunter");
  const Hud = require("../plugins/minigames/bountyhunter/Hud.BountyHunter");
  state.lobby.add(f.p);
  state.targets.set(f.p, other.p);
  t.after(() => { state.targets.delete(f.p); state.lobby.delete(f.p); });
  Hud.sync(f.p);
  sender.sendPositionalHint(new core.Location(3222, 3218));
  const generation = sender.getHintArrowGeneration(), overlay = (161 << 16) | 15;
  sender.sendSubInterface(overlay, 77, 1);
  state.targets.delete(f.p);
  Hud.sync(f.p);
  assert.equal(sender.getHintArrowGeneration(), generation);
  assert.equal(sender.getSubInterfaceAt(overlay).groupId, 77);
});

test("a queued Ferox reply cannot replace the bank or cross a cancelled teleport", async t => {
  const f = actor(t, [3140, 3626]), player = f.p, at = player.getLocation().clone();
  const objectId = core.ObjectIdentifiers.BOUNTY_HUNTER_PORTAL;
  for (const skill of [core.Skill.ATTACK, core.Skill.STRENGTH, core.Skill.DEFENCE, core.Skill.HITPOINTS]) {
    player.getSkillManager().setMaxLevels(skill, 80, false).setCurrentLevel(skill, 80, false);
  }
  player.setAttribute("bounty-hunter:rules-accepted", true);
  function open() {
    PM.emitObjectInteraction({ player, object: new core.GameObject(objectId, at, 10, 0, null), objectId,
      clickType: 1, option: "enter", definition: core.ObjectDefinition.forId(objectId),
      location: { x: at.getX(), y: at.getY(), z: 0 }, handled: false });
    assert.match(pending(f).title, /Teleport/);
  }
  open();
  interrupted["cancelled teleport"](player);
  await answer(f, 1);
  assert.ok(at.equals(player.getLocation()));
  open();
  player.getPacketSender().sendInterface(12);
  await answer(f, 1);
  assert.equal(player.getInterfaceId(), 12);
  assert.ok(at.equals(player.getLocation()));
  player.getPacketSender().sendInterfaceRemoval();
  open();
  await answer(f, 1);
  assert.ok(player.getLocation().equals(new core.Location(3423, 4061)));
});

test("target teleport confirmation cannot switch targets or consume runes on a cancelled cast", async t => {
  const f = actor(t), target = actor(t), other = actor(t), player = f.p;
  const state = require("../plugins/minigames/bountyhunter/State.BountyHunter");
  const spell = core.CacheDefinitions.getSpellByName("Teleport to Target");
  const cast = widget(spell.widgetId >>> 16, spell.widgetId & 65535, -1, spell.itemId);
  player.getSkillManager().setCurrentLevel(core.Skill.MAGIC, 99, false);
  player.setAttribute("bounty-hunter:target-teleport-unlocked", true);
  player.getPacketSender().sendVarbit(core.CacheDefinitions.getVarbitId("bounty_teleport_warning"), 1);
  for (const id of [I.LAW_RUNE, I.DEATH_RUNE, I.CHAOS_RUNE]) f.inv.add(plain(id, 2), false);
  state.targets.set(player, target.p);
  t.after(() => state.targets.delete(player));
  await send(f, cast);
  assert.ok(pending(f));
  state.targets.set(player, other.p);
  await answer(f, 1);
  assert.equal(player.isTeleportingReturn(), false);
  assert.equal(f.messages.at(-1), "Your target has changed. Cast the spell again.");
  await send(f, { ...cast });
  assert.ok(pending(f));
  interrupted["cancelled teleport"](player);
  await answer(f, 1);
  for (const id of [I.LAW_RUNE, I.DEATH_RUNE, I.CHAOS_RUNE]) assert.equal(f.inv.getAmount(id), 2);
  await send(f, { ...cast });
  await answer(f, 1);
  assert.equal(player.isTeleportingReturn(), true);
  for (const id of [I.LAW_RUNE, I.DEATH_RUNE, I.CHAOS_RUNE]) assert.equal(f.inv.getAmount(id), 1);
});

test("a stale or malformed skip cannot affect a new HUD, while a fresh skip works", async t => {
  const f = actor(t), other = actor(t), sender = f.p.getPacketSender(), target = (161 << 16) | 3;
  const state = require("../plugins/minigames/bountyhunter/State.BountyHunter");
  state.targets.set(f.p, other.p);
  state.targets.set(other.p, f.p);
  t.after(() => { state.targets.delete(f.p); state.targets.delete(other.p); });
  sender.sendSubInterface(target, 90, 1);
  await f.c.dispatch([widget(90, 16)]);
  sender.sendSubInterface(target, 77, 1);
  f.c.processTurnPackets();
  assert.equal(sender.getSubInterfaceAt(target).groupId, 77);
  sender.sendSubInterface(target, 90, 1);
  await send(f, widget(90, 16, 5));
  assert.equal(state.targetOf(f.p), other.p);
  await send(f, widget(90, 16));
  assert.equal(state.targetOf(f.p), null);
  assert.equal(state.targetOf(other.p), null);
});

function wire(hex) {
  const packets = decodeClientPackets(Buffer.from(hex, "hex"));
  assert.equal(packets.length, 1);
  return packets[0];
}

function skull(t) {
  const f = actor(t), player = f.p, npcId = core.NpcIdentifiers.EMBLEM_TRADER_2;
  const npc = new core.NPC(npcId, player.getLocation().clone()), definition = npc.getDefinition();
  const clickType = definition.getActions().indexOf("Skull") + 1;
  assert.ok(clickType);
  assert.ok(PM.emitNpcInteraction({ player, npc, npcId, definition, clickType, handled: false }));
  const group = () => player.getPacketSender().getChatboxGroupId();
  assert.equal(group(), 217);
  return { f, group, player };
}

for (const [name, packet] of [
  ["native button", wire("1700d90005ffffffff")],
  ["unused resume index", wire("3eff7f00d90005")],
  ["static resume index", wire("3e008500d90005")],
  ["split button", { ...widget(217, 5), widgetId: undefined }],
  ["null slot", { ...widget(217, 5), slot: null }],
  ["unsigned slot", widget(217, 5, 65535)],
]) {
  test("trader Continue accepts " + name + " and rejects occupied slots", async t => {
    const { f, group } = skull(t);
    for (const bad of [wire("1700d900050007ffff"), wire("3e008700d90005"),
      { type: "dialogue_continue", groupId: 217, childId: 5, childIndex: 5 }]) {
      await send(f, bad);
      assert.equal(group(), 217);
    }
    await send(f, packet);
    assert.equal(group(), 219);
    await answer(f, 1);
    assert.equal(group(), 229);
    await send(f, wire("3e008400e50004"));
    assert.equal(group(), -1);
  });
}

test("native item and NPC resumes accept the displayed static child", async t => {
  const f = actor(t), sender = f.p.getPacketSender();
  f.inv.setItem(0, plain(I.ESOTERIC_EMBLEM_TIER_1_));
  f.p.setAttribute(POINTS, 0);
  offer(f);
  await answer(f, 1);
  assert.equal(sender.getChatboxGroupId(), 193);
  await send(f, wire("3e008000c10000"));
  assert.equal(sender.getChatboxGroupId(), 231);
  await send(f, wire("3e008500e70005"));
  assert.notEqual(sender.getChatboxGroupId(), 231);
});

const prompts = {
  "amount prompt": { get: p => p.getEnteredAmountAction(), open(p, action) {
    p.setEnteredAmountAction(action);
    p.getPacketSender().sendEnterAmountPrompt("Another amount");
  } },
  "text prompt": { get: p => p.getEnteredSyntaxAction(), open(p, action) {
    p.setEnteredSyntaxAction(action);
    p.getPacketSender().sendEnterInputPrompt("Another name");
  } },
};

// Only a bank ends the reading: it covers the backpack.
for (const before of ["BUSY write", "amount prompt", "text prompt", "main window", "bank", "uninterrupted reading"]) {
  test("Play redraw after " + before, async t => {
    const f = actor(t, [3222, 3218]), id = I.TARGET_TELEPORT_SCROLL;
    PM.emitPlayerLogin({ player: f.p, username: f.p.getUsername(), isNewAccount: false });
    await Promise.resolve();
    f.inv.setItem(0, plain(id));
    assert.ok(use(f, id, "Read"));
    const other = { execute() { assert.fail("another feature's prompt"); } }, plays = before !== "bank";
    if (before === "BUSY write") f.p.getPacketSender().sendVarbit(12393, 0);
    if (before === "bank") f.p.getPacketSender().sendInterface(12);
    if (before === "main window") f.p.getPacketSender().sendInterface(119);
    prompts[before]?.open(f.p, other);
    await f.c.dispatch([wire("17017a0048ffffffff"), wire("3e008000c10000")]);
    f.c.processTurnPackets();
    assert.equal(f.p.getPacketSender().getChatboxGroupId(), 193);
    await send(f, wire("3e008000c10000"));
    assert.equal(pending(f) !== null, plays);
    if (prompts[before]) assert.equal(prompts[before].get(f.p), other);
    await answer(f, 1);
    assert.equal(f.inv.getAmount(id), plays ? 0 : 1);
    assert.equal(f.p.getAttribute("bounty-hunter:target-teleport-unlocked") === true, plays);
  });
}

for (const mode of ["reassigned", "unchanged", "foreign overlay"]) {
  test("queued Skip with " + mode + " target display", async t => {
    const f = actor(t), a = actor(t), b = actor(t), sender = f.p.getPacketSender();
    const state = require("../plugins/minigames/bountyhunter/State.BountyHunter");
    const targets = require("../plugins/minigames/bountyhunter/Targets.BountyHunter");
    const uid = (161 << 16) | 3;
    t.after(() => {
      for (const { p } of [f, a, b]) {
        state.arena.delete(p);
        state.targets.delete(p);
      }
    });
    sender.sendSubInterface(uid, 90, 1);
    state.arena.add(f.p);
    state.arena.add(a.p);
    targets._test.matchTick();
    assert.equal(state.targetOf(f.p), a.p);
    await send(f, wire("17005a00100007ffff"));
    assert.equal(state.targetOf(f.p), a.p);
    await f.c.dispatch([mode === "unchanged" ? wire("17005a0010ffffffff") : widget(90, 16)]);
    if (mode !== "unchanged") {
      targets.clearTarget(a.p, "left");
      state.arena.delete(a.p);
      state.arena.add(b.p);
      if (mode === "foreign overlay") sender.sendSubInterface(uid, 77, 1);
    }
    const mount = sender.getSubInterfaceAt(uid);
    targets._test.matchTick();
    f.c.processTurnPackets();
    if (mode === "unchanged") {
      assert.equal(state.targetOf(f.p), null);
      assert.ok(state.skipped.get(f.p) === a.p);
      return;
    }
    assert.ok(state.targetOf(f.p) === b.p);
    assert.ok(state.targetOf(b.p) === f.p);
    assert.equal(state.skipped.has(f.p), false);
    if (mode === "foreign overlay") {
      assert.equal(sender.getSubInterfaceAt(uid), mount);
      assert.equal(mount.groupId, 77);
      return;
    }
    await send(f, wire("17005a0010ffffffff"));
    assert.equal(state.targetOf(f.p), null);
    assert.ok(state.skipped.get(f.p) === b.p);
  });
}

test("the trader's player line and skull statement accept only their own continues", async t => {
  const { f, player, group } = skull(t);
  await send(f, { type: "dialogue_continue", widgetId: 217 << 16, childIndex: -1 });
  assert.match(pending(f).title, /PK skull/);
  await answer(f, 1);
  assert.equal(group(), 229);
  for (const packet of [widget(239, 15), widget(161, 62)]) {
    const input = { player, packet, handled: false };
    PM.emitCustomEvent("player:input", input);
    assert.equal(input.handled, false);
  }
  for (const bad of [widget(229, 4, 2), { ...widget(229, 4), widgetId: 239 << 16 | 15 },
    { ...widget(161, 62), widgetId: 229 << 16 | 4 }]) {
    await send(f, bad);
    assert.equal(group(), 229);
  }
  await send(f, widget(229, 4));
  assert.equal(group(), -1);
});

test("a cancelled shutdown retires pending money input without charging or locking the player", async t => {
  const f = actor(t);
  f.p.setRegistered(false);
  assert.ok(World.getPlayers().add(f.p));
  t.after(() => World.getPlayers().remove(f.p));
  f.p.setAttribute(BH_COFFER, 100);
  coffer(f);
  await answer(f, 2);
  const error = console.error;
  t.mock.method(console, "error", (...args) => {
    if (!String(args[0]).startsWith("[shutdown] afterPersist hook failed")) error(...args);
  });
  let persisted = false;
  await new Promise(resolve => Server.shutdown("test", {
    afterPersist() { persisted = true; throw new Error("called off"); }, onCancelled: resolve,
  }));
  assert.ok(persisted);
  assert.equal(Server.isShuttingDown(), false);
  await send(f, { type: "dialogue_amount", amount: 80 });
  assert.equal(f.p.getAttribute(BH_COFFER), 100);
  assert.equal(f.inv.getAmount(I.COINS), 0);
  assert.equal(f.p.getMovementQueue().isMovementBlocked(), false);
  coffer(f);
  await answer(f, 2);
  await send(f, { type: "dialogue_amount", amount: 30 });
  assert.equal(f.inv.getAmount(I.COINS), 30);
  assert.equal(f.p.getAttribute(BH_COFFER), 70);
});

// How each window opens, and whether core lets a spell be cast beside it. The bank covers the backpack.
const windows = {
  "no window": { cast: true, open() {} },
  "All Settings": { cast: true, open: f => send(f, wire("1700740020ffffffff")), group: 134 },
  "equipment stats": { open: f => send(f, wire("1701830001ffffffff")), group: 84 },
  "items kept on death": { open: f => send(f, wire("1701830005ffffffff")), group: 4 },
  "guide prices": { open: f => send(f, wire("1701830003ffffffff")), group: 464 },
  "combat achievements": { open: f => PM.emitCustomEvent("combat-achievements:open", { player: f.p }), group: 717 },
  "kill log": { open: f => PM.emitCustomEvent("kill-log:open", { player: f.p }), group: 549 },
  "quest scroll": { open: f => f.p.getPacketSender().sendInterface(119), group: 119 },
  "bank": { bank: true, open: f => f.p.getPacketSender().sendInterface(12), group: 12 },
};
for (const [name, { open, group = -1, cast = false, bank = false }] of Object.entries(windows)) {
  test("crate, scroll, Skip and Teleport to Target beside " + name, async t => {
    const state = require("../plugins/minigames/bountyhunter/State.BountyHunter");
    const spell = core.CacheDefinitions.getSpellByName("Teleport to Target");
    async function fresh() {
      const f = actor(t), other = actor(t);
      state.targets.set(f.p, other.p);
      state.targets.set(other.p, f.p);
      t.after(() => { state.targets.delete(f.p); state.targets.delete(other.p); });
      f.p.getPacketSender().sendSubInterface((161 << 16) | 3, 90, 1);
      f.inv.setItem(7, plain(I.BOUNTY_CRATE_TIER_1_));
      f.inv.setItem(8, plain(I.TARGET_TELEPORT_SCROLL));
      await open(f);
      assert.equal(f.p.getInterfaceId(), group);
      return { ...f, other: other.p };
    }
    let f = await fresh();
    await send(f, wire("190095000000076db2"));
    assert.equal(f.inv.getAmount(I.BOUNTY_CRATE_TIER_1_), bank ? 1 : 0);

    f = await fresh();
    await send(f, { ...widget(149, 0, 8, I.TARGET_TELEPORT_SCROLL), buttonNum: 2 });
    assert.equal(f.p.getPacketSender().getChatboxGroupId(), bank ? -1 : 193);
    await send(f, wire("3e008000c10000"));
    await answer(f, 1);
    assert.equal(f.p.getAttribute("bounty-hunter:target-teleport-unlocked") === true, !bank);

    f = await fresh();
    await send(f, wire("17005a0010ffffffff"));
    assert.equal(state.targetOf(f.p), null);

    f = await fresh();
    f.other.isSkulled = () => true;
    f.p.setAttribute("bounty-hunter:skulled-skips", [Date.now(), Date.now()]);
    await send(f, wire("17005a0010ffffffff"));
    assert.match(pending(f).title, /Skip/);
    assert.equal(state.targetOf(f.p), f.other);
    await answer(f, 1);
    assert.equal(state.targetOf(f.p), null);

    f = await fresh();
    f.p.getSkillManager().setCurrentLevel(core.Skill.MAGIC, 99, false);
    f.p.setAttribute("bounty-hunter:target-teleport-unlocked", true);
    f.p.getPacketSender().sendVarbit(core.CacheDefinitions.getVarbitId("bounty_teleport_warning"), 1);
    for (const id of [I.LAW_RUNE, I.DEATH_RUNE, I.CHAOS_RUNE]) f.inv.add(plain(id), false);
    await send(f, widget(spell.widgetId >>> 16, spell.widgetId & 65535, -1, spell.itemId));
    assert.equal(pending(f) !== null, cast);
    await answer(f, 1);
    assert.equal(f.p.isTeleportingReturn(), cast);
  });
}

// Pressed with the client's own bytes: what opens over the question or holds the player, and the answer behind it.
const beside = {
  "All Settings": f => send(f, wire("1700740020ffffffff")),
  "equipment stats": f => send(f, wire("1701830001ffffffff")),
  "items kept on death": f => send(f, wire("1701830005ffffffff")),
  "an amount prompt": f => f.p.getPacketSender().sendEnterAmountPrompt("Amount"),
  "a BUSY write": f => f.p.getPacketSender().sendVarbit(12393, 0),
  "a released movement hold": f => f.p.getMovementQueue().setBlockMovement(true).setBlockMovement(false),
  "a movement hold": f => f.p.getMovementQueue().setBlockMovement(true),
};
for (const [name, open] of Object.entries(beside)) test("the trader, the portal, the scroll and a crate answer with " + name, async t => {
  let f = actor(t);
  f.inv.setItem(0, plain(I.ESOTERIC_EMBLEM_TIER_1_));
  f.p.setAttribute(POINTS, 0);
  offer(f);
  await open(f);
  await answer(f, 1);
  assert.ok(f.p.getAttribute(POINTS) > 0, "the emblem is sold");

  const { f: trader, player } = skull(t);
  await open(trader);
  await send(trader, wire("1700d90005ffffffff"));
  await answer(trader, 1);
  assert.equal(player.isSkulled(), true);

  f = actor(t);
  const at = f.p.getLocation(), objectId = core.ObjectIdentifiers.BOUNTY_HUNTER_PORTAL_2;
  PM.emitObjectInteraction({ player: f.p, object: new core.GameObject(objectId, at, 10, 0, null), objectId, clickType: 1,
    option: "enter", definition: core.ObjectDefinition.forId(objectId), location: { x: at.getX(), y: at.getY(), z: 0 }, handled: false });
  await open(f);
  await answer(f, 1);
  assert.ok(f.p.getLocation().getY() < 4000, "back at the Enclave");

  f = actor(t);
  f.inv.setItem(7, plain(I.BOUNTY_CRATE_TIER_1_)).setItem(8, plain(I.TARGET_TELEPORT_SCROLL));
  await open(f);
  await send(f, wire("190095000000076db2"));
  assert.equal(f.inv.getAmount(I.BOUNTY_CRATE_TIER_1_), 0);
  await send(f, { ...widget(149, 0, 8, I.TARGET_TELEPORT_SCROLL), buttonNum: 2 });
  await send(f, wire("3e008000c10000"));
  await answer(f, 1);
  assert.equal(f.p.getAttribute("bounty-hunter:target-teleport-unlocked"), true);
});

test("a bank opened after a question refuses its reply", async t => {
  const f = actor(t), sender = f.p.getPacketSender();
  await send(f, wire("1700740020ffffffff"));
  f.inv.setItem(8, plain(I.TARGET_TELEPORT_SCROLL));
  await send(f, { ...widget(149, 0, 8, I.TARGET_TELEPORT_SCROLL), buttonNum: 2 });
  assert.equal(sender.getChatboxGroupId(), 193);
  await f.c.dispatch([wire("3e008000c10000")]);
  sender.sendInterface(12);
  f.c.processTurnPackets();
  assert.equal(pending(f), null);
  assert.equal(f.p.getInterfaceId(), 12);
  assert.equal(f.inv.getAmount(I.TARGET_TELEPORT_SCROLL), 1);

  const { f: trader, player } = skull(t);
  await send(trader, wire("1700d90005ffffffff"));
  assert.match(pending(trader).title, /PK skull/);
  player.getPacketSender().sendInterface(12);
  await answer(trader, 1);
  assert.equal(player.getInterfaceId(), 12);
  assert.equal(player.isSkulled(), false);
});

const DRAGS = {
  "dragged to a free slot": [0, 9], "dragged onto another item": [0, 1], "with another item dragged onto it": [1, 0],
  "dragged onto an equal one": [0, 2], "with an equal one dragged onto it": [2, 0],
};
/** INVENTORY_MOVE, as the client sends an item dragged to another backpack slot. */
async function drag(f, [from, to]) {
  const items = f.inv.getItems(), item = items[from];
  await send(f, decodeClientPackets(Buffer.from([242, 0, from, 0, to]))[0]);
  assert.ok(items[to] === item, "the item moved");
  tick(f);
}
for (const [name, slots] of Object.entries(DRAGS)) {
  test("an emblem " + name + " while the trader asks is still sold, once", async t => {
    const f = actor(t), id = I.ESOTERIC_EMBLEM_TIER_1_, spare = plain(id);
    f.inv.setItem(0, plain(id)).setItem(1, plain(I.TINDERBOX)).setItem(2, spare);
    f.p.setAttribute(POINTS, 0);
    offer(f);
    await drag(f, slots);
    await answer(f, 1);
    assert.ok(f.p.getAttribute(POINTS) > 0);
    assert.equal(f.inv.getAmount(id), 1);
    assert.ok(f.inv.getItems().includes(spare) && spare.getId() === id);
    assert.equal(f.inv.getAmount(I.TINDERBOX), 1);
  });

  for (const when of ["box", "question"]) test("a target teleport scroll " + name + " on the " + when + " still teaches the spell, once", async t => {
    const f = actor(t), id = I.TARGET_TELEPORT_SCROLL, spare = plain(id);
    f.inv.setItem(0, plain(id)).setItem(1, plain(I.TINDERBOX)).setItem(2, spare);
    assert.ok(use(f, id, "Read", 0));
    if (when === "box") await drag(f, slots);
    await send(f, { type: "dialogue_continue", widgetId: 193 << 16, childIndex: 0 });
    if (when === "question") await drag(f, slots);
    await answer(f, 1);
    assert.equal(f.p.getAttribute("bounty-hunter:target-teleport-unlocked"), true);
    assert.equal(f.inv.getAmount(id), 1);
    assert.ok(f.inv.getItems().includes(spare) && spare.getId() === id);
  });

  if (!name.includes("equal")) for (const [option, balance, held] of [[1, 60, 50], [2, 0, 110]]) {
    test(`coins ${name} beside the coffer's ${option === 1 ? "deposit" : "withdrawal"} amount still move, once`, async t => {
      const f = actor(t);
      f.p.setAttribute(BH_COFFER, 10);
      f.inv.setItem(0, plain(I.COINS, 100)).setItem(1, plain(I.TINDERBOX));
      coffer(f);
      await answer(f, option);
      assert.ok(f.p.getEnteredAmountAction());
      await drag(f, slots);
      await send(f, { type: "dialogue_amount", amount: option === 1 ? 50 : 10 });
      assert.equal(f.p.getAttribute(BH_COFFER), balance);
      assert.equal(f.inv.getAmount(I.COINS), held);
    });
  }
}

// Coins that arrive add to the stack that is there, or make one. The coffer still takes the amount.
for (const held of [100, 0]) for (const option of [1, 2]) {
  test(`coins gained with ${held} held beside the coffer's ${option === 1 ? "deposit" : "withdrawal"} amount leave it usable, once`, async t => {
    const f = actor(t);
    f.p.setAttribute(BH_COFFER, 10);
    if (held) f.inv.setItem(0, plain(I.COINS, held));
    coffer(f);
    await answer(f, option);
    f.inv.adds(I.COINS, 50);
    tick(f);
    await send(f, { type: "dialogue_amount", amount: option === 1 ? 50 : 10 });
    assert.deepEqual([f.p.getAttribute(BH_COFFER), f.inv.getAmount(I.COINS)], option === 1 ? [60, held] : [0, held + 60]);
  });
}

test("a Telekinetic Grab of coins that lands on the coffer's amount leaves it usable", async t => {
  const f = actor(t), { MAGIC } = core.Skill, at = new core.Location(HOME[0] + 1, HOME[1], 0);
  f.p.getSkillManager().setMaxLevel(MAGIC, 99).setCurrentLevel(MAGIC, 99, false);
  f.p.setAttribute(BH_COFFER, 10);
  f.inv.setItem(0, plain(I.COINS, 100)).setItem(1, plain(I.LAW_RUNE)).setItem(2, plain(I.AIR_RUNE));
  core.ItemOnGroundManager.registerLocation(f.p, plain(I.COINS, 50), at);
  const spell = core.CacheDefinitions.getSpellByName("Telekinetic Grab");
  await send(f, { type: "spell_on_ground", spellWidget: spell.widgetId, spellChild: -1, spellItemId: spell.itemId,
    groundItemId: I.COINS, x: at.getX(), y: at.getY() });
  assert.equal(f.inv.getAmount(I.LAW_RUNE), 0, f.messages.join(" | "));
  coffer(f);
  await answer(f, 1);
  assert.equal(f.inv.getAmount(I.COINS), 100, "still flying");
  for (let i = 0; i < 4; i++) tick(f);
  assert.equal(f.inv.getAmount(I.COINS), 150, f.messages.join(" | "));
  await send(f, { type: "dialogue_amount", amount: 120 });
  assert.deepEqual([f.p.getAttribute(BH_COFFER), f.inv.getAmount(I.COINS)], [130, 30]);
});

for (const where of ["backpack", "bank", "empty bank"]) test("coins that reach the " + where + " before the PIN still let the coffer be paid", async t => {
  const pin = require("../plugins/interface/bankpin/Common.BankPin");
  const f = actor(t), bank = f.p.getBank(0), empty = where === "empty bank";
  f.p.setAttribute(BH_COFFER, 0);
  pin.set(f.p, "hash", pin.hash(f.p, "2468"));
  f.inv.setItem(0, plain(I.COINS, 100));
  if (!empty) bank.add(plain(I.COINS, 500), false);
  coffer(f);
  await answer(f, 1);
  await send(f, { type: "dialogue_amount", amount: 250 });
  assert.equal(f.p.getInterfaceId(), pin.ids.groups.keypad);
  if (where === "backpack") f.inv.adds(I.COINS, 1);
  else bank.add(plain(I.COINS, empty ? 501 : 1), false);
  await send(f, { type: "dialogue_amount", amount: 2468 });
  assert.equal(f.p.getAttribute(BH_COFFER), 250);
  assert.equal(f.inv.getAmount(I.COINS), 0);
  assert.equal(bank.getAmount(I.COINS), 351);
});

// Every purchase mounts the store again for everyone in it. A click made before that still counts.
function storeBuyer(t) {
  const f = actor(t);
  f.p.setAttribute(POINTS, 5000);
  assert.ok(core.ShopManager.open(f.p, 1430));
  t.after(() => core.ShopManager.close(f.p));
  return f;
}
const buyOne = f => ({ ...widget(300, 16, 1, core.ShopManager.getOpenShop(f.p).stock[0].itemId), buttonNum: 2 });
for (const [name, rounds] of Object.entries({ "two in one tick": [2], "three in one tick": [3], "two in two ticks": [1, 1] })) {
  test("store clicks: " + name + " each buy", async t => {
    const f = storeBuyer(t);
    const row = core.ShopManager.getOpenShop(f.p).stock[0], total = rounds.reduce((a, b) => a + b);
    for (const count of rounds) {
      await f.c.dispatch(Array.from({ length: count }, () => buyOne(f)));
      f.c.processTurnPackets();
      tick(f);
    }
    assert.equal(f.inv.getAmount(row.itemId), total);
    assert.equal(f.p.getAttribute(POINTS), 5000 - total * row.price);
  });
}

test("store clicks: one made before another player's purchase, a sale or the store opened again still buys", async t => {
  for (const before of ["another player", "a sale", "a restock", "opened again"]) {
    const f = storeBuyer(t), other = storeBuyer(t), { ShopManager } = core;
    const row = ShopManager.getOpenShop(f.p).stock[0];
    f.inv.setItem(5, plain(row.itemId === I.LOGS ? I.RAKE : I.LOGS));
    const sale = { ...widget(301, 0, 5, f.inv.get(5).getId()), buttonNum: 2 };
    await f.c.dispatch(before === "a sale" ? [sale, buyOne(f)] : [buyOne(f)]);
    if (before === "another player") await send(other, buyOne(other));
    if (before === "a restock") ShopManager.reload();
    if (before === "opened again") assert.ok(ShopManager.open(f.p, 1430));
    f.c.processTurnPackets();
    assert.equal(f.inv.getAmount(row.itemId), 1, before);
    assert.equal(f.p.getAttribute(POINTS), 5000 - row.price, before);
    ShopManager.close(other.p);
  }
});

test("store clicks: one from another shop buys nothing in the store", async t => {
  const f = storeBuyer(t), { ShopManager } = core;
  const click = buyOne(f);
  assert.ok(ShopManager.open(f.p, 1));
  await f.c.dispatch([{ ...click }]);
  assert.ok(ShopManager.open(f.p, 1430));
  f.c.processTurnPackets();
  assert.equal(f.inv.getAmount(click.itemId), 0);
  assert.equal(f.p.getAttribute(POINTS), 5000);
  await send(f, click);
  assert.equal(f.inv.getAmount(click.itemId), 1);
});

const portal = f => {
  const objectId = core.ObjectIdentifiers.BOUNTY_HUNTER_PORTAL, at = f.p.getLocation();
  f.p.getSkillManager().setMaxLevel(core.Skill.STRENGTH, 99).setMaxLevel(core.Skill.ATTACK, 99)
    .setMaxLevel(core.Skill.DEFENCE, 99).setMaxLevel(core.Skill.HITPOINTS, 99);
  assert.ok(PM.emitObjectInteraction({ player: f.p, object: new core.GameObject(objectId, at, 10, 0, null), objectId, clickType: 1,
    option: "enter", definition: core.ObjectDefinition.forId(objectId), location: { x: at.getX(), y: at.getY(), z: 0 }, handled: false }));
};
const line = f => f.p.getDialogueManager().getCurrent()?.getText();

// rsprox.net 806 t57-59 and 4283 t1414-1415: a second Continue counts when the next line is the same kind of box.
for (const packet of ["1700e70005ffffffff", "3eff7f00e70005"]) for (const count of [2, 3, 4]) {
  test(`${count} Continues in one tick on the Corrupted Warrior's rules, sent as ${packet}`, async t => {
    const f = actor(t, [3140, 3626]);
    portal(f);
    const lines = [line(f)];
    while (lines.length < 3) { await send(f, wire(packet)); lines.push(line(f)); }
    await send(f, wire(packet));
    assert.match(pending(f).title, /against the rules/);

    portal(f);
    assert.equal(line(f), lines[0]);
    await f.c.dispatch(Array.from({ length: count }, () => wire(packet)));
    f.c.processTurnPackets();
    if (count === 2) assert.equal(line(f), lines[2]);
    else assert.match(pending(f).title, /against the rules/, "the question stays unanswered");
    assert.notEqual(f.p.getAttribute("bounty-hunter:rules-accepted"), true);
  });
}

test("a Continue from one talk does not continue another of the same kind", async t => {
  const f = actor(t, [3140, 3626]);
  portal(f);
  const first = line(f);
  await f.c.dispatch([wire("1700e70005ffffffff")]);
  portal(f);
  f.c.processTurnPackets();
  assert.equal(line(f), first);
});

test("two Continues in one tick on the filled supply crate's box close it, and leave a talk that replaced it", async t => {
  const Supply = require("../plugins/minigames/bountyhunter/SupplyCrates.BountyHunter"), box = wire("3e008000c10000");
  for (const replaced of [false, true]) {
    const f = actor(t), type = { crate: I.BOUNTY_SUPPLY_CRATE_MANTA_RAY_, restore: I.BLIGHTED_SUPER_RESTORE_4_,
      karambwan: I.BLIGHTED_KARAMBWAN, fish: I.BLIGHTED_MANTA_RAY };
    f.inv.adds(type.restore, 1).adds(type.karambwan, 2).adds(type.fish, 8).adds(I.COINS, 1000);
    Supply._test.fill(f.p, type, 1);
    assert.equal(f.inv.getAmount(type.crate), 1);
    assert.equal(f.p.getPacketSender().getChatboxGroupId(), 193);
    await f.c.dispatch([{ ...box }, { ...box }]);
    if (replaced) portal(f);
    const shown = line(f);
    f.c.processTurnPackets();
    assert.equal(f.p.getPacketSender().getChatboxGroupId(), replaced ? 231 : -1);
    if (replaced) assert.equal(line(f), shown);
  }
});

test("Teleport to Target refuses while the player is held, and takes nothing", async t => {
  const f = actor(t), other = actor(t), state = require("../plugins/minigames/bountyhunter/State.BountyHunter");
  const spell = core.CacheDefinitions.getSpellByName("Teleport to Target"), runes = [I.LAW_RUNE, I.DEATH_RUNE, I.CHAOS_RUNE];
  f.p.getSkillManager().setCurrentLevel(core.Skill.MAGIC, 99, false);
  f.p.setAttribute("bounty-hunter:target-teleport-unlocked", true);
  for (const id of runes) f.inv.add(plain(id), false);
  state.targets.set(f.p, other.p);
  t.after(() => state.targets.delete(f.p));
  const click = widget(spell.widgetId >>> 16, spell.widgetId & 65535, -1, spell.itemId), movement = f.p.getMovementQueue();
  f.p.getPacketSender().sendVarbit(core.CacheDefinitions.getVarbitId("bounty_teleport_warning"), 1);
  movement.setBlockMovement(true);
  await send(f, { ...click });
  assert.equal(pending(f), null, "not asked while held");
  movement.setBlockMovement(false);
  await send(f, { ...click });
  assert.ok(pending(f));
  movement.setBlockMovement(true);
  await answer(f, 1);
  assert.equal(f.p.isTeleportingReturn(), false);
  assert.deepEqual(runes.map(id => f.inv.getAmount(id)), [1, 1, 1], "held at the answer");
  movement.setBlockMovement(false);
  await send(f, { ...click });
  await answer(f, 1);
  assert.equal(f.p.isTeleportingReturn(), true);
  assert.deepEqual(runes.map(id => f.inv.getAmount(id)), [0, 0, 0]);
});
