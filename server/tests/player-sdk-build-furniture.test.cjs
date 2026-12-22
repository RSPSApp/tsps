// sdk.client.actions.buildFurniture and removeFurniture in the player's own house, in building mode: Build on a hotspot
// opens poh_furniture_creation, a pick sends resume_pausebutton on its list (child 2) with the one-based slot, and Remove
// asks "Really remove it?" (plugins/player-sdk/client/actions/Skilling.PlayerSdk.js, plugins/skills/construction/House.Construction.js).
// Run after `yarn build`: node --test tests/player-sdk-build-furniture.test.cjs

const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");

const RIMMINGTON_PORTAL = [2953, 3224, 0];
const count = (bot, name) => bot.sdk.client.read.getInventory().filter((item) => item.name === name).reduce((sum, item) => sum + item.count, 0);

async function inHouse(t) {
  const bot = await scenario(t, { at: RIMMINGTON_PORTAL, skills: { construction: 10 },
    inventory: [["Hammer", 1], ["Saw", 1], ["Plank", 4], ["Bronze nails", 10]] });
  const House = require("../plugins/skills/construction/House.Construction");
  const { createDefaultHouseSave } = require("../plugins/skills/construction/StorageState.Construction");
  bot.player.setAttribute("construction:house", { ...createDefaultHouseSave(), owned: true });
  t.after(() => House.releaseHouse(bot.player, true));
  bot.sdk.client.read.getNearbyLocs(); // the SDK mirror starts tracking at its first read
  const entered = House.enterHouse(bot.player, true);
  assert.equal(entered, true, JSON.stringify(bot.sdk.client.read.getChat({ limit: 5 })));
  // The house loads over a few ticks.
  await bot.run(async (sdk) => sdk.client.actions.waitForTicks(4), { maxTicks: 10 });
  return bot;
}

test("buildFurniture clicks Build on a chair space and picks the menu slot; removeFurniture takes it out", async (t) => {
  const bot = await inHouse(t);
  const before = bot.sdk.client.read.getSkill("construction").experience;
  const built = await bot.run(async (sdk) => sdk.client.actions.buildFurniture(/^chair space$/i, 1), { maxTicks: 60 });
  assert.equal(built.error ?? null, null, built.why);
  assert.equal(built.result.success, true, JSON.stringify(built.result));
  assert.equal(count(bot, "Plank"), 2, "a crude wooden chair takes two planks");
  const after = bot.sdk.client.read.getSkill("construction").experience;
  assert.ok(after > before, `construction xp ${before} -> ${after}`);
  const removed = await bot.run(async (sdk) => sdk.client.actions.removeFurniture(built.result.built), { maxTicks: 40 });
  assert.equal(removed.result.success, true, JSON.stringify(removed.result));
  const space = bot.sdk.client.read.getNearbyLocs().find((loc) => loc.x === built.result.built.x && loc.y === built.result.built.y);
  assert.ok(/space$/i.test(space?.name ?? ""), `the space is back: ${JSON.stringify(space)}`);
});

test("a slot past the menu, or no space nearby, fails with a reason", async (t) => {
  const bot = await inHouse(t);
  const none = await bot.run(async (sdk) => sdk.client.actions.buildFurniture(/^throne space$/i, 1), { maxTicks: 20 });
  assert.deepEqual([none.result.success, none.result.reason], [false, "no_space"]);
  const past = await bot.run(async (sdk) => sdk.client.actions.buildFurniture(/^chair space$/i, 40), { maxTicks: 40 });
  assert.equal(past.result.success, false, JSON.stringify(past.result));
  assert.equal(count(bot, "Plank"), 4);
});

async function inHouseWith(t, account) {
  const bot = await scenario(t, { at: RIMMINGTON_PORTAL, ...account });
  const House = require("../plugins/skills/construction/House.Construction");
  const { createDefaultHouseSave } = require("../plugins/skills/construction/StorageState.Construction");
  bot.player.setAttribute("construction:house", { ...createDefaultHouseSave(), owned: true });
  t.after(() => House.releaseHouse(bot.player, true));
  bot.sdk.client.read.getNearbyLocs();
  assert.equal(House.enterHouse(bot.player, true), true);
  await bot.run(async (sdk) => sdk.client.actions.waitForTicks(4), { maxTicks: 10 });
  return { bot, House };
}

test("buildRoom: Build on an empty doorway, the room picked from poh_add_room, Build in the chat menu; the coins are paid", async (t) => {
  const { bot, House } = await inHouseWith(t, { skills: { construction: 10 }, inventory: [["Hammer", 1], ["Saw", 1], ["Coins", 10000]] });
  const kitchen = require("../plugins/skills/construction/Data.Construction").ROOM_BY_KEY.get("KITCHEN");
  const built = await bot.run(async (sdk) => sdk.client.actions.buildRoom(kitchen.id), { maxTicks: 120 });
  assert.equal(built.error ?? null, null, built.why);
  assert.equal(built.result.success, true, JSON.stringify(built.result));
  assert.equal(count(bot, "Coins"), 10000 - kitchen.cost);
  const rooms = House.houseStateFor(bot.player).rooms.flat(2).filter(Boolean).map((r) => r.roomKey);
  assert.ok(rooms.includes("KITCHEN"), JSON.stringify(rooms));
});

test("buildRoom: too few coins or too low a level is refused with the game's reason", async (t) => {
  const { bot } = await inHouseWith(t, { skills: { construction: 1 }, inventory: [["Coins", 100]] });
  const kitchen = require("../plugins/skills/construction/Data.Construction").ROOM_BY_KEY.get("KITCHEN");
  const poor = await bot.run(async (sdk) => sdk.client.actions.buildRoom(kitchen.id), { maxTicks: 120 });
  assert.deepEqual([poor.result.success, poor.result.reason], [false, "refused"], JSON.stringify(poor.result));
  assert.match(poor.result.message, /level|afford/i);
  assert.equal(count(bot, "Coins"), 100);
});
