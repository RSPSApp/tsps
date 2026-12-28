/**
 * Wiki chasm route; puzzle symbols and scenery come from the live cache. What the remains, rocks, braziers, recesses,
 * skull, mechanisms and cube show (box, item, words, anim, sound, loc and state varbits) follows rsprox 226/01698
 * (ticks 6911-7293), in the transcript's words wherever the recording agrees or shows nothing.
 * Ours: the box type of transcript lines no recording shows (a statement box), a chisel or hammer used on a brazier
 * asking the same as a spade used on rocks does (recorded), the element named in the wrong-mechanism line (the Wiki notes
 * only that its block changes), a lost block found again by searching its emptied recess (the block's destroy text:
 * "You'll need to search the chasm for another.") and its words, and clicks held while a recorded delay plays out.
 */
module.exports=function registerChasm({api,stage,open,advance,held,give,val,play,replace,ATTRIBUTES,mark=(p,k,v)=>p.setAttribute(k,v)}){
 const {PrivateArea,Boundary,Location,Equipment,TaskManager,CountdownTask,Animation,DialogueChainBuilder,StatementDialogue,ItemStatementDialogue,DoubleItemStatementDialogue,ActionDialogue,EndDialogue}=api.core;
 const {loadTranscripts}=require('../QuestRuntime');
 const {hammerIds,holdsHammer}=require('../../items/Hammers'),hammered=p=>holdsHammer(api.core,p);
 const ORBS_ATTRIBUTE='while-guthix-sleeps:elemental-orbs',BLOCKS_ATTRIBUTE='while-guthix-sleeps:elemental-blocks';
 const ROUTE_ATTRIBUTE='while-guthix-sleeps:cavity-route',ROCKS_ATTRIBUTE='while-guthix-sleeps:uncovered-braziers';
 const BRAZIERS_ATTRIBUTE='while-guthix-sleeps:braziers-emptied';
 ATTRIBUTES.push(ORBS_ATTRIBUTE,BLOCKS_ATTRIBUTE,ROUTE_ATTRIBUTE,ROCKS_ATTRIBUTE,BRAZIERS_ATTRIBUTE);
 const MOVARIO=13567,DARVE=13570,LIGHT=5435,LANTERN=4702,REACH=8,ROBES=[29566,29568,29570];
 const SPADE=952,HAMMER=2347,CHISEL=1755,REMAINS=[53809,53810];
 const WALLS=[53623,53624],WALL_DOWN=53676,CAVITIES=[53631,53632,53633],HOLES=[53830,53831,53832];
 const CUBE=54084,CUBE_READY=53693,OPENING=53622,SKULL=54082,SKULL_STATES=[53618,53619,53620,53621],ALL_BLOCKS=15;
 // 226/01698: levering rocks, their loc_anim, chiselling a low and a raised orb, reaching to a recess and placing, the cube.
 const ANIM={lever:11298,rocks:11152,chisel:827,chiselHigh:832,reach:11299,place:11300,cube:11306};
 const SOUND={take:2582,rocks:9271,done:8989,orb:2412,rumble:9307,cube:9044,skull:3424};
 // `pit` the brazier's tile and `spent` its emptied loc, `etching` the lower recess tile and `etched` its emptied loc,
 // `lock` a mechanism's tile and rotation and `push` the anim placing its block (all 226/01698); `varbits` are
 // wgs_<element>_brazier, wgs_<element>_orb_used and wgs_<element>_key_used.
 const ELEMENTS=[
  {name:'air',orb:573,block:29552,recess:53617,etched:53611,etching:[4068,4557],brazier:53819,spent:53725,pit:[4053,4589],mechanism:53629,lock:[4113,5098,2],push:11304,varbits:[10813,10816,10821],room:[4109,5112],hole:53832},
  {name:'earth',orb:575,block:29553,recess:53616,etched:53610,etching:[4056,4557],rocks:53731,brazier:53732,spent:53733,pit:[4056,4602],mechanism:53625,lock:[4147,5094,3],push:11304,varbits:[10812,10818,10823],room:[4143,5102],hole:53831},
  {name:'fire',orb:569,block:29554,recess:53615,etched:53609,etching:[4062,4554],rocks:53727,brazier:53728,spent:53729,pit:[4072,4604],varbits:[10811,10819,10824]},
  {name:'water',orb:571,block:29555,recess:53618,brazier:53820,spent:53725,pit:[4073,4588],mechanism:53627,lock:[4137,5071,1],push:11305,varbits:[10814,10817,10822],room:[4126,5080],hole:53830},
 ];
 const FIRE=ELEMENTS[2],WATER=ELEMENTS[3],PAGE='While Guthix Sleeps',busy=new WeakSet();
 // The recording's words where the transcript has none or names the wrong element (its earth rocks say fire, its water
 // brazier air): 226/01698.txt lines 110906, 110941/111159, 110996, 111013/111186/111307/111452, 111825, 111858, 112834.
 const TEXT={
  lever:'Use your spade to lever the rocks out of the way?',
  moved:n=>`You manage to move the rocks out of the way, revealing the crushed brazier beneath them. A charged ${n} orb sits within it. It seems pretty well secured.`,
  chisel:'Use your hammer and chisel to remove the orb from the brazier?',
  released:n=>`You manage to release the ${n} orb from the brazier.`,
  skullOrb:'You bring the orb towards the water symbol and it disintegrates, causing an elemental water block to be released.',
  fireBlock:'You insert the elemental fire block into the recess above the fire symbol and it clicks into place.',
  rumble:' As it does, you hear a rumbling sound coming from above you.',
  found:n=>`You search the recess and find an elemental ${n} block.`, // ours: no source has this search
 };
 const sessions=new WeakMap(),actors=new WeakMap(),prefix='into-the-chasm-';
 const visible=e=>e.definition?.id??api.core.ObjectDefinition.forPlayer(e.objectId,e.player)?.id??e.objectId;
 const loc=(x,y,z=0)=>new Location(x,y,z),dressed=p=>ROBES.every(id=>p.getEquipment().contains(id));
 function sync(p){
  const orbs=val(p,ORBS_ATTRIBUTE),blocks=val(p,BLOCKS_ATTRIBUTE);
  // Live's bits are air 1, water 2, earth 4, fire 8, and the skull goes 2, 4 with the water orb in, 3 with the fire block
  // too, 0 once open (rsprox 226/01698).
  p.getPacketSender().sendVarbit(10825,(blocks&1)|(blocks&8?2:0)|(blocks&2?4:0)|(blocks&4?8:0));
  p.getPacketSender().sendVarbit(10820,open(p)||stage(p)>=760?0:(orbs&8)?(blocks&4?3:4):(blocks&4?1:2));
 }
 class ChasmArea extends PrivateArea{
  constructor(p){super([0,1,2].map(z=>new Boundary(4032,4095,4544,4607,z)).concat([new Boundary(4096,4159,5056,5119,0),new Boundary(4095,4095,4607,4607,3),new Boundary(4068,4090,4608,4611,0)]));this.player=p;this.cast=[];}
  canAttack(){return false;}
  canTeleport(p){return descent.active(p)?false:null;}
  postLeave(m,logout){if(m===this.player){TaskManager.cancelTasks(this);for(const n of this.cast)api.removeNpc(n);sessions.delete(m);if(logout&&!descent.logout(m)&&!open(m))m.moveTo(loc(3229,9527,2));}super.postLeave(m,logout);}
 }
 function enter(p,tile=loc(4064,4600)){
  let area=sessions.get(p);if(!area){area=new ChasmArea(p);sessions.set(p,area);area.enter(p);}
  if(!val(p,ROUTE_ATTRIBUTE)){
   const order=[0,1,3];for(let i=2;i>0;i--){const j=Math.floor(Math.random()*(i+1));[order[i],order[j]]=[order[j],order[i]];}
   p.setAttribute(ROUTE_ATTRIBUTE,1+order[0]+order[1]*4+order[2]*16);
  }
  // On the way down the stage moves on as they land (1698 t6900), not over the drop.
  p.moveTo(tile);if(!open(p)&&!descent.active(p))advance(p,720);sync(p);
  // These quest locs are created by OSRS scripts and have no static map placement; rotations as 226/01698 adds them.
  if(!area.scenery){
   for(const[id,x,y,z,type=10,face=0]of [[53809,4067,4600,0,22,2],[53810,4070,4605,0,22,3],[53727,4072,4604,0,10,3],[53731,4056,4602,0,10,3],[53819,4053,4589,0,10,3],[53820,4073,4588,0,10,3],[53615,4062,4554,0,10,2],[53616,4056,4557,0,10,2],[53617,4068,4557,0,10,2],[CUBE,4063,4552,2,10,2],[53625,4147,5094,0,10,3],[53627,4137,5071,0,10,1],[53629,4113,5098,0,10,2],[53830,4126,5081,0],[53831,4143,5103,0],[53832,4109,5113,0]])replace(p,id,[x,y,z],type,face);
   area.scenery=true;
  }
  // After the quest Movario and Darve are gone; the light creatures still carry players back up.
  if(!area.cast.length){
   for(const[id,x,y]of open(p)?[]:[[MOVARIO,4062,4599],[DARVE,4061,4599]]){
    const n=api.spawnNpc({id,x,y,z:0,wanderRadius:0,owner:p,ownerOnly:true});area.enter(n);area.cast.push(n);
   }
   creatures.spawn(p,area);
  }
  for(const e of ELEMENTS)scenery(p,e);
 }
 /** An element's scenery and live state varbits from the saved bits, so a relog or a new visit finds them as left. */
 function scenery(p,e){
  const bit=1<<ELEMENTS.indexOf(e),s=p.getPacketSender(),emptied=val(p,BRAZIERS_ATTRIBUTE)&bit,uncovered=!e.rocks||val(p,ROCKS_ATTRIBUTE)&bit;
  const orb=val(p,ORBS_ATTRIBUTE)&bit,key=val(p,BLOCKS_ATTRIBUTE)&bit;
  if(emptied)replace(p,e.spent,[...e.pit,0],10,3);else if(e.rocks&&uncovered)replace(p,e.brazier,[...e.pit,0],10,3);
  if(e.etched&&orb)replace(p,e.etched,[...e.etching,0],10,2);
  if(e.mechanism&&key)replace(p,e.mechanism+1,[e.lock[0],e.lock[1],0],10,e.lock[2]);
  // Fire and earth go 1 as the rocks move and 2 once emptied, air and water 1 once emptied (226/01698 t6932-6992).
  s.sendVarbit(e.varbits[0],emptied?(e.rocks?2:1):e.rocks&&uncovered?1:0);s.sendVarbit(e.varbits[1],orb?1:0);s.sendVarbit(e.varbits[2],key?1:0);
 }
 function clear(p){for(const n of actors.get(p)||[])api.removeNpc(n);actors.delete(p);}
 function mapChange({player:p}){
  clear(p);const l=p.getLocation();if((open(p)||stage(p)>=700)&&l.getZ()===2&&l.getX()>=3200&&l.getX()<3264&&l.getY()>=9472&&l.getY()<9536){
   // The light creatures here are the chasm's own (TearsOfGuthix.Quest.js); live has no other.
   actors.set(p,(open(p)?[]:[[MOVARIO,3229,9528],[DARVE,3228,9528]]).map(([id,x,y])=>api.spawnNpc({id,x,y,z:2,wanderRadius:0,owner:p,ownerOnly:true})));
  }sync(p);
  TaskManager.submit(new CountdownTask(p,1,()=>sendInstance(p)));
 }
 function talk({player:p,npcId}){
  if(stage(p)<700||![MOVARIO,DARVE].includes(npcId))return false;
  if(npcId===DARVE){play(p,npcId,prefix+'talking-to-darve');return true;}
  if(p.getLocation().getZ()===0){play(p,npcId,prefix+'talking-to-movario-after-arriving-at-the-bottom-of-the-chasm');return true;}
  const v=stage(p)>700?'talking-to-movario-in-disguise-talking-to-him-again-'+(dressed(p)?'in-disguise':'undisguised'):'talking-to-movario-in-disguise'+(dressed(p)?'':'-talking-to-him-undisguised');play(p,npcId,prefix+v);return true;
 }
 function line(e){if(stage(e.player)===700&&e.npcId===MOVARIO&&e.text.startsWith('Okay, fine! Given I have no choice'))e.after=()=>advance(e.player,710);}
 // What a light creature at the top offers: the first time down it goes straight there (1698, wgs 710); from the stage the
 // landing sets, or with the chasm open, the menu with both ways (1696 wgs 780, 3308 wgs 900, and four Leagues V recordings).
 function journey(e){const s=stage(e.player);if(open(e.player)||s>=720)e.menu=true;else if(s>=710)e.into=true;else if(s>=700)e.refusal='Speak to Movario about reaching the bottom first.';}
 // Those at the bottom carry players back up at once (ours: no recording shows the trip).
 const atBottom=(p,npc)=>creatures.isCreature(npc)&&npc.getLocation().getZ()===0&&sessions.has(p)&&!descent.active(p);
 function up(p,npc){if(!atBottom(p,npc))return false;p.moveTo(loc(3229,9527,2));return true;}
 // They float over the pit, so both ways of using them reach them from its edge, as at the top (ours).
 function reachCreature(e){if((e.itemId===undefined||e.itemId===LANTERN)&&atBottom(e.player,e.npc)){e.range=REACH;e.ignoreProjectileClip=true;}}
 /**
  * wgs_temple_instance (10827): 1 in the chasm and 2 in the quest's temple, a tick after each move, or with the screen when
  * they came down with a creature; 0 a tick after leaving, and in the temple everyone shares (1696, 1698; 552, 1754, 910259,
  * 910330, 910655 in Leagues V). A player who has finished the quest never gets it (3308). Ours: the ways in that no
  * recording shows (the way back from the temple, a scroll, a login) follow the same rule.
  */
 const TEMPLE_INSTANCE=10827,instance=new WeakMap();
 function instanceOf(p){
  const l=p.getLocation(),x=l.getX(),y=l.getY();if(stage(p)>=900||x<4032||x>4159)return 0;
  if(x<=4095&&y>=4544&&y<=4607||x>=4096&&y>=5056&&y<=5119)return 1; // the chasm and its three elemental rooms
  return !open(p)&&y>=4352&&y<=4543?2:0;
 }
 function sendInstance(p){
  if(p.isRegistered?.()===false||descent.active(p)&&!descent.shown(p))return;
  const value=instanceOf(p);if((instance.get(p)??0)===value)return;instance.set(p,value);p.getPacketSender().sendVarbit(TEMPLE_INSTANCE,value);
 }
 const creatures=require('./Creatures.WhileGuthixSleeps')({api});
 function light(e){if(e.itemId===LANTERN&&up(e.player,e.target))e.handled=true;}
 function attract({player:p,npc}){return up(p,npc);}
 function landed(p){if(!open(p))advance(p,720);}
 landed.back=sendInstance;
 landed.speak=p=>play(p,MOVARIO,prefix+'arriving-at-the-bottom-of-the-chasm');
 const descent=require('./Descent.WhileGuthixSleeps')({api,enter,landed,isFirst:p=>!open(p)&&stage(p)===710,inChasm:p=>sessions.has(p),
  movario:p=>(actors.get(p)||[]).find(n=>n.getId()===MOVARIO)});
 /** A statement (229), one-item (193) or two-item (11) box; `next` runs on continuing, else it ends there. */
 function box(p,items,text,next){
  const chain=new DialogueChainBuilder().add(!items.length?new StatementDialogue(0,text):items.length>1?new DoubleItemStatementDialogue(0,items[0],items[1],text):new ItemStatementDialogue(0,items[0],text));
  chain.add(next?new ActionDialogue(1,{execute:next}):new EndDialogue(1));p.getDialogueManager().startDialogues(chain);
 }
 /** The message lines of one of the page's chasm variants, in transcript order. */
 function words(variant){
  const lines=[],walk=steps=>{for(const s of steps||[]){if(s.type==='message')lines.push(s.text);walk(s.steps);for(const o of s.options||[])walk(o.steps);}};
  walk(loadTranscripts(api)?.[PAGE]?.variants?.[prefix+variant]);return lines;
 }
 /** `then` runs `ticks` later, as live delays it, with their clicks held meanwhile; it lapses if they left the chasm or their tile (ours). */
 function later(p,ticks,then){
  const at=p.getLocation().clone();busy.add(p);
  TaskManager.submit(new CountdownTask(p,ticks,()=>{busy.delete(p);if(p.isRegistered?.()!==false&&sessions.has(p)&&p.getLocation().equals(at))then();}));
 }
 function room(p,n){if(p.getInventory().getFreeSlots()>=n)return true;p.sendMessage('You need a free inventory space.');return false;}
 const bitOf=e=>1<<ELEMENTS.indexOf(e),sound=(p,id,delay=0)=>p.getPacketSender().sendSound(id,1,delay),anim=(p,id)=>p.performAnimation(new Animation(id));
 // 226/01698 lines 110764 (spade) and 110819 (hammer and chisel): an item box of what they find, with the pick-up sound; the
 // transcript finds only what they lack. Ours: holding it all leaves the engine's answer.
 function remains(e){
  const p=e.player,id=visible(e);if(!sessions.has(p)||!REMAINS.includes(id))return false;if(busy.has(p))return true;
  const spade=id===REMAINS[1],found=(spade?[SPADE]:[HAMMER,CHISEL]).filter(item=>item===HAMMER?!hammered(p):!held(p,item));if(!found.length)return false;
  if(!room(p,found.length))return true;
  for(const item of found)p.getInventory().adds(item,1);sound(p,SOUND.take);
  const lines=words(spade?'searching-the-skeletal-remains-spade':'searching-the-skeletal-remains-hammer-and-chisel');
  box(p,found,lines[spade||found.length>1?0:found[0]===HAMMER?1:2]);return true;
 }
 // Rocks over the fire and earth braziers: Search (226/01698 t6922-6932) or a spade used on them (t6949-6958).
 function lever(p,e,rocks){api.sendMultiChatboxPrompt(p,TEXT.lever,'Yes.',()=>shift(p,e,rocks),'No.',()=>{});}
 function shift(p,e,rocks){
  if(!sessions.has(p)||busy.has(p)||!held(p,SPADE)||val(p,ROCKS_ATTRIBUTE)&bitOf(e))return;
  anim(p,ANIM.lever);p.getPacketSender().sendObjectAnimation(rocks,new Animation(ANIM.rocks));sound(p,SOUND.rocks,68);
  later(p,3,()=>{mark(p,ROCKS_ATTRIBUTE,val(p,ROCKS_ATTRIBUTE)|bitOf(e));scenery(p,e);box(p,[e.orb],TEXT.moved(e.name),()=>offer(p,e));});
 }
 /** The hammer and chisel question when they carry both (transcript); without them the box just closes. */
 function offer(p,e){
  if(!hammered(p)||!held(p,CHISEL)){p.getPacketSender().sendInterfaceRemoval();return;}
  api.sendMultiChatboxPrompt(p,TEXT.chisel,'Yes.',()=>release(p,e),'No.',()=>{});
 }
 // 226/01698 t6937-6938 and t6975-6976: the chisel anim (raised for the air and water braziers), then the emptied brazier
 // and the orb's box a tick later.
 function release(p,e){
  const bit=bitOf(e);if(!sessions.has(p)||busy.has(p)||val(p,BRAZIERS_ATTRIBUTE)&bit||e.rocks&&!(val(p,ROCKS_ATTRIBUTE)&bit)||!hammered(p)||!held(p,CHISEL)||!room(p,1))return;
  anim(p,e.rocks?ANIM.chisel:ANIM.chiselHigh);
  later(p,1,()=>{if(!room(p,1))return;mark(p,BRAZIERS_ATTRIBUTE,val(p,BRAZIERS_ATTRIBUTE)|bit);scenery(p,e);p.getInventory().adds(e.orb,1);
   sound(p,SOUND.done);if(!e.rocks)sound(p,SOUND.orb);box(p,[e.orb],TEXT.released(e.name));});
 }
 function search(e){
  const p=e.player;if(!sessions.has(p))return false;if(busy.has(p))return true;
  const id=visible(e),orbs=val(p,ORBS_ATTRIBUTE),blocks=val(p,BLOCKS_ATTRIBUTE);
  // 110871: with a spade, continuing asks to lever the rocks; without one the transcript ends there.
  const rocks=ELEMENTS.find(a=>a.rocks===id);
  if(rocks){box(p,[],words(`searching-the-rocks-${rocks.name}-orb`)[0],held(p,SPADE)?()=>lever(p,rocks,e.object):undefined);return true;}
  // 110964, 111277, 111414: the orb's box, then the hammer and chisel question.
  const brazier=ELEMENTS.find(a=>a.brazier===id);
  if(brazier){if(val(p,BRAZIERS_ATTRIBUTE)&bitOf(brazier))return false;box(p,[brazier.orb],words(`inspecting-the-${brazier.name}-orb-brazier`)[0],()=>offer(p,brazier));return true;}
  const skull=id===SKULL||SKULL_STATES.includes(id),lower=ELEMENTS.find(a=>a.etching&&(a.recess===id||a.etched===id)),recess=skull?WATER:lower;
  if(recess&&orbs&bitOf(recess)&&!(blocks&bitOf(recess))&&!held(p,recess.block)){if(give(p,recess.block))box(p,[recess.block],TEXT.found(recess.name));return true;}
  // The skull's recesses hold the water block, then neither, then the fire block (wgs_skull_door 2, 4, 3; ours for 1, both).
  if(skull){box(p,[],orbs&bitOf(WATER)?words('searching-the-fire-mechanism')[blocks&bitOf(FIRE)?1:0]:words('inspecting-the-water-recess')[0]);return true;}
  if(lower){if(orbs&bitOf(lower))return false;box(p,[],words(`inspecting-the-${lower.name}-recess`)[0]);return true;}
  // 112195: with its block in, an item box of the block; before, the transcript's line.
  const lock=ELEMENTS.find(a=>a.mechanism&&(a.mechanism===id||a.mechanism+1===id));
  if(lock){const placed=blocks&bitOf(lock);box(p,placed?[lock.block]:[],words(`searching-the-${lock.name}-mechanism`)[placed?1:0]);return true;}
  // 113121-113140: the reach, then a tick later the skull opening and the statement.
  if(id===CUBE||id===CUBE_READY){
   if(blocks===ALL_BLOCKS){anim(p,ANIM.cube);later(p,1,()=>{advance(p,760);sync(p);sound(p,SOUND.cube);sound(p,SOUND.skull);box(p,[],words('inspecting-the-stone-cube')[0]);});}
   return true;
  }
  return false;
 }
 function use(e){
  const p=e.player;if(!sessions.has(p))return false;const id=visible(e),item=e.itemId;
  const rocks=ELEMENTS.find(a=>a.rocks===id),brazier=ELEMENTS.find(a=>a.brazier===id),orb=ELEMENTS.find(a=>a.orb===item),block=ELEMENTS.find(a=>a.block===item);
  const skull=id===SKULL||SKULL_STATES.includes(id),lower=ELEMENTS.find(a=>a.etching&&(a.recess===id||a.etched===id)),lock=ELEMENTS.find(a=>a.mechanism===id);
  if(!(rocks&&item===SPADE||brazier&&(hammerIds(api.core).includes(item)||item===CHISEL)||orb&&(skull||lower)||block&&(skull||lock)))return false;
  if(busy.has(p))return true;
  // 111109-111145: a spade used on the rocks asks straight away.
  if(rocks){lever(p,rocks,e.object);return true;}
  // Ours: a hammer or chisel used on a brazier asks the same when they carry both, and otherwise shows the brazier.
  if(brazier){
   if(val(p,BRAZIERS_ATTRIBUTE)&bitOf(brazier))return false;
   if(hammered(p)&&held(p,CHISEL))offer(p,brazier);else box(p,[brazier.orb],words(`inspecting-the-${brazier.name}-orb-brazier`)[0]);return true;
  }
  if(orb){
   // The transcript: on the wrong etching (or a used one) nothing happens, with the orb in the box.
   if(val(p,ORBS_ATTRIBUTE)&bitOf(orb)||(skull?orb!==WATER:lower!==orb||id!==orb.recess)){box(p,[item],words('using-an-orb-on-the-wrong-recess')[0]);return true;}
   // 111579-111595 and 111819-111835: the reach to the etching, and a tick later the block released.
   anim(p,ANIM.reach);sound(p,SOUND.orb,10);
   later(p,1,()=>{
    if(!held(p,item)||val(p,ORBS_ATTRIBUTE)&bitOf(orb))return;
    anim(p,ANIM.place);p.getInventory().deleteNumber(item,1);give(p,orb.block);mark(p,ORBS_ATTRIBUTE,val(p,ORBS_ATTRIBUTE)|bitOf(orb));scenery(p,orb);sync(p);sound(p,SOUND.done);
    box(p,[item,orb.block],skull?TEXT.skullOrb:words(`using-the-${orb.name}-orb-on-the-${orb.name}-recess`)[0]);
   });
   return true;
  }
  // The transcript (its line names the block used; ours, as the Wiki notes only that its box shows it).
  if(skull?block.name!=='fire':lock!==block){box(p,[item],words('inserting-an-elemental-block-into-the-wrong-mechanism')[0].replace('elemental air block',`elemental ${block.name} block`));return true;}
  // 111851-111868 (fire, at the skull) and 112169-112181 (air): the push, and a tick later the block clicks into place;
  // the last of the four adds the rumble (112834; the transcript's fire line when the fire block is last).
  anim(p,skull?ANIM.reach:block.push);
  later(p,1,()=>{
   const bit=bitOf(block);if(!held(p,item)||val(p,BLOCKS_ATTRIBUTE)&bit)return;if(skull)anim(p,ANIM.place);
   p.getInventory().deleteNumber(item,1);const blocks=val(p,BLOCKS_ATTRIBUTE)|bit,last=blocks===ALL_BLOCKS;mark(p,BLOCKS_ATTRIBUTE,blocks);scenery(p,block);sync(p);
   sound(p,SOUND.done);if(last)sound(p,SOUND.rumble,10);
   box(p,[item],skull?(last?words('inserting-the-fire-block-into-the-fire-mechanism')[0]:TEXT.fireBlock):words(`inserting-the-${block.name}-block-into-the-${block.name}-mechanism`)[0]+(last?TEXT.rumble:''));
  });
  return true;
 }
 function useItem(e){if(use(e))e.handled=true;}
 function route(e){
  if(!sessions.has(e.player))return;const id=e.definition?.id??e.objectId;
  // The sockets sit inside the skull models; interact from their exposed northern lip.
  const tiles={53615:[4062,4556],53616:[4056,4559],53617:[4068,4559],53609:[4062,4556],53610:[4056,4559],53611:[4068,4559]};
  if(tiles[id])e.destination={x:tiles[id][0],y:tiles[id][1],z:0};
 }
 function climb(e){
  const p=e.player,id=visible(e);if(!sessions.has(p))return false;const l=e.object.getLocation();
  if(WALLS.includes(id)){p.moveTo(loc(id===WALLS[0]?4061:4060,id===WALLS[0]?4554:4552,l.getZ()+1));return true;}
  if(id===WALL_DOWN){p.moveTo(loc(l.getX(),l.getZ()===2?4552:4555,l.getZ()-1));return true;}
  const index=CAVITIES.indexOf(id);if(index>=0){
   if(p.getEquipment().get(Equipment.WEAPON_SLOT)?.getId()>0||p.getEquipment().get(Equipment.SHIELD_SLOT)?.getId()>0){box(p,[],words('crawling-into-a-cavity')[0]);return true;}
   const route=val(p,ROUTE_ATTRIBUTE)-1,element=ELEMENTS[(route>>(index*2))&3];p.moveTo(loc(...element.room));return true;
  }
  const hole=HOLES.indexOf(id);if(hole>=0){const element=ELEMENTS.findIndex(a=>a.hole===id),route=val(p,ROUTE_ATTRIBUTE)-1;const cavity=[0,1,2].find(i=>((route>>(i*2))&3)===element);p.moveTo(loc([4069,4063,4057][cavity],cavity===1?4555:4558));return true;}
  if(id===OPENING&&(open(p)||stage(p)>=760)){api.emitCustomEvent('wgs:enter-temple',{player:p});return true;}return false;
 }
 function login(e){const l=e.player.getLocation();
  if(l.getZ()===3&&l.getX()===4095&&l.getY()===4607){e.player.moveTo(loc(3229,9527,2));mapChange(e);return;} // the server stopped on the way down
  if(open(e.player)&&l.getX()>=4032&&l.getX()<=4095&&l.getY()>=4544&&l.getY()<=4607){enter(e.player,l.clone());mapChange(e);return;}if((l.getX()>=4032&&l.getX()<=4095&&l.getY()>=4544&&l.getY()<=4607)||(l.getX()>=4096&&l.getX()<=4159&&l.getY()>=5056&&l.getY()<=5119))e.player.moveTo(loc(3229,9527,2));mapChange(e);}
 function logout({player}){instance.delete(player);descent.logout(player);clear(player);}
 api.onNpcInteraction('Movario',{'Talk-to':talk});
 api.onNpcInteraction('Darve',{'Talk-to':talk});
 api.onNpcInteraction('Light creature',{Attract:attract});
 api.onItemOnNpc(light,{noted:false});
 api.onItemOnObject(useItem,{noted:false});
 api.onObjectRoute(route);
 api.onObjectInteraction('Skeletal remains',{Search:remains});
 api.onObjectInteraction('Rocks',{Search:search});
 for(const name of ['Brazier','Recess','Recessed block','Recessed blocks','Recesses','Mechanism','Stone cube'])api.onObjectInteraction(name,{Search:search,Inspect:search});
 api.onObjectInteraction('Wall',{'Climb-up':climb,'Jump-down':climb});
 api.onObjectInteraction('Cavity',{Enter:climb});
 api.onObjectInteraction('Hole',{Exit:climb});
 api.onObjectInteraction('Opening',{'Climb-through':climb});
 // The Guthixian temple teleport's arrival (plugins/bosses/tormenteddemons/Scroll.TormentedDemons.js).
 api.onCustomEvent('wgs:enter-chasm',({player:p,tile})=>{if(open(p))enter(p,tile);});
 api.onCustomEvent('wgs:return-chasm',({player:p})=>{if(open(p)||stage(p)>=760){enter(p);p.moveTo(loc(4063,4553,2));}});
 api.onCustomEvent('npc-dialogue:line',line);
 api.onNpcRoute(reachCreature);
 api.onCustomEvent('tears-of-guthix:journey',journey);
 api.onPlayerMapSquareChange(mapChange);
 api.onPlayerLogin(login);
 api.onPlayerLogout(logout);
 return {ELEMENTS,sync,enter,use,climb,search,remains,line,route,sessions};
};
