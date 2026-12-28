// Run after `yarn build`: node --test tests/hazeel-cult-hand-in.test.cjs
//
// Handing Ceril his armour, as live plays it (rsprox.com 27244c3571ca431f87a34e7dd54baf61): the box takes the armour (tick
// 6243), and Jones's smirk, once continued, brings the stage, five coins and the mock scroll on one tick (6298-6299).
// Real packets, every plugin, the real transcripts.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { encodeVarbit, encodeVarp } = require("../dist/net/protocol/ClientProtocol");
const { h, setup, enter, own, sentAt, play, walk } = require("./hazeel-cult-harness.cjs");

const QUEST_VARP = 223, GIVEN_ARMOUR = 14772, SCROLL = 153;
const GIVEN = "hazeel-cult:armour-given";
const CHEST = 46713, CHEST_TILE = [2611, 9674], BY_THE_CHEST = [2610, 9674, 0];
const ITEM_BOX = 193, STATEMENT_BOX = 229;
const ARMOUR_BOX = "You give the armour to Ceril.", SMIRK = "Jones smirks at you.";

before(setup);
after(h.teardown);

const amount = (f, item) => f.player.getInventory().getAmount(h.core.ItemIdentifiers[item]);
const talkToCeril = (f) => h.talk(f, own(f, h.core.NpcIdentifiers.CERIL_CARNILLEAN));
const chatbox = (f) => f.player.getPacketSender().getChatboxGroupId();

test("the armour goes with its box, the pay with Jones's smirk", async (t) => {
  const f = enter(t, { stage: 6, items: ["CARNILLEAN_ARMOUR"] });
  await talkToCeril(f);
  await play(f, [], (line) => line.text.startsWith("Well done!"));
  assert.equal(amount(f, "CARNILLEAN_ARMOUR"), 1, "still the player's while they talk");
  await h.continueLine(f);
  assert.equal(h.shown(f).text, ARMOUR_BOX);
  assert.equal(chatbox(f), ITEM_BOX);
  assert.equal(amount(f, "CARNILLEAN_ARMOUR"), 0);
  assert.deepEqual(sentAt(f, encodeVarbit(GIVEN_ARMOUR, 1)).slice(0, 1), [f.tick]);
  await play(f, [], (line) => line.text.startsWith(SMIRK));
  assert.equal(chatbox(f), STATEMENT_BOX);
  assert.deepEqual([h.stage(f), amount(f, "COINS")], [6, 0], "nothing yet");
  await h.continueLine(f);
  assert.deepEqual([h.stage(f), amount(f, "COINS"), f.player.getInterfaceId()], [7, 5, SCROLL]);
  assert.deepEqual(sentAt(f, encodeVarp(QUEST_VARP, 7)), [f.tick], "all on the continue's tick");
  assert.equal(f.player.getAttribute(GIVEN), false);
  h.ticks(f, 5);
  assert.deepEqual([amount(f, "COINS"), f.player.getInterfaceId()], [5, SCROLL], "once, and the scroll stays up");
});

test("a player who leaves with the armour given is paid when they come back, once", async (t) => {
  const f = enter(t, { stage: 6, items: ["CARNILLEAN_ARMOUR"] });
  await talkToCeril(f);
  await play(f, [], (line) => line.text === ARMOUR_BOX);
  await walk(f, [2567, 3268]);
  h.ticks(f, 5);
  assert.equal(h.shown(f), null);
  assert.deepEqual([h.stage(f), amount(f, "COINS"), f.player.getAttribute(GIVEN)], [6, 0, true]);
  await talkToCeril(f);
  const lines = await play(f);
  assert.match(lines[0].text, /^Before we send you on your way/, "the talk goes on from the armour");
  assert.ok(!lines.some(({ text }) => text === ARMOUR_BOX));
  assert.deepEqual([h.stage(f), amount(f, "COINS")], [7, 5]);
});

test("the chest gives no second armour between the two", async (t) => {
  const f = enter(t, { stage: 6, at: BY_THE_CHEST, attributes: { [GIVEN]: true } });
  await h.clickObject(f, CHEST, CHEST_TILE);
  h.ticks(f, 8);
  assert.equal(amount(f, "CARNILLEAN_ARMOUR"), 0);
});

test("armour dropped during the talk is not taken and pays nothing", async (t) => {
  const f = enter(t, { stage: 6, items: ["CARNILLEAN_ARMOUR"] });
  await talkToCeril(f);
  await play(f, [], (line) => line.text.startsWith("Well done!"));
  f.player.getInventory().deleteNumber(h.core.ItemIdentifiers.CARNILLEAN_ARMOUR, 1);
  await play(f);
  assert.deepEqual([h.stage(f), amount(f, "COINS")], [6, 0]);
});

test("a full pack gets its coins at the player's feet, not nowhere", async (t) => {
  const f = enter(t, { stage: 6, attributes: { [GIVEN]: true }, items: Array(28).fill("BUCKET") });
  await talkToCeril(f);
  await play(f);
  assert.equal(h.stage(f), 7);
  const ground = h.core.ItemOnGroundManager.ownedBy(f.player.getUsername()).filter((item) => item.getItem().getId() === h.core.ItemIdentifiers.COINS);
  assert.deepEqual(ground.map((item) => item.getItem().getAmount()), [5]);
});
