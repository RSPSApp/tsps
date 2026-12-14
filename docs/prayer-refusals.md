# Prayer refusals

What the prayer book answers when a prayer can't be switched on because of a level or an unlock.
All of these are chatbox messageboxes (`messagebox`, "Click here to continue"), whose text also
goes to the chat as a mesbox line, not plain game messages.

## Sources

rsprox captures (rsprox.net and the user's own recordings, cited by id):

| Case | Text | Recordings |
|---|---|---|
| Rigour not learnt | You need a `<col=000080>Prayer</col>` level of 74, a `<col=000080>Defence</col>` level of 70, and to have learnt the prayer in order to use `<col=000080>Rigour</col>`. | 227/1000311, 227/1000340, 237/01107 (Prayer 72, Defence 60) |
| Augury not learnt | ... level of 77, a ... Defence ... level of 70, and to have learnt the prayer in order to use ... Augury ... | local 1001226 ticks 4308-4318 (Prayer 93) |
| Preserve not learnt | You need a `<col=000080>Prayer</col>` level of 55 and to have learnt the prayer in order to use `<col=000080>Preserve</col>`. | local 1001221 (rev 230); 227/1000262, 227/1000273, 228/02246 and 228/02270 read "level of 55, and" |
| Learnt, below the Prayer level | You need a `<col=000080>Prayer</col>` level of 74 to use `<col=000080>Rigour</col>`. (77 / Augury the same) | 228/02246 (Prayer 70) |
| Chivalry / Piety locked | see [knight-waves.md](knight-waves.md) | |

The captures' `<br>`s differ between recordings of the same line (none, one, two), so they are
the box's wrapping and are left out of our text.

An unlearnt prayer gets the full requirement line even below its Prayer level (01107: Rigour at
Prayer 72), so the unlock check runs before the level check.

## What the server does

- `skills/PrayerUnlocks.plugin.js` answers `onPrayerDisabled` for an unlearnt Rigour, Augury or
  Preserve with the recorded line as a messagebox (`scrollPrayerLocked`).
- `PrayerHandler.canUse` refuses a prayer below its Prayer level with `levelRefusal`, as a
  messagebox. The Deadeye / Mystic Vigour upgrades use the same line with their own name and level.

## Quick-prayer orb

Clicking the quick-prayer orb (Activate) refuses with a plain game message and no sound, and sends
varp 375 (`quickprayer_active`, varbit 4103) back. The orb's cache script (7556) flips that varbit on
the click, so without the resend the orb stays lit with no prayer on. The resend follows the line in
every orb refusal of either kind in the local captures (1002313 is not among them, so was not checked):

| Case | Text | Recordings |
|---|---|---|
| No quick prayers selected | You haven't selected any quick-prayers. | 237/01098 t7384, 241/1001364 t1364, 241/1001438 t5316 |
| 0 Prayer points, quick prayers selected | You've run out of prayer points. | 243/1002313 t5770-5773 (one line per click), 227/1000351 t670 (local 101168), 227/1000304 t1407 (local 101104) |

`QuickPrayers.toggleQuickPrayers` sends both. Ours: with 0 points *and* nothing selected the 0-point
line wins; no capture has both at once.

## A prayer clicked at 0 points

The client answers by itself: cache script 462 prints "You need to recharge your Prayer at an altar."
and plays synth 2673. The server sends no line and no sound of its own, only the prayer's state. In a
sample of 24 such clicks from 17 recordings (100896 t3345 and 100899 t1485, for example) none has a server
refusal message or synth 447, which ours used to add.

## Not covered

- The level line is captured for Rigour and Augury only; every other prayer uses the same template.
- A learnt Rigour or Augury with enough Prayer but under 70 Defence uses the same chat line as
  Chivalry and Piety, naming the prayer: "You need a Defence level of at least 70 to use Rigour."
  Augury and Piety use their own names. No capture has that case.
