// Run after `yarn build`: node --test tests/hardcore-dangerous-deaths.test.cjs
// Which deaths count against a Hardcore, where that is not the same as "lost items on the ground":
// - the Gauntlet, the Theatre of Blood (Entry Mode too), the Tombs of Amascut and the Fractured Archive take the items
//   themselves, and are dangerous (Wiki: The Gauntlet 15401270, Theatre of Blood 15432778, Theatre of Blood/Entry Mode
//   15373668, Tombs of Amascut 15439241, The Fractured Archive 15436280), as is all of The Blood Moon Rises (Wiki 15436903:
//   Hardcore Ironmen lose their status "if they die at any point during the quest"), whose theatre rooms keep the items
//   and whose forest, Wyrd and last Drakan fights call the death off;
// - the Chambers of Xeric, the TzHaar Fight Pit and the Knight Waves are safe (the last costs a Hardcore group a life).
// Lunar Diplomacy's Dream World is in dream-world-restrictions.test.cjs.
// Real engine: every plugin loaded, real logins, World ticks and deaths.
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
require("./helpers/isolated-plugin-runtime.cjs")("hardcore-dangerous-deaths");
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { World } = require("../dist/game/World");
const { GameConstants } = require("../dist/game/GameConstants");
const openDeathScreen = require("./helpers/death-screen.cjs");
const minigame = (file) => require(`../plugins/minigames/${file}`);

const REVOKED = "You have fallen as a Hardcore Ironman, your Hardcore status has been revoked.";
// Seven items of different values: an unskulled death would keep three.
const LOAD = [4151, 1333, 1187, 1127, 1079, 1163, 1201];
let core;
let next = 0;
/** The last `player:died` of each player. */
const died = new Map();

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  loadPluginsWithoutTutorialIsland();
  core = PM.getCoreApi();
  core.RegionManager.init();
  PM.emitServerStartup({});
  PM.createApi("HardcoreDangerousDeathsTest").onCustomEvent("player:died", (event) => { died.set(event.player, event); });
});

/** New characters would start on Tutorial Island, where nobody dies. */
function loadPluginsWithoutTutorialIsland() {
  const WorldDefinition = require("../dist/game/definition/WorldDefinition");
  const read = WorldDefinition.readWorldConfig;
  WorldDefinition.readWorldConfig = (...args) => {
    const world = read(...args) ?? {};
    return { ...world, plugins: { ...(world.plugins ?? {}), TutorialIsland: false } };
  };
  try {
    PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  } finally {
    WorldDefinition.readWorldConfig = read;
  }
}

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

const ticks = (n) => { for (let i = 0; i < n; i++) World.process(); };
const until = (check, what, most = 40) => { for (let i = 0; i < most && !check(); i++) World.process(); assert.ok(check(), what); };

/** A new character of that mode at `at`, carrying the seven items at full health. */
function hardcore(t, at, mode = "hardcore") {
  const name = `danger${next++}`;
  const connection = new ClientConnection(channel());
  connection.pending = {
    username: name, credentialName: name, isNewLoginAccount: true, profile: "main",
    passwordHash: "x", save: null, loginTokens: null, reconnect: false,
  };
  connection.enterWorld(0, 0);
  const { player } = connection;
  player.needsPlacement = false;
  const lines = [];
  const sendMessage = player.sendMessage.bind(player);
  player.sendMessage = (line) => { lines.push(line); return sendMessage(line); };
  player.getSkillManager().setMaxLevels(core.Skill.HITPOINTS, 99, false).setCurrentLevel(core.Skill.HITPOINTS, 99, false);
  PM.emitCustomEvent("gravestones:met-death", { player });
  PM.emitCustomEvent("ironman:set-mode", { player, mode });
  assert.equal(modeOf(player), mode);
  core.RegionManager.loadMapFiles(at[0], at[1], true);
  player.moveTo(new core.Location(...at));
  player.getInventory().resetItems();
  player.getEquipment().resetItems();
  for (const id of LOAD) player.getInventory().adds(id, 1);
  World.process();
  t.after(() => {
    player.getForcedLogoutTimer().start(0);
    player.requestLogout();
    ticks(2);
  });
  return { player, lines };
}

function modeOf(player) {
  const query = { player };
  PM.emitCustomEvent("ironman:mode", query);
  return query.mode;
}

function die({ player }) {
  died.delete(player);
  player.setHitpoints(0);
  until(() => died.has(player), "the death ran");
  ticks(1);
  return died.get(player);
}

/** What the Items Kept on Death screen says here (docs/items-kept-on-death.md, "The message over the items"). */
function screenSays({ player }) {
  const { message } = openDeathScreen(PM, player);
  player.getPacketSender().sendInterfaceRemoval();
  return message;
}
const SAFE_AREA = "You're in a <col=ff0000>safe area</col>.<br>If you die you will keep all the items you brought with you.";

const has = (player) => LOAD.filter((id) => player.getInventory().getAmount(id) === 1).length;
const graveOf = (player) => player.getAttribute("gravestones:grave")?.items?.length ?? 0;

/** Where each is entered from, and what puts the player in its started fight or run. */
const DANGEROUS = {
  "the Gauntlet": { at: [3032, 6125, 1], enter: (_t, { player }) => gauntlet(player, false) },
  "the Corrupted Gauntlet": { at: [3032, 6125, 1], enter: (_t, { player }) => gauntlet(player, true) },
  "the Theatre of Blood": { at: [3663, 3219, 0], enter: (t, { player }) => theatre(t, player, "normal") },
  "the Theatre of Blood's Entry Mode": { at: [3663, 3219, 0], enter: (t, { player }) => theatre(t, player, "entry") },
  "The Blood Moon Rises' theatre rooms": { at: [3663, 3219, 0], enter: bloodMoon },
  "the Tombs of Amascut": { at: [3550, 5280, 0], enter: tombs },
  "the Fractured Archive": { at: [4128, 5559, 0], enter: archive },
  "the Blood Moon Rises' Wyrd fight": { at: [3541, 3257, 0], enter: (_t, who) => bloodMoonFight(who, { stage: 90, step: "4G5OZg" }) },
};

async function gauntlet(player, corrupted) {
  const Run = minigame("gauntlet/RunState.Gauntlet");
  Run.startRun(player, { corrupted });
  for (let i = 0; i < 20 && !Run.runInside(player); i++) {
    await GameConstants.PLAYER_PERSISTENCE.flush(); // entry waits for the carried items' save
    World.process();
  }
  assert.ok(Run.runInside(player), "in the maze");
  ticks(2);
}

function theatre(t, player, mode) {
  const Raid = minigame("tob/RaidState.TheatreOfBlood");
  const party = minigame("tob/Parties.TheatreOfBlood").create(player);
  party.mode = mode;
  const raid = Raid.begin(player);
  raid.enter(player);
  ticks(4);
  raid.room.enterFight(player, { x: player.getLocation().getX(), y: player.getLocation().getY(), face: 0 });
  ticks(1);
  t.after(() => raid.dispose());
}

function bloodMoon(_t, { player }) {
  player.getInventory().adds(22517, 1); // an escape crystal, which the quest asks for
  PM.emitCustomEvent("tob:bmr-start", { player });
  ticks(3);
  assert.ok(player.getPrivateArea?.() ?? player.getArea(), "in the theatre's copy");
}

function tombs(t, { player }) {
  const party = minigame("toa/Parties.TombsOfAmascut").createParty(player);
  const raid = minigame("toa/RaidState.TombsOfAmascut").begin(player);
  raid.enterRoom(player, "SCABARAS_PUZZLE", { leaderOnly: false });
  ticks(4);
  raid.room.start();
  player.moveTo(new core.Location(3550, 5280, 0));
  ticks(1);
  assert.ok(raid.room.inChallenge(player), "on the floor");
  t.after(() => { raid.dispose(); party.disband?.(); });
}

function archive(t, { player }) {
  minigame("tfa/Parties.FracturedArchive").create(player);
  const raid = minigame("tfa/RaidState.FracturedArchive").begin(player);
  raid.enter(player);
  ticks(10);
  raid.room.start();
  raid.member(player).fighting = true;
  t.after(() => raid.dispose());
}

for (const [place, { at, enter }] of Object.entries(DANGEROUS)) {
  test(`a death in ${place} ends Hardcore status`, async (t) => {
    const who = hardcore(t, at);
    await enter(t, who);
    assert.equal(screenSays(who), "", "not called a safe area");
    const event = die(who);
    assert.equal(event.itemsLost, false, "the content takes the items itself");
    assert.equal(modeOf(who.player), "ironman");
    assert.equal(who.lines.filter((line) => line === REVOKED).length, 1);
    assert.equal(graveOf(who.player), 0, "no gravestone");
  });
}

/**
 * The Blood Moon Rises' fights that call a death off and wake the player at a checkpoint (the Wiki, Vampyrium: "with all
 * your items kept"): the quest's stage, what puts the player in, and where they wake, within how many tiles (null: another copy of the forest).
 */
const CALLED_OFF = {
  "the Sotfa Forest": { stage: 50, step: "OD8Uux", wakes: null },
  "the last fight with Lowerniel Drakan": { stage: 100, step: "t7FMNM", wakes: [2507, 7383, 0], within: 2 },
};

function bloodMoonFight({ player }, { stage, step }) {
  const quest = require("../plugins/quests/QuestRuntime").getRegisteredQuests().find((q) => q.key === "the_blood_moon_rises");
  quest.setStage(player, stage);
  if (stage === 50) player.setAttribute("quest.the_blood_moon_rises.blood-hunt",
    { drawbridgeRepaired: true, firstBloodThresholdReached: true, nativeStage: 92 });
  if (stage === 100) { // prepared at the supply chest
    player.setAttribute("quest.the_blood_moon_rises.final-drakan-supplies", true);
    player.getInventory().adds(core.ItemIdentifiers.HALLOWED_FLAIL, 1);
  }
  const before = player.getArea();
  PM.emitCustomEvent("npc-dialogue:action", { player, stepId: step });
  const area = player.getArea();
  assert.ok(area && area !== before, "in the fight's own copy");
  return area;
}

/** Dies there, once, and answers the "player:died" events it sent. */
function calledOff(t, who, fight) {
  const area = bloodMoonFight(who, fight);
  const { player } = who;
  assert.equal(screenSays(who), "", "not called a safe area");
  const emit = PM.emitCustomEvent;
  const events = [];
  const mock = t.mock.method(PM, "emitCustomEvent", (name, event) => {
    if (name === "player:died" && event.player === player) events.push(event);
    return emit.call(PM, name, event);
  });
  // Two killing hits at once, through the hit queue: one death.
  const { HitDamage, HitMask } = core;
  player.getCombat().getHitQueue().addPendingDamage([new HitDamage(60, HitMask.RED), new HitDamage(60, HitMask.RED)]);
  until(() => events.length > 0, "the death was reported");
  const at = player.getLocation();
  ticks(5);
  mock.mock.restore();
  assert.notEqual(player.getArea(), area, "out of the fight");
  if (fight.wakes) {
    const [x, y, z] = fight.wakes;
    assert.ok(at.getZ() === z && Math.max(Math.abs(at.getX() - x), Math.abs(at.getY() - y)) <= fight.within, `woke at ${at.getX()},${at.getY()},${at.getZ()}`);
  }
  assert.equal(player.getHitpoints(), 99, "healed");
  assert.equal(has(player), LOAD.length, "everything is kept");
  assert.equal(graveOf(player), 0, "no gravestone");
  return { events, area };
}

for (const [place, fight] of Object.entries(CALLED_OFF)) {
  test(`a death called off in ${place} ends Hardcore status`, (t) => {
    const who = hardcore(t, [3222, 3218, 0]);
    const { events, area } = calledOff(t, who, fight);
    assert.equal(events.length, 1);
    assert.equal(events[0].area, area, "told with the area they died in");
    assert.equal(modeOf(who.player), "ironman");
    assert.equal(who.lines.filter((line) => line === REVOKED).length, 1);
  });

  test(`a death called off in ${place} costs a Hardcore group one life`, (t) => {
    const record = hardcoreGroup(t);
    calledOff(t, hardcore(t, [3222, 3218, 0], "group-hardcore"), fight);
    assert.equal(record.lives, 1);
  });
}

test("the last Drakan fight wakes the player on every tile live was recorded using", (t) => {
  const recorded = ["2509,7382", "2505,7384", "2509,7383", "2507,7385", "2506,7381"]; // rsprox 239/4272 and 239/4288
  const fight = CALLED_OFF["the last fight with Lowerniel Drakan"], woke = new Set();
  const who = hardcore(t, [3222, 3218, 0]);
  for (let roll = 0; roll < 1; roll += 0.04) {
    bloodMoonFight(who, fight);
    const random = t.mock.method(Math, "random", () => roll);
    PM.emitPlayerBeforeDeath({ player: who.player, preventDeath: false });
    random.mock.restore();
    const at = who.player.getLocation();
    woke.add(`${at.getX()},${at.getY()}`);
  }
  assert.deepEqual(recorded.filter((tile) => !woke.has(tile)), []);
});

test("a death in the Gauntlet costs a Hardcore group a life", async (t) => {
  const record = hardcoreGroup(t);
  const who = hardcore(t, DANGEROUS["the Gauntlet"].at, "group-hardcore");
  await gauntlet(who.player, false);
  die(who);
  assert.equal(record.lives, 1);
});

/** Everyone's group: a formed Hardcore one with two lives. */
function hardcoreGroup(t) {
  const { Common, Store } = require("../plugins/modes/GroupIronman.plugin")._test;
  const record = { groupId: "g", variant: "hardcore", formed: 1, lives: 2 };
  t.mock.method(Common, "groupOf", () => ({ group: { id: "g", ironman: true, members: [] } }));
  t.mock.method(Store, "get", () => record);
  t.mock.method(Store, "update", () => {});
  t.mock.method(Common, "tellGroup", () => {});
  return record;
}

// ---------------------------------------------------------------- safe places

test("a death in the Chambers of Xeric leaves Hardcore status alone", (t) => {
  const who = hardcore(t, [1233, 3567, 0]);
  const { player } = who;
  const Parties = minigame("cox/Parties.ChambersOfXeric");
  const party = Parties.create(player, { key: player.getUsername() });
  const raid = new (minigame("cox/RaidState.ChambersOfXeric").Raid)(party);
  party.raid = raid;
  raid.enter(player);
  until(() => raid.map.contains(player.getLocation()), "in the raid");
  raid.start();
  ticks(1);
  t.after(() => { raid.destroy("empty"); Parties.disband(party); });
  assert.equal(screenSays(who), SAFE_AREA);
  const event = die(who);
  assert.equal(event.itemsLost, false);
  assert.equal(modeOf(player), "hardcore");
  assert.equal(has(player), LOAD.length);
});

test("a death in the Knight Waves leaves a Hardcore Ironman's status alone, and costs a Hardcore group a life", (t) => {
  const Waves = require("../plugins/minigames/knightwaves/Common.KnightWaves");
  t.mock.method(Waves, "kingsRansomComplete", () => true);
  const Room = require("../plugins/minigames/knightwaves/Room.KnightWaves");
  const record = hardcoreGroup(t);
  for (const [mode, lives] of [["hardcore", 2], ["group-hardcore", 1]]) {
    const who = hardcore(t, Waves.OUTSIDE, mode);
    assert.ok(Room.enterRoom(who.player), "in the room");
    assert.equal(screenSays(who), SAFE_AREA);
    const event = die(who);
    assert.equal(event.itemsLost, false);
    assert.equal(modeOf(who.player), mode);
    assert.equal(has(who.player), LOAD.length);
    assert.equal(record.lives, lives);
  }
});

test("a death in the TzHaar Fight Pit leaves Hardcore status alone", (t) => {
  const who = hardcore(t, [2399, 5160, 0]);
  assert.equal(screenSays(who), SAFE_AREA);
  const event = die(who);
  assert.equal(event.itemsLost, false);
  assert.equal(modeOf(who.player), "hardcore");
  assert.equal(has(who.player), LOAD.length);
});

test("an ordinary death ends Hardcore status", (t) => {
  const who = hardcore(t, [3222, 3218, 0]);
  assert.equal(screenSays(who), "");
  const event = die(who);
  assert.equal(event.itemsLost, true);
  assert.equal(modeOf(who.player), "ironman");
  assert.equal(who.lines.filter((line) => line === REVOKED).length, 1);
});
