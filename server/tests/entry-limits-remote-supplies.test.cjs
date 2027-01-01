// Run after `npx tsc --build`: node --test tests/entry-limits-remote-supplies.test.cjs
//
// Places that limit what a player brings in keep that limit inside: the Grand Exchange, its
// Collection Box, ::shops and presets stay shut there and open again outside. Real plugins, cache,
// Player and commands.
require("./helpers/with-hub-plugins.cjs")("interface/TeleportInterface", "interface/CustomShops", "events/SeasonalRares");
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const GE = 465;
const GE_COLLECT = 402;
const OUTSIDE = [3165, 3487, 0];
const MOS = [3811, 3021, 0];

before(() => h.setup([
  [3165, 3487], [2834, 3335], [2822, 9774], [3050, 4976], [3811, 3021], [3800, 2970], [2400, 9520], [2425, 9520],
  [2400, 3100], [2442, 3090], [2671, 10098], [2634, 3662], [2555, 9844], [3191, 9758], [2526, 9809],
  [3048, 3235], [2938, 3421], [2808, 3354], [3139, 3631],
]));
after(() => h.teardown());

const command = (f, name) => h.PM.emitCommand({ player: f.player, command: name, raw: name, base: name, parts: [name], handled: false });

/** Which of the four open where the player stands. */
function opens(f) {
  const { player } = f;
  const open = [];
  const clear = () => {
    player.getPacketSender().sendInterfaceRemoval();
    player.needsPlacement = false;
  };
  clear();
  command(f, "ge");
  if (player.getInterfaceId() === GE) open.push("exchange");
  clear();
  command(f, "gecollect");
  if (player.getInterfaceId() === GE_COLLECT) open.push("collection box");
  clear();
  // This world's shops all belong to PvP mode, so past the refusal there are none to list.
  f.messages.length = 0;
  command(f, "shops");
  if (f.messages.some(({ text }) => text === "No custom shops are available.")) open.push("shops");
  clear();
  const presets = { player, allow: true, message: null };
  h.PM.emitCustomEvent("presets:can-use", presets);
  if (presets.allow) open.push("presets");
  return open;
}

const ALL = ["exchange", "collection box", "shops", "presets"];

/** ::rares as the real command: whether it is refused with the claim line (a place with no area of its own is only refused by the helper). */
function raresRefused(f) {
  f.messages.length = 0;
  command(f, "rares");
  return f.messages.some(({ text }) => text === "You can't claim a seasonal rare right now.");
}

function visitor(t, at) {
  const f = h.actor(t, { at: OUTSIDE, done: [], items: [] });
  h.tick(f);
  assert.deepEqual(opens(f), ALL, "outside");
  if (at) place(f, at);
  return f;
}

function place(f, at) {
  f.player.moveTo(new h.core.Location(...at));
  h.tick(f);
  f.player.needsPlacement = false;
}

for (const [where, at] of [
  ["Entrana", [2834, 3335, 0]],
  ["the ship at Entrana's dock", [2834, 3331, 1]],
  ["Entrana's dungeon", [2822, 9774, 0]],
  ["Glarial's tomb", [2555, 9844, 0]],
  ["Koschei's arena", [2671, 10098, 2]],
  ["the Seer's house", [2634, 3662, 0]],
]) {
  test(`${where}: all four stay shut inside and open outside`, (t) => {
    const f = visitor(t, at);
    assert.deepEqual(opens(f), []);
    assert.equal(raresRefused(f), true, "::rares inside");
    place(f, OUTSIDE);
    assert.deepEqual(opens(f), ALL);
    assert.equal(raresRefused(f), false, "::rares outside");
  });
}

test("the Rogues' Den maze: shut during a run, open in the lobby", (t) => {
  const Run = require("../plugins/minigames/roguesden/Run.RoguesDen");
  const f = visitor(t, [3050, 4976, 1]);
  assert.deepEqual(opens(f), ALL, "the lobby");
  Run.start(f.player);
  assert.equal(Run.runOf(f.player) !== null, true);
  assert.deepEqual(opens(f), []);
});

test("Pete Kayer's challenges: shut in the arena, open again after it", (t) => {
  const Common = require("../plugins/minigames/petekayer/Common.PeteKayer");
  const Session = require("../plugins/minigames/petekayer/Session.PeteKayer");
  const Combo = require("../plugins/minigames/petekayer/Combo.PeteKayer");
  const f = visitor(t);
  t.after(() => Session.end(f.player));
  Session.start(f.player, Common.row(Combo.NAME), Combo.begin);
  assert.deepEqual(opens(f), []);
  assert.equal(raresRefused(f), true);
  Session.end(f.player);
  place(f, OUTSIDE);
  assert.deepEqual(opens(f), ALL);
});

test("Trouble Brewing: shut in the waiting room and the round, open in the lobby", (t) => {
  const Lobby = require("../plugins/minigames/troublebrewing/Lobby.TroubleBrewing");
  const Game = require("../plugins/minigames/troublebrewing/Game.TroubleBrewing");
  const players = ["red", "blue"].map((team) => [team, visitor(t, MOS)]);
  for (const [team, f] of players) {
    assert.deepEqual(opens(f), ALL, "the lobby");
    Lobby.queues[team].add(f.player);
    assert.deepEqual(opens(f), [], "waiting");
  }
  Lobby.start();
  for (const [, f] of players) {
    f.player.needsPlacement = false;
    assert.equal(Boolean(Game.gameOf(f.player)) && !Lobby.inQueue(f.player), true);
    assert.deepEqual(opens(f), [], "the round");
  }
  const [, left] = players[0];
  Game.gameOf(left.player).left(left.player);
  place(left, OUTSIDE);
  assert.deepEqual(opens(left), ALL);
});

test("Castle Wars: shut from the waiting room on, open in the lobby", (t) => {
  const f = visitor(t, [2442, 3090, 0]);
  assert.deepEqual(opens(f), ALL, "the lobby");
  place(f, [2380, 9488, 0]);
  assert.deepEqual(opens(f), [], "the waiting room");
  place(f, OUTSIDE);
  assert.deepEqual(opens(f), ALL);
});

test("the Champions' Challenge: shut in a champion's arena, open in the Guild basement", (t) => {
  const Gallery = require("../plugins/minigames/championschallenge/Gallery.ChampionsChallenge");
  const { DATA } = require("../plugins/minigames/championschallenge/Common.ChampionsChallenge");
  const f = visitor(t, [3191, 3362, 0]);
  Gallery.climbDownTrapdoor({ player: f.player, objectId: DATA.locs.trapdoorOpen });
  h.ticks(f, 3);
  f.player.needsPlacement = false;
  const session = Gallery.sessionOf(f.player);
  assert.equal(session !== null, true, "the basement");
  assert.deepEqual(opens(f), ALL, "the basement");
  session.challenge = DATA.champions[0];
  f.player.moveTo(session.tile(DATA.tiles.arenaSide));
  f.player.needsPlacement = false;
  assert.equal(session.inArena(f.player.getLocation()), true);
  assert.deepEqual(opens(f), []);
  session.challenge = null;
  assert.deepEqual(opens(f), ALL, "the fight is over");
});

test("spectating the Theatre of Blood or the Fractured Archive: shut while watching", (t) => {
  const Theatre = require("../plugins/minigames/tob/RaidState.TheatreOfBlood");
  const Archive = require("../plugins/minigames/tfa/RaidState.FracturedArchive");
  const f = visitor(t);
  const key = {};
  Theatre.raids.set(key, { spectators: new Set([f.player]) });
  try {
    assert.deepEqual(opens(f), []);
  } finally {
    Theatre.raids.delete(key);
  }
  assert.deepEqual(opens(f), ALL);
  const watching = t.mock.method(Archive, "watchedBy", () => ({}));
  assert.deepEqual(opens(f), []);
  watching.mock.restore();
  assert.deepEqual(opens(f), ALL);
});

// The way to Entrana counts as Entrana from the moment the monks' search passes: a boat, a balloon flight or a
// teleport that is still going keeps all four shut, and one that ends anywhere else lets go of the player.
const PORT_SARIM = [3048, 3236, 0];
const SHIP_MONK = 1165;

function monkOption(label) {
  const actions = h.core.NpcDefinition.forId(SHIP_MONK).getActions();
  return actions.findIndex((action) => action && action.toLowerCase() === label) + 1;
}

async function takeBoat(f) {
  const monk = h.spawn(f, SHIP_MONK, [PORT_SARIM[0] - 1, PORT_SARIM[1], 0]);
  await f.connection.dispatch([{ type: "npc_option", index: monk.getIndex(), clickType: monkOption("take-boat") }]);
}

/** Observe availability on each of the next `count` ticks. */
function sample(f, count, observe = opens) {
  const seen = [];
  for (let i = 0; i < count; i++) {
    h.tick(f);
    seen.push(JSON.stringify(observe(f)));
  }
  return seen;
}

test("Entrana by boat: shut from the search to the landing, and on the way back", async (t) => {
  const f = visitor(t, PORT_SARIM);
  assert.deepEqual(opens(f), ALL, "Port Sarim's dock before boarding");
  await takeBoat(f);
  const sailing = sample(f, 16);
  assert.equal(sailing.every((state) => state === "[]"), true, `every tick of the crossing: ${[...new Set(sailing)]}`);
  assert.equal(f.player.getLocation().getY() >= 3320, true, "landed on Entrana");
  assert.deepEqual(opens(f), [], "at the dock");
  // Back by the island's monk: the player leaves the island's rule behind at Port Sarim.
  place(f, PORT_SARIM);
  assert.deepEqual(opens(f), ALL, "back at Port Sarim");
});

test("Entrana by boat: carrying a weapon, the monk refuses and nothing is shut", async (t) => {
  const f = visitor(t, PORT_SARIM);
  f.player.getInventory().add(new h.core.Item(h.core.ItemIdentifiers.RUNE_SCIMITAR, 1), false);
  await takeBoat(f);
  const seen = sample(f, 8);
  assert.equal(seen.every((state) => state === JSON.stringify(ALL)), true, [...new Set(seen)].join());
  assert.equal(f.player.getLocation().getY() < 3300, true, "still ashore");
});

test("Entrana by boat: logging out mid-sail lands on the island, and a death at sea lets go", async (t) => {
  const f = visitor(t, PORT_SARIM);
  await takeBoat(f);
  sample(f, 4);
  assert.deepEqual(opens(f), [], "at sea");
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  assert.equal(f.player.getLocation().getY() >= 3320, true, "the save is on the island");
  h.PM.emitPlayerLogin?.({ player: f.player });
  place(f, OUTSIDE);
  assert.deepEqual(opens(f), ALL, "relogged and away from the island");

  const g = visitor(t, PORT_SARIM);
  await takeBoat(g);
  sample(g, 4);
  g.player.setHitpoints(0);
  sample(g, 14);
  place(g, OUTSIDE);
  assert.deepEqual(opens(g), ALL, "after a death");
});

async function teleportTo(f, key) {
  const Destinations = require("../plugins/interface/teleportinterface/Destinations.TeleportInterface");
  const Layout = require("../plugins/interface/teleportinterface/Layout.TeleportInterface");
  command(f, "teleports");
  const widgetId = Layout.uid(Layout.COMPONENT.ROW_LABEL_START);
  h.PM.emitInterfaceActionClick({
    player: f.player, buttonId: widgetId, action: 2, opId: 2, slot: Destinations.byKey(key).id, groupId: widgetId >>> 16, childId: widgetId & 0xffff, handled: false,
  });
}

test("Entrana by the teleport list: shut from the choice to the landing", async (t) => {
  const f = visitor(t, OUTSIDE);
  await teleportTo(f, "port-entrana");
  assert.equal(f.player.isTeleportingReturn(), true, "the teleport started");
  const seen = sample(f, 10);
  assert.equal(seen.every((state) => state === "[]"), true, [...new Set(seen)].join());
  assert.equal(f.player.getLocation().getY() >= 3320, true, "landed on Entrana");
});

test("Entrana by the teleport list: carrying a weapon it never starts, and a stopped teleport lets go", async (t) => {
  const f = visitor(t, OUTSIDE);
  f.player.getInventory().add(new h.core.Item(h.core.ItemIdentifiers.RUNE_SCIMITAR, 1), false);
  await teleportTo(f, "port-entrana");
  assert.equal(f.player.isTeleportingReturn(), false);
  assert.deepEqual(opens(f), ALL);
  const g = visitor(t, OUTSIDE);
  await teleportTo(g, "port-entrana");
  assert.equal(g.player.isTeleportingReturn(), true);
  assert.deepEqual(opens(g), [], "bound");
  h.core.TaskManager.cancelTasks(g.player);
  g.player.setTeleporting(false);
  assert.deepEqual(opens(g), ALL, "the teleport was cut short");
});

/** Ask the entry policy directly while the flight owns its map. */
function permittedDuringFlight(f) {
  const ask = (event) => {
    const request = { player: f.player, allow: true, message: null };
    h.PM.emitCustomEvent(event, request);
    return request.allow;
  };
  const permitted = [];
  if (ask("grand-exchange:can-open")) permitted.push("exchange", "collection box");
  if (ask("custom-shops:can-open")) permitted.push("shops");
  if (ask("presets:can-use")) permitted.push("presets");
  return permitted;
}

function assertCommandsHeldDuringFlight(f) {
  const sender = f.player.getPacketSender();
  const mainModal = (161 << 16) | 16;
  const map = sender.getSubInterfaceAt(mainModal);
  const group = h.core.CacheDefinitions.getInterfaceId("zep_balloon_map");
  assert.equal(map?.groupId, group, "the flight map is mounted");
  assert.equal(f.player.getInterfaceId(), group);
  for (const name of ["ge", "gecollect", "shops", "presets"]) {
    const messageCount = f.messages.length;
    assert.equal(command(f, name), true, name);
    assert.equal(f.player.getInterfaceId(), group, name);
    assert.ok(sender.getSubInterfaceAt(mainModal) === map, name + " leaves the original map mounted");
    assert.equal(f.messages.length, messageCount, name + " is held before its handler");
  }
}

async function balloonTo(f, button) {
  const Common = require("../plugins/world/balloontransport/Common.BalloonTransport");
  const action = { player: f.player, startedOn: f.player.getLocation().clone(), action: "open_interface", target: "Balloon transport system", handled: false, end: false };
  h.PM.emitCustomEvent("npc-dialogue:action", action);
  h.core.TaskManager.process();
  const widgetId = h.core.CacheDefinitions.getComponentId(button);
  await f.connection.dispatch([{ type: "widget_action", widgetId, groupId: widgetId >>> 16, childId: widgetId & 0xffff, slot: -1, buttonNum: 1 }]);
  f.connection.processTurnPackets();
  // The first trip's search: its line, then the "You are quickly searched." box.
  for (let box = 0; box < 2 && f.player.getPacketSender().getChatboxGroupId() === 229; box++) {
    await f.connection.dispatch([{ type: "dialogue_continue", widgetId: (229 << 16) | 4, childIndex: -1 }]);
    f.connection.processTurnPackets();
  }
  return Common;
}

function balloonVisitor(t) {
  const f = h.actor(t, { at: [2938, 3421, 0], done: ["enlightened_journey"], items: [] });
  f.player.getInventory().add(new h.core.Item(require("../plugins/world/balloontransport/Common.BalloonTransport").ids.objs.logs, 1), false);
  f.player.getSkillManager().setMaxLevels(h.core.Skill.FIREMAKING, 20, false).setExperiences(h.core.Skill.FIREMAKING, h.core.SkillManager.getExperienceForLevel(20), false)
    .setCurrentLevel(h.core.Skill.FIREMAKING, 20, false);
  h.tick(f);
  return f;
}

test("Entrana by balloon: shut from the search to the landing, and let go when the flight is called off", async (t) => {
  const Travel = require("../plugins/world/balloontransport/Travel.BalloonTransport");
  const f = balloonVisitor(t);
  assert.deepEqual(opens(f), ALL, "at the Falador station");
  await balloonTo(f, "zep_balloon_map:btn_ent");
  assert.equal(Travel.flying(f.player), true, "the flight started");
  const seen = sample(f, 12, permittedDuringFlight);
  assert.equal(seen.every((state) => state === "[]"), true, [...new Set(seen)].join());
  assert.equal(Travel.flying(f.player), false, "landed");
  assert.equal(f.player.getLocation().getY() < 3400 && f.player.getLocation().getX() < 2900, true, "on Entrana");

  assert.deepEqual(opens(f), [], "at the destination");

  // Contraband acquired during the flight cancels it, leaving the player at the station.
  const g = balloonVisitor(t);
  await balloonTo(g, "zep_balloon_map:btn_ent");
  assert.equal(Travel.flying(g.player), true);
  assert.deepEqual(permittedDuringFlight(g), [], "in flight");
  g.player.getInventory().add(new h.core.Item(h.core.ItemIdentifiers.RUNE_SCIMITAR, 1), false);
  h.ticks(g, 14);
  assert.equal(Travel.flying(g.player), false, "called off");
  assert.equal(g.player.getLocation().getY() > 3400, true, "still at the station");
  assert.deepEqual(opens(g), ALL, "nobody stays refused");
});

test("Entrana by balloon: closing the flight map refunds the fare and releases entry restrictions", async (t) => {
  const Travel = require("../plugins/world/balloontransport/Travel.BalloonTransport");
  const f = balloonVisitor(t);
  const { player } = f;
  const start = player.getLocation().clone();
  const logId = h.core.ItemIdentifiers.LOGS;
  const logs = player.getInventory().getAmount(logId);

  await balloonTo(f, "zep_balloon_map:btn_ent");
  assert.equal(Travel.flying(player), true);
  assert.equal(player.getInventory().getAmount(logId), logs - 1);
  assert.deepEqual(permittedDuringFlight(f), []);

  player.getPacketSender().sendInterfaceRemoval();
  h.tick(f);

  assert.equal(Travel.flying(player), false);
  assert.ok(player.getLocation().equals(start));
  assert.equal(player.getInventory().getAmount(logId), logs);
  assert.deepEqual(opens(f), ALL);
});

test("a later trip elsewhere is its own: nothing is shut when Entrana was reached and left without asking", async (t) => {
  const pass = (f, count) => {
    for (let i = 0; i < count; i++) h.tick(f);
    f.player.needsPlacement = false;
  };
  const Common = require("../plugins/world/ferries/Common.Ferries");
  const Voyages = require("../plugins/world/ferries/Voyages.Ferries");
  const Travel = require("../plugins/world/balloontransport/Travel.BalloonTransport");
  const sailor = visitor(t, PORT_SARIM);
  await takeBoat(sailor);
  pass(sailor, 20);
  assert.equal(sailor.player.getLocation().getY() >= 3320, true, "landed on Entrana");
  place(sailor, PORT_SARIM);
  assert.equal(Voyages.travel(sailor.player, "barnaby-ardougne"), true);
  assert.equal(Common.travelling(sailor.player), true);
  assert.deepEqual(opens(sailor), ALL, "another boat");

  const caster = visitor(t, OUTSIDE);
  await teleportTo(caster, "port-entrana");
  pass(caster, 12);
  assert.equal(caster.player.getLocation().getX(), 2878, "landed on Entrana");
  place(caster, OUTSIDE);
  await teleportTo(caster, "standard-varrock");
  assert.equal(caster.player.isTeleportingReturn(), true);
  // Any teleport keeps the windows and commands shut; presets show whether the place still does.
  assert.deepEqual(opens(caster), ["presets"], "another teleport");

  const flyer = balloonVisitor(t);
  await balloonTo(flyer, "zep_balloon_map:btn_ent");
  pass(flyer, 14);
  assert.equal(flyer.player.getLocation().getX() < 2880, true, "landed on Entrana");
  const Data = require("../plugins/world/balloontransport/Common.BalloonTransport");
  flyer.player.moveTo(new h.core.Location(2938, 3421, 0));
  pass(flyer, 1);
  flyer.player.getInventory().add(new h.core.Item(Data.ids.objs.logs, 1), false);
  Data.openRoute(flyer.player, Data.data.stations.find((s) => s.key !== "entrana" && s.log === "logs") ?? Data.data.stations[0]);
  const other = Data.data.stations.find((s) => s.key !== "entrana" && Data.opened(flyer.player, s)) ;
  flyer.player.getInventory().add(new h.core.Item(Data.ids.objs[other.log], 1), false);
  assert.equal(Travel.fly(flyer.player, other, 1), true);
  assert.equal(Travel.flying(flyer.player), true);
  assert.deepEqual(permittedDuringFlight(flyer), ALL, "the later flight has no Entrana restriction");
  assertCommandsHeldDuringFlight(flyer);
});
