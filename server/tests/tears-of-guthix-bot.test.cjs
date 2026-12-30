// The Tears of Guthix bot (plugins/bots/bot-scripts/minigames/TearsOfGuthix.BotScripts.js) in the real cave: Juna's door, a whole visit
// and the tears drunk. The kit is the one the default plan gives a new bot. Run after `yarn build`.
const { test, before } = require("node:test");
const assert = require("node:assert/strict");
const { scenario, boot } = require("./helpers/scenario.cjs");
const { loadNpcDefinitions } = require("./helpers/seeded-fights.cjs");
const { applySetup } = require("../plugins/accounts/setup/Setup.AccountSetup");
const Plan = require("../plugins/player-sdk/plan/Plan.PlayerSdk");
const Cave = require("../plugins/minigames/tearsofguthix/Cave.TearsOfGuthix");
const { _test: { choose, watch } } = require("../plugins/bots/bot-scripts/minigames/TearsOfGuthix.BotScripts");

const SCRIPT = "tears_of_guthix";
const SEEDS = 5;
/** Tears a player gets who stands at a random stream for a third of the time: any sensible visit is well above it. */
const LEAST_SHARE = 0.6;

// The NPCs fight as they do on a server.
before(async () => { await boot(); loadNpcDefinitions(); });
before(boot);

async function visit(t, { seed, equipment = [] } = {}) {
  const s = await scenario(t, { at: [3244, 9501, 2], seed });
  for (const part of Plan.expandSetup({ script: SCRIPT, params: {} })) applySetup(s.player, part, s.core);
  if (equipment.length) applySetup(s.player, { equipment }, s.core);
  const xp = Cave.totalXp(s.player);
  const time = Cave.questPoints(s.player);
  const run = await s.runScript(SCRIPT, {}, { maxTicks: 1200 });
  return { s, run, time, gained: Cave.totalXp(s.player) - xp, tears: Number(/Drank (\d+) tears/.exec(run.logs.join("\n"))?.[1] ?? 0) };
}

test("it is let in, catches blue tears for most of its time and is rewarded for them", async (t) => {
  for (let seed = 1; seed <= SEEDS; seed++) {
    const { run, time, gained, tears } = await visit(t, { seed });
    t.diagnostic(`seed ${seed}: ${tears} tears in ${time} ticks, ${gained} xp, ${run.ticks} ticks in all`);
    assert.equal(run.status, "finished", run.error);
    assert.ok(tears >= time * LEAST_SHARE, `seed ${seed}: ${tears} tears in ${time} ticks`);
    assert.ok(gained > 0);
  }
});

test("it frees its hands first, and leaves at once when it is not yet time", async (t) => {
  const { s, run, tears } = await visit(t, { seed: 1, equipment: ["Rune scimitar", "Rune kiteshield"] });
  assert.equal(run.status, "finished", run.error);
  assert.ok(tears > 0);
  const again = await s.runScript(SCRIPT, {}, { maxTicks: 300 });
  assert.equal(again.status, "finished", again.error);
  assert.ok(again.logs.some((line) => /wait/.test(line)), again.logs.join("\n"));
});

test("a stream it stands at is kept until it moves, then the one that runs longest is taken", () => {
  const streams = { ticks: 16 };
  const me = { x: 3257, y: 9518 };
  const old = { x: 3257, y: 9520, since: 90 };
  const fresh = { x: 3259, y: 9514, since: 99 };
  assert.equal(choose([old, fresh], me, "3257,9520", 100, streams), old);
  assert.equal(choose([old, fresh], me, null, 100, streams), fresh);
  assert.equal(choose([], me, null, 100, streams), null);
});

test("a stream's age counts from the tick it was first seen on its wall", () => {
  const facts = { wall: { tiles: [[1, 1, 0], [2, 1, 0]] }, streams: { blue: [7] } };
  const state = { blue: new Map() };
  watch(state, facts, [{ id: 7, x: 1, y: 1 }], 10);
  assert.deepEqual(watch(state, facts, [{ id: 7, x: 1, y: 1 }, { id: 7, x: 2, y: 1 }], 14).map(({ since }) => since), [10, 14]);
});
