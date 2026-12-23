// Run after `yarn build`: node --test tests/royal-trouble-sea-snake.test.cjs
// The Giant Sea Snake stands where a player can reach it with a melee weapon.
const assert = require('node:assert/strict');
const { test, before, after } = require('node:test');
const world = require('./helpers/boss-world.cjs');

const SNAKE = 1101;
let core;

before(async () => ({ core } = await world.start([[2615, 10280]])));
after(() => world.stop());

test('a player with a whip fights the snake from the ledge', (t) => {
  const quest = require('../plugins/quests/QuestRuntime').getRegisteredQuests().find((q) => q.key === 'royal_trouble');
  // Where the crevice leaves the player.
  const player = world.player(t, [2617, 10275]);
  quest.setStage(player, 10);
  player.setAttribute('royal-trouble:royal-misc', 110);
  world.wear(player, core.ItemIdentifiers.ABYSSAL_WHIP);
  world.tick(3);
  const snake = [...core.World.getNpcs()].find((npc) => npc?.getId() === SNAKE);
  assert.ok(snake, 'the snake is there');

  const full = snake.getHitpoints();
  player.getCombat().attack(snake);
  assert.ok(world.until(() => snake.getHitpoints() < full, 40), player.messages.join(' | '));
});
