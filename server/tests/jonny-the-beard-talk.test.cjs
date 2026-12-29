// Run after `yarn build`: node --test tests/jonny-the-beard-talk.test.cjs
//
// Jonny the Beard through real NPC dispatch with every plugin loaded. The recorded
// refusal (rsprox 1663, rev 226, tick 44440) is at Shield of Arrav varp 145 = 3 (its
// player also has varp 146 = 4 at login). TSPS's Shield sync sends varp 145 from its
// internal state, so each case asserts the varp value the state produces: the 1663
// state (completed via Black Arm, directions known) sends 3 and is refused with a game
// message; the Phoenix gang task (internal stage 3) sends 8 and his standard dialogue
// plays instead.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

h.key = "shield_of_arrav";
before(async () => { await h.setup([[3223, 3396]]); });
after(() => h.teardown());

const AT = [3221, 3395, 0];
const REFUSAL = "Jonny the Beard is not interested in talking.";

test("at varp 145 = 3 (the 1663 state) Jonny refuses with a game message and no dialogue", async (t) => {
  const f = h.actor(t, {
    stage: 7,
    attributes: { "shield-of-arrav.gang": 2, "shield-of-arrav:reldo-directions": true },
    at: AT,
  });
  assert.equal(f.player.getPacketSender().getVarp(145), 3, "the completed-Black-Arm state sends varp 145 = 3, as in 1663");
  const npc = h.spawn(f, 5213, [3221, 3396, 0]);
  await h.talk(f, npc);
  assert.ok(f.messages.some((m) => m.text === REFUSAL), JSON.stringify(f.messages.slice(-3)));
  assert.equal(h.shown(f), null, "no dialogue opens");
});

test("on the Phoenix gang task (internal stage 3, varp 145 = 8) his standard dialogue plays", async (t) => {
  const f = h.actor(t, {
    stage: 3,
    attributes: { "shield-of-arrav.gang": 1 },
    at: AT,
  });
  assert.equal(f.player.getPacketSender().getVarp(145), 8, "the Phoenix task sends varp 145 = 8, not 3");
  const npc = h.spawn(f, 5213, [3221, 3396, 0]);
  await h.talk(f, npc);
  const shown = h.shown(f);
  assert.ok(shown, "his dialogue opens");
  assert.match(shown.text, /Whatever you want, I'm not interested!/);
  assert.ok(!f.messages.some((m) => m.text === REFUSAL), JSON.stringify(f.messages));
});

test("another NPC in the varp-145 = 3 state still talks normally", async (t) => {
  const f = h.actor(t, {
    stage: 7,
    attributes: { "shield-of-arrav.gang": 2, "shield-of-arrav:reldo-directions": true },
    at: AT,
  });
  assert.equal(f.player.getPacketSender().getVarp(145), 3);
  const npc = h.spawn(f, 8687, [3221, 3396, 0]);
  await h.talk(f, npc);
  const shown = h.shown(f);
  assert.ok(shown, "the Tea Seller's dialogue opens");
  assert.equal(shown.npcId, 8687);
  assert.match(shown.text, /Greetings! Are you in need of refreshment\?/);
  assert.ok(!f.messages.some((m) => m.text === REFUSAL), JSON.stringify(f.messages));
});
