'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
require('../dist/Server').Server.installProductionPathResolver();
const { ItemIdentifiers: I } = require('../dist/util/ItemIdentifiers');
const HomeTeleports = require('../plugins/combat/HomeTeleports.plugin');

test('reading the Echo home teleport scroll unlocks the Raging Echoes animation', () => {
  const actions = new Map();
  const core = {
    ItemIdentifiers: I,
    Animation: class { constructor(id) { this.id = id; } },
    DialogueChainBuilder: class { add(...dialogues) { this.dialogues = dialogues; return this; } },
    ItemStatementDialogue: class {},
    OptionDialogue: class {
      constructor(index, action) { this.action = action; }
      setTitle() { return this; }
    },
  };
  const api = { core, onItemAction: (name, handlers) => actions.set(name, handlers) };
  HomeTeleports.register(new Proxy(api, { get: (target, key) => target[key] ?? (() => {}) }));

  const attributes = new Map();
  const varbits = [];
  let chain;
  let held = 1;
  let animation;
  const player = {
    getAttribute: (key) => attributes.get(key), setAttribute: (key, value) => attributes.set(key, value),
    getDialogueManager: () => ({ startDialogues: (builder) => { chain = builder; } }),
    getPacketSender: () => ({ sendInterfaceRemoval: () => {}, sendVarbit: (id, value) => varbits.push([id, value]) }),
    getInventory: () => ({ contains: () => held > 0, deleteNumber: () => { held--; } }),
    performAnimation: (played) => { animation = played.id; },
  };
  actions.get('Echo home teleport scroll').Read({ player, itemId: I.ECHO_HOME_TELEPORT_SCROLL });
  chain.dialogues[1].action.executeOption(1);

  assert.equal(held, 0);
  assert.equal(animation, 11886);
  assert.equal(attributes.get('home-teleport:animations-unlocked'), 1 << 8);
  assert.deepEqual(varbits, [[17584, 1]]);
});
