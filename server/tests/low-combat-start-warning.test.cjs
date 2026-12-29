// Run from server after `yarn build`: node --test tests/low-combat-start-warning.test.cjs
//
// Witch's House start warning. In live OSRS the low-combat warning is a box shown before the
// "Start the Witch's House quest?" menu, as the other quest starts show it (npc-dialogue:menu
// `warning`; NpcDialogues.plugin.js). On main the plugin only answers the transcript's prose
// condition, so below combat 10 the message step plays as a plain chat line and the menu opens
// at once; there is no warning box.
const assert = require('node:assert/strict');
const { test, before } = require('node:test');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
before(async () => {
  await require('../dist/game/cache/CachePipeline').CachePipeline.initialize(require('node:path').resolve(__dirname, '..'));
  core.RegionManager.init();
});
const { PluginManager } = require('../dist/plugins/PluginManager');
const core = PluginManager.getCoreApi();
const BOY = core.NpcIdentifiers.BOY;
const PROMPT = "Start the Witch's House quest?";
const WARNING = 'Before starting this quest, be aware that your combat level is lower than the recommended level of 35.';

function harness() {
  const events = new Map();
  const conditions = [];
  const noop = () => {};
  const api = new Proxy({
    core,
    persistAttribute: noop,
    onNpcDialogueCondition: (handler) => conditions.push(handler),
    onCustomEvent: (name, handler) => {
      const handlers = events.get(name) ?? [];
      handlers.push(handler);
      events.set(name, handlers);
    },
  }, { get(target, key) { return key in target ? target[key] : noop; } });
  require('../plugins/quests/quests/WitchsHouse.Quest')(api);
  return {
    menu(player, prompt = PROMPT) {
      const event = { player, npcId: BOY, prompt, warning: null };
      for (const handler of events.get('npc-dialogue:menu') ?? []) handler(event);
      return event;
    },
    condition(player, text) {
      for (const handler of conditions) {
        const answer = handler({ player, npcId: BOY, text, stepId: 'ESp3PE' });
        if (answer !== null && answer !== undefined) return answer;
      }
      return null;
    },
  };
}

const playerAt = (combat) => ({ getSkillManager: () => ({ getCombatLevel: () => combat }) });
const WARNING_CONDITION = 'If the player is below level 10 combat:';

test('below combat 10 the Boy start warning is a box before the menu, and the transcript line is skipped', () => {
  const h = harness();
  assert.equal(h.menu(playerAt(5)).warning, WARNING);
  assert.equal(h.menu(playerAt(3)).warning, WARNING);
  assert.equal(h.condition(playerAt(5), WARNING_CONDITION), false, 'the line is left to the menu warning');
});

test('at or above combat 10, and on any other prompt, the start menu has no warning', () => {
  const h = harness();
  for (const combat of [10, 14, 35, 126]) {
    assert.equal(h.menu(playerAt(combat)).warning, null, `combat ${combat}`);
    assert.equal(h.condition(playerAt(combat), WARNING_CONDITION), false, `combat ${combat}`);
  }
  assert.equal(h.menu(playerAt(5), "Start the Shield of Arrav quest?").warning, null);
});
