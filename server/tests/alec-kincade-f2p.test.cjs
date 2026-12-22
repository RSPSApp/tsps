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
const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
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
  assert.deepEqual(options(f), ["Tell me about the guild.", "How can I gain access to the guild?", "Goodbye."]);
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

for (const answer of ["Yes.", "No."]) {
  test(`How can I gain access? keeps the pitch and checks membership only on acceptance (${answer})`, async (t) => {
    const f = fixture(t);
    const opened = openedInterfaces(f);
    await talk(f);
    await choose(f, "How can I gain access to the guild?");
    const lines = await readLines(f);
    assert.ok(lines.some((line) => line?.startsWith("For as long as history remembers")), JSON.stringify(lines));
    assert.ok(!lines.includes(REFUSAL));
    assert.deepEqual(options(f), ["Yes.", "No."]);
    assert.ok(!opened.includes(MEMBERS_NOTICE));
    await choose(f, answer);
    const ending = await readLines(f);
    assert.equal(opened.includes(MEMBERS_NOTICE), answer === "Yes.");
    if (answer === "Yes.") {
      assert.equal(f.player.getPacketSender().getChatboxGroupId(), MEMBERS_NOTICE);
      assert.deepEqual(ending, []);
    } else {
      assert.ok(ending.includes("As you wish. If you change your mind, you know where we are."));
    }
    assert.equal(f.player.getAttribute("quest.dragon_slayer_ii.stage") ?? 0, 0);
  });
}

function loadProgress(f, stage, attributes = {}) {
  const save = PlayerSave.fromPlayer(f.player);
  save.attributes = { ...save.attributes, "quest.dragon_slayer_ii.stage": stage, ...attributes };
  save.applyToPlayer(f.player);
  assert.equal(PlayerSave.fromPlayer(f.player).attributes["quest.dragon_slayer_ii.stage"], stage);
}

test("a returning guild member gets Alec's welcome without a membership prompt", async (t) => {
  const f = fixture(t);
  loadProgress(f, 14);
  const opened = openedInterfaces(f);
  await talk(f);
  assert.deepEqual(options(f), ["Tell me about the guild.", "Goodbye."]);
  await choose(f, "Tell me about the guild.");
  const lines = await readLines(f);
  assert.ok(lines.includes("Absolutely. You've proven your worth to the guild and may enter whenever you please."), JSON.stringify(lines));
  assert.ok(!lines.includes(REFUSAL));
  assert.ok(!opened.includes(MEMBERS_NOTICE));
});

for (const [stage, attributes, reply] of [
  [5, {}, "I'm yet to discover anything."],
  [6, { "dragon-slayer-ii:lithkren-arrived": true }, "I'm trying to find the key."],
  [10, {}, "I'm trying to find the key."],
  [11, {}, "I think something important lies behind them."],
  [11, { "dragon-slayer-ii:vault-scene-complete": true }, "released a dragonkin."],
  [13, {}, "released a dragonkin."],
]) {
  test(`Alec uses saved quest progress at stage ${stage}: ${reply}`, async (t) => {
    const f = fixture(t);
    loadProgress(f, stage, attributes);
    const opened = openedInterfaces(f);
    await talk(f);
    assert.deepEqual(options(f), ["Let's talk about my quest.", "Goodbye."]);
    await choose(f, "Let's talk about my quest.");
    const lines = await readLines(f);
    assert.ok(lines.some((line) => line?.endsWith(reply)), JSON.stringify(lines));
    assert.ok(!opened.includes(MEMBERS_NOTICE));
  });
}
