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
  let offset=0;
  const hurts=[],heals=[];
  t.mock.method(fight,"hurt",amount=>{hurts.push(offset);return amount;});
  t.mock.method(fight,"heal",amount=>heals.push(amount));
  fight.startSpecial(special,0);
  for(offset=0;offset<=spec.remove;offset++)fight.tickSpecial(special,offset);
  assert.deepEqual(hurts.filter(t=>t>=spec.strikeFirst),[10,16,22,28,34,40]);
  assert.ok(hurts.includes(3),"initial sap remains intact");
  assert.equal(fight.state.jaguars.length,0);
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
  for(let offset=f.spec.poolsFrom;offset<f.spec.poolsFrom+f.spec.despawnAge-1;offset++)f.tick(offset);
  assert.equal(f.fight.state.rain[0].age,f.spec.despawnAge-1);
  assert.deepEqual(f.hits,[]);
  assert.deepEqual(f.heals,[]);
});

test("a blood pool hits once at its explosion cue and heals twice actual damage",t=>{
  const f=rain(t);
  f.player.setLocation(Common.tileAt("blood",f.target));
  for(let offset=f.spec.poolsFrom;offset<f.spec.poolsFrom+f.spec.goneAge;offset++)f.tick(offset);
  assert.deepEqual(f.hits,[1]);
  assert.deepEqual(f.heals,[2]);
  assert.equal(f.fight.state.rain.length,0,"pool is removed at configured end");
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
  for(let offset=f.spec.poolsFrom;offset<f.spec.poolsFrom+f.spec.despawnAge;offset++)f.tick(offset);
  f.player.setLocation(Common.tileAt("blood",f.target));
  f.tick(f.spec.poolsFrom+f.spec.despawnAge);
  assert.deepEqual(f.hits,[]);
});
