// Run after `yarn build`: node --test tests/cox-grubs-and-seeds.test.cjs
// Chambers of Xeric, with real clicks on the trough and the herb patch:
// - Wiki (Gaining points): 115 points a cavern grub, up to the higher of 4,500 and total Thieving / 6 x 150.
// - A seed being planted disturbs nothing else of the raid.
const cox = require("./helpers/cox-party.cjs");
const assert = require("node:assert/strict");
const { before, test } = require("node:test");

const [GRUBS, DIBBER, GOLPAR_SEED] = [20885, 5343, 20906];
const [TROUGH, EMPTY_PATCH] = [29746, 29765];

before(() => cox.start());

test("cavern grubs in the trough give 115 points each, up to the party's cap", async (t) => {
  for (const size of [1, 3]) {
    const { raid, clients } = await cox.party(t, size, { challenge: true });
    const room = cox.room(raid, "CREATURE_KEEPER");
    const cap = Math.max(4500, Math.floor((99 * size) / 6) * 150);
    const [trough] = room.templateObjects([TROUGH, 29874]);
    const [feeder] = clients;
    cox.place(feeder, cox.beside(raid, trough));
    cox.give(feeder, GRUBS, 7);
    await cox.clickObject(feeder, trough, "Deposit");
    cox.until(() => cox.amount(feeder, GRUBS) === 0);
    assert.equal(raid.pointsOf(feeder.player), 7 * 115);
    assert.equal(raid.totalPoints, 7 * 115);
    for (let i = 0; i < 6; i++) {
      cox.give(feeder, GRUBS, 28);
      room.deposit(feeder.player, trough);
    }
    assert.equal(raid.pointsOf(feeder.player), cap, `${size}: no more than the cap`);
    raid.destroy("empty");
    cox.ticks(6);
  }
});

/** A gardener beside an empty herb patch, with a seed and a dibber. */
async function garden(t) {
  const { raid, clients } = await cox.party(t, 2, { challenge: true });
  const patches = raid.rooms.flatMap((room) => (/^RESOURCES/.test(room.key) ? room.templateObjects(EMPTY_PATCH) : []));
  assert.ok(patches.length > 0, "a herb patch");
  const [, gardener] = clients;
  cox.place(gardener, cox.beside(raid, patches[0]));
  cox.give(gardener, GOLPAR_SEED, 2);
  cox.give(gardener, DIBBER);
  return { raid, clients, gardener, patch: patches[0] };
}

const planted = (raid) => [...(raid.patches?.values() ?? [])];

test("planting a seed leaves the raid's tick whole", async (t) => {
  const errors = t.mock.method(console, "error", () => {});
  const { raid, gardener, patch } = await garden(t);
  let ticks = 0;
  cox.RaidState.onTick((ticked) => { if (ticked === raid) ticks++; });
  const from = raid.ticks;
  await cox.useOnObject(gardener, GOLPAR_SEED, patch);
  cox.until(() => planted(raid).some((entry) => entry.herb));
  cox.ticks(3);
  assert.equal(cox.amount(gardener, GOLPAR_SEED), 1);
  assert.equal(ticks, raid.ticks - from, "every tick reached its last hook");
  assert.deepEqual(errors.mock.calls.map((call) => call.arguments.map(String).join(" ")).filter((line) => /ChambersOfXeric/.test(line)), []);
  cox.ticks(60);
  assert.equal(planted(raid)[0].stage, 4, "grown");
});
