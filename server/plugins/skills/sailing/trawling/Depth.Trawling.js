// What a player is told of a net and its shoal's depth, by whose roll meets a change. That rule is inferred
// from video w-AbsPku-TM (20 July 2026); in milPBoWij0E (26 November 2025, 48 s) a blue line comes with nobody but
// the crew at a net, which it does not explain:
// - the player's own roll is the first: blue, the shoal moved (155.1 s), and red on a later one if
//   the net is still at the wrong depth (156.9), then red for the crewmate's (157.5);
// - a crewmate's roll is the first: red at once for theirs, and no blue (285.3), unless the shoal came
//   to their net's depth, which is blue with their name (OzvQgErl4Gg, 88.6).
// Red comes once to each player at a net, and once for a crewmate's, until the net or the shoal is at another
// depth, whoever moved the net.
const lines = require("./Lines.Trawling");

/** The shoal and its depth each player was last told of. */
const known = new WeakMap();

const depthKey = (shoal) => `${shoal.route.name}:${shoal.depth}`;

/**
 * A roll of `worker` (kept between rolls; `who` is a crewmate's name) with the net at `depth`, told to
 * `player`. A shoal the player has not met yet has not moved for them.
 */
function rolled(player, worker, who, depth, shoal) {
  const now = depthKey(shoal);
  const before = known.get(player);
  known.set(player, now);
  const matches = depth === shoal.depth;
  if (before !== now && before?.split(":")[0] === shoal.route.name && (matches || !who)) {
    lines.shoalMoved(player, who, depth, shoal);
    return;
  }
  const told = matches ? undefined : `${now}:${depth}`;
  if (told && told !== worker.told) lines.netDepth(player, who, depth, shoal);
  worker.told = told;
}

/** The line about the net as a player takes it: nothing more to tell them until something moves. */
function described(player, worker, depth, shoal) {
  known.set(player, depthKey(shoal));
  worker.told = `${depthKey(shoal)}:${depth}`;
  lines.netDepth(player, undefined, depth, shoal);
}

module.exports = { rolled, described };
