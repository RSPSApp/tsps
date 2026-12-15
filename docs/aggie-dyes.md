# Aggie's dyes

Aggie in Draynor Village makes red, yellow and blue dye for 5 coins plus the ingredients:
3 redberries, 2 onions or 2 woad leaves (OSRS Wiki, Aggie). Since the 26 March 2025 QoL update
she uses a Make-All menu. Code: `server/plugins/npcs/AggieDyes.plugin.js`; tests:
`server/tests/aggie-dyes.test.cjs`.

## From rsprox captures

- **The Dyes option.** Aggie is multinpc `aggie` (4284) on varbit `gobdip_met_aggie` (13597): 0 shows
  `aggie_1op` (120, Talk-to only), 1 shows `aggie_2ops` (121, Talk-to and Dyes). Live sets it to 1
  as Aggie says "What sort of dye would you like? Red, yellow or blue?" (rsprox.net recording
  1000216, rev 227, tick 466). Every other recording shows it already set at login.
- **Dyes** opens skillmulti mode 4, "How many bottles would you like?" with Blue dye, Red dye,
  Yellow dye in that order, opening on the most that can be made (recording 3198, rev 232,
  ticks 4925, 6706, 6712, 6720). All three are listed while any can be made: at ticks 6706 and 6712
  the player held no redberries and Red dye was still there.
- **An unaffordable pick** (tick 6714, Red with no redberries) shows objectbox_double with redberries
  and `coins_5`: "Aggie wants three redberries and five coins to make red dye." Nothing is taken.
  Yellow and blue follow the same wording ("two onions", "two woad leaves"), not recorded.
- **Dyes with no ingredients**: Aggie says "You don't have the ingredients I'd need for my dyes,
  dearie. I can make red, yellow and blue dyes. If you'd like some, just bring me the appropriate
  ingredients." with chathead animation chatquiz3 (local recording 1001362, rev 240, tick 1471).
- **Talk-to**: after "Okay, make me some red dye, please." the same skillmulti opens with only that
  dye, opening on the most that can be made (recording 3198, tick 4206: 6 redberries, so 2).
- **A pick** takes the ingredients and 5 coins, then adds the dye into the first free slot, and
  shows objectbox_double with the ingredient and the dye: "You hand the redberries and payment to
  Aggie.<br>Aggie produces a red bottle and hands it to you." (onions/yellow, woad leaves/blue the
  same way; recording 3198, ticks 4214, 5390, 6708, 6722; the chat line has a space for the
  `<br>`). More than one bottle reads "Aggie produces 3 blue bottles and hands them to you."
  (local recording 1001362, rev 240, ticks 1368 and 1462: 18 and 3 bottles). No sound.
- **Aggie brews it:** 1-3 ticks after each pick she turns to face 3085,3258 (her cauldron), plays
  `aggie_dye_making` (4352), and a map_anim plays on that tile with delay 5: `redberry_spotanim`
  (717), `onion_spotanim` (716) or `woadleaf_spotanim` (718), one per pick (recording 3198 ticks
  4216, 5391, 6710, 6725). The spread looks like her wander steps; the server plays it 2 ticks after.

## Ours

- A missing 5 coins counts as missing ingredients, for the Dyes menu's refusal and the want box.
- Make-All makes every bottle at once with one box; every recorded pick was a single bottle.
- Make-All makes only the bottles that fit: stacked woad leaves and coins free a slot only when
  emptied. With no room for one, nothing is taken and the player is told "You don't have enough
  inventory space." (no recording of a full pack).
- Talk-to's menu opens a tick after the chatbox closes (live opens it on the continue's tick), and
  only while the player is still within 3 tiles of Aggie.
- The Talk-to refusals are the transcript's boxes as statement boxes (not recorded).
- Using an ingredient on Aggie is not handled: the only recordings (90, 549; rev 227, before the
  Make-All menu) made one bottle at once and showed a single item box with "berries".
- The Wiki and the recordings word the Talk-to lines differently ("3 lots of redberries" against
  live's "Three lots of redberries and five coins to you."); the transcript's lines play.
