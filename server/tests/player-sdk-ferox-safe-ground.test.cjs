"use strict";
// Run after `yarn build`: node --test tests/player-sdk-ferox-safe-ground.test.cjs
// The SDK's Wilderness queries take the Ferox Enclave and its buffer for safe ground, as the server's attack rule does
// (issue 8420), and a Tele Block still holds a player there (docs/tele-block.md).
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");

const INSIDE = [3135, 3630, 0];
const OUTSIDE = [3135, 3612, 0]; // south of the south barrier and its buffer

test("every tile in and around the enclave is Wilderness ground exactly where the server says so", async (t) => {
  const bot = await scenario(t, { at: OUTSIDE });
  const { markDropGround } = require("../plugins/areas/Wilderness.plugin")._test; // answers from the attack rule's own facts
  const { result } = await bot.run(async (sdk) => {
    const wrong = [];
    let safe = 0;
    for (let x = 3105; x <= 3175; x++) for (let y = 3600; y <= 3665; y++) {
      const event = { player: { getLocation: () => new bot.core.Location(x, y, 0) } };
      markDropGround(event);
      if (!event.inWilderness) safe++;
      if (sdk.client.queries.wildernessTile({ x, y, z: 0 }) !== event.inWilderness) wrong.push([x, y]);
    }
    return { wrong: wrong.length, safe, lumbridge: sdk.client.queries.wildernessTile({ x: 3222, y: 3218, z: 0 }) };
  }, { maxTicks: 10 });
  assert.equal(result.wrong, 0);
  assert.ok(result.safe > 600, `the enclave is in the square (${result.safe})`);
  assert.equal(result.lumbridge, false);
});

test("a PvP bot in the enclave walks back to its last PvP ground, and wanders only on PvP ground", async (t) => {
  const bot = await scenario(t, { at: OUTSIDE });
  const Movement = require("../plugins/bots/bot-scripts/pvp-fighter/Movement.BotScripts");
  const state = {};
  const ask = async (code) => (await bot.run(async (sdk) => code(sdk, sdk.client.read.self()), { maxTicks: 10 })).result;
  assert.equal(await ask((sdk, me) => sdk.client.queries.inWilderness(me)), true);
  assert.equal(await ask((sdk) => Movement.backToPvpGround(sdk, state)), false, "on PvP ground already");

  bot.player.moveTo(new bot.core.Location(...INSIDE));
  await bot.ticks(2);
  assert.equal(await ask((sdk, me) => sdk.client.queries.inWilderness(me)), false);
  const bounds = { minX: 3133, maxX: 3137, minY: 3628, maxY: 3632, z: 0, wilderness: true };
  assert.equal(await ask((sdk) => Movement.wander(sdk, {}, bounds, 1_000)), false, "no tile to fight on in there");
  assert.equal(await ask((sdk) => Movement.backToPvpGround(sdk, state)), true, "on its way out");
});

test("canTeleport in the enclave agrees with the server, teleblocked and not", async (t) => {
  const bot = await scenario(t, { at: INSIDE });
  const { TeleBlock, TeleportHandler } = bot.core;
  const ask = () => bot.run(async (sdk) => {
    const me = sdk.client.read.self();
    return { blocked: sdk.client.read.teleblocked(me), can: sdk.client.queries.canTeleport(me, null, 20) };
  }, { maxTicks: 10 });
  assert.deepEqual((await ask()).result, { blocked: false, can: true });
  assert.equal(TeleportHandler.playerReqs(bot.player, 20), true);
  TeleBlock.apply(bot.player, "Someone");
  await bot.ticks(1);
  assert.deepEqual((await ask()).result, { blocked: true, can: false });
  assert.equal(TeleportHandler.playerReqs(bot.player, 20), false);
});
