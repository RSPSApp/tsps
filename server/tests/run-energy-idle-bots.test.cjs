// A bot standing still far from any player takes its turns on a stride (World.resolveBotProcessStride): its run energy comes back as fast as a
// player's all the same. Run after `yarn build`.
const { test, before } = require("node:test");
const assert = require("node:assert/strict");
const { scenario, boot } = require("./helpers/scenario.cjs");

const TICKS = 120;
/** The longest stride: how far behind the last turn may be. */
const STRIDE = 12;

before(boot);

test("an idle bot's run energy comes back every tick", async (t) => {
  const s = await scenario(t, { at: [3222, 3218, 0], seed: 1 });
  const { MovementQueue } = require("../dist/game/model/movement/MovementQueue");
  let before = 0;
  const run = await s.run(async () => {
    const { actions } = s.sdk.client;
    // Long enough that it counts as idle.
    await actions.waitForTicks(60);
    s.player.setRunEnergy(10);
    before = s.player.getRunEnergyUnits();
    await actions.waitForTicks(TICKS);
  });
  assert.equal(run.status, "finished", run.error);
  const each = MovementQueue.runEnergyRestoreUnits(s.player);
  const gained = s.player.getRunEnergyUnits() - before;
  assert.ok(gained >= each * (TICKS - STRIDE) && gained <= each * (TICKS + STRIDE), `${gained} units in ${TICKS} ticks, ${each} each`);
});
