/**
 * Dragon Slayer II's story varbits beside its main one (6104): three of the four key pieces, the map pieces handed to
 * Dallas and the leaders called to Varrock. The fourth piece's (6105, the Shayzien Crypts) is the crypt puzzle's own. The client's locs and NPCs and the Quest Helper guide read them, so
 * they are worked out from the saved quest state and sent at the moment it changes and at login.
 *
 * Recorded: only finished accounts' login values (karam 20, mory 55, frem 45, the leaders and every map piece
 * 1, the coord 0). No recording plays the quest, so the steps on the way are the guide's (QuestHelper DragonSlayerII),
 * and where the cache has a multiloc on the varbit they are the values its options change at.
 */
const VARBITS = {
  karam: 6106, // ds2_karam: 20 piece
  mory: 6107, // ds2_mory: 10 Reldo, 15 census, 20 handed over, 25 heard, 35 Sarah, 40 Ava, 50 locator orb, 55 piece
  frem: 6108, // ds2_frem: 10 Brundt, 20 Torfinn's trip, 30 Vorkath, 35 piece, 40 mithril door, 45 dragon heads lit
  lathas: 6113, // ds2_lathas (King Thoros after Song of the Elves)
  brundt: 6114, // ds2_brundt
  amik: 6115, // ds2_amik
  mapPieces: Array.from({ length: 24 }, (_, index) => 6116 + index), // fossil_map_piece_*, in item order
  coord: 6141, // ds2_mory_coord: where the locator orb points
};

/** The orb's spots the guide knows, with the value it notes for each. */
const ORB_SPOTS = [
  { tile: [3493, 3390], coord: 0 },
  { tile: [3565, 3445], coord: 0 },
  { tile: [3487, 3409], coord: 10 },
  { tile: [3442, 3421], coord: 11 },
];

const coordOf = (target) => ORB_SPOTS.find(({ tile }) => tile[0] === target?.[0] && tile[1] === target?.[1])?.coord ?? 0;

/** The values for a state, as [varbit, value] pairs. `mapPieces` has bit n for the nth piece. */
function values({ karam, mory, frem, lathas, brundt, amik, mapPieces, orbTarget }) {
  return [
    [VARBITS.karam, karam],
    [VARBITS.mory, mory],
    [VARBITS.frem, frem],
    [VARBITS.lathas, lathas ? 1 : 0],
    [VARBITS.brundt, brundt ? 1 : 0],
    [VARBITS.amik, amik ? 1 : 0],
    ...VARBITS.mapPieces.map((id, index) => [id, (mapPieces >> index) & 1]),
    [VARBITS.coord, coordOf(orbTarget)],
  ];
}

/** Sends the values the client doesn't have yet. */
function send(player, state) {
  const sender = player?.getPacketSender?.();
  if (!sender?.sendVarbit) return;
  for (const [id, value] of values(state)) {
    if ((sender.getVarbit?.(id) || 0) !== value) sender.sendVarbit(id, value);
  }
}

module.exports = { VARBITS, ORB_SPOTS, send };
