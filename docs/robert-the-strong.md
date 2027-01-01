# Robert the Strong

The guardian of Bob's dream in Dragon Slayer II. Code:
`server/plugins/quests/dragonslayerii/RobertSpecial.DragonSlayerII.js`, run each tick by the dream's area in
`DragonSlayerII.Quest.js`. Tests: `server/tests/robert-the-strong-special.test.cjs`.

No recording of the fight was found on rsprox.net or rsprox.com (searched for NPC 8057, spotanims 1475 and
1476, the animations below, his two shouts and the arena's map square), so this follows the OSRS Wiki
([Dragon Slayer II](https://oldschool.runescape.wiki/w/Dragon_Slayer_II?oldid=15430767),
[Robert the Strong](https://oldschool.runescape.wiki/w/Robert_the_Strong)), with ids from the cache.

## The special attack

- "Approximately every twenty-five seconds" he shouts "See if you can hide from this!" (42 ticks from shout to
  shout). He stands still and charges his bow (`ds2_robert_bow_charge`, 7893).
- He then fires a purple arrow (`ds2_robert_special` 7886, `ds2_robert_spec_launch` 1475,
  `ds2_robert_spec_travel` 1476). It deals "50+ damage" and turns every prayer off as it lands. Protect from
  Missiles does not reduce it: the Wiki names only the pillars as a way to avoid it.
- Behind any of the four pillars it does nothing. Whether the player is behind one is the server's own line of
  sight as he fires, and it must be blocked both ways: a player his ordinary arrows reach is not hidden, and
  standing at a pillar's side is not enough (Wiki: "Make sure you are completely behind the pillar").
- A player who stays there is teleported next to him with "Face me you coward!", which deals no damage. One who
  steps back into his sight first is not.

**Ours**, as no source gives them: the arrow leaves 5 ticks after the shout; the most it hits is 60; the pull comes
5 ticks after a blocked arrow; the first shout is 42 ticks into the fight; which of his two animations goes with the
charge and which with the shot (read from their names); and the arrow's flight, which is that of other archers' recorded arrows. Leaving through the Energy
Barrier ends the special and starts the count again.

## Not done yet

- The lightning bolt that strikes his bow: no graphic in the cache could be matched to it. `ds2_robert_spec_1` to `_3`
  (7874-7876) are animations for other models than his, and no graphic, NPC or scenery uses them.
- The special's sounds.

His ordinary arrows hit partly through Protect from Missiles (Wiki, Dragon Slayer II: "he is able to hit
partially through Protection from Missiles prayer"; Robert the Strong: his damage "is only partially reduced
by Protect from Missiles"): his own ranged method lets the prayer through for half of an accurate arrow
(`setProtectionShare(0.5)`, read on the landing tick as for every NPC arrow, so a last-tick flick still
counts). The Wiki gives no amount; **ours** is a half, as the Grotesque Guardians' Dusk likewise halves a
protected ranged hit. It is his ordinary arrows only: the special above already bypasses prayer, and he has
no melee in the dream.
