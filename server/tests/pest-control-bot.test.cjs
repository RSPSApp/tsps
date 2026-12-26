// The Pest Control bot (plugins/bots/bot-scripts/minigames/PestControl.BotScripts.js) in the real game: a lander of them boards, plays a
// whole game on the island and wins its commendation points; a crew of five plays its game out. Run after `yarn build`.
const { test, before } = require("node:test");
const assert = require("node:assert/strict");
const { scenario, boot } = require("./helpers/scenario.cjs");
const { loadNpcDefinitions } = require("./helpers/seeded-fights.cjs");
const Plan = require("../plugins/player-sdk/plan/Plan.PlayerSdk");
const { applySetup } = require("../plugins/accounts/setup/Setup.AccountSetup");
const { getPoints } = require("../plugins/minigames/pestcontrol/Rewards.PestControl");

const SCRIPT = "pest_control";
/** The fewest a lander leaves with, after five minutes; and a full one, which leaves at once. */
const LEAST = 5;
const FULL = 25;
const MOST = 20;
const POINTS = { novice: 3, intermediate: 4, veteran: 5 };
const JETTY = { novice: [2657, 2639, 0], intermediate: [2644, 2644, 0], veteran: [2638, 2653, 0] };

before(async () => {
  await boot();
  loadNpcDefinitions();
});

async function crew(t, lander, size) {
  const members = [];
  for (let n = 0; n < size; n++) {
    const s = await scenario(t, { at: JETTY[lander], seed: n + 1 });
    let params = { lander };
    for (const { pvpKit, ...rest } of Plan.expandSetup({ script: SCRIPT, params })) {
      if (pvpKit) {
        const drawn = Plan.rollKit(pvpKit);
        applySetup(s.player, drawn.setup, s.core);
        params = { ...params, ...drawn.params };
      }
      applySetup(s.player, rest, s.core);
    }
    members.push({ s, params });
  }
  return members;
}

/** One game by a lander's crew, told by the first of them. */
async function game(t, lander, size) {
  const [first, ...others] = await crew(t, lander, size);
  const team = others.map(({ s, params }) => s.startScript(SCRIPT, params));
  const run = await first.s.runScript(SCRIPT, first.params, { maxTicks: 3000, team });
  t.diagnostic(`${lander} ${size}: ${run.status} in ${run.ticks} ticks; ${run.logs.join("; ")} ${run.error ?? ""}`);
  assert.equal(run.status, "finished", run.error ?? run.why);
  return { run, points: [first, ...others].map(({ s }) => getPoints(s.player)) };
}

for (const lander of Object.keys(POINTS)) {
  test(`a full ${lander} lander wins its game`, async (t) => {
    const { run, points } = await game(t, lander, FULL);
    // The game pays only those who did enough in it.
    const paid = points.filter((had) => had === POINTS[lander]).length;
    assert.ok(paid >= MOST, `${paid} of ${FULL} were paid`);
    if (points[0]) assert.match(run.logs[0], new RegExp(`^Game 1: won, ${POINTS[lander]} commendation points`));
  });
}

test("the fewest a lander leaves with sail once the wait is over, play their game to its end and log how it went", async (t) => {
  const { run } = await game(t, "novice", LEAST);
  assert.ok(run.ticks > 500, "the lander waits five minutes for more");
  assert.match(run.logs[0], /^Game 1: (won, 3 commendation points|The Void Knight was killed|lost)/);
});

test("a gate opened in a private area is open to the routes of those who see it", async (t) => {
  const [{ s, params }, ...others] = await crew(t, "novice", FULL);
  const team = others.map((other) => other.s.startScript(SCRIPT, other.params));
  const gates = () => s.sdk.client.read.getNearbyLocs({ radius: 40 }).filter(({ name, options }) => name === "Gate" && options.includes("Close"));
  const run = await s.runScript(SCRIPT, params, { maxTicks: 400, team, until: () => gates().length > 0 });
  assert.ok(run.reached, run.why);
  const [gate] = gates();
  assert.deepEqual(s.sdk._doorsAt(s.player, gate.x, gate.y, 0), [], "an open gate is no door to open");
  const shut = { x: gate.x === 2642 ? 2643 : gate.x === 2671 ? 2670 : gate.x, y: gate.y === 2584 ? 2585 : gate.y };
  assert.deepEqual(s.sdk._doorsAt(s.player, shut.x, shut.y, 0), [], "nor is where it stood");
});
