// Run after `yarn build`: node --test tests/great-brain-robbery-logout.test.cjs
//
// A logout in the player's own copy of the monastery: the real plugins, map and player, left by the server's own logout.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { diver, throughDoor, confront } = require("./helpers/great-brain-robbery.cjs")(h);

const BOSS = 18, OUTSIDE = [3804, 2844, 0];

before(async () => {
  h.key = "great_brain_robbery";
  await h.setup([[3805, 2844]], { definitions: true });
});
after(h.teardown);

const at = (f) => { const l = f.player.getLocation(); return [l.getX(), l.getY(), l.getZ()]; };

/** The server's own logout (the area first, then every plugin, then the save), and the login after it: the tile it left. */
function relog(f) {
  f.player.onLogout();
  const left = at(f);
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  h.ticks(f, 3);
  return left;
}

for (const fighting of [false, true]) {
  test(`a logout in the monastery ${fighting ? "with the Barrelchest out" : "before the fight"} comes back before its door`, async (t) => {
    const f = diver(t, { at: OUTSIDE, stage: BOSS });
    const other = diver(t, { at: OUTSIDE, stage: BOSS });
    await throughDoor(f);
    await throughDoor(other);
    const theirs = other.player.getPrivateArea(), inside = at(other);
    if (fighting) await confront(f);
    assert.ok(f.player.getPrivateArea(), "in the copy");

    assert.deepEqual(relog(f), OUTSIDE, "the tile the save is made on");
    assert.deepEqual([at(f), !!f.player.getPrivateArea(), h.stage(f)], [OUTSIDE, false, BOSS]);
    assert.deepEqual([other.player.getPrivateArea(), at(other)], [theirs, inside], "another player's copy is left alone");
  });
}
