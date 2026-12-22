const assert = require('node:assert/strict');
const path = require('node:path');
const {test,before} = require('node:test');
const {Server}=require('../dist/Server'); Server.installProductionPathResolver();
const {CachePipeline}=require('../dist/game/cache/CachePipeline');
const {PluginManager}=require('../dist/plugins/PluginManager');
const {Player}=require('../dist/game/entity/impl/player/Player');
const {PlayerSession}=require('../dist/net/PlayerSession');
const {ObjectActionPacketListener}=require('../dist/net/packet/impl/ObjectActionPacketListener');
const {createContext}=require('../plugins/agent/mcp/Context.AgentMcp');
const travel=require('../plugins/agent/mcp/Travel.AgentMcp');
const locs=require('../plugins/world/LocTeleports.plugin');
let core; let nextIndex=1600;
before(async()=>{
 await CachePipeline.initialize(path.resolve(__dirname,'..'));
 core=PluginManager.getCoreApi(); core.RegionManager.init();
 PluginManager.createApi('TravelMultilocRefusal').onObjectInteraction((event)=>{
   if(event.objectId===12266 && event.player.getAttribute('travel-test:refuse')){
     event.player.sendMessage('This trapdoor is locked.');event.handled=true;
   }
 });
 locs.register(PluginManager.createApi('TravelMultilocNative'));
});
function setup(open=0, control={}, start=[3078,3493,0]){
 const session=new PlayerSession({kind:'test',isOpen:()=>true,send:()=>true,close(){},onData(){},onError(){},onClose(){}});
 const p=new Player(session);session.setPlayer(p); // bound as a login binds it, so its frames reach the SDK's scene
 p.setUsername(`multiloc${nextIndex}`).setIndex(nextIndex++);p.setRegistered(true);p.setLocation(new core.Location(...start)); // where live stands to use it (rsprox 3212, 3216, 3219): the trapdoor opens from its east side only (12266 mask 27, face 3)
 p.getPacketSender().sendVarbit(1888,open);
 const sent=[];let handler;
 const ctx=createContext(core,{registerTool(){}});
 ctx.find=()=>p;ctx.tool=(_n,_d,_s,h)=>handler=h;
 // A tick sends the client its update frames (the SDK's scene reads the player's tile from them), as the world's tick does.
 ctx.sleepTicks=async(count)=>{for(let i=0;i<count;i++){core.World.processCycle++;core.TaskManager.process();p.getMovementQueue().process();core.TaskManager.processRemainingWalkTo();p.getSession().flush(core.World.processCycle);p.resetUpdating();control.afterTick?.(p);}};
 // The context's own settle finds players through World; this one ticks the test's player (walk legs only).
 ctx.settle=async(_name,maxTicks,target)=>{for(let ticks=1;ticks<=maxTicks;ticks++){await ctx.sleepTicks(1);const l=p.getLocation();
   if(target&&l.getX()===target.x&&l.getY()===target.y)return{result:'arrived',ticks,messages:[]};}return{result:target?'stuck':'idle',ticks:maxTicks,messages:[]};};
 ctx.send=(player,packet)=>{
   if(packet.type==='move'){sent.push({action:'move'});player.getMovementQueue().requestWalk(new core.Location(packet.worldX,packet.worldY,player.getLocation().getZ()),false);return;}
   sent.push(packet);assert.equal(packet.type,'object_option');new ObjectActionPacketListener().executeAction(player,packet.id,packet.x,packet.y,undefined,packet.action);};
 travel._test.setTransports({columns:['from','to','menu','id','ticks'],transports:{transports:[[[3077,3493,0],[3077,9893,0],'Open trapdoor',12267,1]]}});
 travel(ctx,{areas:{get:()=>null}});
 return {p,sent,ctx,go:(budgetTicks=35)=>handler({player:p.getUsername(),x:3077,y:9893,z:0,exact:false,run:false,budgetTicks,retryFailed:true,skipWalks:false})};
}
test('closed multiloc travel opens then goes down from the normal reachable approach',async()=>{
 const h=setup();const r=await h.go();assert.equal(r.result,'arrived');assert.equal(h.p.getLocation().getY(),9893);
 assert.deepEqual(h.sent.map(p=>p.action),['Open','Go-down']);assert.equal(h.p.getPacketSender().getVarbit(1888),1);
});
test('already-open multiloc travel uses its native descent without reopening',async()=>{
 const h=setup(1);const r=await h.go();assert.equal(r.result,'arrived');assert.deepEqual(h.sent.map(p=>p.action),['Go-down']);
});
test('native refusal leaves the closed state and never sends a followup',async()=>{
 const h=setup();h.p.setAttribute('travel-test:refuse',true);const r=await h.go();
 assert.equal(r.result,'blocked');assert.deepEqual(h.sent.map(p=>p.action),['Open']);assert.equal(h.p.getPacketSender().getVarbit(1888),0);
});
test('another real player retains a separately closed trapdoor',async()=>{
 const opened=setup(1);const closed=setup();await closed.go();
 assert.equal(opened.p.getPacketSender().getVarbit(1888),1);
 const fresh=setup();assert.equal(fresh.p.getPacketSender().getVarbit(1888),0);
});
test('budget ending after opening resumes with the current native child',async()=>{
 const h=setup();const first=await h.go(5);assert.equal(first.result,'in-progress');
 assert.deepEqual(h.sent.map(p=>p.action),['Open']);assert.equal(h.p.getPacketSender().getVarbit(1888),1);
 const second=await h.go();assert.equal(second.result,'arrived');assert.deepEqual(h.sent.map(p=>p.action),['Open','Go-down']);
});
test('logout after opening prevents the continuation',async()=>{
 const h=setup(0,{afterTick(p){if(p.getPacketSender().getVarbit(1888)===1)p.setRegistered(false);}});
 const r=await h.go();assert.equal(r.result,'blocked');assert.deepEqual(h.sent.map(p=>p.action),['Open']);
});
test('a native scene object replacement after opening prevents continuation',async()=>{
 let original,replacement;
 const h=setup(0,{afterTick(p){
  if(!replacement && p.getPacketSender().getVarbit(1888)===1){
   original=core.MapObjects.getPrivateArea(p,12266,new core.Location(3077,3493,0));
   replacement=new core.GameObject(original.getId(),original.getLocation().clone(),original.getType(),original.getFace());
   core.MapObjects.remove(original);core.MapObjects.add(replacement);
  }
 }});
 try{const r=await h.go();assert.equal(r.result,'blocked');assert.deepEqual(h.sent.map(p=>p.action),['Open']);}
 finally{if(replacement){core.MapObjects.remove(replacement);core.MapObjects.add(original);}}
});

test('from a side the trapdoor\'s access mask closes, travel walks to its east side first, then opens and goes down (#7942)',async()=>{
 const h=setup(0,{},[3077,3492,0]);const r=await h.go();assert.equal(r.result,'arrived',JSON.stringify(r));assert.equal(h.p.getLocation().getY(),9893);
 assert.deepEqual(h.sent.map(p=>p.action),['move','Open','Go-down']);
});

test('the player SDK\'s walkTo takes the trapdoor from its one open side in one call: Open, then Go-down (#7942)',async()=>{
 const {PlayerSDK}=require('../plugins/player-sdk/runtime/Sdk.PlayerSdk');
 const {PlayerActions}=require('../plugins/player-sdk/runtime/PlayerActions.PlayerSdk');
 const h=setup();
 const sdk=new PlayerSDK({core,username:h.p.getUsername(),owner:h.p});
 const clicks=[];
 sdk.send=(packet)=>{
   if(packet.type==='move')h.p.getMovementQueue().requestWalk(new core.Location(packet.worldX,packet.worldY,h.p.getLocation().getZ()),false);
   else if(packet.type==='object_option'){clicks.push(packet.action);new ObjectActionPacketListener().executeAction(h.p,packet.id,packet.x,packet.y,undefined,packet.action);}
   return {success:true,sent:packet};
 };
 const previous=PlayerSDK.nextTick;
 // A tick sends the client its update frames (what the SDK's scene reads the player's tile from), then resets the flags.
 PlayerSDK.nextTick=async()=>{core.World.processCycle++;core.TaskManager.process();h.p.getMovementQueue().process();core.TaskManager.processRemainingWalkTo();h.p.getSession().flush(core.World.processCycle);h.p.resetUpdating();};
 try{
  const r=await new PlayerActions(sdk).walkTo(3077,9893,3);
  assert.equal(h.p.getLocation().getY(),9893,JSON.stringify(r));
  assert.deepEqual(clicks,['Open','Go-down']);
 }finally{PlayerSDK.nextTick=previous;}
});
