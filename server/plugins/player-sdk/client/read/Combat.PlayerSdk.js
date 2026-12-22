"use strict";

// The `read` group. One class per core it is installed on (Install.PlayerSdk.js joins them).
// Topic: Combat

const { combatSpellNameOf, specialRecord } = require("../../data/Data.PlayerSdk");
const { ClientQueries } = require("../../runtime/Queries.PlayerSdk").shared;
const { Messages, prayerLit, prayerNames, track } = require("../../runtime/Sdk.PlayerSdk").shared;

// Installed on ClientQueries by Queries.PlayerSdk.js, which holds the class, its state and its shared helpers.
class QueriesReadCombat {
  /** Whether a prayer (by id: sdk.data.prayers) is on for any player. */
  prayerActive(handle, prayerId) {
    const view = this._clientState(handle);
    if (view) return this._prayerLit(view, prayerId);
    const player = this._srv(handle);
    return !!player && this.core.PrayerHandler.isActivated(player, prayerId) === true;
  }

  /** Which prayers are on for the player: an array of booleans indexed by prayer id (sdk.data.prayers). */
  prayersOn(handle) {
    const view = this._clientState(handle);
    if (view) {
      const out = [];
      for (const id of this.core.PrayerData.prayerData.keys()) if (this._prayerLit(view, id)) out[id] = true;
      return out;
    }
    return [...(this._srv(handle)?.getPrayerActive?.() ?? [])];
  }

  /** Whether the player was seen casting a combat spell in the last few ticks (the cast animation; a client never sees which spell). */
  casting(handle) {
    const shown = this._shown(handle);
    if (shown !== undefined) return shown?.casting === true;
    return this._srv(handle)?.getCombat?.()?.getCastSpell?.() != null;
  }

  /** The combat spell the player autocasts, by name, or null. */
  autocastSpell(handle) {
    const view = this._clientState(handle);
    if (view) return view.widgets.vars.varbits[275] === 1 ? combatSpellNameOf(this.core.Autocasting.autocastSpell(view.widgets.vars.varbits[276] ?? 0)) : null;
    if (this.actor === "self") return null; // another player's autocast is not shown
    return combatSpellNameOf(this._srv(handle)?.getCombat?.()?.getAutocastSpell?.() ?? null);
  }

  /** The special attack of the weapon the player wields (sdk.data.special's record), or null. */
  special(handle) {
    const weapon = this._wornWeapon(handle);
    if (weapon !== undefined) return weapon > 0 ? specialRecord(this.core, this.core.CombatSpecial.getForWeaponId(weapon), weapon) : null;
    const player = this._srv(handle);
    const special = player?.getCombatSpecial?.();
    return special ? specialRecord(this.core, special, player.getEquipment().get(this.core.Equipment.WEAPON_SLOT)?.getId()) : null;
  }

  /** The player's special attack energy, in percent. */
  specialEnergy(handle) {
    const view = this._clientState(handle);
    if (view) return view.specialEnergy;
    return Number(this._srv(handle)?.getSpecialPercentage?.() ?? 0);
  }

  /** Whether the player's special attack is switched on. */
  specialActive(handle) {
    const view = this._clientState(handle);
    if (view) return view.specialActive === true;
    return this._srv(handle)?.isSpecialActivated?.() === true;
  }

  /** The combat style of the player's special attack ("melee", "ranged", "magic"), or null. */
  specialStyle(handle) {
    return this.special(handle)?.style ?? null;
  }

  /** Who the player is attacking (a handle), or null. */
  target(handle) {
    const shown = this._shown(handle);
    if (shown !== undefined) return shown?.faces ? ClientQueries.handleOf(shown.faces) : null;
    return ClientQueries.handleOf(this._srv(handle)?.getCombat?.()?.getTarget?.() ?? null);
  }

  /** Who last attacked the player and is still in combat with it (a handle), or null. */
  attacker(handle) {
    const shown = this._shown(handle);
    if (shown !== undefined) {
      // A client sees who faces whom: whoever in view faces this one is attacking it.
      const own = this.ownPlayer ?? this.core.World.getPlayerByName(this.username);
      const scene = shown ? require("../mirror/ClientScene.PlayerSdk").clientScene(this.core, own) : null;
      const found = scene && [...scene.players, ...scene.npcs].find((entry) => entry.actor !== shown.actor && entry.faces === shown.actor);
      return found ? ClientQueries.handleOf(found.actor) : null;
    }
    return ClientQueries.handleOf(this._srv(handle)?.getCombat?.()?.getAttacker?.() ?? null);
  }

  /** Who the player is interacting with (facing, for an attack or a follow), as a handle, or null. */
  interacting(handle) {
    const shown = this._shown(handle);
    if (shown !== undefined) return shown?.faces ? ClientQueries.handleOf(shown.faces) : null;
    return ClientQueries.handleOf(this._srv(handle)?.getInteractingMobile?.() ?? null);
  }
}

// Installed on PlayerSDK by Sdk.PlayerSdk.js, which holds the class, its state and its shared helpers.
class SdkReadCombat {
  /** Prayer points and the prayers switched on, by name. */
  getPrayerState() {
    const p = this.player();
    return {
      points: track(p, this.core.World).skills.get(this.core.Skill.PRAYER.getIndex())?.level ?? 0,
      active: this.getActivePrayers(),
      quickPrayers: track(p, this.core.World).quickPrayers,
    };
  }

  /** The names of the prayers that are on. */
  getActivePrayers() {
    const view = track(this.player(), this.core.World);
    return prayerNames(this.core).filter(({ id }) => prayerLit(view, this.core, id)).map(({ name }) => name);
  }

  /** Whether a prayer (name or id) is on. */
  isPrayerActive(prayer) {
    return prayerLit(track(this.player(), this.core.World), this.core, Messages.prayerId(this.core, prayer));
  }
}

module.exports = { Queries: QueriesReadCombat, Sdk: SdkReadCombat };
