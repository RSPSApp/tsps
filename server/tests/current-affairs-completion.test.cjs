// Run after `yarn build`: node --test tests/current-affairs-completion.test.cjs
// Current Affairs' completion scroll and jingle, as rsprox.com a1f3b1ae t2106 and 6434f838 t1527 send them.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { h, setup, actor, step, TALKS, MAYOR, DUCK, COUPON } = require("./helpers/current-affairs.cjs");

const SCROLL = 153, TITLE = 4, MODEL = 5, FIRST_LINE = 9, LINES = 7;
before(setup);
after(() => h.teardown());

test("the end: the mayor on the scroll, its lines in live's order, and jingle 154", async (t) => {
  const talk = TALKS["Arhein, the end"], f = actor(t, talk), sender = f.player.getPacketSender();
  const jingles = [], text = new Map(), models = [], places = [];
  const spy = (name, note) => {
    const send = sender[name];
    sender[name] = function (...args) {
      note(...args);
      return send.apply(this, args);
    };
  };
  const child = (uid) => (uid >>> 16 === SCROLL ? uid & 0xffff : -1);
  spy("sendJingle", (id) => jingles.push(id));
  spy("sendString", (words, uid) => { if (child(uid) >= 0) text.set(child(uid), words); });
  spy("sendItemOnInterfaces", (uid, item, zoom) => { if (child(uid) >= 0) models.push([child(uid), item, zoom]); });
  spy("sendInterfacePosition", (uid, x, y) => { if (child(uid) >= 0) places.push([child(uid), x, y]); });
  h.tick(f);
  f.picks = [...talk.picks];
  await h.talk(f, h.spawn(f, talk.npc, [talk.at[0] - 1, talk.at[1], talk.at[2]]));
  while (await step(f));
  assert.equal(h.stage(f), 45);
  assert.equal(f.player.getInterfaceId(), SCROLL, "the scroll stays open");
  assert.deepEqual(jingles, [154]);
  assert.deepEqual(models.at(-1), [MODEL, MAYOR, 400]);
  assert.deepEqual(places.at(-1), [MODEL, 78, 128]);
  assert.equal(text.get(TITLE), "You have completed Current Affairs!");
  assert.deepEqual(Array.from({ length: LINES }, (_, i) => text.get(FIRST_LINE + i)), [
    "1 Quest Point", "1,400 Sailing XP", "1,000 Fishing XP", "Access to charting currents", "The current duck", "The Mayor of Catherby", "25 Sawmill coupons (oak)",
  ]);
  assert.deepEqual([MAYOR, DUCK, COUPON].map((id) => f.player.getInventory().getAmount(id)), [1, 1, 25]);
});
