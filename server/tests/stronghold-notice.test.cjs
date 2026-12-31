// Run after `yarn build`: node --test tests/stronghold-notice.test.cjs
//
// A real click on the Notice by the Stronghold of Security's Cradle of Life, every plugin loaded: the player walks up to it and
// the scroll opens with its lines (rsprox 232/03211 t643-646).
const assert = require("node:assert/strict");
const { before, test } = require("node:test");
const { boot, scenario } = require("./helpers/scenario.cjs");

/** messagescroll2 */
const SCROLL = 221;
const BUSY = 12393;

before(boot);

test("Read walks up to the Notice and opens its scroll, which closes again", async (t) => {
  const s = await scenario(t, { at: [2349, 5215] });
  const opened = await s.run(async (sdk) => {
    await sdk.client.actions.interactLoc("Notice", "Read");
    await sdk.client.actions.waitForTicks(20);
  }, { until: (sdk) => sdk.client.read.isInterfaceOpen(SCROLL), maxTicks: 20 });
  assert.equal(opened.reached, true, opened.why);
  const at = s.player.getLocation();
  assert.ok(Math.max(Math.abs(at.getX() - 2349), Math.abs(at.getY() - 5211)) <= 1, `beside it, at ${at.getX()},${at.getY()}`);
  assert.equal(s.player.getPacketSender().getVarbit(BUSY), 1);

  const closed = await s.run(async (sdk) => { sdk.client.write.closeModal(); await sdk.client.actions.waitForTicks(5); },
    { until: (sdk) => !sdk.client.read.isInterfaceOpen(SCROLL), maxTicks: 5 });
  assert.equal(closed.reached, true, closed.why);
  assert.equal(s.player.getPacketSender().getVarbit(BUSY), 0);
});
