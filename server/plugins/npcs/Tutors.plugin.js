/**
 * Lumbridge tutors (https://oldschool.runescape.wiki/w/Tutor).
 *
 * The words are the wiki transcripts NpcDialogues already plays; this plugin answers
 * their prose conditions and hands out what they say the tutor gives:
 *   Captain Harlan (the Melee combat tutor's successor) talks and hands out his kits in
 *     Mudfoot's Big Adventure (plugins/quests/mudfoot), so he has no transcript play here.
 *   Finlay (the Fishing tutor's successor) - small fishing net (Transcript:Finlay).
 *   Monlum (the Mining tutor's successor) - bronze pickaxe (Transcript:Monlum).
 *   Feoras (the Smithing apprentice's successor) - hammer, and his shop (Transcript:Feoras).
 *   Wilfred (the Woodsman tutor's successor) - bronze axe, tinderbox, and his Woodcutting cape.
 *   Sani (the Master smithing tutor's successor) - hammer. His page has only the old tutor's
 *     historical section, so that plays: no live transcript or recording of his talk.
 *   Ranged combat tutor - Claim: training bow + 25 training arrows.
 *   Magic combat tutor  - Claim: 30 mind runes + 30 air runes.
 *     Ranged and Magic share one claim every 30 minutes, and only top up what the
 *     player has none of (inventory, bank or worn). Since revision 242 no NPC in the cache has
 *     either name (their ids now belong to Farmer Bea), and the Wiki files the Magic combat
 *     tutor's claims as historical on Mikasi's page (Mikasi is now the Lumbridge diary's NPC),
 *     so these claims are kept but nothing in the world offers them.
 * Otherwise only each tutor's live transcript plays; the Wiki's Historical sections never do.
 * Skill-level menus ("If the player has level 1-28 Fishing:") are answered for every tutor.
 */
const { getRegisteredQuests } = require("../quests/QuestRuntime");
const { takeInto } = require("../items/TakeInto");

const CLAIM_ATTRIBUTE = "tutors.combat_claim_at";
// The pre-Settings save of the ammo toggle; migrated into the Setting at login.
const AUTO_EQUIP_ATTRIBUTE = "ranged:equip-ammo-on-pickup";
// The same switch as Settings > Gameplay > "Ammo-picking behaviour" (setting id 305).
const AMMO_PICKUP_SETTING_ID = 305;
const AMMO_PICKUP_VARBIT = 5697;
// Settings > Gameplay > "Rune-picking behaviour" (setting id 306); the rune pouch applies it.
const RUNE_PICKUP_SETTING_ID = 306;
const MAX_STACK = 2147483647;
const SETTINGS_VALUES_ATTRIBUTE = "settings:values";
const CLAIM_COOLDOWN_MS = 30 * 60 * 1000;
const TRAINING_ARROW_COUNT = 25;
const RUNE_COUNT = 30;

let core;
let pluginApi;
let NPC;
let ITEM;
/** npc id -> the skill a level condition without a skill name refers to. */
let TUTOR_SKILLS = new Map();
/** npc id -> that tutor's own condition answers. */
let CONDITIONS = new Map();
/** Players whose current magic claim also handed out air runes. */
const gaveAir = new WeakSet();

/** The ids the Ranged, Magic and Prayer tutors had before revision 242 retired them. */
const RETIRED_TUTOR = Object.freeze({ RANGED: 3217, MAGIC: 3218, PRAYER: 3223 });

/**
 * True when a retired tutor id now belongs to another NPC (Farmer Bea, the killer wasps), whose cache name is no
 * tutor's. The id-keyed hooks below must leave those NPCs alone.
 */
function retiredIdReused(npcId) {
  if (!Object.values(RETIRED_TUTOR).includes(npcId)) return false;
  const name = core.CacheDefinitions?.getNpc?.(npcId)?.name;
  return Boolean(name) && !/tutor/i.test(name);
}

function init(api) {
  pluginApi = api;
  core = api.core;
  const { NpcIdentifiers: N, ItemIdentifiers: I, Skill } = core;
  // Rev 242 retired the tutor ids for named successors in the same places (data/retired-npcs.json).
  // Ranged, Magic, Cooking and Prayer have none; their retired ids are no longer spawned.
  // Rev 243 reuses three of those ids for Farmer Bea (3217, 3218) and a swarm of killer wasps
  // (3223), so NpcIdentifiers no longer names them, and the dialogue index lists Bea's transcripts at
  // 3218 (the Wiki marks the tutors' old ids hist<id>); their Claim hooks still key on the old ids.
  NPC = {
    RANGED: RETIRED_TUTOR.RANGED, MAGIC: RETIRED_TUTOR.MAGIC,
    COOKING: N.COOKING_TUTOR, CRAFTING: N.CADMUS, FISHING: N.FINLAY,
    MINING: N.MONLUM, PRAYER: RETIRED_TUTOR.PRAYER, SMITHING_APPRENTICE: N.FEORAS,
    MASTER_SMITHING: N.SANI, WOODSMAN: N.WILFRED,
  };
  ITEM = I;
  TUTOR_SKILLS = new Map([
    [NPC.RANGED, Skill.RANGED], [NPC.MAGIC, Skill.MAGIC],
    [NPC.COOKING, Skill.COOKING], [NPC.CRAFTING, Skill.CRAFTING], [NPC.FISHING, Skill.FISHING],
    [NPC.MINING, Skill.MINING], [NPC.PRAYER, Skill.PRAYER], [NPC.SMITHING_APPRENTICE, Skill.SMITHING],
    [NPC.MASTER_SMITHING, Skill.SMITHING], [NPC.WOODSMAN, Skill.WOODCUTTING],
  ]);
  CONDITIONS = new Map([
    [NPC.RANGED, rangedCondition], [NPC.MAGIC, magicCondition],
    [NPC.FISHING, fishingCondition], [NPC.MINING, miningCondition], [NPC.WOODSMAN, woodsmanCondition],
    [NPC.MASTER_SMITHING, smithingCondition], [NPC.SMITHING_APPRENTICE, smithingCondition],
    [NPC.COOKING, cookingCondition],
  ]);
}

// --- Player state.

function carried(player, itemId) {
  return player.getInventory().getAmount(itemId) > 0;
}

function worn(player, itemId) {
  return player.getEquipment().contains(itemId);
}

function banked(player, itemId) {
  return player.getBanks().some((bank) => bank?.getAmount(itemId) > 0);
}

function owns(player, itemId) {
  return carried(player, itemId) || worn(player, itemId) || banked(player, itemId);
}

/** Any carried (or, with `equipment`, worn) item whose cache name matches. */
function hasNamed(player, pattern, equipment = false) {
  const items = [...player.getInventory().getItems(), ...(equipment ? player.getEquipment().getItems() : [])];
  return items.some((item) => item && item.getId() > 0 && pattern.test(core.ItemDefinition.forId(item.getId()).getName() ?? ""));
}

function hasPickaxe(player) {
  return hasNamed(player, /pickaxe/i, true);
}

function hasAxe(player) {
  return hasNamed(player, /\baxe\b/i, true);
}

function freeSlots(player) {
  return player.getInventory().getFreeSlots();
}

function questNamed(name) {
  return getRegisteredQuests().find((quest) => quest.name === name);
}

function questStarted(player, name) {
  return questNamed(name)?.isStarted(player) ?? false;
}

function questComplete(player, name) {
  return questNamed(name)?.isComplete(player) ?? false;
}

function onClaimCooldown(player) {
  return Date.now() - (Number(player.getAttribute(CLAIM_ATTRIBUTE)) || 0) < CLAIM_COOLDOWN_MS;
}

/** Adds the item and returns how many were actually received (a full inventory can take none). */
function give(player, itemId, amount = 1) {
  const inventory = player.getInventory();
  const before = inventory.getAmount(itemId);
  inventory.adds(itemId, amount);
  return inventory.getAmount(itemId) - before;
}

function claimed(player) {
  player.setAttribute(CLAIM_ATTRIBUTE, Date.now());
}

/** Free slots the ranged claim needs: one each for whichever of bow/arrows is missing. */
function rangedSlotsNeeded(player) {
  return Number(!owns(player, ITEM.TRAINING_SHORTBOW)) + Number(!owns(player, ITEM.TRAINING_ARROWS));
}

// --- Generic conditions.

function skillNamed(word) {
  const name = String(word ?? "").toLowerCase();
  if (name.length < 4) return undefined;
  return core.Skill.values().find((skill) => skill.getName().toLowerCase().startsWith(name));
}

/**
 * "level 1-28 Fishing", "21-37 Smithing", "At level 26-36:", "level 1-? Cooking",
 * "has 99 prayer", "below 99 Crafting", "has level 25 fishing". A range without a
 * skill name means the tutor's own skill. Null when the text names no level.
 */
function levelCheck(player, npcId, text) {
  const level = (skill) => player.getSkillManager().getMaxLevel(skill);
  const range = /(\d+)\s*-\s*(\d+|\?)(?:\s+([a-z]+))?/i.exec(text);
  if (range) {
    const skill = skillNamed(range[3]) ?? TUTOR_SKILLS.get(npcId);
    if (!skill) return null;
    const max = range[2] === "?" ? 99 : Number(range[2]);
    return level(skill) >= Number(range[1]) && level(skill) <= max;
  }
  const single = /(below\s+)?(\d+)\s+([a-z]+)/i.exec(text);
  const skill = single && skillNamed(single[3]);
  if (!skill) return null;
  return single[1] ? level(skill) < Number(single[2]) : level(skill) >= Number(single[2]);
}

/** Members' world (this server runs members content) and level parts, ANDed. */
function genericCondition(player, npcId, text) {
  if (/adventure paths/i.test(text)) {
    const query = { player, active: false };
    pluginApi.emitCustomEvent('adventure-paths:state', query);
    return /does not have/i.test(text) ? !query.active : query.active;
  }
  const world = /non-members|free-to-play|f2p/i.test(text) ? false : /member/i.test(text) ? true : null;
  const level = levelCheck(player, npcId, text);
  if (world === null && level === null) return null;
  return (world ?? true) && (level ?? true);
}

// --- Per-tutor conditions (null falls through to the generic answer).

function rangedCondition(player, text) {
  const bow = owns(player, ITEM.TRAINING_SHORTBOW);
  const arrows = owns(player, ITEM.TRAINING_ARROWS);
  if (/past 30 minutes/i.test(text)) return onClaimCooldown(player);
  if (/does not have a training bow or arrows/i.test(text)) return !bow && !arrows;
  if (/does not have a training bow .*but has arrows/i.test(text)) return !bow && arrows;
  if (/does not have training arrows .*but has a training bow/i.test(text)) return !arrows && bow;
  if (/inventory is full/i.test(text)) return freeSlots(player) < rangedSlotsNeeded(player);
  if (/has room in their inventory/i.test(text)) return freeSlots(player) >= rangedSlotsNeeded(player);
  return null;
}

function magicCondition(player, text) {
  const airBank = banked(player, ITEM.AIR_RUNE);
  const airCarried = carried(player, ITEM.AIR_RUNE) || worn(player, ITEM.AIR_RUNE);
  if (/at least one air rune in the bank/i.test(text)) return airBank;
  if (/no air runes in the bank but at least 1/i.test(text)) return !airBank && airCarried;
  if (/no space in the inventory to receive air runes/i.test(text)) return freeSlots(player) === 0;
  if (/no air runes in the bank or inventory and has inventory space/i.test(text)) {
    return !airBank && !airCarried && freeSlots(player) > 0;
  }
  if (/before completing rune mysteries/i.test(text)) return !questComplete(player, "Rune Mysteries");
  if (/after completing rune mysteries/i.test(text)) return questComplete(player, "Rune Mysteries");
  return null;
}

function fishingCondition(player, text) {
  const net = carried(player, ITEM.SMALL_FISHING_NET);
  // Transcript:Finlay, "Do you have any fishing tools I could have?".
  if (/doesn't have a small fishing net/i.test(text)) return !net;
  if (/has a small fishing net/i.test(text)) return net;
  if (/inventory space and no small fishing net/i.test(text)) return freeSlots(player) > 0 && !net;
  if (/holding a small fishing net/i.test(text)) return net;
  if (/hasn't started fishing contest/i.test(text)) return !questStarted(player, "Fishing Contest");
  if (/hasn't started sea slug/i.test(text)) return !questStarted(player, "Sea Slug");
  if (/hasn't started tai bwo wannai trio/i.test(text)) return !questStarted(player, "Tai Bwo Wannai Trio");
  const told = !questStarted(player, "Sea Slug") || !questStarted(player, "Tai Bwo Wannai Trio");
  if (/was told about a quest/i.test(text)) return told;
  if (/had no quests available/i.test(text)) return !told;
  return null;
}

function miningCondition(player, text) {
  const pick = hasPickaxe(player);
  // Transcript:Monlum, "Do you have a pickaxe I could have?" ("given you already have one on you": carried or worn).
  if (/doesn't have one/i.test(text)) return !pick;
  if (/already has one/i.test(text)) return pick;
  if (/does not have a pickaxe .*no inventory space/i.test(text)) return !pick && freeSlots(player) === 0;
  if (/does not have a pickaxe/i.test(text)) return !pick && freeSlots(player) > 0;
  if (/has a pickaxe/i.test(text)) return pick;
  return null;
}

/**
 * Wilfred's "Do you have any tools I could have?" (Transcript:Wilfred, standard dialogue): an axe carried or
 * worn, a tinderbox carried. The three sibling conditions are told apart, so a player with both gets the
 * "both" line, not the axe one listed first.
 */
function woodsmanCondition(player, text) {
  const axe = hasAxe(player);
  const tinderbox = carried(player, ITEM.TINDERBOX);
  if (/already has an axe and tinderbox/i.test(text)) return axe && tinderbox;
  if (/already has an axe/i.test(text)) return axe && !tinderbox;
  if (/already has a tinderbox/i.test(text)) return tinderbox && !axe;
  return null;
}

function smithingCondition(player, text) {
  // Transcript:Feoras, "Could I have a hammer?": only room is asked about.
  if (/does not have room in their inventory/i.test(text)) return freeSlots(player) === 0;
  if (/has room in their inventory/i.test(text)) return freeSlots(player) > 0;
  // Sani's page (the Master smithing tutor's historical section): the full-inventory branch comes first.
  if (/full inventory and no hammer/i.test(text)) return freeSlots(player) === 0 && !carried(player, ITEM.HAMMER);
  if (/without a hammer/i.test(text)) return !carried(player, ITEM.HAMMER);
  if (/with a hammer/i.test(text)) return carried(player, ITEM.HAMMER);
  if (/not started the knight's sword/i.test(text)) return !questStarted(player, "The Knight's Sword");
  if (/barbarian smithing/i.test(text)) return false;
  if (/no ore in their inventory/i.test(text)) return !hasNamed(player, /\bore$/i);
  if (/has ore in their inventory/i.test(text)) return hasNamed(player, /\bore$/i);
  return null;
}

function cookingCondition(player, text) {
  if (/hasn't completed cook's assistant/i.test(text)) return !questComplete(player, "Cook's Assistant");
  return null;
}

function answerCondition({ player, npcId, text }) {
  if (!TUTOR_SKILLS.has(npcId) || retiredIdReused(npcId)) return null;
  const value = String(text ?? "");
  const answer = CONDITIONS.get(npcId)?.(player, value) ?? null;
  return answer ?? genericCondition(player, npcId, value);
}

/** The Cooking tutor's default transcript is the free-to-play one. */
function selectVariant({ npcId }) {
  return npcId === NPC.COOKING ? "dialogue-on-members-worlds" : null;
}

// --- Hand-outs.

/** Receive actions ("30 air runes", "a bronze pickaxe") and give-messages. */
function handleAction(event) {
  const { player, npcId, step } = event;
  if (!TUTOR_SKILLS.has(npcId) || retiredIdReused(npcId) || !step) return;
  const text = String(event.text ?? step.text ?? "");
  // Message steps are emitted twice; act on the kind:"message" one so the text still shows.
  if (step.type === "message" && event.kind !== "message") return;
  if (step.type === "action" && step.action !== "receive") return;

  if (npcId === NPC.RANGED) {
    if (/training shortbow and 25 arrows/i.test(text)) {
      const bow = give(player, ITEM.TRAINING_SHORTBOW);
      const arrows = give(player, ITEM.TRAINING_ARROWS, TRAINING_ARROW_COUNT);
      if (bow > 0 && arrows >= TRAINING_ARROW_COUNT) claimed(player);
    } else if (/gives you a training shortbow/i.test(text)) {
      if (give(player, ITEM.TRAINING_SHORTBOW) > 0) claimed(player);
    } else if (/gives you 25 training arrows/i.test(text)) {
      if (give(player, ITEM.TRAINING_ARROWS, TRAINING_ARROW_COUNT) >= TRAINING_ARROW_COUNT) claimed(player);
    } else if (/give back you training (bow|arrows)/i.test(text)) {
      const itemId = /bow/i.test(text) ? ITEM.TRAINING_SHORTBOW : ITEM.TRAINING_ARROWS;
      player.getInventory().deleteNumber(itemId, player.getInventory().getAmount(itemId));
    }
  } else if (npcId === NPC.MAGIC) {
    if (step.action === "receive") handleRuneReceive(player, text);
    else if (/gives you 30 mind runes/i.test(text) && gaveAir.has(player)) {
      // The transcript has no "both" claim; say both hand-outs.
      event.handled = true;
      player.sendMessage(text);
      player.sendMessage(`Mikasi gives you ${RUNE_COUNT} air runes.`);
    }
  } else if (npcId === NPC.MINING && /bronze pickaxe/i.test(text)) handOut(event, player, ITEM.BRONZE_PICKAXE);
  else if (npcId === NPC.FISHING && /gives you a small net/i.test(text)) handOut(event, player, ITEM.SMALL_FISHING_NET);
  else if (npcId === NPC.SMITHING_APPRENTICE && /gives you a hammer/i.test(text)) handOut(event, player, ITEM.HAMMER);
  else if (npcId === NPC.WOODSMAN) woodsmanHandout(event, player);
  else if (npcId === NPC.MASTER_SMITHING && /gives you a hammer/i.test(text)) give(player, ITEM.HAMMER);
}

/** Ours: the core's own full-inventory line. */
const NO_ROOM = "You don't have enough inventory space.";

/**
 * A give-message's item. Finlay's and Monlum's pages have no line for a full inventory (Feoras's asks about room
 * first), so with no room nothing is given and the core's full-inventory line replaces the give-message.
 */
function handOut(event, player, itemId) {
  if (give(player, itemId) > 0) return;
  event.handled = true;
  player.sendMessage(NO_ROOM);
}

/**
 * Wilfred's hand-outs, by the step the transcript gives them on (Transcript:Wilfred, standard dialogue). The
 * branch for a player who already carries a tinderbox offers an axe ("I can see you have a tinderbox already, but I
 * can give you an axe"), though its hand-out line reads "Wilfred gives you a tinderbox.". No recording shows the
 * branch and the page history names no correction, so the condition and the offer decide: he gives the axe, with the
 * page's own axe line (step aaS3Nh). The live page has no line for a full inventory: what fits is given.
 */
const WILFRED_HANDOUTS = Object.freeze({
  aaS3Nh: ["BRONZE_AXE"], "zbh4-q": ["TINDERBOX"], PtzXfw: ["BRONZE_AXE", "TINDERBOX"],
  SrIVX3: ["TINDERBOX"], JZxdL7: ["BRONZE_AXE"],
});
/**
 * His cape menu's "Could I buy another one?" and "Could I have another hood for mine?" are missing on the live
 * page (no lines), so the skillcape sellers make the sale and the hood with no words of his, as for Captain
 * Harlan (Sellers.SkillCapes: 99 Woodcutting and 99,000 coins for the cape, a cape held for the hood).
 */
const WILFRED_AXE_FOR_TINDERBOX = "JZxdL7";
const WILFRED_AXE_LINE = "Wilfred gives you a bronze axe.";
const WILFRED_CAPE = Object.freeze({ qZVeLc: "skillcapes:buy", fxLwpV: "skillcapes:hood" });

function woodsmanHandout(event, player) {
  const cape = WILFRED_CAPE[event.stepId];
  if (cape) {
    pluginApi.emitCustomEvent(cape, { player, skill: "WOODCUTTING" });
    event.handled = true;
    return;
  }
  for (const name of WILFRED_HANDOUTS[event.stepId] ?? []) give(player, ITEM[name]);
  if (event.stepId === WILFRED_AXE_FOR_TINDERBOX) {
    event.handled = true;
    player.sendMessage(WILFRED_AXE_LINE);
  }
}

/**
 * A claim with no runes at all and two free slots plays the "only one space" variant
 * (the transcript lists no both-runes claim); the second slot then takes the air runes.
 */
function handleRuneReceive(player, text) {
  if (/air runes/i.test(text)) {
    if (give(player, ITEM.AIR_RUNE, RUNE_COUNT) < RUNE_COUNT) return;
  } else if (/mind runes/i.test(text)) {
    if (give(player, ITEM.MIND_RUNE, RUNE_COUNT) < RUNE_COUNT) return;
    if (!owns(player, ITEM.AIR_RUNE) && freeSlots(player) > 0
      && give(player, ITEM.AIR_RUNE, RUNE_COUNT) >= RUNE_COUNT) {
      gaveAir.add(player);
    }
  } else {
    return;
  }
  claimed(player);
}

/** Drop the "no room for air runes" line when the air runes were handed out after all. */
function handleLine(event) {
  if (event.npcId !== NPC.MAGIC || retiredIdReused(event.npcId) || !gaveAir.has(event.player)) return;
  if (/give you some air runes, come back/i.test(event.text)) event.skip = true;
}

// --- Claim.

function playVariant(player, npc, npcId, variant) {
  pluginApi.emitCustomEvent("npc-dialogue:start", { player, npc, npcId, variant, handled: false });
}

function npcSays(player, npcId, text) {
  const chain = new core.DialogueChainBuilder();
  chain.add(new core.NpcDialogue(0, npcId, text));
  chain.add(new core.ActionDialogue(1, { execute: () => player.getPacketSender().sendInterfaceRemoval() }));
  player.getDialogueManager().startDialogues(chain);
}

function claimArrows({ player, npc, npcId }) {
  if (!onClaimCooldown(player) && owns(player, ITEM.TRAINING_SHORTBOW) && owns(player, ITEM.TRAINING_ARROWS)) {
    // ponytail: the transcript has no line for owning both; this one is unverified against live.
    npcSays(player, npcId, "You already have a training bow and training arrows. Save some for the other adventurers.");
    return true;
  }
  playVariant(player, npc, npcId, "claiming-arrows");
  return true;
}

/** Which claim transcript plays, by where the player's mind and air runes are. */
function runeClaimVariant(player) {
  if (onClaimCooldown(player)) return "claim-dialogue-during-the-30-minute-cooldown";
  if (banked(player, ITEM.MIND_RUNE)) return "claim-dialogue-with-at-least-one-mind-rune-in-the-bank";
  if (carried(player, ITEM.MIND_RUNE) || worn(player, ITEM.MIND_RUNE)) {
    return "claim-dialogue-with-no-mind-runes-in-the-bank-and-at-least-one-in-the-inventory";
  }
  if (freeSlots(player) === 0) return "claim-dialogue-with-no-mind-runes-in-the-bank-or-inventory-but-no-inventory-space";
  if (banked(player, ITEM.AIR_RUNE)) {
    return "claim-dialogue-with-no-mind-runes-in-the-bank-or-inventory-with-an-open-inventory-space-if-there-is-at-least-one-air-rune-in-the-bank";
  }
  if (carried(player, ITEM.AIR_RUNE) || worn(player, ITEM.AIR_RUNE)) {
    return "claim-dialogue-with-no-mind-runes-in-the-bank-or-inventory-with-an-open-inventory-space-if-there-are-no-air-runes-in-the-bank-but-at-least-1-in-the-player-s-inventory";
  }
  return "claim-dialogue-with-no-mind-runes-in-the-bank-or-inventory-with-an-open-inventory-space-with-only-one-inventory-space-open-for-mind-runes";
}

function claimRunes({ player, npc, npcId }) {
  gaveAir.delete(player);
  playVariant(player, npc, npcId, runeClaimVariant(player));
  return true;
}

// --- Ammo pickup toggle.

/** "Can you toggle my ammo to equip when I pick it up please?" on the Ranged combat tutor. */
function handleAmmoToggleChoice({ player, npcId, option }) {
  if (npcId !== NPC.RANGED || retiredIdReused(npcId)) return;
  if (option !== "Automatically equip it." && option !== "Place it in my inventory.") return;
  const enabled = option === "Automatically equip it.";
  pluginApi?.emitCustomEvent("settings:set", {
    player, settingId: AMMO_PICKUP_SETTING_ID, value: enabled ? 1 : 0,
  });
}

/** "Let's discuss how my runes act when I pick them up." on the Magic combat tutor. */
function handleRuneToggleChoice({ player, npcId, option }) {
  if (npcId !== NPC.MAGIC || retiredIdReused(npcId)) return;
  if (option !== "Automatically send to rune pouch." && option !== "Place them in my inventory.") return;
  pluginApi?.emitCustomEvent("settings:set", {
    player, settingId: RUNE_PICKUP_SETTING_ID, value: option === "Automatically send to rune pouch." ? 1 : 0,
  });
}

/** A pre-Settings tutor choice becomes the saved Setting once, unless one is already saved. */
function migrateLegacyAmmoToggle({ player }) {
  if (player?.getAttribute?.(AUTO_EQUIP_ATTRIBUTE) !== true) return;
  const saved = player.getAttribute(SETTINGS_VALUES_ATTRIBUTE);
  if (saved && Object.prototype.hasOwnProperty.call(saved, `varbit:${AMMO_PICKUP_VARBIT}`)) return;
  pluginApi?.emitCustomEvent("settings:set", {
    player, settingId: AMMO_PICKUP_SETTING_ID, value: 1,
  });
}

/**
 * With the toggle on, ground ammo matching a worn stack goes onto it, not into the bag: the
 * ammo slot (arrows, bolts, javelins) or a stackable weapon (darts, knives, thrownaxes).
 * Live captures don't show the weapon slot either way; the setting covers "all ranged ammo"
 * (issue 7365).
 */
function autoEquipPickedUpAmmo(event) {
  const player = event.player;
  if (player?.getPacketSender?.().getVarbit?.(AMMO_PICKUP_VARBIT) !== 1) return;
  const equipment = player.getEquipment();
  const slot = [core.Equipment.AMMUNITION_SLOT, core.Equipment.WEAPON_SLOT].find((candidate) => {
    const item = equipment.get(candidate);
    return item && item.getId() === event.groundItemId
      && (candidate === core.Equipment.AMMUNITION_SLOT || core.ItemDefinition.forId(item.getId())?.isStackable?.() === true);
  });
  if (slot === undefined) return;
  const worn = equipment.get(slot);
  // The worn stack's meta (preset ammo) must match, so a pickup never changes what it is.
  takeInto(pluginApi, event, {
    meta: worn.getMeta?.() ?? null,
    room: () => (equipment.get(slot) === worn ? MAX_STACK - worn.getAmount() : 0),
    store: (amount) => {
      worn.incrementAmountBy(amount);
      equipment.refreshItems();
      return amount;
    },
  });
}

// --- Using items on the tutors.

function handleItemOnNpc(event) {
  const npcId = event.npcId ?? event.target.getId?.();
  if (retiredIdReused(npcId)) return;
  const giveBack = {
    [NPC.RANGED]: {
      [ITEM.TRAINING_SHORTBOW]: "using-items-on-ranged-combat-tutor-training-bow",
      [ITEM.TRAINING_ARROWS]: "using-items-on-ranged-combat-tutor-training-arrows",
      other: "using-items-on-ranged-combat-tutor-any-other-item",
    },
  }[npcId];
  if (!giveBack) return;
  playVariant(event.player, event.target, npcId, giveBack[event.itemId] ?? giveBack.other);
  event.handled = true;
}

module.exports = {
  name: "Tutors",
  description: "Lumbridge combat and skill tutors: hands out training weapons, runes, tools and other starter gear, with a shared 30-minute claim for ranged and magic.",
  register(api) {
    init(api);
    api.persistAttribute(CLAIM_ATTRIBUTE);
    api.persistAttribute(AUTO_EQUIP_ATTRIBUTE);
    api.onPlayerLogin(migrateLegacyAmmoToggle);
    api.onNpcDialogueVariant(selectVariant);
    api.onNpcDialogueCondition(answerCondition);
    api.onCustomEvent("npc-dialogue:action", handleAction);
    api.onCustomEvent("npc-dialogue:line", handleLine);
    api.onCustomEvent("npc-dialogue:choice", handleAmmoToggleChoice);
    api.onCustomEvent("npc-dialogue:choice", handleRuneToggleChoice);
    api.onGroundItemPickup(autoEquipPickedUpAmmo);
    api.onNpcInteraction("Ranged combat tutor", { Claim: claimArrows });
    api.onNpcInteraction("Magic combat tutor", { Claim: claimRunes });
    api.onItemOnNpc(handleItemOnNpc);
  },
};
