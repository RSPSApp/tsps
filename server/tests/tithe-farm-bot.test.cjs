// The Tithe Farm bot (plugins/bots/bot-scripts/minigames/TitheFarm.BotScripts.js) in the real farm: a whole sack of 100 fruit, and the
// order it works in. The kit is the one the default plan gives a new bot. Run after `yarn build`.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { scenario, boot } = require("./helpers/scenario.cjs");
const { loadNpcDefinitions } = require("./helpers/seeded-fights.cjs");
const { applySetup } = require("../plugins/accounts/setup/Setup.AccountSetup");
const Plan = require("../plugins/player-sdk/plan/Plan.PlayerSdk");
const { _test: { choose, route } } = require("../plugins/bots/bot-scripts/minigames/TitheFarm.BotScripts");

const SCRIPT = "tithe_farm";
const SEEDS = 5;
const TICK_MS = 600;
// The farm grows by the clock, which here goes a tick at a time.
const realNow = Date.now;
let clock = realNow();

// The NPCs fight as they do on a server.
before(async () => { await boot(); loadNpcDefinitions(); });
before(async () => {
  await boot();
  Date.now = () => clock;
});
after(() => { Date.now = realNow; });

async function day(t, { seed, params = {}, maxTicks = 6000 }) {
  const s = await scenario(t, { at: [1799, 3501, 0], seed });
  for (const part of Plan.expandSetup({ script: SCRIPT, params: {} })) applySetup(s.player, part, s.core);
  let died = 0;
  const run = await s.runScript(SCRIPT, { sacks: 1, ...params }, { maxTicks, until: () => { clock += TICK_MS; died = Math.max(died, blighted(s)); return false; } });
  return { s, run, died, score: require("../plugins/skills/farming/Tithe.Farming").scoreFor(s.player) };
}

const blighted = (s) => s.sdk.client.read.getNearbyLocs({ radius: 64 }).filter(({ name }) => /^Blighted/.test(name)).length;

test(`it fills a sack with 100 fruit and gets its 35 points, on ${SEEDS} of ${SEEDS} seeds`, async (t) => {
  for (let seed = 1; seed <= SEEDS; seed++) {
    const { s, run, died, score } = await day(t, { seed });
    t.diagnostic(`seed ${seed}: ${score.points} points in ${run.ticks} ticks, ${died} plants dead at once; ${run.logs.join("; ")}`);
    assert.equal(run.status, "finished", `${run.error ?? ""} ${run.logs.join("\n")}`);
    assert.equal(score.points, 35);
    assert.equal(died, 0);
    assert.ok(s.player.getLocation().getX() < 1805, "back outside");
  }
});

test("it finishes the plot it is at, then waters before it harvests, the longest wait first", () => {
  const plots = [
    { key: "a", does: "harvest", since: 1 }, { key: "b", does: "water", since: 9 }, { key: "c", does: "water", since: 5 }, { key: "d", does: "plant", since: 0 }, { key: "e", does: null, since: 0 },
  ];
  assert.equal(choose(plots).key, "c");
  assert.equal(choose(plots, { at: "a" }).key, "a");
  assert.equal(choose(plots.filter(({ does }) => does !== "water")).key, "a");
  assert.equal(choose(plots.slice(3)).key, "d");
  assert.equal(choose(plots.slice(3), { planting: false }), null);
});

test("the plots are worked lane by lane, down one and up the next", () => {
  const plots = [[10, 1], [15, 1], [20, 1], [25, 1], [10, 9], [15, 9], [20, 9], [25, 9]];
  assert.deepEqual(route(plots), [[10, 9], [15, 9], [10, 1], [15, 1], [20, 1], [25, 1], [20, 9], [25, 9]]);
});
