/**
 * In Aid of the Myreque: the sounds of its fighters against each other, which the player hears from where they stand
 * (sound_area_v2, range 10). Those of a fight with the player are the shared table's (scripts/npc-recorded-sounds.json).
 */
const VELIAF = 989, IVAN = 4441, RANGE = 10;
const VAMPYRE_ATTACK = 879, VAMPYRE_HIT = 884;
/** Attacker -> its sound, at its own tile as it strikes. */
const STRIKES = new Map([
  [VELIAF, 2565], // 2bfb1300 t6886-6935, f46dc501 t5608
  [IVAN, 2549], // 2bfb1300 t8299-8412, f46dc501 t7288-7332
  [4442, VAMPYRE_ATTACK], // f46dc501 t7285-7329
  [4443, VAMPYRE_ATTACK], // 2bfb1300 t8296-8413
]);
/** Who is hit -> the sound at their tile as the hit lands. */
const HITS = new Map([
  [IVAN, 2571], // 2bfb1300 t8297-8414, f46dc501 t7286-7330
  [4486, VAMPYRE_HIT], [4487, VAMPYRE_HIT], // by Veliaf: 2bfb1300 t6887-6917, f46dc501 t5609
  [4484, 513], // 2bfb1300 t6926, t6931
]);

module.exports = function attachSounds({ api, common }) {
  /** The player whose scene two of its fighters are in. */
  function audience(attacker, target) {
    if (!attacker?.isNpc?.() || !target?.isNpc?.()) return null;
    const player = attacker.getOwner?.();
    return player && player === target.getOwner?.() ? player : null;
  }

  function from(player, npc, sound) {
    const at = npc.getLocation();
    if (sound !== undefined) player.getPacketSender().sendAreaSound(sound, at.getX(), at.getY(), at.getZ(), 1, 0, RANGE);
  }

  api.onCustomEvent("combat:attack-started", ({ attacker, target }) => {
    const player = audience(attacker, target);
    if (player) from(player, attacker, STRIKES.get(attacker.getId()));
  });
  api.onCombatHitResolved(({ attacker, target }) => {
    const player = audience(attacker, target);
    if (!player) return;
    // What Ivan hits sounds as if the player had hit it (f46dc501 t7289-7293, 2bfb1300 t8300-8316).
    if (attacker.getId() === IVAN) common.sound(player, VAMPYRE_HIT);
    else from(player, target, HITS.get(target.getId()));
  });
};
