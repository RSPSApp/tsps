// Run after `yarn build`: node --test tests/tale-of-the-righteous-mining-xp.test.cjs
// Wiki (Tale of the Righteous, Rewards): 1,500 Mining experience. Neither the scroll nor the completion had it. Real engine:
// every plugin loaded, a real Player, the quest's own completion.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");

let core;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  for(const at of [[1213,3560],[1168,9972],[1200,9959],[1171,9950]])core.RegionManager.loadMapFiles(...at);
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

test("completing Tale of the Righteous pays its 1,500 Mining XP", (t) => {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(9501); p.setUsername("righteous9501"); p.setRegistered(true); p.setAttribute("bot-skip-persistence", true);
  t.after(() => p.setRegistered(false));
  const before = p.getSkillManager().getExperience(core.Skill.MINING);
  assert.equal(require("../plugins/quests/QuestRuntime").questNamed("Tale of the Righteous").complete(p), true);
  assert.equal(p.getSkillManager().getExperience(core.Skill.MINING) - before, 1500);
});

const { ClientConnection } = require('../dist/net/NetworkBuilder');
const caveQuest = () => require('../plugins/quests/QuestRuntime').questNamed('Tale of the Righteous');
const xyz = p => [p.getLocation().getX(), p.getLocation().getY(), p.getLocation().getZ()];
let caveNext=0;
function caveActor(t, at, stage = 9) {
  const channel = { kind:'test', remoteAddress:'127.0.0.1', isOpen:()=>true, send:()=>true, close(){}, onData(){}, onError(){}, onClose(){} };
  const p = new Player(new PlayerSession(channel));
  p.setUsername('boulderqa'+(++caveNext)); p.setAttribute('bot-skip-persistence',true);
  p.setLocation(new core.Location(...at));
  const c = new ClientConnection(channel); c.player=p;
  p.getSession().setPlayer(p); p.getSession().setTurnPacketProcessor(()=>c.processTurnPackets());
  core.World.getPlayers().add(p);
  p.setRegistered(true); p.setNeedsPlacement(false);
  caveQuest().setStage(p,stage);
  t.after(()=>{ PM.emitPlayerLogout({player:p,username:p.getUsername()}); p.setRegistered(false);core.World.getPlayers().remove(p);core.TaskManager.cancelTasks(p); });
  return {p,c};
}
function cycle() { core.World.process(); }
function pathExists(start, goal) {
  const open=[start], seen=new Set([start.join(',')]), parents=new Map();
  for(let i=0;i<open.length;i++) {
    const a=open[i]; if(a[0]===goal[0]&&a[1]===goal[1]) {
      const route=[a]; let at=a; while(parents.has(at.join(','))) {at=parents.get(at.join(','));route.unshift(at);}
      console.log('REAL_CLIP_ROUTE',JSON.stringify(route));return true;
    }
    for(let dx=-1;dx<=1;dx++) for(let dy=-1;dy<=1;dy++) {
      if(!dx&&!dy)continue;
      const b=[a[0]+dx,a[1]+dy]; const key=b.join(',');
      if(b[0]<1158||b[0]>1210||b[1]<9920||b[1]>9985||seen.has(key))continue;
      if(core.RegionManager.canMovestart(new core.Location(...a,0),new core.Location(...b,0),1,1,null)) {seen.add(key);parents.set(key,a);open.push(b);}
    }
  }
  return false;
}
test('real roped crevice entry and pinned boulder footprints gate the natural cave route',async t=>{
  const f=caveActor(t,[1213,3560,0]);
  let mouth;
  for(let x=1208;x<=1218;x++)for(let y=3555;y<=3565;y++) {
    const object=core.MapObjects.get(32502,new core.Location(x,y,0),null);
    if(object)mouth=object;
  }
  assert.ok(mouth,'natural cache cave-mouth parent');
  const at=mouth.getLocation();
  await f.c.dispatch([{type:'object_option',id:32502,x:at.getX(),y:at.getY(),clickType:1}]);
  for(let i=0;i<12&&f.p.getLocation().getY()<9000;i++)cycle();
  assert.deepEqual(xyz(f.p),[1168,9972,0],'ordinary entry, not direct cave placement');
  assert.ok([...core.World.getNpcs()].some(n=>n?.getId()===8000&&n.getOwner()===f.p),'ordinary owned lizard');
  const tracked=[32503,32504].map((id,i)=>core.MapObjects.get(id,new core.Location(...(i?[1200,9959,0]:[1180,9972,0])),null));
  if(!tracked.some(Boolean)) {
    assert.ok(pathExists([1168,9972],[1171,9950]),'old empty route reachable');
    const topologies=[];
    for(const [id,x,y] of [[32503,1180,9972],[32504,1200,9959]]) {
      const o=new core.GameObject(id,new core.Location(x,y,0),10,0,null);
      core.ObjectManager.register(o,true);
      try {const def=core.ObjectDefinition.forId(id);const reachable=pathExists([1168,9972],[1171,9950]);topologies.push({id,x,y,size:[def.getSizeX(),def.getSizeY()],reachable,anchorBlocked:core.RegionManager.blocked(new core.Location(x,y,0),null),registered:core.MapObjects.get(id,new core.Location(x,y,0),null)===o});}
      finally {core.ObjectManager.deregister(o,true);}
    }
    const both=[[32503,1180,9972],[32504,1200,9959]].map(([id,x,y])=>new core.GameObject(id,new core.Location(x,y,0),10,0,null));
    for(const o of both)core.ObjectManager.register(o,true);
    try {
      assert.equal(pathExists([1168,9972],[1171,9950]),false,'both obstacles block the cave');
      core.ObjectManager.deregister(both[0],true);
      assert.equal(pathExists([1168,9972],[1200,9962]),true,'first clear reaches near side of Push');
      assert.equal(pathExists([1168,9972],[1171,9950]),false,'second obstacle still gates lizard');
      core.ObjectManager.deregister(both[1],true);
      assert.equal(pathExists([1168,9972],[1171,9950]),true,'both clear restores natural route');
    } finally {for(const o of both)if(core.MapObjects.get(o.getId(),o.getLocation(),null)===o)core.ObjectManager.deregister(o,true);}
    console.log('PIN_TOPOLOGY',JSON.stringify(topologies));
    assert.ok(topologies.every(x=>!x.reachable),'each pinned footprint independently gates the natural cave route');
  }
  assert.ok(tracked[0],'first required Mine boulder exists after real entry');
  assert.ok(tracked[1],'second required Push boulder exists after real entry');
});

async function enterRope(f) {
  f.p.moveTo(new core.Location(1213,3560,0)); cycle(); f.p.setNeedsPlacement(false);
  let mouth; for(let x=1208;x<=1218;x++)for(let y=3555;y<=3565;y++) {const o=core.MapObjects.get(32502,new core.Location(x,y,0),null);if(o)mouth=o;}
  assert.ok(mouth); const tile=mouth.getLocation();
  await f.c.dispatch([{type:'object_option',id:32502,x:tile.getX(),y:tile.getY(),clickType:1}]);
  for(let i=0;i<12&&f.p.getLocation().getY()<9000;i++)cycle();
  assert.deepEqual(xyz(f.p),[1168,9972,0]);
}
const boulder = id => core.MapObjects.get(id,new core.Location(...(id===32503?[1180,9972,0]:[1200,9959,0])),null);
function skills(f,mining=10,strength=16) {
  f.p.getSkillManager().setMaxLevel(core.Skill.MINING,mining).setCurrentLevel(core.Skill.MINING,mining);
  f.p.getSkillManager().setMaxLevel(core.Skill.STRENGTH,strength).setCurrentLevel(core.Skill.STRENGTH,strength);
  f.p.getSkillManager().setMaxLevel(core.Skill.HITPOINTS,99).setCurrentLevel(core.Skill.HITPOINTS,99); f.p.setHitpoints(99);
}
async function useBoulder(f,id) {
  await f.c.dispatch([{type:'object_option',id,x:id===32503?1180:1200,y:id===32503?9972:9959,clickType:1}]);
  for(let i=0;i<45;i++)cycle();
}

test('ordinary Mine then Push clear their real clipped footprints without XP or material consumption',async t=>{
  const f=caveActor(t,[1213,3560,0]);skills(f);
  f.p.getInventory().add(new core.Item(core.ItemIdentifiers.BRONZE_PICKAXE,1));
  await enterRope(f);
  assert.equal(pathExists([1168,9972],[1171,9950]),false);
  const xp=f.p.getSkillManager().getExperience(core.Skill.MINING);
  await useBoulder(f,32503);
  assert.equal(boulder(32503),null);assert.ok(boulder(32504));
  assert.equal(pathExists([1168,9972],[1200,9962]),true);
  assert.equal(pathExists([1168,9972],[1171,9950]),false);
  await useBoulder(f,32504);
  assert.equal(boulder(32504),null);assert.equal(pathExists([1168,9972],[1171,9950]),true);
  assert.equal(f.p.getInventory().getAmount(core.ItemIdentifiers.BRONZE_PICKAXE),1);
  assert.equal(f.p.getSkillManager().getExperience(core.Skill.MINING),xp);
  assert.equal(caveQuest().getStage(f.p),9);
});

test('base-level and actual pickaxe requirements refuse before any clear; boosted levels cannot bypass',async t=>{
  const f=caveActor(t,[1213,3560,0]);skills(f,9,15);
  f.p.getSkillManager().setCurrentLevel(core.Skill.MINING,10).setCurrentLevel(core.Skill.STRENGTH,16);
  f.p.getInventory().add(new core.Item(core.ItemIdentifiers.BRONZE_PICKAXE,1));await enterRope(f);
  await useBoulder(f,32503);assert.ok(boulder(32503),'base9 boosted10 refused');
  f.p.getInventory().delete(core.ItemIdentifiers.BRONZE_PICKAXE,1);skills(f,10,15);
  await useBoulder(f,32503);assert.ok(boulder(32503),'no pickaxe refused');
  f.p.getInventory().add(new core.Item(core.ItemIdentifiers.BRONZE_PICKAXE,1));await useBoulder(f,32503);assert.equal(boulder(32503),null);
  f.p.getSkillManager().setCurrentLevel(core.Skill.STRENGTH,16);await useBoulder(f,32504);assert.ok(boulder(32504),'base15 boosted16 refused');
  skills(f);await useBoulder(f,32504);assert.equal(boulder(32504),null);
});

test('clearing is shared; another entry/logout cannot reset an occupied visit',async t=>{
  const a=caveActor(t,[1213,3560,0]);skills(a);a.p.getInventory().add(new core.Item(core.ItemIdentifiers.BRONZE_PICKAXE,1));await enterRope(a);
  const first=boulder(32503);const b=caveActor(t,[1213,3560,0]);skills(b);await enterRope(b);
  assert.equal(boulder(32503),first);await useBoulder(a,32503);assert.equal(boulder(32503),null);
  PM.emitPlayerLogout({player:a.p,username:a.p.getUsername()});a.p.setRegistered(false);core.World.getPlayers().remove(a.p);
  assert.equal(boulder(32503),null);assert.ok(boulder(32504));
  await useBoulder(b,32504);assert.equal(boulder(32504),null);
});

test('later quest visitors open both before routing; interior legacy login never installs blockers',async t=>{
  const a=caveActor(t,[1213,3560,0]);await enterRope(a);assert.ok(boulder(32503));assert.ok(boulder(32504));
  const later=caveActor(t,[1213,3560,0],12);await enterRope(later);assert.equal(boulder(32503),null);assert.equal(boulder(32504),null);
  const legacy=caveActor(t,[1181,9973,0]);PM.emitPlayerLogin({player:legacy.p,username:legacy.p.getUsername()});
  assert.equal(boulder(32503),null);assert.equal(boulder(32504),null);assert.equal(caveQuest().getStage(legacy.p),9);assert.deepEqual(xyz(legacy.p),[1181,9973,0]);
});

test('new visit does not install either footprint over an occupied player',async t=>{
  const occupant=caveActor(t,[1201,9960,0]);
  const f=caveActor(t,[1213,3560,0]);await enterRope(f);
  assert.equal(boulder(32503),null);assert.equal(boulder(32504),null);assert.deepEqual(xyz(occupant.p),[1201,9960,0]);
});

test('normal cache region reload preserves remaining runtime identity and cleared collision',async t=>{
  const f=caveActor(t,[1213,3560,0]);skills(f);f.p.getInventory().add(new core.Item(core.ItemIdentifiers.BRONZE_PICKAXE,1));await enterRope(f);
  const first=boulder(32503), second=boulder(32504);
  assert.equal(core.RegionManager.reloadRegion((1180>>6)<<8|(9972>>6)),true);
  assert.equal(boulder(32503),first);assert.equal(boulder(32504),second);
  assert.equal(pathExists([1168,9972],[1171,9950]),false);
  await useBoulder(f,32503);
  core.RegionManager.reloadRegion((1180>>6)<<8|(9972>>6));
  assert.equal(boulder(32503),null);assert.equal(boulder(32504),second);
  assert.equal(pathExists([1168,9972],[1200,9962]),true);
});

test('an equipped pickaxe works, and replay cannot clear a new visit replacement',async t=>{
  const f=caveActor(t,[1213,3560,0]);skills(f);f.p.getEquipment().setItem(3,new core.Item(core.ItemIdentifiers.BRONZE_PICKAXE,1));await enterRope(f);
  const stale=boulder(32503);await useBoulder(f,32503);assert.equal(boulder(32503),null);
  f.p.moveTo(new core.Location(1213,3560,0));cycle();await enterRope(f);
  assert.ok(boulder(32503));assert.notEqual(boulder(32503),stale);
  const event={player:f.p,object:stale,objectId:32503,definition:core.ObjectDefinition.forId(32503),option:'mine',clickType:1,location:{x:1180,y:9972,z:0},handled:false};
  PM.emitObjectInteraction(event);assert.ok(boulder(32503),'stale object identity refused');
  await useBoulder(f,32503);assert.equal(boulder(32503),null,'new ordinary packet may clear replacement');
});

test('interior login between obstacles opens both and stage10/13/complete arrivals stay open',async t=>{
  for(const stage of [9,10,13,17]) {
    const a=caveActor(t,[1213,3560,0]);await enterRope(a);assert.ok(boulder(32503));
    a.p.moveTo(new core.Location(1188,9971,0));caveQuest().setStage(a.p,stage);
    PM.emitPlayerLogin({player:a.p,username:a.p.getUsername()});
    assert.equal(boulder(32503),null);assert.equal(boulder(32504),null);assert.equal(caveQuest().getStage(a.p),stage);
    assert.deepEqual(xyz(a.p),[1188,9971,0]);
    PM.emitPlayerLogout({player:a.p,username:a.p.getUsername()});a.p.setRegistered(false);core.World.getPlayers().remove(a.p);
  }
});

test('a registered NPC on either footprint prevents unsafe installation',async t=>{
  const npc=new core.NPC(8000,new core.Location(1181,9973,0));
  core.World.getNpcs().add(npc);npc.setRegistered(true);
  t.after(()=>{npc.setRegistered(false);core.World.getNpcs().remove(npc);});
  const f=caveActor(t,[1213,3560,0]);await enterRope(f);
  assert.equal(boulder(32503),null);assert.equal(boulder(32504),null);
  assert.equal(caveQuest().getStage(f.p),9);
});

test('ordinary dropped pickaxe remains reachable after rope exit and a fresh visit',async t=>{
  const f=caveActor(t,[1213,3560,0]);skills(f);f.p.getInventory().add(new core.Item(core.ItemIdentifiers.BRONZE_PICKAXE,1));await enterRope(f);await useBoulder(f,32503);
  f.p.getMovementQueue().requestWalk(new core.Location(1188,9971,0),false);for(let i=0;i<20;i++)cycle();
  assert.deepEqual(xyz(f.p),[1188,9971,0]);
  await f.c.dispatch([{type:'inventory_action',slot:0,itemId:1265,widgetId:3214,option:'Drop'}]);cycle();
  console.log('DROP_CONTROL',JSON.stringify({inventory:f.p.getInventory().getItems().filter(i=>i?.getId()>=0).map(i=>[i.getId(),i.getAmount()]),items:core.World.getItems().map(g=>[g.getId(),g.getOwner(),g.getPosition().toString()]),username:f.p.getUsername()}));
  const ground=core.ItemOnGroundManager.ownedBy(f.p.getUsername()).find(g=>g.getItem().getId()===1265);assert.ok(ground);const tile=ground.getPosition().clone();const amount=ground.getItem().getAmount();
  await f.c.dispatch([{type:'object_option',id:31967,x:1168,y:9973,clickType:1}]);for(let i=0;i<45&&f.p.getLocation().getY()>9000;i++)cycle();
  assert.deepEqual(xyz(f.p),[1213,3560,0]);await enterRope(f);
  assert.equal(boulder(32503),null,'retrieval must not require the dropped tool');assert.equal(boulder(32504),null);
  await f.c.dispatch([{type:'ground_item_action',itemId:1265,x:tile.getX(),y:tile.getY(),option:'Take'}]);for(let i=0;i<30;i++)cycle();
  assert.equal(f.p.getInventory().getAmount(1265),amount);assert.equal(core.World.getItems().includes(ground),false);
});

test('a real dangerous death grave keeps its cave access without moving its items',async t=>{
  const f=caveActor(t,[1213,3560,0]);skills(f);
  for(const id of [1265,1127,1079,1163])f.p.getInventory().add(new core.Item(id,1));
  await enterRope(f);await useBoulder(f,32503);
  f.p.getMovementQueue().requestWalk(new core.Location(1188,9971,0),false);for(let i=0;i<20;i++)cycle();
  assert.deepEqual(xyz(f.p),[1188,9971,0]);f.p.setHitpoints(0);for(let i=0;i<25;i++)cycle();
  const query={player:f.p,grave:null};PM.emitCustomEvent('gravestones:state',query);
  assert.ok(query.grave?.items.some(i=>i.id===1265),'actual death stores the cheap tool after the three kept items');
  assert.deepEqual(query.grave.location,{x:1188,y:9971,z:0});
  const items=JSON.stringify(query.grave.items);
  await enterRope(f);assert.equal(boulder(32503),null);assert.equal(boulder(32504),null);
  const after={player:f.p,grave:null};PM.emitCustomEvent('gravestones:state',after);
  assert.equal(JSON.stringify(after.grave.items),items);assert.deepEqual(after.grave.location,query.grave.location);
  assert.ok([...core.World.getNpcs()].some(n=>n?.getOwner()===f.p&&n.getLocation().getX()===1188&&n.getLocation().getY()===9971),'real owner grave remains at death tile');
});

test('loose items reopen access for their owner, not an unrelated entrant',async t=>{
  const owner=caveActor(t,[1213,3560,0]);skills(owner);owner.p.getInventory().add(new core.Item(1265,1));await enterRope(owner);
  await owner.c.dispatch([{type:'inventory_action',slot:0,itemId:1265,widgetId:3214,option:'Drop'}]);cycle();
  const ground=core.ItemOnGroundManager.ownedBy(owner.p.getUsername()).find(g=>g.getItem().getId()===1265);assert.ok(ground);
  t.after(()=>core.ItemOnGroundManager.deregister(ground));
  await owner.c.dispatch([{type:'object_option',id:31967,x:1168,y:9973,clickType:1}]);for(let i=0;i<12&&owner.p.getLocation().getY()>9000;i++)cycle();
  assert.deepEqual(xyz(owner.p),[1213,3560,0]);
  const other=caveActor(t,[1213,3560,0]);await enterRope(other);assert.ok(boulder(32503));assert.ok(boulder(32504));
  await enterRope(owner);assert.equal(boulder(32503),null);assert.equal(boulder(32504),null);
});
