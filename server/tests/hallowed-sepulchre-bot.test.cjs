// The Hallowed Sepulchre bot (plugins/bots/bot-scripts/minigames/HallowedSepulchre.BotScripts.js) in the real game: from the lobby past
// every floor's traps to the Grand Hallowed Coffin. Run after `yarn build`.
const { test, before } = require("node:test");
const assert = require("node:assert/strict");
const { scenario, boot } = require("./helpers/scenario.cjs");
const { loadNpcDefinitions } = require("./helpers/seeded-fights.cjs");
const Plan = require("../plugins/player-sdk/plan/Plan.PlayerSdk");
const { applySetup } = require("../plugins/accounts/setup/Setup.AccountSetup");
const { trapMap, distances, nextStep } = require("../plugins/bots/bot-scripts/minigames/SepulchreTraps.BotScripts");

const SCRIPT = "hallowed_sepulchre";
const STRANGER = { id: 9806, x: 2402, y: 5984, z: 0 };
const LOBBY = [2400, 5982, 0];
const MARK = 24711;
const SEEDS = 10;
const CLEARS = 8;
const RUN_TICKS = 1500;

before(async () => { await boot(); loadNpcDefinitions(); });

async function play(t, { seed, floors = 5, skills = {}, maxTicks = RUN_TICKS }) {
  const { PluginManager } = require("../dist/plugins/PluginManager");
  const params = { runs: 1, floors };
  const s = await scenario(t, { at: LOBBY, seed });
  for (const setup of Plan.expandSetup({ script: SCRIPT, params })) applySetup(s.player, { ...setup, skills: { ...setup.skills, ...skills } }, s.core);
  PluginManager.spawnNpc(STRANGER);
  const run = await s.runScript(SCRIPT, params, { maxTicks });
  t.diagnostic(`seed ${seed}: ${run.ticks} ticks: ${run.logs.join("; ")} ${run.error ?? ""}`);
  const at = s.sdk.client.read.getPlayer();
  return { s, run, home: Math.abs(at.x - LOBBY[0]) < 32 && Math.abs(at.y - LOBBY[1]) < 32 };
}

test(`it clears all five floors and loots the Grand Hallowed Coffin in at least ${CLEARS} of ${SEEDS} runs`, async (t) => {
  let cleared = 0;
  for (let seed = 1; seed <= SEEDS; seed++) {
    const { s, run, home } = await play(t, { seed });
    assert.equal(run.status, "finished", run.error ?? run.why);
    if (!run.logs.includes("Finished 5 floors")) continue;
    cleared += 1;
    assert.ok(home, "it is back in the lobby");
    assert.ok(s.player.getInventory().getAmount(MARK) >= 8, "with the coffin's hallowed marks");
  }
  assert.ok(cleared >= CLEARS, `${cleared} of ${SEEDS}`);
});

test("asked for two floors, or fit for no more than two, it leaves by the obelisk after them", async (t) => {
  for (const [seed, asked] of [[1, { floors: 2 }], [2, { skills: { agility: 65 } }]]) {
    const { run, home } = await play(t, { seed, ...asked, maxTicks: 700 });
    assert.equal(run.status, "finished", run.error ?? run.why);
    assert.ok(run.logs.includes("Finished 2 floors"), run.logs.join("; "));
    assert.ok(home, "it is back in the lobby");
  }
});

test("it waits for a fire to burn out and runs over the tile when it is safe", () => {
  // A lane of ten tiles with one fire across it, burning on ticks 3-5 of every 8.
  const floor = { fires: [{ tiles: [[5, 0, 0]], period: 8, readies: [0] }], bolts: [], swords: [], lightning: [], pads: [] };
  const traps = trapMap(floor, { burns: [3, 5], leaves: 0, strikes: 0 });
  const steps = (id) => { const x = Number(id.split(",")[0]); return [x - 1, x + 1].filter((to) => to >= 0 && to < 10).map((to) => ({ x: to, y: 0 })); };
  const far = distances([{ x: 9, y: 0 }], steps);
  const go = (tick) => nextStep(traps, { me: { x: 4, y: 0 }, z: 0, tick, far, steps, seen: () => null }).x;
  for (const tick of [2, 3, 4]) assert.ok(go(tick) < 5, `it holds back on tick ${tick}`);
  for (const tick of [5, 6]) assert.equal(go(tick), 6, `it goes on tick ${tick}`);
});
