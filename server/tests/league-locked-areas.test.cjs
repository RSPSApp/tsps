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
