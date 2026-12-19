"use strict";

/**
 * The Slagilith takes a third of the damage of a player who is not wielding a pickaxe. Mod Ash
 * (21 January 2020): "It just reduces the damage to 33% if the attacker isn't wielding a pickaxe.
 * There's no scaling for level." Wiki (Slagilith): it "will reduce your damage by 67% if a pickaxe is
 * not equipped"; "Equipping a pickaxe before ranged or magic attacks hit will allow them to do full
 * damage"; with a ring of recoil "a pickaxe must be equipped for this to work". Wiki (Nightmare Zone):
 * "Experience is awarded for pre-reduction damage". The quest's Slagilith and both Nightmare Zone
 * copies (normal and hard) follow it.
 *
 * So the cut is made as the damage lands (`combat:damage-apply`), after experience was paid on the
 * uncut damage, and reads the weapon then. It covers every hit that names a player as its dealer (their
 * attacks; the hits that follow them, such as burns or a second spell; rebounds such as recoil), and
 * starts from the damage before the hitpoints cap, so a Slagilith on its last few hitpoints can still
 * die. A burn names no dealer of its own, so a hit on a Slagilith takes its attacker as its dealer when
 * it is modified; on a Slagilith a burn therefore also keeps the player's thrall on it, as an attack
 * does.
 * Ours: the third is rounded down (the Wiki's DPS calculator divides by 3 and truncates); a pickaxe is
 * any weapon of the pickaxe weapon category, as the DPS calculator tests it; poison and venom splats,
 * thralls, Vengeance and the Nightmare Zone power-ups keep their full damage, as no source covers them
 * and leaving them as they were changes the least.
 */
const SLAGILITHS = Object.freeze(["slagilith", "nzone_slagilith_normal", "nzone_slagilith_hard"]);
const DIVISOR = 3;
/** Origins of a player's hits that keep their full damage: see Ours above. */
const FULL_ORIGINS = new Set(["thrall", "vengeance"]);

let core = null;
let slagilithIds = null;

function isSlagilith(mobile) {
  if (!mobile?.isNpc?.()) return false;
  slagilithIds ??= new Set(SLAGILITHS.map((name) => core.CacheDefinitions.getNpcId(name)));
  return slagilithIds.has(mobile.getId());
}

function wieldsPickaxe(player) {
  return player.getWeapon?.() === core.WeaponInterfaces.PICKAXE;
}

/** A player's hit on a Slagilith, burns included: the player is its dealer. */
function nameDealer({ npc, hit }) {
  const attacker = hit?.getAttacker?.();
  if (!attacker?.isPlayer?.() || !isSlagilith(npc)) return;
  for (const damage of hit.getHits?.() ?? []) if (damage.getSource() == null) damage.setSource(attacker);
}

/** Damage landing on a Slagilith: a third of it unless the player behind it wields a pickaxe now. */
function cutDamage({ target, hit }) {
  if (!isSlagilith(target)) return;
  const source = hit.getSource?.();
  if (!source?.isPlayer?.() || FULL_ORIGINS.has(hit.getOrigin?.()) || hit.getHitmask?.() === core.HitMask.GREEN) return;
  if (wieldsPickaxe(source.getAsPlayer())) return;
  const full = hit.getUncappedDamage();
  if (full <= 0) return;
  hit.setDamage(Math.floor(full / DIVISOR));
  const maximum = hit.getRolledMaximum?.() ?? 0;
  if (maximum > 0) hit.setRolledMaximum(Math.floor(maximum / DIVISOR));
}

function init(api) {
  core = api.core;
}

module.exports = {
  name: "Slagilith",
  description: "The Slagilith (One Small Favour and the Nightmare Zone) takes a third of the damage of a player's hits and recoil unless the player wields a pickaxe.",
  members: true,
  register(api) {
    init(api);
    api.onNpcHitModify(nameDealer);
    api.onCustomEvent("combat:damage-apply", cutDamage);
  },
};
