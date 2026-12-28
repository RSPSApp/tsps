// Run after `yarn build`: node --test tests/quest-stages-native.test.cjs
//
// Quest progress as the client gets it. A saved stage records what was done, OSRS's value says what comes next: Quest Helper's steps
// go by it, and so do the people and objects the cache shows.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { getRegisteredQuests, sendQuestVarps } = require("../plugins/quests/QuestRuntime");

const STAGE = 12296, MARTIN = 10890, CURSE_OF_ARRAV = 11479, MY_ARM = 6528;
let core, quest, next = 4900;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  quest = getRegisteredQuests().find((q) => q.key === "a_kingdom_divided");
});
after(() => PM.emitServerShutdown({}));

function player() {
  const p = new Player(new PlayerSession({ kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} }));
  p.setIndex(next++);
  p.setUsername("akdstage" + p.getIndex());
  p.setLocation(new core.Location(1663, 3670, 0));
  for (const skill of core.Skill.values()) p.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevels(skill, 99, false);
  return p;
}
const sent = (p, varbit = STAGE) => p.getPacketSender().getVarbit(varbit);
const questOf = (key) => getRegisteredQuests().find((q) => q.key === key);
/** What the client draws for a placed multi-object or multi-NPC at the varbit's value. */
const formAt = (definition, value) => definition.transforms[Math.min(value, definition.transforms.length - 1)];
/** The person the client draws for a placed multi-NPC. */
const shown = (p, id) => {
  const { transforms } = CacheDefinitions.getNpc(id), form = transforms[Math.min(sent(p), transforms.length - 1)];
  return form === -1 ? null : CacheDefinitions.getNpc(form).name;
};

test("agreeing to help Martin sends the value for talking to Commander Fullore, and so does a login", () => {
  const p = player();
  for (const key of ["the_depths_of_despair", "the_queen_of_thieves", "the_ascent_of_arceuus", "the_forsaken_tower", "tale_of_the_righteous"]) {
    const done = getRegisteredQuests().find((q) => q.key === key);
    done.setStage(p, done.completionValue);
  }
  PM.emitCustomEvent("npc-dialogue:choice", { player: p, npcId: MARTIN, option: "Yes." });
  assert.equal(quest.getStage(p), 1, "the saved stage is unchanged");
  assert.equal(sent(p), 4);
  p.getPacketSender().sendVarbit(STAGE, 0);
  sendQuestVarps({ player: p });
  assert.equal(sent(p), 4);
});

test("no stage of the story is sent as a value Quest Helper has no step for", () => {
  const p = player();
  const story = [1, 10, 11, 12, 18, 24, 25, 30, 34, 35, 36, 42, 50, 52, 56, 57, 58, 60, 62, 64, 65, 66, 67, 70, 74, 78, 82, 84, 88, 90, 92, 94, 96, 98, 100, 102, 104, 106, 110, 119, 122, 138, 146, 148, 150];
  const values = story.map((stage) => { quest.setStage(p, stage); return sent(p); });
  assert.deepEqual(values.filter((v) => v % 2), []);
  assert.equal(values.at(-1), quest.completionValue);
  values.forEach((v, i) => assert.ok(i === 0 || v >= values[i - 1], `stage ${story[i]} is not sent below the one before it`));
});

// rsprox.com 832babad1e2b4c2d95c87d16d32050e7: 10 until Fuggy talks.
test("A Kingdom Divided: Veos is not replaced before Fuggy has been spoken to", () => {
  const p = player();
  quest.setStage(p, 11);
  assert.equal(sent(p), 10);
  assert.equal(shown(p, 11125), null);
  quest.setStage(p, 12);
  assert.equal(shown(p, 11125), "Cabin Boy Herbert");
});

test("the people of the next meeting stand there: Fullore outside the castle, Martin at The Legless Faun", () => {
  const p = player();
  quest.setStage(p, 25);
  assert.equal(shown(p, 11117), "Commander Fullore");
  quest.setStage(p, 65);
  assert.equal(shown(p, 7897), "Martin Holt");
});

// rsprox.com 9405d6837b8244138374f753124a1f84: 54 at t5446 until the assassin comes at t6150, 80 at t6845 on the way down.
test("A Kingdom Divided: Martin is still in Hosidius too until the assassin comes at the Settlement Ruins, and Rose is found after the way down", () => {
  const p = player();
  quest.setStage(p, 56);
  assert.equal(sent(p), 54);
  assert.equal(shown(p, 7609), "Martin Holt", "Hosidius");
  assert.equal(shown(p, 7896), "Martin Holt", "the Settlement Ruins");
  quest.setStage(p, 57);
  assert.equal(sent(p), 56);
  assert.equal(shown(p, 7609), null);
  assert.equal(shown(p, 7896), "Martin Holt");
  quest.setStage(p, 82);
  assert.equal(sent(p), 80);
});

test("The Curse of Arrav: once Elias is told yes the value is the tomb's, the cave opens when he has seen the jar, the pedestal is empty once the heart is taken", () => {
  const p = player(), arrav = questOf("curse_of_arrav");
  const at = (stage) => { arrav.setStage(p, stage); return sent(p, CURSE_OF_ARRAV); };
  assert.equal(at(2), 4);
  assert.equal(at(4), 6);
  assert.equal(formAt(CacheDefinitions.getObject(50583), at(18)), 55779, "Trollweiss Cave with Enter");
  assert.equal(formAt(CacheDefinitions.getNpc(12105), at(30)), 14129, "Arrav at the fort");
  assert.equal(formAt(CacheDefinitions.getObject(50538), at(50)), 50539, "Pedestal with Take-from");
  assert.equal(formAt(CacheDefinitions.getObject(50538), at(52)), 55777, "the empty Pedestal");
  const values = [2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 30, 32, 34, 38, 42, 44, 46, 48, 50, 52, 56, 58].map(at);
  values.forEach((v, i) => assert.ok(i === 0 || v >= values[i - 1]));
  assert.equal(values.at(-1), 60);
});

test("Making Friends with My Arm: the started quest is sent as the talk with My Arm, and Snowflake is there after the mining", () => {
  const p = player(), friends = questOf("making_friends_with_my_arm");
  friends.setStage(p, 5);
  assert.equal(sent(p, MY_ARM), 10);
  friends.setStage(p, 76);
  assert.equal(formAt(CacheDefinitions.getNpc(8432), sent(p, MY_ARM)), 8431);
});

// rsprox 1695 ticks around t10262: 12276 goes to 32 as the eggs are handed over, 34 as the second memory ends, 36 as the third does, and
// 38 once the Stranger has told where the bark is to come from. Quest Helper sends the player to the grotto at 38 alone.
test("A Night at the Theatre's stages between the eggs and the bark are sent as recorded", () => {
  const theatre = questOf("a_night_at_the_theatre");
  for (const [stage, value] of [[30, 30], [31, 32], [32, 34], [33, 36], [35, 38], [40, 40], [41, 42], [44, 44], [48, 48], [80, 86]]) {
    const p = player();
    theatre.setStage(p, stage);
    assert.equal(sent(p, 12276), value, `saved ${stage}`);
  }
});
