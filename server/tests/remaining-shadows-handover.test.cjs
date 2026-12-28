// From server/: node --test tests/remaining-shadows-handover.test.cjs (after yarn build).
// Shadows of Custodia through the real dialogue runner (rsprox captures 3127, 4190 and 106074).
const assert = require('node:assert/strict');
const { test, before } = require('node:test');
const path = require('node:path');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
const { PluginManager } = require('../dist/plugins/PluginManager');
const { DialogueManager } = require('../dist/game/model/dialogues/DialogueManager');
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { CacheDefinitions } = require('../dist/game/cache/CacheDefinitions');
const { NpcDefinitionLoader } = require('../dist/game/definition/loader/impl/NpcDefinitionLoader');
const runtime = require('../plugins/quests/QuestRuntime');
const freeToAct = require('./free-to-act.cjs');
const spawns = require('../data/definitions/npc-spawns.json');
const core = PluginManager.getCoreApi();
const I = core.ItemIdentifiers, N = core.NpcIdentifiers;
const PAGE = 'Shadows of Custodia';
const FLAGS = 'quest.shadows_of_custodia.flags', BOWS = 'quest.shadows_of_custodia.bows';
const WALL_REPAIR = 1 << 4, STALKERS = 1 << 8, LEGACY_GUARD_CAPTAIN = 1 << 9, CREATURES_SLAIN = 1 << 11;
const noop = () => {};

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  new NpcDefinitionLoader().load();
});

function harness() {
  const hooks = {}, events = {}, tasks = [], interactions = {}, itemActions = {}, sources = {}, emitted = [], npcs = [];
  const emit = (name, event) => { emitted.push([name, event]); (events[name] ?? []).forEach((fn) => fn(event)); };
  const api = new Proxy({
    core: {
      ...core,
      TaskManager: { submit(task) { task.setRunning(true); tasks.push(task); }, cancelTasks() {} },
      World: { ...core.World, getNpcs: () => npcs },
    },
    persistAttribute: noop,
    registerArea: noop,
    registerDefinitionSource: (type, source) => (sources[type] ??= []).push(source),
    sendMultiChatboxPrompt: (p, title, ...pairs) => { p.prompt = pairs; return true; },
    onCustomEvent: (key, fn) => (events[key] ??= []).push(fn),
    emitCustomEvent: emit,
    onNpcInteraction: (name, actions) => { interactions[name] = actions; },
    onItemAction: (name, actions) => { itemActions[name] = actions; },
  }, { get: (target, key) => target[key] ?? ((...args) => (hooks[key] ??= []).push(args.find((x) => typeof x === 'function'))) });
  require('../plugins/npcs/NpcDialogues.plugin').register(api);
  require('../plugins/quests/quests/ShadowsOfCustodia.Quest')(api);
  PluginManager.emitNpcDialogueCondition = (event) => {
    for (const fn of hooks.onNpcDialogueCondition ?? []) {
      const answer = fn(event);
      if (answer !== null && answer !== undefined) return answer;
    }
    return null;
  };
  const quest = runtime.getRegisteredQuests().at(-1);
  const tick = (count = 1) => { while (count-- > 0) for (const task of [...tasks]) if (task.isRunning()) task.tick(); };
  return {
    api, hooks, events, interactions, itemActions, sources, emitted, emit, quest, tick,
    /** Plays the open conversation out, returning every line and box shown. */
    drain(p, limit = 200) {
      const seen = [];
      while (limit-- > 0 && p.manager.getCurrent()) {
        const current = p.manager.getCurrent();
        const words = [].concat(current.text ?? current.lines ?? []).filter((line) => typeof line === 'string');
        if (words.length) seen.push(words.join(' '));
        tick(6);
        if (p.manager.getCurrent() === current) p.manager.advance();
      }
      assert.ok(limit > 0, 'dialogue never ended');
      tick(8);
      return seen;
    },
    play(p, npcId, variant) { assert.ok(runtime.startTranscript(api, p, npcId, PAGE, variant), variant); },
    variant(p, npcId) { return (hooks.onNpcDialogueVariant ?? []).map((fn) => fn({ player: p, npcId })).find(Boolean) ?? null; },
    object(p, objectId, option) {
      const event = { player: p, objectId, clickType: 1, definition: { getInteractions: () => [option] }, handled: false };
      for (const fn of hooks.onObjectInteraction ?? []) fn(event);
      return event;
    },
  };
}

function player() {
  const attrs = new Map(), items = [], varbits = new Map();
  let location = new core.Location(1381, 3359, 0), area = null;
  const packet = new Proxy({
    sendVarbit: (id, value) => { varbits.set(id, value); return packet; },
    getVarbit: (id) => varbits.get(id) ?? 0,
    getChatboxGroupId: () => -1,
    hasInputPrompt: () => false, getOpenSubInterfaces: () => [], getChatboxOwner: () => undefined,
    withChatboxOwner: (owner, present) => present(),
  }, { get: (t, key) => t[key] ?? (() => packet) });
  const count = (id) => items.filter((item) => item === id).length;
  const p = {
    attrs, varbits, messages: [], animations: [],
    give(id, amount = 1) { while (amount-- > 0) items.push(id); },
    count,
    getAttribute: (key) => attrs.get(key), setAttribute: (key, value) => attrs.set(key, value),
    getInventory: () => ({
      getAmount: count,
      get: slot => items[slot] == null ? null : { getId: () => items[slot] },
      deleteAtSlot: (slot, amount) => items.splice(slot, amount),
      getFreeSlots: () => 28 - items.length,
      getItems: () => items.map((id) => ({ getId: () => id, getAmount: () => 1 })),
      adds(id, amount) { while (amount-- > 0) items.push(id); },
      deleteNumber(id, amount) {
        assert.ok(count(id) >= amount, `not carrying ${amount} of ${id}`);
        while (amount-- > 0) items.splice(items.indexOf(id), 1);
      },
    }),
    getSkillManager: () => ({ getMaxLevel: () => 99, addExperiences: noop }),
    getPacketSender: () => packet, getDialogueManager: () => p.manager,
    getLocation: () => location, moveTo: (to) => { location = to; },
    getArea: () => area, setArea: (value) => { area = value; }, getPrivateArea: () => area,
    getMovementQueue: () => ({ reset() { return this; }, setBlockMovement() { return this; } }),
    performAnimation: (animation) => p.animations.push(animation.getId()),
    setUntargetable: noop,
    getIndex: () => 1, getAsPlayer: () => p, getUsername: () => 'ShadowsTest', getDisplayName: () => 'ShadowsTest',
    isPlayer: () => true, isPlayerBot: () => false, isRegistered: () => true,
    sendMessage: (text) => p.messages.push(text),
  };
  p.manager = new DialogueManager(p);
  return freeToAct(p);
}

test("the bartender's repeat offers the drink menu with its answer, or the pub's page on an older dump", () => {
  const h = harness(), p = player();
  h.quest.setStage(p, 2);
  p.setAttribute(FLAGS, 1 << 0); // already heard
  const name = 'parents-anguish-talking-to-the-bartender';
  const about = runtime.loadTranscripts(h.api)[PAGE].variants[name].find((step) => step.options).options[1];
  const jump = about.steps.find((step) => step.text === 'Repeat conversations:').steps.find((step) => step.type === 'jump');
  if (!jump.steps) {
    assert.equal(h.variant(p, N.BARTENDER_18), null, 'an unresolved "above" leaves the pub its own page');
    return;
  }
  assert.equal(h.variant(p, N.BARTENDER_18), name);
  const shown = [];
  const choose = (label) => {
    shown.push(...h.drain(p));
    assert.ok(p.prompt, `no menu offering ${label}`);
    const at = p.prompt.indexOf(label);
    assert.ok(at >= 0, p.prompt.filter((entry) => typeof entry === 'string').join('|'));
    const pick = p.prompt[at + 1];
    p.prompt = null;
    pick();
  };
  h.play(p, N.BARTENDER_18, name);
  choose('About the missing people...');
  choose('No thanks.');
  shown.push(...h.drain(p));
  assert.ok(shown.includes('As you wish.'), shown.join('|'));
});

test('progress is recorded when its line shows, not when the conversation opens', () => {
  const h = harness(), p = player();
  h.quest.setStage(p, 2);
  h.play(p, N.ICTUS, 'parents-anguish-talking-to-ictus');
  assert.equal(h.quest.getStage(p), 2, 'nothing heard yet');
  h.drain(p);
  assert.equal(h.quest.getStage(p), 4);
  assert.equal(p.varbits.get(16639), 1);
});

test("the longbow hand-in carries on past the dump's broken jump to the end of the talk", () => {
  const h = harness(), p = player();
  h.quest.setStage(p, 15);
  p.setAttribute(FLAGS, WALL_REPAIR);
  p.give(I.WILLOW_LONGBOW, 4);
  h.play(p, N.CAPTAIN_ARIADNA, 'helping-around-town-talking-to-captain-ariadna');
  const seen = h.drain(p);
  assert.ok(seen.some((line) => line.startsWith('Well, not a lot really')), seen.join('|'));
  assert.equal(p.count(I.WILLOW_LONGBOW), 0);
  assert.equal(p.varbits.get(16641), 2);
  assert.equal(p.varbits.get(16650), 1, 'the follow-up talk was heard');
  assert.equal(h.quest.getStage(p), 16);
});

test('an interrupted hand-in resumes at Ariadna without asking for more bows', () => {
  const h = harness(), p = player();
  h.quest.setStage(p, 15);
  p.setAttribute(BOWS, 2);
  p.setAttribute(FLAGS, WALL_REPAIR);
  assert.equal(h.interactions['Captain Ariadna']['Talk-to']({ player: p, npcId: N.CAPTAIN_ARIADNA }), true);
  const seen = h.drain(p);
  assert.equal(seen[0], 'Thank you, traveller.');
  assert.equal(h.quest.getStage(p), 16);
});

test('a save from before the longbow talk had its own bit reaches stage 16 at login', () => {
  const h = harness(), p = player();
  h.quest.setStage(p, 15);
  p.setAttribute(BOWS, 2);
  p.setAttribute(FLAGS, WALL_REPAIR | LEGACY_GUARD_CAPTAIN);
  for (const fn of h.hooks.onPlayerLogin ?? []) {
    try { fn({ player: p }); } catch (error) { if (!/Widget|Packet|send/i.test(String(error))) throw error; }
  }
  assert.equal(p.varbits.get(16650), 1);
  assert.equal(h.quest.getStage(p), 16);
});

test('the wall takes its logs on "There we go!", after the hammering', () => {
  const h = harness(), p = player();
  h.quest.setStage(p, 15);
  p.give(I.MAPLE_LOGS, 4);
  p.give(I.HAMMER);
  assert.equal(h.object(p, 56435, 'Reinforce').handled, true);
  assert.equal(p.count(I.MAPLE_LOGS), 4);
  h.drain(p);
  assert.equal(p.count(I.MAPLE_LOGS), 0);
  assert.ok(p.animations.includes(3676));
  assert.equal(p.varbits.get(16659), 3);
  assert.equal(h.quest.getStage(p), 15, 'the longbows are still to do');
});

test('the parents answer for a reinforced wall while the longbows are still out', () => {
  const h = harness(), p = player();
  h.quest.setStage(p, 15);
  p.setAttribute(FLAGS, WALL_REPAIR);
  p.setAttribute(BOWS, 1);
  h.play(p, N.AEMILIA, h.variant(p, N.AEMILIA));
  const seen = h.drain(p);
  assert.ok(seen.some((line) => line.startsWith("I've got your wall all sorted. Now I'm helping")), seen.join('|'));
  assert.equal(p.varbits.get(16652) ?? 0, 0);
});

test('the fishing rod hooks the scrap five ticks after the first box', () => {
  const h = harness(), p = player();
  h.quest.setStage(p, 6);
  p.give(I.FISHING_ROD);
  assert.equal(h.object(p, 56417, 'Inspect').handled, true);
  const box = p.manager.getCurrent();
  assert.equal(p.varbits.get(16649), 1);
  p.manager.advance();
  assert.ok(p.manager.getCurrent() !== box);
  assert.ok(p.messages.includes('You cast out your line...'));
  assert.ok(p.animations.includes(622));
  h.tick(4);
  assert.equal(p.count(I.WET_FABRIC_SCRAP), 0);
  h.drain(p);
  assert.equal(p.count(I.WET_FABRIC_SCRAP), 1);
  assert.equal(h.quest.getStage(p), 9);
});

test("Destroy plays the scrap's lines and then asks on the shared destroy prompt", () => {
  const h = harness(), p = player();
  h.quest.setStage(p, 9);
  p.give(I.WET_FABRIC_SCRAP);
  assert.equal(h.itemActions['Wet fabric scrap'].Destroy({ player: p, slot: 0 }), true);
  const seen = h.drain(p);
  assert.equal(seen[0], 'Should I destroy this?');
  const asked = h.emitted.find(([name]) => name === 'destroy-item:confirm')?.[1];
  assert.equal(asked?.note, 'You will not be able to reobtain it.');
  assert.equal(p.count(I.WET_FABRIC_SCRAP), 1, 'kept until the player says yes');
  asked.confirm();
  assert.equal(p.count(I.WET_FABRIC_SCRAP), 0);
});

test('the Stalker Den opens only on the two quest visits and after completion', () => {
  const h = harness(), p = player();
  for (const stage of [0, 8, 14, 16, 22]) {
    h.quest.setStage(p, stage);
    p.messages.length = 0;
    h.object(p, 56439, 'Enter');
    h.tick(8);
    assert.equal(h.quest.getStage(p), stage);
    assert.deepEqual(p.messages, ['You need to complete Shadows of Custodia to enter the Stalker Den.'], `stage ${stage}`);
  }
  h.quest.setStage(p, 24);
  h.object(p, 56439, 'Enter');
  h.tick(8);
  assert.deepEqual([p.getLocation().getX(), p.getLocation().getY()], [1296, 9767], 'the real den');
});

test('the ladder is the parents\' to give until they say the boys are fit', () => {
  const h = harness(), p = player();
  const climb = () => {
    const request = { player: p, objectId: 56427, handled: false };
    h.emit('ladders:climb', request);
    return request.handled;
  };
  for (const [stage, claimed] of [[10, false], [14, true], [15, true], [16, true], [18, false]]) {
    h.quest.setStage(p, stage);
    assert.equal(climb(), claimed, `stage ${stage}`);
    p.manager.reset();
  }
});

test('Antos is taken home, and Ariadna finishes the quest on her last line', () => {
  const h = harness(), p = player();
  h.quest.setStage(p, 20);
  p.setAttribute(FLAGS, STALKERS | CREATURES_SLAIN);
  assert.equal(h.interactions.Antos['Talk-to']({ player: p, npcId: N.ANTOS }), true);
  const atLastLine = [];
  (h.events['npc-dialogue:line'] ??= []).push((event) => {
    if (event.text === 'Thank you. All the best, traveller.') atLastLine.push(h.quest.getStage(p));
  });
  h.drain(p);
  assert.deepEqual(atLastLine, [22], 'not complete until the last line is continued past');
  assert.equal(h.quest.getStage(p), 24);
  assert.deepEqual([p.getLocation().getX(), p.getLocation().getY()], [1369, 3344]);
});

test('an interrupted debrief is finished by talking to Ariadna', () => {
  const h = harness(), p = player();
  h.quest.setStage(p, 22);
  assert.equal(h.interactions['Captain Ariadna']['Talk-to']({ player: p, npcId: N.CAPTAIN_ARIADNA }), true);
  const seen = h.drain(p);
  assert.ok(seen[0].startsWith('You found Antos!'), seen[0]);
  assert.equal(h.quest.getStage(p), 24);
});

test("the boys and the town Antos are the cache's stage multinpcs, and the rod has its spawn", () => {
  const h = harness();
  for (const [base, visible, from] of [[14217, N.SHAS, 14], [14220, N.ETZ, 14], [14210, 14211, 22]]) {
    assert.ok(spawns.some((spawn) => spawn.id === base), `spawn ${base}`);
    assert.ok(!spawns.some((spawn) => spawn.id === visible), `no always-visible ${visible}`);
    const at = (stage) => CacheDefinitions.resolveNpc(base, { getVarbit: () => stage, getVarp: () => stage })?.id;
    assert.equal(at(from), visible);
    assert.notEqual(at(from - 1), visible);
  }
  const rod = h.sources.ground_items.flatMap((source) => source.load());
  assert.deepEqual(rod.map((spawn) => [spawn.id, spawn.location.x, spawn.location.y]), [[I.FISHING_ROD, 1331, 3330]]);
});

test('Shadows of Custodia start sends the captured message and scroll metadata', () => {
  const h = harness(), p = player();
  p.varbits.set(4608, 1); // transparent (inferred from the capture's 0ab0ff link, per the 081190/0ab0ff correlation: no 4608 print seen for this capture): the link is 0ab0ff on that background
  (h.events['quest:is-complete'] ??= []).push((event) => { event.complete = true; });
  h.emit('npc-dialogue:hook', { player: p, hook: 'quest:shadows-of-custodia:start' });
  assert.equal(h.quest.getStage(p), 2);
  assert.ok(p.messages.includes("You've started a new quest: <col=0ab0ff>Shadows of Custodia</col>"));
  assert.equal(h.quest.completionJingleId, 153);
  assert.equal(h.quest.completionMessageColor, undefined, 'the completion link follows the chatbox background (QuestRuntime.questLink)');
  assert.equal(h.quest.scrollItemId, 31081);
});

test("Shadows of Custodia's start link is 081190 on an opaque (default) chatbox", () => {
  const h = harness(), p = player();
  (h.events['quest:is-complete'] ??= []).push((event) => { event.complete = true; });
  h.emit('npc-dialogue:hook', { player: p, hook: 'quest:shadows-of-custodia:start' });
  assert.equal(h.quest.getStage(p), 2);
  assert.ok(p.messages.includes("You've started a new quest: <col=081190>Shadows of Custodia</col>"), p.messages.join('|'));
});
