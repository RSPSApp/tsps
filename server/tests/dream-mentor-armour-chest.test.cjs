// Run after `yarn build`: node --test tests/dream-mentor-armour-chest.test.cjs
// Dream Mentor's armour check: putting a piece in Cyrisus's chest must not destroy the player's own item.
// Clicks go through ClientConnection.dispatch as decoded packets.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
const priorBots = process.env.DISABLE_PLAYER_BOTS;
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { ItemIdentifiers: I } = require("../dist/util/ItemIdentifiers");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");

const HOME = [3222, 3218];
const PIECES = [I.DRAGON_MED_HELM, I.AHRIMS_ROBETOP, I.AHRIMS_ROBESKIRT, I.RANGER_BOOTS, I.ABYSSAL_WHIP];
let core, started = false;

before(async () => {
  process.env.DISABLE_PLAYER_BOTS = "1";
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(...HOME);
  started = true;
  PM.emitServerStartup({});
});
after(() => {
  try { if (started) PM.emitServerShutdown({}); }
  finally {
    if (priorBots === undefined) delete process.env.DISABLE_PLAYER_BOTS;
    else process.env.DISABLE_PLAYER_BOTS = priorBots;
  }
});

test("each piece put in Cyrisus's chest stays in the player's inventory", async () => {
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const player = new Player(new PlayerSession(channel));
  player.setUsername("dreamer");
  player.setRegistered(true);
  player.setLocation(new core.Location(HOME[0], HOME[1], 0));
  player.needsPlacement = false;
  const connection = new ClientConnection(channel);
  connection.player = player;
  const inventory = player.getInventory();
  [I.CYRISUSS_CHEST, ...PIECES].forEach((id, slot) => inventory.setItem(slot, new core.Item(id, 1)));

  for (let slot = 1; slot <= PIECES.length; slot++) {
    await connection.dispatch([{
      type: "inventory_use_on", slot, itemId: PIECES[slot - 1],
      target: { kind: "inventory", slot: 0, itemId: I.CYRISUSS_CHEST },
    }]);
    connection.processTurnPackets();
  }

  const stored = player.getAttribute("quest.dream_mentor.chest-items");
  assert.equal(Object.keys(stored ?? {}).length, PIECES.length, "the chest records every piece");
  assert.deepEqual(PIECES.map((id) => inventory.getAmount(id)), [1, 1, 1, 1, 1], "the player still has every piece");
});
