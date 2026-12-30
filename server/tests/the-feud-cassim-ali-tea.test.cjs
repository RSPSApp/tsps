// Run after `yarn build`: node --test tests/the-feud-cassim-ali-tea.test.cjs
// Pollnivneach: Cassim (12104 at 3511,3049) and Ali the Tea Seller (12102 at
// 3489,3058) each have first and subsequent talks on their Wiki pages. After the
// first talk the subsequent one plays, and it survives a save (persisted
// attributes). Cassim's tea topic is offered only after the player has spoken
// to Ali (the dump's condition on that topic in both of Cassim's variants).
// Before this neither NPC ever switched and the tea topic was always offered.
// Wiki evidence only; no recording checked.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "the_feud";

const CASSIM = 12104, CASSIM_TILE = [3511, 3049, 0], CASSIM_SPOT = [3511, 3048, 0];
const ALI = 12102, ALI_TILE = [3489, 3058, 0], ALI_SPOT = [3489, 3057, 0];
before(() => h.setup([[3511, 3049], [3489, 3058]], { definitions: true }));
after(() => h.teardown());

async function talk(f, id, tile, picks = []) {
  const npc = h.spawn(f, id, tile);
  return h.converse(f, () => h.talk(f, npc), picks);
}

test("Cassim plays his subsequent talk after the first, and it is saved", async (t) => {
  const f = h.actor(t, { at: CASSIM_SPOT, stage: 0 });
  const first = await talk(f, CASSIM, CASSIM_TILE, ["I'd best be off."]);
  assert.ok(first.some((line) => line.includes("Greetings! I'm Cassim. Welcome to my home.")), JSON.stringify(first));
  assert.equal(f.player.getAttribute("the-feud:cassim-heard"), 1);
  const second = await talk(f, CASSIM, CASSIM_TILE, ["I'd best be off."]);
  assert.ok(second.some((line) => line.includes("Welcome back.")), JSON.stringify(second));
  assert.ok(!second.some((line) => line.includes("Greetings! I'm Cassim")), JSON.stringify(second));
});

test("the saved heard flag alone (a returning player) plays the subsequent talk", async (t) => {
  const f = h.actor(t, { at: CASSIM_SPOT, stage: 0, attributes: { "the-feud:cassim-heard": 1 } });
  const lines = await talk(f, CASSIM, CASSIM_TILE, ["I'd best be off."]);
  assert.ok(lines.some((line) => line.includes("Welcome back.")), JSON.stringify(lines));
});

test("Ali the Tea Seller plays his subsequent talk after the first", async (t) => {
  const f = h.actor(t, { at: ALI_SPOT, stage: 0 });
  const first = await talk(f, ALI, ALI_TILE);
  assert.ok(first.some((line) => line.includes("Hello.")), JSON.stringify(first));
  assert.equal(f.player.getAttribute("the-feud:ali-tea-seller-heard"), 1);
  const second = await talk(f, ALI, ALI_TILE, ["How's the tea coming along?"]);
  assert.ok(second.some((line) => line.includes("never actually made me that tea") || line.includes("get the water boiling")), JSON.stringify(second));
  assert.ok(!second.some((line) => line.startsWith("Ali the Tea Seller: Hello.")), JSON.stringify(second));
});

test("interrupting Ali before his greeting keeps the first talk", async (t) => {
  const f = h.actor(t, { at: ALI_SPOT, stage: 0 });
  const npc = h.spawn(f, ALI, ALI_TILE);
  await h.talk(f, npc);
  h.ticks(f, 3);
  // The player's "Hello." is on screen; Ali has not spoken yet, so a save here
  // must not mark the first conversation as heard.
  assert.equal(f.player.getAttribute("the-feud:ali-tea-seller-heard") ?? 0, 0);
  // Continuing to Ali's greeting marks it, and the talk then plays to its menu.
  await h.continueLine(f);
  assert.equal(f.player.getAttribute("the-feud:ali-tea-seller-heard"), 1);
  assert.ok(h.shown(f)?.text?.includes("Welcome! I'm Ali"), JSON.stringify(h.shown(f)));
  const lines = await h.converse(f, async () => {});
  assert.ok(lines.some((line) => line.includes("MENU")), JSON.stringify(lines));
});

test("Cassim's tea topic waits until Ali has been spoken to", async (t) => {
  const f = h.actor(t, { at: CASSIM_SPOT, stage: 0 });
  const before = await talk(f, CASSIM, CASSIM_TILE, ["I'd best be off."]);
  assert.ok(!before.some((line) => line.includes("How's the tea here?")), JSON.stringify(before));
  f.player.setLocation(new h.core.Location(...ALI_SPOT));
  await talk(f, ALI, ALI_TILE, ["I'd best be heading off."]);
  assert.equal(f.player.getAttribute("the-feud:ali-tea-seller-heard"), 1);
  f.player.setLocation(new h.core.Location(...CASSIM_SPOT));
  const afterAli = await talk(f, CASSIM, CASSIM_TILE, ["How's the tea here?"]);
  assert.ok(afterAli.some((line) => line.includes("How's the tea here?")), JSON.stringify(afterAli));
  assert.ok(afterAli.some((line) => line.includes("Zamorak's Fire")), JSON.stringify(afterAli));
});
