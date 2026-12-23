const DIARY = "ardougne";
const TASK = "claim-buckets-of-sand-from-bert-in-yanille";
const QUEST_STAGE_ATTRIBUTE = "quest.hand_in_the_sand.stage";
const INTRO_SEEN_ATTRIBUTE = "ardougne-bert-sand:intro-seen";
const LAST_DELIVERY_ATTRIBUTE = "ardougne-bert-sand:last-delivery";
const ENABLED_ATTRIBUTE = "ardougne-bert-sand:enabled";
const NOTIFY_ATTRIBUTE = "ardougne-bert-sand:notify";
const QUEST_COMPLETE_STAGE = 160;
const SAND_AMOUNT = 84;
const BANK_SPACE_CONDITION_ID = "C_Ed6h";
const INTRO_MESSAGE_ID = "Z7jI9d";
/** Bert's two elite-only options, which share one condition text. */
const NOTIFY_OFF_OPTION_ID = "_yOZjP";
const NOTIFY_ON_OPTION_ID = "qZPiUv";
/** 398 rsprox recordings, all of players with the elite diary (227/242 t6, 236/3952 t79). */
const DELIVERED_MESSAGE = `<col=dc143c>Bert has delivered ${SAND_AMOUNT} buckets of sand to your bank.</col>`;
const INTRO_VARIANT = "after-the-hand-in-the-sand";
const DAILY_VARIANT = "subsequent-times-following-completion-of-the-hand-in-the-sand";
const DISABLED_VARIANT = "subsequent-times-following-completion-of-the-hand-in-the-sand-if-sand-deliveries-are-disabled";

function isComplete(player) {
  return Number(player?.getAttribute?.(QUEST_STAGE_ATTRIBUTE)) >= QUEST_COMPLETE_STAGE;
}

function hasEliteDiary(api, player) {
  const query = { player, diary: DIARY, tier: "elite", complete: false };
  api.emitCustomEvent("diary:is-complete", query);
  return query.complete === true;
}

function isUltimateIronman(api, player) {
  const query = { player, mode: "none" };
  api.emitCustomEvent("ironman:mode", query);
  return query.mode === "ultimate" || player.getAttribute?.("ironman:mode") === "ultimate";
}

function bankTabs(api, player) {
  const excluded = api.core.Bank.BANK_SEARCH_TAB_INDEX;
  // Tabs are made on first use, so a bank never opened has none: the main tab is where the sand goes.
  player.getBank?.(0);
  return (player.getBanks?.() ?? []).filter((bank, tab) => bank && tab !== excluded);
}

function deliveryBank(api, player) {
  const item = new api.core.Item(api.core.ItemIdentifiers.BUCKET_OF_SAND, SAND_AMOUNT);
  const banks = bankTabs(api, player);
  return banks.find((bank) => bank.getAddableAmount?.(item) >= SAND_AMOUNT) ?? null;
}

function hasDeliverySpace(api, player) {
  return !isUltimateIronman(api, player) && deliveryBank(api, player) !== null;
}

function today(now = () => new Date()) {
  return now().toISOString().slice(0, 10);
}

function selectVariant({ player, npcId }, api) {
  if (npcId !== api.core.NpcIdentifiers.BERT && npcId !== api.core.NpcIdentifiers.BERT_2) return null;
  if (!isComplete(player)) return null;
  if (player.getAttribute(INTRO_SEEN_ATTRIBUTE) !== true) return INTRO_VARIANT;
  if (player.getAttribute(ENABLED_ATTRIBUTE) === false) return DISABLED_VARIANT;
  return DAILY_VARIANT;
}

function onDialogueVariant(api, event) {
  return selectVariant(event, api);
}

function onDialogueCondition(api, now, { player, text, stepId }) {
  if (!isComplete(player) || typeof text !== "string") return null;
  // The Wiki lists both; the one that would change nothing is left out.
  if (stepId === NOTIFY_OFF_OPTION_ID) return hasEliteDiary(api, player) && player.getAttribute(NOTIFY_ATTRIBUTE) !== false;
  if (stepId === NOTIFY_ON_OPTION_ID) return hasEliteDiary(api, player) && player.getAttribute(NOTIFY_ATTRIBUTE) === false;
  if (text.includes("no space for the sand in their bank, or is an Ultimate Ironman")) {
    return !hasDeliverySpace(api, player);
  }
  if (text.includes("space for the sand in their bank")) return hasDeliverySpace(api, player);
  if (text.includes("already claimed their sand for the day")) {
    return player.getAttribute(LAST_DELIVERY_ATTRIBUTE) === today(now);
  }
  return null;
}

function onDialogueConditionEvent(api, now, { player, npcId, stepId }) {
  if (!player || (npcId !== api.core.NpcIdentifiers.BERT && npcId !== api.core.NpcIdentifiers.BERT_2)) return;
  if (!isComplete(player) || stepId !== BANK_SPACE_CONDITION_ID) return;
  payClaim(api, player, now);
}

function onDialogueAction(event) {
  const { player, stepId } = event;
  if (!player || !isComplete(player)) return;
  if (stepId === INTRO_MESSAGE_ID) player.setAttribute(INTRO_SEEN_ATTRIBUTE, true);
}

function onDialogueLine(api, { player, npcId, text }) {
  if (!player || !isComplete(player)) return;
  if (npcId !== api.core.NpcIdentifiers.BERT && npcId !== api.core.NpcIdentifiers.BERT_2) return;
  if (text === "I no longer want sand deliveries.") player.setAttribute(ENABLED_ATTRIBUTE, false);
  if (text === "I'd like daily sand deliveries again.") player.setAttribute(ENABLED_ATTRIBUTE, true);
  if (text === "Please don't notify me when you deliver sand.") player.setAttribute(NOTIFY_ATTRIBUTE, false);
  if (text === "Can you notify me when you deliver sand?") player.setAttribute(NOTIFY_ATTRIBUTE, true);
}

function sandOption(api, now, { player, npcId }) {
  if (npcId !== api.core.NpcIdentifiers.BERT_2 || !isComplete(player)) return false;
  if (player.getAttribute(ENABLED_ATTRIBUTE) === false) return true;
  if (payClaim(api, player, now)) {
    player.sendMessage("Bert delivers the sand to your bank.");
  } else if (player.getAttribute(LAST_DELIVERY_ATTRIBUTE) === today(now)) {
    player.sendMessage("Bert has already delivered your sand today.");
  } else if (isUltimateIronman(api, player)) {
    player.sendMessage("As an Ultimate Ironman, use a bucket on Bert's sandpit.");
  } else if (!hasDeliverySpace(api, player)) {
    player.sendMessage("Your bank has no room for the sand.");
  }
  return true;
}

/** Wiki (Bert): with the elite Ardougne Diary he sends the day's sand by himself when the player logs in. */
function onLogin(api, now, { player }) {
  if (!isComplete(player) || !hasEliteDiary(api, player) || !payClaim(api, player, now)) return;
  if (player.getAttribute(NOTIFY_ATTRIBUTE) !== false) player.sendMessage(DELIVERED_MESSAGE);
}

function register(api, options = {}) {
  api.persistAttribute(INTRO_SEEN_ATTRIBUTE, false);
  api.persistAttribute(LAST_DELIVERY_ATTRIBUTE);
  api.persistAttribute(ENABLED_ATTRIBUTE, true);
  api.persistAttribute(NOTIFY_ATTRIBUTE, true);

  api.onPlayerLogin(onLogin.bind(null, api, options.now));
  api.onNpcDialogueVariant(onDialogueVariant.bind(null, api));
  api.onNpcDialogueCondition(onDialogueCondition.bind(null, api, options.now));
  api.onCustomEvent("npc-dialogue:condition", onDialogueConditionEvent.bind(null, api, options.now));
  api.onCustomEvent("npc-dialogue:action", onDialogueAction);
  api.onCustomEvent("npc-dialogue:line", onDialogueLine.bind(null, api));
  api.onCustomEvent("sand-pit:filled", onSandPitFilled.bind(null, api));
  api.onNpcInteraction("Bert", { Sand: sandOption.bind(null, api, options.now) });
}

function onSandPitFilled(api, { player, objectId, location }) {
  if (objectId !== api.core.ObjectIdentifiers.SANDPIT || !isUltimateIronman(api, player)) return;
  const { x, y, z } = location;
  if (x !== 2542 || y !== 3103 || z !== 0) return;
  api.emitCustomEvent("diary:task", { player, diary: DIARY, task: TASK });
}

function payClaim(api, player, now) {
  const day = today(now);
  if (player.getAttribute(ENABLED_ATTRIBUTE) === false) return false;
  if (player.getAttribute(LAST_DELIVERY_ATTRIBUTE) === day || !hasDeliverySpace(api, player)) return false;
  const bank = deliveryBank(api, player);
  if (!bank) return false;

  const sandItemId = api.core.ItemIdentifiers.BUCKET_OF_SAND;
  const before = bank.getAmount(sandItemId);
  const item = new api.core.Item(sandItemId, SAND_AMOUNT);
  if (bank.getAddableAmount(item) < SAND_AMOUNT) return false;
  const previousDate = player.getAttribute(LAST_DELIVERY_ATTRIBUTE);
  // Claim before bank mutation so a reentrant transcript callback cannot duplicate the deposit.
  player.setAttribute(LAST_DELIVERY_ATTRIBUTE, day);
  let added;
  try {
    bank.add(item, true);
    added = bank.getAmount(sandItemId) - before;
  } catch (error) {
    const partial = bank.getAmount(sandItemId) - before;
    if (partial > 0) bank.deleteNumber(sandItemId, partial);
    player.setAttribute(LAST_DELIVERY_ATTRIBUTE, previousDate);
    throw error;
  }
  if (added !== SAND_AMOUNT) {
    if (added > 0) {
      bank.deleteNumber(sandItemId, added);
      bank.refreshItems?.();
    }
    player.setAttribute(LAST_DELIVERY_ATTRIBUTE, previousDate);
    return false;
  }

  api.emitCustomEvent("diary:task", { player, diary: DIARY, task: TASK });
  return true;
}

module.exports = {
  dependsOn: ["Quests"],
  register,
  _test: { isComplete, isUltimateIronman, bankTabs, deliveryBank, hasDeliverySpace, selectVariant, today, payClaim, onSandPitFilled,
    QUEST_STAGE_ATTRIBUTE, INTRO_SEEN_ATTRIBUTE, LAST_DELIVERY_ATTRIBUTE, BANK_SPACE_CONDITION_ID,
    SAND_AMOUNT,
    INTRO_MESSAGE_ID, INTRO_VARIANT, DAILY_VARIANT, DISABLED_VARIANT, ENABLED_ATTRIBUTE },
};
