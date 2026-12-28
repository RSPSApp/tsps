// Run after `yarn build`: node --test tests/royal-trouble-snake-attacks.test.cjs
// The Giant Sea Snake's attacks as rsprox 227/00091 and a second recording of revision 227 play them.
const assert = require('node:assert/strict');
const { test, before, after } = require('node:test');
const world = require('./helpers/boss-world.cjs');
const { NpcDefinitionLoader } = require('../dist/game/definition/loader/impl/NpcDefinitionLoader');
const { CombatFactory } = require('../dist/game/content/combat/CombatFactory');
const { Projectile } = require('../dist/game/model/Projectile');

const SNAKE = 1101;
const STRIKE = 4040;
const SPIT = 4041;
const SOUND = 791;
const FAR = [2616, 10274];
const BESIDE = [2616, 10277];
let core;

before(async () => {
  ({ core } = await world.start([[2615, 10280], [2617, 10270]]));
  new NpcDefinitionLoader().load();
});
after(() => world.stop());

/** A player on the ledge at `at`, and their snake a tick after it came up. */
function fight(t, at) {
  const quest = require('../plugins/quests/QuestRuntime').getRegisteredQuests().find((q) => q.key === 'royal_trouble');
  const player = world.player(t, at);
  // The world only shows NPCs to connected players, and only a shown one attacks first.
  player.getSession().getChannel().readyState = 1;
  core.World.wakeRegions();
  quest.setStage(player, 10);
  player.setAttribute('royal-trouble:royal-misc', 110);
  world.tick(1);
  const [snake] = world.npcs((npc) => npc.getId() === SNAKE && npc.getOwner() === player);
  assert.ok(snake, 'the snake came up');
  return { player, snake };
}

/** Plays `ticks` and lists [tick, animation] for each of the snake's attacks, and each sound and projectile with it. */
function watch(t, { player, snake }, ticks) {
  const seen = { attacks: [], sounds: [], shots: [], damage: [] };
  let tick = 0;
  const animate = snake.performAnimation;
  t.mock.method(snake, 'performAnimation', function (animation) {
    if ([STRIKE, SPIT].includes(animation?.getId())) seen.attacks.push([tick, animation.getId()]);
    return animate.call(this, animation);
  });
  const sender = player.getPacketSender();
  const sound = sender.sendSoundEffect;
  t.mock.method(sender, 'sendSoundEffect', function (id, ...rest) {
    if (id === SOUND) seen.sounds.push(tick);
    return sound.call(this, id, ...rest);
  });
  const shoot = Projectile.prototype.sendProjectile;
  t.mock.method(Projectile.prototype, 'sendProjectile', function () {
    seen.shots.push([tick, this.projectileId]);
    return shoot.call(this);
  });
  for (tick = 1; tick <= ticks; tick++) {
    player.setHitpoints(99);
    world.tick(1);
    if (player.getHitpoints() < 99) seen.damage.push(tick);
  }
  return seen;
}

test('away from the snake: it spits, first after six ticks and then every four', (t) => {
  const seen = watch(t, fight(t, FAR), 14);
  assert.deepEqual(seen.attacks, [[6, SPIT], [10, SPIT], [14, SPIT]]);
  assert.deepEqual(seen.sounds, [6, 10, 14]);
  assert.deepEqual(seen.shots, [[6, 676], [10, 676], [14, 676]]);
});

test('beside the snake: it strikes, with no projectile', (t) => {
  const seen = watch(t, fight(t, BESIDE), 14);
  assert.deepEqual(seen.attacks, [[6, STRIKE], [10, STRIKE], [14, STRIKE]]);
  assert.deepEqual(seen.sounds, [6, 10, 14]);
  assert.deepEqual(seen.shots, []);
});

for (const [name, at, blocks, doesNot] of [
  ['spit', FAR, 'PROTECT_FROM_MISSILES', 'PROTECT_FROM_MELEE'],
  ['strike', BESIDE, 'PROTECT_FROM_MELEE', 'PROTECT_FROM_MISSILES'],
]) {
  test(`its ${name} is stopped by ${blocks} only`, (t) => {
    // Its poison would hurt through either prayer.
    t.mock.method(CombatFactory, 'poisonEntity', () => false);
    const hurt = (prayer) => {
      const it = fight(t, at);
      core.PrayerHandler.activatePrayerPrayerId(it.player, core.PrayerHandler[prayer]);
      const { attacks, damage } = watch(t, it, 120);
      assert.ok(attacks.length >= 28, `${attacks.length} attacks`);
      it.player.moveTo(new core.Location(2617, 10268, 0));
      world.tick(2);
      return damage.length;
    };
    assert.equal(hurt(blocks), 0);
    assert.ok(hurt(doesNot) > 0);
  });
}

test('its poison starts at 9 damage', (t) => {
  const { player } = fight(t, FAR);
  assert.ok(world.until(() => { player.setHitpoints(99); return player.isPoisoned(); }, 400));
  assert.equal(player.getPoisonDamage(), 45, 'five points of severity for each damage');
});
