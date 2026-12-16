// Focused controller reuse: real normal combat classes, isolated instance lifecycle,
// and the Echo service protocol. No server, save mutation, or invented Echo mechanics.
const assert = require('node:assert/strict');
const { test, before, afterEach } = require('node:test');
require('../dist/Server').Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const base = require('../dist/plugins/PluginManager').PluginManager.getCoreApi();
const Cerberus = require('../plugins/bosses/cerberus/Echo.Cerberus');
const Queen = require('../plugins/bosses/kalphitequeen/Echo.KalphiteQueen');
const Kings = require('../plugins/bosses/dagannothkings/Echo.DagannothKings');
const CommonCerberus = require('../plugins/bosses/cerberus/Common.Cerberus');
const Lair = require('../plugins/bosses/cerberus/Lair.Cerberus');
const CommonKings = require('../plugins/bosses/dagannothkings/Common.DagannothKings');
const controllers = { cerberus: Cerberus, 'kalphite-queen': Queen, 'dagannoth-kings': Kings };
const starts = { cerberus: [1292, 1254, 0], 'kalphite-queen': [3508, 9497, 2], 'dagannoth-kings': [1910, 4367, 0] };
const hooks = new Map(), providers = new Map(), configured = [], events = [], tasks = [], spawned = [], objects = [];
const CerberusCombat = require('../plugins/bosses/cerberus/Combat.Cerberus');
const KingMethods = { rex: require('../plugins/bosses/dagannothkings/Fight.Rex.DagannothKings'),
  prime: require('../plugins/bosses/dagannothkings/Fight.Prime.DagannothKings'), supreme: require('../plugins/bosses/dagannothkings/Fight.Supreme.DagannothKings') };
/** The normal ids each Echo encounter spawns, and the normal controller each runs. */
const normal = {
  cerberus: { ids: () => [CommonCerberus.ids.npcs.attacking], method: () => CerberusCombat.combatClass() },
  'kalphite-queen': { ids: () => [base.NpcIdentifiers.KALPHITE_QUEEN_2], method: npc => providers.get(npc.id) },
  'dagannoth-kings': { ids: () => [CommonKings.REX_ID, CommonKings.PRIME_ID, CommonKings.SUPREME_ID], method: npc => KingMethods[npc.__echoKingRole].methodClass() },
};
let denied = false, spawnFailure = false, token = 0;
class Area extends base.PrivateArea {
  constructor() { super(); this.entities = []; this.destroyed = false; }
  add(actor) { this.entities.push(actor); actor.area = this; actor.setArea?.(this); }
  enter(actor) { this.add(actor); }
  getPlayers() { return this.entities.filter(actor => actor.isPlayer?.()); }
  isDestroyed() { return this.destroyed; }
  destroy() { this.destroyed = true; for (const actor of this.entities) if (actor.isNpc?.()) actor.registered = false; this.entities = []; }
  postLeave(actor) { this.entities = this.entities.filter(other => other !== actor); actor.area = null; }
}
const movement = { setBlockMovement: () => movement, reset: () => movement };
function actor(id, x, y, z) {
  const npc = { id, transform: -1, at: new base.Location(x,y,z), hp: 10, profile: { hp: 10, speed: 4, max: 1 }, area: null, registered: true,
    isNpc:()=>true,isPlayer:()=>false,getAsNpc:()=>npc,getId:()=>npc.transform>=0?npc.transform:id,getRealId:()=>id,
    getLocation:()=>npc.at,getPrivateArea:()=>npc.area,isRegistered:()=>npc.registered,getHitpoints:()=>npc.hp,
    getMaxHitpoints:()=>npc.profile.hp,getBaseAttackSpeed:()=>npc.profile.speed,getCurrentDefinition:()=>({getAttackSpeed:()=>npc.profile.speed,getMaxHit:()=>npc.profile.max,getHitpoints:()=>npc.profile.hp}),
    getCombat:()=>({reset(){},attack(target){npc.target=target},getTarget:()=>npc.target,getHitQueue:()=>({clear(){}}),extendAttackDelay(){},setAttackDelay(){},removeDamager(who){npc.credit?.delete(who)},addDamage(who,amount){(npc.credit??=new Map()).set(who,amount)}}),
    prayers:[],setPrayerActive(id,on){npc.prayers[id]=on},headIcon:-1,setHeadIcon(icon){npc.headIcon=icon},getHeadIcon:()=>npc.headIcon,showHealthBar(){npc.barShown=true},setPositionToFace(){},
    getSize:()=>3,setFlag(){},setUntargetable(value){npc.untargetable=value},setHitpoints(value){npc.hp=value},
    setNpcTransformationId(value){npc.transform=value},getNpcTransformationId:()=>npc.transform,performAnimation(){},performGraphic(){},
    getMovementQueue:()=>movement,isDyingFunction:()=>false,getPlayersWithinDistance:()=>[] };
  return npc;
}
function player(boss) {
  const attrs = new Map(), p={area:null, at:new base.Location(...starts[boss]),messages:[],
    isPlayer:()=>true,isNpc:()=>false,getAsPlayer:()=>p,getLocation:()=>p.at,getPrivateArea:()=>p.area,
    getAttribute:key=>attrs.get(key),setAttribute:(key,value)=>attrs.set(key,value),moveTo:at=>p.at=at,setLocation:at=>p.at=at,
    getHitpoints:()=>99,isRegistered:()=>true,sendMessage:text=>p.messages.push(text),getPacketSender:()=>({sendConfig(){}}),
    slayer:99,getSkillManager:()=>({getMaxLevel:()=>p.slayer}),boxes:0,getDialogueManager:()=>({startDialogues(){p.boxes++}})};
  return p;
}
function emit(name, event) {
  events.push({name,event});
  if(name==='echo-boss:claim') { if(!denied) event.token=`token-${++token}`; return; }
  if(name==='echo-boss:validate') { event.valid=!denied; return; }
  // Stands in for EchoBosses dressing the normal boss: per-instance HP, speed and max hit.
  // As Sessions does, only the first dressing sets the hitpoints; a form change keeps the damage.
  if(name==='echo-boss:configure') { configured.push({boss:event.boss,role:event.role,id:event.npc.getId()});
    const fresh=!event.npc.dressed;event.npc.dressed=true;event.npc.profile={hp:event.boss==='dagannoth-kings'?1800:900,speed:7,max:61};if(fresh)event.npc.hp=event.npc.profile.hp;
    event.maxHits=[{label:'melee',maxHit:38},{label:'ranged',maxHit:35},{label:'magic',maxHit:49}];event.configured=true;return; }
  for(const fn of hooks.get(name)??[])fn(event);
  // Echo Cerberus lets the player in after the winch's passage, shows the box again, and brings her in
  // the tick after the player's first input closes it (this player's box closes at once): run each step now.
  if(name==='echo-boss:start'&&event.boss==='cerberus') for(let step=0;step<6&&tasks.length;step++){for(const task of tasks.splice(0))task.execute();event.player.area?.process?.(event.player);}
}
const attach = (name,fn) => hooks.set(name,[...(hooks.get(name)??[]),fn]);
const core={...base,PrivateArea:Area,TaskManager:{submit:task=>tasks.push(task)},
  World:{getNpcsNear:()=>[],getProcessCycle:()=>0},ObjectManager:{register:obj=>objects.push(obj),deregister:obj=>objects.splice(objects.indexOf(obj),1)}};
const api=new Proxy({core,emitCustomEvent:emit,persistAttribute(){},registerArea(){},registerNpcCombatMethodProvider:(list,ctor)=>list.forEach(id=>providers.set(id,ctor)),
  spawnNpc:def=>{if(spawnFailure)return null;const npc=actor(def.id,def.x,def.y,def.z);spawned.push(npc);return npc;},removeNpc:npc=>npc.registered=false,
  onCustomEvent:attach,onNpcDeath:fn=>attach('death',fn),onNpcBeforeDeath:fn=>attach('beforeDeath',fn),onPlayerLogin:fn=>attach('login',fn),onServerShutdown:fn=>attach('shutdown',fn)},
  {get:(target,key)=>target[key]??(()=>{})});
before(async()=>{
  await CachePipeline.initialize(process.cwd());
  CommonCerberus.init(api);Lair.attach(api);Cerberus(api);CommonKings.init(api);Kings(api);
  require('../plugins/bosses/kalphitequeen/Encounter.KalphiteQueen')(api);Queen(api);
});
afterEach(()=>{
  for(const [boss,module] of Object.entries(controllers)) for(const session of [...module._test.sessions.values()]) {
    if(boss==='cerberus') module._test.release(session);else module._test.end(session);
  }
  denied=false;spawnFailure=false;events.length=0;spawned.length=0;tasks.length=0;objects.length=0;configured.length=0;
});
for(const boss of Object.keys(controllers))test(`${boss}: spawns the normal boss privately, dressed with Echo stats, on the normal method`,()=>{
  const p=player(boss),request={player:p,boss,handled:false};emit('echo-boss:start',request);
  const session=controllers[boss]._test.sessions.get(p);assert.ok(session);assert.equal(request.handled,true);
  assert.equal(p.area,session.area);const bosses=spawned.filter(npc=>!npc.__echoKingsCreature);
  assert.deepEqual(bosses.map(npc=>npc.id),normal[boss].ids(),'the normal boss ids');
  assert.deepEqual(configured.map(row=>row.id),normal[boss].ids(),'each actor configured once as it spawns');
  for(const npc of bosses) {assert.equal(npc.area,p.area);assert.equal(npc.__skipDefaultRespawn,true);assert.equal(npc.hp,boss==='dagannoth-kings'?1800:900);
    const Method=normal[boss].method(npc);assert.ok(Method);assert.equal(new Method().attackSpeed(npc),7,'the per-instance Echo attack speed');}
  if(boss==='cerberus') {
    const fight=session.fight;assert.ok(fight,'the Echo fight runs on its own tick task');assert.equal(session.arena.fight,null,'not the normal fight');
    assert.deepEqual(new (normal[boss].method(bosses[0]))().hits(bosses[0],p),[],'none of the normal Cerberus hits');
    fight.howl();assert.equal(spawned.length,4);assert.ok(spawned.every(npc=>npc.area===session.area),'summoned souls stay private');
    assert.ok(objects.length>0&&objects.every(object=>object.getPrivateArea()===session.area),'firewall belongs to the instance');
  }
});
for(const boss of Object.keys(controllers))test(`${boss}: rejection/spawn failure releases safely without completion`,()=>{
  const p=player(boss);denied=true;emit('echo-boss:start',{player:p,boss});assert.equal(spawned.length,0);assert.equal(p.area,null);
  denied=false;spawnFailure=true;emit('echo-boss:start',{player:p,boss});
  // Cerberus spawns after the player is inside: her failure puts them out and destroys the instance.
  assert.equal(controllers[boss]._test.sessions.size,0);assert.ok(p.area===null||p.area.isDestroyed());
  assert.equal(events.filter(row=>row.name==='echo-boss:release').length,1);
  assert.equal(events.some(row=>row.name==='echo-boss:completed'),false);
  // Cerberus: the winch's box and the one after the move; she failed to appear after that.
  if(boss==='cerberus')assert.equal(p.boxes,2,'the two entry boxes, none after the failed appearance');
});
test('Echo Cerberus needs 91 Slayer (the cache\'s leagues_echo_cerberus row) but no task',()=>{
  const p=player('cerberus');p.slayer=90;emit('echo-boss:start',{player:p,boss:'cerberus'});
  assert.equal(spawned.length,0);assert.equal(events.some(row=>row.name==='echo-boss:claim'),false,'refused before claiming a session');
  assert.deepEqual(p.messages,['You need a Slayer level of 91 to fight the Echo of Cerberus.']);
  p.slayer=91;emit('echo-boss:start',{player:p,boss:'cerberus'});assert.equal(spawned.length,1);
});
test('Cerberus completes only once and retains normal-task exemption only for its Echo actor',()=>{
  const p=player('cerberus');emit('echo-boss:start',{player:p,boss:'cerberus'});const session=Cerberus._test.sessions.get(p),npc=session.arena.cerberus;
  assert.equal(CommonCerberus.onTask(p,npc),true);assert.equal(CommonCerberus.isCerberus(npc),true);
  emit('death',{npc,killer:p});emit('death',{npc,killer:p});assert.equal(events.filter(row=>row.name==='echo-boss:completed').length,1);
});
test('Kalphite Queen molts into her normal airborne form, re-dressed, and completes only after it',()=>{
  const p=player('kalphite-queen');emit('echo-boss:start',{player:p,boss:'kalphite-queen'});const session=Queen._test.sessions.get(p),npc=session.npc;
  assert.ok(session.fight,'the Echo fight runs on its own tick task');tasks.length=0;
  Queen._test.died({npc,killer:p});assert.equal(events.some(row=>row.name==='echo-boss:completed'),false);
  const death={npc,preventDeath:false};emit('beforeDeath',death);assert.equal(death.preventDeath,true);
  assert.notEqual(npc.transform,base.NpcIdentifiers.KALPHITE_QUEEN_3,'she stands in the first form until the molt starts');assert.equal(npc.hp,1);
  assert.equal(tasks.length,2,'the death animation and the molt start');tasks.shift().execute();assert.notEqual(npc.transform,base.NpcIdentifiers.KALPHITE_QUEEN_3,'the death animation leaves her in the first form');tasks.shift().execute();
  assert.equal(npc.transform,base.NpcIdentifiers.KALPHITE_QUEEN_3,'the normal airborne form');
  assert.equal(configured.at(-1).role,'air','dressed as the Echo airborne form');
  assert.equal(tasks.length,1);tasks.shift().execute();assert.equal(npc.hp,900,'air form restores its own profile health');assert.equal(npc.untargetable,false);
  emit('death',{npc,killer:p});emit('death',{npc,killer:p});assert.equal(events.filter(row=>row.name==='echo-boss:completed').length,1);
});
test('the three Kings share one pool of hitpoints, and the encounter completes once, three ticks after it runs out',()=>{
  const p=player('dagannoth-kings');emit('echo-boss:start',{player:p,boss:'dagannoth-kings'});const session=Kings._test.sessions.get(p),[rex,prime,supreme]=session.npcs;
  const hit=(npc,amount)=>{npc.hp-=amount;emit('combat:damage-applied',{target:npc,hit:{getHealthLost:()=>amount,getAttacker:()=>p}});};
  hit(rex,40);assert.deepEqual([rex.hp,prime.hp,supreme.hp],[1760,1760,1760],'a hit on Rex comes off all three');
  assert.equal(prime.barShown&&supreme.barShown,true,'the other two show their bars');
  hit(supreme,1760);assert.equal(supreme.hp,0);
  const fightTask=tasks.find(task=>task.execute);
  assert.equal(events.some(row=>row.name==='echo-boss:completed'),false);
  fightTask.execute();assert.deepEqual([rex.hp,prime.hp],[0,0],'the other two die the tick after');
  fightTask.execute();assert.equal(events.some(row=>row.name==='echo-boss:completed'),false);
  fightTask.execute();
  const completed=events.filter(row=>row.name==='echo-boss:completed');assert.equal(completed.length,1);assert.equal(completed[0].event.npcs.length,3);
  for(let i=0;i<5;i++)fightTask.execute();assert.equal(events.filter(row=>row.name==='echo-boss:completed').length,1);
});
test('the Kings come back 50 ticks after the kill to a player who stays, as a new encounter; not to one who left',()=>{
  const kill=()=>{
    const p=player('dagannoth-kings');emit('echo-boss:start',{player:p,boss:'dagannoth-kings'});const session=Kings._test.sessions.get(p);
    const fightTask=tasks.find(task=>task.execute);const [,,supreme]=session.npcs;
    supreme.hp=0;emit('combat:damage-applied',{target:supreme,hit:{getHealthLost:()=>1800,getAttacker:()=>p}});
    for(let i=0;i<3;i++)fightTask.execute();
    return {p,session,first:session.token,kings:[...session.npcs],respawnTask:tasks.at(-1)};
  };
  const {p,session,first,kings,respawnTask}=kill();
  assert.equal(events.filter(row=>row.name==='echo-boss:completed').length,1);
  assert.equal(respawnTask.getDelay?.()??respawnTask.delay,CommonKings.ECHO.respawn.afterKillTicks-CommonKings.ECHO.death.completeAfterTicks,'50 ticks after the kill');
  const creatures=spawned.filter(npc=>npc.__echoKingsCreature).length;
  respawnTask.execute();
  assert.deepEqual(events.filter(row=>row.name==='echo-boss:release').map(row=>row.event.token),[first],'the killed encounter is released');
  assert.notEqual(session.token,first,'a new orb claim');
  assert.equal(session.npcs.length,3);assert.ok(session.npcs.every(npc=>!kings.includes(npc)&&npc.hp===1800&&npc.area===session.area));
  assert.equal(spawned.filter(npc=>npc.__echoKingsCreature).length,creatures,'the water creatures stay');
  assert.equal(session.fight.respawned,true,'Rex walks up at once');assert.equal(session.fight.creatures.length,creatures);
  Kings._test.end(session);events.length=0;tasks.length=0;spawned.length=0;
  const gone=kill();gone.session.area.postLeave(gone.p);gone.respawnTask.execute();
  assert.equal(events.filter(row=>row.name==='echo-boss:claim').length,1,'no new claim once the player has left');
});
test('the Echo Queen attacks on her fight tick, not through the normal Queen attacks',()=>{
  const p=player('kalphite-queen');emit('echo-boss:start',{player:p,boss:'kalphite-queen'});const npc=Queen._test.sessions.get(p).npc;
  let engaged=0;npc.__echoKq.fight.engage=()=>engaged++;let delay=null;npc.getCombat=()=>({setAttackDelay:value=>delay=value});
  const Method=providers.get(base.NpcIdentifiers.KALPHITE_QUEEN_2),method=new Method();
  method.start(npc,p);assert.equal(engaged,1,'the engine only brings her in');assert.equal(delay,2);
  assert.deepEqual(method.hits(npc,p),[],'none of the normal Queen hits');
});
for(const boss of Object.keys(controllers))test(`${boss}: logout destroys hazards and allows safe reconnect outside`,()=>{
  const p=player(boss);emit('echo-boss:start',{player:p,boss});const session=controllers[boss]._test.sessions.get(p);
  session.area.postLeave(p,true);assert.equal(session.area.isDestroyed(),true);assert.equal(controllers[boss]._test.sessions.has(p),false);
  assert.equal(events.filter(row=>row.name==='echo-boss:release').length,1);assert.equal(events.some(row=>row.name==='echo-boss:completed'),false);
  assert.equal(objects.length,0);
});
