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

// Samoyed (wandering) at its captured spawn (rsprox local 1002282).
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
  f.player.setAttribute(WanderingDogs._test.RESCUED_ATTRIBUTE, (1 << 4) | (1 << 0));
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
