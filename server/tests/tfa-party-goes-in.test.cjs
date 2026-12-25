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
/** Presses these buttons, all in one tick. */
async function press(client, component, ...slots) {
  const widgetId = Shared.id("component", component);
  await client.connection.dispatch(slots.map((childIndex) => ({ type: "dialogue_continue", widgetId, childIndex })));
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
/** Back to the list and into the leader's own party again: no button on the screen has stood for anything else yet. */
async function reopen(leader) {
  await press(leader, "DETAILS_BUTTONS", Board.DETAILS_BUTTON.BACK);
  await press(leader, "LIST_CONTENTS", Board.LIST_BUTTON.MY_PARTY);
}
async function accept(party, leader, client) {
  await reopen(leader);
  await press(leader, "DETAILS_BUTTONS", Board.DETAILS_BUTTON.ACCEPT_FIRST + party.applicants.indexOf(client.player));
}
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

/** Answers the chatbox menu with its option `number`, from 1; several are sent in one tick. */
async function choose(client, ...numbers) {
  await client.connection.dispatch(numbers.map((childIndex) => ({ type: "dialogue_continue", widgetId: (219 << 16) | 1, childIndex })));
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

/** A leader with the party's screen open, a member, and two whose applications wait. */
async function partyWithTwoApplicants(t) {
  const clients = await lobby(t, 4);
  const [leader, member, first, second] = clients;
  const party = await makeParty(leader);
  await applyTo(party, member);
  await accept(party, leader, member);
  await applyTo(party, first);
  await applyTo(party, second);
  await reopen(leader);
  assert.deepEqual([names(party.members), names(party.applicants)], [[leader.name, member.name], [first.name, second.name]]);
  for (const { lines } of clients) lines.length = 0;
  return { party, leader, member, first, second };
}
const CHANGED = "The party has changed. Check the list and try again.";

/** The questions this player is asked in the chatbox from now on. */
function watchQuestions({ player }) {
  const asked = [];
  const sender = player.getPacketSender();
  const { sendClientScript } = sender;
  sender.sendClientScript = function (script, ...args) {
    const text = args.find((arg) => typeof arg === "string" && arg.endsWith("?"));
    if (text) asked.push(text);
    return sendClientScript.call(this, script, ...args);
  };
  return asked;
}

for (const [what, button, question] of [
  ["Accept", "ACCEPT_FIRST", (name) => `Accept ${name} into your party?`],
  ["Reject", "REJECT_FIRST", (name) => `Reject the application of ${name}?`],
]) {
  for (const wait of [0, 1, 3, 20]) {
    test(`${what} arriving ${wait} ticks after the applicant has gone in with a party of their own asks about the next one by name`, async (t) => {
      const { party, leader, member, first, second } = await partyWithTwoApplicants(t);
      const asked = watchQuestions(leader);
      await makeParty(first);
      world.place(first, world.beside({ map: null }, door));
      await world.clickObject(first, door, "Enter");
      world.until(() => !party.applicants.includes(first.player));
      world.ticks(wait);
      const before = [[leader.name, member.name], [second.name]];
      // Sent as the first was still in the row.
      await press(leader, "DETAILS_BUTTONS", Board.DETAILS_BUTTON[button]);
      assert.deepEqual([names(party.members), names(party.applicants), asked], [...before, [question(second.name)]]);
      await choose(leader, 2); // No.
      assert.deepEqual([names(party.members), names(party.applicants), second.lines], [...before, []]);
      // The screen was closed for the question, so this one was made on what it shows now.
      await press(leader, "DETAILS_BUTTONS", Board.DETAILS_BUTTON[button]);
      assert.deepEqual([names(party.applicants), party.has(second.player), asked.length], [[], what === "Accept", 1]);
    });
  }
}

test("Accept pressed again as the next applicant withdraws in the same tick asks about the one after", async (t) => {
  const { party, leader, first, second } = await partyWithTwoApplicants(t);
  const [third] = await lobby(t, 1);
  await applyTo(party, third);
  const asked = watchQuestions(leader);
  await press(leader, "DETAILS_BUTTONS", Board.DETAILS_BUTTON.ACCEPT_FIRST);
  await press(second, "DETAILS_BUTTONS", Board.DETAILS_BUTTON.PRIMARY);
  await choose(second, 1); // withdraws
  await press(leader, "DETAILS_BUTTONS", Board.DETAILS_BUTTON.ACCEPT_FIRST);
  assert.deepEqual([party.has(first.player), party.has(third.player), asked], [true, false, [`Accept ${third.name} into your party?`]]);
});

test("clicks sent from one picture of the screen, in one tick, take in only the first applicant", async (t) => {
  const { ACCEPT_FIRST, REFRESH } = Board.DETAILS_BUTTON;
  const { party, leader, member, first, second } = await partyWithTwoApplicants(t);
  const [third] = await lobby(t, 1);
  await applyTo(party, third);
  const asked = watchQuestions(leader);
  await press(leader, "DETAILS_BUTTONS", ACCEPT_FIRST, ACCEPT_FIRST + 1, ACCEPT_FIRST, REFRESH);
  assert.deepEqual([names(party.members), names(party.applicants), asked],
    [[leader.name, member.name, first.name], [second.name, third.name], [`Accept ${third.name} into your party?`]]);
  await choose(leader, 1);
  assert.deepEqual([names(party.members), names(party.applicants)], [[leader.name, member.name, first.name, third.name], [second.name]]);
});

/** Opens the party from the list and presses its main button, for an applicant: Withdraw. */
const withdraw = applyTo;

for (const button of ["ACCEPT_FIRST", "REJECT_FIRST"]) {
  for (const [what, happens, again] of [
    ["logged out", (applicant) => world.logout(applicant), false],
    ["gone in with a party of their own", async (applicant) => { await makeParty(applicant); await goIn(applicant); }, false],
    ["withdrawn and applied again", async (applicant, party) => {
      await withdraw(party, applicant);
      assert.ok(!party.applicants.includes(applicant.player));
      await applyTo(party, applicant);
    }, true],
  ]) {
    test(`"Yes." to ${button === "ACCEPT_FIRST" ? "Accept" : "Reject"} for an applicant who has ${what} meanwhile changes nothing`, async (t) => {
      const { party, leader, member, first, second } = await partyWithTwoApplicants(t);
      const [third] = await lobby(t, 1);
      await applyTo(party, third);
      await world.logout(first);
      await press(leader, "DETAILS_BUTTONS", Board.DETAILS_BUTTON[button]);
      await happens(second, party);
      second.lines.length = 0;
      await choose(leader, 1);
      assert.deepEqual([names(party.members), names(party.applicants), leader.lines, second.lines],
        [[leader.name, member.name], again ? [third.name, second.name] : [third.name], [CHANGED], []]);
      assert.equal(leader.player.getInterfaceId(), Shared.id("iface", "PARTY_DETAILS"), "the screen is back");
    });
  }
}

test("a click for an application that has been withdrawn isn't taken for a new one by the same player", async (t) => {
  const { party, leader, second } = await partyWithTwoApplicants(t);
  const asked = watchQuestions(leader);
  await withdraw(party, second);
  assert.ok(!party.applicants.includes(second.player));
  await applyTo(party, second);
  await press(leader, "DETAILS_BUTTONS", Board.DETAILS_BUTTON.REJECT_FIRST + 1);
  assert.deepEqual([names(party.applicants).includes(second.name), asked], [true, [`Reject the application of ${second.name}?`]]);
});

test("\"Yes.\" to Remove for a member who has left and applied again leaves the new application", async (t) => {
  const { party, leader, member, first, second } = await partyWithTwoApplicants(t);
  await accept(party, leader, first);
  await world.logout(member);
  await press(leader, "DETAILS_BUTTONS", Board.DETAILS_BUTTON.KICK_FIRST + 1);
  await click(first, board, "Inspect");
  await press(first, "LIST_CONTENTS", Board.LIST_BUTTON.MY_PARTY);
  await press(first, "DETAILS_BUTTONS", Board.DETAILS_BUTTON.PRIMARY); // leaves
  assert.ok(!party.has(first.player));
  await applyTo(party, first);
  first.lines.length = 0;
  await choose(leader, 1);
  assert.deepEqual([names(party.members), names(party.applicants), leader.lines, first.lines], [[leader.name], [second.name, first.name], [CHANGED], []]);
});

test("on a screen where nobody has moved up, Accept, Reject and Remove act at once", async (t) => {
  const { party, leader, member, first, second } = await partyWithTwoApplicants(t);
  const { ACCEPT_FIRST, REJECT_FIRST, KICK_FIRST } = Board.DETAILS_BUTTON;
  const asked = watchQuestions(leader);
  await press(leader, "DETAILS_BUTTONS", ACCEPT_FIRST + 1);
  await press(leader, "DETAILS_BUTTONS", REJECT_FIRST);
  await press(leader, "DETAILS_BUTTONS", KICK_FIRST + 2);
  assert.deepEqual([names(party.members), names(party.applicants), asked], [[leader.name, member.name], [], []]);
  assert.deepEqual([first.lines.length, second.lines], [1, ["You have been removed from the party."]]);
});

test("Remove for a member who has just left asks about the next one by name", async (t) => {
  const { party, leader, member, first, second } = await partyWithTwoApplicants(t);
  await accept(party, leader, second);
  await accept(party, leader, first);
  const asked = watchQuestions(leader);
  await world.logout(member);
  await press(leader, "DETAILS_BUTTONS", Board.DETAILS_BUTTON.KICK_FIRST + 1);
  assert.deepEqual([names(party.members), asked], [[leader.name, second.name, first.name], [`Remove ${second.name} from your party?`]]);
  await choose(leader, 1);
  assert.deepEqual([names(party.members), second.lines], [[leader.name, first.name], ["You have been removed from the party."]]);
});

test("Leave from a member who has just come to lead asks whether to disband the party", async (t) => {
  const { party, leader, member, first } = await partyWithTwoApplicants(t);
  await accept(party, leader, first);
  const asked = watchQuestions(member);
  await world.logout(leader);
  assert.ok(party.isLeader(member.player));
  await press(member, "DETAILS_BUTTONS", Board.DETAILS_BUTTON.PRIMARY);
  assert.deepEqual([names(party.members), asked], [[member.name, first.name], ["Disband your party?"]]);
  await choose(member, 1);
  assert.ok(!Parties.byId(party.id));
});

test("Apply on another party's screen, with their own already on its way, asks before it disbands their own", async (t) => {
  const [leader, other] = await lobby(t, 2);
  const theirs = await makeParty(other);
  const own = await makeParty(leader);
  const asked = watchQuestions(leader);
  await click(leader, board, "Inspect");
  await press(leader, "LIST_ROWS", Parties.listed().indexOf(theirs));
  await press(leader, "LIST_CONTENTS", Board.LIST_BUTTON.MY_PARTY);
  await press(leader, "DETAILS_BUTTONS", Board.DETAILS_BUTTON.PRIMARY);
  assert.deepEqual([Parties.partyOf(leader.player) === own, asked], [true, ["Disband your party?"]]);
});

test("list clicks that arrive after a party's screen has opened don't start its buttons afresh", async (t) => {
  const { party, leader, first, second } = await partyWithTwoApplicants(t);
  const asked = watchQuestions(leader);
  await click(leader, board, "Inspect");
  // All three sent from the list, before the party's screen was drawn over it.
  await press(leader, "LIST_CONTENTS", Board.LIST_BUTTON.MY_PARTY);
  await world.logout(first);
  await press(leader, "LIST_CONTENTS", Board.LIST_BUTTON.REFRESH);
  await press(leader, "LIST_ROWS", Parties.listed().indexOf(party));
  await press(leader, "DETAILS_BUTTONS", Board.DETAILS_BUTTON.ACCEPT_FIRST);
  assert.deepEqual([party.has(second.player), asked], [false, [`Accept ${second.name} into your party?`]]);
});

for (const [answer, numbers, quits] of [["Yes.", [1, 2], true], ["No.", [2, 1], false]]) {
  test(`quitting a party to apply is one question where the button has changed: "${answer}" counts, a second press doesn't`, async (t) => {
    const [player, other] = await lobby(t, 2);
    const wanted = await makeParty(other);
    const own = await makeParty(player);
    const asked = watchQuestions(player);
    await click(player, board, "Inspect");
    await press(player, "LIST_CONTENTS", Board.LIST_BUTTON.MY_PARTY);
    await press(player, "LIST_ROWS", Parties.listed().indexOf(wanted));
    await press(player, "DETAILS_BUTTONS", Board.DETAILS_BUTTON.PRIMARY);
    await choose(player, ...numbers);
    assert.deepEqual(asked, [`Quit your party and apply to the party of ${other.name}?`]);
    assert.deepEqual([own.has(player.player), names(wanted.applicants)], quits ? [false, [player.name]] : [true, []]);
  });
}

test("Apply to a party that somebody else leads by now names the new leader first", async (t) => {
  const [leader, member, player] = await lobby(t, 3);
  const party = await makeParty(leader);
  await applyTo(party, member);
  await accept(party, leader, member);
  const asked = watchQuestions(player);
  await click(player, board, "Inspect");
  await press(player, "LIST_ROWS", Parties.listed().indexOf(party));
  await world.logout(leader);
  world.ticks(10);
  await press(player, "DETAILS_BUTTONS", Board.DETAILS_BUTTON.PRIMARY);
  assert.deepEqual([names(party.applicants), asked], [[], [`Apply to the party of ${member.name}?`]]);
  await choose(player, 1);
  assert.deepEqual(names(party.applicants), [player.name]);
});

for (const [what, happens] of [
  ["somebody else leads the other party", async ({ wanted, other, next }) => {
    await applyTo(wanted, next);
    await accept(wanted, other, next);
    return () => world.logout(other);
  }],
  // As a player group's leader does for its members.
  ["they are in another party of their own", async ({ own, player, next }) => () => {
    own.remove(player.player);
    const brought = Parties.create(next.player);
    assert.ok(brought.apply(player.player) && brought.accept(player.player));
  }],
]) {
  test(`"Quit that one and apply to this one.", and ${what} meanwhile: they stay where they are`, async (t) => {
    const [player, other, next] = await lobby(t, 3);
    const wanted = await makeParty(other);
    const own = await makeParty(player);
    const now = await happens({ wanted, own, player, other, next });
    await applyTo(wanted, player);
    await now();
    const party = Parties.partyOf(player.player);
    player.lines.length = 0;
    await choose(player, 2);
    assert.ok(party && Parties.partyOf(player.player) === party);
    assert.deepEqual([names(wanted.applicants), player.lines], [[], [CHANGED]]);
  });
}

test("a preferred size typed after the lead has passed on changes nothing", async (t) => {
  const { party, leader, member } = await partyWithTwoApplicants(t);
  await press(leader, "DETAILS_BUTTONS", Board.DETAILS_BUTTON.SIZE);
  const typed = leader.player.getEnteredAmountAction();
  leader.player.moveTo(new world.core.Location(3222, 3218, 0));
  world.ticks(2);
  assert.ok(party.isLeader(member.player));
  typed.execute(7);
  assert.equal(party.preferredSize, 4);
});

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
