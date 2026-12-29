// node --test tests/scenery-search-garlic-cupboard.test.cjs
// The garlic cupboard in Morgan's house, Draynor (garliccupboardopen 2613 at 3096,3269,1):
// Search gives a clove of garlic (rsprox 3202 ticks 14959-15100). The first recorded search
// says "The cupboard contains garlic. You take a clove.", later ones "You take a clove of
// garlic."; a full inventory gets the mesbox instead and no garlic.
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

function fixture({ full = false } = {}) {
  const player = new Player(null);
  player.setLocation(new core.Location(3097, 3270, 1));
  const sent = [];
  const boxes = [];
  const added = [];
  const sender = new Proxy({}, { get: (_target, key) => () => sender });
  player.getPacketSender = () => sender;
  player.getSession = () => ({ sendClientPacket: () => true });
  player.isRegistered = () => true;
  player.sendMessage = (message) => sent.push(message);
  player.getInventory = () => ({
    fullBoolean: () => full,
    adds: (id, n) => added.push([id, n]),
  });
  player.getDialogueManager = () => ({
    startDialogues: (chain) => boxes.push(...[...chain.getDialogues().values()].map((d) => d.text)),
  });
  return { player, sent, boxes, added };
}

function search(f, objectId, tile = [3096, 3269, 1]) {
  const at = new core.Location(...tile);
  const object = new GameObject(objectId, at, 10, 0, null);
  const location = { x: at.getX(), y: at.getY(), z: at.getZ() };
  return PluginManager.emitObjectInteraction({ player: f.player, object, objectId, clickType: 1, location, handled: false });
}

test("the first search gives a clove with the long line, later ones the short line (rsprox 3202 tick 14960)", () => {
  const f = fixture();
  assert.equal(C.getLocId("garliccupboardopen"), 2613);
  assert.equal(C.getObjId("garlic"), 1550);
  assert.equal(search(f, 2613), true);
  assert.deepEqual(f.added, [[1550, 1]]);
  assert.deepEqual(f.sent, ["The cupboard contains garlic. You take a clove."]);
  assert.equal(search(f, 2613), true);
  assert.deepEqual(f.added, [[1550, 1], [1550, 1]]);
  assert.deepEqual(f.sent, [
    "The cupboard contains garlic. You take a clove.",
    "You take a clove of garlic.",
  ]);
  assert.deepEqual(f.boxes, []);
});

test("a full inventory gets the mesbox and no garlic (rsprox 3202 line 106109)", () => {
  const f = fixture({ full: true });
  assert.equal(search(f, 2613), true);
  assert.deepEqual(f.added, []);
  assert.deepEqual(f.sent, []);
  assert.deepEqual(f.boxes, ["The cupboard contains garlic, but you don't<br>have room to hold it at the moment."]);
});

test("the shut cupboard (2612) is not answered by the garlic search", () => {
  const f = fixture();
  assert.equal(C.getLocId("garliccupboardshut"), 2612);
  assert.equal(search(f, 2612), false);
  assert.deepEqual(f.added, []);
  assert.deepEqual(f.sent, []);
});

test("a cupboard's own Search handler still wins over the fallback", () => {
  PluginManager.createApi("CupboardOwnerTest").onObjectInteraction("Cupboard", {
    Search: (event) => {
      if (event.objectId !== 2613) return false;
      ownClaims.push(event.objectId);
      event.handled = true;
    },
  });
  const f = fixture();
  assert.equal(search(f, 2613), true);
  assert.deepEqual(ownClaims, [2613]);
  assert.deepEqual(f.added, []);
  assert.deepEqual(f.sent, []);
});
