// From server/: node --test tests/f2p-adventure-parity.test.cjs (after yarn build).
const assert = require('node:assert/strict');
const { test, before } = require('node:test');
const path = require('node:path');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
const { PluginManager } = require('../dist/plugins/PluginManager');
const { DialogueManager } = require('../dist/game/model/dialogues/DialogueManager');
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { NpcDefinitionLoader } = require('../dist/game/definition/loader/impl/NpcDefinitionLoader');
const runtime = require('../plugins/quests/QuestRuntime');
const core = PluginManager.getCoreApi();
const I = core.ItemIdentifiers, N = core.NpcIdentifiers;
let nextIndex = 1;
const noop = () => {};
before(async () => { await CachePipeline.initialize(path.resolve(__dirname, '..')); new NpcDefinitionLoader().load(); });

function harness(name) {
  const hooks = {}, events = {}, tasks = [], npcs = [], removed = [], objects = [], ground = [], clicks = new Map(), itemActions = new Map();
  const objectManager = {register: object => objects.push(object), deregister: object => { const i=objects.indexOf(object); if(i>=0)objects.splice(i,1); }};
  const api = new Proxy({ core: { ...core, World: { ...core.World, getNpcsNear: () => npcs }, TaskManager: {
    submit(task) { task.setRunning(true); tasks.push(task); },
    cancelTasks(key) { tasks.filter(task => task.key === key).forEach(task => task.stop()); },
  }, ObjectManager: { register: noop, deregister: noop } },
    getObjectManager: () => objectManager,
    getItemOnGroundManager: () => ({ registerLocation: (...args) => ground.push(args) }),
    onObjectFirstClick: (ids, fn) => [].concat(ids).forEach(id => clicks.set(id, fn)),
    onItemAction: (name, actions) => { if (typeof name === 'string') itemActions.set(name, { ...(itemActions.get(name) ?? {}), ...actions }); },
    persistAttribute: noop,
    onCustomEvent: (key, fn) => (events[key] ??= []).push(fn),
    emitCustomEvent: (key, event) => (events[key] ?? []).forEach(fn => fn(event)),
    sendMultiChatboxPrompt(p, title, ...pairs) { p.prompt = { title, options: pairs.filter((_, i) => i % 2 === 0), pairs }; return true; },
    spawnNpc(definition) {
      let location = new core.Location(definition.x, definition.y, definition.z), area = null;
      const npc = { ...definition, animations: [], graphics: [], getId: () => definition.id, getIndex: () => npc.index,
        index: nextIndex++, setForceMovement: movement => {p.forceMovement=movement;}, getLocation: () => location, moveTo: to => { location = to; },
        getArea: () => area, setArea: value => { area = value; }, isNpc: () => true, isPlayer: () => false, getAsNpc: () => npc,
        isRegistered: () => !npc.removed, setPositionToFace: noop, forceChat: text => { npc.said = text; },
        performAnimation: animation => npc.animations.push(animation.getId()), performGraphic: graphic => npc.graphics.push(graphic.id),
        getMovementQueue: () => ({ addSteps: to => { npc.walkingTo = to; } }),
        setCombatXpMultiplier: value => { npc.multiplier = value; },
        getCombat: () => ({ attack: player => { npc.target = player; } }),
      }; npcs.push(npc); return npc;
    }, removeNpc: npc => { npc.removed = true; removed.push(npc); },
  }, { get: (target, key) => target[key] ?? ((...args) => (hooks[key] ??= []).push(args.find(x => typeof x === 'function'))) });
  require(`../plugins/quests/quests/${name}.Quest`)(api);
  PluginManager.emitNpcDialogueCondition = event => {
    for (const fn of hooks.onNpcDialogueCondition ?? []) { const answer = fn(event); if (answer !== null && answer !== undefined) return answer; }
    return null;
  };
  const h = { api, hooks, events, tasks, npcs, removed, objects, ground, clicks, itemActions, quest: runtime.getRegisteredQuests().at(-1),
    emit: (name, event) => (events[name] ?? []).forEach(fn => fn(event)),
    line(p, npcId, text) { const event = { player: p, npcId, text }; h.emit('npc-dialogue:line', event); return event; },
    action(p, npcId, stepId) { const event = { player: p, npcId, stepId }; h.emit('npc-dialogue:action', event); return event; },
    talk(p, npcId) { const choice = hooks.onNpcDialogueVariant.map(fn => fn({ player: p, npcId })).find(Boolean); assert.ok(choice); runtime.startTranscript(api, p, npcId, choice.page, choice.variant); },
    tick(count) { while (count-- > 0) [...tasks].forEach(task => task.tick()); },
    choose(p, text) { const prompt = p.prompt; assert.ok(prompt, `no menu for ${text}`); const index = prompt.options.findIndex(label => label === text); assert.ok(index >= 0, `missing ${text} in ${prompt.options}`); p.prompt = null; prompt.pairs[index * 2 + 1](); },
    continueUntil(p, predicate, limit = 80) { while (!predicate()) { assert.ok(limit-- > 0, `dialogue stalled at ${p.text}`); assert.ok(p.manager.getCurrent(), `dialogue ended at ${p.text}`); p.manager.advance(); } },
  }; return h;
}
function player() {
  const attrs = new Map(), items = new Map(), configs = new Map(), varbits = new Map(), log = [], xp = [];
  let location = new core.Location(3210, 3220, 0), area = null;
  const inv = { getAmount: id => items.get(id) ?? 0, isFull: () => Boolean(p.full), getFreeSlots: () => p.full ? 0 : 28, contains: id => (items.get(id)??0)>0,
    adds(id, amount) { items.set(id, (items.get(id) ?? 0) + amount); },
    getAddableAmount(item) { return item.getAmount(); },
    add(item) { this.adds(item.getId(), item.getAmount()); },
    get(slot) { return { getId: () => [...items.keys()][slot] }; },
    setItem(slot, item) { this.deleteAtSlot(slot, 1); this.add(item); return this; },
    refreshItems() {},
    deleteAtSlot(slot, amount) { this.deleteNumber(this.get(slot).getId(), amount); },
    deleteNumber(id, amount) { assert.ok((items.get(id) ?? 0) >= amount); items.set(id, items.get(id) - amount); },
  };
  const packet = new Proxy({
    sendConfig(id, value) { configs.set(id, value); return packet; }, sendVarbit(id, value) { varbits.set(id, value); return packet; },
    sendString(text, uid) { if ([6,3,2].some(child => [217,231,229,193].some(group => uid === (group << 16 | child)))) p.text = text; log.push(['text',uid,text]); return packet; },
    sendInterface(id) { p.interfaceId = id; log.push(['sendInterface', id]); return packet; },
    sendInterfaceRemoval() { p.manager.reset(); p.prompt = null; p.interfaceId = -1; return packet; },
  }, { get: (t, key) => t[key] ?? ((...args) => { log.push([key, ...args]); return packet; }) });
  const p = { attrs, items, configs, varbits, log, xp, messages: [], animations: [], prompt: null, text: '', index: nextIndex++,
    getAttribute: key => attrs.get(key), setAttribute: (key, value) => attrs.set(key, value), getInventory: () => inv,
    getBanks: () => [{ getAmount: id => p.bank?.get(id) ?? 0 }], getEquipment: () => ({ get: () => p.amulet ? { getId: () => p.amulet } : null, getItems: () => [] }),
    getPacketSender: () => packet, getInterfaceId: () => p.interfaceId ?? -1, getDialogueManager: () => p.manager, getUpdateFlag: () => ({ flag: noop }),
    getSkillManager: () => ({ addExperiences: (skill, amount) => xp.push([skill.getIndex(),amount]), getCombatLevel: () => p.combat ?? 3, getCurrentLevel: () => p.magic ?? 99 }),
    getMovementQueue: () => ({ reset() { return this; }, setBlockMovement(value) { p.blocked = value; return this; } }),
    setUntargetable: value => { p.untargetable = value; }, setForceMovement: movement => {p.forceMovement=movement;}, getForceMovement: () => p.forceMovement ?? null, getLocation: () => location, moveTo: to => { location = to; },
    getArea: () => area, getPrivateArea: () => area, setArea: value => { area = value; }, getIndex: () => p.index,
    isPlayer: () => true, isNpc: () => false, getAsPlayer: () => p, isRegistered: () => true,
    getCombat: () => ({getHitQueue:()=>({addPendingDamage: damage=>{p.damage=damage;}})}),
    getUsername: () => 'Parity', getDisplayName: () => 'Parity', getAppearance: () => ({ isMale: () => true }), setPositionToFace: noop, forceChat: noop,
    performAnimation: a => p.animations.push(a.getId()), sendMessage: text => p.messages.push(text),
  }; p.manager = new DialogueManager(p); return require("./side-tabs-stand-in.cjs")(p);
}
const continueToMenu = (h,p) => h.continueUntil(p, () => Boolean(p.prompt));

test('Ernest takes the parts, transforms privately over nine ticks, then rewards after the final reply', () => {
  const h=harness('ErnestTheChicken'),p=player();p.moveTo(new core.Location(3110,3366,2));h.quest.setStage(p,2);
  for(const id of [I.PRESSURE_GAUGE,I.RUBBER_TUBE,I.OIL_CAN])p.items.set(id,1);
  h.talk(p,N.PROFESSOR_ODDENSTEIN);
  h.continueUntil(p,()=>p.text==="Let's get this fixed then.");
  assert.equal(p.varbits.get(19655),1);for(const id of [I.PRESSURE_GAUGE,I.RUBBER_TUBE,I.OIL_CAN])assert.equal(p.items.get(id),0);
  p.manager.advance();assert.equal(h.quest.getStage(p),2);assert.equal(p.blocked,true);assert.ok(p.getArea());
  h.tick(8);assert.equal(p.attrs.get('ernest-the-chicken:transformed'),undefined);assert.equal(p.items.get(I.COINS),undefined);
  h.tick(1);assert.equal(p.attrs.get('ernest-the-chicken:transformed'),1);assert.equal(p.configs.get(32),3);assert.match(p.text,/Thank you, sir/);
  assert.equal(h.quest.getStage(p),2);assert.equal(p.items.get(I.COINS),undefined);
  h.continueUntil(p,()=>h.quest.isComplete(p));assert.equal(p.items.get(I.COINS),500);assert.equal(p.attrs.get('quest.points'),4);assert.equal(p.getArea(),null);
  assert.deepEqual(h.npcs.map(npc=>npc.id),[N.PROFESSOR_ODDENSTEIN,2831,6142]);
  assert.equal(p.log.filter(row => /sendCamera(MoveTo|LookAt)/.test(row[0])).length, 0, 'Ernest has no directed cameras in the captured route');
});

test('Ernest compost and poisoned fountain wait for the captured results; relog cancels pending messages', () => {
  const h=harness('ErnestTheChicken'),p=player();p.items.set(I.SPADE,1);
  const interact=event=>(h.hooks.onObjectInteraction??[]).forEach(fn=>fn({...event, clickType:1, definition:{getInteractions:()=>[event.option]}}));
  interact({player:p,objectId:core.ObjectIdentifiers.COMPOST_HEAP,option:'Search',location:{x:3087,y:3378,z:0}});
  assert.equal(p.items.get(I.KEY),undefined);h.tick(2);assert.equal(p.items.get(I.KEY),undefined);h.tick(1);assert.equal(p.items.get(I.KEY),1);
  p.items.set(I.POISONED_FISH_FOOD,1);
  h.hooks.onItemOnObject[0]({player:p,itemId:I.POISONED_FISH_FOOD,itemSlot:[...p.items.keys()].indexOf(I.POISONED_FISH_FOOD),objectId:core.ObjectIdentifiers.FOUNTAIN});
  assert.equal(p.items.get(I.POISONED_FISH_FOOD),0);h.tick(4);assert.ok(!p.messages.some(t=>t.includes('float to')));h.tick(1);assert.match(p.messages.at(-1),/float to/);
  interact({player:p,objectId:core.ObjectIdentifiers.FOUNTAIN,option:'Search'});h.tick(1);assert.match(p.text,/pressure gauge/);p.manager.advance();assert.equal(p.text,'... and a lot of dead fish.');assert.equal(p.items.get(I.PRESSURE_GAUGE),undefined);p.manager.advance();assert.equal(p.items.get(I.PRESSURE_GAUGE),1);
  p.items.set(I.FISH_FOOD,1);h.hooks.onItemOnObject[0]({player:p,itemId:I.FISH_FOOD,itemSlot:[...p.items.keys()].indexOf(I.FISH_FOOD),objectId:core.ObjectIdentifiers.FOUNTAIN});
  h.hooks.onPlayerLogout[0]({player:p});const count=p.messages.length;h.tick(5);assert.equal(p.messages.length,count);
});

test('Dragon Slayer dialogue selection is read-only; challenge and purchase advance on the recorded NPC lines', () => {
  const h=harness('DragonSlayer'),p=player();h.quest.setStage(p,1);
  h.hooks.onNpcDialogueVariant[0]({player:p,npcId:N.OZIACH});assert.equal(h.quest.getStage(p),1);
  h.line(p,N.OZIACH,"Go talk to the Guildmaster in the Champions' Guild.").before();assert.equal(h.quest.getStage(p),2);assert.equal(p.varbits.get(3742),1);
  p.items.set(I.COINS,2000);const offer=h.line(p,N.KLARENSE,"Okey-dokey! She's all yours!");assert.equal(p.items.get(I.COINS),2000);offer.before();assert.equal(p.items.get(I.COINS),0);assert.equal(h.quest.getStage(p),3);
  h.action(p,N.OZIACH,'0KEI_n');assert.equal(h.quest.getStage(p),3,'completion cannot bypass killing Elvarg');
});

test('Oracle recites two four-line verses and unlocks the riddle on the first reply', () => {
  const h = harness('DragonSlayer'), p = player();
  h.quest.setStage(p, 2);
  p.attrs.set('dragon-slayer:instructions', 0);
  const question = 'I seek a piece of the map to the island of Crandor.';
  const first = "The map's behind a door below,<br>but entering is rather tough.<br>This is what you need to know:<br>You must use the following stuff.";
  const second = "First, a drink used by a mage.<br>Next, some worm string, changed to sheet.<br>Then, a small crustacean cage.<br>Last, a bowl that's not seen heat.";
  h.talk(p, N.ORACLE);
  continueToMenu(h, p);
  h.choose(p, question);
  assert.equal(p.text, question);
  assert.notEqual(p.varbits.get(1832), 1);
  p.manager.advance();
  assert.equal(p.attrs.get('dragon-slayer.oracle'), 2);
  assert.equal(p.varbits.get(1832), 1);
  const pageOne = p.text;
  p.manager.advance();
  assert.deepEqual([pageOne, p.text], [first, second]);
  assert.deepEqual(p.log.filter(([op]) => op === 'sendInterfaceAnimation'), [
    ['sendInterfaceAnimation', (217 << 16) | 2, 588],
    ['sendInterfaceAnimation', (231 << 16) | 2, 591],
    ['sendInterfaceAnimation', (231 << 16) | 2, 591],
  ]);
  assert.deepEqual(p.log.filter(([op, type]) => op === 'sendTypedMessage' && type === core.ChatType.DIALOGUE).map(row => row[2]),
    ['Parity|' + question, 'Oracle|' + first.replaceAll('<br>', ' '), 'Oracle|' + second.replaceAll('<br>', ' ')]);
});

test('Dragon Slayer deposits Oracle offerings individually and repairs ship only with a hammer and two-tick delay', () => {
  const h=harness('DragonSlayer'),p=player();h.quest.setStage(p,3);p.attrs.set('dragon-slayer.oracle',2);
  const object={getLocation:()=>new core.Location(3050,9839,0)};
  const put=id=>h.hooks.onItemOnObject[0]({player:p,itemId:id,itemSlot:[...p.items.keys()].indexOf(id),objectId:core.ObjectIdentifiers.MAGIC_DOOR_6,object});
  const offerings=[I.SILK,I.UNFIRED_BOWL,I.LOBSTER_POT,I.WIZARDS_MIND_BOMB];
  for(const id of offerings)p.items.set(id,1);put(offerings[0]);assert.equal(p.items.get(offerings[0]),0);assert.equal(p.items.get(offerings[1]),1);
  for(const id of offerings.slice(1))put(id);assert.equal(p.attrs.get('dragon-slayer:offerings'),15);h.tick(1);assert.equal(p.attrs.get('dragon-slayer.oracle'),3);
  p.items.set(I.PLANK,3);p.items.set(I.STEEL_NAILS,90);
  h.clicks.get(25036)({player:p});assert.equal(p.items.get(I.PLANK),3);p.items.set(I.HAMMER,1);
  for(const stage of [4,5,7]) {h.clicks.get(25036)({player:p});h.tick(1);assert.notEqual(h.quest.getStage(p),stage);h.tick(1);assert.equal(h.quest.getStage(p),stage);}
  assert.equal(p.configs.get(176),6);assert.deepEqual([1835,1836,1837].map(id=>p.varbits.get(id)),[1,1,1]);
});

test('Lady Lumbridge repairs play one wood sound per plank and show the recorded box two ticks later', () => {
  const h = harness('DragonSlayer'), p = player();
  h.quest.setStage(p, 3);
  const repair = () => h.clicks.get(25036)({ player: p });
  const sounds = () => p.log.filter(row => row[0] === 'sendSoundEffect');
  const boxes = () => p.log.filter(row => row[0] === 'text' && row[1] === ((229 << 16) | 3)).map(row => row[2]);
  const lines = [
    'You nail a plank over the hole, but you still need more planks to<br>close the hole completely.',
    'You nail a plank over the hole, but you still need one more plank to<br>close the hole completely.',
    'You nail a final plank over the hole. You have successfully patched<br>the hole in the ship.',
  ];
  p.items.set(I.PLANK, 3);
  p.items.set(I.STEEL_NAILS, 90);
  repair();
  assert.deepEqual(sounds(), [], 'no hammer');
  p.items.set(I.HAMMER, 1);
  for (const [i, line] of lines.entries()) {
    repair();
    assert.equal(p.animations.at(-1), 3676);
    assert.deepEqual(sounds().slice(i), [['sendSoundEffect', 938, 1, 0]]);
    h.tick(1);
    repair();
    assert.equal(boxes().length, i);
    h.tick(1);
    assert.equal(sounds().length, i + 1, 'a retry cannot play another sound');
    assert.equal(boxes()[i], line);
    assert.equal(p.items.get(I.PLANK), 2 - i);
    assert.equal(p.items.get(I.STEEL_NAILS), (2 - i) * 30);
    p.manager.advance();
  }
  repair();
  assert.equal(sounds().length, 3);
  assert.deepEqual(p.log.filter(row => row[0] === 'sendTypedMessage').map(row => row[2]),
    lines.map(line => line.replace('<br>', ' ')));
});

test('Lady Lumbridge departure uses the recorded Captain Ned prompt and affirmative reply', () => {
  // Normal rev 243 ad3d17b3, ticks 20004–20012. NPC 818 transforms to 5864 on the ship.
  const greeting = "Ah, it's good to be on board a ship again! No matter<br>" +
    "how long I live on land, a ship will always seem better.<br>Are you ready to depart?";
  for (const npcId of [818, N.CAPTAIN_NED_2]) {
    const h = harness('DragonSlayer'), p = player();
    h.quest.setStage(p, 8);
    p.moveTo(new core.Location(3048, 3209, 1));
    h.talk(p, npcId);
    const prompt = p.text;
    continueToMenu(h, p);
    h.choose(p, "Yes, let's go!");
    assert.deepEqual({
      prompt, reply: p.text,
      heads: p.log.filter(([op]) => op === 'sendNpcHeadOnInterface'),
      expressions: p.log.filter(([op]) => op === 'sendInterfaceAnimation'),
      history: p.log.filter(([op, type]) => op === 'sendTypedMessage' && type === core.ChatType.DIALOGUE).map(row => row[2]),
    }, {
      prompt: greeting, reply: "Yes, let's go!",
      heads: [['sendNpcHeadOnInterface', 818, (231 << 16) | 2]],
      expressions: [['sendInterfaceAnimation', (231 << 16) | 2, 569], ['sendInterfaceAnimation', (217 << 16) | 2, 567]],
      history: ['Captain Ned|' + greeting.replaceAll('<br>', ' '), "Parity|Yes, let's go!"],
    });
    assert.equal(p.getArea(), null);
    p.manager.advance();
    h.tick(20);
    assert.ok(p.getArea() instanceof core.TemplatedInstanceArea);
  }
});

test('Declining Captain Ned’s departure offer keeps the player aboard without starting the voyage', () => {
  const h = harness('DragonSlayer'), p = player();
  h.quest.setStage(p, 8);
  p.moveTo(new core.Location(3048, 3209, 1));
  h.talk(p, 818);
  continueToMenu(h, p);
  h.choose(p, "No, I'm not quite ready yet.");
  assert.equal(p.text, "No, I'm not quite ready yet.");
  p.manager.advance();
  assert.match(p.text, /I'll wait here/);
  h.tick(20);
  assert.equal(p.getArea(), null);
  assert.equal(h.quest.getStage(p), 8);
});

test('Dragon Slayer sails through the private fire and crash sequence, then collects the head before returning to Oziach', () => {
  const h=harness('DragonSlayer'),p=player();h.quest.setStage(p,8);p.moveTo(new core.Location(3048,3207,1));
  const faces=[];p.setPositionToFace=at=>faces.push([at.getX(),at.getY()]);
  h.action(p,N.CAPTAIN_NED,'1nn6tK');h.tick(20);assert.ok(p.getArea() instanceof core.TemplatedInstanceArea);assert.match(p.text,/salt spray/);
  // rev242 capture ticks 3158-3333: south of Ned the whole voyage, facing east, then each speaker in turn.
  const scene=p.getArea(),tile=(x,y)=>{const at=scene.sourceTile(x,y);return [at.getX(),at.getY()];};
  assert.deepEqual([p.getLocation().getX(),p.getLocation().getY()],tile(2066,5516));
  assert.deepEqual(faces.slice(0,2),[tile(2067,5516),tile(2066,5517)],'east on arrival, then Ned as he speaks');
  h.continueUntil(p,()=>p.text==='Clouds surround the ship.');
  assert.ok(p.log.some(entry=>entry[0]==='sendSubInterface'&&entry[2]===543));
  const stormShotCount = p.log.filter(row => /sendCamera(MoveTo|LookAt)/.test(row[0])).length;
  h.tick(4); assert.equal(p.text, 'Clouds surround the ship.');
  assert.equal(p.log.filter(row => /sendCamera(MoveTo|LookAt)/.test(row[0])).length, stormShotCount);
  h.tick(1); assert.match(p.text, /Looks like there's a storm/); assert.deepEqual(faces.at(-1),tile(2063,5518),'Jenkins as he speaks');
  assert.equal(p.log.filter(row => /sendCamera(MoveTo|LookAt)/.test(row[0])).length, stormShotCount + 3);
  p.manager.advance(); assert.equal(p.text, 'Oh, well. The weather had been so good up until now.');
  p.manager.advance();assert.ok(p.log.some(entry=>entry[0]==='sendSubInterface'&&entry[2]===545));h.tick(1);assert.equal(p.text,'Did you see that?');
  p.manager.advance();p.manager.advance();p.manager.advance();h.tick(4);assert.equal(p.text,"It's the dragon!");
  p.manager.advance();assert.ok(p.log.some(entry=>entry[0]==='sendSubInterface'&&entry[2]===546));h.tick(9);assert.equal(p.text,"We're going to sink!");p.manager.advance();p.manager.advance();p.manager.advance();h.tick(4);assert.equal(h.quest.getStage(p),9);assert.equal(p.configs.get(176),8);h.tick(5);assert.equal(p.blocked,false);
  // Normal rev 243 ad3d17b3, ticks 20035–20099. One head animation and history line per speech.
  const ned = 'Captain Ned', jenkins = 'Cabin Boy Jenkins', playerName = p.getDisplayName();
  const speeches = [
    [ned, 568, "Ah, it's good to feel the salt spray on my face once<br>again!"],
    [ned, 589, "And this is a mighty fine ship. She don't look much, but<br>she handles like a dream."],
    [playerName, 554, "How much longer until we reach Crandor?"],
    [ned, 568, "Not long now! According to the chart, we'd be able to<br>see Crandor if it wasn't for those clouds on the horizon."],
    [jenkins, 611, "Looks like there's a storm coming up, cap'n. Soon we<br>won't be able to see anything!"],
    [ned, 610, "Oh, well. The weather had been so good up until now."],
    [playerName, 571, "Did you see that?"],
    [ned, 554, "See what?"],
    [playerName, 588, "I thought I saw something up above us."],
    [ned, 596, "It's the dragon!"],
    [ned, 596, "We're going to sink!"],
    [playerName, 571, "Look! Land ahead!"],
    [ned, 596, "We're going to crash!"],
  ];
  const head = name => ((name === playerName ? 217 : 231) << 16) | 2;
  assert.deepEqual(p.log.filter(([op]) => op === 'sendInterfaceAnimation'),
    speeches.map(([name, seq]) => ['sendInterfaceAnimation', head(name), seq]));
  assert.deepEqual(p.log.filter(([op, uid]) => op === 'text' && [217, 231].includes(uid >>> 16) && (uid & 65535) === 6)
    .map(row => row[2]), speeches.map(row => row[2]));
  assert.deepEqual(p.log.filter(([op, type]) => op === 'sendTypedMessage' && type === core.ChatType.DIALOGUE)
    .map(row => row[2]), speeches.map(([name, , text]) => name + '|' + text.replace('<br>', ' ')));
  assert.deepEqual([p.getLocation().getX(),p.getLocation().getY()],[2849,3238],'the captured beach landing (rev242 tick 3339)');assert.equal(p.getArea(),null);
  p.moveTo(new core.Location(2849,9638,0));const npc={getLocation:()=>new core.Location(2853,9637,0)};h.hooks.onNpcDeath[0]({killer:p,npcId:8033,npc});
  h.tick(1);assert.equal(p.configs.get(176),9);assert.equal(p.items.get(I.ELVARGS_HEAD),undefined);assert.equal(h.quest.isComplete(p),false);
  // rev242 capture ticks 3606-3617: walked to the tile west of her head, facing it, then the cut.
  assert.ok(p.forceMovement,'walked there, not teleported');assert.deepEqual([p.getLocation().getX(),p.getLocation().getY()],[2849,9638]);
  h.tick(3);assert.deepEqual([p.getLocation().getX(),p.getLocation().getY()],[2852,9638]);assert.deepEqual(faces.at(-1),[2853,9638]);
  assert.equal(p.forceMovement,null);assert.ok(!p.animations.includes(6654));
  h.tick(1);assert.ok(p.animations.includes(6654));assert.ok(p.log.some(row=>row[0]==='sendSoundEffect'&&row[1]===3744&&row[3]===35));
  h.tick(6);assert.equal(p.items.get(I.ELVARGS_HEAD),1);
  assert.ok(p.log.some(row=>row[0]==='sendSoundEffect'&&row[1]===3745));assert.ok(p.log.some(row=>row[0]==='sendSong'&&row[1]===147));assert.ok(p.animations.includes(6654));assert.ok(p.animations.includes(6655));h.tick(3);
  // seq 6655 is 10.0 ticks in the cache (sum of its frame delays, 300 client ticks), so the player stays held to its end: free at tick 21, not 14 (cache length, ours)
  assert.equal(p.blocked,true,'still in the head-cut animation 3 ticks after it started');h.tick(6);assert.equal(p.blocked,true);h.tick(1);assert.equal(p.blocked,false);
  h.talk(p,N.OZIACH);h.continueUntil(p,()=>h.quest.isComplete(p));assert.equal(p.items.get(I.ELVARGS_HEAD),0);assert.equal(p.attrs.get('quest.points'),2);assert.deepEqual(p.xp,[[core.Skill.STRENGTH.getIndex(),18650],[core.Skill.DEFENCE.getIndex(),18650]]);
});


test('Dragon Slayer hands over the maze key and the anti-dragon shield in item boxes (rev242 ticks 1756, 2808)', () => {
  const stepsOf = page => {
    const steps = new Map();
    const walk = node => { if (Array.isArray(node)) return node.forEach(walk); if (!node || typeof node !== 'object') return; if (node.id) steps.set(node.id, node.text); Object.values(node).forEach(walk); };
    walk(runtime.loadTranscripts({ core })[page]);
    return steps;
  };
  // The Duke plays this page's shield conversation, the wording live uses (rev242 ticks 2790-2811).
  const duke = harness('DragonSlayer'), dukePlayer = player(); duke.quest.setStage(dukePlayer, 2);
  assert.deepEqual(duke.hooks.onNpcDialogueVariant.map(fn => fn({ player: dukePlayer, npcId: N.DUKE_HORACIO })).find(Boolean),
    { page: 'Dragon Slayer I', variant: 'protection-from-a-dragon-s-breath-talking-to-duke-horacio' });
  for (const [page, npcId, stepId, item, text] of [
    ['Dragon Slayer I', N.GUILDMASTER, 'xUz7Ja', I.MAZE_KEY, 'The Guildmaster hands you a key.'],
    ['Dragon Slayer I', N.DUKE_HORACIO, 'KoKING', I.ANTI_DRAGON_SHIELD, 'The Duke hands you a heavy orange shield.'],
    ['Duke Horacio', N.DUKE_HORACIO, 'LnbjYr', I.ANTI_DRAGON_SHIELD, 'The Duke hands you a heavy orange shield.'],
  ]) {
    assert.equal(stepsOf(page).get(stepId), text, `${stepId} is still the hand-over step in ${page}`);
    const h = harness('DragonSlayer'), p = player(); h.quest.setStage(p, 2);
    const event = h.action(p, npcId, stepId);
    assert.equal(p.items.get(item), 1, text);
    assert.deepEqual(event.box, { items: [item] });
    h.action(p, npcId, stepId);
    assert.equal(p.items.get(item), 1, 'only one');
  }
});

test("Dragon Slayer's Guildmaster offers the captured follow-up menus after each answer (rev242 ticks 1141-1756)", () => {
  const h = harness('DragonSlayer'), p = player(); h.quest.setStage(p, 2); p.attrs.set('quest.points', 32);
  const MELZAR = "Where is Melzar's map piece?", THALZAR = "Where is Thalzar's map piece?", LOZAR = "Where is Lozar's map piece?";
  const MAP = 'Where can I find a map to Crandor?', SHIP = 'What kind of ship do I need?';
  const BREATH = "How can I protect myself from the dragon's breath?", OKAY = "Okay, I'll get going!";
  const ask = (option, expected) => {
    h.choose(p, option); continueToMenu(h, p);
    assert.deepEqual(p.prompt.options, expected, `after ${option}`);
  };
  // The quest builds these menus from the transcript's option texts: a re-export that rewords one fails here.
  const texts = new Set();
  const walk = node => { if (Array.isArray(node)) return node.forEach(walk); if (!node || typeof node !== 'object') return;
    if (node.type === 'choice') (node.options || []).forEach(option => texts.add(option.text)); Object.values(node).forEach(walk); };
  walk(runtime.loadTranscripts({ core })['Dragon Slayer I'].variants['a-quest-for-the-rune-platebody-talking-to-the-guildmaster-after-talking-to-oziach']);
  for (const text of [MELZAR, THALZAR, LOZAR, MAP, SHIP, BREATH, OKAY, "What's so special about this dragon?"]) assert.ok(texts.has(text), text);
  h.talk(p, N.GUILDMASTER); continueToMenu(h, p);
  ask('I talked to Oziach...', [MAP, SHIP, BREATH, "What's so special about this dragon?", OKAY]);
  ask(MAP, [MELZAR, THALZAR, LOZAR]);
  ask(MELZAR, [THALZAR, LOZAR, SHIP, BREATH, OKAY]);
  ask(LOZAR, [MELZAR, THALZAR, SHIP, BREATH, OKAY]);
  ask(SHIP, [MAP, BREATH, OKAY]);
  ask(BREATH, [MAP, SHIP, OKAY]);
  ask(MAP, [MELZAR, THALZAR, LOZAR]);
  ask(THALZAR, [MELZAR, LOZAR, SHIP, BREATH, OKAY]);
});

test('Duke Horacio uses the recorded shield dialogue and gives one shield before the warning', () => {
  const h = harness('DragonSlayer'), p = player();
  h.quest.setStage(p, 2);
  const lines = [
    [231, 588, "Greetings. Welcome to my castle."],
    [217, 567, "I seek a shield that will protect me from dragonbreath."],
    [231, 555, "A knight going on a dragon quest, hmm? What dragon<br>do you intend to slay?"],
    [217, 567, "Elvarg, the dragon of Crandor island!"],
    [231, 596, "Elvarg? Are you sure?"],
    [217, 567, "Yes!"],
    [231, 588, "Well, you're braver than I!"],
    [217, 554, "Why is everyone so scared of this dragon?"],
    [231, 590, "Back in my father's day, Crandor was an important<br>city-state. Politically, it was as important as Falador or<br>Varrock and its ships traded with every port."],
    [231, 590, "But, one day when I was little, all contact was lost. The<br>trading ships and the diplomatic envoys just stopped<br>coming."],
    [231, 591, "I remember my father being very scared. He posted<br>lookouts on the roof to warn if the dragon was<br>approaching. All the city rulers were worried that<br>Elvarg would devastate the whole continent."],
    [217, 554, "So, are you going to give me the shield or not?"],
    [231, 589, "If you really think you're up to it then perhaps you<br>are the one who can kill this dragon."],
    [231, 588, "Take care out there. If you kill it..."],
    [231, 597, "If you kill it, for Saradomin's sake make sure it's really<br>dead!"],
  ];
  h.talk(p, N.DUKE_HORACIO);
  for (const answer of [lines[1][2], lines[3][2], 'Yes', lines[11][2]]) {
    continueToMenu(h, p);
    h.choose(p, answer);
  }
  h.continueUntil(p, () => p.text.startsWith('If you really think'));
  assert.ok(!p.items.get(I.ANTI_DRAGON_SHIELD));
  p.manager.advance();
  assert.equal(p.text, 'The Duke hands you a heavy orange shield.');
  assert.equal(p.items.get(I.ANTI_DRAGON_SHIELD), 1);
  p.manager.advance();
  assert.equal(p.text, lines[13][2]);
  p.manager.advance();
  assert.equal(p.items.get(I.ANTI_DRAGON_SHIELD), 1);
  assert.deepEqual(p.log.filter(([op]) => op === 'sendInterfaceAnimation'),
    lines.map(([group, seq]) => ['sendInterfaceAnimation', (group << 16) | 2, seq]));
  assert.deepEqual(p.log.filter(([op, uid]) => op === 'text' && (uid & 65535) === 6).map(row => row[2]),
    lines.map(row => row[2]));
  assert.deepEqual(p.log.filter(([op, type]) => op === 'sendTypedMessage' && type === core.ChatType.DIALOGUE).map(row => row[2]),
    lines.map(([group, , text]) => ((group === 217 ? 'Parity|' : 'Duke Horacio|') + text.replaceAll('<br>', ' ')).slice(0, 200)));
});

test('Dragon Slayer map pieces can be studied: their transcript line in an item box (rev242 ticks 2942-2948)', () => {
  const h = harness('DragonSlayer'), p = player();
  const study = h.itemActions.get('Map part')?.Study;
  assert.ok(study, 'Map part has a Study action');
  for (const [item, start] of [
    [I.MAP_PART, "This is a piece of map that you found in Melzar's Maze."],
    [I.MAP_PART_3, 'This is a piece of map that you found in a secret chest in the Dwarven Mine.'],
    [I.MAP_PART_2, 'This is a piece of map that you got from Wormbrain, the goblin thief.'],
  ]) {
    p.log.length = 0;
    study({ player: p, itemId: item, option: 'Study' });
    assert.ok(p.text.startsWith(start), p.text);
    assert.ok(p.log.some(row => row[0] === 'sendItemOnInterfaces' && row[2] === item), 'an item box showing the piece');
    p.manager.advance();
  }
});

function recruitNed() {
  const h = harness('DragonSlayer'), p = player();
  h.quest.setStage(p, 7);
  p.moveTo(new core.Location(3099, 3258, 0));
  p.items.set(I.CRANDOR_MAP, 1);
  h.talk(p, N.NED);
  continueToMenu(h, p);
  p.log.length = 0;
  h.choose(p, "You're a sailor? Could you take me to Crandor?");
  h.continueUntil(p, () => p.text === 'Here you go.');
  return { h, p };
}

test('Draynor Ned and the player use the recorded expressions and map handover order', () => {
  const { h, p } = recruitNed();
  assert.equal(p.items.get(I.CRANDOR_MAP), 1);
  assert.equal(h.quest.getStage(p), 7);
  p.manager.advance();
  assert.equal(p.text, 'You hand the map to Ned.');
  assert.ok(p.log.some(([op, uid, id, zoom]) => op === 'sendItemOnInterfaces' &&
    uid === ((193 << 16) | 1) && id === I.CRANDOR_MAP && zoom === 400));
  assert.equal(p.items.get(I.CRANDOR_MAP), 0);
  assert.equal(h.quest.getStage(p), 8);
  assert.equal(p.configs.get(176), 7);
  p.manager.advance();
  // Normal rev 243 ad3d17b3, ticks 19749–19803.
  const lines = [
    [217, 555, "You're a sailor? Could you take me to the island of<br>Crandor?"],
    [231, 563, "Well, I was a sailor. I've not been able to get work at<br>sea these days, though. They say I'm too old."],
    [231, 554, "Sorry, where was it you said you wanted to go?"],
    [217, 588, "To the island of Crandor."],
    [231, 571, "Crandor?"],
    [231, 593, "But... It would be a chance to sail a ship once more.<br>I'd sail anywhere if it was a chance to sail again."],
    [231, 576, "Then again, no captain in his right mind would sail to<br>that island..."],
    [231, 567, "Ah, you only live once! I'll do it!"],
    [231, 554, "So, where's your ship?"],
    [217, 588, "It's the Lady Lumbridge, in Port Sarim."],
    [231, 572, "That old pile of junk? Last I heard, she wasn't<br>seaworthy."],
    [217, 567, "I fixed her up!"],
    [231, 567, "You did? Excellent!"],
    [231, 588, "Just show me the map and we can get ready to go!"],
    [217, 588, "Here you go."],
    [231, 567, "Excellent! I'll meet you at the ship, then."],
  ];
  assert.deepEqual(p.log.filter(([op]) => op === 'sendInterfaceAnimation'),
    lines.map(([group, seq]) => ['sendInterfaceAnimation', (group << 16) | 2, seq]));
  assert.deepEqual(p.log.filter(([op, uid]) => op === 'text' && (uid & 65535) === 6).map(row => row[2]),
    lines.map(row => row[2]));
  assert.deepEqual(p.log.filter(([op, type]) => op === 'sendTypedMessage' && type === core.ChatType.DIALOGUE).map(row => row[2]),
    lines.map(([group, , text]) => (group === 217 ? 'Parity|' : 'Ned|') + text.replaceAll('<br>', ' ')));
});

test('Ned keeps his original expression for the Prince Ali wig line', () => {
  const h = harness('DragonSlayer');
  const event = {
    player: player(), npcId: N.NED, expression: 589,
    playing: { page: 'Dragon Slayer I', variant: 'an-old-crandorian-ship-finding-a-willing-captain-ned' },
    text: "Here you go. How's that for a quick effort? Not bad I think!",
  };
  h.emit('npc-dialogue:line', event);
  assert.equal(event.expression, 589);
});

test('Ned cannot acknowledge a missing map at handover', () => {
  const { h, p } = recruitNed();
  p.items.delete(I.CRANDOR_MAP);
  p.manager.advance();
  assert.equal(h.quest.getStage(p), 7);
  assert.equal(p.manager.getCurrent(), undefined);
  assert.ok(!p.messages.includes('You hand the map to Ned.'));
});

test('Ned checks the offered map form and never takes a second payment', () => {
  const pieces = [I.MAP_PART, I.MAP_PART_2, I.MAP_PART_3];
  for (const [step, offered] of [['PjZiNz', [I.CRANDOR_MAP]], ['fvCrJ7', pieces],
    ['nJiC7S', [I.CRANDOR_MAP]], ['nJiC7S', pieces]]) {
    const h = harness('DragonSlayer'), p = player();
    h.quest.setStage(p, 7);
    const give = () => h.action(p, N.NED, step);
    if (step !== 'nJiC7S') {
      const other = step === 'PjZiNz' ? pieces : [I.CRANDOR_MAP];
      for (const id of other) p.items.set(id, 1);
      assert.equal(give().end, true);
      assert.equal(h.quest.getStage(p), 7);
      for (const id of other) assert.equal(p.items.get(id), 1);
    }
    for (const id of offered) p.items.set(id, 1);
    assert.deepEqual(give().box.items, [I.CRANDOR_MAP]);
    assert.equal(h.quest.getStage(p), 8);
    for (const id of offered) {
      assert.equal(p.items.get(id), 0);
      p.items.set(id, 1);
    }
    assert.equal(give().end, true);
    for (const id of offered) assert.equal(p.items.get(id), 1);
  }
});

/** Every spoken line so far: chat box group, chathead sequence, text as sent. Item boxes have no chathead. */
const spokenLines = p => {
  const lines = [];
  for (const [op, uid, value] of p.log) {
    if (op === 'sendInterfaceAnimation') lines.push([uid >> 16, value]);
    else if (op === 'text' && (uid & 65535) === 6 && [217, 231].includes(uid >> 16)) {
      if (lines.at(-1)?.length !== 2) lines.push([uid >> 16, null]);
      lines.at(-1).push(value);
    }
  }
  return lines;
};
function assertSpoken(p, npcName, lines) {
  assert.deepEqual(spokenLines(p), lines);
  assert.deepEqual(p.log.filter(([op, type]) => op === 'sendTypedMessage' && type === core.ChatType.DIALOGUE).map(row => row[2]),
    lines.map(([group, , text]) => ((group === 217 ? 'Parity|' : npcName + '|') + text.replaceAll('<br>', ' ')).slice(0, 200)));
  p.log.length = 0;
}

test('Dragon Slayer offer: recorded Guildmaster and Oziach lines, and Oziach starts the hunt with his last one', () => {
  const h = harness('DragonSlayer'), p = player(); p.attrs.set('quest.points', 32);
  p.combat = 60;
  h.talk(p, N.GUILDMASTER);
  for (const option of ['Can I have a quest?', 'Yes.']) { continueToMenu(h, p); h.choose(p, option); }
  h.continueUntil(p, () => !p.manager.getCurrent());
  assertSpoken(p, 'Guildmaster', [
    [231, 588, "Greetings!"],
    [217, 554, "Can I have a quest?"],
    [231, 567, "Aha!"],
    [231, 569, "Yes! A mighty and perilous quest fit only for the most<br>powerful champions! And, at the end of it, you will earn<br>the right to wear the legendary rune platebody!"],
    [217, 554, "So, what is this quest?"],
    [231, 590, "You'll have to speak to Oziach, the maker of rune<br>armour. He sets the quests that champions must<br>complete in order to wear it."],
    [231, 589, "Oziach lives in a hut, by the cliffs to the west of<br>Edgeville. He can be a little...odd...sometimes, though."],
  ]);
  assert.equal(h.quest.getStage(p), 1);

  const slay = 'A dragon, that sounds like fun.', refuse = "I may be a champion, but I don't think I'm up to dragon-killing yet.";
  const meet = answer => {
    h.talk(p, N.OZIACH);
    for (const option of ['Can you sell me a rune platebody?', "The Guildmaster of the Champions' Guild told me.",
      'I thought you were going to give me a quest.', answer]) { continueToMenu(h, p); h.choose(p, option); }
  };
  meet(refuse);
  h.continueUntil(p, () => !p.manager.getCurrent());
  assert.equal(h.quest.getStage(p), 1, 'turning him down does not start the hunt');
  p.log.length = 0;
  meet(slay);
  h.continueUntil(p, () => p.text === 'But how can I defeat the dragon?');
  assert.equal(h.quest.getStage(p), 1);
  p.manager.advance();
  assert.equal(h.quest.getStage(p), 2);
  assert.deepEqual([3742, 3743, 3744, 3745, 3746].map(id => p.varbits.get(id)), [1, 1, 1, 1, 1]);
  assertSpoken(p, 'Oziach', [
    [231, 592, "Aye, 'tis a fair day my friend."],
    [217, 554, "Can you sell me a rune platebody?"],
    [231, 571, "So, how does thee know I 'ave some?"],
    [217, 588, "The Guildmaster of the Champions' Guild told me."],
    [231, 612, "Yes, I suppose he would, wouldn't he? He's always<br>sending you fancy-pants 'heroes' up to bother me.<br>Telling me I'll give them a quest or sommat like that."],
    [231, 615, "Well, I'm not going to let just anyone wear my rune<br>platemail. It's only for heroes. So, leave me alone."],
    [217, 571, "I thought you were going to give me a quest."],
    [231, 610, "*Sigh*"],
    [231, 615, "All right, I'll give ye a quest. I'll let ye wear my rune<br>platemail if ye..."],
    [231, 605, "Slay the dragon of Crandor!"],
    [217, 567, "A dragon, that sounds like fun!"],
    [231, 589, "Hah, yes, you are a typical reckless adventurer, aren't<br>you? Now go kill the dragon and get out of my face."],
    [217, 554, "But how can I defeat the dragon?"],
    [231, 590, "Go talk to the Guildmaster in the Champions' Guild. He'll<br>help ye out if yer so keen on doing a quest. I'm not<br>going to be handholding any adventurers."],
  ]);
});

test("Dragon Slayer offer side answers: the Guildmaster's place and reminder, and Oziach's detective (rev240 911378 ticks 1860-2068, rev242 900232 tick 984)", () => {
  const h = harness('DragonSlayer'), p = player(); p.attrs.set('quest.points', 32); p.combat = 60;
  const finish = () => h.continueUntil(p, () => !p.manager.getCurrent());
  const ask = option => { continueToMenu(h, p); h.choose(p, option); };
  h.talk(p, N.GUILDMASTER);
  ask('What is this place?');
  finish();
  assertSpoken(p, 'Guildmaster', [
    [231, 588, 'Greetings!'],
    [217, 554, 'What is this place?'],
    [231, 590, "This is the Champions' Guild. Only adventurers who<br>have proved themselves worthy by gaining influence<br>from quests are allowed in here."],
  ]);
  h.talk(p, N.GUILDMASTER);
  ask('Can I have a quest?'); ask('No.');
  finish();
  assert.deepEqual(spokenLines(p).at(-1), [217, 588, "Actually, I'll give it a miss."]);
  assert.equal(h.quest.getStage(p), 0);
  p.log.length = 0;

  h.quest.setStage(p, 1);
  h.talk(p, N.GUILDMASTER);
  ask('Can I have a quest?');
  finish();
  assertSpoken(p, 'Guildmaster', [
    [231, 588, 'Greetings!'],
    [217, 554, 'Can I have a quest?'],
    [231, 589, "You're already on a quest for me, if I recall correctly.<br>Have you talked to Oziach yet?"],
    [217, 588, 'No, not yet.'],
    [231, 590, "Well, he's the only one who can grant you the right to<br>wear rune platemail. He lives in a hut, by the cliffs west<br>of Edgeville."],
    [217, 588, "Okay, I'll go and talk to him."],
  ]);

  h.talk(p, N.OZIACH);
  ask('Can you sell me a rune platebody?'); ask('I am a master detective.'); ask("That's a pity, I'm not a hero.");
  finish();
  assertSpoken(p, 'Oziach', [
    [231, 592, "Aye, 'tis a fair day my friend."],
    [217, 554, 'Can you sell me a rune platebody?'],
    [231, 571, "So, how does thee know I 'ave some?"],
    [217, 588, 'I am a master detective.'],
    [231, 616, "Well, however you found out about it, I'm not going to<br>let just anyone wear my rune platemail. It's only for<br>heroes. So leave me alone."],
    [217, 588, "That's a pity, I'm not a hero."],
    [231, 605, 'Aye, I ken tell!'],
  ]);
  assert.equal(h.quest.getStage(p), 1);
});

test('Dragon Slayer briefing: recorded Guildmaster lines, clue varbits and the shorter second talk', () => {
  // Only a player who has finished Pandemonium offers to captain the ship.
  const pandemonium = harness('Pandemonium').quest, h = harness('DragonSlayer'), p = player(); pandemonium.setStage(p, 50); p.attrs.set('quest.points', 32);
  h.quest.setStage(p, 1);
  h.line(p, N.OZIACH, "Go talk to the Guildmaster in the Champions' Guild.").before();
  const ask = option => { h.choose(p, option); continueToMenu(h, p); };
  const starts = { 18306: ["If you're serious", 1], 3742: ['Adventurers sometimes', 0], 3743: ['Thalzar was', 0],
    3744: ['A few weeks', 0], 3745: ['Quite a specific', 0], 3746: ["That part shouldn't", 0] };
  const changed = {}, sendVarbit = p.varbits.set.bind(p.varbits);
  p.varbits.set = (id, value) => { if (starts[id]) changed[id] = [p.log.filter(row => row[0] === 'sendTypedMessage').length, value]; return sendVarbit(id, value); };
  h.talk(p, N.GUILDMASTER); continueToMenu(h, p);
  assert.deepEqual(p.prompt.options, ['What is this place?', 'I talked to Oziach...']);
  ask('I talked to Oziach...');
  ask('What kind of ship do I need?');
  ask("How can I protect myself from the dragon's breath?");
  ask('Where can I find a map to Crandor?');
  p.full = true; ask("Where is Melzar's map piece?"); p.full = false;
  assert.ok(!p.items.get(I.MAZE_KEY));
  ask("Where is Thalzar's map piece?");
  ask("Where is Lozar's map piece?");
  h.choose(p, "Okay, I'll get going!");
  h.continueUntil(p, () => !p.manager.getCurrent());
  const heard = p.log.filter(row => row[0] === 'sendTypedMessage').map(row => row[2].split('|')[1]);
  for (const [id, [opening, value]] of Object.entries(starts)) {
    assert.equal(changed[id]?.[1], value, `varbit ${id}`);
    const line = heard.findIndex(text => text.startsWith(opening));
    assert.equal(heard[changed[id][0]], heard[line], `varbit ${id} changes with "${opening}"`);
  }
  assertSpoken(p, 'Guildmaster', [
    [231, 588, "Greetings!"],
    [217, 588, "I talked to Oziach and he gave me a quest."],
    [231, 554, "Oh? What did he tell you to do?"],
    [217, 588, "Defeat the dragon of Crandor."],
    [231, 596, "The dragon of Crandor?"],
    [217, 588, "Um, yes..."],
    [231, 596, "Goodness, he hasn't given you an easy job, has he?"],
    [217, 554, "What's so special about this dragon?"],
    [231, 570, "Thirty years ago, Crandor was a thriving community<br>with a great tradition of mages and adventurers. Many<br>Crandorians even earned the right to be part of the<br>Champions' Guild!"],
    [231, 612, "One of their adventurers went too far, however. He<br>descended into the volcano in the centre of Crandor<br>and woke the dragon Elvarg."],
    [231, 569, "He must have fought valiantly against the dragon<br>because they say that, to this day, she has a scar down<br>her side,"],
    [231, 597, "but the dragon still won the fight. She emerged and laid<br>waste to the whole of Crandor with her fire breath!"],
    [231, 599, "Some refugees managed to escape in fishing boats.<br>They landed on the coast, north of Rimmington, and<br>set up camp but the dragon followed them and burned<br>the camp to the ground."],
    [231, 590, "Out of all the people of Crandor there were only three<br>survivors: a trio of wizards who used magic to escape.<br>Their names were Thalzar, Lozar and Melzar."],
    [231, 590, "If you're serious about taking on Elvarg, first you'll<br>need to get to Crandor, and to my knowledge, the only<br>way to do that is by sea."],
    [217, 554, "So I just sail over there? Seems easy enough."],
    [231, 577, "If only that were true. The island is surrounded by<br>dangerous underwater reefs. You'll need a map to<br>guide you through them and a ship capable of doing so."],
    [231, 577, "And then of course there's the dragon herself. Once<br>you reach Crandor, you'll need some kind of protection<br>against her breath."],
    [217, 554, "What kind of ship do I need?"],
    [231, 590, "Quite a specific one I'm afraid. Even with a map, very<br>few ships will be able to navigate the reefs around the<br>island. You're going to need one of Crandorian design."],
    [231, 591, "If there's still one in existence, it's probably in Port<br>Sarim. However, a ship will also need a captain, and I'm<br>not sure where you'd find one willing to sail to<br>Crandor!"],
    [217, 555, "Could I not just captain it myself? I have some<br>experience in that area."],
    [231, 590, "I suppose you could, but given you have a dragon to<br>be dealing with, I'd suggest getting someone else to<br>worry about the captaining for you."],
    [217, 554, "How can I protect myself from the dragon's breath?"],
    [231, 590, "That part shouldn't be too difficult, actually. I believe<br>the Duke of Lumbridge has a special shield in his<br>armoury that is enchanted against dragon's breath."],
    [217, 554, "Where can I find a map to Crandor?"],
    [231, 591, "After what happened, people were afraid of enraging the<br>dragon. Most maps to the island were destroyed, but I<br>have heard that one survived. It was held by Melzar,<br>Thalzar and Lozar."],
    [231, 589, "However, the three apparently split the map into three<br>pieces, with each of them taking one piece."],
    [217, 554, "Where is Melzar's map piece?"],
    [231, 590, "Melzar built a castle on the site of the Crandorian<br>refugee camp, north of Rimmington. He's locked himself<br>in there and no one's seen him for years."],
    [231, 591, "The inside of his castle is like a maze, and is populated<br>by undead monsters. Maybe, if you could get all the<br>way through the maze, you could find his piece of the<br>map."],
    [231, 589, "Adventurers sometimes go in there to prove themselves,<br>so I can give you this key to Melzar's Maze."],
    [231, 589, "Ask me about Melzar's map piece again when you have<br>enough free inventory space for the key."],
    [217, 554, "Where is Thalzar's map piece?"],
    [231, 590, "Thalzar was the most paranoid of the three wizards. He<br>hid his map piece and took the secret of its location to<br>his grave."],
    [231, 590, "I don't think you'd be able to find out where it is by<br>ordinary means. You'll need to talk to the Oracle on<br>Ice Mountain."],
    [217, 554, "Where is Lozar's map piece?"],
    [231, 611, "A few weeks ago, I'd have told you to speak to Lozar<br>herself, in her house across the river from Lumbridge."],
    [231, 612, "Unfortunately, goblin raiders killed her and stole<br>everything. One of the goblins from the Goblin Village<br>probably has the map piece now."],
    [217, 567, "Okay, I'll get going!"],
  ]);

  // Rev 243 9105ee12 t3213-3280: still before the ship is bought.
  assert.equal(h.quest.getStage(p), 2);
  h.talk(p, N.GUILDMASTER); continueToMenu(h, p);
  assert.deepEqual(p.prompt.options, ['What is this place?', 'About my quest to kill the dragon...']);
  ask('About my quest to kill the dragon...');
  assert.deepEqual(p.prompt.options, ['Where can I find a map to Crandor?', 'What kind of ship do I need?',
    "How can I protect myself from the dragon's breath?", "What's so special about this dragon?", "Okay, I'll get going!"]);
  ask('Where can I find a map to Crandor?');
  ask("Where is Melzar's map piece?");
  assert.equal(p.items.get(I.MAZE_KEY), 1);
  assert.deepEqual(p.prompt.options, ["Where is Thalzar's map piece?", "Where is Lozar's map piece?", 'What kind of ship do I need?',
    "How can I protect myself from the dragon's breath?", "Okay, I'll get going!"]);
  assertSpoken(p, 'Guildmaster', [
    [231, 588, "Greetings!"],
    [217, 554, "About my quest to kill the dragon..."],
    [231, 590, "If you're serious about taking on Elvarg, first you'll<br>need to get to Crandor, and to my knowledge, the only<br>way to do that is by sea."],
    [217, 554, "So I just sail over there? Seems easy enough."],
    [231, 577, "If only that were true. The island is surrounded by<br>dangerous underwater reefs. You'll need a map to<br>guide you through them and a ship capable of doing so."],
    [231, 577, "And then of course there's the dragon herself. Once<br>you reach Crandor, you'll need some kind of protection<br>against her breath."],
    [217, 554, "Where can I find a map to Crandor?"],
    [231, 591, "After what happened, people were afraid of enraging the<br>dragon. Most maps to the island were destroyed, but I<br>have heard that one survived. It was held by Melzar,<br>Thalzar and Lozar."],
    [231, 589, "However, the three apparently split the map into three<br>pieces, with each of them taking one piece."],
    [217, 554, "Where is Melzar's map piece?"],
    [231, 590, "Melzar built a castle on the site of the Crandorian<br>refugee camp, north of Rimmington. He's locked himself<br>in there and no one's seen him for years."],
    [231, 591, "The inside of his castle is like a maze, and is populated<br>by undead monsters. Maybe, if you could get all the<br>way through the maze, you could find his piece of the<br>map."],
    [231, 589, "Adventurers sometimes go in there to prove themselves,<br>so I can give you this key to Melzar's Maze."],
  ]);
});

test('Dragon Slayer ending: recorded Oziach lines after the kill', () => {
  const h = harness('DragonSlayer'), p = player();
  h.quest.setStage(p, 9); p.attrs.set('dragon-slayer:elvarg-killed', 1); p.items.set(I.ELVARGS_HEAD, 1);
  h.talk(p, N.OZIACH);
  h.continueUntil(p, () => p.text.startsWith('Yer a true hero'));
  assertSpoken(p, 'Oziach', [
    [231, 554, "Have ye slayed that dragon yet?"],
    [217, 567, "Yes, I have!"],
    [217, 567, "I have its head here."],
    [231, 571, "You actually did it?"],
    [231, 588, "I underestimated ye, adventurer. I apologise."],
    [231, 589, "Yer a true hero, and I'd be happy to sell ye rune<br>platebodies."],
  ]);
});

test('Dragon Slayer map chests open first, then give the map in an item box as they shut (rev242 ticks 1421-1435, 2693-2709)', () => {
  const O = core.ObjectIdentifiers, h = harness('DragonSlayer'), p = player();
  h.quest.setStage(p, 2); p.attrs.set('dragon-slayer.oracle', 3);
  const chest = (id, x, y) => new core.GameObject(id, new core.Location(x, y, 0), 10, 3, null);
  const ids = () => h.objects.map(object => object.getId());
  const sounds = () => p.log.filter(row => row[0] === 'sendSoundEffect').map(row => row[1]);

  // The Oracle's chest: Open plays the lid's inscription, and only then does the lid open.
  h.clicks.get(O.CHEST_14)({ player: p, objectId: O.CHEST_14, object: chest(O.CHEST_14, 3057, 9841) });
  assert.equal(p.text, 'As you open the chest, you notice an inscription on the lid:');
  assert.deepEqual(ids(), []);
  // Normal rev 243, recording 9105ee12 at 2915, 2919 and 2924.
  const pages = [
    'Here I rest the map to my beloved home. To whoever finds it, I beg<br>' +
      'of you, let it be. I was honour-bound not to destroy the map piece,<br>' +
      'but I have used all my magical skill to keep it from being recovered.',
    'This map leads to the lair of the beast that destroyed my home,<br>' +
      'devoured my family, and burned to a cinder all that I love. But<br>' +
      'revenge would not benefit me now, and to disturb this beast is to risk<br>' +
      'bringing its wrath down upon another land.',
    'I cannot stop you from taking this map piece now, but think on this:<br>' +
      'if you can slay the Dragon of Crandor, you are a greater hero than<br>' +
      'my land ever produced. There is no shame in backing out now.',
  ];
  for (const page of pages) {
    p.manager.advance();
    assert.equal(p.text, page);
    assert.deepEqual(ids(), [], 'the lid stays shut while reading');
  }
  assert.deepEqual(p.log.filter(row => row[0] === 'sendTypedMessage').map(row => row[2]), [
    'As you open the chest, you notice an inscription on the lid:',
    ...pages.map(page => page.replaceAll('<br>', ' ').slice(0, 200)),
  ]);
  p.manager.advance();
  assert.deepEqual(ids(), [O.CHEST_15]); assert.ok(p.animations.includes(536)); assert.deepEqual(sounds(), [52]);
  assert.equal(p.items.get(I.MAP_PART_3), undefined, 'opening gives nothing');
  h.clicks.get(O.CHEST_15)({ player: p, objectId: O.CHEST_15, object: h.objects[0] });
  assert.equal(p.text, 'You find a map piece in the chest.'); assert.equal(p.items.get(I.MAP_PART_3), 1);
  assert.ok(p.log.some(row => row[0] === 'sendItemOnInterfaces' && row[2] === I.MAP_PART_3), 'an item box with the map piece');
  assert.deepEqual(ids(), [O.CHEST_14], 'it shuts as the map is found'); assert.deepEqual(sounds(), [52, 51]);

  // Melzar's chest: "You open the chest." as it opens; the same find; nothing more once the map is owned.
  h.clicks.get(O.CHEST_16)({ player: p, objectId: O.CHEST_16, object: chest(O.CHEST_16, 2935, 9657) });
  assert.equal(p.messages.at(-1), 'You open the chest.'); assert.deepEqual(ids(), [O.CHEST_14, O.CHEST_17]);
  h.clicks.get(O.CHEST_17)({ player: p, objectId: O.CHEST_17, object: h.objects[1] });
  assert.equal(p.text, 'You find a map piece in the chest.'); assert.equal(p.items.get(I.MAP_PART), 1);
  assert.deepEqual(ids(), [O.CHEST_14, O.CHEST_16]);
  h.clicks.get(O.CHEST_16)({ player: p, objectId: O.CHEST_16, object: h.objects[1] });
  h.clicks.get(O.CHEST_17)({ player: p, objectId: O.CHEST_17, object: h.objects[1] });
  assert.equal(p.messages.at(-1), 'You find nothing in the chest.'); assert.equal(p.items.get(I.MAP_PART), 1);
  h.hooks.onObjectSecondClick[0]({ player: p, objectId: O.CHEST_17, object: h.objects[1] });
  assert.deepEqual(ids(), [O.CHEST_14, O.CHEST_16], 'Close shuts it');
});

test('Dragon Slayer completion removes carried and every bank-tab head, but preserves optional-head completion and rewards', () => {
  for (const withHead of [true, false]) {
    const h=harness('DragonSlayer'),p=player();
    h.quest.setStage(p,9);p.attrs.set('dragon-slayer:elvarg-killed',1);
    if (withHead) p.items.set(I.ELVARGS_HEAD,2);
    p.items.set(I.COINS,123);
    const tabs=Array.from({length:core.Bank.TOTAL_BANK_TABS},()=>new Map([[I.ELVARGS_HEAD,withHead?2:0],[I.COINS,456]]));
    p.getBanks=()=>tabs.map(items=>({
      getAmount:id=>items.get(id)??0,
      deleteNumber(id,amount){assert.ok(amount>0);items.set(id,(items.get(id)??0)-amount);},
    }));
    h.talk(p,N.OZIACH);h.continueUntil(p,()=>h.quest.isComplete(p));
    assert.equal(p.items.get(I.ELVARGS_HEAD)??0,0);
    assert.ok(tabs.every(items=>items.get(I.ELVARGS_HEAD)===0));
    assert.equal(p.items.get(I.COINS),123);
    assert.ok(tabs.every(items=>items.get(I.COINS)===456));
    assert.equal(p.attrs.get('quest.points'),2);
    assert.deepEqual(p.xp,[[core.Skill.STRENGTH.getIndex(),18650],[core.Skill.DEFENCE.getIndex(),18650]]);
    h.action(p,N.OZIACH,'0KEI_n');
    assert.equal(h.quest.complete(p),false);
    assert.equal(p.attrs.get('quest.points'),2);assert.equal(p.xp.length,2);
  }
});

test('Ernest lever changes reproduce every recorded door bitset, including repeated toggles', () => {
  const h=harness('ErnestTheChicken'),p=player();
  const recorded=[[2,0],[0,0],[1,4],[0,0],[1,4],[3,132],[7,0],[3,132],[11,396],[3,132],[11,396],[9,332],[11,396],[9,332],[8,328],[40,290],[8,328],[24,64],[56,3],[40,290],[56,3],[60,19],[44,306]];
  let previous=0;
  for(const [bits,doors]of recorded){
    const changed=previous^bits,lever=Math.log2(changed);
    assert.ok(Number.isInteger(lever));
    h.hooks.onObjectInteraction[0]({player:p,objectId:146+lever});
    assert.equal(p.configs.get(33),bits<<1);assert.equal(p.configs.get(668),doors,`lever bits${bits}`);previous=bits;
  }
});

test('canonical Blurite mining checks level/pickaxe, rolls at pickaxe intervals, grants17.5XP and respawns after42ticks', () => {
  const Mining=require('../plugins/skills/Mining.plugin');
  const {MapObjects}=require('../dist/game/entity/impl/object/MapObjects');
  const {ItemIds}=require('../dist/util/IdEnums');
  const oldGet=MapObjects.get,oldRandom=Math.random,tasks=[],interactions=new Map(),registered=[],removed=[];
  const position=new core.Location(3050,9570,0),object=new core.GameObject(core.ObjectIdentifiers.BLURITE_ROCKS,position,10,0,null);
  let present=object,level=9;const p=player();p.moveTo(new core.Location(3050,9571,0));p.getHitpoints=()=>10;
  p.getEquipment=()=>({getItems:()=>[]});p.getInventory().getItems=()=>[];p.getInventory().full=()=>{};
  const xp=[];p.getSkillManager=()=>({getCurrentLevel:()=>level,addExperiences:(skill,amount)=>xp.push([skill,amount])});
  p.getMovementQueue=()=>({size:()=>0});p.getForceMovement=()=>null;
  const api=new Proxy({core,
    getTaskManager:()=>({submit(task){task.setRunning(true);tasks.push(task);}}),
    getObjectManager:()=>({register(value){registered.push(value);present=value;},deregister(value){removed.push(value);present=null;}}),
    onObjectInteraction:(name,actions)=>interactions.set(name,actions),emitCustomEvent(){},
  },{get:(target,key)=>target[key]??noop});
  try{
    MapObjects.get=(id)=>present?.getId()===id?present:null;Math.random=()=>0.99;Mining.register(api);
    const mine=()=>interactions.get('Blurite rocks').Mine({player:p,object,definition:{getName:()=> 'Blurite rocks'}});
    p.items.set(ItemIds.BRONZE_PICKAXE,1);mine();assert.ok(p.log.some(row=>row[0]==='text'&&/Mining level of 10 to mine this rock/.test(row[2])));assert.equal(Mining.isMiningActive(p),false);
    level=10;mine();const ticks=n=>{while(n-->0)[...tasks].forEach(task=>task.tick());};
    // Bronze rolls the tick after the swing (+2), then every 8 ticks (+10): the +2 roll fails at 0.99.
    ticks(8);assert.equal(p.items.get(I.BLURITE_ORE),undefined,'failed probability roll is not guaranteed ore');
    Math.random=()=>0;ticks(1);assert.equal(p.items.get(I.BLURITE_ORE),undefined,'no roll between pickaxe intervals');ticks(1);
    assert.equal(p.items.get(I.BLURITE_ORE),1);assert.deepEqual(xp,[[core.Skill.MINING,17.5]]);assert.equal(present.getId(),core.CacheDefinitions.getLocId('rocks1'));
    ticks(41);assert.notEqual(present,object);ticks(1);assert.equal(present,object);
  }finally{MapObjects.get=oldGet;Math.random=oldRandom;}
});


test('Dragon Slayer start warns and changes stage when Guildmaster actually sets the task', () => {
  const h=harness('DragonSlayer'),p=player();p.attrs.set('quest.points',32);
  h.talk(p,N.GUILDMASTER);continueToMenu(h,p);h.choose(p,'Can I have a quest?');h.continueUntil(p,()=>p.text.startsWith('Before starting'));
  assert.match(p.text,/recommended level of 45/);assert.ok(!p.text.includes('skill levels'));p.manager.advance();assert.equal(p.prompt.title,'Start the Dragon Slayer I quest?');
  h.choose(p,'Yes.');assert.equal(h.quest.getStage(p),0);p.manager.advance();assert.equal(h.quest.getStage(p),1);assert.match(p.text,/speak to Oziach/);
});


test('Dragon Slayer low wall plays one delayed climb sound per crossing', () => {
  const h = harness('DragonSlayer'), p = player();
  const location = new core.Location(2846, 9635, 0);
  const click = () => h.clicks.get(core.ObjectIdentifiers.WALL_161)({ player: p, location });
  const sounds = () => p.log.filter(row => row[0] === 'sendSoundEffect');
  p.moveTo(new core.Location(2845, 9635, 0));
  click();
  assert.deepEqual(sounds(), [], 'no sound when refused');
  h.quest.setStage(p, 9);
  click();
  assert.ok(p.forceMovement);
  assert.ok(p.animations.includes(839));
  assert.deepEqual(sounds(), [['sendSoundEffect', 2453, 1, 30]]);
  click();
  h.tick(4);
  assert.deepEqual(sounds(), [['sendSoundEffect', 2453, 1, 30]], 'no second sound on retry or arrival');
  assert.equal(p.getLocation().getX(), 2847);
  click();
  assert.deepEqual(sounds().slice(1), [['sendSoundEffect', 2453, 1, 30]], 'exit plays the same sound immediately');
  click();
  h.tick(4);
  assert.equal(p.getLocation().getX(), 2845);
  assert.equal(sounds().length, 2, 'no duplicate on exit retry or arrival');
});

test('Dragon Slayer logout releases an interrupted wall crossing without a stale exact move', () => {
  const h=harness('DragonSlayer'),p=player();h.quest.setStage(p,9);p.moveTo(new core.Location(2845,9636));
  h.clicks.get(core.ObjectIdentifiers.WALL_161)({player:p});assert.ok(p.forceMovement);assert.equal(p.blocked,true);
  // rev242 capture ticks 3488, 3493, 3547: the crossing message is on the filterable spam channel (105).
  assert.deepEqual(p.log.filter(row=>row[0]==='sendTypedMessage'),[['sendTypedMessage',105,'You climb over the low wall.']]);
  assert.ok(!p.messages.includes('You climb over the low wall.'));
  h.hooks.onPlayerLogout[0]({player:p});assert.equal(p.forceMovement,null);assert.equal(p.blocked,false);h.tick(5);assert.equal(p.getLocation().getX(),2845);
});


test('Dragon Slayer interrupted repairs retain supplies and an interrupted head scene retains the kill', () => {
  const h=harness('DragonSlayer'),p=player();h.quest.setStage(p,3);
  for(const [id,n]of [[I.PLANK,1],[I.STEEL_NAILS,30],[I.HAMMER,1]])p.items.set(id,n);
  h.clicks.get(25036)({player:p});assert.equal(p.items.get(I.PLANK),1);h.hooks.onPlayerLogout[0]({player:p});h.tick(3);
  assert.equal(p.items.get(I.PLANK),1);assert.equal(p.items.get(I.STEEL_NAILS),30);assert.equal(h.quest.getStage(p),3);
  h.quest.setStage(p,9);h.hooks.onNpcDeath[0]({killer:p,npcId:8033,npc:{getLocation:()=>new core.Location(2853,9637)}});
  h.hooks.onPlayerLogout[0]({player:p});h.tick(12);assert.equal(h.quest.varpValue(9,p),9);assert.equal(h.quest.isComplete(p),false);
});


test('legacy completed Dragon Slayer saves finish Oziach congratulations without receiving another reward', () => {
  const h=harness('DragonSlayer'),p=player();h.quest.setStage(p,10);
  assert.match(h.hooks.onNpcDialogueVariant[0]({player:p,npcId:N.OZIACH}).variant,/after-slaying-elvarg/);
  h.action(p,N.OZIACH,'0KEI_n');assert.equal(p.attrs.get('dragon-slayer.oziach-congrats'),true);assert.equal(p.xp.length,0);
  assert.equal(h.hooks.onNpcDialogueVariant[0]({player:p,npcId:N.OZIACH}).page,'Oziach');
});


test('Wormbrain trades the map piece at the item box and thanks the player after Continue', () => {
  const h = harness('DragonSlayer'), p = player();
  h.quest.setStage(p, 2);
  p.attrs.set('dragon-slayer:instructions', 0);
  p.items.set(I.COINS, 10001);
  h.talk(p, N.WORMBRAIN);
  for (const option of [
    "I believe you've got a piece of map that I need.",
    "I suppose I could pay you for the map piece...",
    "Alright then, 10,000 it is.",
  ]) {
    h.continueUntil(p, () => p.prompt);
    h.choose(p, option);
  }
  assert.match(p.text, /10,000 coins it is/);
  assert.equal(p.items.get(I.COINS), 10001);
  p.log.length = 0;
  p.manager.advance();
  const receipt = 'You buy the map piece from Wormbrain.';
  assert.equal(p.text, receipt);
  assert.equal(p.items.get(I.COINS), 1);
  assert.equal(p.items.get(I.MAP_PART_2), 1);
  assert.ok(!p.messages.includes(receipt));
  assert.deepEqual(p.log.filter(row => row[0] === 'sendTypedMessage'),
    [['sendTypedMessage', core.ChatType.MESBOX, receipt]]);
  assert.deepEqual(p.log.filter(row => row[0] === 'sendItemOnInterfaces'),
    [['sendItemOnInterfaces', (193 << 16) | 1, I.MAP_PART_2, 400]]);
  p.manager.advance();
  assert.match(p.text, /Fank you very much/);
  assert.equal(p.items.get(I.COINS), 1);
  assert.equal(p.items.get(I.MAP_PART_2), 1);
});

test('Wormbrain uses the recorded expressions and line breaks for the map piece sale', () => {
  // Rev 243, five normal-world captures, e.g. 654dcbf7 ticks 11176-11206.
  const h = harness('DragonSlayer'), p = player();
  h.quest.setStage(p, 2);
  p.attrs.set('dragon-slayer:instructions', 0);
  p.items.set(I.COINS, 10001);
  const lines = [
    [231, 614, "Whut you want?"],
    [217, 588, "I believe you've got piece of a map that I need."],
    [231, 555, "So? Why should I be giving it to you? What you do<br>for Wormbrain?"],
    [217, 593, "I suppose I could pay you for the map piece. Say, 500<br>coins?"],
    [231, 605, "Me not stoopid, it worth at least 10,000 coins!"],
    [217, 588, "Alright then, 10,000 coins it is."],
    [231, 606, "Fank you very much! Now me can bribe da guards,<br>hehehe."],
  ];
  h.talk(p, N.WORMBRAIN);
  for (const option of [
    "I believe you've got a piece of map that I need.",
    "I suppose I could pay you for the map piece...",
    "Alright then, 10,000 it is.",
  ]) {
    continueToMenu(h, p);
    h.choose(p, option);
  }
  h.continueUntil(p, () => p.text.startsWith('Fank you'));
  assert.deepEqual(p.log.filter(([op]) => op === 'sendInterfaceAnimation'),
    lines.map(([group, seq]) => ['sendInterfaceAnimation', (group << 16) | 2, seq]));
  assert.deepEqual(p.log.filter(([op, uid]) => op === 'text' && (uid & 65535) === 6).map(row => row[2]),
    lines.map(row => row[2]));
  assert.deepEqual(p.log.filter(([op, type]) => op === 'sendTypedMessage' && type === core.ChatType.DIALOGUE).map(row => row[2]),
    lines.map(([group, , text]) => (group === 217 ? 'Parity|' : 'Wormbrain|') + text.replaceAll('<br>', ' ')));
});

test('Wormbrain only shows a receipt when payment and delivery succeed', () => {
  const h = harness('DragonSlayer'), p = player();
  h.quest.setStage(p, 2);
  for (const [coins, full, owned] of [[10001, true, false], [9999, false, false], [20000, false, true]]) {
    p.full = full;
    p.items.set(I.COINS, coins);
    if (owned) p.items.set(I.MAP_PART_2, 1);
    const action = h.action(p, N.WORMBRAIN, 'I8YYjs');
    assert.equal(action.end, true);
    assert.equal(action.box, undefined);
    assert.equal(p.items.get(I.COINS), coins);
    assert.equal(p.items.get(I.MAP_PART_2), owned ? 1 : undefined);
  }
});

test('Dragon Slayer replays captured camera commands in order, with dialogue-triggered pans and timed fire shots', () => {
  const h = harness('DragonSlayer'), p = player();
  h.quest.setStage(p, 8); p.moveTo(new core.Location(3048, 3207, 1));
  h.action(p, N.CAPTAIN_NED, '1nn6tK'); h.tick(19);
  assert.equal(p.log.filter(row => /sendCamera(MoveTo|LookAt)/.test(row[0])).length, 0);
  h.tick(1);
  const area = p.getArea(), origin = area.sourceTile(2056, 5504);
  const directed = () => p.log.filter(row => /sendCamera(MoveTo|LookAt)/.test(row[0])).map(([kind, x, y, height, options]) =>
    [kind, x - origin.getX() + 2056, y - origin.getY() + 5504, height, options]);
  const shot = (kind, x, y, height, rate) => [kind, x, y, height, { rate, rate2: rate, heightRelative: false }];
  assert.deepEqual(directed(), [shot('sendCameraLookAt', 2069, 5517, 25, 232), shot('sendCameraMoveTo', 2077, 5518, 100, 232), shot('sendCameraMoveTo', 2074, 5516, 100, 1)]);
  assert.deepEqual(p.log.filter(row => row[0] === 'sendCameraShake').slice(0, 5), [0, 1, 2, 3, 4].map(axis => ['sendCameraShake', axis, 0]));
  const line = text => { p.log.length = 0; h.line(p, N.CAPTAIN_NED, text).before(); return directed(); };
  assert.deepEqual(line('And this is a mighty fine ship.'), [shot('sendCameraMoveTo', 2073, 5516, 100, 1), shot('sendCameraLookAt', 2066, 5517, 25, 1)]);
  h.tick(30); assert.equal(directed().length, 2, 'waiting on a reply must not advance the next shot');
  assert.deepEqual(line('How much longer until we reach Crandor?'), [shot('sendCameraMoveTo', 2069, 5513, 300, 1), shot('sendCameraLookAt', 2066, 5517, 100, 1)]);
  assert.deepEqual(line("Looks like there's a storm coming up, cap'n."), [shot('sendCameraLookAt', 2064, 5520, 300, 232), shot('sendCameraMoveTo', 2074, 5525, 1500, 232), shot('sendCameraMoveTo', 2064, 5525, 1500, 1)]);
  p.log.length = 0; h.action(p, N.CAPTAIN_NED, '1XD38w');
  assert.deepEqual(directed(), [shot('sendCameraMoveTo', 2072, 5517, 300, 232), shot('sendCameraLookAt', 2062, 5515, 100, 232), shot('sendCameraMoveTo', 2072, 5520, 300, 1)]);
  h.tick(4); p.log.length = 0; h.action(p, N.CAPTAIN_NED, '07qPBA');
  // rev242 ticks 3270-3271: plane 2 on the same tile for one tick, then back.
  const hopFrom = p.getLocation();
  h.tick(1); assert.deepEqual([p.getLocation().getX(), p.getLocation().getY(), p.getLocation().getZ()], [hopFrom.getX(), hopFrom.getY(), 2]);
  h.tick(1); assert.deepEqual([p.getLocation().getX(), p.getLocation().getY(), p.getLocation().getZ()], [hopFrom.getX(), hopFrom.getY(), 1]);
  assert.equal(directed().length, 0);
  h.tick(1); assert.deepEqual(directed(), [shot('sendCameraMoveTo', 2068, 5518, 300, 232), shot('sendCameraLookAt', 2062, 5518, 100, 232), shot('sendCameraMoveTo', 2074, 5526, 300, 1)]);
  h.tick(6); assert.deepEqual(directed().slice(3), [shot('sendCameraMoveTo', 2074, 5526, 600, 232), shot('sendCameraLookAt', 2066, 5517, 100, 232), shot('sendCameraMoveTo', 2064, 5518, 400, 1)]);
  assert.deepEqual(line("We're going to crash!"), [shot('sendCameraMoveTo', 2064, 5518, 400, 2)]);
  p.log.length = 0; h.action(p, N.CAPTAIN_NED, '9r5-VW'); h.tick(2); assert.ok(!p.log.some(row => row[0] === 'sendCameraReset'));
  h.tick(1); assert.equal(p.log.filter(row => row[0] === 'sendCameraReset').length, 1);
  h.tick(1); assert.deepEqual(p.log.filter(row => /sendCamera(MoveTo|LookAt)/.test(row[0])), [shot('sendCameraMoveTo', 2854, 3241, 300, 232), shot('sendCameraLookAt', 2849, 3238, 200, 232)]);
  h.tick(5); assert.deepEqual(p.log.filter(row => row[0] === 'sendCameraUnlock'), [['sendCameraUnlock', false]]);
});

test('Crandor wake-up accepts Continue and the old timeout cannot close a later dialogue', () => {
  const h = harness('DragonSlayer'), p = player();
  h.quest.setStage(p, 8);
  p.moveTo(new core.Location(3048, 3207, 1));
  h.action(p, N.CAPTAIN_NED, '1nn6tK');
  h.tick(20);
  h.action(p, N.CAPTAIN_NED, '9r5-VW');
  h.tick(4);
  assert.match(p.text, /ash-strewn<br>beach/);
  assert.deepEqual(p.log.filter(row => row[0] === 'text' && row[1] === ((229 << 16) | 4)).at(-1),
    ['text', (229 << 16) | 4, 'Click here to continue']);
  h.tick(3);
  assert.equal(p.blocked, true);
  p.manager.advance();
  assert.equal(p.blocked, false);
  assert.equal(p.untargetable, false);
  assert.equal(p.manager.getCurrent(), undefined);
  assert.equal(h.quest.getStage(p), 9);
  const songs = () => p.log.filter(row => row[0] === 'sendSong' && row[1] === 170);
  assert.equal(songs().length, 1);
  const next = new core.StatementDialogue(0, 'Another conversation');
  p.manager.startDialogues(new core.DialogueChainBuilder().add(next));
  h.tick(5);
  assert.equal(p.manager.getCurrent(), next);
  assert.equal(songs().length, 1);
});

test('Elvarg introduction uses both recorded shots and releases the camera only at tick twenty', () => {
  const h = harness('DragonSlayer'), p = player(); h.quest.setStage(p, 9);
  h.clicks.get(core.ObjectIdentifiers.HOLE_40)({ player: p });
  h.tick(3); assert.equal(p.log.filter(row => /sendCamera(MoveTo|LookAt)/.test(row[0])).length, 0);
  // rev242 capture tick 3423 (+3): the player waits out of shot in the scene's south-west corner.
  const corner = p.getArea().sourceTile(2840, 9624);
  assert.deepEqual([p.getLocation().getX(), p.getLocation().getY()], [corner.getX(), corner.getY()]);
  h.tick(1); const area = p.getArea(), origin = area.sourceTile(2816, 9600);
  const directed = () => p.log.filter(row => /sendCamera(MoveTo|LookAt)/.test(row[0])).map(([kind, x, y, height, options]) =>
    [kind, x - origin.getX() + 2816, y - origin.getY() + 9600, height, options]);
  assert.deepEqual(directed(), [
    ['sendCameraLookAt', 2856, 9650, 150, { rate: 232, rate2: 232, heightRelative: false }],
    ['sendCameraMoveTo', 2848, 9639, 475, { rate: 232, rate2: 232, heightRelative: false }],
  ]);
  h.tick(3); assert.deepEqual(directed().slice(2), [
    ['sendCameraLookAt', 2866, 9640, 150, { rate: 2, rate2: 2, heightRelative: false }],
    ['sendCameraMoveTo', 2848, 9639, 250, { rate: 2, rate2: 2, heightRelative: false }],
  ]);
  h.tick(2); assert.deepEqual(p.log.filter(row => row[0] === 'sendSoundEffect' && row[1] === 3753).map(row => row[3]), [25, 50, 75, 100, 125, 150, 175],
    'seven footsteps at +9 (rev242 tick 3429)');
  h.tick(6); assert.ok(p.getArea(), 'private scene remains active through tick fifteen');
  h.tick(1); assert.equal(p.getArea(), null, 'return teleport stays at captured tick sixteen');
  assert.deepEqual([p.getLocation().getX(), p.getLocation().getY()], [2833, 9658], 'the ruin entrance landing (rev242 tick 3436)');
  assert.deepEqual(p.log.filter(row => row[0] === 'sendCameraTranslate'), [['sendCameraTranslate', 2816 - origin.getX(), 9600 - origin.getY()]]);
  assert.equal(p.blocked, true);
  const returnedAt = p.getLocation();
  h.clicks.get(core.ObjectIdentifiers.HOLE_40)({ player: p });
  h.clicks.get(core.ObjectIdentifiers.CLIMBING_ROPE_13)({ player: p });
  h.clicks.get(core.ObjectIdentifiers.WALL_161)({ player: p });
  assert.equal(p.getLocation(), returnedAt, 'repeat entrance/rope/wall clicks cannot replace the deferred release');
  assert.equal(p.forceMovement, undefined);
  assert.equal(p.attrs.get('dragon-slayer.shortcut'), undefined);
  h.tick(3); assert.ok(!p.log.some(row => row[0] === 'sendCameraReset'));
  h.tick(1); assert.deepEqual(p.log.filter(row => /sendCamera(Unlock|Reset)/.test(row[0])), [['sendCameraUnlock', false], ['sendCameraReset']]);
  assert.equal(p.getArea(), null); assert.equal(p.blocked, false);
});


test('interrupting Elvarg introduction after the return cancels its delayed shot release and clears the camera', () => {
  const h = harness('DragonSlayer'), p = player(); h.quest.setStage(p, 9);
  h.clicks.get(core.ObjectIdentifiers.HOLE_40)({ player: p }); h.tick(16);
  assert.equal(p.getArea(), null); assert.equal(p.blocked, true);
  h.hooks.onPlayerLogout[0]({ player: p }); assert.equal(p.blocked, false);
  const resetCount = p.log.filter(row => row[0] === 'sendCameraReset').length;
  assert.equal(resetCount, 1); assert.deepEqual(p.log.filter(row => row[0] === 'sendCameraUnlock'), [['sendCameraUnlock', false]]);
  h.tick(5); assert.equal(p.log.filter(row => row[0] === 'sendCameraReset').length, resetCount);
});

// Regression: use the production Player's lazy bank array and container methods.
const { Player: ProductionPlayer } = require('../dist/game/entity/impl/player/Player');
for (const scenario of ['carried-head-lazy-tabs', 'no-head-lazy-tabs', 'banked-head-null-search-tab']) {
  test(`Dragon Slayer ${scenario}: normal Oziach completion grants both XP rewards`, () => {
    const h = harness('DragonSlayer'), p = player();
    const productionPlayer = new ProductionPlayer(null);
    p.banks = productionPlayer.getBanks();
    p.getBanks = ProductionPlayer.prototype.getBanks.bind(p);
    p.getBank = ProductionPlayer.prototype.getBank.bind(p);
    p.setBank = ProductionPlayer.prototype.setBank.bind(p);
    p.isSearchingBank = () => false;
    p.getCurrentBankTab = () => 0;
    p.getInterfaceId = () => -1;
    p.getStatus = () => null;
    const inventory = new core.Inventory(p);
    p.getInventory = () => inventory;
    inventory.adds(I.COINS, 123);
    if (scenario === 'carried-head-lazy-tabs') inventory.adds(I.ELVARGS_HEAD, 1);
    if (scenario === 'banked-head-null-search-tab') {
      for (let tab = 0; tab < core.Bank.BANK_SEARCH_TAB_INDEX; tab++) p.getBank(tab);
      p.getBank(0).adds(I.ELVARGS_HEAD, 1);
      // A normal login never restores the ephemeral search tab.
      p.setBank(core.Bank.BANK_SEARCH_TAB_INDEX, null);
    }
    h.quest.setStage(p, 9);
    p.attrs.set('dragon-slayer:elvarg-killed', 1);
    const nullTabs = p.getBanks().flatMap((bank, tab) => bank === null ? [tab] : []);
    let failure;
    try {
      h.talk(p, N.OZIACH);
      h.continueUntil(p, () => h.quest.isComplete(p));
    } catch (error) { failure = error; }
    const receipt = {
      scenario, nullTabs,
      failure: failure ? { name: failure.name, message: failure.message, stack: failure.stack } : null,
      stage: h.quest.getStage(p), questPoints: p.attrs.get('quest.points'), xp: p.xp,
      inventoryHead: inventory.getAmount(I.ELVARGS_HEAD), coins: inventory.getAmount(I.COINS),
      repeatCompletion: h.quest.complete(p),
    };
    assert.equal(failure, undefined, 'normal completion must not throw on production lazy banks');
    assert.deepEqual(p.xp, [[core.Skill.STRENGTH.getIndex(),18650],[core.Skill.DEFENCE.getIndex(),18650]]);
    assert.equal(receipt.stage, 10);
    assert.equal(receipt.questPoints, 2);
    assert.equal(receipt.inventoryHead, 0);
    assert.equal(receipt.coins, 123);
    assert.equal(receipt.repeatCompletion, false);
  });
}

// Melzar's Maze doors and the Oracle's riddle door are walked through (ForceMovement, as Doors.plugin's pass-through gates),
// never teleported. The player stays put until the walk lands; keys and offerings are never lost to a walk that did not happen.
const doorObject = (x, y, face = 0) => ({ getFace: () => face, getLocation: () => new core.Location(x, y, 0), getId: () => 0 });
const toggleDoor = (h, p, objectId, object) => {
  const request = { player: p, objectId, object, location: { x: object.getLocation().getX(), y: object.getLocation().getY(), z: 0 },
    clickType: 1, handled: false, definition: { getInteractions: () => ['Open'] } };
  h.emit('door:toggle', request); return request;
};
const at = p => [p.getLocation().getX(), p.getLocation().getY()];

test('Melzar maze door: unlocking walks the player across and spends the key on arrival', () => {
  const h = harness('DragonSlayer'), p = player(); h.quest.setStage(p, 2);
  const door = doorObject(2931, 9640); p.items.set(I.KEY_3, 1); p.moveTo(new core.Location(2932, 9640, 0));
  assert.equal(toggleDoor(h, p, core.ObjectIdentifiers.RED_DOOR, door).handled, true);
  assert.deepEqual(at(p), [2932, 9640], 'the player is not teleported');
  assert.ok(p.forceMovement, 'a walk is under way');
  assert.equal(p.items.get(I.KEY_3), 1, 'the key is only spent when the walk lands');
  assert.equal(p.forceMovement.getReverseSpeed(), 60, 'two tiles take two ticks (30 client cycles per tile), as the gate crossing paces them');
  assert.equal(p.forceMovement.getAnimation(), 819);
  h.tick(1);
  assert.deepEqual(at(p), [2932, 9640], 'one tile per tick: halfway is not across'); assert.equal(p.items.get(I.KEY_3), 1);
  h.tick(1);
  assert.deepEqual(at(p), [2930, 9640]); assert.equal(p.forceMovement, null);
  assert.equal(p.items.get(I.KEY_3), 0); assert.match(p.messages.at(-1), /disintegrates/);
});

test('Melzar maze door: a walk cancelled by logout keeps the key and leaves the player free to retry', () => {
  const h = harness('DragonSlayer'), p = player(); h.quest.setStage(p, 2);
  const door = doorObject(2931, 9640); p.items.set(I.KEY_3, 1); p.moveTo(new core.Location(2932, 9640, 0));
  toggleDoor(h, p, core.ObjectIdentifiers.RED_DOOR, door);
  h.hooks.onPlayerLogout[0]({ player: p }); h.tick(2);
  assert.deepEqual(at(p), [2932, 9640]); assert.equal(p.forceMovement, null);
  assert.equal(p.items.get(I.KEY_3), 1, 'no key lost for a crossing that never happened');
  toggleDoor(h, p, core.ObjectIdentifiers.RED_DOOR, door); h.tick(2);
  assert.deepEqual(at(p), [2930, 9640]); assert.equal(p.items.get(I.KEY_3), 0);
});

test('Melzar maze door: clicking again mid-walk does not spend a second key', () => {
  const h = harness('DragonSlayer'), p = player(); h.quest.setStage(p, 2);
  const door = doorObject(2931, 9640); p.items.set(I.KEY_3, 2); p.moveTo(new core.Location(2932, 9640, 0));
  toggleDoor(h, p, core.ObjectIdentifiers.RED_DOOR, door); toggleDoor(h, p, core.ObjectIdentifiers.RED_DOOR, door); h.tick(3);
  assert.deepEqual(at(p), [2930, 9640]); assert.equal(p.items.get(I.KEY_3), 1);
});

test('Melzar brown exit door walks the player out instead of teleporting', () => {
  const h = harness('DragonSlayer'), p = player(); p.moveTo(new core.Location(2928, 9649, 0));
  const door = doorObject(2927, 9649), event = { player: p, object: door, objectId: core.ObjectIdentifiers.EXIT_DOOR, location: door.getLocation(), handled: false };
  h.clicks.get(core.ObjectIdentifiers.EXIT_DOOR)(event);
  assert.equal(event.handled, true); assert.deepEqual(at(p), [2928, 9649]); assert.ok(p.forceMovement);
  h.tick(1); assert.deepEqual(at(p), [2928, 9649]); h.tick(1);
  assert.deepEqual(at(p), [2926, 9649]); assert.equal(p.forceMovement, null);
});

test('Riddle door: the offerings are spent first, the door opens a tick later, and only then does the player walk through', () => {
  const O = core.ObjectIdentifiers, h = harness('DragonSlayer'), p = player(); h.quest.setStage(p, 3);
  p.attrs.set('dragon-slayer.oracle', 2); p.moveTo(new core.Location(3049, 9839, 0));
  const object = doorObject(3050, 9839), offerings = [I.SILK, I.UNFIRED_BOWL, I.LOBSTER_POT, I.WIZARDS_MIND_BOMB];
  for (const id of offerings) p.items.set(id, 1);
  for (const id of offerings) h.hooks.onItemOnObject[0]({ player: p, itemId: id, itemSlot: [...p.items.keys()].indexOf(id), objectId: O.MAGIC_DOOR_6, object });
  for (const id of offerings) assert.equal(p.items.get(id), 0);
  assert.equal(p.items.get(I.BEER_GLASS), 1);
  assert.deepEqual(at(p), [3049, 9839]); assert.ok(!p.messages.includes('The door opens...')); assert.equal(p.forceMovement ?? null, null);
  h.tick(1);
  assert.equal(p.messages.at(-1), 'The door opens...'); assert.ok(p.log.some(row => row[0] === 'sendObjectAnimation'));
  assert.deepEqual(at(p), [3049, 9839], 'the door has opened but the player has not been moved yet'); assert.ok(p.forceMovement, 'now walking through');
  assert.equal(p.forceMovement.getReverseSpeed(), 60);
  h.tick(1); assert.deepEqual(at(p), [3049, 9839]);
  h.tick(1);
  assert.deepEqual(at(p), [3051, 9839]); assert.equal(p.forceMovement, null);
});

test('Riddle door: a walk cancelled mid-way keeps the offerings, and the opened door can be walked through again', () => {
  const O = core.ObjectIdentifiers, h = harness('DragonSlayer'), p = player(); h.quest.setStage(p, 3);
  p.attrs.set('dragon-slayer.oracle', 3); p.attrs.set('dragon-slayer:offerings', 15); p.moveTo(new core.Location(3049, 9839, 0));
  const object = doorObject(3050, 9839);
  h.clicks.get(O.MAGIC_DOOR_6)({ player: p, object, location: object.getLocation(), handled: false });
  assert.ok(p.forceMovement); assert.deepEqual(at(p), [3049, 9839]);
  h.hooks.onPlayerDisconnect[0]({ player: p }); h.tick(2);
  assert.deepEqual(at(p), [3049, 9839]); assert.equal(p.forceMovement, null); assert.equal(p.attrs.get('dragon-slayer:offerings'), 15);
  h.clicks.get(O.MAGIC_DOOR_6)({ player: p, object, location: object.getLocation(), handled: false }); h.tick(2);
  assert.deepEqual(at(p), [3051, 9839]);
});

test('Melzar maze door: dying mid-walk (death clears the force movement) keeps the key and strands nothing', () => {
  const h = harness('DragonSlayer'), p = player(); h.quest.setStage(p, 2);
  const door = doorObject(2931, 9640); p.items.set(I.KEY_3, 1); p.moveTo(new core.Location(2932, 9640, 0));
  toggleDoor(h, p, core.ObjectIdentifiers.RED_DOOR, door); h.tick(1);
  p.setForceMovement(null); h.tick(3);
  assert.deepEqual(at(p), [2932, 9640]); assert.equal(p.items.get(I.KEY_3), 1);
  toggleDoor(h, p, core.ObjectIdentifiers.RED_DOOR, door); h.tick(2);
  assert.deepEqual(at(p), [2930, 9640], 'the door can be tried again: no walk token was left behind'); assert.equal(p.items.get(I.KEY_3), 0);
});

test('A door walk does not hold the quest action token, so a ship repair clicked during it still starts', () => {
  const h = harness('DragonSlayer'), p = player(); h.quest.setStage(p, 4);
  const door = doorObject(2931, 9640); p.items.set(I.KEY_3, 1); p.moveTo(new core.Location(2932, 9640, 0));
  p.items.set(I.PLANK, 3); p.items.set(I.STEEL_NAILS, 90); p.items.set(I.HAMMER, 1);
  toggleDoor(h, p, core.ObjectIdentifiers.RED_DOOR, door); assert.ok(p.forceMovement);
  h.clicks.get(25036)({ player: p });
  assert.ok(p.animations.includes(3676), 'the repair began while the door walk was under way');
});

function klarenseOffer(coins = 2000) {
  const h = harness('DragonSlayer'), p = player();
  h.quest.setStage(p, 2);
  p.items.set(I.COINS, coins);
  h.talk(p, N.KLARENSE);
  continueToMenu(h, p);
  h.choose(p, "I'd like to buy her.");
  continueToMenu(h, p);
  h.choose(p, 'Yep, sounds good.');
  assert.equal(p.text, 'Yep, sounds good.');
  return { h, p };
}

test('Klarense sale matches the recorded speeches and charges on confirmation', () => {
  const { h, p } = klarenseOffer();
  assert.equal(p.items.get(I.COINS), 2000);
  assert.equal(h.quest.getStage(p), 2);
  p.manager.advance();
  assert.equal(p.items.get(I.COINS), 0);
  assert.equal(h.quest.getStage(p), 3);
  const lines = [
    [231,590,"Hello there! Interested in buying this fine ship? I'm<br>sure I can offer her to you for a much better price<br>than any of those shipwrights ask for!"],
    [217,554,"A much better price? What's the catch?"],
    [231,588,"Well, she's not quite seaworthy right now..."],
    [217,554,"Not seaworthy? Why would I want to buy her then?"],
    [231,569,"Because this isn't just any ship! This is the Lady<br>Lumbridge, one of the last Crandorian ships! Despite her<br>size, she's one of the most agile ship around!"],
    [217,554,"Except she's not seaworthy..."],
    [231,567,"No, but a bit of work will quickly sort that out!"],
    [217,554,"I'd like to buy her."],
    [231,569,"Of course! How does 2,000 coins sound? I'll even<br>throw in my cabin boy, Jenkins, for free! He'll swab the<br>decks and splice the mainsails for you!"],
    [217,567,"Yep, sounds good."],
    [231,567,"Okey-dokey! She's all yours!"],
  ];
  assert.deepEqual(p.log.filter(([op]) => op === 'sendInterfaceAnimation'),
    lines.map(([group, seq]) => ['sendInterfaceAnimation', (group << 16) | 2, seq]));
  assert.deepEqual(p.log.filter(([op, uid]) => op === 'text' && (uid & 65535) === 6).map(row => row[2]),
    lines.map(row => row[2]));
  assert.deepEqual(p.log.filter(([op, type]) => op === 'sendTypedMessage' && type === core.ChatType.DIALOGUE).map(row => row[2]),
    lines.map(([group, , text]) => (group === 217 ? 'Parity|' : 'Klarense|') + text.replaceAll('<br>', ' ')));
});

test('Klarense cannot confirm a stale purchase or take another fee', () => {
  for (const [coins, stage] of [[1999, 2], [2000, 3]]) {
    const { h, p } = klarenseOffer();
    p.items.set(I.COINS, coins);
    h.quest.setStage(p, stage);
    p.manager.advance();
    assert.equal(p.manager.getCurrent(), undefined);
    assert.equal(p.items.get(I.COINS), coins);
    assert.equal(h.quest.getStage(p), stage);
    assert.ok(!p.text.includes('all yours'));
  }
});

test('Klarense keeps the insufficient funds response', () => {
  const { h, p } = klarenseOffer(1999);
  p.manager.advance();
  assert.match(p.text, /don't have that kind of money/);
  assert.equal(p.items.get(I.COINS), 1999);
  assert.equal(h.quest.getStage(p), 2);
});

test('Dragon Slayer assembles the map before Continue and shows the completed map once (rev 243 tick 19594)', () => {
  const h = harness('DragonSlayer');
  const parts = [I.MAP_PART, I.MAP_PART_2, I.MAP_PART_3];
  const line = 'You put the three pieces together and assemble a map<br>that shows the route through the reefs to Crandor.';
  for (const usedItemId of parts) for (const usedWithItemId of parts) {
    if (usedItemId === usedWithItemId) continue;
    const p = player();
    for (const id of parts) p.items.set(id, 1);
    const event = { player: p, usedItemId, usedWithItemId, handled: false };
    h.hooks.onItemOnItem[0](event);
    assert.equal(event.handled, true);
    assert.deepEqual(parts.map(id => p.items.get(id)), [0, 0, 0]);
    assert.equal(p.items.get(I.CRANDOR_MAP), 1);
    assert.deepEqual(p.messages, []);
    assert.deepEqual(p.log.filter(row => row[0] === 'sendTypedMessage'),
      [['sendTypedMessage', core.ChatType.MESBOX, line.replace('<br>', ' ')]]);
    assert.deepEqual(p.log.filter(row => row[0] === 'sendItemOnInterfaces'),
      [['sendItemOnInterfaces', (193 << 16) | 1, I.CRANDOR_MAP, 400]]);
    assert.equal(p.text, line);
    assert.ok(p.manager.getCurrent());
    p.manager.advance();
    assert.ok(!p.manager.getCurrent());
    assert.equal(p.items.get(I.CRANDOR_MAP), 1);
  }
});

test('Dragon Slayer leaves two map pieces intact and ignores self-use', () => {
  const h = harness('DragonSlayer'), p = player();
  p.items.set(I.MAP_PART, 1);
  p.items.set(I.MAP_PART_2, 1);
  const event = { player: p, usedItemId: I.MAP_PART, usedWithItemId: I.MAP_PART, handled: false };
  h.hooks.onItemOnItem[0](event);
  assert.equal(event.handled, false);
  event.usedWithItemId = I.MAP_PART_2;
  h.hooks.onItemOnItem[0](event);
  assert.equal(event.handled, true);
  assert.deepEqual(p.messages, ['You still need one more piece of map.']);
  assert.deepEqual([...p.items], [[I.MAP_PART, 1], [I.MAP_PART_2, 1]]);
  assert.ok(!p.manager.getCurrent());
});
