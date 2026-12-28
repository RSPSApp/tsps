// Run after `yarn build`: node --test tests/imp-in-a-box-theatre.test.cjs
// The imp-in-a-box refuses to bank from the Theatre of Blood (Wiki: Imp-in-a-box, Disallowed areas) in every room and
// mode, and keeps the item and its charge. In Ver Sinhaza outside it banks. Real engine: every plugin loaded, real
// logins and clicks, real raids.
const h = require("./helpers/theatre-raid.cjs")("imp-in-a-box-theatre");
const assert = require("node:assert/strict");
const { test } = require("node:test");
const impInABox = require("./helpers/imp-in-a-box.cjs");
const Entry = require("../plugins/minigames/tob/Entry.TheatreOfBlood");
const Spectate = require("../plugins/minigames/tob/Spectate.TheatreOfBlood");

const LINE = "The imp refuses to bank from the Theatre of Blood.";
const imp = impInABox(() => h.core, h.ticks);

async function refused(client, where, options) {
  const { kept, charged, lines } = await imp.use(client, options);
  assert.deepEqual({ kept, charged, told: lines.includes(LINE) }, { kept: true, charged: true, told: true }, `${where}: ${lines.join(" | ")}`);
}

async function banks(client, where) {
  const { kept, lines } = await imp.use(client);
  assert.equal(kept, false, `${where}: ${lines.join(" | ")}`);
}

const inside = ({ player }) => h.Shared.inTheatre(player.getLocation());

for (const mode of ["normal", "entry", "hard"]) {
  test(`${mode} mode: refused in every room to the reward chests, banked outside again`, async (t) => {
    const { raid, party } = await h.fight(t, 1, "MAIDEN", mode);
    const [client] = party;
    await refused(client, "in the Maiden's fight");
    const option = await imp.bankOption(client);
    assert.deepEqual([option.opened, option.lines.includes(LINE)], [false, true], "the box's Bank option");
    await refused(client, "a box with one charge", { box: h.core.ItemIdentifiers.IMP_IN_A_BOX_1_ });
    await refused(client, "the box used on the item", { swapped: true });
    for (const room of ["BLOAT", "NYLOCAS", "SOTETSEG", "XARPUS", "VERZIK", "REWARDS"]) {
      raid.buildRoom(room);
      raid.arrive(client.player, raid.room);
      h.ticks(1);
      await refused(client, room);
    }
    raid.leave(client.player, "");
    assert.equal(inside(client), true, "still on the way out");
    await refused(client, "on the way out", { now: true });
    h.ticks(6);
    assert.equal(inside(client), false);
    await banks(client, "in Ver Sinhaza");
  });
}

test("in a party: one who died, one back from a logout and one whose leader has left are refused; so is a spectator", async (t) => {
  const { raid, party: [leader, dead, away] } = await h.fight(t, 3, "MAIDEN");
  raid.onPlayerDied(dead.player);
  h.ticks(6);
  assert.equal(raid.member(dead.player).jailed, true);
  await refused(dead, "among the dead");
  const back = await h.reconnect(away);
  assert.equal(inside(back), true);
  await refused(back, "back from a logout");
  h.heal([leader, dead, back]);
  // Back outside, the leader watches the others.
  raid.buildRoom("BLOAT");
  raid.arrive(dead.player, raid.room);
  raid.arrive(back.player, raid.room);
  raid.leave(leader.player, "");
  h.ticks(6);
  assert.equal(inside(leader), false);
  await refused(dead, "with the leader gone");
  Spectate.watch(leader.player, raid);
  h.ticks(1);
  assert.equal(raid.spectators.has(leader.player) && inside(leader), true);
  await refused(leader, "watching");
});

test("The Blood Moon Rises' own copy of the Theatre is refused too", async (t) => {
  const { party: [client], raid } = await h.fight(t, 1, "MAIDEN");
  raid.leave(client.player, "");
  h.ticks(6);
  Entry._test.startBmr({ player: client.player });
  t.after(() => Entry._test.RAIDS.delete(client.player));
  h.ticks(1);
  assert.equal(Entry.hasRaid(client.player) && inside(client), true);
  await refused(client, "in the quest's fights");
});
