// Run after `yarn build`: node --test tests/dttd-mill-crate-search.test.cjs
// Death to the Dorgeshuun's empty crates beside the Lumbridge water mill (loc dttd_machine_crate_open_with_lid,
// 15704) searched after the quest: rsprox 232/03179 (world 367, flags 1, revision 232, dttd_main 13 = complete)
// tick 13284 oploc1 on the crate at 3228,3280, tick 13286 the game message "The crate is empty." with no Zanik line.
// Real engine: every plugin loaded, the cache map at the mill, a real Player, the click through
// ObjectActionPacketListener, tick by tick. No client ran.
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, after, test } = require('node:test');
process.env.DISABLE_PLAYER_BOTS = '1';
require('../dist/Server').Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager: PM } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSession } = require('../dist/net/PlayerSession');
const { ObjectActionPacketListener } = require('../dist/net/packet/impl/ObjectActionPacketListener');

const STAGE_KEY = 'quest.death_to_the_dorgeshuun.stage';
const CRATE = 15704;
const CRATE_AT = [3228, 3280];
/** The mill's trapdoor as the map has it (15752 shut, 15753 open). */
const TRAPDOOR = 15765;
let core;
let next = 3300;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  PM.loadFromDirectory(path.resolve(__dirname, '../plugins'));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(...CRATE_AT);
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

/** A real player on 3228,3281 (where the recording's player searched from) at the quest's internal `stage`. */
function actor(t, stage) {
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername('dttdcrate' + p.getIndex());
  p.setRegistered(true);
  p.setAttribute('bot-skip-persistence', true);
  p.setLocation(new core.Location(3228, 3281, 0));
  p.needsPlacement = false;
  p.setAttribute(STAGE_KEY, stage);
  const log = [];
  const sender = p.getPacketSender();
  t.mock.method(sender, 'sendMessage', (text) => { log.push(text); return sender; });
  t.mock.method(sender, 'sendTypedMessage', (_type, text) => { log.push(text); return sender; });
  t.after(() => {
    core.World.unregisterPlayerPosition(p);
    p.setRegistered(false);
    core.TaskManager.cancelTasks(p.getIndex());
    core.TaskManager.cancelTasks(p);
  });
  return { p, log };
}

function search(f) {
  new ObjectActionPacketListener().executeAction(f.p, CRATE, ...CRATE_AT, 1);
  for (let i = 0; i < 4; i++) {
    core.World.processCycle++;
    core.TaskManager.process();
    f.p.setNeedsPlacement(false);
    f.p.getMovementQueue().process();
    core.TaskManager.processWalkTo(f.p.getIndex());
  }
}

test('after the quest the empty mill crate says "The crate is empty." (rsprox 232/03179 tick 13286)', (t) => {
  const f = actor(t, 14);
  search(f);
  assert.deepEqual(f.log, ['The crate is empty.']);
  assert.equal(f.p.getDialogueManager().isActive?.() ?? false, false, 'no Zanik line');
});

test('before the quest (unrecorded) the crate keeps the plain crate line', (t) => {
  const f = actor(t, 0);
  search(f);
  assert.deepEqual(f.log, ['You search the crate but find nothing.']);
});

/** A player at `stage` goes down the mill's trapdoor, once `before` has run, and beats Sigmund: the songs from the cellar on. */
async function millSongs(t, stage, before = () => {}) {
  const { ClientConnection } = require('../dist/net/NetworkBuilder');
  const { AreaManager } = require('../dist/game/model/areas/AreaManager');
  const { p } = actor(t, stage), session = p.getSession();
  session.setPlayer(p);
  p.setAttribute('quest.death_to_the_dorgeshuun.bits', 1 << 20); // has been in the cellar, so no disguise or crate
  p.setLongUsername(core.Misc.stringToLongBigInt(p.getUsername()));
  p.setRegistered(false); // the world registers them, and gives the index
  assert.equal(core.World.getPlayers().add(p), true);
  t.after(() => {
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    core.World.getPlayers().remove(p);
  });
  const connection = new ClientConnection(session.channel);
  connection.player = p;
  let clock = 0;
  const packets = require('./helpers/song-packets.cjs')(session, () => clock);
  const songs = () => packets.map((words) => words.replace(/^\d+ /, ''));
  /** A world tick; an open dialogue is read on. */
  const tick = async () => {
    clock++;
    core.World.processCycle++;
    core.TaskManager.process();
    connection.processTurnPackets();
    AreaManager.process(p);
    core.TaskManager.processWalkTo(p.getIndex());
    p.getMovementQueue().process();
    core.World.updateLocalNpcs(p, [...core.World.getNpcs()]);
    session.flushClient(core.World.processCycle);
    p.resetUpdating();
    const group = p.getPacketSender().getChatboxGroupId();
    if (group >= 0 && p.getDialogueManager().isActive()) {
      await connection.dispatch([{ type: 'dialogue_continue', widgetId: (group << 16) | ([231, 217].includes(group) ? 5 : 4), childIndex: -1 }]);
    }
  };
  const until = async (done, what) => {
    for (let i = 0; i < 60 && !done(); i++) await tick();
    assert.ok(done(), what);
  };
  const cast = (names) => [...core.World.getNpcs()].find((npc) => npc?.__questSceneOwner === p && names.includes(npc.getId()));
  const { SIGMUND, SIGMUND_2 } = core.NpcIdentifiers;

  p.setLocation(new core.Location(3230, 3285, 0));
  await tick();
  assert.match(songs().join(), /^song (?!640)\d+ 0\/0\/0\/0$/, "the mill's own song first");
  before(session);
  packets.length = 0;
  new ObjectActionPacketListener().executeAction(p, TRAPDOOR, 3230, 3286, 1);
  await until(() => p.getPrivateArea(), 'in the cellar');
  await tick();
  const entered = songs();

  const sigmund = cast([SIGMUND, SIGMUND_2]), at = sigmund.getLocation();
  p.moveTo(new core.Location(at.getX() + 3, at.getY(), 0));
  await until(() => cast([SIGMUND_2]), 'the fight began');
  PM.emitNpcBeforeDeath({ npc: sigmund, npcId: sigmund.getId(), killer: p });
  await until(() => songs().length > entered.length || !p.getDialogueManager().isActive(), 'he is beaten');
  for (let i = 0; i < 20; i++) await tick();
  assert.equal(p.getAttribute(STAGE_KEY), SIGMUND_DEFEATED);
  return { entered, beaten: songs().slice(entered.length) };
}
const REVIVED = 10, MILL = 11, SIGMUND_DEFEATED = 12;

test("Sigmund's Showdown plays in the mill cellar, and Harmony 2 once he is beaten", async (t) => {
  // rsprox 243/923208 ticks 2922 and 4973, 243/923654 ticks 6066 and 7812.
  assert.deepEqual(await millSongs(t, REVIVED), { entered: ['song 640 0/60/60/0'], beaten: ['song 46 0/60/60/0'] });
});

test('back in the mill cellar after the confrontation the song from outside plays on until he is beaten', async (t) => {
  // rsprox 243/923208 ticks 4788 and 4973, 243/923654 ticks 7674 and 7812.
  assert.deepEqual(await millSongs(t, MILL), { entered: [], beaten: ['song 46 0/60/60/0'] });
});

test("back in the mill cellar with no song playing, the cellar's own starts", async (t) => {
  for (const track of [-1, core.Music.SILENCE_TRACK]) {
    const { entered } = await millSongs(t, MILL, (session) => session.setCurrentMusicTrack(track));
    assert.deepEqual(entered.map((words) => words.split(' ')[1]), ['640'], `after ${track}`);
  }
});
