// Run after `yarn build`: node --test tests/imp-in-a-box-chambers.test.cjs
// The imp-in-a-box refuses to bank from the Chambers of Xeric (Wiki: Imp-in-a-box, Disallowed areas), the first room
// included, and keeps the item and its charge. On the mountain outside it banks. Real engine: every plugin loaded, real
// logins and clicks, a real raid.
const cox = require("./helpers/cox-party.cjs");
const assert = require("node:assert/strict");
const { before, test } = require("node:test");
const impInABox = require("./helpers/imp-in-a-box.cjs");

const LINE = "Sorry, guv'nor, I seem to 'ave caught meself; I can't do nuffink right now.";
const imp = impInABox(() => cox.core, cox.ticks);
before(() => cox.start());

async function refused(client, where, options) {
  const { kept, charged, lines } = await imp.use(client, options);
  assert.deepEqual({ kept, charged, told: lines.includes(LINE) }, { kept: true, charged: true, told: true }, where);
}

async function banks(client, where) {
  const { kept, lines } = await imp.use(client);
  assert.equal(kept, false, `${where}: ${lines.join(" | ")}`);
}

const outside = ({ player }) => cox.Shared.onMount(player);

for (const challenge of [false, true]) {
  test(`alone${challenge ? " in Challenge Mode" : ""}: refused from the first room to the reward chest, banked outside again`, async (t) => {
    const { raid, clients: [client] } = await cox.party(t, 1, { challenge, begin: false });
    await refused(client, "in the first room before the raid begins");
    const option = await imp.bankOption(client);
    assert.deepEqual([option.opened, option.lines.includes(LINE)], [false, true], "the box's Bank option");
    raid.start();
    await refused(client, "once it has begun");
    await refused(client, "a box with one charge", { box: cox.core.ItemIdentifiers.IMP_IN_A_BOX_1_ });
    await refused(client, "the box used on the item", { swapped: true });
    for (const room of raid.rooms.filter(({ key }) => key !== "OLM")) {
      const { gridX, gridY, plane } = room.record;
      cox.place(client, new cox.core.Location(raid.map.getBaseX() + gridX * 32 + 16, raid.map.getBaseY() + gridY * 32 + 16, plane));
      assert.equal(raid.roomAt(client.player.getLocation()) === room, true, room.key);
      await refused(client, room.key);
    }
    cox.place(client, raid.map.olmEntrance);
    await refused(client, "in the Great Olm's chamber");
    raid.complete();
    await refused(client, "with the raid completed");
    raid.leave(client.player);
    assert.equal(outside(client), false, "still on the way out");
    await refused(client, "on the way out", { now: true });
    cox.until(() => outside(client));
    await banks(client, "on the mountain");
  });
}

test("in a party: a raider who died, and one whose leader has gone, are refused while they are inside", async (t) => {
  const { raid, clients: [leader, raider] } = await cox.party(t, 2);
  raid.onDeath(raider.player);
  cox.ticks(1);
  await refused(raider, "after a death");
  await cox.logout(leader);
  assert.equal(raid.players.has(raider.player), true);
  await refused(raider, "with the leader logged out");
  raid.destroy("no-leader");
  assert.equal(outside(raider), false, "still on the way out");
  await refused(raider, "as the raid closes", { now: true });
  cox.until(() => outside(raider));
  await banks(raider, "on the mountain");
});

test("a raider back from a logout is refused from the login on", async (t) => {
  const { raid, clients: [, raider] } = await cox.party(t, 2);
  cox.place(raider, raid.map.olmEntrance);
  await cox.logout(raider);
  const back = cox.login(raider.name);
  assert.equal(raid.map.contains(back.player.getLocation()), false, "on the way in");
  await refused(back, "on the way in", { now: true });
  cox.until(() => raid.map.contains(back.player.getLocation()));
  await refused(back, "inside again");
});
