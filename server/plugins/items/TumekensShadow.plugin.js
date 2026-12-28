"use strict";

/**
 * Tumeken's shadow (https://oldschool.runescape.wiki/w/Tumeken%27s_shadow).
 *
 * A powered staff with a built-in spell: max hit floor(Magic / 3) + 1,
 * an attack every 5 ticks from 8 tiles (10 on Longrange), one charge a cast. Its styles are the
 * powered staff's (cache weapon category 24). Its passive triples the magic attack and magic
 * damage bonuses of the worn gear (damage capped at 100%) and quadruples them inside the Tombs of
 * Amascut, for that spell only: one from the spellbook, clicked with the staff in hand, gets the worn
 * bonuses as they are. It works on other players only where powered staves do (PoweredStaff.js), and
 * on them the passive multiplies nothing. Casting gives the usual damage-based Magic experience.
 *
 * Charged with two soul runes and five chaos runes a charge, up to 20,000; aether runes can stand
 * in for soul runes. Uncharging returns every rune paid but the aether runes (Wiki).
 *
 * The cast (rsprox captures): TOA_SOT_CAST_B (9493) with TUMEKENS_SHADOW_CASTING / _TRAVEL /
 * _IMPACT (2125-2127) and sound 6410.
 *
 * Whether the player is in the tombs is the raid's to answer: it emits
 * `toa:in-tombs` { player, inside: false } and the Tombs of Amascut plugin sets `inside`.
 */

const CHARGES_KEY = "tumekens-shadow-charges";
/**
 * Aether runes paid for the charges still on the staff (Wiki: they "will not be refunded if the staff is uncharged").
 * Read through aetherOf, which caps it at two a charge, so casts spend the soul-rune share last.
 */
const AETHER_KEY = "tumekens-shadow-aether-runes";
const MAX_CHARGES = 20000;
const SOULS_PER_CHARGE = 2;
const CHAOS_PER_CHARGE = 5;
const INVENTORY_TOO_FULL = "Your inventory is too full to hold the runes.";

const ANIMATION_CAST = 9493;
const GRAPHIC = { CASTING: 2125, TRAVEL: 2126, IMPACT: 2127 };
const ATTACK_SPEED = 5;
const ATTACK_RANGE = 8;
const LONGRANGE_EXTRA = 2;
const MAX_MAGIC_DAMAGE = 100;
const SOUND_CAST = 6410;
// Captures 1846, 1885, 3285, 3299, 3340: a `sound_area id=1460 range=10` at the target in 672 casts.
const SOUND_IMPACT = 1460;
// The projectile (rsprox captures): it leaves after 56 client cycles and takes 16 more plus 10 a
// tile, with angle 32 and progress 40. Heights are sent times four (248 and 124; captured 250, 124).
const PROJECTILE = { DELAY: 56, LENGTH: 16, PER_TILE: 10, START_HEIGHT: 62, END_HEIGHT: 31, ANGLE: 32, PROGRESS: 40 };

const MAGIC_ATTACK = 3; // BonusManager.ATTACK_MAGIC
const MAGIC_DAMAGE = 12; // BonusManager.MAGIC_STRENGTH among the "other" bonuses

const BankCharges = require("./BankCharges");
const { definePoweredStaff, distance, restricted, plainAmount, takePlain, PRESET_TEXT, isPoweredStaffSpell } = require("./PoweredStaff");

let api = null;
let staff = null;

function core() {
  return api.core;
}

function ids() {
  return core().ItemIdentifiers;
}

function plural(amount, word) {
  return `${amount.toLocaleString()} ${word}${amount === 1 ? "" : "s"}`;
}

function wieldsShadow(player, chargedOnly = false) {
  return staff.wields(player, chargedOnly);
}

function chargesOf(item) {
  return staff.chargesOf(item);
}

function inTombs(player) {
  const query = { player, inside: false };
  api.emitCustomEvent("toa:in-tombs", query);
  return query.inside === true;
}

// ------------------------------------------------------------------ combat

function travelCycles(from, to) {
  return PROJECTILE.DELAY + PROJECTILE.LENGTH + distance(from, to, core().CombatPosition) * PROJECTILE.PER_TILE;
}

function look({ Animation, Graphic, GraphicHeight, Projectile }) {
  return {
    castAnimation: () => new Animation(ANIMATION_CAST),
    startGraphic: () => new Graphic(GRAPHIC.CASTING),
    castProjectile: (cast, castOn) => Projectile.createProjectile(cast, castOn, GRAPHIC.TRAVEL, PROJECTILE.DELAY,
      travelCycles(cast, castOn), PROJECTILE.START_HEIGHT, PROJECTILE.END_HEIGHT)
      .withAngle(PROJECTILE.ANGLE).withProgress(PROJECTILE.PROGRESS),
    castSound: () => SOUND_CAST,
    impactSound: () => SOUND_IMPACT,
    endGraphic: () => new Graphic(GRAPHIC.IMPACT, GraphicHeight.HIGH),
  };
}

/** The passive depends on being in the tombs, so it is refreshed for the cast. */
function canAttack(player) {
  api.getBonusManager().update(player);
  return true;
}

function defineShadow() {
  const I = ids();
  return definePoweredStaff(api, {
    name: "Tumeken's shadow",
    called: "Tumeken's shadow",
    chargesKey: CHARGES_KEY,
    maxCharges: MAX_CHARGES,
    pairs: [[I.TUMEKENS_SHADOW, I.TUMEKENS_SHADOW_UNCHARGED_]],
    maxHit: (player) => Math.floor(player.getSkillManager().getCurrentLevel(core().Skill.MAGIC) / 3) + 1,
    attackSpeed: ATTACK_SPEED,
    range: ATTACK_RANGE,
    spell: look,
    // The hit lands as the slow projectile arrives.
    hitDelay: (attacker, target) => Math.max(1, Math.floor(travelCycles(attacker, target) / 30)),
    canAttack,
    emptied: (player) => api.getBonusManager().update(player),
    noChargesMessage: "Tumeken's shadow has no charges! You need to charge it with soul runes and chaos runes.",
    ranOutMessage: "Your Tumeken's shadow has run out of charges.",
  });
}

/**
 * Whether the passive counts. Wiki (Tumeken's shadow, revision 15411592): it is "exclusive to its built-in spell", and
 * where the staff can be used against players "the multiplier does not apply for balancing reasons". The worn totals,
 * which have no target or spell, have it while the staff is charged. The cast that spends the last charge has it too:
 * the staff in hand is already the uncharged one when that cast is rolled.
 */
function passiveCounts(player, target, spell) {
  if (target?.isPlayer?.() === true) return false;
  return spell ? isPoweredStaffSpell(spell) && wieldsShadow(player) : wieldsShadow(player, true);
}

/** The passive: worn magic attack and damage x3 (x4 in the tombs), damage capped at 100%. */
function shadowBonuses({ player, bonuses, target, spell }) {
  if (!passiveCounts(player, target, spell)) return;
  const multiplier = inTombs(player) ? 4 : 3;
  bonuses[MAGIC_ATTACK] *= multiplier;
  bonuses[MAGIC_DAMAGE] = Math.min(MAX_MAGIC_DAMAGE, bonuses[MAGIC_DAMAGE] * multiplier);
}

/** Whether a hit on `target` with `spell` counts other bonuses than the worn totals. */
function shadowBonusesDiffer(player, target, spell) {
  return passiveCounts(player, target, spell) !== wieldsShadow(player, true);
}

// ------------------------------------------------------------------ charges

function aetherOf(item) {
  const paid = Number(item?.getMetaValue?.(AETHER_KEY)) || 0;
  return Math.max(0, Math.min(Math.floor(paid), chargesOf(item) * SOULS_PER_CHARGE));
}

/** The soul runes an uncharge would give back: every soul share not paid in aether runes. */
function soulRefund(item, charges = chargesOf(item)) {
  return Math.max(0, charges * SOULS_PER_CHARGE - aetherOf(item));
}

function setCharges(player, item, charges, aether = 0) {
  staff.setCharges(item, charges);
  item.setMetaValue(AETHER_KEY, charges > 0 && aether > 0 ? aether : undefined);
  player.getInventory().refreshItems();
}

/**
 * Two soul runes and five chaos runes a charge, as many as the inventory affords. Aether runes
 * count as soul runes (Wiki: "Aether runes can be used in place of soul runes"); plain soul runes
 * go first. The aether runes paid are kept on the staff, since Uncharge doesn't refund them.
 */
function chargeShadow(event) {
  const { player } = event;
  const I = ids();
  const shadowIds = [I.TUMEKENS_SHADOW, I.TUMEKENS_SHADOW_UNCHARGED_];
  const shadow = shadowIds.includes(event.usedItemId) ? event.usedItem : event.usedWithItem;
  if (!shadow) return false;
  const inventory = player.getInventory();
  // Preset copies never pay: Uncharge refunds plain runes, so they would come back bankable.
  if (restricted(shadow === event.usedItem ? event.usedWithItem : event.usedItem)) {
    player.sendMessage(PRESET_TEXT);
    return true;
  }
  const current = chargesOf(shadow);
  if (current >= MAX_CHARGES) {
    player.sendMessage("Your Tumeken's shadow is already fully charged.");
    return true;
  }
  const batches = (count) => Math.min(
    Math.floor((count(I.SOUL_RUNE) + count(I.AETHER_RUNE)) / SOULS_PER_CHARGE),
    Math.floor(count(I.CHAOS_RUNE) / CHAOS_PER_CHARGE),
    MAX_CHARGES - current,
  );
  const affordable = batches((id) => plainAmount(inventory, id));
  if (affordable < 1 && batches((id) => inventory.getAmount(id)) >= 1) {
    player.sendMessage(PRESET_TEXT);
    return true;
  }
  if (affordable < 1) {
    player.sendMessage("You need two soul runes and five chaos runes for each charge.");
    return true;
  }
  const souls = Math.min(plainAmount(inventory, I.SOUL_RUNE), affordable * SOULS_PER_CHARGE);
  if (souls > 0) takePlain(inventory, I.SOUL_RUNE, souls);
  const aether = affordable * SOULS_PER_CHARGE - souls;
  if (aether > 0) takePlain(inventory, I.AETHER_RUNE, aether);
  takePlain(inventory, I.CHAOS_RUNE, affordable * CHAOS_PER_CHARGE);
  setCharges(player, shadow, current + affordable, aetherOf(shadow) + aether);
  player.sendMessage(current === 0
    ? `You apply ${plural(affordable, "charge")} to your Tumeken's shadow.`
    : `You apply an additional ${plural(affordable, "charge")} to your Tumeken's shadow. It now has ${plural(current + affordable, "charge")} in total.`);
  return true;
}

function checkShadow({ player, item }) {
  player.sendMessage(`Your Tumeken's shadow has ${plural(chargesOf(item), "charge")} remaining.`);
  return true;
}

/**
 * Whether the whole refund fits. Runes stack only onto the same metadata, so a preset stack isn't
 * room, and each new stack needs a slot of its own.
 */
function refundFits(inventory, charges, souls) {
  const { Item } = core();
  const I = ids();
  const refund = [new Item(I.SOUL_RUNE, souls), new Item(I.CHAOS_RUNE, charges * CHAOS_PER_CHARGE)].filter((rune) => rune.getAmount() > 0);
  const meta = (item) => JSON.stringify(item.getMeta() ?? null);
  const hasStack = (rune) => inventory.getValidItems().some((item) => item.getId() === rune.getId() && meta(item) === meta(rune));
  return inventory.getFreeSlots() >= refund.filter((rune) => !hasStack(rune)).length
    && refund.every((rune) => inventory.getAddableAmount(rune) >= rune.getAmount());
}

function unchargeShadow({ player, item }) {
  const { Item } = core();
  const I = ids();
  const charges = chargesOf(item);
  if (charges <= 0) {
    player.sendMessage("Your Tumeken's shadow has no charges to remove.");
    return true;
  }
  const inventory = player.getInventory();
  if (!refundFits(inventory, charges, soulRefund(item, charges))) {
    player.sendMessage(INVENTORY_TOO_FULL);
    return true;
  }
  const staffId = item.getId();
  api.sendMultiChatboxPrompt(player, "Uncharge all the charges from your staff?", "Yes.", () => {
    // The prompt can sit open while the items change. Wielding clones the staff, and a removed
    // object keeps its charges, so only the object still carried can pay.
    const carried = [inventory, player.getEquipment()].some((container) => container.getItems().includes(item));
    const left = chargesOf(item);
    if (!carried || item.getId() !== staffId || left <= 0) return;
    const souls = soulRefund(item, left);
    if (!refundFits(inventory, left, souls)) {
      player.sendMessage(INVENTORY_TOO_FULL);
      return;
    }
    if (souls > 0) inventory.addItem(new Item(I.SOUL_RUNE, souls));
    inventory.addItem(new Item(I.CHAOS_RUNE, left * CHAOS_PER_CHARGE));
    setCharges(player, item, 0);
    // No capture of an aether-charged uncharge: with no soul runes back the message names only the chaos runes.
    const regained = souls > 0 ? `${plural(souls, "soul rune")} and ${plural(left * CHAOS_PER_CHARGE, "chaos rune")}` : plural(left * CHAOS_PER_CHARGE, "chaos rune");
    player.sendMessage(`You uncharge your Tumeken's shadow, regaining ${regained} in the process.`);
  }, "No.", () => {});
  return true;
}

/** From the bank only soul runes pay the soul share; the aether runes paid before stay noted on the staff. */
const BANK_CHARGES = {
  group: 4329, attribute: "bank-charges:tumekens-shadow", max: MAX_CHARGES,
  materials: [["SOUL_RUNE", SOULS_PER_CHARGE], ["CHAOS_RUNE", CHAOS_PER_CHARGE]],
  read: chargesOf, write: (item, charges, player) => setCharges(player, item, charges, aetherOf(item)),
};

module.exports = {
  name: "TumekensShadow",
  description: "Adds Tumeken's shadow as a built-in-spell powered staff that triples magic bonuses, quadruples them in the Tombs of Amascut, and is used on players only in some minigames, without that boost.",
  members: true,
  register(pluginApi) {
    api = pluginApi;
    staff = defineShadow();
    pluginApi.registerCombatMethodResolver(staff.resolver);
    pluginApi.onCustomEvent("item:fill-charges", staff.fillCharges);
    BankCharges.register(pluginApi, BANK_CHARGES);
    pluginApi.registerBonusProvider({ apply: shadowBonuses, differsAgainst: shadowBonusesDiffer });
    for (const rune of ["Soul rune", "Aether rune", "Chaos rune"]) {
      pluginApi.onItemOnItem(rune, "Tumeken's shadow", chargeShadow);
      pluginApi.onItemOnItem(rune, "Tumeken's shadow (uncharged)", chargeShadow);
    }
    pluginApi.onItemAction("Tumeken's shadow", { Check: checkShadow, Uncharge: unchargeShadow });
  },
  /** Where a staff keeps its charges (::maxgear fills it). */
  CHARGES_KEY,
};
