// Run after `yarn build`: node --test tests/player-record-conditions.test.cjs
// What NPCs say about the player's own record (bosses, lizardmen, rumours, Varlamore, disguises), through native talks.
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before, after } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");

let core, Items, next = 9890;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  Items = core.ItemIdentifiers;
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function actor(t, { done = false } = {}) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++); player.setUsername("records" + next); player.setRegistered(true);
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
  function wear(items) {
    for (const [slot, id] of Object.entries(items)) player.getEquipment().setItem(core.Equipment[slot], new core.Item(id, 1));
  }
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
  return { player, inv, talk, wear };
}

const kill = (player, npcId) => PM.emitNpcDeath({ npc: core.NPC.create(npcId, new core.Location(3239, 3199, 0)), killer: player });
const beaten = (player, monster) => PM.emitCustomEvent("combat-achievements:kill", { player, monster });
const says = async (talker, id, pattern, ...picks) => {
  const { said } = await talker.talk(id, ...picks);
  assert.match(said.join(" "), pattern);
  return said.join(" ");
};

test("Sister Aseret hears of The Nightmare's defeat only once it is so", async (t) => {
  const talker = actor(t), ASK = "What's with all these Oathbreakers?";
  const before = (await talker.talk(9405, ASK)).said.join(" ");
  assert.match(before, /Are you here to fight the Nightmare/);
  beaten(talker.player, "Nightmare, The");
  const later = (await talker.talk(9405, ASK)).said.join(" ");
  assert.match(later, /I've managed to beat the Nightmare myself/);
  assert.doesNotMatch(later, /Are you here to fight/);
});

test("the Windbreaker's worker knows whether the Hueycoatl was subdued", async (t) => {
  const talker = actor(t);
  // The first meeting runs on into it, without the greeting for a second.
  assert.doesNotMatch(await says(talker, 14025, /I'm on break.*I'm open to contributing/), /Hello again|Dealing with the Hueycoatl/);
  await says(talker, 14025, /Hello again.*I'm open to contributing/);
  beaten(talker.player, "Hueycoatl, The");
  assert.doesNotMatch(await says(talker, 14025, /been up there helping myself/), /open to contributing/);
});

test("the Shayzien soldiers count every lizardman, and how many were shamans", async (t) => {
  const talker = actor(t), ASK = ["Why are you here?", "Do you know how many lizardmen I've killed?"];
  await says(talker, 7743, /We haven't seen you kill any lizardmen yet/, ...ASK);
  kill(talker.player, 6914);
  kill(talker.player, 6918);
  kill(talker.player, 3106); // no lizardman
  const canyon = await says(talker, 6868, /killed 2 lizardmen since they began tracking your kills/);
  assert.doesNotMatch(canyon, /shaman/);
  kill(talker.player, 6766);
  for (const [id, picks] of [[6868, []], [7743, ASK]]) await says(talker, id, /killed 3 lizardmen .* 1 were lizardman shamans/, ...picks);
});

test("the soldiers count the shamans Combat Achievements already knew of", async (t) => {
  const talker = actor(t);
  PM.emitCustomEvent("combat-achievements:kill", { player: talker.player, monster: "Lizardman Shamans" });
  kill(talker.player, 6766);
  kill(talker.player, 6914);
  await says(talker, 6868, /killed 3 lizardmen .* 2 were lizardman shamans/);
});

test("vampyres leave a player in full vyre noble clothing alone", async (t) => {
  const talker = actor(t);
  for (const id of [3692, 3694]) await says(talker, id, /food sack/);
  talker.wear({ BODY_SLOT: Items.VYRE_NOBLE_TOP, LEG_SLOT: Items.VYRE_NOBLE_LEGS });
  await says(talker, 3694, /food sack/);
  talker.wear({ FEET_SLOT: Items.VYRE_NOBLE_SHOES });
  for (const id of [3692, 3694]) assert.doesNotMatch(await says(talker, id, /Leave me alone/), /food sack/);
});

test("the Black Knight Captain and a H.A.M. Guard look at what is worn", async (t) => {
  const talker = actor(t);
  await says(talker, 4777, /out of uniform/);
  assert.doesNotMatch((await talker.talk(2536)).said.join(" "), /correctly attired/);
  talker.wear({ HEAD_SLOT: Items.BRONZE_MED_HELM });
  await says(talker, 4777, /out of uniform/);
  talker.wear({ BODY_SLOT: Items.IRON_CHAINBODY });
  await says(talker, 4777, /go guard something/);
  talker.wear({
    HEAD_SLOT: Items.HAM_HOOD, BODY_SLOT: Items.HAM_SHIRT, LEG_SLOT: Items.HAM_ROBE, CAPE_SLOT: Items.HAM_CLOAK,
    AMULET_SLOT: Items.HAM_LOGO, HANDS_SLOT: Items.HAM_GLOVES, FEET_SLOT: Items.HAM_BOOTS,
  });
  await says(talker, 2536, /correctly attired/);
});

test("Diana, the border guard and the Supreme Commander know how far the player has come", async (t) => {
  const early = actor(t), late = actor(t, { done: true });
  const varlamore = core.CacheDefinitions.getVarbitId("varlamore_visited");
  assert.doesNotMatch(await says(early, 14677, /do let me know/), /familiar with the guild/);
  late.player.setAttribute(require("../plugins/skills/hunter/Rumours.Hunter.js").ATTRIBUTE, { completed: 1 });
  await says(late, 14677, /familiar with the guild/);

  await says(early, 14692, /currently making arrangements/);
  late.player.getPacketSender().sendVarbit(varlamore, 0);
  await says(late, 14692, /arrangements have now been made/);
  late.player.getPacketSender().sendVarbit(varlamore, 1);
  await says(late, 14692, /Just passing through/);

  const news = (await late.talk(6044, "What news have you?")).said.join(" ");
  assert.match(news, /you helped Veldaban's father/);
  assert.doesNotMatch(news, /Red Axe has withdrawn/);
});

test("Dorgesh-Kaan's food sellers and Seravel take their price and hand it over", async (t) => {
  for (const [id, price, item, pick] of [
    [2310, 10, Items.FROGBURGER, "Yes please."], [2312, 10, Items.BAT_SHISH, "Yes please."], [2309, 10, Items.FROGSPAWN_GUMBO, "Yes please."],
    [2308, 10, Items.GREEN_GLOOP_SOUP, "Yes please."], [2313, 10, Items.FINGERS, "Yes please."],
    [5360, 25, Items.SHIP_TICKET, "Yes, that sounds great!"],
  ]) {
    const { inv, talk } = actor(t);
    const held = () => [inv.getAmount(item), inv.getAmount(Items.COINS)];
    inv.resetItems();
    inv.adds(Items.COINS, price * 2 - 1);
    assert.match((await talk(id, pick)).said.join(" "), /There you go|nice doing business/);
    assert.deepEqual(held(), [1, price - 1], `NPC ${id}`);
    assert.match((await talk(id, pick)).said.join(" "), /enough money/);
    assert.deepEqual(held(), [1, price - 1], `NPC ${id}, too few coins`);

    inv.resetItems();
    inv.adds(Items.COINS, price + 1);
    inv.adds(Items.LOGS, 27);
    assert.doesNotMatch((await talk(id, pick)).said.join(" "), /There you go|nice doing business/);
    assert.deepEqual(held(), [0, price + 1], `NPC ${id}, no room`);
  }
});
