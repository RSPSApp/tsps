// The Mastering Mixology bot (plugins/bots/bot-scripts/minigames/MasteringMixology.BotScripts.js) in the real lab under Aldarin, with the real
// Supervisor Lalo and Clanila. The kit is the one the default plan gives a new bot. Run after `yarn build`.
const { test, before } = require("node:test");
const assert = require("node:assert/strict");
const { scenario, boot } = require("./helpers/scenario.cjs");
const { loadNpcDefinitions } = require("./helpers/seeded-fights.cjs");
const { applySetup } = require("../plugins/accounts/setup/Setup.AccountSetup");
const Plan = require("../plugins/player-sdk/plan/Plan.PlayerSdk");
const { toMix, herbsFor } = require("../plugins/bots/bot-scripts/minigames/MasteringMixology.BotScripts");
const spawns = require("../data/definitions/npc-spawns.json");

const SCRIPT = "mastering_mixology";
const ALDARIN = [1391, 2922, 0];
const SEEDS = 3;

let PluginManager;

before(async () => {
  await boot();
  loadNpcDefinitions();
  ({ PluginManager } = require("../dist/plugins/PluginManager"));
  for (const { id, name, x, y, level = 0, wanderRadius = 5 } of spawns) if (name === "Supervisor Lalo" || name === "Clanila") PluginManager.spawnNpc({ id, x, y, z: level, wanderRadius }, "MixologyBot");
});

async function brew(t, { seed = 1, at = ALDARIN, params = {}, setup = {}, kit = true, maxTicks = 6000 }) {
  const s = await scenario(t, { at, seed });
  if (kit) for (const part of Plan.expandSetup({ script: SCRIPT, params: {} })) applySetup(s.player, part, s.core);
  applySetup(s.player, { quests: { all: "complete" }, ...setup }, s.core);
  // The lab deals its first orders at login.
  PluginManager.emitPlayerLogin({ player: s.player, username: s.player.getUsername() });
  const run = await s.runScript(SCRIPT, params, { maxTicks });
  const resin = s.player.getAttribute("mastering-mixology:resin") ?? { mox: 0, aga: 0, lye: 0 };
  const boards = s.player.getAttribute("mastering-mixology:orders") ?? 0;
  t.diagnostic(`seed ${seed}: ${run.status} in ${run.ticks} ticks, ${boards} boards, ${JSON.stringify(resin)} ${run.error ?? ""}; ${run.logs.join("; ")}`);
  return { run, resin, boards };
}

test(`a newcomer is let in, told the ropes and fills five boards of three orders, on ${SEEDS} of ${SEEDS} seeds`, async (t) => {
  for (let seed = 1; seed <= SEEDS; seed++) {
    const { run, resin, boards } = await brew(t, { seed, params: { rounds: 5 } });
    assert.equal(run.status, "finished", run.error);
    assert.equal(boards, 5);
    // Three orders a board pay at least 20 resin each, and two fifths more for the three together.
    assert.ok(resin.mox + resin.aga + resin.lye >= 5 * 3 * 20 * 1.4, JSON.stringify(resin));
    assert.ok(run.logs.every((line) => line.replace(", one with digweed", "").split(",").length === 3), run.logs.join("\n"));
  }
});

test("round after round it finds the digweed and refills the hopper", async (t) => {
  const { run, boards } = await brew(t, { params: { rounds: 25 }, maxTicks: 12000 });
  assert.equal(run.status, "finished", run.error);
  assert.equal(boards, 25);
  assert.ok(run.logs.some((line) => line.includes("with digweed")), run.logs.join("\n"));
});

test("it stops when a paste runs out, and at the door when it is no herbalist", async (t) => {
  const { run } = await brew(t, { kit: false, setup: { skills: { herblore: 60 }, bank: [["Guam leaf", 20], ["Irit leaf", 10], ["Toadflax", 10]] } });
  assert.equal(run.status, "finished", run.error);
  assert.match(run.logs.at(-1), /^Out of herbs for (mox|aga|lye) paste after \d+ board/);
  const low = await brew(t, { kit: false, setup: { skills: { herblore: 59 } } });
  assert.deepEqual(low.run.logs, ["The society asks for 60 herblore"]);
});

test("each order is mixed once, and the bag filled for the paste there is least of", () => {
  const orders = [{ index: 0, type: 4 }, { index: 1, type: 4 }, { index: 2, type: 7 }];
  const left = (done, begun) => toMix(orders, new Set(done), begun).map(({ index }) => index);
  assert.deepEqual(left([], []), [0, 1, 2]);
  assert.deepEqual(left([], [4]), [1, 2]);
  assert.deepEqual(left([0], [4, 7]), []);
  const herbs = [{ item: "Guam leaf", reagent: "mox", paste: 10 }, { item: "Irit leaf", reagent: "aga", paste: 30 }];
  assert.deepEqual([...herbsFor([{ name: "Guam leaf", count: 50 }, { name: "Irit leaf", count: 1 }], { mox: 0, aga: 0, lye: 0 }, herbs, 5)], [["Guam leaf", 4], ["Irit leaf", 1]]);
});
