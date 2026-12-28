// Run after `yarn build`: node --test tests/tourist-trap-overlaps.test.cjs
//
// The Tourist Trap: a guard's call-out and a scene that holds the player never overlap. Ours, as no recording shows the
// two meet. Real packets, every plugin loaded.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { h, setup, enter, where, saidAt, until, play, roll, letGo, clickLoc } = require("./tourist-trap-harness.cjs");
before(setup);
after(h.teardown);

const GUARD = 4667, DRIVER_AGREED = { "the-tourist-trap:driver-agreed": true };
const WAGON = [3286, 3022, 0], OUTSIDE = [3258, 3029, 0], EAST_OF_CAVE = [3286, 9415, 0];
const CALL = "Guard: Hey - you with the weapon!", CLOTHES_CALL = "Guard: Hey, they're interesting clothes!", SEARCHED = "The guards search you!";
const JAILED = new Set(["3285,3034,0", "3290,9435,0"]);
const rideOn = async (f) => {
  await clickLoc(f, 2682, [3287, 3023], 2);
  await play(f, ["Yes, I'll get on."], ({ who }) => who === "menu");
};

/** [scene, player, the guard beside them, his call, begin, where it ends, stage it ends with]. */
const SCENES = [
  ["the ride out", { at: WAGON, stage: 25, attributes: DRIVER_AGREED, robes: true, armed: true }, [3286, 3021, 0], CALL, rideOn, OUTSIDE, 26],
  ["the cave", { at: [3279, 9414, 0], stage: 17 }, [3279, 9416, 0], CLOTHES_CALL, (f) => clickLoc(f, 2698, [3281, 9414]), EAST_OF_CAVE, 17],
  ["the winch", { at: [3280, 3018, 0], stage: 22, robes: true, armed: true }, [3280, 3019, 0], CALL, (f) => clickLoc(f, 18888, [3279, 3017], 2), [3280, 3018, 0], 23],
];
for (const [name, { armed, ...options }, guardAt, call, begin, ends, stage] of SCENES) {
  for (const ticks of [0, 1, 2, 3, 4, 5, 6, 7, 8]) {
    test(`${name} begun ${ticks} ticks into a guard's call-out ends it: played to its end, and nobody jailed in it`, async (t) => {
      roll(t, 0.9);
      const f = enter(t, { login: true, ...options });
      const { Equipment, Item, ItemIdentifiers } = h.core;
      if (armed) f.player.getEquipment().setItem(Equipment.WEAPON_SLOT, new Item(ItemIdentifiers.BRONZE_DAGGER, 1));
      h.spawn(f, GUARD, guardAt).getMovementCoordinator().setRadius(0);
      until(f, () => saidAt(f, call) >= 0, 20);
      h.ticks(f, ticks);
      await begin(f);
      for (let i = 0; i < 40 && saidAt(f, SEARCHED) < 0 && where(f).join() !== ends.join(); i++) {
        if (h.shown(f)) await h.continueLine(f); else h.tick(f);
      }
      // Begun too late, the arrest came first: the player is in the cell, and nothing of the scene happened.
      h.ticks(f, 16);
      if (saidAt(f, SEARCHED) >= 0) assert.deepEqual([h.stage(f), h.shown(f), JAILED.has(where(f).join())], [options.stage, null, true], "in the cell, with nothing of the scene");
      else {
        assert.deepEqual(where(f), ends);
        if (name === "the winch") await play(f);
        assert.equal(h.stage(f), stage);
      }
      letGo(f, name);
    });
  }
}
