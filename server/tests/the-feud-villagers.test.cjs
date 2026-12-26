// Run after `yarn build`: node --test tests/the-feud-villagers.test.cjs
// Pollnivneach's villagers once The Feud is over, with the real world, cache and client clicks
// (plugins/quests/thefeud/Villagers.TheFeud.js; https://oldschool.runescape.wiki/w/Villager).
const assert = require("node:assert/strict");
const { test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const { scenario } = require("./helpers/scenario.cjs");
const { PluginManager } = require("../dist/plugins/PluginManager");

const VILLAGER = 6139;
const GLANCES = "Your blow only glances off the villager's head.";
const OUT = "You smack the villager over the head and render them unconscious.";

const experience = (s) => s.player.getSkillManager().getExperience(s.core.Skill.THIEVING);
const coins = (s) => s.player.getInventory().getAmount(s.core.ItemIdentifiers.COINS);
const said = (s) => s.sdk.client.read.getChat().map((line) => line.text);

async function town(t, setup = {}) {
  const s = await scenario(t, { at: [3361, 2976, 0], skills: { thieving: 30, hitpoints: 40 }, quests: { "The Feud": "complete" }, equipment: ["Oak blackjack"], ...setup });
  s.sdk.client.read.getNearbyNpcs(); // the client watches what comes into view from its first look on
  const npc = s.core.NPC.create(VILLAGER, new s.core.Location(3362, 2976, 0));
  s.core.World.getNpcs().add(npc, true);
  npc.setNeedsPlacement(false);
  npc.getMovementCoordinator().setRadius(0);
  t.after(() => s.core.World.getNpcs().remove(npc));
  await s.ticks(2);
  return { s, npc, click: (option) => s.sdk.client.write.interactNpc(npc.getIndex(), option) };
}

test("after the quest: Lure, Knock-Out for 8 experience, then pockets of 5 coins for none", async (t) => {
  const { s, npc, click } = await town(t);
  const pets = [];
  PluginManager.createApi("FeudVillagersTest").onCustomEvent("pets:skilling-roll", (event) => { if (event.player === s.player) pets.push(event.petBase); });
  click("Lure");
  await s.ticks(1);
  for (let line = 0; line < 12 && npc.getFollowing() !== s.player; line++) {
    s.sdk.client.write.continueDialog();
    await s.ticks(1);
  }
  assert.equal(npc.getFollowing(), s.player, "lured");

  const had = experience(s);
  for (let swing = 0; swing < 40 && !said(s).includes(OUT); swing++) {
    click("Knock-Out");
    await s.ticks(2);
  }
  assert.ok(said(s).includes(OUT), JSON.stringify(said(s).slice(-4)));
  assert.equal(experience(s), had + 8);
  for (const purse of [5, 10]) {
    click("Pickpocket");
    await s.ticks(4);
    assert.equal(coins(s), purse);
  }
  assert.equal(experience(s), had + 8, "no experience for the pocket");
  assert.deepEqual(pets, [257211, 257211]);

  await s.ticks(12);
  click("Pickpocket");
  await s.ticks(8);
  assert.equal(coins(s), 10, "awake again: caught");
  assert.ok(said(s).includes("You fail to pick the villager's pocket."));
});

test("Knock-Out needs a blackjack in hand", async (t) => {
  const { s, click } = await town(t, { equipment: [] });
  click("Knock-Out");
  await s.ticks(2);
  assert.equal(said(s).at(-1), "You need to equip a blackjack to do this.");
  assert.ok(!said(s).includes(GLANCES) && !said(s).includes(OUT));
});
