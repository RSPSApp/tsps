const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");

let core, Eclipse, Cycle, Common, Pieces, Fight, index = 9200;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  new NpcDefinitionLoader().load();
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  Eclipse = require("../plugins/bosses/moonsofperil/EclipseMoon.MoonsOfPeril")._test;
  Cycle = require("../plugins/bosses/moonsofperil/Cycle.MoonsOfPeril");
  Common = require("../plugins/bosses/moonsofperil/Common.MoonsOfPeril");
  Pieces = require("../plugins/bosses/moonsofperil/Pieces.MoonsOfPeril");
  ({ Fight } = require("../plugins/bosses/moonsofperil/Fight.MoonsOfPeril"));
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

/** A fighter at Moon center, teardown clears pieces then stops special (same shape as item 1 probe). */
function enter(t, offset = [2, 2]) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(index++); player.setUsername("eclipsef" + player.getIndex()); player.setRegistered(true);
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(Common.tileAt("eclipse", offset));
  const arena = Cycle.arenaOf("eclipse");
  t.mock.method(arena, "process", () => {});
  const fight = new Fight(arena, player);
  arena.fights.set(player, fight);
  t.after(() => {
    Pieces.clear(fight);
    fight.stopSpecial();
    arena.fights.delete(player);
    arena.setHidden(false);
    player.setRegistered(false);
  });
  return { player, arena, fight };
}

for (const [dx,dy] of [[3,0],[-3,0],[0,3],[0,-3],[3,3],[-3,3],[3,-3],[-3,-3]]) test(`real walk request toward clone centre ${dx},${dy}`,t=>{
  const {player,fight}=enter(t);
  t.mock.method(Common,"pick",list=>[dx,dy]);
  fight.startSpecial(Eclipse.clones,0);
  for(let o=0;o<=10;o++){fight.tickSpecial(Eclipse.clones,o);core.TaskManager.process();}
  let hurts=0,parries=0;
  t.mock.method(fight,"hurt",()=>{hurts++;});
  const original=player.getCombat().performNewAttack.bind(player.getCombat());
  t.mock.method(player.getCombat(),"performNewAttack",now=>{parries++;return original(now);});
  const at=Common.tileAt("eclipse",[2+dx,2+dy]);
  player.getCombat().reset();
  player.getMovementQueue().requestWalk(at);
  for(let o=11;o<=13;o++){fight.tickSpecial(Eclipse.clones,o);core.TaskManager.process();}
  assert.equal(hurts,0);
  assert.equal(parries,1);
});


test("clone respects all three configured ticks before striking",t=>{
  const {fight}=enter(t);
  t.mock.method(Common,"pick",list=>list[0]);
  let hurt=0;
  t.mock.method(fight,"hurt",()=>{hurt++;});
  fight.startSpecial(Eclipse.clones,0);
  for(let o=0;o<=12;o++){fight.tickSpecial(Eclipse.clones,o);core.TaskManager.process();}
  assert.equal(hurt,0,"not yet three ticks after spawn at offset 10");
  fight.tickSpecial(Eclipse.clones,13);
  assert.equal(hurt,1,"strike at spawn + attackAfter");
});

test("all fifteen clones spawn without reusing a pre-departure position",t=>{
  const {fight}=enter(t);
  t.mock.method(Math,"random",()=>0);
  fight.startSpecial(Eclipse.clones,0);
  const seen=new Set();
  for(let o=0;o<=54;o++){
    fight.tickSpecial(Eclipse.clones,o);core.TaskManager.process();
    for(const c of fight.state.clones) seen.add(c.npc);
    const active=fight.state.clones.filter(c=>c.age <= Common.data.specials.clones.leaveAfter && c.npc.isRegistered());
    const positions=active.map(c=>{seen.add(c.npc);const l=c.npc.getLocation();return `${l.getX()},${l.getY()}`;});
    assert.equal(new Set(positions).size,positions.length,`no repeated visible clone position at ${o}`);
  }
  assert.equal(seen.size,15,"no attack silently dropped to avoid overlap");
});


test("all fifteen normally delayed walk reactions counterattack and deliver damage",t=>{
  const {player,fight}=enter(t);
  t.mock.method(Math,"random",()=>0.5);
  for(const n of ["ATTACK","STRENGTH","HITPOINTS"])player.getSkillManager().setCurrentLevels(core.Skill[n],99).setMaxLevel(core.Skill[n],99).setExperience(core.Skill[n],core.SkillManager.getExperienceForLevel(99));
  let hurts=0,parries=0,delivered=0,deliveries=0;
  let cycle=core.World.getProcessCycle();
  t.mock.method(core.World,"getProcessCycle",()=>cycle);
  t.mock.method(fight,"hurt",()=>{hurts++;});
  t.mock.method(fight,"damage",amount=>{delivered+=amount;deliveries++;});
  const original=player.getCombat().performNewAttack.bind(player.getCombat());
  t.mock.method(player.getCombat(),"performNewAttack",now=>{parries++;return original(now);});
  fight.startSpecial(Eclipse.clones,0);
  const reacted=new Set();
  for(let o=0;o<=54;o++) {
    cycle++;
    // Arena tasks run before the player's packet turn. React after one visible tick;
    // this input therefore reaches the server before the following arena strike.
    fight.tickSpecial(Eclipse.clones,o);core.TaskManager.process();
    for(const clone of fight.state.clones)if(clone.age===2&&!reacted.has(clone.npc)) {
      const l=clone.npc.getLocation(),half=Math.floor(clone.npc.getSize()/2);
      player.getMovementQueue().requestWalk(new core.Location(l.getX()+half,l.getY()+half,l.getZ()));
      reacted.add(clone.npc);
    }
    for(const npc of fight.state.npcs??[])npc.getCombat().getHitQueue().process(cycle);
  }
  cycle++;
  t.mock.method(fight.arena,"position",()=>({segment:{focus:5},offset:0}));
  fight.stopSpecial();
  assert.equal(deliveries,15,"the final counterattack also lands at the phase boundary");
  assert.equal(reacted.size,15);
  assert.equal(parries,15);
  assert.equal(hurts,0);
  assert.ok(delivered>0,"real queued melee damage reaches the personal Moon health handler");
});

for (const outcome of ["refused", "throws"]) test(`a ${outcome} counterattack releases only its temporary interaction`, t => {
  const {player,fight}=enter(t);
  t.mock.method(Math,"random",()=>0);
  fight.startSpecial(Eclipse.clones,0);
  for(let offset=0;offset<=10;offset++)fight.tickSpecial(Eclipse.clones,offset);
  const clone=fight.state.clones[0];
  const at=clone.npc.getLocation();
  player.getMovementQueue().requestWalk(new core.Location(at.getX()+2,at.getY()+2,at.getZ()));
  t.mock.method(player.getCombat(),"performNewAttack",()=>{
    if(outcome === "throws")throw Error("counterattack failure");
    return false;
  });
  fight.tickSpecial(Eclipse.clones,11);
  fight.tickSpecial(Eclipse.clones,12);
  if(outcome === "throws")assert.throws(()=>fight.tickSpecial(Eclipse.clones,13),/counterattack failure/);
  else fight.tickSpecial(Eclipse.clones,13);
  assert.equal(fight.state.parrying,null);
  assert.equal(player.getCombat().getTarget(),null);
  assert.equal(player.getInteractingMobile(),null);
});

test("parry preserves a clone the player explicitly selected", t => {
  const {player,fight}=enter(t);
  t.mock.method(Math,"random",()=>0.5);
  fight.startSpecial(Eclipse.clones,0);
  for(let offset=0;offset<=10;offset++)fight.tickSpecial(Eclipse.clones,offset);
  const clone=fight.state.clones[0];
  player.getCombat().attack(clone.npc);
  for(let offset=11;offset<=13;offset++)fight.tickSpecial(Eclipse.clones,offset);
  assert.equal(player.getCombat().getTarget(),clone.npc);
  assert.equal(player.getInteractingMobile(),clone.npc);
});

test("a departing clone's origin is offered again, but striking clones still block it", t => {
  const {fight} = enter(t);
  fight.startSpecial(Eclipse.clones, 0);
  let reused = false;
  t.mock.method(Common, "pick", offered => {
    const fading = fight.state.clones.find(c => c.age === Common.data.specials.clones.leaveAfter);
    if (fading) {
      const tile = fading.npc.getLocation();
      const direction = offered.find(d => Common.tileAt(fight.moon, d).equals(tile));
      assert.ok(direction, "the clone beginning to leave does not reserve its origin");
      reused = true;
      return direction;
    }
    return offered[0];
  });
  for (let offset = 0; offset <= 19; offset++) fight.tickSpecial(Eclipse.clones, offset);
  assert.equal(reused, true);
  const at = fight.state.clones.at(-1).npc.getLocation();
  assert.ok(fight.state.clones.some(c => c !== fight.state.clones.at(-1) && c.npc.getLocation().equals(at)));
});

for (const endAt of [null, "logout", "death", "leave"]) test(`final clone completes its visual tail across phase boundary (${endAt ?? 'normal'})`, t => {
  const {player, fight} = enter(t);
  const spec = Common.data.specials.clones;
  let cycle = 0;
  t.mock.method(core.World, "getProcessCycle", () => cycle);
  const animations = [];
  const animate = Common.animate;
  t.mock.method(Common, "animate", (npc, id) => { if(npc?.__moonClone) animations.push({npc, id, cycle}); return animate(npc,id); });
  fight.startSpecial(Eclipse.clones, 0);
  for (cycle = 0; cycle <= 54; cycle++) { fight.tickSpecial(Eclipse.clones, cycle); core.TaskManager.process(); }
  const clone = fight.state.clones.at(-1).npc;
  assert.equal(animations.filter(a => a.npc === clone && a.id === spec.attackAnim)[0].cycle, 53);
  fight.process({segment:{focus:5}, offset:0}); // cycle 55: phase boundary
  assert.equal(clone.isRegistered(), true);
  assert.equal(animations.filter(a => a.npc === clone && a.id === spec.leaveAnim)[0].cycle, 55);
  core.TaskManager.process(); // task must not advance the tail twice on boundary tick
  if(endAt) {
    if(endAt === 'logout') player.setRegistered(false);
    if(endAt === 'death') player.setHitpoints(0);
    fight.end({quiet:true});
    assert.equal(clone.isRegistered(), false, "fight end immediately removes detached pieces");
    assert.equal(fight.finishingNpcs.size, 0);
  }
  cycle = 56; core.TaskManager.process();
  assert.equal(clone.isRegistered(), !endAt, "normal tail survives until +7");
  cycle = 57; core.TaskManager.process();
  assert.equal(clone.isRegistered(), false, "removed at +7; never respawned by delayed task");
  assert.equal(fight.finishingNpcs.size, 0);
  assert.equal(animations.filter(a => a.npc === clone && a.id === spec.leaveAnim).length, 1);
});
