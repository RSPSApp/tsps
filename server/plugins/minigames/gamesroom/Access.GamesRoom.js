let api;
let core;
let rank;
const { GAMES } = require('./Games.GamesRoom');
const EXPERIENCED_RANK = 1500;

// Current Wiki: experienced rooms require 1500 in the corresponding game.
// The room rectangles and castle/basement endpoints are corroborated by the
// pinned LostCity stairs.rs2 and this project's transport data. The active cache
// confirms the stairs at both ends. Deterministic existing transport landings
// are used; historical randomized landing offsets are not live-capture evidence.
// https://oldschool.runescape.wiki/w/Burthorpe_Games_Room
// https://github.com/LostCityRS/Content/blob/65b754f768b79b941b21b2a1eb3b0d1ecae3cdfe/scripts/ladders%2Bstairs/scripts/stairs.rs2
function at(object, x, y, z) {
  const location = object?.getLocation();
  return location && location.getX() === x && location.getY() === y && location.getZ() === z;
}

function named(object, name) {
  return object?.getId() === core.CacheDefinitions.getLocId(name);
}

/** This warning's name in "item:drop-warning"'s `answered`. */
const DROP_WARNING = "games-room-drop";
const DROP_QUESTION = "Are you sure you want to put that down? If you start playing a boardgame, you may not get back to retrieve it.";
const DROP_BOX_WIDTH = 470;
/**
 * Players who have put something down in the Games Room; their later drops ask nothing until
 * they teleport out of the Games Room or go south of Burthorpe Castle's walls (Wiki, Burthorpe
 * Games Room). Climbing the stairs to the castle ground floor keeps the exemption.
 */
const putDown = new WeakSet();
/** South of this row on the ground floor is outside Burthorpe Castle's south wall. */
const CASTLE_SOUTH_WALL_Y = 3555;

function atGamesRoom(location) {
  return !!location && [0, 1].includes(location.getZ())
    && location.getX() >= 2176 && location.getX() <= 2239
    && location.getY() >= 4928 && location.getY() <= 4991;
}

function inGamesRoom(player) {
  return atGamesRoom(player.getLocation());
}

function southOfCastle(location) {
  return !!location && location.getZ() === 0
    && location.getX() >= 2880 && location.getX() <= 2920
    && location.getY() < CASTLE_SOUTH_WALL_Y;
}

/** Teleporting out of the Games Room forgets the yes; landing inside it keeps it. */
function teleported({ player, to }) {
  if (player && putDown.has(player) && !atGamesRoom(to)) putDown.delete(player);
}

/** Walking south of the castle walls forgets the yes. */
function locationChanged({ player, location }) {
  if (player && putDown.has(player) && southOfCastle(location)) putDown.delete(player);
}

/**
 * Dropping an item in the Games Room asks first (Wiki: "Are you sure you want to put that
 * down? If you start playing a boardgame, you may not get back to retrieve it."), until the
 * player puts something down; declining keeps the item and the next drop asks again.
 */
function dropWarning(request) {
  const { player } = request ?? {};
  if (!player || request.warned || request.answered?.includes(DROP_WARNING)) return;
  if (!inGamesRoom(player) || putDown.has(player)) return;
  request.warned = true;
  const { ChatTextLayout, DialogueChainBuilder, OptionDialogue, StatementDialogue } = core;
  const text = ChatTextLayout.colouredLines(DROP_QUESTION, DROP_BOX_WIDTH, ChatTextLayout.FONT_ID).join("<br>");
  const dialogue = {};
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
    new StatementDialogue(0, text),
    new OptionDialogue(1, {
      executeOption(option) {
        player.getPacketSender().closeChatboxFor(dialogue);
        if (Number(option) !== 1 || !inGamesRoom(player)) return;
        putDown.add(player);
        request.proceed(DROP_WARNING);
      },
    }, "Put it down.", "Don't put it down.").setTitle("Select an option"),
  ), dialogue);
}

function forget({ player }) {
  if (player) putDown.delete(player);
}

function refuse(event, game, action) {
  if (rank(event.player, game) >= EXPERIENCED_RANK) return false;
  event.handled = true;
  const title = GAMES[game].title;
  event.player.getPacketSender().sendMessage(`You need a ${title} rank of at least 1500 to ${action}.`);
  return true;
}

function climb(event) {
  if (event.handled || !event.object || !event.player) return;
  const object = event.object;
  if (named(object, 'board_game_stairs_grey_all') && at(object, 2899, 3566, 0)) {
    event.handled = true;
    api.emitCustomEvent('ladders:climbDown', { player: event.player, destination: new core.Location(2205, 4933, 1) });
    return;
  }
  if (named(object, 'board_game_stairs_grey_base2') && at(object, 2205, 4935, 1)) {
    event.handled = true;
    api.emitCustomEvent('ladders:climbUp', { player: event.player, destination: new core.Location(2899, 3564, 0) });
    return;
  }
  if (named(object, 'boardgames_draughts_ladderup_experienced') && at(object, 2199, 4936, 0)) {
    refuse(event, 'draughts', 'climb this ladder');
  } else if (named(object, 'boardgames_runelink_ladderup_experienced') && at(object, 2216, 4936, 0)) {
    refuse(event, 'runelink', 'climb this ladder');
  } else if (named(object, 'boardgames_runeversi_ladderup_experienced') && at(object, 2231, 4951, 0)) {
    refuse(event, 'runeversi', 'climb this ladder');
  } else if (named(object, 'boardgames_runesquares_ladderup_experienced') && at(object, 2184, 4951, 0)) {
    refuse(event, 'runesquares', 'climb this ladder');
  }
}

function door(event) {
  if (event.handled || !event.object || !event.player) return;
  const object = event.object;
  // The west RuneSquares room opens east, rather than north like Draughts.
  if (named(object, 'boardgames_runesquares_door_experienced') && at(object, 2191, 4950, 1)) {
    if (event.player.getLocation().getX() > 2191) refuse(event, 'runesquares', 'pass through this door');
    return;
  }
  // Runeversi's experienced room opens to the west, unlike the south rooms.
  if (named(object, 'boardgames_runeversi_door_experienced') && at(object, 2224, 4950, 1)) {
    if (event.player.getLocation().getX() < 2224) refuse(event, 'runeversi', 'pass through this door');
    return;
  }
  // A player may always leave the experienced challenge room to its north.
  if (event.player.getLocation().getY() <= object.getLocation().getY()) return;
  if (named(object, 'boardgames_draughts_door_experienced') && at(object, 2198, 4943, 1)) {
    refuse(event, 'draughts', 'pass through this door');
  } else if (named(object, 'boardgames_runelink_door_experienced') && at(object, 2217, 4943, 1)) {
    refuse(event, 'runelink', 'pass through this door');
  }
}

function gameRoom(game, plane = 0) {
  // Active-cache east-room interior; deterministic return tile is not captured.
  if (game === 'runeversi' && [0, 1].includes(plane)) return new core.Location(2228, 4948, plane);
  // Actual cache room carpet; exact OSRS finish tile is not captured.
  if (game === 'runesquares' && [0, 1].includes(plane)) return new core.Location(2188, 4948, plane);
  if (!['draughts', 'runelink'].includes(game) || ![0, 1].includes(plane)) return null;
  return new core.Location(game === 'draughts' ? 2196 : 2219, 4940, plane);
}

function roomGame(location) {
  if (location && [0, 1].includes(location.getZ()) && location.getX() >= 2224 && location.getX() <= 2231
      && location.getY() >= 4944 && location.getY() <= 4951) return 'runeversi';
  if (location && [0, 1].includes(location.getZ()) && location.getX() >= 2184 && location.getX() <= 2191 &&
      location.getY() >= 4944 && location.getY() <= 4951) return 'runesquares';
  if (!location || ![0, 1].includes(location.getZ()) || location.getY() < 4936 || location.getY() > 4943) return null;
  if (location.getX() >= 2192 && location.getX() <= 2199) return 'draughts';
  if (location.getX() >= 2216 && location.getX() <= 2223) return 'runelink';
  return null;
}

function enforce(player) {
  const location = player.getLocation();
  if (location.getZ() !== 1) return false;
  const game = roomGame(location);
  if (!game || rank(player, game) >= EXPERIENCED_RANK) return false;
  player.getMovementQueue().reset();
  player.moveTo(game === 'runesquares' ? new core.Location(2192, 4950, 1)
    : game === 'runeversi' ? new core.Location(2223, 4950, 1)
    : new core.Location(game === 'draughts' ? 2198 : 2217, 4944, 1));
  player.getPacketSender().sendMessage(`You need a ${GAMES[game].title} rank of at least 1500 to enter this room.`);
  return true;
}

function attach(pluginApi, services) {
  api = pluginApi;
  core = api.core;
  rank = services.rank;
  api.onCustomEvent('ladders:climb', climb);
  api.onCustomEvent('door:toggle', door);
  api.onCustomEvent('item:drop-warning', dropWarning);
  api.onCustomEvent('teleport:landed', teleported);
  api.onPlayerLocationChange(locationChanged);
  api.onPlayerLogin(forget);
}

module.exports = { attach, gameRoom, roomGame, enforce };
