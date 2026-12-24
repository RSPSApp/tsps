// Run after `yarn build`: node --test tests/dragon-slayer-ii-bob.test.cjs
// Bob the cat stands where the dream chapter sends the player: by the Sphinx, then on Lunar Isle.
const assert = require('node:assert/strict');
const { test, before, after } = require('node:test');
const world = require('./helpers/boss-world.cjs');

const DREAM = 7;
// The cache's own spawns, shown or hidden by quest varbit 6104.
const AT_SPHINX = 7499, ON_LUNAR_BY_BRAZIER = 7501, ON_LUNAR_OTHER = 7500;
// The bench by the brazier: the same varbit turns it into the quest's item retrieval chest.
const BENCH = 32439;
let core;

before(async () => ({ core } = await world.start()));
after(() => world.stop());

test('each step of the dream chapter shows Bob where the player is sent', (t) => {
  const { CacheDefinitions } = require('../dist/game/cache/CacheDefinitions');
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const quest = require('../plugins/quests/QuestRuntime').getRegisteredQuests().find((q) => q.key === 'dragon_slayer_ii');
  const player = world.player(t, [3222, 3218]);
  let sent = 0;
  const sender = player.getPacketSender();
  const sendVarbit = sender.sendVarbit.bind(sender);
  sender.sendVarbit = (id, value) => { if (id === 6104) sent = value; return sendVarbit(id, value); };
  const shown = () => [AT_SPHINX, ON_LUNAR_BY_BRAZIER, ON_LUNAR_OTHER].filter((id) =>
    CacheDefinitions.resolveNpc(id, { getVarbit: (bit) => bit === 6104 ? sent : 0, getVarp: () => 0 })?.name === 'Bob');
  const said = (stepId) => {
    PluginManager.emitCustomEvent('npc-dialogue:action', { player, stepId, handled: false });
    world.tick(2);
  };

  quest.setStage(player, DREAM);
  world.tick(2);
  assert.deepEqual(shown(), [], 'before Bob has agreed to meet');
  said('dragon-slayer-ii:bob-first-talk-complete');
  assert.deepEqual(shown(), [AT_SPHINX]);
  const bench = () => {
    const transforms = CacheDefinitions.getObject(BENCH).transforms;
    return CacheDefinitions.getObject(transforms[Math.min(sent, transforms.length - 1)]).name;
  };
  assert.equal(bench(), 'Bench');
  said('dragon-slayer-ii:sphinx-dream-complete');
  assert.equal(sent, 100);
  assert.deepEqual(shown(), [AT_SPHINX, ON_LUNAR_OTHER], 'sent on to the Oneiromancer');
  player.getInventory().adds(core.ItemIdentifiers.DREAM_VIAL_EMPTY_, 1);
  world.tick(2);
  assert.equal(sent, 105);
  assert.deepEqual(shown(), [AT_SPHINX, ON_LUNAR_BY_BRAZIER, ON_LUNAR_OTHER], 'with the vial');
  assert.equal(bench(), 'Item Chest', 'where a death to Robert the Strong leaves the items');

  sent = 0;
  PluginManager.emitPlayerLogin({ player, username: player.getUsername() });
  world.tick(2);
  assert.deepEqual(shown(), [AT_SPHINX, ON_LUNAR_BY_BRAZIER, ON_LUNAR_OTHER], 'after logging in again');
});
