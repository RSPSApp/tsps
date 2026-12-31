// Run after `yarn build`: node --test tests/mage-arena-duel-exits.test.cjs
// Kolodion's duel through a window opened between his forms and a lost connection after the win. Real client frames,
// the real game engine, logout and SQLite saves, with every plugin loaded.
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
require("./helpers/isolated-plugin-runtime.cjs")("mage-arena-duel-exits");
require("./helpers/clean-hook-log.cjs");
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, afterEach, test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { decodeClientPackets } = require("../dist/net/protocol/ClientProtocol");
const { World } = require("../dist/game/World");
const { GameEngine } = require("../dist/game/GameEngine");
const { GameConstants } = require("../dist/game/GameConstants");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
const QuestRuntime = require("../plugins/quests/QuestRuntime");

const BANK = [2541, 4717, 0];
const ARENA = [3105, 3934, 0];
// IF_BUTTONX on the worn-items tab's equipment stats button (387:1), then IF_CLOSE.
const OPEN_STATS = "5b01830001ffffffff01";
const CLOSE = "37";
const EQUIPMENT_STATS = 84;

let core, engine;
let next = 0;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  require("./helpers/without-tutorial-island.cjs")();
  new NpcDefinitionLoader().load();
  core = PluginManager.getCoreApi();
  core.ObjectDefinition.init();
  core.RegionManager.init();
  PluginManager.emitServerStartup({});
  engine = new GameEngine();
  engine.scheduleNextRun = () => {}; // ticks are driven by hand
});
afterEach(async () => {
  for (const player of [...World.getPlayers()]) if (player) await leave(player);
  await GameConstants.PLAYER_PERSISTENCE.flush();
});

const ticks = async (n) => { for (let i = 0; i < n; i++) await engine.run(); };
const FORMS = [1605, 1606, 1607, 1608, 1609];
const opponents = (player) => [...World.getNpcs()].filter((npc) => npc?.getOwner() === player && FORMS.includes(npc.getId()));
const send = ({ connection }, hex) => connection.dispatch(decodeClientPackets(Buffer.from(hex, "hex")));

async function leave(player) {
  player.getSession().getChannel().close();
  for (let i = 0; i < 200 && player.isRegistered(); i++) { player.getCombat().reset(); await engine.run(); }
  assert.equal(player.isRegistered(), false);
}

/** A player in the arena with `stage` of the miniquest, and the form it calls for in front of them. */
async function duel(stage) {
  const name = `duellist${next++}`;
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
    username: name, credentialName: name, isNewLoginAccount: true, profile: "main",
    passwordHash: "x", save: null, loginTokens: null, reconnect: false,
  };
  connection.enterWorld(0, 0);
  const { player } = connection;
  for (const skill of [core.Skill.HITPOINTS, core.Skill.MAGIC]) {
    player.getSkillManager().setExperience(skill, core.SkillManager.getExperienceForLevel(99))
      .setMaxLevels(skill, 99, false).setCurrentLevel(skill, 99, false);
  }
  PluginManager.emitCustomEvent("account:skip-onboarding", { player });
  player.moveTo(new core.Location(...BANK));
  player.needsPlacement = false;
  await new Promise((resolve) => setImmediate(resolve));
  player.getPacketSender().sendInterfaceRemoval();
  QuestRuntime.questNamed("Mage Arena I").setStage(player, stage);
  await ticks(2);
  player.moveTo(new core.Location(...ARENA));
  PluginManager.updatePlayerZones(player);
  return { name, connection, player };
}

test("a window opened while Kolodion is due does not take him away", async () => {
  const client = await duel(1);
  const bystander = await duel(1);
  await ticks(4);
  await send(client, OPEN_STATS);
  await ticks(1);
  assert.equal(client.player.getInterfaceId(), EQUIPMENT_STATS);
  await send(client, CLOSE);
  await ticks(5);
  for (const { player } of [client, bystander]) {
    const [kolodion, ...more] = opponents(player);
    assert.equal(kolodion?.getId(), 1605);
    assert.equal(more.length, 0);
    assert.ok(kolodion.getCombat().getTarget() === player);
  }
  // Nor between two of his forms.
  opponents(client.player)[0].setHitpoints(0);
  await ticks(2);
  await send(client, OPEN_STATS);
  await ticks(1);
  assert.equal(client.player.getInterfaceId(), EQUIPMENT_STATS);
  await send(client, CLOSE);
  await ticks(7);
  const [second] = opponents(client.player);
  assert.equal(second?.getNpcTransformationId(), 1606);
  assert.ok(second.getCombat().getTarget() === client.player);
  assert.equal(client.player.getAttribute("quest.mage_arena_i.stage"), 2);
});

for (const delay of [1, 3, 5]) {
  test(`a connection lost ${delay} ticks after the win saves the winner in the bank`, async () => {
    const { name, player } = await duel(5);
    await ticks(8);
    opponents(player)[0].setHitpoints(0);
    await ticks(delay);
    await leave(player);
    await GameConstants.PLAYER_PERSISTENCE.flush();
    const save = GameConstants.PLAYER_PERSISTENCE.load(name);
    assert.ok(save.getPosition().equals(new core.Location(...BANK)), String(save.getPosition()));
    assert.equal(opponents(player).length, 0);
  });
}
