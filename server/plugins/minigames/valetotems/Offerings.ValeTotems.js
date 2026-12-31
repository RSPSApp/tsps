"use strict";

/**
 * The offerings ents leave at a totem (Claim, Inspect) and the Vale offerings they become
 * (Rummage, Hasty-rummage, Inspect).
 *
 * Captures (rsprox, Auburn Valley):
 * - Claim: a tick after arriving, human_pickupfloor with sound 2582, "You collect 40
 *   offerings." and the pile's varbit back to 0. Inspect: "There are ten offerings here.".
 *   RSProx 20261109T224258-5ab63b4 (rev 242): Inspect is an objectbox with the offerings
 *   ("There are 100 offerings here.", tick 739; "There are 20 offerings here.", tick 1139), and
 *   the miniquest's claim is one too ("You collect 100 offerings.", tick 743) where the
 *   minigame's is a game message (tick 1150). Words up to ten, digits from 20 on; 11-19 are
 *   not captured (ours: digits).
 * - Rummage: 100 offerings at a time, every 2 ticks while there are enough: sound 1412, "You
 *   rummage through the offerings...", "You find some loot: 26 x Dirty arrowtips" (or "Bird
 *   nest" for one) and a research point (varp ent_totems_research_points). The first point also
 *   says "<col=229628>You now have 1 Vale Research Point!</col>" and "Ranulph offers rewards to
 *   those who help with his research.". Too few: an objectbox with the offerings, "You don't
 *   have enough offerings to rummage through.<br>You need at least 100.".
 * - Hasty-rummage: up to 500 at once, "You rummage through the offerings four times..." then one
 *   loot line per rummage.
 * - Inspect: an objectbox, "You have enough offerings to rummage through them<br><col=06600c>once
 *   </col>.<br><br>You've earned <col=06600c>0 Vale Research Points</col>." ("<col=06600c>4<br>
 *   <col=06600c>times</col>" for more).
 * Wiki ("Vale offerings"): the loot table, two nests from level 80 Fletching (the second on the
 * floor when there's no room).
 */
const ScopedTalks = require("../../world/ScopedTalks");
const Shared = require("./Shared.ValeTotems");
const State = require("./State.ValeTotems");
const Loot = require("./Loot.ValeTotems");
const Totems = require("./Totems.ValeTotems");

const { DATA } = Shared;
const CLAIM_DELAY = 1;
const RUMMAGE_TICKS = 2;
const GREEN = "<col=06600c>";
const RUMMAGE_COUNTS = ["", "", "twice", "three times", "four times", "five times"];
const NUMBER_WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];

function offeringsId() {
  return Shared.obj("ent_totems_loot");
}

function siteOf(event) {
  return State.siteOfLoc(event.objectId ?? event.object?.getId?.());
}

// A PIN prompt can outlive the click. Only the latest click may schedule a pickup,
// and only scheduled pickups need strong references for shutdown.
let requests = new WeakMap();
const pickups = new Set();

function cancel({ player }) {
  const request = requests.get(player);
  if (!request) return;
  requests.delete(player);
  pickups.delete(request);
  request.task?.stop();
}

// Keypad clicks belong to the PIN guard until it hands the request back.
function interrupted(event) {
  if (requests.get(event.player)?.task) cancel(event);
}

function shutdown() {
  for (const request of pickups) cancel(request);
  requests = new WeakMap();
}

function destination(inventory) {
  // Match ItemContainer.add's plain stack, not another stack carrying metadata.
  const stack = inventory.getItems().findIndex(item =>
    item.getId() === offeringsId() && item.getMeta() == null);
  return stack < 0 ? inventory.getEmptySlot() : stack;
}

function claim(event) {
  const { player, object } = event;
  const site = siteOf(event);
  const id = event.objectId ?? object?.getId();
  if (site == null || id !== Shared.loc(`ent_totems_site_${site}_offerings`)) return false;
  const points = State.get(player, site, "points");
  cancel(event);
  if (!points || ScopedTalks.gone(player)) return true;

  const inventory = player.getInventory();
  const slot = destination(inventory);
  const item = inventory.get(slot);
  const request = {
    player, site, points, id, object, location: object?.getLocation().clone(),
    slot, item, amount: item?.getAmount(),
    origin: player.getLocation().clone(),
    area: player.getPrivateArea?.(),
    teleport: player.getTeleportSerial?.(),
    starts: player.getTeleportStarts?.(),
    force: player.getForceMovementGeneration?.(),
    block: player.getMovementQueue().getBlockMovementGeneration(),
    busy: player.getPacketSender().getBusyWrites(),
  };
  requests.set(player, request);
  const pin = { player, feature: "vale-offerings", resume: () => schedule(request) };
  Shared.api().emitCustomEvent("bank-pin:guard", pin);
  if (!pin.locked) schedule(request);
  return true;
}

function samePile(request) {
  const { player, site, points, id, object, location } = request;
  if (State.get(player, site, "points") !== points) return false;
  // The packet listener checked the placed loc on arrival. A PIN or pickup
  // delay can outlast it, even when the replacement has the same definition.
  return !object || Shared.core().MapObjects.getPrivateArea(player, id, location) === object;
}

function current(request) {
  const { player, origin } = request;
  const queue = player.getMovementQueue();
  const sender = player.getPacketSender();
  return requests.get(player) === request && !ScopedTalks.gone(player)
    && origin.equals(player.getLocation()) && request.area === player.getPrivateArea?.()
    && request.teleport === player.getTeleportSerial?.()
    && request.starts === player.getTeleportStarts?.()
    && request.force === player.getForceMovementGeneration?.()
    && request.block === queue.getBlockMovementGeneration() && !queue.isMovementBlocked()
    && request.busy === sender.getBusyWrites() && !sender.isBusyModal()
    && (!request.task || request.opens === player.getInterfaceOpens?.())
    && player.getInterfaceId() === -1 && sender.getChatboxGroupId() === -1
    && samePile(request);
}

function schedule(request) {
  if (request.task || requests.get(request.player) !== request) return;
  if (!current(request)) return cancel(request);
  // Opening the PIN itself is expected. A later open, even if already closed,
  // replaces the pickup and must not be followed by its quest statement.
  request.opens = request.player.getInterfaceOpens?.();
  Shared.face(request.player, State.tileOf(request.site));
  pickups.add(request);
  request.task = Shared.later(CLAIM_DELAY, () => {
    pickups.delete(request);
    try {
      if (current(request)) collect(request);
    } finally {
      if (requests.get(request.player) === request) requests.delete(request.player);
    }
  });
}

function sameDestination(request) {
  const { player, slot, item, amount } = request;
  const inventory = player.getInventory();
  return destination(inventory) === slot && inventory.get(slot) === item && item?.getAmount() === amount;
}

function collect(request) {
  const { player, site, points } = request;
  if (!sameDestination(request)) return;
  if (request.slot < 0) {
    player.sendMessage("You don't have enough inventory space.");
    return;
  }
  // The modifier is synchronous but other plugins can change the pile or pack.
  // Recheck both and fit the entire modified award before clearing the pile.
  const award = { player, minigame: "vale-totems", points };
  Shared.api().emitCustomEvent("minigame:points", award);
  if (!current(request) || !sameDestination(request)) return;
  if (!Number.isSafeInteger(award.points) || award.points <= 0) return;
  const inventory = player.getInventory();
  const reward = new (Shared.core().Item)(offeringsId(), award.points);
  if (inventory.getAddableAmount(reward) !== award.points) {
    player.sendMessage("You don't have enough inventory space.");
    return;
  }
  inventory.add(reward, false);
  State.set(player, site, { points: 0 });
  inventory.refreshItems();
  Shared.animate(player, Shared.SEQ.CLAIM);
  Shared.sound(player, Shared.SOUND.CLAIM);
  const collected = `You collect ${award.points} offerings.`;
  if (Totems.questTotem(player, site)) Shared.itemStatement(player, offeringsId(), collected);
  else player.sendMessage(collected);
  Shared.api().emitCustomEvent("vale-totems:offerings-claimed", { player, site, points });
}

function inspectPile(event) {
  const { player } = event;
  const site = siteOf(event);
  if (site == null) return false;
  const points = State.totem(player, site).points;
  Shared.itemStatement(player, offeringsId(), points === 1 ? "There is one offering here." : `There are ${NUMBER_WORDS[points] ?? points} offerings here.`);
  return true;
}

function tooFew(player) {
  Shared.itemStatement(player, offeringsId(), `You don't have enough offerings to rummage through.<br>You need at least ${DATA.rummageCost}.`);
}

/**
 * One roll: the loot, and a research point. It needs a free slot whatever the roll gives (an
 * existing stack doesn't count, as the loot isn't known in advance); false when there's no room.
 * `announce` runs once it's sure to happen.
 */
function rummageOnce(player, announce = () => {}) {
  const reward = player.getInventory().getFreeSlots() > 0 ? Loot.roll(player) : null;
  if (!reward || !Shared.hasRoomFor(player, reward.id, reward.amount)) {
    player.sendMessage("You don't have enough inventory space.");
    return false;
  }
  announce();
  player.getInventory().delete(offeringsId(), DATA.rummageCost);
  Loot.give(player, reward);
  State.count(player, "rummages");
  const points = State.researchPoints(player) + 1;
  State.setResearchPoints(player, points);
  if (points === 1) {
    player.sendMessage("<col=229628>You now have 1 Vale Research Point!</col>");
    player.sendMessage("Ranulph offers rewards to those who help with his research.");
  }
  return true;
}

function rummage({ player }) {
  if (player.getInventory().getAmount(offeringsId()) < DATA.rummageCost) {
    tooFew(player);
    return true;
  }
  Shared.startAction(player, (tick) => {
    if (tick % RUMMAGE_TICKS !== 0) return true;
    if (player.getInventory().getAmount(offeringsId()) < DATA.rummageCost) return false;
    const rummaged = rummageOnce(player, () => {
      Shared.sound(player, Shared.SOUND.RUMMAGE);
      player.sendMessage("You rummage through the offerings...");
    });
    player.getInventory().refreshItems();
    return rummaged;
  });
  return true;
}

function hastyRummage({ player }) {
  const count = Math.min(DATA.hastyRummages, Math.floor(player.getInventory().getAmount(offeringsId()) / DATA.rummageCost));
  if (count <= 0) {
    tooFew(player);
    return true;
  }
  Shared.stopAction(player);
  if (player.getInventory().getFreeSlots() <= 0) {
    player.sendMessage("You don't have enough inventory space.");
    return true;
  }
  Shared.sound(player, Shared.SOUND.RUMMAGE);
  player.sendMessage(count === 1 ? "You rummage through the offerings..." : `You rummage through the offerings ${RUMMAGE_COUNTS[count]}...`);
  for (let i = 0; i < count; i++) {
    if (!rummageOnce(player)) break;
  }
  player.getInventory().refreshItems();
  return true;
}

function inspect({ player }) {
  const count = Math.floor(player.getInventory().getAmount(offeringsId()) / DATA.rummageCost);
  const points = State.researchPoints(player);
  const times = count === 1 ? `<br>${GREEN}once</col>` : ` ${GREEN}${count}<br>${GREEN}times</col>`;
  Shared.itemStatement(player, offeringsId(),
    `You have enough offerings to rummage through them${times}.<br><br>You've earned ${GREEN}${points} Vale Research ${points === 1 ? "Point" : "Points"}</col>.`);
  return true;
}

function attach(api) {
  api.onPlayerDisconnect(cancel);
  api.onPlayerLogout(cancel);
  api.onCustomEvent("player:interaction-cleared", interrupted);
  api.onServerShutdown(shutdown);
  api.onObjectInteraction("Offerings", { Claim: claim, Inspect: inspectPile });
  api.onItemAction("Vale offerings", { Rummage: rummage, "Hasty-rummage": hastyRummage, Inspect: inspect });
}

module.exports = { attach };
