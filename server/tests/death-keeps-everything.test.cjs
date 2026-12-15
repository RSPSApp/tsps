// Run after `yarn build`: node --test tests/death-keeps-everything.test.cjs
//
// Issue #7906: a developer or owner death "keeps everything", yet the worn gear was moved into the
// inventory and whatever did not fit was destroyed. Real plugins and a real Player.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerDeathTask } = require("../dist/game/task/impl/PlayerDeath");
const { PlayerRights } = require("../dist/game/model/rights/PlayerRights");
const { Item } = require("../dist/game/model/Item");
const { ItemIdentifiers: I } = require("../dist/util/ItemIdentifiers");
const { ItemOnGroundManager } = require("../dist/game/entity/impl/grounditem/ItemOnGroundManager");

const WORN = [I.RUNE_FULL_HELM, I.RUNE_PLATEBODY, I.RUNE_PLATELEGS, I.ABYSSAL_WHIP, I.RUNE_KITESHIELD, I.FIRE_CAPE];
let core;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function fullyLoaded(rights) {
  const player = new Player(null);
  player.setIndex(7706);
  player.setUsername("deathtest");
  const messages = [];
  const sender = new Proxy({}, { get: () => () => sender });
  player.getPacketSender = () => sender;
  player.sendMessage = (message) => messages.push(message);
  player.isRegistered = () => true;
  player.setRights(rights);
  player.setLocation(new core.Location(2882, 5311, 2)); // God Wars Dungeon
  for (let slot = 0; slot < 28; slot++) player.getInventory().getItems()[slot] = new Item(I.SHARK, 1);
  WORN.forEach((id, slot) => { player.getEquipment().getItems()[slot] = new Item(id, 1); });
  return { player, messages };
}

const die = (player) => PlayerDeathTask.loseItemsAsDeath(player, player.getLocation());
const ids = (container) => container.getValidItems().map((item) => item.getId());

for (const rank of ["OWNER", "DEVELOPER"]) test(`a death that keeps everything (${rank}) leaves the pack and the worn gear as they were`, (t) => {
  const floor = t.mock.method(ItemOnGroundManager, "registerLocation", () => null);
  const { player, messages } = fullyLoaded(PlayerRights[rank]);

  die(player);

  assert.deepEqual(ids(player.getEquipment()), WORN);
  assert.deepEqual(ids(player.getInventory()), Array(28).fill(I.SHARK));
  assert.equal(messages.filter((message) => message.includes("hold all")).length, 0);
  assert.equal(floor.mock.callCount(), 0);
});

test("a kept item with no room is dropped, not destroyed", (t) => {
  const floor = t.mock.method(ItemOnGroundManager, "registerLocation", () => null);
  const { player, messages } = fullyLoaded(PlayerRights.NONE);

  PlayerDeathTask.returnKeptItems(player, [new Item(I.ABYSSAL_WHIP, 1)]);

  assert.equal(floor.mock.callCount(), 1);
  const [owner, item] = floor.mock.calls[0].arguments;
  assert.equal(owner, player);
  assert.equal(item.getId(), I.ABYSSAL_WHIP);
  assert.equal(messages.filter((message) => message.includes("hold all")).length, 0);
});

test("an ordinary death still moves a kept worn item into the pack", (t) => {
  t.mock.method(ItemOnGroundManager, "registerLocation", () => null);
  const { player } = fullyLoaded(PlayerRights.NONE);

  die(player);

  assert.deepEqual(ids(player.getEquipment()), []);
  assert.equal(ids(player.getInventory()).length, 3);
});
