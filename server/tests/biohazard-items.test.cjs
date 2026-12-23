// Run after `yarn build`: node --test tests/biohazard-items.test.cjs
//
// What Biohazard's people hand out and take back, as public rsprox.com recordings on normal worlds and the Wiki's item
// pages have it (named at each test). Real packets, every plugin, the real transcript.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const PLAYER_AT = [2591, 3338, 0], NPC_AT = [2592, 3338, 0];
let I, N;

before(async () => {
  h.key = "biohazard";
  await h.setup([[2591, 3338]], { definitions: true });
  ({ ItemIdentifiers: I, NpcIdentifiers: N } = h.core);
});
after(() => h.teardown());

function actor(t, stage, items = [], at = PLAYER_AT) {
  return h.actor(t, { at, stage, done: ["plague_city"], items });
}
const meet = (f, npc) => h.spawn(f, npc, NPC_AT);
const slots = (f) => f.player.getInventory().getItems().map((item) => (item?.getId?.() > 0 ? item.getId() : 0));
const carried = (f, id) => f.player.getInventory().getAmount(id);

// 3dbbd0ed20244e8bbb768da411822849 t1011
test("Elena's vials and sample land in live's order, the first in the distillator's slot", async (t) => {
  const f = actor(t, 7, [I.LOBSTER, I.DISTILLATOR, I.LOBSTER]);
  const elena = meet(f, N.ELENA_2);
  await h.converse(f, () => h.talk(f, elena));
  assert.deepEqual(slots(f).slice(0, 6), [I.LOBSTER, I.LIQUID_HONEY, I.LOBSTER, I.ETHENEA, I.SULPHURIC_BROLINE, I.PLAGUE_SAMPLE]);
  assert.equal(h.stage(f), 10);
});
