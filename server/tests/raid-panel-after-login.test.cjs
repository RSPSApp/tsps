// Run after `yarn build`: node --test tests/raid-panel-after-login.test.cjs
// A raider who logs back in has the raid's panel again (the party, the timer, the health bar), and a dead one is still
// without the two side tabs the dead don't have. Whoever logs in in a raid's lobby has its overlay. The login's game window
// closes every window opened before it and has every side tab, and it is sent again as they press Play on the welcome screen
// (a phone and a resumed connection have no such screen). So what counts here is the client's side: the packets, in the
// order they are sent.
// Real engine: every plugin loaded, real logins and logouts through the connection, and World ticks.
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
require("./helpers/isolated-plugin-runtime.cjs")("raid-panel-after-login");
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { encodeVarp, encodeWidgetCloseSub, encodeWidgetOpenSub, encodeWidgetSetRoot } = require("../dist/net/protocol/ClientProtocol");
const { PacketSender } = require("../dist/net/packet/PacketSender");
const { World } = require("../dist/game/World");
const { GameConstants } = require("../dist/game/GameConstants");
const Tombs = require("../plugins/minigames/toa/RaidState.TombsOfAmascut");
const TombsParties = require("../plugins/minigames/toa/Parties.TombsOfAmascut");
const TombsShared = require("../plugins/minigames/toa/Shared.TombsOfAmascut");
const Theatre = require("../plugins/minigames/tob/RaidState.TheatreOfBlood");
const TheatreParties = require("../plugins/minigames/tob/Parties.TheatreOfBlood");
const TheatreShared = require("../plugins/minigames/tob/Shared.TheatreOfBlood");
const Archive = require("../plugins/minigames/tfa/RaidState.FracturedArchive");
const ArchiveParties = require("../plugins/minigames/tfa/Parties.FracturedArchive");
const ArchiveShared = require("../plugins/minigames/tfa/Shared.FracturedArchive");
const Chambers = require("../plugins/minigames/cox/RaidState.ChambersOfXeric");
const ChambersParties = require("../plugins/minigames/cox/Parties.ChambersOfXeric");
const ChambersShared = require("../plugins/minigames/cox/Shared.ChambersOfXeric");

/** hud_container_front, where the raids have their panel; the lobbies of the Tombs and the Archive have theirs on overlay_hud. */
const PANEL_SLOT = (161 << 16) | 1;
const OVERLAY_HUD_SLOT = (161 << 16) | 8;
const THEATRE_PANEL = 28;
const TOMBS_PANEL = 481;
const ARCHIVE_PANEL = 974;
const CHAMBERS_POINTS = 513;
const QUIDAMORTEM = { x: 1233, y: 3567 };
const WELCOME_SCREEN = 378;
const PLAY = 72;
/** Side tabs: [slot, interface]. */
const COMBAT = [(161 << 16) | 76, 593];
const INVENTORY = [(161 << 16) | 79, 149];
const WORN_ITEMS = [(161 << 16) | 80, 387];
let core;
let next = 0;

const [SET_ROOT, OPEN_SUB, CLOSE_SUB] = [encodeWidgetSetRoot(0), encodeWidgetOpenSub(0, 0), encodeWidgetCloseSub(0)].map(([opcode]) => opcode);
/** session -> what its client has open: slot -> interface. */
const windows = new WeakMap();
/** session -> its client's root window: the game's, or the welcome screen. */
const roots = new WeakMap();
const noParty = encodeVarp(1740, -1);
const sentNoParty = new WeakSet();
const sendClientPacket = PlayerSession.prototype.sendClientPacket;
PlayerSession.prototype.sendClientPacket = function (frame) {
  if (frame.equals(noParty)) sentNoParty.add(this);
  if (!windows.has(this)) windows.set(this, new Map());
  const open = windows.get(this);
  if (frame[0] === SET_ROOT) {
    roots.set(this, frame.readUInt16BE(1));
    open.clear();
    scripts.delete(this);
  }
  // Two bytes of length follow the opcode of an open.
  if (frame[0] === OPEN_SUB) open.set(frame.readInt32BE(3), frame.readUInt16BE(7));
  if (frame[0] === CLOSE_SUB) open.delete(frame.readInt32BE(1));
  return sendClientPacket.call(this, frame);
};
const opened = ({ player }, slot) => windows.get(player.getSession())?.get(slot) ?? null;
const panelOf = (client) => opened(client, PANEL_SLOT);
const open = (client, tabs) => tabs.filter(([slot, group]) => opened(client, slot) === group).length;

/** session -> the client scripts its client ran with a raid's panel open: the others have nothing to draw on. */
const scripts = new WeakMap();
const sendClientScript = PacketSender.prototype.sendClientScript;
PacketSender.prototype.sendClientScript = function (id, ...args) {
  const session = this.player.getSession();
  const ran = scripts.get(session) ?? [];
  if ([THEATRE_PANEL, TOMBS_PANEL, ARCHIVE_PANEL].includes(windows.get(session)?.get(PANEL_SLOT))) ran.push({ id, args });
  scripts.set(session, ran);
  return sendClientScript.call(this, id, ...args);
};
const drawn = ({ player }, script) => (scripts.get(player.getSession()) ?? []).filter(({ id }) => id === script).map(({ args }) => args);
/** The names the panel has now. */
const namesOf = (client, script) => (drawn(client, script).at(-1) ?? []).filter(Boolean).map((name) => name.toLowerCase());

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  require("./helpers/without-tutorial-island.cjs")();
  core = PM.getCoreApi();
  core.RegionManager.init();
  for (const { x, y } of [TombsShared.LOBBY_RETURN, TheatreShared.OUTSIDE, ArchiveShared.TILE.LOBBY_ARRIVAL, QUIDAMORTEM]) core.RegionManager.loadMapFiles(x, y, true);
  PM.emitServerStartup({});
});

function channel() {
  const listeners = [];
  return {
    kind: "test", remoteAddress: "127.0.0.1", readyState: 1, connected: true,
    isOpen() { return this.readyState === 1; },
    send() { return true; },
    onData() {}, onError() {}, onClose(listener) { listeners.push(listener); },
    close() {
      if (this.readyState !== 1) return;
      this.readyState = 3;
      this.connected = false;
      for (const listener of listeners) listener(1006, "");
    },
    disconnect() { this.close(); },
  };
}

/** Enters the world on the saved character (a new one the first time), past the password. */
function login(name, { phone = false, reconnect = false } = {}) {
  const save = GameConstants.PLAYER_PERSISTENCE.load(name) ?? null;
  const connection = new ClientConnection(channel());
  connection.pending = {
    username: name, credentialName: name, isNewLoginAccount: !save, profile: "main",
    passwordHash: "x", save, loginTokens: null, reconnect,
  };
  connection.enterWorld(phone ? 1 : 0, 0);
  const { player } = connection;
  player.needsPlacement = false;
  return { name, connection, player };
}

const ticks = (n) => { for (let i = 0; i < n; i++) World.process(); };

async function logout(client) {
  client.player.getForcedLogoutTimer().start(0);
  client.player.getSession().getChannel().close();
  for (let i = 0; i < 20 && World.getPlayerByName(client.name); i++) World.process();
  assert.ok(!World.getPlayerByName(client.name), "logged out");
  await GameConstants.PLAYER_PERSISTENCE.flush();
}

async function clients(size, prefix, tile) {
  const party = Array.from({ length: size }, () => {
    const client = login(`${prefix}${next++}`);
    client.player.getSkillManager().setMaxLevels(core.Skill.HITPOINTS, 99, false).setCurrentLevel(core.Skill.HITPOINTS, 99, false);
    client.player.moveTo(new core.Location(tile.x, tile.y, tile.z ?? 0));
    ticks(1);
    return client;
  });
  await new Promise(setImmediate); // a new account's character designer and Ironman choice open after the login
  for (const { player } of party) PM.emitCustomEvent("account:skip-onboarding", { player });
  return party;
}

function endAfter(t, end) {
  t.after(() => {
    for (const player of World.getPlayers()) if (player) { player.getForcedLogoutTimer().start(0); player.requestLogout(); }
    ticks(3);
    end();
  });
}

async function theatre(t, size, room = "MAIDEN") {
  const party = await clients(size, "panelb", TheatreShared.OUTSIDE);
  const group = TheatreParties.create(party[0].player);
  for (const { player } of party.slice(1)) { group.apply(player); group.accept(player); }
  const raid = Theatre.begin(party[0].player);
  endAfter(t, () => raid.dispose());
  raid.buildRoom(room);
  for (const { player } of party) raid.enter(player);
  ticks(8);
  return { raid, party };
}

async function tombs(t, size) {
  const party = await clients(size, "panela", TombsShared.LOBBY_RETURN);
  const lobby = TombsParties.createParty(party[0].player);
  for (const { player } of party.slice(1)) lobby.addPlayer(player);
  const raid = Tombs.begin(party[0].player);
  endAfter(t, () => raid.dispose());
  for (const { player } of party) raid.enterRoom(player, "MAIN_HALL", { leaderOnly: false });
  ticks(8);
  return { raid, party };
}

async function archive(t, size) {
  const party = await clients(size, "panelf", ArchiveShared.TILE.LOBBY_ARRIVAL);
  const group = ArchiveParties.create(party[0].player);
  group.members.push(...party.slice(1).map(({ player }) => player));
  const raid = Archive.begin(party[0].player);
  endAfter(t, () => raid.dispose());
  for (const { player } of party) raid.enter(player);
  ticks(10);
  return { raid, party };
}

async function chambers(t, size) {
  const party = await clients(size, "panelx", QUIDAMORTEM);
  const key = `#panel-${party[0].name}`;
  PM.emitCustomEvent("friends-chat:system-channel", { key, channel: { ownerName: key, channelName: "Raid" } });
  for (const { player } of party) PM.emitCustomEvent("friends-chat:join", { player, owner: key });
  ticks(1);
  const group = ChambersParties.create(party[0].player, { key });
  const raid = group.raid = new Chambers.Raid(group);
  endAfter(t, () => { ChambersParties.disband(group); ticks(6); });
  for (const { player } of party) raid.enter(player);
  until(() => party.every(({ player }) => raid.players.has(player) && raid.map.contains(player.getLocation())));
  raid.start();
  ticks(1);
  return { raid, party };
}

const onWelcomeScreen = ({ player }) => roots.get(player.getSession()) === WELCOME_SCREEN;
/** A returning player's login, up to the welcome screen (it opens after the login itself). */
async function welcomed(client, how) {
  const back = login(client.name, how);
  await new Promise(setImmediate);
  ticks(4);
  assert.equal(onWelcomeScreen(back), !how?.phone && !how?.reconnect, "the welcome screen");
  return back;
}
async function play(client) {
  await client.connection.dispatch([{
    type: "widget_action", widgetId: (WELCOME_SCREEN << 16) | PLAY, groupId: WELCOME_SCREEN, childId: PLAY, buttonNum: 1, slot: -1, itemId: -1,
  }]);
  ticks(4);
  assert.equal(onWelcomeScreen(client), false, "in the game");
}
const placed = ({ player }, { x, y, z = 0 }) => { player.moveTo(new core.Location(x, y, z)); ticks(1); };
async function relog(client, how) {
  await logout(client);
  const back = await welcomed(client, how);
  if (onWelcomeScreen(back)) await play(back);
  return back;
}
const until = (done) => { for (let i = 0; i < 30 && !done(); i++) ticks(1); assert.ok(done()); };

/** The raids with a panel for the party, alike: a party inside, a fight begun with everyone in it, and whether a member is among the dead. */
const RAIDS = [
  {
    name: "Theatre of Blood", panel: THEATRE_PANEL, names: TheatreShared.SCRIPT.HUD_NAMES, outside: TheatreShared.OUTSIDE,
    tabs: [INVENTORY, WORN_ITEMS],
    enter: theatre,
    inside: (raid, { player }) => player.getArea() === raid.area,
    fight(raid, party) {
      raid.buildRoom("VERZIK");
      for (const { player } of party) raid.arrive(player, raid.room);
      raid.room.start();
    },
    dead: (raid, { player }) => raid.member(player).jailed,
    staysAfterWipe: false,
  },
  {
    name: "Tombs of Amascut", panel: TOMBS_PANEL, names: TombsShared.SCRIPT.HUD_PLAYER_NAMES, outside: TombsShared.LOBBY_RETURN,
    tabs: [INVENTORY, WORN_ITEMS],
    enter: tombs,
    inside: (raid, { player }) => player.getArea() === raid.area,
    fight(raid, party) {
      for (const { player } of party) raid.enterRoom(player, "APMEKEN_BOSS", { leaderOnly: false });
      ticks(8);
      raid.room.start();
      for (const client of party) placed(client, raid.room.def.challenge);
    },
    dead: (raid, { player }) => raid.member(player).ghost,
    staysAfterWipe: true,
  },
  {
    name: "The Fractured Archive", panel: ARCHIVE_PANEL, names: ArchiveShared.SCRIPT.HUD_NAMES, outside: ArchiveShared.TILE.LOBBY_ARRIVAL,
    tabs: [INVENTORY, COMBAT],
    enter: archive,
    inside: (raid, { player }) => raid.ownsArea(player.getArea()),
    fight(raid, party) {
      raid.room.start();
      assert.ok(party.every(({ player }) => raid.member(player).fighting));
    },
    dead: (raid, { player }) => raid.member(player).dead === true,
    staysAfterWipe: false,
  },
];

for (const { name, panel, names, outside, tabs, enter, inside, fight, dead, staysAfterWipe } of RAIDS) {
  const tabsOf = (client) => open(client, tabs);

  test(`${name}: a member who logs back in has the panel, with everyone's name on it, and both tabs`, async (t) => {
    const { raid, party: [leader, member] } = await enter(t, 2);
    assert.equal(panelOf(member), panel, "inside, before the logout");
    const back = await relog(member);
    assert.equal(inside(raid, back), true, "back in the raid");
    assert.equal(panelOf(back), panel);
    assert.equal(tabsOf(back), 2);
    for (const client of [leader, back]) assert.deepEqual(namesOf(client, names).sort(), [leader.name, member.name].sort());
  });

  for (const [how, options] of [["on a phone", { phone: true }], ["by a resumed connection", { reconnect: true }]]) {
    test(`${name}: a member back ${how} has the panel too, and in the fight not the tabs`, async (t) => {
      const { raid, party } = await enter(t, 2);
      let back = await relog(party[1], options);
      assert.deepEqual([panelOf(back), tabsOf(back)], [panel, 2]);
      party[1] = back;
      fight(raid, party);
      back = await relog(back, options);
      assert.equal(dead(raid, back), true);
      assert.deepEqual([panelOf(back), tabsOf(back)], [panel, 0]);
    });
  }

  test(`${name}: a wipe while a member is on the welcome screen gives them their tabs, and the panel only inside`, async (t) => {
    const { raid, party } = await enter(t, 2);
    fight(raid, party);
    await logout(party[1]);
    const back = await welcomed(party[1]);
    assert.equal(dead(raid, back), true);
    party[0].player.setHitpoints(0);
    ticks(24);
    await play(back);
    assert.equal(inside(raid, back), staysAfterWipe);
    assert.equal(namesOf(back, names).length > 0, staysAfterWipe);
    assert.equal(tabsOf(back), 2);
  });

  test(`${name}: every member who logs back in has the panel, the leader and a second time too`, async (t) => {
    const { party } = await enter(t, 3);
    for (const index of [0, 2, 2]) {
      party[index] = await relog(party[index]);
      assert.deepEqual(party.map(panelOf), [panel, panel, panel]);
    }
  });

  test(`${name}: a member who logs out in the fight is back among the dead, with the panel and without their tabs`, async (t) => {
    const { raid, party } = await enter(t, 2);
    fight(raid, party);
    const back = await relog(party[1]);
    assert.equal(dead(raid, back), true);
    assert.deepEqual([panelOf(back), tabsOf(back)], [panel, 0]);
  });

  test(`${name}: a dead member who logs back in is still without their tabs, until the party wins`, async (t) => {
    const { raid, party } = await enter(t, 2);
    fight(raid, party);
    party[1].player.setHitpoints(0);
    until(() => dead(raid, party[1]));
    assert.equal(tabsOf(party[1]), 0, "dead, before the logout");
    const back = await relog(party[1]);
    assert.equal(dead(raid, back), true);
    assert.deepEqual([panelOf(back), tabsOf(back)], [panel, 0]);
    raid.room.complete();
    until(() => !dead(raid, back));
    assert.deepEqual([panelOf(back), tabsOf(back)], [panel, 2]);
  });

  test(`${name}: whoever isn't in the raid logs in without its panel`, async (t) => {
    const { raid } = await enter(t, 1);
    const [stranger] = await clients(1, "panelc", outside);
    const back = await relog(stranger);
    assert.equal(inside(raid, back), false);
    assert.deepEqual(namesOf(back, names), []); // Ver Sinhaza has the Theatre's panel too, with nobody's name
    assert.equal(tabsOf(back), 2);
  });
}

test("Theatre of Blood: login without a party sends varp 1740 = -1 (409 t0), a raid rejoin does not", async (t) => {
  const solo = login(`panelb${next++}`);
  assert.ok(sentNoParty.has(solo.player.getSession()));
  await logout(solo);

  const { party: [, member] } = await theatre(t, 2);
  const back = await relog(member);
  assert.ok(Theatre.raidOf(back.player));
  assert.equal(sentNoParty.has(back.player.getSession()), false);
});

for (const crystal of [false, true]) {
  const reason = crystal ? "an Escape Crystal" : "an ended raid";
  test(`Theatre of Blood: login outside after ${reason} sends varp 1740 = -1`, async (t) => {
    // A solo logout ends the raid. Keep a second member inside for the crystal case.
    const { raid, party } = await theatre(t, crystal ? 2 : 1);
    const member = party.at(-1);
    if (crystal) member.player.getInventory().add(new core.Item(TheatreShared.ITEM.ESCAPE_CRYSTAL, 1));
    await logout(member);
    assert.equal(raid.over, !crystal);
    assert.equal(member.player.getAttribute(Theatre.ATTR_LOGOUT).raid, raid.id);
    const { player } = await welcomed(member);
    assert.equal(player.getAttribute(Theatre.ATTR_LOGOUT), null);
    assert.equal(Theatre.raidOf(player), null);
    assert.equal(TheatreParties.partyOf(player), null);
    assert.ok(player.getLocation().equals(TheatreShared.loc(TheatreShared.OUTSIDE)));
    if (crystal) assert.ok(!player.getInventory().contains(TheatreShared.ITEM.ESCAPE_CRYSTAL));
    assert.ok(sentNoParty.has(player.getSession()));
  });
}

test("Theatre of Blood: the return's fade is drawn on the panel, once", async (t) => {
  const { party: [, member] } = await theatre(t, 2);
  const told = (client) => drawn(client, TheatreShared.SCRIPT.FADE).filter((args) => args.includes("You have rejoined your party.")).length;
  const back = await relog(member);
  assert.equal(told(back), 1);
  ticks(20);
  assert.equal(told(back), 1);
});

const JAILED_LINE = "If your party survives the wave, you will respawn.";
const REJOINED_LINE = "You have rejoined your party.";
/** The text of the last fade drawn on the Theatre's panel. */
const fadeText = (client) => drawn(client, TheatreShared.SCRIPT.FADE).at(-1).at(-1);

test("Theatre of Blood: a member back in the jail reads that they respawn if the party survives, and back with the party that they rejoined it", async (t) => {
  const { raid, party } = await theatre(t, 3);
  const { fight, dead } = RAIDS[0];
  fight(raid, party);
  party[1].player.setHitpoints(0);
  until(() => dead(raid, party[1]));
  ticks(1);
  assert.equal(fadeText(party[1]), JAILED_LINE, "a tick after the cell");
  // The one who died and logs out, the one who logs out in the fight, and on a phone, without the welcome screen.
  for (const [index, options] of [[1, {}], [2, {}], [2, { phone: true }]]) {
    party[index] = await relog(party[index], options);
    assert.equal(dead(raid, party[index]), true);
    assert.equal(panelOf(party[index]), THEATRE_PANEL);
    assert.equal(fadeText(party[index]), JAILED_LINE);
    assert.equal(drawn(party[index], TheatreShared.SCRIPT.FADE).some((args) => args.includes(REJOINED_LINE)), false);
  }
  // The party wins while one of them is on the welcome screen: with the party again as they press Play.
  await logout(party[1]);
  party[1] = await welcomed(party[1]);
  assert.equal(dead(raid, party[1]), true);
  raid.room.complete();
  until(() => !dead(raid, party[1]) && !dead(raid, party[2]));
  await play(party[1]);
  party[2] = await relog(party[2]);
  for (const client of [party[1], party[2]]) assert.equal(fadeText(client), REJOINED_LINE);
});

const LOGINS = [["with the welcome screen", {}], ["on a phone", { phone: true }], ["by a resumed connection", { reconnect: true }]];

for (const [how, options] of LOGINS) {
  test(`Chambers of Xeric: a raider who logs back in ${how} has the points overlay, with the raid's points`, async (t) => {
    const { raid, party: [, member] } = await chambers(t, 2);
    assert.equal(panelOf(member), CHAMBERS_POINTS, "inside, before the logout");
    raid.addPoints(member.player, 1234);
    const back = await relog(member, options);
    until(() => raid.players.has(back.player) && raid.map.contains(back.player.getLocation()));
    ticks(4);
    assert.equal(panelOf(back), CHAMBERS_POINTS);
    assert.equal(back.player.getPacketSender().getVarbit(ChambersShared.VARBIT.TOTAL_POINTS), raid.totalPoints);
    raid.leave(back.player);
    ticks(6);
    assert.equal(panelOf(back), null, "gone with the raid");
  });
}

for (const [name, slot, overlay, tile] of [
  ["Ver Sinhaza", PANEL_SLOT, THEATRE_PANEL, TheatreShared.OUTSIDE],
  ["the lobby of the Tombs", OVERLAY_HUD_SLOT, 773, TombsShared.LOBBY_RETURN],
  ["the lobby of the Archive", OVERLAY_HUD_SLOT, 975, ArchiveShared.TILE.LOBBY_ARRIVAL],
]) {
  test(`${name}: whoever logs in there has the party overlay`, async (t) => {
    endAfter(t, () => {});
    let [client] = await clients(1, "panell", tile);
    const has = (when) => {
      assert.equal(opened(client, slot), overlay, when);
      // Ver Sinhaza is dim, by a rectangle drawn on the panel (rsprox 237/01163 t1: a login there).
      if (overlay === THEATRE_PANEL) assert.deepEqual(drawn(client, TheatreShared.SCRIPT.FADE).at(-1), [200, 0, ""], `dim, ${when}`);
    };
    has("before the logout");
    for (const [how, options] of LOGINS) {
      client = await relog(client, options);
      has(how);
    }
    placed(client, { x: 3222, y: 3218 });
    assert.equal(opened(client, slot), null, "and nobody elsewhere");
    client = await relog(client);
    assert.equal(opened(client, slot), null, "nor by logging in there");
  });
}
