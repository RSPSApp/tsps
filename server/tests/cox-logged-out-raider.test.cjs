// Run after `yarn build`: node --test tests/cox-logged-out-raider.test.cjs
// Chambers of Xeric: a raider who is logged out for a while is still one of the party (Wiki: a logout takes you out only
// once the raid party has all left).
// - Logged out as the Great Olm falls, they have their own roll and count, waiting for their return while the raid lasts.
// - In the Olm's chamber a logout drops no raid supplies (Wiki, 6 January 2017); elsewhere it does, as before.
const cox = require("./helpers/cox-party.cjs");
const assert = require("node:assert/strict");
const { before, test } = require("node:test");

const [OVERLOAD, KINDLING, WHIP, DARK_JOURNAL, OLMLET] = [20996, 20799, 4151, 20899, 20851];
const PRICE_CHECKER = 464;
const KILLS = "cox:kills";
const CHALLENGE_KILLS = "cox:challenge-kills";
let Rewards;

before(async () => {
  await cox.start();
  Rewards = require("../plugins/minigames/cox/Rewards.ChambersOfXeric");
});

/** Everyone in the Olm's chamber with their own points. */
function toOlm(raid, clients, points = 20000) {
  const { landing, olmCentre } = { landing: raid.map.landing.bind(raid.map), olmCentre: raid.map.olmCentre };
  for (const client of clients) {
    raid.addPoints(client.player, points);
    cox.place(client, landing(olmCentre));
  }
}

const count = ({ player }, attribute = KILLS) => Number(player.getAttribute(attribute)) || 0;
const lootOf = (raid, { name }) => raid.rewards?.get(name) ?? [];
const openChest = (client) => Rewards.openChest({ player: client.player });
const light = ({ player }) => player.getPacketSender().getVarbit(cox.Shared.VARBIT.REWARD_LIGHT);
const congratulated = ({ lines }) => lines.filter((line) => line.includes("count is:")).length;

for (const challenge of [false, true]) {
  test(`${challenge ? "Challenge" : "Normal"} Mode: a raider logged out as the Olm falls has their count and chest on their return`, async (t) => {
    const { raid, clients: [leader, away, third] } = await cox.party(t, 3, { challenge });
    toOlm(raid, [leader, away, third]);
    await cox.logout(away);
    raid.complete();
    cox.ticks(2);
    const attribute = challenge ? CHALLENGE_KILLS : KILLS;
    assert.deepEqual([count(leader, attribute), count(third, attribute)], [1, 1]);
    // Two commons or a unique; the client draws the dark journal itself, in slot 5.
    assert.ok(lootOf(raid, away).length >= 1, "their own roll");
    assert.ok(!lootOf(raid, away).some(({ id }) => id === DARK_JOURNAL));
    assert.equal(raid.points.get(away.name), challenge ? 25000 : 20000, "the target time's points are everyone's");

    const back = cox.comeBack(away);
    assert.equal(raid.players.has(back.player), true, "back in the raid");
    assert.equal(count(back, attribute), 1);
    assert.equal(count(back, challenge ? KILLS : CHALLENGE_KILLS), 0);
    assert.equal(congratulated(back), 1);
    assert.ok(light(back) > 0, "the chest's light");
    openChest(back);
    assert.equal(back.player.getInterfaceId(), cox.Shared.INTERFACE.REWARDS, "the chest has something");
    Rewards.clickReward({ player: back.player, slot: 5, opId: 1 });
    Rewards.clickReward({ player: back.player, slot: 5, opId: 1 });
    assert.equal(back.player.getInventory().getAmount(DARK_JOURNAL), 1, "the journal, once");

    // Once: another relog counts nothing, and what they left goes to their private storage, as for anyone.
    const left = lootOf(raid, back).filter(({ id }) => id !== OLMLET).length;
    await cox.logout(back);
    const again = cox.comeBack(back);
    assert.equal(count(again, attribute), 1);
    assert.equal(congratulated(again), 0);
    assert.equal(lootOf(raid, again).length, 0);
    assert.equal((again.player.getAttribute("cox:private-storage") ?? []).length, left);
  });
}

test("a unique drawn by a raider who is logged out for now is theirs; one who left for good has none", async (t) => {
  for (const leaves of [false, true]) {
    const { raid, clients: [leader, away] } = await cox.party(t, 2);
    toOlm(raid, [leader, away], 0);
    raid.addPoints(away.player, 570000);
    if (leaves) {
      raid.leave(away.player);
      cox.ticks(4);
    } else await cox.logout(away);
    const random = t.mock.method(Math, "random", () => 0.3);
    raid.complete();
    random.mock.restore();
    const uniques = new Set(Rewards.UNIQUES.map(({ id }) => id));
    assert.equal(lootOf(raid, away).filter(({ id }) => uniques.has(id)).length, leaves ? 0 : 1);
    assert.equal(count(away), 0);
    raid.destroy("empty");
    cox.ticks(6);
  }
});

test("a raider who comes back once the party has all left has nothing of the raid", async (t) => {
  const { raid, clients: [leader, away] } = await cox.party(t, 2);
  toOlm(raid, [leader, away]);
  await cox.logout(away);
  raid.complete();
  raid.leave(leader.player);
  cox.ticks(6);
  assert.equal(raid.destroyed, true);
  const back = cox.comeBack(away);
  assert.equal(count(back), 0);
  assert.deepEqual(cox.at(back).slice(0, 2), [cox.Shared.OUTSIDE.x, cox.Shared.OUTSIDE.y]);
});

test("a raider logged out before the Olm falls and back before it counts once", async (t) => {
  const { raid, clients: [leader, away] } = await cox.party(t, 2);
  toOlm(raid, [leader, away]);
  await cox.logout(away);
  const back = cox.comeBack(away);
  raid.complete();
  cox.ticks(2);
  assert.equal(count(back), 1);
  assert.equal(congratulated(back), 1);
});

test("a logout in the Olm's chamber keeps the raider's supplies with them", async (t) => {
  const { raid, clients: [leader, away] } = await cox.party(t, 2);
  toOlm(raid, [leader, away]);
  for (const id of [OVERLOAD, KINDLING, WHIP]) cox.give(away, id);
  await cox.logout(away);
  for (const id of [OVERLOAD, KINDLING, WHIP]) assert.equal(cox.onFloor(id), 0, `${id} is not on the floor`);
  const back = cox.comeBack(away);
  assert.equal(raid.players.has(back.player), true);
  for (const id of [OVERLOAD, KINDLING, WHIP]) assert.equal(cox.amount(back, id), 1, `${id} is still theirs`);
  assert.equal(raid.pointsOf(back.player), 20000);
});

test("the supplies kept through a logout never get out of a raid that is over", async (t) => {
  const { raid, clients: [leader, away] } = await cox.party(t, 2);
  toOlm(raid, [leader, away]);
  for (const id of [OVERLOAD, KINDLING, WHIP]) cox.give(away, id);
  await cox.logout(away);
  raid.leave(leader.player);
  cox.ticks(6);
  const back = cox.comeBack(away);
  assert.deepEqual([OVERLOAD, KINDLING, WHIP].map((id) => cox.amount(back, id)), [0, 0, 1]);
});

test("a logout in another room still leaves the raid's supplies there", async (t) => {
  const { raid, clients: [, away] } = await cox.party(t, 2);
  for (const id of [OVERLOAD, WHIP]) cox.give(away, id);
  await cox.logout(away);
  assert.equal(cox.onFloor(OVERLOAD), 1);
  const back = cox.comeBack(away);
  assert.equal(raid.players.has(back.player), true);
  assert.deepEqual([OVERLOAD, WHIP].map((id) => cox.amount(back, id)), [0, 1]);
});

test("in the Olm's chamber, what is in Guide prices beside a full inventory is all still theirs after the logout", async (t) => {
  const { raid, clients: [leader, away] } = await cox.party(t, 2);
  toOlm(raid, [leader, away]);
  cox.give(away, OVERLOAD, 2);
  cox.give(away, WHIP);
  await cox.press(away, 387, 3); // Guide prices
  await cox.press(away, PRICE_CHECKER, 10); // Add all
  const checker = away.player.__priceCheckerContainer;
  assert.deepEqual([OVERLOAD, WHIP].map((id) => checker.getAmount(id)), [2, 1], "in the window");
  cox.give(away, WHIP, 28);
  const whips = cox.amount(away, WHIP) + checker.getAmount(WHIP);
  await cox.logout(away);
  for (const id of [OVERLOAD, WHIP]) assert.equal(cox.onFloor(id), 0, `${id} is not on the floor`);
  const back = cox.comeBack(away);
  assert.equal(cox.amount(back, OVERLOAD) + cox.onFloor(OVERLOAD), 2);
  assert.equal(cox.amount(back, WHIP) + cox.onFloor(WHIP), whips);
});

test("a raider who is back for a moment and gone again has lost nothing", async (t) => {
  const { raid, clients: [leader, away] } = await cox.party(t, 2);
  toOlm(raid, [leader, away]);
  await cox.logout(away);
  raid.complete();
  const rolled = lootOf(raid, away).filter(({ id }) => id !== OLMLET).length;
  await cox.logout(cox.login(away.name));
  assert.equal([...raid.players].some((player) => player.getUsername() === away.name), false);
  const back = cox.comeBack(away);
  assert.equal(count(back), 1);
  assert.equal(lootOf(raid, back).length + (back.player.getAttribute("cox:private-storage") ?? []).length, rolled);
});

// The login itself is outside the raid: the fade that puts them back in takes a tick.

/** Where this player's overloads lie: on the raid's floor, or anywhere else. */
function overloadsOf(raid, { name }) {
  const lying = [...cox.core.World.getItems()].filter((item) => item.getOwner() === name && item.getItem().getId() === OVERLOAD && !item.isPendingRemoval());
  const inside = lying.filter((item) => item.getPrivateArea() === raid.map && raid.map.contains(item.getPosition())).length;
  return { inside, elsewhere: lying.length - inside };
}
async function backWithSupplies(t, meanwhile = () => {}) {
  const { raid, clients: [leader, away] } = await cox.party(t, 2);
  toOlm(raid, [leader, away]);
  cox.give(away, OVERLOAD, 2);
  cox.give(away, WHIP);
  await cox.logout(away);
  await meanwhile();
  const back = cox.login(away.name);
  assert.equal(raid.map.contains(back.player.getLocation()), false, "not on the raid's map yet");
  return { raid, leader, back };
}

test("a raider who comes back with supplies and is put out of the raid at once has left them in the raid", async (t) => {
  const { raid, leader, back } = await backWithSupplies(t);
  raid.leave(back.player); // kicked from the channel
  cox.ticks(6);
  assert.equal(cox.RaidState.raidOf(back.player), null);
  assert.deepEqual([OVERLOAD, WHIP].map((id) => cox.amount(back, id)), [0, 1]);
  assert.deepEqual(overloadsOf(raid, back), { inside: 2, elsewhere: 0 });
  raid.leave(leader.player);
  cox.ticks(12);
  assert.deepEqual(overloadsOf(raid, back), { inside: 0, elsewhere: 0 }, "gone with the raid");
});

test("a raider who comes back with supplies as the raid ends has none of them outside", async (t) => {
  const { raid, back } = await backWithSupplies(t);
  raid.destroy("empty");
  assert.deepEqual(overloadsOf(raid, back), { inside: 2, elsewhere: 0 });
  cox.ticks(12);
  assert.deepEqual([OVERLOAD, WHIP].map((id) => cox.amount(back, id)), [0, 1]);
  assert.deepEqual(overloadsOf(raid, back), { inside: 0, elsewhere: 0 });
});

test("a raider who comes back with supplies and goes to another party's raid at once has left them in the first", async (t) => {
  let other;
  const { raid, back } = await backWithSupplies(t, async () => { other = await cox.party(t, 1, { begin: false }); });
  cox.Shared.api().emitCustomEvent("friends-chat:join", { player: back.player, owner: `#cox-${other.clients[0].name}` });
  other.raid.enter(back.player);
  cox.ticks(6);
  assert.equal(cox.RaidState.raidOf(back.player), other.raid);
  assert.deepEqual([OVERLOAD, WHIP].map((id) => cox.amount(back, id)), [0, 1]);
  assert.equal(overloadsOf(raid, back).elsewhere, 0);
});

test("a raider who comes back with supplies and is gone again at once still has them", async (t) => {
  const { raid, back } = await backWithSupplies(t);
  await cox.logout(back);
  assert.deepEqual(overloadsOf(raid, back), { inside: 0, elsewhere: 0 });
  const again = cox.comeBack(back);
  assert.deepEqual([raid.players.has(again.player), cox.amount(again, OVERLOAD)], [true, 2]);
});

test("supplies kept beside a full inventory wait on the raid's floor, not where the raider logs in", async (t) => {
  const { raid, clients: [leader, away] } = await cox.party(t, 2);
  toOlm(raid, [leader, away]);
  cox.give(away, OVERLOAD, 2);
  await cox.press(away, 387, 3); // Guide prices
  await cox.press(away, PRICE_CHECKER, 10); // Add all
  cox.give(away, WHIP, 28);
  await cox.logout(away);
  assert.deepEqual(overloadsOf(raid, away), { inside: 0, elsewhere: 0 });
  const back = cox.comeBack(away);
  assert.equal(raid.players.has(back.player), true);
  assert.deepEqual(overloadsOf(raid, back), { inside: 2, elsewhere: 0 });
});
