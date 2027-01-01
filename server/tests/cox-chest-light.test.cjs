// Run after `yarn build`: node --test tests/cox-chest-light.test.cjs
// The light over the Chambers of Xeric's reward chest (Wiki, Ancient chest): turquoise for a metamorphic dust, green for a
// twisted ancestral colour kit, purple for a unique, one after the other for several. The varbit's 1 and 2 are recorded, 3 and 4
// are the cache's turquoise and green beams.
const cox = require("./helpers/cox-party.cjs");
const assert = require("node:assert/strict");
const { before, test } = require("node:test");

const [WHITE, PURPLE, TURQUOISE, GREEN] = [1, 2, 3, 4];
const [KIT, DUST] = [24670, 22386];
/** The rolls of generate(): one in 75 for the kit, one in 400 for the dust. */
const ROLL = { [KIT]: 75, [DUST]: 400 };
let Rewards;

before(async () => {
  await cox.start();
  Rewards = require("../plugins/minigames/cox/Rewards.ChambersOfXeric");
});

const light = ({ player }) => player.getPacketSender().getVarbit(cox.Shared.VARBIT.REWARD_LIGHT);

/** A Challenge Mode raid done in time, in which every raider's rolls for `finds` succeed. */
async function done(t, size, { unique = false, finds = [] } = {}) {
  const { raid, clients } = await cox.party(t, size, { challenge: true });
  for (const client of clients) {
    raid.addPoints(client.player, 20000);
    cox.place(client, raid.map.landing(raid.map.olmCentre));
  }
  if (unique) raid.addPoints(clients[0].player, 550000);
  const { random } = cox.Shared;
  const rolls = t.mock.method(cox.Shared, "random", (min, max) => (Object.values(ROLL).includes(max)
    ? (finds.some((id) => ROLL[id] === max) ? 1 : max) : random(min, max)));
  const dice = t.mock.method(Math, "random", () => (unique ? 0.3 : 0.99));
  raid.complete();
  dice.mock.restore();
  rolls.mock.restore();
  const ids = (raid.rewards.get(clients[0].name) ?? []).map(({ id }) => id);
  const uniques = new Set(Rewards.UNIQUES.map(({ id }) => id));
  assert.deepEqual([ids.some((id) => uniques.has(id)), finds.every((id) => ids.includes(id))], [unique, true]);
  return { raid, clients };
}

/** The colours of the next 12 ticks, each with the number of ticks it stays; the ends may be cut short. */
function colours(client) {
  const seen = [];
  for (let tick = 0; tick < 12; tick++) {
    cox.ticks(1);
    const now = light(client);
    if (seen.at(-1)?.[0] === now) seen.at(-1)[1]++;
    else seen.push([now, 1]);
  }
  return seen;
}

for (const [name, loot, colour] of [
  ["common loot", {}, WHITE],
  ["a unique", { unique: true }, PURPLE],
  ["a metamorphic dust", { finds: [DUST] }, TURQUOISE],
  ["a colour kit", { finds: [KIT] }, GREEN],
]) {
  test(`${name}: one light, and it stays`, async (t) => {
    const { clients: [raider] } = await done(t, 1, loot);
    assert.equal(light(raider), colour);
    assert.deepEqual(colours(raider), [[colour, 12]]);
  });
}

test("a unique, a dust and a kit: purple, turquoise and green in turn, two ticks each", async (t) => {
  const { clients: [raider, other] } = await done(t, 2, { unique: true, finds: [DUST, KIT] });
  const [turns, others] = [[], []];
  for (let tick = 0; tick < 12; tick++) {
    cox.ticks(1);
    turns.push(light(raider));
    others.push(light(other));
  }
  const runs = turns.join("").replace(/(.)\1*/g, "$& ").trim().split(" ").slice(1, -1);
  assert.ok("22 33 44 22 33 44 22".includes(runs.join(" ")) && runs.length >= 4, turns.join(""));
  assert.deepEqual(new Set(others), new Set([TURQUOISE, GREEN]), "each raider sees their own");

});

test("the light goes out with the last of the loot, and stays out", async (t) => {
  const { raid, clients: [raider] } = await done(t, 1, { finds: [DUST, KIT] });
  assert.ok(colours(raider).length > 1);
  Rewards.openChest({ player: raider.player });
  for (let i = 0; i < 12 && raid.rewards.get(raider.name)?.length; i++) Rewards.clickReward({ player: raider.player, slot: 0, opId: 1 });
  assert.equal(raid.rewards.get(raider.name)?.length ?? 0, 0);
  assert.deepEqual(colours(raider), [[0, 12]]);
});
