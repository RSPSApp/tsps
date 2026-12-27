// Run after `yarn build`: node --test tests/roving-elves-tomb.test.cjs
//
// Roving Elves sends the player back into Glarial's Tomb for the consecration seed. Wiki (Roving Elves): "use the pebble to
// enter it. Note that there will be many restrictions to entering the tomb." The tombstone is the Waterfall Quest's rule
// for everyone: Wiki Transcript:Waterfall Quest, "If the player has disallowed items: You place the pebble in the
// gravestone's small indent but nothing happens." Real plugins, Player and tombstone; no client ran.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const TOMBSTONE = [2558, 3444, 0];
const OUTSIDE = [2558, 3446, 0];
const IN_TOMB = [2555, 9844, 0]; // the Waterfall Quest's landing by the ladder
const STAGE_SPOKEN_ELUNED = 3;
const REFUSED = "You place the pebble in the gravestone's small indent but nothing happens.";
const ENTERED = "You place the pebble in the gravestone's small indent. The stone slab slides back revealing a ladder. You climb down it.";
h.key = "roving_elves";
before(() => h.setup([TOMBSTONE]));
after(() => h.teardown());

function elfFriend(t) {
  const f = h.actor(t, { stage: STAGE_SPOKEN_ELUNED, at: OUTSIDE, done: ["regicide", "waterfall_quest"] });
  f.player.getInventory().add(new h.core.Item(h.core.ItemIdentifiers.GLARIALS_PEBBLE, 1), false);
  return f;
}

function usePebble(f) {
  const { core } = h;
  const object = new core.GameObject(core.ObjectIdentifiers.GLARIALS_TOMBSTONE, new core.Location(...TOMBSTONE), 10, 0, null);
  const itemId = core.ItemIdentifiers.GLARIALS_PEBBLE;
  const itemSlot = f.player.getInventory().getSlotForItemId(itemId);
  const handled = h.PM.emitItemOnObject({ player: f.player, object, objectId: object.getId(),
    definition: core.ObjectDefinition.forPlayer(object.getId(), f.player), item: f.player.getInventory().get(itemSlot), itemId, itemSlot,
    interfaceType: 0, location: { x: TOMBSTONE[0], y: TOMBSTONE[1], z: TOMBSTONE[2] }, handled: false });
  assert.equal(handled, true, "the tombstone takes the pebble");
  h.ticks(f, 4); // the way down fades out and back in (the Waterfall Quest's travel beat)
  return h.shown(f)?.text;
}
const at = (f, [x, y, z]) => f.player.getLocation().equals(new h.core.Location(x, y, z));

test("entering the tomb with a weapon or armour is refused with the transcript's line, and nothing is taken", (t) => {
  const { core } = h;
  const I = core.ItemIdentifiers;
  for (const [what, setUp] of [
    ["a carried shortsword", (p) => p.getInventory().add(new core.Item(I.BRONZE_SHORTSWORD, 1), false)],
    ["a wielded shortsword", (p) => p.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(I.BRONZE_SHORTSWORD, 1))],
    ["a worn helm", (p) => p.getEquipment().setItem(core.Equipment.HEAD_SLOT, new core.Item(I.BRONZE_FULL_HELM, 1))],
    ["a carried platebody", (p) => p.getInventory().add(new core.Item(I.BRONZE_PLATEBODY, 1), false)],
  ]) {
    const f = elfFriend(t);
    setUp(f.player);
    assert.equal(usePebble(f), REFUSED, what);
    assert.ok(at(f, OUTSIDE), `${what}: still outside`);
    assert.equal(f.player.getInventory().getAmount(I.GLARIALS_PEBBLE), 1, `${what}: the pebble is kept`);
    assert.equal(h.stage(f), STAGE_SPOKEN_ELUNED, `${what}: the quest does not move`);
  }
});

test("with nothing restricted, the pebble lets a Roving Elves player into the tomb", (t) => {
  const f = elfFriend(t);
  f.player.getInventory().add(new h.core.Item(h.core.ItemIdentifiers.LOBSTER, 1), false);
  assert.equal(usePebble(f), ENTERED);
  assert.ok(at(f, IN_TOMB), `in the tomb: ${f.player.getLocation()}`);
  assert.equal(f.player.getInventory().getAmount(h.core.ItemIdentifiers.GLARIALS_PEBBLE), 1);
});
