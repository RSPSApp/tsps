// Run after `yarn build`: node --test tests/tfa-one-failure.test.cjs
// The Alliance records: a raid counts as one failure at most, also for somebody who gives up as the party is being wiped, or who
// logs out right after giving up.
// Every plugin loaded, real logins, clicks on the Passageway and its questions, and World ticks.
const cox = require("./helpers/cox-party.cjs");
const assert = require("node:assert/strict");
const { before, test } = require("node:test");
const { World } = require("../dist/game/World");
const { MapObjects } = require("../dist/game/entity/impl/object/MapObjects");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");

const unit = (name) => require(`../plugins/minigames/tfa/${name}.FracturedArchive`);
const LOBBY = [4127, 5530, 0];
const MESSAGE_BOX = (229 << 16) | 4;
const OPTIONS = (219 << 16) | 1;
let Shared, Parties, Raid, Records, next = 0;

before(async () => {
  await cox.start();
  cox.core.RegionManager.loadMapFiles(LOBBY[0], LOBBY[1], true);
  [Shared, Parties, Raid, Records] = ["Shared", "Parties", "RaidState", "Records"].map(unit);
});

/** `size` players inside the Archive together, the first of them leading. */
async function inside(t, size) {
  const clients = Array.from({ length: size }, () => cox.login(`giverup${next++}`));
  await new Promise(setImmediate); // a new account's character designer opens after the login
  for (const { player } of clients) {
    PM.emitCustomEvent("account:skip-onboarding", { player });
    player.moveTo(new cox.core.Location(...LOBBY));
  }
  cox.ticks(2);
  t.after(() => {
    for (const { name, player, socket } of clients) if (World.getPlayerByName(name)) { player.getForcedLogoutTimer().start(0); socket.close(); }
    cox.ticks(8);
  });
  const party = Parties.create(clients[0].player);
  for (const { player } of clients.slice(1)) {
    party.apply(player);
    party.accept(player);
  }
  const raid = Raid.begin(clients[0].player);
  for (const { player } of clients) raid.enter(player);
  cox.ticks(8);
  assert.deepEqual(raid.players.length, size);
  return { raid, clients };
}

const counted = ({ player }) => {
  const { failures = 0, wipes = 0 } = Records.recordsOf(player).overall ?? {};
  return { failures, wipes };
};

/** The Passageway out, beside where they came in. */
function wayOut(raid, { player }) {
  const at = player.getLocation();
  for (let x = -12; x <= 12; x++) {
    for (let y = -12; y <= 12; y++) {
      const object = MapObjects.getObjectsAt(at.transform(x, y), raid.area).find((found) => cox.core.ObjectDefinition.forId(found.getId())?.getName() === "Passageway");
      if (object) return object;
    }
  }
  return assert.fail("no way out");
}

/** Up to "Abandon the raid?". */
async function askToLeave(client, exit) {
  await cox.clickObject(client, exit, "Exit");
  cox.until(() => client.player.getPacketSender().getChatboxGroupId() === MESSAGE_BOX >>> 16);
  await client.connection.dispatch([{ type: "dialogue_continue", widgetId: MESSAGE_BOX, childIndex: -1 }]);
  cox.until(() => client.player.getPacketSender().getChatboxGroupId() === OPTIONS >>> 16);
}
const sayYes = (client) => client.connection.dispatch([{ type: "dialogue_continue", widgetId: OPTIONS, childIndex: 1 }]);

test("giving up counts one failure, and none for the others", async (t) => {
  const { raid, clients: [leader, other] } = await inside(t, 2);
  await askToLeave(other, wayOut(raid, other));
  await sayYes(other);
  cox.ticks(8);
  assert.deepEqual([leader, other].map(counted), [{ failures: 0, wipes: 0 }, { failures: 1, wipes: 0 }]);
  assert.deepEqual([raid.players.length, Raid.raidOf(other.player) ?? null], [1, null]);
});

test("who gives up and logs out before the move out is out of the raid as well, with one failure", async (t) => {
  for (const wait of [1, 2, 3]) { // the answer is taken on the first
    const { raid, clients: [leader, other] } = await inside(t, 2);
    await askToLeave(other, wayOut(raid, other));
    await sayYes(other);
    cox.ticks(wait);
    assert.equal(counted(other).failures, 1);
    await cox.logout(other);
    const back = cox.comeBack(other);
    assert.deepEqual([Raid.raidOf(back.player) === null, Parties.partyOf(back.player) === null, Shared.inLobby(back.player.getLocation())],
      [true, true, true], `${wait} ticks after giving up`);
    raid.room.start();
    cox.ticks(2);
    leader.player.setHitpoints(0);
    cox.until(() => raid.over);
    cox.ticks(6);
    assert.deepEqual([leader, back].map(counted), [{ failures: 1, wipes: 1 }, { failures: 1, wipes: 0 }]);
  }
});

test("giving up in the last moments of a raid that is wiped counts one failure, on whichever tick", async (t) => {
  const seen = [];
  for (let wait = 0; wait < 6; wait++) {
    const { raid, clients: [leader, late] } = await inside(t, 2);
    const exit = wayOut(raid, late);
    raid.room.start();
    raid.room.complete();
    cox.ticks(12);
    // One goes on to the next boss alone; the other stays at the Passageway.
    const door = raid.room.doors[1].east;
    cox.place(leader, door.getLocation().transform(1, 0));
    await cox.clickObject(leader, door, "Quick-enter");
    cox.until(() => raid.member(leader.player).roomKey === "BORK");
    cox.ticks(3);
    raid.room.start();
    cox.ticks(2);
    assert.deepEqual([leader, late].map(({ player }) => raid.member(player).roomKey), ["BORK", "GUARDIAN"]);
    await askToLeave(late, exit);
    leader.player.setHitpoints(0);
    cox.until(() => raid.member(leader.player).dead);
    cox.ticks(wait);
    if (!raid.over) await sayYes(late);
    cox.until(() => raid.over);
    cox.ticks(6);
    seen.push({ fallen: counted(leader), gaveUp: counted(late) });
  }
  for (const [wait, { fallen, gaveUp }] of seen.entries()) {
    assert.deepEqual(fallen, { failures: 1, wipes: 1 }, `the fallen, ${wait} ticks later`);
    assert.equal(gaveUp.failures, 1, `who gave up ${wait} ticks after the last death`);
  }
  assert.deepEqual([...new Set(seen.map(({ gaveUp }) => gaveUp.wipes))], [0, 1], "out before the wipe, and wiped with the others");
});
