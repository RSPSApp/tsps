// Run after `yarn build`: node --test tests/fishing-contest-trophy-again.test.cjs
// After Fishing Contest, using another fishing trophy on Austri (4077 at
// 2877,3483) or Vestri (4078 at 2820,3487) plays their pages' additional-trophy
// line and they keep the trophy (Wiki transcripts only; no recording checked).
// Before this the item-on did nothing.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "fishing_contest";

const TROPHY = 26;
before(() => h.setup([[2877, 3483], [2820, 3487]], { definitions: true }));
after(() => h.teardown());

async function useTrophyOn(t, npcId, tile, spot) {
  const f = h.actor(t, { at: spot, stage: h.quest().completionValue, done: ["lost_city", "nature_spirit"] });
  const npc = h.spawn(f, npcId, tile);
  f.player.getInventory().add(new h.core.Item(TROPHY, 1));
  const slot = f.player.getInventory().getSlotForItemId(TROPHY);
  await h.dispatch(f, { type: "item_on_npc", targetIndex: npc.getIndex(), itemId: TROPHY, slot, widgetId: 149 << 16 });
  const lines = [];
  for (let idle = 0, i = 0; i < 300 && idle < 4; i++) {
    const line = h.shown(f);
    if (!line) { idle++; h.tick(f); continue; }
    idle = 0;
    if (line.who === "menu") break;
    lines.push(`${line.who}: ${line.text}`);
    await h.continueLine(f);
  }
  return { f, lines };
}

test("an additional trophy on Vestri after the contest is accepted with thanks", async (t) => {
  const { f, lines } = await useTrophyOn(t, 4078, [2820, 3487, 0], [2820, 3486, 0]);
  assert.ok(lines.some((line) => line.includes("Well you already gave me one, but I won't say no to another")), JSON.stringify(lines));
  assert.equal(f.player.getInventory().getAmount(TROPHY), 0);
});

test("an additional trophy on Austri after the contest is accepted with thanks", async (t) => {
  const { f, lines } = await useTrophyOn(t, 4077, [2877, 3483, 0], [2877, 3482, 0]);
  assert.ok(lines.some((line) => line.includes("Well you already gave me one, but I won't say no to another")), JSON.stringify(lines));
  assert.equal(f.player.getInventory().getAmount(TROPHY), 0);
});
