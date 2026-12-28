// Run after `yarn build`: node --test tests/dragon-slayer-ii-tomb.test.cjs
// Camorra's tomb offers Inspect when the player first enters the crypt, so the bust puzzle can start.
const assert = require('node:assert/strict');
const { test, before, after } = require('node:test');
const world = require('./helpers/boss-world.cjs');

const KEYS = 8;
const TOMB = 29901;
let core;

before(async () => ({ core } = await world.start()));
after(() => world.stop());

test('the tomb offers Inspect on a first visit, and Inspect starts the puzzle', (t) => {
  const { CacheDefinitions } = require('../dist/game/cache/CacheDefinitions');
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const quest = require('../plugins/quests/QuestRuntime').getRegisteredQuests().find((q) => q.key === 'dragon_slayer_ii');
  const player = world.player(t, [3222, 3218]);
  let sent = 0;
  const sender = player.getPacketSender();
  const sendVarbit = sender.sendVarbit.bind(sender);
  sender.sendVarbit = (id, value) => { if (id === 6105) sent = value; return sendVarbit(id, value); };
  const tomb = () => {
    const transforms = CacheDefinitions.getObject(TOMB).transforms;
    const id = transforms[Math.min(sent, transforms.length - 1)];
    return { id, ...CacheDefinitions.getObject(id) };
  };

  quest.setStage(player, KEYS);
  player.setAttribute('dragon-slayer-ii:kourend-crypt-ready', true);
  const click = (objectId, location, definition) => PluginManager.emitObjectInteraction({
    player, objectId, clickType: 1, location, handled: false, object: { getId: () => objectId, getLocation: () => location },
    definition: { id: definition.id ?? objectId, getName: () => definition.name, getInteractions: () => definition.actions },
  });
  // The Shayzien Crypts' entrance.
  const entrance = new core.Location(1483, 3548, 0);
  const entranceId = core.ObjectIdentifiers.CRYPT_ENTRANCE;
  player.moveTo(entrance);
  click(entranceId, entrance, CacheDefinitions.getObject(entranceId));
  world.tick(3);

  assert.equal(sent, 20);
  assert.deepEqual(tomb().actions?.filter(Boolean), ['Inspect']);
  const area = player.getPrivateArea();
  click(TOMB, area.tile(1503 - 1472, 9938 - 9920, 1), tomb());
  assert.ok(player.messages.includes("You inspect Camorra's tomb and study the clues around the table."), player.messages.join(' | '));

  // Told by Amelia but not yet through the tomb: a login sends the value again.
  player.setAttribute('dragon-slayer-ii:kourend-crypt-inspected', false);
  sent = 0;
  PluginManager.emitPlayerLogin({ player, username: player.getUsername() });
  assert.equal(sent, 20, 'a login after Amelia has told sends it again');
});
