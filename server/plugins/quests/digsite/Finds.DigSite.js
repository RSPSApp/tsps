/**
 * Everything the Digsite is searched, panned, sifted or dug for: the students' lost items, the
 * panning point and trays, the Exam Centre cupboards, the sacks, the specimen trays and the soil
 * of the training and level 1-3 digs.
 */
const S = require("./State.DigSite");
const Exams = require("./Exams.DigSite");
const LocRevert = require("../../objects/LocRevert");
const { ignoreInputWhenDue } = require("../../objects/ArriveDelay");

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
/** The Exam Centre bookcases (rsprox 3232 rev 232): the Chemicals shelf at (3366,3334) holds the book on chemicals
 * (711) on every search; the Earth Sciences shelves beside it only carry their label mesbox. */
const BOOKCASE_BOOK = { id: 17319, x: 3366, y: 3334 };
const BOOKCASE_EARTH = { id: 17320, tiles: [[3364, 3332], [3364, 3334], [3364, 3335]] };
const WORKMAN_NPC_ID = 3628;
const WORKMAN_PAGE = "Digsite workman";

/**
 * The digs (OSRS Wiki, Soil), bounded by the soil placed in the cache: [minX, minY, maxX, maxY].
 * `stage` is the exam the dig needs; the player's tile decides which dig it is, not the soil's.
 */
const DIGS = [
  { level: 0, stage: 0, xp: 5, areas: [[3352, 3396, 3357, 3401], [3367, 3397, 3372, 3400]] },
  { level: 1, stage: STAGE.EXAM_2, xp: 6, areas: [[3360, 3402, 3363, 3414], [3367, 3403, 3372, 3414]] },
  { level: 2, stage: STAGE.EXAM_3, xp: 7, areas: [[3350, 3415, 3357, 3418], [3350, 3424, 3363, 3430],
    [3367, 3423, 3372, 3430]] },
  { level: 3, stage: STAGE.TALISMAN, xp: 8, areas: [[3350, 3404, 3357, 3412], [3368, 3437, 3377, 3443]] },
];
const NO_CERTIFICATE = "You can only use a site you have the appropriate exam level for.";

const PANNING_TRAY_ANIMATION = 4593; // RSProx 232/03231, tick 2625
const PANNING_SOUND = 2377; // rsprox.com f363cd11 tick 1111
const SEARCH_ANIMATION = 832; // RSProx 232/03228, tick 1081
const SIFT_ANIMATION = 827; // RSProx 232/03231, tick 917
const SIFT_SOUND = 2608; // RSProx 232/03231, tick 917
const OPEN_CUPBOARD_ANIMATION = 536; // RSProx 227/90, tick 7274
const SHUT_CUPBOARD_ANIMATION = 535; // tick 7276
const OPEN_CUPBOARD_SOUND = 58;
const SHUT_CUPBOARD_SOUND = 57;
/** No capture shows a Dig Site trowel dig: the farming trowel animation is ours. */
const DIG_ANIMATION = 2272;

const HAPPY_CHAT_EXPRESSION = 567; // chathap1, rsprox.com f363cd11 tick 1023
const EMPTY_TRAY_CHAT_EXPRESSION = 554; // chatquiz1, rsprox 232/03231 tick 3074
const FULL_TRAY_CHAT_EXPRESSION = 576; // chatcon2, rsprox 232/03231 tick 3463

const SIFT_XP = 0.5;
const FULL_PACK = "You don't have enough space in your inventory to do that.";

const items = () => S.shared.core.ItemIdentifiers;

function sendBusy(player, value) {
  player.getPacketSender().sendVarbit(S.shared.core.CacheDefinitions.getVarbitId("busy"), value);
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
    // f363cd11 ticks 1023-1027: the teddy with the search, the player's line, then the box.
    player.getInventory().adds(I.TEDDY, 1);
    S.dialogue(player, S.playerSays("Hey, something has been dropped here...", HAPPY_CHAT_EXPRESSION),
      S.itemBox(I.TEDDY, "You find... something."));
  }
  return true;
}

function pan({ player }) {
  if (!S.mayStart(player)) return true;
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
  player.performAnimation(new Animation(PANNING_TRAY_ANIMATION));
  player.getPacketSender().sendSound(PANNING_SOUND, 1, 0);
  S.work(player, 4, () => {
    if (inventory.forSlot(slot)?.getId() !== I.PANNING_TRAY) return;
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
    [20, I.SPECIAL_CUP, "You find a shiny cup covered in mud."],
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

/** From each player's last click on a workman's pocket, the check that nothing has moved them away since. */
const picking = new WeakMap();
function notePickpocket({ player, target }) {
  if (target?.name === "workman") picking.set(player, S.unmoved(player));
}

/**
 * The workman's pocket holds the green-topped student's skull only until it is back with them, and gives it to nobody who
 * has been moved away since the click or has another chat open, which its box would replace. Ours: no recording. The
 * attempt itself resolves in the Thieving plugin either way, as after a walk (rsprox.com 28086fb8 ticks 11526-11530).
 */
function filterWorkmanLoot(event) {
  const { player } = event;
  if (event.target !== "workman") return;
  if (!Exams.helped(player, "green") && picking.get(player)?.() && !S.inChat(player)) return;
  event.loot = event.loot.filter((entry) => entry.id !== items().ANIMAL_SKULL);
}

/** The skull comes in a box (rsprox.com f363cd11 tick 1286); the student's pickpocket sets itdigsiteteddy as it hands over the teddy (3228 tick 2865). */
function handlePickpocketed({ player, target, loot }) {
  const skull = items().ANIMAL_SKULL;
  if (target === "student") S.setFlag(player, S.STUDENT_TEDDY_ATTRIBUTE);
  else if (target === "workman" && loot.some(({ id }) => id === skull)) S.dialogue(player, S.itemBox(skull, "You steal an animal skull."));
}

/** Open and Shut each last 299 ticks, then the map's cupboard is back (rsprox 3231 t4686-4985). */
function replaceLoc(object, newId) {
  const { GameObject, Location, ObjectManager } = S.shared.core;
  const at = object.getLocation();
  const next = new GameObject(newId, new Location(at.getX(), at.getY(), at.getZ()),
    object.getType(), object.getFace(), object.getPrivateArea() ?? null);
  ObjectManager.deregister(object, true);
  ObjectManager.register(next, true);
  LocRevert.swapped(S.shared.core, object, next);
}

/**
 * Open: the message, the swing with it for a player who stood there (rsprox.com 996209c9 ticks 3935-3937) and a tick
 * later for one who walked up (f363cd11 ticks 2522-2525 and 2532-2535), then the open cupboard a tick after the swing.
 */
function openCupboard({ player, object, objectId }) {
  const cupboard = CUPBOARDS.find((entry) => entry.shut === objectId);
  if (!cupboard) return false;
  if (!S.mayStart(player)) return true;
  player.sendMessage("You open the cupboard.");
  S.onArrival(player, () => {
    if (!S.shared.core.MapObjects.get(object.getId(), object.getLocation())) return;
    swingCupboard(player, object, cupboard.open, OPEN_CUPBOARD_ANIMATION, OPEN_CUPBOARD_SOUND);
  });
  return true;
}

function swingCupboard(player, object, newId, animation, sound) {
  player.performAnimation(new S.shared.core.Animation(animation));
  player.getPacketSender().sendSound(sound, 1, 0);
  S.work(player, 1, () => {
    if (S.shared.core.MapObjects.get(object.getId(), object.getLocation())) replaceLoc(object, newId);
  });
}

function shutCupboard({ player, object, objectId }) {
  const cupboard = CUPBOARDS.find((entry) => entry.open === objectId);
  if (!cupboard) return false;
  if (S.mayStart(player)) swingCupboard(player, object, cupboard.shut, SHUT_CUPBOARD_ANIMATION, SHUT_CUPBOARD_SOUND);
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

function searchBookcase({ player, object, objectId }) {
  const at = object?.getLocation?.();
  const x = at?.getX?.(), y = at?.getY?.();
  const isBook = objectId === BOOKCASE_BOOK.id && x === BOOKCASE_BOOK.x && y === BOOKCASE_BOOK.y;
  const isEarth = objectId === BOOKCASE_EARTH.id && BOOKCASE_EARTH.tiles.some(([tx, ty]) => tx === x && ty === y);
  if (!isBook && !isEarth) return false;
  if (!S.mayStart(player)) return true;
  player.sendMessage("You search through the bookcase...");
  if (isBook) {
    if (!S.hasRoom(player)) { player.getInventory().full(); return true; } // ours: no recording searches with a full pack
    // The book lands in the pack on the box's Continue, as recorded (3232: box t1138, pack update on resume t1145);
    // room is rechecked there, and a player meanwhile dead or gone gets nothing.
    const { ActionDialogue, DialogueChainBuilder, EndDialogue, ItemStatementDialogue } = S.shared.core;
    const manager = player.getDialogueManager();
    const award = new ActionDialogue(1, { execute: () => {
      if (manager.getCurrent?.() !== award) return;
      if (player.isRegistered() && player.getHitpoints() > 0 && S.hasRoom(player)) S.give(player, items().BOOK_ON_CHEMICALS);
      manager.reset();
      player.getPacketSender().sendInterfaceRemoval();
    }});
    const builder = new DialogueChainBuilder().add(new ItemStatementDialogue(0, items().BOOK_ON_CHEMICALS, "You find a book on chemicals.")).add(award);
    if (EndDialogue) builder.add(new EndDialogue(2));
    manager.startDialogues(builder);
    return true;
  }
  // rsprox 3232 ticks 1034-1036 (and 1906-1907): the label box a tick after the search line.
  const text = "The label on this shelf reads 'Earth Sciences'; however, the helpful books have been taken. It looks like the other students got to them first.";
  S.work(player, 1, () => S.dialogue(player, (index) => new S.shared.core.StatementDialogue(index, text)));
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
  if (!S.mayStart(player)) return true;
  if (!S.held(player, items().SPECIMEN_JAR)) {
    workmanSays(player, "standard-dialogue-trying-to-search-the-specimen-tray-without-a-specimen-jar");
    return true;
  }
  if (player.getInventory().getFreeSlots() === 0) {
    player.sendMessage(FULL_PACK);
    return true;
  }
  const { Animation, Skill } = S.shared.core;
  player.sendMessage("You sift through the earth in the tray.");
  player.performAnimation(new Animation(SIFT_ANIMATION));
  player.getPacketSender().sendSound(SIFT_SOUND, 1, 0);
  S.work(player, 4, () => {
    if (!S.held(player, items().SPECIMEN_JAR)) return;
    if (!S.hasRoom(player)) return void player.sendMessage(FULL_PACK);
    const rewards = siftRewards();
    const reward = rewards[Math.floor(Math.random() * rewards.length)];
    player.getSkillManager().addExperiences(Skill.MINING, SIFT_XP);
    if (!reward) return void player.sendMessage("You find nothing.");
    player.sendMessage(reward[1]);
    S.give(player, reward[0]);
  });
  return true;
}

function digAt(location) {
  return DIGS.find((dig) => dig.areas.some(([minX, minY, maxX, maxY]) =>
    location.x >= minX && location.x <= maxX && location.y >= minY && location.y <= maxY));
}

/** Soil, training and level 1-2 digs (OSRS Wiki): equal slots, the rest of each table is nothing. */
function lowDigRewards(level) {
  const I = items();
  const [slots, finds] = [
    [13, [I.CHARCOAL, I.COINS, I.BROKEN_ARROW, I.CRACKED_SAMPLE, I.VASE]],
    [12, [I.BUTTONS, I.VASE, I.COPPER_ORE, I.LEATHER_BOOTS, I.OPAL, I.OLD_TOOTH, I.ROTTEN_APPLE,
      I.BROKEN_GLASS_2, I.RUSTY_SWORD, I.BONES]],
    [16, [I.BONES, I.BONES, I.DAMAGED_ARMOUR, I.LEATHER_BOOTS, I.BOWL, I.BROKEN_STAFF, I.BROKEN_ARMOUR,
      I.UNCUT_JADE, I.BROKEN_GLASS_2, I.JUG, I.POT, I.CLAY, I.UNCUT_OPAL]],
  ][level];
  return Array.from({ length: slots }, (_, slot) => (finds[slot] ? [finds[slot], 1] : null));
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

/**
 * What each find is called (rev 243 recordings 923406, 923298 at a level 1 dig and 923372, 920849,
 * 923068, 923152 at a level 3 dig: 166 digs). Ours: finds no recording shows keep the generic line.
 */
const FIND_TEXT = {
  ANCIENT_TALISMAN: "a strange talisman", BELT_BUCKLE: "a belt buckle", BLACK_MED_HELM: "a black helmet",
  BONES: "some bones", BROKEN_ARMOUR: "some old armour", BROKEN_ARROW: "a broken arrow", BROKEN_STAFF: "a broken staff",
  BRONZE_SPEAR: "a bronze spear", BUTTONS: "some buttons", CERAMIC_REMAINS: "some old pottery", CLAY: "some clay",
  COINS: "some coins", COPPER_ORE: "some copper ore", DAMAGED_ARMOUR: "some old armour", IRON_KNIFE: "a throwing knife",
  LEATHER_BOOTS: "some old boots", NEEDLE: "a needle", OLD_TOOTH: "an old tooth", OPAL: "an opal", PIE_DISH: "a pie dish",
  ROTTEN_APPLE: "a rotten apple", RUSTY_SWORD: "a rusty sword", VASE: "an old vase",
};
/** digsite_dig_trowel: every level 1 dig in 923406/923298; none of the level 3 digs plays it. */
const DIG_SOUND = 2376;
/** From the click to the find (all 166 recorded digs). */
const DIG_TICKS = 6;

function findText(itemId) {
  const I = items();
  const key = Object.keys(FIND_TEXT).find((name) => I[name] === itemId);
  return key ? `You find ${FIND_TEXT[key]}.` : "You find something of interest.";
}

/**
 * Recorded (243/923406 tick 1684-1690, 923372 tick 4024-4030): the click says "You dig through the earth...",
 * plays the trowel animation and gives the XP; busy follows; 6 ticks after the click the find arrives with its
 * own line, and at a level 3 dig "You carefully clean your find with the specimen brush." Nothing: "You find nothing."
 */
function digSoil(player, toolId, dig) {
  const I = items();
  const { Animation, Skill } = S.shared.core;
  player.performAnimation(new Animation(DIG_ANIMATION));
  player.sendMessage("You dig through the earth...");
  if (dig.level === 1) player.getPacketSender().sendSound(DIG_SOUND, 1, 0);
  S.payOnce(player, S.DIG_PAID_ATTRIBUTE, Skill.MINING, dig.xp);
  S.work(player, DIG_TICKS, () => {
    if (!S.held(player, toolId) || lacksDigGear(player, dig)) return;
    if (!S.hasRoom(player)) return void player.sendMessage(FULL_PACK); // still paid for: the next dig is this one again
    player.setAttribute(S.DIG_PAID_ATTRIBUTE, false);
    const rewards = dig.level === 3 ? soilRewards() : lowDigRewards(dig.level);
    let reward = rewards[Math.floor(Math.random() * rewards.length)];
    if (!reward) return void player.sendMessage("You find nothing.");
    // Wiki: one dropped can be found again.
    const dueTalisman = S.stageOf(player) === STAGE.TALISMAN &&
      player.getAttribute(S.EXPERT_LETTER_ATTRIBUTE) !== true && !S.owned(player, I.ANCIENT_TALISMAN, { ground: false });
    // The quest-only talisman slot gives ten coins when no talisman is due.
    if (reward[0] === I.ANCIENT_TALISMAN && !dueTalisman) reward = [I.COINS, 10];
    S.give(player, reward[0], reward[1]);
    if (reward[0] === I.ANCIENT_TALISMAN) {
      S.dialogue(player, S.itemBox(I.ANCIENT_TALISMAN, "You find a strange talisman."));
      return;
    }
    player.sendMessage(findText(reward[0]));
    if (dig.level === 3) player.sendMessage("You carefully clean your find with the specimen brush.");
  }, {
    // busy (varbit 12393) goes to 1 the tick after the click and back to 0 on the find tick, in 162 of the 166 recorded
    // digs, and back as soon as the dig is cut short, except by a teleport: one that sets off is busy itself until it lands.
    onTick: (passed) => { if (passed === 1) sendBusy(player, 1); },
    onEnd: () => { if (!player.isTeleportingReturn()) sendBusy(player, 0); },
    hold: true,
  });
}

/** What a level 3 dig needs in the pack beside the trowel. */
const lacksDigGear = (player, dig) => dig.level === 3
  && (!S.held(player, items().SPECIMEN_JAR) || !S.held(player, items().SPECIMEN_BRUSH));

/** Why the tool cannot be used on this dig; true once a line has been said. */
function refusedDig(player, itemId, dig) {
  const I = items();
  const worn = (id) => player.getEquipment().getItems().some((item) => item.getId() === id);
  if ((itemId === I.ROCK_PICK) !== (dig.level === 2)) {
    workmanSays(player, itemId === I.ROCK_PICK ? "standard-dialogue-using-a-rock-pick-on-a-level-1-or-3-site"
      : "standard-dialogue-using-a-trowel-on-soil-in-a-level-2-site");
  } else if (S.stageOf(player) < dig.stage) {
    S.dialogue(player, S.npcSays(WORKMAN_NPC_ID, NO_CERTIFICATE));
  } else if (dig.level === 1 && !worn(I.LEATHER_GLOVES)) {
    workmanSays(player, "standard-dialogue-using-a-trowel-on-soil-in-a-level-1-site-without-wearing-leather-gloves");
  } else if (dig.level === 1 && !worn(I.LEATHER_BOOTS)) {
    workmanSays(player,
      "standard-dialogue-using-a-trowel-on-soil-in-a-level-1-site-while-wearing-leather-gloves-but-not-leather-boots");
  } else if (lacksDigGear(player, dig)) {
    // The Wiki gives the requirement but no line: the wording is ours.
    player.sendMessage("You need a specimen jar and a specimen brush to dig here.");
  } else if (player.getInventory().getFreeSlots() === 0) {
    player.sendMessage(FULL_PACK); // rsprox.com f363cd11 tick 2668
  } else {
    return false;
  }
  return true;
}

/** Tools used on the soil and the specimen trays; the wrong ones get a workman's word. */
function handleItemOnObject(event) {
  const { player, itemId, objectId } = event;
  const I = items();
  if (objectId === SPECIMEN_TRAY_ID && itemId === I.TROWEL) {
    event.handled = true;
    return workmanSays(player, "standard-dialogue-using-a-trowel-on-the-specimen-tray");
  }
  if (!SOIL_IDS.has(objectId)) return;
  if (itemId === I.SPECIMEN_BRUSH) {
    event.handled = true;
    workmanSays(player, "standard-dialogue-using-a-specimen-brush-on-soil");
    return;
  }
  if (itemId !== I.TROWEL && itemId !== I.ROCK_PICK) return;
  // Wiki: the plot is the one the player stands in, not the soil's.
  const at = player.getLocation();
  const dig = digAt({ x: at.getX(), y: at.getY() });
  event.handled = true;
  if (!dig) {
    // Wiki, Soil trivia: from outside the digging region the player "will only state that they should try
    // using a different tool". The Wiki transcript has these two lines commented out: unconfirmed.
    S.dialogue(player, S.playerSays(itemId === I.ROCK_PICK
      ? "Maybe I should try my trowel here. Then I can clean the specimens with my brush."
      : "Maybe I should try my rock pick here. Then I can clean the specimens with my brush."));
    return;
  }
  if (S.mayStart(player) && !refusedDig(player, itemId, dig)) digSoil(player, itemId, dig);
}

function attach(api) {
  api.onObjectInteraction("Bush", { Search: searchTeddyBush });
  api.onObjectInteraction("Panning point", { Pan: pan });
  api.onItemAction("Panning tray", { Search: searchTray });
  api.onObjectInteraction("Cupboard", { Open: openCupboard, Close: shutCupboard, Search: searchCupboard });
  api.onObjectInteraction("Sacks", { Search: searchSacks });
  api.onObjectInteraction("Specimen tray", { Search: siftSpecimenTray });
  api.onObjectInteraction("Bookcase", { Search: searchBookcase });
  api.onItemOnObject(handleItemOnObject);
  api.onCustomEvent("thieving:loot", filterWorkmanLoot);
  api.onCustomEvent("thieving:pickpocket-target", notePickpocket);
  api.onCustomEvent("thieving:looted", handlePickpocketed);
  for (const attribute of [S.STUDENT_TEDDY_ATTRIBUTE, S.DIG_PAID_ATTRIBUTE]) api.persistAttribute(attribute, false);
  ignoreInputWhenDue(api);
}

module.exports = { attach };
