// Run after `yarn build`: node --test tests/monks-friend-scroll.test.cjs
//
// Monk's Friend's completion scroll as six public rsprox.com recordings show it, e.g.
// 29dea3267cbf4eecba1aada91edf2acd tick 1020. Real packets, every plugin, the real cache and map.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const SCROLL = 153;
const SCROLL_MODEL = (SCROLL << 16) | 5;
const FIRST_REWARD = 9;
const STAGE_FIXED_CART = 70;
const STAGE_COMPLETE = 80;

before(async () => {
  h.key = "monks_friend";
  await h.setup([[2606, 3210]], { definitions: true });
});
after(h.teardown);

test("Omad's party ends on the scroll with the child's blanket and live's three reward lines", async (t) => {
  const { BROTHER_OMAD } = h.core.NpcIdentifiers;
  const { CHILDS_BLANKET, LAW_RUNE } = h.core.ItemIdentifiers;
  const f = h.actor(t, { stage: STAGE_FIXED_CART, at: [2606, 3212, 0], done: [] });
  const positions = [];
  const sender = f.player.getPacketSender();
  const sendPosition = sender.sendInterfacePosition.bind(sender);
  sender.sendInterfacePosition = (...args) => { positions.push(args); return sendPosition(...args); };
  const omad = h.spawn(f, BROTHER_OMAD, [2606, 3211, 0]);

  await h.converse(f, () => h.talk(f, omad));
  for (let i = 0; i < 60 && h.stage(f) !== STAGE_COMPLETE; i++) h.tick(f);
  h.ticks(f, 2);
  assert.equal(h.stage(f), STAGE_COMPLETE);
  assert.equal(f.player.getInventory().getAmount(LAW_RUNE), 8);

  const text = (child) => f.calls.filter((call) => call.name === "sendString" && call.args[1] === ((SCROLL << 16) | child)).at(-1)?.args[0];
  assert.deepEqual([0, 1, 2, 3].map((line) => text(FIRST_REWARD + line)), ["1 Quest Point", "2,000 Woodcutting XP", "8 Law Runes", ""]);
  const models = f.calls.filter((call) => call.name === "sendItemOnInterfaces" && call.args[0] === SCROLL_MODEL);
  assert.deepEqual(models.map((call) => call.args.slice(1)), [[CHILDS_BLANKET, 400]]);
  assert.deepEqual(positions.filter(([uid]) => uid === SCROLL_MODEL), [[SCROLL_MODEL, 78, 128]]);
});
