const assert = require('node:assert/strict');
const path = require('node:path');
const { before, after, test } = require('node:test');
process.env.DISABLE_PLAYER_BOTS = '1';
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager: PM } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSession } = require('../dist/net/PlayerSession');
const { ClientConnection } = require('../dist/net/NetworkBuilder');
const { MultiChatboxPrompt } = require('../dist/game/model/menu/MultiChatboxPrompt');
const { PendingHit } = require('../dist/game/content/combat/hit/PendingHit');
let core, cookId, nextIndex = 2500;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  core = PM.getCoreApi();
  cookId = core.CacheDefinitions.getNpcId('fai_varrock_bluemoon_chef');
  PM.loadFromDirectory(path.resolve(__dirname, '../plugins'));
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));
function fixture(t) {
  const packets = [];
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true,
    send: packet => { packets.push(packet); return true; }, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(nextIndex++);
  player.setUsername('holidaydialogueqa');
  player.setRegistered(true);
  const connection = new ClientConnection(channel);
  connection.player = player;
  const npc = core.NPC.create(cookId, new core.Location(3227, 3396));
  t.after(() => { player.closeInterruptibleInterfaces(); player.setRegistered(false); core.TaskManager.cancelTasks(player.getIndex()); });
  return { player, npc, packets, connection };
}
async function choose(f, childIndex) {
  await f.connection.dispatch([{ type: 'dialogue_continue', widgetId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex }]);
  f.connection.processTurnPackets();
}
function request(player, npc, variant = 'starting-the-event-talking-to-the-cook', page = '2025 Christmas event') {
  const event = { player, npc, npcId: cookId, variant: { page, variant }, exact: true };
  PM.emitCustomEvent('npc-dialogue:start', event);
  return event;
}
test('the activity explicitly reaches its canonical source through the real dispatcher and native choice', async t => {
  const f = fixture(t), { player, npc, packets } = f;
  assert.equal(request(player, npc).handled, true);
  const manager = player.getDialogueManager();
  assert.deepEqual(MultiChatboxPrompt.getPending(player), { title: 'Ask about the Christmas Event?', options: ['Yes', 'No'] });
  await choose(f, 1);
  assert.equal(manager.getCurrent().getText().replace(/\s+/g, ' '), "Can't you see the huge queue of people? I really don't have time to chat.");
  assert.ok(packets.length > 0, 'the actual PacketSender encoded the chatbox/choice updates');
  player.closeInterruptibleInterfaces();
  await choose(f, 1);
  assert.equal(MultiChatboxPrompt.getPending(player), null);
  assert.equal(manager.getCurrent(), undefined);
});
test('ordinary Talk-to does not select an inactive annual activity', t => {
  const { player, npc } = fixture(t);
  PM.emitNpcInteraction({ player, npc, npcId: cookId, action: 'Talk-to', clickType: 1, handled: false });
  const current = player.getDialogueManager().getCurrent();
  assert.ok(current);
  assert.notEqual(MultiChatboxPrompt.getPending(player)?.title, 'Ask about the Christmas Event?');
  assert.notEqual(current.getTitle?.(), 'Ask about the Christmas Event?');
  assert.notEqual(current.getText?.(), "Can't you see the huge queue of people? I really don't have time to chat.");
});

test('trusted playback can cancel only its actual initial prompt',t=>{
  const f=fixture(t),playback=request(f.player,f.npc);
  assert.equal(typeof playback.cancel,'function');assert.ok(MultiChatboxPrompt.getPending(f.player));
  assert.equal(playback.cancel(),true);assert.equal(MultiChatboxPrompt.getPending(f.player),null);
  assert.equal(f.player.getDialogueManager().getCurrent(),undefined);assert.equal(playback.cancel(),false);
});

test('a cancelled transcript cannot close an identical replacement prompt',async t=>{
  const f=fixture(t),playback=request(f.player,f.npc);let selected=false;
  PM.createApi('Replacement').sendMultiChatboxPrompt(f.player,'Ask about the Christmas Event?','Yes',()=>{selected=true;},'No',()=>{});
  assert.equal(playback.cancel(),false);assert.ok(MultiChatboxPrompt.getPending(f.player));
  await choose(f,1);assert.equal(selected,true,'native selection belongs to the replacement callback');
});

test('old cancellation preserves a new identical native source dialogue and its continuation',async t=>{
  const f=fixture(t),old=request(f.player,f.npc);await choose(f,1);
  const first=f.player.getDialogueManager().getCurrent();assert.ok(first);
  const fresh=request(f.player,f.npc);await choose(f,1);
  const current=f.player.getDialogueManager().getCurrent();assert.notEqual(current,first);assert.equal(current.getText(),first.getText());
  assert.equal(old.cancel(),false);assert.equal(f.player.getDialogueManager().getCurrent(),current);
  assert.equal(fresh.cancel(),true);assert.equal(f.player.getDialogueManager().getCurrent(),undefined);
});

test('source cancellation preserves an actual later bank and an unscoped same-group chatbox',async t=>{
  const f=fixture(t),old=request(f.player,f.npc);await choose(f,1);
  f.player.getBank(0).open();const bank=f.player.getInterfaceId();assert.ok(bank>=0,'real bank opened');
  old.cancel();assert.equal(f.player.getInterfaceId(),bank,'bank remains mounted even if the old dialogue chain still needed resetting');
  f.player.getPacketSender().sendInterfaceRemoval();
  const fresh=request(f.player,f.npc);await choose(f,1);
  const sender=f.player.getPacketSender(),group=sender.getChatboxGroupId();assert.ok(group>=0);
  sender.sendChatboxInterface(group).sendString('An unrelated replacement', (group<<16)|6);
  fresh.cancel();assert.equal(sender.isChatboxInterface(group),true,'same group id does not confer ownership of replacement UI');
  const last=request(f.player,f.npc);await choose(f,1);
  const sharedGroup=sender.getChatboxGroupId();sender.sendInterface(sharedGroup);
  last.cancel();assert.equal(f.player.getInterfaceId(),sharedGroup,'closing an owned chatbox cannot remove a separately mounted main modal with the same group');
});

test('a replacement prompt opened inside a source before-action keeps its own ownership',async t=>{
  const f=fixture(t);let selected=false;
  const hooks=PM.customEventHooks.get('npc-dialogue:line'),start=hooks.length;
  t.after(()=>hooks.splice(start));
  PM.createApi('NestedReplacementTest').onCustomEvent('npc-dialogue:line',event=>{
    if(event.player!==f.player||!String(event.text).startsWith("Can't you see"))return;
    event.before=()=>PM.createApi('Replacement').sendMultiChatboxPrompt(f.player,'Ask about the Christmas Event?','Yes',()=>{selected=true;},'No',()=>{});
  });
  const old=request(f.player,f.npc);await choose(f,1);
  assert.ok(MultiChatboxPrompt.getPending(f.player));assert.equal(old.cancel(),false);
  assert.ok(MultiChatboxPrompt.getPending(f.player),'replacement created from the old action is a new UI owner');
  await choose(f,1);assert.equal(selected,true);
});

test('closing an old owned chatbox preserves a newer real overhead chain and task continuation',async t=>{
  const f=fixture(t),old=request(f.player,f.npc);await choose(f,1);
  const data=require('../data/definitions/npc-dialogues.json');
  const line=data['Desert Treasure II - The Fallen Empire'].variants['the-whisperer-inspecting-the-totem-in-the-cistern'].find(step=>step.type==='line'&&step.speaker==='[player name]');
  assert.equal(line.presentation,'overhead');
  const fresh={player:f.player,npc:f.npc,npcId:cookId,variant:{page:'2025 Christmas event',variant:'starting-the-event-talking-to-the-cook'},exact:true,select:()=>[line,{player:'The later transcript continues.'}]};
  PM.emitCustomEvent('npc-dialogue:start',fresh);assert.equal(fresh.handled,true);
  const manager=f.player.getDialogueManager(),waiting=manager.getCurrent(),owner=manager.getOwner();assert.ok(waiting instanceof core.ActionDialogue);
  assert.equal(old.cancel(),true);assert.equal(manager.getCurrent(),waiting);assert.equal(manager.getOwner(),owner);
  core.TaskManager.process();core.TaskManager.process();
  assert.equal(manager.getCurrent()?.getText(),'The later transcript continues.');assert.equal(fresh.cancel(),true);
});

test('an interface-close callback can install a new source without the old cancel resetting it',async t=>{
  const f=fixture(t),old=request(f.player,f.npc);await choose(f,1);
  const sender=f.player.getPacketSender(),group=sender.getChatboxGroupId();
  const hooks=PM.customEventHooks.get('interface:closed'),start=hooks.length;let replacement,entry,once=false;
  t.after(()=>hooks.splice(start));
  PM.createApi('CloseReplacementTest').onCustomEvent('interface:closed',event=>{
    if(event.player!==f.player||event.interfaceId!==group||once)return;once=true;
    replacement=request(f.player,f.npc);assert.equal(MultiChatboxPrompt.selectOption(f.player,0),true);entry=f.player.getDialogueManager().getCurrent();
  });
  assert.equal(old.cancel(),true);assert.ok(once);assert.ok(entry);
  assert.equal(f.player.getDialogueManager().getCurrent(),entry,'post-close cleanup must recheck ownership after synchronous hooks');
  assert.equal(replacement.cancel(),true);
});
test('a missing explicit activity page or variant cannot replace the current conversation', async t => {
  const f = fixture(t), { player, npc } = f;
  request(player, npc);
  const current = MultiChatboxPrompt.getPending(player);
  assert.ok(current);
  assert.notEqual(request(player, npc, 'missing-variant').handled, true);
  assert.deepEqual(MultiChatboxPrompt.getPending(player), current);
  assert.notEqual(request(player, npc, 'starting-off', 'Missing annual event').handled, true);
  assert.deepEqual(MultiChatboxPrompt.getPending(player), current);
  await choose(f, 2);
  assert.equal(MultiChatboxPrompt.getPending(player), null);
});

// Troll Stronghold: exercise the registered sleeping-guard action with real
// players and cache definitions. These helpers are separate from the annual
// event fixture above and from the Tourist Trap block at the end of the file.
let trollIndex = 1450;
function trollGuardFixture(t, name, level = 30, stage = 30) {
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true,
    send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  let npc, inWorld = false;
  const oldCycle = core.World.processCycle;
  const priorAddQueue = new Set(core.World.getAddNPCQueue());
  const priorGroundItems = new Set(core.World.getItems());
  const createdTasks = [];
  const originalSubmit = core.TaskManager.submit;
  t.after(() => {
    let cleanupError;
    const clean = fn => { try { fn(); } catch (error) { cleanupError ??= error; } };
    const npcIndex = npc?.getIndex();
    try {
      clean(() => player.closeInterruptibleInterfaces());
      clean(() => { player.getCombat().reset(); player.getCombat().getHitQueue().clear(); });
      if (npc) clean(() => {
        npc.getCombat().reset(); npc.getCombat().setUnderAttack(null); npc.getCombat().getHitQueue().clear();
      });
      // NPCDeathTask.stop schedules a respawn even after completion. Cancel the
      // still-running owned tasks through the base method without replaying it.
      clean(() => { for (const task of createdTasks) if (task.isRunning()) core.Task.prototype.stop.call(task); });
      clean(() => { core.TaskManager.cancelTasks(player); core.TaskManager.cancelTasks(player.getIndex()); });
      // Preserve unrelated ground items; remove only this actor's new drops.
      clean(() => {
        const manager = PM.createApi('TrollFixtureCleanup').getItemOnGroundManager();
        const items = core.World.getItems();
        for (const item of [...items]) {
          if (priorGroundItems.has(item) || item.getOwner() !== player.getUsername()) continue;
          manager.deregister(item);
          const index = items.indexOf(item);
          if (index >= 0) items.splice(index, 1);
        }
      });
      clean(() => core.GameConstants.PLAYER_PERSISTENCE.cancelRequestedSave(player));
      if (npc) {
        clean(() => core.TaskManager.cancelTasks(npc));
        clean(() => { const local=player.getLocalNpcs(), index=local.indexOf(npc); if(index>=0)local.splice(index,1); });
        clean(() => { const removed=core.World.getRemoveNPCQueue(); while(removed.includes(npc))removed.splice(removed.indexOf(npc),1); });
        // MobileList.remove must see the actor registered to release its slot and indexes.
        clean(() => { if(inWorld)core.World.getNpcs().remove(npc); });
      }
      clean(() => { for (const task of createdTasks) if (task.isRunning()) core.Task.prototype.stop.call(task); });
    } finally {
      core.TaskManager.submit = originalSubmit;
      clean(() => core.World.unregisterPlayerPosition(player));
      player.setRegistered(false); core.World.processCycle = oldCycle;
    }
    if (cleanupError) throw cleanupError;
    assert.ok(createdTasks.every(task => !task.isRunning()), 'owned tasks are stopped');
    assert.ok(core.World.getItems().every(item => priorGroundItems.has(item) || item.getOwner() !== player.getUsername()),
      'no new ground items owned by this actor remain');
    assert.ok([...priorGroundItems].every(item => core.World.getItems().includes(item)),
      'preexisting ground item identities remain registered');
    assert.equal(core.TaskManager.hasActiveTask(player),false);
    assert.equal(core.TaskManager.hasActiveTask(player.getIndex()),false);
    if (npc) {
      assert.equal(npc.isRegistered(),false); assert.equal(core.World.getNpcs().get(npcIndex)===npc,false);
      assert.ok(!player.getLocalNpcs().includes(npc));
      assert.ok([...core.World.npcTileOccupants.values()].every(bucket=>!bucket.includes(npc)));
      assert.ok([...core.World.npcRegionOccupants.values()].every(bucket=>!bucket.has(npc)));
      assert.ok(!core.World.getRemoveNPCQueue().includes(npc));
      assert.ok(!core.World.getAddNPCQueue().some(entry => !priorAddQueue.has(entry)
        && entry.getRealId() === npc.getRealId() && entry.getSpawnPosition().equals(npc.getSpawnPosition())),
        'the test did not enqueue a respawn clone');
    }
  });
  const skip = "bot-skip-persistence";
  player.setAttribute(skip, true); player.setIndex(trollIndex++);
  const username = `troll${player.getIndex()}`;
  player.setUsername(username); player.setLongUsername(core.Misc.stringToLongBigInt(username));
  assert.ok([...priorGroundItems].every(item => item.getOwner() !== username), 'actor has no preexisting ground items');
  assert.ok(player.getLongUsername() !== 0n); assert.ok(player.getIndex() < core.World.MAX_PLAYERS);
  player.setRegistered(true);
  const quests = require('../plugins/quests/QuestRuntime');
  const prerequisite = quests.questNamed('Death Plateau');
  assert.ok(prerequisite); prerequisite.setStage(player, prerequisite.completionValue);
  assert.equal(prerequisite.isComplete(player), true);
  const quest = quests.questNamed('Troll Stronghold'); assert.ok(quest);
  quest.setStage(player, stage); assert.equal(quest.getStage(player), stage);
  const skills = player.getSkillManager();
  for (const [skill, amount] of [[core.Skill.AGILITY, 15], [core.Skill.THIEVING, level], [core.Skill.HITPOINTS, 40]]) {
    skills.setExperiences(skill, core.SkillManager.getExperienceForLevel(amount), false);
    skills.setMaxLevels(skill, amount, false).setCurrentLevel(skill, amount, false);
  }
  assert.equal(skills.getCurrentLevel(core.Skill.THIEVING), level);
  const id = name === 'Twig' ? core.NpcIdentifiers.TWIG_3 : core.NpcIdentifiers.BERRY_2;
  const awake = name === 'Twig' ? core.NpcIdentifiers.TWIG_2 : core.NpcIdentifiers.BERRY;
  const key = name === 'Twig' ? core.ItemIdentifiers.CELL_KEY_1 : core.ItemIdentifiers.CELL_KEY_2;
  const otherKey = name === 'Twig' ? core.ItemIdentifiers.CELL_KEY_2 : core.ItemIdentifiers.CELL_KEY_1;
  const spawn = require('../data/definitions/npc-spawns.json').find(row => row.id === id && row.name === name);
  assert.ok(spawn, `${name} has an authored sleeping spawn`);
  const z = spawn.level ?? 0; core.RegionManager.init(); core.RegionManager.loadMapFiles(spawn.x, spawn.y);
  const candidates = [[2,0,1,0],[2,1,1,1],[-1,0,0,0],[-1,1,0,1],[0,2,0,1],[1,2,1,1],[0,-1,0,0],[1,-1,1,0]];
  const adjacent = candidates.find(([dx,dy,ax,ay]) =>
    core.RegionManager.canMove(spawn.x+ax,spawn.y+ay,spawn.x+dx,spawn.y+dy,z,1,1,null)
    && core.RegionManager.canMove(spawn.x+dx,spawn.y+dy,spawn.x+ax,spawn.y+ay,z,1,1,null));
  assert.ok(adjacent, `${name} has an accessible adjacent tile`);
  player.setLocation(new core.Location(spawn.x+adjacent[0],spawn.y+adjacent[1],z)); player.setNeedsPlacement(false);
  npc = core.NPC.create(id,new core.Location(spawn.x,spawn.y,z)); npc.setNeedsPlacement(false);
  assert.equal(player.isNeedsPlacement(),false); assert.equal(npc.isNeedsPlacement(),false);
  npc.getMovementCoordinator().setRadius(0);
  inWorld = core.World.getNpcs().add(npc); assert.equal(inWorld,true); npc.setRegistered(true);
  player.getLocalNpcs().push(npc);
  assert.equal(npc.getCurrentDefinition(player).getId(),id);
  assert.equal(npc.getCurrentDefinition(player).getName(),name);
  assert.ok(npc.getCurrentDefinition(player).getActions().includes('Pickpocket'));
  assert.equal(npc.getDefinition().doesFightBack(),true);
  assert.equal(npc.getDefinition().getHitpoints(),90);
  assert.equal(core.NpcDefinition.forId(awake).getMaxHit(),13);
  assert.equal(core.NpcDefinition.forId(awake).getAttackSpeed(),6);
  assert.ok(core.NpcDefinition.forId(awake).getActions().includes('Attack'));
  assert.ok(!core.NpcDefinition.forId(awake).getActions().includes('Pickpocket'));
  const connection = new ClientConnection(channel); connection.player = player;
  core.TaskManager.submit = function(task) {
    if (task.npc === npc || task.key === npc || task.key === player || task.key === player.getIndex()) createdTasks.push(task);
    return originalSubmit.call(this, task);
  };
  return { player, npc, quest, connection, id, awake, key, otherKey };
}
async function trollPickpocket(f, forcedDraw, turns = 4) {
  const clickType = f.npc.getCurrentDefinition(f.player).getActions().indexOf('Pickpocket') + 1;
  assert.ok(clickType > 0, 'the active cache exposes the sleeping pickpocket action');
  const original = Math.random; let draws = 0;
  Math.random = function() {
    const caller = String(new Error().stack).split('\n')[2] ?? '';
    if (caller.includes('pickpocketGuard') && caller.includes('TrollStronghold.Quest.js')) { draws++; return forcedDraw; }
    return original();
  };
  try {
    await f.connection.dispatch([{ type:'npc_option', index:f.npc.getIndex(), clickType }]);
    for (let i=0; i<turns; i++) {
      f.player.resetUpdating(); core.TaskManager.process(); f.connection.processTurnPackets();
      const movement=f.player.getMovementQueue(); movement.beginCycle(); movement.processEntityPursuit();
      if (movement.hasPendingWork()) movement.process(); core.TaskManager.processWalkTo(f.player.getIndex());
    }
  } finally { Math.random = original; }
  return draws;
}
function trollNativeCombatTurns(f) {
  let queued = false;
  for (let i=0; i<8; i++) {
    core.World.processCycle++; core.TaskManager.process();
    f.npc.process();
    queued ||= f.player.getCombat().getHitQueue().hasPendingHitFrom(f.npc);
    f.player.getCombat().getHitQueue().process(core.World.getProcessCycle());
  }
  return queued;
}
test('Troll Stronghold sleeping guards resolve pickpocket attempts',async t=>{
  const definitionMap=core.NpcDefinition.definitions, previousDefinitions=new Map(definitionMap);
  t.after(()=>{
    const sameMap=core.NpcDefinition.definitions===definitionMap;
    definitionMap.clear();
    for(const [id,definition] of previousDefinitions)definitionMap.set(id,definition);
    core.NpcDefinition.definitions=definitionMap;
    assert.equal(sameMap,true,'the loader uses the existing definition map');
    assert.equal(core.NpcDefinition.definitions.size,previousDefinitions.size);
    for(const [id,definition] of previousDefinitions) assert.equal(core.NpcDefinition.definitions.get(id)===definition,true,`definition ${id} identity restored`);
  });
  const { NpcDefinitionLoader }=require('../dist/game/definition/loader/impl/NpcDefinitionLoader');
  new NpcDefinitionLoader().load();
  for (const name of ['Twig','Berry']) {
  await t.test(`${name} failed pickpocket wakes the actual guard and starts combat`, async t => {
    const f = trollGuardFixture(t,name), draws = await trollPickpocket(f,132/256);
    assert.equal(f.npc.getCombat().getTarget()===f.player,true,'failed pickpocket starts the actual NPC combat target');
    assert.equal(draws,1,'one attempt performs one scoped roll');
    assert.equal(f.npc.getId(),f.awake); assert.equal(f.player.getInventory().getAmount(f.key),0);
    assert.equal(f.quest.getStage(f.player),30);
    assert.equal(f.player.getInventory().getAmount(f.otherKey),0);
    assert.ok(!f.npc.getCurrentDefinition(f.player).getActions().includes('Pickpocket'));
    assert.equal(trollNativeCombatTurns(f),true,'the real NPC combat turn queues an attack');
    // Prime only the killing attribution, then let the real NPC death task emit
    // its registered death event. This is not a player attack/playthrough.
    f.player.closeInterruptibleInterfaces(); f.npc.getCombat().addDamage(f.player,f.npc.getHitpoints());
    f.npc.setHitpoints(0);
    for (let i=0;i<80 && f.player.getInventory().getAmount(f.key)===0;i++) core.TaskManager.process();
    assert.equal(f.player.getInventory().getAmount(f.key),1,'the real death task reaches the kill fallback');
    assert.ok(core.World.getItems().some(item => item.getOwner() === f.player.getUsername() && item.getItem().getId() === core.ItemIdentifiers.BIG_BONES),
      'the registered NPC drop handler places the guard drop of big bones');
    assert.equal(f.player.getInventory().getAmount(f.otherKey),0);
  });
  await t.test(`${name} successful pickpocket grants only the matching key`, async t => {
    const f = trollGuardFixture(t,name), draws = await trollPickpocket(f,131/256);
    assert.equal(f.player.getInventory().getAmount(f.key),1,'the successful native action grants the matching key');
    assert.equal(draws,1); assert.equal(f.player.getInventory().getAmount(f.otherKey),0);
    assert.equal(f.quest.getStage(f.player),30);
    assert.equal(f.npc.getId(),f.id); assert.equal(f.npc.getCombat().getTarget()===null,true);
    assert.equal(await trollPickpocket(f,0),0,'the already-held key is refused before another roll');
    assert.equal(f.player.getInventory().getAmount(f.key),1,'an owned key is not duplicated');
  });
  }
await t.test('the published level-81 endpoint succeeds for a high roll',async t=>{
  const f=trollGuardFixture(t,'Berry',81), draws=await trollPickpocket(f,0.999999);
  assert.equal(f.player.getInventory().getAmount(f.key),1);
  assert.equal(f.npc.getCombat().getTarget()===null,true); assert.equal(draws,1);
});
await t.test('the second native guard key advances the existing quest stage',async t=>{
  const f=trollGuardFixture(t,'Twig'); f.player.getInventory().adds(f.otherKey,1);
  assert.equal(f.quest.getStage(f.player),30); assert.equal(f.player.getInventory().getAmount(f.otherKey),1);
  const draws=await trollPickpocket(f,0);
  assert.equal(f.player.getInventory().getAmount(f.key),1);
  assert.equal(f.player.getInventory().getAmount(f.otherKey),1);
  assert.equal(f.quest.getStage(f.player),40); assert.equal(draws,1);
});
await t.test('closing the failed guard overhead does not disturb a replacement dialogue',async t=>{
  const f=trollGuardFixture(t,'Twig'), draws=await trollPickpocket(f,0.999999,1);
  assert.equal(f.npc.getCombat().getTarget()===f.player,true,'the failed native interaction starts combat');
  assert.equal(draws,1);
  const manager=f.player.getDialogueManager(), old=manager.getCurrent();
  assert.ok(old instanceof core.ActionDialogue,'the actual failure overhead is awaiting its continuation');
  f.player.closeInterruptibleInterfaces();
  const builder=new core.DialogueChainBuilder(); builder.add(new core.NpcDialogue(0,f.awake,'Replacement dialogue.'));
  manager.startDialogues(builder); const replacement=manager.getCurrent(); assert.ok(replacement);
  assert.equal(replacement===old,false);
  for(let i=0;i<3;i++) core.TaskManager.process();
  assert.equal(manager.getCurrent()===replacement,true,'the old overhead task does not close the replacement');
  assert.equal(f.player.getInventory().getAmount(f.key),0);
  assert.equal(f.quest.getStage(f.player),30);
});
for (const [label,stage,level,owned,full] of [
  ['unstarted quest',0,30,false,false], ['low Thieving',30,29,false,false],
  ['already owned key',30,30,true,false], ['full inventory',30,30,false,true],
]) {
  await t.test(`Twig pickpocket preserves the ${label} gate`,async t=>{
    const f=trollGuardFixture(t,'Twig',level,stage), inventory=f.player.getInventory();
    if (owned) inventory.adds(f.key,1);
    if (full) {
      assert.equal(core.ItemDefinition.forId(core.ItemIdentifiers.BONES).isStackable(),false);
      for (let i=0;i<28;i++) inventory.adds(core.ItemIdentifiers.BONES,1);
    }
    if (full) assert.equal(inventory.isFull(),true);
    const before=inventory.getAmount(f.key),draws=await trollPickpocket(f,0);
    assert.equal(inventory.getAmount(f.key),before); assert.equal(f.npc.getId(),f.id);
    assert.equal(f.npc.getCombat().getTarget()===null,true); assert.equal(draws,0,'denied interactions do not roll');
  });
}
});

// Darkness of Hallowvale: seed the prerequisite checkpoint, then use the
// registered, cache-backed Veliaf route and the actual quest-start prompt.
let hallowvaleIndex = 1800;
function hallowvaleStartFixture(t, { skill = null, boosted = false, missingAid = false } = {}) {
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true,
    send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  const connection = new ClientConnection(channel); connection.player = player;
  const oldCycle = core.World.processCycle, originalSubmit = core.TaskManager.submit;
  const ownedTasks = [], messages = [], operated = [], starts = [];
  let npc, originalSend = player.sendMessage;
  const ownedNpc = () => [...new Set([...core.World.getNpcs(), ...core.World.getAddNPCQueue()])]
    .filter(actor => actor?.getOwner?.() === player);
  const subscriptions = [];
  t.after(() => {
    let error;
    const clean = fn => { try { fn(); } catch (caught) { error ??= caught; } };
    try {
      clean(() => player.closeInterruptibleInterfaces());
      clean(() => { player.getCombat().reset(); player.getCombat().getHitQueue().clear(); });
      clean(() => { for (const task of ownedTasks) if (task.isRunning()) core.Task.prototype.stop.call(task); });
      clean(() => { core.TaskManager.cancelTasks(player); core.TaskManager.cancelTasks(player.getIndex()); });
      clean(() => core.GameConstants.PLAYER_PERSISTENCE.cancelRequestedSave(player));
      clean(() => { for (const actor of ownedNpc()) {
        core.TaskManager.cancelTasks(actor);
        const local = player.getLocalNpcs(), index = local.indexOf(actor); if (index >= 0) local.splice(index, 1);
        PM.removeNpc(actor);
      } });
      clean(() => { for (const [hooks, hook] of subscriptions) { const index = hooks.indexOf(hook); if (index >= 0) hooks.splice(index, 1); } });
    } finally {
      core.TaskManager.submit = originalSubmit;
      player.sendMessage = originalSend;
      clean(() => core.World.unregisterPlayerPosition(player));
      player.setRegistered(false); core.World.processCycle = oldCycle;
    }
    if (error) throw error;
    assert.ok(ownedTasks.every(task => !task.isRunning()), 'owned tasks stopped');
    assert.equal(core.TaskManager.hasActiveTask(player), false);
    assert.equal(core.TaskManager.hasActiveTask(player.getIndex()), false);
    assert.equal(ownedNpc().length, 0, 'no actor-owned NPC remains registered or queued');
    if (npc) {
      assert.equal(npc.isRegistered(), false);
      assert.notEqual(core.World.getNpcs().get(npc.getIndex()), npc);
      assert.ok(!core.World.getAddNPCQueue().includes(npc));
      assert.ok(!player.getLocalNpcs().includes(npc));
      assert.ok([...core.World.npcTileOccupants.values()].every(bucket => !bucket.includes(npc)));
      assert.ok([...core.World.npcRegionOccupants.values()].every(bucket => !bucket.has(npc)));
    }
  });
  core.TaskManager.submit = function(task) {
    if (task.key === player || task.key === player.getIndex() || task.key?.getOwner?.() === player || task.npc?.getOwner?.() === player) ownedTasks.push(task);
    return originalSubmit.call(this, task);
  };
  const skip = "bot-skip-persistence";
  player.setAttribute(skip, true); player.setIndex(hallowvaleIndex++);
  const username = `hallow${player.getIndex()}`;
  player.setUsername(username); player.setLongUsername(core.Misc.stringToLongBigInt(username));
  assert.ok(player.getLongUsername() !== 0n); assert.ok(player.getIndex() < core.World.MAX_PLAYERS);
  player.setRegistered(true);
  player.sendMessage = function(message) { messages.push(String(message)); return originalSend.call(this, message); };
  const skills = player.getSkillManager();
  const requirements = [[core.Skill.CONSTRUCTION, 5], [core.Skill.MINING, 20], [core.Skill.THIEVING, 22],
    [core.Skill.AGILITY, 26], [core.Skill.CRAFTING, 32], [core.Skill.MAGIC, 33], [core.Skill.STRENGTH, 40]];
  for (const [entry, target] of [...requirements, [core.Skill.HITPOINTS, 40]]) {
    const base = entry === skill ? target - 1 : target;
    skills.setExperiences(entry, core.SkillManager.getExperienceForLevel(base), false);
    skills.setMaxLevels(entry, base, false).setCurrentLevel(entry, base, false);
    if (entry === skill && boosted) skills.setCurrentLevel(entry, target, false);
    assert.equal(skills.getMaxLevel(entry), base); assert.equal(skills.getCurrentLevel(entry), entry === skill && boosted ? target : base);
    assert.equal(skills.getExperience(entry), core.SkillManager.getExperienceForLevel(base));
  }
  const quests = require('../plugins/quests/QuestRuntime').getRegisteredQuests();
  const quest = key => { const found = quests.find(entry => entry.key === key); assert.ok(found, key); return found; };
  for (const key of ['the_restless_ghost', 'priest_in_peril', 'nature_spirit', 'in_search_of_the_myreque']) {
    const prerequisite = quest(key); prerequisite.setStage(player, prerequisite.completionValue);
    assert.equal(prerequisite.isComplete(player), true, `${key} checkpoint`);
  }
  const aid = quest('in_aid_of_the_myreque');
  aid.setStage(player, missingAid ? 300 : aid.completionValue);
  assert.equal(aid.isComplete(player), !missingAid);
  const targetQuest = quest('darkness_of_hallowvale'); assert.equal(targetQuest.getStage(player), 0);
  const snapshot = () => requirements.map(([entry]) => ({ skill: entry.getIndex(), base: skills.getMaxLevel(entry),
    current: skills.getCurrentLevel(entry), xp: skills.getExperience(entry) }));
  function observe(name, callback) {
    PM.createApi('HallowvaleStartFixture').onCustomEvent(name, callback);
    const hooks = PM.customEventHooks.get(name); subscriptions.push([hooks, hooks.at(-1)]);
  }
  observe('npc:operated', event => { if (event.player === player) operated.push({ npcId: event.npcId, option: event.option, levels: snapshot() }); });
  observe('npc-dialogue:hook', event => { if (event.player === player && event.hook === 'quest:darkness-of-hallowvale:start')
    starts.push({ npcId: event.npcId, levels: snapshot(), stage: targetQuest.getStage(player) }); });
  // Live's hideout Veliaf: the world multinpc 8277 at its npc-spawns tile, shown as 9489
  // (myq5_veliaf_child); spawned owner-only here so the fixture can clean it up.
  const tile = new core.Location(3494, 9628, 0);
  core.RegionManager.init(); core.RegionManager.loadMapFiles(tile.getX(), tile.getY());
  const candidates = [[1,0],[-1,0],[0,1],[0,-1]];
  const adjacent = candidates.find(([dx,dy]) =>
    core.RegionManager.canMove(tile.getX(), tile.getY(), tile.getX()+dx, tile.getY()+dy, 0, 1, 1, null)
    && core.RegionManager.canMove(tile.getX()+dx, tile.getY()+dy, tile.getX(), tile.getY(), 0, 1, 1, null));
  assert.ok(adjacent, 'the canonical cellar actor has a reachable adjacent tile');
  player.setLocation(new core.Location(tile.getX()+adjacent[0], tile.getY()+adjacent[1], 0));
  player.setNeedsPlacement(false);
  npc = PM.spawnNpc({ id: 8277, x: tile.getX(), y: tile.getY(), z: 0,
    wanderRadius: 0, owner: player, ownerOnly: true }, 'HallowvaleStartFixture');
  assert.ok(npc && npc.isRegistered()); assert.equal(npc.getOwner(), player); npc.setNeedsPlacement(false);
  assert.equal(npc.getCurrentDefinition(player).getName(), 'Veliaf Hurtz');
  assert.ok(npc.getCurrentDefinition(player).getActions().includes('Talk-to'));
  player.getLocalNpcs().push(npc);
  return { player, connection, npc, skills, quest: targetQuest, aid, requirements, messages, operated, starts, snapshot };
}
async function hallowvaleTalk(f) {
  const actions = f.npc.getCurrentDefinition(f.player).getActions(), clickType = actions.indexOf('Talk-to') + 1;
  assert.ok(clickType > 0);
  const before = f.operated.length;
  await f.connection.dispatch([{ type: 'npc_option', index: f.npc.getIndex(), clickType }]);
  for (let i=0; i<4; i++) {
    core.World.processCycle++; f.player.resetUpdating(); core.TaskManager.process(); f.connection.processTurnPackets();
    const movement = f.player.getMovementQueue(); movement.beginCycle(); movement.processEntityPursuit();
    if (movement.hasPendingWork()) movement.process(); core.TaskManager.processWalkTo(f.player.getIndex());
  }
  assert.equal(f.operated.length, before + 1, 'real registered Veliaf operation reached');
  assert.equal(f.operated.at(-1).npcId, f.npc.getContentId(f.player));
  assert.equal(f.operated.at(-1).option, 'talk-to');
}
async function hallowvaleMenu(f) {
  for (let i=0; i<24 && !MultiChatboxPrompt.getPending(f.player) && f.player.getDialogueManager().getCurrent(); i++) await nextLine(f);
  return MultiChatboxPrompt.getPending(f.player);
}
async function hallowvaleStartPrompt(f) {
  const menu = await hallowvaleMenu(f);
  const help = menu?.options.indexOf('Is there something I can do to help out?') ?? -1;
  assert.ok(help >= 0, `eligible Veliaf action offers quest help; messages=${JSON.stringify(f.messages)}`);
  await choose(f, help + 1);
  const start = await hallowvaleMenu(f);
  assert.equal(start?.title, 'Start the Darkness of Hallowvale quest?');
  assert.ok(start.options.includes('Yes.'));
  const owner = MultiChatboxPrompt.pendingPrompts.get(f.player);
  assert.ok(owner, 'the actual native prompt owns a pending callback');
  assert.equal(f.player.getPacketSender().isChatboxInterface(219), true);
  return { start, owner };
}
async function hallowvaleAccept(f, observed) {
  assert.equal(MultiChatboxPrompt.pendingPrompts.get(f.player), observed.owner, 'the same native prompt still owns the choice');
  assert.deepEqual(MultiChatboxPrompt.getPending(f.player), observed.start);
  assert.equal(f.player.getPacketSender().isChatboxInterface(219), true);
  await choose(f, observed.start.options.indexOf('Yes.') + 1);
}
const hallowvaleText = f => String(f.player.getDialogueManager().getCurrent()?.getText?.() ?? '').replace(/<br>/g, ' ');
/** Continues (real dialogue_continue packets) until Veliaf's "Once you're in..." shows; false if the chat ends first. */
async function hallowvaleOnceYoureIn(f) {
  for (let i = 0; i < 12; i++) {
    if (/^Once you're in/.test(hallowvaleText(f))) return true;
    if (!f.player.getDialogueManager().getCurrent() || MultiChatboxPrompt.getPending(f.player)) return false;
    await nextLine(f);
  }
  return false;
}
/** Yes is only the requirement check (Boat unit); live sets 10 on the continue of "Once you're in..." (capture t334). */
async function hallowvaleStartOnContinue(f) {
  assert.equal(await hallowvaleOnceYoureIn(f), true, 'Veliaf reaches "Once you\'re in..."');
  assert.equal(f.quest.getStage(f.player), 0, 'not yet while the line shows');
  await nextLine(f);
  assert.equal(f.quest.getStage(f.player), 10, 'the continue of "Once you\'re in..." starts the quest');
}
/** Short of a requirement: Yes gives the requirement line, the chat ends, and the stage stays 0. */
async function hallowvaleRefusedAtYes(f, line) {
  const start = await hallowvaleStartPrompt(f);
  await hallowvaleAccept(f, start);
  assert.ok(f.messages.some(message => message.includes(line)), `"${line}" in ${JSON.stringify(f.messages)}`);
  assert.equal(f.starts.at(-1)?.stage, 0, 'the start hook fired on Yes');
  assert.equal(MultiChatboxPrompt.getPending(f.player), null);
  assert.equal(await hallowvaleOnceYoureIn(f), false, 'no "Once you\'re in..." after a refusal');
  assert.equal(f.quest.getStage(f.player), 0);
}
// The requirement checks run on "Yes." (the Boat unit's start hook); the stage becomes 10 on the
// continue of Veliaf's "Once you're in..." (live capture t334), not on "Yes.".
test('Darkness of Hallowvale applies boostable start skills at both registered checks', async t => {
  const targets = [[core.Skill.CONSTRUCTION, 5, 'Construction'], [core.Skill.THIEVING, 22, 'Thieving'], [core.Skill.AGILITY, 26, 'Agility'], [core.Skill.MAGIC, 33, 'Magic']];
  for (const [skill, level, label] of targets) {
    await t.test(`${label} temporary level can start the quest`, async t => {
      const f = hallowvaleStartFixture(t, { skill, boosted: true });
      await hallowvaleTalk(f);
      const observed = f.operated.at(-1).levels.find(row => row.skill === skill.getIndex());
      assert.equal(observed.base, level - 1); assert.equal(observed.current, level);
      const start = await hallowvaleStartPrompt(f);
      assert.equal(f.quest.getStage(f.player), 0);
      await hallowvaleAccept(f, start);
      const atStart = f.starts.at(-1); assert.ok(atStart, 'the start hook fired on Yes');
      assert.equal(atStart.stage, 0, 'Yes itself changes nothing (t326)');
      assert.equal(atStart.levels.find(row => row.skill === skill.getIndex()).current, level, 'checked at the boosted level');
      await hallowvaleStartOnContinue(f);
      assert.ok(!f.messages.some(message => message.includes(`You need ${level} ${label}`)));
    });
    await t.test(`${label} below requirement without boost is refused`, async t => {
      const f = hallowvaleStartFixture(t, { skill }); await hallowvaleTalk(f);
      await hallowvaleRefusedAtYes(f, `You need ${level} ${label}`);
    });
  }
  await t.test('base requirements normally reach the same native start', async t => {
    const f = hallowvaleStartFixture(t); await hallowvaleTalk(f);
    const start = await hallowvaleStartPrompt(f); await hallowvaleAccept(f, start);
    assert.equal(f.starts.length, 1);
    await hallowvaleStartOnContinue(f);
  });
  for (const [skill, level, label] of [[core.Skill.MINING, 20, 'Mining'], [core.Skill.CRAFTING, 32, 'Crafting'], [core.Skill.STRENGTH, 40, 'Strength']]) {
    await t.test(`boosted ${label} does not replace its required base level`, async t => {
      const f = hallowvaleStartFixture(t, { skill, boosted: true }); await hallowvaleTalk(f);
      const row = f.operated.at(-1).levels.find(entry => entry.skill === skill.getIndex());
      assert.equal(row.base, level - 1); assert.equal(row.current, level);
      await hallowvaleRefusedAtYes(f, `You need ${level} ${label}`);
    });
  }
  await t.test('incomplete In Aid does not start Darkness', async t => {
    const f = hallowvaleStartFixture(t, { missingAid: true }); await hallowvaleTalk(f);
    assert.equal(f.aid.isComplete(f.player), false); assert.equal(f.quest.getStage(f.player), 0);
    assert.equal(f.starts.length, 0);
    assert.notEqual(MultiChatboxPrompt.getPending(f.player)?.title, 'Start the Darkness of Hallowvale quest?');
    assert.equal(await hallowvaleOnceYoureIn(f), false);
    assert.equal(f.quest.getStage(f.player), 0);
  });
  await t.test('the Yes choice rechecks a temporary boost that expired after Talk-to', async t => {
    const f = hallowvaleStartFixture(t, { skill: core.Skill.AGILITY, boosted: true });
    await hallowvaleTalk(f); const start = await hallowvaleStartPrompt(f);
    f.skills.setCurrentLevel(core.Skill.AGILITY, 25, false);
    await hallowvaleAccept(f, start);
    const observed = f.starts.at(-1); assert.ok(observed); assert.equal(observed.stage, 0);
    assert.equal(observed.levels.find(row => row.skill === core.Skill.AGILITY.getIndex()).current, 25);
    assert.ok(f.messages.some(message => message.includes('You need 26 Agility')));
    assert.equal(await hallowvaleOnceYoureIn(f), false);
    assert.equal(f.quest.getStage(f.player), 0);
  });
});

const AGE_QUESTION = "Can you tell me how long I've been here?";
const AGE_INTRO = "Ahh, I see all the newcomers arriving in Lumbridge, fresh-faced and eager for adventure. I remember you...";
const AGE_TASK = 'learn-your-age-from-hans-in-lumbridge';
const PLAY_TIME = 'account-summary:play-time';
function hansFixture(t) {
  const f = fixture(t);
  f.player.setLocation(new core.Location(3221, 3219));
  core.RegionManager.loadMapFiles(3221, 3219);
  f.npc = core.NPC.create(core.NpcIdentifiers.HANS, new core.Location(3222, 3219));
  core.World.getNpcs().add(f.npc);
  f.npc.setRegistered(true);
  t.after(() => { f.npc.setRegistered(false); core.World.getNpcs().remove(f.npc); });
  f.current = () => f.player.getDialogueManager().getCurrent();
  f.text = () => f.current()?.getText()?.replace(/\s+/g, ' ');
  f.done = () => f.player.getAttribute('achievement-diaries:tasks')?.lumbridge ?? [];
  // `hans:age-told`: a league's "Talk to Hans and have him tell you how old you are" listens for it.
  f.told = 0;
  const emit = PM.emitCustomEvent.bind(PM);
  t.mock.method(PM, 'emitCustomEvent', (name, event) => { if (name === 'hans:age-told' && event.player === f.player) f.told++; return emit(name, event); });
  return f;
}
async function hansOp(f, action) {
  const actions = f.npc.getCurrentDefinition(f.player).getActions();
  const clickType = actions.indexOf(action) + 1;
  assert.ok(clickType > 0, `cache Hans action ${action}`);
  await f.connection.dispatch([{ type: 'npc_option', index: f.npc.getIndex(), clickType }]);
  f.connection.processTurnPackets();
}
async function nextLine(f) {
  const group = f.player.getPacketSender().getChatboxGroupId();
  await f.connection.dispatch([{ type: 'dialogue_continue', widgetId: (group << 16) | 5, childIndex: -1 }]);
  f.connection.processTurnPackets();
}

test('What Lies Below excavates and enters the actual cached statue through native object clicks', async t => {
  const f = fixture(t), { player } = f;
  core.RegionManager.init();
  const tile = new core.Location(3283, 3468);
  const parentId = core.CacheDefinitions.getLocId('surok_statuebase');
  const statueId = core.CacheDefinitions.getLocId('surok_statuebase1');
  const parent = core.MapObjects.get(parentId, tile, null);
  assert.ok(parent, 'the cache provides one multiloc statue at the real southwest tile');
  assert.equal(core.MapObjects.getPrivateArea(player, statueId, tile), parent,
    'the visible statue resolves to the original multiloc');
  const quest = require('../plugins/quests/QuestRuntime').getRegisteredQuests().find(entry => entry.key === 'what_lies_below');
  player.setLocation(new core.Location(3282, 3468));
  const clickStatue = async (id = statueId) => {
    await f.connection.dispatch([{ type: 'object_option', id, x: tile.getX(), y: tile.getY(), clickType: 1 }]);
    f.connection.processTurnPackets();
    for (let tick = 0; tick < 4; tick++) {
      core.TaskManager.processWalkTo(player.getIndex());
      player.getMovementQueue().process();
      core.TaskManager.process();
    }
  };
  await clickStatue();
  assert.ok(player.getDialogueManager().getCurrent(), 'the native parent reaches Anna\'s existing refusal');
  assert.notEqual(player.getAttribute('what-lies-below:tunnel'), 1);
  player.closeInterruptibleInterfaces();
  quest.setStage(player, 50);
  player.getInventory().add(new core.Item(core.ItemIdentifiers.BRONZE_PICKAXE));
  await clickStatue();
  // The dig takes 17 ticks (capture 105917) before the tunnel opens and Anna speaks.
  for (let tick = 0; tick < 20; tick++) core.TaskManager.process();
  for (let line = 0; line < 20 && player.getDialogueManager().getCurrent(); line++) await nextLine(f);
  assert.equal(player.getAttribute('what-lies-below:tunnel'), 1, 'the excavation opens the tunnel');
  assert.equal(quest.getStage(player), 50, 'the optional shortcut does not advance the main quest');
  player.closeInterruptibleInterfaces();
  await clickStatue(core.CacheDefinitions.getLocId('surok_statuebase2'));
  assert.ok(player.getLocation().equals(new core.Location(3179, 5191)), 'the opened statue (Enter) leads into the tunnel');
});
let nextFighter = 0;
/** A player in the world, in What Lies Below's King Roald fight, ticked by the real World.process(). */
function kingFight(t, { prepare } = {}) {
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true,
    send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel);
  const player = new Player(session);
  session.setPlayer(player);
  const connection = new ClientConnection(channel);
  connection.player = player;
  const username = `wlbfight${++nextFighter}`;
  player.setUsername(username);
  player.setLongUsername(core.Misc.stringToLongBigInt(username));
  player.setAttribute("bot-skip-persistence", true);
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(3210, 3495);
  player.setLocation(new core.Location(3210, 3495));
  t.mock.method(player, 'onAdd', () => {});
  core.World.getPlayers().add(player);
  for (const skill of core.Skill.values()) player.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevels(skill, 99, false);
  player.setAutoRetaliate(false);
  player.setHitpoints(99);
  const messages = [];
  const sendMessage = player.sendMessage.bind(player);
  t.mock.method(player, 'sendMessage', message => { messages.push(message); return sendMessage(message); });
  const tick = (count = 1) => { for (let i = 0; i < count; i++) core.World.process(); };
  const logout = () => {
    player.requestLogout();
    // A player just hit stays in the world until the combat hold runs out.
    for (let i = 0; i <= Player.LOGOUT_HOLD_TICKS && player.isRegistered(); i++) {
      player.setHitpoints(99);
      tick();
    }
    assert.equal(player.isRegistered(), false, 'the logout completed');
  };
  t.after(() => { if (player.isRegistered()) logout(); core.TaskManager.cancelTasks(player); });

  const quest = require('../plugins/quests/QuestRuntime').getRegisteredQuests().find(entry => entry.key === 'what_lies_below');
  prepare?.(player);
  quest.setStage(player, 110);
  player.getInventory().add(new core.Item(core.ItemIdentifiers.BEACON_RING));
  // Surok's last line before the fight starts it.
  const text = "I am a Dagon'hai! I run from nothing.";
  const line = { player, npcId: core.NpcIdentifiers.SUROK_MAGIS_2, text, step: { speaker: 'Surok Magis', text } };
  PM.emitCustomEvent('npc-dialogue:line', line);
  line.before();
  line.after();
  tick(5);
  const start = player.getLocation().clone(); // inside the copied library, at (3210,3495)
  tick(20);
  const king = [...core.World.getNpcs()].find(npc => npc?.__questSceneOwner === player
    && npc.getId() === core.NpcIdentifiers.KING_ROALD_2);
  assert.ok(king, 'the King is in the fight');
  assert.equal(quest.getStage(player), 120);

  const f = { player, connection, quest, king, start, messages, tick, logout };
  f.hit = damage => {
    core.CombatFactory.addPendingHit(new PendingHit(player, king, core.CombatFactory.MELEE_COMBAT,
      { delay: 1, damage, rollAccuracy: false }));
    tick(3);
  };
  f.operateRing = async () => {
    await connection.dispatch([{ type: 'inventory_action', widgetId: 149 << 16, option: 'Operate',
      itemId: core.ItemIdentifiers.BEACON_RING,
      slot: player.getInventory().getSlotForItemId(core.ItemIdentifiers.BEACON_RING) }]);
    connection.processTurnPackets();
  };
  /** Continues each chatbox line as it shows until `done`, one world tick at a time. */
  f.playUntil = async (done, ticks = 150) => {
    for (let i = 0; i < ticks && !done(); i++) {
      if (player.getDialogueManager().getCurrent()?.getText?.()) await nextLine(f);
      if (!done()) tick();
    }
    assert.ok(done(), 'the scene got there');
  };
  f.summonHints = () => messages.filter(message => message === 'Now would be a good time to summon Zaff!').length;
  f.at = () => [player.getLocation().getX(), player.getLocation().getY()];
  return f;
}

test('What Lies Below: at 5 hitpoints there is no hint and the ring is too soon', async t => {
  const f = kingFight(t), { player, quest, king } = f;
  king.setHitpoints(8);
  f.hit(3);
  assert.equal(king.getHitpoints(), 5);
  assert.equal(f.summonHints(), 0);
  await f.operateRing();
  await f.playUntil(() => !(player.getArea() instanceof core.TemplatedInstanceArea));
  assert.equal(quest.getStage(player), 110, 'back to the arrest');
  assert.equal(player.getAttribute('what-lies-below:failed'), 1);
  assert.deepEqual(f.at(), [3204, 3434], "outside Zaff's shop");
  assert.equal(king.isRegistered(), false, 'the King went with the copy');
  const variant = PM.emitNpcDialogueVariant({ player, npcId: core.NpcIdentifiers.ZAFF });
  assert.match(JSON.stringify(variant), /operates-the-ring-too-soon/, 'Zaff speaks of the failed attempt');
});

test('What Lies Below: at 4 hitpoints the hint shows once and the ring seals Surok, kept through a logout', async t => {
  const f = kingFight(t), { player, quest, king } = f;
  king.setHitpoints(7);
  f.hit(3);
  assert.equal(king.getHitpoints(), 4);
  assert.equal(f.summonHints(), 1);
  await f.operateRing();
  // Zaff's last line starts the way out; the logout comes during that fade.
  const farewell = () => /^Thank you for your help/.test(player.getDialogueManager().getCurrent()?.getText?.() ?? '');
  await f.playUntil(farewell);
  assert.equal(quest.getStage(player), 140);
  await nextLine(f);
  f.tick();
  assert.ok(player.getArea() instanceof core.TemplatedInstanceArea, 'still inside the copy');
  f.logout();
  assert.equal(quest.getStage(player), 140, 'the seal survives');
  assert.deepEqual(f.at(), [3210, 3496], 'saved at the library exit');
});

test('What Lies Below: the King cannot die', t => {
  const f = kingFight(t), { king } = f;
  f.hit(200);
  assert.equal(king.getHitpoints(), 1);
  assert.equal(king.isRegistered(), true);
  assert.notEqual(king.isDying, true, 'no death task was started');
  f.hit(200);
  assert.equal(king.getHitpoints(), 1);
  assert.equal(f.summonHints(), 1, 'one hint for the whole fight');
});

test('What Lies Below: a logout mid-fight goes back to the arrest', t => {
  const f = kingFight(t);
  f.logout();
  assert.equal(f.quest.getStage(f.player), 110);
  assert.deepEqual(f.at(), [3210, 3496]);
  assert.equal(f.king.isRegistered(), false);
});

test('What Lies Below: a death mid-fight goes back to the arrest', t => {
  const f = kingFight(t), { player, quest, king } = f;
  const { PlayerDeathTask } = require('../dist/game/task/impl/PlayerDeath');
  player.setHitpoints(0);
  core.TaskManager.submit(new PlayerDeathTask(player));
  f.tick(15);
  assert.equal(quest.getStage(player), 110);
  assert.ok(!(player.getArea() instanceof core.TemplatedInstanceArea));
  assert.equal(king.isRegistered(), false);
});

test("What Lies Below: the fight's door leads out and goes back to the arrest", async t => {
  const f = kingFight(t), { player, quest, connection, start } = f;
  await connection.dispatch([{ type: 'object_option', id: core.CacheDefinitions.getLocId('surok_newdoor'),
    x: start.getX(), y: start.getY() - 5, clickType: 1 }]);
  connection.processTurnPackets();
  f.tick(12);
  assert.equal(quest.getStage(player), 110);
  assert.deepEqual(f.at(), [3222, 3380], 'south of Varrock');
});

test("What Lies Below: the King only shouts about quests the player has done", t => {
  const quests = require('../plugins/quests/QuestRuntime').getRegisteredQuests();
  const complete = (player, ...keys) => {
    for (const key of keys) {
      const done = quests.find(entry => entry.key === key);
      done.setStage(player, done.completionValue);
    }
  };
  // The highest roll picks the last line the player is allowed to hear.
  const lastShout = keys => {
    const f = kingFight(t, { prepare: player => complete(player, ...keys) });
    const said = [];
    t.mock.method(f.king, 'forceChat', text => said.push(text));
    const random = t.mock.method(Math, 'random', () => 0.999);
    f.tick(30);
    const heard = said.at(-1);
    random.mock.restore();
    f.logout();
    return heard;
  };
  assert.equal(lastShout([]), 'Take that, knave!');
  assert.equal(lastShout(['shield_of_arrav']), "Your gang isn't here now!");
  assert.equal(lastShout(['garden_of_tranquillity']), 'I hate gardens!');
  assert.equal(lastShout(['darkness_of_hallowvale']), "You're with the Vampyres!");
});

function journalLifecycle(kind, player) {
  const hook = PM[`${kind}Hooks`].find(hook => hook.pluginName === 'SideJournalDefaults');
  assert.ok(hook, `real journal ${kind} lifecycle`);
  hook.handler({ player, username: player.getUsername() });
}

test('Hans native Age reads actual online time and account age, credits only the final line and remains idempotent', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 10, 2) });
  const f = hansFixture(t), { player } = f;
  player.setCreationDate(Date.now() - 30 * 86400_000);
  player.setAttribute(PLAY_TIME, (26 * 60 + 3) * 60000 + 59_999);
  journalLifecycle('login', player);
  t.after(() => journalLifecycle('logout', player));
  t.mock.timers.tick(5 * 60000);

  await hansOp(f, 'Age');
  assert.equal(f.text(), AGE_INTRO, 'actual NPC option starts the canonical shortcut');
  assert.deepEqual(f.done(), [], 'constructing the final line does not award it early');
  player.closeInterruptibleInterfaces();
  assert.deepEqual(f.done(), [], 'aborting the introduction earns nothing');

  await hansOp(f, 'Age');
  await nextLine(f);
  assert.equal(f.text(), "You've spent 1 days, 2 hours, 8 minutes in the world since you arrived 30 days ago.");
  assert.deepEqual(f.done(), [AGE_TASK]);
  assert.equal(f.told, 1, 'the Age option reaching the age line tells it once');
  await nextLine(f);
  await hansOp(f, 'Age');
  await nextLine(f);
  assert.deepEqual(f.done(), [AGE_TASK], 'repeated Age requests do not duplicate diary progress');

  journalLifecycle('logout', player);
  player.closeInterruptibleInterfaces();
  t.mock.timers.tick(86400_000);
  await hansOp(f, 'Age');
  await nextLine(f);
  assert.equal(f.text(), "You've spent 1 days, 2 hours, 8 minutes in the world since you arrived 31 days ago.", 'offline time ages the account without adding played time');
});

test('Hans normal Talk-to native choice uses the same filled source line and does not credit unrelated answers', async t => {
  const f = hansFixture(t);
  f.player.setCreationDate(Date.now() - 2 * 86400_000);
  await hansOp(f, 'Talk-to');
  assert.equal(f.text(), 'Hello. What are you doing here?');
  await nextLine(f);
  assert.equal(MultiChatboxPrompt.getPending(f.player).options[3], AGE_QUESTION);
  await choose(f, 1);
  assert.equal(f.text(), "I'm looking for whoever is in charge of this place.");
  assert.deepEqual(f.done(), []);
  assert.equal(f.told, 0, 'the greeting and an unrelated answer tell no age');
  f.player.closeInterruptibleInterfaces();

  await hansOp(f, 'Talk-to');
  await nextLine(f);
  await choose(f, 4);
  assert.equal(f.text(), AGE_QUESTION);
  await nextLine(f);
  assert.equal(f.text(), AGE_INTRO);
  assert.deepEqual(f.done(), []);
  assert.equal(f.told, 0, 'the question and the introduction are not the age');
  await nextLine(f);
  assert.equal(f.text(), "You've spent 0 days, 0 hours, 0 minutes in the world since you arrived 2 days ago.");
  assert.deepEqual(f.done(), [AGE_TASK]);
  assert.equal(f.told, 1, 'Talk-to telling the age tells it once');
});

test('Hans can tell an age outside Lumbridge or in an instance without awarding the location-specific task', async t => {
  for (const privateArea of [null, new core.PrivateArea()]) {
    const f = hansFixture(t);
    if (privateArea) {
      f.player.setArea(privateArea);
      f.npc.setArea(privateArea);
    } else {
      f.player.setLocation(new core.Location(3221, 3399));
      f.npc.setLocation(new core.Location(3222, 3399));
      core.RegionManager.loadMapFiles(3221, 3399);
    }
    await hansOp(f, 'Age');
    await nextLine(f);
    assert.match(f.text() ?? '', /^You've spent 0 days, 0 hours, 0 minutes /);
    assert.deepEqual(f.done(), []);
    assert.equal(f.told, 1, 'the league task does not depend on the Lumbridge diary region');
  }
});

function hairdresserFixture(t) {
  const f = fixture(t);
  f.player.setLocation(new core.Location(2945, 3379));
  core.RegionManager.loadMapFiles(2946, 3379);
  f.npc = PM.spawnNpc({ id: core.NpcIdentifiers.HAIRDRESSER, x: 2946, y: 3379, z: 0 });
  f.messages = [];
  const sendMessage = f.player.sendMessage.bind(f.player);
  t.mock.method(f.player, 'sendMessage', text => { f.messages.push(text); sendMessage(text); });
  t.after(() => { PM.removeNpc(f.npc); core.TaskManager.cancelTasks(f.player); });
  return f;
}
async function hairdresserOp(f, option) {
  const clickType = f.npc.getCurrentDefinition(f.player).getActions().indexOf(option) + 1;
  assert.ok(clickType > 0, `native Hairdresser action ${option}`);
  await f.connection.dispatch([{ type: 'npc_option', index: f.npc.getIndex(), clickType }]);
  f.connection.processTurnPackets();
}
async function makeoverClick(f, component, slot = 0) {
  const widgetId = core.CacheDefinitions.getComponentId(`makeover:${component}`);
  await f.connection.dispatch([{ type: 'widget_action', widgetId, groupId: widgetId >>> 16, childId: widgetId & 65535, buttonNum: 1, slot }]);
  f.connection.processTurnPackets();
}

test('bare-headed native Haircut and Shave open the cache makeover categories', async t => {
  for (const [option, type] of [['Haircut', 0], ['Shave', 1]]) {
    const f = hairdresserFixture(t);
    assert.equal(f.player.getEquipment().getItems()[core.Equipment.HEAD_SLOT].getId(), -1);
    await hairdresserOp(f, option);
    assert.equal(f.player.getInterfaceId(), core.CacheDefinitions.getInterfaceId('makeover'));
    assert.equal(f.player.getPacketSender().getVarbit(core.CacheDefinitions.getVarbitId('makeover_interface_type')), type);
    assert.ok(!f.messages.some(text => /take off your hat/.test(text)));
  }
});

test('the Hairdresser native Talk-to choices use real empty-head conditions and keep the opened makeover', async t => {
  for (const [option, type] of [['haircut', 0], ['shave', 1]]) {
    const f = hairdresserFixture(t);
    await hairdresserOp(f, 'Talk-to');
    await nextLine(f);
    const pending = MultiChatboxPrompt.getPending(f.player);
    await choose(f, pending.options.indexOf(`I'd like a ${option} please.`) + 1);
    for (let n = 0; n < 5 && f.player.getDialogueManager().getCurrent(); n++) await nextLine(f);
    assert.ok(!f.messages.some(text => /take off your hat/.test(text)), 'an empty head cannot take the worn-hat branch');
    assert.equal(f.player.getInterfaceId(), core.CacheDefinitions.getInterfaceId('makeover'), 'the old transcript cannot close the new modal');
    assert.equal(f.player.getPacketSender().getVarbit(core.CacheDefinitions.getVarbitId('makeover_interface_type')), type);
  }
});

test('a real worn helmet still blocks both native Hairdresser shortcuts', async t => {
  for (const option of ['Haircut', 'Shave']) {
    const f = hairdresserFixture(t);
    f.player.getEquipment().set(core.Equipment.HEAD_SLOT, new core.Item(core.ItemIdentifiers.BRONZE_MED_HELM, 1));
    await hairdresserOp(f, option);
    assert.notEqual(f.player.getInterfaceId(), core.CacheDefinitions.getInterfaceId('makeover'));
    assert.match(f.player.getDialogueManager().getCurrent()?.getText() ?? '', /take off your hat/);
    assert.equal(f.player.getDialogueManager().getCurrent()?.getItemId?.(), core.ItemIdentifiers.BRONZE_MED_HELM);
    await hairdresserOp(f, 'Talk-to');
    await nextLine(f);
    const choices = MultiChatboxPrompt.getPending(f.player).options;
    await choose(f, choices.indexOf(`I'd like a ${option === 'Haircut' ? 'haircut' : 'shave'} please.`) + 1);
    for (let n = 0; n < 5 && f.player.getDialogueManager().getCurrent(); n++) await nextLine(f);
    assert.notEqual(f.player.getInterfaceId(), core.CacheDefinitions.getInterfaceId('makeover'));
    assert.ok(f.messages.some(text => /take off your hat/.test(text)), 'the real worn-hat dialogue branch still refuses');
    f.player.getEquipment().set(core.Equipment.HEAD_SLOT, new core.Item(-1, 0));
    await hairdresserOp(f, option);
    assert.equal(f.player.getInterfaceId(), core.CacheDefinitions.getInterfaceId('makeover'), 'removing the helmet allows the service');
  }
});

// Emma (Varrock salon, rec 3220) and Sonalo (Cam Torum, rec 1098) share the Hairdresser's service.
const SALON_HAIRDRESSERS = [
  ['Emma', () => core.NpcIdentifiers.EMMA, 3256, 3462, 0],
  ['Sonalo', () => core.NpcIdentifiers.SONALO, 1454, 9554, 1],
];
function salonFixture(t, id, x, y, z) {
  const f = fixture(t);
  f.player.setLocation(new core.Location(x - 1, y, z));
  core.RegionManager.loadMapFiles(x, y);
  f.npc = PM.spawnNpc({ id, x, y, z });
  f.messages = [];
  const sendMessage = f.player.sendMessage.bind(f.player);
  t.mock.method(f.player, 'sendMessage', text => { f.messages.push(text); sendMessage(text); });
  t.after(() => { PM.removeNpc(f.npc); core.TaskManager.cancelTasks(f.player); });
  return f;
}

test('Emma, her sister Suzie and Sonalo spawn where rec 3220 and rec 1098 add them', () => {
  const spawns = require('../data/definitions/npc-spawns.json');
  const salon = spawns.filter(({ x, y, level }) => level === 0 && x >= 3253 && x <= 3262 && y >= 3459 && y <= 3465);
  assert.deepEqual(salon.map(({ id, x, y }) => `${id}@${x},${y}`).sort(), ['12116@3256,3462', '12117@3261,3462']);
  const barber = spawns.filter(({ id }) => id === 13042);
  assert.deepEqual(barber.map(({ x, y, level }) => `${x},${y},${level}`), ['1454,9554,1'], 'not the walled-off Wiki tile 1455,9556');
});

for (const [name, id, x, y, z] of SALON_HAIRDRESSERS) {
  test(`${name}'s Haircut and Shave open the makeover hair categories, and a worn hat refuses`, async t => {
    for (const [option, type] of [['Haircut', 0], ['Shave', 1]]) {
      const f = salonFixture(t, id(), x, y, z);
      await hairdresserOp(f, option);
      assert.equal(f.player.getInterfaceId(), core.CacheDefinitions.getInterfaceId('makeover'), `${name} ${option}`);
      assert.equal(f.player.getPacketSender().getVarbit(core.CacheDefinitions.getVarbitId('makeover_interface_type')), type);
      f.player.getPacketSender().sendInterfaceRemoval();
      f.player.getEquipment().set(core.Equipment.HEAD_SLOT, new core.Item(core.ItemIdentifiers.BRONZE_MED_HELM, 1));
      await hairdresserOp(f, option);
      assert.notEqual(f.player.getInterfaceId(), core.CacheDefinitions.getInterfaceId('makeover'));
      assert.match(f.player.getDialogueManager().getCurrent()?.getText() ?? '', /take off your hat/);
      assert.equal(f.player.getDialogueManager().getCurrent()?.getItemId?.(), core.ItemIdentifiers.BRONZE_MED_HELM);
    }
  });

  test(`${name}'s Talk-to haircut and shave choices open the matching makeover category`, async t => {
    for (const [option, type] of [['haircut', 0], ['shave', 1]]) {
      const f = salonFixture(t, id(), x, y, z);
      await hairdresserOp(f, 'Talk-to');
      await nextLine(f);
      const pending = MultiChatboxPrompt.getPending(f.player);
      await choose(f, pending.options.indexOf(`I'd like a ${option} please.`) + 1);
      for (let n = 0; n < 5 && f.player.getDialogueManager().getCurrent(); n++) await nextLine(f);
      assert.ok(!f.messages.some(text => /take off your hat/.test(text)), 'an empty head cannot take the worn-hat branch');
      assert.equal(f.player.getInterfaceId(), core.CacheDefinitions.getInterfaceId('makeover'), `${name} ${option} choice`);
      assert.equal(f.player.getPacketSender().getVarbit(core.CacheDefinitions.getVarbitId('makeover_interface_type')), type);
    }
  });
}

for (const farming of [1, 2]) {
  test(`Fairytale I reaches its native start prompt without looping at Farming ${farming}`, async t => {
    const f = fixture(t);
    const quests = require('../plugins/quests/QuestRuntime').getRegisteredQuests();
    const quest = quests.find(entry => entry.key === 'fairytale_i_growing_pains');
    f.player.getSkillManager().setMaxLevels(core.Skill.FARMING, farming);
    const npcId = core.NpcIdentifiers.MARTIN_THE_MASTER_GARDENER;
    const npc = core.NPC.create(npcId, new core.Location(3078, 3258));
    const talk = () => PM.emitNpcInteraction({ player: f.player, npc, npcId,
      action: 'Talk-to', clickType: 1, handled: false });
    const select = async text => {
      const pending = MultiChatboxPrompt.getPending(f.player);
      assert.ok(pending?.options.includes(text), `expected option ${text}, got ${JSON.stringify(pending)}`);
      await choose(f, pending.options.indexOf(text) + 1);
    };
    const untilMenu = async () => {
      for (let n = 0; n < 30 && !MultiChatboxPrompt.getPending(f.player); n++) {
        assert.ok(f.player.getDialogueManager().getCurrent(), 'the source conversation remains reachable');
        await nextLine(f);
      }
      assert.ok(MultiChatboxPrompt.getPending(f.player), 'dialogue reaches its next menu');
    };
    const reachStart = async () => {
      assert.equal(talk(), true);
      await select('Ask about the quest.');
      await untilMenu();
      await select('Anything I can help with?');
      await untilMenu();
      // A trained farmer answers Martin's "have you noticed" menu first (FairyTale1 ticks 157-164).
      if (farming > 1) {
        await select("Now that I think about it, you're right!");
        await untilMenu();
      }
      assert.equal(MultiChatboxPrompt.getPending(f.player).title, 'Start the Fairytale I - Growing Pains quest?');
    };
    for (const key of ['lost_city', 'nature_spirit']) {
      await reachStart();
      const refusalFrom = f.packets.length;
      await select('Yes.');
      assert.equal(quest.getStage(f.player), 0, 'both prerequisite quests are required');
      assert.equal(Number(f.player.getAttribute('quest.points')) || 0, 0);
      assert.equal(f.player.getDialogueManager().getCurrent(), undefined,
        'a rejected start must not play the successful gardener assignment');
      assert.equal(f.player.getPacketSender().getChatboxGroupId(), -1, 'the refusal is visible in the uncovered chatbox');
      f.player.getSession().flushPackets();
      const refusal = Buffer.concat(f.packets.slice(refusalFrom));
      assert.ok(refusal.includes(Buffer.from('You must complete Nature Spirit to start this quest.')),
        'the actual chat packet names the missing prerequisite');
      assert.equal(refusal.includes(Buffer.from('You must complete Lost City to start this quest.')), key === 'lost_city',
        'only missing prerequisites are reported');
      const oldPackets = f.packets.length;
      await choose(f, 1);
      assert.equal(quest.getStage(f.player), 0, 'a stale Yes cannot start the quest');
      assert.equal(f.packets.length, oldPackets, 'the rejected prompt is no longer resumable');
      f.player.closeInterruptibleInterfaces();
      const prerequisite = quests.find(entry => entry.key === key);
      prerequisite.setStage(f.player, prerequisite.completionValue);
    }
    await reachStart();
    assert.equal(quest.getStage(f.player), 0, 'hearing the offer cannot start the quest');
    f.player.closeInterruptibleInterfaces();
    assert.equal(quest.getStage(f.player), 0, 'closing the offer cannot start the quest');
    await reachStart();
    await select('No.');
    f.player.closeInterruptibleInterfaces();
    assert.equal(quest.getStage(f.player), 0, 'refusing preserves the unstarted state');
    await reachStart();
    await select('Yes.');
    // The stage follows as Martin's answer shows (FairyTale1 tick 171), not on the choice.
    assert.equal(quest.getStage(f.player), 0);
    for (let n = 0; n < 10 && quest.getStage(f.player) === 0; n++) await nextLine(f);
    assert.equal(quest.getStage(f.player), quest.startedValue);
    assert.match(f.player.getDialogueManager().getCurrent()?.getText() ?? '', /^If I were you I would start by speaking/);
    f.player.closeInterruptibleInterfaces();
    assert.equal(talk(), true);
    const followup = 'Have you spoken to any other members of the Gardening Group yet?';
    assert.equal(f.player.getDialogueManager().getCurrent()?.getText().replace(/\s+/g, ' '), followup,
      'started characters keep their follow-up conversation');
    const restored = fixture(t);
    const { PlayerSave } = require('../dist/game/entity/impl/player/persistence/PlayerSave');
    PlayerSave.fromPlayer(f.player).applyToPlayer(restored.player);
    assert.equal(quest.getStage(restored.player), quest.startedValue, 'the start stage survives save/load');
    PM.emitNpcInteraction({ player: restored.player, npc, npcId, action: 'Talk-to', clickType: 1, handled: false });
    assert.equal(restored.player.getDialogueManager().getCurrent()?.getText().replace(/\s+/g, ' '), followup,
      'relogging retains the follow-up conversation');
  });
}

async function nativeDig(f, itemId = core.ItemIdentifiers.SPADE, slot = f.player.getInventory().getSlotForItemId(itemId)) {
  await f.connection.dispatch([{ type: 'inventory_action', widgetId: core.CacheDefinitions.getComponentId('inventory:items'),
    itemId, slot, option: 'Dig', optionIndex: 1 }]);
  f.connection.processTurnPackets();
}
function advanceDig(f, ticks = 4) {
  for (let n = 0; n < ticks; n++) {
    core.TaskManager.processWalkTo(f.player.getIndex());
    f.player.getMovementQueue().process();
    core.TaskManager.process();
  }
}
const HUMAN_DIG_LONG = () => core.CacheDefinitions.getSeqId('human_dig_long');

test('Fairytale I Draynor skull is reachable through the native Spade Dig action', async t => {
  const f = fixture(t), { player } = f, messages = [], sounds = [], typedMessages = [];
  player.sendMessage = message => messages.push(message);
  const sender = player.getPacketSender(), sendSoundEffect = sender.sendSoundEffect.bind(sender);
  const sendTypedMessage = sender.sendTypedMessage.bind(sender);
  sender.sendTypedMessage = (type, message, from) => {
    typedMessages.push([type, message]); messages.push(message);
    return sendTypedMessage(type, message, from);
  };
  sender.sendSoundEffect = (id, loops, delay, volume) => {
    sounds.push([id, Math.max(1, loops), delay]);
    return sendSoundEffect(id, loops, delay, volume);
  };
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(3106, 3384);
  const grave = core.MapObjects.get(core.ObjectIdentifiers.GRAVESTONE_8, new core.Location(3106, 3384), null);
  assert.ok(grave, 'the grave is present in the real cache at the quest location');
  player.setLocation(new core.Location(3106, 3385));
  player.getInventory().add(new core.Item(core.ItemIdentifiers.SPADE));
  const skull = () => player.getInventory().getAmount(core.ItemIdentifiers.DRAYNOR_SKULL);
  await nativeDig(f);
  assert.equal(skull(), 0, 'the skull is not granted on the click tick');
  assert.equal(player.getAnimation()?.getId(), HUMAN_DIG_LONG(), 'the long dig sequence plays');
  assert.deepEqual(messages, ['You start digging...']);
  assert.deepEqual(typedMessages, [[105, 'You start digging...']], 'the opening uses the captured spam channel');
  assert.deepEqual(sounds, [[1470, 1, 0], [1470, 3, 25]], 'the captured synth sounds play once each');
  advanceDig(f, 3);
  assert.equal(skull(), 0, 'the grant waits the captured four ticks');
  assert.deepEqual(messages, ['You start digging...']);
  advanceDig(f, 1);
  assert.equal(skull(), 1);
  assert.deepEqual(messages, ['You start digging...', 'You dig up a skull.']);
  assert.equal(player.getAnimation()?.getId(), core.Animation.DEFAULT_RESET_ANIMATION.getId(), 'the long dig sequence resets');
  await nativeDig(f);
  advanceDig(f);
  assert.equal(skull(), 1, 'repeated digging cannot duplicate it');
  assert.equal(messages.at(-1), 'You dig the grave but find nothing.');
  player.getInventory().deleteNumber(core.ItemIdentifiers.DRAYNOR_SKULL, 1);
  player.getBank(2).add(new core.Item(core.ItemIdentifiers.DRAYNOR_SKULL), false);
  await nativeDig(f);
  advanceDig(f);
  assert.equal(skull(), 0, 'a banked skull is still owned');
  assert.equal(messages.at(-1), "I think I've already stored the skull in my bank.");
  player.getBank(2).deleteNumber(core.ItemIdentifiers.DRAYNOR_SKULL, 1);
  const quest = require('../plugins/quests/QuestRuntime').getRegisteredQuests().find(entry => entry.key === 'fairytale_i_growing_pains');
  assert.equal(quest.getStage(player), 0, 'the skull remains obtainable before the quest without starting it');
  quest.setStage(player, 50);
  await f.connection.dispatch([{ type: 'item_on_object', widgetId: core.CacheDefinitions.getComponentId('inventory:items'),
    itemId: core.ItemIdentifiers.SPADE, slot: player.getInventory().getSlotForItemId(core.ItemIdentifiers.SPADE),
    objectId: grave.getId(), x: 3106, y: 3384 }]);
  f.connection.processTurnPackets();
  advanceDig(f);
  assert.equal(skull(), 1, 'using the spade on the grave still works');
  assert.equal(quest.getStage(player), 50, 'digging does not advance the quest');
});

test('Fairytale I Draynor dig rejects incorrect tiles, planes and item sources and handles a full bag', async t => {
  const f = fixture(t), { player } = f, inventory = player.getInventory(), messages = [];
  player.sendMessage = message => messages.push(message);
  let laterDigs = 0;
  const hooks = PM.itemActionHooks, start = hooks.length;
  t.after(() => hooks.splice(start));
  PM.createApi('LaterQuestDigProbe').onItemAction('Spade', { Dig: () => { laterDigs++; return false; } });
  const { SPADE, DRAYNOR_SKULL } = core.ItemIdentifiers;
  inventory.add(new core.Item(SPADE));
  for (const at of [new core.Location(3106, 3388), new core.Location(3106, 3385, 1)]) {
    player.setLocation(at); await nativeDig(f);
    assert.equal(inventory.getAmount(DRAYNOR_SKULL), 0);
  }
  advanceDig(f);
  assert.equal(inventory.getAmount(DRAYNOR_SKULL), 0, 'off-site clicks start no delayed grant');
  assert.equal(laterDigs, 2, 'off-site digs remain available to other content');
  player.setLocation(new core.Location(3106, 3385));
  await nativeDig(f, SPADE, 20);
  assert.equal(inventory.getAmount(DRAYNOR_SKULL), 0, 'an empty or stale slot cannot dig');
  inventory.resetItems();
  const noted = core.ItemDefinition.forId(SPADE).getNoteId();
  inventory.add(new core.Item(noted));
  await nativeDig(f, noted);
  assert.equal(inventory.getAmount(DRAYNOR_SKULL), 0, 'a noted spade has no native Dig action');
  inventory.resetItems();
  inventory.add(new core.Item(SPADE, 28));
  assert.equal(inventory.getFreeSlots(), 0);
  await nativeDig(f);
  advanceDig(f);
  assert.equal(inventory.getAmount(DRAYNOR_SKULL), 0);
  assert.equal(messages.at(-1), 'Not enough space in your inventory.');
  inventory.deleteNumber(SPADE, 1);
  const hash = core.MapObjects.getHash(3106, 3384, 0), objects = core.MapObjects.mapObjects.get(hash);
  core.MapObjects.mapObjects.delete(hash);
  try {
    await nativeDig(f);
    advanceDig(f);
    assert.equal(inventory.getAmount(DRAYNOR_SKULL), 0, 'a removed grave cannot supply its skull');
  } finally { core.MapObjects.mapObjects.set(hash, objects); }
  await nativeDig(f);
  advanceDig(f);
  assert.equal(inventory.getAmount(DRAYNOR_SKULL), 1, 'freeing a slot makes the next dig recoverable');
});

test('Fairytale I Draynor dig cancels on movement or logout and never duplicates a pending grant', async t => {
  const f = fixture(t), { player } = f, inventory = player.getInventory(), messages = [];
  player.sendMessage = message => messages.push(message);
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(3106, 3384);
  player.setLocation(new core.Location(3106, 3385));
  inventory.add(new core.Item(core.ItemIdentifiers.SPADE));
  const skull = () => inventory.getAmount(core.ItemIdentifiers.DRAYNOR_SKULL);
  await nativeDig(f);
  advanceDig(f, 1);
  await nativeDig(f);
  assert.equal(player.getAnimation()?.getId(), HUMAN_DIG_LONG(), 'a repeated click restores the long dig pose');
  advanceDig(f, 3);
  assert.equal(skull(), 0, 'a repeated click restarts the four-tick dig');
  advanceDig(f, 1);
  assert.equal(skull(), 1, 'a second click cannot queue a duplicate grant');
  assert.equal(messages.filter(message => message === 'You dig up a skull.').length, 1);
  inventory.deleteNumber(core.ItemIdentifiers.DRAYNOR_SKULL, 1);
  await nativeDig(f);
  player.getMovementQueue().walkToReset();
  advanceDig(f);
  assert.equal(skull(), 0, 'walking cancels the pending dig');
  assert.equal(player.getAnimation()?.getId(), core.Animation.DEFAULT_RESET_ANIMATION.getId());
  await nativeDig(f);
  player.setRegistered(false);
  advanceDig(f);
  assert.equal(skull(), 0, 'a dig that ends after logout grants nothing');
  player.setRegistered(true);
  await nativeDig(f);
  advanceDig(f);
  assert.equal(skull(), 1, 'the next dig after interruption still works');
});

test('Fairytale I pending dig cannot grant a skull after native Drop or override a real death pose', async t => {
  const f = fixture(t), { player } = f, inventory = player.getInventory();
  core.RegionManager.init(); core.RegionManager.loadMapFiles(3106, 3384);
  player.setLocation(new core.Location(3106, 3385));
  inventory.add(new core.Item(core.ItemIdentifiers.SPADE));
  await nativeDig(f); advanceDig(f, 3);
  await f.connection.dispatch([{ type: 'inventory_action', widgetId: core.CacheDefinitions.getComponentId('inventory:items'),
    itemId: core.ItemIdentifiers.SPADE, slot: inventory.getSlotForItemId(core.ItemIdentifiers.SPADE), option: 'Drop', optionIndex: 5 }]);
  f.connection.processTurnPackets(); advanceDig(f);
  assert.equal(inventory.getAmount(core.ItemIdentifiers.SPADE), 0);
  assert.equal(inventory.getAmount(core.ItemIdentifiers.DRAYNOR_SKULL), 0);
  inventory.add(new core.Item(core.ItemIdentifiers.SPADE));
  await nativeDig(f); advanceDig(f, 2);
  player.getSkillManager().setCurrentLevels(core.Skill.HITPOINTS, 0);
  player.appendDeath(); advanceDig(f, 1);
  const deathAnimation = player.getAnimation()?.getId();
  assert.equal(deathAnimation, 836, 'the real PlayerDeathTask starts its death pose');
  advanceDig(f, 1);
  assert.equal(inventory.getAmount(core.ItemIdentifiers.DRAYNOR_SKULL), 0);
  assert.equal(player.getAnimation()?.getId(), deathAnimation, 'dig cancellation cannot reset death');
});

function nuffFixture(t, stage = 30) {
  const f = fixture(t), { player } = f;
  const quest = require('../plugins/quests/QuestRuntime').getRegisteredQuests().find(entry => entry.key === 'fairytale_i_growing_pains');
  quest.setStage(player, stage);
  const npcId = core.NpcIdentifiers.FAIRY_NUFF_2, npc = core.NPC.create(npcId, new core.Location(2386, 4727));
  return { ...f, quest, talk: () => PM.emitNpcInteraction({ player, npc, npcId, action: 'Talk-to', clickType: 1, handled: false }) };
}

const NATURE_ITEMS_ATTRIBUTE = 'quest.fairytale-i-growing-pains:nature-items';
async function readNatureRecipe(f, quest, first = false) {
  const npcId = core.NpcIdentifiers.MALIGNIUS_MORTIFER;
  const npc = core.NPC.create(npcId, new core.Location(3000, 3275));
  assert.equal(PM.emitNpcInteraction({ player: f.player, npc, npcId,
    action: 'Talk-to', clickType: 1, handled: false }), true);
  const choices = first ? ['I need help with fighting a Tanglefoot.'] : [
    'I was asking you about fighting a Tanglefoot...', 'What did I need to take to the Nature Spirit again?'];
  const lines = [];
  for (let n = 0; n < 80; n++) {
    const menu = MultiChatboxPrompt.getPending(f.player);
    if (menu) {
      const choice = choices.shift();
      assert.ok(menu.options.includes(choice), `expected ${choice}, got ${JSON.stringify(menu)}`);
      await choose(f, menu.options.indexOf(choice) + 1);
    } else if (f.player.getDialogueManager().getCurrent()) {
      lines.push(f.player.getDialogueManager().getCurrent().getText?.() ?? '');
      await nextLine(f);
    } else break;
  }
  assert.deepEqual(choices, []);
  assert.equal(f.player.getDialogueManager().getCurrent(), undefined);
  assert.equal(quest.getStage(f.player), 60);
  return lines.join(' ').replace(/\s+/g, ' ');
}

for (const [first, names] of [[1, ['white berries', 'a mort myre pear', 'a mort myre stem']],
  [29, ['a king worm', 'snape grass', 'a lime']]]) {
  test(`Fairytale I native initial and reminder recipes match saved items ${first}-${first + 2}`, async t => {
    const f = fixture(t), other = fixture(t);
    f.player.setUsername(`nature${first}`);
    const quest = require('../plugins/quests/QuestRuntime').getRegisteredQuests().find(q => q.key === 'fairytale_i_growing_pains');
    const originalRandom = core.Misc.randomInclusive;
    let rolls = 0;
    t.mock.method(core.Misc, 'randomInclusive', (min, max) => {
      if (min === 1 && max === 29) { rolls++; return first; }
      return originalRandom(min, max);
    });
    quest.setStage(f.player, 50);
    f.player.getInventory().add(new core.Item(core.ItemIdentifiers.DRAYNOR_SKULL), false);
    const positions = `${first},${first + 1},${first + 2}`;
    const check = (text, player) => {
      assert.doesNotMatch(text, /\[item\s*[123]\]/i);
      for (const name of names) {
        assert.ok(text.includes(name), `the native recipe names ${name}: ${text}`);
        const journal = quest.buildJournal(player, quest).join(' ').replace(/<[^>]*>/g, '').replace(/\s+/g, ' ');
        assert.ok(journal.includes(name), `the journal agrees on ${name}: ${journal}`);
      }
      assert.equal(player.getAttribute(NATURE_ITEMS_ATTRIBUTE), positions);
    };
    check(await readNatureRecipe(f, quest, true), f.player);
    assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.DRAYNOR_SKULL), 0);
    check(await readNatureRecipe(f, quest), f.player);
    const { PlayerSave } = require('../dist/game/entity/impl/player/persistence/PlayerSave');
    PlayerSave.fromPlayer(f.player).applyToPlayer(other.player);
    check(await readNatureRecipe(other, quest), other.player);
    assert.equal(rolls, 1, 'reminders and save/load reuse the persisted recipe');
    const foreign = fixture(t);
    foreign.player.setUsername(`other${first}`);
    quest.setStage(foreign.player, 60);
    foreign.player.setAttribute(NATURE_ITEMS_ATTRIBUTE, first === 1 ? '29,30,31' : '1,2,3');
    const foreignText = await readNatureRecipe(foreign, quest);
    assert.ok(foreignText.includes(first === 1 ? 'snape grass' : 'white berries'));
    assert.equal(f.player.getAttribute(NATURE_ITEMS_ATTRIBUTE), positions, 'another player cannot replace this recipe');
  });
}

test('Fairytale I only substitutes Malignius recipe lines on its own transcript page', t => {
  const f = fixture(t), text = 'Gather [item 1], [item 2] and [item 3].';
  f.player.setAttribute(NATURE_ITEMS_ATTRIBUTE, '1,2,3');
  for (const [page, npcId, speaker] of [
    ['Another page', core.NpcIdentifiers.MALIGNIUS_MORTIFER, 'Malignius Mortifer'],
    ['Fairytale I - Growing Pains', core.NpcIdentifiers.NATURE_SPIRIT, 'Nature Spirit'],
    ['Fairytale I - Growing Pains', core.NpcIdentifiers.MALIGNIUS_MORTIFER, 'Player'],
  ]) {
    const event = { player: f.player, npcId, pages: [{ page }], step: { speaker }, text };
    PM.emitCustomEvent('npc-dialogue:line', event);
    assert.equal(event.text, text);
  }
});

async function finishNuff(f) {
  for (let n = 0; f.player.getDialogueManager().getCurrent() && n < 60; n++) await nextLine(f);
  assert.equal(f.player.getDialogueManager().getCurrent(), undefined);
}

async function cancelFinalNuffLine(f) {
  for (let n = 0; n < 60; n++) {
    const line = f.player.getDialogueManager().getCurrent()?.getText() ?? '';
    if (/Here, I've written down a list of her symptoms|I have a copy of it here/.test(line)) break;
    assert.ok(line, 'the handover line remains reachable');
    await nextLine(f);
  }
  assert.match(f.player.getDialogueManager().getCurrent()?.getText() ?? '', /Here, I've written down a list of her symptoms|I have a copy of it here/);
  const group = f.player.getPacketSender().getChatboxGroupId();
  f.player.closeInterruptibleInterfaces();
  await f.connection.dispatch([{ type: 'dialogue_continue', widgetId: (group << 16) | 5, childIndex: -1 }]);
  f.connection.processTurnPackets();
}

test('Fairytale I Nuff waits for native dialogue completion and preserves cancellation, recovery and retalk', async t => {
  const f = nuffFixture(t), { player, quest } = f, item = core.ItemIdentifiers.SYMPTOMS_LIST;
  assert.equal(f.talk(), true);
  assert.equal(player.getInventory().getAmount(item), 0);
  assert.equal(quest.getStage(player), 30);
  await cancelFinalNuffLine(f);
  assert.equal(player.getInventory().getAmount(item), 0, 'a closed conversation and stale Continue cannot hand over the list');
  assert.equal(quest.getStage(player), 30);
  f.talk(); await finishNuff(f);
  assert.equal(player.getInventory().getAmount(item), 1);
  assert.equal(quest.getStage(player), 40);
  f.talk(); player.closeInterruptibleInterfaces();
  assert.equal(player.getInventory().getAmount(item), 1, 'retalking with the list does not duplicate it');
  player.getInventory().deleteNumber(item, 1);
  f.talk();
  assert.equal(player.getInventory().getAmount(item), 0, 'replacement lists also wait for their conversation');
  await cancelFinalNuffLine(f);
  assert.equal(player.getInventory().getAmount(item), 0);
  f.talk(); await finishNuff(f);
  assert.equal(player.getInventory().getAmount(item), 1);
  assert.equal(quest.getStage(player), 40);
});

test('Fairytale I Nuff handovers recover from a full inventory without skipping quest stages', async t => {
  const f = nuffFixture(t), { player, quest } = f, inventory = player.getInventory();
  const { SPADE, SYMPTOMS_LIST } = core.ItemIdentifiers;
  inventory.add(new core.Item(SPADE, 28));
  f.talk(); await finishNuff(f);
  assert.equal(inventory.getAmount(SYMPTOMS_LIST), 0);
  assert.equal(quest.getStage(player), 30);
  inventory.deleteNumber(SPADE, 1);
  f.talk(); await finishNuff(f);
  assert.equal(inventory.getAmount(SYMPTOMS_LIST), 1);
  assert.equal(quest.getStage(player), 40);
  inventory.deleteNumber(SYMPTOMS_LIST, 1); inventory.add(new core.Item(SPADE));
  f.talk(); await finishNuff(f);
  assert.equal(inventory.getAmount(SYMPTOMS_LIST), 0);
  inventory.deleteNumber(SPADE, 1);
  f.talk(); await finishNuff(f);
  assert.equal(inventory.getAmount(SYMPTOMS_LIST), 1);
  assert.equal(quest.getStage(player), 40);
});

const FAIRYTALE_STAGE_SCHEMA = 'quest.fairytale-i-growing-pains:stage-schema';
const FAIRYTALE_STAGE = 'quest.fairytale_i_growing_pains.stage';

function godfatherFixture(t, stage = 20) {
  const f = fixture(t), { player } = f;
  const quest = require('../plugins/quests/QuestRuntime').getRegisteredQuests().find(entry => entry.key === 'fairytale_i_growing_pains');
  player.setAttribute(FAIRYTALE_STAGE_SCHEMA, 1);
  quest.setStage(player, stage);
  const npcId = core.NpcIdentifiers.FAIRY_GODFATHER_2, npc = core.NPC.create(npcId, new core.Location(2387, 4445));
  return { ...f, quest, npcId, npc, talk: () => PM.emitNpcInteraction({ player, npc, npcId, action: 'Talk-to', clickType: 1, handled: false }) };
}

async function untilChoice(f) {
  for (let n = 0; n < 40 && !MultiChatboxPrompt.getPending(f.player); n++) {
    assert.ok(f.player.getDialogueManager().getCurrent(), 'the Godfather conversation remains reachable');
    await nextLine(f);
  }
  const pending = MultiChatboxPrompt.getPending(f.player);
  assert.ok(pending?.options.includes("Where's the Fairy Queen?"), `expected the Godfather menu, got ${JSON.stringify(pending)}`);
  return pending;
}

async function finishDialogue(f) {
  for (let n = 0; n < 60 && f.player.getDialogueManager().getCurrent(); n++) await nextLine(f);
  assert.equal(f.player.getDialogueManager().getCurrent(), undefined);
}

test('Fairytale I Godfather choice sends the player to Nuff, who then hands over the symptoms list', async t => {
  const f = godfatherFixture(t, 20), { player, quest } = f;
  assert.equal(f.talk(), true);
  let menu = await untilChoice(f);
  await choose(f, menu.options.indexOf('Who are you?') + 1);
  assert.equal(quest.getStage(player), 20, 'another Godfather answer does not advance');
  menu = await untilChoice(f);
  await choose(f, menu.options.indexOf("Where's the Fairy Queen?") + 1);
  assert.equal(quest.getStage(player), 20, 'the answer itself does not advance yet');
  for (let n = 0; n < 30 && f.player.getDialogueManager().getCurrent()?.getText() !== '?'; n++) await nextLine(f);
  assert.equal(quest.getStage(player), 20);
  await nextLine(f);
  assert.equal(quest.getStage(player), 30, "the player's \"?\" after his advice sends the player to Nuff");
  player.closeInterruptibleInterfaces();
  assert.match(quest.buildJournal(player, quest).join(' ').replace(/<[^>]*>/g, '').replace(/\s+/g, ' '), /a fairy called Nuff/,
    'the stage-30 journal names the next contact (FairyTale1 tick 1398)');

  const nuffId = core.NpcIdentifiers.FAIRY_NUFF_2, nuff = core.NPC.create(nuffId, new core.Location(2386, 4727));
  assert.equal(PM.emitNpcInteraction({ player, npc: nuff, npcId: nuffId, action: 'Talk-to', clickType: 1, handled: false }), true);
  await finishNuff(f);
  assert.equal(player.getInventory().getAmount(core.ItemIdentifiers.SYMPTOMS_LIST), 1);
  assert.equal(quest.getStage(player), 40, 'the subsequent Nuff handoff continues from the Godfather stage');

  quest.setStage(player, 10);
  const line = { player, npcId: f.npcId, pages: [{ page: 'Fairytale I - Growing Pains' }], step: {}, text: '?' };
  PM.emitCustomEvent('npc-dialogue:line', line);
  line.after?.();
  assert.equal(quest.getStage(player), 10, 'the same line outside stage 20 does not advance');
});

test('Fairytale I varbit 1803 and varp 671 progress through native completion at 90 and keep siblings', async t => {
  const f = godfatherFixture(t, 10), { player, quest } = f, sender = player.getPacketSender();
  const row = core.CacheDefinitions.getDbRow(46);
  assert.equal(row.tableId, 0);
  assert.equal(row.int(19), 90, 'active cache quest DB row 46 completes at 90');
  assert.equal(quest.completionValue, row.int(19));
  // Bits 28-31 are not this quest's; 1804-1809 (bits 7-27) are, derived from the saved state.
  sender.sendConfig(671, sender.getVarp(671) | (1 << 28) | (1 << 30));
  const foreign = sender.getVarp(671) & ~0x0fffffff;
  assert.notEqual(foreign, 0);
  player.setAttribute(NATURE_ITEMS_ATTRIBUTE, '21,22,23');
  for (const stage of [10, 20, 30, 40, 50, 60, 70, 80]) {
    quest.setStage(player, stage);
    assert.equal(sender.getVarbit(1803), stage, `varbit 1803 follows stage ${stage}`);
    assert.equal(sender.getVarp(671) & 0x7f, stage, `varp 671's quest bits hold stage ${stage}`);
    assert.equal(sender.getVarp(671) & ~0x0fffffff, foreign, `stage ${stage} preserves the packed foreign bits`);
    assert.equal(sender.getVarbit(1807), stage >= 20 ? 1 : 0, `the Queen's room varbit at ${stage}`);
    assert.equal(sender.getVarbit(1808), stage >= 20 ? 1 : 0, `the Godfather varbit at ${stage}`);
    assert.deepEqual([1804, 1805, 1806].map(id => sender.getVarbit(id)), stage >= 60 ? [20, 21, 22] : [0, 0, 0],
      `the recipe varbits (row - 1) at ${stage}`);
  }
  player.getInventory().add(new core.Item(core.ItemIdentifiers.QUEENS_SECATEURS));
  const xp = skill => player.getSkillManager().getExperience(skill);
  const before = [core.Skill.FARMING, core.Skill.ATTACK, core.Skill.MAGIC].map(xp);
  assert.equal(f.talk(), true);
  await finishDialogue(f);
  assert.equal(quest.getStage(player), 90);
  assert.equal(sender.getVarbit(1803), 90, 'the cache completion value reaches varbit 1803');
  assert.equal(sender.getVarp(671) & 0x7f, 90, 'and its parent varp');
  assert.equal(sender.getVarp(671) & ~0x0fffffff, foreign, 'completion preserves the foreign bits');
  assert.deepEqual([1804, 1805, 1806].map(id => sender.getVarbit(id)), [0, 0, 0], 'completion clears the recipe (FairyTale1 tick 4181)');
  assert.equal(quest.isComplete(player), true);
  assert.deepEqual([core.Skill.FARMING, core.Skill.ATTACK, core.Skill.MAGIC].map(xp),
    before.map((value, index) => value + [3500, 2000, 1000][index]), 'the quest rewards are paid once');
  assert.equal(player.getInventory().getAmount(core.ItemIdentifiers.QUEENS_SECATEURS), 0);

  const replay = { player, npcId: f.npcId, stepId: 'Z_ZWiI', handled: false, end: false };
  PM.emitCustomEvent('npc-dialogue:action', replay);
  assert.equal(replay.handled, true);
  assert.deepEqual([core.Skill.FARMING, core.Skill.ATTACK, core.Skill.MAGIC].map(xp),
    before.map((value, index) => value + [3500, 2000, 1000][index]), 'replaying the completion action pays no second reward');
});

test('Fairytale I legacy saves migrate once through login and bootstrap while fresh saves stay at zero', async t => {
  const { PlayerSave } = require('../dist/game/entity/impl/player/persistence/PlayerSave');
  const quest = require('../plugins/quests/QuestRuntime').getRegisteredQuests().find(entry => entry.key === 'fairytale_i_growing_pains');
  const login = player => PM.emitPlayerLogin({ player, username: player.getUsername(), isNewAccount: false });
  const bootstrap = player => PM.emitCustomEvent('player:bootstrap-complete', { player, username: player.getUsername() });
  const xp = player => [core.Skill.FARMING, core.Skill.ATTACK, core.Skill.MAGIC].map(skill => player.getSkillManager().getExperience(skill));
  const points = player => Number(player.getAttribute('quest.points')) || 0;
  const stageEvents = [];
  const hooks = PM.customEventHooks.get('quest:stage-changed');
  const hookCount = hooks.length;
  PM.createApi('FairytaleMigrationObserver').onCustomEvent('quest:stage-changed', event => {
    if (event.key === 'fairytale_i_growing_pains') stageEvents.push({
      player: event.player, stage: event.stage,
      schema: event.player.getAttribute(FAIRYTALE_STAGE_SCHEMA), complete: quest.isComplete(event.player),
    });
  });
  t.after(() => hooks.splice(hookCount));
  for (const [legacy, current] of [[30, 40], [40, 50], [50, 60], [60, 70], [70, 80], [80, 90]]) {
    const source = fixture(t);
    source.player.setUsername(`legacy${legacy}`);
    quest.setStage(source.player, legacy);
    const target = fixture(t);
    PlayerSave.fromPlayer(source.player).applyToPlayer(target.player);
    assert.equal(target.player.getAttribute(FAIRYTALE_STAGE_SCHEMA), 0, 'the legacy save has no schema stamp');
    target.player.getPacketSender().sendConfig(671, (1 << 28) | (1 << 30));
    login(target.player);
    assert.equal(quest.getStage(target.player), current, `legacy ${legacy} migrates to ${current}`);
    assert.equal(target.player.getAttribute(FAIRYTALE_STAGE_SCHEMA), 1);
    const change = stageEvents.find(event => event.player === target.player && event.stage === current);
    assert.ok(change, 'migration publishes the native stage change');
    assert.equal(change.schema, 1, 'observers/save requests see the schema stamp with the new value');
    assert.equal(change.complete, current === 90, 'legacy 70 -> current 80 is still unfinished during the event');
    assert.equal(target.player.getPacketSender().getVarp(671) & ((1 << 28) | (1 << 30)), (1 << 28) | (1 << 30),
      'migration preserves unrelated packed bits');
    if (current === 90) {
      assert.equal(quest.isComplete(target.player), true, 'a migrated completed save is complete');
      assert.deepEqual(xp(target.player), [0, 0, 0], 'migration does not repay experience');
      assert.equal(points(target.player), 0, 'migration does not repay quest points');
      const reloaded = fixture(t);
      PlayerSave.fromPlayer(target.player).applyToPlayer(reloaded.player);
      assert.equal(reloaded.player.getAttribute(FAIRYTALE_STAGE_SCHEMA), 1, 'the schema survives save/load');
      assert.equal(quest.getStage(reloaded.player), 90);
      login(reloaded.player);
      assert.equal(quest.getStage(reloaded.player), 90, 'a reloaded migrated save is not shifted again');
    }
    bootstrap(target.player);
    assert.equal(quest.getStage(target.player), current, 'bootstrap does not migrate twice');
    login(target.player);
    assert.equal(quest.getStage(target.player), current, 'a repeated login does not migrate twice');
  }

  const fresh = fixture(t);
  assert.equal(quest.getStage(fresh.player), 0);
  login(fresh.player);
  bootstrap(fresh.player);
  login(fresh.player);
  assert.equal(quest.getStage(fresh.player), 0, 'a fresh save stays unstarted');
  assert.equal(fresh.player.getAttribute(FAIRYTALE_STAGE_SCHEMA), 1);

  const current = fixture(t);
  current.player.setAttribute(FAIRYTALE_STAGE_SCHEMA, 1);
  current.player.setAttribute(FAIRYTALE_STAGE, 90);
  login(current.player);
  assert.equal(quest.getStage(current.player), 90, 'a save already on the current schema is not shifted');

  const league = fixture(t);
  quest.setStage(league.player, 80);
  const leagueXp = xp(league.player), leaguePoints = points(league.player);
  const prerequisite = { player: league.player, key: 'fairytale_i_growing_pains', complete: null };
  PM.emitCustomEvent('quest:is-complete', prerequisite);
  assert.equal(prerequisite.complete, true, 'FT2 and quest queries see a legacy complete save before migration');
  PM.emitCustomEvent('league:complete-quests', { player: league.player, quests: ['Fairytale I - Growing Pains'], items: false });
  assert.equal(quest.getStage(league.player), 80, 'league completion before login leaves a legacy complete save alone');
  assert.deepEqual(xp(league.player), leagueXp, 'league completion does not repay its experience');
  assert.equal(points(league.player), leaguePoints, 'league completion does not repay its quest points');
  login(league.player);
  assert.equal(quest.getStage(league.player), 90, 'the login migration then moves it to the cache completion value');
  assert.deepEqual(xp(league.player), leagueXp, 'the migration still does not repay experience');
  assert.equal(points(league.player), leaguePoints, 'the migration still does not repay quest points');
});

for (const shieldStage of [4, 7]) {
  test(`Priest in Peril starts through native choices after Shield of Arrav stage ${shieldStage}`, async t => {
    const f = fixture(t);
    const quests = require('../plugins/quests/QuestRuntime').getRegisteredQuests();
    const quest = quests.find(entry => entry.key === 'priest_in_peril');
    quests.find(entry => entry.key === 'shield_of_arrav').setStage(f.player, shieldStage);
    const npcId = core.NpcIdentifiers.KING_ROALD_3;
    const npc = core.NPC.create(npcId, new core.Location(3222, 3474));
    const select = async text => {
      const pending = MultiChatboxPrompt.getPending(f.player);
      assert.ok(pending?.options.includes(text), `expected ${text}, got ${JSON.stringify(pending)}`);
      await choose(f, pending.options.indexOf(text) + 1);
    };
    const untilMenu = async () => {
      for (let n = 0; n < 15 && !MultiChatboxPrompt.getPending(f.player); n++) {
        assert.ok(f.player.getDialogueManager().getCurrent(), 'Roald conversation remains reachable');
        await nextLine(f);
      }
      assert.ok(MultiChatboxPrompt.getPending(f.player));
    };
    const reachStart = async () => {
      assert.equal(PM.emitNpcInteraction({ player: f.player, npc, npcId,
        action: 'Talk-to', clickType: 1, handled: false }), true);
      await untilMenu();
      await select("I'm looking for a quest!");
      await untilMenu();
      await select("Yes, I think I've heard of it.");
      await untilMenu();
      assert.equal(MultiChatboxPrompt.getPending(f.player).title, 'Start the Priest in Peril quest?');
    };
    await reachStart();
    assert.equal(quest.getStage(f.player), 0);
    f.player.closeInterruptibleInterfaces();
    assert.equal(quest.getStage(f.player), 0, 'closing the offer leaves it unstarted');
    await reachStart();
    await select('No.');
    f.player.closeInterruptibleInterfaces();
    assert.equal(quest.getStage(f.player), 0, 'refusing leaves it unstarted');
    await reachStart();
    await select('Yes.');
    assert.equal(quest.getStage(f.player), quest.startedValue, 'native acceptance starts the quest');
    assert.equal(f.player.getPacketSender().getVarp(302), 1);
  });
}

test('native Hairdresser preview cancels or confirms through the existing makeover engine', async t => {
  const f = hairdresserFixture(t), appearance = f.player.getAppearance();
  const original = [...appearance.getLook()];
  await hairdresserOp(f, 'Haircut');
  const rows = core.CacheDefinitions.getEnumValues(496);
  const styles = [...rows.values()].map(id => {
    const row = core.CacheDefinitions.getDbRow(id);
    return row.int(core.CacheDefinitions.getDbColumn(row.tableId, 'player_kit_id_type_a'), -1);
  });
  const style = styles.findIndex(kit => kit >= 0 && kit !== original[core.Appearance.HEAD]);
  assert.ok(style >= 0);
  await makeoverClick(f, 'item_area', style * 5);
  assert.equal(appearance.getLook()[core.Appearance.HEAD], styles[style]);
  await f.connection.dispatch([{ type: 'interface_close' }]); f.connection.processTurnPackets();
  assert.deepEqual(appearance.getLook(), original, 'closing drops the preview');
  await hairdresserOp(f, 'Haircut');
  await makeoverClick(f, 'item_area', style * 5);
  await makeoverClick(f, 'select_and_close');
  assert.equal(appearance.getLook()[core.Appearance.HEAD], styles[style]);
  assert.equal(f.player.getInterfaceId(), -1);
  assert.ok(f.messages.includes('You get a fresh, new haircut!'));
});

function fillimanFixture(t, stage = 20) {
  const f = fixture(t), { player } = f;
  const quest = require('../plugins/quests/QuestRuntime').getRegisteredQuests().find(q => q.key === 'nature_spirit');
  quest.setStage(player, stage);
  core.RegionManager.init(); core.RegionManager.loadMapFiles(3440, 3336);
  player.setLocation(new core.Location(3440, 3335)); player.needsPlacement = false;
  player.getEquipment().setItem(core.Equipment.AMULET_SLOT, new core.Item(core.ItemIdentifiers.GHOSTSPEAK_AMULET));
  const npc = PM.spawnNpc({ id: core.NpcIdentifiers.FILLIMAN_TARLOCK, x: 3440, y: 3336, z: 0,
    owner: player, ownerOnly: true, wanderRadius: 0 });
  const messages = [];
  t.mock.method(player.getPacketSender(), 'sendMessage', text => { messages.push(text); return player.getPacketSender(); });
  t.after(() => PM.removeNpc(npc));
  const use = async itemId => {
    player.closeInterruptibleInterfaces();
    await f.connection.dispatch([{ type: 'item_on_npc', targetIndex: npc.getIndex(), itemId,
      slot: player.getInventory().getSlotForItemId(itemId), widgetId: 149 << 16 }]);
    f.connection.processTurnPackets();
    for (let tick = 0; tick < 8; tick++) {
      core.TaskManager.processWalkTo(player.getIndex()); player.getMovementQueue().process();
    }
  };
  const talk = () => PM.emitNpcInteraction({ player, npc, npcId: npc.getId(), action: 'Talk-to', clickType: 1, handled: false });
  return { ...f, npc, quest, use, talk, messages };
}

async function fillimanUntil(f, stop) {
  const lines = [];
  for (let n = 0; n < 60; n++) {
    const menu = MultiChatboxPrompt.getPending(f.player);
    const text = f.player.getDialogueManager().getCurrent()?.getText?.()?.replace(/\s+/g, ' ');
    if (stop({ menu, text })) return lines;
    assert.ok(text, 'Filliman conversation must reach the expected continuation');
    lines.push(text);
    await nextLine(f);
  }
  assert.fail('Filliman conversation did not reach the expected continuation');
}

test('Nature Spirit native mirror use plays the dead dialogue and commits only after its final line', async t => {
  const f = fillimanFixture(t, 10), { player, quest } = f;
  assert.equal(f.talk(), true);
  await fillimanUntil(f, ({ menu }) => !!menu);
  await choose(f, 1);
  const refusal = await fillimanUntil(f, ({ menu }) => !!menu);
  // rsprox NatureSpirit ticks 380-381: his denial is where 20 is recorded.
  assert.ok(refusal.some(text => text.includes('That in no way reflects the truth!')));
  assert.equal(quest.getStage(player), 20);
  player.closeInterruptibleInterfaces();
  f.talk();
  const reminder = await fillimanUntil(f, ({ menu }) => !!menu);
  assert.ok(reminder.some(text => text.includes("do you still think I'm dead?")));
  assert.ok(MultiChatboxPrompt.getPending(player).options.includes('How long have you been a ghost?'));
  player.closeInterruptibleInterfaces();
  player.getInventory().add(new core.Item(core.ItemIdentifiers.MIRROR));
  await f.use(core.ItemIdentifiers.MIRROR);
  assert.equal(quest.getStage(player), 20, 'showing the mirror first starts its source conversation');
  const final = ({ text }) => text?.startsWith('It must be a sign...');
  const lines = await fillimanUntil(f, final);
  assert.ok(lines.some(text => text.includes('This mirror must somehow be dysfunctional.')));
  player.closeInterruptibleInterfaces(); await nextLine(f);
  assert.equal(quest.getStage(player), 20, 'cancellation and a stale Continue cannot accept death');
  await f.use(core.ItemIdentifiers.MIRROR);
  await fillimanUntil(f, final); await nextLine(f);
  assert.equal(quest.getStage(player), 25);
  assert.equal(player.getInventory().getAmount(core.ItemIdentifiers.MIRROR), 1);
});

test('Nature Spirit native diary reading and help choice resume without granting an early spell', async t => {
  const f = fillimanFixture(t, 25), { player, quest } = f;
  const { JOURNAL, DRUIDIC_SPELL } = core.ItemIdentifiers;
  player.getInventory().add(new core.Item(JOURNAL));
  await f.use(JOURNAL);
  assert.equal(quest.getStage(player), 25, 'giving it is the box; the stage waits for his reading (rsprox NatureSpirit 541-549)');
  const lines = await fillimanUntil(f, ({ menu }) => !!menu);
  assert.equal(quest.getStage(player), 30);
  assert.equal(player.getInventory().getAmount(JOURNAL), 0, 'the canonical handover gives Filliman his journal');
  assert.equal(player.getInventory().getAmount(DRUIDIC_SPELL), 0, 'the journal itself does not award the spell');
  assert.ok(lines.some(text => text.includes('My journal!')));
  assert.ok(lines.some(text => text.includes("It's all coming back to me now.")));
  assert.ok(lines.some(text => text.includes('starts leafing through the journal')), 'the leafing box (546)');
  await choose(f, MultiChatboxPrompt.getPending(player).options.indexOf('Ok thanks.') + 1);
  await nextLine(f);
  assert.equal(quest.getStage(player), 30);
  assert.equal(player.getInventory().getAmount(DRUIDIC_SPELL), 0);
  const offerHelp = async () => {
    assert.equal(f.talk(), true);
    await fillimanUntil(f, ({ menu }) => !!menu);
    assert.deepEqual(MultiChatboxPrompt.getPending(player).options, [
      'Being dead, what options do you think you have?', "So, what's your plan?", 'Well, good luck with that.', 'How can I help?', 'Ok thanks.',
    ]);
    await choose(f, 4);
    await fillimanUntil(f, ({ text }) => text?.startsWith("It is required if you're to cast this druid spell."));
  };
  await offerHelp();
  // rsprox NatureSpirit 582-584: the spell and 35 come with the papyrus box, before his instructions.
  assert.equal(quest.getStage(player), 35);
  assert.equal(player.getInventory().getAmount(DRUIDIC_SPELL), 1);
  player.closeInterruptibleInterfaces(); await nextLine(f);
  f.talk(); player.closeInterruptibleInterfaces();
  assert.equal(player.getInventory().getAmount(DRUIDIC_SPELL), 1, 'retalking does not duplicate the reward');
});

test('Nature Spirit saved journal progress and full inventories recover at the help conversation', async t => {
  const saved = fillimanFixture(t, 30), f = fillimanFixture(t, 0);
  const { PlayerSave } = require('../dist/game/entity/impl/player/persistence/PlayerSave');
  PlayerSave.fromPlayer(saved.player).applyToPlayer(f.player);
  const { player, quest } = f, inventory = player.getInventory();
  assert.equal(quest.getStage(player), 30, 'the help checkpoint survives native save/load');
  const { SPADE, DRUIDIC_SPELL } = core.ItemIdentifiers;
  inventory.add(new core.Item(SPADE, 28));
  const help = async () => {
    f.talk();
    await fillimanUntil(f, ({ menu }) => !!menu);
    await choose(f, 4);
    await fillimanUntil(f, ({ text }) => text?.startsWith("It is required if you're to cast this druid spell."));
    await nextLine(f);
  };
  await help();
  assert.equal(quest.getStage(player), 30);
  assert.equal(inventory.getAmount(DRUIDIC_SPELL), 0);
  inventory.deleteNumber(SPADE, 1);
  await help();
  assert.equal(quest.getStage(player), 35);
  assert.equal(inventory.getAmount(DRUIDIC_SPELL), 1);
});

test('Nature Spirit native item use requires held items and ghostspeak, including direct mirror use at stage10', async t => {
  const f = fillimanFixture(t, 10), { player, quest } = f, inventory = player.getInventory();
  const { MIRROR, JOURNAL } = core.ItemIdentifiers;
  await f.use(MIRROR);
  assert.equal(quest.getStage(player), 10);
  assert.equal(player.getDialogueManager().getCurrent(), undefined);
  inventory.add(new core.Item(MIRROR));
  player.getEquipment().setItem(core.Equipment.AMULET_SLOT, null);
  await f.use(MIRROR);
  assert.equal(player.getDialogueManager().getCurrent().getText(), 'Ahhrs Oooohh arhhhhAHhhh.');
  await nextLine(f); assert.equal(quest.getStage(player), 10);
  player.getEquipment().setItem(core.Equipment.AMULET_SLOT, new core.Item(core.ItemIdentifiers.GHOSTSPEAK_AMULET));
  await f.use(MIRROR);
  await fillimanUntil(f, ({ text }) => text?.startsWith('It must be a sign...'));
  await nextLine(f); assert.equal(quest.getStage(player), 25);
  inventory.add(new core.Item(JOURNAL));
  player.getEquipment().setItem(core.Equipment.AMULET_SLOT, null);
  await f.use(JOURNAL);
  assert.equal(player.getDialogueManager().getCurrent().getText(), 'Ahhrs Oooohh arhhhhAHhhh.');
  await nextLine(f); assert.equal(quest.getStage(player), 25);
  assert.equal(inventory.getAmount(JOURNAL), 1, 'an untranslated conversation cannot take the diary');
});

test('Fairytale I pending dig cancels on native Eat and preserves its newer pose', async t => {
 const f=fixture(t), {player}=f, inv=player.getInventory();
 core.RegionManager.init(); core.RegionManager.loadMapFiles(3106,3384);
 player.setLocation(new core.Location(3106,3385));
 inv.add(new core.Item(core.ItemIdentifiers.SPADE)); inv.add(new core.Item(core.ItemIdentifiers.CABBAGE));
 await nativeDig(f); advanceDig(f,3);
 await f.connection.dispatch([{type:'inventory_action',widgetId:core.CacheDefinitions.getComponentId('inventory:items'),itemId:core.ItemIdentifiers.CABBAGE,slot:inv.getSlotForItemId(core.ItemIdentifiers.CABBAGE),option:'Eat',optionIndex:1}]);
 f.connection.processTurnPackets();
 assert.equal(inv.getAmount(core.ItemIdentifiers.CABBAGE),0,'native Eat consumed the cabbage');
 advanceDig(f,1);
 assert.equal(inv.getAmount(core.ItemIdentifiers.DRAYNOR_SKULL),0,'Eat must interrupt the pending dig');
 assert.equal(player.getAnimation()?.getId(),829,'cancelled dig cannot reset the newer eating pose');
 assert.equal(player.getSkill(),null);
 assert.equal(core.TaskManager.hasActiveTask(player.getIndex(),'DraynorDigTask'),false);
});

for (const studied of [false, true]) {
  test(`Fairytale II native certificate Use reaches its ${studied ? 'studied' : 'unstudied'} Godfather dialogue`, async t => {
    const f = fixture(t), { player } = f;
    const quest = require('../plugins/quests/QuestRuntime').getRegisteredQuests().find(q => q.key === 'fairytale_ii_cure_a_queen');
    const stage = studied ? 30 : 20, certificate = core.ItemIdentifiers.NUFFS_CERTIFICATE;
    quest.setStage(player, stage);
    player.setAttribute('quest.fairytale-ii-cure-a-queen:certificate-studied', studied ? 1 : 0);
    core.RegionManager.init(); core.RegionManager.loadMapFiles(3222, 3218);
    player.setLocation(new core.Location(3222, 3218)); player.needsPlacement = false;
    const npc = PM.spawnNpc({ id: core.NpcIdentifiers.FAIRY_GODFATHER, x: 3223, y: 3218, z: 0,
      owner: player, ownerOnly: true, wanderRadius: 0 });
    t.after(() => PM.removeNpc(npc));
    const inventory = player.getInventory(); inventory.add(new core.Item(certificate));
    const packet = { type: 'item_on_npc', targetIndex: npc.getIndex(), itemId: certificate,
      slot: inventory.getSlotForItemId(certificate), widgetId: 149 << 16 };
    const use = async () => {
      await f.connection.dispatch([packet]); f.connection.processTurnPackets();
      for (let tick = 0; tick < 8; tick++) {
        core.TaskManager.processWalkTo(player.getIndex()); player.getMovementQueue().process();
      }
    };
    await use();
    assert.ok(player.getDialogueManager().getCurrent(), 'native certificate Use opens its canonical conversation');
    player.closeInterruptibleInterfaces(); await nextLine(f);
    assert.equal(player.getDialogueManager().getCurrent(), undefined, 'stale Continue cannot resume the cancelled use');
    await use();
    const lines = [];
    for (let n = 0; n < 8 && player.getDialogueManager().getCurrent(); n++) {
      lines.push(player.getDialogueManager().getCurrent().getText().replace(/\s+/g, ' '));
      await nextLine(f);
    }
    assert.deepEqual(lines, studied ? [
      // The certificate's own box first (FairyTale2 tick 433).
      'You show the certificate to the Godfather.',
      'Do you know what these strange marks mean?',
      'For why you show-a me dat? Eez very nice to see yous learning to draw! Bravo!',
    ] : ['For why you show-a me dat? I-a busy fairy! I donn-a have time for nonsense!']);
    assert.equal(player.getDialogueManager().getCurrent(), undefined);
    assert.equal(inventory.getAmount(certificate), 1, 'showing the certificate does not consume it');
    assert.equal(quest.getStage(player), stage);
    assert.equal(player.getAttribute('quest.fairytale-ii-cure-a-queen:certificate-studied'), studied ? 1 : 0);
    inventory.deleteNumber(certificate, 1);
    await use();
    assert.equal(player.getDialogueManager().getCurrent(), undefined, 'native Use without the certificate cannot start a conversation');
  });
}

function documentPackets(f, t) {
  const { decodeClientPackets } = require('../dist/net/protocol/ClientProtocol');
  const { ClientPacketId } = require('../dist/net/protocol/NativeClientPackets');
  const sender = f.player.getPacketSender(), calls = [];
  for (const [method, tag] of [['sendClientScript', 'script'], ['sendInterface', 'open']]) {
    const original = sender[method];
    t.mock.method(sender, method, function (...args) { calls.push([tag, ...args]); return original.apply(this, args); });
  }
  async function input(bytes) {
    await f.connection.dispatch(decodeClientPackets(bytes)); f.connection.processTurnPackets();
  }
  return {
    calls,
    async certificate(action) {
      const itemId = core.ItemIdentifiers.NUFFS_CERTIFICATE;
      // Cache inventory actions Read/Study use widget ops2/3 (script7779/enum4303).
      const frame = Buffer.alloc(9); frame[0] = action === 'Read' ? ClientPacketId.IF_BUTTON2 : ClientPacketId.IF_BUTTON3;
      frame.writeInt32BE(149 << 16, 1);
      frame.writeUInt16BE(Math.max(0, f.player.getInventory().getSlotForItemId(itemId)), 5);
      frame.writeUInt16BE(itemId, 7);
      await input(frame);
    },
    close: () => input(Buffer.from([ClientPacketId.IF_CLOSE])),
    mounted: () => sender.getSubInterfaceAt((161 << 16) | 16)?.groupId,
  };
}

for (const stage of [20, 90]) {
  test(`Fairytale II native Read/Study at stage ${stage} preserves documents and progress across close/reopen`, async t => {
    const f = fixture(t), { player } = f, doc = documentPackets(f, t);
    const quest = require('../plugins/quests/QuestRuntime').getRegisteredQuests().find(q => q.key === 'fairytale_ii_cure_a_queen');
    const certificate = core.ItemIdentifiers.NUFFS_CERTIFICATE, inventory = player.getInventory();
    assert.deepEqual(core.CacheDefinitions.getItem(certificate).inventoryActions.slice(0, 2), ['Read', 'Study']);
    quest.setStage(player, stage); inventory.add(new core.Item(certificate));
    await doc.certificate('Read');
    assert.equal(player.getInterfaceId(), 423); assert.equal(doc.mounted(), 423);
    assert.deepEqual(doc.calls.slice(-2), [['script', 2524, -1, -1], ['open', 423]]);
    assert.equal(quest.getStage(player), stage);
    assert.equal(player.getAttribute('quest.fairytale-ii-cure-a-queen:certificate-studied') ?? 0, 0);
    await doc.close(); assert.equal(player.getInterfaceId(), -1); assert.equal(doc.mounted(), undefined);
    await doc.certificate('Read'); assert.equal(doc.mounted(), 423);
    await doc.certificate('Study');
    assert.equal(player.getInterfaceId(), 424); assert.equal(doc.mounted(), 424);
    assert.deepEqual(doc.calls.slice(-2), [['script', 2524, 4269835, 100], ['open', 424]]);
    // Study sets 2336 only; 30 is the grotto sweep's (FairyTale2 306, 365).
    assert.equal(quest.getStage(player), stage);
    assert.equal(player.getPacketSender().getVarbit(2336), 1);
    assert.equal(inventory.getAmount(certificate), 1);
    await doc.close(); await doc.close(); await doc.certificate('Read');
    assert.equal(doc.mounted(), 423, 'Read turns back to the front after Study');
    assert.equal(player.getAttribute('quest.fairytale-ii-cure-a-queen:certificate-studied'), 1);
    await doc.close(); inventory.deleteNumber(certificate, 1);
    const count = doc.calls.length; await doc.certificate('Study');
    assert.equal(doc.calls.length, count, 'a stale item action cannot reopen a document');
    assert.equal(quest.getStage(player), stage);
  });
}

test('Fairytale II native Rune temple sign opens its document only after studying and can reopen', async t => {
  const f = fixture(t), { player } = f, doc = documentPackets(f, t);
  const messages = [], sendMessage = player.sendMessage;
  t.mock.method(player, 'sendMessage', function (text, ...args) { messages.push(text); return sendMessage.call(this, text, ...args); });
  const quest = require('../plugins/quests/QuestRuntime').getRegisteredQuests().find(q => q.key === 'fairytale_ii_cure_a_queen');
  core.RegionManager.init(); core.RegionManager.loadMapFiles(2409, 4369);
  player.setLocation(new core.Location(2409, 4370)); player.setNeedsPlacement(false);
  quest.setStage(player, 20);
  const read = async () => {
    await f.connection.dispatch([{ type: 'object_option', id: 16307, x: 2409, y: 4369, clickType: 1 }]);
    f.connection.processTurnPackets();
    // A straight wall decoration is read from its own tile (182d39eab), so the player steps onto
    // the sign first; each tick is a whole cycle, so the arrival check runs after the step.
    for (let tick = 0; tick < 4; tick++) {
      core.TaskManager.processWalkTo(player.getIndex()); player.getMovementQueue().process(); core.TaskManager.process();
    }
  };
  await read();
  assert.ok(messages.includes('The strange markings on the sign mean nothing to you yet.'), 'native map-object action reaches the sign owner');
  assert.equal(doc.mounted(), undefined); assert.equal(player.getPacketSender().getVarbit(2338), 0);
  player.getInventory().add(new core.Item(core.ItemIdentifiers.NUFFS_CERTIFICATE));
  await doc.certificate('Study'); await doc.close();
  await read();
  assert.equal(player.getInterfaceId(), 425); assert.equal(doc.mounted(), 425);
  assert.deepEqual(doc.calls.slice(-2), [['script', 2524, -1, -1], ['open', 425]]);
  // Neither the sign nor Study moves the stage (FairyTale2 365, 739).
  assert.equal(player.getPacketSender().getVarbit(2338), 4); assert.equal(quest.getStage(player), 20);
  await doc.close(); assert.equal(doc.mounted(), undefined);
  await read(); assert.equal(doc.mounted(), 425);
  assert.equal(player.getInventory().getAmount(core.ItemIdentifiers.NUFFS_CERTIFICATE), 1);
});

test('Fairytale I Tanglefoot lair gate and Nature Spirit treat wielded magic secateurs as owned', t => {
  const { player } = fixture(t), { MAGIC_SECATEURS, SECATEURS } = core.ItemIdentifiers;
  const quest = require('../plugins/quests/QuestRuntime').getRegisteredQuests().find(entry => entry.key === 'fairytale_i_growing_pains');
  quest.setStage(player, 70);
  const gap = { x: 2397, y: 4379, z: 0 };
  const enter = () => {
    player.closeInterruptibleInterfaces();
    player.setLocation(new core.Location(gap.x + 1, gap.y, 0));
    // emitObjectInteraction ignores events without an `object`; a stub with a definition skips the cache lookup.
    const objectId = core.ObjectIdentifiers.A_GAP_THROUGH_THE_WALL, definition = { getName: () => 'A gap through the wall', getInteractions: () => [] };
    const handled = PM.emitObjectInteraction({ player, object: { getId: () => objectId, getDefinition: () => definition },
      objectId, definition, location: gap, clickType: 1, handled: false });
    assert.equal(handled, true, 'the quest claims the gap click');
    return player.getDialogueManager().getCurrent()?.getText();
  };
  assert.match(enter(), /^I'm afraid nobody is allowed in there/, 'without the secateurs the gatekeeper refuses');
  player.getInventory().add(new core.Item(MAGIC_SECATEURS));
  assert.match(enter(), /^I've received orders to let you through/, 'carried secateurs let the player in');
  player.getInventory().deleteNumber(MAGIC_SECATEURS, 1);
  player.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(MAGIC_SECATEURS));
  assert.match(enter(), /^I've received orders to let you through/, 'wielded secateurs let the player in');
  // The blessing: "Then let us begin..." starts the scene on its continue, and the transcript's
  // enchant action six ticks later (FairyTale1 ticks 3265-3271) gives the pair.
  const spirit = core.NPC.create(core.NpcIdentifiers.NATURE_SPIRIT, new core.Location(gap.x, gap.y + 2, 0));
  const enchant = () => {
    const line = { player, npc: spirit, npcId: core.NpcIdentifiers.NATURE_SPIRIT, pages: [{ page: 'Fairytale I - Growing Pains' }],
      step: { speaker: 'Nature Spirit' }, text: 'Then let us begin...' };
    PM.emitCustomEvent('npc-dialogue:line', line);
    line.after();
    const action = { player, npcId: core.NpcIdentifiers.NATURE_SPIRIT, stepId: 'JQyqMZ', handled: false };
    PM.emitCustomEvent('npc-dialogue:action', action);
    assert.equal(action.handled, true);
    assert.equal(action.end, true, 'the chat closes for the six-tick scene');
    for (let n = 0; n < 6; n++) core.TaskManager.process();
    assert.equal(player.getMovementQueue().isMovementBlocked(), false, 'the scene releases the player');
    player.closeInterruptibleInterfaces();
  };
  enchant();
  assert.equal(player.getInventory().getAmount(MAGIC_SECATEURS), 0, 'a wielded pair is not duplicated by the Nature Spirit');
  player.getEquipment().setItem(core.Equipment.WEAPON_SLOT, null);
  player.setAttribute(NATURE_ITEMS_ATTRIBUTE, '1,2,3');
  for (const id of [SECATEURS, core.ItemIdentifiers.WHITE_BERRIES, core.ItemIdentifiers.MORT_MYRE_PEAR, core.ItemIdentifiers.MORT_MYRE_STEM]) {
    player.getInventory().add(new core.Item(id));
  }
  enchant();
  assert.equal(player.getInventory().getAmount(MAGIC_SECATEURS), 1, 'a lost pair is enchanted again from the components');
  assert.equal(player.getInventory().getAmount(SECATEURS), 0);
});

// The banquet uses real Player/NPC/PrivateArea/TaskManager and native object,
// Talk-to and Continue producers. No gameplay server or fabricated dialogue runner.
const RFD_FEAST_PENDING = 'recipe-for-disaster:feast-pending';
const RFD_FEAST_SEEN = 'recipe-for-disaster:feast-seen';
function rfdOldSave() {
  const { JsonPlayerPersistence } = require('../plugins/persistence/JsonPlayerPersistence.plugin');
  const codec = new JsonPlayerPersistence();
  // Produced by the pre-feast quest through a native ingredient handover and PlayerSave.
  const json = require('node:fs').readFileSync(path.join(__dirname, 'fixtures/rfd-opening-pre-feast-save.json'), 'utf8');
  const save = codec.hydratePlayerSave(JSON.parse(json, codec.reviver.bind(codec)));
  assert.equal(Object.hasOwn(save.attributes, RFD_FEAST_PENDING), false);
  assert.equal(Object.hasOwn(save.attributes, RFD_FEAST_SEEN), false);
  return { save, codec };
}
function rfdSavedProgress(player) {
  const { PlayerSave } = require('../dist/game/entity/impl/player/persistence/PlayerSave');
  const save = PlayerSave.fromPlayer(player);
  return JSON.stringify({
    attributes: Object.fromEntries(Object.entries(save.attributes).filter(([key]) =>
      (key.startsWith('recipe-for-disaster:') || key === 'quest.recipe_for_disaster.stage' || key === 'quest.points')
      && key !== RFD_FEAST_PENDING && key !== RFD_FEAST_SEEN)),
    inventory: save.inventory,
  });
}
async function rfdCookTalk(f) {
  f.player.closeInterruptibleInterfaces();
  f.player.setLocation(new core.Location(3209,3215));
  f.player.setNeedsPlacement(false);
  await f.connection.dispatch([{ type: 'npc_option', index: f.npc.getIndex(), clickType: 1 }]);
  f.connection.processTurnPackets(); f.tick(3);
  return f.player.getDialogueManager().getCurrent()?.getText();
}
function rfdFeastFixture(t, { historical = false, selim = false } = {}) {
  const f = fixture(t), { player } = f;
  core.RegionManager.init();
  player.setIndex(player.getIndex() % 2000); // Native player sync has an eleven-bit local index.
  player.getSession().setPlayer(player);
  f.nativeFrames = [];
  const send = player.getSession().sendClientPacket;
  t.mock.method(player.getSession(), 'sendClientPacket', function(packet) {
    f.nativeFrames.push(packet);
    return send.call(this, packet);
  });
  const quests = require('../plugins/quests/QuestRuntime').getRegisteredQuests();
  f.quest = quests.find(q => q.key === 'recipe_for_disaster');
  const cooks = quests.find(q => q.key === 'cooks_assistant');
  cooks.setStage(player, cooks.completionValue);
  if (selim) {
    const bcs = quests.find(q => q.key === 'beneath_cursed_sands');
    bcs.setStage(player, bcs.completionValue);
  }
  f.quest.setStage(player, historical ? 4 : 1);
  player.setLocation(new core.Location(3209, 3215));
  f.npc = core.NPC.create(core.CacheDefinitions.getNpcId('cook'), new core.Location(3208, 3215));
  core.World.getNpcs().add(f.npc);
  f.effects = [];
  const spawn = PM.spawnNpc;
  t.mock.method(PM, 'spawnNpc', function(definition, ...args) {
    const npc = spawn.call(this, definition, ...args);
    if (npc && definition.owner === player) {
      for (const method of ['performAnimation', 'performGraphic', 'setBaseAnimations', 'exactMove', 'forceChat']) {
        const original = npc[method];
        t.mock.method(npc, method, function(...values) {
          f.effects.push({ id: npc.getId(), method, values, tick: core.World.processCycle });
          return original.apply(this, values);
        });
      }
    }
    return npc;
  });
  const cycle = core.World.processCycle;
  f.owned = () => {
    const result = [];
    core.World.getNpcs().forEach(npc => { if (npc.getOwner?.() === player) result.push(npc); });
    return result;
  };
  f.tick = (count = 1) => {
    for (let n = 0; n < count; n++) {
      ++core.World.processCycle;
      player.getArea()?.process(player);
      core.TaskManager.processWalkTo(player.getIndex());
      for (const npc of f.owned()) npc.getMovementQueue().process();
      player.getMovementQueue().process();
      core.TaskManager.process();
      const npcs = f.owned();
      core.World.updateLocalNpcs(player, npcs);
      player.getSession().flush(core.World.getProcessCycle());
      for (const npc of npcs) { npc.resetUpdating(); npc.setNeedsPlacement(false); }
      player.setNeedsPlacement(false);
    }
  };
  f.click = async (id, x, y, clickType = 1) => {
    await f.connection.dispatch([{ type: 'object_option', id, x, y, clickType }]);
    f.connection.processTurnPackets();
    f.tick(5);
  };
  f.enter = async () => {
    player.closeInterruptibleInterfaces();
    player.setLocation(new core.Location(3214, 3221));
    await f.click(12349, 3213, 3221);
    f.tick(2);
  };
  t.after(() => {
    PM.emitPlayerLogout({ player, username: player.getUsername() });
    for (const npc of f.owned()) PM.removeNpc(npc);
    core.World.getNpcs().remove(f.npc);
    core.World.processCycle = cycle;
  });
  return f;
}
async function rfdHandover(f, { closeScroll = true } = {}) {
  for (const id of [core.ItemIdentifiers.EYE_OF_NEWT, core.ItemIdentifiers.GREENMANS_ALE,
    core.ItemIdentifiers.ROTTEN_TOMATO, core.ItemIdentifiers.DIRTY_BLAST]) f.player.getInventory().add(new core.Item(id));
  await f.connection.dispatch([{ type: 'npc_option', index: f.npc.getIndex(), clickType: 1 }]);
  f.connection.processTurnPackets();
  for (let n = 0; n < 5; n++) {
    core.TaskManager.processWalkTo(f.player.getIndex()); f.player.getMovementQueue().process();
  }
  for (let n = 0; n < 12 && f.quest.getStage(f.player) < 4; n++) await nextLine(f);
  assert.equal(f.quest.getStage(f.player), 4, `the native Cook conversation accepts the ingredients: ${JSON.stringify({current:f.player.getDialogueManager().getCurrent()?.getText?.(),prompt:MultiChatboxPrompt.getPending(f.player),location:f.player.getLocation()})}`);
  // The scroll is up (RFD-Start tick 354); closing it brings the Cook's next line (tick 364).
  if (closeScroll) f.player.closeInterruptibleInterfaces();
}
async function finishRfdFeast(f) {
  const lines = [];
  for (let n = 0; n < 400 && f.player.getAttribute(RFD_FEAST_PENDING); n++) {
    const text = f.player.getDialogueManager().getCurrent()?.getText?.()?.replace(/\s+/g, ' ');
    if (text && text !== lines.at(-1)) {
      lines.push(text);
      // Live holds the Continue back: clicking it neither skips nor stops the scene.
      if (lines.length === 2) await nextLine(f);
    }
    f.tick();
  }
  assert.equal(f.player.getAttribute(RFD_FEAST_PENDING), false, `the timed feast completes: ${JSON.stringify({last:lines.slice(-4),current:f.player.getDialogueManager().getCurrent()?.constructor.name, area:!!f.player.getPrivateArea()})}`);
  f.tick(5); // The fade back in and the cutscene's release (capture ticks 745 and 748).
  return lines;
}

test("RFD hand-in opens Another Cook's Quest's scroll before the feast, and the Cook goes on once it closes", async t => {
  const f = rfdFeastFixture(t), { player } = f, sender = player.getPacketSender();
  const sent = [];
  for (const method of ['sendString', 'sendItemOnInterfaces', 'sendInterfacePosition', 'sendInterface', 'sendJingle', 'sendMessage']) {
    const target = method === 'sendMessage' ? player : sender, original = target[method];
    t.mock.method(target, method, function(...values) { sent.push([method, ...values]); return original.apply(this, values); });
  }
  await rfdHandover(f, { closeScroll: false });
  // RFD-Start tick 354, all on the hand-in's tick.
  const uid = (child) => (153 << 16) | child;
  assert.equal(player.getInterfaceId(), 153, 'the completion scroll is up');
  assert.equal(sender.getChatboxGroupId(), -1, 'the chat closed for it');
  assert.ok(sent.some(([m, id]) => m === 'sendJingle' && id === 152));
  assert.ok(sent.some(([m, text, id]) => m === 'sendString' && id === uid(4) && text === 'You have assisted the Lumbridge Cook... again!'));
  assert.ok(sent.some(([m, id, item, zoom]) => m === 'sendItemOnInterfaces' && id === uid(5) && item === core.ItemIdentifiers.CHEFS_HAT && zoom === 400));
  assert.ok(sent.some(([m, id, x, y]) => m === 'sendInterfacePosition' && id === uid(5) && x === 78 && y === 128));
  assert.deepEqual(sent.filter(([m, , id]) => m === 'sendString' && id >= uid(9) && id <= uid(15)).map(([, text]) => text),
    ['1 Quest Point', 'An invitation to the most', 'amazing feast you will ever', 'see!', '', '', '']);
  const prompt = "Honestly, you must go and look at the amazing feast that's been prepared!";
  assert.equal(sent.some(([m, text]) => m === 'sendMessage' && text === prompt), false, 'the Cook waits for the scroll');
  // Tick 363: its close button; tick 364: the Cook's line and the game message.
  await f.connection.dispatch([{ type: 'widget_action', widgetId: uid(16), groupId: 153, childId: 16, slot: -1, buttonNum: 1 }]);
  f.connection.processTurnPackets(); f.tick();
  assert.notEqual(player.getInterfaceId(), 153);
  assert.match(player.getDialogueManager().getCurrent()?.getText?.() ?? '', /^You absolutely MUST go through into the dining room/);
  assert.equal(sent.filter(([m, text]) => m === 'sendMessage' && text === prompt).length, 1);
  assert.equal(player.getAttribute(RFD_FEAST_PENDING), true);
});

test("RFD council portraits over real packets: only an open one answers, and every way out ends busy", async t => {
  const f = rfdFeastFixture(t), { player } = f, sender = player.getPacketSender();
  f.quest.setStage(player, 4);
  player.setAttribute(RFD_FEAST_PENDING, false);
  player.setAttribute(RFD_FEAST_SEEN, true);
  const BUSY = 12393, TITLE = (119 << 16) | 5, FLOATER = (161 << 16) | 18;
  let busy = 0, title = null;
  const sendVarbit = sender.sendVarbit, sendString = sender.sendString;
  t.mock.method(sender, 'sendVarbit', function(id, value) { if (id === BUSY) busy = value; return sendVarbit.apply(this, arguments); });
  t.mock.method(sender, 'sendString', function(text, id) { if (id === TITLE) title = text; return sendString.apply(this, arguments); });
  const button = async (widgetId, slot = -1, buttonNum = 1) => {
    await f.connection.dispatch([{ type: 'widget_action', widgetId, groupId: widgetId >>> 16, childId: widgetId & 65535, slot, buttonNum }]);
    f.connection.processTurnPackets(); f.tick();
  };
  const pick = async (slot) => {
    await f.connection.dispatch([{ type: 'dialogue_continue', widgetId: (119 << 16) | 6, childIndex: slot }]);
    f.connection.processTurnPackets(); f.tick();
  };
  const PARENT = '<col=7f0000>Recipe for Disaster</col>';
  const openPortraits = async () => {
    await button((399 << 16) | 7, 106, 2);
    assert.equal(title, PARENT);
    assert.equal(busy, 1, 'busy while the player chooses');
  };
  await openPortraits();
  for (const slot of [-1, 8, 65535]) await pick(slot);
  assert.equal(title, PARENT, 'no such portrait');
  assert.equal(busy, 1);
  await pick(4);
  assert.equal(title, '<col=7f0000>Recipe for Disaster - Evil Dave</col>');
  assert.equal(busy, 0, 'the choice');
  for (const [child, name] of [[8, 'close button'], [9, 'switch button']]) {
    await openPortraits();
    await button((119 << 16) | child);
    assert.equal(busy, 0, name);
    assert.equal(sender.isSubInterfaceOpen(119), false, name);
    await pick(0);
    assert.equal(title, PARENT, `a click after the ${name} opens nothing`);
  }
  // An overlay, as live mounts it: a walk, an interface close and a click on an NPC leave it open and answering.
  const spot = player.getLocation().clone();
  for (const [name, packet] of [
    ['a walk', { type: 'move', worldX: spot.getX(), worldY: spot.getY() + 1, modifierFlags: 0 }],
    ['interface_close', { type: 'interface_close' }],
    ['an NPC click', { type: 'npc_option', index: f.npc.getIndex(), clickType: 1 }],
  ]) {
    await openPortraits();
    await f.connection.dispatch([packet]);
    f.connection.processTurnPackets(); f.tick();
    assert.equal(sender.isSubInterfaceOpen(119), true, name);
    assert.equal(busy, 1, name);
    await pick(4);
    assert.equal(title, '<col=7f0000>Recipe for Disaster - Evil Dave</col>', name);
    assert.equal(busy, 0, name);
    player.closeInterruptibleInterfaces();
  }
  await openPortraits();
  await button(core.CacheDefinitions.getComponentId('orbs:worldmap'), -1, 2);
  assert.equal(sender.getSubInterfaceAt(FLOATER)?.groupId, 595, 'the world map takes the floater');
  assert.equal(busy, 0, 'the world map replaces it');
  sender.closeWorldMap();
  await openPortraits();
  await button((399 << 16) | 7, 106, 1);
  assert.equal(busy, 0, 'the overview replaces it');
  await openPortraits();
  PM.emitCommand({ player, base: 'staff', raw: 'staff', parts: ['staff'], handled: false });
  assert.match(title, /Online staff/);
  assert.equal(busy, 0, "::staff's journal replaces it");
  await pick(0);
  assert.match(title, /Online staff/, 'and its lines answer no portrait click');
});

test("RFD quest list row: the journal replaces an open chat or scroll, and waits for a held box", async t => {
  const f = rfdFeastFixture(t), { player } = f, sender = player.getPacketSender();
  const row = async (slot = 106, buttonNum = 2) => {
    await f.connection.dispatch([{ type: 'widget_action', widgetId: (399 << 16) | 7, groupId: 399, childId: 7, slot, buttonNum }]);
    f.connection.processTurnPackets(); f.tick();
  };
  // A talk with the Cook (rsprox 243/930086 ticks 115 and 738).
  await rfdCookTalk(f);
  assert.ok(sender.getChatboxGroupId() >= 0, 'the talk is open');
  await row();
  assert.equal(sender.getChatboxGroupId(), -1, 'the talk closes');
  assert.equal(sender.isSubInterfaceOpen(119), true);
  assert.equal(player.getDialogueManager().getCurrent(), undefined);
  // View info does the same.
  await rfdCookTalk(f);
  await row(106, 1);
  assert.equal(sender.getChatboxGroupId(), -1);
  assert.equal(sender.isSubInterfaceOpen(782), true);
  // A held scene box keeps the click out (rsprox 241/1001440 ticks 879-882).
  player.closeInterruptibleInterfaces();
  sender.sendChatboxInterface(193);
  sender.sendInterfaceFlagsRange(193 << 16, -1, -1, 0);
  await row();
  assert.equal(sender.getChatboxGroupId(), 193, 'the box stays');
  assert.equal(sender.isSubInterfaceOpen(119), false, 'and no journal opens');
  player.closeInterruptibleInterfaces();
  // The hand-in scroll: it closes, and the Cook's line plays beside the journal (241/911429 tick 249).
  await rfdHandover(f, { closeScroll: false });
  assert.equal(player.getInterfaceId(), 153);
  await row();
  assert.notEqual(player.getInterfaceId(), 153, 'the scroll closes');
  assert.equal(sender.isSubInterfaceOpen(119), true);
  assert.match(player.getDialogueManager().getCurrent()?.getText?.() ?? '', /^You absolutely MUST go through into the dining room/);
});

test("RFD start: the Cook goes on after \"Angry! It makes me angry!\" and still asks for help", async t => {
  const f = rfdFeastFixture(t), { player } = f;
  f.quest.setStage(player, 0);
  player.getSkillManager().setCurrentLevel(core.Skill.COOKING, 99);
  await rfdCookTalk(f);
  const said = [];
  for (let n = 0; n < 90 && f.quest.getStage(player) === 0; n++) {
    const menu = MultiChatboxPrompt.getPending(player);
    if (menu) {
      const slot = ['Do you have any other quests for me?', 'Angry! It makes me angry!', 'What seems to be the problem?', 'Yes.']
        .map((option) => menu.options.indexOf(option) + 1).find((index) => index > 0);
      assert.ok(slot, `an expected menu: ${menu.options}`);
      await f.connection.dispatch([{ type: 'dialogue_continue', widgetId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: slot }]);
      f.connection.processTurnPackets();
    } else {
      const text = player.getDialogueManager().getCurrent()?.getText?.();
      assert.ok(text, `the conversation is still going after: ${said.slice(-2)}`);
      said.push(text);
      await nextLine(f);
    }
    f.tick();
  }
  // RFD-Start: "GRRRR! ..." then "I needed to test you ...".
  const angry = said.findIndex((text) => text.startsWith('GRRRR!'));
  assert.ok(angry >= 0);
  assert.equal(said[angry + 1], 'I needed to test you and see if I could trust you...');
  assert.equal(f.quest.getStage(player), 1, 'the quest starts from this branch too');
});

test('RFD first dining entry plays the feast on the capture\'s ticks and freezes the owned council', async t => {
  const capture = require('./fixtures/rfd-feast-capture.json');
  const f = rfdFeastFixture(t, { selim: true }), { player } = f;
  const points = Number(player.getAttribute('quest.points')) || 0;
  await rfdHandover(f);
  assert.equal(player.getAttribute(RFD_FEAST_PENDING), true);
  assert.equal(player.getAttribute('quest.points'), points + 1);
  assert.equal(player.getPacketSender().getVarbit(1850), 2, 'the pre-feast chest and finale portal stay hidden');
  const sender = player.getPacketSender();
  const seen = { camera: [], chat: [], history: [], overhead: [], resets: 0 };
  for (const [method, kind] of [['sendCameraMoveTo', 'moveto'], ['sendCameraLookAt', 'lookat']]) {
    const original = sender[method];
    t.mock.method(sender, method, function(x, y, height, motion) {
      seen.camera.push([core.World.processCycle, kind, x, y, height, motion.rate, motion.rate2]);
      return original.apply(this, arguments);
    });
  }
  const reset = sender.sendCameraReset;
  t.mock.method(sender, 'sendCameraReset', function() { seen.resets++; return reset.apply(this, arguments); });
  const sendString = sender.sendString;
  t.mock.method(sender, 'sendString', function(text, uid) {
    if (uid === ((231 << 16) | 6) || uid === ((217 << 16) | 6)) seen.chat.push([core.World.processCycle, text]);
    return sendString.apply(this, arguments);
  });
  const typed = sender.sendTypedMessage;
  t.mock.method(sender, 'sendTypedMessage', function(type, text) {
    if (String(text).includes('|')) seen.history.push([core.World.processCycle, text]);
    return typed.apply(this, arguments);
  });
  const forceChat = player.forceChat;
  t.mock.method(player, 'forceChat', function(text) { seen.overhead.push([core.World.processCycle, text]); return forceChat.apply(this, arguments); });
  // World.process order: tasks first, then NPCs and players move, so a scripted walk steps that tick.
  const tiles = new Map();
  f.tick = (count = 1) => {
    for (let n = 0; n < count; n++) {
      ++core.World.processCycle;
      core.TaskManager.process();
      player.getArea()?.process(player);
      core.TaskManager.processWalkTo(player.getIndex());
      for (const npc of f.owned()) npc.getMovementQueue().process();
      player.getMovementQueue().process();
      const npcs = f.owned();
      core.World.updateLocalNpcs(player, npcs);
      player.getSession().flush(core.World.getProcessCycle());
      for (const npc of npcs) { npc.resetUpdating(); npc.setNeedsPlacement(false); }
      player.setNeedsPlacement(false);
      tiles.set(core.World.processCycle, [player.getLocation().getX(), player.getLocation().getY()]);
    }
  };
  await f.enter();
  const scene = player.getPrivateArea();
  assert.ok(scene, 'real dining-door dispatch creates a private feast');
  assert.equal(player.getNpcTransformationId(), 5264, 'the player plays the late Awowogei');
  const actors = f.owned();
  core.World.updateLocalNpcs(player, actors);
  assert.ok(player.getLocalNpcs().some(npc => npc.getId() === core.NpcIdentifiers.DUKE_HORACIO));
  const stranger = fixture(t).player;
  stranger.setLocation(player.getLocation().clone());
  core.World.updateLocalNpcs(stranger, actors);
  assert.equal(stranger.getLocalNpcs().length, 0, 'the feast cast is private to its owner');
  const lines = await finishRfdFeast(f);

  // Every camera move, chat box, history line and overhead lands on the capture's tick (its first
  // camera move, capture tick 407, anchors the clock).
  const start = seen.camera[0][0] - 407;
  const ticked = rows => rows.map(([tick, ...rest]) => [tick - start, ...rest]);
  assert.deepEqual(ticked(seen.camera), capture.camera, 'the captured camera, move for move');
  const name = player.getDisplayName();
  const live = text => text.replace('<player>', name);
  assert.deepEqual(ticked(seen.chat), capture.chat.map(([tick, text]) => [tick, live(text)]), 'the captured chat boxes');
  assert.deepEqual(ticked(seen.history), capture.history.map(([tick, text]) => [tick, live(text)]),
    'only the lines live logs reach the chat history');
  const overheads = [...seen.overhead, ...f.effects.filter(e => e.method === 'forceChat').map(e => [e.tick, e.values[0]])]
    .sort((a, b) => a[0] - b[0] || capture.overhead.findIndex(([, text]) => text === a[1]) - capture.overhead.findIndex(([, text]) => text === b[1]));
  assert.deepEqual(ticked(overheads), capture.overhead, 'the captured overheads');
  assert.equal(lines.length, capture.chat.length);
  // Where the capture has the player: in the doorway as the monkey, run in and kicked back to his
  // seat, then walked in as themselves and pushed aside for the Culinaromancer.
  for (const [at, x, y] of [[406, 1869, 5348], [543, 1865, 5352], [555, 1866, 5350], [557, 1866, 5349],
    [564, 1866, 5351], [570, 1866, 5345], [573, 1861, 5339], [640, 1861, 5342], [652, 1861, 5351],
    [656, 1862, 5352], [661, 1864, 5354]]) {
    assert.deepEqual(tiles.get(at + start), [x, y], `the player's tile at capture tick ${at}`);
  }

  assert.ok(seen.resets > 0, 'the camera comes back to the player when the feast ends');
  assert.deepEqual([player.getLocation().getX(), player.getLocation().getY()], [1866, 5348],
    'the feast leaves the player on live\'s 1866,5324, in this room 24 tiles north');
  assert.equal(player.getNpcTransformationId(), -1);
  assert.ok(rfdFrozenRoomLocs(player).some(([gameval]) => gameval === '100_rings_froze'),
    'the Culinaromancer is ringed once time is frozen');
  assert.equal(!!player.getPrivateArea(), false);
  assert.equal(player.getMovementQueue().isMovementBlocked(), false);
  assert.equal(player.isUntargetable(), false);
  assert.equal(player.getPacketSender().getVarbit(1850), 3);
  for (const varbit of [1858, 1859, 1860, 1861, 1862, 1863, 1864, 1865, 1866]) {
    assert.equal(player.getPacketSender().getVarbit(varbit), 1, `guest visibility varbit ${varbit}`);
  }
  assert.equal(player.getAttribute('quest.points'), points + 1, 'the feast does not award another opening point');
  for (const [id, freeze] of [[3390,3376],[3389,3373],[3391,3388],[3392,3384],[3393,3361],
    [3394,3367],[3395,3370],[3396,3392],[3398,3380],[3400,3364]]) {
    assert.ok(f.effects.some(e => e.id === id && e.method === 'performAnimation' && e.values[0].getId() === freeze), `model-specific freeze ${id}`);
  }
  for (const seq of [2105, 710]) assert.ok(f.effects.some(e => e.id === 11891 && e.method === 'performAnimation' && e.values[0].getId() === seq), `Aris ${seq}`);
  assert.ok(f.effects.some(e => e.id === 11561 && e.method === 'performGraphic' && e.values[0].getId() === 111), 'Selim is teleported away');
  assert.ok(f.nativeFrames.some(packet => packet[0] === 21 && packet.length > 12), 'actual PlayerSession emits the visible cast in native NPC_INFO');
  assert.ok(f.owned().some(npc => npc.getId() === 4849), 'the Culinaromancer remains visibly frozen');
  const frozenAris = f.owned().find(npc => npc.getId() === 4847);
  assert.ok(frozenAris, 'the frozen room has live\'s multinpc Aris 4847');
  assert.equal(frozenAris.getContentId(player), 11890, 'shown as Aris 11890 while varbit 1850 = 3');
  assert.ok(f.owned().filter(npc => npc.getId() !== 4847 && npc.getId() !== 4849).every(npc => npc.getBaseAnimationsForUpdate()?.length), 'the ordinary rescue IDs retain frozen poses');
  await f.enter();
  assert.equal(player.getPrivateArea(), null, 'repeat entry goes to the dormant room without replay');
  assert.equal(player.getAttribute('quest.points'), points + 1);
  assert.equal(player.getAttribute(RFD_FEAST_SEEN), true);
});

test('RFD feast without Beneath Cursed Sands welcomes Osman', async t => {
  const f = rfdFeastFixture(t);
  await rfdHandover(f);
  await f.enter();
  const lines = await finishRfdFeast(f);
  assert.ok(lines.includes('I welcome Osman, Spymaster for the Emir of Al Kharid.'), JSON.stringify(lines.slice(0, 3)));
  assert.ok(!lines.some(line => line.includes('Selim')));
  assert.ok(f.effects.some(e => e.id === core.NpcIdentifiers.OSMAN_4 && e.method === 'performAnimation' && e.values[0].getId() === 714));
});

test('RFD native feast selects Selim, cancels safely and resumes without repeating ingredients or rewards', async t => {
  const f = rfdFeastFixture(t, { selim: true }), { player } = f;
  await rfdHandover(f);
  const points = player.getAttribute('quest.points');
  await f.enter();
  const first = player.getPrivateArea();
  for (let n = 0; n < 30 && !/I welcome Selim/.test(player.getDialogueManager().getCurrent()?.getText?.() ?? ''); n++) f.tick();
  assert.match(player.getDialogueManager().getCurrent()?.getText(), /I welcome Selim/);
  await f.connection.dispatch([{ type: 'interface_close' }]); f.connection.processTurnPackets(); f.tick();
  assert.equal(!!player.getPrivateArea(), false);
  assert.equal(first.isDestroyed(), true);
  assert.equal(player.getAttribute(RFD_FEAST_PENDING), true);
  assert.equal(player.getAttribute(RFD_FEAST_SEEN), false);
  assert.equal(f.owned().length, 0);
  assert.deepEqual([player.getLocation().getX(), player.getLocation().getY()], [3214,3221]);
  await nextLine(f); f.tick(5);
  assert.equal(player.getAttribute(RFD_FEAST_PENDING), true, 'stale native Continue cannot complete an abandoned feast');
  await f.enter();
  const lines = await finishRfdFeast(f);
  assert.ok(lines.some(line => line.includes('I welcome Selim')));
  assert.ok(!lines.some(line => line.includes('I welcome Osman')));
  assert.equal(player.getAttribute('quest.points'), points);
  assert.equal(player.getInventory().getAmount(core.ItemIdentifiers.DIRTY_BLAST), 0);
});

test('RFD pending-feast Cook retalk invites entry across cancel and relog, then restores the later conversation', async t => {
  const f = rfdFeastFixture(t);
  await rfdHandover(f);
  const points = f.player.getAttribute('quest.points');
  assert.equal(await rfdCookTalk(f), "How's that banquet going?");
  const widgetId = (f.player.getPacketSender().getChatboxGroupId() << 16) | 5;
  await f.connection.dispatch([{ type: 'interface_close' }]); f.connection.processTurnPackets();
  await f.connection.dispatch([{ type: 'dialogue_continue', widgetId, childIndex: -1 }]);
  f.connection.processTurnPackets(); f.tick(2);
  assert.equal(f.player.getDialogueManager().getCurrent(), undefined);
  assert.equal(f.player.getAttribute(RFD_FEAST_PENDING), true, 'closing the reminder does not consume the feast');
  PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  const save = require('../dist/game/entity/impl/player/persistence/PlayerSave').PlayerSave.fromPlayer(f.player);
  const restored = rfdFeastFixture(t, { historical: true });
  save.applyToPlayer(restored.player);
  PM.emitCustomEvent('player:bootstrap-complete', { player: restored.player });
  assert.equal(await rfdCookTalk(restored), "How's that banquet going?", 'the saved pending handoff keeps the invitation');
  await nextLine(restored);
  assert.match(restored.player.getDialogueManager().getCurrent()?.getText(), /gone and looked at the feast/);
  await restored.enter(); await finishRfdFeast(restored);
  assert.equal(await rfdCookTalk(restored), 'Can we talk about what happened in the dining room?');
  assert.equal(restored.player.getAttribute('quest.points'), points);
  assert.equal(restored.player.getInventory().getAmount(core.ItemIdentifiers.DIRTY_BLAST), 0);
  const historical = rfdFeastFixture(t, { historical: true });
  historical.player.setAttribute('recipe-for-disaster:rescues', 17);
  assert.equal(await rfdCookTalk(historical), 'Can we talk about what happened in the dining room?',
    'opening-complete legacy saves retain their existing time-bubble conversation');
});

test('RFD historical stage4 saves retain their rescue progress and native Collect uses actual op3', async t => {
  const f = rfdFeastFixture(t, { historical: true }), { player } = f;
  player.setAttribute('recipe-for-disaster:rescues', 17);
  await f.enter();
  assert.equal(player.getPrivateArea(), null);
  assert.equal(player.getAttribute('recipe-for-disaster:rescues'), 17);
  assert.ok(!f.owned().some(npc => [3390,3394].includes(npc.getId())), 'rescued historical guests stay removed');
  player.setLocation(new core.Location(3218,9623));
  const parent = core.MapObjects.get(12308, new core.Location(3219,9623), null);
  assert.ok(parent, 'the cache provides the transformed chest parent');
  const definition = core.ObjectDefinition.forPlayer(parent.getId(), player);
  assert.equal(definition.getName(), 'Chest');
  assert.equal(definition.getActions()[2], 'Collect');
  await f.click(12309,3219,9623,3);
  assert.equal(player.getInterfaceId(),402,'native op3 reaches the existing GE collection box');
  player.closeInterruptibleInterfaces();
  await f.click(12309,3219,9623,2);
  assert.notEqual(player.getInterfaceId(),402,'blank op2 does not collect');
  await f.click(12309,3219,9623,1);
  assert.notEqual(player.getInterfaceId(),402,'Bank stays with the bank handler');
});

// The cache's frozen copy of the dining room (y 5314-5334) is the room after the feast: its white
// time-bubble walls, doorway barriers and the rings at the Culinaromancer's seat (issue 3839).
function rfdFrozenRoomLocs(player) {
  const name = id => core.CacheDefinitions.getObject(id)?.name;
  const ids = new Map(['hundred_portal_door1', 'hundred_portal_door2', 'hundred_portal_door3', '100_bubble3',
    '100_bubbleb3', '100_rings_froze'].map(gameval => [core.CacheDefinitions.getLocId(gameval), gameval]));
  return core.MapObjects.ownerObjectsInScene(player, 1852, 5334, 24)
    .filter(object => ids.has(object.getId()))
    .map(object => [ids.get(object.getId()), object.getLocation().getX(), object.getLocation().getY(), name(object.getId())]);
}

test('RFD kitchen door enters and leaves the same dining dimension as the large doors', async t => {
  const f = rfdFeastFixture(t, { historical: true }), { player } = f;
  player.setAttribute('recipe-for-disaster:rescues', 17);
  player.setLocation(new core.Location(3207, 3216));
  await f.click(core.CacheDefinitions.getLocId('hundred_lumbridge_door'), 3207, 3217);
  assert.deepEqual([player.getLocation().getX(), player.getLocation().getY()], [1861, 5341],
    'the kitchen door lands inside the dimension kitchen doorway');
  assert.equal(player.getPrivateArea(), null);
  assert.ok(f.owned().some(npc => npc.getId() === core.NpcIdentifiers.CULINAROMANCER_2), 'the frozen council is there');
  // The barrier drawn for this player stands in that doorway and blocks them, so it is what they click.
  await f.click(core.CacheDefinitions.getLocId('hundred_portal_door1'), 1861, 5340);
  assert.deepEqual([player.getLocation().getX(), player.getLocation().getY()], [3207, 3217],
    'the dimension kitchen door leads back into the Lumbridge kitchen');
  player.setLocation(new core.Location(3207, 3218));
  await f.click(core.CacheDefinitions.getLocId('hundred_lumbridge_door'), 3207, 3217);
  assert.ok(player.getLocation().getX() > 3000, 'from the real dining room the kitchen door still leads to the kitchen');
  // From that side it is an ordinary door, so it swung open (its open leaf is 1544): shut it again so
  // the next test finds the closed door.
  const open = [[3207, 3218], [3206, 3217], [3208, 3217], [3207, 3216]]
    .map(([x, y]) => core.MapObjects.get(core.ObjectIdentifiers.DOOR_31, new core.Location(x, y), null)).find(Boolean);
  assert.ok(open, 'the kitchen door opened');
  await f.click(open.getId(), open.getLocation().getX(), open.getLocation().getY());
  assert.ok(core.MapObjects.get(core.ObjectIdentifiers.DOOR_302, new core.Location(3207, 3217), null), 'and shut again');
});

test('RFD kitchen door is an ordinary door again once the quest is complete', async t => {
  const f = rfdFeastFixture(t, { historical: true }), { player } = f;
  f.quest.setStage(player, 5);
  player.setLocation(new core.Location(3207, 3216));
  await f.click(core.CacheDefinitions.getLocId('hundred_lumbridge_door'), 3207, 3217);
  assert.deepEqual([player.getLocation().getX(), player.getLocation().getY()], [3207, 3217],
    'the kitchen door is walked through like any door, not a portal into the dimension');
  assert.equal(player.getPrivateArea(), null);
});

test('RFD dining dimension shows the cache frozen-room barrier and the Culinaromancer rings', async t => {
  const f = rfdFeastFixture(t, { historical: true }), { player } = f;
  player.setAttribute('recipe-for-disaster:rescues', 17);
  await f.enter();
  assert.deepEqual([player.getLocation().getX(), player.getLocation().getY()], [1866, 5347],
    'the large doors land inside the barrier, as the live transport does');
  const locs = rfdFrozenRoomLocs(player);
  assert.deepEqual(locs.filter(([gameval]) => gameval === '100_rings_froze').map(([, x, y]) => [x, y]), [[1863, 5341]],
    'the rings sit on the Culinaromancer at the head of the table');
  assert.deepEqual(locs.filter(([gameval]) => gameval.startsWith('hundred_portal_door')).map(([, x, y, name]) => [x, y, name]).sort(),
    [[1861, 5340, 'Barrier'], [1867, 5347, 'Barrier'], [1867, 5348, 'Barrier']], 'a barrier stands in each doorway');
  assert.equal(locs.filter(([gameval]) => gameval.startsWith('100_bubble')).length, 41, 'the time bubble walls the whole room');
  const stranger = fixture(t).player;
  assert.equal(rfdFrozenRoomLocs(stranger).length, 0, 'the frozen room is drawn for its owner only');
  await f.click(core.CacheDefinitions.getLocId('hundred_portal_door3'), 1867, 5347);
  assert.deepEqual([player.getLocation().getX(), player.getLocation().getY()], [3214, 3221], 'the barrier leads out');
  assert.equal(rfdFrozenRoomLocs(player).length, 0, 'leaving the room takes the barrier away');
  await f.enter();
  assert.ok(rfdFrozenRoomLocs(player).length > 0);
  PM.emitPlayerLogout({ player, username: player.getUsername() });
  assert.equal(rfdFrozenRoomLocs(player).length, 0, 'logging out takes the frozen room with it');
});

test('RFD feast logout persists the pending handoff and replays after real PlayerSave recovery', async t => {
  const f = rfdFeastFixture(t);
  await rfdHandover(f); await f.enter();
  const points = f.player.getAttribute('quest.points');
  PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  assert.equal(!!f.player.getPrivateArea(), false);
  assert.equal(f.owned().length, 0);
  assert.equal(f.player.getAttribute(RFD_FEAST_PENDING), true);
  const save = require('../dist/game/entity/impl/player/persistence/PlayerSave').PlayerSave.fromPlayer(f.player);
  const restored = rfdFeastFixture(t, { historical: true });
  save.applyToPlayer(restored.player);
  PM.emitCustomEvent('player:bootstrap-complete', { player: restored.player });
  assert.equal(restored.player.getAttribute(RFD_FEAST_PENDING), true);
  assert.equal(restored.player.getPacketSender().getVarbit(1850), 2);
  await restored.enter(); await finishRfdFeast(restored);
  assert.equal(restored.player.getAttribute('quest.points'), points);
  assert.equal(restored.player.getInventory().getAmount(core.ItemIdentifiers.DIRTY_BLAST), 0);
});

test('RFD feast ignores a walk click during its scripted walks, as live does', async t => {
  const f = rfdFeastFixture(t, { selim: true }), { player } = f;
  await rfdHandover(f); await f.enter();
  let walking = false;
  for (let n = 0; n < 200 && !walking; n++) {
    f.tick();
    walking = !!player.getPrivateArea() && !player.getMovementQueue().isMovementBlocked();
  }
  assert.equal(walking, true, 'the feast reaches a scripted walk');
  const held = player.getDialogueManager().getCurrent();
  assert.ok(held, 'a chat box is held during the walk');
  const at = player.getLocation();
  await f.connection.dispatch([{ type: 'move', worldX: at.getX() - 3, worldY: at.getY(), modifierFlags: 0, run: false }]);
  f.connection.processTurnPackets();
  assert.equal(player.getDialogueManager().getCurrent(), held, 'the click leaves the chat box up');
  f.tick(3);
  assert.equal(!!player.getPrivateArea(), true, 'the feast goes on');
  assert.equal(player.getAttribute(RFD_FEAST_PENDING), true);
  await finishRfdFeast(f);
});

test('RFD feast cancels on real death without consuming its pending retry', async t => {
  const f = rfdFeastFixture(t);
  await rfdHandover(f); await f.enter();
  f.player.appendDeath(); f.tick();
  assert.equal(!!f.player.getPrivateArea(), false);
  assert.equal(f.player.getAttribute(RFD_FEAST_PENDING), true);
  assert.equal(f.owned().length, 0);
  assert.equal(f.player.isUntargetable(), true, 'the real death task retains its own protection after scene cleanup');
});

test('RFD stale final-fade callback preserves a replacement native prompt and pending retry', async t => {
  const f = rfdFeastFixture(t), { player } = f;
  await rfdHandover(f); await f.enter();
  let finalLine = false;
  for (let n = 0; n < 400; n++) {
    const text = player.getDialogueManager().getCurrent()?.getText?.();
    if (text?.includes('you must help me defeat this evil!')) { finalLine = true; break; }
    f.tick();
  }
  assert.equal(finalLine,true);
  f.tick(8); // The final fade-out (capture tick 741) is now on screen.
  PM.createApi('RfdReplacement').sendMultiChatboxPrompt(player,'Keep this question', 'Yes',()=>{},'No',()=>{});
  const replacement = player.getDialogueManager().getCurrent();
  f.tick(4);
  assert.equal(!!player.getPrivateArea(),false);
  assert.equal(player.getAttribute(RFD_FEAST_PENDING),true,'an abandoned final fade must not commit');
  assert.equal(player.getAttribute(RFD_FEAST_SEEN),false,'a replaced final fade cannot mark the feast seen');
  assert.equal(player.getDialogueManager().getCurrent(),replacement);
  assert.equal(MultiChatboxPrompt.getPending(player).title,'Keep this question');
  assert.equal(f.owned().length,0);
});

test('RFD actual pre-feast saves recover on login before frozen-room routing and complete only once', async t => {
  for (const insideRoom of [false, true]) await t.test(insideRoom ? 'saved in the frozen room' : 'saved in the kitchen', async t => {
    const f = rfdFeastFixture(t), { save, codec } = rfdOldSave();
    if (insideRoom) save.position = new core.Location(1867,5348);
    save.applyToPlayer(f.player);
    const progress = rfdSavedProgress(f.player);
    PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername(), isNewAccount: false });
    assert.equal(f.quest.getStage(f.player), 4);
    assert.equal(f.player.getAttribute(RFD_FEAST_PENDING), true, 'recover the actual unmarked opening-only save');
    assert.equal(f.player.getAttribute(RFD_FEAST_SEEN), false);
    assert.equal(f.player.getPacketSender().getVarbit(1850), 2);
    if (insideRoom) assert.deepEqual([f.player.getLocation().getX(), f.player.getLocation().getY()], [3214,3221]);
    assert.equal(f.owned().filter(npc => npc.getLocation().getX() >= 1855 && npc.getLocation().getX() <= 1870
      && npc.getLocation().getY() >= 5338 && npc.getLocation().getY() <= 5358).length, 0,
    'recovery precedes frozen-council spawning');
    assert.equal(rfdSavedProgress(f.player), progress, 'migration does not rewrite quest progress, points or items');
    assert.equal(await rfdCookTalk(f), "How's that banquet going?");
    await f.enter();
    await f.connection.dispatch([{ type: 'interface_close' }]); f.connection.processTurnPackets(); f.tick();
    assert.equal(f.player.getAttribute(RFD_FEAST_PENDING), true);
    assert.equal(f.player.getAttribute(RFD_FEAST_SEEN), false);
    await f.enter(); await finishRfdFeast(f);
    assert.equal(f.player.getAttribute(RFD_FEAST_SEEN), true);
    assert.equal(rfdSavedProgress(f.player), progress, 'replaying the missing scene cannot consume ingredients or award another point');
    PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
    const { PlayerSave } = require('../dist/game/entity/impl/player/persistence/PlayerSave');
    const serialized = JSON.stringify(PlayerSave.fromPlayer(f.player), codec.replacer.bind(codec));
    const restoredSave = codec.hydratePlayerSave(JSON.parse(serialized, codec.reviver.bind(codec)));
    const restored = rfdFeastFixture(t);
    restoredSave.applyToPlayer(restored.player);
    PM.emitPlayerLogin({ player: restored.player, username: restored.player.getUsername(), isNewAccount: false });
    PM.emitCustomEvent('player:bootstrap-complete', { player: restored.player });
    assert.equal(restored.player.getAttribute(RFD_FEAST_SEEN), true);
    assert.equal(restored.player.getAttribute(RFD_FEAST_PENDING), false);
    assert.equal(restored.player.getPacketSender().getVarbit(1850), 3);
    assert.equal(await rfdCookTalk(restored), 'Can we talk about what happened in the dining room?');
    await restored.enter();
    assert.equal(restored.player.getPrivateArea(), null, 'a completed zero-rescue save does not replay the feast');
    assert.equal(rfdSavedProgress(restored.player), progress);
  });
});

test('RFD unmarked saves with any recorded rescue or finale progress retain every progression byte', async t => {
  const cases = [
    ['rescues', 17],
    ...['pirate', 'goblin', 'dwarf', 'guide', 'evil-dave', 'skrach', 'amik', 'awowogei'].map(name => [`${name}-stage`, 1]),
    ['pirate-state', 16], ['goblin-state', 1], ['dwarf-state', 8], ['guide-state', 1],
    ['evil-dave-state', 1], ['skrach-state', 256], ['amik-state', 1], ['awowogei-state', 256],
    ['pirate-hides-given', 1], ['pirate-first-dive', true],
    ['evil-dave-recipe', { red: 1, yellow: 2, brown: 3, orange: 0 }],
    ['evil-dave-stew', { doses: { red: 1 } }],
    ['amik-dragon-drop', true], ['amik-chicken-dead', true], ['amik-wom-briefed', 1],
    ['culinaromancer-wave', 1], ['culinaromancer-defeated', true],
  ];
  for (const [key, value] of cases) await t.test(key, t => {
    const f = rfdFeastFixture(t), { save } = rfdOldSave();
    save.attributes[`recipe-for-disaster:${key}`] = value;
    save.applyToPlayer(f.player);
    const progress = rfdSavedProgress(f.player);
    PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername(), isNewAccount: false });
    PM.emitCustomEvent('player:bootstrap-complete', { player: f.player });
    assert.equal(f.player.getAttribute(RFD_FEAST_PENDING), false, 'recorded partial progress is never treated as an unseen opening');
    assert.equal(!!f.player.getAttribute(RFD_FEAST_SEEN), false, 'recovery does not invent a completed feast');
    assert.equal(rfdSavedProgress(f.player), progress, 'classification and synchronization are pure reads of existing progression');
    assert.equal(f.player.getPrivateArea(), null);
  });
  for (const stage of [0, 1, 3, 5, 10]) await t.test(`other main stage ${stage}`, t => {
    const f = rfdFeastFixture(t), { save } = rfdOldSave();
    save.attributes['quest.recipe_for_disaster.stage'] = stage;
    save.applyToPlayer(f.player);
    const progress = rfdSavedProgress(f.player);
    PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername(), isNewAccount: false });
    assert.equal(f.player.getAttribute(RFD_FEAST_PENDING), false);
    assert.equal(rfdSavedProgress(f.player), progress);
  });
});

test('RFD already-loaded unmarked saves recover through native Cook and dining-door inputs', async t => {
  for (const input of ['cook', 'door']) await t.test(input, async t => {
    const f = rfdFeastFixture(t), { save } = rfdOldSave();
    save.applyToPlayer(f.player);
    const progress = rfdSavedProgress(f.player);
    if (input === 'cook') assert.equal(await rfdCookTalk(f), "How's that banquet going?");
    else { await f.enter(); assert.ok(f.player.getPrivateArea()); }
    assert.equal(f.player.getAttribute(RFD_FEAST_PENDING), true);
    // The feast itself shows state 3 as the room is entered (RFD-Start capture tick 405).
    assert.equal(f.player.getPacketSender().getVarbit(1850), input === 'door' ? 3 : 2);
    assert.equal(rfdSavedProgress(f.player), progress);
  });
});

function pandemoniumJimFixture(t) {
  const f = fixture(t);
  core.RegionManager.init();
  f.player.setAttribute('pandemonium:stage-version', 3);
  f.quest = require('../plugins/quests/QuestRuntime').getRegisteredQuests().find(q => q.key === 'pandemonium');
  f.quest.setStage(f.player, 30); // The cargo hold was built; Jim is ready to issue the log.
  f.npc = core.NPC.create(core.NpcIdentifiers.JUNIOR_JIM, new core.Location(2083,2730));
  core.World.getNpcs().add(f.npc);
  t.after(() => core.World.getNpcs().remove(f.npc));
  f.talk = async () => {
    f.player.closeInterruptibleInterfaces();
    // The canonical shipyard return waits for the conversation to close, then lands normally.
    for (let n = 0; n < 16; n++) core.TaskManager.process();
    f.player.setLocation(new core.Location(2084,2730));
    f.player.setNeedsPlacement(false);
    await f.connection.dispatch([{ type: 'npc_option', index: f.npc.getIndex(), clickType: 1 }]);
    f.connection.processTurnPackets();
    for (let n = 0; n < 5; n++) {
      core.TaskManager.processWalkTo(f.player.getIndex()); f.player.getMovementQueue().process(); core.TaskManager.process();
    }
    assert.ok(f.player.getDialogueManager().getCurrent(), 'the real named Jim interaction starts its canonical source');
  };
  f.finish = async (stop = () => false) => {
    for (let n = 0; n < 80 && !stop(); n++) {
      if (MultiChatboxPrompt.getPending(f.player)) await choose(f, 1);
      else if (f.player.getDialogueManager().getCurrent()) await nextLine(f);
      else break;
      core.TaskManager.process();
    }
  };
  f.tasks = require('../plugins/skills/sailing/porttasks/Common.PortTasks');
  return f;
}

test('Pandemonium native initial Jim request assigns cargo before the first Sarim table visit', async t => {
  const f = pandemoniumJimFixture(t);
  await f.talk(); await f.finish();
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.CAPTAINS_LOG), 1);
  assert.equal(f.quest.getStage(f.player), 34);
  assert.deepEqual(f.tasks.slots(f.player)[0], { id: 599, taken: 0, delivered: 0 });
  for (let n = 0; n < 12; n++) core.TaskManager.process(); // Finish the owned shipyard return first.
  f.player.closeInterruptibleInterfaces();
  core.RegionManager.loadMapFiles(3028,3194);
  f.player.setLocation(new core.Location(3028,3193));
  f.player.setNeedsPlacement(false);
  const id = core.CacheDefinitions.getLocId('dock_loading_bay_ledger_table_port_sarim');
  await f.connection.dispatch([{ type: 'object_option', id, x: 3028, y: 3194, clickType: 1 }]);
  f.connection.processTurnPackets();
  for (let n = 0; n < 12; n++) {
    core.TaskManager.processWalkTo(f.player.getIndex()); f.player.getMovementQueue().process(); core.TaskManager.process();
  }
  assert.equal(f.tasks.heldCrate(f.player), core.ItemIdentifiers.CRATE_OF_SHIP_PARTS_7);
  assert.equal(f.tasks.slots(f.player)[0].taken, 1);
});

test('Pandemonium native cancelled log handover recovers once on Jim retalk', async t => {
  const f = pandemoniumJimFixture(t);
  await f.talk(); await f.finish(() => f.quest.getStage(f.player) === 32);
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.CAPTAINS_LOG), 1);
  assert.ok(!f.tasks.slots(f.player).some(slot => slot?.id === 599));
  await f.connection.dispatch([{ type: 'interface_close' }]); f.connection.processTurnPackets();
  await nextLine(f); core.TaskManager.process();
  assert.ok(!f.tasks.slots(f.player).some(slot => slot?.id === 599), 'stale Continue cannot finish the abandoned request');
  await f.talk(); await f.finish();
  assert.equal(f.quest.getStage(f.player), 34);
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.CAPTAINS_LOG), 1);
  assert.equal(f.tasks.slots(f.player).filter(slot => slot?.id === 599).length, 1);
});

test('Pandemonium native full bag preserves the log handover until space is made', async t => {
  const f = pandemoniumJimFixture(t);
  for (let n = 0; n < 28; n++) f.player.getInventory().addItem(new core.Item(core.ItemIdentifiers.BONES, 1));
  assert.equal(f.player.getInventory().getFreeSlots(), 0);
  await f.talk(); await f.finish();
  assert.equal(f.quest.getStage(f.player), 30);
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.CAPTAINS_LOG), 0);
  assert.ok(!f.tasks.slots(f.player).some(slot => slot?.id === 599));
  f.player.getInventory().deleteNumber(core.ItemIdentifiers.BONES, 1);
  await f.talk(); await f.finish();
  assert.equal(f.quest.getStage(f.player), 34);
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.CAPTAINS_LOG), 1);
  assert.equal(f.tasks.slots(f.player).filter(slot => slot?.id === 599).length, 1);
});

test('Pandemonium native cargo assignment preserves a full task list and recovers after a slot is freed', async t => {
  const f = pandemoniumJimFixture(t);
  f.player.getSkillManager().setMaxLevel(core.Skill.SAILING, 99);
  const tasks = f.tasks.DATA.tasks.filter(task => task.cancellable !== false).slice(0, 5)
    .map(task => ({ id: task.id, taken: 0, delivered: 0 }));
  f.tasks.setSlots(f.player, tasks);
  const before = JSON.stringify(f.tasks.slots(f.player));
  await f.talk(); await f.finish();
  assert.equal(f.quest.getStage(f.player), 32, 'the request cannot advance without an actual task slot');
  assert.equal(JSON.stringify(f.tasks.slots(f.player)), before);
  require('../plugins/skills/sailing/porttasks/PortMaster.PortTasks').cancel(f.player, 4);
  await f.talk(); await f.finish();
  assert.equal(f.quest.getStage(f.player), 34);
  assert.deepEqual(f.tasks.slots(f.player).slice(0, 4), tasks.slice(0, 4));
  assert.deepEqual(f.tasks.slots(f.player)[4], { id: 599, taken: 0, delivered: 0 });
});

function pandemoniumShipFixture(t, stage = 14, save) {
  const f = fixture(t);
  core.RegionManager.init();
  f.player.setIndex(f.player.getIndex() % 2000);
  f.player.getSession().setPlayer(f.player);
  f.player.setUsername(`pandemonium${f.player.getIndex()}`);
  f.quest = require('../plugins/quests/QuestRuntime').getRegisteredQuests().find(entry => entry.key === 'pandemonium');
  if (save) {
    save.applyToPlayer(f.player);
    core.Sailing.onLogin(f.player);
  } else {
    f.player.setAttribute('pandemonium:stage-version', 3);
    f.quest.setStage(f.player, stage);
  }
  const lifecycle = () => ({ player: f.player, username: f.player.getUsername(), isNewAccount: false });
  f.login = () => PM.emitPlayerLogin(lifecycle());
  t.after(() => PM.emitPlayerLogout(lifecycle()));
  f.login();
  const ships = require('../plugins/skills/sailing/StaticShips.Sailing');
  f.ship = () => ships.all().find(ship => ship.boat.ownerPlayerId === f.player.getIndex());
  return f;
}

test('Pandemonium native: the tutorial uses its two-column cache hull and keeps both crew on deck', t => {
  const f = pandemoniumShipFixture(t), ship = f.ship();
  assert.ok(ship, 'the real login handler restores the owner-only tutorial ship');
  assert.deepEqual([ship.boat.configId, ship.spec.templateChunkX, ship.spec.templateChunkY], [2, 480, 800],
    'the captured tutorial template uses the active-cache 2x5 world-entity type');
  assert.deepEqual([ship.spec.hull.width, ship.spec.hull.length], [256, 640]);
  assert.deepEqual(ship.spec.boardingTile, { x: 4, y: 4 });
  const crew = [...core.World.getNpcs()].filter(npc => npc.getOwner() === f.player && [14958, 14963].includes(npc.getId()));
  assert.equal(crew.length, 2);
  assert.deepEqual(crew.map(npc => [npc.getId(), npc.getLocation().getX() - ship.boat.deckBaseX,
    npc.getLocation().getY() - ship.boat.deckBaseY]).sort((a, b) => a[0] - b[0]), [[14958, 4, 3], [14963, 3, 2]]);
  for (const npc of crew) {
    const x = npc.getLocation().getX() - ship.boat.deckBaseX, y = npc.getLocation().getY() - ship.boat.deckBaseY;
    assert.ok(ship.spec.walkableDeck.some(tile => tile.x === x && tile.y === y), `${npc.getId()} stands on its actual hull`);
  }
});

test('Pandemonium native: first visibility and relog send the interactive hook on the drawn deck plane', t => {
  const f = pandemoniumShipFixture(t);
  const sync = require('../dist/game/content/sailing/WorldEntitySync').WorldEntitySync;
  const hookId = core.CacheDefinitions.getLocId('sailing_intro_salvaging_hook');
  const hookPackets = () => sync.flush(f.player).filter(packet => packet[0] === 134 && packet.readUInt16BE(2) === hookId);
  const verify = () => {
    const ship = f.ship(), packets = hookPackets();
    assert.equal(packets.length, 1, 'one initial hook update reaches the native client');
    assert.deepEqual([packets[0].readUInt16BE(4) - ship.boat.deckBaseX,
      packets[0].readUInt16BE(6) - ship.boat.deckBaseY, packets[0][8], packets[0][9] & 3], [3, 2, 1, 1]);
    assert.equal(packets[0][10] & 1, 1, 'Deploy is enabled');
    assert.ok(core.MapObjects.getPrivateArea(f.player, hookId,
      new core.Location(ship.boat.deckBaseX + 3, ship.boat.deckBaseY + 2, 0)), 'server lookup keeps deck clicks at z=0');
  };
  verify();
  const old = f.ship();
  f.login();
  assert.notEqual(f.ship().boat.entityIndex, old.boat.entityIndex, 'relog recreates the private ship');
  verify();
});

// The rev 235/242 tutorial deck puts the hook at (3,2) (c447b95b6; rsprox_transcripts/235/00859.txt).
async function pandemoniumDeploy(f, id = core.CacheDefinitions.getLocId('sailing_intro_salvaging_hook'), ship = f.ship()) {
  const x = ship.boat.deckBaseX + 3, y = ship.boat.deckBaseY + 2;
  const { ClientPacketId } = require('../dist/net/protocol/NativeClientPackets');
  const { decodeClientPackets } = require('../dist/net/protocol/ClientProtocol');
  const frame = Buffer.alloc(8);
  frame[0] = ClientPacketId.OPLOC1;
  frame[1] = (x + 128) & 255;
  frame[2] = x >>> 8;
  frame.writeUInt16LE(y, 3);
  frame[6] = id >>> 8;
  frame[7] = (id + 128) & 255;
  const decoded = decodeClientPackets(frame);
  assert.deepEqual(decoded, [{ type: 'object_option', id, x, y, clickType: 1 }]);
  await f.connection.dispatch(decoded);
  f.connection.processTurnPackets();
  core.TaskManager.processWalkTo(f.player.getIndex());
  core.TaskManager.process();
}

test('Pandemonium native: parent Deploy reaches the canonical salvage handover exactly once', async t => {
  const f = pandemoniumShipFixture(t);
  f.player.closeInterruptibleInterfaces();
  f.player.setNeedsPlacement(false);
  await pandemoniumDeploy(f);
  assert.ok(f.player.getDialogueManager().getCurrent(), 'the real OPLOC1 producer reaches the quest transcript');
  for (let lines = 0; lines < 120 && f.quest.getStage(f.player) < 16; lines++) {
    if (MultiChatboxPrompt.getPending(f.player)) await choose(f, 1);
    else if (f.player.getDialogueManager().getCurrent()) await nextLine(f);
    core.TaskManager.process();
  }
  assert.equal(f.quest.getStage(f.player), 16, 'native Continue reaches the existing cup/overboard handover');
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.OLD_CUP), 1);
  PM.emitCustomEvent('npc-dialogue:action', { player: f.player, npcId: core.NpcIdentifiers.WILL,
    page: 'Pandemonium', stepId: 'p40qKY', handled: false, end: false });
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.OLD_CUP), 1, 'stale handover cannot duplicate the cup');
});

test('Pandemonium native: foreign and Modify clicks cannot salvage, and cancelling allows an owned retry', async t => {
  const f = pandemoniumShipFixture(t), stranger = pandemoniumShipFixture(t);
  for (const context of [f, stranger]) {
    context.player.closeInterruptibleInterfaces();
    context.player.setNeedsPlacement(false);
  }
  await pandemoniumDeploy(stranger, undefined, f.ship());
  assert.equal(stranger.player.getDialogueManager().getCurrent(), undefined, 'a foreign owner cannot operate this ship');
  const ship = f.ship();
  await f.connection.dispatch([{ type: 'object_option', id: core.CacheDefinitions.getLocId('sailing_intro_salvaging_hook'),
    x: ship.boat.deckBaseX + 3, y: ship.boat.deckBaseY + 2, clickType: 5 }]);
  f.connection.processTurnPackets();
  core.TaskManager.processWalkTo(f.player.getIndex());
  core.TaskManager.process();
  assert.equal(f.player.getDialogueManager().getCurrent(), undefined, 'Modify cannot become Deploy');
  assert.equal(f.quest.getStage(f.player), 14);
  await pandemoniumDeploy(f);
  const widgetId = (f.player.getPacketSender().getChatboxGroupId() << 16) | 5;
  assert.ok(f.player.getDialogueManager().getCurrent());
  f.player.closeInterruptibleInterfaces();
  await f.connection.dispatch([{ type: 'dialogue_continue', widgetId, childIndex: -1 }]);
  f.connection.processTurnPackets();
  assert.equal(f.quest.getStage(f.player), 14, 'a closed source cannot advance through a stale Continue');
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.OLD_CUP), 0);
  for (let n = 0; n < 2; n++) core.TaskManager.process();
  f.login();
  f.player.closeInterruptibleInterfaces();
  f.player.setNeedsPlacement(false);
  await pandemoniumDeploy(f, core.ObjectIdentifiers.SALVAGING_HOOK_2);
  assert.ok(f.player.getDialogueManager().getCurrent(), 'a visible-child click retries the same owned parent after relog');
});

test('Pandemonium native: the captured helm and sails still sail to the wreck with Deploy available', async t => {
  const f = pandemoniumShipFixture(t, 10), ship = f.ship();
  for (const [x, y] of [[3054, 3193], [3054, 3120], [3051, 3110], [3048, 3070], [3032, 3050]]) {
    core.RegionManager.loadMapFiles(x, y, true);
  }
  f.player.closeInterruptibleInterfaces();
  f.player.setNeedsPlacement(false);
  const operate = async (part, clickType) => {
    const loc = ship.spec.locs.find(loc => loc.part === part);
    await f.connection.dispatch([{ type: 'object_option', id: loc.id,
      x: ship.boat.deckBaseX + loc.x, y: ship.boat.deckBaseY + loc.y, clickType }]);
    f.connection.processTurnPackets();
    for (let tick = 0; tick < 6; tick++) {
      core.TaskManager.processWalkTo(f.player.getIndex());
      f.player.getMovementQueue().beginCycle();
      f.player.getMovementQueue().process();
      core.TaskManager.process();
    }
  };
  await operate('helm', 1);
  assert.equal(ship.boat.helmPlayerId, f.player.getIndex(), 'Navigate uses the actual parent and reachable deck');
  await operate('sails', 2);
  assert.equal(ship.boat.moveMode, 2, 'Set starts the observed full-sail voyage');
  // The player, not a timed quest replay, steers along the recorded route.
  const headings = new Map([[0, 0], [25, 2], [31, 1], [61, 0]]);
  const { ClientPacketId } = require('../dist/net/protocol/NativeClientPackets');
  const { decodeClientPackets } = require('../dist/net/protocol/ClientProtocol');
  for (let tick = 0; tick < 350 && f.quest.getStage(f.player) < 12; tick++) {
    if (headings.has(tick)) {
      const heading = headings.get(tick);
      const decoded = decodeClientPackets(Buffer.from([ClientPacketId.SET_HEADING, heading]));
      assert.deepEqual(decoded, [{ type: 'set_heading', heading }]);
      await f.connection.dispatch(decoded);
      f.connection.processTurnPackets();
      assert.equal(ship.boat.heading, heading * 128, 'the helmsman\'s native input steers the supplied boat');
    }
    core.BoatManager.tick();
    // Live arrives when the player un-sets the sails at the wreck (rsprox 242, tick 3300).
    const { tileX, tileY } = ship.boat;
    if (ship.boat.moveMode !== 0 && tileX >= 3018 && tileX <= 3040 && tileY >= 3030 && tileY <= 3049) {
      await operate('sails', 5);
      assert.equal(ship.boat.moveMode, 0, 'native Un-set stops the boat at the wreck');
    }
  }
  assert.equal(f.quest.getStage(f.player), 12,
    `the existing route arrives with the wider hull (boat ${ship.boat.tileX},${ship.boat.tileY}, ${JSON.stringify(ship.boat.lastStep)})`);
  f.player.closeInterruptibleInterfaces();
  const will = [...core.World.getNpcs()].find(npc => npc.getOwner() === f.player && npc.getId() === 14958);
  assert.ok(will);
  await f.connection.dispatch([{ type: 'npc_option', index: will.getIndex(), clickType: 1 }]);
  f.connection.processTurnPackets();
  for (let tick = 0; tick < 6; tick++) {
    core.TaskManager.processWalkTo(f.player.getIndex());
    f.player.getMovementQueue().beginCycle();
    f.player.getMovementQueue().process();
    core.TaskManager.process();
  }
  // Will's arrival talk sets 14 on its "*sigh*" line (c447b95b6, rsprox 242).
  assert.ok(f.player.getDialogueManager().getCurrent(), 'native Talk-to starts Will\'s arrival talk');
  for (let lines = 0; lines < 40 && f.quest.getStage(f.player) < 14; lines++) {
    if (MultiChatboxPrompt.getPending(f.player)) await choose(f, 1);
    else if (f.player.getDialogueManager().getCurrent()) await nextLine(f);
    core.TaskManager.process();
  }
  assert.equal(f.quest.getStage(f.player), 14);
  assert.equal(ship.spec.locs.some(loc => loc.id === core.ObjectIdentifiers.SMALL_SHIPWRECK), false,
    'arrival does not place an unrelated wreck model on the deck');
  f.player.closeInterruptibleInterfaces();
  await pandemoniumDeploy(f);
  assert.ok(f.player.getDialogueManager().getCurrent(), 'Deploy remains usable after the ordinary voyage');
});



function sourceStartChoice(page, hook) {
  const record = require('../data/definitions/npc-dialogues.json')[page];
  function find(steps) {
    for (const step of steps) {
      if (step.options?.some(option => option.hook === hook)) return step;
      for (const nested of [step.steps ?? [], ...(step.options ?? []).map(option => option.steps ?? [])]) {
        const result = find(nested);
        if (result) return result;
      }
    }
  }
  for (const [variant, steps] of Object.entries(record.variants)) {
    const choice = find(steps);
    if (choice) return { variant, choice };
  }
  throw Error(`Missing canonical start choice ${hook}`);
}

for (const [page, key, npcKey, hook, reasons] of [
  ['In Search of the Myreque', 'in_search_of_the_myreque', 'VANSTROM_KLAUSE_8', 'quest:in-search-of-the-myreque:start', ['Agility level of at least 25']],
]) test(`${page} native start refusal exposes existing reasons without playing accepted dialogue`, async t => {
  const f = fixture(t), quest = require('../plugins/quests/QuestRuntime').getRegisteredQuests().find(q => q.key === key);
  const { variant, choice } = sourceStartChoice(page, hook);
  const show = () => {
    const request = { player: f.player, npcId: core.NpcIdentifiers[npcKey], variant: { page, variant }, exact: true, select: () => [choice] };
    PM.emitCustomEvent('npc-dialogue:start', request);
    assert.equal(request.handled, true);
    return request;
  };
  const refuse = async expected => {
    show(); await choose(f, choice.options.findIndex(option => option.hook === hook) + 1);
    assert.equal(quest.getStage(f.player), 0);
    assert.equal(Number(f.player.getAttribute('quest.points')) || 0, 0);
    assert.equal(f.player.getDialogueManager().getCurrent(), undefined);
    assert.equal(f.player.getPacketSender().getChatboxGroupId(), -1);
    f.player.getSession().flushPackets();
    const packets = Buffer.concat(f.packets).toString('utf8');
    for (const reason of expected) assert.ok(packets.includes(reason), reason);
  };
  await refuse(reasons);
  f.player.getSkillManager().setMaxLevels(core.Skill.AGILITY, 25, false);
  await refuse(['You must complete Nature Spirit to start this quest.']);
  const prerequisite = require('../plugins/quests/QuestRuntime').getRegisteredQuests().find(q => q.key === 'nature_spirit');
  prerequisite.setStage(f.player, prerequisite.completionValue);
  show(); await choose(f, choice.options.findIndex(option => option.hook === hook) + 1);
  assert.ok(quest.getStage(f.player) > 0, 'meeting the existing requirements starts normally');
  assert.ok(f.player.getDialogueManager().getCurrent(), 'the canonical accepted branch is still played');
});

test('a rejected owned quest-start hook preserves a replacement conversation and its next native choice', async t => {
  const f = fixture(t), page = 'Fairytale I - Growing Pains', hook = 'quest:fairytale-i-growing-pains:start';
  const { variant, choice } = sourceStartChoice(page, hook);
  const hooks = PM.customEventHooks.get('npc-dialogue:hook'), start = hooks.length;
  t.after(() => hooks.splice(start));
  let replacement, refused;
  PM.createApi('RefusalReplacementTest').onCustomEvent('npc-dialogue:hook', event => {
    if (event.player !== f.player || event.hook !== hook) return;
    refused = event.end === true;
    replacement = request(f.player, f.npc);
  });
  const old = { player: f.player, npcId: core.NpcIdentifiers.MARTIN_THE_MASTER_GARDENER, variant: { page, variant }, exact: true, select: () => [choice] };
  PM.emitCustomEvent('npc-dialogue:start', old);
  await choose(f, choice.options.findIndex(option => option.hook === hook) + 1);
  assert.equal(refused, true, 'the real prerequisite handler rejected this start');
  assert.equal(replacement.handled, true);
  assert.equal(MultiChatboxPrompt.getPending(f.player).title, 'Ask about the Christmas Event?');
  assert.equal(old.cancel(), false, 'the ended playback no longer owns the replacement');
  await choose(f, 1);
  assert.match(f.player.getDialogueManager().getCurrent().getText(), /Can't you see the huge queue/);
  assert.equal(Number(f.player.getAttribute('quest.points')) || 0, 0);
});

test('action hook end stops its tail and preserves a replacement native dialogue', t => {
  for (const replace of [false, true]) {
    const f = fixture(t), hooks = PM.customEventHooks.get('npc-dialogue:hook'), start = hooks.length;
    t.after(() => hooks.splice(start));
    PM.createApi('ActionEndTest').onCustomEvent('npc-dialogue:hook', event => {
      if (event.player !== f.player || event.hook !== 'test:refusal') return;
      event.end = true;
      if (replace) {
        const builder = new core.DialogueChainBuilder(); builder.add(new core.NpcDialogue(0, cookId, 'Replacement dialogue.'));
        f.player.getDialogueManager().startDialogues(builder);
      }
    });
    const playback = { player: f.player, npcId: cookId, variant: { page: '2025 Christmas event', variant: 'starting-the-event-talking-to-the-cook' }, exact: true,
      select: () => [{ type: 'action', hook: 'test:refusal' }, { npc: 'The refused tail must not play.' }] };
    PM.emitCustomEvent('npc-dialogue:start', playback);
    assert.equal(playback.handled, true);
    assert.equal(f.player.getDialogueManager().getCurrent()?.getText(), replace ? 'Replacement dialogue.' : undefined);
    playback.cancel();
    assert.equal(f.player.getDialogueManager().getCurrent()?.getText(), replace ? 'Replacement dialogue.' : undefined);
  }
});


test('Nature Spirit retains its canonical Drezel prerequisite refusal', async t => {
  const f = fixture(t), quests = require('../plugins/quests/QuestRuntime').getRegisteredQuests();
  const priest = quests.find(q => q.key === 'priest_in_peril'), nature = quests.find(q => q.key === 'nature_spirit');
  priest.setStage(f.player, priest.completionValue);
  // Kept: without it Drezel answers the lost-dagger branch of his post-quest page first.
  f.player.getInventory().adds(core.ItemIdentifiers.WOLFBANE, 1);
  const npcId = core.NpcIdentifiers.DREZEL, npc = core.NPC.create(npcId, new core.Location(3440, 9897));
  assert.equal(PM.emitNpcInteraction({ player: f.player, npc, npcId, action: 'Talk-to', clickType: 1, handled: false }), true);
  const lines = [];
  for (let n = 0; n < 10 && f.player.getDialogueManager().getCurrent(); n++) {
    const current = f.player.getDialogueManager().getCurrent(); if (current.getText) lines.push(current.getText());
    await nextLine(f);
  }
  assert.ok(lines.some(line => line.startsWith("Well... I don't think so.")), 'Drezel speaks the existing canonical refusal');
  f.player.getSession().flushPackets();
  assert.ok(Buffer.concat(f.packets).includes(Buffer.from('You do not meet all of the requirements to start the Nature Spirit quest.')));
  assert.equal(nature.getStage(f.player), 0);
  assert.equal(Number(f.player.getAttribute('quest.points')) || 0, 0);
  assert.equal(f.player.getDialogueManager().getCurrent(), undefined);
});

const REJECTED_START_ROUTES = [
  // Live starts Jungle Potion as the player continues past their acceptance line, not on "Yes."
  // (rsprox captures, the user's JunglePotion run ticks 158-160; docs/quests/jungle-potion/README.md).
  { page: 'Jungle Potion', key: 'jungle_potion', npc: 'TRUFITUS', quests: ['druidic_ritual'], startsAfterLines: 1,
    route: ['What does Bwana mean?', 'Yes, of course I do.', 'A proposition eh? Sounds interesting!', 'Me? How can I help?', 'Yes.'] },
  { page: 'Haunted Mine', key: 'haunted_mine', npc: 'ZEALOT', skills: true, quests: ['priest_in_peril'],
    route: ['I follow the path of Saradomin.', 'I come seeking challenges and quests.', 'Yes.'] },
  { page: 'Between a Rock...', key: 'between_a_rock', npc: 'DONDAKAN_THE_DWARF', skills: true, quests: ['dwarf_cannon', 'fishing_contest'],
    route: ['Why are you firing a cannon at a wall?', 'Yes.'] },
  // Sigmund's reply starts it, once the player's own line is continued (rsprox.com 30e858e7 ticks 2642-2645).
  { page: 'The Lost Tribe', key: 'the_lost_tribe', npc: 'SIGMUND_13', skills: true, quests: ['goblin_diplomacy', 'rune_mysteries'], startsAfterLines: 1,
    route: ['Do you have any quests for me?', 'Yes.'] },
  { page: 'Meat and Greet', key: 'meat_and_greet', npc: 'EMELIO', quests: ['children_of_the_sun'], route: ['Yes.'] },
  { page: 'The Curse of Arrav', key: 'curse_of_arrav', npc: 'ELIAS_WHITE', skills: true, quests: ['defender_of_varrock', 'troll_romance'], route: ['Yes.'] },
];
// Rum Deal's start prompt is "Start the Rum Deal quest?" with "Yes." (the Pirate Pete page and the rev 242 capture).
const RUM_START_ROUTE = { npc: 'PIRATE_PETE', route: ['Yes.'] };
const registeredQuest = key => require('../plugins/quests/QuestRuntime').getRegisteredQuests().find(quest => quest.key === key);
const carriedItems = player => player.getInventory().getItems().filter(item => item.getId() >= 0).map(item => [item.getId(), item.getAmount(), item.getMeta()]);
function completePrerequisites(player, keys) {
  for (const key of keys) { const quest = registeredQuest(key); assert.ok(quest, key); quest.setStage(player, quest.completionValue); }
}
function startSkillLevels(player, maximum, current = maximum) {
  for (const skill of core.Skill.values()) player.getSkillManager().setMaxLevels(skill, maximum, false).setCurrentLevel(skill, current, false);
}
async function followNativeStartRoute(f, definition) {
  const npcId = core.NpcIdentifiers[definition.npc], npc = core.NPC.create(npcId, new core.Location(3222, 3218));
  assert.equal(PM.emitNpcInteraction({ player: f.player, npc, npcId, action: 'Talk-to', clickType: 1, handled: false }), true);
  for (const option of definition.route) {
    for (let n = 0; n < 80 && !MultiChatboxPrompt.getPending(f.player); n++) {
      assert.ok(f.player.getDialogueManager().getCurrent(), `source dialogue reaches ${option}`);
      await nextLine(f);
    }
    const menu = MultiChatboxPrompt.getPending(f.player), index = menu?.options.indexOf(option) ?? -1;
    assert.ok(index >= 0, `${option} in ${JSON.stringify(menu)}`);
    await choose(f, index + 1);
  }
}
async function assertRejectedStart(f, key, items) {
  const player = f.player;
  assert.equal(registeredQuest(key).getStage(player), 0);
  assert.equal(Number(player.getAttribute('quest.points')) || 0, 0);
  assert.deepEqual(carriedItems(player), items);
  assert.equal(player.getDialogueManager().getCurrent(), undefined, 'the accepted source tail is not played');
  assert.equal(player.getPacketSender().getChatboxGroupId(), -1, 'the existing refusal messages are uncovered');
  assert.equal(MultiChatboxPrompt.getPending(player), null);
  for (let n = 0; n < 3; n++) { await choose(f, 1); await nextLine(f); }
  assert.equal(registeredQuest(key).getStage(player), 0, 'stale native replies cannot reach later quest actions');
  assert.deepEqual(carriedItems(player), items);
}
for (const definition of REJECTED_START_ROUTES) test(`${definition.page} normal rejected-start routes stop before accepted actions and retry successfully`, async t => {
  const f = fixture(t), items = carriedItems(f.player);
  const refuse = async () => {
    const first = f.packets.length;
    await followNativeStartRoute(f, definition);
    await assertRejectedStart(f, definition.key, items);
    f.player.getSession().flushPackets();
    assert.match(Buffer.concat(f.packets.slice(first)).toString('utf8'), /You (?:must complete|need)/, 'real packets contain the existing requirement reason');
  };
  await refuse();
  startSkillLevels(f.player, 99);
  if (definition.skills) await refuse();
  completePrerequisites(f.player, definition.quests);
  await followNativeStartRoute(f, definition);
  for (let n = 0; n < (definition.startsAfterLines ?? 0); n++) await nextLine(f);
  assert.ok(registeredQuest(definition.key).getStage(f.player) > 0);
  assert.ok(f.player.getDialogueManager().getCurrent(), 'eligible acceptance still plays its source branch');
});

for (const mode of ['missing quests', 'skills only', 'drained skills']) test(`Rum Deal normal choice rejects ${mode} without knockout, items or quest points`, async t => {
  const f = fixture(t), items = carriedItems(f.player), location = f.player.getLocation().clone();
  if (mode === 'missing quests') startSkillLevels(f.player, 99);
  else { completePrerequisites(f.player, ['zogre_flesh_eaters', 'priest_in_peril']); if (mode === 'drained skills') startSkillLevels(f.player, 99, 1); }
  await followNativeStartRoute(f, RUM_START_ROUTE);
  await assertRejectedStart(f, 'rum_deal', items);
  assert.ok(f.player.getLocation().equals(location), 'a rejected choice cannot enter the knockout sequence');
  f.player.getSession().flushPackets();
  const packets = Buffer.concat(f.packets).toString('utf8');
  if (mode === 'missing quests') assert.ok(packets.includes('You must complete Zogre Flesh Eaters to start this quest.'));
  else for (const [required, skill] of [[40, 'Farming'], [50, 'Fishing'], [47, 'Prayer'], [42, 'Crafting'], [42, 'Slayer']]) {
    assert.ok(packets.includes(`You need ${required} ${skill} to start this quest.`), `${skill} refusal is explicit`);
  }
  // Rum's existing predicate reads current levels: boosting passes, draining fails.
  startSkillLevels(f.player, mode === 'drained skills' ? 1 : 99, 99);
  completePrerequisites(f.player, ['zogre_flesh_eaters', 'priest_in_peril']);
  await followNativeStartRoute(f, { ...RUM_START_ROUTE, route: [...RUM_START_ROUTE.route, 'Of course, I fear no demon!'] });
  assert.equal(registeredQuest('rum_deal').getStage(f.player), 2, 'an eligible acceptance starts it and agreeing to the fight is stage 2');
});

test('Rum Deal alternate source hook refuses without playing its accepted tail', async t => {
  const f = fixture(t), items = carriedItems(f.player), hook = 'quest:rum-deal:start';
  const { variant, choice } = sourceStartChoice('Pirate Pete', hook);
  const event = { player: f.player, npcId: core.NpcIdentifiers.PIRATE_PETE, variant: { page: 'Pirate Pete', variant }, exact: true, select: () => [choice] };
  PM.emitCustomEvent('npc-dialogue:start', event); assert.equal(event.handled, true);
  await choose(f, choice.options.findIndex(option => option.hook === hook) + 1);
  await assertRejectedStart(f, 'rum_deal', items);
});

// Rum Deal's "Yes." carries the dump's start hook (quest:rum-deal:start), so the refusal is on the hook.
test('a refused choice preserves replacement UI opened by its owning handler', async t => {
  const f = fixture(t), hooks = PM.customEventHooks.get('npc-dialogue:hook'), start = hooks.length;
  t.after(() => hooks.splice(start));
  let replacement, refused;
  PM.createApi('RefusedChoiceReplacement').onCustomEvent('npc-dialogue:hook', event => {
    if (event.player !== f.player || event.hook !== 'quest:rum-deal:start') return;
    refused = event.end === true;
    replacement = request(f.player, f.npc);
  });
  await followNativeStartRoute(f, RUM_START_ROUTE);
  assert.equal(refused, true, 'Rum has already rejected this choice');
  assert.equal(replacement.handled, true);
  assert.equal(registeredQuest('rum_deal').getStage(f.player), 0);
  assert.equal(MultiChatboxPrompt.getPending(f.player).title, 'Ask about the Christmas Event?');
  await choose(f, 1);
  assert.match(f.player.getDialogueManager().getCurrent().getText(), /Can't you see the huge queue/);
});

for (const withSigil of [false, true]) {
  test(`Shadow Golem reprogram dialogue speaks once through native Continue (sigil=${withSigil})`, async t => {
    const f = fixture(t), { player } = f;
    t.after(() => {
      for (const npc of [...core.World.getNpcs()]) {
        if (npc.getOwner?.() === player) PM.removeNpc(npc);
      }
    });
    const quests = require('../plugins/quests/QuestRuntime').getRegisteredQuests();
    const quest = quests.find(entry => entry.key === 'shadow_of_the_storm');
    const golem = quests.find(entry => entry.key === 'the_golem');
    golem.setStage(player, golem.completionValue);
    quest.setStage(player, 90);
    player.setAttribute('quest.shadow_of_the_storm.helpers', 1 << 4);
    const sigil = core.ItemIdentifiers.DEMONIC_SIGIL;
    if (withSigil) player.getInventory().add(new core.Item(sigil));
    const npcId = core.NpcIdentifiers.CLAY_GOLEM_3;
    const npc = core.NPC.create(npcId, new core.Location(3478, 3089));
    const talk = () => PM.emitNpcInteraction({ player, npc, npcId, action: 'Talk-to', clickType: 1, handled: false });
    assert.equal(talk(), true);
    const lines = [];
    for (let guard = 0; guard < 30 && player.getDialogueManager().getCurrent(); guard++) {
      lines.push(player.getDialogueManager().getCurrent().getText().replace(/\s+/g, ' ').trim());
      await nextLine(f);
    }
    assert.equal(player.getDialogueManager().getCurrent(), undefined, 'the canonical exchange ends');
    assert.equal(lines.length, withSigil ? 7 : 8, 'one exchange and only the matching sigil branch');
    assert.equal(new Set(lines).size, lines.length, 'no spoken line repeats');
    assert.match(lines[0], /^I sensed a great darkness/);
    assert.match(lines.at(-1), withSigil ? /Take this demonic sigil/ : /I will wait/);
    // The capture's recruiting moves the golem's own varbit (1379 to 3, ours t2021), not the stage.
    assert.equal(quest.getStage(player), 90);
    if (withSigil) assert.equal(player.getPacketSender().getVarbit(1379), 3, 'the existing sigil handoff recruits once');
    assert.equal(player.getInventory().getAmount(sigil), 0, 'only the existing sigil handoff consumes the offered item');
    assert.equal(talk(), true, 'the next canonical conversation remains reachable after closing');
    player.closeInterruptibleInterfaces();
    await nextLine(f);
    assert.equal(player.getDialogueManager().getCurrent(), undefined, 'stale Continue cannot resume a cancelled exchange');
  });
}

// #2289: exercise the registered NPC route and native continuation packets; no
// synthetic transcript or direct condition/variant hooks stand in for playback.
function jorralFixture(t, eligible = true) {
  const f = fixture(t);
  const quests = require('../plugins/quests/QuestRuntime').getRegisteredQuests();
  const quest = key => {
    const entry = quests.find(entry => entry.key === key);
    assert.ok(entry, `registered quest ${key}`);
    return entry;
  };
  f.quest = quest('making_history');
  if (eligible) {
    quest('the_restless_ghost').setStage(f.player, quest('the_restless_ghost').startedValue);
    quest('priest_in_peril').setStage(f.player, quest('priest_in_peril').completionValue);
  }
  f.player.setLocation(new core.Location(2437, 3346));
  core.RegionManager.loadMapFiles(2437, 3347);
  f.npc = core.NPC.create(core.NpcIdentifiers.JORRAL, new core.Location(2437, 3347));
  core.World.getNpcs().add(f.npc);
  f.npc.setRegistered(true);
  t.after(() => { f.npc.setRegistered(false); core.World.getNpcs().remove(f.npc); });
  f.trace = [];
  f.talk = () => hansOp(f, 'Talk-to');
  f.menu = () => MultiChatboxPrompt.getPending(f.player);
  f.select = async text => {
    const menu = f.menu();
    assert.ok(menu?.options.includes(text), `expected ${text}: ${JSON.stringify(menu)}; trace=${JSON.stringify(f.trace)}`);
    await choose(f, menu.options.indexOf(text) + 1);
  };
  f.advance = async () => {
    const current = f.player.getDialogueManager().getCurrent();
    const text = current?.getText?.();
    if (text) f.trace.push(text.replace(/\s+/g, ' '));
    await nextLine(f);
  };
  // "Tell me more." plays the outpost cutscene: an empty held box while its ticks run.
  f.untilMenu = async () => {
    for (let n = 0, ticks = 0; n < 60 && ticks < 80 && !f.menu();) {
      assert.ok(f.player.getDialogueManager().getCurrent(), `conversation closed before menu: ${JSON.stringify(f.trace)}`);
      if (f.player.getDialogueManager().getCurrent()?.getText?.()) {
        await f.advance();
        n++;
      } else {
        core.TaskManager.process();
        ticks++;
      }
    }
    assert.ok(f.menu(), `no menu within 60 continuations: ${JSON.stringify(f.trace)}`);
  };
  return f;
}

for (const contact of ['A trader in Ardougne', 'A ghost in Port Phasmatys', 'A warrior in Rellekka']) {
  test(`Jorral task explanation reaches its follow-up menu and ends after ${contact}`, async t => {
    const f = jorralFixture(t);
    await f.talk();
    await f.untilMenu();
    assert.equal(f.quest.getStage(f.player), 0, 'hearing the introduction does not start the quest');
    await f.select('Tell me more.');
    await f.untilMenu();
    assert.equal(f.menu().title, 'Start the Making History quest?');
    await f.select('Yes.');
    assert.equal(f.quest.getStage(f.player), f.quest.startedValue, 'the actual acceptance hook starts the quest');
    await f.untilMenu();
    await f.select(contact);
    await f.untilMenu();
    assert.deepEqual(f.menu().options, ["What's the story so far?", 'What do I need to do now?', 'Got to go, bye!'],
      `contact explanation must reach its continuation: ${JSON.stringify(f.trace)}`);
    await f.select('Got to go, bye!');
    for (let n = 0; n < 5 && f.player.getDialogueManager().getCurrent(); n++) await f.advance();
    assert.equal(f.menu(), null, 'goodbye leaves no pending menu');
    assert.equal(f.player.getDialogueManager().isActive(), false, 'goodbye ends playback');
    assert.equal(f.quest.getStage(f.player), f.quest.startedValue, 'ending the conversation preserves progress');
  });
}

test('Jorral missing prerequisites refuses once and native close leaves a fresh start available', async t => {
  const f = jorralFixture(t, false);
  await f.talk();
  for (let n = 0; n < 10 && f.player.getDialogueManager().getCurrent(); n++) await f.advance();
  assert.equal(f.menu(), null);
  assert.equal(f.player.getDialogueManager().isActive(), false, `refusal must end: ${JSON.stringify(f.trace)}`);
  assert.equal(f.trace.filter(text => text === "Don't bother, you're not experienced enough to help me!").length, 1);
  assert.equal(f.quest.getStage(f.player), 0);
  await f.talk();
  await f.connection.dispatch([{ type: 'interface_close' }]);
  f.connection.processTurnPackets();
  assert.equal(f.menu(), null);
  assert.equal(f.quest.getStage(f.player), 0, 'closing cannot start the quest');
  await f.talk();
  assert.ok(f.player.getDialogueManager().getCurrent(), 'normal talk can restart after closing');
});

test('Jorral native close and declining the start offer preserve the normal introduction', async t => {
  const f = jorralFixture(t);
  await f.talk();
  await f.untilMenu();
  await f.connection.dispatch([{ type: 'interface_close' }]);
  f.connection.processTurnPackets();
  assert.equal(f.menu(), null);
  assert.equal(f.quest.getStage(f.player), 0);
  await f.talk();
  await f.untilMenu();
  await f.select('Tell me more.');
  await f.untilMenu();
  await f.select('No.');
  for (let n = 0; n < 10 && f.player.getDialogueManager().isActive(); n++) await f.advance();
  assert.equal(f.menu(), null);
  assert.equal(f.player.getDialogueManager().isActive(), false, `declining must end: ${JSON.stringify(f.trace)}`);
  assert.equal(f.quest.getStage(f.player), 0);
  await f.talk();
  await f.untilMenu();
  assert.ok(f.menu().options.includes('Tell me more.'), 'declining retains the normal quest introduction');
});

/** Ticks from the hook to "Right then, let's give this a go." (rsprox 242, 1002482 ticks 3320-3326). */
const SCENE_OPENING = 6;

function pandemoniumCinematicFixture(t, save, stage = 14) {
  const f = pandemoniumShipFixture(t, stage, save);
  f.frames = []; f.poses = [];
  const send = f.player.getSession().sendClientPacket;
  t.mock.method(f.player.getSession(), 'sendClientPacket', function(packet) {
    f.frames.push(packet); return send.call(this, packet);
  });
  const playerAnimation = f.player.performAnimation;
  t.mock.method(f.player, 'performAnimation', function(animation) {
    const result = playerAnimation.call(this, animation);
    if (this.getAnimation() === animation) f.poses.push({ id: animation.getId(), tick: core.World.processCycle,
      actor: 'player', x: this.getLocation().getX(), y: this.getLocation().getY(), z: this.getLocation().getZ() });
    return result;
  });
  const spawn = PM.spawnNpc;
  t.mock.method(PM, 'spawnNpc', function(definition, ...args) {
    const npc = spawn.call(this, definition, ...args);
    if (npc && definition.owner === f.player && [14961,14966].includes(npc.getId())) {
      const animate = npc.performAnimation;
      t.mock.method(npc, 'performAnimation', function(animation) {
        const result = animate.call(this, animation);
        if (this.getAnimation() === animation) f.poses.push({ id: animation.getId(), tick: core.World.processCycle, actor: npc.getId() });
        return result;
      });
    }
    return npc;
  });
  const cycle = core.World.processCycle;
  f.owned = () => [...core.World.getNpcs()].filter(npc => npc.getOwner?.() === f.player);
  f.tick = (count = 1) => {
    for (let n = 0; n < count; n++) {
      ++core.World.processCycle;
      f.player.getArea()?.process(f.player);
      core.TaskManager.processWalkTo(f.player.getIndex());
      for (const npc of f.owned()) npc.getMovementQueue().process();
      f.player.getMovementQueue().process(); core.TaskManager.process();
      core.World.updateLocalPlayers(f.player);
      core.World.updateLocalNpcs(f.player, f.owned());
      f.player.getSession().flush(core.World.getProcessCycle());
      for (const npc of f.owned()) npc.resetUpdating();
      f.player.resetUpdating();
    }
  };
  f.advance = async () => {
    const current = f.player.getDialogueManager().getCurrent();
    if (MultiChatboxPrompt.getPending(f.player)) await choose(f, 1);
    else if (current?.getText?.()) {
      const group = f.player.getPacketSender().getChatboxGroupId();
      await f.connection.dispatch([{ type: 'dialogue_continue', widgetId: (group << 16) | (group === 11 ? 4 : 5), childIndex: -1 }]);
      f.connection.processTurnPackets();
    }
    f.tick();
  };
  f.finish = async () => {
    for (let n = 0; n < 180 && f.quest.getStage(f.player) === 14; n++) await f.advance();
    assert.equal(f.quest.getStage(f.player), 16, 'only the owned shore finish commits sixteen');
  };
  t.after(() => { core.World.processCycle = cycle; });
  f.tick(3); // The native voyage map/placement reaches the client before its first object input.
  return f;
}

test('Pandemonium native Deploy uses the actual copied salvage and shore scenes before committing sixteen', async t => {
  const f = pandemoniumCinematicFixture(t), { player } = f;
  const points = player.getAttribute('quest.points');
  await pandemoniumDeploy(f); f.tick(SCENE_OPENING);
  const area = player.getPrivateArea();
  assert.ok(area instanceof core.TemplatedInstanceArea, 'Deploy uses its copied cinematic map, not the voyage entity');
  // rsprox 242, 1002482 tick 3322: 13x13 chunks from 2984,2984 with the 8x8 ship map from 1472,4480 over the middle.
  assert.deepEqual([area.widthChunks, area.heightChunks], [13, 13]);
  assert.deepEqual(area.getChunk(0,0,0), { sourceChunkX: 373, sourceChunkY: 373, sourcePlane: 0, rotation: 0 }, 'real sea round the ship');
  assert.deepEqual(area.getChunk(0,12,12), { sourceChunkX: 385, sourceChunkY: 385, sourcePlane: 0, rotation: 0 });
  assert.deepEqual(area.getChunk(1,3,3), { sourceChunkX: 184, sourceChunkY: 560, sourcePlane: 1, rotation: 0 });
  assert.deepEqual(area.getChunk(1,10,10), { sourceChunkX: 191, sourceChunkY: 567, sourcePlane: 1, rotation: 0 });
  assert.deepEqual([player.getLocation().getX()-area.getBaseX(), player.getLocation().getY()-area.getBaseY(), player.getLocation().getZ()], [50,54,1]);
  const protocol = require('../dist/net/protocol/ClientProtocol');
  const rates = { rate:232, rate2:100, heightRelative:false };
  const has = packet => f.frames.some(frame => frame.equals(packet));
  assert.ok(has(protocol.encodeCameraMoveTo(area.getBaseX()+42,area.getBaseY()+57,550,rates)));
  assert.ok(has(protocol.encodeCameraLookAt(area.getBaseX()+62,area.getBaseY()+52,350,rates)));
  assert.ok(has(area.encodeScene((player.getLocation().getX()>>3),(player.getLocation().getY()>>3))), 'real PlayerSession sends its native instance palette');
  const actors = f.owned().filter(npc => [14961,14966].includes(npc.getId()));
  assert.deepEqual(actors.map(npc=>[npc.getId(),npc.getLocation().getX()-area.getBaseX(),npc.getLocation().getY()-area.getBaseY()]).sort((a,b)=>a[0]-b[0]),
    [[14961,50,56],[14966,51,55]], 'Will and Anne stand where live puts them');
  assert.ok(f.frames.some(frame=>frame[0]===21 && frame.length>12), 'native NPC_INFO includes the cinematic cast');
  const outsider = fixture(t).player; outsider.setLocation(player.getLocation().clone());
  core.World.updateLocalNpcs(outsider, actors);
  assert.equal(outsider.getLocalNpcs().length,0,'other players cannot see the private cast');
  await f.advance(); f.tick(5);
  assert.equal(player.getPacketSender().getChatboxGroupId(),11);
  assert.deepEqual(player.getDialogueManager().getCurrent().getItemIds(), [31337,31338]);
  assert.equal(player.getInventory().getAmount(core.ItemIdentifiers.OLD_CUP),1);
  assert.equal(f.quest.getStage(player),14,'the item popup cannot commit the unfinished shore sequence');
  assert.equal(f.poses.at(-1).id,core.Animation.DEFAULT_RESET_ANIMATION.getId(),'the captured hook-reset loop stops at the item popup');
  for(let n=0;n<100&&!f.poses.some(pose=>pose.id===10044);n++)await f.advance();
  assert.ok(f.poses.some(pose=>pose.id===10044));
  assert.deepEqual(area.getChunk(0,6,6),{sourceChunkX:379,sourceChunkY:374,sourcePlane:0,rotation:0});
  assert.ok(has(area.encodeScene(player.getLocation().getX()>>3,player.getLocation().getY()>>3)),'the shore camera has its actual rebuilt native source context');
  await f.finish();
  for (const id of [13576,13578,13083,13084,10044,8328]) assert.ok(f.poses.some(pose=>pose.id===id),`captured active sequence ${id}`);
  const pushed = f.poses.find(pose=>pose.id===13083), anne = f.poses.find(pose=>pose.id===13084);
  assert.equal(pushed.tick,anne.tick);
  assert.deepEqual([pushed.x-area.getBaseX(),pushed.y-area.getBaseY(),pushed.z],[50,55,1]);
  assert.ok(has(protocol.encodeCameraMoveTo(area.getBaseX()+42,area.getBaseY()+56,550,rates)));
  assert.ok(has(protocol.encodeCameraLookAt(area.getBaseX()+52,area.getBaseY()+49,350,rates)));
  assert.equal(area.isDestroyed(),true);
  assert.equal(player.getPrivateArea(),null);
  assert.deepEqual([player.getLocation().getX(),player.getLocation().getY(),player.getLocation().getZ()],[3049,2970,0]);
  f.tick(4);
  assert.deepEqual([player.getLocation().getX(),player.getLocation().getY()],[3050,2968],'two steps into the pub, up to Steve');
  assert.equal(player.getInventory().getAmount(core.ItemIdentifiers.OLD_CUP),1);
  assert.equal(player.getAttribute('quest.points'),points);
  assert.equal(player.getMovementQueue().isMovementBlocked(),false);
  assert.equal(player.isUntargetable(),false);
  assert.ok(!f.owned().some(npc=>[14961,14966].includes(npc.getId())));
});

/** Logs what the scene does on each tick from now: fades, camera, poses, moves and the line showing. */
function recordScene(t, f) {
  const { player } = f, sender = player.getPacketSender(), log = [];
  const start = core.World.processCycle;
  const add = entry => log.push([core.World.processCycle - start, entry]);
  const spy = (name, entry) => {
    const real = sender[name];
    t.mock.method(sender, name, function(...args) { const note = entry(...args); if (note) add(note); return real.apply(this, args); });
  };
  spy('mountSubInterface', (uid, id, type, options) => {
    const args = options?.postScripts?.[0]?.args;
    return id === 174 && `${args[1] === 255 ? 'out' : 'in'} ${args[4]}`;
  });
  spy('closeSubInterface', uid => uid === ((161 << 16) | 1) && 'fade closed');
  spy('sendCameraMoveTo', () => 'camera');
  spy('sendCameraReset', () => 'camera reset');
  let at = null, line = null;
  f.record = (ticks = 1) => {
    for (let n = 0; n < ticks; n++) {
      const poses = f.poses.length;
      f.tick();
      for (const pose of f.poses.slice(poses)) add(`${pose.actor} ${pose.id}`);
      const here = player.getLocation(), area = player.getPrivateArea();
      const set = area instanceof core.TemplatedInstanceArea ? `set ${here.getX() - area.getBaseX()},${here.getY() - area.getBaseY()}`
        : area ? 'aboard' : `${here.getX()},${here.getY()}`;
      if (set !== at) add(at = set);
      const text = player.getDialogueManager().getCurrent()?.getText?.() ?? null;
      if (text !== line && (line = text)) add(text.replace(/<br>/g, ' ').slice(0, 14));
    }
  };
  f.sceneLog = () => {
    const ticks = {};
    for (const [tick, entry] of log.splice(0)) (ticks[tick] ??= []).push(entry);
    return ticks;
  };
  return f;
}

test('Pandemonium Deploy, the push, the shore and the pub play on the ticks live does (rsprox 242)', async t => {
  const f = recordScene(t, pandemoniumCinematicFixture(t)), { player } = f;
  const varbit = id => player.getPacketSender().getVarbit(id);
  const reading = line => player.getDialogueManager().getCurrent()?.getText?.()?.replace(/<br>/g, ' ').startsWith(line);
  await pandemoniumDeploy(f);
  f.record(5);
  // 1002482 ticks 3320-3326: fade out, the set two ticks on, the camera, the fade in, two ticks to the first line.
  // pandemoniumDeploy already ran the next cycle's tasks, so the first recorded tick is the second after the click.
  const opening = f.sceneLog();
  assert.deepEqual([opening[0], opening[1].filter(entry => !entry.startsWith('player')), opening[2], opening[3], opening[4], opening[5]],
    [['out 50'], ['camera reset', 'set 50,54'], ['camera'], ['in 50'], undefined, ['Right then, le']], 'the move is made in the dark');
  assert.deepEqual([varbit(542), varbit(6719), varbit(4606), varbit(18141), varbit(17775)], [1, 2, 3, 1, 1], 'the captured view');

  for (let n = 0; n < 40 && !reading('Well?'); n++) await f.advance();
  await f.advance();
  assert.ok(reading('What do you make of these?'));
  f.tick();
  assert.equal(player.getLocation().getY() - player.getPrivateArea().getBaseY(), 55, 'the step towards Will comes with the question');
  assert.equal(player.getMovementQueue().isMovementBlocked(), true, 'no click can walk the player off in between');

  for (let n = 0; n < 60 && !reading('Sorry, '); n++) await f.advance();
  f.record(); f.sceneLog();
  const pushed = core.World.processCycle;
  const widgetId = (player.getPacketSender().getChatboxGroupId() << 16) | 5;
  await f.connection.dispatch([{ type: 'dialogue_continue', widgetId, childIndex: -1 }]); f.connection.processTurnPackets();
  const poses = f.poses.slice(-2).map(pose => [pose.id, pose.tick - pushed]);
  assert.deepEqual(poses, [[13083, 0], [13084, 0]], 'the push starts at once');
  f.record(14);
  const shore = f.sceneLog(), first = Math.min(...Object.keys(shore).map(Number));
  for (const tick of Object.keys(shore)) {
    shore[tick] = shore[tick].filter(entry => entry !== 'fade closed' && entry !== 'player 65535');
    if (!shore[tick].length) delete shore[tick];
  }
  // 3401-3415: the push plays in full view, then out, the shore, the camera and pose, in over 80 cycles, up, "Eugh...".
  assert.deepEqual(Object.fromEntries(Object.entries(shore).map(([tick, entries]) => [tick - first + 1, entries])),
    { 1: ['out 50'], 7: ['set 50,51'], 8: ['camera', 'player 10044'], 11: ['in 80'], 12: ['player 8328'], 14: ['Eugh...'] });

  for (let n = 0; n < 10 && !reading('Where am I?'); n++) await f.advance();
  f.record(); f.sceneLog();
  await f.connection.dispatch([{ type: 'dialogue_continue', widgetId: (217 << 16) | 5, childIndex: -1 }]); f.connection.processTurnPackets();
  f.record(8);
  const finish = f.sceneLog(), out = Number(Object.keys(finish).find(tick => finish[tick].includes('out 50')));
  const at = Object.fromEntries(Object.entries(finish).map(([tick, entries]) => [tick - out + 2, entries]));
  assert.deepEqual(Object.values(finish).flat().filter(entry => /^(out|in) /.test(entry)), ['out 50', 'in 50'],
    'one fade out and one in, with the screen dark through the move');
  assert.deepEqual(at[4].filter(entry => !entry.startsWith('player')), ['camera reset', '3049,2970']);
  assert.ok(at[6].includes('in 50'));
  assert.deepEqual([player.getLocation().getX(), player.getLocation().getY()], [3050, 2968]);
  assert.equal(player.getMovementQueue().isMovementBlocked(), false);
  assert.deepEqual([varbit(542), varbit(6719), varbit(4606), varbit(18141), varbit(17775)], [0, 0, 0, 0, 0], 'the view is given back');
});

test('Pandemonium closing the chat as Deploy goes dark leaves the player on the ship, ready to try again', async t => {
  const f = pandemoniumCinematicFixture(t), ship = f.ship();
  await pandemoniumDeploy(f);
  f.player.closeInterruptibleInterfaces();
  f.tick(3);
  assert.equal(f.ship(), ship, 'the same ship, not a new one');
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
  assert.equal(f.quest.getStage(f.player), 14);
  await pandemoniumDeploy(f); f.tick(SCENE_OPENING); await f.finish();
});

test('Pandemonium native scene cancellation preserves a replacement prompt and permits an item-safe retry', async t => {
  const f = pandemoniumCinematicFixture(t);
  await pandemoniumDeploy(f); f.tick(SCENE_OPENING);
  const old = f.player.getPrivateArea();
  await f.advance(); f.tick(5);
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.OLD_CUP),1);
  PM.createApi('PandemoniumReplacement').sendMultiChatboxPrompt(f.player,'Keep this choice','Yes',()=>{},'No',()=>{});
  const replacement = f.player.getDialogueManager().getCurrent();
  f.tick(3);
  assert.equal(old.isDestroyed(),true);
  assert.equal(f.quest.getStage(f.player),14);
  assert.equal(f.player.getDialogueManager().getCurrent(),replacement);
  assert.equal(MultiChatboxPrompt.getPending(f.player).title,'Keep this choice');
  assert.ok(f.ship(),'the owner can retry from their actual tutorial ship');
  f.player.closeInterruptibleInterfaces();
  await pandemoniumDeploy(f); f.tick(SCENE_OPENING); await f.finish();
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.OLD_CUP),1);
});

test('Pandemonium native full bag refuses new salvage but permits a carried-cup retry and saved fourteen', async t => {
  const f = pandemoniumCinematicFixture(t);
  for(let n=0;n<28;n++)f.player.getInventory().addItem(new core.Item(core.ItemIdentifiers.BONES,1));
  await pandemoniumDeploy(f); f.tick(SCENE_OPENING + 1);
  assert.equal(f.quest.getStage(f.player),14);
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.OLD_CUP),0);
  assert.ok(f.ship());
  f.player.getInventory().deleteNumber(core.ItemIdentifiers.BONES,1);
  await pandemoniumDeploy(f); f.tick(SCENE_OPENING); await f.advance(); f.tick(5);
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.OLD_CUP),1);
  assert.equal(f.player.getInventory().getFreeSlots(),0);
  const { PlayerSave }=require('../dist/game/entity/impl/player/persistence/PlayerSave');
  const save=PlayerSave.fromPlayer(f.player);
  PM.emitPlayerLogout({player:f.player,username:f.player.getUsername()});
  const restored=pandemoniumCinematicFixture(t,save);
  assert.equal(restored.quest.getStage(restored.player),14);
  assert.equal(restored.player.getInventory().getAmount(core.ItemIdentifiers.OLD_CUP),1);
  await pandemoniumDeploy(restored); restored.tick(SCENE_OPENING); await restored.finish();
  assert.equal(restored.player.getInventory().getAmount(core.ItemIdentifiers.OLD_CUP),1);
});

test('Pandemonium native Close clears the flushed looping shore pose', async t => {
  const f=pandemoniumCinematicFixture(t);
  await pandemoniumDeploy(f);f.tick(SCENE_OPENING);
  for(let n=0;n<100&&!f.poses.some(pose=>pose.id===10044);n++)await f.advance();
  assert.ok(f.poses.some(pose=>pose.id===10044));
  assert.equal(f.player.getAnimation(),null,'the real update flush has consumed its animation mask');
  const start=f.poses.length;
  await f.connection.dispatch([{type:'interface_close'}]);f.connection.processTurnPackets();f.tick();
  assert.equal(f.quest.getStage(f.player),14);
  assert.ok(f.poses.slice(start).some(pose=>pose.id===core.Animation.DEFAULT_RESET_ANIMATION.getId()),'leaving cannot retain the captured looping floor pose');
});

test('Pandemonium cancellation preserves a later pose that was already sent with replacement UI', async t => {
  const f=pandemoniumCinematicFixture(t);
  await pandemoniumDeploy(f);f.tick(SCENE_OPENING);
  for(let n=0;n<100&&!f.poses.some(pose=>pose.id===10044);n++)await f.advance();
  assert.ok(f.poses.some(pose=>pose.id===10044));
  PM.createApi('PandemoniumLaterPose').sendMultiChatboxPrompt(f.player,'Later pose','Yes',()=>{},'No',()=>{});
  f.player.performAnimation(new core.Animation(829)); // The existing food animation, from a later feature callback.
  f.player.getSession().flush(core.World.getProcessCycle());f.player.resetUpdating();
  const start=f.poses.length;f.tick();
  assert.equal(f.quest.getStage(f.player),14);
  assert.equal(MultiChatboxPrompt.getPending(f.player).title,'Later pose');
  assert.ok(!f.poses.slice(start).some(pose=>pose.id===core.Animation.DEFAULT_RESET_ANIMATION.getId()),'the earlier scene cannot reset a later flushed pose');
});

test('Pandemonium closing the final shore fade cancels its saved stage commit and stale Continue', async t => {
  const f = pandemoniumCinematicFixture(t);
  await pandemoniumDeploy(f); f.tick(SCENE_OPENING);
  for (let n = 0; n < 150 && !f.player.getDialogueManager().getCurrent()?.getText?.().includes('Where am I'); n++) await f.advance();
  assert.match(f.player.getDialogueManager().getCurrent()?.getText?.(), /Where am I/);
  await f.advance();
  const area = f.player.getPrivateArea();
  assert.ok(area instanceof core.TemplatedInstanceArea);
  assert.equal(f.quest.getStage(f.player), 14);
  await f.connection.dispatch([{ type: 'interface_close' }]); f.connection.processTurnPackets();
  await f.connection.dispatch([{ type: 'dialogue_continue', widgetId: (217 << 16) | 5, childIndex: -1 }]);
  f.connection.processTurnPackets(); f.tick(15);
  assert.equal(area.isDestroyed(), true);
  assert.equal(f.quest.getStage(f.player), 14, 'the cancelled finish cannot commit after its timer expires');
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.OLD_CUP), 1);
  assert.ok(f.ship());
  await pandemoniumDeploy(f); f.tick(SCENE_OPENING); await f.finish();
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.OLD_CUP), 1);
});

test('Pandemonium scene death cleanup preserves the death pose and movement protection', async t => {
  const f = pandemoniumCinematicFixture(t);
  await pandemoniumDeploy(f); f.tick(SCENE_OPENING);
  const area = f.player.getPrivateArea();
  f.player.getSkillManager().setCurrentLevel(core.Skill.HITPOINTS, 0, false);
  f.player.isDying = true;
  f.player.performAnimation(new core.Animation(836)); // The existing PlayerDeathTask pose.
  const generation = f.player.getAnimationGeneration();
  f.tick(20); // The real area process observes a dying owner before the later respawn hooks.
  assert.equal(area.isDestroyed(), true);
  assert.equal(f.quest.getStage(f.player), 14);
  assert.equal(f.player.getAnimationGeneration(), generation, 'cleanup cannot reset the death task animation');
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), true);
  assert.equal(f.player.isUntargetable(), true);
  assert.equal(f.ship(), undefined, 'a dying player is not placed on a replacement tutorial ship');
});

test('Pandemonium saved shore completion and older later progress never restart the salvage scene', async t => {
  const f = pandemoniumCinematicFixture(t);
  await pandemoniumDeploy(f); f.tick(SCENE_OPENING); await f.finish();
  const { PlayerSave } = require('../dist/game/entity/impl/player/persistence/PlayerSave');
  const { JsonPlayerPersistence } = require('../plugins/persistence/JsonPlayerPersistence.plugin');
  const codec = new JsonPlayerPersistence();
  const roundTrip = player => codec.hydratePlayerSave(JSON.parse(
    JSON.stringify(PlayerSave.fromPlayer(player), codec.replacer.bind(codec)), codec.reviver.bind(codec)));
  const finished = pandemoniumShipFixture(t, 16, roundTrip(f.player));
  assert.equal(finished.quest.getStage(finished.player), 16);
  assert.equal(finished.ship(), undefined);
  assert.equal(finished.player.getInventory().getAmount(core.ItemIdentifiers.OLD_CUP), 1);
  assert.deepEqual([finished.player.getLocation().getX(), finished.player.getLocation().getY()], [3049,2970]);
  for (const stage of [16,18,20,28,34,46,50]) {
    const original = pandemoniumShipFixture(t, stage);
    original.player.getInventory().addItem(new core.Item(core.ItemIdentifiers.OLD_CUP, 1));
    const saved = roundTrip(original.player), restored = pandemoniumShipFixture(t, stage, saved);
    assert.equal(restored.quest.getStage(restored.player), stage, `existing current-version ${stage} progress is retained`);
    assert.equal(restored.ship(), undefined);
    assert.equal(restored.player.getInventory().getAmount(core.ItemIdentifiers.OLD_CUP), 1);
  }
  // c447b95b6: version two set 18-22 a line late; a version-two 18 save is at live's 20.
  const v2 = pandemoniumShipFixture(t, 18);
  v2.player.setAttribute('pandemonium:stage-version', 2);
  const moved = pandemoniumShipFixture(t, 18, roundTrip(v2.player));
  assert.equal(moved.quest.getStage(moved.player), 20, 'a version-two 18 save moves to live\'s 20');
  assert.equal(moved.ship(), undefined);
  const old = pandemoniumShipFixture(t, 16);
  old.player.setAttribute('pandemonium:stage-version', 0);
  const legacy = pandemoniumShipFixture(t, 16, roundTrip(old.player));
  assert.equal(legacy.quest.getStage(legacy.player), 46, 'the pre-existing invented-ladder migration remains intact');
  assert.equal(legacy.ship(), undefined);
});

test('Pandemonium native Will conversation returns to Port Sarim and permits boarding again', async t => {
  const f = pandemoniumShipFixture(t, 10);
  f.player.closeInterruptibleInterfaces(); f.player.setNeedsPlacement(false);
  const talk = async npc => {
    await f.connection.dispatch([{ type: 'npc_option', index: npc.getIndex(), clickType: 1 }]);
    f.connection.processTurnPackets();
    for (let n = 0; n < 6; n++) {
      core.TaskManager.processWalkTo(f.player.getIndex());
      f.player.getMovementQueue().beginCycle(); f.player.getMovementQueue().process(); core.TaskManager.process();
    }
  };
  const will = [...core.World.getNpcs()].find(npc => npc.getOwner() === f.player && npc.getId() === 14958);
  assert.ok(will); await talk(will);
  for (let n = 0; n < 30 && !MultiChatboxPrompt.getPending(f.player); n++) await nextLine(f);
  const option = MultiChatboxPrompt.getPending(f.player)?.options.indexOf('Actually, I want to go back to Port Sarim.') ?? -1;
  assert.ok(option >= 0); await choose(f, option + 1);
  for (let n = 0; n < 15 && f.player.getDialogueManager().getCurrent(); n++) await nextLine(f);
  for (let n = 0; n < 16; n++) core.TaskManager.process();
  assert.equal(f.ship(), undefined);
  assert.equal(f.quest.getStage(f.player), 10);
  assert.deepEqual([f.player.getLocation().getX(), f.player.getLocation().getY()], [3025,3208]);
  const dockWill = PM.spawnNpc({ id: core.NpcIdentifiers.WILL, x: 3025, y: 3209, wanderRadius: 0 });
  t.after(() => PM.removeNpc(dockWill));
  f.player.setNeedsPlacement(false);
  await talk(dockWill);
  for (let n = 0; n < 15 && !MultiChatboxPrompt.getPending(f.player); n++) await nextLine(f);
  const okay = MultiChatboxPrompt.getPending(f.player)?.options.indexOf('Okay.') ?? -1;
  assert.ok(okay >= 0); await choose(f, okay + 1);
  for (let n = 0; n < 15 && !f.ship(); n++) { await nextLine(f); core.TaskManager.process(); }
  assert.ok(f.ship(), 'the canonical return choice permits reboarding the owner-only tutorial');
  assert.equal(f.quest.getStage(f.player), 10);
});

function pandemoniumBoardingFixture(t, stage = 0, save) {
  const f = pandemoniumCinematicFixture(t, save, stage);
  f.npcClicks = 0;
  f.talk = async npc => {
    ++f.npcClicks;
    await f.connection.dispatch([{ type: 'npc_option', index: npc.getIndex(), clickType: 1 }]);
    f.connection.processTurnPackets(); f.tick(6);
  };
  if (!save && stage === 0) {
    f.player.moveTo(new core.Location(3025, 3209));
    f.dockWill = PM.spawnNpc({ id: core.NpcIdentifiers.WILL, x: 3025, y: 3208, wanderRadius: 0 });
    t.after(() => PM.removeNpc(f.dockWill));
    f.tick(3);
  }
  f.board = async (settle = 4) => {
    assert.equal(f.quest.getStage(f.player), 0, 'the interview starts from an actual fresh quest');
    await f.talk(f.dockWill);
    for (let n = 0; n < 100 && !f.ship(); n++) {
      const menu = MultiChatboxPrompt.getPending(f.player);
      if (menu) {
        const index = menu.options.findIndex(option => option === 'Yes.' || option === "I guess I'm ready...");
        assert.ok(index >= 0, JSON.stringify(menu)); await choose(f, index + 1); f.tick();
      } else await f.advance();
    }
    assert.ok(f.ship(), 'the actual interview action boards the owned tutorial ship');
    f.tick(settle);
  };
  f.operate = async part => {
    const ship = f.ship(), loc = ship.spec.locs.find(entry => entry.part === part);
    const actions = core.ObjectDefinition.forPlayer(loc.id, f.player).getActions();
    const clickType = actions.indexOf(part === 'helm' ? 'Navigate' : 'Set') + 1;
    assert.ok(clickType > 0);
    await f.connection.dispatch([{ type: 'object_option', id: loc.id,
      x: ship.boat.deckBaseX + loc.x, y: ship.boat.deckBaseY + loc.y, clickType }]);
    f.connection.processTurnPackets(); f.tick(8);
    return ship;
  };
  f.assertFreeShipCamera = () => {
    const protocol = require('../dist/net/protocol/ClientProtocol'), boat = f.ship().boat;
    const opcode = protocol.encodeCameraReset()[0];
    assert.equal(require('../dist/net/protocol/ServerPackets').SERVER_PACKET_LENGTHS[opcode], -1);
    const cameras = f.frames.filter(frame => frame[0] === opcode);
    assert.ok(cameras.every(frame => frame[1] === frame.length - 2));
    // All legacy, captured-rate and timed move/look variants in the actual client decoder.
    assert.ok(!cameras.some(frame => [1,2,4,5,8,9].includes(frame[2])), 'boarding sends no fixed camera position or look command');
    // Live moves the camera to the ship only once the helm is taken (rsprox 242).
    const target = protocol.encodeCameraTarget({ worldEntity: boat.entityIndex });
    assert.equal(f.frames.some(frame => frame.equals(target)), boat.helmPlayerId === f.player.getIndex(),
      'the camera follows the ship from the helm, and the player before that');
  };
  return f;
}

test('Pandemonium fresh native interview keeps the initial ship camera free', async t => {
  const f = pandemoniumBoardingFixture(t);
  await f.board(); f.assertFreeShipCamera();
});

test('Pandemonium fresh native boarding automatically plays both crew and the helm advances eight to ten', async t => {
  const f = pandemoniumBoardingFixture(t);
  await f.board();
  assert.equal(f.player.getDialogueManager().getCurrent()?.getText?.(), 'Lovely! The open sea!', 'boarding starts the canonical dialogue without another NPC click');
  assert.equal(f.quest.getStage(f.player), 6);
  const lines = [];
  for (let n = 0; n < 40 && f.player.getDialogueManager().isActive(); n++) {
    const current = f.player.getDialogueManager().getCurrent();
    if (current?.getText) lines.push({ text: current.getText().replace(/<br>/g, ' ').replace(/\s+/g, ' '), stage: f.quest.getStage(f.player) });
    await f.advance();
  }
  assert.ok(lines.some(line => line.text.includes("You're our new helm!")));
  assert.ok(lines.some(line => line.text.includes('Take the helm when ready.') && line.stage === 8), JSON.stringify(lines));
  assert.equal(f.npcClicks, 1, 'only the original dock interaction is needed');
  assert.equal(f.quest.getStage(f.player), 8);
  const will = f.owned().find(npc => npc.getId() === 14958);
  assert.equal(will.getInteractingMobile(), f.player, 'automatic Will uses the captured initial facing target');
  const ship = await f.operate('helm');
  assert.equal(f.quest.getStage(f.player), 10, 'the actual first helm interaction earns ten');
  assert.equal(ship.boat.helmPlayerId, f.player.getIndex());
  assert.equal(will.getInteractingMobile() === null, true, 'taking the helm releases the captured initial Will target');
  await f.operate('sails'); assert.equal(ship.boat.moveMode, 2);
});

test('Pandemonium native stage-eight checkpoint can take the helm without another acceptance menu', async t => {
  const f = pandemoniumBoardingFixture(t, 8);
  const will = f.owned().find(npc => npc.getId() === 14958), newerTarget = fixture(t).player;
  will.setMobileInteraction(newerTarget);
  const ship = await f.operate('helm');
  assert.equal(f.quest.getStage(f.player), 10);
  assert.equal(ship.boat.helmPlayerId, f.player.getIndex());
  assert.equal(will.getInteractingMobile() === newerTarget, true, 'taking the helm cannot clear a different newer NPC target');
});

test('Pandemonium native saved-ten helm and sails remain usable with a free ship camera', async t => {
  const f = pandemoniumBoardingFixture(t, 10);
  const { PlayerSave } = require('../dist/game/entity/impl/player/persistence/PlayerSave');
  const saved = PlayerSave.fromPlayer(f.player);
  PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  const resumed = pandemoniumBoardingFixture(t, 10, saved);
  const ship = await resumed.operate('helm');
  assert.equal(resumed.quest.getStage(resumed.player), 10);
  assert.equal(ship.boat.helmPlayerId, resumed.player.getIndex(), 'the screenshot stage-ten resume path can take its actual helm');
  await resumed.operate('sails'); assert.equal(ship.boat.moveMode, 2);
  resumed.assertFreeShipCamera();
});

test('Pandemonium pending automatic boarding preserves replacement UI and recovers through native Talk-to', async t => {
  const f = pandemoniumBoardingFixture(t);
  await f.board(0);
  assert.equal(f.player.getDialogueManager().getCurrent(), undefined, 'replacement arrives before the deferred automatic source');
  PM.createApi('BoardingReplacement').sendMultiChatboxPrompt(f.player, 'Keep this new choice', 'Yes', () => {}, 'No', () => {});
  const replacement = f.player.getDialogueManager().getCurrent();
  f.tick(4);
  assert.equal(f.player.getDialogueManager().getCurrent(), replacement);
  assert.equal(MultiChatboxPrompt.getPending(f.player).title, 'Keep this new choice');
  assert.equal(f.quest.getStage(f.player), 6);
  await f.connection.dispatch([{ type: 'interface_close' }]); f.connection.processTurnPackets();
  const will = f.owned().find(npc => npc.getId() === 14958);
  await f.talk(will);
  assert.equal(f.player.getDialogueManager().getCurrent()?.getText?.(), 'Lovely! The open sea!');
  assert.equal(f.quest.getStage(f.player), 6, 'retalk does not skip the unspoken instructions');
  for (let n = 0; n < 40 && f.player.getDialogueManager().isActive(); n++) await f.advance();
  assert.equal(f.quest.getStage(f.player), 8);
  const ship = await f.operate('helm'); assert.equal(ship.boat.helmPlayerId, f.player.getIndex());
});

test('Pandemonium pending boarding is retired on logout and a saved-six retry retains its own instructions', async t => {
  const f = pandemoniumBoardingFixture(t);
  await f.board(0);
  assert.equal(f.player.getDialogueManager().getCurrent(), undefined, 'logout retires the pending automatic source');
  const old = f.ship().boat;
  const { PlayerSave } = require('../dist/game/entity/impl/player/persistence/PlayerSave');
  const save = PlayerSave.fromPlayer(f.player);
  PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  f.tick(5);
  assert.equal(core.BoatManager.getBoat(old.entityIndex), undefined);
  assert.equal(f.player.getDialogueManager().getCurrent(), undefined, 'retired callbacks cannot start the old ship dialogue');
  const restored = pandemoniumBoardingFixture(t, 6, save);
  assert.equal(restored.quest.getStage(restored.player), 6);
  const will = restored.owned().find(npc => npc.getId() === 14958);
  await restored.talk(will);
  assert.equal(restored.quest.getStage(restored.player), 6);
  for (let n = 0; n < 40 && restored.player.getDialogueManager().isActive(); n++) await restored.advance();
  assert.equal(restored.quest.getStage(restored.player), 8);
  restored.assertFreeShipCamera();
});

test('Pandemonium stage-eight acknowledgement and stale menu cannot replace the actual helm checkpoint', async t => {
  const f = pandemoniumBoardingFixture(t, 8), will = f.owned().find(npc => npc.getId() === 14958);
  await f.talk(will);
  for (let n = 0; n < 12 && !MultiChatboxPrompt.getPending(f.player); n++) await f.advance();
  const index = MultiChatboxPrompt.getPending(f.player)?.options.indexOf("Okay, I'll get to it.") ?? -1;
  assert.ok(index >= 0); await choose(f, index + 1);
  assert.equal(f.quest.getStage(f.player), 8, 'acknowledging the route is not taking the helm');
  await f.connection.dispatch([{ type: 'interface_close' }]); f.connection.processTurnPackets();
  await choose(f, index + 1); f.tick();
  assert.equal(f.quest.getStage(f.player), 8);
  const ship = await f.operate('helm');
  assert.equal(f.quest.getStage(f.player), 10);
  assert.equal(ship.boat.helmPlayerId, f.player.getIndex());
});


function amikRoutingFixture(t) {
  const f = fixture(t), { player } = f;
  core.RegionManager.init();
  const quests = require('../plugins/quests/QuestRuntime').getRegisteredQuests();
  f.quest = key => { const quest = quests.find(q => q.key === key); assert.ok(quest, key); return quest; };
  for (const key of ['black_knights_fortress', 'druidic_ritual']) {
    const quest = f.quest(key); quest.setStage(player, quest.completionValue);
  }
  f.quest('recipe_for_disaster').setStage(player, 4);
  player.setAttribute(RFD_FEAST_SEEN, true);
  player.setAttribute(RFD_FEAST_PENDING, false);
  player.setAttribute('quest.points', 5);
  // Castle coordinates are Sir Amik's canonical npc-spawns.json entry.
  const tile = new core.Location(2960, 3336, 2);
  player.setLocation(new core.Location(tile.getX() + 1, tile.getY(), tile.getZ()));
  player.setNeedsPlacement(false);
  const id = core.NpcIdentifiers.SIR_AMIK_VARZE_4;
  f.npc = core.NPC.create(id, tile);
  const spawnedAmik = f.npc;
  t.after(() => {
    const index = spawnedAmik.getIndex();
    core.World.getNpcs().remove(spawnedAmik);
    assert.notEqual(core.World.getNpcs().get(index), spawnedAmik);
    assert.equal(spawnedAmik.isRegistered(), false);
  });
  assert.equal(core.World.getNpcs().add(spawnedAmik), true);
  assert.equal(core.World.getNpcs().get(spawnedAmik.getIndex()), spawnedAmik);
  f.operated = [];
  const operatedHooks = PM.customEventHooks.get('npc:operated') ?? [];
  const operatedStart = operatedHooks.length;
  t.after(() => PM.customEventHooks.get('npc:operated')?.splice(operatedStart));
  PM.createApi('AmikRoutingTest').onCustomEvent('npc:operated', event => {
    if (event.player === player) f.operated.push({ npcId: event.npcId, option: event.option });
  });
  f.messages = [];
  const send = player.sendMessage;
  t.mock.method(player, 'sendMessage', function(message) { f.messages.push(message); return send.call(this, message); });
  f.talk = async () => {
    player.closeInterruptibleInterfaces();
    const operatedBefore = f.operated.length;
    const actions = f.npc.getCurrentDefinition(player).getActions();
    const clickType = actions.indexOf('Talk-to') + 1;
    assert.ok(clickType > 0, 'canonical actor has Talk-to');
    await f.connection.dispatch([{ type: 'npc_option', index: f.npc.getIndex(), clickType }]);
    f.connection.processTurnPackets();
    for (let n = 0; n < 4; n++) {
      core.TaskManager.processWalkTo(player.getIndex());
      player.getMovementQueue().beginCycle(); player.getMovementQueue().process(); core.TaskManager.process();
    }
    assert.equal(f.operated.length, operatedBefore + 1, JSON.stringify({
      checkpoint: 'native NPC operation reached', player: player.getLocation(), npc: f.npc.getLocation(),
      contentId: f.npc.getContentId(player), messages: f.messages,
      current: player.getDialogueManager().getCurrent()?.getText(), pending: MultiChatboxPrompt.getPending(player),
    }));
  };
  return f;
}

test('castle Sir Amik starts Recruitment Drive after the RFD opening without Legends requirements', async t => {
  const f = amikRoutingFixture(t), { player } = f;
  const before = rfdSavedProgress(player);
  await f.talk();
  for (let n = 0; n < 16 && !MultiChatboxPrompt.getPending(player) && player.getDialogueManager().getCurrent(); n++) await nextLine(f);
  assert.equal(MultiChatboxPrompt.getPending(player)?.title, 'Start the Recruitment Drive quest?', JSON.stringify({ messages: f.messages, current: player.getDialogueManager().getCurrent()?.getText(), operated: f.operated }));
  assert.ok(!f.messages.some(text => text.includes("Legends' Quest")), 'no unrelated rescue refusal');
  await choose(f, 1);
  for (let n = 0; n < 12 && player.getDialogueManager().getCurrent(); n++) await nextLine(f);
  assert.equal(f.quest('recruitment_drive').getStage(player), 1);
  assert.equal(f.quest('legends_quest').getStage(player), 0);
  assert.equal(rfdSavedProgress(player), before, 'the rescue, points and inventory are unchanged');
  await f.talk();
  const lines = [];
  for (let n = 0; n < 10 && player.getDialogueManager().getCurrent(); n++) {
    lines.push(player.getDialogueManager().getCurrent().getText()); await nextLine(f);
  }
  // wrapText retains trailing spaces and the runner joins lines with another space.
  const expected = 'No, I am afraid not. I suggest you go meet Sir Tiffy in Falador Park, he will be expecting you.';
  assert.ok(lines.some(text => text.replace(/\s+/g, ' ').trim() === expected), JSON.stringify({
    checkpoint: 'started Recruitment route remains available', lines,
    pending: MultiChatboxPrompt.getPending(player), operated: f.operated, messages: f.messages,
  }));
});

test('castle Sir Amik transcript selector defers RFD to Recruitment Drive after the opening', t => {
  const f = amikRoutingFixture(t), { player, npc } = f;
  const index = require('../data/definitions/npc-dialogue-index.json');
  const pages = index[npc.getId()].map(entry => ({ ...entry, page: entry.page.replace(/^Transcript:/, '') }));
  const choice = PM.emitNpcDialogueVariant({ player, npc, npcId: npc.getId(), definition: npc.getCurrentDefinition(player), pages });
  assert.deepEqual(choice, { page: 'Recruitment Drive', variant: 'starting-out-talking-to-sir-amik-varze' });
});

test('castle Sir Amik still offers Black Knights Fortress after the RFD opening', async t => {
  const f = amikRoutingFixture(t), { player } = f;
  f.quest('black_knights_fortress').setStage(player, 0);
  player.setAttribute('quest.points', 12);
  await f.talk();
  for (let n = 0; n < 24 && !MultiChatboxPrompt.getPending(player) && player.getDialogueManager().getCurrent(); n++) await nextLine(f);
  for (const option of ['I seek a quest!', 'I laugh in the face of danger!']) {
    const selected = MultiChatboxPrompt.getPending(player)?.options.indexOf(option) ?? -1;
    assert.ok(selected >= 0, JSON.stringify({ option, pending: MultiChatboxPrompt.getPending(player), messages: f.messages, operated: f.operated }));
    await choose(f, selected + 1);
    for (let n = 0; n < 24 && !MultiChatboxPrompt.getPending(player) && player.getDialogueManager().getCurrent(); n++) await nextLine(f);
  }
  assert.equal(MultiChatboxPrompt.getPending(player)?.title, "Start the Black Knights' Fortress quest?", JSON.stringify({ messages: f.messages, current: player.getDialogueManager().getCurrent()?.getText(), operated: f.operated }));
  assert.equal(f.quest('recruitment_drive').getStage(player), 0);
  assert.ok(!f.messages.some(text => text.includes("Legends' Quest")));
});

test('Legends guard still refuses an ineligible player after the RFD opening', async t => {
  const f = amikRoutingFixture(t), { player } = f;
  const amik = f.npc;
  const guard = core.NPC.create(core.NpcIdentifiers.LEGENDS_GUARD, new core.Location(2728, 3348));
  t.after(() => {
    const index = guard.getIndex();
    core.World.getNpcs().remove(guard);
    assert.notEqual(core.World.getNpcs().get(index), guard);
    assert.equal(guard.isRegistered(), false);
    f.npc = amik;
  });
  assert.equal(core.World.getNpcs().add(guard), true);
  assert.equal(core.World.getNpcs().get(guard.getIndex()), guard);
  f.npc = guard;
  player.setLocation(new core.Location(2729, 3348)); player.setNeedsPlacement(false);
  const before = rfdSavedProgress(player);
  await f.talk();
  for (const option of ['How do I get in here?', 'Can I speak to someone in charge?', 'Can I go on the quest?']) {
    for (let n = 0; n < 20 && !MultiChatboxPrompt.getPending(player) && player.getDialogueManager().getCurrent(); n++) await nextLine(f);
    const selected = MultiChatboxPrompt.getPending(player)?.options.indexOf(option) ?? -1;
    assert.ok(selected >= 0, option); await choose(f, selected + 1);
  }
  const lines = [];
  for (let n = 0; n < 20 && !MultiChatboxPrompt.getPending(player) && player.getDialogueManager().getCurrent(); n++) {
    lines.push(player.getDialogueManager().getCurrent().getText()); await nextLine(f);
  }
  assert.ok(lines.some(text => text.startsWith("I'm very sorry but you need to complete more quests")), 'actual Legends requirements refusal remains');
  assert.equal(f.quest('legends_quest').getStage(player), 0);
  assert.equal(rfdSavedProgress(player), before);
});

test('Lost Tribe Mistag dialogue returns through the tunnel after the captured fade', async t => {
  const f = fixture(t), { player } = f;
  registeredQuest('the_lost_tribe').setStage(player, 9);
  player.setLocation(new core.Location(3318, 9616, 0));
  f.npc = core.NPC.create(core.NpcIdentifiers.MISTAG_3, new core.Location(3319, 9616, 0));
  PM.emitNpcInteraction({ player, npc: f.npc, npcId: f.npc.getId(), action: 'Talk-to', clickType: 1, handled: false });
  for (let n = 0; n < 10 && !MultiChatboxPrompt.getPending(player); n++) await nextLine(f);
  const options = MultiChatboxPrompt.getPending(player)?.options ?? [];
  const option = options.indexOf('Can you show me the way out of the mines?');
  assert.ok(option >= 0, 'the real quest dialogue offers the return route');
  await choose(f, option + 1);
  for (let n = 0; n < 8 && player.getDialogueManager().getCurrent(); n++) await nextLine(f);
  assert.deepEqual([player.getLocation().getX(), player.getLocation().getY()], [3318, 9616], 'the crossing does not move on the message tick');
  for (let n = 0; n < 3; n++) core.TaskManager.process();
  assert.deepEqual([player.getLocation().getX(), player.getLocation().getY()], [3235, 9610]);
  for (let n = 0; n < 3; n++) core.TaskManager.process();
});

function lostTribeSilverwareFixture(t, { ham = 2, stage = 9, contact = 2, silverware = true } = {}) {
  const f = fixture(t);
  f.quest = registeredQuest('the_lost_tribe');
  f.quest.setStage(f.player, stage);
  f.player.setAttribute('quest.the_lost_tribe.ham', ham);
  f.player.setAttribute('quest.the_lost_tribe.contact', contact);
  f.npc = core.NPC.create(core.NpcIdentifiers.DUKE_HORACIO, new core.Location(3211, 3220, 1));
  if (silverware) f.player.getInventory().add(new core.Item(core.ItemIdentifiers.SILVERWARE, 1), false);
  f.talk = () => PM.emitNpcInteraction({ player: f.player, npc: f.npc, npcId: f.npc.getId(), action: 'Talk-to', clickType: 1, handled: false });
  f.search = () => {
    const id = core.ObjectIdentifiers.CRATE_65, location = new core.Location(3152, 9645, 0);
    const object = new core.GameObject(id, location, 10, 0, null);
    return PM.emitObjectInteraction({ player: f.player, object, location,
      objectId: id, x: 3152, y: 9645, z: 0, option: 'Search', clickType: 1, handled: false });
  };
  return f;
}
async function lostTribeContinue(f) {
  const group = f.player.getPacketSender().getChatboxGroupId();
  await f.connection.dispatch([{ type: 'dialogue_continue', widgetId: (group << 16) | 5, childIndex: -1 }]);
  f.connection.processTurnPackets();
}
async function lostTribeHandIn(f) {
  f.talk();
  for (let n = 0; n < 10 && !MultiChatboxPrompt.getPending(f.player); n++) await lostTribeContinue(f);
  const options = MultiChatboxPrompt.getPending(f.player)?.options ?? [];
  const index = options.indexOf('I found the missing silverware in the HAM cave!');
  assert.ok(index >= 0, 'actual Duke transcript offers the hand-in');
  await choose(f, index + 1);
  for (let n = 0; n < 20 && f.player.getDialogueManager().getCurrent(); n++) await lostTribeContinue(f);
}
test('Lost Tribe silverware stays owned across Duke opener cancellation and signs only at real hand-in (#2893)', async t => {
  const f = lostTribeSilverwareFixture(t), I = core.ItemIdentifiers;
  assert.equal(f.talk(), true);
  assert.equal(f.player.getInventory().getAmount(I.SILVERWARE), 1, 'opening Duke dialogue does not consume the item');
  f.player.closeInterruptibleInterfaces();
  assert.equal(f.quest.getStage(f.player), 9);
  for (let n = f.player.getInventory().getFreeSlots(); n > 0; n--) f.player.getInventory().add(new core.Item(I.BRONZE_DAGGER, 1), false);
  assert.equal(f.player.getInventory().getFreeSlots(), 0);
  await lostTribeHandIn(f);
  assert.equal(f.quest.getStage(f.player), 10);
  assert.equal(f.player.getInventory().getAmount(I.SILVERWARE), 0);
  assert.equal(f.player.getInventory().getAmount(I.PEACE_TREATY), 1, 'silverware slot becomes treaty even with full inventory');
  f.player.closeInterruptibleInterfaces(); f.talk();
  assert.equal(f.player.getInventory().getAmount(I.PEACE_TREATY), 1, 'retalk does not duplicate treaty');
});
test('Lost Tribe silverware lost during the hand-in ends the talk before the signing line, with no treaty', async t => {
  const f = lostTribeSilverwareFixture(t), I = core.ItemIdentifiers;
  f.talk();
  for (let n = 0; n < 10 && !MultiChatboxPrompt.getPending(f.player); n++) await lostTribeContinue(f);
  const options = MultiChatboxPrompt.getPending(f.player)?.options ?? [];
  await choose(f, options.indexOf('I found the missing silverware in the HAM cave!') + 1);
  f.player.getInventory().deleteNumber(I.SILVERWARE, 1); // dropped while the Duke speaks
  const shown = [];
  for (let n = 0; n < 20 && f.player.getDialogueManager().getCurrent(); n++) {
    shown.push(String(f.player.getDialogueManager().getCurrent()?.getText?.() ?? ''));
    await lostTribeContinue(f);
  }
  assert.ok(shown.some(text => text.includes('Get out of my castle')), 'the hand-in played up to the signing');
  assert.equal(shown.some(text => text.includes('signs it')), false, 'no signing line without the silverware');
  assert.equal(shown.some(text => text.includes('This peace treaty')), false);
  assert.equal(f.quest.getStage(f.player), 9);
  assert.equal(f.player.getInventory().getAmount(I.PEACE_TREATY), 0);
  assert.equal(f.player.getDialogueManager().isActive(), false, 'the conversation ended');
  // The crate gives it back and the hand-in then signs.
  f.search();
  for (let n = 0; n < 5 && f.player.getDialogueManager().getCurrent(); n++) await lostTribeContinue(f);
  assert.equal(f.player.getInventory().getAmount(I.SILVERWARE), 1);
  await lostTribeHandIn(f);
  assert.equal(f.quest.getStage(f.player), 10);
});
test('Lost Tribe historical consumed silverware can be recovered from the real crate and handed in after save reload (#2893)', async t => {
  const f = lostTribeSilverwareFixture(t, { silverware: false }), I = core.ItemIdentifiers;
  const save = require('../dist/game/entity/impl/player/persistence/PlayerSave').PlayerSave.fromPlayer(f.player);
  const restored = lostTribeSilverwareFixture(t, { silverware: false });
  save.applyToPlayer(restored.player);
  restored.search();
  for (let n = 0; n < 12 && restored.player.getDialogueManager().getCurrent(); n++) await lostTribeContinue(restored);
  assert.equal(restored.player.getInventory().getAmount(I.SILVERWARE), 1, 'ham2 without item remains recoverable');
  restored.search();
  assert.equal(restored.player.getInventory().getAmount(I.SILVERWARE), 1, 'no duplicate silverware');
  await lostTribeHandIn(restored);
  assert.equal(restored.quest.getStage(restored.player), 10);
  assert.equal(restored.player.getInventory().getAmount(I.PEACE_TREATY), 1);
});

test('Lost Tribe silverware search preserves capacity, duplicate and stage/contact gates (#2893)', async t => {
  const I = core.ItemIdentifiers;
  for (const ham of [0, 2]) {
    const f = lostTribeSilverwareFixture(t, { ham, silverware: false });
    for (let n = 0; n < 28; n++) f.player.getInventory().add(new core.Item(I.BRONZE_DAGGER, 1), false);
    f.search();
    assert.equal(f.player.getInventory().getAmount(I.SILVERWARE), 0, 'full inventory cannot acquire silverware');
    assert.equal(f.player.getAttribute('quest.the_lost_tribe.ham'), ham, 'failed acquisition preserves progress');
    f.player.closeInterruptibleInterfaces();
    f.player.getInventory().deleteNumber(I.BRONZE_DAGGER, 1);
    f.search();
    for (let n = 0; n < 12 && f.player.getDialogueManager().getCurrent(); n++) await lostTribeContinue(f);
    assert.equal(f.player.getInventory().getAmount(I.SILVERWARE), 1);
    f.search();
    assert.equal(f.player.getInventory().getAmount(I.SILVERWARE), 1, 'repeat does not duplicate');
  }
  const banked = lostTribeSilverwareFixture(t, { silverware: false });
  banked.player.getBank(0).add(new core.Item(I.SILVERWARE, 1), false);
  banked.search();
  assert.equal(banked.player.getInventory().getAmount(I.SILVERWARE), 0, 'banked silverware is not lost');
  assert.equal(banked.player.getBanks()[0].getAmount(I.SILVERWARE), 1);
  for (const setup of [{ stage: 8 }, { stage: 10 }, { stage: 12 }, { contact: 1 }]) {
    const f = lostTribeSilverwareFixture(t, { ...setup, silverware: false });
    f.search();
    assert.equal(f.player.getInventory().getAmount(I.SILVERWARE), 0, 'only the current objective can recover it');
    assert.equal(f.quest.getStage(f.player), setup.stage ?? 9);
  }
});

// The Lost Tribe against rsprox 20261112T152024-5ab63b4 (revision 242, the whole quest; docs/quests/the-lost-tribe.md).
const LT_WITNESS = 'lost-tribe:witness';
const LT_HANS = 2; // Witness.LostTribe.js: 1 Cook, 2 Hans, 3 Bob, 4 Father Aereck
function lostTribeFixture(t, stage, at = [3208, 3220, 0]) {
  const f = fixture(t);
  f.quest = registeredQuest('the_lost_tribe');
  f.quest.setStage(f.player, stage);
  f.player.setLocation(new core.Location(...at));
  f.varbits = [];
  const sender = f.player.getPacketSender();
  const varbit = sender.sendVarbit.bind(sender);
  t.mock.method(sender, 'sendVarbit', (id, value) => { f.varbits.push([id, value]); return varbit(id, value); });
  f.animations = [];
  const animate = f.player.performAnimation.bind(f.player);
  t.mock.method(f.player, 'performAnimation', (animation) => { f.animations.push([f.tick, animation.getId(), animation.getDelay?.() ?? 0]); return animate(animation); });
  f.tick = 0;
  f.process = (ticks = 1) => { for (let n = 0; n < ticks; n++) { f.tick++; core.TaskManager.process(); } };
  f.talk = (npc) => PM.emitNpcInteraction({ player: f.player, npc, npcId: npc.getContentId?.(f.player) ?? npc.getId(), action: 'Talk-to', clickType: 1, handled: false });
  f.current = () => f.player.getDialogueManager().getCurrent();
  f.text = () => String(f.current()?.getText?.() ?? '').replace(/\s+/g, ' ');
  return f;
}
async function lostTribeChoose(f, option) {
  const options = MultiChatboxPrompt.getPending(f.player)?.options ?? [];
  const index = options.indexOf(option);
  assert.ok(index >= 0, `the menu offers "${option}" (${options.join(' | ')})`);
  await choose(f, index + 1);
}
async function lostTribeLines(f, max = 12) {
  const lines = [];
  for (let n = 0; n < max && f.current(); n++) {
    lines.push({ text: f.text(), npcId: f.current().getNpcId?.(), name: f.current().speakerName, stage: f.quest.getStage(f.player) });
    await nextLine(f);
  }
  return lines;
}

test('Lost Tribe: every transcript step id the quest keys on is in the imported dialogue data', () => {
  // A transcript refresh renumbers ids (revision 15398483 moved the Dragon Slayer and Rune
  // Mysteries conditions); a stale id silently stops matching, so pin them to the data.
  const fs = require('node:fs');
  const data = require('../data/definitions/npc-dialogues.json');
  const ids = new Set();
  (function walk(node) {
    if (Array.isArray(node)) node.forEach(walk);
    else if (node && typeof node === 'object') { if (typeof node.id === 'string') ids.add(node.id); Object.values(node).forEach(walk); }
  })(['The Lost Tribe', 'Kazgar', 'Mistag'].map((page) => data[page]));
  const sources = ['../plugins/quests/quests/LostTribe.Quest.js', '../plugins/quests/losttribe/Treaty.LostTribe.js']
    .map((file) => fs.readFileSync(path.join(__dirname, file), 'utf8')).join('\n');
  const used = [...sources.matchAll(/_(?:CONDITION|ACTION|MESSAGE)_ID = "([^"]+)"|const (?:TITLE|COMPLETE) = "([^"]+)"/g)].map((m) => m[1] ?? m[2]);
  assert.ok(used.length >= 20, `found the quest's step ids (${used.length})`);
  assert.deepEqual(used.filter((id) => !ids.has(id)), [], 'no step id is missing from the data');
});

// lost_tribe_contact (varbit 537) names the witness; the client's Quest Helper reads it. rsprox.com d205f0c7
// tick 236 (the Cook), d00b6958 tick 174 (Hans), 26131eda tick 5100 (Bob), 30e858e7 tick 2645 (Father Aereck).
const LT_CONTACT = { 1: 2, 2: 0, 3: 1, 4: 3 };
const lostTribeContact = (f) => f.varbits.filter(([id]) => id === 537).at(-1)?.[1];
function lostTribeReady(player) {
  startSkillLevels(player, 20);
  completePrerequisites(player, ['goblin_diplomacy', 'rune_mysteries']);
}
async function lostTribeAccept(f) {
  f.talk(core.NPC.create(core.NpcIdentifiers.SIGMUND_13, new core.Location(3211, 3219, 1)));
  for (const option of ['Do you have any quests for me?', 'Yes.']) {
    for (let n = 0; n < 6 && !MultiChatboxPrompt.getPending(f.player); n++) await nextLine(f);
    await lostTribeChoose(f, option);
  }
}

test('Lost Tribe starts on Sigmund\'s reply, picks one of the four cellar witnesses and names them in lost_tribe_contact', async t => {
  const f = lostTribeFixture(t, 0, [3210, 3219, 1]);
  lostTribeReady(f.player);
  await lostTribeAccept(f);
  assert.equal(f.text(), 'So what do you need me to do?');
  assert.equal(f.quest.getStage(f.player), 0, 'not started while the player still asks');
  await nextLine(f);
  assert.match(f.text(), /^You should ask people around the town about it/);
  assert.equal(f.quest.getStage(f.player), 1);
  assert.equal(lostTribeContact(f), LT_CONTACT[f.player.getAttribute(LT_WITNESS)], 'the picked witness is published');
  for (const [witness, contact] of Object.entries(LT_CONTACT)) {
    f.player.setAttribute(LT_WITNESS, Number(witness));
    PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername(), isNewAccount: false });
    assert.equal(lostTribeContact(f), contact, `witness ${witness} after a login`);
  }
  const legacy = lostTribeFixture(t, 3);
  const duke = core.NPC.create(core.NpcIdentifiers.DUKE_HORACIO, new core.Location(3211, 3220, 1));
  legacy.player.setLocation(new core.Location(3211, 3221, 1));
  legacy.talk(duke);
  assert.equal(legacy.player.getAttribute(LT_WITNESS), 3, 'an old save already told the Duke about Bob');
  assert.equal(lostTribeContact(legacy), 1);
});

test('Lost Tribe: a save from before the witness was stored gets one at login, and the client is told that one', t => {
  const { PlayerSave } = require('../dist/game/entity/impl/player/persistence/PlayerSave');
  const { JsonPlayerPersistence } = require('../plugins/persistence/JsonPlayerPersistence.plugin');
  const codec = new JsonPlayerPersistence();
  // The save file of a player at `stage`, without the witness's key unless one is given; read back and logged in.
  const relogin = (stage, { witness, restlessGhost = false } = {}) => {
    const before = lostTribeFixture(t, stage), after = lostTribeFixture(t, 0);
    if (restlessGhost) registeredQuest('the_restless_ghost').setStage(before.player, 1);
    if (witness) before.player.setAttribute(LT_WITNESS, witness);
    const file = JSON.parse(JSON.stringify(PlayerSave.fromPlayer(before.player), codec.replacer.bind(codec)));
    const saved = JSON.stringify(file).includes(LT_WITNESS);
    if (!witness) {
      (function strip(node) {
        if (!node || typeof node !== 'object') return;
        delete node[LT_WITNESS];
        Object.values(node).forEach(strip);
      })(file);
      assert.ok(!JSON.stringify(file).includes(LT_WITNESS), 'the save lacks the key');
    } else assert.ok(saved, 'the witness is saved');
    codec.hydratePlayerSave(JSON.parse(JSON.stringify(file), codec.reviver.bind(codec))).applyToPlayer(after.player);
    assert.equal(after.quest.getStage(after.player), stage);
    after.varbits.length = 0;
    PM.emitPlayerLogin({ player: after.player, username: after.player.getUsername(), isNewAccount: false });
    return { stored: Number(after.player.getAttribute(LT_WITNESS)) || 0, contact: lostTribeContact(after) };
  };
  assert.deepEqual(relogin(0), { stored: 0, contact: 0 }, 'nobody before the quest starts');
  const picked = new Set();
  for (let n = 0; n < 60; n++) {
    const { stored, contact } = relogin(1);
    assert.equal(contact, LT_CONTACT[stored], `witness ${stored} is the one published`);
    picked.add(stored);
  }
  assert.deepEqual([...picked].sort(), [1, 2, 3, 4], 'any of the four while still asking around');
  for (let n = 0; n < 30; n++) {
    const { stored, contact } = relogin(1, { restlessGhost: true });
    assert.ok([1, 2, 3].includes(stored), 'not Father Aereck while The Restless Ghost is under way');
    assert.equal(contact, LT_CONTACT[stored]);
  }
  for (let stage = 2; stage <= 12; stage++) assert.deepEqual(relogin(stage), { stored: 3, contact: 1 }, `Bob at stage ${stage}`);
  for (const witness of [1, 2, 3, 4]) {
    for (const stage of [1, 2, 12]) assert.deepEqual(relogin(stage, { witness }), { stored: witness, contact: LT_CONTACT[witness] }, 'a stored witness is kept');
  }
});

test('Lost Tribe: the journal names the player\'s own witness, and Bob on a save from before one was stored', t => {
  const { openJournal } = require('../plugins/quests/QuestRuntime');
  const journal = (witness) => {
    const f = lostTribeFixture(t, 2); // told by the witness, the Duke not yet
    if (witness) f.player.setAttribute(LT_WITNESS, witness);
    else {
      assert.equal(Number(f.player.getAttribute(LT_WITNESS)) || 0, 0, 'none stored');
      PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername(), isNewAccount: false });
    }
    const sent = [];
    const sender = f.player.getPacketSender(), send = sender.sendString.bind(sender);
    t.mock.method(sender, 'sendString', (text, id) => { sent.push(String(text)); return send(text, id); });
    openJournal(f.player, f.quest);
    return sent.map((text) => text.replace(/<[^>]*>/g, '')).filter((text) => / saw /.test(text) || / saw\.$/.test(text));
  };
  // How the Duke's and Sigmund's recorded lines call each of them.
  for (const [witness, subject, mid] of [[1, 'The cook', 'the cook'], [2, 'Hans', 'Hans'], [3, 'Bob', 'Bob'], [4, 'Father Aereck', 'Father Aereck'], [undefined, 'Bob', 'Bob']]) {
    assert.deepEqual(journal(witness), [
      `${subject} saw a goblin-like creature in the cellar`,
      `I should tell Duke Horacio what ${mid} saw.`,
    ], `witness ${witness}`);
  }
});

test('Lost Tribe witness: Hans tells what he saw as live did, the others answer as themselves (ticks 62-121)', async t => {
  const f = lostTribeFixture(t, 1, [3207, 3232, 0]);
  f.player.setAttribute(LT_WITNESS, LT_HANS);
  const hans = core.NPC.create(core.NpcIdentifiers.HANS, new core.Location(3207, 3233, 0));
  assert.equal(f.talk(hans), true);
  await lostTribeLines(f, 2);
  await lostTribeChoose(f, 'Do you know what happened in the cellar?');
  const lines = await lostTribeLines(f);
  assert.equal(lines[0].text, 'Do you know what happened in the castle cellar?');
  assert.match(lines[1].text, /^Last night I was in the kitchen/);
  assert.ok(lines.slice(1).filter((line) => line.npcId !== undefined && !/^I believe you/.test(line.text))
    .every((line) => line.npcId === core.NpcIdentifiers.HANS && line.name === 'Hans'), 'the witness lines are Hans\'s');
  const thanks = lines.find((line) => line.text.startsWith('Thank you, '));
  assert.ok(thanks, 'Hans thanks the player');
  assert.equal(f.quest.getStage(f.player), 2, 'his last line moves the quest on');
  assert.equal(f.varbits.filter(([id]) => id === 532).at(-1)[1], 2, 'lost_tribe_quest 1 -> 2');

  // The Cook is not this player's witness: his own cellar answer, no progress.
  const other = lostTribeFixture(t, 1, [3209, 3214, 0]);
  other.player.setAttribute(LT_WITNESS, LT_HANS);
  const cook = core.NPC.create(core.NpcIdentifiers.COOK_7, new core.Location(3209, 3215, 0));
  other.talk(cook);
  await lostTribeLines(other, 2);
  await lostTribeChoose(other, 'Do you know what happened in the castle cellar?');
  const cookLines = await lostTribeLines(other);
  assert.match(cookLines.map((line) => line.text).join(' '), /rock dust everywhere/);
  assert.equal(other.quest.getStage(other.player), 1);

  // Father Aereck answers too (issue #4071's missing option). The re-fetched Wiki gives his prayers and Saradomin
  // options their lines, so all four show.
  const church = lostTribeFixture(t, 1, [3244, 3207, 0]);
  church.player.setAttribute(LT_WITNESS, LT_HANS);
  const aereck = core.NPC.create(core.NpcIdentifiers.FATHER_AERECK, new core.Location(3244, 3206, 0));
  assert.equal(church.talk(aereck), true);
  await lostTribeLines(church, 2);
  assert.deepEqual(MultiChatboxPrompt.getPending(church.player)?.options,
    ['Could you tell me more about prayers?', 'Could you tell me more about Saradomin?',
      'Do you know what happened in the castle cellar?', "I'd better be going."]);
  await lostTribeChoose(church, 'Do you know what happened in the castle cellar?');
  assert.match((await lostTribeLines(church)).map((line) => line.text).join(' '), /It's a shame, isn't it\?/);
  // Mid-Restless Ghost he keeps that quest's dialogue, and he is never picked as the witness.
  const ghost = registeredQuest('the_restless_ghost');
  ghost.setStage(church.player, 1);
  church.player.closeInterruptibleInterfaces();
  church.talk(aereck);
  assert.doesNotMatch(String(MultiChatboxPrompt.getPending(church.player)?.options ?? ''), /castle cellar/);
  church.player.closeInterruptibleInterfaces();
  church.player.setAttribute(LT_WITNESS, 4);
  church.talk(hans);
  assert.notEqual(church.player.getAttribute(LT_WITNESS), 4, 'a saved Aereck witness is swapped while still asking around');
  church.player.closeInterruptibleInterfaces();
  lostTribeReady(church.player);
  for (let n = 0; n < 40; n++) {
    church.player.setAttribute(LT_WITNESS, 0);
    church.quest.setStage(church.player, 0);
    await lostTribeAccept(church);
    await nextLine(church);
    church.player.closeInterruptibleInterfaces();
    assert.equal(church.quest.getStage(church.player), 1);
    assert.ok([1, 2, 3].includes(church.player.getAttribute(LT_WITNESS)));
    assert.notEqual(church.player.getAttribute(LT_WITNESS), 4, 'not Father Aereck while The Restless Ghost is under way');
  }

  // The Duke hears the witness's name, and gives permission once his last line is continued
  // (rsprox.com 30e858e7 ticks 2916-2920, d00b6958 ticks 381-386).
  const duke = core.NPC.create(core.NpcIdentifiers.DUKE_HORACIO, new core.Location(3211, 3220, 1));
  f.player.setLocation(new core.Location(3211, 3221, 1));
  f.talk(duke);
  await lostTribeLines(f, 2);
  await lostTribeChoose(f, 'Hans says he saw something in the cellar');
  const duke2 = await lostTribeLines(f, 10);
  assert.equal(duke2[0].text, 'Hans says he saw something in the cellar. Like a goblin with big eyes.');
  assert.match(duke2.at(-1).text, /^Hmm, very well/);
  assert.ok(duke2.every((line) => line.stage === 2), 'no permission until that line is continued');
  assert.equal(f.quest.getStage(f.player), 3);
});

test('Lost Tribe: Sigmund vouches for the player once, by Elvarg or else by the talisman', async t => {
  for (const [done, said] of [[['rune_mysteries'], /took that talisman/], [['rune_mysteries', 'dragon_slayer_i'], /defeated the dragon Elvarg/]]) {
    const f = lostTribeFixture(t, 2, [3211, 3221, 1]);
    completePrerequisites(f.player, done);
    f.player.setAttribute(LT_WITNESS, LT_HANS);
    f.talk(core.NPC.create(core.NpcIdentifiers.DUKE_HORACIO, new core.Location(3211, 3220, 1)));
    await lostTribeLines(f, 2);
    await lostTribeChoose(f, 'Hans says he saw something in the cellar');
    const vouched = (await lostTribeLines(f)).map((line) => line.text).filter((text) => text.startsWith('Your grace, th'));
    assert.equal(vouched.length, 1, JSON.stringify(vouched));
    assert.match(vouched[0], said);
  }
});

test('Lost Tribe cellar hole squeezes across both ways with the captured animations; no light warns first (ticks 191-245)', async t => {
  const f = lostTribeFixture(t, 4, [3219, 9618, 0]);
  core.RegionManager.init();
  const wall = (x, id) => {
    const location = new core.Location(x, 9618, 0);
    const object = new core.GameObject(id, location, 4, 0, null);
    return PM.emitObjectInteraction({ player: f.player, object, location, objectId: id, x, y: 9618, z: 0,
      option: 'Squeeze-through', clickType: 1, handled: false, definition: core.ObjectDefinition.forId(core.ObjectIdentifiers.HOLE_8) });
  };
  const messages = [];
  const say = f.player.sendMessage.bind(f.player);
  t.mock.method(f.player, 'sendMessage', (text) => { messages.push([f.tick, text]); return say(text); });
  f.player.getInventory().add(new core.Item(core.ItemIdentifiers.LIT_TORCH, 1), false);
  wall(3219, core.ObjectIdentifiers.LOST_TRIBE_CELLAR_WALL ?? 6898);
  assert.deepEqual(messages, [[0, 'You squeeze through the hole.']]);
  f.process();
  assert.deepEqual(f.animations.at(-1).slice(0, 2), [1, 746], 'human_pipesqueeze the next tick');
  assert.equal(f.player.getLocation().getX(), 3219);
  f.process();
  assert.deepEqual([f.player.getLocation().getX(), f.player.getLocation().getY()], [3221, 9618], 'two tiles across');
  assert.deepEqual(f.animations.at(-1).slice(0, 2), [2, 748], 'human_pipeunsqueeze on landing');
  // Back out from the tunnel side lands in the cellar, not further in.
  wall(3221, 6899);
  f.process(2);
  assert.deepEqual([f.player.getLocation().getX(), f.player.getLocation().getY()], [3219, 9618]);
  // Without a light source the dark warning (cws_warning_16) comes first.
  f.player.getInventory().deleteNumber(core.ItemIdentifiers.LIT_TORCH, 1);
  const opened = [];
  const sender = f.player.getPacketSender();
  const open = sender.sendInterface.bind(sender);
  t.mock.method(sender, 'sendInterface', (id) => { opened.push(id); return open(id); });
  wall(3219, 6898);
  assert.deepEqual(opened, [569]);
  assert.deepEqual(f.varbits.filter(([id]) => id === 3866).at(-1), [3866, 1]);
  f.process(2);
  assert.equal(f.player.getLocation().getX(), 3219, 'nothing happens until the warning is answered');
  await f.connection.dispatch([{ type: 'widget_action', widgetId: (569 << 16) | 17, groupId: 569, childId: 17, slot: -1, buttonNum: 1 }]);
  f.connection.processTurnPackets();
  f.process(2);
  assert.equal(f.player.getLocation().getX(), 3221, '"Yes I am sure." squeezes through');
});

test('Lost Tribe bookcase: the first search takes the book; later ones find nothing four ticks on (ticks 363-374)', async t => {
  const f = lostTribeFixture(t, 6, [3208, 3496, 0]);
  const location = new core.Location(3207, 3496, 0);
  const bookcase = new core.GameObject(core.ObjectIdentifiers.BOOKCASE_25, location, 10, 0, null);
  const search = () => PM.emitObjectInteraction({ player: f.player, object: bookcase, location, objectId: bookcase.getId(),
    x: 3207, y: 3496, z: 0, option: 'Search', clickType: 1, handled: false });
  search();
  const lines = await lostTribeLines(f);
  assert.deepEqual(lines.map((line) => line.text), ["'A History of the Goblin Race'. This must be it.", 'You take the book from the bookcase.'],
    'no Reldo first, and the reading is the book\'s own');
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.GOBLIN_SYMBOL_BOOK), 1);
  const messages = [];
  t.mock.method(f.player, 'sendMessage', (text) => messages.push([f.tick, text]));
  search();
  f.process(4);
  assert.deepEqual(messages, [[0, 'You search the bookcase...'], [4, 'You find nothing of interest.']]);

  // A full inventory leaves the book on the shelf, with no take box.
  const full = lostTribeFixture(t, 6, [3208, 3496, 0]);
  for (let n = full.player.getInventory().getFreeSlots(); n > 0; n--) full.player.getInventory().add(new core.Item(core.ItemIdentifiers.BRONZE_DAGGER, 1), false);
  PM.emitObjectInteraction({ player: full.player, object: bookcase, location, objectId: bookcase.getId(),
    x: 3207, y: 3496, z: 0, option: 'Search', clickType: 1, handled: false });
  const fullLines = await lostTribeLines(full);
  assert.ok(!fullLines.some((line) => line.text.startsWith('You take the book')), JSON.stringify(fullLines));
  assert.equal(full.player.getInventory().getAmount(core.ItemIdentifiers.GOBLIN_SYMBOL_BOOK), 0);
});

test('Lost Tribe generals show both greetings after "Watch." on the captured ticks (518-529)', async t => {
  const f = lostTribeFixture(t, 8, [2957, 3510, 0]);
  const wartface = core.NPC.create(core.NpcIdentifiers.GENERAL_WARTFACE, new core.Location(2957, 3511, 0));
  const bentnoze = core.NPC.create(core.NpcIdentifiers.GENERAL_BENTNOZE, new core.Location(2958, 3510, 0));
  const npcAnimations = [];
  for (const npc of [wartface, bentnoze]) {
    const animate = npc.performAnimation.bind(npc);
    t.mock.method(npc, 'performAnimation', (animation) => { npcAnimations.push([f.tick, npc.getId(), animation.getId()]); return animate(animation); });
  }
  t.mock.method(f.player, 'getLocalNpcs', () => [wartface, bentnoze]);
  f.talk(wartface);
  const route = ['Have you ever heard of the Dorgeshuun?', 'It doesn\'t really matter', 'Well either way they refused to fight',
    'Well I found a brooch underground...', 'Well why not show me both greetings?'];
  for (const option of route) {
    for (let n = 0; n < 12 && !MultiChatboxPrompt.getPending(f.player); n++) await nextLine(f);
    await lostTribeChoose(f, option);
  }
  for (let n = 0; n < 4 && f.text() !== 'That good idea. Watch.'; n++) await nextLine(f);
  assert.equal(f.text(), 'That good idea. Watch.');
  await nextLine(f);
  assert.equal(f.current(), undefined, 'the chat closes for the demonstration');
  assert.equal(f.varbits.filter(([id]) => id === 532).at(-1)[1], 7, 'lost_tribe_quest 6 -> 7 on the continue');
  f.process(9);
  assert.deepEqual(f.animations.map(([tick, id, delay]) => [tick, id, delay]), [[1, 2128, 45], [5, 2127, 45]]);
  assert.deepEqual(npcAnimations, [[1, bentnoze.getId(), 6137], [5, wartface.getId(), 6136]]);
  assert.equal(f.text(), 'The goblins show you the Goblin Victory Salute and Goblin Bow.');
});

test('Lost Tribe Mistag panics at every Talk-to and greets the Goblin Bow emote by himself (ticks 845-869)', async t => {
  const f = lostTribeFixture(t, 8, [3317, 9611, 0]);
  f.player.setAttribute('lost-tribe:emotes-taught', true);
  const mistag = core.NPC.create(5324, new core.Location(3318, 9611, 0));
  t.mock.method(f.player, 'getLocalNpcs', () => [mistag]);
  for (let talk = 0; talk < 2; talk++) {
    f.talk(mistag);
    const lines = await lostTribeLines(f);
    assert.deepEqual(lines.map((line) => line.text), ['Who...who are you? How did you get in here?',
      'Help! A surface-dweller this deep in our mines? We will all be destroyed!']);
  }
  assert.equal(f.quest.getStage(f.player), 8);
  assert.ok(!f.varbits.some(([id, value]) => id === 535 && value !== 0), 'mistag_denial stays 0, as live');
  PM.emitCustomEvent('player:emote', { player: f.player, slot: 23, sequence: 2128 });
  assert.equal(f.text(), 'Eeek! The war-dance!');
  await lostTribeLines(f);
  PM.emitCustomEvent('player:emote', { player: f.player, slot: 22, sequence: 2127 });
  const bows = [];
  const animate = mistag.performAnimation.bind(mistag);
  t.mock.method(mistag, 'performAnimation', (animation) => { bows.push(animation.getId()); return animate(animation); });
  const lines = await lostTribeLines(f, 14);
  assert.equal(lines[0].text, 'A human knows ancient greeting?');
  assert.deepEqual(bows, [6000], 'dttd_zanik_bow on "Greetings, friend" (tick 865)');
  assert.ok(lines.find((line) => line.text.startsWith('We blocked up our tunnel')).stage === 9, 'contact on "We blocked up our tunnel"');
  assert.equal(f.varbits.filter(([id]) => id === 532).at(-1)[1], 8);
});

test('Lost Tribe pickpocket, chest and crate give what live gives (ticks 972-1004, 1185-1191)', async t => {
  const I = core.ItemIdentifiers;
  const f = lostTribeFixture(t, 9, [3211, 3220, 1]);
  f.player.setAttribute('quest.the_lost_tribe.contact', 2);
  f.player.getSkillManager().setMaxLevel(core.Skill.THIEVING, 20).setCurrentLevel(core.Skill.THIEVING, 20);
  const sigmund = core.NPC.create(core.NpcIdentifiers.SIGMUND_13, new core.Location(3212, 3220, 1));
  const pick = () => PM.emitNpcInteraction({ player: f.player, npc: sigmund, npcId: sigmund.getId(), action: 'Pickpocket', clickType: 3, handled: false });
  pick();
  assert.equal(f.player.getInventory().getAmount(I.KEY_10), 1);
  assert.deepEqual(f.animations.at(-1).slice(1, 2), [881], 'human_pickpocket');
  assert.equal(f.text(), 'You steal a little key.');
  await lostTribeLines(f);
  const messages = [];
  t.mock.method(f.player, 'sendMessage', (text) => messages.push(text));
  pick();
  assert.deepEqual(messages, ["You have already stolen Sigmund's key."]);

  const objects = [];
  const sender = f.player.getPacketSender();
  t.mock.method(sender, 'sendObject', (object) => objects.push(object.getId()));
  const location = new core.Location(3211, 3212, 1);
  const chest = new core.GameObject(core.ObjectIdentifiers.CHEST_38, location, 10, 0, null);
  PM.emitObjectInteraction({ player: f.player, object: chest, location, objectId: chest.getId(), x: 3211, y: 3212, z: 1, option: 'Open', clickType: 1, handled: false });
  assert.equal(f.text(), 'In the chest you find a set of H.A.M. robes!');
  assert.deepEqual([I.HAM_SHIRT, I.HAM_ROBE, I.HAM_HOOD, I.HAM_CLOAK, I.KEY_10].map((id) => f.player.getInventory().getAmount(id)), [1, 1, 1, 0, 0],
    'shirt, robe and hood; the key is used up (tick 999: the shirt takes its slot)');
  assert.deepEqual(objects, [core.ObjectIdentifiers.CHEST_7], 'the chest opens');
  await lostTribeLines(f);
  assert.deepEqual(objects, [core.ObjectIdentifiers.CHEST_7, core.ObjectIdentifiers.CHEST_38], 'and closes after the player\'s line');
  assert.equal(f.varbits.filter(([id]) => id === 534).at(-1)[1], 1);

  const crate = lostTribeSilverwareFixture(t, { ham: 1, silverware: false });
  const crateVarbits = [];
  const crateSender = crate.player.getPacketSender();
  const crateVarbit = crateSender.sendVarbit.bind(crateSender);
  t.mock.method(crateSender, 'sendVarbit', (id, value) => { crateVarbits.push([id, value]); return crateVarbit(id, value); });
  crate.search();
  assert.equal(String(crate.player.getDialogueManager().getCurrent()?.getText?.()), 'You find the Lumbridge Silverware!');
  assert.deepEqual(crateVarbits.filter(([id]) => id === 534).at(-1), [534, 3], 'lost_tribe_ham 1 -> 3');
  crate.player.closeInterruptibleInterfaces();
  const crateMessages = [];
  t.mock.method(crate.player, 'sendMessage', (text) => crateMessages.push(text));
  crate.search();
  assert.deepEqual(crateMessages, ['You search the crate but find nothing.']);
});

test('Lost Tribe hand-in: the silverware goes as the Duke backs down and the treaty comes after the signing box', async t => {
  // rsprox.com 30e858e7 ticks 4002-4012, d00b6958 ticks 1486-1498.
  const f = lostTribeSilverwareFixture(t), I = core.ItemIdentifiers;
  f.talk();
  for (let n = 0; n < 10 && !MultiChatboxPrompt.getPending(f.player); n++) await lostTribeContinue(f);
  const options = MultiChatboxPrompt.getPending(f.player)?.options ?? [];
  await choose(f, options.indexOf('I found the missing silverware in the HAM cave!') + 1);
  const seen = [];
  for (let n = 0; n < 20 && f.player.getDialogueManager().getCurrent(); n++) {
    const text = String(f.player.getDialogueManager().getCurrent().getText?.() ?? '').replace(/\s+/g, ' ');
    seen.push([text.slice(0, 22), f.quest.getStage(f.player), f.player.getInventory().getAmount(I.SILVERWARE), f.player.getInventory().getAmount(I.PEACE_TREATY)]);
    await lostTribeContinue(f);
  }
  assert.deepEqual(seen.slice(-4), [
    ["That's enough! Get out", 9, 1, 0],
    ['I see I was ill-advise', 10, 0, 0],
    ['The Duke writes a docu', 10, 0, 0],
    ['This peace treaty spec', 10, 0, 1],
  ]);
});

test('Lost Tribe treaty: the camera turns to the Duke at rate 2 while it moves at rate 1 (rsprox.com 30e858e7 tick 4163)', async t => {
  core.RegionManager.init();
  const f = lostTribeFixture(t, 10, [3318, 9611, 0]);
  f.player.getInventory().add(new core.Item(core.ItemIdentifiers.PEACE_TREATY, 1), false);
  const sender = f.player.getPacketSender(), rates = [];
  for (const name of ['sendCameraMoveTo', 'sendCameraLookAt']) {
    const send = sender[name].bind(sender);
    t.mock.method(sender, name, (...args) => { rates.push([name, args[3].rate, args[3].rate2]); return send(...args); });
  }
  f.talk(core.NPC.create(5324, new core.Location(3318, 9610, 0)));
  for (let n = 0; n < 120 && !f.text().includes('Lumbridge is in your debt'); n++) {
    if (f.text() && !f.text().startsWith('<col=800000>')) await nextLine(f);
    f.process();
  }
  assert.match(f.text(), /Lumbridge is in your debt/);
  assert.deepEqual(rates.slice(-2), [['sendCameraMoveTo', 1, 1], ['sendCameraLookAt', 2, 2]]);
  f.player.closeInterruptibleInterfaces();
  f.process(3);
});

test('Lost Tribe completion scroll shows the brooch and live\'s four lines (rsprox.com 30e858e7 tick 4197)', t => {
  const f = lostTribeFixture(t, 11, [3207, 3224, 0]);
  const sender = f.player.getPacketSender(), strings = new Map(), items = [], positions = [];
  const string = sender.sendString.bind(sender);
  t.mock.method(sender, 'sendString', (text, id) => { strings.set(id, text); return string(text, id); });
  t.mock.method(sender, 'sendItemOnInterfaces', (...args) => { items.push(args); return sender; });
  t.mock.method(sender, 'sendInterfacePosition', (...args) => { positions.push(args); return sender; });
  f.quest.complete(f.player, { experience: false });
  assert.deepEqual([9, 10, 11, 12, 13].map((child) => strings.get((153 << 16) | child)),
    ['1 Quest Point', '3,000 Mining XP', 'A Ring of Life', 'Dorgeshuun Mine Access', '']);
  assert.deepEqual(items.at(-1), [(153 << 16) | 5, core.ItemIdentifiers.BROOCH, 400]);
  assert.deepEqual(positions.at(-1), [(153 << 16) | 5, 78, 128]);
});

test('Lost Tribe dismissal: Sigmund walks out for 15 ticks while lost_tribe_sigmund_leaving is 1 for 30 (ticks 1238-1268)', async t => {
  const f = lostTribeSilverwareFixture(t);
  const varbits = [];
  const sender = f.player.getPacketSender();
  const varbit = sender.sendVarbit.bind(sender);
  t.mock.method(sender, 'sendVarbit', (id, value) => { varbits.push([id, value]); return varbit(id, value); });
  const castle = core.NPC.create(6288, new core.Location(3211, 3219, 1));
  t.mock.method(f.player, 'getLocalNpcs', () => [castle]);
  const queue = core.World.getAddNPCQueue();
  const before = queue.length;
  await lostTribeHandIn(f);
  const added = queue.slice(before);
  assert.equal(f.quest.getStage(f.player), 10);
  assert.deepEqual(varbits.filter(([id]) => id === 540), [[540, 1]]);
  const leaving = added.find((npc) => npc.getId() === 6289);
  assert.ok(leaving && leaving.isOwnerOnly() && leaving.getOwner() === f.player, 'his own leaving NPC, for this player only');
  for (let n = 0; n < 30; n++) core.TaskManager.process();
  assert.deepEqual(varbits.filter(([id]) => id === 540), [[540, 1], [540, 0]]);
  if (queue.includes(leaving)) queue.splice(queue.indexOf(leaving), 1);
});

// The Tourist Trap: use the registered NPC/dialogue/cart paths with a seeded quest stage.
// The NPC and cart come from the active cache/map; no client or full quest was run.
let touristDriverMapReady = false;
function touristDriverFixture(t, { stage = 25, coins = 0 } = {}) {
  const f = fixture(t), { player } = f, I = core.ItemIdentifiers;
  const errors = [];
  const originalError = console.error;
  t.mock.method(console, 'error', (...args) => { errors.push(args.map(String).join(' ')); originalError.apply(console, args); });
  let npc;
  t.after(() => {
    try {
      try { player.closeInterruptibleInterfaces(); }
      finally {
        core.TaskManager.cancelTasks(player); core.TaskManager.cancelTasks(player.getIndex());
        if (npc && core.World.getNpcs().get(npc.getIndex()) === npc) core.World.getNpcs().remove(npc);
      }
      assert.ok(!npc || core.World.getNpcs().get(npc.getIndex()) !== npc);
      assert.ok(!npc || !npc.isRegistered());
      assert.equal(player.isRegistered(), false);
      assert.equal(core.TaskManager.hasActiveTask(player), false);
      assert.equal(core.TaskManager.hasActiveTask(player.getIndex()), false);
      assert.equal(MultiChatboxPrompt.getPending(player), null);
      assert.equal(player.getDialogueManager().getCurrent(), undefined);
    } finally { assert.deepEqual(errors, [], 'no caught dialogue, hook or cleanup errors'); }
  });
  const quest = require('../plugins/quests/QuestRuntime').getRegisteredQuests().find(q => q.key === 'the_tourist_trap');
  assert.ok(quest, 'Tourist Trap is registered');
  player.setAttribute('the-tourist-trap:stage-version', 1);
  quest.setStage(player, stage);
  player.getPacketSender().sendVarbit(2809, stage >= 25 ? 1 : 0);
  if (coins) player.getInventory().add(new core.Item(I.COINS, coins), false);
  if (!touristDriverMapReady) {
    core.RegionManager.init();
    core.RegionManager.loadMapFiles(3287, 3022);
    touristDriverMapReady = true;
  }
  player.setLocation(new core.Location(3288, 3022, 0));
  player.setNeedsPlacement(false);
  npc = core.NPC.create(core.NpcIdentifiers.MINE_CART_DRIVER, new core.Location(3287, 3022, 0));
  assert.equal(core.World.getNpcs().add(npc), true);
  assert.equal(core.World.getNpcs().get(npc.getIndex()), npc);
  const carts = [...core.MapObjects.mapObjects.values()].flat().filter(object => {
    const loc = object.getLocation();
    return object.getId() === 2682 && loc.getZ() === 0
      && Math.abs(loc.getX() - 3287) < 64 && Math.abs(loc.getY() - 3022) < 64;
  });
  assert.equal(carts.length, 1, 'loaded map contains the camp flatback-cart parent');
  const cart = carts[0], loc = cart.getLocation();
  f.npc = npc; f.quest = quest;
  f.stage = () => quest.getStage(player);
  f.coins = () => player.getInventory().getAmount(I.COINS);
  f.talk = () => {
    const definition = npc.getCurrentDefinition(player);
    assert.equal(definition.getName(), 'Mine cart driver');
    assert.ok(definition.getActions().includes('Talk-to'));
    return PM.emitNpcInteraction({ player, npc, npcId: npc.getId(), action: 'Talk-to', clickType: 1, handled: false });
  };
  f.search = () => {
    player.closeInterruptibleInterfaces();
    // This fixture enters the registered object hook directly after placing the player
    // next to the actual cache object; it does not claim object packet/pathing coverage.
    player.setLocation(new core.Location(loc.getX() + 1, loc.getY(), loc.getZ()));
    player.setNeedsPlacement(false);
    const current = core.ObjectDefinition.forPlayer(cart.getId(), player);
    const clickType = current.getInteractions().indexOf('Search') + 1;
    assert.ok(clickType > 0, 'the active cart has a Search action');
    const beforeSearch = player.getLocation().clone();
    const handled = PM.emitObjectInteraction({ player, object: cart, definition: current, location: loc, objectId: current.id,
      x: loc.getX(), y: loc.getY(), z: loc.getZ(), option: 'Search', clickType, handled: false });
    return { handled, beforeSearch };
  };
  return f;
}

const TOURIST_JOKES = [
  'Nice cart.',
  "One wagon wheel says to the other, 'I'll see you around'.",
  "'One good turn deserves another'",
  'Fired... no, shot perhaps!',
  'In for a penny in for a pound.',
  "Well, you see, it's like this...",
];
async function touristUntil(f, stop) {
  const player = f.player, manager = player.getDialogueManager();
  for (let n = 0; n < 80; n++) {
    if (stop()) return;
    const pending = MultiChatboxPrompt.getPending(player);
    assert.equal(pending, null, `unexpected prompt ${pending?.title}: ${pending?.options?.join(' | ')}`);
    const current = manager.getCurrent();
    assert.ok(current, 'the real dialogue remains active until the requested step');
    if (typeof current.getText === 'function') await nextLine(f);
    else core.TaskManager.process();
  }
  assert.fail('the dialogue did not reach the requested step');
}
async function touristChoose(f, option) {
  await touristUntil(f, () => MultiChatboxPrompt.getPending(f.player) !== null);
  const prompt = MultiChatboxPrompt.getPending(f.player);
  const index = prompt.options.indexOf(option);
  assert.ok(index >= 0, `native prompt offers ${option}; got ${prompt.options.join(' | ')}`);
  await choose(f, index + 1);
}
async function touristJokes(f) {
  assert.equal(f.talk(), true, 'the registered Talk-to starts dialogue');
  for (const option of TOURIST_JOKES) await touristChoose(f, option);
}
async function touristTerminal(f, text) {
  await touristUntil(f, () => {
    const current = f.player.getDialogueManager().getCurrent();
    return current instanceof core.NpcDialogue && current.getText().replace(/\s+/g, ' ').trim() === text;
  });
  const current = f.player.getDialogueManager().getCurrent();
  assert.ok(current instanceof core.NpcDialogue);
  assert.equal(current.getNpcId(), core.NpcIdentifiers.MINE_CART_DRIVER);
  assert.equal(f.player.getPacketSender().isChatboxInterface(231), true);
}
const RIOT_LINE = "Oh, right... Okay, you'd better jump in the cart then! Quickly!";
const BRIBE_LINE = 'Okay, get in the back of the cart then!';

test('Tourist Trap driver: talking alone does not unlock the camp cart', t => {
  const f = touristDriverFixture(t, { coins: 100 });
  assert.equal(f.talk(), true);
  assert.ok(f.player.getDialogueManager().getCurrent() || MultiChatboxPrompt.getPending(f.player));
  const { beforeSearch } = f.search();
  assert.equal(f.stage(), 25, 'without agreement Search cannot move the quest to escape');
  assert.equal(f.coins(), 100);
  assert.ok(f.player.getLocation().equals(beforeSearch), 'refused Search leaves position unchanged');
});

test('Tourist Trap driver: the full riot dialogue permits the actual cart search', async t => {
  const f = touristDriverFixture(t, { coins: 127 });
  await touristJokes(f);
  await touristChoose(f, 'Prison riot in ten minutes, get your cart out of here!');
  await touristChoose(f, "You can't leave me here, I'll get killed!");
  await touristTerminal(f, RIOT_LINE);
  assert.equal(f.stage(), 25, 'the accepting line has not yet been continued');
  await nextLine(f);
  assert.equal(f.stage(), 26);
  assert.equal(f.coins(), 127);
  f.search();
  assert.equal(f.stage(), 27);
  assert.deepEqual([f.player.getLocation().getX(), f.player.getLocation().getY(), f.player.getLocation().getZ()], [3304, 3112, 0]);
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.ANA_IN_A_BARREL), 1);
});

test('Tourist Trap driver: a 100-coin agreement is charged once and permits escape', async t => {
  const f = touristDriverFixture(t, { coins: 200 });
  await touristJokes(f);
  await touristChoose(f, "There's ten gold in it for you if you leave now - no questions asked.");
  await touristChoose(f, 'A hundred it is!');
  await touristTerminal(f, BRIBE_LINE);
  assert.equal(f.coins(), 200, 'payment is held until the accepting line is continued');
  await nextLine(f);
  assert.equal(f.stage(), 26);
  assert.equal(f.coins(), 100, 'the driver takes exactly 100');
  f.player.closeInterruptibleInterfaces();
  await touristJokes(f);
  await touristChoose(f, "There's ten gold in it for you if you leave now - no questions asked.");
  await touristChoose(f, 'A hundred it is!');
  await touristTerminal(f, BRIBE_LINE);
  await nextLine(f);
  assert.equal(f.coins(), 100, 'a second accepting conversation cannot debit again');
  f.search();
  assert.equal(f.stage(), 27);
  assert.deepEqual([f.player.getLocation().getX(), f.player.getLocation().getY(), f.player.getLocation().getZ()], [3304, 3112, 0]);
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.ANA_IN_A_BARREL), 1);
});

test('Tourist Trap driver: insufficient coins cannot unlock or debit the cart', async t => {
  const f = touristDriverFixture(t, { coins: 99 });
  await touristJokes(f);
  await touristChoose(f, "There's ten gold in it for you if you leave now - no questions asked.");
  await touristChoose(f, 'A hundred it is!');
  await touristTerminal(f, "You little cheat, trying to trick me! I'll show you! Guards! Guards!");
  assert.equal(f.coins(), 99);
  f.search();
  assert.equal(f.stage(), 25);
  assert.equal(f.coins(), 99);
});

test('Tourist Trap driver: lost coins at the final line cannot buy an agreement', async t => {
  const f = touristDriverFixture(t, { coins: 100 });
  await touristJokes(f);
  await touristChoose(f, "There's ten gold in it for you if you leave now - no questions asked.");
  await touristChoose(f, 'A hundred it is!');
  await touristTerminal(f, BRIBE_LINE);
  f.player.getInventory().deleteNumber(core.ItemIdentifiers.COINS, 1);
  await nextLine(f);
  assert.equal(f.stage(), 25);
  assert.equal(f.coins(), 99);
  f.search();
  assert.equal(f.stage(), 25);
});

test('Tourist Trap driver: cancelling the accepting line or changing stage consumes nothing', async t => {
  const f = touristDriverFixture(t, { coins: 100 });
  await touristJokes(f);
  await touristChoose(f, "There's ten gold in it for you if you leave now - no questions asked.");
  await touristChoose(f, 'A hundred it is!');
  await touristTerminal(f, BRIBE_LINE);
  f.player.closeInterruptibleInterfaces();
  await nextLine(f);
  assert.equal(f.stage(), 25);
  assert.equal(f.coins(), 100);
  await touristJokes(f);
  await touristChoose(f, "There's ten gold in it for you if you leave now - no questions asked.");
  await touristChoose(f, 'A hundred it is!');
  await touristTerminal(f, BRIBE_LINE);
  f.quest.setStage(f.player, 26);
  await nextLine(f);
  assert.equal(f.coins(), 100, 'a stale continuation cannot take coins after stage changes');
});

test('Tourist Trap driver: a wrong riot outcome and below-stage talk do not allow escape', async t => {
  const f = touristDriverFixture(t);
  await touristJokes(f);
  await touristChoose(f, 'Prison riot in ten minutes, get your cart out of here!');
  await touristChoose(f, 'Good luck!');
  await touristTerminal(f, 'Yeah, you too!');
  await nextLine(f);
  f.search();
  assert.equal(f.stage(), 25, 'the driver did not agree to carry the player');
});

test('Tourist Trap driver: ordinary conversation remains available before stage 25', t => {
  const f = touristDriverFixture(t, { stage: 24 });
  assert.equal(f.talk(), true);
  assert.equal(f.stage(), 24);
});

test('Tourist Trap driver: exactly 100 coins reaches the bribe acceptance branch', async t => {
  const f = touristDriverFixture(t, { coins: 100 });
  await touristJokes(f);
  await touristChoose(f, "There's ten gold in it for you if you leave now - no questions asked.");
  await touristChoose(f, 'A hundred it is!');
  await touristTerminal(f, BRIBE_LINE);
  assert.equal(f.coins(), 100);
  await nextLine(f);
  assert.equal(f.stage(), 26);
  assert.equal(f.coins(), 0);
  f.search();
  assert.equal(f.stage(), 27);
});

// Temple of Ikov issue4834 original10: retained Wiki transcript distinguishes
// the introduction from "again"; guide permits the first-talk 20-root shortcut.
// Supplied stage/resources/local registered NPC, not a natural quest/account run.
// Live stages (the user's rev 243 capture TempleOfIkov): 40 once the Fire Warrior is dead (tick 1444), 50 as
// Winelda's introduction ends (tick 1493), 60 when she takes the roots (tick 1896; rsprox 1002171 goes 40 -> 60
// when the roots come at the first talk).
const IKOV_STAGE = 'quest.temple_of_ikov.stage';
const wineldaMet = player => (player.getAttribute(IKOV_STAGE) ?? 0) >= 50 ? 1 : 0;
const WINELDA_INTRO = "Hehe! We see you're in a pickle!";
const WINELDA_AGAIN = 'Have you got roots for poor Winelda?';
function wineldaFixture(t, { stage = 40, roots = 0, npc: spec } = {}) {
  const who = spec ?? { id: core.NpcIdentifiers.WINELDA, at: [2655, 9876], stand: [2654, 9876], name: 'Winelda', ownerOnly: true };
  const f = fixture(t), { player } = f;
  let npcIndex;
  t.after(() => {
    const errors = [], clean = fn => { try { fn(); } catch (error) { errors.push(error); } };
    clean(() => PM.emitPlayerLogout({ player, username: player.getUsername() }));
    clean(() => {
      const local = player.getLocalNpcs();
      while (f.npc && local.includes(f.npc)) local.splice(local.indexOf(f.npc), 1);
    });
    clean(() => core.TaskManager.cancelTasks(player));
    clean(() => core.TaskManager.cancelTasks(player.getIndex()));
    clean(() => core.World.unregisterPlayerPosition(player));
    if (f.npc) {
      clean(() => core.TaskManager.cancelTasks(f.npc));
      clean(() => {
        if (f.npc.isRegistered()) assert.equal(core.World.getNpcs().get(npcIndex), f.npc,
          'only the exact owned NPC may be removed from its original slot');
        PM.removeNpc(f.npc);
      });
      clean(() => assert.notEqual(core.World.getNpcs().get(npcIndex), f.npc));
      clean(() => assert.ok(!core.World.getAddNPCQueue().includes(f.npc)));
    }
    if (errors.length) throw new AggregateError(errors, 'Winelda fixture cleanup failed');
  });
  const quests = require('../plugins/quests/QuestRuntime').getRegisteredQuests()
    .filter(entry => entry.key === 'temple_of_ikov');
  assert.equal(quests.length, 1, 'one production quest registration');
  f.quest = quests[0]; f.quest.setStage(player, stage);
  player.setAttribute('bot-skip-persistence', true);
  player.setIndex(player.getIndex() % 2000);
  assert.ok(player.getIndex() > 0 && player.getIndex() < core.World.MAX_PLAYERS);
  player.getSession().setPlayer(player);
  if (core.RegionManager.regions.size === 0) core.RegionManager.init();
  core.RegionManager.loadMapFiles(who.at[0], who.at[1]);
  player.setLocation(new core.Location(who.stand[0], who.stand[1], 0)); player.setNeedsPlacement(false);
  assert.equal(core.RegionManager.canMovestart(player.getLocation(), new core.Location(who.at[0], who.at[1], 0),
    1, 1, null), true, 'supplied adjacent stand really reaches the NPC tile');
  f.npc = PM.spawnNpc({ id: who.id, x: who.at[0], y: who.at[1], z: 0,
    wanderRadius: 0, ...(who.ownerOnly ? { owner: player, ownerOnly: true } : {}) }, 'WineldaMeetingFixture');
  npcIndex = f.npc?.getIndex();
  assert.ok(f.npc?.isRegistered()); assert.equal(core.World.getNpcs().get(f.npc.getIndex()), f.npc);
  f.npc.setNeedsPlacement(false); player.getLocalNpcs().push(f.npc);
  assert.equal(f.npc.getCurrentDefinition(player)?.getName(), who.name);
  player.getInventory().add(new core.Item(core.ItemIdentifiers.COINS, 123));
  if (roots) player.getInventory().add(new core.Item(core.ItemIdentifiers.LIMPWURT_ROOT, roots));
  assert.equal(player.getInventory().getAmount(core.ItemIdentifiers.LIMPWURT_ROOT), roots);
  f.operated = [];
  const emitInteraction = PM.emitNpcInteraction;
  t.mock.method(PM, 'emitNpcInteraction', function(event) {
    const result = Reflect.apply(emitInteraction, this, [event]);
    if (event.player === player) f.operated.push({ npc: event.npc, npcId: event.npcId, result });
    return result;
  });
  f.text = () => player.getDialogueManager().getCurrent()?.getText?.()?.replace(/\s+/g, ' ');
  f.tick = () => {
    core.TaskManager.processWalkTo(player.getIndex());
    player.getMovementQueue().beginCycle(); player.getMovementQueue().process();
    core.TaskManager.process(); f.connection.processTurnPackets();
  };
  f.talk = async () => {
    player.closeInterruptibleInterfaces();
    const actions = f.npc.getCurrentDefinition(player).getActions(), clickType = actions.indexOf('Talk-to') + 1;
    assert.ok(clickType > 0); assert.equal(core.World.getNpcs().get(f.npc.getIndex()), f.npc);
    const before = f.operated.length;
    await f.connection.dispatch([{ type: 'npc_option', index: f.npc.getIndex(), clickType }]);
    f.connection.processTurnPackets();
    for (let turn = 0; turn < 4 && !player.getDialogueManager().getCurrent(); turn++) f.tick();
    assert.equal(f.operated.length, before + 1, 'one actual ordinary operation reaches the registered NPC producer');
    assert.equal(f.operated.at(-1).npc, f.npc); assert.equal(f.operated.at(-1).npcId, who.talkId ?? who.id);
    assert.equal(f.operated.at(-1).result, true);
    assert.ok(player.getDialogueManager().getCurrent(), 'ordinary NPC packet opens a real dialogue');
    return f.text();
  };
  return f;
}
async function wineldaFinish(f) {
  const lines = [];
  for (let turn = 0; turn < 24 && f.player.getDialogueManager().getCurrent(); turn++) {
    assert.equal(MultiChatboxPrompt.getPending(f.player), null, 'this root/payment branch needs no authored menu choice');
    lines.push(f.text()); await nextLine(f);
  }
  assert.equal(f.player.getDialogueManager().getCurrent(), undefined);
  return lines;
}
const wineldaItems = player => [player.getInventory(), player.getEquipment()].map(container =>
  container.getItems().map(item => item && item.getId() >= 0 ? { id: item.getId(), amount: item.getAmount(), meta: structuredClone(item.getMeta()) } : null));

test('Winelda keeps the first-talk twenty-root shortcut and debits only the actual payment', async t => {
  const f = wineldaFixture(t, { roots: 20 }), points = f.player.getAttribute('quest.points') ?? 0;
  const before = wineldaItems(f.player);
  const casts = [], graphic = f.npc.performGraphic;
  t.mock.method(f.npc, 'performGraphic', function(cast) {
    casts.push([cast.getId(), cast.getHeight()]);
    return Reflect.apply(graphic, this, [cast]);
  });
  assert.equal(await f.talk(), "I've got you the limpwurt roots!");
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.LIMPWURT_ROOT), 20);
  assert.equal(f.quest.getStage(f.player), 40, 'opening the conversation does not grant the teleport');
  await wineldaFinish(f);
  assert.deepEqual(casts, [[111, 92]], 'capture 106174: she casts on the last continue');
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.LIMPWURT_ROOT), 0);
  const expected = structuredClone(before);
  for (let slot = 0; slot < expected[0].length; slot++)
    if (expected[0][slot]?.id === core.ItemIdentifiers.LIMPWURT_ROOT) expected[0][slot] = null;
  assert.deepEqual(wineldaItems(f.player), expected);
  assert.equal(f.quest.getStage(f.player), 60); assert.equal(f.quest.isComplete(f.player), false);
  assert.equal(f.player.getAttribute('quest.points') ?? 0, points);
  // rsprox capture 106174: she keeps them for the scene, 8 ticks after the last continue they land
  // across the lava, and the camera and controls come back 3 ticks later.
  const where = () => [f.player.getLocation().getX(), f.player.getLocation().getY(), f.player.getLocation().getZ()];
  const stood = where();
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), true);
  for (let tick = 0; tick < 7; tick++) { core.TaskManager.process(); assert.deepEqual(where(), stood, `tick ${tick + 1}`); }
  core.TaskManager.process();
  assert.deepEqual(where(), [2664, 9876, 0]);
  for (let tick = 0; tick < 3; tick++) core.TaskManager.process();
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
  assert.equal(core.RegionManager.canMovestart(f.player.getLocation(), new core.Location(2664, 9877, 0),
    1, 1, null), true, 'the landing is walkable ground they can leave northwards, as recorded');
});

test('Winelda teleports a player who has paid again without charging another twenty roots', async t => {
  const f = wineldaFixture(t, { stage: 60 }), before = wineldaItems(f.player);
  assert.equal(await f.talk(), 'Hi again. Could you do the honours again please?');
  await wineldaFinish(f);
  assert.deepEqual(wineldaItems(f.player), before); assert.equal(f.quest.getStage(f.player), 60);
  for (let tick = 0; tick < 11; tick++) core.TaskManager.process();
  assert.deepEqual([f.player.getLocation().getX(), f.player.getLocation().getY()], [2664, 9876]);
});

test('Winelda introduces herself on the first unpaid talk and remembers it through PlayerSave', async t => {
  const f = wineldaFixture(t), before = wineldaItems(f.player);
  assert.equal(wineldaMet(f.player), 0);
  PM.emitNpcDialogueVariant({ player: f.player, npc: f.npc, npcId: core.NpcIdentifiers.WINELDA,
    definition: f.npc.getCurrentDefinition(f.player), pages: [] });
  assert.equal(wineldaMet(f.player), 0, 'a variant query alone is not a meeting');
  assert.equal(await f.talk(), WINELDA_INTRO, 'quest-start stage alone must not select the repeat root request');
  assert.equal(wineldaMet(f.player), 0, 'opening is not a completed introduction');
  assert.equal(PM.emitNpcInteraction({ player: f.player, npc: f.npc,
    npcId: core.NpcIdentifiers.WINELDA, definition: f.npc.getCurrentDefinition(f.player),
    clickType: f.npc.getCurrentDefinition(f.player).getActions().indexOf('Talk-to') + 1, handled: false }), true);
  assert.equal(f.text(), WINELDA_INTRO, 'an immediate second producer call cannot replace the introduction with again');
  assert.equal(await f.talk(), WINELDA_INTRO, 'a repeated ordinary NPC packet still opens the introduction');
  assert.equal(wineldaMet(f.player), 0);
  await nextLine(f); await nextLine(f);
  const options = MultiChatboxPrompt.getPending(f.player)?.options;
  assert.ok(options?.includes('Yes I do!'));
  await choose(f, options.indexOf('Yes I do!') + 1);
  assert.equal(f.text(), 'Yes I do!', 'the selected branch is still on its first preterminal line');
  assert.equal(wineldaMet(f.player), 0, 'compiling the accepting branch cannot mark its unreached final line');
  const introduced = await wineldaFinish(f);
  assert.ok(introduced.includes('Get Winelda 20 limpwurt roots for my pot.'), 'ordinary introduction reaches the first root request');
  assert.ok(introduced.includes('Then we shows them some magic!'));
  assert.equal(wineldaMet(f.player), 1, 'the actual final introduction line records the meeting');
  assert.deepEqual(wineldaItems(f.player), before); assert.equal(f.quest.getStage(f.player), 50);
  const { PlayerSave } = require('../dist/game/entity/impl/player/persistence/PlayerSave');
  const { JsonPlayerPersistence } = require('../plugins/persistence/JsonPlayerPersistence.plugin');
  const codec = new JsonPlayerPersistence(), saved = PlayerSave.fromPlayer(f.player);
  const restoredSave = codec.hydratePlayerSave(JSON.parse(
    JSON.stringify(saved, codec.replacer.bind(codec)), codec.reviver.bind(codec)));
  assert.equal(restoredSave.attributes[IKOV_STAGE], 50);
  const restored = wineldaFixture(t); restoredSave.applyToPlayer(restored.player);
  restored.player.setAttribute('bot-skip-persistence', true);
  assert.equal(await restored.talk(), WINELDA_AGAIN);
  await wineldaFinish(restored);
  assert.deepEqual(wineldaItems(restored.player), before); assert.equal(restored.quest.getStage(restored.player), 50);
  const other = wineldaFixture(t);
  assert.equal(await other.talk(), WINELDA_INTRO, 'another actor has not inherited the first meeting');
  await nextLine(other); await nextLine(other);
  const declined = MultiChatboxPrompt.getPending(other.player)?.options;
  assert.ok(declined?.includes('Nah, not bothered!'));
  await choose(other, declined.indexOf('Nah, not bothered!') + 1);
  assert.equal(other.text(), 'Nah, not bothered!', 'the decline branch is still on its first preterminal line');
  assert.equal(wineldaMet(other.player), 0, 'compiling the decline branch cannot mark its unreached final line');
  const farewell = await wineldaFinish(other);
  assert.ok(farewell.includes("Hehe! Ye'll come back! They always come back!"));
  assert.equal(wineldaMet(other.player), 1, 'the completed decline branch also records its own meeting');
});

test('Winelda introduces an unpaid partial-root visitor before the later shortage dialogue', async t => {
  const f = wineldaFixture(t, { roots: 19 }), before = wineldaItems(f.player);
  assert.equal(await f.talk(), WINELDA_INTRO);
  f.player.closeInterruptibleInterfaces();
  assert.equal(wineldaMet(f.player), 0, 'cancellation before the final line leaves the introduction available');
  assert.equal(await f.talk(), WINELDA_INTRO);
  await nextLine(f); await nextLine(f);
  const options = MultiChatboxPrompt.getPending(f.player)?.options;
  assert.ok(options?.includes('Yes I do!'));
  await choose(f, options.indexOf('Yes I do!') + 1);
  await wineldaFinish(f);
  assert.equal(wineldaMet(f.player), 1);
  assert.equal(await f.talk(), WINELDA_AGAIN);
  await wineldaFinish(f);
  assert.deepEqual(wineldaItems(f.player), before);
  assert.equal(f.quest.getStage(f.player), 50, 'a shortage cannot charge or advance the quest');
});

// The user's rev 243 capture TempleOfIkov ticks 212-276: the inn Lucien is ikov_lucien1 (13645) showing as 13609
// at ikov_lucien_vis 0; his lines carry his base head 13645; Yes starts the quest (varp 26 = 10), gives the
// Pendant of Lucien and sends the quest-start message; from 20 he has gone home.
test('Ikov the inn Lucien starts the quest with his own chathead and hands over his pendant', async t => {
  const f = wineldaFixture(t, { stage: 0, npc: { id: 13645, talkId: 13609, at: [2574, 3322], stand: [2574, 3321], name: 'Lucien' } });
  PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername(), isNewAccount: false, profile: core.GameConstants.WORLD_PROFILE });
  assert.equal(f.player.getPacketSender().getVarbit(10753), 0);
  const heads = [], said = [], sender = f.player.getPacketSender(), head = sender.sendNpcHeadOnInterface, send = f.player.sendMessage.bind(f.player);
  t.mock.method(sender, 'sendNpcHeadOnInterface', function(...args) { heads.push(args[0]); return Reflect.apply(head, this, args); });
  t.mock.method(f.player, 'sendMessage', text => { said.push(String(text)); return send(text); });
  assert.equal(await f.talk(), 'I seek a hero to go on an important mission!');
  assert.deepEqual([...new Set(heads)], [13645], 'his base id, as live sends it');
  for (let turn = 0; turn < 8 && !MultiChatboxPrompt.getPending(f.player); turn++) await nextLine(f);
  const first = MultiChatboxPrompt.getPending(f.player)?.options;
  assert.deepEqual(first, ["Why can't you get it yourself?", "What's the reward?!", 'Oh no! Sounds far too dangerous!']);
  await choose(f, 1);
  const seen = [];
  for (let turn = 0; turn < 8 && !MultiChatboxPrompt.getPending(f.player); turn++) { seen.push(f.text()); await nextLine(f); }
  // Wiki transcript: a player below 42 Thieving or 40 Ranged is warned, and can still start.
  assert.ok(seen.some(text => /^Before starting this quest, be aware/.test(text ?? '')), JSON.stringify(seen));
  assert.deepEqual(MultiChatboxPrompt.getPending(f.player)?.options, ['Yes.', 'No.']);
  await choose(f, 1);
  assert.equal(f.quest.getStage(f.player), 0, 'choosing Yes is not yet the start');
  for (let turn = 0; turn < 8 && !/^I shall give you a pendant/.test(f.text() ?? ''); turn++) await nextLine(f);
  assert.equal(f.quest.getStage(f.player), 0, 'nor the line before the pendant');
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.PENDANT_OF_LUCIEN), 0);
  await nextLine(f);
  assert.match(f.text(), /^Here is my pendant\./);
  assert.equal(f.quest.getStage(f.player), 10, 'started as his pendant line opens (tick 276)');
  await wineldaFinish(f);
  assert.equal(f.quest.getStage(f.player), 10);
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.PENDANT_OF_LUCIEN), 1);
  assert.ok(said.some(text => /started a new quest/.test(text) && /Temple of Ikov/.test(text)));
  assert.equal(f.player.getPacketSender().getVarbit(10753), 0, 'still at the inn at 10');
  f.quest.setStage(f.player, 20);
  assert.equal(f.player.getPacketSender().getVarbit(10753), 1);
  assert.equal(f.npc.getCurrentDefinition(f.player), undefined, 'gone from the inn once the trap is found');
});

// Temple of Ikov #4834 original12: actual Guardian Talk-to and imported choices.
// Supplied stage/position/NPC; no staff-pickup, earned combat, washing FX or account claim.
function ikovGuardianFixture(t, { side = 0, worn = false, shared = false, world = false } = {}) {
  let worldPlayer, worldIndex;
  // Before the base fixture's registered-flag teardown, remove only our real World slot.
  if (world) t.after(() => {
    if (!worldPlayer) return;
    const errors = [], clean = fn => { try { fn(); } catch (error) { errors.push(error); } };
    const players = core.World.getPlayers(), matches = [];
    // MobileList.add rolls back either throwing hook, including count/free slot.
    // Recover only a committed owned registration if later setup failed.
    for (let index = 1; index < players.capacityReturn(); index++)
      if (players.get(index) === worldPlayer) matches.push(index);
    clean(() => assert.ok(matches.length <= 1, 'one exact owned World player slot'));
    if (matches.length === 1) {
      worldIndex = matches[0];
      clean(() => {
        assert.equal(players.get(worldIndex), worldPlayer);
        assert.equal(worldPlayer.getIndex(), worldIndex);
        assert.equal(worldPlayer.isRegistered(), true, 'only a committed registration uses normal removal');
      });
      clean(() => core.TaskManager.cancelTasks(worldPlayer));
      clean(() => core.TaskManager.cancelTasks(worldIndex));
      clean(() => {
        assert.equal(players.get(worldIndex), worldPlayer, 'recheck exact pointer immediately before removal');
        players.remove(worldPlayer);
      });
      clean(() => assert.notEqual(players.get(worldIndex), worldPlayer));
    } else {
      clean(() => assert.equal(worldPlayer.isRegistered(), false, 'never remove a foreign player slot'));
    }
    clean(() => core.World.unregisterPlayerPosition(worldPlayer));
    if (errors.length) throw new AggregateError(errors, 'Guardian World-player registration cleanup failed');
  });
  const f = fixture(t), { player } = f;
  let ownedNpc, npcIndex;
  // Register before every fallible quest/map/spawn setup step. A partial fixture
  // still owns only its player and the exact NPC object it actually created.
  t.after(() => {
    const errors = [], clean = fn => { try { fn(); } catch (error) { errors.push(error); } };
    clean(() => player.closeInterruptibleInterfaces());
    clean(() => player.getCombat().reset());
    clean(() => core.TaskManager.cancelTasks(player));
    clean(() => core.TaskManager.cancelTasks(player.getIndex()));
    clean(() => core.World.unregisterPlayerPosition(player));
    if (ownedNpc) {
      clean(() => {
        const local = player.getLocalNpcs();
        while (local.includes(ownedNpc)) local.splice(local.indexOf(ownedNpc), 1);
      });
      const slot = core.World.getNpcs().get(npcIndex);
      if (slot === ownedNpc) {
        clean(() => ownedNpc.getCombat().reset());
        clean(() => core.TaskManager.cancelTasks(ownedNpc));
        clean(() => PM.removeNpc(ownedNpc));
      } else {
        // Never call the removal API with an index now occupied by a foreign NPC.
        clean(() => assert.equal(ownedNpc.isRegistered(), false, 'owned NPC lost its original slot'));
        clean(() => {
          const queue = core.World.getAddNPCQueue();
          while (queue.includes(ownedNpc)) queue.splice(queue.indexOf(ownedNpc), 1);
        });
      }
      clean(() => assert.notEqual(core.World.getNpcs().get(npcIndex), ownedNpc));
      clean(() => assert.ok(!core.World.getAddNPCQueue().includes(ownedNpc)));
    }
    if (errors.length) throw new AggregateError(errors, 'Guardian fixture cleanup failed');
  });
  player.setAttribute('bot-skip-persistence', true);
  player.setIndex(player.getIndex() % 2000); player.getSession().setPlayer(player);
  const matches = require('../plugins/quests/QuestRuntime').getRegisteredQuests()
    .filter(quest => quest.key === 'temple_of_ikov');
  assert.equal(matches.length, 1); f.quest = matches[0]; f.quest.setStage(player, 60);
  player.setAttribute('quest.temple_of_ikov.side', side);
  if (world) {
    player.setUsername(`ikovguardian${nextIndex}`);
    player.setLongUsername(core.Misc.stringToLongBigInt(player.getUsername()));
    assert.notEqual(core.World.getPlayers().get(player.getIndex()), player);
    worldPlayer = player; // Own a World transaction only once it is actually attempted.
    player.setRegistered(false);
    const added = core.World.getPlayers().add(player);
    worldIndex = player.getIndex();
    assert.equal(added, true, 'own real World registration');
    player.getSession().setTurnPacketProcessor(() => f.connection.processTurnPackets());
  }
  if (core.RegionManager.regions.size === 0) core.RegionManager.init();
  core.RegionManager.loadMapFiles(2636, 9910);
  player.setLocation(new core.Location(2637, 9910, 0)); player.setNeedsPlacement(false);
  assert.equal(core.RegionManager.canMovestart(player.getLocation(), new core.Location(2636, 9910, 0), 1, 1, null), true,
    'supplied adjacent stand must actually reach the documented female Guardian tile');
  ownedNpc = f.npc = PM.spawnNpc({ id: core.NpcIdentifiers.GUARDIAN_OF_ARMADYL_2, x: 2636, y: 9910, z: 0,
    wanderRadius: 0, ...(shared ? {} : { owner: player, ownerOnly: true }) }, 'IkovGuardianFixture');
  npcIndex = ownedNpc?.getIndex();
  assert.ok(f.npc?.isRegistered()); assert.equal(core.World.getNpcs().get(npcIndex), f.npc);
  f.npc.setNeedsPlacement(false); player.getLocalNpcs().push(f.npc);
  assert.equal(f.npc.getCurrentDefinition(player).getName(), 'Guardian of Armadyl');
  assert.equal(f.npc.getCurrentDefinition(player).getCombatLevel(), 43, 'real cache female Guardian, no authored combat stats');
  const pendant = new core.Item(core.ItemIdentifiers.PENDANT_OF_LUCIEN, 1);
  if (worn) player.getEquipment().set(core.Equipment.AMULET_SLOT, pendant);
  else player.getInventory().add(pendant);
  player.getInventory().add(new core.Item(core.ItemIdentifiers.COINS, 123));
  f.text = () => player.getDialogueManager().getCurrent()?.getText?.()?.replace(/\s+/g, ' ');
  f.tick = () => {
    core.TaskManager.processWalkTo(player.getIndex());
    player.getMovementQueue().beginCycle(); player.getMovementQueue().process();
    core.TaskManager.process(); f.connection.processTurnPackets();
  };
  f.operations = [];
  const original = PM.emitNpcInteraction;
  t.mock.method(PM, 'emitNpcInteraction', function(event) {
    const result = Reflect.apply(original, this, [event]);
    if (event.player === player) f.operations.push({ npc: event.npc, result });
    return result;
  });
  f.talk = async () => {
    player.closeInterruptibleInterfaces();
    const actions = f.npc.getCurrentDefinition(player).getActions(), clickType = actions.indexOf('Talk-to') + 1;
    assert.ok(clickType > 0); const before = f.operations.length;
    await f.connection.dispatch([{ type: 'npc_option', index: npcIndex, clickType }]);
    f.connection.processTurnPackets();
    for (let n = 0; n < 4 && f.operations.length === before; n++) f.tick();
    assert.equal(f.operations.length, before + 1, 'one real decoded NPC operation');
    assert.equal(f.operations.at(-1).npc, f.npc); assert.equal(f.operations.at(-1).result, true);
    return f.text();
  };
  return f;
}
async function ikovGuardianChoose(f, label) {
  for (let n = 0; n < 32; n++) {
    const pending = MultiChatboxPrompt.getPending(f.player);
    if (pending) {
      assert.ok(pending.options.includes(label), `canonical choice ${label}, got ${JSON.stringify(pending.options)}`);
      await choose(f, pending.options.indexOf(label) + 1); return;
    }
    assert.ok(f.player.getDialogueManager().getCurrent(), `conversation must reach ${label}`);
    await nextLine(f); f.tick();
  }
  assert.fail(`bounded native continuation did not reach ${label}`);
}
async function ikovGuardianFinish(f) {
  const seen = [];
  for (let n = 0; n < 32 && f.player.getDialogueManager().getCurrent(); n++) {
    assert.equal(MultiChatboxPrompt.getPending(f.player), null, 'no invented choice while finishing the selected branch');
    const current = f.player.getDialogueManager().getCurrent();
    seen.push({ text: f.text(), kind: current?.constructor?.name });
    await nextLine(f); f.tick();
  }
  assert.equal(f.player.getDialogueManager().getCurrent(), undefined);
  return seen;
}
const ikovGuardianItems = player => [player.getInventory(), player.getEquipment()].map(container =>
  container.getItems().map(item => item && item.getId() >= 0 ? { id: item.getId(), amount: item.getAmount(), meta: structuredClone(item.getMeta()) } : null));

test('Ikov Guardian worn Lucien pendant selects the hostile transcript and starts real NPC combat without staff', async t => {
  const f = ikovGuardianFixture(t, { worn: true }), before = ikovGuardianItems(f.player);
  assert.equal(f.npc.getCombat().getTarget(), null);
  assert.equal(await f.talk(), 'Thou is a foul agent of Lucien! Such an agent must die!');
  await ikovGuardianFinish(f);
  assert.equal(f.npc.getCombat().getTarget() === f.player, true, 'actual attack action reaches the actual NPC combat producer');
  assert.deepEqual(ikovGuardianItems(f.player), before); assert.equal(f.quest.getStage(f.player), 60);
  assert.equal(f.player.getAttribute('quest.temple_of_ikov.side'), 0, 'hostility alone does not choose a permanent quest branch');
});

test('Ikov Guardian carried pendant leaves the ordinary help branch and physical Armadyl pendant available', async t => {
  const f = ikovGuardianFixture(t), points = f.player.getAttribute('quest.points') ?? 0;
  const chat = [], packets = f.player.getPacketSender(), box = packets.sendChatboxInterface, str = packets.sendString;
  t.mock.method(packets, 'sendChatboxInterface', function(...args) { chat.push(['box', args[0]]); return Reflect.apply(box, this, args); });
  t.mock.method(packets, 'sendString', function(...args) { chat.push(['text', args[0]]); return Reflect.apply(str, this, args); });
  assert.match(await f.talk(), /^Thou hast ventured deep into the tunnels/);
  for (const choice of ['I seek the Staff of Armadyl.', 'Lucien will give me a grand reward for it!',
    "You're right, it's time for my yearly bath.", "Ok! I'll help!"]) await ikovGuardianChoose(f, choice);
  assert.equal(f.text(), "Ok! I'll help!", 'accepting choice is still before the actual handover line');
  // The user's rev 243 capture TempleOfIkov tick 2506: stage 70 and Lucien's attackable form on the option.
  assert.equal(f.player.getAttribute('quest.temple_of_ikov.side'), 1);
  assert.equal(f.quest.getStage(f.player), 70);
  assert.equal(f.player.getPacketSender().getVarbit(10753), 2, 'ikov_lucien_vis 2');
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.ARMADYL_PENDANT), 0,
    'the pendant comes with its objectbox, not with the option');
  const shownItems = [], sendItem = f.player.getPacketSender().sendItemOnInterfaces;
  t.mock.method(f.player.getPacketSender(), 'sendItemOnInterfaces', function(...args) {
    shownItems.push(args); return Reflect.apply(sendItem, this, args);
  });
  await ikovGuardianFinish(f);
  // Tick 2496: "The guardian splashes holy water over you." is a mesbox (229).
  const holy = chat.findIndex(row => row[0] === 'text' && String(row[1]).replace(/<br>/g, ' ') === 'The guardian splashes holy water over you.');
  assert.ok(holy >= 0, 'holy water shown');
  assert.equal(chat.slice(0, holy).reverse().find(row => row[0] === 'box')?.[1], 229, 'as a mesbox');
  // Tick 2519: "The guardian has given you a pendant." as an objectbox showing the pendant.
  assert.ok(shownItems.some(args => args[0] === ((193 << 16) | 1) && args[1] === core.ItemIdentifiers.ARMADYL_PENDANT),
    'the objectbox shows the Armadyl pendant');
  assert.equal(f.player.getAttribute('quest.temple_of_ikov.side'), 1);
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.ARMADYL_PENDANT), 1);
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.PENDANT_OF_LUCIEN), 1);
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.COINS), 123);
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.STAFF_OF_ARMADYL), 0);
  assert.equal(f.npc.getCombat().getTarget(), null); assert.equal(f.quest.getStage(f.player), 70);
  assert.equal(f.player.getAttribute('quest.points') ?? 0, points);
  assert.equal(await f.talk(), 'Have you killed Lucien?', 'saved help choice retains its existing branch');
});

test('Ikov Guardian legacy Lucien-side hostile dialogue attacks instead of manufacturing the physical staff', async t => {
  const f = ikovGuardianFixture(t, { side: 2 }), before = ikovGuardianItems(f.player);
  await f.talk(); await ikovGuardianFinish(f);
  assert.equal(f.npc.getCombat().getTarget() === f.player, true);
  assert.deepEqual(ikovGuardianItems(f.player), before);
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.STAFF_OF_ARMADYL), 0);
  assert.equal(f.quest.getStage(f.player), 60, 'dialogue action is not the world staff pickup producer');
});

test('Ikov Guardian cancelled before the pendant: the choice stands and a guardian gives the pendant later', async t => {
  const f = ikovGuardianFixture(t), before = ikovGuardianItems(f.player);
  await f.talk();
  for (const choice of ['I seek the Staff of Armadyl.', 'Lucien will give me a grand reward for it!',
    "You're right, it's time for my yearly bath.", "Ok! I'll help!"]) await ikovGuardianChoose(f, choice);
  assert.equal(f.text(), "Ok! I'll help!");
  f.player.closeInterruptibleInterfaces(); f.tick();
  assert.deepEqual(ikovGuardianItems(f.player), before);
  assert.equal(f.player.getAttribute('quest.temple_of_ikov.side'), 1, 'live commits on the option (tick 2506)');
  assert.equal(f.quest.getStage(f.player), 70);
  // Wiki (Armadyl pendant): a guardian gives another to a player helping them.
  const said = [], send = f.player.sendMessage.bind(f.player);
  t.mock.method(f.player, 'sendMessage', text => { said.push(text); return send(text); });
  assert.equal(await f.talk(), 'Have you killed Lucien?');
  await ikovGuardianFinish(f);
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.ARMADYL_PENDANT), 1);
  assert.deepEqual(said, ['The guardian has given you a pendant.']);
  assert.equal(await f.talk(), 'Have you killed Lucien?');
  await ikovGuardianFinish(f);
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.ARMADYL_PENDANT), 1, 'only one');
});

// Wiki transcript, on "The guardian has given you a pendant.": "Drops to floor on full inventory".
test('Ikov Guardian full inventory drops the pendant on the floor and still shows its box', async t => {
  const f = ikovGuardianFixture(t);
  for (let slot = 0; slot < 28 && !f.player.getInventory().isFull(); slot++)
    f.player.getInventory().adds(core.ItemIdentifiers.BRONZE_DAGGER, 1);
  assert.equal(f.player.getInventory().isFull(), true, 'supplied nonstackable items fill the real inventory');
  const before = ikovGuardianItems(f.player);
  await f.talk();
  for (const choice of ['I seek the Staff of Armadyl.', 'Lucien will give me a grand reward for it!',
    "You're right, it's time for my yearly bath.", "Ok! I'll help!"]) await ikovGuardianChoose(f, choice);
  assert.equal(f.text(), "Ok! I'll help!");
  const dropped = [], register = core.ItemOnGroundManager.registerLocation;
  t.mock.method(core.ItemOnGroundManager, 'registerLocation', function(player, item, at, ...rest) {
    dropped.push([player === f.player, item.getId(), item.getAmount(), at.equals(f.player.getLocation())]);
    const entry = Reflect.apply(register, this, [player, item, at, ...rest]);
    if (entry) t.after(() => core.ItemOnGroundManager.deregister(entry));
    return entry;
  });
  const seen = await ikovGuardianFinish(f), pendant = core.ItemIdentifiers.ARMADYL_PENDANT;
  assert.ok(seen.some(row => row.text === 'The guardian has given you a pendant.'), JSON.stringify(seen));
  assert.deepEqual(ikovGuardianItems(f.player), before);
  assert.deepEqual(dropped, [[true, pendant, 1, true]], 'one pendant at the player\'s feet');
  assert.equal(f.quest.getStage(f.player), 70);
  assert.equal(await f.talk(), 'Have you killed Lucien?');
  await ikovGuardianFinish(f);
  assert.deepEqual(dropped.at(-1), [true, pendant, 1, true], 'the lost-pendant branch drops it too');
});

// Wiki (Armadyl pendant; Transcript:Guardian of Armadyl): after the quest a Guardian replaces a helper's lost pendant
// and attacks a player who sided with Lucien.
test('Ikov Guardian after the quest thanks a helper and replaces a lost Armadyl pendant once', async t => {
  const f = ikovGuardianFixture(t, { side: 1 }), pendant = core.ItemIdentifiers.ARMADYL_PENDANT;
  f.quest.setStage(f.player, 80);
  assert.equal(await f.talk(), 'I have defeated Lucien!');
  await ikovGuardianChoose(f, 'Can I have another pendant?');
  const seen = (await ikovGuardianFinish(f)).map(row => row.text);
  assert.ok(seen.includes('The guardian gives you another pendant.') && seen.includes('Cheers. Catch you later.'), JSON.stringify(seen));
  assert.equal(f.player.getInventory().getAmount(pendant), 1);
  for (const worn of [false, true]) {
    if (worn) {
      f.player.getInventory().deleteNumber(pendant, 1);
      f.player.getEquipment().setItem(core.Equipment.AMULET_SLOT, new core.Item(pendant, 1));
    }
    await f.talk();
    assert.ok((await ikovGuardianFinish(f)).some(row => row.text === 'Great. Thanks for the pendant.'));
  }
  assert.equal(f.player.getInventory().getAmount(pendant), 0, 'no second while one is worn');
  f.player.getEquipment().setItem(core.Equipment.AMULET_SLOT, new core.Item(-1, 0));
  f.player.getBank(0).add(new core.Item(pendant, 1), false);
  await f.talk(); await ikovGuardianChoose(f, 'Can I have another pendant?');
  assert.ok((await ikovGuardianFinish(f)).some(row => row.text === "I'm sure you've got one stored somewhere."));
  assert.equal(f.player.getInventory().getAmount(pendant), 0);
  assert.equal(f.npc.getCombat().getTarget(), null);
});

test('Ikov Guardian after the quest attacks a player who sided with Lucien', async t => {
  const f = ikovGuardianFixture(t, { side: 2 });
  f.quest.setStage(f.player, 80);
  assert.equal(await f.talk(), 'Thou is a foul agent of Lucien! Such an agent must die!');
  await ikovGuardianFinish(f);
  assert.equal(f.npc.getCombat().getTarget() === f.player, true);
});

// Wiki transcript: warned "without the required skills or recommended combat level" (45).
test('Ikov start warning names the skills, the combat level or both, and is absent when neither is low', async t => {
  const start = 'Before starting this quest, be aware that ';
  const skillText = 'one or more of your skill levels are lower than what is required to fully complete it.';
  for (const [skills, combat, expected] of [
    [1, 3, start + skillText + ' Your combat level is also lower than the recommended level of 45.'],
    [1, 45, start + skillText],
    [50, 44, start + 'your combat level is lower than the recommended level of 45.'],
    [50, 45, undefined],
  ]) {
    const f = wineldaFixture(t, { stage: 0, npc: { id: 13645, talkId: 13609, at: [2574, 3322], stand: [2574, 3321], name: 'Lucien' } });
    const manager = f.player.getSkillManager();
    for (const skill of [core.Skill.THIEVING, core.Skill.RANGED]) manager.setMaxLevel(skill, skills);
    t.mock.method(manager, 'getCombatLevel', () => combat);
    await f.talk();
    for (let turn = 0; turn < 8 && !MultiChatboxPrompt.getPending(f.player); turn++) await nextLine(f);
    await choose(f, 1);
    const seen = [];
    for (let turn = 0; turn < 8 && !MultiChatboxPrompt.getPending(f.player); turn++) { seen.push(f.text()); await nextLine(f); }
    assert.equal(seen.find(text => text?.startsWith(start)), expected);
  }
});

async function ikovGuardianAcceptHelp(f) {
  await f.talk();
  for (const choice of ['I seek the Staff of Armadyl.', 'Lucien will give me a grand reward for it!',
    "You're right, it's time for my yearly bath.", "Ok! I'll help!"]) await ikovGuardianChoose(f, choice);
  assert.equal(f.text(), "Ok! I'll help!", 'real selected branch is still before its handover');
  assert.equal(f.player.getAttribute('quest.temple_of_ikov.side'), 1);
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.ARMADYL_PENDANT), 0);
}

test('Ikov Guardian removed before native handover cannot grant a pendant or touch another actor', async t => {
  const f = ikovGuardianFixture(t), other = ikovGuardianFixture(t);
  const before = ikovGuardianItems(f.player), otherItems = ikovGuardianItems(other.player);
  await ikovGuardianAcceptHelp(f);
  const otherIndex = other.npc.getIndex(), otherPose = other.npc.getLocation().clone();
  PM.removeNpc(f.npc); // Explicit unavailable-actor lifecycle, not a fabricated dialogue event.
  assert.notEqual(core.World.getNpcs().get(f.npc.getIndex()), f.npc);
  await ikovGuardianFinish(f);
  assert.deepEqual(ikovGuardianItems(f.player), before);
  assert.equal(f.player.getAttribute('quest.temple_of_ikov.side'), 1);
  assert.equal(core.World.getNpcs().get(otherIndex), other.npc);
  assert.equal(other.npc.getLocation().equals(otherPose), true);
  assert.deepEqual(ikovGuardianItems(other.player), otherItems);
});

test('Ikov Guardian no longer beside the speaker cannot complete a deferred pendant handover', async t => {
  const f = ikovGuardianFixture(t), before = ikovGuardianItems(f.player);
  await ikovGuardianAcceptHelp(f);
  f.npc.setLocation(f.npc.getLocation().transform(0, 3)); // Supplied counterfactual context invalidation.
  await ikovGuardianFinish(f);
  assert.deepEqual(ikovGuardianItems(f.player), before);
  assert.equal(f.player.getAttribute('quest.temple_of_ikov.side'), 1);
  assert.equal(f.quest.getStage(f.player), 70);
});

test('Ikov Guardian stale Continue after a real bank replacement cannot grant or close the replacement', async t => {
  const f = ikovGuardianFixture(t), before = ikovGuardianItems(f.player);
  await ikovGuardianAcceptHelp(f);
  const previousGroup = f.player.getPacketSender().getChatboxGroupId();
  assert.ok(previousGroup >= 0);
  f.player.getBank(0).open(); // Real replacement UI producer; not a replacement dialogue/handover mock.
  const replacement = f.player.getInterfaceId();
  assert.ok(replacement >= 0, 'the bank actually replaced the conversation');
  await f.connection.dispatch([{ type: 'dialogue_continue', widgetId: (previousGroup << 16) | 5, childIndex: -1 }]);
  f.connection.processTurnPackets(); f.tick();
  assert.equal(f.player.getInterfaceId(), replacement);
  assert.deepEqual(ikovGuardianItems(f.player), before);
  assert.equal(f.player.getAttribute('quest.temple_of_ikov.side'), 1);
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.ARMADYL_PENDANT), 0);
});

function ikovStaffFixture(t, options = {}) {
  const { GroundItemRespawnTask } = require('../dist/game/task/impl/GroundItemRespawnTask');
  let f, stock;
  const prior = new Set(core.World.getItems()), ownedPositions = new Set(), respawns = [], submittedAt = new Map();
  // Registered before any actor/map/loader setup: cleanup only exact created
  // Location identities and their actual respawn tasks, never the global task key.
  t.after(() => {
    const errors = [], clean = fn => { try { fn(); } catch (error) { errors.push(error); } };
    for (const task of respawns) clean(() => { if (task.isRunning()) task.stop(); });
    const owns = item => ownedPositions.has(item.getPosition())
      || (f && !prior.has(item) && item.getOwner() === f.player.getUsername());
    const foreign = core.World.getItems().filter(item => !owns(item));
    for (const item of [...core.World.getItems()]) {
      if (!owns(item)) continue;
      clean(() => core.ItemOnGroundManager.deregister(item));
      clean(() => {
        const at = core.World.getItems().indexOf(item);
        if (at >= 0) core.World.getItems().splice(at, 1);
      });
    }
    clean(() => assert.ok(respawns.every(task => !task.isRunning()), 'exact owned respawn tasks stopped'));
    clean(() => assert.ok(core.World.getItems().every(item => !ownedPositions.has(item.getPosition()))));
    clean(() => assert.ok(foreign.every(item => core.World.getItems().includes(item)), 'cleanup preserves every foreign item identity'));
    if (errors.length) throw new AggregateError(errors, 'staff fixture exact item/task cleanup failed');
  });
  const submit = core.TaskManager.submit;
  t.mock.method(core.TaskManager, 'submit', function(task) {
    if (task instanceof GroundItemRespawnTask && ownedPositions.has(task.item.getPosition()) && !respawns.includes(task)) {
      respawns.push(task); submittedAt.set(task, core.World.getProcessCycle());
    }
    return Reflect.apply(submit, this, [task]);
  });
  f = ikovGuardianFixture(t, { ...options, world: true });
  f.player.getSkillManager().setMaxLevel(core.Skill.HITPOINTS, 99);
  f.player.getSkillManager().setCurrentLevel(core.Skill.HITPOINTS, 99, false); f.player.setHitpoints(99);
  f.npc.__skipDefaultRespawn = true; // Owned NPC fixture, not the production stock lifecycle.
  f.tick = () => { core.World.process(); f.connection.processTurnPackets(); };
  for (let turn = 0; turn < 4; turn++) f.tick();
  assert.equal(f.player.getArea()?.constructor.name, 'TempleOfIkovIceChests');
  const rows = require('../data/definitions/ground-items.json').filter(row => row.id === core.ItemIdentifiers.STAFF_OF_ARMADYL
    && row.location.x === 2638 && row.location.y === 9906 && row.location.z === 0);
  assert.equal(rows.length, 1, 'one regenerated canonical stock definition, no alias-created second staff');
  const row = rows[0]; assert.equal(row.amt, 1); assert.equal(row.respawn, 100); assert.equal(row.members, true);
  const tile = new core.Location(row.location.x, row.location.y, row.location.z);
  const isTarget = item => item.getItem().getId() === row.id && item.getPosition().equals(tile);
  assert.equal(core.World.getItems().some(isTarget), false, 'no supplied stock may overlap a live target stack');
  if (options.productionStock === true) {
    const { GroundItemSpawnDefinitionLoader } = require('../dist/game/definition/loader/impl/GroundItemSpawnDefinitionLoader');
    const { isMembersWorld } = require('../dist/game/definition/WorldDefinition');
    const { MAX_STACK_AMOUNT } = require('../dist/game/model/container/StackType');
    assert.equal(isMembersWorld(), true, 'actual member-world loader precondition; no converter-only or forced membership proof');
    assert.equal(core.CacheDefinitions.hasItem(row.id), true);
    const baseline = core.World.getItems().map(item => ({ item, fields:{...item}, value:item.getItem(),
      amount:item.getItem().getAmount(), id:item.getItem().getId(), meta:JSON.stringify(item.getItem().getMeta()) }));
    // Same read-only merge precondition as the maintained natural-lever case:
    // refuse setup before a loader registration could mutate a baseline stack.
    const mayMerge = (incoming, existing) => {
      if (!incoming.getItem().getDefinition().isStackable() || existing.isPendingRemoval() || existing === incoming
        || !core.Location.isSameTile(existing.getPosition(), incoming.getPosition())
        || existing.getPrivateArea() !== incoming.getPrivateArea()
        || existing.getDespawnDelay() !== incoming.getDespawnDelay() || !existing.hasSameOperationPolicy(incoming)
        || existing.getOwner() !== incoming.getOwner() || existing.getItem().getId() !== incoming.getItem().getId()
        || JSON.stringify(existing.getItem().getMeta() ?? null) !== JSON.stringify(incoming.getItem().getMeta() ?? null)) return false;
      const recurring = existing.isStaticSpawn() && existing.respawns(), nextRecurring = incoming.isStaticSpawn() && incoming.respawns();
      if ((recurring || nextRecurring) && (!recurring || !nextRecurring
        || existing.getRespawnTimer() !== incoming.getRespawnTimer() || existing.getState() !== incoming.getState()
        || existing.getgoesGlobal() !== incoming.getgoesGlobal() || existing.isAgingPaused() !== incoming.isAgingPaused()
        || existing.getRespawnAmount() + incoming.getRespawnAmount() > MAX_STACK_AMOUNT)) return false;
      return existing.getItem().getAmount() + incoming.getItem().getAmount() <= MAX_STACK_AMOUNT;
    };
    const register = core.ItemOnGroundManager.register; let loading = false;
    t.mock.method(core.ItemOnGroundManager, 'register', function(item) {
      if (loading) {
        assert.equal(baseline.some(saved => core.World.getItems().includes(saved.item) && mayMerge(item, saved.item)), false,
          'full loader cannot merge into any pre-existing stack');
        ownedPositions.add(item.getPosition()); // Capture before a possibly throwing real register.
      }
      return Reflect.apply(register, this, [item]);
    });
    let loaded;
    try { loading = true; loaded = new GroundItemSpawnDefinitionLoader().load(); } finally { loading = false; }
    for (const saved of baseline) {
      assert.ok(core.World.getItems().includes(saved.item)); assert.equal(saved.item.getItem(), saved.value);
      assert.equal(saved.value.getId(), saved.id); assert.equal(saved.value.getAmount(), saved.amount);
      assert.equal(JSON.stringify(saved.value.getMeta()), saved.meta); assert.deepEqual({...saved.item}, saved.fields);
    }
    assert.equal(loaded, true, 'actual full core+contributed loader succeeded');
    const matches = core.World.getItems().filter(isTarget); assert.equal(matches.length, 1);
    stock = matches[0]; assert.ok(ownedPositions.has(stock.getPosition()), 'target came through actual loader registration');
    f.loadedThroughProduction = true;
  } else {
    stock = new core.ItemOnGround(core.GroundItemState.SEEN_BY_EVERYONE, null, tile, new core.Item(row.id, row.amt),
      false, row.respawn, null, true);
    ownedPositions.add(stock.getPosition()); core.ItemOnGroundManager.register(stock);
    f.loadedThroughProduction = false; // Existing bounded handler fixtures still supply their stack.
  }
  f.stock = stock; f.stockRespawns = respawns; f.stockRespawnSubmittedAt = submittedAt;
  assert.ok(core.World.getItems().includes(stock)); assert.equal(stock.isStaticSpawn(), true);
  assert.equal(stock.getRespawnTimer(), 100); assert.equal(stock.getRespawnAmount(), 1);
  assert.equal(stock.getOwner() == null, true); assert.equal(stock.getPrivateArea(), null);
  assert.equal(stock.getState(), core.GroundItemState.SEEN_BY_EVERYONE);
  f.takes = [];
  const pickup = PM.emitGroundItemPickup;
  t.mock.method(PM, 'emitGroundItemPickup', function(event) {
    const result = Reflect.apply(pickup, this, [event]);
    if (event.player === f.player) f.takes.push({ item: event.groundItem, handled: result });
    return result;
  });
  f.take = async (target = stock) => {
    f.player.closeInterruptibleInterfaces(); const before = f.takes.length;
    await f.connection.dispatch([{ type: 'ground_item_action', itemId: row.id, x: tile.getX(), y: tile.getY(),
      option: 'Take', stackId: target.getId() }]);
    f.connection.processTurnPackets();
    for (let turn = 0; turn < 32 && f.takes.length === before; turn++) f.tick();
    assert.equal(f.takes.length, before + 1, 'one decoded ordinary Take reaches the actual stock producer');
    assert.equal(f.takes.at(-1).item, target);
  };
  return f;
}

async function ikovKillChallengedGuardian(t, f) {
  const deaths = [], emit = PM.emitNpcDeath;
  t.mock.method(PM, 'emitNpcDeath', function(event) { deaths.push(event); return Reflect.apply(emit, this, [event]); });
  const hp = f.npc.getHitpoints(); assert.ok(hp > 0);
  const hit = new core.PendingHit(f.player, f.npc, core.CombatFactory.getMethod(f.player),
    { statusDamage: true, damage: hp, handleAfterHitEffects: false }); // Controlled native lethal hit, not a naturally won fight.
  core.CombatFactory.addPendingHit(hit);
  for (let turn = 0; turn < 24 && !deaths.some(event => event.npc === f.npc); turn++) f.tick();
  assert.ok(deaths.some(event => event.npc === f.npc && event.killer === f.player), 'actual queue/death task/killer, no synthetic death event');
  return deaths;
}

test('Ikov staff ordinary Take challenges a real Guardian before any physical staff or stage credit', async t => {
  const f = ikovStaffFixture(t), before = ikovGuardianItems(f.player);
  await f.take();
  for (let turn = 0; turn < 16 && f.npc.getCombat().getTarget() !== f.player; turn++) f.tick();
  assert.equal(f.npc.getCombat().getTarget() === f.player, true, 'native actor must genuinely fight back; no stats seeded');
  assert.deepEqual(ikovGuardianItems(f.player), before);
  assert.equal(f.quest.getStage(f.player), 60);
  assert.equal(f.stock.getItem().getAmount(), 1); assert.equal(f.stock.isPendingRemoval(), false);
  assert.equal(f.player.getAttribute('quest.temple_of_ikov.side'), 0);
});

test('Ikov actual challenged Guardian native death permits a later real staff Take, not death or dialogue credit alone', async t => {
  const f = ikovStaffFixture(t);
  await f.take();
  for (let turn = 0; turn < 16 && f.npc.getCombat().getTarget() !== f.player; turn++) f.tick();
  assert.equal(f.npc.getCombat().getTarget() === f.player, true);
  await ikovKillChallengedGuardian(t, f);
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.STAFF_OF_ARMADYL), 0);
  assert.equal(f.quest.getStage(f.player), 60, 'real death alone does not move the quest');
  const beforeTake = ikovGuardianItems(f.player), points = f.player.getAttribute('quest.points') ?? 0;
  await f.take();
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.STAFF_OF_ARMADYL), 1);
  // Quest Helper keeps the Lucien side at 60 with the staff (no live recording of this branch).
  assert.equal(f.quest.getStage(f.player), 60); assert.equal(f.player.getAttribute('quest.temple_of_ikov.side'), 2);
  const expected = structuredClone(beforeTake), slot = expected[0].findIndex(item => item === null);
  assert.ok(slot >= 0);
  const actualStaff = ikovGuardianItems(f.player)[0][slot];
  assert.equal(actualStaff.id, core.ItemIdentifiers.STAFF_OF_ARMADYL); assert.equal(actualStaff.amount, 1);
  expected[0][slot] = actualStaff;
  assert.deepEqual(ikovGuardianItems(f.player), expected, 'only the physically taken staff changed either container');
  assert.equal(f.player.getAttribute('quest.points') ?? 0, points);
  assert.equal(f.stock.isPendingRemoval(), true, 'ordinary stock was physically transferred; respawn0 is not claimed repaired');
});

test('Ikov staff stock refuses help-side, completed and already-banked owners without changing the real stock', async t => {
  const f = ikovStaffFixture(t), bank = f.player.getBank(0), before = ikovGuardianItems(f.player);
  f.player.setAttribute('quest.temple_of_ikov.side', 1);
  await f.take();
  assert.deepEqual(ikovGuardianItems(f.player), before); assert.equal(f.npc.getCombat().getTarget(), null);
  f.player.setAttribute('quest.temple_of_ikov.side', 0);
  bank.adds(core.ItemIdentifiers.STAFF_OF_ARMADYL, 1);
  await f.take();
  assert.equal(bank.getAmount(core.ItemIdentifiers.STAFF_OF_ARMADYL), 1);
  assert.deepEqual(ikovGuardianItems(f.player), before); assert.equal(f.npc.getCombat().getTarget(), null);
  bank.deleteNumber(core.ItemIdentifiers.STAFF_OF_ARMADYL, 1); f.quest.setStage(f.player, 80);
  await f.take();
  assert.deepEqual(ikovGuardianItems(f.player), before); assert.equal(f.npc.getCombat().getTarget(), null);
  assert.equal(f.stock.getItem().getAmount(), 1); assert.equal(f.stock.isPendingRemoval(), false);
});

test('Ikov staff native Telekinetic Grab is refused before runes, stock or quest progress change', async t => {
  const f = ikovStaffFixture(t), spell = core.CacheDefinitions.getSpellByName('Telekinetic Grab');
  assert.ok(spell); assert.equal(core.CacheDefinitions.getSpellName(spell.widgetId, spell.itemId), 'Telekinetic Grab');
  f.player.getSkillManager().setCurrentLevel(core.Skill.MAGIC, 33, false);
  f.player.getInventory().adds(core.ItemIdentifiers.LAW_RUNE, 1);
  f.player.getInventory().adds(core.ItemIdentifiers.AIR_RUNE, 1);
  const before = ikovGuardianItems(f.player);
  const permissions = [], emit = PM.emitCustomEvent;
  t.mock.method(PM, 'emitCustomEvent', function(name, event) {
    const result = Reflect.apply(emit, this, [name, event]);
    if (name === 'magic:can-telekinetic-grab' && event.player === f.player)
      permissions.push({ item: event.groundItem, allow: event.allow });
    return result;
  });
  await f.connection.dispatch([{ type: 'spell_on_ground', groundItemId: core.ItemIdentifiers.STAFF_OF_ARMADYL,
    x: 2638, y: 9906, spellWidget: spell.widgetId, spellChild: spell.widgetId & 0xffff, spellItemId: spell.itemId }]);
  f.connection.processTurnPackets();
  for (let turn = 0; turn < 8; turn++) f.tick();
  assert.equal(permissions.length, 1, 'valid native spell reaches the actual pre-cast permission producer');
  assert.equal(permissions[0].item, f.stock); assert.equal(permissions[0].allow, false);
  assert.deepEqual(ikovGuardianItems(f.player), before);
  assert.equal(f.stock.getItem().getAmount(), 1); assert.equal(f.stock.isPendingRemoval(), false);
  assert.equal(f.quest.getStage(f.player), 60); assert.equal(f.npc.getCombat().getTarget(), null);
});

test('Ikov full bag before challenge and a legacy stage70 without staff cannot bypass actual Guardian permission', async t => {
  const f = ikovStaffFixture(t);
  for (let slot = 0; slot < 28 && !f.player.getInventory().isFull(); slot++)
    f.player.getInventory().adds(core.ItemIdentifiers.BRONZE_DAGGER, 1);
  assert.equal(f.player.getInventory().isFull(), true);
  const before = ikovGuardianItems(f.player);
  await f.take();
  assert.deepEqual(ikovGuardianItems(f.player), before);
  assert.equal(f.npc.getCombat().getTarget(), null);
  assert.equal(f.stock.isPendingRemoval(), false);
  f.player.getInventory().deleteNumber(core.ItemIdentifiers.BRONZE_DAGGER, 1);
  f.quest.setStage(f.player, 70); // Explicit legacy checkpoint, not earned Guardian credit.
  await f.take();
  for (let turn = 0; turn < 16 && f.npc.getCombat().getTarget() !== f.player; turn++) f.tick();
  assert.equal(f.npc.getCombat().getTarget() === f.player, true);
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.STAFF_OF_ARMADYL), 0);
  assert.equal(f.stock.isPendingRemoval(), false);
});

test('Ikov full bag after real Guardian death retains permission for an ordinary item-safe retry', async t => {
  const f = ikovStaffFixture(t);
  await f.take();
  for (let turn = 0; turn < 16 && f.npc.getCombat().getTarget() !== f.player; turn++) f.tick();
  assert.equal(f.npc.getCombat().getTarget() === f.player, true);
  await ikovKillChallengedGuardian(t, f);
  for (let slot = 0; slot < 28 && !f.player.getInventory().isFull(); slot++)
    f.player.getInventory().adds(core.ItemIdentifiers.BRONZE_DAGGER, 1);
  assert.equal(f.player.getInventory().isFull(), true);
  const before = ikovGuardianItems(f.player);
  await f.take();
  assert.deepEqual(ikovGuardianItems(f.player), before); assert.equal(f.quest.getStage(f.player), 60);
  assert.equal(f.stock.isPendingRemoval(), false);
  f.player.getInventory().deleteNumber(core.ItemIdentifiers.BRONZE_DAGGER, 1);
  await f.take();
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.STAFF_OF_ARMADYL), 1);
  assert.equal(f.quest.getStage(f.player), 60);
});

test('Ikov another actor cannot inherit Guardian death permission or have their fight retargeted by the owner pickup', async t => {
  const f = ikovStaffFixture(t);
  await f.take();
  for (let turn = 0; turn < 16 && f.npc.getCombat().getTarget() !== f.player; turn++) f.tick();
  assert.equal(f.npc.getCombat().getTarget() === f.player, true);
  await ikovKillChallengedGuardian(t, f);
  const other = ikovGuardianFixture(t, { world: true });
  other.player.getSkillManager().setMaxLevel(core.Skill.HITPOINTS, 99);
  other.player.getSkillManager().setCurrentLevel(core.Skill.HITPOINTS, 99, false); other.player.setHitpoints(99);
  for (let turn = 0; turn < 4; turn++) f.tick();
  const before = ikovGuardianItems(other.player), observed = [], pickup = PM.emitGroundItemPickup;
  t.mock.method(PM, 'emitGroundItemPickup', function(event) {
    const result = Reflect.apply(pickup, this, [event]);
    if (event.player === other.player) observed.push(event.groundItem);
    return result;
  });
  await other.connection.dispatch([{ type: 'ground_item_action', itemId: core.ItemIdentifiers.STAFF_OF_ARMADYL,
    x: 2638, y: 9906, option: 'Take', stackId: f.stock.getId() }]);
  other.connection.processTurnPackets();
  for (let turn = 0; turn < 32 && observed.length === 0; turn++) f.tick();
  assert.deepEqual(observed, [f.stock], 'the second actor actually reaches that same stack');
  for (let turn = 0; turn < 16 && other.npc.getCombat().getTarget() !== other.player; turn++) f.tick();
  assert.equal(other.npc.getCombat().getTarget() === other.player, true);
  assert.deepEqual(ikovGuardianItems(other.player), before); assert.equal(other.quest.getStage(other.player), 60);
  assert.equal(f.stock.isPendingRemoval(), false);
  await f.take();
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.STAFF_OF_ARMADYL), 1);
  assert.equal(other.npc.getCombat().getTarget() === other.player, true, 'owner pickup does not retarget a bystander fight');
  assert.deepEqual(ikovGuardianItems(other.player), before);
});

test('Ikov real teleport serial invalidates an earned Guardian permission instead of turning legacy stage into credit', async t => {
  const f = ikovStaffFixture(t);
  await f.take();
  for (let turn = 0; turn < 16 && f.npc.getCombat().getTarget() !== f.player; turn++) f.tick();
  assert.equal(f.npc.getCombat().getTarget() === f.player, true);
  await ikovKillChallengedGuardian(t, f);
  const before = ikovGuardianItems(f.player), at = f.player.getLocation().clone(), serial = f.player.getTeleportSerial();
  f.player.moveTo(at); // Explicit lifecycle counterfactual at the SAME tile, never a route rescue/green relocation.
  assert.notEqual(f.player.getTeleportSerial(), serial);
  for (let turn = 0; turn < 4; turn++) f.tick();
  await f.take();
  assert.deepEqual(ikovGuardianItems(f.player), before); assert.equal(f.quest.getStage(f.player), 60);
  assert.equal(f.stock.isPendingRemoval(), false, 'stale permission cannot redeem a new stock transfer');
});

test('Ikov shared Guardian fighting another World actor refuses an ordinary staff Take without retargeting or credit', async t => {
  const f = ikovStaffFixture(t, { shared: true });
  const other = ikovGuardianFixture(t, { world: true });
  other.player.getSkillManager().setMaxLevel(core.Skill.HITPOINTS, 99);
  other.player.getSkillManager().setCurrentLevel(core.Skill.HITPOINTS, 99, false);
  other.player.setHitpoints(99);
  assert.equal(f.npc.getOwner() == null, true, 'this is the shared Guardian, not two owner-only fights');
  assert.equal(core.World.getPlayers().get(other.player.getIndex()), other.player);
  assert.equal(f.npc.getPrivateArea(), other.player.getPrivateArea());
  assert.equal(f.npc.getLocation().getZ(), other.player.getLocation().getZ());
  f.npc.getCombat().attack(other.player); // Supplied foreign fight through the actual native combat producer.
  assert.equal(f.npc.getCombat().getTarget(), other.player, 'native engine must actually accept the foreign target');
  const ownerBefore = ikovGuardianItems(f.player), otherBefore = ikovGuardianItems(other.player);
  const stage = f.quest.getStage(f.player), side = f.player.getAttribute('quest.temple_of_ikov.side');
  await f.take(); // Existing real decoded Take helper asserts the same stack was actually reached.
  assert.equal(f.npc.getCombat().getTarget(), other.player, 'pickup cannot steal the shared Guardian fight');
  assert.deepEqual(ikovGuardianItems(f.player), ownerBefore);
  assert.deepEqual(ikovGuardianItems(other.player), otherBefore);
  assert.equal(f.quest.getStage(f.player), stage);
  assert.equal(f.player.getAttribute('quest.temple_of_ikov.side'), side);
  assert.equal(other.quest.getStage(other.player), 60);
  assert.equal(f.stock.getItem().getAmount(), 1);
  assert.equal(f.stock.isPendingRemoval(), false);
  assert.ok(core.World.getItems().includes(f.stock));
  assert.equal(other.npc.getCombat().getTarget(), null, 'the separate owned bystander Guardian stays idle');
});

test('Ikov production member staff loader restores one shared stock at its actual 100-tick deadline without duplicate credit', async t => {
  const f = ikovStaffFixture(t, { productionStock: true });
  assert.equal(f.loadedThroughProduction, true);
  await f.take();
  for (let turn = 0; turn < 16 && f.npc.getCombat().getTarget() !== f.player; turn++) f.tick();
  assert.equal(f.npc.getCombat().getTarget(), f.player);
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.STAFF_OF_ARMADYL), 0);
  await ikovKillChallengedGuardian(t, f); // Controlled actual native queued death, not a naturally won fight.
  await f.take();
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.STAFF_OF_ARMADYL), 1);
  assert.equal(f.quest.getStage(f.player), 60);
  assert.equal(f.player.getAttribute('quest.temple_of_ikov.side'), 2);
  for (let turn = 0; turn < 4 && f.stockRespawns.length === 0; turn++) f.tick();
  assert.equal(f.stockRespawns.length, 1, 'ordinary ground processing scheduled exactly the original stock task');
  const task = f.stockRespawns[0], birth = f.stockRespawnSubmittedAt.get(task);
  assert.equal(task.item, f.stock); assert.equal(task.getDelay(), 100);
  assert.equal(task.getRemainingTicks(), 100); assert.equal(task.isRunning(), true);
  const activeStock = () => core.World.getItems().filter(item => item.getItem().getId() === core.ItemIdentifiers.STAFF_OF_ARMADYL
    && item.getPosition().equals(f.stock.getPosition()) && !item.isPendingRemoval());
  const items = ikovGuardianItems(f.player), points = f.player.getAttribute('quest.points') ?? 0;
  for (let elapsed = 1; elapsed < 100; elapsed++) {
    f.tick();
    assert.equal(core.World.getProcessCycle() - birth, elapsed);
    assert.equal(task.getRemainingTicks(), 100 - elapsed);
    assert.equal(activeStock().length, 0, 'no stock before the real task deadline');
    assert.deepEqual(ikovGuardianItems(f.player), items);
  }
  f.tick();
  assert.equal(core.World.getProcessCycle() - birth, 100); assert.equal(task.isRunning(), false);
  const restored = activeStock(); assert.equal(restored.length, 1);
  assert.notEqual(restored[0], f.stock); assert.equal(restored[0].getPosition(), f.stock.getPosition());
  assert.equal(restored[0].getItem().getAmount(), 1); assert.equal(restored[0].getRespawnTimer(), 100);
  assert.equal(restored[0].getOwner() == null, true); assert.equal(restored[0].getPrivateArea(), null);
  assert.equal(restored[0].getState(), core.GroundItemState.SEEN_BY_EVERYONE);
  await f.take(restored[0]); // A fresh real stack operation still cannot duplicate this actor's staff.
  assert.deepEqual(ikovGuardianItems(f.player), items); assert.equal(f.quest.getStage(f.player), 60);
  assert.equal(f.player.getAttribute('quest.points') ?? 0, points);
  assert.equal(activeStock().length, 1); assert.equal(restored[0].isPendingRemoval(), false);
});

async function ikovAcquireStaffForEnding(t) {
  const f = ikovStaffFixture(t);
  await f.take();
  for (let n = 0; n < 16 && f.npc.getCombat().getTarget() !== f.player; n++) f.tick();
  assert.equal(f.npc.getCombat().getTarget(), f.player);
  await ikovKillChallengedGuardian(t, f);
  await f.take();
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.STAFF_OF_ARMADYL), 1);
  assert.equal(f.quest.getStage(f.player), 60);
  return f;
}

// Lucien is the world NPC ikov_lucien2 (13644) at his house; each player sees the form ikov_lucien_vis gives
// (the user's rev 243 capture TempleOfIkov ticks 3141-3173). Supplied house checkpoint, not natural travel.
async function ikovApproachProducedLucien(t, f) {
  f.player.setAttribute('temple-of-ikov:stage-layout', 2);
  PM.emitPlayerLogin({ player:f.player, username:f.player.getUsername(), isNewAccount:false,
    profile:core.GameConstants.WORLD_PROFILE });
  const house = PM.spawnNpc({ id:13644, x:3122, y:3484, z:0 });
  assert.ok(house); t.after(() => { if (house.isRegistered()) PM.removeNpc(house); });
  for (let n = 0; n < 2; n++) f.tick();
  house.getMovementQueue?.().reset?.();
  const at = house.getLocation();
  core.RegionManager.loadMapFiles(at.getX(), at.getY());
  const approach = [[0,-1],[1,0],[0,1],[-1,0]].map(([x,y]) => at.transform(x,y))
    .find(location => core.RegionManager.canMovestart(location, at, 1, 1, null));
  assert.ok(approach, 'actual map has a reachable adjacent stand');
  f.player.moveTo(approach);
  for (let n = 0; n < 2; n++) f.tick();
  assert.ok(f.player.getLocalNpcs().includes(house));
  f.house = house;
  f.houseTalk = async () => {
    f.player.closeInterruptibleInterfaces();
    const clickType = house.getCurrentDefinition(f.player).getActions().findIndex(action => action?.toLowerCase() === 'talk-to') + 1;
    assert.ok(clickType > 0); const before = f.operations.length;
    await f.connection.dispatch([{ type:'npc_option', index:house.getIndex(), clickType }]);
    f.connection.processTurnPackets();
    for (let n = 0; n < 4 && f.operations.length === before; n++) f.tick();
    assert.equal(f.operations.length, before + 1);
    assert.equal(f.operations.at(-1).npc, house); assert.equal(f.operations.at(-1).result, true);
    return f.text();
  };
  return house;
}

async function ikovAcceptStaffHandIn(f) {
  assert.equal(await f.houseTalk(), 'Have you got the Staff of Armadyl yet?');
  await ikovGuardianChoose(f, 'Yes! Here it is.');
  assert.equal(f.text(), 'Yes! Here it is.');
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.STAFF_OF_ARMADYL), 1,
    'keep the existing atomic terminal hand-in boundary, no early irreversible delivery');
  assert.equal(f.quest.isComplete(f.player), false);
}

test('Ikov actually acquired staff completes the produced Lucien hand-in once through ordinary Talk and Continue', async t => {
  const f = await ikovAcquireStaffForEnding(t);
  await ikovApproachProducedLucien(t, f);
  const points = f.player.getAttribute('quest.points') ?? 0;
  const boots = f.player.getInventory().getAmount(core.ItemIdentifiers.BOOTS_OF_LIGHTNESS);
  const coins = f.player.getInventory().getAmount(core.ItemIdentifiers.COINS);
  const skill = f.player.getSkillManager(), rewards = [], add = skill.addExperiences;
  const ranged = skill.getExperience(core.Skill.RANGED), fletching = skill.getExperience(core.Skill.FLETCHING);
  t.mock.method(skill, 'addExperiences', function(id, amount) {
    rewards.push([id,amount]); return Reflect.apply(add, this, [id,amount]);
  });
  await ikovAcceptStaffHandIn(f);
  const oldGroup = f.player.getPacketSender().getChatboxGroupId();
  const handIn = await ikovGuardianFinish(f);
  assert.equal(handIn.find(row => row.text === 'You give Lucien the Staff of Armadyl.')?.kind, 'ItemStatementDialogue', 'an item box (Wiki transcript)');
  assert.equal(f.quest.isComplete(f.player), true);
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.STAFF_OF_ARMADYL), 0);
  assert.equal(f.player.getAttribute('quest.points'), points + 1);
  assert.deepEqual(rewards, [[core.Skill.RANGED,10500],[core.Skill.FLETCHING,8000]]);
  assert.ok(skill.getExperience(core.Skill.RANGED) > ranged);
  assert.ok(skill.getExperience(core.Skill.FLETCHING) > fletching);
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.BOOTS_OF_LIGHTNESS), boots);
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.COINS), coins);
  const xp = skill.getSkills().getExperiences().slice();
  await f.connection.dispatch([{ type:'dialogue_continue', widgetId:(oldGroup << 16) | 5, childIndex:-1 }]);
  f.connection.processTurnPackets(); f.tick();
  assert.deepEqual(skill.getSkills().getExperiences(), xp); assert.equal(f.player.getAttribute('quest.points'), points + 1);
  assert.equal(rewards.length, 2, 'a stale ordinary Continue cannot award the quest twice');
});

test('Ikov removed originating Lucien cannot consume staff or complete through the still-open ordinary continuation', async t => {
  const f = await ikovAcquireStaffForEnding(t), other = ikovGuardianFixture(t, { world:true });
  await ikovApproachProducedLucien(t, f); await ikovAcceptStaffHandIn(f);
  const items = ikovGuardianItems(f.player), foreign = ikovGuardianItems(other.player);
  const points = f.player.getAttribute('quest.points') ?? 0, xp = f.player.getSkillManager().getSkills().getExperiences().slice();
  const attempts = [], emit = PM.emitCustomEvent;
  t.mock.method(PM, 'emitCustomEvent', function(name, event) {
    const result = Reflect.apply(emit, this, [name,event]);
    if (name === 'npc-dialogue:action' && event.player === f.player && event.stepId === 'f8loKo')
      attempts.push({ npc:event.npc, end:event.end });
    return result;
  });
  PM.removeNpc(f.house); // Supplied disappearing-NPC counterfactual, not an observed item-loss route.
  assert.equal(f.house.isRegistered(), false);
  assert.ok(f.player.getDialogueManager().getCurrent(), 'the original conversation is still present before native Continue');
  await ikovGuardianFinish(f);
  assert.equal(attempts.length, 1, 'real playback reaches the actual guarded terminal action');
  assert.equal(f.quest.isComplete(f.player), false, 'removed originating Lucien cannot complete the quest');
  assert.equal(attempts[0].npc === f.house, true, 'terminal event retains its actual originating NPC');
  assert.equal(attempts[0].end, true);
  assert.deepEqual(ikovGuardianItems(f.player), items); assert.equal(f.quest.getStage(f.player), 60);
  assert.equal(f.player.getAttribute('quest.points') ?? 0, points);
  assert.deepEqual(f.player.getSkillManager().getSkills().getExperiences(), xp);
  assert.deepEqual(ikovGuardianItems(other.player), foreign); assert.equal(other.quest.getStage(other.player), 60);
  assert.equal(core.World.getNpcs().get(other.npc.getIndex()), other.npc);
});

test('Ikov a real bank replacement keeps its UI and staff when the old hand-in Continue arrives', async t => {
  const f = await ikovAcquireStaffForEnding(t);
  await ikovApproachProducedLucien(t, f); await ikovAcceptStaffHandIn(f);
  const oldGroup = f.player.getPacketSender().getChatboxGroupId(), items = ikovGuardianItems(f.player);
  const points = f.player.getAttribute('quest.points') ?? 0, xp = f.player.getSkillManager().getSkills().getExperiences().slice();
  f.player.getBank(0).open();
  const replacement = f.player.getInterfaceId(); assert.ok(replacement >= 0);
  await f.connection.dispatch([{ type:'dialogue_continue', widgetId:(oldGroup << 16) | 5, childIndex:-1 }]);
  f.connection.processTurnPackets(); f.tick();
  assert.equal(f.player.getInterfaceId(), replacement); assert.deepEqual(ikovGuardianItems(f.player), items);
  assert.equal(f.quest.getStage(f.player), 60); assert.equal(f.quest.isComplete(f.player), false);
  assert.equal(f.player.getAttribute('quest.points') ?? 0, points);
  assert.deepEqual(f.player.getSkillManager().getSkills().getExperiences(), xp);
});

// Wiki transcript (not recorded): a player who lost the Pendant of Lucien gets another from the inn Lucien, in an
// item box, on the floor if the bag is full; one wearing it is only reminded of the mission.
test('Ikov the inn Lucien replaces a lost Pendant of Lucien but not a worn one', async t => {
  const spec = { id: 13645, talkId: 13609, at: [2574, 3322], stand: [2574, 3321], name: 'Lucien' };
  const f = wineldaFixture(t, { stage: 10, npc: spec });
  const pendant = core.ItemIdentifiers.PENDANT_OF_LUCIEN;
  assert.match(await f.talk(), /^I told you not to meet me here again!/);
  const lost = await wineldaFinish(f);
  assert.ok(lost.includes("I've lost the pendant you gave me."), JSON.stringify(lost));
  assert.ok(lost.includes('Lucien has given you another pendant!'));
  assert.equal(f.player.getInventory().getAmount(pendant), 1);
  f.player.getInventory().deleteNumber(pendant, 1);
  f.player.getEquipment().setItem(core.Equipment.AMULET_SLOT, new core.Item(pendant, 1));
  await f.talk();
  const worn = await wineldaFinish(f);
  assert.ok(worn.includes('Sorry! Can you remind me of my mission?'), JSON.stringify(worn));
  assert.equal(f.player.getInventory().getAmount(pendant), 0, 'no second pendant');
});

// Wiki transcript (not recorded): with a full inventory Lucien asks for room and the quest does not start.
test('Ikov the inn Lucien will not start the quest into a full inventory', async t => {
  const f = wineldaFixture(t, { stage: 0, npc: { id: 13645, talkId: 13609, at: [2574, 3322], stand: [2574, 3321], name: 'Lucien' } });
  while (!f.player.getInventory().isFull()) f.player.getInventory().adds(core.ItemIdentifiers.BRONZE_DAGGER, 1);
  assert.equal(await f.talk(), 'I seek a hero to go on an important mission!');
  const lines = await wineldaFinish(f);
  assert.ok(lines.some(text => /free up some inventory space/.test(text ?? '')), JSON.stringify(lines));
  assert.equal(f.quest.getStage(f.player), 0);
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.PENDANT_OF_LUCIEN), 0);
});

// The user's rev 243 capture TempleOfIkov ticks 3139-3146: at ikov 70 the house Lucien shows as 13607 (Talk-to, Attack),
// sends his base head 13644 and answers Talk-to with "Yes?" and the short reminder.
test('Ikov the house Lucien answers a Guardians helper with the captured reminder under his base chathead', async t => {
  const f = ikovGuardianFixture(t, { world:true });
  f.tick = () => { core.World.process(); f.connection.processTurnPackets(); };
  f.quest.setStage(f.player, 70); f.player.setAttribute('quest.temple_of_ikov.side', 1);
  const house = await ikovApproachProducedLucien(t, f);
  assert.equal(f.player.getPacketSender().getVarbit(10753), 2);
  assert.equal(house.getCurrentDefinition(f.player).getId(), 13607);
  assert.ok(house.getCurrentDefinition(f.player).getActions().includes('Attack'));
  const heads = [], sender = f.player.getPacketSender(), head = sender.sendNpcHeadOnInterface;
  t.mock.method(sender, 'sendNpcHeadOnInterface', function(...args) { heads.push(args[0]); return Reflect.apply(head, this, args); });
  assert.equal(await f.houseTalk(), 'Yes?');
  const lines = ['Yes?'];
  for (let n = 0; n < 6 && f.player.getDialogueManager().getCurrent(); n++) { await nextLine(f); const text = f.text(); if (text) lines.push(text); }
  assert.deepEqual(lines, ['Yes?', 'Sorry! Can you remind me of my mission?', 'My patience grows thin hero!',
    "I need the Staff of Armadyl. It's in the Temple of Ikov, near Hemenster."]);
  assert.deepEqual([...new Set(heads)], [13644]);
  assert.equal(f.quest.getStage(f.player), 70);
});

// Wiki (Pendant of Lucien): once Lucien has moved to his house he replaces the pendant for a player still on his
// errand; from stage 20 the inn Lucien is hidden and the door of fear needs it worn. The transcript's lost-pendant
// branch (recorded only at the inn) plays at the house; one who still owns a pendant gets no second.
test('Ikov the house Lucien replaces a lost Pendant of Lucien before the Guardians are met', async t => {
  const f = ikovGuardianFixture(t, { world:true });
  f.tick = () => { core.World.process(); f.connection.processTurnPackets(); };
  f.quest.setStage(f.player, 40);
  const pendant = core.ItemIdentifiers.PENDANT_OF_LUCIEN;
  for (const container of [f.player.getInventory(), f.player.getEquipment()])
    for (let slot = 0; slot < container.capacity(); slot++) if (container.get(slot)?.getId() === pendant) container.setItem(slot, new core.Item(-1, 0));
  f.player.getInventory().refreshItems?.();
  const house = await ikovApproachProducedLucien(t, f);
  assert.equal(house.getCurrentDefinition(f.player).getId(), 13608);
  const lines = [await f.houseTalk()];
  for (let n = 0; n < 6 && f.player.getDialogueManager().getCurrent(); n++) { await nextLine(f); const text = f.text(); if (text) lines.push(text); }
  assert.deepEqual(lines.slice(0, 3), ["I've lost the pendant you gave me.", 'Imbecile!', 'Lucien has given you another pendant!']);
  assert.equal(f.player.getInventory().getAmount(pendant), 1);
  await f.houseTalk();
  for (let n = 0; n < 8 && f.player.getDialogueManager().getCurrent(); n++) await nextLine(f);
  assert.equal(f.player.getInventory().getAmount(pendant), 1, 'no second pendant');
  assert.equal(f.quest.getStage(f.player), 40);
});

test('Ikov earned Armadyl pendant reaches the produced Lucien native attack and death ending with rewards once', async t => {
  const { NPCDeathTask } = require('../dist/game/task/impl/NPCDeathTask');
  const { NPCRespawnTask } = require('../dist/game/task/impl/NPCRespawnTask');
  let f, house;
  const prior = new Set(core.World.getItems()), ownedTasks = [];
  // Before fallible actor/setup/attack work, including native death or drop failures.
  t.after(() => {
    const errors = [], clean = fn => { try { fn(); } catch (error) { errors.push(error); } };
    for (const task of ownedTasks) clean(() => { if (task.isRunning()) core.Task.prototype.stop.call(task); });
    const ownsDrop = item => f && !prior.has(item) && item.getOwner() === f.player.getUsername();
    const foreign = core.World.getItems().filter(item => !ownsDrop(item));
    for (const item of [...core.World.getItems()]) if (ownsDrop(item)) {
      clean(() => core.ItemOnGroundManager.deregister(item));
      clean(() => { const at=core.World.getItems().indexOf(item); if (at>=0) core.World.getItems().splice(at,1); });
    }
    clean(() => assert.ok(ownedTasks.every(task => !task.isRunning())));
    clean(() => assert.ok(foreign.every(item => core.World.getItems().includes(item))));
    if (errors.length) throw new AggregateError(errors, 'Armadyl ending exact owned task/drop cleanup failed');
  });
  const submit = core.TaskManager.submit;
  t.mock.method(core.TaskManager, 'submit', function(task) {
    if (house && (task instanceof NPCDeathTask || task instanceof NPCRespawnTask) && task.npc === house)
      ownedTasks.push(task);
    return Reflect.apply(submit, this, [task]);
  });
  f = ikovGuardianFixture(t, { world:true });
  assert.equal(scopedCombatDefinitionLoader(t).load(), true); // his npc-combat-defs row: no death animation, 6 ticks
  f.player.getSkillManager().setMaxLevel(core.Skill.HITPOINTS,99);
  f.player.getSkillManager().setCurrentLevel(core.Skill.HITPOINTS,99,false); f.player.setHitpoints(99);
  f.tick = () => { core.World.process(); f.connection.processTurnPackets(); };
  for (let n=0;n<4;n++) f.tick();
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.ARMADYL_PENDANT),0);
  await ikovGuardianAcceptHelp(f); await ikovGuardianFinish(f);
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.ARMADYL_PENDANT),1);
  assert.equal(f.player.getAttribute('quest.temple_of_ikov.side'),1);
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.STAFF_OF_ARMADYL),0);
  const pendant = core.ItemIdentifiers.ARMADYL_PENDANT;
  const actions = core.CacheDefinitions.getItem(pendant).inventoryActions;
  const optionIndex = actions.findIndex(action => /^(wear|wield|equip)$/i.test(action ?? '')) + 1;
  assert.ok(optionIndex>0,'the actual cache supplies the equip operation');
  await f.connection.dispatch([{ type:'inventory_action', widgetId:core.CacheDefinitions.getComponentId('inventory:items'),
    itemId:pendant, slot:f.player.getInventory().getSlotForItemId(pendant), option:actions[optionIndex-1], optionIndex }]);
  f.connection.processTurnPackets(); f.tick();
  assert.equal(f.player.getInventory().getAmount(pendant),0);
  assert.equal(f.player.getEquipment().get(core.Equipment.AMULET_SLOT).getId(),pendant,
    'the actually granted pendant reaches the worn slot through the real equip producer');
  house = await ikovApproachProducedLucien(t, f); // Supplied approach, not natural travel from the Guardian room.
  const attack = house.getCurrentDefinition(f.player).getActions().findIndex(action => action?.toLowerCase()==='attack')+1;
  assert.ok(attack>0); assert.ok(house.getHitpoints()>0,'native NPC health is not seeded');
  await f.connection.dispatch([{ type:'npc_option', index:house.getIndex(), clickType:attack }]);
  f.connection.processTurnPackets();
  for(let n=0;n<4 && f.player.getCombat().getTarget()!==house;n++) f.tick();
  assert.equal(f.player.getCombat().getTarget(),house,'ordinary attack is actually admitted with the earned worn pendant');
  const points=f.player.getAttribute('quest.points')??0, boots=f.player.getInventory().getAmount(core.ItemIdentifiers.BOOTS_OF_LIGHTNESS);
  const coins=f.player.getInventory().getAmount(core.ItemIdentifiers.COINS), skill=f.player.getSkillManager();
  const ranged=skill.getExperience(core.Skill.RANGED), fletching=skill.getExperience(core.Skill.FLETCHING), rewards=[], add=skill.addExperiences;
  t.mock.method(skill,'addExperiences',function(id,amount){rewards.push([id,amount]);return Reflect.apply(add,this,[id,amount]);});
  const anims=[], perform=house.performAnimation;
  t.mock.method(house,'performAnimation',function(anim){anims.push([anim.getId(),f.now]);return Reflect.apply(perform,this,[anim]);});
  const puffs=[], areaSounds=[], ps=f.player.getPacketSender(), graphic=ps.sendGraphic, areaSound=ps.sendAreaSound;
  t.mock.method(ps,'sendGraphic',function(g,loc){puffs.push([g.getId(),loc?.getX?.(),loc?.getY?.(),f.now]);return Reflect.apply(graphic,this,[g,loc]);});
  t.mock.method(ps,'sendAreaSound',function(id,...rest){areaSounds.push([id,rest[5],f.now]);return Reflect.apply(areaSound,this,[id,...rest]);});
  const heads=[], strings=[], sender=f.player.getPacketSender(), npcHead=sender.sendNpcHeadOnInterface, sendString=sender.sendString;
  t.mock.method(sender,'sendString',function(...args){strings.push(args[0]);return Reflect.apply(sendString,this,args);});
  t.mock.method(sender,'sendNpcHeadOnInterface',function(...args){heads.push(args[0]);return Reflect.apply(npcHead,this,args);});
  f.now=0;
  core.CombatFactory.addPendingHit(new core.PendingHit(f.player,house,core.CombatFactory.getMethod(f.player),
    {statusDamage:true,damage:house.getHitpoints(),handleAfterHitEffects:false})); // Controlled native lethal hit, not natural combat accuracy.
  let zero=-1;
  for(let n=1;n<24 && zero<0;n++){ f.now=n; f.tick(); if(house.getHitpoints()<=0) zero=n; }
  assert.ok(zero>0,'the hit takes him to 0');
  // The user's rev 243 capture TempleOfIkov ticks 3164-3173, from T = 0 hitpoints: his line at T+1 with no
  // continue, smokepuff (804) at T+3, he is gone and the line can be continued at T+7, the quest completes at
  // T+9 with no continue.
  const line='You have defeated me for now! I shall reappear in the North!';
  const at=n=>{ while(f.now<zero+n){ f.now++; f.tick(); } };
  at(1);
  assert.ok(strings.some(text => String(text).replace(/<br>/g,' ').includes(line)),'his line is shown');
  assert.equal(f.text(),undefined,'with no Click here to continue yet');
  assert.ok(heads.includes(13644),'his chathead is the base ikov_lucien2');
  assert.equal(f.quest.isComplete(f.player),false);
  at(3); assert.deepEqual(anims.filter(([id])=>id===804).map(([,n])=>n-zero),[3],'smokepuff at T+3');
  const tile=house.getLocation();
  // Capture tick 3167: a smokepuff map_anim (86) on his tile and the smokepuff area sound (1930, range 10).
  assert.deepEqual(puffs.filter(([id])=>id===86).map(([,x,y,n])=>[x,y,n-zero]),[[tile.getX(),tile.getY(),3]],'smoke on his tile');
  assert.deepEqual(areaSounds.filter(([id])=>id===1930).map(([,range,n])=>[range,n-zero]),[[10,3]],'smokepuff sound');
  assert.deepEqual(anims.filter(([id])=>id!==804 && id>=0),[],'no death animation');
  at(7); assert.equal(house.isRegistered(),false,'gone at T+7');
  assert.equal(f.text(),line,'the line can be continued at T+7');
  at(8); assert.equal(f.quest.isComplete(f.player),false);
  at(9); assert.equal(f.quest.isComplete(f.player),true,'completes at T+9 without a continue');
  assert.equal(f.player.getDialogueManager().getCurrent(),undefined);
  assert.equal(f.player.getAttribute('quest.points'),points+1);
  assert.deepEqual(rewards,[[core.Skill.RANGED,10500],[core.Skill.FLETCHING,8000]]);
  assert.ok(skill.getExperience(core.Skill.RANGED)>ranged); assert.ok(skill.getExperience(core.Skill.FLETCHING)>fletching);
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.STAFF_OF_ARMADYL),0);
  assert.equal(f.player.getEquipment().get(core.Equipment.AMULET_SLOT).getId(),pendant);
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.BOOTS_OF_LIGHTNESS),boots);
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.COINS),coins);
  assert.equal(f.player.getPacketSender().getVarbit(10753),3,'ikov_lucien_vis 3 hides him');
  const xp=skill.getSkills().getExperiences().slice();
  for(let n=0;n<4;n++) f.tick();
  assert.deepEqual(skill.getSkills().getExperiences(),xp); assert.equal(f.player.getAttribute('quest.points'),points+1);
  assert.equal(rewards.length,2);
});

// Original4834 item14. Geometry from the active242 cache:
// closed102 at3122,3488,0/type0/face3. Supplied branch/position checkpoints, not
// an authenticated login, a natural journey or a retail private house. The two-tick
// pass-through expectation follows maintainer review5926064464 and its cited captures.
function ikovHouseDoorScenario(t) {
  const actors = [], ownedPlayers = [], areas = [], timers = [], attempts = [], timerAreas = new Map();
  const anchors = ['3122,3488,0', 'pass-through:3122,3488,0,3'];
  const ownedKey = key => anchors.some(anchor => key === anchor
    || (typeof key === 'string' && key.startsWith(anchor + ':area:')));
  const submit = core.TaskManager.submit, emit = PM.emitObjectInteraction;
  function observeSubmit(task) {
    const result = submit.call(core.TaskManager, task);
    if (ownedKey(task.key)) timers.push(task);
    return result;
  }
  function observeOperation(event) {
    const result = emit.call(PM, event);
    if (actors.some(f => f.player === event.player)) attempts.push({ ...event, result });
    return result;
  }
  const tick = (count = 1) => {
    for (let n = 0; n < count; n++) {
      ++core.World.processCycle;
      for (const f of actors) {
        f.player.getMovementQueue().process();
        core.TaskManager.processWalkTo(f.player.getIndex());
      }
      core.TaskManager.process();
      for (const f of actors) { f.player.resetUpdating(); f.player.setNeedsPlacement(false); }
    }
  };
  // Early cleanup also handles a setup throw. Let only the real engine restore
  // opened leaves; never clear global door state, task queues or map arrays.
  t.after(() => {
    const errors = [], clean = fn => { try { fn(); } catch (e) { errors.push(e); } };
    for (const { player } of ownedPlayers) clean(() => player.getMovementQueue().reset());
    clean(() => { for (let n = 0; n < 501 && (n < 2 || timers.some(task => task.isRunning())); n++) tick(); });
    for (const task of timers) clean(() => {
      assert.equal(task.isRunning(), false, 'owned native door timer completed');
      if (timerAreas.has(task)) restored(task, timerAreas.get(task));
    });
    for (const { player } of ownedPlayers) clean(() => assert.equal(player.hasFlag('movement:ignore-clipping'), false,
      'owned walk-over clipping exemption ended through normal tasks'));
    for (const area of areas) {
      for (const { player } of ownedPlayers) if (player.getPrivateArea() === area) clean(() => player.setArea(null));
      clean(() => area.destroy());
    }
    clean(() => { assert.equal(core.TaskManager.submit, observeSubmit); core.TaskManager.submit = submit; });
    clean(() => { assert.equal(PM.emitObjectInteraction, observeOperation); PM.emitObjectInteraction = emit; });
    // One earliest owning hook attempts EVERY player even if a timer, area or
    // wrapper cleanup above failed. Later t.after hooks are not a cleanup guarantee.
    for (const record of ownedPlayers) {
      const player = record.player, list = core.World.getPlayers(), slots = [];
      clean(() => { for (let i = 1; i < list.capacityReturn(); i++) if (list.get(i) === player) slots.push(i); });
      clean(() => assert.ok(slots.length <= 1, 'one exact owned World slot'));
      clean(() => player.closeInterruptibleInterfaces());
      clean(() => core.TaskManager.cancelTasks(player));
      clean(() => core.TaskManager.cancelTasks(player.getIndex()));
      if (slots.length === 1) {
        clean(() => {
          assert.equal(player.getIndex(), slots[0]); assert.equal(list.get(slots[0]), player);
          assert.equal(player.isRegistered(), true, 'normal committed removal before flag teardown');
          list.remove(player);
        });
        clean(() => assert.notEqual(list.get(slots[0]), player));
      } else if (record.attempted) clean(() => assert.equal(player.isRegistered(), false, 'supported add rollback/no foreign removal'));
      else clean(() => player.setRegistered(false)); // Unattempted, owned model fixture only.
      clean(() => core.World.unregisterPlayerPosition(player));
    }
    if (errors.length) throw new AggregateError(errors, 'Ikov house door cleanup failed');
  });
  core.TaskManager.submit = observeSubmit;
  PM.emitObjectInteraction = observeOperation;
  if (core.RegionManager.regions.size === 0) core.RegionManager.init();
  core.RegionManager.loadMapFiles(3122, 3488, false);
  const closedDef = core.CacheDefinitions.getObject(102), openDef = core.CacheDefinitions.getObject(11403);
  assert.equal(core.CacheDefinitions.getLocNames().get(38848), 'inviswall');
  assert.equal(core.CacheDefinitions.getObject(38848).clipType > 0, true, 'actual blocker has collision');
  assert.equal(core.CacheDefinitions.getLocNames().get(102), 'ikov_luciendoor');
  assert.equal(core.CacheDefinitions.getLocNames().get(11403), 'ikov_luciendoor_open');
  // LocType leaves absent/hidden menu slots sparse; compare their menu meaning.
  assert.deepEqual(Array.from(closedDef.actions, action => action ?? null), ['Open', null, null, null, null]);
  assert.deepEqual(Array.from(openDef.actions, action => action ?? null), [null, null, null, null, null], 'no invented Close menu');
  for (const key of ['models', 'types', 'recolorFrom', 'recolorTo']) assert.deepEqual(openDef[key], closedDef[key], key);
  assert.equal(closedDef.transformVarbit, -1); assert.equal(closedDef.transformVarp, -1);
  assert.equal(closedDef.transforms, undefined); assert.equal(openDef.transforms, undefined);
  assert.equal(core.CacheDefinitions.getObject(103).name, 'Closed chest');
  const at = player => [player.getLocation().getX(), player.getLocation().getY(), player.getLocation().getZ()];
  const loc = (id, x, y, area = null) => (area ? area.getObjects()
    : core.MapObjects.mapObjects.get(core.MapObjects.getHash(x, y, 0)) ?? [])
    .find(object => object.getId() === id && object.getLocation().getX() === x && object.getLocation().getY() === y
      && object.getLocation().getZ() === 0 && object.getPrivateArea() === area) ?? null;
  const geometry = object => [object.getId(), object.getLocation().getX(), object.getLocation().getY(),
    object.getLocation().getZ(), object.getType(), object.getFace()];
  assert.deepEqual(geometry(loc(102, 3122, 3488)), [102, 3122, 3488, 0, 0, 3]);
  const neighbours = [...core.MapObjects.mapObjects.values()].flat().filter(object => {
    const p = object.getLocation();
    return p.getZ() === 0 && Math.abs(p.getX() - 3122) <= 12 && Math.abs(p.getY() - 3483) <= 12
      && object !== loc(102, 3122, 3488);
  });
  const unchangedNeighbours = () => {
    for (const object of neighbours) {
      const p = object.getLocation();
      assert.ok(core.MapObjects.mapObjects.get(core.MapObjects.getHash(p.getX(), p.getY(), p.getZ()))?.includes(object),
        'unrelated actual map object retains its exact pointer');
    }
  };
  const snapshot = f => ({ items: ikovGuardianItems(f.player), banks: Array.from({ length: f.player.getBanks().length }, (_, i) =>
      f.player.getBank(i).getItems().map(item => item && item.getId() >= 0
        ? { id:item.getId(), amount:item.getAmount(), meta:structuredClone(item.getMeta()) } : null)),
    stage:f.quest.getStage(f.player), side:f.player.getAttribute('quest.temple_of_ikov.side'),
    points:f.player.getAttribute('quest.points') ?? 0, xp:f.player.getSkillManager().getSkills().getExperiences().slice() });
  const actor = (side, area = null) => {
    const f = fixture(t), player = f.player;
    const record = { player, attempted:false };
    ownedPlayers.push(record); // Own before any fallible setup/native World.add.
    player.setAttribute('bot-skip-persistence', true);
    player.setUsername(`ikovhousedoor${nextIndex}`); player.setLongUsername(core.Misc.stringToLongBigInt(player.getUsername()));
    player.getSession().setPlayer(player);
    player.setRegistered(false); record.attempted = true;
    assert.equal(core.World.getPlayers().add(player), true);
    assert.equal(core.World.getPlayers().get(player.getIndex()), player);
    player.getSession().setTurnPacketProcessor(() => f.connection.processTurnPackets());
    f.quest = require('../plugins/quests/QuestRuntime').getRegisteredQuests().find(q => q.key === 'temple_of_ikov');
    f.quest.setStage(player, 70); player.setAttribute('quest.temple_of_ikov.side', side);
    if (area) area.add(player);
    // Supplied outside doorway checkpoint only; every crossing below is native movement.
    player.setLocation(new core.Location(3122, 3488, 0)); player.setNeedsPlacement(false);
    player.setRunning(false);
    actors.push(f); f.before = snapshot(f);
    return f;
  };
  const click = async f => {
    const { ClientPacketId } = require('../dist/net/protocol/NativeClientPackets');
    const { decodeClientPackets } = require('../dist/net/protocol/ClientProtocol');
    const frame = Buffer.alloc(8), x = 3122, y = 3488, id = 102;
    frame[0] = ClientPacketId.OPLOC1; frame[1] = (x + 128) & 255; frame[2] = x >>> 8;
    frame.writeUInt16LE(y, 3); frame[6] = id >>> 8; frame[7] = (id + 128) & 255;
    const decoded = decodeClientPackets(frame);
    assert.deepEqual(decoded, [{ type:'object_option', id, x, y, clickType:1 }]);
    await f.connection.dispatch(decoded); f.connection.processTurnPackets();
  };
  const open = async f => {
    const area = f.player.getPrivateArea(), closed = loc(102, 3122, 3488, area), n = attempts.length;
    assert.ok(closed, 'exact current canonical closed door before real Open');
    assert.deepEqual(geometry(closed), [102, 3122, 3488, 0, 0, 3]);
    assert.equal(core.RegionManager.canMove(3122, 3488, 3122, 3487, 0, 1, 1, area), false, 'actual closed south edge blocks entry');
    await click(f);
    // Resolve the real queued interaction at the supplied adjacent checkpoint without
    // consuming a world tick: both subsequent timer ticks are checked explicitly.
    core.TaskManager.processWalkTo(f.player.getIndex());
    assert.equal(attempts.length, n + 1, 'exactly one reached native object producer');
    const operation = attempts.at(-1);
    assert.equal(operation.player, f.player); assert.equal(operation.object, closed);
    assert.equal(operation.objectId, 102); assert.equal(operation.option, 'open');
    console.log(JSON.stringify({ event:'ikov-house-open-attempt', id:102, x:3122, y:3488, shape:0, face:3,
      currentObjectReached:true, option:operation.option, handled:operation.result, private:area !== null }));
    const leaf = loc(11403, 3122, 3487, area);
    assert.equal(Boolean(leaf && !loc(102, 3122, 3488, area)), true, 'decoded Open replaces the actual house door with its cache open leaf');
    assert.equal(operation.result, true);
    assert.deepEqual(geometry(leaf), [11403, 3122, 3487, 0, 0, 0]);
    const blocker = loc(38848, 3122, 3488, area), timer = timers.at(-1);
    assert.ok(timer && timer.isRunning(), 'an actual native door close task was submitted');
    timerAreas.set(timer, area);
    console.log(JSON.stringify({ event:'ikov-house-pass-through-deadline', id:102, x:3122, y:3488,
      currentObjectReached:true, option:operation.option, handled:operation.result, private:area !== null,
      openLeaf:leaf.getId(), blocker:blocker?.getId() ?? null, closeTicks:timer.getDelay() }));
    assert.equal(timer.getDelay(), 2, 'the entrance closes two ticks after Open');
    assert.ok(blocker, 'the open entrance retains its collision blocker');
    assert.deepEqual(geometry(blocker), [38848, 3122, 3488, 0, 0, 3]);
    assertBlocked(area);
    assert.equal(f.player.hasFlag('movement:ignore-clipping'), true, 'only the opener gets a walk-over step');
    assert.equal(timer.getRemainingTicks(), 2, 'no deadline tick consumed by the observation');
    return { leaf, blocker, timer };
  };
  const assertBlocked = (area = null) => {
    assert.equal(core.RegionManager.canMove(3122, 3488, 3122, 3487, 0, 1, 1, area), false, 'south edge remains blocked');
    assert.equal(core.RegionManager.canMove(3122, 3487, 3122, 3488, 0, 1, 1, area), false, 'north edge remains blocked');
  };
  const restored = (timer, area = null) => {
    assert.equal(timer.isRunning(), false, 'native close task has stopped');
    assert.deepEqual(geometry(loc(102, 3122, 3488, area)), [102, 3122, 3488, 0, 0, 3]);
    assert.equal(loc(11403, 3122, 3487, area), null);
    assert.equal(loc(38848, 3122, 3488, area), null);
    assertBlocked(area);
  };
  const crossed = (f, y) => {
    assert.deepEqual(at(f.player), [3122, y, 0], 'the opener crosses using native movement, without relocation');
    assert.equal(f.player.hasFlag('movement:ignore-clipping'), false, 'clipping exemption ends on arrival');
  };
  const conserve = f => assert.deepEqual(snapshot(f), f.before, 'door use preserves full items/banks/raw XP/QP/stage/side');
  const privateCopy = () => {
    const area = new core.PrivateArea(); areas.push(area);
    // Supplied private copy of the exact observed cache object, never claimed as a retail private house.
    const copy = new core.GameObject(102, new core.Location(3122, 3488, 0), 0, 3, area);
    core.ObjectManager.register(copy, true); assert.equal(loc(102, 3122, 3488, area), copy);
    return area;
  };
  return { actor, open, click, tick, loc, geometry, restored, crossed, assertBlocked, conserve, privateCopy,
    attempts, unchangedNeighbours, timers };
}

test('Ikov house real Open walks each supplied branch over the blocker and restores after two ticks', async t => {
  const s = ikovHouseDoorScenario(t), lucien = s.actor(2), armadyl = s.actor(1);
  const { leaf, timer } = await s.open(lucien);
  // A second actor tries an ordinary clipped step while the opener's exemption is active.
  armadyl.player.getMovementQueue().addSteps(new core.Location(3122, 3487, 0));
  assert.equal(armadyl.player.hasFlag('movement:ignore-clipping'), false);
  s.tick();
  s.crossed(lucien, 3487); s.crossed(armadyl, 3488);
  assert.equal(s.loc(11403, 3122, 3487), leaf);
  assert.equal(timer.isRunning(), true); assert.equal(timer.getRemainingTicks(), 1);
  s.assertBlocked();
  const n = s.attempts.length;
  await s.click(armadyl); core.TaskManager.processWalkTo(armadyl.player.getIndex());
  assert.equal(s.attempts.length, n, 'stale closed-id packet cannot operate the blocker or leaf');
  s.tick(); s.restored(timer);
  // Both quest-side fixtures must Open for each crossing; there is no free shared gap.
  for (const [f, destination] of [[lucien, 3488], [armadyl, 3487], [armadyl, 3488]]) {
    const next = await s.open(f);
    assert.notEqual(next.timer, timer);
    s.tick(); s.crossed(f, destination);
    assert.equal(next.timer.isRunning(), true); assert.equal(next.timer.getRemainingTicks(), 1);
    s.tick(); s.restored(next.timer);
  }
  assert.equal(s.attempts.length, 4);
  s.unchangedNeighbours(); s.conserve(lucien); s.conserve(armadyl);
});

test('Ikov house public and supplied private pass-through anchors have independent two-tick deadlines', async t => {
  const s = ikovHouseDoorScenario(t), publicActor = s.actor(2), area = s.privateCopy(), privateActor = s.actor(1, area);
  const shared = await s.open(publicActor);
  s.tick(); s.crossed(publicActor, 3487);
  assert.equal(shared.timer.getRemainingTicks(), 1);
  const privateDoor = await s.open(privateActor);
  assert.notEqual(shared.timer.key, privateDoor.timer.key);
  assert.equal(s.loc(11403, 3122, 3487), shared.leaf);
  s.tick(); s.restored(shared.timer); s.crossed(privateActor, 3487);
  assert.equal(s.loc(11403, 3122, 3487, area), privateDoor.leaf);
  assert.equal(s.loc(38848, 3122, 3488, area), privateDoor.blocker);
  assert.equal(privateDoor.timer.isRunning(), true); assert.equal(privateDoor.timer.getRemainingTicks(), 1);
  s.assertBlocked(area);
  s.tick(); s.restored(privateDoor.timer, area);
  const reverse = await s.open(privateActor);
  s.tick(); s.crossed(privateActor, 3488);
  s.tick(); s.restored(reverse.timer, area);
  s.unchangedNeighbours(); s.conserve(publicActor); s.conserve(privateActor);
});

function scopedCombatDefinitionLoader(t) {
  const definitions = core.NpcDefinition.definitions, saved = new Map(definitions);
  t.after(() => {
    const sameMap = core.NpcDefinition.definitions === definitions;
    definitions.clear();
    for (const [id, definition] of saved) definitions.set(id, definition);
    core.NpcDefinition.definitions = definitions;
    assert.equal(sameMap, true, 'the loader preserves the shared definition map');
    assert.equal(definitions.size, saved.size);
    for (const [id, definition] of saved) assert.equal(definitions.get(id), definition);
  });
  const { NpcDefinitionLoader } = require('../dist/game/definition/loader/impl/NpcDefinitionLoader');
  return new NpcDefinitionLoader();
}

// The observed sequence list contains his entrance teleport as well as combat.
// This checks the loaded server role, not the rendered size of an animated model.
test('the Fire Warrior does not use his smoke-puff entrance as a defence animation', t => {
  assert.equal(scopedCombatDefinitionLoader(t).load(), true);
  const id = core.CacheDefinitions.getNpcId('ikov_firewarrior');
  assert.equal(id, 3448, 'the active cache resolves the quest actor');
  const entrance = core.CacheDefinitions.getSeqId('human_smokepuff_tele_appear');
  assert.equal(entrance, 803, 'the candidate is an entrance teleport, not a block');
  const warrior = core.NPC.create(id, new core.Location(2646, 9867, 0));
  assert.equal(warrior.getAttackAnim(), core.CacheDefinitions.getSeqId('human_caststrike_walkmerge'),
    'the cast recorded in capture 106174');
  assert.equal(warrior.getCurrentDefinition().getDeathAnim(), 836,
    'positive control: the observed death retains its role');
  assert.notEqual(warrior.getBlockAnim(), entrance, 'taking damage must not replay the entrance teleport');
  assert.equal(warrior.getBlockAnim(), -1, 'capture 106174: he plays nothing when an arrow hits him');
});

test('the animation loader preserves explicitly configured creature combat roles', t => {
  assert.equal(scopedCombatDefinitionLoader(t).load(), true);
  const mole = core.NpcDefinition.forId(5779);
  assert.deepEqual([mole.getAttackAnim(), mole.getDefenceAnim(), mole.getDeathAnim()], [3312, 3311, 3310]);
});

test('captured combat roles retain spawn-named attacks and defensive teleports',t=>{
  assert.equal(scopedCombatDefinitionLoader(t).load(), true);
  const spawn=core.NpcDefinition.forId(10),abyssal=core.NpcDefinition.forId(415);
  assert.equal(core.CacheDefinitions.getSeqName(1540),'demon_spawn_attack');
  assert.deepEqual([spawn.getAttackAnim(),spawn.getDefenceAnim(),spawn.getDeathAnim()],[1540,1542,1541],
    'a spawn word in an actual captured attack/parry/death does not erase its combat role');
  assert.equal(core.CacheDefinitions.getSeqName(2309),'abyssal_demon_teleport');
  assert.equal(abyssal.getDefenceAnim(),2309,'the capture-supported defensive blink remains a block');
});
test('an unnamed observed candidate still fills a missing role in a mixed list',t=>{
  // Inject only the legacy untyped observed-list input. The cache, resolver, configured
  // roles and resulting NpcDefinition are real; this is not a new live-capture claim.
  const unnamed=7145;
  assert.equal(core.CacheDefinitions.getSeqName(unnamed),null,'the active cache leaves this observed legacy candidate unnamed');
  const loader=scopedCombatDefinitionLoader(t),read=loader.read.bind(loader);
  t.mock.method(loader,'read',(directory,name)=>{
    if(name==='npc-animations.json')return {'3448':[unnamed,803,711,836]};
    const data=read(directory,name);
    // Without his hand-set roles, so the loader still has to infer them.
    if(name==='npc-combat-defs.json')delete data.npcs['3448'];
    return data;
  });
  assert.equal(loader.load(),true);
  const warrior=core.NpcDefinition.forId(3448);
  assert.equal(warrior.getAttackAnim(),711);assert.equal(warrior.getDeathAnim(),836);
  assert.equal(warrior.getDefenceAnim(),unnamed,'an unknown name is still eligible; a named entrance does not become a block');
});

// #7492: actual cached item/NPC options, both death consumers, and the real scene input path.
test('What Lies Below reads Rat\'s letter using its existing cache interface', async t => {
  const f = fixture(t), id = core.ItemIdentifiers.LETTER_TO_SUROK;
  f.player.getInventory().add(new core.Item(id));
  assert.ok(core.CacheDefinitions.getItem(id).inventoryActions.includes('Read'));
  await f.connection.dispatch([{ type: 'inventory_action', widgetId: 149 << 16, itemId: id,
    slot: f.player.getInventory().getSlotForItemId(id), option: 'Read' }]);
  f.connection.processTurnPackets();
  assert.equal(f.player.getInterfaceId(), 249, 'cache surok_letter1 retains its own text and script font');
  assert.equal(f.player.getInventory().getAmount(id), 1);
  assert.notEqual(f.player.getAttribute('what-lies-below:read-letter'), 1, 'this is not Surok\'s other letter');
});

async function cachedNpcTalk(f, id, t, at) {
  const npc = core.NPC.create(id, at);
  core.World.getNpcs().add(npc);
  t.after(() => { if (npc.isRegistered()) core.World.getNpcs().remove(npc); });
  f.player.setLocation(at.transform(-1, 0));
  const clickType = npc.getCurrentDefinition(f.player).getActions().indexOf('Talk-To') + 1;
  assert.ok(clickType > 0, 'control: actual cache spelling Talk-To');
  await f.connection.dispatch([{ type: 'npc_option', index: npc.getIndex(), clickType }]);
  f.connection.processTurnPackets();
  core.TaskManager.processWalkTo(f.player.getIndex());
  return npc;
}

test('Tunnel of Chaos mages play existing indexed transcripts through cached Talk-To', async t => {
  core.RegionManager.init(); core.RegionManager.loadMapFiles(3179, 5191);
  for (const id of [4164, 4165, 4166]) {
    const f = fixture(t);
    const npc = await cachedNpcTalk(f, id, t, new core.Location(3178, 5191));
    const dialogue = f.player.getDialogueManager().getCurrent();
    assert.ok(dialogue, `mage ${id} answers the real NPC option`);
    assert.ok(dialogue.getText?.() || dialogue.getOptions?.());
    assert.notEqual(dialogue.getText?.(), "Sorry, i've nothing interesting to talk about yet",
      'the existing transcript is used, not the generic placeholder');
    f.player.closeInterruptibleInterfaces();
    await f.connection.dispatch([{ type: 'npc_option', index: npc.getIndex(), clickType: 2 }]);
    f.connection.processTurnPackets();
    core.TaskManager.processWalkTo(f.player.getIndex());
    assert.equal(f.player.getDialogueManager().getCurrent(), undefined, 'an absent second option is not Talk-To');
  }
});

test('post-quest Anna gives her promised pickaxe when the statue was bypassed', async t => {
  const f = fixture(t);
  core.RegionManager.init(); core.RegionManager.loadMapFiles(3283, 3468);
  const quest = require('../plugins/quests/QuestRuntime').getRegisteredQuests().find(q => q.key === 'what_lies_below');
  quest.setStage(f.player, 150);
  await cachedNpcTalk(f, 4162, t, new core.Location(3283, 3468));
  assert.match(f.player.getDialogueManager().getCurrent().getText(), /I have a bronze pickaxe here for you!/);
  await nextLine(f);
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.BRONZE_PICKAXE), 1);
  assert.notEqual(f.player.getAttribute('what-lies-below:tunnel'), 1);
});

test('an actual Outlaw death creates one quest page and preserves ordinary loot', t => {
  new (require('../dist/game/definition/loader/impl/NpcDefinitionLoader').NpcDefinitionLoader)().load();
  const f = fixture(t);
  const quest = require('../plugins/quests/QuestRuntime').getRegisteredQuests().find(q => q.key === 'what_lies_below');
  quest.setStage(f.player, 10);
  const oldItems = new Set(core.World.getItems());
  const npc = core.NPC.create(core.NpcIdentifiers.OUTLAW, new core.Location(3118, 3474));
  core.World.getNpcs().add(npc);
  t.after(() => {
    const removals = core.World.getRemoveNPCQueue();
    for (let i = removals.length - 1; i >= 0; i--) if (removals[i] === npc) removals.splice(i, 1);
    if (npc.isRegistered()) core.World.getNpcs().remove(npc);
    const items = core.World.getItems();
    for (let i = items.length - 1; i >= 0; i--) if (!oldItems.has(items[i])) items.splice(i, 1);
  });
  npc.getCombat().addDamage(f.player, npc.getHitpoints());
  npc.setHitpoints(0); npc.process();
  for (let i = 0; i < 15; i++) { core.World.processCycle++; core.TaskManager.process(); }
  const drops = core.World.getItems().filter(item => !oldItems.has(item));
  const amount = id => drops.filter(drop => drop.getItem().getId() === id)
    .reduce((sum, drop) => sum + drop.getItem().getAmount(), 0);
  assert.equal(amount(core.ItemIdentifiers.RATS_PAPER), 1, 'quest and table must not both give a page');
  assert.equal(amount(core.ItemIdentifiers.BONES), 1, 'ordinary guaranteed loot still drops');
});

test('What Lies Below protects the scripted cure walk from native click and stop packets', async t => {
  const f = kingFight(t);
  f.player.setRunning(false); // leave a queued step during the legitimate script-owned walk
  f.king.setHitpoints(4);
  await f.operateRing();
  await f.playUntil(() => String(f.player.getDialogueManager().getCurrent()?.getText?.() ?? '').replace(/<br>/g, ' ')
    === 'You will not escape justice this time, Surok!');
  await nextLine(f);
  f.tick();
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, 'control: vulnerable window');
  const target = f.player.getMovementQueue().getDestination();
  assert.ok(target, 'the scene owns a queued path');
  const expected = [target.getX(), target.getY()];
  await f.connection.dispatch([{ type: 'interaction_stop' },
    { type: 'move', worldX: f.start.getX(), worldY: f.start.getY(), modifierFlags: 0 }]);
  f.connection.processTurnPackets();
  const after = f.player.getMovementQueue().getDestination();
  assert.deepEqual(after && [after.getX(), after.getY()], expected, 'click and stop preserve script path');
  const keyboard = { type: 'movement_input', seq: 1, dx: 1, dy: 0, rotation: 0,
    duration: 100, active: true, running: false };
  await f.connection.dispatch([keyboard]);
  f.connection.processTurnPackets();
  assert.equal(keyboard.active, false, 'keyboard control cannot take over the scene walk');
  f.tick(6);
  assert.deepEqual(f.at(), expected, 'arrival uses the mapped scene tile');
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), true);
  await f.playUntil(() => f.quest.getStage(f.player) === 140);
});
