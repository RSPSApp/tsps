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
const BuffTimers = require('../plugins/interface/BuffTimers.plugin');
const {CacheDefinitions} = require('../dist/game/cache/CacheDefinitions');
const {RegionManager} = require('../dist/game/collision/RegionManager');
const CHATBOX_TRANSPARENCY = 4608;
// The cache's ids for arceuus_resurrection_cooldown and arceuus_resurrection_active; the fixture
// mocks getVarbitId, so the file needs no cache of its own.
const RESURRECTION_COOLDOWN = 12290;
const RESURRECTION_ACTIVE = 12413;

function fixture(t,{magic=99,hp=100,claimed=false,name='Goblin',id=-1,attackHook=null,book='worn',bookId=25818,privateArea=null}={}) {
  const tasks=[],actors=[],shown=[],varbits=[],bodies=[],attributes=new Map(),runes=new Map([[558,100],[556,100],[560,100],[557,100],[565,100],[554,100],[564,100]]);
  const p={magic,prayer:100,hitpoints:100,registered:true,messages:[],transparent:0,animations:[],graphics:[],isNpc:()=>false,isPlayer:()=>true,isRegistered:()=>p.registered,
    performAnimation:animation=>p.animations.push(animation.getId()),performGraphic:graphic=>p.graphics.push(graphic.getId()),
    getLocation:()=>new Location(3200,3200,0),getAttribute:k=>attributes.get(k),setAttribute:(k,v)=>attributes.set(k,v),
    getPrivateArea:()=>privateArea,
    getPacketSender:()=>({sendVarbit:(id,value)=>varbits.push([id,value]),sendConfig(){},sendSoundEffect(){},getVarbit:id=>(id===CHATBOX_TRANSPARENCY?p.transparent:0)}),sendMessage:m=>p.messages.push(m),getSpellbook:()=>MagicSpellbook.ARCEUUS,
    getEquipment:()=>({contains:id=>book==='worn'&&id===bookId,containsAllItem:()=>true}),
    getInventory:()=>({contains:id=>book==='inventory'&&id===bookId,getAmount:id=>runes.get(id)??0,deletes:item=>runes.set(item.getId(),runes.get(item.getId())-item.getAmount())}),
    getHitpoints:()=>p.hitpoints,
    getSkillManager:()=>({getCurrentLevel:s=>s===Skill.PRAYER?p.prayer:p.magic,
      decreaseCurrentLevel:(_s,n)=>{p.prayer-=n;},addExperiences(){}}),
    getCombat:()=>({getTarget:()=>target,getAttacker:()=>null,reset(){},setCastSpell(){},noteRecordedIn(){}})};
  const target={hp,registered:true,getId:()=>id,getDefinition:()=>({getName:()=>name}),isNpc:()=>true,getAsNpc:()=>target,isPlayer:()=>false,isRegistered:()=>target.registered,isUntargetable:()=>target.untargetable===true,
    getHitpoints:()=>target.hp,getSize:()=>1,getLocation:()=>new Location(3203,3200,0),
    // Match Mobile's pre-healing applied-damage bookkeeping.
    decrementHealth:hit=>{hit.setDamage(Math.min(hit.getDamage(),Math.max(0,target.hp)));hit.setHealthLost(hit.getDamage());target.hp-=hit.getDamage();return hit;},
    addTickHit:hit=>shown.push(hit.getDamage()),getCombat:()=>combat};
  const combat=new Combat(target);
  const thrallAnimations=[];
  t.mock.method(NPC,'create',(id,spawn)=>{
    const attrs=new Map(),movement={reset(){},setPursuitCheckpoint(){}};
    const a={registered:true,following:null,interaction:null,graphics:[],spawn,isRegistered:()=>a.registered,getLocation:()=>p.getLocation(),getSize:()=>1,getPrivateArea:()=>null,
      performGraphic:graphic=>a.graphics.push(graphic.getId()),
      setOwner(){},setPet(){},setFlag(){},setUntargetable(){},setFollowing:v=>{a.following=v;},getFollowing:()=>a.following,
      getAttribute:k=>attrs.get(k),setAttribute:(k,v)=>attrs.set(k,v),
      setMobileInteraction:v=>{a.interaction=v;},getInteractingMobile:()=>a.interaction,
      getMovementQueue:()=>movement,calculateDistance:()=>3,getAttackAnim:()=>1,performAnimation:()=>thrallAnimations.push(World.getProcessCycle())};
    actors.push(a);return a;
  });
  t.mock.method(CacheDefinitions,'getVarbitId',name=>name==='chatbox_transparency'?CHATBOX_TRANSPARENCY
    :name==='arceuus_resurrection_cooldown'?RESURRECTION_COOLDOWN
    :name==='arceuus_resurrection_active'?RESURRECTION_ACTIVE:null);
  // The spawn-tile check asks the world what stands around the caster: the test answers.
  t.mock.method(RegionManager,'blocked',()=>false);
  t.mock.method(World,'getNpcsNear',()=>bodies.slice());
  t.mock.method(TaskManager,'submit',task=>{task.setRunning(true);tasks.push(task);});
  const hooks=new Map();
  Rewards({core:{},onBeforeNpcInteraction(){},onPlayerLogout(){},onNpcDialogueVariant(){},onNpcDialogueCondition(){},onItemAction(){},onCustomEvent:(name,fn)=>hooks.set(name,fn)});
  // The Slayer plugin attached as the server does: it cancels the thrall's attack on its thrall-immune monsters.
  Slayer.attach({onCombatHitRoll(){},registerIncomingDamageModifier(){},onCombatHitResolved(){},onPlayerDealtDamage(){},onNpcHitModify(){},onCustomEvent:(name,fn)=>hooks.set(name,fn)});
  if(attackHook)hooks.set('magic:thrall-attack',attackHook);
  t.mock.method(PluginManager,'emitCustomEvent',(name,event)=>hooks.get(name)?.(event));
  if(claimed)Progress.setClaimed(p,{tier:5,index:4});
  // The buff bar owns arceuus_resurrection_cooldown and arceuus_resurrection_active; the thrall only
  // sets the state it reads, so the tests drive its own per-tick sync.
  const buffTick=()=>BuffTimers._test.sync(p);
  BuffTimers.register({core:{World:{getProcessCycle:()=>World.getProcessCycle()}},emitCustomEvent(){},
    onPlayerLogin(){},onPlayerProcess(){},onPlayerLogout(){}});
  // A snapshot, as TaskManager.process: a task submitted mid-step (the travel hit) first runs next tick.
  const step=(n=1,apply=true)=>{for(let i=0;i<n;i++){World.processCycle++;for(const task of [...tasks])if(task.isRunning())task.tick();if(apply)combat.getHitQueue().process(World.getProcessCycle());buffTick();}};
  const credit=()=>combat.damageMap?.get(p)?.getDamage()??0;
  // The owner personally landing a hit on the target, as HitQueue does for the real one.
  const arm=()=>ArceuusThralls.noteOwnerHit(p,target);
  return {p,target,tasks,actors,shown,runes,step,arm,credit,queue:combat.getHitQueue(),attributes,thrallAnimations,varbits,bodies,buffTick};
}

test('all three thrall tiers roll inclusive zero, intermediate and maximum hits at four-tick intervals',t=>{
  for(const max of [1,2,3])for(const random of [0,0.5,0.999999]){
    const f=fixture(t);t.mock.method(Math,'random',()=>random);
    ArceuusThralls.summon(f.p,10880,0,max,6);f.arm();
    f.step(3);assert.deepEqual(f.shown,[]);
    f.step();assert.deepEqual(f.shown,[],'the swing has not landed yet');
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
    ArceuusThralls.summon(f.p,10880,0,3,6);f.arm();f.step(8);
    assert.deepEqual(f.shown,[],name);assert.equal(f.target.hp,100,name);
  }
});

// Wiki (Vyrewatch infobox, immunethrall): Yes for the level 87, 110, 120 and 125 forms, No for level 105.
test('a thrall deals no damage to the level 87, 110, 120 and 125 Vyrewatch, and still hits the level 105',t=>{
  for(const id of [8252,3710,3711,3712,3763]){
    const f=fixture(t,{name:'Vyrewatch',id});t.mock.method(Math,'random',()=>0.999999);
    ArceuusThralls.summon(f.p,10880,0,3,6);f.arm();f.step(8);
    assert.deepEqual(f.shown,[],String(id));assert.equal(f.target.hp,100,String(id));
  }
  for(const id of [3709,8300,9735]){
    const f=fixture(t,{name:'Vyrewatch',id});t.mock.method(Math,'random',()=>0.999999);
    ArceuusThralls.summon(f.p,10880,0,3,6);f.arm();f.step(5);
    assert.ok(f.shown.length>0&&f.shown[0]>0,String(id));assert.ok(f.target.hp<100,String(id));
  }
});

// The superiors share the kurask's and turoth's weapon rule, but the Wiki lists no thrall immunity for them.
test('a thrall still hits a King kurask, a Spiked Turoth and the Kraken boss',t=>{
  for(const name of ['King kurask','Spiked Turoth','Kraken']){
    const f=fixture(t,{name});t.mock.method(Math,'random',()=>0.999999);
    ArceuusThralls.summon(f.p,10880,0,3,6);f.arm();f.step(5);
    assert.ok(f.shown.length>0&&f.shown[0]>0,name);assert.ok(f.target.hp<100,name);
  }
});

// The immunity is content's: core only respects the cancel flag. The thrall still attacks, but no hit is queued (a max
// hit of 0 would still queue and show a 0).
test('a cancelled thrall attack still animates but queues no hit',t=>{
  const seen=[];
  const f=fixture(t,{attackHook:event=>{seen.push(event.target);event.cancelled=true;}});t.mock.method(Math,'random',()=>0.999999);
  ArceuusThralls.summon(f.p,10880,0,3,6);f.arm();f.step(8);
  assert.equal(seen.length,2,'asked on each of the two attacks');assert.equal(seen[0],f.target);
  assert.equal(f.thrallAnimations.length,2,'the thrall still attacks');
  assert.deepEqual(f.shown,[]);assert.equal(f.target.hp,100);assert.equal(f.credit(),0);
});

test('thrall ownership credits only applied queued damage, including overkill and cancelled impacts',t=>{
  const f=fixture(t,{hp:1});t.mock.method(Math,'random',()=>0.999999);
  ArceuusThralls.summon(f.p,10880,0,3,6);f.arm();f.step(5,false);
  assert.equal(f.credit(),0,'a launch has not dealt damage');
  f.queue.process(World.getProcessCycle());assert.equal(f.target.hp,0);assert.equal(f.credit(),1);
  assert.equal(f.queue.getLastAppliedHit().getSource(),f.p);
  const cancelled=fixture(t);ArceuusThralls.summon(cancelled.p,10880,0,3,6);cancelled.arm();cancelled.step(5,false);
  cancelled.queue.clear();cancelled.queue.process(World.getProcessCycle());assert.equal(cancelled.credit(),0);
  const dead=fixture(t,{hp:1});
  dead.queue.addPendingDamage([new HitDamage(1,HitMask.RED)]);
  ArceuusThralls.summon(dead.p,10880,0,3,6);dead.arm();dead.step(5,false);
  dead.queue.process(World.getProcessCycle());assert.equal(dead.credit(),0,'an earlier lethal hit leaves no thrall damage');
  const removed=fixture(t);ArceuusThralls.summon(removed.p,10880,0,3,6);removed.arm();removed.step(5,false);
  removed.target.registered=false;removed.queue.process(World.getProcessCycle());assert.equal(removed.credit(),0);
});

test('all resurrection spells share a ten-second cooldown and rejection spends no runes or prayer',t=>{
  const f=fixture(t);World.processCycle=100;
  let wallClock=100000;t.mock.method(Date,'now',()=>wallClock);
  const spells=['lesser ghost','superior ghost','greater ghost','lesser skeleton','superior skeleton','greater skeleton','lesser zombie','superior zombie','greater zombie'];
  ArceuusSpells.handleSpell(f.p,`Resurrect ${spells[0]}`);
  assert.deepEqual(f.p.animations,[8973]);
  assert.deepEqual(f.p.graphics,[1873]);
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

// Live counts the Wiki's "1 tick per current Magic level" from three ticks after the cast (the
// thrall is removed at cast+102 at Magic 99), so each test's expiry moves that many ticks out.
test('only claimed Master rewards double the current-Magic duration, snapshotted for each summon',t=>{
  const unclaimed=fixture(t,{magic:10});
  unclaimed.attributes.set('combat-achievements:completed',Array(21).fill(-1));
  ArceuusThralls.summon(unclaimed.p,10880,0,3,6);
  unclaimed.p.magic=99;
  unclaimed.step(12);assert.ok(unclaimed.attributes.get('arceuus:thrall'));
  unclaimed.step();assert.equal(unclaimed.attributes.get('arceuus:thrall'),null);
  const claimed=fixture(t,{magic:10,claimed:true});
  ArceuusThralls.summon(claimed.p,10880,0,3,6);claimed.p.magic=1;
  claimed.step(22);assert.ok(claimed.attributes.get('arceuus:thrall'));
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
  f.step(14);assert.ok(f.attributes.get('arceuus:thrall'));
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

// Live: the ghost's magic projectile (start 15 cycles) lands its hit +1/+2 out, the skeleton's
// ranged one (start 57) +2/+3, both 10 cycles per tile further, a melee swing +1. A floor put the
// ghost's and the zombie's splats in the attack's own tick; the ghost's start reads as one tick.
test('a magic thrall lands its hit one tick out, a ranged one two ticks out',t=>{
  const magic=fixture(t);t.mock.method(Math,'random',()=>0.999999);
  ArceuusThralls.summon(magic.p,10880,6,3,6,{rise:13683,impact:1903,kind:'ghostly',attack:11101,
    travel:{id:1907,start:15,startHeight:110}},5063);
  magic.arm();
  magic.step(3);assert.deepEqual(magic.shown,[],'nothing lands before the first attack');
  magic.step();assert.deepEqual(magic.shown,[],'the attack tick: the shot is still in the air');
  magic.step(2);assert.deepEqual(magic.shown,[3],'the ghost\'s hit lands two ticks after its attack');
  magic.step(4,false);assert.deepEqual(magic.shown,[3],'the next hit waits for its queue turn');
  magic.step();assert.deepEqual(magic.shown,[3,3]);
  const ranged=fixture(t);t.mock.method(Math,'random',()=>0.999999);
  ArceuusThralls.summon(ranged.p,10883,6,3,6,{rise:13684,impact:1904,kind:'skeletal',attack:13672,
    travel:{id:1906,start:57,startHeight:100}},5048);
  ranged.arm();ranged.step(4,false);assert.deepEqual(ranged.shown,[],'the arrow is still in the air');
  ranged.step(3);assert.deepEqual(ranged.shown,[3],'the skeleton\'s hit lands three ticks after its attack');
});

// A shot is queued before it is in the air, so the checks HitQueue.process makes when a hit lands
// have to be made here too: a target that burrows or changes phase takes nothing, and a thrall does
// not outlive its caster - a dead or logged-out owner's shot lands nothing.
test('a shot in flight deals nothing if the target turns untargetable or its owner dies or logs out',t=>{
  const spawn={rise:13683,impact:1903,kind:'ghostly',attack:11101,travel:{id:1907,start:15,startHeight:110}};
  const burrow=fixture(t);t.mock.method(Math,'random',()=>0.999999);
  ArceuusThralls.summon(burrow.p,10880,6,3,6,spawn);burrow.arm();burrow.step(4);
  assert.deepEqual(burrow.shown,[],'the shot is in the air');
  burrow.target.untargetable=true;
  burrow.step(2);assert.deepEqual(burrow.shown,[],'a target that burrowed mid-flight takes nothing');

  const dead=fixture(t);t.mock.method(Math,'random',()=>0.999999);
  ArceuusThralls.summon(dead.p,10880,6,3,6,spawn);dead.arm();dead.step(4);
  dead.p.hitpoints=0;
  dead.step(2);assert.deepEqual(dead.shown,[],'an owner who died in flight deals nothing');

  const left=fixture(t);t.mock.method(Math,'random',()=>0.999999);
  ArceuusThralls.summon(left.p,10880,6,3,6,spawn);left.arm();left.step(4);
  left.p.registered=false;
  left.step(2);assert.deepEqual(left.shown,[],'nor does one who logged out');
});

// Live: the rise animation and impact graphic ride the thrall's add; performed before the add is
// live, the add packet drops them, so they ride its first registered tick instead.
test('the rise animation and impact graphic ride the thrall\'s first registered tick',t=>{
  const f=fixture(t);
  ArceuusSpells.handleSpell(f.p,'Resurrect greater ghost');
  assert.deepEqual(f.p.animations,[8973]);
  assert.deepEqual(f.p.graphics,[1873]);
  assert.deepEqual(f.actors[0].graphics,[],'nothing on the thrall before the add is live');
  f.step();
  assert.deepEqual(f.actors[0].graphics,[1903]);
});

// Live (two recordings, one of them a deliberate run-around): a thrall never follows its owner.
// It fights only between the owner's hits on its target: before the first hit it does nothing,
// not even facing the target, and it stands down (facing and all) once the owner's last hit is
// more than 15 ticks old - it does not matter where the owner clicked or who is hitting the owner.
test('a thrall never follows its owner, and without a fresh owner hit it stands down',t=>{
  const f=fixture(t);
  ArceuusThralls.summon(f.p,10880,6,3,6);
  f.step(8);
  assert.equal(f.actors[0].following,null,'no pet follow while idle');
  assert.equal(f.thrallAnimations.length,0,'no attacks before the owner has hit the target');
  assert.equal(f.actors[0].interaction,null,'no facing before the owner has hit the target');
  f.arm();
  f.step();
  assert.equal(f.actors[0].following,null,'no pet follow while fighting');
  assert.equal(f.actors[0].interaction,f.target,'it faces the target while engaged');
  assert.equal(f.thrallAnimations.length,1,'a hit re-engages it at once, not on a cadence slot');
  f.step(16);
  assert.equal(f.actors[0].following,null,'no pet follow once the window closes');
  assert.equal(f.actors[0].interaction,null,'the facing drops when the window closes');
  const attacks=f.thrallAnimations.length;
  f.step(8);
  assert.equal(f.thrallAnimations.length,attacks,'no attacks once the window closes');
});

// Live (three measured stops): the thrall keeps attacking long past its owner's last hit - the 4-tick cadence lands through owner-hit+12/13
// and skips its first due tick past +15 - and a fresh hit re-arms it within a tick (t1164).
test('a thrall attacks for fifteen ticks after its owner\'s last hit, then stops until the next one',t=>{
  const f=fixture(t);t.mock.method(Math,'random',()=>0.999999);
  ArceuusThralls.summon(f.p,10880,6,3,6);
  f.arm();
  f.step(17);
  const attacksDuring=f.thrallAnimations.length;
  assert.equal(f.shown.filter(v=>v>0).length,attacksDuring,'every attack landed a hit');
  assert.equal(attacksDuring,3,'attacks at +4/+8/+12; the +16 slot is past the window');
  f.step(8);
  assert.equal(f.thrallAnimations.length,attacksDuring,'past owner-hit+15 no attack is due');
  f.arm();
  f.step();
  assert.equal(f.thrallAnimations.length,attacksDuring+1,'a fresh owner hit re-arms it at once');
});

// Live: a thrall summoned while its owner is already fighting starts stood down - the monster
// the owner was hitting before the cast does not aggro it; only the owner's next hit engages it.
test('a fresh summon ignores the hits its owner landed before the cast',t=>{
  const f=fixture(t);t.mock.method(Math,'random',()=>0.999999);
  f.arm();
  ArceuusThralls.summon(f.p,10880,6,3,6);
  f.step(8);
  assert.equal(f.thrallAnimations.length,0,'no attack from a pre-summon hit');
  assert.equal(f.actors[0].interaction,null,'and no facing either');
  f.arm();
  f.step();
  assert.equal(f.thrallAnimations.length,1,'the owner\'s next hit after the summon engages it');
});

// The arming path itself: the latch comes from the real hit queue, and a thrall-origin hit
// must not re-arm it.
test('the window and the hook: only the owner\'s own landed hit arms the thrall',t=>{
  const f=fixture(t);
  ArceuusThralls.summon(f.p,10880,6,3,6);
  // The owner's hit lands through the target's hit queue, as the real server does.
  f.queue.addPendingDamage([new HitDamage(5,HitMask.RED).setSource(f.p)]);
  f.queue.process(World.getProcessCycle());
  const latch=f.attributes.get('arceuus:thrall-owner-hit');
  assert.equal(latch.npc,f.target,'the owner\'s landed hit latches the target');
  assert.equal(latch.cycle,World.getProcessCycle());
  f.step(16);
  assert.equal(f.attributes.get('arceuus:thrall-owner-hit'),latch,'the latch stays; only the window moves');
  assert.equal(f.thrallAnimations.length,3,'the thrall fought through the window then stopped');
  // A thrall's own hit is credited to the owner but must not re-arm the window.
  f.queue.addPendingDamage([new HitDamage(5,HitMask.RED).setSource(f.p).setOrigin('thrall')]);
  f.queue.process(World.getProcessCycle());
  const frozen=f.attributes.get('arceuus:thrall-owner-hit');
  assert.equal(frozen.cycle,latch.cycle,'a thrall-origin hit does not re-latch');
  f.step(4);
  assert.equal(f.thrallAnimations.length,3,'and so the thrall stays stood down');
});

// A rebound (recoil, Vengeance) carries the owner as its source but is not the owner's attack: it must
// not arm the thrall, or a ring of recoil would keep it fighting a boss the owner stopped attacking.
test('a reflected hit neither arms nor re-arms the thrall',t=>{
  const f=fixture(t);
  ArceuusThralls.summon(f.p,10880,6,3,6);
  f.queue.addPendingDamage([new HitDamage(2,HitMask.RED).markReflected().setOrigin('recoil').setSource(f.p)]);
  f.queue.process(World.getProcessCycle());
  assert.equal(f.attributes.get('arceuus:thrall-owner-hit'),null,'a recoil rebound arms nothing');
  f.step(6);
  assert.equal(f.thrallAnimations.length,0,'so the thrall stays stood down');
  f.queue.addPendingDamage([new HitDamage(2,HitMask.RED).markReflected().setOrigin('vengeance').setSource(f.p)]);
  f.step();
  assert.equal(f.attributes.get('arceuus:thrall-owner-hit'),null,'nor does a Vengeance rebound');
  f.queue.addPendingDamage([new HitDamage(2,HitMask.RED).setSource(f.p)]);
  f.step();
  assert.equal(f.attributes.get('arceuus:thrall-owner-hit').npc,f.target,'the owner\'s own hit still arms it');
});

// A thrall summoned into a private area never reached its caster before this fix: an NPC outside
// the area's entity list is not synced to the players inside it (World groups local NPCs by
// syncArea), and the pet follow this rewrite removed was what used to join them.
test('a thrall raised inside an instance joins it, and one raised outside joins nothing',t=>{
  const joined=[];
  const instance={getObjects:()=>[],hasClip:()=>false,add:npc=>joined.push(npc)};
  const f=fixture(t,{privateArea:instance});
  ArceuusThralls.summon(f.p,10880,6,3,6,{rise:13683,impact:1903,kind:'ghostly'});
  assert.equal(joined.length,1,'the summon registers the thrall with the caster\'s instance');
  assert.equal(joined[0],f.actors[0]);
  const outside=fixture(t);
  ArceuusThralls.summon(outside.p,10880,6,3,6,{rise:13683,impact:1903,kind:'ghostly'});
  assert.equal(joined.length,1,'a main-world summon joins no instance');
});

// Live: arceuus_resurrection_cooldown (12290) goes up with the cast and down at cast+17 (public
// recordings 227/1000456 at t437/t454 and 227/1000586 at t845/t862), and arceuus_resurrection_active
// (12413) goes up with the resurrect message and down wherever the thrall's grave line lands - at a
// natural expiry and at the cast that replaces it alike. The buff bar sends both, off the spell's own
// cooldown and off the thrall's risen state, so this drives the buff bar rather than the thrall.
test('the spellbook cooldown follows the cast and its active state the resurrect and grave lines',t=>{
  // The first sync sends the resting 0s a login would; only what follows is asserted.
  const start=()=>{const f=fixture(t);f.buffTick();f.varbits.splice(0);return f;};
  const f=start();
  const cooldown=()=>f.varbits.filter(([id])=>id===RESURRECTION_COOLDOWN).map(([,value])=>value);
  const active=()=>f.varbits.filter(([id])=>id===RESURRECTION_ACTIVE).map(([,value])=>value);
  ArceuusSpells.handleSpell(f.p,'Resurrect greater ghost');
  f.buffTick();
  assert.deepEqual(cooldown(),[1],'up with the cast, from the spell\'s own ten-second cooldown');
  assert.deepEqual(active(),[],'and not yet: the spell is only lit once the thrall has risen');
  f.step(5);assert.deepEqual(active(),[1],'up with the message, five ticks out');
  f.step(11);assert.deepEqual(cooldown(),[1],'still up sixteen ticks out');
  f.step(1);assert.deepEqual(cooldown(),[1,0],'down at cast+17, as recorded');
  f.step(85);assert.deepEqual(active(),[1],'still up through the thrall\'s life, removal at cast+102');
  f.step();assert.deepEqual(active(),[1,0],'down with the grave line of a thrall that ran out');

  // A recast over a live thrall (the spell's own cooldown is asserted elsewhere).
  const recast=start();
  const recastActive=()=>recast.varbits.filter(([id])=>id===RESURRECTION_ACTIVE).map(([,value])=>value);
  const spawn={rise:13683,impact:1903,kind:'ghostly'};
  ArceuusThralls.summon(recast.p,10880,6,3,6,spawn);recast.step(6);
  ArceuusThralls.summon(recast.p,10880,6,3,6,spawn);recast.buffTick();
  assert.deepEqual(recastActive(),[1,0],'a replacement clears it in the new cast tick');
  recast.step(5);assert.deepEqual(recastActive(),[1,0,1],'and the new thrall lights it again');
});

test('a death takes the spellbook state down with the thrall, and sends no grave line',t=>{
  const f=fixture(t);f.buffTick();f.varbits.splice(0);
  const active=()=>f.varbits.filter(([id])=>id===RESURRECTION_ACTIVE).map(([,value])=>value);
  ArceuusThralls.summon(f.p,10880,6,3,6,{rise:13683,impact:1903,kind:'ghostly'});f.step(6);
  ArceuusThralls.dismiss(f.p);f.buffTick();
  assert.deepEqual(active(),[1,0]);
  assert.deepEqual(f.p.messages.filter(m=>m.includes('grave')),[]);
});

// Live raises the thrall on a free tile beside the caster: all eight are used across 24 summons, and
// never the caster's own tile or one another body already stands on.
test('a thrall rises one tile from its caster, never on an occupied tile',t=>{
  for(const random of [0,0.15,0.3,0.45,0.6,0.75,0.99]){
    const f=fixture(t);
    // A body stands on the tile north of the caster.
    f.bodies.push({getLocation:()=>new Location(3200,3201,0),getSize:()=>1});
    t.mock.method(Math,'random',()=>random);
    ArceuusThralls.summon(f.p,10880,6,3,6);
    const spawn=f.actors[0].spawn;
    const at=[spawn.getX(),spawn.getY()];
    assert.notDeepEqual(at,[3200,3200],'never the caster\'s own tile');
    assert.notDeepEqual(at,[3200,3201],'never the tile another body stands on');
    assert.equal(Math.max(Math.abs(at[0]-3200),Math.abs(at[1]-3200)),1,'always one tile from the caster');
  }
});

// rsprox captures 227/1000586.txt, 1000487.txt, 1000456.txt: the resurrect line five ticks after every cast,
// the grave line when the thrall runs out; ef0083 opaque, ff289d transparent (227/01756.txt, 232/03153.txt).
test('a thrall announces itself five ticks after the cast and its return to the grave when it runs out',t=>{
  for(const [spell,name] of [['greater ghost','greater ghostly'],['superior skeleton','superior skeletal'],['lesser zombie','lesser zombified']]){
    const f=fixture(t);f.p.getCombat=()=>({getTarget:()=>null,getAttacker:()=>null,reset(){},setCastSpell(){},noteRecordedIn(){}});World.processCycle=100;t.mock.method(Date,'now',()=>100000);
    ArceuusSpells.handleSpell(f.p,`Resurrect ${spell}`);
    f.step(4);assert.deepEqual(f.p.messages,[],spell);
    f.step();assert.deepEqual(f.p.messages,[`<col=ef0083>You resurrect a ${name} thrall.</col>`],spell);
    f.step(96);assert.equal(f.p.messages.length,1,spell);assert.ok(f.attributes.get('arceuus:thrall'));
    f.step();assert.equal(f.attributes.get('arceuus:thrall'),null);assert.ok(World.getRemoveNPCQueue().includes(f.actors[0]));
    assert.equal(f.p.messages.length,1,'the grave line comes the tick after the removal');
    f.step();assert.deepEqual(f.p.messages.slice(1),[`<col=ef0083>Your ${name} thrall returns to the grave.</col>`],spell);
    f.step(5);assert.equal(f.p.messages.length,2,spell);
  }
  const transparent=fixture(t);transparent.p.transparent=1;World.processCycle=100;
  ArceuusSpells.handleSpell(transparent.p,'Resurrect greater ghost');transparent.step(104);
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
