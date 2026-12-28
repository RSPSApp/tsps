---
quest: The Great Brain Robbery
key: great_brain_robbery
status: in-progress
tested:
tester: agent
model: claude-opus-5-6
commit:
cache: osrs-243_2026-12-09
start: fresh
travel: travel_to
---

# The Great Brain Robbery

The whole quest (varp 980 from 0 to 130) follows a complete live playthrough recorded with RSProx. What the recording leaves open is under
"Open". It has not been played in a client since this change.

## Sources

- **Recording:** RSProx local capture `20261225T122747-4522a0d`, revision 243, a normal members' world, 2026-12-25. "t1158" below is its tick. One
  run: what it shows once is not a rule, and what we made of it is marked "Ours".
- **Recordings of finished accounts:** [rsprox.net](https://rsprox.net/database) 3030, 3032 and 3311 (revision 231) and 960001 (revision 243).
- **Wiki:** [The Great Brain Robbery](https://oldschool.runescape.wiki/w/The_Great_Brain_Robbery), its transcript, and
  [Barrelchest](https://oldschool.runescape.wiki/w/Barrelchest). Where the recording and the Wiki differ, the recording wins.

## Stages (varp 980, `brain_quest_var`)

| Sent | Our stage | When | Recorded |
| --- | --- | --- | --- |
| 10 | 1 | the player agrees to help, on Harmony | t1158 |
| 20 | 2 | the player has watched Mi-Gor through the peephole | t1303 |
| 30 | 3, 4 | back at Mos Le'Harmless for the book; finding it changes nothing | t1380 |
| 40 | 5 | back on Harmony with the book, into the gas | t1606 |
| 50 | 6 | the prayer is recited in the granary, symbol worn | t1627 |
| 60 | 7-13 | he offers the trip to fetch the doctor; nothing more until the crate has gone | t1656 |
| 70 | 14, 15 | the crate with the doctor is shipped | t2691 |
| 80 | 15, 16 | the doctor has given his list on Harmony; the blown door changes nothing | t2976 |
| 90 | 16 | he has everything on it | t3393 |
| 100 | 17 | the operation is done | t3403 |
| 110 | 18 | the monk offers the trip back to fight Mi-Gor | t3431 |
| 120 | 19 | the Barrelchest is dead | t3619 |
| 130 | 20 | the reward | t3670 |

Saves keep our own stages, and none is migrated.

## The quest as recorded (2026-12-26)

- **The first talks** (t1059-1159). His story starts at port and goes on on Harmony, and the quest starts there. Somebody who walks off from it is sent
  back to port with "It seems that Brother Tranquility wants you to hear the full story before you move around the island." (t1107).
- **The statue** (t1185-1203) takes eight ticks and is half-way (22352) from the fourth. The ladder from the tunnel to the peephole's room and back is as
  the map suggested (t1272, t1306-1308).
- **Building** (`Building.GreatBrainRobbery.js`): the stairs, the crate and its false bottom take a nail a tick, after a first swing without one.
- **The gas** (`Gas.GreatBrainRobbery.js`): from the trip into it to the end of the quest its overlay is up everywhere on the island but in the granary
  and underground. Without the diving gear or the Medallion of the Deep (Wiki) the player falls and
  wakes in the granary (t2995-3006).
- **The cats and Rufus** (`Scenes.GreatBrainRobbery.js`): the idea outside Rufus' shop (t2006-2058) and his inspection in the tower (t2608-2667) are
  played as cutscenes, in copies of the map.
- **Dr Fenkenstrain leaves his castle** once the shipping order is in the player's hands: varp 399 goes from 8 to 9 and varbit 13715 from 9 to 10 (t2667).
- **The blast** (`Door.GreatBrainRobbery.js`): keg, fuse, light and explosion with their own times and sounds (t3111-3138).
- **The operation** (t3383-3403): the doctor takes the implements one by one and operates behind a curtain with "...".
- **Mi-Gor's bodyguard** (`MiGor.GreatBrainRobbery.js`) breaks through the monastery's east wall and walks out of it (t3512-3522). A player who walks away
  from the talk gets the fight all the same.
- **The fight** (`Barrelchest.GreatBrainRobbery.js`): every fourth attack is the slam, next to the player as well. A swing drains 5 prayer and 0 or 1
  Defence and turns the prayers off with "The Barrelchest strikes you with such force that you cannot keep praying."; a slam drains 10 and 1 or 2 and leaves them on.
- **The end** (t3648-3670): the locusts, the lamp and the scroll. A player who lost the lamp unused gets another; with no room he keeps it for the next talk.
- **His Transport option** works from the doctor's arrival on Harmony (t3450).

## Open

- **Bending nails.** The Wiki says nails may bend. None of the recording's 38 did and the Wiki gives no odds, so none do here.
- **The slam next to the player.** The Wiki has it only for a player out of reach. The recording has it every fourth attack within reach, in the one fight of nine attacks it has.
  Out of reach it follows the Wiki, with our own delay before it.
- **The slam's damage and drains.** Ours: each recorded amount of Defence is as likely as the other.
- **When the gas ends.** The Wiki has it "during part of" the quest. Ours: it stays until the quest is complete.
- **The Sorebones' drops.** Ours: each kill drops the next thing the doctor still misses. The Wiki's chances are not known.
- **The kitten in the operation.** The recording shows its box without its text, so the text is the Wiki's.
- **The monks' blessing before the fight.** The recorded player did not ask for it, so it has the Wiki's words and prayer points, and nothing is seen of it.
- **Interruptions.** Ours, all of them: a logout, a death or a teleport in a cutscene, the gas or the building work leaves the player free at once, with what
  the scene had already promised. Its fade goes and no later line follows them (`Hold.GreatBrainRobbery.js`).

## Findings

- **Brother Tranquility after the quest** (fixed 2026-12-16). His Transport option did nothing, and his talk at Mos Le'Harmless offered a trip to Mos Le'Harmless. Now both carry the player to the other island:
  - Transport at Mos Le'Harmless: no talk, the cast the tick after the player arrives (rsprox 3032 ticks 91-97, revision 231).
  - Talk-to: the same lines at both places, then "Would you like me to take you to Harmony?" (rsprox 3030 ticks 5055-5144, revision 231) or "Do you want me to take you back to Mos Le'Harmless?" (ticks 5199-5297).
  - The cast: animation 714 with delay 10, spotanim 111 and area sound 200. Five ticks later the player lands on 3785,2826 (every recorded trip out) or 3678,2963 (every recorded trip back but the one at t1107, 3679,2961).
  - Ours: Transport on Harmony skips the talk too. Before the doctor is on Harmony, Transport is Talk-to.
- **Brother Tranquility's trips during the quest** (fixed 2026-12-16). From stage 7 to 18, except at 14, his talks end in the trip of stage 6, which set stage 7 again each time: a player who left Harmony for items lost the progress, and the surgical equipment with it once it was handed in. His trips now only move the quest on. From stage 15 he also takes a player at Mos Le'Harmless to Harmony, where he had offered Mos Le'Harmless: at 15 and 16 with the Wiki's talk for him there ("Would you like me to take you to Harmony?"), at 17 and 18 with the question that ends his Harmony talk ("...take you back to the island?"). At stage 5 a player who had left Harmony before reciting the prayer only heard that the gas was out. At Mos Le'Harmless he now has his talk of stage 3 and 4 there ("Do you have the book?"), which ends on Harmony. Ours: no source shows him there at stage 5, and the prayer belongs in the granary.
- **His brainless body in the mill basement** (fixed 2026-12-16). The world NPC 1964 shows his body (552) until the operation. Talk-to on it played his quest talks and moved the quest on. It now has the Wiki's babble for the monks below the mill (Transcript:The Great Brain Robbery, 15383317) at every stage. Ours: with his own name and head, where the transcript calls the speaker "Monk". No quest step needs the body: 1953 and 1954 have every talk.
- **One Brother Tranquility at each place** (fixed 2026-12-16). The world NPCs 1953 (Mos Le'Harmless) and 1954 (Harmony) show him at every value of varp 980: the zombie (550) to 90 and the human (551) from 100. The player's own 550 stood beside both all the time, and beside 1964 in the mill basement until `brain_multi_monk` (varbit 3407) hides that one at the operation. All three copies are gone. From the operation on nobody stands for him in the basement: he is upstairs, where the Wiki's doctor sends the player ("why not follow them upstairs").
- **One Dr Fenkenstrain on Harmony** (fixed 2026-12-16). The world NPC 1955 in the mill basement shows him (1269) from varp 980 = 70 (stage 14) to the end, so the player's own 1269 beside it from stage 15 on was always a second one. It is gone; his talks there start from the world NPC.
- **The keg of gunpowder** (fixed 2026-12-23). The ship's decks show keg 10885 (`brain_deck_gun_powder_barrel`, "Take", 1 g; rsprox 3032, revision 231, shows it on all five tiles), and taking it gives keg 10898 (`brain_inv_gun_powder_barrel`, 12 kg; the Wiki's Keg (The Great Brain Robbery) and Keg (dummy item)). The quest gave 10885 itself. It now gives 10898, and either keg takes the fuse, so a player who already carries 10885 can finish. Not done: outside this step the Wiki has two Takes on the deck's keg, the first refused with "You do not need one of those at the moment." and the second giving the deck keg itself; the client does not say which Take was clicked, so both give it.
- **Blowing the door open** (fixed 2026-12-23). The fuse on the keg in the pack blew the door open at once. Now the keg goes on the door, the fuse on the keg there, and a tinderbox on the fuse, as Quest Helper has the steps; the map's own door (22119, varbit 3393) and fuses (22491 and 22492, varbits 3394 and 3395) show each one. The fuse without a keg at the door, or on a keg in the pack, gets the Wiki's "I should put the keg where I want to detonate it before I attach the fuse." The door stays as the player left it. Its times and sounds are the recording's since 2026-12-26.
- **Leaving the island with the keg or the fuse** (fixed 2026-12-23). A teleport off Harmony leaves both behind with the Wiki's line for it (Transcript:The Great Brain Robbery, "Teleporting away"), and the Barrelchest fight takes both (Wiki, Keg (The Great Brain Robbery)). The ship gives new ones. Ours: a death on the island takes both too, without the line; Brother Tranquility's trips count as a teleport, and a deck keg 10885 in the pack is left alone, as a recorded bank holds one (rsprox 243/960001).
- **The flooded tunnel** (fixed 2026-12-24, `areas/HarmonyTunnel.plugin.js`). Going down looked like walking into another dry room, after a fade live doesn't have, and the diving gear came off under water. As in rsprox 3032 (revision 231, normal world 367), the only recording of it:
  - `brain_water_overlay` (448) opens as the player lands (ticks 6553 and 7254) and closes as they leave by the stairs (7152 and 7258) or a teleport (9470). Run goes off on the way in and can go on again. No fade.
  - "You cannot wear that without drowning." for another helmet or cape (6873, 7113), "You can't remove that without drowning." for taking one off (7028, 7114).
  - On the dry side past the water the gear stays on too, until the player is up the ladder to the library: "If you remove that, how will you get back to the other side of the flooded tunnel?" (Transcript:The Great Brain Robbery, 15383317).
  - No pet goes down, following or in the pack: "You cannot go diving with that follower." and "You cannot go diving with that follower in your bag." (Wiki, Pet, 15436726).
  - The water is a zone and not an area, so a PvP world's rules go on in it.
  - Ours: the Medallion of the Deep stays on in the same way when it is what the player breathes with. A login under water opens the overlay again without touching run. The east stairs refuse what the west ones do, the gear first, then a pet that follows, then one in the pack. The far side's line also answers a swap.
- **The statue's hole** (fixed 2026-12-25). It did nothing for a player without the diving gear, or after the quest. Now everybody who has started the quest climbs down as in rsprox 3032 (a finished account without the gear): beside the statue (tick 6423), round it to the hole (6425-6427), then on 3785,9254 with "You climb down into a dank, cramped cavern." (6430). With the gear on, the transcript's box comes up there as well: "It seems this area is flooded. Good job you have your diving equipment!"
- **On Harmony without having started the quest** (fixed 2026-12-25). The statue and the windmill's doors now send the player to Mos Le'Harmless: "You are suddenly, mysteriously and instantly teleported away from Harmony." (Wiki, Harmony Island, 15360411). The line and the landing, 3678,2963, are recorded at the windmill (rsprox 234/808 ticks 3866-3876 and 234/3279 ticks 18933-18945, Grid Master worlds). Since 2026-12-28 each windmill door lets only its opener through and shuts two ticks later, as recorded (rsprox 231/3032 ticks 1029-1033 and 4318-4324), so they can't walk in through one that somebody else opened.
- **The story's varbits and what the Quest Helper guide waits for** (2026-12-23, `StoryVarbits.GreatBrainRobbery.js`). Beside the door's own only 3385, 3401 and 3407 were ever sent, so the guide stayed at "Read the prayer book". Now 15 side varbits are worked out from the saved quest and sent when it changes and at login. Finished accounts get the values 4,140 recorded logins have (rsprox 3311, 3032, 960001). Since 2026-12-26 the values on the way are the recording's, all of them. Also changed, as the guide needs them:
  - The crate in the castle's tower is the map's own (22489, varbit 3390), and one use of a cat, or Fill, puts in all that are held, up to ten.
  - The ship's own tinderbox (7156) lights the fuse too. It lies on the deck at 3806,2873,1 (rsprox 3032); its respawn time is ours.
  - Dr Fenkenstrain takes the implements as they come, with the transcript's line for each but the tongs, whose line is the recording's (t3387).
  - Mi-Gor and the Barrelchest are in the player's own copy of the monastery (Wiki: an instance). The west door and the ladder from the tunnel both lead to it. The fight waits for a player who steps out, until they log out. Ours: the copy's size, and a grave before the door.

## Runs

No run yet. Tracked in issue [#728](https://github.com/RSPSApp/tsps/issues/728) active (q052); PRs: [#1127](https://github.com/RSPSApp/tsps/pull/1127).
