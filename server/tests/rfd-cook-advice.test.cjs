// Run after `yarn build`: node --test tests/rfd-cook-advice.test.cjs
// The Cook's advice while Pirate Pete is inspected but not freed: real plugins, talk and menu packets. Live: rsprox.com
// c6cf251c9fa64c5181db7ffb1577348e (t26118-t26188, t27501-t27572) and bc569379cf424414a50ea90176dae961 (t800-t897, t2428-t2519).
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const COOK = 4626;
const FIRST = ["Protecting the Dwarf", "Protecting the Goblins", "Protecting the Pirate", "More..."];
const TIME_BUBBLE = "PLAYER: Gah! This time travel stuff makes my head hurt!";
const ASK = "PLAYER: So... I don't suppose you can remember exactly how I defeated him can you?";

before(async () => {
  h.key = "recipe_for_disaster";
  await h.setup([[3208, 3214]], { definitions: true });
});
after(() => h.teardown());

/** What is said to the Cook with Pete inspected, answering the menus with `picks`. */
async function advice(t, picks, { talkedBefore = true, items = [] } = {}) {
  const f = h.actor(t, { at: [3208, 3214, 0], done: ["cooks_assistant"], stage: 4, items, attributes: {
    "recipe-for-disaster:feast-seen": true, "recipe-for-disaster:pirate-state": 16,
    ...(talkedBefore ? { "recipe-for-disaster:timebubble-exposition": true } : {}) } });
  const said = await h.converse(f, () => h.talk(f, h.spawn(f, COOK, [3209, 3214, 0])), picks);
  return { said, menus: said.filter((line) => line.startsWith("MENU")).map((line) => line.replace(/^MENU\[.*?\]: /, "").split("|")) };
}

test("More... and Previous... turn the pages, and every topic answers", async (t) => {
  const { menus } = await advice(t, ["More...", "More...", "Previous...", "Previous..."]);
  const second = ["Previous...", "Protecting the Lumbridge Guide", "Protecting Evil Dave", "Protecting the Ogre", "More..."];
  assert.deepEqual(menus, [FIRST, second, ["Previous...", "Protecting Sir Amik Varze", "Protecting the Monkey", "Defeating the Culinaromancer"], second, FIRST]);
  for (const [path, answer] of [
    [["Protecting the Dwarf"], /time paradox/], [["Protecting the Goblins"], /time paradox/],
    [["More...", "Protecting Evil Dave"], /time paradox/], [["More...", "More...", "Protecting the Monkey"], /time paradox/],
    [["More...", "More...", "Defeating the Culinaromancer"], /AWESOME/],
  ]) assert.ok((await advice(t, path)).said.some((line) => answer.test(line)), path.join(" > "));
});

test("the pirate's topic is still the fishcake recipe, then the ingredients", async (t) => {
  const recipe = (await advice(t, ["Protecting the Pirate", "Where do I get Breadcrumbs?", "More...", "Thanks!"])).said;
  assert.ok(recipe.includes("Cook: Apparently you need Ground Cod, Ground Kelp, Ground Giant Crab Meat and Breadcrumbs."));
  assert.equal(recipe.at(-1), "Cook: No problem!");
  assert.equal(recipe.filter((line) => line.startsWith("PLAYER: I can't quite remember")).length, 1);
  const { GROUND_COD, GROUND_KELP, GROUND_GIANT_CRAB_MEAT, BREADCRUMBS } = h.core.ItemIdentifiers;
  const ready = (await advice(t, ["Protecting the Pirate"], { items: [GROUND_COD, GROUND_KELP, GROUND_GIANT_CRAB_MEAT, BREADCRUMBS] })).said;
  assert.ok(ready.includes("PLAYER: I have all the ingredients for fishcakes!"));
  assert.match(ready.at(-1), /it really IS that easy!$/);
});

test("the time-bubble talk plays once and goes straight on to the menu", async (t) => {
  const first = await advice(t, [], { talkedBefore: false });
  assert.equal(first.said[first.said.indexOf(TIME_BUBBLE) + 1], ASK);
  assert.deepEqual(first.menus, [FIRST]);
  assert.equal((await advice(t, [])).said.includes(TIME_BUBBLE), false);
});

// Transcript:Cook (Lumbridge), "after-recipe-for-disaster": at his real spawn (3209,3215),
// a player finished with both quests gets the after-feast talk, not the pre-quest greetings.
test("after Recipe for Disaster the Cook gives his after-feast talk", async (t) => {
  const f = h.actor(t, { at: [3208, 3215, 0], done: ["cooks_assistant", "recipe_for_disaster"], stage: h.quest().completionValue });
  const said = await h.converse(f, () => h.talk(f, h.spawn(f, COOK, [3209, 3215, 0])), ["Do you have any other quests for me?"]);
  assert.equal(said[0], "Cook: You were seriously great when you defeated the Culinaromancer! I can't believe I nearly caused all of those people to be killed!");
  assert.ok(said.some((line) => line.startsWith("MENU") && line.includes("Could you give me some cooking advice?")), said.join(" | "));
  assert.ok(said.some((line) => line.includes("I don't have anything for you to do right now, sorry.")), said.join(" | "));
});
