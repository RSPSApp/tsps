// Run after `yarn build`: node --test tests/beautiful-scenery.test.cjs
// Admiring Auburn Valley scenery as recorded (rsprox-1098-rev237 tick 16911): the face at
// the click, then a tick later the spam line with the sit loop.
"use strict";
const assert = require("node:assert/strict");
const { test } = require("node:test");

class Loc {
  constructor(x, y) { this.x = x; this.y = y; }
  clone() { return new Loc(this.x, this.y); }
  equals(other) { return other?.x === this.x && other?.y === this.y; }
}

function scenery() {
  const handlers = {};
  const events = [];
  const submitted = [];
  class CountdownTask {
    constructor(owner, ticks, action) { this.owner = owner; this.ticks = ticks; this.action = action; }
  }
  class Animation {
    constructor(id) { this.id = id; }
    getId() { return this.id; }
  }
  const api = {
    core: {
      CacheDefinitions: { getSeqId: (name) => (name === "emote_sit_loop" ? 10061 : null) },
      TaskManager: { submit: (task) => submitted.push(task) },
      CountdownTask,
      Animation,
      ChatType: { SPAM: "spam" },
    },
    onObjectInteraction: (name, options) => { handlers[name] = options; },
    emitCustomEvent: (name, payload) => events.push([name, payload]),
  };
  const plugin = require("../plugins/objects/BeautifulScenery.plugin");
  plugin.register(api);
  return { plugin, handlers, events, submitted };
}

function player() {
  const p = {
    location: new Loc(1436, 3333),
    faced: null,
    typed: [],
    animations: [],
    isRegistered: () => true,
    getLocation: () => p.location,
    setPositionToFace: (at) => { p.faced = at; },
    performAnimation: (anim) => p.animations.push(anim.getId()),
    getPacketSender: () => ({ sendTypedMessage: (type, text) => p.typed.push([type, text]) }),
  };
  return p;
}

test("Admire faces the piece, then a tick later the recorded line with the sit (rsprox-1098 tick 16911)", () => {
  const { handlers, events, submitted } = scenery();
  for (const name of ["Beautiful tree stump", "Beautiful log", "Beautiful rock"]) {
    assert.ok(handlers[name]?.Admire, `${name} has an Admire handler`);
  }
  const p = player();
  const object = { getLocation: () => new Loc(1436, 3332) };
  assert.equal(handlers["Beautiful log"].Admire({ player: p, object }), true);
  assert.deepEqual([p.faced.x, p.faced.y], [1436, 3332], "faces the piece at once");
  assert.equal(submitted.length, 1);
  assert.equal(submitted[0].ticks, 1);
  submitted[0].action();
  assert.deepEqual(p.typed, [["spam", "You stop to admire the scenery."]]);
  assert.deepEqual(p.animations, [10061], "emote_sit_loop");
  assert.deepEqual(events.map(([name]) => name), ["scenery:admired"]);
});

test("walking away before the tick cancels the line and the sit", () => {
  const { handlers, submitted } = scenery();
  const p = player();
  handlers["Beautiful rock"].Admire({ player: p, object: { getLocation: () => new Loc(1436, 3332) } });
  p.location = new Loc(1437, 3333);
  submitted[0].action();
  assert.deepEqual(p.typed, []);
  assert.deepEqual(p.animations, []);
});
