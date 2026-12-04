# NPC hunt: line of sight

An aggressive NPC only takes a player it can see. The hunt in `NpcAggression.runAggression`
checks a sight line between the player and the NPC's south-west tile, the hunt range's origin
([Aggressiveness, Hunt range](https://oldschool.runescape.wiki/w/Aggressiveness#Hunt_range)),
with the same projectile rule combat uses (`RegionManager.canProjectileAttackBounds`). Scenery
that stops a projectile (a wall) hides the player; scenery that only stops walking (a fence)
does not.

## Why

Before this, the hunt checked distance only. A player standing inside Varrock at 3222, 3382 was
taken by the dark wizards south of the wall: six of them walked up to the wall and stood there
with the player as their target, unable to cast through it.

## Sources

- [Line of sight](https://oldschool.runescape.wiki/w/Line_of_sight): "a fundamental requirement
  for most interactions, including combat", blocked "by scenery (such as a wall or a tree)".
- [Aggressiveness](https://oldschool.runescape.wiki/w/Aggressiveness#Hunt_range): the hunt range
  is where an aggressive NPC searches for targets "and initiate[s] combat", from its south-west
  tile. The page does not mention sight.
- No Wiki page states the hunt's sight rule itself, and no rsprox capture was found that shows it
  directly (it needs a low-level player standing behind a wall inside a monster's hunt range).
  The only place the rule is written down is LostCity's 2004 engine and content
  (`HuntIterator`: `check_vis=lineofsight`, used by 54 of its 55 hunt modes, including the
  dark wizards' `ranged` mode). That is a reference codebase, not evidence of OSRS behaviour.

## Ours

- The sight line is the projectile rule for every NPC, melee ones included, so a fence does not
  hide a player from a melee NPC (it could not walk to them, but it could not before either).
- An area whose `npcAggression` hook returns `true` (forced aggression) skips the sight check,
  as it already skips the aggression range and the combat-level rule.
- The sight line starts at a large NPC's south-west tile only, as the hunt range does, while combat
  uses its whole footprint. A large NPC whose south-west tile is hidden does not start on a player
  another of its tiles could see, until one of them moves.
- God Wars followers there are forced aggressive when the player
  wears no god item, so they still take a player through a chamber wall.
