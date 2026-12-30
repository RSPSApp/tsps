// Run after `yarn build`: node --test tests/fremennik-trials-pickpocket-shouts.test.cjs
// After The Fremennik Trials, a failed pickpocket of a Rellekka citizen draws
// their overhead shout naming the player's Fremennik name (dump variants
// "after-the-fremennik-trials-failed-pickpocket-attempt": Agnar, Borrokar,
// Freidir here; the other six citizens share the plugin hook). Control: before
// the Trials an Agnar pickpocket draws no shout. Real dispatch, cache and map;
// no client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "fremennik_trials";

const TILE = [2642, 3677, 0], PLAYER = [2642, 3676, 0];
const CITIZENS = { Agnar: 3937, Borrokar: 3939, Freidir: 3938 };
const SHOUT = "Why would you try to steal from me";
before(() => h.setup([[2642, 3677]], { definitions: true }));
after(() => h.teardown());

async function failedPickpocket(t, f, id) {
  const thieving = h.core.Skill.THIEVING;
  f.player.getSkillManager().setMaxLevels(thieving, 45, false).setCurrentLevel(thieving, 45, false);
  t.mock.method(Math, "random", () => 0.99);
  const npc = h.spawn(f, id, TILE);
  const shouts = [];
  const original = npc.forceChat.bind(npc);
  npc.forceChat = (text) => { shouts.push(String(text)); return original(text); };
  f.player.setMobileInteraction(npc);
  await h.talk(f, npc, 3);
  h.ticks(f, 3);
  return shouts;
}

for (const [name, id] of Object.entries(CITIZENS)) {
  test(`after the Trials, ${name}'s failed pickpocket draws his overhead shout`, async (t) => {
    const f = h.actor(t, {
      at: PLAYER, done: ["fremennik_trials"],
      stage: h.quest().completionValue,
    });
    const shouts = await failedPickpocket(t, f, id);
    assert.ok(shouts.some((line) => line.startsWith(SHOUT)), JSON.stringify(shouts));
    assert.ok(!shouts.some((line) => line.includes("[Fremennik name]")), JSON.stringify(shouts));
  });
}

test("control: before the Trials an Agnar pickpocket draws no shout", async (t) => {
  const f = h.actor(t, { at: PLAYER, done: [], stage: 0 });
  const shouts = await failedPickpocket(t, f, CITIZENS.Agnar);
  assert.ok(!shouts.some((line) => line.startsWith(SHOUT)), JSON.stringify(shouts));
});
