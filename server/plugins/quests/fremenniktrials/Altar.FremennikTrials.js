/**
 * Fossegrimen's altar once The Fremennik Trials is complete: one raw fish charges a lyre
 * (https://oldschool.runescape.wiki/w/Enchanted_lyre rev 15361207, Transcript:Fossegrimen rev 15422407).
 *
 * A raw shark gives two charges, a raw manta ray three and a raw sea turtle four, and a raw bass two while a ring of
 * Charos(a) is worn; the easy Fremennik Diary adds one. Fish and lyre are swapped as they are in the Bard's trial, whose
 * altar this is (Bard.FremennikTrials.js). The lyre must have no charges left, and she takes no noted fish.
 *
 * Ours:
 * - The Wiki has Fossegrimen's words for the shark only; the other fish get the same.
 * - Without a lyre she says what the Wiki gives for the permanent enchantment.
 * - A lyre whose charges have run out (3690) is taken as a plain one is; the Wiki names only the plain one.
 * - "Ask about a permanent lyre enchantment." is left out of her menu, as the permanent lyre doesn't exist here yet.
 */
const { isThere, placeOf } = require("../../world/LastClick");
const { taken } = require("../../world/Landing");

const PERMANENT_OPTION = "Ask about a permanent lyre enchantment.";
/** Her menu's branch for each fish the player holds. */
const FISH_STEPS = { shark: "2cvrfE", mantaRay: "ehMRZB", seaTurtle: "RASV7G", bassWithCharos: "2us9h1" };

/**
 * Her talk (a transcript's steps) without the permanent lyre, and with the fish branches emptied: the exchange answers
 * those. The Fremennik Exiles' talk holds the same menu, so it goes through here too.
 */
function altarTalk(steps) {
  const fishSteps = new Set(Object.values(FISH_STEPS));
  return steps.map((step) => ({
    ...step,
    ...(step.options ? { options: step.options.filter(({ text }) => text !== PERMANENT_OPTION)
      .map((option) => (option.steps ? { ...option, steps: altarTalk(option.steps) } : option)) } : {}),
    ...(step.steps ? { steps: fishSteps.has(step.id) ? [] : altarTalk(step.steps) } : {}),
  }));
}

module.exports = function attachFremennikTrialsAltar(api, ctx) {
  const { NPC, I } = ctx;
  const { startTranscript } = require("../QuestRuntime");

  const PAGE_FOSSEGRIMEN = "Fossegrimen";
  const STANDARD = "standard-dialogue";
  const NO_LYRE = "obtaining-an-imbued-lyre";
  const STEP_NO_LYRE = "F8nBwx";
  const STEP_BASS_REFUSED = "bjOvrz";
  /** "You do not have a raw shark to offer." and the others: a message box, as in the trial (1001364 t2686). */
  const STEPS_NO_FISH = ["ax4Lom", "YemsfA", "jdgEVo", "bA3RqR"];
  const BLESSING = "I offer you this enchantment for your worthy offering.";
  const MESSAGES = [
    "Your lyre is now enchanted. You can use it to teleport to Rellekka.",
    "When the enchantment wears off you will need to re-enchant it.",
  ];
  const DIARY_BONUS = 1;
  /** Each fish, its charges and its branch in her menu. */
  const OFFERINGS = [
    { fish: I.RAW_SHARK, item: "Raw shark", charges: 2, step: FISH_STEPS.shark },
    { fish: I.RAW_MANTA_RAY, item: "Raw manta ray", charges: 3, step: FISH_STEPS.mantaRay },
    { fish: I.RAW_SEA_TURTLE, item: "Raw sea turtle", charges: 4, step: FISH_STEPS.seaTurtle },
    { fish: I.RAW_BASS, item: "Raw bass", charges: 2, step: FISH_STEPS.bassWithCharos, charos: true },
  ];
  const LYRE_BY_CHARGES = new Map([
    [2, I.ENCHANTED_LYRE_2_], [3, I.ENCHANTED_LYRE_3_], [4, I.ENCHANTED_LYRE_4_], [5, I.ENCHANTED_LYRE_5_],
  ]);
  const UNCHARGED_LYRES = [I.LYRE, I.ENCHANTED_LYRE];

  const complete = (player) => ctx.quest?.isComplete(player) === true;
  const wearsCharos = (player) => player.getEquipment().getItems()
    [api.core.Equipment.RING_SLOT]?.getId() === I.RING_OF_CHAROS_A_;

  function easyDiaryDone(player) {
    const request = { player, diary: "fremennik", tier: "easy", complete: false };
    api.emitCustomEvent("diary:is-complete", request);
    return request.complete === true;
  }

  function firstSlot(player, itemIds) {
    const items = player.getInventory().getItems();
    return items.findIndex((item) => item && itemIds.includes(item.getId()));
  }

  function say(player, variant, stepId) {
    startTranscript(api, player, NPC.FOSSEGRIMEN, PAGE_FOSSEGRIMEN, variant, (steps) => ctx.stepsById(stepId)(steps)[0]?.steps);
  }

  function offer(player, offering, fishSlot, afterMenu) {
    const reply = (variant, stepId) => {
      if (afterMenu) queueMicrotask(() => say(player, variant, stepId));
      else say(player, variant, stepId);
    };
    const npc = ctx.altar.raise(player);
    if (npc) ctx.altar.faceEachOther(player, npc);
    if (offering.charos && !wearsCharos(player)) return reply(STANDARD, STEP_BASS_REFUSED);
    const lyreSlot = firstSlot(player, UNCHARGED_LYRES);
    if (lyreSlot < 0) return reply(NO_LYRE, STEP_NO_LYRE);
    const charges = offering.charges + (easyDiaryDone(player) ? DIARY_BONUS : 0);
    ctx.altar.bless(player, {
      lyreSlot, fishSlot, lyre: LYRE_BY_CHARGES.get(charges), messages: MESSAGES, line: BLESSING, blessingAfterRunner: afterMenu,
    });
  }

  /** One of the fish used on the altar. */
  function offerFish(event) {
    const { player, itemId, itemSlot } = event;
    if (!complete(player)) return false;
    if (player.getInventory().forSlot(itemSlot)?.getId() !== itemId) return true;
    offer(player, OFFERINGS.find(({ fish }) => fish === itemId), itemSlot, false);
    return true;
  }

  /** Her menu's fish, on the tick it is picked. */
  function presentFish(offering) {
    return (event) => {
      const { player } = event;
      if (!complete(player)) return;
      // The Fremennik Exiles' talk has this menu too, and the Trials' talk guard does not follow that quest's page.
      if (taken(player) || !isThere(player, placeOf(event))) {
        event.end = true;
        return;
      }
      const slot = firstSlot(player, [offering.fish]);
      if (slot >= 0) offer(player, offering, slot, true);
    };
  }

  function talk(player, npc) {
    if (npc) ctx.altar.faceEachOther(player, npc);
    startTranscript(api, player, NPC.FOSSEGRIMEN, PAGE_FOSSEGRIMEN, STANDARD, altarTalk, npc);
    return true;
  }

  function summon({ player }) {
    if (!complete(player)) return false;
    const other = ctx.altar.otherFossegrimen(player);
    if (other.busy) return false; // The Fremennik Exiles: the sigil comes first
    return talk(player, ctx.altar.raise(player));
  }

  function talkTo({ player, npc }) {
    if (!npc || !complete(player) || !ctx.altar.isRaised(player, npc)) return false;
    return talk(player, npc);
  }

  function answerCondition({ player, npcId, value }) {
    if (npcId !== NPC.FOSSEGRIMEN || !complete(player)) return null;
    const offering = OFFERINGS.find(({ item }) => value.includes(item.toLowerCase()));
    if (!offering) return null;
    const held = ctx.held(player, offering.fish);
    if (value.includes("does not have")) return !held;
    if (value.includes("is not wearing the ring of charos")) return held && !wearsCharos(player);
    if (value.includes("is wearing the ring of charos")) return held && wearsCharos(player);
    return held;
  }

  ctx.condition(answerCondition);
  for (const id of STEPS_NO_FISH) ctx.action(id, (event) => { event.box = { statement: true }; });
  for (const offering of OFFERINGS) {
    ctx.conditionStep(offering.step, presentFish(offering));
    api.onItemOnObject(offering.item, "Strange altar", offerFish, { noted: false });
  }
  api.onObjectInteraction("Strange altar", { Summon: summon });
  api.onNpcInteraction("Fossegrimen", { "Talk-to": talkTo });
};

module.exports.altarTalk = altarTalk;
