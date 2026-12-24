// A click the game answers with "I can't reach that!" ends the SDK's wait that tick (plugins/player-sdk/runtime/Sdk.PlayerSdk.js waitForSettle,
// PlayerActions' clicks), instead of waiting out the server's walk-to-interact (about 30 ticks, live: 15-18 s stands at a fence).
// Run after `yarn build`: node --test tests/player-sdk-cant-reach.test.cjs

const assert = require("node:assert/strict");
const { clientOf } = require("./helpers/client-fake.cjs");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");

/** Walks far (so it stays busy), waits to settle, and has the game send `message` after 3 ticks, as the server does. */
async function waitWith(t, message) {
  const bot = await scenario(t, { at: [3222, 3218, 0] });
  const run = await bot.run(async (sdk) => {
    sdk.client.write.walk(3222, 3250);
    const settle = sdk.client.actions.waitForSettle(40);
    await sdk.client.actions.waitForTicks(3);
    bot.player.sendMessage(message);
    return settle;
  }, { maxTicks: 50 });
  assert.equal(run.error ?? null, null, run.why);
  return run.result;
}

test("waitForSettle ends with cant_reach the tick the game says so", async (t) => {
  const settled = await waitWith(t, "I can't reach that!");
  assert.equal(settled.result, "cant_reach");
  assert.ok(settled.ticks <= 5, `ended after ${settled.ticks} ticks`);
});

test("any other game message does not end it", async (t) => {
  const settled = await waitWith(t, "You can't do that right now.");
  assert.notEqual(settled.result, "cant_reach");
  assert.ok(settled.ticks > 5, `waited ${settled.ticks} ticks`);
});

test("a message from before the click does not end it", async (t) => {
  const bot = await scenario(t, { at: [3222, 3218, 0] });
  bot.player.sendMessage("I can't reach that!");
  await bot.ticks(2);
  const run = await bot.run(async (sdk) => { sdk.client.write.walk(3222, 3250); return sdk.client.actions.waitForSettle(8); }, { maxTicks: 20 });
  assert.notEqual(run.result.result, "cant_reach");
});

// PlayerActions' clicks through a client view whose chat gets the line two ticks after the click.
require("../dist/Server").Server.installProductionPathResolver();
const { PlayerActions } = require("../plugins/player-sdk/runtime/PlayerActions.PlayerSdk");
function fakeSdk() {
  let tick = 0, clickedAt = null;
  const chat = [{ serial: 1, type: "game", text: "I can't reach that!" }]; // an old one: before the click
  const keeper = { index: 7, name: "Shop keeper", x: 101, y: 100, z: 0, options: ["Talk-to", "Trade"], distance: 1 };
  const rock = { id: 11161, name: "Copper rocks", x: 101, y: 100, z: 0, options: ["Mine"], distance: 1 };
  const clicked = () => { clickedAt = tick; };
  const read = {
    tick: () => tick, getChat: ({ types, limit = 100 } = {}) => chat.filter((e) => !types || types.includes(e.type)).slice(-limit),
    getPlayer: () => ({ x: 100, y: 100, z: 0, busy: ["walking"], open: null }), getInventory: () => [], getSkills: () => [{ experience: 0 }],
    getNearbyNpcs: () => [keeper], findNearbyNpc: () => keeper, getNearbyLocs: () => [rock], findNearbyLoc: () => rock,
    getShop: () => null, getDialog: () => null, isBankOpen: () => false,
  };
  const queries = { findPath: () => ({ result: "planned", tiles: 1, waypoints: [{ x: 101, y: 100, z: 0 }] }) };
  const write = { interactNpc: clicked, talkToNpc: clicked, interactLoc: clicked };
  const step = () => { tick += 1; if (clickedAt != null && tick === clickedAt + 2) chat.push({ serial: chat.length + 1, type: "game", text: "I can't reach that!" }); };
  const actions = {
    waitForTicks: async (n = 1) => { for (let i = 0; i < n; i++) step(); },
    waitForCondition: async (fn, max) => { for (let i = 0; i < max; i++) { step(); const v = fn({ client: { read } }); if (v) return v; } throw new Error("timeout"); },
    waitForSettle: async (max) => { const since = chat.length; for (let i = 1; i <= max; i++) { step(); if (chat.slice(since).some((e) => /can't reach/.test(e.text))) return { result: "cant_reach", ticks: i }; } return { result: "timeout", ticks: max }; },
  };
  return clientOf({ core: {}, read, queries, write, actions, ticks: () => tick });
}

test("openShop, talkTo, interactLoc and gather fail with cant_reach two ticks after the click, not after their 30-tick wait", async () => {
  for (const [name, call] of [
    ["openShop", (a) => a.openShop(/shop keeper/i)],
    ["talkTo", (a) => a.talkTo(/shop keeper/i)],
    ["interactLoc", (a) => a.interactLoc(/copper/i, "Mine")],
    ["gather", (a) => a.gather(/copper/i, "Mine")],
  ]) {
    const s = fakeSdk();
    const result = await call(new PlayerActions(s));
    assert.deepEqual([name, result.success, result.reason], [name, false, "cant_reach"]);
    assert.ok(s.ticks() <= 3, `${name} returned after ${s.ticks()} ticks`);
  }
});

test("openShop takes Buy from a keeper without Trade, and Trade from one with both", async () => {
  for (const [options, expected] of [[["Talk-to", "Buy"], "Buy"], [["Talk-to", "Buy", "Trade"], "Trade"]]) {
    const s = fakeSdk();
    const keeper = { ...s.client.read.findNearbyNpc(), options };
    s.client.read.findNearbyNpc = (_target, { option } = {}) => (!option || options.includes(option) ? keeper : null);
    const clicked = [];
    s.client.write.interactNpc = (_index, option) => { clicked.push(option); s.client.read.getShop = () => ({ name: "Shop of Distaste", items: [] }); };
    for (const target of [/shop keeper/i, keeper]) {
      s.client.read.getShop = () => null;
      s.client.read.getNearbyNpc = () => keeper;
      const result = await new PlayerActions(s).openShop(target);
      assert.equal(result.success, true, result.message);
    }
    assert.deepEqual(clicked, [expected, expected]);
  }
});
