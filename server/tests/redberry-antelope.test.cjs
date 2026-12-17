// Run after yarn build: node --test tests/redberry-antelope.test.cjs
// Wiki (Viero, Marla): Viero asks, Marla makes the dish from raw sunlight antelope and redberries, Viero takes it.
const assert = require('node:assert/strict');
const { before, test } = require('node:test');
const path = require('node:path');
require('../dist/Server').Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSession } = require('../dist/net/PlayerSession');
const Plugin = require('../plugins/npcs/RedberryAntelope.plugin');
const VIERO = 14002, MARLA = 13999, hooks = {}, completed = [];
let core;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  core = PluginManager.getCoreApi();
  Plugin.register({ core, persistAttribute() {}, emitCustomEvent: (n, e) => completed.push([n, e.id]),
    onNpcDialogueVariant: (h) => (hooks.variant = h), onNpcDialogueCondition: (h) => (hooks.condition = h), onCustomEvent: (n, h) => (hooks[n] = h) });
});
const count = (p, id) => p.getInventory().getAmount(id);
test('ask, cook and hand over: the variants follow progress, the items change at the lines, the task completes once handed over', () => {
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel)), I = core.ItemIdentifiers;
  const say = (npcId, text) => hooks['npc-dialogue:line']({ player: p, npcId, text });
  assert.equal(hooks.variant({ player: p, npcId: VIERO }), null);
  p.getInventory().adds(29116, 1);
  assert.equal(hooks.variant({ player: p, npcId: VIERO }), 'standard-dialogue-with-raw-sunlight-antelope-in-inventory');
  say(VIERO, "Wonderful, thank you! I can't wait to try this!");
  assert.equal(hooks.variant({ player: p, npcId: VIERO }), 'standard-dialogue-subsequent-dialogue-after-choosing-yes');
  assert.equal(hooks.variant({ player: p, npcId: MARLA }), 'after-accepting-viero-s-request');
  const both = "If the player has both requested ingredients:";
  assert.equal(hooks.condition({ player: p, npcId: MARLA, text: both }), false, 'no berries yet');
  p.getInventory().adds(1951, 1);
  assert.equal(hooks.condition({ player: p, npcId: MARLA, text: both }), true);
  say(MARLA, 'That should do it... I think. It smells pretty good, but I am not convinced.');
  assert.equal(count(p, 29116) + count(p, 1951), 0);
  assert.equal(count(p, I.REDBERRY_ANTELOPE), 1);
  assert.equal(hooks.variant({ player: p, npcId: VIERO }), 'standard-dialogue-with-redberry-antelope-in-the-inventory');
  assert.deepEqual(completed, []);
  const given = { player: p, npcId: VIERO, text: "Well, it's... interesting and complex. Definitely an experience." };
  hooks['npc-dialogue:line'](given);
  assert.equal(count(p, I.REDBERRY_ANTELOPE), 1, 'taken only once continued past');
  given.after();
  assert.equal(count(p, I.REDBERRY_ANTELOPE), 0);
  assert.deepEqual(completed, [['league:complete-task', 'give-a-dwarf-redberry-antelope']]);
  assert.equal(hooks.variant({ player: p, npcId: VIERO }), 'standard-dialogue-after-giving-him-redberry-antelope');
  p.getInventory().adds(I.REDBERRY_ANTELOPE, 1); // a spare from a remake
  assert.equal(hooks.variant({ player: p, npcId: VIERO }), 'standard-dialogue-after-giving-him-redberry-antelope');
});
