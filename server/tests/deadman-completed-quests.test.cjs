// Run after `yarn build`: node --test tests/deadman-completed-quests.test.cjs
// The quests Deadman: Annihilation has completed for every character (docs/deadman-mode-preparation.md "Completed quests").
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { quests: LIST } = require("../plugins/modes/deadman/data/iterations.json").iterations.annihilation.completed;

const SKULL = 33065;
const COINS = 995;
let core, Quests, Tutorial;
let next = 9500;

before(async () => {
  PM.pluginConfigCache = { "DeadmanMode:enabled": true, "DeadmanMode:iteration": "annihilation" };
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  Quests = require("../plugins/quests/QuestRuntime");
  Tutorial = require("../plugins/areas/tutorialisland/Common.TutorialIsland");
  // As its plugin does, for a world config that turns the island off.
  if (!Tutorial.api) Tutorial.init({ core, emitCustomEvent: (name, event) => PM.emitCustomEvent(name, event) });
  core.RegionManager.init();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function character(t, { profile = "deadman", at = [3222, 3218, 0] } = {}) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++);
  player.setUsername(`quests-${next}`);
  player.setRegistered(true);
  player.setAttribute("bot-skip-persistence", true);
  player.needsPlacement = false;
  player.setLocation(new core.Location(...at));
  player.setProfile(profile);
  player.channel = channel;
  player.sent = [];
  const send = player.sendMessage.bind(player);
  player.sendMessage = (text, ...rest) => (player.sent.push(String(text)), send(text, ...rest));
  t.after(() => { player.setRegistered(false); core.TaskManager.cancelTasks(player); });
  return player;
}

const login = (player) => PM.emitPlayerLogin({ player, username: player.getUsername(), isNewAccount: false, profile: player.getProfile() });
const quest = (name) => Quests.questNamed(name);
const points = (player) => Number(player.getAttribute(Quests.QUEST_POINTS_ATTRIBUTE)) || 0;
const held = (container) => container.getValidItems().map((item) => [item.getId(), item.getAmount()]);
const banked = (player) => player.getBanks().flatMap((bank) => (bank ? held(bank) : []));
const xp = (player) => core.Skill.values().map((skill) => player.getSkillManager().getExperience(skill));
const varbit = (player, id) => player.getPacketSender().getVarbit(id);

test("a new Annihilation character has the page's quests, 67 quest points, Herblore 3 and nothing else", (t) => {
  const player = character(t);
  const before = xp(player);
  login(player);
  assert.deepEqual(LIST.filter((name) => !quest(name)?.isComplete(player)), []);
  assert.equal(points(player), 67);
  assert.deepEqual(held(player.getInventory()), [[SKULL, 1]]);
  assert.deepEqual(banked(player), []);
  const herblore = core.Skill.values().indexOf(core.Skill.HERBLORE);
  assert.deepEqual(xp(player).map((value, i) => value - before[i]).map((gain, i) => [i, gain]).filter(([, gain]) => gain), [[herblore, 174]]);
  assert.equal(player.getSkillManager().getMaxLevel(core.Skill.HERBLORE), 3);
  // Every section of Barbarian Training (brut_miniquest), and the Phoenix Gang (varp 145).
  assert.equal(varbit(player, 9613), 10);
  PM.emitCustomEvent("player:bootstrap-complete", { player }); // the list's counts go out once, after the login
  assert.equal(varbit(player, 14162), 2, "miniquests completed, as 236/03915: it and Alfred Grimhand's Barcrawl");
  assert.equal(player.getPacketSender().getVarp(145), 10);
  for (const id of [3757, 3758, 3759, 3761, 3762, 3763, 3764, 9609, 9610]) assert.equal(varbit(player, id), 3, `varbit ${id}`);
  assert.equal(player.sent.filter((line) => line.includes("completed a quest")).length, 0);
  assert.equal(quest("Heroes' Quest").isComplete(player), false);
  // The two diary tasks (236/03915): their lines in the recorded order, the easy counts and the started diaries.
  const told = () => player.sent.filter((line) => line.includes("Well done!")).map((line) => /in the (.+) area/.exec(line)[1]);
  assert.deepEqual(told(), ["Kourend & Kebos", "Lumbridge & Draynor"]);
  const diaries = ["kourend_easy_count", "lumbridge_easy_count", "started_kourend_diary", "started_lumbridge_diary"];
  const diaryState = () => diaries.map((name) => varbit(player, core.CacheDefinitions.getVarbitId(name)));
  assert.deepEqual(diaryState(), [1, 1, 1, 1]);
  const skullPoints = () => { const query = { player }; PM.emitCustomEvent("deadman:skull-points-balance", query); return query.balance; };
  assert.equal(skullPoints(), 30, "15 for each easy task");
  login(player);
  assert.equal(told().length, 2, "once");
  assert.equal(skullPoints(), 30, "once");
  assert.deepEqual(diaryState(), [1, 1, 1, 1]);
  // The tutorial's own varp, or the client keeps side tabs locked.
  assert.equal(quest("Learning the Ropes").getStage(player), 1000);
});

test("a character under way finishes quietly, once, and keeps what it has done beyond the list", (t) => {
  const player = character(t);
  const { Item } = core;
  // Under way: Monkey Madness I, Witch's House and Barbarian Training; done by itself: Vampyre Slayer, Cook's Assistant.
  quest("Monkey Madness I").setStage(player, 6);
  quest("Witch's House").setStage(player, 3);
  quest("Vampyre Slayer").complete(player, { scroll: false });
  quest("Cook's Assistant").complete(player, { scroll: false });
  player.getSkillManager().setExperience(core.Skill.HERBLORE, 5000).setMaxLevel(core.Skill.HERBLORE, 19);
  player.setAttribute("shield-of-arrav.gang", 2);
  quest("Shield of Arrav").setStage(player, 4);
  player.getInventory().resetItems();
  for (let i = 0; i < 27; i++) player.getInventory().add(new Item(1511), false);
  player.getInventory().add(new Item(COINS, 50), false);
  const items = held(player.getInventory());
  const bank = banked(player);
  const experience = xp(player);
  const own = points(player);
  const vampyre = quest("Vampyre Slayer").questPoints ?? 3;
  for (let round = 0; round < 2; round++) {
    login(player);
    assert.deepEqual(held(player.getInventory()), items);
    assert.deepEqual(banked(player), bank);
    assert.deepEqual(xp(player), experience);
    assert.equal(points(player), 67 + own - vampyre);
  }
  assert.ok(quest("Cook's Assistant").isComplete(player));
  assert.equal(player.getPacketSender().getVarp(146), 4, "the gang the character joined");
});

test("places the finished quests hold a character in let it out", async (t) => {
  // Monkey Madness I's final battle has no exit but Zooknock, who is only there during the fight.
  const arena = character(t, { at: [2702, 9173, 1] });
  quest("Monkey Madness I").setStage(arena, 8);
  login(arena);
  assert.ok(arena.getLocation().equals(new core.Location(2712, 2777, 0)), arena.getLocation().toString());
  // The Grand Tree's cell has a door without an option: only the King lets a prisoner out, and he comes no more.
  const cell = character(t, { at: [2464, 3496, 3] });
  quest("The Grand Tree").setStage(cell, 70);
  login(cell);
  assert.ok(cell.getLocation().equals(new core.Location(2465, 3496, 3)), cell.getLocation().toString());
  // The lighthouse copy the running quest uses opens onto the real one.
  const lighthouse = character(t, { at: [2445, 4596, 0] });
  quest("Horror from the Deep").setStage(lighthouse, 3);
  login(lighthouse);
  core.RegionManager.loadMapFiles(2445, 4596);
  const connection = new ClientConnection(lighthouse.channel);
  connection.player = lighthouse;
  await connection.dispatch([{ type: "object_option", id: core.ObjectIdentifiers.DOORWAY_6, x: 2445, y: 4596, clickType: 1 }]);
  connection.processTurnPackets();
  for (let i = 0; i < 12; i++) {
    core.TaskManager.processWalkTo(lighthouse.getIndex());
    lighthouse.getMovementQueue().process();
    core.TaskManager.process();
  }
  assert.ok(lighthouse.getLocation().equals(new core.Location(2509, 3635, 0)), lighthouse.getLocation().toString());
});
test("nothing is completed on Tutorial Island, and all of it as the character leaves", (t) => {
  const player = character(t, { at: [3094, 3107, 0] });
  player.setAttribute(Tutorial.PROGRESS_ATTRIBUTE, Tutorial.STEP.GIELINOR_TALK);
  login(player);
  assert.equal(points(player), 0);
  Tutorial.setProgress(player, Tutorial.STEP.COMPLETED);
  assert.equal(points(player), 67);
  assert.deepEqual(LIST.filter((name) => !quest(name).isComplete(player)), []);
});
