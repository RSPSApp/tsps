// node --test tests/scenery-search-bush.test.cjs
// The Digsite's ordinary bush (digsitebush 2357 at 3329,3420): Search plays sequence 832
// with the game message "You search the bush...You find nothing of interest." (rsprox 3228
// ticks 663-673: messages and 832 together at t665, 669, 671, 673). The sample bush (2358)
// is the teddy bush in Finds.DigSite.js. A fallback behind any handler of its own; the
// other Bush locs carry no options. (The Elid cupboards already answer through
// SpiritsOfTheElid.Quest.js and need no fallback here.)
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
  const sent = [], anims = [];
  const sender = new Proxy({}, { get: (_target, key) => () => sender });
  player.getPacketSender = () => sender;
  player.getSession = () => ({ sendClientPacket: () => true });
  player.isRegistered = () => true;
  player.sendMessage = (message) => sent.push(message);
  player.performAnimation = (animation) => anims.push(animation.getId());
  return { player, sent, anims };
}

function search(f, objectId, tile) {
  const at = new core.Location(...tile);
  const object = new GameObject(objectId, at, 10, 0, null);
  const location = { x: at.getX(), y: at.getY(), z: at.getZ() };
  const clickType = object.getDefinition().getInteractions().indexOf("Search") + 1;
  assert.ok(clickType > 0, "the loc offers Search");
  return PluginManager.emitObjectInteraction({ player: f.player, object, objectId, clickType, location, handled: false });
}

test("the Digsite bush plays 832 with its nothing-found line (rsprox 3228 ticks 663-673)", () => {
  const f = fixture();
  assert.equal(C.getLocId("digsitebush"), 2357);
  assert.equal(search(f, 2357, [3329, 3420, 0]), true);
  assert.deepEqual(f.anims, [832]);
  assert.deepEqual(f.sent, ["You search the bush...You find nothing of interest."]);
});

test("the other Bush locs offer no Search, so the fallback guards only 2357", () => {
  for (const id of [1125, 41456]) {
    const object = new GameObject(id, new core.Location(3329, 3420, 0), 10, 0, null);
    assert.equal(object.getDefinition().getInteractions()?.includes("Search") ?? false, false, `loc ${id} offers no Search`);
  }
});
