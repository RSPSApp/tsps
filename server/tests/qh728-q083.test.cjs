// From server/: node --test tests/qh728-q083.test.cjs (after yarn build).
// Focused A Night at the Theatre contracts: the canonical completion wire,
// helper-leg stage edges, the two dialogue-line gates, registered item/object
// handlers, lamp rewards/reclaim, and login replay. Fixture stages and supplies
// are labelled; no natural playthrough is claimed.
const assert = require('node:assert/strict');
const { test, before } = require('node:test');
const path = require('node:path');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
const { PluginManager } = require('../dist/plugins/PluginManager');
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { NpcDefinitionLoader } = require('../dist/game/definition/loader/impl/NpcDefinitionLoader');
const runtime = require('../plugins/quests/QuestRuntime');
const core = PluginManager.getCoreApi();
const dialogues = require('../data/definitions/npc-dialogues.json');
const noop = () => {};
/** The quest the harness registered last, so the emitted lines can be read against its stage. */
let questRef = null;

const PAGE = 'A Night at the Theatre';
const WIRE = 12276;
const VARP = 3055;
const STRANGER = core.NpcIdentifiers.MYSTERIOUS_STRANGER;
const DAER = core.NpcIdentifiers.DAER_KRAND;
const NATURE = core.NpcIdentifiers.NATURE_SPIRIT;
const I = core.ItemIdentifiers;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  new NpcDefinitionLoader().load();
});

function makePlayer() {
  const attrs = new Map();
  const items = new Map();
  const bank = new Map();
  const equipment = [];
  const messages = [];
  const moves = [];
  const log = [];
  const xp = new Map();
  let full = false;
  let location = new core.Location(0, 0, 0);
  let area = null;
  const inventory = {
    getAmount: id => items.get(id) ?? 0,
    contains: id => (items.get(id) ?? 0) > 0,
    adds: (id, amount = 1) => {
      if (!items.has(id) && inventory.getFreeSlots() <= 0) {
        messages.push('Not enough space in your inventory.');
        return false;
      }
      items.set(id, (items.get(id) ?? 0) + amount);
      return true;
    },
    deleteNumber: (id, amount = 1) => {
      const left = (items.get(id) ?? 0) - amount;
      if (left <= 0) items.delete(id); else items.set(id, left);
      return true;
    },
    getFreeSlots: () => (full ? 0 : Math.max(0, 28 - [...items.values()].filter(amount => amount > 0).length)),
    isFull: () => full || inventory.getFreeSlots() <= 0,
    getItems: () => [...items].map(([id, amount]) => ({ getId: () => id, getAmount: () => amount })),
  };
  const sender = new Proxy({}, { get: (_target, prop) => (...args) => { log.push([String(prop), ...args]); return sender; } });
  const player = {
    attrs, items, bank, equipment, messages, moves, log, xp,
    setFull(value) { full = value; },
    setLocation(x, y, z = 0) { location = new core.Location(x, y, z); },
    getAttribute: key => attrs.get(key),
    setAttribute: (key, value) => attrs.set(key, value),
    getInventory: () => inventory,
    getBank: () => ({ getAmount: id => bank.get(id) ?? 0 }),
    getEquipment: () => ({ getItems: () => equipment, contains: id => equipment.some(item => item.getId() === id) }),
    getSkillManager: () => ({
      getExperience: skill => xp.get(skill) ?? 0,
      addExperience: (skill, amount) => { xp.set(skill, (xp.get(skill) ?? 0) + amount); return amount; },
    }),
    getUsername: () => 'q083-test', getDisplayName: () => 'q083-test',
    getPrivateArea: () => area,
    getArea: () => area,
    setArea: next => { area = next; },
    getIndex: () => 1,
    isPlayer: () => true,
    getAsPlayer: () => player,
    getPacketSender: () => sender,
    // Chains are recorded: `chatText` lists their text, `runChains` plays their scripted steps.
    chains: [],
    getDialogueManager: () => ({ isActive: () => false, getCurrent: () => null, startDialogues: builder => player.chains.push(builder), handleResume: noop, reset: noop }),
    getMovementQueue: () => ({ reset() { return this; }, setBlockMovement: noop }),
    getLocation: () => location,
    moveTo: next => { location = next; moves.push([next.getX(), next.getY(), next.getZ()]); },
    performAnimation: noop,
    sendMessage: text => messages.push(text),
    isRegistered: () => true,
  };
  return player;
}

function harness(options = {}) {
  const events = {}, conditions = [], itemActions = [], npcDeaths = [];
  const objectInteractions = [], npcInteractions = [], itemOnObject = [];
  const state = { tasteOfHope: options.tasteOfHope ?? true, axe: options.axe ?? true, raidComplete: options.raidComplete ?? false, challenge: null, xpReward: null, spoken: [], emitted: [], prompts: [], tasks: [], shops: [] };
  const testCore = { ...core,
    ObjectManager: { register: noop },
    // The quest opens the Stranger's crystal shop a tick after the chatbox closes.
    TaskManager: { submit: task => state.tasks.push(task) },
    CountdownTask: class { constructor(player, delay, callback) { this.player = player; this.delay = delay; this.callback = callback; } },
    ShopManager: { open: (player, shopId) => { state.shops.push(shopId); return true; } },
    // The stepping-stone hops: recorded, and the stand-in player moved to the landing tile.
    ForceMovementTask: class { constructor(player, ticks, movement) { state.hops = (state.hops ?? 0) + 1; this.callback = () => this.execute(); this.execute = () => player.moveTo(movement.getStart?.().transform?.(movement.getEnd().getX(), 0, 0) ?? player.getLocation()); } },
  };
  const emit = (key, event) => {
    const handlers = events[key] ?? [];
    if (key === 'quest:is-complete' && event?.key === 'taste_of_hope') event.complete = state.tasteOfHope;
    // The quest's raid query: a real provider (the Theatre of Blood plugin) answers it
    // when one is registered; the fake stand-in only fills in when there is none.
    if (key === 'tob:has-completion' && handlers.length === 0) event.complete = state.raidComplete;
    if (key === 'woodcutting:axe' && state.axe && !event.axe) event.axe = { id: 1 };
    if (key === 'hespori:quest-challenge') state.challenge = event;
    if (key === 'xpreward:open') state.xpReward = event;
    if (key === 'npc-dialogue:line') state.spoken.push({ text: event.text, stage: questRef ? questRef.getStage(event.player) : 0 });
    state.emitted.push(key);
    handlers.forEach(handler => handler(event));
  };
  const api = new Proxy({
    core: testCore,
    persistAttribute: noop,
    // The transcript runner asks for a menu: the test takes the first option.
    sendMultiChatboxPrompt: (player, title, ...pairs) => {
      const labels = pairs.filter((_, index) => index % 2 === 0);
      state.prompts.push({ player, title, labels });
      const wanted = labels.findIndex(label => state.menuChoice && state.menuChoice.test(label));
      const choice = wanted < 0 ? 0 : wanted;
      pairs[choice * 2 + 1]?.(player);
      return true;
    },
    onNpcInteraction: (name, handlers) => Object.entries(handlers).forEach(([option, handler]) => npcInteractions.push({ name, option, handler })),
    onObjectInteraction: (name, handlers) => {
      // A plugin may register a raw handler instead of a named object.
      if (typeof name === 'function') { objectInteractions.push({ name: 'handler', option: null, handler: name }); return; }
      Object.entries(handlers ?? {}).forEach(([option, handler]) => objectInteractions.push({ name, option, handler }));
    },
    onObjectRoute: handler => { state.route = handler; },
    onItemOnObject: (itemName, objectName, handler) => itemOnObject.push({ itemName, objectName, handler }),
    onItemAction: handler => itemActions.push(handler),
    onNpcDeath: handler => npcDeaths.push(handler),
    onNpcDialogueCondition: handler => conditions.push(handler),
    onPlayerLogin: noop,
    onInterfaceActionButton: noop,
    onCustomEvent: (key, handler) => (events[key] ??= []).push(handler),
    emitCustomEvent: emit,
  }, { get: (target, key) => target[key] ?? noop });
  require('../plugins/quests/quests/ANightAtTheTheatre.Quest')(api);
  const quest = runtime.getRegisteredQuests().at(-1);
  questRef = quest;
  // The normal-mode Theatre of Blood plugin, when asked for, brings its own
  // completion count and its own answer to the quest's raid query.
  if (options.rewards) require('../plugins/minigames/tob/Stats.TheatreOfBlood')(api);
  const npc = (npcId, x = 3673, y = 3223) => ({ getId: () => npcId, getLocation: () => new core.Location(x, y, 0) });
  const fireObject = (objectId, option, player, extra = {}) => {
    const event = { player, objectId, option, location: player.getLocation(), handled: false, ...extra };
    objectInteractions.filter(entry => !option || entry.option === option).forEach(entry => {
      if (entry.handler(event) === true) event.handled = true;
    });
    return event;
  };
  const fireNpc = (name, option, player, extra = {}) => {
    const event = { player, npcId: extra.npcId ?? STRANGER, npc: extra.npc, option, handled: false, ...extra };
    npcInteractions.filter(entry => entry.name === name && entry.option === option).forEach(entry => {
      if (entry.handler(event) === true) event.handled = true;
    });
    return event;
  };
  const fireAction = event => (events['npc-dialogue:action'] ?? []).forEach(handler => handler(event));
  const fireLine = event => {
    (events['npc-dialogue:line'] ?? []).forEach(handler => handler(event));
    if (typeof event.after === 'function') event.after();
  };
  // Plays recorded chains' scripted steps, then every pending timer, until nothing new is queued.
  const runChains = player => {
    for (let guard = 0; guard < 20; guard++) {
      const chains = player.chains.splice(0), tasks = state.tasks.splice(0);
      if (!chains.length && !tasks.length) return;
      chains.forEach(builder => [...builder.getDialogues().values()].forEach(entry => { if (entry instanceof core.ActionDialogue) entry.send(player); }));
      tasks.forEach(task => task.callback?.());
    }
  };
  const chatText = player => player.chains.flatMap(builder => [...builder.getDialogues().values()].map(entry => entry.getText?.()).filter(Boolean));
  const wire = (player, id = WIRE) => player.log.filter(row => row[0] === 'sendVarbit' && row[1] === id).at(-1)?.[2];
  return { runChains, chatText, quest, events, conditions, itemActions, npcDeaths, objectInteractions, npcInteractions, itemOnObject, state,
    emit, npc, fireObject, fireNpc, fireAction, fireLine, wire };
}

test('completion uses the cache threshold on varbit 12276 and keeps stage-80 saves complete', () => {
  const h = harness();
  const p = makePlayer();
  assert.equal(h.quest.varbitId, WIRE);
  assert.equal(h.quest.varpId, VARP);

  h.quest.setStage(p, 0);
  assert.equal(h.wire(p), 0);
  // The client stores this quest's progress on the native even grid; the durable
  // mid-conversation stages 31, 33, 35 and 41 are values OSRS never sends. From 32 to 35
  // the durable stages lag the native ones (rsprox 1695, ticks 10326 to 10384).
  const NATIVE = { 10: 10, 14: 16, 20: 20, 22: 22, 30: 30, 31: 32, 32: 34, 33: 36, 35: 38,
    40: 40, 41: 42, 44: 44, 48: 48, 50: 50, 52: 52, 56: 56, 78: 78, 79: 80 };
  for (const [durable, native] of Object.entries(NATIVE)) {
    h.quest.setStage(p, Number(durable));
    assert.equal(h.wire(p), native, `durable stage ${durable} is sent as native ${native}`);
    assert.equal(h.wire(p) % 2, 0, `durable stage ${durable} stays on the native even grid`);
    assert.ok(h.wire(p) >= 0 && h.wire(p) <= 86, `durable stage ${durable} stays inside the native range`);
  }

  h.quest.setStage(p, 80);
  assert.equal(h.wire(p), 86, 'durable completion stage 80 is sent at the cache threshold');
  assert.equal(h.quest.isComplete(p), true);

  h.quest.setStage(p, 84);
  assert.equal(h.wire(p), 86, 'later helper finish keys also clamp to the completion threshold');

  // A save written by the old plugin (stage 80) must replay complete after relog.
  h.quest.setStage(p, 80);
  p.log.length = 0;
  runtime.sendQuestVarps({ player: p });
  assert.equal(h.wire(p), 86, 'login replay maps a stage-80 save to native 86');
  assert.equal(h.quest.isComplete(p), true);
});

test('the captured Theatre sibling bits are published at bootstrap and on the raid completion', () => {
  // Capture 101 sets done_tob (12972) when the Theatre run finishes and
  // given_acid (12974) when Daer Krand hands the acid over; capture 1695 (an
  // account that had cleared before) already holds done_tob on login.
  const h = harness({ raidComplete: true });
  const p = makePlayer();
  h.quest.setStage(p, 78);
  p.setAttribute('night-at-the-theatre:acid-given', 1);
  p.log.length = 0;
  h.events['player:bootstrap-complete'].forEach(handler => handler({ player: p }));
  assert.equal(h.wire(p, 12972), 1, 'a completed raid is re-published at bootstrap');
  assert.equal(h.wire(p, 12974), 1, 'the captured acid bit is re-published at bootstrap');

  const fresh = makePlayer();
  h.quest.setStage(fresh, 78);
  fresh.log.length = 0;
  h.events['player:bootstrap-complete'].forEach(handler => handler({ player: fresh }));
  assert.equal(h.wire(fresh, 12972), 1, 'the raid query answers from the registered provider');
  assert.equal(h.wire(fresh, 12974), 0, 'a player without the acid keeps the bit clear');

  const raider = makePlayer();
  h.quest.setStage(raider, 56);
  raider.log.length = 0;
  h.emit('tob:completed', { player: raider });
  assert.equal(h.quest.getStage(raider), 78, 'the completion still advances the stage');
  assert.equal(h.wire(raider, 12972), 1, 'the completion publishes done_tob');
});

test('the two helper dialogue-line gates match real transcript lines and advance the durable stage', () => {
  const h = harness();
  const p = makePlayer();
  const page = dialogues[PAGE];
  const barkVariant = page.variants['talking-to-the-mysterious-stranger-after-killing-the-hespori'];
  assert.ok(JSON.stringify(page).includes('My associates would prefer I remain here.'));
  assert.ok(JSON.stringify(barkVariant).includes('You can still take other people in as well of course. Just use the notice board to set up a party and find suitable allies. Once you\'re ready, I will join you in the Theatre.'));
  // The line the old gate listened for belongs to the stage-56+ variant, so a
  // stage-52 player never hears it.
  assert.ok(!JSON.stringify(barkVariant).includes("Don't forget you can use the notice board"));

  h.quest.setStage(p, 20);
  // The line is shared by the head hand-in and the "So about that memory..."
  // conversation; only the latter opens the nest leg.
  h.fireLine({ player: p, npcId: STRANGER, text: 'My associates would prefer I remain here.',
    pages: [{ page: PAGE, variants: ['talking-to-the-mysterious-stranger-after-getting-ranis-head'] }] });
  assert.equal(h.quest.getStage(p), 20, 'the hand-in conversation does not open the nest leg');
  h.fireLine({ player: p, npcId: STRANGER, text: 'My associates would prefer I remain here.',
    pages: [{ page: PAGE, variants: ['talking-to-the-mysterious-stranger-after-getting-ranis-head-after-finishing-the-first-memory-cutscene'] }] });
  assert.equal(h.quest.getStage(p), 22, 'the stage-20 conversation reaches the nest leg');

  h.quest.setStage(p, 52);
  h.fireLine({ player: p, npcId: STRANGER, text: "You can still take other people in as well of course. Just use the notice board to set up a party and find suitable allies. Once you're ready, I will join you in the Theatre." });
  assert.equal(h.quest.getStage(p), 56, 'fifth-memory conversation reaches the Theatre leg');
});

test('fresh stage 0 is gated by A Taste of Hope, and early object interactions are refused', () => {
  const h = harness({ tasteOfHope: false });
  const p = makePlayer();
  const start = { player: p, npcId: STRANGER, hook: 'quest:a-night-at-the-theatre:start', handled: false };
  h.events['npc-dialogue:hook'].forEach(handler => handler(start));
  assert.equal(h.quest.getStage(p), 0, 'start option does not start without A Taste of Hope');

  h.state.tasteOfHope = true;
  h.events['npc-dialogue:hook'].forEach(handler => handler(start));
  assert.equal(h.quest.getStage(p), 10, 'the canonical start option opens the quest');

  const early = makePlayer();
  const crypt = h.fireObject(42523, 'Climb-down', early);
  assert.equal(crypt.handled, true);
  assert.ok(early.messages.includes('The crypt is closed to you.'));
  assert.deepEqual(early.moves, [], 'fresh stage 0 cannot enter the crypt');

  h.quest.setStage(early, 10);
  const gate = h.fireObject(42529, 'Open', early);
  assert.equal(gate.handled, true);
  assert.ok(early.messages.includes('The gate is locked.'));
  assert.deepEqual(early.moves, [], 'a keyless gate does not move the player');

  const coffin = h.fireObject(42532, 'Search', early);
  assert.equal(coffin.handled, true);
  assert.ok(early.messages.includes("You need a saw to remove Ranis' head."));
  assert.equal(early.items.get(I.RANIS_HEAD) ?? 0, 0);
});

test("Amy's saw takes Ranis' head like any saw (items/Saws.js)", () => {
  const h = harness();
  const p = makePlayer();
  h.quest.setStage(p, 10);
  p.items.set(I.AMYS_SAW, 1);
  const coffin = h.fireObject(42532, 'Search', p);
  assert.equal(coffin.handled, true);
  assert.equal(p.messages.includes("You need a saw to remove Ranis' head."), false, p.messages.join(' | '));
  h.runChains(p);
  assert.equal(p.items.get(I.RANIS_HEAD) ?? 0, 1, "the head is recovered with Amy's saw");
});

test('registered mandatory handlers carry a fixture-started route to completion', () => {
  const h = harness();
  const p = makePlayer();
  // Fixture prerequisites only: helper-required saw and a normal free inventory.
  p.items.set(I.AMYS_SAW, 1);

  h.events['npc-dialogue:hook'].forEach(handler => handler({ player: p, npcId: STRANGER, hook: 'quest:a-night-at-the-theatre:start' }));
  assert.equal(h.quest.getStage(p), 10);

  h.fireObject(42523, 'Climb-down', p);
  assert.deepEqual(p.moves.at(-1), [3680, 9649, 0]);

  const drops = [];
  const registerLocation = core.ItemOnGroundManager.registerLocation;
  core.ItemOnGroundManager.registerLocation = (owner, item, at) => { drops.push([owner, item.getId(), at.getX(), at.getY()]); };
  try {
    h.npcDeaths.forEach(handler => handler({ killer: p, npcId: core.NpcIdentifiers.VYREWATCH_76, location: { x: 3680, y: 9640 } }));
  } finally { core.ItemOnGroundManager.registerLocation = registerLocation; }
  // Captured (1695 tick 9718): the key drops on the vyrewatch's tile for its killer.
  assert.deepEqual(drops, [[p, I.CRYPT_KEY, 3680, 9640]], 'a crypt vyrewatch drops a key');
  p.items.set(I.CRYPT_KEY, 1);

  h.fireObject(42529, 'Open', p);
  assert.equal(p.items.get(I.CRYPT_KEY) ?? 0, 0, 'the gate consumes the key');
  assert.equal(p.getAttribute('night-at-the-theatre:crypt-unlocked'), 1);
  assert.ok(p.messages.includes('You unlock the gate.'));
  assert.equal(h.quest.getStage(p), 12, 'the unlocked gate is native stage 12');

  h.fireObject(42532, 'Search', p);
  assert.equal(p.items.get(I.RANIS_HEAD) ?? 0, 0, 'the head comes off after the scripted work, not at once');
  h.runChains(p);
  assert.equal(p.items.get(I.RANIS_HEAD) ?? 0, 1, 'the coffin yields Ranis head');

  h.fireAction({ player: p, npcId: STRANGER, stepId: 'T6VA-h' });
  assert.equal(p.items.get(I.RANIS_HEAD) ?? 0, 0, 'handing over the head consumes it');
  assert.equal(h.quest.getStage(p), 14);
  assert.equal(h.wire(p), 16, 'as 1695 has it at the hand-over');
  h.fireAction({ player: p, npcId: STRANGER, stepId: 'evA_XO' });
  assert.equal(h.quest.getStage(p), 20);

  h.fireLine({ player: p, npcId: STRANGER, text: 'My associates would prefer I remain here.',
    pages: [{ page: PAGE, variants: ['talking-to-the-mysterious-stranger-after-getting-ranis-head-after-finishing-the-first-memory-cutscene'] }] });
  assert.equal(h.quest.getStage(p), 22);

  h.fireObject(42601, 'Open', p);
  assert.ok(p.messages.includes("You try to rip open the egg sac, but it's too strong."), 'acid is required');
  assert.equal(h.quest.getStage(p), 22);

  h.fireAction({ player: p, npcId: DAER, stepId: 'IU5Rz7' });
  assert.equal(p.items.get(I.SULPHURIC_ACID) ?? 0, 1);
  assert.equal(p.getAttribute('night-at-the-theatre:acid-given'), 1);

  assert.equal(h.quest.getStage(p), 28, 'the acid hand-over is native stage 28');

  h.fireObject(42601, 'Open', p);
  assert.ok(p.messages.includes('You use the acid to melt through the egg sac.<br>You take some strange spider eggs from within the egg sac.'));
  assert.equal(p.items.get(I.SULPHURIC_ACID) ?? 0, 0, 'acid is consumed on the egg sac');
  assert.equal(p.items.get(I.STRANGE_SPIDER_EGGS) ?? 0, 1);
  assert.equal(h.quest.getStage(p), 30);

  h.fireAction({ player: p, npcId: STRANGER, stepId: 'DqxBs2' });
  assert.equal(p.items.get(I.STRANGE_SPIDER_EGGS) ?? 0, 0);
  assert.equal(h.quest.getStage(p), 31);
  h.fireAction({ player: p, npcId: STRANGER, stepId: '0vgPPw' });
  h.fireAction({ player: p, npcId: STRANGER, stepId: 'Jb3C2v' });
  assert.equal(h.quest.getStage(p), 33);
  h.fireLine({ player: p, npcId: STRANGER, text: 'Perfect. I will await your return.' });
  assert.equal(h.quest.getStage(p), 35);
  h.fireLine({ player: p, npcId: NATURE, text: 'For you my friend, it is no problem at all.' });
  assert.equal(h.quest.getStage(p), 40);

  // Cross the stepping stone so the registered Hespori area owns the player.
  p.setLocation(3498, 3355, 0);
  h.fireObject(42588, 'Cross', p);
  assert.ok(p.messages.includes('You attempt to cross using the stepping stone...'));
  h.state.tasks.splice(0).forEach(task => task.callback?.());
  p.setLocation(3501, 3355, 0);
  h.fireObject(42591, 'Chop', p);
  assert.equal(h.quest.getStage(p), 41, 'chopping the ready hespori starts the encounter');
  assert.ok(p.messages.includes("The hespori doesn't take kindly to your attempt to harvest it."));
  assert.ok(h.state.challenge, 'the farming Hespori challenge is requested');
  h.emit('hespori:quest-defeated', { player: p });
  assert.equal(h.quest.getStage(p), 44);

  h.fireObject(42592, 'Chop', p);
  assert.equal(p.items.get(I.HESPORI_BARK) ?? 0, 0, 'the bark comes after the swing, not on the click');
  h.state.tasks.splice(0).forEach(task => task.callback?.());
  assert.equal(p.items.get(I.HESPORI_BARK) ?? 0, 1, 'chopping the dead hespori yields bark');
  assert.equal(h.quest.getStage(p), 46, 'the chopped bark is native stage 46');
  h.fireAction({ player: p, npcId: STRANGER, stepId: 'iMEbae' });
  assert.equal(p.items.get(I.HESPORI_BARK) ?? 0, 0);
  assert.equal(h.quest.getStage(p), 48);
  h.fireAction({ player: p, npcId: STRANGER, stepId: 'MyJYx0' });
  h.fireAction({ player: p, npcId: STRANGER, stepId: 'BZhXee' });
  assert.equal(h.quest.getStage(p), 52);
  h.fireLine({ player: p, npcId: STRANGER, text: "You can still take other people in as well of course. Just use the notice board to set up a party and find suitable allies. Once you're ready, I will join you in the Theatre." });
  assert.equal(h.quest.getStage(p), 56);

  h.emit('tob:completed', { player: p, mode: 'entry' });
  assert.equal(h.quest.getStage(p), 78);
  h.fireAction({ player: p, npcId: STRANGER, stepId: 'dUYNsb' });
  assert.equal(h.quest.getStage(p), 80);
  assert.equal(h.wire(p), 86, 'the final hand-in sends native completion 86');
  assert.equal(h.quest.isComplete(p), true);
  assert.equal(p.items.get(I.ANTIQUE_LAMP_23) ?? 0, 4, 'completion grants four antique lamps');
  assert.equal(Number(p.getAttribute('quest.points')), 2);

  h.fireAction({ player: p, npcId: STRANGER, stepId: 'dUYNsb' });
  assert.equal(p.items.get(I.ANTIQUE_LAMP_23) ?? 0, 4, 'repeating completion grants no extra lamps');
});

test('a full bag at completion leaves lamps reclaimable, and lamp rub uses the 20k combat reward', () => {
  const h = harness();
  const p = makePlayer();
  h.quest.setStage(p, 78);
  p.setFull(true);
  h.fireAction({ player: p, npcId: STRANGER, stepId: 'dUYNsb' });
  assert.equal(h.quest.getStage(p), 80);
  assert.equal(p.items.get(I.ANTIQUE_LAMP_23) ?? 0, 0);
  assert.ok(p.messages.some(text => text.includes('Make room and speak to the Mysterious Stranger')));

  p.setFull(false);
  h.emit('night-at-the-theatre:claim-lamps', { player: p, handled: false });
  assert.equal(p.items.get(I.ANTIQUE_LAMP_23) ?? 0, 4, 'the pending lamps are reclaimable once there is room');
  h.emit('night-at-the-theatre:claim-lamps', { player: p, handled: false });
  assert.equal(p.items.get(I.ANTIQUE_LAMP_23) ?? 0, 4, 'reclaim never exceeds four lamps');

  const rub = { player: p, itemId: I.ANTIQUE_LAMP_23, option: 'Rub', handled: false };
  h.itemActions.forEach(handler => handler(rub));
  assert.equal(rub.handled, true);
  // Captured (1695 tick 11121): a chat menu, not the XP reward window; the test takes the first option.
  assert.equal(h.state.prompts.at(-1).title, 'Choose the skill you wish to gain XP in.');
  assert.deepEqual(h.state.prompts.at(-1).labels, ['Attack.', 'Strength.', 'Defence.', 'More options...']);
  const before = (p.xp.get(core.Skill.ATTACK) ?? 0) - 20000;
  assert.deepEqual(h.chatText(p).slice(-1), ['<col=0000ff>Your wish has been granted!</col><br>You have been awarded 20,000 Attack experience!']);
  assert.equal(p.xp.get(core.Skill.ATTACK), before + 20000);
  assert.equal(p.items.get(I.ANTIQUE_LAMP_23) ?? 0, 3, 'one lamp is consumed');
  assert.equal(p.getAttribute('night-at-the-theatre:lamps-used'), 1);
});

test('dialogue conditions answer the real lost-item, full-bag and raid-completion ids', () => {
  const h = harness();
  const p = makePlayer();
  const condition = h.conditions.at(-1);
  const pages = [{ page: 'Transcript:A Night at the Theatre' }];
  assert.equal(condition({ player: p, stepId: 'YudDDA', pages }), true, 'lost Ranis head branch');
  assert.equal(condition({ player: p, stepId: 'UuYs_j', pages }), true, 'lost hespori bark branch');
  p.setFull(true);
  assert.equal(condition({ player: p, stepId: 'ULZ-yE', pages }), true, 'Daer full inventory branch');
  assert.equal(condition({ player: p, stepId: '11lery', pages }), false);
  p.setFull(false);
  assert.equal(condition({ player: p, stepId: '11lery', pages }), true);
  assert.equal(condition({ player: p, stepId: 'tGIC8d', pages }), false, 'no ToB completion yet');
  h.state.raidComplete = true;
  assert.equal(condition({ player: p, stepId: 'tGIC8d', pages }), true, 'ToB completion branch');
});

test('the real bark transcript carries stage 52 to the canonical notice board line', () => {
  const { DialogueManager } = require('../dist/game/model/dialogues/DialogueManager');
  const h = harness();
  const p = makePlayer();
  const manager = new DialogueManager(p);
  p.getDialogueManager = () => manager;
  // The transcript runner asks the plugin for the prose conditions, so the quest's
  // own condition handler goes into the real PluginManager for this test only.
  const hook = { pluginName: 'q083-test', handler: h.conditions.at(-1) };
  PluginManager.npcDialogueConditionHooks.push(hook);
  try {
    h.quest.setStage(p, 44);
    p.items.set(I.HESPORI_BARK, 1);
    // The Stranger's own bark conversation, run by the real transcript runner.
    h.fireNpc('Mysterious Stranger', 'Talk-to', p, { npc: h.npc(STRANGER), npcId: STRANGER });
    for (let step = 0; step < 500 && manager.getCurrent(); step++) manager.advance();
  } finally {
    const index = PluginManager.npcDialogueConditionHooks.indexOf(hook);
    if (index >= 0) PluginManager.npcDialogueConditionHooks.splice(index, 1);
  }
  const notice = h.state.spoken.find(line => line.text === "You can still take other people in as well of course. Just use the notice board to set up a party and find suitable allies. Once you're ready, I will join you in the Theatre.");
  assert.ok(notice, 'the bark conversation reaches the notice board line');
  assert.equal(notice.stage, 52, 'the line is spoken while the player is at stage 52');
  assert.equal(h.quest.getStage(p), 56, 'the stage-52 bark conversation reaches the Theatre leg');
  assert.equal(p.items.get(I.HESPORI_BARK) ?? 0, 0, 'the bark is handed over in that conversation');
});

test('the real head hand-in and the separate "So about that memory..." conversation are two stages', () => {
  const { DialogueManager } = require('../dist/game/model/dialogues/DialogueManager');
  const h = harness();
  const p = makePlayer();
  const manager = new DialogueManager(p);
  p.getDialogueManager = () => manager;
  const hook = { pluginName: 'q083-test', handler: h.conditions.at(-1) };
  PluginManager.npcDialogueConditionHooks.push(hook);
  const play = () => { for (let step = 0; step < 500 && manager.getCurrent(); step++) manager.advance(); };
  try {
    h.quest.setStage(p, 10);
    p.items.set(I.RANIS_HEAD, 1);
    // The real transcript runner plays the hand-in conversation, cutscene included.
    h.fireNpc('Mysterious Stranger', 'Talk-to', p, { npc: h.npc(STRANGER), npcId: STRANGER });
    play();
    assert.equal(h.quest.getStage(p), 20, 'the hand-in conversation ends at the first memory');
    assert.ok(h.state.spoken.some(line => line.text === 'My associates would prefer I remain here.'),
      'the hand-in conversation speaks the shared line');
    assert.equal(p.items.get(I.RANIS_HEAD) ?? 0, 0, 'the head is handed over');

    // The wiki's separate stage-20 conversation opens the nest leg.
    const second = new DialogueManager(p);
    p.getDialogueManager = () => second;
    h.fireNpc('Mysterious Stranger', 'Talk-to', p, { npc: h.npc(STRANGER), npcId: STRANGER });
    for (let step = 0; step < 500 && second.getCurrent(); step++) second.advance();
    assert.equal(h.quest.getStage(p), 22, 'the "So about that memory..." conversation reaches the nest leg');
  } finally {
    const index = PluginManager.npcDialogueConditionHooks.indexOf(hook);
    if (index >= 0) PluginManager.npcDialogueConditionHooks.splice(index, 1);
  }
});

test('the post-quest Stranger conversation opens the crystal shop and offers the shroud only once one is earned', () => {
  const { DialogueManager } = require('../dist/game/model/dialogues/DialogueManager');
  const h = harness();
  const p = makePlayer();
  const manager = new DialogueManager(p);
  p.getDialogueManager = () => manager;
  const hook = { pluginName: 'q083-test', handler: h.conditions.at(-1) };
  // The Theatre's Stats unit answers the shroud conditions (registered before the quest, as plugins load).
  const shrouds = { pluginName: 'q083-test-shrouds', handler: require('../plugins/minigames/tob/Stats.TheatreOfBlood').shroudCondition };
  PluginManager.npcDialogueConditionHooks.push(shrouds, hook);
  try {
    h.quest.setStage(p, 80);
    h.fireNpc('Mysterious Stranger', 'Talk-to', p, { npc: h.npc(STRANGER), npcId: STRANGER });
    for (let step = 0; step < 500 && manager.getCurrent(); step++) manager.advance();
    const labels = h.state.prompts.flatMap(prompt => prompt.labels);
    assert.ok(labels.includes('Can I get those teleport crystals you mentioned?'), 'the crystal option is offered');
    assert.ok(!labels.includes('What do you have for me?'), 'no shroud before 100 completions');
    // The cache's own shop definition: the Stranger sells the escape crystal.
    const shop = require('../data/definitions/shops.json').find(entry => entry.id === 1240);
    assert.equal(shop.name, 'Mysterious Stranger (shop)');
    assert.equal(shop.originalStock[0].id, 22517, 'the shop stocks the teleport crystal');
    h.state.tasks.forEach(task => task.callback());
    assert.deepEqual(h.state.shops, [1240], 'the crystal option opens the Stranger shop');
  } finally {
    for (const each of [hook, shrouds]) {
      const index = PluginManager.npcDialogueConditionHooks.indexOf(each);
      if (index >= 0) PluginManager.npcDialogueConditionHooks.splice(index, 1);
    }
  }
});

test('a hundred completions put the shroud on the Stranger\'s menu', () => {
  const { DialogueManager } = require('../dist/game/model/dialogues/DialogueManager');
  const h = harness();
  const p = makePlayer();
  const manager = new DialogueManager(p);
  p.getDialogueManager = () => manager;
  const hook = { pluginName: 'q083-test', handler: h.conditions.at(-1) };
  const shrouds = { pluginName: 'q083-test-shrouds', handler: require('../plugins/minigames/tob/Stats.TheatreOfBlood').shroudCondition };
  PluginManager.npcDialogueConditionHooks.push(shrouds, hook);
  try {
    h.quest.setStage(p, 80);
    p.setAttribute('tob:completions', 100);
    h.fireNpc('Mysterious Stranger', 'Talk-to', p, { npc: h.npc(STRANGER), npcId: STRANGER });
    for (let step = 0; step < 500 && manager.getCurrent(); step++) manager.advance();
    const labels = h.state.prompts.flatMap(prompt => prompt.labels);
    assert.ok(labels.includes('What do you have for me?'), 'the shroud is offered');
  } finally {
    for (const each of [hook, shrouds]) {
      const index = PluginManager.npcDialogueConditionHooks.indexOf(each);
      if (index >= 0) PluginManager.npcDialogueConditionHooks.splice(index, 1);
    }
  }
});

test('a normal-mode Theatre of Blood completion reaches the quest through the registered bridge', () => {
  const h = harness({ rewards: true });
  const p = makePlayer();
  const Stats = require('../plugins/minigames/tob/Stats.TheatreOfBlood');
  h.quest.setStage(p, 56);
  // The real normal-mode completion path: the count, the event, the query.
  Stats.countCompletion(p);
  assert.equal(p.getAttribute('tob:completions'), 1, 'the normal completion is counted');
  assert.equal(h.quest.getStage(p), 78, 'the registered quest handler advances the stage');
  assert.equal(h.state.emitted.filter(key => key === 'tob:completed').length, 1, 'one completion event');
  const request = { player: p, complete: false };
  h.emit('tob:has-completion', request);
  assert.equal(request.complete, true, 'the query answers true for a normal completion');
  assert.equal(p.getAttribute('tob:entry-completions'), undefined, 'the normal path leaves the entry count alone');

  // Another player is untouched by somebody else's clear.
  const other = makePlayer();
  h.emit('tob:completed', { player: other });
  assert.equal(h.quest.getStage(other), 0, 'another player does not advance');
  const otherRequest = { player: other, complete: false };
  h.emit('tob:has-completion', otherRequest);
  assert.equal(otherRequest.complete, false, 'a player who never cleared has no completion');
  assert.equal(other.getAttribute('tob:completions'), undefined, 'no count for another player');

  // A player who cleared before still finds the quest on the completion path.
  const veteran = makePlayer();
  veteran.setAttribute('tob:completions', 1);
  h.quest.setStage(veteran, 56);
  Stats.countCompletion(veteran);
  assert.equal(veteran.getAttribute('tob:completions'), 2, 'the count keeps counting');
  assert.equal(h.quest.getStage(veteran), 78, 'the prior completion still advances the stage');
});

test('the nest leg holds the captured native stages 24 and 26 and opens the note scroll', () => {
  const h = harness();
  const p = makePlayer();
  h.quest.setStage(p, 22);
  h.fireObject(33112, 'Search', p);
  assert.equal(p.items.get(I.STICKY_NOTE) ?? 0, 1);
  assert.equal(h.quest.getStage(p), 24, 'the found note is native stage 24 (1695 tick 9947)');
  assert.deepEqual(h.chatText(p), ['You search the skeleton and find a sticky note.']);
  const read = { player: p, itemId: I.STICKY_NOTE, option: 'Read', handled: false };
  h.itemActions.forEach(handler => handler(read));
  assert.equal(read.handled, true);
  assert.equal(h.quest.getStage(p), 26, 'reading it is native stage 26 (1695 tick 9950)');
  assert.ok(p.log.some(row => row[0] === 'sendInterface' && row[1] === 291), 'the note opens interface 291');
  assert.ok(p.log.some(row => row[0] === 'sendString' && row[1] === 'to Daer at the Sanctuary.'));
});

test('skipping the Theatre with a completion goes straight to the final memory', () => {
  const h = harness({ raidComplete: true });
  const p = makePlayer();
  h.quest.setStage(p, 52);
  const choice = { player: p, npcId: STRANGER, option: 'Yes.' };
  h.events['npc-dialogue:choice'].forEach(handler => handler(choice));
  assert.equal(choice.end, true, 'the skip takes over the closed menu');
  assert.equal(h.quest.getStage(p), 79);
  assert.equal(h.wire(p), 80, 'the skip sends native stage 80 (1695 tick 10957)');
  assert.match(h.chatText(p)[0], /^You guide the Mysterious Stranger through the Theatre of Blood/);
  // 1695 tick 10954: fade_overlay (174) with script 948 [0, 200, 0, 0, 50] on the choice tick;
  // tick 10958: script 948 [0, 0, 0, 200, 50] fades it back in.
  const fades = () => p.log.filter(row => row[0] === 'mountSubInterface' && row[2] === 174).map(row => row[4].postScripts[0]);
  assert.deepEqual(fades(), [{ scriptId: 948, args: [0, 200, 0, 0, 50] }], 'the screen dims on the choice tick');
  const fadeIn = h.state.tasks.find(task => task.player === p && task.delay === 4);
  assert.ok(fadeIn, 'the fade back in is four ticks later');
  fadeIn.callback();
  assert.deepEqual(fades(), [{ scriptId: 948, args: [0, 200, 0, 0, 50] }, { scriptId: 948, args: [0, 0, 0, 200, 50] }]);
  h.fireAction({ player: p, npcId: STRANGER, stepId: 'dUYNsb' });
  assert.equal(h.quest.isComplete(p), true, 'the final conversation still completes the quest after the skip');
  assert.equal(h.wire(p), 86);
});

test('the final memory sends tobquest 82 and 84 before completion, as 1695 ticks 11049 and 11106 do', () => {
  const steps = dialogues[PAGE].variants['the-final-memory-talking-to-the-mysterious-stranger-after-completing-the-theatre-of-blood'][1].options[0].steps;
  const queen = steps.find(step => step.speaker === 'Nylocas Queen' && /rule of the nylocas/.test(step.text)).text;
  const master = steps.find(step => step.speaker === 'Mysterious Master' && /friend of Sugadinti/.test(step.text)).text;
  for (const start of [79, 78]) {
    const h = harness({ raidComplete: true });
    const p = makePlayer();
    h.quest.setStage(p, start);
    const sent = () => p.log.filter(row => row[0] === 'sendVarbit' && row[1] === WIRE).map(row => row[2]);
    const before = sent().length;
    h.fireLine({ player: p, npcId: STRANGER, text: 'Doctor... are you still there?' });
    assert.deepEqual(sent().slice(before), [], 'earlier memory lines send nothing');
    h.fireLine({ player: p, npcId: STRANGER, text: queen });
    assert.equal(h.wire(p), 82, `stage ${start}: past the memory's last line (1695 tick 11049)`);
    h.fireLine({ player: p, npcId: STRANGER, text: master });
    assert.equal(h.wire(p), 84, `stage ${start}: past the Master's thanks (1695 tick 11106)`);
    assert.equal(h.quest.getStage(p), start, 'the durable stage waits for completion');
    h.fireAction({ player: p, npcId: STRANGER, stepId: 'dUYNsb' });
    assert.deepEqual(sent().slice(before), [82, 84, 86]);
  }
});

test('entering the spider cave after the first memory opens the nest leg (native stage 22)', () => {
  const h = harness();
  const p = makePlayer();
  h.quest.setStage(p, 20);
  h.emit('loc-teleports:arrived', { player: p, objectId: 42595 });
  assert.equal(h.quest.getStage(p), 20, 'the cave exit does not advance');
  h.emit('loc-teleports:arrived', { player: p, objectId: 42594 });
  assert.equal(h.quest.getStage(p), 22);
});

test('the captured hand-out and hand-over messages are item boxes', () => {
  const h = harness();
  const p = makePlayer();
  h.quest.setStage(p, 10);
  p.items.set(I.RANIS_HEAD, 1);
  const handIn = { player: p, npcId: STRANGER, stepId: 'T6VA-h', kind: 'message' };
  h.fireAction(handIn);
  assert.deepEqual(handIn.box, { items: [I.RANIS_HEAD] });
  const shown = { player: p, npcId: STRANGER, stepId: 'uDIzPe', kind: 'message' };
  h.fireAction(shown);
  assert.deepEqual(shown.box, { items: [25962] }, 'tobquest_eggs, as 1695 tick 9630 shows');
});

// RSProx 1695: the head's removal sets varbit 12276 to 14, which is what sends Quest Helper on from the coffin.
test('taking the head off sends native 14, now and at the next login, while the durable stage waits for the hand-over', () => {
  const h = harness(), p = makePlayer();
  h.quest.setStage(p, 12);
  p.items.set(I.AMYS_SAW, 1);
  assert.equal(h.wire(p), 12);
  h.fireObject(42532, 'Search', p);
  h.runChains(p);
  assert.equal(p.items.get(I.RANIS_HEAD), 1);
  assert.equal(h.wire(p), 14);
  assert.equal(h.quest.getStage(p), 12);
  p.log.length = 0;
  runtime.sendQuestVarps({ player: p });
  assert.equal(h.wire(p), 14);
});

test('a repeat coffin Search during the head removal gives no second head', () => {
  const h = harness();
  const p = makePlayer();
  h.quest.setStage(p, 12);
  p.items.set(I.AMYS_SAW, 1);
  h.fireObject(42532, 'Search', p);
  // Play the first chain's scripted step only: the removal is now under way.
  p.chains.splice(0).forEach(builder => [...builder.getDialogues().values()].forEach(entry => { if (entry instanceof core.ActionDialogue) entry.send(p); }));
  h.fireObject(42532, 'Search', p);
  assert.equal(p.chains.length, 0, 'the repeat Search starts nothing');
  h.runChains(p);
  assert.equal(p.items.get(I.RANIS_HEAD) ?? 0, 1);
});

test('the hespori bark comes four ticks into an axe swing, as recorded (1695 ticks 10763-10768)', () => {
  const h = harness();
  const p = makePlayer();
  const anims = [];
  p.performAnimation = animation => anims.push(animation.getId());
  h.state.axe = false;
  const axeAsked = event => { event.axe = { id: I.DRAGON_AXE, animationId: 2846 }; };
  (h.events['woodcutting:axe'] ??= []).push(axeAsked);
  h.quest.setStage(p, 44);
  p.setLocation(3509, 3356, 0);

  h.fireObject(42592, 'Chop', p);
  assert.deepEqual(anims, [2846], 'human_woodcutting_dragon_axe starts at once');
  assert.equal(p.items.get(I.HESPORI_BARK) ?? 0, 0, 'no bark on the click');
  assert.equal(h.quest.getStage(p), 44);
  assert.deepEqual(h.chatText(p), []);
  h.fireObject(42592, 'Chop', p);
  assert.equal(h.state.tasks.length, 1, 'a repeat Chop mid-swing starts nothing');
  assert.equal(h.state.tasks[0].delay, 4);
  h.state.tasks.splice(0).forEach(task => task.callback());
  assert.deepEqual(anims, [2846, -1], 'the swing stops with the bark');
  assert.equal(p.items.get(I.HESPORI_BARK), 1);
  assert.equal(h.quest.getStage(p), 46);
  assert.ok(p.log.some(row => row[0] === 'sendSound' && row[1] === 2414), 'synth 2414 with the bark');
  assert.deepEqual(h.chatText(p), ['You chop some bark from the hespori.']);

  // Walking away mid-swing gives nothing.
  const q = makePlayer();
  q.performAnimation = noop;
  h.quest.setStage(q, 44);
  q.setLocation(3509, 3356, 0);
  h.fireObject(42592, 'Chop', q);
  q.setLocation(3512, 3356, 0);
  h.state.tasks.splice(0).forEach(task => task.callback());
  assert.equal(q.items.get(I.HESPORI_BARK) ?? 0, 0);
  assert.equal(h.quest.getStage(q), 44);
  // ...and a fresh Chop after that swings again.
  h.fireObject(42592, 'Chop', q);
  assert.equal(h.state.tasks.length, 1);

  // A bag filled during the swing gets the full-inventory line, not the bark.
  const r = makePlayer();
  r.performAnimation = noop;
  h.quest.setStage(r, 44);
  r.setLocation(3509, 3356, 0);
  h.state.tasks.length = 0;
  h.fireObject(42592, 'Chop', r);
  r.setFull(true);
  h.state.tasks.splice(0).forEach(task => task.callback());
  assert.equal(r.items.get(I.HESPORI_BARK) ?? 0, 0);
  assert.ok(r.messages.includes('Your inventory is too full to do that.'));
});

test('a crypt vyrewatch kill sends the red "Untradeable drop: Crypt key" line (1695 tick 9718)', () => {
  const h = harness();
  // The real loot notifications plugin hears the drop; the account has untradeable notifications on, as recorded.
  require('../plugins/interface/ValueWarnings.plugin').register({ core, onCustomEvent: (key, handler) => (h.events[key] ??= []).push(handler) });
  const p = makePlayer();
  const varbits = { 5399: 1, 5402: 1 };
  const sender = p.getPacketSender();
  p.getPacketSender = () => new Proxy(sender, { get: (target, prop) => (prop === 'getVarbit' ? id => varbits[id] ?? 0 : target[prop]) });
  h.quest.setStage(p, 10);
  const registerLocation = core.ItemOnGroundManager.registerLocation;
  const order = [];
  core.ItemOnGroundManager.registerLocation = (owner, item) => { order.push(`drop ${item.getId()}`); };
  const send = p.sendMessage;
  p.sendMessage = text => { order.push(text); send(text); };
  try {
    h.npcDeaths.forEach(handler => handler({ killer: p, npcId: core.NpcIdentifiers.VYREWATCH_76, location: { x: 3680, y: 9640 } }));
  } finally { core.ItemOnGroundManager.registerLocation = registerLocation; }
  assert.deepEqual(order, [`drop ${I.CRYPT_KEY}`, '<col=ef1020>Untradeable drop: Crypt key</col>'], 'the line follows the key, as recorded');

  // With untradeable loot notifications off, the key still drops but no line is sent.
  varbits[5402] = 0;
  p.messages.length = 0;
  core.ItemOnGroundManager.registerLocation = noop;
  try {
    h.npcDeaths.forEach(handler => handler({ killer: p, npcId: core.NpcIdentifiers.VYREWATCH_76, location: { x: 3680, y: 9640 } }));
  } finally { core.ItemOnGroundManager.registerLocation = registerLocation; }
  assert.deepEqual(p.messages, []);
});
