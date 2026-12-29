/** Wiki's Balance Elemental and quest demon encounters, with a checkpoint between them. */
module.exports=function registerStone({api,quest,stage,advance,play,replace,strike,ATTRIBUTES}){
 const {PrivateArea,Boundary,Location,Skill,Animation,Graphic,HitDamage,HitMask,CombatType,PrayerHandler,RegionManager,World}=api.core;
 const BALANCE=13528,INTRO=13530,MOVARIO=13569,DARVE=13571,LUCIEN=13526,IDRIA=13582,GUARDIAN=13577,DEMONS=[13601,13602];
 const STONE=53823,PLINTH=53826,STYLES=[CombatType.MELEE,CombatType.RANGED,CombatType.MAGIC];
 const PRAYERS=[PrayerHandler.PROTECT_FROM_MELEE,PrayerHandler.PROTECT_FROM_MISSILES,PrayerHandler.PROTECT_FROM_MAGIC];
 const ATTACKS=[11348,11354,11342],SPECIALS=[11349,11355,11343],TRANSITIONS=[[0,11351,11345],[11344,0,11338],[11339,11350,0]];
 const COMBAT_SKILLS=[Skill.ATTACK,Skill.STRENGTH,Skill.DEFENCE,Skill.RANGED,Skill.MAGIC,Skill.HITPOINTS,Skill.PRAYER];
 const sessions=new WeakMap(),demonStates=new WeakMap(),loc=(x,y)=>new Location(x,y,0),random=(a,b)=>a+Math.floor(Math.random()*(b-a+1));
const VISION_ATTRIBUTE='while-guthix-sleeps:stone-vision';if(ATTRIBUTES)ATTRIBUTES.push(VISION_ATTRIBUTE);else api.persistAttribute?.(VISION_ATTRIBUTE,null);
// Set with the demon fight's boost, so only a save that carries that boost has its levels brought back down.
const BOOST_ATTRIBUTE='while-guthix-sleeps:stone-boost';if(ATTRIBUTES)ATTRIBUTES.push(BOOST_ATTRIBUTE);else api.persistAttribute?.(BOOST_ATTRIBUTE,null);
const {createQuestScenes,holdSceneClicks}=require('../QuestScenes');
const Scenes=createQuestScenes(api);
const heldScenes=new WeakSet(),epilogues=new WeakSet();
const epilogueByScene=new WeakMap(),epilogueByPlayer=new WeakMap();
const EpiScenes=createQuestScenes(api,{onEnd:(player,scene)=>{if(scene?.name==='wgs-epilogue'&&!scene.finished){const run=epilogueByScene.get(scene);if(run)run.cancelled=true;heldScenes.delete(player);epilogues.delete(player);try{EpiScenes.closeFade(player)}catch{}}}});
const senderOf=p=>{try{return p.getPacketSender()}catch{return null}};
function camShot(p,[mx,my,mh],[lx,ly,lh],rates=Scenes.CAMERA_RATES){const s=senderOf(p);if(typeof s?.sendCameraMoveTo!=='function')return;s.sendCameraMoveTo(mx,my,mh,rates);s.sendCameraLookAt?.(lx,ly,lh,rates);}
function camCycles(p,[x,y,h],cycles,easing='linear'){senderOf(p)?.sendCameraMoveTo?.(x,y,h,{cycles,easing,ignoreTerrain:true});}
function camArc(p,[cx,cy],[x,y],h,cycles,easing='ease_out_sine'){senderOf(p)?.sendCameraMoveArc?.(cx,cy,x,y,h,cycles,easing,true);}
function camReset(p){senderOf(p)?.sendCameraReset?.();}
function rotateBy(p,yaw,cycles,easing='linear'){senderOf(p)?.sendCameraRotateBy?.(0,yaw,cycles,easing);}
function sound(p,id,delay=0){senderOf(p)?.sendSoundEffect?.(id,1,delay,255);}
function later(p,ticks,fn){if(api.core.TaskManager?.submit&&api.core.CountdownTask)Scenes.later(p,ticks,fn);else fn();}
function hold(p,on){heldScenes[on?'add':'delete'](p);try{Scenes.controls(p,on,on)}catch{}}
function release(p){if(!heldScenes.delete(p))return;try{Scenes.controls(p,false)}catch{}camReset(p);try{Scenes.closeFade(p)}catch{}}
holdSceneClicks(api,p=>heldScenes.has(p)||epilogues.has(p),p=>release(p));
const {attackWeaponName}=require('../../combat/effects/AttackWeapon');
 const DEMONBANE=['silverlight','silverlight (dyed)','darklight','arclight','emberlight','scorching bow','purging staff'];
 const BANE_SPELLS=[api.core.CombatSpells.INFERIOR_DEMONBANE,api.core.CombatSpells.SUPERIOR_DEMONBANE,api.core.CombatSpells.DARK_DEMONBANE];
 const alive=n=>n&&n.getHitpoints()>0&&World.getNpcs().get(n.getIndex())===n;
 function spawn(a,id,x,y,hp){const n=api.spawnNpc({id,x,y,z:0,wanderRadius:0,owner:a.player,ownerOnly:true});if(hp)n.setMaxHitpoints(hp).setHitpoints(hp);n.setScriptedMovement(true);a.enter(n);a.cast.add(n);return n;}
 function remove(a,n){if(n){a.cast.delete(n);api.removeNpc(n);}}
 function sight(a,n){return RegionManager.canProjectileAttackBounds(n.getLocation(),a.player.getLocation(),3,3,1,1,a);}
 function protect(a,style){
  if(a.boss.getHitpoints()>=550){a.protection=[];a.boss.setHeadIcon(-1);return;}
  a.protection=a.boss.getHitpoints()<200?[style,(style+1)%3]:[style];
  const icons=[[0,8,7],[8,1,6],[7,6,2]];a.boss.setHeadIcon(a.protection.length===2?icons[a.protection[0]][a.protection[1]]:style);
 }
 class StoneArea extends PrivateArea{
  constructor(p){super([new Boundary(4096,4159,4352,4419,0)]);this.player=p;this.cast=new Set();this.ticks=0;this.style=1;this.attacks=0;this.nextAttack=6;this.pending=[];this.protection=[];this.prayerDamage=0;this.lastStyle=0;this.lastHp=750;this.started=false;}
  isMulti(){return stage(this.player)>=850;}
  canAttack(a,b){return a===this.player&&(b===this.boss||this.demons?.includes(b))?null:false;}
  process(m){
   if(m!==this.player)return;this.ticks++;for(const n of this.cast)n.getCombat().getLastAttack().reset();
   if(stage(m)>=850&&stage(m)<880){processDemons(this);return;}
   if(!this.started||!alive(this.boss)||m.getHitpoints()<=0)return;
   const hp=this.boss.getHitpoints();this.prayerDamage+=Math.max(0,this.lastHp-hp);this.lastHp=hp;
   if(hp<550&&!this.protection.length||hp<200&&this.protection.length===1||this.prayerDamage>=80){this.prayerDamage=0;protect(this,this.lastStyle);}
   for(const attack of this.pending.filter(a=>a.tick<=this.ticks)){
    if(!m.getPrayerActive()[PRAYERS[attack.style]]){
     strike(m,random(0,attack.special?89:40));
     if(attack.special){const skills=m.getSkillManager();for(const s of COMBAT_SKILLS.filter(s=>s!==Skill.HITPOINTS))skills.setCurrentLevel(s,Math.max(1,Math.floor(skills.getCurrentLevel(s)/2)),true);m.sendMessage('The Balance Elemental drains your stats and Prayer!');}
    }
    if(attack.changeAfter){const old=this.style,choices=[0,1,2].filter(s=>s!==old&&!m.getPrayerActive()[PRAYERS[s]]);this.style=choices[random(0,choices.length-1)];this.boss.performAnimation(new Animation(TRANSITIONS[old][this.style]));this.boss.forceChat(['Air!','Fire!','Water!'][this.style]);}
   }
   this.pending=this.pending.filter(a=>a.tick>this.ticks);
   if(this.ticks<this.nextAttack||!sight(this,this.boss))return;
   const special=this.attacks%4===0||this.attacks%4===3;
   this.boss.performAnimation(new Animation((special?SPECIALS:ATTACKS)[this.style]));
   this.pending.push({tick:this.ticks+(hp>375?2:1),style:this.style,special,changeAfter:this.attacks%4===3});
   this.attacks++;this.nextAttack=this.ticks+(hp<200?2:hp<550?5:6);
  }
  postLeave(m,logout){if(m===this.player){release(m);for(const n of this.cast)api.removeNpc(n);sessions.delete(m);m.getMovementQueue().setBlockMovement(false);if(!logout)try{m.setAttribute(VISION_ATTRIBUTE,null)}catch{}if(stage(m)>=850){for(const s of COMBAT_SKILLS)m.getSkillManager().setCurrentLevel(s,Math.min(m.getSkillManager().getCurrentLevel(s),m.getSkillManager().getMaxLevel(s)),true);m.setAttribute(BOOST_ATTRIBUTE,null);}if(logout)m.moveTo(new Location(3229,9527,2));}super.postLeave(m,logout);}
 }
 function enter({player:p}){
  if(stage(p)<800||stage(p)>=900||sessions.has(p))return;const a=new StoneArea(p);sessions.set(p,a);a.enter(p);p.moveTo(loc(4134,4380));replace(p,STONE,[4139,4383,0]);
  if(stage(p)>=880){spawn(a,IDRIA,4133,4381);return;}
  if(stage(p)>=850){startDemons(a);return;}
  if(stage(p)>=820){afterBalance(a);return;}
  a.boss=spawn(a,INTRO,4132,4382,750);balanceIntro(a);
 }
 // rsprox 1696 t551-608: fade to the chamber, camera settles (t554), fades in (t555), a
 // quarter-turn (t559), the arc down to the Stone (t563), the elemental coalesces at
 // 4132,4382 (t577, seq 11356, spotanim 2892), a second arc (t583), idle seq 11357 (t591);
 // the dialogue follows at t595. Timings here are relative to the fade at t551.
 function balanceIntro(a){
  const p=a.player;hold(p,true);Scenes.fade(p,true);const live=()=>sessions.get(p)===a;
  later(p,3,()=>{if(live())camShot(p,[4121,4390,500],[4109,4388,300]);});
  later(p,4,()=>{if(live())Scenes.fade(p,false);});
  later(p,8,()=>{if(live())rotateBy(p,512,270);});
  later(p,12,()=>{if(live()){camArc(p,[4117,4387],[4116,4383],1210,360);rotateBy(p,1536,360,'ease_out_sine');}});
  later(p,26,()=>{const n=a.boss;if(live()&&n){n.performAnimation?.(new Animation(11356));n.performGraphic?.(new Graphic(2892));n.setPositionToFace?.(loc(4112,4383));}});
  later(p,32,()=>{if(live()){camArc(p,[4119,4391],[4124,4397],950,300);rotateBy(p,-384,300,'ease_out_sine');}});
  later(p,40,()=>{if(live())a.boss?.performAnimation?.(new Animation(11357));});
  later(p,44,()=>{if(live()&&!a.started)play(p,INTRO,'into-the-chasm-the-balance-elemental');});
 }
 function afterBalance(a){a.started=false;a.pending=[];a.boss=null;spawn(a,MOVARIO,4134,4386);spawn(a,DARVE,4133,4386);}
function startBalance(a){if(a.started)return;const p=a.player;release(p);Scenes.fade(p,true);remove(a,a.boss);a.boss=spawn(a,BALANCE,4135,4383,750);a.boss.getMovementQueue().setBlockMovement(true);a.boss.setFlag('combat:smart-pathing');a.started=true;advance(p,805);p.sendMessage?.('You have unlocked a new music track: <col=e00a19>Temple Desecrated</col>');later(p,2,()=>{if(sessions.get(p)===a)Scenes.fade(p,false);});}
// rsprox 1696 t1773-1807, the touching transcript's action steps: fade (t1773), V and the
// four kin appear (t1775), camera on V (t1776), fade in (t1777); V steps west (t1781-1783);
// Demonic Ruins shot (t1785), Lithkren Vault shot (t1791), back at the Stone (t1798);
// fade to black and the cutscene ends (t1807). Live teleports the player with each shot
// (t1775-1776 to (4013,4777) by V, t1784 to (3302,3886), t1790 to (3545,10392), t1797 to
// (4122,4383), t1807 to (4137,4383)) because the client streams the map around the player,
// not the camera; the far boxes join the chamber's boundaries for the vision only, so the
// player (and V) stay in this area at each shot. Live's coloured fade (script 5151) is
// played here as the standard fade; the shots keep the captured tiles and heights.
const FAR_BOXES=[[4008,4020,4765,4785],[3295,3310,3880,3895],[3540,3555,10388,10400]];
const FAR_BOUNDARIES=FAR_BOXES.map(([minX,maxX,minY,maxY])=>new Boundary(minX,maxX,minY,maxY,0));
function visionBoundaries(a,on){const bs=a.getBoundaries?.();if(!bs)return;for(const b of FAR_BOUNDARIES){const i=bs.indexOf(b);if(on&&i<0)bs.push(b);else if(!on&&i>=0)bs.splice(i,1);}}
function visionStart(a){
 if(a.vision)return;a.vision=true;const p=a.player;try{p.setAttribute(VISION_ATTRIBUTE,1)}catch{}hold(p,true);Scenes.fade(p,true);visionBoundaries(a,true);
 const far=spawn(a,13593,4013,4771);far.setPositionToFace?.(loc(4004,4771));
 a.visionActors=[far,spawn(a,13597,4133,4383),spawn(a,13596,4134,4381),spawn(a,13598,4134,4385),spawn(a,13594,4136,4383)].filter(Boolean);
 for(const n of a.visionActors.slice(1))n.setPositionToFace?.(loc(4139,4383));
 later(p,1,()=>{if(sessions.get(p)===a){p.moveTo(loc(4013,4777));camShot(p,[4012,4778,600],[4004,4767,200]);}});
 later(p,2,()=>{if(sessions.get(p)===a)Scenes.fade(p,false);});
}
function visionScene(a,move,look,at){const p=a.player;Scenes.fade(p,true);later(p,2,()=>{if(sessions.get(p)!==a)return;if(at)p.moveTo(loc(at[0],at[1]));camShot(p,move,look);Scenes.fade(p,false);});}
function visionEnd(a){
 const p=a.player;Scenes.fade(p,true);
 later(p,1,()=>{if(sessions.get(p)!==a)return;p.moveTo(loc(4137,4383));visionBoundaries(a,false);release(p);for(const n of a.visionActors??[])remove(a,n);a.visionActors=[];a.vision=false;try{p.setAttribute(VISION_ATTRIBUTE,null)}catch{}p.getMovementQueue?.().setBlockMovement?.(true);});
 later(p,2,()=>{if(sessions.get(p)===a)Scenes.fade(p,false);});
}
 function touch({player:p,objectId,definition}){const id=definition?.id??objectId;if(id!==STONE||stage(p)!==820||!sessions.has(p))return false;const a=sessions.get(p);if(a.viewing)return true;a.viewing=true;p.getCombat().reset();p.getMovementQueue().setBlockMovement(true);play(p,MOVARIO,'into-the-chasm-touching-the-stone-of-jas');return true;}
 function startDemons(a){
  const p=a.player;advance(p,850);a.started=false;p.getMovementQueue().setBlockMovement(false);
  for(const n of [...a.cast])remove(a,n);replace(p,PLINTH,[4139,4383,0]);
  for(const s of COMBAT_SKILLS)p.getSkillManager().setCurrentLevel(s,255,true);p.setAttribute(BOOST_ATTRIBUTE,true);
  a.demons=DEMONS.map((id,i)=>{const n=spawn(a,id,4130+i*15,4386,600);demonStates.set(n,{style:i,prayer:0,damage:0,nextAttack:a.ticks+6,switchAt:a.ticks+27});n.setHeadIcon(0);n.performGraphic(new Graphic(2847));return n;});
  a.idria=spawn(a,IDRIA,4133,4381);spawn(a,GUARDIAN,4131,4381);spawn(a,GUARDIAN,4135,4381);p.sendMessage('The Stone of Jas fills you with extraordinary strength. The Guardians of Armadyl join the battle.');
 }
 function processDemons(a){
  const p=a.player;
  for(const n of a.demons){
   if(!alive(n))continue;const s=demonStates.get(n);
   if(a.ticks%8===0)n.getCombat().getHitQueue().addPendingDamage([new HitDamage(4,HitMask.RED)]);
   if(a.ticks>=s.switchAt){const choices=[0,1,2].filter(i=>!p.getPrayerActive()[PRAYERS[i]]);s.style=choices[random(0,choices.length-1)];s.switchAt=a.ticks+27;}
   if(a.ticks<s.nextAttack||!sight(a,n))continue;s.nextAttack=a.ticks+6;
   n.performAnimation(new Animation([11392,11389,11388][s.style]));strike(p,p.getPrayerActive()[PRAYERS[s.style]]?0:random(0,31));
   if(a.ticks%48<6){const tile=p.getLocation().clone();api.core.CombatFactory.freeze(p,2);n.performAnimation(new Animation(11387));a.flame={tile,tick:a.ticks+4};}
  }
  if(a.flame&&a.ticks>=a.flame.tick){if(p.getLocation().equals(a.flame.tile))strike(p,random(15,31));a.flame=null;}
  if(a.demons.every(n=>!alive(n))){advance(p,880);p.getCombat().reset();a.idria.forceChat('That was astounding!');p.sendMessage('Both tormented demons have been defeated. Speak to Idria.');}
 }
 function modify({npc,hit:h}){
  const p=h.getAttacker(),a=sessions.get(p);if(!a)return;const style=STYLES.indexOf(h.getCombatType());
  if(npc===a.boss){if(a.protection.includes(style))h.setTotalDamage(0);else if(h.getTotalDamage()>0)a.lastStyle=style;return;}
  const s=demonStates.get(npc);if(!s)return;if(s.prayer===style)h.setTotalDamage(0);else{
   // Quest demons retain their shield; the Stone's boost supplies the damage.
   const weapon=attackWeaponName(h,p),spell=h.getSpell?h.getSpell():p.getCombat().getCastSpell()??p.getCombat().getSelectedSpell();
   if(!DEMONBANE.includes(weapon)&&!weapon.startsWith('abyssal')&&!BANE_SPELLS.includes(spell))h.multiplyRolls(0.8);s.damage+=h.getTotalDamage();if(s.damage>=150){s.damage=0;s.prayer=style;npc.setHeadIcon(style);}
  }
 }
 function death({npc}){const p=npc.getOwner?.(),a=p&&sessions.get(p);if(a&&npc===a.boss){advance(p,820);afterBalance(a);p.sendMessage('The Balance Elemental falls. Touch the Stone of Jas.');}}
function action({player:p,stepId}){const a=sessions.get(p);if(!a)return;if(stepId==='KzHwbD')startBalance(a);if(stepId==='hgivty')spawn(a,LUCIEN,4144,4383);if(stepId==='JXzCsk')startDemons(a);if(stepId==='8jJyHQ'&&stage(p)===880)p.moveTo(loc(2989,3343));if(stepId==='Y-n6z1')visionStart(a);if(stepId==='ZtR-p7'){const v=a.visionActors?.[0];try{v&&Scenes.walk(v,[4010,4771,0])}catch{}}if(stepId==='F4FKdy'){visionScene(a,[3303,3886,1150],[3288,3886,450],[3302,3886]);a.visionActors?.[0]?.performAnimation?.(new Animation(11312));}if(stepId==='YuNZKa')visionScene(a,[3545,10393,1000],[3549,10396,20],[3545,10392]);if(stepId==='Cpkvyf')visionScene(a,[4120,4383,1100],[4139,4383,500],[4122,4383]);if(stepId==='A23r3O')visionEnd(a);}
// rsprox 1696 t2153-2314, the epilogue after "And the world will be safe once more." in
// Falador, only with Dragon Slayer II complete (the transcript's own condition): fade
// (t2153) to the dragonkin tubes at 1557/1573,5101 (t2155), camera (t2156), the
// "Meanwhile" title (t2161-2175), the long cycles move (t2184), the arc to the right
// tube (t2236), the tubes hatch (t2261 seq 11434, t2271 seq 11435, t2281 the kin emerge:
// Sithaph 13583, Strisath 13585 at t2283, Sakirth 13584 at t2292), the kin speak overhead
// (t2301-2307), fade at alpha 200 (t2308), back in Falador (t2310), fade in (t2312); the
// quest completes as the scene ends (t2314, stage 900). Without DS2 the transcript ends
// at that line and Alliance completes the quest on its continue, with no epilogue. The
// chat copies of the kin lines are skipped here: the epilogue speaks them overhead. An
// interrupted epilogue leaves the stage at 880 with the player back in Falador, free to
// talk to the group again.
const KIN_LINES=new Set(['Zorgoth?','Dead.','Then we are free at last!','And a strength grows within us!','The Stone has been uncovered. The mortals try to claim its power.','Then let us bring terror and pain to them!','Yes! The dragonkin will rise once more!']);
function ds2Complete(p){const r={player:p,key:'dragon_slayer_ii',complete:false};api.emitCustomEvent?.('quest:is-complete',r);return r.complete;}
function aliveNow(p){try{return p.getHitpoints()>0&&!(p.isDyingReturn?.()??false);}catch{return true;}}
function cancelEpilogue(p){const run=epilogueByPlayer.get(p);if(!run||run.cancelled)return;run.cancelled=true;epilogues.delete(p);try{release(p);}catch{}}
function epilogueLine(e){
 if(!e?.player||stage(e.player)!==880)return;
 if(KIN_LINES.has(e.text)){if(ds2Complete(e.player))e.skip=true;return;}
 if(e.text!=='And the world will be safe once more.'||epilogues.has(e.player)||!ds2Complete(e.player))return;
 const after=e.after;e.after=()=>startEpilogue(e.player,after);
}
 function startEpilogue(p,after){
  if(epilogues.has(p))return;epilogues.add(p);hold(p,true);Scenes.fade(p,true);
  const scene=EpiScenes.open(p,'wgs-epilogue',[[1540,1585,5055,5110,0]],{},{at:[1571,5086,0]});
  const run={finished:false,cancelled:false};epilogueByScene.set(scene,run);epilogueByPlayer.set(p,run);
  const tubeL=EpiScenes.actor(scene,13587,[1557,5101,0],[1557,5095]),tubeR=EpiScenes.actor(scene,13586,[1573,5101,0],[1573,5095]);
  const hatch=EpiScenes.loc(scene,{id:54052,x:1546,y:5093,type:10,face:3});
  EpiScenes.loc(scene,{id:29733,x:1558,y:5103,type:10,face:0});EpiScenes.loc(scene,{id:29733,x:1574,y:5103,type:10,face:0});
  let sithaph,strisath,sakirth;
  const at=(t,fn)=>later(p,t,()=>{if(run.cancelled)return;if(EpiScenes.get(p)===scene)fn();});
  const tail=(t,fn)=>later(p,t,()=>{if(run.finished&&!run.cancelled&&aliveNow(p)&&epilogueByPlayer.get(p)===run)fn();});
  at(3,()=>camShot(p,[1567,5062,710],[1567,5071,709]));
  at(5,()=>p.sendMessage?.('You have unlocked a new music track: <col=e00a19>The Kin</col>'));
  at(4,()=>Scenes.fade(p,false));
  at(8,()=>{try{senderOf(p)?.mountSubInterface?.((161<<16)|1,837,1,{postScripts:[{scriptId:7057,args:[0,0,0,0,0,(837<<16)|1]},{scriptId:7057,args:[0,0,0,0,0,(837<<16)|13]}]});}catch{}});
  at(10,()=>{const s=senderOf(p);try{for(const c of[4,5,6,7,8,9,10,11,12])s?.sendString?.('Meanwhile',(837<<16)|c);}catch{}});
  at(20,()=>{try{senderOf(p)?.closeSubInterface?.((161<<16)|1);}catch{}});
  at(29,()=>{camCycles(p,[1567,5092,710],1950);senderOf(p)?.sendCameraRotateToCoordinate?.(1567,5071,709,1,'linear');sound(p,8929,25);});
  at(81,()=>{camArc(p,[1570,5092],[1575,5093],710,600);senderOf(p)?.sendCameraLookAt?.(1575,5104,709,{rate:1,rate2:0});});
  at(106,()=>{tubeR?.performAnimation?.(new Animation(11434));try{api.core.ObjectManager?.deregister?.(hatch,true);}catch{}EpiScenes.loc(scene,{id:32146,x:1546,y:5093,type:10,face:3});sound(p,9153);sound(p,9147,73);sound(p,9139,142);});
  at(116,()=>{tubeL?.performAnimation?.(new Animation(11434));tubeR?.performAnimation?.(new Animation(11435));sound(p,9142,82);sound(p,9152,161);sound(p,9161);});
  at(126,()=>{tubeL?.performAnimation?.(new Animation(11435));if(tubeR)EpiScenes.removeActor(scene,tubeR);sithaph=EpiScenes.actor(scene,13583,[1575,5101,0],[1576,5081]);});
  at(128,()=>{strisath=EpiScenes.actor(scene,13585,[1554,5099,0],[1574,5098]);if(sithaph)try{EpiScenes.walk(sithaph,[1569,5099,0]);}catch{}});
  at(129,()=>{camCycles(p,[1575,5093,620],210,'ease_out_sine');senderOf(p)?.sendCameraRotateToCoordinate?.(1563,5102,619,210,'ease_out_sine');});
  at(137,()=>{EpiScenes.actor(scene,13592,[1558,5103,0]);sakirth=EpiScenes.actor(scene,13584,[1559,5101,0],[1559,5095]);if(strisath)try{EpiScenes.walk(strisath,[1565,5099,0]);}catch{}});
  for(const[t,get,text]of[[146,()=>sakirth,'Zorgoth?'],[147,()=>sithaph,'Dead.'],[148,()=>strisath,'Then we are free at last!'],[149,()=>sakirth,'And a strength grows within us!'],[150,()=>sithaph,'The Stone has been uncovered. The mortals try to claim its power.'],[151,()=>sakirth,'Then let us bring terror and pain to them!'],[152,()=>strisath,'Yes! The dragonkin will rise once more!']])at(t,()=>get()?.forceChat?.([text]));
  at(153,()=>Scenes.fade(p,true,50,200));
  at(155,()=>{if(!aliveNow(p)){cancelEpilogue(p);return;}scene.finished=true;run.finished=true;EpiScenes.end(p,false);p.moveTo(loc(2989,3341));});
  tail(157,()=>Scenes.fade(p,false));
 tail(159,()=>{epilogueByPlayer.delete(p);epilogues.delete(p);heldScenes.delete(p);after?.();quest?.complete?.(p);});
 }
 function idria({player:p,npcId}){if(npcId!==IDRIA||stage(p)!==880||!sessions.has(p))return false;play(p,npcId,'into-the-chasm-talking-to-idria-after-killing-the-tormented-demons');return true;}
function login({player:p}){
 release(p);epilogues.delete(p);const stale=epilogueByPlayer.get(p);if(stale)stale.cancelled=true;
 if(p.getAttribute?.(BOOST_ATTRIBUTE)){for(const s of COMBAT_SKILLS)p.getSkillManager().setCurrentLevel(s,Math.min(p.getSkillManager().getCurrentLevel(s),p.getSkillManager().getMaxLevel(s)),true);p.setAttribute(BOOST_ATTRIBUTE,null);}
 const l=p.getLocation(),z=l.getZ(),inBox=([minX,maxX,minY,maxY])=>l.getX()>=minX&&l.getX()<=maxX&&l.getY()>=minY&&l.getY()<=maxY;
 if(stage(p)===880&&z===0&&inBox([1540,1585,5055,5110]))p.moveTo(loc(2989,3343));
 const marker=p.getAttribute?.(VISION_ATTRIBUTE);if(marker)try{p.setAttribute(VISION_ATTRIBUTE,null)}catch{}
 if(marker&&z===0&&(FAR_BOXES.some(inBox)||inBox([4096,4159,4352,4419])))p.moveTo(new Location(3229,9527,2));
}
function logout({player:p}){try{Scenes.cancel(p)}catch{}try{if(EpiScenes.get(p))EpiScenes.end(p,true)}catch{}release(p);epilogues.delete(p);const a=sessions.get(p);if(a){for(const n of a.cast)api.removeNpc(n);sessions.delete(p);}}
api.onPlayerLogout?.(logout);
api.onPlayerBeforeDeath?.(({player:p}={})=>{if(p&&epilogueByPlayer.has(p))cancelEpilogue(p);});
 // shortcut: use the shared floor-loot death system at the rim until server deaths support gravestones.
 function deathDrop(e){if(!sessions.has(e.player)||!e.dropEligible)return;api.core.ItemOnGroundManager.registerLocation(e.player,e.item,new Location(3229,9527,2),null);e.handled=true;}
 api.onCustomEvent('wgs:approach-stone',enter);
 api.onCustomEvent('npc-dialogue:action',action);
 api.onCustomEvent('npc-dialogue:line',epilogueLine);
 api.onObjectInteraction('Stone of Jas',{Touch:touch});
 api.onNpcInteraction('Idria',{'Talk-to':idria});
 api.onNpcHitModify(modify);
 api.onNpcDeath(death);
 api.onPlayerDeathItemDrop(deathDrop);
 api.onPlayerLogin(login);
 return {StoneArea,enter,modify,protect,processDemons,startDemons,sessions,demonStates,balanceIntro,startBalance,startEpilogue,visionStart,visionScene,visionEnd,action,touch,release};
};
