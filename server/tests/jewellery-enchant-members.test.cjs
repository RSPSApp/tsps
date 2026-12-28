// Proposed native members-world control; loads a private members-world configuration before the real plugin loader.
process.env.DISABLE_PLAYER_BOTS = '1';
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, after, test, mock } = require('node:test');
const fs = require('node:fs'), os = require('node:os');
const temp = fs.mkdtempSync(path.join(os.tmpdir(),'enchant-world-'));
process.env.PLAYER_SAVE_DATABASE_PATH = path.join(temp,'players.sqlite');
process.env.PLAYER_SAVE_IMPORT_LEGACY_JSON = '0';
const worldFile = path.join(temp,'data/definitions/world.json');
fs.mkdirSync(path.dirname(worldFile),{recursive:true});
fs.writeFileSync(worldFile,JSON.stringify({...require('../data/definitions/world.json'),membersWorld:true}));
const previousCwd = process.cwd();
let world;
try { process.chdir(temp); world=require('../dist/game/definition/WorldDefinition'); }
finally { process.chdir(previousCwd); }
require('../dist/Server').Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager: PM } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSession } = require('../dist/net/PlayerSession');
const { ClientConnection } = require('../dist/net/NetworkBuilder');
let core, savedPersistence, next = 9400;
before(async () => {
  assert.equal(world.isMembersWorld(),true,'private configured world before plugin load');
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  core = PM.getCoreApi();
  // The plugin loader reads the world file again: give it the private one, without this checkout's gitignored world.local.json.
  const read = fs.readFileSync, exists = fs.existsSync;
  const worldPath = path.resolve('data/definitions/world.json');
  const localPath = path.resolve('data/definitions/world.local.json');
  const worldRead = mock.method(fs, 'readFileSync', (file, ...args) => read(file === worldPath ? worldFile : file, ...args));
  const localExists = mock.method(fs, 'existsSync', file => file !== localPath && exists(file));
  try {
    assert.deepEqual(world.readWorldConfig(),JSON.parse(read(worldFile,'utf8')),'effective loader configuration matches private world');
    PM.loadFromDirectory(path.resolve(__dirname, '../plugins'));
  } finally {
    worldRead.mock.restore(); localExists.mock.restore();
    savedPersistence = core.GameConstants.PLAYER_PERSISTENCE;
  }
  assert.ok(PM.loadedPlugins.includes('EnchantJewellery'),'EnchantJewellery registered');
  core.GameConstants.PLAYER_PERSISTENCE = { requestSave() {}, flush: () => Promise.resolve() };
  core.RegionManager.init(); core.RegionManager.loadMapFiles(3222, 3218);
  PM.emitServerStartup({});
});
after(async () => {
  try {
    if(core && savedPersistence) core.GameConstants.PLAYER_PERSISTENCE = savedPersistence;
    PM.emitServerShutdown({}); await savedPersistence?.flush();
  } finally {
    try { const writer=savedPersistence?.writer; if(writer){savedPersistence.writer=null;await writer.terminate();} }
    finally { try { savedPersistence?.database?.close(); } finally { fs.rmSync(temp,{recursive:true,force:true}); } }
  }
});
function actor(t) {
  const channel = { kind:'test', remoteAddress:'127.0.0.1', isOpen:()=>true, send:()=>true,
    close(){}, onData(){}, onError(){}, onClose(){} };
  const p = new Player(new PlayerSession(channel));
  t.after(() => { PM.emitPlayerLogout({player:p,username:p.getUsername()});
    core.World.unregisterPlayerPosition(p); p.setRegistered(false);
    core.TaskManager.cancelTasks(p.getIndex()); core.TaskManager.cancelTasks(p); });
  p.setIndex(next++); p.setUsername('enchant'+p.getIndex());
  p.setLocation(new core.Location(3222,3218,0)); p.setRegistered(true); p.needsPlacement = false;
  const c = new ClientConnection(channel); c.player = p;
  return {p,c,inv:p.getInventory()};
}
function turn(f) {
  f.p.resetUpdating(); core.World.processCycle=(core.World.processCycle+1)&0x7fffffff;
  core.TaskManager.process(); f.c.processTurnPackets();
  const m=f.p.getMovementQueue(); m.beginCycle(); m.processEntityPursuit();
  if(m.hasPendingWork()) m.process(); core.TaskManager.processWalkTo(f.p.getIndex());
}
async function cast(f) {
  const w=core.CacheDefinitions.getSpellByName('Lvl-1 Enchant'); assert.ok(w);
  const id=core.ItemIdentifiers.SAPPHIRE_RING, slot=f.inv.getSlotForItemId(id);
  await f.c.dispatch([{type:'widget_target',sourceWidgetId:w.widgetId,sourceItemId:w.itemId,
    sourceSlot:-1,targetWidgetId:149<<16,targetSlot:slot,targetItemId:id}]);
  f.c.processTurnPackets();
}
test('members world accepts sapphire ring',async t=>{
  const f=actor(t),ids=core.ItemIdentifiers,s=f.p.getSkillManager();
  assert.equal(core.WorldDefinition.isMembersWorld(),true);
  s.setExperience(core.Skill.MAGIC,core.SkillManager.getExperienceForLevel(7));
  s.setMaxLevel(core.Skill.MAGIC,7);s.setCurrentLevel(core.Skill.MAGIC,7,false);
  f.inv.add(new core.Item(ids.SAPPHIRE_RING),false);
  f.inv.add(new core.Item(ids.COSMIC_RUNE,1),false);f.inv.add(new core.Item(ids.WATER_RUNE,1),false);
  const w=core.CacheDefinitions.getSpellByName('Lvl-1 Enchant');assert.ok(w);
  const slot=f.inv.getSlotForItemId(ids.SAPPHIRE_RING);assert.ok(slot>=0);
  const gains=[],add=s.addExperiences.bind(s);
  t.mock.method(s,'addExperiences',(skill,xp)=>{if(skill===core.Skill.MAGIC)gains.push(xp);return add(skill,xp)});
  await f.c.dispatch([{type:'widget_target',sourceWidgetId:w.widgetId,sourceItemId:w.itemId,sourceSlot:-1,
    targetWidgetId:149<<16,targetSlot:slot,targetItemId:ids.SAPPHIRE_RING}]);f.c.processTurnPackets();
  for(let i=0;i<8;i++)turn(f);
  assert.equal(f.inv.getAmount(ids.RING_OF_RECOIL),1);assert.equal(f.inv.getAmount(ids.SAPPHIRE_RING),0);
  assert.equal(f.inv.getAmount(ids.COSMIC_RUNE),0);assert.equal(f.inv.getAmount(ids.WATER_RUNE),0);
  assert.deepEqual(gains,[17.5]);
});
test('members world refuses ruby necklace until the museum teaches the enchantment',async t=>{
  const f=actor(t),ids=core.ItemIdentifiers,s=f.p.getSkillManager();
  assert.equal(core.WorldDefinition.isMembersWorld(),true);
  assert.ok(PM.loadedPlugins.includes('Museum'),'Museum registered');
  const digSite=require('../plugins/quests/QuestRuntime').getRegisteredQuests().find(quest=>quest.key==='the_dig_site');
  assert.ok(digSite,'Dig Site quest registered');digSite.setStage(f.p,9);
  s.setExperience(core.Skill.MAGIC,core.SkillManager.getExperienceForLevel(49));
  s.setMaxLevel(core.Skill.MAGIC,49);s.setCurrentLevel(core.Skill.MAGIC,49,false);
  f.inv.add(new core.Item(ids.RUBY_NECKLACE),false);
  f.inv.add(new core.Item(ids.COSMIC_RUNE,2),false);f.inv.add(new core.Item(ids.FIRE_RUNE,10),false);
  const messages=[],send=f.p.sendMessage.bind(f.p);
  t.mock.method(f.p,'sendMessage',message=>{messages.push(message);return send(message)});
  const gains=[],add=s.addExperiences.bind(s);
  t.mock.method(s,'addExperiences',(skill,xp)=>{if(skill===core.Skill.MAGIC)gains.push(xp);return add(skill,xp)});
  const animations=[],graphics=[],scripts=[],sounds=[];
  const animate=f.p.performAnimation.bind(f.p);
  t.mock.method(f.p,'performAnimation',animation=>{animations.push(animation.getId());return animate(animation)});
  const graphic=f.p.performGraphic.bind(f.p);
  t.mock.method(f.p,'performGraphic',gfx=>{graphics.push(gfx.getId());return graphic(gfx)});
  const sender=f.p.getPacketSender();
  const script=sender.sendClientScript.bind(sender);
  t.mock.method(sender,'sendClientScript',(id,...args)=>{scripts.push([id,...args]);return script(id,...args)});
  const sound=sender.sendSound.bind(sender);
  t.mock.method(sender,'sendSound',(id,...args)=>{sounds.push(id);return sound(id,...args)});
  const click=async(spell='Lvl-3 Enchant',itemId=ids.RUBY_NECKLACE)=>{
    const w=core.CacheDefinitions.getSpellByName(spell);assert.ok(w);
    const slot=f.inv.getSlotForItemId(itemId);assert.ok(slot>=0);
    await f.c.dispatch([{type:'widget_target',sourceWidgetId:w.widgetId,sourceItemId:w.itemId,sourceSlot:-1,
      targetWidgetId:149<<16,targetSlot:slot,targetItemId:itemId}]);f.c.processTurnPackets();
  };
  messages.length=0;await click();
  assert.deepEqual(messages,['You have not yet discovered the secret to enchanting ruby necklaces.']);
  assert.deepEqual(animations,[]);assert.deepEqual(graphics,[]);assert.deepEqual(scripts,[]);assert.deepEqual(sounds,[]);
  for(let i=0;i<8;i++)turn(f);
  assert.equal(f.inv.getAmount(ids.RUBY_NECKLACE),1,'the refused necklace stays');
  assert.equal(f.inv.getAmount(ids.DIGSITE_PENDANT_5_),0);
  assert.equal(f.inv.getAmount(ids.COSMIC_RUNE),2);assert.equal(f.inv.getAmount(ids.FIRE_RUNE),10);
  assert.deepEqual(gains,[]);
  messages.length=0;await click('Lvl-1 Enchant');
  assert.deepEqual(messages,['This spell cannot be cast on that item.'],'other enchant spells keep the generic refusal');
  assert.equal(f.inv.getAmount(ids.RUBY_NECKLACE),1);assert.equal(f.inv.getAmount(ids.COSMIC_RUNE),2);
  f.inv.add(new core.Item(ids.RUBY_AMULET),false);
  messages.length=0;await click('Lvl-3 Enchant',ids.RUBY_AMULET);
  assert.deepEqual(messages,[]);
  for(let i=0;i<8;i++)turn(f);
  assert.equal(f.inv.getAmount(ids.AMULET_OF_STRENGTH),1,'other Lvl-3 recipes are unaffected');
  assert.equal(f.inv.getAmount(ids.RUBY_AMULET),0);assert.equal(f.inv.getAmount(ids.RUBY_NECKLACE),1);
  assert.equal(f.inv.getAmount(ids.COSMIC_RUNE),1);assert.equal(f.inv.getAmount(ids.FIRE_RUNE),5);
  assert.deepEqual(gains,[59]);
  f.inv.add(new core.Item(ids.CLEAN_NECKLACE),false);
  const npc=core.NPC.create(1903,new core.Location(3223,3218,0));
  core.World.getNpcs().add(npc);
  t.after(()=>core.World.getNpcs().remove(npc));
  const cleanSlot=f.inv.getSlotForItemId(ids.CLEAN_NECKLACE);assert.ok(cleanSlot>=0);
  await f.c.dispatch([{type:'item_on_npc',targetIndex:npc.getIndex(),itemId:ids.CLEAN_NECKLACE,
    slot:cleanSlot,widgetId:149<<16}]);f.c.processTurnPackets();
  assert.equal(f.p.getDialogueManager().isActive(),true,'the clean necklace starts the archaeologist assessment');
  const continueChild={217:5,231:5,193:0,229:2};
  for(let step=0;step<20 && f.p.getDialogueManager().isActive();step++){
    const group=f.p.getPacketSender().getChatboxGroupId();
    assert.ok(group in continueChild,`the assessment shows a continue box, not group ${group}`);
    await f.c.dispatch([{type:'dialogue_continue',widgetId:(group<<16)|continueChild[group],childIndex:-1}]);
    f.c.processTurnPackets();
  }
  assert.equal(f.p.getDialogueManager().isActive(),false);
  assert.equal(f.inv.getAmount(ids.CLEAN_NECKLACE),0,'the hand-in consumes the clean necklace');
  messages.length=0;await click();
  assert.deepEqual(messages,[]);
  for(let i=0;i<8;i++)turn(f);
  assert.equal(f.inv.getAmount(ids.DIGSITE_PENDANT_5_),1);assert.equal(f.inv.getAmount(ids.RUBY_NECKLACE),0);
  assert.equal(f.inv.getAmount(ids.COSMIC_RUNE),0);assert.equal(f.inv.getAmount(ids.FIRE_RUNE),0);
  assert.deepEqual(gains,[59,59]);
});
test('a saved museum lesson unlocks ruby necklace enchanting after reload',async t=>{
  const ids=core.ItemIdentifiers,digSite=require('../plugins/quests/QuestRuntime').getRegisteredQuests().find(quest=>quest.key==='the_dig_site');
  const oldSave=actor(t),reloaded=actor(t);
  for(const f of [oldSave,reloaded]){
    digSite.setStage(f.p,9);
    const s=f.p.getSkillManager();
    s.setExperience(core.Skill.MAGIC,core.SkillManager.getExperienceForLevel(49));
    s.setMaxLevel(core.Skill.MAGIC,49);s.setCurrentLevel(core.Skill.MAGIC,49,false);
    f.inv.add(new core.Item(ids.RUBY_NECKLACE),false);
    f.inv.add(new core.Item(ids.COSMIC_RUNE,1),false);f.inv.add(new core.Item(ids.FIRE_RUNE,5),false);
  }
  reloaded.p.setAttribute('museum:state',{dig:{shown:[ids.CLEAN_NECKLACE]}});
  const messages=[],send=oldSave.p.sendMessage.bind(oldSave.p);
  t.mock.method(oldSave.p,'sendMessage',message=>{messages.push(message);return send(message)});
  const click=async f=>{
    const w=core.CacheDefinitions.getSpellByName('Lvl-3 Enchant');assert.ok(w);
    const slot=f.inv.getSlotForItemId(ids.RUBY_NECKLACE);assert.ok(slot>=0);
    await f.c.dispatch([{type:'widget_target',sourceWidgetId:w.widgetId,sourceItemId:w.itemId,sourceSlot:-1,
      targetWidgetId:149<<16,targetSlot:slot,targetItemId:ids.RUBY_NECKLACE}]);f.c.processTurnPackets();
  };
  await click(oldSave);
  assert.deepEqual(messages,['You have not yet discovered the secret to enchanting ruby necklaces.'],
    'an old save without museum:state keeps the refusal');
  assert.equal(oldSave.inv.getAmount(ids.RUBY_NECKLACE),1);
  await click(reloaded);
  for(let i=0;i<8;i++)turn(reloaded);
  assert.equal(reloaded.inv.getAmount(ids.DIGSITE_PENDANT_5_),1,'the saved lesson unlocks it after reload');
  assert.equal(reloaded.inv.getAmount(ids.RUBY_NECKLACE),0);
  assert.equal(reloaded.inv.getAmount(ids.COSMIC_RUNE),0);assert.equal(reloaded.inv.getAmount(ids.FIRE_RUNE),0);
});
test('the undiscovered ruby necklace refusal precedes Magic level and rune checks',async t=>{
  const f=actor(t),ids=core.ItemIdentifiers,s=f.p.getSkillManager();
  s.setExperience(core.Skill.MAGIC,0);s.setMaxLevel(core.Skill.MAGIC,1);s.setCurrentLevel(core.Skill.MAGIC,1,false);
  f.inv.add(new core.Item(ids.RUBY_NECKLACE),false);
  const messages=[],send=f.p.sendMessage.bind(f.p);
  t.mock.method(f.p,'sendMessage',message=>{messages.push(message);return send(message)});
  const w=core.CacheDefinitions.getSpellByName('Lvl-3 Enchant');assert.ok(w);
  const slot=f.inv.getSlotForItemId(ids.RUBY_NECKLACE);assert.ok(slot>=0);
  await f.c.dispatch([{type:'widget_target',sourceWidgetId:w.widgetId,sourceItemId:w.itemId,sourceSlot:-1,
    targetWidgetId:149<<16,targetSlot:slot,targetItemId:ids.RUBY_NECKLACE}]);f.c.processTurnPackets();
  assert.deepEqual(messages,['You have not yet discovered the secret to enchanting ruby necklaces.']);
  assert.equal(f.inv.getAmount(ids.RUBY_NECKLACE),1);
});
