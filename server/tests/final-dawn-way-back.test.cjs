// The Final Dawn: the temple's back room can be entered again after leaving it (rsprox 232/3128 ticks 457-471 for the
// door), and Servius and Attala wait with Galna in Teumo's house (the same recording, ticks 1351-1383).
// From server/: node --test tests/final-dawn-way-back.test.cjs
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const DOOR = 56528, DOOR_TILE = [1706, 9706];
const PAINTING = 56522, PAINTING_FRONT = [1719, 9706], PAINTING_BACK = [1720, 9706];
const CHEST = 56537, CHEST_TILE = [1723, 9709], ENFORCER = 14268, SCROLL = 30949;
const GALNA = 14342, ATTALA = 14337, SERVIUS = 14310;
const HOUSE = { [GALNA]: [1470, 9570, 1], [ATTALA]: [1466, 9571, 1], [SERVIUS]: [1468, 9568, 1] };

before(async () => {
  h.key = "the_final_dawn";
  await h.setup([[1706, 9706], [1466, 9570], [1440, 9550]], { definitions: true });
});
after(() => h.teardown());

const at = (f) => { const l = f.player.getLocation(); return [l.getX(), l.getY(), l.getZ()]; };
const own = (f, id) => [...h.core.World.getNpcs()].find((npc) => npc?.getId?.() === id && npc.getOwner?.() === f.player);
function login(t, stage, tile) {
  const f = h.actor(t, { stage, at: tile, done: ["the_heart_of_darkness"] });
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  h.ticks(f, 3);
  return f;
}
const openDoor = async (f) => { await h.clickObject(f, DOOR, DOOR_TILE); h.ticks(f, 6); };

for (const [stage, what] of [[6, "before the canvas"], [7, "before the chest"], [9, "with the scroll still to fetch"]]) {
  test(`stage ${stage}, ${what}: the door leads in from the corridor and out again`, async (t) => {
    const f = login(t, stage, [1703, 9706, 0]);
    await openDoor(f);
    assert.deepEqual(at(f), [1707, 9706, 0], "in");
    assert.equal(h.stage(f), stage, "the quest stands where it stood");
    await openDoor(f);
    assert.deepEqual(at(f), [1706, 9706, 0], "out");
  });
}

/** Clicks the painting as a client does: only if the shape it shows has an option to click. */
async function clickPainting(f, side) {
  const shown = h.core.ObjectDefinition.forPlayer(PAINTING, f.player);
  assert.equal(shown?.interactions?.[0], "Inspect", `the painting has an option at stage ${h.stage(f)}`);
  await h.clickObject(f, PAINTING, side);
  h.ticks(f, 6);
}
const hidden = (f) => at(f)[0] >= 1721 && at(f)[0] <= 1724;
async function toHiddenRoom(f) {
  await openDoor(f);
  await clickPainting(f, PAINTING_FRONT);
  assert.ok(hidden(f), `in the hidden room, not at ${at(f)}`);
}
async function searchChest(f) {
  await h.clickObject(f, CHEST, CHEST_TILE);
  h.ticks(f, 6);
}

test("a fight that was left is fought again: door, painting, chest, and the Enforcer is there", async (t) => {
  const f = login(t, 8, [1703, 9706, 0]);
  f.player.setAttribute("the-final-dawn:chest-lockpick-solved", true);
  await toHiddenRoom(f);
  await searchChest(f);
  await h.converse(f, () => {}, []);
  h.ticks(f, 6);
  assert.equal(h.stage(f), 8);
  assert.ok(own(f, ENFORCER)?.isRegistered(), "he is back");
});

test("while he stands the fight goes on: the door does not take it back", async (t) => {
  const f = login(t, 7, [1703, 9706, 0]);
  f.player.setAttribute("the-final-dawn:chest-lockpick-solved", true);
  await toHiddenRoom(f);
  await searchChest(f);
  await h.converse(f, () => {}, []);
  h.ticks(f, 6);
  f.player.moveTo(new h.core.Location(1705, 9706, 0));
  h.ticks(f, 1);
  await openDoor(f);
  assert.equal(h.stage(f), 8);
  assert.ok(own(f, ENFORCER)?.isRegistered());
});

test("a scroll left behind for want of room is fetched from the chest, and the painting leads out again", async (t) => {
  const f = login(t, 9, [1703, 9706, 0]);
  await toHiddenRoom(f);
  await searchChest(f);
  assert.equal(f.player.getInventory().getAmount(SCROLL), 1);
  await clickPainting(f, PAINTING_BACK);
  assert.deepEqual(at(f), [1718, 9706, 0], "out");
  await clickPainting(f, PAINTING_FRONT);
  assert.ok(!hidden(f), "nothing is left to go in for");
  await openDoor(f);
  assert.deepEqual(at(f), [1706, 9706, 0]);
});

test("before the password was given the door leads nowhere", async (t) => {
  const f = login(t, 4, [1703, 9706, 0]);
  await openDoor(f);
  assert.ok(at(f)[0] <= 1706, String(at(f)));
});

test("Servius and Attala are in the house at 29 and 30, and neither before nor after", (t) => {
  for (const stage of [28, 29, 30, 31]) {
    const f = login(t, stage, [1465, 9569, 1]);
    for (const id of [ATTALA, SERVIUS]) {
      const npc = own(f, id), here = stage === 29 || stage === 30;
      assert.equal(Boolean(npc), here, `${id} at ${stage}`);
      if (here) assert.deepEqual([npc.getLocation().getX(), npc.getLocation().getY(), npc.getLocation().getZ()], HOUSE[id]);
    }
  }
});

for (const [id, name] of [[SERVIUS, "Servius"], [ATTALA, "Attala"], [GALNA, "Galna"]]) {
  test(`talking to ${name} in the house at 29 plays the arrival and moves the quest on`, async (t) => {
    const f = login(t, 29, [1465, 9569, 1]);
    const npc = own(f, id);
    assert.ok(npc, `${name} is there`);
    await h.talk(f, npc);
    h.ticks(f, 6);
    assert.ok(h.shown(f), "somebody speaks");
    assert.equal(h.stage(f), 30);
  });
}

test("a player he killed gets back to a fight they can finish", async (t) => {
  const f = login(t, 7, [1703, 9706, 0]);
  f.player.setAttribute("the-final-dawn:chest-lockpick-solved", true);
  await toHiddenRoom(f);
  await searchChest(f);
  await h.converse(f, () => {}, []);
  h.ticks(f, 6);
  f.player.setHitpoints(0);
  f.player.appendDeath();
  for (let i = 0; i < 40 && (f.player.getHitpoints() <= 0 || f.player.isDyingFunction?.()); i++) h.tick(f);
  assert.ok(f.player.getHitpoints() > 0, "back on their feet");
  h.ticks(f, 5);
  f.player.moveTo(new h.core.Location(1703, 9706, 0));
  h.ticks(f, 2);
  await openDoor(f);
  assert.deepEqual(at(f), [1707, 9706, 0], "in the chamber");
  assert.equal(h.stage(f), 8);
  assert.ok(own(f, ENFORCER)?.isRegistered());
  assert.ok(own(f, ENFORCER).getLocation().getX() < 1719, "he waits in the chamber, this side of the painting");
});
