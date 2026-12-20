/**
 * Scenery with a Take option that hands out an item. Both act after live's arrive delay
 * (ArriveDelay.js); a refusal comes at once, before it. docs/free-item-scenery.md has the sources.
 *
 * The small fishing net (loc `net`), rsprox 227/01858 ticks 13824-13835 and 234/03275 ticks
 * 9351-9354: human_pickupfloor, then a tick later the net and synth 2582, with no message. The net
 * stays (the Wiki's Small fishing net (scenery) agrees), so it can be taken again, also while one is
 * carried; a click on the tick the net arrives does nothing, so clicking every tick gives a net
 * every other tick. Ours: with a full inventory, the spade's line.
 *
 * The spade in Rimmington mine (loc `rimmington_mining_spade`), rsprox 233/00468 ticks 247-249:
 * human_pickuptable, the spade, synth 2733 and the loc's empty version
 * (`rimmington_mining_no_spade`) on one tick, with no message. With a full inventory, only "You
 * haven't got room to hold that." (tick 496), even with a spade carried. The empty loc came back 77
 * ticks after the take (tick 326), the one sample; the Wiki's "roughly 30 seconds" (50 ticks) is not
 * followed, since the recording is normal-world and the Wiki lists no later change. The Wiki (Spade
 * (scenery)) gives a spade only to a player without one in the inventory. Ours: "You already have
 * a spade." for a player who has one, after the Wiki's "You already have an axe." (Transcript:Logs
 * (bronze axe)); no source has the spade's own line. The loc also
 * stands at Battlefront and in Civitas illa Fortis (the Wiki), and is handled the same there; rsprox
 * 237/01105 shows its empty version in Civitas.
 */
const { afterArrival, isDelayed, ignoreInputWhenDue } = require("./ArriveDelay");

const SPADE_SOUND = 2733;
const SPADE_RESPAWN_TICKS = 77;
const NO_ROOM = "You haven't got room to hold that.";
const HAVE_SPADE = "You already have a spade.";

let core;

/** Players whose net is on its way, until the end of the tick it arrives. */
const reaching = new WeakSet();
/** Tiles whose spade is taken and not back yet. */
const takenSpades = new Set();

const tileKey = (location) => `${location.getX()},${location.getY()},${location.getZ()}`;

function takeNet(event) {
  const { player } = event;
  if (event.objectId !== core.CacheDefinitions.getLocId("net")) return false;
  if (reaching.has(player) || isDelayed(core, player)) return;
  if (player.getInventory().getFreeSlots() < 1) return void player.sendMessage(NO_ROOM);
  afterArrival(core, player, () => reachForNet(player));
}

/** The animation now; the net on the next tick, and no new take until the tick after. */
function reachForNet(player) {
  reaching.add(player);
  player.performAnimation(new core.Animation(core.CacheDefinitions.getSeqId("human_pickupfloor")));
  let delivered = false;
  core.TaskManager.submit(new (class extends core.Task {
    execute() {
      if (delivered) return void this.stop();
      delivered = true;
      if (!player.isRegistered() || player.getInventory().getFreeSlots() < 1) return void this.stop();
      player.getInventory().adds(core.ItemIdentifiers.SMALL_FISHING_NET, 1);
      core.Sounds.sendSound(player, core.Sound.PICK_UP_ITEM);
    }

    stop() {
      super.stop();
      reaching.delete(player);
    }
  })(1));
}

/** True when the spade at `key` is not for this player: taken, no room or one carried (both said when `say`). */
function refuseSpade(player, key, say) {
  const inventory = player.getInventory();
  if (takenSpades.has(key)) return true;
  const refusal = inventory.getFreeSlots() < 1 ? NO_ROOM
    : inventory.contains(core.ItemIdentifiers.SPADE) ? HAVE_SPADE : null;
  if (refusal && say) player.sendMessage(refusal);
  return refusal !== null;
}

function takeSpade(event) {
  const { player, object } = event;
  if (event.objectId !== core.CacheDefinitions.getLocId("rimmington_mining_spade") || !object) return false;
  if (isDelayed(core, player)) return;
  const key = tileKey(object.getLocation());
  if (refuseSpade(player, key, true)) return;
  afterArrival(core, player, () => pickUpSpade(player, object, key));
}

/** The spade, and the empty loc in its place for SPADE_RESPAWN_TICKS. */
function pickUpSpade(player, object, key) {
  if (refuseSpade(player, key, false)) return;
  takenSpades.add(key);
  player.performAnimation(new core.Animation(core.CacheDefinitions.getSeqId("human_pickuptable")));
  player.getInventory().adds(core.ItemIdentifiers.SPADE, 1);
  player.getPacketSender().sendSound(SPADE_SOUND, 1, 0);
  const empty = new core.GameObject(core.CacheDefinitions.getLocId("rimmington_mining_no_spade"),
    object.getLocation().clone(), object.getType(), object.getFace(), object.getPrivateArea?.() ?? null);
  core.TaskManager.submit(new (class extends core.TimedObjectReplacementTask {
    stop() {
      super.stop();
      takenSpades.delete(key);
    }
  })(object, empty, SPADE_RESPAWN_TICKS, true));
}

module.exports = {
  name: "SceneryTake",
  description: "Taking small fishing nets, which stay for the next taker, and the spade in Rimmington mine and its other places, which comes back 77 ticks after it is taken.",
  register(api) {
    core = api.core;
    ignoreInputWhenDue(api);
    api.onObjectInteraction("<col=ff9040>Small fishing net</col>", { Take: takeNet });
    api.onObjectInteraction("Spade", { Take: takeSpade });
  },
};
