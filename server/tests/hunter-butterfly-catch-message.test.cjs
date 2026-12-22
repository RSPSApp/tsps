const assert = require('node:assert/strict');
const {before,test} = require('node:test');
const path = require('node:path');
const {Server} = require('../dist/Server');Server.installProductionPathResolver();
const {PluginManager} = require('../dist/plugins/PluginManager');
const {Player} = require('../dist/game/entity/impl/player/Player');
const {PlayerSession} = require('../dist/net/PlayerSession');
const C = require('../plugins/skills/hunter/Context.Hunter');
const Catching = require('../plugins/skills/hunter/Catching.Hunter');
const core = PluginManager.getCoreApi(), I = core.ItemIdentifiers;
const implings=[];
before(async()=>{
  await core.CachePipeline.initialize(path.resolve(__dirname,'..'));
  C.H.core=core;C.H.data=require('../plugins/skills/hunter/Data.Hunter').build(core);
  C.H.api={emitCustomEvent(name,payload){if(name==='hunter:barehand-caught')barehanded.push(payload);if(name==='hunter:impling-caught')implings.push(payload);}};
});
function fixture(t,net=I.INSECT_NET,jar=false){
  const channel={kind:'test',remoteAddress:'127.0.0.1',isOpen:()=>true,send:()=>true,close(){},onData(){},onError(){},onClose(){}};
  const p=new Player(new PlayerSession(channel),new core.Location(2337,3604)),messages=[],xp=[],graphics=[],animations=[];
  p.setIndex(1700);p.setUsername('butterfly-test');p.setRegistered(true);p.setNeedsPlacement(false);p.setHitpoints(10);
  p.getSkillManager().setMaxLevel(core.Skill.HUNTER,15).setCurrentLevels(core.Skill.HUNTER,15);
  if(net)p.getEquipment().set(core.Equipment.WEAPON_SLOT,new core.Item(net));
  if(jar)p.getInventory().adds(I.BUTTERFLY_JAR,1);
  t.mock.method(p,'sendMessage',text=>messages.push(text));
  t.mock.method(p,'performGraphic',graphic=>graphics.push(graphic));
  t.mock.method(p,'performAnimation',animation=>animations.push(animation.getId()));
  t.mock.method(p.getPacketSender(),'sendTypedMessage',(_type,text)=>messages.push(text));
  t.mock.method(p.getSkillManager(),'addExperiences',(_skill,amount)=>xp.push(amount));
  const walks=[],sounds=[];let roll=0;
  const misses=()=>sounds.filter(id=>id===1999).length; // flapping_1
  t.mock.method(p.getPacketSender(),'sendSound',id=>sounds.push(id));
  t.mock.method(Math,'random',()=>roll);
  t.mock.method(p.getMovementQueue(),'walkToEntity',(target,arrive)=>walks.push({target,arrive}));
  const npc=core.NPC.create(core.NpcIdentifiers.RUBY_HARVEST,p.getLocation().clone());
  npc.setRegistered(true);npc.setNeedsPlacement(false);
  p.setMobileInteraction(npc); // as walking up to the clicked butterfly leaves it
  t.after(()=>{core.TaskManager.cancelTasks(p.getIndex());core.TaskManager.process();p.setRegistered(false);npc.setRegistered(false);C.H.actions.clear();C.H.players.clear();C.H.hidden.clear();C.H.reserved.clear();});
  const catchNpc=()=>Catching.catchNpc({player:p,npc,npcId:npc.getId()});
  return {p,npc,messages,xp,graphics,animations,sounds,walks,misses,catchNpc,miss:()=>{roll=1;},hit:()=>{roll=0;}};
}
// Game ticks: the Hunter clock, then the engine's tasks.
const ticks=n=>{for(let i=0;i<n;i++){C.H.tick++;core.TaskManager.process();}};
for(const net of [I.INSECT_NET,I.MAGIC_INSECT_NET]){
  test('net '+net+' without a jar reports a net catch at level15',t=>{
    const f=fixture(t,net);f.catchNpc();
    assert.deepEqual(f.messages,['You catch and release the ruby harvest butterfly.']);
    assert.deepEqual(f.xp,[24]);assert.equal(f.p.getInventory().getAmount(I.RUBY_HARVEST),0);
    assert.equal(f.graphics.length,1,'the let-go creature shows its release graphic');
    assert.ok(f.sounds.includes(2623),'the throw sound');
    assert.deepEqual(f.animations,[net===I.MAGIC_INSECT_NET?6605:6606]);
    assert.ok(f.sounds.includes(7870),'and its release sound');
    assert.ok(C.H.hidden.has(f.npc),'the released butterfly is gone');
  });
  test('net '+net+' with a jar preserves the captured-creature message and exchange',t=>{
    const f=fixture(t,net,true);f.catchNpc();
    assert.deepEqual(f.messages,['You manage to catch the butterfly and place it in a jar.']);
    assert.ok(f.sounds.includes(2623),'the throw sound');
    assert.equal(f.p.getInventory().getAmount(I.BUTTERFLY_JAR),0);
    assert.equal(f.p.getInventory().getAmount(I.RUBY_HARVEST),1);assert.deepEqual(f.xp,[24]);
    assert.equal(f.graphics.length,0,'a jarred catch has no release graphic');
    assert.ok(!f.sounds.includes(7870),'and no release sound');
    assert.ok(C.H.hidden.has(f.npc),'the jarred butterfly is gone');
  });
}
const barehanded=[];

// rsprox 95 and local 101557 (barehanded), local 105662 and 106000 (netted).
for(const [name,net] of [['a net',I.INSECT_NET],['bare hands',null]]){
  test('a sapphire glacialis let go with '+name+' is only released',t=>{
    const f=fixture(t,net);f.p.getSkillManager().setMaxLevel(core.Skill.HUNTER,99).setCurrentLevels(core.Skill.HUNTER,99);
    Catching.catchNpc({player:f.p,npc:f.npc,npcId:core.NpcIdentifiers.SAPPHIRE_GLACIALIS});
    assert.deepEqual(f.messages,['You release the sapphire glacialis butterfly.']);
  });
}

test('hands15 still reject, while hands25 keep native catch/release text and XP',t=>{
  const f=fixture(t,null);f.catchNpc();
  assert.deepEqual(f.messages,['You need a Hunter level of at least 25 to catch this butterfly barehanded.']);
  assert.deepEqual(f.xp,[]);
  f.messages.length=0;f.p.getSkillManager().setMaxLevel(core.Skill.HUNTER,25).setCurrentLevels(core.Skill.HUNTER,25);
  f.catchNpc();
  assert.deepEqual(f.messages,['You catch and release the ruby harvest butterfly.']);assert.deepEqual(f.xp,[44]);
  // hunter:barehand-caught with the creature's name (a league's moonlight moth task reads it).
  assert.deepEqual(barehanded.filter(e=>e.player===f.p).map(e=>e.name),['ruby harvest butterfly']);
});
for(const [name,net] of [['a net',I.INSECT_NET],['bare hands',null]]){
  test('a miss with '+name+' follows the butterfly and tries again every 4 ticks until it is caught',t=>{
    const f=fixture(t,net);f.p.getSkillManager().setMaxLevel(core.Skill.HUNTER,25).setCurrentLevels(core.Skill.HUNTER,25);
    f.miss();f.catchNpc();
    assert.equal(f.misses(),1);assert.deepEqual(f.messages,[],'a miss says nothing');
    assert.deepEqual(f.sounds,net?[2623,1999]:[1999],'only a net throw has the throw sound');
    ticks(3);assert.equal(f.walks.length,0);
    ticks(1);assert.equal(f.walks.length,1);assert.equal(f.walks[0].target,f.npc);
    f.walks[0].arrive();assert.equal(f.misses(),2,'missed again on arrival');assert.deepEqual(f.messages,[]);
    ticks(4);assert.equal(f.walks.length,2);
    f.hit();f.walks[1].arrive();assert.equal(f.xp.length,1);
    ticks(8);assert.equal(f.walks.length,2,'a catch ends the retries');
  });
}
test('the retry ends with a walk, a dropped interaction, a gone butterfly or a changed weapon',t=>{
  const stops={
    'walk':f=>f.p.getMovementQueue().walkToReset(),
    'dropped interaction':f=>f.p.setMobileInteraction(null),
    'butterfly gone':f=>f.npc.setVisible(false),
    'net removed':f=>f.p.getEquipment().set(core.Equipment.WEAPON_SLOT,new core.Item(-1,0)),
  };
  for(const [name,stop] of Object.entries(stops)){
    const f=fixture(t);f.miss();f.catchNpc();stop(f);ticks(8);
    assert.equal(f.walks.length,0,name);assert.equal(f.misses(),1,name);
  }
});
test('clicking again after a net miss throws no sooner than 2 ticks later, and keeps trying',t=>{
  const f=fixture(t);f.miss();f.catchNpc();
  f.p.getMovementQueue().walkToReset();f.p.setMobileInteraction(f.npc);f.catchNpc();
  assert.equal(f.misses(),1,'no second throw on the same tick');
  ticks(2);assert.equal(f.walks.length,1);
  f.walks[0].arrive();assert.equal(f.misses(),2);
  ticks(4);assert.equal(f.walks.length,2);
});
// A jarred ruby harvest used on a player boosts Attack by the shared potion rule (ConsumableEffects.boostSkill):
// from a drained level it adds 4 + 15%, between base and the cap it goes to the cap, past the cap it stays.
test('a ruby harvest boost adds to drained Attack, up to base + boost, like a potion',t=>{
  const f=fixture(t);
  C.H.api.getAreaManager=()=>({inMulti:()=>false});t.after(()=>{delete C.H.api.getAreaManager;});
  for(const [before,after] of [[50,50+14+4],[105,99+14+4],[120,120]]){
    f.p.getInventory().adds(I.RUBY_HARVEST,1);
    f.p.getSkillManager().setMaxLevel(core.Skill.ATTACK,99).setCurrentLevels(core.Skill.ATTACK,before);
    Catching.boost({player:f.p,target:f.p,itemId:I.RUBY_HARVEST});
    assert.equal(f.p.getSkillManager().getCurrentLevel(core.Skill.ATTACK),after,'Attack '+before);
  }
});

// rsprox captures (local 1002659 ticks 324-332, and the index): gone a tick after the catch, back 7 ticks later.
for(const jar of [false,true]){
  test('a butterfly caught '+(jar?'in a jar':'and released')+' is back 8 ticks after the catch',t=>{
    const f=fixture(t,I.INSECT_NET,jar);f.catchNpc();
    const step=()=>{ticks(1);C.processHidden();};
    step();assert.equal(f.npc.isVisible(),false);
    for(let i=0;i<6;i++)step();
    assert.equal(f.npc.isVisible(),false);
    step();assert.equal(f.npc.isVisible(),true);
  });
}

for (const [puro, jar, catches] of [[false, false, true], [true, false, false], [true, true, true]]) {
  test("level 28 Gourmet catch with an equipped net: " + JSON.stringify({ puro, jar }), (t) => {
    const f = fixture(t, I.INSECT_NET);
    implings.length = 0;
    if (puro) f.p.setLocation(new core.Location(2580, 4310));
    if (jar) f.p.getInventory().adds(I.IMPLING_JAR, 1);
    f.p.getSkillManager().setMaxLevel(core.Skill.HUNTER, 28).setCurrentLevels(core.Skill.HUNTER, 28);
    const gourmet = core.NPC.create(core.NpcIdentifiers.GOURMET_IMPLING, f.p.getLocation().clone());
    gourmet.setRegistered(true);
    gourmet.setNeedsPlacement(false);
    f.p.setMobileInteraction(gourmet);
    t.after(() => gourmet.setRegistered(false));
    Catching.catchNpc({ player: f.p, npc: gourmet, npcId: gourmet.getId() });
    ticks(6);
    assert.deepEqual(implings.map(({ key, barehanded }) => [key, barehanded]), catches ? [["GOURMET", false]] : [], f.messages.join(" | "));
  });
}

// Leagues' "Catch a Lucky Impling bare-handed": the caught event says which impling and whether a net was used.
for(const [net,expected] of [[null,true],[I.INSECT_NET,false]]){
  test('a lucky impling caught '+(expected?'bare-handed':'with a net')+' says so',t=>{
    const f=fixture(t,net);implings.length=0;if(net)f.p.getInventory().adds(I.IMPLING_JAR,1);
    f.p.getSkillManager().setMaxLevel(core.Skill.HUNTER,99).setCurrentLevels(core.Skill.HUNTER,99);
    const lucky=core.NPC.create(core.NpcIdentifiers.LUCKY_IMPLING,f.p.getLocation().clone());
    lucky.setRegistered(true);lucky.setNeedsPlacement(false);f.p.setMobileInteraction(lucky);
    t.after(()=>lucky.setRegistered(false));
    f.hit();Catching.catchNpc({player:f.p,npc:lucky,npcId:lucky.getId()});ticks(6);
    assert.deepEqual(implings.map(e=>[e.key,e.barehanded]),[['LUCKY',expected]],f.messages.join('|'));
  });
}
