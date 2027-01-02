// Run after `yarn build`: node --test tests/dialogue-common-conditions.test.cjs
// The conditions NpcDialogues answers from their wording: completed quests and diary tiers, and coins carried. The
// readings first, then listed pages through native talks.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test, before, after } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { commonCondition, readCondition, STEPS } = require("../plugins/npcs/npcdialogues/CommonConditions.NpcDialogues");

const BARTENDER = 1318, KURADAL = 13623, DONIE_PAGE = "Donie";
const BEER = "Beer please.", POOR = "Oh dear. I don't seem to have enough money.";
let core, api, Items, next = 9930;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  Items = core.ItemIdentifiers;
  api = { core, emitCustomEvent: (name, payload) => PM.emitCustomEvent(name, payload) };
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function actor(t, { done = false } = {}) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++); player.setUsername("common" + next); player.setRegistered(true);
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(new core.Location(3240, 3199, 0)); player.needsPlacement = false;
  const connection = new ClientConnection(channel); connection.player = player;
  if (done) PM.emitCustomEvent("quests:admin", { player, action: "complete-all" });
  const manager = player.getDialogueManager(), sender = player.getPacketSender(), inv = player.getInventory();
  t.after(() => { manager.reset(); player.setRegistered(false); core.TaskManager.cancelTasks(player); });
  const send = async (packet) => {
    await connection.dispatch([packet]);
    for (let i = 0; i < 2; i++) { core.TaskManager.process(); connection.processTurnPackets(); }
  };
  /** Talks to the NPC and picks these options; the lines said and the last menu left open. */
  async function talk(id, ...picks) {
    manager.reset();
    const npc = core.NPC.create(id, new core.Location(3239, 3199, 0)), said = [];
    const clickType = core.CacheDefinitions.getNpc(id).actions.findIndex((action) => /^talk-to$/i.test(action ?? "")) + 1;
    PM.emitNpcInteraction({ player, npc, npcId: id, clickType, handled: false });
    for (let i = 0; i < 60 && manager.isActive() || core.MultiChatboxPrompt.getPending(player); i++) {
      const options = core.MultiChatboxPrompt.getPending(player)?.options;
      if (options) {
        if (!picks.length) return { said, options };
        const at = options.indexOf(picks.shift());
        assert.ok(at >= 0, `an option missing from ${JSON.stringify(options)}`);
        await send({ type: "dialogue_continue", widgetId: core.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: at + 1 });
        continue;
      }
      const text = manager.getCurrent()?.getText?.()?.replace(/<br>/g, " ");
      if (text && said.at(-1) !== text) said.push(text);
      const group = sender.getChatboxGroupId(), box = group === 193;
      await send({ type: "dialogue_continue", widgetId: (group << 16) | (box ? 0 : group === 229 ? 4 : 5), childIndex: box ? 0 : -1 });
    }
    return { said, options: null };
  }
  return { player, inv, talk, read: (text) => readCondition(api, player, text) };
}

test("a completed quest or diary tier is read by name, and nothing more than a name is", (t) => {
  const none = actor(t), all = actor(t, { done: true });
  for (const [text, whenDone] of [
    ["If the player has completed Demon Slayer:", true],
    ["If the player has not completed Demon Slayer:", false],
    ["If the player hasn't completed Goblin Diplomacy", false],
    ["If the player has not yet completed Sheep Herder:", false],
    ["If the player has finished Song of the Elves:", true],
    ["If player has completed The Fremennik Trials:", true],
    ["If the player has not completed the Lunar Diplomacy quest:", false],
    ["If the player has completed Doric's Quest:", true],
    ["If the player has completed the Forgettable Tale... quest:", true],
    ["If Royal Trouble is complete:", true],
    ["If Monkey Madness II is not completed:", false],
    ["If The Giant Dwarf hasn't been completed:", false],
    ["Before completing Pirate's Treasure:", false],
    ["After the completion of Swan Song:", true],
  ]) {
    assert.equal(all.read(text), whenDone, `${text} with every quest done`);
    assert.equal(none.read(text), !whenDone, `${text} with none done`);
  }
  PM.emitCustomEvent("diary:complete-all", { player: all.player });
  for (const name of ["the Elite Falador Diary", "the Hard Kourend & Kebos Diary", "the Fremennik Easy Diary",
    "the hard tier of the Western Provinces achievement diary"]) {
    assert.equal(all.read(`If the player has completed ${name}:`), true, name);
    assert.equal(none.read(`If the player has completed ${name}:`), false, name);
    assert.equal(none.read(`If the player has not completed ${name}:`), true, name);
  }
  for (const text of [
    "If the player has completed A Kingdom Divided, but has not signed Yama's contract:",
    "If the player has completed Children of the Sun, and visited Varlamore:",
    "If the player has not completed Pirate's Treasure and Goblin Diplomacy:",
    "Before a certain event in While Guthix Sleeps:",
    "If the player has completed any of the Varrock diaries:",
    "If the player has not completed any part of the Fremennik Diary:",
    "If the player has completed the Shayzien basic course only once:",
    "If the player has a completed port task:",
    "If the crop has completed growing:",
    "If the player has started Fremennik Trials",
  ]) for (const who of [none, all]) assert.equal(who.read(text), null, text);
});

test("coins are counted as the condition words them", (t) => {
  const { inv, read } = actor(t);
  const at = (amount, text) => {
    inv.resetItems();
    if (amount) inv.adds(Items.COINS, amount);
    return read(text);
  };
  for (const [text, below, exact, above] of [
    ["If the player has at least 16 coins:", false, true, true],
    ["If the player does not have least 16 coins:", true, false, false],
    ["If the player has 16 coins:", false, true, true],
    ["If the player doesn't have at least 16 coins:", true, false, false],
    ["If the player has less than 16 coins:", true, false, false],
    ["If the player has more than 16 coins:", false, false, true],
    ["If the player has 16 coins or fewer:", true, true, false],
    ["Without 16 gp:", true, false, false],
  ]) assert.deepEqual([at(15, text), at(16, text), at(17, text)], [below, exact, above], text);
  assert.equal(at(1999, "If the player has 2,000 coins:"), false);
  assert.equal(at(2000, "If the player has 2,000 coins:"), true);
  for (const text of ["If the player has exactly 16 coins:", "If the player has fewer than 16 coins:", "If the player has enough coins:",
    "If the player is carrying 21-100 coins:", "If the player has at least 16 coins and enough inventory space:"]) assert.equal(at(16, text), null, text);
  // Other money is not coins.
  inv.resetItems(); inv.adds(Items.PLATINUM_TOKEN, 5);
  assert.equal(read("If the player has 2 coins:"), false);
});

test("the kind of world is read from every wording of it", (t) => {
  const { read } = actor(t);
  const world = core.WorldDefinition.getWorldDefinition().membersWorld;
  assert.equal(world, true, "the tests' world is a members world");
  for (const text of ["If the player is on a members world:", "If the player is on a members' world:", "If the player is in a members world:",
    "On members worlds:", "If the player is not on a free-to-play world:", "If the player is a member:", "If the player is on a members-only world:",
    "If the player is logged into a members' world:"]) assert.equal(read(text), true, text);
  for (const text of ["If the player is on a free-to-play world:", "If the player is in a F2P world:", "On non-members worlds:",
    "If the player is not on a members world:", "If the player is on a non-members world:", "If the player is not a member:",
    "If the player is on a PvP world:"]) assert.equal(read(text), false, text);
  for (const text of ["On Demonic Pacts League worlds:", "On a PvP or Deadman world:",
    "If the player is on a free-to-play world, and has met Pudi:"]) assert.equal(read(text), null, text);
});

test("a quest under way, and several quests at once", (t) => {
  const none = actor(t), all = actor(t, { done: true }), some = actor(t);
  const quest = (key, stage) => some.player.setAttribute(`quest.${key}.stage`, stage);
  const { getRegisteredQuests } = require("../plugins/quests/QuestRuntime");
  const named = (name) => getRegisteredQuests().find((entry) => entry.name === name);
  const giant = named("The Giant Dwarf"), pirate = named("Pirate's Treasure");
  quest(giant.key, giant.startedValue ?? 1);
  quest(pirate.key, pirate.completionValue ?? 2);
  for (const [text, before, during, after] of [
    ["During The Giant Dwarf:", false, true, false],
    ["If The Giant Dwarf is in progress", false, true, false],
    ["If The Giant Dwarf has not been started:", true, false, false],
    ["If the player has not started The Giant Dwarf:", true, false, false],
    ["After The Giant Dwarf:", false, false, true],
    ["Before The Giant Dwarf:", true, true, false],
    // One of the two done is neither before nor after both, so the branch for the other gets its turn.
    ["Before completing Pirate's Treasure and Goblin Diplomacy:", true, false, false],
    ["After completing Pirate's Treasure and Goblin Diplomacy:", false, false, true],
    ["If the player has completed Pirate's Treasure, Shilo Village, and Tai Bwo Wannai Trio:", false, false, true],
  ]) assert.deepEqual([none.read(text), some.read(text), all.read(text)], [before, during, after], text);
});

test("levels, quest points, Hitpoints and Slayer tasks are read as worded", (t) => {
  const { player, read } = actor(t);
  const { Skill } = core, skills = player.getSkillManager();
  const at = (level, text) => { skills.setMaxLevels(Skill.RANGED, level, false); return read(text); };
  for (const [text, ...wanted] of [
    ["If the player's Ranged level is 50 or lower:", true, false, false, false],
    ["If the player's Ranged level is between 51 and 60:", false, true, true, false],
    ["If the player's Ranged level is 61 or higher:", false, false, false, true],
    ["If the player has 51 ranged:", false, true, true, true],
    ["If the player does not have at least 51 Ranged:", true, false, false, false],
    ["If the player is below 51 Ranged:", true, false, false, false],
  ]) assert.deepEqual([50, 51, 60, 61].map((level) => at(level, text)), wanted, text);
  player.setAttribute("quest.points", 79);
  assert.deepEqual([read("If the player has 80 or more quest points:"), read("If the player has less than 80 quest points:")], [false, true]);
  player.setAttribute("quest.points", 80);
  assert.deepEqual([read("If the player has 80 or more quest points:"), read("If the player has less than 80 quest points:")], [true, false]);
  assert.equal(read("If the player has full hitpoints:"), true);
  skills.setCurrentLevel(Skill.HITPOINTS, 5, true);
  assert.equal(read("If the player has full hitpoints:"), false);

  const State = require("../plugins/skills/slayer/State.Slayer"), { taskById } = require("../plugins/skills/slayer/Data.Slayer").get();
  const asked = ["blue dragons", "bronze, iron or steel dragons", "dust devils"];
  const ask = (name) => asked.map((kind) => {
    const task = [...taskById].find(([, entry]) => entry.name?.toLowerCase() === name);
    assert.ok(task || !name, `no task named ${name}`);
    State.setVarp(player, "slayer_target", task?.[0] ?? 0);
    State.setVarp(player, "slayer_count", task ? 10 : 0);
    const has = read(`If the player has ${kind} as a slayer task:`);
    assert.equal(read(`If the player does not have ${kind} as a slayer task:`), !has);
    return has;
  });
  assert.deepEqual(ask(null), [false, false, false]);
  assert.deepEqual(ask("blue dragons"), [true, false, false]);
  assert.deepEqual(ask("iron dragons"), [false, true, false]);
  assert.deepEqual(ask("dust devils"), [false, false, true]);
});

test("the teokis heal whoever is hurt, by 2 and a fifth", async (t) => {
  const HEAL = "Can you heal me? I'm injured.";
  const { NpcIdentifiers: N } = core;
  for (const id of [N.LITLIHUI_TEOKI_OF_RALOS, N.XOPANATL_TEOKI_OF_RALOS, N.YOLOTLI_TEOKI_OF_RALOS]) {
    const { player, talk } = actor(t);
    const { Skill } = core, skills = player.getSkillManager();
    skills.setMaxLevels(Skill.HITPOINTS, 99, false);
    skills.setCurrentLevel(Skill.HITPOINTS, 99, true);
    assert.ok((await talk(id, HEAL)).said.some((line) => /don't appear to actually need healing/.test(line)), `${id} at full`);
    skills.setCurrentLevel(Skill.HITPOINTS, 40, true);
    const { said } = await talk(id, HEAL);
    assert.ok(!said.includes("Sorry, but I cannot."), `${id} refuses`);
    assert.equal(skills.getCurrentLevel(Skill.HITPOINTS), 61, `${id}`);
  }
});

test("the Security Guard gives his account advice before the bank PIN's", async (t) => {
  const { said } = await actor(t).talk(5442, "If you're a security guard, let's talk about security.");
  const at = (words) => said.findIndex((line) => line.includes(words));
  assert.ok(at("make sure you've upgraded to a Jagex Account") > 0, JSON.stringify(said));
  assert.equal(at("I see you have a Jagex Account"), -1);
  assert.ok(at("I see you don't have a Bank PIN") > at("Make sure you keep your email account"), JSON.stringify(said));
});

test("Garth's word on Drakan follows the quests", async (t) => {
  const GARTH = 15833, ASK = "What do you know about Drakan?", BACK = "They say he's back now though", UNSEEN = "nothing has been seen of him";
  const after = actor(t, { done: true }), between = actor(t, { done: true });
  const sins = require("../plugins/quests/QuestRuntime").questNamed("Sins of the Father");
  between.player.setAttribute(`quest.${sins.key}.stage`, 0);
  for (const [{ talk }, heard, unheard] of [[after, BACK, UNSEEN], [between, UNSEEN, BACK]]) {
    const { said } = await talk(GARTH, "More...", ASK);
    assert.ok(said.some((line) => line.includes(heard)), JSON.stringify(said));
    assert.ok(!said.some((line) => line.includes(unheard)), JSON.stringify(said));
  }
});

test("Solztun gets one answer, and Morytania legs 2 let the Ghorrock scout be understood", async (t) => {
  const SOLZTUN = 7673, SCOUT = 12072;
  const AMULET = "Of course! I'm wearing an amulet of ghostspeak.", BARE = "...I can, but I'm not wearing an amulet of ghostspeak... A-am I dead?",
    NEW = "...I can. Are you a ghost?";
  const wear = ({ player }, slot, id) => player.getEquipment().setItem(core.Equipment[slot], new core.Item(Items[id], 1));
  for (const [done, worn, heard] of [[false, false, NEW], [false, true, AMULET], [true, false, BARE], [true, true, AMULET]]) {
    const f = actor(t, { done });
    if (worn) wear(f, "AMULET_SLOT", "GHOSTSPEAK_AMULET");
    const { said } = await f.talk(SOLZTUN);
    assert.deepEqual(said.filter((line) => [AMULET, BARE, NEW].includes(line)), [heard], JSON.stringify({ done, worn, said }));
  }
  const f = actor(t), WAIL = "Woooo wooo wooooo woooo.";
  wear(f, "LEG_SLOT", "MORYTANIA_LEGS_1");
  assert.deepEqual((await f.talk(SCOUT)).said, [WAIL]);
  wear(f, "LEG_SLOT", "MORYTANIA_LEGS_2");
  const { said } = await f.talk(SCOUT);
  assert.ok(said.includes("Adventurer.") && !said.includes(WAIL), JSON.stringify(said));
});

test("only a listed step is answered, while its page words it as listed", (t) => {
  const { player } = actor(t);
  const [stepId, text] = Object.entries(STEPS[DONIE_PAGE])[0];
  assert.equal(typeof commonCondition(api, player, DONIE_PAGE, stepId, text), "boolean");
  assert.equal(commonCondition(api, player, DONIE_PAGE, stepId, text.replace("has", "had")), null);
  assert.equal(commonCondition(api, player, DONIE_PAGE, "another", text), null);
  assert.equal(commonCondition(api, player, "Another page", stepId, text), null);
  assert.equal(commonCondition(api, player, undefined, undefined, text), null);
  const pages = JSON.parse(fs.readFileSync(path.join(__dirname, "../data/definitions/npc-dialogues.json"), "utf8"));
  for (const [page, steps] of Object.entries(STEPS)) {
    const ids = new Set(JSON.stringify(pages[page]).match(/"(?:condition_)?id":"[^"]+"/g)?.map((id) => id.split('"')[3]));
    for (const [id, wording] of Object.entries(steps)) {
      assert.ok(ids.has(id), `${page} has no step ${id}`);
      assert.equal(typeof commonCondition(api, player, page, id, wording), "boolean", `${page}: ${wording}`);
    }
  }
});

test("a plugin's answer comes before the wording's", async (t) => {
  const { inv, talk } = actor(t);
  inv.adds(Items.COINS, 100);
  const steps = STEPS["Bartender (Forester's Arms)"];
  const hook = { pluginName: "DialogueCommonConditionsTest", handler: (event) => (Object.hasOwn(steps, event.stepId) ? !/^If the player has/.test(event.text) : undefined) };
  PM.npcDialogueConditionHooks.push(hook);
  t.after(() => PM.npcDialogueConditionHooks.splice(PM.npcDialogueConditionHooks.indexOf(hook), 1));
  assert.equal((await talk(BARTENDER, BEER)).said.at(-1), POOR);
  assert.equal(inv.getAmount(Items.COINS), 100);
});

test("the Forester's Arms bartender sells to whoever has the price, exactly enough included", async (t) => {
  const { inv, talk } = actor(t);
  inv.adds(Items.COINS, 1);
  assert.equal((await talk(BARTENDER, BEER)).said.at(-1), POOR);
  assert.deepEqual([inv.getAmount(Items.COINS), inv.getAmount(Items.BEER)], [1, 0]);

  inv.adds(Items.COINS, 3);
  for (const [coins, beers] of [[2, 1], [0, 2]]) {
    assert.ok(!(await talk(BARTENDER, BEER)).said.includes(POOR));
    assert.deepEqual([inv.getAmount(Items.COINS), inv.getAmount(Items.BEER)], [coins, beers]);
  }
  assert.equal((await talk(BARTENDER, BEER)).said.at(-1), POOR);

  inv.resetItems(); inv.adds(Items.COINS, 100); inv.adds(Items.LOGS, 27);
  await talk(BARTENDER, BEER);
  assert.deepEqual([inv.getAmount(Items.COINS), inv.getAmount(Items.BEER)], [100, 0]);
});

test("the Forester's Arms bartender's meat pie is a whole one for 16 coins", async (t) => {
  const PIE = "I'll try the meat pie.";
  const { inv, talk } = actor(t);
  const buy = async () => {
    const { said } = await talk(BARTENDER, "What do you have?", PIE);
    return [said.includes(POOR), inv.getAmount(Items.COINS), inv.getAmount(Items.MEAT_PIE), inv.getAmount(Items.HALF_A_MEAT_PIE)];
  };
  inv.adds(Items.COINS, 15);
  assert.deepEqual(await buy(), [true, 15, 0, 0]);
  inv.adds(Items.COINS, 17);
  assert.deepEqual(await buy(), [false, 16, 1, 0]);
  assert.deepEqual(await buy(), [false, 0, 2, 0]);
  assert.deepEqual(await buy(), [true, 0, 2, 0]);
  inv.resetItems(); inv.adds(Items.COINS, 100); inv.adds(Items.LOGS, 27);
  assert.deepEqual(await buy(), [false, 100, 0, 0]);
});

test("Kuradal talks about Duradel after While Guthix Sleeps, and gives his notes once", async (t) => {
  const ABOUT = "About Duradel...", MORE = "More...";
  const early = actor(t);
  assert.ok(!(await early.talk(KURADAL)).options.includes(ABOUT));
  // She filled in for Duradel during the quest only, and without that option too the menu is a single page.
  assert.ok(!(await early.talk(KURADAL)).options.some((option) => [MORE, "So you're filling in for Duradel?"].includes(option)));
  const { inv, talk } = actor(t, { done: true });
  inv.adds(Items.LOGS, 28);
  await talk(KURADAL, MORE, ABOUT);
  assert.equal(inv.getAmount(Items.LOGS), 28);
  inv.resetItems();
  const notes = () => inv.getItems().filter((item) => item && core.ItemDefinition.forId(item.getId()).getName() === "Duradel's notes").length;
  for (let i = 0; i < 2; i++) {
    await talk(KURADAL, MORE, ABOUT);
    assert.equal(notes(), 1);
  }
});

test("an item carried or worn is read by its name, and a name no item has is not", (t) => {
  const { player, inv, read } = actor(t);
  const CARRIED = "If the player has a lockpick:", NOT = "If the player does not have a lockpick:";
  assert.deepEqual([read(CARRIED), read(NOT)], [false, true]);
  inv.setItem(0, new core.Item(Items.LOCKPICK, 1));
  assert.deepEqual([read(CARRIED), read(NOT)], [true, false]);

  // Carried is not worn, and the transcripts write this amulet's name both ways round.
  const WORN = ["If the player is wearing an amulet of ghostspeak:", "If the player has a ghostspeak amulet equipped:"];
  inv.setItem(1, new core.Item(Items.GHOSTSPEAK_AMULET, 1));
  assert.deepEqual(WORN.map(read), [false, false]);
  player.getEquipment().setItem(core.Equipment.AMULET_SLOT, new core.Item(Items.GHOSTSPEAK_AMULET, 1));
  assert.deepEqual(WORN.map(read), [true, true]);
  assert.equal(read("If the player is not wearing a ghostspeak amulet:"), false);

  const HELMET = "If the player is wearing an araxyte slayer helmet:";
  assert.equal(read(HELMET), false);
  const imbued = [...core.ItemDefinition.definitions.values()].find((d) => d.getName?.() === "Araxyte slayer helmet (i)");
  player.getEquipment().setItem(core.Equipment.HEAD_SLOT, new core.Item(imbued.getId(), 1));
  assert.equal(read(HELMET), true, "the imbued helmet counts");

  assert.equal(read("If the player has a mithril grapple:"), null);
});

test("Jyn and Peeve answer by what the player carries and wears", (t) => {
  const { player, inv } = actor(t), ask = (page, id) => commonCondition(api, player, page, id, STEPS[page][id]);
  assert.deepEqual([ask("Jyn", "7Sw0jc"), ask("Jyn", "HJtiLI"), ask("Peeve", "Eqi14e"), ask("Peeve", "iMaU5B")], [false, true, true, false]);
  inv.setItem(0, new core.Item(Items.LOCKPICK, 1));
  player.getEquipment().setItem(core.Equipment.AMULET_SLOT, new core.Item(Items.GHOSTSPEAK_AMULET, 1));
  assert.deepEqual([ask("Jyn", "7Sw0jc"), ask("Jyn", "HJtiLI"), ask("Peeve", "Eqi14e"), ask("Peeve", "iMaU5B")], [true, false, false, true]);
});
