// node --test tests/scenery-search-food-pot.test.cjs
// The Hunter Guild's food pot (hg_barrel_clay01_food01_clue 23690 at 1560,3048,2): Search
// gives the game message "You search the food barrel, but nothing inside looks
// particularly tasty." (rsprox 1047 ticks 2375-2377). A fallback behind any handler of
// its own.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { GameObject } = require("../dist/game/entity/impl/object/GameObject");
const { ObjectDefinition } = require("../dist/game/definition/ObjectDefinition");

let core, C;
const ownClaims = [];

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  ObjectDefinition.init();
  core = PluginManager.getCoreApi();
  C = core.CacheDefinitions;
  require("../plugins/objects/ScenerySearch.plugin").register(PluginManager.createApi("ScenerySearch"));
});

function fixture() {
  const player = new Player(null);
  player.setLocation(new core.Location(1560, 3049, 2));
  const sent = [];
  const sender = new Proxy({}, { get: (_target, key) => () => sender });
  player.getPacketSender = () => sender;
  player.getSession = () => ({ sendClientPacket: () => true });
  player.isRegistered = () => true;
  player.sendMessage = (message) => sent.push(message);
  return { player, sent };
}

function search(f, objectId, tile = [1560, 3048, 2]) {
  const at = new core.Location(...tile);
  const object = new GameObject(objectId, at, 10, 0, null);
  const location = { x: at.getX(), y: at.getY(), z: at.getZ() };
  return PluginManager.emitObjectInteraction({ player: f.player, object, objectId, clickType: 1, location, handled: false });
}

test("the food pot gives the food-barrel line as a game message (rsprox 1047 tick 2377)", () => {
  const f = fixture();
  assert.equal(C.getLocId("hg_barrel_clay01_food01_clue"), 23690);
  assert.equal(search(f, 23690), true);
  assert.deepEqual(f.sent, ["You search the food barrel, but nothing inside looks particularly tasty."]);
});

test("the chemist's desk fallback is unaffected", () => {
  const f = fixture();
  assert.equal(search(f, 2714, [3194, 3404, 0]), true);
  assert.deepEqual(f.sent, ["Old fragments of formulae for mysterious compounds."]);
});

test("a food pot's own Search handler still wins over the fallback", () => {
  PluginManager.createApi("FoodPotOwnerTest").onObjectInteraction("Food pot", {
    Search: (event) => {
      if (event.objectId !== 23690) return false;
      ownClaims.push(event.objectId);
      event.handled = true;
    },
  });
  const f = fixture();
  assert.equal(search(f, 23690), true);
  assert.deepEqual(ownClaims, [23690]);
  assert.deepEqual(f.sent, []);
});
