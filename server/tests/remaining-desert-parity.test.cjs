// From server/: node --test tests/remaining-desert-parity.test.cjs (after yarn build).
const assert = require('node:assert/strict');
const { test, before } = require('node:test');
const path = require('node:path');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
// Quest stage updates render cache-backed quest-list metadata. Keep one live store
// for the whole file so cached definitions and RegionManager share its lifetime.
before(async () => {
  await require('../dist/game/cache/CachePipeline').CachePipeline.initialize(require('node:path').resolve(__dirname, '..'));
});
const { PluginManager } = require('../dist/plugins/PluginManager');
const runtime = require('../plugins/quests/QuestRuntime');
const core = PluginManager.getCoreApi();
const I = core.ItemIdentifiers;
const noop = () => {};

function harness(questFile) {
  let clock = 1000;
  const hooks = {}, events = {}, tasks = [], transcripts = [], objects = [], npcs = [];
  class PrivateArea {
    constructor() { this.entities = []; this.destroyed = false; }
    add(actor) { this.entities.push(actor); actor.setArea(this); }
    enter(actor) { this.add(actor); }
    leave(actor, logout) { this.postLeave(actor, logout); }
    postLeave(actor) { this.entities = this.entities.filter(value => value !== actor); actor.setArea(null); this.destroy(); }
    destroy() { this.destroyed = true; }
    isDestroyed() { return this.destroyed; }
  }
  const api = new Proxy({
    core: { ...core, PrivateArea, World: { getProcessCycle: () => clock },
      TaskManager: {
        submit: task => { task.setRunning(true); tasks.push(task); },
        cancelTasks: key => tasks.filter(task => task.key === key).forEach(task => task.stop()),
      },
      MapObjects: { get: () => null },
      ObjectManager: { register: object => objects.push(object), deregister: noop },
    },
    persistAttribute: noop,
    onItemAction: (name, actions) => (hooks.onItemAction ??= []).push(typeof name === "function" ? name : event => {
      if (core.CacheDefinitions.getItem(event.itemId)?.name === name) actions[event.option]?.(event);
    }),
    onCustomEvent: (name, handler) => (events[name] ??= []).push(handler),
    emitCustomEvent: (name, event) => (events[name] ?? []).forEach(handler => handler(event)),
    onInterfaceActionButton: (ids, handler) => (hooks.onInterfaceActionButton ??= []).push(handler),
    spawnNpc: definition => {
      let area, at = new core.Location(definition.x, definition.y, definition.z);
      const npc = { ...definition, getId: () => definition.id, getArea: () => area, setArea: value => { area = value; },
        isRegistered: () => true, getOwner: () => definition.owner, getLocation: () => at,
        getSpawnLocation: () => at, moveTo: value => { at = value; },
        getHitpoints: () => 100, getCombat: () => ({ reset: noop }), getDefinition: () => ({ getRespawn: () => 36 }),
        setCombatXpMultiplier: noop, setPositionToFace: noop, performAnimation: noop, performGraphic: noop };
      npcs.push(npc); return npc;
    },
    removeNpc: npc => { npc.removed = true; },
    getItemOnGroundManager: () => ({ registerLocation: noop }),
    getWorld: () => ({ getNpcs: () => [] }),
  }, { get: (target, key) => target[key] ?? ((handler) => (hooks[key] ??= []).push(handler)) });
  const original = runtime.startTranscript;
  runtime.startTranscript = (...args) => { transcripts.push(args); return true; };
  try { require(questFile)(api); }
  finally { runtime.startTranscript = original; }
  return { api, hooks, tasks, transcripts, objects, npcs, quest: runtime.getRegisteredQuests().at(-1),
    emit: (name, event) => (events[name] ?? []).forEach(handler => handler(event)),
    variant: context => hooks.onNpcDialogueVariant[0](context),
    action: (player, npcId, stepId) => { const event = { player, npcId, stepId }; (events['npc-dialogue:action'] ?? []).forEach(handler => handler(event)); return event; },
    itemAction: (player, itemId, option, slot) => { const event = { player, itemId, option, slot }; (hooks.onItemAction ?? []).forEach(handler => handler(event)); return event; },
    object: (player, objectId, clickType = 1, definition = null, location = null) => { const event = { player, objectId, clickType, definition, location, handled: false }; (hooks.onObjectInteraction ?? []).forEach(handler => typeof handler === 'function' && handler(event)); return event; },
    button: (player, buttonId) => { const event = { player, buttonId, handled: false }; (hooks.onInterfaceActionButton ?? []).forEach(handler => handler(event)); return event; },
    tick(count) { while (count-- > 0) [...tasks].forEach(task => task.tick()); },
    advanceClock(count) { clock += count; },
  };
}

/** Every login (or logout) hook the quest registered: its scenes add their own recovery hook first. */
function login(h, event) {
  for (const handler of h.hooks.onPlayerLogin ?? []) handler(event);
}

function logout(h, event) {
  for (const handler of h.hooks.onPlayerLogout ?? []) handler(event);
}

function player() {
  const attributes = new Map(), items = new Map(), varbits = new Map(), messages = [], slots = [], xpBySkill = new Map();
  let lastBuilder = null, blockXp = false;
  let location = new core.Location(3254, 3274, 0), area = null;
  const interfaces = [], scripts = [], camera = [], strings = new Map();
  const packet = new Proxy({
    sendVarbit: (id, value) => { varbits.set(id, value); return packet; },
    getVarbit: id => varbits.get(id) ?? 0,
    getVarp: () => 0,
    sendConfig: () => packet,
    sendInterface: id => { interfaces.push(id); return packet; },
    sendInterfaceScript: (id, args) => { scripts.push([id, args]); return packet; },
    sendInterfaceRemoval: () => packet,
    sendSubInterface: () => packet,
    closeSubInterface: () => packet,
    sendEnterAmountPrompt: text => { p.amountPrompt = text; return packet; },
    sendString: (text, id) => { strings.set(id, text); return packet; },
    sendCameraMoveTo: (x, y, height) => { camera.push(['move', x, y, height]); return packet; },
    sendCameraLookAt: (x, y, height) => { camera.push(['look', x, y, height]); return packet; },
    sendCameraReset: () => { camera.push(['reset']); return packet; },
    sendCameraShake: (axis, random) => { camera.push(['shake', axis, random]); return packet; },
    sendSoundEffect: () => packet,
  }, { get: (target, key) => target[key] ?? (() => packet) });
  const inventory = {
    getAmount: id => items.get(id) ?? 0,
    getFreeSlots: () => p.full ? 0 : 28,
    isFull: () => Boolean(p.full),
    get: slot => slots[slot],
    adds: (id, amount = 1) => items.set(id, (items.get(id) ?? 0) + amount),
    deleteNumber: (id, amount = 1) => { assert.ok((items.get(id) ?? 0) >= amount); items.set(id, items.get(id) - amount); },
    deleteAtSlot: (slot, amount = 1) => { const item = slots[slot]; if (!item) return false; const id = item.getId(); slots[slot] = undefined;
      items.set(id, Math.max(0, (items.get(id) ?? 0) - amount)); return true; },
  };
  const p = {
    attributes, items, varbits, messages, interfaces, scripts, camera, strings, slots, xpBySkill,
    get lastBuilder() { return lastBuilder; }, set lastBuilder(value) { lastBuilder = value; },
    get blockXp() { return blockXp; }, set blockXp(value) { blockXp = value; },
    getUsername: () => 'Q6desert1', getDisplayName: () => 'Q6desert1',
    getAttribute: key => attributes.get(key),
    setAttribute: (key, value) => attributes.set(key, value),
    setEnteredAmountAction: action => { p.amountAction = action; },
    getInventory: () => inventory,
    getBanks: () => [],
    getPacketSender: () => packet,
    getDialogueManager: () => ({ startDialogues: builder => { lastBuilder = builder; }, reset: noop, isActive: () => false }),
    getMovementQueue: () => ({ reset() { return this; }, setBlockMovement(value) { p.movementBlocked = value === true; return this; } }),
    getLocation: () => location,
    moveTo: value => { location = value; },
    getArea: () => area,
    setUntargetable: noop,
    performGraphic: noop,
    performAnimation: (animation) => (p.animations ??= []).push(animation.getId?.() ?? animation.id),
    setArea: value => { area = value; },
    getHitpoints: () => 100,
    isRegistered: () => true,
    getCombat: () => ({ reset: noop }),
    setForceMovement: (move) => { p.forceMovement = move; },
    getForceMovement: () => p.forceMovement ?? null,
    sendMessage: text => messages.push(text),
    getSkillManager: () => ({
      getMaxLevel: () => 99,
      getCombatLevel: () => 126,
      getExperience: skill => xpBySkill.get(skill) ?? 0,
      addExperiences: (skill, amount) => { p.xp = (p.xp ?? 0) + amount; },
      addExperience: (skill, amount) => { if (blockXp) return; xpBySkill.set(skill, (xpBySkill.get(skill) ?? 0) + amount); p.xp = (p.xp ?? 0) + amount; },
    }),
  };
  return p;
}

test('Contact: the High Priest refuses to start without both quest prerequisites', () => {
  const h = harness('../plugins/quests/quests/Contact.Quest');
  const p = player();
  assert.equal(h.variant({ player: p, npcId: 4206, npc: {} }), null);
  const condition = { player: p, stepId: 'eHzg2g' };
  (h.hooks.onNpcDialogueCondition[0])(condition);
  // The condition hook returns the answer rather than mutating the event.
  assert.equal(h.hooks.onNpcDialogueCondition[0](condition), true);
});

test('Contact: Osman only opens the Sophanem cutscene after the Al Kharid send-off', () => {
  const h = harness('../plugins/quests/quests/Contact.Quest');
  const p = player();
  const osman = { getLocation: () => new core.Location(3285, 2812, 0) };

  h.quest.setStage(p, 60); // Osman has not agreed yet
  assert.equal(h.variant({ player: p, npcId: 4286, npc: osman }), null,
    'talking outside Sophanem before Osman agrees must not skip the persuasion');

  h.quest.setStage(p, 70); // Osman agreed to meet outside Sophanem
  assert.equal(
    h.variant({ player: p, npcId: 4286, npc: osman }),
    'i-spy-with-my-little-eye-talking-to-osman-outside-sophanem'
  );
});

test('Contact: the captured Osman stage-70 choice does not reference a sent-bit', () => {
  const h = harness('../plugins/quests/quests/Contact.Quest');
  const p = player();
  h.quest.setStage(p, 70);
  const event = { player: p, npcId: core.NpcIdentifiers.OSMAN_9, option: 'I want to talk to you about Sophanem.' };
  assert.doesNotThrow(() => h.emit('npc-dialogue:choice', event));
  assert.equal(h.quest.getStage(p), 70, 'the choice keeps the captured Osman-agreed stage');
});

test('Contact: dungeon Osman uses the 11568 cache parent and is cleaned up on logout', () => {
  const h = harness('../plugins/quests/quests/Contact.Quest');
  const p = player();
  h.quest.setStage(p, 110); // the scarab is dead but Osman has not been heard: back down the chasm
  h.emit('ladders:climb', { player: p, objectId: 20287, handled: false });
  h.tick(1);
  const osman = h.npcs.find(n => n.getId() === 11568);
  assert.ok(osman, 'dungeon Osman spawns as the primary cache parent');
  assert.equal(osman.getOwner(), p);
  assert.deepEqual([osman.getLocation().getX(), osman.getLocation().getY(), osman.getLocation().getZ()], [2278, 4314, 0],
    'capture 106029 tick 2542');
  logout(h, { player: p });
  assert.equal(osman.removed, true, 'logout removes the parent-id dungeon Osman');
});

test('Contact: Maisa stays hidden from the boss through Osman leaving and every login hook', () => {
  const h = harness('../plugins/quests/quests/Contact.Quest');
  const p = player();
  h.quest.setStage(p, 100);
  login(h, { player: p });
  assert.equal(p.varbits.get(3284), 1, 'the scarab fight hides Maisa');
  assert.equal(p.varbits.get(3280), 1, 'the cave Osman shows from contact 90 (capture tick 2120)');
  h.quest.setStage(p, 110);
  h.action(p, 11568, '1Ipn6a'); // outside the fight's copy: Osman leaves at once
  assert.equal(h.quest.getStage(p), 120);
  assert.equal(p.varbits.get(3284), 1, 'Osman leaving keeps the captured hidden state');
  assert.equal(p.varbits.get(3280), 0, 'and hides him (capture tick 2606)');
  assert.equal(p.varbits.get(3275), 1, 'the city opens as he goes');
  login(h, { player: p });
  assert.equal(p.varbits.get(3284), 1, 'login agrees with the progression send');
});

test('Contact: Maisa stops replaying the quiz once Osman has been sent for', () => {
  const h = harness('../plugins/quests/quests/Contact.Quest');
  const p = player();
  const maisa = { getLocation: () => new core.Location(2258, 4317, 0) };

  h.quest.setStage(p, 50);
  assert.equal(h.variant({ player: p, npcId: 3876, npc: maisa }), 'kaleef-s-corpse-talking-to-maisa');
  h.quest.setStage(p, 60);
  assert.equal(
    h.variant({ player: p, npcId: 3876, npc: maisa }),
    'kaleef-s-corpse-talking-to-maisa-again-after-correctly-answering-but-before-speaking-to-osman'
  );
  h.quest.setStage(p, 90);
  assert.equal(h.variant({ player: p, npcId: 3876, npc: maisa }), null);
});

test('Contact: the chasm boss ladder is a real route into the Giant Scarab lair', () => {
  const h = harness('../plugins/quests/quests/Contact.Quest');
  const p = player();
  h.quest.setStage(p, 0);
  const locked = { player: p, objectId: 20287, handled: false };
  h.emit('ladders:climb', locked);
  assert.equal(locked.handled, true);
  assert.notEqual(p.getLocation().getY(), 4298, 'the boss ladder is locked before Jex is told');

  h.quest.setStage(p, 40);
  const open = { player: p, objectId: 20287, handled: false };
  h.emit('ladders:climb', open);
  assert.equal(open.handled, true);
  assert.deepEqual(p.animations, [827], 'the climb plays first (capture tick 2402)');
  assert.notEqual(p.getLocation().getY(), 4298, 'and the move waits a tick');
  h.tick(1);
  assert.deepEqual([p.getLocation().getX(), p.getLocation().getY()], [2297, 4298]);
  assert.equal(h.transcripts.length, 0, 'the ordinary chasm descent does not replay cut scene 3');

  const before = p.getLocation();
  h.quest.setStage(p, 90);
  const prepared = { player: p, objectId: 20287, handled: false };
  h.emit('ladders:climb', prepared);
  assert.equal(prepared.handled, true);
  assert.deepEqual(p.animations, [827], 'cut scene 3 starts with no climb (capture tick 2403)');
  assert.equal(p.getLocation(), before, 'the cut scene moves the player into its copy, not to the landing');
});

test('Beneath Cursed Sands: Maisa falls back to her generic dialogue after completion', () => {
  const h = harness('../plugins/quests/quests/BeneathCursedSands.Quest');
  const p = player();
  for (const stage of [90, 102, 106, 108]) {
    h.quest.setStage(p, stage);
    assert.equal(
      h.variant({ player: p, npcId: 11474, npc: { getLocation: () => new core.Location(3378, 2794, 0) } }),
      null,
      `stage ${stage} is the High Priest finale, not a Maisa replay`
    );
  }
});

test('Contact: captured varbit milestones use 10/20 for the opening', () => {
  const h = harness('../plugins/quests/quests/Contact.Quest');
  const p = player();
  h.action(p, 4206, 'DFAYNr');
  assert.equal(h.quest.getStage(p), 10);
  assert.ok(p.lastBuilder, 'the bridge scene holds the chat behind its fade (capture tick 951)');
  h.action(p, 4206, 'tEWAER');
  assert.equal(h.quest.getStage(p), 10, 'inside the scene contact 20 waits for eight ticks after Fire! (tests/contact-scenes.test.cjs)');

  const outside = player();
  h.quest.setStage(outside, 10);
  h.action(outside, 4206, 'tEWAER');
  assert.equal(h.quest.getStage(outside), 20, 'with no scene playing the end of its transcript still moves it on');
});

test('Contact: the recorded temple ladder and trapdoor landings are preserved', () => {
  const h = harness('../plugins/quests/quests/Contact.Quest');
  const p = player();
  h.quest.setStage(p, 40);
  h.emit('ladders:climb', { player: p, objectId: 20275, handled: false });
  h.tick(1);
  assert.deepEqual([p.getLocation().getX(), p.getLocation().getY()], [2765, 5131]);
  h.emit('ladders:climb', { player: p, objectId: 20340, handled: false });
  const warning = h.transcripts.at(-1);
  assert.equal(warning[4], 'the-sect-of-scabaras-talking-to-sophanem-guard-when-entering-the-tunnels',
    'the bank guard warns the player before the descent (capture tick 1162)');
  const steps = warning[5](['Be careful down there!', 'I will, I will.', 'Good luck!']);
  assert.deepEqual(steps.slice(0, -1), ['Be careful down there!', 'I will, I will.', 'Good luck!'], 'the whole warning the first time');
  assert.equal(steps.at(-1).id, 'contact:trapdoor-descent');
  assert.deepEqual([p.getLocation().getX(), p.getLocation().getY()], [2765, 5131], 'still in the cellar while he talks');
  const descent = h.action(p, 3881, 'contact:trapdoor-descent');
  assert.equal(descent.end, true);
  h.tick(1);
  assert.deepEqual([p.getLocation().getX(), p.getLocation().getY(), p.getLocation().getZ()], [2166, 4409, 2]);
  assert.equal(p.varbits.get(3279), 1, 'been_downstairs on the descent (capture tick 1268)');

  h.emit('ladders:climb', { player: p, objectId: 20340, handled: false });
  assert.deepEqual(h.transcripts.at(-1)[5](['Be careful down there!', 'I will, I will.']).slice(0, -1), ['Be careful down there!'],
    'later visits: his first line only (capture tick 1932)');
});

test('Contact: the chasm traps are the Traps.Contact module\'s (tests/contact-traps.test.cjs)', () => {
  const h = harness('../plugins/quests/quests/Contact.Quest');
  const p = player();
  assert.ok((h.hooks.onObjectInteraction ?? []).includes('Trap'), 'Evade/Disable registered by name');
  assert.ok((h.hooks.onZoneEnter ?? []).length >= 10, 'one zone per trap floor');
  const trap = h.object(p, 20271);
  assert.equal(trap.handled, false, 'no random message from the quest file');
});

test('Contact: login restores the captured city, dungeon and Maisa visibility bits', () => {
  const h = harness('../plugins/quests/quests/Contact.Quest');
  const p = player();
  h.quest.setStage(p, 130);
  login(h, { player: p });
  assert.equal(p.varbits.get(3275), 1, 'people visibility is set');
  assert.equal(p.varbits.get(3276), 1, 'bankers appear after completion');
  assert.equal(p.varbits.get(3279), 1, 'dungeon entry flag survives login');
  assert.equal(p.varbits.get(3284), 1, 'Maisa stays hidden after the boss');
  assert.equal(p.varbits.get(13866), 1);
  assert.equal(p.varbits.get(13867), 1);
  assert.equal(p.varbits.get(13868), 1);
  assert.equal(p.varbits.get(13869), 1);
  assert.equal(p.varbits.get(13870), 1);
  assert.equal(p.varbits.get(13871), 1);

  const sentBack = player();
  h.quest.setStage(sentBack, 120);
  login(h, { player: sentBack });
  assert.equal(sentBack.varbits.get(3275), 1, 'Osman sending the player back opens the city before completion');
  assert.equal(sentBack.varbits.get(3276), 0, 'the bankers wait for completion');
});

test('Contact: actual transcript choice and condition events credit both Maisa answers', () => {
  for (const npcId of [3876, 6164]) {
    const h = harness('../plugins/quests/quests/Contact.Quest');
    const p = player();
    h.quest.setStage(p, 50);
    const choices = ['Draynor Village.', 'Leela.'];
    const previousConditions = [...PluginManager.npcDialogueConditionHooks];
    for (const handler of h.hooks.onNpcDialogueCondition ?? []) PluginManager.npcDialogueConditionHooks.push({ pluginName: 'Contact.Quest', handler });
    h.api.sendMultiChatboxPrompt = (player, title, ...pairs) => {
      const wanted = choices.shift();
      const index = pairs.indexOf(wanted);
      assert.ok(index >= 0, `missing option ${wanted} in ${pairs.filter(x => typeof x === 'string')}`);
      pairs[index + 1]();
      return true;
    };
    let current;
    const manager = {
      reset() {}, advance() {}, getCurrent: () => current,
      startDialogues(chain) {
        current = chain;
        for (const entry of [...chain.getDialogues().values()].sort((a, b) => a.getIndex() - b.getIndex())) {
          if (current !== chain) break;
          if (entry.constructor.name === 'ActionDialogue') entry.send(p);
          else entry.send?.(p);
        }
      },
    };
    p.getDialogueManager = () => manager;
    const { loadTranscripts } = require('../plugins/quests/QuestRuntime');
    const record = loadTranscripts(h.api)['Contact!'];
    const { startDialogue } = require('../plugins/npcs/NpcDialogues.plugin');
    const definition = { getName: () => 'Maisa', getId: () => npcId };
    const event = { player: p, npcId, definition };
    startDialogue(h.api, event, record.variants['kaleef-s-corpse-talking-to-maisa'], record.branches, {
      player: p, npc: event.npc, npcId, definition, pages: [{ page: 'Contact!', variants: ['kaleef-s-corpse-talking-to-maisa'] }],
    });
    try {
      assert.equal(h.quest.getStage(p), 60, `both correct answers must advance 50 -> 60 for npc ${npcId}`);
    } finally {
      PluginManager.npcDialogueConditionHooks.splice(0, PluginManager.npcDialogueConditionHooks.length, ...previousConditions);
    }
  }
});
test('Contact: the body gives the parchment in an item box; reading it is contact 50', () => {
  const h = harness('../plugins/quests/quests/Contact.Quest');
  const p = player();
  h.quest.setStage(p, 40);
  const search = h.object(p, 44597);
  assert.equal(search.handled, true);
  assert.equal(p.items.get(I.PARCHMENT), 1);
  assert.equal(h.quest.getStage(p), 40, 'searching leaves contact at 40 (capture tick 1472)');
  assert.equal(p.varbits.get(13867), 1, 'found_kaleef');
  const box = [...p.lastBuilder.getDialogues().values()][0];
  assert.equal(box.constructor.name, 'ItemStatementDialogue');
  h.itemAction(p, I.PARCHMENT, 'Read');
  assert.deepEqual(p.interfaces, [498], 'contact_scroll_blood');
  assert.equal(h.quest.getStage(p), 50, 'reading it is contact 50 (capture tick 1478)');
});

test('Contact: the opening "Yes." does not skip the after-the-cut-scene talk', () => {
  const h = harness('../plugins/quests/quests/Contact.Quest');
  const p = player();
  h.api.onCustomEvent('quest:is-complete', request => { request.complete = true; });
  h.emit('npc-dialogue:choice', { player: p, npcId: 4206, option: 'Yes.' });
  h.quest.setStage(p, 20);
  assert.equal(h.variant({ player: p, npcId: 4206 }), 'starting-out-talking-to-high-priest-after-the-cutscene');
  h.emit('npc-dialogue:choice', { player: p, npcId: 4206, option: 'Is there any way into Menaphos from below?' });
  assert.match(h.variant({ player: p, npcId: 4206 }), /talking-to-the-high-priest-again-before-asking/, 'the menu was seen');
});

test('Contact: stages 30 and 40 and the progress varbits move on the lines live moves them on', () => {
  const h = harness('../plugins/quests/quests/Contact.Quest');
  const p = player();
  const line = (npcId, text, key = 'before') => {
    const request = { player: p, npcId, step: { type: 'line', text } };
    h.emit('npc-dialogue:line', request);
    request[key]?.();
    return request;
  };
  h.quest.setStage(p, 20);
  h.emit('npc-dialogue:choice', { player: p, npcId: 4206, option: 'Is there any way into Menaphos from below?' });
  assert.equal(h.quest.getStage(p), 20, 'the menu option alone moves nothing');
  line(4206, "Well... I don't know. I'm open to any ideas you have.");
  assert.equal(p.varbits.get(13866), 1, 'discussed_menaphos (capture tick 1037)');
  line(4206, 'In fact, now that I think about it, I recall a rumour that the temple was actually once home to the sect.');
  assert.equal(h.quest.getStage(p), 30, 'capture tick 1106');
  line(3875, "Oh, it's also very dark down there. You should take some sort of light source and a tinderbox with you.");
  assert.equal(h.quest.getStage(p), 40, 'on Jex\'s line, before his menu (capture tick 1194)');
  line(3876, "That's right... I'm Maisa. You know Osman?", 'after');
  assert.equal(p.varbits.get(13868), 1, 'met_maisa as her line is continued (capture tick 1574)');
  line(4286, 'Give me two hours. If I\'m not back by then, come and look for me.');
  assert.equal(p.varbits.get(13870), 1, 'osman_met (capture tick 2082)');
  line(4206, "Disguised among the dead? That's quite ingenious. I'm glad to hear they're home safe.");
  assert.equal(p.varbits.get(13871), 1, 'told_priest (capture tick 2939)');
  h.quest.setStage(p, 40);
  line(4206, 'In fact, now that I think about it, I recall a rumour that the temple was actually once home to the sect.');
  assert.equal(h.quest.getStage(p), 40, 'a replayed line moves nothing back');
});

function lampMenu(p) {
  assert.ok(p.lastBuilder, 'lamp Rub should open a dialogue menu');
  return [...p.lastBuilder.getDialogues().values()].find(entry => typeof entry.getOptions === 'function');
}

function putLamp(p, slot) {
  const item = new core.Item(I.COMBAT_LAMP, 1);
  p.slots[slot] = item;
  p.items.set(I.COMBAT_LAMP, 1);
  return item;
}

test('Contact: Combat lamp Rub grants two 7000 XP wishes and deletes after the second', () => {
  const h = harness('../plugins/quests/quests/Contact.Quest');
  const p = player();
  putLamp(p, 5);

  const rub = h.itemAction(p, I.COMBAT_LAMP, 'Rub', 5);
  assert.equal(rub.handled, true);
  let menu = lampMenu(p);
  assert.equal(menu.getTitle(), '<col=000080>Which stat do you wish for?');
  assert.deepEqual(menu.getOptions(), ['Attack.', 'Strength.', 'Defence.', 'Hitpoints.', 'Another wish.']);

  menu.execute(2); // Strength.
  assert.equal(p.xpBySkill.get(core.Skill.STRENGTH), 7000);
  assert.equal(p.varbits.get(3287), 1);
  assert.equal(p.slots[5]?.getId(), I.COMBAT_LAMP, 'first wish keeps the lamp');
  menu.execute(2); // repeated confirm on the consumed menu
  assert.equal(p.xpBySkill.get(core.Skill.STRENGTH), 7000, 'repeated Rub choice cannot double-pay');

  h.itemAction(p, I.COMBAT_LAMP, 'Rub', 5);
  lampMenu(p).execute(5); // Another wish.
  menu = lampMenu(p);
  assert.equal(menu.getTitle(), '<col=000080>Which stat do you wish for?');
  assert.deepEqual(menu.getOptions(), ['Ranged.', 'Magic.', 'Nothing at the moment.', 'Previous wishes.']);
  menu.execute(1); // Ranged.
  assert.equal(p.xpBySkill.get(core.Skill.RANGED), 7000);
  assert.equal(p.varbits.get(3287), 2);
  assert.equal(p.slots[5], undefined, 'second wish deletes the lamp');
  assert.ok(p.messages.includes('The lamp dissipates into smoke that drifts away.'));

  p.lastBuilder = null;
  h.itemAction(p, I.COMBAT_LAMP, 'Rub', 5);
  assert.equal(p.lastBuilder, null, 'third wish cannot open a reward menu');
});

test('Contact: Combat lamp menus keep the lamp without XP (nothing, relog, moved/gone, XP blocked)', () => {
  const h = harness('../plugins/quests/quests/Contact.Quest');

  // Nothing at the moment / Previous wishes.
  let p = player();
  putLamp(p, 5);
  h.itemAction(p, I.COMBAT_LAMP, 'Rub', 5);
  lampMenu(p).execute(5);
  lampMenu(p).execute(3); // Nothing at the moment.
  assert.equal(p.varbits.get(3287) ?? 0, 0);
  assert.equal(p.slots[5]?.getId(), I.COMBAT_LAMP);
  h.itemAction(p, I.COMBAT_LAMP, 'Rub', 5);
  lampMenu(p).execute(5);
  lampMenu(p).execute(4); // Previous wishes.
  assert.deepEqual(lampMenu(p).getOptions(), ['Attack.', 'Strength.', 'Defence.', 'Hitpoints.', 'Another wish.']);

  // Relog syncs the persisted wish count to varbit 3287.
  p.attributes.set('contact:lamp-wishes', 1);
  p.varbits.delete(3287);
  login(h, { player: p });
  assert.equal(p.varbits.get(3287), 1);

  // Moved after the menu opened: no XP, nothing consumed.
  p = player();
  putLamp(p, 5);
  h.itemAction(p, I.COMBAT_LAMP, 'Rub', 5);
  const movedMenu = lampMenu(p);
  p.slots[6] = p.slots[5]; p.slots[5] = undefined;
  movedMenu.execute(1);
  assert.equal(p.xpBySkill.get(core.Skill.ATTACK), undefined);
  assert.equal(p.varbits.get(3287) ?? 0, 0);
  assert.equal(p.slots[6]?.getId(), I.COMBAT_LAMP);

  // Replaced by a different Item instance with the same id: stale menu rejects.
  p = player();
  putLamp(p, 5);
  h.itemAction(p, I.COMBAT_LAMP, 'Rub', 5);
  const replacedMenu = lampMenu(p);
  p.slots[5] = new core.Item(I.COMBAT_LAMP, 1);
  replacedMenu.execute(1);
  assert.equal(p.xpBySkill.get(core.Skill.ATTACK), undefined);
  assert.equal(p.varbits.get(3287) ?? 0, 0);
  assert.equal(p.slots[5]?.getId(), I.COMBAT_LAMP);

  // Item gone before confirmation: no XP and no varbit change.
  p = player();
  putLamp(p, 5);
  h.itemAction(p, I.COMBAT_LAMP, 'Rub', 5);
  const goneMenu = lampMenu(p);
  p.slots[5] = undefined; p.items.set(I.COMBAT_LAMP, 0);
  goneMenu.execute(1);
  assert.equal(p.xpBySkill.get(core.Skill.ATTACK), undefined);
  assert.equal(p.varbits.get(3287) ?? 0, 0);

  // XP blocked: keep the lamp and let the player retry.
  p = player();
  putLamp(p, 5);
  p.blockXp = true;
  h.itemAction(p, I.COMBAT_LAMP, 'Rub', 5);
  lampMenu(p).execute(1);
  assert.equal(p.varbits.get(3287) ?? 0, 0);
  assert.equal(p.slots[5]?.getId(), I.COMBAT_LAMP);
  assert.ok(p.messages.includes('You cannot gain experience in that skill right now.'));
});

test('Contact: the canonical Maisa spawn is the captured chasm tile', () => {
  const spawns = require('../data/definitions/npc-spawns.json');
  const maisa = spawns.filter(entry => entry.id === 6164);
  assert.deepEqual(maisa.map(({ x, y }) => [x, y]), [[2258, 4317]]);
});
test('Beneath Cursed Sands: captured boss-area tiles are walkable and connected on the real map', () => {
  const { RegionManager } = require('../dist/game/collision/RegionManager');
  const { CacheDefinitions } = require('../dist/game/cache/CacheDefinitions');
  RegionManager.loadMapFiles(3420, 9248, true);
  const at = (x, y) => new core.Location(x, y, 2);
  assert.equal(RegionManager.blocked(at(3420, 9248), null), false, 'keyed landing walkable');
  assert.equal(RegionManager.blocked(at(3411, 9251), null), false, 'champion tile walkable');
  assert.equal(RegionManager.blocked(at(3407, 9248), null), false, 'High Priest tile walkable');
  const seen = new Set(['3420,9248']);
  const queue = [[3420, 9248]];
  const goals = new Set(['3411,9251', '3407,9248']);
  const reached = new Set();
  while (queue.length) {
    const [x, y] = queue.shift();
    if (goals.has(`${x},${y}`)) reached.add(`${x},${y}`);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy, key = `${nx},${ny}`;
      if (seen.has(key) || nx < 3380 || nx > 3450 || ny < 9230 || ny > 9270) continue;
      if (RegionManager.blocked(at(nx, ny), null)) continue;
      seen.add(key);
      queue.push([nx, ny]);
    }
  }
  assert.ok(reached.has('3411,9251'), 'champion reachable from the landing');
  assert.ok(reached.has('3407,9248'), 'High Priest reachable from the landing');
  const closed = CacheDefinitions.getObject(43960);
  const open = CacheDefinitions.getObject(43964);
  assert.ok(closed.actions.includes('Open'));
  assert.deepEqual(open.models, closed.models);
  assert.ok(!open.actions?.some(Boolean), '43964 is the actionless open leaf');
  assert.equal(CacheDefinitions.getNpc(11483).name, 'Champion of Scabaras');
});
test('Beneath Cursed Sands: captured Akh/Osman tiles are walkable and connected', () => {
  const { RegionManager } = require('../dist/game/collision/RegionManager');
  RegionManager.loadMapFiles(3369, 2803, true);
  const at = (x, y) => new core.Location(x, y, 0);
  for (const [x, y] of [[3368, 2788], [3369, 2803], [3369, 2805], [3371, 2801]]) {
    assert.equal(RegionManager.blocked(at(x, y), null), false, `${x},${y} walkable`);
  }
  const seen = new Set(['3369,2803']);
  const queue = [[3369, 2803]];
  const goals = new Set(['3369,2805', '3371,2801']);
  const reached = new Set();
  while (queue.length) {
    const [x, y] = queue.shift();
    if (goals.has(`${x},${y}`)) reached.add(`${x},${y}`);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy, key = `${nx},${ny}`;
      if (seen.has(key) || nx < 3350 || nx > 3390 || ny < 2770 || ny > 2820) continue;
      if (RegionManager.blocked(at(nx, ny), null)) continue;
      seen.add(key);
      queue.push([nx, ny]);
    }
  }
  assert.ok(reached.has('3369,2805'), 'player can reach the Akh');
  assert.ok(reached.has('3371,2801'), 'player can reach Osman');
});
test('Beneath Cursed Sands: stepping stone/lily cache and map support the captured cross', () => {
  const { RegionManager } = require('../dist/game/collision/RegionManager');
  const { CacheDefinitions } = require('../dist/game/cache/CacheDefinitions');
  const stone = CacheDefinitions.getObject(43988);
  assert.equal(stone.name, 'Stepping stone');
  assert.ok(stone.actions.includes('Cross'));
  const lily = CacheDefinitions.getObject(43984);
  assert.equal(lily.name, 'Lily');
  assert.ok(lily.actions.includes('Pick'));
  const placed = CacheDefinitions.getObject(44593);
  assert.ok(!placed.actions?.some(Boolean), '44593 is the actionless placed lily loc');
  RegionManager.loadMapFiles(3353, 2923, true);
  for (const [x, y] of [[3353, 2921], [3353, 2926]]) {
    assert.equal(RegionManager.blocked(new core.Location(x, y, 0), null), false, `${x},${y} walkable`);
  }
});
test('Beneath Cursed Sands: full inventory refuses urn removal without state loss', () => {
  const h = harness('../plugins/quests/quests/BeneathCursedSands.Quest');
  const p = player();
  const { CacheDefinitions } = require('../dist/game/cache/CacheDefinitions');
  const raw = CacheDefinitions.getObject(43979);
  const urn = { ...raw, getId: () => raw.id, getName: () => raw.name, getInteractions: () => raw.actions };
  h.quest.setStage(p, 46);
  p.attributes.set('beneath-cursed-sands:urns', 4 << 8);
  p.full = true;
  h.object(p, 43979, 1, urn, new core.Location(3394, 9247, 0));
  h.action(p, 11474, 'T-XWqk');
  assert.equal(p.attributes.get('beneath-cursed-sands:urns'), 4 << 8);
  assert.equal(p.items.get(I.SCARAB_EMBLEM) ?? 0, 0);
});

test('Contact: completed Jex uses his canonical standard dialogue', () => {
  const h = harness('../plugins/quests/quests/Contact.Quest');
  const p = player();
  h.quest.setStage(p, 130);
  assert.equal(h.variant({ player: p, npcId: 3875, npc: {} }), 'standard-dialogue');
});
test('Beneath Cursed Sands: real Inventory full bag preserves the urn on Remove', async () => {
  const h = harness('../plugins/quests/quests/BeneathCursedSands.Quest');
  const p = player();
  const { CacheDefinitions } = require('../dist/game/cache/CacheDefinitions');
  const { Inventory } = require('../dist/game/model/container/impl/Inventory');
  const { Item } = require('../dist/game/model/Item');
  const inv = new Inventory(p);
  for (let slot = 0; slot < 28; slot++) inv.setItem(slot, new Item(1000 + slot, 1));
  p.getInventory = () => inv;
  const raw = CacheDefinitions.getObject(43979);
  const urn = { ...raw, getId: () => raw.id, getName: () => raw.name, getInteractions: () => raw.actions };
  h.quest.setStage(p, 46);
  p.attributes.set('beneath-cursed-sands:urns', 4 << 8);
  h.object(p, 43979, 1, urn, new core.Location(3394, 9247, 0));
  h.action(p, 11474, 'T-XWqk');
  assert.equal(p.attributes.get('beneath-cursed-sands:urns'), 4 << 8);
  assert.equal(inv.getAmount(I.SCARAB_EMBLEM), 0);
});

