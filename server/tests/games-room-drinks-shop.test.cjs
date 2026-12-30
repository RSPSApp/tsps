// Run after `yarn build`: node --test tests/games-room-drinks-shop.test.cjs
//
// The Toad and Chicken pub (shop 1350): Sam (5613) and Rachael (5614) at the Burthorpe
// Games Room entrance and Tostig (4102) at the pub itself sell the same three drinks -
// Asgarnian ale, Wizard's mind bomb, Dwarven stout - 12 in stock at 2 coins each (Wiki,
// Burthorpe Games Room; Sam (barmaid)). The shop stock and Trade bindings already exist
// in shops.json and the drinks price from their cache values; this locks that in. Real
// dispatch for the clicks.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
const helperDir = require("./helpers/isolated-plugin-runtime.cjs")("games-room-drinks-shop");
process.env.TSPS_CLANS_FILE = path.join(helperDir, "clans.json");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { ShopDefinition } = require("../dist/game/definition/ShopDefinition");
const { ShopDefinitionLoader } = require("../dist/game/definition/loader/impl/ShopDefinitionLoader");
const { ShopManager } = require("../dist/game/model/container/shop/ShopManager");
const { decodeShopOpen } = require("./helpers/shop-open-packet.cjs");

const SHOP_ID = 1350;
const DRINKS = [1905, 1907, 1913]; // Asgarnian ale, Wizard's mind bomb, Dwarven stout
let core;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  require("../plugins/items/ItemDefinitionLoader.plugin").register({ log() {}, onPlayerLogin() {}, registerContentEndpoint() {} });
  assert.equal(new ShopDefinitionLoader().load(), true, "the server's shops");
  ShopManager.initialize();
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(2200, 4960);
  core.RegionManager.loadMapFiles(2906, 3537);
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function openShop(player) {
  const packets = [];
  const sender = new Proxy({}, { get: () => () => sender });
  player.getPacketSender = () => sender;
  player.getSession = () => ({ sendClientPacket: (packet) => (packets.push(Buffer.from(packet)), true) });
  assert.equal(ShopManager.open(player, SHOP_ID), true, "the shop opens");
  return decodeShopOpen(packets.at(-1));
}

test("the pub shop stocks the three drinks at 2 coins each", () => {
  const definition = ShopDefinition.forId(SHOP_ID);
  assert.ok(definition, "shop 1350 is loaded");
  const player = new Player(null);
  player.setUsername("drinksshopper");
  const shop = openShop(player);
  assert.equal(shop.name, "The Toad and Chicken");
  for (const itemId of DRINKS) {
    const row = shop.stock.find((entry) => entry.itemId === itemId);
    assert.ok(row, `drink ${itemId} stocked`);
    assert.equal(row.priceEach, 2, `drink ${itemId} costs 2 coins`);
    assert.equal(row.defaultQuantity, 12, `drink ${itemId} stocks 12`);
  }
});

test("Trade on Sam, Rachael and Tostig opens the pub shop", async () => {
  const cases = [[5613, 2201, 4942], [5614, 2207, 4958], [4102, 2906, 3537]];
  for (const [npcId, x, y] of cases) {
    const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
    const player = new Player(new PlayerSession(channel));
    player.setUsername(`drinkbuyer${npcId}`);
    player.setRegistered(true);
    player.setAttribute("bot-skip-persistence", true);
    player.setLocation(new core.Location(x + 1, y, 0));
    player.needsPlacement = false;
    core.World.getPlayers().add(player);
    try {
      const npc = [...core.World.getNpcs()].find((n) => n.getId() === npcId)
        ?? PM.spawnNpc({ id: npcId, x, y, z: 0, wanderRadius: 0 });
      assert.ok(npc, `npc ${npcId} present`);
      const connection = new ClientConnection(channel);
      connection.player = player;
      const tradeAt = npc.getCurrentDefinition(player).getActions().indexOf("Trade") + 1;
      assert.ok(tradeAt > 0, `npc ${npcId} has a Trade option`);
      await connection.dispatch([{ type: "npc_option", index: npc.getIndex(), clickType: tradeAt }]);
      for (let i = 0; i < 10; i++) {
        core.TaskManager.processWalkTo(player.getIndex());
        player.getMovementQueue().process();
        core.TaskManager.process();
        connection.processTurnPackets();
      }
      assert.equal(player.getInterfaceId(), ShopManager.MAIN_INTERFACE_ID, `npc ${npcId} Trade opens the shop`);
    } finally {
      player.setRegistered(false);
      core.World.getPlayers().remove(player);
      try { core.TaskManager.cancelTasks(player); } catch {}
    }
  }
});
