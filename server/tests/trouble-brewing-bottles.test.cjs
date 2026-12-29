// Real production plugins/cache, Player/Inventory and native packets; only the wire is stubbed.
// When Trouble Brewing starts a bottle of rum and how long one lies on the belt (Wiki; rsprox recording 1849 ticks 2003-2066).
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
const {MapObjects} = require('../dist/game/entity/impl/object/MapObjects');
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
async function useOnBoiler(f, itemId, index) {
  const [x, y, z] = Common.BASE[f.team].boilers[index].split(',').map(Number);
  const tile = new core.Location(x, y, z);
  const objectId = Array.from({length: 40}, (_, i) => 15890 + i).find((id) => MapObjects.get(id, tile));
  assert.match(core.ObjectDefinition.forId(objectId)?.getName() ?? '', /boiler/i, 'the boiler standing there');
  f.p.setLocation(new core.Location(x, y - 1, z));
  await f.c.dispatch([{type:'item_on_object',widgetId:149<<16,objectId,x,y,itemId,slot:f.inv.getSlotForItemId(itemId)}]);
  f.c.processTurnPackets();
  core.TaskManager.processWalkTo(f.p.getIndex()); f.p.getMovementQueue().process();
}
async function useOnHopper(f, itemId, kind, team = f.team) {
  const [x, y] = hopperTile(team, kind);
  await f.c.dispatch([{type:'item_on_object',widgetId:149<<16,objectId:HOPPER_LOC[team],x,y,itemId,slot:f.inv.getSlotForItemId(itemId)}]);
  f.c.processTurnPackets();
  core.TaskManager.processWalkTo(f.p.getIndex()); f.p.getMovementQueue().process();
}
function ticks(f, n = 1) { while (n-- > 0) { core.TaskManager.process(); core.ItemOnGroundManager.process(); core.TaskManager.processWalkTo(f.p.getIndex()); f.p.getMovementQueue().process(); } }
/** Everything for `bottles` bottles, and three burning boilers. */
function stock(f, bottles) {
  for (const [kind, needed] of Object.entries(Common.BREW_REQUIRED)) f.state.hoppers[kind] = needed * bottles;
  for (const boiler of f.state.boilers) { boiler.logs = 9; boiler.lit = true; }
}
const lies = (bottle) => core.World.getItems().includes(bottle);
/** Brew the first bottle, and stop on the tick it arrives. */
function firstBottle(f) {
  for (let i = 0; i < 70 && !f.state.bottle; i++) ticks(f);
  assert.ok(f.state.bottle, 'the first bottle arrives');
  return f.state.bottle;
}
const give = (f, ...ids) => ids.forEach((id, slot) => { if (id) f.inv.setItem(slot, new core.Item(id, 1)); });

test('the next bottle waits by itself, but an ingredient starts it at once', async t => {
  for (const early of [false, true]) {
    const f=actor(t); stock(f, 2); standAt(f.p,'blue','bark');
    firstBottle(f);
    ticks(f, 10);
    assert.equal(f.state.brewing, 0, 'nothing brews in the wait');
    if (early) {
      give(f, B.bark);
      await useOnHopper(f, B.bark, 'bark'); ticks(f);
      assert.ok(f.state.brewing >= Common.BREW_TICKS - 1, 'started on the deposit');
      assert.deepEqual(f.state.hoppers, {bitternut:0,sweetgrub:0,water:0,colour:0,bark:1}, 'one bottle\'s ingredients taken, once');
    } else {
      ticks(f, 46);
      assert.equal(f.state.brewing, 0, '56 ticks after the bottle');
      ticks(f, 3);
      assert.ok(f.state.brewing > 0, 'about 34 seconds after the bottle');
    }
  }
});

test('a log starts it too, on the tick it goes in; one that completes nothing leaves the wait as it was', async t => {
  const f=actor(t); stock(f, 2);
  firstBottle(f); ticks(f, 10);
  give(f, B.logs, B.logs);
  f.state.hoppers.bitternut = 0;
  f.state.boilers[0].logs = 8;
  const left = f.state.cooldown;
  await useOnBoiler(f, B.logs, 0);
  assert.equal(f.state.boilers[0].logs, 9, 'the log went in');
  assert.equal(f.state.brewing, 0, 'no bitternut, no brew');
  assert.equal(f.state.cooldown, left);
  f.state.hoppers.bitternut = 1;
  await useOnBoiler(f, B.logs, 0);
  assert.equal(f.state.brewing, Common.BREW_TICKS, 'recording 1849 tick 2003');
});

test('a bottle left on the belt breaks when the next arrives, or by itself when none is brewing', async t => {
  const f=actor(t); stock(f, 2); standAt(f.p,'blue','bark');
  const first=firstBottle(f);
  ticks(f, 50);
  give(f, B.bark);
  await useOnHopper(f, B.bark, 'bark'); ticks(f);
  ticks(f, Common.BREW_TICKS - 5);
  assert.equal(f.state.bottle, first); assert.ok(lies(first), 'still on the belt 109 ticks on: the next is brewing');
  ticks(f, 6);
  const second=f.state.bottle;
  assert.ok(second && second !== first, 'the next one has arrived');
  assert.deepEqual([lies(first), lies(second)], [false, true], 'and broke the first');
  ticks(f, 55);
  assert.ok(lies(second));
  ticks(f, 5);
  assert.equal(f.state.bottle, null); assert.equal(lies(second), false, 'nothing brews: gone after about 34 seconds');
});

test('a bottle left on the belt also waits for one that started by itself', async t => {
  const f=actor(t); stock(f, 2);
  const first=firstBottle(f);
  ticks(f, 58);
  assert.equal(f.state.brewing, Common.BREW_TICKS, 'the next one starts by itself');
  ticks(f, Common.BREW_TICKS - 1);
  assert.equal(f.state.bottle, first); assert.ok(lies(first), 'until the tick before the next arrives');
  ticks(f);
  assert.ok(f.state.bottle && f.state.bottle !== first);
  assert.deepEqual([lies(first), lies(f.state.bottle)], [false, true]);
});

/** Lay a bottle on the belt and click Take on it from beside it. */
async function take(f) {
  if (!f.state.bottle) f.game.completeBrew(f.team);
  const [x, y, z] = Common.BASE[f.team].conveyor;
  f.p.setLocation(new core.Location(x, y + (f.team === 'blue' ? 1 : -1), z));
  const before = f.state.score;
  await f.c.dispatch([{type:'ground_item_action',itemId:B.rum,x,y,option:'Take'}]);
  f.c.processTurnPackets();
  core.TaskManager.processWalkTo(f.p.getIndex()); ticks(f, 3);
  return f.state.score - before;
}
/** How many bottles a player who put these in may take, each deposit through the hopper. */
async function bottlesFor(t, ...puts) {
  const f=actor(t);
  for (const [kind, id, amount] of puts) {
    standAt(f.p,'blue',kind);
    for (let i=0;i<amount;i++) { f.inv.setItem(0,new core.Item(id,1)); await useOnHopper(f,id,kind); ticks(f, 2); }
  }
  let taken=0;
  while (taken < 9 && await take(f)) taken++;
  assert.ok(f.state.bottle, 'the one refused is still on the belt');
  return taken;
}

test('a bottle can be taken for each share of the ingredients put in, and no more', async t => {
  assert.equal(await bottlesFor(t), 0, 'nothing put in');
  for (const [kind, id] of [['bark',B.bark],['sweetgrub',B.sweetgrubs],['bitternut',B.bitternut]])
    assert.equal(await bottlesFor(t, [kind,id,2]), 2, `${kind}: one each`);
  assert.equal(await bottlesFor(t, ['colour',B.blueWater,2]), 0);
  assert.equal(await bottlesFor(t, ['colour',B.blueWater,3]), 1, 'recording 1849 tick 1299');
  assert.equal(await bottlesFor(t, ['water',I.BUCKET_OF_WATER,4]), 0);
  assert.equal(await bottlesFor(t, ['water',I.BUCKET_OF_WATER,5]), 1, 'recording 1849 tick 1389');
  assert.equal(await bottlesFor(t, ['water',I.BUCKET_OF_WATER,25]), 3, 'the Wiki: 10, 10 and 5 buckets');
});

test('with water and other shares a bottle costs one of each, which gives the recorded 11 to 9', async t => {
  const f=actor(t);
  for (const [kind, amount] of [['bark',4],['sweetgrub',4],['bitternut',1],['colour',4],['water',7]]) f.game.deposit(f.p, kind, amount);
  assert.equal(f.game.bottlesOwed(f.p), 11, 'recording 1849 tick 1666');
  assert.equal(await take(f), 1);
  assert.equal(f.game.bottlesOwed(f.p), 9, 'tick 2085');
  assert.equal(await take(f), 1);
  assert.equal(f.game.bottlesOwed(f.p), 8, 'ours: no water left, so one');
});

test('the end of the round gives 100 Crafting, 250 Cooking and 150 Firemaking XP for a share that is not water', async t => {
  const {COOKING, FIREMAKING, CRAFTING}=core.Skill;
  const all=[[COOKING,250],[FIREMAKING,150],[CRAFTING,100]];
  for (const [puts, expected] of [
    [[], []], [[['water',25]], []], [[['colour',2]], []],
    [[['colour',3]], all], [[['bark',1]], all], [[['sweetgrub',1]], all], [[['bitternut',1],['water',5]], all],
  ]) {
    const f=actor(t);
    for (const [kind, amount] of puts) f.game.deposit(f.p, kind, amount);
    f.game.finish(); f.game.finish();
    assert.deepEqual(f.xp, expected, JSON.stringify(puts));
  }
  const f=actor(t);
  f.game.deposit(f.p,'bark'); assert.equal(await take(f), 1); assert.equal(f.game.bottlesOwed(f.p), 0);
  f.game.finish();
  assert.deepEqual(f.xp, all, 'also when the share went on a bottle');
});
