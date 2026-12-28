"use strict";

/**
 * Nature's reprisal (Raging Echoes League; Wiki: Nature's reprisal): a two-handed weapon from the Echo Hespori
 * that attacks with all three combat styles (Melee stab, Ranged, Magic) from 7 tiles, melee included, every 5 ticks
 * (Ranged is Rapid, 4).
 * Charged with 1 nature rune and 5 earth runes a charge, up to 5,000 charges (Uncharge returns the runes).
 * Magic max hit: floor((Magic - 15) / 3) + 3, a trident of the swamp's, the weapon's 12% magic damage on top.
 * Its combat tab is the cache's "tribrid" category (Melee, Ranged, Magic), the TRIBRID weapon interface.
 *
 * Recorded (rsprox_transcripts/227/910501, 910506, 910522, 910619, 910629, Leagues V, where the weapon was used):
 * every style attacks with player sequence 11915 and synth sound 9925; the player spotanim, projectile and impact
 * are 3070 / 3073 / 3076 (Magic), 3071 / 3074 / 3077 (Ranged) and 3072 / 3075 / 3078 (Melee). The projectile starts
 * at 30, ends at 46 + 10 a tile (angle 150, progress 90, height 31), the impact spotanim (height 124) and the area
 * sound 9926 (range 10) are delayed to its end, a splash is spotanim 85 with area sound 227, and a hit lands
 * ticksFor(end) ticks later (+2 at one tile, +3 at three), melee included. Charging asks "How many charges would you
 * like to give to the Nature's reprisal? (0 - N)" (N: what the runes buy), then a box "You feed the Nature's
 * reprisal, giving it N charges. New total: N" with sequence 11899, spotanim 1250 (delay 35, height 120) and synth
 * sound 9928; without the runes "You need one nature rune and five earth runes to feed the Nature's reprisal.".
 * Check's text is the recorded one. Ours: a charge is spent by every attack of every style, and the charges-left
 * and Uncharge messages. Combat styles: Melee Stab/Aggressive, Ranged Rapid (4 ticks), Magic Defensive (Wiki).
 * The 1/15 drop (30th kill guaranteed) is data/league-5-echo-equipment.json's. Raging Echoes ended 22 January 2025.
 */
const { definePoweredStaff, refundsFit, restricted, plainAmount, takePlain, PRESET_TEXT, distance, ticksFor, hitDelayFor } = require("./PoweredStaff");

const CHARGES_KEY = "natures-reprisal-charges";
const MAX_CHARGES = 5000;
const NATURE_RUNES_PER_CHARGE = 1;
const EARTH_RUNES_PER_CHARGE = 5;
const ATTACK_SPEED = 5;
const ATTACK_RANGE = 7;
const WARNING_EVERY = 100;
const NAME = "Nature's reprisal";

const ATTACK_ANIMATION = 11915;
const ATTACK_SOUND = 9925;
const HIT_SOUND = 9926;
const SPLASH = { graphic: 85, sound: 227 };
const LOOKS = { // spotanim on the attacker, projectile, impact spotanim
  magic: { cast: 3070, projectile: 3073, impact: 3076 },
  ranged: { cast: 3071, projectile: 3074, impact: 3077 },
  melee: { cast: 3072, projectile: 3075, impact: 3078 },
};
const PROJECTILE = { START: 30, BASE: 46, PER_TILE: 10, HEIGHT: 31, ANGLE: 150, PROGRESS: 90 };
const IMPACT_HEIGHT = 124;
const IMPACT_SOUND_RANGE = 10;
const CHARGE = { animation: 11899, graphic: 1250, graphicDelay: 35, graphicHeight: 120, sound: 9928 };
const NO_RUNES = `You need one nature rune and five earth runes to feed the ${NAME}.`;
const NO_CHARGES = `Your ${NAME} has no charges! You need to charge it with runes.`;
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
const format = (n) => n.toLocaleString("en-US");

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
    called: NAME,
    chargesKey: CHARGES_KEY,
    maxCharges: MAX_CHARGES,
    pairs: [[CHARGED, UNCHARGED]],
    maxHit: magicMaxHit,
    attackSpeed: ATTACK_SPEED,
    range: ATTACK_RANGE,
    levelRequired: 1, // the wield requirements are the item's own
    spell: (c) => ({
      castAnimation: () => new c.Animation(ATTACK_ANIMATION),
      startGraphic: () => new c.Graphic(LOOKS.magic.cast),
      castSound: () => ATTACK_SOUND,
      castProjectile: (cast, castOn) => projectile(cast, castOn, LOOKS.magic),
    }),
    hitDelay: (attacker, target) => hitDelayFor(core, target, ticksFor(projectileEnd(attacker, target))),
    impact: (attacker, target, accurate) => impactOf(attacker, target, accurate, LOOKS.magic),
    chargeUsed: (player, _item, left) => {
      if (left > 0 && left % WARNING_EVERY === 0) player.sendMessage(`Your ${NAME} has ${format(left)} charges left.`);
    },
    noChargesMessage: NO_CHARGES,
    ranOutMessage: `Your ${NAME} has run out of charges.`,
  });
}

function magicMaxHit(player) {
  return Math.max(3, Math.floor((player.getSkillManager().getCurrentLevel(core.Skill.MAGIC) - 15) / 3) + 3);
}

function projectileEnd(from, to) {
  return PROJECTILE.BASE + Math.max(1, distance(from, to, core.CombatPosition)) * PROJECTILE.PER_TILE;
}

function projectile(from, to, look) {
  return core.Projectile.createProjectile(from, to, look.projectile, PROJECTILE.START, projectileEnd(from, to),
    PROJECTILE.HEIGHT / 4, PROJECTILE.HEIGHT / 4).withAngle(PROJECTILE.ANGLE).withProgress(PROJECTILE.PROGRESS);
}

/** The recorded impact: the style's spotanim and area sound on a hit, a splash otherwise, both at the projectile's end. */
function impactOf(attacker, target, accurate, look) {
  const end = projectileEnd(attacker, target);
  return accurate
    ? { graphic: new core.Graphic(look.impact, end, IMPACT_HEIGHT), areaSound: { id: HIT_SOUND, delay: end } }
    : { graphic: new core.Graphic(SPLASH.graphic, end, IMPACT_HEIGHT), areaSound: { id: SPLASH.sound, delay: end } };
}

function sendImpact(attacker, target, accurate, look) {
  const impact = impactOf(attacker, target, accurate, look);
  target.performGraphic(impact.graphic);
  const at = target.getLocation?.();
  if (at) {
    core.Sounds.playAreaSound({
      soundId: impact.areaSound.id, x: at.getX(), y: at.getY(), level: at.getZ(), delay: impact.areaSound.delay, radius: IMPACT_SOUND_RANGE,
    });
  }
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

/** Melee and Ranged attack like Magic does: a recorded projectile from up to 7 tiles, landing with it, one charge each. */
function styleMethod(Base, look) {
  return new (class extends Base {
    canAttack(character, target) {
      const player = character.getAsPlayer();
      if (!charged(player)) player.sendMessage(NO_CHARGES);
      else if (!staff.refusesPlayer(player, target)) return true;
      player.getCombat().reset();
      return false;
    }
    canPursue(character) { return charged(character.getAsPlayer()); }
    shouldRenew(character) { return charged(character.getAsPlayer()); }
    attackDistance() { return ATTACK_RANGE; }
    start(character, target) {
      character.performAnimation(new core.Animation(ATTACK_ANIMATION));
      character.performGraphic(new core.Graphic(look.cast));
      projectile(character, target, look).sendProjectile();
      core.Sounds.sendSound(character, new core.Sound(ATTACK_SOUND, 1, 0, 0));
      staff.useCharge(character.getAsPlayer());
    }
    hits(character, target) {
      const hit = new core.PendingHit(character, target, this, hitDelayFor(core, target, ticksFor(projectileEnd(character, target))));
      sendImpact(character, target, hit.isAccurate(), look);
      return [hit];
    }
  })();
}

const melee = () => meleeMethod ?? (meleeMethod = styleMethod(core.MeleeCombatMethod, LOOKS.melee));
const ranged = () => rangedMethod ?? (rangedMethod = styleMethod(core.RangedCombatMethod, LOOKS.ranged));

/** The ranged style fires charges: the base method asks the ammunition handlers whether it can attack. */
function checkAmmo(player, _amount, silent) {
  if (!wielded(player)) return null;
  if (charged(player)) return true;
  if (!silent) player.sendMessage(NO_CHARGES);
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

const held = (player, item) => player.getInventory().getItems().includes(item) || player.getEquipment().getItems().includes(item);

/** Most charges the plain runes in the inventory buy, within the room left (`amountOf` counts runes of an id). */
function affordable(amountOf, current) {
  return Math.min(
    Math.floor(amountOf(NATURE_RUNE) / NATURE_RUNES_PER_CHARGE),
    Math.floor(amountOf(EARTH_RUNE) / EARTH_RUNES_PER_CHARGE),
    MAX_CHARGES - current,
  );
}

/** A rune used on the weapon: the count prompt (recorded), capped by what the runes buy and the room left. */
function charge(player, item) {
  const current = getCharges(item);
  if (current >= MAX_CHARGES) {
    player.sendMessage(`Your ${NAME} cannot hold any more charges.`);
    return;
  }
  const inventory = player.getInventory();
  const most = affordable((id) => plainAmount(inventory, id), current);
  if (most <= 0) {
    player.sendMessage(affordable((id) => inventory.getAmount(id), current) > 0 ? PRESET_TEXT : NO_RUNES);
    return;
  }
  player.setEnteredAmountAction({ acceptsZero: true, execute: (amount) => feed(player, item, amount) });
  player.getPacketSender().sendEnterAmountPrompt(`How many charges would you like to give to the ${NAME}? (0 - ${format(most)})`);
}

function feed(player, item, amount) {
  if (!Number.isInteger(amount) || amount <= 0 || !held(player, item)) return;
  const inventory = player.getInventory();
  const current = getCharges(item);
  const added = Math.min(amount, affordable((id) => plainAmount(inventory, id), current));
  if (added <= 0) {
    player.sendMessage(NO_RUNES);
    return;
  }
  takePlain(inventory, NATURE_RUNE, added * NATURE_RUNES_PER_CHARGE);
  takePlain(inventory, EARTH_RUNE, added * EARTH_RUNES_PER_CHARGE);
  staff.setCharges(item, current + added);
  refresh(player, item);
  player.performAnimation(new core.Animation(CHARGE.animation));
  player.performGraphic(new core.Graphic(CHARGE.graphic, CHARGE.graphicDelay, CHARGE.graphicHeight));
  core.Sounds.sendSound(player, new core.Sound(CHARGE.sound, 1, 0, 0));
  player.getDialogueManager().startDialogues(new core.DialogueChainBuilder().add(new core.ItemStatementDialogue(0, CHARGED,
    `You feed the ${NAME}, giving it ${format(added)} charge${added === 1 ? "" : "s"}. New total: ${current + added}`)));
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
  player.sendMessage(`Your ${NAME} has ${format(getCharges(item))} charges.`);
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
  _test: { resolve, magicMaxHit, charge, feed, check, uncharge, chargeWithRunes, checkAmmo, decrementAmmo, getCharges, CHARGES_KEY, MAX_CHARGES },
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
