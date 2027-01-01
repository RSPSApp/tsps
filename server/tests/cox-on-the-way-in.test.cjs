// Run after `yarn build`: node --test tests/cox-on-the-way-in.test.cjs
// Chambers of Xeric: the ticks between the click on Enter and the raid. A player who dies then stays where they fell, one
// who teleports goes where the teleport takes them (plugins/world/Landing.js), and clicking again changes nothing. Every
// plugin loaded, real logins and clicks, World ticks, and hits through the hit queue.
const cox = require("./helpers/cox-party.cjs");
const assert = require("node:assert/strict");
const { before, test } = require("node:test");
const { World } = require("../dist/game/World");
const { HitDamage } = require("../dist/game/content/combat/hit/HitDamage");
const { HitMask } = require("../dist/game/content/combat/hit/HitMask");
const Gravestones = require("../plugins/world/gravestones/Storage.Gravestones");

const WHIP = 4151;
const ECTOPHIAL = 4251;
const GENERAL = 6;
const OWNER = 7;
/** Whip, godsword, chestplate, tassets and fury: two more than a death keeps. */
const ITEMS = [WHIP, 11802, 11832, 11834, 6585];
/** Ticks from the killing blow until the player is up again, with some to spare. */
const DEATH = 12;

before(() => cox.start());

const names = (raid) => [...raid.players].map((player) => player.getUsername()).sort();
const inside = (raid, { player }) => raid.players.has(player) && raid.map.contains(player.getLocation());
const emptyEctophial = ({ player, connection }) =>
  connection.dispatch([{ type: "inventory_action", widgetId: 149 << 16, itemId: ECTOPHIAL, slot: player.getInventory().getSlotForItemId(ECTOPHIAL), option: "Empty" }]);
const strike = ({ player }) => player.getCombat().getHitQueue().addPendingDamage([new HitDamage(120, HitMask.RED)]);
const marked = ({ player }) => player.getAttribute(cox.RaidState.ATTR_RAID) != null || player.getAttribute(cox.Shared.ATTR.INSIDE) != null;

/** The entrance on the mountain, and a tile beside it. */
function entrance() {
  const { MapObjects } = require("../dist/game/entity/impl/object/MapObjects");
  const at = new cox.core.Location(1232, 3573, 0);
  const object = MapObjects.getObjectsAt(at, null).find((found) => found.getId() === cox.Shared.OBJECT.ENTRANCE);
  return { object, beside: cox.beside({ map: null }, object) };
}

/** The first answer of the question on screen. */
const firstOption = async (client) => {
  await client.connection.dispatch([{ type: "dialogue_continue", widgetId: (219 << 16) | 1, childIndex: 1 }]);
  cox.ticks(1);
};
const clickEnter = (client) => cox.clickObject(client, entrance().object, "Enter");

/** A leader and Generals beside the entrance, each with five items, and no raid yet. */
async function outside(t, size) {
  const { raid, party, clients } = await cox.party(t, size, { begin: false });
  cox.Shared.api().emitCustomEvent("friends-chat:system-channel", {
    key: party.channelKey, channel: { ownerName: party.channelKey, channelName: "Raid", kickRank: OWNER, rankOf: () => GENERAL },
  });
  raid.destroy("empty");
  cox.ticks(6);
  for (const client of clients) {
    client.player.setAttribute(cox.Shared.ATTR.WARNED, true);
    client.player.setAttribute("account:onboarded", true); // Death has met them: a grave, not his office
    for (const id of ITEMS) cox.give(client, id);
    cox.place(client, entrance().beside);
  }
  return { party, clients };
}

/** They died by the entrance: a grave there, and nothing of a raid on them. */
function assertFellOutside(client, message) {
  const { player } = client;
  assert.ok(player.getHitpoints() > 0, `${message}: up again`);
  assert.equal(cox.RaidState.raidOf(player) == null, true, `${message}: in no raid`);
  assert.equal(marked(client), false, `${message}: nothing left of the raid`);
  const { x, y, z } = Gravestones.grave(player).deathCoord;
  const at = entrance().beside;
  assert.deepEqual([x, y, z], [at.getX(), at.getY(), at.getZ()], `${message}: the grave stands where they fell`);
  assert.equal(ITEMS.filter((id) => cox.amount(client, id) > 0).length, 3, `${message}: three items kept`);
}

/** Ticks until the raid has let this player in, still in the fade: the next tick puts them there. */
const untilFade = (raid, client) => cox.until(() => raid.players.has(client.player));

test("dying while the raid is being built keeps a player outside, and they can walk in again", async (t) => {
  // The tick after the click handles it, the next one fades and the one after that they are in (rsprox 2528 t421-423).
  for (const wait of [1]) {
    const { party, clients: [leader] } = await outside(t, 1);
    await clickEnter(leader);
    let raid = null;
    for (let tick = 0; tick < DEATH; tick++) {
      if (tick === wait) strike(leader);
      cox.ticks(1);
      raid ??= party.raid;
    }
    assertFellOutside(leader, `struck ${wait} ticks after the click`);
    assert.equal(raid.destroyed, true, "nobody was in that raid: it is gone");
    assert.equal(cox.Parties.partyOf(leader.player) === party, true, "the party isn't");

    cox.place(leader, entrance().beside);
    await clickEnter(leader);
    cox.until(() => party.raid != null && inside(party.raid, leader));
  }
});

test("dying in the fade into a raid that stands keeps a player outside, and the others play on", async (t) => {
  const { party, clients: [leader, second, third] } = await outside(t, 3);
  await clickEnter(leader);
  cox.until(() => party.raid != null && inside(party.raid, leader));
  const { raid } = party;
  await clickEnter(second);
  untilFade(raid, second);
  second.player.setHitpoints(0);
  cox.ticks(DEATH);
  assertFellOutside(second, "in the fade");
  assert.deepEqual(names(raid), [leader.name]);
  assert.equal(raid.destroyed, false, "the raid goes on");

  cox.place(second, entrance().beside);
  await clickEnter(second);
  await clickEnter(third);
  cox.until(() => inside(raid, second) && inside(raid, third));
});

test("a leader who dies on the way in keeps the party and their place, and leads the raid once in", async (t) => {
  const { party, clients: [leader, general, member] } = await outside(t, 3);
  t.mock.property(cox.Shared, "MAX_RAIDERS", 2);
  await clickEnter(general);
  cox.until(() => party.raid != null && inside(party.raid, general));
  const { raid } = party;
  await clickEnter(leader);
  untilFade(raid, leader);
  leader.player.setHitpoints(0);
  cox.ticks(DEATH);
  assertFellOutside(leader, "the leader");
  assert.equal(party.isLeader(leader.player), true, "still the leader");
  assert.deepEqual([raid.destroyed, names(raid)], [false, [general.name]], "the General waits inside");

  await clickEnter(member);
  cox.ticks(3);
  assert.deepEqual([names(raid), member.lines.includes("The raid is full!")], [[general.name], true], "the last place is the leader's");

  cox.place(leader, entrance().beside);
  await clickEnter(leader);
  cox.until(() => inside(raid, leader));
  raid.start();
  assert.deepEqual(names(raid), [leader.name, general.name].sort());
});

test("whoever the raid is being built for gets in though someone else dies on the way", async (t) => {
  const { party, clients: [leader, general] } = await outside(t, 2);
  await clickEnter(general);
  cox.ticks(1);
  const { raid } = party;
  await clickEnter(leader);
  untilFade(raid, leader);
  leader.player.setHitpoints(0);
  cox.until(() => inside(raid, general));
  cox.ticks(DEATH);
  assertFellOutside(leader, "the leader");
  assert.deepEqual([raid.destroyed, names(raid), party.isLeader(leader.player)], [false, [general.name], true]);
});

test("a teleport cast on the way in takes the player away, and the raid leaves them there", async (t) => {
  const { widgetId } = cox.core.CacheDefinitions.getSpellByName("Varrock Teleport");
  for (const wait of [0, 1]) {
    const { party, clients: [leader] } = await outside(t, 1);
    const { player, connection } = leader;
    for (const [rune, amount] of [[556, 3], [554, 1], [563, 1]]) cox.give(leader, rune, amount);
    await clickEnter(leader);
    cox.ticks(wait);
    await connection.dispatch([{ type: "widget_action", widgetId, groupId: widgetId >>> 16, childId: widgetId & 0xffff, buttonNum: 1, slot: -1, itemId: -1 }]);
    cox.ticks(DEATH);
    const [x, y] = cox.at(leader);
    assert.ok(Math.abs(x - 3213) < 8 && Math.abs(y - 3424) < 8, `cast ${wait} ticks after the click: in Varrock, not at ${x}, ${y}`);
    assert.equal(cox.RaidState.raidOf(player) == null && !marked(leader), true, "in no raid");
    assert.equal(cox.Parties.partyOf(player) === party, true, "the party is still theirs");
  }
});

test("an Ectophial emptied on the way in takes the player away, never into the raid", async (t) => {
  for (const wait of [1]) {
    const { party, clients: [leader, general] } = await outside(t, 2);
    cox.give(leader, ECTOPHIAL);
    await clickEnter(leader);
    cox.ticks(1);
    const { raid } = party;
    await clickEnter(general);
    cox.ticks(wait - 1);
    await emptyEctophial(leader);
    let everIn = false;
    for (let tick = 0; tick < DEATH; tick++) {
      cox.ticks(1);
      everIn ||= raid.map.contains(leader.player.getLocation());
    }
    const [x, y] = cox.at(leader);
    assert.ok(Math.abs(x - 3660) < 5 && Math.abs(y - 3522) < 5, `emptied ${wait} ticks after the click: by the Ectofuntus, not at ${x}, ${y}`);
    assert.deepEqual([everIn, marked(leader), raid.destroyed, names(raid), party.isLeader(leader.player)], [false, false, false, [general.name], true]);
  }
});

test("a raid closes when the only one it is being built for logs out or leaves the channel", async (t) => {
  for (const goes of [
    (general) => cox.logout(general),
    ({ player }) => {
      const key = "#cox-elsewhere";
      cox.Shared.api().emitCustomEvent("friends-chat:system-channel", { key, channel: { ownerName: key, channelName: "Raid" } });
      cox.Shared.api().emitCustomEvent("friends-chat:join", { player, owner: key });
    },
  ]) {
    const { party, clients: [leader, general] } = await outside(t, 2);
    await clickEnter(general);
    cox.ticks(1);
    const { raid } = party;
    assert.ok(raid && !raid.destroyed, "being built");
    await goes(general);
    cox.ticks(DEATH);
    assert.deepEqual([raid.destroyed, !party.raid, party.isLeader(leader.player)], [true, true, true], "closed, and the party still stands");
    await clickEnter(leader);
    cox.until(() => party.raid && inside(party.raid, leader));
  }
});

test("Begin waits for whoever is in the fade, and counts only those who got in", async (t) => {
  t.after(() => { World.nextPlayerOrderShuffleCycle = 0; });
  for (const [what, hinder, size] of [
    ["gets in", () => {}, 2],
    ["dies", ({ player }) => player.setHitpoints(0), 1],
    ["is teleported away", ({ player }) => player.moveTo(new cox.core.Location(3213, 3424, 0)), 1],
  ]) {
    const { party, clients: [leader, general] } = await outside(t, 2);
    await clickEnter(leader);
    cox.until(() => party.raid && inside(party.raid, leader));
    const { raid } = party;
    await cox.press(leader, cox.Shared.INTERFACE.PARTY_TAB, 14);
    // Both on one tick, whoever enters first: they are in the fade as the leader's answer is read.
    World.playerProcessOrder = [...new Set([general.player, leader.player, ...World.playerProcessOrder])];
    World.nextPlayerOrderShuffleCycle = Infinity;
    leader.lines.length = 0;
    await clickEnter(general);
    await firstOption(leader);
    assert.deepEqual([raid.stage, raid.players.size], [cox.RaidState.STAGE.WAITING, 2], `${what}: not begun`);
    assert.ok(leader.lines.includes(`You can't begin the raid yet: ${general.name} is still on their way in.`), what);
    await hinder(general);
    cox.ticks(3);
    await cox.press(leader, cox.Shared.INTERFACE.PARTY_TAB, 14);
    await firstOption(leader);
    assert.deepEqual([raid.stage, raid.original.size, raid.scale, raid.players.size], [cox.RaidState.STAGE.STARTED, size, size, size], what);
  }
});

test("clicking Enter again on the way in changes nothing", async (t) => {
  for (const again of [0, 1, 2, 3, 4]) {
    const { party, clients: [leader] } = await outside(t, 1);
    await clickEnter(leader);
    let arrived = null;
    for (let tick = 0; tick < DEATH; tick++) {
      if (tick === again) await clickEnter(leader);
      cox.ticks(1);
      if (arrived === null && party.raid != null && inside(party.raid, leader)) arrived = tick;
    }
    assert.deepEqual([arrived, inside(party.raid, leader)], [2, true], `again after ${again} ticks: in with the first click, and there to stay`);
  }
});

test("a leader who dies between a reload's two raids isn't carried into the new one", async (t) => {
  const { party, clients: [leader] } = await outside(t, 1);
  await clickEnter(leader);
  cox.until(() => party.raid != null && inside(party.raid, leader));
  party.raid.reload(leader.player);
  strike(leader);
  cox.ticks(DEATH);
  assert.ok(leader.player.getHitpoints() > 0, "up again");
  assert.equal(cox.RaidState.raidOf(leader.player) == null, true, "in no raid");
  assert.equal(marked(leader), false);
  assert.equal(cox.Shared.onMount(leader.player), true);
  assert.equal(ITEMS.filter((id) => cox.amount(leader, id) > 0).length, ITEMS.length, "still the raid's safe death");
});

test("whoever leaves the channel in the fade in dies outside, and on the raid's map it is the raid's death", async (t) => {
  for (const [wait, landed] of [[1, false], [2, true]]) {
    const { party, clients: [leader, raider] } = await outside(t, 2);
    await clickEnter(leader);
    cox.until(() => party.raid != null && inside(party.raid, leader));
    const { raid } = party;
    await clickEnter(raider);
    cox.ticks(wait);
    assert.equal(raid.players.has(raider.player), true, "has a place in the raid");
    await raider.connection.dispatch([{ type: "friends_chat_action", action: { action: "leave" } }]);
    strike(raider);
    cox.ticks(1);
    assert.equal(raid.players.has(raider.player), false, "let go on the tick of the blow");
    assert.equal(raid.map.contains(raider.player.getLocation()), landed);
    cox.ticks(DEATH);
    assert.ok(raider.player.getHitpoints() > 0, "up again");
    assert.equal(marked(raider), false);
    assert.equal(ITEMS.filter((id) => cox.amount(raider, id) > 0).length, landed ? ITEMS.length : 3, `left after ${wait}`);
    assert.equal(cox.Shared.onMount(raider.player), landed, "the respawn");
  }
});

test("a raider login puts back is let in as before", async (t) => {
  const { raid, clients: [, second] } = await cox.party(t, 2);
  second.player.setAttribute("account:onboarded", true);
  cox.ticks(1);
  await cox.logout(second);
  const back = cox.login(second.name);
  back.player.setHitpoints(0);
  cox.ticks(DEATH);
  assert.equal(inside(raid, back), true, "up again in the raid");
});
