/**
 * The Great Brain Robbery's side varbits beside its main varp (980): the client's multilocs and NPCs and the Quest
 * Helper guide read them, so they are worked out from the saved quest state and sent when it changes and at login.
 *
 * Recorded: only finished accounts' login values (4,140 of them, e.g. rsprox 3032 and 960001): steps 1, prayers 1,
 * fenk 5, door message 1, harmless crate 1, statue 2, monks 1, and 0 for the crate, the cats, what
 * the doctor was given and the Barrelchest (rsprox 3311 has the two whole varps, 5278384 and 671613056). No recording
 * plays the quest, so the values on the way are the guide's (QuestHelper TheGreatBrainRobbery) and the ones the
 * cache's multilocs change at.
 *
 * The monastery's door and its fuses (3393-3395) are sent by the quest's showDoor.
 * Not sent: brain_secret_wall_state (3404, 2 on most finished accounts and 0 on 800 of them) and brain_lamp_used (3409),
 * as nothing shows when they change.
 */
const VARBITS = {
  steps: 3385, // brain_broken_steps: multiloc 22370, 0 Repair/Climb, 1 Climb
  prayers: 3386, // brain_read_prayers
  fenk: 3388, // brain_fenk_puzzle: 2 the doctor asked, 3 Rufus asked, 5 finished
  doorMessage: 3389, // brain_door_message
  crate: 3390, // brain_crate: multiloc 22489, 0 none, 1 Build, 2 Add-bottom, 3 Fill, 4 cats, 5 the doctor inside
  harmlessCrate: 3391, // brain_harmless_crate: multiloc 22490, 1 the crate at Mos Le'Harmless and below the mill
  cats: 3392, // brain_cat_level: 0-10
  clamp: 3396, // brain_clamp_given
  tongs: 3397, // brain_tongs_given
  hammer: 3398, // brain_hammer_given
  jars: 3399, // brain_jars_given: 0-3
  staples: 3400, // brain_staples_given: 0-30
  statue: 3401, // brain_statue_pushed: multiloc 22355, 0 Pull, 2 Climb-down
  monks: 3407, // brain_multi_monk: 1 the monks have their brains back
  wallbreaker: 3410, // brain_seen_wallbreaker: 1 the Barrelchest has appeared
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
