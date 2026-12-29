// Run after `yarn build`: node --test tests/mining-gloves-requirements.test.cjs
// The Mining Guild gloves carry Mining wield requirements on the Wiki
// (20 / 55 / 70); the entries had none, so anyone could wear them. Real
// dispatch: every plugin loaded, real players, the real equip path.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
const helperDir = require("./helpers/isolated-plugin-runtime.cjs")("mining-gloves-requirements");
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
  player.setUsername("mininggear" + next);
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

test("mining gloves require 20, 55 and 70 Mining respectively", () => {
  assert.equal(tryEquip(21343, { MINING: 19 }), false, "mining gloves at 19 Mining");
  assert.equal(tryEquip(21343, { MINING: 20 }), true, "mining gloves at 20 Mining");
  assert.equal(tryEquip(21345, { MINING: 54 }), false, "superior mining gloves at 54 Mining");
  assert.equal(tryEquip(21345, { MINING: 55 }), true, "superior mining gloves at 55 Mining");
  assert.equal(tryEquip(21392, { MINING: 69 }), false, "expert mining gloves at 69 Mining");
  assert.equal(tryEquip(21392, { MINING: 70 }), true, "expert mining gloves at 70 Mining");
});
