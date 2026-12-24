// https://oldschool.runescape.wiki/w/Bow_of_Faerdhinen
// Charges: docs/crystal-weapons.md. A shot uses one, hit or miss; 2,000 used is 1% of corruption progress.
const BankCharges = require("./BankCharges");
const { attachCrystalWeapon, defineCrystalWeapon, WEAPONS, MAX_CHARGES, CHARGES_PER_SHARD } = require("./CrystalWeapon");

let bowProfiles;
let bow;

const BANK_CHARGES = {
  group: 4335, attribute: "bank-charges:bow-of-faerdhinen", max: MAX_CHARGES, step: CHARGES_PER_SHARD, materials: [["CRYSTAL_SHARD", 1]],
  read: (item) => bow.chargesOf(item), write: (item, charges) => bow.setCharges(item, charges),
};

function bind(api) {
  bowProfiles = api.core.RangedWeapon.BOW_OF_FAERDHINEN;
  bow = defineCrystalWeapon(api, WEAPONS.bow(api.core.ItemIdentifiers));
}

function checkAmmo() {
  return null;
}

function decrementAmmo(player) {
  // The bow generates its projectile; it must never enter the thrown-item drop roll.
  if (!bowProfiles.includes(player.getCombat().getRangedWeapon())) {
    return false;
  }
  bow.useCharge(player);
  return true;
}

module.exports = {
  name: "BowOfFaerdhinen",
  description: "Bow of Faerdhinen: uses one charge per shot, hit or miss, and has its inactive form, built on the shared crystal-weapon charge code.",
  members: true,
  register(api) {
    bind(api);
    attachCrystalWeapon(bow);
    BankCharges.register(api, BANK_CHARGES);
    api.registerRangedAmmoHandler({ checkAmmo, decrementAmmo });
  },
};
