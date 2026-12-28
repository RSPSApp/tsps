// Run after `yarn build`: node --test tests/shadows-of-custodia-scroll.test.cjs
//
// The completion of Shadows of Custodia, on the continue of Ariadna's last line, as rsprox.com 55eb951085de40f1bdfe8a34ded7649e
// tick 8078, ec0ac4a8dcc448f7881f9295ec3c5f49 tick 14330 and rsprox.net 3127 tick 1010 show it. Real packets, every plugin.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const X = require("./helpers/shadows-of-custodia.cjs");
const { h, FLAG, talkTo, each, actor, until, says, proceed, tick } = X;

before(X.setup);
after(h.teardown);

test("the completion scroll has live's antler guard, where live has it, and its lines", () => each(async (t) => {
  const f = actor(t, { stage: 22, flags: FLAG.CREATURES_SLAIN });
  const placed = [], jingles = [], sender = f.player.getPacketSender();
  const { sendInterfacePosition: place, sendJingle: jingle } = sender;
  sender.sendInterfacePosition = function (...args) { placed.push(args); return place.apply(this, args); };
  sender.sendJingle = function (...args) { jingles.push(args[0]); return jingle.apply(this, args); };
  await talkTo("CAPTAIN_ARIADNA")(f);
  await until(f, says("Thank you. All the best, traveller."));
  assert.equal(h.stage(f), 22, "not before the last continue");
  await proceed(f);
  tick(f);
  assert.equal(h.stage(f), 24);
  assert.deepEqual(jingles, [153]);
  const at = (child) => (153 << 16) | child;
  assert.deepEqual(f.calls.filter(({ name, args }) => name === "sendItemOnInterfaces" && args[0] === at(5)).map(({ args }) => args.slice(1)), [[31081, 400]]);
  assert.deepEqual(placed, [[at(5), 78, 128]]);
  const line = (child) => f.calls.findLast(({ name, args }) => name === "sendString" && args[1] === at(child))?.args[0];
  assert.deepEqual([4, 9, 10, 11, 12, 13, 14, 15].map(line), ["You have completed Shadows of Custodia!", "2 Quest Points", "Stalker Den Access",
    "10,000 Slayer XP", "4,000 Hunter XP", "3,000 Fishing XP", "3,000 Construction XP", ""]);
}));
