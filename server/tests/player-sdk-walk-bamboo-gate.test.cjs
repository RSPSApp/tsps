// Run from server/: node --test tests/player-sdk-walk-bamboo-gate.test.cjs
//
// Ape Atoll: the Bamboo Gate (4787, 4788) opens to a player in monkey form and, after Monkey Madness II, to a human
// (MonkeyMadnessI.Quest.js, passBambooGate). The planner only knew the second: "needs Open Bamboo Gate (quest Monkey Madness II)".
"use strict";
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");

const SOUTH = [2721, 2763, 0], NORTH = [2721, 2770, 0];
const NINJA = 4024;
const GREEGREES = [NINJA, 4025, 4026, 4027, 4028, 4029, 4030, 4031, 19525];
const QUESTS = { "Monkey Madness I": 6 };

const walk = async (bot, [x, y], equip = null) => {
  const { result, why } = await bot.run(async (sdk) => {
    if (equip) {
      const put = await sdk.client.actions.equipItem(equip);
      if (!put.success) return { walked: put };
      await sdk.client.actions.waitForTicks(3);
    }
    const walked = await sdk.client.actions.walkTo(x, y, 0, { timeoutTicks: 80 });
    const me = sdk.client.read.getPlayer();
    return { walked, at: [me.x, me.y] };
  }, { maxTicks: 140 });
  assert.ok(result, why);
  return result;
};

test("in monkey form walkTo goes through the gate and back", async (t) => {
  const bot = await scenario(t, { at: SOUTH, quests: QUESTS, inventory: [{ id: NINJA, amount: 1 }] });
  const there = await walk(bot, NORTH, NINJA);
  assert.equal(there.walked.success, true, `walked: ${JSON.stringify(there.walked).slice(0, 700)}`);
  assert.deepEqual(there.at, NORTH.slice(0, 2));
  const back = await walk(bot, SOUTH);
  assert.equal(back.walked.success, true, `walked: ${JSON.stringify(back.walked).slice(0, 700)}`);
  assert.deepEqual(back.at, SOUTH.slice(0, 2));
});

test("Hold, the option equipItem puts a greegree on with, is only ever on something worn", () => {
  const { CacheDefinitions } = require("../dist/plugins/PluginManager").PluginManager.getCoreApi();
  const { ItemDefinition } = require("../dist/game/definition/ItemDefinition");
  const held = [];
  for (let id = 0; id < 40000; id++) if ((CacheDefinitions.getItem(id)?.inventoryActions ?? []).some((o) => /^hold$/i.test(o ?? ""))) held.push(id);
  assert.ok(held.includes(NINJA), "the greegrees");
  const loose = held.filter((id) => !ItemDefinition.forId(id)?.getEquipmentType?.()?.getSlot || ItemDefinition.forId(id).getEquipmentType().getSlot() < 0);
  assert.deepEqual(loose.map((id) => CacheDefinitions.getItem(id).name + " " + id), []);
});

test("with the greegree carried, not worn, it says so and is not sent to the gate", async (t) => {
  const { walked, at } = await walk(await scenario(t, { at: SOUTH, quests: QUESTS, inventory: [{ id: NINJA, amount: 1 }] }), NORTH);
  assert.equal(walked.reason, "needs_requirements", `walked: ${JSON.stringify(walked).slice(0, 700)}`);
  assert.match(walked.message, /Open Bamboo Gate/);
  assert.deepEqual(at, SOUTH.slice(0, 2));
});

test("every greegree opens the way in the route data, both ways, and the sequel's own rows stay", () => {
  const rows = require("../plugins/agent/data/transports.json").transports.transports.filter((row) => row[2] === "Open Bamboo Gate");
  const worn = GREEGREES.map((id) => `WORN_${id}=1`).join("|");
  assert.deepEqual(rows.filter((row) => row[3] === 4788).map((row) => [row[0], row[1], row[5]]), [
    [[2721, 2765, 0], [2721, 2767, 0], worn], [[2721, 2767, 0], [2721, 2765, 0], worn],
  ]);
  assert.deepEqual(rows.filter((row) => row[3] === 4787).map((row) => row[6]), ["Monkey Madness II", "Monkey Madness II"]);
});
