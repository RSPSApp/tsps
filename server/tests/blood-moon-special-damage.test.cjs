const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");

let core, Cycle, Common, Pieces, Fight, index = 11800;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  new NpcDefinitionLoader().load();
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  Cycle = require("../plugins/bosses/moonsofperil/Cycle.MoonsOfPeril");
  Common = require("../plugins/bosses/moonsofperil/Common.MoonsOfPeril");
  Pieces = require("../plugins/bosses/moonsofperil/Pieces.MoonsOfPeril");
  ({ Fight } = require("../plugins/bosses/moonsofperil/Fight.MoonsOfPeril"));
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

/** Real fighter and private special pieces; every test cleans up its registered NPCs. */
function enter(t, offset = [2, 2]) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(index++); player.setUsername("bloodtest" + player.getIndex()); player.setRegistered(true);
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(Common.tileAt("blood", offset));
  const arena = Cycle.arenaOf("blood");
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


function bloodSpecial(t,arena,name){
  const segment=arena.segments.find(s=>s.special===name);
  assert.ok(segment);
  t.mock.method(arena,"phase",()=>segment.start);
  return arena.specialFor().special;
}


test("late entry after jaguar retreat has no further strikes",t=>{
  const {fight,arena,player}=enter(t);
  const special=bloodSpecial(t,arena,"jaguars");
  const spec=Common.data.specials.jaguars;
  player.setLocation(Common.tileAt("blood",spec.jaguars[0].front[0]));
  const hits=[];
  t.mock.method(fight,"hurt",amount=>{hits.push(amount);return amount;});
  t.mock.method(fight,"heal",()=>{});
  fight.startSpecial(special,spec.retreat);
  for(let offset=spec.retreat;offset<=spec.remove;offset++)fight.tickSpecial(special,offset);
  assert.equal(hits.length,0,"retreating jaguars cannot punish a new entrant");
});

test("jaguars strike six times, then retreat without an extra seventh attack",t=>{
  const {fight,arena,player}=enter(t);
  const special=bloodSpecial(t,arena,"jaguars");
  const spec=Common.data.specials.jaguars;
  player.setLocation(Common.tileAt("blood",spec.jaguars[0].front[0]));
  let offset=0,cycle=Common.core.World.getProcessCycle();
  t.mock.method(Common.core.World,"getProcessCycle",()=>cycle);
  const hurts=[],heals=[];
  t.mock.method(fight,"hurt",amount=>{hurts.push(offset);return amount;});
  t.mock.method(fight,"heal",amount=>heals.push(amount));
  fight.startSpecial(special,0);
  for(offset=0;offset<=spec.remove;offset++){cycle++;fight.tickSpecial(special,offset);special.afterMovement(fight);}
  assert.deepEqual(hurts.filter(t=>t>=spec.strikeFirst),[10,16,22,28,34,40]);
  assert.ok(hurts.includes(3),"initial sap remains intact");
  assert.equal(fight.state.jaguars.length,0);
});

function jaguarPools(t,standOn){
  const f=enter(t),special=bloodSpecial(t,f.arena,"jaguars"),spec=Common.data.specials.jaguars;
  f.player.setLocation(Common.tileAt("blood",standOn));
  let offset=0,cycle=Common.core.World.getProcessCycle();
  t.mock.method(Common.core.World,"getProcessCycle",()=>cycle);
  const hurts=[];
  t.mock.method(f.fight,"hurt",amount=>{hurts.push(offset);return amount;});
  t.mock.method(f.fight,"heal",()=>{});
  f.fight.startSpecial(special,0);
  // One tick in World's order: the special's tick, then `move` (the player's movement), then afterMovement.
  const step=(to,move)=>{for(;offset<=to;offset++){cycle++;f.fight.tickSpecial(special,offset);if(offset===to)move?.();special.afterMovement(f.fight);}};
  return {...f,special,spec,hurts,step,cue:wave=>spec.poolFirst+spec.every*wave+spec.poolDespawnAge};
}
const RING_TILE=[-1,2],OFF_RING=[-2,2];

test("a jaguar ring pool hurts on its explosion cue, three ticks after it lands, not while forming (rsprox 1693, normal world)",t=>{
  const f=jaguarPools(t,RING_TILE);
  f.step(f.cue(0)-1);
  assert.deepEqual(f.hurts.filter(o=>o>=f.spec.poolFirst),[],"forming pool: no damage");
  f.step(f.cue(0));
  assert.deepEqual(f.hurts.filter(o=>o>=f.spec.poolFirst),[f.cue(0)],"the hit lands on the cue tick");
  f.step(f.spec.poolFirst+f.spec.poolGoneAge+1);
  assert.equal(f.hurts.filter(o=>o>=f.spec.poolFirst&&o<f.spec.poolFirst+f.spec.every).length,1,"once per pool");
});

test("stepping off a ring pool on its cue tick is still hit; stepping on then is not (rsprox 1693, ticks 2941-2942 and 2935)",t=>{
  const off=jaguarPools(t,RING_TILE);
  off.step(off.cue(0),()=>off.player.setLocation(Common.tileAt("blood",OFF_RING)));
  assert.deepEqual(off.hurts.filter(o=>o>=off.spec.poolFirst),[off.cue(0)],"damage is checked before the tick's movement");
  const on=jaguarPools(t,OFF_RING);
  on.step(on.cue(0),()=>on.player.setLocation(Common.tileAt("blood",RING_TILE)));
  assert.deepEqual(on.hurts.filter(o=>o>=on.spec.poolFirst),[],"arriving on the cue tick is too late to be hit");
});

test("the last ring wave still explodes after the jaguars retreat (rsprox 1104, 24396-24399)",t=>{
  const f=jaguarPools(t,RING_TILE);
  const last=f.cue(f.spec.waves-1);
  assert.ok(last>f.spec.retreat,"control: the seventh wave's cue comes after the retreat");
  f.step(last+1);
  assert.ok(f.hurts.includes(last),`the seventh wave hits at ${last}: ${JSON.stringify(f.hurts)}`);
});

function rain(t) {
  const f=enter(t),special=bloodSpecial(t,f.arena,"rain"),spec=Common.data.specials.rain;
  t.mock.method(Math,"random",()=>0);
  const target=[spec.area[0],spec.area[2]],hits=[],heals=[];
  t.mock.method(f.fight,"hurt",amount=>{hits.push(amount);return amount;});
  t.mock.method(f.fight,"heal",amount=>heals.push(amount));
  f.fight.startSpecial(special,spec.poolsFrom);
  return {...f,special,spec,target,hits,heals,tick:offset=>f.fight.tickSpecial(special,offset)};
}

test("forming blood pools warn without hurting or healing the Moon",t=>{
  const f=rain(t);
  f.player.setLocation(Common.tileAt("blood",f.target));
  // A pool is age 0 on the tick it lands and explodes despawnAge ticks later (rsprox 1104, 3276, 1693).
  for(let offset=f.spec.poolsFrom;offset<f.spec.poolsFrom+f.spec.despawnAge;offset++)f.tick(offset);
  assert.equal(f.fight.state.rain[0].age,f.spec.despawnAge-1);
  assert.deepEqual(f.hits,[]);
  assert.deepEqual(f.heals,[]);
});

test("a blood pool hits once at its explosion cue and heals twice actual damage",t=>{
  const f=rain(t);
  f.player.setLocation(Common.tileAt("blood",f.target));
  f.tick(f.spec.poolsFrom);
  const first=f.fight.state.rain[0];
  for(let offset=f.spec.poolsFrom+1;offset<=f.spec.poolsFrom+f.spec.goneAge;offset++)f.tick(offset);
  assert.deepEqual(f.hits,[1]);
  assert.deepEqual(f.heals,[2]);
  // (The fixed roll drops a fresh pool on the same tile as the first one goes.)
  assert.ok(!f.fight.state.rain.includes(first),"pool is removed at configured end");
});

test("leaving a blood pool before its explosion avoids damage",t=>{
  const f=rain(t);
  f.player.setLocation(Common.tileAt("blood",f.target));
  f.tick(f.spec.poolsFrom);
  f.player.setLocation(Common.tileAt("blood",[0,0]));
  for(let offset=f.spec.poolsFrom+1;offset<f.spec.poolsFrom+f.spec.goneAge;offset++)f.tick(offset);
  assert.deepEqual(f.hits,[]);
  assert.deepEqual(f.heals,[]);
});

test("walking onto an already exploded pool does not trigger late damage",t=>{
  const f=rain(t);
  f.player.setLocation(Common.tileAt("blood",[0,0]));
  for(let offset=f.spec.poolsFrom;offset<=f.spec.poolsFrom+f.spec.despawnAge;offset++)f.tick(offset);
  f.player.setLocation(Common.tileAt("blood",f.target));
  f.tick(f.spec.poolsFrom+f.spec.despawnAge+1);
  assert.deepEqual(f.hits,[]);
});


for(const dodge of [false,true])test(`jaguar impact checks post-movement position: dodge=${dodge}`,t=>{
  const {fight,arena,player}=enter(t),special=bloodSpecial(t,arena,"jaguars"),spec=Common.data.specials.jaguars;
  let cycle=1000; t.mock.method(core.World,"getProcessCycle",()=>cycle);
  const front=spec.jaguars[0].front[0];
  player.setLocation(Common.tileAt("blood",front));
  const hits=[];t.mock.method(fight,"hurt",amount=>{hits.push(amount);return amount;});t.mock.method(fight,"heal",()=>{});
  fight.startSpecial(special,10);hits.length=0;fight.tickSpecial(special,10);
  assert.equal(hits.length,0,"animation does not deal damage before movement");
  if(dodge){player.getMovementQueue().requestWalk(Common.tileAt("blood",[front[0],front[1]+1]));player.getMovementQueue().process();}
  require("../dist/game/model/areas/AreaManager").AreaManager.process(player);
  assert.equal(hits.length,dodge?0:1,"real area processing resolves impact after movement");
});

test("stopping the jaguar phase cancels its pending cleave",t=>{
  const {fight,arena,player}=enter(t),special=bloodSpecial(t,arena,"jaguars");
  let cycle=1000;t.mock.method(core.World,"getProcessCycle",()=>cycle);
  player.setLocation(Common.tileAt("blood",Common.data.specials.jaguars.jaguars[0].front[0]));
  const hits=[];t.mock.method(fight,"hurt",amount=>hits.push(amount));
  fight.startSpecial(special,10);hits.length=0;fight.tickSpecial(special,10);fight.stopSpecial();cycle++;
  special.afterMovement(fight);assert.equal(hits.length,0);
});

for(const movement of ["stay","under","outside"])test(`third blood siphon with movement=${movement}`,t=>{
  const {fight,arena,player}=enter(t),Attacks=require("../plugins/bosses/moonsofperil/Attacks.MoonsOfPeril");
  let cycle=2000;t.mock.method(core.World,"getProcessCycle",()=>cycle);t.mock.method(Math,"random",()=>0.5);
  t.mock.method(arena,"focus",()=>1);
  player.getSkillManager().setCurrentLevels(core.Skill.HITPOINTS,99).setMaxLevel(core.Skill.HITPOINTS,99).setExperience(core.Skill.HITPOINTS,core.SkillManager.getExperienceForLevel(99));
  const glyph=Common.tileAt("blood",Common.data.glyphs[1]);player.setLocation(glyph);
  const heals=[];t.mock.method(fight,"heal",amount=>heals.push(amount));
  const Curses=require("../plugins/bosses/moonsofperil/Curses.MoonsOfPeril");
  const stacks=[];t.mock.method(Curses,"add",(_fight,count)=>stacks.push({cycle,count}));
  const rolls=[];const roll=core.CombatFactory.applyStyleDamage;
  t.mock.method(core.CombatFactory,"applyStyleDamage",(...args)=>{rolls.push(cycle);return roll(...args);});
  Attacks.attack(arena);
  for(let tick=1;tick<=3;tick++) {
    cycle++;
    if(tick===2&&movement!=="stay")player.setLocation(Common.tileAt("blood",movement==="under"?[2,2]:[-6,-6]));
    if(tick===3)player.setLocation(glyph);
    core.TaskManager.process();player.getCombat().getHitQueue().process(cycle);
  }
  // Under the Moon (Wiki) or off the glyph (rsprox 1104 ticks 24415-24418, league: the hits pass a
  // fighter off the glyph by) the third hit and its heal never come; the off-glyph burn is Attacks.burn's.
  assert.equal(heals.some(amount=>amount>=30),movement==="stay","only a fighter who stays takes the third heal");
  assert.equal(rolls.filter(c=>c===2003).length,movement==="stay"?1:0,"stepping under or off skips the third damage/accuracy roll");
  assert.equal(stacks.filter(s=>s.cycle===2003).length,movement==="stay"?1:0,"an avoided third attack adds no curse stack");
  assert.ok(player.getHitpoints()<99,"the earlier hits still land");
});

test("first fighter sees the current normal-attack circle without waiting for a focus change", t => {
  const { fight, arena } = enter(t);
  const segment = arena.segments.find(s => !s.special);
  t.mock.method(arena, "phase", () => segment.start + 2);
  arena.clearCircle();
  arena.circleFocus = segment.focus;
  t.after(() => arena.clearCircle());
  fight.begin();
  assert.ok(arena.circle?.isRegistered(), "entry materializes the circle even if the remembered focus is unchanged");
  assert.equal(arena.circleFocus, segment.focus);
});

function jaguarRecovery(t) {
  const f = enter(t), special = bloodSpecial(t, f.arena, "jaguars");
  let onHit;
  require("../plugins/bosses/moonsofperil/BloodMoon.MoonsOfPeril")({ onNpcHitModify: handler => { onHit = handler; } });
  f.fight.startSpecial(special, 2);
  f.fight.tickSpecial(special, 2);
  f.player.getSkillManager().setMaxLevel(core.Skill.HITPOINTS, 99).setCurrentLevel(core.Skill.HITPOINTS, 50, false);
  const messages = [];
  t.mock.method(f.player, "sendMessage", text => messages.push(text));
  return { ...f, messages, hit: (focus, damage) => onHit({ npc: f.fight.state.jaguars.find(j => j.focus === focus).npc, hit: { getAttacker: () => f.player, getTotalDamage: () => damage } }) };
}

test("highlighted jaguar restores one fifth of damage rather than consuming all blood on one strong hit", t => {
  const f = jaguarRecovery(t), before = f.player.getHitpoints();
  f.hit(f.fight.state.safe, 30);
  assert.equal(f.player.getHitpoints(), before + 6);
  assert.equal(f.fight.state.sapped, Common.data.specials.jaguars.sapped - 6);
  assert.deepEqual(f.messages, []);
});

test("wrong jaguar refuses blood while highlighted jaguar remains recoverable", t => {
  const f = jaguarRecovery(t), safe = f.fight.state.safe, before = f.player.getHitpoints();
  f.hit((safe + 1) % 8, 30);
  assert.equal(f.player.getHitpoints(), before);
  assert.equal(f.fight.state.sapped, Common.data.specials.jaguars.sapped);
  assert.deepEqual(f.messages, [Common.data.specials.jaguars.noBloodMessage]);
  f.hit(safe, 30);
  assert.equal(f.player.getHitpoints(), before + 6);
});

test("full health does not spend the highlighted jaguar's unrecovered blood", t => {
  const f = jaguarRecovery(t);
  f.player.getSkillManager().setCurrentLevel(core.Skill.HITPOINTS, 99, false);
  f.hit(f.fight.state.safe, 30);
  assert.equal(f.player.getHitpoints(), 99);
  assert.equal(f.fight.state.sapped, Common.data.specials.jaguars.sapped);
  f.player.getSkillManager().setCurrentLevel(core.Skill.HITPOINTS, 96, false);
  f.hit(f.fight.state.safe, 30);
  assert.equal(f.player.getHitpoints(), 99);
  assert.equal(f.fight.state.sapped, Common.data.specials.jaguars.sapped - 3);
});

test("dodging the cleave then returning to attack next tick does not receive a delayed hit", t => {
  const { fight, arena, player } = enter(t), special = bloodSpecial(t, arena, "jaguars"), spec = Common.data.specials.jaguars;
  let cycle = 3000;
  t.mock.method(core.World, "getProcessCycle", () => cycle);
  const front = spec.jaguars[0].front[0], away = [front[0], front[1] + 1], hits = [];
  player.setLocation(Common.tileAt("blood", front));
  t.mock.method(fight, "hurt", amount => { hits.push(amount); return amount; });
  t.mock.method(fight, "heal", () => {});
  fight.startSpecial(special, spec.strikeFirst);
  hits.length = 0; // initial entry drain is separate from the cleave under test
  fight.tickSpecial(special, spec.strikeFirst);
  player.getMovementQueue().requestWalk(Common.tileAt("blood", away));
  player.getMovementQueue().process();
  require("../dist/game/model/areas/AreaManager").AreaManager.process(player);
  assert.equal(hits.length, 0, "dodge is accepted after movement on the strike tick");
  cycle++;
  fight.tickSpecial(special, spec.strikeFirst + 1);
  player.getMovementQueue().requestWalk(Common.tileAt("blood", front));
  player.getMovementQueue().process();
  require("../dist/game/model/areas/AreaManager").AreaManager.process(player);
  assert.equal(hits.length, 0, "returning after the cleave does not trigger a stale attack");
});

for (const offset of [3, 4, 15, 30, 39, 41]) test(`joining active jaguars at offset ${offset} drains once three ticks after entry`, t => {
  const { fight, arena } = enter(t), special = bloodSpecial(t, arena, "jaguars"), hits = [];
  t.mock.method(fight, "hurt", amount => { hits.push(amount); return amount; });
  t.mock.method(fight, "heal", () => {});
  const effects=[];
  t.mock.method(Common,"sound",(_player,id)=>effects.push(['sound',id]));
  t.mock.method(Common,"projectile",()=>effects.push(['projectile']));
  t.mock.method(fight.player,"sendMessage",text=>effects.push(['message',text]));
  fight.startSpecial(special, offset);
  assert.equal(hits.length, 0, "no damage on the join tick");
  fight.tickSpecial(special,offset);
  assert.deepEqual(effects,[],"no effects on entry");
  fight.tickSpecial(special,offset+1);
  assert.deepEqual(effects,[['sound',Common.data.specials.jaguars.raiseSound]],"raise sound one tick after entry");
  fight.tickSpecial(special,offset+2);
  assert.equal(hits.length,0,"three full ticks before the entry drain");
  fight.tickSpecial(special,offset+3);
  assert.equal(hits.length,1);
  assert.ok(hits[0]>=1&&hits[0]<=Common.data.specials.jaguars.drainMax);
  fight.tickSpecial(special,offset+3);
  assert.equal(hits.length,1,"one entry drain even if this offset is processed again");
  assert.deepEqual(effects,[['sound',Common.data.specials.jaguars.raiseSound],['projectile'],['message',Common.data.specials.jaguars.drainMessage]],"one delayed presentation with the payout");
});

for (const offset of [42, 43, 44]) test(`joining jaguars at offset ${offset} cannot drain after retreat`, t => {
  const { fight, arena } = enter(t), special = bloodSpecial(t, arena, "jaguars"), hits = [];
  t.mock.method(fight, "hurt", amount => hits.push(amount));
  fight.startSpecial(special, offset);
  for (let at = offset; at <= Common.data.specials.jaguars.remove; at++) fight.tickSpecial(special, at);
  assert.deepEqual(hits, []);
});

for(const ending of ['stop','end'])test(`pending late-entry drain is cancelled by ${ending}`,t=>{
  const {fight,arena}=enter(t),special=bloodSpecial(t,arena,'jaguars');
  const hits=[];t.mock.method(fight,'hurt',amount=>hits.push(amount));
  fight.startSpecial(special,39);
  if(ending==='end')fight.end({quiet:true});else fight.stopSpecial();
  fight.tickSpecial(special,42);
  assert.equal(hits.length,0);
});

for (let focus = 0; focus < 8; focus++) test(`standing still in jaguar ${focus}'s cleave receives all six attacks`, t => {
  const { fight, arena, player } = enter(t), special = bloodSpecial(t, arena, "jaguars"), spec = Common.data.specials.jaguars;
  let cycle = 4000, offset = 0;
  t.mock.method(core.World, "getProcessCycle", () => cycle);
  player.setLocation(Common.tileAt("blood", spec.jaguars[focus].front[0]));
  const hits = [];
  t.mock.method(fight, "hurt", amount => { if (offset >= spec.strikeFirst) hits.push(offset); return amount; });
  t.mock.method(fight, "heal", () => {});
  fight.startSpecial(special, 0);
  for (offset = 0; offset <= spec.remove; offset++) {
    cycle++;
    fight.tickSpecial(special, offset);
    special.afterMovement(fight);
  }
  assert.deepEqual(hits, [10, 16, 22, 28, 34, 40]);
});
