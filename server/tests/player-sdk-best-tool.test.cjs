"use strict";
// queries.bestTool: the best axe or pickaxe the player can use at its level. Of the tools it holds by default; with { among: ids } of
// those tools instead, held or not, as a player reads the wiki's tool table before buying (a level-36 woodcutter buys an adamant axe).
const test = require("node:test");
const assert = require("node:assert/strict");
const { scenario } = require("./helpers/scenario.cjs");

test("bestTool: held tools by default; with among, the best of those ids its levels allow, held or not", async (t) => {
  const bot = await scenario(t, { at: [3222, 3218, 0], skills: { woodcutting: 36, mining: 12 }, inventory: [["Bronze axe", 1]] });
  const { sdk } = bot, me = sdk.client.read.self(), id = (name) => sdk.data.cache.obj(name);
  const axes = ["bronze_axe", "iron_axe", "steel_axe", "black_axe", "mithril_axe", "adamant_axe", "rune_axe"].map(id);
  const picks = ["bronze_pickaxe", "iron_pickaxe", "steel_pickaxe", "black_pickaxe", "mithril_pickaxe"].map(id);
  assert.equal(sdk.client.queries.bestTool(me, "axe"), id("bronze_axe"), "of what it holds: its bronze axe");
  assert.equal(sdk.client.queries.bestTool(me, "pickaxe"), null, "it holds no pickaxe");
  assert.equal(sdk.client.queries.bestTool(me, "axe", { among: axes }), id("adamant_axe"), "Woodcutting 36: adamant (31), not rune (41)");
  assert.equal(sdk.client.queries.bestTool(me, "pickaxe", { among: picks }), id("black_pickaxe"), "Mining 12: black (11), not mithril (21)");
  assert.equal(sdk.client.queries.bestTool(me, "axe", { among: [id("rune_axe")] }), null, "none of those within its level");
  assert.equal(sdk.client.queries.bestTool(me, "axe", { among: [] }), null);
});
