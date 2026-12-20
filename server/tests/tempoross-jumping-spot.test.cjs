// Run after `yarn build`: node --test tests/tempoross-jumping-spot.test.cjs
// #7131: the spot with jumping fish keeps to Tempoross' surfacings, as rev 241-243 recordings show it
// (e.g. 242/920202: surfaced t107, spots at t117, t192, t268, t342): the first 5-17 ticks after it
// first surfaces, then one every 70-80 ticks, each for 40-45 ticks, gone 1-4 ticks after it
// submerges. The timer keeps running while it is under and skips what falls due then (920202: spot
// t1261, submerged t1264, surfaced t1352, next spot t1405). Ours came 30-60 ticks after the fight
// began (in the intro), then every 74-104 ticks whatever the boss did.
const assert = require("node:assert/strict");
const { before, test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const Shared = require("../plugins/minigames/tempoross/Shared.Tempoross");
const { Spots } = require("../plugins/minigames/tempoross/Spots.Tempoross");

const SPECIAL = Shared.NPC.SPOT_SPECIAL;

before(async () => {
  await CachePipeline.initialize();
  Shared.bind({ core: PluginManager.getCoreApi() });
});

/** A fight's ticks and phases around a real Spots, logging when the jumping spot comes and goes. */
function simulate({ surfaceAt, submergeAt, resurfaceAt, until }) {
  const log = [];
  const fight = { ticks: 0, phase: "intro" };
  fight.cove = {
    spawnNpc: (id, site) => {
      const npc = { id, site, getLocation: () => site, moveTo() {}, setNpcTransformationId() {}, getContentId: () => id };
      if (id === SPECIAL) log.push({ at: fight.ticks, gone: null });
      return npc;
    },
    removeNpc: (npc) => {
      if (npc?.id === SPECIAL) log.at(-1).gone = fight.ticks;
    },
    mapGraphic() {},
    tile: (tile) => tile,
  };
  const spots = new Spots(fight);
  spots.setUp();
  for (fight.ticks = 1; fight.ticks <= until; fight.ticks++) {
    if (fight.ticks === surfaceAt || fight.ticks === resurfaceAt) {
      fight.phase = "surfaced";
      spots.onSurface();
    }
    if (fight.ticks === submergeAt) {
      fight.phase = "submerged";
      spots.onSubmerge();
    }
    spots.tick();
  }
  return log;
}

test("the first jumping spot comes 5-17 ticks after Tempoross surfaces, then every 70-80 ticks", () => {
  for (let run = 0; run < 100; run++) {
    const log = simulate({ surfaceAt: 59, until: 400 });
    assert.ok(log.length >= 4, JSON.stringify(log));
    assert.ok(log[0].at >= 59 + 5 && log[0].at <= 59 + 17, `first at ${log[0].at}`);
    for (let i = 1; i < log.length; i++) {
      const gap = log[i].at - log[i - 1].at;
      assert.ok(gap >= 70 && gap <= 80, `gap ${gap}`);
    }
    for (const spot of log.filter((entry) => entry.gone !== null)) {
      const life = spot.gone - spot.at;
      assert.ok(life >= 40 && life <= 45, `life ${life}`);
    }
  }
});

test("the jumping spot goes 1-4 ticks after Tempoross submerges and none comes while it is under", () => {
  for (let run = 0; run < 100; run++) {
    // 59 + 5..17 = 64..76: still up at 100, so the submerge cuts it short.
    const log = simulate({ surfaceAt: 59, submergeAt: 100, resurfaceAt: 300, until: 400 });
    assert.ok(log[0].gone >= 101 && log[0].gone <= 104, JSON.stringify(log));
    assert.equal(log.filter((spot) => spot.at > 100 && spot.at < 300).length, 0, JSON.stringify(log));
  }
});

test("after a resurfacing the next spot comes when its running timer next falls due, not 5-17 ticks later", (t) => {
  // Every range at its lowest: the first spot at 59 + 5 = 64, then due at 134, 204, 274 (all under)
  // and 344, the first due after the resurfacing at 300.
  t.mock.method(Shared, "randomInt", (low) => low);
  const log = simulate({ surfaceAt: 59, submergeAt: 100, resurfaceAt: 300, until: 400 });
  assert.deepEqual(log.map((spot) => spot.at), [64, 344], JSON.stringify(log));
  assert.equal(log[0].gone, 101);
});
