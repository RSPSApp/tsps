"use strict";

/**
 * Nature's reprisal (Raging Echoes League; Wiki: Nature's reprisal): a two-handed weapon from the Echo Hespori
 * that attacks with all three combat styles (Melee stab, Ranged, Magic) from 7 tiles, melee included, every 5 ticks.
 * Charged with 1 nature rune and 5 earth runes a charge, up to 5,000 charges (Uncharge returns the runes).
 * Magic max hit: floor((Magic - 15) / 3) + 3, a trident of the swamp's, the weapon's 12% magic damage on top.
 * Its combat tab is the cache's "tribrid" category (Melee, Ranged, Magic), the TRIBRID weapon interface.
 *
 * Ours (the Wiki has no more and no recording shows the weapon: rsprox searched for item 30390-30392 and
 * "reprisal", none): a charge is spent by every attack of every style, the three attacks' animation, projectile
 * and impact are the swamp trident's, and the messages are the tridents'. The 1/15 drop (30th kill guaranteed)
 * is data/league-5-echo-equipment.json's. Raging Echoes ended 22 January 2025; the item is only handed out there.
 */
const { definePoweredStaff, refundsFit, restricted, plainAmount, takePlain, PRESET_TEXT, distance, ticksFor } = require("./PoweredStaff");

const CHARGES_KEY = "natures-reprisal-charges";
const MAX_CHARGES = 5000;
const NATURE_RUNES_PER_CHARGE = 1;
const EARTH_RUNES_PER_CHARGE = 5;
const ATTACK_SPEED = 5;
const ATTACK_RANGE = 7;
const WARNING_EVERY = 100;
const NAME = "Nature's reprisal";

const CAST_ANIMATION = 11430; // ours: the trident's cast, human_castwave_staff_walkmerge
const CAST_SOUND = 178;
const IMPACT_SOUND = 1460;
const LOOK = { casting: 665, projectile: 1040, impact: 1042 }; // ours: toxic_tots_*, the swamp trident's
const PROJECTILE = { START: 51, BASE: 46, PER_TILE: 10, START_HEIGHT: 92, END_HEIGHT: 60, ANGLE: 16, PROGRESS: 64 };
const IMPACT_HEIGHT = 92;
const ATTACK_TYPE_MELEE = 0; // BonusManager.ATTACK_STAB, the Melee style's attack type
const ATTACK_TYPE_MAGIC = 3; // BonusManager.ATTACK_MAGIC

let core = null;
let api = null;
let staff = null;
let CHARGED = 0;
let UNCHARGED = 0;
let NATURE_RUNE = 0;
let EARTH_RUNE = 0;
let meleeMethod = null;
let rangedMethod = null;

function initialize(pluginApi) {
  api = pluginApi;
  core = pluginApi.core;
  const I = core.ItemIdentifiers;
  CHARGED = I.NATURES_REPRISAL;
  UNCHARGED = I.NATURES_REPRISAL_UNCHARGED_;
  NATURE_RUNE = I.NATURE_RUNE;
  EARTH_RUNE = I.EARTH_RUNE;
  staff = definePoweredStaff(api, {
    name: NAME,
    chargesKey: CHARGES_KEY,
    maxCharges: MAX_CHARGES,
    pairs: [[CHARGED, UNCHARGED]],
    maxHit: magicMaxHit,
    attackSpeed: ATTACK_SPEED,
    range: ATTACK_RANGE,
    levelRequired: 1, // the wield requirements are the item's own
    spell: (c) => ({
      castAnimation: () => new c.Animation(CAST_ANIMATION),
      startGraphic: () => new c.Graphic(LOOK.casting, 0, IMPACT_HEIGHT),
      castSound: () => CAST_SOUND,
      castProjectile: (cast, castOn) => projectile(cast, castOn),
    }),
    hitDelay: (attacker, target) => ticksFor(projectileEnd(attacker, target)),
    impact: (attacker, target, accurate) => {
      const end = projectileEnd(attacker, target);
      return accurate ? { graphic: new core.Graphic(LOOK.impact, end, IMPACT_HEIGHT), areaSound: { id: IMPACT_SOUND, delay: end } } : null;
    },
    chargeUsed: (player, _item, left) => {
      if (left > 0 && left % WARNING_EVERY === 0) player.sendMessage(`Your ${NAME} has ${left.toLocaleString("en-US")} charges left.`);
    },
    noChargesMessage: `Your ${NAME} has no charges! You need to charge it with runes.`,
    ranOutMessage: `Your ${NAME} has run out of charges.`,
  });
}

function magicMaxHit(player) {
  return Math.max(3, Math.floor((player.getSkillManager().getCurrentLevel(core.Skill.MAGIC) - 15) / 3) + 3);
}

function projectileEnd(from, to) {
  return PROJECTILE.BASE + Math.max(1, distance(from, to, core.CombatPosition)) * PROJECTILE.PER_TILE;
}

function projectile(from, to) {
  return core.Projectile.createProjectile(from, to, LOOK.projectile, PROJECTILE.START, projectileEnd(from, to),
    PROJECTILE.START_HEIGHT / 4, PROJECTILE.END_HEIGHT / 4).withAngle(PROJECTILE.ANGLE).withProgress(PROJECTILE.PROGRESS);
}

const weaponOf = (player) => player.getEquipment().getItems()[core.Equipment.WEAPON_SLOT] ?? null;
const wielded = (player) => staff.wields(player);
const charged = (player) => staff.wields(player, true) && staff.chargesOf(weaponOf(player)) > 0;

// ------------------------------------------------------------------ combat

/** The style's method: the powered staff's spell for Magic, a charge-paying melee or ranged method otherwise. */
function resolve(attacker) {
  if (!attacker?.isPlayer?.()) return null;
  const player = attacker.getAsPlayer();
  if (!wielded(player)) return null;
  const type = player.getFightType().getBonusType();
  if (type === ATTACK_TYPE_MAGIC) return staff.resolver.resolve(attacker);
  return type === ATTACK_TYPE_MELEE ? melee() : ranged();
}

function melee() {
  if (meleeMethod) return meleeMethod;
  meleeMethod = new (class extends core.MeleeCombatMethod {
    canAttack(character) {
      const player = character.getAsPlayer();
      if (charged(player)) return true;
      player.sendMessage(`Your ${NAME} has no charges! You need to charge it with runes.`);
      return false;
    }
    canPursue(character) { return charged(character.getAsPlayer()); }
    attackDistance() { return ATTACK_RANGE; }
    start(character, target) {
      character.performAnimation(new core.Animation(character.getAttackAnim(target)));
      staff.useCharge(character.getAsPlayer());
    }
  })();
  return meleeMethod;
}

function ranged() {
  if (rangedMethod) return rangedMethod;
  rangedMethod = new (class extends core.RangedCombatMethod {
    start(character, target) {
      character.performAnimation(new core.Animation(CAST_ANIMATION));
      character.performGraphic(new core.Graphic(LOOK.casting, 0, IMPACT_HEIGHT));
      projectile(character, target).sendProjectile();
      staff.useCharge(character.getAsPlayer());
    }
    hits(character, target) { return [new core.PendingHit(character, target, this, 0)]; }
  })();
  return rangedMethod;
}

/** The ranged style fires charges: the base method asks the ammunition handlers whether it can attack. */
function checkAmmo(player, _amount, silent) {
  if (!wielded(player)) return null;
  if (charged(player)) return true;
  if (!silent) player.sendMessage(`Your ${NAME} has no charges! You need to charge it with runes.`);
  return false;
}

/** The shot already paid its charge in start(); answering true keeps the base method from paying ammunition. */
function decrementAmmo(player) {
  return wielded(player);
}

// ------------------------------------------------------------------ charges

const getCharges = (item) => staff.chargesOf(item);

function refresh(player, item) {
  const container = player.getInventory().getItems().includes(item) ? player.getInventory()
    : player.getEquipment().getItems().includes(item) ? player.getEquipment() : null;
  if (!container) return;
  container.refreshItems();
  if (container === player.getEquipment()) player.getUpdateFlag()?.flag?.(core.Flag.APPEARANCE);
}

function isReprisal(id) { return id === CHARGED || id === UNCHARGED; }

function charge(player, item) {
  const current = getCharges(item);
  if (current >= MAX_CHARGES) {
    player.sendMessage(`Your ${NAME} cannot hold any more charges.`);
    return;
  }
  const inventory = player.getInventory();
  const batches = (amountOf) => Math.min(
    Math.floor(amountOf(NATURE_RUNE) / NATURE_RUNES_PER_CHARGE),
    Math.floor(amountOf(EARTH_RUNE) / EARTH_RUNES_PER_CHARGE),
    MAX_CHARGES - current,
  );
  const affordable = batches((id) => plainAmount(inventory, id));
  if (affordable <= 0) {
    player.sendMessage(batches((id) => inventory.getAmount(id)) > 0 ? PRESET_TEXT : "You need nature runes and earth runes to charge this.");
    return;
  }
  takePlain(inventory, NATURE_RUNE, affordable * NATURE_RUNES_PER_CHARGE);
  takePlain(inventory, EARTH_RUNE, affordable * EARTH_RUNES_PER_CHARGE);
  staff.setCharges(item, current + affordable);
  refresh(player, item);
  player.sendMessage(`You add ${affordable} charge${affordable === 1 ? "" : "s"} to your ${NAME}. It now has ${(current + affordable).toLocaleString("en-US")} charges.`);
}

function chargeWithRunes(event) {
  const { player, usedItemId, usedWithItemId, usedItem, usedWithItem } = event;
  const left = isReprisal(usedItemId);
  if (!left && !isReprisal(usedWithItemId)) return;
  const other = left ? usedWithItemId : usedItemId;
  if (other !== NATURE_RUNE && other !== EARTH_RUNE) return;
  event.handled = true;
  if (restricted(left ? usedWithItem : usedItem)) {
    player.sendMessage(PRESET_TEXT);
    return;
  }
  charge(player, left ? usedItem : usedWithItem);
}

function check({ player, item }) {
  if (!isReprisal(item?.getId?.())) return false;
  player.sendMessage(`Your ${NAME} has ${getCharges(item).toLocaleString("en-US")} charges.`);
  return true;
}

function uncharge({ player, item }) {
  if (item?.getId?.() !== CHARGED) return false;
  const current = getCharges(item);
  if (current <= 0) {
    player.sendMessage(`Your ${NAME} has no charges to remove.`);
    return true;
  }
  const inventory = player.getInventory();
  const refunds = [new core.Item(NATURE_RUNE, current * NATURE_RUNES_PER_CHARGE), new core.Item(EARTH_RUNE, current * EARTH_RUNES_PER_CHARGE)];
  if (!refundsFit(inventory, refunds)) {
    player.sendMessage(`Your inventory is too full to uncharge your ${NAME}.`);
    return true;
  }
  for (const refund of refunds) inventory.addItem(refund);
  staff.setCharges(item, 0);
  refresh(player, item);
  player.sendMessage(`You uncharge your ${NAME} and regain its runes.`);
  return true;
}

module.exports = {
  name: "NaturesReprisal",
  description: "Adds Nature's reprisal (Raging Echoes): Melee, Ranged and Magic styles from 7 tiles, charged with nature and earth runes.",
  members: true,
  _test: { resolve, magicMaxHit, charge, check, uncharge, chargeWithRunes, checkAmmo, decrementAmmo, getCharges, CHARGES_KEY, MAX_CHARGES },
  register(pluginApi) {
    initialize(pluginApi);
    pluginApi.onItemOnItem(chargeWithRunes, { noted: false });
    pluginApi.onItemAction(NAME, { Check: check, Uncharge: uncharge });
    pluginApi.onItemAction(`${NAME} (uncharged)`, { Check: check });
    pluginApi.registerCombatMethodResolver({ resolve });
    pluginApi.registerRangedAmmoHandler({ checkAmmo, decrementAmmo });
    pluginApi.onCustomEvent("powered-staff:spell", (request) => staff.answerSpell(request));
    pluginApi.onCustomEvent("item:fill-charges", (event) => staff.fillCharges(event));
  },
};
