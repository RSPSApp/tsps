// The Motherlode Mine bot (plugins/bots/bot-scripts/minigames/MotherlodeMine.BotScripts.js) in the real mine: sacks filled, washed and
// banked. The kit is the one the default plan gives a new bot. Run after `yarn build`.
const { test, before } = require("node:test");
const assert = require("node:assert/strict");
const { scenario, boot } = require("./helpers/scenario.cjs");
const { loadNpcDefinitions } = require("./helpers/seeded-fights.cjs");
const { applySetup } = require("../plugins/accounts/setup/Setup.AccountSetup");
const Plan = require("../plugins/player-sdk/plan/Plan.PlayerSdk");
const MotherlodeMine = require("../plugins/areas/MotherlodeMine.plugin");
const Mine = require("../plugins/areas/motherlode/State.MotherlodeMine");
const Machine = require("../plugins/areas/motherlode/Machine.MotherlodeMine");
const { _test: { sackDue } } = require("../plugins/bots/bot-scripts/minigames/MotherlodeMine.BotScripts");

const SCRIPT = "motherlode_mine";
const SEEDS = 3;
const ORES = ["Coal", "Gold ore", "Mithril ore", "Adamantite ore", "Runite ore", "Golden nugget"];

// The NPCs fight as they do on a server.
before(async () => { await boot(); loadNpcDefinitions(); });
before(async () => {
  await boot();
  // The veins and the wheels go over the map's own, which the harness loads after the startup hooks.
  MotherlodeMine._test.start();
});

async function shift(t, { seed, sacks = 1, inventory, onTick }) {
  const s = await scenario(t, { at: [3757, 5665, 0], seed });
  for (const part of Plan.expandSetup({ script: SCRIPT, params: {} })) applySetup(s.player, part, s.core);
  if (inventory) applySetup(s.player, { replace: ["inventory"], inventory }, s.core);
  const run = await s.runScript(SCRIPT, { sacks }, { maxTicks: 6000 * sacks, until: () => { onTick?.(s); return false; } });
  const bank = s.sdk.client.read.getBank?.() ?? [];
  return { s, run, bank };
}

const banked = (s) => ORES.reduce((sum, name) => sum + s.player.getBank(0).getItems().concat(...[]).filter((item) => item?.getDefinition?.().getName() === name).reduce((n, item) => n + item.getAmount(), 0), 0);

test(`it fills the sack, washes it and banks every ore, on ${SEEDS} of ${SEEDS} seeds`, async (t) => {
  for (let seed = 1; seed <= SEEDS; seed++) {
    const { s, run } = await shift(t, { seed });
    t.diagnostic(`seed ${seed}: ${banked(s)} ores in ${run.ticks} ticks; ${run.logs.join("; ")}`);
    assert.equal(run.status, "finished", `${run.error ?? ""} ${run.logs.join("\n")}`);
    assert.ok(banked(s) >= Mine.SACK_CAPACITY - 28, `${banked(s)} ores`);
    assert.equal(Mine.sackTotal(Mine.stateOf(s.player)), 0);
  }
});

test("with both wheels jammed and no hammer it finds one in a crate and mends a wheel", async (t) => {
  let jammed = false;
  const { run } = await shift(t, { seed: 1, inventory: [], onTick: () => {
    if (!jammed) for (const strut of Machine.struts) if (!strut.broken) strut.breaksAt = 0;
    jammed ||= Machine.struts.every((strut) => strut.broken);
  } });
  assert.equal(run.status, "finished", run.error);
  assert.ok(jammed);
  assert.ok(run.logs.includes("Mended a wheel"), run.logs.join("\n"));
});

test("the sack is emptied once a bagful no longer fits, what is still in the water counted", () => {
  const facts = { sack: { varbit: 1, biggerVarbit: 2, holds: 108, biggerHolds: 189 } };
  const sdkWith = (sack, bigger = 0) => ({ client: { read: { getVarbit: (id) => (id === 1 ? sack : bigger), getInventory: () => [{ name: "Hammer" }] } } });
  assert.equal(sackDue(sdkWith(54), { facts, washing: 0, emptying: false }), false);
  assert.equal(sackDue(sdkWith(82), { facts, washing: 0, emptying: false }), true);
  assert.equal(sackDue(sdkWith(56), { facts, washing: 27, emptying: false }), true);
  assert.equal(sackDue(sdkWith(82, 1), { facts, washing: 0, emptying: false }), false);
});
