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
  core.RegionManager.init();
  Cycle = require("../plugins/bosses/moonsofperil/Cycle.MoonsOfPeril");
  Common = require("../plugins/bosses/moonsofperil/Common.MoonsOfPeril");
  Pieces = require("../plugins/bosses/moonsofperil/Pieces.MoonsOfPeril");
  ({ Fight } = require("../plugins/bosses/moonsofperil/Fight.MoonsOfPeril"));
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

const Spectators=require("../plugins/bosses/moonsofperil/Spectators.MoonsOfPeril");
function lobby(t,moon) {
  const arena=Cycle.arenaOf(moon);
  const audience=[],players=core.World.getPlayers();
  const view=new Proxy(players,{get:(target,key)=>{
    if(key===Symbol.iterator)return function*(){yield* audience;};
    const value=Reflect.get(target,key,target);return typeof value==="function"?value.bind(target):value;
  }});
  t.mock.method(core.World,"getPlayers",()=>view);
  Spectators.prepare(arena);
  const statue=[...core.MapObjects.mapObjects.values()].flat().find(o=>o.getId()===arena.spec.statue);
  assert.ok(statue,"real cache statue placement");
  const channel={kind:"test",remoteAddress:"127.0.0.1",isOpen:()=>true,send:()=>true,close(){},onData(){},onError(){},onClose(){}};
  const viewer=new Player(new PlayerSession(channel));viewer.setIndex(index++);viewer.setUsername("lobbytest");viewer.setRegistered(true);
  viewer.setLocation(statue.getLocation().clone().add(-1,0));
  viewer.getInventory().adds(core.ItemIdentifiers.STEEL_BAR,1);
  const packets=[];const sender=viewer.getPacketSender();
  for(const name of ["sendObject","sendObjectRemoval","sendObjectAnimation","sendProjectile","sendSoundEffect","sendAreaSound","sendVarbit","sendInterface"]){
    const original=sender[name].bind(sender);t.mock.method(sender,name,(...args)=>{packets.push({name,args});return original(...args);});
  }
  audience.push(viewer);
  t.after(()=>{Spectators.release(viewer);viewer.setRegistered(false);Spectators.prepare(arena);arena.setHidden(false);});
  return {arena,viewer,packets};
}

for(const [moon,name,last] of [["blood","jaguars",12],["blood","rain",12],["blue","freeze",12],["blue","storm",12],["eclipse","clones",14],["eclipse","rays",14]])test(`empty ${moon} arena shows ${name} safely from its lobby`,t=>{
  const {arena,viewer,packets}=lobby(t,moon);
  const segment=arena.segments.find(s=>s.special===name);
  let offset=0,cycle=5000;t.mock.method(core.World,"getProcessCycle",()=>cycle);t.mock.method(arena,"phase",()=>segment.start+offset);arena.lastPhase=-1;
  const hp=viewer.getHitpoints(),stage=viewer.getAttribute("quest:perilous_moons:stage");
  for(offset=0;offset<=last;offset++){
    cycle++;arena.process();
    for(const npc of core.World.getNpcs())if(npc?.__moonPreview)npc.getMovementQueue().process();
    core.TaskManager.process();
  }
  assert.equal(arena.fights.size,0,"no fake fighter joins the combat registry");
  const visuals=[...core.World.getNpcs()].filter(n=>n?.__moonPreview&&n.canBeObservedBy(viewer));
  assert.ok(visuals.length||packets.some(p=>p.name==="sendObject"),"special NPCs or scenery are visible");
  for(const npc of visuals){
    assert.equal(npc.isOwnerOnly(),true,"other players cannot interact or aggro");
    assert.equal(npc.isUntargetable(),true);
    assert.equal(npc.getOwner().isRegistered(),false,"visual actor is not a world player");
  }
  assert.equal(packets.filter(p=>p.name==="sendSoundEffect"||p.name==="sendAreaSound").length,0,"lobby viewers receive visuals, not personal or area sounds");
  assert.equal(viewer.getHitpoints(),hp);
  assert.equal(viewer.getInventory().getAmount(core.ItemIdentifiers.STEEL_BAR),1);
  assert.equal(viewer.getAttribute("quest:perilous_moons:stage"),stage);
  assert.ok(!packets.some(p=>p.name==="sendVarbit"||p.name==="sendInterface"),"no combat UI or state forwarded");
  Spectators.release(viewer);
  for(const npc of visuals)assert.equal(npc.canBeObservedBy(viewer),false,"release removes visual access immediately");
});

test("ordinary private NPCs remain owner-only unless explicitly shared for observation",t=>{
  const {viewer}=lobby(t,"blood");
  const owner=new Player(new PlayerSession({kind:"test",remoteAddress:"127.0.0.1",isOpen:()=>false,send:()=>false,close(){},onData(){},onError(){},onClose(){}}));
  const at=viewer.getLocation();
  const npc=Common.api.spawnNpc({id:Common.data.specials.jaguars.npc,x:at.getX(),y:at.getY(),z:at.getZ(),owner,ownerOnly:true});
  t.after(()=>Common.api.removeNpc(npc));
  assert.equal(npc.canBeObservedBy(owner),true);
  assert.equal(npc.canBeObservedBy(viewer),false);
  npc.setAdditionalObservers(p=>p===viewer);
  assert.equal(npc.canBeObservedBy(viewer),true);
  assert.equal(npc.isOwnerOnly(),true,"observation does not grant interaction ownership");
  npc.setAdditionalObservers(null);assert.equal(npc.canBeObservedBy(viewer),false);
});

for (const moon of ["blood", "blue", "eclipse"]) test(`${moon} lobby scenery with wide NPC view completes two cycles without leaving objects behind`, t => {
  const { arena, viewer, packets } = lobby(t, moon);
  t.mock.method(viewer, "getNpcViewDistance", () => 52);
  let phase = 0, cycle = 9000;
  t.mock.method(core.World, "getProcessCycle", () => cycle);
  t.mock.method(arena, "phase", () => phase % arena.length);
  arena.lastPhase = -1;
  const visible = new Map();
  let cursor = 0;
  const hp = viewer.getHitpoints();
  const equipment = viewer.getEquipment().getItems().map(item => [item.getId(), item.getAmount()]);
  for (phase = 0; phase < arena.length * 2; phase++) {
    cycle++;
    arena.process();
    for (const npc of core.World.getNpcs()) if (npc?.__moonPreview) npc.getMovementQueue().process();
    core.TaskManager.process();
    for (; cursor < packets.length; cursor++) {
      const { name, args } = packets[cursor];
      if (name !== "sendObject" && name !== "sendObjectRemoval") continue;
      const loc = args[0], at = loc.getLocation();
      const key = `${at.getX()},${at.getY()},${at.getZ()},${loc.getType()}`;
      if (name === "sendObject") visible.set(key, loc); else visible.delete(key);
    }
  }
  assert.equal(packets.filter(p=>p.name==="sendSoundEffect"||p.name==="sendAreaSound").length,0,"silent across full cycles of every special");
  assert.equal(visible.size, 0, "normal phase has no lingering personal special objects");
  assert.equal(viewer.getHitpoints(), hp);
  assert.deepEqual(viewer.getEquipment().getItems().map(item => [item.getId(), item.getAmount()]), equipment);
  assert.deepEqual([...core.World.getNpcs()].filter(npc => npc?.__moonPreview && npc.canBeObservedBy(viewer)).map(npc => ({id:npc.getId(),moon:npc.getOwner().getLocation().toString()})), []);
});

test("explicit NPC observers are admitted and removed through the world's local-NPC update", t => {
  const { viewer } = lobby(t, "blood");
  const at = viewer.getLocation();
  const npc = Common.api.spawnNpc({ id: Common.data.specials.jaguars.npc, x: at.getX(), y: at.getY(), z: at.getZ(), ownerOnly: true });
  t.after(() => Common.api.removeNpc(npc));
  npc.setNeedsPlacement(false);
  core.World.updateLocalNpcs(viewer, [npc]);
  assert.ok(!viewer.getLocalNpcs().includes(npc));
  npc.setAdditionalObservers(player => player === viewer);
  core.World.updateLocalNpcs(viewer, [npc]);
  assert.ok(viewer.getLocalNpcs().includes(npc));
  core.World.updateLocalNpcs(viewer, [npc]);
  assert.equal(viewer.getLocalNpcs().filter(value => value === npc).length, 1);
  npc.setAdditionalObservers(null);
  core.World.updateLocalNpcs(viewer, [npc]);
  assert.ok(!viewer.getLocalNpcs().includes(npc));
});
