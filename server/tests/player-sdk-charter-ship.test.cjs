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
    const walked = await sdk.client.actions.walkTo(BRIMHAVEN.x, BRIMHAVEN.y, 2, { timeoutTicks: 200 });
    const coins = sdk.client.read.getInventory().find((item) => item.name === "Coins")?.count ?? 0;
    return { walked, at: sdk.client.read.getPlayer(), coins };
  }, { maxTicks: 400 });
  assert.ok(result, why);
  assert.equal(result.walked.success, true, JSON.stringify(result.walked).slice(0, 600));
  assert.equal(result.at.z, 0);
  assert.equal(result.coins, 5000 - 480, "the fare, once");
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
