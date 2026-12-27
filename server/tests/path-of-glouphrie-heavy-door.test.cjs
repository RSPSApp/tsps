"use strict";

/**
 * The Path of Glouphrie: the heavy door beyond the terrorbirds has no option during the fight, as the recordings show
 * (pog_hatch_open_door_noop at 1521,4319,1: rsprox 1694 t4075, 970523 t6003).
 */
const { after, before, test } = require("node:test");
const assert = require("node:assert/strict");
const h = require("./quest-capture-harness.cjs");

const DOOR = 49909, PEEK = 49600, FIGHT_DOOR = 49601, DOOR_AT = [1521, 4319, 1], INSIDE = [1507, 4319, 1];
const BIRDS = [12499, 12500, 12501];

h.key = "the_path_of_glouphrie";
before(() => h.setup([[1507, 4319]], { definitions: true }));
after(() => h.teardown());

const tile = () => new h.core.Location(...DOOR_AT);
const own = (f) => h.core.MapObjects.ownerObjectsOf(f.player).filter((loc) => loc.getLocation().equals(tile())).map((loc) => loc.getId());
/** The door this player's client was sent last at the tile, as the form their stage shows. */
const watch = (t, f) => {
  const sender = f.player.getPacketSender(), send = sender.sendObject;
  t.mock.method(sender, "sendObject", function (object) {
    if (object.getLocation().equals(tile())) f.door = h.core.ObjectDefinition.forPlayer(object.getId(), f.player);
    return send.apply(this, arguments);
  });
};
const options = (definition) => (definition.getInteractions() ?? []).filter(Boolean);
const birds = (f) => [...h.core.World.getNpcs()].filter((npc) => npc?.getOwner?.() === f.player && BIRDS.includes(npc.getId()));

function enter(t) {
  const f = h.actor(t, { stage: 42, at: [1502, 4319, 1] });
  watch(t, f);
  h.tick(f);
  f.player.moveTo(new h.core.Location(...INSIDE));
  h.ticks(f, 2);
  return f;
}

test("no option on the heavy door while the terrorbirds live, and Peek once the last one falls", (t) => {
  const f = enter(t);
  assert.equal(h.quest().getStage(f.player), 44);
  assert.deepEqual(own(f), [FIGHT_DOOR]);
  assert.equal(f.door?.id, FIGHT_DOOR, "sent to the player");
  assert.deepEqual(options(f.door), []);

  const three = birds(f);
  assert.equal(three.length, 3);
  for (const [index, bird] of three.entries()) {
    assert.deepEqual(own(f), [FIGHT_DOOR], `${index} dead`);
    h.PM.emitNpcDeath({ npc: bird, killer: f.player });
  }
  assert.equal(h.quest().getStage(f.player), 46);
  assert.deepEqual(own(f), []);
  assert.equal(f.door.id, PEEK, "the map's own door again");
  assert.deepEqual(options(f.door), ["Peek"]);
});

test("the fight's door is the player's alone, and goes with their logout", (t) => {
  const f = enter(t);
  const other = h.actor(t, { stage: 46, at: [1520, 4319, 1] });
  h.tick(other);
  assert.deepEqual(own(other), []);
  assert.equal(h.core.MapObjects.getPrivateArea(other.player, DOOR, tile())?.getId(), DOOR);
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  assert.deepEqual(own(f), []);
  assert.equal(h.core.MapObjects.getType(tile(), 0, null)?.getId(), DOOR, "the map's door still stands");
});

test("a login during the fight finds the door without an option", (t) => {
  const f = h.actor(t, { stage: 44, at: INSIDE });
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  assert.deepEqual(own(f), [FIGHT_DOOR]);
});
