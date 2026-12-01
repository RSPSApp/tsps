// Run after `yarn build`: node --test tests/mirrored-double-doors.test.cjs
//
// Double doors the cache names <door> and <door>_mirror, each with its own Close-only open loc
// (Doors.plugin namedMirrorDoubleDoors). Fenkenstrain's castle (5183/5186, three ids apart) wasn't
// paired at all before issue 7020; its test is creature-of-fenkenstrain-capture. Pest Control's
// gates (two ids apart) were already paired by the closedId + 2 rule and now come from this one,
// so this guards them: from the user's recording local 1001541 ticks 108-110, Open on either leaf
// swings both a tile out, turned apart, with gate_open (67).
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const { RegionManager } = require("../dist/game/collision/RegionManager");
const { MapObjects } = require("../dist/game/entity/impl/object/MapObjects");
const { ObjectManager } = require("../dist/game/entity/impl/object/ObjectManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { Location } = require("../dist/game/model/Location");
const { World } = require("../dist/game/World");
const { Sounds } = require("../dist/game/Sounds");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { PlayerSession } = require("../dist/net/PlayerSession");

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  RegionManager.init();
  require("../plugins/objects/Doors.plugin").register(PluginManager.createApi("Doors"));
});

function addPlayer(t, name, location) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel);
  const player = new Player(session);
  session.setPlayer(player);
  player.setUsername(name);
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(location);
  player.needsPlacement = false;
  assert.ok(World.getPlayers().add(player));
  t.after(() => World.getPlayers().remove(player));
  return player;
}

function operate(player, gameval, x, y) {
  const id = CacheDefinitions.getLocId(gameval);
  const object = ObjectManager.objectsAt(new Location(x, y, 0)).find((o) => o.getId() === id) ?? MapObjects.get(id, new Location(x, y, 0), null);
  assert.ok(object, `${gameval} at ${x},${y}`);
  const option = object.getDefinition().getInteractions().findIndex((name) => name === "Open" || name === "Close");
  assert.ok(option >= 0);
  assert.ok(PluginManager.emitObjectInteraction({ player, object, objectId: id, clickType: option + 1, location: { x, y, z: 0 } }));
}

/** The wall leaves on these tiles as [gameval, x, y, rotation]. */
function leaves(tiles) {
  const names = CacheDefinitions.getLocNames();
  return tiles.flatMap(([x, y]) => (MapObjects.getObjectsAt(new Location(x, y, 0)) ?? [])
    .filter((object) => object.getType() === 0)
    .map((object) => [names.get(object.getId()), x, y, object.getFace()]));
}

// [clicked leaf, its tile, the tiles to read, the leaves open, the leaves closed]
const GATES = [
  ["west", "pest_wall_gate_fixed", [2643, 2593], [[2642, 2592], [2642, 2593], [2643, 2592], [2643, 2593]],
    [["pest_wall_gate_fixed_mirror_open", 2642, 2592, 3], ["pest_wall_gate_fixed_open", 2642, 2593, 1]],
    [["pest_wall_gate_fixed_mirror", 2643, 2592, 0], ["pest_wall_gate_fixed", 2643, 2593, 0]]],
  ["south", "pest_wall_gate_fixed_mirror", [2657, 2585], [[2656, 2584], [2657, 2584], [2656, 2585], [2657, 2585]],
    [["pest_wall_gate_fixed_open", 2656, 2584, 0], ["pest_wall_gate_fixed_mirror_open", 2657, 2584, 2]],
    [["pest_wall_gate_fixed", 2656, 2585, 3], ["pest_wall_gate_fixed_mirror", 2657, 2585, 3]]],
  ["east", "pest_wall_gate_fixed", [2670, 2592], [[2671, 2592], [2671, 2593], [2670, 2592], [2670, 2593]],
    [["pest_wall_gate_fixed_open", 2671, 2592, 3], ["pest_wall_gate_fixed_mirror_open", 2671, 2593, 1]],
    [["pest_wall_gate_fixed", 2670, 2592, 2], ["pest_wall_gate_fixed_mirror", 2670, 2593, 2]]],
];

for (const [side, gameval, [x, y], tiles, opened, closed] of GATES) {
  test(`Pest Control's ${side} gate swings both leaves, as live (local 1001541 ticks 108-110)`, (t) => {
    RegionManager.loadMapFiles(x, y);
    const player = addPlayer(t, `pestgate${side}`, new Location(2656, 2592, 0));
    const sent = [];
    t.mock.method(Sounds, "sendSound", (_entity, sound) => sent.push(sound.getId()));
    assert.deepEqual(leaves(tiles), closed);
    operate(player, gameval, x, y);
    assert.deepEqual(leaves(tiles), opened);
    const [openName, ox, oy] = opened[0];
    operate(player, openName, ox, oy);
    assert.deepEqual(leaves(tiles), closed, "Close on the other leaf shuts both");
    assert.equal(sent[0], 67, "gate_open");
  });
}
