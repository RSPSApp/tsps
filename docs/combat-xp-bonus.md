# Combat XP bonus

Some monsters give more combat XP per damage than others. `NPC.getCombatXpMultiplier()` gives the
multiplier for one NPC, and `CombatFactory.rewardExp` puts it on every per-damage XP award of a
player's hit on that NPC.

## The formula

From the [Combat](https://oldschool.runescape.wiki/w/Combat) page (revision 15419318, "PvM bonus
experience"): "The normal amount of experience is multiplied by a constant based on the stats of the
monster itself." The formula is Mod Ash's (Discord, 19 April 2025: "Where the formula divides by 5120,
I believe it should multiply by 39, then divide by 200,000."):

```
multiplier      = 1 + floor(39 * averageLevel * (averageDefence + strengthBonus + attackBonus) / 200000) / 40
averageLevel    = floor((Attack + Strength + Defence + min(Hitpoints, 2000)) / 4)
averageDefence  = floor((stab defence + slash defence + crush defence) / 3)
```

- `attackBonus` and `strengthBonus` are the melee attack and melee strength bonuses (the infobox's
  `attbns` and `strbns`). `NpcDefinitionLoader` reads the strength bonus from `monsters-complete.json`
  into stats slot 6 for it. `NPC.getCurrentMaxHit` already read that slot for a drained or boosted
  Strength level (the Wiki's monster max hit formula), so such an NPC's melee max hit now uses the real
  bonus there too, still capped at its definition's max hit.
- The stats are those of the NPC's current form: its definition after a transform, or the stats of its
  combat override where a plugin set one (`NPC.setCombatOverride`). Ours: drained levels, a boss's
  raised levels (`setMaxLevelBoost`) and per-fight defence changes (`setDefenceBonusOverrides`) do not
  count, because the formula is given for the monster's listed stats and no recording shows a drain
  changing the bonus.
- Hitpoints are the instance's maximum (`NPC.getMaxHitpoints`), so a raid that scales hitpoints
  raises the bonus, up to 2,000 hitpoints. The 2,000 cap is from
  [Update:Bounty Hunter is Back!](https://oldschool.runescape.wiki/w/Update:Bounty_Hunter_is_Back!)
  (revision 14413029): "XP Modifiers for NPCs stops scaling with HP after 2,000 HP".
- Ours: hitpoints that a plugin changes as a phase of the fight, not as the monster's own pool, do not
  move the bonus, because the formula is given for the monster's listed stats and no source shows a
  phase changing the bonus. The Whisperer's enrage gives her 140 hitpoints, so her plugin first sets
  the bonus of her full 900 as her own value: 82.5%, where 140 would give 45%. A form the Wiki lists
  with its own hitpoints is its own pool, as Kephri's shielded form, the Wardens' Active form and the
  Archive Guardian in flight are; only the Whisperer's enrage is a phase. For the same reason a fight
  mechanic that changes a boss's levels during the fight keeps the bonus of its listed stats:
  Vardorvis' Strength rises and his Defence falls with his hitpoints, so his plugin sets the bonus of
  his listed levels as his own value as each fight starts, the Wiki's 55% post-quest and 95%
  awakened, where the levels from half his hitpoints down would give 57.5% and 97.5%. Xarpus'
  absorbing raises its levels too, but its fought forms have no melee attack, strength or defence
  bonuses, so the formula gives the Wiki's 0% at any level.
- The Ancient Guardian in Desert Treasure II pays x1.00 combat and Hitpoints XP in both its shield
  (12337, 100 hitpoints) and body (12336, 200) forms (rsprox 1703, revision 226, ticks 1035-1203),
  where the formula on the body's 200 hitpoints would give 2.5%, so its plugin sets 1 as its own value
  for its whole fight.
- A result below 1 becomes 1. The Wiki does not say so, but its infoboxes give 0% to the 140 weak
  monsters whose result is negative, and Cow (Nightmare Zone) Hard Mode, where truncating would give
  -2.5%, says 0% as well.
- Checked against the Wiki's `infobox_monster` Bucket: 2,183 of the 2,454 rows that have a value and
  complete stats match. Recordings confirm it where the infobox is blank: Lowerniel Drakan x1.575 and
  the Wyrd x1.25 (rsprox 4288, revision 239), Akkha x1.20 and Ba-Ba x1.15 (rsprox 14, revision 223).

## Which XP

- Every per-damage award of `rewardExp`: melee, Ranged and Magic damage XP in every style (controlled,
  longrange and defensive autocast included) and Hitpoints XP. Recordings show it on Strength and
  Hitpoints (Araxxor x1.675, rsprox 1087, revision 237, ticks 1098-2096), on Attack (Ba-Ba x1.15,
  rsprox 14, revision 223, ticks 3227-3255), on Ranged (Zebak x1.55, rsprox 14, ticks 355-542) and on a
  powered staff's Magic (Brutus x2, rsprox 4153, revision 238, ticks 545-605).
- Not a spell's base XP: the Combat page says "For magic, only the experience gained from damage dealt
  is multiplied, the base experience gained from casting remains the unchanged."
  `MagicCombatMethod.payBaseExperience` pays it without the bonus.
- Not Slayer XP. The Combat and [Slayer](https://oldschool.runescape.wiki/w/Slayer) (revision 15423886)
  pages say Slayer XP is multiplied too, but in rsprox 1087 (revision 237, normal world) every
  Mirrorback and Acidic Araxyte kill at ticks 1135-1996 gave 58 Slayer XP, their hitpoints, while their
  combat XP showed x1.075. The recording wins; Slayer XP stays the NPC's own value.
- The multiplier is applied before `SkillManager` floors each award to tenths, as recordings 4288, 1087
  and 14 show hit by hit (10 damage on Araxxor pays 67 to a melee style and 22.3 to Hitpoints).
- A plugin's own value (`NPC.setCombatXpMultiplier`) replaces the default for that NPC; it never
  multiplies it. A respawn starts from the default again.

## Not covered or not verified

- XP that does not go through `rewardExp` keeps its own rate: the dwarf multicannon, the Saradomin
  sword's lightning, the dragonfire shield's blast and the sea combat cannon. No source says whether
  live applies the bonus there.
- Shared XP, longrange and defensive Defence XP and the unmultiplied spell base XP follow the Wiki; no
  recording shows them.
