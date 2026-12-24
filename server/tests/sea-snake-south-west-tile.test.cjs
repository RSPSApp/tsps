// Run after `yarn build`: node --test tests/sea-snake-south-west-tile.test.cjs
// The sea snakes give herbs and seeds only to a player on their south-west tile as they die: real kills, with every plugin loaded.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test, before, after } = require('node:test');
const world = require('./helpers/boss-world.cjs');
const { buildDrops } = require('../plugins/interface/monsterexamine/Drops.MonsterExamine');

const HATCHLING = 1098;
const YOUNG = 1097;
const GIANT = 1101;
const COINS = 995;
/** The first of the ids given to creatures made with the content builders. */
const CREATURE = 58000;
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
  const dropped = ({ drops, npcId }) => { Math.random = random; loot = { npcId, items: drops.map((drop) => [drop.itemId, drop.amount]) }; };
  api.onCustomEvent('npc-drops:generated', dropped);
  // A builder's creature puts its own loot down, which is not announced as generated.
  api.onCustomEvent('npc-drops:landing', (event) => { if (event.npcId >= CREATURE) dropped(event); });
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
  assert.equal(loot.npcId, snake.getId());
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

/** Installs the plugin a content builder exports for a creature that borrows `sourceId`'s drops, and returns its NPC id. */
function creature(sourceId, id) {
  const look = { name: 'Borrower', modelIds: [], size: 1, combatLevel: 1, hitpoints: 10 };
  const content = {
    kind: 'npc', id, baseId: sourceId, name: 'Borrower', examine: 'It borrows.', members: false, source: `content-builder:borrower-${id}`, cache: '',
    settings: { attackType: 'MELEE', stats: Array(18).fill(1), attackable: true, hitpoints: 10, size: 1, attackSpeed: 4, maxHit: 1 },
    animations: { attack: -1, block: -1, death: -1 }, animationRows: [], models: [], attacks: [],
    drops: { mode: 'borrow', sourceId, emptyWeight: 0, rows: [] }, definition: { kind: 'npc', id, baseId: sourceId, fields: look },
  };
  const code = fs.readFileSync(path.join(__dirname, '../../tools/content-builders/runtime.cjs'), 'utf8')
    .replace('/* BUILDER_CONTENT */ null', JSON.stringify(content));
  const plugin = { exports: {} };
  new Function('module', code)(plugin);
  let startup = null;
  plugin.exports.register({ ...api, core, onServerStartup: (start) => { startup = start; } });
  startup();
  return id;
}

test('a creature made with the content builders gives what its borrowed sea snake table lists, on its own tile', async (t) => {
  for (const [index, source] of [HATCHLING, YOUNG, GIANT].entries()) {
    const id = creature(source, CREATURE + index);
    const request = { player: null, npcId: id, source: null };
    api.emitCustomEvent('npc-drops:describe', request);
    const listed = new Set(buildDrops(request.source, (item) => `Item ${item}`).rows
      .filter((row) => row.terms.includes('south-west tile')).map((row) => row.icon));
    for (const [value, rare] of [[HERB_ROLL, herbs], [SEED_ROLL, seeds]]) {
      assert.ok([...rare].every((item) => listed.has(item)), `${source}: ${[...listed]}`);
      for (const under of [true, false]) {
        const player = world.player(t, [2588, 10291]);
        const items = (await kill(player, spawned(t, id, [2589, 10291]), under, value)).map(([item]) => item);
        assert.equal(items.some((item) => rare.has(item)), under, `${source}, ${under ? 'under' : 'beside'}, ${value}: ${items}`);
      }
    }
  }
});
