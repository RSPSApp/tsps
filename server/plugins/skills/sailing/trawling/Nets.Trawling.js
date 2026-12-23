// A boat's trawling nets: what each kind does and how deep each is. A net's depth belongs to the
// net, so everyone at it shares it, and a boat's two nets are apart (Wiki, Deep sea trawling
// 15435465). Whoever is aboard has both on the side panel.
const common = require("./Common.Trawling");
const lines = require("./Lines.Trawling");
const { facilityAt, facilityRequirements, hotspotsOf } = require("../BoatFacilities.Sailing");
const { animateDeckLoc } = require("../SailingContent.Sailing");

const { DEPTH } = common;

const FIRST_NET = 59755;
/**
 * Rope, linen, hemp and cotton (Wiki, Trawling net 15434851): how deep it goes, how many fish a
 * catch can be and the Sailing XP of a roll at the right depth (since 20 May 2026).
 */
const TIERS = Object.freeze([
  { deepest: DEPTH.shallow, most: 2, xp: 7 },
  { deepest: DEPTH.moderate, most: 3, xp: 9 },
  { deepest: DEPTH.deep, most: 4, xp: 11 },
  { deepest: DEPTH.deep, most: 5, xp: 15 },
]);
/** The locs come in fours: the skiff's, the sloop's starboard and its port ones, each with its sequences (cache). */
const LOC_SEQS = Object.freeze([
  { lower: { 1: 13441, 2: 13442, 3: 13443 }, raise: { 2: 13444, 1: 13445, 0: 13446 } },
  { lower: { 1: 13455, 2: 13456, 3: 13457 }, raise: { 2: 13458, 1: 13459, 0: 13460 } },
  { lower: { 1: 13463, 2: 13464, 3: 13465 }, raise: { 2: 13466, 1: 13467, 0: 13468 } },
]);
/**
 * Who works a net plays the skiff's sequences, and on a sloop's port net the sloop's own (rsprox:
 * crewmates on both, 987, 940 and 941 against 907 and 944).
 */
const SMALL = Object.freeze({ lowerTo1: 13447, lower: 13448, raise: 13449, reset: 13450, engage: 13451, idle: 13452 });
const LARGE = Object.freeze({ lowerTo1: 13470, lower: 13471, raise: 13472, reset: 13473, engage: 13474, idle: 13475 });
const HUMAN_SEQS = Object.freeze([SMALL, SMALL, LARGE]);
/** sailing_sidepanel_boat_trawling_net_0 and _1: depth, then hotspot. */
const PANEL_NETS = Object.freeze([{ depth: 19206, hotspot: 19207 }, { depth: 19208, hotspot: 19209 }]);

/** Each boat's net depths by hotspot; a net nobody has lowered is raised. */
const depths = new WeakMap();

/** A net loc's kind, or undefined for any other loc. */
function kindOf(locId) {
  const index = locId - FIRST_NET;
  if (!Number.isInteger(index) || index < 0 || index >= TIERS.length * LOC_SEQS.length) return undefined;
  const place = Math.floor(index / TIERS.length);
  return { tier: index % TIERS.length, ...TIERS[index % TIERS.length], locSeqs: LOC_SEQS[place], seqs: HUMAN_SEQS[place] };
}

/** The nets on a boat at sea, in hotspot order: each one's loc and kind. */
function netsOn(boat) {
  return (common.core().BoatManager.getSpec(boat)?.locs ?? [])
    .filter((loc) => loc.hotspot !== undefined && kindOf(loc.id))
    .sort((a, b) => a.hotspot - b.hotspot)
    .map((loc) => ({ hotspot: loc.hotspot, loc, kind: kindOf(loc.id) }));
}

function netAt(boat, hotspot) {
  return netsOn(boat).find((net) => net.hotspot === hotspot);
}

function depthOf(boat, hotspot) {
  return depths.get(boat)?.get(hotspot) ?? DEPTH.raised;
}

/** Sends a player the depth and place of the boat's nets, for the side panel. */
function sendNets(player, boat) {
  netsOn(boat).slice(0, PANEL_NETS.length).forEach(({ hotspot }, index) => {
    player.getPacketSender().sendVarbit(PANEL_NETS[index].hotspot, hotspot);
    player.getPacketSender().sendVarbit(PANEL_NETS[index].depth, depthOf(boat, hotspot));
  });
}

/**
 * Lowers or raises a net a step, at once (video w-AbsPku-TM 274-276 s, 20 July 2026: a step a
 * tick, on successive clicks). `worker` is whoever stands at it, `who` a crewmate's name for the
 * line. False when it goes no further.
 */
function move(player, boat, net, down, { worker, who, shoal } = {}) {
  const depth = depthOf(boat, net.hotspot) + (down ? 1 : -1);
  if (depth < DEPTH.raised || depth > net.kind.deepest) return false;
  if (!depths.has(boat)) depths.set(boat, new Map());
  depths.get(boat).set(net.hotspot, depth);
  const { Animation, BoatManager } = common.core();
  animateDeckLoc(player, boat, net.loc, (down ? net.kind.locSeqs.lower : net.kind.locSeqs.raise)[depth]);
  const { seqs } = net.kind;
  worker?.performAnimation(new Animation(!down ? seqs.raise : depth === DEPTH.shallow ? seqs.lowerTo1 : seqs.lower));
  lines.netMoved(player, who, down, depth, shoal);
  for (const aboard of BoatManager.getDeck(boat)?.getPlayers() ?? []) sendNets(aboard, boat);
  return true;
}

/**
 * What whoever works a net plays each tick (rsprox, crewmates: 987 ticks 519 to 531, 907 ticks 2782 to 3882
 * and 3886 to 3967): the raised net's idle, the pull of a net without a shoal, and at a shoal two pulls a
 * roll, between which it `rests`.
 */
function pose(worker, net, depth, rests) {
  const { seqs } = net.kind;
  if (depth !== DEPTH.raised && rests) return;
  worker.performAnimation(new (common.core().Animation)(depth === DEPTH.raised ? seqs.idle : seqs.engage));
}

/** The best net tier built on a boat (its saved record), or -1 without a net. */
function bestTier(owned) {
  let best = -1;
  for (const { id } of hotspotsOf(owned.type)) {
    const row = facilityAt(owned, id);
    if (row !== undefined) best = Math.max(best, tierOfFacility(row));
  }
  return best;
}

/** The tier a facility row (cache table 176) builds, or -1 when it is no net. */
function tierOfFacility(row) {
  const match = /^(rope|linen|hemp|cotton) trawling net$/i.exec(facilityRequirements(row).name);
  return match ? ["rope", "linen", "hemp", "cotton"].indexOf(match[1].toLowerCase()) : -1;
}

/** The Sailing level a net takes, to build and to use (since 7 January 2026 the same on every boat). */
function levelOf(owned, hotspot) {
  return facilityRequirements(facilityAt(owned, hotspot)).sailing;
}

module.exports = { kindOf, netsOn, netAt, depthOf, sendNets, move, pose, bestTier, tierOfFacility, levelOf };
