// Run after `yarn build`: node --test tests/login-current-hitpoints.test.cjs
// Current Hitpoints persist through logout, also below 10: rsprox 243/923325 (a normal world) logs in at tick 0 with
// hitpoints level 6 at 953,527 xp. Loading a save used to raise the current level to at least 10.
// Real engine: real Players through PlayerSave.fromPlayer, a JSON round trip, applyToPlayer and the login baseline.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
const { SkillManager } = require("../dist/game/content/skill/SkillManager");
const { Skill } = require("../dist/game/model/Skill");

let persistence;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  const Json = require("../plugins/persistence/JsonPlayerPersistence.plugin");
  Json.register({ getSkillManager: () => SkillManager, setPlayerPersistence() {}, log() {} });
  persistence = new Json.JsonPlayerPersistence();
});

function player(name) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setUsername(name);
  return p;
}

function relog(before) {
  const json = JSON.stringify(PlayerSave.fromPlayer(before), persistence.replacer.bind(persistence));
  const after = player(before.getUsername());
  persistence.hydratePlayerSave(JSON.parse(json, persistence.reviver.bind(persistence))).applyToPlayer(after);
  after.getSkillManager().ensureCombatBaseline(); // what Player.onLogin runs
  return after.getSkillManager();
}

test("current Hitpoints below 10 survive a save and login", () => {
  for (const current of [1, 6, 9]) {
    const before = player("lowhp");
    const skills = before.getSkillManager();
    skills.skills.experience[Skill.HITPOINTS.getIndex()] = 953527;
    skills.skills.maxLevel[Skill.HITPOINTS.getIndex()] = 72;
    skills.skills.level[Skill.HITPOINTS.getIndex()] = current;
    const after = relog(before);
    assert.equal(after.getCurrentLevel(Skill.HITPOINTS), current, `saved ${current}`);
    assert.equal(after.getMaxLevel(Skill.HITPOINTS), 72);
  }
});

test("a save holding 0 Hitpoints loads with 1, and a fresh account still has 10", () => {
  const dead = player("zerohp");
  dead.getSkillManager().skills.level[Skill.HITPOINTS.getIndex()] = 0;
  assert.equal(relog(dead).getCurrentLevel(Skill.HITPOINTS), 1);

  const fresh = relog(player("freshhp"));
  assert.equal(fresh.getCurrentLevel(Skill.HITPOINTS), 10);
  assert.equal(fresh.getMaxLevel(Skill.HITPOINTS), 10);
});

test("a drained Prayer of 0 survives a save and login; a fresh account still starts at 1", () => {
  // rsprox 243/923325 tick 0 (normal world): stat=prayer, level=0, experience=422,562.
  const drained = player("zeroprayer");
  const skills = drained.getSkillManager();
  skills.skills.experience[Skill.PRAYER.getIndex()] = 422562;
  skills.skills.maxLevel[Skill.PRAYER.getIndex()] = 64;
  skills.skills.level[Skill.PRAYER.getIndex()] = 0;
  const after = relog(drained);
  assert.equal(after.getCurrentLevel(Skill.PRAYER), 0);
  assert.equal(after.getMaxLevel(Skill.PRAYER), 64);

  const fresh = relog(player("freshprayer"));
  assert.equal(fresh.getCurrentLevel(Skill.PRAYER), 1);
  assert.equal(fresh.getCurrentLevel(Skill.COOKING), 1);
});
