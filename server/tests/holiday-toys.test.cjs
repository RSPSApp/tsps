// Build first: node --test tests/holiday-toys.test.cjs
const assert=require('node:assert/strict'),path=require('node:path');
const {test,before}=require('node:test');
const {Server}=require('../dist/Server');Server.installProductionPathResolver();
const {CachePipeline}=require('../dist/game/cache/CachePipeline');
const {PluginManager:PM}=require('../dist/plugins/PluginManager');
const {Player}=require('../dist/game/entity/impl/player/Player');
const {ItemActionPacketListener:Items}=require('../dist/net/packet/impl/ItemActionPacketListener');
const toys=require('../plugins/items/data/holiday-toys.json');
let core,c;
before(async()=>{
 await CachePipeline.initialize(path.resolve(__dirname,'..'));core=PM.getCoreApi();c=core.CacheDefinitions;core.ObjectDefinition.init();
 require('../plugins/world/HolidayRewards.plugin.js').register(PM.createApi('HolidayRewards'));
 require('../plugins/items/HolidayToys.plugin.js').register(PM.createApi('HolidayToys'));
 require('../plugins/items/WhackWeapons.plugin.js').register(PM.createApi('WhackWeapons'));
});
function player(symbol,worn=false){
 const p=new Player(null);p.setUsername('toyqa');p.getSession=()=>({sendClientPacket:()=>true});
 const log={messages:[],anims:[],gfx:[],says:[],sounds:[]};p.sendMessage=m=>log.messages.push(m);
 p.performAnimation=a=>log.anims.push(a.getId());p.performGraphic=g=>log.gfx.push(g.getId());p.forceChat=s=>{log.says.push(s);return p;};
 const sender=p.getPacketSender(),sound=sender.sendSound.bind(sender);sender.sendSound=(id,...r)=>{log.sounds.push(id);return sound(id,...r);};
 const container=worn?p.getEquipment():p.getInventory(),id=c.getObjId(symbol);
 const slot=worn?(c.getItem(id).equipSlot ?? core.Equipment.SHIELD_SLOT):0;
 container.setItem(slot,new core.Item(id,1));return {p,container,slot,log};
}
function click(p,container,slot,option,native=true){
 const id=container.getItems()[slot].getId(),def=c.getItem(id),worn=container===p.getEquipment();
 const clickType=worn?2+Array.from({length:5},(_,i)=>def.params?.get?.(451+i)).indexOf(option):def.inventoryActions.indexOf(option)+1;
 assert.ok(clickType>=1,`${def.name} has ${option}`);
 const inv=native?c.getComponentId('inventory:items'):core.Inventory.INTERFACE_ID;
 return Items.handleAction(p,worn?core.Equipment.INVENTORY_INTERFACE_ID:inv,id,slot,clickType);
}
test('a WWF toy plays its recorded sequence and overhead, and its first play unlocks it at Diango',(t)=>{
 let now=1e9;t.mock.method(Date,'now',()=>now);
 const {p,container,slot,log}=player('wwf_toy_tiger');
 click(p,container,slot,'Play-with');now+=600;click(p,container,slot,'Play-with',false);
 assert.deepEqual(log.anims,[c.getSeqId('human_play_wwf_tiger'),c.getSeqId('human_play_wwf_tiger')]);
 assert.deepEqual(log.says,['Grrrr!'],'the overhead waits 6 ticks, as recorded');
 now+=6*600;click(p,container,slot,'Play-with');assert.equal(log.says.length,2);
 assert.deepEqual(p.getAttribute('holiday-rewards:unlocked'),['wwf_toy_tiger']);
 assert.deepEqual(log.messages,["You've unlocked a holiday item: <col=ef1020>Tiger toy</col>"]);
});
test('marionettes play the shared sequence with their own colour spotanim; the yo-yo sends its sound',()=>{
 const blue=player('win05_marionette_complete_blue_alive');click(blue.p,blue.container,blue.slot,'Bow');
 assert.deepEqual(blue.log.anims,[c.getSeqId('human_marionette_bow')]);assert.deepEqual(blue.log.gfx,[c.getSpotanimId('win05_marionette_bow_blue')]);
 assert.equal(blue.p.getAttribute('holiday-rewards:unlocked')?.length ?? 0,0,'Bow is not the first-use option');
 const yoyo=player('xmas_yoyo');click(yoyo.p,yoyo.container,yoyo.slot,'Crazy');
 assert.deepEqual(yoyo.log.anims,[c.getSeqId('yoyo_advanced')]);assert.deepEqual(yoyo.log.sounds,[2264]);
});
test('the gingerbread shield cycles green, red, blue in the inventory and while worn',()=>{
 const {p,container,slot}=player('xmas19_shield_1');const item=container.getItems()[slot];
 for(const next of ['xmas19_shield_2','xmas19_shield_3','xmas19_shield_1']){click(p,container,slot,'Transform');assert.equal(item.getId(),c.getObjId(next));}
 const worn=player('xmas19_shield_1',true);click(worn.p,worn.container,worn.slot,'Transform');
 assert.equal(worn.container.getItems()[worn.slot].getId(),c.getObjId('xmas19_shield_2'));
});
test('Check rank shows the recorded title line for the current hug count varbit',()=>{
 const {p,container,slot}=player('wreath');const shown=[],typed=[];
 const sender=p.getPacketSender(),send=sender.sendTypedMessage.bind(sender);
 sender.sendTypedMessage=(type,m,...r)=>{typed.push([type,m]);return send(type,m,...r);};
 const dm=p.getDialogueManager(),start=dm.startDialogues.bind(dm);
 dm.startDialogues=chain=>{shown.push(require('node:util').inspect(chain,{depth:6}));return start(chain);};
 click(p,container,slot,'Check rank');
 p.getPacketSender().sendVarbit(c.getVarbitId('summer_trees_hugged'),55);click(p,container,slot,'Check rank');
 assert.match(shown[0],/Your tree hugging title is:<br><col=6f0000>What's a tree\?/);
 assert.deepEqual(typed[0],[115,"Your tree hugging title is: <col=6f0000>What's a tree?"]);
 assert.match(shown[1],/Tree Hugger/);
});
test('every data entry resolves in the active cache and names a real option on its item',()=>{
 const has=(sym,opt)=>{const d=c.getItem(c.getObjId(sym));const worn=Array.from({length:5},(_,i)=>d.params?.get?.(451+i));return d.inventoryActions.includes(opt)||worn.includes(opt);};
 for(const e of toys.animations){
  if(e.seq)assert.notEqual(c.getSeqId(e.seq),null,e.seq);if(e.spotanim)assert.notEqual(c.getSpotanimId(e.spotanim),null,e.spotanim);
  for(const i of e.items)assert.ok(has(i,e.option),`${i} ${e.option}`);
 }
 for(const s of toys.swaps)for(const i of s.cycle)assert.ok(has(i,s.option),`${i} ${s.option}`);
 for(const i of toys.ranks.items)assert.ok(toys.ranks.options.some(o=>has(i,o)),i);
});
test('the Giant easter egg dances in safe places, worn or held, and refuses in the Wilderness',()=>{
 const held=player('easter19_giant_egg');held.p.setLocation(new core.Location(3222,3218,0));click(held.p,held.container,held.slot,'Easter dance');
 assert.deepEqual(held.log.anims,[c.getSeqId('easter19_egg_emote_human')]);assert.deepEqual(held.log.gfx,[c.getSpotanimId('easter19_egg_dance_spot')]);
 const wild=player('easter19_giant_egg',true);wild.p.setLocation(new core.Location(3100,3600,0));
 assert.ok(core.Wilderness.levelAt(3100,3600)>0);click(wild.p,wild.container,wild.slot,'Easter dance');
 assert.deepEqual(wild.log.anims,[]);assert.deepEqual(wild.log.messages,['Perhaps you should play with your egg somewhere safer.']);
 const book=player('easter24_reward_book_easter');book.p.setLocation(new core.Location(3222,3218,0));click(book.p,book.container,book.slot,'Preach');
 assert.deepEqual(book.log.anims,[c.getSeqId('easter24_preach_seq')]);assert.match(book.log.says[0],/^All eggs doth shine glory/);
});
test('a snow globe makes a Snow pile 7 ticks later that lasts 24, one per zone; Take gives 3 snowballs after 2 ticks and delays the skilling timer',(t)=>{
 let now=1e9;t.mock.method(Date,'now',()=>now);
 const Snow=require('../plugins/items/holidaytoys/Snow.HolidayToys.js'),tick=n=>{for(let i=0;i<n;i++)core.TaskManager.process();};
 const {p,container,slot,log}=player('xmas16_snowglobe');
 p.setLocation(new core.Location(3222,3218,0));p.setRegistered(true);
 const delays=[];PM.createApi('SnowTest').onCustomEvent('skills:delay',e=>delays.push(e.ticks));
 click(p,container,slot,'Snow');
 tick(6);assert.equal(Snow._test.piles.size,0,'nothing before the 7th tick');
 tick(1);assert.equal(Snow._test.piles.size,1);assert.ok(log.messages.includes('You made some snow fall!'));
 const [pile]=[...Snow._test.piles];assert.ok(Snow.PILE_IDS.includes(pile.getId()));
 now+=600;click(p,container,slot,'Snow');tick(7);assert.equal(Snow._test.piles.size,1,'one pile per 8x8 zone');
 Snow._test.take({player:p,object:pile});assert.deepEqual(delays,[3]);
 assert.deepEqual(log.sounds,[3287],'making a snowball plays gublinch_make_snowball');
 tick(1);assert.equal(p.getInventory().getAmount(10501),0);tick(1);assert.equal(p.getInventory().getAmount(10501),3,'first batch 2 ticks in');
 tick(3);assert.equal(p.getInventory().getAmount(10501),3);tick(1);assert.equal(p.getInventory().getAmount(10501),6,'then every 4');
 tick(30);assert.equal(Snow._test.piles.size,0,'melted');
 now+=600;click(p,container,slot,'Snow');tick(8);assert.equal(Snow._test.piles.size,1,'a new pile once the zone has been clear');
});

test('a landing plays the snowfall graphic and area sound on the pile tile (rsprox 223/01375: map_anim 1249 height 100, sound_area 3295 range 3)',(t)=>{
 const Snow=require('../plugins/items/holidaytoys/Snow.HolidayToys.js'),tick=n=>{for(let i=0;i<n;i++)core.TaskManager.process();};
 const {p,container,slot}=player('xmas16_snowglobe');
 p.setLocation(new core.Location(3003,3271,0));p.setRegistered(true);
 const gfx=[],sounds=[];
 t.mock.method(core.GameObject.prototype,'performGraphic',function(g){gfx.push([this.getLocation().getX(),this.getLocation().getY(),g.getId(),g.getHeight?.()??g.height]);});
 t.mock.method(core.Sounds,'playAreaSound',o=>sounds.push(o));
 click(p,container,slot,'Snow');
 tick(6);assert.deepEqual([gfx.length,sounds.length],[0,0],'nothing before the landing');
 const before=Snow._test.piles.size;tick(1);assert.equal(Snow._test.piles.size,before+1);
 assert.deepEqual(gfx,[[3003,3271,c.getSpotanimId('gublinch_snow_spell'),100]]);
 assert.equal(c.getSpotanimId('gublinch_snow_spell'),1249);
 assert.equal(sounds.length,1);assert.deepEqual([sounds[0].soundId,sounds[0].x,sounds[0].y,sounds[0].level,sounds[0].radius],[3295,3003,3271,0,3]);
 tick(30);
});
test('Take stops when the player leaves the pile, and snow will not fall on a tile with scenery (the hat says so)',(t)=>{
 let now=2e9;t.mock.method(Date,'now',()=>now);
 const Snow=require('../plugins/items/holidaytoys/Snow.HolidayToys.js'),tick=n=>{for(let i=0;i<n;i++)core.TaskManager.process();};
 const {p,container,slot,log}=player('xmas16_snowglobe');
 p.setLocation(new core.Location(3230,3230,0));p.setRegistered(true);
 click(p,container,slot,'Snow');tick(7);
 const [pile]=[...Snow._test.piles];assert.ok(pile,'a pile fell');
 Snow._test.take({player:p,object:pile});
 tick(1);p.setLocation(new core.Location(3260,3260,0));tick(12);
 assert.equal(p.getInventory().getAmount(10501),0,'nothing from a pile that is out of reach');
 tick(30);
 // A tile that holds scenery: no snow, and the hat refuses with its line, without the Prance.
 const scenery=new core.GameObject(core.ObjectIdentifiers.ALTAR_55,new core.Location(3240,3240,0),10,0,null);
 core.ObjectManager.register(scenery,true);
 const hat=player('xmas16_snowglobe');hat.p.setLocation(new core.Location(3240,3240,0));hat.p.setRegistered(true);
 click(hat.p,hat.container,hat.slot,'Snow');tick(8);
 assert.equal(Snow._test.piles.size,0,'no snow on scenery');
 hat.p.getEquipment().setItem(core.Equipment.HEAD_SLOT,new core.Item(core.ItemIdentifiers.REINDEER_HAT,1));
 click(hat.p,hat.p.getEquipment(),core.Equipment.HEAD_SLOT,'Prance');
 assert.ok(hat.log.messages.includes('This is not an appropriate place to play with your hat!'),hat.log.messages.join(' | '));
 core.ObjectManager.deregister(scenery,true);
});
test('snow will not fall in Soul Wars\' waiting area (Wiki, Snow: Prohibited areas), neither from the hat nor as a landing; just outside it does',(t)=>{
 let now=3e9;t.mock.method(Date,'now',()=>now);
 const Snow=require('../plugins/items/holidaytoys/Snow.HolidayToys.js'),tick=n=>{for(let i=0;i<n;i++)core.TaskManager.process();};
 const SoulCommon=require('../plugins/minigames/soulwars/Common.SoulWars.js'),Lobby=require('../plugins/minigames/soulwars/Lobby.SoulWars.js');
 const swApi=PM.createApi('SoulWars');SoulCommon.init(swApi);Lobby.attachLobby(swApi);
 const [x0,y0,x1,y1]=SoulCommon.data.lobby.waiting;
 const inside=player('xmas16_snowglobe');inside.p.setLocation(new core.Location(x0,y0,0));inside.p.setRegistered(true);
 click(inside.p,inside.container,inside.slot,'Snow');tick(8);
 assert.equal(Snow._test.piles.size,0,'no snow in the waiting area');
 inside.p.getEquipment().setItem(core.Equipment.HEAD_SLOT,new core.Item(core.ItemIdentifiers.REINDEER_HAT,1));
 click(inside.p,inside.p.getEquipment(),core.Equipment.HEAD_SLOT,'Prance');
 assert.ok(inside.log.messages.includes('This is not an appropriate place to play with your hat!'),inside.log.messages.join(' | '));
 assert.equal(inside.log.anims.length,0,'no Prance');
 const outside=player('xmas16_snowglobe');outside.p.setLocation(new core.Location(x0-5,y0,0));outside.p.setRegistered(true);
 click(outside.p,outside.container,outside.slot,'Snow');tick(8);
 assert.equal(Snow._test.piles.size,1,'snow falls just outside the waiting area');
 tick(30);
});
test('a wielded snowball pelts with the recorded throw, and a hit plays the recorded impact (rsprox 229/2392)',(t)=>{
 const Pelt=require('../plugins/items/holidaytoys/Pelt.HolidayToys.js');
 const thrower=player('gublinch_snowball',true),victim=player('gublinch_snowball');
 thrower.p.setLocation(new core.Location(3221,3218,0));victim.p.setLocation(new core.Location(3224,3219,0));
 thrower.p.setRegistered(true);victim.p.setRegistered(true);
 thrower.p.getEquipment().setItem(core.Equipment.WEAPON_SLOT,new core.Item(10501,4));
 const options=[];thrower.p.getPacketSender().sendPlayerOption=(slot,option,priority)=>{options.push([slot,option,priority]);};
 Pelt._test.refresh(thrower.p);
 assert.deepEqual(options,[[5,'Pelt',true]],'outside PvP the throw is the priority player option');
 const shots=[],areas=[],gfx=[];
 t.mock.method(core.Projectile.prototype,'sendProjectile',function(){shots.push({id:this.projectileId,delay:this.delay,speed:this.speed,startHeight:this.startHeight,endHeight:this.endHeight,lock:!!this.lockon,angle:this.angle,progress:this.progress});});
 t.mock.method(core.Sounds,'playAreaSound',o=>areas.push(o));
 t.mock.method(thrower.p.getPacketSender(),'sendGlobalGraphic',(g,at)=>gfx.push([g.getId(),g.getDelay(),at.getX(),at.getY()]));
 t.mock.method(Math,'random',()=>0);
 Pelt._test.throwAt(thrower.p,victim.p);
 assert.deepEqual(thrower.log.anims,[c.getSeqId('gub_xmas_human_snowball_throw')]);
 assert.deepEqual(thrower.log.gfx,[c.getSpotanimId('gub_xmas_2006_snowball_throw_spotanim')]);
 assert.equal(thrower.p.getEquipment().get(core.Equipment.WEAPON_SLOT).getAmount(),3);
 assert.equal(shots.length,1);
 assert.deepEqual([shots[0].id,shots[0].delay,shots[0].speed,shots[0].startHeight,shots[0].endHeight,shots[0].lock,shots[0].angle,shots[0].progress],[861,62,70,15,11,true,15,11]);
 assert.deepEqual(victim.log.anims,[victim.p.getBlockAnim()]);
 assert.equal(victim.p.getBlockAnim(),424);
 assert.deepEqual(areas.map(a=>[a.soundId,a.radius,a.delay??0]),[[2708,5,0],[3292,3,70]]);
 Pelt._test.throwAt(thrower.p,victim.p);
 assert.equal(shots.length,1,'the next throw waits the recorded 5 ticks');
 let cycle=core.World.getProcessCycle();
 const advance=t.mock.method(core.World,'getProcessCycle',()=>cycle);
 thrower.p.getEquipment().setItem(core.Equipment.WEAPON_SLOT,new core.Item(10501,10));
 for(let i=0;i<4;i++){cycle++;Pelt._test.continuePelting(thrower.p);}
 assert.equal(shots.length,1,'still on cooldown at 4 ticks');
 cycle++;Pelt._test.continuePelting(thrower.p);
 assert.equal(shots.length,2,'one Pelt repeats on the 5th tick');
 advance.mock.restore();
});
test('a repeating pelt keeps throwing while the player does nothing, and stops after a walk or another action',(t)=>{
 const Pelt=require('../plugins/items/holidaytoys/Pelt.HolidayToys.js');
 const shots=[];
 t.mock.method(core.Projectile.prototype,'sendProjectile',function(){shots.push(this.projectileId);});
 t.mock.method(core.Sounds,'playAreaSound',()=>{});
 t.mock.method(Math,'random',()=>0);
 let cycle=core.World.getProcessCycle();
 const advance=t.mock.method(core.World,'getProcessCycle',()=>cycle);
 const arm=(thrower,victim)=>{
  thrower.p.setLocation(new core.Location(3221,3218,0));victim.p.setLocation(new core.Location(3224,3219,0));
  thrower.p.setRegistered(true);victim.p.setRegistered(true);
  thrower.p.getEquipment().setItem(core.Equipment.WEAPON_SLOT,new core.Item(10501,10));
  Pelt._test.throwAt(thrower.p,victim.p);
 };
 const waitRepeat=thrower=>{
  for(let i=0;i<5;i++){cycle++;Pelt._test.continuePelting(thrower.p);}
 };
 const idleThrower=player('gublinch_snowball',true),idleVictim=player('gublinch_snowball');
 arm(idleThrower,idleVictim);
 const afterFirst=shots.length;
 waitRepeat(idleThrower);
 assert.equal(shots.length,afterFirst+1,'doing nothing lets the pelt repeat');
 const walker=player('gublinch_snowball',true),walkVictim=player('gublinch_snowball');
 arm(walker,walkVictim);
 const beforeWalk=shots.length;
 PM.emitWalkRoute({player:walker.p,destination:{x:3220,y:3218,z:0},handled:false});
 waitRepeat(walker);
 assert.equal(shots.length,beforeWalk,'a walk stops the repeating pelt');
 Pelt._test.throwAt(walker.p,walkVictim.p);
 waitRepeat(walker);
 assert.equal(shots.length,beforeWalk+2,'a new Pelt starts a new loop after a walk');
 const actor=player('gublinch_snowball',true),actionVictim=player('gublinch_snowball');
 arm(actor,actionVictim);
 const beforeAction=shots.length;
 PM.emitCustomEvent('player:world-input',{player:actor.p,packet:{type:'inventory_action'},handled:false});
 waitRepeat(actor);
 assert.equal(shots.length,beforeAction,'another action stops the repeating pelt');
 const clicker=player('gublinch_snowball',true),clickVictim=player('gublinch_snowball');
 arm(clicker,clickVictim);
 const beforeClick=shots.length;
 PM.emitCustomEvent('player:widget-action',{player:clicker.p,packet:{type:'widget_action'},handled:false});
 waitRepeat(clicker);
 assert.equal(shots.length,beforeClick,'an interface action stops the repeating pelt');
 advance.mock.restore();
});
test('a snowball hit on someone seated on a POH chair skips the flinch but still splashes',(t)=>{
 const Pelt=require('../plugins/items/holidaytoys/Pelt.HolidayToys.js');
 const thrower=player('gublinch_snowball',true),victim=player('gublinch_snowball');
 thrower.p.setLocation(new core.Location(3221,3218,0));victim.p.setLocation(new core.Location(3224,3219,0));
 thrower.p.getEquipment().setItem(core.Equipment.WEAPON_SLOT,new core.Item(10501,4));
 t.mock.method(Math,'random',()=>0);
 Pelt._test.setSittingOnChairCheck(()=>true);
 t.after(()=>Pelt._test.setSittingOnChairCheck(()=>false));
 const gfx=[];victim.p.performGraphic=g=>gfx.push(g.getId());
 Pelt._test.throwAt(thrower.p,victim.p);
 assert.deepEqual(victim.log.anims,[],'no block flinch on a seated chair');
 assert.deepEqual(gfx,[c.getSpotanimId('gub_xmas_2006_snowball_impact_anim')]);
});
test('a snowball hit plays the target\'s own block, including a kiteshield\'s 1156',(t)=>{
 const Pelt=require('../plugins/items/holidaytoys/Pelt.HolidayToys.js');
 const thrower=player('gublinch_snowball',true),victim=player('gublinch_snowball');
 thrower.p.setLocation(new core.Location(3221,3218,0));victim.p.setLocation(new core.Location(3224,3219,0));
 thrower.p.getEquipment().setItem(core.Equipment.WEAPON_SLOT,new core.Item(10501,2));
 require('../plugins/items/ItemDefinitionLoader.plugin.js').register({log(){},onPlayerLogin(){},registerContentEndpoint(){}});
 victim.p.getEquipment().setItem(core.Equipment.SHIELD_SLOT,new core.Item(core.ItemIdentifiers.BRONZE_KITESHIELD,1));
 assert.equal(victim.p.getBlockAnim(),1156);
 t.mock.method(Math,'random',()=>0);
 Pelt._test.throwAt(thrower.p,victim.p);
 assert.deepEqual(victim.log.anims,[1156]);
});
test('a missed snowball uses the recorded unlocked projectile, tile splash and landing sound beside the target',(t)=>{
 const Pelt=require('../plugins/items/holidaytoys/Pelt.HolidayToys.js');
 const thrower=player('gublinch_snowball',true),victim=player('gublinch_snowball');
 thrower.p.setLocation(new core.Location(3229,3218,0));victim.p.setLocation(new core.Location(3237,3223,0));
 thrower.p.getEquipment().setItem(core.Equipment.WEAPON_SLOT,new core.Item(10501,2));
 const shots=[],areas=[],gfx=[];
 t.mock.method(core.Projectile.prototype,'sendProjectile',function(){shots.push([this.projectileId,this.delay,this.speed,this.startHeight,this.endHeight,this.lockon==null,this.end.getX(),this.end.getY()]);});
 t.mock.method(core.Sounds,'playAreaSound',o=>areas.push([o.soundId,o.radius,o.delay??0,o.x,o.y]));
 thrower.p.getPacketSender().sendGlobalGraphic=(g,at)=>gfx.push([g.getId(),g.getDelay(),at.getX(),at.getY()]);
 t.mock.method(Math,'random',()=>0.99);
 Pelt._test.throwAt(thrower.p,victim.p);
 const landX=gfx[0][2],landY=gfx[0][3];
 const dx=Math.abs(landX-3237),dy=Math.abs(landY-3223);
 assert.ok(dx<=1&&dy<=1&&(dx+dy)>0,'a miss lands on one of the eight tiles beside the target');
 const flight=40+10*Math.max(Math.abs(landX-3229),Math.abs(landY-3218));
 assert.deepEqual(shots,[[861,62,flight,16,0,true,landX,landY]]);
 assert.deepEqual(gfx,[[858,flight,landX,landY]]);
 assert.deepEqual(areas,[[2708,5,0,3229,3218],[3295,3,flight,landX,landY]]);
 assert.deepEqual(victim.log.anims,[]);
});
test('slot 5 stays Recruit until a snowball is wielded, Recruit returns after the last ball, and Whack and Pelt do not overwrite each other',(t)=>{
 const Pelt=require('../plugins/items/holidaytoys/Pelt.HolidayToys.js');
 const fresh=player('gublinch_snowball');
 const login=[];
 fresh.p.getPacketSender().sendPlayerOption=(slot,option,priority)=>{login.push([slot,option,priority]);};
 Pelt._test.refresh(fresh.p);
 PM.emitCustomEvent('player:bootstrap-complete',{player:fresh.p});
 assert.deepEqual(login,[],'a login with nothing wielded leaves Recruit alone');
 const thrower=player('gublinch_snowball',true);
 thrower.p.setLocation(new core.Location(3221,3218,0));
 const victim=player('gublinch_snowball');
 victim.p.setLocation(new core.Location(3224,3219,0));
 thrower.p.setRegistered(true);victim.p.setRegistered(true);
 const options=[];
 thrower.p.getPacketSender().sendPlayerOption=(slot,option,priority)=>{options.push([slot,option,priority]);};
 thrower.p.getEquipment().setItem(core.Equipment.WEAPON_SLOT,new core.Item(10501,1));
 Pelt._test.refresh(thrower.p);
 assert.deepEqual(options,[[5,'Pelt',true]]);
 t.mock.method(Math,'random',()=>0);
 t.mock.method(core.Projectile.prototype,'sendProjectile',()=>{});
 t.mock.method(core.Sounds,'playAreaSound',()=>{});
 Pelt._test.throwAt(thrower.p,victim.p);
 assert.equal(thrower.p.getEquipment().get(core.Equipment.WEAPON_SLOT)?.getAmount?.()??0,0);
 assert.deepEqual(options.at(-1),[5,'Recruit',false],'the last snowball puts Recruit back');
 const swap=player('gublinch_snowball');
 const swapOpts=[];
 swap.p.getPacketSender().sendPlayerOption=(slot,option)=>{if(slot===5)swapOpts.push(option);};
 const wear=(id,amount=1)=>{
  swap.p.getEquipment().setItem(core.Equipment.WEAPON_SLOT,new core.Item(id,amount));
  PM.emitCustomEvent('equipment:changed',{player:swap.p});
 };
 wear(core.ItemIdentifiers.RUBBER_CHICKEN);
 assert.equal(swapOpts.at(-1),'Whack');
 wear(10501,3);
 assert.equal(swapOpts.at(-1),'Pelt','chicken to snowball leaves Pelt, not Recruit');
 wear(core.ItemIdentifiers.RUBBER_CHICKEN);
 assert.equal(swapOpts.at(-1),'Whack','snowball to chicken leaves Whack, not Recruit');
 wear(-1,0);
 assert.equal(swapOpts.at(-1),'Recruit');
});
test('a second bootstrap with the same snowballs equipped sends Pelt again on slot 5',()=>{
 const thrower=player('gublinch_snowball',true);
 thrower.p.setRegistered(true);
 thrower.p.getEquipment().setItem(core.Equipment.WEAPON_SLOT,new core.Item(10501,4));
 const options=[];
 thrower.p.getPacketSender().sendPlayerOption=(slot,option,priority)=>{options.push([slot,option,priority]);};
 PM.emitCustomEvent('player:bootstrap-complete',{player:thrower.p});
 assert.deepEqual(options.at(-1),[5,'Pelt',true],'the first gameframe gets Pelt');
 options.length=0;
 PM.emitCustomEvent('player:bootstrap-complete',{player:thrower.p});
 assert.deepEqual(options,[[5,'Pelt',true]],'a second bootstrap resends Pelt while the same snowballs stay equipped');
});
test('every colour of toy horsey plays its sequence with the Wiki overhead (#783)',()=>{
 for(const colour of ['black','brown','grey','white']){
  const {p,container,slot,log}=player(`horsey_${colour}`);
  click(p,container,slot,'Play-with');
  assert.deepEqual(log.anims,[c.getSeqId(`human_playhorsey_${colour}`)],colour);
  assert.deepEqual(log.says,['Just say neigh to gambling!'],colour);
 }
});
