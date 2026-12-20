"use strict";

// A bot uses a lamp as a player does: Rub, then the skill on the experience reward interface (actions.chooseXpReward).

const test = require("node:test");
const assert = require("node:assert/strict");
const { scenario } = require("./helpers/scenario.cjs");

test("a lamp it cannot use yet: a level-30 lamp on Cooking 1 is refused with the level, and the lamp is kept", async (t) => {
  const s = await scenario(t, { at: [3222, 3218, 0], inventory: [[4447, 1]] });
  const r = await s.run(async (sdk) => { sdk.client.write.useItem(sdk.client.read.getInventory()[0].slot, "Rub"); return sdk.client.actions.chooseXpReward("cooking"); });
  assert.deepEqual([r.result?.reason, r.result?.minLevel], ["level", 30]);
  assert.equal(s.sdk.client.read.getInventory().some((i) => i.id === 4447), true);
});

test("a skill it has not unlocked: Sailing before Pandemonium is refused as locked, and the lamp is kept", async (t) => {
  const s = await scenario(t, { at: [3222, 3218, 0], inventory: [[2528, 1]] });
  const r = await s.run(async (sdk) => { sdk.client.write.useItem(sdk.client.read.getInventory()[0].slot, "Rub"); return sdk.client.actions.chooseXpReward("sailing"); });
  assert.equal(r.result?.reason, "locked", JSON.stringify(r.result ?? r));
  assert.equal(s.sdk.client.read.getInventory().some((i) => i.id === 2528), true);
});

test("rub an antique lamp and choose Cooking: the experience lands there and the lamp is used", async (t) => {
  const s = await scenario(t, { at: [3222, 3218, 0], inventory: [[11137, 1]] });
  const lamp = s.sdk.client.read.getInventory().find((i) => /antique lamp/i.test(i.name));
  assert.ok(lamp, "the lamp is carried");
  const xp = () => s.sdk.client.read.getSkills().find((k) => /cooking/i.test(k.name))?.experience ?? 0;
  const before = xp();
  const result = await s.run(async (sdk) => {
    const slot = sdk.client.read.getInventory().find((i) => /antique lamp/i.test(i.name)).slot;
    sdk.client.write.useItem(slot, "Rub");
    return sdk.client.actions.chooseXpReward("cooking");
  });
  assert.equal(result.result?.success, true, JSON.stringify(result.result ?? result));
  assert.ok(xp() > before, "cooking experience gained");
  assert.equal(s.sdk.client.read.getInventory().some((i) => /antique lamp/i.test(i.name)), false, "the lamp is gone");
  const none = await s.run(async (sdk) => sdk.client.actions.chooseXpReward("cooking", { timeoutTicks: 2 }));
  assert.equal(none.result?.reason, "not-open");
});
