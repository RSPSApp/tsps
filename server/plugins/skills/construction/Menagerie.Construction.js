"use strict";

const { api, Animation, CacheDefinitions, ChatType, CountdownTask, HitDamage, HitMask, Location, PluginManager, MapObjects, Item, PlayerStatus, RegionManager, TaskManager, World } = require("./Core.Construction");
const Ids = require("./Ids.Construction");
const House = require("./House.Construction");
const Data = require("./Data.Construction");
const Menu = require("./Menu.Construction");
const PetForms = require("./PetForms.Construction");
const { examineItem } = require("../../../src/main/typescript/elvarg/game/content/ExaminePrice");

// The menagerie (rsprox captures, cache scripts 639-643): using a pet on menagerie furniture
// stores it; the pet house's View opens interface 211, whose list shows slot i of enum 985 when
// bit i of varps 864 / 1416 / 4718 is set, and a click takes the pet back. Toggle sets varbit
// 2013 (poh_menagerie_closed); stored pets roam the menagerie rooms while it is 0 and the house
// isn't in building mode, and the owner's Pick-up on one takes it back.
const MENAGERIE_INTERFACE = Ids.iface("poh_menagerie");
// The Pet list's Read (rsprox captures 2581, 2777, 2782, 2793 and 3121): script 2524 (-1, -1),
// poh_petlist (210) as the main modal, Examine (op10) on every list slot, then script 647 with
// one "Owned"/"Not owned" cell per slot of enum 985, each ending in "|". Owned is the
// insurance record (rec 2581's nine Owned slots are its nine pet_insurance bits); Examine
// sends the pet's examine whether it is owned or not.
const PET_LIST_INTERFACE = Ids.iface("poh_petlist");
const PET_LIST = 3;
const SCRIPT_MAINMODAL_OPEN = 2524;
const SCRIPT_PET_LIST = 647;
const OWNED = "<col=00ff00>Owned</col>";
const NOT_OWNED = "<col=ff0000>Not owned</col>";
const LIST = 7;
const ROAM_TOGGLE = 9;
const PET_ENUM = 985;
// Which pets are stored, from slot 0, 32 and 63 of the enum on.
const STORED_VARPS = [["prayer20", 0], ["menagerie_contents2", 32], ["menagerie_contents3", 63]].map(([name, first]) => [Ids.varp(name), first]);
const CLOSED_VARBIT = Ids.varbit("poh_menagerie_closed");
const STORED_ATTRIBUTE = "construction:menagerie";
const CLOSED_ATTRIBUTE = "construction:menagerie-closed";
const FORMS_ATTRIBUTE = "construction:menagerie-forms";
const MULTIFORM_ENUM_PARAM = 446;
const MENAGERIE_ROOMS = new Set(["MENAGERIE_INDOORS", "MENAGERIE_OUTDOORS"]);
const MENAGERIE_FURNITURE = /HOUSE$|HABITAT$|SCRATCHING_POST$|ARENA$|FEEDER$|PET_LIST$/;
const ARENA_FURNITURE = /ARENA$/;
// The two floor mats inside the ring. The ring walls are the other arena locs.
const ARENA_MAT = Ids.loc("poh_menagerie_combatring_mat");
// Arena (rsprox 2779, 2780 and 2781, rev 229): a pet used on a mat or the ring stands on that
// mat and sets the same pet-house bit as storing it (2779 ticks 407-408 and 429-431, K'ril
// varbit 4362). Pick-up clears the bit and returns the item (ticks 418 and 585). The next tick
// both face, speak and swing, then each pet acts on its own every 4-6 ticks. No hitsplat.
// Lines missing from the arena recordings are the Wiki pet transcripts' "Battling another pet
// in the arena" sections. A name with no special set uses the generic growls those transcripts
// give Olmlet, Heron, Phoenix and others. Arena pets stay on the mats and do not roam.
const ARENA_ATTRIBUTE = "construction:menagerie-arena";
// List children of the arena pets, in the same order as ARENA_ATTRIBUTE. Two extras can share
// an item id, so withdrawal and roaming use this slot rather than the first matching item.
const ARENA_SLOTS_ATTRIBUTE = "construction:menagerie-arena-slots";
const ARENA_SOUND_SUPREME = 1075;
const GENERIC_ARENA_LINES = ["*slap*", "Grrr!", "Grrrr!", "Grarrr!"];
// Both smoke-devil house NPCs are named Smoke Devil. poh_smoke_pet is the thermonuclear form.
const THERMONUCLEAR_SMOKE_DEVIL = Ids.npc("poh_smoke_pet");
const THERMONUCLEAR_SMOKE_LINES = ["Grrrr!", "Skrrr!", "Kssss!", "Hissss!", "*slap*"];
const ARENA_LINES = {
  "Abyssal orphan": ["*chitter*", "Krsss!", "Scscs!", "Sgss!"],
  "Abyssal protector": ["*chitter*", "Krsss!", "Scscs!", "Sgss!"],
  "Aggy": ["...", "...!"],
  "Akkhito": ["All will be ashes.", "Fight back, coward.", "From one prison, to another."],
  "Babi": ["Hand over all the bananas, and no one will get hurt."],
  "Baby Chinchompa": ["Squeee", "Squeak"],
  "Baron": ["Bleugh!", "Chomp!", "Grrrr!"],
  "Beef": ["moo moo moo.", "moo!", "moooooo."],
  "Bloodhound": ["Interesting!", "I will eliminate the impossible.", "Elementary!"],
  "Bran": ["I squish!", "You burn!"],
  "Broav": ["*squeal*", "*snuffle*"],
  "Chaos Elemental Jr.": ["Ssss!", "Glub glub!", "Swshh!", "Whhhhh!"],
  "Clockwork cat": ["*snap*", "Click!", "Click click!", "Whirrr!"],
  "Corporeal Critter": ["Blargle!", "Flarg!", "Rawrrr!"],
  "Corrupted Youngllef": ["Grrrrrr!", "Hoooooooooowl!"],
  "Dagannoth Prime Jr.": ["Grrrr!", "Hissss!", "Kssss!", "Skrrr!"],
  "Dagannoth Supreme Jr.": ["Grrrr!", "Skrrr!", "Kssss!", "Hissss!", "*slap*"],
  "Dom": ["Grrrrr!", "Extinction for you!", "If I could burrow, I'd end you."],
  "Elidinis' Guardian": ["*Brrrrrrr*", "Even a single one of her tears could grow an oasis.", "Her river flows within me."],
  "Fishbowl": ["?", "!", ":-#", ":-("],
  "Fox": ["Grrrr!", "Rowr!"],
  "General Graardor Jr.": ["*crunch*", "For Bandos!", "I eat your corpse!", "I grind your bones!", "You die, puny foe!"],
  "Giant Squirrel": ["Face my squirrely wrath!.", "Give me your nuts!", "Hide your nuts!"],
  "Gull": ["Chirp!", "Chirp chirp!"],
  "Gulliver": ["Caw!", "Ca-caw!"],
  "Hellpuppy": ["Rawr", "Wooooof", "Grrrrrr!"],
  "Herbi": ["Oink!", "THEY CALL ME MR. PIIIG!", "I'll show you a bacon salad!"],
  "Huberte": ["Caw!", "Hiss!"],
  "Humphrey Dumphrey": ["..."],
  "Jal-Nib-Rek": ["Kl-NibNib!", "Nib Jal!"],
  "JalRek-Jad": ["KlMej-Hej!", "KlJad-Rek"],
  "K'ril Tsutsaroth Jr.": ["Cower before my evil might!", "Zamorak will show you no mercy!", "For Zamorak!", "*slap*"],
  "Kephriti": ["...", "Bzzzzz!"],
  "Kraken": ["*splash*", "Glug glug glug!", "Slosh!", "Splishy splishy!"],
  "Kree'arra Jr.": ["Armadyl's law rules!", "The bird's the word!", "For Armadyl!", "SQUAWK!"],
  "Lil' Bloat": ["Brrrrr!", "Hrrrrrnnngh!", "Hungry...."],
  "Lil' Creator": ["Feel the power of creation!", "I will crush you into the dirt!", "You will be created anew!"],
  "Lil' Destructor": ["Face destruction!", "I will destroy you!", "Meet your destruction!"],
  "Lil' Maiden": ["You'll suffer a terrible fate!", "You will never leave THIS Theatre again."],
  "Lil' Zik": ["I'll get you!", "This is the end of you!", "Today, you die in THIS Theatre."],
  "Little Nightmare": ["Face me!", "Face your nightmare!", "There are no sweet dreams here!"],
  "Maggot marquess": ["Reeeeeeeeeeee!", "Bleugh.", "Ree!"],
  "Mayor of Catherby": ["?", "!", ":-#", ":-("],
  "Moxi": ["Euat!", "Ami!"],
  "Mr McGroot": ["Baaah!", "Bwaah!", "Baaah!?!"],
  "Muphin": ["Bleugh!", "Hisssss!", "Sssssssss!"],
  "Nexling": ["Fill my soul with smoke!", "Darken my shadow!", "Flood my lungs with blood!", "Infuse me with the power of ice!"],
  "Pet rock": ["?", "!", ":-#", ":-("],
  "Pheasant": ["Bwak!", "Bwaak bwak!", "*Peck*"],
  "Quetzin": ["Eeeep!", "*Whistle*"],
  "Ric": ["I squish!", "You freeze!"],
  "Rift guardian": ["Feel my wrath!", "Get out of my altar!", "Feel the power of my rift!", "I'll convert your very essence into runes."],
  "Rocky": ["Get robbed mate.", "Watch your pockets!", "Watch out! Rocky coming at ya!"],
  "Skotos": ["Darkness take ye.", "Rest in darkness.", "Let the darkness come forth."],
  "Smol Heredit": ["Gah", "Ha!", "Hng!"],
  "Smolcano": ["Eat stone!", "Bow down to me.", "Let the pain run through you."],
  "Snakeling": ["*slither*", "Hisssss!", "Specs!", "Sssssssss!"],
  "Soup": ["Oww!", "Ow ow! Owwww!"],
  "Spooky chair": ["?", "!", ":-#", ":-("],
  "Tangleroot": ["Grrrr", "Tangleeeee!", "I am Tangleroot!"],
  "Tiny Tempor": ["Blub blub blub!", "Splish, splash!", "Stay hydrated adventurer, or else..."],
  "Tumeken's Guardian": ["*Brrrrrrr*", "Even the tiniest grain of sand is illuminated by his light.", "His light still burns within me."],
  "TzRek-Jad": ["KlMej-Hej!", "KlJad-Rek"],
  "TzRek-Zuk": ["Kal-Zuk!", "Zukkkkkk!"],
  "Vorki": ["Grrrr!", "Bleugh!", "Rawrrr!"],
  "Yami": ["I could incinerate you if I wanted.", "I'm holding back because this house is actually habitable."],
  "Youngllef": ["Grrrrrr!", "Hoooooooooowl!"],
  "Zebo": ["I will devour you!", "Where food?"],
  "Zilyana Jr.": ["*slap*", "Evildoers get ragged!", "Find the godsword!", "For Saradomin!", "My faith pwns your faith!"],
};
// 2781: with roaming off, a pet used on the arena is refused and the item stays.
const ARENA_ROAM_CLOSED = "You can't spawn pets unless they're permitted to roam the house.";
// The desert habitat's cactus (rsprox capture 2792 ticks 768-890; Wiki: Desert habitat): Touch
// faces it and plays human_pickuptable, and the tick after says "That was unwise." (spam) and
// hits for 2. A touch takes those two ticks, so held clicks touch every other tick.
const CACTUS = Ids.loc("poh_menagerie_habitat_feature_3");
// 2792: every touch sends human_pickuptable with delay 15.
const TOUCH_ANIMATION = new Animation(Ids.seq("human_pickuptable"), 15);
const CACTUS_DAMAGE = 2;
const TOUCH_CYCLES = 2;
/** Player -> the world cycle their next Touch is accepted on (2792: every other tick). */
const nextTouch = new WeakMap();
/** The cactus's own queued hits, capped as they land (`combat:damage-apply`). */
const stings = new WeakSet();
// 2779 ticks 1013-1045: Dagannoth Supreme Jr. walked from (2041, 5701) to (2047, 5697), six
// tiles from its spawn, before the house view shifted. The room edge may hide a larger radius.
const ROAM_RADIUS = 6;
const MAX_ROAMING = 20;
// Extras (pet rocks, cats, dogs, fishbowls, ...): script 641 draws enum 985's slots, then every
// obj in inventory poh_menagerie_pets (517) as the next list children, so list child
// `enum size + inv slot` is that inventory slot. rsprox captures 2779 and 2782 (rev 229): using
// the pet rock on an oak house takes it that tick with no message (2779 tick 1019, 2782 tick 27)
// and its poh_rock starts roaming; View sends the inventory in
// full before opening interface 211; taking it back empties its slot (2779 tick 2090, child 63
// after the 63 enum slots of that revision). A pet house holds its tier's limit, extras
// included (2779 tick 1050: supreme, K'ril and the rock filled an oak house, so the chompy
// chick got "The pet house is full. Only 3 creatures can live in this kind of pet house.");
// the nature house holds every unique pet and 12 extras (Wiki: Menagerie).
const EXTRAS = require("./data/menagerie-extras.json");
const EXTRAS_INVENTORY = CacheDefinitions.getInventoryId("poh_menagerie_pets");
const EXTRA_NPC_BY_ITEM = new Map(Object.entries(EXTRAS.pets).map(([obj, npc]) => [Ids.obj(obj), Ids.npc(npc)]));
const KITTENS = new Set(EXTRAS.kittens.map(Ids.obj));
const EXTRAS_ATTRIBUTE = "construction:menagerie-extras";

let petsBySlot = null;
/** house -> Map(npc -> slot) */
const roaming = new WeakMap();
/** house -> [{ npc, itemId, swingIn }] currently in the arena, at most two. */
const arena = new WeakMap();
const arenaFighting = new WeakSet();
/** house -> Map(itemId -> mat the pet was put on). A reload has no click, so it fills a free mat. */
const arenaMats = new WeakMap();
const pending = new WeakMap();

/** Slot -> { itemId, npcId } from the cache enum and the Pets plugin's definitions. */
function pets() {
  if (petsBySlot) return petsBySlot;
  const request = { pets: [] };
  api.emitCustomEvent("pets:definitions", request);
  const npcByItem = new Map(request.pets.map(pet => [pet.itemId, pet.houseNpcId ?? pet.petId]));
  petsBySlot = new Map([...CacheDefinitions.getEnumValues(PET_ENUM)].map(([slot, itemId]) => {
    const forms = new Map(request.pets.filter(pet => pet.familyItemId === itemId)
      .map(pet => [pet.itemId, {itemId: pet.itemId, npcId: pet.houseNpcId ?? pet.petId}]));
    const enumId = CacheDefinitions.getItem(itemId).params?.get(MULTIFORM_ENUM_PARAM);
    const formVarbit = PetForms.varbitForEnum(enumId);
    return [slot, { itemId, npcId: npcByItem.get(itemId) ?? -1, forms, enumId, formVarbit }];
  }));
  return petsBySlot;
}

function slotOf(itemId) {
  for (const [slot, pet] of pets()) if (pet.itemId === itemId || pet.forms.has(itemId)) return slot;
  return -1;
}

function stored(player) {
  return new Set(player.getAttribute(STORED_ATTRIBUTE) ?? []);
}

function arenaItems(player) {
  const saved = player.getAttribute(ARENA_ATTRIBUTE);
  return Array.isArray(saved) ? saved.filter(id => Number.isInteger(id)).slice(0, 2) : [];
}

/** The first list child after enum 985's slots: where script 641 starts drawing the extras. */
function extrasBase() {
  return Math.max(...pets().keys()) + 1;
}

/** The extras inventory as stored: item ids by slot, null where empty. */
function extras(player) {
  const saved = player.getAttribute(EXTRAS_ATTRIBUTE);
  return Array.from({length: EXTRAS.capacity}, (_, slot) => (Array.isArray(saved) && EXTRA_NPC_BY_ITEM.has(saved[slot]) ? saved[slot] : null));
}

function extrasCount(player) {
  return extras(player).filter(id => id !== null).length;
}

/** Every stored pet by its list child: enum slots for the unique pets, then the extras. */
function held(player) {
  const base = extrasBase();
  return new Set([...stored(player), ...extras(player).flatMap((id, slot) => (id === null ? [] : [base + slot]))]);
}

function savedArenaSlots(player) {
  const saved = player.getAttribute(ARENA_SLOTS_ATTRIBUTE);
  return Array.isArray(saved) ? saved : [];
}

/**
 * List child of each arena pet, in arena order. A saved slot stays put while it still holds
 * that pet. An older save with no slot claims an unclaimed matching list entry.
 */
function bindArenaSlots(player) {
  const items = arenaItems(player);
  const saved = savedArenaSlots(player);
  const claimed = new Set();
  const bound = items.map((itemId, index) => {
    const slot = saved[index];
    if (Number.isInteger(slot) && storedPet(player, slot)?.itemId === itemId && !claimed.has(slot)) {
      claimed.add(slot);
      return slot;
    }
    return -1;
  });
  const base = extrasBase();
  const kept = extras(player);
  for (let index = 0; index < items.length; index++) {
    if (bound[index] >= 0) continue;
    const itemId = items[index];
    const unique = slotOf(itemId);
    if (unique >= 0) {
      bound[index] = unique;
      claimed.add(unique);
      continue;
    }
    const extra = kept.findIndex((id, slot) => id === itemId && !claimed.has(base + slot));
    if (extra < 0) continue;
    bound[index] = base + extra;
    claimed.add(base + extra);
  }
  if (bound.length !== saved.length || bound.some((slot, index) => slot !== saved[index])) {
    player.setAttribute(ARENA_SLOTS_ATTRIBUTE, bound);
  }
  return bound;
}

/** List children whose pets are on the arena mats, so they stay out of the roaming spawn. */
function arenaSlots(player) {
  return new Set(bindArenaSlots(player).filter(slot => slot >= 0));
}

/** Records an arena pet on the pet-house list and returns that list child. */
function rememberArenaPet(player, itemId) {
  const slot = slotOf(itemId);
  if (slot >= 0) {
    const slots = stored(player);
    slots.add(slot);
    player.setAttribute(STORED_ATTRIBUTE, [...slots]);
    player.setAttribute(FORMS_ATTRIBUTE, {...(player.getAttribute(FORMS_ATTRIBUTE) ?? {}), [slot]: itemId});
    return slot;
  }
  const kept = extras(player);
  const free = kept.indexOf(null);
  if (free < 0) return -1;
  kept[free] = itemId;
  player.setAttribute(EXTRAS_ATTRIBUTE, kept);
  return extrasBase() + free;
}

/** An older arena save lists a pet that was never recorded. Give each unbound pet its own slot. */
function ensureArenaListed(player) {
  const items = arenaItems(player);
  const bound = bindArenaSlots(player);
  let changed = false;
  for (let index = 0; index < items.length; index++) {
    if (bound[index] >= 0 && storedPet(player, bound[index])?.itemId === items[index]) continue;
    bound[index] = rememberArenaPet(player, items[index]);
    changed = true;
  }
  if (changed) player.setAttribute(ARENA_SLOTS_ATTRIBUTE, bound);
}

/** Clears one list child. Extras after it keep their slots. */
function clearListSlot(player, slot) {
  const base = extrasBase();
  if (slot >= base) {
    const kept = extras(player);
    kept[slot - base] = null;
    player.setAttribute(EXTRAS_ATTRIBUTE, kept);
    return;
  }
  const slots = stored(player);
  slots.delete(slot);
  player.setAttribute(STORED_ATTRIBUTE, [...slots]);
  const forms = {...(player.getAttribute(FORMS_ATTRIBUTE) ?? {})};
  delete forms[slot];
  player.setAttribute(FORMS_ATTRIBUTE, forms);
}

/** Drops one arena occupant and keeps the remaining list slots aligned with their item ids. */
function dropArenaIndex(player, index) {
  const items = arenaItems(player);
  const slots = bindArenaSlots(player);
  if (index < 0 || index >= items.length) return null;
  const [itemId] = items.splice(index, 1);
  slots.splice(index, 1);
  player.setAttribute(ARENA_ATTRIBUTE, items);
  player.setAttribute(ARENA_SLOTS_ATTRIBUTE, slots);
  return itemId;
}

function houseNpcForItem(player, itemId) {
  const slot = slotOf(itemId);
  if (slot >= 0) {
    const pet = pets().get(slot);
    return chosenForm(player, pet?.forms.get(itemId) ?? pet)?.npcId ?? -1;
  }
  return EXTRA_NPC_BY_ITEM.get(itemId) ?? -1;
}

/**
 * Why a pet house can't be removed while pets are stored, or null (rsprox.net 2779 tick 1122, 2793 tick 94; rev 229).
 * As for the room, a message box before any question.
 */
function furnitureRemovalProblem(player, furniture) {
  if (!player || !(furniture.buildableKey in EXTRAS.houseLimits) || held(player).size === 0) return null;
  return Menu.messageBox("You can't remove the pet house while there are pets in it.");
}

function arenaFurnitureRemovalProblem(player, furniture) {
  if (!player || !ARENA_FURNITURE.test(furniture.buildableKey) || arenaItems(player).length === 0) return null;
  return Menu.messageBox("You can't remove the arena while there are pets in it.");
}

/** Why a menagerie can't be removed while pets are stored, or null (rsprox.net 2793 tick 62). */
function roomRemovalProblem(player, room) {
  if (!player || !MENAGERIE_ROOMS.has(room.roomKey)) return null;
  if (held(player).size === 0 && arenaItems(player).length === 0) return null;
  return Menu.messageBox("You must remove all pets from the room before removing the room itself.");
}

function storedPet(player, slot) {
  const base = extrasBase();
  if (slot >= base) {
    const itemId = extras(player)[slot - base] ?? null;
    return itemId === null ? undefined : {itemId, npcId: EXTRA_NPC_BY_ITEM.get(itemId) ?? -1};
  }
  const pet = pets().get(slot);
  return chosenForm(player, pet?.forms.get(player.getAttribute(FORMS_ATTRIBUTE)?.[slot]) ?? pet);
}

/** Forms that Metamorphosis changes share their item: the Pets plugin knows which one the player left it in. */
function chosenForm(player, pet) {
  if (!pet) return pet;
  const request = { player, itemId: pet.itemId, npcId: pet.npcId };
  api.emitCustomEvent("pets:house-npc", request);
  return { ...pet, npcId: request.npcId };
}

/** Sends the extras inventory, owned by interface 211 so closing it stops the transmit. */
function sendExtras(player) {
  player.getPacketSender().sendInventory(EXTRAS_INVENTORY, EXTRAS.capacity,
    extras(player).map(id => (id === null ? null : {id, amount: 1})), MENAGERIE_INTERFACE);
}

/**
 * The list enum's index for a form that keeps the pet's item. The cache names that icon's obj as it names
 * the form's NPC (molepet_naked, poh_mole_pet_naked); TzRek-Zuk's two share only the display name.
 */
function sharedFormIcon(icons, npcId) {
  const plain = name => name?.replace(/^poh_|menagerie_|_/g, "");
  const npcName = plain(CacheDefinitions.getNpcNames().get(npcId));
  const named = icons.find(([, id]) => plain(CacheDefinitions.getObjNames().get(id)) === npcName);
  if (named) return named[0];
  const title = CacheDefinitions.getNpc(npcId)?.name;
  const titled = icons.filter(([, id]) => CacheDefinitions.getItem(id)?.name === title);
  return titled.length === 1 ? titled[0][0] : undefined;
}

function sendStored(player) {
  const slots = stored(player);
  for (const [varp, first] of STORED_VARPS) {
    let value = 0;
    for (let bit = 0; bit < 32; bit++) if (slots.has(first + bit)) value |= 1 << bit;
    player.getPacketSender().sendConfig(varp, value);
  }
  player.getPacketSender().sendVarbit(CLOSED_VARBIT, player.getAttribute(CLOSED_ATTRIBUTE) ? 1 : 0);
  for (const [slot, pet] of pets()) {
    if (!Number.isInteger(pet.enumId) || !Number.isInteger(pet.formVarbit)) continue;
    const {itemId, npcId} = storedPet(player, slot);
    const icons = [...CacheDefinitions.getEnumValues(pet.enumId)];
    const form = pet.forms.size ? icons.find(([, id]) => id === itemId)?.[0] : sharedFormIcon(icons, npcId);
    player.getPacketSender().sendVarbit(pet.formVarbit, form ?? 0);
  }
  if (player.getInterfaceId() === MENAGERIE_INTERFACE) {
    sendExtras(player);
    // Script641 creates children by enum slot, then one per extras slot; script2266's onOp is
    // only cosmetic. 2779/2782 (rev 229, 63 enum slots) send OP1 and OP10 on 0-75: enum size + 12.
    player.getPacketSender().sendInterfaceFlagsRange((MENAGERIE_INTERFACE << 16) | LIST, 0, extrasBase() + EXTRAS.capacity, (1 << 1) | (1 << 10));
  }
}

function inMenagerie(event) {
  const house = House.houseFor(event.player);
  const furniture = house?.getFurnitureAt(event.location, event.objectId, event.object?.getType() ?? 10);
  const room = furniture && house.getRoom(house.getRoomPositionAt(event.location));
  return room && MENAGERIE_ROOMS.has(room.roomKey) && MENAGERIE_FURNITURE.test(furniture.buildableKey) ? house : null;
}

function inArena(event) {
  const house = House.houseFor(event.player);
  const at = event.location;
  if (!house || !at) return null;
  const room = house.getRoom(house.getRoomPositionAt(at));
  if (!room || !MENAGERIE_ROOMS.has(room.roomKey)) return null;
  // The mats and the far ring tiles are arena locs, but the furniture origin is only one tile.
  // 2780 tick 22 uses a pet on mat 26866 at the mat's own tile.
  const arenaIds = new Set();
  for (const {furniture, room: built} of house.furnitureEntries()) {
    if (!MENAGERIE_ROOMS.has(built.roomKey) || !ARENA_FURNITURE.test(furniture.buildableKey)) continue;
    for (const id of Data.BUILDABLE_BY_KEY.get(furniture.buildableKey)?.objectIds ?? []) arenaIds.add(id);
  }
  if (!arenaIds.has(event.objectId)) return null;
  const standing = house.furnitureObjects.some(object => object.getId() === event.objectId
    && object.getLocation().getX() === at.x && object.getLocation().getY() === at.y && object.getLocation().getZ() === at.z);
  return standing ? house : null;
}

function view(event) {
  if (!inMenagerie(event)) return false;
  // 2779/2782: the extras inventory goes out in full before the interface opens.
  sendExtras(event.player);
  event.player.getPacketSender().sendInterface(MENAGERIE_INTERFACE);
  sendStored(event.player);
  return true;
}

/**
 * How many pets the house's best pet house holds, or null for no limit on unique pets (the
 * nature house). -1 when no pet house is built.
 */
function houseLimit(house) {
  let best = -1;
  for (const {furniture, room} of house.furnitureEntries()) {
    if (!MENAGERIE_ROOMS.has(room.roomKey) || !(furniture.buildableKey in EXTRAS.houseLimits)) continue;
    const limit = EXTRAS.houseLimits[furniture.buildableKey];
    if (limit === null) return null;
    best = Math.max(best, limit);
  }
  return best;
}

/** Why the pet can't move in, or null when there's room. */
function refusal(player, house, extra) {
  const limit = houseLimit(house);
  // rsprox capture 2777 (rev 229) ticks 3172-3173: a pet used on the arena with no pet house built.
  if (limit === -1) return "There does not appear to be a pet house to store pets in this house.";
  if (limit === null) {
    // Ours: the Wiki gives the nature house's 12 extras but no message for a 13th.
    return extra && extrasCount(player) >= EXTRAS.capacity ? `Your menagerie can't hold more than ${EXTRAS.capacity} of those pets.` : null;
  }
  if (stored(player).size + extrasCount(player) >= limit) {
    return `The pet house is full. Only ${limit} creatures can live in this kind of pet house.`;
  }
  return null;
}

/**
 * The cactus's Touch: the pick-up animation, then the sting a tick later. 2792 (ticks 868-871,
 * 995-998) sends Touch every tick but the server takes one every other tick, so the next touch
 * waits two cycles from this one, past the sting's own tick.
 */
function touchCactus(event) {
  if (event.objectId !== CACTUS) return false;
  const player = event.player;
  const cycle = World.getProcessCycle(), wait = (nextTouch.get(player) ?? cycle) - cycle;
  if (wait > 0 && wait <= TOUCH_CYCLES) return true;
  nextTouch.set(player, cycle + TOUCH_CYCLES);
  player.performAnimation(TOUCH_ANIMATION);
  TaskManager.submit(new CountdownTask(player, 1, () => {
    if (!player.isRegistered()) return;
    player.getPacketSender().sendTypedMessage(ChatType.SPAM, "That was unwise.");
    const hit = new HitDamage(CACTUS_DAMAGE, HitMask.RED);
    stings.add(hit);
    player.getCombat().getHitQueue().addPendingDamage([hit]);
  }));
  return true;
}

/**
 * It never kills: 2792's touches at 1 hitpoint (ticks 993-998) each hit a blue 0. Capped as it
 * lands, after any hit queued before it (poison), so the two together can't kill either. Ours:
 * at 2 hitpoints it takes 1 (no recording at 2).
 */
function capSting({ target, hit }) {
  if (!stings.delete(hit)) return;
  hit.setDamage(Math.max(0, Math.min(hit.getDamage(), target.getHitpoints() - 1)));
}

function owns(player, itemId) {
  const request = {player, itemId, owns: false};
  api.emitCustomEvent("pets:owns", request);
  return request.owns === true;
}

function readPetList(event) {
  if (!inMenagerie(event)) return false;
  const player = event.player;
  const last = Math.max(...pets().keys());
  const cells = [];
  for (let slot = 0; slot <= last; slot++) {
    const pet = pets().get(slot);
    cells.push(pet && owns(player, pet.itemId) ? OWNED : NOT_OWNED);
  }
  const sender = player.getPacketSender();
  sender.sendInterfaceScript(SCRIPT_MAINMODAL_OPEN, [-1, -1]);
  sender.sendInterface(PET_LIST_INTERFACE);
  sender.sendInterfaceFlagsRange((PET_LIST_INTERFACE << 16) | PET_LIST, 0, last, 1 << 10);
  sender.sendInterfaceScript(SCRIPT_PET_LIST, [cells.map(cell => cell + "|").join("")]);
  return true;
}

function petListClick(event) {
  const player = event.player;
  if (event.childId !== PET_LIST || (event.opId ?? event.action) !== 10 ||
      player.getInterfaceId() !== PET_LIST_INTERFACE ||
      !player.getPacketSender().isSubInterfaceOpen(PET_LIST_INTERFACE)) return;
  const pet = pets().get(event.slot);
  if (pet) examineItem(player, pet.itemId, 1);
}

function storePet(event) {
  const slot = slotOf(event.itemId);
  const extra = slot < 0 && EXTRA_NPC_BY_ITEM.has(event.itemId);
  const kitten = KITTENS.has(event.itemId);
  const house = (slot >= 0 || extra || kitten) && inMenagerie(event);
  if (!house) return;
  if (inArena(event)) return;
  event.handled = true;
  const player = event.player;
  if (house.owner !== player) return player.sendMessage("You can only keep pets in your own menagerie.");
  if (house.buildingMode) return player.sendMessage("You can't spawn pets unless they're permitted to roam the house, which they can't do in building mode.");
  // 2779 ticks 911 and 987: a kitten is turned away.
  if (kitten) return player.sendMessage("Kittens need more personal care and attention than the pet house can provide.");
  const context = {player, house, slot, extra, event, origin: player.getLocation().clone()};
  pending.set(player, context);
  storeNow(context);
}

function safe(context) {
  const {player, house, origin} = context;
  return player.isRegistered() && player.getHitpoints() > 0 && player.getStatus() === PlayerStatus.NONE && !house.buildingMode &&
    house.owner === player && House.houseFor(player) === house &&
    player.getLocation().equals(origin) && !player.isNeedsPlacement() &&
    !player.isTeleportingReturn() && !player.getForceMovement();
}

function storeNow(context) {
  const {player, house, slot, extra, event} = context;
  if (pending.get(player) !== context || !safe(context) || player.busy()) return;
  const inventory = player.getInventory();
  if (inventory.getItems()[event.itemSlot] !== event.item || event.item.getId() !== event.itemId ||
      event.item.getAmount() < 1 || inMenagerie(event) !== house ||
      !MapObjects.stillStands(player, event.objectId, event.object.getLocation(), event.object)) return;
  const pin = {player, feature: "poh-menagerie", resume: () => storeNow(context)};
  api.emitCustomEvent("bank-pin:guard", pin);
  if (pin.locked || pending.get(player) !== context || !safe(context)) return;
  pending.delete(player);
  const slots = stored(player);
  if (!extra && slots.has(slot)) return player.sendMessage("You already have that pet in your menagerie.");
  const full = refusal(player, house, extra);
  if (full) return player.sendMessage(full);
  if (extra) {
    const kept = extras(player), free = kept.indexOf(null);
    inventory.deletedItem(new Item(event.itemId, 1), event.itemSlot, true);
    kept[free] = event.itemId;
    player.setAttribute(EXTRAS_ATTRIBUTE, kept);
    sendStored(player);
    refreshPets(house);
    return;
  }
  inventory.deletedItem(new Item(event.itemId, 1), event.itemSlot, true);
  player.setAttribute(FORMS_ATTRIBUTE, {...player.getAttribute(FORMS_ATTRIBUTE), [slot]: event.itemId});
  slots.add(slot);
  player.setAttribute(STORED_ATTRIBUTE, [...slots]);
  sendStored(player);
  refreshPets(house);
}

function interfaceClick(event) {
  if (event.groupId === PET_LIST_INTERFACE) {
    event.handled = true;
    return petListClick(event);
  }
  if (event.groupId !== MENAGERIE_INTERFACE) return;
  const player = event.player;
  const house = House.houseFor(player);
  if (!house || house.owner !== player) return;
  event.handled = true;
  if (!player.isRegistered() || player.getHitpoints() <= 0 || house.buildingMode ||
      player.getInterfaceId() !== MENAGERIE_INTERFACE ||
      !player.getPacketSender().isSubInterfaceOpen(MENAGERIE_INTERFACE)) return;
  if (event.childId === ROAM_TOGGLE) {
    if ((event.opId ?? event.action ?? 1) !== 1) return;
    player.setAttribute(CLOSED_ATTRIBUTE, !player.getAttribute(CLOSED_ATTRIBUTE));
    sendStored(player);
    refreshPets(house);
    return;
  }
  const slot = event.slot;
  const slots = held(player);
  if (event.childId === LIST && slots.has(slot) && (event.opId ?? event.action) === 10) {
    examineItem(player, storedPet(player, slot).itemId, 1);
    return;
  }
  if (event.childId !== LIST || !slots.has(slot) || (event.opId ?? event.action ?? 1) > 1) return;
  const context = {player, house, slot, itemId: storedPet(player, slot).itemId, origin: player.getLocation().clone()};
  pending.set(player, context);
  withdrawNow(context);
}

function resumeWithdrawal(context) {
  const {player} = context;
  if (pending.get(player) !== context || !safe(context) || player.busy()) return;
  player.getPacketSender().sendInterface(MENAGERIE_INTERFACE);
  sendStored(player);
  withdrawNow(context);
}

function withdrawNow(context) {
  const {player, house, slot, itemId} = context;
  if (pending.get(player) !== context || !safe(context) || !held(player).has(slot) ||
      storedPet(player, slot).itemId !== itemId || player.getInterfaceId() !== MENAGERIE_INTERFACE ||
      !player.getPacketSender().isSubInterfaceOpen(MENAGERIE_INTERFACE)) return;
  const pin = {player, feature: "poh-menagerie", resume: () => resumeWithdrawal(context)};
  api.emitCustomEvent("bank-pin:guard", pin);
  if (pin.locked || pending.get(player) !== context || !safe(context)) return;
  pending.delete(player);
  takeBack(player, house, slot);
}

/** Moves a stored pet back to the owner's backpack, clearing its slot and form varbit. */
function takeBack(player, house, slot, npc = null) {
  if (player.getInventory().getFreeSlots() === 0) {
    player.sendMessage("You don't have enough inventory space.");
    return false;
  }
  const itemId = storedPet(player, slot).itemId;
  player.getInventory().adds(itemId, 1);
  // Decide this before the slot is cleared: a later extra of the same item is a different pet.
  const arenaIndex = bindArenaSlots(player).indexOf(slot);
  // 2779 tick 2090: the slot empties; the extras after it keep their slots.
  clearListSlot(player, slot);
  // A list click on an arena pet takes that pet off its mat.
  if (arenaIndex >= 0) {
    dropArenaIndex(player, arenaIndex);
    const entry = (arena.get(house) ?? []).find(current => current.itemId === itemId);
    if (entry) despawnArena(house, entry.npc);
  }
  // Only this pet goes; the rest keep roaming where they are.
  npc ??= [...(roaming.get(house) ?? [])].find(([, roamingSlot]) => roamingSlot === slot)?.[0];
  if (npc) despawn(house, npc);
  sendStored(player);
  refreshPets(house);
  return true;
}

function despawn(house, npc) {
  roaming.get(house)?.delete(npc);
  if (!npc.isRegistered()) return;
  house.leave(npc, false);
  PluginManager.removeNpc(npc);
}

/**
 * Pick-up on a pet roaming the menagerie takes it straight back, as the pet list's Take does
 * (rsprox captures 2779-2784, rev 229: the NPC goes, the item arrives and the pet's menagerie
 * varbits clear on the tick the owner reaches it; no animation or sound). Runs ahead of the
 * Pets plugin's follower Pick-up, which refuses NPCs that aren't the player's follower.
 */
function pickUp(event) {
  const {player, npc} = event;
  const house = npc && House.houseFor(player);
  if (!house || event.definition?.getActions?.()?.[event.clickType - 1] !== "Pick-up") return;
  const arenaPet = (arena.get(house) ?? []).find(entry => entry.npc === npc);
  if (arenaPet) {
    event.handled = true;
    if (house.owner !== player) return;
    const context = {player, house, npc, itemId: arenaPet.itemId, arena: true, origin: player.getLocation().clone()};
    pending.set(player, context);
    pickUpArenaNow(context);
    return;
  }
  const slot = roaming.get(house)?.get(npc);
  if (slot === undefined) return;
  event.handled = true;
  // Ours: a guest's Pick-up does nothing; no recording shows a guest trying.
  if (house.owner !== player) return;
  const context = {player, house, slot, npc, itemId: storedPet(player, slot).itemId, origin: player.getLocation().clone()};
  pending.set(player, context);
  pickUpNow(context);
}

function pickUpArenaNow(context) {
  const {player, house, npc, itemId} = context;
  if (pending.get(player) !== context || !safe(context) || player.busy() || !npc.isRegistered() ||
      !(arena.get(house) ?? []).some(entry => entry.npc === npc && entry.itemId === itemId)) return;
  const pin = {player, feature: "poh-menagerie", resume: () => pickUpArenaNow(context)};
  api.emitCustomEvent("bank-pin:guard", pin);
  if (pin.locked || pending.get(player) !== context || !safe(context)) return;
  pending.delete(player);
  if (player.getInventory().getFreeSlots() === 0) {
    player.sendMessage("You don't have enough inventory space.");
    return;
  }
  player.getInventory().adds(itemId, 1);
  const arenaIndex = arenaItems(player).indexOf(itemId);
  const listSlot = bindArenaSlots(player)[arenaIndex];
  dropArenaIndex(player, arenaIndex);
  if (Number.isInteger(listSlot) && listSlot >= 0) clearListSlot(player, listSlot);
  despawnArena(house, npc);
  sendStored(player);
  refreshPets(house);
}

function pickUpNow(context) {
  const {player, house, slot, npc, itemId} = context;
  if (pending.get(player) !== context || !safe(context) || player.busy() || !held(player).has(slot) ||
      storedPet(player, slot).itemId !== itemId || !npc.isRegistered() || roaming.get(house)?.get(npc) !== slot) return;
  const pin = {player, feature: "poh-menagerie", resume: () => pickUpNow(context)};
  api.emitCustomEvent("bank-pin:guard", pin);
  if (pin.locked || pending.get(player) !== context || !safe(context)) return;
  pending.delete(player);
  // The Fremennik Diary's pet rock task: picking the roaming rock up off the menagerie floor.
  if (takeBack(player, house, slot, npc)) api.emitCustomEvent("construction:menagerie-pet-picked-up", {player, house, itemId});
}

function clearPending({player}) { pending.delete(player); }

/**
 * Instance.rebuild: stored pets roam the menagerie rooms while the owner lets them. Only what
 * changed is touched: pets no longer wanted leave, newly wanted ones spawn, the rest stay put.
 */
function refreshPets(house) {
  const out = roaming.get(house) ?? new Map();
  roaming.set(house, out);
  const owner = house.owner;
  if (owner) {
    ensureArenaListed(owner);
    sendStored(owner);
  }
  const onArena = owner ? arenaSlots(owner) : new Set();
  const roamingSlots = owner ? [...held(owner)].filter(slot => !onArena.has(slot)) : [];
  const wanted = new Set(owner && !house.buildingMode && !owner.getAttribute(CLOSED_ATTRIBUTE) ? roamingSlots.slice(0, MAX_ROAMING) : []);
  for (const [npc, slot] of [...out]) {
    if (npc.isRegistered() && wanted.has(slot) && npc.getId() === storedPet(owner, slot)?.npcId) continue;
    out.delete(npc);
    if (npc.isRegistered()) { house.leave(npc, false); PluginManager.removeNpc(npc); }
  }
  const present = new Set(out.values());
  const missing = [...wanted].filter(slot => !present.has(slot));
  // Arena pets are not roaming pets. A reload with nothing new to roam still has to put them back.
  if (!missing.length) { refreshArena(house); return; }
  // 2779: a stored pet starts roaming on an open menagerie tile, including room edges, not on furniture.
  const tiles = roamTiles(house);
  if (!tiles.length) { refreshArena(house); return; }
  for (const slot of missing) {
    const pet = storedPet(owner, slot);
    if (!pet || pet.npcId < 0) continue;
    const at = tiles[Math.floor(Math.random() * tiles.length)];
    const npc = PluginManager.spawnNpc({ id: pet.npcId, x: at.getX(), y: at.getY(), z: at.getZ(), wanderRadius: ROAM_RADIUS });
    if (!npc) continue;
    npc.__skipDefaultRespawn = true;
    house.enter(npc);
    out.set(npc, slot);
  }
  refreshArena(house);
}

/** Open tiles of the menagerie rooms. 2779 spawns roaming pets on these, including the edges. */
function roamTiles(house) {
  const tiles = [];
  for (let plane = 0; plane < 4; plane++) for (let x = 0; x < house.gridSize; x++) for (let y = 0; y < house.gridSize; y++) {
    const room = house.getRoom({ x, y, plane });
    if (!room || !MENAGERIE_ROOMS.has(room.roomKey)) continue;
    const corner = house.roomCorner({ x, y, plane });
    for (let dx = 0; dx < 8; dx++) for (let dy = 0; dy < 8; dy++) {
      const tile = new Location(corner.getX() + dx, corner.getY() + dy, corner.getZ());
      if (!RegionManager.blocked(tile, house)) tiles.push(tile);
    }
  }
  return tiles;
}

/** The arena's two mat tiles, south to north. The furniture entries are the ring, whose corner is outside the mats. */
function arenaTiles(house) {
  return house.furnitureObjects
    .filter(object => object.getId() === ARENA_MAT)
    .map(object => object.getLocation())
    .sort((left, right) => left.getY() - right.getY() || left.getX() - right.getX());
}

function onArenaMat(npc, tiles) {
  const at = npc.getLocation();
  return tiles.some(tile => tile.getX() === at.getX() && tile.getY() === at.getY() && tile.getZ() === at.getZ());
}

function despawnArena(house, npc) {
  const list = arena.get(house) ?? [];
  const gone = list.find(entry => entry.npc === npc);
  arena.set(house, list.filter(entry => entry.npc !== npc));
  if (gone) arenaMats.get(house)?.delete(gone.itemId);
  if (!npc?.isRegistered()) return;
  npc.setMobileInteraction?.(null);
  house.leave(npc, false);
  PluginManager.removeNpc(npc);
}

function spawnArenaPet(house, itemId, tile) {
  const npcId = houseNpcForItem(house.owner, itemId);
  if (npcId < 0 || !tile) return null;
  const npc = PluginManager.spawnNpc({ id: npcId, x: tile.getX(), y: tile.getY(), z: tile.getZ(), wanderRadius: 0 });
  if (!npc) return null;
  npc.__skipDefaultRespawn = true;
  house.enter(npc);
  return { npc, itemId, swingIn: 1 };
}

/** The mat for this use: the clicked mat, or the mat beside the clicked ring tile. */
function matForUse(house, event) {
  const tiles = arenaTiles(house);
  const at = event.object?.getLocation?.() ?? event.location;
  const clicked = tiles.find(tile => tile.getX() === at.getX() && tile.getY() === at.getY() && tile.getZ() === at.getZ());
  if (clicked) return clicked;
  return tiles.slice().sort((left, right) => {
    const distance = tile => Math.max(Math.abs(tile.getX() - at.getX()), Math.abs(tile.getY() - at.getY()));
    return distance(left) - distance(right) || left.getY() - right.getY();
  })[0] ?? null;
}

function tileTaken(house, tile, exceptId) {
  return (arena.get(house) ?? []).some(entry => entry.itemId !== exceptId && entry.npc.isRegistered()
    && entry.npc.getLocation().getX() === tile.getX() && entry.npc.getLocation().getY() === tile.getY());
}

function refreshArena(house) {
  const owner = house.owner;
  const current = arena.get(house) ?? [];
  arena.set(house, current);
  const wanted = owner && !house.buildingMode ? arenaItems(owner) : [];
  const tiles = arenaTiles(house);
  for (const entry of [...(arena.get(house) ?? [])]) {
    if (tiles.length && entry.npc.isRegistered() && wanted.includes(entry.itemId) && entry.npc.getId() === houseNpcForItem(owner, entry.itemId)
      && onArenaMat(entry.npc, tiles)) continue;
    despawnArena(house, entry.npc);
  }
  if (!tiles.length) return;
  const present = new Set((arena.get(house) ?? []).map(entry => entry.itemId));
  const preferred = arenaMats.get(house) ?? new Map();
  for (const itemId of wanted) {
    if (present.has(itemId)) continue;
    const chosen = preferred.get(itemId);
    const free = tiles.find(tile => !tileTaken(house, tile, itemId));
    const tile = chosen && !tileTaken(house, chosen, itemId) ? chosen : free;
    const spawned = spawnArenaPet(house, itemId, tile);
    if (spawned) arena.get(house).push(spawned);
  }
  startArenaFight(house);
}

function arenaLines(npc) {
  if (npc.getId() === THERMONUCLEAR_SMOKE_DEVIL) return THERMONUCLEAR_SMOKE_LINES;
  const name = CacheDefinitions.getNpc(npc.getId())?.name;
  return ARENA_LINES[name] ?? GENERIC_ARENA_LINES;
}

// Recorded arena swings. The gameplay definition's attack anim is the human punch 422, which these fights do not send.
// Sequence -1 is what chompy, beaver, Lil' Zik and the pet rock send. Kraken, cat, fox and pheasant are not in the recordings.
const ARENA_ATTACK = {
  "Dagannoth Supreme Jr.": 2855,
  "K'ril Tsutsaroth Jr.": 6948,
  "Giant Squirrel": 7311,
  "Rift guardian": 7308,
  "Phoenix": 6811,
  "Chompy chick": -1,
  "Beaver": -1,
  "Lil' Zik": -1,
  "Pet rock": -1,
};

function arenaAttack(npc) {
  const name = CacheDefinitions.getNpc(npc.getId())?.name;
  return Object.prototype.hasOwnProperty.call(ARENA_ATTACK, name) ? ARENA_ATTACK[name] : null;
}

function swingArenaPet(house, entry, opponent) {
  const delay = Math.floor(Math.random() * 15);
  entry.npc.setMobileInteraction(opponent.npc);
  const attack = arenaAttack(entry.npc);
  if (attack != null) entry.npc.performAnimation(new Animation(attack, delay));
  const lines = arenaLines(entry.npc);
  entry.npc.forceChat(lines[Math.floor(Math.random() * lines.length)]);
  const at = entry.npc.getLocation();
  const sound = entry.npc.getId() === Ids.npc("poh_supreme_pet") ? ARENA_SOUND_SUPREME : -1;
  for (const occupant of house.getPlayers?.() ?? []) {
    occupant.getPacketSender().sendAreaSound(sound, at.getX(), at.getY(), at.getZ(), 1, delay, 5);
  }
  // 2781: each pet's next swing is 4, 5 or 6 ticks later, independently of the other.
  entry.swingIn = 4 + Math.floor(Math.random() * 3);
}

function startArenaFight(house) {
  const pair = (arena.get(house) ?? []).filter(entry => entry.npc.isRegistered());
  if (pair.length < 2 || arenaFighting.has(house)) return;
  arenaFighting.add(house);
  // 2779 tick 431 places the second pet; tick 432 is the first swing.
  for (const entry of pair) entry.swingIn = 1;
  const owner = house.owner;
  if (!owner) { arenaFighting.delete(house); return; }
  TaskManager.submit(new CountdownTask(owner, 1, () => tickArenaFight(house)));
}

function tickArenaFight(house) {
  const pair = (arena.get(house) ?? []).filter(entry => entry.npc.isRegistered());
  if (pair.length < 2 || house.buildingMode) {
    arenaFighting.delete(house);
    for (const entry of pair) entry.npc.setMobileInteraction?.(null);
    return;
  }
  for (const entry of pair) {
    entry.swingIn = (entry.swingIn ?? 1) - 1;
    if (entry.swingIn > 0) continue;
    const opponent = pair.find(other => other !== entry);
    swingArenaPet(house, entry, opponent);
  }
  const owner = house.owner;
  if (!owner) { arenaFighting.delete(house); return; }
  TaskManager.submit(new CountdownTask(owner, 1, () => tickArenaFight(house)));
}

function useArena(event) {
  const slot = slotOf(event.itemId);
  const extra = slot < 0 && EXTRA_NPC_BY_ITEM.has(event.itemId);
  const house = (slot >= 0 || extra) && inArena(event);
  if (!house) return;
  event.handled = true;
  const player = event.player;
  if (house.owner !== player) return player.sendMessage("You can only keep pets in your own menagerie.");
  if (house.buildingMode) return player.sendMessage("You can't spawn pets unless they're permitted to roam the house, which they can't do in building mode.");
  if (player.getAttribute(CLOSED_ATTRIBUTE)) return player.sendMessage(ARENA_ROAM_CLOSED);
  const context = {player, house, slot, extra, event, origin: player.getLocation().clone(), arena: true};
  pending.set(player, context);
  useArenaNow(context);
}

function useArenaNow(context) {
  const {player, house, event} = context;
  if (pending.get(player) !== context || !safe(context) || player.busy()) return;
  const inventory = player.getInventory();
  if (inventory.getItems()[event.itemSlot] !== event.item || event.item.getId() !== event.itemId ||
      event.item.getAmount() < 1 || inArena(event) !== house ||
      !MapObjects.stillStands(player, event.objectId, event.object.getLocation(), event.object)) return;
  const pin = {player, feature: "poh-menagerie", resume: () => useArenaNow(context)};
  api.emitCustomEvent("bank-pin:guard", pin);
  if (pin.locked || pending.get(player) !== context || !safe(context)) return;
  pending.delete(player);
  // 2777 ticks 3172-3173: a pet used on the arena with no pet house built.
  if (houseLimit(house) === -1) return player.sendMessage("There does not appear to be a pet house to store pets in this house.");
  const kept = arenaItems(player);
  const previousSlots = bindArenaSlots(player);
  if (kept.includes(event.itemId)) return player.sendMessage("That pet is already in the arena.");
  if (kept.length >= 2) return player.sendMessage("There are already two pets in the arena.");
  const slot = slotOf(event.itemId);
  const extra = slot < 0;
  if (!extra && stored(player).has(slot)) return player.sendMessage("You already have that pet in your menagerie.");
  if (extra && extras(player).includes(event.itemId)) return player.sendMessage("You already have that pet in your menagerie.");
  const full = refusal(player, house, extra);
  if (full) return player.sendMessage(full);
  inventory.deletedItem(new Item(event.itemId, 1), event.itemSlot, true);
  const listSlot = rememberArenaPet(player, event.itemId);
  player.setAttribute(ARENA_ATTRIBUTE, [...kept, event.itemId]);
  player.setAttribute(ARENA_SLOTS_ATTRIBUTE, [...previousSlots, listSlot]);
  const mats = arenaMats.get(house) ?? new Map();
  const mat = matForUse(house, event);
  if (mat) mats.set(event.itemId, mat);
  arenaMats.set(house, mats);
  sendStored(player);
  refreshPets(house);
}

/** `pets:held-elsewhere`: a pet kept in the owner's menagerie is still theirs. */
function heldInMenagerie(request) {
  const slot = slotOf(request.itemId);
  if (slot >= 0 && stored(request.player).has(slot)) request.held = true;
  if (extras(request.player).includes(request.itemId)) request.held = true;
  if (arenaItems(request.player).includes(request.itemId)) request.held = true;
}

function attachMenagerie(api) {
  api.persistAttribute(STORED_ATTRIBUTE, []);
  api.persistAttribute(EXTRAS_ATTRIBUTE, []);
  api.persistAttribute(ARENA_ATTRIBUTE, []);
  api.persistAttribute(ARENA_SLOTS_ATTRIBUTE, []);
  api.persistAttribute(CLOSED_ATTRIBUTE, false);
  api.persistAttribute(FORMS_ATTRIBUTE, {});
  for (const name of ["Oak house", "Teak house", "Mahogany house", "Consecrated house", "Desecrated house", "Nature house"]) {
    api.onObjectInteraction(name, { View: view });
  }
  api.onObjectInteraction("Pet list", { Read: readPetList });
  api.onObjectInteraction("Cactus", { Touch: touchCactus });
  api.onCustomEvent("combat:damage-apply", capSting);
  api.onItemOnObject(useArena, { noted: false });
  api.onItemOnObject(storePet, { noted: false });
  api.onInterfaceActionClick(interfaceClick);
  // A plain hook: roaming pets are told apart by the house's roaming map, not by name.
  api.onNpcInteraction(pickUp);
  api.onCustomEvent("pets:held-elsewhere", heldInMenagerie);
  api.onPlayerLogout(clearPending);
  api.onPlayerDisconnect(clearPending);
}

Object.assign(module.exports, { attachMenagerie, refreshPets, furnitureRemovalProblem, arenaFurnitureRemovalProblem, roomRemovalProblem });
