// Run after `yarn build`: node --test tests/archery-shutdown.test.cjs
// A server stop during an Archery Competition round: the save leaves the judge's arrows out, and a stop called off takes
// nothing from the round. Real clicks, shutdown, SQLite saves and game engine, with every plugin loaded.
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
require("./helpers/isolated-plugin-runtime.cjs")("archery-shutdown");
require("./helpers/clean-hook-log.cjs");
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, afterEach, test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { World } = require("../dist/game/World");
const { GameEngine } = require("../dist/game/GameEngine");
const { GameConstants } = require("../dist/game/GameConstants");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
const Session = require("../plugins/minigames/archerycompetition/Session.ArcheryCompetition");

const JUDGE = 6070;
const OWN_ARROWS = 3;
let core, engine, I, judge, next = 0;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  require("./helpers/without-tutorial-island.cjs")();
  new NpcDefinitionLoader().load();
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  core.ObjectDefinition.init();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(2672, 3420, true);
  PM.emitServerStartup({});
  judge = [...World.getNpcs()].find((npc) => npc?.getId() === JUDGE)
    ?? PM.spawnNpc({ id: JUDGE, x: 2669, y: 3418, z: 0, wanderRadius: 0 });
  engine = new GameEngine();
  engine.scheduleNextRun = () => {}; // ticks are driven by hand
});
afterEach(async () => {
  // The process lives on after a completed stop, so the world goes on for the next test.
  Server.shuttingDown = false;
  saves().resumeSaves();
  Session._test.setRandom(null);
  for (const player of [...World.getPlayers()].filter(Boolean)) {
    player.getSession().getChannel().close();
    for (let i = 0; i < 200 && player.isRegistered(); i++) await engine.run();
    assert.equal(player.isRegistered(), false);
  }
  await saves().flush();
});

const saves = () => GameConstants.PLAYER_PERSISTENCE;
const ticks = async (n) => { for (let i = 0; i < n; i++) await engine.run(); };
const worn = (from) => { const ammo = from.getEquipment().getItems?.()[core.Equipment.AMMUNITION_SLOT] ?? from.getEquipment()[core.Equipment.AMMUNITION_SLOT]; return ammo.getId() === I.BRONZE_ARROW ? ammo.getAmount() : 0; };
const tickets = (player) => player.getInventory().getAmount(I.ARCHERY_TICKET);

/** A paid round in the pen, the judge's ten arrows worn with three of the player's own. */
async function paidRound() {
  const listeners = [], name = `archstop${next++}`;
  const connection = new ClientConnection({
    kind: "test", remoteAddress: "127.0.0.1", open: true, isOpen() { return this.open; }, send: () => true,
    onData() {}, onError() {}, onClose(listener) { listeners.push(listener); },
    close() { if (this.open) { this.open = false; for (const listener of listeners) listener(1006, ""); } },
  });
  connection.pending = { username: name, credentialName: name, isNewLoginAccount: true, profile: "main", passwordHash: "x", save: null, loginTokens: null, reconnect: false };
  connection.enterWorld(0, 0);
  const { player } = connection;
  player.getSkillManager().setMaxLevel(core.Skill.RANGED, 60).setCurrentLevel(core.Skill.RANGED, 60);
  PM.emitCustomEvent("account:skip-onboarding", { player });
  player.moveTo(new core.Location(2672, 3420, 0));
  player.needsPlacement = false;
  await new Promise((resolve) => setImmediate(resolve));
  player.getPacketSender().sendInterfaceRemoval();
  player.getInventory().resetItems();
  player.getInventory().adds(I.COINS, 600);
  await ticks(2);
  assert.ok(Session.startRound(player));
  player.getInventory().deleteNumber(I.BRONZE_ARROW, 10);
  player.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(841));
  player.getEquipment().setItem(core.Equipment.AMMUNITION_SLOT, new core.Item(I.BRONZE_ARROW, 10 + OWN_ARROWS));
  return { name, connection, player };
}

async function fire({ connection, player }) {
  const { fired } = Session.sessionOf(player);
  await connection.dispatch([{ type: "object_option", id: 11663, x: 2679, y: 3426, clickType: 1 }]);
  for (let i = 0; i < 20 && Session.sessionOf(player).fired === fired; i++) await ticks(1);
  assert.equal(Session.sessionOf(player).fired, fired + 1);
}

for (const cancelled of [true, false]) {
  const stop = async (t) => {
    const exit = t.mock.method(process, "exit", () => {});
    t.mock.method(core.ObjectManager, "removePluginObjects", () => 0);
    t.mock.method(PM, "removeUnownedPluginNpcs", () => 0);
    await Server.gracefulShutdown("test", "exit", { afterPersist() { if (cancelled) throw "keep playing"; } });
    assert.equal(exit.mock.callCount(), cancelled ? 0 : 1);
  };
  const kind = cancelled ? "called off" : "completed";

  test(`a stop ${kind} saves without the loan and leaves a landed and a flying shot alone`, async (t) => {
    const landed = await paidRound(), flying = await paidRound();
    await fire(landed);
    await ticks(3);
    await fire(flying);
    assert.deepEqual([landed, flying].map(({ player }) => Session.sessionOf(player).shots), [1, 0]);
    await stop(t);
    for (const { name, player } of [landed, flying]) {
      const save = saves().load(name);
      assert.equal(worn(save), OWN_ARROWS);
      assert.equal(save.getInventory().some((item) => item?.getId() === I.BRONZE_ARROW), false);
      assert.equal(Session.sessionOf(player)?.fired, 1);
      assert.equal(worn(player), 9 + OWN_ARROWS);
    }
    if (!cancelled) return;
    await ticks(4);
    for (const client of [landed, flying]) {
      assert.equal(Session.sessionOf(client.player).shots, 1);
      await fire(client);
      await ticks(3);
      assert.equal(Session.sessionOf(client.player).shots, 2);
    }
  });

  if (cancelled) test("a stop called off during the Judge's talk leaves it going, and the fee is paid once", async (t) => {
    const client = await paidRound(), { connection, player } = client;
    Session.endRound(player);
    const coins = player.getInventory().getAmount(I.COINS);
    const reply = async (widget, childIndex = -1) => { await connection.dispatch([{ type: "dialogue_continue", widgetId: widget, childIndex }]); await ticks(1); };
    await connection.dispatch([{ type: "npc_option", index: judge.getIndex(), clickType: 1 }]);
    for (let i = 0; i < 20 && !player.getDialogueManager().isActive(); i++) await ticks(1);
    await reply((231 << 16) | 5);
    await reply((219 << 16) | 1, 1);
    await reply((217 << 16) | 5);
    assert.equal(player.getDialogueManager().getCurrent().getText(), "Great! That will be 200 coins then please.");
    await stop(t);
    await ticks(2);
    await reply((231 << 16) | 5);
    assert.equal(Session.sessionOf(player)?.shots, 0);
    assert.equal(player.getInventory().getAmount(I.COINS), coins - 200);
  });

  test(`a stop ${kind} keeps 1,000 unclaimed points for the Judge, paid once`, async (t) => {
    Session._test.setRandom(() => 0); // ten bulls-eyes
    const client = await paidRound(), { name, player } = client;
    for (let i = 0; i < 10; i++) {
      await fire(client);
      await ticks(3);
    }
    const round = Session.sessionOf(player);
    assert.deepEqual([round.score, round.finished, tickets(player)], [1000, true, 0]);
    await stop(t);
    assert.equal(worn(saves().load(name)), OWN_ARROWS);
    assert.ok(Session.sessionOf(player) === round);
    if (!cancelled) return;
    for (let i = 0; i < 2; i++) {
      await client.connection.dispatch([{ type: "npc_option", index: judge.getIndex(), clickType: 1 }]);
      await ticks(6);
      assert.equal(tickets(player), 100);
    }
  });
}
