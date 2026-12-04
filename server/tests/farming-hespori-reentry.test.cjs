// Real cache, players, private areas, NPCs, dialogue and death containers; network only is stubbed.
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, test } = require('node:test');
process.env.DISABLE_PLAYER_BOTS = '1';
require('../dist/Server').Server.installProductionPathResolver();
const { PluginManager: PM } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSession } = require('../dist/net/PlayerSession');
const { ClientConnection } = require('../dist/net/NetworkBuilder');
const { MultiChatboxPrompt } = require('../dist/game/model/menu/MultiChatboxPrompt');
const { PlayerDeathTask } = require('../dist/game/task/impl/PlayerDeath');
let core, Data, Patches, Hespori, patch, index = 1700;
before(async () => {
  await require('../dist/game/cache/CachePipeline').CachePipeline.initialize(path.resolve(__dirname, '..'));
  PM.loadFromDirectory(path.resolve(__dirname, '../plugins'));
  core = PM.getCoreApi();
  new (require('../dist/game/definition/loader/impl/NpcDefinitionLoader').NpcDefinitionLoader)().load();
  core.RegionManager.init(); core.RegionManager.loadMapFiles(1246, 10085);
  Data = require('../plugins/skills/farming/Data.Farming');
  Patches = require('../plugins/skills/farming/Patches.Farming');
  Hespori = require('../plugins/skills/farming/Hespori.Farming');
  PM.emitServerStartup({});
  patch = Data.CACHE.patches.find(p => p.type === 'HESPORI');
});
function fixture(t, stored = true) {
  const transport = { kind:'test', remoteAddress:'127.0.0.1', isOpen:()=>true,
    send:()=>true, close(){}, onData(){}, onError(){}, onClose(){} };
  const p = new Player(new PlayerSession(transport));
  p.setIndex(index++); p.setUsername('hespreentry' + index); p.setRegistered(true);
  p.setAttribute('bot-skip-persistence', true);
  p.setLocation(new core.Location(1246, 10085, 0));
  p.getSkillManager().setMaxLevels(core.Skill.FARMING,99,false).setCurrentLevels(core.Skill.FARMING,99,false);
  const state = Patches.stateFor(p, patch);
  Object.assign(state, { crop:'HESPORI', status:'grown', stage:3, nextAt:Number.MAX_SAFE_INTEGER });
  const farm = Patches.farmFor(p);
  farm.deathbank = stored ? [{ id:core.ItemIdentifiers.COINS, amount:1234, meta:{ source:'previous-death' } }] : [];
  farm.deathbankPaid = stored;
  const old = structuredClone(farm.deathbank);
  const connection = new ClientConnection(transport); connection.player = p;
  t.after(() => { PM.emitPlayerLogout({player:p, username:p.getUsername()}); core.TaskManager.cancelTasks(p); p.setRegistered(false); });
  return { p, state, farm, old, connection };
}

test("the Echo's Yes leaves Arno's retrieval; a harvest the old Echo saved moves into the patch at login", t => {
  const f = fixture(t);
  const xp = f.p.getSkillManager().getExperience(core.Skill.FARMING);
  const hooks = {};
  Hespori.attachEcho({
    persistAttribute() {}, onCustomEvent() {}, onServerShutdown() {},
    onPlayerLogin(handler) { hooks.login = handler; },
    emitCustomEvent(name, event) {
      if (name === 'echo-boss:claim') event.token = 'hespori-test';
    },
  });
  const start = { player:f.p, boss:'hespori', handled:false };
  Hespori.startEcho(start);
  assert.equal(start.handled,true);
  assert.deepEqual(f.farm.deathbank,f.old,"the Yes leaves Arno's retrieval alone");
  Hespori.hesporiLogout({player:f.p});
  // A harvest saved apart from the patch before this change waits while a crop grows there...
  f.p.setAttribute('farming:echo-hespori-loot',[{ itemId:core.ItemIdentifiers.COINS, amount:123 }]);
  Object.assign(Patches.stateFor(f.p, patch), { crop:'HESPORI', status:'growing', stage:1 });
  hooks.login({ player:f.p });
  assert.equal(Patches.stateFor(f.p, patch).status,'growing','a growing crop is never cleared for it');
  assert.equal(f.p.getAttribute('farming:echo-hespori-loot').length,1);
  // ...and is in the patch after a login once the patch is free.
  Patches.clearPatch(f.p, patch);
  hooks.login({ player:f.p });
  assert.deepEqual(f.p.getAttribute('farming:echo-hespori-loot'),[]);
  const state = Patches.stateFor(f.p, patch);
  assert.equal(state.status,'grown');
  assert.deepEqual(state.hesporiLoot,[{ itemId:core.ItemIdentifiers.COINS, amount:123 }]);
  f.p.getInventory().addItem(new core.Item(Data.itemId('Spade'),1));
  Hespori.harvestHespori(f.p, patch);
  for (let i = 0; i < 8; i++) Patches.tick();
  assert.equal(f.p.getInventory().getAmount(core.ItemIdentifiers.COINS),123);
  assert.equal(f.p.getSkillManager().getExperience(core.Skill.FARMING),xp,'Wiki: no Farming experience for an Echo harvest');
});
async function packet(f, value) {
  await f.connection.dispatch([value]); f.connection.processTurnPackets();
}
async function speech(f) {
  const current = f.p.getDialogueManager().getCurrent();
  assert.ok(current, 'canonical speech is open');
  const group = current.groupId ?? current.constructor.GROUP_ID;
  await packet(f, {type:'dialogue_continue',widgetId:(group << 16) | 5,childIndex:0});
}
async function warning(f) {
  Hespori.harvestHespori(f.p, patch); Patches.tick();
  await speech(f);
  const menu = MultiChatboxPrompt.getPending(f.p);
  assert.deepEqual(menu?.options, ["I'll come and collect them from you.", "No, I don't care if I lose that stuff."]);
}
async function choice(f, number) {
  await packet(f, {type:'dialogue_continue',widgetId:MultiChatboxPrompt.OPTIONS_WIDGET_ID,childIndex:number});
}
test('canonical collect choice exits the cave without consuming stored items', async t => {
  const f = fixture(t); await warning(f); await choice(f,1); await speech(f);
  assert.equal(f.p.getLocation().equals(new core.Location(1230,3730,0)),true);
  assert.deepEqual(f.farm.deathbank,f.old); assert.equal(f.state.hesporiFight,undefined);
});
test('canonical fight choice starts one private fight and preserves retrieval until death', async t => {
  const f = fixture(t); await warning(f); await choice(f,2); await speech(f);
  assert.equal(f.state.hesporiFight,true);
  const area = f.p.getArea(); assert.ok(area instanceof core.PrivateArea);
  assert.deepEqual(f.farm.deathbank,f.old); assert.equal(f.farm.deathbankPaid,true);
  await choice(f,2); assert.equal(f.p.getArea(),area);
  Hespori.hesporiLogout({player:f.p}); assert.deepEqual(f.farm.deathbank,f.old);
});
test('walking, teleporting, replacement UI, logout and death invalidate a pending choice', async t => {
  for (const transition of ['walk','teleport','bank','logout','dead']) {
    const f = fixture(t); await warning(f);
    if (transition === 'walk') await packet(f,{type:'move',x:1245,y:10085,run:false});
    if (transition === 'teleport') f.p.moveTo(new core.Location(1232,3728,0));
    if (transition === 'bank') f.p.getBank(0).open();
    if (transition === 'logout') PM.emitPlayerLogout({player:f.p,username:f.p.getUsername()});
    if (transition === 'dead') f.p.setHitpoints(0);
    await choice(f,2);
    if (f.p.getDialogueManager().getCurrent()) await speech(f);
    assert.notEqual(f.state.hesporiFight,true,transition);
    assert.deepEqual(f.farm.deathbank,f.old,transition);
  }
});
test('unsafe empty death destroys the old retrieval, while new drops replace it', async t => {
  for (const drops of [false,true]) {
    const f = fixture(t); await warning(f); await choice(f,2); await speech(f);
    if (drops) for (let i=0;i<5;i++) f.p.getInventory().add(new core.Item(core.ItemIdentifiers.RUNE_SCIMITAR,1));
    PlayerDeathTask.dropItems(f.p,null,f.p.getLocation());
    PM.emitPlayerDeath({player:f.p,killer:null,itemsLost:true,handled:false});
    assert.equal(f.farm.deathbankPaid,false);
    if (!drops) assert.deepEqual(f.farm.deathbank,[]);
    else { assert.ok(f.farm.deathbank.length); assert.ok(f.farm.deathbank.every(item=>item.id===core.ItemIdentifiers.RUNE_SCIMITAR)); }
  }
});
test('without a previous retrieval the existing immediate fight remains available', t => {
  const f = fixture(t,false); Hespori.harvestHespori(f.p,patch); Patches.tick();
  assert.equal(f.state.hesporiFight,true); assert.equal(MultiChatboxPrompt.getPending(f.p),null);
});
test('Hespori awards pending planting XP when the harvested patch is cleared', t => {
  const f = fixture(t, false), xp = [];
  t.mock.method(f.p.getSkillManager(), 'addExperiences', (skill, amount) => xp.push([skill, amount]));
  f.p.getInventory().add(new core.Item(Data.itemId('Spade')), false);
  f.state.hesporiLoot = [{ itemId: core.ItemIdentifiers.COINS, amount: 1 }];
  f.state.plantExperiencePending = true;
  Hespori.harvestHespori(f.p, patch);
  for (let tick = 0; tick < 5; tick++) Patches.tick();
  assert.deepEqual(xp.map(([, amount]) => amount), [Data.CROPS.get('HESPORI').harvest, Data.CROPS.get('HESPORI').plant]);
  assert.equal(Patches.stateFor(f.p, patch).crop, undefined);
});
test('teleport or logout before the delayed harvest cannot open a remote warning or start a fight', async t => {
  for (const transition of ['teleport','logout']) {
    const f = fixture(t); Hespori.harvestHespori(f.p,patch);
    if (transition === 'teleport') {
      f.p.moveTo(new core.Location(3200,3200,0)); f.p.setNeedsPlacement(false);
    } else PM.emitPlayerLogout({player:f.p,username:f.p.getUsername()});
    Patches.tick(); await choice(f,2);
    assert.equal(MultiChatboxPrompt.getPending(f.p),null);
    assert.equal(f.p.getDialogueManager().getCurrent(),undefined);
    assert.notEqual(f.state.hesporiFight,true);
    assert.deepEqual(f.farm.deathbank,f.old);
    if (transition === 'teleport') assert.equal(f.p.getLocation().getX(),3200);
  }
});
