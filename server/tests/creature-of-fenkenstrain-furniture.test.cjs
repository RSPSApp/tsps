// Run after `yarn build`: node --test tests/creature-of-fenkenstrain-furniture.test.cjs
//
// Shutting and opening the broom cupboard (rsprox.net 369 ticks 2711-2725, 2794-2795) and the mausoleum's chest (rsprox.net
// 370 ticks 3934-3939), and Search on a memorial without the star (370 ticks 1922, 4313): revision 231, normal worlds.
const { before, after, test } = require("node:test");
const { h, assert, STAGE, setup, enter, clickLoc, amount, boxesSent, said, seqId, locId } = require("./creature-of-fenkenstrain-harness.cjs");

const CUPBOARD = [3546, 3563], BY_CUPBOARD = [3547, 3564, 0], CHEST = [3500, 9967], BY_CHEST = [3501, 9967, 0];
/** [name, tile, stand, shut loc, open loc, Shut's click, Open's click, [Shut's animation, sound], [Open's animation, sound]]. */
const PIECES = [
  ["the broom cupboard", CUPBOARD, BY_CUPBOARD, "fenk_broomcupboard", "fenk_broomcupboard_open", 3, 1, ["human_closehighcupboard", 57], ["human_openhighcupboard", 58]],
  ["the mausoleum's chest", CHEST, BY_CHEST, "fenk_chest_closed", "fenk_chest_open", 2, 1, ["human_closechest", 51], ["human_openchest", 52]],
];

before(async () => {
  await setup();
  h.core.RegionManager.loadMapFiles(3500, 9967);
});
after(h.teardown);

const stands = (id, [x, y]) => h.core.MapObjects.get(locId(id), new h.core.Location(x, y, 0), null) != null;
function by(t, place, options) {
  const f = enter(t, { stage: STAGE.COMPLETE, ...options });
  f.player.moveTo(new h.core.Location(...place));
  h.ticks(f, 2);
  return f;
}

/** Clicks, and checks the animation and sound together, once, and the loc changed on the tick after. */
async function change(f, tile, from, to, clickType, [animation, sound], again = false) {
  const start = f.tick;
  const click = { type: "object_option", id: locId(from), x: tile[0], y: tile[1], clickType };
  await f.connection.dispatch(again ? [click, click] : [click]);
  const moved = () => f.animations.filter((entry) => entry.tick >= start && entry.id === seqId(animation));
  for (let i = 0; i < 5 && !moved().length; i++) h.tick(f);
  assert.equal(moved().length, 1, animation);
  const at = moved()[0].tick;
  assert.deepEqual(f.calls.filter(({ name, tick, args }) => name === "sendSoundEffect" && tick >= start && args[0] === sound).map(({ tick }) => tick), [at]);
  for (let i = 0; i < 3 && !stands(to, tile); i++) h.tick(f);
  assert.ok(stands(to, tile) && !stands(from, tile), `${to} in its place`);
  assert.equal(f.tick - at, 1, "a tick later");
}

for (const [name, tile, stand, shut, open, shutClick, openClick, shutting, opening] of PIECES) {
  test(`${name}: Shut and Open, each with its reach and sound, the doors a tick later`, async (t) => {
    const f = by(t, stand);
    if (!stands(open, tile)) await change(f, tile, shut, open, openClick, opening);
    await change(f, tile, open, shut, shutClick, shutting);
    await change(f, tile, shut, open, openClick, opening);
    await change(f, tile, open, shut, shutClick, shutting, true);
    await change(f, tile, shut, open, openClick, opening, true);
  });

  test(`${name}: a player who leaves on the same tick still leaves it shut`, async (t) => {
    const f = by(t, stand);
    await clickLoc(f, locId(open), tile, shutClick);
    f.player.moveTo(new h.core.Location(3488, 3480, 0));
    h.ticks(f, 3);
    assert.ok(stands(shut, tile) && !stands(open, tile));
    const g = by(t, stand);
    await change(g, tile, shut, open, openClick, opening);
  });
}

test("the chest is searched as before once it is open again", async (t) => {
  const f = by(t, BY_CHEST);
  await clickLoc(f, locId("fenk_chest_open"), CHEST);
  h.ticks(f, 2);
  assert.deepEqual([amount(f, "CAVERN_KEY"), boxesSent(f)], [1, [193]]);
});

test("Search on a memorial without the star ends in live's space", async (t) => {
  const f = by(t, [3574, 3525, 0]);
  await clickLoc(f, locId("fenk_coffin"), [3574, 3526], 2);
  h.ticks(f, 3);
  assert.ok(said(f).includes("You find nothing remarkable about the memorial stone. "), said(f).join("|"));
});
