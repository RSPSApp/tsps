/**
 * Sandicrahb's boat between the beach south of Hosidius and Crabclaw Isle (Wiki: Sandicrahb 15286727 and its
 * transcript 14887550; docs/sandicrahb-ferry.md).
 *
 * - Two NPCs: tribes_boatman (7483) on the beach and tribes_boatman_island (7484) on the isle, both with
 *   Talk-to and Travel.
 * - The way out costs 10,000 coins, 5,000 once the easy Kourend & Kebos Diary is complete and nothing once
 *   the medium one is. The way back is free.
 * - The trips are ferries.json's "crabclaw-isle" and "crabclaw-isle-back" fade routes, as rsprox 3028 (revision
 *   231) recorded them for a player with the diary complete: ticks 935-940 and 1294-1298. After "That's a nice
 *   boat!" or "Who are you?" his menu comes back without that option (ticks 452 and 657).
 *
 * Ours, as no recording shows a paid trip, a refusal or a click on Travel:
 * - the line for 10,000 coins is the Wiki's for 5,000 with the other fare, as the Wiki marks it missing;
 * - a paid trip shows its line in the box of the free one and takes as long, the only trip that is recorded;
 * - the menu after "Why so much?" at 10,000 coins is the one at 5,000, as the Wiki marks it missing too;
 * - Travel sails at once for the fare, or has him refuse, as the Wiki has it for Andras and his 10,000 coins.
 */
const Common = require("./Common.Ferries");
const Voyages = require("./Voyages.Ferries");
const { loadTranscripts } = require("../../quests/QuestRuntime");

const PAGE = "Sandicrahb";
const ISLE_NPC = "tribes_boatman_island";
const VARIANTS = { beach: "standard-dialogue", isle: "on-crabclaw-isle" };
const OUT = "crabclaw-isle";
const BACK = "crabclaw-isle-back";
const FULL_FARE = 10000;
const EASY_FARE = 5000;
/** How near the conversation's Sandicrahb must be for him to sail (talking needs him beside the player). */
const NEAR = 15;

/** The transcript's step ids: the fare's branches, the lines that start a trip and the menu the Wiki lacks. */
const FARE_CONDITIONS = { "YgG-4_": FULL_FARE, "EPSM-q": EASY_FARE, Z_LcvD: 0 };
const STEPS = { pay: ["tSVBJa", "vSPxxA"], free: "2aX16I", back: "2VmgXB", missingMenu: "SarFlE" };
const POOR_CONDITION = "If the player does not have enough coins:";
const PAY_OPTION = "Ok, here's the ridiculous sum of money...";
const TOO_MUCH_OPTION = "That's too much for me.";

const core = () => Common.core;
const coins = (player) => player.getInventory().getAmount(core().ItemIdentifiers.COINS);
const isSandicrahb = (event) => event?.definition?.getName?.() === PAGE;
const onIsle = (event) => Common.npcGameval(event.npc, event.npcId) === ISLE_NPC;

function completed(player, tier) {
  const request = { player, diary: "kourend", tier, complete: false };
  Common.api.emitCustomEvent("diary:is-complete", request);
  return request.complete === true;
}

function fareFor(player) {
  if (completed(player, "medium")) return 0;
  return completed(player, "easy") ? EASY_FARE : FULL_FARE;
}

const beachSteps = () => loadTranscripts(Common.api)[PAGE].variants[VARIANTS.beach];
/** "I don't have that sort of money!" and what follows. The 5,000 branch only points at the 10,000 one's. */
const refusalSteps = (steps = beachSteps()) => Common.conditionSteps(steps, POOR_CONDITION) ?? [];

/** The 5,000 branch's menu after "Why so much?". */
function tooMuchMenu(steps = beachSteps()) {
  for (const step of steps ?? []) {
    if (step?.type === "choice" && step.options.some((option) => option.text === TOO_MUCH_OPTION)) return step;
    for (const nested of [step?.steps, ...(step?.options ?? []).map((option) => option.steps)]) {
      const found = tooMuchMenu(nested ?? []);
      if (found) return found;
    }
  }
  return null;
}

/** Takes the fare, if the player carries it, and sails. False when they cannot pay. */
function sailOut(player) {
  if (Common.travelling(player) || !Voyages.canGo(player, OUT)) return true;
  const fare = fareFor(player);
  if (fare === 0) {
    Voyages.travel(player, OUT);
    return true;
  }
  if (coins(player) < fare) return false;
  const inventory = player.getInventory();
  inventory.deleteNumber(core().ItemIdentifiers.COINS, fare);
  inventory.refreshItems();
  Voyages.travel(player, OUT, `You pay Sandicrahb ${fare.toLocaleString("en-US")} coins and depart for Crabclaw Isle.`);
  return true;
}

function selectVariant(event) {
  if (!event.player || !isSandicrahb(event)) return null;
  return { page: PAGE, variant: onIsle(event) ? VARIANTS.isle : VARIANTS.beach };
}

function answerCondition(event) {
  if (!event.player || !isSandicrahb(event)) return null;
  // The fare's menu answers it (shapeMenu), for both fares.
  if (event.text === POOR_CONDITION) return false;
  const fare = FARE_CONDITIONS[event.stepId];
  return fare === undefined ? null : fare === fareFor(event.player);
}

/** The fare's menu becomes his refusal without the coins; the opening menu comes back without the option just chosen. */
function shapeMenu(notice) {
  if (!isSandicrahb(notice)) return;
  const options = notice.options ?? [];
  if (options.some((option) => option.text === PAY_OPTION) && coins(notice.player) < fareFor(notice.player)) {
    const refusal = { text: PAY_OPTION, steps: refusalSteps() };
    notice.options = [refusal];
    notice.select = refusal;
    return;
  }
  if (notice.via === "other" && notice.chosen) notice.options = options.filter((option) => option.text !== notice.chosen);
}

function dialogueAction(event) {
  if (event.handled || !isSandicrahb(event)) return;
  const { player, stepId } = event;
  if (stepId === STEPS.missingMenu) {
    event.handled = true;
    event.steps = [tooMuchMenu()];
    return;
  }
  const out = stepId === STEPS.free || STEPS.pay.includes(stepId);
  if (!out && stepId !== STEPS.back) return;
  event.handled = true;
  // The trip's box replaces the conversation; anything that stops the trip ends it instead.
  event.end = true;
  // A conversation started during an earlier trip's fade (NPC clicks still work then) can outlast it.
  const boatman = event.npc?.getLocation?.();
  if (boatman && !boatman.isWithinDistance(player.getLocation(), NEAR)) return;
  if (!out) Voyages.travel(player, BACK);
  else if (!sailOut(player)) event.steps = refusalSteps();
}

function travelOption(event) {
  const { player } = event;
  if (onIsle(event)) {
    Voyages.travel(player, BACK);
    return;
  }
  if (sailOut(player)) return;
  Common.playTranscript(player, Common.speaker(event), { page: PAGE, variant: VARIANTS.beach, exact: true, select: refusalSteps });
}

function attach(api) {
  api.onNpcDialogueVariant(selectVariant);
  api.onNpcDialogueCondition(answerCondition);
  api.onCustomEvent("npc-dialogue:menu", shapeMenu);
  api.onCustomEvent("npc-dialogue:action", dialogueAction);
  api.onNpcInteraction(PAGE, { Travel: travelOption });
}

module.exports = { attach };
