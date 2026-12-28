// The ways an item goes from one player straight to another, for joint-saves.test.cjs. Real plugins, cache, Players
// and SQLite backend (PLAYER_SAVE_DATABASE_PATH); a house is a stand-in from House.houseFor.
const path = require("node:path");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { PlayerDeathTask } = require("../dist/game/task/impl/PlayerDeath");

const TRADEABLE_BOND = 13190;
const UNTRADEABLE_BOND = 13192;
const h = { core: null, PM, persistence: null };
let I;

h.setup = async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  h.core = PM.getCoreApi();
  I = h.core.ItemIdentifiers;
  h.core.ObjectDefinition.init();
  h.core.RegionManager.init();
  new (require("../dist/game/definition/loader/impl/ShopDefinitionLoader").ShopDefinitionLoader)().load();
  require("../dist/game/model/container/shop/ShopManager").ShopManager.initialize();
  PM.emitServerStartup({});
  h.persistence = h.core.GameConstants.PLAYER_PERSISTENCE;
};
h.teardown = () => PM.emitServerShutdown({});

let next = 9900;
h.player = (name, items = []) => {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername(name);
  p.setPasswordHashWithSalt("x");
  p.setRegistered(true);
  p.setLocation(new h.core.Location(3100, 3600, 0)); // the Wilderness
  p.needsPlacement = false;
  for (const [id, amount] of items) p.getInventory().add(new h.core.Item(id, amount), false);
  return p;
};

h.useOn = (player, target, itemId) => {
  const slot = player.getInventory().getSlotForItemId(itemId);
  PM.emitItemOnPlayer({
    player, target, targetIndex: target.getIndex(), itemId, slot, item: player.getInventory().getItems()[slot], interfaceId: 149, handled: false,
  });
};

/** Drops the stack, seen by everyone at once (the players stand in the Wilderness), and returns what now lies there. */
h.drop = (player, itemId) => {
  const { DropItemPacketListener } = require("../dist/net/packet/impl/DropItemPacketListener");
  const before = h.floor(itemId).reduce((sum, stack) => sum + stack.getItem().getAmount(), 0);
  DropItemPacketListener.drop(player, itemId, h.core.Inventory.INTERFACE_ID, player.getInventory().getSlotForItemId(itemId), true);
  const stack = h.floor(itemId).at(-1);
  if (!(h.floor(itemId).reduce((sum, each) => sum + each.getItem().getAmount(), 0) > before)) throw new Error("not dropped");
  return stack;
};
h.floor = (itemId) => h.core.World.getItems().filter((stack) => stack.getItem().getId() === itemId && !stack.isPendingRemoval());
h.take = (player, stack) => h.core.ItemOnGroundManager.transferToInventory(player, stack);
h.shop = () => {
  const { ShopManager } = require("../dist/game/model/container/shop/ShopManager");
  const { ShopIdentifiers } = require("../dist/util/ShopIdentifiers");
  const shop = ShopManager.shopsById.get(ShopIdentifiers.GENERAL_STORE);
  return {
    shop,
    sell: (player, itemId, amount = 1) => ShopManager.sellItem(player, shop, player.getInventory().getItems().find((item) => item.getId() === itemId), amount),
    buy: (player, itemId, amount = 1) => ShopManager.buyItem(player, shop, itemId, amount),
  };
};

const carried = (save, ...ids) => save.inventory.reduce((sum, item) => sum + (item && ids.includes(item.id) ? item.amount : 0), 0);
const coins = (save) => carried(save, I.COINS);
const houseOf = (save) => save.attributes?.["construction:house"] ?? {};

function inHouse(owner, save) {
  const House = require("../plugins/skills/construction/House.Construction");
  const house = {
    owner, save, buildingMode: false, isDestroyed: () => false, getFurnitureAt: () => ({ buildableKey: h.furniture }),
    getRoomPositionAt: () => ({ x: 0, y: 0, plane: 0 }), furnitureEntries: () => [], getPlayers: () => [owner],
  };
  House.houseFor = () => house;
  return house;
}
const at = () => {
  const location = new h.core.Location(0, 0, 0);
  return { location, objectId: 1, object: new h.core.GameObject(1, location, 10, 0, null) };
};

/** The first of the two dies in the Wilderness to the second. */
const kill = ([victim, killer]) => {
  victim.setLocation(new h.core.Location(3100, 3600, 0));
  h.core.World.processCycle += 100; // A killer who has just died themselves takes no key.
  const death = new PlayerDeathTask(victim);
  victim.__recentDeathFight = null;
  Object.assign(death, { killer, ticks: 0 });
  death.execute();
};

/** Exchanges that go through the floor or a shop: stored with the next save of either, here a logout of the last. */
h.throughFloor = {
  "drop and pick up": {
    make: () => [h.player("dropper", [[I.DRAGON_BONES, 1]]), h.player("picker")],
    run: ([giver, taker]) => h.take(taker, h.drop(giver, I.DRAGON_BONES)),
    worth: (save) => carried(save, I.DRAGON_BONES),
  },
  "sell and buy": {
    make: () => [h.player("seller", [[I.RUNE_PLATEBODY, 1]]), h.player("buyer", [[I.COINS, 1_000_000]])],
    run: ([giver, taker]) => {
      h.shop().sell(giver, I.RUNE_PLATEBODY);
      h.shop().buy(taker, I.RUNE_PLATEBODY);
    },
    worth: (save) => carried(save, I.RUNE_PLATEBODY),
  },
  "chain of three": {
    make: () => [h.player("first", [[I.DRAGON_BONES, 1]]), h.player("second"), h.player("third")],
    run: ([first, second, third]) => {
      h.take(second, h.drop(first, I.DRAGON_BONES));
      h.take(third, h.drop(second, I.DRAGON_BONES));
    },
    worth: (save) => carried(save, I.DRAGON_BONES),
  },
};

/**
 * `make`: two players as they are before; `run`: one exchange; `worth`: what a save has of what changes hands, the
 * same for the two together before and after.
 */
h.routes = {
  bond: {
    make: () => [h.player("bondgiver", [[TRADEABLE_BOND, 5]]), h.player("bondtaker")],
    run: ([player, target]) => h.useOn(player, target, TRADEABLE_BOND),
    worth: (save) => carried(save, TRADEABLE_BOND, UNTRADEABLE_BOND),
  },
  "duel stake": {
    make: () => [h.player("duelwinner", [[I.COINS, 1000]]), h.player("duelloser", [[I.COINS, 1000]])],
    run: ([winner, loser]) => {
      const { end, sessions } = require("../plugins/minigames/DuelArena.plugin")._test;
      const players = [winner, loser];
      const session = { players, stage: "fight", offers: new Map(players.map((player) => [player, new Map([[0, new h.core.Item(I.COINS, 10)]])])) };
      for (const player of players) {
        player.getInventory().delete(I.COINS, 10);
        sessions.set(player, session);
      }
      end(session, loser);
    },
    worth: coins,
  },
  "rat pit stake": {
    make: () => [h.player("ratwinner", [[I.COINS, 1000]]), h.player("ratloser", [[I.COINS, 1000]])],
    run: (players) => {
      for (const player of players) player.getInventory().delete(I.COINS, 100);
      require("../plugins/minigames/ratpits/Betting.RatPits").settle(
        { players, escrowed: true, escrow: new Map(players.map((player) => [player, 100])) }, { winner: 0 });
    },
    worth: coins,
  },
  "loot key": {
    make: () => {
      const { createKey } = require("../plugins/items/LootKeys.plugin");
      const victim = h.player("keyvictim");
      victim.getInventory().setItem(0, createKey([new h.core.Item(I.ABYSSAL_WHIP, 1)], 0));
      return [victim, h.player("keykiller")];
    },
    run: kill,
    worth: (save) => carried(save, I.LOOT_KEY, I.LOOT_KEY_2, I.LOOT_KEY_3, I.LOOT_KEY_4, I.LOOT_KEY_5),
  },
  "imbued ring of wealth": {
    make: () => [h.player("ringvictim", [[I.RING_OF_WEALTH_I_, 1]]), h.player("ringkiller")],
    run: kill,
    worth: (save) => coins(save) + 50_000 * carried(save, I.RING_OF_WEALTH_I_),
  },
  "bounty hunter coffer": {
    make: () => {
      const victim = h.player("bhvictim");
      victim.setAttribute("bounty-hunter:coffer", 5_000_000);
      return [victim, h.player("bhkiller")];
    },
    run: ([player, killer]) => PM.emitCustomEvent("bounty-hunter:died", { player, killer, skulled: false }),
    worth: (save) => coins(save) + (save.attributes?.["bounty-hunter:coffer"] ?? 0),
  },
  "tip jar": {
    make: () => [h.player("tipper", [[I.COINS, 1000]]), h.player("tipowner")],
    run: ([player, owner]) => {
      h.furniture = "TIP_JAR";
      h.house = h.house?.owner === owner ? h.house : inHouse(owner, {});
      PM.emitItemOnObject({ player, itemId: I.COINS, slot: 0, item: player.getInventory().getItems()[0], interfaceId: 149, ...at(), handled: false });
      player.getEnteredAmountAction().execute(10);
    },
    worth: (save) => coins(save) + (houseOf(save).tipJar?.coins ?? 0),
  },
  "treasure chest": {
    make: () => [h.player("raider"), h.player("raidowner")],
    begin: ([, owner]) => owner.setAttribute("construction:house", { treasure: { coins: 5000, addedAt: 0 } }),
    run: ([player, owner]) => {
      h.furniture = "MAGIC_CHEST";
      const Dungeon = require("../plugins/skills/construction/Dungeon.Construction");
      Dungeon.setChallengeMode(inHouse(owner, owner.getAttribute("construction:house")), true);
      Dungeon.openChest({ player, ...at(), object: null });
    },
    worth: (save) => coins(save) + (houseOf(save).treasure?.coins ?? 0),
  },
  "prize chest": {
    make: () => [h.player("prizewinner", [[I.PRIZE_KEY, 1]]), h.player("prizeowner")],
    begin: ([, owner]) => owner.setAttribute("construction:house", { prize: 5000 }),
    run: ([player, owner]) => {
      h.furniture = "MAHOGANY_PRIZE_CHEST";
      inHouse(owner, owner.getAttribute("construction:house"));
      require("../plugins/skills/construction/Prizes.Construction").open({ player, ...at() });
    },
    worth: (save) => coins(save) + (houseOf(save).prize ?? 0),
  },
};

module.exports = h;
