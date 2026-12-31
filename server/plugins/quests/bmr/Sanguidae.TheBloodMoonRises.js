"use strict";

/**
 * Castle Sanguidae make the player bleed (The Blood Moon Rises; the cache's castle_drakan_sanguidae
 * 16223, castle_drakan_sanguidae_part_full 16224, castle_drakan_sanguidae_full 16225 and
 * castle_drakan_sanguidae_aranei_bully 15756).
 *
 * Live (Blood_moon_rises_p1.txt, revision 241): the sanguidae's own hits are 1 each. At 4 damage taken
 * from them the shared bleed starts ("You have started bleeding!", synth 7081, on the tick of the hit;
 * p1 tick 5615 after sanguidae hits at 5399, 5400, 5402 and 5615, and again at tick 5882 after hits at
 * 5617, 5618, 5622 and 5882), then bites for 2 a hit (hitsplat 67). Wiki (Sanguidae): "their damage
 * increases by 1 every two attacks. At 4 damage, they will cause a bleed effect. Their attacks cannot
 * be prayed against." The recording shows no per-hit ramp (every hit is 1, from fresh sanguidae too),
 * so the 4 is counted as damage taken from sanguidae since the last bleed, as both recorded starts do.
 * The bleed itself is Bleed.plugin.js's shared one ("combat:bleed" at 2 a hit: message and synth on
 * the start tick, hits 6, 11 and 16 ticks later while standing still).
 *
 * Ours: damage past 4 in one hit carries over towards the next bleed (live's hits are 1, so no
 * recording settles that); a hit prayed to 0 feeds nothing, though live's attacks cannot be prayed
 * against at all. The counter likewise never decays: p1's two starts come 213 and 260 ticks after
 * their first counted hits, across teleports into other castle rooms (5399-5402 then 5615;
 * 5617/5618/5622, during the first bleed, then 5882).
 *
 * Not quest-gated: 16223 is also the open-world Sanguidae (Wiki: Sangvesti and the Sotfa Forest
 * south-west of the Ruined Village, 15 spawns), 15756 is the post-quest Aranei-rescue bully, and
 * the bleed line sits on the monster page; the castle instances are the same cache ids. Damage
 * from them therefore feeds the counter wherever they hit a player.
 */
module.exports = function sanguidaeBleed({ api }) {
  const SANGUIDAE = Object.freeze([
    "castle_drakan_sanguidae",
    "castle_drakan_sanguidae_part_full",
    "castle_drakan_sanguidae_full",
    "castle_drakan_sanguidae_aranei_bully",
  ]);
  const DAMAGE_TO_BLEED = 4;
  const BLEED_DAMAGE = 2;
  const ids = new Set(SANGUIDAE
    .map((name) => api.core.CacheDefinitions.getNpcId(name))
    .filter((id) => id > 0));
  /** HitDamage -> the player it was rolled against, remembered at "combat:hit-finalize", spent at "combat:damage-applied". */
  const rolled = new WeakMap();
  /** Player -> damage taken from sanguidae since their last bleed. */
  const fed = new WeakMap();

  function isSanguidae(attacker) {
    return attacker?.isNpc?.() === true && ids.has(attacker.getRealId?.() ?? attacker.getId?.());
  }

  /** A rolled hit from a sanguidae: remember whose it is, as EarthenNagua does. */
  function noteHit({ attacker, target, damage }) {
    if (!isSanguidae(attacker) || target?.isPlayer?.() !== true || !damage) return;
    rolled.set(damage, target.getAsPlayer?.() ?? target);
  }

  /** Damage actually taken from a sanguidae: at 4 since the last bleed, the shared bleed starts. */
  function damaged({ target, hit }) {
    const player = rolled.get(hit);
    if (!player) return;
    rolled.delete(hit);
    const lost = hit.getHealthLost?.() ?? 0;
    if (lost <= 0) return;
    const total = (fed.get(player) ?? 0) + lost;
    if (total < DAMAGE_TO_BLEED) {
      fed.set(player, total);
      return;
    }
    fed.set(player, total - DAMAGE_TO_BLEED);
    api.emitCustomEvent("combat:bleed", { target: player, damage: BLEED_DAMAGE });
  }

  api.onCustomEvent("combat:hit-finalize", noteHit);
  api.onCustomEvent("combat:damage-applied", damaged);

  return { ids, DAMAGE_TO_BLEED, BLEED_DAMAGE, fed };
};
