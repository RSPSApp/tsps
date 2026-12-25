// Run after `yarn build`: node --test tests/vardorvis-budget-cutter.test.cjs
// Budget Cutter (docs/combat-achievements.md): real kills of Vardorvis with every plugin loaded, and
// what the player wears and carries as he falls. The rule: OSRS Wiki, Budget Cutter (15375744).
const assert = require('node:assert/strict');
const { after, before, test } = require('node:test');
const World = require('./helpers/boss-world.cjs');

const OUTSIDE = [1118, 3427];
const LIMIT = 2000000;
const TASK = 'Budget Cutter';
let core, Site, Budget;

before(async () => {
  ({ core } = await World.start([OUTSIDE]));
  Site = require('../plugins/bosses/vardorvis/Site.Vardorvis');
  Budget = require('../plugins/bosses/vardorvis/Budget.Vardorvis');
});
after(() => World.stop());

const id = (name) => core.ItemIdentifiers[name];

/** Kills him with a whip and `gear`; `carry` fills the inventory first, `fallen` runs as he falls. */
function kill(t, { gear = [], carry = () => {}, awakened = false, fallen = () => {} } = {}) {
  const player = World.player(t, OUTSIDE);
  World.wear(player, 'ABYSSAL_WHIP', ...gear);
  carry(player);
  Site.enter(player, awakened);
  assert.ok(World.until(() => Site.sessionOf(player)?.fight?.boss?.isRegistered(), 20), 'he is there');
  const { fight } = Site.sessionOf(player);
  World.tick(3);
  fight.boss.setHitpoints(5);
  World.fixDice(player, fight.boss, [20]);
  player.getCombat().attack(fight.boss);
  const until = (done) => World.until(() => {
    player.setHitpoints(99);
    return done();
  }, 40);
  assert.ok(until(() => fight.over), 'he falls');
  fallen(player);
  assert.ok(until(() => player.messages.some((line) => /kill count is/.test(line))), 'the kill was counted');
  World.tick(1);
  assert.deepEqual(player.failed.filter((line) => line.startsWith(TASK)), [], 'live says nothing about it');
  return player;
}

const coins = (player, amount) => player.getInventory().adds(id('COINS'), amount);

test('gear and inventory worth exactly 2m earn it; a coin more does not', (t) => {
  const upTo = (total) => (player) => coins(player, total - Budget.carried(player));
  assert.ok(kill(t, { carry: upTo(LIMIT) }).completed.includes(TASK));
  assert.ok(!kill(t, { carry: upTo(LIMIT + 1) }).completed.includes(TASK));
});

test('an expensive spare weapon in the inventory counts, dropped only after he has fallen too', (t) => {
  const fang = (player) => player.getInventory().adds(id('OSMUMTENS_FANG'), 1);
  assert.ok(!kill(t, { carry: fang }).completed.includes(TASK));
  const late = kill(t, { carry: fang, fallen: (player) => player.getInventory().deleteNumber(id('OSMUMTENS_FANG'), 1) });
  assert.ok(!late.completed.includes(TASK));
});

test('platinum tokens and notes count at what they stand for', (t) => {
  const tokens = kill(t, { carry: (player) => player.getInventory().adds(id('PLATINUM_TOKEN'), 2000) });
  assert.ok(!tokens.completed.includes(TASK));
  const noted = core.ItemDefinition.forId(id('OSMUMTENS_FANG')).getNoteId();
  assert.equal(Budget.worth(noted), Budget.worth(id('OSMUMTENS_FANG')));
  assert.ok(Budget.worth(noted) > LIMIT);
});

test('a Slayer helmet (i) and an imbued ring count at what their parts are worth', (t) => {
  const helmet = Budget.worth(id('SLAYER_HELMET_I_'));
  const own = core.ItemDefinition.forId(id('SLAYER_HELMET_I_')).getValue();
  assert.ok(helmet > own && helmet < LIMIT, `parts, not its own ${own}: ${helmet}`);
  assert.ok(kill(t, { gear: ['SLAYER_HELMET_I_'] }).completed.includes(TASK));
  assert.ok(Budget.worth(id('BERSERKER_RING_I_')) >= Budget.worth(id('BERSERKER_RING')));
  assert.ok(Budget.worth(id('RING_OF_SUFFERING_RI_')) >= Budget.worth(id('RING_OF_SUFFERING')), 'with recoils in it');
  // An untradeable item without that rule is its own value, not its parts'.
  assert.equal(Budget.worth(id('FIRE_CAPE')), core.ItemDefinition.forId(id('FIRE_CAPE')).getValue());
});

test('the awakened Vardorvis has no Budget Cutter', (t) => {
  const player = kill(t, { awakened: true });
  assert.ok(player.completed.includes('Vardorvis Sleeper'));
  assert.ok(!player.completed.includes(TASK));
});
