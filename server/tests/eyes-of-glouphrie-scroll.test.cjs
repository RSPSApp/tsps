// Run after `yarn build`: node --test tests/eyes-of-glouphrie-scroll.test.cjs
//
// The end of The Eyes of Glouphrie, as four public rsprox.com recordings on normal worlds show it
// (docs/quests/eyes-of-glouphrie-scroll.md). Real packets, every plugin, the real transcript.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const SCROLL = 153, MODEL = (SCROLL << 16) | 5, FIRST_LINE = 8;
const NARNODE = 1423, NARNODE_AT = [2466, 3497, 0], BY_NARNODE = [2465, 3497, 0];

before(async () => {
  h.key = "the_eyes_of_glouphrie";
  await h.setup([[2466, 3497]], { definitions: true });
});
after(h.teardown);

/** The King's last talk, up to the line that starts with `until`. */
async function kingsTalk(t, until, items = []) {
  const f = h.actor(t, { stage: 11, at: BY_NARNODE, items, done: ["grand_tree"] });
  const sender = f.player.getPacketSender();
  f.placed = [];
  f.jingles = [];
  const place = sender.sendInterfacePosition.bind(sender), jingle = sender.sendJingle.bind(sender);
  sender.sendInterfacePosition = (...args) => { f.placed.push(args); return place(...args); };
  sender.sendJingle = (...args) => { f.jingles.push(args); return jingle(...args); };
  await h.talk(f, h.spawn(f, NARNODE, NARNODE_AT));
  for (let i = 0; i < 60 && !h.shown(f)?.text.startsWith(until); i++) await h.continueLine(f);
  assert.ok(h.shown(f)?.text.startsWith(until), `reached "${until}"`);
  return f;
}
const seeds = (f) => f.player.getInventory().getAmount(h.core.ItemIdentifiers.CRYSTAL_SAW_SEED);

test("the King's seed is shown in an item box, and only handed over with the scroll", async (t) => {
  const f = await kingsTalk(t, "King Narnode gives you a small crystal seed.");
  assert.equal(h.shown(f).who, "ItemStatementDialogue");
  assert.equal(seeds(f), 0);
  for (let i = 0; i < 10 && h.shown(f); i++) {
    assert.equal(seeds(f), 0);
    await h.continueLine(f);
  }
  assert.equal(h.stage(f), 12);
  assert.equal(seeds(f), 1);
});

test("the completion scroll: the disc, its zoom and place, the reward lines and the jingle", async (t) => {
  const f = await kingsTalk(t, "Well, I'm sure that your magical research skills");
  await h.continueLine(f);
  h.ticks(f, 3);
  assert.equal(f.player.getInterfaceId(), SCROLL);
  const { INDIGO_PENTAGON } = h.core.ItemIdentifiers;
  assert.equal(INDIGO_PENTAGON, 9620);
  assert.deepEqual(f.calls.filter((c) => c.name === "sendItemOnInterfaces" && c.args[0] === MODEL).map((c) => c.args), [[MODEL, 9620, 400]]);
  assert.deepEqual(f.placed.filter(([uid]) => uid === MODEL), [[MODEL, 78, 128]]);
  const lines = f.calls.filter((c) => c.name === "sendString" && c.args[1] >>> 16 === SCROLL && (c.args[1] & 0xffff) >= FIRST_LINE);
  assert.deepEqual(lines.map((c) => c.args[0]).filter(Boolean),
    ["You are awarded:", "2 Quest Points", "12,000 Magic XP", "6,000 Runecraft XP", "2,500 Woodcutting XP", "250 Construction XP", "A Crystal Seed"]);
  assert.deepEqual(f.jingles, [[152, 6325]]);
});
