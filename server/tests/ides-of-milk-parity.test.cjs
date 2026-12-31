// From server/: node --test tests/ides-of-milk-parity.test.cjs (after yarn build).
const assert = require('node:assert/strict');
const { test, before } = require('node:test');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
before(async () => {
  await require('../dist/game/cache/CachePipeline').CachePipeline.initialize(require('node:path').resolve(__dirname, '..'));
  core.RegionManager.init();
});
const { PluginManager } = require('../dist/plugins/PluginManager');
const runtime = require('../plugins/quests/QuestRuntime');
const core = PluginManager.getCoreApi();
const I = core.ItemIdentifiers, N = core.NpcIdentifiers, O = core.ObjectIdentifiers;
const noop = () => {};

function harness({ npcDrops = false, nativeNpc = false, refuseNpcId = null, pendingHit = null } = {}) {
  const hooks = {}, events = {}, eventCounts = new Map(), tasks = [], transcripts = [], objects = [], npcs = [], prompts = [];
  const groundDrops = [];
  class PrivateArea {
    constructor(boundaries) { this.boundaries = boundaries; this.entities = []; this.destroyed = false; }
    add(actor) { this.entities.push(actor); actor.setArea(this); }
    detach(actor) { this.entities = this.entities.filter(value => value !== actor); actor.setArea(null); }
    enter(actor) { this.add(actor); }
    leave(actor, logout) { this.postLeave(actor, logout); }
    postLeave(actor) { this.entities = this.entities.filter(value => value !== actor); actor.setArea(null); this.destroy(); }
    destroy() { this.destroyed = true; }
    isDestroyed() { return this.destroyed; }
    countsAsMainWorld() { return false; }
    getObjects() { return objects.filter(object => object.getArea() === this); }
    getBoundaries() { return this.boundaries; }
  }
  const api = new Proxy({
    core: { ...core, PrivateArea, ...(pendingHit ? { PendingHit: pendingHit } : {}), TaskManager: {
      submit: task => { task.setRunning(true); tasks.push(task); },
      cancelTasks: key => tasks.filter(task => task.key === key).forEach(task => task.stop()),
    }, ObjectManager: { register: object => objects.push(object) },
      MapObjects: { getType: core.MapObjects.getType.bind(core.MapObjects),
        get: (id, location) => new core.GameObject(id, location, 0, id === O.GATE_319 || id === O.GATE_322 ? 1 : 0, null) } },
    persistAttribute: noop,
    sendMultiChatboxPrompt: (...args) => prompts.push(args),
    onCustomEvent: (name, handler) => (events[name] ??= []).push(handler),
    emitCustomEvent: (name, event) => {
      eventCounts.set(name, (eventCounts.get(name) ?? 0) + 1);
      (events[name] ?? []).forEach(handler => handler(event));
    },
    registerNpcCombatMethodProvider: (ids, method) => { api.combat = method; },
    spawnNpc: definition => {
      if (definition.id === refuseNpcId) return null;
      if (nativeNpc) {
        const npc = new core.NPC(definition.id, new core.Location(definition.x, definition.y, definition.z));
        npc.getPrivateArea = () => npc.getArea();
        npcs.push(npc);
        return npc;
      }
      let area, at = new core.Location(definition.x, definition.y, definition.z);
      const npc = { ...definition, attributes: new Map(), getId: () => definition.id, getArea: () => area, setArea: value => { area = value; },
        getAttribute: key => npc.attributes.get(key), setAttribute: (key, value) => npc.attributes.set(key, value),
        getSize: () => 3, isPlayer: () => false,
        getMovementQueue: () => ({ reset() { return this; }, setBlockMovement: noop }),
        getHitpoints: () => 58, getLocation: () => at, moveTo: value => { at = value; }, exactMove: value => { at = value; },
        setFlag: noop, removeFlag: noop, setMobileInteraction: noop, setNeedsPlacement: noop,
        getCombat: () => ({ reset: noop, getTarget: () => area?.player }), getDefinition: () => ({ getRespawn: () => 36 }),
        setCombatXpMultiplier: value => { npc.xpMultiplier = value; }, setStatDrainImmune: value => { npc.statDrainImmune = value; }, setPositionToFace: noop, performAnimation: noop, performGraphic: noop, forceChat: noop };
      npcs.push(npc); return npc;
    },
    getItemOnGroundManager: () => ({ registerLocation: (player, item) => groundDrops.push({ player, item }) }),
    removeNpc: npc => { npc.removed = true; },
  }, { get: (target, key) => target[key] ?? ((handler) => (hooks[key] ??= []).push(handler)) });
  if (npcDrops) {
    require('../plugins/skills/Prayer.plugin').register(api);
    require('../plugins/items/bonecrusher/Crushing.Bonecrusher')(api);
    require('../plugins/npcs/NpcDrops.plugin').register(api);
  }
  const original = runtime.startTranscript;
  runtime.startTranscript = (...args) => { transcripts.push(args); return true; };
  try { require('../plugins/quests/quests/IdesOfMilk.Quest')(api); }
  finally { runtime.startTranscript = original; }
  return { api, hooks, tasks, transcripts, objects, npcs, prompts, groundDrops, eventCounts, quest: runtime.getRegisteredQuests().at(-1),
    emit: (name, event) => (events[name] ?? []).forEach(handler => handler(event)),
    line(player, npcId, text) { const event = { player, npcId, text }; this.emit('npc-dialogue:line', event); event.before?.(); },
    action(player, npcId, stepId) { const event = { player, npcId, stepId }; this.emit('npc-dialogue:action', event); return event; },
    item(player, itemId, option, item, slot) { const event = { player, itemId, option, item, slot }; hooks.onItemAction[0](event); return event; },
    itemOnNpc(player, target, itemId) { const event = { player, target, itemId }; hooks.onItemOnNpc[0](event); return event; },
    tick(count) { while (count-- > 0) [...tasks].forEach(task => task.tick()); },
  };
}

function player() {
  const attributes = new Map(), items = new Map(), varbits = new Map(), strings = new Map(), animations = [], damage = [], messages = [], graphics = [], objectsSent = [], objectsRemoved = [];
  let area = null, location = new core.Location(3254, 3274, 0);
  const packet = new Proxy({ sendVarbit: (id, value) => { varbits.set(id, value); return packet; },
    sendString: (text, id) => { strings.set(id, text); return packet; },
    sendObject: object => { objectsSent.push(object); return packet; },
    sendObjectRemoval: object => { objectsRemoved.push(object); return packet; },
    sendGraphic: (graphic, at) => { graphics.push([at.getX(), at.getY()]); return packet; } }, { get: (target, key) => target[key] ?? (() => packet) });
  const inventory = { getAmount: id => items.get(id) ?? 0, contains: id => (items.get(id) ?? 0) > 0, getFreeSlots: () => p.full ? 0 : 28,
    isFull: () => Boolean(p.full), adds: (id, amount) => items.set(id, (items.get(id) ?? 0) + amount),
    deleteNumber: (id, amount) => { assert.ok((items.get(id) ?? 0) >= amount); items.set(id, items.get(id) - amount); },
    get: () => p.lamp, deleteAtSlot: () => { p.lamp = null; } };
  const p = { attributes, items, varbits, strings, animations, damage, messages,
    graphics, objectsSent, objectsRemoved, getAttribute: key => attributes.get(key), setAttribute: (key, value) => attributes.set(key, value),
    getInventory: () => inventory, getPacketSender: () => packet,
    getDialogueManager: () => ({ startDialogues: noop, reset: noop }),
    getMovementQueue: () => ({ reset() { return this; }, setBlockMovement() { return this; } }), setUntargetable: noop,
    getLocation: () => location, moveTo: value => { location = value; },
    getArea: () => area, setArea: value => { area = value; },
    getHitpoints: () => p.hp ?? 10, getCombat: () => ({ reset: noop, getHitQueue: () => ({ addPendingDamage: hits => damage.push(...hits) }) }),
    performAnimation: animation => animations.push(animation.getId()), sendMessage: text => messages.push(text),
    getSkillManager: () => ({ getMaxLevel: () => p.maxHp ?? 10, getCombatLevel: () => 99, getExperience: () => p.xp ?? 0,
      addExperience: (skill, amount) => { p.xp = (p.xp ?? 0) + amount; },
      addExperiences: (skill, amount) => { p.prayerXp = (p.prayerXp ?? 0) + amount; } }),
  };
  return p;
}

test('the low-combat recommendation is a start-menu warning, not a transcript box', () => {
  const h = harness();
  const low = player();
  low.getSkillManager = () => ({ getCombatLevel: () => 3 });
  const lowMenu = { player: low, prompt: 'Start The Ides of Milk quest?', warning: null };
  h.emit('npc-dialogue:menu', lowMenu);
  assert.equal(lowMenu.warning, 'Before starting this quest, be aware that your combat level is lower than the recommended level of 15.');
  assert.equal(h.action(low, N.CASSIUS_2, 'kbEA-p').handled, true);

  const high = player();
  const highMenu = { player: high, prompt: 'Start The Ides of Milk quest?', warning: null };
  h.emit('npc-dialogue:menu', highMenu);
  assert.equal(highMenu.warning, null);
});

test('4153 quest states and Groats information follow the actual dialogue milestones', () => {
  const h = harness(), p = player();
  h.emit('npc-dialogue:hook', { player: p, npcId: N.CASSIUS_2, hook: 'quest:the-ides-of-milk:start' });
  assert.equal(p.varbits.get(20106), 1);
  h.line(p, N.CASSIUS_2, 'Of milk.'); assert.equal(h.quest.getStage(p), 2);
  h.line(p, N.CASSIUS_2, 'Not to mention, my associate Brutus is already embedded in the Groats operation to work a different angle. That will prove most lucrative.');
  assert.equal(h.quest.getStage(p), 3);
  h.emit('npc-dialogue:condition', { player: p, stepId: 'UGwoXz' });
  assert.equal(p.varbits.get(20107), 1);
  assert.equal(h.quest.getStage(p), 3);
  h.line(p, N.SETH_GROATS, 'Anyway, feel free to grab me book on the topic from the shelf over there.');
  assert.equal(p.varbits.get(20108), 1); assert.equal(h.quest.getStage(p), 4);
  h.action(p, N.SETH_GROATS, 'y7Vpgm'); assert.equal(h.quest.getStage(p), 4);
  h.action(p, N.CASSIUS_2, 'CPf4Gm'); assert.equal(h.quest.getStage(p), 5);
  h.action(p, N.CASSIUS_2, 'Z5eNNH'); assert.equal(h.quest.getStage(p), 6);
  assert.equal(p.items.get(I.THE_GROATS_PRINCIPLES), 0);
  assert.equal(p.items.get(I.MILK_SAMPLE), 1);
});

test('first sample starts the reaction immediately and coughs three ticks later without killing', () => {
  for (const hp of [1, 10]) {
    const h = harness(), p = player(); p.hp = hp; p.items.set(I.MILK_SAMPLE, 1); h.quest.setStage(p, 6);
    h.item(p, I.MILK_SAMPLE, 'Drink');
    assert.equal(h.quest.getStage(p), 8); assert.deepEqual(p.animations, [829]); assert.equal(p.damage.length, 0);
    h.tick(2); assert.equal(p.damage.length, 0);
    h.tick(1); assert.deepEqual(p.animations, [829, 11267]);
    assert.equal(p.damage.length, hp === 1 ? 0 : 1);
    h.action(p, N.CASSIUS_2, '9FVdU5');
    assert.equal(p.damage.length, hp === 1 ? 0 : 1, 'restarting the conversation never repeats the poison hit');
    assert.equal(h.hooks.onNpcDialogueVariant[0]({ player: p, npcId: N.CASSIUS_2 }), 'returning-to-cassius-after-sampling-the-milk-resume');
    h.tick(2); assert.equal(h.transcripts.length, 2);
    h.action(p, N.CASSIUS_2, 'gAirRb'); assert.equal(h.quest.getStage(p), 10);
  }
});

test('Duke referral, second drink, bull agreement and Gillie report keep their captured states', () => {
  const h = harness(), p = player(); h.quest.setStage(p, 10);
  h.line(p, N.DUKE_HORACIO, "Why not speak to Gillie Groats? She seems to handle the milk side of the business now. Maybe she'll get you set up under their permit.");
  assert.equal(h.quest.getStage(p), 12);
  h.line(p, N.GILLIE_GROATS, "It definitely won't hurt your chances."); assert.equal(h.quest.getStage(p), 14);
  p.items.set(I.MILK_SAMPLE_3, 1); p.moveTo(new core.Location(3254, 3274, 1));
  h.item(p, I.MILK_SAMPLE_3, 'Drink'); assert.equal(h.quest.getStage(p), 14);
  p.moveTo(new core.Location(3254, 3274, 0)); h.item(p, I.MILK_SAMPLE_3, 'Drink');
  assert.equal(h.quest.getStage(p), 16); assert.equal(p.damage.length, 0);
  h.line(p, N.GILLIE_GROATS, "Perhaps you'd be interested in dealing with him? I'd owe you a fairly large favour.");
  assert.equal(h.quest.getStage(p), 18);
  h.quest.setStage(p, 20); h.action(p, N.CASSIUS_2, 'O4owU9'); assert.equal(h.quest.getStage(p), 20);
  h.line(p, N.GILLIE_GROATS, "Why don't you go and talk to him about it! He may appreciate knowing the Brutus was bad for business.");
  assert.equal(h.quest.getStage(p), 21);
  h.action(p, N.CASSIUS_2, 'O4owU9'); assert.equal(h.quest.getStage(p), 22);
  assert.equal(p.attributes.get('quest.points'), 1);
});

test('bull release is private, uses the captured bull and cleans up pending or active fights', () => {
  const h = harness(), p = player(), other = player(); h.quest.setStage(p, 18);
  h.action(p, N.BULL, 'kaznTu'); assert.equal(p.varbits.get(20160), 1);
  h.tick(2); const arena = p.getArea();
  assert.ok(arena); assert.equal(h.npcs[0].id, N.BRUTUS);
  assert.equal(h.eventCounts.get('ides-of-milk:brutus-spawn') ?? 0, 0, 'quest kills are not combat achievement encounters');
  assert.equal(h.npcs[0].getArea(), arena); assert.equal(h.npcs[0].xpMultiplier, undefined, 'its +100% comes from npc-combat-xp-bonuses.json'); assert.equal(other.getArea(), null);
  assert.deepEqual(h.objects.map(object => object.getId()), [60762, 60761, 60764, 60765]);
  assert.ok(h.objects.every(object => object.getArea() === arena));
  const npc = h.npcs[0], method = new h.api.combat();
  npc.moveTo(new core.Location(3260, 3290, 0));
  p.moveTo(new core.Location(3260, 3289, 0));
  arena.meleeRemaining = 0; arena.nextSpecial = 'charge';
  method.start(npc, p);
  assert.equal(arena.special, 'charge');
  assert.equal(h.eventCounts.get('ides-of-milk:brutus-hit') ?? 0, 0, 'a special attack start does not count as a hit');
  p.moveTo(new core.Location(3258, 3289, 0));
  h.tick(4);
  assert.equal(p.damage.length, 0, 'the charge footprint misses this player');
  assert.equal(h.eventCounts.get('ides-of-milk:brutus-hit') ?? 0, 0, 'a dodged special does not fail the achievement');
  h.hooks.onPlayerLogout[0]({ player: p }); assert.equal(p.getArea(), null); assert.equal(h.npcs[0].removed, true);
  const pending = player(); h.quest.setStage(pending, 18); h.action(pending, N.BULL, 'mKQNRL');
  h.hooks.onPlayerLogout[0]({ player: pending }); h.tick(4); assert.equal(h.npcs.length, 1);
  assert.deepEqual(pending.objectsRemoved, [], 'cancelled entry never hides world gates');
  assert.deepEqual(pending.objectsSent, [], 'cancelled entry has no gate view to restore');
});

test('Brutus marks an accurate melee hit even when it deals zero damage', () => {
  const { h, p, npc, method, arena } = fight();
  npc.moveTo(new core.Location(3261, 3287, 0));
  p.moveTo(new core.Location(3263, 3288, 0));
  method.start(npc, p);
  assert.equal(arena.special, null, 'the bull is using an ordinary melee attack');
  assert.equal(h.eventCounts.get('ides-of-milk:brutus-hit') ?? 0, 0, 'the attack animation alone does not count');
  method.handleAfterHitEffects({ getAttacker: () => npc, getTarget: () => p, isAccurate: () => false });
  assert.equal(h.eventCounts.get('ides-of-milk:brutus-hit') ?? 0, 0, 'an inaccurate melee roll does not count');
  method.handleAfterHitEffects({ getAttacker: () => npc, getTarget: () => p, isAccurate: () => true });
  assert.equal(h.eventCounts.get('ides-of-milk:brutus-hit'), 1, 'an accurate hit counts even if prayer or a damage cap reduces it to zero');
});

test('Brutus marks a special only when its impact footprint hits the player', () => {
  const { h, p, npc, method, arena } = fight();
  npc.moveTo(new core.Location(3260, 3290, 0));
  p.moveTo(new core.Location(3260, 3289, 0));
  arena.meleeRemaining = 0; arena.nextSpecial = 'charge';
  method.start(npc, p);
  assert.equal(arena.special, 'charge');
  assert.equal(h.eventCounts.get('ides-of-milk:brutus-hit') ?? 0, 0, 'charge windup is not yet a hit');
  h.tick(4);
  assert.equal(p.damage.length, 1, 'the player is in the charge footprint');
  assert.equal(h.eventCounts.get('ides-of-milk:brutus-hit'), 1);
});

test('leaving a post-quest fight restores the cow-field gates so Brutus can be released again', () => {
  const h = harness(), p = player(); h.quest.setStage(p, 22);
  h.action(p, N.BULL, 'mKQNRL'); h.tick(4);
  assert.equal(h.eventCounts.get('ides-of-milk:brutus-spawn'), 1, 'post-quest release starts an achievement encounter');
  h.hooks.onObjectInteraction[0]({ player: p, objectId: O.GATE_323, clickType: 2 });
  assert.equal(p.getArea(), null, 'the exit gate ends the private field');
  assert.deepEqual(p.objectsSent.slice(-4).map(object => [object.getId(), object.getLocation().getX(), object.getLocation().getY(), object.getFace()])
    .sort((a, b) => a[0] - b[0]),
  [[O.GATE_18, 3253, 3266, 0], [O.GATE_20, 3253, 3267, 0], [O.GATE_319, 3263, 3294, 1], [O.GATE_322, 3262, 3294, 1]],
  'each actionless private leaf is replaced by the map gate it hid, so "Release" is back');
});

test('Demonic Brutus is a post-quest, Desert Treasure II-gated potato upgrade in the private encounter', () => {
  const h = harness(), p = player(); h.quest.setStage(p, 22); p.items.set(I.ABYSSAL_POTATO, 1);
  h.action(p, N.BULL, 'mKQNRL'); h.tick(4);
  const arena = p.getArea(), regular = h.npcs[0];
  assert.equal(regular.getId(), N.BRUTUS);
  const refused = h.itemOnNpc(p, regular, I.ABYSSAL_POTATO);
  assert.equal(refused.handled, true);
  assert.equal(h.prompts.length, 0);
  assert.equal(p.items.get(I.ABYSSAL_POTATO), 1, 'the Desert Treasure II gate must not consume the potato');

  h.api.onCustomEvent('quest:is-complete', request => {
    if (request.key === 'desert_treasure_ii') request.complete = true;
  });
  const accepted = h.itemOnNpc(p, regular, I.ABYSSAL_POTATO);
  assert.equal(accepted.handled, true);
  assert.equal(p.items.get(I.ABYSSAL_POTATO), 1, 'consume only after the player confirms');
  assert.match(h.prompts[0][1], /Demonic Brutus/);
  h.prompts[0][3]();
  const demonic = h.npcs.at(-1);
  assert.equal(p.items.get(I.ABYSSAL_POTATO), 0);
  assert.equal(regular.removed, true);
  assert.equal(demonic.getId(), N.DEMONIC_BRUTUS);
  assert.equal(demonic.getArea(), arena);
  assert.equal(demonic.getAttribute('combat:enchanted-bolt-immune'), true, 'the upgrade flags enchanted-bolt immunity (Mobile.setAttribute on a real NPC)');

  h.hooks.onNpcDeath[0]({ killer: p, npc: demonic, npcId: N.DEMONIC_BRUTUS });
  assert.equal(h.eventCounts.get('combat-achievements:kill') ?? 0, 0, 'the hard variant does not report a standard Brutus kill');
  h.tick(35);
  assert.equal(h.npcs.length, 2, 'the hard variant uses the encounter respawn timer');
  h.tick(1);
  assert.equal(h.npcs.at(-1).getId(), N.BRUTUS, 'the standard encounter returns for the next attempt');
});

test('a refused Demonic Brutus spawn keeps the regular fight and does not consume the potato', () => {
  const h = harness({ refuseNpcId: N.DEMONIC_BRUTUS }), p = player(); h.quest.setStage(p, 22); p.items.set(I.ABYSSAL_POTATO, 1);
  h.api.onCustomEvent('quest:is-complete', request => {
    if (request.key === 'desert_treasure_ii') request.complete = true;
  });
  h.action(p, N.BULL, 'mKQNRL'); h.tick(4);
  const regular = h.npcs[0];
  h.itemOnNpc(p, regular, I.ABYSSAL_POTATO);
  h.prompts[0][3]();
  assert.equal(regular.removed, undefined);
  assert.equal(p.items.get(I.ABYSSAL_POTATO), 1);
  assert.match(p.messages.at(-1), /potato was not used/);
});

test('private gates hide moved world leaves and restore the current world state on exit or logout', () => {
  for (const initiallyOpen of [false, true]) for (const openOnExit of [false, true]) for (const logout of [false, true]) {
    const h = harness(), p = player(); h.quest.setStage(p, 22);
    let open = initiallyOpen;
    const opened = [new core.GameObject(O.GATE_19, new core.Location(3252, 3266, 0), 0, 3, null),
      new core.GameObject(O.GATE_25, new core.Location(3251, 3266, 0), 0, 3, null)];
    h.api.onCustomEvent('door:state', event => {
      if (open) event.objects = [...event.objects.filter(object => ![O.GATE_18, O.GATE_20].includes(object.getId())), ...opened];
    });
    h.action(p, N.BULL, 'mKQNRL'); h.tick(4);
    const view = objects => objects.map(object => [object.getId(), object.getLocation().getX(), object.getLocation().getY(), object.getFace()]);
    assert.deepEqual(view(p.objectsRemoved).slice(2), initiallyOpen
      ? [[O.GATE_19, 3252, 3266, 3], [O.GATE_25, 3251, 3266, 3]]
      : [[O.GATE_20, 3253, 3267, 0], [O.GATE_18, 3253, 3266, 0]], 'entry hides the leaves at their current world tiles');
    open = openOnExit; p.objectsRemoved.length = 0;
    if (logout) h.hooks.onPlayerLogout[0]({ player: p });
    else h.hooks.onObjectInteraction[0]({ player: p, objectId: O.GATE_323, clickType: 2 });
    assert.equal(p.getArea(), null);
    assert.deepEqual(p.objectsSent.slice(0, 4).map(object => object.getId()), [O.GATE_319, O.GATE_322, O.GATE_20, O.GATE_18],
      'first replace the private identities with their map identities');
    assert.deepEqual(p.objectsRemoved.map(object => object.getId()), [O.GATE_319, O.GATE_322, O.GATE_20, O.GATE_18],
      'then clear the closed map slots before applying the world view');
    assert.deepEqual(p.objectsSent.slice(4).map(object => object.getId()), openOnExit
      ? [O.GATE_319, O.GATE_322, O.GATE_19, O.GATE_25]
      : [O.GATE_319, O.GATE_322, O.GATE_20, O.GATE_18], 'exit reads the live world, including changes during the fight');
    assert.ok(opened.every(object => object.getPrivateArea() === null), 'the world leaves remain shared');
    p.objectsRemoved.length = 0;
    h.action(p, N.BULL, 'mKQNRL'); h.tick(4);
    assert.deepEqual(p.objectsRemoved.map(object => object.getId()), openOnExit
      ? [O.GATE_319, O.GATE_322, O.GATE_19, O.GATE_25]
      : [O.GATE_319, O.GATE_322, O.GATE_20, O.GATE_18], 're-entry hides the current view again');
  }
});

test('killing Brutus during the quest restores the gates before the field tears down', () => {
  const h = harness(), p = player(); h.quest.setStage(p, 18); h.action(p, N.BULL, 'mKQNRL'); h.tick(2);
  h.hooks.onNpcDeath[0]({ killer: p, npc: h.npcs[0], npcId: N.BRUTUS });
  assert.equal(h.quest.getStage(p), 20);
  assert.deepEqual(p.objectsSent.slice(-4).map(object => object.getId()).sort((a, b) => a - b), [O.GATE_18, O.GATE_20, O.GATE_319, O.GATE_322]);
});

test('quest Bull claims its kill before drop consumers while postquest Brutus keeps his drops', () => {
  const h = harness({ npcDrops: true }), p = player(); h.quest.setStage(p, 18); h.action(p, N.BULL, 'mKQNRL'); h.tick(2);
  p.items.set(I.BONECRUSHER, 1); p.setAttribute('bonecrusher:charges', 1);
  const npc = h.npcs[0];
  for (const death of h.hooks.onNpcDeath) death({ killer: p, npc, npcId: N.BRUTUS });
  assert.equal(h.quest.getStage(p), 20, 'the quest death handler still advances the quest');
  assert.deepEqual(h.groundDrops, [], 'NpcDrops exits before rolling or placing Brutus loot');
  assert.equal(p.getAttribute('bonecrusher:charges'), 1, 'no roll event reaches the bonecrusher');
  assert.equal(h.eventCounts.get('npc-drops:roll') ?? 0, 0);
  assert.equal(h.eventCounts.get('npc-drops:generated') ?? 0, 0);
  assert.equal(p.prayerXp ?? 0, 0, 'quest Bull bones award no Prayer XP');

  const completed = player(); h.quest.setStage(completed, 22); h.action(completed, N.BULL, 'mKQNRL'); h.tick(2);
  completed.items.set(I.BONECRUSHER, 1); completed.setAttribute('bonecrusher:charges', 1);
  const postquestNpc = h.npcs.at(-1);
  for (const death of h.hooks.onNpcDeath) death({ killer: completed, npc: postquestNpc, npcId: N.BRUTUS });
  const droppedIds = h.groundDrops.map(({ item }) => item.getId());
  assert.ok(droppedIds.includes(I.RAW_T_BONE_STEAK), 'completed-quest Brutus keeps his guaranteed steak');
  assert.equal(completed.getAttribute('bonecrusher:charges'), 0, 'postquest Bull bones reach the crusher');
  assert.equal(completed.prayerXp, 20);
  assert.equal(h.eventCounts.get('npc-drops:roll'), 1);
  assert.equal(h.eventCounts.get('npc-drops:generated'), 1);
});

test('the bull tag has one game message and one continued message box', () => {
  const h = harness(), p = player(); h.quest.setStage(p, 18); h.action(p, N.BULL, 'mKQNRL'); h.tick(2);
  h.hooks.onNpcDeath[0]({ killer: p, npc: h.npcs[0], npcId: N.BRUTUS });
  assert.equal(h.quest.getStage(p), 20); assert.equal(p.messages.length, 1);
  assert.deepEqual(h.action(p, N.BULL, 'HSM347').box, { statement: true });
  assert.equal(h.action(p, N.BULL, 'fc4Kit').handled, true);
});

test('lamp uses the captured chat menus, confirmation and wish statement (105374)', () => {
  const h = harness(), p = player(); h.quest.setStage(p, 22); p.lamp = {};
  h.item(p, I.MAGIC_LAMP, 'Rub', p.lamp, 0);
  const first = h.prompts.at(-1);
  assert.equal(first[1], 'Choose the skill you wish to gain XP in.');
  assert.deepEqual(first.slice(2).filter((_, i) => i % 2 === 0), ['Attack.', 'Strength.', 'Defence.', 'Ranged.', 'More options...']);
  first[11]();
  const second = h.prompts.at(-1);
  assert.deepEqual(second.slice(2).filter((_, i) => i % 2 === 0), ['Magic.', 'Hitpoints.', 'Prayer', 'Previous options...']);
  second[7]();
  const confirm = h.prompts.at(-1);
  assert.equal(confirm[1], 'Use the lamp to receive 1,000 Prayer experience?');
  confirm[5](); assert.equal(p.xp, undefined, 'No keeps the lamp');
  h.item(p, I.MAGIC_LAMP, 'Rub', p.lamp, 0); h.prompts.at(-1)[3]();
  h.prompts.at(-1)[3]();
  assert.equal(p.xp, 1000); assert.equal(p.varbits.get(20110), 1); assert.equal(p.lamp, null);
  h.prompts.at(-1)[3](); assert.equal(p.xp, 1000, 'a stale confirmation cannot award twice');
});

test('postquest release, entry, ring and leave lines follow 105374', () => {
  const h = harness(), p = player(); h.quest.setStage(p, 22);
  h.hooks.onObjectInteraction?.forEach(handler => handler({ player: p, objectId: O.GATE_319, option: 'Release' }));
  const release = h.prompts.at(-1);
  assert.equal(release[1], 'Release Brutus?');
  assert.deepEqual(release.slice(2).filter((_, i) => i % 2 === 0), ['Yes.', "Yes, and don't ask again.", 'No.']);
  release[3](); h.tick(2);
  assert.equal(h.npcs.length, 1);
  const arena = p.getArea();
  assert.equal(arena.getMusicTrack(p), 859, 'Boss Moosic while Brutus is in the field');
  h.hooks.onNpcDeath[0]({ killer: p, npc: h.npcs[0] });
  assert.equal(arena.getMusicTrack(p), 859, 'Boss Moosic stays between bulls (105374 ticks 1610-1632)');
  const ring = { player: p, approaching: false };
  h.emit('ides-of-milk:cowbell-ring', ring); assert.equal(ring.approaching, true);
  h.hooks.onObjectInteraction?.forEach(handler => handler({ player: p, objectId: O.GATE_323, clickType: 1 }));
  const leave = h.prompts.at(-1);
  assert.equal(leave[1], 'Are you sure you want to leave?');
  assert.ok(p.getArea(), 'still in the field until Yes');
  leave[3](); assert.equal(p.getArea(), null);
});

test('simultaneous bulls choose their own next attack and cooldown before its animation starts', () => {
  const h = harness(), a = player(), b = player();
  for (const p of [a, b]) { h.quest.setStage(p, 18); h.action(p, N.BULL, 'mKQNRL'); }
  h.tick(2);
  const [first, second] = h.npcs;
  a.moveTo(new core.Location(3261, 3286, 0)); b.moveTo(new core.Location(3261, 3286, 0));
  first.getCombat = () => ({ getTarget: () => a }); second.getCombat = () => ({ getTarget: () => b });
  first.getArea().meleeRemaining = 0;
  const method = new h.api.combat();
  assert.equal(method.attackSpeed(first), 8, 'the special after three melee attacks has eight-tick recovery');
  assert.equal(method.attackSpeed(second), 5, 'other player starts with a normal five-tick attack');
  method.start(first, a);
  assert.equal(first.getArea().special, 'charge');
  assert.equal(method.attackSpeed(second), 5, 'the first bull cannot change the second cooldown');
  method.start(second, b);
  assert.equal(second.getArea().special, null);
  assert.equal(method.hits(first, a).length, 0, 'specials use delayed tile damage instead of an instant melee hit');
});

test('legacy saves migrate once and restore all client sibling fields', () => {
  const h = harness(), p = player(); p.attributes.set('quest.the_ides_of_milk.stage', 7);
  p.attributes.set('quest.the_ides_of_milk.gillie', 1); p.attributes.set('quest.the_ides_of_milk.seth', 1);
  h.hooks.onPlayerLogin[0]({ player: p }); assert.equal(h.quest.getStage(p), 12);
  assert.equal(p.varbits.get(20107), 1); assert.equal(p.varbits.get(20108), 1);
  h.hooks.onPlayerLogin[0]({ player: p }); assert.equal(h.quest.getStage(p), 12);
});

test('the Groats book opens the captured four-page book without advancing quest state', () => {
  const h = harness(), p = player(); p.items.set(I.THE_GROATS_PRINCIPLES, 1); h.quest.setStage(p, 4);
  h.item(p, I.THE_GROATS_PRINCIPLES, 'Read');
  assert.equal(p.strings.get((392 << 16) | 6), 'The Groats Principles');
  assert.equal(p.strings.get((392 << 16) | 44), 'The Groats Principles.');
  assert.equal(p.strings.get((392 << 16) | 9), '1');
  assert.equal(h.quest.getStage(p), 4);
  const spreads = require('../plugins/quests/data/ides-of-milk-book.json');
  assert.equal(spreads.length, 2); assert.equal(spreads[1][48], 'Always squirrel money away');
});

function fight(stage = 18, options) {
  const h = harness(options), p = player(); h.quest.setStage(p, stage);
  h.action(p, N.BULL, 'mKQNRL'); h.tick(4);
  return { h, p, npc: h.npcs[0], arena: p.getArea(), method: new h.api.combat() };
}

test('each stomp retargets its captured footprint, then freezes it during the windup', () => {
  const { h, p, npc, arena, method } = fight();
  npc.moveTo(new core.Location(3260, 3286, 0));
  p.moveTo(new core.Location(3260, 3289, 0));
  arena.meleeRemaining = 0; arena.nextSpecial = 'stomp';
  method.start(npc, p); h.tick(4);
  assert.deepEqual(p.graphics.slice().sort(), [[3259, 3287], [3259, 3288], [3259, 3289], [3260, 3289], [3261, 3289]].sort());
  assert.ok(p.damage[0].getDamage() >= 3 && p.damage[0].getDamage() <= 4, 'low-level quest damage scales to base Hitpoints');
  p.damage.length = 0; p.graphics.length = 0;
  arena.stompsRemaining = 1;
  // rsprox 4153 ticks 602/606: the third snort turns east after the bull and player move.
  npc.moveTo(new core.Location(3261, 3286, 0));
  p.moveTo(new core.Location(3263, 3289, 0));
  method.start(npc, p); h.tick(4);
  assert.deepEqual(p.graphics.slice().sort(), [[3262, 3289], [3263, 3289], [3264, 3287], [3264, 3288], [3264, 3289]].sort());
  assert.equal(p.damage.length, 1, 'the next snort hits its new footprint');
  p.damage.length = 0;
  npc.moveTo(new core.Location(3260, 3286, 0));
  arena.stompsRemaining = 0; arena.meleeRemaining = 0; arena.nextSpecial = 'stomp';
  p.moveTo(new core.Location(3261, 3289, 0));
  method.start(npc, p); p.moveTo(new core.Location(3261, 3290, 0)); h.tick(4);
  assert.deepEqual(p.graphics.slice(-3).sort(), [[3260, 3289], [3261, 3289], [3262, 3289]].sort());
  assert.equal(p.damage.length, 0, 'one tile backwards dodges a cardinal stomp');
});

test('charge dashes four tiles on its facing axis and allows a two-tile sidestep', () => {
  for (const [at, target, dodge, end] of [
    [[3260, 3290], [3260, 3289], [3258, 3289], [3260, 3286]],
    [[3260, 3290], [3260, 3289], [3261, 3291], [3260, 3286]],
    [[3260, 3286], [3259, 3287], [3259, 3289], [3256, 3286]],
  ]) {
    const { h, p, npc, arena, method } = fight();
    npc.moveTo(new core.Location(...at, 0)); p.moveTo(new core.Location(...target, 0));
    arena.meleeRemaining = 0; arena.nextSpecial = 'charge';
    method.start(npc, p); p.moveTo(new core.Location(...dodge, 0)); h.tick(4);
    assert.deepEqual([npc.getLocation().getX(), npc.getLocation().getY()], end);
    assert.equal(p.damage.length, 0);
  }
});

test('the private cow field reaches the south fence between the two food troughs', () => {
  const { arena } = fight(22);
  const safeSpot = new core.Location(3259, 3255, 0);
  const outside = safeSpot.transform(0, -1);

  assert.equal(core.RegionManager.canMove(3259, 3257, 3259, 3255, 0, 1, 1, arena), true);
  assert.equal(core.RegionManager.canMove(3259, 3255, 3259, 3254, 0, 1, 1, arena), false);
  assert.ok(arena.getBoundaries().some(boundary => boundary.inside(safeSpot)));
  assert.ok(arena.getBoundaries().every(boundary => !boundary.inside(outside)));
});

test('Brutus rejects charges whose swept 3x3 body would hit the real arena fences', () => {
  for (const [label, at, target] of [
    ['east fence', [3261, 3287], [3264, 3288]],
    ['north pen fence', [3262, 3291], [3263, 3294]],
    ['diagonal west fence', [3244, 3285], [3243, 3286]],
    ['southern fence', [3254, 3258], [3255, 3257]],
  ]) {
    const { h, p, npc, arena, method } = fight();
    npc.moveTo(new core.Location(...at, 0)); p.moveTo(new core.Location(...target, 0));
    arena.meleeRemaining = 0; arena.nextSpecial = 'charge';
    const speech = []; npc.forceChat = text => speech.push(text);
    assert.equal(method.nextAttack(npc, p), 'stomp', `${label}: no wall-crossing charge is selected`);
    method.start(npc, p); h.tick(4);
    assert.deepEqual(speech, ['*snorts*']);
    assert.deepEqual([npc.getLocation().getX(), npc.getLocation().getY()], at, `${label}: no truncated dash`);
  }
});

test('a charge can pass through the field plant while distant blocked charges restore melee reach', () => {
  const { h, p, npc, arena, method } = fight();
  npc.moveTo(new core.Location(3257, 3286, 0)); p.moveTo(new core.Location(3258, 3289, 0));
  assert.ok(core.MapObjects.get(1393, new core.Location(3257, 3289, 0), null), 'native plant lies in the sweep');
  assert.equal(core.RegionManager.canMove(3257, 3286, 3257, 3290, 0, 3, 3, arena), false, 'ordinary walking collides with the plant');
  arena.meleeRemaining = 0; arena.nextSpecial = 'charge';
  assert.equal(method.nextAttack(npc, p), 'charge');
  method.start(npc, p); h.tick(4);
  assert.deepEqual([npc.getLocation().getX(), npc.getLocation().getY()], [3257, 3290], 'interior scenery does not shorten the dash');
  const blocked = fight();
  blocked.npc.moveTo(new core.Location(3261, 3287, 0)); blocked.p.moveTo(new core.Location(3265, 3288, 0));
  assert.equal(blocked.method.nextAttack(blocked.npc, blocked.p), null);
  assert.equal(blocked.method.attackDistance(blocked.npc), 1, 'the normal combat cycle must pursue instead of attacking from sixteen tiles');
});

test('after 15 ticks out of range Brutus charges through obstacles toward a safespotted player, landing clean (Wiki: Brutus/Strategies)', () => {
  const { h, p, npc, arena, method } = fight();
  // The player stands east of the pen's east fence, where the 3x3 bull can never walk (probed on the cache
  // collision map: canMove east from (3265, 3287) is false); pursuit cannot reach him there.
  npc.moveTo(new core.Location(3261, 3287, 0)); p.moveTo(new core.Location(3267, 3288, 0));
  assert.equal(core.RegionManager.canMove(3265, 3287, 3266, 3287, 0, 3, 3, arena), false, 'the east fence bars the bull');
  arena.meleeRemaining = 0; arena.nextSpecial = 'charge';
  assert.equal(method.nextAttack(npc, p), null, 'first sighting: the blocked charge is still refused');
  arena.outOfRangeSince = core.World.getProcessCycle() - 15;
  assert.equal(method.nextAttack(npc, p), 'charge', '15 ticks out of range: the charge goes through the obstacle');
  method.start(npc, p); h.tick(4);
  const at = [npc.getLocation().getX(), npc.getLocation().getY()];
  assert.equal(at[1], 3287, 'the dash stays on its eastward line');
  assert.ok(at[0] > 3261 && at[0] < 3265, `the dash lands short of the fence, at ${at[0]}: never straddling it`);
  for (const [dx, dy, label] of [[-1, 0, 'west'], [0, 1, 'north'], [0, -1, 'south']]) {
    assert.equal(core.RegionManager.canMove(at[0], at[1], at[0] + dx, at[1] + dy, 0, 3, 3, arena), true, `he is not wedged: he can still move ${label} from the landing`);
  }
});

test('a valid sidestep cannot pull Brutus out of his charge windup', () => {
  const { MovementQueue } = require('../dist/game/model/movement/MovementQueue');
  const { CombatRange } = require('../dist/game/content/combat/CombatRange');
  const { PathFinder } = require('../dist/game/model/movement/path/PathFinder');
  const { h, p, npc, arena, method } = fight();
  Object.assign(npc, {
    isNpc: () => true, getPrivateArea: () => arena, getAsNpc: () => npc,
    getMovementSteps: () => 1, getTimers: () => ({ has: () => false }),
    isNeedsPlacement: () => false, getFollowing: () => null,
    setLocation: npc.moveTo, setWalkingDirection: noop, setRunningDirection: noop,
    hasFlag: () => false, canWalkThroughNPCs: () => false, canWalkThroughPlayers: () => false,
  });
  Object.assign(p, { isPlayer: () => true, isNpc: () => false,
    getSize: () => 1, getPrivateArea: () => arena });
  const movement = new MovementQueue(npc);
  npc.getMovementQueue = () => movement;
  npc.moveTo(new core.Location(3261, 3287, 0)); p.moveTo(new core.Location(3262, 3286, 0));
  arena.meleeRemaining = 0; arena.nextSpecial = 'charge';
  assert.equal(method.nextAttack(npc, p), 'charge');
  method.start(npc, p);
  assert.equal(core.RegionManager.canMove(3262, 3286, 3264, 3286, 0, 1, 1, arena), true);
  p.moveTo(new core.Location(3264, 3286, 0));
  assert.equal(CombatRange.canReach(npc, method, p), false, 'the sidestep would request pursuit');
  movement.setPursuitCheckpoint(PathFinder.naiveEntityDestination(npc, p));
  movement.process();
  assert.deepEqual([npc.getLocation().getX(), npc.getLocation().getY()], [3261, 3287], 'hold the telegraphed origin');
  h.tick(4);
  assert.deepEqual([npc.getLocation().getX(), npc.getLocation().getY()], [3261, 3283], 'land at the original charge endpoint');
  assert.equal(movement.getMobility().canMove(), false, 'hold pursuit through the two-tick glide');
  h.tick(2);
  assert.equal(movement.getMobility().canMove(), true, 'ordinary pursuit resumes after the charge');
});

test('postquest kills preserve the private field and Ring restarts respawn without spawning duplicates', () => {
  const { h, p, npc, arena } = fight(22);
  h.hooks.onNpcDeath[0]({ killer: p, npc });
  assert.equal(p.getArea(), arena); assert.equal(arena.isDestroyed(), false);
  assert.equal(arena.bull, null); assert.equal(npc.__skipDefaultRespawn, true);
  h.emit('ides-of-milk:cowbell-ring', { player: p }); h.tick(5);
  h.emit('ides-of-milk:cowbell-ring', { player: p }); h.tick(12);
  assert.equal(h.npcs.length, 1);
  h.tick(1); assert.equal(h.npcs.length, 2);
  h.hooks.onNpcDeath[0]({ killer: p, npc: h.npcs[1] });
  h.tick(23); assert.equal(h.npcs.length, 2, 'cancelled original respawn cannot replace a later kill');
  h.tick(13); assert.equal(h.npcs.length, 3);
  h.hooks.onPlayerLogout[0]({ player: p });
  assert.equal(arena.isDestroyed(), true);
});

// Keep the quest hooks/tasks, with a cached NPC and the real local-list/session sync.
function nativeFight(stage = 22) {
  const { World } = require('../dist/game/World');
  const { PlayerSession } = require('../dist/net/PlayerSession');
  const protocol = require('../dist/net/protocol/ClientProtocol');
  const { h, p, npc, arena, method } = fight(stage, { nativeNpc: true });
  npc.moveTo(new core.Location(3260, 3290, 0));
  p.moveTo(new core.Location(3261, 3289, 0));
  npc.resetUpdating(); npc.setNeedsPlacement(false);
  npc.getCombat().target = p;
  npc.setMobileInteraction(p);
  const localNpcs = [];
  Object.assign(p, {
    getIndex: () => 1, isPlayer: () => true, isNpc: () => false,
    getPrivateArea: () => p.getArea(), getLocalNpcs: () => localNpcs, getLocalPlayers: () => [],
    getAudioSettings: () => ({ 18: 1 }), getForceMovement: () => null,
  });
  assert.ok(World.getNpcs().add(npc, true));
  const session = new PlayerSession({ isOpen: true }); session.setPlayer(p);
  const at = p.getLocation(), region = ((at.getX() >> 6) << 8) | (at.getY() >> 6);
  Object.assign(session, {
    hasReplayedScene: true, replayedSceneBaseX: (at.getX() - 48) & ~7,
    replayedSceneBaseY: (at.getY() - 48) & ~7, replayedSceneLevel: 0,
    lastGroundItemRegion: region, lastGroundItemLevel: 0, lastMusicArea: require('../dist/game/Music').Music.tracksAt(at.getX(), at.getY(), 0), lastMusicMode: 1,
  });
  const packets = []; let tick = 0;
  session.sendClientPacket = packet => { packets.push(packet); return true; };
  function sync() {
    World.updateLocalNpcs(p, [npc]);
    packets.length = 0; session.playerSyncState = undefined;
    let views;
    const encode = protocol.encodeNpcSync;
    protocol.encodeNpcSync = (...args) => { views = args[2]; return encode(...args); };
    try { session.flush(++tick); } finally { protocol.encodeNpcSync = encode; }
    const packet = packets.find(packet => packet[0] === 21);
    assert.ok(packet, 'native NPC_INFO sent');
    const result = { view: views.find(view => view.index === npc.getIndex()), packet };
    npc.resetUpdating(); npc.setNeedsPlacement(false);
    return result;
  }
  function advance(ticks) {
    const frames = [];
    while (ticks-- > 0) {
      // The combat loop attempts to renew facing while cooling down.
      npc.getCombat().faceTarget(npc.getCombat().getTarget());
      h.tick(1); frames.push(sync());
    }
    return frames;
  }
  sync();
  return { h, p, npc, arena, method, sync, advance, close: () => World.getNpcs().remove(npc) };
}

function stationaryMask(frame) {
  // One retained, stationary NPC followed by the 0xffff addition terminator.
  const bytes = frame.packet.subarray(14);
  if (bytes.equals(Buffer.from([1, 0x7f, 0xff, 0x80]))) return 0;
  assert.deepEqual([...bytes.subarray(0, 4)], [1, 0x9f, 0xff, 0xe0]);
  return bytes[4] | (bytes[4] & 0x80 ? bytes[5] << 8 : 0);
}

test('Brutus charge stays in native NPC_INFO with the captured two-tick glide and restores tracking', () => {
  for (const [stage, windup] of [[18, 4], [22, 3]]) {
    const f = nativeFight(stage);
    try {
      f.arena.meleeRemaining = 0; f.arena.nextSpecial = 'charge';
      f.method.start(f.npc, f.p); f.sync();
      const moving = f.advance(windup).at(-1).view;
      assert.ok(moving, 'Brutus remains in the real local NPC list on the charge tick');
      assert.deepEqual(moving.exactMove, { startDeltaX: 0, startDeltaY: 4, endDeltaX: 0, endDeltaY: 0,
        startCycleOffset: 0, endCycleOffset: 60, direction: 0 });
      assert.deepEqual([moving.x, moving.y], [3260, 3286]);
      assert.equal(moving.interactionIndex, -1, 'the glide owns its heading');
      assert.equal(f.advance(1)[0].view.interactionIndex, -1);
      const recovered = f.advance(1)[0];
      assert.equal(recovered.view.interactionIndex, 65537);
      assert.ok(stationaryMask(recovered) & 0x08, 'native entity-facing mask restores tracking');
    } finally { f.close(); }
  }
});

test('each stomp holds its telegraph then sends an entity-face recovery before normal melee', () => {
  const f = nativeFight();
  try {
    for (const x of [3260, 3262]) {
      f.p.moveTo(new core.Location(x, 3293, 0));
      f.arena.stompsRemaining = 0; f.arena.meleeRemaining = 0; f.arena.nextSpecial = 'stomp';
      f.method.start(f.npc, f.p);
      const telegraph = f.sync();
      assert.equal(telegraph.view.interactionIndex, -1);
      assert.deepEqual(telegraph.view.faceTile, { x, y: 3293 });
      assert.equal(stationaryMask(telegraph) & 0x808, 0x808, 'coordinate facing replaces entity tracking');
      assert.ok(f.advance(5).every(frame => frame.view.interactionIndex === -1), 'combat renewal cannot turn the telegraph');
      const recovered = f.advance(1)[0];
      assert.equal(recovered.view.interactionIndex, 65537);
      assert.equal(recovered.view.faceTile, undefined);
      assert.ok(stationaryMask(recovered) & 0x08);
    }
    f.arena.stompsRemaining = 0; f.arena.meleeRemaining = 1;
    f.p.moveTo(new core.Location(3261, 3289, 0));
    f.method.start(f.npc, f.p);
    assert.equal(f.npc.hasFlag('combat:keep-facing'), false);
    assert.equal(f.npc.getInteractingMobile(), f.p);
    assert.equal(f.npc.getAnimation().getId(), 13783, 'ordinary melee resumes');
  } finally { f.close(); }
});

test('special recovery never reattaches a dead, replaced, abandoned or retargeted fight', () => {
  for (const change of ['dead', 'replaced', 'left', 'retargeted', 'cancelled']) {
    const f = nativeFight();
    try {
      f.p.moveTo(new core.Location(3261, 3293, 0));
      f.arena.meleeRemaining = 0; f.arena.nextSpecial = 'stomp';
      f.method.start(f.npc, f.p); f.sync();
      if (change === 'dead') f.npc.setHitpoints(0);
      if (change === 'replaced') f.arena.bull = null;
      if (change === 'left') f.p.setArea(null);
      const nextTarget = player();
      if (change === 'retargeted') f.npc.getCombat().target = nextTarget;
      if (change === 'cancelled') f.arena.destroy();
      f.h.tick(6);
      assert.notEqual(f.npc.getInteractingMobile(), f.p, change);
      if (change === 'retargeted') {
        f.npc.getCombat().faceTarget(nextTarget);
        assert.equal(f.npc.getInteractingMobile(), nextTarget, 'the next engagement can turn normally');
      }
    } finally { f.close(); }
  }
});

test('the charge survives real combat validation before its facing recovery', () => {
  const f = nativeFight(22);
  try {
    Object.assign(f.p, {
      isRegistered: () => true, isUntargetable: () => false, isNeedsPlacement: () => false,
      isTeleportingReturn: () => false, getAsPlayer: () => f.p, isDyingReturn: () => false,
      getSize: () => 1, getDueling: () => null,
    });
    const { Player } = require('../dist/game/entity/impl/player/Player');
    const playerCombat = new Player(null).getCombat();
    f.p.getCombat = () => playerCombat;
    f.arena.isMulti = () => false;
    f.arena.meleeRemaining = 0; f.arena.nextSpecial = 'charge';
    f.method.start(f.npc, f.p); f.sync();
    f.h.tick(3); // World processes quest tasks before NPC combat and before sync clears placement.
    assert.equal(core.CombatFactory.validTarget(f.npc, f.p), true);
    f.npc.getCombat().preMovementProcess();
    assert.equal(f.npc.getCombat().getTarget(), f.p);
    assert.equal(f.npc.getMovementQueue().getMobility().canMove(), false);
    f.h.tick(2);
    assert.equal(f.npc.getInteractingMobile(), f.p);
    assert.equal(f.npc.getMovementQueue().getMobility().canMove(), true);
  } finally { f.close(); }
});

test('Brutus counts once through Combat Achievements and answers the stored best', () => {
  const Kills = require('../plugins/achievements/combatachievements/Kills.CombatAchievements');
  const originalCycle = core.World.getProcessCycle;
  let cycle = 100;
  core.World.getProcessCycle = () => cycle;
  const { h, p, npc } = fight(22);
  try {
    require('../plugins/achievements/combatachievements/Data.CombatAchievements')(h.api);
    Kills(h.api);
    cycle = 130;
    for (const handler of h.hooks.onNpcDeath) handler({ killer: p, npc });
    const count = { player: p, monster: 'Brutus' };
    h.emit('combat-achievements:count', count);
    assert.equal(count.total, 1);
    assert.ok(p.messages.some(text => text.includes('Your Brutus kill count is: <col=ff0000>1</col>')));
    assert.ok(p.messages.some(text => text.includes('0:18.00') && text.includes('new personal best')));
    const best = { player: p, monster: 'Brutus', best: null };
    h.emit('combat-achievements:personal-best', best);
    assert.equal(best.best, 30);
    assert.equal(p.getAttribute('ides-of-milk:brutus-best-ticks'), 30);
  } finally {
    h.hooks.onPlayerLogout[0]({ player: p });
    core.World.getProcessCycle = originalCycle;
  }
});

// Demonic Brutus's Wiki numbers on the existing quest-plugin fight (docs/ides-of-milk.md): his specials hit for 45-56 (the
// quest's 30-40% of Hitpoints scaling is Brutus'), his basic melee ignores Protect from Melee and the quest's cap of 3, and
// he is immune to stat drains. His ghosts, orbs and faster specials are not modelled; the Wiki gives no tick counts for them.
function demonicFight() {
  const f = nativeFight(22);
  f.h.api.onCustomEvent('quest:is-complete', request => { if (request.key === 'desert_treasure_ii') request.complete = true; });
  f.p.items.set(I.ABYSSAL_POTATO, 1);
  f.h.itemOnNpc(f.p, f.npc, I.ABYSSAL_POTATO);
  f.h.prompts.at(-1)[3]();
  const demonic = f.h.npcs.at(-1);
  assert.equal(demonic.getId(), N.DEMONIC_BRUTUS);
  return { ...f, demonic };
}

test('Demonic Brutus is immune to stat drains, which the regular Brutus is not', () => {
  const f = demonicFight();
  try {
    assert.equal(f.npc.statDrainImmune ?? false, false);
    assert.equal(f.demonic.statDrainImmune, true, 'setStatDrainImmune(true) on the upgrade');
  } finally { f.close(); }
});

function stompRolls(f, bull, count = 60) {
  const rolls = new Set();
  for (let i = 0; i < count; i++) {
    f.arena.meleeRemaining = 0; f.arena.nextSpecial = 'stomp'; f.arena.stompsRemaining = 0;
    bull.moveTo(new core.Location(3260, 3286, 0));
    f.p.moveTo(new core.Location(3260, 3289, 0));
    f.p.damage.length = 0;
    f.method.start(bull, f.p); f.h.tick(4);
    for (const hit of f.p.damage) rolls.add(hit.getDamage());
  }
  return rolls;
}

test('each bull of a Demonic Brutus special deals 45-56, where the regular specials stay at 19 or less', () => {
  const regular = nativeFight(22);
  try {
    const rolls = stompRolls(regular, regular.npc);
    assert.ok(rolls.size > 0, 'a regular stomp landed');
    for (const value of rolls) assert.ok(value <= 19, `regular damage ${value}`);
  } finally { regular.close(); }
  const f = demonicFight();
  try {
    const rolls = stompRolls(f, f.demonic);
    assert.ok(rolls.size > 0, 'a stomp landed');
    for (const value of rolls) assert.ok(value >= 45 && value <= 56, `damage ${value}`);
    assert.ok(Math.max(...rolls) > 45, 'the range is rolled, not fixed');
  } finally { f.close(); }
});

test("Demonic Brutus's basic melee ignores Protect from Melee and the quest's cap of 3; the regular Brutus' hit keeps the cap", () => {
  const built = [];
  class RecordedHit {
    constructor(attacker, target, method, config) { built.push({ attacker, config }); this.damage = 9; }
    getTotalDamage() { return this.damage; }
    setTotalDamage(value) { this.damage = value; }
  }
  // The arena and the quest plugin are the real ones; only the hit constructor is recorded.
  const h = harness({ nativeNpc: true, pendingHit: RecordedHit }), p = player(); h.quest.setStage(p, 22);
  h.action(p, N.BULL, 'mKQNRL'); h.tick(4);
  h.api.onCustomEvent('quest:is-complete', request => { if (request.key === 'desert_treasure_ii') request.complete = true; });
  const regularNpc = h.npcs[0], arena = p.getArea(), method = new h.api.combat();
  arena.special = null;
  const regular = method.hits(regularNpc, p);
  assert.equal(built.at(-1).config, undefined, 'the regular hit is an ordinary one');
  assert.equal(regular[0].getTotalDamage(), 3, 'capped at 3 after the quest');
  p.items.set(I.ABYSSAL_POTATO, 1);
  h.itemOnNpc(p, regularNpc, I.ABYSSAL_POTATO);
  h.prompts.at(-1)[3]();
  const demonicNpc = h.npcs.at(-1);
  const demonic = method.hits(demonicNpc, p);
  assert.deepEqual(built.at(-1).config, { bypassProtectionPrayer: true });
  assert.equal(demonic[0].getTotalDamage(), 9, 'not held to the quest cap of 3');
});
