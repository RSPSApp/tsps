// Run after `yarn build`: node --test tests/felling-axe-requirements.test.cjs
// The felling axes carry Attack wield requirements on the Wiki (steel 5,
// black 10, mithril 20, adamant 30, rune 40, crystal 70 Attack and 50
// Agility); the entries had none, so anyone could wield them. Real
// dispatch: every plugin loaded, real players, the real equip path.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
const helperDir = require("./helpers/isolated-plugin-runtime.cjs")("felling-axe-requirements");
process.env.TSPS_CLANS_FILE = path.join(helperDir, "clans.json");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { EquipPacketListener } = require("../dist/net/packet/impl/EquipPacketListener");

let core, next = 9970, sote;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  sote = require("../plugins/quests/QuestRuntime").questNamed("Song of the Elves");
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function tryEquip(itemId, levels, completeSote = false) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++);
  player.setUsername("fellinggear" + next);
  player.setRegistered(true);
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(new core.Location(3240, 3199, 0));
  player.needsPlacement = false;
  core.World.getPlayers().add(player);
  try {
    const skills = player.getSkillManager();
    for (const skill of core.Skill.values()) { skills.setMaxLevels(skill, 99, false); skills.setCurrentLevels(skill, 99, false); }
    for (const [name, level] of Object.entries(levels)) {
      skills.setMaxLevels(core.Skill[name], level, false);
      skills.setCurrentLevels(core.Skill[name], level, false);
    }
    if (completeSote) sote.setStage(player, sote.completionValue);
    player.getInventory().add(new core.Item(itemId, 1));
    EquipPacketListener.equip(player, itemId, 0, 3214);
    const worn = player.getEquipment().getItems().map(i => i?.getId?.() ?? 0);
    return worn.includes(itemId);
  } finally {
    player.setRegistered(false);
    core.World.getPlayers().remove(player);
    try { core.TaskManager.cancelTasks(player); } catch {}
  }
}

test("felling axes require their Attack levels (crystal also 50 Agility)", () => {
  for (const [id, level] of [[28202, 5], [28205, 10], [28208, 20], [28211, 30], [28214, 40]]) {
    assert.equal(tryEquip(id, { ATTACK: level - 1 }), false, `${id} at ${level - 1} Attack`);
    assert.equal(tryEquip(id, { ATTACK: level }), true, `${id} at ${level} Attack`);
  }
  for (const id of [28220, 28223]) {
    assert.equal(tryEquip(id, { ATTACK: 69 }, true), false, `${id} at 69 Attack`);
    assert.equal(tryEquip(id, { AGILITY: 49 }, true), false, `${id} at 49 Agility`);
    assert.equal(tryEquip(id, { ATTACK: 70, AGILITY: 50 }, true), true, `${id} at 70 Attack and 50 Agility`);
  }
});

for (const id of [28220, 28223]) {
  test(`crystal felling axe ${id} cannot be equipped before Song of the Elves`, () => {
    assert.equal(tryEquip(id, { ATTACK: 70, AGILITY: 50 }), false);
  });
}
