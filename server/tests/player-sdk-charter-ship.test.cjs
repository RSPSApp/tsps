// Run from server/: node --test tests/player-sdk-charter-ship.test.cjs
//
// Charter ships (plugins/world/CharterShips.plugin.js): "Charter" opens a map to pick the port from, then asks the fare, and the
// passenger lands on the ship's deck. walkTo clicked Charter and waited to land; it never picked a port, so every charter on a route
// failed and it tried the dock's other rows, one after another, until its time ran out.
"use strict";
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");
const { PlayerActions } = require("../plugins/player-sdk/runtime/PlayerActions.PlayerSdk");
const TRANSPORTS = require("../plugins/agent/data/transports.json").transports;

const CATHERBY = { deckside: [2794, 3414, 0], crew: [2796, 3414, 0] };
const BRIMHAVEN = { x: 2760, y: 3238 }; // its dock, where the gangplank lands
const PORT_KHAZARD = { x: 2674, y: 3144 }; // walked to from Catherby in under 400 tiles
const TRADER_CREWMEMBER = 1330; // the id of the charter rows

function placeCrew(bot, t, [x, y, z]) {
  const { NPC, Location, World } = bot.core;
  const crew = NPC.create(TRADER_CREWMEMBER, new Location(x, y, z));
  World.getNpcs().add(crew);
  t.after(() => World.getNpcs().remove(crew));
}

test("walkTo charters a ship: picks the port, pays the fare, and walks off the ship", async (t) => {
  const bot = await scenario(t, { at: CATHERBY.deckside, inventory: [{ item: "Coins", amount: 5000 }] });
  placeCrew(bot, t, CATHERBY.crew);
  const { result, why } = await bot.run(async (sdk) => {
    const walked = await sdk.client.actions.walkTo(BRIMHAVEN.x, BRIMHAVEN.y, 2, { timeoutTicks: 200, charters: true });
    const coins = sdk.client.read.getInventory().find((item) => item.name === "Coins")?.count ?? 0;
    return { walked, at: sdk.client.read.getPlayer(), coins };
  }, { maxTicks: 400 });
  assert.ok(result, why);
  assert.equal(result.walked.success, true, JSON.stringify(result.walked).slice(0, 600));
  assert.equal(result.at.z, 0);
  assert.equal(result.coins, 5000 - 480, "the fare, once");
});

test("without the charters option no route takes a ship, and the coins stay in the bag", async (t) => {
  const bot = await scenario(t, { at: CATHERBY.deckside, inventory: [{ item: "Coins", amount: 5000 }] });
  placeCrew(bot, t, CATHERBY.crew);
  const { result, why } = await bot.run(async (sdk) => {
    const ships = (route) => (route.legs ?? []).filter((leg) => leg.transport?.type === "charter_ships").length;
    const plan = (options) => ships(sdk.client.queries.planTravel(PORT_KHAZARD.x, PORT_KHAZARD.y, 0, options));
    const planned = [plan(), plan({ avoid: ["charter_ships"] })];
    const walked = await sdk.client.actions.walkTo(PORT_KHAZARD.x, PORT_KHAZARD.y, 2, { timeoutTicks: 500 });
    const coins = sdk.client.read.getInventory().find((item) => item.name === "Coins")?.count ?? 0;
    return { planned, walked, coins };
  }, { maxTicks: 700 });
  assert.ok(result, why);
  assert.deepEqual(result.planned, [1, 0]);
  assert.equal(result.walked.success, true, JSON.stringify(result.walked).slice(0, 600));
  assert.equal(result.coins, 5000);
});

/** Take the charter row from Catherby to `port` as walkTo does: what came of it, in how many ticks, and where the player stands. */
async function charterTo(bot, port, ticks) {
  const row = TRANSPORTS.charter_ships.find(([from, , , , , , , , , , info]) => from[0] === 2792 && info === port);
  const { result, why } = await bot.run(async (sdk) => {
    await sdk.client.actions.waitForCondition(() => sdk.client.read.getNearbyNpcs({ radius: 10 }).length > 0, 20);
    const start = sdk.client.read.tick();
    const transport = { type: "charter_ships", from: row[0], to: row[1], menu: row[2], id: row[3], ticks: row[9], info: row[10] };
    const [x, y, z] = row[1];
    const taken = await new PlayerActions(bot.sdk)._takeTransport({ transport, arrive: { x, y, z } }, start + ticks);
    return { taken, ticks: sdk.client.read.tick() - start, at: sdk.client.read.getPlayer(), dialog: sdk.client.read.getDialog() };
  }, { maxTicks: 300 });
  assert.ok(result, why);
  return result;
}

test("a gangplank that lands off the row's tile is crossed once (Deepfin Point)", async (t) => {
  const bot = await scenario(t, { at: CATHERBY.deckside, inventory: [{ item: "Coins", amount: 10000 }] });
  placeCrew(bot, t, CATHERBY.crew);
  bot.player.getPacketSender().sendVarbit(bot.core.CacheDefinitions.getVarbitId("deepfin_point_visited"), 1);
  const result = await charterTo(bot, "Deepfin Point", 200);
  assert.equal(result.taken.success, true, JSON.stringify(result.taken).slice(0, 400));
  assert.equal(result.at.z, 0, "ashore");
  assert.ok(result.ticks <= 30, `${result.ticks} ticks`);
});

test("time running out on the voyage is a timeout, not a port the crew does not sail to", async (t) => {
  const bot = await scenario(t, { at: CATHERBY.deckside, inventory: [{ item: "Coins", amount: 5000 }] });
  placeCrew(bot, t, CATHERBY.crew);
  const { taken } = await charterTo(bot, "Brimhaven", 4);
  assert.equal(taken.reason, "timeout", JSON.stringify(taken).slice(0, 400));
});

test("a port the map does not offer is given up at once, and nothing is left open", async (t) => {
  // Civitas illa Fortis is on the map only after a first visit to Varlamore.
  const bot = await scenario(t, { at: CATHERBY.deckside, inventory: [{ item: "Coins", amount: 5000 }] });
  placeCrew(bot, t, CATHERBY.crew);
  const row = TRANSPORTS.charter_ships.find(([from, , , , , , , , , , info]) => from[0] === 2792 && info === "Civitas illa Fortis");
  const { result, why } = await bot.run(async (sdk) => {
    await sdk.client.actions.waitForCondition(() => sdk.client.read.getNearbyNpcs({ radius: 10 }).length > 0, 20);
    const start = sdk.client.read.tick();
    const transport = { type: "charter_ships", from: row[0], to: row[1], menu: row[2], id: row[3], ticks: row[9], info: row[10] };
    const [x, y, z] = row[1];
    const taken = await new PlayerActions(bot.sdk)._takeTransport({ transport, arrive: { x, y, z } }, start + 200);
    return { taken, ticks: sdk.client.read.tick() - start, open: sdk.client.read.getPlayer().open, dialog: sdk.client.read.getDialog() };
  }, { maxTicks: 300 });
  assert.ok(result, why);
  assert.equal(result.taken.success, false);
  assert.match(result.taken.message, /Civitas illa Fortis/);
  assert.ok(result.ticks <= 25, `gave up after ${result.ticks} ticks`);
  assert.equal(result.dialog, null);
  assert.notEqual(result.open, "interface");
});

test("every charter row's port is one of the cache's", async (t) => {
  const bot = await scenario(t, { at: CATHERBY.deckside });
  const ports = bot.sdk.data.cache.charterPorts();
  assert.deepEqual([...new Set(TRANSPORTS.charter_ships.map((row) => row[10]))].filter((name) => !ports.some((port) => port.name === name || port.name.endsWith(` ${name}`))), []);
});
