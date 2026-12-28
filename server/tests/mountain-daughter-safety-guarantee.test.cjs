// Run after `yarn build`: node --test tests/mountain-daughter-safety-guarantee.test.cjs
// Svidi asks for Brundt's safety guarantee: handed over, left in the bank or lost, and Brundt's replacement for a lost
// one, played through the real dialogue data with native clicks.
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

let core, next = 9850;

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
  player.setIndex(next++); player.setUsername("guarantee" + next); player.setRegistered(true);
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(new core.Location(3240, 3199, 0)); player.needsPlacement = false;
  const connection = new ClientConnection(channel); connection.player = player;
  const npc = PM.spawnNpc({ id, x: 3239, y: 3199, z: 0, wanderRadius: 0 }, "MountainDaughterGuaranteeTest");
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
  return { player, inv: player.getInventory(), said, messages, talk, choose };
}


const SVIDI = 1375, BRUNDT = 9263, GUARANTEE = 4484, BRUNDT_AGREED = 50;
const relations = (player) => player.getAttribute("mountain-daughter:relations");
/** The quest once Brundt has the half rock: he has agreed to the meeting. */
function agreed(t, id) {
  const f = actor(t, id);
  f.player.setAttribute("quest.mountain_daughter.stage", 20);
  f.player.setAttribute("mountain-daughter:relations", BRUNDT_AGREED);
  return f;
}

test("Svidi takes the guarantee the player is carrying and goes to Brundt", async (t) => {
  const f = agreed(t, SVIDI);
  f.inv.adds(GUARANTEE, 1);
  f.player.getBank(0).adds(GUARANTEE, 1); // a spare in the bank does not matter
  await f.talk();
  assert.ok(f.said.includes("Here you go."), f.said.join(" | "));
  assert.ok(f.said.includes("Okay, this looks valid enough. I'll go and talk to Brundt."));
  assert.equal(f.inv.getAmount(GUARANTEE), 0);
  assert.equal(relations(f.player), 60);
});

test("Svidi is told where the guarantee is when the player has not got it", async (t) => {
  const banked = agreed(t, SVIDI);
  banked.player.getBank(1).adds(GUARANTEE, 1);
  await banked.talk();
  assert.equal(banked.said.at(-1), "It's not much good for me there, is it?");
  const lost = agreed(t, SVIDI);
  await lost.talk();
  assert.deepEqual(lost.said.slice(-2), ["Oh, I seem to have lost it somewhere.", "That doesn't help me much, does it?"]);
  for (const f of [banked, lost]) assert.equal(relations(f.player), BRUNDT_AGREED);
});

test("Brundt replaces a lost guarantee, not one carried, banked, in a grave or with Death", async (t) => {
  const ask = async (f) => { await f.talk(); await f.choose("Ask about the mountain camp."); };
  const lost = agreed(t, BRUNDT);
  await ask(lost);
  assert.equal(lost.said.at(-1), "Okay, here's another, try not to lose it this time.");
  assert.equal(lost.inv.getAmount(GUARANTEE), 1);
  const carried = agreed(t, BRUNDT), banked = agreed(t, BRUNDT), buried = agreed(t, BRUNDT), collected = agreed(t, BRUNDT);
  carried.inv.adds(GUARANTEE, 1);
  banked.player.getBank(1).adds(GUARANTEE, 1);
  const kept = { id: GUARANTEE, amount: 1, fee: 0 };
  buried.player.setAttribute("gravestones:grave", { x: 3240, y: 3190, z: 0, duration: 1500, items: [kept] });
  collected.player.setAttribute("gravestones:office", [kept]);
  for (const [f, held] of [[carried, 1], [banked, 0], [buried, 0], [collected, 0]]) {
    await ask(f);
    assert.equal(f.said.at(-1), "No, I still need to give him that.");
    assert.equal(f.inv.getAmount(GUARANTEE), held);
  }
});
