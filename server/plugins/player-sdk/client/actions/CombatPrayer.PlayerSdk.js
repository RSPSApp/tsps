"use strict";

// PlayerActions methods of the `actions` group: Combat and prayer.
// Installed on PlayerActions.prototype by PlayerActions.PlayerSdk.js (runtime/), which holds the class, its state and its shared helpers.

const { fail, ok } = require("../../PlayerActions.PlayerSdk").shared;

class PlayerActionsCombatPrayer {
  // ---------------------------------------------------------------------------------------
  // Combat and prayer
  // ---------------------------------------------------------------------------------------


  /** Attack an NPC (an sdk entry, a name or a pattern); succeeds once the player is fighting it. */
  async attack(target, { timeoutTicks = 10 } = {}) {
    const npc = this._npc(target, "Attack");
    if (!npc) {
      const other = this._player(target);
      if (other) return this.attackPlayer(other, { timeoutTicks });
      return fail("npc_not_found", `No ${target} to attack nearby`);
    }
    // Already in combat (being hit by another) says nothing about this click: only then is the target itself waited for.
    const wasInCombat = this.sdk.client.read.getPlayer().inCombat;
    this.sdk.client.write.interactNpc(npc.index, "Attack");
    try {
      await this.sdk.client.actions.waitForCondition((sdk) => sdk.client.read.getPlayer().targetIndex === npc.index || (!wasInCombat && sdk.client.read.getPlayer().inCombat), timeoutTicks);
      return ok(`Attacking ${npc.name}`, { targetType: "npc", target: npc });
    } catch {
      return fail("out_of_reach", `Could not attack ${npc.name}`, { targetType: "npc", target: npc });
    }
  }

  /** Attack a player by name or entry; fails with the reason when the game refuses (level range, area). */
  async attackPlayer(target, { timeoutTicks = 10 } = {}) {
    const other = this._player(target);
    if (!other) return fail("npc_not_found", `No player ${target} nearby`);
    this.sdk.client.write.interactPlayer(other.index, "Attack");
    try {
      await this.sdk.client.actions.waitForCondition((sdk) => sdk.client.read.getPlayer().targetIndex === other.index, timeoutTicks);
      return ok(`Attacking ${other.name}`, { targetType: "player", target: other });
    } catch {
      return fail("not_attackable", `Could not attack ${other.name}`, { targetType: "player", target: other });
    }
  }

  /** Cast a combat spell on an NPC (by name or entry). */
  async castSpell(target, spell, { timeoutTicks = 5 } = {}) {
    const npc = this._npc(target);
    if (!npc) return fail("not_found", `No ${target} nearby`);
    const xp = this.sdk.client.read.getSkillXp("Magic");
    this.sdk.client.write.spellOnNpc(npc.index, spell);
    try {
      await this.sdk.client.actions.waitForCondition((sdk) => sdk.client.read.getSkillXp("Magic") > xp, timeoutTicks);
      return ok(`Cast ${spell} on ${npc.name}`, { target: npc });
    } catch {
      return fail("not_cast", `${spell} on ${npc.name} did not land`, { target: npc });
    }
  }

  /** Cast a combat spell on a player. */
  async castSpellOnPlayer(target, spell, { timeoutTicks = 5 } = {}) {
    const other = this._player(target);
    if (!other) return fail("not_found", `No player ${target} nearby`);
    const xp = this.sdk.client.read.getSkillXp("Magic");
    this.sdk.client.write.spellOnPlayer(other.index, spell);
    try {
      await this.sdk.client.actions.waitForCondition((sdk) => sdk.client.read.getSkillXp("Magic") > xp, timeoutTicks);
      return ok(`Cast ${spell} on ${other.name}`, { target: other });
    } catch {
      return fail("not_cast", `${spell} on ${other.name} did not land`, { target: other });
    }
  }

  /** Cast a spell on an inventory item (alchemy, enchanting). */
  async enchantItem(target, spell, { timeoutTicks = 5 } = {}) {
    const item = this._inv(target);
    if (!item) return fail("no_item", `No ${target} in the inventory`);
    const xp = this.sdk.client.read.getSkillXp("Magic");
    this.sdk.client.write.spellOnItem(item.slot, spell);
    try {
      await this.sdk.client.actions.waitForCondition((sdk) => sdk.client.read.getSkillXp("Magic") > xp, timeoutTicks);
      return ok(`Cast ${spell} on ${item.name}`, { item });
    } catch {
      return fail("not_cast", `${spell} on ${item.name} did not work`, { item });
    }
  }

  /** Switch a prayer on (by name or id), if the player can use it. */
  async activatePrayer(prayer) {
    if (this.sdk.client.read.isPrayerActive(prayer)) return ok(`${prayer} is already on`);
    this.sdk.client.write.togglePrayer(prayer);
    try {
      await this.sdk.client.actions.waitForCondition((sdk) => sdk.client.read.isPrayerActive(prayer), 3);
      return ok(`${prayer} on`);
    } catch {
      return fail("not_activated", `${prayer} did not switch on (level or points?)`);
    }
  }

  /** Switch a prayer off. */
  async deactivatePrayer(prayer) {
    if (!this.sdk.client.read.isPrayerActive(prayer)) return ok(`${prayer} is already off`);
    this.sdk.client.write.togglePrayer(prayer);
    try {
      await this.sdk.client.actions.waitForCondition((sdk) => !sdk.client.read.isPrayerActive(prayer), 3);
      return ok(`${prayer} off`);
    } catch {
      return fail("not_deactivated", `${prayer} is still on`);
    }
  }

  /** Switch every active prayer off. */
  async deactivateAllPrayers() {
    for (const name of this.sdk.client.read.getActivePrayers()) await this.deactivatePrayer(name);
    return ok("All prayers off");
  }
}

module.exports = PlayerActionsCombatPrayer;
