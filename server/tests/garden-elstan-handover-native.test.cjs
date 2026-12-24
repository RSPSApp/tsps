// Exercise the imported transcript through real NPC/dialogue packets, not old step IDs.
const assert=require('node:assert/strict');
const {before,after,test,mock}=require('node:test');
const h=require('./quest-capture-harness.cjs');
const STATE='quest.garden_of_tranquillity.state';
before(async()=>{
 h.key='garden_of_tranquillity';
 const wc=require('../dist/game/definition/WorldDefinition'),read=wc.readWorldConfig;
 const patch=mock.method(wc,'readWorldConfig',(...args)=>{const c=read(...args);return {...c,plugins:{...c.plugins,WorldAdmin:false}};});
 try{await h.setup([[3055,3306]]);}finally{patch.mock.restore();}
});
after(()=>h.teardown());
function actor(t,{grown=true,flowers=true}={}){
 const f=h.actor(t,{at:[3055,3304,0],stage:40,done:[],items:flowers?[6010]:[]});
 const g=require('../plugins/quests/quests/GardenOfTranquillity.Quest')._test;
 g.handleLogout({player:f.player});
 f.player.setAttribute(STATE,JSON.stringify({v:{967:1},t:{'elstan-accepted':Date.now()-5000},f:grown?{'elstan-grown':true}:{}}));
 g.vset(f.player,967,1);
 f.player.getEquipment().setItem(h.core.Equipment.RING_SLOT,new h.core.Item(h.core.ItemIdentifiers.RING_OF_CHAROS_A_,1));
 f.npc=h.spawn(f,h.core.NpcIdentifiers.ELSTAN,[3055,3305,0]);
 return f;
}
async function handIn(f){return h.converse(f,()=>h.talk(f,f.npc),['I have those marigolds for you.']);}
function assertReward(f,lines){
 assert.ok(!lines.some(line=>line.includes("didn't see you growing")),JSON.stringify(lines));
 assert.equal(f.player.getInventory().getAmount(h.core.ItemIdentifiers.DELPHINIUM_SEED),4,'four seeds from the real receive action');
 assert.equal(f.player.getInventory().getAmount(h.core.ItemIdentifiers.MARIGOLDS),0,'exactly one marigold exchanged');
 assert.equal(f.player.getPacketSender().getVarbit(967),4,'Elstan task completed');
}
test('credited harvested marigolds pass the real Elstan dialogue and receive four seeds',async t=>{
 const f=actor(t);const lines=await handIn(f);assertReward(f,lines);
 const again=await h.converse(f,()=>h.talk(f,f.npc),[]);
 assert.equal(f.player.getInventory().getAmount(h.core.ItemIdentifiers.DELPHINIUM_SEED),4,'reopening dialogue does not grant twice');
});
test('an actual Farming harvest records growth before the patch clears and succeeds through the transcript',async t=>{
 const f=actor(t,{grown:false,flowers:false});
 const Farming=require('../plugins/skills/farming/Patches.Farming'),Data=require('../plugins/skills/farming/Data.Farming'),Model=require('../plugins/skills/farming/Model.Farming');
 const patch=Data.CACHE.patches.find(p=>p.type==='FLOWER'&&p.x>=3046&&p.x<=3062&&p.y>=3302&&p.y<=3316&&p.z===0);
 assert.ok(patch);
 const farm=Farming.farmFor(f.player),now=Date.now();
 farm.patches[Data.patchKey(patch)]={...Model.emptyPatch(now,farm),crop:'MARIGOLD',status:'grown',stage:4,lives:1,plantedAt:now};
 assert.equal(Farming.harvest(f.player,patch),false,'the final flower pick ends the harvesting loop');
 const saved=JSON.parse(f.player.getAttribute(STATE));assert.equal(saved.f['elstan-grown'],true);
 assert.equal(f.player.getInventory().getAmount(h.core.ItemIdentifiers.MARIGOLDS),1);
 assertReward(f,await handIn(f));
});
test('bought marigolds without qualifying growth remain rejected without consuming the flower',async t=>{
 const f=actor(t,{grown:false});const lines=await handIn(f);
 assert.ok(lines.some(line=>line.includes("didn't see you growing")),JSON.stringify(lines));
 assert.equal(f.player.getInventory().getAmount(h.core.ItemIdentifiers.MARIGOLDS),1);
 assert.equal(f.player.getInventory().getAmount(h.core.ItemIdentifiers.DELPHINIUM_SEED),0);
 assert.equal(f.player.getPacketSender().getVarbit(967),1);
});

test('the flower hand-in frees its slot before delivering seeds into a full inventory',async t=>{
 const f=actor(t);
 for(let slot=1;slot<28;slot++)f.player.getInventory().setItem(slot,new h.core.Item(952,1));
 assert.equal(f.player.getInventory().getFreeSlots(),0);
 assertReward(f,await handIn(f));
});
test('replaying the current receive action cannot duplicate the seed reward',async t=>{
 const f=actor(t);assertReward(f,await handIn(f));
 h.PM.emitCustomEvent('npc-dialogue:action',{player:f.player,npcId:h.core.NpcIdentifiers.ELSTAN,stepId:'TrqkBK',kind:'action'});
 assert.equal(f.player.getInventory().getAmount(h.core.ItemIdentifiers.DELPHINIUM_SEED),4);
});
test('the receive action alone cannot award seeds for an unqualified flower',t=>{
 const f=actor(t,{grown:false});
 h.PM.emitCustomEvent('npc-dialogue:action',{player:f.player,npcId:h.core.NpcIdentifiers.ELSTAN,stepId:'TrqkBK',kind:'action'});
 assert.equal(f.player.getInventory().getAmount(h.core.ItemIdentifiers.DELPHINIUM_SEED),0);
 assert.equal(f.player.getInventory().getAmount(h.core.ItemIdentifiers.MARIGOLDS),1);
 assert.equal(f.player.getPacketSender().getVarbit(967),1);
});
// Quest Helper: varbit 967 is 2 with the marigold in the ground and 3 with it picked; 969/970 and 974/975 are the onions' and the cabbages' two allotments.
const farming=()=>({F:require('../plugins/skills/farming/Patches.Farming'),D:require('../plugins/skills/farming/Data.Farming'),M:require('../plugins/skills/farming/Model.Farming')});
function patchIn(type,[x1,y1,x2,y2]){return farming().D.CACHE.patches.find(p=>p.type===type&&p.z===0&&p.x>=x1&&p.x<=x2&&p.y>=y1&&p.y<=y2);}
function sow(f,patch,seed,amount,{weeds=0}={}){
 const {F,D,M}=farming(),farm=F.farmFor(f.player);
 farm.patches[D.patchKey(patch)]={...M.emptyPatch(Date.now(),farm),weeds};
 f.player.getInventory().add(new h.core.Item(seed,amount),false);f.player.getInventory().add(new h.core.Item(h.core.ItemIdentifiers.SEED_DIBBER,1),false);
 f.player.moveTo(new h.core.Location(patch.x-1,patch.y,0));
 const location=new h.core.Location(patch.x,patch.y,0),object=new h.core.GameObject(patch.id,location,10,0,null);
 assert.equal(h.PM.emitItemOnObject({player:f.player,itemId:seed,itemSlot:f.player.getInventory().getSlot(seed),objectId:patch.id,object,location}),true);
 h.ticks(f,5);
}
test('the marigold in the ground, then picked, is what the client is told of Elstan\'s task',async t=>{
 const f=actor(t,{grown:false,flowers:false}),I=h.core.ItemIdentifiers,sent=()=>f.player.getPacketSender().getVarbit(967);
 const {F,D}=farming(),patch=patchIn('FLOWER',[3046,3302,3062,3316]),state=()=>F.farmFor(f.player).patches[D.patchKey(patch)];
 sow(f,patch,I.MARIGOLD_SEED,1,{weeds:3});
 assert.ok(!state().crop);assert.equal(sent(),1,'nothing grows among the weeds');
 sow(f,patch,I.MARIGOLD_SEED,1);
 assert.equal(state().crop,'MARIGOLD');assert.equal(sent(),2);
 Object.assign(state(),{status:'grown',stage:4,lives:1});
 F.harvest(f.player,patch);
 assert.equal(sent(),3);
 assertReward(f,await handIn(f));
});
test('each onion and cabbage allotment tells of itself when its seed is in the ground, not at a click on the weeds',t=>{
 const {F,D}=farming(),g=require('../plugins/quests/quests/GardenOfTranquillity.Quest')._test,I=h.core.ItemIdentifiers;
 const all=[969,970,972,973,974,975]; // live never sends 972 and 973
 for(const [id,seed,task,varbit,ready] of [[8556,I.ONION_SEED,968,969,'onionsGrown'],[8557,I.ONION_SEED,968,970,'onionsGrown'],
  [8554,I.CABBAGE_SEED,971,974,'cabbagesGrown'],[8555,I.CABBAGE_SEED,971,975,'cabbagesGrown']]){
  const f=actor(t,{grown:false,flowers:false});g.vset(f.player,968,1);g.vset(f.player,971,1);
  const patch=D.CACHE.patches.find(p=>p.id===id),told=()=>all.filter(v=>f.player.getPacketSender().getVarbit(v)===1);
  assert.ok(patch,`patch ${id}`);
  sow(f,patch,seed,3,{weeds:3});assert.deepEqual(told(),[],`${id} among the weeds`);
  sow(f,patch,seed,3);assert.deepEqual(told(),[varbit],`${id} planted`);
  assert.equal(g[ready](f.player),false);
  Object.assign(F.farmFor(f.player).patches[D.patchKey(patch)],{status:'grown',stage:4,lives:3});
  assert.equal(g[ready](f.player),true,`${id} grown counts for the gardener`);
 }
});
