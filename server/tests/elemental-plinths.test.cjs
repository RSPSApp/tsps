// Run after `yarn build`: node --test tests/elemental-plinths.test.cjs
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, test } = require('node:test');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const plugin = require('../plugins/items/ElementalTomes.plugin');
const core = PluginManager.getCoreApi();
const { Location, Skill, ItemIdentifiers: I } = core;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  require('../plugins/items/ItemDefinitionLoader.plugin').register({ log() {}, onPlayerLogin() {}, registerContentEndpoint() {} });
  core.RegionManager.init();
  plugin.register(PluginManager.createApi('ElementalPlinthsTest'));
});

function player(t, { pages = 0, runecraft = 50 } = {}) {
  const p = new Player(null, new Location(1705, 3767, 0));
  p.setRegistered(true);
  t.mock.method(p, 'getSession', () => ({ sendClientPacket: () => true, write() {} }));
  p.getSkillManager().setMaxLevel(Skill.RUNECRAFTING, runecraft, false);
  p.getSkillManager().setCurrentLevel(Skill.RUNECRAFTING, runecraft + 5, false);
  if (pages) p.getInventory().adds(I.DESICCATED_PAGE, pages);
  const messages = [], prompts = [];
  t.mock.method(p, 'sendMessage', (message) => messages.push(message));
  t.mock.method(p.getPacketSender(), 'sendEnterAmountPrompt', (text) => { prompts.push(text); return p.getPacketSender(); });
  return { p, messages, prompts };
}

function click(p, loc) {
  const object = new core.GameObject(loc, new Location(1705, 3767, 0), 10, 0, null);
  return PluginManager.emitObjectInteraction({ player: p, object, objectId: loc, clickType: 1, handled: false });
}

const xp = (p) => p.getSkillManager().getExperience(Skill.RUNECRAFTING);

test('one desiccated page is reinvigorated at once, with the transcript line and 50 Runecraft XP', (t) => {
  const { p, messages, prompts } = player(t, { pages: 1 });
  const before = xp(p);
  assert.equal(click(p, 55990), true);
  assert.deepEqual(prompts, []);
  assert.equal(p.getInventory().getAmount(I.DESICCATED_PAGE), 0);
  assert.equal(p.getInventory().getAmount(I.BURNT_PAGE), 1);
  assert.deepEqual(messages, ['You reinvigorate 1 Desiccated page into a Burnt page.']);
  assert.equal(xp(p) - before, 50);
});

test('several pages ask how many first, then convert that many on each plinth', (t) => {
  for (const [loc, page, name] of [[55990, I.BURNT_PAGE, 'Burnt'], [55992, I.SOAKED_PAGE, 'Soaked'], [55991, I.SOILED_PAGE, 'Soiled']]) {
    const { p, messages, prompts } = player(t, { pages: 12 });
    const before = xp(p);
    assert.equal(click(p, loc), true);
    assert.deepEqual(prompts, ['How many Burnt pages would you like to create? (0 - 12)']);
    p.getEnteredAmountAction().execute(5);
    assert.equal(p.getInventory().getAmount(I.DESICCATED_PAGE), 7);
    assert.equal(p.getInventory().getAmount(page), 5);
    assert.deepEqual(messages, [`You reinvigorate 5 Desiccated pages into 5 ${name} pages.`]);
    assert.equal(xp(p) - before, 250);
  }
});

test('asking for more than are held converts what is held; 0 converts nothing', (t) => {
  const { p } = player(t, { pages: 3 });
  click(p, 55990);
  assert.equal(p.getEnteredAmountAction().acceptsZero, true, 'the client\'s 0 reaches the prompt');
  p.getEnteredAmountAction().execute(0);
  assert.equal(p.getInventory().getAmount(I.DESICCATED_PAGE), 3);
  click(p, 55990);
  p.getEnteredAmountAction().execute(99);
  assert.equal(p.getInventory().getAmount(I.DESICCATED_PAGE), 0);
  assert.equal(p.getInventory().getAmount(I.BURNT_PAGE), 3);
});

test('no pages shows the item box; under 50 Runecraft (boosts do not count) refuses', (t) => {
  const none = player(t);
  assert.equal(click(none.p, 55992), true);
  assert.equal(none.p.getInventory().getAmount(I.SOAKED_PAGE), 0);
  const low = player(t, { pages: 4, runecraft: 49 });
  click(low.p, 55990);
  assert.deepEqual(low.prompts, []);
  assert.equal(low.p.getInventory().getAmount(I.DESICCATED_PAGE), 4);
  assert.match(low.messages[0], /Runecraft level of at least 50/);
});

test('a page stack that cannot take them all is refused before anything is taken', (t) => {
  const { p, messages } = player(t, { pages: 5 });
  p.getInventory().adds(I.BURNT_PAGE, 2147483645);
  const before = xp(p);
  click(p, 55990);
  p.getEnteredAmountAction().execute(5);
  assert.equal(p.getInventory().getAmount(I.DESICCATED_PAGE), 5);
  assert.equal(p.getInventory().getAmount(I.BURNT_PAGE), 2147483645);
  assert.equal(xp(p), before);
  assert.deepEqual(messages, ["You don't have enough inventory space."]);
});

test('a part-used stack with no page stack needs a free slot; all of it frees its own', (t) => {
  const { p, messages } = player(t, { pages: 4 });
  p.getInventory().adds(I.LOGS, p.getInventory().getFreeSlots());
  assert.equal(p.getInventory().getFreeSlots(), 0);
  click(p, 55990);
  p.getEnteredAmountAction().execute(2);
  assert.equal(p.getInventory().getAmount(I.BURNT_PAGE), 0, 'no slot for a new stack');
  assert.deepEqual(messages, ["You don't have enough inventory space."]);
  click(p, 55990);
  p.getEnteredAmountAction().execute(4);
  assert.equal(p.getInventory().getAmount(I.BURNT_PAGE), 4, 'the desiccated stack\'s slot takes them');
});

test('a desiccated page used on a plinth does what Reinvigorate does', (t) => {
  const { p, messages } = player(t, { pages: 1 });
  const object = new core.GameObject(55991, new Location(1517, 3189, 0), 10, 0, null);
  const slot = p.getInventory().getSlotForItemId(I.DESICCATED_PAGE);
  assert.equal(PluginManager.emitItemOnObject({ player: p, object, objectId: 55991, item: p.getInventory().getItems()[slot],
    itemId: I.DESICCATED_PAGE, itemSlot: slot, interfaceType: 0, location: { x: 1517, y: 3189, z: 0 }, handled: false }), true);
  assert.equal(p.getInventory().getAmount(I.SOILED_PAGE), 1);
  assert.deepEqual(messages, ['You reinvigorate 1 Desiccated page into a Soiled page.']);
});
