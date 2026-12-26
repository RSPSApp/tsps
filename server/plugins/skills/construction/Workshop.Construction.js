"use strict";

const { api, Animation, ChatType, CountdownTask, Item, Skill, ItemIdentifiers, ItemDefinition, DialogueChainBuilder, ItemStatementDialogue, StatementDialogue, TaskManager } = require("./Core.Construction");
const House = require("./House.Construction");
const Ids = require("./Ids.Construction");
const Menu = require("./Menu.Construction");
const WORKSHOP = require("./data/workshop.json");
const REPAIRS = require("./data/repairs.json").finds;

const TOOL_STORES = new Map(Object.entries(WORKSHOP.toolStores).map(([loc, store]) => [Number(loc), {
  title: store.title,
  tools: store.tools.map(tool => ({ id: ItemIdentifiers[tool.item], label: tool.label, take: tool.take })),
}]));
const TOOL_MENU_SIZE = 4;
const TOOLRACK_SEQ = Ids.seq("human_use_toolrack");
const CLOCKMAKER = WORKSHOP.clockmaker;
const FURS = CLOCKMAKER.furs;

function say(player, text) {
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new StatementDialogue(0, text)));
}

/** A prompt of up to five labelled choices (the chatbox's own limit). */
function choose(player, title, labels, pick) {
  api.sendMultiChatboxPrompt(player, title, ...labels.flatMap(label => [label, () => pick(label)]));
}

// Tool stores: rsprox 2603/2600 (rev 229). Up to four tools in one menu; a longer store shows
// three and "More...", whose pages loop. Every pick, including a refusal, plays human_use_toolrack
// (2603: all 25 picks). A pick gives the tool unless it (still) is carried or there is no free slot.
function openToolPage(player, store, page) {
  const pageSize = store.tools.length <= TOOL_MENU_SIZE ? store.tools.length : TOOL_MENU_SIZE - 1;
  const pages = Math.ceil(store.tools.length / pageSize);
  const start = page * pageSize;
  const entries = store.tools.slice(start, start + pageSize);
  const labels = entries.map(tool => tool.label);
  if (pages > 1) labels.push("More...");
  choose(player, store.title, labels, label => {
    if (label === "More...") return openToolPage(player, store, (page + 1) % pages);
    const tool = entries.find(entry => entry.label === label);
    if (tool) takeTool(player, tool);
  });
}

function takeTool(player, tool) {
  if (!House.houseFor(player)) return;
  player.performAnimation(new Animation(TOOLRACK_SEQ));
  const inventory = player.getInventory();
  const sender = player.getPacketSender();
  if (inventory.contains(tool.id)) return sender.sendTypedMessage(ChatType.GAME, "You already have one on you.");
  if (inventory.getFreeSlots() === 0) return sender.sendTypedMessage(ChatType.GAME, "You don't have any free inventory space.");
  inventory.adds(tool.id, 1);
  sender.sendTypedMessage(ChatType.SPAM, tool.take);
}

function searchTools(event) {
  const store = House.houseFor(event.player) && TOOL_STORES.get(event.objectId);
  if (!store) return false;
  openToolPage(event.player, store, 0);
  return true;
}

// Clockmaker's bench: the bench's menu, then the toy or horsey colour; one product per pick.
function craft(event) {
  const menu = House.houseFor(event.player) && CLOCKMAKER.menus[event.objectId];
  if (!menu) return false;
  openBenchMenu(event.player, menu);
  return true;
}

function openBenchMenu(player, menu) {
  choose(player, "Select an option", menu, label => {
    if (label === "More...") return openBenchMenu(player, CLOCKMAKER.more);
    if (label === "Clockwork toy") return choose(player, "Select a toy", CLOCKMAKER.toys, product => make(player, product));
    if (label === "Toy horsey") return choose(player, "Select a horsey colour", CLOCKMAKER.horseys, product => make(player, product));
    make(player, label);
  });
}

/** The inventory items a product's materials resolve to, or null when one is missing. */
function materialsFor(player, product) {
  const inventory = player.getInventory();
  const items = [];
  for (const [material, amount] of product.materials) {
    const id = material === "FUR" ? FURS.find(fur => inventory.getAmount(fur) >= amount) : material;
    if (id == null || inventory.getAmount(id) < amount) return null;
    items.push([id, amount]);
  }
  return items;
}

function make(player, label) {
  const product = CLOCKMAKER.products[label];
  if (!product || !House.houseFor(player)) return;
  if (player.getSkillManager().getCurrentLevel(Skill.CRAFTING) < product.level) {
    return say(player, `You need a Crafting level of ${product.level} to make that.`);
  }
  const items = materialsFor(player, product);
  if (!items) return say(player, product.missing);
  for (const [id, amount] of items) player.getInventory().delete(id, amount);
  player.getInventory().adds(product.item, 1);
  player.getSkillManager().addExperiences(Skill.CRAFTING, CLOCKMAKER.experience);
}

// Heraldry stands (rsprox.net rec 2599, rev 229; see docs/construction.md, "Heraldry stands"). Each
// stand's option opens the same cache list, with what that stand can't make struck through: the
// pluming stand paints helmets, the shield easel helmets and kiteshields, the banner easel all
// seven. The crest is the one Sir Renitee assigned (`sir-renitee:crest`).
const HERALDRY_TITLE = "What would you like to make?";
const NO_CREST = "You must speak to the chief herald of Falador before you can make heraldic items.";
const NOT_HERE = "You can't do that here.";
// Sir Renitee's crests, in his order, with the cache's name for each in the items' gamevals.
const CREST_KEYS = {
  "Shield of Arrav": "arrav", Asgarnia: "asgarnia", "Dorgeshuun symbol": "dorgeshuun", Dragon: "dragon",
  Fairy: "fairy", Guthix: "guthix", HAM: "ham", Horse: "horse", Jogre: "jogre", Kandarin: "kandarin",
  Misthalin: "misthalin", Money: "money", Saradomin: "saradomin", Skull: "skull", Varrock: "varrock", Zamorak: "zamorak",
};
const REPAIR_STAND_SEQ = Ids.seq("human_use_armour_repair_stand");
const HELM = { level: 38, experience: 37.5, seq: REPAIR_STAND_SEQ, sound: 2103, made: "You make a helmet in your colours." };
const SHIELD = { level: 43, experience: 40, seq: REPAIR_STAND_SEQ, sound: 2103, made: "You make a shield with your symbol on." };
// The list in its recorded order. `needs` names the items used up; `product(crest)` the result.
const HERALDRY = [
  { ...HELM, label: "Plumed steel helmet", needs: ["steel_full_helm"], product: (crest) => `poh_helmet_${crest}` },
  { ...HELM, label: "Plumed adamant helmet", needs: ["adamant_full_helm"], product: (crest) => `poh_helmet_${crest}_adamant` },
  { ...HELM, label: "Plumed rune helmet", needs: ["rune_full_helm"], product: (crest) => `poh_helmet_${crest}_rune` },
  { ...SHIELD, label: "Steel heraldic shield", needs: ["steel_kiteshield"], product: (crest) => `poh_shield_${crest}` },
  { ...SHIELD, label: "Adamant heraldic shield", needs: ["adamant_kiteshield"], product: (crest) => `poh_shield_${crest}_adamant` },
  { ...SHIELD, label: "Rune heraldic shield", needs: ["rune_kiteshield"], product: (crest) => `poh_shield_${crest}_rune` },
  // The banner starts a tick after the pick and plays the painting pose (t4573-4575).
  { label: "Heraldic banner", level: 48, experience: 42.5, needs: ["woodplank", "cloth"], product: (crest) => `poh_banner_${crest}`,
    seq: Ids.seq("human_use_painting_stand"), sound: 2104, delay: 1,
    made: "You make a banner with your symbol on.", missing: "You need a wooden plank and a piece of cloth." },
];
// How many of the list's rows each stand makes.
const STANDS = { "Helmet pluming stand": 3, "Painting stand": 6, "Banner making stand": 7 };

function crestKey(player) {
  const event = { player, crest: null };
  api.emitCustomEvent("sir-renitee:crest", event);
  return CREST_KEYS[event.crest] ?? null;
}

function openHeraldry(event) {
  const rows = STANDS[event.object?.getDefinition?.()?.getName()];
  if (!rows || !House.houseFor(event.player)) return false;
  const { player } = event;
  const labels = HERALDRY.map((entry, index) => (index < rows ? entry.label : `<str>${entry.label}</str>`));
  Menu.openMenu(player, HERALDRY_TITLE, labels, (index) => {
    if (index >= rows) return Menu.refuse(player, Menu.messageBox(NOT_HERE));
    const entry = HERALDRY[index];
    if (entry.delay) return TaskManager.submit(new CountdownTask(player.getIndex(), entry.delay, () => paint(player, entry)));
    paint(player, entry);
  });
  return true;
}

function paint(player, entry) {
  if (!House.houseFor(player)) return;
  const crest = crestKey(player);
  if (!crest) return say(player, NO_CREST);
  if (player.getSkillManager().getCurrentLevel(Skill.CRAFTING) < entry.level) {
    return say(player, `You need a Crafting level of ${entry.level} to make that.`);
  }
  const needs = entry.needs.map((name) => Ids.obj(name));
  if (needs.some((id) => !player.getInventory().contains(id))) {
    if (entry.missing) return say(player, entry.missing);
    const item = ItemDefinition.forId(needs[0]).getName().toLowerCase();
    return player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new ItemStatementDialogue(0, needs[0], `You need ${/^[aeiou]/.test(item) ? "an" : "a"} ${item}.`)));
  }
  player.performAnimation(new Animation(entry.seq));
  for (const id of needs) player.getInventory().delete(id, 1);
  player.getInventory().adds(Ids.obj(entry.product(crest)), 1);
  player.getSkillManager().addExperiences(Skill.CRAFTING, entry.experience);
  TaskManager.submit(new CountdownTask(player.getIndex(), 1, () => {
    player.sendMessage(entry.made);
    player.getPacketSender().sendSound(entry.sound, 0, 0);
  }));
}

// The Dig Site's finds on the repair bench (arrows, staves), the whetstone (those and swords) and the armour repair stand
// (all of them, and armour): a chance of mending them rising with the level (Wiki "Skilling success chart": low and high out
// of 256), then one of the listed results. The bench's arrow plays seq 3654 with sound 2104 and answers in a message box (rsprox 2601, tick 1231).
const REPAIR_SEQ = 3654;
const REPAIR_SOUND = 2104;
const BENCH = () => Ids.loc("poh_repair_1");
const WHETSTONE = () => Ids.loc("poh_repair_2");
const STAND = () => Ids.loc("poh_repair_3");

function repairChance(find, level) {
  const value = Math.floor((find.low * (99 - level)) / 98 + (find.high * (level - 1)) / 98 + 0.5) + 1;
  return Math.min(Math.max(value / 256, 0), 1);
}

function repairLevel(player, skill) {
  const request = { player, skill, boost: 0 };
  api.emitCustomEvent("skills:level-boost", request);
  return player.getSkillManager().getCurrentLevel(skill) + Math.max(0, request.boost | 0);
}

/** One of a find's results, by the weights (they total 100, or 200 for broken armour's legs and skirts). */
function repairResult(find) {
  const total = find.results.reduce((sum, row) => sum + row[1], 0);
  let roll = Math.random() * total;
  return find.results.find((row) => (roll -= row[1]) < 0) ?? find.results[0];
}

function repairFind(event, find) {
  const { player } = event;
  const inventory = player.getInventory();
  if (inventory.getItems()[event.itemSlot]?.getId() !== event.itemId) return;
  const skill = Skill[find.skill];
  player.performAnimation(new Animation(REPAIR_SEQ));
  inventory.setItem(event.itemSlot, new Item(-1, 0));
  if (Math.random() >= repairChance(find, repairLevel(player, skill))) {
    inventory.refreshItems();
    return say(player, find.fail);
  }
  const [productId, , text] = repairResult(find);
  inventory.setItem(event.itemSlot, new Item(productId, 1)).refreshItems();
  player.getSkillManager().addExperiences(skill, find.experience);
  player.getPacketSender().sendSound(REPAIR_SOUND, 0, 0);
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new ItemStatementDialogue(0, productId, text)));
}

function repairAtWorkshop(event) {
  if (!House.houseFor(event.player)) return;
  const bench = event.objectId === BENCH();
  const whetstone = event.objectId === WHETSTONE();
  if (!bench && !whetstone && event.objectId !== STAND()) return;
  const find = REPAIRS[ItemDefinition.forId(event.itemId)?.getName()];
  if (whetstone) {
    if (!find?.whetstone) return; // no source gives the whetstone a line of its own
    repairFind(event, find);
  } else if (find && (!bench || find.bench)) {
    repairFind(event, find);
  } else if (bench && find) {
    event.player.sendMessage("You need an armour repair stand to repair armour.");
  } else if (bench) {
    return; // the fallback below says it cannot be repaired
  } else {
    // Armour repair stand: EquipmentRepair's menu at the stand's price (cheaper with Smithing) and experience.
    api.emitCustomEvent("equipment-repair:stand", { player: event.player, item: event.item });
  }
  event.handled = true;
}

/** Anything else on the bench, after every other handler (rsprox 2601 tick 884: Torag's hammers). */
function refuseAtBench(event) {
  if (event.objectId !== BENCH() || !House.houseFor(event.player)) return;
  event.player.sendMessage("That can't be repaired.");
  event.handled = true;
}

function attachWorkshop(api) {
  api.onObjectInteraction("Tools", { Search: searchTools });
  api.onObjectInteraction("Clockmaker's bench", { Craft: craft });
  api.onObjectInteraction("Helmet pluming stand", { "Make-helmet": openHeraldry });
  api.onObjectInteraction("Painting stand", { Use: openHeraldry });
  api.onObjectInteraction("Banner making stand", { Use: openHeraldry });
  api.onItemOnObject(repairAtWorkshop, { noted: false });
  api.onItemOnObject(refuseAtBench, { noted: false, fallback: true });
}

Object.assign(module.exports, { attachWorkshop });
