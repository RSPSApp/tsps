// Run after `yarn build`: node --test tests/bank-boat.test.cjs
// The bank boat of the Barracuda Belt, banked at from the player's own deck (rsprox 3862 and 3863, rev 235).
const assert = require("node:assert/strict");
const { before, test } = require("node:test");
const { start, atShoal, prompts, BoatManager, CacheDefinitions, PluginManager, TaskManager, World } = require("./helpers/trawling.cjs");
const StaticShips = require("../plugins/skills/sailing/StaticShips.Sailing");
const bankBoat = require("../plugins/skills/sailing/BankBoat.Sailing");
before(() => {
  start();
  require("../dist/game/definition/ObjectDefinition").ObjectDefinition.init();
  bankBoat.register({ ...PluginManager.createApi("Sailing"), onServerStartup: (spawn) => spawn() });
  const banks = require("../plugins/objects/BankBooths.plugin");
  banks.register(PluginManager.createApi(banks.name));
  const exchange = require("../plugins/interface/GrandExchange.plugin");
  exchange.register(PluginManager.createApi(exchange.name));
});

const theShip = () => StaticShips.all().find((ship) => ship.id === bankBoat.SHIP);

test("the bank boat lies where it was recorded, with its banker, crab and clickbox", () => {
  const { boat, spec, npcs } = theShip();
  assert.deepEqual([boat.fineX / 128, boat.fineY / 128, boat.angle, boat.configId], [2280.5, 2543.5, 1536, 11]);
  assert.deepEqual([spec.templateChunkX, spec.templateChunkY], [480, 794]);
  const onDeck = (id) => spec.locs.filter((loc) => loc.id === id).map((loc) => [loc.x, loc.y, loc.level]);
  assert.deepEqual(onDeck(60434), [[3, 1, 1]]);
  assert.deepEqual(onDeck(60435), [[3, 2, 1]]);
  assert.deepEqual(npcs.map((npc) => [npc.getId(), npc.getLocation().getX() - boat.deckBaseX, npc.getLocation().getY() - boat.deckBaseY]),
    [[15496, 4, 4]]);
  assert.equal(StaticShips.definitions.get(bankBoat.SHIP).boardable, false);
  // It is the only one, however often the server's start runs.
  bankBoat.spawnBoat();
  assert.equal(StaticShips.all().filter((ship) => ship.id === bankBoat.SHIP).length, 1);
});

test("Bank on the boat, its crab and its banker opens the bank from the player's own deck", () => {
  const { ObjectActionPacketListener } = require("../dist/net/packet/impl/ObjectActionPacketListener");
  const { NPCOptionPacketListener } = require("../dist/net/packet/impl/NPCOptionPacketListener");
  const at = atShoal("Sunset Bay", { type: "skiff" });
  const { captain, boat } = at;
  const { boat: bank, npcs: [banker] } = theShip();
  let opened = 0;
  const skills = captain.getSkillManager();
  Object.assign(captain, {
    getSkillManager: () => ({ ...skills, stopSkillable() {} }),
    busy: () => false, getRights: () => 0, getStatus: () => undefined, getCurrentBankTab: () => 0, getBank: () => ({ open: () => opened++ }),
  });
  const click = (use) => {
    const before = opened;
    captain.chat.length = 0;
    World.processCycle += 2;
    use();
    return opened - before;
  };
  const loc = (id, x, y, option) => () =>
    new ObjectActionPacketListener().executeAction(captain, id, bank.deckBaseX + x, bank.deckBaseY + y, option);
  try {
    // rsprox 3863: 5.75 tiles off, tick 311.
    const park = (tiles) => BoatManager.teleport(boat, { fineX: bank.fineX, fineY: bank.fineY - tiles * 128 });
    park(5.75);
    assert.equal(CacheDefinitions.getObject(60434).actions[1], "Bank");
    assert.equal(click(loc(60434, 3, 1, 2)), 1);
    assert.equal(click(loc(60435, 3, 2, 1)), 1);
    const bankOption = CacheDefinitions.getNpc(15496).actions.indexOf("Bank") + 1;
    assert.equal(bankOption, 3);
    assert.equal(click(() => new NPCOptionPacketListener().executeOption(captain, banker.getIndex(), bankOption)), 1);
    // Collect, which opens the collection box, on all three.
    const collects = (use) => {
      captain.setInterfaceId(-1);
      click(use);
      return captain.getInterfaceId();
    };
    const collectOption = CacheDefinitions.getNpc(15496).actions.indexOf("Collect") + 1;
    assert.deepEqual([...[60434, 60435].map((id) => CacheDefinitions.getObject(id).actions.indexOf("Collect") + 1), collectOption], [3, 3, 4]);
    assert.deepEqual([collects(loc(60434, 3, 1, 3)), collects(loc(60435, 3, 2, 3)),
      collects(() => new NPCOptionPacketListener().executeOption(captain, banker.getIndex(), collectOption))], [402, 402, 402]);
    park(40);
    assert.equal(click(() => new NPCOptionPacketListener().executeOption(captain, banker.getIndex(), bankOption)), 0);
  } finally {
    at.leave();
  }
});

test("a banknote does not reach the banker from a deck (Wiki, Bank boat 15422415)", () => {
  const { UseItemPacketListener } = require("../dist/net/packet/impl/UseItemPacketListener");
  const { MovementQueue } = require("../dist/game/model/movement/MovementQueue");
  const { Item } = require("../dist/game/model/Item");
  const NOTED_SHARK = 386;
  const at = atShoal("Sunset Bay", { type: "skiff" });
  const { captain, boat } = at;
  const { boat: bank, npcs: [banker] } = theShip();
  let used = 0;
  PluginManager.createApi("BankBoatTest").onItemOnNpc(() => { used++; });
  const movement = new MovementQueue(captain);
  movement.getMobility = () => ({ canMove: () => true });
  Object.assign(captain, { busy: () => false, getMovementQueue: () => movement });
  try {
    BoatManager.teleport(boat, { fineX: bank.fineX, fineY: bank.fineY - 2 * 128 });
    captain.getInventory().setItem(0, new Item(NOTED_SHARK, 5));
    const asked = prompts.length;
    UseItemPacketListener.itemOnNpc(captain, 149 << 16, banker.getIndex(), NOTED_SHARK, 0);
    TaskManager.process();
    assert.deepEqual([used, prompts.length - asked, captain.getInventory().getAmount(NOTED_SHARK)], [0, 0, 5]);
  } finally {
    at.leave();
  }
});
