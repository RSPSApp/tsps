// Run after `yarn build`: node --test tests/tfa-party-goes-in.test.cjs
// The Fractured Archive: the party is settled as its leader goes in (ours). Every plugin loaded, real
// logins, clicks on the Grouping Board and the Archive Door through the connection, and World ticks.
const assert = require("node:assert/strict");
const { test, before } = require("node:test");
const world = require("./helpers/cox-party.cjs");
const { World } = require("../dist/game/World");
const { MapObjects } = require("../dist/game/entity/impl/object/MapObjects");
const { PluginManager } = require("../dist/plugins/PluginManager");

const unit = (name) => require(`../plugins/minigames/tfa/${name}.FracturedArchive`);
const LOBBY = [4127, 5530, 0];
let Shared, Parties, Board, Raid, door, board, next = 0;

before(async () => {
  await world.start();
  world.core.RegionManager.loadMapFiles(LOBBY[0], LOBBY[1], true);
  [Shared, Parties, Board, Raid] = ["Shared", "Parties", "Grouping", "RaidState"].map(unit);
  door = inLobby("RAID_DOOR");
  board = inLobby("GROUPING_BOARD");
});

function inLobby(name) {
  const { minX, maxX, minY, maxY, z } = Shared.LOBBY;
  for (let x = minX; x <= maxX; x++) {
    for (let y = minY; y <= maxY; y++) {
      const object = MapObjects.getObjectsAt(new world.core.Location(x, y, z), null).find((found) => found.getId() === Shared.id("loc", name));
      if (object) return object;
    }
  }
  return assert.fail(`the lobby has a ${name}`);
}

/** `size` players in the lobby who have said "Yes, and don't ask again." at the door. */
async function lobby(t, size) {
  const clients = Array.from({ length: size }, () => world.login(`archivist${next++}`));
  await new Promise(setImmediate); // a new account's character designer opens after the login
  for (const { player } of clients) {
    PluginManager.emitCustomEvent("account:skip-onboarding", { player });
    player.setAttribute("fractured-archive:skip-entry-warning", true);
    player.moveTo(new world.core.Location(...LOBBY));
  }
  world.ticks(2);
  t.after(() => {
    for (const player of World.getPlayers()) if (player) { player.getForcedLogoutTimer().start(0); player.requestLogout(); }
    world.ticks(8);
  });
  return clients;
}

async function click(client, object, option) {
  world.place(client, world.beside({ map: null }, object));
  await world.clickObject(client, object, option);
  world.ticks(2);
}
async function press(client, component, slot) {
  await client.connection.dispatch([{ type: "dialogue_continue", widgetId: Shared.id("component", component), childIndex: slot }]);
  world.ticks(1);
}

async function makeParty(leader) {
  await click(leader, board, "Inspect");
  await press(leader, "LIST_CONTENTS", Board.LIST_BUTTON.MY_PARTY);
  return Parties.partyOf(leader.player);
}
/** Opens the party from the board's list and presses its main button, Apply. */
async function applyTo(party, client) {
  await click(client, board, "Inspect");
  await press(client, "LIST_ROWS", Parties.listed().indexOf(party));
  await press(client, "DETAILS_BUTTONS", Board.DETAILS_BUTTON.PRIMARY);
}
const accept = (party, leader, client) =>
  press(leader, "DETAILS_BUTTONS", Board.DETAILS_BUTTON.ACCEPT_FIRST + party.applicants.indexOf(client.player));
const names = (players) => players.map((player) => player.getUsername());
async function goIn(client) {
  await click(client, door, "Enter");
  world.ticks(8);
}

/** A leader, a member and somebody whose application waits, as the leader goes in. */
async function partyWithApplicant(t) {
  const [leader, member, applicant] = await lobby(t, 3);
  const party = await makeParty(leader);
  await applyTo(party, member);
  await accept(party, leader, member);
  await applyTo(party, applicant);
  assert.deepEqual([names(party.members), names(party.applicants)], [[leader.name, member.name], [applicant.name]]);
  await goIn(leader);
  assert.deepEqual(names(party.raid.players), [leader.name], "the leader is in, first");
  return { leader, member, applicant, party };
}

test("applications end as the leader goes in, and the applicant is free for another party", async (t) => {
  const { leader, member, applicant, party } = await partyWithApplicant(t);
  assert.deepEqual(names(party.applicants), [], "nothing is left waiting");
  assert.equal(party.rightsOf(applicant.player), Parties.RIGHTS.CANNOT_APPLY);

  // Their screen still shows the party: its main button applies to nothing.
  await press(applicant, "DETAILS_BUTTONS", Board.DETAILS_BUTTON.PRIMARY);
  assert.deepEqual([names(party.applicants), names(party.members)], [[], [leader.name, member.name]]);

  const own = await makeParty(applicant);
  assert.ok(own.isLeader(applicant.player), "they can make a party of their own");
  await goIn(applicant);
  assert.deepEqual(names(own.raid.players), [applicant.name], "and go in with it");
});

/** Answers the chatbox menu with its option `number`, from 1. */
async function choose(client, number) {
  await client.connection.dispatch([{ type: "dialogue_continue", widgetId: (219 << 16) | 1, childIndex: number }]);
  world.ticks(1);
}

for (const [what, happens, refused] of [
  ["nothing has changed", async () => {}, false],
  ["it has gone in", (other) => goIn(other), true],
  ["it has disbanded", (other) => press(other, "DETAILS_BUTTONS", Board.DETAILS_BUTTON.PRIMARY), true],
]) {
  test(`"Quit that one and apply to this one.", and ${what} meanwhile: ${refused ? "they keep the party they have" : "they apply to it"}`, async (t) => {
    const [leader, player, other] = await lobby(t, 3);
    const party = await makeParty(leader);
    await applyTo(party, player);
    await accept(party, leader, player);
    const wanted = await makeParty(other);
    await applyTo(wanted, player);
    await happens(other);
    player.lines.length = 0;
    await choose(player, 2);
    assert.equal(Parties.partyOf(player.player)?.id, refused ? party.id : undefined);
    assert.deepEqual(names(wanted.applicants), refused ? [] : [player.name]);
    assert.deepEqual(player.lines, refused ? ["You can't apply to this party right now."] : []);
  });
}

test("the question answered after a move out of the lobby applies to nothing", async (t) => {
  const [leader, player, other] = await lobby(t, 3);
  const party = await makeParty(leader);
  await applyTo(party, player);
  await accept(party, leader, player);
  const wanted = await makeParty(other);
  await applyTo(wanted, player);
  player.player.moveTo(new world.core.Location(3222, 3218, 0));
  world.ticks(3);
  await choose(player, 2);
  assert.deepEqual([names(party.members), names(wanted.applicants), !Parties.partyOf(player.player)], [[leader.name], [], true]);
});

for (const [when, ticksIn] of [["on the way in", 0], ["inside", 8]]) {
  test(`an applicant who goes in with a party of their own and logs out ${when} isn't on the first party's list any more`, async (t) => {
    const [leader, applicant] = await lobby(t, 2);
    const party = await makeParty(leader);
    await applyTo(party, applicant);
    await makeParty(applicant);
    assert.deepEqual(names(party.applicants), [applicant.name], "it waits while they are in the lobby");
    await click(applicant, door, "Enter");
    world.ticks(ticksIn);
    await world.logout(applicant);
    assert.deepEqual(names(party.applicants), []);
    await press(leader, "DETAILS_BUTTONS", Board.DETAILS_BUTTON.ACCEPT_FIRST);
    assert.deepEqual(names(party.members), [leader.name], "nobody to accept");
  });
}

test("a member of the party walks in after the leader, and is put back in after a logout", async (t) => {
  const { leader, member, party } = await partyWithApplicant(t);
  await goIn(member);
  assert.deepEqual(names(party.raid.players), [leader.name, member.name]);

  await world.logout(member);
  const back = world.comeBack(member);
  assert.ok(Raid.raidOf(back.player) === party.raid && party.raid.players.includes(back.player));
  assert.deepEqual([names(party.members), names(party.raid.players)], [[leader.name, member.name], [leader.name, member.name]]);
});
