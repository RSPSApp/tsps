// Run after `yarn build`: node --test tests/hunter-clothes-requirements.test.cjs
// Hunter camouflage gear and the strung rabbit foot carry Hunter wield
// requirements on the Wiki (jungle set 4, desert set 10, rabbit foot 24);
// the entries had none, so anyone could wear them. Real dispatch: every
// plugin loaded, real players, the real equip path.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
const helperDir = require("./helpers/isolated-plugin-runtime.cjs")("hunter-clothes-requirements");
process.env.TSPS_CLANS_FILE = path.join(helperDir, "clans.json");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { EquipPacketListener } = require("../dist/net/packet/impl/EquipPacketListener");

let core, next = 9970;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function tryEquip(itemId, levels) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++);
  player.setUsername("huntergear" + next);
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

test("jungle camouflage requires 4 Hunter, desert camouflage 10, rabbit foot 24", () => {
  assert.equal(tryEquip(10057, { HUNTER: 3 }), false, "jungle camo top at 3 Hunter");
  assert.equal(tryEquip(10057, { HUNTER: 4 }), true, "jungle camo top at 4 Hunter");
  assert.equal(tryEquip(10059, { HUNTER: 3 }), false, "jungle camo legs at 3 Hunter");
  assert.equal(tryEquip(10059, { HUNTER: 4 }), true, "jungle camo legs at 4 Hunter");
  assert.equal(tryEquip(10061, { HUNTER: 9 }), false, "desert camo top at 9 Hunter");
  assert.equal(tryEquip(10061, { HUNTER: 10 }), true, "desert camo top at 10 Hunter");
  assert.equal(tryEquip(10063, { HUNTER: 9 }), false, "desert camo legs at 9 Hunter");
  assert.equal(tryEquip(10063, { HUNTER: 10 }), true, "desert camo legs at 10 Hunter");
  assert.equal(tryEquip(10132, { HUNTER: 23 }), false, "strung rabbit foot at 23 Hunter");
  assert.equal(tryEquip(10132, { HUNTER: 24 }), true, "strung rabbit foot at 24 Hunter");
});
