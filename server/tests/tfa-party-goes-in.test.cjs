// Run after `yarn build`: node --test tests/tfa-party-goes-in.test.cjs
// The Fractured Archive: the party is settled as its leader goes in (ours), and outlives its raid. Every plugin loaded,
// real logins, clicks on the Grouping Board and the Archive Door through the connection, and World ticks.
const assert = require("node:assert/strict");
const { test, before } = require("node:test");
const world = require("./helpers/cox-party.cjs");
const { World } = require("../dist/game/World");
const { MapObjects } = require("../dist/game/entity/impl/object/MapObjects");
const { PluginManager } = require("../dist/plugins/PluginManager");

const unit = (name) => require(`../plugins/minigames/tfa/${name}.FracturedArchive`);
const LOBBY = [4127, 5530, 0];
/** The script that draws the party screen's buttons; its first argument is the viewer's rights. */
const PARTY_FOOTER = 10060;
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

test("a member of the party walks in after the leader, and is put back in after a logout", async (t) => {
  const { leader, member, party } = await partyWithApplicant(t);
  await goIn(member);
  assert.deepEqual(names(party.raid.players), [leader.name, member.name]);

  await world.logout(member);
  const back = world.comeBack(member);
  assert.ok(Raid.raidOf(back.player) === party.raid && party.raid.players.includes(back.player));
  assert.deepEqual([names(party.members), names(party.raid.players)], [[leader.name, member.name], [leader.name, member.name]]);
});

/** What the lobby's overlay was last told: 0 no party, 1 a party, 2 "Step Inside Now!"; and the names on it. */
function watchOverlay({ player }) {
  const sender = player.getPacketSender();
  const { sendVarbit, sendString } = sender;
  const shown = { status: null, names: null };
  sender.sendVarbit = function (id, value) {
    if (id === Shared.id("varbit", "PARTY_STATUS")) shown.status = value;
    return sendVarbit.call(this, id, value);
  };
  sender.sendString = function (text, component) {
    if (component === Shared.id("component", "LOBBY_NAMES")) shown.names = text.split("<br>").filter((name) => name !== "-").length;
    return sendString.call(this, text, component);
  };
  return shown;
}

/** A party of `size`, the first `inside` of them in the raid. */
async function partyInside(t, size, inside) {
  const clients = await lobby(t, size);
  const party = await makeParty(clients[0]);
  for (const client of clients.slice(1)) {
    await applyTo(party, client);
    await accept(party, clients[0], client);
  }
  for (const client of clients.slice(0, inside)) await goIn(client);
  assert.deepEqual([party.members.length, party.raid.players.length], [size, inside]);
  return { party, clients, raid: party.raid };
}
function wipe(raid, clients) {
  raid.room.start();
  world.ticks(2);
  for (const { player } of clients) player.setHitpoints(0);
  world.until(() => raid.over);
  world.ticks(6);
}

test("a wiped party stays together, and going back in opens a new raid, checked as any other", async (t) => {
  const { party, raid, clients: [leader, member, waiting] } = await partyInside(t, 3, 2);
  const everyone = [leader, member, waiting];
  const shown = everyone.map(watchOverlay);
  wipe(raid, [leader, member]);
  assert.deepEqual(names(party.members), names(everyone.map(({ player }) => player)));
  assert.equal(party.raid === null && Parties.listed().includes(party), true, "on the board again, with no raid");
  assert.deepEqual(shown, everyone.map(() => ({ status: 1, names: 3 })), "each sees the party, and no raid to step into");
  assert.ok(everyone.every(({ player }) => Shared.inLobby(player.getLocation())));

  const checked = [];
  let allowed = false;
  Shared.api().onCustomEvent("group-pvm:can-start", (check) => {
    if (!check.players.includes(leader.player)) return;
    checked.push(names(check.players));
    check.allowed = allowed;
  });
  await goIn(leader);
  assert.ok(!party.raid, "refused");
  allowed = true;
  await goIn(leader);
  assert.deepEqual(checked, [names(party.members), names(party.members)], "checked each time, with the party as it is");
  assert.ok(party.raid && party.raid !== raid, "a raid of its own");
  assert.deepEqual([names(party.raid.players), party.raid.away.size, party.raid.canJoin()], [[leader.name], 0, true]);
  await goIn(member);
  assert.deepEqual([names(party.raid.players), party.raid.member(member.player).dead], [[leader.name, member.name], false]);
});

test("a member who is logged out as the party is wiped isn't in it any more, and the next one leads", async (t) => {
  const { party, raid, clients: [leader, member] } = await partyInside(t, 2, 2);
  raid.room.start();
  await world.logout(leader);
  assert.deepEqual(names(party.members), [leader.name, member.name], "in the party while its raid lasts");
  wipe(raid, [member]);
  assert.deepEqual([names(party.members), party.isLeader(member.player)], [[member.name], true]);
  assert.ok(!Parties.partyOf(world.comeBack(leader).player), "back in the lobby, in no party");
  await goIn(member);
  assert.deepEqual(names(party.raid.players), [member.name]);
});

for (const [how, leave] of [
  ["gives up", async (raid, { player }) => { raid.abandon(player); world.ticks(6); }],
  ["logs out", (raid, client) => world.logout(client)],
]) {
  test(`as the last raider ${how}, the members in the lobby keep the party, with nothing left to step into`, async (t) => {
    const { party, raid, clients: [leader, member, other] } = await partyInside(t, 3, 1);
    const shown = [member, other].map(watchOverlay);
    await leave(raid, leader);
    assert.ok(raid.over);
    assert.deepEqual([names(party.members), party.isLeader(member.player), !party.raid], [[member.name, other.name], true, true]);
    assert.deepEqual(shown, [{ status: 1, names: 2 }, { status: 1, names: 2 }]);
    await goIn(member);
    assert.deepEqual([names(party.raid.players), shown[1].status], [[member.name], 2], "the next one leads them in");
  });

  test(`a party ends with its last member, who ${how}`, async (t) => {
    const { party, raid, clients: [leader] } = await partyInside(t, 1, 1);
    await leave(raid, leader);
    assert.ok(raid.over && !Parties.byId(party.id));
  });
}

test("the party is together after a wipe however far apart the last two fall", async (t) => {
  for (let gap = 0; gap <= 9; gap++) {
    const { party, raid, clients } = await partyInside(t, 2, 2);
    raid.room.start();
    world.ticks(2);
    for (const { player } of clients) {
      player.setHitpoints(0);
      world.ticks(gap);
    }
    world.until(() => raid.over, 60);
    world.ticks(8);
    assert.deepEqual(names(party.members), names(clients.map(({ player }) => player)), `${gap} ticks apart`);
    assert.ok(clients.every(({ player }) => Shared.inLobby(player.getLocation()) && player.getHitpoints() > 0), `${gap} ticks apart: up again, in the lobby`);
  }
});

test("the wipe comes two ticks after the last fighter's death, and waits for anyone else who is still falling", async (t) => {
  for (const fights of [true, false]) {
    for (let gap = 0; gap <= 9; gap++) {
      const { party, raid, clients: [first, last] } = await partyInside(t, 2, 2);
      raid.room.start();
      world.ticks(2);
      raid.member(last.player).fighting = fights;
      first.player.setHitpoints(0);
      world.ticks(gap);
      if (!fights && raid.failing) break; // Nobody in the fight is left: a death after the wipe is called is too late.
      last.player.setHitpoints(0);
      let up = 0;
      for (let tick = 1; !raid.failing; tick++) {
        assert.ok(tick < 30, "wiped in time");
        world.ticks(1);
        if (!up && !first.player.isFinishingDeath() && !last.player.isFinishingDeath()) up = tick;
        if (raid.failing) assert.ok(up && (fights ? tick - up === 2 : tick - up <= 2), `${gap} ticks apart, ${fights ? "both" : "one"} fighting: ${tick} against ${up}`);
      }
      world.until(() => raid.over);
      world.ticks(8);
      assert.deepEqual([names(party.members), Shared.inLobby(last.player.getLocation())], [[first.name, last.name], true]);
    }
  }
});

test("whoever logs out around the end of a wiped raid is out of the party, on every tick", async (t) => {
  for (let after = 0; after <= 14; after++) {
    const { party, raid, clients: [leader, member] } = await partyInside(t, 2, 2);
    raid.room.start();
    world.ticks(2);
    for (const { player } of [leader, member]) player.setHitpoints(0);
    world.ticks(after);
    await world.logout(leader);
    world.until(() => raid.over, 60);
    world.ticks(8);
    assert.deepEqual([names(party.members), party.isLeader(member.player)], [[member.name], true], `${after} ticks after they fell`);
  }
});

test("a raider who gives up as the others are wiped is out of the party", async (t) => {
  const { party, raid, clients: [leader, late] } = await partyInside(t, 2, 2);
  raid.room.start();
  world.ticks(2);
  raid.member(late.player).fighting = false; // came into the room after the fight had begun
  leader.player.setHitpoints(0);
  world.until(() => raid.failing);
  raid.abandon(late.player);
  world.until(() => raid.over);
  world.ticks(6);
  assert.deepEqual([names(party.members), !Parties.partyOf(late.player)], [[leader.name], true]);
});

/** The rights with which the party's screen was last drawn for this player. */
function watchScreen({ player }) {
  const drawn = [];
  const sender = player.getPacketSender();
  const { sendClientScript } = sender;
  sender.sendClientScript = function (script, ...args) {
    if (script === PARTY_FOOTER) drawn.push(args[0]);
    return sendClientScript.call(this, script, ...args);
  };
  return drawn;
}

for (const [what, inside] of [["the raid ends", 1], ["a raider gives up and the raid goes on", 2]]) {
  test(`the lobby sees the party change as ${what}, also on an open party screen, which stays closed for who closed it`, async (t) => {
    const { party, raid, clients } = await partyInside(t, inside + 2, inside);
    const [leader, member, other] = [clients[0], ...clients.slice(inside)];
    // The first of them in the lobby is next to lead.
    party.members = [leader, member, other, ...clients.slice(1, inside)].map(({ player }) => player);
    const details = Shared.id("iface", "PARTY_DETAILS");
    for (const client of [member, other]) {
      await click(client, board, "Inspect");
      await press(client, "LIST_CONTENTS", Board.LIST_BUTTON.MY_PARTY);
      assert.equal(client.player.getInterfaceId(), details);
    }
    other.player.getPacketSender().sendInterfaceRemoval();
    const drawn = watchScreen(member);
    const shown = [member, other].map(watchOverlay);
    raid.abandon(leader.player);
    world.ticks(6);
    assert.deepEqual([raid.over, party.isLeader(member.player)], [inside === 1, true]);
    assert.equal(drawn.at(-1), Parties.RIGHTS.LEADER, "with a leader's buttons");
    assert.deepEqual(shown.map((overlay) => overlay.names), [inside + 1, inside + 1]);
    assert.notEqual(other.player.getInterfaceId(), details);
  });
}

test("a leader in the lobby can't remove a member who is inside, who isn't told so either", async (t) => {
  const { party, raid, clients: [first, leader, member] } = await partyInside(t, 3, 1);
  await goIn(member);
  raid.abandon(first.player);
  world.ticks(6);
  assert.deepEqual([names(party.members), names(raid.players)], [[leader.name, member.name], [member.name]]);
  await click(leader, board, "Inspect");
  await press(leader, "LIST_CONTENTS", Board.LIST_BUTTON.MY_PARTY);
  for (const { lines } of [leader, member]) lines.length = 0;
  await press(leader, "DETAILS_BUTTONS", Board.DETAILS_BUTTON.KICK_FIRST + 1);
  assert.deepEqual([names(party.members), leader.lines, member.lines], [[leader.name, member.name], [`${member.name} is inside the Archive.`], []]);
});

test("nor one who has logged out inside: they are back in the raid as a member, and in the party after its wipe", async (t) => {
  const { party, raid, clients: [first, leader, member, other] } = await partyInside(t, 4, 1);
  await goIn(member);
  await goIn(other);
  raid.abandon(first.player);
  world.ticks(6);
  await click(leader, board, "Inspect");
  await press(leader, "LIST_CONTENTS", Board.LIST_BUTTON.MY_PARTY);
  await world.logout(member);
  leader.lines.length = 0;
  await press(leader, "DETAILS_BUTTONS", Board.DETAILS_BUTTON.KICK_FIRST + 1);
  assert.deepEqual([names(party.members), leader.lines], [[leader.name, member.name, other.name], [`${member.name} is inside the Archive.`]]);

  const back = await world.login(member.name);
  world.ticks(2);
  assert.deepEqual([raid.hasMember(back.player), party.has(back.player)], [true, true]);
  raid.fail();
  world.until(() => raid.over);
  world.ticks(8);
  assert.deepEqual([names(party.members), Parties.partyOf(back.player) === party], [[leader.name, member.name, other.name], true]);
});

test("\"Yes.\" at the door after the raid has ended says who must enter first", async (t) => {
  const { party, raid, clients: [first, leader, member] } = await partyInside(t, 3, 1);
  member.player.setAttribute("fractured-archive:skip-entry-warning", false);
  await click(member, door, "Enter");
  raid.abandon(first.player);
  world.ticks(6);
  const boxes = [];
  const sender = member.player.getPacketSender();
  const { sendString } = sender;
  sender.sendString = function (text, component) { boxes.push(text); return sendString.call(this, text, component); };
  for (const [widgetId, childIndex] of [[(229 << 16) | 4, -1], [(219 << 16) | 1, 1]]) {
    await member.connection.dispatch([{ type: "dialogue_continue", widgetId, childIndex }]);
    world.ticks(1);
  }
  assert.ok(boxes.includes(`Your leader, ${leader.name}, must enter first.`), boxes.join(" | "));
  assert.ok(!party.raid);
});
