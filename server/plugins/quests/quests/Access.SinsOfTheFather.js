/**
 * Sins of the Father, Darkmeyer's newcomer rules: while infiltrating (and, once the quest is done,
 * until The Blood Moon Rises is done, without the vyre noble outfit worn) the bankers refuse the
 * bank ("Newcomers aren't allowed to use the bank"), most shopkeepers refuse trade, attacking the
 * city's vampyres would blow the cover, and a corpse cart refuses a severed leg. The words are the
 * transcript's "Darkmeyer interactions" variants and message. The bank refusal is a talk ("What do
 * you want?" / "I want to access my bank account." / "No." ...), so it answers both the Bank option
 * and the same request made through the banker's Talk-to menu.
 *
 * Access (Wiki: Darkmeyer bank, Darkmeyer, the Sins of the Father guide): the bank needs the quest
 * done; before The Blood Moon Rises it also needs the full outfit worn, and after that quest the
 * vampyres let players bank without it — "done" here, as the Daeyalt mine plugin reads it. The
 * attack refusal is the infiltration cover only (stage 90 until completion, per the transcript's
 * placing). Varrian Sobak is left out: she sells the noble outfit itself (ours). The bank booths'
 * Bank refuses with the same talk, voiced by a Darkmeyer banker (ours: the transcript gives no booth
 * line). The attack and corpse-cart refusals hold only inside the city walls, whose extent is the
 * cache's darkm_outer_wall locs.
 */
const STAGE = require("./Stages.SinsOfTheFather");
const { loadTranscripts } = require("../QuestRuntime");

const PAGE = "Sins of the Father";
const BANKER_IDS = new Set([9718, 9719]); // darkm_banker_female / _male, the Darkmeyer bankers
const BANKER_VOICE = 9718; // darkm_banker_female, who voices the refusal at a booth (ours)
const BANK_BOOTH_ID = 39238; // darkm_bankbooth
/** Darkmeyer inside its outer wall, as [x1, x2, y1, y2] steps of the darkm_outer_wall loc extents. */
const DARKMEYER_BOUNDS = [
  [3520, 3559, 3336, 3380],
  [3560, 3587, 3330, 3386],
  [3588, 3619, 3311, 3400],
  [3620, 3671, 3329, 3393],
];
const BANK_VARIANT = "the-branches-of-darkmeyer-infiltrating-darkmeyer-darkmeyer-interactions-attempting-to-use-the-bank";
const TRADE_VARIANT = "the-branches-of-darkmeyer-infiltrating-darkmeyer-darkmeyer-interactions-attempting-trade-with-most-shops";
const CART_VARIANT = "the-branches-of-darkmeyer-infiltrating-darkmeyer-darkmeyer-interactions-attempting-to-take-a-severed-leg-from-a-corpse-cart";
const ATTACK_MESSAGE = "Attacking the vampyres will blow your cover.";
/** The banker's Talk-to option (Transcript:Banker (Darkmeyer)) that opens the bank. */
const BANK_REQUEST = "I want to access my bank account";
const NOT_WEARING_NOBLE = /not wearing vyre noble clothing/i;
/** The city's vampyres the transcript names for the attack refusal. */
const COVERED_NPC_NAMES = new Set(["vampyre juvinate", "vyrewatch", "vyrewatch sentinel"]);
/** "Most shops" (transcript): Varrian Sobak, who sells the outfit, is not among them. */
const SHOPKEEPER_NAMES = ["Drasdan Ranor", "Grinka Krast", "Lenyig Karna"];

module.exports = function createSinsDarkmeyerAccess(api, { stageOf, wearsDisguise, play }) {
  function questDone(player, key) {
    const request = { player, key, complete: false };
    api.emitCustomEvent("quest:is-complete", request);
    return request.complete === true;
  }

  /** A newcomer: still infiltrating, or done but undisguised before The Blood Moon Rises is done. */
  function newcomer(player) {
    if (stageOf(player) < STAGE.COMPLETE) return true;
    return !questDone(player, "the_blood_moon_rises") && !wearsDisguise(player);
  }

  function inDarkmeyer(location) {
    const x = location?.getX?.() ?? location?.x;
    const y = location?.getY?.() ?? location?.y;
    return DARKMEYER_BOUNDS.some(([x1, x2, y1, y2]) => x >= x1 && x <= x2 && y >= y1 && y <= y2);
  }

  /**
   * Bank on a Darkmeyer banker: refused while a newcomer; every other banker is left alone. Before the
   * ordinary interactions, since BankBooths.plugin.js answers every "Banker"'s Bank by name.
   */
  function bankAtBanker(event) {
    const { player, npcId } = event;
    if (!BANKER_IDS.has(npcId)) return;
    if (event.definition?.getActions?.()?.[event.clickType - 1] !== "Bank" || !newcomer(player)) return;
    event.handled = true;
    play(player, npcId, BANK_VARIANT);
  }

  /**
   * The same request through Talk-to: the refusal talk from the player's request on (the banker has just
   * said "What do you want?"), in place of the option's open-bank step, so the bank never opens.
   */
  function bankRequest(event) {
    if (!BANKER_IDS.has(event.npcId) || event.option !== BANK_REQUEST || !newcomer(event.player)) return;
    const steps = loadTranscripts(api)?.[PAGE]?.variants?.[BANK_VARIANT];
    if (!Array.isArray(steps)) return;
    event.steps = steps.slice(1);
  }

  /** Bank on a Darkmeyer bank booth: the banker's refusal while a newcomer, before BankBooths opens it. */
  function bankAtBooth(event) {
    if (event.objectId !== BANK_BOOTH_ID || event.option?.toLowerCase() !== "bank" || !newcomer(event.player)) return;
    event.handled = true;
    play(event.player, BANKER_VOICE, BANK_VARIANT);
  }

  /**
   * The banker's own opening condition (Transcript:Banker (Darkmeyer)): "If the player is not wearing Vyre
   * noble clothing" he orders them back to the slave pens. Nothing answered it, so every player got that line.
   * After The Blood Moon Rises the clothing is no longer needed (Wiki: Darkmeyer bank).
   */
  function answerBankerOutfit({ player, npcId, text }) {
    if (!BANKER_IDS.has(npcId) || !NOT_WEARING_NOBLE.test(String(text ?? ""))) return null;
    return !questDone(player, "the_blood_moon_rises") && !wearsDisguise(player);
  }

  /** Trade at a Darkmeyer shop: refused while a newcomer. */
  function tradeRefused({ player, npcId }) {
    if (!newcomer(player)) return false;
    play(player, npcId, TRADE_VARIANT);
    return true;
  }

  /** Attacking the city's vampyres while infiltrating would blow the cover. */
  function guardCover(event) {
    if (!event.attacker?.isPlayer?.()) return;
    const player = event.attacker.getAsPlayer();
    const stage = stageOf(player);
    if (stage < STAGE.DARKMEYER || stage >= STAGE.COMPLETE) return;
    const name = String(event.target?.getCurrentDefinition?.()?.getName?.() ?? "").toLowerCase();
    if (!COVERED_NPC_NAMES.has(name) || !inDarkmeyer(player.getLocation())) return;
    event.allow = false;
    event.message = ATTACK_MESSAGE;
  }

  /** Search on a corpse cart (darkm_corpse_cart*_vis) for a severed leg, while infiltrating: not the time. */
  function refuseCart({ player, location }) {
    const stage = stageOf(player);
    if (stage < STAGE.DARKMEYER || stage >= STAGE.COMPLETE || !inDarkmeyer(location)) return false;
    play(player, 0, CART_VARIANT);
    return true;
  }

  api.onBeforeNpcInteraction(bankAtBanker);
  api.onBeforeObjectInteraction(bankAtBooth);
  api.onCustomEvent("npc-dialogue:choice", bankRequest);
  api.onNpcDialogueCondition(answerBankerOutfit);
  for (const name of SHOPKEEPER_NAMES) {
    api.onNpcInteraction(name, { Trade: tradeRefused });
  }
  api.onCanAttack(guardCover);
  api.onObjectInteraction("Corpse cart", { Search: refuseCart });
};
