"use strict";

// The `read` group. One class per core it is installed on (Install.PlayerSdk.js joins them).
// Topic: Condition

const { EFFECT_TELE_BLOCK, EFFECT_VENGEANCE, skillOf } = require("../../runtime/Queries.PlayerSdk").shared;

// Installed on ClientQueries by Queries.PlayerSdk.js, which holds the class, its state and its shared helpers.
class QueriesReadCondition {
  /** Exact hitpoints now (a client sees only a health bar, and only in combat). */
  hitpoints(handle) {
    const view = this._clientState(handle);
    if (view) return view.skills.get(this.core.Skill.HITPOINTS.getIndex())?.level ?? 0;
    return this._srv(handle)?.getHitpoints?.() ?? 0;
  }

  /**
   * The health bar a client draws over a player or NPC: the fraction of its hitpoints left, in the bar's 30 steps
   * (1 = full). A client sees this of anyone; the exact hitpoints only of itself.
   */
  healthRatio(handle) {
    const shown = this._shown(handle);
    if (shown !== undefined) {
      if (!shown) return 0;
      const view = this._clientState(handle);
      const hp = view?.skills.get(this.core.Skill.HITPOINTS.getIndex());
      if (hp && hp.max) { // its own bar: the hitpoints it was sent
        return Math.min(1, Math.max(0, Math.ceil(((hp?.level ?? 0) / (hp?.max || 1)) * 30) / 30));
      }
      return require("../mirror/ClientScene.PlayerSdk").healthRatio(shown);
    }
    const player = this._srv(handle);
    if (!player) return 0;
    const max = Number(player.getSkillManager?.()?.getMaxLevel?.(skillOf(this.core, "hitpoints")) ?? 0) || 1;
    return Math.min(1, Math.max(0, Math.ceil((player.getHitpoints() / max) * 30) / 30));
  }

  /** Whether the player is dying (its death animation is playing). */
  dying(handle) {
    const shown = this._shown(handle);
    if (shown !== undefined) return shown?.dying === true;
    return this._srv(handle)?.isDyingReturn?.() === true;
  }

  /** Whether the player is frozen (bound, iced, entangled). */
  frozen(handle) {
    const shown = this._shown(handle);
    if (shown !== undefined) return shown?.frozen === true;
    return this._srv(handle)?.getTimers?.()?.has?.(this.core.TimerKey.FREEZE) === true;
  }

  /** Whether the player is teleblocked. */
  teleblocked(handle) {
    const view = this._clientState(handle);
    if (view) return (view.effects.get(EFFECT_TELE_BLOCK) ?? 0) > (this.core.World.getProcessCycle?.() ?? 0);
    const timer = this._srv(handle)?.getCombat?.()?.getTeleblockTimer?.();
    return !!timer && !timer.finished();
  }

  /** Whether the player has Vengeance cast on it (the next hit it takes is partly returned). */
  hasVengeance(handle) {
    const view = this._clientState(handle);
    if (view) {
      // Cast within its 30 seconds and not yet rebounded ("Taste vengeance!" overhead).
      const now = this.core.World.getProcessCycle?.() ?? 0;
      return now - view.vengeanceCastAt <= 50 && view.vengeanceSpentAt < view.vengeanceCastAt;
    }
    return this._srv(handle)?.hasVengeanceReturn?.() === true;
  }

  /** Whether Vengeance's cooldown is over for the player. */
  vengeanceReady(handle) {
    const view = this._clientState(handle);
    if (view) return (view.effects.get(EFFECT_VENGEANCE) ?? 0) <= (this.core.World.getProcessCycle?.() ?? 0);
    return this._srv(handle)?.getVengeanceTimer?.()?.finished?.() === true;
  }

  /**
   * The prayers a client shows over a player's head (the overhead icon: protections, Smite, Redemption, Retribution), as
   * an array of booleans indexed by prayer id like prayersOn; nothing else of another player's prayers.
   */
  overheadPrayers(handle) {
    const shown = this._shown(handle);
    if (shown !== undefined) {
      const out = [];
      const prayer = [this.core.PrayerHandler.PROTECT_FROM_MELEE, this.core.PrayerHandler.PROTECT_FROM_MISSILES, this.core.PrayerHandler.PROTECT_FROM_MAGIC,
        this.core.PrayerHandler.RETRIBUTION, this.core.PrayerHandler.SMITE, this.core.PrayerHandler.REDEMPTION][shown?.prayerIcon ?? -1];
      if (prayer !== undefined) out[prayer] = true;
      return out;
    }
    const on = this._srv(handle)?.getPrayerActive?.() ?? [];
    const out = [];
    for (const id of this.core.PrayerHandler.OVERHEAD_PRAYERS) if (on[id]) out[id] = true;
    return out;
  }
}

module.exports = { Queries: QueriesReadCondition };
