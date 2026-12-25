"use strict";

// The `write` group. One class per core it is installed on (Install.PlayerSdk.js joins them).
// Topic: Combat

const { Messages } = require("../../runtime/Sdk.PlayerSdk").shared;

// Installed on PlayerSDK by Sdk.PlayerSdk.js, which holds the class, its state and its shared helpers.
class SdkWriteCombat {
  /** Combat style by its slot on the combat tab (0-3). */
  sendSetCombatStyle(slot) {
    return this.send(Messages.combatStyle(slot));
  }

  /** Click the special attack bar (`offhand` for the offhand weapon's bar). */
  sendSpecialAttack(offhand = false) {
    return this.send(Messages.specialAttack(offhand));
  }

  /** Click a prayer by name ("Protect from Melee", "Piety") or id; it toggles. */
  sendTogglePrayer(prayer) {
    return this.send(Messages.togglePrayer(this.core, this.player(), prayer));
  }

  /** Turn autocast off through the combat tab's autocast selector (one click). */
  sendAutocastOff() {
    return this.send(Messages.autocastOff());
  }

  /** Switch auto retaliate on or off. */
  sendSetAutoRetaliate(on) {
    return this.send(Messages.setAutoRetaliate(on));
  }

  /** Cast a spell (by name) on an NPC by index. */
  sendSpellOnNpc(index, spell) {
    return this.send(Messages.castSpell(this.core, this.player(), spell, { kind: "npc", index }));
  }

  /** Cast a spell (by name) on a player by index. */
  sendSpellOnPlayer(index, spell) {
    return this.send(Messages.castSpell(this.core, this.player(), spell, { kind: "player", index }));
  }

  /** Cast a spell (by name) on an inventory slot (alchemy, enchanting). */
  sendSpellOnItem(slot, spell) {
    return this.send(Messages.castSpell(this.core, this.player(), spell, { kind: "inventory", slot }));
  }

  /** Cast a spell (by name) on a map object. */
  sendSpellOnLoc(x, y, id, spell) {
    return this.send(Messages.castSpell(this.core, this.player(), spell, { kind: "loc", id, x, y }));
  }

  /** Cast a spell (by name) on a ground item (Telekinetic Grab). */
  sendSpellOnGroundItem(x, y, itemId, spell) {
    return this.send(Messages.castSpell(this.core, this.player(), spell, { kind: "ground", id: itemId, x, y }));
  }

  /** Cast with no target (teleports, self-casts) or on `{ kind, ... }` as castSpell takes it. */
  sendSpellOnTarget(spell, target) {
    return this.send(Messages.castSpell(this.core, this.player(), spell, target));
  }
}

module.exports = { Sdk: SdkWriteCombat };
