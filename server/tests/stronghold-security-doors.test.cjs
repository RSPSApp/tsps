// Run after `yarn build`: node --test tests/stronghold-security-doors.test.cjs
// Every security door of the Stronghold of Security, clicked from each tile it opens from
// (plugins/areas/strongholdofsecurity/Doors.StrongholdOfSecurity.js): the player ends up behind the door they clicked.
// Real engine: every plugin loaded, a real Player, real object_option and dialogue packets at the map's own doors,
// tick by tick. No client ran.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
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

/** The first door of floor 1, which greets on the way in (stronghold-first-door.test.cjs). */
const FIRST_DOOR_Y = 5238;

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
const MENU = 219;
const asked = (f) => text(f).startsWith("To pass you must answer me this: ");
const welcomed = (f) => text(f).startsWith("Greetings Adventurer. ");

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
  for (let box = 0; box < 2 && group(f) !== MENU; box++) await proceed();
  await f.c.dispatch([{ type: "dialogue_continue", widgetId: (MENU << 16) | 1, childIndex: 1 }]);
  tick(f);
  assert.ok(!asked(f) && text(f), "the door gives the answer's response");
  for (let box = 0; box < 2 && text(f); box++) await proceed();
}

/** Continues the first door's greeting; stops on the tick of its last continue. */
async function greeted(f) {
  assert.ok(welcomed(f), "the first door greets");
  for (let line = 0; line < 2; line++) {
    await f.c.dispatch([{ type: "dialogue_continue", widgetId: (group(f) << 16) | 5, childIndex: -1 }]);
    tick(f);
  }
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

for (let index = 0; index < FLOORS.length; index++) {
  test(`${Data.FLOORS[index].door}: every door, from both sides and from in front of the leaf beside it, lets the player through to behind it`, async (t) => {
    t.mock.method(Math, "random", () => 0.5); // every way out asks
    const f = actor(t);
    const doors = doorsOf(index);
    assert.equal(doors.length, FLOORS[index].doors);
    let beside = 0;
    for (const door of doors) {
      const [dx, dy] = door.side;
      const near = [door.x, door.y];
      const far = [door.x + dx, door.y + dy];
      const walks = (from, to) => core.RegionManager.canMove(from[0], from[1], to[0], to[1], 0, 1, 1, null);
      assert.ok(!walks(near, far) && !walks(far, near), `${near}: the door itself is shut`);
      const leaf = [-1, 1].map((step) => [door.x + dy * step, door.y + dx * step])
        .filter(([x, y]) => doors.some((other) => other.x === x && other.y === y && other.side[0] === dx && other.side[1] === dy));
      const inGapWhen = partnerSide(door, doors);
      assert.ok(inGapWhen, `${near}: a pair`);
      for (const [start, target, sign] of [[near, far, -1], [far, near, 1]]) {
        const tiles = [start];
        // In front of the other leaf, on the same side of the wall.
        for (const [x, y] of leaf) tiles.push(sign === 1 ? [x + dx, y + dy] : [x, y]);
        for (const [x, y] of tiles) {
          const what = `${door.id} at ${near}, clicked from ${x},${y}`;
          place(f, x, y);
          await click(f, door);
          // From beside the leaf the player may first step in front of it.
          for (let i = 0; i < 5 && !asked(f) && !welcomed(f) && !f.drags.length; i++) tick(f);
          if (at(f) !== `${start}`) beside++;
          if (sign === inGapWhen) {
            assert.ok(asked(f), `${what}: the way out of the gap asks`);
            await answer(f);
          } else if (index === 0 && door.y === FIRST_DOOR_Y) await greeted(f);
          else assert.ok(!asked(f) && !welcomed(f), `${what}: the way in is free`);
          assert.equal(f.drags.length, 1, `${what}: opens once`);
          ticks(f, 2);
          assert.equal(at(f), `${target}`, `${what}: behind the door`);
          ticks(f, 2);
        }
      }
    }
    // The map lets floor 3's and floor 4's doors be opened without stepping in front of the clicked leaf.
    if (index >= 2) assert.ok(beside > 0, "opened from in front of the other leaf");
  });
}

test("as captured: walking up, a door opens two ticks after the last step, and moves the player a tick later (rsprox 339, ticks 1148-1151)", async (t) => {
  doorsOf(2);
  const f = actor(t);
  place(f, 2135, 5263);
  await click(f, { id: 23653, x: 2137, y: 5262 });
  let arrived = 0;
  for (let i = 0; i < 8 && !f.drags.length; i++) {
    const before = at(f);
    tick(f);
    if (at(f) !== before) arrived = f.clock;
  }
  assert.equal(at(f), "2137,5263", "in front of the other leaf");
  assert.deepEqual(f.drags, [arrived + 2]);
  tick(f);
  assert.equal(at(f), "2138,5262");
});

test("a second click while the door opens does not turn the player back", async (t) => {
  t.mock.method(Math, "random", () => 0); // the way back is free: a click taken while the door opens would turn the player back
  doorsOf(2);
  const f = actor(t);
  place(f, 2132, 5256);
  const door = { id: 23653, x: 2132, y: 5257 };
  await click(f, door);
  tick(f);
  await click(f, door);
  ticks(f, 4);
  assert.equal(at(f), "2132,5257");
  assert.equal(f.drags.length, 1);
});

test("a player moved elsewhere while the door opens stays there", async (t) => {
  doorsOf(2);
  const f = actor(t);
  place(f, 2132, 5256);
  await click(f, { id: 23653, x: 2132, y: 5257 });
  tick(f);
  assert.equal(f.drags.length, 1);
  f.p.moveTo(new core.Location(3222, 3218, 0));
  ticks(f, 3);
  assert.equal(at(f), "3222,3218");
  assert.equal(f.p.getMovementQueue().isMovementBlocked(), false);
});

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

test("each way out rolls again: below three in ten passes freely, the rest asks", async (t) => {
  let roll = 0.29;
  t.mock.method(Math, "random", () => roll);
  const f = actor(t);
  assert.equal(await questions(f, 2), 0);
  roll = 0.3;
  assert.equal(await questions(f, 2), 2, "the door just answered asks again");
});

test("as recorded, a league or Grid Master character is never asked", async (t) => {
  t.mock.method(Math, "random", () => 0.99);
  const league = actor(t);
  league.p.setProfile("league");
  league.p.setAttribute("league:type", 5);
  league.p.setAttribute("league:areas", [1]); // Misthalin
  assert.equal(await questions(league, 2), 0, "league");
  const f = actor(t);
  assert.equal(await questions(f, 1), 1, "an ordinary character");
  const emit = PM.emitCustomEvent.bind(PM);
  t.mock.method(PM, "emitCustomEvent", (name, event) => {
    emit(name, event);
    if (name === "gridmaster:is-playing" && event.player === f.p) event.playing = true;
  });
  assert.equal(await questions(f, 2), 0, "Grid Master");
});
