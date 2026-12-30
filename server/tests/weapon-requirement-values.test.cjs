// Run after `yarn build`: node --test tests/weapon-requirement-values.test.cjs
// Wiki wield requirements by exact id: blisterwood sickle 50 Attack; twisted
// bow 85 Ranged; dragon hunter lance 78 Attack (since the 11 May 2022
// rebalance); oak blackjack(o) 10 Attack and 10 Thieving; willow blackjack(o)
// 20 Attack and 20 Thieving; maple blackjack 30 Thieving. The entries had
// none, or the wrong level, so anyone (or a too-low level) could wield them.
// Real dispatch: every plugin loaded, real players, the real equip path.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
const helperDir = require("./helpers/isolated-plugin-runtime.cjs")("weapon-requirement-values");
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
  player.setUsername("weaponreq" + next);
  player.setRegistered(true);
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(new core.Location(3240, 3199, 0));
  player.needsPlacement = false;
  core.World.getPlayers().add(player);
  try {
    const skills = player.getSkillManager();
    for (const skill of core.Skill.values()) { skills.setMaxLevels(skill, 1, false); skills.setCurrentLevels(skill, 1, false); }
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

test("blisterwood sickle requires 50 Attack", () => {
  assert.equal(tryEquip(24697, { ATTACK: 49 }), false);
  assert.equal(tryEquip(24697, { ATTACK: 50 }), true);
});

test("twisted bow requires 85 Ranged", () => {
  assert.equal(tryEquip(20997, { RANGED: 84 }), false);
  assert.equal(tryEquip(20997, { RANGED: 85 }), true);
});

test("dragon hunter lance requires 78 Attack", (t) => {
  // The lance also needs Barbarian Training parts (quest-equipment); with
  // those requirements off this isolates the Attack level.
  const readConfig = PM.getPluginConfig.bind(PM);
  t.mock.method(PM, "getPluginConfig", (key, fallback) => key === "quests:equipment-requirements" ? false : readConfig(key, fallback));
  assert.equal(tryEquip(22978, { ATTACK: 77 }), false);
  assert.equal(tryEquip(22978, { ATTACK: 78 }), true);
});

test("oak blackjack(o) requires 10 Attack and 10 Thieving", () => {
  assert.equal(tryEquip(6408, { ATTACK: 9, THIEVING: 10 }), false);
  assert.equal(tryEquip(6408, { ATTACK: 10, THIEVING: 9 }), false);
  assert.equal(tryEquip(6408, { ATTACK: 10, THIEVING: 10 }), true);
});

test("willow blackjack(o) requires 20 Attack and 20 Thieving", () => {
  assert.equal(tryEquip(6412, { ATTACK: 19, THIEVING: 20 }), false);
  assert.equal(tryEquip(6412, { ATTACK: 20, THIEVING: 19 }), false);
  assert.equal(tryEquip(6412, { ATTACK: 20, THIEVING: 20 }), true);
});

test("maple blackjack requires 30 Thieving", () => {
  assert.equal(tryEquip(6416, { THIEVING: 29 }), false);
  assert.equal(tryEquip(6416, { THIEVING: 30 }), true);
});
