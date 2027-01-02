// Run after `yarn build`: node --test tests/quest-dialogue.test.cjs
//
// Walks every quest plugin's dialogue resolvers against the transcript data:
//  - for every NPC id in the index and every stage, a variant the selector returns
//    must exist on the page it names (catches wrong/missing variant ids), and
//  - every prose condition on a page the quest drives must be answerable without
//    throwing (catches typo'd condition text / broken inventory reads).
//
// This checks variant references in the surveyed fixture states; it does not prove
// that all dialogue branches are playable or replace registered-runner/native tests.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test, before } = require('node:test');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
// Quest stage updates render cache-backed quest-list metadata. Keep one live store
// for the whole file so cached definitions and RegionManager share its lifetime.
before(async () => {
  await require('../dist/game/cache/CachePipeline').CachePipeline.initialize(require('node:path').resolve(__dirname, '..'));
});

const { PluginManager } = require('../dist/plugins/PluginManager');

const serverRoot = path.join(__dirname, '..');
const data = JSON.parse(
  fs.readFileSync(path.join(serverRoot, 'data/definitions/npc-dialogues.json'), 'utf8')
);
const index = JSON.parse(
  fs.readFileSync(path.join(serverRoot, 'data/definitions/npc-dialogue-index.json'), 'utf8')
);

const STAGES = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 15, 20, 25, 30, 35, 40, 50, 55, 60, 65, 70, 72, 73, 75, 77, 78, 80, 100];

function pageVariants(page) {
  const record = data[page];
  if (!record) return null;
  return record.variants ? Object.keys(record.variants) : null;
}

// Pages each npc id can reach, from the index.
const npcPages = new Map();
for (const [npcId, entries] of Object.entries(index)) {
  const pages = (entries || [])
    .map((entry) => String(entry.page || '').replace(/^Transcript:/, ''))
    .filter((page) => data[page]);
  if (pages.length) npcPages.set(Number(npcId), pages);
}

// Quests whose selector reads the NPC entity's spawned id (a multinpc), not the transcript's id: the spawned cache name
// and the transcript speaker (model) id its pages are indexed under. Fenkenstrain's castle people are spawned per player.
const SPAWNED_NPCS = {
  CreatureOfFenkenstrain: { fenk_fenkenstrain: 1269, fenk_fenkenstrain_in_tower: 1269, fenk_creature: 1270,
    fenk_creature_released: 1271, fenk_gardener_multi_2: 1272, fenk_gardener_multi: 1272 },
};
// What a selector asks of the player besides the quest's stage.
const SELECTOR_ATTRIBUTES = {
  DragonSlayerII: { 'dragon-slayer-ii:dream-progress': 2 }, // the Oneiromancer, after Bob's dream briefing
  TearsOfGuthix: { 'tears-of-guthix:juna-tfa-talked': true }, // Juna's talk after the Fractured Archive is heard
  TheFeud: { 'the-feud:cassim-heard': 1, 'the-feud:ali-tea-seller-heard': 1 }, // both have been met
};
// Multinpc parent ids a quest answers to that the index still files under a retired NPC's page (rev 243 reuses the
// retired Cooking tutor id 3219 for the Bee dealer's parent); the quest talks through its child ids (3220, 3217, 3218).
const MULTI_PARENT_IDS = { TheBirdsAndTheWasps: new Set([3216, 3219]) };
/** [npcId, pages, entity] to select variants for: every indexed npc id, or the quest's spawned NPCs with an entity. */
function npcEntries(name) {
  const spawned = SPAWNED_NPCS[name];
  if (!spawned) return [...npcPages].filter(([npcId]) => !MULTI_PARENT_IDS[name]?.has(npcId)).map(([npcId, pages]) => [npcId, pages, null]);
  const ids = PluginManager.getCoreApi().CacheDefinitions;
  return Object.entries(spawned).map(([cacheName, model]) => {
    const id = ids.getNpcId(cacheName);
    return [model, npcPages.get(model), { getId: () => id, getRealId: () => id }];
  });
}

function fakePlayer(stage, attributes = {}) {
  const amount = () => 0;
  const equipmentItem = { getId: () => -1, getName: () => '' };
  const target = {
    // Stage proxies below supply the quest under test and completed prerequisites;
    // optional attributes activate selectors with an additional sub-state gate.
    getAttribute: (key) =>
      String(key) === 'quest.shield_of_arrav.stage' ? 0 : String(key).endsWith('.stage') ? stage : attributes[key],
    setAttribute: () => {},
    getInventory: () => ({
      getItems: () => [],
      getAmount: amount,
      getFreeSlots: () => 28,
      isFull: () => false,
      contains: () => false,
      adds: () => true,
      forceAdd: () => {},
      deleteNumber: () => true,
      addItem: () => true,
      forceAdd: () => true,
    }),
    getEquipment: () => ({ get: () => equipmentItem, getAmount: amount, getItems: () => [], hasItem: () => false, contains: () => false }),
    getBanks: () => [],
    getSkillManager: () => ({ getCurrentLevel: () => 99, getMaxLevel: () => 99, getCombatLevel: () => 126 }),
    getLocation: () => ({ getX: () => 0, getY: () => 0, getZ: () => 0,
      isWithinDistance: (other, distance) => Math.max(
        Math.abs(other.getX()), Math.abs(other.getY()), Math.abs(other.getZ())) <= distance }),
    getPacketSender: () => new Proxy({}, { get: () => () => {} }),
    getDialogueManager: () => ({ reset: () => {}, startDialogues: () => {} }),
    sendMessage: () => {},
    getRunEnergy: () => 100,
    isPlayer: () => true,
  };
  return new Proxy(target, {
    get(obj, prop) {
      if (prop in obj) return obj[prop];
      return () => undefined;
    },
  });
}

function questFiles() {
  const all = fs
    .readdirSync(path.join(serverRoot, 'plugins/quests/quests'))
    .filter((f) => f.endsWith('.Quest.js'))
    .map((f) => f.replace(/\.Quest\.js$/, ''))
    .sort();
  const filter = (process.env.QUEST_FILTER || '').split(',').map((s) => s.trim()).filter(Boolean);
  return filter.length ? all.filter((name) => filter.includes(name)) : all;
}

function loadQuest(name) {
  const handlers = { variant: [], condition: [] };
  const noop = () => {};
  let targetStageKey = null;
  const base = {
    core: PluginManager.getCoreApi(),
    getItemOnGroundManager: () => ({ ownedBy: () => [] }),
    onNpcDialogueVariant: (h) => handlers.variant.push(h),
    onNpcDialogueCondition: (h) => handlers.condition.push(h),
    onCustomEvent: noop,
    getItemOnGroundManager: () => ({ ownedBy: () => [] }),
    persistAttribute: (key) => {
      if (!targetStageKey && /^quest\..+\.stage$/.test(String(key))) targetStageKey = key;
    },
    emitCustomEvent: (eventName, request) => {
      if (!request?.key) return;
      const stage = Number(request.player?.__stage) || 0;
      const own = targetStageKey === `quest.${request.key}.stage`;
      if (eventName === 'quest:is-complete') request.complete = own ? stage >= 100 : true;
      if (eventName === 'quest:is-started') request.started = own ? stage > 0 : false;
    },
  };
  const api = new Proxy(base, {
    get(target, prop) {
      if (prop in target) return target[prop];
      return noop;
    },
  });
  require(path.join(serverRoot, 'plugins/quests/quests', `${name}.Quest`))(api);
  return {
    name,
    targetStageKey,
    selectVariant: handlers.variant.length ? (event) => {
      for (const handler of handlers.variant) {
        const result = handler(event);
        if (result) return result;
      }
      return null;
    } : undefined,
    answerCondition: handlers.condition.length ? (event) => {
      for (const handler of handlers.condition) {
        const result = handler(event);
        if (typeof result === 'boolean') return result;
      }
      return null;
    } : undefined,
  };
}

function collectConditionTexts(pages) {
  const texts = new Set();
  const walk = (steps) => {
    for (const step of steps || []) {
      if (step.type === 'condition' && typeof step.text === 'string') texts.add(step.text);
      walk(step.steps);
      for (const option of step.options || []) walk(option.steps);
    }
  };
  for (const page of pages) {
    const record = data[page];
    if (!record) continue;
    if (record.steps) walk(record.steps);
    for (const variant of Object.values(record.variants || {})) walk(variant);
  }
  return texts;
}

for (const name of questFiles()) {
  test(`${name}: every selected dialogue variant exists`, () => {
    const quest = loadQuest(name);
    if (!quest.selectVariant) return; // transcript-only quests use NpcDialogues defaults
    const pagesUsed = new Set();
    const player = fakePlayer(0, SELECTOR_ATTRIBUTES[name]);
    let selections = 0;

    for (const [npcId, pages, entity] of npcEntries(name)) {
      for (const stage of STAGES) {
        player.__stage = stage;
        const stagePlayer = new Proxy(player, {
          get(obj, prop) {
            if (prop === 'getAttribute') {
              return (key) => {
                if (key === quest.targetStageKey) return stage;
                if (String(key) === 'quest.shield_of_arrav.stage') return 0;
                return String(key).endsWith('.stage') ? 1000 : player.getAttribute(key);
              };
            }
            return obj[prop];
          },
        });
        const availablePages = pages.map((page) => ({
          page,
          variants: Object.keys(data[page]?.variants || {}),
        }));
        const choice = quest.selectVariant({ npcId, player: stagePlayer, npc: entity, definition: null, pages: availablePages });
        if (choice === null || choice === undefined) continue;
        const variant = typeof choice === 'string' ? choice : choice.variant;
        const page = typeof choice === 'string' ? null : choice.page;
        selections++;
        // `{ page }` with no variant means "play that page's default variant".
        if (page && variant === undefined) {
          assert.ok(data[page], `${name}: npc ${npcId} stage ${stage} named missing page "${page}"`);
          pagesUsed.add(page);
          continue;
        }
        const candidates = page ? [page] : pages;
        let found = false;
        for (const candidate of candidates) {
          const variants = pageVariants(candidate);
          // A flat page holds `steps` directly and plays as "standard-dialogue" (NpcDialogues resolves it that way).
          const flat = data[candidate]?.steps && !data[candidate].variants && variant === 'standard-dialogue';
          if (flat || (variants && variants.includes(variant))) {
            found = true;
            pagesUsed.add(candidate);
            break;
          }
        }
        assert.ok(
          found,
          `${name}: npc ${npcId} stage ${stage} selected variant "${variant}" that is not on ${page || pages.join(', ')}`
        );
      }
    }
    assert.ok(selections > 0, `${name}: selector never returned a variant (stale npc ids?)`);

    if (quest.answerCondition) {
      player.__stage = 0;
      const conditionPlayer = new Proxy(player, {
        get(obj, prop) {
          if (prop === 'getAttribute') {
            return (key) => {
              if (key === quest.targetStageKey) return 0;
              if (String(key) === 'quest.shield_of_arrav.stage') return 0;
              return String(key).endsWith('.stage') ? 1000 : player.getAttribute(key);
            };
          }
          return obj[prop];
        },
      });
      for (const text of collectConditionTexts(pagesUsed)) {
        assert.doesNotThrow(
          () => quest.answerCondition({ npcId: 0, player: conditionPlayer, text, stepId: null }),
          `${name}: answering condition "${text}" threw`
        );
      }
    }
  });
}

test('FremennikTrials: Olaf repeats the boots request after the Sailor until he has them', () => {
  const quest = loadQuest('FremennikTrials');
  const { NpcIdentifiers } = PluginManager.getCoreApi();
  // Sigmund's task accepted (trial started) and the Sailor's request heard: 1 + one request.
  // A request counts once its "Ask about the Merchant's trial" branch is chosen (issue 4886);
  // tests/fremennik-trials-merchant.test.cjs plays those choices with real packets.
  const attributes = { 'quest.fremennik_trials.trials': 1 << (2 * 3), 'quest.fremennik_trials.merchant_chain': 2 };
  const player = fakePlayer(1, attributes);
  player.setAttribute = (key, value) => { attributes[key] = value; };
  const talk = (npcId) => quest.selectVariant({ npcId, player });
  const sailorFavor = 'the-council-members-sigmund-the-merchant-s-small-favour-the-sailor-s-favor-';

  assert.equal(talk(NpcIdentifiers.SAILOR_2), `${sailorFavor}talking-to-the-sailor`);
  // Talking alone records nothing: Olaf asks for boots on every talk until the request is heard.
  assert.equal(talk(NpcIdentifiers.OLAF_THE_BARD), `${sailorFavor}talking-to-olaf-the-bard`);
  assert.equal(talk(NpcIdentifiers.OLAF_THE_BARD), `${sailorFavor}talking-to-olaf-the-bard`);
  attributes['quest.fremennik_trials.merchant_chain'] = 3; // Olaf's request heard
  assert.equal(talk(NpcIdentifiers.YRSA_2), `${sailorFavor}talking-to-yrsa`);
  assert.equal(talk(NpcIdentifiers.OLAF_THE_BARD), `${sailorFavor}talking-to-olaf-the-bard`);
});
