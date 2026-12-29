const { loadTranscripts } = require("../../quests/QuestRuntime");

const DIARY = "ardougne";
const TASK = "equip-iban-s-upgraded-staff-or-upgrade-an-iban-s";
const UPGRADE_ACTION_ID = "ALBm9G";
// The broken staff's 400,000-coin upgrade: the transcript's "Player loses 400,000 coins." step. Its
// "receive Iban's staff (u)" step that follows is left alone, so the staff is handed over once, here.
const BROKEN_STAFF_UPGRADE_ACTION_ID = "9Xhdxe";
// The repair: "You give the mage 200,000 coins and the staff..." starts it, "Player loses 200,000 coins." is the
// exchange. Its "receive Iban's staff" step is left alone, as above.
const REPAIR_START_MESSAGE_ID = "OFrnZb";
const REPAIR_ACTION_ID = "xEl_o_";
const REPAIR_COST = 200000;
const UPGRADE_COST = 200000;
const BROKEN_STAFF_UPGRADE_COST = 400000;
const QUEST_KEY = "underground_pass";
const DARK_MAGE_PAGE = "Dark Mage";
const POST_QUEST_VARIANT = "standard-dialogue-post-quest-dialogue";
const STAVES_VARIANT = "staves-dialogue";
const BROKEN_STAFF_ITEMON_VARIANT = "using-a-broken-iban-s-staff-on-dark-mage";
const STAFF_ITEMON_VARIANT = "using-an-iban-s-staff-on-dark-mage";
// The same question in his talk and in his "Staves" option.
const NO_STAVES_CONDITION_ID = "Se9Rip";
const NO_STAVES_CONDITION_IDS = [NO_STAVES_CONDITION_ID, "J-bj3o"];
const RECHARGE_STAFF_CONDITION_ID = "XQwCyF";
const RECHARGE_STAFF_CONDITION_IDS = [RECHARGE_STAFF_CONDITION_ID, "Dh1LPx"];
const UPGRADE_STAFF_CONDITION_ID = "cu2yI4";
const UPGRADE_STAFF_CONDITION_IDS = [UPGRADE_STAFF_CONDITION_ID, "ZAs-lR"];
const UPGRADE_COST_CONDITION_ID = "sndc6v";
const BROKEN_STAFF_CONDITION_ID = "MEuVEB";
const BROKEN_STAFF_CONDITION_IDS = [BROKEN_STAFF_CONDITION_ID, "IpRH10"];
const REPAIR_COST_CONDITION_ID = "kK63og";
const BROKEN_STAFF_UPGRADE_COST_CONDITION_ID = "e094cD";

function isDarkMage(npcId, core) {
  return npcId === core.NpcIdentifiers.DARK_MAGE_2 || npcId === core.NpcIdentifiers.DARK_MAGE_3;
}

function isActivePlayer(player) {
  return player?.isRegistered?.() === true && player.getHitpoints?.() > 0 && !player.isDyingReturn?.();
}

function hasCompletedUndergroundPass(player, registry) {
  const quest = { player, key: QUEST_KEY, complete: false };
  registry.emitCustomEvent("quest:is-complete", quest);
  return quest.complete === true;
}

function selectVariant({ player, npcId }, registry) {
  if (!isDarkMage(npcId, registry.core) || !isActivePlayer(player)) return null;
  return hasCompletedUndergroundPass(player, registry) ? POST_QUEST_VARIANT : null;
}

function hasIbanStaff(inventory) {
  return inventory.getValidItems().some((item) => {
    const name = item.getDefinition()?.getName?.() ?? "";
    return /iban.*staff/i.test(name);
  });
}

/** Any Iban's staff the Dark Mage recharges, the (o) variants included (IbansStaff.plugin.js isStaffId). */
function hasRechargeableIbanStaff(inventory, core) {
  const ids = core.ItemIdentifiers;
  return [ids.IBANS_STAFF, ids.IBANS_STAFF_U_, ids.IBANS_STAFF_O_, ids.IBANS_STAFF_U_O_].some((id) => inventory.contains(id));
}

const ITEMON_NOT_COMPLETED_CONDITION_ID = "ol6YCU"; // whole-staff item-on variant's "not fully completed" guard

function conditionAnswer({ player, npcId, pages, stepId }, registry) {
  if (!isDarkMage(npcId, registry.core) || !isActivePlayer(player)
    || !pages?.some((page) => page.page === DARK_MAGE_PAGE)) return null;
  if (stepId === ITEMON_NOT_COMPLETED_CONDITION_ID) return !hasCompletedUndergroundPass(player, registry);
  if (!hasCompletedUndergroundPass(player, registry)) return null;

  const inventory = player.getInventory();
  if (NO_STAVES_CONDITION_IDS.includes(stepId)) return !hasIbanStaff(inventory);
  if (RECHARGE_STAFF_CONDITION_IDS.includes(stepId)) return hasRechargeableIbanStaff(inventory, registry.core);
  if (UPGRADE_STAFF_CONDITION_IDS.includes(stepId)) return inventory.contains(registry.core.ItemIdentifiers.IBANS_STAFF);
  if (stepId === UPGRADE_COST_CONDITION_ID) {
    return inventory.contains(registry.core.ItemIdentifiers.IBANS_STAFF)
      && coinPaymentPlan(inventory, registry.core.ItemIdentifiers.COINS, UPGRADE_COST) !== null;
  }
  if (BROKEN_STAFF_CONDITION_IDS.includes(stepId)) return inventory.contains(registry.core.ItemIdentifiers.IBANS_STAFF_2);
  if (stepId === REPAIR_COST_CONDITION_ID) return canRepair(inventory, registry.core.ItemIdentifiers);
  if (stepId === BROKEN_STAFF_UPGRADE_COST_CONDITION_ID) {
    return inventory.contains(registry.core.ItemIdentifiers.IBANS_STAFF_2)
      && coinPaymentPlan(inventory, registry.core.ItemIdentifiers.COINS, BROKEN_STAFF_UPGRADE_COST) !== null;
  }
  return null;
}

function coinPaymentPlan(inventory, coinsId, amount) {
  let remaining = amount;
  const items = inventory.getItems();
  const plan = [];
  for (let slot = 0; slot < items.length && remaining > 0; slot++) {
    const held = items[slot];
    if (held?.getId?.() !== coinsId || held.getAmount() <= 0) continue;
    const consumed = Math.min(remaining, held.getAmount());
    plan.push({ slot, amount: consumed });
    remaining -= consumed;
  }
  return remaining === 0 ? plan : null;
}

function canRepair(inventory, ids) {
  return inventory.contains(ids.IBANS_STAFF_2) && coinPaymentPlan(inventory, ids.COINS, REPAIR_COST) !== null;
}

/**
 * The broken staff and the coins for a whole one. His other menu offers it without the price's condition, so ask first;
 * the refusal's words are ours.
 */
function repairStaff(event, registry) {
  const { player, npcId, stepId } = event;
  if (event.handled || !isDarkMage(npcId, registry.core) || !isActivePlayer(player)) return;
  const ids = registry.core.ItemIdentifiers;
  const inventory = player.getInventory();
  if (!canRepair(inventory, ids)) {
    event.handled = event.end = true;
    player.sendMessage(`You need a broken Iban's staff and ${REPAIR_COST.toLocaleString("en-US")} coins for the repair.`);
    return;
  }
  if (stepId !== REPAIR_ACTION_ID) return;
  event.handled = true;
  inventory.deleted(ids.IBANS_STAFF_2, 1, false);
  inventory.deleteNumber(ids.COINS, REPAIR_COST);
  inventory.add(new registry.core.Item(ids.IBANS_STAFF), false);
  inventory.refreshItems();
}

const words = (step) => step.player ?? step.npc ?? step.text;

/** The "Staves" page writes "same as above" for what his talk goes on to say: here that part is put back in. */
function continuedByTalk(steps, services) {
  const jump = steps.findIndex((step) => step.type === "jump" && step.reference === "above");
  if (jump < 1) return steps;
  for (const { steps: talk = [] } of services) {
    const at = talk.findLastIndex((step) => words(step) === words(steps[jump - 1]));
    if (at >= 0) return [...steps.slice(0, jump), ...talk.slice(at + 1)];
  }
  return steps;
}

function stavesMenu(registry, steps) {
  const talk = loadTranscripts(registry)[DARK_MAGE_PAGE].variants[POST_QUEST_VARIANT];
  const services = talk.find((step) => step.type === "choice").options;
  return steps.map((step) => step.type !== "choice" ? step : {
    ...step, options: step.options.map((option) => ({ ...option, steps: continuedByTalk(option.steps, services) })),
  });
}

/** His "Staves" option, which he shows once the quest is done (varp 161): his talk's services without the greeting. */
function openStaves(registry, { player, npc, npcId }) {
  if (!isDarkMage(npcId, registry.core) || !hasCompletedUndergroundPass(player, registry)) return false;
  const request = {
    player, npc, npcId, variant: { page: DARK_MAGE_PAGE, variant: STAVES_VARIANT }, exact: true, select: stavesMenu.bind(null, registry),
  };
  registry.emitCustomEvent("npc-dialogue:start", request);
  return request.handled === true;
}

function performUpgrade(event, registry, { actionId, staffId, cost }) {
  const { player, npcId, stepId } = event ?? {};
  if (event?.handled || !isDarkMage(npcId, registry.core) || stepId !== actionId || !isActivePlayer(player)) return;
  event.handled = true;

  const inventory = player.getInventory();
  if (!hasCompletedUndergroundPass(player, registry)) {
    player.sendMessage("You must complete Underground Pass before the Dark Mage can upgrade your staff.");
    return;
  }
  if (!inventory.contains(staffId)) {
    player.sendMessage(staffId === registry.core.ItemIdentifiers.IBANS_STAFF_2
      ? "You need to have the broken Iban's staff in your inventory."
      : "You need to have Iban's staff in your inventory.");
    return;
  }
  const payment = coinPaymentPlan(inventory, registry.core.ItemIdentifiers.COINS, cost);
  if (!payment) {
    player.sendMessage(`You need ${cost.toLocaleString("en-US")} coins to upgrade Iban's staff.`);
    return;
  }

  inventory.deleted(staffId, 1, false);
  for (const { slot, amount } of payment) {
    inventory.deletedItem(new registry.core.Item(registry.core.ItemIdentifiers.COINS, amount), slot, false);
  }
  inventory.add(new registry.core.Item(registry.core.ItemIdentifiers.IBANS_STAFF_U_), false);
  inventory.refreshItems();
  registry.emitCustomEvent("diary:task", { player, diary: DIARY, task: TASK });
  player.sendMessage("The mage summons the power of Zamorak and upgrades your Staff of Iban.");
}

function upgradeStaff(event, registry) {
  if (event?.stepId === UPGRADE_ACTION_ID) {
    performUpgrade(event, registry, {
      actionId: UPGRADE_ACTION_ID,
      staffId: registry.core.ItemIdentifiers.IBANS_STAFF,
      cost: UPGRADE_COST,
    });
  } else if (event?.stepId === BROKEN_STAFF_UPGRADE_ACTION_ID) {
    performUpgrade(event, registry, {
      actionId: BROKEN_STAFF_UPGRADE_ACTION_ID,
      staffId: registry.core.ItemIdentifiers.IBANS_STAFF_2,
      cost: BROKEN_STAFF_UPGRADE_COST,
    });
  } else if (event?.stepId === REPAIR_START_MESSAGE_ID || event?.stepId === REPAIR_ACTION_ID) {
    repairStaff(event, registry);
  }
}

function equippedUpgradedStaff({ player } = {}, registry) {
  if (!isActivePlayer(player)) return;
  const weapon = player?.getEquipment?.()?.getItems?.()[registry.core.Equipment.WEAPON_SLOT];
  if (weapon?.getId?.() !== registry.core.ItemIdentifiers.IBANS_STAFF_U_) return;
  registry.emitCustomEvent("diary:task", { player, diary: DIARY, task: TASK });
}

/**
 * Using an Iban's staff (or the broken one) on him: his page's item-on variants. Any staff his
 * talk recharges counts, upgraded and ornamented included. The broken staff's ends in a jump
 * above that only the talk's services can continue, so the Staves steps are spliced in where
 * the jump was (as openStaves does for his option); it needs Underground Pass done, while a
 * whole staff is shown before that too and the variant's own condition refuses him.
 */
function useStaffOnMage(registry, event) {
  const { player, itemId } = event;
  const npcId = event.npcId ?? event.target?.getId?.();
  if (!isDarkMage(npcId, registry.core) || !isActivePlayer(player)) return;
  const ids = registry.core.ItemIdentifiers;
  const broken = itemId === ids.IBANS_STAFF_2;
  const rechargeable = [ids.IBANS_STAFF, ids.IBANS_STAFF_U_, ids.IBANS_STAFF_O_, ids.IBANS_STAFF_U_O_].includes(itemId);
  if (!broken && !rechargeable) return;
  if (broken && !hasCompletedUndergroundPass(player, registry)) return;
  const staves = broken ? loadTranscripts(registry)[DARK_MAGE_PAGE].variants[STAVES_VARIANT] : [];
  const request = {
    player, npc: event.npc ?? event.target, npcId,
    variant: { page: DARK_MAGE_PAGE, variant: broken ? BROKEN_STAFF_ITEMON_VARIANT : STAFF_ITEMON_VARIANT },
    exact: true,
    select: (steps) => stavesMenu(registry, [...steps.filter((step) => step.type !== "jump"), ...staves]),
  };
  registry.emitCustomEvent("npc-dialogue:start", request);
  if (request.handled === true) event.handled = true;
}

function onNpcDialogueVariant(registry, event) {
  return selectVariant(event, registry);
}

function onNpcDialogueCondition(registry, event) {
  return conditionAnswer(event, registry);
}

function onDialogueAction(registry, event) {
  return upgradeStaff(event, registry);
}

function onEquipmentChanged(registry, event) {
  return equippedUpgradedStaff(event, registry);
}

module.exports = {
  dependsOn: ["Quests"],
  register(registry) {
    registry.onNpcInteraction("Dark Mage", { Staves: openStaves.bind(null, registry) });
    registry.onItemOnNpc?.(useStaffOnMage.bind(null, registry), { noted: false });
    registry.onNpcDialogueVariant(onNpcDialogueVariant.bind(null, registry));
    registry.onNpcDialogueCondition(onNpcDialogueCondition.bind(null, registry));
    registry.onCustomEvent("npc-dialogue:action", onDialogueAction.bind(null, registry));
    registry.onCustomEvent("equipment:changed", onEquipmentChanged.bind(null, registry));
  },
  _test: {
    isDarkMage, isActivePlayer, hasCompletedUndergroundPass, selectVariant, hasIbanStaff,
    conditionAnswer, coinPaymentPlan, performUpgrade, upgradeStaff, equippedUpgradedStaff,
    UPGRADE_ACTION_ID, BROKEN_STAFF_UPGRADE_ACTION_ID, TASK, UPGRADE_COST, BROKEN_STAFF_UPGRADE_COST,
    POST_QUEST_VARIANT, NO_STAVES_CONDITION_ID, RECHARGE_STAFF_CONDITION_ID,
    UPGRADE_STAFF_CONDITION_ID, UPGRADE_COST_CONDITION_ID, BROKEN_STAFF_CONDITION_ID,
    BROKEN_STAFF_UPGRADE_COST_CONDITION_ID,
  },
};
