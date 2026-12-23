# Prayer drain

Prayer points are drained by `PrayerHandler.processDrain` (`server/src/main/typescript/elvarg/game/content/PrayerHandler.ts`),
once per tick while a prayer is on. Tests: `server/tests/prayer-drain.test.cjs`.

## Sources

- **The OSRS Wiki, [Prayer](https://oldschool.runescape.wiki/w/Prayer):** every prayer has a drain
  effect; each tick the effects of the active prayers are added to a counter, and a point is lost
  each time the counter reaches the drain resistance, `60 + 2 * prayer bonus`. Examples from the
  page: Thick Skin (1) costs a point every 36 seconds and Protect from Melee (12) every 3 seconds
  at 0 bonus.
- **rsprox recordings** ([rsprox.net database](https://rsprox.net/database)): recordings 1764 and
  1852 (rev 227) and 4152 (rev 238) show Prayer drop to 0 on one tick and the prayers switched
  off, with the message below, on the next. Recordings 1224, 1232 and 4134 (rev 238) carry the
  same message with the prayers switched off.

## What the server does

- The drain effects are the Wiki's whole numbers (`PrayerData.drainEffect`): Thick Skin, Burst of
  Strength, Clarity of Thought, Sharp Eye, Mystic Will and Rapid Restore 1; Rapid Heal, Protect
  Item and Preserve 2; Retribution 3; Redemption and the tier 2 combat prayers 6; Smite 18; the
  tier 3 combat prayers, the three Protect prayers and Chivalry 12; Piety, Rigour and Augury 24. Before, the
  numbers were per-minute rates scaled by 0.6, which drained the first-tier prayers three times as
  fast (Thick Skin took a point every 12 seconds), Chivalry almost twice as fast, and Rapid
  Restore, Rapid Heal, Protect Item, Preserve, Smite, Piety, Rigour and Augury slightly off.
- Prayers switched on from none are not charged on that tick ("The free tick" below). That doesn't
  hold off the shutdown below: if a Smite takes Prayer to 0 on the tick a prayer was clicked on,
  every prayer still goes off that tick, so a death on that tick takes Protect Item and Retribution
  with them (Wiki: [Smite](https://oldschool.runescape.wiki/w/Smite), the 12 January 2017 change).
  Until 2026-12-16 the free tick skipped the shutdown as well.
- When Prayer is 0 at the start of the next drain tick, every prayer is switched off and the
  player gets "You have run out of prayer points, you can recharge at an altar." Whatever
  took the points to 0 (the drain itself, Smite, a monster's drain) leads to the same shutdown, except
  a Redemption heal (below). The old text was "You have run out
  of Prayer points!", sent on the same tick, with an extra copy of the switch-off sound on
  top of the per-prayer ones; the recordings have only the per-prayer sounds.

- Redemption (`CombatFactory.handleRedemption`) takes Prayer to 0 and switches only itself off with the
  heal, without a message or switch-off sound. The other prayers go off, with the run-out line and synth
  2672, the tick after the drain counter next fills: 1 to 6 ticks after the heal in 47 recorded heals.
  The Wiki's [Redemption](https://oldschool.runescape.wiki/w/Redemption) page says they "may take a short
  while to deactivate". With only Redemption on there is no run-out line (101492 t232, 101591 t13027).
- How that was read: the counter isn't sent, so it was rebuilt from each recording's active prayers
  (varp 83) and the ticks on which points went, over every prayer bonus and starting count that fits.
  The 31 heals that could be rebuilt all fit "the tick after the counter fills, the heal's own tick
  included", and 17 fit nothing else (100952 t4521-4526, 101114 t1326-1328, 101111 t1937-1938).

### Recorded difference

The server follows the Wiki's [Smite](https://oldschool.runescape.wiki/w/Smite) page for every other
drain: "Prayers are deactivated the moment prayer points reach 0." Recordings differ: 75 drops of 2 or
more points to 0 without Redemption ran out 2 to 9 ticks later. The 4 that could be rebuilt fit the same
counter rule as Redemption (101515 t1194-1196, 101708 t3484-3486 and t6938-6940, 3275 t30791-30796).
None is known to be a Smite.

## The free tick

The Wiki's [Prayer](https://oldschool.runescape.wiki/w/Prayer) page (revision 15436298) describes 1-tick flicking, where
prayers switched off and on again on every tick cost nothing. The tick is only free when nothing was on as the first prayer
was clicked:

| Clicked in one tick | Charged that tick |
| --- | --- |
| The first prayers, with none on | nothing |
| Every prayer off, then the same ones on again (a 1-tick flick) | nothing |
| A prayer beside others that stay on | every prayer on at the end of the tick |
| A prayer in place of another (Protect from Melee to Protect from Magic) | every prayer on at the end of the tick |
| One prayer off and on again while others stay on | every prayer on at the end of the tick |
| The quick-prayer orb, over other prayers | every prayer on at the end of the tick |

This was read from the recordings the same way as the Redemption rule above: the counter rebuilt from the active prayers
(varp 83) and the ticks on which points went, over every prayer bonus and starting count that fits. How many stretches of 30
ticks in which 3 or more points went fit each rule:

| Stretches with | How many | Fit the table | Fit "any activation makes the tick free" |
| --- | --- | --- | --- |
| Only swaps beside other prayers (28 recordings) | 681 | 678 | 7 |
| Prayers added beside others (28 recordings) | 69 | 66 | 4 |
| One prayer off and on beside others (5 recordings) | 39 | 39 | 0 |
| The only prayer swapped for another, or everything off and on (14 recordings) | 95 | 95 | 36 |
| Prayers on from none and off to none (12 recordings) | 53 | 35 | 33 |

- The last row doesn't tell the two rules apart. Of 120 longer stretches like it (40 ticks), 40 fit only a free first tick
  and 1 only a charged one.
- The quick-prayer orb over other prayers: all 27 that could be rebuilt fit a charged tick, and 11 fit nothing else.
- Everything off and on again: only 5 could be rebuilt. All fit a free tick, but 4 fit a charged one too, so this row rests
  on the Wiki.

Until 2026-12-22 any prayer switched on made the whole tick free, so swapping prayers, or clicking a cheap one on every tick,
stopped the drain of all of them. Tests: `server/tests/prayer-drain-first-tick.test.cjs`.

## Resetting the counter

The Wiki's [Prayer](https://oldschool.runescape.wiki/w/Prayer) page says the prayer fraction (the
drain counter) "can be reset through a rejuvenation pool, the Falador shield prayer recharge, or
dying", and that drinking a Prayer potion does not reset it. The
[Falador shield 4](https://oldschool.runescape.wiki/w/Falador_shield_4) page dates the recharge
reset to April 2023, and the Prayer page lists praying at an altar in the same update. So
`FaladorShield.DiaryRewards.js` (only on a recharge that spends a charge, not at full Prayer or with
no charge left), `RejuvenationPool.plugin.js` (the pools that restore Prayer) and `handlePrayerAltar`
in `Altars.plugin.js` (only when it restores Prayer) call `player.setPrayerPointDrain(0)`; Prayer potions leave it alone. Before, the counter
carried over, so the next point went early. Checked in game with Thick Skin on: with the counter at
about 40, a recharge moved the next point from about 10 ticks away to a full 60 ticks away. Tests:
`server/tests/diary-rewards.test.cjs` and `server/tests/prayer-drain-reset.test.cjs`. Dying already clears it, as the prayers are switched off.

## Not covered

- Whether the drain counter is kept while no prayer is on. The server clears it when the last prayer goes off; the
  recordings that start from none don't settle it.
- The "You have been disabled and can no longer use protection prayers." texts of the prayer
  block (`PrayerHandler.canUse`, `CombatFactory`) differ from the recorded "You've been injured and
  can't use protection prayers!".
