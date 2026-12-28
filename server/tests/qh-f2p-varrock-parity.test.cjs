// Run after yarn build: node --test tests/qh-f2p-varrock-parity.test.cjs
const assert = require('node:assert/strict');
const { before, test } = require('node:test');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
const { PluginManager } = require('../dist/plugins/PluginManager');
const runtime = require('../plugins/quests/QuestRuntime');
const core = PluginManager.getCoreApi();
const { ItemIdentifiers: I, ObjectIdentifiers: O } = core;

before(async () => {
  await require('../dist/game/cache/CachePipeline').CachePipeline.initialize(require('node:path').resolve(__dirname, '..'));
});

function setup(module) {
  const itemOnObject = [], custom = new Map(), tasks = [];
  const api = new Proxy({
    core: { ...core, TaskManager: { submit: (task) => tasks.push(task), cancelTasks() {} } },
    persistAttribute() {},
    getItemOnGroundManager: () => ({ registerLocation() {}, getGroundItem: () => null }),
    onCustomEvent(name, fn) { const list = custom.get(name) ?? []; list.push(fn); custom.set(name, list); },
    emitCustomEvent(name, event) { for (const fn of custom.get(name) ?? []) fn(event); },
    onItemOnObject(fn) { itemOnObject.push(fn); },
    spawnNpc: () => null,
    removeNpc() {},
  }, { get: (target, key) => target[key] ?? (() => {}) });
  require('../plugins/quests/quests/' + module + '.Quest')(api);
  const quest = runtime.getRegisteredQuests().findLast((entry) => entry.key === questKey(module));

  const attributes = new Map(), items = new Map(), varbits = new Map(), messages = [];
  const inventory = {
    get(slot) { return { getId: () => [...items.keys()][slot] }; },
    deleteAtSlot(slot, amount) { this.deleteNumber(this.get(slot).getId(), amount); },
    getAmount: (id) => items.get(id) ?? 0,
    adds(id, amount) { items.set(id, (items.get(id) ?? 0) + amount); },
    deleteNumber(id, amount) { assert.ok((items.get(id) ?? 0) >= amount, 'cannot consume missing ' + id); items.set(id, items.get(id) - amount); },
    isFull: () => false,
  };
  const sender = new Proxy({ sendVarbit: (id, value) => { varbits.set(id, value); return sender; } },
    { get: (target, key) => target[key] ?? (() => sender) });
  const player = {
    attributes, items, varbits, messages,
    getAttribute: (key) => attributes.get(key),
    setAttribute: (key, value) => attributes.set(key, value),
    getInventory: () => inventory, performAnimation() {},
    getBanks: () => [],
    getEquipment: () => ({ get: () => null, getItems: () => [] }),
    getLocation: () => new core.Location(3200, 3400, 0),
    getPacketSender: () => sender,
    getDialogueManager: () => ({ startDialogues() {}, reset() {}, getCurrent: () => null, isActive: () => false }),
    getSkillManager: () => ({ getCurrentLevel: () => 99, getCombatLevel: () => 99, addExperiences() {} }),
    sendMessage: (message) => messages.push(message),
    isPlayer: () => true, isNpc: () => false, isRegistered: () => true,
    getUsername: () => 'QH parity', getDisplayName: () => 'QH parity',
  };
  return { api, quest, player, items, attributes, varbits, messages, itemOnObject };
}

function questKey(module) {
  return { DemonSlayer: 'demon_slayer', GoblinDiplomacy: 'goblin_diplomacy', KnightsSword: 'the_knights_sword' }[module];
}

/** Mirrors the core item-on-object event; the core validates the slot item before dispatch. */
function itemOnObjectEvent(h, water, objectId) {
  return { player: h.player, object: {}, objectId, item: { getId: () => water }, itemId: water,
    itemSlot: 0, interfaceType: 0, location: { x: 3225, y: 3496, z: 0 }, handled: false };
}

test('Demon Slayer flushes the real drains with the single-volume water containers the Wiki allows', () => {
  const containers = [
    [I.BUCKET_OF_WATER, I.BUCKET],
    [I.JUG_OF_WATER, I.JUG],
    [I.BOWL_OF_WATER, I.BOWL],
    [I.VIAL_OF_WATER, I.VIAL],
  ];
  const drains = [O.DRAIN_6, O.DRAIN_7, 2843];
  for (let index = 0; index < containers.length; index++) {
    const [water, empty] = containers[index];
    const h = setup('DemonSlayer');
    h.quest.setStage(h.player, 2);
    h.items.set(water, 1);
    const event = itemOnObjectEvent(h, water, drains[index % drains.length]);
    h.itemOnObject[0](event);
    assert.equal(event.handled, true, 'handled for ' + water);
    assert.equal(h.items.get(water) ?? 0, 0, 'water ' + water + ' consumed');
    assert.equal(h.items.get(empty), 1, 'empty container returned for ' + water);
    assert.equal(h.attributes.get('demon_slayer.drain'), 2, 'drain flushed for ' + water);
    assert.equal(h.varbits.get(2568), 1, 'drain varbit for ' + water);
    assert.equal(h.quest.getStage(h.player), 2);
  }
});

test('Demon Slayer ignores foreign objects, foreign items, noted water and missing inventory', () => {
  const cases = [
    ['foreign object', I.BUCKET_OF_WATER, O.SINK],
    ['foreign item', I.BONES, O.DRAIN_6],
    ['noted water', I.BUCKET_OF_WATER_2, O.DRAIN_6],
    ['missing inventory', I.BUCKET_OF_WATER, O.DRAIN_6],
  ];
  for (const [name, itemId, objectId] of cases) {
    const h = setup('DemonSlayer');
    h.quest.setStage(h.player, 2);
    if (name !== 'missing inventory') h.items.set(itemId, 1);
    const event = itemOnObjectEvent(h, itemId, objectId);
    h.itemOnObject[0](event);
    assert.ok(!event.handled, name + ' is not handled');
    assert.equal(h.items.get(itemId) ?? 0, name === 'missing inventory' ? 0 : 1, name + ' is not consumed');
    assert.equal(h.attributes.get('demon_slayer.drain'), undefined, name + ' does not flush');
    assert.equal(h.varbits.get(2568), undefined, name + ' sends no varbit');
  }
});

test('Demon Slayer refuses water after Silverlight without consuming the container', () => {
  const h = setup('DemonSlayer');
  h.quest.setStage(h.player, 29);
  h.items.set(I.BUCKET_OF_WATER, 1);
  const event = itemOnObjectEvent(h, I.BUCKET_OF_WATER, O.DRAIN_6);
  h.itemOnObject[0](event);
  assert.equal(event.handled, true);
  assert.equal(h.items.get(I.BUCKET_OF_WATER), 1);
  assert.equal(h.items.get(I.BUCKET) ?? 0, 0);
  assert.match(h.messages.at(-1), /no reason/);
});

// Real DialogueManager + plugin tasks/scene controls for the Delrith encounter.
function sceneSetup() {
  const { DialogueManager } = require('../dist/game/model/dialogues/DialogueManager');
  const hooks = new Map(), custom = new Map(), tasks = [], areas = [], spawned = [], removed = [], prompts = [];
  const api = new Proxy({
    core: {
      ...core,
      TaskManager: {
        submit: (task) => { task.setRunning(true); tasks.push(task); },
        cancelTasks: (key) => tasks.filter((task) => task.key === key).forEach((task) => task.stop()),
      },
    },
    persistAttribute() {},
    registerArea: (area) => areas.push(area),
    getItemOnGroundManager: () => ({ registerLocation() {}, getGroundItem: () => null }),
    onCustomEvent(name, fn) { const list = custom.get(name) ?? []; list.push(fn); custom.set(name, list); },
    emitCustomEvent(name, event) { for (const fn of custom.get(name) ?? []) fn(event); },
    onNpcBeforeDeath(fn) { const list = hooks.get('onNpcBeforeDeath') ?? []; list.push(fn); hooks.set('onNpcBeforeDeath', list); },
    spawnNpc(def) {
      let area = null, location = new core.Location(def.x, def.y, def.z), hp = 7, transform = -1;
      const npc = {
        def, getId: () => def.id, getIndex: () => 1, getLocation: () => location,
        moveTo: (value) => { location = value; }, getArea: () => area, setArea: (value) => { area = value; },
        getMovementQueue: () => ({ addSteps: (value) => { location = value; } }), getCombat: () => ({ reset() {}, attack() {} }),
        forceChat() {}, setPositionToFace() {}, getMovementCoordinator: () => ({ setRadius() {} }),
        getHitpoints: () => hp, setHitpoints: (value) => { hp = value; }, getDefinition: () => core.NpcDefinition.forId(def.id),
        setNpcTransformationId: (value) => { transform = value; }, getNpcTransformationId: () => transform,
        getOwner: () => def.owner, isPlayer: () => false, isNpc: () => true, isRegistered: () => true,
        performAnimation() {}, getAsNpc: () => npc,
      };
      spawned.push(npc);
      return npc;
    },
    removeNpc: (npc) => { removed.push(npc); npc.__removed = true; },
    sendMultiChatboxPrompt: (player, title, ...options) => prompts.push({ player, title, options }),
  }, { get(target, prop) {
    if (prop in target) return target[prop];
    return (...args) => {
      const fn = args.findLast((arg) => typeof arg === 'function');
      if (fn) { const list = hooks.get(prop) ?? []; list.push(fn); hooks.set(prop, list); }
    };
  } });
  require('../plugins/quests/quests/DemonSlayer.Quest')(api);
  const quest = runtime.getRegisteredQuests().findLast((entry) => entry.key === 'demon_slayer');
  const attributes = new Map(), items = new Map(), varbits = new Map(), messages = [], equipment = [];
  const movement = { block: false, reset() { return this; }, setBlockMovement(value) { this.block = value; return this; } };
  const sender = new Proxy({
    sendVarbit(id, value) { varbits.set(id, value); return sender; },
    getVarbit(id) { return varbits.get(id) ?? 0; },
  }, { get: (target, key) => target[key] ?? (() => sender) });
  let area = null, location = new core.Location(3223, 3377, 0);
  const player = {
    attributes, items, varbits, messages, equipment, movement,
    getAttribute: (key) => attributes.get(key), setAttribute: (key, value) => attributes.set(key, value),
    getInventory: () => ({ getAmount: (id) => items.get(id) ?? 0, isFull: () => false,
      adds: (id, amount) => items.set(id, (items.get(id) ?? 0) + amount),
      deleteNumber: (id, amount) => items.set(id, Math.max(0, (items.get(id) ?? 0) - amount)), refreshItems() {} }),
    getBanks: () => [], getEquipment: () => ({ getItems: () => equipment, get: () => null, refreshItems() {} }),
    getSpellbook: () => ({ getInterfaceId: () => 218 }), getWeapon: () => ({ getCategory: () => 0 }),
    getLocation: () => location, moveTo: (value) => { location = value; },
    getArea: () => area, setArea: (value) => { area = value; }, getPrivateArea: () => area instanceof core.PrivateArea ? area : null,
    getPacketSender: () => sender, getUsername: () => 'Scene tester', getDisplayName: () => 'Scene tester', getIndex: () => 1,
    getSkillManager: () => ({ getCurrentLevel: () => 99, getCombatLevel: () => 99, addExperiences() {} }),
    getMovementQueue: () => movement, setUntargetable() {}, getCombat: () => ({ reset() {} }),
    getForceMovement: () => null, setForceMovement() {}, isRunningReturn: () => false, setRunning() {},
    performAnimation() {}, performGraphic() {}, setNpcTransformationId() {}, getNpcTransformationId: () => -1,
    isPlayer: () => true, isNpc: () => false, getAsPlayer: () => player, isRegistered: () => true,
    sendMessage: (message) => messages.push(message), getFrameUpdater: () => ({ clear() {} }),
  };
  const manager = new DialogueManager(player);
  player.getDialogueManager = () => manager;
  const tick = (count) => { while (count-- > 0) [...tasks].forEach((task) => task.tick()); };
  return { api, quest, player, movement, varbits, spawned, removed, prompts, areas, manager, tick,
    call: (name, payload) => { for (const fn of hooks.get(name) ?? []) fn(payload); } };
}

test('Demon Slayer keeps the summon scene locked, then hands off unlocked at story end', () => {
  const h = sceneSetup();
  h.quest.setStage(h.player, 29);
  h.varbits.set(2569, 0);
  h.areas[0].process(h.player);
  assert.equal(h.movement.block, true, 'the summoning cutscene stays locked');
  assert.match(h.manager.getCurrent()?.getText() ?? '', /^Arise, O mighty Delrith/);
  h.manager.advance();
  h.manager.advance();
  h.tick(13);
  assert.ok(h.spawned.some((npc) => npc.getId() === core.NpcIdentifiers.DELRITH));
  h.tick(1);
  for (let step = 0; step < 8 && h.manager.getCurrent(); step++) h.manager.advance();
  assert.equal(h.varbits.get(2569), 1, 'the story-end marker is sent');
  assert.equal(h.movement.block, false, 'story end hands control to the fight');
    const delrith = h.spawned.find((npc) => npc.getId() === core.NpcIdentifiers.DELRITH);
  h.player.equipment.push({ getId: () => core.ItemIdentifiers.SILVERLIGHT });
  assert.equal(h.areas[0].canAttack(h.player, delrith), null, 'the real-area attack gate accepts Silverlight after the story');
});

// Real KnightsSword registration + real NpcDialogues/DialogueManager for stage-3 recovery.
function knightsSetup() {
  const { DialogueManager } = require('../dist/game/model/dialogues/DialogueManager');
  const custom = new Map(), named = new Map(), prompts = [];
  const api = new Proxy({
    core: { ...core },
    persistAttribute() {},
    onCustomEvent(name, fn) { const list = custom.get(name) ?? []; list.push(fn); custom.set(name, list); },
    emitCustomEvent(name, event) { for (const fn of custom.get(name) ?? []) fn(event); },
    onNpcInteraction(name, actions) { named.set(name, actions); },
    onNpcDialogueVariant() {},
    onNpcDialogueCondition() {},
    onInterfaceActionButton() {},
    onPlayerLogin() {},
    sendMultiChatboxPrompt(player, title, ...args) { prompts.push({ player, title, args }); return true; },
  }, { get: (target, key) => target[key] ?? (() => {}) });
  require('../plugins/quests/quests/KnightsSword.Quest')(api);
  const quest = runtime.getRegisteredQuests().findLast((entry) => entry.key === 'the_knights_sword');
  const attrs = new Map(), items = new Map(), varbits = new Map();
  const inventory = { getAmount: (id) => items.get(id) ?? 0, isFull: () => false,
    adds: (id, amount) => items.set(id, (items.get(id) ?? 0) + amount),
    deleteNumber: (id, amount) => items.set(id, Math.max(0, (items.get(id) ?? 0) - amount)) };
  const sender = new Proxy({ sendVarbit: (id, value) => { varbits.set(id, value); return sender; },
    getVarbit: (id) => varbits.get(id) ?? 0 }, { get: (target, key) => target[key] ?? (() => sender) });
  let location = new core.Location(3001, 3144, 0);
  const player = { attrs, items, varbits,
    getAttribute: (key) => attrs.get(key), setAttribute: (key, value) => attrs.set(key, value),
    getInventory: () => inventory, performAnimation() {}, getEquipment: () => ({ get: () => null }), getBanks: () => [],
    getPacketSender: () => sender, getLocation: () => location, moveTo: (value) => { location = value; },
    getSkillManager: () => ({ getCurrentLevel: () => 99, getCombatLevel: () => 99, addExperiences() {} }),
    getUsername: () => 'Knight recovery', getDisplayName: () => 'Knight recovery', getAppearance: () => ({ isMale: () => true }), isRegistered: () => true,
    getFrameUpdater: () => ({ clear() {} }), performAnimation() {}, performGraphic() {},
  };
  const manager = new DialogueManager(player);
  player.getDialogueManager = () => manager;
  return { quest, player, attrs, items, named, prompts, manager };
}

test('KnightsSword stage-3 interrupted pie recovery replays the captured sword request without a second pie', () => {
  const h = knightsSetup();
  h.attrs.set('quest.the_knights_sword.stage', 3);
  const thurgo = core.NpcIdentifiers.THURGO;
  const handler = h.named.get('Thurgo')?.['Talk-to'];
  assert.ok(handler, 'production Thurgo Talk-to handler registered');
  const event = { player: h.player, npcId: thurgo, definition: core.NpcDefinition.forId(thurgo) };
  assert.equal(handler(event), true);
  let prompt;
  for (let step = 0; step < 20 && !prompt; step++) {
    prompt = h.prompts.find((entry) => entry.args.includes('Can you make a special sword for me?'));
    if (!prompt) h.manager.advance();
  }
  assert.ok(prompt, 'captured WITH_PIE sword-request option is reachable');
  const index = prompt.args.indexOf('Can you make a special sword for me?');
  prompt.args[index + 1]();
  for (let step = 0; step < 20 && h.quest.getStage(h.player) < 4; step++) h.manager.advance();
  assert.equal(h.quest.getStage(h.player), 4);
  assert.equal(h.items.get(core.ItemIdentifiers.REDBERRY_PIE) ?? 0, 0, 'no second pie was consumed');
});

// Aris's November 2026 reward: real NPC input, canonical transcript, real lamp/UI and save model.
const ARIS_LAMP = 34749;
const ARIS_LAMPS_USED = 'demon-slayer:lamps-used';
let arisNativeReady = false, arisSerial = 0;
function arisFixture(t, { complete = true, withheld = false } = {}) {
  if (!arisNativeReady) {
    const api = PluginManager.createApi('ArisLampNative');
    require('../plugins/npcs/NpcDialogues.plugin').register(api);
    require('../plugins/items/QuestRewardLamps.plugin').register(api);
    require('../plugins/interface/XpReward.plugin').register(api);
    require('../plugins/interface/DestroyItem.plugin').register(api);
    require('../plugins/quests/quests/DemonSlayer.Quest')(api);
    core.RegionManager.init(); core.RegionManager.loadMapFiles(3203, 3424);
    PluginManager.emitServerStartup({}); arisNativeReady = true;
  }
  const { Player } = require('../dist/game/entity/impl/player/Player');
  const { PlayerSession } = require('../dist/net/PlayerSession');
  const { ClientConnection } = require('../dist/net/NetworkBuilder');
  const packets = [];
  const channel = {kind:'test',remoteAddress:'127.0.0.1',isOpen:()=>true,
    send:packet=>{packets.push(packet);return true;},close(){},onData(){},onError(){},onClose(){}};
  const p = new Player(new PlayerSession(channel));
  p.setUsername('arislamp' + (++arisSerial)); p.setLongUsername(core.Misc.stringToLongBigInt(p.getUsername()));
  p.setAttribute('bot-skip-persistence', true); p.setLocation(new core.Location(3203,3424,0));
  assert.equal(core.World.getPlayers().add(p),true); p.needsPlacement=false;
  const quest = runtime.questNamed('Demon Slayer');
  if (complete) quest.setStage(p,quest.completionValue);
  if (withheld) p.setAttribute(runtime.EXPERIENCE_WITHHELD_ATTRIBUTE,['demon_slayer']);
  const npc = core.NPC.create(core.NpcIdentifiers.ARIS,new core.Location(3203,3425,0));
  npc.setScriptedMovement(true); assert.equal(core.World.getNpcs().add(npc),true); npc.needsPlacement=false;
  const c = new ClientConnection(channel); c.player=p;
  function tick() {
    core.World.processCycle++;
    core.TaskManager.process(); c.processTurnPackets();
    const q=p.getMovementQueue(); q.beginCycle(); q.processEntityPursuit(); if(q.hasPendingWork())q.process();
    core.TaskManager.processWalkTo(p.getIndex());
    p.resetUpdating(); npc.resetUpdating();
  }
  async function send(packet) { await c.dispatch([packet]); for(let i=0;i<3;i++)tick(); }
  const current=()=>p.getDialogueManager().getCurrent();
  async function resume() {
    const group=p.getPacketSender().getChatboxGroupId();
    await send({type:'dialogue_continue',widgetId:(group<<16)|(group===229?4:5),childIndex:-1});
  }
  async function talk() {
    p.closeInterruptibleInterfaces();
    const actions=npc.getCurrentDefinition(p).getActions();
    await send({type:'npc_option',index:npc.getIndex(),clickType:actions.indexOf('Talk-to')+1});
  }
  async function claim() { await talk(); for(let i=0;i<6&&current()&&!current().getOptions;i++)await resume(); }
  async function rub(skill) {
    p.closeInterruptibleInterfaces();
    const slot=p.getInventory().getSlotForItemId(ARIS_LAMP);
    await send({type:'inventory_action',slot,itemId:ARIS_LAMP,widgetId:149<<16,option:'Rub'});
    const values=core.CacheDefinitions.getEnumValues(681);
    const entry=[...values].find(([,stat])=>stat===skill.getClientId()); assert.ok(entry);
    await send({type:'dialogue_continue',widgetId:240<<16,childIndex:entry[0]-1});
  }
  t.after(()=>{
    p.closeInterruptibleInterfaces(); core.TaskManager.cancelTasks(p); core.TaskManager.cancelTasks(p.getIndex());
    core.World.getNpcs().removes(npc); core.World.getPlayers().removes(p);
  });
  return {p,npc,c,quest,packets,send,resume,talk,claim,rub,current,tick};
}

test('Aris lamps: native completed talk grants two canonical lamps only after the gift line',async t=>{
  const f=arisFixture(t); await f.talk();
  assert.match(f.current()?.getText?.()??'',/I have a little something here for you/);
  assert.equal(f.p.getInventory().getAmount(ARIS_LAMP),0,'opening dialogue is not the grant');
  await f.resume();
  assert.equal(f.p.getInventory().getAmount(ARIS_LAMP),2,'canonical receive action delivers both lamps');
  await f.claim(); assert.equal(f.p.getInventory().getAmount(ARIS_LAMP),2,'repeat talk cannot duplicate');
});

test('Aris lamps: full/one-slot inventory refuses the whole grant, then retries without floor copies',async t=>{
  const f=arisFixture(t), inv=f.p.getInventory(); inv.adds(I.LOGS,28);
  await f.claim(); assert.equal(inv.getAmount(ARIS_LAMP),0); assert.equal(f.p.getAttribute(ARIS_LAMPS_USED)??0,0);
  inv.deleteNumber(I.LOGS,1); await f.claim(); assert.equal(inv.getAmount(ARIS_LAMP),0,'no partial one-lamp handout');
  inv.deleteNumber(I.LOGS,1); await f.claim(); assert.equal(inv.getAmount(ARIS_LAMP),2);
  const ground=PluginManager.createApi('ArisGroundControl').getItemOnGroundManager();
  assert.equal(ground.ownedBy(f.p.getUsername()).filter(item=>item.getItem().getId()===ARIS_LAMP).length,0);
});

for(const skill of [core.Skill.ATTACK,core.Skill.STRENGTH,core.Skill.DEFENCE,core.Skill.RANGED,core.Skill.MAGIC,core.Skill.HITPOINTS,core.Skill.PRAYER]) {
  test(`Aris lamps: native ${skill.getName()} choice, destroyed-lamp reclaim and two-use limit`,async t=>{
    const f=arisFixture(t), inv=f.p.getInventory(), manager=f.p.getSkillManager(); await f.claim();
    const before=manager.getExperience(skill);
    await f.rub(skill); assert.equal(manager.getExperience(skill)-before,1000);
    assert.equal(f.p.getAttribute(ARIS_LAMPS_USED),1); assert.equal(inv.getAmount(ARIS_LAMP),1);
    // The actual Destroy/Yes path removes the unused copy without spending it.
    f.p.closeInterruptibleInterfaces();
    await f.send({type:'inventory_action',slot:inv.getSlotForItemId(ARIS_LAMP),itemId:ARIS_LAMP,widgetId:149<<16,option:'Destroy'});
    assert.equal(f.p.getPacketSender().getChatboxGroupId(),584);
    await f.send({type:'dialogue_continue',widgetId:584<<16,childIndex:1});
    assert.equal(inv.getAmount(ARIS_LAMP),0); await f.claim(); assert.equal(inv.getAmount(ARIS_LAMP),1,'replace only the unspent lamp');
    await f.rub(skill); assert.equal(manager.getExperience(skill)-before,2000);
    assert.equal(f.p.getAttribute(ARIS_LAMPS_USED),2); assert.equal(inv.getAmount(ARIS_LAMP),0);
    await f.claim(); assert.equal(inv.getAmount(ARIS_LAMP),0,'spent lamps cannot be reclaimed');
    inv.adds(ARIS_LAMP,1); await f.rub(skill);
    assert.equal(manager.getExperience(skill)-before,2000,'a recovered third physical copy cannot pay');
    assert.equal(inv.getAmount(ARIS_LAMP),1,'refusal does not eat the old copy');
  });
}

test('Aris lamps: unfinished and persisted no-XP completions refuse both handout and Rub',async t=>{
  for(const options of [{complete:false},{withheld:true}]) {
    const f=arisFixture(t,options); await f.claim();
    assert.equal(f.p.getInventory().getAmount(ARIS_LAMP),0);
    f.p.getInventory().adds(ARIS_LAMP,1); const before=f.p.getSkillManager().getExperience(core.Skill.ATTACK);
    await f.rub(core.Skill.ATTACK); assert.equal(f.p.getSkillManager().getExperience(core.Skill.ATTACK),before);
    assert.equal(f.p.getAttribute(ARIS_LAMPS_USED)??0,0);
  }
});

test('Aris lamps: actual cancelled dialogue and wrong canonical contexts do not deliver',async t=>{
  const f=arisFixture(t); await f.talk();
  await f.send({type:'move',worldX:3203,worldY:3424,modifierFlags:0,run:false});
  await f.send({type:'dialogue_continue',widgetId:(231<<16)|5,childIndex:-1});
  assert.equal(f.p.getInventory().getAmount(ARIS_LAMP),0,'same-tile walk cancelled the real pending handoff');
  for(const playing of [undefined,{page:'Demon Slayer',variant:'after-demon-slayer'},{page:'Aris',variant:'after-demon-slayer'}]) {
    PluginManager.emitCustomEvent('npc-dialogue:action',{player:f.p,npc:f.npc,npcId:f.npc.getId(),stepId:'T1i72z',playing});
  }
  assert.equal(f.p.getInventory().getAmount(ARIS_LAMP),0,'a bare or wrong-page action has no entitlement');
  await f.claim(); assert.equal(f.p.getInventory().getAmount(ARIS_LAMP),2,'normal retry is available');
});

test('Aris lamps: used count and inventory survive real PlayerSave application; old completed saves stay eligible',async t=>{
  const {PlayerSave}=require('../dist/game/entity/impl/player/persistence/PlayerSave');
  const f=arisFixture(t); await f.claim(); await f.rub(core.Skill.PRAYER);
  const saved=PlayerSave.fromPlayer(f.p); saved.attributes=JSON.parse(JSON.stringify(saved.attributes));
  assert.equal(saved.attributes[ARIS_LAMPS_USED],1);
  const g=arisFixture(t); saved.applyToPlayer(g.p);
  assert.equal(g.p.getAttribute(ARIS_LAMPS_USED),1); assert.equal(g.p.getInventory().getAmount(ARIS_LAMP),1);
  await g.claim(); assert.equal(g.p.getInventory().getAmount(ARIS_LAMP),1,'relog does not duplicate');
  g.p.getInventory().deleteNumber(ARIS_LAMP,1); await g.claim(); assert.equal(g.p.getInventory().getAmount(ARIS_LAMP),1);
  await g.rub(core.Skill.PRAYER); assert.equal(g.p.getAttribute(ARIS_LAMPS_USED),2);
  const old=arisFixture(t); assert.equal(old.p.getAttribute(ARIS_LAMPS_USED),undefined);
  await old.claim(); assert.equal(old.p.getInventory().getAmount(ARIS_LAMP),2,'genuine pre-feature completion starts with unspent entitlement');
});

test('Aris lamps: noncombat choice, closed UI and XP lock preserve both lamp and remaining use',async t=>{
  const f=arisFixture(t),inv=f.p.getInventory();await f.claim();
  await f.rub(core.Skill.COOKING); assert.equal(inv.getAmount(ARIS_LAMP),2);assert.equal(f.p.getAttribute(ARIS_LAMPS_USED)??0,0);
  f.p.closeInterruptibleInterfaces();
  await f.send({type:'dialogue_continue',widgetId:240<<16,childIndex:0});
  assert.equal(inv.getAmount(ARIS_LAMP),2,'closed confirmation cannot pay');
  f.p.setAttribute('skills:xp-locked',true); await f.rub(core.Skill.ATTACK);
  assert.equal(inv.getAmount(ARIS_LAMP),2); assert.equal(f.p.getAttribute(ARIS_LAMPS_USED)??0,0);
  f.p.setAttribute('skills:xp-locked',false); await f.rub(core.Skill.ATTACK);
  assert.equal(inv.getAmount(ARIS_LAMP),1); assert.equal(f.p.getAttribute(ARIS_LAMPS_USED),1);
});

test('Aris lamps: actual bank producer refuses deposits and legacy banked lamps reduce replacement',async t=>{
  const f=arisFixture(t);await f.claim();const inv=f.p.getInventory();
  f.p.getBank(0).open();core.Bank.deposits(f.p,ARIS_LAMP,inv.getSlotForItemId(ARIS_LAMP),2);
  assert.equal(inv.getAmount(ARIS_LAMP),2); assert.equal(f.p.getBanks().reduce((n,b)=>n+(b?.getAmount(ARIS_LAMP)??0),0),0);
  inv.deleteNumber(ARIS_LAMP,2);f.p.getBank(0).adds(ARIS_LAMP,2);await f.claim();
  assert.equal(inv.getAmount(ARIS_LAMP),0,'banked old copies do not produce replacements');
});

test('Aris lamps: reward preserves the existing world XP rate and still consumes only one use',async t=>{
  const f=arisFixture(t); await f.claim();
  const rate=core.GameConstants.EXPERIENCE_MULTIPLIER;
  core.GameConstants.EXPERIENCE_MULTIPLIER=3;
  t.after(()=>{core.GameConstants.EXPERIENCE_MULTIPLIER=rate;});
  const before=f.p.getSkillManager().getExperience(core.Skill.ATTACK);
  await f.rub(core.Skill.ATTACK);
  assert.equal(f.p.getSkillManager().getExperience(core.Skill.ATTACK)-before,3000);
  assert.equal(f.p.getAttribute(ARIS_LAMPS_USED),1);
});

test('Aris lamps: relocation before the receive line cancels the handoff and a fresh talk recovers',async t=>{
  const f=arisFixture(t); await f.talk(); f.p.moveTo(new core.Location(3210,3424,0));
  await f.resume(); assert.equal(f.p.getInventory().getAmount(ARIS_LAMP),0);
  f.p.moveTo(new core.Location(3203,3424,0));f.tick();await f.claim();assert.equal(f.p.getInventory().getAmount(ARIS_LAMP),2);
});
