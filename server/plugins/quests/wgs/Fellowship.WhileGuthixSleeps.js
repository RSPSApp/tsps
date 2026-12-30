/** OSRS Wiki fellowship: mercenaries, spy, enriched seed, and seven heroes. */
const {talkMaySetOff}=require('../../world/LastClick');
const {createQuestScenes,holdSceneClicks}=require('../QuestScenes');
module.exports=function registerFellowship({api,stage,advance,held,give,val,play,hit,strike,ATTRIBUTES,mark=(p,k,v)=>p.setAttribute(k,v)}){
 const {Area,PrivateArea,Boundary,Location,HitDamage,HitMask,PrayerHandler,World,Animation,Graphic}=api.core;
 const Scenes=createQuestScenes(api,{onEnd:(p,scene)=>{if(scene.name==='wgs-interrogation')restoreInterrogation(p);}});
 const sender=p=>p.getPacketSender();
 function itemBox(p,item,text){const {DialogueChainBuilder,ItemStatementDialogue,EndDialogue}=api.core;p.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new ItemStatementDialogue(0,item,text)).add(new EndDialogue(1)));}
 /** The receipt box `ticks` after the click (rsprox 1698): only for a player still on the spot, alive, whose
  * chatbox no newer interaction has taken in the meantime (the item transfer itself already happened). */
 function receiptLater(p,ticks,item,text){
  const at=p.getLocation().clone();
  Scenes.later(p,ticks,()=>{if(p.isRegistered()&&p.getHitpoints()>0&&p.getLocation().equals(at)&&!p.getDialogueManager().getCurrent?.())itemBox(p,item,text);});
 }
 /** A feedback sound `ticks` after the click, for a player still on the spot and alive. */
 function soundLater(p,ticks,id,delay){
  const at=p.getLocation().clone();
  Scenes.later(p,ticks,()=>{if(p.isRegistered()&&p.getHitpoints()>0&&p.getLocation().equals(at))sender(p).sendSoundEffect(id,1,delay);});
 }
 const woodIntro=new WeakSet();
function releaseWoodIntro(p,resetCamera=false){if(!woodIntro.delete(p))return;Scenes.cancel(p);try{Scenes.closeFade(p)}catch{}Scenes.controls(p,false);if(resetCamera)sender(p).sendCameraReset();}
/** The McGrubor pan (rsprox 1698 ticks 2017-2021, cam_reset ~2037): fade out, the battle already staging, camera over it, fade back and free the player. No cutscene_status (542 stays 0); only the minimap goes. */
 function woodPan(p){
  woodIntro.add(p);Scenes.fade(p,true);Scenes.controls(p,true,false);sender(p).sendSong(799);
  Scenes.later(p,1,()=>Scenes.camera(p,[2657,3516,650],[2657,3496,350]));
  Scenes.later(p,2,()=>{sender(p).sendCameraMoveTo(2657,3508,500,{cycles:390,easing:'ease_out_sine',ignoreTerrain:true});Scenes.fade(p,false);Scenes.controls(p,false);});
  Scenes.later(p,20,()=>releaseWoodIntro(p,true));
 }
 const interrogation=new WeakMap();
const talkSpots=new WeakMap();
/** Where a talk is had, as its scene moved the player: keyed by the talk's startedOn, so a later talk is unaffected. */
function talkFrom(event){return {npc:event.npc,from:(event.startedOn&&talkSpots.get(event.startedOn))||event.startedOn};}
 function interrogationActor(p,id){return (actors.get(p)||[]).find(n=>n.getId()===id)||null;}
function restoreInterrogation(p){
 const s=interrogation.get(p);interrogation.delete(p);if(!s)return;
 if(!s.fadeIn)try{Scenes.closeFade(p)}catch{}
 mapChange({player:p});
}
/** The cell taken over (rsprox 1698 ticks 2343-2388): fade out on "Over to you, Thaerisk.", the interrogation staging (Thaerisk 13513, stranger 13547, gate and walls), camera, fade in; the druid's entrance, transform and the end fade follow from the dialogue lines. */
function startInterrogation(p,startedOn){
  if(Scenes.get(p))return;Scenes.fade(p,true);Scenes.controls(p,true,true);
  const scene=Scenes.open(p,'wgs-interrogation',[[2984,2992,3339,3348,0]],{canTeleport:()=>false});
 const thaerisk=interrogationActor(p,THAERISK),captive=interrogationActor(p,CAPTIVE);
 for(const n of [thaerisk,captive])if(n)api.removeNpc(n);
 const state={scene,thaerisk:Scenes.actor(scene,THAERISK,[2990,3342,0],[2988,3342,0]),captive:Scenes.actor(scene,CAPTIVE,[2987,3343,0],[2988,3343,0]),druid:null};
  interrogation.set(p,state);
  Scenes.loc(scene,{id:54059,x:2985,y:3341,type:0,face:2},0);
  Scenes.loc(scene,{id:54059,x:2991,y:3341,type:0,face:0},0);
  Scenes.loc(scene,{id:53282,x:2988,y:3343,type:0,face:1},0);
  Scenes.later(scene,2,()=>{
   p.moveTo(new Location(2987,3342,0));Scenes.face(p,[2988,3342,0]);
   if(startedOn)talkSpots.set(startedOn,new Location(2987,3342,0));
   if(state.thaerisk){state.thaerisk.setNpcTransformationId(13513);state.thaerisk.moveTo(new Location(2988,3342,0));Scenes.face(state.thaerisk,[2988,3344,0]);}
   if(state.captive){state.captive.setNpcTransformationId(13547);state.captive.moveTo(new Location(2988,3345,0));Scenes.face(state.captive,[2988,3343,0]);}
   Scenes.camera(p,[2988,3339,315],[2988,3343,215]);
  });
  Scenes.later(scene,3,()=>Scenes.fade(p,false));
 }
 function interrogationLine(e){
  const {player:p,text}=e,state=interrogation.get(p);if(!state||stage(p)<240||stage(p)>=280)return;
  if(text==='...')e.after=()=>{
   state.druid=Scenes.actor(state.scene,13552,[2990,3340,0],[2990,3341,0]);
   if(state.druid)Scenes.walk(state.druid,[2988,3342,0]);
  };
  else if(text==='As you wish...')e.after=()=>{
   sender(p).sendCameraLookAt(2984,3340,140,{cycles:300,easing:'ease_out_sine',ignoreTerrain:true});
   sender(p).sendCameraMoveArc(2989,3340,2990,3344,240,330,'ease_out_sine',true);
  };
  else if(text==='Uh... yes?')e.after=()=>{
   if(state.druid){state.druid.setNpcTransformationId(13553);state.druid.performAnimation(new Animation(9101));state.druid.performGraphic(new Graphic(122));}
   sender(p).sendSoundEffect(2589,1,2,255);sender(p).sendSoundEffect(512,1,5,255);
  };
  else if(text==='The potion!')sender(p).sendCameraLookAt(2990,3346,150,{rate:1,rate2:0});
  else if(text==='Someone get a healer over here, quickly!')e.after=()=>{Scenes.fade(p,true);Scenes.later(state.scene,2,()=>{state.fadeIn=true;Scenes.end(p,false);Scenes.fade(p,false);});};
 }
 const MERCENARIES_ATTRIBUTE='while-guthix-sleeps:mercenaries-defeated', RECRUITS_ATTRIBUTE='while-guthix-sleeps:recruits';
 const SEED_ATTRIBUTE='while-guthix-sleeps:seed-on-counter',FREE_SEED_ATTRIBUTE='while-guthix-sleeps:free-seed',HERB_PICKED_ATTRIBUTE='while-guthix-sleeps:herb-picked';
 const DRAYNOR_ATTRIBUTE='while-guthix-sleeps:draynor-teleport',SARIM_ATTRIBUTE='while-guthix-sleeps:sarim-teleport';
 const SKETCHED_ATTRIBUTE='while-guthix-sleeps:spy-sketched';
 const SPY_ALERT_ATTRIBUTE='while-guthix-sleeps:spy-alert-until',SPY_ALERT_TICKS=50;
 ATTRIBUTES.push(MERCENARIES_ATTRIBUTE,RECRUITS_ATTRIBUTE,SEED_ATTRIBUTE,FREE_SEED_ATTRIBUTE,DRAYNOR_ATTRIBUTE,SARIM_ATTRIBUTE,SKETCHED_ATTRIBUTE);
 api.persistAttribute(HERB_PICKED_ATTRIBUTE, 0);
 const IDRIA=13540,WOOD_IDRIA=13542,THAERISK=13511,AKRISAE=13543,SILIF=13519;
 const MERCENARIES=[13535,13536,13537],SPY=13545,CAPTIVE=13546,OUTSIDER=13555,DRUID=13554;
 // The cell is the barred room x 2988-2990, y 3344-3346, north of its gate at (2988, 3343); its prisoner is Surok from stage 620.
 const SUROK=13548,IN_CELL_Y=3344,LOCKED_SOUND=2402;
 const TELEORB=29536,SEED=5300,ENRICHED_SEED=29538,ENRICHED_HERB=29530;
 const DYE=6955,LENS=4542,ROSE_LENS=6956,SERUM=29532,SUPER_SERUM=29531,SKETCH=29533;
 const PAPYRUS=970,CHARCOAL=973,COINS=995;
 const DOORWAY={x:3016,y:3259,z:0};
 const COUNTERS=[53285,53286,53287],PATCHES=[53290,53291,53292],CELL=53281,DRAWERS=[53306,53307];
 const FIRST=['Turael','Mazchna','Duradel','Cyrisus'],SECOND=['Ghommal','Harrallak Menarous','Sloane'];
 const RECRUIT_IDS=[13618,13620,13622,13559,13613,13615,13616];
 const PREFIX='forming-a-fellowship-',battles=new WeakMap(),actors=new WeakMap();
 function atCastle(p){const l=p.getLocation();return l.getX()>=2948&&l.getX()<=3000&&l.getY()>=3328&&l.getY()<=3355;}
 function sync(p){
  const r=val(p,RECRUITS_ATTRIBUTE);
  if(stage(p)===280&&(r&15)===15)advance(p,300);
  if(stage(p)===320&&(r&127)===127)advance(p,340);
  const s=stage(p);
  p.getPacketSender().sendVarbit(10782,s>=650?2:s>=300?1:0);
  p.getPacketSender().sendVarbit(10792,s>=650?2:s>=340?1:0);
  p.getPacketSender().sendVarbit(10781,stage(p)>=300?2:stage(p)>=280?1:0);
  if(s>=250&&s<280)p.getPacketSender().sendVarbit(1537,val(p,SEED_ATTRIBUTE)===2?3:val(p,SEED_ATTRIBUTE)===1?2:0);
  if(s>=220&&s<900)p.getPacketSender().sendVarbit(10839,1);
 }
 function removeActors(p){for(const n of actors.get(p)||[])api.removeNpc(n);actors.delete(p);}
 function mapChange({player}){
  removeActors(player);sync(player);
  // Told of a map square once, at its edge: the whole square counts, from whichever side it was entered.
  const s=stage(player),l=player.getLocation(),spawns=[],inSquare=(x,y)=>(l.getX()>>6)===x&&(l.getY()>>6)===y;
  if(inSquare(46,52)&&s>=220&&s<=900){
   spawns.push([IDRIA,2989,3343,0],[AKRISAE,2989,3342,0],[THAERISK,2990,3342,0],[SILIF,2990,3343,0]);
   if(s>=250)spawns.push([s>=620?SUROK:CAPTIVE,2989,3344,0]);
   if(s>=280&&s<320)spawns.push([DRUID,2963,3338,3]);
  }else if(s===230&&inSquare(48,50))spawns.push([SPY,3096,3248,0],[OUTSIDER,3088,3251,0]);
  else if(s===210&&inSquare(41,54))spawns.push([WOOD_IDRIA,2657,3504,0]);
  if(spawns.length)actors.set(player,spawns.map(([id,x,y,z])=>api.spawnNpc({id,x,y,z,wanderRadius:0,owner:player,ownerOnly:true})));
 }
 class MercenaryBattle extends PrivateArea{
  constructor(p){super([new Boundary(2635,2670,3478,3510,0)]);this.player=p;this.enemies=[];this.ticks=0;this.started=false;}
  isMulti(){return true;}
  process(m){
   if(m!==this.player||!this.started)return;const p=this.player;this.ticks++;
   this.enemies.forEach((n,i)=>{
    if(!n||n.getHitpoints()<=0||n.getArea?.()===null||(n.getIndex&&(n.getIndex()<0||World.getNpcs().get(n.getIndex())!==n))){p.setAttribute(MERCENARIES_ATTRIBUTE,val(p,MERCENARIES_ATTRIBUTE)|(1<<i));return;}
    if(i===2&&n.getHitpoints()<30){p.setAttribute(MERCENARIES_ATTRIBUTE,val(p,MERCENARIES_ATTRIBUTE)|4);api.removeNpc(n);this.enemies[i]=null;return;}
    n.getCombat().getLastAttack().reset();
    if(this.ticks%5===0){const prayer=i===2?PrayerHandler.PROTECT_FROM_MAGIC:PrayerHandler.PROTECT_FROM_MELEE;strike(p,p.getPrayerActive()[prayer]?0:Math.floor(Math.random()*19));}
    // Idria also fights; waiting for her is an explicit Wiki route.
    if(this.ticks%8===0)n.getCombat().getHitQueue().addPendingDamage([new HitDamage(8,HitMask.RED)]);
   });
   if(val(p,MERCENARIES_ATTRIBUTE)===7){advance(p,210);p.sendMessage('The mercenaries have been defeated. Speak to Idria.');this.leave(p,false);p.moveTo(new Location(2657,3501,0));mapChange({player:p});}
  }
  postLeave(m,logout){if(m===this.player){releaseWoodIntro(m,true);for(const n of this.enemies)if(n)api.removeNpc(n);if(this.idria)api.removeNpc(this.idria);for(const n of this.cast||[])api.removeNpc(n);battles.delete(m);}super.postLeave(m,logout);}
 }
function ambush(p){
 if(battles.has(p))return;const area=new MercenaryBattle(p);battles.set(p,area);area.enter(p);
 area.idria=api.spawnNpc({id:13541,x:2656,y:3500,z:0,wanderRadius:0,owner:p,ownerOnly:true});area.enter(area.idria);
 const tiles={13535:[2658,3500],13536:[2660,3499],13537:[2655,3502]};
 MERCENARIES.forEach((id,i)=>{if(val(p,MERCENARIES_ATTRIBUTE)&(1<<i))return;const[x,y]=tiles[id],n=api.spawnNpc({id,x,y,z:0,wanderRadius:0,owner:p,ownerOnly:true});n.setMaxHitpoints(i===2?100:140).setHitpoints(i===2?100:140).setScriptedMovement(true);n.setPositionToFace(new Location(2658,3500,0));area.enter(n);area.enemies[i]=n;});
 area.cast=[[13538,2660,3498],[13539,2656,3497]].map(([id,x,y])=>{const n=api.spawnNpc({id,x,y,z:0,wanderRadius:0,owner:p,ownerOnly:true});n.setScriptedMovement(true);n.setPositionToFace(new Location(2660,3499,0));area.enter(n);return n;});
 play(p,WOOD_IDRIA,PREFIX+'arriving-at-mcgrubor-s-wood');
 woodPan(p);
}
 class McGruborArrival extends Area{
  constructor(){super([new Boundary(2650,2661,3497,3505,0)]);}
  process(m){if(m.isPlayer?.()&&stage(m)===200)ambush(m);}
 }
 // A lost teleorb or enriched seed is given again, by whom the item's destroy text names (OSRS Wiki: Akrisae, Betty).
 function replaceLost(player,id){if(!api.core.Bank.owns(player,id))give(player,id);}
 function talk({player,npcId}){
  const s=stage(player);
  if(npcId===WOOD_IDRIA&&s===210){play(player,npcId,PREFIX+'first-recruitment-talking-to-idria-after-planting-the-seed');return true;}
  if([SPY,OUTSIDER].includes(npcId)&&s===230){player.setAttribute(SPY_ALERT_ATTRIBUTE,World.getProcessCycle()+SPY_ALERT_TICKS);play(player,npcId,PREFIX+'capturing-a-spy-talking-to-a-'+(npcId===SPY?'shady-stranger':'suspicious-outsider'));return true;}
  if(npcId===CAPTIVE&&s>=250&&s<=310){
   if(s<300){play(player,npcId,PREFIX+'capturing-a-spy-talking-to-the-shady-stranger-after-the-truth-serum-breaks');return true;}
   if(player.getLocation().getY()<IN_CELL_Y){player.sendMessage('Go inside the cell to speak privately with the stranger.');return true;}
   let v='using-the-serum-talking-to-the-shady-stranger-while-inside-the-cell-with-the-serum';
   if(s===310)v+='-talking-to-the-shady-stranger-again-'+(val(player,SKETCHED_ATTRIBUTE)||held(player,SKETCH)?'after-sketching-the-suspect':held(player,PAPYRUS)&&held(player,CHARCOAL)?'with-the-materials-to-make-a-sketch':'without-the-materials-to-make-a-sketch');
   else if(!held(player,SUPER_SERUM)){player.sendMessage('Bring the super truth serum to the spy.');return true;}
   play(player,npcId,PREFIX+v);return true;
  }
  // The druid at the enriched snapdragon patch replaces a lost harvest.
  if (npcId === DRUID) {
   if (s >= 300) {
    const herbWasPicked = val(player, HERB_PICKED_ATTRIBUTE) > 0;
    const variant = herbWasPicked
     ? held(player, ENRICHED_HERB)
      ? 'after-picking-the-herb'
      : 'after-losing-the-herb'
     : '';
    play(
     player,
     npcId,
     PREFIX + 'using-the-serum-talking-to-the-druid' + (variant ? `-${variant}` : '')
    );
    if (herbWasPicked && !held(player, ENRICHED_HERB)) give(player, ENRICHED_HERB);
    return true;
   }
   if (s >= 280) {
    player.sendMessage('The enriched snapdragon is growing. Recruit the four heroes while it grows.');
    return true;
   }
   return false;
  }
  if(![IDRIA,THAERISK,AKRISAE].includes(npcId)||!atCastle(player)||s<220||s>=400)return false;
  const who=npcId===IDRIA?'idria':npcId===AKRISAE?'akrisae':'thaerisk';let v;
  if(s===230&&npcId===AKRISAE)replaceLost(player,TELEORB);
  if(s===220)v='capturing-a-spy-talking-to-thaerisk-idria-or-akrisae';
  else if(s===240)v='capturing-a-spy-talking-to-the-group-after-planting-a-teleorb';
  else if(s===230)v='capturing-a-spy-talking-to-'+who+'-after-receiving-the-teleorb';
  else if(s<280)v=npcId===THAERISK&&held(player,ENRICHED_SEED)?'making-a-replacement-serum-talking-to-thaerisk-with-the-enriched-seed':'capturing-a-spy-talking-to-'+who+'-after-the-truth-serum-breaks';
  else if(s===280)v=npcId===IDRIA?'first-recruitment-talking-to-idria-after-planting-the-seed':'making-a-replacement-serum-talking-to-thaerisk-after-planting-the-enriched-seed';
  else if(s===300){
   if(npcId===THAERISK)v='using-the-serum-talking-to-thaerisk-'+(held(player,ENRICHED_HERB)?'with-the-herb':held(player,SERUM)?'after-receiving-the-truth-serum':held(player,SUPER_SERUM)?'with-the-serum':'after-speaking-to-idria');
   else v='using-the-serum-talking-to-'+(npcId===IDRIA?'idria-after-recruiting-the-first-set-of-heroes':'akrisae-after-speaking-to-idria');
  }else if(s===310)v=npcId===IDRIA&&held(player,SKETCH)?'second-recruitment-talking-to-the-group-after-talking-to-the-spy':'using-the-serum-talking-to-'+who+'-before-making-the-sketch';
  else if(s===320)v='second-recruitment-talking-to-'+(npcId===AKRISAE?'akrisae-after-getting-the-second-recruitment-task-but-before-finishing-recruitment':'idria-after-getting-the-second-recruitment-task');
  else v='second-recruitment-talking-to-'+(npcId===IDRIA?'idria-after-recruiting-the-second-set-of-heroes':'the-akrisae-after-all-the-heroes-are-assembled');
  play(player,npcId,PREFIX+v,v==='capturing-a-spy-talking-to-thaerisk-after-the-truth-serum-breaks'?steps=>withOffers(player,steps):undefined);return true;
 }
 /**
  * Thaerisk's later talk, with the menu it says it has. The page ends it with "return to the initial options", which are those
  * of the first talk after the teleorb: the seed until he has given it, the journey until it is used, and going on foot.
  */
 function withOffers(player,steps){
  const first=require('../QuestRuntime').loadTranscripts(api)['While Guthix Sleeps'].variants[PREFIX+'capturing-a-spy-talking-to-the-group-after-planting-a-teleorb'];
  const menu=first.find(step=>step.type==='choice'),has=(option,id)=>option.steps.some(step=>step.id===id);
  const used=!!val(player,SARIM_ATTRIBUTE);
  const options=menu.options.filter(option=>!(has(option,'z_F_Aq')&&val(player,FREE_SEED_ATTRIBUTE))&&!(has(option,'PZqoXK')&&used))
   // With the seed he asks about the journey again: not once it is used.
   .map(option=>used&&has(option,'z_F_Aq')?{...option,steps:option.steps.slice(0,option.steps.findIndex(step=>step.id==='z_F_Aq')+1)}:option);
  return [...steps.filter(step=>step.type!=='jump'),...(options.length>1?[{...menu,options}]:[])];
 }
 function betty({player,npcId}){
  if(stage(player)<250||stage(player)>=280)return false;
  if(stage(player)===270)replaceLost(player,ENRICHED_SEED);
  const c=val(player,SEED_ATTRIBUTE);play(player,npcId,PREFIX+'making-a-replacement-serum-talking-to-betty'+(c===2?'-after-creating-the-enriched-seed':c===3?'-after-taking-the-enriched-seed':c?'-talking-to-betty-again':''));return true;
 }
 function recruitName(p,name){
  const i=[...FIRST,...SECOND].indexOf(name),s=stage(p);if(i<0||(i<4?s<280||s>310:s<320||s>=400))return false;
  const slug=name.toLowerCase().replace(/ /g,'-');play(p,RECRUIT_IDS[i],PREFIX+(i<4?'first':'second')+'-recruitment-talking-to-'+slug+((i!==3&&(val(p,RECRUITS_ATTRIBUTE)&(1<<i)))?'-talking-to-'+slug+'-again':''));return true;
 }
 function recruit({player,npc,definition}){return recruitName(player,(definition??npc.getCurrentDefinition(player)).getName());}
 function selected(e){if(FIRST.includes(e.name)&&recruitName(e.player,e.name))e.handled=true;}
 function line(e){
  const {player,text}=e,s=stage(player);
  if(s===200&&text==='Kill the Armadyl-worshipping scum!'){const battle=battles.get(player);if(battle)e.after=()=>{battle.started=true;};return;}
  if((s===240||s===250)&&text==='Over to you, Thaerisk.')startInterrogation(player,e.startedOn);
  interrogationLine(e);
  if(s<280||s>=400)return;
  const endings=["Eh, you know what... I'm in!",'I would be glad to','It seems my years of waiting','Then I shall join you there.','I will need to make arrangements','I will join you there as soon as I', 'If by lending my axe'];
  const i=RECRUIT_IDS.indexOf(e.npcId);
  if(i>=0&&text.startsWith(endings[i]))e.after=()=>{mark(player,RECRUITS_ATTRIBUTE,val(player,RECRUITS_ATTRIBUTE)|(1<<i));sync(player);};
 }
 function action(event){
  const {player,stepId}=event;
  const s=stage(player);if(s<200||s>=400)return;
  if(stepId==='M-1iYQ'&&s===210){advance(player,220);mapChange({player});}
  if(stepId==='-nHiI-'&&s===220&&give(player,TELEORB))advance(player,230);
  if(stepId==='uTUT10'&&!val(player,DRAYNOR_ATTRIBUTE)&&talkMaySetOff(event,talkFrom(event))){mark(player,DRAYNOR_ATTRIBUTE,1);player.moveTo(new Location(3093,3248,0));mapChange({player});}
  if(stepId==='IEZmjv'&&s===240){advance(player,250);if(!interrogation.has(player))mapChange({player});}
  if(stepId==='z_F_Aq'&&!val(player,FREE_SEED_ATTRIBUTE)&&give(player,SEED))mark(player,FREE_SEED_ATTRIBUTE,1);
  if(['PZqoXK','wgs-sarim-after-seed'].includes(stepId)&&!val(player,SARIM_ATTRIBUTE)&&talkMaySetOff(event,talkFrom(event))){mark(player,SARIM_ATTRIBUTE,1);player.moveTo(new Location(3013,3258,0));}
  if(stepId==='1fOFAG'&&held(player,SEED)){player.getInventory().deleteNumber(SEED,1);mark(player,SEED_ATTRIBUTE,1);sync(player);}
  if(stepId==='PilX__'&&player.getInventory().getAmount(COINS)>=20&&player.getInventory().getFreeSlots()){player.getInventory().deleteNumber(COINS,20);player.getInventory().adds(DYE,1);}
  if(stepId==='btLOw_'&&held(player,ENRICHED_HERB))give(player,SERUM);
  if(stepId==='gZGuU3'&&s===300&&held(player,SUPER_SERUM)){player.getInventory().deleteNumber(SUPER_SERUM,1);advance(player,310);}
  if(['_-H5WQ','SqlKov'].includes(stepId)&&s===310&&!held(player,SKETCH)&&held(player,PAPYRUS)&&held(player,CHARCOAL)){player.getInventory().deleteNumber(PAPYRUS,1);player.getInventory().deleteNumber(CHARCOAL,1);player.getInventory().adds(SKETCH,1);mark(player,SKETCHED_ATTRIBUTE,1);}
  if(stepId==='IcllDi'&&s===310&&val(player,SKETCHED_ATTRIBUTE)&&!held(player,SKETCH))give(player,SKETCH);
  if(stepId==='jRTuWB'&&s===310&&held(player,SKETCH)){player.getInventory().deleteNumber(SKETCH,1);advance(player,320);}
  if(stepId==='sFonMo'&&s===340)advance(player,400);
 }
 function condition({player,stepId,pages}){
  if(!pages?.some(p=>p.page.replace(/^Transcript:/,'')==='While Guthix Sleeps'))return;
  const s=stage(player),known={'xbH70-':s<240,XJEoYS:s>=240,TRfR8_:!val(player,DRAYNOR_ATTRIBUTE),LegVrw:!!val(player,DRAYNOR_ATTRIBUTE),mQUtt5:!val(player,FREE_SEED_ATTRIBUTE),'8EZ6Py':!!val(player,FREE_SEED_ATTRIBUTE),SGVzwh:held(player,SEED),VbHcV3:!held(player,SEED),Pl4Rma:held(player,ROSE_LENS),'v-3xu5':!held(player,ROSE_LENS),SofZ28:held(player,ROSE_LENS),nomyMm:player.getInventory().getAmount(COINS)<20,atEpSr:!player.getInventory().getFreeSlots(),YaOsDJ:!held(player,PAPYRUS)||!held(player,CHARCOAL),j99nP_:held(player,PAPYRUS)&&held(player,CHARCOAL),'wgs-sketch-lost':!held(player,SKETCH),'3E4qX2':held(player,SKETCH),Xz5LGu:!held(player,SKETCH)};
  if(stepId in known)return known[stepId];
 }
 function plantOrb(event){
  const {player,itemId,target:npc}=event;
  if(itemId!==TELEORB||stage(player)!==230||![SPY,OUTSIDER].includes(npc.getId())||npc.getOwner?.()!==player)return false;
  event.handled=true;
  if(npc.getId()===OUTSIDER||val(player,SPY_ALERT_ATTRIBUTE)>World.getProcessCycle()){
   // Wiki (Transcript:While Guthix Sleeps, "Planting a teleorb on him"): a box. Ours: the alerted spy shows it too.
   const {DialogueChainBuilder,StatementDialogue,EndDialogue}=api.core;
   player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new StatementDialogue(0,'This person seems far too alert for you to be able to plant anything on them.')).add(new EndDialogue(1)));return true;
  }
  if(Math.random()<0.15){hit(player,3);player.sendMessage('The stranger notices your attempt. Try again.');return true;}
  player.getInventory().deleteNumber(TELEORB,1);advance(player,240);player.sendMessage('You plant the teleorb on the stranger.');return true;
 }
 function serumOnSpy(e){
  const {player,itemId,target}=e;
  if(itemId!==SUPER_SERUM||stage(player)!==300||target.getId()!==CAPTIVE||target.getOwner?.()!==player||!held(player,SUPER_SERUM))return false;
  e.handled=true;return talk({player,npcId:CAPTIVE});
 }
 // The rose-tinted lens is Hand in the Sand's step, here too (varbit 1532 6→4, sound 2392, its box: rsprox.net 1698 t2800).
 // Ours: a player who is not that far in it (only a set stage gets here without the quest) makes the lens here, with no box.
 const HAND_LENS_STAGE=70;
 function beforeHandLens(player){
  const request={player,key:'hand_in_the_sand',stage:null};api.emitCustomEvent('quest:get-stage',request);
  return (request.stage??0)<HAND_LENS_STAGE;
 }
 function combine(e){
  const {player}=e;if(stage(player)<250||stage(player)>=320)return;
  const pair=(a,b)=>(e.usedItemId===a&&e.usedWithItemId===b)||(e.usedItemId===b&&e.usedWithItemId===a);
  const recipe=pair(DYE,LENS)&&beforeHandLens(player)?[DYE,LENS,ROSE_LENS]:pair(ENRICHED_HERB,SERUM)?[ENRICHED_HERB,SERUM,SUPER_SERUM]:null;
  if(!recipe)return;e.handled=true;for(const id of recipe.slice(0,2))if(!held(player,id))return;
  for(const id of recipe.slice(0,2))player.getInventory().deleteNumber(id,1);player.getInventory().adds(recipe[2],1);
  // Mixing the serum (rsprox 226/1698 ticks 3469-3471): seq 363 and synth 2608 on the click, its box two ticks on.
  if(recipe[2]===SUPER_SERUM){player.performAnimation(new Animation(363));sender(player).sendSoundEffect(2608,1,0);receiptLater(player,2,SUPER_SERUM,'You mix the enriched snapdragon into the truth serum. It dissolves immediately and gives off a pleasant aroma.');}
 }
 // The lens works from Betty's open doorway, three tiles from the counter (rsprox 226/1698 tick 2811). Ours: used from anywhere
 // else, it walks there first, as in Hand in the Sand; live's player already stood there.
 function lensDue(player,itemId,l){
  return itemId===ROSE_LENS&&stage(player)>=250&&stage(player)<280&&val(player,SEED_ATTRIBUTE)===1
   &&l.getX()>=3009&&l.getX()<=3017&&l.getY()>=3256&&l.getY()<=3263;
 }
 function routeToDoorway(event){
  const{player,itemId,object}=event;if(player&&object&&lensDue(player,itemId,object.getLocation()))event.destination={...DOORWAY};
 }
 // The beam (rsprox 226/1698 ticks 2811-2819): eight flashes with a sound each, in client cycles [start, end], the seed on the
 // counter glowing and the box without its continue; the seed is enriched 8 ticks later, when the box comes with it.
 // Ours: the player stands still meanwhile, and a player moved off the doorway in some other way has to start again.
 const BEAM={animation:'wgs_shining_light_on_seed',graphic:'wgs_shining_light_on_seed_spotanim',projectile:'wgs_shining_light_on_seed_projanim',counter:'wgs_snapdragon_desk_seed_enriched',sound:1359,ticks:8,
  flashes:[[30,50],[60,80],[90,110],[120,130],[150,170],[180,200],[210,230],[240,260]]};
 const BEAM_TEXT='You focus the beam of light onto the snapdragon seed.',beaming=new WeakSet();
 const inDoorway=({x,y})=>x===DOORWAY.x&&y===DOORWAY.y,tileOf=p=>({x:p.getLocation().getX(),y:p.getLocation().getY()});
 function enrich({player,itemId,object}){
  if(!lensDue(player,itemId,object.getLocation()))return false;
  if(!inDoorway(tileOf(player))||beaming.has(player))return true;
  const {Animation,Graphic,Projectile,CacheDefinitions,ItemStatementDialogue,TaskManager,CountdownTask}=api.core;
  const sender=player.getPacketSender(),counter=object.getLocation();
  beaming.add(player);
  const hold=player.getMovementQueue().reset().setBlockMovement(true).getBlockMovementGeneration();
  player.performAnimation(new Animation(CacheDefinitions.getSeqId(BEAM.animation)));
  player.performGraphic(new Graphic(CacheDefinitions.getSpotanimId(BEAM.graphic)));
  for(const [start,end] of BEAM.flashes){
   new Projectile(player.getLocation(),counter,null,CacheDefinitions.getSpotanimId(BEAM.projectile),start,end,43,31,null).withAngle(0).withProgress(100).sendProjectile();
   sender.sendSound(BEAM.sound,1,start);
  }
  sender.sendObjectAnimation(object,new Animation(CacheDefinitions.getSeqId(BEAM.counter)));
  const box={};// the box's owner: only this beam's own box is closed when it ends early
  sender.withChatboxOwner(box,()=>ItemStatementDialogue.send(player,ROSE_LENS,BEAM_TEXT,false));
  // Keyed to nothing, so a click cannot cancel it and leave the player held.
  TaskManager.submit(new CountdownTask({},BEAM.ticks,()=>beamDone(player,counter,hold,box)));
  return true;
 }
 function beamDone(player,counter,hold,box){
  const queue=player.getMovementQueue();
  beaming.delete(player);if(queue.getBlockMovementGeneration()===hold)queue.setBlockMovement(false);
  if(!player.isRegistered())return;
  // The box has no continue, so an early end takes it down; a bank, a shop or a talk opened since stays.
  if(!inDoorway(tileOf(player))||!held(player,ROSE_LENS)||!lensDue(player,ROSE_LENS,counter)){player.getPacketSender().closeChatboxFor(box);return;}
  mark(player,SEED_ATTRIBUTE,2);sync(player);
  const {DialogueChainBuilder,ItemStatementDialogue,EndDialogue}=api.core;
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new ItemStatementDialogue(0,ROSE_LENS,BEAM_TEXT)).add(new EndDialogue(1)));
 }
 function takeSeed({player,objectId,definition,object}){
  objectId=definition?.id??objectId;
  if(!COUNTERS.includes(objectId)||val(player,SEED_ATTRIBUTE)!==2)return false;
  // rsprox 226/1698 tick 2828: varbit 1537 clears, synth 2582, the counter's loc anim 11159 and the seed's box.
  if(give(player,ENRICHED_SEED)){mark(player,SEED_ATTRIBUTE,3);player.getPacketSender().sendVarbit(1537,0);advance(player,270);sender(player).sendSoundEffect(2582,1,0);if(object)sender(player).sendObjectAnimation(object,new Animation(11159));itemBox(player,ENRICHED_SEED,'You take the enriched snapdragon seed from the counter.');}return true;
 }
 function plant({player,itemId,objectId}){
  objectId=api.core.ObjectDefinition.forPlayer(objectId,player)?.id??objectId;
  if(itemId!==ENRICHED_SEED||!PATCHES.includes(objectId)||stage(player)!==270)return false;
  // A dibber, unless Otto's planting lesson is finished (Wiki, While Guthix Sleeps); Farming's own check, required at use: it loads core classes.
  const {requireTool}=require('../../skills/farming/Patches.Farming.js');
  if(!requireTool(player,'Seed dibber','You need a seed dibber to plant this seed.'))return true;
  player.getInventory().deleteNumber(ENRICHED_SEED,1);advance(player,280);sync(player);
  // rsprox 226/1698 ticks 3108-3111: seq 2291 and synth 2432 on the click, the seed's box three ticks on.
  player.performAnimation(new Animation(2291));sender(player).sendSoundEffect(2432,1,0);receiptLater(player,3,ENRICHED_SEED,'You plant the enriched snapdragon seed in the specially prepared herb patch.');return true;
 }
 function harvest({ player, objectId, definition }) {
  objectId = definition?.id ?? objectId;
  if (!PATCHES.includes(objectId) || stage(player) < 280 || stage(player) >= 320) return false;
  if (stage(player) < 300) {
   player.sendMessage('The herb is still growing.');
   return true;
  }
  // Feedback only when the herb is newly granted: a repeat pick while carrying it awards nothing (give is idempotent).
  const alreadyHeld = held(player,ENRICHED_HERB);
  if (give(player, ENRICHED_HERB)) mark(player,HERB_PICKED_ATTRIBUTE, 1);
  const granted = !alreadyHeld && held(player,ENRICHED_HERB);
  // rsprox 226/1698 ticks 3427-3429: seq 10094 on the click, synth 2581 (delay 15) at +1, the herb's box at +2.
  if (granted) {player.performAnimation(new Animation(10094));soundLater(player,1,2581,15);receiptLater(player,2,ENRICHED_HERB,'You harvest the enriched snapdragon.');}
  return true;
 }
 function inspect({player,objectId,definition}){objectId=definition?.id??objectId;if(!PATCHES.includes(objectId)||stage(player)<250)return false;player.sendMessage(stage(player)>=300?'The enriched snapdragon is ready to harvest.':stage(player)>=280?'The enriched snapdragon is growing.':'A specially prepared herb patch.');return true;}
 function drawers({player,objectId}){if(!DRAWERS.includes(objectId)||stage(player)<250)return false;give(player,PAPYRUS);give(player,CHARCOAL);return true;}
 function cell({player,objectId}){
  const s=stage(player);
  if(objectId!==CELL||s<220)return false;
  const outside=player.getLocation().getY()<IN_CELL_Y;
  // Locked again once the quest is over, with this box and sound: rsprox.net 482 t2806-2808. Whoever is still inside is let out.
  if(s<300||(s>=900&&outside)){
   const {DialogueChainBuilder,StatementDialogue,EndDialogue}=api.core;
   player.getPacketSender().sendSound(LOCKED_SOUND,1,0);
   player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new StatementDialogue(0,'The gate is securely locked.')).add(new EndDialogue(1)));
   return true;
  }
  player.moveTo(new Location(2988,outside?IN_CELL_Y:IN_CELL_Y-1,0));
  return true;
 }
 // The prisoner is talked to through the bars from (2989, 3343): rsprox.net 482 t2896.
 function reachThroughBars(event){
  if(![CAPTIVE,SUROK].includes(event.npc?.getId?.())||event.npc.getOwner?.()!==event.player)return;
  event.range=1;event.ignoreProjectileClip=true;
 }
 function killed({npc,killer}){const p=npc.getOwner?.()||killer?.getAsPlayer?.(),i=MERCENARIES.indexOf(npc.getId());if(p&&i>=0&&battles.has(p))p.setAttribute(MERCENARIES_ATTRIBUTE,val(p,MERCENARIES_ATTRIBUTE)|(1<<i));}
function logout({player}){releaseWoodIntro(player,true);if(Scenes.get(player))Scenes.end(player,true);removeActors(player);}
 api.registerArea(new McGruborArrival());
 api.onPlayerMapSquareChange(mapChange);
api.onCustomEvent('wgs:refresh-castle-group',({player})=>mapChange({player}));
 api.onPlayerLogin(mapChange);
 api.onPlayerLogout(logout);
 for(const name of ['Idria','Akrisae','Thaerisk','Shady stranger','Suspicious outsider','Druid'])api.onNpcInteraction(name,{'Talk-to':talk});
 api.onNpcInteraction('Betty',{'Talk-to':betty});
 for(const name of [...FIRST,...SECOND])api.onNpcInteraction(name,{'Talk-to':recruit});
 api.onNpcRoute(reachThroughBars);
 api.onNpcDeath(killed);
 api.onItemOnNpc(plantOrb,{noted:false});
 api.onItemOnNpc(serumOnSpy,{noted:false});
 api.onItemOnItem(combine);
 api.onItemOnObject('Rose-tinted lens','Counter',enrich,{noted:false});
 api.onObjectRoute(routeToDoorway);
 api.onItemOnObject('Enriched snapdragon seed','Herb patch',plant,{noted:false});
 api.onObjectInteraction('Counter',{'Take-from':takeSeed});
 api.onObjectInteraction('Herbs',{Pick:harvest,Inspect:inspect});
 api.onObjectInteraction('Herb patch',{Inspect:inspect});
 api.onObjectInteraction('Drawers',{Search:drawers});
 api.onObjectInteraction('Cell gate',{Open:cell});
 api.onCustomEvent('magic:npc-contact-selected',selected);
 api.onCustomEvent('npc-dialogue:line',line);
holdSceneClicks(api,p=>!!Scenes.get(p));
 api.onCustomEvent('npc-dialogue:action',action);
 api.onNpcDialogueCondition(condition);
};
