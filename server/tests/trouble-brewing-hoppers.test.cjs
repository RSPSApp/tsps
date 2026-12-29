// Real production plugins/cache, Player/Inventory and native packets; only the wire is stubbed.
// Trouble Brewing's hoppers against rsprox recording 1849 (Leagues V), ticks 542-1666.
process.env.DISABLE_PLAYER_BOTS = '1';
const assert = require('node:assert/strict');
const path = require('node:path');
const {before, after, test} = require('node:test');
require('../dist/Server').Server.installProductionPathResolver();
const {CachePipeline} = require('../dist/game/cache/CachePipeline');
const {PluginManager: PM} = require('../dist/plugins/PluginManager');
const {Player} = require('../dist/game/entity/impl/player/Player');
const {PlayerSession} = require('../dist/net/PlayerSession');
const {ClientConnection} = require('../dist/net/NetworkBuilder');
const {SkillManager} = require('../dist/game/content/skill/SkillManager');
const Common = require('../plugins/minigames/troublebrewing/Common.TroubleBrewing');
const {Game, items} = require('../plugins/minigames/troublebrewing/Game.TroubleBrewing');
const HOPPER_LOC = {blue: 15873, red: 15847}; // 1849 t830 and t542
let core, I, B, next = 6100;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  PM.loadFromDirectory(path.resolve(__dirname, '../plugins'));
  core = PM.getCoreApi(); I = core.ItemIdentifiers;
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(3816, 2948); core.RegionManager.loadMapFiles(3816, 3003);
  PM.emitServerStartup({});
  B = items();
});
after(() => PM.emitServerShutdown({}));

const hopperTile = (team, kind) => Common.BASE[team].hoppers[kind].split(',').map(Number);
/** Where 1849's player stood: south of each of blue's hoppers. The red base is the blue one turned round, so north there. */
function standAt(p, team, kind) {
  const [x, y, z] = hopperTile(team, kind);
  p.setLocation(new core.Location(x, y + (team === 'blue' ? -1 : 1), z));
}
function actor(t, team = 'blue') {
  const wire = {kind:'test',remoteAddress:'127.0.0.1',isOpen:()=>true,send:()=>true,close(){},onData(){},onError(){},onClose(){}};
  const p = new Player(new PlayerSession(wire));
  p.setUsername('brewhop'+next); p.setIndex(next++); p.setRegistered(true);
  p.needsPlacement=false;
  const c = new ClientConnection(wire); c.player=p;
  const game = new Game(team === 'red' ? {red:[p],blue:[]} : {red:[],blue:[p]});
  game.start();
  p.setNeedsPlacement(false); p.setResetMovementQueue(false);
  // Joining asks for 40 Cooking; a level up on the way would add its own message and animation.
  p.getSkillManager().setCurrentLevel(core.Skill.COOKING, 40, false).setMaxLevels(core.Skill.COOKING, 40, false)
    .setExperience(core.Skill.COOKING, SkillManager.getExperienceForLevel(40));
  const messages=[], anims=[];
  const sender=p.getPacketSender();
  t.mock.method(sender,'sendMessage',m=>{if(!String(m).startsWith('<col='))messages.push(['game',m]);return sender;});
  const typed=sender.sendTypedMessage.bind(sender);
  t.mock.method(sender,'sendTypedMessage',(type,m)=>{if(!String(m).startsWith('<col='))messages.push([type===core.ChatType.SPAM?'spam':type,m]);return typed(type,m);});
  const perform=p.performAnimation.bind(p);
  t.mock.method(p,'performAnimation',a=>{anims.push(a.getId());return perform(a);});
  const xp=[];
  const add=p.getSkillManager().addExperiences.bind(p.getSkillManager());
  t.mock.method(p.getSkillManager(),'addExperiences',(skill,amount,...rest)=>{xp.push([skill,amount]);return add(skill,amount,...rest);});
  t.after(()=>{ game.finish(); p.setRegistered(false); core.TaskManager.cancelTasks(p.getIndex()); });
  return {p,c,game,team,messages,anims,xp,inv:p.getInventory(),state:game.stateOf(team)};
}
async function useOnHopper(f, itemId, kind, team = f.team) {
  const [x, y] = hopperTile(team, kind);
  await f.c.dispatch([{type:'item_on_object',widgetId:149<<16,objectId:HOPPER_LOC[team],x,y,itemId,slot:f.inv.getSlotForItemId(itemId)}]);
  f.c.processTurnPackets();
  core.TaskManager.processWalkTo(f.p.getIndex()); f.p.getMovementQueue().process();
}
function tick(f) { core.TaskManager.process(); f.p.getMovementQueue().process(); }
const give = (f, ...ids) => ids.forEach((id, slot) => { if (id) f.inv.setItem(slot, new core.Item(id, 1)); });

test('one click pours every bucket of water: the first a tick later, then one every two ticks', async t => {
  const f=actor(t); standAt(f.p,'blue','water');
  give(f, I.LOGS, I.BUCKET_OF_WATER, I.KNIFE, I.BUCKET_OF_WATER, I.BUCKET_OF_WATER); // 1849 t1091-1096
  await useOnHopper(f, I.BUCKET_OF_WATER, 'water');
  assert.equal(f.state.hoppers.water, 0, 'nothing on the click itself');
  const poured=[];
  for (let i=0;i<8;i++) { tick(f); poured.push(f.state.hoppers.water); }
  assert.deepEqual(poured, [1,1,2,2,3,3,3,3], 't1092, 1094, 1096');
  assert.deepEqual([1,3,4].map(s=>f.inv.get(s).getId()), [I.BUCKET,I.BUCKET,I.BUCKET], 'each empty bucket back in its slot');
  assert.deepEqual(f.messages, Array(3).fill(['spam','You store the water in the hopper.']));
  assert.deepEqual(f.anims, [4238,4238,4238]);
  assert.deepEqual(f.xp, [], 'water gives no Cooking XP');
  assert.equal(f.game.contribution.get(f.p), 3);
});

test('walking away, another click or the end of the round stops the pouring', async t => {
  for (const how of ['walk','click','end']) {
    const f=actor(t); standAt(f.p,'blue','water');
    give(f, ...Array(5).fill(I.BUCKET_OF_WATER));
    await useOnHopper(f, I.BUCKET_OF_WATER, 'water');
    tick(f);
    assert.equal(f.state.hoppers.water, 1, how);
    if (how === 'walk') { const l=f.p.getLocation(); f.p.setLocation(new core.Location(l.getX()+1,l.getY(),l.getZ())); }
    if (how === 'click') { give(f, null, null, null, null, null, B.pipe); await useOnHopper(f, B.pipe, 'water'); }
    if (how === 'end') f.game.finish();
    for (let i=0;i<6;i++) tick(f);
    assert.equal(f.state.hoppers.water, 1, how);
  }
});

test('the other ingredients go in one a click, each with its line, 4238 and the Cooking XP', async t => {
  const C=core.Skill.COOKING;
  for (const [team, kind, id, line, xp, back] of [
    ['blue','bark',B.bark,'scrapey tree bark',100],     // t849
    ['blue','colour',B.blueWater,'blue water',100,I.BOWL], // t1295
    ['blue','sweetgrub',B.sweetgrubs,'sweetgrubs',100], // t1552
    ['blue','bitternut',B.bitternut,'bitternut',200],   // t1666
    ['red','colour',B.redWater,'red water',100,I.BOWL],
  ]) {
    const f=actor(t,team); standAt(f.p,team,kind);
    give(f, id, id);
    await useOnHopper(f, id, kind);
    assert.equal(f.state.hoppers[kind], 0);
    for (let i=0;i<6;i++) tick(f);
    assert.equal(f.state.hoppers[kind], 1, `${kind}: one a click`);
    assert.equal(f.inv.getAmount(id), 1);
    if (back) assert.equal(f.inv.getAmount(back), 1);
    assert.deepEqual(f.messages, [['spam',`You store the ${line} in the hopper.`]]);
    assert.deepEqual(f.anims, [4238]);
    assert.deepEqual(f.xp, [[C,xp]]);
  }
});

test('the wrong hopper names the one the item goes in, and keeps the item', async t => {
  for (const [id, kind, line] of [
    [B.bark,'bitternut','This is not the scrapey bark hopper.'], // t836
    [I.BUCKET_OF_WATER,'colour','This is not the water hopper.'], // t910
    [B.redWater,'colour','This is not the red water hopper.'],
  ]) {
    const f=actor(t); standAt(f.p,'blue',kind);
    give(f, id);
    await useOnHopper(f, id, kind);
    for (let i=0;i<3;i++) tick(f);
    assert.deepEqual(f.messages, [['game',line]]);
    assert.equal(f.inv.getAmount(id), 1);
    assert.equal(f.state.hoppers[kind], 0);
  }
});

test('something that is no ingredient does nothing interesting, at either hopper; the other team\'s takes nothing', async t => {
  for (const team of ['blue','red']) { // t868 and t542
    const f=actor(t); standAt(f.p,team,'water');
    give(f, B.pipe);
    await useOnHopper(f, B.pipe, 'water', team);
    assert.deepEqual(f.messages, [['game','Nothing interesting happens.']], team);
  }
  const f=actor(t); standAt(f.p,'red','water');
  give(f, I.BUCKET_OF_WATER);
  await useOnHopper(f, I.BUCKET_OF_WATER, 'water', 'red');
  for (let i=0;i<3;i++) tick(f);
  assert.equal(f.inv.getAmount(I.BUCKET_OF_WATER), 1);
  assert.deepEqual([f.game.stateOf('red').hoppers.water, f.game.stateOf('blue').hoppers.water], [0,0]);
});
