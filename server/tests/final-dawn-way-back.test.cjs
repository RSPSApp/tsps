// The Final Dawn: the temple's back room can be entered again after leaving it (rsprox 232/3128 ticks 457-471 for the
// door), and Servius and Attala wait with Galna in Teumo's house (the same recording, ticks 1351-1383).
// From server/: node --test tests/final-dawn-way-back.test.cjs
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const DOOR = 56528, DOOR_TILE = [1706, 9706];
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

for (const [stage, what] of [[6, "before the canvas"], [7, "before the chest"], [8, "after a death to the Enforcer"], [9, "with the scroll still to fetch"]]) {
  test(`stage ${stage}, ${what}: the door leads in from the corridor and out again`, async (t) => {
    const f = login(t, stage, [1703, 9706, 0]);
    await openDoor(f);
    assert.deepEqual(at(f), [1707, 9706, 0], "in");
    assert.equal(h.stage(f), stage, "the quest stands where it stood");
    await openDoor(f);
    assert.deepEqual(at(f), [1706, 9706, 0], "out");
  });
}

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
