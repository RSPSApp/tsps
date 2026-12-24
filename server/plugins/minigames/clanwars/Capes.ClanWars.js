/**
 * The team cape each fighter wears without seeing it. The cache's clanwars_teamcape_<side> objects sit in the beard's
 * place and are that very beard, so a player looks the same; the plain one is an empty model, for a face under a helm.
 * Their teams (100 and 101) tell the client who is a teammate: "Members of your team no longer have Attack as their
 * left-click option, as if you were all wearing the same team cape" (update of 24 July 2014, Wiki rev 13217193).
 */
const C = require("./Common.ClanWars");

/** The capes' beards, in the order of the beards' kits. */
const BEARDS = ["goaty", "long", "medium", "moustache", "none", "short", "short2", "split",
  "handlebar", "mutton", "muttonfull", "moustache4", "waxed", "dali", "vizier"];
/** Each run of beard kits in the cache: the first kit, the first beard and how many follow. */
const KIT_RUNS = [[10, 0, 8], [111, 8, 7], [153, 14, 1], [292, 0, 15]];

/** The cape's name for a beard kit; no kit is a shaven chin, as the client draws it. */
function beardOf(kit) {
  for (const [first, beard, count] of KIT_RUNS) {
    if (kit >= first && kit < first + count) return BEARDS[beard + kit - first];
  }
  return "none";
}
function cape(side, beard) {
  const name = `clanwars_teamcape_${side + 1}${beard ? `_${beard}` : ""}`;
  const id = C.core.CacheDefinitions.getObjId(name);
  if (id == null) throw new Error(`Missing cache obj ${name}`);
  return id;
}
function wear(player, side) {
  const kit = player.getAppearanceLook()[C.core.Appearance.BEARD];
  player.setDisplayedJaw({ shown: cape(side, beardOf(kit)), covered: cape(side) });
}
function remove(player) { player.setDisplayedJaw(null); }

module.exports = { beardOf, wear, remove };
