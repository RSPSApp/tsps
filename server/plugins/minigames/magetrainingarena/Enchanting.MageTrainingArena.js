/**
 * The Enchanting Chamber (Wiki: Mage_Training_Arena/Enchanting_Chamber, Hole_(Enchanting_Chamber),
 * Dragonstone_(Mage_Training_Arena), Cube_Pile and the other piles, Enchantment_Guardian):
 * - Magic 7 (Lvl-1 Enchant) to go in, without clue scrolls or caskets;
 * - the piles give their shape (1 in 32 a dragonstone instead); six dragonstones also lie about the
 *   room (the world's ground items);
 * - any Lvl-1 to Lvl-7 Enchant turns a shape or dragonstone into an orb, with the spell's own
 *   runes and XP: Enchantment Pizazz Points equal to the spell's level, doubled on every 10th
 *   shape, +2 for the bonus shape (after doubling, "You get 2 bonus points!"), and twice the level
 *   for a dragonstone; an orb can't be enchanted again;
 * - the bonus shape changes every 24 seconds, announced by the guardian and shown on the
 *   overlay;
 * - the hole takes the orbs: 20 Magic XP each, and every 20 earn 3 blood, death or cosmic runes,
 *   given on leaving with the trip's summary in a message box;
 * - the room's shapes, orbs and dragonstones never leave it - by the exit or death, without a word
 *   (rsprox 1757); logging out keeps them and the trip so far (since 8 May 2024); teleports out
 *   are refused (Wiki).
 * Messages and sounds: rsprox 1757 (rev 227), see the data's messages.
 */
const Common = require("./Common.MageTrainingArena");

const SIDE_BUTTON_SWITCH_SCRIPT = 915;
const MAGIC_TAB = 6;
const ENCHANTED_ATTRIBUTE = "mage-training-arena:shapes-enchanted";
/** Orbs deposited this visit, towards the runes given on leaving (kept over a logout). */
const ORBS_ATTRIBUTE = "mage-training-arena:orbs-deposited";
/** Points earned this visit, for the leaving summary (kept over a logout). */
const TRIP_POINTS_ATTRIBUTE = "mage-training-arena:enchantment-trip-points";
const SHAPES = ["cube", "cylinder", "pentamid", "icosahedron"];
const PILE_SHAPE = { cubePile: "cube", cylinderPile: "cylinder", icosahedronPile: "icosahedron", pentamidPile: "pentamid" };
const BONUS_COMPONENT = { cube: "bonusCube", cylinder: "bonusCylinder", pentamid: "bonusPentamid", icosahedron: "bonusIcosahedron" };

const chamber = {
  area: null,
  bonus: "cube",
  task: null,
  tickCount: 0,
};

const inChamber = (location) => Common.inBox(location, Common.data.enchanting.bounds);
const shapeOf = (itemId) => SHAPES.find((shape) => Common.ids.items[shape] === itemId) ?? null;

// --- The overlay

function sendOverlay(player) {
  const { interfaces, components } = Common.ids;
  Common.sendOverlay(player, interfaces.enchanting);
  updateOverlay(player);
}

function updateOverlay(player) {
  const { components } = Common.ids;
  const sender = player.getPacketSender();
  sender.sendString(Common.points(player, "enchantment").toLocaleString("en-GB"), components.enchantPoints);
  for (const shape of SHAPES) sender.sendInterfaceDisplayState(components[BONUS_COMPONENT[shape]], shape !== chamber.bonus);
}

// --- The bonus shape

function players() {
  return chamber.area ? chamber.area.getPlayers().filter((player) => player?.isRegistered?.() !== false) : [];
}

/** A different shape, announced by the Enchantment Guardian. */
function rotateBonus(random = Math.random) {
  const others = SHAPES.filter((shape) => shape !== chamber.bonus);
  chamber.bonus = others[Math.floor(random() * others.length)];
  const guardian = guardianNpc();
  guardian?.forceChat?.(Common.message("bonusShape", { shape: chamber.bonus }));
  for (const player of players()) updateOverlay(player);
}

function guardianNpc() {
  const id = Common.ids.npcs.enchantmentGuardian;
  return Common.core.World.getNpcs().search((npc) => npc?.getId?.() === id && inChamber(npc.getLocation())) ?? null;
}

function tick() {
  chamber.tickCount += 1;
  if (players().length === 0) {
    chamber.task?.stop?.();
    chamber.task = null;
    return;
  }
  if (chamber.tickCount % Common.data.enchant.bonusTicks === 0) rotateBonus();
}

function ensureRunning() {
  if (chamber.task) return;
  const { Task, TaskManager } = Common.core;
  chamber.task = new (class extends Task {
    constructor() {
      super(1, "mage-training-arena:enchanting", false);
    }
    execute() {
      tick();
    }
  })();
  TaskManager.submit(chamber.task);
}

// --- The piles

function takeFromPile({ player, objectId }, random = Math.random) {
  const key = Object.keys(PILE_SHAPE).find((pile) => Common.ids.locs[pile] === objectId);
  if (!key) return false;
  const inventory = player.getInventory();
  if (inventory.getFreeSlots() === 0) {
    Common.spam(player, Common.message("pileFull"));
    return true;
  }
  const { items } = Common.ids;
  inventory.adds(random() < 1 / Common.data.enchant.dragonstoneChance ? items.dragonstone : items[PILE_SHAPE[key]], 1);
  player.getPacketSender().sendSoundEffect(Common.data.enchant.pickSound, 1, 0, 255);
  return true;
}

// --- Enchanting

/** Points for one enchant: the spell's level, doubled on every 10th shape, +2 on the bonus shape. */
function enchantPoints(spellLevel, { dragonstone, count, bonus }) {
  const { enchant } = Common.data;
  if (dragonstone) return spellLevel * 2;
  let points = count % enchant.every === 0 ? spellLevel * 2 : spellLevel;
  if (bonus) points += enchant.bonus;
  return points;
}

/** "magic:enchant-item" from Spells.EnchantJewellery.js: a shape or dragonstone in the chamber. */
function enchantShape(event) {
  const { player, spell, spellName, itemId, slot } = event;
  const { items } = Common.ids;
  const shape = shapeOf(itemId);
  const dragonstone = itemId === items.dragonstone;
  const orb = itemId === items.orb;
  if ((!shape && !dragonstone && !orb) || !inChamber(player.getLocation())) return;
  const spellLevel = Common.data.enchant.spells[spellName];
  if (!spellLevel) return;
  event.handled = true;
  if (orb) {
    // rsprox 1757 t18101: an enchant on an orb, no runes or XP spent.
    Common.spam(player, Common.message("orbsUnconvertible"));
    return;
  }
  const inventory = player.getInventory();
  if (inventory.getItems()[slot]?.getId() !== itemId || !spell.canCast(player, true)) return;
  const { core } = Common;
  player.performAnimation(new core.Animation(spell.data.animation));
  player.performGraphic(new core.Graphic(spell.data.graphic, 0, core.GraphicHeight.HIGH));
  player.getPacketSender().sendSound?.(spell.data.sound);
  inventory.deleteNumber(itemId, 1);
  inventory.adds(items.orb, 1);
  player.getSkillManager().addExperiences(core.Skill.MAGIC, spell.baseExperience());
  let count = 0;
  if (!dragonstone) {
    count = (Number(player.getAttribute(ENCHANTED_ATTRIBUTE)) || 0) + 1;
    player.setAttribute(ENCHANTED_ATTRIBUTE, count);
  }
  // The bonus shape's 2 go in on their own, as live names them (rsprox 1757 t18177: "You get 16
  // bonus points!" on a Leagues V world, whose points are 8 times).
  let gained = Common.awardPoints(player, "enchantment", enchantPoints(spellLevel, { dragonstone, count, bonus: false }));
  if (!dragonstone && shape === chamber.bonus) {
    const bonus = Common.awardPoints(player, "enchantment", Common.data.enchant.bonus);
    if (bonus > 0) Common.spam(player, Common.message("bonusPoints", { points: Common.formatNumber(bonus) }));
    gained += bonus;
  }
  player.setAttribute(TRIP_POINTS_ATTRIBUTE, (Number(player.getAttribute(TRIP_POINTS_ATTRIBUTE)) || 0) + gained);
  updateOverlay(player);
  // toplevel_sidebutton_switch, as accepted jewellery enchant clicks outside the arena.
  player.getPacketSender().sendClientScript(SIDE_BUTTON_SWITCH_SCRIPT, MAGIC_TAB);
}

// --- The hole

/**
 * The hole takes every orb with its sound, and no line of its own; the deposit that reaches 20
 * orbs (and each 20 after) says the runes are earned (rsprox 1757 t18159, t18236).
 */
function deposit({ player, objectId }) {
  if (objectId !== Common.ids.locs.hole) return false;
  const { enchant } = Common.data;
  const orbs = player.getInventory().getAmount(Common.ids.items.orb);
  if (orbs <= 0) return true;
  player.getInventory().deleteNumber(Common.ids.items.orb, orbs);
  player.getSkillManager().addExperiences(Common.core.Skill.MAGIC, orbs * enchant.orbXp);
  const before = Number(player.getAttribute(ORBS_ATTRIBUTE)) || 0;
  const after = Math.min(enchant.orbCap, before + orbs);
  player.setAttribute(ORBS_ATTRIBUTE, after);
  if (Math.floor(after / enchant.orbsPerReward) > Math.floor(before / enchant.orbsPerReward)) {
    player.sendMessage(Common.message("orbsEnough"));
  }
  player.getPacketSender().sendSoundEffect(enchant.depositSound, 1, 0, 255);
  return true;
}

/** On leaving: 3 blood, death or cosmic runes for every 20 orbs deposited (Wiki). */
function payRunes(player, random = Math.random) {
  const { enchant } = Common.data;
  const orbs = Number(player.getAttribute(ORBS_ATTRIBUTE)) || 0;
  player.setAttribute(ORBS_ATTRIBUTE, 0);
  const rewards = Math.floor(orbs / enchant.orbsPerReward);
  const given = {};
  for (let i = 0; i < rewards; i++) {
    const rune = enchant.rewardRuneTypes[Math.floor(random() * enchant.rewardRuneTypes.length)];
    given[rune] = (given[rune] ?? 0) + enchant.rewardRunes;
  }
  // No room: they go on the floor rather than vanishing.
  Common.giveRunes(player, given);
  return { orbs, given };
}

/** The leaving summary's text, or null when the trip neither earned points nor deposited orbs. */
function tripSummary(orbs, points, given) {
  if (orbs <= 0 && points <= 0) return null;
  const text = Common.message("enchantingTrip", { orbs: Common.formatNumber(orbs), points: Common.formatNumber(points) });
  const runes = Common.runeList(given, Common.data.enchant.rewardRuneTypes);
  return runes ? `${text}<br>${Common.message("enchantingTripRunes", { runes })}` : text;
}

/** Leaving: the runes, then the trip's summary in a message box (rsprox 1757 t18251). */
function settle(player, random = Math.random) {
  const points = Number(player.getAttribute(TRIP_POINTS_ATTRIBUTE)) || 0;
  player.setAttribute(TRIP_POINTS_ATTRIBUTE, 0);
  const { orbs, given } = payRunes(player, random);
  const text = tripSummary(orbs, points, given);
  if (text) Common.mesbox(player, text);
  return text;
}

/** The room's items stay in the room. */
function removeRoomItems(player) {
  const { items } = Common.ids;
  let removed = 0;
  for (const id of [...SHAPES.map((shape) => items[shape]), items.orb, items.dragonstone]) {
    const amount = player.getInventory().getAmount(id);
    if (amount > 0) {
      player.getInventory().deleteNumber(id, amount);
      removed += amount;
    }
  }
  return removed;
}

// --- The area

function defineArea() {
  const { Area, Boundary } = Common.core;
  const [minX, maxX, minY, maxY, z] = Common.data.enchanting.bounds;
  return class EnchantingChamber extends Area {
    constructor() {
      super([new Boundary(minX, maxX, minY, maxY, z)]);
    }

    getName() {
      return "Enchanting Chamber";
    }

    /** Wiki: teleporting out of the arena's rooms is not allowed. */
    canTeleport() {
      return false;
    }

    postEnter(mobile) {
      if (!mobile?.isPlayer?.()) return;
      sendOverlay(mobile.getAsPlayer());
      ensureRunning();
    }

    postLeave(mobile, logout) {
      if (!mobile?.isPlayer?.()) return;
      const player = mobile.getAsPlayer();
      Common.closeOverlay(player);
      if (logout) return;
      // The room's items first: the runes may need the space they took.
      removeRoomItems(player);
      settle(player);
    }
  };
}

function attach(api) {
  api.persistAttribute(ENCHANTED_ATTRIBUTE, 0);
  api.persistAttribute(ORBS_ATTRIBUTE, 0);
  api.persistAttribute(TRIP_POINTS_ATTRIBUTE, 0);
  chamber.area = new (defineArea())();
  Common.registerRoom("enchanting", chamber.area);
  api.onObjectInteraction("Cube Pile", { "Take-from": takeFromPile });
  api.onObjectInteraction("Cylinder Pile", { "Take-from": takeFromPile });
  api.onObjectInteraction("Icosahedron Pile", { "Take-from": takeFromPile });
  api.onObjectInteraction("Pentamid Pile", { "Take-from": takeFromPile });
  api.onObjectInteraction("Hole", { Deposit: deposit });
  api.onCustomEvent("magic:enchant-item", enchantShape);
}

module.exports = {
  attach, chamber, inChamber, shapeOf, takeFromPile, enchantPoints, enchantShape, deposit, payRunes, tripSummary, settle,
  removeRoomItems, rotateBonus, updateOverlay, defineArea, SHAPES, ENCHANTED_ATTRIBUTE, ORBS_ATTRIBUTE, TRIP_POINTS_ATTRIBUTE,
};
