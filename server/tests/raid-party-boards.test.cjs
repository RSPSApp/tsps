// Run after `yarn build`: node --test tests/raid-party-boards.test.cjs
// The party boards of the Theatre of Blood, the Tombs of Amascut and the Fractured Archive: a preference is cleared with 0, a
// closed screen stays closed whatever happens to the party, it is back after a prompt or a question, and the buttons count at
// the board only. Every plugin loaded, real logins, clicks on the boards and their buttons through the connection, World ticks.
const cox = require("./helpers/cox-party.cjs");
const assert = require("node:assert/strict");
const { before, test } = require("node:test");
const { World } = require("../dist/game/World");
const { MapObjects } = require("../dist/game/entity/impl/object/MapObjects");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");

const uid = (group, child) => (group << 16) | child;
const parties = (folder, name) => require(`../plugins/minigames/${folder}/Parties.${name}`);
const VARROCK = [3213, 3424, 0];
let next = 0;

/**
 * The three boards. `list` and `party`: the two screens and the component their buttons resume; `buttons`: on the party's screen;
 * `preferences`: a button, the largest number it takes and the party's setting.
 */
const BOARDS = {
  "Theatre of Blood": {
    board: [3662, 3218, 0], option: "Read", Parties: parties("tob", "TheatreOfBlood"),
    list: { screen: 364, buttons: uid(364, 3), rows: uid(364, 17), mine: 1 },
    party: { screen: 50, buttons: uid(50, 0), refresh: 1, primary: 5, accept: 12, decline: 22, kick: 7 },
    preferences: [[3, 5, (party) => party.preferredSize], [4, 126, (party) => party.preferredCombat]],
    listed: (Parties, party) => Parties.listed().indexOf(party),
  },
  "Tombs of Amascut": {
    board: [3358, 9119, 0], option: "Inspect", Parties: parties("toa", "TombsOfAmascut"),
    list: { screen: 772, buttons: uid(772, 1), rows: uid(772, 16), mine: 1 },
    party: { screen: 774, buttons: uid(774, 1), refresh: 1, primary: 4, accept: 36, decline: 44, kick: 12 },
    preferences: [[3, 100, (party) => party.settings.kcRequirement]],
    partyOf: (Parties, player) => Parties.currentParty(player),
    members: (party) => party.players,
    listed: (Parties, party) => Parties.lobbyParties.indexOf(party),
  },
  "Fractured Archive": {
    board: [4138, 5547, 0], option: "Inspect", Parties: parties("tfa", "FracturedArchive"),
    list: { screen: 977, buttons: uid(977, 1), rows: null, mine: 1 },
    party: { screen: 976, buttons: uid(976, 1), refresh: 1, primary: 6, accept: 34, decline: 41, kick: 10 },
    preferences: [[3, 8, (party) => party.preferredSize], [4, 9999, (party) => party.preferredCompletions]],
    listed: (Parties, party) => Parties.listed().indexOf(party),
  },
};

before(async () => {
  await cox.start();
  for (const { board } of Object.values(BOARDS)) cox.core.RegionManager.loadMapFiles(board[0], board[1], true);
  cox.core.RegionManager.loadMapFiles(VARROCK[0], VARROCK[1], true);
  const Shared = require("../plugins/minigames/tfa/Shared.FracturedArchive");
  BOARDS["Fractured Archive"].list.rows = Shared.id("component", "LIST_ROWS");
  assert.deepEqual([Shared.id("component", "LIST_CONTENTS"), Shared.id("component", "DETAILS_BUTTONS")], [uid(977, 1), uid(976, 1)]);
});

const place = (at) => new cox.core.Location(...at);
const partyOf = (raid, { player }) => (raid.partyOf ? raid.partyOf(raid.Parties, player) : raid.Parties.partyOf(player)) ?? null;
const membersOf = (raid, party) => (raid.members ? raid.members(party) : party.members);
const names = (players) => players.map((player) => player.getUsername());
const screenOf = ({ player }) => player.getInterfaceId();

/** `size` players beside the board. They have heard what the Theatre has to say first. */
async function visitors(t, raid, size) {
  const clients = Array.from({ length: size }, () => cox.login(`boardgoer${next++}`));
  await new Promise(setImmediate); // a new account's character designer opens after the login
  for (const client of clients) {
    PM.emitCustomEvent("account:skip-onboarding", { player: client.player });
    for (const seen of ["tob:met-stranger", "tob:used-notice-board", "tob:death-warning", "tob:no-crystal-prompt"]) client.player.setAttribute(seen, true);
    cox.place(client, cox.beside({ map: null }, boardOf(raid)));
  }
  t.after(() => {
    for (const client of clients) if (World.getPlayerByName(client.name)) client.socket.close();
    cox.ticks(8);
  });
  return clients;
}

const boardOf = (raid) => MapObjects.getObjectsAt(place(raid.board), null).find((found) => cox.core.ObjectDefinition.forId(found.getId())?.getInteractions?.()?.includes(raid.option));

async function read(raid, client) {
  await cox.clickObject(client, boardOf(raid), raid.option);
  cox.ticks(1); // a list that was already up closes with the click
  cox.until(() => screenOf(client) === raid.list.screen);
}

/** Presses a button of one of the screens. */
async function press(client, widgetId, childIndex) {
  await client.connection.dispatch([{ type: "dialogue_continue", widgetId, childIndex }]);
  cox.ticks(1);
}

/** Their own party's screen, a new party if they have none. */
async function myParty(raid, client) {
  await read(raid, client);
  await press(client, raid.list.buttons, raid.list.mine);
  assert.equal(screenOf(client), raid.party.screen);
  return partyOf(raid, client);
}

async function applyTo(raid, party, client) {
  await read(raid, client);
  await press(client, raid.list.rows, raid.listed(raid.Parties, party));
  await press(client, raid.party.buttons, raid.party.primary);
  assert.deepEqual([names(party.applicants).includes(client.name), screenOf(client)], [true, raid.party.screen]);
}

/** The party's main button. The Archive asks first if it meant something else when they opened the screen. */
async function pressPrimary(raid, client) {
  await press(client, raid.party.buttons, raid.party.primary);
  if (asked(client)) await say(client, 1);
}

const QUESTION = 219;
const asked = ({ player }) => player.getPacketSender().getChatboxGroupId() === QUESTION;
const say = (client, option) => press(client, uid(QUESTION, 1), option);

/** Closes what is open as the player does, with Escape. */
async function close(client) {
  await client.connection.dispatch([{ type: "interface_close" }]);
  cox.ticks(1);
  assert.equal(screenOf(client) < 0, true, "closed");
}

/** Asks to apply to a party while they have their own: "You are already in a party." */
async function askToChange(raid, client, party) {
  const own = await myParty(raid, client);
  await read(raid, client);
  await press(client, raid.list.rows, raid.listed(raid.Parties, party));
  await press(client, raid.party.buttons, raid.party.primary);
  assert.equal(asked(client), true);
  return own;
}

const answer = async (client, amount) => {
  await client.connection.dispatch([{ type: "dialogue_amount", amount }]);
  cox.ticks(1);
};

for (const [name, raid] of Object.entries(BOARDS)) {
  test(`${name}: a preference is set, capped and cleared with 0, and the party's screen is back each time`, async (t) => {
    const [leader, member] = await visitors(t, raid, 2);
    const party = await myParty(raid, leader);
    await applyTo(raid, party, member);
    await press(leader, raid.party.buttons, raid.party.accept);
    assert.deepEqual(names(membersOf(raid, party)), [leader.name, member.name]);
    for (const [button, maximum, value] of raid.preferences) {
      for (const [typed, becomes] of [[3, 3], [0, 0], [maximum + 1, maximum], [maximum, maximum], [0, 0]]) {
        await press(leader, raid.party.buttons, button);
        await answer(leader, typed);
        assert.equal(value(party), becomes, `${typed} typed`);
        assert.deepEqual([leader, member].map(screenOf), [raid.party.screen, raid.party.screen]);
      }
    }
  });

  test(`${name}: a closed party screen stays closed, whoever applies, joins, leaves or is turned away`, async (t) => {
    const [leader, member, other, open] = await visitors(t, raid, 4);
    const party = await myParty(raid, leader);
    await applyTo(raid, party, member);
    await press(leader, raid.party.buttons, raid.party.accept);
    await close(leader);
    await close(member);
    const closed = (...clients) => assert.deepEqual(clients.map((client) => screenOf(client) < 0), clients.map(() => true));
    await applyTo(raid, party, other);
    closed(leader, member);
    await pressPrimary(raid, other); // withdraws
    assert.deepEqual([names(party.applicants), screenOf(other)], [[], raid.party.screen]);
    closed(leader, member);
    await applyTo(raid, party, other);
    await applyTo(raid, party, open);
    await close(other);
    await myParty(raid, leader);
    await press(leader, raid.party.buttons, raid.party.accept);
    assert.deepEqual(names(membersOf(raid, party)), [leader.name, member.name, other.name]);
    closed(member, other);
    assert.deepEqual([leader, open].map(screenOf), [raid.party.screen, raid.party.screen], "an open one is still drawn again");
    await press(leader, raid.party.buttons, raid.party.decline);
    await close(leader);
    // A member's Leave, then the leader's Disband.
    await myParty(raid, member);
    await pressPrimary(raid, member);
    assert.deepEqual(names(membersOf(raid, party)), [leader.name, other.name]);
    closed(leader, other);
    await close(member);
    await myParty(raid, leader);
    await pressPrimary(raid, leader);
    assert.equal(partyOf(raid, leader) === null && partyOf(raid, other) === null, true);
    closed(member, other);
  });

  test(`${name}: nobody's prompt or question gives way to the party's screen, which is back afterwards`, async (t) => {
    const [leader, applicant, asking, third] = await visitors(t, raid, 4);
    const party = await myParty(raid, leader);
    const [[button, , value]] = raid.preferences;
    await press(leader, raid.party.buttons, button);
    await applyTo(raid, party, applicant);
    assert.equal(screenOf(leader) < 0 || name === "Tombs of Amascut", true, "still typing");
    await answer(leader, 3);
    assert.deepEqual([value(party), screenOf(leader)], [3, raid.party.screen]);
    const own = await askToChange(raid, asking, party);
    const behind = screenOf(asking);
    await applyTo(raid, party, third);
    assert.deepEqual([asked(asking), screenOf(asking)], [true, behind]);
    await say(asking, 1); // "Stay in my existing party."
    assert.deepEqual([partyOf(raid, asking) === own, screenOf(asking)], [true, raid.party.screen]);
  });

  test(`${name}: who would quit their party for one that has ended meanwhile stays in their own`, async (t) => {
    const [leader, asking] = await visitors(t, raid, 2);
    const party = await myParty(raid, leader);
    const own = await askToChange(raid, asking, party);
    await pressPrimary(raid, leader); // disbands
    assert.equal(partyOf(raid, leader) === null, true);
    await say(asking, 2); // "Quit that one and apply to this one."
    assert.equal(partyOf(raid, asking) === own, true);
  });

  test(`${name}: the buttons count at the board only`, async (t) => {
    const [visitor, leader, applicant] = await visitors(t, raid, 3);
    await read(raid, visitor);
    const party = await myParty(raid, leader);
    await applyTo(raid, party, applicant);
    for (const client of [visitor, leader]) client.player.moveTo(place(VARROCK));
    cox.ticks(2);
    assert.equal(partyOf(raid, leader) === null, true, "out of the lobby and out of the party");
    await press(visitor, raid.list.buttons, raid.list.mine);
    assert.equal(partyOf(raid, visitor) === null, true, "no party made from elsewhere");
    await press(leader, raid.list.buttons, raid.list.mine);
    assert.equal(partyOf(raid, leader) === null, true);
  });

  test(`${name}: a click that comes after its screen has closed does nothing`, async (t) => {
    const [leader] = await visitors(t, raid, 1);
    const party = await myParty(raid, leader);
    const [[first, , value], [second, , other] = []] = raid.preferences;
    for (const [button, typed] of [[first, 4], [second, 77]]) {
      if (button === undefined) continue;
      await press(leader, raid.party.buttons, button);
      await answer(leader, typed);
    }
    const set = [value(party), other?.(party)];
    const click = (widgetId, childIndex) => ({ type: "dialogue_continue", widgetId, childIndex });
    const late = async (...packets) => {
      await leader.connection.dispatch(packets);
      cox.ticks(1);
      assert.deepEqual([value(party), other?.(party)], set);
    };
    // The Theatre's and the Archive's prompt closes the party's screen: its other buttons are too late, and the prompt stays.
    if (second !== undefined) {
      await press(leader, raid.party.buttons, first);
      await late(click(raid.party.buttons, second), click(raid.party.buttons, 0), click(raid.list.buttons, raid.list.mine));
      assert.equal(screenOf(leader) < 0, true);
      await answer(leader, 3);
      assert.deepEqual([value(party), other(party), screenOf(leader)], [3, 77, raid.party.screen]);
      await press(leader, raid.party.buttons, first);
      await answer(leader, 4);
      await press(leader, raid.party.buttons, first);
      await late(click(raid.party.buttons, second), { type: "dialogue_amount", amount: 4 });
      await read(raid, leader);
      await close(leader);
      await late(click(raid.list.buttons, raid.list.mine));
      assert.equal(screenOf(leader) < 0, true);
      await myParty(raid, leader);
    }
    // Back and Disband, both on their way: the list is up when the second arrives.
    await late(click(raid.party.buttons, 0), click(raid.party.buttons, raid.party.primary));
    assert.deepEqual([partyOf(raid, leader) === party, screenOf(leader)], [true, raid.list.screen]);
  });

  test(`${name}: a click on the list still counts when a party's screen has just come over it`, async (t) => {
    const [leader, other, applicant] = await visitors(t, raid, 3);
    const theirs = await myParty(raid, other);
    const party = await myParty(raid, leader);
    await applyTo(raid, party, applicant);
    await read(raid, leader);
    // Another party's row and "My party" in one tick: their own party is up, and its buttons are for it.
    await leader.connection.dispatch([[raid.list.rows, raid.listed(raid.Parties, theirs)], [raid.list.buttons, raid.list.mine]]
      .map(([widgetId, childIndex]) => ({ type: "dialogue_continue", widgetId, childIndex })));
    cox.ticks(1);
    await press(leader, raid.party.buttons, raid.party.accept);
    if (asked(leader)) await say(leader, 1); // the Archive asks first, straight from another party's screen
    assert.deepEqual([names(membersOf(raid, party)), screenOf(leader)], [[leader.name, applicant.name], raid.party.screen]);
  });

  test(`${name}: another screen that opens over the prompt ends it and stays`, async (t) => {
    const [leader] = await visitors(t, raid, 1);
    const party = await myParty(raid, leader);
    const [[button, , value]] = raid.preferences;
    await press(leader, raid.party.buttons, button);
    await answer(leader, 5);
    // What is mounted as the main screen: the chat channel's Setup doesn't count as the player's open interface.
    const mounted = () => leader.player.getPacketSender().getSubInterfaceAt((161 << 16) | 16)?.groupId ?? null;
    // The quest list's "Settings", with which the client answers the prompt with 0 (chatdefault_stopinput), "View equipment stats"
    // and the chat channel's "Setup".
    for (const [opener, screen] of [[[399, 11], 134], [[387, 1], 84], [[7, 20], 94]]) for (const typed of [0, 3]) {
      await press(leader, raid.party.buttons, button);
      await cox.press(leader, ...opener);
      assert.equal(mounted(), screen);
      await answer(leader, typed);
      assert.deepEqual([value(party), mounted()], [5, screen], `${typed} typed`);
      await leader.connection.dispatch([{ type: "interface_close" }]);
      cox.ticks(1);
      await answer(leader, typed);
      assert.deepEqual([value(party), mounted()], [5, null], `${typed} typed once it has closed`);
      await myParty(raid, leader);
    }
    // The other screen and then the button, in one tick: nothing is asked over that screen.
    for (const [group, child, screen] of [[399, 11, 134], [387, 1, 84], [7, 20, 94]]) {
      const opener = { type: "widget_action", widgetId: uid(group, child), groupId: group, childId: child, buttonNum: 1, slot: -1, itemId: -1 };
      await leader.connection.dispatch([opener, { type: "dialogue_continue", widgetId: raid.party.buttons, childIndex: button }]);
      cox.ticks(1);
      await answer(leader, 0);
      assert.deepEqual([value(party), mounted()], [5, screen], "both in one tick");
      await leader.connection.dispatch([{ type: "interface_close" }]);
      cox.ticks(1);
      assert.equal(mounted(), null);
      await myParty(raid, leader);
    }
    // A skill's guide takes no screen's place.
    await press(leader, raid.party.buttons, button);
    await cox.press(leader, 320, 1);
    await answer(leader, 0);
    assert.deepEqual([value(party) === 5, screenOf(leader)], [false, raid.party.screen]);
  });

  test(`${name}: a number that arrives from elsewhere sets nothing`, async (t) => {
    const [leader] = await visitors(t, raid, 1);
    const party = await myParty(raid, leader);
    const [[button, , value]] = raid.preferences;
    const before = value(party);
    await press(leader, raid.party.buttons, button);
    leader.player.moveTo(place(VARROCK));
    await answer(leader, 3);
    assert.deepEqual([value(party), before === 3], [before, false]);
  });
}

test("Theatre of Blood: who would quit their party for one that is full or has gone in stays in their own", async (t) => {
  const raid = BOARDS["Theatre of Blood"];
  const [leader, asking, ...others] = await visitors(t, raid, 12);
  const party = await myParty(raid, leader);
  for (const client of others.slice(1)) await applyTo(raid, party, client);
  const own = await askToChange(raid, asking, party);
  await applyTo(raid, party, others[0]);
  await say(asking, 2); // "Quit that one and apply to this one."
  assert.deepEqual([partyOf(raid, asking) === own, party.applicants.length, screenOf(asking)], [true, 10, raid.party.screen]);
  await pressPrimary(raid, others[0]); // withdraws: there is a place again
  await press(asking, raid.party.buttons, raid.party.primary);
  assert.deepEqual([party.applicants.length, asked(asking)], [9, true]);
  const door = MapObjects.getObjectsAt(place([3678, 3216, 0]), null).find((found) => found.getId() === 32653);
  cox.place(leader, cox.beside({ map: null }, door));
  await cox.clickObject(leader, door, "Enter");
  for (let tick = 0; tick < 20 && !party.raid; tick++) await (asked(leader) ? say(leader, 1) : cox.ticks(1));
  assert.equal(Boolean(party.raid), true, "inside");
  await say(asking, 2);
  assert.deepEqual([partyOf(raid, asking) === own, party.members.length], [true, 1]);
});

test("Theatre of Blood: an answer about the mode sets nothing after Back, another party's row or Disband, and that screen is back", async (t) => {
  const raid = BOARDS["Theatre of Blood"];
  const [leader, other] = await visitors(t, raid, 2);
  const theirs = await myParty(raid, other);
  const party = await myParty(raid, leader);
  const MODE = 6, ENTRY = 1;
  const before = party.mode;
  for (const next of [null, theirs]) {
    await myParty(raid, leader);
    await press(leader, raid.party.buttons, MODE);
    assert.equal(asked(leader), true);
    await press(leader, raid.party.buttons, 0); // Back
    if (next) await press(leader, raid.list.rows, raid.listed(raid.Parties, next));
    await say(leader, ENTRY);
    assert.deepEqual([party.mode, theirs.mode, screenOf(leader)], [before, before, next ? raid.party.screen : raid.list.screen]);
    await press(leader, raid.party.buttons, raid.party.primary);
    assert.equal(names(theirs.applicants).includes(leader.name) || asked(leader), next !== null, "the other party's screen");
    if (asked(leader)) await say(leader, 1);
  }
  await myParty(raid, leader);
  await press(leader, raid.party.buttons, MODE);
  await say(leader, ENTRY);
  assert.deepEqual([before, party.mode, screenOf(leader)], ["normal", "entry", raid.party.screen]);
  await press(leader, raid.party.buttons, MODE);
  await press(leader, raid.party.buttons, raid.party.primary); // Disband
  await say(leader, ENTRY + 1);
  assert.deepEqual([partyOf(raid, leader) === null, party.mode, screenOf(leader)], [true, "entry", raid.list.screen]);
});

test("Theatre of Blood: the arrows count in Ver Sinhaza only", async (t) => {
  const raid = BOARDS["Theatre of Blood"];
  const [leader, ...others] = await visitors(t, raid, 3);
  const party = await myParty(raid, leader);
  for (const client of others) {
    await applyTo(raid, party, client);
    await press(leader, raid.party.buttons, raid.party.accept);
  }
  await myParty(raid, leader);
  const order = () => names(party.members).filter((name) => name !== leader.name);
  const [second, third] = order();
  await cox.press(leader, 50, 66); // the second row's arrow down
  assert.deepEqual(order(), [third, second]);
  leader.player.moveTo(place(VARROCK));
  await cox.press(leader, 50, 66);
  assert.deepEqual(order(), [third, second]);
});

test("Tombs of Amascut: a number for a party they no longer look at, or that is gone, sets nothing", async (t) => {
  const raid = BOARDS["Tombs of Amascut"];
  const [leader] = await visitors(t, raid, 1);
  const party = await myParty(raid, leader);
  const [[button, , value]] = raid.preferences;
  await press(leader, raid.party.buttons, button);
  await answer(leader, 7);
  // The panel's buttons can be used behind the prompt: Back, then Disband. The client answers a closed prompt with 0.
  await press(leader, raid.party.buttons, button);
  await press(leader, raid.party.buttons, 0);
  await answer(leader, 0);
  assert.deepEqual([value(party), screenOf(leader)], [7, raid.list.screen]);
  await myParty(raid, leader);
  await press(leader, raid.party.buttons, button);
  await press(leader, raid.party.buttons, raid.party.primary);
  await answer(leader, 0);
  assert.deepEqual([value(party), partyOf(raid, leader) === null, screenOf(leader)], [7, true, raid.list.screen]);
});

test("Tombs of Amascut: a number asked for before they left the panel sets nothing once they are back on it", async (t) => {
  const raid = BOARDS["Tombs of Amascut"];
  const [leader] = await visitors(t, raid, 1);
  const party = await myParty(raid, leader);
  const [[button, , value]] = raid.preferences;
  await press(leader, raid.party.buttons, button);
  await answer(leader, 7);
  for (const late of [0, 3]) {
    await press(leader, raid.party.buttons, button);
    await press(leader, raid.party.buttons, 0); // Back
    await press(leader, raid.list.buttons, raid.list.mine);
    await answer(leader, late);
    assert.deepEqual([value(party), screenOf(leader)], [7, raid.party.screen], `${late} typed`);
  }
  await press(leader, raid.party.buttons, button);
  await cox.press(leader, 387, 1); // "View equipment stats" takes the panel's place
  const stats = screenOf(leader);
  await answer(leader, 3);
  assert.deepEqual([value(party), screenOf(leader) === stats, stats === raid.party.screen], [7, true, false]);
  await myParty(raid, leader);
  await press(leader, raid.party.buttons, button);
  await answer(leader, 0);
  assert.equal(value(party), 0, "asked for on this panel");
});

test("Tombs of Amascut: a number asked for on one party's panel sets nothing once another party is on it", async (t) => {
  const raid = BOARDS["Tombs of Amascut"];
  const [leader, other] = await visitors(t, raid, 2);
  const theirs = await myParty(raid, other);
  const party = await myParty(raid, leader);
  await myParty(raid, leader); // by a list with both parties on it
  const [[button, , value]] = raid.preferences;
  await press(leader, raid.party.buttons, button);
  await answer(leader, 7);
  const row = (of) => ({ type: "dialogue_continue", widgetId: raid.list.rows, childIndex: raid.listed(raid.Parties, of) });
  const mine = { type: "dialogue_continue", widgetId: raid.list.buttons, childIndex: raid.list.mine };
  const viewed = () => raid.Parties.stateOf(leader.player).viewing;
  for (const late of [0, 3]) for (const [clicks, shown] of [[[row(theirs)], theirs], [[row(theirs), mine], party], [[row(theirs), row(party)], party]]) {
    await press(leader, raid.party.buttons, button);
    await leader.connection.dispatch(clicks); // the list's clicks still count behind the panel, which stays open
    cox.ticks(1);
    assert.deepEqual([screenOf(leader), viewed() === shown], [raid.party.screen, true]);
    await answer(leader, late);
    assert.deepEqual([value(party), value(theirs), screenOf(leader), viewed() === shown], [7, 0, raid.party.screen, true], `${late} typed`);
    await leader.connection.dispatch([mine]);
    cox.ticks(1);
  }
  // The same party drawn again, by its own row or "My party", leaves the prompt up.
  for (const [click, typed] of [[row(party), 0], [mine, 3]]) {
    await press(leader, raid.party.buttons, button);
    await leader.connection.dispatch([click]);
    cox.ticks(1);
    await answer(leader, typed);
    assert.deepEqual([value(party), screenOf(leader)], [typed, raid.party.screen]);
  }
});

test("Tombs of Amascut: a number typed before the preference was asked for again isn't the new prompt's", async (t) => {
  const raid = BOARDS["Tombs of Amascut"];
  const [leader, applicant] = await visitors(t, raid, 2);
  const party = await myParty(raid, leader);
  const [[button, , value]] = raid.preferences;
  await press(leader, raid.party.buttons, button);
  await answer(leader, 7);
  for (const late of [0, 3]) {
    await press(leader, raid.party.buttons, button);
    await leader.connection.dispatch([
      { type: "dialogue_continue", widgetId: raid.party.buttons, childIndex: button },
      { type: "dialogue_amount", amount: late },
    ]);
    cox.ticks(1);
    assert.equal(value(party), 7, `${late} typed`);
    // The new prompt is still up, also after the panel is drawn again.
    await applyTo(raid, party, applicant);
    await pressPrimary(raid, applicant); // withdraws
    await press(leader, raid.party.buttons, raid.party.refresh);
    // Unblock says so in the chat box, which an emote closes. The panel is still open.
    await press(leader, raid.party.buttons, 2);
    assert.equal(leader.player.getPacketSender().getChatboxGroupId() >= 0, true);
    await cox.press(leader, 216, 2, 2);
    assert.equal(leader.player.getPacketSender().getChatboxGroupId() < 0, true);
    await answer(leader, late === 0 ? 7 : 0);
    assert.deepEqual([value(party), screenOf(leader)], [late === 0 ? 7 : 0, raid.party.screen]);
  }
});

test("Tombs of Amascut: the preference's prompt and another one keep to their own numbers", async (t) => {
  const raid = BOARDS["Tombs of Amascut"];
  const [leader] = await visitors(t, raid, 1);
  const party = await myParty(raid, leader);
  const [[button, , value]] = raid.preferences;
  await press(leader, raid.party.buttons, button);
  await answer(leader, 7);
  const typed = [];
  const another = { acceptsZero: true, execute: (amount) => typed.push(amount) };
  // Typed into the preference's prompt, but another one is up by the time it is read.
  await press(leader, raid.party.buttons, button);
  await leader.connection.dispatch([{ type: "dialogue_amount", amount: 3 }]);
  leader.player.setEnteredAmountAction(another);
  cox.ticks(1);
  assert.deepEqual([value(party), typed, leader.player.getEnteredAmountAction() === another], [7, [], true]);
  // The other way round, and Back leaves another's prompt alone.
  await leader.connection.dispatch([
    { type: "dialogue_continue", widgetId: raid.party.buttons, childIndex: button },
    { type: "dialogue_amount", amount: 3 },
  ]);
  cox.ticks(1);
  assert.deepEqual([value(party), typed], [7, []]);
  leader.player.setEnteredAmountAction(another);
  await press(leader, raid.party.buttons, 0);
  await answer(leader, 5);
  assert.deepEqual([value(party), typed], [7, [5]]);
});

test("Tombs of Amascut: applying to a full party leaves an earlier application as it was", async (t) => {
  const raid = BOARDS["Tombs of Amascut"];
  const [first, second, asking, ...others] = await visitors(t, raid, 11);
  const [party, full] = [await myParty(raid, first), await myParty(raid, second)];
  await applyTo(raid, party, asking);
  for (const client of others) await applyTo(raid, full, client);
  await read(raid, asking);
  await press(asking, raid.list.rows, raid.listed(raid.Parties, full));
  await press(asking, raid.party.buttons, raid.party.primary);
  assert.deepEqual([names(party.applicants), full.applicants.length], [[asking.name], 8]);
});

test("Tombs of Amascut: the panel is back after either answer about clearing the Invocations", async (t) => {
  const raid = BOARDS["Tombs of Amascut"];
  const [leader] = await visitors(t, raid, 1);
  const party = await myParty(raid, leader);
  await press(leader, raid.party.buttons, 52);
  assert.equal(party.settings.active().length, 1);
  for (const [option, left] of [[2, 1], [1, 0]]) {
    await press(leader, raid.party.buttons, 5);
    assert.equal(asked(leader), true);
    await say(leader, option);
    assert.deepEqual([party.settings.active().length, screenOf(leader)], [left, raid.party.screen]);
  }
  // Back can be pressed behind the question: then the list stays.
  for (const option of [2, 1]) {
    await myParty(raid, leader);
    await press(leader, raid.party.buttons, 5);
    await press(leader, raid.party.buttons, 0);
    await say(leader, option);
    assert.equal(screenOf(leader), raid.list.screen);
  }
});

test("Tombs of Amascut: an answer changes nothing once the panel no longer shows the party it was asked about", async (t) => {
  const raid = BOARDS["Tombs of Amascut"];
  const [leader, second, third, member] = await visitors(t, raid, 4);
  const [one, two] = [await myParty(raid, second), await myParty(raid, third)];
  const party = await myParty(raid, leader);
  const active = (of) => of.settings.active().length;
  const row = (of) => press(leader, raid.list.rows, raid.listed(raid.Parties, of));
  const back = () => press(leader, raid.party.buttons, 0);
  const viewed = () => raid.Parties.stateOf(leader.player).viewing;
  const INVOCATION = 52, CLEAR = 5, SAVE = 7, PRESETS = [774, 98], PRESET_CHOSEN = 14541;
  /** Asks, and answers with the list on the screen, then again with the party `other`. */
  const elsewhere = async (ask, option, other, unchanged) => {
    for (const next of [null, other]) {
      await ask();
      assert.equal(asked(leader), true);
      await back();
      if (next) await row(next);
      await say(leader, option);
      unchanged();
      assert.deepEqual([screenOf(leader), viewed() === next], [next ? raid.party.screen : raid.list.screen, true]);
    }
  };
  await press(leader, raid.party.buttons, INVOCATION);
  // "Are you sure you want to clear all active Invocations?"
  await elsewhere(async () => { await myParty(raid, leader); await press(leader, raid.party.buttons, CLEAR); }, 1, one,
    () => assert.equal(active(party), 1));
  // "You already have a preset saved to this slot."
  const preset = () => raid.Parties.presetsOf(leader.player)[0].map(Number);
  const save = async () => { await myParty(raid, leader); await cox.press(leader, ...PRESETS, 0); await press(leader, raid.party.buttons, SAVE); };
  await save();
  const saved = preset();
  assert.equal(saved.some((word) => word !== 0), true);
  await myParty(raid, leader);
  await press(leader, raid.party.buttons, INVOCATION + 1);
  await elsewhere(save, 1, one, () => {
    assert.deepEqual(preset(), saved);
    leader.player.getPacketSender().sendVarbit(PRESET_CHOSEN, 0);
  });
  // "You are already in a party": asked at the first party, answered at the second.
  await elsewhere(async () => { await read(raid, leader); await row(one); await press(leader, raid.party.buttons, raid.party.primary); }, 2, two,
    () => assert.deepEqual([partyOf(raid, leader) === party, one.applicants.length, two.applicants.length], [true, 0, 0]));
  // They ask to clear the Invocations, leave, and look at the party again: it has another leader.
  await applyTo(raid, party, member);
  await myParty(raid, leader);
  await press(leader, raid.party.buttons, raid.party.accept);
  const before = active(party);
  await press(leader, raid.party.buttons, CLEAR);
  await press(leader, raid.party.buttons, raid.party.kick); // their own row of the members
  await row(party);
  await say(leader, 1);
  assert.deepEqual([party.isLeader(member.player), active(party), before > 0, screenOf(leader)], [true, before, true, raid.party.screen]);
});

test("Fractured Archive: after a question every button starts afresh", async (t) => {
  const raid = BOARDS["Fractured Archive"];
  const [leader, ...others] = await visitors(t, raid, 5);
  const party = await myParty(raid, leader);
  for (const client of others) await applyTo(raid, party, client);
  await myParty(raid, leader);
  await pressPrimary(raid, others[0]); // withdraws, and everyone below moves up
  await press(leader, raid.party.buttons, raid.party.accept);
  assert.equal(asked(leader), true, "this row was somebody else's");
  await say(leader, 1);
  assert.deepEqual(names(party.members), [leader, others[1]].map((client) => client.name));
  await press(leader, raid.party.buttons, raid.party.accept);
  assert.deepEqual([asked(leader), names(party.members)], [false, [leader, others[1], others[2]].map((client) => client.name)]);
});
