/**
 * The Great Brain Robbery's side varbits beside its main varp (980): the client's multilocs and NPCs and the Quest
 * Helper guide read them, so they are worked out from the saved quest state and sent when it changes and at login.
 *
 * The whole quest is recorded in RSProx 20261225T122747-4522a0d (revision 243), and the ticks below are its. Finished
 * accounts' login values agree with its last ones (4,140 of them, e.g. rsprox 3032 and 960001; rsprox 3311 has the two
 * whole varps, 5278384 and 671613056).
 *
 * The monastery's door and its fuses (3393-3395) are sent by the quest's showDoor.
 */
const VARBITS = {
  intro: 3383, // brain_tranquility_intro_chat: 1 he told of the pirates (1076), 2 the player will help (1079), 0 at the end
  flood: 3384, // brain_found_tunnel_flood: 1 down the statue's hole (1203), 0 at the end
  words: 3387, // brain_words: 1 he told of the words for the book (1594), 0 at the end
  steps: 3385, // brain_broken_steps: multiloc 22370, 0 Repair/Climb, 1 Climb
  prayers: 3386, // brain_read_prayers
  fenk: 3388, // brain_fenk_puzzle: 1 the doctor will come (1871), 2 told how (1875), 3 Rufus asked (2058), 4 the crate built (2248), 5 inspected (2667)
  doorMessage: 3389, // brain_door_message: 1 the first click on the blown door (3155)
  crate: 3390, // brain_crate: multiloc 22489, 0 none, 1 Build, 2 Add-bottom, 3 Fill, 4 cats, 5 the doctor inside
  harmlessCrate: 3391, // brain_harmless_crate: multiloc 22490, 1 the crate at Mos Le'Harmless and below the mill
  cats: 3392, // brain_cat_level: 0-10, 0 at the end; what the doctor was given goes then too
  clamp: 3396, // brain_clamp_given
  tongs: 3397, // brain_tongs_given
  hammer: 3398, // brain_hammer_given
  jars: 3399, // brain_jars_given: 0-3
  staples: 3400, // brain_staples_given: 0-30
  statue: 3401, // brain_statue_pushed: multiloc 22355, 0 Pull, 1 moving (1189), 2 Climb-down (1193)
  wall: 3404, // brain_secret_wall_state: the monastery's east wall, 1 breaking (3514), 2 broken (3517)
  monks: 3407, // brain_multi_monk: 1 the monks have their brains back
  operation: 3408, // brain_operation: 1 the operation is done (3403), 0 at the end
  lampUsed: 3409, // brain_lamp_used: 1 the blessed lamp prayed over (3704)
  wallbreaker: 3410, // brain_seen_wallbreaker: 1 the Barrelchest has appeared (3517), 0 at the end
};

/** Sends the values the client doesn't have yet. `state` has a number or a boolean for every name in VARBITS. */
function send(player, state) {
  const sender = player.getPacketSender();
  for (const [name, id] of Object.entries(VARBITS)) {
    const value = Number(state[name]);
    if ((sender.getVarbit?.(id) || 0) !== value) sender.sendVarbit(id, value);
  }
}

module.exports = { VARBITS, send };
