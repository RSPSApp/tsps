// Run after `yarn build`: node --test tests/akd-native-stages.test.cjs
//
// A Kingdom Divided's progress as the client gets it (varbit 12296). Quest Helper has a step for even values only, and the cache's
// people for the next meeting stand there from the even value on.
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

const STAGE = 12296, MARTIN = 10890;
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
const sent = (p) => p.getPacketSender().getVarbit(STAGE);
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

test("the people of the next meeting stand there: Fullore outside the castle, Martin at The Legless Faun", () => {
  const p = player();
  quest.setStage(p, 25);
  assert.equal(shown(p, 11117), "Commander Fullore");
  quest.setStage(p, 65);
  assert.equal(shown(p, 7897), "Martin Holt");
});
