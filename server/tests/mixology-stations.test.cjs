// Run after `yarn build`: node --test tests/mixology-stations.test.cjs
// The stations' start line, their clicks and where the player faces. rsprox.net recordings 4186 (ticks 160-180), 4187 (ticks 115-127),
// 4191 (ticks 141-152) and 4197 (ticks 78-84), normal world 367, revision 238; for the clicks no normal world has, Leagues
// recording 1107 (world 626, revision 237).
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const M = require("./mixology-harness.cjs");
const { Shared, PM } = M;

const STATION = {
  agitator: { id: Shared.OBJECT.AGITATOR_MULTI, ...Shared.LOC.AGITATOR, stand: [1395, 9328], verb: "homogenising" },
  alembic: { id: Shared.OBJECT.ALEMBIC_MULTI, ...Shared.LOC.ALEMBIC, stand: [1392, 9325], verb: "crystallising" },
  retort: { id: Shared.OBJECT.RETORT_MULTI, ...Shared.LOC.RETORT, stand: [1396, 9326], verb: "concentrating" },
};
const MMM = 1;
const LEVEL = 75; // 20 ticks, as in 4186 and 4197
const GAME = 0;
const SPAM = 105;
const potion = () => new (PM.getCoreApi().Item)(Shared.potion(MMM).unfinished, 1);
const LOC_KINDS = /^loc /;
const machine = (key, suffix) => `loc machinery_alchemy01_${key}01_${suffix} ${STATION[key].x},${STATION[key].y}`;

before(M.start);
after(M.stop);

/** The player starts the station; returns the actor and the tick it started on. */
async function started(t, key, options = {}) {
  t.mock.method(Math, "random", () => 0); // the agitator's cue comes at progress 2, as in 4197
  const f = M.actor(t, STATION[key].stand, { items: [potion()], level: LEVEL, ...options });
  await M.click(f, STATION[key]);
  for (let i = 0; i < 6 && !f.seen.some((line) => line.includes("You start")); i++) M.tick(f);
  return { f, start: f.clock };
}

/** Clicks the station for the next tick. */
async function hit(f, key) {
  await M.click(f, STATION[key]);
  M.tick(f);
}

for (const key of Object.keys(STATION)) {
  test(`${key}: the start line is spam, the finishing line a game message`, async (t) => {
    const { f, start } = await started(t, key);
    assert.deepEqual(M.at(f, start, /^chat .*You start/), [`chat ${SPAM} You start ${STATION[key].verb} the <col=6800bf>Mammoth-might mix</col>...`]);
    assert.deepEqual(M.at(f, start, LOC_KINDS).filter((line) => line.includes(key)), [machine(key, "interact01")]);
    for (let i = 0; i < 20; i++) M.tick(f);
    assert.deepEqual(M.at(f, start + 20, /^chat/), [`chat ${GAME} You finish ${STATION[key].verb} the <col=6800bf>Mammoth-might mix</col>.`]);
    assert.deepEqual(M.at(f, start + 20, LOC_KINDS).filter((line) => line.includes(key)), [machine(key, "idle02")]);
  });
}

test("agitator: both hits play idle02 and then interact01, and it finishes six ticks after it started (4197 t78-84)", async (t) => {
  const { f, start } = await started(t, "agitator");
  M.tick(f);
  M.tick(f);
  await hit(f, "agitator");
  await hit(f, "agitator");
  M.tick(f);
  M.tick(f);
  const machines = (offset) => M.at(f, start + offset, LOC_KINDS).filter((line) => line.includes("agitator"));
  const both = [machine("agitator", "idle02"), machine("agitator", "interact01")];
  assert.deepEqual(machines(3), both);
  assert.deepEqual(machines(4), both);
  assert.deepEqual(machines(5), []);
  assert.deepEqual(machines(6), [machine("agitator", "idle02")]);
  const progress = (offset) => M.at(f, start + offset, new RegExp(`^varbit ${Shared.VARBIT.AGITATOR_PROGRESS}=`)).map((line) => Number(line.split("=")[1]));
  assert.deepEqual([1, 2, 3, 4, 5, 6].map(progress), [[1], [2], [8, 10], [16, 18], [19], [20, 0]]);
});

/** The station's animations and its progress varbit on a tick counted from the start. */
const machinesAt = (f, tick, key) => M.at(f, tick, LOC_KINDS).filter((line) => line.includes(key));
const progressAt = (f, tick, varbit) => M.at(f, tick, new RegExp(`^varbit ${varbit}=`)).map((line) => Number(line.split("=")[1]));
const restarted = (key) => [machine(key, "idle02"), machine(key, "interact01")];

test("agitator: a mistimed click plays idle02 and interact01 and loses 2 (Leagues 1107 t12443-12444)", async (t) => {
  const { f, start } = await started(t, "agitator");
  M.tick(f);
  await hit(f, "agitator");
  await hit(f, "agitator");
  for (const offset of [2, 3]) assert.deepEqual(machinesAt(f, start + offset, "agitator"), restarted("agitator"));
  assert.deepEqual([1, 2, 3].map((offset) => progressAt(f, start + offset, Shared.VARBIT.AGITATOR_PROGRESS)), [[1], [0], []]);
});

test("alembic: a hit plays idle02 and interact01, 4 to 10 to 12 (Leagues 1107 t9583)", async (t) => {
  const { f, start } = await started(t, "alembic");
  for (let i = 0; i < 4; i++) M.tick(f);
  await hit(f, "alembic");
  assert.deepEqual(machinesAt(f, start + 5, "alembic"), restarted("alembic"));
  assert.deepEqual(progressAt(f, start + 5, Shared.VARBIT.ALEMBIC_PROGRESS), [10, 12]);
});

test("alembic: a mistimed click plays idle02 and interact01 (Leagues 1107 t10316)", async (t) => {
  const { f, start } = await started(t, "alembic");
  M.tick(f);
  await hit(f, "alembic");
  assert.deepEqual(machinesAt(f, start + 2, "alembic"), restarted("alembic"));
  assert.deepEqual(progressAt(f, start + 2, Shared.VARBIT.ALEMBIC_PROGRESS), [0]);
});

/** The headbar in the view of the station's bar NPC on each tick, as [fill, end fill, duration]. */
function barsOf(t, f) {
  const api = Shared.api();
  const spawn = api.spawnNpc.bind(api);
  let npc = null;
  t.mock.method(api, "spawnNpc", (options) => {
    const spawned = spawn(options);
    if (options.id === Shared.NPC.TABLE_BAR) npc = spawned;
    return spawned;
  });
  return () => {
    const bar = f.p.getSession().createNpcView(npc).bars?.at(-1);
    npc.resetUpdating();
    return bar && [bar.fill, bar.endFill, bar.duration];
  };
}

test("retort: each click plays idle02 and interact01 and its bar stands still at the new fill (Leagues 1107 t10151-10158)", async (t) => {
  const f = M.actor(t, STATION.retort.stand, { items: [potion()], level: LEVEL });
  const bar = barsOf(t, f);
  await M.click(f, STATION.retort);
  M.tick(f);
  bar();
  const start = f.clock;
  M.tick(f);
  M.tick(f);
  assert.deepEqual(bar(), [5, 5, 540], "a tick without a click redraws it too");
  const bars = [];
  for (let progress = 4; progress < 20; progress += 2) {
    await hit(f, "retort");
    assert.deepEqual(machinesAt(f, f.clock, "retort"), restarted("retort"));
    assert.deepEqual(progressAt(f, f.clock, Shared.VARBIT.RETORT_PROGRESS), [progress]);
    bars.push(bar());
  }
  assert.deepEqual(bars, [[10, 10, 480], [15, 15, 420], [20, 20, 360], [25, 25, 300], [30, 30, 240], [35, 35, 180], [40, 40, 120], [45, 45, 60]]);
  assert.equal(f.clock, start + 10);
});

test("retort: the click that finishes the potion plays the pair once (Leagues 1107 t10159)", async (t) => {
  const { f } = await started(t, "retort");
  for (let i = 0; i < 10; i++) await hit(f, "retort");
  assert.ok(M.at(f, f.clock, /^chat/).some((line) => line.includes("You finish concentrating")));
  assert.deepEqual(machinesAt(f, f.clock, "retort"), restarted("retort"));
});

test("clicking a station twice in one tick counts once", async (t) => {
  const { f } = await started(t, "retort");
  await M.click(f, STATION.retort);
  await hit(f, "retort");
  assert.deepEqual(machinesAt(f, f.clock, "retort"), restarted("retort"));
  assert.deepEqual(progressAt(f, f.clock, Shared.VARBIT.RETORT_PROGRESS), [2]);
});

const TURN = { WEST: 512, NORTH: 1024, EAST: 1536 };
for (const [key, turn, where] of [
  ["agitator", TURN.NORTH, "4197 t78, t81, t82"],
  ["alembic", TURN.WEST, "4186 t160, 4187 t115, 4191 t141"],
  ["retort", TURN.EAST, "Leagues 1107 t10151"],
]) {
  test(`${key}: starting it and each click turn the player straight to it (${where})`, async (t) => {
    const f = M.actor(t, STATION[key].stand, { items: [potion()], level: LEVEL });
    const session = f.p.getSession();
    session.setPlayer(f.p);
    const turns = [];
    for (let i = 0; i < 3; i++) {
      f.p.getUpdateFlag().reset();
      if (i < 2) await M.click(f, STATION[key]);
      M.tick(f);
      turns.push(session.createPlayerView(f.p).faceDirection);
    }
    assert.deepEqual(turns, [turn, turn, undefined]);
  });
}

const interruptions = {
  "a teleport": (f) => f.p.moveTo(new (PM.getCoreApi().Location)(3222, 3218, 0)),
  "a logout": (f) => M.logout(f),
  "walking off": (f) => M.walk(f, 1395, 9326),
};
for (const [what, interrupt] of Object.entries(interruptions)) {
  test(`agitator: ${what} on the tick after a click sends no more of its animations`, async (t) => {
    const { f, start } = await started(t, "agitator");
    M.tick(f);
    M.tick(f);
    await hit(f, "agitator");
    await interrupt(f);
    for (let i = 0; i < 4; i++) M.tick(f);
    assert.deepEqual(f.seen.filter((line) => Number(line.split(" ")[0]) > start + 3 && /agitator01_(idle02|interact01) /.test(line) && line.includes(" loc ")), []);
  });
}
