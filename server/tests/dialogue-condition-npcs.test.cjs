// Run after `yarn build`: node --test tests/dialogue-condition-npcs.test.cjs
// Hagus, Death, Noranna, the museum's information clerk and the Keldagrim ferrymen: what a condition on their pages
// guards, true and false, through the real dialogue data. Talks are native clicks; Hagus's condition is asked directly.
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

let core, next = 9890;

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
  const npc = PM.spawnNpc({ id, x: 3239, y: 3199, z: 0, wanderRadius: 0 }, "DialogueConditionNpcsTest");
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

test("Hagus hears what an extract is worth to the player's kind of account", async (t) => {
  const says = async (mode) => {
    const f = actor(t, 12512);
    if (mode) f.player.setAttribute("ironman:mode", mode);
    return ["If the player is an ironman", "If the player is not an ironman"].map((text) =>
      PM.emitNpcDialogueCondition({ player: f.player, npcId: 12512, text }));
  };
  assert.deepEqual(await says("ironman"), [true, false]);
  assert.deepEqual(await says(null), [false, true]);
});

test("Death has a line of its own for a hardcore ironman who would change how they die", async (t) => {
  for (const [mode, line] of [["hardcore", "Planning your untimely demise already I see."], [null, "Er... I suppose so."]]) {
    const f = actor(t, 9855);
    if (mode) f.player.setAttribute("ironman:mode", mode);
    require("../plugins/areas/deathsoffice/Death.DeathsOffice").greet(f.player); // his Talk-to in the player's own office
    await f.talkOn();
    await f.choose("More options...");
    await f.choose("Can I change how I die?");
    assert.deepEqual(f.said.slice(-2), [line, "How would you like to... die?"]);
  }
});

test("Noranna does not offer the noted essence, which is not built", async (t) => {
  const f = await converse(t, 9822, { ...stage("the_blood_moon_rises", 200), "daeyalt:met-noranna": true });
  assert.ok(f.menu.includes("Tell me about daeyalt."), JSON.stringify(f.menu));
  assert.deepEqual(f.menu.filter((option) => /noted|to my bank/.test(option)), []);
});

test("the information clerk says whether the player's Kudos would do for the dig", async (t) => {
  const says = async (kudos) => (await converse(t, 1909, { "museum:kudos": kudos, "museum:clerk-rewards": { claimed: 3, granted: 3 } }, ["Find out about Kudos."])).said
    .find((line) => /^(?:Unfortunately|Why yes|Most definitely)/.test(line)).split(/[!,]/)[0];
  assert.deepEqual([await says(99), await says(100), await says(242), await says(243)], ["Unfortunately", "Why yes", "Why yes", "Most definitely"]);
});

test("each ferryman has a longer talk until the player has crossed with him (970631 t893, 930021 t99-t1479)", async (t) => {
  const SHORT = "Want to cross the river? It's just 2 gold pieces!";
  for (const [id, first] of [[4897, "Hello, want to cross the river?"], [4896, "Hello there, want a ride?"]]) {
    const f = actor(t, id);
    f.inv.adds(core.ItemIdentifiers.COINS, 20);
    const talk = async () => { f.said.length = 0; const menu = await f.talk(); return [f.said[0], menu]; };
    const open = ["Yes please.", "No thanks."];
    assert.deepEqual(await talk(), [first, open]);
    await f.choose("No thanks.");
    assert.deepEqual(await talk(), [first, open], "still, after a refusal");
    await f.choose("Yes please.");
    assert.equal(f.inv.getAmount(core.ItemIdentifiers.COINS), 18);
    assert.ok(f.player.getLocation().getY() > 10000, "across");
    f.player.setLocation(new core.Location(3240, 3199, 0));
    assert.deepEqual(await talk(), [SHORT, open]);
  }
});

test("Brugsen Bursen offers the starter pack only on the Deadman: Annihilation season, which is not run here (Wiki: Transcript:Brugsen Bursen)", async (t) => {
  const f = await converse(t, 2152, {});
  assert.ok(f.menu.includes("What is this place?"), JSON.stringify(f.menu));
  assert.deepEqual(f.menu.filter((option) => /starter pack/i.test(option)), []);
  assert.equal(PM.emitNpcDialogueCondition({ player: f.player, npcId: 2152, text: "In Deadman: Annihilation:" }), false);
});
