/** Shared state of Clan Wars and the questions its units ask of the rest of the game. */
let api;
const matches = new Map();
const negotiations = new Map();
const channelGames = new Map();
const LOBBY = { minX: 3124, maxX: 3135, minY: 3618, maxY: 3631, z: 0 };
const RETURN = [3128, 3629, 0];
const IN_MATCH_ATTRIBUTE = "clan-wars:in-match";
/** The Items Kept on Death screen's message, recorded in the free-for-all arena (rsprox 430 t1886). Ours: a battle's too. */
const DEATH_NOTICE = "You're in <col=ff0000>Clan Wars</col>, which is a <col=ff0000>safe area</col>.<br>If you die you will keep all your items.";
/** Captain, FriendsChatRank: the lowest chat-channel rank that may challenge (Wiki, Clan Wars). */
const CAPTAIN = 5;
/** Clans and chat-channels number and name themselves separately, so a clan's key is marked as one. */
const CLAN_KEY = "clan:";

function init(value) { api = value; }
function ask(event, query) {
  api.emitCustomEvent(event, query);
  return query.channel ?? null;
}
function asClan(found) {
  return found && { key: `${CLAN_KEY}${found.key}`, clan: true, name: found.name, members: found.members,
    leads: (player) => found.initiatesWars(player) };
}
function asChatChannel(found) {
  return found && { key: found.key, clan: false, name: found.name, members: found.members,
    leads: (player) => found.rankOf(player) >= CAPTAIN, rankOf: found.rankOf };
}
function channel(player) { return asChatChannel(ask("friends-chat:channel", { player })); }
/**
 * The groups a player can fight for: the chat-channel they are in, then their clan (Wiki, Clan Settings: a clan's
 * "Initiate Clan Wars" permission). Which one a player in both means is not recorded; the chat-channel comes first.
 */
function teams(player) { return [channel(player), asClan(ask("clans:channel", { player }))].filter(Boolean); }
/** The player's group of that key while they are in it. */
function team(player, key) { return teams(player).find((group) => group.key === key) ?? null; }
/** The group the player may challenge for; against somebody, one that isn't theirs too. */
function captain(player, opponent = null) {
  return teams(player).find((group) => group.members.includes(player) && group.leads(player)
    && !group.members.includes(opponent)) ?? null;
}
function isClan(key) { return String(key).startsWith(CLAN_KEY); }
function groupByKey(key) {
  if (!isClan(key)) return asChatChannel(ask("friends-chat:channel", { key }));
  return asClan(ask("clans:channel", { key: Number(key.slice(CLAN_KEY.length)) }));
}
function inLobby(player) {
  const at = player.getLocation();
  return !player.getPrivateArea() && at.getZ() === LOBBY.z && at.getX() >= LOBBY.minX
    && at.getX() <= LOBBY.maxX && at.getY() >= LOBBY.minY && at.getY() <= LOBBY.maxY;
}
function uid(name) { return api.core.CacheDefinitions.getComponentId(name); }
function group(name) { return api.core.CacheDefinitions.getInterfaceId(name); }
function loc(name) {
  const id = api.core.CacheDefinitions.getLocId(name);
  if (id == null) throw new Error(`Missing cache loc ${name}`);
  return id;
}
function bit(player, name, value) {
  const id = api.core.CacheDefinitions.getVarbitId(name);
  if (id == null) throw new Error(`Missing cache varbit ${name}`);
  player.getPacketSender().sendVarbit(id, value);
}
function now() { return api.core.World.getProcessCycle(); }
function location(tile) { return new api.core.Location(...tile); }
function live(player) { return api.core.World.getPlayers().search((other) => other === player) === player; }
function key(at) { return `${at.getX()},${at.getY()}`; }

/** Alive, on their feet and fighting in this battle. */
function fighting(game, player) {
  return player?.isPlayer?.() === true && player.isRegistered() && player.getHitpoints() > 0
    && !player.isDyingReturn() && !player.isUntargetable() && matches.get(player) === game
    && game.fighters.has(player) && !game.jailed.has(player) && !game.viewers.has(player)
    && player.getArea() === game.area;
}

module.exports = { init, matches, negotiations, channelGames, LOBBY, RETURN, IN_MATCH_ATTRIBUTE, DEATH_NOTICE,
  channel, teams, team, captain, isClan, groupByKey, inLobby, uid, group, loc, bit, now, location, live, key, fighting,
  get api() { return api; }, get core() { return api.core; } };
