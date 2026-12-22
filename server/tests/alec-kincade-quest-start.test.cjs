// Run after `yarn build`: node --test tests/alec-kincade-quest-start.test.cjs
// Alec Kincade on a members world: Dragon Slayer II starts when the player says "Yes." to his challenge
// (Transcript:Dragon Slayer II), not by talking to him. Real plugins, dialogue and clicks.
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
require("./helpers/isolated-plugin-runtime.cjs")("alec-quest-start");
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const WorldDefinition = require("../dist/game/definition/WorldDefinition");
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");

const ALEC = 7950;
const STAGE = "quest.dragon_slayer_ii.stage";
const POINTS = "quest.points";
const ACCESS = "How can I gain access to the Guild?";
const REQUIRED = ["legends_quest", "dream_mentor", "a_tail_of_two_cats", "animal_magnetism", "ghosts_ahoy", "bone_voyage", "client_of_kourend"];
let core, nextIndex = 1500;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  WorldDefinition.isMembersWorld = () => true;
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  PM.emitServerStartup({});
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
  PlayerSave.applyAttributeDefaults(player);
  for (const skill of core.Skill.values()) {
    player.getSkillManager().setMaxLevel(skill, 99, false);
    player.getSkillManager().setCurrentLevel(skill, 99, false);
  }
  const quests = require("../plugins/quests/QuestRuntime").getRegisteredQuests();
  for (const key of REQUIRED) {
    const quest = quests.find((entry) => entry.key === key);
    player.setAttribute(`quest.${key}.stage`, quest.completionValue);
    assert.ok(quest.isComplete(player), `${key} is complete`);
  }
  player.setAttribute(POINTS, 200);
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

const options = (f) => core.MultiChatboxPrompt.getPending(f.player)?.options ?? [];
const stage = (f) => Number(f.player.getAttribute(STAGE)) || 0;

async function resume(f, choice) {
  const group = f.player.getPacketSender().getChatboxGroupId();
  const widgetId = choice == null ? (group << 16) | ([231, 217].includes(group) ? 5 : 0) : core.OptionDialogue.OPTIONS_WIDGET_ID;
  await f.connection.dispatch([{ type: "dialogue_continue", widgetId, childIndex: choice ?? -1 }]);
  f.connection.processTurnPackets();
}

async function readLines(f) {
  const lines = [];
  for (let i = 0; i < 30 && f.player.getDialogueManager().getCurrent() && !options(f).length; i++) {
    lines.push(f.player.getDialogueManager().getCurrent().getText?.());
    await resume(f);
  }
  return lines;
}

async function choose(f, text) {
  const index = options(f).indexOf(text);
  assert.ok(index >= 0, `menu offers "${text}" (got ${JSON.stringify(options(f))})`);
  await resume(f, index + 1);
}

async function talk(f) {
  const clickType = f.npc.getCurrentDefinition(f.player).getActions().indexOf("Talk-to") + 1;
  await f.connection.dispatch([{ type: "npc_option", index: f.npc.getIndex(), clickType }]);
  f.connection.processTurnPackets();
  core.TaskManager.processWalkTo(f.player.getIndex());
  return readLines(f);
}

async function offered(f) {
  await talk(f);
  assert.ok(options(f).includes(ACCESS), JSON.stringify(options(f)));
  await choose(f, ACCESS);
  const lines = await readLines(f);
  assert.match(lines.at(-1), /do you feel up for the challenge/);
  assert.deepEqual(options(f), ["Yes.", "No."]);
}

test("\"Yes.\" starts the quest, and only then", async (t) => {
  const f = fixture(t);
  await offered(f);
  assert.equal(stage(f), 0, "not by talking, asking or hearing the offer");
  await choose(f, "Yes.");
  assert.equal(stage(f), 1);
  const lines = await readLines(f);
  assert.ok(lines.some((line) => /Head to Karamja Wines/.test(line ?? "")), JSON.stringify(lines));
  await talk(f);
  assert.ok(options(f).includes("Let's talk about my quest."), JSON.stringify(options(f)));
});

test("\"No.\", \"Goodbye.\" and walking away leave the quest to be offered again", async (t) => {
  const f = fixture(t);
  await offered(f);
  await choose(f, "No.");
  assert.ok((await readLines(f)).some((line) => /If you change your mind/.test(line ?? "")));
  assert.equal(stage(f), 0);
  await talk(f);
  await choose(f, "Goodbye.");
  assert.equal(stage(f), 0);
  await offered(f);
  f.player.closeInterruptibleInterfaces();
  assert.equal(stage(f), 0);
  await offered(f);
  await choose(f, "Yes.");
  assert.equal(stage(f), 1);
});

test("\"Yes.\" without the requirements any more says what is missing", async (t) => {
  const f = fixture(t);
  await offered(f);
  const messages = [];
  f.player.sendMessage = (text) => messages.push(text);
  f.player.setAttribute(POINTS, 199);
  await choose(f, "Yes.");
  assert.equal(stage(f), 0);
  assert.deepEqual(messages, ["You need at least 200 Quest Points to begin this quest."]);
  assert.deepEqual(await readLines(f), []);
});

test("another conversation's \"Yes.\" does not start it", (t) => {
  const f = fixture(t);
  const event = { player: f.player, npc: f.npc, npcId: ALEC, option: "Yes." };
  PM.emitCustomEvent("npc-dialogue:choice", { ...event, playing: { page: "Alec Kincade", variant: "standard-dialogue" } });
  PM.emitCustomEvent("npc-dialogue:choice", { ...event, npcId: ALEC + 1, playing: { page: "Dragon Slayer II", variant: "starting-out-talking-to-alec-kincade" } });
  assert.equal(stage(f), 0);
});
