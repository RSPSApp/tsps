// Run from server/: node --test tests/player-sdk-warning-screen.test.cjs
//
// The warning screens (interfaces cws_warning_<n>: "Proceed regardless" / "Stay here") open over a transport's click and hold it until
// they are answered. walkTo waited for the crossing or a chatbox question, saw neither and gave the way up, so nobody walked into the
// desert through Shantay Pass until the warning had been turned off by hand.
"use strict";
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");

const NORTH = [3303, 3120, 0];
const DESERT = { x: 3304, y: 3110 };
const GATE = { id: 4031, x: 3302, y: 3116 };
const SHANTAY_WARNING = 10;

test("walkTo answers the desert warning at Shantay Pass and walks on", async (t) => {
  const bot = await scenario(t, { at: NORTH, inventory: ["Shantay pass"] });
  const { result } = await bot.run(async (sdk) => {
    const walked = await sdk.client.actions.walkTo(DESERT.x, DESERT.y, 1, { timeoutTicks: 120 });
    return { walked, at: sdk.client.read.getPlayer(), warning: sdk.client.queries.getWarning() };
  }, { maxTicks: 300 });
  assert.equal(result.walked.success, true, JSON.stringify(result.walked).slice(0, 400));
  assert.ok(result.at.y < GATE.y, `still north of the gate at ${result.at.x},${result.at.y}`);
  assert.equal(result.warning, null);
});

test("a script reads the open warning and answers it: No stays, Yes goes through", async (t) => {
  const bot = await scenario(t, { at: [3303, 3117, 0], inventory: ["Shantay pass"] });
  const { result } = await bot.run(async (sdk) => {
    const { read, queries, write, actions } = sdk.client;
    const ask = async () => {
      write.interactLoc(GATE.x, GATE.y, GATE.id, "Go-through");
      await actions.waitForCondition(() => queries.getWarning(), 15);
      return queries.getWarning();
    };
    const none = await actions.answerWarning(true);
    const first = await ask();
    const no = await actions.answerWarning(false);
    const stayed = read.getPlayer().y;
    await ask();
    const yes = await actions.answerWarning(true);
    await actions.waitForCondition(() => read.getPlayer().y < GATE.y, 15);
    return { none, first, no, stayed, yes };
  }, { maxTicks: 200 });
  assert.equal(result.none.reason, "not_open");
  assert.equal(result.first.warning, SHANTAY_WARNING);
  assert.equal(result.first.question, true);
  assert.equal(result.no.success, true, JSON.stringify(result.no));
  assert.equal(result.stayed, 3117);
  assert.equal(result.yes.success, true, JSON.stringify(result.yes));
});

// The Lumbridge Swamp Caves are dark: insects bite a player without a light to death. Their hole warns only a player without a tinderbox.
const SWAMP_HOLE = [3169, 3173, 0];
const CAVE = { x: 3167, y: 9573 };
const intoTheCave = async (t, inventory, equipment = []) => {
  const bot = await scenario(t, { at: SWAMP_HOLE, inventory, equipment });
  bot.player.setAttribute("lumbridge-swamp-caves:roped", true); // the rope is tied
  bot.player.getPacketSender().sendVarbit(279, 1);
  const { result } = await bot.run(async (sdk) => {
    const walked = await sdk.client.actions.walkTo(CAVE.x, CAVE.y, 2, { timeoutTicks: 60 });
    return { walked, at: sdk.client.read.getPlayer(), warning: sdk.client.queries.getWarning() };
  }, { maxTicks: 200 });
  return result;
};

test("walkTo does not go into the dark swamp caves without a light", async (t) => {
  const result = await intoTheCave(t, []);
  assert.equal(result.walked.success, false, JSON.stringify(result.walked).slice(0, 400));
  assert.ok(result.at.y < 6400, `in the cave at ${result.at.x},${result.at.y}`);
  assert.equal(result.warning, null, "the screen is closed");
});

test("an unlit light does not count, a lit one does", async (t) => {
  assert.equal((await intoTheCave(t, ["Unlit torch"])).walked.success, false);
  const lit = await intoTheCave(t, ["Lit torch"]);
  assert.equal(lit.walked.success, true, JSON.stringify(lit.walked).slice(0, 400));
  assert.ok(lit.at.y > 6400);
});

// Darkness.plugin.js: these light a dark place from the pack as well as worn. None but the helmet's has an Extinguish option.
for (const [name, id, wearable = true] of [["Mining helmet", 5013], ["Kandarin headgear 1", 13137], ["Bruma torch", 20720],
  ["Jar of Light", 34030, false], ["Clue compass", 30363], ["Firemaking cape", 9804], ["Max cape", 13342]]) {
  test(`${name}: a light in the pack${wearable ? ", and worn" : ""}`, async (t) => {
    const held = [{ item: id, amount: 1 }];
    for (const [inventory, equipment] of wearable ? [[held, []], [[], held]] : [[held, []]]) {
      const result = await intoTheCave(t, inventory, equipment);
      assert.equal(result.walked.success, true, JSON.stringify(result.walked).slice(0, 400));
      assert.ok(result.at.y > 6400, `still outside at ${result.at.x},${result.at.y}`);
    }
  });
}

// A charged abyssal lantern lights a dark place only when worn.
test("Abyssal lantern: a light that works only when worn does not count in the pack", async (t) => {
  const packed = await intoTheCave(t, [{ item: 26824, amount: 1 }]);
  assert.equal(packed.walked.success, false, JSON.stringify(packed.walked).slice(0, 400));
  assert.ok(packed.at.y < 6400);
  const worn = await intoTheCave(t, [], [{ item: 26824, amount: 1 }]);
  assert.equal(worn.walked.success, true, JSON.stringify(worn.walked).slice(0, 400));
  assert.ok(worn.at.y > 6400);
});

// The bot keeps its own list, as a client could: every item of the cache, carried and worn, against the server's rule.
test("the bot's light check agrees with the server's rule, item by item", async (t) => {
  const bot = await scenario(t, { at: SWAMP_HOLE });
  const { result } = await bot.run(async (sdk) => {
    const Darkness = require("../plugins/world/Darkness.plugin");
    const { PlayerActions } = require("../plugins/player-sdk/runtime/PlayerActions.PlayerSdk");
    const container = (items) => ({ getItems: () => items });
    const wrong = [];
    let lights = 0;
    for (let id = 1; id < 40000; id++) {
      if (!sdk.data.item(id)) continue;
      for (const where of ["pack", "worn"]) {
        const pack = where === "pack" ? [id] : [];
        const worn = where === "worn" ? [id] : [];
        const items = (ids) => ids.map((held) => ({ getId: () => held }));
        // A cape's perk is asked of its slot, so the worn item sits there.
        const equipment = [];
        for (const item of items(worn)) equipment[1] = item;
        const server = Darkness.hasLightSource({ getInventory: () => container(items(pack)), getEquipment: () => container(equipment) });
        const read = { getInventory: () => pack.map((held) => ({ id: held })), getEquipment: () => worn.map((held) => ({ id: held })) };
        const client = { read, queries: { wildernessLevelAt: () => 0 } };
        const agrees = PlayerActions.prototype._agreesTo.call({ sdk: { client, data: sdk.data } }, { warning: 13 }, {}, {});
        if (server) lights++;
        if (server !== agrees) wrong.push(`${id} ${sdk.data.item(id).name} ${where}: server ${server}, bot ${agrees}`);
      }
    }
    return { wrong, lights };
  }, { maxTicks: 50 });
  assert.deepEqual(result.wrong, []);
  // Guards a sweep that found nothing to compare. Combined max capes are no light (#11404).
  assert.ok(result.lights > 60, `the server's rule answered for ${result.lights} lights`);
});

test("a lit bug lantern is no light, carried or worn", async (t) => {
  assert.equal((await intoTheCave(t, [{ item: 7053, amount: 1 }])).walked.success, false);
  assert.equal((await intoTheCave(t, [], [{ item: 7053, amount: 1 }])).walked.success, false);
});
