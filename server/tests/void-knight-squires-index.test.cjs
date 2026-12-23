// Run after `yarn build`: node --test tests/void-knight-squires-index.test.cjs
//
// The Void Knight outpost squires 1759 and 1761 (pest_squire_1, pest_squire_3) play the outpost talk of the Squire
// transcript, as a recording of revision 237 (ticks 32 and 326) shows, not The Knight's Sword squire's lines; the
// shop squires 1764-1768 keep their own pages. Real player, plugins, cache and map: the talks are real clicks.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

before(async () => { await h.setup([[2659, 2676]], { definitions: true }); });
after(() => h.teardown());

async function talk(t, id) {
  const f = h.actor(t, { at: [2660, 2659, 0], done: [] });
  f.npc = h.spawn(f, id, [2660, 2658, 0]);
  return h.converse(f, () => h.talk(f, f.npc));
}

test("the two outpost squires the Wiki does not list play the outpost talk", async (t) => {
  for (const id of [1759, 1761]) {
    assert.deepEqual(await talk(t, id), ["Squire: Hi, how can I help you?", "MENU[Select an option]: Who are you?|What is this place?|Can you exchange my Commendation points for training?|I'm fine thanks."], String(id));
  }
});

test("the Commendation question gets the squire's reply, as recorded (rsprox 237/4012 t38-t41)", async (t) => {
  const f = h.actor(t, { at: [2660, 2659, 0], done: [] });
  f.npc = h.spawn(f, 1759, [2660, 2658, 0]);
  const lines = await h.converse(f, () => h.talk(f, f.npc), ["Can you exchange my Commendation points for training?"]);
  assert.deepEqual(lines.slice(2), ["Squire: Sorry, you'll need to speak to one of the Knights about that. I'm just a humble squire with years of training still to undergo!", "PLAYER: Alright, good luck with that."]);
});
test("the shop squires keep their own transcripts", async (t) => {
  const menus = {};
  for (const id of [1764, 1765, 1767, 1768]) menus[id] = (await talk(t, id)).at(-1);
  assert.match(menus[1764], /access my bank account/);
  for (const id of [1765, 1767, 1768]) assert.equal(menus[id], "MENU[Select an option]: What do you have for sale?|I'm fine thanks.", String(id));
  assert.match((await talk(t, 1766))[0], /Can you repair my items/);
});