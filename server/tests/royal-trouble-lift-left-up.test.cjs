// Run after `yarn build`: node --test tests/royal-trouble-lift-left-up.test.cjs
// A player who left the caves by another way than the lift (a death, a teleport) finds it below again.
const assert = require('node:assert/strict');
const { test, before, after } = require('node:test');
const world = require('./helpers/boss-world.cjs');

const LIFT_STAGE = 'royal-trouble:lift-stage';
const AT_TOP = 9;

before(async () => { await world.start([[2508, 10288], [2508, 10273]]); });
after(() => world.stop());

const repaired = (t, tile) => {
  const quest = require('../plugins/quests/QuestRuntime').getRegisteredQuests().find((q) => q.key === 'royal_trouble');
  const player = world.player(t, tile);
  quest.setStage(player, 10);
  player.setAttribute('royal-trouble:royal-misc', 60);
  player.setAttribute('royal-trouble:coal-in-engine', 5);
  player.setAttribute(LIFT_STAGE, AT_TOP);
  return player;
};

test('the lift comes down for a player who walks in below it after a death or teleport left it at the top', (t) => {
  const player = repaired(t, [2505, 10279]);
  world.tick(2);
  assert.equal(player.getAttribute(LIFT_STAGE), AT_TOP, 'not before the player is at the lift');
  player.moveTo(new (require('../dist/game/model/Location').Location)(2505, 10284, 0));
  world.tick(2);
  assert.equal(player.getAttribute(LIFT_STAGE), 7, 'it can be used again');
});

test('the lift stays up for a player at its top', (t) => {
  const player = repaired(t, [2508, 10288, 1]);
  world.tick(3);
  assert.equal(player.getAttribute(LIFT_STAGE), AT_TOP);
});
