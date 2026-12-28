// Run after `yarn build`: node --test tests/event-window-restores-world.test.cjs
// Every event in plugins/world/data/events.json, opened and closed in the world with every plugin loaded: what it leaves
// behind is compared with the world before it, over all the squares it changes and their neighbours.
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before, after } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { setWindow } = require("./helpers/event-window.cjs");
const events = require("../plugins/world/data/events.json");
const { inRealm } = require("../plugins/world/seasonal/Scene.BirthdayAnniversary");
const { freeAtLogin } = require("../plugins/world/seasonal/Change.SeasonalEvents");
const closedInTiles = require("../plugins/world/seasonal/data/closed-in-tiles.json");

const KEYS = events.map(({ key }) => key);
const OTHER_OBJECT = 26185;
const REACH = 5;
let core, RM, touched, squares, native;

const key = (x, y, z) => `${x},${y},${z}`;
const shared = (object) => !object.getPrivateArea() && !object.getOwner();
const describe = (object) => [object.getId(), key(...tileOf(object)), object.getType(), object.getFace()].join(" ");
const tileOf = (thing) => { const at = thing.getLocation(); return [at.getX(), at.getY(), at.getZ()]; };
const bundles = () => core.CacheDefinitions.getDefinitionArchiveBundles().map(({ id }) => id);
const set = (event, on) => setWindow(PM, event, on);
const load = () => { for (const id of squares) RM.loadMapFiles((id >> 8) * 64, (id & 255) * 64, false); };

/** The collision, the map's and placed objects, the hidden ones, the NPCs and the definitions, as they stand now. */
function world() {
  // An NPC waits for a player near it: as if one stood in every square the events change.
  for (const id of touched) for (let x = 16; x < 64; x += 32) for (let y = 16; y < 64; y += 32) for (let z = 0; z < 4; z++) {
    core.NpcSpawnDefinitionLoader.activateNear(new core.Location((id >> 8) * 64 + x, (id & 255) * 64 + y, z), 32);
  }
  const clip = new Map(), objects = [];
  for (const id of squares) {
    const x0 = (id >> 8) * 64, y0 = (id & 255) * 64;
    for (let z = 0; z < 4; z++) {
      for (let x = x0; x < x0 + 64; x++) for (let y = y0; y < y0 + 64; y++) {
        const flags = RM.getClipping(x, y, z, null);
        if (flags) clip.set(key(x, y, z), flags);
      }
      for (const object of core.MapObjects.mapObjects.inArea(x0, y0, x0 + 63, y0 + 63, z)) objects.push(describe(object));
    }
  }
  const npcs = [...core.World.getNpcs()].filter((npc) => npc?.isRegistered())
    .map((npc) => `${npc.getId()} ${key(...tileOf({ getLocation: () => npc.getSpawnPosition() }))}`);
  return {
    clip, objects: objects.sort(), placed: core.World.getObjects().map(describe).sort(), hidden: core.World.getRemovedObjects().map(describe).sort(),
    npcs: npcs.sort(), definitions: [JSON.stringify(core.CacheDefinitions.getCounts()), ...bundles()],
  };
}

/** What differs between two worlds, as lines (never a deep compare of game objects). */
function changes(was, now) {
  const found = [];
  for (const tile of new Set([...was.clip.keys(), ...now.clip.keys()])) {
    const a = was.clip.get(tile) ?? 0, b = now.clip.get(tile) ?? 0;
    if (a !== b) found.push(`collision at ${tile}: 0x${a.toString(16)} is now 0x${b.toString(16)}`);
  }
  for (const part of ["objects", "placed", "hidden", "npcs", "definitions"]) {
    const left = new Map();
    for (const row of was[part]) left.set(row, (left.get(row) ?? 0) + 1);
    for (const row of now[part]) {
      if (left.get(row)) left.set(row, left.get(row) - 1);
      else found.push(`${part}: ${row} is new`);
    }
    for (const [row, count] of left) if (count) found.push(`${part}: ${row} is gone`);
  }
  return found;
}
function assertNative(when) {
  const found = changes(native, world());
  assert.ok(found.length === 0, `${when}: ${found.length} differences, first:\n${found.slice(0, 10).join("\n")}`);
}

/** Whether a player on the tile has more than a pocket to stand in. Upstairs the air outside counts as walkable, so nothing is told there. */
function free(x, y, z) { return z !== 0 || walk(x, y, z).size > 6; }
/** The tiles they can walk to within REACH. */
function walk(x, y, z) {
  const tiles = [[x, y]], seen = new Set([`${x},${y}`]);
  for (const [atX, atY] of tiles) {
    if (Math.max(Math.abs(atX - x), Math.abs(atY - y)) >= REACH) continue;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const next = `${atX + dx},${atY + dy}`;
      if (seen.has(next) || !RM.canMove(atX, atY, atX + dx, atY + dy, z, 1, 1, null)) continue;
      seen.add(next);
      tiles.push([atX + dx, atY + dy]);
    }
  }
  return seen;
}
const at = (tile) => tile.split(",").map(Number);
/** Every ground tile near one whose collision differs between two worlds, outside the Realm, whose players leave it at login anyway. */
function near(was, now) {
  const tiles = new Set();
  for (const tile of new Set([...was.clip.keys(), ...now.clip.keys()])) {
    const [x, y, z] = at(tile);
    if (z !== 0 || (was.clip.get(tile) ?? 0) === (now.clip.get(tile) ?? 0) || inRealm(new core.Location(x, y, z))) continue;
    for (let dx = -REACH; dx <= REACH; dx++) for (let dy = -REACH; dy <= REACH; dy++) tiles.add(key(x + dx, y + dy, 0));
  }
  return tiles;
}
/** Which of the tiles one can walk away from, 60 tiles or to a door: told without the event code's own idea of a pocket. */
function waysOut(tiles) {
  const out = new Set();
  const door = (x, y) => core.MapObjects.mapObjects.inArea(x - 1, y - 1, x + 1, y + 1, 0).some((object) => object.getDefinition()?.getActions()?.includes("Open"));
  const leads = (start) => {
    const seen = new Set([start]);
    for (const tile of seen) {
      const [x, y] = at(tile);
      if (seen.size >= 60 || out.has(tile) || door(x, y)) return true;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (RM.canMove(x, y, x + dx, y + dy, 0, 1, 1, null)) seen.add(key(x + dx, y + dy, 0));
    }
    return false;
  };
  for (const tile of tiles) if (leads(tile)) out.add(tile);
  return out;
}
function player(name, tile) {
  const made = new Player(null);
  const sender = new Proxy({}, { get: () => () => sender });
  made.getPacketSender = () => sender;
  made.setUsername(name);
  made.setHitpoints(10);
  made.setAttribute("bot-skip-persistence", true);
  made.setLocation(new core.Location(...tile));
  made.needsPlacement = false;
  made.setRegistered(true);
  return made;
}

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  RM = core.RegionManager;
  RM.init();
  for (const event of KEYS) set(event, false);
  new core.NpcSpawnDefinitionLoader().load();
  // Which squares the events change: those of every object they place or hide, and those they load a map for.
  touched = new Set();
  const region = (object) => RM.regionIdForTile(object.getLocation().getX(), object.getLocation().getY());
  for (const event of KEYS) {
    const ours = new Set(core.World.getObjects()), hidden = new Set(core.World.getRemovedObjects());
    const mapBefore = new Map([...RM.regions.values()].map((square) => [square.getRegionId(), square.clips]));
    set(event, true);
    assert.deepEqual(bundles(), [event], `${event} opens`);
    for (const object of core.World.getObjects()) if (!ours.has(object) && shared(object)) touched.add(region(object));
    for (const object of core.World.getRemovedObjects()) if (!hidden.has(object) && shared(object)) touched.add(region(object));
    for (const square of RM.regions.values()) if (square.isLoaded() && square.clips !== mapBefore.get(square.getRegionId())) touched.add(square.getRegionId());
    set(event, false);
  }
  squares = new Set();
  for (const id of touched) for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) if (RM.getRegionid(id + x * 256 + y)) squares.add(id + x * 256 + y);
  RM.init(); // back to a map nothing has touched
  load();
  native = world();
});
after(() => PM.emitServerShutdown({}));

for (const event of KEYS) {
  test(`${event}: closing it leaves the world as it was, twice in a row`, () => {
    for (const round of ["first", "second"]) {
      set(event, true);
      assert.ok(changes(native, world()).length > 0, "control: the open event changes the world");
      set(event, false);
      assertNative(`after the ${round} time`);
    }
  });

  test(`${event}: its dates open and close it the same way, or leave it closed if it is off`, (t) => {
    const { enabled, windows } = events.find((entry) => entry.key === event), { start, end } = windows.at(-1);
    let now = Date.parse(start);
    t.mock.method(Date, "now", () => now);
    set(event, null);
    assert.equal(bundles().includes(event), enabled, "from its first moment");
    now = Date.parse(end);
    set(event, null);
    set(event, false);
    assertNative("after its last day");
  });

  test(`${event}: open since the server started, before the map around it was loaded`, () => {
    RM.init();
    set(event, true);
    load();
    set(event, false);
    assertNative("after it closes");
  });

  test(`${event}: nobody is left closed in when it opens or closes`, (t) => {
    set(event, true);
    const open = world(), tiles = near(native, open), outOpen = waysOut(tiles);
    set(event, false);
    const outClosed = waysOut(tiles), { BLOCKED_MASK } = RM;
    const newlyBlocked = (was, now) => [...now.clip].filter(([tile, flags]) => (flags & BLOCKED_MASK) && !((was.clip.get(tile) ?? 0) & BLOCKED_MASK))
      .map(([tile]) => at(tile));
    /** Where something would land on somebody, and where the way out closes round them on a tile that stays open. */
    const caught = (was, now, outBefore, outAfter) => new Map([...newlyBlocked(was, now), ...[...outBefore].filter((tile) => !outAfter.has(tile)).map(at)]
      .map((tile) => [key(...tile), tile]));
    const people = [];
    t.mock.method(core.World, "getPlayers", () => people);
    t.after(() => { for (const one of people) { one.setRegistered(false); core.TaskManager.cancelTasks(one); } });
    const stand = (tiles) => {
      const placed = [...tiles].filter(([, tile]) => free(...tile)).map(([from, tile], index) => ({ from, one: player(`evt${people.length + index}`, tile) }));
      people.push(...placed.map(({ one }) => one));
      return placed;
    };
    const closedIn = (placed, outBefore) => placed.filter(({ one, from }) =>
      !free(...tileOf(one)) || (outBefore.has(from) && !waysOut([key(...tileOf(one))]).size)).map(({ one, from }) => `${from}, now at ${key(...tileOf(one))}`);
    const early = stand(caught(native, open, outClosed, outOpen));
    assert.ok(early.length > 0 || !newlyBlocked(native, open).length);
    set(event, true);
    assert.deepEqual(closedIn(early, outClosed), [], "when it opens");
    const late = stand(caught(open, native, outOpen, outClosed));
    set(event, false);
    assert.deepEqual(closedIn(late, outOpen), [], "when it closes");
  });
}

test("closed-in-tiles.json has every tile that a login may find closed in, and what is beside it", (t) => {
  const api = PM.createApi("EventWindowTest"), found = new Set(), wrong = [], tiles = new Set();
  for (const event of KEYS) {
    set(event, true);
    const open = world();
    set(event, false);
    for (const tile of near(native, open)) tiles.add(tile);
  }
  /** Runs `look` with only this event open, or none. */
  const during = (event, look) => {
    if (event) set(event, true);
    try { return look(); } finally { if (event) set(event, false); }
  };
  const states = [null, ...KEYS];
  const room = new Map(states.map((state) => [state, during(state, () => new Map([...tiles].map((tile) =>
    [tile, { free: free(...at(tile)), blocked: (RM.getClipping(...at(tile), null) & RM.BLOCKED_MASK) !== 0 }])))]));
  for (const was of states) for (const now of states) {
    const closed = [...tiles].filter((tile) => room.get(was).get(tile).free && !room.get(was).get(tile).blocked && !room.get(now).get(tile).free);
    if (!closed.length) continue;
    const reach = during(was, () => new Map(closed.map((tile) => [tile, walk(...at(tile))])));
    during(now, () => {
      for (const tile of closed) {
        const [toX, toY] = [...reach.get(tile)].map(at).find(([x, y]) => !RM.blocked(new core.Location(x, y, 0), null) && free(x, y, 0));
        found.add([...at(tile).slice(0, 2), toX, toY].join());
        const one = player("evtlogin", at(tile));
        t.after(() => { one.setRegistered(false); core.TaskManager.cancelTasks(one); });
        freeAtLogin(api, { player: one });
        const [x, y, z] = tileOf(one);
        if (!free(x, y, z) || !reach.get(tile).has(`${x},${y}`)) wrong.push(`${was} to ${now}: ${tile} to ${key(x, y, z)}`);
      }
    });
  }
  const rows = [...found].map(at).sort((p, q) => p[0] - q[0] || p[1] - q[1] || p[2] - q[2] || p[3] - q[3]);
  assert.equal(JSON.stringify(closedInTiles), JSON.stringify(rows), "the file is what the events do now");
  assert.deepEqual(wrong, []);
});

for (const first of KEYS) for (const second of KEYS) {
  if (first === second) continue;
  test(`${first} gives way to ${second}`, () => {
    set(first, true);
    set(second, true);
    set(first, false);
    set(second, false);
    assertNative("after both");
  });
}

// Last: the ticks these run move the rest of the world on too.
for (const event of KEYS) {
  test(`${event}: an event whose place is taken opens once it is clear`, () => {
    const ours = new Set(core.World.getObjects());
    set(event, true);
    const spot = core.World.getObjects().find((object) => !ours.has(object) && shared(object) && object.getType() === 10)?.getLocation().clone();
    set(event, false);
    assert.ok(spot, "control: the event places something");
    const other = new core.GameObject(OTHER_OBJECT, spot, 10, 0, null);
    core.ObjectManager.register(other, true);
    set(event, true);
    core.ObjectManager.deregister(other, true);
    for (let tick = 0; tick < 12; tick++) core.TaskManager.process();
    assert.ok(bundles().includes(event), "it opens without anyone's help");
    set(event, false);
    for (let tick = 0; tick < 12; tick++) core.TaskManager.process();
    assert.ok(!bundles().includes(event));
  });
}

for (const first of KEYS) for (const second of KEYS) {
  if (first === second) continue;
  test(`${second}, opened while ${first} still stands, is whole once that has gone`, (t) => {
    t.after(() => { set(first, false); set(second, false); });
    const was = world().clip;
    set(second, true);
    const alone = world().clip;
    set(second, false);
    set(first, true);
    set(second, true);
    set(first, false);
    for (let tick = 0; tick < 12; tick++) core.TaskManager.process();
    const now = world().clip;
    const missing = [...alone].filter(([tile, flags]) => flags !== (was.get(tile) ?? 0) && flags !== (now.get(tile) ?? 0));
    assert.deepEqual(missing.map(([tile]) => tile).slice(0, 10), []);
  });
}
