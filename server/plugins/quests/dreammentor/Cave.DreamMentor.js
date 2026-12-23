/**
 * The way into the fallen man's cave from the Lunar Isle mine, and back (Dream Mentor).
 *
 * rsprox 3027 (normal world, revision 231): the mine's entrance warns about items left behind each time
 * (ticks 1268, 1342); once that is read the player crouches into it as the screen goes dark, is moved
 * eight ticks later and the screen clears two ticks after that (1278-1288, 1344-1354). The way out asks
 * nothing and moves on the sixth tick (1305-1313). Live's cave is the player's own copy; ours is shared.
 */
const MINE_SIDE = { x: 2335, y: 10346 };
const CAVE_SIDE = { x: 2341, y: 10355 };
const WARNING = "<col=800000>Warning:<br><col=000000>If you leave any items in the cave, they probably won't remain when<br><col=000000>you return!";
const CROUCH = 6300; // dream_crouch
const OVERLAY_ATMOSPHERE = (161 << 16) | 1;
const FADE_OVERLAY = 174;
const FADE_SCRIPT = 948;
const FADE_CYCLES = 50;
const FADE_IN_TICKS = 2;
const OVERLAY_CLOSES = FADE_IN_TICKS + 2;

module.exports = function registerCave(api) {
  const { ActionDialogue, Animation, CountdownTask, DialogueChainBuilder, Location, StatementDialogue, TaskManager } = api.core;
  const INTO_CAVE = new Location(2341, 10356, 2);
  const INTO_MINE = new Location(2335, 10345, 2);

  function fade(player, out) {
    player.getPacketSender().sendSubInterface(OVERLAY_ATMOSPHERE, FADE_OVERLAY, 1, {
      postScripts: [{ scriptId: FADE_SCRIPT, args: out ? [0, 255, 0, 0, FADE_CYCLES] : [0, 0, 0, 255, FADE_CYCLES] }],
    });
  }

  function crawl(player, destination, ticks) {
    const movement = player.getMovementQueue();
    if (movement.isMovementBlocked()) return;
    const from = player.getLocation().clone();
    const after = (delay, run) => TaskManager.submit(new CountdownTask(player, delay, () => { if (player.isRegistered()) run(); }));
    movement.setBlockMovement(true).reset();
    player.performAnimation(new Animation(CROUCH));
    fade(player, true);
    after(ticks, () => {
      movement.setBlockMovement(false);
      // Killed or teleported meanwhile: they stay where that took them.
      if (player.getHitpoints() > 0 && player.getLocation().equals(from)) player.moveTo(destination.clone());
    });
    after(ticks + FADE_IN_TICKS, () => fade(player, false));
    after(ticks + OVERLAY_CLOSES, () => player.getPacketSender().closeSubInterface(OVERLAY_ATMOSPHERE));
  }

  function crawlThrough(event) {
    const { player } = event;
    const location = event.object.getLocation();
    const at = (side) => location.getX() === side.x && location.getY() === side.y;
    if (at(CAVE_SIDE)) {
      event.handled = true;
      crawl(player, INTO_MINE, 6);
    } else if (at(MINE_SIDE)) {
      event.handled = true;
      player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
        new StatementDialogue(0, WARNING),
        new ActionDialogue(1, { execute: () => crawl(player, INTO_CAVE, 8) })
      ));
    }
  }

  api.onObjectInteraction("Cave entrance", { "Crawl-through": crawlThrough });
};
