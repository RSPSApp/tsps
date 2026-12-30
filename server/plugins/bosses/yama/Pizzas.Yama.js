/**
 * Showing pizzas to Yama on his throne (Wiki: Transcript:Yama). He eats half of a full one, on
 * "Yes." or, by the contract, on "No."; a refusal is remembered, and only then does a burnt
 * pizza get taken and incinerated. Halves are scorned. The handover is bound to the pizza that
 * was offered. 100 noted pineapple pizzas buy the fight outright instead. The walking-away /
 * teleporting after-showing variants are not wired.
 */
const { startTranscript, loadTranscripts } = require("../../quests/QuestRuntime");
const Common = require("./Common.Yama");
const Domain = require("./Domain.Yama");

/** Set once the player has said "No." to handing Yama a pizza. */
const REFUSED_ATTRIBUTE = "yama:pizza-refused";

const PLAIN_SLUG = "using-items-on-yama-plain-pizza";
/** Unnoted pizzas only: a note is not a pizza he can be handed. */
const VARIANTS = new Map([
  [2289, PLAIN_SLUG],
  [2293, "using-items-on-yama-meat-pizza"],
  [2297, "using-items-on-yama-anchovy-pizza"],
  [2301, "using-items-on-yama-pineapple-pizza"],
  [2305, "using-items-on-yama-burnt-pizza"],
]);
const HALF_PIZZAS = new Set([2291, 2295, 2299, 2303]);
const HALVES = new Map([[2289, 2291], [2293, 2295], [2297, 2299], [2301, 2303]]);
const BURNT_PIZZA = 2305;
/** 100 noted pineapple pizzas offered at once buy the fight outright (Wiki: Transcript:Yama). */
const NOTED_PINEAPPLE = 2302;
const NOTED_OFFER = 100;
const NOTED_VARIANT = "using-items-on-yama-100-noted-pineapple-pizzas";
const BURN_MESSAGE = "The Pineapple pizza burns up and Yama breathes a contented sigh...";
/** Players who have offered the noted stack in their current talk. */
const notedOffers = new WeakSet();
/** The menu options a variant words as "same as above": they are the plain pizza's. */
const BORROWED = new Map([
  ["using-items-on-yama-meat-pizza", ["Yes.", "No."]],
  ["using-items-on-yama-anchovy-pizza", ["Yes.", "No."]],
  ["using-items-on-yama-pineapple-pizza", ["No."]],
]);
const PIZZA_PROMPT = "Hand Yama the pizza?";
const EATS_ACTION = "Yama eats half of the pizza.";
const INCINERATES_MESSAGE = "Yama begrudgingly takes the pizza and incinerates it.";
const HISTORY_CONDITION = /has (not )?previously tried to deny Yama a pizza/;

/** The pizza each player has offered in their current talk: { item, id }. */
const offers = new WeakMap();

const isSeatedYama = (npcId) => npcId === Common.data.npcs.throneYama;

function borrowPlainOptions(api, steps, texts) {
  const plain = loadTranscripts(api)?.["Yama"]?.variants?.[PLAIN_SLUG]?.find((step) => step.type === "choice");
  if (!plain) return steps;
  return steps.map((step) => step.type !== "choice" ? step : {
    ...step,
    options: step.options.map((option) => texts.includes(option.text)
      ? { ...option, steps: plain.options.find((entry) => entry.text === option.text)?.steps ?? option.steps }
      : option),
  });
}

/** The offered pizza, if it is still carried. */
function offeredSlot(player) {
  const offer = offers.get(player);
  offers.delete(player);
  if (!offer) return -1;
  const at = player.getInventory().getItems().indexOf(offer.item);
  return at >= 0 && offer.item.getId() === offer.id ? at : -1;
}

/** The talk is over without a handover: the pizza he was offered is gone. */
function breakOff(player) {
  player.getDialogueManager().reset();
  player.getPacketSender().sendInterfaceRemoval();
}

function attachPizzas(api) {
  api.persistAttribute(REFUSED_ATTRIBUTE, false);
  api.onItemOnNpc((event) => {
    const { player, itemId, slot } = event;
    const npc = event.target ?? event.npc ?? null;
    const npcId = npc?.getContentId?.(player) ?? event.npcId ?? npc?.getId?.();
    if (!player || event.handled || !isSeatedYama(npcId) || !Domain.sessionOf(player)) return;
    if (itemId === NOTED_PINEAPPLE) {
      // The whole stack is the offer: fewer than 100 noted pizzas buy nothing.
      if (player.getInventory().getAmount(NOTED_PINEAPPLE) < NOTED_OFFER) return;
      const item = player.getInventory().getItems()[slot];
      if (item?.getId() !== NOTED_PINEAPPLE) return;
      notedOffers.add(player);
      event.handled = startTranscript(api, player, npcId, "Yama", NOTED_VARIANT, null, npc) !== false;
      if (!event.handled) notedOffers.delete(player);
      return;
    }
    const variant = VARIANTS.get(itemId) ?? (HALF_PIZZAS.has(itemId) ? "using-items-on-yama-any-half-pizza" : null);
    if (!variant) return;
    const item = player.getInventory().getItems()[slot];
    if (item?.getId() !== itemId) return;
    offers.set(player, { item, id: itemId });
    const borrowed = BORROWED.get(variant);
    event.handled = startTranscript(api, player, npcId, "Yama", variant,
      borrowed ? (steps) => borrowPlainOptions(api, steps, borrowed) : null, npc) !== false;
  });
  api.onCustomEvent("npc-dialogue:choice", (event) => {
    if (!isSeatedYama(event?.npcId) || event.prompt !== PIZZA_PROMPT || event.option !== "No.") return;
    event.player.setAttribute(REFUSED_ATTRIBUTE, true);
  });
  api.onNpcDialogueCondition(({ player, text }) => {
    const match = HISTORY_CONDITION.exec(String(text ?? ""));
    if (!match) return null;
    const refused = player.getAttribute(REFUSED_ATTRIBUTE) === true;
    return match[1] ? !refused : refused;
  });
  api.onCustomEvent("npc-dialogue:action", (event) => {
    if (!event?.player || !isSeatedYama(event.npcId)) return;
    if (event.kind === "message" && event.text === BURN_MESSAGE) {
      // Accepted: the stack burns and the fight begins a tick later, contract or none.
      if (!notedOffers.delete(event.player)) return;
      const { player } = event;
      const session = Domain.sessionOf(player);
      const inventory = player.getInventory();
      if (!session || session.fight || inventory.getAmount(NOTED_PINEAPPLE) < NOTED_OFFER) {
        event.handled = true;
        event.end = true;
        breakOff(player);
        return;
      }
      inventory.deleteNumber(NOTED_PINEAPPLE, NOTED_OFFER);
      Common.later(1, () => require("./Fight.Yama").challenge(session));
      return;
    }
    const eats = event.text === EATS_ACTION;
    if (!eats && !(event.kind === "message" && event.text === INCINERATES_MESSAGE)) return;
    const { player } = event;
    const inventory = player.getInventory();
    const at = offeredSlot(player);
    const id = at >= 0 ? inventory.getItems()[at].getId() : -1;
    if (eats ? !HALVES.has(id) : id !== BURNT_PIZZA) {
      event.handled = true;
      event.end = true;
      breakOff(player);
      return;
    }
    if (eats) {
      inventory.setItem(at, new Common.core.Item(HALVES.get(id), 1));
      inventory.refreshItems();
    } else inventory.deleteAtSlot(at, 1);
  });
}

module.exports = { attachPizzas, REFUSED_ATTRIBUTE };
