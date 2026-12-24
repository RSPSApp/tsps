// Run after `yarn build`: node --test tests/gemstone-crab-hits.test.cjs
// Hits on the Gemstone Crab (OSRS Wiki, Gemstone Crab): its bar is its time left but no hit is cut to that, a ruby bolt
// counts it as 300, and as it burrows nothing more lands and nobody is left under its shell. Real attacks
// with every plugin loaded; only the dice are fixed.
const assert = require('node:assert/strict');
const { after, before, test } = require('node:test');
const World = require('./helpers/boss-world.cjs');

const SIZE = 5;
let core;
let Crab;
/** What the next hitsplats on the crab roll, or null for the game's own dice. */
let roll = null;
let thrown = 0;
const landed = [];

before(async () => {
  let api;
  ({ core, api } = await World.start([[1271, 3171], [1351, 3110], [1238, 3041]]));
  Crab = require('../plugins/bosses/GemstoneCrab.plugin')._test;
  const isCrab = (npc) => npc != null && npc === Crab.state.crab;
  api.onCombatHitRoll((event) => { if (isCrab(event.target)) event.forceAccurate = true; });
  api.onCustomEvent('combat:hit-finalize', ({ target, damage }) => {
    if (!isCrab(target)) return;
    thrown++;
    if (roll != null) damage.setDamage(roll);
  });
  api.onCustomEvent('combat:locked-damage', ({ target, hit }) => { if (isCrab(target)) landed.push(hit.getDamage()); });
});
after(() => World.stop());

function risen() {
  const { state } = Crab;
  assert.ok(World.until(() => state.crab && !state.burrow && !state.shell, 200), 'the crab is up, and the last one\'s shell gone');
}

/** A tile some way off with a clear shot at the crab, whichever mine it is at. */
function inBowshot() {
  risen();
  const corner = Crab.state.crab.getLocation();
  const open = [[-6, 2], [10, 2], [2, 10], [2, -6], [-5, 5], [9, -2], [-4, 2], [8, 2], [2, 8], [2, -4]].find(([dx, dy]) => {
    const at = corner.transform(dx, dy);
    return !core.RegionManager.blocked(at, null) && core.RegionManager.canProjectileAttackBounds(at, corner, 1, 1, SIZE, SIZE, null);
  });
  assert.ok(open, 'somewhere to shoot from');
  return open;
}

/** A player `dx`, `dy` from the south-west tile of a crab with `left` ticks to go, with these worn. */
function meet(t, left, [dx, dy], ...gear) {
  const { state } = Crab;
  risen();
  state.endsAt = state.tick + 600;
  const corner = state.crab.getLocation();
  const player = World.player(t, [corner.getX() + dx, corner.getY() + dy]);
  World.wear(player, ...gear);
  World.tick(2);
  state.endsAt = state.tick + left;
  landed.length = 0;
  thrown = 0;
  return player;
}

/** One attack on the crab: the experience it paid, all combat skills together, and the damage it showed. */
function strike(player, damage = null) {
  const skills = player.getSkillManager();
  const total = () => ['ATTACK', 'STRENGTH', 'DEFENCE', 'RANGED', 'HITPOINTS']
    .reduce((sum, name) => sum + skills.getExperience(core.Skill[name]), 0);
  const before = total();
  roll = damage;
  player.getCombat().attack(Crab.state.crab);
  assert.ok(World.until(() => thrown > 0, 3), 'the attack is made');
  player.getCombat().reset();
  roll = null;
  World.until(() => landed.length > 0, 5);
  return { experience: total() - before, shown: landed[0] };
}

const WEST = [-1, 2];

test('a hit in its last ticks shows its whole roll and pays for all of it, as one made with minutes left', (t) => {
  const early = strike(meet(t, 600, WEST, 'ABYSSAL_WHIP'), 40);
  assert.equal(early.shown, 40);
  assert.ok(early.experience > 0);
  for (const left of [4, 3]) {
    const late = strike(meet(t, left, WEST, 'ABYSSAL_WHIP'), 40);
    assert.equal(late.shown, 40, `${left} ticks left`);
    assert.equal(late.experience, early.experience, `${left} ticks left`);
  }
});

test('its bar and its HUD are its time left, and it has 300 hitpoints, as a Monster Examine says', (t) => {
  const player = meet(t, 500, WEST);
  const { state } = Crab;
  let bar = null; // cleared with the tick's update
  const show = state.crab.setDisplayedHealth;
  state.crab.setDisplayedHealth = function (health) { bar = health; return show.call(this, health); };
  World.tick(1);
  delete state.crab.setDisplayedHealth;
  assert.deepEqual([bar.current, bar.max], [1 + Math.floor((499 * 119) / state.lifetime), 120]);
  assert.deepEqual([state.crab.getHitpoints(), state.crab.getMaxHitpoints()], [300, 300]);
  assert.equal(player.getPacketSender().getVarbit(6099), 499, 'hpbar_hud_hp');
  assert.equal(player.getPacketSender().getVarbit(6100), state.lifetime, 'hpbar_hud_basehp');
});

test('a ruby bolt counts it as 300 hitpoints however long it has left: 60, or 66 with a Zaryte crossbow', (t) => {
  for (const [bow, damage] of [['RUNE_CROSSBOW', 60], ['ZARYTE_CROSSBOW', 66]]) {
    for (const left of [900, 100]) {
      const player = meet(t, left, WEST, bow, 'RUBY_BOLTS_E_');
      player.setAttribute('enchanted-bolts:force-proc', true);
      assert.equal(strike(player).shown, damage, `${bow}, ${left} ticks left`);
    }
  }
});

test('once it burrows no hit lands, not even an arrow already in the air, and it cannot be attacked', (t) => {
  const { state } = Crab;
  const archer = meet(t, 600, inBowshot(), 'MAGIC_SHORTBOW', 'RUNE_ARROW');
  roll = 10;
  archer.getCombat().attack(state.crab);
  assert.ok(World.until(() => thrown > 0, 10), 'the arrow is shot');
  assert.deepEqual(landed, [], 'and still in the air');
  state.endsAt = state.tick;
  const shot = thrown;
  assert.ok(World.until(() => state.burrow, 2), 'it burrows');
  World.tick(3, () => { archer.getCombat().attack(state.crab); });
  roll = null;
  archer.getCombat().reset();
  assert.deepEqual(landed, [], 'nothing lands');
  assert.equal(thrown, shot, 'nothing more is shot');
});

test('the later splats of a special go with it too', (t) => {
  const { state } = Crab;
  for (const [weapon, left] of [['DRAGON_CLAWS', 2], ['ANCIENT_GODSWORD', 6]]) {
    const player = meet(t, 600, WEST, weapon);
    World.armSpecial(player);
    state.endsAt = state.tick + left;
    roll = 20;
    player.getCombat().attack(state.crab);
    assert.ok(World.until(() => thrown > 0, 3), `${weapon} swings`);
    player.getCombat().reset();
    roll = null;
    assert.equal(player.isSpecialActivated(), false, `${weapon}'s special`);
    assert.ok(World.until(() => state.burrow, 8), 'it burrows');
    const before = landed.length;
    player.setHitpoints(40);
    World.tick(10);
    assert.equal(landed.length, before, `${weapon}: nothing lands from the burrow on`);
    assert.ok(player.getHitpoints() < 45, 'nor does a sacrifice that never lands heal');
  }
});

test('players still under it are moved out beside it as its shell comes down, and nobody else is', (t) => {
  const { state } = Crab;
  const centre = meet(t, 600, [2, 2]);
  const corner = meet(t, 600, [0, 4]);
  const beside = meet(t, 600, WEST);
  const crab = state.crab.getLocation().clone();
  const from = (player) => [player.getLocation().getX() - crab.getX(), player.getLocation().getY() - crab.getY()];
  const under = (player) => from(player).every((side) => side >= 0 && side < SIZE);
  const pushed = (player) => player.messages.filter((line) => line === 'The burrowing crab forces you out of its way.').length;
  const stood = from(beside);
  state.endsAt = state.tick;
  assert.ok(World.until(() => state.burrow, 2), 'it burrows');
  assert.deepEqual([centre, corner, beside].map(under), [true, true, false], 'nobody is moved on that tick');
  assert.ok(World.until(() => state.shell, 4), 'its blocking loc comes down');
  for (const player of [centre, corner]) {
    assert.equal(under(player), false);
    assert.ok(from(player).every((side) => side >= -1 && side <= SIZE), 'right beside it');
    assert.equal(core.RegionManager.blocked(player.getLocation(), null), false, 'on an open tile');
    assert.equal(pushed(player), 1);
  }
  assert.equal(core.RegionManager.blocked(crab.transform(2, 2), null), true, 'where they would have been walled in');
  assert.deepEqual(from(beside), stood);
  assert.equal(pushed(beside), 0);
});

test('someone who comes back under the shell, or under the crab as it burrows, is put beside it', (t) => {
  const { state } = Crab;
  for (const [when, there] of [['its shell lies there', () => state.shell?.npc], ['it has only begun to burrow', () => state.burrow && !state.shell]]) {
    const player = meet(t, 600, WEST);
    state.endsAt = state.tick;
    assert.ok(World.until(there, 8), when);
    const crab = (state.shell?.blocker ?? state.crab).getLocation();
    player.moveTo(crab.transform(2, 2));
    require('../dist/plugins/PluginManager').PluginManager.emitPlayerLogin({ player, username: player.getUsername() });
    assert.ok([player.getLocation().getX() - crab.getX(), player.getLocation().getY() - crab.getY()].some((side) => side < 0 || side >= SIZE), when);
    assert.equal(core.RegionManager.blocked(player.getLocation(), null), false, 'on an open tile');
  }
});
