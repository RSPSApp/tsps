// The fish in the nets. Each player has 250 of their own over a boat's nets, whichever they work
// (Wiki, Trawling net 15434851), until they collect them: into the inventory or the boat's hold.
// Leaving the boat loses them; the logout button and a server that shuts down put them in the hold as far as there
// is room.
const common = require("./Common.Trawling");
const access = require("./Access.Trawling");
const cargo = require("../Cargo.Sailing");
const { packIntoHold } = require("./Crates.Trawling");
const netsOnBoat = require("./Nets.Trawling");

const CAPACITY = 250;
/** An Ironman's "don't ask again" for another's hold: for good, or until they log out. */
const WARNING_ATTRIBUTE = "sailing:ironman-hold-warning-off";
const SESSION_ATTRIBUTE = "sailing:ironman-hold-warning-off-session";

/** Word for word (docs/deep-sea-trawling.md, Lines), but for those marked ours. */
const TO_INVENTORY = "Collect to your inventory.";
const TO_HOLD = "Send to the cargo hold.";
const LEAVE = "Leave them.";
const TAKEN = "You take some fish from the nets.";
const TAKEN_ALL = "You take all of the fish from the nets.";
const EMPTIED = "You empty the nets into the cargo hold.";
const EMPTIED_SOME = "You empty the nets into the cargo hold, but there was not enough space in there to do so entirely.";
const LEAVING = "You have fish in the trawling nets. If you leave, they will be discarded.";
const IRONMAN_WARNING = "As an Ironman any items you deposit into another player's cargo hold cannot be reclaimed.";
const NUMBERS = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
/** Ours. */
const LEAVING_QUESTION = "Leave the boat and discard the fish?";
const LEAVE_ANYWAY = "Leave anyway.";
const STAY = "Stay on the boat.";
const NOTHING = "There are no fish in the nets.";
const NO_ROOM = "You don't have enough inventory space.";
const IRONMAN_HOLD = "You can't put fish into an Ironman's cargo hold.";

/** The tick each player's logout button last got past every refusal on. */
const pressed = new WeakMap();

/** Each player's fish: the boat they were caught from, and item ids to amounts. */
const stores = new Map();

function storeOf(player) {
  return stores.get(player)?.fish;
}

function count(player) {
  return [...(storeOf(player)?.values() ?? [])].reduce((total, amount) => total + amount, 0);
}

/** Puts a catch into the player's nets: how many of it fitted. */
function add(player, boat, itemId, amount) {
  if (stores.get(player)?.boat !== boat) stores.set(player, { boat, fish: new Map() });
  const fitted = Math.min(amount, CAPACITY - count(player));
  if (fitted > 0) {
    const fish = storeOf(player);
    fish.set(itemId, (fish.get(itemId) ?? 0) + fitted);
  }
  return fitted;
}

function discard(player) {
  stores.delete(player);
}

/** Moves the player's fish out through `take(itemId, amount)`, which says how many went. */
function moveOut(player, take) {
  const fish = storeOf(player);
  let moved = 0;
  for (const [itemId, amount] of [...(fish ?? [])]) {
    const taken = take(itemId, amount);
    moved += taken;
    if (taken >= amount) fish.delete(itemId);
    else fish.set(itemId, amount - taken);
  }
  if (count(player) === 0) discard(player);
  return moved;
}

function toInventory(player) {
  const { Item } = common.core();
  const inventory = player.getInventory();
  const moved = moveOut(player, (itemId, amount) => {
    const taken = Math.min(amount, inventory.getFreeSlots());
    if (taken > 0) inventory.addItem(new Item(itemId, taken));
    return taken;
  });
  player.sendMessage(moved === 0 ? NO_ROOM : count(player) > 0 ? TAKEN : TAKEN_ALL);
}

/** Puts the player's fish into the hold of the boat they are on, by tens into its empty crates: how many went in. */
function storeInHold(player, boat) {
  const { PluginManager, Sailing } = common.core();
  const [owned, captain] = [Sailing.ownedOf(boat), Sailing.ownerOf(boat)];
  if (!owned || !captain) return 0;
  const moved = moveOut(player, (itemId, amount) => {
    const packed = packIntoHold(owned, itemId, amount);
    return packed + cargo.store(owned, itemId, amount - packed);
  });
  if (moved > 0) PluginManager.emitCustomEvent("sailing:cargo-changed", { player: captain, boat: owned });
  return moved;
}

function toHold(player, boat) {
  const { BoatManager, Sailing } = common.core();
  if (BoatManager.getBoatAboard(player) !== boat || !Sailing.ownedOf(boat)) return;
  const moved = storeInHold(player, boat);
  player.sendMessage(moved === 0 ? cargo.fullLine(Sailing.ownedOf(boat))
    : count(player) > 0 ? EMPTIED_SOME : EMPTIED);
}

/** The hold, chosen: an Ironman on another's boat is asked first, for what goes in is not theirs any more. */
function chooseHold(player, boat) {
  const captain = common.core().Sailing.ownerOf(boat);
  if (!captain) return;
  if (!access.mayUseHold(player, captain)) {
    player.sendMessage(IRONMAN_HOLD);
    return;
  }
  const asks = access.losesWhatTheyStore(player, captain)
    && player.getAttribute(WARNING_ATTRIBUTE) !== true && player.getAttribute(SESSION_ATTRIBUTE) !== true;
  if (!asks) {
    toHold(player, boat);
    return;
  }
  const proceed = (attribute) => () => {
    if (attribute) player.setAttribute(attribute, true);
    toHold(player, boat);
  };
  common.api().sendMultiChatboxPrompt(player, IRONMAN_WARNING,
    "Proceed anyway.", proceed(),
    "Proceed anyway, and don't ask again.", proceed(WARNING_ATTRIBUTE),
    "Proceed anyway, and don't ask again this session.", proceed(SESSION_ATTRIBUTE));
}

/** A net's Collect-from, from either net: both are emptied. */
function collect(player, boat) {
  const total = count(player);
  if (total === 0) {
    player.sendMessage(NOTHING);
    return;
  }
  const aboard = () => common.core().BoatManager.getBoatAboard(player) === boat;
  // Small numbers are words ("six", W1Qb5fZe0TY) and 17 is not (x0dNC52h7k8, 20 s). Ours: words up to ten, and the wording
  // for a single fish and for a boat with one net.
  const fish = total === 1 ? "There is one fish" : `There are ${NUMBERS[total] ?? total} fish`;
  const where = netsOnBoat.netsOn(boat).length > 1 ? "across the two nets on the boat" : "in the net on the boat";
  common.api().sendMultiChatboxPrompt(player, `${fish} ${where}.`,
    TO_INVENTORY, () => { if (aboard()) toInventory(player); },
    TO_HOLD, () => { if (aboard()) chooseHold(player, boat); },
    LEAVE, () => {});
}

/**
 * Before going ashore with fish in the nets: the box, then the question (ours: what follows the box
 * is on no recording or video). False, asking nothing, when there are none; else `proceed` runs on a yes.
 */
function warnLeaving(player, proceed) {
  if (count(player) === 0) return false;
  const { ActionDialogue, DialogueChainBuilder, StatementDialogue } = common.core();
  player.getDialogueManager().startDialogues(new DialogueChainBuilder()
    .add(new StatementDialogue(0, LEAVING))
    .add(new ActionDialogue(1, { execute: () => common.api().sendMultiChatboxPrompt(player, LEAVING_QUESTION,
      LEAVE_ANYWAY, proceed, STAY, () => {}) })));
  return true;
}

/** Who is on their way ashore, by the boat they step off: a boarding later is another boat, whatever became of this. */
const landings = new WeakMap();

/** The player starts to go ashore from `boat`, or with none given is ashore or stays aboard after all. */
function setLanding(player, boat) {
  if (boat) landings.set(player, boat);
  else landings.delete(player);
}

/**
 * Whether a net on `boat` rests for `player`, since they are on their way ashore, or the captain is, who takes the boat
 * along. What it caught now would be lost, and after the question that `warnLeaving` asks.
 */
function restsForLanding(player, boat) {
  return landings.get(player) === boat || landings.get(common.core().Sailing.ownerOf(boat)) === boat;
}

function left({ player }) {
  discard(player);
}

function loggedOut({ player }) {
  discard(player);
}

function logoutPressed({ player }) {
  pressed.set(player, common.clock());
}

/** Puts the player's fish into the hold of the boat they are on, unasked, so an Ironman's never into another player's. */
function saveToHold(player) {
  const { BoatManager, Sailing } = common.core();
  const boat = BoatManager.getBoatAboard(player);
  const captain = boat && Sailing.ownerOf(boat);
  if (!captain || !access.mayUseHold(player, captain) || access.losesWhatTheyStore(player, captain)) return;
  storeInHold(player, boat);
}

/**
 * The logout button (Wiki, 15435465): the fish go into the hold as far as there is room; the rest is
 * lost as the player leaves. A press can still be held back by whoever hears "logout:delay" next
 * (Deadman's timer), so they move only as the player leaves, which a press does on its own tick; no other
 * way out of the game has one.
 */
function leavingWorld({ player, source }) {
  if (source !== "logout" || pressed.get(player) !== common.clock() || count(player) === 0) return;
  saveToHold(player);
}

/** Ours: a server that shuts down does for everyone what the logout button does. It saves the players after this. */
function shuttingDown() {
  common.eachSession("saving the fish in a player's nets", stores, saveToHold);
}

function attach(api) {
  api.persistAttribute(WARNING_ATTRIBUTE, false);
  // Disembarking, teleporting, sinking, dying and logging out: a captain's and a guest's.
  api.onCustomEvent("sailing:left", left);
  api.onCustomEvent("sailing:guest-left", left);
  api.onPlayerLogout(loggedOut);
  api.onCustomEvent("logout:delay", logoutPressed);
  api.onPlayerDisconnect(leavingWorld);
  api.onServerShutdown(shuttingDown);
}

module.exports = { attach, add, count, collect, storeOf, discard, warnLeaving, setLanding, restsForLanding, CAPACITY };
