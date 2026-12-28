"use strict";
// Real clicks from a boat's deck whose nearest deck tile has something built on it: the first click must do it.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { Sailing } = require("../dist/game/content/sailing/Sailing");
const { BoatManager } = require("../dist/game/content/sailing/BoatManager");
const LostCrate = require("../plugins/skills/sailing/LostCrate.Sailing");
const ClueTurtle = require("../plugins/skills/sailing/ClueTurtle.Sailing");
const facilities = require("../plugins/skills/sailing/BoatFacilities.Sailing");

const DOCK = "the_pandemonium";
const AT_SEA = { x: 3076, y: 2960 };
/** Tiles from the boat's middle to an encounter: a bow's length and a little water. */
const OFF = 5;
const REFUSED = "You can't take that clue scroll from this turtle.";
/** Angles and the way the bow points at each. */
const HEADINGS = [[0, 0, -1], [512, -1, 0], [1024, 0, 1], [1536, 1, 0]];

let World;
before(async () => {
  h.key = "pandemonium";
  await h.setup([[3060, 2980], [3076, 2960], [3060, 2950], [3222, 3218]], { definitions: true });
  World = h.core.World;
});
after(() => h.teardown());

function tick(f, count = 1) {
  for (let i = 0; i < count; i++) {
    f.connection.processTurnPackets();
    World.process();
    h.core.TaskManager.processWalkTo(f.player.getIndex());
  }
}

/** A captain aboard at sea, with `built` ({ hotspot: position in its list }) on the boat. */
function aboard(t, type, built = {}) {
  const f = h.actor(t, { at: [3060, 2980, 0] });
  Sailing.giveBoat(f.player, type, DOCK);
  const owned = Sailing.activeBoat(f.player);
  for (const [hotspot, at] of Object.entries(built)) {
    facilities.setFacility(owned, Number(hotspot), facilities.hotspotsOf(type)[hotspot].allowed.at(at));
  }
  Sailing.board(f.player, DOCK);
  tick(f, 2);
  const boat = Sailing.instanceAboard(f.player);
  t.after(() => {
    if (Sailing.instanceAboard(f.player)) Sailing.escape(f.player);
  });
  const stand = (x, y) => {
    f.player.setLocation(new h.core.Location(boat.deckBaseX + x, boat.deckBaseY + y, f.player.getLocation().getZ()));
    f.player.getMovementQueue().reset();
    tick(f);
  };
  const blocked = (x, y) => h.core.RegionManager.blocked(
    new h.core.Location(boat.deckBaseX + x, boat.deckBaseY + y, f.player.getLocation().getZ()), f.player.getPrivateArea());
  const turn = (angle) => {
    BoatManager.teleport(boat, { fineX: AT_SEA.x * 128 + 64, fineY: AT_SEA.y * 128 + 64, angle });
    tick(f);
  };
  return { ...f, boat, stand, blocked, turn };
}

const click = async (f, npc) => {
  await f.connection.dispatch([{ type: "npc_option", index: npc.getIndex(), clickType: 1 }]);
  tick(f, 12);
};

test("a raft's cargo hold fills its bow tile: a crate and a clue turtle off the bow are taken on the first click", async (t) => {
  const f = aboard(t, "raft");
  assert.ok(f.blocked(3, 2), "the hold stands on the bow tile");
  for (const [angle, dx, dy] of HEADINGS) {
    const at = [AT_SEA.x + dx * OFF, AT_SEA.y + dy * OFF];
    f.turn(angle);
    f.stand(3, 4);
    const crate = LostCrate.spawn(f.player, { x: at[0], y: at[1], z: 0 }, Math.random, LostCrate.TIERS[0]);
    tick(f, 2);
    await click(f, crate);
    assert.ok(!LostCrate.crates.has(crate), `the crate, boat at angle ${angle}`);
    assert.equal(f.player.getLocation().getY() - f.boat.deckBaseY, 3, "taken from the tile behind the hold");

    f.stand(3, 4);
    const turtle = h.core.NPC.create(ClueTurtle.CLUE_TURTLE, new h.core.Location(...at, 0));
    World.getNpcs().add(turtle);
    const state = { owner: undefined, expiresAt: Infinity, retrieving: false };
    ClueTurtle.turtles.set(turtle, state);
    const heard = f.messages.length;
    tick(f);
    await click(f, turtle);
    // Somebody else's turtle: its answer shows the player got there.
    assert.ok(f.messages.slice(heard).some(({ text }) => text === REFUSED), `the turtle answers, boat at angle ${angle}`);
    ClueTurtle.turtles.delete(turtle);
    World.getNpcs().remove(turtle);
  }
});

test("a skiff with its side by the sails built on: the sails are used on the first click from their own tile", async (t) => {
  const f = aboard(t, "skiff", { 0: -1 });
  assert.ok(f.blocked(3, 5), "the facility stands beside the sails");
  f.turn(0);
  f.stand(4, 5);
  const sails = f.player.getPrivateArea().getObjects().find((object) =>
    h.core.ObjectDefinition.forPlayer(object.getId(), f.player)?.getName() === "Sails");
  const at = sails.getLocation();
  await f.connection.dispatch([{ type: "object_option", id: sails.getId(), x: at.getX(), y: at.getY(), clickType: 1 }]);
  tick(f, 6);
  assert.deepEqual([f.player.getLocation().getX() - f.boat.deckBaseX, f.player.getLocation().getY() - f.boat.deckBaseY], [4, 4],
    "beside the sails, on the free tile");
});
