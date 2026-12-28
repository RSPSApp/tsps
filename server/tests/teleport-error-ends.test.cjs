// Run after `yarn build`: node --test tests/teleport-error-ends.test.cjs
// An error part-way through a teleport ends it: the player is free, on the tile they left or the one they went to, and
// what the teleport costs is taken once. Real logins, world ticks, spells, tablets and jewellery; the step that fails
// is made to throw.
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
require("./helpers/isolated-plugin-runtime.cjs")("teleport-error-ends");
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { World } = require("../dist/game/World");
const { MultiChatboxPrompt } = require("../dist/game/model/menu/MultiChatboxPrompt");
const HomeTeleport = require("../plugins/combat/HomeTeleportSequence");
const DeathsOffice = require("../plugins/areas/deathsoffice/Instance.DeathsOffice");
const LeagueHomeTeleport = require("../plugins/modes/leagueareas/HomeTeleport.LeagueAreaUnlocks");
const LeagueAreas = require("../plugins/modes/leagueareas/Common.LeagueAreaUnlocks");
const GodWars = require("../plugins/bosses/godwars/Common.GodWars");
const ObstacleRunner = require("../plugins/skills/agility/ObstacleRunner.Agility");
const QuestRuntime = require("../plugins/quests/QuestRuntime");
const SpiritTrees = require("../plugins/world/SpiritTrees.plugin")._test;
const FairyRings = require("../plugins/world/FairyRings.plugin")._test;

const START = [3222, 3218], LAND = [3100, 3500], VARROCK = [3213, 3424], EDGEVILLE = [3087, 3496];
const BUSY_VARBIT = 12393, MINIMAP_VARBIT = 6719, LAW_RUNE = 563, AIR_RUNE = 556, FIRE_RUNE = 554;
const CAST = 714, REAPPEAR = 715;
let core, I;
let next = 0;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  require("./helpers/without-tutorial-island.cjs")();
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  core.RegionManager.init();
  PM.emitServerStartup({});
  for (const [x, y] of [START, LAND, VARROCK, EDGEVILLE]) core.RegionManager.loadMapFiles(x, y, true);
});

function channel() {
  const listeners = [];
  return {
    kind: "test", remoteAddress: "127.0.0.1", readyState: 1, connected: true,
    isOpen() { return this.readyState === 1; }, send: () => true, onData() {}, onError() {},
    onClose(listener) { listeners.push(listener); },
    close() {
      if (this.readyState !== 1) return;
      this.readyState = 3;
      this.connected = false;
      for (const listener of listeners) listener(1006, "");
    },
    disconnect() { this.close(); },
  };
}

const ticks = (n) => { for (let i = 0; i < n; i++) World.process(); };

/** A player in Lumbridge with a teleport of each kind, and the errors the server logs from then on. */
async function enter(t) {
  const socket = channel();
  const connection = new ClientConnection(socket);
  const name = `telefail${next++}`;
  connection.pending = { username: name, credentialName: name, isNewLoginAccount: true, profile: "main", passwordHash: "x",
    save: null, loginTokens: null, reconnect: false };
  connection.enterWorld(0, 0);
  const { player } = connection;
  player.moveTo(new core.Location(...START, 0));
  player.needsPlacement = false;
  PM.emitCustomEvent("account:skip-onboarding", { player });
  await new Promise((resolve) => setImmediate(resolve));
  player.getPacketSender().sendInterfaceRemoval();
  player.getInventory().resetItems();
  player.getSkillManager().setMaxLevels(core.Skill.MAGIC, 99, false).setCurrentLevel(core.Skill.MAGIC, 99, false);
  for (const [id, amount] of [[LAW_RUNE, 5], [AIR_RUNE, 15], [FIRE_RUNE, 5], [I.VARROCK_TELEPORT, 3], [I.AMULET_OF_GLORY_4_, 1]]) {
    player.getInventory().addItem(new core.Item(id, amount));
  }
  ticks(3);
  t.after(() => { t.mock.restoreAll(); socket.close(); ticks(2); });
  const errors = [];
  t.mock.method(console, "error", (...args) => { if (args.some((arg) => arg?.message === "step failed")) errors.push(args[0]); });
  return { player, errors };
}

const fail = () => { throw new Error("step failed"); };
/** `object[method]` does its work and then throws, every time. */
function failAfter(t, object, method) {
  const real = object[method];
  t.mock.method(object, method, function (...args) { real.apply(this, args); fail(); });
}
/** The next call of `object[method]` for which `when` holds does its work and then throws; returns whether it has. */
function failOnce(t, object, method, when = () => true) {
  const real = object[method];
  let failed = false;
  t.mock.method(object, method, function (...args) {
    const now = !failed && when(...args);
    const result = real.apply(this, args);
    if (now) { failed = true; fail(); }
    return result;
  });
  return () => failed;
}
/** The player's animation `id` throws, every time. */
function failOn(t, player, id) {
  const real = player.performAnimation;
  t.mock.method(player, "performAnimation", function (animation) {
    if (animation?.getId() === id) fail();
    return real.call(this, animation);
  });
}

function assertFree(player, [x, y], label) {
  const at = player.getLocation();
  assert.deepEqual([at.getX(), at.getY()], [x, y], `${label}: where they are`);
  assert.deepEqual({
    teleporting: player.isTeleportingReturn(), busy: player.busy(), untargetable: player.isUntargetable(),
    held: player.getMovementQueue().isMovementBlocked(), busyVarbit: player.getPacketSender().getVarbit(BUSY_VARBIT),
    task: core.TaskManager.hasActiveTask(player, "TeleportTask"),
  }, { teleporting: false, busy: false, untargetable: false, held: false, busyVarbit: 0, task: false }, label);
}

const amount = (player, id) => player.getInventory().getAmount(id);
const varrockSpell = (player) => core.SpellTeleports.handleSelf(player, "varrock teleport");

function use(player, itemId, option) {
  const slot = player.getInventory().getSlotForItemId(itemId);
  const clickType = core.CacheDefinitions.getItem(itemId).inventoryActions.indexOf(option) + 1;
  assert.ok(clickType > 0, `${option} on ${itemId}`);
  PM.emitItemAction({ player, itemId, slot, item: player.getInventory().getItems()[slot], option, clickType, handled: false });
}
const breakTablet = (player) => use(player, I.VARROCK_TELEPORT, "Break");

test("a spell whose first tick fails doesn't move the player, who can cast again", async (t) => {
  const { player } = await enter(t);
  failAfter(t, player.getPacketSender(), "sendTeleportDestination");
  assert.throws(() => varrockSpell(player), /step failed/, "the error still reaches the caller");
  assertFree(player, START, "after the error");
  assert.equal(amount(player, LAW_RUNE), 4, "one cast's runes");
  ticks(8);
  assertFree(player, START, "8 ticks later");
  player.getPacketSender().sendTeleportDestination.mock.restore();
  varrockSpell(player);
  ticks(6);
  const at = player.getLocation();
  assert.ok(Math.abs(at.getX() - VARROCK[0]) <= 2 && Math.abs(at.getY() - VARROCK[1]) <= 2, "the next cast lands in Varrock");
});

test("a spell whose landing fails before the move leaves the player where they were", async (t) => {
  const { player, errors } = await enter(t);
  varrockSpell(player);
  failOn(t, player, core.Animation.DEFAULT_RESET_ANIMATION.getId());
  ticks(8);
  assert.equal(errors.length, 1, "logged once");
  t.mock.restoreAll();
  assertFree(player, START, "after the error");
  assert.equal(amount(player, LAW_RUNE), 4, "one cast's runes");
});

test("a tablet that fails as it is used up takes one tablet", async (t) => {
  const { player, errors } = await enter(t);
  failAfter(t, player.getInventory(), "deleteNumber");
  breakTablet(player);
  ticks(8);
  assert.equal(amount(player, I.VARROCK_TELEPORT), 2, "one of the three");
  assert.equal(errors.length, 1, "logged once");
  assertFree(player, START, "after the error");
});

test("jewellery whose charge fails after the landing takes one charge, and the player can walk off", async (t) => {
  const { player, errors } = await enter(t);
  use(player, I.AMULET_OF_GLORY_4_, "Rub");
  const menu = MultiChatboxPrompt.getPending(player);
  MultiChatboxPrompt.handleInterfaceActionClick({ player, buttonId: MultiChatboxPrompt.OPTIONS_WIDGET_ID,
    slot: menu.options.findIndex((option) => /^Edgeville/.test(option)) + 1 });
  failAfter(t, player.getInventory(), "refreshItems");
  ticks(8);
  assert.equal(amount(player, I.AMULET_OF_GLORY_3_), 1, "one charge");
  assert.equal(errors.length, 1, "logged once");
  assertFree(player, EDGEVILLE, "after the error");
  player.moveTo(new core.Location(...LAND, 0));
  ticks(3);
  assertFree(player, LAND, "not pulled back");
});

test("an arrival that takes hold of the player and then fails keeps its hold", async (t) => {
  const { player, errors } = await enter(t);
  core.TeleportHandler.teleport(player, new core.Location(...LAND, 0), core.TeleportType.LUNAR, false, () => {
    player.getMovementQueue().setBlockMovement(true);
    fail();
  });
  ticks(8);
  assert.equal(errors.length, 1, "run once");
  assert.equal(player.isTeleportingReturn(), false);
  assert.equal(player.getMovementQueue().isMovementBlocked(), true, "the arrival's own hold");
});

test("an item's own cast that fails on any tick lets go of the player", async (t) => {
  const cast = HomeTeleport.castOf({ steps: [[0, CAST], [3, REAPPEAR]], lockTick: 0, landTick: 3, combatInterrupts: false });
  const start = (player, onArrival = null) =>
    HomeTeleport.startItemTeleport(core, player, new core.Location(...LAND, 0), onArrival, cast);
  const first = (await enter(t)).player;
  failOn(t, first, CAST);
  assert.throws(() => start(first), /step failed/);
  assertFree(first, START, "the first tick");
  assert.equal(HomeTeleport.isCasting(first), false, "no cast is left to refuse the next");

  const landing = (await enter(t)).player;
  failOn(t, landing, REAPPEAR);
  start(landing);
  ticks(6);
  assertFree(landing, START, "the landing tick");
});

test("Death's portal lets go of a player its move failed for", async (t) => {
  const { player, errors } = await enter(t);
  DeathsOffice.throughPortal(player, fail);
  ticks(6);
  assert.equal(errors.length, 1, "logged once");
  assertFree(player, START, "after the error");
});

test("an error in letting go of the player after the landing still lets go of them", async (t) => {
  const { player, errors } = await enter(t);
  const movement = player.getMovementQueue();
  core.TeleportHandler.teleport(player, new core.Location(...LAND, 0), core.TeleportType.NORMAL, false);
  const failed = failOnce(t, movement, "reset", () => !movement.isMovementBlocked() && player.isTeleportingReturn());
  ticks(8);
  assert.ok(failed(), "the release failed");
  assert.equal(errors.length, 1, "logged once");
  assertFree(player, LAND, "after the error");
});

test("a move that fails once the tile has changed still places the player there", async (t) => {
  const { player, errors } = await enter(t);
  core.TeleportHandler.teleport(player, new core.Location(...LAND, 0), core.TeleportType.NORMAL, false);
  let placed = null;
  const real = player.moveTo;
  t.mock.method(player, "moveTo", function (tile) {
    try { return real.call(this, tile); } finally { placed = player.isNeedsPlacement(); }
  });
  const failed = failOnce(t, World, "onPlayerMoved", (mover) => mover === player);
  ticks(8);
  assert.ok(failed(), "the move failed");
  assert.equal(errors.length, 1, "logged once");
  assert.equal(placed, true, "the client is told of the move");
  const region = player.getLastKnownRegion();
  assert.deepEqual([region.getX(), region.getY()], LAND, "the region they are in");
  assertFree(player, LAND, "after the error");
});

test("an item's own cast that fails as it takes hold of the player lets go of them", async (t) => {
  const cast = HomeTeleport.castOf({ steps: [[0, CAST]], lockTick: 0, landTick: 3, combatInterrupts: false });
  const { player } = await enter(t);
  failOnce(t, player.getPacketSender(), "sendVarbit", (id, value) => id === BUSY_VARBIT && value === 1);
  assert.throws(() => HomeTeleport.startItemTeleport(core, player, new core.Location(...LAND, 0), null, cast), /step failed/);
  assertFree(player, START, "after the error");
});

test("Death's portal lets go of a player when taking hold of them, or letting go, fails; the first ends the trip", async (t) => {
  for (const [label, held] of [["taking hold", true], ["letting go", false]]) {
    const { player } = await enter(t);
    const movement = player.getMovementQueue();
    const failed = failOnce(t, movement, "reset", () => movement.isMovementBlocked() === held);
    const removed = t.mock.method(player.getPacketSender(), "sendInterfaceScript");
    let moves = 0;
    try { DeathsOffice.throughPortal(player, () => { moves++; }); } catch (error) { assert.equal(error.message, "step failed"); }
    ticks(6);
    assert.ok(failed(), `${label} failed`);
    assertFree(player, START, label);
    assert.equal(moves, held ? 0 : 1, `${label}: the trip`);
    assert.ok(removed.mock.callCount() > 0, `${label}: the overlay closes`);
    t.mock.restoreAll();
  }
});

const here = (player) => [player.getLocation().getX(), player.getLocation().getY()];

test("the ectophial lets go of a player when its pour (they stay, the phial empty) or its refill fails", async (t) => {
  const reset = () => core.Animation.DEFAULT_RESET_ANIMATION.getId();
  for (const [label, method, when] of [
    ["the pour", "performGraphic", () => true],
    ["the refill", "performAnimation", (player) => (animation) => animation.getId() === reset() && player.getLocation().getX() > 3600
      && player.getInventory().contains(I.ECTOPHIAL)],
  ]) {
    const { player } = await enter(t);
    player.getInventory().addItem(new core.Item(I.ECTOPHIAL, 1));
    const failed = failOnce(t, player, method, label === "the pour" ? when : when(player));
    use(player, I.ECTOPHIAL, "Empty");
    ticks(8);
    assert.ok(failed(), `${label} failed`);
    const landed = label === "the refill";
    assertFree(player, landed ? here(player) : START, label);
    if (landed) assert.ok(player.getLocation().getX() > 3600, `${label}: by the Ectofuntus`);
    assert.equal(amount(player, landed ? I.ECTOPHIAL : I.ECTOPHIAL_2), 1, `${label}: ${landed ? "full again" : "empty"}`);
    t.mock.restoreAll();
  }
});

test("a fairy ring lets go of a player when any of its ticks fails", async (t) => {
  for (const [label, object, method, when] of [
    ["taking hold", (p) => p.getMovementQueue(), "reset", (p) => () => p.getMovementQueue().isMovementBlocked()],
    ["the arrival", (p) => p, "moveTo", () => () => true],
    ["busy's end", (p) => p.getPacketSender(), "sendVarbit", (p) => (id, value) => id === BUSY_VARBIT && value === 0 && p.getMovementQueue().isMovementBlocked()],
  ]) {
    const { player } = await enter(t);
    const failed = failOnce(t, object(player), method, when(player));
    try { FairyRings.useExitRing({ player, objectId: core.ObjectIdentifiers.FAIRY_RING_3, location: player.getLocation().clone() }); } catch (error) { assert.equal(error.message, "step failed"); }
    ticks(10);
    assert.ok(failed(), `${label} failed`);
    assertFree(player, label === "taking hold" ? START : here(player), label);
    t.mock.restoreAll();
  }
});

/** The league home teleport's trip through Yama's portal, for a character of the league that has it. */
function yamasPortal(t, player) {
  t.mock.method(LeagueAreas, "leagueOf", () => 6);
  LeagueHomeTeleport.cast({ player, spellName: LeagueAreas.league(6).homeTeleport.spell, opId: 2, handled: false });
}

test("other travels end when their start fails, the player free where they were", async (t) => {
  const tree = () => ({ getLocation: () => new core.Location(3184, 3509, 0), getId: () => 1295, getDefinition: () => null });
  const travels = {
    "a spirit tree": (player) => {
      player.setAttribute("spirit-trees:last-destination", "Tree Gnome Village");
      SpiritTrees.lastDestinationOption({ player, object: tree() });
    },
    "a wizard's essence mine": (player) => {
      player.setAttribute("quest.rune_mysteries.stage", 6);
      const wizard = core.NPC.create(core.NpcIdentifiers.AUBURY_3, new core.Location(...START, 0));
      PM.emitNpcInteraction({ player, npc: wizard, npcId: wizard.getId(), clickType: 4, handled: false });
    },
    "a God Wars altar": (player) => GodWars.altarTeleport(player, new core.Location(...LAND, 0)),
    "Yama's portal": (player) => yamasPortal(t, player),
  };
  const failing = {
    "a spirit tree": (player) => failOnce(t, player.getMovementQueue(), "reset", () => player.getMovementQueue().isMovementBlocked()),
    "a wizard's essence mine": (player) => failOnce(t, player, "setUntargetable"),
    "a God Wars altar": (player) => failOnce(t, player, "performGraphic"),
    "Yama's portal": (player) => failOnce(t, core.TeleportHandler, "announceDestination"),
  };
  for (const [label, start] of Object.entries(travels)) {
    const { player } = await enter(t);
    t.mock.method(QuestRuntime, "getRegisteredQuests", () => []); // no quest to ask for
    const failed = failing[label](player);
    try { start(player); } catch (error) { assert.equal(error.message, "step failed"); }
    ticks(12);
    assert.ok(failed(), `${label}: the start failed`);
    assertFree(player, START, label);
    t.mock.restoreAll();
  }
});

test("a run of steps whose first tick fails lets go of the player", async (t) => {
  const { player } = await enter(t);
  let finished = null;
  assert.throws(() => ObstacleRunner.run({ player }, [{ run: fail }], { onFinish: (completed) => { finished = completed; } }), /step failed/);
  assert.equal(finished, false, "cut short");
  assert.equal(ObstacleRunner.isBusy(player), false);
  assertFree(player, START, "after the error");
});

test("an obstacle whose busy fails to clear still ends the full stall", async (t) => {
  const { player } = await enter(t);
  ObstacleRunner.run({ player }, [{ wait: 2 }, { run: () => {} }], { busyVarbit: true, agility: true });
  assert.equal(player.getCombat().isHeldStall(), true, "stalled on the obstacle");
  const failed = failOnce(t, player.getPacketSender(), "sendVarbit", (id, value) => id === BUSY_VARBIT && value === 0);
  ticks(5);
  assert.ok(failed(), "busy's clear failed");
  assert.equal(player.getCombat().isHeldStall(), false, "free to act");
  assertFree(player, START, "after the error");
});

test("busy is cleared when a step beside it fails", async (t) => {
  const ring = (player) => FairyRings.useExitRing({ player, objectId: core.ObjectIdentifiers.FAIRY_RING_3, location: player.getLocation().clone() });
  for (const [label, start, failing] of [
    ["a fairy ring's flowers", ring, (player) => failOnce(t, player, "performGraphic")],
    ["the altar's last step", (player) => GodWars.altarTeleport(player, new core.Location(...LAND, 0)),
      (player) => failOnce(t, player.getPacketSender(), "sendVarbit", (id, value) => id === MINIMAP_VARBIT && value === 0)],
    ["Yama's portal opening", (player) => yamasPortal(t, player), () => failOnce(t, World, "sendLocalGraphics")],
    ["Yama's portal landing", (player) => yamasPortal(t, player),
      (player) => {
        let held = false;
        return failOnce(t, player.getMovementQueue(), "reset", () => {
          const blocked = player.getMovementQueue().isMovementBlocked();
          held ||= blocked;
          return held && !blocked;
        });
      }],
  ]) {
    const { player } = await enter(t);
    const failed = failing(player);
    try { start(player); } catch (error) { assert.equal(error.message, "step failed"); }
    ticks(12);
    assert.ok(failed(), `${label} failed`);
    assertFree(player, label === "the altar's last step" ? LAND : START, label);
    t.mock.restoreAll();
  }
});
