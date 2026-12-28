/**
 * Netting the colony's own spot for Arnold's fresh monkfish, from RSProx 20261226T164607-dc3eca5 (revision 243), ticks
 * 3552-4043, with level 84 Fishing: a cast every five ticks, and what the last one brought as the next goes out. A click on
 * the spot casts anew. What comes up can be a sea troll, which knocks the player a tile back from the water and is on them
 * a tick later.
 */
const ANIMATION = 621; // human_smallnet
const CAST_EVERY = 5;
/** Ours: a flat chance, at any level. Recorded: 8 of 54 casts brought something, five fish and three trolls. */
const CHANCE = 8 / 54;
const STUMBLE = { anim: 846, start: 15, end: 25, angle: 1024 }; // human_stumble_back

module.exports = function createNetting(api, { mayNet, landed }) {
  const { Animation, ChatType, CountdownTask, ForceMovement, Location, RegionManager, Task, TaskManager } = api.core;
  /** The cast each player is waiting on; another click, or anything else they do, ends it. */
  const casts = new WeakMap();

  const spam = (player, text) => player.getPacketSender().sendTypedMessage(ChatType.SPAM, text);
  const stop = (player) => casts.delete(player);

  /** `spot`: the tile of the water. */
  function start(player, spot) {
    if (!mayNet(player)) return;
    const cast = {}, from = player.getLocation().clone(), serial = player.getTeleportSerial();
    casts.set(player, cast);
    const goesOn = () => casts.get(player) === cast && player.isRegistered() && player.getHitpoints() > 0 && !player.busy()
      && player.getTeleportSerial() === serial && player.getLocation().equals(from);
    player.getMovementQueue().reset();
    player.setPositionToFace(spot);
    player.performAnimation(new Animation(ANIMATION));
    spam(player, "You cast out your net...");
    let ticks = 0;
    // Keyed to the player, so a walk or another click ends it.
    TaskManager.submit(new (class extends Task {
      execute() {
        if (!goesOn()) return void this.stop();
        if (++ticks % CAST_EVERY !== 0) return;
        if (!mayNet(player)) {
          stop(player);
          return void this.stop();
        }
        player.performAnimation(new Animation(ANIMATION));
        if (Math.random() < CHANCE) landed(player, spot);
      }

      stop() {
        super.stop();
        if (casts.get(player) === cast) stop(player);
      }
    })(1, player.getIndex()));
  }

  /** Knocked a tile away from the water; one with something behind them stays where they are (ours). */
  function knockBack(player, spot) {
    stop(player);
    const from = player.getLocation().clone();
    const away = new Location(Math.sign(from.getX() - spot.getX()), Math.sign(from.getY() - spot.getY()));
    const to = new Location(from.getX() + away.getX(), from.getY() + away.getY(), from.getZ());
    player.performAnimation(new Animation(STUMBLE.anim, STUMBLE.start));
    if (RegionManager.blocked(to, player.getPrivateArea())) return;
    player.moveTo(to);
    const push = new ForceMovement(from, away, STUMBLE.start, STUMBLE.end, STUMBLE.angle, -1);
    player.setForceMovement(push);
    TaskManager.submit(new CountdownTask({}, 1, () => { if (player.getForceMovement() === push) player.setForceMovement(null); }));
  }

  api.onCustomEvent("player:interaction-cleared", ({ player }) => stop(player));
  api.onCustomEvent("player:emote", ({ player }) => stop(player));

  return { start, knockBack, spam };
};
