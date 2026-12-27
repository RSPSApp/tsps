// From server/: node --test tests/desert-treasure-i-kamil-stranger.test.cjs (after yarn build).
// Desert Treasure I: Kamil's immunity to non-fire magic effects (binds, freezes, curses), and
// the Stranger's repeated dragon dagger specials (Wiki, Kamil / Stranger; capture 231/00414).
const assert = require('node:assert/strict');
const { test, before } = require('node:test');
const path = require('node:path');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
const { PluginManager } = require('../dist/plugins/PluginManager');
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { NpcDefinitionLoader } = require('../dist/game/definition/loader/impl/NpcDefinitionLoader');
const { RegionManager } = require('../dist/game/collision/RegionManager');
const core = PluginManager.getCoreApi();
const N = core.NpcIdentifiers;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  new NpcDefinitionLoader().load();
  RegionManager.init();
});

const noop = () => {};

/** The unit api the parity suite uses: a stand-in task queue and spawner over the real core. */
function unitApi() {
  const tasks = [];
  const spawned = [];
  const api = {
    core: {
      ...core,
      TaskManager: { submit: task => { task.setRunning(true); tasks.push(task); } },
      WeaponInterfaceManager: { assign: noop },
      RegionManager: { canMove: () => true },
    },
    spawnNpc: definition => {
      const npc = { ...definition, getId: () => definition.id, getOwner: () => definition.owner,
        getLocation: () => new core.Location(definition.x, definition.y, definition.z), attacked: [], said: [], override: null,
        forceChat: text => npc.said.push(text), setCombatOverride: override => { npc.override = override; },
        getCombat: () => ({ attack: target => npc.attacked.push(target) }) };
      spawned.push(npc);
      return npc;
    },
    removeNpc: noop,
  };
  return { api, tasks, spawned };
}

const spellOf = key => ({ getSpellContext: () => ({ spell: core.CombatSpells[key] }), getSpell: () => core.CombatSpells[key] });

test("Kamil: bind, ice and curse effects are refused, fire effects still land (Wiki, Kamil)", () => {
  const { api } = unitApi();
  const unit = require('../plugins/quests/dt1/Bosses.DesertTreasureI')(api);
  const kamil = { getId: () => N.KAMIL };
  const refused = (spellKey) => {
    const event = { target: kamil, spell: core.CombatSpells[spellKey], hit: spellOf(spellKey), allowed: true };
    unit.kamilMagicEffects(event);
    return event.allowed;
  };
  assert.equal(refused('BIND'), false, 'bind does not take hold');
  assert.equal(refused('SNARE'), false, 'snare does not take hold');
  assert.equal(refused('ENTANGLE'), false, 'entangle does not take hold');
  assert.equal(refused('ICE_BARRAGE'), false, "an ice spell's freeze does not take hold");
  assert.equal(refused('WATER_BLAST'), false, 'other magic effects are refused too');
  assert.equal(refused('FIRE_BLAST'), true, 'a fire spell keeps its effect');
  assert.equal(refused('CURSE'), false, 'curses are refused through the utility check as well');

  const other = { target: { getId: () => 999 }, spell: core.CombatSpells.BIND, allowed: true };
  unit.kamilMagicEffects(other);
  assert.equal(other.allowed, true, 'another npc is untouched');
});

test('the Stranger punctures: his own player\'s swing, and the presentation the capture sends', (t) => {
  const { api } = unitApi();
  const unit = require('../plugins/quests/dt1/Stranger.DesertTreasureI')(api, {
    quest: { getStage: () => 11 }, stageHunt: 11, stageComplete: 15, inBossArea: () => false,
    diamonds: { blood: 1, ice: 2, smoke: 3, shadow: 4 },
  });
  const owner = { isPlayer: () => true };
  const strangerWith = target => ({
    getId: () => N.STRANGER,
    getOwner: () => owner,
    getCombat: () => ({ getTarget: () => target }),
    getCombatMethod: () => 'ordinary',
  });
  assert.equal(unit.picksPuncture(strangerWith(owner), () => 0), true, 'a winning roll on his player punctures');
  assert.equal(unit.picksPuncture(strangerWith({ isPlayer: () => true }), () => 0), false, 'never at another player');

  const animations = [];
  const graphics = [];
  const npc = {
    isPlayer: () => false,
    getLocation: () => new core.Location(3169, 3487, 0),
    getCombat: () => ({ getTarget: () => owner }),
    performAnimation: animation => animations.push(animation.getId()),
    performGraphic: graphic => graphics.push(graphic),
  };
  const sounds = ['sendSound', 'sendSoundToFighters', 'playAreaSound', 'playAreaSoundAt']
    .filter((name) => typeof core.Sounds[name] === 'function')
    .map((name) => t.mock.method(core.Sounds, name, () => {}).mock);
  new unit.PunctureCombat().start(npc);
  assert.equal(sounds.reduce((total, mock) => total + mock.callCount(), 0), 0,
    'no sound: the capture has none on ticks 1119, 1131 and 1147, with area sounds on others');
  assert.deepEqual(animations, [1062], 'puncture (capture tick 1119)');
  assert.equal(graphics.length, 1);
  assert.equal(graphics[0].id, 252, 'sp_attack_puncture_spotanim');
  assert.equal(graphics[0].height, 96, 'at the capture\'s height');
});

test('a grasp on Kamil rolls no bind: a refused effect takes the grasp roll with it', (t) => {
  const { api } = unitApi();
  const unit = require('../plugins/quests/dt1/Bosses.DesertTreasureI')(api);
  const hooks = PluginManager.createApi('dt1-kamil-grasp-test');
  hooks.onCustomEvent('magic:hit-effects', unit.kamilMagicEffects);

  const spell = core.CombatSpells.UNDEAD_GRASP;
  const caster = { isPlayer: () => true, getAttribute: () => 0 };
  const graspHit = (targetId) => {
    const shown = [];
    let applied = true;
    const context = { spell, data: new Map() };
    const target = {
      getId: () => targetId,
      isPlayer: () => false,
      performGraphic: graphic => shown.push(graphic.getId()),
    };
    const hit = {
      isAccurate: () => true,
      getAttacker: () => caster,
      getTarget: () => target,
      getSpellContext: () => context,
      getHits: () => [{ getUncappedDamage: () => 12, getDamage: () => 12 }],
      getTotalDamage: () => 12,
      spellEffectApplied: () => applied,
      setSpellEffectApplied: value => { applied = value; },
    };
    return { hit, shown, context };
  };

  t.mock.method(Math, 'random', () => 0); // a roll that would bind on anyone else
  const onKamil = graspHit(N.KAMIL);
  spell.onHitCalc(onKamil.hit);
  assert.equal(onKamil.hit.spellEffectApplied(), false, "Kamil's handler refused the effect");
  assert.deepEqual(onKamil.shown, [], 'no bind graphic is shown on Kamil');
  assert.equal(onKamil.context.data.get('arceuus:grasp-binds'), undefined, 'no bind is queued for finishCast to land');

  const elsewhere = graspHit(999);
  spell.onHitCalc(elsewhere.hit);
  assert.equal(elsewhere.hit.spellEffectApplied(), true);
  assert.deepEqual(elsewhere.shown, [1863], 'the same roll binds on anyone else (Undead Grasp, bound graphic)');
  assert.equal(elsewhere.context.data.get('arceuus:grasp-binds'), elsewhere.hit.getTarget());
});
