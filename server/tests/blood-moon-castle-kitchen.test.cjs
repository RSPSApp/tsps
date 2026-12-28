// Run after `yarn build`: node --test tests/blood-moon-castle-kitchen.test.cjs
//
// The Blood Moon Rises: the kitchen's sink and larder cabinet answer clicks with the recorded boxes
// (rsprox 4288 lines 71026-71671). Real quest plugin, player, cache and map; no client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const Q = "quest.the_blood_moon_rises.";
const PLUG = 33747;
const KITCHEN_SINK = 61719, LARDER_CABINET = 61726;

before(async () => {
  h.key = "the_blood_moon_rises";
  await h.setup([[2308, 7411], [2360, 7403], [2309, 7411], [2360, 7404]], { definitions: true });
});
after(() => h.teardown());

const kitchenActor = (t) => h.actor(t, { at: [2309, 7411, 0], stage: 40,
  attributes: { [`${Q}castle-native-stage`]: 74 } });

test("the full kitchen sink asks, then its plug comes out with the recorded box", async (t) => {
  const f = kitchenActor(t);
  await h.clickObject(f, KITCHEN_SINK, [2308, 7411]);
  const menu = h.shown(f);
  assert.equal(menu.who, "menu");
  assert.equal(menu.title, "The sink is full of blood.");
  assert.equal(menu.text, "Remove the plug.|Leave it.");
  await h.choose(f, "Remove the plug.");
  for (let i = 0; i < 15 && !h.shown(f); i++) h.tick(f);
  assert.match(h.shown(f).text,
    /You remove the plug from the sink and the blood drains out\. You notice something wedged in the drain, but you're unable to reach it\./);
  assert.equal(f.player.getInventory().getAmount(PLUG), 1, "the plug is in the bag");
});

test("the larder cabinet is sealed shut with the wedged item behind it", async (t) => {
  const f = h.actor(t, { at: [2360, 7404, 0], stage: 40,
    attributes: { [`${Q}castle-native-stage`]: 74 } });
  await h.clickObject(f, LARDER_CABINET, [2360, 7403]);
  assert.match(h.shown(f).text,
    /The cabinet is sealed shut\. You notice something wedged behind it, but you're unable to reach it\./);
});
