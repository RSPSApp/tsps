"use strict";
// Aboard, a client draws the deck's own objects a level above the one everyone on it stands on: a script sees and uses them all the same.
// Run after `yarn build`: node --test tests/player-sdk-boat-deck.test.cjs
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");

test("a player aboard sees the helm and the sails, takes the helm and sails", async (t) => {
  const dock = { x: 3069, y: 2987 }; // The Pandemonium's landing (data.server.sailingDock)
  const s = await scenario(t, { at: [dock.x, dock.y], skills: { sailing: 50, construction: 50 }, quests: { all: "complete" }, boat: "raft" });
  const seen = {};
  const run = await s.run(async (sdk) => {
    const { read, actions } = sdk.client;
    await actions.waitForTicks(4);
    seen.ashore = read.findNearbyLoc(/^Helm$/);
    seen.boarded = await actions.interactLoc(/^Gangplank$/, "Board");
    await actions.waitForTicks(4);
    const me = read.getPlayer();
    seen.level = me.z;
    seen.helm = read.findNearbyLoc(/^Helm$/, { option: "Navigate" });
    seen.sails = read.findNearbyLoc(/^Sails$/, { option: "Set" });
    seen.twice = read.getNearbyLocs({ radius: 10 }).filter((loc) => loc.name === "Helm").length;
    seen.took = await actions.interactLoc(/^Helm$/, "Navigate");
    await actions.waitForTicks(2);
    seen.from = read.boatAt(read.self());
    seen.sailed = await actions.sailTo(3013, 2998, 4, { timeoutTicks: 400 });
    seen.to = read.boatAt(read.self());
  }, { maxTicks: 700 });
  assert.equal(run.error ?? null, null);
  assert.equal(seen.ashore, null, "a helm ashore is another boat's, too far to use");
  assert.equal(seen.boarded.success, true, seen.boarded.message);
  assert.ok(seen.helm, "the helm is in view");
  assert.ok(seen.sails, "the sails are in view");
  assert.equal(seen.helm.z, seen.level, "on the level the player stands on, which is where a click finds it");
  assert.equal(seen.twice, 1);
  assert.equal(seen.took.success, true, seen.took.message);
  assert.equal(seen.sailed.success, true, seen.sailed.message);
  assert.ok(Math.max(Math.abs(seen.to.x - 3013), Math.abs(seen.to.y - 2998)) <= 5, JSON.stringify(seen.to));
  assert.notDeepEqual(seen.to, seen.from);
});

test("a boat lying against another's bow gets clear of it before it turns for the goal", async (t) => {
  const dock = { x: 3069, y: 2987 };
  const s = await scenario(t, { at: [dock.x, dock.y], skills: { sailing: 50, construction: 50 }, quests: { all: "complete" }, boat: "raft" });
  const { BoatManager } = s.core;
  const seen = {};
  const run = await s.run(async (sdk) => {
    const { actions, read } = sdk.client;
    await actions.waitForTicks(4);
    await actions.interactLoc(/^Gangplank$/, "Board");
    await actions.waitForTicks(4);
    await actions.interactLoc(/^Helm$/, "Navigate");
    await actions.waitForTicks(2);
    // Off the bow of the ship moored north of The Pandemonium: her corner is at (3073, 3009), and the way south is to the east.
    BoatManager.teleport(BoatManager.getBoatAboard(s.player), { fineX: 393454, fineY: 385461, angle: 0 });
    await actions.waitForTicks(2);
    seen.from = read.boatAt(read.self());
    seen.sailed = await actions.sailTo(3070, 2987, 3, { timeoutTicks: 400 });
  }, { maxTicks: 500 });
  assert.equal(run.error ?? null, null);
  assert.equal(BoatManager.isSailable(3073, 3009, 0), false, "the moored ship is in the way");
  assert.equal(BoatManager.isSailable(3076, 3009, 0), true, "and there is open water beside her");
  assert.equal(seen.sailed.success, true, seen.sailed.message);
});

test("sailTo keeps the boat off Crandor's reefs, which lie on the shortest way to Catherby", async (t) => {
  const to = { x: 2835, y: 3418 };
  const s = await scenario(t, { at: [3069, 2987], skills: { sailing: 50, construction: 50 }, quests: { all: "complete" }, boat: "raft" });
  const seen = {};
  const run = await s.run(async (sdk) => {
    const { read, actions } = sdk.client;
    await actions.waitForTicks(4);
    await actions.interactLoc(/^Gangplank$/, "Board");
    await actions.waitForTicks(4);
    await actions.interactLoc(/^Helm$/, "Navigate");
    await actions.waitForTicks(2);
    seen.sailed = await actions.sailTo(to.x, to.y, 6, { timeoutTicks: 1500 });
    seen.reefs = read.getChat({ limit: 100 }).filter((m) => /withstand/.test(m.text)).map((m) => m.text);
  }, { maxTicks: 1800 });
  assert.equal(run.error ?? null, null);
  assert.deepEqual(seen.reefs, []);
  assert.equal(seen.sailed.success, true, seen.sailed.message);
});

// A long leg passes the rocks north of Wyrmscraig, (2577, 2357): steered by its far end alone the boat drifted onto them and stayed there.
test("sailTo keeps to its route on a long leg: past the rocks north of Wyrmscraig", async (t) => {
  const to = { x: 2568, y: 2295 };
  const s = await scenario(t, { at: [3069, 2987], skills: { sailing: 99, construction: 50 }, quests: { all: "complete" }, boat: "raft" });
  const seen = {};
  const run = await s.run(async (sdk) => {
    const { read, actions } = sdk.client;
    await actions.waitForTicks(4);
    await actions.interactLoc(/^Gangplank$/, "Board");
    await actions.waitForTicks(4);
    await actions.interactLoc(/^Helm$/, "Navigate");
    await actions.waitForTicks(2);
    // In stages of 250 ticks, each planned from where the last one ended: the fourth is the one that ran aground.
    for (let stage = 0; stage < 8 && (!seen.sailed || seen.sailed.reason === "timeout"); stage++) {
      seen.sailed = await actions.sailTo(to.x, to.y, 4, { timeoutTicks: 250 });
    }
    seen.at = read.boatAt(read.self());
  }, { maxTicks: 2400 });
  assert.equal(run.error ?? null, null);
  assert.equal(seen.sailed.success, true, seen.sailed.message);
  assert.ok(Math.max(Math.abs(seen.at.x - to.x), Math.abs(seen.at.y - to.y)) <= 5, JSON.stringify(seen.at));
});

test("a player aboard sees the creatures on the sea round the boat: a current duck, followed and collected", async (t) => {
  const s = await scenario(t, { at: [3069, 2987], skills: { sailing: 50, construction: 50 }, quests: { all: "complete" }, inventory: ["Current duck"], boat: "raft" });
  const seen = {};
  const run = await s.run(async (sdk) => {
    const { read, actions, write } = sdk.client;
    const duck = () => read.getNearbyNpcs({ radius: 15 }).find((npc) => npc.name === "Current duck");
    await actions.waitForTicks(4);
    await actions.interactLoc(/^Gangplank$/, "Board");
    await actions.waitForTicks(4);
    await actions.interactLoc(/^Helm$/, "Navigate");
    await actions.waitForTicks(2);
    seen.sailed = await actions.sailTo(3145, 2963, 6, { timeoutTicks: 1500 });
    const item = read.getInventory().find((i) => i.name === "Current duck");
    seen.item = item?.name;
    if (item) write.useItem(item.slot, "Track-current");
    await actions.waitForTicks(6);
    seen.released = duck();
    await actions.interactLoc(/^Helm$/, "Navigate");
    await actions.waitForTicks(2);
    seen.followed = await actions.sailTo(3049, 2962, 6, { timeoutTicks: 400 });
    for (let n = 0; n < 200 && !duck()?.options.includes("Collect"); n++) await actions.waitForTicks(1);
    seen.stopped = duck();
    if (seen.stopped) await actions.interactNpc(seen.stopped, "Collect");
    await actions.waitForTicks(6);
    seen.back = read.getInventory().some((i) => i.name === "Current duck");
  }, { maxTicks: 3000 });
  assert.equal(run.error ?? null, null);
  assert.equal(seen.item, "Current duck");
  assert.ok(seen.released, "the duck set down beside the boat is in view");
  assert.ok(seen.released.distance <= 15, "as far off as it is from the boat: " + seen.released.distance);
  assert.equal(seen.followed.success, true, seen.followed.message);
  assert.ok(seen.stopped, "the duck where it stopped is in view");
  assert.equal(seen.back, true, "collected from the deck");
});

// The game's own list of sea creatures is used here only to check the reading, never by the planner.
test("the water the planner goes round is that of the game's aggressive sea creatures, and of nothing on land", async (t) => {
  const s = await scenario(t, { at: [3069, 2987], spawns: true });
  new (require("../dist/game/definition/loader/impl/NpcDefinitionLoader").NpcDefinitionLoader)().load();
  const { BoatManager, NpcDefinition, NpcSpawnDefinition } = s.core;
  const seaCreatures = new Set(require("../plugins/skills/sailing/data/sea-combat.json").creatures.map((creature) => creature.npc));
  const watched = require("../plugins/player-sdk/data/SeaCreatures.PlayerSdk").watchedBy(s.core);
  const met = { sea: new Set(), land: new Set() };
  for (const spawn of NpcSpawnDefinition.all()) {
    const definition = NpcDefinition.forId(spawn.getId()), at = spawn.getPosition();
    if (at.getZ() !== 0 || !definition?.isAggressive() || !definition.isAttackable() || !BoatManager.isSailable(at.getX(), at.getY(), 0)) continue;
    const sea = seaCreatures.has(spawn.getId());
    met[sea ? "sea" : "land"].add(definition.getName());
    assert.equal(watched(at.getX(), at.getY()), sea, `${definition.getName()} at ${at.getX()},${at.getY()}`);
  }
  assert.ok(met.sea.size >= 8, [...met.sea].join(", "));
  assert.ok(met.land.has("Pirate") && met.land.has("Mugger"), [...met.land].join(", "));
});

test("the way to Dognose Island keeps out of the tiger sharks' reach", async (t) => {
  const TIGER_SHARK = 15198, NOTICES = 8; // tiles from the boat at which an aggressive sea creature takes it on
  const dock = { x: 3069, y: 2987 }, southOfKaramja = { x: 2770, y: 2880 }, island = { x: 3061, y: 2638 };
  const s = await scenario(t, { at: [dock.x, dock.y], skills: { sailing: 50, construction: 50 }, quests: { all: "complete" }, boat: "raft", spawns: true });
  new (require("../dist/game/definition/loader/impl/NpcDefinitionLoader").NpcDefinitionLoader)().load(); // which of them are aggressive
  const { BoatManager, NpcSpawnDefinition } = s.core;
  const sharks = NpcSpawnDefinition.all().filter((spawn) => spawn.getId() === TIGER_SHARK).map((spawn) => spawn.getPosition());
  let route = null;
  const run = await s.run(async (sdk) => {
    const { actions, queries } = sdk.client;
    await actions.waitForTicks(4);
    await actions.interactLoc(/^Gangplank$/, "Board");
    await actions.waitForTicks(4);
    BoatManager.teleport(BoatManager.getBoatAboard(s.player), { fineX: southOfKaramja.x * 128, fineY: southOfKaramja.y * 128, angle: 0 });
    await actions.waitForTicks(2);
    route = queries.planSail(island.x, island.y, { tolerance: 4 });
  }, { maxTicks: 60 });
  assert.equal(run.error ?? null, null);
  assert.ok(sharks.length > 20, "their spawns are loaded");
  assert.equal(route.result, "planned", route.reason);
  let from = southOfKaramja;
  for (const to of route.waypoints) {
    const steps = Math.max(Math.abs(to.x - from.x), Math.abs(to.y - from.y));
    for (let i = 0; i <= steps; i++) {
      const x = from.x + ((to.x - from.x) * i) / steps, y = from.y + ((to.y - from.y) * i) / steps;
      const near = sharks.find((shark) => Math.max(Math.abs(shark.getX() - x), Math.abs(shark.getY() - y)) <= NOTICES);
      assert.equal(near, undefined, `a shark lives by (${Math.round(x)}, ${Math.round(y)})`);
    }
    from = to;
  }
});

test("whoever is on another ship's deck is seen only when asked for, by the sea tile they are over", async (t) => {
  const s = await scenario(t, { at: [3069, 2987], skills: { sailing: 50, construction: 50 }, quests: { all: "complete" }, boat: "skiff" });
  const seen = { radii: [], strays: [] };
  const run = await s.run(async (sdk) => {
    const { read, actions } = sdk.client;
    await actions.waitForTicks(4);
    await actions.interactLoc(/^Gangplank$/, "Board");
    await actions.waitForTicks(4);
    await actions.interactLoc(/^Helm$/, "Navigate");
    // Rum-dashed Ralph stands on his own ship at (3035, 2926).
    await actions.sailTo(3037, 2920, 3, { timeoutTicks: 400 });
    await actions.waitForTicks(2);
    const ralph = (options) => read.getNearbyNpcs(options).find(({ name }) => name === "Rum-dashed Ralph") ?? null;
    seen.plain = ralph({ radius: 20 });
    seen.ships = ralph({ radius: 20, ships: true });
    // Every radius up to a whole ship beyond him, and what else is on that deck.
    for (let radius = 0; radius <= 20; radius++) {
      seen.radii.push({ radius, ralph: ralph({ radius, ships: true }) });
      const strays = [...read.getNearbyNpcs({ radius, ships: true }), ...read.getNearbyLocs({ radius, ships: true })].filter(({ sea, distance }) => sea && distance > radius);
      seen.strays.push(...strays.map(({ name, distance }) => ({ name, distance, radius })));
    }
  }, { maxTicks: 600 });
  assert.equal(run.error ?? null, null);
  assert.equal(seen.plain, null);
  assert.deepEqual(seen.ships.options, ["Talk-to"]);
  assert.ok(Math.max(Math.abs(seen.ships.sea.x - 3035), Math.abs(seen.ships.sea.y - 2926)) <= 4, JSON.stringify(seen.ships.sea));
  assert.deepEqual(seen.strays, [], "nothing further off than the radius");
  const { distance } = seen.ships;
  assert.ok(distance > 0, `${distance}`);
  for (const { radius, ralph } of seen.radii) assert.equal(ralph !== null, radius >= distance, `radius ${radius}, he is ${distance} off`);
});
