"use strict";
const assert = require("node:assert/strict");
const { test } = require("node:test");
const GreenFlame = require("../plugins/objects/GreenFlame.plugin");

test("Inspect on the green flame shows live's box and reports it; another campfire does nothing", () => {
  const boxes = [], events = [];
  let hooks;
  GreenFlame.register({
    core: { StatementDialogue: { send: (player, text) => boxes.push(text) } },
    onObjectInteraction: (name, actions) => { assert.equal(name, "Campfire"); hooks = actions; },
    emitCustomEvent: (name) => events.push(name),
  });
  const player = {};
  assert.equal(hooks.Inspect({ player, objectId: 1 }), false);
  assert.deepEqual([boxes, events], [[], []]);
  assert.equal(hooks.Inspect({ player, objectId: 55099 }), true);
  assert.deepEqual(boxes, ["The flames of the campfire burn through strange magic. You find them quite alluring."]);
  assert.deepEqual(events, ["green-flame:inspected"]);
});
