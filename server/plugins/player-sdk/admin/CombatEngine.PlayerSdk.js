"use strict";

// ClientQueries methods of the `admin` group: Combat.
// Installed on ClientQueries.prototype by Queries.PlayerSdk.js (runtime/), which holds the class, its state and its shared helpers.

const { ClientQueries } = require("../Queries.PlayerSdk").shared;

class ClientQueriesCombatEngine {
  // ---------------------------------------------------------------------------------------
  // Combat
  // ---------------------------------------------------------------------------------------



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

  /**
   * Bot-only: the player's own steps keep its fight going for `ticks` ticks (a step between
   * hits, rather than the combat follow pulling it back); 0 ends the hold.
   */
  holdMovement(handle, ticks = 1) {
    this._srv(handle)?.getCombat?.()?.preserveMovementForTicks?.(ticks);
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

  /** Bot-only: text over the player's head, without a chat message. */
  forceChat(handle, text) {
    this._srv(handle)?.forceChat?.(text);
  }

  /** Bot-only: the player follows `target` (null: stop). */
  setFollowing(handle, target) {
    this._srv(handle)?.setFollowing?.(ClientQueries.playerOf(target));
  }
}

module.exports = ClientQueriesCombatEngine;
