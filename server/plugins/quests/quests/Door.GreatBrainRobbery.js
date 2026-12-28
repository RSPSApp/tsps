/**
 * The Great Brain Robbery: the gunpowder at the monastery's boarded door (RSProx 20261225T122747-4522a0d, revision 243):
 * the keg against the door (ticks 3111-3112), the fuse on it and along the ground (3116-3122), lighting it from a step away
 * and the blast (3126-3138).
 *
 * The door and the fuse are the map's own multilocs; what the player has set up is saved, so a fuse that was burning when
 * they left can be lit again.
 */
const DOOR = [3805, 2844], FAR = [3803, 2844], BACK = [3802, 2844];
/** brain_barrel_setup: 0 the door, 1 boarded up, 2 with the keg against it, 3 with the fuse on the keg, 4 crumbling, 5 the hole. */
const SETUP = { varbit: 3393, BOARDED: 1, KEG: 2, FUSE: 3, CRUMBLING: 4, BLOWN: 5 };
/** The fuse in front of the door, brain_fuse_1 and brain_fuse_2: 0 nothing, 1 unlit, 2 burning. */
const FUSE_NEAR = 3394, FUSE_FAR = 3395;
const PUT = 832, KNEEL = 827, LIGHT = 733; // human_pickuptable, human_pickupfloor, human_createfire
const FUSE_LIGHT = 3471, FUSE_BURN = 3470, EXPLOSION = 3469, BLAST = 2598;
const EXPLOSION_GRAPHIC = 1028; // brain_barrel_explosion

const KEG_LINE = "You wedge the barrel of gunpowder between a pair of boards. It looks like it will do the most damage there. "
  + "You should get some fuse and attach it to the barrel so you can blow the doors safely.";
const FUSE_LINE = "You attach the fuse to the barrel and lay it a short way away from the door.";
const BLOWN_LINE = "You safely blow the doors clean off!";

/**
 * `setup(player)` and `save(player, setup)` are what the player has at the door, `show(player)` sends it, and `blown(player)`
 * moves the quest on.
 */
module.exports = function createDoor(api, ObstacleRunner, { setup, save, show, blown }) {
  const { Graphic, Location } = api.core;

  function run(player, steps) {
    if (ObstacleRunner.isBusy(player) || !player.getMovementQueue().getMobility().canMove()) return;
    ObstacleRunner.run({ player }, steps, { onFinish: (completed) => { if (!completed) show(player); } });
  }

  function varbit(player, id, value) {
    player.getPacketSender().sendVarbit(id, value);
  }

  /** Takes the item as it goes to the door; without it any more nothing happens. */
  function spend(player, itemId, value) {
    if (player.getInventory().getAmount(itemId) < 1) return false;
    player.getInventory().deleteNumber(itemId, 1);
    save(player, value);
    varbit(player, SETUP.varbit, value);
    return true;
  }

  function placeKeg(player, itemId) {
    run(player, [
      { face: DOOR }, { anim: PUT }, { wait: 1 },
      { run: () => { if (spend(player, itemId, SETUP.KEG)) say(player, KEG_LINE); } },
    ]);
  }

  function say(player, text) {
    const { DialogueChainBuilder, StatementDialogue } = api.core;
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new StatementDialogue(0, text)));
  }

  function placeFuse(player, itemId) {
    run(player, [
      { face: DOOR }, { anim: PUT }, { wait: 1 },
      { run: () => spend(player, itemId, SETUP.FUSE) }, { wait: 1 },
      { anim: KNEEL }, { wait: 1 },
      { varbit: [FUSE_NEAR, 1] }, { walk: [FAR], arrive: true }, { wait: 2 },
      { anim: KNEEL }, { wait: 1 },
      { varbit: [FUSE_FAR, 1] }, { run: () => say(player, FUSE_LINE) },
    ]);
  }

  /** The player steps back, lights the far end, and the fire runs along to the keg. */
  function light(player) {
    run(player, [
      { wait: 1 }, { walk: [BACK], arrive: true }, { wait: 1 },
      { face: FAR }, { wait: 1 },
      { anim: LIGHT }, { sound: FUSE_LIGHT }, { wait: 3 },
      { anim: -1 }, { msg: "You light the fuse..." }, { varbit: [FUSE_FAR, 2] }, { sound: FUSE_BURN }, { wait: 1 },
      { varbit: [FUSE_FAR, 0] }, { varbit: [FUSE_NEAR, 2] }, { sound: FUSE_BURN, delay: 10 }, { wait: 1 },
      { varbit: [FUSE_NEAR, 0] }, { varbit: [SETUP.varbit, SETUP.CRUMBLING] },
      { run: () => player.getPacketSender().sendGlobalGraphic(new Graphic(EXPLOSION_GRAPHIC), new Location(...DOOR, 0)) },
      { sound: BLAST, delay: 15 }, { sound: EXPLOSION }, { anim: player.getBlockAnim() }, { wait: 4 },
      { run: () => { blown(player); say(player, BLOWN_LINE); } },
    ]);
  }

  /** Sends the door and the fuse for `value`, one of SETUP's. */
  function send(player, value) {
    const fuse = value === SETUP.FUSE ? 1 : 0;
    varbit(player, SETUP.varbit, value);
    varbit(player, FUSE_NEAR, fuse);
    varbit(player, FUSE_FAR, fuse);
  }

  return { placeKeg, placeFuse, light, send, hasKeg: (player) => setup(player) >= SETUP.KEG };
};

module.exports.SETUP = SETUP;
