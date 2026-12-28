// Run after `yarn build`: node --test tests/construction-larder-takes.test.cjs
//
// Taking from a POH larder or shelf: the spam line for the item on the same tick as the
// animation, the sound and the item in the pack. Larder (rsprox 268 ticks 1217-1708):
// poh_larder_examine (3659) + synth 2581. Shelf (rsprox 268 ticks 5180-6745, also 269):
// human_use_toolrack (3697) + synth 2581, except a cup, which is silent in every capture.
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, after, test } = require('node:test');
process.env.DISABLE_PLAYER_BOTS = '1';
require('../dist/Server').Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager: PM } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSession } = require('../dist/net/PlayerSession');
const { ClientConnection } = require('../dist/net/NetworkBuilder');
const { GameObject } = require('../dist/game/entity/impl/object/GameObject');
const { ObjectDefinition } = require('../dist/game/definition/ObjectDefinition');
let core, House, Instance, portalId, seq = 0;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  core = PM.getCoreApi(); core.RegionManager.init(); ObjectDefinition.init();
  const errors=[], warnings=[], oldError=console.error, oldWarn=console.warn;
  console.error=(...a)=>errors.push(a); console.warn=(...a)=>{if(String(a[0]).includes('[plugins]')) warnings.push(a); else oldWarn(...a);};
  try { PM.loadFromDirectory(path.resolve(__dirname, '../plugins')); PM.emitServerStartup({}); } finally { console.error=oldError; console.warn=oldWarn; }
  assert.deepEqual(errors,[]);
  assert.deepEqual(warnings,[]);
  House = require('../plugins/skills/construction/House.Construction');
  Instance = require('../plugins/skills/construction/Instance.Construction');
  portalId = require('../plugins/skills/construction/Estate.Construction').HOUSE_LOCATIONS.find(x => x.id === 6).portal;
});
after(() => PM.emitServerShutdown({}));
function actor(t) {
  const channel = {kind:'test',remoteAddress:'127.0.0.1',isOpen:()=>true,send:()=>true,close(){},onData(){},onError(){},onClose(){}};
  const p = new Player(new PlayerSession(channel)), conn = new ClientConnection(channel); conn.player = p;
  const messages=[], spam=[], sounds=[], animations=[]; const send=p.sendMessage.bind(p); t.mock.method(p,'sendMessage',m=>{messages.push(m); return send(m);});
  const sender = p.getPacketSender();
  const typed = sender.sendTypedMessage.bind(sender);
  t.mock.method(sender,'sendTypedMessage',(type,text)=>{ if(type===core.ChatType.SPAM) spam.push(text); return typed(type,text); });
  const sound=sender.sendSound.bind(sender);
  t.mock.method(sender,'sendSound',(...args)=>{sounds.push(args); return sound(...args);});
  const animate=p.performAnimation.bind(p);
  t.mock.method(p,'performAnimation',(anim)=>{ animations.push(anim.getId()); return animate(anim); });
  let house; const errors=[], warnings=[], warn=console.warn.bind(console);
  t.mock.method(console,'error',(...args)=>errors.push(args));
  t.mock.method(console,'warn',(...args)=>{if(String(args[0]).includes('[plugins]')) warnings.push(args); else warn(...args);});
  t.after(()=>{
    const index=p.getIndex();
    try { if(house) core.TaskManager.cancelTasks(house); core.TaskManager.cancelTasks(p); core.TaskManager.cancelTasks(index); PM.emitPlayerLogout({player:p,username:p.getUsername()}); }
    finally { try { House.releaseHouse(p,true); } finally { core.World.getPlayers().remove(p); p.closeInterruptibleInterfaces(); } }
    if(house) { assert.equal(core.TaskManager.hasActiveTask(house),false); assert.equal(house.isDestroyed(),true); }
    assert.equal(core.TaskManager.hasActiveTask(p),false); assert.equal(core.TaskManager.hasActiveTask(index),false);
    assert.equal(House.houseFor(p),null); assert.equal(p.isRegistered(),false); assert.equal(Instance.PlayerHouseInstance.isAllocationLocation(p.getLocation()),false);
    assert.deepEqual(errors,[]); assert.deepEqual(warnings,[]);
  });
  p.setUsername(`lard${++seq}`); p.setLongUsername(core.Misc.stringToLongBigInt(p.getUsername()));
  p.setAttribute('bot-skip-persistence', true);
  const save = Instance.createDefaultHouseSave(); save.location = 6;
  save.rooms[1][4][6] = {roomKey:'KITCHEN',rotation:0,furniture:{SHELVES:'TEAK_SHELVES_2',LARDER:'TEAK_LARDER'}};
  p.setAttribute('construction:house', save); assert.equal(core.World.getPlayers().add(p), true);
  p.getSkillManager().setMaxLevels(core.Skill.CONSTRUCTION,99,false).setExperiences(core.Skill.CONSTRUCTION,core.SkillManager.getExperienceForLevel(99),false).setCurrentLevel(core.Skill.CONSTRUCTION,99,false);
  assert.equal(core.WorldDefinition.isMembersWorld(),true);
  p.moveTo(new core.Location(2542,3096,0)); p.setNeedsPlacement(false);
  const portal = new GameObject(portalId,new core.Location(2542,3097,0),10,2,null);
  const definition = ObjectDefinition.forPlayer(portalId,p) ?? ObjectDefinition.forId(portalId);
  assert.equal(PM.emitObjectInteraction({player:p,object:portal,objectId:portalId,definition,clickType:2,location:{x:2542,y:3097,z:0},sourceLocation:{x:2542,y:3096,z:0},handled:false}),true);
  for (let tick=0;tick<3;tick++) core.TaskManager.process();
  house=House.houseFor(p); assert.ok(house instanceof Instance.PlayerHouseInstance); assert.equal(house.owner,p); assert.equal(p.getPrivateArea(),house);
  const room=house.save.rooms[1][4][6];
  function object(key) {
    const furniture=Object.values(room.furnitureByLocation).find(f=>f.hotspotKey===key); assert.ok(furniture,key);
    const obj=house.furnitureObjects.find(o=>{const a=o.getLocation();return house.getFurnitureAt({x:a.getX(),y:a.getY(),z:a.getZ()},o.getId(),o.getType())===furniture;});
    assert.ok(obj,key); return obj;
  }
  return {p,conn,house,object,messages,spam,sounds,animations};
}
function action(f,key,name) {
  const object=f.object(key), at=object.getLocation(), id=object.getId(); f.p.moveTo(new core.Location(at.getX()-1,at.getY(),at.getZ())); f.p.setNeedsPlacement(false);
  const definition=ObjectDefinition.forPlayer(id,f.p) ?? ObjectDefinition.forId(id), i=definition.getInteractions().findIndex(x=>x?.toLowerCase()===name.toLowerCase()); assert.notEqual(i,-1);
  assert.equal(PM.emitObjectInteraction({player:f.p,object,objectId:id,definition,clickType:i+1,location:{x:at.getX(),y:at.getY(),z:at.getZ()},sourceLocation:{x:at.getX()-1,y:at.getY(),z:at.getZ()},handled:false}),true);
}
async function choose(f, choice) {
  for (let page = 0; page < 4; page++) {
    const pending = core.MultiChatboxPrompt.getPending(f.p); assert.ok(pending, `no menu for ${choice}`);
    const i = pending.options.findIndex(x=>x.toLowerCase()===choice.toLowerCase());
    if (i >= 0) { await f.conn.dispatch([{type:'dialogue_continue',widgetId:core.MultiChatboxPrompt.OPTIONS_WIDGET_ID,childIndex:i+1}]); f.conn.processTurnPackets(); return; }
    const more = pending.options.findIndex(x=>x.toLowerCase()==='more...');
    assert.notEqual(more, -1, `${choice} not on this page of ${pending.options.join('|')}`);
    await f.conn.dispatch([{type:'dialogue_continue',widgetId:core.MultiChatboxPrompt.OPTIONS_WIDGET_ID,childIndex:more+1}]); f.conn.processTurnPackets();
  }
  assert.fail(`${choice} never offered`);
}
async function take(f, key, choice) {
  f.spam.length = 0; f.sounds.length = 0; f.animations.length = 0; f.messages.length = 0;
  action(f, key, 'Search');
  await choose(f, choice);
}

test('larder takes play the recorded line, examine animation and pickup sound', async (t) => {
  const f = actor(t);
  const cases = [
    ['Tea', 7738, 'You take some tea leaves.'],
    ['Milk', 1927, 'You take a bucket of milk.'],
    ['Egg', 1944, 'You take an egg.'],
    ['Flour', 1933, 'You take some flour.'],
    ['Potatoes', 1942, 'You take a potato.'],
    ['Garlic', 1550, 'You take a garlic bulb.'],
    ['Onions', 1957, 'You take an onion.'],
    ['Cheese', 1985, 'You take some cheese.'],
  ];
  for (const [label, itemId, line] of cases) {
    await take(f, 'LARDER', label);
    assert.deepEqual(f.spam, [line], label);
    assert.deepEqual(f.animations, [3659], label);
    assert.deepEqual(f.sounds.map(([id]) => id), [2581], label);
    assert.equal(f.p.getInventory().getAmount(itemId), 1, label);
  }
});

test('shelf takes play the recorded line, toolrack animation and sound (rsprox 268 ticks 5180-6745)', async (t) => {
  const f = actor(t);
  const cases = [
    ['Kettle', 7688, 'You take a kettle.', true],
    ['Teapot', 7726, 'You take a teapot.', true],
    ['Cup', 7735, 'You take a cup.', false],
    ['Beer glass', 1919, 'You take a beer glass.', true],
    ['Cake tin', 1887, 'You take a cake tin.', true],
    ['Bowl', 1923, 'You take a bowl.', true],
    ['Pie dish', 2313, 'You take a pie dish.', true],
    ['Pot', 1931, 'You take a pot.', true],
    ["Chef's hat", 1949, "You take a chef's hat.", true],
  ];
  for (const [label, itemId, line, sound] of cases) {
    await take(f, 'SHELVES', label);
    assert.deepEqual(f.spam, [line], label);
    assert.deepEqual(f.animations, [3697], label);
    assert.deepEqual(f.sounds.map(([id]) => id), sound ? [2581] : [], label);
    assert.equal(f.p.getInventory().getAmount(itemId), 1, label);
  }
});

test('a full pack refuses the take with no line, animation or sound', async (t) => {
  const junk = [...new Set(Object.values(core.ItemIdentifiers).filter((id) => Number.isInteger(id) && id > 0 && id !== 7738 && id !== 7688))];
  const fill = (f, held) => {
    for (const id of [held, ...junk.filter((id) => id !== held)].slice(0, 28)) f.p.getInventory().add(new core.Item(id, 1), false);
    assert.equal(f.p.getInventory().getFreeSlots(), 0);
  };

  const plain = actor(t);
  fill(plain, junk[0]);
  await take(plain, 'LARDER', 'Tea');
  assert.deepEqual(plain.messages, ["You don't have enough inventory space."]);
  assert.deepEqual(plain.spam, []);
  assert.deepEqual(plain.animations, []);
  assert.deepEqual(plain.sounds, []);

  const withTea = actor(t);
  fill(withTea, 7738);
  await take(withTea, 'LARDER', 'Tea');
  assert.deepEqual(withTea.messages, ["You don't have enough inventory space."]);
  assert.deepEqual(withTea.spam, []);
  assert.deepEqual(withTea.animations, []);
  assert.deepEqual(withTea.sounds, []);
  assert.equal(withTea.p.getInventory().getAmount(7738), 1);

  const withKettle = actor(t);
  fill(withKettle, 7688);
  await take(withKettle, 'SHELVES', 'Kettle');
  assert.deepEqual(withKettle.messages, ["You don't have enough inventory space."]);
  assert.deepEqual(withKettle.spam, []);
  assert.deepEqual(withKettle.animations, []);
  assert.deepEqual(withKettle.sounds, []);
  assert.equal(withKettle.p.getInventory().getAmount(7688), 1);
});
