/**
 * Sins of the Father, Darkmeyer's rules for a human, and the Meiyerditch Laboratories' double door.
 *
 * While infiltrating (stage below completion) the bankers and bank booths refuse the bank with the
 * transcript's "Darkmeyer interactions" newcomer talk ("What do you want?" / "I want to access my bank
 * account." / "No." ... "Newcomers aren't allowed to use the bank"), the shopkeepers refuse trade with
 * theirs ("To you? Nothing." ... "I don't sell to new blood"), attacking the city's vampyres would blow
 * the cover, and a corpse cart refuses a severed leg. The bank and shop refusals answer the Bank and
 * Trade options and the same requests made through the Talk-to menus.
 *
 * Undisguised before The Blood Moon Rises is done (the quest finished or not), the bankers, the booths
 * and the shopkeepers instead give their own one line, "Human! Get back to the slave pens before I call
 * the guards!" (each one's transcript, "if the player is not disguised"): rsprox-1141-rev237 ticks
 * 474-476 (Leagues VI) has it from banker 9719 for Bank on booth 39238 at myq5 138 without the outfit,
 * rsprox-3052-rev231 (a normal world) from Drasdan Ranor on Talk-to. Disguised is a scented vyre noble
 * piece in the body, legs and feet slots, the Darkmeyer Seamstress's variety included (Wiki: Vyre noble
 * clothing), as the Daeyalt mine reads it. After The Blood Moon Rises nobody needs it (Wiki: Darkmeyer
 * bank); "done" here is that quest completed, as the Daeyalt mine plugin reads it.
 *
 * The attack and corpse-cart refusals hold only inside the city walls, whose extent is the cache's
 * darkm_outer_wall locs. The newcomer talk at a booth is voiced by banker 9719, who answers there in the
 * recording (ours for the newcomer talk, which no recording shows at a booth).
 *
 * The double door to the laboratories' south (myq3_lab_door_locked_l/_r) is damaged until the quest's mutated bloodveld
 * is dead: "Access to the complete laboratory is granted after the player kills the mutated bloodveld" (Wiki:
 * Meiyerditch Laboratories). rsprox.net 101 (rev 227, Leagues V) ticks 23394-23402 has the refusal, a messagebox the
 * tick after the player reaches it, before the quest; every recording that opens it has the quest done. How it opens
 * is the Doors plugin's. Ours: from the south it always opens, so nobody is shut in; no recording is there earlier.
 * Ours too: the same text from the quest's start until the bloodveld is dead, also after Safalaan says he has fixed the
 * doors (stages 60-62). The only click there, 102 (Leagues V) tick 3093, fell in a cutscene's fade and got no answer.
 */
const STAGE = require("./Stages.SinsOfTheFather");
const { loadTranscripts, startDialogue, startTranscript } = require("../QuestRuntime");

const PAGE = "Sins of the Father";
const BANKER_PAGE = "Banker (Darkmeyer)";
const BANKER_IDS = new Set([9718, 9719]); // darkm_banker_female / _male, the Darkmeyer bankers
const BOOTH_BANKER = 9719; // darkm_banker_male, who answers at a booth (rsprox-1141-rev237 tick 476)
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
const DAMAGED_DOOR = "The door is damaged and can't be opened.";
const LAB_DOORS = ["myq3_lab_door_locked_l", "myq3_lab_door_locked_r"];
const ATTACK_MESSAGE = "Attacking the vampyres will blow your cover.";
/** The banker's Talk-to option (Transcript:Banker (Darkmeyer)) that opens the bank. */
const BANK_REQUEST = "I want to access my bank account";
const NOT_WEARING_NOBLE = /not wearing vyre noble clothing/i;
/** A scented vyre noble piece (the Daeyalt mine's test): any of the seamstress's, not an unscented one. */
const VYRE_NOBLE = /^vyre noble (?!.*unscented)/i;
/** The city's vampyres the transcript names for the attack refusal. */
const COVERED_NPC_NAMES = new Set(["vampyre juvinate", "vyrewatch", "vyrewatch sentinel"]);
/**
 * The Darkmeyer shopkeepers: their Talk-to option that opens the shop, and their transcript's variant for a
 * player who is not disguised (Wiki: Darkmeyer Seamstress, the outfit is needed for her shop too).
 */
const SHOPKEEPERS = new Map([
  ["Drasdan Ranor", { shop: "What have you got?", undisguised: "standard-dialogue-if-the-player-is-not-disguised" }],
  ["Grinka Krast", { shop: "Yes please.", undisguised: "standard-dialogue-if-the-player-is-not-disguised" }],
  ["Lenyig Karna", { shop: "Show me what you've got.", undisguised: "standard-dialogue-if-the-player-is-not-disguised" }],
  ["Varrian Sobak", { shop: "Let's trade.", undisguised: "standard-dialogue-before-the-blood-moon-rises-if-the-player-is-not-disguised" }],
]);

module.exports = function createSinsDarkmeyerAccess(api, { stageOf, play }) {
  const labDoorIds = new Set(LAB_DOORS.map((name) => api.core.CacheDefinitions.getLocId(name)));

  function questDone(player, key) {
    const request = { player, key, complete: false };
    api.emitCustomEvent("quest:is-complete", request);
    return request.complete === true;
  }

  function infiltrating(player) {
    return stageOf(player) < STAGE.COMPLETE;
  }

  function disguised(player) {
    const { Equipment, ItemDefinition } = api.core;
    return [Equipment.BODY_SLOT, Equipment.LEG_SLOT, Equipment.FEET_SLOT].every((slot) => {
      const id = player.getEquipment().get(slot)?.getId?.() ?? -1;
      return id >= 0 && VYRE_NOBLE.test(ItemDefinition.forId(id)?.getName?.() ?? "");
    });
  }

  /** Sent back to the slave pens: undisguised before The Blood Moon Rises is done. */
  function unwelcome(player) {
    return !questDone(player, "the_blood_moon_rises") && !disguised(player);
  }

  function inDarkmeyer(location) {
    const x = location?.getX?.() ?? location?.x;
    const y = location?.getY?.() ?? location?.y;
    return DARKMEYER_BOUNDS.some(([x1, x2, y1, y2]) => x >= x1 && x <= x2 && y >= y1 && y <= y2);
  }

  /**
   * The NPC's own line for an unwelcome player, "Human! Get back to the slave pens ...": a shopkeeper's "not
   * disguised" variant, a banker's opening condition (Transcript:Banker (Darkmeyer), which has no variants).
   */
  function sendBack(player, npcId, npc = null) {
    if (BANKER_IDS.has(npcId)) {
      const steps = loadTranscripts(api)?.[BANKER_PAGE]?.steps?.find((step) => NOT_WEARING_NOBLE.test(String(step.text ?? "")))?.steps;
      const lines = (steps ?? []).filter((step) => typeof step.npc === "string").map((step) => step.npc);
      if (lines.length) startDialogue(api, player, { npcId }, lines.map((line) => ({ npc: [line] })));
      return;
    }
    const name = api.core.NpcDefinition.forId(npcId)?.getName?.();
    const shopkeeper = SHOPKEEPERS.get(name);
    if (shopkeeper) startTranscript(api, player, npcId, name, shopkeeper.undisguised, undefined, npc);
  }

  /**
   * Bank on a Darkmeyer banker: refused while infiltrating or unwelcome; every other banker is left alone.
   * Before the ordinary interactions, since BankBooths.plugin.js answers every "Banker"'s Bank by name.
   */
  function bankAtBanker(event) {
    const { player, npcId } = event;
    if (!BANKER_IDS.has(npcId) || event.definition?.getActions?.()?.[event.clickType - 1] !== "Bank") return;
    if (infiltrating(player)) play(player, npcId, BANK_VARIANT);
    else if (unwelcome(player)) sendBack(player, npcId, event.npc);
    else return;
    event.handled = true;
  }

  /** Bank on a Darkmeyer bank booth: the banker's refusal, before BankBooths opens it. */
  function bankAtBooth(event) {
    const { player } = event;
    if (event.objectId !== BANK_BOOTH_ID || event.option?.toLowerCase() !== "bank") return;
    if (infiltrating(player)) play(player, BOOTH_BANKER, BANK_VARIANT);
    else if (unwelcome(player)) sendBack(player, BOOTH_BANKER);
    else return;
    event.handled = true;
  }

  /** "bank:booth-closed": an item used on a Darkmeyer banker or booth gets the same refusal as their Bank option. */
  function refuseBankItems(request) {
    const { player, npc, object, objectId, item } = request;
    const banker = object ? objectId === BANK_BOOTH_ID && BOOTH_BANKER : BANKER_IDS.has(npc?.getId?.()) && npc.getId();
    if (!item || !banker) return;
    if (infiltrating(player)) play(player, banker, BANK_VARIANT);
    else if (unwelcome(player)) sendBack(player, banker, npc);
    else return;
    request.closed = true;
    request.answered = true;
  }

  /** The newcomer shop refusal, spoken under the clicked shopkeeper's own name (the transcript says "Vendor"). */
  function vendorTalk() {
    const steps = loadTranscripts(api)?.[PAGE]?.variants?.[TRADE_VARIANT];
    if (!Array.isArray(steps)) return null;
    return steps.map((step) => (step.type === "line" && step.speaker === "Vendor" ? { npc: step.text } : step));
  }

  /**
   * A request made through a Talk-to menu while infiltrating: the banker's for the bank and a shopkeeper's for
   * the shop play the refusal talk from the player's request on, in place of the option's opening step.
   */
  function refuseRequest(event) {
    const { player } = event;
    if (!player || !infiltrating(player)) return;
    if (BANKER_IDS.has(event.npcId) && event.option === BANK_REQUEST) {
      const steps = loadTranscripts(api)?.[PAGE]?.variants?.[BANK_VARIANT];
      if (Array.isArray(steps)) event.steps = steps.slice(1);
      return;
    }
    const shopkeeper = SHOPKEEPERS.get(event.definition?.getName?.());
    if (!shopkeeper || event.option !== shopkeeper.shop) return;
    const talk = vendorTalk();
    if (talk) event.steps = [{ player: shopkeeper.shop }, ...talk.slice(1)];
  }

  /**
   * The banker's own opening condition (Transcript:Banker (Darkmeyer)): "If the player is not wearing Vyre
   * noble clothing" he orders them back to the slave pens.
   */
  function answerBankerOutfit({ player, npcId, text }) {
    if (!BANKER_IDS.has(npcId) || !NOT_WEARING_NOBLE.test(String(text ?? ""))) return null;
    return unwelcome(player);
  }

  /**
   * Talk-to or Trade on a Darkmeyer shopkeeper by an unwelcome player: their "not disguised" line, before
   * the ordinary Talk-to (which would play their standard talk) and their shop. A Trade while infiltrating
   * is the newcomer refusal instead (tradeRefused).
   */
  function shopkeeperSendsBack(event) {
    const { player, npcId } = event;
    const definition = event.definition ?? api.core.NpcDefinition.forId(npcId);
    if (!SHOPKEEPERS.has(definition?.getName?.())) return;
    const option = definition.getActions?.()?.[event.clickType - 1];
    if (option !== "Talk-to" && option !== "Trade") return;
    if ((option === "Trade" && infiltrating(player)) || !unwelcome(player)) return;
    event.handled = true;
    sendBack(player, npcId, event.npc);
  }

  /** Trade at a Darkmeyer shop while infiltrating: the newcomer refusal. */
  function tradeRefused({ player, npc, npcId }) {
    if (!infiltrating(player)) return false;
    const talk = vendorTalk();
    if (talk) startTranscript(api, player, npcId, PAGE, TRADE_VARIANT, () => talk, npc);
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

  /** Open on the laboratories' double door from the north, before the bloodveld is dead. */
  function refuseDamagedDoor(request) {
    const { player, objectId, location } = request;
    if (request.handled || !player || !labDoorIds.has(objectId) || stageOf(player) >= STAGE.BLOODVELD_DEAD) return;
    if (player.getLocation().getY() <= (location.getY?.() ?? location.y)) return;
    request.handled = true;
    const { DialogueChainBuilder, StatementDialogue } = api.core;
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new StatementDialogue(0, DAMAGED_DOOR)));
  }

  api.onBeforeNpcInteraction(bankAtBanker);
  api.onBeforeNpcInteraction(shopkeeperSendsBack);
  api.onBeforeObjectInteraction(bankAtBooth);
  api.onCustomEvent("bank:booth-closed", refuseBankItems);
  api.onCustomEvent("npc-dialogue:choice", refuseRequest);
  api.onNpcDialogueCondition(answerBankerOutfit);
  for (const name of SHOPKEEPERS.keys()) {
    api.onNpcInteraction(name, { Trade: tradeRefused });
  }
  api.onCustomEvent("door:toggle", refuseDamagedDoor);
  api.onCanAttack(guardCover);
  api.onObjectInteraction("Corpse cart", { Search: refuseCart });
};
