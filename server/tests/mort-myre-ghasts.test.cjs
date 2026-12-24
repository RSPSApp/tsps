// Run after `yarn build`: node --test tests/mort-myre-ghasts.test.cjs
//
// Mort Myre's ghasts and the druid pouch against the public recordings that meet them (docs/quests/nature-spirit/README.md
// lists them). Real Player, PlayerSession and ClientConnection, the real plugins, cache and map; clicks are packets.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

h.key = "nature_spirit";

let I, N;
before(async () => {
  await h.setup([[3440, 3337]], { definitions: true });
  ({ ItemIdentifiers: I, NpcIdentifiers: N } = h.core);
});
after(h.teardown);

const actor = (t, options) => h.actor(t, { amulet: true, done: [], ...options });
const npcs = (f, ids) => [...h.core.World.getNpcs()].filter((npc) => npc && ids.includes(npc.getId()) && npc.getOwner?.() === f.player);
const sent = (f, text) => f.messages.filter((m) => m.text === text).map((m) => m.tick);
const held = (f, id) => f.player.getInventory().getAmount(id);
const useOn = (f, npc, itemId) => h.dispatch(f, { type: "item_on_npc", targetIndex: npc.getIndex(), itemId, slot: f.player.getInventory().getItems().findIndex((item) => item?.getId() === itemId), widgetId: 149 << 16 });

test("the pouch's last charge: the ghast's line, then that nothing is left (b63de824 t3683-3768, d3035462 t27-342)", async (t) => {
  const REVEALED = "The druid pouch makes the Ghast visible.", EMPTY = "You have nothing left in your druid pouch!";
  const f = actor(t, { stage: 90, at: [3412, 3357, 0] });
  f.player.getInventory().add(new h.core.Item(I.DRUID_POUCH_2, 2), false);
  const lines = () => f.messages.filter(({ text }) => text === REVEALED || text === EMPTY).map(({ text }) => text);
  const reveal = async (tile) => {
    const ghast = h.spawn(f, N.GHAST, tile);
    f.player.getLocalNpcs().push(ghast);
    await useOn(f, ghast, I.DRUID_POUCH_2);
    h.ticks(f, 2);
  };
  await reveal([3413, 3357, 0]);
  assert.deepEqual(lines(), [REVEALED], "a charge is left");
  h.ticks(f, 3);
  await reveal([3411, 3357, 0]);
  assert.deepEqual(lines(), [REVEALED, REVEALED, EMPTY]);
  assert.deepEqual([held(f, I.DRUID_POUCH_2), held(f, I.DRUID_POUCH)], [0, 1]);
});
