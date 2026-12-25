// Run after `yarn build`: node --test tests/keris-partisan-amascut-stats.test.cjs
// The keris partisan of Amascut (Wiki): +108 stab and +67 strength inside the Tombs of Amascut, "up from +58 and +45".
// Real engine: every plugin loaded, a real Player who equips by inventory click and goes in and out by teleport.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
require("./helpers/isolated-plugin-runtime.cjs")("keris-amascut");
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
const { DamageFormulas } = require("../dist/game/content/combat/formula/DamageFormulas");
const { EquipPacketListener } = require("../dist/net/packet/impl/EquipPacketListener");

const ROOM = [3680, 5280, 0]; // a room of the raid
const LOBBY = [3359, 9120, 0];
const DESERT = [3351, 2776, 0];

let core;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  new NpcDefinitionLoader().load();
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

const at = ([x, y, z]) => new core.Location(x, y, z);

function player(t, start) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(9971); p.setUsername("amascut"); p.setRegistered(true); p.setAttribute("bot-skip-persistence", true);
  t.after(() => p.setRegistered(false));
  p.setLocation(at(start));
  for (const skill of [core.Skill.ATTACK, core.Skill.STRENGTH]) {
    p.getSkillManager().setMaxLevel(skill, 99);
    p.getSkillManager().setCurrentLevels(skill, 99);
  }
  return p;
}

/** Wields it by the inventory click. */
function wield(p, id) {
  p.getInventory().resetItems();
  p.getInventory().adds(id, 1);
  EquipPacketListener.equip(p, id, 0, require("../dist/game/model/container/impl/Inventory").Inventory.INTERFACE_ID);
  assert.equal(p.getEquipment().getItems()[core.Equipment.WEAPON_SLOT].getId(), id, "wielded");
}

/** [stab, slash, crush, strength, prayer] of what is worn. */
function worn(p) {
  const { BonusManager: B } = core;
  const attack = p.getBonusManager().getAttackBonus(), other = p.getBonusManager().getOtherBonus();
  return [attack[B.ATTACK_STAB], attack[B.ATTACK_SLASH], attack[B.ATTACK_CRUSH], other[B.STRENGTH], other[B.PRAYER]];
}
const INSIDE = [108, -2, 57, 67, 3];
const OUTSIDE = [58, -2, 57, 45, 3];

test("the partisan of Amascut has its higher stab and strength in the tombs only, from the tile it enters on", (t) => {
  const p = player(t, DESERT);
  wield(p, core.ItemIdentifiers.KERIS_PARTISAN_OF_AMASCUT);
  assert.deepEqual(worn(p), OUTSIDE);
  const max = () => DamageFormulas.calculateMaxMeleeHit(p);
  const outside = max();
  p.moveTo(at(ROOM));
  assert.deepEqual(worn(p), INSIDE, "teleported in");
  assert.ok(max() > outside, `${max()} against ${outside}`);
  p.moveTo(at(LOBBY));
  assert.deepEqual(worn(p), OUTSIDE, "back in the lobby");
  assert.equal(max(), outside);
});

test("swapped to inside the tombs it has them at once, and a plain partisan never", (t) => {
  const p = player(t, ROOM);
  wield(p, core.ItemIdentifiers.KERIS_PARTISAN);
  assert.deepEqual(worn(p), OUTSIDE, "a keris partisan's own stats");
  wield(p, core.ItemIdentifiers.KERIS_PARTISAN_OF_AMASCUT);
  assert.deepEqual(worn(p), INSIDE);
  wield(p, core.ItemIdentifiers.KERIS_PARTISAN_OF_BREACHING);
  assert.deepEqual(worn(p), OUTSIDE);
});
