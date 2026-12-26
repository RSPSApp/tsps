// From server/: node --test tests/qh728-q019.test.cjs (no build needed; plugins load from source).
// QH q019 The Depths of Despair: its handlers against a fake player: the varbits a login sends, the requirements, and
// whose the people it shares with A Kingdom Divided are. The quest itself is played with
// packets in depths-of-despair-capture.test.cjs.
const assert = require('node:assert/strict');
const { test, before } = require('node:test');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
require(root + '/dist/Server').Server.installProductionPathResolver();
const { PluginManager } = require(root + '/dist/plugins/PluginManager');
const core = PluginManager.getCoreApi();
const runtime = require(root + '/plugins/quests/QuestRuntime');
const noop = () => {};

const I = core.ItemIdentifiers;
const N = core.NpcIdentifiers;
const VARBIT_STAGE = 6027;
const VARBIT_REWARD = 6028;
const VARBIT_ARTUR_HOME = 12153;
const QUEST_STAGE_ATTRIBUTE = 'quest.the_depths_of_despair.stage';
// The native wire (Quest Helper's loadSteps keys) names the next action: 4 enter
// the caves, 6 descend them, 7 speak to Artur, 8 kill the snake, 9 search the
// chest, 10 return to the Lord, 11 complete.
const CANONICAL_WIRE = { 0: 0, 1: 1, 2: 2, 3: 3, 4: 4, 5: 8, 6: 9, 7: 10, 8: 10, 9: 11 };
let H;

before(async () => {
  const { CachePipeline } = require(root + '/dist/game/cache/CachePipeline');
  await CachePipeline.initialize(root);
  H = harness();
});

function makePlayer({ freeSlots = 28, levels = new Map(), clientOfKourend = true } = {}) {
  const attributes = new Map();
  const items = new Map();
  const sends = [];
  const varbits = new Map();
  const messages = [];
  const xp = [];
  const moves = [];
  const spawned = [];
  const removed = [];
  let location = new core.Location(1782, 3571, 0);
  let free = freeSlots;
  const sender = new Proxy({}, {
    get: (_target, prop) => {
      if (prop === 'sendVarbit') {
        return (id, value) => { sends.push(['varbit', id, value]); varbits.set(id, value); return sender; };
      }
      if (prop === 'getVarbit') return (id) => varbits.get(id) ?? 0;
      return (...args) => { sends.push([String(prop), ...args]); return sender; };
    },
  });
  const p = {
    items, attrs: attributes, sends, varbits, messages, xp, moves, spawned, removed,
    clientOfKourend,
    getAttribute: (key) => attributes.get(key),
    setAttribute: (key, value) => attributes.set(key, value),
    getUsername: () => 'QH q019',
    isPlayer: () => true,
    isNpc: () => false,
    getPrivateArea: () => null,
    getLocation: () => location,
    moveTo: (to) => { location = to; moves.push([to.getX(), to.getY(), to.getZ()]); },
    setLocation(x, y, z = 0) { location = new core.Location(x, y, z); },
    getPacketSender: () => sender,
    sendMessage: (message) => messages.push(String(message)),
    getDialogueManager: () => ({ isActive: () => false, getCurrent: () => null, startDialogues: noop, reset: noop }),
    getSkillManager: () => ({
      getMaxLevel: (skill) => levels.get(skill.getIndex()) ?? 99,
      getCurrentLevel: (skill) => levels.get(skill.getIndex()) ?? 99,
      addExperiences: (skill, amount) => xp.push([skill.getIndex(), amount]),
    }),
    getInventory: () => ({
      getAmount: (id) => items.get(id) ?? 0,
      contains: (id) => (items.get(id) ?? 0) > 0,
      isFull: () => free <= 0,
      getFreeSlots: () => free,
      getItems: () => [],
      adds: (id, amount = 1) => {
        if (!items.has(id)) {
          if (free <= 0) {
            messages.push("You couldn't hold all those items.");
            return;
          }
          free--;
        }
        items.set(id, (items.get(id) ?? 0) + amount);
      },
      // The real signature: forceAdd(player, item).
      forceAdd: (player, item) => {
        const id = item.getId?.() ?? item.id, amount = item.getAmount?.() ?? item.amount ?? 1;
        items.set(id, (items.get(id) ?? 0) + amount);
      },
      deleteNumber: (id, amount = 1) => {
        const before = items.get(id) ?? 0;
        const after = Math.max(0, before - amount);
        if (before > 0 && after === 0) free++;
        items.set(id, after);
      },
    }),
    getEquipment: () => ({ get: () => null, getAmount: () => 0, getItems: () => [] }),
    setFreeSlots(value) { free = value; },
    setFull() { free = 0; },
  };
  return p;
}

const DEPTHS_PLUGIN = root + '/plugins/quests/quests/DepthsOfDespair.Quest';
const AKD_PLUGIN = root + '/plugins/quests/quests/AKingdomDivided.Quest';

function harness(plugins = [DEPTHS_PLUGIN]) {
  const hooks = {};
  const spawned = [];
  const removed = [];
  const questsBefore = new Set(runtime.getRegisteredQuests());
  const api = new Proxy({
    core: { ...core, TaskManager: undefined },
    persistAttribute: noop,
    onCustomEvent: (key, fn) => (hooks[key] ??= []).push(fn),
    emitCustomEvent: (key, event) => {
      if (key === 'quest:is-complete' && event?.key === 'client_of_kourend') {
        event.complete = H?.player?.clientOfKourend ?? true;
        return;
      }
      if (key === 'quest:get-stage' && event?.player) {
        const quest = runtime.getRegisteredQuests().find((entry) =>
          !questsBefore.has(entry) && entry.key === event.key);
        if (quest) event.stage = quest.getStage(event.player);
      }
      (hooks[key] ?? []).forEach((fn) => fn(event));
    },
    spawnNpc: (definition) => {
      const npc = {
        ...definition,
        getId: () => definition.id,
        getLocation: () => new core.Location(definition.x, definition.y, definition.z ?? 0),
        isRegistered: () => true,
        getOwner: () => definition.owner ?? null,
      };
      spawned.push(npc);
      return npc;
    },
    removeNpc: (npc) => { removed.push(npc); },
  }, {
    get: (target, key) => target[key] ?? ((...args) => {
      const fn = args.find((arg) => typeof arg === 'function');
      (hooks[key] ??= []).push({ args, fn });
    }),
  });
  // The registered order matters: Quests.plugin.js registers A Kingdom Divided
  // before The Depths of Despair, so AKD answers the shared NPCs first.
  for (const plugin of plugins) require(plugin)(api);
  const quest = runtime.getRegisteredQuests().findLast((entry) => entry.key === 'the_depths_of_despair');
  const call = (key, event) => {
    for (const entry of hooks[key] ?? []) (typeof entry === 'function' ? entry : entry.fn)?.(event);
  };
  return { api, hooks, spawned, removed, quest, call, player: null };
}

/** PluginManager.emitNpcDialogueVariant: the first registered plugin that answers wins. */
function dispatchVariant(harnessRef, event) {
  for (const entry of harnessRef.hooks.onNpcDialogueVariant ?? []) {
    const result = (typeof entry === 'function' ? entry : entry.fn)?.(event);
    if (result) return result;
  }
  return null;
}

function npcAt(x, y, z = 0) {
  return { getLocation: () => new core.Location(x, y, z) };
}

test('login replays canonical wire values for every existing durable stage', () => {
  for (let stage = 0; stage <= 9; stage++) {
    const p = makePlayer();
    p.attrs.set(QUEST_STAGE_ATTRIBUTE, stage);
    p.sends.length = 0;
    for (const hook of H.hooks.onPlayerLogin ?? []) hook.fn?.({ player: p });
    assert.equal(p.varbits.get(VARBIT_STAGE), CANONICAL_WIRE[stage], `stage ${stage} -> varbit ${CANONICAL_WIRE[stage]}`);
    assert.equal(p.varbits.get(VARBIT_ARTUR_HOME), stage >= 7 ? 1 : 0, `Artur visibility at stage ${stage}, logged in outside the caves`);
    assert.equal(p.varbits.get(VARBIT_REWARD), stage >= 9 ? 1 : 0, `reward flag at stage ${stage}`);
  }
});

test('the start asks for Client of Kourend and an unboosted 18 Agility, and the hand-in for the Accord', () => {
  const condition = H.hooks.onNpcDialogueCondition.at(-1).fn;
  const skills = (max, current) => () => ({ getMaxLevel: () => max, getCurrentLevel: () => current });
  for (const [clientOfKourend, max, current, meets] of [[false, 18, 18, false], [true, 17, 20, false], [true, 18, 1, true]]) {
    const p = makePlayer({ clientOfKourend });
    H.player = p;
    p.getSkillManager = skills(max, current);
    assert.deepEqual(['TrbpPj', 'Kac5Aj'].map((stepId) => condition({ player: p, stepId })), [meets, !meets]);
  }
  const p = makePlayer();
  assert.deepEqual(['AsCy-M', 'ke_p6B'].map((stepId) => condition({ player: p, stepId })), [false, true]);
  p.items.set(I.ROYAL_ACCORD_OF_TWILL, 1);
  assert.deepEqual(['AsCy-M', 'ke_p6B'].map((stepId) => condition({ player: p, stepId })), [true, false]);
});

test('shared Hosidius NPCs yield to A Kingdom Divided and use its post-quest variants', () => {
  const h = harness([AKD_PLUGIN, DEPTHS_PLUGIN]);
  const p = makePlayer();
  H.player = p;
  const akd = runtime.getRegisteredQuests().findLast((entry) => entry.key === 'a_kingdom_divided');
  h.quest.setStage(p, 9);
  p.items.set(I.LUNCH_BY_THE_LANCALLIUMS, 1);
  const house = npcAt(1782, 3571, 0);
  const select = (npcId) => dispatchVariant(h, { player: p, npcId, npc: house });

  akd.setStage(p, 100);
  assert.equal(select(N.LORD_KANDUR_HOSIDIUS), 'standard-dialogue',
    'A Kingdom Divided only owns the Lord in the stages it plays him in');

  akd.setStage(p, 110);
  assert.equal(select(N.LORD_KANDUR_HOSIDIUS), 'the-houses-of-kourend-talking-to-lord-kandur-hosidius',
    'A Kingdom Divided owns Lord Kandur in its own stage window');

  akd.setStage(p, 150);
  assert.equal(select(N.LORD_KANDUR_HOSIDIUS), 'standard-dialogue');
  assert.equal(select(N.ELENA_HOSIDIUS),
    'standard-dialogue-after-completing-a-kingdom-divided');
  assert.equal(select(N.BUTLER_JARVIS), 'after-completing-a-kingdom-divided');
  assert.equal(select(N.CHEF_OLIVIA),
    'standard-dialogue-after-completing-a-kingdom-divided');
  assert.equal(select(N.ARTUR_HOSIDIUS),
    'standard-dialogue-after-the-completion-of-a-kingdom-divided');
});

test('the registered Lord dialogue belongs to A Kingdom Divided only in its own stage windows', () => {
  // Quests.plugin.js registers A Kingdom Divided before The Depths of Despair,
  // so AKD answers first and the Depths variants are the fallback.
  const h = harness([AKD_PLUGIN, DEPTHS_PLUGIN]);
  const p = makePlayer();
  H.player = p;
  const house = npcAt(1782, 3571, 0);
  const talk = (akdStage, depthsStage) => {
    p.attrs.set('quest.a_kingdom_divided.stage', akdStage);
    h.quest.setStage(p, depthsStage);
    return dispatchVariant(h, { player: p, npcId: N.LORD_KANDUR_HOSIDIUS_4, npc: house });
  };

  const publicStage = { player: p, key: 'a_kingdom_divided', stage: null };
  h.api.emitCustomEvent('quest:get-stage', publicStage);
  assert.equal(publicStage.stage, 0, 'the registered public query reports the current AKD stage');

  // Inside AKD's stage ranges AKD owns the conversation.
  assert.equal(talk(110, 8), 'the-houses-of-kourend-talking-to-lord-kandur-hosidius',
    'AKD stage 110 is the Houses of Kourend window');
  const stage110 = { player: p, key: 'a_kingdom_divided', stage: null };
  h.api.emitCustomEvent('quest:get-stage', stage110);
  assert.equal(stage110.stage, 110, 'A Kingdom Divided supplies its stage through the public query');
  assert.equal(talk(138, 8), 'the-new-royal-accord-talking-to-lord-hosidius',
    'AKD stage 138 is the new Royal Accord window');
  const accord = talk(146, 8);
  assert.equal(accord, 'the-new-royal-accord-talking-to-lord-hosidius-talking-to-lord-hosidius-again',
    'AKD stage 146 is the arrest window');
  // Outside them AKD declines and the Depths of Despair keeps the Lord.
  for (const akdStage of [1, 50, 100, 119, 120, 121]) {
    assert.equal(talk(akdStage, 8), 'finishing-up-returning-to-lord-hosidius',
      `the Depths hand-in stays available at A Kingdom Divided stage ${akdStage}`);
    assert.equal(talk(akdStage, 0), 'starting-off',
      `the Depths start stays available at A Kingdom Divided stage ${akdStage}`);
  }
});

test('without the public A Kingdom Divided responder, the Lord uses its public stage default', () => {
  const p = makePlayer();
  H.player = p;
  const house = npcAt(1782, 3571, 0);
  const select = H.hooks.onNpcDialogueVariant.at(-1).fn;
  p.attrs.set('quest.a_kingdom_divided.stage', 110);
  assert.equal(select({ player: p, npcId: N.LORD_KANDUR_HOSIDIUS, npc: house }), null,
    'Depths ignores another plugin\'s private player attribute when no public responder is registered');
});
