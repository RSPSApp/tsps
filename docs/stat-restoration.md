# Stat restoration

How boosted and lowered stats return to base on their own, and how Hitpoints regenerate.

- Lowered stats and Hitpoints: `Player.processStatRestoration`
  (`server/src/main/typescript/elvarg/game/entity/impl/player/Player.ts`), every turn, on cycle
  deadlines so player bots, which take turns on a stride, catch up.
- Boosts other than Hitpoints (`server/plugins/items/Potions.plugin.js`): combat skills on the continuous
  boost cycle in `processBoostDecay`, the others in `sendBoostDrainTimer`. Both hold divine and overload
  boosts and pause while the player is offline.
- Gear: `stats:hitpoints-regen` (`{ player, fast, amount }`, once per Hitpoints countdown), answered
  by the Hitpoints cape (`skillcapes/Passive.SkillCapes.js`) and the regen bracelet
  (`combat/effects/RegenBracelet.EquipmentEffects.js`).
- Telling a restored point from a heal or a potion: `skills:current-level-changed` has `cause`
  "regeneration" for what `processStatRestoration` gives, "level-up" for the levels gained, and none otherwise.

Tests: `server/tests/stat-restoration.test.cjs`, `server/tests/consumable-edge-cases.test.cjs`.

## Sources

Everything here comes from these OSRS Wiki pages, except when non-combat boosts drain (recordings, below):

- [Temporary skill boost](https://oldschool.runescape.wiki/w/Temporary_skill_boost): boosts decay
  one level per minute on a continuous cycle that does not start with the boost; Preserve extends
  the cycle from 60 to 90 seconds, and must have been on for 15 seconds before it affects a boost.
- [Hitpoints](https://oldschool.runescape.wiki/w/Hitpoints): 1 Hitpoint per minute; Rapid Heal or a
  Hitpoints cape double it (they do not stack with each other); a regen bracelet doubles it again
  and stacks with either (4 per minute). Hitpoints above base decay one per minute, "identically to
  other temporary boosts", and activating Rapid Heal or logging out restarts that timer.
- [Rapid Heal](https://oldschool.runescape.wiki/w/Rapid_Heal): 1 Hitpoint per 30 seconds; switching
  it on or off resets the countdown (to 30 or 60 seconds).
- [Rapid Restore](https://oldschool.runescape.wiki/w/Rapid_Restore): lowered stats other than
  Hitpoints and Prayer restore at twice the rate, on a timer of its own that restores every 60
  seconds from the moment the prayer is switched on.
- [Regen bracelet](https://oldschool.runescape.wiki/w/Regen_bracelet): doubles the amount of each
  natural regeneration; with Rapid Heal or a Hitpoints cape, 2 Hitpoints every 30 seconds.

## What the server does

- A lowered stat (not Hitpoints or Prayer) gains a point every 100 ticks. Before, the core and the
  potions boost cycle each restored a point a minute, so drains came back twice as fast (three
  times with Rapid Restore).
- Rapid Restore adds a point every 100 ticks counted from when it is switched on.
- Hitpoints heal a point every 100 ticks, every 50 with Rapid Heal or a Hitpoints cape, and a regen
  bracelet doubles each heal. Before, Rapid Heal and the cape healed 2 points a minute and the
  bracelet did nothing.
- Hitpoints above base (anglerfish, Saradomin brew) drop a point every 100 ticks. Before, they
  never dropped. Rapid Heal switched on or off restarts the countdown; the Hitpoints timer is not
  saved, so a relog restarts it too.
- Combat skills (Attack, Strength, Defence, Ranged, Magic) and the others drain on separate timers (Wiki,
  Temporary skill boost). The others drain as the "Boosts draining" countdown (script 4518, [settings](settings.md))
  wraps to a full period: in the recordings of rsprox.net and rsprox.com, all 208 such drains sent with a countdown
  read `[100,100]`, while combat drains read 100, 75, 50 and 25 alike. The countdown starts at 75 on the first send after
  something is boosted, so with nothing else boosted the first point goes 75 to 100 ticks after the boost; a boost
  taken while one is running joins it. Preserve adds 50 ticks to it once it has
  been on for 15 seconds and takes them back as it goes off, as recorded ([settings](settings.md)), so with it on
  these drains come every 150 ticks and flicking it does nothing. No such drain is recorded with Preserve on: that
  they follow the countdown then too is ours, and the 13 seconds Preserve lingers for the combat skills do not apply.
- Preserve stretches a boost cycle by 30 seconds when it has been on for 15 seconds as the minute
  ends. Before, Preserve had no effect: the only code that read it never ran.
- A logout, a server stop or a crash keeps the boost cycle's 15-second segment, which starts again at
  the login (Wiki). See [settings](settings.md) for the recordings.
- Player bots keep their boosts, as before; their lowered stats and Hitpoints restore.

## Not covered

- Ruinous Powers' Berserker should stretch only combat boosts (Wiki, Preserve's trivia); here it lengthens the
  other skills' countdown too.
