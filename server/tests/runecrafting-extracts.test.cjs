// Run after `yarn build`: node --test tests/runecrafting-extracts.test.cjs
// Runic extracts (Wiki: Warped, Twisted, Mangled, Scarred extract): one an essence bound, 250 or 60 extra runes each
// (cache enum 5182), no XP, added to the base craft rather than multiplied by it.
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, test, afterEach } = require('node:test');

require('../dist/Server').Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { Item } = require('../dist/game/model/Item');

let core, I, O, made;
const realRandom = Math.random;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  core = PluginManager.getCoreApi();
  I = core.ItemIdentifiers; O = core.ObjectIdentifiers;
  core.ObjectDefinition.init();
  const api = PluginManager.createApi('ExtractsTest');
  made = [];
  api.onCustomEvent('runecrafting:success', event => made.push(event));
  require('../plugins/skills/Runecrafting.plugin').register(api);
  PluginManager.emitServerStartup({});
});
afterEach(() => { Math.random = realRandom; made.length = 0; });

let index = 3500;
const at = [2845, 4832, 0];
function crafter(level, items) {
  const player = new Player(null, new core.Location(...at));
  player.setIndex(index++);
  player.setUsername('extracts');
  player.setRegistered(true);
  player.setNeedsPlacement(false);
  player.getSession = () => ({ sendClientPacket: () => true, write() {} });
  player.messages = [];
  player.sendMessage = text => player.messages.push(text);
  player.getSkillManager().setCurrentLevels(core.Skill.RUNECRAFTING, level);
  for (const [id, amount] of items) player.getInventory().add(new Item(id, amount), false);
  return player;
}
const held = (player, id) => player.getInventory().getAmount(id);
const xp = player => player.getSkillManager().skills.experience[core.Skill.RUNECRAFTING.getIndex()];
function craft(player, objectId) {
  const object = new core.GameObject(objectId, new core.Location(...at), 10, 0, null);
  const definition = core.ObjectDefinition.forPlayer(objectId, player);
  assert.equal(PluginManager.emitObjectInteraction({ player, object, objectId, definition, clickType: 1, handled: false }), true);
}
function combine(player, objectId, itemId) {
  const object = new core.GameObject(objectId, new core.Location(...at), 10, 0, null);
  PluginManager.emitItemOnObject({ player, object, objectId, itemId, item: new Item(itemId, 1), slot: player.getInventory().getSlotForItemId(itemId), handled: false });
}

test('an air altar spends one warped extract an essence for 250 runes each, with no XP and no multiplier', () => {
  const plain = crafter(99, [[I.PURE_ESSENCE, 3]]);
  craft(plain, O.ALTAR_33);
  assert.equal(held(plain, I.AIR_RUNE), 30, '99 Runecraft: ten an essence');
  const player = crafter(99, [[I.PURE_ESSENCE, 3], [I.WARPED_EXTRACT, 5]]);
  craft(player, O.ALTAR_33);
  assert.equal(held(player, I.AIR_RUNE), 30 + 3 * 250);
  assert.equal(held(player, I.WARPED_EXTRACT), 2);
  assert.equal(xp(player), xp(plain));
  assert.deepEqual([made[1].runeAmount, made[1].bonusRunes, made[1].extractRunes], [780, 0, 750]);
});

test('fewer extracts than essence: the rest binds plainly', () => {
  const player = crafter(91, [[I.PURE_ESSENCE, 10], [I.MANGLED_EXTRACT, 4]]);
  craft(player, O.ALTAR_46);
  assert.equal(held(player, I.NATURE_RUNE), 10 * 2 + 4 * 60);
  assert.equal(held(player, I.MANGLED_EXTRACT), 0);
});

test("another altar's extract stays in the pack", () => {
  const player = crafter(99, [[I.PURE_ESSENCE, 3], [I.SCARRED_EXTRACT, 5], [I.TWISTED_EXTRACT, 5]]);
  craft(player, O.ALTAR_33);
  assert.equal(held(player, I.AIR_RUNE), 30);
  assert.equal(held(player, I.SCARRED_EXTRACT), 5);
  assert.equal(held(player, I.TWISTED_EXTRACT), 5);
});

test('blood essence and scarred extracts both act on the base runes', () => {
  const player = crafter(99, [[I.PURE_ESSENCE, 10], [I.SCARRED_EXTRACT, 10]]);
  const essence = new Item(I.BLOOD_ESSENCE_ACTIVE_, 1);
  essence.setMetaValue('blood-essence', { charges: 1000 });
  player.getInventory().add(essence, false);
  Math.random = () => 0.4;
  craft(player, O.ALTAR_83);
  assert.equal(held(player, I.BLOOD_RUNE), 10 + 10 + 600);
});

test('extracts do nothing in the Guardians of the Rift', () => {
  const player = crafter(99, [[I.PURE_ESSENCE, 3], [I.SCARRED_EXTRACT, 3]]);
  player.__gotrTrip = {};
  craft(player, O.ALTAR_83);
  assert.equal(held(player, I.BLOOD_RUNE), 3);
  assert.equal(held(player, I.SCARRED_EXTRACT), 3);
});

test('a craft that does not fit spends nothing', () => {
  const player = crafter(99, [[I.PURE_ESSENCE, 1], [I.WARPED_EXTRACT, 2]]);
  player.getInventory().add(new Item(I.AIR_RUNE, 2147483647 - 100), false);
  craft(player, O.ALTAR_33);
  assert.equal(held(player, I.WARPED_EXTRACT), 2);
  assert.equal(held(player, I.PURE_ESSENCE), 1);
});

test('combination runes spend a twisted extract only for a rune that binds', () => {
  const player = crafter(99, [[I.PURE_ESSENCE, 4], [I.WATER_RUNE, 100], [I.WATER_TALISMAN, 1], [I.TWISTED_EXTRACT, 10]]);
  const rolls = [0.1, 0.9, 0.1, 0.9];
  let i = 0;
  Math.random = () => rolls[i++ % 4];
  combine(player, O.ALTAR_33, I.WATER_RUNE);
  Math.random = realRandom;
  assert.equal(held(player, I.MIST_RUNE), 2 + 120, player.messages.join(' '));
  assert.equal(held(player, I.TWISTED_EXTRACT), 8);
  assert.deepEqual([made[0].runeAmount, made[0].extractRunes], [122, 120]);
});

test("a preset loadout's extracts are neither counted nor spent", () => {
  const player = crafter(99, [[I.PURE_ESSENCE, 3]]);
  const preset = new Item(I.WARPED_EXTRACT, 3);
  preset.setMetaValue(Item.PRESET_META, true);
  player.getInventory().add(preset, false);
  craft(player, O.ALTAR_33);
  assert.equal(held(player, I.AIR_RUNE), 30);
  assert.equal(held(player, I.WARPED_EXTRACT), 3);
});

test('the Ourania altar takes no extract', () => {
  const ids = [I.WARPED_EXTRACT, I.TWISTED_EXTRACT, I.MANGLED_EXTRACT, I.SCARRED_EXTRACT];
  const player = crafter(99, [[I.PURE_ESSENCE, 5], ...ids.map(id => [id, 5])]);
  craft(player, 29631);
  assert.equal(held(player, I.PURE_ESSENCE), 0, 'the essence binds');
  assert.deepEqual(ids.map(id => held(player, id)), [5, 5, 5, 5]);
});
