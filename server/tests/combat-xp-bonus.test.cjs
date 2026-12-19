// Run after yarn build: node --test tests/combat-xp-bonus.test.cjs
// The monster combat XP bonus (docs/combat-xp-bonus.md): the multiplier an NPC puts on the per-damage
// combat and Hitpoints XP a player gets for damaging it.
process.env.DISABLE_PLAYER_BOTS = '1';
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, test } = require('node:test');
require('../dist/Server').Server.installProductionPathResolver();
const { PluginManager } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSession } = require('../dist/net/PlayerSession');
let core, index = 7150;

before(async () => {
  await require('../dist/game/cache/CachePipeline').CachePipeline.initialize(path.resolve(__dirname, '..'));
  new (require('../dist/game/definition/loader/impl/NpcDefinitionLoader').NpcDefinitionLoader)().load();
  core = PluginManager.getCoreApi();
  core.RegionManager.init(); core.RegionManager.loadMapFiles(3222, 3218);
  core.GameConstants.EXPERIENCE_MULTIPLIER = 1;
});

function newPlayer(t) {
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(index++); player.setUsername('XpBonus' + player.getIndex());
  player.setRights(core.PlayerRights.NONE); player.setRegistered(true);
  player.setAttribute('bot-skip-persistence', true);
  player.setLocation(new core.Location(3222, 3218)); player.setNeedsPlacement(false);
  t.after(() => player.setRegistered(false));
  return player;
}

function spawn(t, gameval) {
  const id = typeof gameval === 'number' ? gameval : core.CacheDefinitions.getNpcId(gameval);
  const npc = PluginManager.spawnNpc({ id, x: 3223, y: 3218, z: 0, wanderRadius: 0 });
  assert.ok(npc?.isRegistered(), `spawned ${gameval}`); npc.setNeedsPlacement(false);
  t.after(() => { npc.getCombat().getHitQueue().clear(); PluginManager.removeNpc(npc); });
  return npc;
}

const skillIndex = (...skills) => skills.map(skill => core.Skill[skill].getIndex());
const METHODS = { melee: () => new core.MeleeCombatMethod(), ranged: () => new core.RangedCombatMethod(), magic: () => core.CombatFactory.MAGIC_COMBAT };

/** One landed hit of `damage` through the real constructor and queue, which pay its XP. */
function land(player, npc, style, damage, skills) {
  if (style === 'magic' && !player.getCombat().getCastSpell()) player.getCombat().setCastSpell(core.CombatSpells.FIRE_STRIKE.getSpell());
  const hit = new core.PendingHit(player, npc, METHODS[style](), { damage, rollAccuracy: false, experienceSkills: skillIndex(...skills) });
  core.CombatFactory.addPendingHit(hit);
  return hit;
}

/** The XP each named skill gained while `act` ran. */
function gained(player, skills, act) {
  const manager = player.getSkillManager();
  const before = skills.map(skill => manager.getExperience(core.Skill[skill]));
  act();
  return Object.fromEntries(skills.map((skill, i) => [skill, manager.getExperience(core.Skill[skill]) - before[i]]));
}

test('defensive autocast Defence XP takes the multiplier like the hit\'s other awards', t => {
  const player = newPlayer(t);
  const npc = spawn(t, core.NpcIdentifiers.SAND_CRAB);
  npc.setCombatXpMultiplier(1.5);
  assert.deepEqual(gained(player, ['MAGIC', 'DEFENCE', 'HITPOINTS'], () => land(player, npc, 'magic', 10, ['MAGIC', 'DEFENCE'])),
    { MAGIC: 20, DEFENCE: 15, HITPOINTS: 20 });
  npc.setCombatXpMultiplier(1);
  assert.deepEqual(gained(player, ['MAGIC', 'DEFENCE', 'HITPOINTS'], () => land(player, npc, 'magic', 3, ['MAGIC', 'DEFENCE'])),
    { MAGIC: 4, DEFENCE: 3, HITPOINTS: 4 }, 'unchanged without a bonus: 1.33 Magic and 1 Defence per damage');
});
