// node --test tests/scenery-search-chemist-desk.test.cjs
// The Varrock chemist's study desk (fai_varrock_chemisty_desk 2714): Search gives the game
// message "Old fragments of formulae for mysterious compounds." (rsprox 3219 tick 4948,
// oploc1 at 3194,3404). The desk search is a fallback behind The Feud's own Study desk
// handler (its desk is loc 6275), which answers for its desk only.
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
const feudDeskClaims = [];

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  ObjectDefinition.init();
  core = PluginManager.getCoreApi();
  C = core.CacheDefinitions;
  require("../plugins/objects/ScenerySearch.plugin").register(PluginManager.createApi("ScenerySearch"));
  // The Feud's own Study desk handler, as House.TheFeud registers it: its desk (6275) only.
  PluginManager.createApi("FeudDeskTest").onObjectInteraction("Study desk", {
    Search: (event) => {
      if (event.objectId !== 6275) return false;
      feudDeskClaims.push(event.objectId);
      event.handled = true;
    },
  });
});

function fixture() {
  const player = new Player(null);
  player.setLocation(new core.Location(3193, 3404, 0));
  const sent = [];
  const sender = new Proxy({}, { get: (_target, key) => () => sender });
  player.getPacketSender = () => sender;
  player.getSession = () => ({ sendClientPacket: () => true });
  player.isRegistered = () => true;
  player.sendMessage = (message) => sent.push(message);
  return { player, sent };
}

function search(f, objectId, tile = [3194, 3404, 0]) {
  const at = new core.Location(...tile);
  const object = new GameObject(objectId, at, 10, 0, null);
  const location = { x: at.getX(), y: at.getY(), z: at.getZ() };
  return PluginManager.emitObjectInteraction({ player: f.player, object, objectId, clickType: 1, location, handled: false });
}

test("the chemist's desk gives the formulae line as a game message", () => {
  const f = fixture();
  assert.equal(C.getLocId("fai_varrock_chemisty_desk"), 2714);
  assert.equal(search(f, 2714), true);
  assert.deepEqual(f.sent, ["Old fragments of formulae for mysterious compounds."]);
  assert.deepEqual(feudDeskClaims, []);
});

test("the chemist's shelves give the dangerous-substances line as a game message (rsprox 3219 tick 4997)", () => {
  const f = fixture();
  assert.equal(C.getLocId("fai_varrock_chemisty_shelves2"), 2713);
  assert.equal(search(f, 2713, [3198, 3402, 0]), true);
  assert.deepEqual(f.sent, ["It's full of dangerous-looking substances."]);
});

test("the chemist's other shelves (2712) give the same line (rsprox 3219 tick 5042)", () => {
  const f = fixture();
  assert.equal(C.getLocId("fai_varrock_chemisty_shelves1"), 2712);
  assert.equal(search(f, 2712, [3198, 3406, 0]), true);
  assert.deepEqual(f.sent, ["It's full of dangerous-looking substances."]);
});

test("The Feud's own study desk is still answered by its own handler first", () => {
  const f = fixture();
  feudDeskClaims.length = 0;
  assert.equal(search(f, 6275, [3200, 3400, 0]), true);
  assert.deepEqual(feudDeskClaims, [6275]);
  assert.deepEqual(f.sent, []);
});
