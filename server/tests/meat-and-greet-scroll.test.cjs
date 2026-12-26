// Run after `yarn build`: node --test tests/meat-and-greet-scroll.test.cjs
// Meat and Greet's reward scroll as rsprox.com d53c688b24434f6e8f477502f0e8de91 (t2645) and 464c82fd0640467b905888cfb0ad4607 (t1412)
// show it, at the end of Emelio's last talk.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { h, setup, TALKS, begin, answer, TEST_KEBAB } = require("./helpers/meat-and-greet-talks.cjs");

before(setup);
after(() => h.teardown());

test("the kebab's place and zoom on the scroll, its reward lines and the jingle", async (t) => {
  const f = await begin(TALKS["Emelio, the end"]), sender = f.player.getPacketSender(), sent = [];
  t.after(() => f.leave());
  for (const name of ["sendJingle", "sendInterfacePosition", "sendItemOnInterfaces", "sendString"]) {
    const original = sender[name].bind(sender);
    sender[name] = (...args) => { sent.push([name, ...args]); return original(...args); };
  }
  for (let i = 0; i < 40 && h.stage(f) !== 26; i++) await answer(f);
  h.ticks(f, 2);
  assert.equal(f.player.getInterfaceId(), 153);
  const of = (name) => sent.filter((call) => call[0] === name).map((call) => call.slice(1)), MODEL = (153 << 16) | 5;
  assert.deepEqual(of("sendJingle"), [[152, 6325]]);
  assert.deepEqual(of("sendItemOnInterfaces").filter(([uid]) => uid === MODEL), [[MODEL, TEST_KEBAB, 400]]);
  assert.deepEqual(of("sendInterfacePosition").filter(([uid]) => uid === MODEL), [[MODEL, 78, 127]]);
  const line = (child) => of("sendString").findLast(([, uid]) => uid === ((153 << 16) | child))?.[0];
  assert.deepEqual([4, 9, 10, 11, 12, 13].map(line),
    ["You have completed Meat and Greet!", "1 Quest Point", "8,000 Cooking XP", "Access to Emelio's Kebab", "Shop", ""]);
});
