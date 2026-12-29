// Run after `yarn build`: node --test tests/jonny-the-beard-talk.test.cjs
//
// Jonny the Beard through real NPC dispatch with every plugin loaded: at Shield of
// Arrav's gang-task stage (varp 145 = 3, rsprox 1663) Talk-to is refused with the game
// message "Jonny the Beard is not interested in talking." and no dialogue opens; at
// other stages his standard dialogue plays instead.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

h.key = "shield_of_arrav";
before(async () => { await h.setup([[3223, 3396]]); });
after(() => h.teardown());

test("at the gang-task stage Jonny refuses with a game message and no dialogue (rsprox 1663)", async (t) => {
  const f = h.actor(t, { stage: 3, at: [3221, 3395, 0] });
  const npc = h.spawn(f, 5213, [3221, 3396, 0]);
  await h.talk(f, npc);
  assert.ok(f.messages.some((m) => m.text === "Jonny the Beard is not interested in talking."), JSON.stringify(f.messages.slice(-3)));
  assert.equal(h.shown(f), null, "no dialogue opens");
});

test("before the gang task Jonny's standard dialogue plays instead", async (t) => {
  const f = h.actor(t, { stage: 0, at: [3221, 3395, 0] });
  const npc = h.spawn(f, 5213, [3221, 3396, 0]);
  await h.talk(f, npc);
  const shown = h.shown(f);
  assert.ok(shown, "his dialogue opens");
  assert.match(shown.text, /Whatever you want, I'm not interested!/);
  assert.ok(!f.messages.some((m) => m.text.includes("is not interested in talking")), JSON.stringify(f.messages));
});

test("another NPC at the gang-task stage still talks normally", async (t) => {
  const f = h.actor(t, { stage: 3, at: [3221, 3395, 0] });
  const npc = h.spawn(f, 1099, [3221, 3396, 0]);
  await h.talk(f, npc);
  assert.ok(h.shown(f) || f.said.length > 0, "the guard opens a dialogue");
  assert.ok(!f.messages.some((m) => m.text.includes("is not interested in talking")), JSON.stringify(f.messages));
});
