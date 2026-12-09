// Run after `yarn build`: node --test tests/defender-of-varrock-cutscene-step.test.cjs
// Defender of Varrock: talking to Dimintheis again before completing the cutscene reaches a
// "(Cutscene begins.)" action whose id is 8eNIJz; the plugin listened for "8eNIjz" (lower-case j),
// so the cutscene never started from that conversation. The step is found here by its variant and
// text in the current npc-dialogues.json and sent through the real dialogue action event.
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, after, test } = require('node:test');
require('../dist/Server').Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager: PM } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSession } = require('../dist/net/PlayerSession');

const STAGE = 'quest.defender_of_varrock.stage';
const STAGE_LIST = 44, STAGE_CUTSCENE = 50;
let core;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  PM.loadFromDirectory(path.resolve(__dirname, '../plugins')); core = PM.getCoreApi();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function findStep(node) {
  if (Array.isArray(node)) { for (const v of node) { const r = findStep(v); if (r) return r; } return null; }
  if (!node || typeof node !== 'object') return null;
  if (node.type === 'action' && node.text === '(Cutscene begins.)') return node;
  for (const v of Object.values(node)) { const r = findStep(v); if (r) return r; }
  return null;
}

test('the cutscene step of the second Dimintheis conversation moves the quest to the cutscene', (t) => {
  const variant = require('../data/definitions/npc-dialogues.json')['Defender of Varrock']
    .variants['the-true-descendant-talking-to-dimintheis-before-completing-the-cutscene'];
  const step = findStep(variant);
  assert.ok(step?.id, 'the step is in the generated dialogue');
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel)); p.setIndex(2710); p.setUsername('dovtest');
  p.setRegistered(true); p.setLocation(new core.Location(3212, 3474, 0)); p.needsPlacement = false;
  p.setAttribute(STAGE, STAGE_LIST);
  t.after(() => { p.setRegistered(false); core.TaskManager.cancelTasks(p.getIndex()); });
  PM.emitCustomEvent('npc-dialogue:action', { player: p, step, text: step.text, stepId: step.id, handled: false });
  assert.equal(p.getAttribute(STAGE), STAGE_CUTSCENE);
});

let nextPlayer = 9100;
function character(t, stage, at = [3282, 3501, 0]) {
  const channel = { kind:'test', remoteAddress:'127.0.0.1', isOpen:()=>true, send:()=>true, close(){}, onData(){}, onError(){}, onClose(){} };
  const p = new Player(new PlayerSession(channel)); p.setIndex(nextPlayer++); p.setUsername('dov' + nextPlayer);
  p.setRegistered(true); p.setLocation(new core.Location(...at)); p.needsPlacement=false;
  p.setAttribute('defender-of-varrock:schema',4);
  require('../plugins/quests/QuestRuntime').getRegisteredQuests().find(q=>q.key==='defender_of_varrock').setStage(p,stage);
  t.after(()=>{ PM.emitPlayerLogout({player:p}); p.setRegistered(false); core.TaskManager.cancelTasks(p); });
  return p;
}
function clock(t) {
  const tasks=[];let cycle=0;
  t.mock.method(core.World,'getProcessCycle',()=>cycle);
  t.mock.method(core.TaskManager,'submit',task=>{task.setRunning(true);tasks.push(task);});
  return (n=1)=>{while(n--){cycle++;for(const task of [...tasks])if(task.isRunning())task.tick();}};
}
function operate(p,id,x,y,clickType=1){
  const object=new core.GameObject(id,new core.Location(x,y,0),10,0,null);
  const event={player:p,object,objectId:id,definition:core.ObjectDefinition.forPlayer(id,p),clickType,
    location:{x,y,z:0},sourceLocation:{x:p.getLocation().getX(),y:p.getLocation().getY(),z:0},handled:false};
  PM.emitObjectInteraction(event); return event;
}
function spawn(t,id,x,y,z=0){const api=PM.createApi('Defender gameplay tests');const npc=api.spawnNpc({id,x,y,z,wanderRadius:0});assert.ok(npc);t.after(()=>api.removeNpc(npc));return npc;}

test('#7614 Elias refuses an occupied follower slot without disappearing or overwriting the pet',t=>{
  clock(t);const p=character(t,2),messages=[];t.mock.method(p,'sendMessage',m=>messages.push(m));
  const pet=(4000<<16)|123;p.getPacketSender().sendConfig(447,pet);
  PM.emitCustomEvent('npc-dialogue:action',{player:p,stepId:'SH3bFy',handled:false});
  assert.equal(p.getAttribute('defender-of-varrock:elias-following'),undefined);
  assert.equal(p.getPacketSender().getVarp(447),pet);
  assert.equal(p.getPacketSender().getVarbit(9658),0,'Elias stays at the inn');
  assert.match(messages.join(' '),/pick up your pet/);
 });
test('#7614 Elias runs with a running player and changes back to walking',t=>{
  const tick=clock(t),p=character(t,2);
  t.mock.method(p.getMovementQueue(),'isRunToggled',()=>true);
  PM.emitCustomEvent('npc-dialogue:action',{player:p,stepId:'SH3bFy',handled:false});
  const npc=core.World.getNpcsNear(p.getLocation(),20,null).find(n=>n.getId()===12754&&n.getOwner()===p);
  assert.ok(npc);assert.equal(npc.getMovementSteps(),2);
  t.mock.method(p.getMovementQueue(),'isRunToggled',()=>false);tick();assert.equal(npc.getMovementSteps(),1);
 });
test('#7614 inspecting a real trail object plays the captured search animation',t=>{
  clock(t);core.RegionManager.init();const p=character(t,4,[3281,3515,0]);
  operate(p,50662,3280,3516);assert.equal(p.getAnimation().getId(),5216);
 });
test('#7614 list of elders opens captured interface 203 without advancing the quest',t=>{
  const p=character(t,44,[3916,4969,0]),sender=p.getPacketSender(),text=[];
  p.getInventory().add(new core.Item(28808,1));
  const original=sender.sendString.bind(sender);t.mock.method(sender,'sendString',(...args)=>{text.push(args);return original(...args);});
  const option=core.CacheDefinitions.getItem(28808).inventoryActions.indexOf('Read')+1;
  const event={player:p,itemId:28808,slot:0,item:p.getInventory().getItems()[0],clickType:option,option:'Read',handled:false};
  PM.emitItemAction(event);assert.equal(event.handled,true);assert.equal(p.getInterfaceId(),203);
  assert.ok(text.some(args=>args.some(v=>String(v).includes('Tarrlo Remanis'))));
  assert.equal(p.getAttribute(STAGE),44);
 });
test('#7614 base is multicombat; its zombies are invisible and cannot attack before the first balcony',t=>{
  core.RegionManager.init();const p=character(t,14,[3560,4552,0]),q=character(t,18,[3560,4552,0]);
  const {AreaManager}=require('../dist/game/model/areas/AreaManager');const area=AreaManager.get(p.getLocation());
  assert.equal(area.getName(),"Zemouregal's Base");assert.equal(area.isMulti(),true);
  const npc=spawn(t,12720,3562,4552);area.postEnter(npc);
  assert.equal(npc.canBeObservedBy(p),false);assert.equal(npc.canBeObservedBy(q),true);
  assert.equal(area.canAttack(npc,p),false);assert.equal(area.npcAggression(p,npc),false);
  assert.equal(area.canAttack(npc,q),null);
 });
test('#7614 golem type change resets the rubble pose before any attack lands',t=>{
  const p=character(t,34,[3023,5786,0]);core.RegionManager.init();
  const npc=spawn(t,10690,3024,5785);const e={player:p,npc,npcId:10690,clickType:1,option:'Awaken',handled:false};
  PM.emitNpcInteraction(e);assert.equal(e.handled,true);assert.equal(npc.getAnimation().getId(),8944);
  const {AreaManager}=require('../dist/game/model/areas/AreaManager');const area=AreaManager.get(p.getLocation());
  for(let i=0;i<4;i++)area.process(p);
  assert.equal(npc.getId(),10689);assert.equal(npc.getAnimation().getId(),65535);assert.equal(npc.getCombat().getTarget(),p);
 });
test('#7614 invasion zombies are hostile to guards and combat Arrav, never the ordinary town variants',()=>{
  const enemies=require('../plugins/npcs/NpcRivalries.plugin')._test.enemies;
  for(let zombie=12730;zombie<=12739;zombie++){
    assert.ok(enemies.get(zombie)?.has(12713),'guard opponent');assert.ok(enemies.get(zombie)?.has(12613),'Arrav opponent');
  }
  assert.equal(enemies.get(12720)?.has(12713)??false,false,'base zombies do not join the invasion rivalry');
 });

test('#7614 dialogue continue packets are dropped throughout both halves of the palace fade',async t=>{
  const tick=clock(t),p=character(t,28,[3203,3473,0]);
  const {ClientConnection}=require('../dist/net/NetworkBuilder');const connection=new ClientConnection(p.getSession().getChannel());connection.player=p;
  let advanced=0;
  p.getDialogueManager().startDialogues(new core.DialogueChainBuilder()
    .add(new core.NpcDialogue(0,12610,'Wait until the fade ends.'))
    .add(new core.ActionDialogue(1,{execute:()=>advanced++})));
  const group=p.getPacketSender().getChatboxGroupId();
  PM.emitCustomEvent('npc-dialogue:action',{player:p,stepId:'BebI-p',handled:false});
  for(let i=0;i<5;i++){
    await connection.dispatch([{type:'dialogue_continue',widgetId:(group<<16)|5,childIndex:-1}],true);
    assert.equal(advanced,0,`fade tick ${i}`);tick();
  }
  await connection.dispatch([{type:'dialogue_continue',widgetId:(group<<16)|5,childIndex:-1}],true);
  assert.equal(advanced,1);
});
for(const [id,x,y,stage,bit] of [[50149,3536,4571,24,2],[50150,3540,4597,28,4]])for(const west of [false,true]){
 test(`#7614 gate ${id}, ${west?'west':'east'} side opens, walks through and restores`,t=>{
  const tick=clock(t);core.RegionManager.init();
  const p=character(t,stage,[west?x-1:x,y,0]);p.setAttribute('quest.defender_of_varrock.bits',bit);
  const object=core.MapObjects.getPrivateArea(p,id,new core.Location(x,y,0));assert.ok(object,'closed gate exists');
  const destinationX=west?x:x-1;
  const from=p.getLocation().clone();
  PM.emitObjectInteraction({player:p,object,objectId:id,definition:core.ObjectDefinition.forPlayer(id,p),clickType:1,
    location:{x,y,z:0},sourceLocation:{x:from.getX(),y,z:0},handled:false});
  assert.ok(core.MapObjects.getPrivateArea(p,50147,new core.Location(x-1,y,0)),'open leaf exists');
  for(let i=0;i<3;i++){p.getMovementQueue().process();tick();}
  assert.equal(p.getLocation().getX(),destinationX);assert.equal(p.getLocation().getY(),y);
  assert.ok(core.MapObjects.getPrivateArea(p,id,new core.Location(x,y,0)),'closed leaf restored');
 });
}

test('#7614 first mist payment waits for actual gate crossing before Arrav dialogue',t=>{
  const tick=clock(t);core.RegionManager.init();const p=character(t,18,[3536,4571,0]);
  p.getInventory().adds(28805,3);
  t.mock.method(p.getDialogueManager(),'isActive',()=>false);
  operate(p,50149,3536,4571);
  assert.equal(p.getAttribute(STAGE),20);assert.equal(p.getInventory().getAmount(28805),0);
  assert.equal(p.getInventory().getAmount(28804),3);
  tick(); // the mist dialogue ends, opening the gate and queueing the walk
  tick(); // callbacks run before movement: being near the gate is not crossing it
  assert.equal(p.getAttribute(STAGE),20);assert.equal(p.getLocation().getX(),3536);
  p.getMovementQueue().process();tick();
  assert.equal(p.getLocation().getX(),3535);assert.equal(p.getAttribute(STAGE),22);
});
test('#7614 missing mist leaves the gate shut and inventory unchanged',t=>{
  clock(t);core.RegionManager.init();const p=character(t,18,[3536,4571,0]);
  p.getInventory().adds(28805,2);operate(p,50149,3536,4571);
  assert.equal(p.getAttribute(STAGE),18);assert.equal(p.getInventory().getAmount(28805),2);
  assert.ok(core.MapObjects.getPrivateArea(p,50149,new core.Location(3536,4571,0)));
  assert.equal(p.getLocation().getX(),3536);
});
test('#7614 viewer predicate cannot expose another player’s owner-only NPC',t=>{
  const p=character(t,14),q=character(t,18),api=PM.createApi('Defender visibility tests');
  const npc=api.spawnNpc({id:12720,x:3285,y:3501,z:0,owner:p,ownerOnly:true,wanderRadius:0});t.after(()=>api.removeNpc(npc));
  npc.setVisibilityPredicate(()=>true);assert.equal(npc.canBeObservedBy(p),true);assert.equal(npc.canBeObservedBy(q),false);
  npc.setVisibilityPredicate(()=>false);assert.equal(npc.canBeObservedBy(p),false);
});
