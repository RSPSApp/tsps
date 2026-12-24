# Zogres

`server/plugins/npcs/Zogres.plugin.js` scales the hits players land on Zogres, Skogres and Slash Bash
(by NPC name). Slash Bash's own attacks are in
`server/plugins/quests/zogreflesheaters/SlashBash.ZogreFleshEaters.js` (see
[the quest's page](quests/zogre-flesh-eaters/README.md)).

## Damage taken (the Wiki)

| Attack | Damage | Source |
| --- | --- | --- |
| Anything else (melee, other spells, non-brutal arrows) | rolled hit ÷ 4, rounded down | Zogre / Skogre: "damage is reduced by 75%", Mod Ash: "Damage divided by 4. I didn't see any sign of a floor."; Slash Bash: "only hit up to 25% of their normal max hit" |
| Brutal arrows from the ammo slot | in full | Slash Bash: "Brutal arrows deal 100%"; Zogre / Skogre: "effective" |
| Crumble Undead | rolled hit ÷ 2, rounded down; at most 7 on Zogres and Skogres | Zogre / Skogre: "damage is halved, for a maximum of 7"; Slash Bash: 50%, no cap stated |

The hit is scaled after accuracy and before protection and the hitsplat (`onCombatHitDamage`).
Crumble Undead's base maximum of 15 halves to 7; the cap keeps a boosted cast (salve amulet, slayer helmet) on a
Zogre or Skogre at the page's 7.

## Disease

Their attacks, and those of the zombie with the ruined backpack (npc 880), can disease a player
(Wiki, Disease). The `disease` varp is set to five times the page's initial hitsplat: 50 for Zogres,
Skogres and the zombie (10), 75 for Slash Bash (15). An attack that deals 0 can too.

- Recorded: rsprox.com `e56637e7af85445dae01523129a7e314` (revision 243, a normal world), tick 1824.
  Slash Bash's breath of tick 1822 deals 0 through Protect from Missiles, and on that tick come "You have
  become diseased!" and the varp, 0 to 75.
- **Ours:** a new infection puts the value back up without starting the 30-tick drain over. Restarting it would
  make several zogres drain a player less than one does.
- A Sanfew serum takes 50 off, so one dose leaves 25 of Slash Bash's 75 and says "You feel slightly better."; the
  next one cures (the same recording, ticks 1829 and 1836).
- Not done: the dire bat, which the Disease page lists with an initial hitsplat of 1.
- **Ours:** the chance, one landed attack in 8, the same for all four. No page gives one, and the only
  recording of these fights found on rsprox.net or rsprox.com is too short to tell: Slash Bash's one
  attack before the player was immune diseased, the zombie's nine (ticks 507-555, all 0) didn't.

## Not covered

- Ours: only a player's own attacks are scaled. The pages list cannons and thralls as "Not immune" and
  say nothing of their damage.
