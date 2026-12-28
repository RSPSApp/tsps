// Run after `yarn build`: node --test tests/alec-kincade-quest-start.test.cjs
// Alec Kincade on a members world (Transcript:Dragon Slayer II, Transcript:Alec Kincade): the quest starts when the
// player says "Yes." to his challenge, his menus answer every point of the quest, and only the report completes it.
// Real plugins, dialogue and clicks.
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

const GUILD = /^Tell me about the guild\.$/i;
const QUEST = "Let's talk about my quest.";
const ARRIVED = "dragon-slayer-ii:lithkren-arrived";
const ESCAPED = "dragon-slayer-ii:vault-scene-complete";
const DEFEATED = "dragon-slayer-ii:galvek-defeated";

/** Talks to Alec, picks an option of his menu and returns the lines that follow. */
async function ask(f, option) {
  await talk(f);
  const text = options(f).find((entry) => (option instanceof RegExp ? option.test(entry) : entry === option));
  assert.ok(text, `menu offers ${option} (got ${JSON.stringify(options(f))})`);
  await choose(f, text);
  return readLines(f);
}

function at(f, value, attributes = {}) {
  f.player.setAttribute(STAGE, value);
  for (const [key, set] of Object.entries(attributes)) f.player.setAttribute(key, set);
}

test("a player without the requirements is told so in the conversation", async (t) => {
  const f = fixture(t);
  f.player.setAttribute(POINTS, 199);
  const messages = [];
  f.player.sendMessage = (text) => messages.push(text);
  assert.match((await ask(f, ACCESS)).at(-1), /you are not quite there yet/);
  assert.ok(messages.includes("You do not meet all of the requirements to start the Dragon Slayer II quest."), JSON.stringify(messages));
  assert.equal(stage(f), 0);
  assert.deepEqual(options(f), []);
});

test("\"Tell me about the Guild.\" ends in the quest offer before the quest, and its \"Yes.\" starts it", async (t) => {
  const f = fixture(t);
  const lines = await ask(f, GUILD);
  assert.match(lines[1], /home to those who wish to uncover the lost secrets/);
  assert.ok(lines.includes("Not yet. However, that could well change."), JSON.stringify(lines));
  assert.deepEqual(options(f), ["Yes.", "No."]);
  assert.equal(stage(f), 0);
  await choose(f, "Yes.");
  assert.equal(stage(f), 1);
});

const RIGHT_PATH = /^Not yet\. However, you are on the right path\./;
const WORTHY = /^Absolutely\. You've proven your worth/;
const DOORS = "I'm investigating the origin of Elvarg. I've found some old doors on a ruined island, but they're locked. ";
// His menu at each point of the quest: "Am I worthy?" and what the player has to report.
for (const [name, value, attributes, report] of [
  ["just started", 1, {}, "I'm yet to discover anything."],
  ["before the boat to Lithkren", 6, {}, "I'm yet to discover anything."],
  ["at Lithkren's locked doors", 6, { [ARRIVED]: true }, DOORS + "I think something important lies behind them."],
  ["looking for Bob", 7, { [ARRIVED]: true }, DOORS + "I think something important lies behind them."],
  ["after Robert's memories", 8, { [ARRIVED]: true }, DOORS + "I'm trying to find the key."],
  ["with the key forged", 10, { [ARRIVED]: true }, DOORS + "I'm trying to find the key."],
  ["with the vault open", 11, { [ARRIVED]: true }, "I'm investigating the origin of Elvarg. I've found an ancient vault beneath a ruined island. I think it contains something important."],
  ["after Galvek's escape", 11, { [ARRIVED]: true, [ESCAPED]: true }, "I was investigating the origin of Elvarg but I accidently released a dragonkin!"],
  ["during the assault", 12, { [ARRIVED]: true, [ESCAPED]: true }, "I was investigating the origin of Elvarg but I accidently released a dragonkin!"],
  ["before Galvek's defeat", 13, { [ARRIVED]: true, [ESCAPED]: true }, "I was investigating the origin of Elvarg but I accidently released a dragonkin!"],
]) {
  test(`${name}: Alec's answers on the guild and the quest`, async (t) => {
    const f = fixture(t);
    at(f, value, attributes);
    assert.match((await ask(f, GUILD)).at(-1), RIGHT_PATH);
    const lines = await ask(f, QUEST);
    assert.deepEqual(lines.slice(0, 3), [QUEST, "How are things progressing?", report]);
    assert.deepEqual(options(f), []);
    assert.equal(stage(f), value);
  });
}

const EARNED = { points: 205, orbs: 1, experience: [80000, 60000, 50000, 50000] };
function rewards(f) {
  const { Skill, ItemIdentifiers } = core;
  const manager = f.player.getSkillManager();
  return {
    points: f.player.getAttribute(POINTS),
    orbs: f.player.getInventory().getAmount(ItemIdentifiers.LOCATOR_ORB),
    experience: [Skill.SMITHING, Skill.MINING, Skill.AGILITY, Skill.THIEVING].map((skill) => manager.getExperience(skill)),
  };
}

test("with Galvek defeated only the report completes the quest", async (t) => {
  const f = fixture(t);
  at(f, 13, { [ARRIVED]: true, [ESCAPED]: true, [DEFEATED]: true });
  assert.match((await ask(f, GUILD)).at(-1), RIGHT_PATH);
  assert.equal(stage(f), 13);
  assert.deepEqual(await ask(f, "Goodbye."), ["Goodbye.", "Farewell, adventurer."]);
  assert.equal(stage(f), 13);
  const lines = await ask(f, QUEST);
  assert.match(lines[1], /^I hear we have a hero in our midst/);
  assert.match(lines.at(-1), /welcome you into the Myths' Guild\.$/);
  assert.equal(stage(f), 14);
  assert.deepEqual(rewards(f), EARNED);
  // He has nothing more to give: the report is off his menu, and its action does nothing on a finished quest.
  await talk(f);
  assert.deepEqual(options(f), ["Tell me about the Guild.", "Goodbye."]);
  PM.emitCustomEvent("npc-dialogue:action", { player: f.player, npc: f.npc, npcId: ALEC, stepId: "b5j1wa", handled: false });
  f.player.setAttribute(DEFEATED, true);
  PM.emitCustomEvent("npc-dialogue:action", { player: f.player, npc: f.npc, npcId: ALEC, stepId: "b5j1wa", handled: false });
  assert.deepEqual(rewards(f), EARNED);
});

test("a report with a full inventory waits for a free space for the locator orb", async (t) => {
  const f = fixture(t);
  at(f, 13, { [ARRIVED]: true, [ESCAPED]: true, [DEFEATED]: true });
  const inventory = f.player.getInventory();
  inventory.adds(core.ItemIdentifiers.LOGS, 28);
  assert.equal(inventory.getFreeSlots(), 0);
  const messages = [];
  f.player.sendMessage = (text) => messages.push(text);
  await ask(f, QUEST);
  assert.equal(stage(f), 13);
  assert.ok(messages.includes("You need one free inventory space to receive the locator orb."), JSON.stringify(messages));
  assert.deepEqual(rewards(f), { points: 200, orbs: 0, experience: [0, 0, 0, 0] });
  inventory.deleteNumber(core.ItemIdentifiers.LOGS, 1);
  await ask(f, QUEST);
  assert.equal(stage(f), 14);
  assert.deepEqual(rewards(f), EARNED);
});

test("after While Guthix Sleeps the report completes the quest once the dragonkin have spoken", async (t) => {
  const f = fixture(t);
  at(f, 13, { [ARRIVED]: true, [ESCAPED]: true, [DEFEATED]: true });
  const guthix = require("../plugins/quests/QuestRuntime").getRegisteredQuests().find((quest) => quest.key === "while_guthix_sleeps");
  f.player.setAttribute("quest.while_guthix_sleeps.stage", guthix.completionValue);
  assert.equal((await ask(f, QUEST)).at(-1), "Yes! The dragonkin will rise once more!");
  assert.equal(stage(f), 14);
});

test("after the quest he calls the player worthy", async (t) => {
  const f = fixture(t);
  at(f, 14);
  await talk(f);
  assert.deepEqual(options(f), ["Tell me about the Guild.", "Goodbye."]);
  const lines = await ask(f, GUILD);
  assert.ok(lines.some((line) => /^Here you will discover things/.test(line)), JSON.stringify(lines));
  assert.match(lines.at(-1), WORTHY);
});

test("\"Goodbye.\" has his farewell before, during and after the quest", async (t) => {
  for (const value of [0, 8, 14]) {
    const f = fixture(t);
    at(f, value);
    assert.deepEqual(await ask(f, "Goodbye."), ["Goodbye.", "Farewell, adventurer."], `stage ${value}`);
    assert.equal(stage(f), value);
  }
});
