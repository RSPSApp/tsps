// The Gnome Restaurant bot (plugins/bots/bot-scripts/minigames/GnomeRestaurant.BotScripts.js) with the real Gianne jnr. and customers, at their
// real places. The kit is the one the default plan gives a new bot. Run after `yarn build`.
const { test, before } = require("node:test");
const assert = require("node:assert/strict");
const { scenario, boot } = require("./helpers/scenario.cjs");
const { loadNpcDefinitions } = require("./helpers/seeded-fights.cjs");
const { applySetup } = require("../plugins/accounts/setup/Setup.AccountSetup");
const Plan = require("../plugins/player-sdk/plan/Plan.PlayerSdk");
const Runner = require("../plugins/player-sdk/runtime/Runner.PlayerSdk");
const { orderIn, spread } = require("../plugins/bots/bot-scripts/minigames/GnomeRestaurant.BotScripts");
const spawns = require("../data/definitions/npc-spawns.json");
const { recipients } = require("../plugins/minigames/gnomerestaurant/data/gnome-restaurant-orders.json");
const { transports } = require("../plugins/agent/data/transports.json");

const SCRIPT = "gnome_restaurant";
const RESTAURANT = [2440, 3500, 1];
const DOWNSTAIRS = [2466, 3493, 0];
const SEEDS = 3;
const TICK_MS = 600;

let PluginManager;

before(async () => {
  await boot();
  loadNpcDefinitions();
  ({ PluginManager } = require("../dist/plugins/PluginManager"));
  const people = new Set(["Gianne jnr.", ...recipients.map(({ name }) => name)]);
  // And whoever takes a traveller somewhere: ships, carts and gliders.
  const rides = new Set(Object.values(transports).flat().flatMap((row) => row[2].split(" ").map((_, from, words) => words.slice(from).join(" "))));
  for (const { id, name, x, y, level = 0, wanderRadius = 5 } of spawns) if (people.has(name) || rides.has(name)) PluginManager.spawnNpc({ id, x, y, z: level, wanderRadius }, "GnomeRestaurantBot");
});

async function serve(t, { seed = 1, at = RESTAURANT, params = {}, setup = {}, kit = true, maxTicks = 9000 }) {
  const s = await scenario(t, { at, seed });
  if (kit) for (const part of Plan.expandSetup({ script: SCRIPT, params: {} })) applySetup(s.player, part, s.core);
  applySetup(s.player, { quests: { all: "complete" }, ...setup }, s.core);
  // The headless world outruns the real clock an order goes by: it is moved on with every tick.
  const tick = () => {
    PluginManager.emitCustomEvent("agent:advance-time", { player: s.player, ms: TICK_MS, handledBy: [] });
    return false;
  };
  const run = await s.runScript(SCRIPT, params, { maxTicks, until: tick });
  const delivered = (tier) => s.player.getAttribute(`gnome-restaurant:${tier}-deliveries`) ?? 0;
  const made = { easy: delivered("easy"), hard: delivered("hard") };
  t.diagnostic(`seed ${seed}: ${run.status} in ${run.ticks} ticks, ${JSON.stringify(made)} ${run.error ?? ""}; ${run.logs.join("; ")}`);
  return { run, made };
}

test(`it brings six orders around the Stronghold, on ${SEEDS} of ${SEEDS} seeds`, async (t) => {
  for (let seed = 1; seed <= SEEDS; seed++) {
    // The last from the foot of the tree, up its ladder.
    const { run, made } = await serve(t, { seed, params: { deliveries: 6 }, ...(seed === SEEDS && { at: DOWNSTAIRS }) });
    assert.equal(run.status, "finished", run.error);
    assert.deepEqual(made, { easy: 6, hard: 0 });
  }
});

test("the hard ones go all over the world", async (t) => {
  const { run, made } = await serve(t, { params: { orders: "hard", deliveries: 10 }, maxTicks: 25000 });
  assert.equal(run.status, "finished", run.error);
  // An easy one comes between where it cannot get to the customer (Garkor, on Ape Atoll).
  assert.equal(made.easy + made.hard, 10);
  assert.ok(made.hard >= 8, JSON.stringify(made));
  assert.ok(run.logs.filter((line) => line.startsWith("Too late")).length <= 1, run.logs.join("\n"));
});

test("untrained or without dishes it says so", async (t) => {
  const { run } = await serve(t, { kit: false, setup: { skills: { cooking: 40 } } });
  assert.deepEqual(run.logs, ["Out of dishes after 0 deliveries"]);
  const untrained = await serve(t, { setup: { attributes: { "gnome-restaurant:tutorial-aluft": 0 } } });
  assert.match(String(untrained.run.error), /Gianne jnr\. gives no job: .*training/);
});

test("the box is read, and the bag filled evenly", () => {
  const customers = [{ name: "Femi" }, { name: "Captain Errdo" }];
  const jobs = { customers, dishes: ["Toad batta", "Fruit batta"] };
  const order = { dish: "Toad batta", customer: customers[1] };
  assert.deepEqual(orderIn("Captain Errdo wants a toad batta", jobs), order);
  assert.deepEqual(orderIn("Your current customer is: Captain Errdo <br> Your current order is: a toad batta <br> You have about 6 minutes to make your delivery.", jobs), order);
  assert.equal(orderIn("You have a minute left to deliver it.", jobs), null);
  assert.equal(orderIn(undefined, jobs), null);
  assert.deepEqual([...spread(["Worm batta", "Fruit batta"], new Map([["Worm batta", 1], ["Fruit batta", 9]]), 4)], [["Worm batta", 1], ["Fruit batta", 3]]);
});

test("started with a delivery box in its bag, it delivers that and goes on", async (t) => {
  const s = await scenario(t, { at: RESTAURANT, seed: 1 });
  for (const part of Plan.expandSetup({ script: SCRIPT, params: {} })) applySetup(s.player, part, s.core);
  applySetup(s.player, { quests: { all: "complete" } }, s.core);
  const { box, tiers: { easy } } = require("../plugins/player-sdk/data/server.json").bossFights["Gnome Restaurant"];
  let order = null;
  const boxed = await s.runScript(SCRIPT, {}, { maxTicks: 600, until: ({ client: { read } }) => {
    order = read.getInventory().some(({ name }) => name === box.item) ? orderIn(read.getDialog()?.text, easy) : null;
    return Boolean(order);
  } });
  assert.equal(boxed.reached, true, boxed.why);
  // The other dishes are not in the bag, and it has not looked in the bank yet.
  for (const { id, name, amount } of s.sdk.client.read.getInventory()) if (easy.dishes.includes(name) && name !== order.dish) s.player.getInventory().deleteNumber(id, amount);
  // As one newly started: a player's scripts keep their state from run to run.
  Runner.forget(s.username);
  const run = await s.runScript(SCRIPT, { deliveries: 2 }, { maxTicks: 4000 });
  assert.equal(run.status, "finished", run.error);
  assert.equal(run.logs.filter((line) => line.startsWith("Delivery ")).length, 2, run.logs.join("; "));
});
