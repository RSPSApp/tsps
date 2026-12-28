// Who may work a net, and whose fish may go into whose hold.
// - A net is an active facility: its Sailing level counts each time, a boost included, also when it
//   was built with one (Wiki, Trawling net 15434851).
// - An Ironman works the nets of a boat only once they have built the best net on it themselves; a
//   Group Ironman any net of their group's boats (Wiki, Trawling net and Sailing).
// - Others' fish stay out of an Ironman's hold (Wiki, Trawling net). Ours: a Group Ironman's own
//   group may use it, as the group shares what it owns.
const common = require("./Common.Trawling");
const nets = require("./Nets.Trawling");

/** Saved: the best net tier (0 to 3) the player has built, -1 for none. */
const BUILT_ATTRIBUTE = "sailing:trawling-net-built";
/** Ours: the wording of both refusals; no recording or video has them. */
const levelLine = (level) => `You need a Sailing level of ${level} to operate this trawling net.`;
const IRONMAN_LINE = "As an Ironman, you need to have built a trawling net of this boat's best kind before you can use it.";

function ironmanMode(player) {
  const query = { player, mode: "none" };
  common.api().emitCustomEvent("ironman:mode", query);
  return query.mode && query.mode !== "none" ? query.mode : undefined;
}

/** Whether both are in one Group Ironman group; an Ironman can be in an ordinary group too, which shares nothing. */
function sameIronmanGroup(player, other) {
  const query = { player, other, same: false, ironman: false };
  common.api().emitCustomEvent("grouping:same-group", query);
  return query.same === true && query.ironman === true;
}

/** The best net the player has built, on the boats they own now as well as before. */
function builtTier(player) {
  const saved = Number(player.getAttribute(BUILT_ATTRIBUTE) ?? -1);
  return Math.max(saved, ...player.getSailing().boats.map(nets.bestTier));
}

function facilityBuilt({ player, facility }) {
  const tier = nets.tierOfFacility(facility);
  if (tier > Number(player.getAttribute(BUILT_ATTRIBUTE) ?? -1)) player.setAttribute(BUILT_ATTRIBUTE, tier);
}

/** Why the player cannot work the net on this hotspot of a boat (its saved record), or undefined. */
function refusal(player, boat, owned, hotspot) {
  const { Sailing, Skill } = common.core();
  const level = nets.levelOf(owned, hotspot);
  if (player.getSkillManager().getCurrentLevel(Skill.SAILING) < level) return levelLine(level);
  const captain = Sailing.ownerOf(boat);
  if (captain !== player && ironmanMode(player) && !sameIronmanGroup(player, captain)
    && builtTier(player) < nets.bestTier(owned)) return IRONMAN_LINE;
  return undefined;
}

/** Whether the player's fish may go into the hold of the boat they are on. */
function mayUseHold(player, captain) {
  return captain === player || !ironmanMode(captain) || sameIronmanGroup(player, captain);
}

/** Whether the fish they put into that hold would be lost to them: an Ironman's on another's boat. */
function losesWhatTheyStore(player, captain) {
  return captain !== player && ironmanMode(player) !== undefined && !sameIronmanGroup(player, captain);
}

function attach(api) {
  api.persistAttribute(BUILT_ATTRIBUTE, -1);
  api.onCustomEvent("sailing:facility-built", facilityBuilt);
}

module.exports = { attach, refusal, mayUseHold, losesWhatTheyStore };
