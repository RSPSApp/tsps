// Run after `yarn build`: node --test tests/sea-snake-south-west-tile.test.cjs
// The sea snakes give herbs and seeds only to a player on their south-west tile as they die: real kills, with every plugin loaded.
const assert = require('node:assert/strict');
const { test, before, after } = require('node:test');
const world = require('./helpers/boss-world.cjs');

const HATCHLING = 1098;
const YOUNG = 1097;
const GIANT = 1101;
const COINS = 995;
/** A roll that is a row of the tile's herbs or seeds there, and one of the snake's other drops elsewhere. */
const HERB_ROLL = 111 / 128;
const SEED_ROLL = 120 / 128;
let core, api, herbs, seeds;
/** The value every die of the next kill's loot shows, and that loot. */
let die = null, loot = null;

before(async () => {
  ({ core, api } = await world.start([[2595, 10280], [2589, 10291], [2615, 10280]]));
  const shared = require('../data/definitions/npc-drop-subtables.json');
  [herbs, seeds] = ['herb', 'uncommonSeed'].map((name) => new Set(shared[name].entries.map((row) => row.item_id)));
  const random = Math.random;
  api.onCustomEvent('npc-drops:context', () => { if (die !== null) Math.random = () => die; });
  api.onCustomEvent('npc-drops:generated', ({ drops, npc }) => { Math.random = random; loot = { npc, items: drops.map((drop) => [drop.itemId, drop.amount]) }; });
});
after(() => world.stop());

/** Kills `snake` with one blow from beside it, walks to `to` while it dies, and returns the items it drops. */
async function kill(player, snake, to, value) {
  [die, loot] = [value, null];
  world.wear(player, core.ItemIdentifiers.ABYSSAL_WHIP);
  world.fixDice(player, snake, [snake.getHitpoints()]);
  player.getCombat().attack(snake);
  assert.ok(world.until(() => snake.getHitpoints() <= 0, 40), player.messages.join(' | '));
  const tile = snake.getLocation().clone();
  if (to) {
    await world.send(player, { type: 'move', worldX: tile.getX(), worldY: tile.getY(), modifierFlags: 0, run: true });
  }
  assert.ok(world.until(() => loot, 20), 'the snake dropped its loot');
  die = null;
  assert.equal(core.Location.isSameTile(player.getLocation(), tile), Boolean(to), `${player.getLocation()} for ${tile}`);
  assert.equal(loot.npc, snake);
  return loot.items;
}

function spawned(t, id, [x, y]) {
  const snake = api.spawnNpc({ id, x, y, z: 0, wanderRadius: 0 });
  t.after(() => api.removeNpc(snake));
  return snake;
}

/** The player's own Giant Sea Snake, as the quest brings it up. */
function giant(player) {
  const quest = require('../plugins/quests/QuestRuntime').getRegisteredQuests().find((q) => q.key === 'royal_trouble');
  quest.setStage(player, 10);
  player.setAttribute('royal-trouble:royal-misc', 110);
  world.tick(3);
  const [snake] = world.npcs((npc) => npc.getId() === GIANT && npc.getOwner() === player);
  assert.ok(snake, 'the snake came up');
  return snake;
}

for (const [name, id, tile, beside] of [
  ['hatchling', HATCHLING, [2589, 10291], [2588, 10291]],
  ['young', YOUNG, [2595, 10280], [2594, 10280]],
  ['giant', GIANT, null, [2614, 10277]],
]) {
  test(`a sea snake ${name} gives a herb or a seed to the player on its south-west tile, and to nobody beside it`, async (t) => {
    for (const [value, rare] of [[HERB_ROLL, herbs], [SEED_ROLL, seeds]]) {
      for (const under of [true, false]) {
        const player = world.player(t, beside);
        const snake = id === GIANT ? giant(player) : spawned(t, id, tile);
        const items = (await kill(player, snake, under, value)).map(([item]) => item);
        assert.equal(items.some((item) => rare.has(item)), under, `${name}, ${under ? 'under' : 'beside'}, ${value}: ${items}`);
        assert.equal(items.some((item) => herbs.has(item) || seeds.has(item)), under, String(items));
      }
    }
  });
}

test('the giant\'s slots that were empty give 44 coins', async (t) => {
  // Its rows begin with the runes' 6 slots; the 44 coins had the next 41 and now have 59.
  const player = world.player(t, [2614, 10277]);
  assert.deepEqual((await kill(player, giant(player), false, 64 / 128)).filter(([item]) => item === COINS), [[COINS, 44]]);
});
