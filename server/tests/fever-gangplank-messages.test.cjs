// The Adventurous's gangplanks (Mos Le'Harmless and Braindeath Island) answer on landing:
// boarding says "You board the Adventurous.", stepping ashore at Mos Le'Harmless says
// "You cross the plank onto the dock." (rsprox 378, rev 231). Other gangplanks stay silent,
// as does her unrecorded Braindeath exit plank (11210).
//
// Run after `yarn build`: node --test tests/fever-gangplank-messages.test.cjs
const assert = require("node:assert/strict");
const { test, before } = require("node:test");
const path = require("node:path");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { RegionManager } = require("../dist/game/collision/RegionManager");
const { MapObjects } = require("../dist/game/entity/impl/object/MapObjects");
const { ObjectDefinition } = require("../dist/game/definition/ObjectDefinition");
const { Location } = require("../dist/game/model/Location");

const tasks = [];
let options;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  RegionManager.init();
  const plugin = require("../plugins/objects/Ladders.plugin");
  const noop = () => {};
  options = {};
  const api = new Proxy(
    {
      core: PluginManager.getCoreApi(),
      getTaskManager: () => ({ submit: (task) => tasks.push(task) }),
      onObjectInteraction: (name, actions) => {
        options[name] = actions;
      },
      emitCustomEvent: noop,
    },
    { get: (target, key) => target[key] ?? noop },
  );
  plugin.register(api);
});

/** The first placed object with `match` within `radius` tiles of (x, y, z). */
function findObject(x, y, z, radius, match) {
  RegionManager.loadMapFiles(x, y);
  for (let dx = -radius; dx <= radius; dx++) {
    for (let dy = -radius; dy <= radius; dy++) {
      const found = (MapObjects.mapObjects.get(MapObjects.getHash(x + dx, y + dy, z)) ?? []).find(match);
      if (found) return found;
    }
  }
  return null;
}

function fakePlayer(location) {
  const state = { location, messages: [], moves: [] };
  const movement = {
    blocked: false,
    isMovementBlocked() { return this.blocked; },
    setBlockMovement(value) { this.blocked = value; return this; },
    reset() { return this; },
    didMovePreviousCycle: () => false,
  };
  state.player = {
    getLocation: () => state.location,
    getMovementQueue: () => movement,
    getHitpoints: () => 10,
    getPrivateArea: () => null,
    sendMessage: (message) => state.messages.push(message),
    moveTo: (target) => { state.moves.push(target); state.location = target; },
  };
  return state;
}

/** Runs the Cross op and its climb task to the end. */
function cross(object, from) {
  tasks.length = 0;
  const definition = ObjectDefinition.forId(object.getId());
  const state = fakePlayer(from);
  options[definition.getName()].Cross({
    player: state.player, object, objectId: object.getId(), definition,
    location: object.getLocation(), clickType: 1,
  });
  assert.equal(tasks.length, 1, `${definition.getName()} Cross starts a climb`);
  for (let cycles = 0; cycles < 5 && !state.moves.length; cycles++) tasks[0].execute();
  assert.equal(state.moves.length, 1, "the player lands");
  return state;
}

test("boarding at Mos Le'Harmless says \"You board the Adventurous.\" (rsprox 378)", () => {
  const plank = findObject(3684, 2952, 0, 2, (o) => o.getId() === 11211);
  assert.ok(plank, "fever_gangplank_harmless is placed");
  const state = cross(plank, new Location(3684, 2953, 0));
  assert.deepEqual(state.messages, ["You board the Adventurous."]);
  assert.equal(state.location.getZ(), 1, "lands on the ship's deck");
});

test("boarding at Braindeath Island says \"You board the Adventurous.\" (rsprox 378)", () => {
  const plank = findObject(3710, 3496, 0, 2, (o) => o.getId() === 11209);
  assert.ok(plank, "fever_gangplank is placed");
  const state = cross(plank, new Location(3709, 3496, 0));
  assert.deepEqual(state.messages, ["You board the Adventurous."]);
  assert.equal(state.location.getZ(), 1, "lands on the ship's deck");
});

test("stepping ashore at Mos Le'Harmless says \"You cross the plank onto the dock.\" (rsprox 378 tick 6280)", () => {
  const plank = findObject(3684, 2951, 1, 2, (o) => o.getId() === 11212);
  assert.ok(plank, "fever_gangplank_exit_harmless is placed");
  const state = cross(plank, new Location(3684, 2950, 1));
  assert.deepEqual(state.messages, ["You cross the plank onto the dock."]);
  assert.equal(state.location.getZ(), 0, "lands on the island");
});

test("other gangplanks cross silently", () => {
  const plank = findObject(2683, 3266, 0, 2, (o) => o.getId() === 2085);
  assert.ok(plank, "the Brimhaven ship's gangplank (brimhavenshipplank_on 2085) is placed");
  const state = cross(plank, new Location(2683, 3267, 0));
  assert.deepEqual(state.messages, []);
});

test("the Adventurous's Braindeath exit plank (11210, unrecorded) stays silent for now", () => {
  const plank = findObject(3711, 3496, 1, 2, (o) => o.getId() === 11210);
  assert.ok(plank, "fever_gangplank_exit is placed");
  const state = cross(plank, new Location(3712, 3496, 1));
  assert.deepEqual(state.messages, []);
});
