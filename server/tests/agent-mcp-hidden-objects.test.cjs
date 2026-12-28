// Run after `yarn build`: node --test tests/agent-mcp-hidden-objects.test.cjs
//
// A map loc hidden from one player (ObjectManager.hideMapObjectFor or suppressShared, as quests do) is gone from their
// client, but the agent MCP's scene listed it to them as if it still stood there.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { scene } = require("../plugins/agent/mcp/WorldLists.AgentMcp");

let core;
let next = 2450;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PluginManager.getCoreApi();
  core.RegionManager.init();
});

function playerAtLumbridge() {
  const channel = { kind: "test", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel);
  const player = new Player(session);
  session.setPlayer(player);
  player.setUsername("hidden" + next).setIndex(next++);
  player.setRegistered(true);
  player.setLocation(new core.Location(3222, 3218, 0));
  return player;
}

const same = (a) => (b) => a.id === b.id && a.x === b.x && a.y === b.y && a.z === b.z && a.type === b.type;
const listed = (player, object) => scene(core, player, 15).objects.some(same(object));

/** A map loc with a menu in the player's scene, and where it stands. */
function mapObject(player) {
  const object = scene(core, player, 15).objects.find((candidate) => candidate.options.length);
  assert.ok(object, "no map loc to hide");
  return { ...object, at: new core.Location(object.x, object.y, object.z) };
}

test("a map loc hidden from a player is left out of their scene alone, until shown again", () => {
  const player = playerAtLumbridge();
  const other = playerAtLumbridge();
  const object = mapObject(player);

  assert.ok(core.ObjectManager.hideMapObjectFor(player, object.id, object.at));
  assert.equal(listed(player, object), false);
  assert.equal(listed(other, object), true);

  core.ObjectManager.showMapObjectFor(player, object.id, object.at);
  assert.equal(listed(player, object), true);
});

test("a suppressed shared loc is left out of the player's scene while it is suppressed", () => {
  const player = playerAtLumbridge();
  const object = mapObject(player);
  const standing = core.MapObjects.get(object.id, object.at.clone(), null);

  core.ObjectManager.suppressShared(player, standing, true);
  assert.equal(listed(player, object), false);

  core.ObjectManager.suppressShared(player, standing, false);
  assert.equal(listed(player, object), true);
});

test("an owner's object on the same tile stays when the map loc is hidden", () => {
  const player = playerAtLumbridge();
  const object = mapObject(player);
  const owned = new core.GameObject(object.id, object.at.clone(), object.type, 0, null).setOwner(player);
  core.MapObjects.add(owned);
  try {
    assert.ok(core.ObjectManager.hideMapObjectFor(player, object.id, object.at));
    assert.equal(listed(player, object), true);
  } finally {
    core.MapObjects.remove(owned);
  }
});
