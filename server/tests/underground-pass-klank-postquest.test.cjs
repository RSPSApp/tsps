// Run after `yarn build`: node --test tests/underground-pass-klank-postquest.test.cjs
// Underground Pass: after the quest, Klank (4552 at (2323, 9804, 0)) greets the player from
// his own page's after-completing talk (Transcript:Klank,
// "standard-dialogue-after-completing-underground-pass") instead of the quest-page
// gauntlets-sale talk. Before the quest he still gives the pre-quest greeting (control).
// Real dispatch, cache and map; no client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "underground_pass";

const KLANK = 4552;
const LAIR_TILE = [2323, 9804, 0], PLAYER_TILE = [2323, 9805, 0];
before(() => h.setup([[2323, 9805]], { definitions: true }));
after(() => h.teardown());

async function talk(t, stage) {
  const f = h.actor(t, { at: PLAYER_TILE, stage });
  const npc = h.spawn(f, KLANK, LAIR_TILE);
  assert.equal(npc.getContentId?.(f.player) ?? npc.getId?.(), KLANK);
  return h.converse(f, () => h.talk(f, npc));
}

test("post-quest Klank greets the player from his own page", async (t) => {
  const lines = await talk(t, h.quest().completionValue);
  assert.ok(lines.some((line) => line.includes("Hello again adventurer, so you're still around?")), JSON.stringify(lines));
  assert.ok(!lines.some((line) => line.includes("Hello my good man.")), JSON.stringify(lines));
});

async function buyGauntlets(t, coins) {
  const f = h.actor(t, { at: PLAYER_TILE, stage: h.quest().completionValue });
  if (coins > 0) f.player.getInventory().add(new h.core.Item(995, coins));
  const npc = h.spawn(f, KLANK, LAIR_TILE);
  const lines = await h.converse(f, () => h.talk(f, npc), ["Have you anymore gauntlets?", "Okay then, I'll take a pair."]);
  return { f, lines };
}

test("a returning buyer with 5,000 coins is charged and receives the gauntlets", async (t) => {
  const { f, lines } = await buyGauntlets(t, 5000);
  assert.ok(lines.some((line) => line.includes("Klank sells you some gauntlets.")), JSON.stringify(lines));
  assert.equal(f.player.getInventory().getAmount(995), 0);
  assert.ok(f.player.getInventory().contains(1495), "Klank's gauntlets received");
});

test("a buyer without 5,000 coins is refused and keeps their coins", async (t) => {
  const { f, lines } = await buyGauntlets(t, 100);
  assert.ok(lines.some((line) => line.includes("Sorry, I can't sell them any cheaper than that.")), JSON.stringify(lines));
  assert.equal(f.player.getInventory().getAmount(995), 100);
  assert.ok(!f.player.getInventory().contains(1495));
});

test("with a full pack the sale is refused, the box stays open until Continue, and nothing is charged", async (t) => {
  const f = h.actor(t, { at: PLAYER_TILE, stage: h.quest().completionValue });
  f.player.getInventory().add(new h.core.Item(995, 5001));
  const inv = f.player.getInventory();
  for (let i = 0; i < inv.capacity(); i++) if (!inv.getItems()[i] || inv.getItems()[i].getId() === -1) inv.setItem(i, new h.core.Item(386, 1));
  assert.equal(inv.getFreeSlots(), 0, "pack is full");
  const npc = h.spawn(f, KLANK, LAIR_TILE);
  await h.talk(f, npc);
  const manager = f.player.getDialogueManager();
  const refusal = (cur) => cur?.getText?.()?.includes("don't have enough room for them");
  // Drive the two menus without continuing lines, until the refusal box is current.
  for (const pick of ["Have you anymore gauntlets?", "Okay then, I'll take a pair."]) {
    for (let i = 0; i < 300 && !refusal(manager.getCurrent()); i++) {
      const line = h.shown(f);
      if (line?.who === "menu") { await h.choose(f, pick); break; }
      if (!line) h.tick(f);
      else await h.continueLine(f);
    }
  }
  for (let i = 0; i < 60 && !refusal(manager.getCurrent()); i++) {
    const line = h.shown(f);
    if (line && line.who !== "menu") await h.continueLine(f);
    else h.tick(f);
  }
  assert.ok(refusal(manager.getCurrent()), `refusal box open: ${manager.getCurrent()?.getText?.()}`);
  for (let i = 0; i < 5; i++) h.tick(f);
  assert.ok(refusal(manager.getCurrent()), "refusal box stays open until Continue");
  assert.equal(f.player.getInventory().getAmount(995), 5001);
  assert.ok(!f.player.getInventory().contains(1495));
  await h.continueLine(f);
  for (let i = 0; i < 20 && manager.getCurrent(); i++) h.tick(f);
  assert.equal(manager.getCurrent(), undefined, "Continue closes the refusal box");
  assert.ok(!f.said.some((s) => s.text.includes("Klank sells you some gauntlets.")), JSON.stringify(f.said));
  assert.equal(f.player.getInventory().getAmount(995), 5001);
  assert.ok(!f.player.getInventory().contains(1495));
});

test("with Song of the Elves started Klank yields to the generic talk", async (t) => {
  const f = h.actor(t, { at: PLAYER_TILE, stage: h.quest().completionValue, attributes: { "quest.song_of_the_elves.stage": 1 } });
  const npc = h.spawn(f, KLANK, LAIR_TILE);
  const lines = await h.converse(f, () => h.talk(f, npc));
  assert.ok(!lines.some((line) => line.includes("Hello again adventurer, so you're still around?")), JSON.stringify(lines));
});

test("control: mid-quest Klank still gives the gauntlets-sale greeting", async (t) => {
  const lines = await talk(t, 6); // STAGE.LAIR, before completion
  assert.ok(lines.some((line) => line.includes("Hello my good man.")), JSON.stringify(lines));
});
