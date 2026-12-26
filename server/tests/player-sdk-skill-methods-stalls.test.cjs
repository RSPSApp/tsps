"use strict";
// sdk.data.server.skillMethods lists the Thieving stalls TSPS plays (Stalls.Thieving STALLS) as loc methods: what to click (Steal-from on the
// stall), the level, the XP and what a theft gives, so a script finds the Wiki's 5-25 bakery and 25-50 fruit stall methods.
const test = require("node:test");
const assert = require("node:assert/strict");
const { scenario } = require("./helpers/scenario.cjs");

test("skillMethods: Thieving lists the stalls with Steal-from, their level, XP and loot; one row per name", async (t) => {
  const bot = await scenario(t, { at: [3222, 3218, 0] });
  const { result } = await bot.run(async (sdk) => sdk.data.server.skillMethods({ skill: "thieving" }).filter((m) => m.at?.option === "Steal-from" && m.at.locs.length), { maxTicks: 5 });
  const named = (name) => result.find((m) => m.name.toLowerCase() === name.toLowerCase());
  const bakery = named("Bakery stall");
  assert.deepEqual([bakery.kind, bakery.level, bakery.xp, bakery.at.locs, bakery.at.npcs], ["gather", 5, 16, ["Bakery stall"], []]);
  assert.deepEqual([...bakery.outputs].sort(), ["Bread", "Cake", "Chocolate slice"]);
  assert.deepEqual([named("Fruit Stall").level, named("Fruit Stall").xp], [25, 28.5]);
  assert.deepEqual([...named("Gem stall").at.locs].sort(), ["Gem Stall", "Gem stall"], "both spellings, one row");
  assert.equal(result.filter((m) => m.name.toLowerCase() === "gem stall").length, 1);
  // Ape Atoll's stalls are played in human form, the default: listed (Magic Stall, 65).
  assert.deepEqual([named("Magic Stall").level, named("Magic Stall").at.option], [65, "Steal-from"]);
  // Port Roberts' stalls reuse the mainland names with their own XP and loot, and Stalls.Thieving stallFor picks them by cache loc name
  // first: each is its own row, its loc by id, and the mainland row's locs leave it out (a "Silver stall" there gives 80 XP, not 205).
  const { STALLS, LOC_STALLS_BY_PLACE } = require("../plugins/skills/thieving/Stalls.Thieving");
  const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
  const robertsSilver = CacheDefinitions.getLocId("port_roberts_market_stall_silver");
  assert.deepEqual([named("Silver stall (Port Roberts)").xp, named("Silver stall (Port Roberts)").at.locIds], [80, [robertsSilver]]);
  assert.deepEqual([named("Silver stall").xp, named("Silver stall").at.locIds.includes(robertsSilver)], [205, false]);
  assert.ok(named("Silver stall").at.locIds.length > 0, "the mainland silver stalls by id");
  // Mor Ul Rek's two counters share "Shop Counter": one row each, told apart by their loc name (gem, ore).
  assert.deepEqual([named("Shop Counter (Mor Ul Rek, gem)").xp, named("Shop Counter (Mor Ul Rek, ore)").xp], [408, 350]);
  // Every loc id leads to the stall the game would steal from there: a place's own table for its locs, the name table for the rest.
  const byLoc = new Map([...LOC_STALLS_BY_PLACE.values()].flatMap((table) => [...table].map(([gameval, stall]) => [CacheDefinitions.getLocId(gameval), stall])));
  const { ObjectDefinition } = require("../dist/game/definition/ObjectDefinition");
  for (const row of result) {
    assert.ok(row.at.locIds.length > 0, row.name + " has locs");
    for (const id of row.at.locIds) assert.equal((byLoc.get(id) ?? STALLS.get(ObjectDefinition.forId(id).getName())).xp, row.xp, row.name + " at loc " + id);
  }
  // Thieving is a members skill (FreeToPlay MEMBERS_SKILLS): every Thieving row says so, pickpocketing too.
  const { result: all } = await bot.run(async (sdk) => sdk.data.server.skillMethods({ skill: "thieving" }), { maxTicks: 5 });
  assert.ok(all.some((m) => m.at?.option === "Pickpocket"));
  assert.ok(all.every((m) => m.members === true), "every Thieving row is members");
  const src = require("node:fs").readFileSync(require("node:path").join(__dirname, "../plugins/modes/FreeToPlay.plugin.js"), "utf8");
  assert.match(src, /Skill\.THIEVING/);
});

test("skillMethods: a stall row says who catches a thief there, as caughtStealing reads it (owners, guards, radius, the baker's safe spot)", async (t) => {
  const bot = await scenario(t, { at: [3222, 3218, 0] });
  const { result } = await bot.run(async (sdk) => sdk.data.server.skillMethods({ skill: "thieving" }).filter((m) => m.at?.option === "Steal-from" && m.at.locs.length), { maxTicks: 5 });
  const named = (name) => result.find((m) => m.name === name);
  const { STALLS, WATCH } = require("../plugins/skills/thieving/Stalls.Thieving");
  // Keldagrim's Black Guards and Ardougne's market Guards catch thieves at any stall; the fishmonger's stall adds its thief.
  const fish = named("Fish stall").at.watch;
  assert.deepEqual([fish.owners, fish.radius], [STALLS.get("Fish stall").owners, WATCH.LOOKOUT_RADIUS]);
  assert.ok(["guard", "black guard", "thief"].every((g) => fish.guards.includes(g)), fish.guards.join());
  // Standing under the baker is the bakery stalls' safe spot from the owner: said on the row.
  assert.equal(named("Bakery stall").at.watch.safeUnderOwner, true);
  assert.equal(named("Silk stall").at.watch.safeUnderOwner, undefined);
  // Port Roberts' stalls are watched by their own patrol and nobody else (PortRobertsMarket.Thieving).
  const patrolled = result.filter((m) => m.name.endsWith("(Port Roberts)"));
  assert.equal(patrolled.length, 9);
  for (const row of patrolled) assert.deepEqual(row.at.watch, { owners: [], guards: ["market guard"], patrol: true }, row.name);
  assert.ok(result.every((m) => patrolled.includes(m) || (m.at.watch && m.at.watch.radius === WATCH.LOOKOUT_RADIUS && m.at.watch.guards.length > 0)), "every other stall row");
  // The rule the row describes is the game's own.
  const src = require("node:fs").readFileSync(require("node:path").join(__dirname, "../plugins/skills/thieving/Stalls.Thieving.js"), "utf8");
  assert.match(src, /getNpcsNear\(player\.getLocation\(\), LOOKOUT_RADIUS/);
  assert.match(src, /stall\.safeUnderOwner \|\| !npc\.getLocation\(\)\.equals\(player\.getLocation\(\)\)/);
});
