/**
 * The Odd Old Man trades giantsoul amulets for 30 noted big bones apiece (Wiki:
 * Transcript:Odd Old Man, "Trading in giantsoul amulet"). The first trade explains the
 * exchange (the after-Rag-and-Bone-Man-III wording once Bone Voyage, its successor, is
 * complete); later ones go straight to the count. One amulet is a Yes/No choice, more
 * ask how many.
 */
const { startTranscript, loadTranscripts } = require("../quests/QuestRuntime");

const PAGE = "Odd Old Man";
const ODD_OLD_MEN = new Set([1259, 16895]);
const UNCHARGED = 30637;
const CHARGED = 30638;
const NOTED_BIG_BONES = 533;
const BONES_PER_AMULET = 30;
const MAX_STACK = 2147483647;
const MET_ATTRIBUTE = "odd-old-man:giantsoul-met";
const FIRST_BEFORE = "trading-in-giantsoul-amulet-first-time-before-completing-rag-and-bone-man-iii";
const FIRST_AFTER = "trading-in-giantsoul-amulet-first-time-after-completing-rag-and-bone-man-iii";
const SUBSEQUENT = "trading-in-giantsoul-amulet-subsequent-dialogue";
const ONE_CONDITION = "If the player has one giantsoul amulet:";
const MANY_CONDITION = "If the player has more than one giantsoul amulet:";
const SINGLE_RECEIVE = "NUmknE";
const MANY_RECEIVE = "gsQt9Y";
const QUANTITY_PROMPT = "How many amulets would you like to exchange?";
const QUANTITY_MENU_MODE = 23;

let api = null;
/** player -> amount picked at the quantity menu, consumed by the receive step that follows. */
const amounts = new WeakMap();

const totalAmulets = (player) => player.getInventory().getAmount(UNCHARGED) + player.getInventory().getAmount(CHARGED);

function boneVoyageComplete(player) {
  const request = { player, key: "bone_voyage", complete: false };
  api.emitCustomEvent("quest:is-complete", request);
  return request.complete === true;
}

/** The after/subsequent variants word their choice and input as "same as above": the first-time-before ones. */
function borrowBranches(steps) {
  const before = loadTranscripts(api)?.[PAGE]?.variants?.[FIRST_BEFORE] ?? [];
  const branchFor = (text) => before.find((step) => step.type === "condition" && step.text === text)?.steps;
  return steps.map((step) => {
    if (step.type !== "condition") return step;
    const borrowed = branchFor(step.text);
    return borrowed ? { ...step, steps: borrowed } : step;
  });
}

function useAmulet(event) {
  const { player, itemId, slot } = event;
  const npcId = event.target?.getContentId?.(player) ?? event.npcId ?? event.target?.getId?.();
  if (!player || event.handled || !ODD_OLD_MEN.has(npcId)) return;
  if (itemId !== UNCHARGED && itemId !== CHARGED) return;
  if (player.getInventory().getItems()[slot]?.getId() !== itemId) return;
  const met = player.getAttribute(MET_ATTRIBUTE) === true;
  const variant = met ? SUBSEQUENT : boneVoyageComplete(player) ? FIRST_AFTER : FIRST_BEFORE;
  const play = startTranscript(api, player, npcId, PAGE, variant,
    variant === FIRST_BEFORE ? null : borrowBranches, event.target ?? event.npc ?? null);
  if (play === false) return;
  event.handled = true;
  player.setAttribute(MET_ATTRIBUTE, true);
}

function answerCondition({ player, npcId, text }) {
  if (!player || !ODD_OLD_MEN.has(npcId)) return null;
  if (text === ONE_CONDITION) return totalAmulets(player) === 1;
  if (text === MANY_CONDITION) return totalAmulets(player) > 1;
  if (text === "If zero:") return (amounts.get(player) ?? 0) === 0;
  if (text === "If not zero:") return (amounts.get(player) ?? 0) > 0;
  return null;
}

/** Slots the `count` amulets about to be taken occupy: one per amulet, or the stack's slot when it stacks. */
function freedSlots(inventory, count) {
  let freed = 0;
  let left = count;
  for (const item of inventory.getItems()) {
    if (!item || left <= 0) continue;
    const id = item.getId();
    if (id !== UNCHARGED && id !== CHARGED) continue;
    const amount = item.getAmount();
    const taken = Math.min(amount, left);
    freed += api.core.ItemDefinition.forId(id).isStackable() ? (taken === amount ? 1 : 0) : taken;
    left -= taken;
  }
  return freed;
}

/** Debit `count` amulets, uncharged first, and pay the noted bones for them, planned as one swap. */
function exchange(player, count, event) {
  const inventory = player.getInventory();
  if (count <= 0) return;
  // All or nothing: the whole payout must fit, counting slots the taken amulets free
  // and the room left in a bones stack already carried, or nothing changes hands.
  const payout = count * BONES_PER_AMULET;
  const existing = inventory.getAmount(NOTED_BIG_BONES);
  const fits = existing > 0
    ? existing + payout <= MAX_STACK
    : inventory.getFreeSlots() + freedSlots(inventory, count) > 0;
  if (!fits) {
    event.handled = true;
    event.end = true;
    return;
  }
  const uncharged = Math.min(count, inventory.getAmount(UNCHARGED));
  inventory.deleteNumber(UNCHARGED, uncharged);
  inventory.deleteNumber(CHARGED, count - uncharged);
  inventory.adds(NOTED_BIG_BONES, payout);
  event.box = { items: [NOTED_BIG_BONES] };
}

function askHowMany(event) {
  const { player } = event;
  const total = totalAmulets(player);
  if (total <= 0) {
    event.handled = true;
    event.end = true;
    return;
  }
  event.handled = true;
  event.wait = (resume) => {
    player.getPacketSender().sendCreationMenu(new api.core.CreationMenu(QUANTITY_PROMPT, [UNCHARGED], {
      execute: (_chosen, amount) => {
        amounts.set(player, Math.min(total, Math.max(0, Math.trunc(Number(amount)) || 0)));
        resume();
      },
    }, { mode: QUANTITY_MENU_MODE, maxAmount: total, lastAmount: 1 }));
  };
}

function onAction(event) {
  if (!event?.player || !ODD_OLD_MEN.has(event.npcId) || event.handled) return;
  if (event.step?.type === "input" && event.text === QUANTITY_PROMPT) {
    askHowMany(event);
    return;
  }
  if (event.stepId === SINGLE_RECEIVE) exchange(event.player, 1, event);
  else if (event.stepId === MANY_RECEIVE) exchange(event.player, amounts.get(event.player) ?? 0, event);
}

function fillAmount(event) {
  if (!event?.player || !ODD_OLD_MEN.has(event.npcId)) return;
  if (!String(event.text ?? "").includes("[input * 30]")) return;
  event.text = String(event.text).replaceAll("[input * 30]", String((amounts.get(event.player) ?? 0) * BONES_PER_AMULET));
}

module.exports = {
  name: "OddOldMan",
  description: "The Odd Old Man exchanges giantsoul amulets for 30 noted big bones each.",
  register(pluginApi) {
    api = pluginApi;
    api.persistAttribute(MET_ATTRIBUTE, false);
    api.onItemOnNpc(useAmulet);
    api.onNpcDialogueCondition(answerCondition);
    api.onCustomEvent("npc-dialogue:action", onAction);
    api.onCustomEvent("npc-dialogue:line", fillAmount);
  },
};
