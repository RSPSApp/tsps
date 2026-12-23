// Run after `yarn build`: node --test tests/wilderness-supply-pickup.test.cjs
// No food or potions off the floor within 15 ticks of a fight between players in the Wilderness and on PvP worlds,
// multi-combat aside (update of 1 October 2025, "Trading Restrictions in PvP"). Real logins, world ticks, attack clicks,
// drops, takes and Telekinetic Grabs, every plugin loaded.
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
require("./helpers/isolated-plugin-runtime.cjs")("wilderness-supply-pickup");
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { World } = require("../dist/game/World");
const { CombatFactory } = require("../dist/game/content/combat/CombatFactory");
const { PendingHit } = require("../dist/game/content/combat/hit/PendingHit");

const LOBSTER = 379, NOTED_LOBSTER = 380, RAW_SHARK = 383, PRAYER_POTION = 2434, BRONZE_DAGGER = 1205;
const LAW_RUNE = 563, AIR_RUNE = 556, OPEN_LOOTING_BAG = 22586;
const SINGLE = [3100, 3540, 0], MULTI = [3200, 3560, 0], FEROX = [3137, 3627, 0], LUMBRIDGE = [3222, 3218, 0];
const BLOCK_TICKS = 15, ATTACK_OPTION = 1;
const REFUSAL = "You can't pick that up so soon after combat.";
let core;
let next = 0;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  PM.emitServerStartup({});
  for (const [x, y] of [SINGLE, MULTI, FEROX, LUMBRIDGE]) core.RegionManager.loadMapFiles(x, y, true);
});

const ticks = (n) => { for (let i = 0; i < n; i++) World.process(); };

/** A player who logged in, on `at`, holding `items`. */
async function enter(t, at, items = []) {
  const listeners = [];
  const socket = {
    kind: "test", remoteAddress: "127.0.0.1", readyState: 1, connected: true, isOpen() { return this.readyState === 1; }, send: () => true,
    onData() {}, onError() {}, onClose(listener) { listeners.push(listener); }, disconnect() { this.close(); },
    close() { if (this.readyState === 1) { this.readyState = 3; this.connected = false; for (const listener of listeners) listener(1006, ""); } },
  };
  const connection = new ClientConnection(socket);
  const name = `pickup${next++}`;
  connection.pending = { username: name, credentialName: name, isNewLoginAccount: true, profile: "main", passwordHash: "x", save: null, loginTokens: null, reconnect: false };
  connection.enterWorld(0, 0);
  const { player } = connection;
  for (const skill of [core.Skill.HITPOINTS, core.Skill.MAGIC]) player.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevel(skill, 99, false);
  player.needsPlacement = false;
  PM.emitCustomEvent("account:skip-onboarding", { player }); // sends them to Lumbridge
  await new Promise((resolve) => setImmediate(resolve));
  player.getPacketSender().sendInterfaceRemoval();
  player.moveTo(new core.Location(...at));
  player.getInventory().resetItems();
  player.getEquipment().resetItems();
  player.setAutoRetaliate(false);
  for (const [id, amount] of items) player.getInventory().addItem(new core.Item(id, amount));
  const said = [], say = player.sendMessage;
  player.sendMessage = function (line, ...rest) { said.push(line); return say.call(this, line, ...rest); };
  t.after(() => { socket.close(); ticks(1); });
  const send = async (message) => { await connection.dispatch([message]); connection.processTurnPackets(); };
  const here = () => ({ x: player.getLocation().getX(), y: player.getLocation().getY() });
  return {
    player, said, send,
    holds: (id) => player.getInventory().getAmount(id),
    drop: (id) => send({ type: "inventory_action", widgetId: 149 << 16, slot: player.getInventory().getItems().findIndex((item) => item?.getId() === id), itemId: id, option: "Drop" }),
    take: (id) => send({ type: "ground_item_action", itemId: id, ...here(), option: "Take" }),
    grab: (id) => {
      const spell = core.CacheDefinitions.getSpellByName("Telekinetic Grab");
      return send({ type: "spell_on_ground", spellWidget: spell.widgetId, spellChild: -1, spellItemId: spell.itemId, groundItemId: id, ...here() });
    },
  };
}

/** Ticks since a player's last blow in a fight with another player, given or taken. */
const sinceCombat = ({ player }) => Math.min(player.getCombat().ticksSinceAttackedByPlayer(), player.getCombat().ticksSinceSwingAtPlayer());

/** Two players on one tile; `attacker` clicks Attack on `target` and stops after the first swing has landed. */
async function fight(t, at, items) {
  const attacker = await enter(t, at, items), target = await enter(t, at, items);
  ticks(2); // the arrival
  await attacker.send({ type: "player_option", index: target.player.getIndex(), option: ATTACK_OPTION });
  for (let i = 0; i < 12 && sinceCombat(target) === Infinity; i++) ticks(1);
  assert.notEqual(sinceCombat(target), Infinity, "the blow landed");
  for (const { player } of [attacker, target]) player.getCombat().reset();
  return { attacker, target };
}

/** Clicks Take every tick until the item comes along: how long after the last blow it did. */
async function takenAfter(who, id) {
  for (let i = 0; i < 24; i++) {
    const since = sinceCombat(who);
    await who.take(id);
    if (who.holds(id)) return since;
    ticks(1);
  }
  return null;
}

test("neither fighter picks food up in the Wilderness until 15 ticks after the last blow", async (t) => {
  for (const role of ["attacker", "target"]) {
    const who = (await fight(t, SINGLE, [[LOBSTER, 1]]))[role];
    await who.drop(LOBSTER);
    assert.equal(who.holds(LOBSTER), 0);
    assert.equal(await takenAfter(who, LOBSTER), BLOCK_TICKS, role);
    assert.ok(who.said.includes(REFUSAL), `${role} is told why`);
  }
});

test("a potion stays too; a dagger, noted food and raw food come along at once", async (t) => {
  const { target } = await fight(t, SINGLE, [[PRAYER_POTION, 1], [BRONZE_DAGGER, 1], [NOTED_LOBSTER, 5], [RAW_SHARK, 1]]);
  for (const [id, amount] of [[PRAYER_POTION, 0], [BRONZE_DAGGER, 1], [NOTED_LOBSTER, 5], [RAW_SHARK, 1]]) {
    await target.drop(id);
    await target.take(id);
    ticks(1);
    assert.equal(target.holds(id), amount, core.CacheDefinitions.getItem(id).name);
  }
});

test("an open looting bag doesn't get round it", async (t) => {
  const { target } = await fight(t, SINGLE, [[LOBSTER, 1], [OPEN_LOOTING_BAG, 1]]);
  await target.drop(LOBSTER);
  await target.take(LOBSTER);
  assert.ok(target.said.includes(REFUSAL));
  assert.equal(World.getItems().filter((stack) => stack.getOwner() === target.player.getUsername() && stack.getItem().getId() === LOBSTER && !stack.isPendingRemoval()).length, 1);
});

test("Telekinetic Grab is refused as well, and keeps its runes", async (t) => {
  const { target } = await fight(t, SINGLE, [[LOBSTER, 1], [LAW_RUNE, 1], [AIR_RUNE, 1]]);
  await target.drop(LOBSTER);
  await target.grab(LOBSTER);
  ticks(5);
  assert.deepEqual([LOBSTER, LAW_RUNE, AIR_RUNE].map(target.holds), [0, 1, 1]);
  assert.ok(target.said.includes(REFUSAL));
  while (sinceCombat(target) < BLOCK_TICKS) ticks(1);
  await target.grab(LOBSTER);
  ticks(5);
  assert.deepEqual([LOBSTER, LAW_RUNE, AIR_RUNE].map(target.holds), [1, 0, 0]);
});

test("a monster's hit doesn't count", async (t) => {
  const who = await enter(t, SINGLE, [[LOBSTER, 1]]);
  const goblin = core.NPC.create(3029, new core.Location(...SINGLE));
  goblin.__skipDefaultRespawn = true;
  World.getAddNPCQueue().push(goblin);
  ticks(1);
  who.player.getCombat().getHitQueue().addPendingHit(new PendingHit(goblin, who.player, CombatFactory.MELEE_COMBAT,
    { delay: 0, damage: 1, rollAccuracy: false }), World.getProcessCycle() + 1);
  ticks(1);
  assert.equal(who.player.getCombat().ticksSinceAttacked(), 0, "the goblin hit");
  await who.drop(LOBSTER);
  await who.take(LOBSTER);
  assert.equal(who.holds(LOBSTER), 1);
  World.getRemoveNPCQueue().push(goblin);
  ticks(1);
});

/** Walked off, or teleported, right after the blow: `at` is where the food lies. */
async function takesAt(t, at, area = null) {
  const { target } = await fight(t, SINGLE, [[LOBSTER, 1]]);
  target.player.moveTo(new core.Location(...at));
  if (area) area.add(target.player);
  ticks(1);
  await target.drop(LOBSTER);
  await target.take(LOBSTER);
  assert.ok(sinceCombat(target) < BLOCK_TICKS);
  return target.holds(LOBSTER) === 1;
}

test("multi-combat, the Ferox Enclave and ground outside the Wilderness are free", async (t) => {
  const { target } = await fight(t, MULTI, [[LOBSTER, 1]]);
  await target.drop(LOBSTER);
  await target.take(LOBSTER);
  assert.equal(target.holds(LOBSTER), 1, "multi-combat Wilderness");
  assert.equal(await takesAt(t, FEROX), true, "Ferox Enclave");
  assert.equal(await takesAt(t, LUMBRIDGE), true, "Lumbridge");
});

test("a PvP world has the rule everywhere but in an instance", async (t) => {
  const { hasGlobalWorldTag } = core.WorldDefinition;
  t.mock.method(core.WorldDefinition, "hasGlobalWorldTag", (tag) => tag === "pvp" || hasGlobalWorldTag(tag));
  assert.equal(await takesAt(t, LUMBRIDGE), false, "Lumbridge");
  class Arena extends core.PrivateArea { getName() { return "Test arena"; } }
  const arena = new Arena([new core.Boundary(3200, 3240, 3200, 3240, 0)]);
  t.after(() => arena.destroy());
  assert.equal(await takesAt(t, LUMBRIDGE, arena), true, "an instance");
});
