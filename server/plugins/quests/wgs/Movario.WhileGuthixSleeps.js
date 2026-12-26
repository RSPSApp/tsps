/**
 * Movario's base: cache scene coordinates and OSRS Wiki puzzle rules. The boxes and messages are rsprox 226/01698's
 * (lines 28150-30000, ticks 1416-1722) and the notes are its indexed book (lines 31647-34087, data/while-guthix-sleeps-notes.json).
 * Gaps: no fades on the base's teleports, and the painting stays where it hangs. Ours, as no recording or Wiki page has the words:
 * a bookcase without a lever, the gate's shock, searching the staircase, a locked bed chest, the gauge's reading, the
 * weight floor's refusal, the exit door's wrong weight and its gas trap; and the notes on pressure in a long scroll (the
 * Wiki's Transcript:Notes on pressure words). Ours: the notes-read bits (1 and 2, one per volume) are set on opening a
 * volume. Live sends nothing as the book is read (1698 lines 31648-34091), and Thaerisk takes the notes once both volumes
 * are owned, read or not (Quest Helper: movariosNotesV1InBank and V2InBank), so nothing gates on the bits.
 */
module.exports = function registerMovario({api,quest,stage,advance,held,give,val,play,replace,hit,ATTRIBUTES,mark=(p,k,v)=>p.setAttribute(k,v)}) {
  const {Location,PrivateArea,Boundary,ItemDefinition,Bank,Item,Animation,CacheDefinitions,TaskManager,CountdownTask}=api.core;
  const {openIndexedBook,openLongScroll}=require('../QuestRuntime');
  const BOOKS=require('../data/while-guthix-sleeps-notes.json').volumes;
  const RUNE_ATTRIBUTE='while-guthix-sleeps:door-rune';
  const DOOR_ATTRIBUTE='while-guthix-sleeps:door-passed',RUNE_CHEST_ATTRIBUTE='while-guthix-sleeps:rune-chest';
  // wgs_rune_door: the sign's text on its five layers, a digit standing in for the O (rsprox 226/01698, 4 for mind; Quest
  // Helper has all five, in the order of the runes here).
  const SIGN=877,SIGN_LINES=[10,6,7,8,9],SIGN_DIGITS=[1,2,0,3,4];
  const WIRES_ATTRIBUTE='while-guthix-sleeps:wires';
  const LEVER_ATTRIBUTE='while-guthix-sleeps:lever-path';
  const STAIRS_ATTRIBUTE='while-guthix-sleeps:stairs-safe';
  const BOOKCASE_ATTRIBUTE='while-guthix-sleeps:bookcase-open';
  const BED_ATTRIBUTE='while-guthix-sleeps:bed-chest';
  const READ_ATTRIBUTE='while-guthix-sleeps:notes-read';
  const PAINTING_ATTRIBUTE='while-guthix-sleeps:painting-open';
  const GAUGE_ATTRIBUTE='while-guthix-sleeps:pressure-gauge';
  const WEIGHTS_ATTRIBUTE='while-guthix-sleeps:statue-weights';
  const TRIES_ATTRIBUTE='while-guthix-sleeps:door-tries';
  const RESOURCES_ATTRIBUTE='while-guthix-sleeps:base-resources';
  const RESOURCES=[[53959,53955,10793,453],[53965,53961,10794,554],[53971,53967,10795,560],[53977,53973,10796,1513]];
  const BASE_ATTRIBUTE='while-guthix-sleeps:in-base';
  ATTRIBUTES.push(RESOURCES_ATTRIBUTE,RUNE_ATTRIBUTE,WIRES_ATTRIBUTE,LEVER_ATTRIBUTE,STAIRS_ATTRIBUTE,BOOKCASE_ATTRIBUTE,BED_ATTRIBUTE,READ_ATTRIBUTE,PAINTING_ATTRIBUTE,GAUGE_ATTRIBUTE,WEIGHTS_ATTRIBUTE,TRIES_ATTRIBUTE,BASE_ATTRIBUTE);
  const NOTES=[29525,29526], KEY=29523, BASKET=29522, PRESSURE_NOTES=29524;
  const RUNES=[556,557,554,555,558], RUNE_NAMES=['air','earth','fire','water','mind'], WEIGHTS=[29527,29528,29529], KILOS=[1,2,5];
  const ENTRY_LADDER=53892, DOWN_STAIRS=53895, UP_STAIRS=53896, RUNE_CHEST=54117;
  const RUNEDOOR=53901, BACK_DOOR=53902, RUNE_DOORS=[53903,53904,53905,53906,53907];
  const BOOKCASES=[53914,53915,53916,53917,53918,53919,53920];
  const ELECTRIC_GATE=53921, SAFE_GATE=53922, SPIRAL=53924, SPIRAL_TOP=53927;
  const DESK=53941, EMPTY_DESK=53940, WASTE_BASKET=53938, RUBY_BOOKCASE=53939;
  const MECHANICAL_STAIRS=53947, SMALL_STAIRS=53948, BED=53949, CHESTS=[53950,53951,53952,53953];
  const PAINTING=53885, WALL=53884, GAUGE=53937, DRAWERS=53936, PILE=53935;
  const STATUES=[53928,53929,53930,53931,53932,53933], EXIT=53897;
  const STATUE_TEXT='The statue depicts a muscular human carrying a huge tome. The tome has some markings on it as if something heavy has been repeatedly placed on it and then taken off again. If you apply pressure to the tome, not only does it sink into the statue slightly, but the floor seems to slightly rise as well.';
  // rsprox 226/01698: the box or message each click gives (line of the recording).
  const TEXT={
    floor:'As you enter the room, you feel the floor sink slightly under your weight.', // 28805, a game message
    runes:'You search the chest and find various runes.', // 28541, air and mind runes in the box
    lever:'You search the bookcase and find that one of the books is actually a lever. You pull it and hear a click as you do so.', // 28863
    gate:'You search the bookcase and find that one of the books is actually a lever. You pull it and hear a click followed by the sound of the electric gate deactivating.', // 29082
    stairTrap:'<col=e00a19>A trap activates as you step towards the staircase!', // 29149
    stairHalt:'You hear a grinding sound as the trap seems to come to a halt.', // 29181, six ticks later with the trap's hit
    deskFull:'You search the desk and find a selection of research notes, but you don\'t have enough room to take them.', // 29222
    desk:'You search the desk and find a selection of research notes. However, the notes look to be incomplete.', // 29241
    basketFull:'You don\'t have enough room to take the waste-paper basket.', // 29268
    basket:'You pick up the waste-paper basket.', // 29301
    key:'You search the waste-paper basket and find a small key with a tiny ruby embedded in it.', // 29316, the basket becomes the key
    rubyHole:'You search the bookcase and find a small hole with a red gem positioned above it.', // 29349
    steps:'You place the ruby key into the hole in the bookcase and turn it, causing a set of steps to rise out of the floor.', // 29362, again at 29407
    bed:'You search the bed and pull the sheets back, revealing a chest.', // 29472
    unlock:'You unlock the bed chest with the ruby key. However, you hear a suspicious click as you do so.', // 29489
    chestTrap:'<col=e00a19>A trap activates as you attempt to open the chest!', // 29523
    disarm:'You carefully inspect the bed chest and find that it is linked to some sort of trap. However, you manage to disable it.', // 29578
    open:'You open the bed chest.', // 29616
    notes:'You search the bed chest and find the remaining research notes.', // 29635
    painting:'You check the painting and find a small lever on the back.', // 29714, the menu's title
    pulled:'You pull the lever and the painting moves to the side.', // 29722
  };
  // The trap's hits in 1698 (29563 and 29633: 19 and 17); ours that they are always those.
  const STAIR_TRAP_DAMAGE=19, CHEST_TRAP_DAMAGE=17, STAIR_TRAP_TICKS=6, STEPS_RISING_TICKS=11;
  const ENTRY_DOOR=53893, GUARD=13534, RISING_STEPS=53946, STEPS_TILE=[4173,4956,1], CHEST_TILE=[4179,4954,2];
  // wgs_mov_room_ticker: the door's count of tries left, 3 as the room is entered (28795; the Wiki's countdown from three).
  const ROOM_TICKER=10771, PICK_UP_ANIMATION=832, STAIR_TRAP_ANIMATION=1113;
  // Transcript:Notes on pressure (OSRS Wiki), its title and paragraphs.
  const PRESSURE_TITLE='A treatise on pressure', PRESSURE_TEXT=[
    'During my many adventures to planes beyond Gielinor, I\'ve noticed the interesting effect of mass upon a compressible fluid or solid. While weight appears to vary from plane to plane, relative pressure remains constant. From these experiences, I\'ve deduced that pressure can be recorded in relation to mass.',
    'The unit of measurement I have chosen is quite arbitrary, but suits my needs. The pressure applied to a cubic yard of air by the heat of a typical dragon\'s flame I have dubbed as one dragflam (D). This can be broken down into 1,000 tickits (t).',
    'Of course, it is difficult to coerce a person into a container to be scorched by a dragon. Instead, my reasoning behind this arbitrary unit is for the ease it provides in measuring vertical pressure. When comparing mass to vertical pressure, one kilogram (kg) nicely corresponds to one tickit (t).',
  ];
  const areas=new WeakMap();
  const weight=(p)=>Math.floor(p.getCarriedWeightGrams()/1000);
  class MovarioArea extends PrivateArea {
    constructor(player){super([0,1,2].map(z=>new Boundary(4096,4223,4928,4991,z)));this.player=player;this.guards=[];}
    canTeleport(p){return val(p,TRIES_ATTRIBUTE)!==3&&p.getLocation().getX()>=4160?false:null;}
    // The trap's task goes with the area's, so a player leaving or logging out mid-trap may set it off again on return.
    postLeave(mobile,logout){if(mobile===this.player){TaskManager.cancelTasks(this);springing.delete(mobile);for(const n of this.guards)api.removeNpc(n);for(const o of [...this.getObjects()])api.core.ObjectManager.deregister(o,true);areas.delete(mobile);mobile.setAttribute(BASE_ATTRIBUTE,0);if(logout)mobile.moveTo(new Location(2519,3248,0));}super.postLeave(mobile,logout);}
  }
  function enter({player}){
    const area=new MovarioArea(player);areas.set(player,area);area.enter(player);player.setAttribute(BASE_ATTRIBUTE,1);
    player.moveTo(new Location(4147,4954,0));
    for(const[id,x,y]of [[13531,4144,4954],[13532,4137,4947],[13533,4128,4959],[13534,4120,4974]]){
      const n=api.spawnNpc({id,x,y,z:0,wanderRadius:2,owner:player,ownerOnly:true});area.enter(n);area.guards.push(n);
    }
    leverPath(player);restoreScenery(player);weightVars(player);
  }
  function active(p){return areas.has(p)&&stage(p)>=100;}
  function resources(p){let claimed=p.getAttribute(RESOURCES_ATTRIBUTE);if(!Array.isArray(claimed)){claimed=[0,0,0,0];p.setAttribute(RESOURCES_ATTRIBUTE,claimed);}return claimed;}
  function resourceVars(p){const claimed=resources(p);RESOURCES.forEach((r,i)=>p.getPacketSender().sendVarbit(r[2],100-claimed[i]));}
  function tunnel({player,object,objectId,definition}){
    if(!active(player)||(definition?.id??objectId)!==53942)return false;
    player.moveTo(new Location(4173,object.getLocation().getY()===4948?4937:4949,1));return true;
  }
  function takeResource({player,objectId,definition}){
    if(!active(player))return false;const id=definition?.id??objectId;
    const index=RESOURCES.findIndex(([parent,first])=>id===parent||(id>=first&&id<=first+3));if(index<0)return false;
    const claimed=resources(player),item=RESOURCES[index][3],inventory=player.getInventory(),remaining=100-claimed[index];
    const stackable=ItemDefinition.forId(item).isStackable(),amount=stackable?(inventory.contains(item)||inventory.getFreeSlots()?remaining:0):Math.min(remaining,inventory.getFreeSlots());
    if(amount<=0){player.sendMessage(remaining?'You need a free inventory space.':'The pallet is empty.');return true;}
    const before=inventory.getAmount(item);inventory.adds(item,amount);claimed[index]+=inventory.getAmount(item)-before;
    player.setAttribute(RESOURCES_ATTRIBUTE,claimed);resourceVars(player);return true;
  }
  function restoreScenery(p){
    resourceVars(p);
    if(val(p,BOOKCASE_ATTRIBUTE))replace(p,MECHANICAL_STAIRS,STEPS_TILE,10,3);
    if(val(p,BED_ATTRIBUTE))replace(p,chestFor(val(p,BED_ATTRIBUTE)),CHEST_TILE,10,1);
    if(val(p,PAINTING_ATTRIBUTE))replace(p,WALL,[4179,4948,1],4,3);
  }
  function route(event){
    const {player,sourceLocation}=event,objectId=event.definition?.id??event.objectId;
    if(!active(player))return;
    const z=player.getLocation().getZ();
    if(objectId===WALL)event.destination={x:4179,y:sourceLocation.y>=4948?4949:4946,z};
    if([ELECTRIC_GATE,SAFE_GATE].includes(objectId)&&val(player,WIRES_ATTRIBUTE)>=6)event.destination={x:4181,y:sourceLocation.y>=4953?4954:4952,z};
  }
  function ladder({player,objectId,definition}){objectId=definition?.id??objectId;if(objectId!==ENTRY_LADDER||!active(player))return false;player.moveTo(new Location(2519,3248,0));return true;}
  function stairs({player,objectId,definition}){objectId=definition?.id??objectId;
    if(!active(player))return false;
    if(objectId===DOWN_STAIRS)player.moveTo(new Location(4210,4981,0));
    else if(objectId===UP_STAIRS)player.moveTo(new Location(4116,4971,0));
    else if(objectId===SPIRAL){if(!val(player,STAIRS_ATTRIBUTE))return stairTrap(player);player.moveTo(new Location(4181,4952,1));}
    else if(objectId===SPIRAL_TOP)player.moveTo(new Location(4180,4950,0));
    else if(objectId===MECHANICAL_STAIRS&&val(player,BOOKCASE_ATTRIBUTE))player.moveTo(new Location(4174,4956,2));
    else if(objectId===SMALL_STAIRS)player.moveTo(new Location(4174,4956,1));
    else return false;
    return true;
  }
  const springing=new WeakSet();
  /** rsprox 226/01698 ticks 1557-1563: the climb sets the trap off; six ticks on it hits and halts, and the stairs are safe. */
  function stairTrap(player){
    if(springing.has(player))return true;
    const area=areas.get(player);springing.add(player);
    player.sendMessage(TEXT.stairTrap);player.performAnimation(new Animation(STAIR_TRAP_ANIMATION));
    TaskManager.submit(new CountdownTask(area,STAIR_TRAP_TICKS,()=>{
      springing.delete(player);
      if(areas.get(player)!==area||player.getHitpoints?.()<=0)return;
      hit(player,STAIR_TRAP_DAMAGE);mark(player,STAIRS_ATTRIBUTE,1);player.sendMessage(TEXT.stairHalt);
    }));
    return true;
  }
  /** The first door into the base raises the alarm once a visit ("Entering Movario's base"; 1698 tick 1421); the door opens as any door. */
  function alarm({player,object,objectId,definition}){
    const area=areas.get(player),l=object?.getLocation?.();
    if(!active(player)||(definition?.id??objectId)!==ENTRY_DOOR||area.alarmed||l?.getX()!==4145||l?.getY()!==4955)return false;
    area.alarmed=true;play(player,GUARD,'monitoring-movario-entering-movario-s-base');return false;
  }
  function backDoor({player,objectId,definition}){objectId=definition?.id??objectId;
    if(!active(player)||objectId!==BACK_DOOR)return false;
    player.moveTo(new Location(4210,4981,0));return true;
  }
  function inspectDoor({player,objectId,definition}){
    objectId=definition?.id??objectId;
    if(!active(player)||![RUNEDOOR,...RUNE_DOORS].includes(objectId))return false;
    if(!val(player,RUNE_ATTRIBUTE))mark(player,RUNE_ATTRIBUTE,1+Math.floor(Math.random()*5));
    // Once its rune is in, a click opens the door.
    if(val(player,DOOR_ATTRIBUTE))return passDoor(player);
    const text='FURTHER ACCESS PR'+SIGN_DIGITS[val(player,RUNE_ATTRIBUTE)-1]+'HIBITED',packets=player.getPacketSender();
    packets.sendInterface(SIGN);for(const line of SIGN_LINES)packets.sendString(text,(SIGN<<16)|line);return true;
  }
  function passDoor(player){
    // Ours: the words for a player under 2 kg (the Wiki has only that they cannot enter).
    if(weight(player)<2){player.sendMessage('You are too light to depress the floor. You must weigh at least 2 kg.');return true;}
    mark(player,DOOR_ATTRIBUTE,2);player.moveTo(new Location(4181,4964,0));player.sendMessage(TEXT.floor);weightVars(player);return true;
  }
  function runeDoor({player,objectId,itemId}){
    objectId=api.core.ObjectDefinition.forPlayer(objectId,player)?.id??objectId;
    if(!active(player)||![RUNEDOOR,...RUNE_DOORS].includes(objectId))return false;
    if(!RUNES.includes(itemId))return false;
    if(!val(player,RUNE_ATTRIBUTE))inspectDoor({player,objectId});
    if(itemId!==RUNES[val(player,RUNE_ATTRIBUTE)-1]){hit(player,20+Math.floor(Math.random()*10));player.sendMessage('The incorrect rune triggers a blast of magic.');return true;}
    if(val(player,DOOR_ATTRIBUTE))return passDoor(player);
    // rsprox 226/01698: the rune goes in with a box (stage 12), and the next click opens the door (13).
    player.getInventory().deleteNumber(itemId,1);mark(player,DOOR_ATTRIBUTE,1);
    itemBox(player,itemId,`You slide the ${RUNE_NAMES[RUNES.indexOf(itemId)]} rune into a slot on the front of the door and it clicks into place.`);return true;
  }
  /** Live's six levers, picked at random with repeats (1698: 53915, 53916, 53915, 53916, 53915, 53918; the lit wire varbit
   * 10763+index names the next, lines 28793-29080). An older save's fixed-order pulls fill the steps already taken. */
  function leverPath(p){
    const kept=p.getAttribute(LEVER_ATTRIBUTE);
    if(Array.isArray(kept)&&kept.length===6)return kept;
    const taken=val(p,WIRES_ATTRIBUTE);
    if(taken>6)mark(p,WIRES_ATTRIBUTE,6);
    const path=Array.from({length:6},(_,i)=>i<Math.min(6,taken)?i:Math.floor(Math.random()*BOOKCASES.length));
    mark(p,LEVER_ATTRIBUTE,path);return path;
  }
  function bookcase({player,objectId,definition}){objectId=definition?.id??objectId;
    if(!active(player)||!BOOKCASES.includes(objectId))return false;
    const progress=val(player,WIRES_ATTRIBUTE);
    // Ours: no recording or Wiki page has a bookcase without a lever.
    if(progress>=6||BOOKCASES.indexOf(objectId)!==leverPath(player)[progress]){player.sendMessage('You search the bookcase but find nothing of interest.');return true;}
    mark(player,WIRES_ATTRIBUTE,progress+1);statement(player,progress===5?TEXT.gate:TEXT.lever);return true;
  }
  function gate({player,objectId,definition}){objectId=definition?.id??objectId;
    if(!active(player)||![ELECTRIC_GATE,SAFE_GATE].includes(objectId))return false;
    // Ours: the live gate's shock (no recording touches it).
    if(val(player,WIRES_ATTRIBUTE)<6){hit(player,20);player.sendMessage('The live gate gives you an electric shock.');return true;}
    const p=player.getLocation();player.moveTo(new Location(4181,p.getY()>=4953?4952:4954,0));return true;
  }
  /** Each rune is five more, as 1698 gave its air and fire on top of those carried (28546-28551). */
  function runeChest(player){
    const inventory=player.getInventory();
    if(RUNES.filter(id=>!inventory.contains(id)).length>inventory.getFreeSlots()){player.sendMessage('You need a free inventory space.');return true;}
    for(const id of RUNES)inventory.adds(id,5);mark(player,RUNE_CHEST_ATTRIBUTE,1);doubleBox(player,RUNES[0],RUNES[4],TEXT.runes);return true;
  }
  function search({player,objectId,definition}){objectId=definition?.id??objectId;
    if(!active(player))return false;
    if(objectId===RUNE_CHEST)return runeChest(player);
    // Ours: searching the stairs (1698 let the trap run out instead).
    if(objectId===SPIRAL){mark(player,STAIRS_ATTRIBUTE,1);player.sendMessage('You find and disable a trap in the stairs.');return true;}
    if([DESK,EMPTY_DESK].includes(objectId)){
      if(held(player,NOTES[0]))return true;
      if(!player.getInventory().getFreeSlots()){itemBox(player,NOTES[0],TEXT.deskFull);return true;}
      player.getInventory().adds(NOTES[0],1);itemBox(player,NOTES[0],TEXT.desk);return true;
    }
    if(objectId===RUBY_BOOKCASE){statement(player,TEXT.rubyHole);return true;}
    if(objectId===BED){if(!val(player,BED_ATTRIBUTE))mark(player,BED_ATTRIBUTE,1);replace(player,chestFor(val(player,BED_ATTRIBUTE)),CHEST_TILE,10,1);statement(player,TEXT.bed);return true;}
    if(CHESTS.includes(objectId)){
      const bed=val(player,BED_ATTRIBUTE);
      if(bed===2){mark(player,BED_ATTRIBUTE,3);statement(player,TEXT.disarm);return true;}
      if(bed<4)return true; // Ours: the disarmed chest searched again
      if(held(player,NOTES[1]))return true;
      if(give(player,NOTES[1])){mark(player,BED_ATTRIBUTE,5);itemBox(player,NOTES[1],TEXT.notes);}return true;
    }
    if(objectId===DRAWERS){give(player,PRESSURE_NOTES);return true;}
    return false;
  }
  /** The bed chest's look: 1 found and locked, 2-3 unlocked (2 trapped), 4-5 open (1698: 53950, 53951, 53952). */
  function chestFor(bed){return bed>=4?CHESTS[2]:bed>=2?CHESTS[1]:CHESTS[0];}
  function openChest({player,objectId,definition}){objectId=definition?.id??objectId;
    if(!active(player)||!CHESTS.includes(objectId))return false;
    const bed=val(player,BED_ATTRIBUTE);
    if(bed<2){player.sendMessage('The bed chest is locked.');return true;} // Ours
    if(bed===2){player.sendMessage(TEXT.chestTrap);hit(player,CHEST_TRAP_DAMAGE);return true;}
    if(bed===3){mark(player,BED_ATTRIBUTE,4);replace(player,CHESTS[2],CHEST_TILE,10,1);statement(player,TEXT.open);}
    return true;
  }
  /** The steps rise under a box that cannot be continued yet, and it can once they are up (1698 ticks 1596-1607). */
  function raiseSteps(player){
    const area=areas.get(player),manager=player.getDialogueManager(),{DialogueChainBuilder,ActionDialogue,ItemStatementDialogue,EndDialogue}=api.core;
    mark(player,BOOKCASE_ATTRIBUTE,1);replace(player,RISING_STEPS,STEPS_TILE,10,3);
    const rising=new ActionDialogue(0,{execute:()=>ItemStatementDialogue.send(player,KEY,TEXT.steps,false)},true);
    manager.startDialogues(new DialogueChainBuilder().add(rising).add(new ItemStatementDialogue(1,KEY,TEXT.steps)).add(new EndDialogue(2)));
    TaskManager.submit(new CountdownTask(area,STEPS_RISING_TICKS,()=>{
      if(areas.get(player)!==area)return;
      replace(player,MECHANICAL_STAIRS,STEPS_TILE,10,3);
      if(manager.getCurrent?.()===rising)manager.advance();
    }));
  }
  function ruby({player,itemId,objectId}){
    objectId=api.core.ObjectDefinition.forPlayer(objectId,player)?.id??objectId;
    if(itemId!==KEY||!active(player))return false;
    if(objectId===RUBY_BOOKCASE){if(!val(player,BOOKCASE_ATTRIBUTE))raiseSteps(player);return true;}
    // The key stays in the lock (1698 tick 1626).
    if(objectId===CHESTS[0]&&val(player,BED_ATTRIBUTE)===1){player.getInventory().deleteNumber(KEY,1);mark(player,BED_ATTRIBUTE,2);replace(player,CHESTS[1],CHEST_TILE,10,1);itemBox(player,KEY,TEXT.unlock);return true;}
    return false;
  }
  function painting({player,objectId,definition}){objectId=definition?.id??objectId;
    if(!active(player)||objectId!==PAINTING)return false;
    api.sendMultiChatboxPrompt(player,TEXT.painting,'Pull the lever.',()=>pullLever(player),'Leave it alone.',()=>{});return true;
  }
  function pullLever(player){
    if(!active(player))return;
    mark(player,PAINTING_ATTRIBUTE,1);replace(player,WALL,[4179,4948,1],4,3);statement(player,TEXT.pulled);
  }
  function cross({player,objectId,definition}){objectId=definition?.id??objectId;if(!active(player)||objectId!==WALL)return false;player.moveTo(new Location(4179,player.getLocation().getY()>4948?4946:4949,1));return true;}
  function gauge({player,objectId,definition}){objectId=definition?.id??objectId;
    if(!active(player)||objectId!==GAUGE)return false;
    // Ours: the gauge's reading as a line (no recording checks it).
    player.sendMessage(`The pressure gauge reads ${val(player,GAUGE_ATTRIBUTE)+statueWeight(player)} tickits.`);return true;
  }
  /** How many of each weight stand on the statue; an older save kept only their sum. */
  function onStatue(player){
    const kept=player.getAttribute(WEIGHTS_ATTRIBUTE);
    if(Array.isArray(kept))return [...kept];
    const sum=Number(kept)||0;return [sum%5%2,Math.floor(sum%5/2),Math.floor(sum/5)];
  }
  const statueWeight=(player)=>onStatue(player).reduce((sum,count,i)=>sum+count*KILOS[i],0);
  /** The door's weight is there on entering (rsprox 226/01698: 10936=51 a tick after the arrival; that it is random, and 5 the least, is ours); 10935 follows the pile's look. */
  function weightVars(player){
    if(!val(player,GAUGE_ATTRIBUTE))player.setAttribute(GAUGE_ATTRIBUTE,5+Math.floor(Math.random()*47));
    const sender=player.getPacketSender();
    sender.sendVarbit(10936,val(player,GAUGE_ATTRIBUTE));
    sender.sendVarbit(10935,Math.min(STATUES.length-1,onStatue(player).reduce((sum,count)=>sum+count,0)));
    sender.sendVarbit(10937,Math.min(1023,statueWeight(player))); // ten bits, and the client reads more as none
    sender.sendVarbit(ROOM_TICKER,triesLeft(player));
  }
  const triesLeft=(player)=>val(player,TRIES_ATTRIBUTE)===3?3:3-val(player,TRIES_ATTRIBUTE);
  /** A message box, which also writes its line to the chat. */
  function statement(player,text){
    const {DialogueChainBuilder,StatementDialogue,EndDialogue}=api.core;
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new StatementDialogue(0,text)).add(new EndDialogue(1)));
  }
  function doubleBox(player,first,second,text){
    const {DialogueChainBuilder,DoubleItemStatementDialogue,EndDialogue}=api.core;
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new DoubleItemStatementDialogue(0,first,second,text)).add(new EndDialogue(1)));
  }
  /** One item and a line, which the box also writes to the chat. */
  function itemBox(player,id,text){
    const {DialogueChainBuilder,ItemStatementDialogue,EndDialogue}=api.core;
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new ItemStatementDialogue(0,id,text)).add(new EndDialogue(1)));
  }
  function takeWeight(player,index){
    if(!player.getInventory().getFreeSlots()){player.sendMessage('You need a free inventory space.');return;}
    player.getInventory().adds(WEIGHTS[index],1);itemBox(player,WEIGHTS[index],`You take a ${KILOS[index]}kg weight.`);
  }
  function pile({player,objectId,definition}){objectId=definition?.id??objectId;
    if(!active(player)||objectId!==PILE)return false;
    api.sendMultiChatboxPrompt(player,'Which weight would you like to take?',...KILOS.flatMap((kilos,i)=>[`${kilos}kg weight.`,()=>takeWeight(player,i)]),'None.',()=>{});return true;
  }
  function placeWeight(player,index){
    if(!active(player)||!player.getInventory().contains(WEIGHTS[index]))return;
    const kept=onStatue(player);kept[index]++;
    player.getInventory().deleteNumber(WEIGHTS[index],1);player.setAttribute(WEIGHTS_ATTRIBUTE,kept);weightVars(player);
    itemBox(player,WEIGHTS[index],`You place the ${KILOS[index]}kg weight on the statue.`);
  }
  // Quest Helper has the player remove weights again; no recording shows it, so the wording is ours.
  function removeWeight(player,index){
    const kept=onStatue(player);if(!active(player)||!kept[index])return;
    if(!player.getInventory().getFreeSlots()){player.sendMessage('You need a free inventory space.');return;}
    kept[index]--;player.setAttribute(WEIGHTS_ATTRIBUTE,kept);player.getInventory().adds(WEIGHTS[index],1);weightVars(player);
    itemBox(player,WEIGHTS[index],`You take the ${KILOS[index]}kg weight from the statue.`);
  }
  function chooseWeight(player,title,has,then){
    api.sendMultiChatboxPrompt(player,title,...KILOS.flatMap((kilos,i)=>has(i)?[`${kilos}kg weight.`,()=>then(player,i)]:[]),'None.',()=>{});
  }
  function inspectStatue({player,objectId}){
    objectId=api.core.ObjectDefinition.forPlayer(objectId,player)?.id??objectId;
    if(!active(player)||!STATUES.includes(objectId))return false;
    const {DialogueChainBuilder,StatementDialogue,ActionDialogue}=api.core;
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new StatementDialogue(0,STATUE_TEXT)).add(new ActionDialogue(1,{execute:()=>{
      const carried=(i)=>player.getInventory().contains(WEIGHTS[i]),options=[];
      if(KILOS.some((_,i)=>carried(i)))options.push('Add a weight to the statue.',()=>chooseWeight(player,'What weight would you like to add?',carried,placeWeight));
      if(statueWeight(player))options.push('Remove a weight from the statue.',()=>chooseWeight(player,'What weight would you like to remove?',(i)=>onStatue(player)[i],removeWeight));
      if(options.length)api.sendMultiChatboxPrompt(player,'Select an option',...options,'Leave it.',()=>{});
      else player.getPacketSender().sendInterfaceRemoval();
    }})));return true;
  }
  function statue({player,itemId,objectId}){
    objectId=api.core.ObjectDefinition.forPlayer(objectId,player)?.id??objectId;
    if(!active(player)||!WEIGHTS.includes(itemId)||!STATUES.includes(objectId))return false;
    placeWeight(player,WEIGHTS.indexOf(itemId));return true;
  }
  function exit({player,objectId,definition}){objectId=definition?.id??objectId;
    if(!active(player)||objectId!==EXIT)return false;
    if(player.getLocation().getX()<4160){const p=player.getLocation();player.moveTo(new Location(p.getX(),p.getY()>4955?4954:4956,0));return true;}
    if(weight(player)!==val(player,GAUGE_ATTRIBUTE)+statueWeight(player)){
      // Ours: the words for a wrong weight and the gas trap (the Wiki tells of the countdown, the gas and the jail cell).
      const tries=(val(player,TRIES_ATTRIBUTE)+1)%3;player.setAttribute(TRIES_ATTRIBUTE,tries);weightVars(player);
      if(tries){player.sendMessage(`The door stays locked. ${3-tries} attempts remain.`);return true;}
      for(const id of NOTES){player.getInventory().deleteNumber(id,player.getInventory().getAmount(id));for(let tab=0;tab<Bank.TOTAL_BANK_TABS;tab++){const bank=player.getBank(tab);bank.deleteNumber(id,bank.getAmount(id));}}
      player.sendMessage('Gas fills the room. You wake in a jail cell, and your research notes have been confiscated.');player.moveTo(new Location(4128,4938,0));return true;
    }
    // The weights balance: the door lets the player through to its twin on the floor below (1698 ticks 1715-1721, no message).
    player.setAttribute(TRIES_ATTRIBUTE,3);weightVars(player);player.moveTo(new Location(4115,4955,0));return true;
  }
  /** Movario's notes in the indexed book, a contents entry opening the spread with its heading (1698 ticks 1838-1863). */
  function readNotes(player,itemId){
    const {title,spreads}=BOOKS[itemId],spreadOf=(index)=>spreads.findIndex((spread)=>spread.flat().includes(`<u>${index}</u>`));
    player.performAnimation(new Animation(CacheDefinitions.getSeqId('human_readbook')));
    openIndexedBook(player,{title,spreads,spreadOf},()=>player.performAnimation(new Animation(-1)));
    player.setAttribute(READ_ATTRIBUTE,val(player,READ_ATTRIBUTE)|(1<<NOTES.indexOf(itemId)));
  }
  /** The basket becomes the key in its slot (1698 tick 1588). */
  function searchBasket(player,slot){
    const inventory=player.getInventory();if(inventory.getItems()[slot]?.getId()!==BASKET)slot=inventory.getSlotForItemId(BASKET);if(slot<0)return;
    inventory.setItem(slot,new Item(KEY,1)).refreshItems();itemBox(player,KEY,TEXT.key);
  }
  function item(event){
    const {player,itemId,option}=event;
    if(itemId===BASKET&&option==='Search'){event.handled=true;searchBasket(player,event.slot);return true;}
    if(itemId===PRESSURE_NOTES&&option==='Read'){event.handled=true;openLongScroll(player,PRESSURE_TITLE,PRESSURE_TEXT.flatMap((text,i)=>i?['',text]:[text]));return true;}
    if(!NOTES.includes(itemId)||option!=='Read')return false;
    event.handled=true;readNotes(player,itemId);return true;
  }
  /** Pick-up takes the basket off the floor (1698 ticks 1579-1584); ours that it is back on the next visit. */
  function basket({player,objectId,definition}){objectId=definition?.id??objectId;
    if(!active(player)||objectId!==WASTE_BASKET)return false;
    if(held(player,BASKET)||held(player,KEY))return true;
    if(!player.getInventory().getFreeSlots()){itemBox(player,BASKET,TEXT.basketFull);return true;}
    player.performAnimation(new Animation(PICK_UP_ANIMATION));player.getInventory().adds(BASKET,1);removeLoc(player,[4177,4955,1],10);itemBox(player,BASKET,TEXT.basket);return true;
  }
  function removeLoc(player,tile,type){
    const {MapObjects,ObjectManager,GameObject}=api.core,placed=(MapObjects.mapObjects.get(MapObjects.getHash(...tile))||[]).find(o=>o.getType()===type);
    if(placed)ObjectManager.deregister(new GameObject(placed.getId(),placed.getLocation(),type,placed.getFace(),areas.get(player)),true);
  }
  function openDoor(event){return exit(event)||alarm(event);}
  function login({player}){const l=player.getLocation();if(val(player,BASE_ATTRIBUTE)||(l.getX()>=4096&&l.getX()<=4223&&l.getY()>=4928&&l.getY()<=4991)){player.setAttribute(BASE_ATTRIBUTE,0);player.moveTo(new Location(2519,3248,0));}}
  api.onCustomEvent('wgs:enter-movario',enter);
  api.onObjectRoute(route);
  api.onObjectInteraction('Ladder',{Climb:ladder});
  api.onObjectInteraction('Stairs',{'Climb-down':stairs,'Climb-up':stairs});
  api.onObjectInteraction('Spiral staircase',{'Climb-up':stairs,'Climb-down':stairs,Search:search});
  // The generic ladders plugin answers every Climb first; the base's own ladder and stairs (the trapped spiral) claim it.
  api.onCustomEvent('ladders:climb',(event)=>{if(ladder(event)||stairs(event))event.handled=true;});
  api.onObjectInteraction('Old battered door',{Inspect:inspectDoor,Open:(event)=>backDoor(event)||inspectDoor(event)});
  api.onObjectInteraction('Bookcase',{Search:bookcase});
  api.onObjectInteraction('Bookcase',{Search:search});
  api.onObjectInteraction('Gate',{Open:gate});
  api.onObjectInteraction('Chest',{Search:search});
  api.onObjectInteraction('Desk',{Search:search});
  api.onObjectInteraction('Waste-paper basket',{'Pick-up':basket});
  api.onObjectInteraction('Bed',{Search:search});
  api.onObjectInteraction('Bed chest',{Search:search,Open:openChest});
  api.onObjectInteraction('Painting',{Inspect:painting});
  api.onObjectInteraction('Broken wall',{'Cross-over':cross});
  api.onObjectInteraction('Drawers',{Search:search});
  api.onObjectInteraction('Pressure gauge',{Check:gauge});
  api.onObjectInteraction('Statue',{Inspect:inspectStatue});
  api.onObjectInteraction('Pile of weights',{'Take-from':pile});
  api.onObjectInteraction('Door',{Open:openDoor});
  api.onObjectInteraction('Tunnel',{Enter:tunnel});
  for(const name of ['Coal pile','Fire rune pile','Death rune pile','Magic logs pile'])api.onObjectInteraction(name,{'Take-from':takeResource});
  for(const name of ['Air rune','Earth rune','Fire rune','Water rune','Mind rune'])api.onItemOnObject(name,'Old battered door',runeDoor,{noted:false});
  api.onItemOnObject('Ruby key','Bookcase',ruby,{noted:false});
  api.onItemOnObject('Ruby key','Bed chest',ruby,{noted:false});
  for(const name of ['Weight (1kg)','Weight (2kg)','Weight (5kg)'])api.onItemOnObject(name,'Statue',statue,{noted:false});
  api.onItemAction(item);
  api.onPlayerLogin(login);
};
