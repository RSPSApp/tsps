"use strict";

const {
  Animation, CacheDefinitions, DialogueChainBuilder, Item, ItemIdentifiers, ItemStatementDialogue, MagicSpellbook,
  PluginManager, Skill, Sound, Sounds, StatementDialogue, Task, TaskManager, api,
} = require("./Core.Construction");
const Ids = require("./Ids.Construction");
const House = require("./House.Construction");
const LECTERN_DATA = require("./data/lectern.json");
const { plainAmount, takePlain } = require("../../items/PoweredStaff");

// rsprox captures: Study opens teletabs_craft_if after setting teletab_enum (the lectern's tablet
// list) and makexcrafting (the quantity). A tab click sets tablet_to_make (the tab's 1-based
// slot); confirm closes the interface and makes one tablet every 4 ticks, the animation and
// sound on the first tick and the tablet the tick after.
//
// The Arceuus lectern in the Ouditor's house (rsprox 235/03899) also sets tablet_spellbook 3 (the
// client's Arceuus border, teletab_steelborder) before opening. Off the Arceuus spellbook a Study
// says "You must be using the Arceuus spellbook to use this lectern." and shows a box "You must
// have your mind occupied by the spells of the dead before using this lectern."; without essence,
// a box with the block "You need some dark essence to use this lectern."; short of a rune, "You do
// not have enough Mind Runes to cast this spell.". Neither refusal opens the interface.
//
// The Lunar Isle lectern (rsprox 231/03027, a normal world) refuses in the same way: off the Lunar
// spellbook, "You must be using the Lunar spellbook to use this lectern." as a message and again in
// the box; without clay, a box "You need some soft clay to use this lectern.".
const TELETABS_INTERFACE = Ids.iface("teletabs_craft_if");
const MAKE_BUTTONS = { 5: 1, 6: 5, 7: 10 };
const MAKE_X = 8;
const MAKE_ALL = 9;
const CONFIRM = 14;
const FIRST_TAB = 19;
const LAST_TAB = 39;
const TELETAB_ENUM_VARP = Ids.varp("teletab_enum");
const MAKE_AMOUNT_VARP = Ids.varp("makexcrafting");
const TABLET_VARBIT = Ids.varbit("tablet_to_make");
const CREATE_ANIMATION = Ids.seq("poh_create_magic_tablet");
const CREATE_SOUND = new Sound(228, 1, 0, 0);
const INTERVAL_TICKS = 4;
const NO_CLAY = "You need some soft clay to use this lectern.";
const NO_DARK_ESSENCE = "You need some dark essence to use this lectern.";
const TABLET_SPELLBOOK_VARBIT = Ids.varbit("tablet_spellbook");
const TABLET_ATTRIBUTE = "construction:lectern-tablet";
const AMOUNT_ATTRIBUTE = "construction:lectern-amount";

/**
 * The lecterns out in the world, by the spellbook they need. `tabletSpellbook` is the client's
 * tablet_spellbook value: cs2 3584 titles the interface "Ancient Teleport Tablets" (1), "Lunar
 * Teleport Tablets" (2) or "Arceuus Teleport Tablets" (3), and 0 is the house's "Spell Tablets".
 * Wiki (Lectern (Arceuus)): Create-last remembers the last tablet and quantity "when using the same
 * type of lectern", so each keeps its own.
 */
const WORLD_LECTERNS = {
  ANCIENT: {
    name: "ancient",
    tabletSpellbook: 1,
    tabletAttribute: "construction:ancient-lectern-tablet",
    amountAttribute: "construction:ancient-lectern-amount",
    // Ours: no recording or Wiki page has this lectern's refusal, so it is the Lunar one with this spellbook's name.
    wrongSpellbook: "You must be using the Ancient spellbook to use this lectern.",
    wrongSpellbookBox: "You must be using the Ancient spellbook to use this lectern.",
  },
  LUNAR: {
    name: "lunar",
    tabletSpellbook: 2,
    tabletAttribute: "construction:lunar-lectern-tablet",
    amountAttribute: "construction:lunar-lectern-amount",
    wrongSpellbook: "You must be using the Lunar spellbook to use this lectern.",
    wrongSpellbookBox: "You must be using the Lunar spellbook to use this lectern.",
  },
  ARCEUUS: {
    name: "arceuus",
    tabletSpellbook: 3,
    tabletAttribute: "construction:arceuus-lectern-tablet",
    amountAttribute: "construction:arceuus-lectern-amount",
    wrongSpellbook: "You must be using the Arceuus spellbook to use this lectern.",
    wrongSpellbookBox: "You must have your mind occupied by the spells of the dead before using this lectern.",
  },
};

const TABLETS = new Map(Object.entries(LECTERN_DATA.tablets).map(([id, tablet]) => [Number(id), {
  ...tablet,
  runes: tablet.runes.map(([name, amount]) => [ItemIdentifiers[name], amount]),
}]));
const openLecterns = new WeakMap();

function lecternAt(event) {
  const house = House.houseFor(event.player);
  const furniture = house?.getFurnitureAt(event.location, event.objectId, event.object?.getType() ?? 10);
  const enumId = furniture && LECTERN_DATA.lecterns[furniture.buildableKey];
  if (enumId) return { enumId, tablets: [...CacheDefinitions.getEnumValues(enumId).values()], material: ItemIdentifiers.SOFT_CLAY, spellbook: null, runeSpellbook: MagicSpellbook.NORMAL,
    name: "house", tabletSpellbook: 0, tabletAttribute: TABLET_ATTRIBUTE, amountAttribute: AMOUNT_ATTRIBUTE };
  const world = LECTERN_DATA.worldLecterns?.[event.objectId];
  if (!world) return null;
  return {
    enumId: world.enumId,
    tablets: [...CacheDefinitions.getEnumValues(world.enumId).values()],
    material: ItemIdentifiers[world.material],
    spellbook: MagicSpellbook[world.spellbook],
    runeSpellbook: MagicSpellbook[world.spellbook],
    ...WORLD_LECTERNS[world.spellbook],
    world: true,
  };
}

/** The runes a tablet still needs from the inventory or a rune pouch once staves are counted, plain. */
function plainRunesNeeded(player, lectern, tablet, count) {
  return tablet.runes
    .filter(([id]) => PluginManager.emitSpellRuneBypass(player, lectern.runeSpellbook, -1, id) !== true)
    .map(([id, amount]) => ({ id, amount: amount * count }));
}

/**
 * As a cast pays (magic:spell-cost, no Spell object): combination runes pay first (Wiki, Combination
 * runes: they "can now be used for either of their respective elemental rune to charge or create items").
 */
function withSpellCost(player, needed) {
  if (needed.length === 0) return needed;
  const cost = { player, spell: null, spellId: -1, items: needed.map(({ id, amount }) => new Item(id, amount)), covered: [] };
  PluginManager.emitCustomEvent("magic:spell-cost", cost);
  return Array.isArray(cost.items) ? cost.items.map((item) => ({ id: item.getId(), amount: item.getAmount() })) : needed;
}

function payable(player, needed) {
  const shortfall = plainShortfall(player, needed);
  return shortfall.length === 0 || PluginManager.checkSpellRuneSource(player, shortfall);
}

/**
 * The runes a tablet takes: combination runes first; the plain runes alone when the combination runes
 * counted are not all plain (a preset rune makes no tradeable tablet) but the plain runes can pay.
 */
function runesNeeded(player, lectern, tablet, count) {
  const plain = plainRunesNeeded(player, lectern, tablet, count);
  const combined = withSpellCost(player, plain);
  return payable(player, combined) || !payable(player, plain) ? combined : plain;
}

/**
 * What the inventory's plain runes leave short, for a rune pouch to pay. Only plain runes pay for a tradeable tablet,
 * as the study's staff sphere does: a preset rune (untradeable, unbankable) would come back as a plain teletab.
 */
function plainShortfall(player, needed) {
  const shortfall = [];
  for (const { id, amount } of needed) {
    const short = amount - plainAmount(player.getInventory(), id);
    if (short > 0) shortfall.push(new Item(id, short));
  }
  return shortfall;
}

function hasRunes(player, lectern, tablet, count) {
  return payable(player, runesNeeded(player, lectern, tablet, count));
}

function takeRunes(player, lectern, tablet) {
  const needed = runesNeeded(player, lectern, tablet, 1);
  const shortfall = plainShortfall(player, needed);
  for (const { id, amount } of needed) {
    takePlain(player.getInventory(), id, Math.min(amount, plainAmount(player.getInventory(), id)));
  }
  if (shortfall.length) PluginManager.consumeSpellRuneSource(player, shortfall);
}

/** How many of `tablet` the player could make now (the lectern's clay substitute and runes). */
function makeable(player, lectern, tablet) {
  let count = player.getInventory().getAmount(lectern.material);
  while (count > 0 && !hasRunes(player, lectern, tablet, count)) count--;
  return count;
}

function chosenTablet(player, lectern) {
  const slot = player.getPacketSender().getVarbit(TABLET_VARBIT);
  return slot > 0 ? lectern.tablets[slot - 1] ?? null : null;
}

function setAmount(player, lectern, amount) {
  player.setAttribute(lectern.amountAttribute, amount);
  player.getPacketSender().sendConfig(MAKE_AMOUNT_VARP, amount);
}

function study(event) {
  const lectern = lecternAt(event);
  if (!lectern) return false;
  const player = event.player;
  if (refused(player, lectern)) return true;
  const sender = player.getPacketSender();
  sender.sendVarbit(TABLET_SPELLBOOK_VARBIT, lectern.tabletSpellbook);
  sender.sendConfig(TELETAB_ENUM_VARP, lectern.enumId);
  sender.sendVarbit(TABLET_VARBIT, player.getAttribute(lectern.tabletAttribute) ?? 0);
  sender.sendConfig(MAKE_AMOUNT_VARP, player.getAttribute(lectern.amountAttribute) ?? 1);
  sender.sendInterface(TELETABS_INTERFACE);
  openLecterns.set(player, lectern);
  return true;
}

function createLast(event) {
  const lectern = lecternAt(event);
  if (!lectern) return false;
  const player = event.player;
  if (refused(player, lectern)) return true;
  player.getPacketSender().sendVarbit(TABLET_VARBIT, player.getAttribute(lectern.tabletAttribute) ?? 0);
  startMaking(player, lectern, player.getAttribute(lectern.amountAttribute) ?? 1);
  return true;
}

function missingMaterial(player, lectern) {
  const text = lectern.material === ItemIdentifiers.DARK_ESSENCE_BLOCK ? NO_DARK_ESSENCE : NO_CLAY;
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
    new ItemStatementDialogue(0, lectern.material, text)));
}

function wrongSpellbook(player, lectern) {
  if (!lectern.spellbook || player.getSpellbook() === lectern.spellbook) return false;
  player.sendMessage(lectern.wrongSpellbook);
  return true;
}

/** A world lectern's own conditions for a Study or Create-last: the spellbook (a message and a box), then the essence or clay. */
function refused(player, lectern) {
  if (!lectern.world) return false;
  if (wrongSpellbook(player, lectern)) {
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new StatementDialogue(0, lectern.wrongSpellbookBox)));
    return true;
  }
  if (!player.getInventory().contains(lectern.material)) {
    missingMaterial(player, lectern);
    return true;
  }
  return false;
}

/** The first rune neither the inventory nor a rune pouch covers, or null when there is none. */
function missingRune(player, lectern, tablet) {
  const shortfall = plainShortfall(player, runesNeeded(player, lectern, tablet, 1));
  if (shortfall.length === 0 || PluginManager.checkSpellRuneSource(player, shortfall)) return null;
  return shortfall.find(rune => !PluginManager.checkSpellRuneSource(player, [rune])) ?? shortfall[0];
}

/** "You do not have enough Mind Runes to cast this spell." (the Arceuus lectern, as cast spells say it). */
function missingRuneMessage(itemId) {
  const name = CacheDefinitions.getItem(itemId)?.name ?? "rune";
  return `You do not have enough ${name.replace(/\b\w/g, letter => letter.toUpperCase())}s to cast this spell.`;
}

function startMaking(player, lectern, amount) {
  const itemId = chosenTablet(player, lectern);
  const tablet = TABLETS.get(itemId);
  if (!tablet || amount < 1) return;
  if (wrongSpellbook(player, lectern)) return;
  if (!player.getInventory().contains(lectern.material)) {
    missingMaterial(player, lectern);
    return;
  }
  TaskManager.submit(new TabletTask(player, lectern, itemId, tablet, amount));
}

/** One tablet every INTERVAL_TICKS; keyed to the player, so their next walk or click stops it. */
class TabletTask extends Task {
  constructor(player, lectern, itemId, tablet, amount) {
    super(1, player.getIndex(), true);
    this.player = player;
    this.lectern = lectern;
    this.itemId = itemId;
    this.tablet = tablet;
    this.remaining = amount;
    this.step = 0;
  }

  execute() {
    const { player, lectern, tablet } = this;
    if (!player.isRegistered() || (!lectern.world && !House.houseFor(player))) return this.stop();
    if (this.step % INTERVAL_TICKS === 0) {
      if (!this.canMake()) return this.stop();
      player.performAnimation(new Animation(CREATE_ANIMATION));
      Sounds.sendSound(player, CREATE_SOUND);
    } else if (this.step % INTERVAL_TICKS === 1) {
      if (!this.canMake()) return this.stop();
      player.getInventory().delete(lectern.material, 1);
      takeRunes(player, lectern, tablet);
      player.getInventory().adds(this.itemId, 1);
      player.getSkillManager().addExperiences(Skill.MAGIC, tablet.experience);
      api.emitCustomEvent("construction:tablet-made", { player, itemId: this.itemId, amount: 1, lectern: lectern.name });
      if (--this.remaining <= 0) return this.stop();
    }
    this.step++;
  }

  canMake() {
    const { player, lectern, tablet } = this;
    if (wrongSpellbook(player, lectern)) return false;
    if (!player.getInventory().contains(lectern.material)) {
      missingMaterial(player, lectern);
      return false;
    }
    if (player.getSkillManager().getCurrentLevel(Skill.MAGIC) < tablet.level) {
      player.sendMessage(`You need a Magic level of ${tablet.level} to make that tablet.`);
      return false;
    }
    const missing = missingRune(player, lectern, tablet);
    if (missing) {
      // rsprox_transcripts/229/02801.txt: a house lectern's confirm without nature runes says "You do not have enough
      // Nature Runes to cast this spell.", as the world lecterns do.
      player.sendMessage(missingRuneMessage(missing.getId()));
      return false;
    }
    return true;
  }
}

function interfaceClick(event) {
  if (event.groupId !== TELETABS_INTERFACE) return;
  const player = event.player;
  const lectern = openLecterns.get(player);
  if (!lectern) return;
  event.handled = true;
  const child = event.childId;
  if (child >= FIRST_TAB && child <= LAST_TAB && child - FIRST_TAB < lectern.tablets.length) {
    const slot = child - FIRST_TAB + 1;
    player.setAttribute(lectern.tabletAttribute, slot);
    player.getPacketSender().sendVarbit(TABLET_VARBIT, slot);
  } else if (MAKE_BUTTONS[child]) {
    setAmount(player, lectern, MAKE_BUTTONS[child]);
  } else if (child === MAKE_ALL || child === MAKE_X) {
    const tablet = TABLETS.get(chosenTablet(player, lectern));
    const most = tablet ? Math.max(1, makeable(player, lectern, tablet)) : 1;
    if (child === MAKE_ALL) return setAmount(player, lectern, most);
    player.getPacketSender().sendConfig(MAKE_AMOUNT_VARP, 0).sendEnterAmountPrompt(`Enter amount: (1-${most})`);
    player.setEnteredAmountAction({ execute: amount => setAmount(player, lectern, Math.max(1, Math.min(most, amount))) });
  } else if (child === CONFIRM) {
    openLecterns.delete(player);
    player.getPacketSender().sendInterfaceRemoval();
    startMaking(player, lectern, player.getAttribute(lectern.amountAttribute) ?? 1);
  }
}

function closeLectern({ player }) {
  openLecterns.delete(player);
}

function attachLecterns(api) {
  api.persistAttribute(TABLET_ATTRIBUTE, 0);
  api.persistAttribute(AMOUNT_ATTRIBUTE, 1);
  for (const { tabletAttribute, amountAttribute } of Object.values(WORLD_LECTERNS)) {
    api.persistAttribute(tabletAttribute, 0);
    api.persistAttribute(amountAttribute, 1);
  }
  api.onObjectInteraction("Lectern", { Study: study, "Create-last": createLast });
  api.onInterfaceActionClick(interfaceClick);
  api.onCustomEvent("interface:close", closeLectern);
}

Object.assign(module.exports, { attachLecterns, _test: { lecternAt, startMaking, TABLETS, wrongSpellbook, study, createLast, interfaceClick } });
