// From server/: node --test tests/desert-treasure-i-parity.test.cjs (after yarn build).
// Desert Treasure I against the Wiki, the cache and the quest transcript in npc-dialogues.json.
// The landings are checked on the real cache collision (a walk from each landing must reach where
// the quest goes next); the rest through the plugin's registered handlers, as qh728-q020 does.
const assert = require('node:assert/strict');
const { test, before } = require('node:test');
const path = require('node:path');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
const { PluginManager } = require('../dist/plugins/PluginManager');
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { NpcDefinitionLoader } = require('../dist/game/definition/loader/impl/NpcDefinitionLoader');
const { RegionManager } = require('../dist/game/collision/RegionManager');
const runtime = require('../plugins/quests/QuestRuntime');
const core = PluginManager.getCoreApi();
const I = core.ItemIdentifiers;
const N = core.NpcIdentifiers;
const noop = () => {};
let playerSeq = 0;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  new NpcDefinitionLoader().load();
  RegionManager.init();
});

// --- the real map ------------------------------------------------------------------------------

/** Every tile a player can walk to from (x, y, z), up to `limit` tiles. */
function walkable([x, y, z], limit = 20000) {
  RegionManager.loadMapFiles(x, y);
  const seen = new Set([`${x},${y}`]);
  const queue = [[x, y]];
  while (queue.length && seen.size < limit) {
    const [cx, cy] = queue.shift();
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const key = `${cx + dx},${cy + dy}`;
      if (seen.has(key) || !RegionManager.canMove(cx, cy, cx + dx, cy + dy, z, 1, 1, null)) continue;
      seen.add(key);
      queue.push([cx + dx, cy + dy]);
    }
  }
  return seen;
}

test('Shadow Dungeon: the landing reaches Damis and the exit ladder; the old landing was sealed in rock', () => {
  assert.equal(walkable([2688, 5088, 0]).size, 1, 'the old landing (2688,5088) is a one-tile pocket');
  const tiles = walkable([2630, 5071, 0]);
  assert.ok(tiles.has('2630,5072'), 'beside the dungeon ladder 6450 (2629,5072)');
  assert.ok(tiles.has('2724,5080'), "Damis' spawn");
  assert.ok(tiles.has('2745,5115'), 'the shadow diamond recovery tile');
});

test('Ice Path: the ledge lands on the path to the gate, and the gate onto the bridge by both frozen trolls', () => {
  const path = walkable([2838, 3803, 1], 5000);
  assert.ok(path.has('2855,3809'), 'the ice gate (2853-2854,3808-3811) is reached from its east side');
  assert.ok(!walkable([2840, 3806, 1], 60000).has('2855,3809'), 'the old landing never reached it');
  const bridge = walkable([2851, 3810, 2], 5000);
  assert.ok(bridge.size < 100, 'the bridge is walled');
  assert.ok(bridge.has('2825,3809') && bridge.has('2825,3810'), 'beside both blocks (1969 at 2825,3807; 1970 at 2825,3811)');
  assert.ok(!bridge.has('2854,3810'), 'the old landing (2854,3810) was outside the bridge');
});

test('ice cave: the far side reaches Kamil and the ice ledge, the near side the troll valley', () => {
  const far = walkable([2874, 3720, 0], 60000);
  assert.ok(far.has('2863,3757'), 'Kamil');
  assert.ok(far.has('2840,3805'), 'the foot of the ice ledge');
  assert.ok(walkable([2867, 3719, 0], 60000).has('2854,3733'), 'the ice trolls');
});

// --- the plugin --------------------------------------------------------------------------------

function makePlayer() {
  const username = `dt1-parity-${++playerSeq}`;
  const attrs = new Map();
  const items = new Map();
  const levels = new Map();
  const equipment = new Map();
  const messages = [];
  const moves = [];
  const log = [];
  const dropped = [];
  const xp = [];
  const banks = [];
  const hits = [];
  const chats = [];
  const attacked = [];
  const steps = [];
  let poison = 0;
  let full = false;
  let location = new core.Location(0, 0, 0);
  let blocked = false;
  const movement = {
    reset: () => movement,
    addSteps: step => { steps.push(step); return movement; },
    setBlockMovement: value => { blocked = value; return movement; },
    isMovementBlocked: () => blocked,
  };
  const inventory = {
    getAmount: id => items.get(id) ?? 0,
    contains: id => (items.get(id) ?? 0) > 0,
    adds: (id, amount = 1) => {
      if (!items.has(id) && inventory.getFreeSlots() <= 0) return false;
      items.set(id, (items.get(id) ?? 0) + amount);
      return true;
    },
    forceAdd: (_player, item) => {
      if (!inventory.adds(item.getId(), item.getAmount())) dropped.push(item.getId());
    },
    deleteNumber: (id, amount = 1) => {
      items.set(id, Math.max(0, (items.get(id) ?? 0) - amount));
      return true;
    },
    getFreeSlots: () => (full ? 0 : 28 - [...items.values()].filter(amount => amount > 0).length),
    isFull: () => full || inventory.getFreeSlots() <= 0,
    getItems: () => [...items].filter(([, amount]) => amount > 0).map(([id, amount]) => new core.Item(id, amount)),
  };
  const sender = new Proxy({}, { get: (_target, prop) => (...args) => { log.push([String(prop), ...args]); return sender; } });
  return {
    attrs, items, levels, equipment, messages, moves, log, dropped, xp, banks, hits, chats, attacked, steps,
    get poison() { return poison; },
    getCombat: () => ({
      getHitQueue: () => ({ addPendingDamage: list => hits.push(...list.map(hit => hit.getDamage())) }),
      attack: target => attacked.push(target),
      reset: noop,
      getPoisonClock: () => ({ finished: () => true, isVenomImmune: () => false }),
    }),
    isNpc: () => false,
    isVenomed: () => false,
    setVenomed: noop,
    isPoisoned: () => poison > 0,
    getPoisonDamage: () => poison,
    setPoisonDamage: value => { poison = value; },
    setFull(value) { full = value; },
    setLocation(x, y, z = 0) { location = new core.Location(x, y, z); },
    getAttribute: key => attrs.get(key),
    setAttribute: (key, value) => attrs.set(key, value),
    getInventory: () => inventory,
    getEquipment: () => ({
      get: slot => equipment.get(slot) ?? null,
      getAmount: id => [...equipment.values()].filter(item => item?.getId() === id).length,
    }),
    getBanks: () => banks,
    getSkillManager: () => ({
      getCurrentLevel: skill => levels.get(skill?.getIndex?.() ?? skill) ?? 99,
      getMaxLevel: skill => levels.get(skill?.getIndex?.() ?? skill) ?? 99,
      addExperiences: (skill, amount) => xp.push([skill?.getIndex?.() ?? skill, amount]),
    }),
    getUsername: () => username,
    isPlayer: () => true,
    getPrivateArea: () => null,
    getPacketSender: () => sender,
    getLocation: () => location,
    moveTo: next => { location = next; moves.push([next.getX(), next.getY(), next.getZ()]); },
    sendMessage: text => messages.push(text),
    isRegistered: () => true,
    hasBlockingInterface: () => false,
    getDialogueManager: () => ({ reset: noop, startDialogues: chain => chats.push(chain) }),
    getMovementQueue: () => movement,
    setAppearanceHidden: noop,
    setUntargetable: noop,
  };
}

function harness() {
  const events = {}, variants = [], conditions = [], itemOnNpc = [], itemOnObject = [], objectInteraction = [],
    npcDeaths = [], npcBeforeDeaths = [], login = [], npcOptions = {}, prompts = [], climbs = [];
  const spawned = [], removed = [], zoneEnter = [], zoneExit = [], logout = [], beforeDeath = [];
  const tasks = [];
  const testCore = { ...core, TaskManager: { submit: task => { task.setRunning(true); tasks.push(task); } }, World: { getNpcs: () => [] },
    MagicSpellbook: { ANCIENT: 'ancient', changeSpellbook: (player, book, _quiet, message) => { player.book = book; player.sendMessage(message); } } };
  const api = new Proxy({
    core: testCore,
    persistAttribute: noop,
    onNpcDialogueVariant: handler => variants.push(handler),
    onNpcDialogueCondition: handler => conditions.push(handler),
    onItemOnNpc: handler => itemOnNpc.push(handler),
    onItemOnObject: handler => itemOnObject.push(handler),
    onObjectInteraction: (target) => { if (typeof target === 'function') objectInteraction.push(target); },
    onNpcsInteraction: (names, actions) => { for (const name of names) npcOptions[name] = actions; },
    onNpcDeath: handler => npcDeaths.push(handler),
    onNpcBeforeDeath: handler => npcBeforeDeaths.push(handler),
    onPlayerLogin: handler => login.push(handler),
    getItemOnGroundManager: () => core.ItemOnGroundManager,
    onAnyNpcInteraction: handlers => { events['any-npc'] = handlers; },
    onCustomEvent: (key, handler) => (events[key] ??= []).push(handler),
    emitCustomEvent: (key, event) => {
      if (key === 'ladders:climbUp') climbs.push(event);
      (events[key] ?? []).forEach(handler => handler(event));
    },
    sendMultiChatboxPrompt: (player, title, ...pairs) => { prompts.push({ player, title, pairs }); return true; },
    spawnNpc: definition => {
      const npc = { ...definition, said: [], attacked: [], getId: () => definition.id, getOwner: () => definition.owner,
        forceChat: text => npc.said.push(text), getCombat: () => ({ attack: target => npc.attacked.push(target) }) };
      spawned.push(npc);
      return npc;
    },
    removeNpc: npc => removed.push(npc),
    onZoneEnter: (zone, handler) => zoneEnter.push({ zone, handler }),
    onZoneExit: (zone, handler) => zoneExit.push({ zone, handler }),
    onPlayerLogout: handler => logout.push(handler),
    onPlayerBeforeDeath: handler => beforeDeath.push(handler),
  }, { get: (target, key) => target[key] ?? noop });
  require('../plugins/quests/quests/DesertTreasureI.Quest')(api);
  return { events, variants, conditions, itemOnNpc, itemOnObject, objectInteraction, npcDeaths, npcBeforeDeaths,
    login, npcOptions, prompts, climbs, spawned, removed, zoneEnter, zoneExit, logout, beforeDeath, tasks,
    quest: runtime.getRegisteredQuests().at(-1) };
}

const inZone = (zone, [x, y, z]) => x >= zone.minX && x <= zone.maxX && y >= zone.minY && y <= zone.maxY
  && (!zone.levels || zone.levels.includes(z));
/** Fires the plugin's zone hooks as the engine does when the player crosses into / out of `tile`'s zones. */
const enterAt = (h, p, tile) => { p.setLocation(...tile); h.zoneEnter.filter(({ zone }) => inZone(zone, tile)).forEach(({ handler }) => handler({ player: p })); };
const leaveFrom = (h, p, tile) => h.zoneExit.filter(({ zone }) => inZone(zone, tile)).forEach(({ handler }) => handler({ player: p }));

/** Runs `ticks` game ticks of the tasks the plugin submitted. */
function runTicks(h, ticks) {
  for (let tick = 0; tick < ticks; tick++) {
    for (const task of [...h.tasks]) if (task.isRunning()) task.tick();
  }
}
/** Whether a chatbox conversation the player was shown has a line containing `text`. */
const said = (p, text) => require('node:util').inspect(p.chats, { depth: 6, maxStringLength: Infinity }).includes(text);

const fire = (handlers, event) => handlers.forEach(handler => handler(event));
/** A block's last hitpoint gone under the player's blows (Smash-ice or Attack): the before-death hook frees its troll. */
const smashBlock = (h, p, id) => {
  const event = { npc: { getId: () => id, getCombat: () => ({ getLastDamager: () => p, reset: noop }) }, preventDeath: false };
  fire(h.npcBeforeDeaths, event);
  return event;
};
const variantOf = (h, p, npcId) => h.variants.at(-1)({ player: p, npcId });
const answer = (h, p, npcId, text) => h.conditions.at(-1)({ player: p, npcId, text });
const varbit = (p, id) => p.log.filter(row => row[0] === 'sendVarbit' && row[1] === id).at(-1)?.[2];
const noted = id => core.ItemDefinition.forId(id).getNoteId();
const object = (id, x, y, z = 0) => ({ getLocation: () => new core.Location(x, y, z), getId: () => id });
/** Runs `fn` with Math.random returning `value`. */
function withRandom(value, fn) {
  const original = Math.random;
  Math.random = () => value;
  try { return fn(); } finally { Math.random = original; }
}
const PARENTS_FREED = 'ice-diamond-talking-to-the-troll-parents-after-freeing-them';
/**
 * The freed parents' talk from the father's last line to the child's, as the dialogue engine plays
 * it: `before` as a line shows, `after` on its Continue, then the line's pause.
 */
function playParentsTalk(h, p) {
  for (const text of ["Let's get out of this terrible place and see our son!", "Mommy! Daddy!  You're free!",
    'Here ya go! Thanks for getting my mom and dad away from the bad man!']) {
    const line = { player: p, npcId: N.TROLL_FATHER, text, playing: { page: 'Desert Treasure I', variant: PARENTS_FREED } };
    fire(h.events['npc-dialogue:line'], line);
    line.before?.();
    line.after?.();
    if (line.pauseTicks) runTicks(h, line.pauseTicks);
  }
}

test('the dungeons\' own ways up are claimed before the generic climb (Shadow ladder 6450, Smoke rope 6439)', () => {
  const h = harness();
  const p = makePlayer();
  const ladder = { player: p, objectId: 6450, object: object(6450, 2629, 5072), handled: false };
  fire(h.events['ladders:climb'], ladder);
  assert.equal(ladder.handled, true);
  const surface = h.climbs.at(-1).destination;
  assert.deepEqual([surface.getX(), surface.getY(), surface.getZ()], [2547, 3422, 0]);
  const rope = { player: p, objectId: 6439, object: object(6439, 3205, 9379), handled: false };
  fire(h.events['ladders:climb'], rope);
  assert.equal(rope.handled, true);
  const up = h.climbs.at(-1).destination;
  assert.deepEqual([up.getX(), up.getY(), up.getZ()], [3310, 2961, 0]);
  const elsewhere = { player: p, objectId: 6450, object: object(6450, 3000, 3000), handled: false };
  fire(h.events['ladders:climb'], elsewhere);
  assert.equal(elsewhere.handled, false, 'the same loc elsewhere is not ours');
});

test('Smokey well: the smoke warning once during the hunt, then down beside the rope (Shortest Path)', () => {
  const h = harness();
  const p = makePlayer();
  h.quest.setStage(p, 11);
  const well = (clickType = 1) => {
    const event = { player: p, objectId: core.ObjectIdentifiers.SMOKEY_WELL, clickType, handled: false };
    fire(h.objectInteraction, event);
    return event;
  };
  assert.equal(well(2).handled, false, 'Smoke, the second option, is left to the overlay toggle');
  well();
  assert.equal(p.moves.length, 0, 'live: the warning first');
  well();
  assert.equal(p.messages.at(-1), 'You climb down the well.');
  assert.deepEqual(p.moves.at(-1), [3206, 9379, 0]);
  well();
  assert.equal(p.moves.length, 2, 'the warning plays once');
});

test('ice cave: iced over until five trolls, thawing a step per kill; Enter and the exit move through', () => {
  const h = harness();
  const p = makePlayer();
  h.quest.setStage(p, 11);
  const enter = () => fire(h.objectInteraction, { player: p, objectId: 6440, handled: false });
  enter();
  assert.equal(p.moves.length, 0);
  assert.equal(p.messages.at(-1), 'The entrance to the cave is covered in too much ice to get through.');
  for (let kill = 1; kill <= 5; kill++) {
    fire(h.npcDeaths, { player: p, killer: p, npcId: 699 });
    assert.equal(varbit(p, 378), kill);
  }
  assert.equal(p.messages.at(-1), 'A chunk of ice falls away from the cave entrance.');
  enter();
  assert.deepEqual(p.moves.at(-1), [2874, 3720, 0]);
  fire(h.objectInteraction, { player: p, objectId: 6447, handled: false });
  assert.deepEqual(p.moves.at(-1), [2867, 3719, 0]);
  p.log.length = 0;
  fire(h.login, { player: p });
  assert.equal(varbit(p, 378), 5, 'the thaw is sent again at login');
});

test('frozen trolls: smashing shows the parent in place; each parent speaks its own line until both are free', () => {
  const h = harness();
  const p = makePlayer();
  h.quest.setStage(p, 11);
  const father = { getId: () => 1969 };
  assert.equal(h.events['any-npc']['Smash-ice']({ player: p, npc: father, npcId: 706 }), true);
  assert.equal(varbit(p, 380), undefined, 'not before Kamil, who froze them, is dead');
  assert.equal(p.attrs.get('desert-treasure-i:ice-parents') ?? 0, 0);
  p.attrs.set('desert-treasure-i:ice-agreed', 1);
  fire(h.npcDeaths, { player: p, killer: p, npcId: N.KAMIL, npc: { getId: () => N.KAMIL } });
  assert.equal(varbit(p, 382), 3, 'fd_icewarrior_subquest: Kamil killed');
  assert.equal(h.events['any-npc']['Smash-ice']({ player: p, npc: father, npcId: 706 }), true);
  assert.deepEqual(p.attacked, [father], 'Smash-ice starts the fight (Wiki: "smashing them does damage"; capture: Fire Blast kills them)');
  assert.equal(varbit(p, 380) ?? 0, 0, 'not freed by the click alone');
  assert.equal(smashBlock(h, p, 1969).preventDeath, true, 'the block stays whole for everyone else');
  assert.equal(varbit(p, 380), 1);
  assert.equal(h.spawned.length, 0);
  assert.equal(variantOf(h, p, N.TROLL_FATHER), 'ice-diamond-talking-to-the-troll-father-before-freeing-the-troll-mother');
  assert.equal(p.items.get(I.ICE_DIAMOND) ?? 0, 0);
  smashBlock(h, p, 1970);
  assert.equal(varbit(p, 381), 1);
  assert.equal(varbit(p, 382), 4, 'both freed: they show beside the child (1971/1972)');
  // Their talk was cut short before the child's lines: talking to either plays it again, nothing handed over yet.
  assert.equal(variantOf(h, p, N.TROLL_MOTHER), PARENTS_FREED);
  assert.equal(variantOf(h, p, N.TROLL_CHILD), PARENTS_FREED, 'the child too');
  assert.equal(p.items.get(I.ICE_DIAMOND) ?? 0, 0);
  playParentsTalk(h, p);
  assert.deepEqual(p.moves.at(-1), [2836, 3739, 0], 'Wiki: they "take you back outside the gate" (capture tick 8851)');
  assert.equal(p.items.get(I.ICE_DIAMOND), 1, 'the child hands it over on "Here ya go!"');
  assert.equal(varbit(p, 382), 5, 'the diamond given');
  playParentsTalk(h, p);
  assert.equal(p.items.get(I.ICE_DIAMOND), 1, 'once');
  // 380/381 are one bit each (varp 442 bits 17, 18): a 2 stored 0, the ice block.
  assert.equal(varbit(p, 380), 1, 'the father stays shown as the father on the bridge');
  assert.equal(varbit(p, 381), 1, 'the mother too');
  assert.equal(h.events['any-npc']['Smash-ice']({ player: p, npc: father, npcId: 708 }), true);
  assert.equal(p.messages.at(-1), 'Nothing interesting happens.', 'a freed block is not fought again');
  const before = p.messages.length;
  smashBlock(h, p, 1969);
  assert.equal(p.messages.length, before, 'no second freeing');
  assert.equal(varbit(p, 380), 1);
  assert.equal(variantOf(h, p, N.TROLL_FATHER), 'ice-diamond-talking-to-the-troll-father-at-the-ice-gate');
  assert.equal(p.items.get(I.ICE_DIAMOND), 1, 'given once');
  assert.equal(typeof h.npcOptions['Ice block']?.['Talk-to'], 'function', 'Talk-to on a frozen troll is answered');
});

test('troll child and ice gate: other items are refused, the gate opens only after the promise', () => {
  const h = harness();
  const p = makePlayer();
  h.quest.setStage(p, 11);
  p.items.set(I.BONES, 1);
  const bones = { player: p, npcId: N.TROLL_CHILD, itemId: I.BONES, handled: false };
  fire(h.itemOnNpc, bones);
  assert.equal(bones.handled, true);
  assert.equal(p.items.get(I.BONES), 1, 'not taken');
  p.items.set(I.CAKE, 1);
  fire(h.itemOnNpc, { player: p, npcId: N.TROLL_CHILD, itemId: I.CAKE, handled: false });
  assert.equal(varbit(p, 382), 1, 'the child stops crying');
  p.setLocation(2837, 3738, 0);
  fire(h.objectInteraction, { player: p, objectId: core.ObjectIdentifiers.ICE_GATE, handled: false });
  assert.equal(p.moves.length, 0, 'frozen until the player promises to help');
  assert.match(p.messages.at(-1), /frozen tightly shut/);
  fire(h.events['npc-dialogue:choice'], { player: p, npcId: N.TROLL_CHILD, option: 'Yes' });
  assert.equal(varbit(p, 382), 2);
  fire(h.objectInteraction, { player: p, objectId: core.ObjectIdentifiers.ICE_GATE, handled: false });
  assert.equal(p.moves.length, 0, 'Wiki: the first try is the child explaining; "Enter the Ice Gate once more"');
  assert.ok(!p.messages.some(text => /My mommy says/.test(text)), "the child's lines are not game messages");
  fire(h.objectInteraction, { player: p, objectId: core.ObjectIdentifiers.ICE_GATE, handled: false });
  assert.equal(p.messages.at(-1), 'You squeeze through the large icy bars of the gate.');
  runTicks(h, 3);
  assert.deepEqual(p.steps.map(step => [step.getX(), step.getY()]), [[2838, 3738], [2839, 3738]],
    'capture 8035-8040: onto the gate tile, then past it; no teleport');
  assert.equal(p.moves.length, 0);
});

test('Eblis: ingredients in any amount, noted too, kept across visits; the [X] list shows what is owed', () => {
  const h = harness();
  const p = makePlayer();
  h.quest.setStage(p, 9);
  p.items.set(noted(I.MAGIC_LOGS), 5);
  p.items.set(I.MAGIC_LOGS, 2);
  fire(h.itemOnNpc, { player: p, npcId: N.EBLIS, itemId: noted(I.MAGIC_LOGS), handled: false });
  assert.equal(p.items.get(I.MAGIC_LOGS), 0);
  assert.equal(p.items.get(noted(I.MAGIC_LOGS)), 0, 'noted logs are taken');
  const line = { npcId: N.EBLIS, player: p, text: '[X] magic logs [X] steel bars [X] molten glass' };
  fire(h.events['npc-dialogue:line'], line);
  assert.equal(line.text, '5 magic logs 6 steel bars 6 molten glass');
  const spell = { npcId: N.EBLIS, player: p, text: '[X] bones, [X] ashes, [X] charcoal and [X] blood rune[s].' };
  fire(h.events['npc-dialogue:line'], spell);
  assert.equal(spell.text, '1 bones, 1 ashes, 1 charcoal and 1 blood rune.');

  // Talking hands over everything carried, noted bars included.
  p.items.set(noted(I.STEEL_BAR), 6);
  p.items.set(I.ASHES, 1);
  assert.equal(variantOf(h, p, N.EBLIS), 'enchanting-the-mirrors-talking-to-eblis-after-agreeing-to-get-ingredients');
  assert.equal(answer(h, p, N.EBLIS, 'If the player has some ingredients'), true);
  assert.equal(p.items.get(noted(I.STEEL_BAR)), 0);
  assert.equal(variantOf(h, p, N.EBLIS), 'enchanting-the-mirrors-talking-to-eblis-after-agreeing-to-get-ingredients');
  assert.equal(answer(h, p, N.EBLIS, 'If the player has some ingredients'), false, 'nothing new carried');

  for (const [id, amount] of [[I.MAGIC_LOGS, 5], [I.MOLTEN_GLASS, 6], [I.CHARCOAL, 1], [I.BLOOD_RUNE, 1], [I.BONES, 1]]) p.items.set(id, amount);
  assert.equal(variantOf(h, p, N.EBLIS), 'enchanting-the-mirrors-talking-to-eblis-after-giving-all-ingredients');
  assert.equal(h.quest.getStage(p), 10);
  assert.equal(varbit(p, 392), 1, 'the mirrors go up');
});

test("the troll father's last line: nothing until Continue, then the fade, the move and a fade that always clears (capture 8845-8852)", () => {
  const h = harness();
  const p = makePlayer();
  h.quest.setStage(p, 11);
  p.attrs.set('desert-treasure-i:ice-parents', 3);
  p.setLocation(2826, 3809, 2);
  const fades = () => p.log.filter(row => row[0] === 'sendSubInterface' && row[2] === 174).length;
  const line = { player: p, npcId: N.TROLL_FATHER, text: "Let's get out of this terrible place and see our son!",
    playing: { page: 'Desert Treasure I', variant: PARENTS_FREED } };
  fire(h.events['npc-dialogue:line'], line);
  assert.equal(line.before, undefined, 'nothing as the line shows');
  assert.equal(fades(), 0);
  assert.equal(line.pauseTicks, 4, "Continue (8848) to the child's line (8852)");
  // The chat closes on the line (a walk, Escape): after never runs, and the screen stays as it was.
  runTicks(h, 50);
  assert.equal(fades(), 0);
  assert.equal(p.moves.length, 0, 'still on the bridge');
  // Continue: the fade, then the move three ticks on; and with no child's line to follow (the
  // conversation was taken over in the pause), the fade is still taken down.
  line.after();
  assert.equal(fades(), 1);
  runTicks(h, 2);
  assert.equal(p.moves.length, 0);
  runTicks(h, 1);
  assert.deepEqual(p.moves.at(-1), [2836, 3739, 0]);
  const closes = () => p.log.filter(row => row[0] === 'closeSubInterface').length;
  const before = closes();
  runTicks(h, 5);
  assert.equal(closes(), before + 1, 'the fade overlay is closed');
});

test('Eblis at stage 10: in the camp he sends the player east; at the mirrors he starts the hunt', () => {
  const h = harness();
  const p = makePlayer();
  h.quest.setStage(p, 10);
  assert.equal(variantOf(h, p, N.EBLIS), 'enchanting-the-mirrors-talking-to-eblis-again-after-giving-all-ingredients');
  assert.equal(h.quest.getStage(p), 10);
  assert.equal(variantOf(h, p, N.EBLIS_2), 'enchanting-the-mirrors-talking-to-eblis-at-the-mirrors');
  assert.equal(h.quest.getStage(p), 11);
  assert.equal(variantOf(h, p, N.EBLIS_2), 'enchanting-the-mirrors-talking-to-eblis-at-the-mirrors', 'no diamonds yet');
  fire(h.objectInteraction, { player: p, objectId: 6422, handled: false });
  runTicks(h, 5);
  assert.equal(p.messages.at(-1), 'You gaze into the mirror...', 'capture: five ticks after the mirror is looked into');
  assert.deepEqual(p.moves.at(-1), [3221, 2909, 0], 'the view over the Smoke Dungeon mirror');
  assert.equal(varbit(p, 6719), 2, 'the minimap is off while away (capture: minimap_state 2)');
  const fadeArgs = () => p.log.filter(row => row[0] === 'sendSubInterface' && row[2] === 174).map(row => row[4].postScripts[0].args);
  runTicks(h, 11);
  assert.deepEqual(fadeArgs().at(-1), [0, 0, 0, 0, 0], 'T+16: black at once, as all six mirrors send');
  runTicks(h, 4);
  assert.equal(p.getLocation().getX(), 0, 'back where the player stood');
  assert.equal(varbit(p, 6719), 0, 'and the minimap is back');
});

test('mirrors: once every diamond is earned the spell has faded (rsprox 3199 t8049)', () => {
  const h = harness();
  const p = makePlayer();
  h.quest.setStage(p, 12); // placing: all four diamonds earned
  const event = { player: p, objectId: 6422, handled: false };
  fire(h.objectInteraction, event);
  runTicks(h, 5);
  assert.equal(event.handled, true);
  assert.ok(p.messages.includes('The spell seems to have faded from this mirror.'), p.messages.join(' / '));
  assert.ok(!p.messages.includes('You gaze into the mirror...'));
  assert.equal(p.moves.length, 0, 'no view is taken');
});

/** A player at stage 11 who has just looked into the Smoke Dungeon mirror (2,0 is where they stand). */
function lookingPlayer(h) {
  const p = makePlayer();
  h.quest.setStage(p, 11);
  p.setLocation(2, 0, 0);
  p.hidden = [];
  p.setAppearanceHidden = value => p.hidden.push(value);
  fire(h.objectInteraction, { player: p, objectId: 6422, handled: false });
  return p;
}
const RESPAWN = [3222, 3218, 0];
const respawn = p => p.moveTo(new core.Location(...RESPAWN));

for (const [when, ticks] of [['before the outward move', 1], ['during the view', 8]]) {
  test(`mirrors: dying ${when} ends the view, and the respawn is kept through tick 20`, () => {
    const h = harness();
    const p = lookingPlayer(h);
    runTicks(h, ticks);
    fire(h.beforeDeath, { player: p, preventDeath: false });
    assert.deepEqual([p.getLocation().getX(), p.getLocation().getY()], [2, 0], 'the player dies beside the mirror');
    assert.equal(p.hidden.at(-1) ?? false, false, 'shown again');
    assert.equal(p.getMovementQueue().isMovementBlocked(), false);
    assert.ok(p.log.some(row => row[0] === 'closeSubInterface'), 'the fade is taken down');
    respawn(p);
    const moves = p.moves.length;
    runTicks(h, 20);
    assert.equal(p.moves.length, moves, 'no step of the old view moves the new life');
    assert.deepEqual(p.moves.at(-1), RESPAWN);
    assert.ok(!p.messages.includes('You gaze into the mirror...') || ticks >= 5);
  });
}

test('Rasolo: his bargain is remembered; a lost ring is replaced without his whole introduction', () => {
  const h = harness();
  const p = makePlayer();
  h.quest.setStage(p, 11);
  assert.equal(variantOf(h, p, N.RASOLO), 'shadow-diamond-talking-to-rasolo');
  fire(h.events['npc-dialogue:choice'], { player: p, npcId: N.RASOLO, option: 'Yes' }); // his wares
  assert.equal(variantOf(h, p, N.RASOLO), 'shadow-diamond-talking-to-rasolo', 'browsing his wares is no bargain');
  // Asked about the diamonds, then the chat closed: the next talk's wares Yes/No is not his bargain.
  fire(h.events['npc-dialogue:choice'], { player: p, npcId: N.RASOLO, option: 'Ask about the Diamonds of Azzanadra' });
  assert.equal(variantOf(h, p, N.RASOLO), 'shadow-diamond-talking-to-rasolo');
  fire(h.events['npc-dialogue:choice'], { player: p, npcId: N.RASOLO, option: 'No' });
  assert.equal(p.attrs.get('desert-treasure-i:rasolo') ?? 0, 0, 'declining his wares declines nothing else');
  fire(h.events['npc-dialogue:choice'], { player: p, npcId: N.RASOLO, option: 'Ask about the Diamonds of Azzanadra' });
  fire(h.events['npc-dialogue:choice'], { player: p, npcId: N.RASOLO, option: 'Yes' });
  assert.equal(variantOf(h, p, N.RASOLO), 'shadow-diamond-talking-to-rasolo-after-agreeing-to-help-him');
  p.items.set(I.GILDED_CROSS, 1);
  assert.equal(variantOf(h, p, N.RASOLO), 'shadow-diamond-returning-to-rasolo');
  assert.equal(p.items.get(I.RING_OF_VISIBILITY), 1);
  p.items.delete(I.RING_OF_VISIBILITY);
  assert.equal(variantOf(h, p, N.RASOLO), 'shadow-diamond-talking-to-rasolo-again');
  assert.equal(answer(h, p, N.RASOLO, 'If the player lost the ring of visibility:'), true);
});

test('bandit chest: Rasolo first, then the warning and choice; each lock rolled, a failure snaps the lockpick', () => {
  const h = harness();
  const p = makePlayer();
  h.quest.setStage(p, 11);
  const chest = () => fire(h.objectInteraction, { player: p, objectId: core.ObjectIdentifiers.SECURE_CHEST, handled: false });
  chest();
  assert.equal(p.messages.at(-1), 'These bandits are hostile enough without me trying to rob them!',
    'Wiki: "Rasolo must be spoken to before the chest can be picked open."');
  assert.equal(h.prompts.length, 0);
  fire(h.events['npc-dialogue:choice'], { player: p, npcId: N.RASOLO, option: 'Ask about the Diamonds of Azzanadra' });
  fire(h.events['npc-dialogue:choice'], { player: p, npcId: N.RASOLO, option: 'No' });
  chest();
  assert.match(p.messages.at(-1), /booby trapped locking mechanism/);
  const prompt = h.prompts.at(-1);
  assert.equal(prompt.title, 'Try to open the chest?');
  prompt.pairs[1](); // Yes, without a lockpick
  assert.equal(p.messages.at(-1), 'You will need a lockpick for this lock.');
  p.items.set(I.LOCKPICK, 2);
  p.setFull(true);
  prompt.pairs[1]();
  assert.equal(p.items.get(I.GILDED_CROSS) ?? 0, 0);
  assert.equal(p.messages.at(-1), "You don't have enough inventory space.");
  p.setFull(false);

  // Thieving 53: (52 + 76 * 52 / 98) / 256 per lock, about 0.36. A roll of 0.5 fails the first.
  p.levels.set(core.Skill.THIEVING.getIndex(), 53);
  let from = p.messages.length;
  withRandom(0.6, () => { prompt.pairs[1](); runTicks(h, 1); });
  assert.deepEqual(p.messages.slice(from), ['You attempt to pick the first lock...',
    '...and fail. The locking mechanism has reset itself.', 'Your lock pick snapped while attempting to pick the lock.']);
  assert.equal(p.items.get(I.LOCKPICK), 1, 'the lockpick snaps');
  assert.deepEqual(p.hits, [3], 'Wiki: 2-3 damage');
  assert.equal(p.poison, 0, 'the poison is a chance');
  assert.equal(p.items.get(I.GILDED_CROSS) ?? 0, 0);
  assert.deepEqual(p.xp, []);
  // 0.3 opens all three at 53, but not at 1 (52/256, about 0.2).
  p.levels.set(core.Skill.THIEVING.getIndex(), 1);
  from = p.messages.length;
  withRandom(0.3, () => { prompt.pairs[1](); runTicks(h, 1); });
  assert.equal(p.messages.at(-1), 'Your lock pick snapped while attempting to pick the lock.');
  assert.equal(p.items.get(I.LOCKPICK), 0);
  assert.deepEqual(p.hits, [3, 2]);
  assert.equal(p.poison, 30, 'Wiki: "up to 6 points of recurrent poison damage"');
  p.items.set(I.LOCKPICK, 1);
  p.levels.set(core.Skill.THIEVING.getIndex(), 53);
  from = p.messages.length;
  // Capture 243/930043 ticks 3563-3636: a line a tick, the cross four ticks after the final lock.
  withRandom(0.3, () => { prompt.pairs[1](); runTicks(h, 5); });
  assert.deepEqual(p.messages.slice(from), ['You attempt to pick the first lock...', '...You successfully picked the first lock!',
    'You attempt to pick the second lock...', '...You successfully picked the second lock!',
    'You attempt to pick the final lock...', 'You manage to pick the final lock.']);
  assert.equal(p.items.get(I.GILDED_CROSS) ?? 0, 0, 'the lid first');
  runTicks(h, 4);
  assert.equal(p.messages.at(-1), 'Inside the chest, hidden under some rags, you find a Gilded Cross.');
  assert.equal(p.items.get(I.GILDED_CROSS), 1);
  assert.equal(p.items.get(I.LOCKPICK), 1, 'kept on success');
  assert.deepEqual(p.xp, [[core.Skill.THIEVING.getIndex(), 150]], 'Wiki: 150 Thieving XP');
  assert.equal(varbit(p, 384), 1);
  chest();
  assert.equal(p.messages.at(-1), 'You find nothing of interest inside the chest.');
  p.items.delete(I.GILDED_CROSS);
  chest();
  assert.equal(p.items.get(I.GILDED_CROSS), 1, 'a lost cross is found again in the unlocked chest');
});

test('blood diamond: Ruantun makes the pot only once Malak has told the plan; he takes the bar as his "has a silver bar" branch plays; the priest blesses an empty pot plainly', () => {
  const h = harness();
  const p = makePlayer();
  h.quest.setStage(p, 11);
  p.items.set(I.SILVER_BAR, 1);
  assert.deepEqual(variantOf(h, p, N.RUANTUN), { page: 'Ruantun' }, 'Wiki: ask Malak first "or he won\'t make the silver pot"');
  const early = { player: p, npcId: N.RUANTUN, itemId: I.SILVER_BAR, handled: false };
  fire(h.itemOnNpc, early);
  assert.equal(early.handled, false);
  assert.equal(p.items.get(I.SILVER_BAR), 1);
  variantOf(h, p, N.MALAK);
  assert.equal(varbit(p, 373), 1, 'fdvw_subquest: met');
  assert.deepEqual(variantOf(h, p, N.RUANTUN), { page: 'Ruantun' }, 'meeting Malak is not enough');
  fire(h.events['npc-dialogue:choice'], { player: p, npcId: N.MALAK, option: 'How can I kill Dessous?' });
  assert.equal(varbit(p, 373), 2, 'fdvw_subquest: told how to kill Dessous');
  assert.equal(variantOf(h, p, N.RUANTUN), 'blood-diamond-talking-to-ruantun');
  assert.equal(p.items.get(I.SILVER_BAR), 1, 'not taken before the conversation picks its branch');
  assert.equal(answer(h, p, N.RUANTUN, 'If the player has a silver bar.'), true);
  fire(h.events['npc-dialogue:condition'], { player: p, npcId: N.RUANTUN, text: 'If the player has a silver bar.' });
  assert.equal(p.items.get(I.SILVER_BAR), 0);
  assert.equal(p.items.get(I.SILVER_POT_3), 1);
  assert.equal(variantOf(h, p, N.HIGH_PRIEST), 'blood-diamond-talking-to-the-high-priest');
  assert.equal(p.items.get(I.BLESSED_POT), 1);
});

test("Malak: his opening plays for a player without the Ring of Charos(a)", () => {
  const h = harness();
  const p = makePlayer();
  assert.equal(answer(h, p, N.MALAK, 'If the player is wearing a Ring of Charos(a):'), false);
  assert.equal(answer(h, p, N.MALAK, 'If the player is not wearing a Ring of Charos(a):'), true);
  p.equipment.set(core.Equipment.RING_SLOT, { getId: () => I.RING_OF_CHAROS_A_ });
  assert.equal(answer(h, p, N.MALAK, 'If the player is wearing a Ring of Charos(a):'), true);
  assert.equal(answer(h, p, N.MALAK, 'If the player is not wearing a Ring of Charos(a):'), false);
});

test("Dessous: the pot is kept empty, only the player's own Dessous counts, and Malak takes the pot", () => {
  const h = harness();
  const p = makePlayer();
  h.quest.setStage(p, 11);
  fire(h.npcDeaths, { player: p, killer: p, npcId: N.DESSOUS, npc: { getId: () => N.DESSOUS } });
  assert.equal(p.attrs.get('desert-treasure-i:dessous-killed') ?? 0, 0, 'the graveyard world spawn before the pot');
  p.items.set(I.BLESSED_POT_4, 1);
  p.setLocation(3570, 3403, 0);
  fire(h.itemOnObject, { player: p, objectId: 6437, itemId: I.BLESSED_POT_4, handled: false });
  assert.equal(p.items.get(I.BLESSED_POT_4), 0);
  assert.equal(p.items.get(I.BLESSED_POT), 1, 'an empty blessed pot is kept');
  assert.equal(h.spawned.length, 0, 'capture 7083-7090: the tomb opens four ticks after the pour, he rises on the seventh');
  runTicks(h, 7);
  assert.equal(h.spawned.filter(npc => npc.id === N.DESSOUS).length, 1);
  assert.ok(Math.abs(h.spawned[0].x - 3570) + Math.abs(h.spawned[0].y - 3403) === 1, 'beside the player, not at a fixed tile');
  assert.equal(h.spawned[0].owner, p);
  fire(h.itemOnObject, { player: p, objectId: 6437, itemId: I.BLESSED_POT, handled: false });
  assert.equal(h.spawned.length, 1, 'an empty pot raises nothing');
  fire(h.npcDeaths, { player: p, killer: p, npcId: N.DESSOUS, npc: h.spawned[0] });
  assert.equal(p.attrs.get('desert-treasure-i:dessous-killed'), 1);
  const bank = new Map([[I.BLESSED_POT, 1], [I.BLESSED_POT_2, 1]]);
  p.banks.push({ getAmount: id => bank.get(id) ?? 0, delete: (id, amount) => bank.set(id, (bank.get(id) ?? 0) - amount) });
  assert.equal(variantOf(h, p, N.MALAK), 'blood-diamond-talking-to-malak-after-defeating-dessous');
  assert.equal(p.items.get(I.BLOOD_DIAMOND), 1);
  assert.equal(p.items.get(I.BLESSED_POT), 0, '"I will take that silver pot from you as well"');
  assert.deepEqual([...bank.values()], [0, 0], 'Wiki: from the bank too');
  // A lost diamond reclaimed: he takes any pot again.
  p.items.delete(I.BLOOD_DIAMOND);
  p.items.set(I.BLESSED_POT, 1);
  assert.equal(variantOf(h, p, N.MALAK), 'blood-diamond-talking-to-malak-after-losing-the-blood-diamond');
  assert.equal(p.items.get(I.BLOOD_DIAMOND), 1);
  assert.equal(p.items.get(I.BLESSED_POT), 0);
});

test('Damis: his first form becomes the second in place, once, for the player fighting him', () => {
  const h = harness();
  const p = makePlayer();
  h.quest.setStage(p, 11);
  const said = [];
  let id = N.DAMIS;
  let hp = 1;
  const first = { getId: () => id, getLocation: () => new core.Location(2745, 5115, 0), getOwner: () => p, attacked: [],
    getCombat: () => ({ getLastDamager: () => p, attack: target => first.attacked.push(target) }), forceChat: text => said.push(text),
    setNpcTransformationId: next => { id = next; }, getMaxHitpoints: () => 160, setHitpoints: value => { hp = value; }, getHitpoints: () => hp };
  const event = { npc: first, preventDeath: false };
  fire(h.npcBeforeDeaths, event);
  assert.equal(event.preventDeath, true, 'capture 243/930043 tick 4021: no death, the second form stands where the first did');
  assert.equal(hp, 160, 'full hitpoints again');
  assert.equal(id, N.DAMIS, 'the first form still shows on the hit\'s tick');
  const twice = { npc: first, preventDeath: false };
  fire(h.npcBeforeDeaths, twice);
  assert.equal(twice.preventDeath, true, 'a second lethal hit on that tick changes nothing');
  runTicks(h, 1);
  assert.equal(id, N.DAMIS_2, 'tick 4022: the transform the tick after');
  assert.equal(h.spawned.length, 0, 'nothing new is spawned');
  assert.deepEqual(first.attacked, [], 'not yet swinging');
  assert.equal(p.attrs.get('desert-treasure-i:damis-first-killed'), 1);
  runTicks(h, 1);
  assert.deepEqual(said, ['This armour... is for restraint, not... protection...'], 'tick 4023');
  runTicks(h, 1);
  assert.deepEqual(said, ['This armour... is for restraint, not... protection...', 'Now I show... you... my true... power!'],
    'tick 4024, with his swing');
  assert.deepEqual(first.attacked, [p], 'he fights on');
  const again = { npc: first, preventDeath: false };
  fire(h.npcBeforeDeaths, again);
  assert.equal(again.preventDeath, false, 'the second form dies for real');
  fire(h.npcDeaths, { player: p, killer: p, npcId: 9999, npc: first });
  assert.equal(p.attrs.get('desert-treasure-i:shadow-killed'), 1, 'credited by the dying NPC too');
});

test('Damis drops nothing from his table: the quest owns the diamond', () => {
  // The Wiki gives the Shadow diamond to the second form only (dropversion=Second form).
  const drops = require('../data/definitions/npc-drops.json');
  assert.equal(drops.npcs['682'], undefined);
  assert.deepEqual(drops.npcs['683'].tables, ['damis']);
  const overrides = require('../data/definitions/npc-drop-overrides.json');
  assert.equal(overrides.removeNpcs['682'], undefined);
  assert.ok(overrides.removeNpcs['683']);
});

test('obelisks need 50 Magic', () => {
  const h = harness();
  const p = makePlayer();
  h.quest.setStage(p, 11);
  p.levels.set(core.Skill.MAGIC.getIndex(), 49);
  p.items.set(I.BLOOD_DIAMOND, 1);
  const use = { player: p, objectId: 6482, itemId: I.BLOOD_DIAMOND, handled: false };
  fire(h.itemOnObject, use);
  assert.equal(use.handled, true);
  assert.equal(p.items.get(I.BLOOD_DIAMOND), 1, 'kept');
  assert.equal(p.messages.at(-1), 'You need a magic level of at least 50 to enter the Pyramid.');
});

test('torches show lit; the burnt chest gives the transcript hint while they are not', () => {
  const h = harness();
  const p = makePlayer();
  h.quest.setStage(p, 11);
  fire(h.objectInteraction, { player: p, objectId: core.ObjectIdentifiers.BURNT_CHEST, handled: false });
  assert.match(p.messages.at(-1), /'Light the path, and find the key\.\.\.'/);
  fire(h.itemOnObject, { player: p, objectId: 6409, itemId: I.TINDERBOX, handled: false });
  assert.equal(varbit(p, 362), 1);
});

test('after the quest: no staff given, Eblis sells it for 80,000 once, Azzanadra does not replay the ending', () => {
  const h = harness();
  const p = makePlayer();
  h.quest.setStage(p, 15);
  assert.equal(variantOf(h, p, N.AZZANADRA), null);
  assert.equal(variantOf(h, p, N.EBLIS_2), 'post-quest-eblis');
  p.items.set(I.COINS, 79999);
  assert.equal(answer(h, p, N.EBLIS_2, 'If the player has enough gold to purchase it:'), false);
  p.items.set(I.COINS, 100000);
  assert.equal(answer(h, p, N.EBLIS_2, 'If the player has enough gold to purchase it:'), true);
  fire(h.events['npc-dialogue:condition'], { player: p, npcId: N.EBLIS_2, text: 'If the player has enough gold to purchase it:' });
  assert.equal(p.items.get(I.ANCIENT_STAFF), 1);
  assert.equal(p.items.get(I.COINS), 20000);
  assert.deepEqual(variantOf(h, p, N.EBLIS_2), { page: 'Eblis', variant: 'standard-dialogue-after-buying-the-ancient-staff' });
});

// --- the bosses, raised by the quest -----------------------------------------------------------

test('the four bosses are no longer world spawns; the troll child and Azzanadra are the cache multinpcs', () => {
  const spawns = require('../data/definitions/npc-spawns.json');
  for (const id of [N.KAMIL, N.DAMIS, N.DESSOUS, N.FAREED]) {
    assert.equal(spawns.filter(row => row.id === id).length, 0, `no world spawn of ${id}`);
  }
  assert.equal(spawns.find(row => row.name === 'Troll child' && row.x === 2836 && row.y === 3740).id, 1968,
    'crying (697) at varbit 382 = 0, calm (696) at 1-5');
  assert.equal(spawns.find(row => row.name === 'Azzanadra' && row.x === 3233 && row.y === 9317).id, 1973,
    'shown at quest stages 13-14 only');
  assert.equal(spawns.filter(row => row.id === N.AZZANADRA).length, 0, 'no ghostly 730 world spawn');
  assert.equal(spawns.filter(row => row.name === 'Azzanadra' && row.x === 3233 && row.y === 2889).length, 0,
    'not floating outside the southern entrance');
  const skips = require('../data/definitions/npc-spawn-sync.json').ids;
  for (const id of [N.KAMIL, N.DAMIS, N.DESSOUS, N.FAREED, N.AZZANADRA]) assert.equal(skips[String(id)]?.skip, true, `sync skips ${id}`);
});

test("Fareed: the gate lets the player out from inside; the key lets them in and raises their own Fareed", () => {
  const h = harness();
  const p = makePlayer();
  h.quest.setStage(p, 11);
  p.setLocation(3304, 9375, 0);
  fire(h.objectInteraction, { player: p, objectId: 6451, handled: false });
  assert.equal(p.messages.at(-1), 'This gate is locked.');
  assert.equal(h.spawned.length, 0);
  p.items.set(I.WARM_KEY, 1);
  fire(h.objectInteraction, { player: p, objectId: 6451, handled: false });
  assert.deepEqual(p.moves.at(-1), [3307, 9375, 0]);
  assert.equal(p.messages.at(-1), 'You unlock the gate and enter the room.');
  assert.equal(p.items.get(I.WARM_KEY), 0, 'Wiki (Warm key): "consumed upon use"');
  assert.equal(varbit(p, 386), 1, 'fd_firewargate');
  assert.equal(h.spawned.length, 1);
  assert.equal(h.spawned[0].id, N.FAREED);
  assert.equal(h.spawned[0].owner, p);
  assert.equal(h.spawned[0].ownerOnly, true);
  assert.deepEqual(h.spawned[0].said, ['You dare trespass in my realm?']);
  assert.deepEqual(h.spawned[0].attacked, [p]);
  // From inside the click stands on the gate's own tile (3305): out, not back in.
  p.setLocation(3305, 9375, 0);
  fire(h.objectInteraction, { player: p, objectId: 6451, handled: false });
  assert.deepEqual(p.moves.at(-1), [3304, 9375, 0]);
  leaveFrom(h, p, [3305, 9375, 0]);
  assert.deepEqual(h.removed, [h.spawned[0]], 'leaving the room takes Fareed away');
  // Wiki (Fareed): leaving the fight, "you will NOT need to get the Warm Key again".
  p.setLocation(3304, 9375, 0);
  fire(h.objectInteraction, { player: p, objectId: 6451, handled: false });
  assert.deepEqual(p.moves.at(-1), [3307, 9375, 0], 'in without a key');
  assert.equal(h.spawned.length, 2, 'his fight again');
  p.log.length = 0;
  fire(h.login, { player: p });
  assert.equal(varbit(p, 386), 1, 'the gate stays open after a relog');
  p.attrs.set('desert-treasure-i:torches', 0xf);
  fire(h.objectInteraction, { player: p, objectId: core.ObjectIdentifiers.BURNT_CHEST, handled: false });
  assert.equal(p.messages.at(-1), 'There is nothing inside the chest.', 'Wiki (Warm key): not reobtainable');
  assert.equal(p.items.get(I.WARM_KEY), 0);
  leaveFrom(h, p, [3305, 9375, 0]);
  p.attrs.set('desert-treasure-i:smoke-killed', 1);
  p.setLocation(3304, 9375, 0);
  fire(h.objectInteraction, { player: p, objectId: 6451, handled: false });
  assert.equal(h.spawned.length, 2, 'not again once he is dead');
});

test("Fareed's gate: an older save with Fareed dead counts as opened, with no key", () => {
  const h = harness();
  const p = makePlayer();
  h.quest.setStage(p, 11);
  p.attrs.set('desert-treasure-i:smoke-killed', 1);
  p.setLocation(3304, 9375, 0);
  fire(h.objectInteraction, { player: p, objectId: 6451, handled: false });
  assert.deepEqual(p.moves.at(-1), [3307, 9375, 0]);
  assert.equal(h.spawned.length, 0);
});

test('Kamil: raised past the central boulder, once; gone when the player leaves the path; the blocks wait for his death', () => {
  const h = harness();
  const p = makePlayer();
  h.quest.setStage(p, 11);
  enterAt(h, p, [2874, 3720, 0]);
  assert.equal(h.spawned.length, 0, 'not at the cave mouth');
  enterAt(h, p, [2860, 3757, 0]);
  assert.equal(p.messages.at(-1), 'You can feel an evil presence nearby...', 'Wiki: the message on entering his area');
  assert.equal(h.spawned.length, 0, 'capture 8335-8344: the message first, Kamil nine ticks on');
  runTicks(h, 9);
  assert.equal(h.spawned.length, 1);
  assert.equal(h.spawned[0].id, N.KAMIL);
  assert.deepEqual([h.spawned[0].x, h.spawned[0].y, h.spawned[0].z], [2856, 3756, 0]);
  assert.equal(h.spawned[0].owner, p);
  enterAt(h, p, [2855, 3765, 0]);
  assert.equal(h.spawned.length, 1, 'one Kamil per player');
  leaveFrom(h, p, [2840, 3805, 0]);
  assert.deepEqual(h.removed, [h.spawned[0]], 'up the ledge, off the path: he goes');
  assert.equal(h.events['any-npc']['Smash-ice']({ player: p, npc: { getId: () => 1969 }, npcId: 706 }), true);
  assert.equal(p.messages.at(-1), 'Nothing interesting happens.');
  fire(h.npcDeaths, { player: p, killer: p, npcId: N.KAMIL, npc: h.spawned[0] });
  enterAt(h, p, [2860, 3757, 0]);
  assert.equal(h.spawned.length, 1, 'not after his death');
  const block = { getId: () => 1969 };
  h.events['any-npc']['Smash-ice']({ player: p, npc: block, npcId: 706 });
  assert.deepEqual(p.attacked, [block], 'after his death a block can be fought');
  smashBlock(h, p, 1969);
  assert.equal(varbit(p, 380), 1, 'freed as its hitpoints go');
});

test('Damis: only with the ring, after the voice from the walls; his second form straight away once the first died', () => {
  const h = harness();
  const p = makePlayer();
  h.quest.setStage(p, 11);
  enterAt(h, p, [2737, 5081, 0]);
  assert.equal(h.spawned.length, 0, 'not seen without the ring');
  p.equipment.set(core.Equipment.RING_SLOT, new core.Item(I.RING_OF_VISIBILITY, 1));
  enterAt(h, p, [2737, 5081, 0]);
  assert.deepEqual(p.messages.slice(-3), ['A voice seems to come from the walls around you;',
    "'You... do not be... long in this... place...", "Turn... back now, or... prepare... to meet your... doom...'"]);
  assert.equal(h.spawned.length, 0, 'capture 3959-3971: twelve ticks between the voice and Damis');
  runTicks(h, 12);
  assert.equal(h.spawned.length, 1);
  assert.equal(h.spawned[0].id, N.DAMIS);
  assert.equal(h.spawned[0].owner, p);
  assert.ok(Math.abs(h.spawned[0].x - 2737) <= 2 && Math.abs(h.spawned[0].y - 5081) <= 2, 'beside the player (capture: two tiles west and south)');
  assert.deepEqual(h.spawned[0].said, ['You should... have listened to me!']);
  fire(h.npcBeforeDeaths, { npc: h.spawned[0], preventDeath: false });
  leaveFrom(h, p, [2737, 5081, 0]);
  enterAt(h, p, [2737, 5081, 0]);
  assert.equal(h.spawned.at(-1).id, N.DAMIS_2, 'Wiki: no need to fight the first form again');
  h.logout.forEach(handler => handler({ player: p }));
  assert.ok(h.removed.includes(h.spawned.at(-1)), 'gone at logout');
});

test("Dessous: a Dessous the player didn't raise is not credited", () => {
  const h = harness();
  const p = makePlayer();
  h.quest.setStage(p, 11);
  p.items.set(I.BLESSED_POT_4, 1);
  p.setLocation(3570, 3403, 0);
  fire(h.itemOnObject, { player: p, objectId: 6437, itemId: I.BLESSED_POT_4, handled: false });
  runTicks(h, 7);
  fire(h.npcDeaths, { player: p, killer: p, npcId: N.DESSOUS, npc: { getId: () => N.DESSOUS, getOwner: () => null } });
  assert.equal(p.attrs.get('desert-treasure-i:dessous-killed') ?? 0, 0, 'after the pour too');
  leaveFrom(h, p, [3562, 3406, 0]);
  assert.deepEqual(h.removed, [h.spawned[0]], 'leaving the graveyard ends the fight (Wiki: a new pot is needed)');
});

test('Malak: with a full inventory the Blood diamond lands at the player\'s feet', () => {
  const h = harness();
  const p = makePlayer();
  h.quest.setStage(p, 11);
  p.attrs.set('desert-treasure-i:dessous-killed', 1);
  p.setFull(true);
  assert.equal(variantOf(h, p, N.MALAK), 'blood-diamond-talking-to-malak-after-defeating-dessous');
  assert.deepEqual(p.dropped, [I.BLOOD_DIAMOND]);
  assert.ok(!p.messages.includes('Malak hands you the Diamond of Blood.'), 'no such message live');
});


// --- lost items, gates and zone edges ----------------------------------------------------------

/** Moves the player from one tile to another, firing the zone exits and entries crossed, as the engine does. */
function move(h, p, from, to) {
  h.zoneExit.filter(({ zone }) => inZone(zone, from) && !inZone(zone, to)).forEach(({ handler }) => handler({ player: p }));
  p.setLocation(...to);
  h.zoneEnter.filter(({ zone }) => inZone(zone, to) && !inZone(zone, from)).forEach(({ handler }) => handler({ player: p }));
}

test('Rasolo\'s in-quest "take another" line hands the ring over, at the feet with a full inventory, once', () => {
  const h = harness();
  const p = makePlayer();
  h.quest.setStage(p, 11);
  p.attrs.set('desert-treasure-i:rasolo', 3);
  const line = { player: p, npcId: N.RASOLO, text: 'Then by all means, take another. Only a foolish merchant would give away his only stock!' };
  p.setFull(true);
  fire(h.events['npc-dialogue:line'], { ...line });
  assert.deepEqual(p.dropped, [I.RING_OF_VISIBILITY], 'a full inventory: on the floor');
  p.setFull(false);
  p.items.set(I.RING_OF_VISIBILITY, 1);
  fire(h.events['npc-dialogue:line'], { ...line });
  assert.equal(p.items.get(I.RING_OF_VISIBILITY), 1, 'not while holding one');
  p.items.delete(I.RING_OF_VISIBILITY);
  h.quest.setStage(p, 15);
  fire(h.events['npc-dialogue:line'], { ...line });
  assert.equal(p.items.get(I.RING_OF_VISIBILITY) ?? 0, 0, 'after the quest his page hands it over by its own step (RdQo2r)');
  h.quest.setStage(p, 11);
  fire(h.events['npc-dialogue:line'], { ...line });
  assert.equal(p.items.get(I.RING_OF_VISIBILITY), 1);
});

test('the warm key on Fareed\'s gate raises Fareed, as Open with the key does', () => {
  const h = harness();
  const p = makePlayer();
  h.quest.setStage(p, 11);
  p.setLocation(3304, 9375, 0);
  p.items.set(I.WARM_KEY, 1);
  fire(h.itemOnObject, { player: p, objectId: 6451, itemId: I.WARM_KEY, handled: false });
  assert.deepEqual(p.moves.at(-1), [3307, 9375, 0]);
  assert.equal(p.items.get(I.WARM_KEY), 0);
  assert.equal(h.spawned.length, 1);
  assert.equal(h.spawned[0].id, N.FAREED);
  assert.equal(h.spawned[0].owner, p);
});

test('Damis stays while the player steps off his spawn row, and goes only when they run off', () => {
  const h = harness();
  const p = makePlayer();
  h.quest.setStage(p, 11);
  p.equipment.set(core.Equipment.RING_SLOT, new core.Item(I.RING_OF_VISIBILITY, 1));
  move(h, p, [2690, 5050, 0], [2737, 5081, 0]);
  runTicks(h, 12);
  assert.equal(h.spawned.length, 1);
  assert.ok(Math.abs(h.spawned[0].x - 2737) <= 2 && Math.abs(h.spawned[0].y - 5081) <= 2, 'beside the player');
  move(h, p, [2737, 5081, 0], [2737, 5079, 0]);
  assert.deepEqual(h.removed, [], 'one step south of his own row');
  move(h, p, [2737, 5079, 0], [2737, 5072, 0]);
  assert.deepEqual(h.removed, [], 'still close');
  move(h, p, [2737, 5072, 0], [2737, 5081, 0]);
  assert.equal(h.spawned.length, 1, 'back in: the same Damis, not a fresh one');
  move(h, p, [2737, 5081, 0], [2737, 5059, 0]);
  assert.deepEqual(h.removed, [h.spawned[0]], 'run off: he vanishes');
});

test('the burnt chest drops its key on the ground when the inventory is full', () => {
  const h = harness();
  const p = makePlayer();
  h.quest.setStage(p, 11);
  p.attrs.set('desert-treasure-i:torches', 0xf);
  p.setFull(true);
  fire(h.objectInteraction, { player: p, objectId: core.ObjectIdentifiers.BURNT_CHEST, handled: false });
  assert.equal(p.messages.at(-1), 'You open the chest and take a key.');
  assert.deepEqual(p.dropped, [I.WARM_KEY], 'Wiki: "If your inventory is full, the key will be dropped on the ground."');
  p.setFull(false);
  fire(h.objectInteraction, { player: p, objectId: core.ObjectIdentifiers.BURNT_CHEST, handled: false });
  assert.equal(p.items.get(I.WARM_KEY), 1, 'a dropped key not picked up can be taken again');
  fire(h.objectInteraction, { player: p, objectId: core.ObjectIdentifiers.BURNT_CHEST, handled: false });
  assert.equal(p.messages.at(-1), 'The chest is empty.');
});

// --- Quest Helper's view of the quest --------------------------------------------------------------

test("the sub-quest varbits Quest Helper reads follow the hunt, and are sent again at login", () => {
  const h = harness();
  const p = makePlayer();
  h.quest.setStage(p, 11);
  fire(h.npcDeaths, { player: p, killer: p, npcId: N.FAREED });
  assert.equal(varbit(p, 376), 1, 'fd_killed_firewarrior');
  assert.equal(varbit(p, 386), 1, 'fd_firewargate');
  fire(h.npcDeaths, { player: p, killer: p, npcId: N.KAMIL, npc: { getId: () => N.KAMIL } });
  assert.equal(varbit(p, 377), 1, 'fd_icewarrior_dead');
  variantOf(h, p, N.MALAK);
  assert.equal(varbit(p, 373), 1, 'fdvw_subquest: met, when the first talk opens');
  fire(h.events['npc-dialogue:choice'], { player: p, npcId: N.MALAK, option: 'How can I kill Dessous?' });
  assert.equal(varbit(p, 373), 2, 'fdvw_subquest: told how to kill Dessous');
  fire(h.events['npc-dialogue:choice'], { player: p, npcId: N.RASOLO, option: 'Ask about the Diamonds of Azzanadra' });
  fire(h.events['npc-dialogue:choice'], { player: p, npcId: N.RASOLO, option: 'Yes' });
  assert.equal(varbit(p, 383), 2, 'fd_shadowwarrior_quest: the bargain agreed');
  p.items.set(I.GILDED_CROSS, 1);
  variantOf(h, p, N.RASOLO);
  assert.equal(varbit(p, 383), 3, 'the ring given');
  fire(h.npcDeaths, { player: p, killer: p, npcId: N.DAMIS, npc: { getId: () => N.DAMIS } });
  assert.equal(varbit(p, 383), 4, "live: Damis' first form killed");

  const back = makePlayer();
  h.quest.setStage(back, 11);
  for (const [key, value] of [['smoke-killed', 1], ['rasolo', 3], ['shadow-killed', 1], ['chest-unlocked', 1],
    ['malak-met', 1], ['dessous-killed', 1], ['blood-claimed', 1]]) back.attrs.set(`desert-treasure-i:${key}`, value);
  back.log.length = 0;
  fire(h.login, { player: back });
  assert.deepEqual([376, 386, 383, 384, 373].map(id => varbit(back, id)), [1, 1, 5, 1, 4]);
});

test("the early stages take Quest Helper's values, and a save from the earlier numbering moves over once", () => {
  const h = harness();
  const old = makePlayer();
  h.quest.setStage(old, 3); // translation delivered, as the earlier numbering had it
  fire(h.login, { player: old });
  assert.equal(h.quest.getStage(old), 5);
  fire(h.login, { player: old });
  assert.equal(h.quest.getStage(old), 5, 'moved once only');

  const fresh = makePlayer();
  fire(h.events['npc-dialogue:hook'], { player: fresh, npcId: N.ASGARNIA_SMITH, hook: 'quest:desert-treasure-i:start', handled: false });
  assert.equal(h.quest.getStage(fresh), 1);
  fresh.items.set(I.ETCHINGS, 1);
  fire(h.events['npc-dialogue:condition'], { player: fresh, npcId: N.TERRY_BALANDO, text: 'If the player has the etchings.' });
  assert.equal(h.quest.getStage(fresh), 2);
  assert.equal(variantOf(h, fresh, N.TERRY_BALANDO), 'enchanting-the-mirrors-talking-to-terry-after-delivering-the-etchings');
  fire(h.login, { player: fresh });
  assert.equal(h.quest.getStage(fresh), 2, 'a quest started under these values is left alone');
});

test('the obelisks keep their diamonds after the login bootstrap rewrites varp 440', () => {
  const h = harness();
  const p = makePlayer();
  h.quest.setStage(p, 13);
  p.attrs.set('desert-treasure-i:stage-version', 1);
  p.attrs.set('desert-treasure-i:placed-mask', 15);
  p.log.length = 0;
  fire(h.events['player:bootstrap-complete'], { player: p });
  assert.deepEqual([387, 388, 389, 390].map(id => varbit(p, id)), [1, 1, 1, 1]);
});

test("Azzanadra's portal leads out of the pyramid once he is freed", () => {
  const h = harness();
  const p = makePlayer();
  h.quest.setStage(p, 14);
  const before = { player: p, objectId: 6550, handled: false };
  fire(h.objectInteraction, before);
  assert.equal(before.handled, false);
  assert.equal(p.moves.length, 0);
  h.quest.setStage(p, 15);
  const after = { player: p, objectId: 6550, handled: false };
  fire(h.objectInteraction, after);
  assert.equal(after.handled, true);
  assert.deepEqual(p.moves.at(-1), [3233, 2887, 0]);
});

// --- review of #7475 -------------------------------------------------------------------------------

test('Damis: a ring of visibility put on inside his area shows him (Wiki: re-equipping the ring)', () => {
  const h = harness();
  const p = makePlayer();
  h.quest.setStage(p, 11);
  enterAt(h, p, [2737, 5081, 0]);
  assert.equal(h.spawned.length, 0);
  p.equipment.set(core.Equipment.RING_SLOT, new core.Item(I.RING_OF_VISIBILITY, 1));
  fire(h.events['equipment:changed'], { player: p, equipped: true, itemId: I.RING_OF_VISIBILITY });
  fire(h.events['equipment:changed'], { player: p });
  runTicks(h, 12);
  assert.equal(h.spawned.length, 1, 'one Damis');
  assert.equal(h.spawned[0].id, N.DAMIS);
  const outside = makePlayer();
  h.quest.setStage(outside, 11);
  outside.setLocation(2547, 3422, 0);
  outside.equipment.set(core.Equipment.RING_SLOT, new core.Item(I.RING_OF_VISIBILITY, 1));
  fire(h.events['equipment:changed'], { player: outside, equipped: true, itemId: I.RING_OF_VISIBILITY });
  assert.equal(h.spawned.length, 1, 'not outside his area');
});

test('the mirrors stay after the quest (Wiki: Eblis is at the mystical mirrors after it)', () => {
  const h = harness();
  const p = makePlayer();
  h.quest.setStage(p, 15);
  p.attrs.set('desert-treasure-i:stage-version', 1);
  fire(h.login, { player: p });
  assert.equal(varbit(p, 392), 1);
});

test('stage 12 comes with the fourth diamond earned, not the first placed', () => {
  const h = harness();
  const p = makePlayer();
  h.quest.setStage(p, 11);
  p.attrs.set('desert-treasure-i:stage-version', 1);
  p.items.set(I.SMOKE_DIAMOND, 1);
  fire(h.itemOnObject, { player: p, objectId: 6485, itemId: I.SMOKE_DIAMOND, handled: false });
  assert.equal(p.items.get(I.SMOKE_DIAMOND), 0, 'placed');
  assert.equal(h.quest.getStage(p), 11, 'three still to earn');
  fire(h.npcDeaths, { player: p, killer: p, npcId: N.FAREED });
  fire(h.npcDeaths, { player: p, killer: p, npcId: N.DAMIS_2, npc: { getId: () => N.DAMIS_2, getLocation: () => new core.Location(2740, 5110, 0) } });
  p.attrs.set('desert-treasure-i:dessous-killed', 1);
  variantOf(h, p, N.MALAK);
  assert.equal(h.quest.getStage(p), 11, 'the Ice diamond still to come');
  p.attrs.set('desert-treasure-i:ice-parents', 3);
  playParentsTalk(h, p);
  assert.equal(h.quest.getStage(p), 12, 'live: 358 goes 11 -> 12 as the fourth is handed over');
  runTicks(h, 1);
  assert.ok(said(p, 'I should make sure I have all four diamonds with me before speaking to Eblis again.'),
    'capture tick 8884: a chatbox line of the player, not a game message');

  // An older save holding all four at stage 11 moves at login.
  const old = makePlayer();
  h.quest.setStage(old, 11);
  old.attrs.set('desert-treasure-i:stage-version', 1);
  for (const key of ['smoke-killed', 'shadow-killed', 'blood-claimed', 'ice-diamond-given']) old.attrs.set(`desert-treasure-i:${key}`, 1);
  fire(h.login, { player: old });
  assert.equal(h.quest.getStage(old), 12);
});

// --- the units (plugins/quests/dt1) ------------------------------------------------------------

/** The units' api: real core, with tasks run by runTicks and spawns recorded. */
function unitApi() {
  const tasks = [];
  const spawned = [];
  const api = {
    core: {
      ...core,
      TaskManager: { submit: task => { task.setRunning(true); tasks.push(task); } },
      WeaponInterfaceManager: { assign: noop },
      RegionManager: { canMove: () => true },
    },
    spawnNpc: definition => {
      const npc = { ...definition, getId: () => definition.id, getOwner: () => definition.owner,
        getLocation: () => new core.Location(definition.x, definition.y, definition.z), attacked: [], said: [], override: null,
        forceChat: text => npc.said.push(text), setCombatOverride: override => { npc.override = override; },
        getCombat: () => ({ attack: target => npc.attacked.push(target) }) };
      spawned.push(npc);
      return npc;
    },
    removeNpc: noop,
  };
  return { api, tasks, spawned };
}

/** makePlayer, with equipment that can be changed, the worn-bonus cache and the skills Damis drains. */
function unitPlayer() {
  const p = makePlayer();
  const prayer = { level: 70 };
  p.getEquipment = () => ({
    get: slot => p.equipment.get(slot) ?? null,
    set: (slot, item) => (item.getId() > 0 ? p.equipment.set(slot, item) : p.equipment.delete(slot)),
    getItems: () => Array.from({ length: 14 }, (_, slot) => p.equipment.get(slot) ?? null),
    refreshItems: noop,
  });
  // The real bonus cache; no equipment-stats or bank panel is open (WeaponInterfaceManager is stubbed).
  const bonuses = new core.BonusManager();
  p.getBonusManager = () => bonuses;
  p.getUpdateFlag = () => ({ flag: noop });
  p.getHitpoints = () => 50;
  p.prayer = prayer;
  p.getSkillManager = () => ({
    getCurrentLevel: () => prayer.level,
    decreaseCurrentLevel: (_skill, amount) => { prayer.level -= amount; },
  });
  return p;
}

const stageAt = stage => ({ getStage: () => stage });
const spellHit = key => ({ getSpellContext: () => ({ spell: core.CombatSpells[key] }), getSpell: () => null });
/** Whether a boss's rule turns the hit away as it is rolled (onNpcImmune). */
const immuneTo = (rule, npc, hit) => {
  const event = { npc, hit, combatType: core.CombatType.MAGIC, immune: false };
  rule(event);
  return event.immune;
};

test('Smoke Dungeon torches burn out 500 ticks after lighting, waiting for an open chat (capture ticks 2573-3300)', () => {
  const { api, tasks } = unitApi();
  const unit = require('../plugins/quests/dt1/SmokeDungeon.DesertTreasureI')(api, {
    quest: stageAt(11), stageHunt: 11, stageComplete: 15, torchIds: [6405, 6407, 6409, 6411], torchVarbitFirst: 360, torchAttribute: 'dt1-torches',
  });
  const p = unitPlayer();
  let chatting = false;
  p.hasBlockingInterface = () => chatting;
  p.attrs.set('dt1-torches', 0b0011);
  unit.torchLit(p, 0);
  unit.torchLit(p, 1);
  runTicks({ tasks }, 499);
  assert.equal(p.messages.length, 0);
  chatting = true;
  runTicks({ tasks }, 5);
  assert.equal(p.messages.length, 0, 'not while a chat is open');
  chatting = false;
  runTicks({ tasks }, 1);
  assert.deepEqual(p.messages, ['The North-east torch burns out...', 'The South-east torch burns out...']);
  assert.equal(p.attrs.get('dt1-torches'), 0);
  assert.equal(varbit(p, 360), 0);
});

test('the smoke never takes the player below 1 hitpoint, even with other damage landing that tick', () => {
  const { api } = unitApi();
  const unit = require('../plugins/quests/dt1/SmokeDungeon.DesertTreasureI')(api, {
    quest: stageAt(11), stageHunt: 11, stageComplete: 15, torchIds: [], torchVarbitFirst: 360, torchAttribute: 'dt1-torches',
  });
  const p = unitPlayer();
  let hitpoints = 15;
  p.getHitpoints = () => hitpoints;
  const queued = [];
  p.getCombat = () => ({ getHitQueue: () => ({ addPendingDamage: list => queued.push(...list) }) });
  unit.choke(p);
  assert.equal(queued.length, 1);
  assert.equal(queued[0].getDamage(), 14, 'queued: down to 1 at most');
  hitpoints -= 3; // another hit lands first on the same tick
  unit.smokeLands({ target: p, hit: queued[0] });
  assert.equal(queued[0].getDamage(), 11, 'capped as it lands: the player is left on 1');
  const other = new core.HitDamage(20, core.HitMask.RED);
  unit.smokeLands({ target: p, hit: other });
  assert.equal(other.getDamage(), 20, "other damage is not the smoke's to cap");
});

test('Fareed: only water spells hurt him; a hit from beside him without ice gloves drops the weapon', () => {
  const { api } = unitApi();
  const unit = require('../plugins/quests/dt1/SmokeDungeon.DesertTreasureI')(api, {
    quest: stageAt(11), stageHunt: 11, stageComplete: 15, torchIds: [], torchVarbitFirst: 360, torchAttribute: 'dt1-torches',
  });
  const fareed = { getId: () => N.FAREED, getLocation: () => new core.Location(3315, 9376, 0) };
  assert.equal(immuneTo(unit.fareedMagic, fareed, spellHit('FIRE_BOLT')), true);
  assert.equal(immuneTo(unit.fareedMagic, fareed, spellHit('WATER_BOLT')), false);

  const p = unitPlayer();
  p.setLocation(3316, 9376, 0);
  p.equipment.set(core.Equipment.WEAPON_SLOT, new core.Item(I.RUNE_SCIMITAR, 1));
  p.equipment.set(core.Equipment.HANDS_SLOT, new core.Item(I.ICE_GLOVES, 1));
  unit.fareedHeat({ attacker: p, target: fareed });
  assert.ok(p.equipment.has(core.Equipment.WEAPON_SLOT), 'ice gloves keep it');
  p.equipment.set(core.Equipment.HANDS_SLOT, new core.Item(I.SMITHS_GLOVES_I_, 1));
  unit.fareedHeat({ attacker: p, target: fareed });
  assert.ok(p.equipment.has(core.Equipment.WEAPON_SLOT), 'so do Smiths gloves (i) (Wiki, Desert Treasure I)');
  p.equipment.delete(core.Equipment.HANDS_SLOT);
  p.setLocation(3320, 9376, 0);
  unit.fareedHeat({ attacker: p, target: fareed });
  assert.ok(p.equipment.has(core.Equipment.WEAPON_SLOT), 'from range, kept');
  p.setLocation(3316, 9376, 0);
  unit.fareedHeat({ attacker: p, target: fareed });
  assert.ok(!p.equipment.has(core.Equipment.WEAPON_SLOT));
  assert.equal(p.items.get(I.RUNE_SCIMITAR), 1);
  assert.equal(p.messages.at(-1), 'The heat from the warrior causes you to drop your weapon.');
});

test('Kamil takes only fire magic; Damis drains 5% + 1 of prayer from beside the player', () => {
  const { api } = unitApi();
  const unit = require('../plugins/quests/dt1/Bosses.DesertTreasureI')(api);
  const kamil = { getId: () => N.KAMIL };
  assert.equal(immuneTo(unit.kamilMagic, kamil, spellHit('WATER_BOLT')), true);
  assert.equal(immuneTo(unit.kamilMagic, kamil, spellHit('FIRE_SURGE')), false);

  const p = unitPlayer();
  p.setLocation(2740, 5110, 0);
  const damis = { getId: () => N.DAMIS_2, getLocation: () => new core.Location(2741, 5110, 0) };
  unit.damisTick(p, damis);
  assert.equal(p.prayer.level, 70 - 4, 'floor(70 * 0.05) + 1');
  p.prayer.level = 1;
  unit.damisTick(p, damis);
  assert.equal(p.prayer.level, 0);
});

test("Damis' second form drains Prayer every tick he stands beside the player (capture ticks 4027-4048)", () => {
  const { api, tasks } = unitApi();
  const unit = require('../plugins/quests/dt1/Bosses.DesertTreasureI')(api);
  const p = unitPlayer();
  p.setLocation(2740, 5110, 0);
  p.prayer.level = 37;
  let damisAt = new core.Location(2741, 5110, 0);
  let alive = true;
  const damis = { getId: () => N.DAMIS_2, getLocation: () => damisAt, isRegistered: () => alive, isDyingFunction: () => false };
  unit.startDamisDrain(p, damis);
  const seen = [];
  for (let tick = 0; tick < 5; tick++) {
    runTicks({ tasks }, 1);
    seen.push(p.prayer.level);
  }
  assert.deepEqual(seen, [35, 33, 31, 29, 27], 'the capture: 37, 35, 33, 31, 29... a drain on every tick, not per hit');
  damisAt = new core.Location(2745, 5110, 0);
  runTicks({ tasks }, 3);
  assert.equal(p.prayer.level, 27, 'safespotted: no drain out of melee distance');
  damisAt = new core.Location(2741, 5110, 0);
  alive = false;
  runTicks({ tasks }, 3);
  assert.equal(p.prayer.level, 27, 'gone: the drain stops');
  assert.ok(tasks.every(task => !task.isRunning()));
});

test('spiked boots go on only on the Ice Path, and come off once off it (capture ticks 7715-8888)', () => {
  const { api, tasks } = unitApi();
  const unit = require('../plugins/quests/dt1/IcePath.DesertTreasureI')(api);
  const p = unitPlayer();
  const boots = new core.Item(I.SPIKED_BOOTS, 1);
  p.setLocation(2862, 3758, 0);
  const refused = { player: p, item: boots, allow: null };
  unit.canWearBoots(refused);
  assert.equal(refused.allow, false);
  assert.equal(p.messages.at(-1), "Trying to walk in those would be difficult. I'll carry them for now.");
  p.setLocation(2838, 3805, 0);
  const allowed = { player: p, item: boots, allow: null };
  unit.canWearBoots(allowed);
  assert.equal(allowed.allow, null);

  p.equipment.set(core.Equipment.FEET_SLOT, boots);
  p.setLocation(2835, 3740, 0);
  unit.checkBoots({ player: p });
  runTicks({ tasks }, 1);
  assert.ok(!p.equipment.has(core.Equipment.FEET_SLOT));
  assert.equal(p.items.get(I.SPIKED_BOOTS), 1);
  assert.equal(p.messages.at(-1), 'You remove your spiked boots.');
});

test("forced removals (Fareed's heat, spiked boots off the path) recalculate the worn bonuses with the panels shut", () => {
  const { api, tasks } = unitApi();
  const smoke = require('../plugins/quests/dt1/SmokeDungeon.DesertTreasureI')(api, {
    quest: stageAt(11), stageHunt: 11, stageComplete: 15, torchIds: [], torchVarbitFirst: 360, torchAttribute: 'dt1-torches',
  });
  const icePath = require('../plugins/quests/dt1/IcePath.DesertTreasureI')(api);
  const p = unitPlayer();
  p.equipment.set(core.Equipment.WEAPON_SLOT, new core.Item(I.RUNE_SCIMITAR, 1));
  p.equipment.set(core.Equipment.FEET_SLOT, new core.Item(I.SPIKED_BOOTS, 1));
  core.BonusManager.update(p);
  assert.equal(p.getBonusManager().getAttackBonus()[core.BonusManager.ATTACK_SLASH], 45, 'rune scimitar');
  assert.equal(p.getBonusManager().getOtherBonus()[0], 44 + 2, 'scimitar and boots strength');

  p.setLocation(3316, 9376, 0);
  smoke.fareedHeat({ attacker: p, target: { getId: () => N.FAREED, getLocation: () => new core.Location(3315, 9376, 0) } });
  assert.ok(!p.equipment.has(core.Equipment.WEAPON_SLOT));
  assert.equal(p.getBonusManager().getAttackBonus()[core.BonusManager.ATTACK_SLASH], 0, 'the dropped weapon no longer counts');
  assert.equal(p.getBonusManager().getOtherBonus()[0], 2, 'the boots still do');

  p.setLocation(2835, 3740, 0);
  icePath.checkBoots({ player: p });
  runTicks({ tasks }, 1);
  assert.ok(!p.equipment.has(core.Equipment.FEET_SLOT));
  assert.deepEqual(p.getBonusManager().getDefenceBonus(), [0, 0, 0, 0, 0], "the boots' defence is gone");
  assert.equal(p.getBonusManager().getOtherBonus()[0], 0);
});

/** The Stranger unit with a set melee max hit for the player (DamageFormulas needs a real Player). */
function strangerUnit(playerMaxHit = 30) {
  const harnessed = unitApi();
  harnessed.api.core.DamageFormulas = { calculateMaxMeleeHit: () => playerMaxHit };
  const unit = require('../plugins/quests/dt1/Stranger.DesertTreasureI')(harnessed.api, {
    quest: stageAt(11), stageHunt: 11, stageComplete: 15, inBossArea: () => false,
    diamonds: { blood: I.BLOOD_DIAMOND, ice: I.ICE_DIAMOND, smoke: I.SMOKE_DIAMOND, shadow: I.SHADOW_DIAMOND },
  });
  return { ...harnessed, unit };
}

test('the Stranger comes for a player still carrying a diamond, and not after it is banked', () => {
  const { unit, tasks, spawned } = strangerUnit();
  const p = unitPlayer();
  p.setLocation(2830, 3740, 0);
  p.items.set(I.ICE_DIAMOND, 1);
  assert.equal(unit.arm(p, 'fareed', () => 0), 150);
  runTicks({ tasks }, 149);
  assert.equal(spawned.length, 0);
  runTicks({ tasks }, 2);
  assert.equal(spawned.length, 1);
  assert.equal(spawned[0].id, N.STRANGER);
  assert.equal(spawned[0].owner, p);
  assert.deepEqual(spawned[0].attacked, [p]);

  const banked = unitPlayer();
  banked.setLocation(2830, 3740, 0);
  unit.arm(banked, 'dessous', () => 0);
  runTicks({ tasks }, 160);
  assert.equal(spawned.length, 1, 'no diamond carried: he does not come');
});

test("the Stranger says the line for the diamond carried (capture tick 3142: the Smoke diamond's, 200 ticks after it)", () => {
  const { unit, tasks, spawned } = strangerUnit();
  const p = unitPlayer();
  p.setLocation(2555, 3407, 0);
  p.items.set(I.SMOKE_DIAMOND, 1);
  p.items.set(I.BLOOD_DIAMOND, 1);
  assert.equal(unit.arm(p, 'fareed', () => 0.99), 200, 'the top of 1.5-2 minutes, as the capture');
  runTicks({ tasks }, 200);
  assert.deepEqual(spawned[0].said, ['Hand over the Diamond of Smoke, or suffer!'], "Fareed's timer: the Smoke diamond's line");
  const q = unitPlayer();
  q.setLocation(2555, 3407, 0);
  q.items.set(I.SHADOW_DIAMOND, 1);
  unit.arm(q, 'mirrors', () => 0);
  runTicks({ tasks }, 500);
  assert.deepEqual(spawned[1].said, ['The Diamond of Shadow is not yours to take!'], 'otherwise the one carried');
});

test('the Stranger, killed, never comes again: the flag is saved and the running attempts stop', () => {
  const { unit, tasks, spawned } = strangerUnit();
  const p = unitPlayer();
  p.setLocation(2830, 3740, 0);
  p.items.set(I.ICE_DIAMOND, 1);
  unit.arm(p, 'fareed', () => 0);
  unit.arm(p, 'ice', () => 0);
  runTicks({ tasks }, 150);
  assert.equal(spawned.length, 1);
  unit.strangerDied({ npc: spawned[0], npcId: N.STRANGER });
  assert.equal(p.attrs.get(unit.KILLED_ATTRIBUTE), 1);
  runTicks({ tasks }, 600);
  assert.equal(spawned.length, 1, 'the ice attempt was stopped');
  assert.equal(unit.arm(p, 'kamil', () => 0), null, 'and no new one starts');
  assert.ok(said(p, 'I wonder what that was all about?'));
});

test('a Stranger attempt blocked when due is dropped, not kept for later (Wiki: "he will not spawn at all for that diamond")', () => {
  const { unit, tasks, spawned } = strangerUnit();
  const p = unitPlayer();
  p.items.set(I.SMOKE_DIAMOND, 1);
  p.setLocation(3210, 9380, 0); // underground
  unit.arm(p, 'fareed', () => 0);
  runTicks({ tasks }, 150);
  assert.equal(spawned.length, 0);
  p.setLocation(3310, 2961, 0); // back on the surface
  runTicks({ tasks }, 300);
  assert.equal(spawned.length, 0);
});

test('Stranger attempts run side by side: a new timer does not replace one already running', () => {
  const { unit, tasks, spawned } = strangerUnit();
  const p = unitPlayer();
  p.setLocation(2830, 3740, 0);
  p.items.set(I.SMOKE_DIAMOND, 1);
  unit.arm(p, 'fareed', () => 0); // due at 150
  runTicks({ tasks }, 100);
  unit.arm(p, 'mirrors', () => 0); // due 500 later
  runTicks({ tasks }, 50);
  assert.equal(spawned.length, 1, "Fareed's attempt still came");
  runTicks({ tasks }, 450);
  assert.equal(spawned.length, 2, 'a second Stranger while the first is out (the Wiki gallery)');
  assert.equal(unit.strangersOf(p).length, 2);
});

test('the Stranger stays when the player leaves (capture: still there at 3723 after a teleport at 3307), and goes at logout', () => {
  const { api, unit, tasks, spawned } = strangerUnit();
  const removed = [];
  api.removeNpc = npc => removed.push(npc);
  const p = unitPlayer();
  p.setLocation(2830, 3740, 0);
  p.items.set(I.SMOKE_DIAMOND, 1);
  unit.arm(p, 'fareed', () => 0);
  runTicks({ tasks }, 150);
  p.setLocation(3213, 3424, 0); // Varrock
  assert.equal(typeof unit.followStranger, 'undefined', 'no leash');
  assert.deepEqual(unit.strangersOf(p), [spawned[0]]);
  unit.forget({ player: p });
  assert.deepEqual(removed, [spawned[0]]);
});

test("the Stranger's max hit is 115% of the player's own (Wiki), set before each of his hits", () => {
  const { unit, tasks, spawned } = strangerUnit(30);
  const p = unitPlayer();
  p.setLocation(2830, 3740, 0);
  p.items.set(I.SMOKE_DIAMOND, 1);
  assert.equal(unit.strangerMaxHit(p), 34, 'floor(30 * 1.15)');
  unit.arm(p, 'fareed', () => 0);
  runTicks({ tasks }, 150);
  assert.equal(spawned[0].override.maxHit, 34, 'set as he appears');
  const npcDefinition = core.NpcDefinition.forId(N.STRANGER);
  assert.ok(npcDefinition.getMaxHit() <= 1, 'the definition alone gives him 1 (no numeric max hit in the data)');
  spawned[0].override = null;
  unit.strangerAttacks({ attacker: spawned[0], target: p });
  assert.equal(spawned[0].override.maxHit, 34);
  const other = { getId: () => N.FAREED, setCombatOverride: () => assert.fail('not his') };
  unit.strangerAttacks({ attacker: other, target: p });
});

test('the sarcophagi: "You search the sarcophagus...", then four ticks on, nothing (capture ticks 9500-9528)', () => {
  const h = harness();
  const p = makePlayer();
  for (const objectId of [6512, 6513, 6514]) {
    const event = { player: p, objectId, handled: false };
    fire(h.objectInteraction, event);
    assert.equal(event.handled, true);
    assert.equal(p.messages.at(-1), 'You search the sarcophagus...');
    runTicks(h, 4);
    assert.equal(p.messages.at(-1), "You don't find anything interesting.");
  }
});

test('the sarcophagi after the quest: "It seems like someone has already looted this Sarcophagus..." (rsprox-3017 t2490)', () => {
  const h = harness();
  const p = makePlayer();
  h.quest.setStage(p, 15);
  for (const objectId of [6512, 6513, 6514, 6515]) {
    const event = { player: p, objectId, handled: false };
    fire(h.objectInteraction, event);
    assert.equal(event.handled, true);
    assert.equal(p.messages.at(-1), 'It seems like someone has already looted this Sarcophagus...');
  }
});

test('Asgarnia Smith\'s "Read book" opens the Translation Primer and keeps the translation', () => {
  const book = require('../plugins/items/data/reading-books.json').Translation;
  assert.equal(book.title, 'Translation Primer');
  assert.equal(book.spreads.length, 4);
  assert.equal(book.spreads[0][0][0], 'This is a rough translation of');
  assert.equal(core.ItemDefinition.forId(I.TRANSLATION).getName(), 'Translation');
});

test('completion: the scroll holds the last line; closing it brings the Ancient Magicks (capture ticks 9953-9959)', () => {
  const h = harness();
  const p = makePlayer();
  h.quest.setStage(p, 14);
  const complete = { player: p, npcId: N.AZZANADRA, stepId: 'y8-TJV', handled: false };
  fire(h.events['npc-dialogue:action'], complete);
  assert.equal(complete.handled, true);
  assert.equal(complete.end, true, 'the chat ends, so the scroll can open');
  assert.equal(h.quest.getStage(p), 15);
  assert.ok(!said(p, "I should go and let Eblis know what's happened here..."), 'the player line waits');
  runTicks(h, 1);
  assert.equal(runtime.completionScrollKey(p), 'desert_treasure_i', 'the scroll opened on the hand-in tick');
  fire(h.events['interface:closed'], { player: p, interfaceId: 153 });
  assert.equal(p.book, 'ancient');
  assert.equal(p.messages.at(-1), 'A strange wisdom has filled your mind...');
  assert.ok(said(p, "I should go and let Eblis know what's happened here..."));
  fire(h.events['quest:completed-scroll-closed'], { player: p });
  assert.equal(p.messages.filter(text => text.startsWith('A strange wisdom')).length, 1, 'once');
});

test("completion without a scroll (a quest pack) waits for none: another quest's scroll closing keeps the spellbook", () => {
  const h = harness();
  const p = makePlayer();
  h.quest.setStage(p, 14);
  assert.equal(h.quest.complete(p, { experience: false, scroll: false, announce: false }), true);
  assert.equal(h.quest.getStage(p), 15);
  // Another quest's scroll, opened and closed both ways.
  const otherApi = new Proxy({ core: { ...core, TaskManager: { submit: task => { task.setRunning(true); h.tasks.push(task); } } } },
    { get: (target, key) => target[key] ?? noop });
  const other = runtime.registerQuest(otherApi, { key: 'dt1_parity_other', name: 'Another Quest', questPoints: 1 });
  other.announceCompletion(p, { announce: false });
  runTicks(h, 1);
  assert.equal(runtime.completionScrollKey(p), other.key, "the other quest's scroll is the one open");
  fire(h.events['quest:completed-scroll-closed'], { player: p, key: other.key });
  fire(h.events['interface:closed'], { player: p, interfaceId: 153 });
  assert.equal(p.book, undefined, 'the spellbook is left alone');
  assert.ok(!p.messages.some(text => text.startsWith('A strange wisdom')));
});

test('"Read book" closes only the chat: the book stays up and the translation stays with the player (capture ticks 464-475)', () => {
  const h = harness();
  const p = makePlayer();
  h.quest.setStage(p, 4);
  p.items.set(I.TRANSLATION, 1);
  const read = { player: p, npcId: N.ASGARNIA_SMITH, stepId: 'PGjjqb', handled: false };
  fire(h.events['npc-dialogue:action'], read);
  assert.equal(read.handled, true);
  assert.equal(typeof read.wait, 'function', 'no closing step that would shut the book');
  read.wait(() => {});
  assert.ok(p.log.some(row => row.includes('Translation Primer')), 'the Translation Primer opens');
  assert.equal(p.items.get(I.TRANSLATION), 1);
  assert.equal(h.quest.getStage(p), 4);
});
