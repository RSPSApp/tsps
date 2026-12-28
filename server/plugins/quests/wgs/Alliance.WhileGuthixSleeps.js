/** Surok's capture, the one-use exchange teleport, and Lucien's ambush. */
const {closeSideTabs,reopenSideTabs,holdSceneClicks,createQuestScenes}=require('../QuestScenes');
const {talkMaySetOff}=require('../../world/LastClick');
module.exports=function registerAlliance({api,quest,stage,advance,held,give,play}){
 const {Area,PrivateArea,Boundary,Location,Item,Spell,MagicSpellbook,Bank,Animation,Graphic}=api.core;
 const Scenes=createQuestScenes(api);
 const sender=p=>p.getPacketSender();
 // The ambush is an instance in live: the player teleports from (2947,3822,1) to (4065,4267,0) (rsprox 1698 tick 6341), so the captured camera tiles translate by (-1118,-445).
 const S=([x,y])=>[x-1118,y-445];
 const lucienCam=new WeakSet();
function releaseLucienCam(p){if(!lucienCam.delete(p))return;Scenes.cancel(p);try{Scenes.closeFade(p)}catch{}Scenes.controls(p,false);sender(p).sendCameraReset();}
 function camShot(p,move,look,rates){const[mx,my]=S(move),[lx,ly]=S(look);sender(p).sendCameraMoveTo(mx,my,move[2],rates||{rate:232,rate2:100}).sendCameraLookAt(lx,ly,look[2],rates||{rate:232,rate2:100});}
 function camCycles(p,move,look,cycles,easing='ease_out_sine'){const[mx,my]=S(move),[lx,ly]=S(look);sender(p).sendCameraMoveTo(mx,my,move[2],{cycles,easing,ignoreTerrain:true}).sendCameraLookAt(lx,ly,look[2],{cycles,easing});}
 function camArc(p,centre,dest,height,cycles,easing='ease_out_sine'){const[cx,cy]=S(centre),[dx,dy]=S(dest);sender(p).sendCameraMoveArc(cx,cy,dx,dy,height,cycles,easing,true);}
 function camLook(p,look,rates){const[x,y]=S(look);sender(p).sendCameraLookAt(x,y,look[2],rates);}
/** The ambush shots as the lines land (rsprox 1698 ticks 6341-6525); the timed raises and strikes between lines ride on the line before them. */
 function lucienLine(e){
  const {player:p,text}=e;if(!scenes.has(p))return;
  if(text==='Lucien!'){
   camShot(p,[4070,4264,570],[4070,4267,270]);
   e.after=()=>{
    const lucien=scenes.get(p)?.cast?.[0];
    Scenes.later(p,2,()=>{
     camShot(p,[4078,4256,790],[4074,4261,330]);
     camArc(p,[4081,4263],[4079,4271],500,240,'linear');
     camLook(p,[4071,4248,300],{cycles:240,easing:'linear'});
     lucien?.performAnimation(new Animation(11410));lucien?.performGraphic(new Graphic(2859));
    });
    Scenes.later(p,10,()=>camLook(p,[4072,4263,50],{rate:3,rate2:0}));
    Scenes.later(p,12,()=>{camShot(p,[4079,4271,500],[4072,4263,50]);camArc(p,[4078,4266],[4079,4260],560,360,'linear');});
    Scenes.later(p,24,()=>camShot(p,[4083,4258,990],[4076,4268,515]));
   };
  }
  else if(text==="What's he doing now?")camShot(p,[4069,4269,395],[4070,4268,270]);
  else if(text==='You... Did you really think that disguise would fool me? You are not Surok... and you are not welcome!')e.after=()=>Scenes.later(p,3,()=>camShot(p,[4067,4258,650],[4072,4267,225]));
  else if(text==="The human will be toast if we don't move now. Ready for teleport!"){camShot(p,[4089,4260,1500],[4069,4265,350],{rate:100,rate2:100});Scenes.later(p,2,()=>camShot(p,[4087,4262,295],[4096,4259,255]));Scenes.later(p,8,()=>camShot(p,[4086,4264,1050],[4075,4268,150]));}
  else if(text==='Sloane! Duradel! No!')e.after=()=>{Scenes.later(p,5,()=>camShot(p,[4082,4266,500],[4076,4272,200]));Scenes.later(p,12,()=>camShot(p,[4081,4262,630],[4073,4265,320]));};
  else if(text==="Get out of there! He's too powerful!")camShot(p,[4074,4266,625],[4070,4267,200]);
  else if(text==='This decision was already made and was for the best. Goodbye, my friends.')e.after=()=>Scenes.later(p,3,()=>camShot(p,[4070,4262,360],[4077,4267,60]));
  else if(text==='Hazelmere!'){e.after=()=>{Scenes.later(p,2,()=>{sender(p).sendSoundEffect(9143,1,0,255);camShot(p,[4079,4261,570],[4075,4276,300]);});Scenes.later(p,6,()=>camShot(p,[4076,4270,150],[4083,4272,30]));};}
  else if(text==='What wonderful devastation! Now, I have things to attend to.'){sender(p).sendSoundEffect(9143,1,0,255);sender(p).sendSoundEffect(9157,1,0,255);camShot(p,[4075,4258,500],[4077,4265,400]);Scenes.later(p,6,()=>camShot(p,[4067,4263,680],[4081,4276,15],{rate:100,rate2:100}));}
  else if(text==='Hazelmere... Cyrisus... What have I done? Lucien will pay for this!')camShot(p,[4074,4266,625],[4070,4267,200]);
 }
// The stage moves with the player: a logout during the fade leaves the ambush to be played again.
 function endLucienCam(p){
  const finish=()=>{advance(p,650);const f=scenes.get(p);if(f)f.leave(p,false);p.moveTo(new Location(...ROOF));};
  if(!lucienCam.has(p))return finish();
  Scenes.fade(p,true);Scenes.later(p,2,()=>{finish();Scenes.fade(p,false);});
 }
 const GROUP=[13540,13543,13511],SILIF=13519,SUROK=13548,STRANGE_ORB=29535,ROBES=[29566,29568,29570];
 const CELL=53281,ICE_WALL=53607,ICE_WALL_TOP=53608,LEDGE=53288,ROOF_LEDGE=53289,LADDER=53370,LADDER_TOP=53371;
 // The camp's temple roof, where live puts the player down after the ambush (rev 226 6529), and the ledge on its edge.
 const ROOF=[2957,3819,1],ROOF_EDGE=[2947,3822,1],ROCK=[2943,3822,1];
 const scenes=new WeakMap(),dressed=p=>ROBES.every(id=>p.getEquipment().contains(id));
 const atCastle=p=>p.getLocation().getZ()===0&&p.getLocation().getX()>2948&&p.getLocation().getX()<3001&&p.getLocation().getY()>3327&&p.getLocation().getY()<3356;
 function group({player:p,npcId}){
  if(!GROUP.includes(npcId)||!atCastle(p))return false;const s=stage(p);let v;
  if(s===610)v='the-dark-squall-after-to-the-group-after-planting-the-teleorb-on-surok';
  else if(s===620)v='the-dark-squall-talking-to-'+(npcId===13540?'idria':npcId===13511?'thaerisk':'akrisae')+'-again';
  else if(s>=650&&s<700)v='into-the-chasm-talking-to-the-group';
  else if(s>=880&&s<900)v='into-the-chasm-talking-to-the-group-2';
  else if(s>=900)v='post-quest-dialogue-talking-to-'+(npcId===13540?'idria':npcId===13511?'thaerisk':'akrisae');
  else return false;play(p,npcId,v);return true;
 }
 function postQuestTalk({player:p,npcId}){
  if(stage(p)<610||!atCastle(p))return false;
  if(npcId===SILIF)play(p,npcId,stage(p)>=900?'post-quest-dialogue-talking-to-silif':'the-dark-squall-talking-to-silif-after-rescuing-him');
  else if(npcId===SUROK&&stage(p)>=900)play(p,npcId,'post-quest-dialogue-talking-to-surok');else return false;return true;
 }
 function reclaimRobes(p){
  const missing=ROBES.filter(id=>!Bank.owns(p,id));
  if(p.getInventory().getFreeSlots()<missing.length){p.sendMessage('You need '+missing.length+' free inventory spaces for the robes.');return;}
  for(const id of missing)give(p,id);
 }
 function line(e){
  lucienLine(e);
  const s=stage(e.player);
  if(s===610&&e.text==="Let's finish this.")e.after=()=>advance(e.player,620);
  if(s>=650&&s<700&&e.text==='Good luck, [player name].')e.after=()=>advance(e.player,700);
  if(s>=880&&s<900&&e.text==='And the world will be safe once more.')e.after=()=>{const ds2={player:e.player,key:'dragon_slayer_ii',complete:false};api.emitCustomEvent('quest:is-complete',ds2);if(!ds2.complete)quest.complete(e.player);};
  if(s>=880&&s<900&&e.text==='Yes! The dragonkin will rise once more!')e.after=()=>quest.complete(e.player);
 }
 function swap(p){if(stage(p)!==620)return;if(!dressed(p)){p.sendMessage('Put on the Dark Squall robes before exchanging places with Surok.');return;}advance(p,630);p.getCombat().reset();p.moveTo(new Location(4136,4849,2));p.sendMessage('Akrisae swaps your location with Surok’s.');}
 function cell({player:p,objectId,definition}){if((definition?.id??objectId)!==CELL||stage(p)!==620)return false;play(p,13543,'the-dark-squall-talking-to-akrisae-again');return true;}
 function action(event){const {player:p,stepId,npcId}=event;if(stepId==='h_h2X8'&&npcId===SILIF&&stage(p)>=900&&atCastle(p))reclaimRobes(p);if(stepId==='Wfq-j9'&&talkMaySetOff(event))swap(p);if(stepId==='MvBtiO'&&scenes.has(p)){const f=scenes.get(p);for(const n of f.cast)if([13618,13622,13559,13613,13616,13564].includes(n.getId()))api.removeNpc(n);}
  if(stepId==='MWB2tX'&&scenes.has(p))endLucienCam(p);}
 function ladder({player:p,objectId,definition}){const n=definition?.id??objectId;if(stage(p)<630||stage(p)>=700||![LADDER,LADDER_TOP].includes(n))return false;p.moveTo(new Location(4142,4854,n===LADDER?2:1));return true;}
 class TeleorbRunes extends Spell{
  spellId(){return -1;}levelRequired(){return 0;}itemsRequired(){return [new Item(563,1),new Item(560,1)];}equipmentRequired(){return [];}startCast(){}baseExperience(){return 0;}
  getSpellbook(){return this.book;}
  ready(p){this.book=p.getSpellbook();return this.canCast(p,false);}
  cast(p){this.book=p.getSpellbook();return this.canCast(p,true);}
 }
 const runes=new TeleorbRunes();
 /** The orb is a standard teleport, landing west of the camp (rev 226 6311-6315, rev 233 209-213). */
 function orb(e){
  const p=e.player;if(e.itemId!==STRANGE_ORB||String(e.option).toLowerCase()!=='activate'||stage(p)<630)return;e.handled=true;
  const l=p.getLocation();if(l.getZ()!==2||l.getX()<4135||l.getX()>4138||l.getY()<4848||l.getY()>4851){p.sendMessage('The strange teleorb must be activated in the centre of Surok’s room.');return;}
  if(!dressed(p)){p.sendMessage('Keep your Dark Squall disguise on before seeking Lucien.');return;}
  const {TeleportHandler,TeleportType}=api.core,camp=new Location(2927,3803,0);
  if(!runes.ready(p)||!TeleportHandler.checkReqs(p,camp))return;
  TeleportHandler.confirm(p,camp,()=>{if(runes.cast(p))TeleportHandler.teleport(p,camp,TeleportType.NORMAL,false);},20,{item:STRANGE_ORB});
 }
 class LucienScene extends PrivateArea{
  constructor(p){super([new Boundary(2938,2970,3800,3835,0),new Boundary(2938,2970,3800,3835,1)]);this.player=p;this.cast=[];}
  canAttack(){return false;}
  postLeave(m,logout){if(m===this.player){releaseLucienCam(m);for(const n of this.cast)api.removeNpc(n);scenes.delete(m);m.getMovementQueue().setBlockMovement(false);reopenSideTabs(m);if(logout)m.moveTo(new Location(...ROOF));}super.postLeave(m,logout);}
 }
 function wall({player:p,objectId,definition}){if((definition?.id??objectId)!==ICE_WALL||stage(p)<630||stage(p)>=700)return false;if(!dressed(p)){p.sendMessage('Wear your Dark Squall disguise before approaching Lucien.');return true;}p.moveTo(new Location(...ROCK));return true;}
 function wallDown({player:p,objectId,definition}){if((definition?.id??objectId)!==ICE_WALL_TOP)return false;p.moveTo(new Location(2941,3822,0));return true;}
 const onRock=p=>p.getLocation().getX()<=ROCK[0];
 /** The wall's top is a blocked tile beside the rock, and the roof's ledge is jumped to from the rock (rev 233 758, 576): neither can be walked up to. */
 function route(e){
  if(e.objectId===ICE_WALL_TOP)e.approachRange=1;
  else if(e.objectId===ROOF_LEDGE&&onRock(e.player))e.approachRange=ROOF_EDGE[0]-ROCK[0];
 }
 function ledge({player:p,objectId,definition}){
  let n=definition?.id??objectId;
  // From the rock, the roof's ledge is the same jump as the rock's own.
  if(n===ROOF_LEDGE&&onRock(p))n=LEDGE;
  // Off the roof again, and back onto it once the ambush is over (rev 233 508-723).
  if(n===ROOF_LEDGE){p.moveTo(new Location(...ROCK));return true;}
  if(n===LEDGE&&stage(p)>=650){p.moveTo(new Location(...ROOF_EDGE));return true;}
  if(n!==LEDGE||stage(p)<630)return false;
  const f=new LucienScene(p);scenes.set(p,f);f.enter(p);p.moveTo(new Location(2945,3822,1));Scenes.controls(p,true,true);lucienCam.add(p);Scenes.fade(p,true);sender(p).sendSong(790);
  Scenes.later(p,2,()=>{p.moveTo(new Location(2952,3822,0));camShot(p,[4070,4262,650],[4071,4270,150]);});
  Scenes.later(p,3,()=>Scenes.fade(p,false));
  Scenes.later(p,7,()=>{camArc(p,[4073,4258],[4078,4256],790,420);camLook(p,[4066,4267,330],{cycles:420,easing:'ease_out_sine'});});
  Scenes.later(p,18,()=>{const lucien=f.cast[0];lucien?.performAnimation(new Animation(10126));lucien?.performGraphic(new Graphic(2653));sender(p).sendSoundEffect(6767,1,0,255);});
  for(const[id,x,y,z]of [[13525,2957,3818,0],[13618,2949,3819,0],[13620,2950,3818,0],[13622,2951,3819,0],[13559,2952,3818,0],[13613,2953,3819,0],[13615,2955,3819,0],[13616,2956,3818,0],[13564,2948,3818,0]]){const n=api.spawnNpc({id,x,y,z,wanderRadius:0,owner:p,ownerOnly:true});f.enter(n);f.cast.push(n);}
  play(p,13525,'the-dark-squall-lucien-s-wrath');return true;
 }
 function condition({player:p,stepId,pages}){
  if(!pages?.some(v=>v.page.replace(/^Transcript:/,'')==='While Guthix Sleeps'))return;
  const ds2={player:p,key:'dragon_slayer_ii',complete:false};if(['QKDh3l','TAXtQB'].includes(stepId))api.emitCustomEvent('quest:is-complete',ds2);
  const values={'5Wt8Mm':held(p,STRANGE_ORB),hhVM2j:!held(p,STRANGE_ORB),'_4EMtV':dressed(p),XJb36e:!dressed(p),QKDh3l:!ds2.complete,TAXtQB:ds2.complete};if(stepId in values)return values[stepId];
 }
 api.onNpcInteraction('Silif',{'Talk-to':postQuestTalk});api.onNpcInteraction('Surok Magis',{'Talk-to':postQuestTalk});
 api.onNpcInteraction('Akrisae',{'Talk-to':group});api.onNpcInteraction('Idria',{'Talk-to':group});api.onNpcInteraction('Thaerisk',{'Talk-to':group});
 function claimLadder(e){if(ladder(e))e.handled=true;}
 api.onCustomEvent('ladders:climb',claimLadder);
 api.onObjectInteraction('Cell gate',{Open:cell});api.onObjectInteraction('Ladder',{'Climb-up':ladder,'Climb-down':ladder});
 api.onObjectInteraction('Ice wall',{Climb:wall,'Climb-up':wall,'Climb-down':wallDown});api.onObjectInteraction('Ledge',{'Jump-across':ledge,Jump:ledge});api.onObjectRoute(route);
 holdSceneClicks(api,p=>scenes.has(p));
 api.onItemAction(orb);api.onNpcDialogueCondition(condition);api.onCustomEvent('npc-dialogue:line',line);api.onCustomEvent('npc-dialogue:action',action);
 return {swap,orb,condition,line,group,postQuestTalk,action};
};
