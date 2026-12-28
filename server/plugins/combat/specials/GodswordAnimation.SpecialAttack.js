/**
 * The special attack animation of a godsword. The cache draws the sword from the animation itself while it plays
 * (`replaceheldright`), so each ornamented sword has its own copy of it that names the ornamented one (the seqs
 * ags/bgs/sgs/zgs_special_ornate_player). Wiki, Armadyl godsword (or), Changes: "now show the ornate graphic of the
 * sword during the animations".
 */
module.exports = function godswordAnimation(core, plainAnimation, ornateItemId, ornateAnimation) {
  const plain = new core.Animation(plainAnimation);
  const ornate = new core.Animation(ornateAnimation);
  return (character) => {
    const wielded = character.isPlayer?.() ? character.getAsPlayer().getEquipment()?.get?.(core.Equipment.WEAPON_SLOT)?.getId?.() : -1;
    return wielded === ornateItemId ? ornate : plain;
  };
};
