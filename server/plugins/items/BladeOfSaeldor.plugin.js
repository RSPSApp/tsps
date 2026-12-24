// https://oldschool.runescape.wiki/w/Blade_of_Saeldor
// Charges: docs/crystal-weapons.md. A swing uses one, hit or miss; 1,000 used is 1% of corruption progress.
const BankCharges = require("./BankCharges");
const { attachCrystalWeapon, defineCrystalWeapon, WEAPONS, MAX_CHARGES, CHARGES_PER_SHARD } = require("./CrystalWeapon");

let core;
let blade;

const BANK_CHARGES = {
  group: 4336, attribute: "bank-charges:blade-of-saeldor", max: MAX_CHARGES, step: CHARGES_PER_SHARD, materials: [["CRYSTAL_SHARD", 1]],
  read: (item) => blade.chargesOf(item), write: (item, charges) => blade.setCharges(item, charges),
};

function bind(api) {
  core = api.core;
  blade = defineCrystalWeapon(api, WEAPONS.blade(core.ItemIdentifiers));
}

/** The charge goes when the swing is made, from the blade that made it. */
function onAttackStarted({ attacker, method }) {
  if (!attacker?.isPlayer?.() || method?.type?.() !== core.CombatType.MELEE) {
    return;
  }
  blade.useCharge(attacker.getAsPlayer());
}

module.exports = {
  name: "BladeOfSaeldor",
  description: "Blade of Saeldor: uses one charge per swing and handles the inactive form, built on the shared crystal-weapon charge code.",
  members: true,
  register(api) {
    bind(api);
    attachCrystalWeapon(blade);
    BankCharges.register(api, BANK_CHARGES);
    api.onCustomEvent("combat:attack-started", onAttackStarted);
  },
};
