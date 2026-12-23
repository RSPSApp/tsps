// Run after `yarn build`: node --test tests/tribal-totem-scroll.test.cjs
// The Tribal Totem hand-in with real packets, plugins, cache and map: the completion scroll's model as live sends it.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const KANGAI_MAU_TILE = [2789, 3182, 0];
const SCROLL_MODEL = (153 << 16) | 5;
let I;

before(async () => {
  h.key = "tribal_totem";
  await h.setup([KANGAI_MAU_TILE]);
  I = h.core.ItemIdentifiers;
});
after(() => h.teardown());

// rsprox.com 2276f7ac90cb4a36a739db56c2701ce4, ticks 781-795.
test("handing in the totem puts it on the completion scroll at zoom 400 and 78,128", async (t) => {
  const f = h.actor(t, { stage: 4, at: [2790, 3182, 0], items: [I.TOTEM], done: [] });
  const places = [];
  const sender = f.player.getPacketSender();
  const position = sender.sendInterfacePosition.bind(sender);
  sender.sendInterfacePosition = (...args) => { places.push(args); return position(...args); };
  const kangaiMau = h.spawn(f, h.core.NpcIdentifiers.KANGAI_MAU, KANGAI_MAU_TILE);
  await h.converse(f, () => h.talk(f, kangaiMau));
  assert.equal(h.stage(f), 5);
  assert.deepEqual(f.calls.filter((call) => call.name === "sendItemOnInterfaces" && call.args[0] === SCROLL_MODEL)
    .map((call) => call.args.slice(1)), [[I.TOTEM, 400]]);
  assert.deepEqual(places.filter(([id]) => id === SCROLL_MODEL).map(([, ...place]) => place), [[78, 128]]);
});
