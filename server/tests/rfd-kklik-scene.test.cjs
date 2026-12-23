// Recipe for Disaster, Freeing Sir Amik Varze: K'klik's summoning scene (KKlik.RecipeForDisaster.js) on the edges the
// recording RFD-SirAmikVarze does not show: a move or a logout during the fade, a second rub, and a save inside the copy.
const test = require("node:test");
const assert = require("node:assert/strict");

const EXIT = "recipe-for-disaster:kklik-scene-exit";

function setup() {
  const tasks = [];
  const persisted = new Map();
  const loginHandlers = [];
  class Location {
    constructor(x, y, z = 0) { this.x = x; this.y = y; this.z = z; }
    getX() { return this.x; }
    getY() { return this.y; }
    getZ() { return this.z; }
  }
  const api = {
    core: {
      ActionDialogue: class {}, Animation: class {}, Graphic: class {}, StatementDialogue: { send() {} },
      PrivateArea: class {}, TemplatedInstanceArea: class {}, MultiChatboxPrompt: { getPending: () => null },
      DialogueChainBuilder: class { add() { return this; } },
      CountdownTask: class { constructor(key, ticks, run) { Object.assign(this, { key, ticks, run }); } },
      TaskManager: { submit: (task) => tasks.push(task), cancelTasks: () => {} },
      Location,
    },
    persistAttribute: (key, value) => persisted.set(key, value),
    onPlayerLogin: (handler) => loginHandlers.push(handler),
    emitCustomEvent: () => {},
  };
  delete require.cache[require.resolve("../plugins/quests/quests/KKlik.RecipeForDisaster")];
  const KKlik = require("../plugins/quests/quests/KKlik.RecipeForDisaster")(api, {
    wearsIceGloves: () => true, wearsAntiDragonShield: () => false, flambe: () => {},
  });
  const attributes = new Map();
  const sent = [];
  const sender = new Proxy({}, { get: (_t, key) => (...args) => { sent.push([key, ...args]); return sender; } });
  let location = new Location(3209, 3214, 0);
  const moves = [];
  let dialogues = 0;
  const player = {
    isPlayer: () => true,
    isRegistered: () => true,
    getHitpoints: () => 10,
    getLocation: () => location,
    moveTo: (to) => { moves.push(to); location = to; },
    getAttribute: (key) => attributes.get(key),
    setAttribute: (key, value) => attributes.set(key, value),
    getPacketSender: () => sender,
    getDialogueManager: () => ({ startDialogues: () => { dialogues += 1; }, isActive: () => false }),
    getMovementQueue: () => ({ reset() { return this; }, setBlockMovement() { return this; } }),
    setUntargetable: () => {},
  };
  require("./side-tabs-stand-in.cjs")(player);
  const tick = () => {
    for (const task of tasks.splice(0)) {
      if (--task.ticks <= 0) task.run(); else tasks.push(task);
    }
  };
  return {
    KKlik, player, attributes, persisted, loginHandlers, moves, sent, tick,
    dialogues: () => dialogues,
    walk: (x, y) => { location = new Location(x, y, 0); },
  };
}

test("the rub tile is saved from the rub, and K'klik's module adds no login handler of its own", () => {
  const { KKlik, player, attributes, persisted, loginHandlers } = setup();
  assert.equal(persisted.has(EXIT), true, "the exit is a saved attribute");
  assert.equal(loginHandlers.length, 0, "the quest's own login handler calls recover");
  KKlik.summon(player);
  assert.deepEqual(attributes.get(EXIT), [3209, 3214, 0]);
  assert.equal(KKlik.playing(player), true);
});

test("a second rub during the scene does nothing", () => {
  const { KKlik, player, dialogues } = setup();
  KKlik.summon(player);
  KKlik.summon(player);
  assert.equal(dialogues(), 1);
});

test("a player moved off the rub tile during the fade gets no scene, and the screen and controls come back", () => {
  const { KKlik, player, attributes, sent, tick, walk } = setup();
  KKlik.summon(player);
  walk(3210, 3214);
  sent.length = 0;
  for (let i = 0; i < 3; i++) tick();
  assert.equal(KKlik.playing(player), false);
  assert.equal(attributes.get(EXIT), null);
  assert.ok(sent.some(([key]) => key === "sendInterfaceRemoval"), "the fade box closes");
  assert.ok(sent.some(([key, id, value]) => key === "sendVarbit" && id === 6719 && value === 0), "the minimap comes back");
});

test("a logout during the fade, before the copy, clears the scene and the saved exit", () => {
  const { KKlik, player, attributes } = setup();
  KKlik.summon(player);
  KKlik.logout(player);
  assert.equal(KKlik.playing(player), false);
  assert.equal(attributes.get(EXIT), null);
});

test("a save inside the copy comes back on the rub tile at login, once", () => {
  const { KKlik, player, attributes, moves } = setup();
  attributes.set(EXIT, [3209, 3214, 0]);
  KKlik.recover(player);
  assert.equal(moves.length, 1);
  assert.deepEqual([moves[0].getX(), moves[0].getY(), moves[0].getZ()], [3209, 3214, 0]);
  assert.equal(attributes.get(EXIT), null);
  KKlik.recover(player);
  assert.equal(moves.length, 1, "nothing left to restore");
});
