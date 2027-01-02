// Run after `yarn build`: node --test tests/talk-memory.test.cjs
// NPCs who remember having met the player, and endings that follow what was picked, through native talks.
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

function actor(t, { done = false } = {}) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++); player.setUsername("memory" + next); player.setRegistered(true);
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(new core.Location(3240, 3199, 0)); player.needsPlacement = false;
  const connection = new ClientConnection(channel); connection.player = player;
  if (done) PM.emitCustomEvent("quests:admin", { player, action: "complete-all" });
  const manager = player.getDialogueManager(), sender = player.getPacketSender();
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
  return { player, talk };
}

test("an NPC who greets a stranger greets them as known the next time", async (t) => {
  for (const [id, first, again] of [
    [8623, /I see we have a new arrival/, /^Bringer of death/],
    [4242, /My name is Reldo/, /^Hello there, /],
    [393, /kidnapped by an evil cat/, /^F-f-f-fish/],
    [14025, /^I don't know\. Can you\?/, /Still on break/],
    [4753, /I can clean herbs for a fee/, /^Hello again/],
  ]) {
    const { talk } = actor(t, { done: id === 8623 });
    const met = (await talk(id)).said, later = (await talk(id)).said, has = (said, line) => said.some((entry) => line.test(entry));
    assert.ok(has(met, first), `NPC ${id}: ${JSON.stringify(met)}`);
    // Reldo's first talk runs on into his usual greeting, and the Servant's into his hint about fish.
    if (![4242, 393].includes(id)) assert.ok(!has(met, again), `NPC ${id}, one greeting only: ${JSON.stringify(met)}`);
    assert.ok(has(later, again), `NPC ${id}, met before: ${JSON.stringify(later)}`);
    assert.ok(!has(later, first), `NPC ${id}, met before`);
  }
});

test("a talk's ending follows whether anything else was asked", async (t) => {
  for (const [id, first, other] of [
    [13098, "No, thanks.", "I'd better get going."],
    [2812, "Thank you, but I'd better be going.", "I'd better be going."],
    [3774, "Fair enough.", "I'd best be off."],
  ]) {
    const { talk } = actor(t, { done: true });
    const start = (await talk(id)).options;
    assert.ok(start.includes(first) && !start.includes(other), `NPC ${id}: ${JSON.stringify(start)}`);
    let seen = null;
    for (const option of start.filter((entry) => entry !== first)) {
      const { options } = await talk(id, option);
      if (options?.includes(other)) { seen = options; break; }
    }
    assert.ok(seen && !seen.includes(first), `NPC ${id}, after another option: ${JSON.stringify(seen)}`);
    assert.ok((await talk(id)).options.includes(first), `NPC ${id}: a new talk starts afresh`);
  }
});
