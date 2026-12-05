// Timed crate effects. Tasks belong to an individual drink, never the player globally.
const common = require('./Common.Charting');
const Stats = require('./DrinkStats.Charting');
const Travel = require('./DrinkTravel.Charting');
const Camera = require('../../../interface/CameraShake.plugin');
const states = new Map();
let nextToken=1;
const FADE_UID = (161 << 16) | 1;
const FADE_GROUP = 174;
const UNMORPH_UID = 136 << 16;
const TOXIC_SPEECH_ATTRIBUTE = 'charting:fishtongue-active';
const CINEMATIC_ATTRIBUTE = 'charting:drink-cinematic';
// Uncaptured presentation pacing is deliberately isolated; gameplay counts/durations are Wiki-backed.
const SHORT_SCENE_TICKS=8, REPEAT_INTERVAL=3;
const TRAVEL_KEYS=new Set(['slug_balm','way_home','elven_wine','kgp_martini','winter_sun','portal_perry','sea_shandy','exiles_welcome','bankers_draught']);
const MORPHS=['coins_transmog','bush_transmog','xm21_snowman_ring_traditional','tzhaar_morph_rock','3rd_age_wand_transmog','3rd_age_bow_transmog','3rd_age_sword_transmog','3rd_age_cape_transmog','3rd_age_range_top_transmog','3rd_age_range_legs_transmog','3rd_age_coif_transmog','3rd_age_vambraces_transmog','3rd_age_mage_top_transmog','3rd_age_mage_legs_transmog','3rd_age_mage_hat_transmog','3rd_age_amulet_transmog','3rd_age_melee_top_transmog','3rd_age_melee_legs_transmog','3rd_age_melee_skirt_transmog','3rd_age_melee_helm_transmog','3rd_age_kiteshield_transmog'];
function entries(player) {return states.get(player)??new Map();}
function alive(s) {
 const {BoatManager}=common.core();
 return entries(s.player).get(s.key)===s&&s.player.isRegistered()&&s.player.getHitpoints()>0
  &&BoatManager.getBoatAboard(s.player)===s.boat&&BoatManager.getBoat(s.boat.entityIndex)===s.boat
  &&s.boat.teleportCount===s.teleportCount;
}
function end(s) {
 if(entries(s.player).get(s.key)!==s)return;
 entries(s.player).delete(s.key);if(!entries(s.player).size)states.delete(s.player);
 common.core().TaskManager.cancelTasks(s);
 for(const finish of s.cleanup)finish();
}
function cleanup({player}) {for(const s of [...entries(player).values()])end(s);}
function later(s,ticks,fn) {
 const {TaskManager,CountdownTask}=common.core();
 TaskManager.submit(new CountdownTask(s,ticks,()=>{if(!alive(s))return end(s);fn();}));
}
function begin(player,key) {
 const {BoatManager,Task,TaskManager}=common.core(),boat=BoatManager.getBoatAboard(player);
 if(!boat)return null;
 const old=entries(player).get(key);if(old)end(old);
 const s={player,key,boat,token:nextToken++,teleportCount:boat.teleportCount,cleanup:[]};
 if(!states.has(player))states.set(player,new Map());entries(player).set(key,s);
 TaskManager.submit(new(class extends Task{constructor(){super(1,s,false);}execute(){if(!alive(s))end(s);}})());return s;
}
function lock(s) {
 const q=s.player.getMovementQueue();q.reset();
 if(!q.isMovementBlocked()) {
  q.setBlockMovement(true);const generation=q.getBlockMovementGeneration();
  s.cleanup.push(()=>{if(q.getBlockMovementGeneration()===generation)q.setBlockMovement(false);});
 }
 s.player.setAttribute(CINEMATIC_ATTRIBUTE,s.token);
 s.cleanup.push(()=>{if(s.player.getAttribute(CINEMATIC_ATTRIBUTE)===s.token)s.player.setAttribute(CINEMATIC_ATTRIBUTE,null);});
}
function fade(s,white=false) {
 const out=s.player.getPacketSender();
 if(white&&out.getVarbit(common.core().CacheDefinitions.getVarbitId('settings_colourful_fade_disabled'))===1)white=false;
 out.sendSubInterface(FADE_UID,FADE_GROUP,1,{postScripts:[{scriptId:948,args:[white?0xffffff:0,255,white?0xffffff:0,0,20]}]});
 const mount=out.getSubInterfaceAt(FADE_UID);
 s.cleanup.push(()=>{if(out.getSubInterfaceAt(FADE_UID)===mount)out.closeSubInterface(FADE_UID);});
}
function repeat(s,count,fn,interval=REPEAT_INTERVAL) {
 for(let i=0;i<count;i++)later(s,(i+1)*interval,()=>{fn(i);if(i===count-1)end(s);});
}
function camera(s,ticks,kind='atmospheric') {
 const out=s.player.getPacketSender();Camera.send(out,kind,1,0,4,2);
 s.cleanup.push(()=>Camera.send(out,kind,1,0,0,0));later(s,ticks,()=>end(s));
}
function morph(s,name) {
 const {CacheDefinitions:C,Flag}=common.core(),p=s.player;
 const npc=C.getNpcId(name);if(npc===null)throw Error('Missing drink transform '+name);
 const before=p.getNpcTransformationId(),origin=p.getLocation().clone();p.setNpcTransformationId(npc);p.getUpdateFlag().flag(Flag.APPEARANCE);
 p.getPacketSender().withChatboxOwner(s,()=>p.getPacketSender().sendChatboxInterface(136));
 s.cleanup.push(()=>{
  if(p.getNpcTransformationId()===npc){p.setNpcTransformationId(before);p.getUpdateFlag().flag(Flag.APPEARANCE);}
  p.getPacketSender().closeChatboxFor(s);
 });
 const {Task,TaskManager}=common.core();TaskManager.submit(new(class extends Task{constructor(){super(1,s,false);}execute(){if(!alive(s)||!p.getLocation().equals(origin))end(s);}})());
}
function randomWalk(s) {
 repeat(s,5,()=>{
  if(s.boat.helmPlayerId===s.player.getIndex()){end(s);return;}
  const {Location,RegionManager}=common.core(),from=s.player.getLocation();
  const all=[[0,1],[1,0],[0,-1],[-1,0]],first=Math.floor(Math.random()*4);
  const dirs=[...all.slice(first),...all.slice(0,first)];
  for(const [dx,dy]of dirs){const to=new Location(from.getX()+dx,from.getY()+dy,from.getZ());
   if(!s.boat.containsDeckTile(to.getX(),to.getY())||!RegionManager.canMovestart(from,to,1,1,s.player.getPrivateArea()))continue;
   s.player.getMovementQueue().addSteps(to);break;
  }
 });
}
function roberts(s) {
 repeat(s,5,()=>{
  const inv=s.player.getInventory(),I=common.core().ItemIdentifiers;
  if(inv.contains(I.KEBAB)){inv.deleteNumber(I.KEBAB,1);end(s);return;}
  const fish=inv.getItems().find(x=>x&&x.getAmount()>0&&/^(Anchovies|Sardine|Herring|Trout|Pike|Salmon|Tuna|Lobster|Bass|Swordfish|Monkfish|Shark|Sea turtle|Manta ray|Anglerfish|Dark crab|Karambwan|Bream|Haddock|Halibut)$/.test(x.getDefinition().getName()));
  if(fish){inv.deleteAtSlot(inv.getItems().indexOf(fish),1,true);return;}
  Stats.healthFraction(s.player,.1);
 });
}
function arrowtips(s) {repeat(s,5,()=>{Stats.reward(s.player,Stats.item(Stats.randomOf(['BRONZE','IRON','STEEL','MITHRIL','ADAMANT','RUNE','DRAGON'])+'_ARROWTIPS'),5);Stats.damage(s.player,1);});}
function toads(s) {repeat(s,15,()=>{s.player.forceChat('Ribbit');common.core().ItemOnGroundManager.registers(s.player,new(common.core().Item)(Stats.item('SWAMP_TOAD'),1));});}
function fishtongue(s) {
 s.player.setAttribute(TOXIC_SPEECH_ATTRIBUTE,s.token);
 s.cleanup.push(()=>{if(s.player.getAttribute(TOXIC_SPEECH_ATTRIBUTE)===s.token)s.player.setAttribute(TOXIC_SPEECH_ATTRIBUTE,null);});
 repeat(s,10,()=>s.player.forceChat(Math.random()<.5?'Glub.':'Blub.'));
}
function crocodile(s) {
 const {Animation,Item}=common.core(),inv=s.player.getInventory();
 repeat(s,4,index=>{
  s.player.performAnimation(new Animation(common.core().CacheDefinitions.getSeqId('emote_cry')));
  // The transcript has three initial crying hits even with water; a full skin
  // protects against the final dehydration hit, not the earlier tears.
  if(index<3){Stats.damage(s.player,1);return;}
  const waterskin=inv.getItems().find(x=>x&&x.getAmount()>0&&x.getId()===Stats.item('WATERSKIN_4_'));
  if(waterskin){const slot=inv.getItems().indexOf(waterskin);inv.setItem(slot,new Item(Stats.item('WATERSKIN_0_'),1));inv.refreshItems();return;}
  Stats.damage(s.player,1+Math.floor(Math.random()*10));
 });
}
function barracuda(s) {
 const {Location,RegionManager,CombatFactory,BoatManager,Animation}=common.core(),p=s.player,from=p.getLocation();
 const facing=p.getFacingDirection();
 const dx=facing.getX(),dy=facing.getY();
 const to=new Location(from.getX()-dx,from.getY()-(dy||(!dx?1:0)),from.getZ());
 const raft=BoatManager.getSpec(s.boat)?.type==='raft';
 const water=RegionManager.blocked(to,p.getPrivateArea());
 if(s.boat.containsDeckTile(to.getX(),to.getY())&&(!water||raft))p.moveTo(to);
 CombatFactory.stunTicks(p,3,false,{graphic:null,message:false});
 if(raft&&water){
  const {Task,TaskManager}=common.core();
  TaskManager.submit(new(class extends Task{
   constructor(){super(REPEAT_INTERVAL,s,false);}
   execute(){
    if(!alive(s)||!RegionManager.blocked(p.getLocation(),p.getPrivateArea())){end(s);return;}
    Stats.healthFraction(p,.05);
   }
  })());
 }else later(s,4,()=>end(s));
}
function alone(s) {
 lock(s);fade(s);
 const lines=['This moment is just for you.','Enjoy it.','Savour it.','Cast your worries aside.','Take a deep breath.'];
 for(let i=0;i<lines.length;i++)later(s,5+i*20,()=>s.player.sendMessage(lines[i]));
 later(s,125,()=>end(s));
}
function apply(player,spot) {
 const key=spot.key.replace(/^drink_crate_/, '');
 if(!TRAVEL_KEYS.has(key)&&!HANDLERS[key])return;
 const s=begin(player,key);if(!s)return;s.spot=spot;
 for(const [delay,line]of spot.drink?.later??[])later(s,delay,()=>player.sendMessage(line));
 if(TRAVEL_KEYS.has(key)){
  if(!Travel.permitted(player,key)){end(s);return;}
  lock(s);
  if(key==='kgp_martini'){
   const {NpcIdentifiers,Animation,CacheDefinitions,BoatManager}=common.core();
   const at=player.getLocation();
   const npc=common.api().spawnNpc({id:NpcIdentifiers.KGP_AGENT,x:at.getX(),y:at.getY(),z:at.getZ(),owner:player,ownerOnly:true,wanderRadius:0});
   if(npc){s.actor=npc;BoatManager.getDeck(s.boat)?.enter(npc);npc.performAnimation(new Animation(CacheDefinitions.getSeqId('penguin_attack')));s.cleanup.push(()=>require('../SailingContent.Sailing').removeDeckNpc(common.api(),s.boat,npc));}
   later(s,2,()=>fade(s));
  }else fade(s);
  later(s,SHORT_SCENE_TICKS,()=>{end(s);Travel.travel(player,key);});return;
 }
 HANDLERS[key](s);
}
const HANDLERS={
 banana_daiquiri:s=>morph(s,'sailing_charting_drink_crate_banana_daiquiri_transmog'),reddest_rum:s=>morph(s,Stats.randomOf(Stats.randomOf([MORPHS.slice(0,1),MORPHS.slice(1,2),MORPHS.slice(2,3),MORPHS.slice(3,4),MORPHS.slice(4)]))),
 sea_spray:s=>camera(s,34,'trawler'),light_dark:s=>camera(s,4),alco_sol:s=>{lock(s);fade(s,true);later(s,SHORT_SCENE_TICKS,()=>end(s));},
 alone_at_sea:alone,endless_night:s=>{lock(s);fade(s);later(s,SHORT_SCENE_TICKS,()=>end(s));},
 mango_gin:randomWalk,roberts_port:roberts,point_punch:arrowtips,toad_cider:toads,fishtongue_tonic:fishtongue,crocodile_tears:crocodile,barracuda_brew:barracuda,
 congratulation_wine:s=>{s.player.performGraphic(new(common.core().Graphic)(1388,0,92));end(s);},
};
function canOrder(request) {if(request.player.getAttribute(TOXIC_SPEECH_ATTRIBUTE)){request.allowed=false;request.player.forceChat('Glub.');}}
function unmorph({player}) {for(const s of [...entries(player).values()])if(s.key==='banana_daiquiri'||s.key==='reddest_rum')end(s);}
function onLogin({player}) {player.setAttribute(CINEMATIC_ATTRIBUTE,null);player.setAttribute(TOXIC_SPEECH_ATTRIBUTE,null);}
function holdLogout(event) {if([...entries(event.player).values()].some(s=>s.key==='alone_at_sea'))event.allow=false;}
function holdTeleport(event) {if(event.player.getAttribute(CINEMATIC_ATTRIBUTE))event.allow=false;}
function holdInteraction(event) {
 if(!event.player.getAttribute(CINEMATIC_ATTRIBUTE))return false;
 event.handled=true;return true;
}
function attach(api) {
 common.init(api);
 api.onPlayerLogin(onLogin);
 api.onPlayerHitModify(unmorph);
 api.onCanLogout(holdLogout);
 api.onCanTeleport(holdTeleport);
 api.onBeforeObjectInteraction(holdInteraction);
 api.onItemAction(holdInteraction);
 api.onInterfaceActionClick(holdInteraction);
 api.onPlayerLogout(cleanup);
 api.onPlayerBeforeDeath(cleanup);
 api.onCustomEvent('sailing:left',cleanup);
 api.onCustomEvent('sailing:can-order-crew',canOrder);
 api.onInterfaceActionButton(UNMORPH_UID,unmorph);
}
module.exports={attach,apply,states,cleanup,alive,end,HANDLERS,TRAVEL_KEYS};
