// Run after `yarn build`: node --test tests/ham-base-order-death-to-the-dorgeshuun.test.cjs
//
// In the H.A.M. base both recorded players (rsprox 923654 and another recording) spoke to Johanhus and heard the deacon, in either order
// and with no guard spoken to, and Zanik then noticed the trapdoor. Johanhus is asked about the cave goblins in the first
// menu of a talk, before the deacon too; after another answer the menu comes back without it (as recorded).
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { PluginManager } = require("../dist/plugins/PluginManager");

const BITS = "quest.death_to_the_dorgeshuun.bits";
const TALKED_JOHANHUS = 1 << 6;
const MET_ZANIK = 1 << 13;
const HEARD_DEACON = 1 << 14;
const JOHANHUS = 2535;
const GOBLINS = "Are you planning to do anything about the cave goblins?";
const ORDINARY = ["What kind of organisation is this?", "Who are you and what do you do here?", "Ok, thanks."];
const ROBES = [4298, 4300, 4302, 4304, 4306, 4308, 4310];

before(async () => {
  h.key = "death_to_the_dorgeshuun";
  await h.setup([[3166, 9623]], { definitions: true });
});
after(h.teardown);

function infiltrator(t, bits) {
  const f = h.actor(t, { at: [3166, 9620, 0], stage: 4, done: ["the_lost_tribe"], attributes: { [BITS]: MET_ZANIK | bits } });
  for (const id of ROBES) f.player.getEquipment().setItem(h.core.ItemDefinition.forId(id).getEquipmentType().getSlot(), new h.core.Item(id, 1));
  PluginManager.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  return f;
}

function look(f, ticks) {
  for (let i = 0; i < ticks; i++) { h.tick(f); PluginManager.emitPlayerProcess({ player: f.player }); }
}

test("Zanik notices the trapdoor with no guard spoken to", async (t) => {
  const f = infiltrator(t, TALKED_JOHANHUS | HEARD_DEACON);
  const said = await h.converse(f, () => look(f, 4));
  assert.deepEqual(said.map((line) => line.replace(/^PLAYER/, "me")), [
    "Zanik: Look, there.", "me: Where?", "Zanik: Over there. There's a trapdoor hidden by dirt.",
    "me: You cave goblins must have better eyesight than humans. I would never have noticed it without you!",
  ]);
  assert.equal(h.stage(f), 5);
});

test("Johanhus is asked about the cave goblins in a talk's first menu only", async (t) => {
  const f = infiltrator(t, 0);
  const said = await h.converse(f, () => h.talk(f, h.spawn(f, JOHANHUS, [3167, 9620, 0])), [ORDINARY[1]]);
  const menus = said.filter((line) => line.startsWith("MENU")).map((line) => line.replace(/^MENU\[.*?\]: /, "").split("|"));
  assert.deepEqual(menus, [[...ORDINARY, GOBLINS], ORDINARY]);
});