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
  PM.emitServerStartup({});
  Common = require('../plugins/minigames/magetrainingarena/Common.MageTrainingArena');
  Graveyard = require('../plugins/minigames/magetrainingarena/Graveyard.MageTrainingArena');
  Telekinetic = require('../plugins/minigames/magetrainingarena/Telekinetic.MageTrainingArena');
});
after(() => {
  PM.emitServerShutdown({});
  console.error = reportError;
  assert.deepEqual(errors, []);
});

/** Where each training room puts a player arriving through its portal. */
const roomArrivals = () => ({
  telekinetic: Common.data.telekinetic.mazes[0].arrive,
  alchemists: Common.data.alchemists.arrive,
  enchanting: Common.data.enchanting.arrive,
  graveyard: Common.data.graveyard.arrive,
});

let next = 0;
/** A registered player at `tile` in no area yet, as at a login before the engine's first area pass. */
function newPlayer(t, [x, y, z]) {
  const player = new Player(null, new core.Location(x, y, z));
  player.setIndex(9500 + next);
  player.setUsername(`mta_plugins${next++}`);
  player.setRegistered(true);
  t.mock.method(player, 'getSession', () => ({ sendClientPacket: () => true, write: () => true }));
  t.after(() => {
    if (player.getArea()?.hasMember(player)) player.getArea().leave(player, true);
    PM.emitPlayerLogout({ player, username: player.getUsername() });
    core.TaskManager.cancelTasks(player);
    player.setRegistered(false);
    assert.equal(Telekinetic.sessionOf(player) ?? null, null);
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

test('the garden route on world 619 never opens the hall points display', (t) => {
  const player = newPlayer(t, [3363, 3294, 0]);
  const sender = player.getPacketSender();
  const route = [
    [3364, 3295], [3366, 3296], [3367, 3298], [3368, 3300], [3370, 3300],
    [3372, 3300], [3372, 3302], [3372, 3304], [3372, 3306], [3372, 3307],
    [3372, 3309], [3372, 3311], [3372, 3313], [3372, 3315], [3372, 3317],
    [3373, 3319], [3373, 3321], [3372, 3323], [3370, 3324],
  ];
  for (const [x, y] of route) {
    player.setLocation(new core.Location(x, y, 0));
    core.AreaManager.process(player);
    assert.equal(sender.isSubInterfaceOpen(Common.ids.interfaces.lobby), false, String([x, y]));
  }
  for (const z of [0, 1]) {
    for (const [x, y] of [[3363, 3300], [3359, 3305], [3367, 3305], [3363, 3310], [3363, 3318]]) {
      player.setLocation(new core.Location(x, y, z));
      core.AreaManager.process(player);
      assert.equal(sender.isSubInterfaceOpen(Common.ids.interfaces.lobby), true);
    }
  }
  player.setLocation(new core.Location(3363, 3298, 0));
  core.AreaManager.process(player);
  assert.equal(sender.isSubInterfaceOpen(Common.ids.interfaces.lobby), false);
});

test('the hall and each room release only their own display, including a same-group replacement', (t) => {
  const hud = (161 << 16) | 8;
  for (const [name, tile] of Object.entries({ hall: Common.data.lobby.arrive, ...roomArrivals() })) {
    const player = playerAt(t, tile, portalSetup(name));
    const sender = player.getPacketSender();
    const original = sender.getSubInterfaceAt(hud);
    assert.ok(original, name);
    const other = sender.mountSubInterface(hud, original.groupId, 1);
    player.getArea().leave(player, true);
    player.setArea(null);
    assert.equal(sender.getSubInterfaceAt(hud), other, name);
    sender.closeSubInterfaceMount(other);
  }
});

test('a maze display opened before hall departure stays up until the maze ends', (t) => {
  const player = playerAt(t, Common.data.lobby.arrive);
  Telekinetic.startSession(player, 0);
  t.after(() => Telekinetic.removeSession(player));
  player.getArea().leave(player, false);
  player.setArea(null);
  assert.ok(player.getPacketSender().isSubInterfaceOpen(Common.data.telekinetic.interface));
  Telekinetic.removeSession(player);
  assert.equal(player.getPacketSender().isSubInterfaceOpen(Common.data.telekinetic.interface), false);
});
