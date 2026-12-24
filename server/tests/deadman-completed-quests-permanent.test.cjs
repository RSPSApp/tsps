// Run after `yarn build`: node --test tests/deadman-completed-quests-permanent.test.cjs
// The quests a permanent Deadman character has completed (docs/deadman-mode-preparation.md "Completed quests").
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
require("./helpers/deadman-on.cjs");
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");

// Recording 241/911399, tick 39.
const RECORDED = ["The Restless Ghost", "Ernest the Chicken", "Priest in Peril", "Animal Magnetism", "The Grand Tree", "Tree Gnome Village",
  "Monkey Madness I", "Dragon Slayer I", "Romeo & Juliet", "Goblin Diplomacy", "Prince Ali Rescue", "Heroes' Quest", "Shield of Arrav", "Learning the Ropes"];
let core, Quests;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  Quests = require("../plugins/quests/QuestRuntime");
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

test("a permanent character has the recorded quests, 35 quest points, no experience and no items", (t) => {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(9600);
  player.setUsername("permanent-quests");
  player.setRegistered(true);
  player.setAttribute("bot-skip-persistence", true);
  player.needsPlacement = false;
  player.setLocation(new core.Location(3222, 3218, 0));
  player.setProfile("deadman");
  t.after(() => { player.setRegistered(false); core.TaskManager.cancelTasks(player); });
  const xp = () => core.Skill.values().map((skill) => player.getSkillManager().getExperience(skill));
  const start = xp();
  PM.emitPlayerLogin({ player, username: player.getUsername(), isNewAccount: false, profile: "deadman" });
  const complete = Quests.getRegisteredQuests().filter((quest) => quest.isComplete(player)).map((quest) => quest.name);
  assert.deepEqual(complete.sort(), [...RECORDED].sort());
  assert.equal(Number(player.getAttribute(Quests.QUEST_POINTS_ATTRIBUTE)), 35);
  assert.deepEqual(xp(), start);
  assert.deepEqual(player.getInventory().getValidItems().map((item) => item.getId()), []);
  assert.deepEqual(player.getBanks().flatMap((bank) => (bank ? bank.getValidItems() : [])).map((item) => item.getId()), []);
  assert.equal(player.getPacketSender().getVarp(146), 4, "the Black Arm Gang");
});
