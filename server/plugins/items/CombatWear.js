"use strict";

/**
 * The combat wear clock that Barrows equipment and Moon equipment share: a point on entering combat,
 * then one more for every 90 ticks the player stays in combat. Barrows equipment (Wiki) and Moon
 * equipment (Wiki revision 15363383: "A piece of Moon equipment will immediately degrade when the
 * player enters combat, and deduct one more point from the total if the player is still in combat
 * after 90 ticks (54 seconds) have passed") both wear this way. rsprox 2600 shows both families' first
 * point on the same tick, the tick after the player's first swing; rsprox 3926 tick 624 shows an
 * incoming hit and the first point on the same tick.
 *
 * Each family runs its own clock, so either plugin can be turned off on its own.
 */

const TICKS_PER_POINT = 90;
/**
 * How long a swing at a player keeps its record before the player is in combat. The defender only gets an attacker
 * when the hit lands (CombatFactory sets under-attack on impact), a turn or more after the swing, and their task can
 * run in between; ranged and magic hits land up to several ticks later. Ours: 10 ticks covers the longest of those.
 */
const PENDING_SWING_TICKS = 10;

class CombatWearClock {
  /**
   * `wear(player)` spends one point of the family's worn pieces. `Task` is the task class to run on (api.core.Task;
   * a plugin that already requires it may pass its own).
   */
  constructor(api, wear, Task) {
    this.api = api;
    this.wear = wear;
    this.Task = Task;
    this.TaskManager = api.getTaskManager();
    this.CombatFactory = api.getCombatFactory();
    /**
     * Each player's current fight: `cycle`, when its first swing (theirs or one at them) started, and `seen`, once
     * the player was in combat after it. `outgoing` preserves a genuine first use when manual spell teardown clears
     * the target before the next task. Cleared when a seen fight ends.
     */
    this.engagedCycles = new WeakMap();
    /** Each player's clock: `inCombat` once the entry point is spent, `ticks` until the next point. */
    this.states = new WeakMap();
    this.tasks = new WeakMap();
  }

  processCycle() {
    return Number(this.api?.core?.World?.getProcessCycle?.()) || 0;
  }

  /**
   * "combat:attack-started": a swing, the player's own or one at them, is what puts them in combat for their gear. A
   * target picked with Attack and still being run at is not: rsprox 2600 attacks an NPC (OpNpc) on tick 2669, walks,
   * swings (seq 2068) on 2671 and the pristine Torag's hammers turn 100 on 2672, the tick after the swing.
   */
  swingStarted({ attacker, target }) {
    // A bystander's swing (a death spawn) is no combat for the player it swings at, so it leaves no record.
    if (attacker?.hasFlag?.(this.CombatFactory.BYSTANDER_FLAG) === true) return;
    for (const entity of [attacker, target]) {
      if (!entity?.isPlayer?.()) continue;
      let engaged = this.engagedCycles.get(entity);
      if (!engaged) {
        engaged = { cycle: this.processCycle(), seen: false, outgoing: false };
        this.engagedCycles.set(entity, engaged);
      }
      if (entity === attacker && !engaged.seen && !engaged.outgoing) {
        engaged.outgoing = true;
        engaged.cycle = this.processCycle();
      }
    }
  }

  /**
   * "Hit resolved": a hit landing on a player with a swing at them on record is their combat entry on that tick, as
   * in rsprox 3926 tick 624. Their task runs before the tick's hits land, so it would only see the fight a tick later.
   * A bystander's hit (CombatFactory.BYSTANDER_FLAG, a death spawn) is no entry: it does not put the player in combat.
   */
  hitLanded({ attacker, target }) {
    if (!target?.isPlayer?.()) return;
    if (attacker?.hasFlag?.(this.CombatFactory.BYSTANDER_FLAG) === true) return;
    const engaged = this.engagedCycles.get(target);
    const state = this.states.get(target);
    if (!engaged || !state || state.inCombat) return;
    engaged.seen = true;
    state.inCombat = true;
    state.ticks = TICKS_PER_POINT;
    this.wear(target);
  }

  start(player) {
    if (this.tasks.has(player)) return;
    const clock = this;
    const state = { inCombat: false, ticks: 0 };
    this.states.set(player, state);
    const task = new (class extends this.Task {
      constructor() { super(1, player); }
      execute() {
        if (player.isRegistered?.() === false) {
          clock.tasks.delete(player);
          this.stop();
          return;
        }
        const engaged = clock.engagedCycles.get(player);
        // A hand-cast's real swing is already a use, even though MagicCombatMethod.finished resets its target.
        // Incoming-only records still wait for impact; this does not extend the existing combat-exit policy.
        const outgoingFirstUse = engaged?.outgoing && !engaged.seen && clock.processCycle() > engaged.cycle;
        if (!clock.CombatFactory.inCombat(player) && !outgoingFirstUse) {
          // A swing at the player whose hit has not landed yet keeps its record: only a fight they were in, or a
          // swing that never connected, ends here.
          if (engaged?.seen || (engaged && clock.processCycle() - engaged.cycle > PENDING_SWING_TICKS)) {
            clock.engagedCycles.delete(player);
          }
          state.inCombat = false;
          state.ticks = 0;
          return;
        }
        if (engaged === undefined || clock.processCycle() <= engaged.cycle) return;
        engaged.seen = true;
        if (!state.inCombat) {
          state.inCombat = true;
          state.ticks = TICKS_PER_POINT;
          clock.wear(player);
          return;
        }
        if (--state.ticks <= 0) {
          state.ticks = TICKS_PER_POINT;
          clock.wear(player);
        }
      }
    })();
    this.tasks.set(player, task);
    this.TaskManager.submit(task);
  }

  stop(player) {
    this.tasks.delete(player);
  }
}

/** Runs `wear(player)` on each player's combat entry and every 90 ticks in combat after. */
function attachCombatWear(api, wear, Task = api.core.Task) {
  const clock = new CombatWearClock(api, wear, Task);
  api.onPlayerLogin(({ player }) => clock.start(player));
  api.onPlayerLogout(({ player }) => clock.stop(player));
  api.onCustomEvent("combat:attack-started", (event) => clock.swingStarted(event));
  api.onCombatHitResolved((event) => clock.hitLanded(event));
}

module.exports = { attachCombatWear };
