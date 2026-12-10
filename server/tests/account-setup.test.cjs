// Run after `yarn build`: node --test tests/account-setup.test.cjs
//
// One account format for every bot (plugins/player-scripts/AccountSetup.PlayerScripts.js): checked
// whole before anything changes, then applied to a player in a real headless world.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");
const { planSetup, applySetup, describeSetup } = require("../plugins/player-scripts/AccountSetup.PlayerScripts");
const QuestRuntime = require("../plugins/quests/QuestRuntime");

test("an account setup sets skills, items, bank, quests, spellbook and location", async (t) => {
  const s = await scenario(t, { at: [3222, 3218] });
  const { core, player } = s;
  const quest = QuestRuntime.getRegisteredQuests().find((q) => q.questPoints > 0);
  const plan = applySetup(player, {
    skills: { woodcutting: 30, attack: { xp: 1_000_000 } },
    inventory: ["Bronze axe", ["Coins", 500], { item: "Logs", slot: 27 }],
    equipment: ["Rune scimitar"],
    bank: [["Lobster", 20]],
    quests: { [quest.name]: "complete" },
    spellbook: "ancient",
    runEnergy: 50,
    location: [3210, 3424, 0],
    replace: ["inventory"],
  }, core);
  const skills = player.getSkillManager();
  assert.equal(skills.getMaxLevel(core.Skill.WOODCUTTING), 30);
  assert.equal(skills.getExperience(core.Skill.ATTACK), 1_000_000);
  assert.equal(skills.getMaxLevel(core.Skill.ATTACK), core.SkillManager.getLevelForExperience(1_000_000));
  const inventory = player.getInventory();
  const names = inventory.getItems().filter((item) => item && item.getId() > 0).map((item) => item.getDefinition().getName());
  assert.deepEqual(names.sort(), ["Bronze axe", "Coins", "Logs"]);
  assert.equal(inventory.getItems()[27].getDefinition().getName(), "Logs");
  assert.equal(player.getEquipment().getItems()[3].getDefinition().getName(), "Rune scimitar");
  assert.ok(player.getBank(0).getItems().some((item) => item?.getId() > 0 && item.getDefinition().getName() === "Lobster" && item.getAmount() === 20));
  assert.equal(quest.isComplete(player), true);
  assert.equal(player.getAttribute(QuestRuntime.QUEST_POINTS_ATTRIBUTE), quest.questPoints);
  assert.equal(String(player.getSpellbook()), String(core.MagicSpellbook.ANCIENT));
  assert.equal(player.getLocation().getX(), 3210);
  assert.match(describeSetup(plan), /2 skills.*3 inventory items \(replaced\).*1 quests.*location 3210,3424,0.*spellbook/);

  // Completing a quest twice does not count its points twice; resetting takes them back.
  applySetup(player, { quests: { [quest.name]: "complete" } }, core);
  assert.equal(player.getAttribute(QuestRuntime.QUEST_POINTS_ATTRIBUTE), quest.questPoints);
  applySetup(player, { quests: { [quest.name]: "reset" } }, core);
  assert.equal(player.getAttribute(QuestRuntime.QUEST_POINTS_ATTRIBUTE), 0);
});

test("a setup that cannot be applied whole is refused before anything changes", async (t) => {
  const s = await scenario(t, {});
  const { core, player } = s;
  const before = player.getSkillManager().getMaxLevel(core.Skill.MINING);
  for (const [setup, error] of [
    [{ skills: { mining: 50 }, inventory: ["No such item at all"] }, /No item named/],
    [{ skills: { cooking: 120 } }, /level 1-99/],
    [{ skills: { flying: 5 } }, /No skill flying/],
    [{ equipment: ["Logs"] }, /cannot be worn/],
    [{ inventory: [["Bronze axe", 2]] }, /does not stack/],
    [{ quests: { "Not a real quest name": "complete" } }, /No quest/],
    [{ spellbook: "druidic" }, /No spellbook/],
    [{ location: [3222, 99999] }, /location/],
    [{ replace: ["skills"] }, /replace takes/],
    [{ wealth: 1 }, /Unknown setup fields: wealth/],
  ]) {
    assert.throws(() => applySetup(player, setup, core), error);
  }
  assert.equal(player.getSkillManager().getMaxLevel(core.Skill.MINING), before);
  assert.ok(planSetup({ inventory: Array.from({ length: 28 }, () => "Logs") }, core));
});
