/**
 * A save taken during Last Man Standing (an autosave, a crash, a restart) holds the player's own
 * character, standing in the lobby, rather than the game's lent one with theirs put aside. The save is
 * then whole by itself, whether or not the plugin is on when it is next loaded. The live player is
 * not touched. A save from before this still holds the stash, which Stash's login gives back.
 */
const Common = require("./Common.LastManStanding");
const { stashed, fit, COMBAT_SKILLS } = require("./Stash.LastManStanding");
const { snapshotStyles } = require("../belongings/Stash.Belongings");
const Dragonfire = require("../../combat/DragonfireProtection");

const DIVINE_STATE_ATTRIBUTE = "potions:divine:state";

function itemsOf(entries) {
  const { Item } = Common.core;
  return entries.map((entry) => (entry ? new Item(entry[0], entry[1], entry[2] ? { ...entry[2] } : null) : new Item(-1, 0)));
}

function snapshot({ player, save }) {
  const stash = stashed(player);
  if (!stash) return;
  const { Skill, MagicSpellbook, Location } = Common.core;
  // What they came by while waiting is theirs too: carried now, or held with the rest once a game has started.
  const extra = stash.waiting
    ? [...save.getInventory(), ...save.getEquipment()].filter((item) => item?.getId() > 0).map((item) => [item.getId(), item.getAmount(), item.getMeta()])
    : stash.extra ?? [];
  const inventory = new Common.core.Inventory(player).setItems(itemsOf(stash.inventory));
  const owed = [...(save.attributes?.[Common.ATTRIBUTES.owed] ?? []), ...fit(inventory, extra)];
  save.setInventory(inventory.getCopiedItems());
  save.setEquipment(itemsOf(stash.equipment));
  const skills = save.getSkills();
  COMBAT_SKILLS.forEach((name, index) => {
    const [level, max, experience] = stash.skills[index] ?? [];
    if (max == null) return;
    const at = Skill[name].getIndex();
    skills.level[at] = level;
    skills.maxLevel[at] = max;
    skills.experience[at] = experience;
  });
  const book = MagicSpellbook[stash.spellbook] ?? MagicSpellbook.NORMAL;
  if (save.getSpellBook() !== book) {
    save.autocastSpellId = -1;
    save.autocastDefensive = false;
  }
  save.setSpellBook(book);
  save.setSpecPercentage(stash.special ?? 100);
  save.setRunEnergy(stash.run ?? 100);
  save.setHasVengeance(false);
  // Poison and venom from a game end as it's left (Match's clearCombat). In a waiting area they are still the player's own.
  if (require("./Match.LastManStanding").gameOf(player)) {
    save.setPoisonDamage(0);
    save.setVenomed(false);
    save.lastVenomDamage = undefined;
  }
  // The player's own timers, not the game's. A save never carries a Tele Block.
  const timers = stash.timers;
  save.setLastVengeanceTimer(timers?.vengeance ?? 0);
  save.fireImmunityTimer = timers?.fire ?? 0;
  save.poisonClock = timers?.poison ?? undefined;
  // Without a clock of their own the legacy immunity seconds would rebuild the game's on load.
  save.setPoisonImmunityTimer(0);
  // What the inventory has no room for is given at the next login.
  const own = { [DIVINE_STATE_ATTRIBUTE]: timers?.divine, [Common.ATTRIBUTES.owed]: owed.length > 0 ? owed : null };
  // The saved antifire is its tier; its time is the fire timer above.
  const dragonfire = timers?.dragonfire;
  own[Dragonfire.ATTR_DRAGONFIRE_TIER] = dragonfire ? { tier: dragonfire.tier, label: dragonfire.label } : null;
  const attributes = { ...(save.attributes ?? {}) };
  delete attributes[Common.ATTRIBUTES.stash];
  for (const [key, value] of Object.entries(own)) {
    if (value === undefined || value === null) delete attributes[key];
    else attributes[key] = value;
  }
  save.attributes = attributes;
  snapshotStyles(save, stash);
  const [x, y] = Common.pick(Common.data.lobby.afterGame);
  save.setPosition(new Location(x, y, 0));
}

function attachSnapshot(api) {
  api.onCustomEvent("persistence:snapshot", snapshot);
}

module.exports = { attachSnapshot, snapshot };
