// Run after `yarn build`: node --test tests/gaps18-beer-barrel.test.cjs
// Using a beer glass on the Barbarian Village longhall beer barrel did
// nothing on main; live it draws the barrel message, an "Oi - That's ours!"
// overhead from a nearby barbarian, and the longhall barbarians turn
// aggressive (Wiki, Transcript:Barbarian). The aggression window length is
// ours (no recording settles it), so only its activation is asserted.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "one_small_favour";
before(() => h.setup([[2549, 3561, 0]], { definitions: true }));
after(() => h.teardown());

const BARREL = 11590; // fai_barbarian_barrel_tap
const BEER_GLASS = 1919;

const said = [];
async function useOnBarrel(t) {
  const f = h.actor(t, { at: [2549, 3563, 0] });
  const barbarian = h.spawn(f, 3069, [2550, 3563, 0]); // a longhall barbarian beside the player
  const realChat = barbarian.forceChat.bind(barbarian);
  barbarian.forceChat = (words) => { said.push(words); return realChat(words); };
  f.player.getInventory().add(new h.core.Item(BEER_GLASS, 1));
  const slot = f.player.getInventory().getSlotForItemId(BEER_GLASS);
  await h.dispatch(f, { type: "item_on_object", widgetId: 149 << 16, objectId: BARREL, itemId: BEER_GLASS, slot, x: 2549, y: 3561 });
  h.ticks(f, 12);
  return f;
}

test("a beer glass on the longhall barrel draws the message and the overhead", async (t) => {
  const f = await useOnBarrel(t);
  assert.ok(f.messages.some((m) => m.text.includes("probably don't like people messing with their barrels")), JSON.stringify(f.messages.map((m) => m.text)));
  assert.ok(said.some((line) => line.includes("Oi - That's ours!")), JSON.stringify(said));
  assert.equal(f.player.getInventory().getAmount(BEER_GLASS), 1);
});

test("the offence puts the longhall's barbarians on the player", async (t) => {
  const f = await useOnBarrel(t);
  const plugin = require("../plugins/areas/BarbarianBarrel.plugin.js");
  assert.equal(plugin._test.offenceActive(f.player), true);
  const npc = f.npcs.find((candidate) => candidate.getDefinition?.()?.getName?.() === "Barbarian");
  assert.ok(npc, "a barbarian stands in the longhall");
});
