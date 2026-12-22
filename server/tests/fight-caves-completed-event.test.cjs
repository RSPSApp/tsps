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
  persistAttribute() {},
  onPlayerDealtDamage() {},
  onCombatHitResolved() {},
  onCustomEvent() {},
  emitCustomEvent: (name, payload) => events.push([name, payload]),
});
const player = { getSkillManager: () => ({ getCurrentLevel: () => 60 }) };

function caller() {
  const attributes = {};
  return {
    messages: [],
    getSkillManager: () => ({ getCurrentLevel: () => 60 }),
    getAttribute: (key) => attributes[key],
    setAttribute: (key, value) => { attributes[key] = value; },
    sendMessage(message) { this.messages.push(message); },
  };
}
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

test("Jad's kill is counted and told with his death animation, with the run's time, once (RSProx rev 243, tick 3187)", () => {
  const kills = () => events.filter(([name]) => name === "combat-achievements:kill").map(([, event]) => event);
  events.length = 0;
  const someone = caller();
  register.start(someone);
  cycle += 3166; // entering to the kill line (his death animation, a tick after the killing hit), as recorded
  register.jadKilled(someone);
  assert.equal(kills().length, 1);
  kills()[0].announce(7);
  assert.deepEqual(someone.messages, ["Your TzTok-Jad kill count is: <col=ff0000>7</col>.", "Duration: <col=ff0000>31:39</col> (new personal best)"]);
  cycle += 10;
  register.finish(someone, true);
  assert.equal(kills().length, 1, "not again on leaving");
  assert.deepEqual(completed(), [3166 * 0.6], "the run's length is to the kill");
  register.start(someone);
  cycle += 3500;
  register.jadKilled(someone);
  kills()[1].announce(8);
  assert.equal(someone.messages.at(-1), "Duration: <col=ff0000>35:00</col>. Personal best: 31:39", "as recorded: 'Duration: 31:39. Personal best: 28:10'");
  register.finish(someone, true);
});

test("a won run that never saw the kill (a resumed run) is still counted on leaving, without a time", () => {
  events.length = 0;
  const someone = caller();
  register.finish(someone, true);
  const [kill] = events.filter(([name]) => name === "combat-achievements:kill").map(([, event]) => event);
  kill.announce(3);
  assert.deepEqual(someone.messages, ["Your TzTok-Jad kill count is: <col=ff0000>3</col>."]);
});
