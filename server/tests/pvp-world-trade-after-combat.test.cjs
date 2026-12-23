// Run after `yarn build`: node --test tests/pvp-world-trade-after-combat.test.cjs
// No trading within 20 ticks of a fight between players on PvP worlds, multi-combat aside (update of 1 October 2025,\n// "Trading Restrictions in PvP"). Real logins, world ticks and trade clicks, every plugin loaded.
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
require("./helpers/isolated-plugin-runtime.cjs")("pvp-world-trade-after-combat");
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

const LOBSTER = 379;

const SINGLE = [3100, 3540, 0], MULTI = [3200, 3560, 0], FEROX = [3137, 3627, 0], LUMBRIDGE = [3222, 3218, 0];
const BLOCK_TICKS = 20, TRADE_OPTION = 2;
const REFUSAL = "You cannot trade here.";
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
  const name = `trader${next++}`;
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
const state = ({ player }) => player.getTrading().getState();
const ask = (from, to) => from.send({ type: "player_option", index: to.player.getIndex(), option: TRADE_OPTION });
const close = (...who) => { for (const { player } of who) player.getTrading().closeTrade(); };
const pvpWorld = (t) => {
  const { hasGlobalWorldTag } = core.WorldDefinition;
  t.mock.method(core.WorldDefinition, "hasGlobalWorldTag", (tag) => tag === "pvp" || hasGlobalWorldTag(tag));
};

/** Two players on `at`; a clicks Attack on b and stops after the first swing has landed. */
async function fought(t, at, items = []) {
  const a = await enter(t, at, items), b = await enter(t, at, items);
  ticks(2); // the arrival
  await a.send({ type: "player_option", index: b.player.getIndex(), option: 1 });
  for (let i = 0; i < 12 && sinceCombat(b) === Infinity; i++) ticks(1);
  assert.notEqual(sinceCombat(b), Infinity, "the blow landed");
  for (const { player } of [a, b]) player.getCombat().reset();
  return { a, b };
}

/** Asks every tick until the trade request goes through: the ticks since the last blow when it did, and each refusal. */
async function tradeAt(t, who, other) {
  const seen = [];
  t.mock.method(who.player.getTrading(), "requestTrade", function (target) {
    seen.push(Math.min(sinceCombat(who), sinceCombat(other)));
    return Object.getPrototypeOf(this).requestTrade.call(this, target);
  });
  for (let i = 0; i < 30; i++) {
    close(who, other);
    who.said.length = 0;
    await ask(who, other);
    ticks(1);
    if (state(who) === 1) return { first: seen.at(-1), tries: seen };
    assert.ok(who.said.includes(REFUSAL), "told why");
  }
  return { first: null, tries: seen };
}

test("on a PvP world neither fighter can trade until 20 ticks after the last blow", async (t) => {
  pvpWorld(t);
  for (const role of ["a", "b"]) {
    const pair = await fought(t, SINGLE);
    const [who, other] = role === "a" ? [pair.a, pair.b] : [pair.b, pair.a];
    const { first, tries } = await tradeAt(t, who, other);
    assert.equal(first, BLOCK_TICKS, `${role}: the first request that went through`);
    assert.ok(tries.length > 1, "earlier clicks were refused");
    close(pair.a, pair.b);
  }
});
test("either player's fight is enough, wherever on a PvP world they stand", async (t) => {
  pvpWorld(t);
  const { a, b } = await fought(t, SINGLE);
  const bystander = await enter(t, SINGLE);
  ticks(2);
  for (const [who, other] of [[bystander, a], [b, bystander]]) {
    close(a, b, bystander);
    who.said.length = 0;
    await ask(who, other);
    ticks(1);
    assert.equal(state(who), 0, `${who === bystander ? "bystander" : "b"} asks`);
    assert.ok(who.said.includes(REFUSAL));
  }
  close(a, b, bystander);
  a.player.moveTo(new core.Location(...LUMBRIDGE));
  bystander.player.moveTo(new core.Location(...LUMBRIDGE));
  ticks(2);
  await ask(bystander, a);
  ticks(2);
  assert.equal(state(bystander), 0, "a fighter who walked off to Lumbridge is still held back");
});

test("multi-combat, an ordinary world and a monster's hit leave trading alone", async (t) => {
  const ordinary = await fought(t, SINGLE);
  assert.equal((await tradeAt(t, ordinary.a, ordinary.b)).tries.length, 1, "an ordinary world: the first request goes through");
  close(ordinary.a, ordinary.b);
  pvpWorld(t);
  const multi = await fought(t, MULTI);
  assert.equal((await tradeAt(t, multi.a, multi.b)).tries.length, 1, "multi-combat: the first request goes through");
  close(multi.a, multi.b);
  const x = await enter(t, SINGLE), y = await enter(t, SINGLE);
  ticks(2);
  const goblin = core.NPC.create(3029, new core.Location(...SINGLE));
  goblin.__skipDefaultRespawn = true;
  World.getAddNPCQueue().push(goblin);
  ticks(1);
  x.player.getCombat().getHitQueue().addPendingHit(new PendingHit(goblin, x.player, CombatFactory.MELEE_COMBAT,
    { delay: 0, damage: 1, rollAccuracy: false }), World.getProcessCycle() + 1);
  ticks(1);
  assert.equal(x.player.getCombat().ticksSinceAttacked(), 0, "the goblin hit");
  assert.equal((await tradeAt(t, x, y)).tries.length, 1, "a monster's hit");
  World.getRemoveNPCQueue().push(goblin);
  ticks(1);
});

test("a trade open when a fight starts closes at the next accept, and a request sent before it can't be answered", async (t) => {
  pvpWorld(t);
  const a = await enter(t, SINGLE, [[LOBSTER, 1]]), b = await enter(t, SINGLE);
  ticks(2);
  await ask(a, b); ticks(2);
  await ask(b, a); ticks(2);
  assert.deepEqual([state(a), state(b)], [2, 2], "the trade screen is open");
  b.player.getCombat().getHitQueue().addPendingHit(new PendingHit(a.player, b.player, CombatFactory.MELEE_COMBAT,
    { delay: 0, damage: 1, rollAccuracy: false }), World.getProcessCycle() + 1);
  ticks(1);
  a.player.getTrading().acceptTrade();
  assert.deepEqual([state(a), state(b)], [0, 0], "the open trade closed");
  assert.equal(a.holds(LOBSTER), 1);
  close(a, b);
  await ask(a, b); ticks(2);
  assert.equal(state(a), 0, "refused while the fight is fresh");
  const c = await enter(t, SINGLE), d = await enter(t, SINGLE);
  ticks(2);
  await ask(c, d); ticks(2);
  assert.equal(state(c), 1, "c's request waits");
  d.player.getCombat().getHitQueue().addPendingHit(new PendingHit(c.player, d.player, CombatFactory.MELEE_COMBAT,
    { delay: 0, damage: 1, rollAccuracy: false }), World.getProcessCycle() + 1);
  ticks(1);
  d.said.length = 0;
  await ask(d, c); ticks(2);
  assert.deepEqual([state(c), state(d)], [1, 0], "the answer is refused");
  assert.ok(d.said.includes(REFUSAL));
});
