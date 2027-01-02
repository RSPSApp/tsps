/**
 * The Final Dawn: the locked door inside Janus's house, and Captain Vibia called in through it.
 *
 * rsprox 232/3128 (a normal world) ticks 993-1012, 237/1162 (Leagues) ticks 8572-8583 and rsprox.com 97fa97e2 (243) ticks
 * 1880-1903 agree: Open shows the combination lock (809) with the door's own three dials, which spell the name on the dog's
 * tag. The right name closes the lock with the sound twice and a message box that cannot be continued yet, and the screen
 * goes black. Three ticks later the stage moves on, the door stands open and Vibia is inside; on the fourth the screen comes
 * back, the box can be continued, and she starts to talk. The lock takes the name from a player who never petted the dog (3128).
 *
 * Ours: no recording has a wrong name, so it is answered as the other combination locks answer one.
 */
const { createCombinationLock } = require("../QuestPuzzleLocks");

const DATASET = 5195; // dbrow combination_lock_dataset_vmq4_janus_lock
const GUS = [0, 4, 0]; // the letters' places on the dials: the lock sent 40,000 in both transcripts
const UNLOCKED = "You unlock the door and call in Captain Vibia to join you.";
const UNLOCK_SOUND = 2419;
const MAP_OFF = 1, DOOR_OPENS = 3, SCREEN_BACK = 4;

/** `ready(player)`: in the house, with the dog calmed and the door still locked. `opened(player)`: the door opens. `talk(player)`: the box again, and Vibia. */
module.exports = function attach(api, { Scenes, ready, opened, talk }) {
  const { StatementDialogue } = api.core;
  /** Players the screen is dark for. */
  const unlocking = new WeakSet();

  const lock = createCombinationLock(api, { digits: GUS, datasetRow: DATASET, onSolved: unlock });

  function unlock(player) {
    if (!ready(player) || unlocking.has(player)) return;
    unlocking.add(player);
    const sender = player.getPacketSender();
    sender.sendSoundEffect(UNLOCK_SOUND, 1, 0);
    sender.sendSoundEffect(UNLOCK_SOUND, 1, 0);
    Scenes.controls(player, true, false, { keepMinimap: true });
    Scenes.later(player, MAP_OFF, () => Scenes.controls(player, true));
    StatementDialogue.send(player, UNLOCKED, false);
    Scenes.fade(player, true);
    let open = false;
    Scenes.later(player, DOOR_OPENS, () => {
      open = ready(player); // not for a player who died or was moved away in the dark
      if (open) opened(player);
    });
    Scenes.later(player, SCREEN_BACK, () => {
      unlocking.delete(player);
      Scenes.fade(player, false);
      Scenes.controls(player, false);
      if (open) talk(player);
      else player.getPacketSender().sendInterfaceRemoval();
    });
  }

  return {
    open: (player) => lock.open(player),
    holds: (player) => unlocking.has(player),
  };
};
