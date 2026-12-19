// Real Player, item data and the registered DualMacuahuitl plugin: the swing a player sees and hears.
// rsprox captures 3929 and 3932 (revision 236, about 1,500 swings, mostly on Sarachnis): every swing
// plays pmoon_macuahuitl_crush (10989) with synth_sound 7930 on the same tick, and the player
// blocks with human_unarmedblock (424). Seq 10989 has no frame sounds, so the server sends 7930.
// See docs/weapon-data.md "Dual macuahuitl".
process.env.DISABLE_PLAYER_BOTS = '1';
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, test } = require('node:test');
require('../dist/Server').Server.installProductionPathResolver();
const { PluginManager } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSession } = require('../dist/net/PlayerSession');
let core, index = 6900;

before(async () => {
  await require('../dist/game/cache/CachePipeline').CachePipeline.initialize(path.resolve(__dirname, '..'));
  require('../plugins/items/ItemDefinitionLoader.plugin').register({ log() {}, onPlayerLogin() {}, registerContentEndpoint() {} });
  new (require('../dist/game/definition/loader/impl/NpcDefinitionLoader').NpcDefinitionLoader)().load();
  core = PluginManager.getCoreApi();
  require('../plugins/combat/specials/DualMacuahuitl.SpecialAttack')(PluginManager.createApi('DualMacuahuitlSwingTest'));
});

function player(t, weapon) {
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(index++); p.setUsername('MacuaTest' + p.getIndex());
  p.setRights(core.PlayerRights.NONE); p.setAttribute('bot-skip-persistence', true);
  p.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(weapon, 1));
  core.WeaponInterfaceManager.assign(p);
  t.after(() => core.TaskManager.cancelTasks(p.getIndex()));
  return p;
}

for (const id of [28997, 29850]) {
  test('dual macuahuitl ' + id + ' swings pmoon_macuahuitl_crush with its sound in every style', t => {
    const p = player(t, id), victim = player(t, 4151);
    const npc = new core.NPC(core.NpcIdentifiers.SAND_CRAB, new core.Location(3223, 3218));
    for (const fightType of p.getWeapon().getFightType()) {
      p.setFightType(fightType);
      assert.equal(p.getAttackAnim(npc), 10989, fightType.name + ' on an NPC');
      assert.equal(p.getAttackAnim(victim), 10989, fightType.name + ' on a player');
      assert.equal(p.getAttackSound()?.getId(), 7930, fightType.name + ' sound');
    }
    assert.equal(p.getBlockAnim(), 424);
  });
}
