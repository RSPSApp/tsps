// Run after `yarn build`: node --test tests/mixology-mixing.test.cjs
// The levers, the mixers and the mixing vessel, as the client is sent them. rsprox.net recordings 4184, 4186, 4187,
// 4191 and 4197 (normal world 367, revision 238); the ticks are beside each test.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const M = require("./mixology-harness.cjs");
const { Shared, PM } = M;

const BEHIND_LEVERS = [1394, 9324];
const BESIDE_VESSEL = [1394, 9325];
const { MOX, AGA, LYE } = { MOX: 1, AGA: 2, LYE: 3 };
const SLOT = Shared.VARBIT.MIXER_SLOT;
const READY = Shared.VARBIT.VESSEL_READY;
const MAMMOTH = 30011;
const LOC_OR_VARBIT = /^(loc|varbit|sound|chat|anim)/;
const mixed = (...values) => ({ [SLOT[0]]: values[0], [SLOT[1]]: values[1], [SLOT[2]]: values[2] });
const ready = (index, ...values) => ({ ...mixed(...values), [READY]: index, [Shared.VARBIT.AVAILABLE.mox]: 60 });
const mixers = (f, clock) => M.at(f, clock, /mixer|vessel/);
/** The levers' animations of a tick, in the order they are sent: "lever02 idle01". */
const levers = (f, clock) => M.at(f, clock, /^loc .*_lever/).map((line) => line.replace(/^loc machinery_alchemy01_(lever\d+)_(\w+) .*/, "$1 $2"));
const IDLE = ["lever02 idle01", "lever01 idle01", "lever03 idle01"];
const TURN = { SOUTH: 0, WEST: 512, EAST: 1536 };

/** One tick; returns the turn in the player view that tick's sync packet is written from (undefined: none sent). */
function turned(f) {
  const session = f.p.getSession();
  session.setPlayer(f.p);
  f.p.getUpdateFlag().reset();
  M.tick(f);
  return session.createPlayerView(f.p).faceDirection;
}

before(M.start);
after(M.stop);

test("three mox pulls: every mixer is animated on each (4186 t138-141, 4197 t53-55)", async (t) => {
  const f = M.actor(t, BEHIND_LEVERS);
  for (let pull = 0; pull < 3; pull++) {
    await M.click(f, Shared.LOC.LEVER.mox);
    M.tick(f);
  }
  const blue = (x) => `loc machinery_alchemy01_mixer_clear_to_blue01 ${x},9323`;
  const clear = (x) => `loc machinery_alchemy01_mixer_clear_idle01 ${x},9323`;
  assert.deepEqual(mixers(f, 1), [blue(1393), clear(1394), clear(1395)]);
  assert.deepEqual(mixers(f, 2), [blue(1393), blue(1394), clear(1395)]);
  assert.deepEqual(mixers(f, 3), [blue(1393), blue(1394), blue(1395), "loc machinery_alchemy01_vessel01_filling01 1394,9326"]);
  assert.equal(M.varbit(f, READY), 1);
  M.tick(f);
  assert.deepEqual([1, 2, 3, 4].map((clock) => levers(f, clock)), [
    ["lever02 interact01"], [...IDLE, "lever02 interact01"], [...IDLE, "lever02 interact01"], IDLE,
  ]);
});

test("three different levers on three ticks: the idle loops of each pull come before the next one, and once", async (t) => {
  const f = M.actor(t, BEHIND_LEVERS);
  for (const lever of ["mox", "aga", "lye"]) {
    await M.click(f, Shared.LOC.LEVER[lever]);
    M.tick(f);
  }
  for (let i = 0; i < 3; i++) M.tick(f);
  assert.deepEqual([1, 2, 3, 4, 5, 6].map((clock) => levers(f, clock)), [
    ["lever02 interact01"], [...IDLE, "lever01 interact01"], [...IDLE, "lever03 interact01"], IDLE, [], [],
  ]);
});

test("two clicks on a lever in one tick: one set of idle loops, on the next tick", async (t) => {
  const f = M.actor(t, BEHIND_LEVERS);
  await M.click(f, Shared.LOC.LEVER.mox);
  await M.click(f, Shared.LOC.LEVER.mox);
  M.tick(f);
  M.tick(f);
  assert.ok(!levers(f, 1).includes(IDLE[0]));
  assert.deepEqual(levers(f, 2), IDLE);
});

test("the aga lever turns the player south, also right after the mox or lye lever (4187 t68-70, 4191 t128-130, 4184 t263)", async (t) => {
  const f = M.actor(t, BEHIND_LEVERS);
  const turns = [];
  for (const lever of ["mox", "aga", "aga", "lye", "aga"]) {
    await M.click(f, Shared.LOC.LEVER[lever]);
    turns.push(turned(f));
  }
  assert.deepEqual(turns, [TURN.EAST, TURN.SOUTH, TURN.SOUTH, TURN.WEST, TURN.SOUTH]);
});

test("before Lalo has explained the lab, a lever neither moves nor turns the player", async (t) => {
  const f = M.actor(t, BEHIND_LEVERS, { vars: { [Shared.VARBIT.MET_SUPERVISOR]: 0 } });
  await M.click(f, Shared.LOC.LEVER.aga);
  assert.equal(turned(f), undefined);
  assert.deepEqual(levers(f, 1), []);
});

const leaving = {
  "a teleport": (f) => f.p.moveTo(new (PM.getCoreApi().Location)(3222, 3218, 0)),
  "a logout": (f) => M.logout(f),
};
for (const [what, leave] of Object.entries(leaving)) {
  test(`${what} on the tick after a pull: no idle loops follow`, async (t) => {
    const f = M.actor(t, BEHIND_LEVERS);
    await M.click(f, Shared.LOC.LEVER.mox);
    M.tick(f);
    leave(f);
    for (let i = 0; i < 3; i++) M.tick(f);
    assert.deepEqual([2, 3, 4].flatMap((clock) => levers(f, clock)), []);
  });
}

for (const [what, act] of Object.entries({
  "walking off": (f) => M.walk(f, 1394, 9325),
  "death": (f) => f.p.setHitpoints(0),
})) {
  test(`${what} on the tick after a pull: the idle loops still come`, async (t) => {
    const f = M.actor(t, BEHIND_LEVERS);
    await M.click(f, Shared.LOC.LEVER.mox);
    M.tick(f);
    await act(f);
    M.tick(f);
    assert.deepEqual(levers(f, 2), IDLE);
  });
}

test("three aga pulls over lye, aga, mox: the vessel fills on each, also when its potion stays the same (4187 t68-70)", async (t) => {
  const f = M.actor(t, BEHIND_LEVERS, { vars: ready(10, LYE, AGA, MOX) });
  const seen = [];
  for (let pull = 1; pull <= 3; pull++) {
    await M.click(f, Shared.LOC.LEVER.aga);
    M.tick(f);
    seen.push([M.varbit(f, READY), ...mixers(f, pull).map((line) => line.replace(/loc machinery_alchemy01_| \d+,\d+/g, ""))]);
  }
  assert.deepEqual(seen, [
    [6, "mixer_red_to_green01", "mixer_green_to_red01", "mixer_blue_to_green01", "vessel01_filling01"],
    [6, "mixer_clear_to_green01", "mixer_red_to_green01", "mixer_green_to_red01", "vessel01_filling01"],
    [4, "mixer_clear_to_green01", "mixer_clear_to_green01", "mixer_red_to_green01", "vessel01_filling01"],
  ]);
});

test("taking the potion: the vessel's varbit clears the tick after it empties (4186 t144-146, 4187 t110-112, 4191 t132-134, 4197 t57-59)", async (t) => {
  const f = M.actor(t, BESIDE_VESSEL, { vars: ready(1, MOX, MOX, MOX) });
  await M.click(f, Shared.LOC.VESSEL);
  for (let i = 0; i < 4; i++) M.tick(f);
  assert.deepEqual(M.at(f, 1, LOC_OR_VARBIT), ["anim human_pickuptable_walkmerge"]);
  const taken = M.at(f, 2, LOC_OR_VARBIT);
  assert.deepEqual(taken.filter((line) => line.startsWith("loc")), [
    "loc machinery_alchemy01_vessel01_emptying01 1394,9326",
    "loc machinery_alchemy01_mixer_blue_to_clear01 1393,9323",
    "loc machinery_alchemy01_mixer_blue_to_clear01 1394,9323",
    "loc machinery_alchemy01_mixer_blue_to_clear01 1395,9323",
  ]);
  assert.deepEqual(taken.filter((line) => line.startsWith("varbit")).sort(), [
    ...[50, 40, 30].map((left) => `varbit ${Shared.VARBIT.AVAILABLE.mox}=${left}`), ...SLOT.map((id) => `varbit ${id}=0`),
  ].sort());
  assert.ok(taken.includes("sound 2582 0"));
  assert.ok(taken.some((line) => /You collect some .*Mammoth-might mix/.test(line)));
  assert.deepEqual(M.at(f, 3, LOC_OR_VARBIT), [`varbit ${READY}=0`]);
  assert.equal(M.count(f, MAMMOTH), 1);
});

test("clicking the vessel every tick gives one potion for one potion's paste", async (t) => {
  const f = M.actor(t, BESIDE_VESSEL, { vars: ready(1, MOX, MOX, MOX) });
  for (let i = 0; i < 5; i++) {
    await M.click(f, Shared.LOC.VESSEL);
    await M.click(f, Shared.LOC.VESSEL);
    M.tick(f);
  }
  assert.equal(M.count(f, MAMMOTH), 1);
  assert.equal(M.varbit(f, Shared.VARBIT.AVAILABLE.mox), 30);
});

const interruptions = {
  "a teleport": (f) => f.p.moveTo(new (PM.getCoreApi().Location)(3222, 3218, 0)),
  "a logout": (f) => M.logout(f),
  "death": (f) => f.p.setHitpoints(0),
};
for (const [what, interrupt] of Object.entries(interruptions)) {
  test(`${what} between the click and the potion: no potion, no paste spent`, async (t) => {
    const f = M.actor(t, BESIDE_VESSEL, { vars: ready(1, MOX, MOX, MOX) });
    await M.click(f, Shared.LOC.VESSEL);
    M.tick(f);
    interrupt(f);
    for (let i = 0; i < 3; i++) M.tick(f);
    assert.equal(M.count(f, MAMMOTH), 0);
    assert.equal(Shared.get(f.p, Shared.VARBIT.AVAILABLE.mox), 60);
    assert.equal(Shared.get(f.p, READY), 1, "the mix waits in the vessel");
  });

  test(`${what} right after the potion: the vessel does not stay full`, async (t) => {
    const f = M.actor(t, BESIDE_VESSEL, { vars: ready(1, MOX, MOX, MOX) });
    await M.click(f, Shared.LOC.VESSEL);
    M.tick(f);
    M.tick(f);
    assert.equal(M.count(f, MAMMOTH), 1);
    interrupt(f);
    for (let i = 0; i < 2; i++) M.tick(f);
    assert.equal(Shared.get(f.p, READY), 0);
  });
}

test("the missing-reagents box holds varbit busy until it closes (4184 t268-269, 4187 t80-88)", async (t) => {
  const f = M.actor(t, BESIDE_VESSEL, { vars: { ...ready(1, MOX, MOX, MOX), [Shared.VARBIT.AVAILABLE.mox]: 0 } });
  await M.click(f, Shared.LOC.VESSEL);
  M.tick(f);
  assert.ok(M.at(f, 1, /chat/).some((line) => line.includes("missing the following")), "the missing-reagents box is up");
  assert.equal(M.varbit(f, 12393), 1, "busy set while the box shows");
  PM.emitCustomEvent("interface:closed", { player: f.p, interfaceId: 219 });
  M.tick(f);
  assert.equal(M.varbit(f, 12393), 0, "closing the box clears busy");
  assert.equal(M.count(f, MAMMOTH), 0, "no potion taken");
});

test("a save made on the tick between shows an empty vessel at the next login", (t) => {
  const f = M.actor(t, BESIDE_VESSEL, { vars: { [READY]: 1 } });
  PM.emitPlayerLogin({ player: f.p, username: f.p.getUsername(), isNewAccount: false });
  assert.equal(Shared.get(f.p, READY), 0);
  assert.equal(M.varbit(f, READY), 0);
});

test("a lever pulled on the tick after taking starts the next mix", async (t) => {
  const f = M.actor(t, BESIDE_VESSEL, { vars: ready(1, MOX, MOX, MOX) });
  await M.click(f, Shared.LOC.VESSEL);
  M.tick(f);
  M.tick(f);
  await M.click(f, Shared.LOC.LEVER.aga);
  for (let i = 0; i < 4; i++) M.tick(f);
  assert.deepEqual(SLOT.map((id) => M.varbit(f, id)), [AGA, 0, 0]);
  assert.equal(M.varbit(f, READY), 0);
});
