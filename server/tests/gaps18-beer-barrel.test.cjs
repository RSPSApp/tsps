// Run after `yarn build`: node --test tests/gaps18-beer-barrel.test.cjs
// Using a beer glass on the Barbarian Village longhall beer barrel (loc
// 11590 at 3081,3436; rsprox 3211 rev 232: use tick 2368, message and two
// shouts at 2370, first hit taken at 2371) drew the barrels message and
// turned the hall's barbarians aggressive. The same barrel loc at the
// Barbarian Outpost (2549,3561) is out of scope and does nothing. The
// aggression window length is ours (no recording settles it), so only its
// activation is asserted here.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "one_small_favour";
before(() => h.setup([[3081, 3437, 0], [2549, 3561, 0]], { definitions: true }));
after(() => h.teardown());

const BARREL = 11590; // fai_barbarian_barrel_tap
const BEER_GLASS = 1919;
const said = [];

async function useOnBarrel(t, { at, barrelAt, barbarian, extraBarbarians = [] }) {
  const f = h.actor(t, { at });
  const npc = barbarian ? h.spawn(f, barbarian.id, barbarian.at) : null;
  const watch = (n) => {
    const realChat = n.forceChat.bind(n);
    n.forceChat = (words) => { said.push(words); return realChat(words); };
  };
  if (npc) watch(npc);
  for (const extra of extraBarbarians) watch(h.spawn(f, extra.id, extra.at));
  f.player.getInventory().add(new h.core.Item(BEER_GLASS, 1));
  const slot = f.player.getInventory().getSlotForItemId(BEER_GLASS);
  await h.dispatch(f, { type: "item_on_object", widgetId: 149 << 16, objectId: BARREL, itemId: BEER_GLASS, slot, x: barrelAt[0], y: barrelAt[1] });
  h.ticks(f, 12);
  return { f, npc };
}

test("the Village barrel draws the message and puts its barbarians on the player", async (t) => {
  said.length = 0;
  const { f, npc } = await useOnBarrel(t, {
    at: [3081, 3437, 0], barrelAt: [3081, 3436],
    barbarian: { id: 3062, at: [3080, 3437, 0] }, // fai_barbarian_8, a recording shouter (1 tile)
    extraBarbarians: [
      { id: 3059, at: [3079, 3437, 0] }, // fai_barbarian_5, the second recording shouter (2 tiles)
      { id: 3055, at: [3084, 3444, 0] }, // fai_barbarian_1, 7 tiles off: silent in the recording
    ],
  });
  assert.ok(f.messages.some((m) => m.text.includes("probably don't like people messing with their barrels")), JSON.stringify(f.messages.map((m) => m.text)));
  assert.deepEqual(said, ["Oi - that's ours!", "Oi - that's ours!"]);
  const plugin = require("../plugins/areas/BarbarianBarrel.plugin.js");
  assert.equal(plugin._test.offenceActive(f.player), true);
  assert.equal(plugin._test.aggressive(f.player, npc), true);
  assert.equal(f.player.getInventory().getAmount(BEER_GLASS), 1);
});

test("the plugin loads in free worlds (the Long Hall is free-to-play)", async (t) => {
  // The loader skips members-only plugins on free worlds; this plugin must
  // carry no such flag or the whole interaction vanishes there.
  const plugin = require("../plugins/areas/BarbarianBarrel.plugin.js");
  assert.equal(plugin.members, undefined);
});

test("the Outpost barrel copy does nothing", async (t) => {
  said.length = 0;
  const { f } = await useOnBarrel(t, {
    at: [2549, 3563, 0], barrelAt: [2549, 3561],
    barbarian: { id: 3062, at: [2550, 3563, 0] },
  });
  assert.ok(!f.messages.some((m) => m.text.includes("messing with their barrels")), JSON.stringify(f.messages.map((m) => m.text)));
  const plugin = require("../plugins/areas/BarbarianBarrel.plugin.js");
  assert.equal(plugin._test.offenceActive(f.player), false);
  assert.deepEqual(said, []);
});
