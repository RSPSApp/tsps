# Magic Dart and the Slayer's staff (e)

`server/plugins/items/SlayersStaff.plugin.js` holds the rules the standard-spellbook Magic Dart and the
Slayer's staff (e) share. The spell itself (animation, projectile, 30 XP, 4 mind and 1 death rune) is
`CombatSpells.MAGIC_DART`.

## Verified

Source: the OSRS Wiki pages for [Magic Dart](https://oldschool.runescape.wiki/w/Magic_Dart),
[Slayer's staff (e)](https://oldschool.runescape.wiki/w/Slayer%27s_staff_(e)) and
[Slayer's enchantment](https://oldschool.runescape.wiki/w/Slayer%27s_enchantment). One recording of the spell was read:
rsprox.com `ed114ffa542049d097243f741f1093ce`, ticks 5571-5713, another player's green darts (animation 1576,
projectile 328 from height 172 to 124, starting at 51 and landing at 76 from 3 tiles). No recording of a white one was found.

- **Requirements:** 50 Magic and 55 Slayer to cast, with a Slayer's staff, Slayer's staff (e), Staff of the
  dead, Toxic staff of the dead, Staff of light or Staff of balance wielded. Before this change only the plain
  Slayer's staff worked, and Slayer was not checked.
- **Maximum hit:** `floor(Magic / 10) + 10` (table: 15 at 50-59 Magic, 19 at 90-99, 20 above 99). Before this
  change it was a flat 19.
- **Slayer's staff (e):** against the player's assigned monster the maximum hit is `floor(Magic / 6) + 13`
  (the Wiki's staff page table: 25 at 75 Magic, 31 at 108). The Magic Dart page's text writes the same
  formula with a typo; its table agrees with this one.
- **Colour:** from the Slayer's staff (e) the dart is white, on a task or not, and "splashed spells still retain
  their green colour" (Magic Dart page). The graphics are the cache's `slayer_magicdart_enchanted_travel` (1373)
  and `slayer_magicdart_enchanted_impact` (1374). The flight is sent once the cast is rolled, in the same tick
  (`CombatSpell.launchProjectile`, event `magic:projectile-look`), because only then is a splash known. The white
  impact's height, 124, is the one 1374 is recorded at on players at the Grand Exchange (rsprox.com
  `44ae5f02f52449c3a5e1a7cd99c2910b`, tick 1938), not from a cast.
- **Charges:** the staff holds 2,500; each Magic Dart hit on the assigned monster spends one, misses and other
  targets spend none, and an empty staff reverts to a Slayer's staff.
- **Enchanting:** a Slayer's enchantment used on a Slayer's staff makes a Slayer's staff (e) with 2,500
  charges. The enchantment drops on Krystilia's Slayer tasks ([slayer.md](slayer.md), `Keys.Slayer.js`).
- **Check and Revert** (issue 8089): the infobox lists "Wield, Check, Revert" and worn "Check". Check, carried
  or wielded, gives the charges left; Revert asks first, then turns the staff back into a Slayer's staff and
  forfeits its charges. Transcript:Slayer's enchantment: "Reverting it will not give your spell parchment back."

## Not covered

- The Wiki gives no message for casting without a qualifying staff or with too little Slayer. The generic
  "You do not have the required equipment to cast this spell." and "You need a Slayer level of 55 to cast this
  spell." are ours, not captured.
- No source records the staff's Check line, the Revert prompt or the Revert reply. "Your Slayer's staff (e) has N
  charges remaining." follows the other charged staves; the prompt and "You revert your staff to a Slayer's
  staff." are ours.
