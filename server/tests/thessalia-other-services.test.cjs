// Run after `yarn build`: node --test tests/thessalia-other-services.test.cjs
// Thessalia's Other-services, the option on the form league characters see (Transcript:Thessalia). Real engine:
// every plugin, the NPC interaction, the dialogue and menus through the client's continue packets.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");

let core, next = 9840;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

test("shoes and the gender screen are reached through Thessalia's Other-services", async (t) => {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++); player.setUsername("thessalia" + next); player.setRegistered(true);
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(new core.Location(3206, 3417, 0)); player.needsPlacement = false;
  const connection = new ClientConnection(channel); connection.player = player;
  t.after(() => { player.setRegistered(false); core.TaskManager.cancelTasks(player); });
  const npc = new core.NPC(10478, new core.Location(3206, 3416, 0));
  const manager = player.getDialogueManager(), sender = player.getPacketSender();
  const opened = [];
  PM.createApi("ThessaliaSpy").onCustomEvent("makeover-mage:open", () => opened.push("gender"));
  const main = [];
  const sendInterface = sender.sendInterface.bind(sender);
  sender.sendInterface = (id, ...rest) => { main.push(id); return sendInterface(id, ...rest); };

  const run = async (option) => {
    assert.equal(PM.emitNpcInteraction({ player, npc, npcId: 10478, clickType: 5, handled: false }), true);
    for (let step = 0; step < 30; step++) {
      const menu = core.MultiChatboxPrompt.getPending(player)?.options;
      let packet;
      if (menu) packet = { widgetId: core.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: menu.indexOf(option) + 1 };
      else if (manager.isActive()) packet = { widgetId: (sender.getChatboxGroupId() << 16) | 5, childIndex: -1 };
      else return;
      await connection.dispatch([{ type: "dialogue_continue", ...packet }]);
      for (let i = 0; i < 2; i++) { core.TaskManager.process(); connection.processTurnPackets(); }
    }
    assert.fail("still talking");
  };

  await run("I'm looking for some new shoes.");
  assert.deepEqual(main, [516], "the makeover screen");
  await run("I'm interested in changing my gender.");
  assert.deepEqual(opened, ["gender"]);
});
