// Run after `yarn build`: node --test tests/fishing-spot-relocation.test.cjs
const assert = require("node:assert/strict");
const path = require("node:path");
const { test } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

// rsprox captures (local 1001517, 1001439, 1001502 ...): Lumbridge Swamp's 0_50_49_saltfish spots.
const SWAMP_TILES = [[3240, 3146], [3240, 3147], [3241, 3148], [3242, 3143], [3242, 3148], [3244, 3150], [3245, 3152], [3246, 3155]];
const SWAMP_SPAWNS = [[3240, 3146], [3240, 3147], [3244, 3150], [3245, 3152], [3246, 3155]];

// Real ownership boundary, separate from the lightweight timing/selection fixtures below.
async function liveWorld(t) {
  const { CachePipeline } = require("../dist/game/cache/CachePipeline");
  const { PluginManager } = require("../dist/plugins/PluginManager");
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  const core = PluginManager.getCoreApi(), Fishing = require("../plugins/skills/Fishing.plugin");
  const Relocation = require("../plugins/skills/fishing/Relocation.Fishing");
  Relocation.reset();
  const actors = [], areas = [], tasks = [], events = [], sounds = [];
  const api = PluginManager.createApi("FishingOccupancyRegression");
  api.getTaskManager = () => ({ submit(task) { tasks.push(task); return core.TaskManager.submit(task); } });
  api.emitCustomEvent = (name, event) => events.push([name, event]);
  t.mock.method(core.Sounds, "playAreaSound", (sound) => sounds.push(sound));
  t.mock.method(Math, "random", () => 0); // ordinary minimum timer and deterministic first candidate
  Relocation.attach(api, { spotTools: () => [Fishing.TOOLS.NET], names: Fishing.FISHING_SPOT_NAMES });
  t.after(() => {
    for (const npc of actors) {
      const area = npc.getPrivateArea();
      if (area) area.leave(npc, false);
      if (npc.isRegistered()) core.World.getNpcs().remove(npc);
    }
    for (const area of areas) area.destroy();
    for (const task of tasks) task.stop();
    core.TaskManager.process();
    Relocation.reset();
  });
  function area() {
    class Copy extends core.PrivateArea { postLeave(mobile) { this.remove(mobile); } }
    const value = new Copy([new core.Boundary(3230, 3260, 3130, 3170, 0)]);
    areas.push(value);
    return value;
  }
  function spot(tile, privateArea, id = core.NpcIdentifiers.FISHING_SPOT_30) {
    const npc = core.NPC.create(id, new core.Location(...tile, 0));
    assert.equal(core.World.getNpcs().add(npc), true);
    npc.setNeedsPlacement(false);
    if (privateArea) privateArea.enter(npc);
    actors.push(npc);
    return npc;
  }
  const ticks = (count) => { for (let i = 0; i < count; i++) { core.World.processCycle++; core.TaskManager.process(); } };
  return { core, Relocation, area, spot, ticks, events, sounds };
}

test("late public registration reserves its tile before timer discovery at ordinary tick251", async (t) => {
  const { core, Relocation, spot, ticks, events, sounds } = await liveWorld(t);
  const old = spot(SWAMP_TILES[0]);
  ticks(250);
  assert.deepEqual([old.getLocation().getX(), old.getLocation().getY()], SWAMP_TILES[0]);
  const late = spot(SWAMP_TILES[1]);
  assert.equal(Relocation.isRelocating(late), false, "registration is later than scan201");
  ticks(1);
  assert.equal(old.getLocation().equals(late.getLocation()), false, "a current public occupant cannot be overlapped");
  assert.deepEqual([old.getLocation().getX(), old.getLocation().getY()], SWAMP_TILES[2]);
  assert.equal(events.length, 1);
  assert.equal(sounds.length, 1);
  assert.equal(sounds[0].soundId, Relocation.MOVE_SOUND);
  assert.deepEqual([sounds[0].x, sounds[0].y], SWAMP_TILES[0]);
  assert.equal(Relocation.isRelocating(late), false, "occupancy does not eagerly enroll a timer");
  ticks(50);
  assert.equal(Relocation.isRelocating(late), true, "normal scan301 still discovers the late spot");
  core.World.getNpcs().remove(late);
  const site = Relocation.SITES.find((value) => value.name === "0_50_49_saltfish");
  assert.ok(Relocation.freeTiles(old, site).some(([x, y]) => x === SWAMP_TILES[1][0] && y === SWAMP_TILES[1][1]),
    "ordinary World removal immediately releases occupancy before the next discovery scan");
  ticks(1);
  assert.equal(Relocation.isRelocating(late), false);
  assert.equal(core.World.getNpcs().add(late), true);
  late.setNeedsPlacement(false);
  ticks(99);
  assert.equal(Relocation.isRelocating(late), true, "ordinary re-registration can enroll again at scan401");
});

test("conditional private copies do not reserve public site tiles or receive public timers", async (t) => {
  const { Relocation, area, spot, ticks } = await liveWorld(t);
  const shared = spot(SWAMP_TILES[0]), copy = area();
  const hidden = SWAMP_TILES.slice(1).map((tile) => spot(tile, copy));
  ticks(251);
  assert.deepEqual([shared.getLocation().getX(), shared.getLocation().getY()], SWAMP_TILES[1]);
  assert.ok(hidden.every((npc, index) => !Relocation.isRelocating(npc)
    && npc.getLocation().getX() === SWAMP_TILES[index + 1][0]
    && npc.getLocation().getY() === SWAMP_TILES[index + 1][1]));
});

test("conditional public-to-private transfer ends eligibility before an ordinary due move", async (t) => {
  const { Relocation, area, spot, ticks, events } = await liveWorld(t);
  const npc = spot(SWAMP_TILES[0]);
  ticks(250);
  assert.equal(Relocation.isRelocating(npc), true);
  area().enter(npc);
  ticks(1);
  assert.deepEqual([npc.getLocation().getX(), npc.getLocation().getY()], SWAMP_TILES[0]);
  assert.equal(events.length, 0);
  assert.equal(Relocation.isRelocating(npc), false, "private spots no longer count as public timed movers");
});

// Public RSProx 1434: 7460/index18172 jumps into occupied other-type tiles at
// cycles22849,23131,23457. Five actors coexist; the source spawn count is correct.
const LANDS_END_IDS = [7459, 7460, 7461];
const LANDS_END_SPAWNS = require("../data/definitions/npc-spawns.json").filter((row) =>
  LANDS_END_IDS.includes(row.id) && row.x >= 1480 && row.x <= 1500 && row.y >= 3425 && row.y <= 3450);

test("natural Land's End five-spot pool permits recorded cross-type overlap on the ordinary timer", async (t) => {
  const { Relocation, spot, ticks, events, sounds } = await liveWorld(t);
  assert.equal(LANDS_END_SPAWNS.length, 5);
  const actors = LANDS_END_SPAWNS.map((row) => spot([row.x, row.y], undefined, row.id));
  const cage = actors.find((npc) => npc.getId() === 7460);
  ticks(250);
  assert.deepEqual([cage.getLocation().getX(), cage.getLocation().getY()], [1493, 3442]);
  ticks(1);
  assert.notDeepEqual([cage.getLocation().getX(), cage.getLocation().getY()], [1493, 3442],
    "the actual scheduled relocation must not starve in the five authored spawns");
  assert.ok(events.some(([name, event]) => name === "fishing:spot-moved" && event.npc === cage));
  assert.ok(sounds.some((sound) => sound.x === 1493 && sound.y === 3442));
  assert.equal(actors.length, 5, "no spawn is removed to create a vacancy");
});

test("Land's End sharing keeps own-tile and same-type occupancy, private and stale guards", async (t) => {
  const { core, Relocation, spot, ticks, area } = await liveWorld(t);
  const cage = spot([1493, 3442], undefined, 7460);
  const first = spot([1485, 3431], undefined, 7460);
  const second = spot([1485, 3433], undefined, 7460);
  ticks(1);
  const site = Relocation.siteFor(7460, 1493, 3442, 0);
  assert.deepEqual(Relocation.freeTiles(cage, site), [], "same type still reserves both alternatives");
  area().enter(first);
  assert.deepEqual(Relocation.freeTiles(cage, site), [[1485, 3431]], "private copy is not a public occupant");
  core.World.getNpcs().remove(second);
  assert.deepEqual(Relocation.freeTiles(cage, site), [[1485, 3431], [1485, 3433]], "removed actor releases occupancy");
  area().enter(cage);
  ticks(1);
  assert.equal(Relocation.isRelocating(cage), false, "the exception does not enroll private movers");
});

test("Land's End only shares with its recorded other types, not an unrelated fishing type", async (t) => {
  const { core, Relocation, spot } = await liveWorld(t);
  const cage = spot([1493, 3442], undefined, 7460);
  spot([1485, 3431], undefined, 7459);
  spot([1485, 3433], undefined, core.NpcIdentifiers.FISHING_SPOT_30);
  const site = Relocation.siteFor(7460, 1493, 3442, 0);
  assert.deepEqual(Relocation.freeTiles(cage, site), [[1485, 3431]]);
});

async function world() {
  const { CachePipeline } = require("../dist/game/cache/CachePipeline");
  const { PluginManager } = require("../dist/plugins/PluginManager");
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  const core = PluginManager.getCoreApi();
  const Fishing = require("../plugins/skills/Fishing.plugin");
  const Relocation = require("../plugins/skills/fishing/Relocation.Fishing");
  Relocation.reset();

  const npcs = [];
  const tasks = [];
  const events = [];
  const api = new Proxy({
    core,
    getTaskManager: () => ({ submit: (task) => tasks.push(task) }),
    getWorld: () => ({ getNpcs: () => npcs }),
    emitCustomEvent: (name, payload) => events.push([name, payload]),
  }, { get: (target, name) => target[name] ?? (() => {}) });
  Fishing.register(api);
  const relocation = tasks.find((task) => task.constructor.name !== "FishingTask" && !task.constructor.name.includes("Minnow") &&
    String(task.execute).includes("processSpots"));

  function spot(id, x, y, z = 0, extra = {}) {
    let at = new core.Location(x, y, z);
    const npc = {
      getId: () => id,
      getIndex: () => npcs.length + 1,
      getDefinition: () => core.NpcDefinition.forId(id),
      getLocation: () => at,
      getPrivateArea: () => null,
      isRegistered: () => true,
      moveTo: () => { throw new Error("a spot moves by telejump, not a plain move"); },
      telejump: (to) => { at = to; },
      ...extra,
    };
    npcs.push(npc);
    return npc;
  }
  const sounds = [];
  const playAreaSound = core.Sounds.playAreaSound;
  core.Sounds.playAreaSound = (options) => sounds.push(options);
  const restore = () => { core.Sounds.playAreaSound = playAreaSound; };
  const ticks = (count) => { for (let i = 0; i < count; i++) relocation.execute(); };
  return { core, Fishing, Relocation, spot, ticks, sounds, events, restore };
}

test("fishing spot sites come from the captures: Lumbridge Swamp is 8 tiles shared by 5 spots", () => {
  const Relocation = require("../plugins/skills/fishing/Relocation.Fishing");
  const swamp = Relocation.SITES.find((site) => site.name === "0_50_49_saltfish");
  assert.deepEqual(swamp.tiles, SWAMP_TILES);
  assert.equal(swamp.spots, 5);
  assert.equal(swamp.plane, 0);
  for (const site of Relocation.SITES) {
    // A recorded jump, a spot found on another tile, or more tiles than there ever were spots; else it stands still.
    const moves = site.jumps > 0 || site.moved > 0 || (site.jumps === 0 && site.tiles.length > site.spots);
    assert.notEqual(moves, site.still === true, `${site.name}: recorded moving, or recorded standing`);
    if (site.still) assert.ok(site.watched > 530 && site.tiles.length === site.spots, `${site.name}: watched past the longest timer`);
    const keys = site.tiles.map(([x, y]) => `${x},${y}`);
    assert.equal(new Set(keys).size, keys.length, `${site.name}: no duplicate tiles`);
  }
});

const SPAWNS = require("../data/definitions/npc-spawns.json");

// The number of spots each place shows live, with the type the cache names after its map square. The first group stood
// as mainland types at every tile the Wiki pins; the rest were short of spots (docs/npc-spawns.md, "Fishing spots").
const RECORDED_SPOTS = {
  12774: 2, 12775: 3, 12776: 2, 12777: 3, 12778: 2, 14036: 2, 14037: 1, 14038: 2, 14039: 2, 14040: 2, 14041: 2, 14521: 1, 14524: 3,
  14526: 2, 14527: 3, 15067: 1, 15068: 3, 15069: 3, 15070: 3, 15071: 3, 15072: 1, 15073: 2, 15074: 2, 15075: 1, 15076: 2, 15077: 2,
  15078: 2, 15079: 3, 15080: 3, 15082: 1, 15083: 1, 15084: 3, 15085: 1, 15086: 2, 15087: 3,
  14528: 2, 15066: 1, 8525: 4,
  16335: 2, 16336: 2, // Wyrmscraig (issue #10202)
};

test("the places recordings count have their own spot type, and as many spots as live", () => {
  const Relocation = require("../plugins/skills/fishing/Relocation.Fishing");
  for (const [id, count] of Object.entries(RECORDED_SPOTS)) {
    assert.equal(SPAWNS.filter((row) => row.id === Number(id)).length, count, `spots of type ${id}`);
  }
  for (const row of SPAWNS.filter((spawn) => spawn.id === 16335 || spawn.id === 16336)) {
    const site = Relocation.siteFor(row.id, row.x, row.y, row.level);
    assert.ok(site?.id === row.id && !site.still, `Wyrmscraig's ${row.id} at ${row.x},${row.y} is on a site of its own that moves`);
  }
  // No spot of another place's type stands on a tile of a place that has its own.
  for (const site of Relocation.SITES) {
    const own = SPAWNS.filter((row) => row.id === site.id && row.level === site.plane);
    assert.ok(own.length > 0, `${site.name} is spawned`);
    for (const row of SPAWNS) {
      if (row.level !== site.plane || !["Fishing spot", "Rod Fishing spot"].includes(row.name)) continue;
      if (!site.tiles.some(([x, y]) => x === row.x && y === row.y)) continue;
      assert.ok(Relocation.SITES.some((other) => other.id === row.id && other.tiles.some(([x, y]) => x === row.x && y === row.y)),
        `${row.id} at ${row.x},${row.y} is a type recorded there`);
    }
  }
});

test("every spawned spot on a site moves within two timers, except the still sites and the Isle of Souls four", async () => {
  const { core, Fishing, Relocation, spot, ticks, restore } = await world();
  try {
    const rows = SPAWNS.filter((row) => row.id != null
      && Fishing.FISHING_SPOT_NAMES.includes(core.NpcDefinition.forId(row.id)?.getName?.()));
    const spots = rows.map((row) => spot(row.id, row.x, row.y, row.level));
    ticks(1);
    const moved = new Set();
    // 1,660 ticks: two of the longest timers (the anglerfish spots').
    for (let t = 0; t < 1660; t++) {
      ticks(1);
      spots.forEach((npc, n) => { if (npc.getLocation().getX() !== rows[n].x || npc.getLocation().getY() !== rows[n].y) moved.add(n); });
    }
    const stayed = new Map();
    spots.forEach((npc, n) => {
      if (!moved.has(n) && Relocation.isRelocating(npc)) stayed.set(rows[n].id, (stayed.get(rows[n].id) ?? 0) + 1);
    });
    assert.deepEqual(Object.fromEntries(stayed), {
      1499: 1, 1500: 1, // Dorgesh-Kaan South Dungeon
      1536: 4, // Wilderness Resource Area
      3418: 11, // east of Iorwerth Camp
      7469: 3, // Port Piscarilius
      8525: 4, // by the Farming Guild
      10513: 4, // Isle of Souls, the small net spots
      10515: 4, // Isle of Souls, the cage spots: they trade places, but every tile was held at each look
    });
    assert.ok(moved.size > 300, `${moved.size} of ${rows.length} spots move`);
  } finally {
    restore();
  }
});

test("a still site's spots stand for good, and count as sourced: no random stop for a session there", async () => {
  const { Relocation, spot, ticks, sounds, restore } = await world();
  try {
    const rows = SPAWNS.filter((row) => row.id === 3418 && Relocation.siteFor(3418, row.x, row.y, row.level)?.still);
    assert.equal(rows.length, 11, "east of Iorwerth Camp (rsprox 1441 ticks 17082-18340)");
    const spots = rows.map((row) => spot(3418, row.x, row.y));
    ticks(1);
    // A spawn missing from its tile leaves a free one: they still don't move.
    spots.pop();
    Relocation.advanceTime({ ms: 100000 * 600, handledBy: [] });
    ticks(3000);
    assert.equal(sounds.length, 0);
    spots.forEach((npc, n) => {
      assert.ok(Relocation.isRelocating(npc));
      assert.deepEqual([npc.getLocation().getX(), npc.getLocation().getY()], [rows[n].x, rows[n].y]);
    });
  } finally {
    restore();
  }
});

test("types recorded landing on each other's tiles do so here; their own type keeps its tile, but for one place", async () => {
  const { Relocation, spot, restore } = await world();
  try {
    const free = (id, others) => {
      const site = Relocation.SITES.find((value) => value.id === id);
      const mover = spot(id, ...site.tiles[0]);
      const fakes = others.map(([other, n]) => spot(other, ...site.tiles[n]));
      const tiles = Relocation.freeTiles(mover, site);
      for (const npc of [mover, ...fakes]) npc.isRegistered = () => false;
      return site.tiles.map((_, n) => n).filter((n) => tiles.includes(site.tiles[n]));
    };
    // The Prifddinas coast's four tiles hold two spots of each type: 9173 lands on 9171's (rsprox 1437 tick 17610).
    assert.deepEqual(free(9173, [[9171, 1], [9173, 2]]), [1, 3]);
    assert.deepEqual(free(9171, [[9173, 1], [9171, 2]]), [1, 3]);
    assert.ok(free(5820, [[5821, 1]]).includes(1), "Jatizso");
    assert.ok(free(9172, [[9174, 1]]).includes(1), "Gwenith");
    assert.ok(!free(9172, [[9172, 1]]).includes(1));
    // Six spots of one type share tiles (rsprox 1440 tick 460), but a jump goes somewhere else.
    assert.deepEqual(free(3419, [[3419, 1], [3419, 2]]), [1, 2, 3, 4, 5, 6]);
    // Catherby's three types share a shore and keep off each other's tiles.
    assert.ok(!free(1519, [[1520, 1]]).includes(1));
  } finally {
    restore();
  }
});

test("spots move on the Wiki's timers; stationary and minnow spots never do", async () => {
  const { Fishing, Relocation, restore } = await world();
  restore();
  const { TOOLS } = Fishing;
  assert.deepEqual(Relocation.moveTicksFor([TOOLS.NET, TOOLS.FISHING_ROD]), [250, 530]);
  assert.deepEqual(Relocation.moveTicksFor([TOOLS.SACRED_EEL_ROD]), [100, 300]);
  assert.deepEqual(Relocation.moveTicksFor([TOOLS.INFERNAL_EEL_ROD]), [100, 300]);
  assert.deepEqual(Relocation.moveTicksFor([TOOLS.ANGLERFISH_ROD]), [8, 830]);
  assert.equal(Relocation.moveTicksFor([TOOLS.KARAMBWAN_VESSEL]), null, "karambwan spots never move");
  const stationary = Object.values(TOOLS).filter((tool) => tool.stationary);
  assert.ok(stationary.length >= 2, "Civitas big net and karambwan");
  for (const tool of stationary) assert.equal(Relocation.moveTicksFor([tool]), null);
  for (const tool of Object.values(TOOLS).filter((t) => t.spot)) assert.equal(Relocation.moveTicksFor([tool]), null, "minnows move themselves");
  assert.equal(Relocation.moveTicksFor([]), null);
  // Camdozaal's spots aren't on the Wiki's never-move list, and rsprox recording 1444 shows them moving.
  const { NpcDefinition, NpcIdentifiers: N } = require("../dist/plugins/PluginManager").PluginManager.getCoreApi();
  const camdozaal = NpcDefinition.forId(N.FISHING_SPOT_93); // camdozaal_fishingspot_1
  const tools = camdozaal.getActions().map((_, i) => Fishing.getSpotTool(N.FISHING_SPOT_93, camdozaal, i + 1)).filter(Boolean);
  assert.ok(tools.length > 0);
  assert.deepEqual(Relocation.moveTicksFor(tools), [250, 530]);
});

test("Lumbridge Swamp spots jump between the captured tiles: free tiles only, 250-530 ticks apart, a sound where they left", async () => {
  const { core, Relocation, spot, ticks, sounds, events, restore } = await world();
  const { NpcIdentifiers: N } = core;
  try {
    const spots = SWAMP_SPAWNS.map(([x, y]) => spot(N.FISHING_SPOT_30, x, y));
    const elsewhere = spot(N.FISHING_SPOT_30, 2900, 3120);
    ticks(1);
    for (const s of spots) assert.ok(Relocation.isRelocating(s));
    assert.equal(Relocation.isRelocating(elsewhere), false, "a spot on no captured site stays put");

    const tiles = new Set(SWAMP_TILES.map(([x, y]) => `${x},${y}`));
    const last = new Map(spots.map((s) => [s, 1]));
    const gaps = [];
    for (let t = 2; t <= 20000; t++) {
      const before = new Map(spots.map((s) => [s, `${s.getLocation().getX()},${s.getLocation().getY()}`]));
      const heard = sounds.length;
      ticks(1);
      let moved = 0;
      for (const s of spots) {
        const now = `${s.getLocation().getX()},${s.getLocation().getY()}`;
        if (now === before.get(s)) continue;
        moved++;
        assert.ok(tiles.has(now), `${now} is a captured tile`);
        // Two spots moving on one tick may swap into a tile the other just left.
        const stayed = spots.filter((other) => other !== s &&
          `${other.getLocation().getX()},${other.getLocation().getY()}` === before.get(other));
        assert.ok(!stayed.some((other) => before.get(other) === now), "never onto a tile another spot held");
        gaps.push(t - last.get(s));
        last.set(s, t);
      }
      const played = sounds.slice(heard);
      assert.equal(played.length, moved);
      for (const sound of played) {
        assert.equal(sound.soundId, 2601);
        assert.equal(sound.radius, 5);
        assert.ok([...before.values()].includes(`${sound.x},${sound.y}`), "the sound is at the tile left");
      }
      const occupied = spots.map((s) => `${s.getLocation().getX()},${s.getLocation().getY()}`);
      assert.equal(new Set(occupied).size, spots.length, "no two spots share a tile");
    }
    assert.ok(gaps.length > 150, `spots kept moving (${gaps.length} moves)`);
    // The first move comes anywhere up to 530 ticks after boot, every later one 250-530 after the last.
    assert.ok(gaps.every((gap) => gap >= 1 && gap <= 530));
    const later = gaps.filter((gap, i) => i >= spots.length);
    assert.ok(later.every((gap) => gap >= 250 && gap <= 530), `gaps ${Math.min(...later)}-${Math.max(...later)}`);
    assert.equal(elsewhere.getLocation().getX(), 2900);
    assert.ok(events.some(([name]) => name === "fishing:spot-moved"));
  } finally {
    restore();
  }
});

test("Rum Deal's three squid spots move between the seven recorded tiles, 250 to 1,100 ticks apart (1440, 3034)", async () => {
  const { Relocation, spot, ticks, restore } = await world();
  try {
    const rows = SPAWNS.filter((row) => row.id === 635);
    assert.equal(rows.length, 3);
    const site = Relocation.SITES.find((value) => value.id === 635);
    const tiles = site.tiles.map(([x, y]) => `${x},${y}`);
    const spots = rows.map((row) => spot(635, row.x, row.y));
    ticks(1);
    const where = (npc) => `${npc.getLocation().getX()},${npc.getLocation().getY()}`;
    const last = spots.map(() => null), gaps = [], seen = new Set();
    let was = spots.map(where);
    for (let t = 0; t < 60000; t++) {
      ticks(1);
      const now = spots.map(where);
      assert.equal(new Set(now).size, 3, "no two on one tile");
      now.forEach((tile, n) => {
        if (tile === was[n]) return;
        assert.ok(tiles.includes(tile), tile);
        seen.add(tile);
        if (last[n] !== null) gaps.push(t - last[n]);
        last[n] = t;
      });
      was = now;
    }
    assert.equal(seen.size, 7, "every recorded tile is used");
    assert.ok(gaps.length > 150, `${gaps.length} moves`);
    assert.ok(Math.min(...gaps) >= 250 && Math.max(...gaps) <= 1100, `${Math.min(...gaps)}-${Math.max(...gaps)}`);
    assert.ok(Math.max(...gaps) > 1000, "some stay as long as on film, past the usual 530");
  } finally {
    restore();
  }
});

test("a spot with every site tile held waits; another fishing spot on a tile holds it too", async () => {
  const { core, Relocation, spot, ticks, sounds, restore } = await world();
  const { NpcIdentifiers: N } = core;
  try {
    const spots = SWAMP_TILES.slice(0, 7).map(([x, y]) => spot(N.FISHING_SPOT_30, x, y));
    // Another spot type standing on the last free tile (live shares tiles between spot types).
    spot(N.FISHING_SPOT_21, ...SWAMP_TILES[7]);
    ticks(1);
    assert.equal(Relocation.moveSpot(spots[0]), false, "nowhere free");
    assert.deepEqual([spots[0].getLocation().getX(), spots[0].getLocation().getY()], SWAMP_TILES[0]);
    assert.equal(sounds.length, 0);
    ticks(2000);
    assert.equal(sounds.length, 0, "no spot moves while every tile is held");
  } finally {
    restore();
  }
});

test("spots in a private area, and agent advance-time brings moves closer", async () => {
  const { core, Relocation, spot, ticks, restore } = await world();
  const { NpcIdentifiers: N } = core;
  try {
    const instanced = spot(N.FISHING_SPOT_30, 3240, 3146, 0, { getPrivateArea: () => ({}) });
    const open = spot(N.FISHING_SPOT_30, 3240, 3147);
    ticks(1);
    assert.equal(Relocation.isRelocating(instanced), false, "instances keep their own spots");
    assert.ok(Relocation.isRelocating(open));
    const event = { ms: 530 * 600, handledBy: [] };
    Relocation.advanceTime(event);
    assert.deepEqual(event.handledBy, ["Fishing spot movement"]);
    ticks(1);
    assert.notDeepEqual([open.getLocation().getX(), open.getLocation().getY()], [3240, 3147], "moved on the next tick");
  } finally {
    restore();
  }
});

test("spots that join the world a few ticks after boot are picked up at once, not a scan later", async () => {
  const { core, Relocation, spot, ticks, restore } = await world();
  const { NpcIdentifiers: N } = core;
  try {
    ticks(3);
    const late = spot(N.FISHING_SPOT_30, 3240, 3146);
    ticks(1);
    assert.ok(Relocation.isRelocating(late), "spawns load over the first ticks after boot");
  } finally {
    restore();
  }
});
