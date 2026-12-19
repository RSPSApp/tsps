// Run after `yarn build`: node --test tests/alec-kincade-f2p.test.cjs
//
// Issue: on a free-to-play world Alec Kincade (free land outside the Myths' Guild since #7956) offered the
// Dragon Slayer II start, but the members quest is not loaded there, so accepting did nothing.
// Transcript:Alec Kincade: on a free world "Am I worthy?" answers "I'm afraid not. Perhaps that will change
// one day." and a prompt to sign up for membership appears.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const WorldDefinition = require("../dist/game/definition/WorldDefinition");
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");

const ALEC = 7950;
const MEMBERS_NOTICE = 805;
const REFUSAL = "I'm afraid not. Perhaps that will change one day.";
let core, nextIndex = 9900;
const originalMembersWorld = WorldDefinition.isMembersWorld;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  // A free-to-play world: the members quests (Dragon Slayer II among them) stay unloaded.
  WorldDefinition.isMembersWorld = () => false;
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  PM.emitServerStartup({});
});
after(() => {
  PM.emitServerShutdown({});
  WorldDefinition.isMembersWorld = originalMembersWorld;
});

function fixture(t) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true,
    send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(nextIndex++);
  player.setUsername(`alec${nextIndex}`);
  player.setRegistered(true);
  player.needsPlacement = false;
  player.setLocation(new core.Location(2458, 2870, 0));
  const connection = new ClientConnection(channel);
  connection.player = player;
  const npc = core.NPC.create(ALEC, new core.Location(2458, 2869, 0));
  assert.ok(core.World.getNpcs().add(npc));
  npc.setRegistered(true);
  npc.needsPlacement = false;
  t.after(() => {
    player.closeInterruptibleInterfaces();
    player.setRegistered(false);
    core.TaskManager.cancelTasks(player.getIndex());
    core.World.getNpcs().remove(npc);
    npc.setRegistered(false);
  });
  return { player, connection, npc };
}

async function resume(f, choice) {
  const group = f.player.getPacketSender().getChatboxGroupId();
  const widgetId = choice == null ? (group << 16) | ([231, 217].includes(group) ? 5 : 0) : core.OptionDialogue.OPTIONS_WIDGET_ID;
  await f.connection.dispatch([{ type: "dialogue_continue", widgetId, childIndex: choice ?? -1 }]);
  f.connection.processTurnPackets();
}

const options = (f) => core.MultiChatboxPrompt.getPending(f.player)?.options ?? [];

async function choose(f, text) {
  const index = options(f).indexOf(text);
  assert.ok(index >= 0, `menu offers "${text}" (got ${JSON.stringify(options(f))})`);
  await resume(f, index + 1);
}

async function readLines(f) {
  const lines = [];
  for (let i = 0; i < 30 && f.player.getDialogueManager().getCurrent() && !options(f).length; i++) {
    lines.push(f.player.getDialogueManager().getCurrent().getText?.());
    await resume(f);
  }
  return lines;
}

async function talk(f) {
  const clickType = f.npc.getCurrentDefinition(f.player).getActions().indexOf("Talk-to") + 1;
  assert.ok(clickType > 0, "Alec offers Talk-to");
  await f.connection.dispatch([{ type: "npc_option", index: f.npc.getIndex(), clickType }]);
  f.connection.processTurnPackets();
  core.TaskManager.processWalkTo(f.player.getIndex());
  return readLines(f);
}

function openedInterfaces(f) {
  const sender = f.player.getPacketSender();
  const opened = [];
  const original = sender.sendChatboxInterface.bind(sender);
  sender.sendChatboxInterface = (id, ...rest) => { opened.push(id); return original(id, ...rest); };
  return opened;
}

test("Am I worthy? on a free world refuses and shows the membership prompt, never the quest offer", async (t) => {
  const f = fixture(t);
  const opened = openedInterfaces(f);
  const greeting = await talk(f);
  assert.ok(greeting.some((line) => /Welcome to the Myths' Guild/.test(line ?? "")), JSON.stringify(greeting));
  await choose(f, "Tell me about the guild.");
  const lines = await readLines(f);
  assert.ok(lines.includes("Am I worthy?"), JSON.stringify(lines));
  assert.ok(lines.includes(REFUSAL), `free-world refusal shown: ${JSON.stringify(lines)}`);
  assert.ok(!lines.some((line) => /For as long as history remembers/.test(line ?? "")), JSON.stringify(lines));
  assert.deepEqual(options(f), [], "no Dragon Slayer II start menu");
  assert.ok(opened.includes(MEMBERS_NOTICE), `membership prompt opened (got ${JSON.stringify(opened)})`);
  assert.equal(f.player.getPacketSender().getChatboxGroupId(), MEMBERS_NOTICE, "the prompt stays open");
});

test("How can I gain access? on a free world ends the same way instead of offering the quest", async (t) => {
  const f = fixture(t);
  const opened = openedInterfaces(f);
  await talk(f);
  await choose(f, "How can I gain access to the guild?");
  const lines = await readLines(f);
  assert.ok(lines.includes("So what myth would you like me to investigate?"), JSON.stringify(lines));
  assert.ok(lines.includes(REFUSAL), JSON.stringify(lines));
  assert.deepEqual(options(f), [], "no Dragon Slayer II start menu");
  assert.ok(opened.includes(MEMBERS_NOTICE), JSON.stringify(opened));
  assert.equal(f.player.getPacketSender().getChatboxGroupId(), MEMBERS_NOTICE, "the prompt stays open");
});
