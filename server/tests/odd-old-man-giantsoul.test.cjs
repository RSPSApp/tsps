// Run after `yarn build`: node --test tests/odd-old-man-giantsoul.test.cjs
// Using a giantsoul amulet on the Odd Old Man trades it for 30 noted big bones: the first
// trade explains it, later ones go straight to the count (one: Yes/No; more: how many)
// (Wiki Transcript:Odd Old Man); real dispatch via quest-capture-harness; no client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "one_small_favour";

const TILE = [3222, 3218, 0];
const ODD = 16895;
const UNCHARGED = 30637;
const NOTED_BONES = 533;
before(() => h.setup([TILE], { definitions: true }));
after(() => h.teardown());

/** Plays a conversation, answering menus with `picks` and the quantity menu with `amount`. */
async function play(f, start, picks = [], amount = 1) {
  const said = [];
  const queue = [...picks];
  const menus = new Set();
  let last = null;
  await start?.();
  for (let idle = 0, i = 0; i < 400 && idle < 6; i++) {
    const line = h.shown(f);
    const menu = f.player.getCreationMenu?.();
    if (!line && menu && !menus.has(menu)) {
      menus.add(menu);
      menu.execute(menu.getItems()[0], amount);
      h.tick(f);
      continue;
    }
    if (!line || line.who === "ActionDialogue") { idle++; h.tick(f); continue; }
    idle = 0;
    const key = `${line.who}|${line.text}`;
    if (key !== last) {
      said.push(line.who === "menu" ? `MENU[${line.title ?? ""}]: ${line.text}` : `${line.who}: ${line.text}`);
      last = key;
    }
    if (line.who === "menu") {
      if (!queue.length) break;
      await h.choose(f, queue.shift());
      last = null;
      continue;
    }
    await h.continueLine(f);
  }
  return said;
}

async function useAmulet(f, npc, itemId) {
  const slot = f.player.getInventory().getSlotForItemId(itemId);
  await h.dispatch(f, { type: "item_on_npc", targetIndex: npc.getIndex(), itemId, slot, widgetId: 149 << 16 });
}

function oddMan(t, items) {
  const f = h.actor(t, { at: [TILE[0], TILE[1] - 1, 0], stage: 0 });
  const npc = h.spawn(f, ODD, TILE);
  for (const [id, amount] of items) f.player.getInventory().add(new h.core.Item(id, amount), false);
  return { f, npc };
}

test("first trade of one amulet: the explanation, then 30 noted big bones for it", async (t) => {
  const { f, npc } = oddMan(t, [[UNCHARGED, 1]]);
  const lines = await play(f, () => useAmulet(f, npc, UNCHARGED), ["Yes"]);
  assert.ok(lines.some((line) => line.includes("30 big bones per amulet")), JSON.stringify(lines));
  assert.equal(f.player.getInventory().getAmount(UNCHARGED), 0);
  assert.equal(f.player.getInventory().getAmount(NOTED_BONES), 30);
});

test("the next trade goes straight to the exchange, and declining keeps the amulet", async (t) => {
  const f = h.actor(t, { at: [TILE[0], TILE[1] - 1, 0], stage: 0, attributes: { "odd-old-man:giantsoul-met": true } });
  const npc = h.spawn(f, ODD, TILE);
  f.player.getInventory().add(new h.core.Item(UNCHARGED, 1), false);
  const lines = await play(f, () => useAmulet(f, npc, UNCHARGED), ["No"]);
  assert.ok(!lines.some((line) => line.includes("30 big bones per amulet")), JSON.stringify(lines));
  assert.equal(f.player.getInventory().getAmount(UNCHARGED), 1);
  assert.equal(f.player.getInventory().getAmount(NOTED_BONES), 0);
});

test("several amulets: the quantity is asked and paid per amulet", async (t) => {
  const { f, npc } = oddMan(t, [[UNCHARGED, 3]]);
  const lines = await play(f, () => useAmulet(f, npc, UNCHARGED), [], 2);
  assert.ok(lines.some((line) => line.includes("Here's 60 big bones")), JSON.stringify(lines));
  assert.equal(f.player.getInventory().getAmount(UNCHARGED), 1);
  assert.equal(f.player.getInventory().getAmount(NOTED_BONES), 60);
});

/** Fills every slot but the amulets' (and `others` already carried) with whips: a full pack. */
function fillPack(f, amulets, others = 0) {
  for (let i = 0; i < 28 - amulets - others; i++) f.player.getInventory().add(new h.core.Item(4151, 1), false);
  f.player.getInventory().add(new h.core.Item(UNCHARGED, amulets), false);
  assert.equal(f.player.getInventory().getFreeSlots(), 0, "pack is full");
}

test("a full pack still trades: the amulet's own slot takes the noted bones", async (t) => {
  const f = h.actor(t, { at: [TILE[0], TILE[1] - 1, 0], stage: 0 });
  const npc = h.spawn(f, ODD, TILE);
  fillPack(f, 1);
  await play(f, () => useAmulet(f, npc, UNCHARGED), ["Yes"]);
  assert.equal(f.player.getInventory().getAmount(UNCHARGED), 0, "amulet taken");
  assert.equal(f.player.getInventory().getAmount(NOTED_BONES), 30, "bones paid into the freed slot");
});

test("a full pack still trades by quantity: freed slots cover the bones stack", async (t) => {
  const f = h.actor(t, { at: [TILE[0], TILE[1] - 1, 0], stage: 0 });
  const npc = h.spawn(f, ODD, TILE);
  fillPack(f, 3);
  const lines = await play(f, () => useAmulet(f, npc, UNCHARGED), [], 2);
  assert.ok(lines.some((line) => line.includes("Here's 60 big bones")), JSON.stringify(lines));
  assert.equal(f.player.getInventory().getAmount(UNCHARGED), 1);
  assert.equal(f.player.getInventory().getAmount(NOTED_BONES), 60);
});

test("a payout that will not fully fit refused whole: amulets and bones unchanged", async (t) => {
  const f = h.actor(t, { at: [TILE[0], TILE[1] - 1, 0], stage: 0 });
  const npc = h.spawn(f, ODD, TILE);
  const MAX = 2147483647;
  f.player.getInventory().add(new h.core.Item(NOTED_BONES, MAX - 10), false);
  f.player.getInventory().add(new h.core.Item(UNCHARGED, 2), false);
  const lines = await play(f, () => useAmulet(f, npc, UNCHARGED), [], 2);
  assert.ok(!lines.some((line) => line.includes("Here's 60 big bones")), JSON.stringify(lines));
  assert.equal(f.player.getInventory().getAmount(UNCHARGED), 2, "amulets kept");
  assert.equal(f.player.getInventory().getAmount(NOTED_BONES), MAX - 10, "bones unchanged, no partial credit");
});

test("an existing bones stack with room tops up in a full pack", async (t) => {
  const f = h.actor(t, { at: [TILE[0], TILE[1] - 1, 0], stage: 0 });
  const npc = h.spawn(f, ODD, TILE);
  f.player.getInventory().add(new h.core.Item(NOTED_BONES, 100), false);
  fillPack(f, 1, 1);
  await play(f, () => useAmulet(f, npc, UNCHARGED), ["Yes"]);
  assert.equal(f.player.getInventory().getAmount(UNCHARGED), 0);
  assert.equal(f.player.getInventory().getAmount(NOTED_BONES), 130);
});

test("an amulet gone by confirmation refuses the whole swap, on both sides", async (t) => {
  const { f, npc } = oddMan(t, [[UNCHARGED, 2]]);
  await useAmulet(f, npc, UNCHARGED);
  // Advance to the quantity menu, then one amulet leaves the pack before it is answered.
  for (let i = 0; i < 300 && !f.player.getCreationMenu?.(); i++) {
    const line = h.shown(f);
    if (!line || line.who === "ActionDialogue") { h.tick(f); continue; }
    if (line.who === "menu") break;
    await h.continueLine(f);
  }
  const menu = f.player.getCreationMenu?.();
  assert.ok(menu, "quantity menu open");
  f.player.getInventory().deleteNumber(UNCHARGED, 1);
  menu.execute(menu.getItems()[0], 2);
  const lines = await play(f, async () => {});
  assert.ok(!lines.some((line) => line.includes("Here's 60 big bones")), JSON.stringify(lines));
  assert.equal(f.player.getInventory().getAmount(UNCHARGED), 1, "the remaining amulet is kept");
  assert.equal(f.player.getInventory().getAmount(NOTED_BONES), 0, "no bones for amulets not handed over");
});

test("the offered amulet dropped before Yes pays nothing", async (t) => {
  const { f, npc } = oddMan(t, [[UNCHARGED, 1]]);
  await useAmulet(f, npc, UNCHARGED);
  await h.converse(f, async () => {}); // run to the Yes/No menu
  f.player.getInventory().deleteNumber(UNCHARGED, 1);
  const lines = await play(f, async () => {}, ["Yes"]);
  assert.ok(!lines.some((line) => line.includes("Here's 30 big bones")), JSON.stringify(lines));
  assert.equal(f.player.getInventory().getAmount(NOTED_BONES), 0);
});

test("control: another item draws no giantsoul talk", async (t) => {
  const { f, npc } = oddMan(t, [[4151, 1]]);
  const lines = await play(f, () => useAmulet(f, npc, 4151));
  assert.ok(!lines.some((line) => line.includes("giantsoul") || line.includes("big bones per amulet")), JSON.stringify(lines));
  assert.equal(f.player.getInventory().getAmount(4151), 1);
});
