// Run: node --test tests/fight-caves-completed-event.test.cjs
// A won Fight Caves run tells Leagues how long it took (`fight-caves:completed` { player, seconds }), from the same
// clock the Fight Caves speed Combat Achievements use; a lost or resumed run says nothing.
const assert = require("node:assert/strict");
const { test } = require("node:test");

let cycle = 5000;
const events = [];
const register = require("../plugins/minigames/tzhaar/CombatAchievements.TzhaarFightCaves");
register({
  core: { World: { getProcessCycle: () => cycle }, Skill: { PRAYER: 5 } },
  onPlayerDealtDamage() {},
  onCombatHitResolved() {},
  emitCustomEvent: (name, payload) => events.push([name, payload]),
});
const player = { getSkillManager: () => ({ getCurrentLevel: () => 60 }) };
const completed = () => events.filter(([name]) => name === "fight-caves:completed").map(([, event]) => event.seconds);

test("a won run reports its length in seconds, a lost one nothing", () => {
  register.start(player);
  cycle += 3000; // 30:00
  register.finish(player, true);
  assert.deepEqual(completed(), [1800]);
  events.length = 0;
  register.start(player);
  register.finish(player, false);
  assert.deepEqual(completed(), []);
  register.finish(player, true); // no run (resumed after a logout)
  assert.deepEqual(completed(), []);
});
