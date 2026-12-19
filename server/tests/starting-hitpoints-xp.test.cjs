// Run after `yarn build`: node --test tests/starting-hitpoints-xp.test.cjs
// Wiki (Hitpoints): a new account starts at level 10 with 1,154 experience. It was 1,184 (#786).
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { before, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { SkillManager } = require("../dist/game/content/skill/SkillManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { Skill } = require("../dist/game/model/Skill");

const START_XP = 1154;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
});

function player() {
  const p = new Player(null);
  p.getSession = () => ({ sendClientPacket: () => true, write: () => true });
  p.setUsername("starthp");
  return p;
}

test("a new player has exactly level 10 Hitpoints, also after the login baseline", () => {
  const skills = player().getSkillManager();
  assert.equal(skills.getExperience(Skill.HITPOINTS), START_XP);
  skills.ensureCombatBaseline();
  assert.equal(skills.getExperience(Skill.HITPOINTS), START_XP);
  assert.equal(skills.getMaxLevel(Skill.HITPOINTS), 10);
});

test("the login baseline raises Hitpoints below level 10 and keeps anything above it", () => {
  const skills = player().getSkillManager();
  const hp = Skill.HITPOINTS.getIndex();
  for (const [saved, expected] of [[0, START_XP], [1184, 1184], [5000, 5000]]) {
    skills.skills.experience[hp] = saved;
    skills.ensureCombatBaseline();
    assert.equal(skills.getExperience(Skill.HITPOINTS), expected, `saved ${saved}`);
  }
});

function assertStartingSkills(skills) {
  const hp = Skill.HITPOINTS.getIndex();
  assert.equal(skills.experience[hp], START_XP);
  assert.equal(skills.level[hp], 10);
}

test("a JSON save without skills loads level 10 Hitpoints", () => {
  const plugin = require("../plugins/persistence/JsonPlayerPersistence.plugin");
  plugin.register({ getSkillManager: () => SkillManager, setPlayerPersistence() {}, log() {} });
  assertStartingSkills(plugin.JsonPlayerPersistence.prototype.defaultSkills());
});

test("a SQLite save without skills loads level 10 Hitpoints", async (t) => {
  const plugin = require("../plugins/persistence/SqlitePlayerPersistence.plugin");
  const Store = plugin.SqlitePlayerPersistence;
  const { DATABASE_PATH, IMPORT_LEGACY_JSON } = Store;
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "starting-hitpoints-"));
  Store.DATABASE_PATH = path.join(directory, "players.sqlite"); // never the server's own saves
  Store.IMPORT_LEGACY_JSON = false;
  let store;
  t.after(async () => {
    Object.assign(Store, { DATABASE_PATH, IMPORT_LEGACY_JSON });
    const writer = store?.writer;
    if (store) store.writer = null; // so its exit doesn't start another
    await writer?.terminate();
    store?.database.close();
    fs.rmSync(directory, { recursive: true, force: true });
  });
  plugin.register({ getSkillManager: () => SkillManager, setPlayerPersistence(value) { store = value; }, log() {} });
  assertStartingSkills(store.defaultSkills());
});
