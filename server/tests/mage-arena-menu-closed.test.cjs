// Run after `yarn build`: node --test tests/mage-arena-menu-closed.test.cjs
// A click on a side tab or orb while the god statue's quantity menu is up (server/docs/dialogue-click-close.md, "The rule"):
// it closes the chatbox. Real client packets and the real game engine, with every plugin loaded.
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
require("./helpers/isolated-plugin-runtime.cjs")("mage-arena-menu-closed");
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
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
const QuestRuntime = require("../plugins/quests/QuestRuntime");

const CHANT = 229, SARADOMIN = 2873, CAPE = 2412;
const CAPE_RECEIVED = "mage-arena:cape-received";
const BUSY = 12393;

let core, engine, guardian;
let next = 0;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  require("./helpers/without-tutorial-island.cjs")();
  new NpcDefinitionLoader().load();
  core = PluginManager.getCoreApi();
  core.ObjectDefinition.init();
  core.RegionManager.init();
  PluginManager.emitServerStartup({});
  guardian = PluginManager.spawnNpc({ id: core.NpcIdentifiers.CHAMBER_GUARDIAN, x: 2504, y: 4717, z: 0, wanderRadius: 0 });
  engine = new GameEngine();
  engine.scheduleNextRun = () => {}; // ticks are driven by hand
});
afterEach(async () => {
  for (const player of [...World.getPlayers()]) {
    if (!player) continue;
    player.getSession().getChannel().close();
    for (let i = 0; i < 50 && player.isRegistered(); i++) await engine.run();
  }
  const items = World.getItems();
  for (const item of drops()) {
    core.ItemOnGroundManager.deregister(item);
    if (items.includes(item)) items.splice(items.indexOf(item), 1);
  }
});

const drops = () => World.getItems().filter((item) => item.getItem().getId() === CAPE);
const chat = ({ player }) => player.getPacketSender().getChatboxGroupId();
/** What the client shows in the chatbox, a quantity menu too. */
const shown = ({ player }) => player.getPacketSender().getSubInterfaceAt((162 << 16) | 568)?.groupId ?? -1;
const pray = { type: "object_option", id: SARADOMIN, x: 2500, y: 4720, clickType: 1 };

/** A tick after the packets the client sent in it. */
async function turn({ connection }, ...packets) {
  await connection.dispatch(packets);
  await engine.run();
}

/** A player on the tick the chant's box opens, beside Saradomin's statue. */
async function chanting(stage) {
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
    username: `supplicant${next}`, credentialName: `supplicant${next++}`, isNewLoginAccount: true, profile: "main",
    passwordHash: "x", save: null, loginTokens: null, reconnect: false,
  };
  connection.enterWorld(0, 0);
  const { player } = connection;
  PluginManager.emitCustomEvent("account:skip-onboarding", { player });
  player.moveTo(new core.Location(2500, 4719, 0));
  player.needsPlacement = false;
  await new Promise((resolve) => setImmediate(resolve));
  player.getPacketSender().sendInterfaceRemoval();
  QuestRuntime.questNamed("Mage Arena I").setStage(player, stage);
  player.setAttribute(CAPE_RECEIVED, stage > 6);
  player.getInventory().add(new core.Item(core.ItemIdentifiers.SHARK, 1), false);
  await engine.run();
  const f = { connection, player };
  await turn(f, pray);
  for (let i = 0; i < 5 && chat(f) !== CHANT; i++) await turn(f);
  assert.equal(chat(f), CHANT);
  return f;
}

const button = (groupId, childId, slot = -1) => ({ type: "widget_action", groupId, childId, widgetId: (groupId << 16) | childId, buttonNum: 1, slot });
const CLICKS = {
  "an emote": () => button(216, 2, 1),
  "a protection prayer": () => button(541, 9),
  "the run orb": ({ player }) => ({ type: "varp_transmit", varpId: 173, value: player.isRunningReturn() ? 0 : 1 }),
};
for (const [name, click] of Object.entries(CLICKS)) test(`${name} closes the quantity menu`, async () => {
  const f = await chanting(7);
  for (let i = 0; i < 4; i++) await turn(f);
  assert.equal(shown(f), 270);
  await turn(f, click(f));
  await turn(f);
  assert.equal(shown(f), -1, "no menu is left on the screen");
  assert.equal(f.player.getPacketSender().getVarbit(BUSY), 0);
  assert.equal(f.player.getInventory().getAmount(CAPE), 0);
});
