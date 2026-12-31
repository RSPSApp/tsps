/**
 * Captain Barnaby's ferry (https://oldschool.runescape.wiki/w/Captain_Barnaby).
 *
 * Each captain's destination options (revision 241 replaced Pay-fare with
 * "Ardougne", "Brimhaven" and "Rimmington") and his Talk-to dialogue sail
 * between the three docks for 30 coins, halved to 15 while any Karamja gloves
 * are worn. With a Ring of charos(a) worn, Talk-to's "[Charm] Or I could pay you nothing at all..." sails free
 * (Wiki: "Going through his dialogue with a Ring of Charos(a) equipped will make the trip there and back free.").
 */
const { ItemIdentifiers } = require("../../src/main/typescript/elvarg/util/ItemIdentifiers");
const { Equipment } = require("../../src/main/typescript/elvarg/game/model/container/impl/Equipment");
// rsprox 224/01440.txt ticks 15777-15780 (Ardougne to Brimhaven): "You pay Captain Barnaby 30 coins." with
// the fade, then three ticks later "You board the ship and sail to Brimhaven." and the move onto the
// ship's deck (2775,3233,1). Ardougne lands on its ship's deck too (2683,3263,1). The other boarding
// lines are the transcript's. Rimmington lands on deck before the gangplank (rsprox.com e57070ebe74b41f9bae223cace785a1c t3832-3837).
const { tileOf } = require("./LastClick");
const FERRY_ROUTES = require("./data/ferries.json").routes;
const DIALOGUES = require("../../data/definitions/npc-dialogues.json");

const BASE_FARE = 30;
const GLOVES_FARE = 15;

// `variant` is the dock's Talk-to transcript in npc-dialogues.json.
const PORTS = [
  { name: "Ardougne", route: "barnaby-ardougne", variant: "standard-dialogue-if-the-player-is-on-the-dock-in-east-ardougne" },
  { name: "Brimhaven", route: "barnaby-brimhaven", variant: "standard-dialogue-if-the-player-is-on-the-dock-in-brimhaven" },
  { name: "Rimmington", route: "barnaby-rimmington", variant: "standard-dialogue-if-the-player-is-on-the-dock-in-rimmington" },
];

// The transcript's "You board the ship and sail to <port>." message steps.
const BOARD_MESSAGE = /^You board the ship and sail to (.+)\.$/;
const NO_FARE_CONDITION = "If the player does not have 30 coins:";
const CHAROS_CONDITION = "If wearing the Ring of Charos(a):";
// The boarding messages under each dock's "[Charm]" option (npc-dialogues.json, Captain Barnaby): free.
const CHARM_BOARD_STEPS = new Set(["uzKhEQ", "GcZwOU", "t19V4d", "cmk7DM", "5gJXnE", "fep9oV"]);
const CHAROS_RINGS = new Set([ItemIdentifiers.RING_OF_CHAROS_A_, ItemIdentifiers.RING_OF_CHAROS_A__2].filter(Number.isInteger));

const KARAMJA_GLOVES = new Set([
  ItemIdentifiers.KARAMJA_GLOVES,
  ItemIdentifiers.KARAMJA_GLOVES_1,
  ItemIdentifiers.KARAMJA_GLOVES_2,
  ItemIdentifiers.KARAMJA_GLOVES_3,
  ItemIdentifiers.KARAMJA_GLOVES_4,
  ItemIdentifiers.KARAMJA_GLOVES_1_2,
  ItemIdentifiers.KARAMJA_GLOVES_2_2,
  ItemIdentifiers.KARAMJA_GLOVES_3_2,
].filter(Number.isInteger));

let api = null;

function fareFor(player) {
  const gloves = player.getEquipment?.()?.get?.(Equipment.HANDS_SLOT)?.getId?.();
  return KARAMJA_GLOVES.has(Number(gloves ?? -1)) ? GLOVES_FARE : BASE_FARE;
}

function wearsCharos(player) {
  return CHAROS_RINGS.has(Number(player.getEquipment?.()?.get?.(Equipment.RING_SLOT)?.getId?.() ?? -1));
}

function sail(player, port, fare) {
  const inventory = player.getInventory();
  if (inventory.getAmount(ItemIdentifiers.COINS) < fare) {
    player.sendMessage("You don't have enough coins for that fare.");
    return;
  }
  if (!api.core.TeleportHandler.checkReqs(player, new api.core.Location(...FERRY_ROUTES[port.route].to))) {
    return;
  }
  const voyage = { player, from: tileOf(player), route: port.route, handled: false };
  api.emitCustomEvent("ferries:travel", voyage);
  if (!voyage.handled) return;
  if (fare <= 0) return;
  inventory.deleteNumber(ItemIdentifiers.COINS, fare);
  inventory.refreshItems();
  player.sendMessage(`You pay Captain Barnaby ${fare} coins.`);
}

function portNamed(name) {
  return PORTS.find((port) => port.name === name) ?? null;
}

function isBarnaby(event) {
  return event.definition?.getName?.() === "Captain Barnaby";
}

/** The clicked option is the destination's name. */
function sailToOption(event) {
  const port = portNamed(event.definition?.getActions?.()?.[event.clickType - 1]);
  if (port) sail(event.player, port, fareFor(event.player));
}

/** Each dock's captain offers the other two ports, so the one he lacks is where he stands. */
function selectDockVariant(event) {
  const actions = isBarnaby(event) ? event.definition.getActions?.() ?? [] : [];
  if (!actions.some(portNamed)) return null;
  return PORTS.find((port) => !actions.includes(port.name))?.variant ?? null;
}

function answerFareCondition(event) {
  if (isBarnaby(event) && event.text === CHAROS_CONDITION) return wearsCharos(event.player);
  if (!isBarnaby(event) || event.text !== NO_FARE_CONDITION) return null;
  return event.player.getInventory().getAmount(ItemIdentifiers.COINS) < fareFor(event.player);
}

/**
 * The transcript puts the "[Charm]" option in a menu of its own after the paid menu, behind "If wearing the Ring of
 * Charos(a):", and the paid menu's options all end, so it is never reached. Offer it in the paid menu, guarded by that
 * condition (answered from the worn ring when the menu is drawn): the dock variant's own option node, with its steps.
 */
function charmOption(variantName) {
  const record = DIALOGUES?.["Captain Barnaby"]?.variants?.[variantName] ?? [];
  for (const step of record) {
    const option = (step.options ?? []).find((candidate) => String(candidate.text ?? "").startsWith("[Charm]"));
    if (option) return option;
  }
  return null;
}

function offerCharm(notice) {
  if (!isBarnaby(notice) || !Array.isArray(notice.options)) return;
  if (!notice.options.some((option) => option.text === "I'm good thanks.")) return;
  if (notice.options.some((option) => String(option.text ?? "").startsWith("[Charm]"))) return;
  const variant = selectDockVariant(notice);
  const charm = variant ? charmOption(variant) : null;
  if (charm) notice.options = [...notice.options, { ...charm, condition: CHAROS_CONDITION }];
}

function boardFromDialogue(event) {
  const port = isBarnaby(event) ? portNamed(BOARD_MESSAGE.exec(String(event.text ?? ""))?.[1]) : null;
  if (!port) return;
  event.handled = true;
  event.end = true;
  const { player, npc, startedOn, stepId } = event;
  // The talk's last click follows the ferries' rules for one; the fare is asked as he sails.
  api.emitCustomEvent("ferries:beside", { player, npc, startedOn, action: () => {
    const charmed = CHARM_BOARD_STEPS.has(stepId);
    if (charmed && !wearsCharos(player)) return;
    sail(player, port, charmed ? 0 : fareFor(player));
  } });
}

module.exports = {
  name: "BarnabyFerry",
  description: "Captain Barnaby's ferry from the Ardougne, Brimhaven and Rimmington docks, with his dialogue and a fade between ports.",
  members: true,
  _test: { fareFor, sail, sailToOption, selectDockVariant, answerFareCondition, boardFromDialogue, offerCharm, PORTS },
  register(pluginApi) {
    api = pluginApi;
    api.onNpcInteraction("Captain Barnaby", { Ardougne: sailToOption, Brimhaven: sailToOption, Rimmington: sailToOption });
    api.onNpcDialogueVariant(selectDockVariant);
    api.onNpcDialogueCondition(answerFareCondition);
    api.onCustomEvent("npc-dialogue:action", boardFromDialogue);
    api.onCustomEvent("npc-dialogue:menu", offerCharm);
  },
};
