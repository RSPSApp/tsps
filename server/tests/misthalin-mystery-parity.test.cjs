// From server/: node --test tests/misthalin-mystery-parity.test.cjs (after yarn build).
const assert = require('node:assert/strict');
const { test, before } = require('node:test');
const path = require('node:path');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
const { PluginManager } = require('../dist/plugins/PluginManager');
const { DialogueManager } = require('../dist/game/model/dialogues/DialogueManager');
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { NpcDefinitionLoader } = require('../dist/game/definition/loader/impl/NpcDefinitionLoader');
const { PacketSender } = require('../dist/net/packet/PacketSender');
const { Inventory } = require('../dist/game/model/container/impl/Inventory');
const runtime = require('../plugins/quests/QuestRuntime');
const core = PluginManager.getCoreApi();
const I = core.ItemIdentifiers, N = core.NpcIdentifiers;
let nextIndex = 1;
const noop = () => {};
before(async () => { await CachePipeline.initialize(path.resolve(__dirname, '..')); new NpcDefinitionLoader().load(); });

function harness(name) {
  const hooks = {}, events = {}, tasks = [], npcs = [], removed = [], ground = [], removedGround = [], objects = [], npcActions = new Map();
  const api = new Proxy({ core: { ...core, World: { ...core.World, getNpcsNear: () => npcs }, TaskManager: {
    submit(task) { task.setRunning(true); tasks.push(task); },
    cancelTasks(key) { tasks.filter(task => task.key === key).forEach(task => task.stop()); },
  }, ObjectManager: { register: object => objects.push(object), deregister: noop }, ItemOnGroundManager: { registerLocation: (...args) => {
      ground.push(args);return { getItem:()=>args[1],getPosition:()=>args[2],getPrivateArea:()=>args[3]??args[0].getPrivateArea() };
    },deregister:item=>removedGround.push(item) } },
    getTaskManager: () => api.core.TaskManager,
    persistAttribute: noop,
    onNpcInteraction: (name, actions) => npcActions.set(name, actions),
    onCustomEvent: (key, fn) => (events[key] ??= []).push(fn),
    emitCustomEvent: (key, event) => (events[key] ?? []).forEach(fn => fn(event)),
    sendMultiChatboxPrompt(p, title, ...pairs) { p.prompt = { title, options: pairs.filter((_, i) => i % 2 === 0), pairs }; return true; },
    spawnNpc(definition) {
      let location = new core.Location(definition.x, definition.y, definition.z), area = null;
      const path = [];
      const movement = { addSteps(to) {
        npc.walkingTo = to;
        let from = path.at(-1) ?? location;
        while(!from.equals(to)) { from = new core.Location(from.getX()+Math.sign(to.getX()-from.getX()),from.getY()+Math.sign(to.getY()-from.getY()),to.getZ());path.push(from); }
      } };
      const npc = { ...definition, animations: [], graphics: [], hits: [], hitpoints: core.NpcDefinition.forId(definition.id).getHitpoints(), getId: () => definition.id, getIndex: () => npc.index,
        index: nextIndex++, getLocation: () => location, moveTo: to => { location = to; },
        getArea: () => area, setArea: value => { area = value; }, isNpc: () => true, isPlayer: () => false, getAsNpc: () => npc,
        isRegistered: () => !npc.removed, setPositionToFace: to => { npc.facing = to; }, forceChat: text => { npc.said = text; },
        setFace: direction => { npc.direction = direction; }, faceTile: to => { npc.facing = to; return npc; },
        setNpcTransformationId: id => { npc.transform = id; },
        performAnimation: animation => npc.animations.push(animation.getId()), performGraphic: graphic => npc.graphics.push(graphic.id),
        getMovementQueue: () => movement, step: () => { if(path.length&&!npc.removed)location=path.shift(); },
        setCombatXpMultiplier: value => { npc.multiplier = value; },
        getCombat: () => ({ attack: player => { npc.target = player; }, getHitQueue: () => ({addPendingDamage: hits => {for(const hit of hits){npc.hitpoints-=hit.getDamage();npc.hits.push(hit);}}}) }),
      }; npcs.push(npc); return npc;
    }, removeNpc: npc => { npc.removed = true; removed.push(npc); },
  }, { get: (target, key) => target[key] ?? ((...args) => (hooks[key] ??= []).push(args.find(x => typeof x === 'function'))) });
  require(`../plugins/quests/quests/${name}.Quest`)(api);
  PluginManager.emitNpcDialogueCondition = event => {
    for (const fn of hooks.onNpcDialogueCondition ?? []) { const answer = fn(event); if (answer !== null && answer !== undefined) return answer; }
    return null;
  };
  const h = { api, hooks, events, tasks, npcs, removed, ground, removedGround, objects, npcActions, quest: runtime.getRegisteredQuests().at(-1),
    emit: (name, event) => (events[name] ?? []).forEach(fn => fn(event)),
    line(p, npcId, text) { const event = { player: p, npcId, text }; h.emit('npc-dialogue:line', event); return event; },
    action(p, npcId, stepId) { const event = { player: p, npcId, stepId }; h.emit('npc-dialogue:action', event); return event; },
    talk(p, npcId) { const choice = hooks.onNpcDialogueVariant.map(fn => fn({ player: p, npcId })).find(Boolean); assert.ok(choice); runtime.startTranscript(api, p, npcId, typeof choice === 'string' ? 'Misthalin Mystery' : choice.page, typeof choice === 'string' ? choice : choice.variant); },
    // A logout runs the quest's hook, then the engine stops every task of the player (Player.onLogout).
    logout(p) { hooks.onPlayerLogout[0]({ player: p }); api.core.TaskManager.cancelTasks(p); },
    tick(count) { while (count-- > 0) { [...tasks].forEach(task => task.tick());npcs.forEach(npc=>npc.step()); } },
    choose(p, text) { const prompt = p.prompt; assert.ok(prompt, `no menu for ${text}`); const index = prompt.options.findIndex(label => label === text); assert.ok(index >= 0, `missing ${text} in ${prompt.options}`); p.prompt = null; prompt.pairs[index * 2 + 1](); },
    // A scene opens and closes behind a few ticks of fade with no dialogue up; those ticks pass here.
    continueUntil(p, predicate, limit = 160) { let idle=0; while (!predicate()) { assert.ok(limit-- > 0, `dialogue stalled at ${p.text}`); const current=p.manager.getCurrent();if(!current){assert.ok(++idle<=12, `dialogue ended at ${p.text}`);h.tick(1);continue;}idle=0;if(current instanceof core.ActionDialogue)h.tick(1);else p.manager.advance(); } },
  }; return h;
}
function player() {
  const attrs = new Map(), items = new Map(), configs = new Map(), varbits = new Map(), log = [], xp = [];
  let location = new core.Location(3210, 3220, 0), area = null;
  const inv = { getAmount: id => items.get(id) ?? 0, isFull: () => Boolean(p.full), getFreeSlots: () => p.free ?? (p.full ? 0 : 28),
    adds(id, amount) { items.set(id, (items.get(id) ?? 0) + amount); },
    deleteNumber(id, amount) { assert.ok((items.get(id) ?? 0) >= amount); items.set(id, items.get(id) - amount); },
    refreshItems: noop,
  };
  const mounts = new Map();
  let owner;
  const packet = new Proxy({
    sendInterface(groupId) {
      const targetUid = (161 << 16) | 16;
      mounts.set(targetUid, { targetUid, groupId });
      log.push(['sendInterface', groupId]);
      return packet;
    },
    withChatboxOwner(token, send) { if (token) owner = token; return send(); },
    getChatboxOwner: () => owner,
    sendChatboxInterface(groupId) {
      const targetUid = (162 << 16) | 568;
      mounts.set(targetUid, { targetUid, groupId });
      log.push(['sendChatboxInterface', groupId]);
      return packet;
    },
    getSubInterfaceAt: target => mounts.get(target),
    isSubInterfaceOpen: groupId => [...mounts.values()].some(mount => mount.groupId === groupId),
    closeSubInterfaceMount: mount => mounts.get(mount.targetUid) === mount && mounts.delete(mount.targetUid),
    closeChatboxFor: (token, mount) => token === owner && packet.closeSubInterfaceMount(mount),
    getBusyWrites: () => 0, getInterruptibleInterfaceOpens: () => 0, isBusyModal: () => false,
    sendConfig(id, value) { configs.set(id, value); return packet; }, sendVarbit(id, value) { varbits.set(id, value); return packet; },
    sendString(text, uid) { if ([6,3,2].some(child => [217,231,229,193].some(group => uid === (group << 16 | child)))) p.text = text; log.push(['text',uid,text]); return packet; },
    sendInterfaceRemoval() { p.manager.reset(); p.prompt = null; log.push(['sendInterfaceRemoval']); return packet; },
    getChatboxGroupId: () => p.manager.getCurrent() ? 229 : -1,
  }, { get: (t, key) => t[key] ?? ((...args) => { log.push([key, ...args]); return packet; }) });
  const p = { getInterfaceId: () => -1, attrs, items, configs, varbits, log, xp, messages: [], animations: [], prompt: null, text: '', index: nextIndex++,
    getHitpoints: () => 10, getForceMovement: () => null, getSkillAnimation: () => null, setSkillAnimation: noop,
    getAttribute: key => attrs.get(key), setAttribute: (key, value) => attrs.set(key, value), getInventory: () => inv,
    getBanks: () => [{ getAmount: id => p.bank?.get(id) ?? 0 }], getEquipment: () => ({ get: () => p.weapon ? { getId: () => p.weapon } : null, deleteNumber: () => { p.weapon = null; }, refreshItems: noop }),
    getSpellbook: () => ({ getInterfaceId: () => 218 }), getWeapon: () => ({ getCategory: () => 0 }),
    getPacketSender: () => packet, getDialogueManager: () => p.manager, getUpdateFlag: () => ({ flag: noop }),
    getSkillManager: () => ({ addExperiences: (skill, amount) => xp.push([skill.getIndex(),amount]), getCombatLevel: () => p.combat ?? 3 }),
    getMovementQueue: () => ({ reset() { return this; }, setBlockMovement(value) { p.blocked = value; return this; } }),
    setUntargetable: value => { p.untargetable = value; }, getLocation: () => location, moveTo: to => { location = to; },
    getArea: () => area, getPrivateArea: () => area, setArea: value => { area = value; }, getIndex: () => p.index,
    isPlayer: () => true, isNpc: () => false, getAsPlayer: () => p, isRegistered: () => true,
    getUsername: () => 'Parity', getDisplayName: () => 'Parity', getAppearance: () => ({ isMale: () => true }), setPositionToFace: noop, forceChat: noop,
    getForceMovement: () => p.forceMovement, setForceMovement: value => { p.forceMovement = value; },
    performAnimation: a => p.animations.push(a.getId()), sendMessage: text => p.messages.push(text),
  }; p.manager = new DialogueManager(p); return p;
}
const continueToMenu = (h,p) => h.continueUntil(p, () => Boolean(p.prompt));
// The fireplace's message box comes first; the switch panel opens as it is continued.
function searchPanel(h,p){
  const opens=()=>p.log.filter(row=>row[0]==='sendInterface'&&row[1]===555).length,before=opens();
  object(h,p,core.ObjectIdentifiers.FIREPLACE_24);assert.match(p.text,/panel of switches/);assert.equal(opens(),before,'not under the message box');
  p.manager.advance();assert.equal(opens(),before+1);
  // Only the box closes: nothing after the open may close the main modal (rsprox 1001334, 5091).
  const opened=p.log.findLastIndex(row=>row[0]==='sendInterface'&&row[1]===555);
  assert.deepEqual(p.log.slice(opened+1).filter(row=>['sendInterfaceRemoval','closeAllInterfaces','closeMainInterface'].includes(row[0])),[],'the panel stays open');
  assert.equal(p.manager.isActive(),false,'no dialogue left holding the player');
}
// The intro's last line, the killer's walk into the wardrobe, the fade (stage 111) and two ticks to
// the camera reset, where the fight begins (rsprox 1001334, 5193-5208).
function startFight(h,p,area){
  object(h,p,core.ObjectIdentifiers.DOOR_561,1628,4827);h.continueUntil(p,()=>h.quest.getStage(p)===111);
  assert.equal(area.fighting,false);h.tick(2);assert.equal(area.fighting,true);
}

function object(h,p,id,x=1647,y=4841) {
  const door=id>=core.ObjectIdentifiers.LARGE_DOOR_94&&id<=core.ObjectIdentifiers.DOOR_561;
  const event={player:p,objectId:id,definition:{id},location:{x,y,z:0},object:new core.GameObject(id,new core.Location(x,y,0),door?0:10,0)};
  h.hooks.onObjectInteraction[0](event);return event;
}
function island(h,p,stage) {
  h.quest.setStage(p,stage);p.moveTo(new core.Location(1637,4802,0));h.hooks.onPlayerLogin.at(-1)({player:p});return p.getArea();
}
for (const [name, npcId] of [['Abigale', N.ABIGALE], ['Hewey', N.HEWEY]]) {
  test(`${name}'s complete starting conversation unlocks the rowboat and survives login`, () => {
    const h=harness('MisthalinMystery'),p=player();
    h.talk(p,npcId);continueToMenu(h,p);assert.equal(h.quest.getStage(p),0);
    h.choose(p,'Yes.');assert.equal(h.quest.getStage(p),5);
    assert.equal(p.messages.filter(text=>/^You've started a new quest: .*Misthalin Mystery/.test(text)).length,1,'the start message (rsprox 1001334, 4140)');
    h.continueUntil(p,()=>p.text.includes('The boat we escaped on'));
    assert.equal(h.quest.getStage(p),5,'the briefing must finish before travel unlocks');
    h.continueUntil(p,()=>!p.manager.getCurrent());assert.equal(h.quest.getStage(p),10);
    // Restore only saved attributes into a fresh session; login must resend the stage.
    h.hooks.onPlayerLogout[0]({player:p});const restored=player();
    for(const [key,value] of p.attrs)restored.attrs.set(key,value);
    h.hooks.onPlayerLogin.at(-1)({player:restored});
    assert.equal(h.quest.getStage(restored),10);assert.equal(restored.varbits.get(3468),10);
    restored.moveTo(new core.Location(3240,3142,0));
    object(h,restored,core.ObjectIdentifiers.ROWBOAT_9);h.tick(2);
    assert.deepEqual([restored.getLocation().getX(),restored.getLocation().getY()],[1637,4802]);
    assert.ok(restored.getArea());h.tick(3);assert.equal(restored.blocked,false);
    h.hooks.onPlayerLogout[0]({player:restored});
  });

  test(`${name}'s refusal or cancelled introduction leaves the rowboat locked`, () => {
    for(const choice of ['No.', 'cancel', 'Yes.']){
      const h=harness('MisthalinMystery'),p=player();
      h.talk(p,npcId);continueToMenu(h,p);
      if(choice!=='cancel')h.choose(p,choice);
      if(choice==='No.')h.continueUntil(p,()=>!p.manager.getCurrent());
      else p.getPacketSender().sendInterfaceRemoval();
      assert.equal(h.quest.getStage(p),choice==='Yes.'?5:0);
      const origin=p.getLocation().clone();object(h,p,core.ObjectIdentifiers.ROWBOAT_9);h.tick(5);
      assert.ok(p.getLocation().equals(origin));assert.equal(p.getArea(),null);
      assert.notEqual(p.blocked,true);
      h.hooks.onPlayerLogout[0]({player:p});
    }
  });

  test(`${name} can recover a saved stage-five introduction and unlock the rowboat`, () => {
    const h=harness('MisthalinMystery'),p=player();
    h.talk(p,npcId);continueToMenu(h,p);h.choose(p,'Yes.');
    assert.equal(h.quest.getStage(p),5);p.getPacketSender().sendInterfaceRemoval();
    h.hooks.onPlayerLogout[0]({player:p});const restored=player();
    for(const [key,value] of p.attrs)restored.attrs.set(key,value);
    h.hooks.onPlayerLogin.at(-1)({player:restored});assert.equal(restored.varbits.get(3468),5);
    h.talk(restored,npcId);continueToMenu(h,restored);h.choose(restored,'Yes.');
    h.continueUntil(restored,()=>!restored.manager.getCurrent());assert.equal(h.quest.getStage(restored),10);
    object(h,restored,core.ObjectIdentifiers.ROWBOAT_9);h.tick(2);
    assert.deepEqual([restored.getLocation().getX(),restored.getLocation().getY()],[1637,4802]);
    h.hooks.onPlayerLogout[0]({player:restored});
  });
}

test('rowboat fades before its message and uses the captured two-tick crossing in both directions',()=>{
  for(const toIsland of [true,false]){
    const h=harness('MisthalinMystery'),p=player();
    if(toIsland){h.quest.setStage(p,10);p.moveTo(new core.Location(3240,3142,0));}else island(h,p,10);
    const origin=p.getLocation().clone(),destination=toIsland?[1637,4802]:[3240,3142];p.log.length=0;
    object(h,p,toIsland?core.ObjectIdentifiers.ROWBOAT_9:core.ObjectIdentifiers.ROWBOAT_10);
    assert.equal(p.blocked,true);assert.equal(p.messages.length,0);
    const fades=()=>p.log.filter(row=>row[0]==='sendSubInterface');
    assert.deepEqual(fades()[0].slice(1),[(161<<16)|1,174,1,{postScripts:[{scriptId:948,args:[0,255,0,0,50]}]}]);
    const click={player:p,handled:false};h.emit('player:world-input',click);assert.equal(click.handled,true);
    h.tick(1);assert.ok(p.getLocation().equals(origin));assert.equal(p.messages.length,0);
    h.tick(1);assert.deepEqual([p.getLocation().getX(),p.getLocation().getY()],destination);assert.equal(p.messages.length,0);
    assert.deepEqual(p.log.filter(row=>row[0]==='sendTypedMessage').map(row=>row.slice(1)),[[core.ChatType.SPAM,toIsland?'You row through the fog to the nearby island.':'You row through the fog back to Lumbridge Swamp.']],'a spam-filtered message (rsprox 1001334)');
    assert.equal(p.blocked,true,'returning area cleanup must not release control before fade-in');
    h.tick(1);assert.equal(p.blocked,false);assert.equal(p.varbits.get(12393),0);
    assert.deepEqual(fades().at(-1).at(-1),{postScripts:[{scriptId:948,args:[0,0,0,255,50]}]});
    h.tick(2);assert.deepEqual(p.log.at(-1),['closeSubInterface',(161<<16)|1]);
    h.hooks.onPlayerLogout[0]({player:p});
  }
});
test('logging out during rowboat fade cancels travel and releases movement',()=>{
  const h=harness('MisthalinMystery'),p=player();h.quest.setStage(p,10);
  const origin=p.getLocation().clone();object(h,p,core.ObjectIdentifiers.ROWBOAT_9);h.tick(1);
  h.logout(p);h.tick(10);
  assert.ok(p.getLocation().equals(origin));assert.equal(p.getArea(),null);assert.equal(p.blocked,false);assert.equal(p.varbits.get(12393),0);
});
test('Misthalin writes only its stage varbit and restores partial candles independently',()=>{
  const h=harness('MisthalinMystery'),p=player();h.quest.setStage(p,50);assert.equal(p.varbits.get(3468),50);assert.equal(p.configs.get(1535),undefined);
  p.attrs.set('misthalin-mystery:candles',5);h.hooks.onPlayerLogin.at(-1)({player:p});assert.equal(p.varbits.get(4039),1);assert.equal(p.varbits.get(4041),1);
  h.quest.setStage(p,55);assert.equal(p.varbits.get(4039),1);assert.equal(p.varbits.get(4041),1);
});
test('the actual fourteen-key piano accepts four-note attempts and unlocks only DEAD',()=>{
  const h=harness('MisthalinMystery'),p=player();h.quest.setStage(p,75);object(h,p,core.ObjectIdentifiers.PIANO_9);
  assert.ok(p.log.some(row=>row[0]==='sendInterface'&&row[1]===554));
  const press=child=>h.hooks.onInterfaceActionButton.at(-1)({player:p,buttonId:(554<<16)|child});
  press(20);press(21);press(22);assert.equal(h.quest.getStage(p),75);assert.equal(p.varbits.get(4049),3);
  press(25);assert.equal(h.quest.getStage(p),75);assert.ok(p.messages.some(text=>text.includes('resets')));
  object(h,p,core.ObjectIdentifiers.PIANO_9);for(const child of [21,22,25,21])press(child);
  assert.equal(h.quest.getStage(p),80);assert.equal(p.items.get(I.EMERALD_KEY_2),undefined,'solving does not search the compartment');
  object(h,p,core.ObjectIdentifiers.PIANO_9);h.continueUntil(p,()=>!p.manager.getCurrent());assert.equal(p.items.get(I.EMERALD_KEY_2),1);
});
test('the native gemstone panel waits for six switches and gives the key only on a later search',()=>{
  const h=harness('MisthalinMystery'),p=player();h.quest.setStage(p,100);searchPanel(h,p);
  assert.ok(p.log.some(row=>row[0]==='sendInterface'&&row[1]===555));
  const press=child=>h.hooks.onInterfaceActionButton.at(-1)({player:p,buttonId:(555<<16)|child});
  for(const child of [3,15,7,19,11])press(child);assert.equal(h.quest.getStage(p),100);press(23);assert.equal(h.quest.getStage(p),100);
  h.continueUntil(p,()=>!p.manager.getCurrent());searchPanel(h,p);for(const child of [19,3,11,23,7,15])press(child);assert.equal(h.quest.getStage(p),105);assert.equal(p.items.get(I.SAPPHIRE_KEY_2),undefined);
  object(h,p,core.ObjectIdentifiers.FIREPLACE_24);h.continueUntil(p,()=>!p.manager.getCurrent());assert.equal(p.items.get(I.SAPPHIRE_KEY_2),1);
});
test('gemstone indicators retain each chosen gem in input order and clear on a new attempt',()=>{
  const h=harness('MisthalinMystery'),p=player();h.quest.setStage(p,100);
  const models=()=>p.log.filter(row=>row[0]==='sendInterfaceRawModel');
  const defaults=Array.from({length:6},(_,i)=>['sendInterfaceRawModel',(555<<16)|(35+i),32348]);
  searchPanel(h,p);assert.deepEqual(models(),defaults);
  const press=child=>h.hooks.onInterfaceActionButton.at(-1)({player:p,buttonId:(555<<16)|child});
  for(const child of [3,15,7,19,11])press(child);
  assert.deepEqual(models().slice(6),[32333,2586,32342,32345,32349].map((id,i)=>['sendInterfaceRawModel',(555<<16)|(35+i),id]));
  assert.equal(p.varbits.get(4050),5);assert.equal(h.quest.getStage(p),100);
  press(23);assert.deepEqual(models().at(-1),['sendInterfaceRawModel',(555<<16)|40,32334]);
  h.continueUntil(p,()=>!p.manager.getCurrent());searchPanel(h,p);assert.deepEqual(models().slice(-6),defaults);
  press(19);press(19);assert.deepEqual(models().slice(-2),[35,36].map(child=>['sendInterfaceRawModel',(555<<16)|child,32345]));
});

test('taking the table knife plays the native pickup before its grant without duplicate or refused pickups',()=>{
  const h=harness('MisthalinMystery'),p=player();
  object(h,p,core.ObjectIdentifiers.TABLE_258);object(h,p,core.ObjectIdentifiers.TABLE_258);
  assert.equal(p.items.get(I.KNIFE),undefined);h.tick(1);
  assert.deepEqual(p.animations,[832]);assert.ok(p.log.some(row=>row[0]==='sendSoundEffect'&&row[1]===2581));
  assert.equal(p.items.get(I.KNIFE),undefined);h.tick(1);
  assert.equal(p.items.get(I.KNIFE),1);assert.equal(p.blocked,false);assert.deepEqual(p.animations,[832]);
  object(h,p,core.ObjectIdentifiers.TABLE_258);h.tick(2);
  assert.equal(p.items.get(I.KNIFE),1);assert.deepEqual(p.animations,[832]);
  const full=player();full.full=true;object(h,full,core.ObjectIdentifiers.TABLE_258);h.tick(2);
  assert.equal(full.items.get(I.KNIFE),undefined);assert.deepEqual(full.animations,[]);
  const leaving=player();object(h,leaving,core.ObjectIdentifiers.TABLE_258);h.tick(1);
  h.logout(leaving);h.tick(2);
  assert.equal(leaving.items.get(I.KNIFE),undefined);assert.equal(leaving.blocked,false);
});

test('riddle notes open the captured parchment rather than chat spam',()=>{
  const h=harness('MisthalinMystery'),p=player();h.quest.setStage(p,35);h.hooks.onItemAction[0]({player:p,itemId:I.NOTES_5,option:'Read'});
  assert.equal(h.quest.getStage(p),40);assert.ok(p.log.some(row=>row[0]==='sendInterface'&&row[1]===70));assert.ok(p.log.some(row=>row[0]==='text'&&row[1]===((70<<16)|3)&&row[2].includes('work of art')));assert.equal(p.messages.length,0);
});
test('the owner island runs the complete Sid and Tayten murders before changing stages',()=>{
  const h=harness('MisthalinMystery'),p=player();const area=island(h,p,10);p.moveTo(new core.Location(1615,4828,0));area.process(p);assert.equal(h.quest.getStage(p),15);assert.equal(p.blocked,true);
  h.continueUntil(p,()=>h.quest.getStage(p)===20&&area.scene===null,120);assert.equal(p.blocked,true,'held through the exit fade');assert.ok(h.npcs.some(npc=>npc.animations.includes(7328)));
  assert.equal(p.log.filter(row=>row[0]==='sendCameraReset').length,0);h.tick(2);assert.equal(p.log.filter(row=>row[0]==='sendCameraReset').length,0);h.tick(1);assert.equal(p.log.filter(row=>row[0]==='sendCameraReset').length,2);
  assert.equal(p.blocked,true);h.tick(2);assert.equal(p.blocked,false);
  assert.deepEqual(p.log.filter(row=>/^sendCamera(MoveTo|LookAt)$/.test(row[0])),[
    ['sendCameraMoveTo',1614,4826,300,{rate:232,rate2:232,heightRelative:false}],['sendCameraLookAt',1616,4831,275,{rate:232,rate2:232,heightRelative:false}],
    ['sendCameraMoveTo',1614,4826,300,{rate:10,rate2:15,heightRelative:false}],['sendCameraLookAt',1616,4831,275,{rate:20,rate2:20,heightRelative:false}],
    ['sendCameraMoveTo',1618,4836,500,{rate:10,rate2:10,heightRelative:false}],['sendCameraLookAt',1615,4832,500,{rate:10,rate2:10,heightRelative:false}],
  ]);
  h.quest.setStage(p,30);object(h,p,core.ObjectIdentifiers.DOOR_554,1635,4838);h.continueUntil(p,()=>h.quest.getStage(p)===35&&area.scene===null);
  assert.deepEqual(p.log.filter(row=>row[0]==='sendCameraMoveTo').at(-1),['sendCameraMoveTo',1634,4841,1250,{rate:232,rate2:232,heightRelative:false}]);
  assert.ok(h.npcs.every(npc=>npc.owner===p&&npc.ownerOnly));
});
test('Sid is approached and faced before the stab, collapses at the barrel and the killer leaves before key recovery',()=>{
  const h=harness('MisthalinMystery'),p=player(),area=island(h,p,10);p.moveTo(new core.Location(1615,4828,0));area.process(p);h.tick(4);
  const killer=area.actors.get(N.KILLER),sid=area.actors.get(N.SID);
  assert.equal(p.manager.getCurrent().getNpcId(),N.SID);
  assert.equal(killer.id,N.KILLER_2);assert.deepEqual([killer.getLocation().getX(),killer.getLocation().getY()],[1619,4835]);
  p.manager.advance();assert.equal(p.text,'');h.tick(6);
  assert.deepEqual([killer.getLocation().getX(),killer.getLocation().getY()],[1615,4833]);assert.ok(killer.facing.equals(sid.getLocation()));
  h.tick(1);assert.match(p.text,/breathing on my neck/);assert.equal(p.manager.getCurrent().getNpcId(),N.SID);p.manager.advance();h.tick(1);assert.equal(sid.transform,N.SID_2);assert.deepEqual(sid.animations,[866,866],'Sid dances on his first line and its Continue');assert.equal(p.manager.getCurrent().getNpcId(),N.SID_2);
  h.continueUntil(p,()=>p.manager.getCurrent()?.getNpcId?.()===N.KILLER_2);
  h.continueUntil(p,()=>p.text==='...glargh...help...me...');assert.deepEqual([sid.getLocation().getX(),sid.getLocation().getY()],[1615,4830]);
  h.continueUntil(p,()=>sid.animations.includes(836));assert.match(p.text,/Sid collapses/);
  h.continueUntil(p,()=>h.quest.getStage(p)===20);assert.equal(killer.removed,true);assert.equal(area.actors.has(N.KILLER),false);assert.match(p.text,/Gah!/);assert.equal(sid.removed,undefined);
  h.continueUntil(p,()=>area.scene===null);h.tick(3);assert.equal(sid.removed,true);assert.equal(p.blocked,true);h.tick(2);assert.equal(p.blocked,false);
});
test('Tayten is stabbed at close range and the killer drops the note and disappears into the wardrobe',()=>{
  const h=harness('MisthalinMystery'),p=player(),area=island(h,p,30);object(h,p,core.ObjectIdentifiers.DOOR_554,1635,4838);
  assert.equal(area.actors.has(N.KILLER),false);h.tick(7);const killer=area.actors.get(N.KILLER),tayten=area.actors.get(N.TAYTEN);
  assert.equal(killer.id,N.KILLER_2);assert.ok(killer.facing.equals(new core.Location(1637,4837,0)));
  h.tick(6);assert.deepEqual([killer.getLocation().getX(),killer.getLocation().getY()],[1638,4838]);assert.ok(killer.facing.equals(tayten.getLocation()));assert.deepEqual(killer.animations,[7328]);assert.deepEqual(tayten.animations,[]);
  h.tick(2);assert.equal(p.text,'Gurgle...');p.manager.advance();assert.equal(p.text,'Nooooo!');assert.deepEqual(tayten.animations,[836]);
  p.manager.advance();h.tick(6);assert.deepEqual([killer.getLocation().getX(),killer.getLocation().getY()],[1636,4838]);assert.ok(killer.animations.includes(827));
  h.tick(7);assert.deepEqual([killer.getLocation().getX(),killer.getLocation().getY()],[1637,4836]);assert.ok(killer.facing.equals(new core.Location(1637,4835,0)));assert.ok(killer.animations.includes(828));
  h.tick(1);assert.equal(killer.removed,true);assert.equal(h.quest.getStage(p),30);h.tick(2);assert.equal(h.quest.getStage(p),35);assert.match(p.text,/A note/);
  p.manager.advance();h.tick(2);assert.equal(area.scene,null);assert.equal(tayten.removed,true);h.tick(2);assert.equal(p.blocked,false);
  assert.equal(h.objects.at(-1).getId(),core.ObjectIdentifiers.WARDROBE_4);
});
test('world clicks and interface closes cannot erase an active scene dialogue or its timed continuation',()=>{
  const h=harness('MisthalinMystery'),p=player(),area=island(h,p,30);object(h,p,core.ObjectIdentifiers.DOOR_554,1635,4838);
  for(const ticks of [0,15]){
    h.tick(ticks);const current=p.manager.getCurrent();
    for(const name of ['player:world-input','interface:close']){const event={player:p,handled:false};h.emit(name,event);assert.equal(event.handled,true,name);assert.equal(p.manager.getCurrent(),current);}
  }
  assert.equal(p.text,'Gurgle...');h.continueUntil(p,()=>area.scene===null);h.tick(4);
  for(const name of ['player:world-input','interface:close']){const event={player:p,handled:false};h.emit(name,event);assert.equal(event.handled,false,name);}
  assert.equal(h.quest.getStage(p),35);assert.equal(p.blocked,false);
});
test('logging out during Tayten\'s opening hold cancels actor tasks and the door can restart after login',()=>{
  const h=harness('MisthalinMystery'),p=player(),area=island(h,p,30);object(h,p,core.ObjectIdentifiers.DOOR_554,1635,4838);h.tick(3);
  h.hooks.onPlayerLogout[0]({player:p});h.tick(20);assert.equal(area.isDestroyed(),true);assert.ok(h.npcs.every(npc=>npc.removed));assert.equal(p.blocked,false);assert.equal(p.manager.getCurrent(),undefined);
  h.hooks.onPlayerLogin.at(-1)({player:p});const restored=p.getArea();assert.notEqual(restored,area);object(h,p,core.ObjectIdentifiers.DOOR_554,1635,4838);
  h.tick(15);assert.equal(p.text,'Gurgle...');h.continueUntil(p,()=>restored.scene===null);assert.equal(h.quest.getStage(p),35);h.tick(4);assert.equal(p.blocked,false);
});
test('Mandy kitchen directions do not abort the scene at imported unavailable markers',()=>{
  const h=harness('MisthalinMystery'),p=player();const area=island(h,p,85);object(h,p,core.ObjectIdentifiers.DOOR_560,1630,4840);h.continueUntil(p,()=>h.quest.getStage(p)===90);assert.equal(area.scene,null);assert.ok(p.log.some(row=>row[0]==='text'&&String(row[2]).includes('Another note')));
  assert.deepEqual(p.log.filter(row=>row[0]==='sendCameraMoveTo'),[
    ['sendCameraMoveTo',1634,4848,1400,{rate:232,rate2:232,heightRelative:false}],
    ['sendCameraMoveTo',1622,4837,1400,{rate:10,rate2:10,heightRelative:false}],
    ['sendCameraMoveTo',1634,4848,1400,{rate:10,rate2:10,heightRelative:false}],
  ]);
});
test('Mandy camera pans wait for the actual continued scene actions and retain their captured gaps',()=>{
  const h=harness('MisthalinMystery'),p=player();island(h,p,85);object(h,p,core.ObjectIdentifiers.DOOR_560,1630,4840);
  h.tick(6);assert.equal(p.text,'');h.tick(1);assert.match(p.text,/clearing up/);
  h.continueUntil(p,()=>p.text==='Ok, well, here I go!');const count=p.log.filter(row=>row[0]==='sendCameraMoveTo').length;
  h.tick(20);assert.equal(p.log.filter(row=>row[0]==='sendCameraMoveTo').length,count,'reading time cannot advance the next camera');
  p.manager.advance();assert.deepEqual(p.log.filter(row=>row[0]==='sendCameraMoveTo').at(-1).slice(1,4),[1622,4837,1400]);
  h.tick(7);assert.equal(p.text,'');h.tick(1);assert.equal(p.text,'Hello, anyone out here?');
  h.continueUntil(p,()=>p.text==='That psycho! He was just toying with her!');p.manager.advance();
  h.tick(13);assert.deepEqual(p.log.filter(row=>row[0]==='sendCameraMoveTo').at(-1).slice(1,4),[1622,4837,1400]);
  h.tick(1);assert.deepEqual(p.log.filter(row=>row[0]==='sendCameraMoveTo').at(-1).slice(1,4),[1634,4848,1400]);
  h.tick(2);assert.match(p.text,/Another note/);
});
test('mirror pushing, shadow warnings and three correctly faced reflections unlock the actual confrontation',()=>{
  const h=harness('MisthalinMystery'),p=player(),area=island(h,p,110);startFight(h,p,area);
  h.tick(10);
  object(h,p,core.ObjectIdentifiers.DOOR_561,1628,4827);assert.equal(h.quest.getStage(p),111,'the door cannot bypass the mirror encounter');
  const mirror=area.actors.get(7436);p.moveTo(new core.Location(1621,4828,0));h.npcActions.get('<col=00ffff>Mirror</col>').Push({player:p,npc:mirror});h.tick(2);assert.equal(mirror.getLocation().getX(),1623);p.moveTo(new core.Location(1624,4828,0));h.npcActions.get('<col=00ffff>Mirror</col>').Push({player:p,npc:mirror});h.tick(2);assert.equal(mirror.getLocation().getX(),1622);
  area.warning=[1619,4828,0];const original=Math.random;Math.random=()=>0.99;
  try{h.tick(54);}finally{Math.random=original;}
  assert.equal(area.reflections,3);assert.equal(h.quest.getStage(p),115);assert.equal(area.fighting,false);assert.equal(area.scene,'reveal');h.tick(5);const reaction=h.npcs.find(n=>n.id===7639);assert.equal(reaction.hitpoints,10);assert.equal(reaction.hits.length,3);assert.equal(mirror.transform,7640);
  assert.equal(h.ground.filter(args=>args[1].getId()===I.KILLERS_KNIFE_2).length,0,'the weapon only drops after the killers reveal themselves');
  h.continueUntil(p,()=>h.quest.getStage(p)===120,150);assert.equal(h.ground.filter(args=>args[1].getId()===I.KILLERS_KNIFE_2).length,1);
  assert.deepEqual(p.log.filter(row=>row[0]==='sendCameraMoveTo').at(-1),['sendCameraMoveTo',1622,4828,300,{rate:5,rate2:5,heightRelative:false}]);
  assert.deepEqual(p.log.filter(row=>row[0]==='sendCameraLookAt').slice(-2),[
    ['sendCameraLookAt',1627,4831,275,{rate:5,rate2:5,heightRelative:false}],['sendCameraLookAt',1624,4831,275,{rate:5,rate2:5,heightRelative:false}],
  ]);
});
test('Abigale requires the equipped dropped knife, then Mandy rescues the player and rewards exactly once',()=>{
  const h=harness('MisthalinMystery'),p=player(),area=island(h,p,120);
  h.npcActions.get('Abigale').Fight({player:p});h.continueUntil(p,()=>!p.manager.getCurrent());assert.equal(h.quest.getStage(p),120);
  p.items.set(I.KILLERS_KNIFE_2,1);h.npcActions.get('Abigale').Fight({player:p});h.continueUntil(p,()=>!p.manager.getCurrent());assert.equal(h.quest.getStage(p),120,'carrying it is not wielding it');
  p.items.set(I.KILLERS_KNIFE_2,0);p.weapon=I.KILLERS_KNIFE_2;h.npcActions.get('Abigale').Fight({player:p});h.continueUntil(p,()=>h.quest.getStage(p)===125);
  object(h,p,core.ObjectIdentifiers.DOOR_561,1628,4827);h.continueUntil(p,()=>h.quest.getStage(p)===130,120);assert.equal(p.weapon,null);assert.equal(area.scene,null);assert.ok(h.npcs.some(npc=>npc.animations.includes(7642)));h.tick(2);assert.ok(h.npcs.some(npc=>npc.transform===N.MANDY_3));
  assert.deepEqual(p.log.filter(row=>row[0]==='sendCameraMoveTo').at(-1),['sendCameraMoveTo',1620,4826,1300,{rate:232,rate2:232,heightRelative:false}]);
  assert.deepEqual(p.log.filter(row=>row[0]==='sendCameraLookAt').at(-1),['sendCameraLookAt',1626,4833,150,{rate:232,rate2:232,heightRelative:false}]);
  h.talk(p,N.MANDY_2);h.continueUntil(p,()=>h.quest.isComplete(p));assert.equal(p.attrs.get('quest.points'),1);assert.deepEqual(p.xp,[[core.Skill.CRAFTING.getIndex(),600]]);for(const id of [I.UNCUT_RUBY,I.UNCUT_EMERALD,I.UNCUT_SAPPHIRE])assert.equal(p.items.get(id),1);
});
test('the godsword table prop is private, persistent, cannot be taken, and is restored after the rescue',()=>{
  const h=harness('MisthalinMystery'),p=player(),area=island(h,p,125),prop=area.godswordProp;
  assert.equal(prop.getItem().getId(),I.BANDOS_GODSWORD_4);assert.notEqual(I.BANDOS_GODSWORD_4,I.BANDOS_GODSWORD);
  assert.ok(prop.getPosition().equals(new core.Location(1626,4843,0)));assert.equal(prop.getPrivateArea(),area);assert.equal(prop.staticSpawn,true);
  assert.deepEqual(h.ground.find(args=>args[1].getId()===I.BANDOS_GODSWORD_4)[4],{goesGlobal:false});
  h.hooks.onPlayerLogin[0]({player:p});assert.equal(area.godswordProp,prop);
  const own={player:p,groundItem:prop};h.hooks.onGroundItemPickup[0](own);assert.equal(own.handled,true);
  for(const key of ['ground-items:take','magic:can-telekinetic-grab']){const request={player:p,groundItem:prop,allow:true};h.emit(key,request);assert.equal(request.allow,false,key);}
  const other=player(),otherArea=island(h,other,125);assert.notEqual(otherArea.godswordProp,prop);
  const foreign={player:other,groundItem:prop};h.hooks.onGroundItemPickup[0](foreign);assert.equal(foreign.handled,undefined);
  const foreignTake={player:other,groundItem:prop,allow:true};h.emit('ground-items:take',foreignTake);assert.equal(foreignTake.allow,true);
  object(h,p,core.ObjectIdentifiers.DOOR_561,1628,4827);
  h.continueUntil(p,()=>p.text==="Hewey is dead because of you!");
  p.manager.advance();h.tick(3);assert.equal(area.godswordProp,prop);h.tick(1);
  assert.equal(area.godswordProp,null);assert.ok(h.removedGround.includes(prop));
  h.continueUntil(p,()=>h.quest.getStage(p)===130,140);
  assert.notEqual(area.godswordProp,prop);assert.equal(area.godswordProp.getItem().getId(),I.BANDOS_GODSWORD_4);
  assert.equal(p.items.get(I.BANDOS_GODSWORD_4),undefined);assert.equal(p.items.get(I.BANDOS_GODSWORD),undefined);
});

test('the rescue reverses Abigale death, waits for Mandy approach, and drops Abigale only after Continue',()=>{
  const h=harness('MisthalinMystery'),p=player(),area=island(h,p,125),abigale=area.actors.get(N.ABIGALE_3);
  object(h,p,core.ObjectIdentifiers.DOOR_561,1628,4827);
  h.continueUntil(p,()=>p.text==="You'll never escape me!");assert.equal(abigale.transform,N.ABIGALE_2);assert.deepEqual(abigale.animations,[836,7330]);
  p.manager.advance();assert.ok(area.actors.get(N.MANDY).getLocation().equals(new core.Location(1627,4841,0)));
  h.continueUntil(p,()=>p.text==="You're not killing anyone else!");
  const mandy=area.actors.get(N.MANDY);assert.ok(mandy.getLocation().equals(new core.Location(1622,4833,0)));
  assert.equal(mandy.id,N.MANDY_3);assert.equal(mandy.animations.includes(7642),false);
  p.manager.advance();h.tick(1);assert.equal(mandy.animations.includes(7642),false);
  h.tick(1);assert.ok(mandy.getLocation().equals(new core.Location(1623,4832,0)));
  h.tick(1);assert.equal(mandy.animations.includes(7642),false);h.tick(1);
  assert.ok(mandy.animations.includes(7642));assert.ok(mandy.graphics.includes(1212));assert.deepEqual(abigale.animations,[836,7330]);
  h.tick(2);assert.equal(p.text,"No....this can't be it....");assert.deepEqual(abigale.animations,[836,7330]);
  p.manager.advance();assert.deepEqual(abigale.animations,[836,7330,836]);h.tick(2);assert.equal(p.text,"Wow, that was close!");
});

test('leaving during the godsword pickup cancels its delayed scene effects and reentry restores the prop',()=>{
  const h=harness('MisthalinMystery'),p=player(),area=island(h,p,125);
  object(h,p,core.ObjectIdentifiers.DOOR_561,1628,4827);h.continueUntil(p,()=>p.text==="Hewey is dead because of you!");
  p.manager.advance();h.tick(2);const mandy=area.actors.get(N.MANDY),prop=area.godswordProp;
  h.hooks.onPlayerLogout[0]({player:p});h.tick(8);
  assert.equal(mandy.transform,undefined);assert.equal(h.removedGround.includes(prop),false);
  h.hooks.onPlayerLogin[0]({player:p});const next=p.getArea();assert.notEqual(next,area);assert.notEqual(next.godswordProp,prop);
  assert.equal(h.quest.getStage(p),125);assert.equal(p.items.get(I.BANDOS_GODSWORD_4),undefined);
});

test('all four Lacey answers continue through her murder and the next note',()=>{
  for(const answer of ['Count Draynor','Count Check','Lord Drakan','Say nothing']){
    const h=harness('MisthalinMystery'),p=player(),area=island(h,p,65);p.moveTo(new core.Location(1631,4849,0));area.process(p);continueToMenu(h,p);h.choose(p,answer);h.continueUntil(p,()=>h.quest.getStage(p)===70&&area.scene===null,140);
  }
});
test('the mirror cannot move below its captured south boundary or score on a wrong-facing reflection',()=>{
  const h=harness('MisthalinMystery'),p=player(),area=island(h,p,110);startFight(h,p,area);
  h.tick(10);
  const mirror=area.actors.get(7436);p.moveTo(new core.Location(1622,4829,0));h.npcActions.get('<col=00ffff>Mirror</col>').Push({player:p,npc:mirror});h.tick(2);assert.equal(mirror.getLocation().getY(),4828);assert.ok(p.messages.includes("The mirror can't go any further in that direction."));
  area.warning=[1619,4828,0];h.tick(16);assert.equal(area.reflections,0);assert.equal(h.quest.getStage(p),111);assert.ok(p.log.some(row=>row[0]==='sendProjectile'));
});
test('mirror pushes place both actors with captured exactmove and reset next tick in all directions',()=>{
  for(const [dx,dy,direction] of [[0,1,0],[1,0,1],[0,-1,2],[-1,0,3]]){
    const h=harness('MisthalinMystery'),p=player(),area=island(h,p,110);
    startFight(h,p,area);
    const mirror=area.actors.get(7436),at=new core.Location(1623,4829,0),from=new core.Location(1623-dx,4829-dy,0);
    mirror.moveTo(at);p.moveTo(from);
    const push=()=>h.npcActions.get('<col=00ffff>Mirror</col>').Push({player:p,npc:mirror});
    push();const movement=p.getForceMovement();
    assert.ok(movement instanceof core.ForceMovement);
    assert.ok(movement.getStart().equals(from));
    assert.deepEqual([movement.getEnd().getX(),movement.getEnd().getY(),movement.getSpeed(),movement.getReverseSpeed(),movement.getDirection(),movement.getAnimation()],[dx,dy,0,29,direction,3065]);
    assert.ok(p.getLocation().equals(at));assert.ok(mirror.getLocation().equals(new core.Location(1623+dx,4829+dy,0)));
    const { Player }=require('../dist/game/entity/impl/player/Player'),{ PlayerSession }=require('../dist/net/PlayerSession');
    const wirePlayer=new Player(null);wirePlayer.setIndex(nextIndex++);wirePlayer.setUsername('MirrorWire');wirePlayer.getSession=()=>({sendClientPacket:()=>true});
    wirePlayer.moveTo(p.getLocation().clone());wirePlayer.setForceMovement(movement);wirePlayer.performAnimation(new core.Animation(3065));
    const session=new PlayerSession(null);session.setPlayer(wirePlayer);
    const view=session.createPlayerView(wirePlayer);
    assert.deepEqual(view.forcedMovement,{startDeltaX:0-dx,startDeltaY:0-dy,endDeltaX:0,endDeltaY:0,startCycleOffset:0,endCycleOffset:29,direction:[1024,1536,0,512][direction]});
    assert.equal(view.resetPath,true);assert.equal(view.animation.id,3065);
    assert.equal(p.animations.at(-1),3065);push();assert.equal(p.getForceMovement(),movement,'duplicate push is ignored');
    h.tick(1);assert.equal(p.getForceMovement(),null);assert.equal(p.animations.at(-1),core.Animation.DEFAULT_RESET_ANIMATION.getId());assert.equal(area.pushing,false);
    h.hooks.onPlayerLogout[0]({player:p});
  }
});
test('mirror exactmove is released on logout and area destruction without clearing another movement',()=>{
  for(const cancel of ['logout','destroy','replacement']){
    const h=harness('MisthalinMystery'),p=player(),area=island(h,p,110);
    startFight(h,p,area);
    const mirror=area.actors.get(7436);p.moveTo(new core.Location(1622,4827,0));
    h.npcActions.get('<col=00ffff>Mirror</col>').Push({player:p,npc:mirror});
    const replacement={};
    if(cancel==='replacement')p.setForceMovement(replacement);
    if(cancel==='destroy')area.destroy();else h.hooks.onPlayerLogout[0]({player:p});
    h.tick(2);assert.equal(p.getForceMovement(),cancel==='replacement'?replacement:null);assert.equal(area.pushing,false);
  }
});
test('mirror pushes retain their direction and encoded knife routes use captured heights and wardrobe endpoints', (t) => {
  const wardrobes = [[1622,4834,1],[1627,4831,2],[1624,4825,3],[1619,4828,0]];
  const destinations = [[1622,4831],[1624,4831],[1624,4830],[1623,4828]];
  let choice = 0;
  t.mock.method(Math, 'random', () => (choice + 0.5) / 4);
  for (choice = 0; choice < 4; choice++) {
    const h=harness('MisthalinMystery'),p=player(),area=island(h,p,110),sent=[];
    const sender=new PacketSender({getSession:()=>({sendClientPacket:packet=>{sent.push(packet);return true;}})});
    const packets=p.getPacketSender();
    packets.sendProjectile=(...args)=>sender.sendProjectile(...args);
    packets.sendGraphic=(...args)=>sender.sendGraphic(...args);
    startFight(h,p,area);
    assert.equal(sent.length,0,'no warning under the intro camera');
    h.tick(9);assert.equal(sent.length,0);
    h.tick(1);
    const warning=sent[0].subarray(-11),where=wardrobes[choice];
    assert.equal(warning.readUInt16BE(0),483);
    assert.deepEqual([warning.readUInt16BE(3),warning.readUInt16BE(5),warning[8]],[where[0],where[1],1]);
    const [x,y]=destinations[choice],dx=Math.sign(where[0]-x),dy=Math.sign(where[1]-y);
    const mirror=area.actors.get(7436);
    mirror.moveTo(new core.Location(x-dx,y-dy,0));p.moveTo(new core.Location(x-2*dx,y-2*dy,0));
    h.npcActions.get('<col=00ffff>Mirror</col>').Push({player:p,npc:mirror});h.tick(2);
    assert.equal(mirror.direction,core.Direction.fromDeltas(dx,dy));
    assert.ok(mirror.facing.equals(new core.Location(x+dx,y+dy,0)));
    h.tick(12);
    const outward=sent[1].subarray(-29),returned=sent[2].subarray(-29);
    for(const packet of [outward,returned]){
      assert.equal(packet.readUInt16BE(0),214);
      assert.equal(packet.readUInt16BE(7),163,'native V2 start height is not multiplied twice');
      assert.equal(packet.readUInt16BE(14),146);
    }
    const endpoints=packet=>[packet.readUInt16BE(2),packet.readUInt16BE(4),packet.readUInt16BE(9),packet.readUInt16BE(11)];
    assert.deepEqual(endpoints(outward),[where[0],where[1],x,y]);
    assert.deepEqual(endpoints(returned),[x,y,where[0],where[1]]);
    assert.equal(outward.readUInt16BE(19),41);assert.equal(returned.readUInt16BE(19),82);
    h.hooks.onPlayerLogout[0]({player:p});
  }
});
test('colored door handover consumes its own key when old keys have been recovered',()=>{
  const h=harness('MisthalinMystery'),p=player();h.quest.setStage(p,80);p.items.set(I.RUBY_KEY_2,1);p.items.set(I.EMERALD_KEY_2,1);
  const obstacle=require('../plugins/skills/agility/ObstacleRunner.Agility'),run=obstacle.run;obstacle.run=noop;
  try{object(h,p,core.ObjectIdentifiers.DOOR_559,1633,4833);h.continueUntil(p,()=>h.quest.getStage(p)===85);}finally{obstacle.run=run;}
  assert.equal(p.items.get(I.EMERALD_KEY_2),0);assert.equal(p.items.get(I.RUBY_KEY_2),1);
  assert.ok(p.messages.includes('You use the emerald key to unlock the door.'), p.messages.join(' | '));
  assert.ok(sounds(p).includes(2419),'the gem key\'s unlock sound (rsprox 1001334, 4885)');
});
test('coloured doors name the key that opens them',()=>{
  const doors=[[core.ObjectIdentifiers.DOOR_558,I.RUBY_KEY_2,45,50,'ruby'],[core.ObjectIdentifiers.DOOR_559,I.EMERALD_KEY_2,80,85,'emerald'],[core.ObjectIdentifiers.DOOR_561,I.SAPPHIRE_KEY_2,105,110,'sapphire']];
  const obstacle=require('../plugins/skills/agility/ObstacleRunner.Agility'),run=obstacle.run;obstacle.run=noop;
  try{
    for(const [door,key,stage,next,name] of doors){
      const h=harness('MisthalinMystery'),p=player();h.quest.setStage(p,stage);p.items.set(key,1);
      object(h,p,door);h.continueUntil(p,()=>h.quest.getStage(p)===next);
      assert.equal(p.items.get(key),0);
      assert.ok(p.messages.includes(`You use the ${name} key to unlock the door.`), p.messages.join(' | '));
      assert.equal(p.messages.some(text=>text.includes('[ruby/emerald/sapphire]')),false);
    }
  }finally{obstacle.run=run;}
});
test('talking to Hewey or Abigale after the reveal does not replay it',()=>{
  const h=harness('MisthalinMystery'),p=player();h.quest.setStage(p,135);
  const variant=h.hooks.onNpcDialogueVariant.map(fn=>fn({player:p,npcId:N.HEWEY_2})).find(Boolean);
  assert.equal(variant??null,null);
  assert.equal(h.hooks.onNpcDialogueVariant.map(fn=>fn({player:p,npcId:N.ABIGALE})).find(Boolean)??null,null);
  assert.equal(h.npcActions.get('Hewey')['Talk-to']({player:p,npcId:N.HEWEY_2}),true);
  assert.equal(h.npcActions.get('Abigale')['Talk-to']({player:p,npcId:N.ABIGALE}),true);
  assert.equal(p.manager.getCurrent() ?? null, null);
  h.quest.setStage(p,10);
  assert.equal(h.hooks.onNpcDialogueVariant.map(fn=>fn({player:p,npcId:N.HEWEY})).find(Boolean),'starting-out-talking-to-abigale-or-hewey-talking-to-abigale-or-hewey-again');
  assert.equal(h.npcActions.get('Hewey')['Talk-to']({player:p,npcId:N.HEWEY}),false);
});
test('leaving and re-entering the private island replaces Mandy and cancels owned tasks',()=>{
  const h=harness('MisthalinMystery'),p=player(),area=island(h,p,130),old=h.npcs.find(n=>n.id===N.MANDY_2);area.leave(p,false);assert.equal(old.removed,true);assert.equal(area.isDestroyed(),true);
  h.hooks.onPlayerLogin.at(-1)({player:p});const current=h.npcs.filter(n=>n.id===N.MANDY_2&&!n.removed);assert.equal(current.length,1);assert.notEqual(current[0],old);assert.equal(current[0].getArea(),p.getArea());
});
test('Mandy needs three slots and awards ruby, emerald, sapphire once with the captured scroll rows',()=>{
  const h=harness('MisthalinMystery'),p=player();island(h,p,130);p.free=2;h.talk(p,N.MANDY_2);h.continueUntil(p,()=>!p.manager.getCurrent());assert.equal(h.quest.getStage(p),130);assert.ok(p.text.includes('another space'));assert.equal(p.xp.length,0);
  p.free=3;h.talk(p,N.MANDY_2);h.continueUntil(p,()=>h.quest.isComplete(p));assert.deepEqual([...p.items.keys()],[I.UNCUT_RUBY,I.UNCUT_EMERALD,I.UNCUT_SAPPHIRE]);assert.deepEqual(h.quest.otherRewards,['An Uncut Emerald','An Uncut Sapphire']);assert.equal(h.quest.scrollItemId,I.KILLERS_KNIFE_2);
  h.talk(p,N.MANDY_2);h.continueUntil(p,()=>!p.manager.getCurrent());assert.equal(p.xp.length,1);assert.equal(p.attrs.get('quest.points'),1);
});
test('leaving the explosives room at the door tile triggers the captured four-tick explosion',()=>{
  const h=harness('MisthalinMystery'),p=player(),area=island(h,p,60);p.moveTo(new core.Location(1641,4828,0));area.process(p);h.tick(5);assert.equal(h.quest.getStage(p),60);
  p.moveTo(new core.Location(1640,4828,0));area.process(p);h.tick(3);assert.equal(h.quest.getStage(p),60);assert.equal(p.blocked,true);h.tick(1);assert.equal(h.quest.getStage(p),65);assert.ok(p.log.some(row=>row[0]==='sendSoundEffect'&&row[1]===1487));h.tick(1);assert.equal(p.blocked,false);
});

test('native door models open on the walk tick, restore after two ticks, and stay private on both sides',()=>{
  const obstacle=require('../plugins/skills/agility/ObstacleRunner.Agility'),run=obstacle.run;
  const rows=[[30110,1636,4824,1,11446,1636,4825,0],[30111,1637,4824,1,11447,1637,4825,2],[30116,1640,4828,2,34650,1641,4828,3],[30117,1633,4837,0,34651,1632,4837,1]];
  try{
    for(const row of rows)for(const side of [0,1]){
      const [id,x,y,face,openId,ox,oy,oface]=row,h=harness('MisthalinMystery'),p=player(),area=island(h,p,130),removed=[];
      h.api.core.ObjectManager.deregister=(object)=>removed.push(object);
      const [dx,dy]=[[-1,0],[0,1],[1,0],[0,-1]][face];
      p.moveTo(new core.Location(x+dx*side,y+dy*side,0));
      let steps,finish;
      obstacle.run=(event,value,options)=>{steps=value;finish=options.onFinish;};
      const event={player:p,objectId:id,definition:{id},object:new core.GameObject(id,new core.Location(x,y,0),0,face)};
      h.hooks.onObjectInteraction[0](event);
      assert.equal(h.objects.length,0);
      assert.deepEqual(steps[0],{wait:1});
      assert.deepEqual(steps.at(-1),{walk:[[x+dx*(1-side),y+dy*(1-side)]]});
      steps[1].run();
      const opens=h.objects.filter(o=>o.getId()===openId);
      assert.equal(opens.length,1);
      assert.deepEqual([opens[0].getLocation().x,opens[0].getLocation().y,opens[0].getFace()],[ox,oy,oface]);
      assert.ok(h.objects.every(o=>o.getPrivateArea()===area));
      assert.equal(p.log.filter(row=>row[0]==='sendSoundEffect'&&row[1]===56).length,1);
      const count=id===30110||id===30111?2:1;
      assert.equal(h.objects.filter(o=>o.getId()===38848).length,count);
      h.tick(1);assert.equal(removed.length,0);
      h.tick(1);assert.equal(removed.length,count);
      assert.equal(h.objects.filter(o=>o.getId()===id).length,1);
      finish(false);assert.equal(removed.length,count,'late cancellation cannot restore twice');
    }
  }finally{obstacle.run=run;}
});
test('door cancellation restores once, logout cancels restoration, and other quest door callers keep their walk',()=>{
  const obstacle=require('../plugins/skills/agility/ObstacleRunner.Agility'),run=obstacle.run;
  try{
    for(const cancel of [true,false]){
      const h=harness('MisthalinMystery'),p=player(),area=island(h,p,130),removed=[];
      h.api.core.ObjectManager.deregister=o=>removed.push(o);
      let steps,finish;obstacle.run=(event,value,options)=>{steps=value;finish=options.onFinish;};
      p.moveTo(new core.Location(1640,4828,0));
      h.hooks.onObjectInteraction[0]({player:p,objectId:30116,definition:{id:30116},object:new core.GameObject(30116,new core.Location(1640,4828,0),0,2)});
      steps[1].run();assert.equal(h.objects.length,2);
      if(cancel){
        finish(false);assert.equal(removed.length,1);h.tick(1);
        steps[1].run();assert.equal(h.objects.length,5);
        h.tick(1);assert.equal(removed.length,1,'the cancelled timer cannot close a newer crossing');
        h.tick(1);assert.equal(removed.length,2);
      }
      else {h.hooks.onPlayerLogout[0]({player:p});assert.equal(area.isDestroyed(),true);h.tick(3);assert.equal(h.objects.length,2);}
    }
    for(const id of [30112,30118,30119]){
      const h=harness('MisthalinMystery'),p=player();island(h,p,130);p.moveTo(new core.Location(1635,4838,0));
      let steps;obstacle.run=(event,value)=>{steps=value;};
      object(h,p,id,1635,4838);assert.ok(steps.at(-1).walk);steps[1].run();assert.equal(h.objects.length,0);
    }
  }finally{obstacle.run=run;}
});
test('quest journal sends the live lines and blank separators at each captured stage (capture 105338)',()=>{
  const h=harness('MisthalinMystery'),p=player();
  const journal=stage=>{h.quest.setStage(p,stage);return h.quest.buildJournal(p,h.quest);};
  const intro=['<str>I have spoken to Abigale, she and her friends were attacked','<str>on an island just off the coast of Lumbridge swamp.',''];
  const island=['<str>Using the boat in Lumbridge swamp, I found the island where','<str>Abigale and her friends were attacked.',''];
  const intoManor="<col=000080>I need to stop the killer, I'll have to find a way into the manor.";
  assert.equal(h.quest.journalAsSent,true);
  assert.deepEqual(journal(10),[...intro,
    '<col=000080>I agreed to sail to the island in search of the attacker, and',
    '<col=000080>her friends that were left behind. Abigale says the <col=800000>boat<col=000080> she',
    '<col=000080>used to escape can be found on the <col=800000>South-Eastern shore of',
    '<col=800000>Lumbridge swamp<col=000080>.']);
  assert.deepEqual(journal(15),[...intro,...island,intoManor]);
  assert.deepEqual(journal(25),[...intro,...island,
    '<str>I witnessed the killer claim their first victim - Sid - around the','<str>West side of the manor.','',intoManor]);
  const reveal=[...intro,'<str>I found the island where Abigale and her friends were','<str>attacked.','',
    '<str>The killer left me a series of clues to solve, leading me to a','<str>final showdown.','',
    '<str>I confronted the killer, and discovered that it was in fact','<str>Abigale and Hewey working together.',''];
  assert.deepEqual(journal(120),[...reveal,
    '<col=000080>They turned on one another, and Hewey was killed. I should',
    '<col=000080>find a way to <col=800000>take advantage of the situation<col=000080>.']);
  const rescued=[...reveal,'<str>With help from Mandy, one of the apparent victims, I','<str>defeated the killers.'];
  assert.deepEqual(journal(130),[...rescued,'',
    '<col=000080>Mandy left to tend to her wounds, I should meet her outside','<col=000080>the manor.','']);
  assert.deepEqual(journal(135),[...rescued,'<col=ff0000>QUEST COMPLETE!','',
    '<col=000080>I\'ve defeated the killers and been rewarded with some <col=800000>uncut',
    '<col=800000>gems<col=000080>, <col=800000>1 Quest Point<col=000080> and <col=800000>600 Crafting XP<col=000080>.']);
  assert.deepEqual([10,15,25,120,130,135].map(stage=>journal(stage).length),[7,7,10,14,18,18]);
});

// ---- Cutscene presentation (rsprox 1001334) ----
const FADE=(161<<16)|1;
const sounds=p=>p.log.filter(row=>row[0]==='sendSoundEffect').map(row=>row[1]);
const fadeArgs=p=>p.log.filter(row=>row[0]==='sendSubInterface'&&row[1]===FADE).map(row=>row[4].postScripts[0].args.join(','));
test('every cutscene fades to black before the cutscene state, and back in with the camera',()=>{
  // Fade-out at the trigger, cutscene state two ticks later, camera and fade-in a tick after that;
  // the reveal and rescue fade in two ticks later still (rsprox 1001334: 4208/4210/4211, 5336/5338/5341).
  const scenes=[['sid',10,(h,p,area)=>{p.moveTo(new core.Location(1615,4828,0));area.process(p);},3],
    ['tayten',30,(h,p)=>object(h,p,core.ObjectIdentifiers.DOOR_554,1635,4838),3],
    ['lacey',65,(h,p,area)=>{p.moveTo(new core.Location(1631,4849,0));area.process(p);},3],
    ['mandy',85,(h,p)=>object(h,p,core.ObjectIdentifiers.DOOR_560,1630,4840),3],
    ['intro',110,(h,p)=>object(h,p,core.ObjectIdentifiers.DOOR_561,1628,4827),3],
    ['rescue',125,(h,p)=>object(h,p,core.ObjectIdentifiers.DOOR_561,1628,4827),5]];
  for(const [name,stage,start,fadeIn] of scenes){
    const h=harness('MisthalinMystery'),p=player(),area=island(h,p,stage);p.log.length=0;start(h,p,area);
    assert.equal(area.scene,name);assert.equal(p.varbits.get(12393),1,name);assert.deepEqual(fadeArgs(p),['0,255,0,0,50'],name);
    assert.notEqual(p.varbits.get(542),1,name);assert.equal(p.log.some(row=>row[0]==='sendCameraMoveTo'),false,name);
    h.tick(2);assert.equal(p.varbits.get(542),1,name);assert.equal(p.varbits.get(6719),2,name);assert.equal(p.varbits.get(4606),1,name);
    assert.equal(p.varbits.get(18141),1,name);assert.equal(p.configs.get(5589),30,name);assert.equal(p.configs.get(5588),1,name);
    assert.ok(p.log.some(row=>row[0]==='sendHideNpcOps'&&row[1]===true),name);assert.equal(fadeArgs(p).length,1,name);
    h.tick(fadeIn-2);assert.deepEqual(fadeArgs(p),['0,255,0,0,50','0,0,0,255,50'],name);
    assert.ok(p.log.some(row=>row[0]==='sendCameraMoveTo'),name);
  }
});
test('a scene ends behind a fade: camera reset and tabs back two ticks in, the player free two ticks later',()=>{
  const h=harness('MisthalinMystery'),p=player(),area=island(h,p,10);p.moveTo(new core.Location(1615,4828,0));area.process(p);
  h.continueUntil(p,()=>area.scene===null,140);p.log.length=0;
  // Sid's last line was just continued: fade-out next tick, reset at +3, released at +5 (rsprox 1001334, 4305-4309).
  h.tick(1);assert.deepEqual(fadeArgs(p),['0,255,0,0,50']);assert.equal(p.varbits.get(542),1);
  h.tick(2);assert.equal(p.varbits.get(542),0);assert.equal(p.varbits.get(6719),0);assert.equal(p.varbits.get(4606),0);assert.equal(p.varbits.get(18141),0);assert.equal(p.configs.get(5589),0);
  assert.equal(p.log.filter(row=>row[0]==='sendCameraReset').length,2);assert.deepEqual(fadeArgs(p),['0,255,0,0,50','0,0,0,255,50']);
  assert.ok(p.log.some(row=>row[0]==='sendHideNpcOps'&&row[1]===false));assert.equal(p.blocked,true);assert.equal(p.varbits.get(12393),1);
  const click={player:p,handled:false};h.emit('player:world-input',click);assert.equal(click.handled,true,'still held behind the fade');
  h.tick(2);assert.equal(p.blocked,false);assert.equal(p.varbits.get(12393),0);assert.deepEqual(p.log.filter(row=>row[0]==='closeSubInterface'&&row[1]===FADE).length,1);
});
test('Sid dances, and the stab, transformation and collapse have their sounds',()=>{
  const h=harness('MisthalinMystery'),p=player(),area=island(h,p,10);p.moveTo(new core.Location(1615,4828,0));area.process(p);
  const sid=area.actors.get(N.SID);h.continueUntil(p,()=>area.scene===null,140);assert.deepEqual(sid.animations,[866,866,836]);
  assert.deepEqual(sounds(p),[2522,3382,512,3382],'stab, Sid turning woozy, his collapse, his last groan');
});
test('Mandy is drawn out by noises and ambushed by a killer who only then leaves the hall wardrobe',()=>{
  const h=harness('MisthalinMystery'),p=player(),area=island(h,p,85);object(h,p,core.ObjectIdentifiers.DOOR_560,1630,4840);
  h.tick(3);assert.equal(area.actors.has(N.KILLER),false,'no killer in sight at the start');const intruder=area.actors.get(7639);
  const said=[];h.continueUntil(p,()=>{if(intruder.said&&said.at(-1)!==intruder.said)said.push(intruder.said);return p.text==='Ok, well, here I go!';});
  assert.deepEqual(said,['*shuffle*','*rustle*','*scratch*']);assert.deepEqual(sounds(p),[2073,2074,1940]);
  const mandy=area.actors.get(N.MANDY);p.manager.advance();h.tick(8);assert.ok(mandy.getLocation().equals(new core.Location(1627,4836,0)),'out through the kitchen door');
  assert.ok(sounds(p).includes(62));h.continueUntil(p,()=>p.text==='Phew, that was lucky!');assert.ok(mandy.getLocation().equals(new core.Location(1626,4840,0)));assert.ok(sounds(p).includes(60));
  p.manager.advance();h.tick(2);const killer=area.actors.get(N.KILLER);assert.ok(killer.getLocation().equals(new core.Location(1628,4838,0)));
  assert.equal(h.objects.at(-1).getId(),core.ObjectIdentifiers.WARDROBE_2);
  h.tick(8);assert.deepEqual(killer.animations,[7328]);assert.deepEqual(mandy.animations,[]);h.tick(2);assert.equal(p.text,'No...why...me...');
  p.manager.advance();h.tick(1);assert.deepEqual(mandy.animations,[836]);
  h.continueUntil(p,()=>/Another note/.test(p.text));assert.equal(killer.removed,true);assert.deepEqual(killer.animations,[7328,827,545,828]);
  assert.deepEqual(sounds(p).slice(-6),[56,2522,660,512,1412,56]);
});
test('Lacey is held from the north, stabbed after a pause, and the killer walks off west with the note',()=>{
  for(const answer of ['Lord Drakan','Count Draynor']){
    const h=harness('MisthalinMystery'),p=player(),area=island(h,p,65);p.moveTo(new core.Location(1631,4849,0));area.process(p);
    h.tick(3);const killer=area.actors.get(N.KILLER),lacey=area.actors.get(N.LACEY);assert.ok(killer.getLocation().equals(new core.Location(1629,4851,0)));
    continueToMenu(h,p);h.choose(p,answer);h.continueUntil(p,()=>p.text.startsWith("This game didn't involve you"));
    p.manager.advance();h.tick(1);assert.deepEqual(killer.animations,[],answer);h.tick(1);assert.deepEqual(killer.animations,[7328],answer);
    h.tick(2);assert.equal(p.text,'Gargle...urgh...',answer);p.manager.advance();assert.deepEqual(lacey.animations,[836]);
    h.tick(9);assert.equal(h.quest.getStage(p),70);assert.deepEqual(killer.animations,[7328,5006]);
    h.tick(16);assert.equal(killer.removed,true);assert.ok(killer.getLocation().equals(new core.Location(1620,4851,0)));assert.match(p.text,/That monster!/);
    assert.equal(p.log.filter(row=>row[0]==='text'&&row[2]==='Please, stop this, just let me go!').length,1,'the scene does not replay from its start');
  }
});
test('the killer steps out to meet the player and leaves into the north wardrobe before the fight',()=>{
  const h=harness('MisthalinMystery'),p=player(),area=island(h,p,110);object(h,p,core.ObjectIdentifiers.DOOR_561,1628,4827);
  h.continueUntil(p,()=>p.text==='Show yourself you coward!');assert.equal(area.actors.has(N.KILLER),false);p.manager.advance();
  const killer=area.actors.get(N.KILLER);assert.ok(killer.getLocation().equals(new core.Location(1626,4831,0)));assert.deepEqual(sounds(p),[56]);
  h.tick(7);assert.ok(killer.getLocation().equals(new core.Location(1623,4831,0)));
  h.continueUntil(p,()=>/end of the line for you/.test(p.text));p.manager.advance();
  h.tick(7);assert.ok(killer.getLocation().equals(new core.Location(1622,4833,0)));assert.deepEqual(killer.animations,[545,828]);assert.equal(h.quest.getStage(p),110);
  h.tick(1);assert.equal(killer.removed,true);h.tick(1);assert.equal(h.quest.getStage(p),111);assert.equal(area.fighting,false);
  h.tick(2);assert.equal(area.fighting,true);assert.ok(area.actors.has(7639));
});
test('the reveal: the killer tumbles out, is unmasked by hand, Hewey walks up and bows, and dies by her stab',()=>{
  const h=harness('MisthalinMystery'),p=player(),area=island(h,p,115);object(h,p,core.ObjectIdentifiers.DOOR_561,1628,4827);
  h.tick(8);const abigale=area.actors.get(N.KILLER);assert.ok(abigale.getLocation().equals(new core.Location(1622,4833,0)));assert.deepEqual(abigale.animations,[767]);
  assert.deepEqual(sounds(p),[56,3579]);h.continueUntil(p,()=>/underestimated you/.test(p.text));p.manager.advance();h.tick(4);
  assert.ok(abigale.getLocation().equals(new core.Location(1623,4831,0)));
  h.continueUntil(p,()=>/see who you really are/.test(p.text));p.manager.advance();h.continueUntil(p,()=>abigale.transform===N.ABIGALE_2);assert.deepEqual(p.animations.slice(-1),[3621]);
  h.continueUntil(p,()=>p.text==='Of course, my love.');const hewey=area.actors.get(N.KILLER_2);assert.ok(hewey.getLocation().equals(new core.Location(1624,4831,0)));
  p.manager.advance();h.tick(3);assert.deepEqual(hewey.animations,[7331,5312]);assert.equal(hewey.transform,N.HEWEY_2);
  h.continueUntil(p,()=>p.text==='No...my love...');assert.deepEqual(sounds(p).slice(-2),[2522,513]);
  const knives=()=>h.ground.filter(args=>args[1].getId()===I.KILLERS_KNIFE_2).length;
  assert.equal(knives(),0);p.manager.advance();h.tick(1);assert.deepEqual(hewey.animations,[7331,5312,836]);h.tick(1);assert.equal(knives(),0);h.tick(1);assert.equal(knives(),1);
});
test('the rescue leaves the knife behind with a game message once the player is free again',()=>{
  const h=harness('MisthalinMystery'),p=player(),area=island(h,p,125);p.weapon=I.KILLERS_KNIFE_2;object(h,p,core.ObjectIdentifiers.DOOR_561,1628,4827);
  h.continueUntil(p,()=>/wait outside the house/.test(p.text));p.manager.advance();assert.equal(p.weapon,null);assert.equal(h.quest.getStage(p),130);
  h.tick(4);assert.equal(p.messages.includes("You decide it's wise to leave the murder weapon behind."),false);assert.equal(p.blocked,false);
  h.tick(1);assert.ok(p.messages.includes("You decide it's wise to leave the murder weapon behind."));assert.ok(p.getLocation().equals(new core.Location(1628,4829,0)));
});

// ---- Manor handlers (rsprox 1001334) ----
function useOn(h,p,itemId,id,x=1647,y=4841,itemSlot){
  const event={player:p,itemId,itemSlot,objectId:id,definition:{id},location:{x,y,z:0},object:new core.GameObject(id,new core.Location(x,y,0),10,0)};
  h.hooks.onItemOnObject[0](event);return event;
}
test('the piano marks a note only when it is the next one in DEAD, and clears the marks once the wrong attempt is answered',()=>{
  const h=harness('MisthalinMystery'),p=player();h.quest.setStage(p,75);object(h,p,core.ObjectIdentifiers.PIANO_9);
  const press=child=>h.hooks.onInterfaceActionButton.at(-1)({player:p,buttonId:(554<<16)|child});
  const marks=()=>[4044,4045,4046,4047,4048].map(id=>p.varbits.get(id)??0);
  press(20);assert.deepEqual(marks(),[0,0,0,0,0],'C first is no part of the order');press(21);press(22);assert.deepEqual(marks(),[1,1,0,0,3]);
  press(23);assert.deepEqual(marks(),[1,1,0,0,3],'held while the player reads the line');assert.match(p.text,/I don't think that's right/);
  p.manager.advance();assert.deepEqual(marks(),[0,0,0,0,0]);
  assert.deepEqual(sounds(p),[3696,3698,3700,3702]);
  object(h,p,core.ObjectIdentifiers.PIANO_9);for(const child of [24,25,26,27])press(child);assert.deepEqual(sounds(p).slice(-4),[3704,3692,3694,3697]);assert.deepEqual(marks(),[0,0,0,0,0]);
  p.manager.advance();object(h,p,core.ObjectIdentifiers.PIANO_9);press(21);press(22);press(25);assert.deepEqual(marks(),[1,1,1,0,7]);press(28);
  assert.equal(h.quest.getStage(p),80);assert.deepEqual(marks(),[0,0,0,0,0]);
  // Solved: Play opens the keyboard again, only Search finds the key (rsprox 1001334, 4882 and 4887).
  const opens=()=>p.log.filter(row=>row[0]==='sendInterface'&&row[1]===554).length,before=opens();
  const event={player:p,objectId:core.ObjectIdentifiers.PIANO_9,definition:{id:core.ObjectIdentifiers.PIANO_9},location:{x:1647,y:4841,z:0},object:new core.GameObject(core.ObjectIdentifiers.PIANO_9,new core.Location(1647,4841,0),10,0),option:'play'};
  h.hooks.onObjectInteraction[0](event);assert.equal(opens(),before+1);assert.equal(p.items.get(I.EMERALD_KEY_2),undefined);
});
test('the gem panel marks a switch only in order and clears its marks as the wrong order is answered',()=>{
  const h=harness('MisthalinMystery'),p=player();h.quest.setStage(p,100);searchPanel(h,p);
  const press=child=>h.hooks.onInterfaceActionButton.at(-1)({player:p,buttonId:(555<<16)|child});
  const marks=()=>[4051,4052,4053,4054,4055,4056,4057].map(id=>p.varbits.get(id)??0);
  for(const child of [3,15,7,19,11,23])press(child);assert.deepEqual(marks(),[1,0,0,0,0,0,1],'only the sapphire was in order');
  p.manager.advance();assert.deepEqual(marks(),[0,0,0,0,0,0,0]);
});
test('a locked door rattles and says so in a message box',()=>{
  const h=harness('MisthalinMystery'),p=player();island(h,p,40);object(h,p,core.ObjectIdentifiers.DOOR_560,1630,4840);
  assert.deepEqual(sounds(p),[2402]);assert.equal(p.text,'The door is securely locked.');assert.equal(p.messages.length,0);
});
test('the shelves\' tinderbox comes after the reach and its sound',()=>{
  const h=harness('MisthalinMystery'),p=player();island(h,p,45);
  object(h,p,core.ObjectIdentifiers.SHELVES_92,1646,4826);assert.deepEqual(p.animations,[]);
  h.tick(1);assert.ok(p.animations.includes(832));assert.ok(sounds(p).includes(2581));assert.equal(p.items.get(I.TINDERBOX)??0,0,'the tinderbox comes a tick later');
  h.tick(2);assert.equal(p.items.get(I.TINDERBOX),1);
});
test('lighting the fuse takes three ticks before the stage and the player\'s line',()=>{
  const h=harness('MisthalinMystery'),p=player();island(h,p,55);
  useOn(h,p,I.TINDERBOX,core.ObjectIdentifiers.BARREL_139,1646,4829);
  assert.ok(p.messages.includes('You attempt to light the fuse...'));assert.deepEqual(p.animations,[733]);assert.equal(h.quest.getStage(p),55);
  assert.equal(p.blocked,true,'held through the catch');assert.equal(p.varbits.get(12393),1,'busy from the attempt (4562)');
  h.tick(2);assert.equal(h.quest.getStage(p),55);h.tick(1);assert.equal(h.quest.getStage(p),60);assert.match(p.text,/The fuse is lit/);
  assert.equal(p.blocked,false);assert.equal(p.varbits.get(12393),0);
  // Gone from the manor before the fuse catches: nothing lights and no line opens elsewhere.
  const h2=harness('MisthalinMystery'),q=player(),area=island(h2,q,55);
  useOn(h2,q,I.TINDERBOX,core.ObjectIdentifiers.BARREL_139,1646,4829);h2.tick(1);area.leave(q,false);q.text='';h2.tick(3);
  assert.equal(h2.quest.getStage(q),55);assert.equal(q.text,'');assert.equal(q.blocked,false);
});
// rsprox.com 1e4dc952 t573-575 uses slot 4. A second bucket checks which one is spent.
test('the barrel uses the selected bucket and then shows the live fallback message',()=>{
  const h=harness('MisthalinMystery'),p=player();island(h,p,20);
  const inventory = new Inventory(p);
  p.getInventory = () => inventory;
  inventory.setItem(0, new core.Item(I.BUCKET, 1));
  for (let slot = 1; slot < 4; slot++) inventory.setItem(slot, new core.Item(I.LOGS, 1));
  inventory.setItem(4, new core.Item(I.BUCKET, 1));
  useOn(h,p,I.BUCKET,core.ObjectIdentifiers.A_BARREL_OF_RAINWATER_2,1615,4829,4);
  assert.equal(inventory.forSlot(4).getId(), I.BUCKET_OF_WATER);
  assert.equal(inventory.forSlot(0).getId(), I.BUCKET);
  assert.equal(p.text,'You fill the bucket from the barrel.');assert.ok(p.animations.includes(832));assert.equal(h.quest.getStage(p),25);
  assert.equal(p.messages.includes('Nothing interesting happens.'),false);p.manager.advance();assert.ok(p.messages.includes('Nothing interesting happens.'));
});
test('a stale barrel click cannot spend another bucket or advance the quest', () => {
  const h = harness('MisthalinMystery'), p = player();
  island(h, p, 20);
  const inventory = new Inventory(p);
  p.getInventory = () => inventory;
  inventory.setItem(0, new core.Item(I.BUCKET, 1));
  inventory.setItem(4, new core.Item(I.LOGS, 1));
  useOn(h, p, I.BUCKET, core.ObjectIdentifiers.A_BARREL_OF_RAINWATER_2, 1615, 4829, 4);
  assert.equal(inventory.forSlot(0).getId(), I.BUCKET);
  assert.equal(inventory.forSlot(4).getId(), I.LOGS);
  assert.equal(inventory.getAmount(I.BUCKET_OF_WATER), 0);
  assert.equal(h.quest.getStage(p), 20);
  assert.ok(!p.animations.includes(832));
});
test('talking to the dead Hewey after the reveal has the player\'s line',()=>{
  const h=harness('MisthalinMystery'),p=player(),area=island(h,p,120);
  assert.equal(h.npcActions.get('Hewey')['Talk-to']({player:p,npc:area.actors.get(N.HEWEY_2)}),true);
  assert.equal(p.text,"I don't think he's in a very talkative mood.");
});
test('a logout in a scene\'s closing fade, or while the fuse catches, settles on return',()=>{
  for(const at of [0,1,2,3]){
    const h=harness('MisthalinMystery'),p=player(),area=island(h,p,10);p.moveTo(new core.Location(1615,4828,0));area.process(p);
    h.continueUntil(p,()=>area.scene===null,140);h.tick(at);
    const stage=h.quest.getStage(p);h.hooks.onPlayerLogout[0]({player:p});const logs=p.log.length;h.tick(10);
    assert.equal(p.log.length,logs,`nothing more is sent to the old session (logout at +${at})`);
    const back=player();for(const [key,value] of p.attrs)back.attrs.set(key,value);h.hooks.onPlayerLogin.at(-1)({player:back});
    assert.equal(h.quest.getStage(back),stage);assert.ok(stage===10||stage===20,`stage ${stage}`);
    assert.notEqual(back.blocked,true);assert.notEqual(back.varbits.get(542),1);assert.notEqual(back.varbits.get(12393),1);
  }
  const h=harness('MisthalinMystery'),p=player();island(h,p,55);
  useOn(h,p,I.TINDERBOX,core.ObjectIdentifiers.BARREL_139,1646,4829);h.tick(1);h.hooks.onPlayerLogout[0]({player:p});h.tick(5);
  assert.equal(h.quest.getStage(p),55,'the fuse does not light after the player left');
  const back=player();for(const [key,value] of p.attrs)back.attrs.set(key,value);h.hooks.onPlayerLogin.at(-1)({player:back});const area=island(h,back,55);
  useOn(h,back,I.TINDERBOX,core.ObjectIdentifiers.BARREL_139,1646,4829);h.tick(3);assert.equal(h.quest.getStage(back),60);
});
test('the bucket is taken once however often the player clicks it',()=>{
  const h=harness('MisthalinMystery'),p=player();island(h,p,10);
  for(let i=0;i<3;i++){object(h,p,core.ObjectIdentifiers.COL_FF9040_BUCKET_COL,1615,4836);h.tick(1);}
  h.tick(3);assert.equal(p.items.get(I.BUCKET),1);assert.equal(p.messages.filter(m=>m==='You take the bucket.').length,1);
});
test('after each scene the manor is free again: no scene or exit left holding its triggers',()=>{
  const runs=[['sid',10,(h,p,area)=>{p.moveTo(new core.Location(1615,4828,0));area.process(p);}],
    ['tayten',30,(h,p)=>object(h,p,core.ObjectIdentifiers.DOOR_554,1635,4838)],
    ['mandy',85,(h,p)=>object(h,p,core.ObjectIdentifiers.DOOR_560,1630,4840)]];
  for(const [name,stage,start] of runs){
    const h=harness('MisthalinMystery'),p=player(),area=island(h,p,stage);start(h,p,area);
    h.continueUntil(p,()=>area.scene===null&&!p.manager.getCurrent()&&!area.leaving,200);h.tick(10);
    assert.equal(area.scene,null,name);assert.ok(!area.leaving,name);assert.notEqual(p.blocked,true,name);
    const click={player:p,handled:false};h.emit('player:world-input',click);assert.equal(click.handled,false,`${name}: walking works again`);
  }
});
