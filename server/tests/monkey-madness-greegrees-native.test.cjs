// Run after yarn build: node --test --test-concurrency=1 tests/monkey-madness-greegrees-native.test.cjs
// Real inputs/cache/inventory/quest hooks at seeded checkpoints; no natural quest,
// rendered client, retail cadence or paid-exchange capture claim.
process.env.DISABLE_PLAYER_BOTS = '1';
const assert = require('node:assert/strict'), path = require('node:path'), fs = require('node:fs');
const { before, after, test, mock } = require('node:test');
require('../dist/Server').Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager: PM } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSession } = require('../dist/net/PlayerSession');
const { ClientConnection } = require('../dist/net/NetworkBuilder');
const { MultiChatboxPrompt } = require('../dist/game/model/menu/MultiChatboxPrompt');
const { PlayerSave } = require('../dist/game/entity/impl/player/persistence/PlayerSave');
const { MAIN_PROFILE } = require('../dist/game/entity/impl/player/persistence/PlayerProfile');
let core, mm1, mm2, tunnel, stronghold, crashSite, serial=0;
const spawned = [], errors = [], tasks = new Set();
const dialogueTraces = new WeakMap();
let originalError, originalSubmit;
const variants = [[3179,4024],[3180,4025],[3181,4026],[3182,4027],[3185,4029],[3186,4030],[3183,4031],[3166,4031],[4034,4028]];
const GARKOR = 'quest.monkey_madness_i.garkor-asked';
const DEMON = 'quest.monkey_madness_i.demon-killed';
before(async () => {
  originalError = console.error;
  console.error = (...args) => { errors.push(args.map(String).join(' ')); originalError(...args); };
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  const worldConfig = require('../dist/game/definition/WorldDefinition'), readConfig = worldConfig.readWorldConfig;
  const config = mock.method(worldConfig, 'readWorldConfig', (...args) => {
    const actual = readConfig(...args);
    return { ...actual, plugins: { ...actual.plugins, WorldAdmin: false } };
  });
  PM.loadFromDirectory(path.resolve(__dirname, '../plugins')); core = PM.getCoreApi();
  originalSubmit = core.TaskManager.submit;
  core.TaskManager.submit = function(task, ...args) { tasks.add(task); return originalSubmit.call(this,task,...args); };
  core.RegionManager.init();
  for (const [x,y] of [[2804,9145],[2383,3509],[2808,9200],[3055,5484],[2026,5610]]) core.RegionManager.loadMapFiles(x,y);
  PM.emitServerStartup({});
  config.mock.restore();
  const observation = PM.createApi('GreegreeNativeDialogueObservation');
  observation.onCustomEvent('npc-dialogue:action', observePostquestAction);
  const quests = require('../plugins/quests/QuestRuntime').getRegisteredQuests();
  mm1 = quests.find(q => q.key === 'monkey_madness_i'); mm2 = quests.find(q => q.key === 'monkey_madness_ii');
  assert.ok(mm1 && mm2);
  const objects = [
    ['mm_small_ninja_monkey_bones',3179],['mm_medium_ninja_monkey_bones',3180],
    ['mm_normal_gorilla_monkey_bones',3181],['mm_bearded_gorilla_monkey_bones',3182],
    ['mm_normal_monkey_bones',3183],['mm_small_zombie_monkey_bones',3185],
    ['mm_large_zombie_monkey_bones',3186],['tbwt_monkey_corpse',3166],['mm_ancient_monkey_skull',4034],
    ['mm_monkey_talisman',4023],['mm_amulet_of_monkey_speak',4021],['mm_sigil',4035],
    ['mm_monkey_greegree_for_small_ninja_monkey',4024],
    ['mm_monkey_greegree_for_medium_ninja_monkey',4025],['mm_monkey_greegree_for_normal_gorilla',4026],
    ['mm_monkey_greegree_for_bearded_gorilla',4027],['mm_monkey_greegree_for_ancient_monkey_skull',4028],
    ['mm_monkey_greegree_for_small_zombie_monkey',4029],['mm_monkey_greegree_for_large_zombie_monkey',4030],
    ['mm_monkey_greegree_for_normal_monkey',4031],['mm2_kruk_remains',19523],['mm2_kruk_greegree',19525],
  ];
  for(const [name,id] of objects){assert.equal(core.CacheDefinitions.getObjId(name),id,name);assert.equal(core.ItemDefinition.forId(id).isNoted(),false);}
  assert.equal(core.ItemDefinition.forId(3184).isNoted(),true);
  assert.equal(core.ItemDefinition.forId(3184).getNoteId(),3183);

  const data = JSON.parse(fs.readFileSync(path.resolve(__dirname,'../data/definitions/npc-spawns.json')));
  function worldNpc(id,x,y,z) {
    assert.ok(data.some(row => row.id===id && row.x===x && row.y===y && row.level===z), 'canonical world spawn row');
    const existing = [...core.World.getNpcs()].find(n => n?.getId()===id && n.getLocation().getX()===x && n.getLocation().getY()===y);
    if (existing) return existing;
    const n=PM.spawnNpc({id,x,y,z,wanderRadius:0}); assert.ok(n); spawned.push(n); return n;
  }
  tunnel=worldNpc(7193,2804,9145,0); stronghold=worldNpc(7194,2383,3509,1); crashSite=worldNpc(1458,2026,5610,0);
});
after(() => {
  try {
    for (const n of spawned) if(n.isRegistered()) PM.removeNpc(n);
    PM.emitServerShutdown({});
    for(const task of tasks) if(task.isRunning()) task.stop();
    assert.deepEqual(errors, [], 'no swallowed plugin/runtime errors');
  } finally { console.error=originalError; if(core) core.TaskManager.submit=originalSubmit; }
});
function actor(t,stage=9,mm2stage=0,npc=tunnel) {
  const ch={kind:'test',remoteAddress:'127.0.0.1',isOpen:()=>true,send:()=>true,close(){},onData(){},onError(){},onClose(){}};
  const session=new PlayerSession(ch),p=new Player(session),c=new ClientConnection(ch);
  c.player=p; session.setPlayer(p); session.setTurnPacketProcessor(()=>c.processTurnPackets());
  p.setUsername('gg'+(Date.now()%1000000)+(++serial)); p.setLongUsername(core.Misc.stringToLongBigInt(p.getUsername()));
  p.setAttribute('bot-skip-persistence',true); assert.equal(core.World.getPlayers().add(p),true);
  t.after(()=>{
    const index=p.getIndex();
    PM.emitPlayerDisconnect({player:p,username:p.getUsername()});PM.emitPlayerLogout({player:p,username:p.getUsername()});
    p.closeInterruptibleInterfaces(); p.getMovementQueue().reset();p.getMovementQueue().walkToReset();
    core.TaskManager.cancelTasks(p);core.TaskManager.cancelTasks(index);core.World.getPlayers().remove(p);
    assert.equal(p.isRegistered(),false);assert.equal(core.TaskManager.hasActiveTask(p),false);assert.equal(core.TaskManager.hasActiveTask(index),false);
  });
  mm1.setStage(p,stage); mm2.setStage(p,mm2stage); p.setAttribute(GARKOR,true);
  const pos=npc.getLocation();p.moveTo(new core.Location(pos.getX()+1,pos.getY(),pos.getZ()));settlePlacement(p);
  assert.equal(core.RegionManager.blocked(p.getLocation(),null),false,'ordinary standing tile is walkable');
  assert.equal(p.getProfile(),MAIN_PROFILE); assert.equal(p.getPrivateArea(),null); assert.ok(p.getHitpoints()>0);
  assert.equal(p.busy(),false); assert.equal(p.isRegistered(),true);
  const messages=[],send=p.sendMessage.bind(p);p.sendMessage=s=>{messages.push(s);return send(s);};

  return {p,c,npc,messages};
}
function amount(f,id){return f.p.getInventory().getAmount(id);}
function add(f,id,n=1){f.p.getInventory().add(new core.Item(id,n),true);assert.ok(amount(f,id)>=n);}
function position(f){const l=f.p.getLocation();return [l.getX(),l.getY(),l.getZ()];}
function turn(){core.World.process();}
function settlePlacement(player){
  assert.equal(player.isRegistered(),true);
  assert.equal(player.isNeedsPlacement(),true,'placement starts pending after real move/login');
  const start=core.World.getProcessCycle();
  for(let i=0;i<4 && player.isNeedsPlacement();i++)turn();
  assert.ok(core.World.getProcessCycle()>start,'ordinary World update ran');
  assert.equal(player.isRegistered(),true,'player remains registered through update');
  assert.equal(player.isNeedsPlacement(),false,'World naturally clears placement before input');
}
async function input(f,packet){await f.c.dispatch([packet]);for(let i=0;i<4;i++)turn();}
function current(f){return f.p.getDialogueManager().getCurrent();}
function options(f){return MultiChatboxPrompt.getPending(f.p)?.options ?? current(f)?.getOptions?.() ?? [];}
function text(f){return current(f)?.getText?.()?.replace(/\s+/g,' ') ?? '';}
async function advance(f){
  assert.ok(!options(f).length,'explicit option selection required');
  // The cutscene holds the conversation behind its curtain.
  for(let i=0;i<20 && f.p.getPacketSender().getChatboxGroupId()<=0;i++)turn();
  if(!f.p.getDialogueManager().isActive())return; // it ended behind the closed chatbox (a refusal after Zooknock's pause)
  const group=f.p.getPacketSender().getChatboxGroupId(); assert.ok(group>0,JSON.stringify({group,text:text(f),kruk:amount(f,19525),trace:dialogueTraces.get(f.p)??[]}));
  const component = {193:0,229:4,11:4,217:5,231:5}[group];
  assert.ok(Number.isInteger(component),`known native Continue component for group ${group}`);
  await input(f,{type:'dialogue_continue',widgetId:(group<<16)|component,childIndex:group===193?0:-1});
}
async function drain(f,max=160){for(let i=0;i<max && f.p.getDialogueManager().isActive();i++){assert.equal(options(f).length,0,'unexpected menu while draining');await advance(f);}assert.equal(f.p.getDialogueManager().isActive(),false,'dialogue finished within bound');for(let i=0;i<20 && f.p.getPrivateArea();i++)turn();assert.equal(f.p.getPrivateArea(),null,'back from the cutscene');assert.equal(options(f).length,0,'no unexpected remaining menu');}
/** Plays on to the box that shows the item, and leaves it open. */
async function toBox(f,id){
  for(let i=0;i<60&&current(f)?.getItemId?.()!==id;i++){if(f.p.getPacketSender().getChatboxGroupId()>0)await advance(f);else turn();}
  assert.equal(current(f)?.getItemId?.(),id,'the box shows it');
}
async function choose(f,label){const opts=options(f),n=opts.findIndex(o=>(typeof o==='string'?o:o.getText?.() ?? o.text)===label);assert.ok(n>=0,`ordinary option ${label}; current text=${text(f)} options=${JSON.stringify(opts)}`);await input(f,{type:'dialogue_continue',widgetId:(219<<16)|1,childIndex:n+1});}
async function talk(f){
  const d=f.npc.getCurrentDefinition(f.p);assert.ok(d);assert.equal(d.getName(),'Zooknock');const op=d.getActions().indexOf('Talk-to')+1;assert.ok(op>0);
  assert.equal(f.p.isNeedsPlacement(),false);let reached=0;const emit=PM.emitNpcInteraction;
  PM.emitNpcInteraction=function(e){if(e.player===f.p){reached++;assert.equal(e.npc,f.npc);assert.equal(e.npcId,d.getId());assert.equal(e.clickType,op);}return emit.call(this,e);};
  try{await input(f,{type:'npc_option',index:f.npc.getIndex(),clickType:op});assert.equal(reached,1,'ordinary NPC input reaches exact resolved actor once');}finally{PM.emitNpcInteraction=emit;}
}
async function request(f,yes=true){
  await talk(f);assert.ok(options(f).length>0,'repeat Talk-to opens the material-request menu without teleport');
  await choose(f,'Can you make another monkey talisman?');
  for(let i=0;i<8 && !options(f).length;i++)await advance(f);
  await choose(f,yes?'Yes':'No');await drain(f);
}
async function use(f,id){
  const inv=f.p.getInventory(),slot=inv.getSlotForItemId(id),item=inv.getItems()[slot];assert.ok(slot>=0);assert.equal(item.getId(),id);
  assert.equal(f.p.isNeedsPlacement(),false);let reached=0;const emit=PM.emitItemOnNpc;
  PM.emitItemOnNpc=function(e){if(e.player===f.p){reached++;assert.equal(e.target,f.npc);assert.equal(e.npcId,f.npc.getContentId(f.p));assert.equal(e.item,item);assert.equal(e.slot,slot);assert.equal(e.itemId,id);}return emit.call(this,e);};
  try{await input(f,{type:'item_on_npc',targetIndex:f.npc.getIndex(),itemId:id,slot,widgetId:149<<16});assert.equal(reached,1,'ordinary item input reaches exact actor and physical selected slot once');}finally{PM.emitItemOnNpc=emit;}
}
async function exchange(f,remains,talismanFirst=false){await use(f,talismanFirst?4023:remains);await drain(f);await use(f,talismanFirst?remains:4023);await drain(f);}

// Existing unaffected positive is reached through the same real actor/input machinery.
test('control: MM2 stage66 Talk-to still consumes paw/talisman once and advances70',async t=>{
  const f=actor(t,9,66);assert.equal(tunnel.getContentId(f.p),7170);add(f,19523);add(f,4023);await talk(f);
  assert.equal(amount(f,19525),1);assert.equal(amount(f,19523),0);assert.equal(amount(f,4023),0);assert.equal(mm2.getStage(f.p),70);
  await talk(f);assert.equal(amount(f,19525),1);f.p.closeInterruptibleInterfaces();
});
test('completed MM1 with demon-killed flag opens ordinary repeat menu rather than teleporting',async t=>{
  const f=actor(t);f.p.setAttribute(DEMON,true);const start=position(f);add(f,3179);add(f,4023);await request(f);await exchange(f,3179);
  assert.deepEqual(position(f),start);assert.equal(amount(f,4024),1);assert.equal(mm1.getStage(f.p),9);
});
for(const [remains,product] of variants)for(const talismanFirst of [false,true])test(`repeat exact ${remains}->${product}, ${talismanFirst?'talisman':'remains'} first`,async t=>{
  const f=actor(t);assert.equal(tunnel.getContentId(f.p),7170);add(f,remains);add(f,4023);const start=position(f);
  await request(f);await use(f,talismanFirst?4023:remains);await drain(f);await use(f,talismanFirst?remains:4023);
  await toBox(f,product);assert.equal(amount(f,product),0,'but it comes at the end of the talk');await drain(f);
  assert.equal(amount(f,remains),0);assert.equal(amount(f,4023),0);assert.equal(amount(f,product),1);assert.deepEqual(position(f),start);assert.equal(mm1.getStage(f.p),9);
});
test('permission is per pair; exact selected variant among different carried bones; repeated same output is paid',async t=>{
  const f=actor(t);for(const [r]of variants)add(f,r);add(f,4023,3);
  await use(f,3186);await drain(f);assert.equal(amount(f,3186),1);assert.ok(f.messages.some(s=>/Ask Zooknock/.test(s)));
  await request(f);await exchange(f,3186);assert.equal(amount(f,4030),1);assert.equal(amount(f,3183),1);assert.equal(amount(f,3179),1);assert.equal(amount(f,4023),2);
  add(f,3186);await use(f,3186);await drain(f);assert.equal(amount(f,3186),1);assert.equal(amount(f,4030),1);
  await request(f);await exchange(f,3186);assert.equal(amount(f,4030),2);assert.equal(amount(f,4023),1);
});
test('No, close, noted and unrelated items cannot consume a pair; full bag still exchanges inputs for output',async t=>{
  const f=actor(t);add(f,3179);add(f,4023);add(f,3184);add(f,995,1);
  await request(f,false);await use(f,3179);await drain(f);assert.equal(amount(f,3179),1);
  await request(f);await use(f,3184);await use(f,995);assert.equal(amount(f,3184),1);assert.equal(amount(f,995),1);assert.ok(f.messages.some(s=>/unnoted/.test(s)));
  while(f.p.getInventory().getFreeSlots()>0)add(f,1511);
  await exchange(f,3179);assert.equal(amount(f,4024),1);assert.equal(amount(f,4023),0);assert.equal(amount(f,3184),1);
});
for(const first of [3179,4023])test(`partial ${first} handover survives close/save/logout/login and completes once`,async t=>{
  const f=actor(t);add(f,3179);add(f,4023);await request(f);await use(f,first);
  assert.ok(f.p.getDialogueManager().isActive());await input(f,{type:'interface_close'});
  assert.equal(f.p.getDialogueManager().isActive(),false);
  assert.equal(amount(f,first),0,'the first item leaves the pack as it is handed over');assert.equal(amount(f,first===3179?4023:3179),1);
  f.p.closeInterruptibleInterfaces();const saved=PlayerSave.fromPlayer(f.p);PM.emitPlayerLogout({player:f.p,username:f.p.getUsername()});
  const g=actor(t);saved.applyToPlayer(g.p);g.p.onLogin();PM.emitPlayerLogin({player:g.p,username:g.p.getUsername(),isNewAccount:false});settlePlacement(g.p);
  await use(g,first===3179?4023:3179);await drain(g);assert.equal(amount(g,4024),1);assert.equal(amount(g,3179),0);assert.equal(amount(g,4023),0);
  await input(g,{type:'dialogue_continue',widgetId:(193<<16)|0,childIndex:0});assert.equal(amount(g,4024),1);
});
test('items handed over are held by Zooknock: the spell completes once and charges nothing more',async t=>{
  const f=actor(t);add(f,3179);add(f,4023);await request(f);await use(f,3179);await drain(f);
  assert.equal(amount(f,3179),0,'the remains leave with their box');assert.equal(amount(f,4023),1);
  add(f,3179);await use(f,4023);assert.equal(current(f)?.getItemId?.(),4023,'the second item has its own hand-over box');assert.equal(amount(f,4023),0);
  await drain(f);assert.equal(amount(f,4024),1);assert.equal(amount(f,4023),0);assert.equal(amount(f,3179),1,'a second set of remains is not taken');
});
for(const first of [3183,4023])test(`initial MM1 both-order/restarted scene ${first} retains inputs or earned output and progresses once`,async t=>{
  const f=actor(t,7);add(f,3183);add(f,4023);await use(f,first);await drain(f);assert.equal(amount(f,first),0);assert.equal(amount(f,first===3183?4023:3183),1);
  await use(f,first===3183?4023:3183);assert.ok(f.p.getDialogueManager().isActive());
  await input(f,{type:'interface_close'});await talk(f);assert.ok(f.p.getDialogueManager().isActive());
  // Continue until the real hand-back item statement, then interrupt the story: the greegree is still owed.
  await toBox(f,4031);assert.equal(amount(f,4031),0);assert.equal(amount(f,3183),0);assert.equal(amount(f,4023),0);assert.equal(mm1.getStage(f.p),7);
  const saved=PlayerSave.fromPlayer(f.p);PM.emitPlayerLogout({player:f.p,username:f.p.getUsername()});
  const g=actor(t,7);saved.applyToPlayer(g.p);g.p.onLogin();PM.emitPlayerLogin({player:g.p,username:g.p.getUsername(),isNewAccount:false});settlePlacement(g.p);
  await talk(g);await drain(g);assert.equal(amount(g,4031),1);assert.equal(mm1.getStage(g.p),8);
});
test('a greegree still owed after Monkey Madness II is handed over at the Stronghold, once',async t=>{
  const f=actor(t);add(f,4034);add(f,4023);await request(f);await use(f,4034);await drain(f);await use(f,4023);
  await toBox(f,4028);await input(f,{type:'interface_close'});assert.equal(amount(f,4028),0);
  mm2.setStage(f.p,195);f.npc=stronghold;const at=stronghold.getLocation();f.p.moveTo(new core.Location(at.getX()+1,at.getY(),at.getZ()));settlePlacement(f.p);
  await talk(f);assert.equal(current(f)?.getItemId?.(),4028);await drain(f);assert.equal(amount(f,4028),1);
  await talk(f);assert.match(text(f),/Good day/);assert.equal(amount(f,4028),1);f.p.closeInterruptibleInterfaces();
});
test('legacy consumed initial credits recover with a full bag refusal and no guessed refund or duplicate reward',async t=>{
  const f=actor(t,7);f.p.setAttribute('quest.monkey_madness_i.talisman-given',true);f.p.setAttribute('quest.monkey_madness_i.remains-given',true);
  while(f.p.getInventory().getFreeSlots()>0)add(f,1511);await talk(f);await drain(f);assert.equal(amount(f,4031),0);assert.ok(f.messages.some(s=>/free inventory slot/.test(s)));
  f.p.getInventory().deleteNumber(1511,1);await talk(f);await drain(f);assert.equal(amount(f,4031),1);assert.equal(mm1.getStage(f.p),8);assert.equal(amount(f,3183),0);assert.equal(amount(f,4023),0);
});
test('bystander and malformed/replayed item packets cannot consume another player offers',async t=>{
  const f=actor(t),g=actor(t);add(f,3179);add(f,4023);add(g,3181);add(g,4023);await request(f);await use(f,3179);await drain(f);
  await use(g,3181);await drain(g);assert.equal(amount(g,3181),1);
  await input(g,{type:'item_on_npc',targetIndex:tunnel.getIndex(),itemId:3179,slot:0,widgetId:149<<16});
  assert.equal(amount(f,3179),0);assert.equal(amount(f,4023),1);assert.equal(amount(g,3181),1);await use(f,4023);await drain(f);assert.equal(amount(f,4024),1);assert.equal(amount(g,4026),0);
});
for(const store of ['carried','banked','equipped'])test(`MM2 stage70 existing ${store} Kruk yields paid repeat without granting replacement`,async t=>{
  const f=actor(t,9,70);if(store==='banked')f.p.getBank(0).add(new core.Item(19525),false);else if(store==='equipped')f.p.getEquipment().setItem(core.Equipment.WEAPON_SLOT,new core.Item(19525));else add(f,19525);
  add(f,3181);add(f,4023);await request(f);await exchange(f,3181);assert.equal(amount(f,4026),1);assert.equal(mm2.getStage(f.p),70);assert.equal(amount(f,19525),store==='carried'?1:0);
});
test('MM2 missing Kruk replacement and postquest stronghold page retain ownership over item and Talk routes',async t=>{
  const f=actor(t,9,70);add(f,3179);add(f,4023);await use(f,3179);assert.equal(amount(f,3179),1);await talk(f);assert.equal(amount(f,19525),1);assert.equal(amount(f,4023),1);
  const g=actor(t,9,195,stronghold);const trace=tracePostquest(g,t);assert.equal(stronghold.getContentId(g.p),7171);add(g,4023);await use(g,4023);assert.equal(amount(g,4023),1);await talk(g);assert.match(text(g),/Good day/);
  for(let i=0;i<8&&!options(g).length;i++)await advance(g);await choose(g,'Monkey talisman.');for(let i=0;i<12&&!options(g).length;i++)await advance(g);await choose(g,'Large ninja.');
  for(let i=0;i<12&&amount(g,19525)===0;i++)await advance(g);assert.equal(amount(g,19525),1);assert.equal(amount(g,4023),1);
  assert.ok(trace.some(e=>e.type==='condition' && e.id==='mmr4it' && e.answer===false));
  assert.ok(trace.some(e=>e.type==='action' && e.id==='l9BRxu' && e.itemCount===1));
});
test('MM2 stage170 aftermath with existing Kruk retains Talk authority and does not accept paid materials',async t=>{
  // The tunnel's Zooknock is gone by now: he stands at the crash site until the king is told.
  const f=actor(t,9,170,crashSite);add(f,19525);add(f,3179);add(f,4023);await use(f,3179);assert.equal(amount(f,3179),1);await talk(f);
  assert.ok(f.p.getDialogueManager().isActive());assert.equal(options(f).includes('Can you make another monkey talisman?'),false);assert.equal(amount(f,4023),1);assert.equal(mm2.getStage(f.p),170);
  f.p.closeInterruptibleInterfaces();
});
test('inventory slot replacement during ordinary item approach invalidates the offer',async t=>{
  const f=actor(t);add(f,3179);add(f,4023);await request(f);
  const slot=f.p.getInventory().getSlotForItemId(3179);
  // Queue the actual ordinary input, change the selected physical item before
  // the player's next turn, then let World perform admission and approach.
  await f.c.dispatch([{type:'item_on_npc',targetIndex:tunnel.getIndex(),itemId:3179,slot,widgetId:149<<16}]);
  f.p.getInventory().setItem(slot,new core.Item(3181));for(let i=0;i<6;i++)turn();
  await use(f,4023);await drain(f);assert.equal(amount(f,4024),0);assert.equal(amount(f,4026),0);assert.equal(amount(f,3181),1);assert.equal(amount(f,4023),0,'the talisman alone is handed over');
});
test('initial ninja refusal leaves both materials untouched and ordinary initial remains still work',async t=>{
  const f=actor(t,7);add(f,3179);add(f,3183);add(f,4023);await use(f,3179);await drain(f);assert.equal(amount(f,3179),1);assert.equal(amount(f,4023),1);assert.ok(f.messages.some(s=>/first greegree/.test(s)));
  await exchange(f,3183);assert.equal(amount(f,4031),1);assert.equal(amount(f,3179),1);assert.equal(mm1.getStage(f.p),8);
});
test('closing the second-material dialogue before handback keeps the handed items and Talk resumes the same offer',async t=>{
  const f=actor(t);add(f,3180);add(f,4023);await request(f);await use(f,3180);await drain(f);await use(f,4023);
  assert.equal(amount(f,4025),0);await input(f,{type:'interface_close'});assert.equal(f.p.getDialogueManager().isActive(),false);
  assert.equal(amount(f,3180),0);assert.equal(amount(f,4023),0);await talk(f);await drain(f);assert.equal(amount(f,4025),1);assert.equal(amount(f,3180),0);assert.equal(amount(f,4023),0);
});
test('closing a permission confirmation before its reply is continued cannot grant an unconfirmed exchange',async t=>{
  const f=actor(t);add(f,3179);add(f,4023);await talk(f);await choose(f,'Can you make another monkey talisman?');
  for(let i=0;i<8&&!options(f).length;i++)await advance(f);await choose(f,'Yes');
  await input(f,{type:'interface_close'});await use(f,3179);await drain(f);await use(f,4023);await drain(f);
  assert.equal(amount(f,4024),0);assert.equal(amount(f,3179),1);assert.equal(amount(f,4023),1);await request(f);await exchange(f,3179);assert.equal(amount(f,4024),1);
});

function observePostquestAction(e){
  const trace=dialogueTraces.get(e.player);
  if(trace && e.npcId===7171)trace.push({type:'action',id:e.stepId,kind:e.kind,itemCount:e.player.getInventory().getAmount(19525)});
}
function tracePostquest(f,t){
  const trace=[];dialogueTraces.set(f.p,trace);const original=PM.emitNpcDialogueCondition;
  PM.emitNpcDialogueCondition=function(e){const answer=original.call(this,e);if(e.player===f.p)trace.push({type:'condition',id:e.stepId,answer});return answer;};
  t.after(()=>{PM.emitNpcDialogueCondition=original;console.log('POSTQUEST_TRACE '+JSON.stringify(trace));});return trace;
}
const reclaims=[
  [4024,['Monkey talisman.','Small ninja.']], [4025,['Monkey talisman.','Medium ninja.']],
  [19525,['Monkey talisman.','Large ninja.']], [4029,['Monkey talisman.','Next.','Small zombie.']],
  [4030,['Monkey talisman.','Next.','Large zombie.']], [4026,['Monkey talisman.','Next.','Next.','Gorilla.']],
  [4027,['Monkey talisman.','Next.','Next.','Bearded gorilla.']], [4031,['Monkey talisman.','Next.','Next.','Karamjan monkey.']],
  [4021,['Monkeyspeak amulet.']], [4035,['10th squad sigil.']],
];
async function selectReclaim(f,path){
  await talk(f);
  for(const label of path){for(let i=0;i<20&&!options(f).length;i++)await advance(f);await choose(f,label);}
}
async function receiveReclaim(f,id){
  for(let i=0;i<20&&amount(f,id)===0;i++)await advance(f);
  assert.equal(amount(f,id),1,'canonical handout actually gives the requested item');
  assert.equal(current(f)?.getItemId?.(),id,'actual item statement presents that output');
}
for(const [id,path]of reclaims)test(`post-MM2 canonical reclaim ${id} requires no materials and rejects a carried duplicate`,async t=>{
  const f=actor(t,9,195,stronghold);add(f,4023);await selectReclaim(f,path);await receiveReclaim(f,id);assert.equal(amount(f,4023),1);
  await input(f,{type:'interface_close'});await selectReclaim(f,path);await drain(f);
  assert.equal(amount(f,id),1);assert.equal(amount(f,4023),1);assert.equal(mm2.getStage(f.p),195);
});
test('postquest banked duplicate guards include later bank tabs',async t=>{
  const f=actor(t,9,195,stronghold);f.p.getBank(4).add(new core.Item(4024),false);assert.equal(f.p.getBank(4).getAmount(4024),1);
  await selectReclaim(f,reclaims[0][1]);await drain(f);assert.equal(amount(f,4024),0);assert.equal(f.p.getBank(4).getAmount(4024),1);
});
test('full postquest inventory refuses without charging materials and recovers after space is made',async t=>{
  const f=actor(t,9,195,stronghold);add(f,4023);while(f.p.getInventory().getFreeSlots()>0)add(f,1511);
  await selectReclaim(f,reclaims[0][1]);await drain(f);assert.equal(amount(f,4024),0);assert.equal(amount(f,4023),1);assert.ok(f.messages.some(s=>/free inventory slot/.test(s)));
  f.p.getInventory().deleteNumber(1511,1);await selectReclaim(f,reclaims[0][1]);await receiveReclaim(f,4024);assert.equal(amount(f,4023),1);
});
test('postquest duplicate condition rechecks an item received while the player reply is still open',async t=>{
  const f=actor(t,9,195,stronghold);await selectReclaim(f,reclaims[0][1]);add(f,4024);await drain(f);assert.equal(amount(f,4024),1);
});

test('initial MM1 tunnel amulet materials use ordinary 7170 input and return the enchanted bar and mould',async t=>{
  const f=actor(t,7);assert.equal(tunnel.getContentId(f.p),7170);
  const I=core.ItemIdentifiers;
  for(const id of [I.MONKEY_DENTURES,I.MAMULET_MOULD,I.GOLD_BAR])add(f,id);
  await use(f,I.MONKEY_DENTURES);await drain(f);
  assert.equal(amount(f,I.MONKEY_DENTURES),0);
  assert.equal(f.p.getAttribute('quest.monkey_madness_i.dentures-given'),true);
  await use(f,I.MAMULET_MOULD);await drain(f);
  assert.equal(amount(f,I.MAMULET_MOULD),0);
  assert.equal(f.p.getAttribute('quest.monkey_madness_i.mould-given'),true);
  await use(f,I.GOLD_BAR);await drain(f);
  assert.equal(amount(f,I.GOLD_BAR),0);
  assert.equal(amount(f,I.ENCHANTED_BAR),1);
  assert.equal(amount(f,I.MAMULET_MOULD),1);
  assert.equal(amount(f,I.KARAMJAN_MONKEY_GREEGREE),0);
  assert.equal(mm1.getStage(f.p),7);
});

for (const greegree of [4029,4030]) test(`RFD hot-coal crack retains zombie ${greegree} through cooking, bootstrap and exit`,async t=>{
  const f=actor(t),I=core.ItemIdentifiers;
  const rfd=require('../plugins/quests/QuestRuntime').getRegisteredQuests().find(q=>q.key==='recipe_for_disaster');
  rfd.setStage(f.p,4);f.p.setAttribute('recipe-for-disaster:awowogei-stage',30);
  f.p.getSkillManager().setMaxLevels(core.Skill.COOKING,99);f.p.getSkillManager().setCurrentLevel(core.Skill.COOKING,99,false);
  f.p.moveTo(new core.Location(2804,9199));settlePlacement(f.p);f.c.sendPlayerBootstrap();
  add(f,greegree);add(f,I.RAW_STUFFED_SNAKE);
  const slot=f.p.getInventory().getSlotForItemId(greegree),wear=core.CacheDefinitions.getItem(greegree).inventoryActions.indexOf('Hold');assert.ok(wear>=0);
  await input(f,{type:'widget_action',widgetId:149<<16,groupId:149,childId:0,slot,itemId:greegree,buttonNum:[2,3,4,6,7][wear]});
  const form=greegree===4029?'small-zombie-monkey':'large-zombie-monkey';
  assert.equal(f.p.getAttribute('greegrees:form'),form);
  await input(f,{type:'object_option',id:16061,x:2805,y:9199,clickType:1});
  for(let n=0;n<10 && position(f)[0]!==3068;n++)turn();
  // RFD-KingAwowogei tick 4408: through the gap at the coals' east end.
  assert.deepEqual(position(f),[3068,5485,0],'native crack entry reaches the actual RFD room');
  assert.equal(f.p.getEquipment().getItems()[core.Equipment.WEAPON_SLOT].getId(),greegree,'area exit must not wrench off the greegree');
  assert.equal(f.p.getAttribute('greegrees:form'),form);assert.equal(f.p.getArea()?.constructor.name,'GreegreeArea');
  f.p.setRunning(true);turn();assert.equal(f.p.isRunningReturn(),false,'zombie stays walk-only');
  t.mock.method(Math,'random',()=>0);
  // Ticks 4408-4441: the zombie walks across the coals to the long hot rock; the snake comes back four ticks after the use.
  await input(f,{type:'item_on_object',widgetId:149<<16,objectId:26175,x:3056,y:5484,itemId:I.RAW_STUFFED_SNAKE,slot:f.p.getInventory().getSlotForItemId(I.RAW_STUFFED_SNAKE)});
  for(let n=0;n<40 && amount(f,I.STUFFED_SNAKE)===0;n++)turn();
  assert.equal(amount(f,I.RAW_STUFFED_SNAKE),0,'used on the rock from across the coals: '+position(f));assert.equal(amount(f,I.STUFFED_SNAKE),1);
  assert.equal(f.p.getAttribute('recipe-for-disaster:awowogei-stage'),40);
  const saved=PlayerSave.fromPlayer(f.p);PM.emitPlayerLogout({player:f.p,username:f.p.getUsername()});
  saved.applyToPlayer(f.p);f.p.onLogin();PM.emitPlayerLogin({player:f.p,username:f.p.getUsername(),isNewAccount:false});
  if(f.p.isNeedsPlacement())settlePlacement(f.p);f.c.sendPlayerBootstrap();
  assert.equal(f.p.getEquipment().getItems()[core.Equipment.WEAPON_SLOT].getId(),greegree);
  assert.equal(f.p.getAttribute('greegrees:form'),form,'bootstrap restores saved zombie form inside room');
  const approaches=[],emit=PM.emitObjectInteraction;
  t.mock.method(PM,'emitObjectInteraction',function(event){
    if(event.player===f.p && event.objectId===16100)approaches.push(position(f));
    return emit.call(this,event);
  });
  await input(f,{type:'object_option',id:16100,x:3069,y:5485,clickType:1});
  for(let n=0;n<15 && position(f)[0]!==2808;n++)turn();
  assert.deepEqual(position(f),[2808,9200,0],'ordinary exit returns to temple dungeon');
  assert.deepEqual(approaches,[[3062,5485,0]],'ordinary walking reaches the coal edge before the scripted crossing');
  assert.equal(f.p.getEquipment().getItems()[core.Equipment.WEAPON_SLOT].getId(),greegree);
  f.p.moveTo(new core.Location(3222,3218));settlePlacement(f.p);
  assert.equal(f.p.getEquipment().getItems()[core.Equipment.WEAPON_SLOT].getId(),-1,'off-island exit still wrenches weapon off');
  assert.equal(amount(f,greegree),1);assert.equal(f.p.getAttribute('greegrees:form'),null);
});

test('handed-over remains survive asking for another talisman and are spent by the spell',async t=>{
  const f=actor(t);add(f,3179);add(f,4023);await request(f);await use(f,3179);await drain(f);assert.equal(amount(f,3179),0);
  await request(f);await use(f,4023);await drain(f);
  assert.equal(amount(f,4024),1,'the credited remains still make the greegree');assert.equal(amount(f,4023),0);
});
test('answering No in a later talk keeps the handed-over remains',async t=>{
  const f=actor(t);add(f,3179);add(f,4023);await request(f);await use(f,3179);await drain(f);
  await talk(f);const lost=options(f).find(o=>/lost the monkey amulet/.test(o));assert.ok(lost,JSON.stringify(options(f)));await choose(f,lost);
  for(let i=0;i<8&&!options(f).length;i++)await advance(f);assert.ok(options(f).includes('No'),JSON.stringify(options(f)));await choose(f,'No');await drain(f);
  assert.equal(amount(f,3179),0);
  await use(f,4023);await drain(f);assert.equal(amount(f,4024),1);
});

// RFD-KingAwowogei ticks 3978, 3982: on Crash Island (2907,2717), off Ape Atoll, wielding the Karamjan greegree (4031)
// and the small ninja greegree (4024) is refused with this message; the greegree stays in the bag and no form is taken.
for (const greegree of [4031,4024]) test(`off Ape Atoll, holding greegree ${greegree} gives the recorded "nothing happens" message`,async t=>{
  const f=actor(t);
  f.p.moveTo(new core.Location(2907,2717));settlePlacement(f.p);f.c.sendPlayerBootstrap();
  add(f,greegree);
  const messages=[],send=f.p.sendMessage.bind(f.p);
  t.mock.method(f.p,'sendMessage',(text,...rest)=>{messages.push(text);return send(text,...rest);});
  const slot=f.p.getInventory().getSlotForItemId(greegree),wear=core.CacheDefinitions.getItem(greegree).inventoryActions.indexOf('Hold');assert.ok(wear>=0);
  await input(f,{type:'widget_action',widgetId:149<<16,groupId:149,childId:0,slot,itemId:greegree,buttonNum:[2,3,4,6,7][wear]});
  assert.ok(messages.includes('You attempt to use the Monkey Greegree but nothing happens.'),JSON.stringify(messages));
  assert.ok(!messages.some(text=>/wrenches/.test(text)),'not the old wrench message');
  assert.equal(amount(f,greegree),1,'the greegree stays in the bag');
  assert.equal(f.p.getEquipment().getItems()[core.Equipment.WEAPON_SLOT].getId(),-1);
  assert.equal(f.p.getAttribute('greegrees:form')??null,null);
});
