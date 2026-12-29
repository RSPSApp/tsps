// Run after `yarn build`: node --test tests/pvp-armour-requirements.test.cjs
// Bounty Hunter (PvP) gear requirements per the wiki: melee weapons 75 Attack
// (Statius's warhammer 75 Strength), Morrigan's thrown weapons 75 Ranged, every
// armour piece 78 Defence, Zuriel's staff 30 Attack and 75 Magic. The entries
// carried shifted values (78s and Defence 20), so anyone could equip most pieces.
// Real dispatch: every plugin loaded, real players, the real equip path.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
const helperDir = require("./helpers/isolated-plugin-runtime.cjs")("pvp-armour-requirements");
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
  player.setUsername("pvpgear" + next);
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

test("PvP weapons require 75 in their combat skill (Zuriel's staff also 30 Attack)", () => {
  assert.equal(tryEquip(22610, { ATTACK: 74 }), false, "Vesta's spear at 74 Attack");
  assert.equal(tryEquip(22610, { ATTACK: 75 }), true, "Vesta's spear at 75 Attack");
  assert.equal(tryEquip(22622, { STRENGTH: 74 }), false, "Statius's warhammer at 74 Strength");
  assert.equal(tryEquip(22622, { STRENGTH: 75 }), true, "Statius's warhammer at 75 Strength");
  assert.equal(tryEquip(22634, { RANGED: 74 }), false, "Morrigan's throwing axe at 74 Ranged");
  assert.equal(tryEquip(22634, { RANGED: 75 }), true, "Morrigan's throwing axe at 75 Ranged");
  assert.equal(tryEquip(22647, { ATTACK: 29 }), false, "Zuriel's staff at 29 Attack");
  assert.equal(tryEquip(22647, { MAGIC: 74 }), false, "Zuriel's staff at 74 Magic");
  assert.equal(tryEquip(22647, { ATTACK: 30, MAGIC: 75 }), true, "Zuriel's staff at 30 Attack and 75 Magic");
});

test("PvP armour requires 78 Defence on every piece", () => {
  for (const id of [22616, 22628, 22625, 22638, 22650]) {
    assert.equal(tryEquip(id, { DEFENCE: 77 }), false, `${id} at 77 Defence`);
    assert.equal(tryEquip(id, {}), true, `${id} at 99 Defence`);
  }
});
