"use strict";
// sdk.data.server.skillMethods: Crafting beyond glass, spinning and pottery: gems, amethyst, leather, battlestaves, weaving, molten glass
// and jewellery, each read from crafting.json (and Data.Smithing for molten glass) as the crafting plugins use them.
const test = require("node:test");
const assert = require("node:assert/strict");
const { scenario } = require("./helpers/scenario.cjs");

test("skillMethods: crafting rows for gems, leather, battlestaves, weaving, molten glass and jewellery", async (t) => {
  const bot = await scenario(t, { at: [3222, 3218, 0] });
  const rows = bot.sdk.data.server.skillMethods({ skill: "crafting" });
  const row = (name) => rows.find((m) => m.name === name);
  const sapphire = row("Sapphire");
  assert.deepEqual([sapphire.level, sapphire.tools, sapphire.inputs, sapphire.at], [20, [["Chisel"]], [{ name: "Uncut sapphire", count: 1 }], null]);
  assert.equal(row("Amethyst arrowtips").makes, 15);
  const body = row("Green d'hide body");
  assert.deepEqual([body.level, body.inputs.map((i) => [i.name, i.count]), body.tools[0][0]], [63, [["Green dragon leather", 3], ["Thread", 1]], "Needle"]);
  assert.deepEqual(row("Water battlestaff").inputs.map((i) => i.name), ["Water orb", "Battlestaff"]);
  assert.deepEqual(row("Basket").at, { locs: ["Loom"], npcs: [], option: "Weave" });
  const glass = row("Molten glass");
  assert.deepEqual([glass.inputs.map((i) => i.name), glass.at.use], [["Bucket of sand", "Soda ash"], "Bucket of sand"]);
  const ring = row("Sapphire ring");
  assert.deepEqual([ring.level, ring.tools, ring.inputs.map((i) => i.name), ring.at.jewellery], [20, [["Ring mould"]], ["Gold bar", "Sapphire"], "gold"]);
  assert.equal(row("Tiara").at.jewellery, "silver");
  // Review #9198: a row carries the button craftJewelry clicks, the make menu's own name, and the item's members flag.
  const crafting = require("../plugins/skills/data/crafting.json");
  assert.equal(row("Gold ring").at.component, crafting.gold.types.find((type) => type.name === "ring").components[0]);
  assert.equal(row("Tiara").at.component, crafting.silver.products.find((product) => product.item === "TIARA").component);
  assert.equal(body.at.menu, "Green dragonhide body", "the make menu's name");
  assert.deepEqual(["Gold ring", "Sapphire ring", "Gold bracelet", "Dragonstone ring", "Onyx necklace", "Zenyte amulet (u)"].map((name) => row(name)?.members),
    [false, false, true, true, true, true]);
});
