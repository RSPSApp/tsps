'use strict';
// Run after `yarn build`: node --test tests/item-on-npc-fallback.test.cjs
// onItemOnNpc(handler, { fallback: true }), as onItemOnObject's: the handler runs after every other item-on-NPC
// handler, whatever the plugin load order, and only when none of them took the use. An NPC's own refusal (a
// repairer's "Sorry friend, but I can't do anything with that.") must not take a use a quest answers.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
const { PluginManager } = require('../dist/plugins/PluginManager');

const QUEST_NPC = 990001;
const OTHER_NPC = 990002;
const calls = [];

// The fallback registers first, as a plugin earlier in the load order would.
const fallbackApi = PluginManager.createApi('ItemOnNpcFallbackTest');
fallbackApi.onItemOnNpc((event) => {
  calls.push(['fallback', event.npcId]);
  event.handled = true;
}, { fallback: true });
const questApi = PluginManager.createApi('ItemOnNpcQuestTest');
questApi.onItemOnNpc((event) => {
  if (event.npcId !== QUEST_NPC) return;
  calls.push(['quest', event.npcId]);
  event.handled = true;
});

function use(npcId) {
  calls.length = 0;
  const event = { player: {}, target: {}, npcId, item: {}, itemId: 995, slot: 0, handled: false };
  return { handled: PluginManager.emitItemOnNpc(event), calls: [...calls] };
}

test('a normal handler wins over a fallback registered before it, and the fallback then does not run', () => {
  assert.deepEqual(use(QUEST_NPC), { handled: true, calls: [['quest', QUEST_NPC]] });
});

test('the fallback runs when no other handler took the use', () => {
  assert.deepEqual(use(OTHER_NPC), { handled: true, calls: [['fallback', OTHER_NPC]] });
});
