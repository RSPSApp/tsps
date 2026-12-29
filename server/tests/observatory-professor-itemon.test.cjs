// Run after `yarn build`: node --test tests/observatory-professor-itemon.test.cjs
// Using an item on the Observatory professor (5366 at (2439, 3186, 0)) plays his page's
// using-any-item variant, and a noted item plays the noted variant asking to see the real
// thing, instead of "Nothing interesting happens." Before the quest starts the unnoted
// variant still plays (control). Real dispatch, cache and map; no client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "observatory_quest";

const PROFESSOR = 5366;
const NPC_TILE = [2439, 3186, 0], PLAYER_TILE = [2439, 3187, 0];
const LOGS = 1511;
before(() => h.setup([[2439, 3187]], { definitions: true }));
after(() => h.teardown());

async function useOnProfessor(t, { stage, itemId }) {
  const f = h.actor(t, { at: PLAYER_TILE, stage });
  const npc = h.spawn(f, PROFESSOR, NPC_TILE);
  assert.equal(npc.getContentId?.(f.player) ?? npc.getId?.(), PROFESSOR);
  f.player.getInventory().add(new h.core.Item(itemId, 1));
  const slot = f.player.getInventory().getItems().findIndex((i) => i?.getId?.() === itemId);
  await h.dispatch(f, { type: "item_on_npc", targetIndex: npc.getIndex(), itemId, slot, widgetId: 149 << 16 });
  for (let i = 0; i < 30 && !h.shown(f); i++) h.tick(f);
  const lines = await h.converse(f, async () => {});
  return { f, lines: [...lines, ...f.said.map((s) => `${s.who}: ${s.text}`)] };
}

test("using an item on the professor delights him", async (t) => {
  const { lines } = await useOnProfessor(t, { stage: h.quest().completionValue, itemId: LOGS });
  assert.ok(lines.some((line) => line.includes("What do you think of this!")), JSON.stringify(lines));
  assert.ok(lines.some((line) => line.includes("Wonderful. You must be very proud to have it.")), JSON.stringify(lines));
});

test("using a noted item on the professor asks for the real thing", async (t) => {
  const notedLogs = h.core.ItemDefinition.forId(LOGS).getNoteId();
  assert.ok(Number.isInteger(notedLogs) && notedLogs > 0 && notedLogs !== LOGS, `noted logs id ${notedLogs}`);
  const { lines } = await useOnProfessor(t, { stage: h.quest().completionValue, itemId: notedLogs });
  assert.ok(lines.some((line) => line.includes("I'd rather you show me the actual item, as opposed to the note form.")), JSON.stringify(lines));
});

test("control: before the quest the unnoted variant still plays", async (t) => {
  const { lines } = await useOnProfessor(t, { stage: 0, itemId: LOGS });
  assert.ok(lines.some((line) => line.includes("Wonderful. You must be very proud to have it.")), JSON.stringify(lines));
});
