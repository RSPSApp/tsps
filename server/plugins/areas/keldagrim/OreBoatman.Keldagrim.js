/**
 * The Dwarven Boatman who ships gold ore to the bank, by Dondakan the Dwarf after Between a Rock...
 * (https://oldschool.runescape.wiki/w/Dwarven_Boatman_(ore_hauler) and its transcript). He keeps 20% of the ore, rounded
 * down, plus one; 10% plus one when the Ring of Charos(a) talks him down. The words are the transcript's; this answers its
 * conditions, fills its numbers and ships the ore when the player agrees.
 *
 * Ours, as no recording was found: the ore is in the bank at once ("with my next shipment"), with the sound any deposit
 * makes; noted ore is not offered; the ring lowers the price only by its own [Charm] option, and with no room in the bank
 * that option too ends in his question about the space, which the transcript has for the other one only.
 */
const PAGE = "Dwarven Boatman (ore hauler)";
const CHARM = "[Charm] It all seems a bit expensive, really.";
const NO_ROOM = "If the player does not have sufficient bank space or is an Ultimate Ironman:";
const NUMBER = "[number]";
const DEAL = "Excellent, it's been good doing business with you!";
/** What he keeps for himself, on top of one ore. */
const SHARE = 0.2;
const CHARMED_SHARE = 0.1;
/** A deposit without the bank's own screen, which asks for no PIN. */
const SOURCE = "deposit-box";
/**
 * How far apart they can be and still do business (ours): he may finish a walk of his own with the menu open, at most from
 * one end of his 5 tiles about his post to the other.
 */
const TALK_DISTANCE = 11;

let api;
/** Player -> { ore, kept } he last named. */
const offers = new WeakMap();

const isHauler = (event) => event.playing?.page === PAGE;
const gold = () => api.core.ItemIdentifiers.GOLD_ORE;
const oreHeld = (player) => player.getInventory().getAmount(gold());
const keeps = (ore, share) => Math.floor(ore * share) + 1;
/** What reaches the bank of this much ore. */
const ships = (ore, share) => ore - keeps(ore, share);

function wearsCharos(player) {
  const { Equipment, ItemIdentifiers } = api.core;
  return player.getEquipment().get(Equipment.RING_SLOT)?.getId() === ItemIdentifiers.RING_OF_CHAROS_A_;
}

function hasRoom(player, amount) {
  const query = { player, mode: "none" };
  api.emitCustomEvent("ironman:mode", query);
  if (query.mode === "ultimate") return false;
  const { Bank, Item } = api.core;
  const bank = player.getBank(Bank.getTabForItem(player, gold()));
  const ore = new Item(gold(), amount);
  return bank.canTake(ore) && bank.getAddableAmount(ore) >= amount;
}

function condition(event) {
  if (!isHauler(event)) return null;
  const { player, text } = event;
  switch (text) {
    case "If the player has no gold ore:": return oreHeld(player) === 0;
    case "If the player has 1 gold ore:": return oreHeld(player) === 1;
    case "If the player is wearing the Ring of Charos(a):": return wearsCharos(player);
    case NO_ROOM: return !hasRoom(player, ships(oreHeld(player), SHARE));
    default: return null;
  }
}

/** With no room the [Charm] option gets the other one's lines about it. */
function charm(choice) {
  if (!isHauler(choice) || choice.option !== CHARM) return;
  if (hasRoom(choice.player, ships(oreHeld(choice.player), CHARMED_SHARE))) return;
  choice.steps = noRoomSteps.get(choice.player) ?? [];
}

/** Player -> his lines about the bank's space, from the menu shown. */
const noRoomSteps = new WeakMap();

function rememberNoRoom(menu) {
  if (!isHauler(menu)) return;
  const steps = menu.options.flatMap((option) => option.steps ?? []).find((step) => step.text === NO_ROOM)?.steps;
  if (steps) noRoomSteps.set(menu.player, steps);
}

/** Names the ore carried, then what he keeps and what goes to the bank. */
function fillNumbers(line) {
  const parts = line.text.split(NUMBER);
  const ore = oreHeld(line.player);
  if (parts.length === 2) line.text = parts.join(ore);
  if (parts.length !== 3) return;
  const kept = keeps(ore, line.text.startsWith("Alright.") ? CHARMED_SHARE : SHARE);
  offers.set(line.player, { ore, kept });
  line.text = `${parts[0]}${kept}${parts[1]}${ore - kept}${parts[2]}`;
}

/** Whether the two are still talking: a move other than a walk, a death or his leaving the world closes no chatbox. */
function stillTogether(player, npc) {
  return player.isRegistered() && player.getHitpoints() > 0 && npc?.isRegistered() === true && npc.getHitpoints() > 0
    && player.getPrivateArea() === npc.getPrivateArea()
    && player.getLocation().isWithinDistance(npc.getLocation(), TALK_DISTANCE);
}

/** Ships the ore he named and takes his share; false when they were parted, it is no longer all there, or it can't be banked. */
function ship(player, npc) {
  const { ore, kept } = offers.get(player) ?? {};
  offers.delete(player);
  if (!ore || !stillTogether(player, npc) || oreHeld(player) < ore || !hasRoom(player, ore - kept)) return false;
  if (api.emitCanBank(player, SOURCE) === false) return false;
  const inventory = player.getInventory();
  const before = oreHeld(player);
  api.core.Bank.deposit(player, gold(), inventory.getSlotForItemId(gold()), ore - kept, true);
  if (oreHeld(player) === before) return false;
  inventory.deleteNumber(gold(), kept);
  return true;
}

function speak(line) {
  if (!isHauler(line)) return;
  if (line.text.startsWith(DEAL)) line.skip = !ship(line.player, line.npc);
  else fillNumbers(line);
}

function attach(pluginApi) {
  bind(pluginApi);
  api.onNpcDialogueCondition(condition);
  api.onCustomEvent("npc-dialogue:menu", rememberNoRoom);
  api.onCustomEvent("npc-dialogue:choice", charm);
  api.onCustomEvent("npc-dialogue:line", speak);
}

function bind(pluginApi) {
  api = pluginApi;
}

module.exports = { attach, keeps };
