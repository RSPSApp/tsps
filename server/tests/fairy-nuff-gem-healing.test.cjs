// Run after `yarn build`: node --test tests/fairy-nuff-gem-healing.test.cjs
//
// Fairy Nuff heals for a cut gem before Fairytale I (Wiki: Fairy Nuff, "Healing service"). Real clicks on the real Nuff in
// Zanaris with every plugin loaded: the talk, the menu, the gem and the hitpoints.
const assert = require("node:assert/strict");
const { before, test } = require("node:test");
const { boot, scenario } = require("./helpers/scenario.cjs");
const { PluginManager } = require("../dist/plugins/PluginManager");

const AT = [2388, 4472];
/** Nuff's row in npc-spawns.json, but for her wandering. */
const NUFF = { id: 2968, x: 2388, y: 4470, z: 0, wanderRadius: 0 };
const MET = "quest.fairytale-i-growing-pains:nuff-met";

before(boot);

/**
 * Talks to Nuff once with `items`, hurt to 10 of 60 hitpoints, and answers her menus; what is left and the lines shown.
 * `agreed` runs with "All right." on the screen.
 */
async function healed(t, items, amount, { answer = "All right.", hitpoints = 10, agreed = null } = {}) {
  const s = await scenario(t, { at: AT, inventory: items, skills: { hitpoints: 60 } });
  s.player.setAttribute(MET, 1);
  s.sdk.client.read.getNearbyNpcs(); // the client watches what comes into view from its first look on
  const nuff = PluginManager.spawnNpc(NUFF, "FairyNuffTest");
  t.after(() => PluginManager.removeNpc(nuff));
  await s.ticks(2);
  s.player.setHitpoints(hitpoints);
  const lines = [];
  const run = await s.run(async (sdk) => {
    await sdk.client.actions.talkTo("Fairy Nuff");
    const queue = ["Yes, please. I need healing.", amount, answer];
    for (let i = 0; i < 40; i++) {
      const dialog = sdk.client.read.getDialog();
      if (!dialog) break;
      if (dialog.kind === "options") sdk.client.actions.clickDialogByText(queue.shift());
      else {
        lines.push(dialog.text);
        if (dialog.text === "All right.") agreed?.(s.player, nuff);
        sdk.client.write.continueDialog();
      }
      await sdk.client.actions.waitForTicks(1);
    }
  }, { maxTicks: 60 });
  assert.equal(run.reached, true, run.why);
  await s.ticks(1);
  const left = s.player.getInventory().getItems().filter((item) => item && item.getId() > 0).map((item) => item.getDefinition().getName());
  return { hitpoints: s.player.getHitpoints(), left, lines };
}

for (const [gem, amount, heals] of [
  ["Opal", "4 Hitpoints.", 4], ["Jade", "5 Hitpoints.", 5], ["Sapphire", "5 Hitpoints.", 5], ["Red topaz", "7 Hitpoints.", 7],
  ["Emerald", "7 Hitpoints.", 7], ["Ruby", "9 Hitpoints.", 9], ["Diamond", "11 Hitpoints.", 11],
]) {
  test(`${gem}: "All right." takes it and heals ${heals}, with no line about not having it`, async (t) => {
    const { hitpoints, left, lines } = await healed(t, [[gem, 1]], amount);
    assert.equal(hitpoints, 10 + heals);
    assert.deepEqual(left, []);
    assert.equal(lines.at(-1), "All right.", lines.join(" | "));
  });
}

test("one gem pays: of two the other stays, and of a price's two kinds the one she names first goes", async (t) => {
  const two = await healed(t, [["Ruby", 1], ["Ruby", 1]], "9 Hitpoints.");
  assert.deepEqual([two.hitpoints, two.left, two.lines.at(-1)], [19, ["Ruby"], "All right."]);
  const both = await healed(t, [["Jade", 1], ["Sapphire", 1]], "5 Hitpoints.");
  assert.deepEqual([both.hitpoints, both.left, both.lines.at(-1)], [15, ["Jade"], "All right."]);
});

for (const [who, agreed] of [
  ["the player", (player) => player.moveTo(player.getLocation().clone().add(20, 0))],
  ["Nuff", (player, nuff) => PluginManager.removeNpc(nuff)],
]) {
  test(`nothing is taken once ${who} has gone`, async (t) => {
    const { hitpoints, left } = await healed(t, [["Ruby", 1]], "9 Hitpoints.", { agreed });
    assert.deepEqual([hitpoints, left], [10, ["Ruby"]]);
  });
}

test("without the gem she refuses, and saying no keeps it", async (t) => {
  const uncut = await healed(t, [["Uncut ruby", 1], ["Diamond", 1]], "9 Hitpoints.");
  assert.equal(uncut.hitpoints, 10);
  assert.deepEqual(uncut.left, ["Uncut ruby", "Diamond"], "neither an uncut one nor another gem pays");
  assert.deepEqual(uncut.lines.slice(-2), ["You don't have a ruby to pay me!", "Whoops, sorry."]);

  const no = await healed(t, [["Ruby", 1]], "9 Hitpoints.", { answer: "On second thoughts, no thanks." });
  assert.equal(no.hitpoints, 10);
  assert.deepEqual(no.left, ["Ruby"]);
});

test("a healing stops at the player's own level", async (t) => {
  const { hitpoints, left } = await healed(t, [["Diamond", 1]], "11 Hitpoints.", { hitpoints: 55 });
  assert.equal(hitpoints, 60);
  assert.deepEqual(left, []);
});
