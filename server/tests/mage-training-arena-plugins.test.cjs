// From server/: node --test tests/mage-training-arena-plugins.test.cjs (after yarn build).
//
// The Mage Training Arena with every plugin loaded: its rooms registered, a teleport out of each
// refused by the real TeleportHandler (Wiki: Mage_Training_Arena), a player found in the Telekinetic
// Theatre without a maze moved to the hall on the engine's first area pass (Wiki: "Players who log
// out inside the Telekinetic Theatre will find their character in the lobby area upon next login"),
// and the Creature Graveyard's deposit box - the engine's own message box - holding off the falling
// bones until it closes (Wiki: "leaving open the dialogue box that appears when depositing fruit ...
// prevents damage").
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
let core, Common, Graveyard, Telekinetic;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  PM.loadFromDirectory(PLUGINS);
  core = PM.getCoreApi();
  Common = require('../plugins/minigames/magetrainingarena/Common.MageTrainingArena');
  Graveyard = require('../plugins/minigames/magetrainingarena/Graveyard.MageTrainingArena');
  Telekinetic = require('../plugins/minigames/magetrainingarena/Telekinetic.MageTrainingArena');
});
after(() => { console.error = reportError; });

/** Where each training room puts a player arriving through its portal. */
const roomArrivals = () => ({
  telekinetic: Common.data.telekinetic.mazes[0].arrive,
  alchemists: Common.data.alchemists.arrive,
  enchanting: Common.data.enchanting.arrive,
  graveyard: Common.data.graveyard.arrive,
});

/** Where a player stands, as [x, y, z]. */
const tileOf = (player) => [player.getLocation().getX(), player.getLocation().getY(), player.getLocation().getZ()];

let next = 0;
/** A registered player at `tile` in no area yet, as at a login before the engine's first area pass. */
function newPlayer(t, [x, y, z]) {
  const player = new Player(null, new core.Location(x, y, z));
  player.setUsername(`mta_plugins${next++}`);
  player.setRegistered(true);
  t.mock.method(player, 'getSession', () => ({ sendClientPacket: () => true, write: () => true }));
  t.after(() => {
    if (player.getArea()?.hasMember(player)) player.getArea().leave(player, true);
    core.TaskManager.cancelTasks(player);
    player.setRegistered(false);
  });
  return player;
}

/**
 * A registered player standing at `tile`, a member of the area there, as a portal would leave them;
 * `setup` runs first, as the portal's own would (the theatre's maze).
 */
function playerAt(t, tile, setup) {
  const player = newPlayer(t, tile);
  setup?.(player);
  const area = core.AreaManager.get(player.getLocation());
  if (area) {
    area.enter(player);
    player.setArea(area);
  }
  return player;
}

/** The portal's setup for each room: the theatre's maze starts before the player is moved in. */
const portalSetup = (room) => (room === 'telekinetic' ? (player) => Telekinetic.startSession(player, 0) : undefined);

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
    const player = playerAt(t, arrive, portalSetup(room));
    const area = player.getArea();
    assert.ok(area, `${room}: in its area`);
    assert.deepEqual(tileOf(player), arrive, `${room}: still where the portal put them`);
    assert.equal(PM.callArea(area, 'canTeleport', player, 20, lumbridge), false, room);
    assert.equal(core.TeleportHandler.destinationAllowed(player, lumbridge), false, `${room}: refused`);
  }
  const hall = playerAt(t, Common.data.lobby.arrive);
  assert.ok(hall.getArea(), 'the hall has its area');
  assert.equal(PM.callArea(hall.getArea(), 'canTeleport', hall, 20, lumbridge) ?? null, null, 'the hall has no say');
  assert.deepEqual(errors, []);
});

test('a player found in the Telekinetic Theatre without a maze (a save from inside, a crash) wakes in the hall', (t) => {
  const arrive = Common.data.telekinetic.mazes[0].arrive;
  const player = newPlayer(t, arrive);
  core.AreaManager.process(player); // the engine's first area pass after a login
  assert.deepEqual(tileOf(player), Common.data.lobby.arrive, 'moved to the hall');
  assert.equal(Telekinetic.sessionOf(player) ?? null, null, 'no maze was made for them');
  core.AreaManager.process(player); // the next tick settles the hall's area
  assert.equal(player.getArea(), core.AreaManager.get(player.getLocation()), "in the hall's area");
  assert.notEqual(player.getArea()?.getName?.(), 'Telekinetic Theatre');
  const entered = newPlayer(t, arrive);
  Telekinetic.startSession(entered, 0); // as the portal does, before its move
  core.AreaManager.process(entered);
  assert.deepEqual(tileOf(entered), arrive, 'a portal arrival keeps its maze');
  assert.equal(entered.getArea()?.getName?.(), 'Telekinetic Theatre');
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
