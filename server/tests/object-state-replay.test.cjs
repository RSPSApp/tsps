// Run after `yarn build`: node --test tests/object-state-replay.test.cjs
// Shared object state across a region (re)load: map objects removed at runtime stay out and
// runtime objects stay in, clipping included, as clients are shown them; objects remember the
// plugin that spawned them (from its hooks or its tasks) and go when the server shuts down; and
// two players can't both act on one loc, so no shared state is made twice.
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { RegionManager } = require("../dist/game/collision/RegionManager");
const { MapObjects } = require("../dist/game/entity/impl/object/MapObjects");
const { ObjectManager } = require("../dist/game/entity/impl/object/ObjectManager");
const { GameObject } = require("../dist/game/entity/impl/object/GameObject");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { Location } = require("../dist/game/model/Location");
const { Sounds } = require("../dist/game/Sounds");
const { World } = require("../dist/game/World");
const { SceneView } = require("../dist/game/SceneView");
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const { Task } = require("../dist/game/task/Task");
const { TaskManager } = require("../dist/game/task/TaskManager");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { PluginContext } = require("../dist/plugins/PluginContext");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ObjectActionPacketListener } = require("../dist/net/packet/impl/ObjectActionPacketListener");
const { encodeLocAddChange, encodeLocDel, encodeSound } = require("../dist/net/protocol/ClientProtocol");

// Lumbridge's staircase (56230) is a solid map object; 3200,3226 is open ground nearby.
const STAIRS = 56230;
const STAIRS_TILE = new Location(3204, 3229, 0);
const OPEN_TILE = new Location(3200, 3226, 0);
const REGION = ((3204 >> 6) << 8) | (3229 >> 6);
const SOLID = 0x100;

const clip = (location) => RegionManager.getClipping(location.getX(), location.getY(), location.getZ(), null);
const stairs = () => MapObjects.get(STAIRS, STAIRS_TILE.clone(), null);

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  RegionManager.init();
  RegionManager.loadMapFiles(3204, 3229);
});

test("a region reload keeps a removed map object out, with its clipping", () => {
  const original = stairs();
  assert.ok(original?.isMapOriginal());
  assert.equal(clip(STAIRS_TILE) & SOLID, SOLID, "the stairs block their tile");

  ObjectManager.deregister(original, true);
  assert.equal(clip(STAIRS_TILE) & SOLID, 0);
  assert.ok(RegionManager.reloadRegion(REGION));
  assert.equal(stairs(), null, "the reload must not bring back what clients are told is gone");
  assert.equal(clip(STAIRS_TILE) & SOLID, 0, "nor its clipping");

  ObjectManager.register(original, true);
  assert.ok(RegionManager.reloadRegion(REGION));
  assert.ok(stairs(), "put back, it is the map again");
  assert.equal(clip(STAIRS_TILE) & SOLID, SOLID);
});

test("a region reload keeps a runtime object in, with its clipping", () => {
  assert.equal(clip(OPEN_TILE) & SOLID, 0, "open ground");
  const placed = new GameObject(STAIRS, OPEN_TILE.clone(), 10, 0, null);
  ObjectManager.register(placed, true);
  assert.equal(clip(OPEN_TILE) & SOLID, SOLID);

  assert.ok(RegionManager.reloadRegion(REGION));
  assert.equal(MapObjects.get(STAIRS, OPEN_TILE.clone(), null), placed);
  assert.equal(clip(OPEN_TILE) & SOLID, SOLID, "collision matches what clients are sent");

  ObjectManager.deregister(placed, true);
  assert.equal(clip(OPEN_TILE) & SOLID, 0);
});

test("a removal the reloaded map no longer has clears no one else's clipping", () => {
  // Recorded against a tile whose map (as if replaced) holds something else there.
  const ghost = new GameObject(STAIRS, OPEN_TILE.clone(), 10, 0, null).markBaseMap();
  const blocker = new GameObject(STAIRS, OPEN_TILE.clone(), 10, 1, null);
  World.getRemovedObjects().push(ghost);
  ObjectManager.register(blocker, true);
  try {
    assert.ok(RegionManager.reloadRegion(REGION));
    assert.equal(clip(OPEN_TILE) & SOLID, SOLID, "the runtime object's clipping stays");
  } finally {
    World.getRemovedObjects().splice(World.getRemovedObjects().indexOf(ghost), 1);
    ObjectManager.deregister(blocker, true);
  }
});

test("an object remembers the plugin that spawned it, from its hooks and from its tasks", () => {
  const api = PluginManager.createApi("Owner test");
  const spawned = [];
  api.onCustomEvent("owner-test:spawn", ({ x }) => {
    const object = new GameObject(STAIRS, new Location(x, 3226, 0), 10, 0, null);
    ObjectManager.register(object, true);
    spawned.push(object);
    // Later, from a task the hook submitted.
    const task = new (class extends Task {
      execute() {
        this.stop();
        const later = new GameObject(STAIRS, new Location(x + 1, 3226, 0), 10, 0, null);
        ObjectManager.register(later, true);
        spawned.push(later);
      }
    })(1);
    TaskManager.submit(task);
  });
  PluginManager.emitCustomEvent("owner-test:spawn", { x: 3196 });
  TaskManager.process();
  const core = new GameObject(STAIRS, new Location(3196, 3224, 0), 10, 0, null);
  ObjectManager.register(core, true);

  assert.deepEqual(spawned.map((object) => object.getSpawnedBy()), ["Owner test", "Owner test"]);
  assert.equal(core.getSpawnedBy(), null, "core's own objects have no plugin");
  assert.equal(PluginContext.current(), null, "the context ends with the hook and the task");

  // Shutdown: the plugin's objects go, clipping too; core's stay.
  const removed = ObjectManager.removePluginObjects();
  assert.ok(removed >= 2);
  for (const object of spawned) {
    assert.ok(!World.getObjects().includes(object));
    assert.equal(clip(object.getLocation()) & SOLID, 0);
  }
  assert.ok(World.getObjects().includes(core));
  ObjectManager.deregister(core, true);
});

test("a plugin's stand-in for a map object (a door closed again) survives the shutdown clean-up", () => {
  const original = stairs();
  const previous = PluginContext.enter("Stand-in test");
  try {
    ObjectManager.deregister(original, true);
    const standIn = new GameObject(STAIRS, STAIRS_TILE.clone(), original.getType(), original.getFace(), null);
    ObjectManager.register(standIn, true);
    assert.ok(standIn.isBaseMap());
  } finally {
    PluginContext.exit(previous);
  }
  ObjectManager.removePluginObjects();
  assert.ok(stairs(), "the staircase still stands");
  assert.equal(clip(STAIRS_TILE) & SOLID, SOLID);
});

function createPlayer(name) {
  const queue = { pending: null, reset() {}, walkToReset() {} };
  queue.walkToObject = (_object, action) => { queue.pending = action.execute; };
  return {
    name,
    queue,
    getHitpoints: () => 10,
    busy: () => false,
    getLocation: () => new Location(3197, 3227, 0),
    getMovementQueue: () => queue,
    getPrivateArea: () => null,
    getRights: () => null,
    getAttribute: () => undefined,
    setPositionToFace() {},
    getVarbitValue: () => 0,
    getVarpValue: () => 0,
  };
}

test("two players walking to one loc: only the first changes it, the second finds it gone", () => {
  const door = new GameObject(STAIRS, new Location(3198, 3226, 0), 10, 0, null);
  ObjectManager.register(door, true);
  const api = PluginManager.createApi("Race test");
  const opened = [];
  api.onObjectFirstClick([STAIRS], ({ player, object }) => {
    if (!object.getLocation().equals(door.getLocation())) return false;
    // Replaced by its "open" form on the next tile, as a door swings.
    ObjectManager.deregister(object, true);
    const open = new GameObject(STAIRS, new Location(3198, 3227, 0), 10, 1, null);
    ObjectManager.register(open, true);
    opened.push({ player: player.name, open });
    return true;
  });

  const alice = createPlayer("alice");
  const bob = createPlayer("bob");
  const listener = new ObjectActionPacketListener();
  listener.executeAction(alice, STAIRS, 3198, 3226, 1);
  listener.executeAction(bob, STAIRS, 3198, 3226, 1);
  assert.ok(alice.queue.pending && bob.queue.pending, "both set off towards it");

  alice.queue.pending();
  bob.queue.pending();
  assert.deepEqual(opened.map((entry) => entry.player), ["alice"]);
  const atOpenTile = World.getObjects().filter((object) => object.getLocation().equals(new Location(3198, 3227, 0)));
  assert.equal(atOpenTile.length, 1, "one open form, not two");

  // A loc replaced by one just like it (a region reload's fresh copy) still counts.
  const again = new GameObject(STAIRS, new Location(3198, 3226, 0), 10, 0, null);
  ObjectManager.register(again, true);
  listener.executeAction(bob, STAIRS, 3198, 3226, 1);
  ObjectManager.register(new GameObject(STAIRS, new Location(3198, 3226, 0), 10, 0, null), true);
  bob.queue.pending();
  assert.deepEqual(opened.map((entry) => entry.player), ["alice", "bob"]);

  for (const object of [...World.getObjects()]) {
    if (object.getId() === STAIRS && object.getLocation().getY() >= 3226 && object.getLocation().getX() === 3198) {
      ObjectManager.deregister(object, true);
    }
  }
});

test("two registrations of one shared object on a tile leave one", () => {
  const at = new Location(3199, 3224, 0);
  ObjectManager.register(new GameObject(STAIRS, at.clone(), 10, 0, null), true);
  ObjectManager.register(new GameObject(STAIRS, at.clone(), 10, 0, null), true);
  assert.equal(ObjectManager.objectsAt(at).length, 1);
  ObjectManager.deregister(ObjectManager.objectsAt(at)[0], true);
});

test("owner-only scenery still follows scene replay and interaction policies", (t) => {
  const player = createPlayer("owner");
  const sent = [];
  player.getPacketSender = () => ({ sendObject: (object) => sent.push(object), sendObjectRemoval() {} });
  const at = new Location(3199, 3227, 0);
  const object = new GameObject(STAIRS, at, 10, 0, null);
  object.setOwner(player);
  ObjectManager.register(object, true);
  t.after(() => ObjectManager.deregister(object, true));

  let allowed = true;
  const decide = (_viewer, target) => target === object ? allowed : undefined;
  t.after(SceneView.registerPolicy({ actorVisible: () => undefined, objectVisible: decide, canInteract: decide }));
  ObjectManager.onRegionChange(player, 3192, 3224);
  assert.ok(sent.includes(object));
  assert.equal(MapObjects.getPrivateArea(player, STAIRS, at), object);

  allowed = false;
  sent.length = 0;
  ObjectManager.onRegionChange(player, 3192, 3224);
  assert.ok(!sent.includes(object));
  assert.equal(MapObjects.getPrivateArea(player, STAIRS, at), null);
});


test("generic chest Open, Search and Shut use shared object state", () => {
  const closedId = CacheDefinitions.getLocId("chestclosed");
  const openId = CacheDefinitions.getLocId("chestopen");
  const at = new Location(3200, 3226, 0);
  const messages = [];
  const sender = { sendVarbit: () => sender, sendSoundEffect: () => sender };
  const player = { sendMessage: text => messages.push(text), getPacketSender: () => sender, performAnimation() {},
    getMovementQueue: () => ({ didMovePreviousCycle: () => false }) }; // standing: no arrive delay
  require("../plugins/objects/Chests.plugin").register(PluginManager.createApi("Chests"));
  const interact = (id, option) => {
    const object = MapObjects.get(id, at.clone(), null);
    assert.ok(object);
    const clickType = object.getDefinition().getInteractions().indexOf(option) + 1;
    assert.ok(clickType > 0, option);
    assert.equal(PluginManager.emitObjectInteraction({ player, object, objectId: id, clickType }), true);
  };
  ObjectManager.register(new GameObject(closedId, at.clone(), 10, 0, null), true);
  try {
    interact(closedId, "Open");
    TaskManager.process(); // the open chest replaces the closed one a tick after the animation
    assert.equal(MapObjects.get(closedId, at.clone(), null), null);
    assert.ok(RegionManager.reloadRegion(REGION));
    interact(openId, "Search");
    assert.deepEqual(messages, ["You search the chest but find nothing."]);
    interact(openId, "Shut");
    TaskManager.process();
    assert.equal(MapObjects.get(openId, at.clone(), null), null);
    assert.ok(MapObjects.get(closedId, at.clone(), null));
  } finally {
    for (const object of [...ObjectManager.objectsAt(at)]) ObjectManager.deregister(object, true);
  }
});

test("mapped doors send private synths to the actor on the loc swap tick", async (t) => {
  require("../plugins/objects/Doors.plugin").register(PluginManager.createApi("Doors"));
  const cases = [
    // rsprox 3050 ticks 381 and 383, rsprox 3053 ticks 481 and 483.
    { closed: "darkm_middle_door_closed", open: "darkm_middle_door_open", x: 3605, y: 3358, dy: 1, sounds: [36, 35] },
    { closed: "darkm_poor_door_closed", open: "darkm_poor_door_open", x: 3599, y: 3323, dy: -1, sounds: [36, 35] },
    { closed: "hundred_lumbridge_door", open: 1544, x: 3207, y: 3217, dy: 1, sounds: [62, 60] },
  ];
  const soundOpcode = encodeSound(0)[0];
  for (const { closed, open, x, y, dy, sounds } of cases) {
    await t.test(closed, async (t) => {
      RegionManager.loadMapFiles(x, y);
      const closedId = CacheDefinitions.getLocId(closed);
      const openId = typeof open === "string" ? CacheDefinitions.getLocId(open) : open;
      function connect(name, tileY) {
        const channel = {
          kind: "test", binaryTransport: true, remoteAddress: "127.0.0.1",
          isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {},
        };
        const session = new PlayerSession(channel);
        const player = new Player(session);
        const connection = new ClientConnection(channel);
        connection.player = player;
        session.setPlayer(player);
        session.setTurnPacketProcessor(() => connection.processTurnPackets());
        player.setUsername(name);
        player.setAttribute("bot-skip-persistence", true);
        assert.ok(World.getPlayers().add(player));
        player.moveTo(new Location(x, tileY, 0));
        t.after(() => {
          TaskManager.cancelTasks(player.getIndex());
          World.getPlayers().remove(player);
        });
        const frames = [];
        const sendClientPacket = session.sendClientPacket.bind(session);
        t.mock.method(session, "sendClientPacket", (frame) => {
          frames.push({ tick: World.getProcessCycle(), frame });
          return sendClientPacket(frame);
        });
        return { player, connection, frames };
      }

      const actor = connect("doorsound", y);
      const observer = connect("doorwatch", y - dy);
      const advance = () => {
        for (let tick = 0; tick < 5; tick++) World.process();
      };
      advance();
      assert.equal(actor.player.isNeedsPlacement(), false);
      assert.equal(observer.player.isNeedsPlacement(), false);

      const click = async (id, tileY) => {
        actor.frames.length = 0;
        observer.frames.length = 0;
        await actor.connection.dispatch([{ type: "object_option", id, x, y: tileY, clickType: 1 }]);
        advance();
      };
      const locFrames = (frames, expected) => frames.filter(({ frame }) =>
        expected.some((locPacket) => frame.equals(locPacket)));
      const soundFrames = (frames) => frames.filter(({ frame }) => frame[0] === soundOpcode);
      const checkSwap = (removal, addition, sound) => {
        const locPackets = [removal, addition];
        const actorLocs = locFrames(actor.frames, locPackets);
        assert.deepEqual(actorLocs.map(({ frame }) => frame), locPackets);
        const tick = actorLocs[0].tick;
        assert.equal(actorLocs[1].tick, tick);
        assert.deepEqual(locFrames(observer.frames, locPackets), actorLocs);
        assert.deepEqual(soundFrames(actor.frames), [{ tick, frame: encodeSound(sound) }]);
        assert.deepEqual(soundFrames(observer.frames), []);
      };
      const checkStaleClick = async (id, tileY, locPackets) => {
        await click(id, tileY);
        for (const { frames } of [actor, observer]) {
          assert.deepEqual(locFrames(frames, locPackets), []);
          assert.deepEqual(soundFrames(frames), []);
        }
      };
      const at = (id, tileY) => MapObjects.get(id, new Location(x, tileY, 0), null);
      const original = at(closedId, y);
      assert.ok(original?.isMapOriginal(), "use the cache's map door");
      const face = original.getFace();
      const shape = original.getType();
      const openY = y + dy;
      const openFace = (face + 1) & 3;
      const removeClosed = encodeLocDel(x, y, 0, shape, face);
      const addOpen = encodeLocAddChange(openId, x, openY, 0, shape, openFace);
      const removeOpen = encodeLocDel(x, openY, 0, shape, openFace);
      const addClosed = encodeLocAddChange(closedId, x, y, 0, shape, face);
      const locPackets = [removeClosed, addOpen, removeOpen, addClosed];

      await click(closedId, y);
      assert.equal(at(openId, openY)?.getFace(), openFace);
      assert.equal(at(closedId, y), null);
      checkSwap(removeClosed, addOpen, sounds[0]);
      await checkStaleClick(closedId, y, locPackets);

      await actor.connection.dispatch([{ type: "move", worldX: x, worldY: openY, modifierFlags: 0 }]);
      advance();
      assert.ok(actor.player.getLocation().equals(new Location(x, openY, 0)));
      await click(openId, openY);
      assert.equal(at(closedId, y)?.getFace(), face);
      assert.equal(at(openId, openY), null);
      checkSwap(removeOpen, addClosed, sounds[1]);
      await checkStaleClick(openId, openY, locPackets);

      // Left open it closes by itself: Darkmeyer's without a sound (rsprox 231/411, 3050 and 3052).
      await click(closedId, y);
      assert.ok(at(openId, openY));
      const sent = t.mock.method(Sounds, "sendSound", () => {});
      for (let tick = 0; tick < 500; tick++) World.process();
      assert.ok(at(closedId, y));
      assert.equal(at(openId, openY), null);
      assert.equal(sent.mock.callCount(), closed.startsWith("darkm_") ? 0 : 1);
      if (closed === "hundred_lumbridge_door") {
        await click(closedId, y);
        const canonical = { object: at(openId, openY) };
        PluginManager.emitCustomEvent("door:canonical", canonical);
        assert.equal(canonical.object.getId(), closedId);
        assert.ok(canonical.object.getLocation().equals(original.getLocation()));
        const close = { objects: [canonical.object] };
        PluginManager.emitCustomEvent("door:close", close);
        assert.equal(close.changed, true);
        assert.ok(at(closedId, y));
        assert.equal(at(openId, openY), null);
      }
    });
  }
});

test("logging in beside the open Varrock manhole replaces its closed cache placement", () => {
  const [x, y, z] = [3237, 3458, 0];
  const tile = new Location(x, y, z);
  const closedId = 881;
  const openId = 882;
  RegionManager.loadMapFiles(x, y);
  const closed = MapObjects.get(closedId, tile.clone(), null);
  assert.ok(closed?.isMapOriginal());
  const shape = closed.getType();
  const face = closed.getFace();
  require("../plugins/areas/Misthalin.plugin").register(PluginManager.createApi("Misthalin"));
  const interact = (object, option, player) => {
    const clickType = object.getDefinition().getInteractions().indexOf(option) + 1;
    assert.ok(clickType > 0, option);
    assert.ok(PluginManager.emitObjectInteraction({
      player, object, objectId: object.getId(), clickType, location: { x, y, z },
    }));
  };
  const opener = { getPrivateArea: () => null, performAnimation() {} };
  function loginFrames() {
    const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
    const session = new PlayerSession(channel);
    const player = new Player(session);
    session.setPlayer(player);
    player.setUsername("manholereplay");
    player.setLocation(new Location(x - 1, y, z));
    player.needsPlacement = false;
    assert.ok(World.getPlayers().add(player));
    const frames = [];
    session.sendClientPacket = (frame) => { frames.push(frame); return true; };
    try {
      session.flushClient(1);
    } finally {
      World.getPlayers().remove(player);
    }
    return frames;
  }

  try {
    interact(closed, "Open", opener);
    assert.ok(MapObjects.get(openId, tile.clone(), null));
    assert.equal(MapObjects.get(closedId, tile.clone(), null), null);
    const removal = encodeLocDel(x, y, z, shape, face);
    const addition = encodeLocAddChange(openId, x, y, z, shape, face);
    const frames = loginFrames();
    const removeAt = frames.findIndex((frame) => frame.equals(removal));
    const addAt = frames.findIndex((frame) => frame.equals(addition));
    assert.ok(removeAt >= 0 && addAt > removeAt, "remove the closed cache placement before adding the open manhole");

    assert.ok(RegionManager.reloadRegion(RegionManager.regionIdForTile(x, y)));
    const open = MapObjects.get(openId, tile.clone(), null);
    assert.ok(open, "the open manhole remains interactive after the map reloads");
    assert.equal(MapObjects.get(closedId, tile.clone(), null), null);
    interact(open, "Close", opener);
    assert.ok(MapObjects.get(closedId, tile.clone(), null));
    assert.ok(!loginFrames().some((frame) => frame.equals(removal) || frame.equals(addition)), "a fresh scene keeps the closed manhole");
  } finally {
    const open = MapObjects.get(openId, tile.clone(), null);
    if (open) ObjectManager.deregister(open, true);
    if (!MapObjects.get(closedId, tile.clone(), null)) ObjectManager.register(closed, true);
  }
});
