// Run after `yarn build`: node --test tests/stronghold-door-questions-deadman.test.cjs
// On a Deadman world the Stronghold of Security's doors never ask (Wiki, Stronghold of Security, Changes, 27 November 2024),
// as in a league or Grid Master. The world is a permanent Deadman one (helpers/deadman-on.cjs), so every plugin is loaded on it;
// Count Check's offer is not the doors'. Real engine: a real Player, real object_option and dialogue packets, tick by tick.
process.env.DISABLE_PLAYER_BOTS = "1";
require("./helpers/deadman-on.cjs");
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { MapObjects } = require("../dist/game/entity/impl/object/MapObjects");
const Data = require("../plugins/areas/strongholdofsecurity/Data.StrongholdOfSecurity");

const DRAG = 4282;
/** A wall door's side by its rotation: west, north, east, south. */
const SIDE = [[-1, 0], [0, 1], [1, 0], [0, -1]];
/** Each floor's south-west corner and its number of doors on the map (both leaves of a double door count). */
const FLOORS = [
  { x: 1856, y: 5184, doors: 72 },
  { x: 1984, y: 5184, doors: 76 },
  { x: 2112, y: 5248, doors: 60 },
  { x: 2304, y: 5184, doors: 72 },
];

let core;
let next = 9600;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

/** A player whose drag animations are logged with their tick (`f.clock`). */
function actor(t) {
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername("sosdoor" + p.getIndex());
  p.setRegistered(true);
  p.setAttribute("bot-skip-persistence", true);
  p.setLocation(new core.Location(1859, 5243, 0));
  p.needsPlacement = false;
  const c = new ClientConnection(channel);
  c.player = p;
  const f = { p, c, clock: 0, drags: [] };
  const animate = p.performAnimation.bind(p);
  p.performAnimation = (animation) => {
    if (animation.getId() === DRAG) f.drags.push(f.clock);
    return animate(animation);
  };
  t.after(() => {
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    p.setRegistered(false);
    core.TaskManager.cancelTasks(p.getIndex());
    core.TaskManager.cancelTasks(p);
  });
  return f;
}

/** One tick in World.process's order: tasks, then the player's packets, steps and reach, then the update sent to the client. */
function tick(f) {
  f.clock++;
  core.World.processCycle++;
  core.TaskManager.process();
  f.c.processTurnPackets();
  f.p.getMovementQueue().process();
  core.TaskManager.processWalkTo(f.p.getIndex());
  f.p.needsPlacement = false;
}
const ticks = (f, n) => { for (let i = 0; i < n; i++) tick(f); };

const at = (f) => `${f.p.getLocation().getX()},${f.p.getLocation().getY()}`;
const group = (f) => f.p.getPacketSender().getChatboxGroupId();
const text = (f) => String(f.p.getDialogueManager().getCurrent()?.text ?? "");
const asked = (f) => text(f).startsWith("To pass you must answer me this: ");

const click = (f, door) => f.c.dispatch([{ type: "object_option", id: door.id, x: door.x, y: door.y, clickType: 1 }]);

function place(f, x, y) {
  f.p.setLocation(new core.Location(x, y, 0));
  f.drags.length = 0;
  ticks(f, 2);
}

/** Answers the open question with its first option; stops on the tick of the response's continue. */
async function answer(f) {
  const proceed = async () => {
    await f.c.dispatch([{ type: "dialogue_continue", widgetId: (group(f) << 16) | 5, childIndex: -1 }]);
    tick(f);
  };
  await proceed();
  await f.c.dispatch([{ type: "dialogue_continue", widgetId: (219 << 16) | 1, childIndex: 1 }]);
  tick(f);
  assert.ok(!asked(f) && text(f), "the door gives the answer's response");
  await proceed();
}

function doorsOf(index) {
  const { x: baseX, y: baseY } = FLOORS[index];
  for (let x = baseX; x < baseX + 64; x += 8) for (let y = baseY; y < baseY + 64; y += 8) core.RegionManager.loadMapFiles(x, y);
  const doors = [];
  for (const objects of MapObjects.mapObjects.values()) {
    for (const object of objects) {
      const location = object.getLocation();
      const [x, y] = [location.getX(), location.getY()];
      if (x < baseX || x >= baseX + 64 || y < baseY || y >= baseY + 64) continue;
      if (core.CacheDefinitions.getObject(object.getId())?.name !== Data.FLOORS[index].door) continue;
      doors.push({ id: object.getId(), x, y, side: SIDE[object.getFace() & 3] });
    }
  }
  return doors;
}

/** Whether the pair's other door lies on `sign`'s side of this one (1: behind its wall). */
const partnerSide = (door, doors) => [1, -1].find((sign) => doors.some((other) => [2, 3, 4].some((step) =>
  other.x === door.x + door.side[0] * step * sign && other.y === door.y + door.side[1] * step * sign)));

/** Clicks floor 3's first way out of a gap `times` times, from inside it, and counts the questions. */
async function questions(f, times) {
  doorsOf(2);
  let count = 0;
  for (let i = 0; i < times; i++) {
    place(f, 2132, 5259);
    await click(f, { id: 23653, x: 2132, y: 5260 });
    tick(f);
    if (asked(f)) {
      count++;
      await answer(f);
    }
    ticks(f, 2);
    assert.equal(at(f), "2132,5260");
    ticks(f, 1);
  }
  return count;
}

test("a Deadman world is never asked, however the roll falls", async (t) => {
  t.mock.method(Math, "random", () => 0.99);
  const f = actor(t);
  assert.equal(await questions(f, 3), 0);
});
