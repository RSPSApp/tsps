// Run after `yarn build`: node --test tests/sir-tiffy-notes.test.cjs
// Knight's notes (11842 sealed, 11843 opened): Read breaks the seal and shows Sir Gerry's
// message; using either form on Sir Tiffy plays its talk and hands the notes over
// (Wiki Transcript:Sir Tiffy Cashien and Knight's notes); real dispatch via
// quest-capture-harness; no client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "one_small_favour";

const TILE = [3222, 3218, 0];
before(() => h.setup([TILE], { definitions: true }));
after(() => h.teardown());

const SEALED = 11842;
const OPENED = 11843;

async function onTiffy(t, itemId) {
  const f = h.actor(t, { at: [TILE[0], TILE[1] - 1, 0], stage: 0 });
  const npc = h.spawn(f, h.core.NpcIdentifiers.SIR_TIFFY_CASHIEN, TILE);
  f.player.getInventory().add(new h.core.Item(itemId, 1), false);
  const slot = f.player.getInventory().getSlotForItemId(itemId);
  const lines = await h.converse(f, async () => {
    await h.dispatch(f, { type: "item_on_npc", targetIndex: npc.getIndex(), itemId, slot, widgetId: 149 << 16 });
  });
  return { f, lines };
}

test("sealed notes: Tiffy comments on the urgency, no broken seal, notes handed over", async (t) => {
  const { f, lines } = await onTiffy(t, SEALED);
  assert.ok(lines.some((line) => line.includes("hand it over")), JSON.stringify(lines));
  assert.ok(!lines.some((line) => line.includes("wax seal is broken")), JSON.stringify(lines));
  assert.equal(f.player.getInventory().getAmount(SEALED), 0);
});

test("opened notes: Tiffy remarks on the broken seal, notes handed over", async (t) => {
  const { f, lines } = await onTiffy(t, OPENED);
  assert.ok(lines.some((line) => line.includes("wax seal is broken")), JSON.stringify(lines));
  assert.equal(f.player.getInventory().getAmount(OPENED), 0);
});

test("Read breaks the seal, shows the message, and stays readable", async (t) => {
  const f = h.actor(t, { at: [TILE[0], TILE[1] - 1, 0], stage: 0 });
  f.player.getInventory().add(new h.core.Item(SEALED, 1), false);
  const read = () => h.converse(f, async () => {
    const slot = f.player.getInventory().getItems().findIndex((item) => item?.getId() === SEALED || item?.getId() === OPENED);
    await h.dispatch(f, { type: "widget_action", widgetId: 149 << 16, groupId: 149, childId: 0, buttonNum: 2, opId: 2, slot, itemId: f.player.getInventory().getItems()[slot]?.getId() });
  });
  const first = await read();
  assert.equal(f.player.getInventory().getAmount(SEALED), 0);
  assert.equal(f.player.getInventory().getAmount(OPENED), 1);
  assert.ok(first.some((line) => line.includes("Sir Gerry")) || f.messages.some((m) => (m.text ?? "").includes("Sir Gerry")), JSON.stringify(first));
  f.player.getDialogueManager().reset();
  await read();
  assert.equal(f.player.getInventory().getAmount(OPENED), 1);
  // (The harness de-duplicates consecutive identical lines, so the second showing is not re-recorded.)
});

test("control: another item draws nothing from Sir Tiffy", async (t) => {
  const { f, lines } = await onTiffy(t, 4151);
  assert.ok(!lines.some((line) => line.includes("scroll")), JSON.stringify(lines));
  assert.equal(f.player.getInventory().getAmount(4151), 1);
});
