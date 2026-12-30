// The Mahogany Homes bot (plugins/bots/bot-scripts/minigames/MahoganyHomes.BotScripts.js) in the real homes. The kit is the one the default
// plan gives a new bot. Run after `yarn build`.
const { test, before } = require("node:test");
const assert = require("node:assert/strict");
const { scenario, boot } = require("./helpers/scenario.cjs");
const { loadNpcDefinitions } = require("./helpers/seeded-fights.cjs");
const { applySetup } = require("../plugins/accounts/setup/Setup.AccountSetup");
const Plan = require("../plugins/player-sdk/plan/Plan.PlayerSdk");
const spawns = require("../data/definitions/npc-spawns.json");

const SCRIPT = "mahogany_homes";
const CONTRACTS = 6;
const SEEDS = 3;
/** Who a contract is got from, its banker of wood, and the crew of the ferry a beginner takes to Hosidius. */
const PEOPLE = new Set(["Amy", "Marlo", "Ellie", "Angelo", "Estate agent", "Veos", "Cabin Boy Herbert"]);

before(async () => {
  await boot();
  loadNpcDefinitions();
  // The contractors, the clients and the estate agents, where the world has them.
  const { PluginManager } = require("../dist/plugins/PluginManager");
  const clients = new Set(require("../plugins/skills/construction/MahoganyHomes.Construction").HOMES.map(({ client }) => client));
  for (const { id, name, x, y, level = 0, wanderRadius = 5 } of spawns) if (PEOPLE.has(name) || clients.has(id)) PluginManager.spawnNpc({ id, x, y, z: level, wanderRadius }, "MahoganyHomesBot");
});

const houseBought = ({ player }) => player.getInventory().getAmount(995) === 0;

async function work(t, { seed = 1, at = [3222, 3218, 0], params = {}, setup = {}, maxTicks = 20000 }) {
  const s = await scenario(t, { at, seed });
  for (const part of Plan.expandSetup({ script: SCRIPT, params: {} })) applySetup(s.player, part, s.core);
  applySetup(s.player, setup, s.core);
  const run = await s.runScript(SCRIPT, params, { maxTicks });
  t.diagnostic(`seed ${seed}: ${run.status} in ${run.ticks} ticks ${run.error ?? ""}; ${run.logs.join("; ")}`);
  return { run, player: s.player };
}

test(`from nothing it buys a house and finishes ${CONTRACTS} contracts for points, on ${SEEDS} of ${SEEDS} seeds`, async (t) => {
  for (let seed = 1; seed <= SEEDS; seed++) {
    const { run, player } = await work(t, { seed, params: { contracts: CONTRACTS } });
    assert.equal(run.status, "finished", run.error);
    assert.equal(player.getAttribute("construction:contracts-completed"), CONTRACTS);
    // Five points an expert contract.
    assert.equal(player.getAttribute("construction:carpenter-points"), CONTRACTS * 5);
  }
});

test("a beginner with plain planks gets a beginner's contracts, and takes them on foot", async (t) => {
  const { run, player } = await work(t, { params: { contracts: 2 }, at: [3005, 3362, 0], setup: { skills: { construction: 1, magic: 1 } }, maxTicks: 12000 });
  assert.equal(run.status, "finished", run.error);
  assert.equal(player.getAttribute("construction:carpenter-points"), 2 * 2);
});

test("an estate agent walled in by its own open door is still spoken to", async (t) => {
  const s = await scenario(t, { at: [2982, 3374, 0], seed: 1 });
  const agent = [...s.core.World.getNpcs()].find((npc) => npc?.getDefinition()?.getName() === "Estate agent" && Math.abs(npc.getLocation().getX() - 2982) < 9);
  const home = agent.getLocation().clone();
  t.after(() => agent.moveTo(home));
  // Its corner: the open door closes off the one way into it.
  agent.moveTo(new s.core.Location(2981, 3370, 0));
  agent.getMovementCoordinator().setRadius(0);
  applySetup(s.player, { skills: { construction: 1, magic: 1 }, inventory: ["Hammer", "Saw", ["Coins", 1000], ["Plank", 16], ["Steel bar", 2]] }, s.core);
  const run = await s.runScript(SCRIPT, { tier: "beginner", contracts: 1 }, { maxTicks: 1200, until: () => houseBought(s) });
  t.diagnostic(`${run.status} ${run.error ?? ""}; ${run.logs.join("; ")}`);
  assert.ok(houseBought(s), run.error);
});

test("without the planks for its contracts it says so and stops", async (t) => {
  const { run } = await work(t, { params: { tier: "adept" }, at: [3005, 3362, 0], setup: { skills: { construction: 49 } } });
  assert.deepEqual(run.logs, ["It has no planks for the contracts of its level"]);
});
