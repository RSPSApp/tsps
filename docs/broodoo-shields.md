# Broodoo shields

`server/plugins/items/BroodooShields.plugin.js`. How they are made is in [crafting.md](crafting.md).

## What they do

When a player wearing a charged shield takes damage from an attack, there is a 10% chance that it spends a
charge and lowers one of the attacker's stats by 1 + 5%
([Broodoo shield](https://oldschool.runescape.wiki/w/Broodoo_shield)):

| Shield | Items, (10) to empty | Stat |
| --- | --- | --- |
| Poison (green) | 6215 to 6235 | Defence |
| Disease (orange) | 6237 to 6257 | Strength |
| Combat (blue) | 6259 to 6279 | Attack |

- The attacker must have at least 50% of its Hitpoints, and the stat must be at its base level: neither drained nor raised.
- It works from any distance and without fighting back.
- There are ten charges, one item id each, and no way to recharge. An empty shield keeps its bonuses.

## The recording

rsprox.com `1c7d0e9588ba46d68c3ddaaae7dc1db7`, tick 27457: a hellhound hits another player, who wears a poison
shield (3) (6229), for 8. In that tick the player plays `tbw_broodoo_shield_block` (2403) with
`tbw_shield_attack` (428) at height 92, and the hellhound shows `tbw_shield_impact_poison` (429) at height 200.
At the player's next appearance update they wear the (2) (6231). The other two colours use the cache's
`tbw_shield_impact_disease` (430) and `tbw_shield_impact_combat` (431), which nobody has recorded.

## Ours

- The other two impacts are shown at the recorded height of the poison one.
- A player who attacks counts as an opponent, with the same rule.
- A monster whose stat can't be lowered costs no charge and shows nothing.
- 1 + 5% is 1 plus 5% of the level before the drain, rounded down. The pages of the single shields say "by 1, and
  then 5% of their remaining total", which is one level less at 20, 40, 60, 80 and 100.
- Exactly 50% Hitpoints is enough, as the group page has it ("at least 50%"); the single pages say "over half".
- A Defence drain is told to the Combat Achievements' fight tracker (`combat:defence-lowered`), so that Chitin
  Penetrator credits the wearer.
- No sound is played: the recording is of another player, so it couldn't show one, and no page names one.

## Not done

- The Uncharge option on a charged shield does nothing. No source gives its prompt.
