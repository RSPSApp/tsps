// Run after `yarn build`: node --test tests/sunlight-crossbow-requirements.test.cjs
// The hunters' sunlight crossbow needs 66 Ranged and 50 Hunter to wield (Wiki:
// "requires level 66 Ranged and 50 Hunter to use"); its item-gameplay entry carried
// no requirement, so anyone could equip it. Real dispatch: every plugin loaded, a
// real player, the real equip path.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
const helperDir = require("./helpers/isolated-plugin-runtime.cjs")("sunlight-crossbow-requirements");
process.env.TSPS_CLANS_FILE = path.join(helperDir, "clans.json");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { EquipPacketListener } = require("../dist/net/packet/impl/EquipPacketListener");

let core, next = 9960;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function tryEquip(ranged, hunter) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++);
  player.setUsername("sunbow" + next);
  player.setRegistered(true);
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(new core.Location(3240, 3199, 0));
  player.needsPlacement = false;
  core.World.getPlayers().add(player);
  try {
    const skills = player.getSkillManager();
    skills.setMaxLevels(core.Skill.RANGED, ranged, false);
    skills.setCurrentLevels(core.Skill.RANGED, ranged, false);
    skills.setMaxLevels(core.Skill.HUNTER, hunter, false);
    skills.setCurrentLevels(core.Skill.HUNTER, hunter, false);
    player.getInventory().add(new core.Item(28869, 1));
    EquipPacketListener.equip(player, 28869, 0, 3214);
    const id = player.getEquipment().getItems()[core.Equipment.WEAPON_SLOT]?.getId?.() ?? null;
    return id > 0 ? id : null;
  } finally {
    player.setRegistered(false);
    core.World.getPlayers().remove(player);
    try { core.TaskManager.cancelTasks(player); } catch {}
  }
}

test("66 Ranged and 50 Hunter are both required to wield the sunlight crossbow", () => {
  assert.equal(tryEquip(65, 99), null, "65 Ranged cannot wield it");
  assert.equal(tryEquip(99, 49), null, "49 Hunter cannot wield it");
  assert.equal(tryEquip(66, 50), 28869, "66 Ranged and 50 Hunter can");
});
