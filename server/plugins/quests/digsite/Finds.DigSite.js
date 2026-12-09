/**
 * Everything the Digsite is searched, panned, sifted or dug for: the students' lost items, the
 * panning point and trays, the Exam Centre cupboards, the sacks, the specimen trays and the soil
 * the ancient talisman is dug from.
 *
 * Only the level 3 digs are dug: the training, level 1 and level 2 digs are not built.
 */
const S = require("./State.DigSite");
const Exams = require("./Exams.DigSite");

const { STAGE, PAGE } = S;

const BUSH_ID = 2358; // digsitebushsample
const SAMPLE_SACKS_ID = 2356; // digsamplesacks
const PLAIN_SACKS_ID = 2354; // digsitesacks
const KEY_SACKS_ID = 2355; // digsitesackkey
const SOIL_IDS = new Set([2376, 2377, 2378]);
const SPECIMEN_TRAY_ID = 2375;
/** The two Exam Centre cupboards: shut and open loc, and what searching finds. */
const CUPBOARDS = [
  { shut: 17302, open: 17303, item: "SPECIMEN_JAR", text: "You find a specimen jar." }, // south
  { shut: 17300, open: 17301, item: "ROCK_PICK", text: "You find a rock pick." }, // north
];
const WORKMAN_NPC_ID = 3628;
const WORKMAN_PAGE = "Digsite workman";

/** The level 3 digs, from the soil beside their signs: [minX, minY, maxX, maxY]. */
const LEVEL_3_DIGS = [[3350, 3404, 3357, 3412], [3368, 3437, 3377, 3443]];

const PANNING_TRAY_ANIMATION = 4593; // RSProx 232/03231, tick 2625
const SEARCH_ANIMATION = 832; // RSProx 232/03228, tick 1081
const SIFT_ANIMATION = 827; // RSProx 232/03231, tick 917
const SIFT_SOUND = 2608; // RSProx 232/03231, tick 917
const OPEN_CUPBOARD_ANIMATION = 536; // RSProx 227/90, tick 7274
const SHUT_CUPBOARD_ANIMATION = 535; // tick 7276
const OPEN_CUPBOARD_SOUND = 58;
const SHUT_CUPBOARD_SOUND = 57;
/** No capture shows a Dig Site trowel dig: the farming trowel animation is ours. */
const DIG_ANIMATION = 2272;

const EMPTY_TRAY_CHAT_EXPRESSION = 554; // chatquiz1, rsprox 232/03231 tick 3074
const FULL_TRAY_CHAT_EXPRESSION = 576; // chatcon2, rsprox 232/03231 tick 3463

const DIG_XP = 8;
const SIFT_XP = 0.5;

const busy = new WeakSet();
const items = () => S.shared.core.ItemIdentifiers;

/** Plays `action` after `ticks` if the player has not moved or started again meanwhile. */
function stayAndWork(player, ticks, action) {
  const start = player.getLocation().clone();
  busy.add(player);
  S.later(player, ticks, () => {
    busy.delete(player);
    if (player.getLocation().equals(start)) action();
  });
}

function searchTeddyBush({ player, objectId }) {
  if (objectId !== BUSH_ID) return false;
  const I = items();
  player.performAnimation(new S.shared.core.Animation(SEARCH_ANIMATION));
  player.sendMessage("You search the bush...");
  if (Exams.helped(player, "purple") || S.stageOf(player) >= STAGE.EXAM_2 || S.owned(player, I.TEDDY)) {
    player.sendMessage("You find nothing of interest.");
  } else if (player.getInventory().getFreeSlots() === 0) {
    player.getInventory().full();
  } else {
    player.getInventory().adds(I.TEDDY, 1);
    S.dialogue(player, S.itemBox(I.TEDDY, "You find a teddy bear."));
  }
  return true;
}

function pan({ player }) {
  if (busy.has(player)) return true;
  const I = items();
  const inventory = player.getInventory();
  if (!Exams.canPan(player)) {
    const { startTranscript } = require("../QuestRuntime");
    startTranscript(S.shared.api, player, Exams.PANNING_GUIDE_NPC_ID, PAGE, Exams.PANNING_GUIDE_VARIANT);
    return true;
  }
  const slot = inventory.getSlotForItemId(I.PANNING_TRAY);
  if (slot < 0) {
    if (S.held(player, I.PANNING_TRAY_3)) {
      S.dialogue(player, S.playerSays("I already have a full panning tray; perhaps I should<br>search it first.",
        FULL_TRAY_CHAT_EXPRESSION));
    } else {
      player.sendMessage("You need a panning tray to pan here!");
    }
    return true;
  }
  const { Animation, Item, Skill } = S.shared.core;
  const tray = inventory.forSlot(slot);
  player.performAnimation(new Animation(PANNING_TRAY_ANIMATION));
  stayAndWork(player, 4, () => {
    if (inventory.forSlot(slot) !== tray) return;
    inventory.setItem(slot, new Item(I.PANNING_TRAY_3, 1));
    inventory.refreshItems();
    player.getSkillManager().addExperiences(Skill.FISHING, 2);
    player.getSkillManager().addExperiences(Skill.MINING, 2);
    S.dialogue(player, S.itemBox(I.PANNING_TRAY_3, "You lift the full tray from the water."));
  });
  return true;
}

/** OSRS Wiki, Panning tray (mud): drop table out of 40 rolls, by the roll's upper bound. */
function panRewards() {
  const I = items();
  return [
    [4, I.COINS, "You find some coins within the mud."],
    [8, I.NUGGETS, "You find some gold nuggets within the mud.", I.PANNING_TRAY_2],
    [11, I.OYSTER, "You find an oyster within the mud!"],
    [14, I.UNCUT_OPAL, "You find a gem within the mud!"],
    [17, I.UNCUT_JADE, "You find a gem within the mud!"],
    [20, I.SPECIAL_CUP, "You find a special cup in the mud."],
  ];
}

/** The cup is the orange-shirted student's: none once it is back with them, or while one is carried. */
function cupWanted(player) {
  return S.stageOf(player) < STAGE.COMPLETE && !Exams.helped(player, "orange") && !S.held(player, items().SPECIAL_CUP);
}

function searchTray({ player, itemId, slot }) {
  const I = items();
  if (itemId === I.PANNING_TRAY) {
    S.dialogue(player, S.playerSays("Err, why am I searching an empty tray?", EMPTY_TRAY_CHAT_EXPRESSION));
    return true;
  }
  if (itemId !== I.PANNING_TRAY_3) return false;
  const { Item } = S.shared.core;
  const inventory = player.getInventory();
  if (inventory.getFreeSlots() === 0) {
    inventory.full();
    return true;
  }
  const roll = Math.floor(Math.random() * 40);
  const found = panRewards().find(([end]) => roll < end);
  const reward = found && (found[1] !== I.SPECIAL_CUP || cupWanted(player)) ? found : null;
  const amount = reward?.[1] === I.COINS ? 1 + Math.floor(Math.random() * 10) : 1;
  // A coin stack at the cap takes no more; keep the mud rather than empty it for nothing.
  if (reward && inventory.getAddableAmount(new Item(reward[1], amount)) < amount) {
    inventory.full();
    return true;
  }
  player.sendMessage("You search the contents of the tray...");
  inventory.setItem(slot, new Item(I.PANNING_TRAY, 1));
  if (reward) {
    const [, id, text, boxId = id] = reward;
    inventory.adds(id, amount);
    // "digsite:panned" { player, itemId }: what a searched tray gave (the league's "Pan for an Uncut Jade").
    S.shared.api.emitCustomEvent("digsite:panned", { player, itemId: id });
    S.dialogue(player, S.itemBox(boxId, text));
  } else {
    inventory.refreshItems();
    S.dialogue(player, S.itemBox(I.PANNING_TRAY_3, "The tray contains only plain mud."));
  }
  return true;
}

/** The workman's pocket holds the green-topped student's skull only until it is back with them. */
function filterWorkmanLoot(event) {
  if (event.target !== "workman" || !Exams.helped(event.player, "green")) return;
  event.loot = event.loot.filter((entry) => entry.id !== items().ANIMAL_SKULL);
}

/** The student's pickpocket sets itdigsiteteddy as it hands over the teddy (rsprox 3228 tick 2865). */
function markStudentTeddy(event) {
  if (event.target === "student") S.setFlag(event.player, S.STUDENT_TEDDY_ATTRIBUTE);
}

function replaceLoc(object, newId) {
  const { GameObject, Location, ObjectManager } = S.shared.core;
  const at = object.getLocation();
  ObjectManager.deregister(object, true);
  ObjectManager.register(new GameObject(newId, new Location(at.getX(), at.getY(), at.getZ()),
    object.getType(), object.getFace(), object.getPrivateArea() ?? null), true);
}

function swingCupboard(player, object, newId, animation, sound) {
  player.performAnimation(new S.shared.core.Animation(animation));
  player.getPacketSender().sendSound(sound, 1, 0);
  S.later(player, 1, () => {
    if (S.shared.core.MapObjects.get(object.getId(), object.getLocation())) replaceLoc(object, newId);
  });
}

function openCupboard({ player, object, objectId }) {
  const cupboard = CUPBOARDS.find((entry) => entry.shut === objectId);
  if (!cupboard) return false;
  player.sendMessage("You open the cupboard.");
  swingCupboard(player, object, cupboard.open, OPEN_CUPBOARD_ANIMATION, OPEN_CUPBOARD_SOUND);
  return true;
}

function shutCupboard({ player, object, objectId }) {
  const cupboard = CUPBOARDS.find((entry) => entry.open === objectId);
  if (!cupboard) return false;
  swingCupboard(player, object, cupboard.shut, SHUT_CUPBOARD_ANIMATION, SHUT_CUPBOARD_SOUND);
  return true;
}

function searchCupboard({ player, objectId }) {
  const cupboard = CUPBOARDS.find((entry) => entry.open === objectId);
  if (!cupboard) return false;
  const itemId = items()[cupboard.item];
  if (S.held(player, itemId)) {
    // No capture of a second search: the wording is ours.
    player.sendMessage("You search the cupboard but find nothing.");
  } else if (player.getInventory().getFreeSlots() === 0) {
    player.getInventory().full();
  } else {
    player.getInventory().adds(itemId, 1);
    S.dialogue(player, S.itemBox(itemId, cupboard.text));
  }
  return true;
}

function searchSacks({ player, objectId }) {
  if (objectId === KEY_SACKS_ID) {
    player.sendMessage("There is nothing under the sack.");
    return true;
  }
  if (objectId !== SAMPLE_SACKS_ID && objectId !== PLAIN_SACKS_ID) return false;
  const jar = items().SPECIMEN_JAR;
  player.sendMessage("You search the sacks...");
  if (objectId !== SAMPLE_SACKS_ID || S.held(player, jar)) {
    player.sendMessage("You find nothing of interest.");
  } else if (player.getInventory().getFreeSlots() === 0) {
    player.getInventory().full();
  } else {
    player.getInventory().adds(jar, 1);
    S.dialogue(player, S.playerSays("Hey there's something under here."), S.itemBox(jar, "You find a specimen jar!"));
  }
  return true;
}

/** Wiki (Specimen tray): eleven equal rolls, bones twice and nothing twice. */
function siftRewards() {
  const I = items();
  const bones = [I.BONES, "You find some bones."];
  return [
    [I.COINS, "You find a coin."], [I.IRON_DAGGER, "You find a dagger."], [I.CHARCOAL, "You find some charcoal."],
    [I.BROKEN_ARROW, "You find a broken arrow."], [I.BROKEN_GLASS_2, "You find some broken glass."],
    [I.CERAMIC_REMAINS, "You find some pottery."], [I.CRACKED_SAMPLE, "You find a cracked rock."],
    bones, bones, null, null,
  ];
}

function workmanSays(player, variant) {
  const { startTranscript } = require("../QuestRuntime");
  startTranscript(S.shared.api, player, WORKMAN_NPC_ID, WORKMAN_PAGE, variant);
}

function siftSpecimenTray({ player, objectId }) {
  if (objectId !== SPECIMEN_TRAY_ID) return false;
  if (busy.has(player)) return true;
  if (!S.held(player, items().SPECIMEN_JAR)) {
    workmanSays(player, "standard-dialogue-trying-to-search-the-specimen-tray-without-a-specimen-jar");
    return true;
  }
  if (player.getInventory().getFreeSlots() === 0) {
    player.sendMessage("You don't have enough space in your inventory to do that.");
    return true;
  }
  const { Animation, Skill } = S.shared.core;
  player.sendMessage("You sift through the earth in the tray.");
  player.performAnimation(new Animation(SIFT_ANIMATION));
  player.getPacketSender().sendSound(SIFT_SOUND, 1, 0);
  stayAndWork(player, 4, () => {
    const rewards = siftRewards();
    const reward = rewards[Math.floor(Math.random() * rewards.length)];
    player.getSkillManager().addExperiences(Skill.MINING, SIFT_XP);
    if (!reward) return void player.sendMessage("You find nothing.");
    player.sendMessage(reward[1]);
    S.give(player, reward[0]);
  });
  return true;
}

function inLevel3Dig(location) {
  return LEVEL_3_DIGS.some(([minX, minY, maxX, maxY]) =>
    location.x >= minX && location.x <= maxX && location.y >= minY && location.y <= maxY);
}

/** Soil, level 3 digs (OSRS Wiki revision 15201241): twenty equal slots, coins twice. */
function soilRewards() {
  const I = items();
  return [
    [I.ANCIENT_TALISMAN, 1], null, [I.BELT_BUCKLE, 1], [I.BLACK_MED_HELM, 1],
    [I.BONES, 1], [I.BROKEN_ARMOUR, 1], [I.BROKEN_ARROW, 1], [I.BROKEN_STAFF, 1],
    [I.BRONZE_SPEAR, 1], [I.BUTTONS, 1], [I.CERAMIC_REMAINS, 1], [I.CLAY, 1],
    [I.COINS, 10], [I.COINS, 10], [I.DAMAGED_ARMOUR, 1], [I.IRON_KNIFE, 1],
    [I.LEATHER_BOOTS, 1], [I.NEEDLE, 1], [I.OLD_TOOTH, 1], [I.PIE_DISH, 1],
  ];
}

function digSoil(player) {
  const I = items();
  const { Animation, Skill } = S.shared.core;
  player.performAnimation(new Animation(DIG_ANIMATION));
  stayAndWork(player, 4, () => {
    player.getSkillManager().addExperiences(Skill.MINING, DIG_XP);
    const rewards = soilRewards();
    let reward = rewards[Math.floor(Math.random() * rewards.length)];
    if (!reward) return void player.sendMessage("You find nothing of interest.");
    const dueTalisman = S.stageOf(player) === STAGE.TALISMAN &&
      player.getAttribute(S.EXPERT_LETTER_ATTRIBUTE) !== true && !S.owned(player, I.ANCIENT_TALISMAN);
    // The quest-only talisman slot gives ten coins when no talisman is due.
    if (reward[0] === I.ANCIENT_TALISMAN && !dueTalisman) reward = [I.COINS, 10];
    S.give(player, reward[0], reward[1]);
    if (reward[0] === I.ANCIENT_TALISMAN) {
      S.dialogue(player, S.itemBox(I.ANCIENT_TALISMAN, "You find a strange talisman."));
    } else {
      player.sendMessage("You find something of interest.");
    }
  });
}

function trowelOnSoil(player, location) {
  const I = items();
  if (busy.has(player)) return true;
  if (!inLevel3Dig(location)) return false;
  if (S.stageOf(player) < STAGE.TALISMAN) {
    S.dialogue(player, S.npcSays(WORKMAN_NPC_ID, "You can only use a site you have the appropriate exam level for."));
  } else if (!S.held(player, I.SPECIMEN_JAR) || !S.held(player, I.SPECIMEN_BRUSH)) {
    // The Wiki gives the requirement but no line: the wording is ours.
    player.sendMessage("You need a specimen jar and a specimen brush to dig here.");
  } else {
    digSoil(player);
  }
  return true;
}

/** Tools used on the soil and the specimen trays; the wrong ones get a workman's word. */
function handleItemOnObject(event) {
  const { player, itemId, objectId, location } = event;
  const I = items();
  if (objectId === SPECIMEN_TRAY_ID && itemId === I.TROWEL) {
    event.handled = true;
    return workmanSays(player, "standard-dialogue-using-a-trowel-on-the-specimen-tray");
  }
  if (!SOIL_IDS.has(objectId)) return;
  if (itemId === I.TROWEL) {
    event.handled = trowelOnSoil(player, location);
  } else if (itemId === I.SPECIMEN_BRUSH) {
    event.handled = true;
    workmanSays(player, "standard-dialogue-using-a-specimen-brush-on-soil");
  } else if (itemId === I.ROCK_PICK && inLevel3Dig(location)) {
    event.handled = true;
    workmanSays(player, "standard-dialogue-using-a-rock-pick-on-a-level-1-or-3-site");
  }
}

function attach(api) {
  api.onObjectInteraction("Bush", { Search: searchTeddyBush });
  api.onObjectInteraction("Panning point", { Pan: pan });
  api.onItemAction("Panning tray", { Search: searchTray });
  api.onObjectInteraction("Cupboard", { Open: openCupboard, Close: shutCupboard, Search: searchCupboard });
  api.onObjectInteraction("Sacks", { Search: searchSacks });
  api.onObjectInteraction("Specimen tray", { Search: siftSpecimenTray });
  api.onItemOnObject(handleItemOnObject);
  api.onCustomEvent("thieving:loot", filterWorkmanLoot);
  api.onCustomEvent("thieving:looted", markStudentTeddy);
  api.persistAttribute(S.STUDENT_TEDDY_ATTRIBUTE, false);
}

module.exports = { attach };
