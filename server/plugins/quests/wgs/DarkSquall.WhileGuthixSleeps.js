/** Black Knight Catacombs: Wiki route, cache scenery, Silif's rescue and escort. */
const {talkMaySetOff,tileOf}=require('../../world/LastClick');
const {landing}=require('../../world/Landing');
const {createQuestScenes,holdSceneClicks}=require('../QuestScenes');
module.exports=function registerDarkSquall({api,stage,advance,held,give,val,play,ATTRIBUTES,mark=(p,k,v)=>p.setAttribute(k,v)}){
 const {Area,Boundary,Location,Item,ItemOnGroundManager,Skill,MagicSpellbook,CombatType,Animation,World}=api.core;
 const Scenes=createQuestScenes(api,{onEnd:(p,scene)=>{if(scene.name==='wgs-dark-squall-development')restoreDevelopment(p);}});
 const sender=p=>p.getPacketSender();
 const mendSounds=(p)=>{sender(p).sendSoundEffect(9128,1,83,255);sender(p).sendSoundEffect(9118,1,93,255);sender(p).sendSoundEffect(9136,1,293,255);sender(p).sendSoundEffect(2469,1,315,255);};
 const development=new WeakMap();
 const developmentDeparture=new WeakMap();
 function ownedActor(p,id){return [...World.getNpcs()].find(n=>n&&n.isRegistered()&&n.getOwner?.()===p&&n.getId()===id)||null;}
function restoreDevelopment(p){
 const s=development.get(p);development.delete(p);if(!s)return;
 const staged=developmentDeparture.get(s.startedOn);
 if(s.fadeIn&&staged?.equals(p.getLocation()))developmentDeparture.set(s.startedOn,tileOf(p));
 if(!s.fadeIn)try{Scenes.closeFade(p)}catch{}
 api.emitCustomEvent('wgs:refresh-castle-group',{player:p});
}
/** The development taken over (rsprox 1698 ticks 3822-3910): fade out on "Hang on... did you hear that?", the workshop staging (Akrisae 13544, Thaerisk 13513), camera, fade in; the knock, Hazelmere's entrance and mind-meld, the whisper shots and the exit walks follow from the dialogue lines. */
 function startDevelopment(p,startedOn){
  if(Scenes.get(p))return;Scenes.fade(p,true);Scenes.controls(p,true,true);
  const scene=Scenes.open(p,'wgs-dark-squall-development',[[2984,2993,3338,3348,0]],{canTeleport:()=>false});
 const akrisae=ownedActor(p,AKRISAE),thaerisk=ownedActor(p,13511);
 for(const n of [akrisae,thaerisk])if(n)api.removeNpc(n);
 const state={scene,startedOn,akrisae:Scenes.actor(scene,AKRISAE,[2989,3342,0],[2987,3343,0]),thaerisk:Scenes.actor(scene,13511,[2990,3342,0],[2988,3342,0]),hazelmere:null};
  development.set(p,state);
  Scenes.loc(scene,{id:54059,x:2985,y:3341,type:0,face:2},0);
  Scenes.loc(scene,{id:54059,x:2991,y:3341,type:0,face:0},0);
  Scenes.loc(scene,{id:53282,x:2988,y:3343,type:0,face:1},0);
  Scenes.later(scene,2,()=>{
   p.moveTo(new Location(2987,3343,0));Scenes.face(p,[2989,3343,0]);
   if(startedOn)developmentDeparture.set(startedOn,tileOf(p));
   if(state.akrisae){state.akrisae.setNpcTransformationId(13544);state.akrisae.moveTo(new Location(2989,3343,0));Scenes.face(state.akrisae,[2987,3343,0]);}
   if(state.thaerisk){state.thaerisk.setNpcTransformationId(13513);state.thaerisk.moveTo(new Location(2990,3342,0));Scenes.face(state.thaerisk,[2988,3342,0]);}
   Scenes.camera(p,[2987,3339,310],[2989,3344,210]);
  });
  Scenes.later(scene,3,()=>Scenes.fade(p,false));
 }
function knockShot(p,state){
 if(state.hazelmere)return;
 sender(p).sendSoundEffect(1735,1,0,255);
 sender(p).sendCameraLookAt(2982,3342,210,{cycles:90,easing:'ease_out_sine'});
 sender(p).sendCameraMoveTo(2990,3340,310,{cycles:90,easing:'ease_out_sine',ignoreTerrain:true});
 state.hazelmere=Scenes.actor(state.scene,13564,[2985,3341,0],[2987,3341,0]);
 if(state.hazelmere)Scenes.walk(state.hazelmere,[2986,3342,0]);
}
 function developmentLine(e){
  const {player:p,text}=e,state=development.get(p);
 if(text==='Hang on... did you hear that?'&&stage(p)>=340&&stage(p)<490){startDevelopment(p,e.startedOn);return;}
  if(!state)return;
  if(text==='*knock knock knock*')knockShot(p,state);
  else if(text==='Er... come in?')e.after=()=>{
   p.performAnimation(new Animation(11407));
   state.hazelmere?.performAnimation(new Animation(11406));mendSounds(p);
  };
  else if(text==='*whispers* Do you have any idea what they\'re doing?')Scenes.camera(p,[2987,3340,280],[2990,3343,180]);
  else if(text==='Are you sure about this? Lucien is extremely dangerous!')Scenes.camera(p,[2990,3340,310],[2985,3343,210]);
  else if(text==='Er... Sorry to interrupt, Blurite Rock, but would you mind explaining who this is?'){
   sender(p).sendCameraLookAt(2990,3349,210,{cycles:90,easing:'ease_out_sine'});
   sender(p).sendCameraMoveTo(2988,3337,390,{cycles:90,easing:'ease_out_sine',ignoreTerrain:true});
  }
  else if(text==='*sigh* Ipmesi human.')e.after=()=>{
   state.thaerisk?.performAnimation(new Animation(11407));
   state.hazelmere?.performAnimation(new Animation(11406));mendSounds(p);
  };
  else if(text==='Blah blah!')e.after=()=>{
   if(state.thaerisk)Scenes.walk(state.thaerisk,[2993,3341,0]);
   if(state.hazelmere)Scenes.walk(state.hazelmere,[2992,3341,0]);
   Scenes.later(state.scene,8,()=>{Scenes.fade(p,true);Scenes.later(state.scene,2,()=>{state.fadeIn=true;Scenes.end(p,false);Scenes.fade(p,false);});});
  };
 }
 const TILE=53349,TRAPDOOR=53350,TILE_PARENT=54076;
 const BRIDGE_NORTH=53511,BRIDGE_SOUTH=53512,WALL_BOTTOM=53513,WALL_TOP=53514;
 const BASE_DOOR=53365,BASE_EXIT=53366,SHORTCUT_INNER=53478,SHORTCUT_OUTER=53479,CELL=53443;
 const ELITE_WARDROBE=53361,ELITE_WARDROBE_OPEN=53362,SQUALL_WARDROBE=53372,SQUALL_WARDROBE_OPEN=53374,DESK=53359,KEY_RACK=53363,SUPPLY_TABLE=53367,RUNE_TABLE=53503;
 const JAIL_SILIF=13524,ARMOURED_SILIF=13521,AKRISAE=13543;
 const ELITE=[29560,29562,29564],SQUALL=[29566,29568,29570],CELL_KEY=29534,STRANGE_ORB=29535,TELEORB=29536;
 const FOOD=379,RESTORE=2430,KNIGHTS=[13463,13464],KINSHRA=[13463,13464,13465,13466,13467,13468,13469,13470];
 const DISGUISE_HELM=1139,DISGUISE_BODY=1101,UNPOWERED_ORB=567,COSMIC=564,RUNES=[563,560]; // law, death
 const ICE_TELEPORT_ATTRIBUTE='while-guthix-sleeps:ice-mountain-teleport';
 const ORB_ATTRIBUTE='while-guthix-sleeps:catacomb-open',ARMOUR_ATTRIBUTE='while-guthix-sleeps:elite-armour-drops';
 const TILE_ATTRIBUTE='while-guthix-sleeps:tile-inspected',TABLES_ATTRIBUTE='while-guthix-sleeps:tables-searched';
 // The searched forms (53360, 53364, 53368, 53504, wardrobe 53373) each follow a flag; searching one still gives what is missing.
 const EMPTY_DESK=53360,EMPTY_KEY_RACK=53364,EMPTY_SUPPLY_TABLE=53368,EMPTY_RUNE_TABLE=53504,EMPTY_SQUALL_WARDROBE=53373;
 const FOOD_ATTRIBUTE='while-guthix-sleeps:silif-fed',POTION_ATTRIBUTE='while-guthix-sleeps:silif-restored';
 const ARMOUR_GIVEN_ATTRIBUTE='while-guthix-sleeps:silif-armour',SHORTCUT_ATTRIBUTE='while-guthix-sleeps:catacomb-shortcut';
 const INNER_BASE_ATTRIBUTE='while-guthix-sleeps:inner-base';
 ATTRIBUTES.push(ICE_TELEPORT_ATTRIBUTE,ORB_ATTRIBUTE,ARMOUR_ATTRIBUTE,FOOD_ATTRIBUTE,POTION_ATTRIBUTE,ARMOUR_GIVEN_ATTRIBUTE,SHORTCUT_ATTRIBUTE,INNER_BASE_ATTRIBUTE);
 const guards=new WeakMap(),followers=new WeakMap(),captives=new WeakMap();
 // follower_npc (varp 447) = id << 16 | index, -1 for none: live names wgs_silif_follower_armour (13522) from "Very well. I'm right
 // behind you." until the teleorb is handed over (rsprox 1698, ticks 4692-4739). A pet keeps the slot it has.
 const FOLLOWER_VARP=447,SILIF_FOLLOWER=13522;
 function showSilif(p,npc){
  const sender=p.getPacketSender(),current=sender.getVarp(FOLLOWER_VARP)|0,own=current>0&&current>>>16===SILIF_FOLLOWER;
  const value=npc?(SILIF_FOLLOWER<<16)|(npc.getIndex()&0xffff):-1;
  if(current===value||(!own&&(!npc||current>0)))return;
  sender.sendConfig(FOLLOWER_VARP,value);
 }
 const dressed=(p,ids)=>ids.every(id=>p.getEquipment().contains(id));
 const disguise=p=>dressed(p,ELITE)||dressed(p,SQUALL);
 const active=p=>stage(p)>=400;
 const id=e=>e.definition?.id??api.core.ObjectDefinition.forPlayer(e.objectId,e.player)?.id??e.objectId;
 const ready=p=>val(p,FOOD_ATTRIBUTE)&&val(p,POTION_ATTRIBUTE);
 const hasArmour=p=>ELITE.every(item=>held(p,item));
 function statement(p,text){const {DialogueChainBuilder,StatementDialogue,EndDialogue}=api.core;p.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new StatementDialogue(0,text)).add(new EndDialogue(1)));}
 function itemBox(p,item,text){const {DialogueChainBuilder,ItemStatementDialogue,EndDialogue}=api.core;p.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new ItemStatementDialogue(0,item,text)).add(new EndDialogue(1)));}
 function login({player}){sync(player);mapChange({player});}
 function mapChange({player:p}){
  const l=p.getLocation(),s=stage(p);
  if(s>=490&&s<560&&l.getZ()===2&&l.getX()>=4096&&l.getX()<=4163&&l.getY()>=4660&&l.getY()<=4863){
   if(!captives.has(p))captives.set(p,api.spawnNpc({id:JAIL_SILIF,x:4135,y:4790,z:2,wanderRadius:0,owner:p,ownerOnly:true}));
   if(val(p,ARMOUR_GIVEN_ATTRIBUTE))captives.get(p).setNpcTransformationId(ARMOURED_SILIF);
  }else if(captives.has(p)){api.removeNpc(captives.get(p));captives.delete(p);}
  if(s<560||s>=610||followers.has(p)||l.getX()<4096||l.getX()>4163||l.getY()<4660||l.getY()>4863||![1,2].includes(l.getZ()))return;
  const position=s>=580&&l.getZ()===1?new Location(4120,4840,1):l.transform(-1,0);
  const npc=api.spawnNpc({id:ARMOURED_SILIF,x:position.getX(),y:position.getY(),z:position.getZ(),wanderRadius:0,owner:p,ownerOnly:true});
  followers.set(p,npc);if(s<580||!held(p,TELEORB))showSilif(p,npc);
 }

 function group({player,npcId}){
  if(stage(player)<400||stage(player)>=490||![13540,13511,AKRISAE].includes(npcId))return false;
  const who=npcId===13540?'idria':npcId===13511?'thaerisk':'akrisae';
  play(player,npcId,'forming-a-fellowship-second-recruitment-talking-to-the-akrisae-after-all-the-heroes-are-assembled-talking-to-'+who+'-again');return true;
 }
 function iceTeleport(event){
  const {player:p,npcId,stepId}=event;
  if(npcId!==AKRISAE||stepId!=='wgs-ice-mountain'||stage(p)<400||stage(p)>=490)return;
  const l=p.getLocation();if(l.getZ()!==0||l.getX()<2948||l.getX()>3001||l.getY()<3327||l.getY()>3356)return;
  if(val(p,ICE_TELEPORT_ATTRIBUTE)){p.sendMessage('You have already used Akrisae’s teleport to Ice Mountain.');return;}
  // The development scene moves this conversation and replaces its Akrisae.
  const staged=developmentDeparture.get(event.startedOn);
  const place=staged&&!event.npc?.isRegistered()?{from:staged}:undefined;
  if(!talkMaySetOff(event,place))return;
  p.setAttribute(ICE_TELEPORT_ATTRIBUTE,1);p.getCombat().reset();p.moveTo(new Location(3019,3486,0));
 }
 function sync(p){if(!active(p))return;p.getPacketSender().sendVarbit(10803,val(p,ORB_ATTRIBUTE)?2:0).sendVarbit(10780,val(p,ARMOUR_GIVEN_ATTRIBUTE)?3:2);}
function cleanup({player}){if(Scenes.get(player)?.name==='wgs-dark-squall-development')Scenes.end(player,true);const c=captives.get(player);if(c)api.removeNpc(c);captives.delete(player);const n=followers.get(player);if(n)api.removeNpc(n);followers.delete(player);showSilif(player,null);}
 function follow(p){cleanup({player:p});const l=p.getLocation();const npc=api.spawnNpc({id:ARMOURED_SILIF,x:l.getX(),y:l.getY(),z:l.getZ(),wanderRadius:0,owner:p,ownerOnly:true});followers.set(p,npc);showSilif(p,npc);advance(p,560);}
 class CatacombsArea extends Area{
  constructor(){super([new Boundary(4096,4163,4660,4863,1),new Boundary(4096,4163,4660,4863,2)]);}
  npcAggression(p,n){return KINSHRA.includes(n.getId())?!disguise(p):null;}
  process(m){
   if(m.isNpc?.())return;
   if(!m.isPlayer?.())return;const p=m.getAsPlayer(),f=followers.get(p);if(!f)return;
   const l=p.getLocation(),n=f.getLocation();
   if(stage(p)>=580)return;
    showSilif(p,f);
   if(l.getZ()!==n.getZ()||l.getDistance(n)>12)f.moveTo(l.transform(-1,0));
   else if(l.getDistance(n)>1)api.core.PathFinder.calculateWalkRoute(f,l.getX(),l.getY());
   if(stage(p)===560&&l.getZ()===1&&Math.abs(l.getX()-4120)<=3&&Math.abs(l.getY()-4840)<=3){
    f.getMovementQueue().reset();advance(p,580);play(p,ARMOURED_SILIF,'the-dark-squall-leaving-silif-by-the-map-board');
   }
  }
  postLeave(m,logout){if(m.isPlayer?.())cleanup({player:m.getAsPlayer()});}
 }
 function fortress({player,objectId,object}){
  if(!active(player)||objectId!==api.core.ObjectIdentifiers.STURDY_DOOR)return false;
  if(!disguise(player)&&!dressed(player,[DISGUISE_HELM,DISGUISE_BODY])){player.sendMessage('You need a guard disguise to enter the fortress.');return true;}
  const l=object.getLocation();player.moveTo(new Location(l.getX(),player.getLocation().getY()<=l.getY()?l.getY()+1:l.getY()-1,l.getZ()));return true;
 }
 function inspect(e){if(!active(e.player)||id(e)!==TILE)return false;mark(e.player,TILE_ATTRIBUTE,1);statement(e.player,'You inspect the tile and notice that it has an orb symbol carved into it.');return true;}
 function charge(e){
  if(!active(e.player)||e.objectId!==TILE_PARENT)return;
  const p=e.player,name=api.core.CacheDefinitions.getSpellName(e.spellWidget,e.spellItemId),match=/^charge (water|earth|fire|air) orb$/i.exec(name||'');
  if(!match)return;e.handled=true;
  if(val(p,ORB_ATTRIBUTE)){p.sendMessage('The trapdoor is already revealed.');return;}
  const index=['water','earth','fire','air'].indexOf(match[1].toLowerCase()),rune=[555,557,554,556][index],level=[56,60,63,66][index];
  if(p.getSpellbook()!==MagicSpellbook.NORMAL||p.getSkillManager().getCurrentLevel(Skill.MAGIC)<level){p.sendMessage('You need the standard spellbook and the Magic level for this spell.');return;}
  const cost=[[UNPOWERED_ORB,1],[COSMIC,3],[rune,30]];
  if(cost.some(([item,n])=>p.getInventory().getAmount(item)<n)){p.sendMessage('You need an unpowered orb, three cosmic runes and thirty elemental runes.');return;}
  for(const[item,n]of cost)p.getInventory().deleteNumber(item,n);
  p.getSkillManager().addExperience(Skill.MAGIC,[66,70,73,76][index]);mark(p,ORB_ATTRIBUTE,1);sync(p);
  play(p,AKRISAE,'the-dark-squall-opening-the-trapdoor-to-the-black-knight-catacombs');
 }
 function enter(e){if(!active(e.player)||id(e)!==TRAPDOOR||!val(e.player,ORB_ATTRIBUTE))return false;advance(e.player,490);e.player.moveTo(new Location(4105,4675,1));return true;}
 function bridge(e){const n=id(e);if(!active(e.player)||![BRIDGE_NORTH,BRIDGE_SOUTH].includes(n))return false;e.player.moveTo(new Location(4112,n===BRIDGE_SOUTH?4703:4696,1));return true;}
 function wall(e){const n=id(e);if(!active(e.player)||![WALL_BOTTOM,WALL_TOP].includes(n))return false;e.player.moveTo(new Location(4133,n===WALL_BOTTOM?4727:4724,n===WALL_BOTTOM?2:1));return true;}
 function door(e){
  const n=id(e),p=e.player;if(!active(p)||![BASE_DOOR,BASE_EXIT,SHORTCUT_INNER,SHORTCUT_OUTER].includes(n))return false;
  if(n===BASE_DOOR&&!disguise(p)){p.sendMessage('You need elite black armour or Dark Squall robes to enter the inner base.');return true;}
  if(n===SHORTCUT_OUTER&&!val(p,SHORTCUT_ATTRIBUTE)){p.sendMessage('The solid door is locked from the other side.');return true;}
  if(n===SHORTCUT_INNER)mark(p,SHORTCUT_ATTRIBUTE,1);
  if(n===BASE_DOOR)mark(p,INNER_BASE_ATTRIBUTE,1); // live's stage 490 -> 500 as the door is passed (rsprox 226/1698 tick 4128)
  const destination=n===BASE_DOOR?[4113,4842,1]:n===BASE_EXIT?[4104,4798,2]:n===SHORTCUT_INNER?[4117,4690,1]:[4097,4791,2];
  p.moveTo(new Location(...destination));return true;
 }
 // rsprox 226/1698 (main game) and 233/479 (rev 233, quest done): each search's item box, the two items it shows (11) or its one
 // (193), with sound 2582 as the items go in: the wardrobes t4478 and t4501, the desk t4510, the key rack t4524, the rune table t4568
 // and t6286, the supply table t4594 (479 t220, t451, t841, t982). Too little room takes nothing, plays no sound and adds "However,
 // you don't have enough room to take it/them." (desk t4508, supply table t4579, the Dark Squall wardrobe 479 t670); ours for the
 // elite wardrobe, the key rack and the rune table with room for neither rune, which no recording shows. Nothing left to take is a
 // game message, "You search the desk, but find nothing of interest." (479 t73, t454, t845, t1354, t1806, t1911).
 const FINDS=[
  [[ELITE_WARDROBE_OPEN],ELITE,[ELITE[1],ELITE[2]],'You search the wardrobe and find some elite black armour.'],
  [[SQUALL_WARDROBE_OPEN,EMPTY_SQUALL_WARDROBE],SQUALL,[SQUALL[1],SQUALL[2]],'You search the wardrobe and find some Dark Squall robes.'],
  [[DESK,EMPTY_DESK],[STRANGE_ORB],[STRANGE_ORB],'You search the desk and find a strange orb.'],
  [[KEY_RACK,EMPTY_KEY_RACK],[CELL_KEY],[CELL_KEY],'You search the key rack and find a key.'],
  [[SUPPLY_TABLE,EMPTY_SUPPLY_TABLE],[FOOD,RESTORE],[FOOD,RESTORE],'You search the table and find a lobster and a restoration potion.'],
  [[RUNE_TABLE,EMPTY_RUNE_TABLE],RUNES,RUNES,'You search the table and find a law rune and a death rune.'],
 ];
 const TAKE_SOUND=2582,runeBit=p=>stage(p)>=630?4:2;
 function findBox(p,[first,second],text){
  if(second===undefined){itemBox(p,first,text);return;}
  const {DialogueChainBuilder,DoubleItemStatementDialogue,EndDialogue}=api.core;
  p.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new DoubleItemStatementDialogue(0,first,second,text)).add(new EndDialogue(1)));
 }
 /** The rune table goes by its own taken flag (varbit 10854), not the pack: the runes join any stacks held (t6286, 364 -> 365 law
  * runes). With room for one rune the law rune goes in and the death rune lands at the player's feet for them alone, lasting 200
  * ticks (t4568: obj_add despawn=200, ownership=self, neverturnpublic=true). With room for neither, nothing is taken. */
 function takeRunes(p,text){
  const inventory=p.getInventory(),fits=item=>inventory.canTake(new Item(item,1));
  if(!RUNES.some(fits)){findBox(p,RUNES,`${text} However, you don't have enough room to take them.`);return false;}
  for(const item of RUNES){
   if(fits(item))inventory.adds(item,1);
   else ItemOnGroundManager.registerLocation(p,new Item(item,1),p.getLocation().clone(),p.getPrivateArea(),{goesGlobal:false,despawnDelay:200});
  }
  return true;
 }
 function search(e){
  const n=id(e),p=e.player;if(!active(p)||stage(p)<490)return false;
  const find=FINDS.find(([ids])=>ids.includes(n));
  if(!find)return false;
  const [ids,items,shown,text]=find,runes=ids.includes(RUNE_TABLE);
  if(!disguise(p)){p.sendMessage('You need a disguise before searching the Dark Squall’s supplies.');return true;}
  const missing=runes?(val(p,TABLES_ATTRIBUTE)&runeBit(p)?[]:items):items.filter(item=>!held(p,item));
  if(!missing.length){p.sendMessage(text.replace(/ and find .*$/,', but find nothing of interest.'));return true;}
  if(runes){if(!takeRunes(p,text))return true;}
  else if(p.getInventory().getFreeSlots()<missing.length){findBox(p,shown,`${text} However, you don't have enough room to take ${items.length>1?'them':'it'}.`);return true;}
  else for(const item of missing)give(p,item);
  p.getPacketSender().sendSound(TAKE_SOUND,1,0);
  // The key's box comes with live's stage 500 -> 510 (Progress).
  findBox(p,shown,text);
  const table=[SUPPLY_TABLE,EMPTY_SUPPLY_TABLE].includes(n)?1:runes?runeBit(p):0;
  mark(p,TABLES_ATTRIBUTE,val(p,TABLES_ATTRIBUTE)|table);return true;
 }
 function wardrobe(e){
  const n=id(e),p=e.player;if(!active(p)||stage(p)<490||![ELITE_WARDROBE,ELITE_WARDROBE_OPEN,SQUALL_WARDROBE,SQUALL_WARDROBE_OPEN,EMPTY_SQUALL_WARDROBE].includes(n))return false;
  const next=n===ELITE_WARDROBE?ELITE_WARDROBE_OPEN:n===SQUALL_WARDROBE?SQUALL_WARDROBE_OPEN:n===ELITE_WARDROBE_OPEN?ELITE_WARDROBE:SQUALL_WARDROBE;
  api.core.ObjectManager.deregister(e.object,true);
  api.core.ObjectManager.register(new api.core.GameObject(next,e.object.getLocation().clone(),e.object.getType(),e.object.getFace(),null),true);
  return true;
 }
 // rsprox 1698 ticks 4649-4651 (in) and 4697-4699 (out): the gate opens with an invisible wall (38848) left on the crossing, the
 // opener steps over and it is shut two ticks later. The open gate has no option, so it must not stay for the next player.
 const CELL_BLOCKER=38848,CELL_OPEN_TICKS=2;
 function openCell(e){
  if(!active(e.player)||id(e)!==CELL)return false;const p=e.player;
  if(!held(p,CELL_KEY)&&stage(p)<520){p.sendMessage('The cell is locked. Find its key in the inner base.');return true;}
  if(p.getForceMovement())return true;
  const {GameObject,ObjectManager,TaskManager,CountdownTask,ForceMovement,ForceMovementTask}=api.core;
  const entering=p.getLocation().getX()<4132;
  const from=new Location(entering?4131:4132,4791,2),to=new Location(entering?4132:4131,4791,2);
  if(!p.getLocation().equals(from))p.moveTo(from.clone());
  const blocker=new GameObject(CELL_BLOCKER,e.object.getLocation().clone(),e.object.getType(),e.object.getFace(),null);
  const open=new GameObject(CELL+1,new Location(4131,4791,2),0,1,null);
  ObjectManager.deregister(e.object,true);ObjectManager.register(blocker,true);ObjectManager.register(open,true);
  TaskManager.submit(landing(new ForceMovementTask(p,1,new ForceMovement(from.clone(),new Location(entering?1:-1,0),0,30,entering?1:3,819)),p));
  followers.get(p)?.moveTo(to.clone()); // Silif, when he is following, is not left behind the gate
  TaskManager.submit(new CountdownTask({},CELL_OPEN_TICKS,()=>{ObjectManager.deregister(open,true);ObjectManager.deregister(blocker,true);ObjectManager.register(e.object,true);}));
  advance(p,520);return true;
 }
 function silif({player,npcId,npc}){
  if(!active(player)||![JAIL_SILIF,ARMOURED_SILIF].includes(npcId))return false;
  let v=stage(player)>=580&&!held(player,TELEORB)?'leaving-silif-by-the-map-board':stage(player)>=580?'talking-to-silif-by-the-map-board':stage(player)<520?'talking-to-silif':followers.has(player)?'talking-to-silif-while-following-the-player':!ready(player)?'talking-to-silif-after-unlocking-his-cell':val(player,ARMOUR_GIVEN_ATTRIBUTE)?'talking-to-silif-after-he-returns-to-his-cell':'talking-to-silif-after-he-has-been-restored-and-fed';
  play(player,npcId,'the-dark-squall-'+v);return true;
 }
 function feed(p,itemId){
  const item=p.getInventory().getItems().find(i=>i?.getId()===itemId),name=item?.getDefinition().getName()||'';
  const potion=/^Restore potion\([1-4]\)$/.test(name),food=api.core.CacheDefinitions.getItem(itemId)?.inventoryActions?.includes('Eat');
  if(!potion&&!food)return false;
  const attribute=potion?POTION_ATTRIBUTE:FOOD_ATTRIBUTE;
  if(val(p,attribute)){p.sendMessage(`Silif has already ${potion?'had the restore potion':'eaten'}.`);return true;}
  p.getInventory().deleteNumber(itemId,1);mark(p,attribute,1);advance(p,ready(p)?540:530);
  p.sendMessage(`You carefully ${potion?'administer the restoration potion':'feed the food'} to Silif.`);return true;
 }
 function use(e){
  const {player:p,target:npc,itemId}=e;if(!active(p)||npc.getId()!==JAIL_SILIF||stage(p)<520)return;
  if(ELITE.includes(itemId)&&ready(p)&&hasArmour(p)){e.handled=true;for(const item of ELITE)p.getInventory().deleteNumber(item,1);mark(p,ARMOUR_GIVEN_ATTRIBUTE,1);advance(p,550);sync(p);mapChange({player:p});play(p,JAIL_SILIF,'the-dark-squall-talking-to-silif-after-he-returns-to-his-cell');return;}
  e.handled=feed(p,itemId);
 }
function line(e){developmentLine(e);if(active(e.player)&&e.text==='Very well. I\'m right behind you.'&&[JAIL_SILIF,ARMOURED_SILIF].includes(e.npcId))e.after=()=>follow(e.player);}
function action({player:p,stepId}){
  if(stepId==='CLZNsQ'){const state=development.get(p);if(state)knockShot(p,state);return;}
  if(!active(p))return;
  if(stepId==='V0u4qK'&&!val(p,FOOD_ATTRIBUTE)){const item=p.getInventory().getItems().find(i=>i?.getId()>=0&&api.core.CacheDefinitions.getItem(i.getId())?.inventoryActions?.includes('Eat'));if(item)feed(p,item.getId());}
  if(stepId==='Fe1qbj'&&!val(p,POTION_ATTRIBUTE)){const item=p.getInventory().getItems().find(i=>/^Restore potion\([1-4]\)$/.test(i?.getDefinition().getName()||''));if(item)feed(p,item.getId());}
  if(stepId==='HNclnD'&&hasArmour(p)){for(const item of ELITE)p.getInventory().deleteNumber(item,1);mark(p,ARMOUR_GIVEN_ATTRIBUTE,1);advance(p,550);sync(p);mapChange({player:p});}
  if(stepId==='IjPhKv'){give(p,TELEORB);showSilif(p,null);}
 }
 function condition({player:p,stepId,pages}){
  if(!active(p)||!pages?.some(v=>v.page.replace(/^Transcript:/,'')==='While Guthix Sleeps'))return;
  const food=p.getInventory().getItems().some(i=>i?.getId()>=0&&api.core.CacheDefinitions.getItem(i.getId())?.inventoryActions?.includes('Eat'));
  const potion=p.getInventory().getItems().some(i=>/^Restore potion\([1-4]\)$/.test(i?.getDefinition().getName()||''));
  const known={ss67yt:true,KQ_0Zs:false,'0X_0pv':food&&potion,LSTOP_:food&&potion,SkwosK:food&&!potion,hpM0B3:food&&!potion,ncjEmk:!food&&potion,SoF5aB:!food&&potion,NMH_xz:!disguise(p),Q1IpPk:disguise(p),tPjqCB:hasArmour(p),iIh1ce:!hasArmour(p),VlMei7:!hasArmour(p),hPixVX:hasArmour(p)};
  if(stepId in known)return known[stepId];
 }
 function killed({npc,killer}){
  if(KINSHRA.includes(npc.getId()))guards.delete(npc);
  const p=killer?.isPlayer?.()?killer.getAsPlayer():null;if(!p||!KNIGHTS.includes(npc.getId())||!active(p)||stage(p)<490||stage(p)>=900)return;
  let bit=ELITE.findIndex((_,i)=>!(val(p,ARMOUR_ATTRIBUTE)&(1<<i)));if(bit<0)bit=Math.floor(Math.random()*3);
  p.setAttribute(ARMOUR_ATTRIBUTE,val(p,ARMOUR_ATTRIBUTE)|(1<<bit));ItemOnGroundManager.registerLocation(p,new Item(ELITE[bit],1),npc.getLocation().clone(),npc.getPrivateArea());
 }
 function modifyHit({npc,hit}){
  if(!KINSHRA.includes(npc.getId())||!(npc.getArea() instanceof CatacombsArea)||!hit.getAttacker().isPlayer())return;
  const type=hit.getCombatType();let prayer=guards.get(npc);
  if(!prayer){prayer={style:type,remaining:99};guards.set(npc,prayer);}
  const blocked=prayer.remaining>0&&prayer.style===type;
  if(blocked){hit.setTotalDamage(0);hit.getAttacker().sendMessage('The elite guard’s protection prayer blocks your attack. Switch combat styles.');}
  else {
   prayer.remaining=Math.max(0,prayer.remaining-hit.getCombatMethod().attackSpeed(hit.getAttacker()));
   if(KNIGHTS.includes(npc.getId())&&type!==CombatType.MAGIC)hit.changeRolls(rolled=>Math.max(0,rolled-7));
  }
  prayer.style=type;
  npc.setHeadIcon(prayer.remaining>0?type===CombatType.MELEE?0:type===CombatType.RANGED?1:2:-1);
 }
 api.registerArea(new CatacombsArea());
 api.onObjectInteraction('Sturdy door',{Open:fortress});
 api.onObjectInteraction('Tile',{Inspect:inspect});
 api.onSpellOnObject(charge);
 api.onObjectInteraction('Trapdoor',{'Climb-down':enter});
 api.onObjectInteraction('Bridge',{'Jump-to':bridge});
 api.onObjectInteraction('Wall',{'Climb-up':wall,'Jump-down':wall});
 api.onObjectInteraction('Solid door',{Open:door});
 api.onObjectInteraction('Wardrobe',{Open:wardrobe,Close:wardrobe,Search:search});
 for(const name of ['Desk','Key rack','Table'])api.onObjectInteraction(name,{Search:search});
 api.onObjectInteraction('Gate',{Open:openCell});
 api.onNpcInteraction('Silif',{'Talk-to':silif});
 for(const name of ['Idria','Thaerisk','Akrisae'])api.onNpcInteraction(name,{'Talk-to':group});
 api.onItemOnNpc(use,{noted:false});
 api.onNpcDeath(killed);
 api.onNpcHitModify(modifyHit);
 api.onNpcDialogueCondition(condition);
 api.onCustomEvent('npc-dialogue:line',line);
holdSceneClicks(api,p=>!!Scenes.get(p));
 api.onCustomEvent('npc-dialogue:choice',iceTeleport);
 api.onCustomEvent('npc-dialogue:action',action);
 api.onPlayerLogin(login);
 api.onPlayerMapSquareChange(mapChange);
 api.onPlayerLogout(cleanup);
};
