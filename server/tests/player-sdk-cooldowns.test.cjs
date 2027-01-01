// Run after `yarn build`: node --test tests/player-sdk-cooldowns.test.cjs
//
// When the SDK says the next bite or dose can go down, against when the server lets it.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");

for (const [kind, item] of [["potion", "Saradomin brew(4)"], ["food", "Shark"]]) {
  test(`${kind}: clicked as soon as it is off cooldown, one goes down every three ticks, none in vain`, async (t) => {
    const s = await scenario(t, { at: [3094, 3492], skills: { hitpoints: 99 }, inventory: Array(8).fill(item) });
    s.player.setHitpoints(10);
    const clicks = [];
    const taken = [];
    await s.run(async (sdk) => {
      const { read, queries, write, actions } = sdk.client;
      const doses = () => JSON.stringify(read.getInventory().map(({ id }) => id));
      let before = doses();
      for (let tick = 0; tick < 11; tick++) {
        if (doses() !== before) { taken.push(read.tick()); before = doses(); }
        if (!queries.onCooldown(read.self(), kind)) { clicks.push(read.tick()); write.useItem(read.getInventory()[0].slot, 1); }
        await actions.waitForTicks(1);
      }
    }, { maxTicks: 40 });
    assert.ok(taken.length >= 4, `only ${taken.length} went down`);
    for (let index = 1; index < taken.length; index++) assert.equal(taken[index] - taken[index - 1], 3);
    assert.ok(clicks.length - taken.length <= 1, `${clicks.length} clicks for ${taken.length}`);
  });
}

test("runes spent on a spell are not a bite: food is ready right after a cast", async (t) => {
  const s = await scenario(t, { at: [3094, 3492], skills: { magic: 99 }, inventory: ["Shark", "Law rune", ["Air rune", 3], "Fire rune"] });
  let spent = false;
  const run = await s.run(async (sdk) => {
    const { read, queries, write, actions } = sdk.client;
    const has = (name) => read.getInventory().some((item) => item.name === name);
    write.spellOnTarget("Varrock Teleport");
    for (let tick = 0; tick < 6 && !spent; tick++) {
      await actions.waitForTicks(1);
      spent = !has("Law rune");
      if (spent) assert.equal(queries.onCooldown(read.self(), "food"), false);
    }
  }, { maxTicks: 20 });
  assert.ok(run.reached, run.why);
  assert.ok(spent, "the spell was cast");
});

test("a bite in the same turn as Vengeance still counts: its runes don't hide it", async (t) => {
  const s = await scenario(t, { at: [3094, 3492], skills: { magic: 99, defence: 99, hitpoints: 99 }, inventory: ["Shark", "Shark", ["Astral rune", 4], ["Death rune", 2], ["Earth rune", 10]] });
  s.player.setSpellbook(s.core.MagicSpellbook.LUNAR);
  s.player.setHitpoints(50);
  let ready = null;
  const run = await s.run(async (sdk) => {
    const { read, queries, write, actions } = sdk.client;
    const count = (name) => read.getInventory().filter((item) => item.name === name).length;
    write.useItem(read.getInventory()[0].slot, 1);
    write.spellOnTarget("Vengeance");
    await actions.waitForTicks(1);
    assert.deepEqual([count("Shark"), count("Astral rune")], [1, 0], "both went through");
    ready = !queries.onCooldown(read.self(), "food");
  }, { maxTicks: 20 });
  assert.ok(run.reached, run.why);
  assert.equal(ready, false);
});
