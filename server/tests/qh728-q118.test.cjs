// From server/: node --test tests/qh728-q118.test.cjs (after the baseline build).
// Focused Tribal Totem contracts: the two GPDT crates, employee delivery, the
// teleport block, the locked front door / KURT door, the thieving-gated stairs,
// the chest, the hand-in reward, post-quest dialogue and login replay of varp 200.
// Box texts, timings and effects are those of rsprox local capture 106061.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();

require('node:test').before(async () => {
  await require('../dist/game/cache/CachePipeline').CachePipeline.initialize(
    require('node:path').resolve(__dirname, '..'));
});
const { PluginManager } = require('../dist/plugins/PluginManager');
const runtime = require('../plugins/quests/QuestRuntime');
const freeToAct = require('./free-to-act.cjs');
const dialogues = require('../data/definitions/npc-dialogues.json');
const dialogueIndex = require('../data/definitions/npc-dialogue-index.json');
const core = PluginManager.getCoreApi();
const noop = () => {};

const LABEL_TAKEN = 'There is a label on this crate. It says:<br>' +
  '<col=0000ff>Lord Handelmort, Handelmort Mansion, Ardougne</col><br>You carefully peel it off and take it.';
const CRATE_HEADING = 'There is a label on this crate. It says;';
const CROMPERTY = 5314;
const GPDT = core.NpcIdentifiers.GPDT_EMPLOYEE;
const TOTEM = core.ItemIdentifiers.TOTEM;
const LABEL = core.ItemIdentifiers.ADDRESS_LABEL;

// Delayed actions run when the test says so.
let scheduled = [];
const runTick = () => { const due = scheduled; scheduled = []; for (const task of due) task.execute(); };
const runTasks = () => { while (scheduled.length) runTick(); };

function makePlayer() {
  const attrs = new Map();
  const items = new Map();
  const bankItems = new Map();
  const messages = [];
  const moves = [];
  const log = [];
  const drops = [];
  const xp = [];
  const varbits = new Map();
  const chat = [];
  let boxes = [];
  let full = false;
  let location = new core.Location(0, 0, 0);
  let interfaceId = -1;
  let thieving = 21;
  const inventory = {
    getAmount: id => items.get(id) ?? 0,
    contains: id => (items.get(id) ?? 0) > 0,
    adds: (id, amount = 1) => {
      if (!items.has(id) && inventory.getFreeSlots() <= 0) {
        inventory.full();
        return inventory;
      }
      items.set(id, (items.get(id) ?? 0) + amount);
      return inventory;
    },
    forceAdd: (_player, item) => {
      const id = item.getId();
      const amount = item.getAmount();
      if (full && !(id === core.ItemIdentifiers.COINS && items.has(id))) {
        drops.push([id, amount]);
        return;
      }
      items.set(id, (items.get(id) ?? 0) + amount);
    },
    deleteNumber: (id, amount = 1) => {
      items.set(id, Math.max(0, (items.get(id) ?? 0) - amount));
      return true;
    },
    getFreeSlots: () => (full ? 0 : 28 - [...items.values()].filter(amount => amount > 0).length),
    isFull: () => full || inventory.getFreeSlots() <= 0,
    full: () => messages.push('Not enough space in your inventory.'),
    getItems: () => [],
  };
  const sender = new Proxy({
    getVarbit: id => varbits.get(id) ?? 0,
    sendVarbit: (id, value) => { varbits.set(id, value); log.push(['sendVarbit', id, value]); return sender; },
    sendInterface: id => { interfaceId = id; log.push(['sendInterface', id]); return sender; },
    closeInterface: () => { interfaceId = -1; log.push(['closeInterface']); return sender; },
  }, { get: (target, prop) => target[prop] ?? ((...args) => { log.push([String(prop), ...args]); return sender; }) });
  // The boxes of the open chat chain; `proceed` continues past the first one.
  const flush = () => { while (boxes[0] instanceof core.ActionDialogue) boxes.shift().send(); };
  const dialogueManager = {
    isActive: () => boxes.length > 0,
    getCurrent: () => boxes[0] ?? null,
    startDialogues: builder => {
      boxes = [...builder.getDialogues().values()];
      for (const box of boxes) if (box.getText) chat.push(box.getText());
      flush();
    },
    proceed: () => { boxes.shift(); flush(); },
    handleResume: noop,
    reset: () => { boxes = []; },
  };
  let held = false, holds = 0;
  const movementQueue = {
    reset: noop,
    setBlockMovement: value => { held = value; holds++; log.push(['blockMovement', value]); },
    getBlockMovementGeneration: () => holds,
    isMovementBlocked: () => held,
    didMovePreviousCycle: () => true, // walked up to whatever is clicked
  };
  return freeToAct({
    attrs, items, bankItems, messages, moves, log, drops, xp, varbits, chat,
    setFull(value) { full = value; },
    setThieving(value) { thieving = value; },
    setLocation(x, y, z = 0) { location = new core.Location(x, y, z); },
    getAttribute: key => attrs.get(key),
    setAttribute: (key, value) => attrs.set(key, value),
    getInventory: () => inventory,
    getBank: () => ({ getAmount: id => bankItems.get(id) ?? 0 }),
    getEquipment: () => ({ get: () => null }),
    getSkillManager: () => ({
      getCurrentLevel: skill => (skill === core.Skill.THIEVING ? thieving : 1),
      getMaxLevel: skill => (skill === core.Skill.THIEVING ? thieving : 1),
      addExperiences: (skill, amount) => xp.push([skill?.getIndex?.() ?? skill, amount]),
    }),
    getUsername: () => 'q118-test',
    getPrivateArea: () => null,
    getPacketSender: () => sender,
    getInterfaceId: () => interfaceId,
    setInterfaceId: id => { interfaceId = id; },
    getDialogueManager: () => dialogueManager,
    getLocation: () => location,
    getMovementQueue: () => movementQueue,
    getHitpoints: () => 10,
    moveTo: next => { location = next; moves.push([next.getX(), next.getY(), next.getZ()]); },
    performAnimation: animation => log.push(['animation', animation.getId()]),
    performGraphic: graphic => log.push(['graphic', graphic.getId()]),
    sendMessage: text => messages.push(text),
    isRegistered: () => true,
    isDyingReturn: () => false,
  });
}

function harness() {
  const events = {}, variants = [], conditions = [], itemOnObject = [], objectInteraction = [], itemAction = [], logins = [], logouts = [], buttons = [];
  const registered = [], deregistered = [], emitted = [], sounds = [];
  const ObjectManager = {
    register: object => registered.push(object),
    deregister: object => { deregistered.push(object); object.removed = true; },
  };
  const testCore = {
    ...core, ObjectManager,
    TaskManager: { submit: task => scheduled.push(task) },
    Sounds: { sendSound: (_player, sound) => sounds.push(sound.getId()) },
  };
  scheduled = [];
  const api = new Proxy({
    core: testCore,
    persistAttribute: noop,
    emitCustomEvent: (key, payload) => emitted.push([key, payload]),
    onNpcDialogueVariant: handler => variants.push(handler),
    onNpcDialogueCondition: handler => conditions.push(handler),
    onObjectInteraction: handler => objectInteraction.push(handler),
    onItemOnObject: handler => itemOnObject.push(handler),
    onItemAction: handler => itemAction.push(handler),
    onPlayerLogin: handler => logins.push(handler),
    onPlayerLogout: handler => logouts.push(handler),
    onInterfaceActionButton: (_uids, handler) => buttons.push(handler),
    onCustomEvent: (key, handler) => (events[key] ??= []).push(handler),
  }, { get: (target, key) => target[key] ?? noop });
  require('../plugins/quests/quests/TribalTotem.Quest')(api);
  const emit = (name, payload) => { events[name].forEach(handler => handler(payload)); return payload; };
  return { events, emit, emitted, sounds, variants, conditions, itemOnObject, objectInteraction, itemAction, logins, logouts, buttons,
    registered, deregistered, quest: runtime.getRegisteredQuests().at(-1) };
}

const option = text => ({ definition: { getInteractions: () => [text] }, clickType: 1 });
const objectEvent = (player, objectId, x, y, z, action, object) =>
  ({ player, objectId, location: { x, y, z }, ...option(action), handled: false, ...(object ? { object } : {}) });
const objectAt = (id, x, y, z) => new core.GameObject(id, new core.Location(x, y, z), 10, 0, null);
const wire = (player, id = 200) => player.log.filter(row => row[0] === 'sendConfig' && row[1] === id).at(-1)?.[2];
const click = (h, event) => { h.objectInteraction.forEach(handler => handler(event)); return event; };
const useLabel = (h, player) => {
  const event = { player, itemId: LABEL, objectId: 2708, location: { x: 2650, y: 3271, z: 0 }, handled: false };
  h.itemOnObject.forEach(handler => handler(event));
  return event;
};
const agreeDelivery = (h, player) => {
  const line = h.emit('npc-dialogue:line', { player, npcId: GPDT, text: 'Well... I guess we could do it now...' });
  line.before?.();
};
const castTeleport = (h, player) =>
  h.emit('npc-dialogue:action', { player, startedOn: player.getLocation(), npcId: CROMPERTY, stepId: 'bCwZ9I', handled: false });

test('fresh stage 0 starts on the canonical Kangai page and mirrors varp 200', () => {
  const h = harness();
  const p = makePlayer();
  assert.equal(h.quest.getStage(p), 0);
  assert.deepEqual(h.variants.at(-1)({ player: p, npcId: core.NpcIdentifiers.KANGAI_MAU }),
    { page: 'Tribal Totem', variant: 'getting-started-talking-to-kangai-mau' });
  assert.ok(dialogues['Tribal Totem'].variants['getting-started-talking-to-kangai-mau']);
  assert.ok(dialogueIndex['5316'].some(entry => entry.page === 'Transcript:Tribal Totem' &&
    entry.variants.includes('getting-started-talking-to-kangai-mau')));

  const start = () => h.emit('npc-dialogue:hook',
    { player: p, npcId: core.NpcIdentifiers.KANGAI_MAU, hook: 'quest:tribal-totem:start' });
  // Wiki: 21 Thieving is {{Questreqstart|no}}; only the stairs trap needs it.
  p.setThieving(1);
  start();
  assert.equal(h.quest.getStage(p), 1);
  assert.equal(wire(p), 1);
  assert.ok(p.messages.some(text => /^You've started a new quest: .*Tribal Totem/.test(text)));
  assert.deepEqual(h.variants.at(-1)({ player: p, npcId: core.NpcIdentifiers.KANGAI_MAU }),
    { page: 'Tribal Totem', variant: 'returning-back-to-kangai-mau' }, 'once started he asks for the totem');
});

test('the north-east crate gives the label and Cromperty\'s south crate receives it', () => {
  const h = harness();
  const p = makePlayer();
  h.quest.setStage(p, 1);
  assert.equal(core.ObjectIdentifiers.CRATE_19, 2707, 'north-east crate is cache 2707');
  assert.equal(core.ObjectIdentifiers.CRATE_20, 2708, 'Cromperty crate is cache 2708');

  const south = click(h, objectEvent(p, 2708, 2650, 3271, 0, 'Investigate'));
  assert.equal(south.handled, true);
  assert.equal(p.items.get(LABEL) ?? 0, 0, 'Cromperty\'s crate does not give a label');
  assert.deepEqual(p.chat.slice(-2), [CRATE_HEADING,
    'Senior Patents Clerk, Chamber of Invention, The Wizards\' Tower, Misthalin. The crate is securely fastened shut and ready for delivery.']);

  const north = click(h, objectEvent(p, 2707, 2650, 3273, 0, 'Investigate'));
  assert.equal(north.handled, true);
  assert.equal(p.items.get(LABEL), 1, 'the north-east crate gives the address label');
  assert.equal(p.chat.at(-1), LABEL_TAKEN);

  click(h, objectEvent(p, 2707, 2650, 3273, 0, 'Investigate'));
  assert.equal(p.chat.at(-1), 'You can see the gluey outline from where you peeled the address label off.');
  assert.equal(p.items.get(LABEL), 1);

  const wrongCrate = { player: p, itemId: LABEL, objectId: 2707, location: { x: 2650, y: 3273, z: 0 }, handled: false };
  h.itemOnObject.forEach(handler => handler(wrongCrate));
  assert.equal(wrongCrate.handled, false, 'the label is not used on the crate it came from');

  assert.equal(useLabel(h, p).handled, true);
  assert.equal(p.chat.at(-1),
    'You carefully place the delivery address label over the existing label,<br>covering it completely.');
  assert.equal(p.items.get(LABEL), 1, 'nothing changes until the box is continued');
  assert.equal(h.quest.getStage(p), 1);

  p.getDialogueManager().proceed();
  assert.equal(p.items.get(LABEL) ?? 0, 0, 'the label is consumed');
  assert.equal(h.quest.getStage(p), 2);
  assert.equal(wire(p), 2);
  assert.ok(p.getDialogueManager().getCurrent() instanceof core.PlayerDialogue);
  assert.equal(p.chat.at(-1), 'Now I just need someone to deliver it for me.');

  click(h, objectEvent(p, 2708, 2650, 3271, 0, 'Investigate'));
  assert.deepEqual(p.chat.slice(-2), [CRATE_HEADING, 'To Lord Handelmort, Handelmort Mansion, Ardougne.']);
});

test('banked label prevents a duplicate and a full bag can retry the label receipt', () => {
  const h = harness();
  const p = makePlayer();
  h.quest.setStage(p, 1);
  p.bankItems.set(LABEL, 1);
  click(h, objectEvent(p, 2707, 2650, 3273, 0, 'Investigate'));
  assert.equal(p.items.get(LABEL) ?? 0, 0, 'the source does not duplicate a banked label');

  p.bankItems.set(LABEL, 0);
  p.setFull(true);
  click(h, objectEvent(p, 2707, 2650, 3273, 0, 'Investigate'));
  assert.equal(p.items.get(LABEL) ?? 0, 0);
  assert.equal(p.chat.includes(LABEL_TAKEN), false);
  p.setFull(false);
  click(h, objectEvent(p, 2707, 2650, 3273, 0, 'Investigate'));
  assert.equal(p.items.get(LABEL), 1, 'the label can be taken when capacity is available');
});

test('the delivery is agreed on the employee\'s line, only for a relabelled crate', () => {
  const h = harness();
  const p = makePlayer();
  const variant = () => h.variants.at(-1)({ player: p, npcId: GPDT }).variant;
  h.quest.setStage(p, 1);
  assert.equal(variant(), 'investigating-the-gpdt-depot-talking-to-a-gpdt-employee');
  agreeDelivery(h, p);
  assert.equal(h.quest.getStage(p), 1);

  h.quest.setStage(p, 2);
  assert.equal(variant(), 'investigating-the-gpdt-depot-talking-to-gpdt-employee-after-using-the-address-label-on-the-crate');
  agreeDelivery(h, p);
  assert.equal(h.quest.getStage(p), 3);
  assert.equal(wire(p), 3);
  assert.equal(variant(), 'investigating-the-gpdt-depot-talking-to-a-gpdt-employee', 'the crate is gone');
});

test('the block teleport casts for four ticks: to the depot before delivery, into the mansion after', () => {
  const h = harness();
  const p = makePlayer();
  p.setLocation(2682, 3326);
  h.quest.setStage(p, 2);
  const line = h.emit('npc-dialogue:line', { player: p, npcId: CROMPERTY, text: 'Dipsolum sententa sententi!' });
  assert.equal(line.skip, true, 'the incantation is said with the cast');

  const early = castTeleport(h, p);
  assert.equal(early.handled, true);
  assert.deepEqual(p.log.filter(row => row[0] === 'graphic').map(row => row[1]), [110]);
  assert.equal(p.moves.length, 0, 'the move waits for the cast');
  runTasks();
  assert.deepEqual(p.moves.at(-1), [2649, 3271, 0], 'the other block is still at the depot');
  assert.equal(h.quest.getStage(p), 2);

  p.setLocation(2682, 3326);
  h.quest.setStage(p, 3);
  castTeleport(h, p);
  castTeleport(h, p);
  assert.equal(scheduled.length, 1, 'a second cast during the first is ignored');
  assert.equal(scheduled[0].getDelay?.() ?? 4, 4);
  runTasks();
  assert.deepEqual(p.moves.at(-1), [2638, 3321, 0]);
  assert.equal(h.quest.getStage(p), 4);
  assert.equal(wire(p), 4);

  p.setLocation(2682, 3326);
  castTeleport(h, p);
  runTasks();
  assert.deepEqual(p.moves.at(-1), [2638, 3321, 0], 'he can send the player back in');

  const interrupted = makePlayer();
  interrupted.setLocation(2682, 3326);
  h.quest.setStage(interrupted, 3);
  castTeleport(h, interrupted);
  interrupted.setLocation(3222, 3218);
  runTasks();
  assert.equal(interrupted.moves.length, 0, 'another teleport during the cast wins');
  assert.equal(h.quest.getStage(interrupted), 3);
});

test('a death during the cast keeps its movement hold and leaves the player where they are', () => {
  const { Player } = require('../dist/game/entity/impl/player/Player');
  const { PlayerDeathTask } = require('../dist/game/task/impl/PlayerDeath');
  const h = harness();
  const sender = new Proxy({}, { get: () => () => sender });
  const cast = () => {
    const p = new Player(null);
    p.setIndex(7701);
    p.getPacketSender = () => sender;
    p.isRegistered = () => true;
    p.setLocation(new core.Location(2682, 3326, 0));
    h.quest.setStage(p, 3);
    castTeleport(h, p);
    assert.equal(p.getMovementQueue().isMovementBlocked(), true);
    return p;
  };
  const unmoved = p => {
    assert.deepEqual([p.getLocation().getX(), p.getLocation().getY()], [2682, 3326]);
    assert.equal(h.quest.getStage(p), 3);
  };

  // The death task's first tick takes its own hold; the player is still on the cast tile.
  const dying = cast();
  new PlayerDeathTask(dying).execute();
  runTasks();
  unmoved(dying);
  assert.equal(dying.getMovementQueue().isMovementBlocked(), true, 'the death still holds the player');

  // Out of hitpoints before the death task has run: no move either.
  const slain = cast();
  slain.getHitpoints = () => 0;
  runTasks();
  unmoved(slain);
});

test('the locked front door and the KURT combination door use the cache ids and tiles', () => {
  const h = harness();
  const p = makePlayer();
  assert.equal(core.ObjectIdentifiers.DOOR_101, 2706, 'front door is cache 2706');
  assert.equal(core.ObjectIdentifiers.DOOR_100, 2705, 'combination door is cache 2705');
  const front = () => h.emit('door:toggle', { player: p, objectId: 2706, location: { x: 2635, y: 3321, z: 0 }, handled: false });

  // The wall is the north edge of 3321, so a player on that tile is still outside.
  for (const y of [3320, 3321]) {
    p.setLocation(2635, y, 0);
    assert.equal(front().handled, true, `locked from y=${y}`);
  }
  assert.ok(p.messages.includes('This door is securely locked.'));
  p.setLocation(2635, 3322, 0);
  assert.equal(front().handled, false, 'the front door is only locked from outside');

  p.setLocation(2635, 3323, 0);
  const wrong = click(h, objectEvent(p, 2705, 2635, 3321, 0, 'Open'));
  assert.equal(wrong.handled, false, 'the old swapped tile is not the combination door');

  const combination = click(h, objectEvent(p, 2705, 2634, 3323, 0, 'Open'));
  assert.equal(combination.handled, true, 'opening the locked door enters its real combination interface');
  assert.ok(p.log.some(([method, group]) => method === 'sendInterface' && group === 369));
  assert.deepEqual([14807, 14808, 14809, 14810].map(id => p.varbits.get(id)), [1, 1, 1, 1],
    'cache code values are initialized in their valid 1..26 range');
  assert.equal(p.messages.includes('The combination seems correct!'), false, 'opening alone cannot auto-solve KURT');

  const enter = buttonId => h.buttons.forEach(handler => handler({ player: p, buttonId, handled: false }));
  enter(0x0171003c);
  assert.equal(p.varbits.get(14807), 26, 'left wraps from A to Z');
  enter(0x01710048);
  assert.equal(p.varbits.get(14807), 1, 'right wraps from Z to A');
  enter(0x0171003b);
  assert.ok(p.messages.includes('This combination is incorrect.'), 'wrong code is refused');
  p.setInterfaceId(-1);
  h.emit('interface:closed', { player: p, interfaceId: 369 });
  enter(0x01710048);
  assert.equal(p.varbits.get(14807), 1, 'closed puzzle rejects a stale button packet');
  const reopened = click(h, objectEvent(p, 2705, 2634, 3323, 0, 'Open'));
  assert.equal(reopened.handled, true);
  const controls = [
    [0x01710048, 10], [0x0171004a, 20], [0x0171004c, 17], [0x0171004e, 19],
  ];
  for (const [button, turns] of controls) for (let i = 0; i < turns; i++) enter(button);
  enter(0x0171003b);
  assert.deepEqual([14807, 14808, 14809, 14810].map(id => p.varbits.get(id)), [11, 21, 18, 20]);
  assert.equal(p.getAttribute('tribal-totem:kurt-door-unlocked'), true);
  assert.ok(p.messages.includes('The combination seems correct!'));
  const unlocked = click(h, objectEvent(p, 2705, 2634, 3323, 0, 'Open'));
  assert.equal(unlocked.handled, false, 'only the solved door yields to the normal Doors handler');
});

test('investigating the trap stairs needs 21 Thieving and climbing before that drops the player', () => {
  const h = harness();
  const p = makePlayer();
  p.setThieving(20);
  const low = click(h, objectEvent(p, 2711, 2631, 3322, 0, 'Investigate'));
  assert.equal(low.handled, true);
  assert.equal(p.attrs.get('quest.tribal_totem.stairs_investigated'), undefined);
  assert.ok(p.messages.includes("You don't find anything interesting."));

  p.setThieving(21);
  click(h, objectEvent(p, 2711, 2631, 3322, 0, 'Investigate'));
  assert.equal(p.attrs.get('quest.tribal_totem.stairs_investigated'), 1);
  assert.match(p.chat.at(-1), /^Your trained senses as a thief enable you to see that there is a trap<br>/);

  const faller = makePlayer();
  const stairs = objectAt(2711, 2631, 3322, 0);
  const climb = h.emit('ladders:climb', { player: faller, objectId: 2711, object: stairs, handled: false });
  assert.equal(climb.handled, true);
  assert.deepEqual(faller.moves.at(-1), [2566, 9641, 0]);
  assert.ok(faller.messages.includes('You have fallen through a trap!'));

  const safe = h.emit('ladders:climb', { player: p, objectId: 2711, object: stairs, handled: false });
  assert.equal(safe.handled, true);
  assert.equal(p.messages.at(-1), 'You climb up the stairs.');
  const [name, payload] = h.emitted.at(-1);
  assert.equal(name, 'ladders:climbUp');
  assert.deepEqual([payload.destination.getX(), payload.destination.getY(), payload.destination.getZ()], [2632, 3321, 1]);
  assert.equal(payload.animate, false);
});

test('the KURT interface stops accepting button events on logout', () => {
  const h = harness();
  const p = makePlayer();
  click(h, objectEvent(p, 2705, 2634, 3323, 0, 'Open'));
  h.logouts.forEach(handler => handler({ player: p }));
  h.buttons.forEach(handler => handler({ player: p, buttonId: 0x01710048 }));
  assert.equal(p.varbits.get(14807), 1);
});

test('the chest opens over two ticks, and searching takes the totem and shuts it', () => {
  const h = harness();
  const p = makePlayer();
  h.quest.setStage(p, 4);
  assert.equal(core.ObjectIdentifiers.CHEST_22, 2710, 'open chest is cache 2710');
  const closed = objectAt(2709, 2638, 3324, 1);
  assert.equal(click(h, objectEvent(p, 2709, 2638, 3324, 1, 'Open', closed)).handled, true);
  assert.ok(p.log.some(([method, , text]) => method === 'sendTypedMessage' && text === 'You open the chest.'));
  assert.equal(h.registered.length, 0, 'the lid lifts after the animation');
  runTick();
  assert.deepEqual(p.log.filter(row => row[0] === 'animation').at(-1), ['animation', 536]);
  assert.equal(h.sounds.at(-1), 52);
  assert.equal(h.registered.length, 0);
  runTick();
  assert.equal(h.deregistered.at(-1), closed);
  const opened = h.registered.at(-1);
  assert.equal(opened?.getId?.(), 2710);
  assert.deepEqual([opened.getLocation().getX(), opened.getLocation().getY(), opened.getLocation().getZ()], [2638, 3324, 1]);
  assert.equal(p.items.get(TOTEM) ?? 0, 0, 'opening alone does not grant the totem');

  assert.equal(click(h, objectEvent(p, 2710, 2638, 3324, 1, 'Search', opened)).handled, true);
  assert.equal(p.items.get(TOTEM), 1);
  assert.deepEqual(p.log.filter(row => row[0] === 'animation').at(-1), ['animation', 535]);
  assert.equal(h.sounds.at(-1), 51);
  runTasks();
  assert.equal(h.registered.at(-1).getId(), 2709, 'the chest shuts itself');
  assert.ok(p.getDialogueManager().getCurrent() instanceof core.ItemStatementDialogue);
  assert.equal(p.getDialogueManager().getCurrent().getItemId(), TOTEM);

  click(h, objectEvent(p, 2710, 2638, 3324, 1, 'Search', opened));
  assert.equal(p.items.get(TOTEM), 1);
  assert.equal(p.chat.at(-1), 'The chest is empty.');

  click(h, objectEvent(p, 2710, 2638, 3324, 1, 'Close', opened));
  assert.equal(h.registered.at(-1)?.getId?.(), 2709);

  const elsewhere = click(h, objectEvent(p, 2709, 3342, 5948, 1, 'Open', objectAt(2709, 3342, 5948, 1)));
  assert.equal(elsewhere.handled, false, 'the shared mansion-copy chest is untouched');
});

test('the totem chest refuses a full bag, and a banked totem cannot be handed in', () => {
  const h = harness();
  const p = makePlayer();
  const opened = objectAt(2710, 2638, 3324, 1);
  const search = () => { click(h, objectEvent(p, 2710, 2638, 3324, 1, 'Search', opened)); runTasks(); };
  h.quest.setStage(p, 3);
  p.setFull(true);
  search();
  assert.equal(p.items.get(TOTEM) ?? 0, 0);
  assert.equal(h.registered.length, 0, 'the chest stays open');

  p.setFull(false);
  const inventory = p.getInventory();
  const adds = inventory.adds;
  inventory.adds = () => inventory; // Container APIs may return themselves on failed insertion.
  search();
  assert.equal(p.items.get(TOTEM) ?? 0, 0);
  assert.equal(p.getDialogueManager().getCurrent(), null, 'the success box requires an observed item receipt');
  inventory.adds = adds;
  search();
  assert.equal(p.items.get(TOTEM), 1);
  p.items.set(TOTEM, 0);
  p.bankItems.set(TOTEM, 1);
  h.quest.setStage(p, 4);

  assert.deepEqual(h.variants.at(-1)({ player: p, npcId: core.NpcIdentifiers.KANGAI_MAU }),
    { page: 'Tribal Totem', variant: 'returning-back-to-kangai-mau' });
  const condition = h.conditions.at(-1);
  const asks = text => condition({ player: p, npcId: core.NpcIdentifiers.KANGAI_MAU, text });
  assert.equal(asks('If the player has the totem in their inventory:'), false);
  assert.equal(asks('If the player does not have the totem in their inventory:'), true);
  const finish = h.emit('npc-dialogue:action', { player: p, npcId: core.NpcIdentifiers.KANGAI_MAU, stepId: 'WkVGYP', handled: false });
  assert.equal(finish.handled, false, 'the hand-in still requires the totem in inventory');
  assert.equal(h.quest.getStage(p), 4);
  assert.equal(p.bankItems.get(TOTEM), 1);
});

test('fresh stage 0 reaches the hand-in and keeps the canonical completion wire', () => {
  const h = harness();
  const p = makePlayer();
  p.setThieving(21);
  // Fixture: the guide book is the reachable ground item at (2638,3292); its
  // pickup is not what this test exercises.
  p.items.set(core.ItemIdentifiers.GUIDE_BOOK, 1);

  assert.equal(h.quest.getStage(p), 0);
  h.emit('npc-dialogue:hook', { player: p, npcId: core.NpcIdentifiers.KANGAI_MAU, hook: 'quest:tribal-totem:start' });
  assert.equal(h.quest.getStage(p), 1);

  click(h, objectEvent(p, 2707, 2650, 3273, 0, 'Investigate'));
  useLabel(h, p);
  p.getDialogueManager().proceed();
  assert.equal(h.quest.getStage(p), 2);

  agreeDelivery(h, p);
  assert.equal(h.quest.getStage(p), 3);

  castTeleport(h, p);
  runTasks();
  assert.equal(h.quest.getStage(p), 4);

  const read = { player: p, itemId: core.ItemIdentifiers.GUIDE_BOOK, option: 'Read', handled: false };
  h.itemAction.forEach(handler => handler(read));
  assert.equal(read.handled, true);
  assert.equal(p.attrs.get('quest.tribal_totem.guide_read'), 1);

  const door = click(h, objectEvent(p, 2705, 2634, 3323, 0, 'Open'));
  assert.equal(door.handled, true, 'the door opens the combination interface, not an automatic pass');
  for (const [button, turns] of [[0x01710048, 10], [0x0171004a, 20], [0x0171004c, 17], [0x0171004e, 19]]) {
    for (let i = 0; i < turns; i++) h.buttons.forEach(handler => handler({ player: p, buttonId: button }));
  }
  h.buttons.forEach(handler => handler({ player: p, buttonId: 0x0171003b }));
  const openedDoor = click(h, objectEvent(p, 2705, 2634, 3323, 0, 'Open'));
  assert.equal(openedDoor.handled, false, 'the correct KURT combination yields to the Doors handler');

  click(h, objectEvent(p, 2711, 2631, 3322, 0, 'Investigate'));
  assert.equal(p.attrs.get('quest.tribal_totem.stairs_investigated'), 1);
  h.emit('ladders:climb', { player: p, objectId: 2711, object: objectAt(2711, 2631, 3322, 0), handled: false });
  assert.equal(h.emitted.at(-1)[0], 'ladders:climbUp');

  // Fixture: the ordinary Climb-up transitions the player to the first floor.
  p.setLocation(2638, 3323, 1);
  click(h, objectEvent(p, 2709, 2638, 3324, 1, 'Open', objectAt(2709, 2638, 3324, 1)));
  runTasks();
  click(h, objectEvent(p, 2710, 2638, 3324, 1, 'Search', h.registered.at(-1)));
  runTasks();
  assert.equal(p.items.get(TOTEM), 1);

  assert.deepEqual(h.variants.at(-1)({ player: p, npcId: core.NpcIdentifiers.KANGAI_MAU }),
    { page: 'Tribal Totem', variant: 'returning-back-to-kangai-mau' });
  const condition = h.conditions.at(-1);
  assert.equal(condition({ player: p, npcId: core.NpcIdentifiers.KANGAI_MAU, text: 'If the player does not have the totem in their inventory:' }), false);
  assert.equal(condition({ player: p, npcId: core.NpcIdentifiers.KANGAI_MAU, text: 'If the player has the totem in their inventory:' }), true);

  const handOver = h.emit('npc-dialogue:action',
    { player: p, npcId: core.NpcIdentifiers.KANGAI_MAU, stepId: 'HAt16t', kind: 'message', handled: false });
  assert.deepEqual(handOver.box, { statement: true }, 'the hand-over is a message box');
  assert.ok(JSON.stringify(dialogues['Tribal Totem'].variants['returning-back-to-kangai-mau']).includes('"HAt16t"'));

  const finish = h.emit('npc-dialogue:action', { player: p, npcId: core.NpcIdentifiers.KANGAI_MAU, stepId: 'WkVGYP', handled: false });
  assert.equal(finish.handled, true);
  assert.equal(h.quest.getStage(p), 5);
  assert.equal(wire(p), 5, 'cache DB row 151 column 19 threshold is 5 on varp 200');
  assert.equal(p.items.get(TOTEM) ?? 0, 0, 'the totem is handed in');
  assert.equal(p.items.get(core.ItemIdentifiers.SWORDFISH), 5);
  assert.deepEqual(p.xp, [[core.Skill.THIEVING.getIndex(), 1775]]);
  assert.ok(p.log.some(([method, jingle]) => method === 'sendJingle' && jingle === 154));
  assert.equal(h.quest.scrollItemId, TOTEM, 'the scroll shows the totem');

  const post = h.variants.at(-1)({ player: p, npcId: core.NpcIdentifiers.KANGAI_MAU });
  assert.deepEqual(post, { page: 'Kangai Mau', variant: 'standard-dialogue-after-the-completion-of-the-quest' });
  assert.ok(dialogues['Kangai Mau'].variants['standard-dialogue-after-the-completion-of-the-quest']);
  assert.ok(dialogueIndex['5316'].some(entry => entry.page === 'Transcript:Kangai Mau' &&
    entry.variants.includes('standard-dialogue-after-the-completion-of-the-quest')));

  h.emit('npc-dialogue:action', { player: p, npcId: core.NpcIdentifiers.KANGAI_MAU, stepId: 'WkVGYP', handled: false });
  assert.equal(p.items.get(core.ItemIdentifiers.SWORDFISH), 5, 'the reward is granted once');
  assert.equal(p.xp.length, 1);

  p.log.length = 0;
  runtime.sendQuestVarps({ player: p });
  assert.equal(wire(p), 5, 'login replay keeps completion on varp 200');

  const oldSave = makePlayer();
  oldSave.setAttribute('quest.tribal_totem.stage', 3);
  runtime.sendQuestVarps({ player: oldSave });
  assert.equal(wire(oldSave), 3, 'an existing stage-3 save replays unchanged');
});

test('a full bag still receives all five swordfish through the reward path', () => {
  const h = harness();
  const p = makePlayer();
  h.quest.setStage(p, 4);
  p.items.set(TOTEM, 1);
  p.setFull(true);
  h.emit('npc-dialogue:action', { player: p, npcId: core.NpcIdentifiers.KANGAI_MAU, stepId: 'WkVGYP', handled: false });
  assert.equal(h.quest.getStage(p), 5);
  const held = p.items.get(core.ItemIdentifiers.SWORDFISH) ?? 0;
  const dropped = p.drops.filter(([id]) => id === core.ItemIdentifiers.SWORDFISH).reduce((sum, [, amount]) => sum + amount, 0);
  assert.equal(held + dropped, 5, 'all five swordfish are either held or dropped, never lost');
});

test('the real Doors-first dispatch keeps the KURT wall locked until solved, then walks the player through', () => {
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(2634, 3323, false);
  const anchor = new core.Location(2634, 3323, 0);
  const door = core.MapObjects.get(2705, anchor, null);
  assert.ok(door, 'the actual cache map contains the KURT door');
  assert.deepEqual([door.getType(), door.getFace()], [0, 0]);
  assert.deepEqual([core.MapObjects.get(2706, new core.Location(2635, 3321, 0), null)?.getFace()], [1],
    'the front door is on the north edge of its tile');
  const crossing = () => core.RegionManager.canMove(2633, 3323, 2634, 3323, 0, 1, 1, null);
  assert.equal(crossing(), false);
  const h = harness();
  const p = makePlayer();
  p.setLocation(2634, 3323);
  const steps = [];
  const queue = { reset: noop, addSteps: to => steps.push([to.getX(), to.getY()]), setBlockMovement: noop };
  p.getMovementQueue = () => queue;
  p.getHitpoints = () => 10;
  const saved = {
    objectInteractionHooks: PluginManager.objectInteractionHooks,
    objectHooksByName: PluginManager.objectHooksByName,
    nextObjectHookOrder: PluginManager.nextObjectHookOrder,
    customEventHooks: PluginManager.customEventHooks,
  };
  const placed = [];
  const closers = [];
  PluginManager.objectInteractionHooks = [];
  PluginManager.objectHooksByName = new Map();
  PluginManager.nextObjectHookOrder = 0;
  PluginManager.customEventHooks = new Map();
  const doorCore = { ...core,
    ObjectManager: { ...core.ObjectManager,
      deregister: (...args) => core.ObjectManager.deregister(...args),
      register: (...args) => { placed.push(args[0]); return core.ObjectManager.register(...args); },
    },
    TaskManager: { cancelTasks: noop, submit: task => closers.push(task) },
    Sounds: { sendSound: noop },
  };
  try {
    const api = PluginManager.createApi('q118-doors-first');
    delete require.cache[require.resolve('../plugins/objects/Doors.plugin')];
    require('../plugins/objects/Doors.plugin').register({ ...api, core: doorCore,
      onRegionLoaded: noop, onServerStartup: noop });
    for (const [name, handlers] of Object.entries(h.events)) {
      for (const handler of handlers) api.onCustomEvent(name, handler);
    }
    for (const handler of h.objectInteraction) api.onObjectInteraction(handler);
    const open = () => {
      const current = core.MapObjects.get(2705, anchor, null);
      const event = objectEvent(p, 2705, 2634, 3323, 0, 'Open', current);
      event.definition = current.getDefinition();
      PluginManager.emitObjectInteraction(event);
      return event;
    };
    assert.equal(open().handled, true);
    assert.equal(p.getInterfaceId(), 369, 'the earlier generic Doors hook opens the actual lock interface');
    assert.equal(placed.length, 0, 'an unsolved click does not replace the door');
    assert.equal(crossing(), false, 'the real map wall stays locked');
    const enter = () => h.buttons.forEach(handler => handler({ player: p, buttonId: 0x0171003b, handled: false }));
    enter();
    assert.equal(p.getAttribute('tribal-totem:kurt-door-unlocked'), undefined);
    assert.equal(crossing(), false, 'a wrong code does not change collision');
    [14807, 14808, 14809, 14810].forEach((id, index) => p.varbits.set(id, [11, 21, 18, 20][index]));
    enter();
    assert.equal(p.getAttribute('tribal-totem:kurt-door-unlocked'), true);
    assert.equal(crossing(), false, 'solving authorizes the next ordinary Open');
    assert.equal(open().handled, true);
    assert.deepEqual(placed.map(object => [object.getId(), object.getLocation().getX(), object.getLocation().getY(), object.getFace()]),
      [[38848, 2634, 3323, 0], [1542, 2633, 3323, 1]], 'the captured inviswall and open leaf');
    assert.deepEqual(steps, [[2633, 3323]], 'the player is walked through');
  } finally {
    // The door's own timer shuts it again.
    for (const task of closers) task.execute();
    for (const object of placed) core.ObjectManager.deregister(object, true);
    core.ObjectManager.register(new core.GameObject(2705, anchor, 0, 0, null), true);
    Object.assign(PluginManager, saved);
  }
});
