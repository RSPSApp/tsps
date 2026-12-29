// Run after `yarn build`: node --test tests/ardougne-iban-staff-darkmage-itemon.test.cjs
// Using an Iban's staff on the Dark Mage (4558 at (2457, 3309, 0), resolving to 7753) after
// Underground Pass plays his page's item-on variants: the broken staff shows the repair
// service (200,000 coins -> whole staff), the whole staff shows recharge/upgrade. Before
// completing Underground Pass the broken staff does nothing (control). Real dispatch,
// cache and map; no client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "underground_pass";

const DARK_MAGE = 4558;
const BROKEN_STAFF = 1410, WHOLE_STAFF = 1409, UPGRADED_STAFF = 12658, COINS = 995;
const NPC_TILE = [2457, 3309, 0], PLAYER_TILE = [2457, 3310, 0];
before(() => h.setup([[2457, 3310]], { definitions: true }));
after(() => h.teardown());

async function useOnMage(t, { done, itemId, coins = 0, picks = [], stage }) {
  const f = h.actor(t, { at: PLAYER_TILE, stage: stage ?? h.quest().completionValue, done });
  const npc = h.spawn(f, DARK_MAGE, NPC_TILE);
  const form = npc.getContentId?.(f.player) ?? npc.getId?.();
  assert.ok([7752, 7753, 2583].includes(form), `resolved form ${form}`);
  f.player.getInventory().add(new h.core.Item(itemId, 1));
  if (coins) f.player.getInventory().add(new h.core.Item(COINS, coins));
  const slot = f.player.getInventory().getItems().findIndex((i) => i?.getId?.() === itemId);
  await h.dispatch(f, { type: "item_on_npc", targetIndex: npc.getIndex(), itemId, slot, widgetId: 149 << 16 });
  const lines = [];
  for (let idle = 0, i = 0; i < 300 && idle < 4; i++) {
    const line = h.shown(f);
    if (!line) { idle++; h.tick(f); continue; }
    idle = 0;
    if (line.who === "menu") {
      const pick = picks.shift();
      if (!pick) break;
      await h.choose(f, pick);
      continue;
    }
    lines.push(`${line.who}: ${line.text}`);
    await h.continueLine(f);
  }
  return { f, lines, said: f.said.map((s) => `${s.who}: ${s.text}`) };
}

test("using the broken staff on the Dark Mage repairs it for 200,000 coins", async (t) => {
  const { f, said } = await useOnMage(t, { done: ["underground_pass"], itemId: BROKEN_STAFF, coins: 200000, picks: ["Repair your broken Staff of Iban", "Here's 200,000 coins. Please repair the staff."] });
  const all = [...said, ...f.messages.map((m) => m.text)];
  assert.ok(all.some((line) => line.includes("You show the mage your broken staff.")), JSON.stringify(all));
  assert.ok(said.some((line) => line.includes("Here's 200,000 coins")), JSON.stringify(said));
  assert.equal(f.player.getInventory().getAmount(BROKEN_STAFF), 0);
  assert.equal(f.player.getInventory().getAmount(WHOLE_STAFF), 1);
  assert.equal(f.player.getInventory().getAmount(COINS), 0);
});

test("using a whole staff on the Dark Mage offers recharge and upgrade", async (t) => {
  const { said } = await useOnMage(t, { done: ["underground_pass"], itemId: WHOLE_STAFF });
  assert.ok(said.some((line) => line.includes("Recharge your Staff of Iban")), JSON.stringify(said));
  assert.ok(said.some((line) => line.includes("Upgrade your Staff of Iban")), JSON.stringify(said));
});

test("using an upgraded staff on the Dark Mage offers recharge and upgrade", async (t) => {
  const { said } = await useOnMage(t, { done: ["underground_pass"], itemId: UPGRADED_STAFF });
  assert.ok(said.some((line) => line.includes("Recharge your Staff of Iban")), JSON.stringify(said));
  assert.ok(said.some((line) => line.includes("Upgrade your Staff of Iban")), JSON.stringify(said));
});

test("before Underground Pass a whole staff gets his refusal line", async (t) => {
  const { said } = await useOnMage(t, { done: [], stage: 0, itemId: WHOLE_STAFF });
  assert.ok(said.some((line) => line.includes("Your items interest me not, traveller.")), JSON.stringify(said));
  assert.ok(!said.some((line) => line.includes("Recharge your Staff of Iban")), JSON.stringify(said));
});

test("control: before Underground Pass the broken staff does nothing on him", async (t) => {
  const { f, said } = await useOnMage(t, { done: [], stage: 0, itemId: BROKEN_STAFF, coins: 200000, picks: ["Repair your broken Staff of Iban"] });
  assert.ok(!said.some((line) => line.includes("You show the mage your broken staff.")), JSON.stringify(said));
  assert.equal(f.player.getInventory().getAmount(BROKEN_STAFF), 1);
  assert.equal(f.player.getInventory().getAmount(COINS), 200000);
});
