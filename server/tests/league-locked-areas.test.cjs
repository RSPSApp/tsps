"use strict";
// The ground a league character may not enter yet, as sent for the world map's shading.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");

let Common, Regions;
const AREAS = (ids) => ({ getAttribute: () => ids, getProfile: () => "league" });

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  Common = require("../plugins/modes/leagueareas/Common.LeagueAreaUnlocks");
  Regions = require("../plugins/modes/leagueareas/Regions.LeagueAreaUnlocks");
  const core = PluginManager.getCoreApi();
  Common.init({ core, getPluginConfig: (key, fallback) => fallback, emitCustomEvent() {}, onCustomEvent() {}, persistAttribute() {} });
});

const covers = (rects, x, y) => rects.some(([minX, minY, maxX, maxY]) => x >= minX && x <= maxX && y >= minY && y <= maxY);

test("a Demonic Pacts character: only Varlamore is open at first; unlocking Karamja clears Brimhaven, and Lumbridge, which the league never offers, stays shaded", () => {
  const start = Regions.lockedRects(6, AREAS([21]));
  assert.ok(covers(start, 3222, 3218), "Lumbridge locked");
  assert.ok(covers(start, 2777, 3173), "Brimhaven locked");
  assert.ok(!covers(start, 1647, 3108), "Civitas illa Fortis open");
  const karamja = Regions.lockedRects(6, AREAS([21, 2]));
  assert.ok(!covers(karamja, 2777, 3173), "Brimhaven open");
  assert.ok(covers(karamja, 3222, 3218));
  assert.ok(karamja.length < start.length);
});

test("a square two areas share is shaded to the tile: all of Catherby's wheat field is clear for a Kandarin character", () => {
  const KANDARIN = 4;
  const player = AREAS([21, KANDARIN]);
  const rects = Regions.lockedRects(6, player);
  assert.ok(!covers(rects, 2820, 3472), "the field's last row");
  for (const [squareX, squareY] of [[44, 54], [50, 49], [51, 50], [51, 51]]) {
    assert.ok(Regions.hasTileDetail(6, squareX * 64, squareY * 64));
    for (let x = squareX * 64; x < squareX * 64 + 64; x++) for (let y = squareY * 64; y < squareY * 64 + 64; y++) {
      assert.equal(covers(rects, x, y), !Regions.isOpen(6, player, x, y), `${x},${y}`);
    }
  }
});

test("every map square is shaded as the entry rule has it, and Zanaris and the Abyss, open to everyone, never are", () => {
  for (const unlocks of [[21], [21, 2, 4], Common.league(6).areas]) {
    const player = AREAS(unlocks), rects = Regions.lockedRects(6, player);
    for (const square of Regions.indexFor(6).keys()) {
      const x = (square >> 8) * 64 + 32, y = (square & 0xff) * 64 + 32;
      if (y >= 100 * 64) continue;
      assert.equal(covers(rects, x, y), !Regions.isOpen(6, player, x, y), `${unlocks}: ${x},${y}`);
    }
    for (const [x, y] of [[2400, 4400], [3040, 4839]]) assert.ok(!covers(rects, x, y), `${unlocks}: ${x},${y}`);
  }
});

test("the shading agrees with the entry rule at every rect's centre, surface only, and open ground is never shaded", () => {
  const player = AREAS([1, 2]);
  const rects = Regions.lockedRects(5, player);
  assert.ok(rects.length > 0);
  for (const [minX, minY, maxX, maxY] of rects) {
    assert.ok(minY < 100 * 64, "surface");
    const x = minX + ((maxX - minX + 1) >> 1), y = minY + ((maxY - minY + 1) >> 1);
    assert.equal(Regions.isOpen(5, player, x, y), false, `${x},${y}`);
  }
});
