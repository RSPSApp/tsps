/**
 * Song of the Elves' small story varbits: the clan leaders' clues, Ysgawyn's trail, the children in the burning Lletya
 * and the holes around the dwarven camp. The client's locs and the Quest Helper guide read them, so they are worked out
 * from the saved quest state and sent at the moment it changes and at login.
 *
 * Recorded (rsprox 236/911323 and 911325; a finished account's login in 223/00003): every value below, and that the
 * leaders', children's and holes' stay at their last value for good while the trail's go back to 0. No hole has varbit
 * 9046: the cache names it sote_jethick_idea.
 */
const VARBITS = {
  amlodd: 9020, // sote_amlodd: 1 seed in hand, 2 enchanted, 3 the mysterious figure named, 4 in Lletya
  hefin: 9024, // sote_hefin: 1 clue heard, 2 the hermit named, 3 on the way to Lletya
  trail: [9027, 9028, 9029, 9030, 9031, 9032], // sote_hunting_trail_1..6: the footprints after each clue
  eoin: 9033, // sote_lletya_eoin_found
  iona: 9034, // sote_lletya_iona_found
  holes: [9042, 9043, 9044, 9045, 9047, 9048, 9049], // sote_upass_hole_1..7: 1 Fill, 2 filled, 3 gone
};

/** The values for a state, as [varbit, value] pairs. `holes` has a truthy entry for each filled hole, in cache order. */
function values({ amlodd, hefin, trail, eoin, iona, holes, holesOpen, holesGone }) {
  return [
    [VARBITS.amlodd, amlodd],
    [VARBITS.hefin, hefin],
    ...VARBITS.trail.map((id, index) => [id, trail > index ? 1 : 0]),
    [VARBITS.eoin, eoin ? 1 : 0],
    [VARBITS.iona, iona ? 1 : 0],
    ...VARBITS.holes.map((id, index) => [id, holesGone ? 3 : holes[index] ? 2 : holesOpen ? 1 : 0]),
  ];
}

/** Sends the values the client doesn't have yet. */
function send(player, state) {
  const sender = player?.getPacketSender?.();
  if (!sender) return;
  for (const [id, value] of values(state)) {
    if ((sender.getVarbit?.(id) || 0) !== value) sender.sendVarbit(id, value);
  }
}

module.exports = { VARBITS, send };
