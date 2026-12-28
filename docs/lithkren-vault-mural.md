# Lithkren Vault mural

The Mural between the two dragon chambers of the Lithkren Vault (Dragon Slayer II) tells the reader how
many of the vault's adamant and rune dragons they have killed.

Code: `server/plugins/areas/LithkrenVaultMural.plugin.js`.
Tests: `server/tests/lithkren-vault-mural.test.cjs`.

## What live does

| Fact | Source |
|---|---|
| The loc is `ds2_lithkren_vault_kcmural` (32144) at 1571,5079,0, with the option Read | cache; rsprox 722 |
| On the tick after the player reaches it, one message box (also in the chat as a mesbox line): "You inspect the mural. It reads:", "Adamant Dragons: N kills", "Rune Dragons: N kills" | rsprox 722 ticks 2508-2519 (revision 231, world 466, a normal members world); the [Wiki transcript](https://oldschool.runescape.wiki/w/Transcript:Mural) has the same lines. A Leagues V recording (revision 227) shows the same box |
| It shows "the player's kill count of the adamant and rune dragons in the vault" | [Wiki, Mural](https://oldschool.runescape.wiki/w/Mural) |

No animation or sound comes with it. The room's other mural (`Mural (Lithkren Vault)` on the Wiki) is
scenery with no option.

## How kills count

A kill counts for the player the death is credited to, when the NPC is `adamant_dragon` (8030) or
`rune_dragon` (8031), the vault's own. Dragon Slayer II's dragons (`ds2_adamant_dragon`,
`ds2_rune_dragon`) and the player-owned house's `poh_rune_dragon` don't count: the Wiki says "in the
vault". The quest's assault spawns those two variants (`DragonSlayerII.Quest.js`, `ASSAULT_DRAGONS`); it
used to spawn the vault's 8030 as its adamant dragon. The counts are saved with the player.

## Ours

- "0 kills" and "1 kills": the Wiki's transcript has only "[number] kills", and no recording shows
  either number.
- Kills made before this counter existed were never recorded, so everyone starts at 0.
