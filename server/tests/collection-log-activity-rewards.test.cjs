// Run after `yarn build`: node --test tests/collection-log-activity-rewards.test.cjs
// Real reward paths in activities credit the collection log at the grant, through plugins.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");

require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");

let core;
let next = 2400;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function character(t) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++);
  player.setUsername(`clogactivity${next}`);
  player.setRegistered(true);
  player.setLocation(new core.Location(3000, 3000, 0));
  player.needsPlacement = false;
  const connection = new ClientConnection(channel);
  connection.player = player;
  PM.emitPlayerLogin({ player, username: player.getUsername(), isNewAccount: true });
  for (let i = 0; i < 3; i++) core.TaskManager.process();
  player.getInventory().resetItems();
  player.getPacketSender().sendInterfaceRemoval();
  t.after(() => {
    PM.emitPlayerLogout({ player, username: player.getUsername() });
    player.setRegistered(false);
    core.TaskManager.cancelTasks(player.getIndex());
  });
  return player;
}

test("a Hunter loot sack credits the logged rewards it hands over", (t) => {
  const player = character(t);
  const Rumours = require("../plugins/skills/hunter/Rumours.Hunter");
  const sack = core.ItemIdentifiers.HUNTERS_LOOT_SACK_ADEPT_;
  player.getInventory().add(new core.Item(sack, 1), true);
  const random = Math.random;
  Math.random = () => 0;
  try {
    assert.equal(Rumours.open({ player, itemId: sack }), true);
  } finally {
    Math.random = random;
  }
  const log = player.getAttribute("clog.items") ?? {};
  assert.equal(log[core.ItemIdentifiers.HUNTSMANS_KIT], 1);
  assert.equal(log[core.ItemIdentifiers.GUILD_HUNTER_HEADWEAR], 1);
});

test("a Mahogany Homes reward purchase credits the item it adds", (t) => {
  const player = character(t);
  const shop = core.CacheDefinitions.getInterfaceId("construction_contract_shop");
  player.setAttribute("construction:carpenter-points", 1000);
  const click = (childId, slot) => PM.emitInterfaceActionClick({
    player, buttonId: (shop << 16) | childId, action: 1, groupId: shop, childId, slot, handled: false,
  });
  // With the shop closed, its buttons buy nothing (a click anywhere in the world used to).
  assert.equal(click(3, 22), true);
  assert.equal(click(6, 0), true);
  assert.equal(player.getInventory().getAmount(24872), 0, "a closed shop buys nothing");
  assert.equal(player.getAttribute("construction:carpenter-points"), 1000, "and takes no points");
  // Amy's Rewards option opens it.
  const amy = core.NPC.create(core.NpcIdentifiers.AMY_2, new core.Location(3000, 3001, 0));
  const rewardsOp = (amy.getCurrentDefinition?.(player) ?? amy.getDefinition()).getActions().indexOf("Rewards") + 1; // Amy in Falador (7417)
  assert.ok(rewardsOp > 0, "Amy has a Rewards option");
  assert.equal(PM.emitNpcInteraction({ player, npc: amy, npcId: core.NpcIdentifiers.AMY_2, clickType: rewardsOp, handled: false }), true);
  assert.equal(player.getInterfaceId(), shop, "the shop is open");
  assert.equal(click(3, 22), true, "select the Carpenter's helmet");
  assert.equal(click(6, 0), true, "confirm it");
  assert.equal(player.getInventory().getAmount(24872), 1);
  assert.equal((player.getAttribute("clog.items") ?? {})[24872], 1);
});

test("graceful pieces bought from Grace fill the Rooftop Agility page; her amylase pack isn't a logged item (issue 7545)", (t) => {
  const player = character(t);
  const { ShopManager } = require("../dist/game/model/container/shop/ShopManager");
  const { ShopDefinitionLoader } = require("../dist/game/definition/loader/impl/ShopDefinitionLoader");
  assert.equal(new ShopDefinitionLoader().load(), true, "the server's shops");
  ShopManager.initialize();
  const grace = require("../data/definitions/shops.json").find((shop) => shop.name === "Grace's Graceful Clothing");
  player.getInventory().add(new core.Item(core.ItemIdentifiers.MARK_OF_GRACE, 1000), true);
  assert.equal(ShopManager.open(player, grace.id), true);
  grace.originalStock.forEach((entry, slot) => {
    ShopManager.handleItemContainerAction(player, { kind: "buy_sell", containerId: ShopManager.ITEMS_INTERFACE_ID, slot, amount: 1, itemId: 0 });
    assert.equal(player.getInventory().getAmount(entry.id), 1, `bought ${entry.id}`);
  });
  const log = player.getAttribute("clog.items") ?? {};
  for (const id of [11850, 11852, 11854, 11856, 11858, 11860]) assert.equal(log[id], 1, `graceful ${id} is logged`);
  assert.equal(log[12641], undefined, "the amylase pack");
});
