"use strict";

/**
 * Spinolyps diving (see ../DagannothKings.plugin.js for behaviour and sources).
 *
 * Wiki (Spinolyp): they turn into level-34 suspicious water, becoming non-attackable
 * ("You can't attack this npc."), and emerge again after a while; the Wiki pairs the
 * surfaced and submerged forms in order (5947/5961/5963 with 5946/5948/5962).
 * Trigger chances follow the only available implementation (ReasonPS) as
 * behavior-oracle estimates. The wait and the visuals are the captures': a dive is a
 * bare transformation (no sequence on the dive or emerge tick in rsprox 1856/1863/
 * 3433), the water keeps wandering while under, and it emerges in place after
 * 35/45/50 ticks by surfaced form (the exact peaks of 146/123/197 paired dives;
 * docs/dagannoth-kings.md). Spinolyps spawned as water emerge the same way (the
 * captures' water-to-surfaced changes from spawn), driven from the lair Area's
 * process through ensureCycling.
 */
const Common = require("./Common.DagannothKings");

const DIVE_DELAY_TICKS = 1;

/** npc -> submerged water id, while under. */
const submerged = new WeakMap();

let core = null;

function dive(npc) {
  if (!npc?.isRegistered?.() || (npc.getHitpoints?.() ?? 1) <= 0 || submerged.has(npc)) return;
  const waterId = Common.DIVE_PAIRS.get(npc.getId?.());
  if (!Number.isInteger(waterId)) return;
  submerged.set(npc, waterId);
  try {
    npc.getCombat?.()?.reset?.();
  } catch {
    // The transform below is the behaviour; the captured dive is a bare transformation.
  }
  later(DIVE_DELAY_TICKS, () => submerge(npc));
}

function submerge(npc) {
  const waterId = submerged.get(npc);
  if (waterId === undefined || !npc.isRegistered?.()) {
    submerged.delete(npc);
    return;
  }
  try {
    npc.setNpcTransformationId?.(waterId);
  } catch {
    submerged.delete(npc);
    return;
  }
  later(submergedTicksFor(npc.getId?.()), () => emerge(npc));
}

function emerge(npc) {
  const waterId = submerged.get(npc);
  if (waterId === undefined) return;
  submerged.delete(npc);
  // Restore the surfaced form even for a corpse: the engine clears transformations on
  // death anyway (NPCDeathTask), and this keeps a poisoned water death from respawning
  // stuck as water.
  const homeId = Common.EMERGE_PAIRS.get(waterId) ?? npc.getId?.();
  try {
    if (Number.isInteger(homeId)) npc.setNpcTransformationId?.(homeId);
  } catch {
    // Best-effort; the engine's death cleanup is the backstop.
  }
  // The captures show no emerge sequence and no hop: the water wanders under and
  // surfaces where it is. A corpse's transform is cleared by the engine anyway.
}

/** Ticks under water for a surfaced form's id (or a water form's paired surfaced id). */
function submergedTicksFor(id) {
  const surfaced = Common.EMERGE_PAIRS.get(id) ?? id;
  return Common.SPINOLYP_SUBMERGED_TICKS[surfaced] ?? 35;
}

/**
 * Start the cycle for a spinolyp spawned as water (the lair Area's process calls
 * this every tick; the WeakMap makes repeat calls no-ops). Surfaced spawns enter
 * the cycle through dive() when triggered.
 */
function ensureCycling(npc) {
  if (!npc?.isNpc?.() || submerged.has(npc) || !Common.isSubmerged(npc)) return;
  if (!npc.isRegistered?.() || (npc.getHitpoints?.() ?? 1) <= 0) return;
  const waterId = npc.getId?.();
  submerged.set(npc, waterId);
  later(submergedTicksFor(waterId), () => emerge(npc));
}

function later(ticks, action) {
  const { Task, TaskManager } = core;
  TaskManager.submit(new (class extends Task {
    constructor() {
      super(Math.max(1, ticks), null, false);
    }
    execute() {
      this.stop();
      try {
        action();
      } catch {
        // A dead or logged-out room must not break the task queue.
      }
    }
  })());
}

/** A submerged spinolyp cannot be attacked (Wiki). */
function denyWater(event) {
  const { attacker, target } = event;
  if (!attacker?.isPlayer?.() || !target?.isNpc?.()) return;
  if (!Common.isSubmerged(target)) return;
  event.allow = false;
  event.message = "You can't attack this npc.";
}

/** ReasonPS: dive on unblocked damage taken (1/3). */
function damaged({ attacker, target, hit }) {
  void attacker;
  if (!target?.isNpc?.() || !Common.isSpinolyp(target)) return;
  if ((hit?.getDamage?.() ?? hit?.getTotalDamage?.() ?? 0) <= 0) return;
  if (core.Misc.randomInclusive(1, 3) === 1) dive(target);
}

/** ReasonPS: dive after its own attacks (1/7); called from the spinolyp fight. */
function afterOwnAttack(attacker) {
  if (!attacker?.isNpc?.() || !Common.isSpinolyp(attacker)) return;
  if (core.Misc.randomInclusive(1, 7) === 1) dive(attacker);
}

/** Water forms never start fights of their own. */
function waterStaysDown(event) {
  const { attacker } = event;
  if (attacker?.isNpc?.() && Common.isSubmerged(attacker)) {
    event.allow = false;
  }
}

function attach(api) {
  core = api.core;
  api.onCanAttack(denyWater);
  api.onCanAttack(waterStaysDown);
  api.onCombatHitResolved(damaged);
}

module.exports = { attach, dive, emerge, ensureCycling, submergedTicksFor, damaged, afterOwnAttack, submerged };
