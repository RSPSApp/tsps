"use strict";

// The `admin` group. One class per core it is installed on (Install.PlayerSdk.js joins them).
// Topic: Combat

const { ClientQueries } = require("../runtime/Queries.PlayerSdk").shared;

// Installed on ClientQueries by Queries.PlayerSdk.js, which holds the class, its state and its shared helpers.
class QueriesAdminCombat {
  /**
   * Who hurt the player recently enough to count, with how much: `[{ player, damage }]`. For a
   * player who just died, the damage as it stood at the death.
   */
  recentDamagers(handle) {
    const player = this._srv(handle);
    const entries = player?.__recentDeathDamagerEntries ?? player?.getCombat?.()?.getRecentDamagerEntries?.() ?? [];
    return entries.map((entry) => ({ player: ClientQueries.handleOf(entry?.player ?? null), damage: Number(entry?.damage ?? 0) }));
  }

  /** Bot-only: drops the player's queued manual cast and its autocast, as switching to a weapon attack. */
  clearSpells(handle) {
    const combat = this._srv(handle)?.getCombat?.();
    combat?.setCastSpell?.(null);
    combat?.setAutocastSpell?.(null);
  }

  /** Bot-only: switches the special attack off, and drops a queued one (the spec bar shows it off). */
  cancelSpecial(handle) {
    const player = this._srv(handle);
    if (!player) return;
    player.setSpecialActivated(false);
    player.getCombat().setSpecialAttackQueued(false);
    player.getPacketSender().sendSpecialAttackState(false);
  }

  /** Whether `by` has dealt the player damage that still counts toward its kill. */
  damagedBy(handle, by) {
    const other = ClientQueries.playerOf(by);
    return !!other && this._srv(handle)?.getCombat?.()?.damageMapContains?.(other) === true;
  }

  /** Bot-only: ends the player's attack (the target is dropped, the fight's timers stop). */
  resetCombat(handle) {
    this._srv(handle)?.getCombat?.()?.reset?.();
  }

  /** Bot-only: forgets who attacked the player, so it is no longer "under attack". */
  clearUnderAttack(handle) {
    this._srv(handle)?.getCombat?.()?.setUnderAttack?.(null);
  }

  /** Bot-only: forgets the damage the player has taken, so no one has kill credit on it. */
  clearDamageMap(handle) {
    this._srv(handle)?.getCombat?.()?.clearDamageMap?.();
  }

  /** Bot-only: the player follows `target` to attack it (null: stop). */
  setCombatFollowing(handle, target) {
    this._srv(handle)?.setCombatFollowing?.(ClientQueries.playerOf(target));
  }

  /** Bot-only: the player interacts with (faces) `target`, or no one (null). */
  setInteraction(handle, target) {
    this._srv(handle)?.setMobileInteraction?.(ClientQueries.playerOf(target));
  }

  /** Bot-only: the player stops facing a tile or anyone it was turned to. */
  faceNobody(handle) {
    this._srv(handle)?.setPositionToFace?.(null);
  }

  /** Bot-only: the player stops interacting with and facing anyone. */
  clearInteraction(handle) {
    const player = this._srv(handle);
    player?.setMobileInteraction?.(null);
    player?.setPositionToFace?.(null);
  }

  /**
   * Testing, for code the agent MCP runs: sets an NPC's hitpoints (1 to its maximum) to try one phase of a fight.
   * `npc` is an NPC handle (npcsNear) or its index (sdk.getNearbyNpcs). Returns `{ ok: true, hitpoints, max }` or
   * `{ ok: false, error }`. A script plays as a player does and never changes an NPC.
   */
  setNpcHitpoints(npc, hitpoints) {
    if (this.actor !== "any") throw new Error("sdk.admin.setNpcHitpoints: for code the agent MCP runs; a script plays the game as a player does");
    try {
      const target = typeof npc === "number" ? this.core.World.getNpcs().get(npc) : ClientQueries.playerOf(npc);
      return { ok: true, ...require("../../accounts/setup/Actions.AccountSetup").setNpcHitpoints(target, hitpoints) };
    } catch (error) {
      return { ok: false, error: error.message };
    }
  }

  /** The hitpoints the player will have once the hits already on their way land. */
  hitpointsAfterPendingDamage(handle) {
    const pending = this._srv(handle)?.getHitpointsAfterPendingDamage?.();
    return Number(pending ?? this.level(handle, "hitpoints"));
  }
}

module.exports = { Queries: QueriesAdminCombat };
