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
    "Before completing Pirate's Treasure and Goblin Diplomacy:",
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
    const { said } = await talk(BARTENDER, "What do you recommend?", PIE);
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
  assert.ok(!(await early.talk(KURADAL, MORE)).options.includes(ABOUT));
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
