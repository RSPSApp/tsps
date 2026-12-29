/**
 * Generic scenery Search (Wiki: Haystack, Hay bale, Crate, Box). Haystacks and hay bales
 * can hide a needle: 10% needle, else 2% pricked for 1 Hitpoint (Mod Ash, cited by the
 * Wiki). Plain crates and boxes find nothing. Only the needle line is quoted by the Wiki;
 * the "nothing" line follows its Goblin Village crate text, and the pricked line is ours.
 * Only objects whose cache options include Search reach these handlers.
 *
 * The Icyene Graveyard's mud mound (rsprox 231/00392 ticks 7883, 8087): without a spade, the
 * mesbox "You need a spade to do that."; with one, human_dig and synth 1470, then the journal
 * page and the ancient armour into the inventory under an objectbox_double with both. The
 * Journal page reads in ReadingBooks. Ours: the mound gives the pair on every search, and needs
 * two free slots (the haystack's full-inventory line); no capture shows either case.
 *
 * Plain bookcases, old bookshelves and the Varrock book shelves (rsprox captures, 38 searches in
 * 21 recordings, revisions 227-242): "You search the books..." (spam), then one of three
 * lines picked at random on each search, the same loc giving different ones. Revision 239 on
 * (recordings 4282, local 1001726, 1002048, 1002053), both arrive together two ticks after the
 * player reaches the shelf; up to 233 the second came two ticks after the first. Ours: each line
 * equally likely. The third line is the Wiki's (Transcript:Bookcase), "You don't find anything you'd ever want
 * to read."; every recording has "...anything that you'd ever want to read.", the recorded
 * difference. The plain sacks (loc `sacks`, local 1000075, 1001339): "There's nothing
 * interesting in these sacks." on arrival. Apple baskets (Hosidius, the Tithe Farm and
 * the Old School Museum): "These aren't your apples!" (Wiki, Apple basket).
 *
 * Shelves with a line of their own answer it in a message box on the handler tick, with no "You search
 * the books...": the 17 kinds of Old Bookshelf in the Wise Old Man's house in Draynor (22 shelves, 12
 * downstairs and 10 upstairs; rsprox 3202 and 3209, revision 232, world 367, search 21 of them; 1768,
 * revision 227, a Leagues V world: the plain ones "The bookshelf contains lots of antiquarian
 * books.", the tall2 ones a little toy horsie, the tall3 ones a few tinderboxes, the one with the sphinx
 * a curious feline statue), and the dwarves' bookcase (dwarf_keldagrim_bookcase; rsprox 3188, revision
 * 232, in a Dorgesh-Kaan house at 2735,5357): "You have no business looking through other people's
 * bookcases!". The same loc stands in the Keldagrim Library (x 2857-2865, y 10221-10228, both floors),
 * the city's public library (Wiki, Keldagrim Library), so the library's keep the generic search.
 *
 * Wydin's stock-room crates in Port Sarim (potato_crate, cabbage_crate), rsprox 233/00465 ticks
 * 7190-7405: on arrival "There are a lot of potatoes in the crate."; four ticks later the chatmenu
 * "Do you want to take a potato?" Yes./No. Yes gives one potato with "You take a potato.",
 * human_pickuptable and synth 2582, or with a full inventory only "You do not have enough free
 * space to take a potato." They never run out. The banana crate beside them is Pirate's Treasure's.
 * The raw chicken crate (chicken_crate, "Crates") is the same (the same recording, ticks 7498-7505).
 *
 * Crates that hold something (docs/scenery-search.md): what the player lacks comes out of them (`gives` in
 * data/crate-search.json) and Ape Atoll's ask first (`stock`), as its denture and mould crates do in recordings.
 * Armadyl's Eyrie has the crossbow and the grapple that the pillar back takes (searchEyrieCrate, rsprox 234/00801).
 *
 * Plain crates and boxes (rsprox captures, 46 locs in about 50 recordings, revisions 227-242; the
 * Wiki quotes no line for them): "Crate" and "Crates" locs answer "You search the crate but find
 * nothing.", "Boxes" locs "There is nothing interesting in these boxes.", on the handler tick
 * (most recordings: one tick after the last step). The locs whose
 * recordings say something else (Falador, Varrock, the elid_ crates, the Wizards' Tower message
 * boxes, and the empty case of a few unhandled quest-area crates) are named in data/crate-search.json; docs/scenery-search.md lists the recording ids.
 * Grim Tales' basement boxes (grim_basement_crate_many, rsprox 233/03246 ticks 1702-2209, 43 searches):
 * 27 found nothing; 16 found an item, added with "You find <item> in the bottom of one of the boxes!" on
 * the handler tick, no animation or sound: an old cabbage 5, a sewing needle 4, sewing thread 3, leather
 * gloves 2, leather boots 2. Ours: those counts as the weights (the Wiki gives no rates); a find with no
 * room for it gives the empty line (the recording never had a full inventory).
 * Ours: a "Box" loc, or a haystack's empty search, keeps "You search the <name>, but find nothing
 * of interest." (no capture of either).
 *
 * Chicken coops (loc name "Coop": chicken_coop_empty, chicken_coop_bare, chicken_coop_bare2), rsprox
 * 232/03179 ticks 15055-15186: every search finds an egg, with "You search the coop and find an egg.",
 * human_pickuptable and synth 2581 on one tick, after live's arrive delay (ArriveDelay.js), with no
 * wait between searches from beside the coop; with a full inventory only "You search the coop and
 * find an egg but you don't have room to take it.". The Wiki (Coop) agrees that a search always
 * gives an egg (docs/free-item-scenery.md).
 *
 * Books and sacks are fallbacks, so a quest's, area's or minigame's own bookcase still answers
 * first. Loaded after Quests so a quest's own crate or box search claims its objects first.
 *
 * The Varrock chemist's study desk (fai_varrock_chemisty_desk 2714, rsprox 3219 tick 4948):
 * Search gives the game message "Old fragments of formulae for mysterious compounds." It is
 * a fallback behind The Feud's own Study desk handler, which answers for its desk only.
 * His shelves beside it (fai_varrock_chemisty_shelves1 2712 at 3198,3406 and
 * fai_varrock_chemisty_shelves2 2713, rsprox 3219 ticks 5042 and 4997) likewise
 * answer Search with the game message "It's full of dangerous-looking substances."; other
 * shelves named locs fall through as before.
 *
 * The Hunter Guild's food pot (hg_barrel_clay01_food01_clue 23690 at 1560,3048,2, rsprox
 * 1047 ticks 2375-2377, an easy-clue search spot): Search gives the game message "You
 * search the food barrel, but nothing inside looks particularly tasty." A fallback, so a
 * handler of its own still answers first.
 *
 * The Digsite sample bush (digsitebush, rsprox 232/03228 ticks 663-673): Search gives "You search
 * the bush...You find nothing of interest." The other Bush locs carry no options. The Elid
 * cupboards (elid_cupboard_open/_withrobes, rsprox 231/03018 ticks 83-90): Search gives "You
 * search the cupboard but find nothing." Both are fallbacks behind their own handlers (the
 * garlic and Vyvin cupboards keep theirs).
 */
const { afterArrival, isDelayed, ignoreInputWhenDue } = require("./ArriveDelay");
const { ownsAnywhere } = require("../quests/OwnedItems.Quests");

const NEEDLE_CHANCE = 0.1;
const PRICK_CHANCE = 0.02;

const DIG_SOUND = 1470;
const MUD_MOUND_FIND = "You find an old journal page and some ancient armour<br>in the mud. You take them both.";
const MUD_MOUND_NO_SPADE = "You need a spade to do that.";

const BOOKS_SEARCHED = "You search the books...";
const BOOKS_NOTHING = [
  "None of them look very interesting.",
  "You find nothing to interest you.",
  "You don't find anything you'd ever want to read.",
];
/** The ticks from the handler (one after the arrival) to the two book messages, as of revision 239. */
const BOOKS_DELAY = 1;
/** "Shelf" is also a kitchen or shop shelf: only these two hold books. */
const BOOK_SHELVES = ["fai_varrock_shelf_books", "fai_varrock_shelves_books"];
const COOP_EGG = "You search the coop and find an egg.";
const COOP_FULL = "You search the coop and find an egg but you don't have room to take it.";
const NOT_YOUR_APPLES = "These aren't your apples!";
const SACKS_NOTHING = "There's nothing interesting in these sacks.";
const CHEMIST_DESK_FORMULAE = "Old fragments of formulae for mysterious compounds.";
const CHEMIST_SHELVES_LINE = "It's full of dangerous-looking substances.";
const FOOD_POT_LINE = "You search the food barrel, but nothing inside looks particularly tasty.";
const ANTIQUARIAN_BOOKS = "The bookshelf contains lots of antiquarian books.";
const TOY_HORSIE = "The bookshelf contains lots of antiquarian books,<br>and a little toy horsie.";
const TINDERBOXES = "The bookshelf contains lots of antiquarian books,<br>and also a few tinderboxes.";
/** The Keldagrim Library, both floors: the city's public library, not somebody's bookcases (Wiki, Keldagrim Library). */
const KELDAGRIM_LIBRARY = Object.freeze({ minX: 2857, minY: 10221, maxX: 2865, maxY: 10228 });
/**
 * Shelves whose search is a line of their own (see the header), by loc gameval: the line, or `{ text, except }`
 * when some placements of the loc are not that shelf: `except` lists the areas (any floor) whose placements
 * keep the generic search.
 */
const OWN_BOOK_LINES = {
  bookshelf_old_tall_double: ANTIQUARIAN_BOOKS,
  wom_bookshelf_old_tall_double: ANTIQUARIAN_BOOKS,
  wom_bookshelf_old_tall_double2: ANTIQUARIAN_BOOKS,
  bookshelf_old_short_movedin: ANTIQUARIAN_BOOKS,
  bookshelf_old_tall_movedin: ANTIQUARIAN_BOOKS,
  bookshelf_old_tall_movedin2: ANTIQUARIAN_BOOKS,
  bookshelf_old_short_movedin2: ANTIQUARIAN_BOOKS,
  bookshelf_old_short3_movedin2: ANTIQUARIAN_BOOKS,
  bookshelf_old_tall_movedin3: ANTIQUARIAN_BOOKS,
  bookshelf_old_short2_movedin3: ANTIQUARIAN_BOOKS,
  bookshelf_old_short3_movedin3: ANTIQUARIAN_BOOKS,
  bookshelf_old_tall2_movedin: TOY_HORSIE,
  bookshelf_old_tall2_movedin2: TOY_HORSIE,
  bookshelf_old_tall2_movedin3: TOY_HORSIE,
  bookshelf_old_tall3_movedin2: TINDERBOXES,
  bookshelf_old_tall3_movedin3: TINDERBOXES,
  bookshelf_old_short_withsphinx: "The bookcase contains lots of antiquarian books,<br>and a curious feline statue.",
  dwarf_keldagrim_bookcase: { text: "You have no business looking through other people's bookcases!", except: [KELDAGRIM_LIBRARY] },
};
/** OWN_BOOK_LINES by loc id, as `{ text, except }`, built on first use. */
let ownBookLines;
const CRATE_SEARCH = require("./data/crate-search.json");

/** Ticks from the "lot of" line to the take question (rsprox 233/00465 ticks 7315-7319, 7398-7404). */
const PRODUCE_PROMPT_TICKS = 4;
/** Ape Atoll's, from "You search the crate." (rsprox.com, rev 243, 317dacf489ae4a2db13f59e894d3a491@2123-2130, 2174-2182). */
const STOCK_PROMPT_TICKS = 3;
const PRODUCE_CRATES = [
  { loc: "potato_crate", item: "potato", one: "potato", many: "potatoes" },
  { loc: "cabbage_crate", item: "cabbage", one: "cabbage", many: "cabbages" },
  { loc: "chicken_crate", item: "raw_chicken", one: "raw chicken", many: "raw chickens" },
];

const EYRIE_BOTH = "Inside the crate you find a bronze crossbow and a<br>grappling hook.";
const EYRIE_CROSSBOW = "You notice a bronze crossbow in the crate, which you add to the stuff in your backpack.";
const EYRIE_GRAPPLE = "You notice a grappling hook in the crate, which you add to the stuff in your backpack.";

let core;
let pluginApi;

const locId = (name) => core.CacheDefinitions.getLocId(name);

function searchedNothing(event) {
  const name = String(event.definition?.getName?.() ?? "").toLowerCase();
  event.player.sendMessage(`You search the ${name}, but find nothing of interest.`);
}

/** The captured "find nothing" line for this crate or box: its own, else its name's. */
function searchedEmpty(event) {
  const name = String(event.definition?.getName?.() ?? "");
  const own = Object.entries(CRATE_SEARCH.byLoc).find(([loc]) => locId(loc) === event.objectId)?.[1];
  const text = own?.text ?? CRATE_SEARCH.byName[name];
  if (!text) return searchedNothing(event);
  if (own?.finds && foundInBoxes(event.player, own.finds)) return;
  if (own?.mesbox) return mesbox(event.player, text);
  event.player.sendMessage(text);
}

/**
 * One roll of a crate's weighted finds table: an item goes into the inventory with its line, and
 * true; the empty roll, or a find with no room for it (ours: no capture of a full inventory), false.
 */
function foundInBoxes(player, finds) {
  const total = finds.nothing + finds.items.reduce((sum, find) => sum + find.weight, 0);
  let roll = Math.random() * total - finds.nothing;
  if (roll < 0) return false;
  const find = finds.items.find((entry) => (roll -= entry.weight) < 0) ?? finds.items[finds.items.length - 1];
  const id = core.CacheDefinitions.getObjId(find.obj);
  const inventory = player.getInventory();
  if (id === null || id === undefined || inventory.fullBoolean(id)) return false;
  inventory.adds(id, 1);
  player.sendMessage(finds.text.replace("{item}", find.item));
  return true;
}

/** The crates that never run out and ask first: Wydin's, and Ape Atoll's with a question of their own. */
function stockCrateFor(objectId) {
  return [...PRODUCE_CRATES, ...CRATE_SEARCH.stock].find((crate) => locId(crate.loc) === objectId);
}

function searchCrate(event) {
  const { player, objectId, location } = event;
  const crate = stockCrateFor(objectId);
  if (crate) {
    player.sendMessage(crate.many ? `There are a lot of ${crate.many} in the crate.` : "You search the crate.");
    core.TaskManager.submit(new ProduceSearch(player, crate, location));
    return;
  }
  if (objectId === locId("godwars_crate")) return searchEyrieCrate(event);
  const rows = CRATE_SEARCH.gives.filter((row) => locId(row.loc) === objectId
    && (!row.tile || (row.tile[0] === location.x && row.tile[1] === location.y)) && questAllows(player, row.quest));
  if (!rows.length) return searchedEmpty(event);
  takeFromCrate(player, rows.find((row) => !alreadyHas(player, row)), rows[rows.length - 1]);
}

function questAllows(player, quest) {
  if (!quest) return true;
  const [key, state] = quest;
  const request = { player, key, [state === "started" ? "started" : "complete"]: false };
  pluginApi.emitCustomEvent(state === "started" ? "quest:is-started" : "quest:is-complete", request);
  return (request.started ?? request.complete) === true;
}

function alreadyHas(player, { item, or, has }) {
  const ids = [item, or].filter(Boolean).map((name) => core.CacheDefinitions.getObjId(name));
  if (has === "carried") return ids.some((id) => player.getInventory().contains(id));
  return has === "owned" && ids.some((id) => ownsAnywhere(pluginApi, player, id));
}

/** Gives the row's item, or without one (`row` undefined) says what `last` says to a player who has them all. */
function takeFromCrate(player, row, last) {
  if (!row) return sayFromCrate(player, last.again, last.item);
  if (!addItems(player, [row.item])) return;
  sayFromCrate(player, row.found, row.item);
}

/** Game messages, or a box with the item's picture and its sound (the monkey's: rsprox 237/01149 tick 8291). */
function sayFromCrate(player, line, item) {
  if (line.sound) player.getPacketSender().sendSoundEffect(line.sound, 1, 0, 255);
  if (line.box) return itemBox(player, line.box, core.CacheDefinitions.getObjId(item));
  for (const text of line) player.sendMessage(text);
}

/** Adds one of each, or none and the full inventory's line when they don't all fit (ours: no recording or Wiki line). */
function addItems(player, items) {
  const inventory = player.getInventory();
  const ids = items.map((item) => core.CacheDefinitions.getObjId(item));
  const joinsStack = (id) => core.ItemDefinition.forId(id).isStackable() && inventory.contains(id);
  if (inventory.getFreeSlots() < ids.filter((id) => !joinsStack(id)).length) {
    inventory.full();
    return false;
  }
  for (const id of ids) inventory.adds(id, 1);
  return true;
}

/**
 * Armadyl's Eyrie: a bronze crossbow for a player with no crossbow, and a mith grapple for one with no grapple, carried or
 * worn (rsprox 234/00801 ticks 3233-3235 without either; Wiki, oldid=15022918, and its transcript, oldid=14836883).
 */
function searchEyrieCrate({ player }) {
  const carried = [...player.getInventory().getValidItems(), ...player.getEquipment().getValidItems()];
  const grappleId = core.CacheDefinitions.getObjId("xbows_grapple_tip_bolt_mithril_rope");
  const crossbow = !carried.some((item) => isCrossbow(item.getDefinition()));
  const grapple = !carried.some((item) => item.getId() === grappleId);
  if (!crossbow && !grapple) return void mesbox(player, CRATE_SEARCH.byLoc.godwars_crate.text);
  const items = [crossbow && "xbows_crossbow_bronze", grapple && "xbows_grapple_tip_bolt_mithril_rope"].filter(Boolean);
  if (!addItems(player, items)) return;
  itemBox(player, !grapple ? EYRIE_CROSSBOW : !crossbow ? EYRIE_GRAPPLE : EYRIE_BOTH, core.CacheDefinitions.getObjId(items[0]));
}

/** What the Eyrie's pillar takes for one: a wielded weapon named a crossbow (not a stock, a string or a note). */
function isCrossbow(definition) {
  return /crossbow/i.test(definition.getName()) && definition.getEquipmentType()?.getSlot() === core.Equipment.WEAPON_SLOT && !definition.isNoted();
}

/** Still beside the crate and alive: a death in those ticks (poison) moves them to the respawn. */
function besideCrate(player, tile) {
  const at = player.getLocation();
  return !player.isDyingReturn() && at.getZ() === tile.z
    && Math.abs(at.getX() - tile.x) <= 1 && Math.abs(at.getY() - tile.y) <= 1;
}

/**
 * The ticks before the question hold the player still: a walk click is ignored (rsprox
 * 233/00465: move_gameclick on tick 7318, the question on 7319 with the player still on 3011,3204).
 * Ape Atoll's crates set live's busy varbit (12393) for them (c083e0bca0444119b7e065a14d8b64d3@2286-2294).
 * A click on the crate with the question open closes it and starts again (tick 7333); one during
 * those ticks is ignored, like the walk click (unrecorded). Keyed to the player's index; stopping
 * it any way gives back the hold, unless another system took or released one since.
 * Built in register, once core (and its Task) is known.
 */
const produceSearchClass = (Task) => class ProduceSearch extends Task {
  constructor(player, crate, tile) {
    super(crate.ask ? STOCK_PROMPT_TICKS : PRODUCE_PROMPT_TICKS, player.getIndex(), false);
    this.player = player;
    this.crate = crate;
    this.tile = tile;
    const queue = player.getMovementQueue();
    queue.reset().setBlockMovement(true);
    this.hold = queue.getBlockMovementGeneration();
  }

  execute() {
    this.stop();
    askToTake(this.player, this.crate, this.tile);
  }

  stop() {
    super.stop();
    const queue = this.player.getMovementQueue();
    if (this.hold !== null && queue.getBlockMovementGeneration() === this.hold) queue.setBlockMovement(false);
    this.hold = null;
  }
};
let ProduceSearch;

function askToTake(player, crate, tile) {
  if (!player.isRegistered() || !besideCrate(player, tile)) return;
  if (crate.ask) return askInItemBox(player, crate, tile);
  pluginApi.sendMultiChatboxPrompt(player, `Do you want to take a ${crate.one}?`, "Yes.", () => takeProduce(player, crate, tile), "No.", () => {});
}

/** The question in the item's box, with live's No and Yes buttons in it; a Yes gives the item with its sound and no line. */
function askInItemBox(player, crate, tile) {
  const { DialogueChainBuilder, ItemStatementDialogue, EndDialogue, CacheDefinitions } = core;
  const manager = player.getDialogueManager();
  manager.startDialogues(new DialogueChainBuilder().add(
    new ItemStatementDialogue(0, CacheDefinitions.getObjId(crate.item), crate.ask, ["No", "Yes"], (slot) => {
      manager.advance();
      if (slot === 0 && crate.no) mesbox(player, crate.no);
      if (slot === 1 && besideCrate(player, tile) && addItems(player, [crate.item])) core.Sounds.sendSound(player, core.Sound.PICK_UP_ITEM);
    }),
    new EndDialogue(1),
  ));
}

function takeProduce(player, crate, tile) {
  if (!besideCrate(player, tile)) return;
  const inventory = player.getInventory();
  if (inventory.getFreeSlots() < 1) return void player.sendMessage(`You do not have enough free space to take a ${crate.one}.`);
  inventory.adds(core.CacheDefinitions.getObjId(crate.item), 1);
  player.sendMessage(`You take a ${crate.one}.`);
  player.performAnimation(new core.Animation(core.CacheDefinitions.getSeqId("human_pickuptable")));
  core.Sounds.sendSound(player, core.Sound.PICK_UP_ITEM);
}

function searchCoop({ player }) {
  if (isDelayed(core, player)) return;
  if (player.getInventory().getFreeSlots() < 1) return void player.sendMessage(COOP_FULL);
  afterArrival(core, player, () => findEgg(player));
}

function findEgg(player) {
  const inventory = player.getInventory();
  if (inventory.getFreeSlots() < 1) return;
  inventory.adds(core.ItemIdentifiers.EGG, 1);
  player.sendMessage(COOP_EGG);
  player.performAnimation(new core.Animation(core.CacheDefinitions.getSeqId("human_pickuptable")));
  core.Sounds.sendSound(player, core.Sound.PICK);
}

function searchHay(event) {
  const { player } = event;
  const roll = Math.random();
  if (roll < NEEDLE_CHANCE) {
    const inventory = player.getInventory();
    if (inventory.getFreeSlots() < 1) return void player.sendMessage("You don't have enough inventory space.");
    inventory.adds(core.ItemIdentifiers.NEEDLE, 1);
    player.sendMessage("Wow! A needle! Now what are the chances of finding that?");
    pluginApi.emitCustomEvent("scenery-search:needle", { player });
    return;
  }
  if (roll < NEEDLE_CHANCE + PRICK_CHANCE) {
    player.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(1, core.HitMask.RED)]);
    player.sendMessage("You prick your finger on a needle.");
    return;
  }
  searchedNothing(event);
}

function mesbox(player, text) {
  const { DialogueChainBuilder, StatementDialogue } = core;
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new StatementDialogue(0, text)));
}

function itemBox(player, text, itemId) {
  const { DialogueChainBuilder, ItemStatementDialogue, EndDialogue } = core;
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new ItemStatementDialogue(0, itemId, text), new EndDialogue(1)));
}

function searchMudMound({ player }) {
  const { ItemIdentifiers, DialogueChainBuilder, DoubleItemStatementDialogue } = core;
  const inventory = player.getInventory();
  if (!inventory.contains(ItemIdentifiers.SPADE)) return void mesbox(player, MUD_MOUND_NO_SPADE);
  if (inventory.getFreeSlots() < 2) return void player.sendMessage("You don't have enough inventory space.");
  player.performAnimation(new core.Animation(core.CacheDefinitions.getSeqId("human_dig")));
  player.getPacketSender().sendSound(DIG_SOUND, 1, 0);
  inventory.adds(ItemIdentifiers.JOURNAL_PAGE, 1);
  inventory.adds(ItemIdentifiers.ANCIENT_ARMOUR, 1);
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
    new DoubleItemStatementDialogue(0, ItemIdentifiers.JOURNAL_PAGE, ItemIdentifiers.ANCIENT_ARMOUR, MUD_MOUND_FIND)));
}

/** The shelf's own line, or null where it searches as any bookcase (its loc has none, or not at this place). */
function ownBookLine(objectId, object) {
  ownBookLines ??= new Map(Object.entries(OWN_BOOK_LINES).map(([name, line]) =>
    [locId(name), typeof line === "string" ? { text: line, except: [] } : line]));
  const own = ownBookLines.get(objectId);
  if (!own) return null;
  const at = object?.getLocation();
  const excepted = at && own.except.some(({ minX, minY, maxX, maxY }) =>
    at.getX() >= minX && at.getX() <= maxX && at.getY() >= minY && at.getY() <= maxY);
  return excepted ? null : own.text;
}

function searchBooks({ player, objectId, object }) {
  const own = ownBookLine(objectId, object);
  if (own) return void mesbox(player, own);
  const { Task, TaskManager, ChatType } = core;
  const line = BOOKS_NOTHING[Math.floor(Math.random() * BOOKS_NOTHING.length)];
  TaskManager.submit(new (class extends Task {
    constructor() { super(BOOKS_DELAY, player, false); }
    execute() {
      this.stop();
      if (!player.isRegistered()) return;
      player.getPacketSender().sendTypedMessage(ChatType.SPAM, BOOKS_SEARCHED);
      player.sendMessage(line);
    }
  })());
}

function searchBookShelf(event) {
  if (!BOOK_SHELVES.some((name) => locId(name) === event.objectId)) return false;
  searchBooks(event);
}

function searchChemistDesk({ objectId, player }) {
  if (objectId !== locId("fai_varrock_chemisty_desk")) return false;
  player.sendMessage(CHEMIST_DESK_FORMULAE);
}

function searchChemistShelves({ objectId, player }) {
  if (objectId !== locId("fai_varrock_chemisty_shelves1") && objectId !== locId("fai_varrock_chemisty_shelves2")) return false;
  player.sendMessage(CHEMIST_SHELVES_LINE);
}

function searchFoodPot({ objectId, player }) {
  if (objectId !== locId("hg_barrel_clay01_food01_clue")) return false;
  player.sendMessage(FOOD_POT_LINE);
}

function searchSacks({ objectId, player }) {
  if (objectId !== locId("sacks")) return false;
  player.sendMessage(SACKS_NOTHING);
}

// The Digsite's sample bush (digsitebush at 3329,3420, rsprox 232/03228 ticks 663-673): Search
// answers "You search the bush...You find nothing of interest."; other bushes keep their own rules.
function searchBush({ objectId, player }) {
  if (objectId !== locId("digsitebush")) return false;
  player.sendMessage("You search the bush...You find nothing of interest.");
}

// The Elid (Sophanem dungeon) cupboards (elid_cupboard_open/_withrobes at 3420,2927-2930,
// rsprox 231/03018 ticks 83-90): Search answers "You search the cupboard but find nothing.";
// other cupboards (garlic, Vyvin's) keep their own handlers.
function searchCupboard({ objectId, player }) {
  if (objectId !== locId("elid_cupboard_open") && objectId !== locId("elid_cupboard_open_withrobes")) return false;
  player.sendMessage("You search the cupboard but find nothing.");
}

function searchApples({ player }) {
  player.sendMessage(NOT_YOUR_APPLES);
}

module.exports = {
  name: "ScenerySearch",
  description: "Searching haystacks and hay bales, which can hide a needle or prick you, plain crates, boxes, sacks, apple baskets, bookcases and book shelves, which hold nothing, crates that hold something (Armadyl's Eyrie, Land's End, Ape Atoll and others), Wydin's potato, cabbage and raw chicken crates in Port Sarim, which give one at a time, chicken coops, which give an egg on every search, and the Icyene Graveyard's mud mound, dug with a spade.",
  dependsOn: ["Quests"],
  register(api) {
    core = api.core;
    pluginApi = api;
    ProduceSearch = produceSearchClass(core.Task);
    ignoreInputWhenDue(api);
    api.onObjectInteraction("Haystack", { Search: searchHay });
    api.onObjectInteraction("Hay bale", { Search: searchHay });
    api.onObjectInteraction("Hay bales", { Search: searchHay });
    api.onObjectInteraction("Crate", { Search: searchCrate });
    api.onObjectInteraction("Crates", { Search: searchCrate });
    api.onObjectInteraction("Box", { Search: searchedNothing });
    api.onObjectInteraction("Boxes", { Search: searchedEmpty });
    api.onObjectInteraction("Mud mound", { Search: searchMudMound });
    api.onObjectInteraction("Coop", { Search: searchCoop });
    const fallback = { fallback: true };
    api.onObjectInteraction("Bookcase", { Search: searchBooks }, fallback);
    api.onObjectInteraction("Old Bookshelf", { Search: searchBooks }, fallback);
    api.onObjectInteraction("Shelf", { Search: searchBookShelf }, fallback);
    api.onObjectInteraction("Sacks", { Search: searchSacks }, fallback);
    api.onObjectInteraction("Apple basket", { Search: searchApples }, fallback);
    api.onObjectInteraction("Study desk", { Search: searchChemistDesk }, fallback);
    api.onObjectInteraction("Shelves", { Search: searchChemistShelves }, fallback);
    api.onObjectInteraction("Food pot", { Search: searchFoodPot }, fallback);
    api.onObjectInteraction("Bush", { Search: searchBush }, fallback);
    api.onObjectInteraction("Cupboard", { Search: searchCupboard }, fallback);
  },
};
