const assert=require('node:assert/strict');
const {test,before}=require('node:test');
const path=require('node:path');
const ROOT=path.resolve(__dirname,'..');
const {Server}=require('../dist/Server');Server.installProductionPathResolver();
const {PluginManager:PM}=require('../dist/plugins/PluginManager');
const {Player}=require('../dist/game/entity/impl/player/Player');
const {PlayerSession}=require('../dist/net/PlayerSession');
let c,common,stats,scenes,travel,drinks,index=26000;
before(async()=>{
 await require('../dist/game/cache/CachePipeline').CachePipeline.initialize(ROOT);
 PM.loadFromDirectory(path.join(ROOT,'plugins'));
 c=PM.getCoreApi();c.RegionManager.init();PM.emitServerStartup({});
 common=require('../plugins/skills/sailing/charting/Common.Charting');
 stats=require('../plugins/skills/sailing/charting/DrinkStats.Charting');
 scenes=require('../plugins/skills/sailing/charting/DrinkScenes.Charting');
 travel=require('../plugins/skills/sailing/charting/DrinkTravel.Charting');
 drinks=require('../plugins/skills/sailing/charting/DrinkCrate.Charting');
});
function captain(t,type="skiff"){
 const p=new Player(null);p.setIndex(index++).setRegistered(true);p.setUsername('Drink'+index);p.setAttribute('bot-skip-persistence',true);
 const messages=[],packets=[];p.getSession=()=>({sendClientPacket(packet){packets.push(packet);return true;},write(){return true;},getChannel(){return null;}});
 p.sendMessage=text=>{messages.push(text);return p;};
 p.getInventory().resetItems();p.getEquipment().resetItems();
 for(const s of c.Skill.values())p.getSkillManager().setMaxLevel(s,99).setCurrentLevels(s,99);
 c.Sailing.giveBoat(p,type,'the_pandemonium');assert.equal(c.Sailing.board(p,'the_pandemonium'),null);
 const boat=c.Sailing.instanceAboard(p),owned=c.Sailing.activeBoat(p);
 t.after(()=>{PM.emitPlayerLogout({player:p,username:p.getUsername()});if(c.BoatManager.getBoat(boat.entityIndex))c.BoatManager.dispose(boat);p.setRegistered(false);});
 return {p,boat,owned,messages,packets};
}
function apply(f,key){stats.apply(f.p,common.spotByKey('drink_crate_'+key));scenes.apply(f.p,common.spotByKey('drink_crate_'+key));}
function ticks(n){for(let i=0;i<n;i++){c.World.processCycle++;c.TaskManager.process();}}
function current(p,name){return p.getSkillManager().getCurrentLevel(c.Skill[name]);}
function hitTotal(p){p.getDialogueManager().reset();p.getPacketSender().sendInterfaceRemoval();let sum=0;const queue=p.getCombat().getHitQueue();for(let i=0;i<3;i++)queue.process?.(++c.World.processCycle);return 99-p.getHitpoints();}
for(const [key,expected]of [
 ['prying_times',{ATTACK:97,STRENGTH:97,RANGED:97,MAGIC:97}],
 ['sorodamin_bru',{DEFENCE:78,ATTACK:88,STRENGTH:88,RANGED:88,MAGIC:88}],
 ['marrow_wine',{FARMING:104,AGILITY:74}],['slug_balm',{STRENGTH:80,MAGIC:80}],
 ['dwarvern_wizard',{MAGIC:103,MINING:101,SMITHING:101,ATTACK:0,STRENGTH:0,DEFENCE:0}],
 ['black_lobster',{FISHING:0,COOKING:0}],
])test(`drink ${key} applies real stat changes`,t=>{const f=captain(t);stats.apply(f.p,common.spotByKey('drink_crate_'+key));for(const [name,n]of Object.entries(expected))assert.equal(current(f.p,name),n,name);});
test('lunarshine uses the current cache Afro kit and preserves beard and body',t=>{
 const {p}=captain(t);const before=[...p.getAppearance().getLook()];stats.apply(p,common.spotByKey('drink_crate_lunarshine'));
 const after=p.getAppearance().getLook();assert.equal(after[c.Appearance.HEAD],p.getAppearance().isMale()?204:157);
 for(let i=0;i<before.length;i++)if(i!==c.Appearance.HEAD)assert.equal(after[i],before[i]);
});
test('water, life water and stamina use shared status owners',t=>{
 const f=captain(t);apply(f,'crystal_water');assert.ok(f.p.getCombat().getPoisonImmunityTimer().secondsRemaining()>=359);
 f.p.getSkillManager().setCurrentLevels(c.Skill.PRAYER,0);f.p.setHitpoints(10);apply(f,'life_water');assert.equal(f.p.getHitpoints(),99);assert.equal(current(f.p,'PRAYER'),49);
 apply(f,'ooglug');assert.ok(Number(f.p.getAttribute('potions:stamina:end'))>Date.now());
});
test('black lobster, head beer, impling surprise and medium clue give actual usable items',t=>{
 const f=captain(t);apply(f,'black_lobster');assert.equal(f.p.getInventory().getAmount(c.ItemIdentifiers.RARE_BLACK_LOBSTER),1);
 apply(f,'drunk_impling');assert.equal(f.p.getInventory().getFreeSlots(),26);
 apply(f,'comp_kvass');assert.equal(f.p.getInventory().getFreeSlots(),25);
 apply(f,'headless_unicornman');ticks(8);assert.equal(f.p.getInventory().getFreeSlots(),0);
});
test('heady beer blacks out, hands the heads over under the dark and wakes the player, per recording 948 tick 2802',t=>{
 const f=captain(t),out=f.p.getPacketSender(),start=c.World.processCycle,fades=[],free=[],lines=[];
 const sub=out.sendSubInterface.bind(out);t.mock.method(out,'sendSubInterface',(...args)=>{if(args[0]===((161<<16)|1)&&args[1]===174&&args[3]?.postScripts?.[0]?.scriptId===948)fades.push([c.World.processCycle-start,args[3].postScripts[0].args]);return sub(...args);});
 const script=out.sendInterfaceScript.bind(out);t.mock.method(out,'sendInterfaceScript',(id,args)=>{if(id===948)fades.push([c.World.processCycle-start,args]);return script(id,args);});
 const send=f.p.sendMessage;f.p.sendMessage=text=>{lines.push([c.World.processCycle-start,text]);return send(text);};
 const minimap=[],mid=c.CacheDefinitions.getVarbitId('minimap_state'),vb=out.sendVarbit.bind(out);t.mock.method(out,'sendVarbit',(id,value)=>{if(id===mid)minimap.push([c.World.processCycle-start,value]);return vb(id,value);});
 apply(f,'headless_unicornman');
 for(let i=0;i<=8;i++){free.push(f.p.getInventory().getFreeSlots());assert.equal(f.p.getMovementQueue().isMovementBlocked(),i<8,'held until +8');ticks(1);}
 assert.deepEqual(minimap,[[1,2],[6,0]],'minimap off at +1, back on at +6 (recording 948 ticks 2803 and 2808)');
 assert.deepEqual(fades,[[0,[0,255,0,0,50]],[6,[0,0,0,255,50]]]);
 assert.deepEqual(free,[28,28,28,0,0,0,0,0,0],'the heads arrive on tick +3');
 assert.deepEqual(lines.filter(([,text])=>/black out|wake up/.test(text)),[[2,'You black out...'],[6,'And wake up exactly where you were, wondering what happened.']]);
 assert.equal(scenes.states.has(f.p),false);assert.equal(f.p.getAttribute('charting:drink-cinematic')??null,null);
});
for(const [name,cut] of [['logout',f=>PM.emitPlayerLogout({player:f.p,username:f.p.getUsername()})],['death',f=>PM.emitPlayerBeforeDeath({player:f.p})],['boat teleport',f=>{f.boat.teleportCount++;}]])test(`heady beer cut short by ${name} at +1 still hands over the heads and restores the minimap`,t=>{
 const f=captain(t),out=f.p.getPacketSender(),mid=c.CacheDefinitions.getVarbitId('minimap_state'),minimap=[],vb=out.sendVarbit.bind(out);
 t.mock.method(out,'sendVarbit',(id,value)=>{if(id===mid)minimap.push(value);return vb(id,value);});
 apply(f,'headless_unicornman');ticks(2);assert.equal(f.p.getInventory().getFreeSlots(),28);assert.deepEqual(minimap,[2]);
 cut(f);ticks(10);
 assert.equal(f.p.getInventory().getFreeSlots(),0,'heads given once');assert.deepEqual(minimap.filter(v=>v===2),[2]);assert.equal(minimap.at(-1),0,'minimap restored');
 assert.equal(f.p.getMovementQueue().isMovementBlocked(),false);assert.equal(f.p.getAttribute('charting:drink-cinematic')??null,null);assert.equal(scenes.states.has(f.p),false);
});
test('heady beer cut short at +0 gives the heads without ever turning the minimap off',t=>{
 const f=captain(t),out=f.p.getPacketSender(),mid=c.CacheDefinitions.getVarbitId('minimap_state'),minimap=[],vb=out.sendVarbit.bind(out);
 t.mock.method(out,'sendVarbit',(id,value)=>{if(id===mid)minimap.push(value);return vb(id,value);});
 apply(f,'headless_unicornman');PM.emitPlayerLogout({player:f.p,username:f.p.getUsername()});ticks(10);
 assert.equal(f.p.getInventory().getFreeSlots(),0);assert.equal(minimap.includes(2),false);
});
test('goldless ale removes at most100 carried coins and leaves bank coins untouched',t=>{
 const f=captain(t),id=c.ItemIdentifiers.COINS;f.p.getInventory().adds(id,60);f.p.getBank(0).adds(id,1000);apply(f,'goldless_ale');assert.equal(f.p.getInventory().getAmount(id),0);assert.equal(f.p.getBank(0).getAmount(id),1000);
});
test('paired soul drinks preserve order through player attributes and damage only the second different bottle',t=>{
 const f=captain(t);apply(f,'soul_bottle');assert.equal(f.p.getAttribute('charting:soul-first-bottle'),'soul_bottle');assert.equal(hitTotal(f.p),0);
 apply(f,'soul_juice');assert.equal(hitTotal(f.p),89);
});
test('toad cider creates fifteen owner-attributed ground items, not just messages',t=>{
 const f=captain(t);const record=[];t.mock.method(c.ItemOnGroundManager,'registers',(p,item)=>record.push([p,item]));
 apply(f,'toad_cider');ticks(75);assert.equal(record.length,15);assert.ok(record.every(([p,x])=>p===f.p&&x.getId()===c.ItemIdentifiers.SWAMP_TOAD));
});
test('get-to-point punch yields five stacks of five arrowtips and five points of damage',t=>{
 const f=captain(t);apply(f,'point_punch');ticks(26);assert.equal(f.p.getInventory().getValidItems().reduce((n,x)=>n+x.getAmount(),0),25);assert.equal(hitTotal(f.p),5);
});
test('Robert regular kebab cancels all damage, while a cooked fish prevents one hit',t=>{
 const f=captain(t);f.p.getInventory().adds(c.ItemIdentifiers.KEBAB,1);apply(f,'roberts_port');ticks(100);assert.equal(hitTotal(f.p),0);assert.equal(f.p.getInventory().contains(c.ItemIdentifiers.KEBAB),false);
 const g=captain(t);g.p.getInventory().adds(c.ItemIdentifiers.TUNA,1);apply(g,'roberts_port');ticks(100);assert.equal(hitTotal(g.p),36);assert.equal(g.p.getInventory().contains(c.ItemIdentifiers.TUNA),false);
});
test('banker draught conserves inventory and equipment through bank deposit',t=>{
 const f=captain(t);f.p.getInventory().adds(c.ItemIdentifiers.TUNA,3);f.p.getEquipment().setItem(c.Equipment.WEAPON_SLOT,new c.Item(c.ItemIdentifiers.RUNE_SCIMITAR,1));
 travel.bank(f.p);assert.equal(f.p.getInventory().getAmount(c.ItemIdentifiers.TUNA),0);assert.equal(f.p.getBank(0).getAmount(c.ItemIdentifiers.TUNA),3);
 assert.equal(f.p.getEquipment().getAmount(c.ItemIdentifiers.RUNE_SCIMITAR),0);assert.equal(f.p.getBank(0).getAmount(c.ItemIdentifiers.RUNE_SCIMITAR),1);
});
test('banker draught full-bank refusal drops the original item metadata without duplication',t=>{
 const f=captain(t),item=new c.Item(c.ItemIdentifiers.TUNA,1,{test:'retained',nested:{charges:12}});f.p.getInventory().setItem(0,item);
 t.mock.method(c.Bank,'depositItems',()=>{});const dropped=[];t.mock.method(c.ItemOnGroundManager,'registers',(p,x)=>dropped.push(x));
 travel.bank(f.p);assert.equal(dropped.length,1);assert.equal(dropped[0].getId(),c.ItemIdentifiers.TUNA);assert.deepEqual(dropped[0].getMeta(),{test:'retained',nested:{charges:12}});assert.equal(f.p.getInventory().getAmount(c.ItemIdentifiers.TUNA),0);
});
test('banker draught never banks Ultimate Ironman items',t=>{
 const f=captain(t);f.p.setAttribute('ironman:mode','ultimate');f.p.getInventory().adds(c.ItemIdentifiers.TUNA,2);travel.bank(f.p);
 assert.equal(f.p.getInventory().getAmount(c.ItemIdentifiers.TUNA),2);assert.equal(f.p.getBank(0).getAmount(c.ItemIdentifiers.TUNA),0);assert.equal(hitTotal(f.p),9);
});
test('drink relocation destroys only courier cargo and releases its task bookkeeping',t=>{
 const f=captain(t);const tasks=require('../plugins/skills/sailing/porttasks/Common.PortTasks'),task=tasks.DATA.tasks.find(t=>t.type==='courier'&&!t.questDelivery);
 f.owned.cargo=[{id:task.crate,amount:1},{id:c.ItemIdentifiers.CANNONBALL,amount:123}];
 f.p.setAttribute(tasks.SLOTS_ATTRIBUTE,[{id:task.id,taken:1,delivered:0}]);
 assert.equal(travel.relocate(f.p,'port_sarim'),true);assert.equal(f.owned.location.dock,'port_sarim');
 assert.equal(f.owned.cargo[0],null);assert.deepEqual(f.owned.cargo[1],{id:c.ItemIdentifiers.CANNONBALL,amount:123});
 assert.equal(tasks.slots(f.p)[0].taken,0);
});
test('scene state cancels after logout and never awards delayed items afterwards',t=>{
 const f=captain(t);apply(f,'point_punch');PM.emitPlayerLogout({player:f.p,username:f.p.getUsername()});ticks(30);
 assert.equal(f.p.getInventory().getValidItems().length,0);assert.equal(scenes.states.has(f.p),false);
});
test('stale scene cleanup never releases a newer movement hold or removes a replacement overlay',t=>{
 const f=captain(t);apply(f,'alco_sol');f.p.getMovementQueue().setBlockMovement(true);
 f.p.getPacketSender().sendSubInterface((161<<16)|1,174,1);const replacement=f.p.getPacketSender().getSubInterfaceAt((161<<16)|1);
 ticks(24);assert.equal(f.p.getMovementQueue().isMovementBlocked(),true);assert.equal(f.p.getPacketSender().getSubInterfaceAt((161<<16)|1),replacement);
});
test('banana uses the cached Sailing transform and logout restores only its own transformation',t=>{
 const f=captain(t);apply(f,'banana_daiquiri');assert.equal(f.p.getNpcTransformationId(),c.CacheDefinitions.getNpcId('sailing_charting_drink_crate_banana_daiquiri_transmog'));
 f.p.setNpcTransformationId(c.CacheDefinitions.getNpcId('coins_transmog'));PM.emitPlayerLogout({player:f.p,username:f.p.getUsername()});assert.equal(f.p.getNpcTransformationId(),c.CacheDefinitions.getNpcId('coins_transmog'));
});
test('Unmorph ends the banana daiquiri and the reddest rum',t=>{
 for(const key of ['banana_daiquiri','reddest_rum']){
  const f=captain(t);apply(f,key);assert.ok(f.p.getNpcTransformationId()>0,key);
  assert.equal(PM.emitInterfaceActionClick({player:f.p,buttonId:136<<16,action:-1,groupId:136,childId:0,handled:false}),true);
  assert.ok(!(f.p.getNpcTransformationId()>0),key);assert.equal(f.p.getPacketSender().isChatboxInterface(136),false);
 }
});
const unmorphDrink=p=>assert.equal(PM.emitInterfaceActionClick({player:p,buttonId:136<<16,action:-1,groupId:136,childId:0,handled:false}),true);
const human=(p,why)=>{assert.equal(p.getNpcTransformationId(),-1,why);assert.equal(p.getPacketSender().isChatboxInterface(136),false,why);};
for(const [first,second]of [['banana_daiquiri','reddest_rum'],['reddest_rum','banana_daiquiri']])for(const [end,cut]of [
 ['Unmorph',f=>unmorphDrink(f.p)],['logout',f=>PM.emitPlayerLogout({player:f.p,username:f.p.getUsername()})],['death',f=>PM.emitPlayerBeforeDeath({player:f.p})],
])test(`${end} after ${first} then ${second} leaves a human`,t=>{
 const f=captain(t);apply(f,first);apply(f,second);cut(f);
 if(end==='Unmorph')human(f.p);else assert.equal(f.p.getNpcTransformationId(),-1);
});
test('Unmorph after a drink taken in a ring form leaves a human who can wear the ring again',t=>{
 const f=captain(t),id=7927,inv=f.p.getInventory();inv.adds(id,1);f.p.setNeedsPlacement(false); // boarding's move, over once a client tick has run
 const wear=()=>{const slot=inv.getSlotForItemId(id);PM.emitItemAction({player:f.p,itemId:id,item:inv.getItems()[slot],slot,interfaceId:149,clickType:c.CacheDefinitions.getItem(id).inventoryActions.indexOf('Wear')+1});};
 wear();assert.ok(f.p.getNpcTransformationId()>0,'the ring form');
 apply(f,'banana_daiquiri');PM.emitPlayerProcess({player:f.p});unmorphDrink(f.p);human(f.p);
 wear();assert.ok(f.p.getNpcTransformationId()>0,'the ring works again');
});
test('all65 bottles have an explicit mechanical or intentionally flavour-only handler',()=>{
 const npc=new Set(Object.keys(common.DATA?.spots??{}));
 const data=require('../plugins/skills/sailing/data/charting.json');
 const missing=[];let n=0;
 for(const [key,row]of Object.entries(data.spots))if(key.startsWith('drink_crate_')){
  n++;const short=key.slice('drink_crate_'.length);
  if(!stats.HANDLERS[short]&&!scenes.HANDLERS[short]&&!scenes.TRAVEL_KEYS.has(short)&&!row.drink?.effect&&!['puzzlers_poteen','fishier_stout'].includes(short))missing.push(key);
 }
 assert.equal(n,65);assert.deepEqual(missing,[]);
});
const DRINK_ROWS=Object.entries(require('../plugins/skills/sailing/data/charting.json').spots).filter(([key])=>key.startsWith('drink_crate_'));
for(const [key]of DRINK_ROWS)test(`native drink dispatch consumes and charts ${key}`,t=>{
 const f=captain(t),p=f.p,spot=common.spotByKey(key);
 drinks.drinks();p.setAttribute('charting:drink-no-warning',true);
 p.setAttribute("quest.prying_times.stage",35);
 p.getPacketSender().sendVarbit(18317,35);
 const bottle=new c.Item(spot.item,1,{probe:key});p.getInventory().add(bottle);
 const slot=p.getInventory().getSlotForItemId(spot.item);
 assert.equal(PM.emitItemAction({player:p,item:p.getInventory().get(slot),itemId:spot.item,slot,clickType:2,option:'Drink',handled:false}),true);
 if(drinks.DANGEROUS_DRINKS.has(key)){
  const {MultiChatboxPrompt}=require('../dist/game/model/menu/MultiChatboxPrompt');
  for(let i=0;i<5&&!MultiChatboxPrompt.getPending(p);i++)p.getDialogueManager().advance();
  const menu=MultiChatboxPrompt.getPending(p);assert.ok(menu);
  assert.equal(MultiChatboxPrompt.handleInterfaceActionClick({player:p,groupId:219,childId:1,buttonId:(219<<16)|1,slot:1,action:1}),true);
 }
 assert.equal(p.getInventory().getAmount(spot.item),0);
 assert.equal(common.isCharted(p,spot),true);
 if(!scenes.states.has(p))assert.equal(p.getAttribute('charting:drink-cinematic')??null,null);
});
test('drinks cannot be consumed ashore or while personally navigating',t=>{
 const f=captain(t),p=f.p,spot=common.spotByKey('drink_crate_smuggled_rum');drinks.drinks();p.getInventory().adds(spot.item,1);
 p.setAttribute('charting:drink-no-warning',true);f.boat.helmPlayerId=p.getIndex();
 drinks.drink({player:p,itemId:spot.item,slot:0,option:'Drink',handled:false});assert.equal(p.getInventory().getAmount(spot.item),1);assert.equal(common.isCharted(p,spot),false);
 f.boat.helmPlayerId=undefined;travel.relocate(p,'port_sarim');
 drinks.drink({player:p,itemId:spot.item,slot:0,option:'Drink',handled:false});assert.equal(p.getInventory().getAmount(spot.item),1);assert.equal(common.isCharted(p,spot),false);
});
test('alone at sea holds control through the recorded 146-tick scene and fade-in without mooring the ship',t=>{
 const f=captain(t);f.boat.moveMode=2;apply(f,'alone_at_sea');
 const ask=()=>{const q={player:f.p,allow:true};for(const hook of PM.canLogoutHooks)hook.handler(q);return q.allow;};
 assert.equal(ask(),false);ticks(147);assert.equal(ask(),false);assert.equal(f.boat.moveMode,2);
 ticks(1);assert.equal(ask(),true);assert.equal(f.p.getMovementQueue().isMovementBlocked(),false);
});
test('banker draught puts ordinary charting tools into the tools compartment',t=>{
 const f=captain(t);
 const id=require('../plugins/skills/sailing/Cargo.Sailing').toolAt(3).give[0];
 assert.ok(id);f.p.getInventory().adds(id,1);travel.bank(f.p);
 assert.equal(f.p.getSailing().tools.includes(3),true);assert.equal(f.p.getInventory().getAmount(id),0);
});
test('full waterskin protects the final crocodile dehydration hit, not the three initial crying hits',t=>{
 const f=captain(t);f.p.getInventory().adds(c.ItemIdentifiers.WATERSKIN_4_,1);apply(f,'crocodile_tears');ticks(15);
 assert.equal(hitTotal(f.p),3);assert.equal(f.p.getInventory().getAmount(c.ItemIdentifiers.WATERSKIN_0_),1);
});
test('fishtongue prevents a crew command then releases the restriction',t=>{
 const f=captain(t);apply(f,'fishtongue_tonic');
 const q={player:f.p,allowed:true};PM.emitCustomEvent('sailing:can-order-crew',q);assert.equal(q.allowed,false);
 ticks(100);const next={player:f.p,allowed:true};PM.emitCustomEvent('sailing:can-order-crew',next);assert.equal(next.allowed,true);
});
function completed(p,key){const q=require('../plugins/quests/QuestRuntime').getRegisteredQuests().find(x=>x.key===key);assert.ok(q,key);q.setStage(p,q.completionValue);}
for(const key of ['myths_mixer','destructors_cocktail','creators_cocktail','underground_milk','crystal_vodka','ogre_prayer'])test(`${key} uses the real self-damage queue and can be lethal`,t=>{
 const f=captain(t);f.p.setHitpoints(1);stats.apply(f.p,common.spotByKey('drink_crate_'+key));hitTotal(f.p);assert.equal(f.p.getHitpoints(),0);
});
for(const [key,cape]of [['destructors_cocktail','soul_cape_red'],['creators_cocktail','soul_cape_blue']])test(`${key} honours its actual equipped cape and rejects the other colour`,t=>{
 const f=captain(t);f.p.getEquipment().setItem(c.Equipment.CAPE_SLOT,new c.Item(c.CacheDefinitions.getObjId(cape),1));apply(f,key);assert.equal(hitTotal(f.p),0);
 const g=captain(t);const other=cape==='soul_cape_red'?'soul_cape_blue':'soul_cape_red';g.p.getEquipment().setItem(c.Equipment.CAPE_SLOT,new c.Item(c.CacheDefinitions.getObjId(other),1));apply(g,key);assert.equal(hitTotal(g.p),33);
});
test('potion immunity prevents new poison while venom and disease use their shared owners',t=>{
 const f=captain(t);apply(f,'spinners_gasp');assert.equal(f.p.getPoisonDamage(),16);assert.equal(c.CombatPoisonEffect.damageFromSeverity(16),4);
 apply(f,'crystal_water');assert.equal(f.p.getPoisonDamage(),0);apply(f,'spinners_gasp');assert.equal(f.p.getPoisonDamage(),0);
 const g=captain(t);apply(g,'zogres_kiss');assert.equal(c.CombatPoisonEffect.damageFromSeverity(g.p.getPoisonDamage()),5);
 const state={player:g.p};PM.emitCustomEvent('disease:state',state);assert.ok(state.value>0);
 apply(g,'zul_rye');assert.equal(g.p.isVenomed(),true);apply(g,'crystal_water');assert.equal(g.p.isVenomed(),false);assert.ok(g.p.getPoisonDamage()>0);
});
test('cola restores health and boosts all ordinary skills, without boosting Prayer or Hitpoints',t=>{
 const f=captain(t);f.p.setHitpoints(10);f.p.getSkillManager().setCurrentLevels(c.Skill.PRAYER,20);apply(f,'suqah_cola');
 assert.equal(f.p.getHitpoints(),99);assert.equal(current(f.p,'PRAYER'),20);for(const s of c.Skill.values())if(s!==c.Skill.HITPOINTS&&s!==c.Skill.PRAYER)assert.equal(f.p.getSkillManager().getCurrentLevel(s),100);
});
test('smuggled rum and Dognose use level scaling rather than a random fixed-size boost',t=>{
 const f=captain(t);f.p.getSkillManager().setMaxLevel(c.Skill.STRENGTH,60).setCurrentLevels(c.Skill.STRENGTH,60).setCurrentLevels(c.Skill.ATTACK,62);
 apply(f,'smuggled_rum');assert.equal(current(f.p,'STRENGTH'),64);assert.equal(current(f.p,'ATTACK'),58);
 f.p.getSkillManager().setMaxLevel(c.Skill.COOKING,99).setCurrentLevels(c.Skill.COOKING,99).setCurrentLevels(c.Skill.FARMING,94);apply(f,'dognose_draught');assert.equal(current(f.p,'COOKING'),102);assert.equal(current(f.p,'FARMING'),91);
});
test('Abyss and Isafdar relocation require their real quest prerequisites and never consume ordinary cargo',t=>{
 for(const [key,quest]of [['portal_perry','enter_the_abyss'],['elven_wine','regicide']]){
  const f=captain(t);f.owned.cargo=[{id:c.ItemIdentifiers.CANNONBALL,amount:50}];const before=f.p.getLocation().clone();
  assert.equal(travel.travel(f.p,key),false);assert.ok(f.p.getLocation().equals(before));assert.ok(c.Sailing.instanceAboard(f.p));
  completed(f.p,quest);assert.equal(travel.travel(f.p,key),true);assert.deepEqual(f.owned.cargo,[{id:c.ItemIdentifiers.CANNONBALL,amount:50}]);
 }
});
test('teleblock refuses relocation before moving the player or touching their cargo',t=>{
 const f=captain(t);f.p.getCombat().getTeleblockTimer().start(300);f.owned.cargo=[{id:c.ItemIdentifiers.CANNONBALL,amount:10}];
 assert.equal(travel.travel(f.p,'slug_balm'),false);assert.equal(c.Sailing.instanceAboard(f.p),f.boat);assert.deepEqual(f.owned.cargo,[{id:c.ItemIdentifiers.CANNONBALL,amount:10}]);
});
test('winter sun uses the recorded and Wiki-map destination and chooses a safe dock by sails',t=>{
 const f=captain(t);travel.travel(f.p,'winter_sun');assert.deepEqual([f.p.getLocation().getX(),f.p.getLocation().getY()],[3317,2982]);assert.equal(f.owned.location.dock,'port_sarim');
 const g=captain(t);g.owned.parts={...g.owned.parts,sails:1};assert.ok(require('../plugins/skills/sailing/BoatParts.Sailing').boatStats(g.owned).stormResistance>0);
 travel.travel(g.p,'winter_sun');assert.equal(g.owned.location.dock,'ruins_of_unkah');
});
test('elven wine preserves its land destination while unsupported vessels dock at Port Sarim',t=>{
 const f=captain(t);completed(f.p,'regicide');travel.travel(f.p,'elven_wine');assert.equal(f.owned.location.dock,'port_sarim');assert.deepEqual([f.p.getLocation().getX(),f.p.getLocation().getY()],[2216,3158]);
 const g=captain(t);completed(g.p,'regicide');g.owned.parts={...g.owned.parts,keel:4};assert.ok(require('../plugins/skills/sailing/BoatParts.Sailing').boatStats(g.owned).crystalFleckedResistance>0);
 travel.travel(g.p,'elven_wine');assert.equal(g.owned.location.dock,'port_tyras');
});
test('exiles welcome samples exactly five canonical Lunar destinations, never Ourania or the Wilderness',t=>{
 const seen=[];for(let i=0;i<5;i++){
  const f=captain(t);const mock=t.mock.method(Math,'random',()=>i/5+.01);travel.travel(f.p,'exiles_welcome');mock.mock.restore();
  seen.push([f.p.getLocation().getX(),f.p.getLocation().getY()]);assert.equal(f.owned.location.dock,'port_sarim');
 }
 const expected=c.LunarSpells.getTeleportDestinations().filter(s=>['catherby teleport','waterbirth teleport','khazard teleport','barbarian teleport','fishing guild teleport'].includes(s.name)).map(s=>[s.destination.x,s.destination.y]);assert.deepEqual(seen,expected);
 const f=captain(t);completed(f.p,'lunar_diplomacy');travel.travel(f.p,'exiles_welcome');assert.equal(f.owned.location.dock,'lunar_isle');
});
test('KGP martini creates its actual penguin actor, then uses the quest-aware dock without losing supplies',t=>{
 const f=captain(t);f.owned.cargo=[{id:c.ItemIdentifiers.CANNONBALL,amount:5}];apply(f,'kgp_martini');
 const s=scenes.states.get(f.p).get('kgp_martini');assert.equal(s.actor.getId(),c.NpcIdentifiers.KGP_AGENT);ticks(11);
 assert.equal(f.owned.location.dock,'port_sarim');assert.deepEqual(f.owned.cargo,[{id:c.ItemIdentifiers.CANNONBALL,amount:5}]);assert.equal(s.actor.isRegistered(),false);
});
test('a guest relocation cannot dock or strip cargo from the captain boat',t=>{
 const host=captain(t),guest=captain(t);travel.relocate(guest.p,'the_pandemonium');
 // Move the host to the dock through the canonical docking API before boarding as guest.
 travel.relocate(host.p,'the_pandemonium');assert.equal(c.Sailing.board(host.p,'the_pandemonium'),null);
 const boat=c.Sailing.instanceAboard(host.p);host.owned.cargo=[{id:c.ItemIdentifiers.CANNONBALL,amount:7}];
 assert.equal(c.Sailing.boardAsGuest(guest.p,host.p,'the_pandemonium',3),null);
 apply(guest,'sea_shandy');ticks(12);
 assert.equal(c.Sailing.instanceAboard(host.p),boat);
 assert.deepEqual(host.owned.cargo,[{id:c.ItemIdentifiers.CANNONBALL,amount:7}]);
 assert.equal(c.Sailing.guestBoat(guest.p),undefined);
 assert.equal(c.BoatManager.getBoatAboard(guest.p),undefined);
 assert.equal(c.BoatManager.getDeck(boat).hasMember(guest.p),false);
 assert.equal(c.Sailing.guestsOf(boat).includes(guest.p),false);
 assert.deepEqual(guest.p.getSailing().returnPoint,c.Sailing.getDock('port_sarim').landing);
});
test('Barracuda brew can knock a raft occupant into the water and its continuing damage stops at disembark',t=>{
 const f=captain(t,'raft'),before=f.p.getLocation().clone();const mock=t.mock.method(c.RegionManager,'blocked',()=>true);
 apply(f,'barracuda_brew');ticks(7);assert.ok(!f.p.getLocation().equals(before));assert.ok(hitTotal(f.p)>=8);
 travel.relocate(f.p,'port_sarim');const hp=f.p.getHitpoints();ticks(15);hitTotal(f.p);assert.equal(f.p.getHitpoints(),hp);mock.mock.restore();
});
test('camera and temporary-form cleanup runs on death and never persists a drink session object',t=>{
 const f=captain(t);apply(f,'alco_sol');assert.equal(typeof f.p.getAttribute('charting:drink-cinematic'),'number');
 PM.emitPlayerBeforeDeath?.({player:f.p});scenes.cleanup({player:f.p});assert.equal(scenes.states.has(f.p),false);assert.equal(f.p.getMovementQueue().isMovementBlocked(),false);
});
test('four real warm clothing slots protect against Weiss meltwater, three do not',t=>{
 const f=captain(t);for(const [slot,key]of [[c.Equipment.HEAD_SLOT,'PYROMANCER_HOOD'],[c.Equipment.BODY_SLOT,'PYROMANCER_GARB'],[c.Equipment.LEG_SLOT,'PYROMANCER_ROBE'],[c.Equipment.FEET_SLOT,'PYROMANCER_BOOTS']])f.p.getEquipment().setItem(slot,new c.Item(c.ItemIdentifiers[key],1));
 assert.equal(require('../plugins/minigames/wintertodt/Warmth.Wintertodt').warmItems(f.p),4);apply(f,'weiss_meltwater');assert.equal(hitTotal(f.p),0);
 f.p.getEquipment().deleteAtSlot(c.Equipment.FEET_SLOT,1,false);apply(f,'weiss_meltwater');assert.equal(hitTotal(f.p),33);
});
test('temporary control flags are cleared on relog without replaying the old scene',t=>{
 const f=captain(t);f.p.setAttribute('charting:drink-cinematic',123);f.p.setAttribute('charting:fishtongue-active',124);
 PM.emitPlayerLogin({player:f.p,username:f.p.getUsername(),isNewAccount:false});
 assert.equal(f.p.getAttribute('charting:drink-cinematic'),null);assert.equal(f.p.getAttribute('charting:fishtongue-active'),null);assert.equal(scenes.states.has(f.p),false);
});
for(const key of ['slug_balm','way_home','elven_wine','kgp_martini','winter_sun','portal_perry','sea_shandy','exiles_welcome','bankers_draught','sea_spray','alco_sol','endless_night','mango_gin','fishtongue_tonic','crocodile_tears','headless_unicornman'])test(`delayed ${key} finishes or cancels without leaving a control lock`,t=>{
 const f=captain(t),errors=[];t.mock.method(console,'error',(...args)=>errors.push(args.map(String).join(' ')));
 apply(f,key);ticks(140);assert.equal(scenes.states.has(f.p),false);assert.equal(f.p.getAttribute('charting:drink-cinematic')??null,null);assert.equal(errors.length,0,errors.join('\n'));
});
test('content potion effects reuse real restoration without consuming a potion or counting a sip',t=>{
 const f=captain(t),id=c.ItemIdentifiers.PRAYER_POTION_4_;f.p.getInventory().adds(id,1);const before=f.p.getAttribute('potions:sipped');f.p.getSkillManager().setCurrentLevels(c.Skill.PRAYER,20);
 const q={player:f.p,name:'Prayer potion',applied:false};PM.emitCustomEvent('potions:apply-effect',q);assert.equal(q.applied,true);assert.equal(current(f.p,'PRAYER'),51);
 PM.emitCustomEvent('potions:apply-effect',q);assert.equal(current(f.p,'PRAYER'),51);assert.equal(f.p.getInventory().getAmount(id),1);assert.equal(f.p.getAttribute('potions:sipped'),before);
 const unknown={player:f.p,name:'Nonexistent potion',applied:false};PM.emitCustomEvent('potions:apply-effect',unknown);assert.equal(unknown.applied,false);
});
test('impling rewards use real lootable jars rather than the unused Lucky jar',t=>{
 const names=['BABY','YOUNG','GOURMET','EARTH','ESSENCE','ECLECTIC','NATURE','MAGPIE','NINJA','DRAGON','CRYSTAL'];
 for(let i=0;i<names.length;i++){
  const f=captain(t);const mock=t.mock.method(Math,'random',()=>i/names.length+.001);apply(f,'drunk_impling');mock.mock.restore();
  const item=f.p.getInventory().getValidItems()[0];assert.equal(item.getId(),c.ItemIdentifiers[names[i]+'_IMPLING_JAR']);assert.ok(c.CacheDefinitions.getItem(item.getId()).inventoryActions.includes('Loot'));
 }
});
test('alco-sol respects the colourful-fades setting and sends the correct final colour',t=>{
 for(const disabled of [0,1]){
  const f=captain(t);f.p.getPacketSender().sendVarbit(c.CacheDefinitions.getVarbitId('settings_colourful_fade_disabled'),disabled);
  const sent=[];const original=f.p.getPacketSender().sendSubInterface.bind(f.p.getPacketSender());
  t.mock.method(f.p.getPacketSender(),'sendSubInterface',(...args)=>{sent.push(args);return original(...args);});
  apply(f,'alco_sol');const args=sent[0][3].postScripts[0].args;
  assert.equal(args[0],disabled?0:0xffffff);assert.equal(args[2],disabled?0:0xffffff);
 }
});
test('warm-clothing recognition for drinks does not depend on the Wintertodt minigame being enabled',t=>{
 const f=captain(t);t.mock.method(require('../plugins/minigames/wintertodt/Shared.Wintertodt'),'core',()=>null);
 apply(f,'weiss_meltwater');assert.equal(hitTotal(f.p),33);
});


test('recorded aboard/navigation message boxes precede the warning and retain the bottle',t=>{
 const f=captain(t),spot=common.spotByKey('drink_crate_smuggled_rum'),boxes=[];
 f.p.getInventory().adds(spot.item,1);f.p.setAttribute('charting:drink-no-warning',false);
 const dm=f.p.getDialogueManager(),original=dm.startDialogues.bind(dm);
 t.mock.method(dm,'startDialogues',chain=>{boxes.push([...chain.getDialogues().values()].map(d=>d.getText?.()));return original(chain);});
 f.boat.helmPlayerId=f.p.getIndex();drinks.drink({player:f.p,itemId:spot.item,slot:0,option:'Drink',handled:false});
 assert.deepEqual(boxes,[["You shouldn't drink whilst navigating a boat."]]);
 f.boat.helmPlayerId=undefined;travel.relocate(f.p,'port_sarim');boxes.length=0;
 drinks.drink({player:f.p,itemId:spot.item,slot:0,option:'Drink',handled:false});
 assert.deepEqual(boxes,[["The label on the bottle indicates the drink would be best appreciated on deck. You should return to your boat before you drink it."]]);
 assert.equal(f.p.getInventory().getAmount(spot.item),1);assert.equal(common.isCharted(f.p,spot),false);
});

test('soul dialogue uses the recorded complete first branch, captured repeat, and independent graphic slots',t=>{
 const f=captain(t),chains=[],dm=f.p.getDialogueManager(),original=dm.startDialogues.bind(dm),slots=[];
 t.mock.method(dm,'startDialogues',chain=>{chains.push([...chain.getDialogues().values()].map(d=>d.getText()));return original(chain);});
 const originalSlot=f.p.performGraphicInSlot.bind(f.p);
 t.mock.method(f.p,'performGraphicInSlot',(slot,graphic)=>{slots.push([slot,graphic.getId()]);return originalSlot(slot,graphic);});
 stats.apply(f.p,common.spotByKey('drink_crate_soul_bottle'));
 assert.deepEqual(chains[0],[
  'Something taps you on the shoulder. You feel the presence of Death.','What do you think you are doing?',"Death? I'm just charting the sea!",'How does that involve desecrating souls?','I was just enjoying a drink!','That was a trapped soul, you fool.','I thought it was just some sort of marketing nonsense!',"Well it wasn't. Hold still whilst I extract your unfortunate victim.",'You feel a painful shiver in your spine.','It is done. Do not be so careless again, or I shall not be so forgiving.',"I'm so sorry!"
 ]);
 f.p.performGraphic(new c.Graphic(2871,0,92));const originalGraphic=f.p.performGraphic.bind(f.p),ordinary=[];
 t.mock.method(f.p,'performGraphic',g=>{ordinary.push(g.getId());return originalGraphic(g);});
 stats.apply(f.p,common.spotByKey('drink_crate_soul_juice'));
 assert.deepEqual(chains[1],[
  'Something grips you hard on the shoulder. You shiver in agony.','Did you forget our last little chat?',"Not at all! This isn't another real soul is it?",'You feel death nod inside your head.','Let me extract this poor soul.','You feel a painful shiver in your spine.','It is done. Consider this pain next time you uncork any bottle. Do not let me have to talk to you a third time.',"I'll be more careful, I promise!",'Hmph.'
 ]);
 assert.equal(f.p.getAnimation().getId(),8317);assert.deepEqual(slots,[[1,726]]);assert.deepEqual(ordinary,[],'repeat does not replace the drink graphic in slot 0');assert.equal(hitTotal(f.p),89);
});

test('Alone at Sea message boxes, music and fades follow recording 940',t=>{
 const f=captain(t),lines=[],out=f.p.getPacketSender(),start=c.World.processCycle,fades=[],songs=[],send=c.StatementDialogue.send.bind(c.StatementDialogue),continuations=[];
 t.mock.method(c.StatementDialogue,'send',(player,text,canContinue=true)=>{lines.push([c.World.processCycle-start,text]);continuations.push(canContinue);return send(player,text,canContinue);});
 const sub=out.sendSubInterface.bind(out);t.mock.method(out,'sendSubInterface',(...args)=>{if(args[0]===((161<<16)|1)&&args[1]===174&&args[3]?.postScripts?.[0]?.scriptId===948)fades.push([c.World.processCycle-start,args[3].postScripts[0].args]);return sub(...args);});
 t.mock.method(out,'sendSong',(id,fade)=>{songs.push([c.World.processCycle-start,id,fade]);return out;});
 const script=out.sendInterfaceScript.bind(out);t.mock.method(out,'sendInterfaceScript',(id,args)=>{if(id===948)fades.push([c.World.processCycle-start,args]);return script(id,args);});
 apply(f,'alone_at_sea');ticks(148);
 assert.deepEqual(lines,[[0,'You close your eyes and sip the drink.'],[13,'This moment is just for you.'],[26,'Enjoy it.'],[41,'Savour it.'],[58,'Cast your worries aside.'],[77,'Take a deep breath.'],[98,'Take another deep breath.'],[121,'Just relax, you have nowhere to be.'],[146,'You are not sure how much time has passed, but the drink was lovely.']]);
 assert.deepEqual(fades,[[11,[0,255,0,0,50]],[146,[0,0,0,255,50]]]);
 assert.deepEqual(songs,[[11,147,{fadeOutDelay:0,fadeOutSpeed:50,fadeInDelay:0,fadeInSpeed:0}]]);
 assert.deepEqual(continuations,[false,false,false,false,false,false,false,false,true]);
 assert.equal(out.getChatboxGroupId(),229);assert.equal(out.getChatboxOwner(),undefined);
 assert.equal(scenes.states.has(f.p),false);assert.equal(f.p.getMovementQueue().isMovementBlocked(),false);
 f.p.getDialogueManager().advance();assert.equal(out.getChatboxGroupId(),-1);
});

test('a volume raised from 0 leaves the Alone at Sea silence be',t=>{
 const f=captain(t),session=new PlayerSession({isOpen:()=>true,send:()=>true}),songs=[];session.setPlayer(f.p);
 t.mock.method(session,'sendClientPacket',packet=>{if(packet[0]===133)songs.push(packet.readUInt16BE(packet.length-10));return true;});
 f.p.getSession=()=>session;session.setCurrentMusicTrack(834);f.p.getPacketSender().sendSong(834);
 apply(f,'alone_at_sea');ticks(20);assert.deepEqual(songs,[834,147]);
 for(const varp of [168,3796]){songs.length=0;f.p.applyAudioSettingFromClient(varp,0);f.p.applyAudioSettingFromClient(varp,50);ticks(3);assert.deepEqual(songs,[147],`${varp}: no song`);}
});

for(const mode of ['SHUFFLE_MODE','SINGLE_MODE'])test(`Alone at Sea leaves the player's own song playing in ${mode}`,t=>{
 const f=captain(t),songs=[];f.p.setAudioSetting(c.Music.MODE_VARP,c.Music[mode]);
 t.mock.method(f.p.getPacketSender(),'sendSong',id=>{songs.push(id);return f.p.getPacketSender();});
 apply(f,'alone_at_sea');ticks(148);
 assert.deepEqual(songs,[]);assert.equal(scenes.states.has(f.p),false);
});

for(const [key,quest,destination,wake]of [['elven_wine','regicide',[2216,3158],'And wake up somewhere strange.'],['portal_perry','enter_the_abyss',[3039,4829],'And wake up somewhere strange.'],['slug_balm',null,[2697,3283],'You wake up somewhere strange with your strength and mind sapped.']])test(`recorded ${key} relocation lands at +3 and wakes at +6`,t=>{
 const f=captain(t);if(quest)completed(f.p,quest);const before=f.p.getLocation().clone();apply(f,key);ticks(2);assert.ok(f.p.getLocation().equals(before));ticks(1);
 assert.deepEqual([f.p.getLocation().getX(),f.p.getLocation().getY()],destination);assert.equal(f.messages.includes(wake),false);
 ticks(3);assert.equal(f.messages.filter(s=>s===wake).length,1);ticks(2);assert.equal(scenes.states.has(f.p),false);
});

test('KGP blackout at +5, relocation at +6 and wake-up at +9 match recording 948',t=>{
 const f=captain(t),before=f.p.getLocation().clone();apply(f,'kgp_martini');ticks(5);
 assert.ok(f.p.getLocation().equals(before));assert.ok(f.messages.includes('... something cold and wet hits you, and you black out...'));
 ticks(1);assert.deepEqual([f.p.getLocation().getX(),f.p.getLocation().getY()],[2701,3806]);
 assert.equal(f.messages.includes('And wake up somewhere strange.'),false);ticks(3);assert.ok(f.messages.includes('And wake up somewhere strange.'));ticks(2);assert.equal(scenes.states.has(f.p),false);
});

for(const [key,destination,wake] of [
 ['winter_sun',[3317,2982],'And wake up somewhere strange, with an extremely dry mouth.'],
 ['exiles_welcome',null,'And wake up somewhere strange.'],
]) test(`recorded ${key} wake line arrives at +6`,t=>{
 const f=captain(t);apply(f,key);ticks(3);
 if(destination)assert.deepEqual([f.p.getLocation().getX(),f.p.getLocation().getY()],destination);
 assert.equal(f.messages.includes(wake),false);ticks(3);assert.equal(f.messages.filter(x=>x===wake).length,1);
});
for(const [key,teleblock] of [['portal_perry',false],['elven_wine',false],['slug_balm',true]])test(`refused ${key} still blacks out and wakes in place at +6`,t=>{
 const f=captain(t),before=f.p.getLocation().clone(),out=f.p.getPacketSender(),fades=[];
 if(teleblock)f.p.getCombat().getTeleblockTimer().start(300);
 f.owned.cargo=[{id:c.ItemIdentifiers.CANNONBALL,amount:5}];
 const send=out.sendSubInterface.bind(out);t.mock.method(out,'sendSubInterface',(...args)=>{if(args[1]===174)fades.push(args);return send(...args);});
 apply(f,key);ticks(2);assert.ok(f.messages.some(x=>x.includes('black out')));assert.equal(fades.length,1);
 ticks(3);assert.equal(f.messages.some(x=>x.includes('wake up exactly')),false);ticks(1);
 assert.ok(f.messages.includes(key==='slug_balm'?'You wake up exactly where you were with your strength and mind sapped.':'And wake up exactly where you were.'));
 assert.ok(f.p.getLocation().equals(before));assert.equal(c.Sailing.instanceAboard(f.p),f.boat);assert.deepEqual(f.owned.cargo,[{id:c.ItemIdentifiers.CANNONBALL,amount:5}]);
 ticks(1);assert.equal(scenes.states.has(f.p),true);assert.ok(out.getSubInterfaceAt((161<<16)|1));
 ticks(1);assert.equal(scenes.states.has(f.p),false);assert.equal(f.p.getMovementQueue().isMovementBlocked(),false);
});
test('Ultimate Ironman banker blackout uses its fight line without depositing inventory',t=>{
 const f=captain(t);f.p.setAttribute(require('../plugins/modes/ironman/Common.Ironman').MODE_ATTRIBUTE,'ultimate');
 f.p.getInventory().adds(c.ItemIdentifiers.CANNONBALL,5);apply(f,'bankers_draught');ticks(6);
 assert.ok(f.messages.includes('You have a vague recollection that you had a fist fight with a banker.'));
 assert.equal(f.messages.some(x=>x.includes('accessed your bank')),false);assert.equal(f.p.getInventory().getAmount(c.ItemIdentifiers.CANNONBALL),5);
 assert.equal(hitTotal(f.p),9);
});
for(const done of [false,true])test(`endless night quest-aware recollection: completion=${done}`,t=>{
 const f=captain(t);if(done)completed(f.p,'throne_of_miscellania');apply(f,'endless_night');ticks(3);
 const absent="Try as you might, you can't remember what you did. You just know it was bad.";
 const present="You remember spending a lot of time on Miscellania, and don't think they will thank you for it.";
 assert.ok(f.messages.includes(done?present:absent));assert.equal(f.messages.includes(done?absent:present),false);
});
test('way home without a house uses Rimmington without a tablet refusal',t=>{
 const f=captain(t);apply(f,'way_home');ticks(7);
 const at=require('../plugins/skills/construction/data/house-locations.json')[0];
 assert.deepEqual([f.p.getLocation().getX(),f.p.getLocation().getY()],[at.x,at.y]);
 assert.equal(f.messages.some(x=>x.includes('do not own a house')),false);
});
const ALWAYS_WARN=['blue_lagoon','corpse_reviver','creators_cocktail','destructors_cocktail','crocodile_tears','crystal_vodka','fish_stoutier','fishier_stout','monkfish_stout','myths_mixer','possible_albumen','roberts_port','snake_gravy','soul_bottle','soul_juice','underground_milk','weiss_meltwater','zogres_kiss','zul_rye'];
for(const key of ALWAYS_WARN)test(`dangerous ${key} ignores general opt-out and requires an explicit Yes`,t=>{
 const f=captain(t),spot=common.spotByKey('drink_crate_'+key),texts=[];drinks.drinks();
 f.p.setAttribute('charting:drink-no-warning',true);f.p.getInventory().adds(spot.item,1);
 const dm=f.p.getDialogueManager(),original=dm.startDialogues.bind(dm);
 t.mock.method(dm,'startDialogues',chain=>{texts.push([...chain.getDialogues().values()][0].getText());return original(chain);});
 PM.emitItemAction({player:f.p,item:f.p.getInventory().get(0),itemId:spot.item,slot:0,clickType:2,option:'Drink',handled:false});
 assert.equal(f.p.getInventory().getAmount(spot.item),1);assert.equal(common.isCharted(f.p,spot),false);
 assert.equal(texts[0],"You take a close look at the expiry date on this drink. It looks like it will be extremely potent and dangerous. Are you sure you want to drink this?");
 const {MultiChatboxPrompt}=require('../dist/game/model/menu/MultiChatboxPrompt');
 for(let i=0;i<5&&!MultiChatboxPrompt.getPending(f.p);i++)dm.advance();
 assert.ok(MultiChatboxPrompt.getPending(f.p));
 MultiChatboxPrompt.handleInterfaceActionClick({player:f.p,groupId:219,childId:1,buttonId:(219<<16)|1,slot:2,action:1});
 assert.equal(f.p.getInventory().getAmount(spot.item),1);assert.equal(common.isCharted(f.p,spot),false);
});

// Trace the real scheduler and packet methods, rather than replacing scene handlers.
function drinkTimeline(t,f){
 const start=c.World.processCycle,log={lines:[],say:[],hits:[],fades:[],closed:[],boxes:[],walks:[]},out=f.p.getPacketSender();
 function record(target,method,fn){const original=target[method].bind(target);t.mock.method(target,method,(...args)=>{fn(c.World.processCycle-start,...args);return original(...args);});}
 record(f.p,'sendMessage',(at,text)=>log.lines.push([at,text]));
 record(f.p,'forceChat',(at,text)=>log.say.push([at,text]));
 record(f.p.getCombat().getHitQueue(),'addPendingDamage',(at,hits)=>log.hits.push([at,hits.map(x=>x.getDamage())]));
 record(out,'sendSubInterface',(at,uid,group,type,options)=>{if(group===174)log.fades.push([at,options.postScripts[0].args]);});
 record(out,'sendInterfaceScript',(at,id,args)=>{if(id===948)log.fades.push([at,args]);});
 record(out,'closeSubInterface',(at,uid)=>{if(uid===((161<<16)|1))log.closed.push(at);});
 record(c.StatementDialogue,'send',(at,p,text,canContinue=true)=>{if(p===f.p)log.boxes.push([at,text,canContinue]);});
 record(f.p.getMovementQueue(),'addSteps',(at)=>log.walks.push(at));
 return log;
}
for(const key of ['slug_balm','way_home','elven_wine','kgp_martini','winter_sun','portal_perry','sea_shandy','exiles_welcome','bankers_draught'])test(`review regression: ${key} keeps overlay for both fade-in ticks`,t=>{
 const f=captain(t),log=drinkTimeline(t,f),wake=key==='kgp_martini'?9:6,out=f.p.getPacketSender();
 if(key==='elven_wine')completed(f.p,'regicide');if(key==='portal_perry')completed(f.p,'enter_the_abyss');
 apply(f,key);ticks(wake+1);
 assert.ok(out.getSubInterfaceAt((161<<16)|1));assert.equal(f.p.getMovementQueue().isMovementBlocked(),true);assert.deepEqual(log.closed,[]);
 ticks(1);assert.deepEqual(log.fades,[[key==='kgp_martini'?3:0,[0,255,0,0,50]],[wake,[0,0,0,255,50]]]);assert.deepEqual(log.closed,[wake+2]);
 assert.equal(scenes.states.has(f.p),false);assert.equal(f.p.getMovementQueue().isMovementBlocked(),false);
});
test('review regression: endless night fades in with the wake lines at +3 and closes at +5',t=>{
 const f=captain(t),log=drinkTimeline(t,f);apply(f,'endless_night');ticks(4);
 assert.ok(f.p.getPacketSender().getSubInterfaceAt((161<<16)|1));assert.equal(f.p.getMovementQueue().isMovementBlocked(),true);
 assert.deepEqual(log.fades,[[0,[0,255,0,0,50]],[3,[0,0,0,255,50]]]);assert.ok(log.lines.some(([at,line])=>at===3&&line==='And wake up exactly where you were...'));
 ticks(1);assert.deepEqual(log.closed,[5]);assert.equal(f.p.getMovementQueue().isMovementBlocked(),false);
});
for(const disabled of [0,1])test(`review regression: alco-sol recorded boxes and matching fade colours, disabled=${disabled}`,t=>{
 const f=captain(t),out=f.p.getPacketSender();out.sendVarbit(c.CacheDefinitions.getVarbitId('settings_colourful_fade_disabled'),disabled);
 const log=drinkTimeline(t,f),colour=disabled?0:0xffffff;apply(f,'alco_sol');ticks(20);
 assert.deepEqual(log.boxes,[[0,'Your eyes burn. This is very much the sort of thing you expected from drinking random bottles of expired alcohol.',false]]);
 ticks(1);assert.deepEqual(log.boxes[1],[21,'Your vision returns to normal, but now everything else burns.',true]);
 assert.deepEqual(log.fades,[[0,[colour,255,colour,0,50]],[21,[colour,0,colour,255,50]]]);
 ticks(1);assert.ok(out.getSubInterfaceAt((161<<16)|1));ticks(1);assert.deepEqual(log.closed,[23]);assert.equal(f.p.getMovementQueue().isMovementBlocked(),false);
 assert.equal(out.getChatboxGroupId(),229);assert.equal(out.getChatboxOwner(),undefined);f.p.getDialogueManager().advance();assert.equal(out.getChatboxGroupId(),-1);
});
test('review regression: cancelling alco-sol closes its first box without replaying the final box',t=>{
 const f=captain(t),log=drinkTimeline(t,f);apply(f,'alco_sol');PM.emitPlayerLogout({player:f.p,username:f.p.getUsername()});ticks(24);
 assert.equal(f.p.getPacketSender().getChatboxGroupId(),-1);assert.equal(log.boxes.length,1);assert.equal(log.fades.length,1);
});
test('review regression: Robert hunger runs at +20 through +100 with fish and kebab lines',t=>{
 const f=captain(t),log=drinkTimeline(t,f);f.p.getInventory().adds(c.ItemIdentifiers.COD,1);apply(f,'roberts_port');ticks(19);
 assert.equal(f.p.getInventory().getAmount(c.ItemIdentifiers.COD),1);assert.deepEqual(log.hits,[]);ticks(81);
 assert.deepEqual(log.lines,[[20,'You eat a fish.'],[20,'It reduces your desperate hunger a bit.'],...[40,60,80,100].map(at=>[at,'Your stomach rebels at the lack of food. A nice fish would be welcome.'])]);
 assert.deepEqual(log.hits,[40,60,80,100].map(at=>[at,[9]]));assert.equal(scenes.states.has(f.p),false);
 const g=captain(t),other=drinkTimeline(t,g);g.p.getInventory().adds(c.ItemIdentifiers.KEBAB,1);apply(g,'roberts_port');ticks(100);
 assert.deepEqual(other.lines,[[20,'You eat a kebab.'],[20,'The kebab entirely sates your desperate hunger.']]);assert.deepEqual(other.hits,[]);
});
test('review regression: Robert consumes each canonical cooked fish, including the missing cod and eels',t=>{
 const rows=require('../plugins/skills/data/cooking.json').cookables.filter(row=>row.fish),f=captain(t),log=drinkTimeline(t,f);
 for(const name of ['shrimp','mackerel','cod','tbwt_cooked_karambwan','giant_krill','yellowfin','bluefin','marlin','hunting_fish_special','cave_eel','lava_eel','mort_slimey_eel_cooked','trout','shark','haddock','halibut'])assert.ok(rows.some(x=>x.cooked===name),name);
 for(const row of rows){const id=c.CacheDefinitions.getObjId(row.cooked);assert.ok(Number.isInteger(id),row.cooked);f.p.getInventory().adds(id,1);apply(f,'roberts_port');ticks(20);assert.equal(f.p.getInventory().getAmount(id),0,row.cooked);scenes.cleanup({player:f.p});}
 assert.deepEqual(log.hits,[]);
});
for(const name of ['raw_cod','burntfish2','cooked_meat','bread','fish_pie'])test(`review regression: Robert rejects non-fish ${name}`,t=>{
 const f=captain(t),log=drinkTimeline(t,f),id=c.CacheDefinitions.getObjId(name);assert.ok(Number.isInteger(id));f.p.getInventory().adds(id,1);apply(f,'roberts_port');ticks(20);
 assert.equal(f.p.getInventory().getAmount(id),1);assert.deepEqual(log.hits,[[20,[9]]]);
});
test('review regression: Robert rejects a noted cooked cod',t=>{
 const f=captain(t),log=drinkTimeline(t,f),id=c.ItemDefinition.forId(c.ItemIdentifiers.COD).getNoteId();assert.ok(id>0);f.p.getInventory().adds(id,1);apply(f,'roberts_port');ticks(20);
 assert.equal(f.p.getInventory().getAmount(id),1);assert.deepEqual(log.hits,[[20,[9]]]);
});
test('review regression: mango gin keeps its +10 through +50 lines while navigating, without forced steps',t=>{
 const f=captain(t),log=drinkTimeline(t,f);apply(f,'mango_gin');ticks(9);assert.deepEqual(log.say,[]);f.boat.helmPlayerId=f.p.getIndex();ticks(41);
 assert.deepEqual(log.lines,[10,20,30,40,50].map(at=>[at,'Your legs have a mind of their own.']));assert.deepEqual(log.say,[10,20,30,40,50].map(at=>[at,'Whoa...']));assert.deepEqual(log.walks,[]);assert.equal(scenes.states.has(f.p),false);
});
test('review regression: mango gin forces one safe deck step at each recorded interval off the helm',t=>{
 const f=captain(t),log=drinkTimeline(t,f);t.mock.method(c.RegionManager,'canMovestart',()=>true);apply(f,'mango_gin');ticks(50);assert.deepEqual(log.walks,[10,20,30,40,50]);
});
test('review regression: punch coughs at +5 through +25 and queues each hit one tick later',t=>{
 const f=captain(t),log=drinkTimeline(t,f);apply(f,'point_punch');ticks(26);
 assert.deepEqual(log.lines,[5,10,15,20,25].map(at=>[at,'You cough up something sharp!']));assert.deepEqual(log.say,[5,10,15,20,25].map(at=>[at,'*cough*']));assert.deepEqual(log.hits,[6,11,16,21,26].map(at=>[at,[1]]));
 assert.equal(f.p.getInventory().getValidItems().reduce((n,x)=>n+x.getAmount(),0),25);assert.equal(scenes.states.has(f.p),false);
});
test('review regression: leaving after a punch cough cancels its pending damage and later rewards',t=>{
 const f=captain(t),log=drinkTimeline(t,f);apply(f,'point_punch');ticks(5);travel.relocate(f.p,'port_sarim');ticks(30);assert.deepEqual(log.hits,[]);assert.equal(f.p.getInventory().getValidItems().reduce((n,x)=>n+x.getAmount(),0),5);
});
test('review regression: toad cider lines, overhead and ground rewards run every five ticks',t=>{
 const f=captain(t),log=drinkTimeline(t,f),drops=[],start=c.World.processCycle;t.mock.method(c.ItemOnGroundManager,'registers',(p,item)=>drops.push([c.World.processCycle-start,item.getId()]));
 apply(f,'toad_cider');ticks(75);const at=Array.from({length:15},(_,i)=>(i+1)*5);assert.deepEqual(log.lines,at.map(n=>[n,'You feel a toad in your throat.']));assert.deepEqual(log.say,at.map(n=>[n,'Ribbit!']));assert.deepEqual(drops,at.map(n=>[n,c.ItemIdentifiers.SWAMP_TOAD]));
});
test('review regression: fishtongue lines repeat every ten ticks and crew refusals keep their paired text for one minute',t=>{
 const f=captain(t),log=drinkTimeline(t,f);apply(f,'fishtongue_tonic');const order=()=>{const q={player:f.p,allowed:true};PM.emitCustomEvent('sailing:can-order-crew',q);return q.allowed;};
 ticks(5);assert.equal(order(),false);ticks(8);assert.equal(order(),false);ticks(86);assert.equal(order(),false);ticks(1);assert.equal(order(),true);
 assert.deepEqual(log.lines.filter(x=>x[1]==='Blub! Glub gulp blub!'),[5,13,99].map(at=>[at,'Blub! Glub gulp blub!']));assert.deepEqual(log.say.filter(x=>x[1]==='Glub, blub glub!'),[5,13,99].map(at=>[at,'Glub, blub glub!']));
 const at=Array.from({length:10},(_,i)=>(i+1)*10);assert.deepEqual(log.lines.filter(x=>x[1]==='Blub blub glub, gulp!'),at.map(n=>[n,'Blub blub glub, gulp!']));assert.deepEqual(log.say.filter(x=>['Glub.','Gulp.','Blub.'].includes(x[1])).map(x=>x[0]),at);assert.equal(scenes.states.has(f.p),false);
});
for(const water of [false,true])test(`review regression: crocodile cries at +3/6/9/12 and all damage waits until +15, water=${water}`,t=>{
 const f=captain(t),log=drinkTimeline(t,f);if(water)f.p.getInventory().adds(c.ItemIdentifiers.WATERSKIN_4_,1);apply(f,'crocodile_tears');ticks(14);assert.deepEqual(log.hits,[]);
 assert.deepEqual(log.lines,[[3,'Your eyes begin to water.'],[6,'Your tear ducts burn.'],[9,'All the times you stubbed your toe flash before your eyes.'],[12,'You regret not joining the circus.']]);ticks(1);
 assert.deepEqual(log.hits.slice(0,3),[[15,[1]],[15,[1]],[15,[1]]]);assert.equal(log.hits.length,water?3:4);assert.ok(log.hits.every(x=>x[0]===15));assert.deepEqual(log.lines.slice(4),[[15,'You feel a little better, emotionally, after your cry.'],[15,'You also feel dehydrated.'],[15,water?'You take a drink of water.':'Unfortunately, you have no waterskins, so you are weakened by the dehydration.']]);
});
test('review regression: light in the dark queues its hit and Ow at +4 as the shake ends',t=>{
 const f=captain(t),log=drinkTimeline(t,f);apply(f,'light_dark');ticks(3);assert.deepEqual(log.hits,[]);assert.deepEqual(log.say,[]);ticks(1);assert.deepEqual(log.hits,[[4,[5]]]);assert.deepEqual(log.say,[[4,'Ow!']]);assert.equal(scenes.states.has(f.p),false);
});
