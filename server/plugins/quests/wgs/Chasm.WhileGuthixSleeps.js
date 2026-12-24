/** Wiki chasm route; puzzle symbols and scenery come from the live cache. */
module.exports=function registerChasm({api,stage,open,advance,held,give,val,play,replace,ATTRIBUTES,mark=(p,k,v)=>p.setAttribute(k,v)}){
 const {PrivateArea,Boundary,Location,Equipment,TaskManager,CountdownTask}=api.core;
 const ORBS_ATTRIBUTE='while-guthix-sleeps:elemental-orbs',BLOCKS_ATTRIBUTE='while-guthix-sleeps:elemental-blocks';
 const ROUTE_ATTRIBUTE='while-guthix-sleeps:cavity-route',ROCKS_ATTRIBUTE='while-guthix-sleeps:uncovered-braziers';
 const BRAZIERS_ATTRIBUTE='while-guthix-sleeps:braziers-emptied';
 ATTRIBUTES.push(ORBS_ATTRIBUTE,BLOCKS_ATTRIBUTE,ROUTE_ATTRIBUTE,ROCKS_ATTRIBUTE);
 const MOVARIO=13567,DARVE=13570,LIGHT=5435,LANTERN=4702,REACH=8,ROBES=[29566,29568,29570];
 const SPADE=952,HAMMER=2347,CHISEL=1755,REMAINS=[53809,53810];
 const WALLS=[53623,53624],WALL_DOWN=53676,CAVITIES=[53631,53632,53633],HOLES=[53830,53831,53832];
 const CUBE=54084,CUBE_READY=53693,OPENING=53622,SKULL=54082;
 const ELEMENTS=[
  {name:'air',orb:573,block:29552,recess:53617,brazier:53819,mechanism:53629,room:[4109,5112],hole:53832},
  {name:'earth',orb:575,block:29553,recess:53616,rocks:53731,brazier:53732,mechanism:53625,room:[4143,5102],hole:53831},
  {name:'fire',orb:569,block:29554,recess:53615,rocks:53727,brazier:53728},
  {name:'water',orb:571,block:29555,recess:53618,brazier:53820,mechanism:53627,room:[4126,5080],hole:53830},
 ];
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
  // These quest locs are created by OSRS scripts and have no static map placement.
  if(!area.scenery){
   for(const[id,x,y,z,type=10,face=0]of [[53809,4067,4600,0,22,2],[53810,4070,4605,0,22,3],[53727,4072,4604,0,10,3],[53731,4056,4602,0,10,3],[53819,4053,4589,0,10,3],[53820,4073,4588,0,10,3],[53615,4062,4554,0],[53616,4056,4557,0],[53617,4068,4557,0],[CUBE,4063,4552,2],[53625,4147,5094,0],[53627,4137,5071,0],[53629,4113,5098,0],[53830,4126,5081,0],[53831,4143,5103,0],[53832,4109,5113,0]])replace(p,id,[x,y,z],type,face);
   area.scenery=true;
  }
  // After the quest Movario and Darve are gone; the light creatures still carry players back up.
  if(!area.cast.length){
   for(const[id,x,y]of open(p)?[]:[[MOVARIO,4062,4599],[DARVE,4061,4599]]){
    const n=api.spawnNpc({id,x,y,z:0,wanderRadius:0,owner:p,ownerOnly:true});area.enter(n);area.cast.push(n);
   }
   creatures.spawn(p,area);
  }
  for(const [i,e]of ELEMENTS.entries())if(e.rocks&&(val(p,ROCKS_ATTRIBUTE)&(1<<i))){
   const tile=e.name==='fire'?[4072,4604,0]:[4056,4602,0];replace(p,e.brazier,tile,10,3);
  }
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
 function remains(e){const id=visible(e);if(!sessions.has(e.player)||!REMAINS.includes(id))return false;for(const item of id===REMAINS[1]?[SPADE]:[HAMMER,CHISEL])give(e.player,item);return true;}
 function search(e){
  if(!sessions.has(e.player))return false;const id=visible(e),element=ELEMENTS.find(a=>a.recess===id||(id===SKULL||[53619,53620,53621].includes(id))&&a.name==='water');
  if(element){e.player.sendMessage('The recess bears the symbol of '+element.name+'.');const i=ELEMENTS.indexOf(element);if((val(e.player,ORBS_ATTRIBUTE)&(1<<i))&&!(val(e.player,BLOCKS_ATTRIBUTE)&(1<<i)))give(e.player,element.block);return true;}
  const mech=ELEMENTS.find(a=>a.mechanism===id||a.mechanism+1===id);if(mech){e.player.sendMessage('The mechanism bears the symbol of '+mech.name+'.');return true;}
  const brazier=ELEMENTS.find(a=>a.brazier===id);if(brazier){e.player.sendMessage('An '+brazier.name+' orb is set in the brazier. A hammer and chisel could extract it.');return true;}
  if(id===CUBE||id===CUBE_READY){if(val(e.player,BLOCKS_ATTRIBUTE)===15){advance(e.player,760);sync(e.player);play(e.player,MOVARIO,prefix+'inspecting-the-stone-cube');}return true;}return false;
 }
 function use(e){
  const p=e.player;if(!sessions.has(p))return false;const id=visible(e),item=e.itemId;
  const rock=ELEMENTS.find(a=>a.rocks===id);
  if(rock&&item===SPADE){const i=ELEMENTS.indexOf(rock);mark(p,ROCKS_ATTRIBUTE,val(p,ROCKS_ATTRIBUTE)|(1<<i));const l=e.object.getLocation();replace(p,rock.brazier,[l.getX(),l.getY(),l.getZ()],10,3);p.sendMessage('You uncover a brazier.');return true;}
  const brazier=ELEMENTS.find(a=>a.brazier===id);
  if(brazier&&item===CHISEL){if(!held(p,HAMMER)){p.sendMessage('You need a hammer as well as a chisel.');return true;}if(give(p,brazier.orb))mark(p,BRAZIERS_ATTRIBUTE,val(p,BRAZIERS_ATTRIBUTE)|(1<<ELEMENTS.indexOf(brazier)));return true;}
  const element=ELEMENTS.find(a=>a.orb===item);
  if(element&&[...ELEMENTS.map(a=>a.recess),SKULL,53619,53620,53621].includes(id)){
   const correct=id===element.recess||element.name==='water'&&[SKULL,53619,53620,53621].includes(id);
   if(!correct){p.sendMessage('This orb does not match the symbol on the recess.');return true;}
   p.getInventory().deleteNumber(item,1);give(p,element.block);mark(p,ORBS_ATTRIBUTE,val(p,ORBS_ATTRIBUTE)|(1<<ELEMENTS.indexOf(element)));sync(p);return true;
  }
  const block=ELEMENTS.find(a=>a.block===item);if(!block)return false;
  const top=[SKULL,53618,53619,53620,53621].includes(id)&&e.object.getLocation().getZ()===2;
  if(top&&block.name==='fire'||id===block.mechanism){p.getInventory().deleteNumber(item,1);mark(p,BLOCKS_ATTRIBUTE,val(p,BLOCKS_ATTRIBUTE)|(1<<ELEMENTS.indexOf(block)));sync(p);p.sendMessage('The elemental block slots into place.');return true;}
  if(top||ELEMENTS.some(a=>a.mechanism===id)){p.sendMessage('The block does not match this mechanism.');return true;}return false;
 }
 function useItem(e){if(use(e))e.handled=true;}
 function route(e){
  if(!sessions.has(e.player))return;const id=e.definition?.id??e.objectId;
  // The sockets sit inside the skull models; interact from their exposed northern lip.
  const tiles={53615:[4062,4556],53616:[4056,4559],53617:[4068,4559]};
  if(tiles[id])e.destination={x:tiles[id][0],y:tiles[id][1],z:0};
 }
 function climb(e){
  const p=e.player,id=visible(e);if(!sessions.has(p))return false;const l=e.object.getLocation();
  if(WALLS.includes(id)){p.moveTo(loc(id===WALLS[0]?4061:4060,id===WALLS[0]?4554:4552,l.getZ()+1));return true;}
  if(id===WALL_DOWN){p.moveTo(loc(l.getX(),l.getZ()===2?4552:4555,l.getZ()-1));return true;}
  const index=CAVITIES.indexOf(id);if(index>=0){
   if(p.getEquipment().get(Equipment.WEAPON_SLOT)?.getId()>0||p.getEquipment().get(Equipment.SHIELD_SLOT)?.getId()>0){p.sendMessage('Unequip your weapon and shield before crawling into the cavity.');return true;}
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
 for(const name of ['Brazier','Recessed block','Recessed blocks','Recesses','Mechanism','Stone cube'])api.onObjectInteraction(name,{Search:search,Inspect:search});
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
 return {ELEMENTS,sync,enter,use,climb,search,line,route,sessions};
};
