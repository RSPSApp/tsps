// Run from server after yarn build: node --test tests/f2p-coastal-parity.test.cjs
const assert = require('node:assert/strict');
const { test, before } = require('node:test');
const freeToAct = require('./free-to-act.cjs');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
const { PluginManager } = require('../dist/plugins/PluginManager');
const { getRegisteredQuests } = require('../plugins/quests/QuestRuntime');
const { Inventory } = require('../dist/game/model/container/impl/Inventory');
const { MAX_STACK_AMOUNT } = require('../dist/game/model/container/StackType');
const core = PluginManager.getCoreApi();
before(async () => {
  await require('../dist/game/cache/CachePipeline').CachePipeline.initialize(require('node:path').resolve(__dirname, '..'));
});
const sharedButtons = new Map();
let actorIndex = 1;
function register(name, key) {
  const hooks = new Map(), custom = new Map(), buttons = sharedButtons, namedNpc = new Map();
  const spawned = [], removed = [], ground = [], prompts = [], areas = [], tasks = [];
  const api = new Proxy({
    core: { ...core, TaskManager: {
      submit: (task) => { task.setRunning(true); tasks.push(task); },
      cancelTasks: (key) => tasks.filter((task) => task.key === key).forEach((task) => task.stop()),
    } }, persistAttribute() {}, registerArea: (area) => areas.push(area),
    onCustomEvent: (event, fn) => { if (!custom.has(event)) custom.set(event, []); custom.get(event).push(fn); },
    emitCustomEvent: (event, payload) => { for (const fn of custom.get(event) || []) fn(payload); },
    onInterfaceActionButton: (ids, fn) => { for (const id of [].concat(ids)) buttons.set(id, fn); },
    onNpcInteraction: (nameOrFn, actions) => {
      if (typeof nameOrFn === 'function') hooks.set('onNpcInteraction', [nameOrFn]);
      else for (const [action, fn] of Object.entries(actions)) namedNpc.set(`${nameOrFn}:${action}`, fn);
    },
    onNpcsInteraction: (names, actions) => {
      for (const name of names) for (const [action, fn] of Object.entries(actions)) namedNpc.set(`${name}:${action}`, fn);
    },
    getItemOnGroundManager: () => ({
      registerLocation: (owner, item, location) => { ground.push({ owner, item, location }); }, getGroundItem: () => null,
    }),
    spawnNpc: (definition) => {
      let area = null, transform = -1, hp = 7;
      const index = actorIndex++;
      const npc = { definition, getId: () => definition.id, getOwner: () => definition.owner,
        getLocation: () => new core.Location(definition.x, definition.y, definition.z),
        moveTo: (tile) => { definition.x = tile.getX(); definition.y = tile.getY(); definition.z = tile.getZ(); },
        getDefinition: () => core.NpcDefinition.forId(definition.id),
        getHitpoints: () => hp, setHitpoints: (value) => { hp = value; },
        getNpcTransformationId: () => transform, setNpcTransformationId: (value) => { transform = value; },
        getArea: () => area, setArea: (value) => { area = value; },
        isPlayer: () => false, isNpc: () => true, getAsNpc: () => npc, getIndex: () => index,
        getCombat: () => ({ reset() {}, attack() {} }), isRegistered: () => true, forceChat() {},
        // what the scene made this actor play, for the tests that care
        animations: [], graphics: [],
        performAnimation: (animation) => { npc.animations.push(animation.getId()); },
        performGraphic: (graphic) => { npc.graphics.push(graphic.id); },
      };
      spawned.push(npc); return npc;
    },
    removeNpc: (npc) => removed.push(npc),
    sendMultiChatboxPrompt: (player, title, ...options) => prompts.push({ player, title, options }),
  }, { get(target, prop) {
    if (prop in target) return target[prop];
    return (...args) => {
      const fn = args.findLast((arg) => typeof arg === 'function')
        || Object.values(args.at(-1) || {}).find((value) => typeof value === 'function');
      if (fn) { if (!hooks.has(prop)) hooks.set(prop, []); hooks.get(prop).push(fn); }
    };
  } });
  require(`../plugins/quests/quests/${name}.Quest`)(api);
  return { api, hooks, custom, buttons, namedNpc, spawned, removed, ground, prompts, areas,
    quest: getRegisteredQuests().findLast((quest) => quest.key === key),
    emit: (event, payload) => api.emitCustomEvent(event, payload),
    call: (event, payload) => { for (const fn of hooks.get(event) || []) fn(payload); },
    tick: (count) => { while (count-- > 0) [...tasks].forEach((task) => task.tick()); },
  };
}
function player() {
  let generation = 0;
  const movement = { reset() { return this; }, setBlockMovement() { generation++; return this; }, getBlockMovementGeneration: () => generation, addSteps: (value) => { location = value; } };
  const attributes = new Map(), items = new Map(), bank = new Map(), packets = [], messages = [], equipment = [], xp = [];
  let location = new core.Location(3228, 3369, 0), area = null, transform = -1, running = false;
  const index = actorIndex++;
  const inventory = {
    get(slot) { return { getId: () => [...items.keys()][slot] }; },
    deleteAtSlot(slot, amount) { this.deleteNumber(this.get(slot).getId(), amount); },
    getAmount: (id) => items.get(id) || 0,
    getAddableAmount: (item) => {
      assert.equal(item.getId(), core.ItemIdentifiers.COINS, 'this mock only models coin capacity');
      const held = items.get(item.getId()) || 0;
      return held || inventory.getFreeSlots() > 0 ? Math.min(item.getAmount(), MAX_STACK_AMOUNT - held) : 0;
    },
    adds: (id, amount) => items.set(id, (items.get(id) || 0) + amount),
    forceAdd: (_player, item) => items.set(item.getId(), (items.get(item.getId()) || 0) + item.getAmount()),
    deleteNumber: (id, amount) => items.set(id, Math.max(0, (items.get(id) || 0) - amount)),
    getFreeSlots: () => 28 - [...items].reduce((sum, [id, amount]) => sum + (id === 995 ? Number(amount > 0) : amount), 0),
    isFull: () => inventory.getFreeSlots() <= 0,
    refreshItems() {},
  };
  let packet;
  packet = new Proxy({
    getVarbit: id => packets.findLast(([method, bit]) => method === 'sendVarbit' && bit === id)?.[2] ?? 0,
  }, { get: (target, method) => target[method] ?? ((...args) => { packets.push([method, ...args]); return packet; }) });
  const p = { attributes, items, bank, equipment, packets, messages, xp,
    getAttribute: (key) => attributes.get(key), setAttribute: (key, value) => attributes.set(key, value),
    getInventory: () => inventory, getBanks: () => [{ getAmount: (id) => bank.get(id) || 0 }],
    getEquipment: () => ({ getItems: () => equipment, get: () => null, refreshItems() {} }), getLocation: () => location,
    getSpellbook: () => ({ getInterfaceId: () => 938 }),
    getPrivateArea: () => area instanceof core.PrivateArea ? area : null, getUsername: () => 'QuestTester', getDisplayName: () => 'QuestTester', getPacketSender: () => packet,
    getFrameUpdater: () => ({ clear() {} }),
    getDialogueManager: () => ({ reset() {}, startDialogues() {}, isActive: () => false }),
    getSkillManager: () => ({ getCombatLevel: () => 20, getCurrentLevel: () => 1, addExperiences: (skill, amount) => xp.push([skill.getIndex(), amount]) }),
    sendMessage: (message) => messages.push(message), isPlayer: () => true, isNpc: () => false,
    getAsPlayer: () => p, getIndex: () => index, getArea: () => area, setArea: (value) => { area = value; },
    moveTo: (value) => { location = value; }, getMovementQueue: () => movement, isDyingReturn: () => false,
    isRunningReturn: () => running, setRunning: (value) => { running = value; },
    setUntargetable() {}, setNpcTransformationId: (value) => { transform = value; },
    getNpcTransformationId: () => transform, performAnimation() {}, performGraphic() {},
    getCombat: () => ({ reset() {} }),
  };
  return freeToAct(p);
}
const choose = (prompt, label) => {
  const index = prompt.options.indexOf(label); assert.ok(index >= 0, `missing choice ${label}`); prompt.options[index + 1]();
};


test("Witch's Potion starts on the ingredient line, consumes at ready, and completes after drinking continues", () => {
  const q = register('WitchsPotion', 'witchs_potion'), p = player();
  q.emit('npc-dialogue:hook', { player: p, npcId: core.NpcIdentifiers.HETTY, hook: 'quest:witch-s-potion:start' });
  assert.equal(q.quest.getStage(p), 0);
  const line = { player: p, npcId: core.NpcIdentifiers.HETTY, text: "You need an eye of newt, a rat's tail, an onion... Oh and a piece of burnt meat." };
  q.emit('npc-dialogue:line', line); line.before(); assert.equal(q.quest.getStage(p), 1);
  for (const id of [221, 300, 1957, 2146]) p.items.set(id, 1);
  const handin = { player: p, npcId: core.NpcIdentifiers.HETTY, stepId: 'Q5Eb7j' };
  q.emit('npc-dialogue:action', handin); assert.equal(handin.box.statement, true); assert.equal(p.items.get(221), 1);
  const ready = { player: p, npcId: core.NpcIdentifiers.HETTY, text: 'Ok, now drink from the cauldron.' };
  q.emit('npc-dialogue:line', ready); ready.before(); assert.equal(q.quest.getStage(p), 2);
  assert.equal(p.items.get(221), 0);
  const drink = { player: p, npcId: core.NpcIdentifiers.HETTY, stepId: 'oLsPKg' };
  q.emit('npc-dialogue:action', drink); assert.equal(drink.box.statement, true); assert.equal(q.quest.getStage(p), 2);
  q.emit('npc-dialogue:action', { player: p, npcId: core.NpcIdentifiers.HETTY, stepId: 'OpbvIv' });
  assert.equal(q.quest.getStage(p), 3); assert.deepEqual(p.xp, [[core.Skill.MAGIC.getIndex(), 325]]);
});

test("Pirate's Treasure awards a casket after the four-tick dig and only opens its contents once", () => {
  const q = register('PiratesTreasure', 'pirates_treasure'), p = player(); q.quest.setStage(p, 3);
  p.moveTo(new core.Location(2999, 3383, 0)); p.attributes.set('pirates-treasure.dug', 1); p.items.set(952, 1);
  q.call('onCanUseItem', { player: p, itemId: 952, option: 'Dig' });
  assert.equal(q.quest.getStage(p), 3); q.tick(3); assert.equal(q.quest.getStage(p), 3); q.tick(1);
  assert.equal(q.quest.getStage(p), 4); assert.equal(p.items.get(7956), 1); assert.equal(p.items.get(995), undefined);
  q.call('onItemAction', { player: p, itemId: 7956, option: 'Open' });
  assert.equal(p.items.get(7956), 0); assert.equal(p.items.get(995), 450); assert.equal(p.items.get(1635), 1); assert.equal(p.items.get(1605), 1);
  assert.ok(p.packets.some(([method, id]) => method === 'sendSoundEffect' && id === 52), 'chest_open on the casket, as captured');
  q.call('onItemAction', { player: p, itemId: 7956, option: 'Open' }); assert.equal(p.items.get(995), 450);
});

test("Pirate note renders the captured handwriting and the first dig summons the correct hostile gardener", () => {
  const q = register('PiratesTreasure', 'pirates_treasure'), p = player(); q.quest.setStage(p, 2); p.items.set(433, 1);
  q.call('onItemAction', { player: p, itemId: 433, option: 'Read' });
  assert.equal(q.quest.getStage(p), 3);
  assert.ok(p.packets.some(([method, text, uid]) => method === 'sendString' && uid === ((222 << 16) | 6) && text === 'Saradomin points to the X which marks the spot.'));
  assert.ok(p.packets.some(([method, script, args]) => method === 'sendInterfaceScript' && script === 2524 && args[0] === -1),
    'toplevel_mainmodal_open with no background before the note, as captured');
  p.moveTo(new core.Location(2999, 3383, 0)); q.call('onCanUseItem', { player: p, itemId: 952, option: 'Dig' });
  // The rev 242 capture adds gardener 3651 at 3001,3386 facing south-west, and the dig plays digspade 1470.
  assert.equal(q.spawned[0].getId(), 3651);
  assert.deepEqual([q.spawned[0].getLocation().getX(), q.spawned[0].getLocation().getY()], [3001, 3386]);
  assert.equal(q.spawned[0].definition.face, 5);
  assert.ok(p.packets.some(([method, id]) => method === 'sendSoundEffect' && id === 1470));
  q.call('onCanUseItem', { player: p, itemId: 952, option: 'Dig' }); q.tick(5); assert.equal(q.quest.getStage(p), 3);
  q.call('onPlayerLogout', { player: p }); assert.ok(q.removed.includes(q.spawned[0]));
});

test("Pirate's Treasure crate packing uses the captured message boxes and Luthas pays with his line", () => {
  const q = register('PiratesTreasure', 'pirates_treasure'), p = player();
  q.quest.setStage(p, 1);
  const crate = core.ObjectIdentifiers.CRATE_15;
  const interactions = { getInteractions: () => ['Search', 'Fill'] };

  // An empty crate: captured game message, not "The crate has 0 bananas inside."
  q.call('onObjectInteraction', { player: p, objectId: crate, clickType: 1, definition: interactions });
  assert.deepEqual(p.messages, ['The crate is completely empty.']);

  // Without Luthas's employment the crate refuses the banana (rsprox 4287).
  p.items.set(1963, 1);
  q.call('onItemOnObject', { player: p, objectId: crate, itemId: 1963, itemSlot: 0 });
  assert.deepEqual(p.messages, ['The crate is completely empty.', 'Why would I want to do that?']);
  assert.equal(p.items.get(1963), 1);

  // A single banana is a message box, not game chat.
  p.attributes.set('pirates-treasure.employment', 1);
  q.call('onItemOnObject', { player: p, objectId: crate, itemId: 1963, itemSlot: 0 });
  assert.equal(p.attributes.get('pirates-treasure.bananas'), 1);
  const boxes = () => p.packets.filter(([method, , uid]) => method === 'sendString' && uid === ((229 << 16) | 3))
    .map(([, text]) => text);
  assert.deepEqual(boxes(), ['You pack a banana into the crate.']);

  // Packing every carried banana is "pack all", even the ninth that fills it (rev 242 capture, tick 660).
  p.items.set(1963, 9);
  q.call('onObjectInteraction', { player: p, objectId: crate, clickType: 2, definition: interactions });
  assert.equal(p.attributes.get('pirates-treasure.bananas'), 10);
  assert.equal(p.items.get(1963), 0);
  assert.deepEqual(boxes(), ['You pack a banana into the crate.', 'You pack all your bananas into the crate.']);

  // "Fill" is the crate filling up with bananas left over (rsprox 4287: 12 carried).
  const spare = player();
  spare.attributes.set('pirates-treasure.employment', 1);
  spare.items.set(1963, 12);
  q.call('onObjectInteraction', { player: spare, objectId: crate, clickType: 2, definition: interactions });
  assert.equal(spare.attributes.get('pirates-treasure.bananas'), 10);
  assert.equal(spare.items.get(1963), 2);
  assert.ok(spare.packets.some(([method, text, uid]) => method === 'sendString' && uid === ((229 << 16) | 3) && text === 'You fill the crate with bananas.'));

  // Paying for the full crate: dialogue action then the captured game message.
  q.emit('npc-dialogue:action', { player: p, npcId: core.NpcIdentifiers.LUTHAS, stepId: '1YHx0E' });
  assert.equal(p.attributes.get('pirates-treasure.bananas'), 0);
  assert.deepEqual(p.messages, ['The crate is completely empty.', 'Why would I want to do that?', 'Luthas hands you 30 coins.']);
  assert.equal(p.items.get(995), 30);

  // The other variant has the transcript's own message step (A0JWWz) before the coins (76-Dox): the line is sent once.
  p.attributes.set('pirates-treasure.bananas', 10);
  const message = { player: p, npcId: core.NpcIdentifiers.LUTHAS, stepId: 'A0JWWz', kind: 'message', handled: false };
  q.emit('npc-dialogue:action', message);
  assert.equal(message.handled, true, 'NpcDialogues sends an unhandled message step itself, so this one is handled');
  q.emit('npc-dialogue:action', { player: p, npcId: core.NpcIdentifiers.LUTHAS, stepId: '76-Dox' });
  assert.equal(p.messages.filter((m) => m === 'Luthas hands you 30 coins.').length, 2, 'one line per payment');
  assert.equal(p.items.get(995), 60);
});

const furnace = { getName: () => 'Furnace' };
const smeltAt = (q, p) => { const event = { player: p, objectId: 24009, option: 'smelt', definition: furnace }; q.call('onBeforeObjectInteraction', event); return event; };

test('as captured: Smelt on a furnace makes the Prince Ali key with no prompt, and smelting keeps other cases', () => {
  const q = register('PrinceAliRescue', 'prince_ali_rescue'), p = player();
  p.items.set(2423, 1); p.items.set(2349, 1);
  q.quest.setStage(p, 10); assert.equal(smeltAt(q, p).handled, undefined, 'before Osman the furnace smelts normally');
  q.quest.setStage(p, 20); p.items.delete(2349);
  assert.equal(smeltAt(q, p).handled, undefined, 'without a bronze bar the furnace smelts normally');
  p.items.set(2349, 1);
  assert.equal(smeltAt(q, p).handled, true); assert.equal(q.prompts.length, 0);
  assert.equal(p.items.get(2418) ?? 0, 0); q.tick(1);
  assert.equal(p.items.get(2418), 1); assert.equal(p.items.get(2423), 0); assert.equal(p.items.get(2349), 0);
  assert.deepEqual(p.xp, [[core.Skill.CRAFTING.getIndex(), 2]]); assert.equal(q.quest.getStage(p), 20);
  assert.equal(smeltAt(q, p).handled, undefined, 'with the print used up Smelt opens the normal menu');
  // A spare print and a bar after the rescue: Smelt is the smelting menu, nothing is used.
  for (const stage of [100, 110]) {
    q.quest.setStage(p, stage); p.items.set(2423, 1); p.items.set(2349, 1);
    assert.equal(smeltAt(q, p).handled, undefined, `stage ${stage}: Smelt opens the normal menu`);
    q.tick(1);
    assert.equal(p.items.get(2423), 1); assert.equal(p.items.get(2349), 1); assert.equal(p.items.get(2418), 1, 'no second key');
    // The print used on the furnace makes no key either: the use falls through to the default.
    const use = { player: p, itemId: 2423, objectId: 24009, object: { getDefinition: () => furnace } };
    q.call('onItemOnObject', use);
    assert.equal(use.handled, undefined, `stage ${stage}: key print on furnace is not the quest's`);
    q.tick(1);
    assert.equal(p.items.get(2423), 1); assert.equal(p.items.get(2349), 1); assert.equal(p.items.get(2418), 1, 'no second key from the print');
  }
});

test('Prince Ali key can be made at a furnace without Osman and Leela accepts the prepared player on a return visit at state20', () => {
  const q = register('PrinceAliRescue', 'prince_ali_rescue'), p = player(); q.quest.setStage(p, 20);
  p.items.set(2423, 1);
  q.call('onItemOnObject', { player: p, itemId: 2423, objectId: 24009, object: { getDefinition: () => furnace } });
  assert.deepEqual(p.messages, ['You need a bronze bar to make the key.']); assert.equal(p.items.get(2423), 1);
  p.items.set(2349, 1);
  q.call('onItemOnObject', { player: p, itemId: 2423, objectId: 24009, object: { getDefinition: () => furnace } });
  // Use asks first; Smelt (above) does not.
  assert.equal(q.prompts.length, 1); assert.equal(q.prompts[0].title, 'Create a key using the key print?');
  q.tick(1); assert.equal(p.items.get(2418) ?? 0, 0); q.prompts[0].options[1](); q.tick(1);
  assert.equal(p.items.get(2418), 1); assert.equal(q.quest.getStage(p), 20); assert.deepEqual(p.xp, [[core.Skill.CRAFTING.getIndex(), 2]]);
  for (const id of [2419, 1013, 2424, 954]) p.items.set(id, 1);
  const leela = () => q.hooks.get('onNpcDialogueVariant')[0]({ player: p, npcId: core.NpcIdentifiers.LEELA }).variant;
  assert.equal(leela(), 'starting-out-talking-to-leela', 'Wiki: the first visit explains the plan');
  const told = { player: p, npcId: core.NpcIdentifiers.LEELA, text: "I'd say that's a good summary. Now, do you have any questions for me about any part of the plan?" };
  q.emit('npc-dialogue:line', told); assert.equal(leela(), 'starting-out-talking-to-leela', 'not met until the summary line is reached'); told.before();
  assert.equal(leela(), 'preparations-for-rescue-talking-to-leela-after-having-all-the-required-items', 'the return visit with everything');
  p.items.delete(954); assert.equal(leela(), 'starting-out-talking-to-leela-talking-to-leela-again', 'without the rope Leela asks again'); p.items.set(954, 1);
  const ready = { player: p, npcId: core.NpcIdentifiers.LEELA, text: "Good work. Now, before breaking the Prince out, you'll need to find a way to deal with his personal guard." };
  q.emit('npc-dialogue:line', ready); assert.equal(q.quest.getStage(p), 20); ready.before(); assert.equal(q.quest.getStage(p), 30);
});

test('Prince Ali three beers progress30→31→40, rescue needs Keli tied, and Hassan takes the key with the payment', () => {
  const q = register('PrinceAliRescue', 'prince_ali_rescue'), p = player(); q.quest.setStage(p, 30); p.items.set(1917, 3);
  q.emit('npc-dialogue:action', { player: p, npcId: core.NpcIdentifiers.JOE_5, stepId: 'TDhBVe' });
  assert.equal(q.quest.getStage(p), 31); assert.equal(p.items.get(1917), 2);
  assert.equal(q.hooks.get('onNpcDialogueCondition')[0]({ player: p, npcId: core.NpcIdentifiers.JOE_5, text: 'If the player has two more beers:' }), true);
  q.emit('npc-dialogue:action', { player: p, npcId: core.NpcIdentifiers.JOE_5, stepId: 'KxLvNg' }); assert.equal(q.quest.getStage(p), 40);
  for (const id of [2418, 2419, 1013, 2424, 954]) p.items.set(id, 1);
  const escape = { player: p, npcId: core.NpcIdentifiers.PRINCE_ALI, stepId: 'WQdAq1' };
  q.emit('npc-dialogue:action', escape); q.tick(3); assert.equal(q.quest.getStage(p), 40);
  q.call('onItemOnNpc', { player: p, npcId: core.NpcIdentifiers.LADY_KELI, itemId: 954 });
  q.tick(2); assert.equal(q.quest.getStage(p), 40); q.tick(1); assert.equal(q.quest.getStage(p), 50);
  q.emit('npc-dialogue:action', escape); q.tick(2); assert.equal(q.quest.getStage(p), 50); q.tick(1);
  assert.equal(q.quest.getStage(p), 100); assert.equal(p.items.get(2418), 1); assert.equal(p.items.get(2419), 0);
  q.emit('npc-dialogue:action', { player: p, npcId: core.NpcIdentifiers.CHANCELLOR_HASSAN, stepId: 'ctDkjC' });
  assert.equal(q.quest.getStage(p), 110); assert.equal(p.items.get(995), 700); assert.equal(p.items.get(2418), 0);
});

// f5089c30 t3582–3586: rope in slot 5, then varp 273 changes from 40 to 50 as slot 5 clears.
function keliRopes() {
  const q = register('PrinceAliRescue', 'prince_ali_rescue'), p = player();
  q.quest.setStage(p, 40);
  const inventory = new Inventory(p);
  p.getInventory = () => inventory;
  const rope = core.ItemIdentifiers.ROPE;
  for (const slot of [0, 5]) inventory.setItem(slot, new core.Item(rope, 1));
  const tie = slot => q.call('onItemOnNpc', { player: p, npcId: core.NpcIdentifiers.LADY_KELI,
    itemId: rope, slot, item: inventory.get(slot) });
  return { q, p, inventory, rope, tie };
}

test('Prince Ali: tying Keli spends the selected rope on tick three even after another click', () => {
  const { q, p, inventory, rope, tie } = keliRopes();
  tie(5);
  tie(0);
  q.tick(2);
  assert.equal(inventory.getAmount(rope), 2);
  assert.equal(q.quest.getStage(p), 40);
  q.tick(1);
  assert.equal(inventory.forSlot(5).getId(), -1);
  assert.equal(inventory.forSlot(0).getId(), rope);
  assert.equal(q.quest.getStage(p), 50);
});

test('Prince Ali: removing the selected rope during the delay leaves the other rope for a retry', () => {
  const { q, p, inventory, rope, tie } = keliRopes();
  tie(5);
  q.tick(1);
  inventory.deleteAtSlot(5, 1);
  q.tick(2);
  assert.equal(inventory.forSlot(0).getId(), rope);
  assert.equal(q.quest.getStage(p), 40);
  tie(0);
  q.tick(3);
  assert.equal(inventory.getAmount(rope), 0);
  assert.equal(q.quest.getStage(p), 50);
});

test('Prince Ali: swapping the two ropes during the delay does not spend the replacement', () => {
  const { q, p, inventory, rope, tie } = keliRopes();
  tie(5);
  const selected = inventory.get(5);
  inventory.setItem(5, inventory.get(0));
  inventory.setItem(0, selected);
  q.tick(3);
  assert.equal(inventory.getAmount(rope), 2);
  assert.equal(q.quest.getStage(p), 40);
});

test('Prince Ali: the dialogue path still ties Keli without a selected slot', () => {
  const { q, p, inventory, rope } = keliRopes();
  q.emit('npc-dialogue:action', { player: p, npcId: core.NpcIdentifiers.LADY_KELI, stepId: 'aw4xu7' });
  q.tick(3);
  assert.equal(inventory.getAmount(rope), 1);
  assert.equal(q.quest.getStage(p), 50);
});

const reachLine = (q, p, npcId, text) => {
  const line = { player: p, npcId, text }; q.emit('npc-dialogue:line', line); line.before?.(); return line;
};

test('Corsair captured independent investigations and spoken transitions reach wire60 without premature selection changes', () => {
  const q = register('CorsairCurse', 'the_corsair_curse'), p = player();
  p.getSession = () => ({ holdAreaMusicForWindow() {} }); // the voyage's song waits for its box
  const wire = () => q.quest.varbitValue(q.quest.getStage(p), p);
  reachLine(q, p, 7956, "Sure, I'll try to help with your curse."); assert.equal(wire(), 5);
  // The cache's own ferry multis (corsair_ferry_rimmington 1064 at 2910,3226 and corsair_ferry_covedocks 7980 at
  // 2574,2835) already turn into Captain Tock for this quest progress, so the plugin must not add a second one.
  const ferryId = core.NpcIdentifiers.CAPTAIN_TOCK_3;
  const ferries = () => q.spawned.filter(npc => npc.getId() === ferryId && !q.removed.includes(npc));
  assert.equal(ferries().length, 0, 'accepting does not add a second captain at Rimmington');
  q.emit('npc-dialogue:action', { player: p, stepId: '9srM-C' }); assert.equal(wire(), 10);
  assert.equal(ferries().length, 0, 'leaving for the ship does not add a second captain at Rimmington');
  q.emit('npc-dialogue:action', { player: p, startedOn: p.getLocation(), stepId: 'GnY-u6' }); assert.equal(wire(), 15); q.tick(3);
  assert.equal(ferries().length, 0, 'arriving does not add a second captain on the cove ship');
  reachLine(q, p, 7961, "Okay, it doesn't sound like you know what's behind the curse. Thanks.");
  assert.equal(p.attributes.get('quest.the_corsair_curse.navigator'), 1);
  reachLine(q, p, 7976, "I'd hoped I could use my amazing Thieving skills");
  assert.ok(p.packets.some(([method,id,value])=>method==='sendVarbit'&&id===6074&&value===1));
  reachLine(q, p, 7976, 'Maybe you could get the relic back from the Captain');
  q.emit('npc-dialogue:action', { player: p, stepId: 'yRckkD' }); assert.equal(p.items.get(21837), 1);
  // The artefact stays through the item box and goes with Tess's next line (capture local 1001340, ticks 5657, 5663).
  q.emit('npc-dialogue:action', { player: p, stepId: 'wenZvG' }); assert.equal(p.items.get(21837), 1);
  reachLine(q, p, core.NpcIdentifiers.CHIEF_TESS, 'Dis is tooth-pick. Tess got plenty more.'); assert.equal(p.items.get(21837), 0);
  q.hooks.get('onNpcDialogueVariant')[0]({ player: p, npcId: 7976 });
  assert.equal(p.attributes.get('quest.the_corsair_curse.thief'), 3, 'opening a report conversation does not finish it');
  reachLine(q, p, 7976, 'Their chief, Tess, says it was her tooth-pick.');
  reachLine(q, p, 7976, "She didn't care - she's got lots of tooth-picks");
  p.attributes.set('quest.the_corsair_curse.cabinboy', 2); p.attributes.set('quest.the_corsair_curse.cook', 2);
  reachLine(q, p, 7970, 'Clockwork? Oh, that would explain it.');
  reachLine(q, p, 7965, 'Oh. Oh, I see. Okay... So the curse is not my fault.'); assert.equal(wire(), 20);
  reachLine(q, p, 7958, "Arrr, I don't rightly know. It began after dinner."); assert.equal(wire(), 25);
  reachLine(q, p, 7970, "Anyway I didn't dare try to fish after that"); assert.equal(wire(), 30);
  reachLine(q, p, 7976, 'My brother, Francois, says the Captain will replace Ithoi.'); assert.equal(wire(), 35);
  reachLine(q, p, 7961, 'Arrr! Too clever ye be...'); assert.equal(wire(), 40);
  reachLine(q, p, 7961, "The Corsairs all think I'm sick too"); assert.equal(wire(), 45);
  q.quest.setStage(p, 7); assert.equal(wire(), 50);
  reachLine(q, p, 7958, 'Arrr! So he was never sick at all!'); assert.equal(wire(), 52);
  q.quest.setStage(p, 9); assert.equal(wire(), 55);
  q.emit('npc-dialogue:action', { player: p, stepId: 'SaQ1Mg' }); assert.equal(wire(), 60); assert.equal(p.attributes.get('quest.points'), 2);
});

test('Corsair Ithoi uses captured spells on five ticks and Curse deals no direct damage', () => {
  const q=register('CorsairCurse','the_corsair_curse'),Provider=q.hooks.get('registerNpcCombatMethodProvider')[0], method=new Provider();
  const start=core.MagicCombatMethod.prototype.start,hits=core.MagicCombatMethod.prototype.hits,random=Math.random;
  let selected,damage;
  const npc={getCombat:()=>({setCastSpell:value=>{selected=value},getSelectedSpell:()=>selected}),forceChat(){}};
  core.MagicCombatMethod.prototype.start=()=>{}; core.MagicCombatMethod.prototype.hits=()=>[{setTotalDamage:value=>{damage=value}}];
  try {
    assert.equal(method.attackSpeed(),5);
    for(let i=0;i<5;i++){
      Math.random=()=>i/5;method.start(npc,{});
      assert.equal(selected.castAnimation().getId(),i===4?11428:9144);
      if(i<4)assert.ok(selected.maximumHit()<=6);
      damage=undefined;method.hits(npc,{});if(i===4)assert.equal(damage,0);
      method.finished(npc);assert.equal(selected,null);
    }
  } finally { core.MagicCombatMethod.prototype.start=start;core.MagicCombatMethod.prototype.hits=hits;Math.random=random; }
});

// Recorded (rsprox.com, all 24 casts of four fights): to cycle 90 on the next tile, 91 from four tiles; what hits does so three ticks on.
test('Corsair Ithoi strikes land with their projectile at every range (#1862)', () => {
  const q=register('CorsairCurse','the_corsair_curse'),Provider=q.hooks.get('registerNpcCombatMethodProvider')[0], method=new Provider();
  const start=core.MagicCombatMethod.prototype.start,create=core.Projectile.createProjectile,random=Math.random;
  let selected; const sent=[];
  const mobile=(x)=>({getLocation:()=>new core.Location(x,2839,1),getSize:()=>1,isPlayer:()=>x!==2529});
  const npc={...mobile(2529),getCombat:()=>({setCastSpell:value=>{selected=value},getSelectedSpell:()=>selected}),forceChat(){}};
  core.MagicCombatMethod.prototype.start=()=>{}; core.Projectile.createProjectile=(_s,_t,id,delay,end)=>({id,delay,end});
  try {
    Math.random=()=>0;method.start(npc,{});
    for(const [tiles,end] of [[1,90],[4,91],[8,91]]){
      const target=mobile(2529+tiles),flight=selected.castProjectile(npc,target);
      assert.deepEqual([flight.delay,flight.end],[51,end],`${tiles} tiles`);
      assert.equal(core.MagicCombatMethod.hitDelay(npc,target,selected),3,`${tiles} tiles: hit as it lands`);
    }
  } finally { core.MagicCombatMethod.prototype.start=start;core.Projectile.createProjectile=create;Math.random=random; }
});

test('Osman offers the garden help option after Prince Ali Rescue and records the choice', () => {
  const q = register('PrinceAliRescue', 'prince_ali_rescue'), p = player();
  require('../plugins/minigames/sorceressgarden/Apprentice.SorceresssGarden')(q.api);
  q.quest.setStage(p, 110);

  let builder;
  p.getDialogueManager = () => ({ reset() {}, startDialogues(chain) { builder = chain; }, isActive: () => false });
  const line = {
    player: p,
    npcId: core.NpcIdentifiers.OSMAN_9,
    npc: { getId: () => core.NpcIdentifiers.OSMAN_9 },
    text: 'Well done. A great rescue. I will remember you if I have anything dangerous to do.',
  };
  q.emit('npc-dialogue:line', line);
  assert.equal(typeof line.after, 'function', 'the post-quest Osman line schedules the help menu');
  line.after();

  const menu = [...builder.getDialogues().values()].find((entry) => entry instanceof core.OptionDialogue);
  assert.deepEqual(menu.getOptions(), ['Is there anything I can help you with?']);
  assert.equal(p.getAttribute('sorceress-s-garden:osman-help-asked'), undefined);

  const menuBuilder = builder;
  menu.execute(1);
  assert.equal(p.getAttribute('sorceress-s-garden:osman-help-asked'), true,
    'selecting help persists the garden prerequisite');
  assert.notEqual(builder, menuBuilder, 'the option starts Osman’s generated sq’irk dialogue');
  assert.ok(builder.getDialogues().size > 0, 'the transcript branch is available');

  const Juice = require('../plugins/minigames/sorceressgarden/Juice.SorceresssGarden');
  Juice._test.setCore(core);
  const NpcDialogues = require('../plugins/npcs/NpcDialogues.plugin');
  const osman = require('../data/definitions/npc-dialogues.json').Osman;
  const sqirkOption = osman.variants['sorceress-s-garden-related-dialogue'][0].options
    .find((option) => option.text === "I'd like to talk about sq'irks.");
  const lines = NpcDialogues.flatten(sqirkOption.steps, {
    resolveCondition: (condition) => Juice._test.answerCondition({ player: p, stepId: condition.id }),
  }).flatMap((step) => [step.player, step.npc].filter((line) => typeof line === 'string'));
  assert.deepEqual(lines, ["I'd like to talk about sq'irks."],
    'without juice, the generated help branch reaches the real topic line and skips the hand-in');

  const winterJuice = require('../plugins/minigames/sorceressgarden/Gardens.SorceresssGarden').SEASONS.winter.juiceId;
  p.getInventory().adds(winterJuice, 1);
  const withJuice = NpcDialogues.flatten(sqirkOption.steps, {
    resolveCondition: (condition) => Juice._test.answerCondition({ player: p, stepId: condition.id }),
  });
  const handInEnd = withJuice.findIndex((step) => step.type === 'end');
  assert.deepEqual(withJuice.slice(0, handInEnd).flatMap((step) => [step.player, step.npc]
    .filter((line) => typeof line === 'string')),
  [
    'I have some sq\'irk juice for you.',
    'Thank you very much [player name]. If you get some more sq\'irks be sure to come back.',
    "I will. It's been a pleasure doing business with you.",
  ], 'the juice hand-in lines are selected only when the player actually carries juice');
});

test("Contact! players can unlock the garden from Osman's after-quest sq'irk option", () => {
  const q = register('Contact', 'contact'), p = player();
  require('../plugins/minigames/sorceressgarden/Apprentice.SorceresssGarden')(q.api);
  q.quest.setStage(p, 130);

  const npcId = core.NpcIdentifiers.OSMAN_9;
  const variant = q.hooks.get('onNpcDialogueVariant')[0]({ player: p, npcId });
  assert.equal(variant, 'standard-dialogue-after-contact');
  const option = require('../data/definitions/npc-dialogues.json').Osman
    .variants['standard-dialogue-after-contact'][1].options
    .find((candidate) => candidate.text === "I'd like to talk about sq'irks.");
  assert.ok(option?.steps?.some((step) => step.type === 'reference'
    && step.variant === 'sorceress-s-garden-related-dialogue'), 'the captured after-Contact option opens the sq\'irk transcript');

  q.emit('npc-dialogue:choice', { player: p, npcId, option: option.text });
  assert.equal(p.getAttribute('sorceress-s-garden:osman-help-asked'), true,
    'selecting the after-Contact option records the garden prerequisite');
});

test('Ned sells captured quest rope for 15 coins or four wool, refusing missing payment and full inventory', () => {
  const q = register('PrinceAliRescue', 'prince_ali_rescue'), p = player(); q.quest.setStage(p, 20);
  const page = require('../data/definitions/npc-dialogues.json')['Prince Ali Rescue'];
  const branch = page.variants['preparations-for-rescue-talking-to-ned'][1].options.find((option) => option.text === 'Yes, I would like some rope.');
  assert.ok(JSON.stringify(branch).includes('T0Ll6J'), 'quest rope choice must have a reachable exchange');
  const event = () => ({ player: p, npcId: core.NpcIdentifiers.NED, stepId: 'T0Ll6J' });
  q.emit('npc-dialogue:action', event()); assert.equal(p.items.get(954), undefined);
  p.items.set(995, 30); for (let i = 0; i < 27; i++) p.items.set(20000 + i, 1);
  q.emit('npc-dialogue:action', event()); assert.equal(p.items.get(995), 30);
  p.items.delete(20000); q.emit('npc-dialogue:action', event()); assert.equal(p.items.get(995), 15); assert.equal(p.items.get(954), 1);
  for (let i = 1; i < 27; i++) p.items.delete(20000 + i);
  p.items.set(1759, 4); q.emit('npc-dialogue:action', { player: p, npcId: core.NpcIdentifiers.NED, stepId: 'pCcGIe' });
  assert.equal(p.items.get(1759), 0); assert.equal(p.items.get(954), 2);
});

test('as captured (rev 242): the Karamja boats charge once, fade out, land on the dock five ticks later and fade back in', () => {
  const q = register('PiratesTreasure', 'pirates_treasure'), p = player(); p.items.set(995, 60);
  const arrived = [], departed = [];
  q.api.onCustomEvent('ferries:arrived', ({ route }) => arrived.push(route));
  q.api.onCustomEvent('ferries:departed', ({ route }) => departed.push(route));
  const here = () => [p.getLocation().getX(), p.getLocation().getY(), p.getLocation().getZ()];
  const fades = () => p.packets.filter((row) => row[0] === 'mountSubInterface' && row[1] === ((161 << 16) | 1) && row[2] === 174)
    .map((row) => row[4].postScripts[0]).map(({ scriptId, args }) => [scriptId, ...args]);
  const travel = q.namedNpc.get('Seaman Thresnor:Travel'); travel({ player: p }); travel({ player: p });
  assert.equal(p.items.get(995), 30, 'a second click while sailing is not charged');
  assert.deepEqual(p.messages, ['You pay the boarding charge of 30 coins.', 'You board the ship and sail to Musa Point.']);
  assert.ok(p.packets.some((row) => row[0] === 'sendSong' && row[1] === 147));
  assert.ok(p.packets.some((row) => row[0] === 'sendJingle' && row[1] === 171), 'sailing journey short');
  assert.deepEqual(fades(), [[948, 0, 255, 0, 0, 50]]);
  assert.ok(!p.packets.some((row) => row[0] === 'sendInterface' && row[1] === 299), 'no ship_journey any more');
  assert.equal(p.getPrivateArea(), null, 'no ship instance');
  q.tick(4); assert.deepEqual(here(), [3228, 3369, 0], 'still on the dock four ticks in');
  q.tick(1); assert.deepEqual(here(), [2956, 3146, 0], 'Musa Point dock on the fifth tick');
  assert.deepEqual(arrived, ['port-sarim-musa-point']); assert.deepEqual(departed, ['port-sarim-musa-point']);
  q.tick(1); assert.equal(fades().length, 1);
  q.tick(1); assert.deepEqual(fades(), [[948, 0, 255, 0, 0, 50], [948, 0, 0, 0, 255, 50]], 'fade back in two ticks after landing');
  assert.ok(!p.packets.some((row) => row[0] === 'closeSubInterfaceMount'));
  q.tick(2); assert.ok(p.packets.some((row) => row[0] === 'closeSubInterfaceMount'), 'the overlay closes two ticks later');
  assert.equal(p.messages.length, 2, 'no arrival message box');

  // The customs officer's Travel sails back to the Port Sarim dock (rev 242 capture, tick 822).
  p.messages.length = 0;
  q.namedNpc.get('Customs officer:Travel')({ player: p }); q.tick(5);
  assert.deepEqual(p.messages, ['You pay the boarding charge of 30 coins.', 'You board the ship and sail to Port Sarim.']);
  assert.deepEqual(here(), [3029, 3217, 0]);
  assert.equal(arrived.at(-1), 'musa-point-port-sarim', 'the Karamja Diary task listens for this route');
  q.tick(4);

  // After Pandemonium the boats name their stops instead of offering Travel; Seaman Morris sails back (tick 187).
  p.items.set(995, 60); p.messages.length = 0;
  q.namedNpc.get('Captain Tobias:The Pandemonium')({ player: p }); q.tick(5);
  assert.equal(p.items.get(995), 30); assert.deepEqual(here(), [3065, 3002, 0]);
  assert.deepEqual(p.messages, ['You pay the boarding charge of 30 coins.', 'You board the ship and sail to the Pandemonium.']);
  q.tick(4); p.messages.length = 0;
  q.namedNpc.get('Seaman Morris:Port Sarim')({ player: p, npc: { getLocation: () => new core.Location(3064, 3003, 0) } }); q.tick(5);
  assert.equal(p.items.get(995), 0); assert.deepEqual(here(), [3029, 3217, 0]);
  assert.deepEqual(p.messages, ['You pay the boarding charge of 30 coins.', 'You board the ship and sail to Port Sarim.']);
  assert.equal(arrived.at(-1), 'pandemonium-port-sarim');
  q.tick(4);

  // A shutdown before the landing lands the player too.
  p.items.set(995, 30);
  q.namedNpc.get('Seaman Lorris:Travel')({ player: p });
  q.call('onServerShutdown', {});
  assert.deepEqual(here(), [2956, 3146, 0]);
  q.tick(9);
  p.moveTo(new core.Location(3028, 3218, 0));

  // A logout before the landing lands the player where the boat was going.
  p.items.set(995, 30);
  q.namedNpc.get('Seaman Lorris:Travel')({ player: p });
  q.call('onPlayerLogout', { player: p });
  assert.deepEqual(here(), [2956, 3146, 0]);
  q.tick(9);
});

test('as captured (rev 242): rum carried to the customs officer is taken as the fare is paid, and the ship still sails', () => {
  const q = register('PiratesTreasure', 'pirates_treasure'), p = player();
  q.quest.setStage(p, 1); p.items.set(995, 30); p.items.set(431, 1);
  p.attributes.set('pirates-treasure.rum', 2);
  q.namedNpc.get('Customs officer:Port Sarim')({ player: p });
  assert.equal(p.attributes.get('pirates-treasure.rum'), 2, 'the shipped crate rum is not the carried bottle');
  assert.deepEqual(p.messages, [
    'You pay the boarding charge of 30 coins. However, the customs officer confiscates your rum before letting you board.',
    'You board the ship and sail to Port Sarim.',
  ]);
  assert.equal(p.items.get(431), 0); assert.equal(p.items.get(995), 0);
  q.tick(5); assert.deepEqual([p.getLocation().getX(), p.getLocation().getY()], [3029, 3217]);
  q.tick(4);
  // Short of the fare, nothing is taken.
  const poor = player(); poor.items.set(995, 29); poor.items.set(431, 1);
  q.namedNpc.get('Customs officer:Travel')({ player: poor });
  assert.deepEqual(poor.messages, ['You do not have enough coins to pay passage, you need 30.']);
  assert.equal(poor.items.get(431), 1);
});

test("Wiki (Karamjan rum): any completed teleport breaks carried rum", () => {
  const q = register('PiratesTreasure', 'pirates_treasure'), p = player();
  const landed = (from, to) => q.emit('teleport:landed', { player: p, from: new core.Location(...from, 0), to: new core.Location(...to, 0) });
  p.items.set(431, 2);
  landed([2926, 3143], [2930, 3150]);
  assert.equal(p.items.get(431), 0, 'within Karamja also breaks carried rum');
  p.items.set(431, 2);
  landed([3029, 3217], [3213, 3424]);
  assert.equal(p.items.get(431), 0, 'after Port Sarim retrieval teleport still breaks carried rum');
  p.items.set(431, 2);
  landed([2926, 3143], [2953, 3224]);
  assert.equal(p.items.get(431), 0);
  assert.deepEqual(p.messages, Array(3).fill('Your Karamjan rum gets broken and spilled.'));
});

test('the customs officer lets worn Karamja gloves pass for half the fare, as the Pay-fare transcript says', () => {
  const q = register('PiratesTreasure', 'pirates_treasure'), p = player();
  p.equipment[9] = { getId: () => 11136, getDefinition: () => ({ getName: () => 'Karamja gloves 1' }) };
  p.items.set(995, 14);
  q.namedNpc.get('Customs officer:Travel')({ player: p });
  assert.equal(p.items.get(995), 14);
  assert.equal(p.messages.at(-1), 'You do not have enough coins to pay passage. You need 15 when wearing the Karamja gloves.');
  p.items.set(995, 20);
  q.namedNpc.get('Customs officer:Travel')({ player: p });
  assert.equal(p.items.get(995), 5);
  assert.deepEqual(p.messages.slice(-2), [
    'The officer smiles as she recognises your Karamja gloves and lets you pass for half price - 15 coins.',
    'You board the ship and sail to Port Sarim.',
  ]);
  const answer = (text) => q.hooks.get('onNpcDialogueCondition')[0]({ player: p, npcId: core.NpcIdentifiers.CUSTOMS_OFFICER, text });
  p.items.set(995, 40);
  assert.equal(answer('If the player is wearing Karamja gloves and has 15 coins:'), true);
  assert.equal(answer('If the player has 30 coins:'), false, 'the gloves answer first');
  q.tick(9);
});

test("the customs officer's Charm free passage needs the Ring of Charos(a) worn", () => {
  const q = register('PiratesTreasure', 'pirates_treasure'), p = player();
  const answer = (text) => q.hooks.get('onNpcDialogueCondition')[0]({
    player: p, npcId: core.NpcIdentifiers.CUSTOMS_OFFICER, text,
  });
  const wearRing = (id) => {
    p.getEquipment = () => ({ get: () => ({ getId: () => id }), getItems: () => [], refreshItems() {} });
  };
  assert.equal(answer('If the player has the Ring of Charos(a) equipped:'), false);
  wearRing(core.ItemIdentifiers.RING_OF_CHAROS);
  assert.equal(answer('If the player has the Ring of Charos(a) equipped:'), false, 'the unactivated ring does not charm');
  wearRing(core.ItemIdentifiers.RING_OF_CHAROS_A_);
  assert.equal(answer('If the player has the Ring of Charos(a) equipped:'), true);
  p.items.set(995, 0);
  const charm = { player: p, npcId: core.NpcIdentifiers.CUSTOMS_OFFICER, stepId: 'upG45P' };
  q.emit('npc-dialogue:action', charm);
  assert.equal(charm.handled, true);
  assert.equal(p.items.get(995), 0, 'the Charm route is free');
});

test('Corsair vine ladder preserves the side used on its one-tick climb', () => {
  const q = register('CorsairCurse', 'the_corsair_curse'), p = player();
  for (const [outside, inside] of [[2862, 9006], [2860, 9004]]) {
    p.moveTo(new core.Location(2523, outside, 0));
    q.call('onObjectInteraction', { player: p, objectId: 31791 }); q.tick(1);
    assert.equal(p.getLocation().getX(), 2012); assert.equal(p.getLocation().getY(), inside); assert.equal(p.getLocation().getZ(), 1);
    q.emit('ladders:climb', { player: p, objectId: 31790 }); q.tick(1);
    assert.equal(p.getLocation().getX(), 2523); assert.equal(p.getLocation().getY(), outside); assert.equal(p.getLocation().getZ(), 0);
  }
});

test('X Marks preserves old saved stages, native clue/map interfaces, and captured dig radius through the casket', () => {
  const q = register('XMarksTheSpot', 'x_marks_the_spot'), p = player();
  q.call('onPlayerLogin', { player: p }); assert.equal(q.spawned.length, 0);
  assert.ok(p.packets.some(([m,id,v]) => m === 'sendVarbit' && id === 12151 && v === 2));
  const accepted = { player: p, npcId: 8484, text: 'Sounds good, what should I do?' }; q.emit('npc-dialogue:line', accepted); accepted.before(); assert.equal(q.quest.varpValue(0,p), 1);
  const handout = { player: p, npcId: 8484, text: 'Take this scroll. It should lead you to the treasure I seek.' }; q.emit('npc-dialogue:line', handout); handout.before();
  assert.equal(q.quest.getStage(p),1); assert.equal(q.quest.varpValue(1,p),2); assert.equal(p.items.get(23067),1);
  q.call('onItemAction', { player: p, itemId: 23067, option: 'Read' });
  assert.ok(p.packets.some(([m,id])=>m==='sendInterface'&&id===203));
  for (const [x,y,stage,item] of [[3230,3209,2,23068],[3203,3212,3,23069],[3109,3264,4,23070],[3078,3259,5,23071]]) {
    p.moveTo(new core.Location(x,y,0)); const e={player:p,itemId:952,option:'Dig'};q.call('onCanUseItem',e);
    assert.equal(e.allow,false);assert.equal(q.quest.getStage(p),stage);assert.equal(p.items.get(item),1);
    if(item===23068){q.call('onItemAction',{player:p,itemId:item,option:'Read'});assert.ok(p.packets.some(([m,id])=>m==='sendInterface'&&id===267));}
  }
  assert.equal(q.quest.varpValue(5,p),6);assert.ok(p.packets.some(([m,id,v])=>m==='sendVarbit'&&id===12151&&v===0));
  const handin={player:p,npcId:8484,stepId:'HSuTNF'};q.emit('npc-dialogue:action',handin);assert.equal(p.items.get(23071),0);assert.equal(q.quest.varpValue(5,p),7);assert.deepEqual(handin.box.items,[23071]);
  q.emit('npc-dialogue:action',{player:p,npcId:8484,stepId:'03vD77'});assert.equal(q.quest.varpValue(6,p),8);assert.equal(p.items.get(995),200);assert.equal(p.items.get(23072),1);assert.equal(p.items.get(24361),1);
  q.emit('npc-dialogue:action',{player:p,npcId:8484,stepId:'03vD77'});assert.equal(p.items.get(995),200);
});

test('X Marks login restores the captured coin, lamp and clue-box reward flags', () => {
  const q = register('XMarksTheSpot', 'x_marks_the_spot'), p = player();
  q.quest.setStage(p, 6);
  p.setAttribute('x-marks-the-spot:lamp-used', 1);
  p.setAttribute('x-marks-the-spot:clue-box-state', 2);
  p.packets.length = 0;
  q.call('onPlayerLogin', { player: p });
  const sent = (id) => p.packets.filter(([m, vid]) => m === 'sendVarbit' && vid === id).at(-1)?.[2];
  assert.equal(sent(8065), 1, 'coin reward flag is restored, as completed captures log in with it');
  assert.equal(sent(8066), 1, 'used lamp stays used');
  assert.equal(sent(8258), 1, 'claimed clue box stays claimed');
});

test('Port Sarim Veos leaves once Cabin Boy Herbert takes over in A Kingdom Divided, as captured at akd 150', () => {
  const q = register('XMarksTheSpot', 'x_marks_the_spot'), akd = register('AKingdomDivided', 'a_kingdom_divided'), p = player();
  const sarim = () => p.packets.filter(([m, id]) => m === 'sendVarbit' && id === 12148).at(-1)?.[2];
  q.call('onPlayerLogin', { player: p }); assert.equal(sarim(), 3);
  // As captured, completing leaves him plain until he next sails the player.
  q.quest.setStage(p, 6); q.call('onPlayerLogin', { player: p }); assert.equal(sarim(), 3);
  q.emit('ferries:arrived', { player: p, route: 'karamja' }); assert.equal(sarim(), 3, 'another ship changes nothing');
  q.emit('ferries:arrived', { player: p, route: 'kourend-sarim' }); assert.equal(sarim(), 1);
  for (const [stage, visibility] of [[11, 1], [12, 0], [150, 0], [0, 1]]) {
    akd.quest.setStage(p, stage); q.emit('quest:stage-changed', { player: p, key: 'a_kingdom_divided', stage });
    assert.equal(sarim(), visibility, `akd ${stage}`);
  }
  akd.quest.setStage(p, 150); q.call('onPlayerLogin', { player: p }); assert.equal(sarim(), 0, 'login keeps him gone');
});

test('X Marks orb reproduces captured distances, temperatures, comparisons and helper packets', () => {
  const q=register('XMarksTheSpot','x_marks_the_spot'),p=player();q.quest.setStage(p,3);p.items.set(23069,1);
  for(const [x,y,distance,text] of [[3203,3212,95,'The orb is cold.'],[3194,3216,86,'The orb is warm, and warmer than last time.'],[3184,3219,76,'The orb is warm, and warmer than last time.'],[3181,3222,73,'The orb is warm, and warmer than last time.'],[3184,3221,76,'The orb is warm, but colder than last time.'],[3155,3237,47,'The orb is hot, and warmer than last time.'],[3130,3265,22,'The orb is very hot, and warmer than last time.']]){
    p.moveTo(new core.Location(x,y,0));q.call('onItemAction',{player:p,itemId:23069,option:'Feel'});assert.equal(p.messages.at(-1),text);assert.ok(p.packets.some(([m,id,v])=>m==='sendVarbit'&&id===8064&&v===distance));
  }
  assert.ok(p.packets.some(([m,id])=>m==='sendClientScript'&&id===6473));
});

test('all registered quests leave Ned’s 15-coin purchase to Prince Ali and the full dialogue exchanges rope', () => {
  const { startDialogue } = require('../plugins/npcs/NpcDialogues.plugin');
  const conditions = [], handlers = new Map(), said = [], picks = ['Yes, I would like some rope.', 'Okay, please sell me some rope.'];
  const api = new Proxy({ core, persistAttribute() {},
    onNpcDialogueCondition: (handler) => conditions.push({ pluginName: 'quest-registry', handler }),
    onCustomEvent: (event, handler) => { if (!handlers.has(event)) handlers.set(event, []); handlers.get(event).push(handler); },
    emitCustomEvent: (event, payload) => { for (const handler of handlers.get(event) || []) handler(payload); },
    sendMultiChatboxPrompt(_player, title, ...pairs) {
      const wanted = picks.shift(); assert.ok(wanted, `unexpected menu ${title}`);
      const index = pairs.indexOf(wanted); assert.ok(index >= 0, `missing ${wanted}`); pairs[index + 1](); return true;
    },
  }, { get: (target, key) => key in target ? target[key] : () => {} });
  require('../plugins/quests/Quests.plugin').register(api);
  const p = player(); p.attributes.set('quest.prince_ali_rescue.stage', 20); p.items.set(995, 15);
  const skills = p.getSkillManager(); skills.getMaxLevel = () => 1; skills.getExperience = () => 0; p.getSkillManager = () => skills;
  let current;
  const manager = { reset() {}, advance() {}, getCurrent: () => current,
    startDialogues(chain) {
      current = chain;
      for (const entry of [...chain.getDialogues().values()].sort((a,b) => a.getIndex() - b.getIndex())) {
        if (current !== chain) break;
        if (entry.getText) said.push(entry.getText());
        if (entry.constructor.name === 'ActionDialogue') entry.send(p);
      }
    },
  };
  p.getDialogueManager = () => manager;
  const previous = [...PluginManager.npcDialogueConditionHooks]; PluginManager.npcDialogueConditionHooks.splice(0, previous.length, ...conditions);
  try {
    assert.equal(PluginManager.emitNpcDialogueCondition({ player:p,npcId:4280,text:'If the player has 15 coins:',stepId:'c-c-Yc' }), true);
    const definition = core.NpcDefinition.forId(4280), event = {player:p,npcId:4280,definition};
    const page = require('../data/definitions/npc-dialogues.json')['Prince Ali Rescue'];
    startDialogue(api,event,page.variants['preparations-for-rescue-talking-to-ned'],page.branches,{...event,pages:[{page:'Prince Ali Rescue'}]});
    assert.equal(picks.length,0); assert.equal(p.items.get(995),0); assert.equal(p.items.get(954),1);
    assert.ok(said.includes('You hand Ned 15 coins. Ned gives you a coil of rope.'));
    assert.ok(!said.some(text=>String(text).includes('yaks')), 'Fremennik-only tail must not leak into the exchange');

    const nedPage = require('../data/definitions/npc-dialogues.json').Ned;
    const nedEvent = { player:p,npcId:4280,definition };
    picks.push('Yes, I would like some rope.', 'Okay, please sell me some rope.');
    p.items.set(995,30); p.items.set(954,0);
    said.length = 0;
    startDialogue(api,nedEvent,nedPage.variants['standard-dialogue-after-completion-of-dragon-slayer-i'],nedPage.branches,{...nedEvent,pages:[{page:'Ned'}]});
    assert.equal(picks.length,0); assert.equal(p.items.get(995),15); assert.equal(p.items.get(954),1);
    assert.ok(said.includes('You hand Ned 15 coins. Ned gives you a coil of rope.'));

    picks.push('Yes, I would like some rope.', 'I have some balls of wool. Could you make me some rope?');
    p.items.set(1759,8); p.items.set(954,0);
    startDialogue(api,nedEvent,nedPage.variants['standard-dialogue-after-completion-of-dragon-slayer-i'],nedPage.branches,{...nedEvent,pages:[{page:'Ned'}]});
    assert.equal(picks.length,0); assert.equal(p.items.get(1759),4); assert.equal(p.items.get(954),1);
  } finally { PluginManager.npcDialogueConditionHooks.splice(0, PluginManager.npcDialogueConditionHooks.length, ...previous); }
});

test('X Marks lamp uses the shared native picker and grants 300 XP once while checking the selected inventory item', () => {
  const q=register('XMarksTheSpot','x_marks_the_spot'),p=player();q.quest.setStage(p,6);p.items.set(23072,1);
  const lamp={getId:()=>23072},inventory=p.getInventory();let selected=lamp,experience=0,request;
  inventory.get=()=>selected;inventory.getItems=()=>[selected];inventory.deleteAtSlot=()=>{inventory.deleteNumber(23072,1);selected=null;};
  const skills={getExperience:()=>experience,addExperience:(_skill,amount)=>{experience+=amount;}};p.getSkillManager=()=>skills;
  q.custom.set('xpreward:open',[(event)=>{request=event;}]);
  q.call('onItemAction',{player:p,itemId:23072,item:lamp,slot:0,option:'Rub'});
  assert.equal(request.title,'Choose the stat you wish to be advanced!');
  selected={getId:()=>23072};assert.equal(request.onConfirm(core.Skill.SMITHING,'Smithing'),null);assert.equal(experience,0);
  selected=lamp;q.call('onItemAction',{player:p,itemId:23072,item:lamp,slot:0,option:'Rub'});
  assert.equal(request.onConfirm(core.Skill.SMITHING,'Smithing'),'<col=0000ff>Your wish has been granted!</col> You have been awarded 300 Smithing experience!');
  assert.equal(experience,300);assert.equal(p.items.get(23072),0);assert.ok(p.packets.some(([m,id,v])=>m==='sendVarbit'&&id===8066&&v===1));
  assert.equal(request.onConfirm(core.Skill.SMITHING,'Smithing'),null);assert.equal(experience,300);
});

const xmarksJournal = (q, p) => q.quest.buildJournal(p, q.quest);

test('X Marks journal sends live lines for a player who did and did not know Kourend (rsprox rev 240/241)', () => {
  const q = register('XMarksTheSpot', 'x_marks_the_spot'), met = player(), unmet = player();
  assert.match(xmarksJournal(q, unmet)[0], /^I can start this quest by talking to <col=800000>Veos/);
  assert.equal(q.quest.isStarted(unmet), false);
  met.getPacketSender().sendVarbit(4897, 1);
  for (const p of [met, unmet]) {
    const line = { player: p, npcId: 8484, text: 'Sounds good, what should I do?' };
    q.emit('npc-dialogue:line', line); line.before();
    assert.equal(q.quest.getStage(p), 0);
    assert.equal(q.quest.isStarted(p), true, 'accepted is started, a stage before the scroll');
  }
  const sentMet = (p) => p.packets.some(([m, id, v]) => m === 'sendVarbit' && id === 12152 && v === 1);
  assert.equal(sentMet(met), true); assert.equal(sentMet(unmet), false);
  assert.equal(xmarksJournal(q, met).length, 4);
  assert.equal(xmarksJournal(q, met)[3], '<col=000080>again to get started.');
  q.quest.setStage(met, 3);
  assert.deepEqual(xmarksJournal(q, met).slice(2, 7), [
    '<str>asked me to help him find this treasure.',
    '<str>Veos gave me a Treasure Scroll which I used to help me find a',
    '<str>second Treasure Scroll.',
    '<col=000080>Using the second <col=800000>Treasure Scroll<col=000080>, I managed to find a',
    '<col=000080><col=800000>Mysterious Orb<col=000080>. I should see if I can use the orb to find the',
  ]);
  q.quest.setStage(unmet, 5);
  assert.equal(xmarksJournal(q, unmet).length, 13);
  assert.equal(xmarksJournal(q, unmet)[12], '<col=000080>northernmost dock in <col=800000>Port Sarim<col=000080>.');
  unmet.setAttribute('x-marks-the-spot:handed-casket', 1);
  assert.equal(xmarksJournal(q, unmet).length, 12 + 2);
  assert.equal(xmarksJournal(q, unmet).at(-1), '<col=000080>should speak to him again to get my reward.');
  q.quest.setStage(unmet, 6);
  const done = xmarksJournal(q, unmet);
  assert.equal(done.length, 16, 'the captured complete journal is 16 rows');
  assert.deepEqual(done.slice(-2), ['', '<col=ff0000>QUEST COMPLETE!']);
});

test('X Marks: a save already under way learns at login whether the player knew Kourend', () => {
  const q = register('XMarksTheSpot', 'x_marks_the_spot');
  const recorded = (p) => p.getAttribute('x-marks-the-spot:already-met');
  const sentMet = (p) => p.packets.some(([m, id, v]) => m === 'sendVarbit' && id === 12152 && v === 1);
  const loggedIn = (visited, stage) => {
    const p = player();
    p.setAttribute('x-marks-the-spot:already-met', -1); // what a save without the key loads with
    if (visited) p.getPacketSender().sendVarbit(4897, 1);
    q.quest.setStage(p, stage);
    q.call('onPlayerLogin', { player: p });
    return p;
  };
  for (const stage of [3, 6]) {
    const met = loggedIn(true, stage), unmet = loggedIn(false, stage);
    assert.equal(recorded(met), 1); assert.equal(sentMet(met), true);
    assert.equal(recorded(unmet), 0); assert.equal(sentMet(unmet), false);
    assert.notDeepEqual(xmarksJournal(q, met), xmarksJournal(q, unmet), `stage ${stage}`);
  }
  assert.equal(recorded(loggedIn(true, 0)), -1, 'not started: accepting decides it');
});

test('X Marks starts only in Lumbridge, retakes an unhanded scroll, and Port Sarim talks of sailing', () => {
  const q = register('XMarksTheSpot', 'x_marks_the_spot'), p = player();
  const hooks = [];
  const api = new Proxy({ core, persistAttribute() {}, onNpcDialogueVariant: (fn) => hooks.push(fn), onCustomEvent() {} },
    { get: (target, key) => key in target ? target[key] : () => {} });
  require('../plugins/quests/quests/XMarksTheSpot.Quest')(api);
  const at = (x, y) => ({ getLocation: () => new core.Location(x, y, 0) });
  const lumbridge = at(3228, 3241), sarim = at(3054, 3245);
  const variant = (npc) => hooks.map((fn) => fn({ npcId: 8484, npc, player: p })).find((v) => v !== null && v !== undefined);
  assert.equal(variant(lumbridge), 'starting-off-if-the-player-has-not-visited-great-kourend-before');
  assert.equal(variant(sarim), 'standard-dialogue-at-port-sarim-first-time');
  p.getPacketSender().sendVarbit(4897, 1);
  assert.equal(variant(lumbridge), 'starting-off-if-the-player-has-visited-great-kourend-before');
  assert.equal(variant(sarim), 'standard-dialogue-at-port-sarim-subsequent-dialogue');
  p.setAttribute('x-marks-the-spot:accepted', 1);
  assert.match(variant(lumbridge), /^starting-off-talking-to-veos-again/);
});

test('X Marks casket used on Port Sarim Veos is handed over without the greeting (rsprox rev 241)', () => {
  const q = register('XMarksTheSpot', 'x_marks_the_spot'), p = player();
  q.quest.setStage(p, 5); p.items.set(23071, 1);
  // Runs the chain's actions (the message step is one) and keeps what each box says.
  const said = [];
  let current;
  p.getDialogueManager = () => ({ reset() {}, advance() {}, getCurrent: () => current,
    startDialogues(chain) {
      current = chain;
      for (const entry of [...chain.getDialogues().values()].sort((a, b) => a.getIndex() - b.getIndex())) {
        if (current !== chain) break;
        if (entry.getText) said.push(String(entry.getText()));
        else if (entry.constructor.name === 'ActionDialogue') entry.send(p);
      }
    },
  });
  const target = { getLocation: () => new core.Location(3054, 3245, 0) };
  const elsewhere = { player: p, npcId: 8484, itemId: 23071, target: { getLocation: () => new core.Location(3228, 3241, 0) } };
  q.call('onItemOnNpc', elsewhere);
  assert.equal(elsewhere.handled, undefined);
  const use = { player: p, npcId: 8484, itemId: 23071, target };
  q.call('onItemOnNpc', use);
  assert.equal(use.handled, true);
  assert.ok(said.some((text) => text.includes('You give Veos the Ancient Casket.')), JSON.stringify(said));
  assert.ok(!said.some((text) => text.includes('Hello there.')), 'the greeting is skipped');
  assert.equal(p.items.get(23071), 0);
  assert.equal(q.quest.varpValue(5, p), 7);
});

test('X Marks digs and the orb play their captured synths and item boxes', () => {
  const q = register('XMarksTheSpot', 'x_marks_the_spot'), p = player();
  const boxes = [];
  p.getDialogueManager = () => ({ reset() {}, startDialogues(chain) { boxes.push(...chain.getDialogues().values()); } });
  const sounds = () => p.packets.filter(([m]) => m === 'sendSoundEffect' || m === 'sendSound').map(([, sound, ...rest]) => sound?.getId?.() ?? sound);
  q.quest.setStage(p, 3); p.items.set(23069, 1);
  p.moveTo(new core.Location(3203, 3212, 0)); q.call('onItemAction', { player: p, itemId: 23069, option: 'Feel' });
  assert.ok(sounds().includes(1198), JSON.stringify(p.packets.slice(-5).map((packet) => packet[0])));
  p.moveTo(new core.Location(3155, 3237, 0)); q.call('onItemAction', { player: p, itemId: 23069, option: 'Feel' });
  assert.ok(sounds().includes(1200));
  // Both captured third-dig tiles; the box shows the second scroll while the third is given.
  for (const [x, y] of [[3108, 3262], [3109, 3264]]) {
    q.quest.setStage(p, 3); p.items.set(23069, 1); p.items.delete(23070); boxes.length = 0;
    p.moveTo(new core.Location(x, y, 0));
    const dig = { player: p, itemId: 952, option: 'Dig' }; q.call('onCanUseItem', dig);
    assert.equal(dig.allow, false, `${x},${y}`);
    assert.equal(p.items.get(23070), 1);
    assert.equal(boxes[0].getItemId(), 23068);
  }
  assert.ok(sounds().includes(1470));
});

test('Pirate chest remains open for four ticks, exchanges the key at closing, and cleans up on logout', () => {
  const q=register('PiratesTreasure','pirates_treasure'),p=player();q.quest.setStage(p,2);p.items.set(432,1);
  const use=()=>q.call('onItemOnObject',{player:p,objectId:2079,itemId:432});use();use();
  assert.equal(p.items.get(432),1);assert.equal(p.items.get(433),undefined);
  assert.ok(p.packets.some(([m,obj])=>m==='sendObject'&&obj.getId()===2080));
  q.tick(3);assert.equal(p.items.get(433),undefined);q.tick(1);assert.equal(p.items.get(432),0);assert.equal(p.items.get(433),1);
  assert.equal(p.messages.filter(m=>m==='You take the message from the chest.').length,1);
  assert.ok(p.packets.some(([m,obj])=>m==='sendObject'&&obj.getId()===2079));
  p.items.set(432,1);p.items.delete(433);use();q.call('onPlayerLogout',{player:p});q.tick(4);
  assert.equal(p.items.get(432),1);assert.equal(p.items.get(433),undefined);
});

test('X Marks ending waits for its completion scroll close and resumes only once', () => {
  const q=register('XMarksTheSpot','x_marks_the_spot'),p=player();q.quest.setStage(p,5);p.items.set(23071,1);
  q.emit('npc-dialogue:action',{player:p,npcId:8484,stepId:'HSuTNF'});
  let chains=[];p.getDialogueManager=()=>({reset(){},startDialogues(chain){chains.push(chain);}});
  const finish={player:p,npcId:8484,stepId:'03vD77'};q.emit('npc-dialogue:action',finish);assert.equal(finish.end,true);assert.equal(chains.length,0);
  q.emit('interface:closed',{player:p,interfaceId:203});assert.equal(chains.length,0);
  q.emit('interface:closed',{player:p,interfaceId:153});assert.equal(chains.length,1);
  const lines=[...chains[0].getDialogues().values()].filter(e=>e.getText).map(e=>e.getText()).join(' ');
  assert.ok(lines.includes("Anyway, I'd best be getting back to Great Kourend."));
  q.emit('interface:closed',{player:p,interfaceId:153});assert.equal(chains.length,1);
});


test("Zembo only offers the canonical Barcrawl choice during native progress1", () => {
  const q = register('PiratesTreasure', 'pirates_treasure'), p = player();
  const option = require('../data/definitions/npc-dialogues.json').Zembo.steps.find((step) => step.type === 'choice').options[2];
  const answer = q.hooks.get('onNpcDialogueCondition')[0];
  for (const progress of [0, 1, 2, 3]) {
    p.getPacketSender().sendVarbit(13714, progress);
    assert.equal(answer({ player: p, npcId: core.NpcIdentifiers.ZEMBO, text: option.condition }), progress === 1);
  }
  assert.equal(answer({ player: p, npcId: core.NpcIdentifiers.LUTHAS, text: option.condition }), null, 'foreign NPC conditions remain unclaimed');
  assert.equal(answer({ player: p, npcId: core.NpcIdentifiers.ZEMBO, text: 'Unrelated condition' }), null);
});

test("as captured (rev 242): Wydin's crate gives the rum four ticks in, then asks about a banana four ticks later", () => {
  const q = register('PiratesTreasure', 'pirates_treasure'), p = player();
  q.quest.setStage(p, 1);
  p.attributes.set('pirates-treasure.employment', 2);
  p.attributes.set('pirates-treasure.rum', 2);
  p.getEquipment = () => ({ get: () => ({ getId: () => core.ItemIdentifiers.WHITE_APRON }) });
  const search = () => q.call('onObjectInteraction', { player: p, objectId: core.ObjectIdentifiers.CRATE_14,
    clickType: 1, definition: { getInteractions: () => ['Search'] } });
  const sounds = () => p.packets.filter(([method, id]) => method === 'sendSoundEffect' && id === 2582).length;

  // A full bag keeps the shipped rum waiting, and no banana is offered.
  for (let i = 0; i < 28; i++) p.items.set(20000 + i, 1);
  search();
  assert.deepEqual(p.messages, ['There are a lot of bananas in the crate.']);
  q.tick(4);
  assert.equal(p.attributes.get('pirates-treasure.rum'), 2);
  assert.equal(p.items.get(core.ItemIdentifiers.KARAMJAN_RUM), undefined);
  assert.equal(p.messages.at(-1), 'You need more inventory space.');
  q.tick(4); assert.equal(q.prompts.length, 0);

  // Ticks 942, 946, 950: the bananas, the rum (pick2), the question.
  p.items.delete(20000); p.messages.length = 0;
  search(); search();
  assert.deepEqual(p.messages, ['There are a lot of bananas in the crate.'], 'a second click while searching does nothing');
  q.tick(3); assert.equal(p.items.get(core.ItemIdentifiers.KARAMJAN_RUM), undefined);
  q.tick(1);
  assert.equal(p.items.get(core.ItemIdentifiers.KARAMJAN_RUM), 1);
  assert.equal(p.attributes.get('pirates-treasure.rum'), 0);
  assert.equal(p.messages.at(-1), 'You find your bottle of rum in amongst the bananas.');
  assert.equal(sounds(), 1);
  q.tick(3); assert.equal(q.prompts.length, 0);
  q.tick(1);
  assert.equal(q.prompts.length, 1);
  assert.equal(q.prompts[0].title, 'Do you want to take a banana?');
  p.items.delete(20001);
  choose(q.prompts[0], 'Yes.');
  assert.equal(p.items.get(core.ItemIdentifiers.BANANA), 1);
  assert.equal(p.messages.at(-1), 'You take a banana.');
  assert.equal(sounds(), 2, 'pick2 again as the banana comes out (tick 953)');

  // Without shipped rum the question follows the bananas line by four ticks.
  search(); q.tick(3); assert.equal(q.prompts.length, 1); q.tick(1);
  assert.equal(q.prompts.length, 2);
  assert.equal(p.items.get(core.ItemIdentifiers.KARAMJAN_RUM), 1, 'repeat search cannot duplicate rum');
});

test("Pirate's Treasure: captured journal, Luthas's re-employment, the Rum Deal line, Wydin's door and the locked chest", () => {
  const q = register('PiratesTreasure', 'pirates_treasure'), p = player();
  q.quest.setStage(p, 1);
  const journal = () => q.quest.buildJournal(p, q.quest).join('\n').replace(/<col=[0-9a-f]+>/g, '');
  assert.match(journal(), /I need to go to Karamja and buy some rum\. I hope it is not too\nexpensive\./);
  q.emit('npc-dialogue:choice', { player: p, npcId: core.NpcIdentifiers.LUTHAS, option: 'Could you offer me employment on your plantation?' });
  assert.match(journal(), /Now all I need is some rum to hide in the next crate destined\nfor Wydin's store\.\.\./);
  p.attributes.set('pirates-treasure.rum', 1);
  assert.match(journal(), /I have hidden my rum in the crate\. I should fill it with bananas\nand speak to Luthas/);
  p.attributes.set('pirates-treasure.rum', 2);
  assert.match(journal(), /<str>I have taken employment on the banana plantation, as {2}the/);
  assert.match(journal(), /I have spoken to Luthas, and the crate has been shipped to\nWydin's store in Port Sarim north of the jail\./);
  q.quest.setStage(p, 2);
  assert.match(journal(), /<str>I have smuggled some rum off Karamja, and retrieved it from/);
  p.items.set(core.ItemIdentifiers.CHEST_KEY, 1);
  assert.match(journal(), /I have a key that can be used to unlock the chest that holds/);
  p.items.delete(core.ItemIdentifiers.CHEST_KEY);

  // "Thank you, I'll be on my way" after a payment ends the plantation job, not Wydin's.
  p.attributes.set('pirates-treasure.employment', 3);
  q.emit('npc-dialogue:choice', { player: p, npcId: core.NpcIdentifiers.LUTHAS, option: "Thank you, I'll be on my way" });
  assert.equal(p.attributes.get('pirates-treasure.employment'), 2);
  q.emit('npc-dialogue:choice', { player: p, npcId: core.NpcIdentifiers.LUTHAS, option: 'Will you pay me for another crate full?' });
  assert.equal(p.attributes.get('pirates-treasure.employment'), 2);

  // With the rum handed over, Frank offers only "Arr!" and trade (rev 242 capture, ticks 1034-1042).
  const variant = q.hooks.get('onNpcDialogueVariant')[0];
  p.items.set(core.ItemIdentifiers.CHEST_KEY, 1);
  assert.deepEqual(variant({ player: p, npcId: core.NpcIdentifiers.REDBEARD_FRANK }), { page: 'Redbeard Frank', variant: 'after-pirate-s-treasure' });
  p.items.delete(core.ItemIdentifiers.CHEST_KEY);
  assert.equal(variant({ player: p, npcId: core.NpcIdentifiers.REDBEARD_FRANK }).variant, 'delivering-the-rum-reclaiming-the-key');

  // Frank's Braindeath line follows Rum Deal's completion.
  const answer = q.hooks.get('onNpcDialogueCondition')[0];
  assert.equal(answer({ player: p, npcId: core.NpcIdentifiers.REDBEARD_FRANK, stepId: '6py1j9', text: 'If the player has completed Rum Deal:' }), false);

  // Wydin's door: from the shop only his aproned employee goes in; from the stock room anyone comes out.
  const door = (x, employment, apron) => {
    const guest = player();
    guest.moveTo(new core.Location(x, 3204, 0));
    guest.attributes.set('pirates-treasure.employment', employment);
    if (apron) guest.getEquipment = () => ({ get: () => ({ getId: () => core.ItemIdentifiers.WHITE_APRON }) });
    const request = { player: guest, objectId: core.ObjectIdentifiers.DOOR_56, location: { x: 3012, y: 3204, z: 0 }, handled: false };
    q.emit('door:toggle', request);
    return request.handled;
  };
  assert.equal(door(3012, 0, false), true, 'not hired: Wydin stops the player');
  assert.equal(door(3012, 2, false), true, 'hired without the apron worn');
  assert.equal(door(3012, 2, true), false, 'hired and aproned: Doors opens it');
  assert.equal(door(3011, 0, false), false, 'leaving the stock room');

  // Gerrant's hooked apron (7957) says its line as it is taken (tick 850); another spawn says nothing.
  const taken = (id) => q.emit('ground-items:taken', { player: p, groundItem: { getItem: () => ({ getId: () => id }) }, itemId: 1005 });
  taken(1005); assert.notEqual(p.messages.at(-1), 'You take an apron. It feels freshly starched and smells of laundry.');
  taken(7957); assert.equal(p.messages.at(-1), 'You take an apron. It feels freshly starched and smells of laundry.');

  // Open on the chest: "The chest is locked." with sound 2402 (ticks 1107, 1123).
  q.call('onObjectInteraction', { player: p, objectId: core.ObjectIdentifiers.CHEST_4, clickType: 1, definition: { getInteractions: () => ['Open'] } });
  assert.equal(p.messages.at(-1), 'The chest is locked.');
  assert.ok(p.packets.some(([method, id]) => method === 'sendSoundEffect' && id === 2402));
});
