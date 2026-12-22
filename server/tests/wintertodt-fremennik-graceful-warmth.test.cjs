// Run after `yarn build`: node --test tests/wintertodt-fremennik-graceful-warmth.test.cjs
//
// The Fremennik graceful outfit is warm clothing at the Wintertodt (Wiki: Warmth lists all six
// pieces; Fremennik graceful ornament kit). Its cache names are plain "Graceful ...", like the
// colours that are not warm, so Warmth.Wintertodt.js knows them by id. A real player wears them
// with Wear clicks (helpers/scenario.cjs).
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { boot, scenario } = require("./helpers/scenario.cjs");
const Warmth = require("../plugins/minigames/wintertodt/Warmth.Wintertodt");

const FREMENNIK = { hood: 35039, gloves: 35051, top: 35045, legs: 35048, boots: 35054, cape: 35042 };
const PLAIN = { hood: 11850, gloves: 11858, top: 11854, legs: 11856 };
const NAMES = { hood: /^Graceful hood$/, gloves: /^Graceful gloves$/, top: /^Graceful top$/, legs: /^Graceful legs$/, boots: /^Graceful boots$/, cape: /^Graceful cape$/ };

async function wearing(t, pieces) {
  const s = await scenario(t, { at: [1630, 3944], inventory: Object.values(pieces).map((id) => [id, 1]) });
  const run = await s.run(async (sdk) => {
    for (const piece of Object.keys(pieces)) await sdk.client.actions.equipItem(NAMES[piece]);
  }, { maxTicks: 60 });
  assert.equal(run.reached, true, run.why);
  const worn = s.player.getEquipment().getItems().map((item) => item?.getId?.() ?? -1).filter((id) => id > 0);
  assert.equal(worn.length, Object.keys(pieces).length, `all worn: ${worn}`);
  return s;
}

test("every Fremennik graceful piece counts as warm clothing, worn or not", async () => {
  await boot();
  for (const id of [35039, 35041, 35042, 35044, 35045, 35047, 35048, 35050, 35051, 35053, 35054, 35056]) {
    assert.equal(Warmth.isWarm(id), true, String(id));
  }
  for (const id of [11850, 11852, 11854, 11856, 11858, 11860, 13579]) assert.equal(Warmth.isWarm(id), false, `${id} is not warm`);
});

test("a player wearing the Fremennik graceful outfit has four warm items (the cap)", async (t) => {
  const s = await wearing(t, FREMENNIK);
  assert.equal(Warmth.warmItems(s.player), 4);
});

test("the plain graceful outfit is not warm", async (t) => {
  const s = await wearing(t, PLAIN);
  assert.equal(Warmth.warmItems(s.player), 0);
});
