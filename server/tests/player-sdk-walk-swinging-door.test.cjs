// A door that stands open for a moment behind whoever went through first is waited for by a walk (PlayerActions.PlayerSdk.js), not given up
// on: the Ancient Prison's inner door, with a team before it. Run after `yarn build`.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { scenario } = require("./helpers/scenario.cjs");

const OUTSIDE = [2898, 5203, 0];
const SAFE_ROOM = [2904, 5204];
const TEAM = 4;

test("a team walks through one swinging door, none of them turned away by it", async (t) => {
  const team = [];
  for (let n = 0; n < TEAM; n++) team.push(await scenario(t, { at: OUTSIDE, seed: n + 1, quests: { all: "complete" }, inventory: [["Ecumenical key", 1]] }));
  const walks = team.map(() => null);
  const [first, ...others] = team;
  // Each sets out a tick after the one before.
  const run = await first.run(async (sdk) => {
    await Promise.all(team.map(async (one, n) => {
      const own = n ? one.sdk : sdk;
      await sdk.client.actions.waitForTicks(n + 1);
      walks[n] = await own.client.actions.walkTo(...SAFE_ROOM, 1, { timeoutTicks: 60 });
    }));
  }, { maxTicks: 100 });
  assert.equal(run.status, "finished", run.error ?? run.why);
  assert.equal(others.length, TEAM - 1);
  for (const walked of walks) {
    assert.equal(walked.success, true, walked.message);
    assert.deepEqual((walked.legs ?? []).filter(({ failed }) => failed), []);
  }
});
