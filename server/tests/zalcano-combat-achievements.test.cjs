// Run after `yarn build`: node --test tests/zalcano-combat-achievements.test.cjs
// Perfect Zalcano, Team Player and The Spurned Hero (docs/combat-achievements.md): real kills in her
// prison with every plugin loaded - tephra thrown, her hitpoints mined, her own hazards. Rules: the
// tasks' OSRS Wiki pages; Team Player's tick: rsprox recording 237/04057.
const assert = require('node:assert/strict');
const { after, afterEach, before, test } = require('node:test');
const World = require('./helpers/boss-world.cjs');

const OUTSIDE = [3034, 6063];
/** Clear of her, the rocks and the golems' ways. */
const POST = [3037, 6051];
const OTHER_POST = [3037, 6053];
/** What her attack rolls: a boulder on everyone, a golem, or her pebbles. */
const LUCK = { boulders: 0.1, golem: 0.6, pebbles: 0.9 };
const { random } = Math;
let core, Common, Prison, Tephra;
let luck = null;

before(async () => {
  ({ core } = await World.start([OUTSIDE, [3034, 6048]]));
  Common = require('../plugins/bosses/zalcano/Common.Zalcano');
  Prison = require('../plugins/bosses/zalcano/Prison.Zalcano');
  Tephra = require('../plugins/bosses/zalcano/Tephra.Zalcano');
  Math.random = () => (luck === null ? random() : luck + random() / 1000);
});
afterEach(() => { luck = null; });
after(() => {
  Math.random = random;
  World.stop();
});

const fight = () => Prison.prison.fight;
const stand = (player, [x, y]) => player.moveTo(new core.Location(x, y, 0));
const heal = () => { for (const player of Prison.players()) player.setHitpoints(99); };

function until(done, limit = 60) {
  return World.until(() => {
    heal();
    return done();
  }, limit);
}

/** In past the barrier, with a pickaxe. */
function enter(t, tile = POST) {
  const player = World.player(t, OUTSIDE);
  player.setRunning(false);
  player.getInventory().adds(core.ItemIdentifiers.RUNE_PICKAXE, 1);
  stand(player, tile);
  World.tick(2);
  luck = LUCK.pebbles;
  return player;
}

/** Throws imbued tephra until her armour is gone. */
function breakArmour(player) {
  player.getInventory().adds(Common.ids.items.imbued, 50);
  // A last piece of her armour, enough for the kill to count.
  fight().setHp(15);
  player.getCombat().attack(fight().npc);
  assert.ok(until(() => fight().phase === 'down'), 'she falls');
  player.getCombat().reset();
}

function mine(player, done) {
  Tephra.mineZalcano(Prison.prison, { player, npc: fight().npc });
  assert.ok(until(done), 'mined');
  Tephra.stop(player);
}

/** She is there: at once, or right after the last kill without the wait. */
function waitForHer() {
  if (Prison.prison.respawnAt >= 0) Prison.prison.respawnAt = Prison.prison.tickCount + 1;
  assert.ok(until(() => fight()?.seen && fight().phase === 'armoured', 10), 'she is there');
  return fight();
}

/** One whole kill; `during` runs before her armour goes, `down` once she lies there. */
function kill(player, { during = () => {}, down = () => {} } = {}) {
  const zalcano = waitForHer();
  during(zalcano);
  luck = LUCK.pebbles;
  breakArmour(player);
  zalcano.setHp(20);
  down(zalcano);
  mine(player, () => zalcano.phase === 'dead');
}

const kills = (player, count) => { for (let i = 0; i < count; i++) kill(player); };
const PERFECT = 'Perfect Zalcano';

test('Perfect Zalcano: five clean kills in a row in one stay', (t) => {
  const player = enter(t);
  kills(player, 4);
  assert.ok(!player.completed.includes(PERFECT), 'four');
  // Out by the barrier and back in: the row starts over.
  stand(player, OUTSIDE);
  World.tick(2);
  stand(player, POST);
  World.tick(2);
  // Her pebbles and the floor under her hurt, but aren't on the task's list.
  let hurt = 0;
  kill(player, {
    during(zalcano) {
      assert.ok(World.until(() => zalcano.tickCount >= zalcano.nextAttack - 1, 20));
      World.tick(2);
      hurt += player.getHitpoints() < 99 ? 1 : 0;
    },
    down() {
      heal();
      stand(player, [3032, 6049]);
      World.tick(1);
      hurt += player.getHitpoints() < 99 ? 1 : 0;
      stand(player, POST);
    },
  });
  assert.equal(hurt, 2, 'pebbles, and the floor under her');
  kills(player, 3);
  assert.ok(!player.completed.includes(PERFECT), 'four since coming back');
  kills(player, 1);
  assert.ok(player.completed.includes(PERFECT));
  assert.deepEqual(player.failed, []);
});

/** Each hazard on the task's list, in the one place it hurts. */
const HAZARDS = {
  'a falling boulder': (player) => { luck = LUCK.boulders; },
  "the glowing rock's blast": (player, zalcano) => {
    const [x, y] = Common.data.prison.rocks[zalcano.glowing];
    stand(player, [x + 1, y < 6048 ? y + 3 : y - 1]);
    zalcano.nextRockMove = zalcano.tickCount + 1;
  },
  'her shockwave as she stands': (player, zalcano) => {
    breakArmour(player);
    stand(player, [3030, 6049]);
    zalcano.downUntil = zalcano.tickCount + 1;
  },
  'an orange symbol': (player, zalcano) => {
    luck = null;
    while (!zalcano.symbols.some((symbol) => !symbol.empower)) zalcano.drawSymbols();
    luck = LUCK.pebbles;
    const { tile } = zalcano.symbols.find((symbol) => !symbol.empower);
    stand(player, [tile.getX() + 1, tile.getY() + 1]);
  },
};

for (const [name, meet] of Object.entries(HAZARDS)) {
  test(`Perfect Zalcano: ${name} ends the row`, (t) => {
    const player = enter(t);
    kills(player, 4);
    kill(player, { during(zalcano) {
      meet(player, zalcano);
      const hurt = new Set();
      const { hazard } = zalcano;
      zalcano.hazard = function (who, amount) { hurt.add(who); return hazard.call(this, who, amount); };
      assert.ok(until(() => hurt.has(player), 40), 'it hurt');
      stand(player, POST);
      World.tick(1);
    } });
    assert.ok(!player.completed.includes(PERFECT), 'the fifth kill');
    kills(player, 4);
    assert.ok(!player.completed.includes(PERFECT), 'four clean kills since');
    kills(player, 1);
    assert.ok(player.completed.includes(PERFECT), 'and a fifth');
  });
}

test("Team Player: whoever hurt a golem most receives its imbued tephra", (t) => {
  const first = enter(t);
  const second = enter(t, OTHER_POST);
  waitForHer();
  luck = LUCK.golem;
  assert.ok(until(() => fight().golems[0]?.npc.isRegistered(), 20), 'a golem');
  const { npc } = fight().golems[0];
  for (const player of [first, second]) player.getInventory().adds(Common.ids.items.imbued, 5);
  first.getCombat().attack(npc);
  assert.ok(until(() => npc.getHitpoints() < npc.getMaxHitpoints()), 'the first throw');
  first.getCombat().reset();
  luck = LUCK.pebbles;
  second.getCombat().attack(npc);
  assert.ok(until(() => npc.getHitpoints() <= 0), 'the last');
  second.getCombat().reset();
  World.tick(8);
  assert.deepEqual(first.completed, ['Team Player']);
  assert.deepEqual(second.completed, []);
});

test('The Spurned Hero: the most of her hitpoints, whoever did most to her armour', (t) => {
  const miner = enter(t);
  const thrower = enter(t, OTHER_POST);
  const zalcano = waitForHer();
  thrower.getInventory().adds(Common.ids.items.imbued, 50);
  zalcano.setHp(100);
  thrower.getCombat().attack(zalcano.npc);
  assert.ok(until(() => zalcano.hp <= 15), 'the thrower takes most of her armour');
  thrower.getCombat().reset();
  World.tick(3);
  breakArmour(miner);
  zalcano.setHp(70);
  mine(miner, () => zalcano.hp < 40);
  World.tick(2);
  mine(thrower, () => zalcano.phase === 'dead');
  const { health } = zalcano.contribution(thrower);
  assert.ok(health > 0 && health < zalcano.contribution(miner).health);
  assert.ok(miner.completed.includes('The Spurned Hero'));
  assert.ok(!thrower.completed.includes('The Spurned Hero'));
});
