// Run after `yarn build`: node --test tests/account-setup.test.cjs
//
// One account format for every bot (plugins/accounts/setup/Setup.AccountSetup.js): checked
// whole before anything changes, then applied to a player in a real headless world.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");
const { planSetup, applySetup, describeSetup } = require("../plugins/accounts/setup/Setup.AccountSetup");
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

test("a setup sets boosts, noted items, energy, run, auto-retaliate, skull and plugin attributes", async (t) => {
  const s = await scenario(t, { at: [3222, 3218] });
  const { core, player } = s;
  const plan = applySetup(player, {
    skills: { strength: 99 },
    boosts: { strength: 118 },
    inventory: [{ item: "Lobster", amount: 50, noted: true }],
    specialEnergy: 50, running: true, autoRetaliate: false, skull: "white",
    attributes: { "agent-test:flag": true },
    replace: "all",
  }, core);
  const skills = player.getSkillManager();
  assert.equal(skills.getMaxLevel(core.Skill.STRENGTH), 99);
  assert.equal(skills.getCurrentLevel(core.Skill.STRENGTH), 118);
  const lobster = player.getInventory().getItems().find((item) => item?.getId() > 0);
  assert.equal(lobster.getAmount(), 50);
  assert.equal(lobster.getDefinition().isNoted?.() ?? lobster.getDefinition().noted, true);
  assert.equal(player.getSpecialPercentage(), 50);
  assert.equal(player.isRunningReturn(), true);
  assert.equal(player.autoRetaliateReturn(), false);
  assert.ok(player.getSkullTimer() > 0);
  assert.equal(player.getAttribute("agent-test:flag"), true);
  assert.equal(plan.replace.size, 3, '"all" empties inventory, equipment and bank');
  assert.match(describeSetup(plan), /1 boosts.*1 attributes/);
  applySetup(player, { skull: false, attributes: { "agent-test:flag": null } }, core);
  assert.equal(player.getSkullTimer(), 0);
  assert.equal(player.getAttribute("agent-test:flag") ?? null, null);
  for (const [setup, error] of [
    [{ boosts: { strength: 300 } }, /boosts/], [{ skull: "blue" }, /skull/], [{ running: "yes" }, /running/],
    [{ bank: [{ item: "Lobster", noted: true }] }, /only inventory/], [{ attributes: [1] }, /attributes/],
  ]) assert.throws(() => planSetup(setup, core), error);
});

test("account setup (bot_script run with setup, sdk.plan.setup) works on any online player, not only bots", async (t) => {
  const s = await scenario(t, { at: [3222, 3218] });
  const { core, player } = s;
  const event = { action: "setup", username: player.getUsername(), setup: { location: [3210, 3424, 0], inventory: ["Bronze axe"] } };
  core.PluginManager.emitCustomEvent("bot-scripts:control", event);
  assert.equal(event.error, undefined);
  assert.match(event.result.applied, /1 inventory items.*location 3210,3424,0/);
  const missing = { action: "setup", username: "nobody-here", setup: {} };
  core.PluginManager.emitCustomEvent("bot-scripts:control", missing);
  assert.match(missing.error, /No player named nobody-here/);
});

test("a setup heals and cures, and starts or ends poison, venom, disease and antipoison", async (t) => {
  const s = await scenario(t, { at: [3222, 3218] });
  const { core, player } = s;
  const skills = player.getSkillManager();
  applySetup(player, { skills: { attack: 60, hitpoints: 70, prayer: 50 } }, core);
  skills.setCurrentLevel(core.Skill.ATTACK, 10, false);
  player.setHitpoints(5);
  player.setSpecialPercentage(0);
  applySetup(player, { venom: true, disease: 3 }, core);
  assert.equal(player.isVenomed(), true);
  applySetup(player, { heal: true }, core);
  assert.equal(skills.getCurrentLevel(core.Skill.ATTACK), 60);
  assert.equal(player.getHitpoints(), 70);
  assert.equal(skills.getCurrentLevel(core.Skill.PRAYER), 50);
  assert.equal(player.getSpecialPercentage(), 100);
  assert.equal(player.getPoisonDamage(), 0, "heal cures venom");
  const disease = { player };
  core.PluginManager.emitCustomEvent("disease:state", disease);
  assert.ok(!(disease.value > 0), "heal cures disease");

  applySetup(player, { poison: 6 }, core);
  assert.ok(player.isPoisoned() && !player.isVenomed());
  applySetup(player, { poison: false }, core);
  assert.equal(player.isPoisoned(), false);
  applySetup(player, { poisonImmunity: 360 }, core);
  assert.equal(player.getCombat().getPoisonClock().isRunning(), true);
  applySetup(player, { poison: 6 }, core);
  assert.equal(player.isPoisoned(), false, "antipoison keeps poison off");
  applySetup(player, { poisonImmunity: 0, cure: true }, core);
  assert.equal(player.getCombat().getPoisonClock().isRunning(), false);
  for (const [setup, error] of [[{ heal: 1 }, /heal/], [{ poison: 50 }, /poison/], [{ venom: 6 }, /venom/], [{ poisonImmunity: -1 }, /poisonImmunity/]]) {
    assert.throws(() => planSetup(setup, core), error);
  }
});

test("a setup turns the session godmode testing modes on and off, with no rights needed", async (t) => {
  const s = await scenario(t, {});
  const { core, player } = s;
  const skills = player.getSkillManager();
  const plan = applySetup(player, { godmode: { health: true, prayer: true, run: true, special: true } }, core);
  assert.match(describeSetup(plan), /godmode health on, prayer on, run on, special on/);
  for (const key of ["health", "prayer", "run-energy", "special"]) assert.equal(player.getAttribute(`admin:infinite-${key}`), true, key);
  assert.equal(skills.getCurrentLevel(core.Skill.HITPOINTS), skills.getMaxLevel(core.Skill.HITPOINTS));
  applySetup(player, { godmode: { health: false, run: false } }, core);
  assert.equal(player.getAttribute("admin:infinite-health"), null);
  assert.equal(player.getAttribute("admin:infinite-run-energy"), null);
  assert.equal(player.getAttribute("admin:infinite-prayer"), true);
  assert.throws(() => planSetup({ godmode: { flying: true } }, core), /godmode: flying/);
  assert.throws(() => planSetup({ godmode: { health: "yes" } }, core), /godmode: health/);
});

test("sdk.server and the account actions change an account the same way a setup does", async (t) => {
  const s = await scenario(t, {});
  const { core, player } = s;
  const Actions = require("../plugins/accounts/setup/Actions.AccountSetup");
  const { BotServer } = require("../plugins/player-sdk/Server.PlayerSdk");
  const server = new BotServer(core, player.getUsername(), player);

  const done = server.setup(player, { skills: { fishing: 40 }, inventory: [["Coins", 10]] });
  assert.equal(done.ok, true);
  assert.match(done.applied, /1 skills/);
  assert.equal(player.getSkillManager().getMaxLevel(core.Skill.FISHING), 40);
  const refused = server.setup(player, { skills: { fishing: 400 } });
  assert.equal(refused.ok, false);
  assert.match(refused.error, /level 1-99/);
  assert.equal(player.getSkillManager().getMaxLevel(core.Skill.FISHING), 40);

  // ensure tops up, remove takes out (by item or by slot), boosts set the current level.
  assert.equal(server.setup(player, { ensure: ["Tinderbox", ["Fishing bait", 20]] }).ok, true);
  assert.equal(server.setup(player, { ensure: [["Fishing bait", 15]] }).ok, true);
  assert.equal(player.getInventory().getAmount(590), 1);
  assert.equal(player.getInventory().getAmount(313), 20);
  assert.equal(server.setup(player, { remove: [["Fishing bait", 20], { slot: player.getInventory().getSlotForItemId(590) }] }).ok, true);
  assert.equal(player.getInventory().getAmount(590) + player.getInventory().getAmount(313), 0);
  assert.equal(server.setup(player, { boosts: { strength: 5 } }).ok, true);
  assert.equal(player.getSkillManager().getCurrentLevel(core.Skill.STRENGTH), 5);
  assert.equal(typeof server.provide, "undefined");
  // giveItem gives only what fits.
  Actions.clear(player, "inventory");
  assert.equal(Actions.giveItem(player, 1511, 40), 28);

  Actions.setGodmode(player, "health", true);
  assert.equal(Actions.godmode(player, "health"), true);
  Actions.setGodmode(player, "health", false);
  assert.equal(Actions.godmode(player, "health"), false);
});
