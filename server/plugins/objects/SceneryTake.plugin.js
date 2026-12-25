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
 * Molch Island's king worm (loc `aerial_fishing_king_worm` 34648, Take): the Wiki (King worm
 * (scenery), revision 15330140) says it gives one king worm and, unlike a ground spawn, never
 * disappears. No recording or Wiki text gives its timing, animation or sound, so it follows the
 * small fishing net's captured Take-from-scenery sequence (ours). The ground spawn on its tile is
 * separate and stays.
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
 *
 * The barrels, nets and the sack of data/take-from.json act on the tick after the arrival, without the
 * arrive delay (rsprox.net 3024: the last step on tick 4662, the rotten apple on 4663).
 */
const { afterArrival, isDelayed, ignoreInputWhenDue } = require("./ArriveDelay");
const TAKE_FROM = require("./data/take-from.json").scenery;
/** Each name and option once: several rows can share them. */
const TAKE_FROM_CLICKS = [...new Map(TAKE_FROM.map(({ name, option }) => [`${name}|${option}`, [name, option]])).values()];

const SPADE_SOUND = 2733;
const SPADE_RESPAWN_TICKS = 77;
const NO_ROOM = "You haven't got room to hold that.";
const HAVE_SPADE = "You already have a spade.";

let core;
/** Loc id -> its row in data/take-from.json. */
let rows = null;

/** Players whose staying item (the net or the king worm) is on its way, until the tick it arrives. */
const stayingReaching = { net: new WeakSet(), kingWorm: new WeakSet() };
/** Tiles whose spade is taken and not back yet. */
const takenSpades = new Set();

function takeStaying(event, loc, itemId, reaching) {
  const { player } = event;
  if (event.objectId !== core.CacheDefinitions.getLocId(loc)) return false;
  if (reaching.has(player) || isDelayed(core, player)) return;
  if (player.getInventory().getFreeSlots() < 1) return void player.sendMessage(NO_ROOM);
  afterArrival(core, player, () => reachForStaying(player, itemId, reaching));
}

/** The animation now; the item on the next tick, and no new take until the tick after. */
function reachForStaying(player, itemId, reaching) {
  reaching.add(player);
  player.performAnimation(new core.Animation(core.CacheDefinitions.getSeqId("human_pickupfloor")));
  let delivered = false;
  core.TaskManager.submit(new (class extends core.Task {
    execute() {
      if (delivered) return void this.stop();
      delivered = true;
      if (!player.isRegistered() || player.getInventory().getFreeSlots() < 1) return void this.stop();
      player.getInventory().adds(itemId, 1);
      core.Sounds.sendSound(player, core.Sound.PICK_UP_ITEM);
    }

    stop() {
      super.stop();
      reaching.delete(player);
    }
  })(1));
}

function takeNet(event) {
  return takeStaying(event, "net", core.ItemIdentifiers.SMALL_FISHING_NET, stayingReaching.net);
}

function takeKingWorm(event) {
  return takeStaying(event, "aerial_fishing_king_worm", core.ItemIdentifiers.KING_WORM, stayingReaching.kingWorm);
}

const tileKey = (location) => `${location.getX()},${location.getY()},${location.getZ()}`;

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

function rowFor(objectId) {
  rows ??= new Map(TAKE_FROM.map((row) => [core.CacheDefinitions.getLocId(row.loc), row]));
  return rows.get(objectId);
}

/** The item this scenery keeps back from a player who has one: the row's own, or any pickaxe Mining knows. */
function alreadyHas(api, player, { unless }, itemId) {
  if (unless === "carried") return player.getInventory().contains(itemId);
  return unless === "pickaxe" && [...player.getInventory().getValidItems(), ...player.getEquipment().getValidItems()].some((item) => {
    const request = { player, itemId: item.getId(), pickaxe: null };
    api.emitCustomEvent("mining:pickaxe", request);
    return request.pickaxe !== null;
  });
}

/** The row's line in the chat, or in a box, with the item's picture once it is taken. */
function say(player, row, text, itemId = null) {
  if (!row.box) return void player.sendMessage(text);
  const { DialogueChainBuilder, ItemStatementDialogue, StatementDialogue, EndDialogue } = core;
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
    itemId === null ? new StatementDialogue(0, text) : new ItemStatementDialogue(0, itemId, text), new EndDialogue(1),
  ));
}

/** One item a click. The core drops a click on a loc that somebody else has just emptied. */
function takeFrom(api, { player, object, objectId }) {
  const row = rowFor(objectId);
  if (!row || !object) return false;
  const itemId = core.CacheDefinitions.getObjId(row.item);
  const at = object.getLocation();
  const nothing = row.tile && (at.getX() !== row.tile[0] || at.getY() !== row.tile[1]);
  const again = (nothing || alreadyHas(api, player, row, itemId)) && row.again;
  // Not fullBoolean: a stack at its limit takes no more either, whatever slots are free.
  const full = player.getInventory().getAddableAmount(new core.Item(itemId, 1)) < 1 && (row.full ?? NO_ROOM);
  // Camdozaal's transcript asks for the free space first; a sack with nothing for the player asks for none.
  const refusal = row.box ? full || again : again || full;
  if (refusal) return void say(player, row, refusal);
  if (row.empty && Math.random() * row.empty.oneIn < 1) emptyFor(player, object, row.empty);
  if (row.animation) player.performAnimation(new core.Animation(core.CacheDefinitions.getSeqId(row.animation)));
  player.getInventory().adds(itemId, 1);
  if (row.taken) say(player, row, row.taken, itemId);
}

/** The empty version for everybody, and the full one again `ticks` later. */
function emptyFor(player, object, { loc, ticks, line }) {
  const empty = new core.GameObject(core.CacheDefinitions.getLocId(loc),
    object.getLocation().clone(), object.getType(), object.getFace(), object.getPrivateArea?.() ?? null);
  core.TaskManager.submit(new core.TimedObjectReplacementTask(object, empty, ticks, true));
  if (line) player.getPacketSender().sendTypedMessage(core.ChatType.SPAM, line);
}

module.exports = {
  name: "SceneryTake",
  description: "Taking small fishing nets and Molch Island's king worms, which stay for the next taker, the spade in Rimmington mine and its other places, which comes back 77 ticks after it is taken, and what barrels, nets and a sack hold: the Lady Zay's apples and tar, Piscatoris's seaweed, Cam Torum's pickaxes and the knife by the Mage Arena.",
  register(api) {
    core = api.core;
    ignoreInputWhenDue(api);
    api.onObjectInteraction("<col=ff9040>Small fishing net</col>", { Take: takeNet });
    api.onObjectInteraction("<col=ff9040>King worm</col>", { Take: takeKingWorm });
    api.onObjectInteraction("Spade", { Take: takeSpade });
    for (const [name, option] of TAKE_FROM_CLICKS) api.onObjectInteraction(name, { [option]: takeFrom.bind(null, api) });
  },
};
