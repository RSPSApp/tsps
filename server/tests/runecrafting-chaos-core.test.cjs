const assert = require('node:assert/strict');
const path = require('node:path');
const { before, test } = require('node:test');

require('../dist/Server').Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { Item } = require('../dist/game/model/Item');

let core;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  core = PluginManager.getCoreApi();
  core.ObjectDefinition.init();
  const api = PluginManager.createApi('RunecraftingChaosCoreTest');
  require('../plugins/skills/Runecrafting.plugin').register(api);
});

let index = 1200;
function crafter(level, items) {
  const player = new Player(null, new core.Location(2585, 4838, 0));
  player.setIndex(index++);
  player.setUsername('chaos-core-test');
  player.setRegistered(true);
  player.setNeedsPlacement(false);
  player.getSession = () => ({ sendClientPacket: () => true, write() {} });
  player.messages = [];
  player.sendMessage = text => player.messages.push(text);
  const skills = player.getSkillManager();
  skills.setCurrentLevels(core.Skill.RUNECRAFTING, level);
  player.xp = [];
  const addExperiences = skills.addExperiences.bind(skills);
  skills.addExperiences = (skill, xp) => {
    if (skill === core.Skill.RUNECRAFTING) player.xp.push(xp);
    return addExperiences(skill, xp);
  };
  for (const [id, amount] of items) player.getInventory().add(new Item(id, amount), false);
  return player;
}

function craft(player, objectId) {
  const object = new core.GameObject(objectId, player.getLocation(), 10, 0, null);
  const definition = core.ObjectDefinition.forPlayer(objectId, player);
  const event = { player, object, objectId, definition, clickType: 1, handled: false };
  return PluginManager.emitObjectInteraction(event);
}

test('the Chaos Altar binds a chaos core as eleven essence into chaos runes, 85 XP each, with pure essence on the same click (Wiki: Chaos core)', () => {
  const { ItemIdentifiers } = core;
  const player = crafter(74, [[ItemIdentifiers.CHAOS_CORE, 2], [ItemIdentifiers.PURE_ESSENCE, 3]]);
  const bound = [];
  PluginManager.createApi('ChaosCoreBoundTest').onCustomEvent('runecrafting:cores-bound', (event) => bound.push(event));
  assert.equal(craft(player, core.ObjectIdentifiers.ALTAR_55), true);
  const inventory = player.getInventory();
  assert.equal(inventory.getAmount(ItemIdentifiers.CHAOS_CORE), 0);
  assert.equal(inventory.getAmount(ItemIdentifiers.PURE_ESSENCE), 0);
  // Level 74 doubles: 2 cores x 11 x 2, and 3 essence x 2.
  assert.equal(inventory.getAmount(ItemIdentifiers.CHAOS_RUNE), 44 + 6);
  assert.deepEqual(player.xp, [170, 25.5]);
  assert.equal(bound.length, 1);
  assert.equal(bound[0].itemId, ItemIdentifiers.CHAOS_CORE);
});

test('a chaos core alone binds, and no other altar takes it', () => {
  const { ItemIdentifiers } = core;
  const player = crafter(40, [[ItemIdentifiers.CHAOS_CORE, 1]]);
  assert.equal(craft(player, core.ObjectIdentifiers.ALTAR_55), true);
  assert.equal(player.getInventory().getAmount(ItemIdentifiers.CHAOS_RUNE), 11);
  assert.ok(!player.messages.some((text) => /don't have any|do not have any/.test(text)), 'no refusal after the cores bound');
  const other = crafter(40, [[ItemIdentifiers.CHAOS_CORE, 1]]);
  craft(other, core.ObjectIdentifiers.ALTAR_39);
  assert.equal(other.getInventory().getAmount(ItemIdentifiers.CHAOS_CORE), 1, 'the Cosmic Altar leaves it');
});

test('a Guardians of the Rift trip to the Chaos Altar leaves chaos cores in the pack (Wiki: Chaos core)', () => {
  const { ItemIdentifiers } = core;
  const player = crafter(74, [[ItemIdentifiers.CHAOS_CORE, 3]]);
  player.__gotrTrip = { key: 'chaos' };
  craft(player, core.ObjectIdentifiers.ALTAR_55);
  assert.equal(player.getInventory().getAmount(ItemIdentifiers.CHAOS_CORE), 3);
  assert.equal(player.getInventory().getAmount(ItemIdentifiers.CHAOS_RUNE), 0);
});
