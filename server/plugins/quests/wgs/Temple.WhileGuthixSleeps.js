/**
 * Wiki's thirteen potion recipes, eight random statues, and their dolmens. Boxes, lines, animations and sounds follow
 * rsprox 226/01698 (lines cited as Lnnnnnn); each statue's "depict" word is the Wiki's statue examine.
 * Every dolmen placement gets the recorded four-tick shot of the stone circle, and the eighth the door cutscene
 * (rsprox 1698 t8376-8438): the mesbox held over it, the descending-door sounds, a fade, and the move south
 * through the opened door.
 * Gaps (Ours): the statues' bowl varbits and loc animation, the dolmen pillars and
 * camera at the table, and the spirits' cast and delayed thanks (L114535-114633) are not played.
 */
const { createQuestScenes } = require('../QuestScenes');
module.exports=function registerTemple({api,stage,open,advance,held,give,val,replace,ATTRIBUTES}){
 const {PrivateArea,Boundary,Location,Item,CacheDefinitions,ItemIdentifiers:I,ItemOnGroundManager,MapObjects,ObjectManager,Skill,Animation,Graphic,ChatType,TaskManager,CountdownTask,DialogueChainBuilder,ActionDialogue,EndDialogue,StatementDialogue,ItemStatementDialogue,DoubleItemStatementDialogue}=api.core;
 const Scenes=createQuestScenes(api);
 const senderOf=p=>{try{return p.getPacketSender()}catch{return null}};
 function camShot(p,move,look){const s=senderOf(p);s?.sendCameraMoveTo?.(move[0],move[1],move[2],Scenes.CAMERA_RATES);s?.sendCameraLookAt?.(look[0],look[1],look[2],Scenes.CAMERA_RATES);}
 function camReset(p){senderOf(p)?.sendCameraReset?.();}
 function sound(p,id,delay=0){senderOf(p)?.sendSoundEffect?.(id,1,delay,255);}
 function later(p,ticks,fn){if(api.core.TaskManager?.submit&&api.core.CountdownTask)Scenes.later(p,ticks,fn);else fn();}
 // rsprox 1698 t8376-8438: every dolmen placement gets the same four-tick shot of the stone
 // circle; the eighth adds the mesbox, descending-door sounds, a fade, and the move south
 // through the opened door (to 4076,4423 at t8431, stage 780 there).
 function dolmenShot(p,final){
  p.performAnimation?.(new Animation(832));
  camShot(p,[4076,4444,720],[4076,4435,320]);sound(p,9047);
  const live=()=>sessions.has(p)&&p.isRegistered?.()!==false;
  if(!final){later(p,4,()=>{if(live()){camReset(p);senderOf(p)?.sendVarbit?.(6719,0);}});return;}
  box(p,[],FINAL_DOLMEN);
  later(p,3,()=>{if(!live())return;sound(p,8986,52);sound(p,9025,62);Scenes.fade(p,true);senderOf(p)?.sendVarbit?.(6719,2);});
  later(p,6,()=>{if(!live()||state(p).placed!==255)return;openDoor(p);p.moveTo(loc(4076,4423));camReset(p);});
  later(p,8,()=>{if(!live())return;Scenes.fade(p,false);senderOf(p)?.sendVarbit?.(6719,0);});
 }
 const PUZZLE_ATTRIBUTE='while-guthix-sleeps:temple-puzzle',POUCHES_ATTRIBUTE='while-guthix-sleeps:temple-pouches';
 ATTRIBUTES.push(PUZZLE_ATTRIBUTE,POUCHES_ATTRIBUTE);
 const SKELETON=54088,SKELETONS=[53813,53814],TABLE=54083,TABLES=[53666,53667,53668,53669,53670,53671,53672,53673,53674];
  const RUBBLE=53639,DOOR=53694,DRUIDS=[13575,13576],SICKLE=I.SILVER_SICKLE_B_,POUCH=I.DRUID_POUCH_2,EMPTY_POUCH=I.DRUID_POUCH,FLOWER=29556;
  // The skeleton hands over one druid pouch holding six charges; the stack of the
  // stackable pouch item is the charge count, and a spent pouch becomes the empty
  // pouch, which the vine flowers refill (Nature Spirit's pouch fill).
  const POUCH_CHARGES=6;
 const DEAD_VINE=53723,FLOWERING_VINE=53724;
 const ENERGY_BRAZIER=53736;
 // Placing an ingredient: graphic, animation and delayed sound (L115145-115161); taking a dolmen 9 ticks later under a
 // held box (L115222-115348), and placing one on the table (L129689); the item-gain sound (L113612, L115341).
 const PLACE_GRAPHIC=2845,PLACE_ANIMATION=11309,PLACE_SOUND=2444,PLACE_SOUND_DELAY=4,TAKE_ANIMATION=832,ITEM_SOUND=2582,DOLMEN_HOLD_TICKS=9;
 const DOUBLE_BOX_CONTINUE=(11<<16)|4; // objectbox_double's continue line (yarn dump:widget 11)
 const PICK_ANIMATION=827,PICK_SOUND=2581,BLOOM_ANIMATION=1100,BLOOM_GRAPHIC=264,BLOOM_SOUND=1493,BLOOM_SOUND_LOOPS=35;
 const POUCH_EMPTY_MESSAGE='You have nothing left in your druid pouch!';
 const FINAL_DOLMEN='As the final dolmen rises into place, the giant door behind the stone circle slowly descends into the ground, opening the path to what lies beyond...';
 // [depict word (Wiki statue examine "This statue appears to depict <word>."), statue loc, dolmen, ingredient sets]
 const RECIPES=[
  ['agility',53640,29539,[[I.TOADFLAX,I.TOADS_LEGS]]],
  ['balance',53642,29551,[[I.HARRALANDER,I.RED_SPIDERS_EGGS,I.GARLIC,I.SILVER_DUST]]],
  ['energy',53644,29540,[[I.HARRALANDER,I.CHOCOLATE_DUST],[I.AVANTOE,I.MORT_MYRE_FUNGUS]]],
  ['restoration',53646,29541,[[I.HARRALANDER,I.RED_SPIDERS_EGGS],[I.SNAPDRAGON,I.RED_SPIDERS_EGGS]]],
  ['attacking',53648,29542,[[I.GUAM_LEAF,I.EYE_OF_NEWT],[I.IRIT_LEAF,I.EYE_OF_NEWT]]],
  ['strength',53650,29543,[[I.TARROMIN,I.LIMPWURT_ROOT],[I.KWUARM,I.LIMPWURT_ROOT]]],
  ['defence',53652,29544,[[I.RANARR_WEED,I.WHITE_BERRIES],[I.CADANTINE,I.WHITE_BERRIES]]],
  ['combat',53654,29545,[[I.HARRALANDER,I.GOAT_HORN_DUST]]],
  ['ranging',53656,29546,[[I.DWARF_WEED,I.WINE_OF_ZAMORAK]]],
  ['prayer',53658,29547,[[I.RANARR_WEED,I.SNAPE_GRASS]]],
  ['hunting',53660,29548,[[I.AVANTOE,I.KEBBIT_TEETH_DUST]]],
  ['fishing',53662,29549,[[I.AVANTOE,I.SNAPE_GRASS]]],
  ['magic',53664,29550,[[I.LANTADYME,I.POTATO_CACTUS]]],
 ];
 const SITES=[
  [4041,4454,0,10868,4045,4450],[4037,4419,3,10869,4039,4420],
  [4040,4375,2,10913,4040,4387],[4091,4374,1,10924,4089,4372],
  [4101,4468,3,10925,4103,4468],[4141,4469,0,10926,4140,4467],
  [4153,4450,1,10927,4150,4451],[4151,4421,2,10928,4153,4424],
 ];
 const sessions=new WeakMap(),spirits=new WeakMap();
 const loc=(x,y,z=0)=>new Location(x,y,z),visible=e=>e.definition?.id??api.core.ObjectDefinition.forPlayer(e.objectId,e.player)?.id??e.objectId;
 function state(p){
  let s=p.getAttribute(PUZZLE_ATTRIBUTE);if(!s){const choices=RECIPES.map((_,i)=>i);for(let i=12;i>0;i--){const j=Math.floor(Math.random()*(i+1));[choices[i],choices[j]]=[choices[j],choices[i]];}s={types:choices.slice(0,8),ingredients:Array.from({length:8},()=>[]),finished:0,placed:0,revealed:0};p.setAttribute(PUZZLE_ATTRIBUTE,s);}return s;
 }
 function store(p,s){p.setAttribute(PUZZLE_ATTRIBUTE,s);}
 function sync(p) {
  const puzzle = state(p);
  p.getPacketSender()
   .sendVarbit(10828, count(puzzle.placed))
   .sendVarbit(10815, puzzle.placed === 255 || open(p) ? 0 : 1)
   .sendVarbit(10810, val(p, POUCHES_ATTRIBUTE) ? 1 : 0);
 }
 function count(mask){let n=0;while(mask){n+=mask&1;mask>>>=1;}return n;}
 function drop(p,id,position){ItemOnGroundManager.registerLocation(p,new Item(id,1),position);}
 /** A message box (229), one-item box (193) or two-item box (11), as the capture shows them; it closes on its continue. */
 function box(p,items,text){const first=new DialogueChainBuilder().add(items.length>1?new DoubleItemStatementDialogue(0,items[0],items[1],text):items.length?new ItemStatementDialogue(0,items[0],text):new StatementDialogue(0,text));p.getDialogueManager().startDialogues(first.add(new EndDialogue(1)));}
 /** An item as the boxes name it: the item's name with only its first letter lowered ("wine of Zamorak", L117026). */
 function named(id){const name=api.core.ItemDefinition.forId(id).getName();return name.charAt(0).toLowerCase()+name.slice(1);}
 function scenery(p,id,x,y,type=10,face=0){
  replace(p,id,[x,y,0],type,face);
 }
 class TempleArea extends PrivateArea{
  constructor(p){super([new Boundary(4032,4159,4352,4543,0)]);this.player=p;this.cast=[];}
  canAttack(a,b){return DRUIDS.includes(b.getId?.())?false:null;}
  process(m){if(m===this.player&&stage(m)>=800&&stage(m)<900&&m.getLocation().getX()>4100&&m.getLocation().getY()<4410)api.emitCustomEvent('wgs:approach-stone',{player:m});}
  postLeave(m,logout){if(m===this.player){camReset(m);try{Scenes.closeFade(m)}catch{}senderOf(m)?.sendVarbit?.(6719,0);for(const n of this.cast)api.removeNpc(n);sessions.delete(m);if(logout)m.moveTo(loc(3229,9527,2));}super.postLeave(m,logout);}
 }
 function refreshStatue(p,i){const s=state(p),[x,y,face]=SITES[i],recipe=RECIPES[s.types[i]];scenery(p,recipe[1]+((s.finished>>i)&1),x,y,10,face);}
 function enter({player:p}){
  if(!open(p)&&stage(p)<760)return;if(open(p)){const previous=p.getArea();if(previous)previous.leave(p,false);p.moveTo(loc(4061,4466));p.getPacketSender().sendVarbit(10815,0);return;}let a=sessions.get(p);if(!a){a=new TempleArea(p);sessions.set(p,a);a.enter(p);p.moveTo(loc(4061,4466));
   for(let i=0;i<8;i++){refreshStatue(p,i);if(state(p).revealed&(1<<i))continue;const n=api.spawnNpc({id:DRUIDS[i%2],x:SITES[i][4],y:SITES[i][5],z:0,wanderRadius:0,owner:p,ownerOnly:true});a.enter(n);a.cast.push(n);spirits.set(n,i);}
   scenery(p,SKELETON,4078,4441);scenery(p,TABLE,4075,4436);scenery(p,ENERGY_BRAZIER,4075,4445,22,1);
   if(state(p).placed!==255)scenery(p,DOOR,4072,4420,10,2);
  }sync(p);if(state(p).placed===255)openDoor(p);
 }
 function exit(e){if(visible(e)!==53637||!open(e.player)&&stage(e.player)<760)return false;api.emitCustomEvent('wgs:return-chasm',{player:e.player});return true;}
 function skeleton(e) {
  const p = e.player;
  if (!sessions.has(p) || ![SKELETON, ...SKELETONS].includes(visible(e))) return false;
  // The remains hold the silver sickle (b) and a druid pouch with six charges: the varbit, then the two-item box
  // (sickle, pouch) with the item sound (L113590-113619). A player who carries no pouch is handed a fresh one.
  // Ours: one still holding the sickle or a pouch finds only the other, in a one-item box with the same wording; a bag
  // too full takes nothing and keeps the search open, its box adding the quest's "However, you don't have enough room
  // to take them/it." (drawers L57852, desk L74032); one holding both finds nothing new and sees no box.
  const items = [];
  if (!held(p, SICKLE)) items.push(SICKLE);
  if (!held(p, POUCH) && !held(p, EMPTY_POUCH)) items.push(POUCH);
  if (items.length) {
   const found = `You search the skeleton and find ${items.map(id => id === SICKLE ? 'a blessed silver sickle' : 'a druid pouch').join(' and ')}.`;
   if (items.length > p.getInventory().getFreeSlots()) {
    box(p, items, `${found} However, you don't have enough room to take ${items.length > 1 ? 'them' : 'it'}.`);
    return true;
   }
   for (const id of items) p.getInventory().adds(id, id === POUCH ? POUCH_CHARGES : 1);
   p.getPacketSender().sendSound(ITEM_SOUND, 1, 0);
   box(p, items, found);
  }
  p.setAttribute(POUCHES_ATTRIBUTE, 1);
  sync(p);
  return true;
 }
 function find(e){const s=state(e.player),l=e.object.getLocation(),id=visible(e);return SITES.findIndex(([x,y],i)=>x===l.getX()&&y===l.getY()&&[RECIPES[s.types[i]][1],RECIPES[s.types[i]][1]+1].includes(id));}
 function inspect(e){
  const p=e.player;if(!sessions.has(p))return false;const id=visible(e);
  // Ours: the table's Inspect is in no capture or Wiki text; this count line is ours.
  if(id===TABLE||TABLES.includes(id)){p.sendMessage('The table holds '+count(state(p).placed)+' of the eight dolmens.');return true;}
  // Wiki (Brazier): a dose of stamina potion. The capture's one Inspect (L113329) was cut short by the skeleton search,
  // so no line is known and none is sent (Ours).
  if(id===ENERGY_BRAZIER){api.emitCustomEvent('potions:apply-stamina',{player:p});return true;}
  const i=find(e);if(i<0)return false;const s=state(p),r=RECIPES[s.types[i]],done=s.finished&(1<<i);
  // L121410-121448: "This statue appears to depict balance. An empty bowl sits upon the statue." in a message box. The bowl
  // line for a bowl holding something, or a finished statue, is in no capture: those show the depict line alone (Ours).
  box(p,[],'This statue appears to depict '+r[0]+'.'+(done||s.ingredients[i].some(Boolean)?'':' An empty bowl sits upon the statue.'));
  if(done&&!(s.placed&(1<<i)))give(p,r[2]);return true;
 }
 function ingredients(e) {
  const p = e.player;
  const siteIndex = spirits.get(e.target);
  if (siteIndex === undefined || e.target.getOwner() !== p) return;
  if (e.itemId !== POUCH) {
   if (e.itemId === EMPTY_POUCH) {
    e.handled = true;
    p.sendMessage(POUCH_EMPTY_MESSAGE);
   }
   return;
  }
  e.handled = true;
  const puzzle = state(p);
  if (puzzle.revealed & (1 << siteIndex)) {
   // Wiki (Druid spirit): only the "fades away" whisper; nothing is dropped and no charge is spent (Ours: the cut).
   p.sendMessage('You hear a whisper of thanks as the spirit of the druid fades away.');
   return;
  }
  if (!held(p, POUCH)) return;
  p.getInventory().deleteNumber(POUCH, 1);
  // Spending the last charge empties the pouch, and its line comes with it (L121847-121875).
  if (!held(p, POUCH)) {p.getInventory().adds(EMPTY_POUCH, 1);p.sendMessage(POUCH_EMPTY_MESSAGE);}
  puzzle.revealed |= 1 << siteIndex;
  store(p, puzzle);
  for (const id of RECIPES[puzzle.types[siteIndex]][3][0]) {
   drop(p, id, e.target.getLocation());
  }
  // L114588, and every later spirit: the ingredients fall at the spirit. Ours: the cast and 3-tick delay (L114535-114633) are not played.
  p.sendMessage('The spirit of the druid grants you some items with a whisper of thanks.');
  api.removeNpc(e.target);
 }
 function openDoor(p){
  const a=sessions.get(p);if(!a||a.open)return;a.open=true;
  const o=ObjectManager.objectsAt(loc(4072,4420)).find(o=>o.getPrivateArea()===a&&o.getId()===DOOR);if(o)ObjectManager.deregister(o,true);
  p.getPacketSender().sendVarbit(10815,0);advance(p,800);
 }
 /** Finishing a statue: the held two-item box first (ingredient, dolmen), then after 9 ticks the dolmen, the statue's change
  * and the item sound (L115203-115348). A player gone by then is handed the dolmen from Inspect instead. */
 function completeStatue(e,i,r){
  const p=e.player,s=state(p),manager=p.getDialogueManager(),text=`You place the ${named(e.itemId)} in the bowl on the statue. A dolmen appears on the statue in response, which you take.`;
  s.finished|=1<<i;s.ingredients[i]=[];store(p,s);
  const heldDialogue=new ActionDialogue(0,{execute:()=>heldDoubleBox(p,e.itemId,r[2],text)},true);
  manager?.startDialogues?.(new DialogueChainBuilder().add(heldDialogue).add(new DoubleItemStatementDialogue(1,e.itemId,r[2],text)).add(new EndDialogue(2)));
  TaskManager.submit(new CountdownTask(p,DOLMEN_HOLD_TICKS,()=>{
   if(p.isRegistered?.()===false||!sessions.has(p))return;
   give(p,r[2]);refreshStatue(p,i);p.getPacketSender().sendSound(ITEM_SOUND,1,0);p.performAnimation?.(new Animation(TAKE_ANIMATION));
   if(manager?.getCurrent?.()===heldDialogue)manager.advance();
  }));
 }
 /** objectbox_double (11) without its continue (L115222-115227: an empty continue line, no pause events). */
 function heldDoubleBox(p,first,second,text){
  DoubleItemStatementDialogue.send(p,first,second,text);
  p.getPacketSender().sendInterfaceFlagsRange(DOUBLE_BOX_CONTINUE,-1,-1,0).sendString('',DOUBLE_BOX_CONTINUE);
 }
 function use(e){
  const p=e.player;if(!sessions.has(p))return;const id=visible(e),s=state(p);
  if(id===TABLE||TABLES.includes(id)){
   const i=s.types.findIndex(n=>RECIPES[n][2]===e.itemId);if(i<0)return;e.handled=true;
   if(!(s.finished&(1<<i))||s.placed&(1<<i))return;p.getInventory().deleteNumber(e.itemId,1);s.placed|=1<<i;store(p,s);sync(p);dolmenShot(p,s.placed===255);return;
  }
  const i=find(e);if(i<0)return;const r=RECIPES[s.types[i]];
  // Ours: no line for a finished statue or an ingredient it does not take is in any capture or the Wiki, so the use is
  // refused with no message and the ingredient stays in the player's bag.
  if(s.finished&(1<<i))return;const recipe=r[3].find(set=>set.includes(e.itemId));if(!recipe)return;e.handled=true;
  const inserted=s.ingredients[i]??(s.ingredients[i]=[]),slot=recipe.indexOf(e.itemId),previous=inserted[slot];
  p.getInventory().deleteNumber(e.itemId,1);
  // Wiki (update-history): the bowl's earlier herb is returned to the player; it drops only if the bag is full again.
  if(previous){if(p.getInventory().getFreeSlots())p.getInventory().adds(previous,1);else drop(p,previous,p.getLocation());}
  inserted[slot]=e.itemId;store(p,s);
  // L115145-115205: the graphic, the placing animation and the delayed sound on every placement.
  p.performGraphic?.(new Graphic(PLACE_GRAPHIC));p.performAnimation?.(new Animation(PLACE_ANIMATION));p.getPacketSender().sendSound(PLACE_SOUND,1,PLACE_SOUND_DELAY);
  if(r[3].some(set=>set.every((item,n)=>inserted[n]===item))){completeStatue(e,i,r);return;}
  // L115143: the one-item box naming the placed ingredient.
  box(p,[e.itemId],`You place the ${named(e.itemId)} in the bowl on the statue.`);
 }
 // Every sickle and flail with Bloom in its cache menu casts it, not only the plain blessed silver sickle.
 function hasBloomOption(itemId){return (CacheDefinitions.getItem(itemId)?.inventoryActions??[]).some(a=>/bloom/i.test(a??''));}
 function bloom(e){
  const p=e.player;if(!hasBloomOption(e.itemId)||!String(e.option).toLowerCase().includes('bloom')||!sessions.has(p))return;e.handled=true;
  const skill=p.getSkillManager(),prayer=skill.getCurrentLevel(Skill.PRAYER);
  // Ours: the same refusal Nature Spirit's Bloom gives; no temple capture casts with no Prayer points.
  if(prayer<1){p.sendMessage('You need some Prayer points to cast Bloom.');return;}
  // L122726-122762: the cast, its graphic and sound, then 1-6 Prayer points drain, with no message even beside no vine.
  p.performAnimation(new Animation(BLOOM_ANIMATION,10));p.performGraphic(new Graphic(BLOOM_GRAPHIC,30,200));p.getPacketSender().sendSoundEffect(BLOOM_SOUND,BLOOM_SOUND_LOOPS,0,0);
  skill.setCurrentLevel(Skill.PRAYER,Math.max(0,prayer-(1+Math.floor(Math.random()*6))),true);
  const l=p.getLocation();api.core.RegionManager.loadMapFiles(l.getX(),l.getY());const plants=[];
  for(let x=l.getX()-2;x<=l.getX()+2;x++)for(let y=l.getY()-2;y<=l.getY()+2;y++)for(const o of MapObjects.mapObjects.get(MapObjects.getHash(x,y,0))||[])if(o.getId()===DEAD_VINE)plants.push(o);
  for(const o of plants)replace(p,FLOWERING_VINE,[o.getLocation().getX(),o.getLocation().getY(),0],o.getType(),o.getFace());
 }
 const picking=new WeakSet();
 function pick(e){
  const p=e.player;if(!sessions.has(p)||visible(e)!==FLOWERING_VINE)return false;
  if(picking.has(p))return true;
  // L123703-123721: a full bag says so and takes no flower, with no pick animation.
  if(!p.getInventory().getFreeSlots()){p.sendMessage("You don't have enough room in your inventory to pick the flower.");return true;}
  // L123661-123698: the 827 animation; a tick later the flower, the spam line and the sound.
  p.performAnimation?.(new Animation(PICK_ANIMATION));picking.add(p);
  TaskManager.submit(new CountdownTask(p,1,()=>{
   picking.delete(p);
   if(p.isRegistered?.()===false||!sessions.has(p))return;
   if(!p.getInventory().getFreeSlots()){p.sendMessage("You don't have enough room in your inventory to pick the flower.");return;}
   p.getInventory().adds(FLOWER,1);
   const l=e.object.getLocation();replace(p,DEAD_VINE,[l.getX(),l.getY(),0],e.object.getType(),e.object.getFace());
   p.getPacketSender().sendTypedMessage(ChatType.SPAM,'You pick a vine flower.');p.getPacketSender().sendSound(PICK_SOUND,1,0);
  }));
  return true;
 }
 function login({ player }) {
  sync(player);
  const location = player.getLocation();
  const inTemple = location.getX() >= 4032 && location.getX() <= 4159
   && location.getY() >= 4352 && location.getY() <= 4543;
  if (!open(player) && inTemple) player.moveTo(loc(3229, 9527, 2));
 }
 api.onCustomEvent('wgs:enter-temple',enter);
 api.onObjectInteraction('Skeleton',{Search:skeleton});
 api.onObjectInteraction('Hole',{'Crawl-through':exit});
 api.onObjectInteraction('Statue',{Inspect:inspect});
 api.onObjectInteraction('Stone table',{Inspect:inspect});
 api.onObjectInteraction('Brazier',{Inspect:inspect});
 api.onItemOnNpc(ingredients,{noted:false});
 api.onItemOnObject(use,{noted:false});
 api.onItemAction(bloom);
 api.onObjectInteraction('Vine flower',{Pick:pick});
 api.onPlayerLogin(login);
api.onPlayerLogout?.(({player:p})=>{try{Scenes.cancel(p)}catch{}});
 return {RECIPES,SITES,state,inspect,use,ingredients,skeleton,pick,enter,sessions,spirits,dolmenShot,openDoor};
};
