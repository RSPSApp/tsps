// Run after `yarn build`: node --test tests/tempoross-lightning-sites.test.cjs
// #7131: live lightning strikes one tile of each of eight recorded groups, three on the north island,
// three on the south island and one on each ship, wherever the players stand (rev 241-243 recordings,
// e.g. 242/920202 tick 213). The north island used to get a strike only by chance.
const assert = require("node:assert/strict");
const { before, test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const Shared = require("../plugins/minigames/tempoross/Shared.Tempoross");
const { Cove } = require("../plugins/minigames/tempoross/Cove.Tempoross");
const { Attacks } = require("../plugins/minigames/tempoross/Attacks.Tempoross");

// Every lightning-shadow (41006) tile in the recordings, by the group it never shares a lightning with.
const RECORDED = {
  north: [
    ["3044,2862", "3044,2863"],
    ["3036,2869", "3037,2869", "3038,2869", "3046,2872", "3046,2873", "3049,2866", "3049,2867"],
    ["3042,2865", "3042,2866", "3042,2867", "3043,2865", "3044,2865", "3044,2868", "3045,2865", "3045,2866", "3045,2867", "3045,2868"],
  ],
  south: [
    ["3049,2835"],
    ["3035,2833", "3036,2833", "3037,2833", "3044,2826", "3044,2827", "3047,2830"],
    ["3041,2831", "3041,2832", "3042,2831", "3042,2834", "3043,2831", "3043,2834", "3044,2831", "3044,2832", "3044,2833"],
  ],
  west: [["3034,2847", "3034,2848", "3034,2849", "3034,2850", "3035,2847", "3035,2850", "3036,2847", "3036,2850"]],
  east: [["3057,2847", "3057,2850", "3058,2847", "3058,2850", "3059,2847", "3059,2848", "3059,2849", "3059,2850"]],
};

let cove = null;

before(async () => {
  await CachePipeline.initialize();
  Shared.bind({ core: PluginManager.getCoreApi() });
  cove = new Cove();
});

/** A solo player standing on a template tile (only its location is read). */
function soloAt(x, y) {
  const location = cove.tile([x, y, 0]);
  return { getLocation: () => location };
}

test("every lightning strikes one tile of each recorded group, wherever the player stands", () => {
  for (const [x, y] of [[3049, 2834], [3037, 2850], [3057, 2849], [3045, 2870]]) {
    const attacks = new Attacks({ cove, players: [soloAt(x, y)], ticks: 0 });
    for (let run = 0; run < 50; run++) {
      const tiles = attacks.strikeTiles().map(String);
      assert.equal(tiles.length, 8, `player at ${x},${y}: ${tiles.join(" ")}`);
      for (const [area, groups] of Object.entries(RECORDED)) {
        for (const group of groups) {
          assert.equal(tiles.filter((tile) => group.includes(tile)).length, 1, `${area} group ${group[0]}: ${tiles.join(" ")}`);
        }
      }
    }
  }
});

test("a strike lights its walkway site, but a spread still needs a 2x2 of floor", (t) => {
  const attacks = new Attacks({ cove, players: [], ticks: 0 });
  t.mock.method(cove, "spawnNpc", () => ({ performGraphic() {} }));
  t.mock.method(cove, "placeLoc", () => ({}));
  t.mock.method(cove, "areaSound", () => {});

  attacks.ignite([3049, 2835]);
  assert.equal(attacks.fires.size, 0, "the 1-wide walkway is no spread target");

  attacks.ignite([3049, 2835], { strike: true });
  attacks.ignite([3044, 2862], { strike: true });
  assert.deepEqual([...attacks.fires.keys()].sort(), ["3044,2862", "3049,2835"]);

  // A recorded site already burning is not lit twice, and its group is skipped.
  attacks.ignite([3049, 2835], { strike: true });
  assert.equal(attacks.fires.size, 2);
  assert.ok(!attacks.strikeTiles().map(String).includes("3049,2835"));
});
