// Run after `yarn build`: node --test tests/galvek-combat.test.cjs
// Galvek's ordinary attacks (Dragon Slayer II, #8062, docs/galvek.md): before his own combat method he fell
// back to the definition's first attack type, melee in every phase. These drive the method the server
// actually selects for him (captured from the quest plugin's own registration, then registered for real),
// on a real summoned Galvek from the quest's own spawn.
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, test } = require('node:test');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { NpcDefinitionLoader } = require('../dist/game/definition/loader/impl/NpcDefinitionLoader');
const { PluginManager } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const core = PluginManager.getCoreApi();
const { Location, Skill, World } = core;
let quest;
const registrations = [];

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  new NpcDefinitionLoader().load();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(1631, 5735); // the ship's deck, for real walking
  // Real core, every other hook a no-op: only the fight code is exercised. Combat-method registrations
  // are captured instead, so the wiring itself is under test.
  const noop = () => {};
  const api = new Proxy({
    core,
    getPluginConfig: (_key, fallback) => fallback,
    registerNpcCombatMethodProvider: (ids, ctor, options) => registrations.push({ ids, ctor, options }),
  }, {
    get: (target, key) => (key in target ? target[key] : noop),
  });
  quest = require('../plugins/quests/quests/DragonSlayerII.Quest');
  quest(api);
  // Register what the quest plugin registered, through the real plugin api.
  const realApi = PluginManager.createApi('GalvekCombatTest');
  for (const { ids, ctor, options } of registrations) realApi.registerNpcCombatMethodProvider(ids, ctor, options);
});

function fight(t, { at = [1631, 5730] } = {}) {
  const shots = [];
  t.mock.method(core.Projectile.prototype, 'sendProjectile', function capture() { shots.push(this); });
  const player = new Player(null, new Location(at[0], at[1], 2));
  player.setRegistered(true);
  player.sendMessage = () => {};
  player.getPacketSender = () => new Proxy({}, { get: () => () => {} });
  player.getSkillManager().setMaxLevel(Skill.HITPOINTS, 99);
  player.setHitpoints(99);
  // Protect from Magic needs Prayer 37; below that the refusal goes through a message box this stub
  // player cannot send.
  player.getSkillManager().setMaxLevel(Skill.PRAYER, 99).setCurrentLevel(Skill.PRAYER, 99, false);
  const area = quest._test.assaultLadder.createArea();
  player.setAttribute('dragon-slayer-ii:instance-area', area);
  quest._test.spawnGalvek(player);
  const galvek = player.getAttribute('dragon-slayer-ii:instance-boss');
  const animations = [];
  galvek.performAnimation = (animation) => animations.push(animation.getId?.() ?? animation.id);
  const queue = player.getCombat().getHitQueue();
  let cycle = 1000;
  const tick = () => {
    player.getMovementQueue().process();
    quest._test.galvek.processGalvek(area, player, galvek);
    queue.process(++cycle);
  };
  t.after(() => {
    queue.clear();
    player.setRegistered(false);
    const added = World.getAddNPCQueue();
    for (const npc of area.entities.filter((entity) => entity?.isNpc?.())) {
      for (let i = added.indexOf(npc); i >= 0; i = added.indexOf(npc)) added.splice(i, 1);
    }
    const removed = World.getRemoveNPCQueue();
    removed.splice(0, removed.length);
    area.destroy?.();
  });
  return { player, galvek, area, shots, animations, tick };
}

const combat = () => quest._test.galvekCombat;
/** The method the server selects for this Galvek, as in a live fight. */
const methodFor = (galvek) => core.CombatFactory.getMethod(galvek);

test('the quest plugin registers a combat method for Galvek, and the server selects it for him', (t) => {
  const registration = registrations.find(({ ids }) => ids.includes(8095));
  assert.ok(registration, 'DragonSlayerII.Quest registered a provider covering galvek_fire');
  assert.deepEqual([...registration.ids].sort((a, b) => a - b), [8095, 8096, 8097, 8098]);
  const { galvek } = fight(t);
  const found = methodFor(galvek);
  assert.ok(found instanceof registration.ctor, 'CombatFactory.getMethod returns the Galvek method, not the melee fallback');
  assert.ok(found.attackDistance(galvek) > 1, 'he attacks from beyond melee reach');
});

test('the style tables follow the phase texts: fire melee/magic, air ranged/magic, water mostly ranged, earth dragonfire', () => {
  const { chooseStyle, STYLE } = combat();
  assert.equal(chooseStyle(0, true, 0), STYLE.MELEE);
  assert.equal(chooseStyle(0, false, 0), STYLE.MAGIC);
  assert.equal(chooseStyle(0, false, 0.99), STYLE.DRAGONFIRE);
  assert.equal(chooseStyle(1, false, 0), STYLE.RANGED);
  for (let roll = 0; roll < 1; roll += 0.05) assert.notEqual(chooseStyle(1, false, roll), STYLE.MELEE);
  assert.equal(chooseStyle(2, false, 0.1), STYLE.RANGED);
  assert.equal(chooseStyle(2, false, 0.99), STYLE.DRAGONFIRE);
  assert.equal(chooseStyle(3, true, 0.99), STYLE.DRAGONFIRE);
  assert.equal(chooseStyle(3, false, 0.99), STYLE.DRAGONFIRE);
});

test('his breath maxima are the Wiki Galvek table (accuracy split, shield rows single)', () => {
  const { breathMax } = combat();
  const NONE = 0, ANTIFIRE = 1, SUPER = 2;
  // No protection: failed/won accuracy roll.
  assert.equal(breathMax({ shield: false, tier: NONE }, false), 66);
  assert.equal(breathMax({ shield: false, tier: NONE }, true), 42);
  // Anti-dragon shield alone, either roll.
  assert.equal(breathMax({ shield: true, tier: NONE }, false), 18);
  assert.equal(breathMax({ shield: true, tier: NONE }, true), 18);
  // Antifire, then super antifire, without a shield.
  assert.equal(breathMax({ shield: false, tier: ANTIFIRE }, false), 51);
  assert.equal(breathMax({ shield: false, tier: ANTIFIRE }, true), 27);
  assert.equal(breathMax({ shield: false, tier: SUPER }, false), 46);
  assert.equal(breathMax({ shield: false, tier: SUPER }, true), 22);
  // Shield with a potion.
  assert.equal(breathMax({ shield: true, tier: ANTIFIRE }, false), 3);
  assert.equal(breathMax({ shield: true, tier: SUPER }, false), 0);
});

test('beside him in the fire phase he slashes (galvek_grounded_slash) and sends no projectile', (t) => {
  const { player, galvek, shots, animations } = fight(t, { at: [1631, 5732] });
  t.mock.method(Math, 'random', () => 0);
  const m = methodFor(galvek);
  m.start(galvek, player);
  assert.equal(m.style, combat().STYLE.MELEE);
  assert.deepEqual(animations, [7900], 'galvek_grounded_slash');
  assert.equal(shots.length, 0, 'melee sends nothing');
});

test('at range the last style is the dragonfire breath: galvek_grounded_breath and galvek_fire_proj', (t) => {
  const { player, galvek, shots, animations } = fight(t);
  const rolls = [0.99, 0.9]; // style, then not pink
  t.mock.method(Math, 'random', () => (rolls.length ? rolls.shift() : 0.5));
  const m = methodFor(galvek);
  m.start(galvek, player);
  assert.equal(m.style, combat().STYLE.DRAGONFIRE);
  assert.deepEqual(animations, [7901], 'galvek_grounded_breath');
  assert.equal(shots.length, 1);
  assert.equal(shots[0].projectileId, combat().PROJECTILE);
});

test('his breath is typeless: Protect from Magic does not cap it (an orange breath can still burn over 10)', (t) => {
  const { player, galvek } = fight(t);
  const rolls = [0.99, 0.9]; // dragonfire, and orange
  t.mock.method(Math, 'random', () => (rolls.length ? rolls.shift() : 0.99));
  core.PrayerHandler.activatePrayerPrayerId(player, core.PrayerHandler.PROTECT_FROM_MAGIC);
  const m = methodFor(galvek);
  m.start(galvek, player);
  const [hit] = m.hits(galvek, player);
  assert.ok(hit.getTotalDamage() > 10, `burned for ${hit.getTotalDamage()} through Protect from Magic`);
  m.handleAfterHitEffects(hit);
  assert.equal(core.PrayerHandler.isActivated(player, core.PrayerHandler.PROTECT_FROM_MAGIC), true, 'an orange breath leaves the prayers up');
});

test('a pink breath disables prayers on impact, even when the breath itself deals no damage', (t) => {
  const { player, galvek } = fight(t);
  const rolls = [0.99, 0.1]; // dragonfire, and pink; every roll after is 0, so the breath rolls 0
  t.mock.method(Math, 'random', () => (rolls.length ? rolls.shift() : 0));
  const messages = [];
  player.sendMessage = (text) => messages.push(text);
  core.PrayerHandler.activatePrayerPrayerId(player, core.PrayerHandler.PROTECT_FROM_MAGIC);
  assert.equal(core.PrayerHandler.isActivated(player, core.PrayerHandler.PROTECT_FROM_MAGIC), true);
  const m = methodFor(galvek);
  m.start(galvek, player);
  const [hit] = m.hits(galvek, player);
  assert.equal(hit.getTotalDamage(), 0, 'this breath rolled no damage');
  m.handleAfterHitEffects(hit);
  assert.equal(core.PrayerHandler.isActivated(player, core.PrayerHandler.PROTECT_FROM_MAGIC), false, 'pink dragonfire extinguishes the prayers on impact');
  assert.deepEqual(messages.filter((text) => text.includes('purple dragonfire')), [combat().PINK_MESSAGE]);
});

test('bound by the earth special, his next attack is dragonfire whatever the roll', (t) => {
  const { player, galvek, area, animations, tick } = fight(t);
  galvek.setHitpoints(300); // the earth phase
  tick(); // phase set up
  animations.length = 0;
  area.galvekSpecialCount = 1; // odd counts are the phase special: earth, in this phase
  area.galvekNextSpecial = 1;
  tick(); // launches the earth projectile at the player's tile
  for (let i = 0; i < 3; i++) tick(); // and it lands, binding the player there
  assert.equal(galvek.getAttribute(combat().BIND_DRAGONFIRE_ATTRIBUTE), true, 'the successful bind marks his next attack');
  animations.length = 0;
  t.mock.method(Math, 'random', () => 0); // at range this alone would cast magic, never breath
  const m = methodFor(galvek);
  m.start(galvek, player);
  assert.equal(m.style, combat().STYLE.DRAGONFIRE);
  assert.deepEqual(animations, [7901], 'galvek_grounded_breath');
  assert.equal(galvek.getAttribute(combat().BIND_DRAGONFIRE_ATTRIBUTE), false, 'the bind is consumed');
});
