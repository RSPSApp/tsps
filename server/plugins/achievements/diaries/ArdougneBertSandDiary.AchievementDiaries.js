const { CONTACT_SELECTED, CONTACTS, answerContact, live } = require("../../interface/npccontact/Contacts.NpcContact");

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
const DELIVER_OPTION = "Can you deliver my sand to my bank, please?";
/** For a player who has had the day's sand (its condition on the page says so). */
const ALREADY_OPTION = "Did you already give me some sand today?";
const STOP_OPTION = "I no longer want daily sand deliveries.";
const LEAVE_OPTION = "I'll see you another time.";
/** 398 rsprox recordings, all of players with the elite diary (227/242 t6, 236/3952 t79). */
const DELIVERED_MESSAGE = `<col=dc143c>Bert has delivered ${SAND_AMOUNT} buckets of sand to your bank.</col>`;
const INTRO_VARIANT = "after-the-hand-in-the-sand";
const DAILY_VARIANT = "subsequent-times-following-completion-of-the-hand-in-the-sand";
const DISABLED_VARIANT = "subsequent-times-following-completion-of-the-hand-in-the-sand-if-sand-deliveries-are-disabled";

/** Wiki (Dragon Inn): the building by his house, from where Transcript:Astral_Contact has him refuse to talk by magic. */
const DRAGON_INN = { minX: 2548, maxX: 2557, minY: 3077, maxY: 3082, z: 0 };

const DELIVERED_TEXT = "Bert delivers the sand to your bank.";
/** Two lines as his page has them, and as recorded (713118fcbffd42ab8aba06c472001d65 t1222, t1251). */
const RECORDED_WORDS = [
  ["buckets of sand direct to bank everday you say?", "buckets of sand direct to my bank, everday you say?"],
  ["I'll ge' on wi' movin' it.", "I'll ge' on wit' movin' it."],
];

/** How his page's words for a full bank begin, and ours for a stack of sand at its limit, which more free space doesn't help. */
const FULL_STACK = [
  ["Eeee, ye've go' no free space in yon bank", "Eeee, ye've go' too much sand in yon bank [player name]. Use some o' it fore ye come back ta me."],
  ["Ok, I'll make some more space in my bank", "Ok, I'll use some of my sand and come back!"],
];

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

/** The tab a deposit would use (the one with the player's sand or its placeholder, else one with room), if all of it fits. */
function deliveryBank(api, player) {
  const item = new api.core.Item(api.core.ItemIdentifiers.BUCKET_OF_SAND, SAND_AMOUNT);
  const bank = player.getBank(api.core.Bank.getTabForItem(player, item.getId()));
  return bank.getAddableAmount(item) >= SAND_AMOUNT ? bank : null;
}

function hasDeliverySpace(api, player) {
  return !isUltimateIronman(api, player) && deliveryBank(api, player) !== null;
}

/** The sand has its place in the bank, and only the stack's own limit keeps the delivery out. */
function sandStackFull(api, player) {
  const { Bank, ItemIdentifiers } = api.core;
  const bank = player.getBank(Bank.getTabForItem(player, ItemIdentifiers.BUCKET_OF_SAND));
  return bank.contains(ItemIdentifiers.BUCKET_OF_SAND) && !isUltimateIronman(api, player) && deliveryBank(api, player) === null;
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

/**
 * Recorded: his introduction ends in a message box, a delivery he is asked for in person in one with a bucket of sand
 * (713118fcbffd42ab8aba06c472001d65 t1226, t1255). By NPC Contact it stays a chatbox line: no recording has it.
 */
function onDialogueAction(api, event) {
  const { player, npc, stepId } = event;
  if (!player || !isComplete(player)) return;
  if (npc && event.text === DELIVERED_TEXT) event.box = { items: [api.core.ItemIdentifiers.BUCKET_OF_SAND] };
  if (stepId !== INTRO_MESSAGE_ID) return;
  event.box = { statement: true };
  player.setAttribute(INTRO_SEEN_ATTRIBUTE, true);
}

/**
 * - Without the elite diary a player has no deliveries of his own accord to turn off, and the recorded menu has "I'll see you
 *   another time." there (rsprox.com, rev 243, 713118fcbffd42ab8aba06c472001d65 t1243).
 * - Once the day's sand is in the bank he is asked "Did you already give me some sand today?" in place of asking for it.
 *   The Wiki's export files that option among the lines after a delivery, all of which end the talk. Ours: that it takes the
 *   other option's place (no recording has this menu); that one's four answers all promise the sand.
 * - His menu with deliveries turned off has that option too, "(above)" on the page, so under the same condition.
 */
function onDialogueMenu(api, now, event) {
  const { player, npcId } = event;
  if (npcId !== api.core.NpcIdentifiers.BERT && npcId !== api.core.NpcIdentifiers.BERT_2) return;
  const brought = player.getAttribute(LAST_DELIVERY_ATTRIBUTE) === today(now);
  event.options = event.options.filter((option) => brought || option.text !== ALREADY_OPTION).map((option) => {
    if (option.text === STOP_OPTION && !hasEliteDiary(api, player)) return { text: LEAVE_OPTION, steps: [{ player: LEAVE_OPTION }] };
    if (option.text !== DELIVER_OPTION || !brought) return option;
    return option.steps.flatMap((step) => step.options ?? []).find((entry) => entry.text === ALREADY_OPTION) ?? option;
  });
}

function onDialogueLine(api, request) {
  const { player, npcId, text } = request;
  if (!player || !isComplete(player)) return;
  if (npcId !== api.core.NpcIdentifiers.BERT && npcId !== api.core.NpcIdentifiers.BERT_2) return;
  const tooMuch = FULL_STACK.find(([fullBank]) => text?.startsWith(fullBank))?.[1];
  if (tooMuch && sandStackFull(api, player)) request.text = tooMuch;
  const [page, recorded] = RECORDED_WORDS.find(([words]) => text?.includes(words)) ?? [];
  if (page) request.text = text.replace(page, recorded);
  if (text === "I no longer want sand deliveries.") player.setAttribute(ENABLED_ATTRIBUTE, false);
  if (text === "I'd like daily sand deliveries again.") player.setAttribute(ENABLED_ATTRIBUTE, true);
  if (text === "Please don't notify me when you deliver sand.") player.setAttribute(NOTIFY_ATTRIBUTE, false);
  if (text === "Can you notify me when you deliver sand?") player.setAttribute(NOTIFY_ATTRIBUTE, true);
}

function sandOption(api, now, { player, npcId }) {
  if (npcId !== api.core.NpcIdentifiers.BERT_2 || !isComplete(player)) return false;
  if (player.getAttribute(ENABLED_ATTRIBUTE) === false) return true;
  if (payClaim(api, player, now)) {
    player.sendMessage(DELIVERED_TEXT);
  } else if (player.getAttribute(LAST_DELIVERY_ATTRIBUTE) === today(now)) {
    player.sendMessage("Bert has already delivered your sand today.");
  } else if (isUltimateIronman(api, player)) {
    player.sendMessage("As an Ultimate Ironman, use a bucket on Bert's sandpit.");
  } else if (!hasDeliverySpace(api, player)) {
    player.sendMessage("Your bank has no room for the sand.");
  }
  return true;
}

/** What he answers when asked for the sand by NPC Contact, once the player has asked. */
function contactAnswer(api, now, player) {
  if (payClaim(api, player, now)) {
    // The RuneScape Wiki's Transcript:NPC_Contact; the Old School one has only the day's sand already taken.
    return [
      { npc: "Ah, keep yer 'air on, I'll leg I' to tha bank wit' some sand fer ya." },
      { player: "Thanks!" },
      { type: "message", text: DELIVERED_TEXT },
    ];
  }
  if (player.getAttribute(LAST_DELIVERY_ATTRIBUTE) === today(now)) {
    return [
      { npc: "I be a wee bi' busy to 'elp wit' yon sand, come back tomorra." },
      { player: "Ok Bert, I'll come back for my sand a bit later on then!" },
    ];
  }
  // His own page's words for a full bank, or an Ultimate Ironman; onDialogueLine has others for a full stack.
  return [
    { npc: "Eeee, ye've go' no free space in yon bank [player name]. Make some room 'tween the fishes 'n boots fore ye come back ta me." },
    { player: "Ok, I'll make some more space in my bank and come back!" },
  ];
}

/** By NPC Contact (docs/npc-contact.md): the day's sand. With deliveries turned off he gets his own page's menu for that instead. */
function contacted(api, now, { player }) {
  if (!isComplete(player)) return null;
  const { x, y, z } = player.getLocation();
  const inside = z === DRAGON_INN.z && x >= DRAGON_INN.minX && x <= DRAGON_INN.maxX && y >= DRAGON_INN.minY && y <= DRAGON_INN.maxY;
  const greeting = [
    { player: "Hi there Bert." },
    { npc: "Huh? What tha doin' in marn ed?" },
    { player: "This is the voice of your conscience. Hand all your money to [player name]! Wooo wooo!" },
    { npc: "Be away with ya!" },
    { player: "Just kidding, I'm just using magic to talk to you. I'm totally 'armless." },
    { npc: inside ? "Oh ar. Hey, then why ya standon' so close? Speak in person please!" : "Oh ar. So wha' do thee want?" },
  ];
  if (inside) return { steps: greeting };
  if (player.getAttribute(ENABLED_ATTRIBUTE) === false) {
    return { variant: DISABLED_VARIANT, select: (steps) => [...greeting, ...steps.filter((step) => step.type === "choice")] };
  }
  return { steps: [...greeting, { player: "Could you hand some sand into my bank?" }, live(() => contactAnswer(api, now, player))] };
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
  api.onCustomEvent("npc-dialogue:action", onDialogueAction.bind(null, api));
  api.onCustomEvent("npc-dialogue:menu", onDialogueMenu.bind(null, api, options.now));
  api.onCustomEvent("npc-dialogue:line", onDialogueLine.bind(null, api));
  api.onCustomEvent("sand-pit:filled", onSandPitFilled.bind(null, api));
  api.onCustomEvent(CONTACT_SELECTED, answerContact.bind(null, api, CONTACTS.BERT, contacted.bind(null, api, options.now)));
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
  _test: { isComplete, isUltimateIronman, deliveryBank, hasDeliverySpace, selectVariant, today, payClaim, onSandPitFilled,
    QUEST_STAGE_ATTRIBUTE, INTRO_SEEN_ATTRIBUTE, LAST_DELIVERY_ATTRIBUTE, BANK_SPACE_CONDITION_ID,
    SAND_AMOUNT,
    INTRO_MESSAGE_ID, INTRO_VARIANT, DAILY_VARIANT, DISABLED_VARIANT, ENABLED_ATTRIBUTE },
};
