---
quest: Lair of Tarn Razorlor
key: lair_of_tarn_razorlor
status: passed-with-issues
tested: 2026-12-07
tester: agent
model: claude-opus-5-5
commit: 308f6d8bbf
cache: osrs-242_2026-11-03
start: checkpoint
travel: manual
---

# Lair of Tarn Razorlor

The latest run played the miniquest from the Passageway through the fight, the diary and the terror dog cave, then a
relog, the Salve amulet enchant and Odovacar's paid bank. The route through the ruins could not be travelled with
`travel_to`, and the player was teleported to the Passageway and to Odovacar.

## Findings

Newest first. One line each, linked to its issue or PR when there is one.

- **fixed, automated checks only** [#7611](https://github.com/RSPSApp/tsps/issues/7611), [#7623](https://github.com/RSPSApp/tsps/pull/7623): spear searches route to the corridor end the player can walk to without crossing the lane (fewest steps, accounting for the rotated loc's offset; from 3191,4558 that is the south end of 20588; this route choice is inferred from the map, since rsprox 930044 only shows a player coming up from the south, walking along y 4555 and searching from that end), and cross only that lane; repeated pillar clicks are ignored until the delayed animation finishes; crusher/log falls reset their long final pose without clearing a newer animation or movement owner. Tarn keeps his tile when he becomes the mutant (no move, no sequence reset: 930044:10034); as the ghost he keeps the mutant's south-west tile, his death sequence is cleared and his pursuit steps him east beside the player (930044:11295-11299). The diary camera is the recorded single move and look, height 400, rate 4/4 (930044:12662).
- **pending visual acceptance** [#7611](https://github.com/RSPSApp/tsps/issues/7611): the transformation appearance and pillar/fall animation playback still need a real-client pass; automated checks do not establish visual parity.

- **open** Where the recordings and the Wiki disagree, the code follows the recordings and waits on a maintainer:
  - the mutant casts magic at melee range (Wiki: solely melee if approached). Rev 243 normal-world recording 930044 (ticks 658-698): all 11 of his attacks are the cast (seq 5613, 9 bolts and 2 summons), 9 with the player on a touching edge, none melee. That player prayed Protect from Melee for the edge casts; whether he melees a player praying Magic is not recorded
  - the trapdoor does 7 damage (Wiki 8)
  - the spear wall takes a tenth of current Hitpoints (Wiki 7-10)
  - the miniquest completes on taking the diary (Wiki: on reading it)
  - the diary's tile is 3184,4634 (Wiki 3179,4634)
  - the log trap stays off for 99 ticks after its button (Wiki 10-15 seconds)
- **fixed** Review 4 (cffc828619), from unit tests only, not replayed in game: a pair now wakes 2-4 ticks after a
  player comes within 2 tiles along and 1 across its walls (rsprox 3081 delays 4, 3, 2, 4, 4, 2 and 3), so 3175,4598
  no longer wakes the east pair. Walls a player falls or walks away from go back to rest and drop their clock.
- **fixed** Review 3 (f478ffd73f), from unit tests only, not replayed in game: the crusher walls never rested and
  all moved in step, so a straight walk along the y 4600 ledge was always crushed. Each pair now wakes when a player
  comes within 2 tiles and runs on its own clock. The wake rule (2 tiles, 2 ticks) is the closest fit to rsprox 3081,
  not a recorded rule.
- **fixed** Review 2 (8b58169c9c), from unit tests only, not replayed in game:
  - A spike disarm or a death in a trap left the busy varbit set.
  - A wall going out didn't crush a player standing in its way.
  - Every wall in view played its push animation each cycle.
  - Odovacar's Collect used an invented refusal for ultimate ironmen.
- **fixed** Review 1 (8b486601f5), from unit tests only, not replayed in game:
  - The diary taken with a full pack completed the miniquest and lost the diary.
  - The wall crushers were always armed.
  - The Slayer gate read the boosted level.
  - A second hit restarted the mutant's change and healed the ghost.
  - The lair's Entrance didn't ask for Haunted Mine.
  - Two of the three Salve amulet (i) ids couldn't be enchanted.
  - The log hit a player at their respawn point.
  - Spike and log damage were fixed values.
  - Odovacar treated ultimate ironmen differently on his two options.
- **open** `travel_to` finds no route through the ruins: it does not know the ruins' passages, which this
  plugin handles. Its jump legs also click the next pillar while the last jump is still playing.
- **fixed** Odovacar's "Here's 100 coins. Let me access my account now." ended the chat without charging or opening
  the bank. His transcript's "If the player is an ultimate iron man" condition went unanswered and was taken as the
  fallback. Fixed before this run's commit.
- **fixed** After one pillar jump, later clicks did nothing because the jump's exact move was never cleared. Fixed
  before this run's commit.

## Runs

Newest first. A rerun adds an entry; it never rewrites an older one.

### 2026-12-07 · agent · claude-opus-5-5

- **Start:** an account with Haunted Mine complete and 99 Slayer, already inside the ruins. `travel_to` jumped the
  pillars and the log knocked the player off. With no route on from there, the player was placed at the Passageway
  (3185, 4601, 0) with `::tele`.
- **Route:** Enter Passageway (20539). The cutscene played with Tarn's line, then the fight started (varbit 3290 = 1).
  Killed the two terror dogs and the summoned animated armour. Mutant Tarn fell to 1 Hitpoint, spoke, and turned into
  Tarn's ghost. Killing the ghost gave 5,000 Slayer XP and opened the cage (varbit 3290 = 2). Through the Passageway
  (15774) into the bedroom. Took Tarn's diary (varbit 3290 = 3), and the bars opened. The Passageway (16130) leads to
  the terror dog cave, with its prayer drain message.
- **Result:** after a relog the diary and the 5,000 XP were kept. The Passageway then leads straight to the terror
  dog cave (3149, 4644, 0). Using the diary on two Salve amulets opened the make menu, and both became Salve amulet (e)
  ("You enchant the Salve amulets."); the diary was kept. Odovacar (placed beside him with `::tele`): his talk, his
  Bank option and his Collect option each took 100 coins, with "You pay 100 coins to use the travelling bank.", and
  opened the bank or the collection box.
- **Not checked:** walking the whole ruins from the Haunted Mine; the crushers and trapdoors in game (unit tests and
  code only); leaving mid-fight and coming back; Odovacar's coinless answers and the ultimate iron man refusal in game.
