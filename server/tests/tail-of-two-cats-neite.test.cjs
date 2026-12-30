// Run after `yarn build`: node --test tests/tail-of-two-cats-neite.test.cjs
//
// Neite (spawn 4211, resolving to 8035): without a worn catspeak amulet she only
// miaows overhead; wearing one she talks, with the pre-quest talk before A Tail
// of Two Cats is complete and the after-quest talk once it is.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const h = require("./quest-capture-harness.cjs");
h.key = "a_tail_of_two_cats";
before(() => h.setup([[3298, 2757], [2930, 3557]]));
after(() => h.teardown());

const NEITE_SPAWN = 4211; // npc-spawns.json: 3298,2757
const AT = [3298, 2756, 0];

async function talkToNeite(t, opts, wornAmuletId) {
  const f = h.actor(t, opts);
  if (wornAmuletId) {
    f.player.getEquipment().setItem(h.core.Equipment.AMULET_SLOT, new h.core.Item(wornAmuletId, 1));
  }
  const npc = h.spawn(f, NEITE_SPAWN, [3298, 2757, 0]);
  await h.talk(f, npc);
  h.ticks(f, 2);
  return f;
}

async function follow(f, picks = []) {
  const seen = [];
  const queue = [...picks];
  for (let i = 0; i < 120; i++) {
    const line = h.shown(f);
    if (!line) break;
    seen.push(line.text);
    if (line.who === "menu") {
      if (!queue.length) break;
      await h.choose(f, queue.shift());
    } else await h.continueLine(f);
  }
  return seen;
}

test("without a catspeak amulet worn, Neite only miaows overhead", async (t) => {
  const f = await talkToNeite(t, { stage: 0, at: AT });
  assert.ok(!h.shown(f), "no dialogue");
  assert.ok(f.messages.some((m) => /Miaoww/.test(m.text ?? "")), JSON.stringify(f.messages));
});

test("wearing a catspeak amulet before the quest, Neite talks", async (t) => {
  const f = await talkToNeite(t, { stage: 0, at: AT }, h.core.ItemIdentifiers.CATSPEAK_AMULET);
  const seen = await follow(f);
  assert.equal(seen[0], "Hello. What's your name?");
  assert.ok(seen.includes("I shouldn't talk to strangers."), seen.join(" | "));
  assert.ok(seen.some((text) => text.includes("I'm Neite.")), seen.join(" | "));
});

test("\"Where's Bob?\" before Bob's Sophanem trip: the Wilderness answer", async (t) => {
  const f = await talkToNeite(
    t,
    { stage: 70, at: AT, done: ["lost_city", "nature_spirit", "a_tail_of_two_cats"] },
    h.core.ItemIdentifiers.CATSPEAK_AMULET_E_,
  );
  const seen = await follow(f, ["Where's Bob?"]);
  assert.ok(seen.some((text) => text.includes("hunting noobs in the Wilderness")), seen.join(" | "));
  assert.ok(!seen.some((text) => text.includes("meant to be with you")), seen.join(" | "));
});

test("\"Where's Bob?\" during Bob's Sophanem trip: he is meant to be with you", async (t) => {
  const f = await talkToNeite(
    t,
    {
      stage: 70, at: AT, done: ["lost_city", "nature_spirit", "a_tail_of_two_cats"],
      attributes: { "dragon-slayer-ii:dream-progress": 1 },
    },
    h.core.ItemIdentifiers.CATSPEAK_AMULET_E_,
  );
  const seen = await follow(f, ["Where's Bob?"]);
  assert.ok(seen.some((text) => text.includes("He's meant to be with you")), seen.join(" | "));
  assert.ok(!seen.some((text) => text.includes("hunting noobs in the Wilderness")), seen.join(" | "));
});

test("\"Where's Bob?\" at the Sphinx handoff (dream progress 2): back to the Wilderness answer", async (t) => {
  const f = await talkToNeite(
    t,
    {
      stage: 70, at: AT, done: ["lost_city", "nature_spirit", "a_tail_of_two_cats"],
      attributes: { "dragon-slayer-ii:dream-progress": 2 },
    },
    h.core.ItemIdentifiers.CATSPEAK_AMULET_E_,
  );
  const seen = await follow(f, ["Where's Bob?"]);
  assert.ok(seen.some((text) => text.includes("hunting noobs in the Wilderness")), seen.join(" | "));
  assert.ok(!seen.some((text) => text.includes("meant to be with you")), seen.join(" | "));
});

test("at her Burthorpe spawn (8141) she does not talk, amulet or not", async (t) => {
  // After Dragon Slayer II the Burthorpe spawn resolves to the same visible form (8035) as Sophanem.
  const f = h.actor(t, { stage: 70, at: [2930, 3556, 0], done: ["lost_city", "nature_spirit", "a_tail_of_two_cats", "dragon_slayer_ii"] });
  f.player.getEquipment().setItem(h.core.Equipment.AMULET_SLOT, new h.core.Item(h.core.ItemIdentifiers.CATSPEAK_AMULET_E_, 1));
  const npc = h.spawn(f, 8141, [2930, 3557, 0]);
  await h.talk(f, npc);
  h.ticks(f, 2);
  assert.ok(!h.shown(f), "no dialogue at Burthorpe");
  assert.ok(f.messages.some((m) => /Miaoww/.test(m.text ?? "")), JSON.stringify(f.messages));
});

test("wearing the enchanted amulet after the quest, Neite talks again", async (t) => {
  const f = await talkToNeite(
    t,
    { stage: 70, at: AT, done: ["lost_city", "nature_spirit", "a_tail_of_two_cats"] },
    h.core.ItemIdentifiers.CATSPEAK_AMULET_E_,
  );
  const seen = await follow(f, ["Where's Bob?"]);
  assert.equal(seen[0], "Hello again, Neite.");
  assert.ok(seen.includes("Hello."), seen.join(" | "));
});
