/**
 * Fossegrimen's altar once The Fremennik Trials is complete: one raw fish charges a lyre
 * (https://oldschool.runescape.wiki/w/Enchanted_lyre rev 15361207, Transcript:Fossegrimen rev 15422407).
 *
 * A raw shark gives two charges, a raw manta ray three and a raw sea turtle four, and a raw bass two while a ring of
 * Charos(a) is worn; the easy Fremennik Diary adds one. Fish and lyre are swapped as they are in the Bard's trial, whose
 * altar this is (Bard.FremennikTrials.js). The lyre must have no charges left, and she takes no noted fish.
 *
 * She also enchants a lyre for good (https://oldschool.runescape.wiki/w/Enchanted_lyre(i) rev 15370507): for 1,000 each of
 * raw shark, raw manta ray, raw sea turtle and raw bass, 200 fewer of each for every Fremennik Diary tier completed, noted
 * or not and in as many visits as it takes. Once they are paid she enchants any other plain lyre for nothing.
 *
 * Ours:
 * - The Wiki has Fossegrimen's words for the shark only; the other fish get the same.
 * - Without a lyre she says what the Wiki gives for the permanent enchantment.
 * - A lyre whose charges have run out (3690) is taken as a plain one is; the Wiki names only the plain one.
 * - "Present offering." takes every fish held that she still needs, and no more; the Wiki doesn't say how many it takes.
 * - The permanent enchantment has the look and sound of the other, and no message: the Wiki names only an animation.
 */
const { isThere, placeOf } = require("../../world/LastClick");

/** Her menu's branch for each fish the player holds. */
const FISH_STEPS = { shark: "2cvrfE", mantaRay: "ehMRZB", seaTurtle: "RASV7G", bassWithCharos: "2us9h1" };

/**
 * Her talk (a transcript's steps) with the fish branches emptied: the exchange answers those. The Fremennik Exiles' talk
 * holds the same menu, so it goes through here too.
 */
function altarTalk(steps) {
  const fishSteps = new Set(Object.values(FISH_STEPS));
  return steps.map((step) => ({
    ...step,
    ...(step.options ? { options: step.options.map((option) => (option.steps ? { ...option, steps: altarTalk(option.steps) } : option)) } : {}),
    ...(step.steps ? { steps: fishSteps.has(step.id) ? [] : altarTalk(step.steps) } : {}),
  }));
}

module.exports = function attachFremennikTrialsAltar(api, ctx) {
  const { NPC, I } = ctx;
  const { away, playTalk } = require("./Talk.FremennikTrials");

  const PAGE_FOSSEGRIMEN = "Fossegrimen";
  const STANDARD = "standard-dialogue";
  const IMBUED_LYRE = "obtaining-an-imbued-lyre";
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
  /** The fish of the permanent enchantment, in the order she counts them. */
  const PERMANENT_FISH = [["shark", I.RAW_SHARK], ["mantaRay", I.RAW_MANTA_RAY], ["seaTurtle", I.RAW_SEA_TURTLE], ["bass", I.RAW_BASS]];
  const PERMANENT_COST = 1000;
  const PERMANENT_DIARY_DISCOUNT = 200;
  const DIARY_TIERS = ["easy", "medium", "hard", "elite"];
  const STEP_PRESENT = "3sRg1z";
  /** Her branches that enchant the lyre for good: as the last fish are given, and on any later visit. */
  const STEPS_IMBUE = ["f39p62", "LuHNIe"];
  /** Persisted: the fish given so far by {@link PERMANENT_FISH}'s keys, and `paid` once they were enough. */
  const PERMANENT_ATTRIBUTE = "fossegrimen.permanent-offering";
  const UNCHARGED_LYRES = [I.LYRE, I.ENCHANTED_LYRE];

  const complete = (player) => ctx.quest?.isComplete(player) === true;
  const wearsCharos = (player) => player.getEquipment().getItems()
    [api.core.Equipment.RING_SLOT]?.getId() === I.RING_OF_CHAROS_A_;

  function diaryDone(player, tier) {
    const request = { player, diary: "fremennik", tier, complete: false };
    api.emitCustomEvent("diary:is-complete", request);
    return request.complete === true;
  }

  const diariesDone = (player) => DIARY_TIERS.filter((tier) => diaryDone(player, tier)).length;
  const offered = (player) => player.getAttribute(PERMANENT_ATTRIBUTE) ?? {};

  /** How many of each fish she still needs, in her order. */
  function stillNeeded(player) {
    const given = offered(player);
    const cost = given.paid ? 0 : PERMANENT_COST - PERMANENT_DIARY_DISCOUNT * diariesDone(player);
    return PERMANENT_FISH.map(([key]) => Math.max(0, cost - (given[key] ?? 0)));
  }

  function firstSlot(player, itemIds) {
    const items = player.getInventory().getItems();
    return items.findIndex((item) => item && itemIds.includes(item.getId()));
  }

  function say(player, variant, stepId) {
    playTalk(api, player, NPC.FOSSEGRIMEN, PAGE_FOSSEGRIMEN, variant, (steps) => ctx.stepsById(stepId)(steps)[0]?.steps);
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
    if (lyreSlot < 0) return reply(IMBUED_LYRE, STEP_NO_LYRE);
    const charges = offering.charges + (diaryDone(player, "easy") ? DIARY_BONUS : 0);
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
      if (left(event)) {
        event.end = true;
        return;
      }
      const slot = firstSlot(player, [offering.fish]);
      if (slot >= 0) offer(player, offering, slot, true);
    };
  }

  /** Whether the player has left: The Fremennik Exiles' talk has this menu too, and the Trials' talk guard does not follow that quest's page. */
  const left = (event) => away(event.player) || !isThere(event.player, placeOf(event));

  /** Player -> what their last offering came to: "nothing", "some" or "enough". */
  const presented = new WeakMap();

  /** "You present your offering.": the fish are hers as the box opens. */
  function presentPermanent(event) {
    const { player } = event;
    if (!complete(player)) return;
    if (left(event)) {
      event.end = true;
      return;
    }
    event.box = { statement: true };
    const given = { ...offered(player) };
    const needed = stillNeeded(player);
    let taken = 0;
    PERMANENT_FISH.forEach(([key, fish], index) => {
      for (const id of [fish, api.core.ItemDefinition.forId(fish).getNoteId()]) {
        const amount = Math.min(needed[index], player.getInventory().getAmount(id));
        if (amount <= 0) continue;
        ctx.take(player, id, amount);
        given[key] = (given[key] ?? 0) + amount;
        needed[index] -= amount;
        taken += amount;
      }
    });
    const enough = needed.every((amount) => amount === 0);
    if (enough) given.paid = true;
    player.setAttribute(PERMANENT_ATTRIBUTE, given);
    if (enough) presented.set(player, "enough");
    else presented.set(player, taken > 0 ? "some" : "nothing");
  }

  /** The lyre is enchanted for good as her line about it comes. */
  function imbue(event) {
    const { player } = event;
    if (!complete(player) || !offered(player).paid) return;
    const lyreSlot = firstSlot(player, UNCHARGED_LYRES);
    if (lyreSlot < 0 || left(event)) {
      event.end = true;
      return;
    }
    ctx.altar.bless(player, { lyreSlot, fishSlot: lyreSlot, lyre: I.ENCHANTED_LYRE_I_, messages: [] });
  }

  /** The transcript's blanks for what she still needs. */
  function countFish(event) {
    if (event.npcId !== NPC.FOSSEGRIMEN || !event.player || !String(event.text ?? "").includes("[number]")) return;
    const needed = stillNeeded(event.player);
    event.text = event.text.replaceAll("[number]", () => String(needed.shift() ?? 0));
  }

  /** The permanent enchantment's conditions, or null for another. */
  function permanentCondition(player, value) {
    if (value.includes("any part of the fremennik diary")) return diariesDone(player) === 0;
    const tier = /has completed the fremennik (\w+) diary/.exec(value)?.[1];
    if (tier) return diariesDone(player) === DIARY_TIERS.indexOf(tier) + 1;
    if (value.includes("presents nothing")) return presented.get(player) === "nothing";
    if (value.includes("presents some fish")) return presented.get(player) === "some";
    if (value.includes("presents enough fish")) return presented.get(player) === "enough";
    if (value.includes("an unenchanted lyre")) return (firstSlot(player, UNCHARGED_LYRES) >= 0) !== value.includes("does not have");
    return null;
  }

  function talk(player, npc) {
    if (npc) ctx.altar.faceEachOther(player, npc);
    if (offered(player).paid) {
      playTalk(api, player, NPC.FOSSEGRIMEN, PAGE_FOSSEGRIMEN, IMBUED_LYRE, undefined, npc);
      return true;
    }
    playTalk(api, player, NPC.FOSSEGRIMEN, PAGE_FOSSEGRIMEN, STANDARD, altarTalk, npc);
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
    const permanent = permanentCondition(player, value);
    if (permanent !== null) return permanent;
    const offering = OFFERINGS.find(({ item }) => value.includes(item.toLowerCase()));
    if (!offering) return null;
    const held = ctx.held(player, offering.fish);
    if (value.includes("does not have")) return !held;
    if (value.includes("is not wearing the ring of charos")) return held && !wearsCharos(player);
    if (value.includes("is wearing the ring of charos")) return held && wearsCharos(player);
    return held;
  }

  api.persistAttribute(PERMANENT_ATTRIBUTE, {});
  ctx.condition(answerCondition);
  ctx.line(countFish);
  ctx.action(STEP_PRESENT, presentPermanent);
  for (const id of STEPS_IMBUE) ctx.conditionStep(id, imbue);
  for (const id of STEPS_NO_FISH) ctx.action(id, (event) => { event.box = { statement: true }; });
  for (const offering of OFFERINGS) {
    ctx.conditionStep(offering.step, presentFish(offering));
    api.onItemOnObject(offering.item, "Strange altar", offerFish, { noted: false });
  }
  api.onObjectInteraction("Strange altar", { Summon: summon });
  api.onNpcInteraction("Fossegrimen", { "Talk-to": talkTo });
};

module.exports.altarTalk = altarTalk;
