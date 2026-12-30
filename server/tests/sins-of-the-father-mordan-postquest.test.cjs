// Run after `yarn build`: node --test tests/sins-of-the-father-mordan-postquest.test.cjs
// Sins of the Father: once Sins and The Blood Moon Rises are both complete, Mordan Nikazsi
// (9589 at (3662, 3347, 0)) talks from his after-completion page (Transcript:Mordan Nikazsi,
// "after-completion-of-the-blood-moon-rises") instead of the when-not-disguised slave-pens
// line. With only Sins complete he still gives that line (control). Real dispatch, cache
// and map; no client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "sins_of_the_father";

const MORDAN = 9589;
const PRISON_TILE = [3662, 3347, 0], PLAYER_TILE = [3662, 3348, 0];
before(() => h.setup([[3662, 3348]], { definitions: true }));
after(() => h.teardown());

const LEG = 24792;
const BLOOD_MOON_DONE = { "quest.the_blood_moon_rises.stage": 110 };

async function talk(t, { attributes = BLOOD_MOON_DONE, picks = [], items = [] } = {}) {
  const f = h.actor(t, { at: PLAYER_TILE, stage: h.quest().completionValue, attributes, items });
  const npc = h.spawn(f, MORDAN, PRISON_TILE);
  assert.equal(npc.getContentId?.(f.player) ?? npc.getId?.(), MORDAN);
  const lines = await h.converse(f, () => h.talk(f, npc), picks);
  return { f, lines };
}

test("after Blood Moon Rises Mordan offers a leg instead of the slave-pens line", async (t) => {
  const { lines } = await talk(t);
  assert.ok(lines.some((line) => line.includes("Fancy a leg?")), JSON.stringify(lines));
  assert.ok(!lines.some((line) => line.includes("Get back to the slave pens")), JSON.stringify(lines));
});

test("'Go on then.' gives one severed leg", async (t) => {
  const { f, lines } = await talk(t, { picks: ["Go on then."] });
  assert.equal(f.player.getInventory().getAmount(LEG), 1, JSON.stringify(lines));
});

test("'Go on then.' with a full pack refuses without the hand-over", async (t) => {
  const dagger = h.core.ItemIdentifiers.BRONZE_DAGGER;
  const { f, lines } = await talk(t, { picks: ["Go on then."], items: Array(28).fill(dagger) });
  assert.ok(f.messages.some((m) => m.text.includes("You don't have enough inventory space.")), JSON.stringify(f.messages));
  assert.ok(!lines.some((line) => line.includes("hands you a severed leg")), JSON.stringify(lines));
  assert.ok(!f.messages.some((m) => m.text.includes("hands you a severed leg")), JSON.stringify(f.messages));
  assert.equal(f.player.getInventory().getAmount(LEG), 0);
});

test("'I think I'll pass.' gives nothing", async (t) => {
  const { f, lines } = await talk(t, { picks: ["I think I'll pass."] });
  assert.ok(lines.some((line) => line.includes("Suit yourself.")), JSON.stringify(lines));
  assert.equal(f.player.getInventory().getAmount(LEG), 0);
});

test("control: with only Sins complete Mordan still gives the slave-pens line", async (t) => {
  const { lines } = await talk(t, { attributes: {} });
  assert.ok(lines.some((line) => line.includes("Get back to the slave pens before I call the guards!")), JSON.stringify(lines));
});
