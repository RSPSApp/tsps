// From server/: node --test tests/haunted-mine-terrain.test.cjs (after yarn build).
const assert = require('node:assert/strict');
const { before, test } = require('node:test');
const path = require('node:path');
require('../dist/Server').Server.installProductionPathResolver();

const REGION = 10821;
const TILE = { x: 2725, y: 4453 };

before(async () => {
  await require('../dist/game/cache/CachePipeline').CachePipeline.initialize(path.resolve(__dirname, '..'));
  require('../dist/game/collision/RegionManager').RegionManager.init();
  const { RegionManager } = require('../dist/game/collision/RegionManager');
  RegionManager.loadMapFiles(TILE.x, TILE.y);
});

function clipping(x = TILE.x, y = TILE.y, z = 0) {
  const { RegionManager } = require('../dist/game/collision/RegionManager');
  return RegionManager.getClipping(x, y, z, null);
}

function blocked(x, y) {
  const { RegionManager } = require('../dist/game/collision/RegionManager');
  return RegionManager.blocked({ getX: () => x, getY: () => y, getZ: () => 0 }, null);
}

function loadHauntedMine() {
  const { PluginManager } = require('../dist/plugins/PluginManager');
  require('../plugins/quests/quests/HauntedMine.Quest')(
    PluginManager.createApi('HauntedMineTerrainTest')
  );
}

function routeSteps(from, to) {
  const { PathFinder } = require('../dist/game/model/movement/path/PathFinder');
  const { Location } = require('../dist/game/model/Location');
  const queue = { points: [], reset() { return queue; }, setRoute() { return queue; }, setPathX() { return queue; },
    setPathY() { return queue; }, addCheckpoint(tile) { queue.points.push([tile.getX(), tile.getY()]); return queue; },
    syncDestinationFlagToRoute() { return queue; } };
  const entity = { isPlayer: () => false, getAsPlayer: () => ({ getUsername: () => '' }),
    getLocation: () => new Location(from.x, from.y, 0), getSize: () => 1, getPrivateArea: () => null, getMovementQueue: () => queue };
  return PathFinder.calculateRoute(entity, 0, to.x, to.y, 0, 0, 0, 0, false);
}

test('raw cache blocks the flooded crossing at 2725,4453 plane 0', () => {
  const { RegionManager } = require('../dist/game/collision/RegionManager');
  assert.equal(RegionManager.getRegionid(REGION)?.isLoaded(), true, 'region 10821 is loaded');
  assert.notEqual(clipping() & RegionManager.BLOCKED_TILE, 0, 'cache 241 sets BLOCKED_TILE');
  assert.equal(blocked(TILE.x, TILE.y), true, 'captured crossing starts clipped');
});

test('Haunted Mine clears only that clipping on region load without a map replacement', () => {
  const { RegionManager } = require('../dist/game/collision/RegionManager');
  const { MapRegionReplacementManager } = require('../dist/game/collision/MapRegionReplacementManager');

  loadHauntedMine();
  assert.equal(MapRegionReplacementManager.getReplacementMapData(REGION), null, 'quest registers no region replacement');
  assert.ok(!MapRegionReplacementManager.getRegionIds().includes(REGION), 'region 10821 is not in the replacement list');
  assert.notEqual(clipping() & RegionManager.BLOCKED_TILE, 0, 'the fix waits for the region-loaded hook');

  assert.equal(RegionManager.reloadRegion(REGION), true);
  assert.equal(clipping() & RegionManager.BLOCKED_TILE, 0, 'region load clears the BLOCKED_TILE bit');
  assert.equal(blocked(TILE.x, TILE.y), false, 'captured crossing is walkable');
  assert.equal(blocked(2724, 4453), true, 'west neighbour stays clipped');
  assert.equal(blocked(2726, 4453), true, 'east neighbour stays clipped');
  assert.ok(routeSteps({ x: 2725, y: 4456 }, { x: 2744, y: 4436 }) > 0, 'lift landing -> east-stairs approach');
  assert.equal(MapRegionReplacementManager.getReplacementMapData(REGION), null, 'no replacement after the hook runs');
});

test('the clipping fix is re-applied after a later region reload', () => {
  const { RegionManager } = require('../dist/game/collision/RegionManager');
  assert.equal(RegionManager.reloadRegion(REGION), true);
  assert.equal(clipping() & RegionManager.BLOCKED_TILE, 0, 'reload rebuilds clipping and the hook clears the tile again');
  assert.equal(blocked(TILE.x, TILE.y), false);
});

// Treus encounter regression coverage uses the real cache, actors, collision and hit types.
let treusIndex = 2400;
function treusFixture(t, { machinery = true, observeHits = true } = {}) {
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const real = PluginManager.getCoreApi();
  const tasks = [], npcs = [], removed = [], retired = [], hooks = {}, animations = [], sounds = [], graphics = [];
  let cycle = 100;
  t.mock.method(real.World, 'getProcessCycle', () => cycle);
  t.mock.method(real.World, 'getNpcs', () => npcs);
  const core = { ...real, TaskManager: { submit(task) { task.setRunning(true); tasks.push(task); } } };
  const actor = (id, x, y, owner = null) => {
    const n = core.NPC.create(id, new core.Location(x, y, 0));
    n.setIndex(treusIndex++); n.setRegistered(true); if(owner)n.setOwner(owner);
    const animate = n.performAnimation.bind(n);
    t.mock.method(n, 'performAnimation', animation => { animations.push({ npc: n, cycle, id: animation.getId() }); return animate(animation); });
    npcs.push(n); return n;
  };
  if (machinery) {
    actor(core.NpcIdentifiers.LOADING_CRANE, 2787, 4446);
    actor(core.NpcIdentifiers.LOADING_CRANE, 2782, 4458);
    actor(core.CacheDefinitions.getNpcId('hauntedmine_boss_cart'), 2783, 4446);
  }
  const api = {
    core,
    registerArea(area) { hooks.area = area; },
    registerNpcCombatMethodProvider(ids, Method) { hooks.controlledIds = ids; hooks.Method = Method; },
    onNpcHitModify(fn) { hooks.hit = fn; },
    onPlayerLogout(fn) { hooks.logout = fn; },
    onServerShutdown(fn) { hooks.shutdown = fn; },
    removeNpc(n) { n.setRegistered(false); removed.push(n); },
  };
  const encounter = require('../plugins/quests/hauntedmine/Encounter.HauntedMine').createTreusEncounter(api, {
    onRetire: player => retired.push(player),
  });
  const {Player} = require('../dist/game/entity/impl/player/Player');
  const {PlayerSession} = require('../dist/net/PlayerSession');
  function player(x = 2798, y = 4453) {
    const channel={kind:'test',remoteAddress:'127.0.0.1',isOpen:()=>true,send:()=>true,close(){},onData(){},onError(){},onClose(){}};
    const p = new Player(new PlayerSession(channel));
    p.setIndex(treusIndex++); p.setUsername('treus'+p.getIndex()); p.setRegistered(true); p.setLocation(new core.Location(x,y,0)); p.setNeedsPlacement(false);
    p.setAttribute('bot-skip-persistence',true);
    p.getSkillManager().setCurrentLevels(core.Skill.HITPOINTS,99).setMaxLevel(core.Skill.HITPOINTS,99);
    return p;
  }
  const p = player(), boss = actor(core.NpcIdentifiers.TREUS_DAYTH,2788,4458,p);
  const damage = [], rolled = [], projectiles = [];
  function record(target) {
    t.mock.method(target.getCombat().getHitQueue(),'addPendingDamage',hits=>damage.push(...hits.map(hit=>({player:target,damage:hit.getDamage()}))));
    t.mock.method(target.getCombat().getHitQueue(),'addPendingHit',hit=>rolled.push({player:target,hit}));
  }
  if (observeHits) record(p);
  t.mock.method(p.getPacketSender(),'sendProjectile',(...args)=>projectiles.push(args));
  t.mock.method(p.getPacketSender(),'sendSoundEffect',(...args)=>sounds.push({ cycle, args }));
  t.mock.method(p.getPacketSender(),'sendGraphic',(...args)=>graphics.push({ cycle, args }));
  function tick(advance = 1, target = p) { cycle+=advance; if (!observeHits) target.getCombat().getHitQueue().process(cycle); hooks.area.process(target); }
  t.after(()=>{hooks.shutdown();for(const n of npcs)n.setRegistered(false);p.setRegistered(false);});
  return {core,api,encounter,hooks,tasks,npcs,removed,retired,actor,player,record,p,boss,damage,rolled,projectiles,animations,sounds,graphics,tick,cycle:()=>cycle};
}

test('captured: Treus leaves his walled-in spawn tile on his own and lands where the player can reach him', t => {
  const f=treusFixture(t),state=f.encounter.start(f.p,f.boss);
  assert.equal(f.hooks.area.canAttack(f.p,f.boss),false);
  f.tick();f.tick();assert.equal(state.phase,'intro');
  f.tick();assert.equal(state.phase,'visible');
  assert.equal(f.hooks.area.canAttack(f.p,f.boss),null);
  assert.equal(f.hooks.area.canFreeze(f.boss),false);
  assert.equal(f.hooks.area.canNpcStep(f.boss),false);
  assert.equal(f.boss.getLocation().toString(),'[2788, 4458, 0]');
  assert.deepEqual(f.hooks.controlledIds,[f.core.NpcIdentifiers.TREUS_DAYTH]);
  const method=new f.hooks.Method();assert.equal(method.canPursue(f.boss,f.p),true);assert.equal(method.canAttack(f.boss,f.p),true);assert.deepEqual(method.hits(f.boss,f.p),[]);
  // RSProx: summon at T, fade-out at T+7 without any attack, visible again on open floor.
  for(let i=0;i<3;i++){f.tick();assert.equal(state.phase,'visible',`still visible at T+${4+i}`);}
  f.tick();assert.equal(state.phase,'fading','fades out at T+7');
  let ticks=0;while(state.phase!=='visible'&&ticks++<30)f.tick();
  assert.equal(state.phase,'visible');
  assert.notEqual(f.boss.getLocation().toString(),'[2788, 4458, 0]');
  assert.ok(f.encounter.reachable(f.p).some(at=>at.equals(f.boss.getLocation())),'lands on the player floor');
});

test('attacking starts repeated fades, damage cannot land while intangible, and HP survives transformations', t => {
  const f=treusFixture(t),state=f.encounter.start(f.p,f.boss,{introTicks:0});f.tick();
  f.boss.setHitpoints(53);
  const hit={getAttacker:()=>f.p,setTotalDamage(value){this.damage=value;},damage:7};
  f.hooks.hit({npc:f.boss,hit});assert.equal(state.engaged,true);
  for(let i=0;i<10;i++)f.tick();
  assert.equal(state.phase,'faded');assert.equal(f.boss.getNpcTransformationId(),f.encounter.ids.faded);
  assert.equal(f.hooks.area.canAttack(f.p,f.boss),false);
  f.hooks.hit({npc:f.boss,hit});assert.equal(hit.damage,0);
  while (state.phase !== 'visible') f.tick();
  const landing=f.boss.getLocation().clone();
  assert.equal(state.phase,'visible');assert.equal(f.boss.getHitpoints(),53);assert.equal(f.boss.getNpcTransformationId(),-1);
  assert.ok(f.encounter.reachable(f.p).some(at=>at.equals(landing)));
});

for(const [hp,ticks] of [[100,16],[47,8],[10,5]])test(`captured: Treus visibility window is ${ticks} ticks with ${hp} HP remaining`,t=>{
  const f=treusFixture(t),s=f.encounter.start(f.p,f.boss,{introTicks:0});f.tick();f.boss.setHitpoints(hp);
  f.hooks.hit({npc:f.boss,hit:{getAttacker:()=>f.p,setTotalDamage(){}}});
  assert.equal(s.nextFade-f.cycle(),ticks);
});

for(const prayer of [false,true])test(`possessed pickaxe projectile rolls ranged damage, missiles prayer=${prayer}`,t=>{
  const f=treusFixture(t,{machinery:false});
  t.mock.method(f.core.CombatFactory,'applyStyleDamage',(hit,max,options)=>{assert.equal(max,15);assert.equal(options.bypassProtectionPrayer,true);hit.setTotalDamage(max);});
  t.mock.method(f.core.PrayerHandler,'isActivated',(_p,id)=>prayer&&id===f.core.PrayerHandler.PROTECT_FROM_MISSILES);
  f.encounter.start(f.p,f.boss,{introTicks:0});f.tick();
  assert.equal(f.projectiles.length,1);assert.equal(f.projectiles[0][4],f.encounter.ids.pickaxe);
  const delay = Math.floor(f.projectiles[0][3] / 30);
  f.tick(delay - 1); assert.equal(f.rolled.length, 0);
  f.tick();assert.equal(f.rolled.length,1);
  assert.equal(f.rolled[0].hit.getCombatType(),f.core.CombatType.RANGED);
  assert.equal(f.rolled[0].hit.getTotalDamage(),prayer?10:15);
});

for(const dodge of [false,true])test(`loading crane commits its target and hits next tick even if they move, moved=${dodge}`,t=>{
  const f=treusFixture(t);f.p.setLocation(new f.core.Location(2786,4447,0));
  t.mock.method(Math,'random',()=>0.999);
  f.encounter.start(f.p,f.boss,{introTicks:0});f.tick();
  assert.equal(f.damage.length,1,'damage queued now to land next player turn');
  assert.equal(f.projectiles.length,0,'no pickaxe attack stacked on a crane swing');
  if(dodge)f.p.setLocation(new f.core.Location(2798,4453,0));
  f.tick();assert.deepEqual(f.damage.map(x=>x.damage),[10], 'committed hit follows the player');
});

/** The task manager's pass between two world cycles: delays are honoured, finished tasks dropped. */
function runTasks(f){for(const task of f.tasks.splice(0))if(task.isRunning()&&task.tick())f.tasks.push(task);}
// rsprox rev 243 Haunted Mine run, ticks 1565-1600: the 2781-2795 cart. The fixture's cart runs 2783,4446-4453.
test('a chamber cart sets off 2 ticks after the fighter steps on its run and rolls to the far end',t=>{
  const f=treusFixture(t);f.p.setLocation(new f.core.Location(2798,4453,0));
  f.encounter.start(f.p,f.boss,{introTicks:0});
  const cart=f.npcs.find(n=>n.getId()===f.encounter.ids.cart),ys=[];
  f.tick();f.tick();assert.equal(cart.getLocation().getY(),4446,'a cart does not move for a fighter off its run');
  f.p.setLocation(new f.core.Location(2783,4453,0));f.tick();
  for(let i=0;i<10;i++){f.tick();ys.push(cart.getLocation().getY());runTasks(f);}
  assert.deepEqual(ys,[4446,4447,4448,4449,4450,4451,4452,4453,4453,4453],'2 ticks, then a tile a tick to the far end');
  assert.equal(cart.isTeleportingWithoutJump(),true,'moved as a teleport without the jump flag');
  assert.equal(f.animations.filter(a=>a.npc===cart).length,0,'recorded without an animation');
  assert.equal(f.p.getLocation().getY(),4454,'the fighter at the far end is shoved one past it');
});

// Wiki (Treus Dayth): running across the tracks avoids the cart. Rev 243 run, ticks 1593-1600: a started cart rolls on.
test('running across a run does not start its cart, and a started cart finishes its run',t=>{
  const f=treusFixture(t);f.p.setLocation(new f.core.Location(2783,4453,0));
  f.encounter.start(f.p,f.boss,{introTicks:0});
  const cart=f.npcs.find(n=>n.getId()===f.encounter.ids.cart),y=()=>cart.getLocation().getY();
  const off=()=>f.p.setLocation(new f.core.Location(2798,4453,0)),on=()=>f.p.setLocation(new f.core.Location(2783,4453,0));
  f.tick();off();
  for(let i=0;i<6;i++)f.tick();
  assert.equal(y(),4446,'running across the run does not start the cart');
  on();f.tick();f.tick();
  assert.equal(y(),4446,'the 2-tick start counts from stepping on again');
  f.tick();f.tick();
  assert.equal(y(),4448,'two tiles into its run');
  off();for(let i=0;i<4;i++)f.tick();
  assert.equal(y(),4452,'rolling on with no fighter left on the run');
  for(let i=0;i<4;i++)f.tick();
  assert.equal(y(),4453,'to the far end, where it rests');
  assert.equal(f.damage.length,0);
});

test('a chamber cart shoves the fighter a tile a tick, one past its end, with a hit and cart_hit every tick',t=>{
  const f=treusFixture(t);f.p.setLocation(new f.core.Location(2783,4450,0));
  t.mock.method(Math,'random',()=>0.999);
  f.encounter.start(f.p,f.boss,{introTicks:0});
  const cart=f.npcs.find(n=>n.getId()===f.encounter.ids.cart),stumble=f.core.CacheDefinitions.getSeqId('human_stumble_back_continuous');
  const rows=[];
  for(let i=0;i<10;i++){
    f.tick();
    const slide=f.p.getForceMovement();
    rows.push([cart.getLocation().getY(),f.p.getLocation().getY(),f.damage.length,slide?[slide.getSpeed(),slide.getReverseSpeed(),slide.getDirection()]:null]);
    runTasks(f);
  }
  // Cart 4447 at +3; it reaches the fighter's tile at +6 and pushes them ahead of it to 4454.
  assert.deepEqual(rows.map(r=>r.slice(0,3)),[[4446,4450,0],[4446,4450,0],[4447,4450,0],[4448,4450,0],[4449,4450,0],
    [4450,4451,1],[4451,4452,2],[4452,4453,3],[4453,4454,4],[4453,4454,4]]);
  assert.deepEqual(rows[5][3],[10,30,2],'exact move cycles 10 to 30, facing back at the cart (pushed north faces south)');
  assert.ok(f.damage.every(hit=>hit.damage===9),'up to 9 a tick (Wiki)');
  assert.equal(f.sounds.filter(s=>s.args[0]===1603).length,4,'cart_hit on every shove');
  assert.equal(f.p.getAnimation()?.getId?.() ?? f.p.getAnimation(),stumble);
  assert.equal(f.p.getForceMovement(),null,'free again once the cart has stopped');
  f.p.setNeedsPlacement(false); // the tick's player update, which the fixture does not run
  assert.equal(f.p.getMovementQueue().getMobility().canMove(),true);
});

test('a shoved fighter is held between shoves and let go on leaving the chamber',t=>{
  const f=treusFixture(t);f.p.setLocation(new f.core.Location(2783,4448,0));
  f.encounter.start(f.p,f.boss,{introTicks:0});
  for(let i=0;i<4;i++)f.tick();
  assert.equal(f.p.getLocation().getY(),4449,'shoved once');
  assert.notEqual(f.p.getForceMovement(),null,'held: the cart is still coming');
  assert.equal(f.p.getMovementQueue().getMobility().canMove(),false,'walk clicks do nothing mid-shove');
  f.hooks.area.postLeave(f.p,false);
  assert.equal(f.p.getForceMovement(),null);
});

test('a cart returns for the next fighter who steps on its run, pushing the other way',t=>{
  const f=treusFixture(t);f.p.setLocation(new f.core.Location(2783,4452,0));
  f.encounter.start(f.p,f.boss,{introTicks:0});
  const cart=f.npcs.find(n=>n.getId()===f.encounter.ids.cart);
  for(let i=0;i<10;i++){f.tick();runTasks(f);}
  assert.equal(cart.getLocation().getY(),4453);
  assert.equal(f.p.getLocation().getY(),4454,'pushed along, one past the far end the cart now rests on');
  f.p.setLocation(new f.core.Location(2783,4450,0));
  for(let i=0;i<5;i++){f.tick();runTasks(f);}
  assert.equal(cart.getLocation().getY(),4450);
  assert.equal(f.p.getLocation().getY(),4449,'pushed south, ahead of the cart');
  assert.equal(f.p.getForceMovement()?.getDirection(),0,'facing north, back at the cart');
});

test('a hold ends on its own when the cart stops coming: Treus dies mid-shove',t=>{
  const f=treusFixture(t);f.p.setLocation(new f.core.Location(2783,4448,0));
  f.encounter.start(f.p,f.boss,{introTicks:0});
  for(let i=0;i<4;i++){f.tick();runTasks(f);}
  assert.notEqual(f.p.getForceMovement(),null,'held mid-shove');
  f.boss.setHitpoints(0);
  f.tick();runTasks(f);
  assert.equal(f.p.getForceMovement(),null,'released within 2 ticks with no further shove');
  f.tick();runTasks(f);
  assert.equal(f.p.getForceMovement(),null,'released within 2 ticks with no further shove');
});

test('a fighter the cart cannot move is not hit by it',t=>{
  const f=treusFixture(t);f.p.setLocation(new f.core.Location(2783,4449,0));
  t.mock.method(f.core.RegionManager,'blocked',at=>at.getY()===4450&&at.getX()===2783);
  f.encounter.start(f.p,f.boss,{introTicks:0});
  for(let i=0;i<9;i++)f.tick();
  assert.equal(f.p.getLocation().getY(),4449);
  assert.equal(f.damage.length,0);
  assert.equal(f.sounds.filter(s=>s.args[0]===1603).length,0);
});

test('a crane swings only at a fighter directly beside it, not at its corners',t=>{
  // Crane 2787,4446 is 3x3: its south-west corner tile is 2786,4445.
  for(const [x,y,swings] of [[2786,4445,false],[2786,4449,false],[2790,4449,false],[2790,4445,false],[2786,4447,true],[2788,4449,true]]){
    const f=treusFixture(t);f.p.setLocation(new f.core.Location(x,y,0));
    t.mock.method(Math,'random',()=>0.999);
    f.encounter.start(f.p,f.boss,{introTicks:0});
    for(let i=0;i<9;i++)f.tick();
    const crane=f.npcs.find(n=>n.getId()===f.core.NpcIdentifiers.LOADING_CRANE&&n.getLocation().getX()===2787);
    assert.equal(f.animations.some(a=>a.npc===crane&&a.id===f.encounter.ids.craneAttack),swings,`${x},${y}`);
    assert.equal(f.damage.length>0,swings,`${x},${y} damage`);
    f.hooks.shutdown();
  }
});

test('the hint arrow is set on Treus as recorded, and his faded glide keeps him in view',t=>{
  const f=treusFixture(t),sent=[];
  const sender=f.p.getPacketSender();
  t.mock.method(sender,'sendVarbit',(id,value)=>{sent.push(['varbit',id,value]);return sender;});
  t.mock.method(sender,'clearHintArrow',()=>{sent.push(['reset']);return sender;});
  t.mock.method(sender,'sendEntityHint',npc=>{sent.push(['npc',npc]);return sender;});
  const state=f.encounter.start(f.p,f.boss,{introTicks:0});f.tick();
  assert.deepEqual(sent,[['varbit',14192,7],['reset'],['npc',f.boss]]);
  let guard=0;while(state.phase!=='faded'&&guard++<30)f.tick();
  const from=f.boss.getLocation().clone();
  let moved=false;
  while(state.phase==='faded'&&guard++<60){f.tick();if(!f.boss.getLocation().equals(from)){moved=true;assert.equal(f.boss.isTeleportingWithoutJump(),true);}}
  assert.ok(moved,'he glided');
  sent.length=0;f.hooks.area.postLeave(f.p,false);
  assert.deepEqual(sent,[['varbit',14192,0],['reset']]);
});

test('machinery ticks once per world cycle with two fighters and never targets an unengaged spectator',t=>{
  const f=treusFixture(t),p2=f.player(2783,4451),other=f.player(2783,4448);
  f.p.setLocation(new f.core.Location(2783,4450,0));f.record(p2);f.record(other);
  f.encounter.start(f.p,f.boss,{introTicks:0});
  const boss2=f.actor(f.core.NpcIdentifiers.TREUS_DAYTH,2788,4458,p2);f.encounter.start(p2,boss2,{introTicks:0});
  const cart=f.npcs.find(n=>n.getId()===f.encounter.ids.cart);
  f.tick();f.tick();f.tick();assert.equal(cart.getLocation().getY(),4447,'rolling, past the 2-tick start');
  const at=cart.getLocation().clone();f.tick(0,p2);f.tick(0,other);
  assert.ok(cart.getLocation().equals(at),'one step a world cycle, whoever is processed');
  for(let i=0;i<3;i++){f.tick();f.tick(0,p2);f.tick(0,other);}
  assert.equal(f.damage.filter(x=>x.player===other).length,0,'a spectator on the run is never hit');
  assert.equal(other.getLocation().toString(),'[2783, 4448, 0]','nor shoved');
  assert.equal(f.hooks.area.canAttack(p2,f.boss),false,'another fighter cannot attack the private boss');
});

test('leaving suspends hazards and preserves boss HP; re-entry cancels expiry and stale impacts',t=>{
  const f=treusFixture(t);f.encounter.start(f.p,f.boss,{introTicks:0});f.tick();f.boss.setHitpoints(61);
  assert.ok(f.encounter.get(f.p).pending.length);
  f.hooks.area.postLeave(f.p,false);f.p.setLocation(new f.core.Location(2800,4453,0));
  assert.equal(f.encounter.get(f.p).pending.length,0);assert.equal(f.encounter.get(f.p).suspended,true);
  f.p.setLocation(new f.core.Location(2798,4453,0));f.tick();
  assert.equal(f.encounter.get(f.p).suspended,false);assert.equal(f.boss.getHitpoints(),61);
  assert.equal(f.rolled.length,0);assert.equal(f.tasks[0].isRunning(),false);
  f.tasks[0].execute();assert.ok(f.encounter.get(f.p),'stale expiry cannot retire the resumed encounter');
});

for(const reason of ['logout','death','timeout','shutdown'])test(`Treus cleanup on ${reason} removes the encounter without awarding quest progress`,t=>{
  const f=treusFixture(t);f.encounter.start(f.p,f.boss,{introTicks:0});f.tick();
  if(reason==='logout')f.hooks.logout({player:f.p});
  if(reason==='death'){f.p.getSkillManager().setCurrentLevel(f.core.Skill.HITPOINTS,0,false);f.tick();}
  if(reason==='timeout'){f.hooks.area.postLeave(f.p,false);f.tasks[0].execute();}
  if(reason==='shutdown')f.hooks.shutdown();
  assert.equal(f.encounter.get(f.p),undefined);assert.equal(f.boss.isRegistered(),false);assert.equal(f.retired.length,1);
  assert.equal(f.p.getAttribute('quest.haunted_mine.stage'),undefined);
});

test('cart damage uses each fighter own post-movement position, not the first fighter turn',t=>{
  const f=treusFixture(t),p2=f.player(2783,4447);f.record(p2);
  f.p.setLocation(new f.core.Location(2783,4450,0));
  f.encounter.start(f.p,f.boss,{introTicks:0});
  f.encounter.start(p2,f.actor(f.core.NpcIdentifiers.TREUS_DAYTH,2788,4458,p2),{introTicks:0});
  const cart=f.npcs.find(n=>n.getId()===f.encounter.ids.cart);
  f.tick();f.tick(0,p2);f.tick();f.tick(0,p2);
  f.tick(); // The cart rolls onto 2783,4447, where p2 stood at the start of the cycle.
  assert.equal(cart.getLocation().getY(),4447);
  assert.equal(f.damage.filter(x=>x.player===p2).length,0,'no speculative damage before p2 moves');
  p2.setLocation(new f.core.Location(2798,4453,0));f.tick(0,p2);
  assert.equal(f.damage.filter(x=>x.player===p2).length,0,'p2 dodged before their own area turn');
  assert.equal(p2.getLocation().toString(),'[2798, 4453, 0]');
});

test('a cart cannot leave its assigned straight lane to chase a player on another rail',t=>{
  const f=treusFixture(t);f.p.setLocation(new f.core.Location(2785,4450,0));
  const cart=f.npcs.find(n=>n.getId()===f.encounter.ids.cart),before=cart.getLocation().clone();
  f.encounter.start(f.p,f.boss,{introTicks:0});for(let i=0;i<8;i++)f.tick();
  assert.ok(cart.getLocation().equals(before));
  assert.equal(f.damage.length,0);
});

test('real pickaxe impact reaches the player hit queue with reduced missiles-prayer damage',t=>{
  const f=treusFixture(t,{machinery:false,observeHits:false});
  t.mock.method(f.core.AccuracyFormulasDpsCalc,'rollAccuracy',()=>true);
  t.mock.method(f.core.PrayerHandler,'isActivated',(_p,id)=>id===f.core.PrayerHandler.PROTECT_FROM_MISSILES);
  const apply=f.core.CombatFactory.applyStyleDamage;
  t.mock.method(f.core.CombatFactory,'applyStyleDamage',(hit,max,options)=>{assert.equal(hit.isAccurate(),true);apply(hit,max,options);hit.setTotalDamage(15);});
  f.encounter.start(f.p,f.boss,{introTicks:0});f.tick();
  const flight = Math.floor(f.projectiles[0][3] / 30) + 1;
  for (let i=0;i<flight;i++) f.tick();
  assert.equal(f.p.getHitpoints(),89);
});

test('replacing a suspended encounter cannot let its old timeout retire the new actor',t=>{
  const f=treusFixture(t);f.encounter.start(f.p,f.boss,{introTicks:0});f.tick();
  f.hooks.area.postLeave(f.p,false);const old=f.tasks[0];
  const next=f.actor(f.core.NpcIdentifiers.TREUS_DAYTH,2788,4458,f.p);
  f.encounter.start(f.p,next,{introTicks:0});old.execute();
  assert.equal(f.boss.isRegistered(),false);assert.equal(next.isRegistered(),true);
  assert.equal(f.encounter.get(f.p).npc,next);assert.equal(f.retired.length,0);
});

test('the quest summon starts the controller and only its owned boss death unlocks the crystal key',t=>{
  const f=treusFixture(t),events=new Map(),deaths=[],interactions=new Map();
  const api=new Proxy({...f.api,
    persistAttribute(){},
    spawnNpc(def){return f.actor(def.id,def.x,def.y,def.owner);},
    onNpcDeath(fn){deaths.push(fn);},
    onCustomEvent(name,fn){const list=events.get(name)??[];list.push(fn);events.set(name,list);},
    emitCustomEvent(name,event){for(const fn of events.get(name)??[])fn(event);},
    onNpcInteraction(name,options){interactions.set(name,options);},
  },{get:(target,property)=>property in target?target[property]:()=>{}});
  require('../plugins/quests/quests/HauntedMine.Quest')(api);
  const quest=require('../plugins/quests/QuestRuntime').getRegisteredQuests().find(q=>q.key==='haunted_mine');
  quest.setStage(f.p,7);
  const summon={player:f.p,stepId:'jQG-HE',text:'A ghost appears.',handled:false};
  for(const fn of events.get('npc-dialogue:action')??[])fn(summon);
  assert.equal(summon.handled,true);assert.equal(quest.getStage(f.p),8);
  const boss=f.npcs.at(-1);assert.ok(boss.__hauntedMineEncounter,'the real quest hook starts the encounter');
  assert.equal(f.animations.find(a => a.npc === boss).id, f.core.CacheDefinitions.getSeqId('bossghost_summon'));
  assert.ok(f.sounds.some(s => s.args[0] === 1595), 'recorded summon sound on spawn');
  assert.equal(boss.__hauntedMineEncounter.readyAt - f.cycle(), 3);
  for(const fn of deaths)fn({npcId:boss.getId(),npc:boss,killer:f.player()});
  assert.equal(quest.getStage(f.p),8,'another killer cannot advance the owner quest');
  for(const fn of deaths)fn({npcId:boss.getId(),npc:boss,killer:f.p});
  assert.equal(quest.getStage(f.p),9);assert.equal(boss.__hauntedMineEncounter,undefined);
  for(const fn of deaths)fn({npcId:boss.getId(),npc:boss,killer:f.p});
  assert.equal(quest.getStage(f.p),9,'repeated death event does not advance further');
  const take=interactions.get('Innocent-looking key').Take;
  take({player:f.p,npcId:f.core.NpcIdentifiers.INNOCENT_LOOKING_KEY});
  assert.equal(quest.getStage(f.p),9,'captured: taking the key leaves stage 9');assert.equal(f.p.getInventory().getAmount(f.core.ItemIdentifiers.CRYSTAL_MINE_KEY),1);
  take({player:f.p,npcId:f.core.NpcIdentifiers.INNOCENT_LOOKING_KEY});
  assert.equal(f.p.getInventory().getAmount(f.core.ItemIdentifiers.CRYSTAL_MINE_KEY),1);
});

for (const [dx,dy,angle] of [[-1,1,512],[3,1,1536],[1,-1,0],[1,3,1024]]) {
  test(`crane faces the target side ${angle} before swinging`,t=>{
    const f=treusFixture(t),crane=f.npcs.find(n=>n.getId()===f.encounter.ids.crane);
    f.p.setLocation(new f.core.Location(2787+dx,4446+dy,0));
    f.encounter.start(f.p,f.boss,{introTicks:0});f.tick();
    assert.deepEqual(crane.getFaceAngle(),{angle,instant:true});
    assert.equal(f.damage.length,1);
  });
}
test('moving around a crane does not cancel a committed swing',t=>{
  const f=treusFixture(t);f.p.setLocation(new f.core.Location(2786,4447,0));
  f.encounter.start(f.p,f.boss,{introTicks:0});f.tick();
  f.p.setLocation(new f.core.Location(2790,4447,0));f.tick();
  assert.equal(f.damage.length,1,'the selected player still receives the captured delayed hit');
});
test('a shared crane does not deal damage opposite its visible swing or invent swings during cooldown',t=>{
  const f=treusFixture(t);f.p.setLocation(new f.core.Location(2786,4447,0));
  const p2=f.player(2790,4447),n2=f.actor(f.core.NpcIdentifiers.TREUS_DAYTH,2795,4450,p2);f.record(p2);
  f.encounter.start(f.p,f.boss,{introTicks:0});f.encounter.start(p2,n2,{introTicks:0});
  f.tick();f.hooks.area.process(p2);f.tick();f.hooks.area.process(p2);
  assert.equal(f.damage.filter(hit=>hit.player===p2).length,0);
});

test('the key remains on its configured crate rather than wandering into the enclosure',t=>{
  const f=treusFixture(t),key=f.actor(f.encounter.ids.key,2788,4455);
  key.getMovementCoordinator().setRadius(5);
  f.hooks.area.postEnter(key);
  assert.equal(key.getMovementCoordinator().getRadius(),0);
  assert.equal(f.hooks.area.canNpcStep(key),false);
  assert.equal(key.getLocation().toString(),'[2788, 4455, 0]');
});
test('crane faces and swings on the same tick; sound and damage follow the recorded timeline',t=>{
  const f=treusFixture(t),crane=f.npcs.find(n=>n.getId()===f.encounter.ids.crane);
  t.mock.method(Math,'random',()=>0.999);
  f.p.setLocation(new f.core.Location(2786,4447,0));
  f.encounter.start(f.p,f.boss,{introTicks:0});f.tick();
  const swings = f.animations.filter(a => a.npc === crane && a.id === f.encounter.ids.craneAttack);
  assert.equal(swings.length, 1); assert.equal(swings[0].cycle, f.cycle());
  assert.ok(crane.getFaceAngle()); assert.equal(f.damage.length, 1);
  assert.ok(f.sounds.some(s => s.args[0] === 1608 && s.cycle === f.cycle()));
  assert.ok(f.animations.some(a => a.npc === f.boss && a.id === f.encounter.ids.summon && a.cycle === f.cycle()));
  f.tick(); assert.deepEqual(f.damage.map(h => h.damage), [10]);
  f.tick(); assert.equal(f.damage.length, 1, 'no duplicate hit');
});

test('Treus uses one persistent combat interaction instead of sending facing tiles every tick',t=>{
  const f=treusFixture(t,{machinery:false}),targets=[];
  const attack=f.boss.getCombat().attack.bind(f.boss.getCombat());
  t.mock.method(f.boss.getCombat(),'attack',p=>{targets.push(p);attack(p);});
  t.mock.method(f.boss,'faceTile',()=>assert.fail('do not send per-tick facing tiles'));
  f.encounter.start(f.p,f.boss,{introTicks:0});f.tick();
  assert.equal(f.boss.getCombat().getTarget(),f.p);
  assert.equal(f.boss.getInteractingMobile(),f.p);
  f.p.setLocation(new f.core.Location(2797,4452,0));f.tick();
  assert.equal(f.boss.getInteractingMobile(),f.p);
  assert.equal(targets.length,1,'set the target on engagement, not every tick');
});
test('captured: a hit landing on the fade-out tick counts, one landing while faded does not', t => {
  const f = treusFixture(t, { machinery: false });
  const state = f.encounter.start(f.p, f.boss, { introTicks: 0 }); f.tick();
  const hit = () => { let zeroed = false; f.hooks.hit({ npc: f.boss, hit: { getAttacker: () => f.p, setTotalDamage(v) { if (v === 0) zeroed = true; } } }); return zeroed; };
  hit(); f.tick(state.nextFade - f.cycle());
  assert.equal(state.phase, 'fading');
  assert.equal(f.boss.isUntargetable(), false, 'pending projectile hits still reach him on the fade-out tick');
  assert.equal(hit(), false, 'ticks 1611, 1632 and 1653: the hit lands with the fade-out');
  f.tick();
  assert.equal(state.phase, 'faded'); assert.equal(f.boss.isUntargetable(), true);
  assert.equal(hit(), true);
});

test('fade-out, gliding, fade-in and body restoration follow distinct recorded ticks', t => {
  const f = treusFixture(t, { machinery: false });
  const state = f.encounter.start(f.p, f.boss, { introTicks: 0 }); f.tick();
  f.hooks.hit({ npc: f.boss, hit: { getAttacker: () => f.p, setTotalDamage() {} } });
  f.tick(state.nextFade - f.cycle());
  const fadeAt = f.cycle();
  assert.equal(state.phase, 'fading'); assert.equal(f.boss.getNpcTransformationId(), -1);
  assert.equal(f.animations.at(-1).id, f.encounter.ids.fadeOut);
  assert.ok(f.sounds.some(s => s.args[0] === 1599 && s.cycle === fadeAt));
  assert.ok(f.sounds.some(s => s.args[0] === 1598 && s.cycle === fadeAt));
  assert.ok(state.appearAt - fadeAt >= 5 && state.appearAt - fadeAt <= 17);
  let from = f.boss.getLocation().clone();
  while (state.phase !== 'appearing') {
    f.tick();
    const at = f.boss.getLocation();
    const steps = Math.abs(at.getX() - from.getX()) + Math.abs(at.getY() - from.getY());
    assert.ok(steps >= 1 && steps <= 2, `glide advances one or two tiles, got ${steps}`);
    assert.equal(f.boss.getNpcTransformationId(), f.encounter.ids.faded);
    assert.equal(f.hooks.area.canAttack(f.p, f.boss), false);
    from = at.clone();
  }
  assert.equal(f.cycle(), state.appearAt);
  assert.equal(f.animations.at(-1).id, f.encounter.ids.fadeIn);
  assert.equal(f.boss.getInteractingMobile(), f.p);
  assert.ok(f.sounds.some(s => s.args[0] === 1601 && s.cycle === f.cycle()));
  state.nextAttack = f.cycle() + 1;
  const priorAnimations = f.animations.length;
  f.tick();
  assert.equal(state.phase, 'visible'); assert.equal(f.boss.getNpcTransformationId(), -1);
  assert.equal(f.animations.length, priorAnimations, 'attack does not overwrite fade-in at restoration');
});
test('real crane impact lands on the turn after its swing, with hit queues processed before areas',t=>{
  const f=treusFixture(t,{observeHits:false});
  t.mock.method(Math,'random',()=>0.999);
  f.p.setLocation(new f.core.Location(2786,4447,0));
  f.encounter.start(f.p,f.boss,{introTicks:0});f.tick();
  assert.equal(f.p.getHitpoints(),99);
  f.tick();assert.equal(f.p.getHitpoints(),89);
  const session=f.p.getSession();session.player=f.p;
  assert.deepEqual(session.createActorUpdates(f.p,99,true).hits,[{type:16,damage:10}]);
});

test('an unserved rail does not suppress the first attack before the player attacks Treus',t=>{
  const f=treusFixture(t,{machinery:false});
  // These cache rails sit at the entrance to the key crate; there is no cart in this fixture.
  f.p.setLocation(new f.core.Location(2788,4454,0));
  const state=f.encounter.start(f.p,f.boss,{introTicks:2});
  f.tick();assert.equal(f.projectiles.length,0,'introduction is still protected');
  f.tick();assert.equal(state.engaged,false,'player has not attacked yet');
  assert.equal(f.boss.getCombat().getTarget(),f.p);
  assert.equal(f.projectiles.length,1,'Treus attacks immediately after introduction');
  f.tick(Math.ceil(f.projectiles[0][3] / 30));assert.equal(f.rolled.length,1,'first attack reaches the player without retaliation');
});
test('Treus reacquires his combat-facing target after fading and releases it on leaving',t=>{
  const f=treusFixture(t,{machinery:false}),state=f.encounter.start(f.p,f.boss,{introTicks:0});f.tick();
  f.hooks.hit({npc:f.boss,hit:{getAttacker:()=>f.p,setTotalDamage(){}}});
  f.tick(state.nextFade-f.cycle());assert.equal(f.boss.getCombat().getTarget(),null);
  while (state.phase !== 'visible') f.tick();
  assert.equal(f.boss.getCombat().getTarget(),f.p);
  f.hooks.area.postLeave(f.p,false);assert.equal(f.boss.getCombat().getTarget(),null);
});
test('ordinary NPC combat processing retains the scripted target without adding a second attack',t=>{
  const f=treusFixture(t,{machinery:false}),method=new f.hooks.Method();
  t.mock.method(f.core.CombatFactory,'getMethod',()=>method);
  const state=f.encounter.start(f.p,f.boss,{introTicks:0});f.tick();
  state.firstFadeAt=null; // isolate combat processing from the captured unprompted first glide
  for(let i=0;i<5;i++){
    f.boss.setNeedsPlacement(false);f.boss.setTeleporting(false);
    f.boss.getCombat().preMovementProcess();f.boss.getCombat().postMovementProcess();f.tick();
    assert.equal(f.boss.getCombat().getTarget(),f.p);
    assert.equal(f.boss.getInteractingMobile(),f.p);
  }
  assert.deepEqual(method.hits(f.boss,f.p),[]);
});

test('hazard summons animate faded Treus and play the initial sound once', t => {
  const f = treusFixture(t, { machinery: false });
  const state = f.encounter.start(f.p, f.boss, { introTicks: 0 }); f.tick();
  state.phase = 'faded'; state.appearAt = f.cycle() + 20; state.glidePath = [];
  state.nextAttack = f.cycle() + 1; f.tick();
  assert.equal(f.animations.at(-1).id, f.encounter.ids.summon);
  assert.ok(f.sounds.some(s => s.args[0] === 1602 && s.cycle === f.cycle()));
  assert.equal(f.sounds.filter(s => s.args[0] === 1594).length, 1);
});

test('floor-summoned pickaxes have graphic, sound, no NPC source and flight-based impacts', t => {
  const f = treusFixture(t, { machinery: false });
  f.encounter.start(f.p, f.boss, { introTicks: 0 }); f.tick();
  const projectile = f.projectiles[0], graphic = f.graphics[0];
  assert.equal(graphic.args[0].id, f.encounter.ids.pickaxeSummon);
  assert.ok(graphic.args[1].equals(projectile[0]));
  assert.equal(projectile[0].equals(f.boss.getLocation()), false);
  assert.equal(graphic.args[0].height, 50);
  assert.equal(projectile[8], 20); assert.equal(projectile[11], undefined, 'floor source is not attached to Treus');
  assert.ok(projectile[3] >= 36 && projectile[3] <= 68, 'flight spans the captured two/three tick impact windows');
  assert.ok(f.sounds.some(s => s.args[0] === 1611));
  const d = Math.max(Math.abs(projectile[0].getX() - f.p.getLocation().getX()), Math.abs(projectile[0].getY() - f.p.getLocation().getY()));
  assert.ok(d >= 1 && d <= 5);
  assert.equal(projectile[3], 28 + 8 * d);
  assert.deepEqual([projectile[5], projectile[6], projectile[9]], [0, 0, 0]);
  const expected = f.cycle() + Math.floor(projectile[3] / 30);
  while (f.cycle() < expected - 1) f.tick();
  assert.equal(f.rolled.length, 0); f.tick(); assert.equal(f.rolled.length, 1);
});
test('default introduction accepts player attacks at tick three and hazards are active by four', t => {
  const f = treusFixture(t, { machinery: false }); const s = f.encounter.start(f.p, f.boss);
  f.tick(2); assert.equal(f.hooks.area.canAttack(f.p, f.boss), false);
  f.tick(); assert.equal(f.hooks.area.canAttack(f.p, f.boss), null);
  assert.equal(s.phase, 'visible'); assert.ok(f.projectiles.length);
});

for (const duration of [5, 17]) test(`recorded ${duration}-tick glide window keeps individual steps within two tiles`, t => {
  const f = treusFixture(t, { machinery: false });
  const state = f.encounter.start(f.p, f.boss, { introTicks: 0 }); f.tick();
  f.boss.moveTo(new f.core.Location(2778, 4443, 0));
  const length = at => Math.abs(at.getX() - 2778) + Math.abs(at.getY() - 4443);
  const choices = f.encounter.reachable(f.p).filter(at => length(at) >= 5 && length(at) <= 34);
  const index = choices.findIndex(at => Math.max(5, Math.ceil(length(at) / 2)) === duration);
  assert.ok(index >= 0, 'real room has a reachable endpoint for this recorded window');
  t.mock.method(Math, 'random', () => (index + 0.5) / choices.length);
  f.hooks.hit({ npc: f.boss, hit: { getAttacker: () => f.p, setTotalDamage() {} } });
  f.tick(state.nextFade - f.cycle());
  const began = f.cycle(); assert.equal(state.appearAt - began, duration);
  let prior = f.boss.getLocation().clone();
  for (let i = 1; i <= duration; i++) {
    f.tick(); const at = f.boss.getLocation();
    const moved = Math.abs(at.getX() - prior.getX()) + Math.abs(at.getY() - prior.getY());
    assert.ok(moved >= 1 && moved <= 2);
    assert.equal(f.boss.getNpcTransformationId(), f.encounter.ids.faded);
    prior = at.clone();
  }
  assert.equal(state.phase, 'appearing');
  assert.equal(f.animations.filter(a => a.id === f.encounter.ids.fadeIn).at(-1).cycle, began + duration);
  f.tick(); assert.equal(state.phase, 'visible'); assert.equal(f.boss.getNpcTransformationId(), -1);
});
