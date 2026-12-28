"use strict";

/**
 * Nieve following the player in the Stronghold (Monkey Madness II, Chapter IV).
 *
 * Wiki (Monkey Madness II/Quick guide): once recruited Nieve follows the player, and "attacks only the last monster
 * you fought"; the player has to take a few of the gorillas' hits before she joins in. No recording shows her at this
 * point of the quest (the only one with her follower, 7109, is a walk after the quest), so what follows is the Wiki's
 * and ours where marked.
 *
 * She is the player's own NPC (one per player, only the player's gorillas are her targets). Her blows never
 * finish a gorilla: they leave it one hit point, so the kill, the credit and everything that follows from it stay
 * the player's, and she changes nothing in the player's experience or loot (ours). She goes with the stage that
 * ends, a death, a teleport out of the Stronghold and a logout (ours).
 */

const NIEVE_FOLLOWER_ID = 7109;
const FOLLOW_DISTANCE = 2;
const ATTACK_REACH = 1; // she goes in beside the gorilla she helps with
const ATTACK_INTERVAL = 4; // ticks between her blows (ours)
const MAX_HIT = 7; // (ours)
const TELEPORT_DISTANCE = 15;
// Ours: nothing shows her swing (no recording of her in a fight; the cache has none for 7109, which only carries a guess). Her
// boss-fight form (7110) is given the spear stab (1711, human_zamorakspear_stab), so the same ordinary weapon swing is used.
const ATTACK_ANIMATION = 1711;

function attach(api, { active, inside }) {
  const { Animation, Location, Task, TaskManager, PathFinder, HitDamage, HitMask } = api.core;
  const followers = new WeakMap(); // player -> NPC

  const distance = (a, b) => Math.max(Math.abs(a.getX() - b.getX()), Math.abs(a.getY() - b.getY()));
  const alive = (npc) => !!npc && npc.isRegistered() && npc.getHitpoints() > 0;

  function dismiss(player) {
    const npc = followers.get(player);
    followers.delete(player);
    if (npc) api.removeNpc(npc);
  }

  function nextTo(player) {
    const at = player.getLocation();
    return new Location(at.getX() + 1, at.getY(), at.getZ());
  }

  /** The player's own gorilla she may help against: the last one the player fought, still alive and still theirs. */
  function targetOf(player, state) {
    const current = player.getCombat().getTarget?.();
    if (current && current.isNpc?.() && current.getOwner?.() === player) state.last = current;
    const last = state.last;
    if (!alive(last) || last.getOwner?.() !== player || last.getHitpoints() <= 1) return null;
    // "Must tank a few hits": she waits until the gorilla has been fighting the player for a few ticks (ours: three).
    return state.engaged >= 3 ? last : null;
  }

  function summon(player) {
    if (!active(player)) return null;
    const present = followers.get(player);
    if (alive(present)) return present;
    const at = nextTo(player);
    const npc = api.spawnNpc({ id: NIEVE_FOLLOWER_ID, x: at.getX(), y: at.getY(), z: at.getZ(), wanderRadius: 0, owner: player, ownerOnly: true });
    if (!npc) return null;
    followers.set(player, npc);
    const state = { last: null, engaged: 0, cooldown: 0 };
    TaskManager.submit(new (class extends Task {
      execute() {
        const gone = !player.isRegistered() || player.getHitpoints() <= 0 || player.isDyingReturn?.()
          || !active(player) || !inside(player.getLocation()) || followers.get(player) !== npc || !alive(npc);
        if (gone) {
          if (followers.get(player) === npc) dismiss(player);
          else api.removeNpc(npc);
          this.stop();
          return;
        }
        const to = player.getLocation(), here = npc.getLocation();
        if (here.getZ() !== to.getZ() || distance(here, to) > TELEPORT_DISTANCE) {
          npc.moveTo(nextTo(player));
          return;
        }
        const target = targetOf(player, state);
        const fighting = player.getCombat().getTarget?.();
        if (fighting && fighting === state.last && fighting.getCombat().getTarget?.() === player) state.engaged++;
        else if (!fighting) state.engaged = 0;
        const goal = target ? target.getLocation() : to;
        const wanted = target ? ATTACK_REACH : FOLLOW_DISTANCE;
        if (distance(here, goal) > wanted && npc.getMovementQueue().size() === 0) {
          npc.setScriptedMovement(true);
          PathFinder.calculateWalkRoute(npc, goal.getX(), goal.getY());
        }
        if (state.cooldown > 0) state.cooldown--;
        if (target && state.cooldown === 0 && distance(here, target.getLocation()) <= ATTACK_REACH + 1) {
          state.cooldown = ATTACK_INTERVAL;
          const damage = Math.min(Math.floor(Math.random() * (MAX_HIT + 1)), target.getHitpoints() - 1);
          npc.setPositionToFace?.(target.getLocation());
          npc.performAnimation(new Animation(ATTACK_ANIMATION));
          target.getCombat().getHitQueue().addPendingDamage([new HitDamage(damage, damage > 0 ? HitMask.RED : HitMask.BLUE)]);
        }
      }
    })(1, false));
    return npc;
  }

  return { summon, dismiss, followerOf: (player) => followers.get(player) ?? null, ID: NIEVE_FOLLOWER_ID };
}

module.exports = { attach };
