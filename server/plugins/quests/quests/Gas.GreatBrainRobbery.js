/**
 * The Great Brain Robbery: the sleeping gas over Harmony Island (RSProx 20261225T122747-4522a0d, revision 243).
 *
 * Out of the granary's door the gas shows (brain_gas_overlay, ticks 2995, 3013 and 3463), over the ship and in the monastery
 * too, and it goes on the way in (3374, 3646). Somebody without the diving gear falls a tick later (2996), the screen goes
 * green at eight (3003), and the monks have them inside at ten (3005) with Brother Tranquility's line at eleven (3006).
 *
 * The Wiki has the gas "during part of" the quest and gone after it. Ours: from the trip that brings the player into it
 * (stage 5) until the end, and the cellars under the island have none.
 */
const OVERLAY_UID = (161 << 16) | 1;
const GAS_OVERLAY = 515; // brain_gas_overlay
const FAINT_ANIMATION = 5862; // brain_player_gas_death
const FAINT_JINGLE = 243; // brain_fainting_jingle
const FADE = { cycles: 50, alpha: 196, colour: 26163 };
const ISLAND = { minX: 3771, maxX: 3840, minY: 2813, maxY: 2881 };
/** The mill with its doorway: a round one, so the square's four corners are out in the open. */
const GRANARY = { minX: 3783, maxX: 3790, minY: 2822, maxY: 2829 };
const WAKE = [3787, 2823, 0];

const within = ({ minX, maxX, minY, maxY }, x, y) => x >= minX && x <= maxX && y >= minY && y <= maxY;

/** Whether a tile of the real map is out in the gas. */
function inGas(location) {
  const x = location.getX(), y = location.getY();
  return within(ISLAND, x, y) && !inGranary(location);
}

function inGranary(location) {
  const x = location.getX(), y = location.getY();
  const { minX, maxX, minY, maxY } = GRANARY;
  return within(GRANARY, x, y) && !([minX, maxX].includes(x) && [minY, maxY].includes(y));
}

/**
 * `gassed(player)`: whether their quest has the gas out; `safe(player)`: whether they breathe without it; `mapTile(player)`:
 * where they are on the real map (the monastery's copy is far from it); `wake(player)`: Brother Tranquility's talk.
 */
module.exports = function createGas(api, Scenes, { gassed, safe, mapTile, wake }) {
  const { Animation, Location, Task, TaskManager } = api.core;
  const watched = new Map();
  const fainted = new WeakSet();

  function show(player, on) {
    const sender = player.getPacketSender();
    const mounted = sender.getSubInterfaceAt(OVERLAY_UID)?.groupId === GAS_OVERLAY;
    if (on && !mounted) sender.sendSubInterface(OVERLAY_UID, GAS_OVERLAY, 1);
    else if (!on && mounted) sender.closeSubInterface(OVERLAY_UID);
  }

  /** The fall and the way back in. A death or another teleport on the way leaves the player where that put them. */
  function faint(player) {
    fainted.add(player);
    const hold = player.getMovementQueue().reset().setBlockMovement(true).getBlockMovementGeneration();
    const serial = player.getTeleportSerial();
    const release = () => {
      fainted.delete(player);
      const queue = player.getMovementQueue();
      if (queue.getBlockMovementGeneration() === hold) queue.setBlockMovement(false);
    };
    const after = (ticks, action) => TaskManager.submit(new (class extends Task {
      execute() {
        this.stop();
        if (!fainted.has(player)) return;
        if (!player.isRegistered() || player.getHitpoints() <= 0 || (ticks <= 10 && player.getTeleportSerial() !== serial)) {
          release();
          return;
        }
        action();
      }
    })(ticks, {}));
    after(1, () => {
      player.performAnimation(new Animation(FAINT_ANIMATION));
      player.getPacketSender().sendJingle(FAINT_JINGLE, 0);
    });
    after(8, () => Scenes.fade(player, true, FADE.cycles, FADE.alpha, FADE.colour));
    after(10, () => player.moveTo(new Location(...WAKE)));
    after(11, () => {
      release();
      Scenes.fade(player, false);
      wake(player);
    });
  }

  function look(player) {
    if (fainted.has(player)) return;
    const out = gassed(player) && inGas(mapTile(player));
    // A scene or a fade has the same overlay slot; the gas comes back once it is free.
    if (out && player.getPacketSender().getSubInterfaceAt(OVERLAY_UID)?.groupId === undefined) show(player, true);
    else if (!out) show(player, false);
    if (out && !safe(player) && player.getHitpoints() > 0 && !player.isTeleportingReturn()) faint(player);
  }

  class Watch extends Task {
    constructor(player) {
      super(1, {}, true);
      this.player = player;
    }

    execute() {
      const { player } = this;
      if (!player.isRegistered()) {
        this.stop();
        return;
      }
      look(player);
      // Off the island for good once neither the island nor the monastery's copy holds them.
      if (!fainted.has(player) && !within(ISLAND, mapTile(player).getX(), mapTile(player).getY())) this.stop();
    }

    stop() {
      if (watched.get(this.player) === this) watched.delete(this.player);
      super.stop();
    }
  }

  function watch({ player }) {
    if (watched.has(player) || !gassed(player)) return;
    const task = new Watch(player);
    watched.set(player, task);
    TaskManager.submit(task);
  }

  api.onZoneEnter({ ...ISLAND, levels: [0, 1, 2, 3] }, watch);
  api.onPlayerLogout(({ player }) => {
    watched.get(player)?.stop();
    fainted.delete(player);
  });

  return {
    /** After a stage change on the island: the gas may have come or gone. */
    refresh(player) {
      const at = player.getLocation();
      if (within(ISLAND, at.getX(), at.getY())) watch({ player });
    },
    fainted: (player) => fainted.has(player),
  };
};

module.exports.inGranary = inGranary;
module.exports._test = { inGas };
