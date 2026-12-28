// Registered Tithe seed-table and door entry regression; flagged actors, decoded actions, not a full login.
process.env.DISABLE_PLAYER_BOTS = '1';
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, after, test } = require('node:test');
require('../dist/Server').Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager: PM } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSession } = require('../dist/net/PlayerSession');
const { ClientConnection } = require('../dist/net/NetworkBuilder');
let core, Data, Tithe, door, table; const errors=[]; const originalError=console.error;
before(async()=>{
  console.error=(...args)=>{errors.push(args.map(String).join(' ')); originalError(...args);};
  await CachePipeline.initialize(path.resolve(__dirname,'..'));
  PM.getCoreApi().ObjectDefinition.init();
  PM.loadFromDirectory(path.resolve(__dirname,'../plugins')); core=PM.getCoreApi();
  core.RegionManager.init(); core.RegionManager.loadMapFiles(1802,3502);
  Data=require('../plugins/skills/farming/Data.Farming'); Tithe=require('../plugins/skills/farming/Tithe.Farming'); PM.emitServerStartup({});
  assert.equal(core.WorldDefinition.isMembersWorld(),true);
  const found=[];
  for(let x=1799;x<=1808;x++) for(let y=3496;y<=3506;y++) {
    const object=core.MapObjects.get(core.ObjectIdentifiers.FARM_DOOR,new core.Location(x,y,0));
    if(object) found.push(object);
  }
  assert.equal(found.length,1,'one actual farm door in entry area'); door=found[0];
  table=core.MapObjects.get(core.ObjectIdentifiers.SEED_TABLE,new core.Location(1802,3503,0)); assert.ok(table,'actual seed table');
  const tableDef=core.ObjectDefinition.forId(table.getId()); assert.ok(tableDef); assert.ok(tableDef.getActions()?.includes('Search'));
  const def=core.ObjectDefinition.forId(door.getId()); assert.ok(def); assert.equal(def.getName().toLowerCase(),'farm door');
  assert.ok(def.getActions().some(a=>a&&/^(open|enter)$/i.test(a)));
});
after(()=>{try{PM.emitServerShutdown({}); assert.deepEqual(errors,[]);}finally{console.error=originalError;}});
function actor(t,index,base){
  const ch={kind:'test',remoteAddress:'127.0.0.1',isOpen:()=>true,send:()=>true,close(){},onData(){},onError(){},onClose(){}};
  const p=new Player(new PlayerSession(ch)); p.setIndex(index); p.setUsername('tithe'+index); p.setLongUsername(core.Misc.stringToLongBigInt(p.getUsername()));
  assert.notEqual(p.getLongUsername(),0n); p.setRegistered(true); p.setAttribute('bot-skip-persistence',true); p.setLocation(new core.Location(1802,3502,0)); p.needsPlacement=false;
  const skills=p.getSkillManager(); skills.setMaxLevels(core.Skill.FARMING,base,false).setExperience(core.Skill.FARMING,core.SkillManager.getExperienceForLevel(base)).setCurrentLevel(core.Skill.FARMING,34,false);
  assert.ok(p.getHitpoints()>0); assert.equal(p.busy(),false); assert.equal(p.getInventory().getValidItems().length,0);
  const c=new ClientConnection(ch); c.player=p;
  t.after(()=>{const area=p.getArea(); try { PM.emitPlayerDisconnect({player:p,username:p.getUsername()}); PM.emitPlayerLogout({player:p,username:p.getUsername()}); if(area instanceof core.PrivateArea){assert.equal(area.isDestroyed(),true); assert.equal(area.getPlayers().includes(p),false);} } finally {core.TaskManager.cancelTasks(p); core.TaskManager.cancelTasks(p.getIndex()); p.getMovementQueue().reset(); p.setRegistered(false);} });
  return {p,c,skills};
}
function turn(f){
  f.p.resetUpdating(); core.World.processCycle=(core.World.processCycle+1)&0x7fffffff;
  core.TaskManager.process(); f.c.processTurnPackets(); const q=f.p.getMovementQueue();
  q.beginCycle(); q.processEntityPursuit(); if(q.hasPendingWork()) q.process(); core.TaskManager.processWalkTo(f.p.getIndex());
}
async function input(f,packet,done){
  await f.c.dispatch([packet]);
  for(let i=0;i<30;i++){turn(f); if(done() && !f.p.getMovementQueue().hasPendingWork()) return;}
  assert.fail('action did not reach bounded settled state');
}
function menu(f,labels){
  const current=f.p.getDialogueManager().getCurrent(); assert.ok(current instanceof core.OptionDialogue);
  assert.equal(f.p.getPacketSender().getChatboxGroupId(),219); assert.deepEqual(current.getOptions(),labels); return current;
}
async function acquire(f){
  const td=core.ObjectDefinition.forPlayer(table.getId(),f.p); assert.ok(td.getActions()?.includes('Search'));
  await input(f,{type:'object_option',id:table.getId(),x:1802,y:3503,action:'Search'},()=>!!f.p.getDialogueManager().getCurrent());
  const first=menu(f,['Golovanova seed (level 34)','Bologano seed (level 54)','Logavano seed (level 74)','Nothing']);
  await input(f,{type:'dialogue_continue',widgetId:core.OptionDialogue.OPTIONS_WIDGET_ID,childIndex:1},()=>f.p.getDialogueManager().getCurrent()!==first);
  assert.ok(f.p.getEnteredAmountAction(),'the seed table asks how many (#6474)');
  const id=Data.itemId('Golovanova seed'), def=core.ItemDefinition.forId(id); assert.match(def.getName(),/^Golovanova seed$/i); assert.equal(def.isNoted(),false);
  await input(f,{type:'dialogue_amount',amount:100},()=>f.p.getInventory().getAmount(id)===100);
  assert.equal(f.p.getInventory().getAmount(id),100);
}
async function enter(f,t){
  const pos=door.getLocation(), def=core.ObjectDefinition.forPlayer(door.getId(),f.p);
  const action=def.getActions().find(a=>a&&/^(open|enter)$/i.test(a));
  const original=Tithe.titheObject, seen=[];
  t.mock.method(Tithe,'titheObject',event=>{const result=original(event); if(event.player===f.p && event.object?.getId()===door.getId() && event.object.getLocation().equals(pos)) seen.push({handled:event.handled,object:event.object}); return result;});
  await input(f,{type:'object_option',id:door.getId(),x:pos.getX(),y:pos.getY(),action},()=>seen.length===1);
  assert.equal(seen.length,1); assert.equal(seen[0].handled,true); assert.equal(seen[0].object.getId(),door.getId());
}
const at=f=>[f.p.getLocation().getX(),f.p.getLocation().getY(),f.p.getLocation().getZ()];
const line=f=>f.p.getDialogueManager().getCurrent()?.getText?.();
const next=async(f,group)=>{const from=f.p.getDialogueManager().getCurrent(); await input(f,{type:'dialogue_continue',widgetId:(group<<16)|5,childIndex:-1},()=>f.p.getDialogueManager().getCurrent()!==from);};
const {MultiChatboxPrompt}=require('../dist/game/model/menu/MultiChatboxPrompt');
const ANSWERS=['Tell me how to grow these crops.',"Yes, I know what I'm doing.","I'm an expert - don't ask me this again.","I don't want to do this anymore."];
const QUESTION=/^Hey, young (sir|lady|one), do you know what you're doing in there\?$/;
const UNLOCKED="<col=ef1020>You can now use the minigame teleport to travel to Farmer Gricoller's house.</col>";
async function answer(f,index){
  assert.match(line(f),QUESTION); await next(f,231);
  assert.deepEqual(MultiChatboxPrompt.getPending(f.p)?.options,ANSWERS);
  await f.c.dispatch([{type:'dialogue_continue',widgetId:MultiChatboxPrompt.OPTIONS_WIDGET_ID,childIndex:index+1}]); turn(f);
}
/** What the client is sent of a crossing, each with its world tick. */
function watch(f){
  const sent=[], sender=f.p.getPacketSender(), tick=()=>core.World.getProcessCycle();
  const sound=sender.sendSound.bind(sender), open=sender.sendSubInterface.bind(sender), close=sender.closeSubInterface.bind(sender), say=f.p.sendMessage.bind(f.p);
  sender.sendSound=(id,loops,delay)=>{sent.push([tick(),'sound',id,delay]); return sound(id,loops,delay);};
  sender.sendSubInterface=(target,id,type,options)=>{if(id===174) sent.push([tick(),'fade',...options.postScripts[0].args]); if(id===241) sent.push([tick(),'overlay']); return open(target,id,type,options);};
  sender.closeSubInterface=target=>{if(target===((161<<16)|1)) sent.push([tick(),'clear']); return close(target);};
  f.p.sendMessage=text=>{sent.push([tick(),text]); return say(text);};
  const varbit=sender.sendVarbit.bind(sender);
  sender.sendVarbit=(id,value)=>{if(id===12393) sent.push([tick(),'busy',value]); return varbit(id,value);};
  return sent;
}
/** The recorded order, in ticks from the first of it. */
const relative=sent=>sent.map(([tick,...what])=>[tick-sent[0][0],...what]);
const settle=f=>{for(let i=0;i<8;i++) turn(f);};
test('Tithe Farm entry requires Farming 34, which a boost may reach',async t=>{
  for(const [name,index,base,current,allowed] of [['base 34',1201,34,34,true],['boosted 33',1202,33,34,true],['decayed 33',1203,33,33,false],['drained 34',1204,34,33,false]]) await t.test(name,async t=>{
    const f=actor(t,index,base); await acquire(f); f.skills.setCurrentLevel(core.Skill.FARMING,current,false);
    assert.equal(f.skills.getMaxLevel(core.Skill.FARMING),base); assert.equal(f.skills.getCurrentLevel(core.Skill.FARMING),current);
    assert.equal(f.skills.getExperience(core.Skill.FARMING),core.SkillManager.getExperienceForLevel(base));
    const area=f.p.getArea(); assert.ok(f.p.getLocation().getX()<=1805); await enter(f,t);
    if(allowed){await answer(f,1); await next(f,217); settle(f);}
    assert.equal(f.p.getInventory().getAmount(Data.itemId('Golovanova seed')),100);
    if(allowed){assert.deepEqual(at(f),[1806,3501,0]); assert.ok(f.p.getArea() instanceof core.PrivateArea); assert.ok(f.p.getArea().getPlayers().includes(f.p));}
    else {assert.ok(!f.p.getDialogueManager().getCurrent()); assert.ok(f.p.getLocation().getX()<=1805); assert.ok(f.p.getArea()===area);}
  });
});
test('Gricoller stops a player without seeds, and one who does not want to do this anymore stays outside',async t=>{
  const f=actor(t,1205,34); await enter(f,t);
  assert.equal(line(f),"Take some seeds from the table, otherwise you can't do any farming in there!");
  await next(f,231); settle(f); assert.deepEqual(at(f),[1804,3501,0]);
  await acquire(f); await enter(f,t); await answer(f,3); settle(f);
  assert.ok(!f.p.getDialogueManager().getCurrent()); assert.deepEqual(at(f),[1804,3501,0]);
});
test('Gricoller explains the crops and asks again',async t=>{
  const f=actor(t,1206,34); await acquire(f); await enter(f,t); await answer(f,0);
  for(let i=0;i<4 && !MultiChatboxPrompt.getPending(f.p);i++) await next(f,231);
  assert.deepEqual(MultiChatboxPrompt.getPending(f.p)?.options,ANSWERS);
});
test('an expert goes in as recorded and is not asked again (rsprox 243/976016 t1431-1442)',async t=>{
  const f=actor(t,1207,34); await acquire(f); await enter(f,t); await answer(f,2);
  assert.equal(line(f),ANSWERS[2]); await next(f,217);
  assert.match(line(f),/^Alright, young (sir|lady|one), I won't\. Talk to me if you ever want a reminder\.$/);
  const sent=watch(f); await next(f,231); settle(f);
  assert.deepEqual(relative(sent),[[0,UNLOCKED],[0,'busy',1],[0,'fade',0,255,0,0,15],[0,'sound',62,15],[2,'sound',60,0],[2,'fade',0,0,0,255,50],[3,'busy',0],[3,'clear'],[3,'overlay']]);
  assert.deepEqual(at(f),[1806,3501,0]); assert.equal(f.p.getInventory().getAmount(Data.itemId("Gricoller's fertiliser")),1);
  // Out again: nothing is asked (243/976016 t5885-5889).
  f.p.needsPlacement=false; sent.length=0; await enter(f,t);
  assert.ok(!f.p.getDialogueManager().getCurrent()); settle(f);
  assert.deepEqual(relative(sent),[[0,'fade',0,255,0,0,15],[0,'sound',62,0],[1,'busy',1],[2,'sound',60,0],[2,'busy',0],[2,'fade',0,0,0,255,50],[4,'clear']]);
  assert.deepEqual(at(f),[1804,3501,0]); assert.equal(f.p.getInventory().getValidItems().length,0,'seeds and fertiliser stay behind');
  // And in once more, with no question and no second line about the teleport.
  f.p.needsPlacement=false; await acquire(f); sent.length=0; await enter(f,t); settle(f);
  assert.deepEqual(at(f),[1806,3501,0]); assert.ok(!sent.some(([,what])=>what===UNLOCKED));
});
test('the door does not carry off a player who was moved in the dark, and lets them walk',async t=>{
  const f=actor(t,1208,34); await acquire(f); Tithe.scoreFor(f.p).expert=true; const sent=watch(f);
  await f.c.dispatch([{type:'object_option',id:door.getId(),x:1805,y:3501,action:'Open'}]);
  for(let i=0;i<20 && !sent.some(([,what])=>what==='fade');i++) turn(f);
  f.p.moveTo(new core.Location(3222,3218,0)); settle(f);
  assert.deepEqual(at(f),[3222,3218,0]); assert.equal(f.p.getArea() instanceof core.PrivateArea,false);
  assert.equal(sent.at(-1)[1],'clear'); assert.equal(f.p.getMovementQueue().getMobility().canMove(),true);
});
// #6474: the door is a wall on the west edge of (1805, 3501), so a player walking to it from inside stands
// on x 1805, inside the fence. That tile used to count as outside: the door entered the player again,
// and leaving the old run on the way in discarded the seeds.
test('leaving through the farm door from inside takes the player out',async t=>{
  const f=actor(t,1211,34,34); await acquire(f); Tithe.scoreFor(f.p).expert=true; await enter(f,t); settle(f);
  const seed=Data.itemId('Golovanova seed');
  f.p.moveTo(new core.Location(1812,3501,0)); f.p.needsPlacement=false; turn(f);
  const area=f.p.getArea(); assert.ok(area instanceof core.PrivateArea); assert.equal(f.p.getInventory().getAmount(seed),100);
  await enter(f,t);
  assert.deepEqual([f.p.getLocation().getX(),f.p.getLocation().getY()],[1805,3501],'walked up to the door inside the fence');
  assert.ok(f.p.getArea()===area,'still in the same run'); assert.equal(f.p.getInventory().getAmount(seed),100,'with the batch');
  settle(f);
  assert.deepEqual(at(f),[1804,3501,0]);
  assert.equal(f.p.getInventory().getAmount(seed),0); assert.equal(area.isDestroyed(),true);
});
