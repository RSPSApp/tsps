/**
 * A player's own belongings while a minigame plays with its own (Last Man Standing, Pete Kayer's Challenges):
 * - save: the inventory, the equipment (with each item's meta), the combat skills, the spellbook, the autocast spell,
 *   the attack styles, special and run energy and the timers go into one saved attribute, and the inventory and
 *   equipment are emptied;
 * - restore: everything is put back as it was;
 * - snapshot: a save made in the middle ("persistence:snapshot") gets the player's own character in place of the lent one.
 * Before anything puts a player's things aside, "belongings:put-aside" { player } has what is theirs but not on them (a
 * clockwork toy still walking, a pet rock on a pressure pad, the token of a gnome's food order) come back to them, to be put
 * aside with the rest. The Gauntlet and the PvP Arena send it too.
 * Each minigame has its own attribute. Last Man Standing writes its own snapshot (Snapshot.LastManStanding.js), and
 * still gives back at login what a save from before that holds.
 */
const Dragonfire = require("../../combat/DragonfireProtection");
const { afflictionOf, restoreAffliction } = require("./Affliction.Belongings");

const COMBAT_SKILLS = ["ATTACK", "DEFENCE", "STRENGTH", "HITPOINTS", "RANGED", "PRAYER", "MAGIC"];
/** A divine potion's effect (Potions.plugin.js): when it ends it drops the boosted levels back to their maximums. */
const DIVINE_STATE_ATTRIBUTE = "potions:divine:state";
/** The attack style last chosen for each kind of weapon (FightType.COMBAT_STYLE_BY_CATEGORY_ATTRIBUTE): { category: style }. */
const STYLES_ATTRIBUTE = "combat:style-by-category";
const INVENTORY_SIZE = 28;
const EQUIPMENT_SIZE = 14;
const MAX_AMOUNT = 2147483647;
const MAIN_TAB = 0;
/** What an open window held and a full inventory had no room for (PlayerSave.WINDOW_ITEMS_ATTRIBUTE; OpenWindowItems). */
const WINDOW_ITEMS_ATTRIBUTE = "inventory:window-items";

/** The held attack styles into a save, in place of those chosen for the lent weapons. */
function snapshotStyles(save, { styles }) {
  if (styles) save.attributes = { ...(save.attributes ?? {}), [STYLES_ATTRIBUTE]: { ...styles } };
}

/** Closes what is open, so items a window holds (price checker, trade) are back in the inventory. */
function closeWindows(player) {
  if (player.getInterfaceId() > 0) player.getPacketSender().sendInterfaceRemoval();
}

/** The autocast spell by its id, as a save has it, and whether it is cast defensively. */
function autocastOf(player) {
  const combat = player.getCombat();
  const spell = combat.getAutocastSpell();
  return spell ? { spell: spell.spellId(), defensive: combat.isAutocastDefensive() } : null;
}

/** Puts the held autocast into a save, in place of the game's. */
function snapshotAutocast(save, { autocast }) {
  save.autocastSpellId = autocast?.spell ?? -1;
  save.autocastDefensive = autocast?.defensive === true;
}

/** A container as the stash holds it: [id, amount, meta] for each slot, or null. */
function itemsOf(container) {
  return container.getItems().map((item) => (item && item.getId() > 0 ? [item.getId(), item.getAmount(), item.getMeta()] : null));
}

/**
 * @param source what holds the plugin `api` and its `core` once the minigame has them
 * @param attribute the saved attribute the belongings are kept in
 * @param keepEffects whether the player's own poison, venom and unused Vengeance are held too, instead of ending
 * @param onHeld, onReturned what the minigame tells the client as they are taken and given back
 */
function createStash({ source, attribute, keepEffects = false, onHeld = () => {}, onReturned = () => {} }) {
  function skillsOf(player) {
    const skills = player.getSkillManager();
    return COMBAT_SKILLS.map((name) => {
      const skill = source.core.Skill[name];
      const index = skill.getIndex();
      return [skills.getCurrentLevel(skill), skills.getMaxLevels(index), skills.skills?.experience?.[index] ?? skills.getExperience(skill)];
    });
  }

  function stashed(player) {
    return player.getAttribute(attribute) ?? null;
  }

  /** Saves everything the game replaces; a second call while one is held keeps the first. */
  function save(player) {
    if (stashed(player)) return;
    closeWindows(player);
    source.api.emitCustomEvent("belongings:put-aside", { player });
    // A Spellbook Swap running as they come in ends here, as a save does (PlayerSave): the stash keeps the Lunar book
    // it returns to, and no swap is left to flip the game's book to Lunar or to strand the swapped book after it.
    source.core.Spell.endSpellbookSwap(player);
    player.setAttribute(attribute, {
      inventory: itemsOf(player.getInventory()),
      equipment: itemsOf(player.getEquipment()),
      skills: skillsOf(player),
      spellbook: spellbookName(player),
      styles: { ...player.getAttribute(STYLES_ATTRIBUTE) },
      autocast: autocastOf(player),
      special: player.getSpecialPercentage(),
      run: player.getRunEnergy(),
      timers: timersOf(player),
      ...(keepEffects ? { effects: { affliction: afflictionOf(player), vengeance: player.hasVengeanceReturn() } } : {}),
    });
    if (keepEffects) {
      player.setPoisonDamage(0);
      player.setVenomed(false);
    }
    clear(player);
    turnOffSpecial(player);
    player.getCombat().setAutocastSpell(null);
    stopTimers(player);
    player.setHasVengeance(false);
    onHeld(player);
  }

  /** A special lit for the weapon in hand goes out with that weapon, as it does when a player changes weapon. */
  function turnOffSpecial(player) {
    player.setSpecialActivated(false);
    player.getPacketSender().sendSpecialAttackState(false);
  }

  /**
   * The player's own Tele Block, antifire, poison/venom state, Vengeance cooldown and divine potion effect are put aside
   * with their things, and the game's stopped when they leave: a Tele Block, a Vengeance cooldown or a divine potion from
   * a minigame fight never follows them out, and an antifire from before the game is not carried into it.
   */
  function timersOf(player) {
    const combat = player.getCombat();
    // A poisoned player's clock runs with no protection on it: it says when the next hit is due.
    const clocked = !combat.getPoisonClock().finished() || (keepEffects && player.isPoisoned());
    return {
      vengeance: player.getVengeanceTimer().secondsRemaining(),
      divine: player.getAttribute(DIVINE_STATE_ATTRIBUTE) ?? null,
      teleblock: combat.getTeleblockTimer().secondsRemaining(),
      fire: combat.getFireImmunityTimer().secondsRemaining(),
      dragonfire: dragonfireOf(player),
      poison: clocked ? combat.getPoisonClock().snapshot() : null,
    };
  }

  /**
   * The antifire itself (tier, label, end time) lives in an attribute the fire timer only mirrors, and is what
   * dragonfire reads first: kept as its tier, label and remaining time, so the game doesn't run it down.
   */
  function dragonfireOf(player) {
    const state = player.getAttribute(Dragonfire.ATTR_DRAGONFIRE_STATE);
    if (!state || !Number.isFinite(state.endsAt)) return null;
    const seconds = Math.ceil((state.endsAt - Date.now()) / 1000);
    return seconds > 0 ? { tier: state.tier, label: state.label, seconds } : null;
  }

  function stopTimers(player) {
    const combat = player.getCombat();
    combat.getTeleblockTimer().stop();
    // The antifire's timer, state and saved tier all go (DragonfireProtection), so none outlives the pause.
    Dragonfire.clearDragonfireProtection(player);
    combat.getPoisonClock().stop();
    player.getVengeanceTimer().stop();
    player.setAttribute(DIVINE_STATE_ATTRIBUTE, null);
    player.getPacketSender().sendEffectTimer?.(0, source.core.EffectTimer?.TELE_BLOCK);
  }

  function restoreTimers(player, timers) {
    stopTimers(player);
    if (!timers) return;
    const combat = player.getCombat();
    if (timers.teleblock > 0) {
      combat.getTeleblockTimer().start(timers.teleblock);
      player.getPacketSender().sendEffectTimer?.(timers.teleblock, source.core.EffectTimer?.TELE_BLOCK);
    }
    if (timers.dragonfire) Dragonfire.setDragonfireProtection(player, timers.dragonfire);
    else if (timers.fire > 0) combat.getFireImmunityTimer().start(timers.fire);
    if (timers.poison) combat.getPoisonClock().restore(timers.poison);
    if (timers.vengeance > 0) player.getVengeanceTimer().start(timers.vengeance);
    if (timers.divine) player.setAttribute(DIVINE_STATE_ATTRIBUTE, timers.divine);
  }

  function spellbookName(player) {
    const { MagicSpellbook } = source.core;
    const book = player.getSpellbook();
    return ["NORMAL", "ANCIENT", "LUNAR", "ARCEUUS"].find((name) => MagicSpellbook[name] === book) ?? "NORMAL";
  }

  function clear(player) {
    player.getInventory().resetItems().refreshItems();
    player.getEquipment().resetItems().refreshItems();
  }

  function itemOf(entry) {
    const { Item } = source.core;
    return entry ? new Item(entry[0], entry[1], entry[2] ? { ...entry[2] } : null) : new Item(-1, 0);
  }

  function fill(container, items) {
    items.forEach((entry, slot) => container.setItem(slot, itemOf(entry)));
    container.refreshItems();
  }

  /** Adds to a stack of the same item in `items`; false when there is none, or no room on it. */
  function stackOnto(items, item) {
    const meta = JSON.stringify(item.getMeta() ?? null);
    const held = items.find((entry) => entry.getId() === item.getId() && JSON.stringify(entry.getMeta() ?? null) === meta);
    if (!held || held.getAmount() + item.getAmount() > MAX_AMOUNT) return false;
    held.setAmount(held.getAmount() + item.getAmount());
    return true;
  }

  /** An Ultimate Ironman, who can't use a bank. Asked by mode: a minigame may refuse everybody the bank while it lasts. */
  function hasNoBank(player) {
    const query = { player };
    source.core.PluginManager.emitCustomEvent("ironman:mode", query);
    return query.mode === "ultimate";
  }

  /**
   * Into the save's inventory, or its bank once that is full: a save has no ground to drop anything on. Without a bank
   * (`banks`) it waits beside the inventory instead, for OpenWindowItems to give back at the login.
   */
  function pack(save, item, banks) {
    const inventory = save.getInventory();
    if (item.getDefinition().isStackable() && stackOnto(inventory, item)) return;
    const free = inventory.findIndex((entry) => entry.getId() <= 0);
    if (free >= 0) {
      inventory[free] = item.clone();
      return;
    }
    if (!banks) {
      const waiting = save.attributes[WINDOW_ITEMS_ATTRIBUTE] ?? [];
      save.attributes[WINDOW_ITEMS_ATTRIBUTE] = [...waiting, { id: item.getId(), amount: item.getAmount(), meta: item.getMeta() ?? null }];
      return;
    }
    const banked = new source.core.Item(item.getDefinition().unNote(), item.getAmount(), item.getMeta());
    const tab = save.getBanks().get(MAIN_TAB) ?? [];
    if (!stackOnto(tab, banked)) tab.push(banked);
    save.getBanks().set(MAIN_TAB, tab);
  }

  /**
   * Writes the player's own character into a save made while it is held, standing at `exit` ([x, y]), as the PvP Arena
   * does (duelarena/Stash.DuelArena.js), with what the game leaves them besides (`gained`). The live player is untouched.
   */
  function snapshot(player, save, { exit, gained = [] }) {
    const stash = stashed(player);
    if (!stash) return;
    const { Skill, MagicSpellbook, Location } = source.core;
    const items = (entries, size) => Array.from({ length: size }, (_, slot) => itemOf(entries[slot]));
    save.setInventory(items(stash.inventory, INVENTORY_SIZE));
    save.setEquipment(items(stash.equipment, EQUIPMENT_SIZE));
    const skills = save.getSkills();
    COMBAT_SKILLS.forEach((name, index) => {
      const [level, max, experience] = stash.skills[index] ?? [];
      if (max == null) return;
      const at = Skill[name].getIndex();
      skills.level[at] = level;
      skills.maxLevel[at] = max;
      skills.experience[at] = experience;
    });
    save.setSpellBook(MagicSpellbook[stash.spellbook] ?? MagicSpellbook.NORMAL);
    snapshotAutocast(save, stash);
    save.setSpecPercentage(stash.special ?? 100);
    save.setRunEnergy(stash.run ?? 100);
    snapshotEffects(save, stash);
    snapshotStyles(save, stash);
    save.setPosition(new Location(exit[0], exit[1], 0));
    const banks = !hasNoBank(player);
    gained.forEach((item) => pack(save, item, banks)); // After snapshotEffects: `gained` has what was waiting, too.
  }

  /** The player's own timers and effects, not the game's. A save never carries a Tele Block or Vengeance (PlayerSave). */
  function snapshotEffects(save, { timers, effects }) {
    save.setLastVengeanceTimer(timers?.vengeance ?? 0);
    save.fireImmunityTimer = timers?.fire ?? 0;
    save.poisonClock = timers?.poison ?? undefined;
    // Without a held clock the legacy immunity seconds would rebuild the game's anti-venom on load.
    save.setPoisonImmunityTimer(0);
    const affliction = effects?.affliction;
    save.setPoisonDamage(affliction?.poison ?? 0);
    save.setVenomed(affliction?.venomed === true);
    save.lastVenomDamage = affliction?.venomed ? affliction.lastVenom : undefined;
    // Its fire timer and tier are what a login rebuilds the antifire from.
    const own = timers?.dragonfire;
    const attributes = {
      ...(save.attributes ?? {}),
      [Dragonfire.ATTR_DRAGONFIRE_TIER]: own && { tier: own.tier, label: own.label },
      [DIVINE_STATE_ATTRIBUTE]: timers?.divine,
    };
    // Kept beside the lent inventory, not the player's own.
    delete attributes[WINDOW_ITEMS_ATTRIBUTE];
    for (const key of [Dragonfire.ATTR_DRAGONFIRE_TIER, DIVINE_STATE_ATTRIBUTE]) if (!attributes[key]) delete attributes[key];
    save.attributes = attributes;
  }

  /** Set on Combat itself: choosing it (Autocasting.setAutocast) would tell a player without a staff to wear one. */
  function restoreAutocast(player, held) {
    if (held === undefined) return; // A save from before the stash kept it.
    player.getCombat().setAutocastSpell(held ? source.core.CombatSpells.getCombatSpell(held.spell) : null);
    player.getCombat().setAutocastDefensive(held?.defensive === true);
  }

  /** Everything back as it was before the game; nothing to do when nothing is held. */
  function restore(player) {
    const stash = stashed(player);
    if (!stash) return false;
    // Emptied first: what an open window still holds is the game's, and goes with the rest of its items.
    clear(player);
    closeWindows(player);
    player.setAttribute(WINDOW_ITEMS_ATTRIBUTE, null); // The same, as a logout kept them.
    const { Skill, MagicSpellbook, Flag, WeaponInterfaceManager, BonusManager, CombatSpecial } = source.core;
    fill(player.getInventory(), stash.inventory);
    fill(player.getEquipment(), stash.equipment);
    const skills = player.getSkillManager();
    COMBAT_SKILLS.forEach((name, index) => {
      const [level, max, experience] = stash.skills[index] ?? [];
      const skill = Skill[name];
      if (max == null) return;
      skills.setMaxLevels(skill, max, false);
      skills.setExperiences(skill, experience, false);
      skills.setCurrentLevel(skill, level, true);
    });
    source.core.Spell.endSpellbookSwap(player); // One cast in the game: left running, it would turn their own book Lunar later.
    const book = MagicSpellbook[stash.spellbook] ?? MagicSpellbook.NORMAL;
    player.setSpellbook(book);
    player.getPacketSender().sendTabInterface(6, book.getInterfaceId());
    turnOffSpecial(player);
    restoreAutocast(player, stash.autocast);
    player.setSpecialPercentage(stash.special ?? 100);
    CombatSpecial.updateBar(player);
    CombatSpecial.ensureRestoreTask(player); // Theirs stopped when the game filled it.
    player.setRunEnergy(stash.run ?? 100);
    player.setHasVengeance(stash.effects?.vengeance === true);
    restoreTimers(player, stash.timers);
    if (stash.effects) restoreAffliction(source.core, player, stash.effects.affliction);
    if (stash.styles) player.setAttribute(STYLES_ATTRIBUTE, stash.styles); // Before the weapon in hand looks its own up.
    player.setAttribute(attribute, null);
    onReturned(player);
    WeaponInterfaceManager.assign(player);
    BonusManager.update(player);
    player.getUpdateFlag().flag(Flag.APPEARANCE);
    return true;
  }

  return { save, restore, stashed, clear, snapshot };
}

module.exports = { createStash, closeWindows, itemsOf, snapshotAutocast, snapshotStyles, COMBAT_SKILLS };
