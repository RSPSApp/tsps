// Real impacts share one HitQueue drain: resolved damage must count toward the hound threshold.
process.env.DISABLE_PLAYER_BOTS = '1';
const assert=require('node:assert/strict'),path=require('node:path');
const {before,test}=require('node:test');
require('../dist/Server').Server.installProductionPathResolver();
const {CachePipeline}=require('../dist/game/cache/CachePipeline');
const {PluginManager:PM}=require('../dist/plugins/PluginManager');
const {Player}=require('../dist/game/entity/impl/player/Player');
const {PlayerSession}=require('../dist/net/PlayerSession');
const Common=require('../plugins/bosses/wildernessbosses/Common.WildernessBosses');
const Vetion=require('../plugins/bosses/wildernessbosses/Vetion.WildernessBosses');
let c,index=9700;
before(async()=>{
 await CachePipeline.initialize(path.resolve(__dirname,'..'));
 c=PM.getCoreApi();c.RegionManager.init();
 const api=PM.createApi('WildernessBosses');Common.attach(api);Vetion.attach(api);
});
function encounter(t,id=6611){
 let cycle=100;const tasks=[];
 t.mock.method(c.World,'getProcessCycle',()=>cycle);
 t.mock.method(c.TaskManager,'submit',task=>{task.setRunning(true);tasks.push(task);});
 t.mock.method(c.ObjectManager,'register',()=>{});
 const boss=new c.NPC(id,new c.Location(id===6611?3291:1883,id===6611?10198:11545,id===6611?1:0));
 boss.setRegistered(true);boss.setNeedsPlacement(false);boss.setHitpoints(boss.getMaxHitpoints());
 // Select walkable hound tiles deterministically; these probes test phase state, not spawn RNG.
 let sign=1;
 t.mock.method(Common,'randomBetween',()=>{sign*=-1;return sign*4;});
 t.mock.method(Common,'open',()=>true);
 const players=Array.from({length:3},()=>{
  const channel={kind:'test',remoteAddress:'127.0.0.1',isOpen:()=>true,send:()=>true,close(){},onData(){},onError(){},onClose(){}};
  const p=new Player(new PlayerSession(channel));p.setIndex(index++);p.setUsername('houndtest'+index);p.setRegistered(true);
  p.setLocation(boss.getLocation().transform(-1,0));p.needsPlacement=false;return p;
 });
 const method=new(class extends c.CombatMethod{type(){return c.CombatType.MELEE;}})();
 const hit=(damage,who=0,target=boss,delay=1)=>{
  const h=new c.PendingHit(players[who],target,method,{rollAccuracy:false,delay:0});h.setTotalDamage(damage);
  target.getCombat().getHitQueue().addPendingHit(h,cycle+delay);return h;
 };
 const tick=(n=1)=>{while(n--){cycle++;for(const task of [...tasks])if(task.isRunning())task.tick();boss.getCombat().getHitQueue().process(cycle);}};
 const queued=()=>c.World.getAddNPCQueue().filter(n=>n.__wildernessBoss===boss);
 t.after(()=>{for(const p of players)p.setRegistered(false);boss.setRegistered(false);const q=c.World.getAddNPCQueue();for(let i=q.length-1;i>=0;i--)if(q[i].__wildernessBoss===boss)q.splice(i,1);});
 return{boss,players,tasks,hit,tick,queued,id};
}
for(const id of [6611,11993]){
 const amount=id===6611?80:50;
 test(`${id}: same-tick group hits summon exactly two hounds at +3 ticks`,t=>{
  const f=encounter(t,id),initial=f.boss.getHitpoints();
  f.hit(amount,0);f.hit(amount,1);f.tick();assert.equal(f.boss.getHitpoints(),initial-amount*2);
  f.tick(2);assert.equal(f.queued().length,0,'not early');f.tick();assert.equal(f.queued().length,2);
  f.tick(5);assert.equal(f.queued().length,2,'not duplicated');
 });
 test(`${id}: a third group hit is reduced while the summon is pending`,t=>{
  const f=encounter(t,id),initial=f.boss.getHitpoints();f.hit(amount,0);f.hit(amount,1);const third=f.hit(20,2);f.tick();
  assert.equal(third.getTotalDamage(),2);assert.equal(f.boss.getHitpoints(),initial-amount*2-2);f.tick(3);assert.equal(f.queued().length,2);
 });
 test(`${id}: already-below-half recovery schedules missing hounds`,t=>{
  const f=encounter(t,id);f.boss.setHitpoints(50);const h=f.hit(20);f.tick();assert.equal(h.getTotalDamage(),2);
  f.tick(3);assert.equal(f.queued().length,2);
 });
 test(`${id}: separated impacts retain the normal threshold behavior`,t=>{
  const f=encounter(t,id);f.hit(amount);f.tick();assert.equal(f.queued().length,0);f.hit(amount,1);f.tick();f.tick(3);assert.equal(f.queued().length,2);
 });
 test(`${id}: future projectile damage does not summon hounds early`,t=>{
  const f=encounter(t,id);f.hit(amount,0);f.hit(amount,1,f.boss,10);f.tick(5);assert.equal(f.queued().length,0);
  f.tick(5);assert.equal(f.queued().length,0);f.tick(3);assert.equal(f.queued().length,2);
 });
 test(`${id}: queued and registered hounds both protect the boss; last death releases protection`,t=>{
  const f=encounter(t,id);f.hit(amount);f.hit(amount,1);f.tick(4);const hounds=f.queued();assert.equal(hounds.length,2);
  const inGap=f.hit(20);f.tick();assert.equal(inGap.getTotalDamage(),0,'add queue counts before registration');
  for(const h of hounds){c.World.getAddNPCQueue().splice(c.World.getAddNPCQueue().indexOf(h),1);h.setRegistered(true);}
  const protectedHit=f.hit(20);f.tick();assert.equal(protectedHit.getTotalDamage(),0);
  hounds[0].setHitpoints(0);const oneAlive=f.hit(20);f.tick();assert.equal(oneAlive.getTotalDamage(),0);
  hounds[1].setHitpoints(0);const released=f.hit(20);f.tick();assert.equal(released.getTotalDamage(),20);
 });
 test(`${id}: reset during summon cancels the old encounter callback`,t=>{
  const f=encounter(t,id);f.hit(amount);f.hit(amount,1);f.tick();
  Common.FIGHTS.get(id===6611?'vetion':'calvarion').reset(f.boss);f.boss.setHitpoints(f.boss.getMaxHitpoints());
  f.tick(5);assert.equal(f.queued().length,0);f.hit(amount);f.hit(amount,1);f.tick(4);assert.equal(f.queued().length,2,'fresh encounter still works');
 });
 test(`${id}: reset removes unregistered summons from the add queue`,t=>{
  const f=encounter(t,id);f.hit(amount);f.hit(amount,1);f.tick(4);assert.equal(f.queued().length,2);
  Common.FIGHTS.get(id===6611?'vetion':'calvarion').reset(f.boss);assert.equal(f.queued().length,0);f.tick(3);assert.equal(f.queued().length,0);
 });
 test(`${id}: rebirth supports its own second-form hounds`,t=>{
  const f=encounter(t,id);f.boss.setHitpoints(1);assert.equal(PM.emitNpcBeforeDeath({npc:f.boss,preventDeath:false}),true);
  f.tick(5);assert.equal(f.boss.getId(),id===6611?6612:11994);f.hit(amount);f.hit(amount,1);f.tick(4);
  assert.equal(f.queued().length,2);assert.ok(f.queued().every(h=>h.getId()===(id===6611?6614:12108)));
 });
 test(`${id}: five minutes in the second form reverts to the first at the same hitpoints, hounds not fought again`,t=>{
  const f=encounter(t,id);f.boss.setHitpoints(1);PM.emitNpcBeforeDeath({npc:f.boss,preventDeath:false});f.tick(5);
  assert.equal(f.boss.getId(),id===6611?6612:11994);
  f.hit(amount);f.hit(amount,1);f.tick(4);assert.equal(f.queued().length,2);
  for(const h of f.queued())h.setHitpoints(0);
  f.boss.setHitpoints(37);
  f.tick(490);assert.equal(f.boss.getId(),id===6611?6612:11994,'still in his second form before five minutes');
  f.tick(20);assert.equal(f.boss.getId(),id,'reverted to his first form');assert.equal(f.boss.getHitpoints(),37,'at the hitpoints he had');
  f.hit(20);f.tick(4);assert.ok(f.queued().every(h=>h.getId()===(id===6611?6614:12108)),'the killed greater hounds are not summoned again');
  f.boss.setHitpoints(1);PM.emitNpcBeforeDeath({npc:f.boss,preventDeath:false});f.tick(5);
  assert.equal(f.boss.getId(),id===6611?6612:11994,'second rebirth');
  const queuedAtRebirth=f.queued().length;
  const crossed=f.hit(amount);f.hit(amount,1);f.tick(4);
  assert.equal(crossed.getTotalDamage(),amount,'no hounds: no immunity and no tenth damage');
  assert.equal(f.queued().length,queuedAtRebirth,'the greater hounds are not summoned again after the second rebirth');
  const after=f.hit(20);f.tick();assert.equal(after.getTotalDamage(),20,'still no hound immunity');
 });
 test(`${id}: a revert during the hellhound delay schedules his first-form hounds on the next hit`,t=>{
  const f=encounter(t,id);f.boss.setHitpoints(1);PM.emitNpcBeforeDeath({npc:f.boss,preventDeath:false});f.tick(5);
  assert.equal(f.boss.getId(),id===6611?6612:11994);
  f.tick(497);f.hit(amount);f.hit(amount,1);f.tick();
  f.tick(10);
  assert.equal(f.boss.getId(),id,'reverted while the greater-hound summon was pending');
  assert.equal(f.queued().length,0,'the pending greater hounds never spawned');
  const recovered=f.hit(20);f.tick();
  assert.equal(recovered.getTotalDamage(),2,'a tenth while the rescheduled summon is pending');
  f.tick(3);
  assert.equal(f.queued().length,2);
  assert.ok(f.queued().every(h=>h.getId()===(id===6611?6613:12107)),'his first-form hounds');
 });
 test(`${id}: reset during rebirth cannot be overwritten by its old transformation tasks`,t=>{
  const f=encounter(t,id);f.boss.setHitpoints(1);PM.emitNpcBeforeDeath({npc:f.boss,preventDeath:false});f.tick(2);
  Common.FIGHTS.get(id===6611?'vetion':'calvarion').reset(f.boss);f.boss.setHitpoints(f.boss.getMaxHitpoints());f.tick(8);
  assert.equal(f.boss.getId(),id);assert.equal(f.queued().length,0);
 });
}

// Independent lifecycle regressions: deferred actions must not outlive their encounter.
for (const id of [6611, 11993]) {
  const amount = id === 6611 ? 80 : 50;

  test(`${id}: deregistration before the summon deadline drops the pending hounds`, (t) => {
    const f = encounter(t, id);
    f.hit(amount);
    f.hit(amount, 1);
    f.tick();
    f.boss.setRegistered(false);
    f.tick(5);
    assert.equal(f.queued().length, 0);
  });

  test(`${id}: final-form death before the summon deadline drops the pending hounds`, (t) => {
    const f = encounter(t, id);
    f.boss.setHitpoints(1);
    PM.emitNpcBeforeDeath({ npc: f.boss, preventDeath: false });
    f.tick(5);
    f.hit(amount);
    f.hit(amount, 1);
    f.tick();
    f.boss.setHitpoints(0);
    PM.emitNpcBeforeDeath({ npc: f.boss, preventDeath: false });
    f.tick(5);
    assert.equal(f.queued().length, 0);
  });

  for (const kind of ['lightning', 'bash']) {
    test(`${id}: reset prevents stale ${kind} damage after its positive control lands`, (t) => {
      const f = encounter(t, id);
      const Caves = require('../plugins/bosses/wildernessbosses/Caves.WildernessBosses');
      t.mock.method(Caves, 'playersIn', () => f.players);
      t.mock.method(Common, 'randomBetween', () => 0);
      t.mock.method(Math, 'random', () => kind === 'bash' ? 0 : 0.9);
      let landed = 0;
      t.mock.method(Common, 'bossHit', () => { landed++; });
      const method = c.CombatFactory.getMethod(f.boss);
      method.start(f.boss, f.players[0]);
      f.tick(3);
      assert.ok(landed > 0, 'the same attack without a reset reaches a player');
      landed = 0;
      method.start(f.boss, f.players[0]);
      Common.FIGHTS.get(id === 6611 ? 'vetion' : 'calvarion').reset(f.boss);
      f.tick(4);
      assert.equal(landed, 0);
    });
  }
}
