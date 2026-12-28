// Run after `yarn build`: node --test tests/dialogue-condition-lines.test.cjs
// Lines, options and hand-outs a condition on the NPC's page guards, each with the condition true and false, through
// the real dialogue data. Talks are native clicks; only Juna's stories, which play in a cutscene, are asked directly.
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

let core, next = 9870;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function actor(t, id) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++); player.setUsername("lines" + next); player.setRegistered(true);
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(new core.Location(3240, 3199, 0)); player.needsPlacement = false;
  const connection = new ClientConnection(channel); connection.player = player;
  const npc = PM.spawnNpc({ id, x: 3239, y: 3199, z: 0, wanderRadius: 0 }, "DialogueConditionLinesTest");
  const sender = player.getPacketSender(), manager = player.getDialogueManager(), said = [], messages = [];
  const sendMessage = sender.sendMessage.bind(sender);
  sender.sendMessage = (message) => { messages.push(message); return sendMessage(message); };
  t.after(() => {
    manager.reset(); player.setRegistered(false); core.TaskManager.cancelTasks(player);
    core.World.getRemoveNPCQueue().push(npc);
  });
  const send = async (packet) => {
    await connection.dispatch([packet]);
    for (let i = 0; i < 2; i++) { core.TaskManager.process(); connection.processTurnPackets(); }
  };
  /** Continues to the next menu (its options), or null once the talk is over. */
  async function menu() {
    for (let i = 0; i < 40; i++) {
      const pending = core.MultiChatboxPrompt.getPending(player);
      if (pending) return pending.options;
      if (!manager.isActive()) return null;
      const text = manager.getCurrent()?.getText?.()?.replace(/<br>/g, " ");
      if (text && said.at(-1) !== text) said.push(text);
      const group = sender.getChatboxGroupId();
      const box = group === 193; // an item box
      await send({ type: "dialogue_continue", widgetId: (group << 16) | (box ? 0 : group === 229 ? 4 : 5), childIndex: box ? 0 : -1 });
    }
    return assert.fail(`still talking: ${said.slice(-4).join(" | ")}`);
  }
  async function talk(clickType = 1) {
    assert.equal(PM.emitNpcInteraction({ player, npc, npcId: id, clickType, handled: false }), true);
    return menu();
  }
  async function choose(option) {
    const options = await menu();
    assert.ok(options?.includes(option), `${option} in ${JSON.stringify(options)}`);
    await send({ type: "dialogue_continue", widgetId: core.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: options.indexOf(option) + 1 });
    return menu();
  }
  return { player, npc, inv: player.getInventory(), said, talk, talkOn: menu, choose };
}



const stage = (key, value) => ({ [`quest.${key}.stage`]: value });
/** Talks to an NPC as a player with these attributes and items, and picks `options` in turn. */
async function converse(t, id, attributes, options = [], items = []) {
  const f = actor(t, id);
  for (const [key, value] of Object.entries(attributes)) f.player.setAttribute(key, value);
  for (const item of items) f.inv.adds(item, 1);
  f.menu = await f.talk();
  for (const option of options) f.menu = await f.choose(option);
  return f;
}

test("Captain Siad is not distracted by an escape, a fire or a dragon", async (t) => {
  const talk = (options) => converse(t, 15049, { ...stage("the_tourist_trap", 12), "the-tourist-trap:searched-bookcase": true }, options);
  assert.ok((await talk(["All the slaves have broken free!"])).said.at(-1).startsWith("Don't talk rubbish"));
  assert.ok((await talk(["Fire! Fire!"])).said.at(-1).startsWith("Where's the fire?"));
  const dragon = ["I wanted to have a chat?", "But I just need two minutes of your time?", "Oh my, a dragon just flew straight past your window!"];
  assert.ok((await talk(dragon)).said.some((line) => line.startsWith("Really! Where? I don't see any dragons?")));
});

test("Father Aereck's thanks are for a player who has asked nothing yet", async (t) => {
  const THANKS = "Thank you, but I'd better be going.", PLAIN = "I'd better be going.";
  const f = await converse(t, 2812, stage("the_restless_ghost", 5));
  assert.deepEqual(f.menu.filter((option) => option.endsWith("better be going.")), [THANKS]);
  await f.choose("Could you tell me more about prayers?");
  const later = [];
  for (let i = 0; i < 4 && !later.length; i++) {
    const menu = await f.talkOn();
    later.push(...menu.filter((option) => option.endsWith("better be going.")));
    if (!later.length) await f.choose(menu[0]);
  }
  assert.deepEqual(later, [PLAIN]);
});

test("Thurgo makes another crowbar only after Prying Times", async (t) => {
  const offered = async (progress) => (await converse(t, 4733, { ...stage("the_knights_sword", 7), ...stage("prying_times", progress) }))
    .menu.includes("Can you help me make another crowbar?");
  assert.equal(await offered(35), true);
  assert.equal(await offered(0), false);
});

test("Tamayu's Shaikahan option turns once the player has killed it", async (t) => {
  const SHAIKAHAN = 4708;
  for (const progress of [2, 3]) { // before and after the first hunt watched
    const about = async (npcId) => {
      const f = actor(t, 4703);
      f.player.setAttribute("quest.tai_bwo_wannai_trio.stage", 3);
      f.player.setAttribute("quest.tai_bwo_wannai_trio.tamayu", progress);
      PM.emitNpcDeath({ npc: f.npc, npcId, killer: f.player });
      return (await f.talk()).filter((option) => /slay|slain/.test(option));
    };
    assert.deepEqual(await about(SHAIKAHAN + 1), ["I could slay the Shaikahan for you."]);
    assert.deepEqual(await about(SHAIKAHAN), ["I have already slain the Shaikahan!"]);
  }
});

test("Tamayu skins a monkey once helped, stuffed or not, and refuses before", async (t) => {
  const { MONKEY_CORPSE, STUFFED_MONKEY, MONKEY_SKIN, MONKEY_BONES, SEAWEED } = core.ItemIdentifiers;
  const use = async (item, helped) => {
    const f = actor(t, 4703);
    const quest = "quest.tai_bwo_wannai_trio.";
    for (const [key, value] of [["stage", 3], ["tamayu", 3], ["spear", helped ? 1 : 0], ["agility", helped ? 1 : 0]]) f.player.setAttribute(quest + key, value);
    f.inv.adds(item, 1);
    PM.emitItemOnNpc({ player: f.player, target: f.npc, definition: f.npc.getDefinition(), npcId: 4703, targetIndex: 0, item: f.inv.forSlot(0), itemId: item, slot: 0, interfaceId: 149, handled: false });
    await f.talkOn();
    for (let i = 0; i < 8; i++) core.TaskManager.process();
    await f.talkOn();
    return { said: f.said, held: [item, MONKEY_SKIN, MONKEY_BONES, SEAWEED].map((id) => f.inv.getAmount(id)) };
  };
  for (const item of [MONKEY_CORPSE, STUFFED_MONKEY]) {
    const refused = await use(item, false);
    assert.ok(refused.said.at(-1).startsWith("I'm not going to skin that!"));
    assert.deepEqual(refused.held, [1, 0, 0, 0]);
    assert.deepEqual((await use(item, true)).held, [0, 1, 1, item === STUFFED_MONKEY ? 1 : 0]);
  }
  const skin = await use(MONKEY_SKIN, false);
  assert.deepEqual(skin.said, ["It's monkey skin."]);
  assert.equal(skin.held[0], 1);
});

test("Juna is told a quest's story only once it is complete", (t) => {
  const { player } = actor(t, 2812);
  const told = (text) => PM.emitNpcDialogueCondition({ player, npcId: core.NpcIdentifiers.JUNA, text });
  assert.equal(told("If Nature Spirit is complete:"), false);
  player.setAttribute("quest.nature_spirit.stage", 110);
  assert.equal(told("If Nature Spirit is complete:"), true);
  assert.equal(told("If A New Leaf is complete:"), false, "not built, so never complete");
});

test("the museum curator stamps the letter for the quests the player has done", async (t) => {
  const says = async (attributes) => (await converse(t, 5214, { ...stage("the_dig_site", 1), ...attributes }, [], [core.ItemIdentifiers.UNSTAMPED_LETTER])).said[3];
  const arrav = stage("shield_of_arrav", 7), romeo = stage("romeo_and_juliet", 100);
  assert.ok((await says({})).startsWith("Normally, I wouldn't do this..."));
  assert.match(await says(romeo), /what you did for Romeo and Juliet/);
  assert.match(await says(arrav), /as you did us such a great service/);
  assert.match(await says({ ...arrav, ...romeo }), /as you did us such a great service/);
});

test("Blasidar answers for the boots, clothes and battleaxe the player has got", async (t) => {
  const { LEFT_BOOT, RIGHT_BOOT } = core.ItemIdentifiers;
  const says = async (model, items) => (await converse(t, 2347, { ...stage("giant_dwarf", 20), "quest.giant_dwarf.model": model }, [], items)).said.slice(1, -2);
  const NEITHER = ["What else?", "I also don't have your clothes yet, I'm afraid.", "And? The battleaxe?"];
  assert.deepEqual(await says(0, []), ["I don't have your boots yet.", ...NEITHER]);
  const oneBoot = await says(0, [LEFT_BOOT]);
  assert.equal(oneBoot[0], "Well, I have one of your boots... if that helps?");
  assert.deepEqual(oneBoot.slice(2), NEITHER);
  assert.deepEqual(await says(0, [LEFT_BOOT, RIGHT_BOOT]), ["I don't have your boots yet.", ...NEITHER]);
  assert.deepEqual(await says(3, []), ["What else?", "You're getting on well so far, but what about the battleaxe?"]);
});

test("a repaired battleaxe that is lost comes back from Thurgo, not Santiri", async (t) => {
  const { DWARVEN_BATTLEAXE, DWARVEN_BATTLEAXE_2, DWARVEN_BATTLEAXE_4 } = core.ItemIdentifiers;
  const AXES = [DWARVEN_BATTLEAXE, DWARVEN_BATTLEAXE_2, DWARVEN_BATTLEAXE_4];
  const started = { ...stage("giant_dwarf", 20), "quest.giant_dwarf.axe-started": true };
  const held = (f) => AXES.map((id) => f.inv.getAmount(id));
  const ASK = ["Yes, I'm looking for a particular battleaxe."];
  const unrepaired = await converse(t, 2357, started, ASK);
  assert.deepEqual(held(unrepaired), [1, 0, 0]);
  // The sharpened axe, also for a fully restored one (Wiki, Dwarven battleaxe: its sapphires are added again).
  for (const flag of ["axe-repaired", "fixed-axe"]) {
    const attributes = { ...started, [`quest.giant_dwarf.${flag}`]: true };
    const santiri = await converse(t, 2357, attributes, ASK);
    assert.equal(santiri.said.at(-1), "Then you'd better go back to your Imcando dwarf and find out!");
    assert.deepEqual(held(santiri), [0, 0, 0]);
    const thurgo = await converse(t, 4733, attributes, ["I've lost that axe you repaired for me."]);
    assert.deepEqual(held(thurgo), [0, 1, 0], flag);
    assert.ok(!(await thurgo.talk())?.includes("I've lost that axe you repaired for me."), "one replacement");
  }
});
