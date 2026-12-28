# Stat restoration

How boosted and lowered stats return to base on their own, and how Hitpoints regenerate.

- Lowered stats and Hitpoints: `Player.processStatRestoration`
  (`server/src/main/typescript/elvarg/game/entity/impl/player/Player.ts`), every turn, on cycle
  deadlines so player bots, which take turns on a stride, catch up.
- Boosts other than Hitpoints: the two continuous boost cycles in `processBoostDecay`
  (`server/plugins/items/Potions.plugin.js`), one for combat skills and one for the others, which
  also hold divine and overload boosts and pause while the player is offline.
- Gear: `stats:hitpoints-regen` (`{ player, fast, amount }`, once per Hitpoints countdown), answered
  by the Hitpoints cape (`skillcapes/Passive.SkillCapes.js`) and the regen bracelet
  (`combat/effects/RegenBracelet.EquipmentEffects.js`).
- Telling a restored point from a heal or a potion: `skills:current-level-changed` has `cause`
  "regeneration" for what `processStatRestoration` gives, "level-up" for the levels gained, and none otherwise.

Tests: `server/tests/stat-restoration.test.cjs`, `server/tests/consumable-edge-cases.test.cjs`.

## Sources

Everything here comes from these OSRS Wiki pages, except the gap between the two boost cycles:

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
- Attack, Strength, Defence, Ranged and Magic boosts drain on one cycle and every other skill's on another
  (Wiki, Temporary skill boost), 25 ticks later. No source gives the gap, so the 25 is ours: it is rsprox
  550's (Leagues; Slayer, 25 of 25 drains) and 820's (Grid Master; Mining, 8 of 8), but 1753's is 75 or 50. The modified stats
  overlay has one drain timer, which follows the combat cycle unless only other skills are boosted (ours).
- Preserve stretches each boost cycle by 30 seconds when it has been on for 15 seconds as the minute
  ends. Before, Preserve had no effect: the only code that read it never ran.
- A logout, a server stop or a crash keeps each boost cycle's 15-second segment, which starts again at
  the login (Wiki). See [settings](settings.md) for the recordings.
- Player bots keep their boosts, as before; their lowered stats and Hitpoints restore.

## Not covered

- What sets the gap between the two boost cycles, which differs by account and sometimes within a recording.
- Ruinous Powers' Berserker should stretch only combat boosts (Wiki, Preserve's trivia); here it stretches both cycles.
