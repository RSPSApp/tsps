"use strict";

/**
 * The Mural between the two dragon chambers of the Lithkren Vault (ds2_lithkren_vault_kcmural: Read): how
 * many of the vault's adamant and rune dragons the reader has killed (docs/lithkren-vault-mural.md).
 *
 * rsprox 722 ticks 2508-2519 (rev 231, a normal members world): on the tick after the player reaches the
 * mural, one message box with a line for each dragon. Wiki (Mural): "the player's kill count
 * of the adamant and rune dragons in the vault", so Dragon Slayer II's own dragons (ds2_adamant_dragon,
 * ds2_rune_dragon) and the player-owned house's don't count.
 *
 * Ours: the line reads "0 kills" and "1 kills" too. The Wiki's transcript has only "[number] kills".
 */

const MURAL_LOC = "ds2_lithkren_vault_kcmural";
/** The vault's dragons: the NPC, the mural's word for it and the player's saved kills. */
const DRAGONS = [
  { npc: "adamant_dragon", label: "Adamant Dragons", attribute: "lithkren-vault:adamant-dragon-kills" },
  { npc: "rune_dragon", label: "Rune Dragons", attribute: "lithkren-vault:rune-dragon-kills" },
];

let core = null;

const killsOf = (player, dragon) => Number(player.getAttribute(dragon.attribute)) || 0;

function countKill({ killer, npcId }) {
  if (!killer?.isPlayer?.()) return;
  const dragon = DRAGONS.find((entry) => core.CacheDefinitions.getNpcId(entry.npc) === npcId);
  if (dragon) killer.setAttribute(dragon.attribute, killsOf(killer, dragon) + 1);
}

function read({ player, objectId }) {
  if (objectId !== core.CacheDefinitions.getLocId(MURAL_LOC)) return false;
  const lines = DRAGONS.map((dragon) => `${dragon.label}: ${killsOf(player, dragon)} kills`);
  player.getDialogueManager().startDialogues(new core.DialogueChainBuilder()
    .add(new core.StatementDialogue(0, ["You inspect the mural. It reads:", ...lines].join("<br>"))));
  return true;
}

module.exports = {
  name: "LithkrenVaultMural",
  description: "The Lithkren Vault's Mural tells how many of the vault's adamant and rune dragons the reader has killed.",
  members: true,
  register(api) {
    core = api.core;
    for (const dragon of DRAGONS) api.persistAttribute(dragon.attribute, 0);
    api.onNpcDeath(countKill);
    api.onObjectInteraction("Mural", { Read: read });
  },
};
