const assert = require('node:assert/strict');
const {test} = require('node:test');
const {Server} = require('../dist/Server');
Server.installProductionPathResolver();
const {ArceuusThralls} = require('../dist/game/content/combat/magic/ArceuusThralls');
const {ArceuusSpells} = require('../dist/game/content/combat/magic/ArceuusSpells');
const {World} = require('../dist/game/World');
const {NPC} = require('../dist/game/entity/impl/npc/NPC');
const {Location} = require('../dist/game/model/Location');
const {Skill} = require('../dist/game/model/Skill');
const {MagicSpellbook} = require('../dist/game/model/MagicSpellbook');
const {TaskManager} = require('../dist/game/task/TaskManager');
const {Combat} = require('../dist/game/content/combat/Combat');
const {HitDamage} = require('../dist/game/content/combat/hit/HitDamage');
const {HitMask} = require('../dist/game/content/combat/hit/HitMask');
const {PluginManager} = require('../dist/plugins/PluginManager');
const Rewards = require('../plugins/achievements/combatachievements/Rewards.CombatAchievements');
const Progress = require('../plugins/achievements/combatachievements/Progress.CombatAchievements');
const Slayer = require('../plugins/skills/slayer/Equipment.Slayer');
const {CacheDefinitions} = require('../dist/game/cache/CacheDefinitions');
const CHATBOX_TRANSPARENCY = 4608;

function fixture(t,{magic=99,hp=100,claimed=false,name='Goblin',id=-1,attackHook=null,book='worn',bookId=25818}={}) {
  const tasks=[],actors=[],shown=[],attributes=new Map(),runes=new Map([[558,100],[556,100],[560,100],[557,100],[565,100],[554,100],[564,100]]);
  const p={magic,prayer:100,registered:true,messages:[],transparent:0,animations:[],graphics:[],isNpc:()=>false,isPlayer:()=>true,isRegistered:()=>p.registered,
    performAnimation:animation=>p.animations.push(animation.getId()),performGraphic:graphic=>p.graphics.push(graphic.getId()),
    getLocation:()=>new Location(3200,3200,0),getAttribute:k=>attributes.get(k),setAttribute:(k,v)=>attributes.set(k,v),
    getPacketSender:()=>({sendVarbit(){},getVarbit:id=>(id===CHATBOX_TRANSPARENCY?p.transparent:0)}),sendMessage:m=>p.messages.push(m),getSpellbook:()=>MagicSpellbook.ARCEUUS,
    getEquipment:()=>({contains:id=>book==='worn'&&id===bookId,containsAllItem:()=>true}),
    getInventory:()=>({contains:id=>book==='inventory'&&id===bookId,getAmount:id=>runes.get(id)??0,deletes:item=>runes.set(item.getId(),runes.get(item.getId())-item.getAmount())}),
    getSkillManager:()=>({getCurrentLevel:s=>s===Skill.PRAYER?p.prayer:p.magic,
      decreaseCurrentLevel:(_s,n)=>{p.prayer-=n;},addExperiences(){}}),
    getCombat:()=>({getTarget:()=>target,getAttacker:()=>null,reset(){},setCastSpell(){},noteRecordedIn(){}})};
  const target={hp,registered:true,getId:()=>id,getDefinition:()=>({getName:()=>name}),isNpc:()=>true,isPlayer:()=>false,isRegistered:()=>target.registered,isUntargetable:()=>false,
    getHitpoints:()=>target.hp,getSize:()=>1,getLocation:()=>new Location(3203,3200,0),
    // Match Mobile's pre-healing applied-damage bookkeeping.
    decrementHealth:hit=>{hit.setDamage(Math.min(hit.getDamage(),Math.max(0,target.hp)));hit.setHealthLost(hit.getDamage());target.hp-=hit.getDamage();return hit;},
    addTickHit:hit=>shown.push(hit.getDamage()),getCombat:()=>combat};
  const combat=new Combat(target);
  const thrallAnimations=[];
  t.mock.method(NPC,'create',()=>{
    const attrs=new Map(),movement={reset(){},setPursuitCheckpoint(){}};
    const a={registered:true,following:null,graphics:[],isRegistered:()=>a.registered,getLocation:()=>p.getLocation(),getSize:()=>1,
      performGraphic:graphic=>a.graphics.push(graphic.getId()),
      setOwner(){},setPet(){},setFlag(){},setUntargetable(){},setFollowing:v=>{a.following=v;},getFollowing:()=>a.following,
      getAttribute:k=>attrs.get(k),setAttribute:(k,v)=>attrs.set(k,v),getInteractingMobile:()=>target,setMobileInteraction(){},
      getMovementQueue:()=>movement,calculateDistance:()=>3,getAttackAnim:()=>1,performAnimation:()=>thrallAnimations.push(World.getProcessCycle())};
    actors.push(a);return a;
  });
  t.mock.method(CacheDefinitions,'getVarbitId',name=>(name==='chatbox_transparency'?CHATBOX_TRANSPARENCY:null));
  t.mock.method(TaskManager,'submit',task=>{task.setRunning(true);tasks.push(task);});
  const hooks=new Map();
  Rewards({core:{},onBeforeNpcInteraction(){},onPlayerLogout(){},onNpcDialogueVariant(){},onNpcDialogueCondition(){},onItemAction(){},onCustomEvent:(name,fn)=>hooks.set(name,fn)});
  // The Slayer plugin attached as the server does: it cancels the thrall's attack on its thrall-immune monsters.
  Slayer.attach({onCombatHitRoll(){},registerIncomingDamageModifier(){},onCombatHitResolved(){},onPlayerDealtDamage(){},onNpcHitModify(){},onCustomEvent:(name,fn)=>hooks.set(name,fn)});
  if(attackHook)hooks.set('magic:thrall-attack',attackHook);
  t.mock.method(PluginManager,'emitCustomEvent',(name,event)=>hooks.get(name)?.(event));
  if(claimed)Progress.setClaimed(p,{tier:5,index:4});
  const step=(n=1,apply=true)=>{for(let i=0;i<n;i++){World.processCycle++;for(const task of tasks)if(task.isRunning())task.tick();if(apply)combat.getHitQueue().process(World.getProcessCycle());}};
  const credit=()=>combat.damageMap?.get(p)?.getDamage()??0;
  return {p,target,tasks,actors,shown,runes,step,credit,queue:combat.getHitQueue(),attributes,thrallAnimations};
}

test('all three thrall tiers roll inclusive zero, intermediate and maximum hits at four-tick intervals',t=>{
  for(const max of [1,2,3])for(const random of [0,0.5,0.999999]){
    const f=fixture(t);t.mock.method(Math,'random',()=>random);
    ArceuusThralls.summon(f.p,10880,0,max,6);
    f.step(3);assert.deepEqual(f.shown,[]);
    f.step();const damage=Math.floor(random*(max+1));
    assert.deepEqual(f.shown,[damage]);assert.equal(f.credit(),damage);
    f.step(4);assert.deepEqual(f.shown,[damage,damage]);
  }
});

// Wiki (Thrall): "Thralls will no longer deal damage to kurasks and turoths"; Vyrewatch Sentinels are immune too.
// Cave kraken: its infobox lists Thralls as immune; the Kraken boss's says not immune.
test('a thrall deals no damage to a kurask, a turoth, a Vyrewatch Sentinel or a cave kraken',t=>{
  for(const name of ['Kurask','Turoth','Vyrewatch Sentinel','Cave kraken']){
    const f=fixture(t,{name});t.mock.method(Math,'random',()=>0.999999);
    ArceuusThralls.summon(f.p,10880,0,3,6);f.step(8);
    assert.deepEqual(f.shown,[],name);assert.equal(f.target.hp,100,name);
  }
});

// Wiki (Vyrewatch infobox, immunethrall): Yes for the level 87, 110, 120 and 125 forms, No for level 105.
test('a thrall deals no damage to the level 87, 110, 120 and 125 Vyrewatch, and still hits the level 105',t=>{
  for(const id of [8252,3710,3711,3712,3763]){
    const f=fixture(t,{name:'Vyrewatch',id});t.mock.method(Math,'random',()=>0.999999);
    ArceuusThralls.summon(f.p,10880,0,3,6);f.step(8);
    assert.deepEqual(f.shown,[],String(id));assert.equal(f.target.hp,100,String(id));
  }
  for(const id of [3709,8300,9735]){
    const f=fixture(t,{name:'Vyrewatch',id});t.mock.method(Math,'random',()=>0.999999);
    ArceuusThralls.summon(f.p,10880,0,3,6);f.step(4);
    assert.ok(f.shown.length>0&&f.shown[0]>0,String(id));assert.ok(f.target.hp<100,String(id));
  }
});

// The superiors share the kurask's and turoth's weapon rule, but the Wiki lists no thrall immunity for them.
test('a thrall still hits a King kurask, a Spiked Turoth and the Kraken boss',t=>{
  for(const name of ['King kurask','Spiked Turoth','Kraken']){
    const f=fixture(t,{name});t.mock.method(Math,'random',()=>0.999999);
    ArceuusThralls.summon(f.p,10880,0,3,6);f.step(4);
    assert.ok(f.shown.length>0&&f.shown[0]>0,name);assert.ok(f.target.hp<100,name);
  }
});

// The immunity is content's: core only respects the cancel flag. The thrall still attacks, but no hit is queued (a max
// hit of 0 would still queue and show a 0).
test('a cancelled thrall attack still animates but queues no hit',t=>{
  const seen=[];
  const f=fixture(t,{attackHook:event=>{seen.push(event.target);event.cancelled=true;}});t.mock.method(Math,'random',()=>0.999999);
  ArceuusThralls.summon(f.p,10880,0,3,6);f.step(8);
  assert.equal(seen.length,2,'asked on each of the two attacks');assert.equal(seen[0],f.target);
  assert.equal(f.thrallAnimations.length,2,'the thrall still attacks');
  assert.deepEqual(f.shown,[]);assert.equal(f.target.hp,100);assert.equal(f.credit(),0);
});

test('thrall ownership credits only applied queued damage, including overkill and cancelled impacts',t=>{
  const f=fixture(t,{hp:1});t.mock.method(Math,'random',()=>0.999999);
  ArceuusThralls.summon(f.p,10880,0,3,6);f.step(4,false);
  assert.equal(f.credit(),0,'a launch has not dealt damage');
  f.queue.process(World.getProcessCycle());assert.equal(f.target.hp,0);assert.equal(f.credit(),1);
  assert.equal(f.queue.getLastAppliedHit().getSource(),f.p);
  const cancelled=fixture(t);ArceuusThralls.summon(cancelled.p,10880,0,3,6);cancelled.step(4,false);
  cancelled.queue.clear();cancelled.queue.process(World.getProcessCycle());assert.equal(cancelled.credit(),0);
  const dead=fixture(t,{hp:1});
  dead.queue.addPendingDamage([new HitDamage(1,HitMask.RED)]);
  ArceuusThralls.summon(dead.p,10880,0,3,6);dead.step(4,false);
  dead.queue.process(World.getProcessCycle());assert.equal(dead.credit(),0,'an earlier lethal hit leaves no thrall damage');
  const removed=fixture(t);ArceuusThralls.summon(removed.p,10880,0,3,6);removed.step(4,false);
  removed.target.registered=false;removed.queue.process(World.getProcessCycle());assert.equal(removed.credit(),0);
});

test('all resurrection spells share a ten-second cooldown and rejection spends no runes or prayer',t=>{
  const f=fixture(t);World.processCycle=100;
  let wallClock=100000;t.mock.method(Date,'now',()=>wallClock);
  const spells=['lesser ghost','superior ghost','greater ghost','lesser skeleton','superior skeleton','greater skeleton','lesser zombie','superior zombie','greater zombie'];
  ArceuusSpells.handleSpell(f.p,`Resurrect ${spells[0]}`);
  assert.deepEqual(f.p.animations,[8973]);
  assert.deepEqual(f.p.graphics,[1873]);
  assert.deepEqual(f.actors[0].graphics,[1903]);
  const initialDeadline=f.attributes.get('arceuus:thrall-until');
  // Upstream 3bbf1cc8e uses whole ticks; the older installed integration uses
  // milliseconds. Validate either exact ten-second protocol, never infer an
  // arbitrary duration from the implementation's own deadline.
  assert.ok(initialDeadline===117 || initialDeadline===110000,`unexpected cooldown ${initialDeadline}`);
  const tickClock=initialDeadline===117,period=tickClock?17:10000;
  const now=()=>tickClock?World.getProcessCycle():wallClock;
  const advanceTo=value=>{if(tickClock)World.processCycle=value;else wallClock=value;};
  for(let i=1;i<=spells.length;i++){
    const spell=spells[i%spells.length];
    const until=f.attributes.get('arceuus:thrall-until'),runes=[...f.runes],prayer=f.p.prayer;
    assert.equal(until,now()+period);
    for(const at of [now(),until-1]){
      advanceTo(at);ArceuusSpells.handleSpell(f.p,`Resurrect ${spell}`);
      assert.deepEqual([...f.runes],runes);assert.equal(f.p.prayer,prayer);assert.equal(f.actors.length,i);
    }
    advanceTo(until);ArceuusSpells.handleSpell(f.p,`Resurrect ${spell}`);
    assert.equal(f.actors.length,i+1);assert.equal(f.p.prayer,prayer-(i%3+1)*2);
    assert.equal(f.attributes.get('arceuus:thrall-until'),until+period);
  }
});

// Wiki (Book of the Dead; Resurrection spells): the book is needed "equipped or in the player's inventory" (issue 6194).
test('resurrection spells cast with the Book of the Dead worn or in the inventory, and refuse without it',t=>{
  // 26551: the leagues' Arcane grimoire "acts as a Book of the Dead" (Wiki).
  for(const bookId of [25818,26551])for(const book of ['worn','inventory']){
    const f=fixture(t,{book,bookId});World.processCycle=100;
    ArceuusSpells.handleSpell(f.p,'Resurrect lesser ghost');
    assert.equal(f.actors.length,1,book);assert.equal(f.p.prayer,98,book);assert.deepEqual(f.p.messages,[],book);
  }
  const f=fixture(t,{book:'none'});World.processCycle=100;const runes=[...f.runes];
  ArceuusSpells.handleSpell(f.p,'Resurrect lesser ghost');
  assert.equal(f.actors.length,0);assert.equal(f.p.prayer,100);assert.deepEqual([...f.runes],runes);
  assert.deepEqual(f.p.messages,['You need the Book of the dead and enough Prayer points to summon that Thrall.']);
});

test('only claimed Master rewards double the current-Magic duration, snapshotted for each summon',t=>{
  const unclaimed=fixture(t,{magic:10});
  unclaimed.attributes.set('combat-achievements:completed',Array(21).fill(-1));
  ArceuusThralls.summon(unclaimed.p,10880,0,3,6);unclaimed.p.magic=99;
  unclaimed.step(9);assert.ok(unclaimed.attributes.get('arceuus:thrall'));
  unclaimed.step();assert.equal(unclaimed.attributes.get('arceuus:thrall'),null);
  const claimed=fixture(t,{magic:10,claimed:true});
  ArceuusThralls.summon(claimed.p,10880,0,3,6);claimed.p.magic=1;
  claimed.step(19);assert.ok(claimed.attributes.get('arceuus:thrall'));
  claimed.step();assert.equal(claimed.attributes.get('arceuus:thrall'),null);
});

test('replacement and logout stop their owned thrall task without clearing a newer summon',t=>{
  const f=fixture(t,{magic:20});ArceuusThralls.summon(f.p,10880,0,3,6);
  const old=f.actors[0];ArceuusThralls.summon(f.p,10883,0,3,6);
  f.step();assert.equal(f.tasks[0].isRunning(),false);assert.equal(f.attributes.get('arceuus:thrall'),f.actors[1]);
  assert.ok(World.getRemoveNPCQueue().includes(old));
  f.p.registered=false;f.step();assert.equal(f.tasks[1].isRunning(),false);assert.equal(f.attributes.get('arceuus:thrall'),null);
});

test('the duration query has a current-Magic default when the reward plugin is absent',t=>{
  const f=fixture(t,{magic:12,claimed:true});t.mock.method(PluginManager,'emitCustomEvent',()=>{});
  ArceuusThralls.summon(f.p,10880,0,3,6);
  f.step(11);assert.ok(f.attributes.get('arceuus:thrall'));
  f.step();assert.equal(f.attributes.get('arceuus:thrall'),null);
});

// rsprox captures 227/1000586.txt tick 845: a second click in the tick of a cast is refused with this line.
test('a resurrection cast during the cooldown is refused with live\'s message',t=>{
  const f=fixture(t);World.processCycle=100;t.mock.method(Date,'now',()=>100000);
  ArceuusSpells.handleSpell(f.p,'Resurrect greater ghost');
  assert.deepEqual(f.p.messages,[]);
  ArceuusSpells.handleSpell(f.p,'Resurrect lesser skeleton');
  assert.deepEqual(f.p.messages,['You can only cast resurrection spells every 10 seconds.']);
  assert.equal(f.actors.length,1);
});

// rsprox captures 227/1000586.txt, 1000487.txt, 1000456.txt: the resurrect line five ticks after every cast,
// the grave line when the thrall runs out; ef0083 opaque, ff289d transparent (227/01756.txt, 232/03153.txt).
test('a thrall announces itself five ticks after the cast and its return to the grave when it runs out',t=>{
  for(const [spell,name] of [['greater ghost','greater ghostly'],['superior skeleton','superior skeletal'],['lesser zombie','lesser zombified']]){
    const f=fixture(t);f.p.getCombat=()=>({getTarget:()=>null,getAttacker:()=>null,reset(){},setCastSpell(){},noteRecordedIn(){}});World.processCycle=100;t.mock.method(Date,'now',()=>100000);
    ArceuusSpells.handleSpell(f.p,`Resurrect ${spell}`);
    f.step(4);assert.deepEqual(f.p.messages,[],spell);
    f.step();assert.deepEqual(f.p.messages,[`<col=ef0083>You resurrect a ${name} thrall.</col>`],spell);
    f.step(93);assert.equal(f.p.messages.length,1,spell);assert.ok(f.attributes.get('arceuus:thrall'));
    f.step();assert.equal(f.attributes.get('arceuus:thrall'),null);assert.ok(World.getRemoveNPCQueue().includes(f.actors[0]));
    assert.equal(f.p.messages.length,1,'the grave line comes the tick after the removal');
    f.step();assert.deepEqual(f.p.messages.slice(1),[`<col=ef0083>Your ${name} thrall returns to the grave.</col>`],spell);
    f.step(5);assert.equal(f.p.messages.length,2,spell);
  }
  const transparent=fixture(t);transparent.p.transparent=1;World.processCycle=100;
  ArceuusSpells.handleSpell(transparent.p,'Resurrect greater ghost');transparent.step(100);
  assert.deepEqual(transparent.p.messages,['<col=ff289d>You resurrect a greater ghostly thrall.</col>','<col=ff289d>Your greater ghostly thrall returns to the grave.</col>']);
});

// rsprox captures 235/03414.txt t2831, 227/1000586.txt t4941: a recast over a live thrall says the old one
// returned to the grave in the cast tick.
test('a recast over a live thrall sends its grave line at once; a logout sends none',t=>{
  const f=fixture(t,{magic:20});
  f.p.getCombat=()=>({getTarget:()=>null,getAttacker:()=>null,reset(){},setCastSpell(){},noteRecordedIn(){}});
  ArceuusThralls.summon(f.p,10880,6,3,6,{rise:1,impact:1,kind:'ghostly'});
  f.step(10);f.p.messages.length=0;
  ArceuusThralls.summon(f.p,10883,4,3,6,{rise:1,impact:1,kind:'skeletal'});
  assert.deepEqual(f.p.messages,['<col=ef0083>Your greater ghostly thrall returns to the grave.</col>']);
  f.step(30);
  assert.deepEqual(f.p.messages.filter(m=>m.includes('grave')),['<col=ef0083>Your greater ghostly thrall returns to the grave.</col>',
    '<col=ef0083>Your superior skeletal thrall returns to the grave.</col>'],'the replacement runs out on its own later');
  const g=fixture(t,{magic:20});
  ArceuusThralls.summon(g.p,10880,6,3,6,{rise:1,impact:1,kind:'ghostly'});
  g.p.registered=false;g.step(25);
  assert.deepEqual(g.p.messages.filter(m=>m.includes('grave')),[]);
});

// rsprox 227/910489.txt: a greater ghostly thrall raised at t6505 is deleted with the owner's respawn at t6508
// and no grave line follows for the rest of the recording.
test('a death dismisses the thrall at once and no grave line follows, then or at its old expiry',t=>{
  const f=fixture(t,{magic:20});
  f.p.getCombat=()=>({getTarget:()=>null,getAttacker:()=>null,reset(){},setCastSpell(){},noteRecordedIn(){}});
  ArceuusThralls.summon(f.p,10880,6,3,6,{rise:1,impact:1,kind:'ghostly'});
  f.step(10);
  const removals=()=>World.getRemoveNPCQueue().filter(npc=>npc===f.actors[0]).length;
  const before=removals();
  ArceuusThralls.dismiss(f.p);
  assert.equal(f.attributes.get('arceuus:thrall'),null);
  assert.equal(removals(),before+1);
  f.step(30);
  assert.equal(removals(),before+1,'the thrall task does not queue it a second time');
  assert.deepEqual(f.p.messages.filter(m=>m.includes('grave')),[]);
  assert.equal(f.tasks[0].isRunning(),false);
  ArceuusThralls.dismiss(f.p);
  assert.equal(removals(),before+1,'a second death with no thrall does nothing');
});

test('a real player death dismisses the thrall in the respawn tick, with no grave line',async t=>{
  const path=require('node:path');
  await require('../dist/game/cache/CachePipeline').CachePipeline.initialize(path.resolve(__dirname,'..'));
  const {Player}=require('../dist/game/entity/impl/player/Player');
  const {PlayerDeathTask}=require('../dist/game/task/impl/PlayerDeath');
  const {GameConstants}=require('../dist/game/GameConstants');
  const p=new Player(null);
  const sender=new Proxy({},{get:()=>()=>sender});
  const messages=[];
  t.mock.method(p,'getPacketSender',()=>sender);
  t.mock.method(p,'sendMessage',m=>messages.push(m));
  p.setUsername('thrall-death');
  t.mock.method(PluginManager,'emitShouldDropItemsOnDeath',()=>false);
  t.mock.method(GameConstants.PLAYER_PERSISTENCE,'requestSave',()=>{});
  const thrall={registered:true,isRegistered:()=>thrall.registered};
  p.setAttribute('arceuus:thrall',thrall);
  const task=new PlayerDeathTask(p);
  for(let tick=0;tick<4;tick++)task.execute();
  assert.equal(p.getAttribute('arceuus:thrall'),thrall,'the thrall stays through the death animation');
  task.execute();
  assert.equal(p.getAttribute('arceuus:thrall'),null);
  assert.ok(World.getRemoveNPCQueue().includes(thrall));
  assert.deepEqual(messages.filter(m=>m.includes('grave')),[]);
});
