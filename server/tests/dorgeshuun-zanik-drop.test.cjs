// Run after `yarn build`: node --test tests/dorgeshuun-zanik-drop.test.cjs
// Death to the Dorgeshuun: Drop on Zanik's body keeps her and says why (the quest transcript).
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const World = require("./helpers/boss-world.cjs");

const TILE = [3222, 3230];
let core;
before(async () => { ({ core } = await World.start([TILE])); });
after(() => World.stop());

test("Zanik's body can't be dropped", async (t) => {
  const it = World.player(t, TILE);
  const { ZANIK } = core.ItemIdentifiers;
  it.getInventory().adds(ZANIK, 1);
  const heads = [], sender = it.getPacketSender(), send = sender.sendInterfaceAnimation;
  sender.sendInterfaceAnimation = (...args) => { heads.push(args.at(-1)); return send.apply(sender, args); };
  await World.clickItem(it, ZANIK, "Drop");
  World.tick(2);
  assert.equal(it.getInventory().getAmount(ZANIK), 1, "she is still carried");
  assert.ok(it.messages.some((m) => String(m).endsWith("I can't just leave Zanik's body lying around! I should take her to Juna.")), it.messages.join("\n"));
  assert.deepEqual(heads, [611], "chatsad2, as recorded (1002637, tick 2698)");
});
