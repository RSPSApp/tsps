// Run after `yarn build`: node --test tests/hardcore-group-deaths.test.cjs
// The deaths that count against a Hardcore group and on a Hardcore World but not against a Hardcore Ironman, and those
// that count for nobody (Wiki, Hardcore Worlds 15437759 and Group Ironman Mode 15401984: the same two lists; Ironman Mode
// 15430731). One real death in each place, on a Hardcore World, judged by all three.
// And what the Items Kept on Death screen says in each (docs/items-kept-on-death.md, "The message over the items").
// Lunar Diplomacy's Dream World is in dream-world-restrictions.test.cjs.
// Real engine: every plugin loaded, real logins, World ticks and deaths.
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
require("./helpers/isolated-plugin-runtime.cjs")("hardcore-group-deaths");
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { World } = require("../dist/game/World");
const openDeathScreen = require("./helpers/death-screen.cjs");
const plugin = (file) => require(`../plugins/${file}`);

const LISTED = plugin("modes/data/hardcore-group-deaths.json").plugins;
const CHOICE_PENDING = plugin("modes/hardcoreworld/Common.HardcoreWorld").CHOICE_PENDING_ATTRIBUTE;
const LUMBRIDGE = [3222, 3218, 0];
let core;
let api;
let next = 0;
/** The last `player:died` of each player. */
const died = new Map();

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  loadPluginsOnHardcoreWorld();
  core = PM.getCoreApi();
  core.RegionManager.init();
  PM.emitServerStartup({});
  api = PM.createApi("HardcoreGroupDeathsTest");
  api.onCustomEvent("player:died", (event) => { died.set(event.player, event); });
});

/** A Hardcore World without Tutorial Island, where nobody dies. */
function loadPluginsOnHardcoreWorld() {
  const WorldDefinition = require("../dist/game/definition/WorldDefinition");
  const read = WorldDefinition.readWorldConfig;
  WorldDefinition.readWorldConfig = (...args) => {
    const world = read(...args) ?? {};
    return {
      ...world,
      plugins: { ...(world.plugins ?? {}), TutorialIsland: false },
      pluginConfig: { ...(world.pluginConfig ?? {}), "HardcoreWorld:enabled": true },
    };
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

/** A Hardcore World character out of Death's Office, at `at`, at full health with nothing. */
function character(t, at = LUMBRIDGE) {
  const name = `hcdeath${next++}`;
  const connection = new ClientConnection(channel());
  connection.pending = {
    username: name, credentialName: name, isNewLoginAccount: true, profile: "hardcore",
    passwordHash: "x", save: null, loginTokens: null, reconnect: false,
  };
  connection.enterWorld(0, 0);
  const { player } = connection;
  player.needsPlacement = false;
  player.lines = [];
  const sendMessage = player.sendMessage.bind(player);
  player.sendMessage = (line, ...rest) => { player.lines.push(line); return sendMessage(line, ...rest); };
  for (const skill of [core.Skill.HITPOINTS, core.Skill.THIEVING, core.Skill.AGILITY]) {
    player.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevel(skill, 99, false);
  }
  PM.emitCustomEvent("gravestones:met-death", { player });
  ticks(4);
  player.getPacketSender().sendInterfaceRemoval();
  goTo(player, at);
  player.getInventory().resetItems();
  player.getEquipment().resetItems();
  ticks(1);
  t.after(() => {
    player.getForcedLogoutTimer().start(0);
    player.requestLogout();
    ticks(2);
  });
  return player;
}

function goTo(player, at) {
  core.RegionManager.loadMapFiles(at[0], at[1], true);
  player.moveTo(new core.Location(...at));
}

/**
 * Dies, and who counts it: the Hardcore World itself, and as if the player were a Hardcore Ironman and a member of a
 * Hardcore group with two lives. `meanwhile` runs while they fall.
 */
function die(t, player, how = () => player.setHitpoints(0), meanwhile = null) {
  const Ironman = plugin("modes/ironman/Common.Ironman");
  const { Common: Group, Store } = plugin("modes/GroupIronman.plugin")._test;
  const record = { groupId: "g", variant: "hardcore", formed: 1, lives: 2 };
  let fallen = false;
  const as = (Common, mode) => {
    const modeOf = Common.modeOf;
    return t.mock.method(Common, "modeOf", (who) => (who === player ? mode : modeOf(who)));
  };
  const mocks = [
    as(Ironman, "hardcore"), t.mock.method(Ironman, "setMode", () => { fallen = true; }),
    as(Group, Group.modeOfVariant("hardcore")),
    t.mock.method(Group, "groupOf", () => ({ group: { id: "g", ironman: true, members: [] } })),
    t.mock.method(Store, "get", () => record), t.mock.method(Store, "update", () => {}),
    t.mock.method(Group, "tellGroup", () => {}),
  ];
  died.delete(player);
  player.lines.length = 0;
  how();
  for (let i = 0; i < 14; i++) {
    if (i === 2 && meanwhile) {
      assert.ok(player.isDying && !died.has(player), "still falling");
      meanwhile();
    }
    World.process();
  }
  mocks.forEach((mock) => mock.mock.restore());
  const told = player.lines.filter((line) => /was killed by a \d+ damage hit|killed .* with a \d+ damage hit/.test(line)).length;
  return {
    event: died.get(player) ?? null,
    judged: { ironman: fallen, livesLost: 2 - record.lives, world: player.getAttribute(CHOICE_PENDING) === true, told },
  };
}

const COUNTS_FOR_GROUPS = { ironman: false, livesLost: 1, world: true, told: 1 };
const COUNTS_FOR_NOBODY = { ironman: false, livesLost: 0, world: false, told: 0 };
const COUNTS_FOR_ALL = { ironman: true, livesLost: 1, world: true, told: 1 };

const clickObject = (player, objectId) => PM.emitObjectInteraction({
  player, objectId, object: { getId: () => objectId, getLocation: () => player.getLocation() }, clickType: 1,
  option: "Enter", handled: false, location: player.getLocation(), definition: { getName: () => "", getInteractions: () => [] },
});

/** Each place's way in, by the plugin that owns it, as the list names it. */
const PLACES = {
  BarbarianAssault(t) {
    const Match = plugin("minigames/barbarianassault/Match.BarbarianAssault");
    const { ATTACKER, COLLECTOR, DEFENDER, HEALER } = plugin("minigames/barbarianassault/Data.BarbarianAssault").ROLE;
    const team = [ATTACKER, COLLECTOR, DEFENDER, HEALER, ATTACKER].map((role) => [character(t), role]);
    const match = Match.createMatch(api, team, () => {});
    t.after(() => match.finish(false, ""));
    return team[0][0];
  },
  ChambersOfXeric(t) {
    const player = character(t, [1233, 3567, 0]);
    const Parties = plugin("minigames/cox/Parties.ChambersOfXeric");
    const party = Parties.create(player, { key: player.getUsername() });
    const raid = new (plugin("minigames/cox/RaidState.ChambersOfXeric").Raid)(party);
    party.raid = raid;
    raid.enter(player);
    until(() => raid.map.contains(player.getLocation()), "in the raid");
    raid.start();
    t.after(() => { raid.destroy("empty"); Parties.disband(party); });
    return player;
  },
  FishingTrawler(t) {
    const player = character(t);
    const Sea = plugin("minigames/fishingtrawler/Sea.FishingTrawler");
    const voyage = Sea.launch([player]);
    until(() => player.getArea() === Sea.sea.boatArea, "at sea");
    t.after(() => { if (Sea.sea.voyage === voyage) Sea.sea.voyage = null; });
    return player;
  },
  Inferno(t) {
    const player = character(t);
    plugin("minigames/inferno/Run.Inferno").enter(player);
    return player;
  },
  KnightWaves(t) {
    const Waves = plugin("minigames/knightwaves/Common.KnightWaves");
    t.mock.method(Waves, "kingsRansomComplete", () => true);
    const player = character(t, Waves.OUTSIDE);
    assert.ok(plugin("minigames/knightwaves/Room.KnightWaves").enterRoom(player));
    return player;
  },
  MageTrainingArena(t) {
    const { arrive } = plugin("minigames/magetrainingarena/Common.MageTrainingArena").data.graveyard;
    return character(t, Array.isArray(arrive) ? arrive : [arrive.x, arrive.y, arrive.z ?? 0]);
  },
  "Nightmare Zone"(t) {
    const Common = plugin("minigames/nightmarezone/Common.NightmareZone");
    const Dream = plugin("minigames/nightmarezone/Dream.NightmareZone");
    t.mock.method(Common, "unlockedBosses", () => [0, 1, 2, 3, 4]);
    const player = character(t);
    Common.setPreparedDream(player, { mode: "endurance", difficulty: "normal" });
    Common.setCoffer(player, 1000000);
    Dream.start(player);
    until(() => player.getArea()?.pluginName === "Nightmare Zone", "in the dream");
    return player;
  },
  PestControl(t) {
    const { PestControlMatch, BOATS } = plugin("minigames/PestControl.plugin")._test;
    const player = character(t);
    const match = new PestControlMatch(BOATS[0], [player], () => {});
    t.after(() => match.finish?.(false));
    return player;
  },
  TzhaarFightCaves(t) {
    const player = character(t);
    clickObject(player, core.ObjectIdentifiers.CAVE_ENTRANCE_44);
    return player;
  },
  RoguesDen(t) {
    const Run = plugin("minigames/roguesden/Run.RoguesDen");
    const player = character(t);
    player.setAttribute(Run.ACCESS_ATTRIBUTE, true);
    goTo(player, [3056, 4992, 1]);
    until(() => Run.runOf(player), "in the maze");
    return player;
  },
  RandomEvents(t) {
    const player = character(t);
    const tile = player.getLocation().clone();
    plugin("npcs/random-events/Teleports.RandomEvents").begin(
      { player, definition: {}, npc: { getLocation: () => tile } }, { kind: "eviltwin", arrive: { x: 1862, y: 5137, z: 0 }, onStart() {} });
    return player;
  },
  Construction(t) {
    const player = character(t);
    const House = plugin("skills/construction/House.Construction");
    Object.assign(House.houseStateFor(player), { owned: true, location: 1 });
    House.enterHouse(player, false);
    return player;
  },
};

test("every place on the list has its death here", () => {
  assert.deepEqual(Object.keys(PLACES).sort(), [...LISTED].sort());
});

for (const [name, enter] of Object.entries(PLACES)) {
  test(`${name}: a death costs a Hardcore group a life and counts on a Hardcore World, not against a Hardcore Ironman`, (t) => {
    const player = enter(t);
    ticks(2);
    const { event, judged } = die(t, player);
    assert.equal(event?.area?.pluginName, name, "died there");
    assert.deepEqual(judged, COUNTS_FOR_GROUPS);
  });
}

/** How each place lets a player go who is dying in it. A house's rule stops the death itself, with nothing to wait for. */
const ENDS = {
  BarbarianAssault: (player) => player.getAttribute("barbarian-assault:match").finish(true, ""),
  ChambersOfXeric: (player) => {
    const { x, y, z } = plugin("minigames/cox/Shared.ChambersOfXeric").OUTSIDE;
    goTo(player, [x, y, z]);
  },
  FishingTrawler(player) {
    const Sea = plugin("minigames/fishingtrawler/Sea.FishingTrawler");
    Sea.dock(Sea.sea.voyage, [player]);
  },
  Inferno: (player) => plugin("minigames/inferno/Run.Inferno").leave(player),
  KnightWaves: (player) => goTo(player, LUMBRIDGE),
  MageTrainingArena: (player) => goTo(player, LUMBRIDGE),
  "Nightmare Zone": (player) => plugin("minigames/nightmarezone/Dream.NightmareZone").wake({ player }),
  PestControl: (player) => player.getAttribute("pest-control:match").finish(true, ""),
  TzhaarFightCaves: (player) => clickObject(player, core.ObjectIdentifiers.CAVE_ENTRANCE_45),
  RoguesDen: (player) => plugin("minigames/roguesden/Run.RoguesDen").teleportLobby(player),
  RandomEvents(player) {
    const Teleports = plugin("npcs/random-events/Teleports.RandomEvents");
    Teleports.finish(Teleports.sessionOf(player));
  },
};
/** The two where a safe death still leaves a grave. */
const LEAVES_A_GRAVE = ["FishingTrawler", "RandomEvents"];

/** Recorded: Pest Control (rsprox 4030 t29) and a house (2530, 2770, 2843). */
const SAFE_AREA = "You're in a <col=ff0000>safe area</col>.<br>If you die you will keep all the items you brought with you.";
const HOUSE = "You're in a <col=ff0000>player-owned house</col>, which is a <col=ff0000>safe area</col>.<br>If you die you will keep all your items except the items you would lose on leaving the house via the portal.";

for (const [name, enter] of Object.entries(PLACES)) {
  test(`${name}: the Items Kept on Death screen says it is a safe area if a death there takes nothing`, (t) => {
    const player = enter(t);
    ticks(2);
    const { message } = openDeathScreen(PM, player);
    player.getPacketSender().sendInterfaceRemoval();
    const { event } = die(t, player);
    assert.equal(event.area.pluginName, name, "died there");
    assert.equal(event.itemsLost, LEAVES_A_GRAVE.includes(name));
    assert.equal(message, name === "Construction" ? HOUSE : event.itemsLost ? "" : SAFE_AREA);
    goTo(player, LUMBRIDGE);
    ticks(2);
    assert.equal(openDeathScreen(PM, player).message.includes("safe area"), false, "nor outside it");
  });
}

test("every place that can let a dying player go does so here", () => {
  assert.deepEqual([...Object.keys(ENDS), "Construction"].sort(), [...LISTED].sort());
});

for (const [name, end] of Object.entries(ENDS)) {
  test(`${name}: a death that began there is judged as one there, though the player is let go meanwhile`, (t) => {
    const player = PLACES[name](t);
    ticks(2);
    const place = player.getArea();
    const { event, judged } = die(t, player, undefined, () => {
      end(player);
      ticks(1);
      assert.ok(!died.has(player), "still falling");
      assert.ok(player.getArea() !== place, "out of it");
    });
    assert.deepEqual(judged, COUNTS_FOR_GROUPS);
    assert.equal(event.itemsLost, LEAVES_A_GRAVE.includes(name));

    // Only that death: the next, out here, is an ordinary one.
    player.setAttribute(CHOICE_PENDING, false);
    goTo(player, LUMBRIDGE);
    ticks(2);
    assert.deepEqual(die(t, player).judged, COUNTS_FOR_ALL);
  });
}

test("a death that began elsewhere is an ordinary one, though the trawler takes the player aboard meanwhile", (t) => {
  const Sea = plugin("minigames/fishingtrawler/Sea.FishingTrawler");
  const player = character(t);
  const voyage = Sea.launch([player]);
  t.after(() => { if (Sea.sea.voyage === voyage) Sea.sea.voyage = null; });
  const { event, judged } = die(t, player, undefined, () => {
    Sea.arrive(voyage);
    ticks(1);
    assert.ok(!died.has(player) && player.getArea() === Sea.sea.boatArea, "aboard, still falling");
  });
  assert.equal(event.itemsLost, true);
  assert.deepEqual(judged, COUNTS_FOR_ALL);
});

test("a death that began elsewhere is an ordinary one, though a Pest Control game starts meanwhile", (t) => {
  let player;
  const { event, judged } = die(t, player = character(t), undefined, () => {
    const { PestControlMatch, BOATS } = plugin("minigames/PestControl.plugin")._test;
    const match = new PestControlMatch(BOATS[0], [player], () => {});
    t.after(() => match.finish?.(false));
  });
  assert.equal(event.itemsLost, true);
  assert.deepEqual(judged, COUNTS_FOR_ALL);
});

test("a connection lost while dying in a dream changes nothing", (t) => {
  const player = PLACES["Nightmare Zone"](t);
  ticks(2);
  const { event, judged } = die(t, player, undefined, () => {
    PM.emitPlayerDisconnect({ player });
    World.getRemovePlayerQueue().push(player);
  });
  assert.equal(event.itemsLost, false);
  assert.deepEqual(judged, COUNTS_FOR_GROUPS);
});

// ---------------------------------------------------------------- Koschei (The Fremennik Trials, Wiki 15437795)

const TRIALS = "quest.fremennik_trials.trials";
const WARRIOR = 5;
const FORMS = [3897, 3898, 3899, 3900];
const koscheiOf = (player) => [...World.getNpcs()].find((npc) => npc?.isRegistered() && FORMS.includes(npc.getId()) && npc.getOwner?.() === player);

function koschei(t) {
  const player = character(t);
  const quest = plugin("quests/QuestRuntime").getRegisteredQuests().findLast((entry) => entry.key === "fremennik_trials");
  quest.setStage(player, 2);
  player.setAttribute(TRIALS, 1 << (WARRIOR * 3));
  goTo(player, [2664, 10093, 2]);
  until(() => koscheiOf(player), "Koschei came", 80);
  return player;
}

test("Koschei's first three forms: a death counts as in those places", (t) => {
  const player = koschei(t);
  const healths = [];
  PM.createApi("KoscheiDeathTest").onCustomEvent("player:died", (event) => { if (event.player === player) healths.push(player.getHitpoints()); });
  assert.deepEqual(die(t, player).judged, COUNTS_FOR_GROUPS);
  assert.deepEqual(healths, [player.getSkillManager().getMaxLevel(core.Skill.HITPOINTS)], "healed by then: the character may be saved with it");
  assert.equal((player.getAttribute(TRIALS) >>> (WARRIOR * 3)) & 7, 1, "the trial stays started");
});

// ---------------------------------------------------------------- the safe places the lists name

test("Koschei's fourth form, where the trial is passed at no hitpoints, counts for nobody", (t) => {
  const player = koschei(t);
  const npc = koscheiOf(player);
  for (let form = 0; form < 3; form++) {
    npc.setHitpoints(0);
    ticks(3);
    player.getPacketSender().sendInterfaceRemoval();
    player.getDialogueManager().reset();
    ticks(3);
  }
  assert.equal(npc.getId(), FORMS[3], "his last form");
  const { event, judged } = die(t, player);
  assert.equal(event, null);
  assert.deepEqual(judged, COUNTS_FOR_NOBODY);
});

test("the elite diaries' resurrections, in the Fight Cave and at Zulrah, count for nobody; the next death does", (t) => {
  api.onCustomEvent("diary:is-complete", (request) => { request.complete ||= request.player.eliteDiaries === true; });
  const cave = PLACES.TzhaarFightCaves(t);
  cave.eliteDiaries = true;
  const first = die(t, cave);
  assert.equal(first.event, null);
  assert.deepEqual(first.judged, COUNTS_FOR_NOBODY);
  assert.equal(cave.getArea()?.pluginName, "TzhaarFightCaves", "the run goes on");
  assert.deepEqual(die(t, cave).judged, COUNTS_FOR_GROUPS);

  const zulrah = character(t);
  zulrah.eliteDiaries = true;
  zulrah.setAttribute("zulrah:logged-in-on", Math.floor(Date.now() / 86400000));
  const Fight = plugin("bosses/zulrah/Fight.Zulrah");
  const fight = Fight.start(zulrah);
  t.after(() => fight.end());
  until(() => ["fight", "won"].includes(fight.stage), "Zulrah is up", 60);
  assert.deepEqual(die(t, zulrah).judged, COUNTS_FOR_NOBODY);
  assert.ok(Fight.fightOf(zulrah) === fight, "the fight goes on");
  assert.deepEqual(die(t, zulrah).judged, COUNTS_FOR_ALL);
});

test("the TzHaar Fight Pit counts for nobody", (t) => {
  const { event, judged } = die(t, character(t, [2399, 5160, 0]));
  assert.equal(event.itemsLost, false);
  assert.deepEqual(judged, COUNTS_FOR_NOBODY);
});

test("an ordinary death counts for all three", (t) => {
  assert.deepEqual(die(t, character(t)).judged, COUNTS_FOR_ALL);
});
