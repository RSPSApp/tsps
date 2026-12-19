// Earthen Nagua forms (Wiki: Earthen Nagua): Normal until a hit leaves it at or below 70% (rsprox 233/03234), then Reinforced; a
// crush special weakens a Reinforced one.
process.env.DISABLE_PLAYER_BOTS = '1';
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, test } = require('node:test');
require('../dist/Server').Server.installProductionPathResolver();
const { PluginManager } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSession } = require('../dist/net/PlayerSession');
const SPAWNS = require('../data/definitions/npc-spawns.json');
const NORMAL = 14420;
const REINFORCED = 14421;
const REINFORCE_SEQ = 12293;
const BREAK_SEQ = 12294;
const DUAL_MACUAHUITL = 28997;
let core, Plugin, index = 7050;

before(async () => {
  await require('../dist/game/cache/CachePipeline').CachePipeline.initialize(path.resolve(__dirname, '..'));
  new (require('../dist/game/definition/loader/impl/NpcDefinitionLoader').NpcDefinitionLoader)().load();
  core = PluginManager.getCoreApi();
  core.RegionManager.init(); core.RegionManager.loadMapFiles(3222, 3218);
  Plugin = require('../plugins/npcs/EarthenNagua.plugin');
  Plugin.register(PluginManager.createApi('EarthenNaguaTest'));
});

function actors(t) {
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(index++); player.setUsername('Nagua' + player.getIndex());
  player.setRights(core.PlayerRights.NONE); player.setRegistered(true);
  player.setAttribute('bot-skip-persistence', true);
  player.setLocation(new core.Location(3222, 3218)); player.setNeedsPlacement(false);
  const npc = PluginManager.spawnNpc({ id: NORMAL, x: 3223, y: 3218, z: 0, wanderRadius: 0 });
  assert.ok(npc?.isRegistered()); npc.setNeedsPlacement(false);
  const anims = [], messages = [];
  t.mock.method(npc, 'performAnimation', a => anims.push(a.getId?.() ?? a.id));
  t.mock.method(player.getPacketSender(), 'sendTypedMessage', (type, text) => messages.push([type, text]));
  t.after(() => { player.setRegistered(false); npc.getCombat().getHitQueue().clear(); PluginManager.removeNpc(npc); });
  return { player, npc, anims, messages };
}

/** One of the player's hits for `damage`, rolled and landed. A special is armed for the roll only. */
function strike(player, npc, damage, { special = false, crush = true } = {}) {
  const original = core.CombatFactory.getHitDamage;
  core.CombatFactory.getHitDamage = () => new core.HitDamage(damage, core.HitMask.RED);
  player.getFightType = () => ({
    getBonusType: () => (crush ? core.BonusManager.ATTACK_CRUSH : core.BonusManager.ATTACK_SLASH),
    getStyle: () => 0,
  });
  player.setSpecialActivated(special);
  try {
    const hit = new core.PendingHit(player, npc, new core.MeleeCombatMethod(), { hitAmount: 1, rollAccuracy: false });
    for (const splat of hit.getHits()) npc.decrementHealth(splat);
  } finally {
    player.setSpecialActivated(false);
    core.CombatFactory.getHitDamage = original;
  }
}

const meleeDefence = npc => [0, 1, 2].map(i => npc.getDefenceBonus(i));

test('every Earthen Nagua spawns in its Normal form, with the Wiki defences and animations', () => {
  const spawns = SPAWNS.filter(spawn => spawn.name === 'Earthen Nagua');
  assert.equal(spawns.length, 25);
  assert.deepEqual([...new Set(spawns.map(spawn => spawn.id))], [NORMAL]);
  for (const [id, defence, attack] of [[NORMAL, [30, 50, 50], 12291], [REINFORCED, [50, 70, 10], 12292]]) {
    const definition = core.NpcDefinition.forId(id);
    assert.deepEqual(definition.getStats().slice(10, 13), defence);
    assert.equal(definition.getAttackAnim(), attack);
    assert.equal(definition.getDefenceAnim(), -1);
  }
});

test('a hit that leaves it at 109 of 160 reinforces it; 114 of 160 and 122 of 160 do not (rsprox 233/03234)', t => {
  const { player, npc, anims, messages } = actors(t);
  strike(player, npc, 38); // 122 of 160, 76%
  assert.equal(npc.getId(), NORMAL);
  strike(player, npc, 8); // 114 of 160, 71%
  assert.equal(npc.getId(), NORMAL);
  assert.deepEqual(meleeDefence(npc), [30, 50, 50]);
  strike(player, npc, 5); // 109 of 160, 68%
  assert.equal(npc.getId(), REINFORCED);
  assert.deepEqual(meleeDefence(npc), [50, 70, 10]);
  assert.deepEqual(anims, [REINFORCE_SEQ]);
  assert.deepEqual(messages, [[core.ChatType.SPAM, Plugin._test.REINFORCED_MESSAGE]]);
});

test('poison does not reinforce it; the next hit does', t => {
  const { player, npc } = actors(t);
  npc.decrementHealth(new core.HitDamage(70, core.HitMask.GREEN));
  assert.equal(npc.getId(), NORMAL);
  strike(player, npc, 1);
  assert.equal(npc.getId(), REINFORCED);
});

test('only a crush special weakens a reinforced one', t => {
  const { player, npc, anims } = actors(t);
  strike(player, npc, 65, { special: true });
  assert.equal(npc.getId(), REINFORCED, 'the hit that reinforces it does not also shatter it');
  strike(player, npc, 5);
  strike(player, npc, 5, { special: true, crush: false });
  assert.equal(npc.getId(), REINFORCED);
  strike(player, npc, 5, { special: true });
  assert.equal(npc.getId(), NORMAL);
  assert.deepEqual(meleeDefence(npc), [0, 0, 0]);
  assert.equal(npc.getDefenceBonus(3), 60, 'magic defence stays');
  assert.deepEqual(anims, [REINFORCE_SEQ, BREAK_SEQ]);
  strike(player, npc, 5);
  assert.equal(npc.getId(), NORMAL, 'a weakened one does not reinforce again');
  Plugin._test.died({ npc });
  assert.deepEqual(meleeDefence(npc), [30, 50, 50]);
});

test('the dual macuahuitl special cannot shatter the armour (Wiki)', t => {
  const { player, npc } = actors(t);
  assert.match(core.ItemDefinition.forId(DUAL_MACUAHUITL).getName(), /^Dual macuahuitl/);
  strike(player, npc, 65);
  player.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(DUAL_MACUAHUITL, 1));
  strike(player, npc, 5, { special: true });
  assert.equal(npc.getId(), REINFORCED);
});
