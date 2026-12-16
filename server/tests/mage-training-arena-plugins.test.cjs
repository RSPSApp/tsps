// From server/: node --test tests/mage-training-arena-plugins.test.cjs (after yarn build).
//
// The Mage Training Arena with every plugin loaded: its rooms registered, a teleport out of each
// refused by the real TeleportHandler (Wiki: Mage_Training_Arena), and the Creature Graveyard's
// deposit box - the engine's own message box - holding off the falling bones until it closes
// (Wiki: "leaving open the dialogue box that appears when depositing fruit ... prevents damage").
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, after, test } = require('node:test');
process.env.DISABLE_PLAYER_BOTS = '1';
require('../dist/Server').Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager: PM } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');

const PLUGINS = path.resolve(__dirname, '../plugins');
const errors = [];
const reportError = console.error;
console.error = (...args) => { errors.push(args.map(String).join(' ')); reportError(...args); };
let core, Common, Graveyard;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  PM.loadFromDirectory(PLUGINS);
  core = PM.getCoreApi();
  Common = require('../plugins/minigames/magetrainingarena/Common.MageTrainingArena');
  Graveyard = require('../plugins/minigames/magetrainingarena/Graveyard.MageTrainingArena');
});
after(() => { console.error = reportError; });

/** Where each training room puts a player arriving through its portal. */
const roomArrivals = () => ({
  telekinetic: Common.data.telekinetic.mazes[0].arrive,
  alchemists: Common.data.alchemists.arrive,
  enchanting: Common.data.enchanting.arrive,
  graveyard: Common.data.graveyard.arrive,
});

let next = 0;
/** A registered player standing at `tile`, a member of the area there, as a portal would leave them. */
function playerAt(t, [x, y, z]) {
  const player = new Player(null, new core.Location(x, y, z));
  player.setUsername(`mta_plugins${next++}`);
  player.setRegistered(true);
  t.mock.method(player, 'getSession', () => ({ sendClientPacket: () => true, write: () => true }));
  const area = core.AreaManager.get(player.getLocation());
  if (area) {
    area.enter(player);
    player.setArea(area);
  }
  t.after(() => {
    if (player.getArea()?.hasMember(player)) player.getArea().leave(player, true);
    core.TaskManager.cancelTasks(player);
    player.setRegistered(false);
  });
  return player;
}

test('every plugin loads, the arena among them, with its four rooms registered', () => {
  const files = [...(PM.getLoadedPluginFiles(PLUGINS) ?? [])];
  assert.ok(files.some((file) => file.endsWith(path.join('minigames', 'MageTrainingArena.plugin.js'))), 'the arena loaded');
  for (const [room, arrive] of Object.entries(roomArrivals())) {
    assert.ok(core.AreaManager.get(Common.toLocation(arrive)), `${room}: an area at its arrival tile`);
  }
  assert.deepEqual(errors, [], 'no plugin logged an error while loading');
});

test('the real TeleportHandler refuses a teleport out of each room; the entrance hall leaves it to the rest', (t) => {
  const lumbridge = new core.Location(3222, 3218, 0);
  for (const [room, arrive] of Object.entries(roomArrivals())) {
    const player = playerAt(t, arrive);
    const area = player.getArea();
    assert.ok(area, `${room}: in its area`);
    assert.equal(PM.callArea(area, 'canTeleport', player, 20, lumbridge), false, room);
    assert.equal(core.TeleportHandler.destinationAllowed(player, lumbridge), false, `${room}: refused`);
  }
  const hall = playerAt(t, Common.data.lobby.arrive);
  assert.ok(hall.getArea(), 'the hall has its area');
  assert.equal(PM.callArea(hall.getArea(), 'canTeleport', hall, 20, lumbridge) ?? null, null, 'the hall has no say');
  assert.deepEqual(errors, []);
});

test("the Graveyard's deposit box holds off the falling bones until it closes", (t) => {
  const arrive = Common.data.graveyard.arrive;
  const player = playerAt(t, arrive);
  const { items, locs } = Common.ids;
  player.getInventory().adds(items.banana, 16);
  assert.equal(Graveyard.chute({ player, objectId: locs.foodChute }), true);
  assert.equal(player.getInventory().getAmount(items.banana), 0, 'the fruit went in');
  const sender = player.getPacketSender();
  assert.equal(sender.getChatboxGroupId(), 229, 'the deposit opened the message box');
  const bone = [`${arrive[0]},${arrive[1]}`];
  assert.equal(Graveyard.land(player, bone), false, 'no hit while the box is open');
  // A lone message box closes on its continue (DialogueManager.closeUnownedBox).
  sender.closeInterface(229);
  assert.equal(sender.getChatboxGroupId(), -1);
  assert.equal(Graveyard.land(player, bone), true, 'the next bone hits');
  assert.deepEqual(errors, []);
});
