/**
 * While Guthix Sleeps: what the client is told about the quest. The saved stages are TSPS's own; live's (wgs, varbit 9653) and
 * the small flags beside it are worked out here from those stages and the saved attributes.
 * Live's values and when each is sent: rsprox 226/01698 (start to 780) and 226/01696 (780 to the end).
 */
module.exports=function registerProgress({api,quest,stage,held,val,ATTRIBUTES}){
 const {Bank}=api.core;
 const A=name=>'while-guthix-sleeps:'+name;
 const BAIT=A('broav-bait'),DOOR=A('door-passed'),RUNE_CHEST=A('rune-chest'),IDRIA_TOLD=A('idria-heroes'),FARM_CHAT=A('farm-chat');
 const TILE=A('tile-inspected'),TABLES=A('tables-searched'),BRAZIERS=A('braziers-emptied');
 ATTRIBUTES.push(BAIT,DOOR,RUNE_CHEST,IDRIA_TOLD,FARM_CHAT,TILE,TABLES,BRAZIERS);
 const CELL_KEY=29534,STRANGE_ORB=29535,TRAINED_BROAV=29519,ELITE=[29560,29562,29564],SQUALL=[29566,29568,29570];
 const LATER={320:440,340:450,560:570,650:670,700:690,720:740,800:780,805:800,820:840,850:880,880:890};
 const RECRUITS=[10785,10787,10786,10791,10788,10789,10790]; // Turael, Mazchna, Duradel, Cyrisus, Ghommal, Harrallak, Sloane
 const owns=(p,id)=>Bank.owns(p,id),wears=(p,ids)=>ids.every(id=>p.getEquipment().contains(id));

 /** Live's stage for a saved one. */
 function native(s,p){
  if(!p||s>=900)return s>=900?900:s;
  // The inner base (500) and the cell key (510) are flags beside stage 490 here.
  if(s>=490&&s<500)return owns(p,CELL_KEY)?510:val(p,A('inner-base'))?500:490;
  if(s>=490||LATER[s])return LATER[s]??s;
  if(s>=400)return val(p,A('catacomb-open'))?480:val(p,TILE)?470:465;
  if(s>=310)return val(p,A('spy-sketched'))?420:44;
  if(s>=300)return val(p,A('herb-picked'))?42:41;
  if(s>=280)return val(p,IDRIA_TOLD)||val(p,A('recruits'))?40:39;
  if(s>=270)return 38;
  if(s>=250)return 35+Math.min(2,val(p,A('seed-on-counter')));
  if(s>=200)return {200:23,210:25,220:26,230:30,240:31}[s]??23;
  if(s>=100){
   const bed=val(p,A('bed-chest')),wires=val(p,A('wires'));
   if(bed)return bed>=5?21:bed===4?20:bed>=2?19:18;
   return val(p,A('bookcase-open'))?16:val(p,A('stairs-safe'))?15:wires>=6?14:wires||val(p,DOOR)>=2?13:val(p,DOOR)?12:val(p,A('door-rune'))?11:10;
  }
  if(s>=40){
   const trail=val(p,A('broav-trail'));
   return trail>=2?9:trail?8:val(p,A('broav-trained'))||held(p,TRAINED_BROAV)?6:val(p,BAIT)?5:4;
  }
  return s>=30?3:s>=1?2:0;
 }

 /** The flags beside the stage, as [varbit, value]. Who is on show (10773, 10775, 10778, 10800) is left out: TSPS spawns them itself. */
 function flags(p){
  const s=stage(p),on=(key,bit)=>(bit===undefined?val(p,A(key)):val(p,A(key))&bit)?1:0;
  const shirt=val(p,A('shirt-paid')),wires=val(p,A('wires')),inBase=s>=100&&s<200;
  const leverPath=p.getAttribute(A('lever-path')),next=Array.isArray(leverPath)?leverPath[wires]:wires;
  const recruits=val(p,A('recruits')),orbs=val(p,A('elemental-orbs')),blocks=val(p,A('elemental-blocks'));
  const rocks=val(p,A('uncovered-braziers')),emptied=val(p,BRAZIERS)|orbs,searched=val(p,TABLES);
  const catacombs=s>=490;
  return [
   [10756,shirt>=2||s>=100||val(p,A('broav-trail'))?4:shirt?2:0],            // wgs_washerman
   [10961,on('rune-chest')],[10799,on('stairs-safe')],[10798,val(p,A('bed-chest'))>=3?1:0],[10758,on('painting-open')],
   // The lit wire leads to the next bookcase, and goes out once its lever is pulled.
   ...[0,1,2,3,4,5,6].map(i=>[10763+i,inBase&&wires<6&&next===i&&(wires||val(p,DOOR)>=2)?1:0]),
   [10797,wires>=6?1:0],
   [10856,wires||val(p,DOOR)?[0,1,2,5,3,4][val(p,A('door-rune'))]:0],
   [10841,on('draynor-teleport')],[10842,on('sarim-teleport')],[10853,on('free-seed')],[10847,on('farm-chat')],
   ...RECRUITS.map((id,i)=>[id,recruits&(1<<i)?1:0]),
   [10857,on('catacomb-shortcut')],[10850,on('silif-fed')],[10851,on('silif-restored')],
   // A thing taken from the inner base shows as taken while the player still has it, so a lost one can be searched for again.
   [10806,catacombs&&(on('silif-armour')||ELITE.every(id=>owns(p,id)))?1:0],
   [10779,catacombs&&SQUALL.every(id=>owns(p,id))?1:0],
   [10855,catacombs&&owns(p,STRANGE_ORB)?1:0],
   [10804,catacombs&&(s>=520||owns(p,CELL_KEY))?1:0],
   [10805,searched&1?1:0],[10854,searched&(s>=630?4:2)?1:0],                   // the runes are back for the trip to Lucien
   [10802,catacombs&&(wears(p,ELITE)||wears(p,SQUALL))?1:0],
   [10811,emptied&4?2:rocks&4?1:0],[10812,emptied&2?2:rocks&2?1:0],[10813,emptied&1?1:0],[10814,emptied&8?1:0],
   ...[[10816,10821],[10818,10823],[10819,10824],[10817,10822]].flatMap(([orb,key],i)=>[[orb,orbs&(1<<i)?1:0],[key,blocks&(1<<i)?1:0]]),
  ];
 }

 const sent=new WeakMap();
 /** Tells the client what has changed since it was last told. */
 function sync(p){
  let last=sent.get(p);
  if(!last){if(!stage(p))return;sent.set(p,last=new Map());}
  for(const [id,value]of [[quest.varbitId,native(stage(p),p)],...flags(p)]){
   if((last.get(id)??(id===quest.varbitId?-1:0))===value)continue;
   last.set(id,value);p.getPacketSender().sendVarbit(id,value);
  }
 }
 function mark(p,key,value){p.setAttribute(key,value);sync(p);}

 function line(e){
  if(e.text?.startsWith('I have heard that the elusive Moon Clan')&&stage(e.player)===280)mark(e.player,IDRIA_TOLD,1);
  if(e.text==='I have it right here. What now?'&&stage(e.player)===270)mark(e.player,FARM_CHAT,1);
 }
 api.onPlayerLogin(({player})=>{sent.delete(player);sync(player);});
 api.onPlayerMapSquareChange(({player})=>sync(player));
 api.onCustomEvent('quest:stage-changed',({player,key})=>{if(key==='while_guthix_sleeps')sync(player);});
 api.onCustomEvent('equipment:changed',({player})=>{if(stage(player)>=490&&stage(player)<900)sync(player);});
 api.onCustomEvent('npc-dialogue:line',line);
 return {native,sync,mark,BAIT,DOOR,RUNE_CHEST,TILE,TABLES,BRAZIERS};
};