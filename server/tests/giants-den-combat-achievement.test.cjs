// Run after `yarn build`: node --test tests/giants-den-combat-achievement.test.cjs
// Into the Den of Giants (CA task 398): hill, moss and fire giants in the Shayzien Giants' Den.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const Giants = require("../plugins/achievements/combatachievements/tasks/Giants.CombatAchievements");

function fixture() {
  const attributes = new Map();
  const events = [];
  const persisted = [];
  let death;
  const api = {
    persistAttribute: (key, value) => persisted.push([key, value]),
    onNpcDeath: (handler) => { death = handler; },
    emitCustomEvent: (name, event) => events.push({ name, event }),
  };
  Giants(api);
  const player = {
    isPlayer: () => true,
    getAttribute: (key) => attributes.get(key),
    setAttribute: (key, value) => attributes.set(key, value),
  };
  const npc = (name, x, y, z = 0) => ({
    getCurrentDefinition: () => ({ getName: () => name }),
    getLocation: () => ({ getX: () => x, getY: () => y, getZ: () => z }),
  });
  return { attributes, events, persisted, player, npc, died: (who, at) => death({ npc: at, killer: who }) };
}

test("hill, moss and fire giants in the den complete Into the Den of Giants", () => {
  const app = fixture();
  app.died(app.player, app.npc("Hill Giant", 1426, 9887));
  app.died(app.player, app.npc("Moss giant", 1419, 9862));
  assert.equal(app.events.length, 0, "two species do not complete it");
  assert.deepEqual(app.attributes.get(Giants.KILLED_ATTRIBUTE), ["hill", "moss"]);

  app.died(app.player, app.npc("Fire giant", 1451, 9900));
  assert.deepEqual(app.attributes.get(Giants.KILLED_ATTRIBUTE), ["hill", "moss", "fire"]);
  assert.deepEqual(app.events, [{
    name: "combat-achievements:complete",
    event: { player: app.player, task: "Into the Den of Giants" },
  }]);
});

test("kills outside the den, of other NPCs or by a non-player do not count", () => {
  const app = fixture();
  app.died(app.player, app.npc("Hill Giant", 3200, 3200));
  app.died(app.player, app.npc("Giant rat", 1426, 9887));
  app.died({ isPlayer: () => false }, app.npc("Moss giant", 1419, 9862));
  assert.equal(app.attributes.get(Giants.KILLED_ATTRIBUTE), undefined);
  assert.equal(app.events.length, 0);
});

test("the den bounds and plane are inclusive", () => {
  assert.equal(Giants.inDen({ getX: () => 1408, getY: () => 9856, getZ: () => 0 }), true);
  assert.equal(Giants.inDen({ getX: () => 1472, getY: () => 9920, getZ: () => 0 }), true);
  assert.equal(Giants.inDen({ getX: () => 1407, getY: () => 9856, getZ: () => 0 }), false);
  assert.equal(Giants.inDen({ getX: () => 1408, getY: () => 9856, getZ: () => 1 }), false);
});

test("the progress attribute is persisted and starts empty", () => {
  const app = fixture();
  assert.deepEqual(app.persisted, [[Giants.KILLED_ATTRIBUTE, []]]);
});

console.info("Into the Den of Giants counts the three species inside the Shayzien den");
