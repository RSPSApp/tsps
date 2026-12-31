// Run after `yarn build`: node --test tests/armour-requirement-values.test.cjs
// Wiki wield requirements by exact id: initiate cuisse 20 Defence and
// 10 Prayer (its sallet and hauberk already had them; the cuisse had only
// 10 Defence); runner hat and runner hat (l) 45 Defence (the other Penance
// hats already had 45; the runner hats had 40); spatula 10 Attack and
// rolling pin 40 Attack (both had none). Real dispatch: every plugin
// loaded, real players, the real equip path. The cuisse's Recruitment
// Drive completion and the kitchen weapons' Recipe for Disaster subquests
// are quest-equipment's gates, waived here to isolate the skill levels.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
const helperDir = require("./helpers/isolated-plugin-runtime.cjs")("armour-requirement-values");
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

function waiveQuestEquipment(t) {
  const readConfig = PM.getPluginConfig.bind(PM);
  t.mock.method(PM, "getPluginConfig", (key, fallback) => key === "quests:equipment-requirements" ? false : readConfig(key, fallback));
}

function tryEquip(itemId, levels) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++);
  player.setUsername("armourreq" + next);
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

test("initiate cuisse requires 20 Defence and 10 Prayer", (t) => {
  waiveQuestEquipment(t);
  assert.equal(tryEquip(5576, { DEFENCE: 19, PRAYER: 10 }), false);
  assert.equal(tryEquip(5576, { DEFENCE: 20, PRAYER: 9 }), false);
  assert.equal(tryEquip(5576, { DEFENCE: 20, PRAYER: 10 }), true);
});

test("runner hat requires 45 Defence", () => {
  assert.equal(tryEquip(10549, { DEFENCE: 44 }), false);
  assert.equal(tryEquip(10549, { DEFENCE: 45 }), true);
});

test("runner hat (l) requires 45 Defence", () => {
  assert.equal(tryEquip(24533, { DEFENCE: 44 }), false);
  assert.equal(tryEquip(24533, { DEFENCE: 45 }), true);
});

test("spatula requires 10 Attack", (t) => {
  waiveQuestEquipment(t);
  assert.equal(tryEquip(7439, { ATTACK: 9 }), false);
  assert.equal(tryEquip(7439, { ATTACK: 10 }), true);
});

test("rolling pin requires 40 Attack", (t) => {
  waiveQuestEquipment(t);
  assert.equal(tryEquip(7445, { ATTACK: 39 }), false);
  assert.equal(tryEquip(7445, { ATTACK: 40 }), true);
});
