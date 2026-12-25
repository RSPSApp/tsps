// Split over three files (this one, -feast-pandemonium and -lost-tribe-ikov): together they need over 1.5 GB of heap.
const assert = require('node:assert/strict');
const { before, after, test } = require('node:test');
const {
  startServer, stopServer, fixture, choose, request, hansOp, nextLine, kingFight,
} = require('./helpers/npc-dialogue-event-entrypoints.cjs');
const { PluginManager: PM } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSession } = require('../dist/net/PlayerSession');
const { ClientConnection } = require('../dist/net/NetworkBuilder');
const { MultiChatboxPrompt } = require('../dist/game/model/menu/MultiChatboxPrompt');
let core, cookId;
before(async () => { ({ core, cookId } = await startServer()); });
after(stopServer);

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
    const dropped = id => core.World.getItems().filter(item => item.getOwner() === f.player.getUsername() && item.getItem().getId() === id).length;
    for (let i=0;i<80 && dropped(core.ItemIdentifiers.BIG_BONES)===0;i++) core.TaskManager.process();
    assert.equal(dropped(f.key),1,'the real death task puts the one key on the floor');
    assert.equal(f.player.getInventory().getAmount(f.key),0);
    assert.ok(dropped(core.ItemIdentifiers.BIG_BONES) > 0,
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

test('What Lies Below: at 4 hitpoints the ring seals Surok without a hint, kept through a logout', async t => {
  const f = kingFight(t), { player, quest, king } = f;
  king.setHitpoints(7);
  f.hit(3);
  assert.equal(king.getHitpoints(), 4);
  assert.equal(f.summonHints(), 0, 'the hint comes with the attack that leaves him on 1');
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
  player.appendDeath(); advanceDig(f, 3);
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

for (const [first, names] of [[1, ['white berries', 'a Mort Myre pear', 'a Mort Myre stem']],
  [29, ['a kingworm', 'snape grass', 'a lime']]]) {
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
