"use strict";

/**
 * Accursed sceptre (docs/powered-staves.md; https://oldschool.runescape.wiki/w/Accursed_sceptre,
 * https://oldschool.runescape.wiki/w/Thammaron%27s_sceptre).
 *
 * Wiki: a powered staff casting every 4 ticks from 7 tiles (9 on Longrange), max hit
 * floor(Magic / 3) - 6, 70 Magic. Revenant ether powers it: the first 1,000 are a deposit that
 * activates it, then up to 16,000 more are charges, one a cast. Emptied, it keeps the deposit
 * and stays activated. Uncharging returns every ether, deposit included. Its Swap option turns it
 * into the (a) version, which autocasts spellbook spells instead of casting a built-in one. Either
 * version, charged, gives 50% more magic accuracy and damage against NPCs in the Wilderness, at a
 * charge an attack. Its special, Condemn, is plugins/combat/specials/AccursedSceptre.SpecialAttack.js.
 *
 * Thammaron's sceptre, the weapon it is made from, runs the same ether rules and the same built-in
 * spell with a max hit of floor(Magic / 3) - 8 and 60 Magic, and has no special (Wiki: Thammaron's
 * sceptre). Dismantling an uncharged one gives 7,500 revenant ether.
 *
 * rsprox (captures 1703, 3126, 3994, 4096, 4101): ether on the sceptre asks "How many ether would
 * you like to add? (0 - N)" (with the busy varbit); "You use 1,000 ether to activate the weapon."
 * and "You add a further N revenant ether to your weapon, giving it a total of N charges." for an
 * unactivated one, "You add N revenant ether to your weapon, giving it a total of N charges."
 * after; Check: "Your sceptre has N charges left powering it."; empty: "There is not enough
 * revenant ether left powering your sceptre.". No capture shows its built-in spell; it uses the
 * powered staff cast (human_castwave_staff_walkmerge, 11430) and Thammaron's projectile
 * (spells_thammaron01_travel01, 2340), the sceptre it is made from. Dismantle (not captured)
 * splits an unactivated one back into Thammaron's sceptre and the Skull of Vet'ion. Uncharge and
 * Dismantle ask on the destroy prompt first; Thammaron's Dismantle shows its objectbox before that.
 */

const BankCharges = require("./BankCharges");
const UnpaidWeapons = require("./UnpaidWeapons");
const { definePoweredStaff, restricted, PRESET_TEXT, ETHER_PROMPT, UNCHARGE_SOUND, askFirst, dismantleForEther, ANYWHERE } = require("./PoweredStaff");

const CHARGES_KEY = "accursed-sceptre-charges";
// Set only when addEther takes the activation ether: a sceptre from a spawn, load-out or older save has
// no paid reserve to refund or drop (the revenant weapons and the Webweaver bow track theirs the same way).
const DEPOSIT_META = "accursed-sceptre-deposit";
// Set when a sceptre with no paid deposit is emptied: its ether was never paid in, so Dismantle refuses it.
const UNPAID_META = "accursed-sceptre-unpaid";
const MAX_CHARGES = 16000;
const ACTIVATION_ETHER = 1000;
const ATTACK_SPEED = 4;
const ATTACK_RANGE = 7;
// The built-in spell's own level: the lower of the two sceptres' 60 and 70 (the weapons gate their own wielding).
const LEVEL_REQUIRED = 60;
const MAX_HIT_OFFSET = -6;
const THAMMARON_MAX_HIT_OFFSET = -8;
const DISMANTLE_ETHER = 7500;
const WILDERNESS_MULTIPLIER = 1.5;
const BUSY_VARBIT = 12393; // cache gameval busy
const depositOf = (item) => (item?.getMetaValue?.(DEPOSIT_META) === true ? ACTIVATION_ETHER : 0);

const CAST_ANIMATION = 11430; // human_castwave_staff_walkmerge
const PROJECTILE_GRAPHIC = 2340; // spells_thammaron01_travel01
const CAST_SOUND = 178;

let api = null;
let core = null;
/** The sceptre (built-in spell) and its (a) version (spellbook autocast); both hold ether. */
let sceptre = null;
let autocasting = null;

function ids() {
  return core.ItemIdentifiers;
}

function format(amount) {
  return amount.toLocaleString("en-US");
}

function variantOf(id) {
  if (sceptre.isStaff(id)) return sceptre;
  if (autocasting.isStaff(id)) return autocasting;
  return null;
}

// ------------------------------------------------------------------ combat

function isThammarons(id) {
  const I = ids();
  return [I.THAMMARONS_SCEPTRE, I.THAMMARONS_SCEPTRE_U_, I.THAMMARONS_SCEPTRE_A_, I.THAMMARONS_SCEPTRE_AU_].includes(Number(id));
}

function maxHit(player) {
  const offset = isThammarons(sceptre.weaponOf(player)?.getId?.()) ? THAMMARON_MAX_HIT_OFFSET : MAX_HIT_OFFSET;
  return Math.max(0, Math.floor(player.getSkillManager().getCurrentLevel(core.Skill.MAGIC) / 3) + offset);
}

function look({ Animation, Projectile }) {
  return {
    castAnimation: () => new Animation(CAST_ANIMATION),
    castSound: () => CAST_SOUND,
    castProjectile: (cast, castOn) => Projectile.createProjectile(cast, castOn, PROJECTILE_GRAPHIC, 0, 20, 43, 31),
  };
}

function config(pairs, specialId) {
  return {
    name: "Accursed sceptre",
    pvpPlaces: ANYWHERE, // Wiki (both sceptres): unlike the other powered staves, it attacks players anywhere
    chargesKey: CHARGES_KEY,
    maxCharges: MAX_CHARGES,
    pairs,
    maxHit,
    attackSpeed: ATTACK_SPEED,
    range: ATTACK_RANGE,
    levelRequired: LEVEL_REQUIRED,
    spell: look,
    specialId,
    // The deposit stays: an emptied sceptre is still activated.
    swapWhenEmpty: false,
    chargeUsed: paid,
    noChargesMessage: "There is not enough revenant ether left powering your sceptre.",
  };
}

/** The tick each player last paid a charge on: that attack keeps the passive it paid for. */
const paidOn = new WeakMap();

/** A charge was spent (a cast, Condemn, or a spellbook cast with the passive). */
function paid(player) {
  paidOn.set(player, core.World.getProcessCycle());
}

/**
 * The worn, activated sceptre (either version) when its Wilderness passive applies to this target:
 * while it holds a charge, or for the attack that has just paid its last one (paid before its roll).
 */
function passiveStaff(attacker, target) {
  if (!attacker?.isPlayer?.() || !target?.isNpc?.()) return null;
  const player = attacker.getAsPlayer();
  const staff = [sceptre, autocasting].find((s) => s.wields(player, true));
  if (!staff) return null;
  const charged = staff.chargesOf(staff.weaponOf(player)) > 0 || paidOn.get(player) === core.World.getProcessCycle();
  if (!charged) return null;
  return core.Wilderness.isInLocation(target.getLocation()) ? staff : null;
}

/** Wiki: 50% more magic damage against NPCs in the Wilderness. */
function boostMaxHit(request) {
  if (passiveStaff(request.attacker, request.target)) {
    request.maxHit = Math.floor(request.maxHit * WILDERNESS_MULTIPLIER);
  }
}

/** Wiki: and 50% more magic accuracy. */
function boostAccuracy(request) {
  if (passiveStaff(request.attacker, request.target)) {
    request.attackRoll = Math.floor(request.attackRoll * WILDERNESS_MULTIPLIER);
  }
}

/** A spellbook cast with the passive spends a charge, as the built-in spell's own does. */
function spellCast({ player }) {
  const target = player?.getCombat?.()?.getTarget?.();
  const staff = passiveStaff(player, target);
  // A charge already paid this tick (Condemn's, the built-in spell's) covers this attack too.
  if (staff && paidOn.get(player) !== core.World.getProcessCycle()) staff.useCharge(player);
}

function resolveSceptre(attacker) {
  return sceptre.resolver.resolve(attacker);
}

function answerSpell(request) {
  sceptre.answerSpell(request);
  autocasting.answerSpell(request);
}

/** "item:fill-charges": a sceptre handed out ready to use (PvP Arena load-outs) comes activated and full. */
function fillCharges(event) {
  variantOf(event.item?.getId?.())?.fillCharges(event);
}

// ------------------------------------------------------------------ charges

function isActivated(item) {
  const staff = variantOf(item?.getId?.());
  return Boolean(staff?.isCharged(item.getId()));
}

function chargeSceptre(player, item) {
  const staff = variantOf(item.getId());
  const inventory = player.getInventory();
  const ether = inventory.getAmount(ids().REVENANT_ETHER);
  const activated = isActivated(item);
  const deposit = activated ? 0 : ACTIVATION_ETHER;
  if (ether < deposit) {
    player.sendMessage(`You need ${format(ACTIVATION_ETHER)} revenant ether to activate the weapon.`);
    return true;
  }
  const most = Math.min(ether - deposit, MAX_CHARGES - staff.chargesOf(item));
  if (activated && most <= 0) {
    player.sendMessage("Your sceptre cannot hold any more ether.");
    return true;
  }
  const sender = player.getPacketSender();
  sender.sendVarbit(BUSY_VARBIT, 1);
  player.setEnteredAmountAction({
    acceptsZero: true,
    execute: (amount) => {
      sender.sendVarbit(BUSY_VARBIT, 0);
      addEther(player, item, amount);
    },
  });
  sender.sendEnterAmountPrompt(`How many ether would you like to add? (0 - ${format(Math.max(0, most))})`);
  return true;
}

function addEther(player, item, amount) {
  const inventory = player.getInventory();
  if (!inventory.getItems().includes(item)) return;
  const staff = variantOf(item.getId());
  const activated = isActivated(item);
  const deposit = activated ? 0 : ACTIVATION_ETHER;
  const ether = inventory.getAmount(ids().REVENANT_ETHER);
  const current = staff.chargesOf(item);
  const added = Math.max(0, Math.min(Math.floor(Number(amount) || 0), ether - deposit, MAX_CHARGES - current));
  if (ether < deposit || (activated && added <= 0)) return;
  inventory.deleteNumber(ids().REVENANT_ETHER, deposit + added);
  if (!activated) {
    item.setId(staff.chargedByUncharged.get(item.getId()));
    item.setMetaValue(DEPOSIT_META, true);
    player.sendMessage(`You use ${format(ACTIVATION_ETHER)} ether to activate the weapon.`);
  }
  staff.setCharges(item, current + added);
  inventory.refreshItems();
  if (added > 0) {
    player.sendMessage(activated
      ? `You add ${format(added)} revenant ether to your weapon, giving it a total of ${format(current + added)} charges.`
      : `You add a further ${format(added)} revenant ether to your weapon, giving it a total of ${format(current + added)} charges.`);
  }
}

function chargeWithEther(event) {
  const { player, usedItem, usedWithItem, usedItemId, usedWithItemId } = event;
  const item = variantOf(usedItemId) ? usedItem : variantOf(usedWithItemId) ? usedWithItem : null;
  const other = Number(item === usedItem ? usedWithItemId : usedItemId);
  if (!item || other !== ids().REVENANT_ETHER) return;
  event.handled = chargeSceptre(player, item);
}

function checkCharges({ player, item }) {
  player.sendMessage(`Your sceptre has ${format(variantOf(item.getId()).chargesOf(item))} charges left powering it.`);
  return true;
}

/** Wiki: every ether comes back, the activation deposit included. */
function uncharge({ player, item }) {
  if (!isActivated(item) || !player.getInventory().getItems().includes(item)) return false;
  askFirst(api, player, item, ETHER_PROMPT.UNCHARGE_QUESTION, ETHER_PROMPT.UNCHARGE_NOTE, unchargeNow);
  return true;
}

function unchargeNow(player, item) {
  const staff = variantOf(item.getId());
  if (!isActivated(item)) return;
  const inventory = player.getInventory();
  const etherId = ids().REVENANT_ETHER;
  const returned = staff.chargesOf(item) + depositOf(item);
  const refund = new core.Item(etherId, returned);
  if (returned > 0 && inventory.getAddableAmount(refund) < returned) {
    player.sendMessage("You don't have enough inventory space to uncharge your sceptre.");
    return;
  }
  if (returned > 0) inventory.addItem(refund);
  staff.setCharges(item, 0);
  if (!(depositOf(item) > 0)) item.setMetaValue(UNPAID_META, true);
  item.setMetaValue(DEPOSIT_META, undefined);
  item.setId(staff.unchargedByCharged.get(item.getId()));
  inventory.refreshItems();
  player.getPacketSender().sendSound(UNCHARGE_SOUND, 100, 0);
}

/** Swap: the sceptre and its (a) version, charges kept. */
function swap({ player, item }) {
  const I = ids();
  const pairs = new Map([
    [I.ACCURSED_SCEPTRE, I.ACCURSED_SCEPTRE_A_], [I.ACCURSED_SCEPTRE_A_, I.ACCURSED_SCEPTRE],
    [I.ACCURSED_SCEPTRE_U_, I.ACCURSED_SCEPTRE_AU_], [I.ACCURSED_SCEPTRE_AU_, I.ACCURSED_SCEPTRE_U_],
    [I.THAMMARONS_SCEPTRE, I.THAMMARONS_SCEPTRE_A_], [I.THAMMARONS_SCEPTRE_A_, I.THAMMARONS_SCEPTRE],
    [I.THAMMARONS_SCEPTRE_U_, I.THAMMARONS_SCEPTRE_AU_], [I.THAMMARONS_SCEPTRE_AU_, I.THAMMARONS_SCEPTRE_U_],
  ]);
  const next = pairs.get(item?.getId?.());
  if (next === undefined) return false;
  item.setId(next);
  refresh(player);
  return true;
}

/** Swap works worn too: the equipment and appearance follow. */
function refresh(player) {
  player.getInventory().refreshItems();
  player.getEquipment().refreshItems();
  player.getUpdateFlag().flag(core.Flag.APPEARANCE);
}

/**
 * Wiki: the accursed sceptre is Thammaron's sceptre and the Skull of Vet'ion, "and this process is
 * reversible". Dismantle, on the unactivated sceptre, gives both back (the (au) one Thammaron's (au)).
 */
function thammaronsOf(item) {
  const I = ids();
  return new Map([[I.ACCURSED_SCEPTRE_U_, I.THAMMARONS_SCEPTRE_U_], [I.ACCURSED_SCEPTRE_AU_, I.THAMMARONS_SCEPTRE_AU_]]).get(item?.getId?.());
}

function dismantle({ player, item }) {
  if (thammaronsOf(item) === undefined) return false;
  if (restricted(item)) {
    player.sendMessage(PRESET_TEXT);
    return true;
  }
  askFirst(api, player, item, ETHER_PROMPT.DISMANTLE_QUESTION, ETHER_PROMPT.COMPONENTS_NOTE, splitNow);
  return true;
}

function splitNow(player, item) {
  const thammarons = thammaronsOf(item);
  if (thammarons === undefined) return;
  const inventory = player.getInventory();
  if (inventory.getFreeSlots() < 1) {
    player.sendMessage("You don't have enough inventory space to do that.");
    return;
  }
  item.setId(thammarons);
  inventory.addItem(new core.Item(ids().SKULL_OF_VETION, 1));
  inventory.refreshItems();
}

/** Wiki: dismantling an uncharged Thammaron's sceptre yields 7,500 revenant ether. */
function dismantleThammarons({ player, item }) {
  const inventory = player.getInventory();
  if (!isThammarons(item?.getId?.()) || !inventory.getItems().includes(item)) return false;
  if (restricted(item)) {
    player.sendMessage(PRESET_TEXT);
    return true;
  }
  if (item.getMetaValue(UNPAID_META) === true) {
    player.sendMessage("Your sceptre was never activated with ether, so it cannot be dismantled.");
    return true;
  }
  // The objectbox's line, wrapped as live sends it (Ours: the (au) wraps as the (u) does).
  const name = item.getId() === ids().THAMMARONS_SCEPTRE_AU_ ? "Thammaron's sceptre (au)" : "Thammaron's sceptre (u)";
  const text = `${name} will be dismantled for <col=ef1020>7500<br><col=ef1020>Revenant ether</col>.`;
  dismantleForEther(api, player, item, text, dismantleThammaronsNow);
  return true;
}

function dismantleThammaronsNow(player, item) {
  const inventory = player.getInventory();
  if (!isThammarons(item.getId()) || item.getMetaValue(UNPAID_META) === true) return;
  const slot = inventory.getItems().indexOf(item);
  // A copy to put back: the delete empties the slot's own Item (id -1), so restoring `item` restored nothing.
  const kept = item.clone();
  inventory.deleteAtSlot(slot, 1, false);
  const ether = new core.Item(ids().REVENANT_ETHER, DISMANTLE_ETHER);
  if (inventory.getAddableAmount(ether) < DISMANTLE_ETHER) {
    inventory.setItem(slot, kept);
    player.sendMessage("You don't have enough inventory space to dismantle your sceptre.");
    return;
  }
  inventory.addItem(ether);
  inventory.refreshItems();
}

/** Wiki: dying in the Wilderness drops all the ether, even when the sceptre is protected. */
function deathItemDrop(event) {
  const { player, killer, item, location } = event;
  const staff = variantOf(item?.getId?.());
  if (!event.shouldDropItems || !staff || !isActivated(item) || restricted(item)
      || !core.PlayerDeathTask.isPvpDeath(player, killer, location)) return;
  const lost = depositOf(item) + staff.chargesOf(item);
  if (lost > 0) core.PlayerDeathTask.dropLoot(event, new core.Item(ids().REVENANT_ETHER, lost));
  staff.setCharges(item, 0);
  if (!(depositOf(item) > 0)) item.setMetaValue(UNPAID_META, true);
  item.setMetaValue(DEPOSIT_META, undefined);
  item.setId(staff.unchargedByCharged.get(item.getId()));
  // Core already returns kept items; report the ether drop without dropping the sceptre as well.
  if (event.kept) event.handled = true;
}

/** `items:lost-to-pvp-killer` { item, wildernessLevel, lost }: a charged sceptre falls uncharged, as any tradeable item. */
function answerLostToPvpKiller(query) {
  const { item } = query;
  const staff = variantOf(item?.getId?.());
  if (!staff || !isActivated(item) || restricted(item)) return;
  if (new core.Item(staff.unchargedByCharged.get(item.getId()), 1).isPlayerTradeable()) query.lost = true;
}

function defineSceptres() {
  const I = ids();
  sceptre = definePoweredStaff(api, config([[I.ACCURSED_SCEPTRE, I.ACCURSED_SCEPTRE_U_], [I.THAMMARONS_SCEPTRE, I.THAMMARONS_SCEPTRE_U_]], "accursed_sceptre"));
  autocasting = definePoweredStaff(api, config([[I.ACCURSED_SCEPTRE_A_, I.ACCURSED_SCEPTRE_AU_], [I.THAMMARONS_SCEPTRE_A_, I.THAMMARONS_SCEPTRE_AU_]], "accursed_sceptre"));
}

const BANK_CHARGES = {
  ...BankCharges.SHARED.WILDERNESS_WEAPONS, max: MAX_CHARGES, materials: [["REVENANT_ETHER", 1]],
  items: ["THAMMARONS_SCEPTRE", "THAMMARONS_SCEPTRE_A_", "ACCURSED_SCEPTRE", "ACCURSED_SCEPTRE_A_"],
  read: (item) => variantOf(item.getId()).chargesOf(item),
  write: (item, charges) => variantOf(item.getId()).setCharges(item, charges),
};

module.exports = {
  name: "AccursedSceptre",
  description: "Accursed sceptre and Thammaron's sceptre: powered-staff casting on revenant ether charges, Wilderness NPC bonus, Check, Swap and Uncharge.",
  members: true,
  _test: {
    CHARGES_KEY, MAX_CHARGES, ACTIVATION_ETHER,
    get sceptre() { return sceptre; },
    get autocasting() { return autocasting; },
    DEPOSIT_META, UNPAID_META, deathItemDrop, maxHit, dismantleThammarons, DISMANTLE_ETHER, chargeSceptre, addEther, chargeWithEther, checkCharges, uncharge, swap, boostMaxHit, boostAccuracy, spellCast, dismantle,
    resolveSceptre,
  },
  register(pluginApi) {
    api = pluginApi;
    core = pluginApi.core;
    defineSceptres();
    pluginApi.registerCombatMethodResolver({ resolve: resolveSceptre });
    pluginApi.onCustomEvent("powered-staff:spell", answerSpell);
    pluginApi.onCustomEvent("item:fill-charges", fillCharges);
    BankCharges.register(pluginApi, BANK_CHARGES);
    UnpaidWeapons.register(pluginApi, UNPAID_META);
    pluginApi.onCustomEvent("combat:magic-max-hit", boostMaxHit);
    pluginApi.onCustomEvent("combat:magic-attack-roll-modify", boostAccuracy);
    pluginApi.onCustomEvent("magic:cast-committed", spellCast);
    for (const name of ["Accursed sceptre", "Accursed sceptre (a)", "Thammaron's sceptre", "Thammaron's sceptre (a)"]) {
      pluginApi.onItemAction(name, { Check: checkCharges, Swap: swap, Uncharge: uncharge });
    }
    for (const name of ["Accursed sceptre (u)", "Accursed sceptre (au)"]) {
      pluginApi.onItemAction(name, { Swap: swap, Dismantle: dismantle });
    }
    pluginApi.onItemAction("Thammaron's sceptre (u)", { Swap: swap, Dismantle: dismantleThammarons });
    pluginApi.onItemAction("Thammaron's sceptre (au)", { Swap: swap, Dismantle: dismantleThammarons });
    pluginApi.onItemOnItem(chargeWithEther, { noted: false });
    pluginApi.onPlayerDeathItemDrop(deathItemDrop);
    pluginApi.onCustomEvent("items:lost-to-pvp-killer", answerLostToPvpKiller);
  },
};
