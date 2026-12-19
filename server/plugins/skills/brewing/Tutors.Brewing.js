/**
 * The brewery tutors' ale yeast (Wiki: Ale yeast; Transcript:Blandebir, Transcript:Lucrezia,
 * Transcript:Metarialus, Transcript:Vasile): an empty pot filled for 25 coins, or 5 ecto-tokens at
 * Metarialus. Their words are the generated transcripts; this unit answers the pot-and-money conditions,
 * fills the pot on the purchase step and plays Vasile's brewery talk for the basement Vasile.
 *
 * - A pot used on a tutor jumps to "Do you have any spare ale yeast?" (Wiki: Ale yeast; video
 *   CmpuChlD32U 06:51).
 * - After the purchase, "No, that's too much I'm afraid." and a refusal each coin tutor goes back to their
 *   menu, however the talk started: Blandebir's transcript does after each ({{tact|initial}}), and Lucrezia's
 *   and Vasile's end these branches with {{tact|other}} ("shows other options"), which Lucrezia's video shows
 *   as her menu (CmpuChlD32U 07:25-07:32). The dialogue engine goes back to that menu after a reply to the
 *   offer when the talk has shown it (#7940), but a talk started by a pot has not shown it, so this unit
 *   starts the menu itself after each of these lines, however the talk began.
 * - Metarialus's transcript is marked incomplete: after his offer (video CmpuChlD32U 05:17 gives the offer
 *   line) it has only the line for a player with neither a pot nor the tokens, which shows his other options
 *   ({{tact|other}}: his menu without the offer just asked about; not recorded for him).
 *   The rest is Ours, mirrored from Blandebir's: the missing pot or tokens line, or the offer's two options.
 *   Each goes back to his whole menu, as each of Blandebir's lines does ({{tact|initial}}) and as Lucrezia's
 *   menu returns after the purchase (video CmpuChlD32U 07:25-07:32).
 */
const Common = require("./Common.Brewing");

const COINS_PRICE = 25;
const TOKENS_PRICE = 5;
const YEAST_OPTION = "Do you have any spare ale yeast?";
const COIN_TUTORS = new Set(["Blandebir", "Lucrezia", "Vasile"]);
const METARIALUS = "Metarialus";
const METARIALUS_OFFER = "Well, as a matter of fact I do, although I wouldn't describe it as spare. This ale yeast I've got is the best you can get - if you've got a pot I'll fill it for you for 5 ectotokens. Coins are of no use to me.";
const VASILE_VARIANT = "after-the-blood-moon-rises";
/** The purchase steps: Blandebir's "receive Ale yeast", Lucrezia's and Vasile's "fills your empty pot". */
const PURCHASE = /^(?:Ale yeast|\w+ fills your empty pot with ale yeast\.)$/;
const TEXT = Object.freeze({
  // The coin tutors' transcripts; Metarialus's branch uses tooMuch and noPot too.
  tooMuch: "No, that's too much I'm afraid.",
  noPot: "I don't have an empty pot I'm afraid.",
  noCoins: "I don't have enough money I'm afraid.",
  noPotOrCoins: "I don't have an empty pot, or enough money I'm afraid.",
  // Ours, mirrored from Blandebir's lines with Metarialus's own price.
  deal: "That's a good deal - please fill my pot with ale yeast for 5 ectotokens.",
  noTokens: "I don't have enough ectotokens I'm afraid.",
});
/** The coin tutors' lines their menu follows (see above). */
const MENU_AFTER = new Set([TEXT.tooMuch, TEXT.noPot, TEXT.noCoins, TEXT.noPotOrCoins]);

let vasileIds = null;

function core() {
  return Common.core;
}

function basementVasile(npcId) {
  vasileIds ??= new Set([Common.gameval("npc", "burgh_brewing_helper"), Common.gameval("npc", "burgh_brewing_helper_vis")]);
  return vasileIds.has(npcId);
}

/** The tutor's name when this NPC sells yeast (the gate Vasile does not), or null. */
function tutorName(npcId, definition) {
  const name = definition?.getName?.() ?? core().NpcDefinition.forId(npcId)?.getName?.() ?? null;
  if (name === "Vasile") return basementVasile(npcId) ? name : null;
  return COIN_TUTORS.has(name) || name === METARIALUS ? name : null;
}

const hasPot = (player) => player.getInventory().contains(core().ItemIdentifiers.POT);
const hasCoins = (player) => player.getInventory().getAmount(core().ItemIdentifiers.COINS) >= COINS_PRICE;
const hasTokens = (player) => player.getInventory().getAmount(core().ItemIdentifiers.ECTO_TOKEN) >= TOKENS_PRICE;

/** The pot and money conditions, by the transcripts' words. */
function yeastCondition({ player, npcId, definition, text }) {
  const name = tutorName(npcId, definition);
  if (!name) return null;
  const condition = String(text ?? "").toLowerCase();
  const pot = hasPot(player);
  if (name === METARIALUS) {
    return condition.startsWith("without an empty pot or 5 ectotokens") ? !pot && !hasTokens(player) : null;
  }
  const coins = hasCoins(player);
  if (/^with neither pot nor enough coins|^without an empty pot or 25 gp/.test(condition)) return !pot && !coins;
  if (/^without pot:|^with 25 gp, but without an empty pot/.test(condition)) return !pot && coins;
  if (/^without 25 gp:|^with an empty pot, but less than 25 gp/.test(condition)) return pot && !coins;
  if (/^with pot and 25 gp|^with an empty pot and 25 gp/.test(condition)) return pot && coins;
  return null;
}

/** Fills the pot for the price, if the player still has both. */
function buy(player, currency, price) {
  const inventory = player.getInventory();
  const { ItemIdentifiers: I } = core();
  if (!inventory.contains(I.POT) || inventory.getAmount(currency) < price) return false;
  inventory.deleteNumber(currency, price);
  inventory.deleteNumber(I.POT, 1);
  inventory.adds(I.ALE_YEAST, 1);
  return true;
}

function yeastAction(event) {
  if (!tutorName(event.npcId, event.definition) || !PURCHASE.test(String(event.text ?? ""))) return;
  event.handled = true;
  buy(event.player, core().ItemIdentifiers.COINS, COINS_PRICE);
  tutorMenu(event.player, event.npc, event.npcId);
}

/** A coin tutor's "too much" or refusal: their menu again once the player continues (see above). */
function menuAfterLine(request) {
  if (!MENU_AFTER.has(request.text) || !COIN_TUTORS.has(tutorName(request.npcId, request.definition))) return;
  const { player, npc, npcId } = request;
  request.after = () => tutorMenu(player, npc, npcId);
}

function vasileVariant({ npcId, npc }) {
  return basementVasile(npcId) || basementVasile(npc?.getId?.()) ? VASILE_VARIANT : null;
}

/** Metarialus's missing branch, after his offer, when the player has a pot or the tokens (Ours, see above). */
function metarialusLine(request) {
  if (tutorName(request.npcId, request.definition) !== METARIALUS || request.text !== METARIALUS_OFFER) return;
  const { player } = request;
  const pot = hasPot(player);
  const tokens = hasTokens(player);
  if (!pot && !tokens) return;
  request.after = () => metarialusBranch(player, request.npc, request.npcId, pot, tokens);
}

/**
 * A tutor's menu again: their talk from its first menu, as a transcript's {{tact|initial}} shows it. A talk with
 * no menu plays nothing, so the chat ends.
 */
function tutorMenu(player, npc, npcId) {
  player.getDialogueManager().reset();
  const fromMenu = (steps) => {
    const menu = steps.findIndex((step) => step?.type === "choice");
    return menu < 0 ? [] : steps.slice(menu);
  };
  Common.api.emitCustomEvent("npc-dialogue:start", { player, npc, npcId, handled: false, select: fromMenu });
}

/** His offer's options in the multi-chatbox prompt the transcript menus use; each line goes back to his menu. */
function metarialusBranch(player, npc, npcId, pot, tokens) {
  const { DialogueChainBuilder, PlayerDialogue, ActionDialogue } = core();
  const manager = player.getDialogueManager();
  const say = (text, then) => manager.startDialogues(new DialogueChainBuilder()
    .add(new PlayerDialogue(0, text))
    .add(new ActionDialogue(1, { execute: () => {
      then?.();
      tutorMenu(player, npc, npcId);
    } })));
  if (!pot || !tokens) {
    say(pot ? TEXT.noTokens : TEXT.noPot);
    return;
  }
  const answer = (deal) => () => say(deal ? TEXT.deal : TEXT.tooMuch,
    deal ? () => buy(player, core().ItemIdentifiers.ECTO_TOKEN, TOKENS_PRICE) : null);
  manager.reset();
  Common.api.sendMultiChatboxPrompt(player, "Select an option", TEXT.deal, answer(true), TEXT.tooMuch, answer(false));
}

/** A pot used on a tutor: their talk from the yeast question (Metarialus wails without ghostspeak). */
function potOnTutor(event) {
  const { ItemIdentifiers: I } = core();
  if (event.handled || event.itemId !== I.POT) return;
  const npc = event.target ?? event.npc;
  const npcId = event.npcId ?? npc?.getId?.();
  if (!tutorName(npcId, event.definition ?? npc?.getDefinition?.())) return;
  event.handled = true;
  const request = { player: event.player, npc, npcId, handled: false, select: fromYeastQuestion };
  Common.api.emitCustomEvent("npc-dialogue:start", request);
}

/** The steps of the yeast option, wherever its menu is; the whole talk when there is none (a ghost's wail). */
function fromYeastQuestion(steps) {
  const walk = (list) => {
    for (const step of list ?? []) {
      for (const option of step.options ?? []) {
        if (option.text === YEAST_OPTION) return option.steps;
      }
      const nested = walk(step.steps);
      if (nested) return nested;
    }
    return null;
  };
  return walk(steps) ?? steps;
}

module.exports = function attachTutors(api) {
  Common.bind(api);
  api.onNpcDialogueCondition(yeastCondition);
  api.onNpcDialogueVariant(vasileVariant);
  api.onCustomEvent("npc-dialogue:action", yeastAction);
  api.onCustomEvent("npc-dialogue:line", metarialusLine);
  api.onCustomEvent("npc-dialogue:line", menuAfterLine);
  api.onItemOnNpc(potOnTutor);
};

module.exports._test = { TEXT, yeastCondition, fromYeastQuestion };
