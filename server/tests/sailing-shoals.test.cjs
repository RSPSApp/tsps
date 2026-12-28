// Run after `yarn build`: node --test tests/sailing-shoals.test.cjs
// The shoals of deep sea trawling: their routes against the recorded positions, and what a shoal
// does at its stops. rsprox recordings are of rev 235 to 238 (docs/deep-sea-trawling.md).
const assert = require("node:assert/strict");
const { before, test } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
before(() => CachePipeline.initialize());

const { PluginManager } = require("../dist/plugins/PluginManager");
const { BoatManager } = require("../dist/game/content/sailing/BoatManager");
const { WorldEntitySync } = require("../dist/game/content/sailing/WorldEntitySync");
const { Location } = require("../dist/game/model/Location");
const { World } = require("../dist/game/World");
const routes = require("../plugins/skills/sailing/trawling/Routes.Trawling");
const shoals = require("../plugins/skills/sailing/trawling/Shoals.Trawling");
const trawling = require("../plugins/skills/sailing/Trawling.Sailing");
const { species } = require("../plugins/skills/sailing/data/shoals.json");

const routeOf = (name) => routes.all().find((route) => route.name === name);
const inTiles = ({ x, z, angle }) => [x / 128, z / 128, angle];

test("a shoal is where the recordings have it on that tick of its lap", () => {
  // [route, lap, [tick of the lap, x, z, heading]...], by the map clock of the recordings the data
  // names: 1004 and 1006 (Sunset Bay), 948 and 3467, 1016, 1007, 985 and 4290, 966, 948 and 1007, 960.
  const recorded = [
    ["Sunset Bay", 1243, [0, 1497.5, 2921.5, 1024], [10, 1497.5, 2931.5, 1024], [173, 1508, 2948.25, 1664],
      [189, 1523.5, 2922.25, 1664], [376, 1578.75, 2927.25, 0], [912, 1508.25, 2895.5, 256]],
    ["Great Sound", 1227, [300, 1616.5, 3379.5, 768], [900, 1586.5, 3364, 1024]],
    ["Turtle Belt", 1402, [570, 2964, 2525, 1280], [1290, 3017.5, 2512.5, 0]],
    ["Misty Sea", 1677, [199, 1507.25, 2776, 1792], [500, 1599.25, 2723, 1920]],
    ["Deepfin Point", 1600, [12, 1872.5, 2794.75, 1024], [790, 1890.25, 2779.75, 640], [1030, 1892.5, 2841.5, 640]],
    ["Southern Expanse", 1305, [40, 1939.75, 2393, 128], [420, 2054, 2321.5, 1280], [1130, 1931.5, 2452.75, 1024]],
    ["Buccaneers' Haven", 1324, [14, 2005.5, 3639.25, 768], [600, 2214, 3759.5, 1536], [935, 2216.25, 3622, 640],
      [1060, 2162.75, 3604.5, 512]],
    ["Brittle Isle", 846, [8, 1942.75, 4037.5, 1536], [120, 1970.5, 3983.5, 512], [592, 1917, 4095.25, 1152],
      [805, 1932.25, 4037.5, 1536]],
  ];
  for (const [name, lap, ...positions] of recorded) {
    const route = routeOf(name);
    assert.equal(route.lap, lap, name);
    for (const [tick, ...at] of positions) {
      assert.deepEqual(inTiles(route.at(tick)), at, `${name} ${tick}`);
      assert.deepEqual(route.at(tick + 400 * lap), route.at(tick), "the same on every lap");
    }
  }
});

test("a shoal has the headings it was recorded with, and turns by a sixteenth a tick at most", () => {
  // Ticks on which the way it swims alone gives another heading, from the recordings the data names.
  const recorded = [["Sunset Bay", [16, 1152], [379, 256]], ["Misty Sea", [526, 512]], ["Southern Expanse", [856, 512]],
    ["Buccaneers' Haven", [920, 384], [922, 512]], ["Brittle Isle", [198, 896]]];
  for (const [name, ...headings] of recorded) {
    for (const [tick, heading] of headings) assert.equal(routeOf(name).at(tick).angle, heading, `${name} ${tick}`);
  }
  const { routes: data } = require("../plugins/skills/sailing/data/shoal-routes.json");
  let ticks = 0;
  for (const { name, lap, headings = [] } of data) {
    headings.forEach(([from, heading], i) => {
      for (let tick = from; heading !== null && tick < (headings[i + 1]?.[0] ?? lap); tick++, ticks++) {
        assert.equal(routeOf(name).at(tick).angle, heading, `${name} ${tick}`);
      }
    });
  }
  assert.equal(ticks, 3779);
  for (const route of routes.all()) {
    for (let tick = 0; tick < route.lap; tick++) {
      const turn = Math.abs(route.at(tick + 1).angle - route.at(tick).angle);
      assert.ok(Math.min(turn, 2048 - turn) <= 128, `${route.name} turns by ${turn} at ${tick}`);
    }
  }
});

test("a shoal stands its species' ticks at every stop and is on its way before and after", () => {
  // OSRS Wiki, each shoal's page: 90, 72, 60, 48, 42 and 30 seconds.
  const stopTicks = { giant_krill: 150, haddock: 120, yellowfin: 100, halibut: 80, bluefin: 70, marlin: 50 };
  const stops = {};
  for (const route of routes.all()) {
    stops[route.name] = route.stops.length;
    route.stops.forEach((arrival, stop) => {
      const at = route.at(arrival);
      const ticks = stopTicks[route.species];
      for (let elapsed = 0; elapsed <= ticks; elapsed++) {
        assert.deepEqual(route.at(arrival + elapsed), { ...at, stop, elapsed }, `${route.name} stop ${stop}`);
      }
      for (const moving of [route.at(arrival - 1), route.at(arrival + ticks + 1)]) {
        assert.equal(moving.stop, -1);
        assert.notDeepEqual([moving.x, moving.z], [at.x, at.z], `${route.name} stop ${stop}`);
      }
    });
    for (let tick = 0; tick < route.lap; tick++) {
      const [from, to] = [route.at(tick), route.at(tick + 1)];
      assert.ok(Math.hypot(to.x - from.x, to.z - from.z) <= 4 * 128, `${route.name} jumps at ${tick}`);
    }
  }
  assert.deepEqual(stops, {
    "Great Sound": 7, "The Simian Sea": 7, "Sunset Bay": 7, "Turtle Belt": 8, "Anglerfish's Light": 8, "Misty Sea": 10,
    "Sea of Shells": 10, "The Crown Jewel": 8, "Deepfin Point": 11, "Sea of Souls": 12, "Port Roberts": 9,
    "Southern Expanse": 10, "Buccaneers' Haven": 12, "Rainbow Reef": 10, "Brittle Isle": 9, "Weissmere": 8,
  });
});

/** Runs `run` with the shoals out at sea, a player's tile to hear them from and Math.random as given. */
function atSea(run, { random = () => 0.5 } = {}) {
  const real = {
    random: Math.random, active: World.isLocationActive, players: World.getPlayers, clock: World.processCycle,
  };
  const heard = [];
  const listener = {
    location: new Location(0, 0, 0),
    getLocation: () => listener.location,
    getArea: () => null,
    getPacketSender: () => ({ sendAreaSound: (...sound) => heard.push(sound) }),
  };
  Math.random = random;
  World.isLocationActive = () => true;
  World.getPlayers = () => [listener];
  World.processCycle = 0;
  trawling.register({ ...PluginManager.createApi("Sailing"), onServerStartup() {} });
  shoals.spawnAll();
  /** Runs a clock tick as the world does. */
  const tickAt = (clock) => {
    World.processCycle = clock;
    BoatManager.tick();
  };
  try {
    run({ tickAt, heard, listener });
  } finally {
    shoals.despawnAll();
    Math.random = real.random;
    World.isLocationActive = real.active;
    World.getPlayers = real.players;
    World.processCycle = real.clock;
  }
}

/** What an NPC plays, shows and wears from here on, as [tick, what]. */
function watch(npc, log, name) {
  npc.performAnimation = (animation) => log.push([World.processCycle, `${name} seq ${animation.getId()}`]);
  npc.setTypeCustomisation = (look) => log.push([World.processCycle, `${name} model ${look?.models?.join() ?? "own"}`]);
}

const shoalOn = (name) => shoals.all().find((shoal) => shoal.route.name === name);

test("a shoal follows the clock: a late start or skipped ticks leave it where it would have been", () => {
  atSea(({ tickAt }) => {
    assert.equal(shoals.all().length, 16);
    tickAt(1243 * 460 + 189);
    const { boat, fish, ripples } = shoalOn("Sunset Bay");
    assert.deepEqual([boat.fineX / 128, boat.fineY / 128, boat.angle], [1523.5, 2922.25, 1664]);
    tickAt(1243 * 460 + 912);
    assert.deepEqual([boat.fineX / 128, boat.fineY / 128, boat.angle], [1508.25, 2895.5, 256]);
    assert.equal(boat.static, true);
    assert.deepEqual([fish.length, ripples.getId()], [10, 15382]);
    assert.equal(BoatManager.getSpec(boat).locs[0].id, 59734, "the giant krill's clickbox");
  });
});

test("a marlin shoal dives on the tick after it stops and is back at moderate depth halfway", () => {
  // rsprox 960: Brittle Isle's shoal stops at tick 755, its depth sent at 756 and 781.
  const log = [];
  atSea(({ tickAt, heard, listener }) => {
    const shoal = shoalOn("Brittle Isle");
    const arrival = 846 + 801;
    tickAt(arrival);
    watch(shoal.ripples, log, "ripples");
    watch(shoal.fish[0].npc, log, "fish");
    listener.location = new Location(1932, 4030, 0);
    assert.equal(shoal.depth, 2, "moderate on the way");
    for (let elapsed = 1; elapsed <= 50; elapsed++) tickAt(arrival + elapsed);
    assert.deepEqual(log.map(([tick, what]) => [tick - arrival, what]), [
      [1, "ripples seq 13432"], [1, "fish seq 13435"], [26, "ripples seq 13431"], [26, "fish seq 13434"],
    ]);
    assert.deepEqual(heard, Array(2).fill([2163, 1932, 4037, 0, 1, 0, 10, 10]), "at the shoal's tile, twice");
  });
  // The other depth of the two.
  atSea(({ tickAt }) => {
    tickAt(846 + 802);
    assert.equal(shoalOn("Brittle Isle").depth, 1);
    tickAt(846 + 827);
    assert.equal(shoalOn("Brittle Isle").depth, 2);
  }, { random: () => 0.49 });
});

test("krill stay shallow, and the bar over the ripples empties over the stop", () => {
  const log = [];
  atSea(({ tickAt }) => {
    const shoal = shoalOn("Sunset Bay");
    watch(shoal.ripples, log, "ripples");
    const fills = new Map();
    shoal.ripples.showHeadbar = (id, { fill }) => fills.set(World.processCycle - 1262, [id, fill]);
    shoal.ripples.removeHeadbar = (id) => fills.set(World.processCycle - 1262, [id, "gone"]);
    // Arrives at stop 2 on tick 21 of the lap (1264).
    for (let tick = 1262; tick <= 1264 + 154; tick++) tickAt(tick);
    assert.deepEqual(log, [], "no depth is ever sent");
    // rsprox: ceil(89 * (150 - ticks stood) / 150), every other tick.
    assert.deepEqual([0, 2, 4, 76, 150, 152, 154].map((tick) => fills.get(tick)),
      [[73, "gone"], [73, "gone"], [73, 88], [73, 46], [73, 2], [73, 0], [73, "gone"]], "none yet on the tick it arrives");
    assert.equal(fills.get(3), undefined);
    // A lap later it arrives on the other of the two ticks, and the first is full.
    const later = 1264 + 1243;
    for (let tick = later - 1; tick <= later + 1; tick++) tickAt(tick);
    assert.deepEqual(fills.get(later + 1 - 1262), [73, 89]);
  });
});

test("a shoal turns mixed as it leaves a stop, for the next two, and a late viewer sees it so", () => {
  const log = [];
  let roll = 0.09;
  atSea(({ tickAt }) => {
    const shoal = shoalOn("Sunset Bay");
    const { boat } = shoal;
    const locSentTo = () => {
      const viewer = { getLocation: () => new Location(boat.tileX, boat.tileY, 0), getArea: () => null, getIndex: () => 1 };
      return WorldEntitySync.flush(viewer).filter((packet) => packet[0] === 134).map((packet) => packet.readUInt16BE(2));
    };
    watch(shoal.fish[3].npc, log, "fish");
    const lap = 1243 * 2;
    for (let tick = lap + 21; tick < lap + 171; tick++) tickAt(tick);
    assert.equal(shoal.mixed, undefined);
    tickAt(lap + 171);
    roll = 0.5;
    assert.equal(shoal.mixed, "shimmering");
    assert.deepEqual(log.splice(0), [[lap + 171, "fish model 58743,58742"], [lap + 171, "fish seq 13433"]]);
    tickAt(lap + 172);
    assert.equal(BoatManager.getSpec(boat).locs[0].id, 59740, "the loc on the next two-tick turn");
    assert.deepEqual(locSentTo(), [59740], "who comes later has the mixed shoal's loc");
    for (let tick = lap + 173; tick < lap + 538; tick++) tickAt(tick);
    assert.equal(shoal.mixed, "shimmering", "through stops 3 and 4");
    tickAt(lap + 538);
    assert.equal(shoal.mixed, undefined);
    assert.deepEqual(log.splice(0), [[lap + 538, "fish model own"], [lap + 538, "fish seq 13433"]]);
    tickAt(lap + 539);
    tickAt(lap + 540);
    assert.deepEqual(locSentTo(), [59734]);
  }, { random: () => roll });
});

test("a swap on the ripples' own turn waits for the next with its loc", () => {
  // rsprox 1004 ticks 781 and 783, 907 ticks 2774 and 2776.
  atSea(({ tickAt }) => {
    const shoal = shoalOn("Sunset Bay");
    const loc = () => BoatManager.getSpec(shoal.boat).locs[0].id;
    const swap = 1243 + 171;
    for (let tick = swap - 2; tick <= swap + 1; tick++) tickAt(tick);
    assert.deepEqual([shoal.mixed, loc()], ["shimmering", 59734]);
    tickAt(swap + 2);
    assert.equal(loc(), 59740);
  }, { random: () => 0.09 });
});

test("a swap nobody sees changes the shoal and leaves no sequence for the first to come", () => {
  const log = [];
  atSea(({ tickAt }) => {
    World.isLocationActive = () => false;
    const shoal = shoalOn("The Crown Jewel");
    watch(shoal.ripples, log, "ripples");
    watch(shoal.fish[3].npc, log, "fish");
    // Its third stop, ticks 181 to 281 of the lap, and the two after it (318 and 476).
    const lap = 1193;
    for (let tick = lap + 181; tick <= lap + 284; tick++) tickAt(tick);
    assert.equal(shoal.mixed, "glistening");
    assert.equal(BoatManager.getSpec(shoal.boat).locs[0].id, 59741);
    for (let tick = lap + 285; tick <= lap + 578; tick++) tickAt(tick);
    assert.equal(shoal.mixed, undefined);
    assert.equal(BoatManager.getSpec(shoal.boat).locs[0].id, 59736);
    assert.deepEqual(log, [[lap + 281, "fish model 58743,58741"], [lap + 576, "fish model own"]]);
  }, { random: () => 0.09 });
});

test("one departure in ten turns a shoal mixed", () => {
  // OSRS Wiki, Deep sea trawling 15435465.
  for (const [roll, kind] of [[0.0999, "glistening"], [0.1, undefined]]) {
    atSea(({ tickAt }) => {
      for (let tick = 181; tick <= 281; tick++) tickAt(tick);
      assert.equal(shoalOn("The Crown Jewel").mixed, kind);
    }, { random: () => roll });
  }
});

test("each species turns into the mixed shoal the Wiki names", () => {
  assert.deepEqual(Object.fromEntries(Object.entries(species).map(([key, { mixed }]) => [key, mixed])), {
    giant_krill: "shimmering", haddock: "shimmering", yellowfin: "glistening", halibut: "glistening",
    bluefin: "vibrant", marlin: "vibrant",
  });
});

test("the fish keep to the shoal, the first in its middle, each at its own pace", () => {
  let seed = 7;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const TICKS = 6000;
  atSea(({ tickAt }) => {
    const { boat, fish } = shoalOn("Misty Sea");
    const tileOf = ({ npc }) => [npc.getLocation().getX() - boat.deckBaseX, npc.getLocation().getY() - boat.deckBaseY];
    const steps = fish.map(() => []);
    let before = fish.map(tileOf);
    /** Where each rest was, and all the ticks a fish could have set off on. */
    const rests = { corner: 0, edge: 0, inside: 0 };
    let waited = 0;
    for (let tick = 1; tick <= TICKS; tick++) {
      for (const { npc } of fish) npc.getMovementQueue().process();
      tickAt(tick);
      const now = fish.map(tileOf);
      now.forEach(([x, y], i) => {
        const moved = Math.max(Math.abs(x - before[i][0]), Math.abs(y - before[i][1]));
        assert.ok(x >= 1 && x <= 5 && y >= 1 && y <= 5 && moved <= 1, `${x},${y}`);
        if (!moved) return;
        const gap = tick - (steps[i].at(-1) ?? tick);
        assert.notEqual(gap, 1, "a tile takes two ticks");
        if (gap > 2) {
          const atEdge = before[i].filter((one) => one === 1 || one === 5).length;
          rests[["inside", "edge", "corner"][atEdge]]++;
          waited += gap - 2;
        }
        steps[i].push(tick);
      });
      before = now;
    }
    assert.deepEqual([before[0], steps[0]], [[3, 3], []]);
    // rsprox, 7,686 rests: 30, 49 and 21% of them in a corner, at an edge and inside, and over one tick in eight.
    const count = rests.corner + rests.edge + rests.inside;
    const share = Object.values(rests).map((one) => one / count);
    [0.3, 0.49, 0.21].forEach((recorded, i) => assert.ok(Math.abs(share[i] - recorded) < 0.05, `${Object.keys(rests)[i]} ${share[i]}`));
    assert.ok(Math.abs(count / waited - 0.125) < 0.015, `sets off ${count / waited} of the time`);
    // They do not step together: about half of all steps fall on either of the two ticks.
    const odd = steps.flat().filter((tick) => tick % 2).length / steps.flat().length;
    assert.ok(odd > 0.45 && odd < 0.55, `${odd} on odd ticks`);
  }, { random });
});
