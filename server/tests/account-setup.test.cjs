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
    [{ inventory: [{ item: "Bronze axe", amount: 2, slot: 0 }] }, /does not stack/],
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

test("account setup (bot_plan op run run with setup, sdk.plan.setup) works on any online player, not only bots", async (t) => {
  const s = await scenario(t, { at: [3222, 3218] });
  const { core, player } = s;
  const event = { action: "setup", username: player.getUsername(), setup: { location: [3210, 3424, 0], inventory: ["Bronze axe"] } };
  core.PluginManager.emitCustomEvent("bots:control", event);
  assert.equal(event.error, undefined);
  assert.match(event.result.applied, /1 inventory items.*location 3210,3424,0/);
  const missing = { action: "setup", username: "nobody-here", setup: {} };
  core.PluginManager.emitCustomEvent("bots:control", missing);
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

test("sdk.admin and the account actions change an account the same way a setup does", async (t) => {
  const s = await scenario(t, {});
  const { core, player } = s;
  const Actions = require("../plugins/accounts/setup/Actions.AccountSetup");
  const { ClientQueries } = require("../plugins/player-sdk/runtime/Queries.PlayerSdk");
  const server = new ClientQueries(core, player.getUsername(), player, { actor: "any" });
  // A script plays as a player does: account setup is the plan's and the agent MCP's, never a script's.
  const own = new ClientQueries(core, player.getUsername(), player);
  assert.throws(() => own.setup(player, { inventory: [["Coins", 1]] }), /plays as a player does/);

  const done = server.setup(player, { skills: { fishing: 40 }, inventory: [["Coins", 10]] });
  assert.equal(done.ok, true);
  assert.match(done.applied, /1 skills/);
  assert.equal(player.getSkillManager().getMaxLevel(core.Skill.FISHING), 40);
  // An online player's name works as a handle; an unknown one is refused, not applied to the wrong thing.
  assert.equal(server.setup(player.getUsername(), { inventory: [["Coins", 5]] }).ok, true);
  assert.equal(server.setup("No Such Player Online", { inventory: [["Coins", 5]] }).ok, false);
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

test("stackable items take their amount in every form, in the inventory and worn", async (t) => {
  const s = await scenario(t, {});
  const { core, player } = s;
  const arrows = (container) => container.getItems().filter((item) => item && item.getDefinition().getName() === "Dragon arrow").reduce((sum, item) => sum + item.getAmount(), 0);
  applySetup(player, { inventory: [["Dragon arrow", 500]], replace: ["inventory"] }, core);
  assert.equal(arrows(player.getInventory()), 500, "the [name, amount] pair");
  applySetup(player, { inventory: [{ item: "Dragon arrow", amount: 700 }], replace: ["inventory"] }, core);
  assert.equal(arrows(player.getInventory()), 700, "the { item, amount } object");
  applySetup(player, { inventory: [{ item: "Dragon arrow", amount: 100 }] }, core);
  assert.equal(arrows(player.getInventory()), 800, "added to a stack already there");
  applySetup(player, { ensure: [["Dragon arrow", 5000]] }, core);
  assert.equal(arrows(player.getInventory()), 5000, "ensure tops the stack up");
  applySetup(player, { equipment: [{ item: "Dragon arrow", amount: 3000 }] }, core);
  assert.equal(arrows(player.getEquipment()), 3000, "worn ammo");
});

test("an account setup changes the character's looks: gender, kits and colours", async (t) => {
  const s = await scenario(t, {});
  const { core, player } = s;
  const A = core.Appearance;
  const look = () => player.getAppearance().getLook();
  const plan = applySetup(player, { appearance: { kits: { hair: 5, torso: 20 }, colors: { skin: 7, hair: 9 } } }, core);
  assert.equal(look()[A.HEAD], 5);
  assert.equal(look()[A.CHEST], 20);
  assert.equal(look()[A.LEGS], 38, "kits not named stay as they were");
  assert.equal(look()[A.SKIN_COLOUR], 7);
  assert.equal(look()[A.HAIR_COLOUR], 9);
  assert.match(describeSetup(plan), /appearance/);

  // A list is in the character designer's order; a new gender first restores that gender's defaults.
  applySetup(player, { appearance: { gender: "female", kits: [48, -1, 57, 65, 68, 77, 80], colors: [1, 2, 3, 4, 5] } }, core);
  assert.equal(look()[A.GENDER], 1);
  assert.deepEqual([A.HEAD, A.BEARD, A.CHEST, A.ARMS, A.HANDS, A.LEGS, A.FEET].map((i) => look()[i]), [48, -1, 57, 65, 68, 77, 80]);
  assert.deepEqual([A.HAIR_COLOUR, A.TORSO_COLOUR, A.LEG_COLOUR, A.FEET_COLOUR, A.SKIN_COLOUR].map((i) => look()[i]), [1, 2, 3, 4, 5]);
  applySetup(player, { appearance: { gender: 0 } }, core);
  assert.equal(look()[A.GENDER], 0);
  assert.equal(look()[A.HEAD], 3, "male defaults come back with the gender");

  for (const [appearance, error] of [
    [{ gender: "robot" }, /gender is male, female/],
    [{ kits: { tail: 1 } }, /kits has hair, beard/],
    [{ kits: [1, 2] }, /list has 7 values/],
    [{ colors: { skin: 99 } }, /colors\.skin is a whole number 0-13/],
    [{ hair: 1 }, /unknown hair/],
  ]) assert.throws(() => planSetup({ appearance }, core), error);
});

test("an NPC's hitpoints can be set for testing a phase: sdk.admin (MCP code only) and ::sethp", async (t) => {
  const s = await scenario(t, { at: [3222, 3218] });
  const { core, player } = s;
  const { ClientQueries } = require("../plugins/player-sdk/runtime/Queries.PlayerSdk");
  const loc = player.getLocation();
  const npc = new core.NPC(3029, loc.transform(2, 0));
  core.World.getNpcs().add(npc, true);
  npc.setNeedsPlacement(false);
  const max = npc.getMaxHitpoints();
  assert.ok(max > 3);

  const any = new ClientQueries(core, player.getUsername(), player, { actor: "any" });
  const set = any.setNpcHitpoints(npc.getIndex(), 3);
  assert.deepEqual([set.ok, set.hitpoints, set.max], [true, 3, max]);
  assert.equal(npc.getHitpoints(), 3);
  assert.equal(any.setNpcHitpoints(npc.getIndex(), max + 1).ok, false, "above its maximum is refused");
  assert.equal(any.setNpcHitpoints(npc.getIndex(), 0).ok, false, "0 would kill it: hit it instead");
  assert.equal(any.setNpcHitpoints(999999, 5).ok, false, "no such NPC");
  assert.equal(npc.getHitpoints(), 3);

  // A script plays as a player does: it may not change an NPC.
  const own = new ClientQueries(core, player.getUsername(), player);
  assert.throws(() => own.setNpcHitpoints(npc.getIndex(), 2), /a script plays the game as a player does/);

  // The command: your target, an index, or the nearest by name.
  const { PluginManager } = require("../dist/plugins/PluginManager");
  const { PlayerRights } = require("../dist/game/model/rights/PlayerRights");
  player.setRights?.(PlayerRights.OWNER);
  const sent = [];
  const realSend = player.sendMessage.bind(player);
  player.sendMessage = (text) => { sent.push(String(text)); return realSend(text); };
  const run = (...parts) => PluginManager.emitCommand({ player, raw: parts.join(" "), base: parts[0], parts, handled: false });
  run("sethp", "5", String(npc.getIndex()));
  assert.equal(npc.getHitpoints(), 5, sent.join(" | "));
  run("sethp", "4", npc.getDefinition().getName().split(" ")[0]);
  assert.equal(npc.getHitpoints(), 4, "by name");
  run("sethp", "9999", String(npc.getIndex()));
  assert.equal(npc.getHitpoints(), 4, "above its maximum is refused");
  assert.match(sent.join(" "), /hitpoints are a whole number 1-/);
  player.sendMessage = realSend;
});

test("an item that doesn't stack, given a count and no slot, fills that many slots (plans write [\"Logs\", 27])", async (t) => {
  const s = await scenario(t, {});
  const { core, player } = s;
  applySetup(player, { inventory: ["Chisel", ["Uncut sapphire", 5]], replace: ["inventory"] }, core);
  const names = player.getInventory().getItems().filter((item) => item && item.getId() > 0).map((item) => item.getDefinition().getName());
  assert.equal(names.filter((name) => name === "Uncut sapphire").length, 5);
  assert.equal(names.length, 6);
});

test("every shipped default plan's setup resolves in a real core, and `tools` gives the best axe and pickaxe", async (t) => {
  const fs = require("node:fs");
  const path = require("node:path");
  const s = await scenario(t, { at: [3222, 3218] });
  const { core, player } = s;
  const dir = path.join(__dirname, "..", "plugins", "bots", "plans", "default");
  for (const file of fs.readdirSync(dir).filter((name) => name.endsWith(".json"))) {
    const plan = JSON.parse(fs.readFileSync(path.join(dir, file), "utf8"));
    const setup = plan.rows?.[0]?.setup;
    if (!setup) continue;
    const parts = [];
    const take = (part) => {
      if (!part || typeof part !== "object") return;
      const { when, pvpKit, generate, ...rest } = part;
      if (Object.keys(rest).length) parts.push(rest);
      for (const entry of when ?? []) [].concat(entry.setup ?? []).forEach(take);
    };
    [].concat(setup).forEach(take);
    for (const part of parts) assert.doesNotThrow(() => planSetup(part, core), `${file}: ${JSON.stringify(part)}`);
  }
  applySetup(player, { skills: { woodcutting: 41, mining: 41 }, tools: ["axe", "pickaxe"], replace: ["inventory"] }, core);
  const names = player.getInventory().getItems().filter((item) => item?.getId() > 0).map((item) => item.getDefinition().getName());
  assert.ok(names.includes("Rune axe") && names.includes("Rune pickaxe"), names.join(", "));
});

test("a carried or worn item can come with what it remembers of itself, its charges say", async (t) => {
  const { core, player } = await scenario(t, { at: [3222, 3218] });
  const bracelet = { item: 21816, meta: { charges: 16000 } };
  applySetup(player, { equipment: [bracelet], inventory: [bracelet, { ...bracelet, slot: 9 }] }, core);
  const bag = player.getInventory().getItems();
  const items = [player.getEquipment().getItems()[9], bag[0], bag[9]];
  assert.deepEqual(items.map((item) => [item.getId(), item.getMetaValue("charges")]), items.map(() => [21816, 16000]));
  // Set up again, a worn one is charged anew.
  items[0].setMetaValue("charges", 3);
  applySetup(player, { equipment: [bracelet] }, core);
  assert.equal(player.getEquipment().getItems()[9].getMetaValue("charges"), 16000);
  assert.throws(() => planSetup({ bank: [bracelet] }, core), /only carried or worn items can have meta/);
  assert.throws(() => planSetup({ inventory: [{ ...bracelet, meta: 5 }] }, core), /bad meta/);
});

test("an attribute with parts is the player's own copy: the game can change it, and the plan it came from stays as it was", async (t) => {
  const { core, player } = await scenario(t, { at: [3222, 3218] });
  const patches = Object.freeze({ herbs: Object.freeze({ stage: 3 }) });
  applySetup(player, { attributes: { "agent-test:farm": Object.freeze({ patches }) } }, core);
  player.getAttribute("agent-test:farm").patches.herbs.stage = 4;
  assert.equal(player.getAttribute("agent-test:farm").patches.herbs.stage, 4);
  assert.equal(patches.herbs.stage, 3);
});

test("a script may set its own persisted attribute but never its account's setup", async (t) => {
  const { ClientQueries } = require("../plugins/player-sdk/runtime/Queries.PlayerSdk");
  const s = await scenario(t, { at: [3222, 3218] });
  const own = new ClientQueries(s.core, s.player.getUsername(), s.player);
  assert.throws(() => own.setup(s.player, { inventory: ["Coins"] }), /plays as a player does/);
  own.setAttribute(s.player, "example:profile", { a: 1 });
  assert.deepEqual(s.player.getAttribute("example:profile"), { a: 1 });
  assert.throws(() => own.setAttribute(s.player, "no-colon", 1));
});
