// scripts/bot-catalog.cjs: the bot scripts and shipped plans with no world running (/host's Bots tab while its world
// is off). Run after `yarn build`.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { catalog } = require("../scripts/bot-catalog.cjs");

test("lists every script with its parameters, the shipped and solo plans, and the default startup plans", () => {
  const data = catalog();
  const scripts = new Map(data.scripts.map((script) => [script.id, script]));
  for (const id of ["gather", "train_combat", "pvp_fighter", "castle_wars", "living_world"]) assert.ok(scripts.has(id), id);
  assert.ok(scripts.get("pvp_fighter").params.kit.choices.length > 1, "parameters that read game data are filled in");
  const plans = new Map(data.plans.map((plan) => [plan.id, plan]));
  assert.equal(plans.get("castle-wars").source, "default");
  assert.equal(plans.get("gather_solo").solo, true);
  assert.ok(data.plans.every((plan) => plan.source === "default" || plan.source === "solo"), "never this machine's saved plans");
  for (const id of data.startup) assert.ok(plans.has(id), `startup plan ${id} is shipped`);
  assert.ok(data.triggers.length > 0);
  assert.deepEqual(data.categories, ["skilling", "combat", "quests", "minigames", "world", "tools"]);
});
