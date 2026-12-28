/**
 * Which attack took a monster's last hitpoints, down to the hitsplat, for tasks about finishing one
 * off with a special attack. Fights.CombatAchievements keeps the killing blow of a whole hit; this
 * also covers dragon claws, whose third and fourth splats land a tick after the first two, and
 * says whether the splat was the attack's last.
 *
 *   const finisher = FinishingHit.watch(api, (npc) => npc.getId() === HESPORI);
 *   finisher.of(npc) // once it has no hitpoints left:
 *   // { player, hit (its PendingHit), special, weapon: "Dragon claws", boltEffect, last }, or null for damage that isn't
 *   // from a player's attack (a thrall, poison, Vengeance)
 *
 * The Arkan blade's special burns as it hits, and that burn is its last hit (Wiki, Hesporisn't,
 * revision 15146412): its own splat is never `last`, and the burn's first splat is.
 */
const ARKAN_SPECIAL = "arkan_blade";
/** Burns.plugin.js: a burn's hitsplat, and how long after the hit its first damage comes. */
const BURN_HITSPLAT = 74;
const FIRST_BURN_TICKS = 5;

function watch(api, watches) {
  /** target -> { player, tick, weaponless, hits: [PendingHit], special, weapon }, the attack being queued. */
  const latest = new WeakMap();
  /** PendingHit -> its attack. */
  const attacks = new WeakMap();
  /** HitDamage -> { attack, boltEffect, last }. */
  const splats = new WeakMap();
  /** Player -> { tick, itemId }: the last special attack they performed, and its item. */
  const performed = new WeakMap();
  /** Shots whose bolt's enchantment went off. */
  const boltEffects = new WeakSet();
  /** target -> { attack, until }: an Arkan special whose burn has yet to hurt. */
  const burning = new WeakMap();
  const finished = new WeakMap();
  const now = () => api.core.World.getProcessCycle();

  function queued({ player, target, hit }) {
    if (!hit || !target?.isNpc?.() || !watches(target)) return;
    let attack = latest.get(target);
    // A cannonball or a shield's blast can come on the same tick as a swing, and is no part of it.
    const weaponless = hit.getAttackWeapon?.() === null;
    if (!attack || attack.player !== player || attack.tick !== now() || attack.weaponless !== weaponless) {
      const { Equipment, ItemDefinition } = api.core;
      const weapon = player.getEquipment().getItems()[Equipment.WEAPON_SLOT]?.getId() ?? -1;
      // An armed special isn't always used: a spell cast by hand, or a target it can't be used on, leaves it armed.
      const last = performed.get(player);
      const used = player.isSpecialActivated() && last?.tick === now() && last.itemId === weapon;
      const special = used ? player.getCombatSpecial()?.getId() ?? null : null;
      attack = { player, tick: now(), weaponless, hits: [], special, weapon: weapon > 0 ? ItemDefinition.forId(weapon).getName() : "" };
      latest.set(target, attack);
    }
    attack.hits.push(hit);
    attacks.set(hit, attack);
  }

  function resolved({ target, hit }) {
    const attack = attacks.get(hit);
    if (!attack) return;
    const own = hit.getHits();
    const arkan = attack.special === ARKAN_SPECIAL;
    const lastHit = attack.hits.at(-1) === hit;
    own.forEach((splat, index) => splats.set(splat, {
      attack, hit, boltEffect: boltEffects.has(hit), last: !arkan && lastHit && index === own.length - 1,
    }));
    if (arkan && hit.isAccurate() && hit.getTotalDamage() > 0) burning.set(target, { attack, until: now() + FIRST_BURN_TICKS });
  }

  /** The burn an Arkan special just lit, once: later burn damage isn't the special's hit. */
  function firstBurn(target, hit) {
    const burn = burning.get(target);
    if (!burn || hit.getSplatType(true) !== BURN_HITSPLAT) return null;
    burning.delete(target);
    return now() <= burn.until ? { attack: burn.attack, boltEffect: false, last: true } : null;
  }

  function applied({ target, hit }) {
    if (!target?.isNpc?.() || !watches(target)) return;
    const from = splats.get(hit) ?? firstBurn(target, hit);
    if (target.getHitpoints() > 0) return;
    const { player, special, weapon } = from?.attack ?? {};
    finished.set(target, from ? { player, hit: from.hit ?? null, special, weapon, boltEffect: from.boltEffect, last: from.last } : null);
  }

  api.onCustomEvent("combat-special:performed", ({ player, itemId }) => performed.set(player, { tick: now(), itemId }));
  api.onCustomEvent("combat:bolt-effect-procced", ({ hit }) => { if (hit) boltEffects.add(hit); });
  api.onPlayerDealtDamage(queued);
  api.onCombatHitResolved(resolved);
  api.onCustomEvent("combat:damage-applied", applied);
  return { of: (npc) => finished.get(npc) ?? null };
}

module.exports = { watch };
