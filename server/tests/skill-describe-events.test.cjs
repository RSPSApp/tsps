// From server/: node --test tests/skill-describe-events.test.cjs (after yarn build).
// The <skill>:describe events: each gathering plugin's own tables as plain data, for plugins
// that list or plan the skill without requiring its files.
const assert = require('node:assert/strict');
const path = require('node:path');
const { test, before } = require('node:test');
const { Server } = require('../dist/Server'); Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager } = require('../dist/plugins/PluginManager');

let core;
const describe = (skill) => {
  const event = {};
  PluginManager.emitCustomEvent(`${skill}:describe`, event);
  assert.ok(event.source, `${skill}:describe is answered`);
  assert.deepEqual(structuredClone(event.source), event.source, 'plain data: no functions or class instances');
  return event.source;
};

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  core = PluginManager.getCoreApi();
  core.RegionManager.init();
  for (const name of ['skills/Woodcutting', 'skills/Mining', 'skills/Fishing', 'skills/Thieving', 'skills/Cooking', 'skills/Firemaking', 'skills/Prayer',
    'skills/Herblore', 'skills/Smithing', 'skills/Crafting', 'skills/Fletching', 'skills/Slayer', 'items/Food', 'skills/Agility', 'skills/Runecrafting']) {
    require(`../plugins/${name}.plugin`).register(PluginManager.createApi(`Describe${name}`));
  }
});

test('woodcutting:describe lists trees by object name with level, XP and logs, and the axes', () => {
  const { trees, axes } = describe('woodcutting');
  const willow = trees.find((tree) => tree.name === 'willow');
  assert.ok(willow.objectNames.includes('Willow tree'));
  assert.deepEqual([willow.level, willow.xp, willow.logId], [30, 67.5, core.ItemIdentifiers.WILLOW_LOGS]);
  assert.ok(willow.options.length > 0);
  assert.ok(trees.every((tree) => tree.objectNames.length > 0), 'only trees found on the map');
  assert.deepEqual(axes.find((axe) => axe.id === core.ItemIdentifiers.RUNE_AXE), { id: core.ItemIdentifiers.RUNE_AXE, level: 41 });
});

test('mining:describe lists rocks by object name with level, XP and ore, and the pickaxes', () => {
  const { rocks, pickaxes } = describe('mining');
  assert.deepEqual(rocks.find((rock) => rock.objectName === 'Iron rocks'),
    { objectName: 'Iron rocks', option: 'Mine', level: 15, xp: 35, oreId: core.ItemIdentifiers.IRON_ORE });
  assert.deepEqual(pickaxes.find((pickaxe) => pickaxe.id === core.ItemIdentifiers.RUNE_PICKAXE), { id: core.ItemIdentifiers.RUNE_PICKAXE, level: 41 });
});

test('fishing:describe lists each spot type with its options, tools, bait and catches', () => {
  const { spotNames, spots } = describe('fishing');
  assert.ok(spotNames.includes('Fishing spot'));
  const river = spots.find((spot) => spot.options === 'Lure/Bait');
  const lure = river.methods.find((method) => method.option === 'Lure');
  assert.ok(lure.toolIds.includes(core.ItemIdentifiers.FLY_FISHING_ROD));
  assert.deepEqual(lure.bait, [core.ItemIdentifiers.FEATHER]);
  assert.deepEqual(lure.fish.find((fish) => fish.id === core.ItemIdentifiers.RAW_TROUT), { id: core.ItemIdentifiers.RAW_TROUT, level: 20, xp: 50 });
  assert.ok(spots.some((spot) => Number.isInteger(spot.npcId)), 'spots told by NPC id are listed too');
});

test('thieving:describe lists stalls by object name with level, XP and what they give', () => {
  const { stalls } = describe('thieving');
  assert.deepEqual(stalls.find((stall) => stall.name === 'Silk stall'), { name: 'Silk stall', level: 20, xp: 24, rewards: ['SILK'] });
});

test('thieving:describe also lists who can be pickpocketed', () => {
  const man = describe('thieving').pickpockets.find((target) => target.key === 'man');
  assert.ok(man.npcs.includes('Man'));
  assert.deepEqual([man.option, man.level, man.xp, man.stunTicks, man.maxPouches], ['Pickpocket', 1, 8, 9, 28]);
});

test('cooking, firemaking and prayer describe what is cooked, burnt and buried', () => {
  const { ItemIdentifiers: ids } = core;
  const { foods, cookerNames, option } = describe('cooking');
  const shrimps = foods.find((food) => food.rawId === ids.RAW_SHRIMPS);
  assert.deepEqual([shrimps.cookedId, shrimps.level, shrimps.xp, option], [ids.SHRIMPS, 1, 30, 'Cook']);
  assert.ok(cookerNames.includes('Cooking range'));
  const { logs, toolId } = describe('firemaking');
  assert.deepEqual(logs.find((log) => log.logId === ids.WILLOW_LOGS), { name: 'willow logs', logId: ids.WILLOW_LOGS, level: 30, xp: 90 });
  assert.equal(toolId, ids.TINDERBOX);
  const { bones, ashes } = describe('prayer');
  assert.deepEqual(bones.find((bone) => bone.itemId === ids.BONES), { itemId: ids.BONES, level: 1, xp: 4.5, option: 'Bury' });
  assert.ok(ashes.every((ash) => ash.option === 'Scatter'));
});

test('herblore, smithing, fletching and crafting describe their recipes as plain data', () => {
  const { ItemIdentifiers: ids } = core;
  const { herbs, recipes } = describe('herblore');
  assert.ok(herbs.every((herb) => herb.option === 'Clean' && herb.grimyId !== herb.cleanId));
  assert.ok(recipes.every((recipe) => recipe.ingredients.length >= 1 && Number.isInteger(recipe.productId)));
  const smithing = describe('smithing');
  assert.deepEqual(smithing.smelting.find((bar) => bar.barId === ids.BRONZE_BAR).ingredients, [{ id: ids.COPPER_ORE, amount: 1 }, { id: ids.TIN_ORE, amount: 1 }]);
  const dagger = smithing.anvil.find((bar) => bar.barId === ids.BRONZE_BAR).products.find((product) => product.itemId === ids.BRONZE_DAGGER);
  assert.deepEqual([dagger.component, dagger.bars, dagger.xp], [9, 1, 12.5]);
  assert.ok(smithing.furnaceNames.includes('Furnace') && smithing.anvilNames.includes('Anvil'));
  const fletching = describe('fletching');
  const shafts = fletching.recipes.find((recipe) => recipe.outputId === ids.ARROW_SHAFT && recipe.materials[0].ids.includes(ids.LOGS));
  assert.deepEqual([shafts.amount, shafts.level, shafts.xp, shafts.tool], [15, 1, 5, 'knife']);
  assert.ok(fletching.tools.knife.includes(ids.KNIFE));
  const crafting = describe('crafting');
  assert.equal(crafting.itemIds.UNCUT_SAPPHIRE, ids.UNCUT_SAPPHIRE);
  assert.ok(crafting.data.gems.recipes.some((gem) => gem.cut === 'SAPPHIRE'));
});

test('slayer, food, agility and runecrafting describe masters, food, courses and altars', () => {
  const { ItemIdentifiers: ids } = core;
  const turael = describe('slayer').masters.find((master) => master.names.includes('Turael'));
  assert.deepEqual([turael.combat, turael.slayer], [0, 1]);
  const food = describe('food');
  assert.equal(food.option, 'Eat');
  assert.ok(food.foods.some((entry) => entry.itemId === ids.LOBSTER && entry.heal === 12));
  const gnome = describe('agility').courses.find((course) => course.key === 'gnome');
  assert.deepEqual([gnome.obstacles[0].name, gnome.obstacles[0].option, gnome.obstacles[0].index], ['Log balance', 'Walk-across', 1]);
  const air = describe('runecrafting').altars.find((altar) => altar.runeId === ids.AIR_RUNE);
  assert.deepEqual([air.talismanId, air.level, air.xp, air.ruins], [ids.AIR_TALISMAN, 1, 5, [2983, 3288, 0]]);
  assert.ok(air.essenceIds.includes(ids.PURE_ESSENCE));
});
