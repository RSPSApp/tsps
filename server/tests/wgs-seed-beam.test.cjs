// Run after `yarn build`: node --test tests/wgs-seed-beam.test.cjs
// While Guthix Sleeps: the rose-tinted lens lights the seed on Betty's counter from the doorway (rsprox 226/1698 tick 2811).
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

h.key = "while_guthix_sleeps";
const LENS = 6956, COUNTER = 10812, SEED_ON_COUNTER = "while-guthix-sleeps:seed-on-counter";
const DOORWAY = [3016, 3259];

before(() => h.setup([[3014, 3259]], { definitions: true }));
after(() => h.teardown());

for (const [where, at] of [["the doorway, as recorded", [3016, 3259, 0]], ["beside the counter", [3014, 3259, 0]], ["behind the counter", [3012, 3258, 0]]]) {
  test(`the lens used from ${where} lights the seed from the doorway`, async (t) => {
    const f = h.actor(t, { stage: 250, at, items: [LENS], attributes: { [SEED_ON_COUNTER]: 1 } });
    await h.dispatch(f, { type: "inventory_use_on", slot: 0, itemId: LENS, target: { kind: "loc", id: COUNTER, x: 3013, y: 3258 } });
    h.ticks(f, 14);
    const here = f.player.getLocation();
    assert.deepEqual([here.getX(), here.getY()], DOORWAY);
    assert.equal(f.player.getAttribute(SEED_ON_COUNTER), 2);
    assert.equal(f.player.getPacketSender().getVarbit(1537), 3);
    assert.ok(f.said.some(({ text }) => text === "You focus the beam of light onto the snapdragon seed."), JSON.stringify(f.said));
  });
}