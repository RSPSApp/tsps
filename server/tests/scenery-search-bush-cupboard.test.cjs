// node --test tests/scenery-search-bush-cupboard.test.cjs
// The Digsite sample bush (digsitebush 2357 at 3329,3420): Search gives the game message
// "You search the bush...You find nothing of interest." (rsprox 3228 ticks 663-673). The
// Elid cupboards (elid_cupboard_open 10383 / _withrobes 10385 at 3420,2927-2930): Search
// gives "You search the cupboard but find nothing." (rsprox 3018 ticks 83-90). Both are
// fallbacks behind any handler of their own; other bushes and cupboards keep their rules.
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

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  ObjectDefinition.init();
  core = PluginManager.getCoreApi();
  C = core.CacheDefinitions;
  require("../plugins/objects/ScenerySearch.plugin").register(PluginManager.createApi("ScenerySearch"));
});

function fixture() {
  const player = new Player(null);
  player.setLocation(new core.Location(3329, 3421, 0));
  const sent = [];
  const sender = new Proxy({}, { get: (_target, key) => () => sender });
  player.getPacketSender = () => sender;
  player.getSession = () => ({ sendClientPacket: () => true });
  player.isRegistered = () => true;
  player.sendMessage = (message) => sent.push(message);
  return { player, sent };
}

function search(f, objectId, tile) {
  const at = new core.Location(...tile);
  const object = new GameObject(objectId, at, 10, 0, null);
  const location = { x: at.getX(), y: at.getY(), z: at.getZ() };
  const clickType = object.getDefinition().getInteractions().indexOf("Search") + 1;
  assert.ok(clickType > 0, "the loc offers Search");
  return PluginManager.emitObjectInteraction({ player: f.player, object, objectId, clickType, location, handled: false });
}

test("the Digsite bush gives its nothing-found line (rsprox 3228 ticks 663-673)", () => {
  const f = fixture();
  assert.equal(C.getLocId("digsitebush"), 2357);
  assert.equal(search(f, 2357, [3329, 3420, 0]), true);
  assert.deepEqual(f.sent, ["You search the bush...You find nothing of interest."]);
});

test("the Elid cupboards give their nothing-found line (rsprox 3018 ticks 83-90)", () => {
  for (const [name, id, tile] of [
    ["elid_cupboard_open", 10383, [3420, 2927, 0]],
    ["elid_cupboard_open_withrobes", 10385, [3420, 2930, 0]],
  ]) {
    const f = fixture();
    assert.equal(C.getLocId(name), id);
    assert.equal(search(f, id, tile), true);
    assert.deepEqual(f.sent, ["You search the cupboard but find nothing."]);
  }
});

test("other cupboards fall through the fallback; plain bushes offer no Search", () => {
  const f = fixture();
  // The garlic cupboard (2613, also named "Cupboard" with a Search option) is not an Elid
  // cupboard: the fallback declines it and sends nothing.
  assert.equal(search(f, 2613, [3420, 2927, 0]), false);
  assert.deepEqual(f.sent, []);
  // The other Bush-named locs (bush2 1125, bim_bush 41456) carry no options at all, so no
  // Search click can reach the fallback; digsitebush is the only searchable Bush.
  for (const id of [1125, 41456]) {
    const object = new GameObject(id, new core.Location(3329, 3420, 0), 10, 0, null);
    assert.equal(object.getDefinition().getInteractions()?.includes("Search") ?? false, false, `loc ${id} offers no Search`);
  }
});
