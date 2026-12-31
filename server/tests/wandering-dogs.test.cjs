const assert = require('node:assert/strict');
const { test, before, after } = require('node:test');
const path = require('node:path');
const fs = require('node:fs');
process.env.DISABLE_PLAYER_BOTS = '1';
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
const { PluginManager } = require('../dist/plugins/PluginManager');
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSession } = require('../dist/net/PlayerSession');
const { ClientConnection } = require('../dist/net/NetworkBuilder');
const WanderingDogs = require('../plugins/npcs/WanderingDogs.plugin.js');

// A tile the Samoyed (wandering) was recorded on (rsprox local 1002282).
const TILE = [2816, 3070];
const STAGE_ATTRIBUTE = 'quest.a_ruff_situation.stage';
const COMPLETE = 120;
let core, index = 6400;

before(async () => {
  await CachePipeline.initialize();
  core = PluginManager.getCoreApi();
  PluginManager.loadFromDirectory(path.resolve(__dirname, '../plugins'));
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(TILE[0], TILE[1]);
  PluginManager.emitServerStartup({});
});
after(() => PluginManager.emitServerShutdown({}));

function setup(t) {
  const channel = {kind:'test',remoteAddress:'127.0.0.1',isOpen:()=>true,send:()=>true,close(){},onData(){},onError(){},onClose(){}};
  const player = new Player(new PlayerSession(channel));
  player.setIndex(index++); player.setUsername('dogs'+player.getIndex()); player.setRegistered(true);
  player.setLocation(new core.Location(TILE[0], TILE[1] + 2, 0)); player.needsPlacement = false;
  const connection = new ClientConnection(channel); connection.player = player;
  const npc = core.NPC.create(core.CacheDefinitions.getNpcId('samoyed_wander_multi'), new core.Location(TILE[0], TILE[1], 0));
  npc.getMovementCoordinator?.()?.setRadius?.(0);
  assert.equal(core.World.getNpcs().add(npc), true);
  t.after(() => { player.closeInterruptibleInterfaces(); PluginManager.emitPlayerLogout({player,username:player.getUsername()}); player.setRegistered(false); core.TaskManager.cancelTasks(player.getIndex()); core.TaskManager.cancelTasks(player); core.World.getNpcs().remove(npc); });
  const messages = [];
  const original = player.sendMessage.bind(player);
  t.mock.method(player, 'sendMessage', (text, ...rest) => { messages.push(String(text)); return original(text, ...rest); });
  const turn = () => { player.resetUpdating(); core.World.processCycle=(core.World.processCycle+1)&0x7fffffff; core.TaskManager.process(); connection.processTurnPackets(); const q=player.getMovementQueue(); q.beginCycle(); q.processEntityPursuit(); if(q.hasPendingWork()) q.process(); core.TaskManager.processWalkTo(player.getIndex()); };
  const send = async packet => { await connection.dispatch([packet]); turn(); };
  const rescue = async () => { await send({type:'npc_option', index:npc.getIndex(), clickType:1}); for (let i = 0; i < 6; i++) turn(); };
  const resume = async () => {
    const group = player.getPacketSender().getChatboxGroupId();
    await send({type:'dialogue_continue', widgetId:(group << 16) | ([231, 217].includes(group) ? 5 : 0), childIndex:-1});
  };
  const varbit = () => player.getPacketSender().getVarbit(core.CacheDefinitions.getVarbitId('dog_unlock_5'));
  return {player, npc, messages, rescue, resume, varbit, turn};
}

test('Rescue before A Ruff Situation is complete: only the captured red message, the dog stays', async t => {
  const f = setup(t);
  await f.rescue();
  assert.equal(f.messages.filter(m => /nowhere to send this lost dog/.test(m)).length, 1);
  assert.match(f.messages.find(m => /nowhere/.test(m)), /^<col=[0-9a-f]+>You have nowhere to send this lost dog\.\.\.<\/col>$/);
  assert.equal(f.player.getDialogueManager().isActive(), false);
  assert.equal(f.varbit(), 0);
  assert.equal(f.player.getAttribute(WanderingDogs._test.RESCUED_ATTRIBUTE) ?? 0, 0);
  assert.equal(f.npc.getCurrentDefinition(f.player)?.getName(), 'Samoyed');
});

test('Rescue after the quest plays the transcript and the dog leaves for this player only', async t => {
  const f = setup(t);
  f.player.setAttribute(STAGE_ATTRIBUTE, COMPLETE);
  await f.rescue();
  assert.equal(f.player.getDialogueManager().getCurrent()?.getText?.(), "Hey there, I can take you somewhere safe if you'd like?");
  assert.equal(f.varbit(), 0, 'not rescued before the shelter message');
  await f.resume();
  assert.equal(f.player.getDialogueManager().getCurrent()?.getText?.(), 'Arf arf!');
  await f.resume();
  for (let i = 0; i < 3 && f.varbit() === 0; i++) await f.resume();
  assert.equal(f.varbit(), 1);
  assert.equal(f.player.getAttribute(WanderingDogs._test.RESCUED_ATTRIBUTE), 1 << 4);
  assert.equal(f.player.getPacketSender().getVarp(5734), 1 << 4, 'the Samoyed bit Chase\'s adoption reads (Puppies.Quests.js)');
  assert.equal(f.npc.getCurrentDefinition(f.player), undefined, 'hidden for the rescuer');
  const other = new Player(new PlayerSession({kind:'test',remoteAddress:'127.0.0.1',isOpen:()=>true,send:()=>true,close(){},onData(){},onError(){},onClose(){}}));
  assert.equal(f.npc.getCurrentDefinition(other)?.getName(), 'Samoyed', 'still there for everyone else');

});

test('rescued dogs stay hidden after logging in again', async t => {
  const f = setup(t);
  f.player.setAttribute(WanderingDogs._test.RESCUED_ATTRIBUTE, (1 << 4) | (1 << 3));
  PluginManager.emitPlayerLogin({player:f.player, username:f.player.getUsername()});
  assert.equal(f.varbit(), 1);
  assert.equal(f.player.getPacketSender().getVarbit(core.CacheDefinitions.getVarbitId('dog_unlock_4')), 1, 'Chihuahua');
  assert.equal(f.player.getPacketSender().getVarbit(core.CacheDefinitions.getVarbitId('dog_unlock_1')), 0, 'Border Collie');
  assert.equal(f.npc.getCurrentDefinition(f.player), undefined);
});

test('all nine breeds: Rescue hooked on their cache names, one multinpc spawn each, no bare dog spawns', () => {
  const dogs = WanderingDogs._test.dogTable();
  assert.equal(dogs.size, 9);
  assert.deepEqual([...dogs.values()].map(d => d.name), WanderingDogs._test.BREEDS);
  assert.equal(new Set([...dogs.values()].map(d => d.varbit)).size, 9);
  for (const dog of dogs.values()) assert.equal(dog.bit, core.CacheDefinitions.getVarbit(dog.varbit).startBit, `${dog.name} saved bit is its varp 5734 bit`);
  for (const [visibleId, dog] of dogs) {
    assert.deepEqual(core.CacheDefinitions.getNpc(visibleId).actions?.[0] ?? core.CacheDefinitions.getNpc(visibleId).options?.[0], 'Rescue');
    assert.equal(core.CacheDefinitions.getVarbit(dog.varbit).baseVar, 5734);
  }
  const spawns = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../data/definitions/npc-spawns.json'), 'utf8'));
  for (const [visibleId, dog] of dogs) {
    assert.equal(spawns.filter(s => s.id === dog.multiId).length, 1, `${dog.name} multinpc spawn`);
    assert.equal(spawns.filter(s => s.id === visibleId).length, 0, `${dog.name} must spawn as its multinpc`);
  }
});

// Recorded tiles (rsprox local recordings) and Wiki map1 rectangles, as [minX, maxX, minY, maxY].
const ROAMING = {
  16399: [[2904, 2974, 3266, 3330], [2900, 2940, 3260, 3340]],
  16401: [[2576, 2655, 3268, 3346], [2602, 2624, 3289, 3343]],
  16403: [[1602, 1661, 3443, 3499], [1602, 1652, 3440, 3490]],
  16397: [[3496, 3518, 3020, 3080]],
  16405: [[2756, 2845, 3053, 3129], [2765, 2825, 3065, 3125]],
  16407: [[2691, 2745, 3655, 3733], [2690, 2730, 3670, 3730]],
  16409: [[1598, 1659, 2969, 3018], [1586, 1666, 2955, 3005]],
  16411: [[1674, 1724, 3920, 3970]],
  16413: [[3108, 3121, 2414, 2426], [3094, 3154, 2387, 2437]],
};

test('each dog wanders over its recorded and Wiki roaming area from a free spawn tile', () => {
  const spawns = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../data/definitions/npc-spawns.json'), 'utf8'));
  for (const [id, areas] of Object.entries(ROAMING)) {
    const s = spawns.find(row => row.id === Number(id));
    const r = s.wanderRadius;
    for (const [minX, maxX, minY, maxY] of areas) {
      assert.ok(s.x - r <= minX && s.x + r >= maxX && s.y - r <= minY && s.y + r >= maxY,
        `${s.name} box ${s.x - r}-${s.x + r} x ${s.y - r}-${s.y + r} must cover ${minX}-${maxX} x ${minY}-${maxY}`);
    }
    core.RegionManager.loadMapFiles(s.x, s.y);
    assert.equal(core.RegionManager.getClipping(s.x, s.y, 0, null) & core.RegionManager.BLOCKED_MASK, 0, `${s.name} spawn tile ${s.x},${s.y} is blocked`);
  }
});

// The rescued dogs at the Dog Shelter: the wild dog's multinpc, the one at the shelter and the name it has there (Wiki, "<Breed> (wandering)", Rescued).
const SHELTERED = {
  16415: [16397, 'Leo'], 16417: [16399, 'Victor'], 16419: [16401, 'Loot'], 16421: [16403, 'Wrigley'], 16423: [16405, 'Artsi'],
  16425: [16407, 'Timber'], 16427: [16409, 'Keanna'], 16429: [16411, 'Zoey'], 16431: [16413, 'Smoky'],
};
const allSpawns = () => JSON.parse(fs.readFileSync(path.resolve(__dirname, '../data/definitions/npc-spawns.json'), 'utf8'));

test('a rescued dog is at the Dog Shelter for its rescuer only, and still there after logging in again', async t => {
  const f = setup(t);
  const row = allSpawns().find(s => s.id === 16423);
  const artsi = core.NPC.create(row.id, new core.Location(row.x, row.y, 0));
  assert.equal(artsi.getCurrentDefinition(f.player), undefined, 'not before the rescue');
  f.player.setAttribute(STAGE_ATTRIBUTE, COMPLETE);
  await f.rescue();
  for (let i = 0; i < 6 && f.varbit() === 0; i++) await f.resume();
  assert.equal(f.varbit(), 1);
  assert.equal(artsi.getCurrentDefinition(f.player)?.getName(), 'Artsi');
  const other = setup(t).player;
  assert.equal(artsi.getCurrentDefinition(other), undefined, 'nobody else sees it');
  other.setAttribute(WanderingDogs._test.RESCUED_ATTRIBUTE, f.player.getAttribute(WanderingDogs._test.RESCUED_ATTRIBUTE));
  PluginManager.emitPlayerLogin({ player: other, username: other.getUsername() });
  assert.equal(artsi.getCurrentDefinition(other)?.getName(), 'Artsi', 'a saved rescue');
});

test('a damaged saved value counts as no dog rescued, and the next rescue is kept', async t => {
  const f = setup(t);
  f.player.setAttribute(STAGE_ATTRIBUTE, COMPLETE);
  f.player.setAttribute(WanderingDogs._test.RESCUED_ATTRIBUTE, { toString: 1 });
  await f.rescue();
  for (let i = 0; i < 6 && f.varbit() === 0; i++) await f.resume();
  assert.equal(f.varbit(), 1);
  assert.equal(f.player.getAttribute(WanderingDogs._test.RESCUED_ATTRIBUTE), 1 << 4);
});

test("each of the nine has its place at the shelter, on its own free tile and inside the Wiki's rectangle", () => {
  const { CacheDefinitions, RegionManager } = core;
  RegionManager.loadMapFiles(3037, 3457);
  const rows = allSpawns().filter(s => SHELTERED[s.id]);
  assert.deepEqual(rows.map(s => s.id).sort(), Object.keys(SHELTERED).map(Number).sort());
  assert.equal(new Set(rows.map(s => `${s.x},${s.y}`)).size, 9);
  for (const s of rows) {
    const [wild, name] = SHELTERED[s.id];
    const type = CacheDefinitions.getNpc(s.id);
    assert.equal(type.transformVarbit, CacheDefinitions.getNpc(wild).transformVarbit, `${name} shows as the wild dog hides`);
    assert.deepEqual([type.transforms[0], CacheDefinitions.getNpc(type.transforms[1]).name, s.name], [-1, name, name]);
    assert.ok(s.x - s.wanderRadius >= 3033 && s.x + s.wanderRadius <= 3041 && s.y - s.wanderRadius >= 3451 && s.y + s.wanderRadius <= 3463, name);
    assert.equal(RegionManager.getClipping(s.x, s.y, 0, null) & RegionManager.BLOCKED_MASK, 0, `${name} spawns on a free tile`);
  }
});

// Walls around a tile don't show in its own clipping, so walk each dog with the real wander and step code.
test('no dog is walled in at its spawn: its walks span at least its radius on both axes', t => {
  const spawns = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../data/definitions/npc-spawns.json'), 'utf8'));
  let seed = 1;
  t.mock.method(Math, 'random', () => (seed = seed * 16807 % 2147483647) / 2147483647);
  for (const id of [...Object.keys(ROAMING), ...Object.keys(SHELTERED)]) {
    const s = spawns.find(row => row.id === Number(id));
    for (const dx of [-s.wanderRadius, s.wanderRadius]) for (const dy of [-s.wanderRadius, s.wanderRadius]) core.RegionManager.loadMapFiles(s.x + dx, s.y + dy);
    const npc = core.NPC.create(s.id, new core.Location(s.x, s.y, 0));
    npc.getMovementCoordinator().setRadius(s.wanderRadius);
    let west = s.x, east = s.x, south = s.y, north = s.y;
    for (let roll = 0; roll < 400; roll++) {
      npc.getMovementCoordinator().wander();
      for (let step = 0; step < 60; step++) {
        npc.getMovementQueue().process();
        const at = npc.getLocation();
        west = Math.min(west, at.getX()); east = Math.max(east, at.getX());
        south = Math.min(south, at.getY()); north = Math.max(north, at.getY());
      }
    }
    assert.ok(east - west >= s.wanderRadius && north - south >= s.wanderRadius,
      `${s.name} from ${s.x},${s.y} r${s.wanderRadius} only reaches ${west}-${east} x ${south}-${north}`);
  }
});
