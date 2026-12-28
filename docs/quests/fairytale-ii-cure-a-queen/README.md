---
quest: Fairytale II - Cure a Queen
key: fairytale_ii_cure_a_queen
status: passed-with-issues
tested: 2026-11-16
tester: agent
model: claude-opus-5-5
commit:
cache: osrs-242_2026-11-03
start: checkpoint
travel: manual
---

# Fairytale II - Cure a Queen

Aligned with public recordings, listed next, and before them with the user's whole-quest rsprox capture `FairyTale2` (revision 242.1, one account, from
Martin's ready offer to the reward, SHA-256
`bae003a3b96bad06b9ef93410871387ff9b16619a21ab7772ed7d6ab547c5d13`). Ticks are FairyTale2's. The
plugin is `server/plugins/quests/quests/FairytaleIICureAQueen.Quest.js` with its journal and scenes
in `server/plugins/quests/fairytaleii/`; the words come from the Wiki transcript as
`osrsreboxed-db`'s capture sources correct it (entry "Fairytale II - Cure a Queen"). The capture
starts at stage 10 (Martin's wait already over), while 31ae t8787-9333 shows the first talk and wait.

## The public recordings

All on rsprox.com and on normal worlds. They agree with each other wherever two show the same scene, but for the first star
flower. Called by their first four letters below; ticks without one are FairyTale2's.

| | Recording | Revision, world, date | What it shows |
| --- | --- | --- | --- |
| 31ae | [31ae2e183e8f41c5b7bbb6367b949c67](https://rsprox.com/recordings/31ae2e183e8f41c5b7bbb6367b949c67/?from=8780&to=10282) | 243, 465, 2026-12-12 | the start to the rings' leave, t8780-10282 |
| e409 | [e4097f31bef3486c90fefed1b76982c8](https://rsprox.com/recordings/e4097f31bef3486c90fefed1b76982c8/?from=4035&to=5790) | 243, 371, 2026-12-16 | the co-ordinator to the Gorak, t4035-5790 |
| bd5a | [bd5a527fbe1c408c8bb1e6e1f34b54b9](https://rsprox.com/recordings/bd5a527fbe1c408c8bb1e6e1f34b54b9/?from=8427&to=9203) | 243, 309, 2026-11-26 | the hand-over to the end, t8427-9203 |
| babf | [babfd30feea449b28afc486f74586d88](https://rsprox.com/recordings/babfd30feea449b28afc486f74586d88/?from=28016&to=28225) | 243, 371, 2026-12-16 | the brewing to the end, t28016-28225 |
| d53c | [d53c688b24434f6e8f477502f0e8de91](https://rsprox.com/recordings/d53c688b24434f6e8f477502f0e8de91/?from=3363&to=3369) | 242, 547, 2026-11-05 | the pocket picked, t3363-3369 |
| 4db2 | [4db25cfc13354f28a25100ce7d2b694d](https://rsprox.com/recordings/4db25cfc13354f28a25100ce7d2b694d/?from=13299&to=13425) | 243, 478, 2026-12-12 | the co-ordinator and Fairy Fixit, t13299-13425 |
| df2b | [df2bbb33c8a84c9b9981b3d8de62df5d](https://rsprox.com/recordings/df2bbb33c8a84c9b9981b3d8de62df5d/?from=1269&to=1289) | 243, 332, 2026-12-17 | the first ring trip after the quest, t1269-1289 |

What they changed here:

- **Martin** (31ae t8787-9543): the first talk sets 2333 and then 5 as its last line is continued, not as he is asked. 510 ticks
  later the quest goes to 10 by itself. The Wiki counts the time logged in (about five and a half minutes). The start sends 1807,
  2332, 20 and then 2327.
- **The way into the grotto** (31ae t9714-9750): from 2391,4465 the player is walked in, a tile a tick, to 2388,4469 and run to
  2387,4471; the camera moves four ticks after that. `busy` (varbit 12393) is on from the next tick until the player's line closes.
- **The Fairy chef** (31ae t9800) sets 2337 to 2 as her answer shows.
- **"Yes, okay."** (31ae t10092-10095): 2328, 2329 and 40 as the Godfather's answer shows.
- **The co-ordinator** (31ae, e409, 4db2) says nothing about a ring's protection any more, and her speech breaks elsewhere.
- **Fairy Very Wise** (e409 t4406-4414) comes in with the chat closed: her news is eight ticks after "You see a fairy approaching ...".
- **A failed pickpocket** (e409 t4680-4699, t4839-4858): "You fail to pick the Fairy Godfather's pocket." on the attempt's tick, both
  times. Fat Rocco walks over from the tick after the shout; the blow comes seven ticks after the attempt, the move seven after the
  blow and the wake-up box two after the move. `busy` is on from the next tick until the box closes.
- **Fairy Nuff's spell** (e409 t5367-5373, bd5a t8485-8491): six ticks with the chat closed before "Oh no! It didn't work!".
- **Star flowers** (e409 t5477-5665, bd5a t8597-8742): the first 46 ticks after landing in bd5a, as in FairyTale2, and 80 in e409. Each
  is in bloom 58 ticks later. They come up on the same beds in the middle and the south of the plane, 16 in 105 and 16 in 93 ticks.
- **The Goraks**: the ring sets 2331 as the trip starts, four ticks before it lands (e409 t5661-5665, bd5a t8738-8742). A Gorak's attack
  sounds 2867 (38 of 38). The claws lie for their killer alone for 200 ticks and never turn public (e409 t5746, bd5a t8831).
- **Brewing** (babf t28054-28072, bd5a t9034-9054): the two mixes come out a tick after the animation; the claws grind at once.
- **The pour** (bd5a t9070-9076): `busy` from the next tick to the sixth.
- **The end** (babf t28212-28215, bd5a t9180-9183): 90, then 2335; jingle 154; the potion at zoom 400, 78,128.
- **After the quest**: 2332 stays 1. The first ring trip takes 2326 to 100 (df2b t1283, four ticks before landing).
- **The heads** of 104 lines.

## Stages (varbit 2326, varp 810)

| Stage | When (tick) |
| --- | --- |
| 5 | Martin's first talk is over (31ae t8823) |
| 10 | 510 ticks logged in later, by itself (31ae t9333) |
| 20 | the start menu's Yes, with 1807 → 2, 2332 → 1, 2327 → 1 and "You've started a new quest" (77) |
| 30 | the grotto's camera sweep ends, with 2339 → 1 (306) |
| 40 | as the Godfather's "Eet does? Oh, sorry, must-a geeven yous da wrong-a scroll." shows, with 2328 → 1 and 2329 → 2 (511) |
| 45 | "You see a fairy approaching ..." in Fairy Nuff's welcome: the 2970 multinpc shows Fairy Very Wise (976) |
| 50 | as the player's "That's easy I'll just pickpocket them off of him" shows, with 1808 → 2 (1002) |
| 60 | the successful pickpocket (1603) |
| 65 | the secateurs box closes; 1808 → 1 (1882) |
| 70 | the player continues past Nuff's recipe's last line (1915) |
| 72 | the star flower into the vial of water (2391) |
| 73 | the gorak claw powder into it (2398) |
| 75 | a dose poured on the sleeping Queen (2415) |
| 80 | four ticks later: the 2971 multinpc stands her up at 2354,4455 (2419) |
| 90 | the Queen's lamp box, then 2335 → 1 (2532) |
| 100 | the first fairy ring trip after the quest (df2b t1283) |

Other varbits: 2336 on Study (365), 2338 = 4 with the sign read, 2329 = 1 with "No, I'll rescue her
myself." (473), 2331 as the ring trip to the Gorak plane starts, 2382 on a Gorak kill (2206). 2330 (the
cosmic plane) did not change on arriving there (1962) or on picking a star flower (2076).

## What the capture shows

- **Martin** (30-89): the refusal ("I've done enough for you, sort it out yourself!") keeps 10 and
  the offer comes back; the prompt is "Start the Fairytale II - Cure a Queen quest?".
- **The grotto** (283-313): the player steps in at 2387,4471 and is held (a click at 288 does not
  move them). Four ticks later the camera moves to 2386,4471 at height 300 (rates 4/10), then looks
  at 2387,4474 (25), 2384,4474 (75), 2384,4472 (150), 2384,4471 (200), 2384,4470 (200), 2385,4470
  (200), 2388,4470 (200) and 2389,4471 (75), every two ticks from 289 to 303. At 306 it resets, 2339
  and stage 30 are set, and the player says "Wow! Somebody has trashed this cave! And what's
  happened to Fairy Nuff and the Fairy Queen?" (chatscared2, 597).
- **The certificate** (317-346): Take on the broken frame (loc 16315) gives it with the box "You pick
  up Fairy Nuff's certificate, being careful not to cut yourself on its broken frame." (its picture
  the certificate); every shelf and both fairy workbenches (locs 16212 and 16214) searched then show
  "You don't find anything useful, just some glass from a broken vial." with broken glass (1469; the
  workbenches at 330 and 333, and rsprox 424 ticks 16813 and 16817). Read opens 423, Study opens 424 with "You turn the
  certificate over and look at the back...", the sign opens 425 (script 2524 first, as rsprox 424).
- **The Godfather** (420-524): his menu is "Where is the Fairy Queen?|Where have all the fairies
  gone?|Show the Godfather the Certificate!"; the third shows the certificate box and his "learning
  to draw" answer. After "That's not very helpful." the other question plays without the menu
  (455-457). After a refusal, "Oh, okay then." leads to the contract scroll (427, script 2524 [-1,
  -1]) a tick after his line (494); the talk waits until the player closes it (506), then the
  player's "I'm not signing this!" (507) and permission with his reply (511).
- **The co-ordinator** (619-639): "What do you want to ask about?" with "Fairy Nuff's certificate."
  (the box "You show the certificate to the co-ordinator.", then "maybe somebody else") and "The
  fairy rings.".
- **The ring sequence** (778-849): AIR, DLR, DJQ (no trip; "Wow, fairy magic sure is useful, I
  hardly moved at all!") and AJS to the hideout ring at 2328,4426, still at stage 40.
- **The hideout fairies**: at 40 they say one of "How could everything have gone so wrong, so
  quickly?", "What is that evil fairy doing to our beautiful kingdom?", "The Queen is the true ruler
  of Zanaris, not that wicked Godfather!", "I hope that the Queen wakes up soon, I want to go back
  home." and "The Godfather's henchmen tried to pull off my wings!" (877-941); at 50 the Wiki's lines
  (1016, 1020).
- **The pickpocket**: each attempt says "You attempt to pickpocket the Fairy Godfather." with the
  pickpocket animation (881) and synth 2581. A failure: "Rocco, teach-a thees thief a lesson!" over
  the Godfather three ticks on, Fat Rocco steps over, "You're beaten unconscious." with the player's
  own block animation, synth 1842 and a fade out (overlay 174, script 948 [0, 255, 0, 0, 50]) at
  +5, a move outside Zanaris at +11 and "You slowly wake up in an unknown place." with the fade back
  ([0, 0, 0, 255, 50]) at +16 (1216-1234; the other two, 1363-1384 and 1486-1504, took longer). Success: 60, the secateurs, the
  box "You pick-pocket the Fairy Godfather and get the Queen's enchanted secateurs!", 47 Thieving
  XP and the "pickpocket fairy godfather" jingle (204), all on one tick (1603).
- **Fairy Nuff with the secateurs** (1875-1915): the box "You hand fairy Nuff the Queen's enchanted
  secateurs." (their picture); as it closes she casts (seq 4328, spotanim 568 at height 40, synth
  1097) and takes them, and the recipe follows.
- **Nuff at 70** (2364-2370): the recipe again, then "Thanks for the lecture, I've seen a Gorak, but
  where do I get one of these Star Flowers from?" and the short star flower answer, with the Gorak
  plane visited and not the cosmic one. Items used on her: "Nothing interesting happens." (2381).
- **The star flowers** (1966-2098): the first shoot (NPC 1856, seq 4312, area synth 2874 delay 255)
  sprouts 46 ticks after arriving and blooms into 1857 58 ticks later; more sprout every few ticks.
  Pick plays the pick-up animation (832) and synth 2581, the bloom withers (seq 4313, area synth
  2873) and goes six ticks later; no message.
- **The Goraks** (2125-2222): a kill drops the claws for the killer only ("Untradeable drop: Gorak
  claws") with big bones and coins, and sets 2382.
- **Brewing** (2390-2398): "You put the star flower into the vial of water.", "You grind the Gorak's
  claw into dust." and "You mix the gorak claws into your potion." (spam messages; animations 363,
  364, 363, each with synth 2608); Magic essence(3) and 130 Herblore XP.
- **The Queen** (2415-2539): the dose on loc 16316 plays the player's kneel-and-pour (4316), the
  loc's waking (4317) and the "fairyqueen awakens" jingle (205); 80 follows four ticks later. Fairy
  Very Wise then thanks the player (2426); Nuff's Talk-to plays the awakening, the Queen speaking
  first, with the Queen's (1161), Nuff's (1841) and Very Wise's (1847) heads. The lamp box "The Fairy
  Queen gives you an XP lamp." (6543) comes with 90, 2335 and the XP (2532); as it closes, the quest
  complete message, jingle and the scroll (2535), whose model is a four-dose magic essence (9021) and
  whose lines are "2 Quest Points", "3,500 Herblore XP", "2,500 Thieving XP", "Fairy Ring Access" and
  "An Antique Lamp".
- **The journal**: as captured at 215, 313, 531, 1236, 1654, 1921, 2105 and 2374; an ingredient is
  struck through once held.

## Recorded differences and Ours

- We infer that the blow waits for Fat Rocco. In e409 he arrived at +5 and +6, yet both blows came at +7.
  Checking every other tick from +5 through +15 is our interpretation. FairyTale2's first blow came at +5.
  The move and wake followed that blow by +6 and +11 ticks, against +7 and +9 in e409. Using e409's spacing
  after a +5 blow gives a +14 wake, while both examples woke at +16. We always send the failure message,
  which appeared on 1/3 attempts in FairyTale2 and 2/2 in e409.
- The wake-up tile is one of the three recorded ones at random (3186,3211; 3139,3260; 3139,3228); the
  Wiki only says outside Zanaris.
- The first star flower comes up 46 ticks after landing, as in two of the three recordings. Ours: after that one comes up on any tick, one
  time in six, at most sixteen at once, and a bloom nobody picks withers 100 ticks after blooming (e409's stood for fifty).
- The post-quest Godfather said "I have-a my eye on-a yous, [name]. I donn-a know what-a yous is up
  to, but if-a I find-a out that yous is causing trouble, yous hadda just better watch-a your back!"
  both times (2623, 2632); the Wiki's "After Fairytale II" is kept.
- Ours: the star flowers grow only while Nuff's certificate is held (as on main; neither the Wiki
  nor the capture, which had it, says).
- Ours: a pour cut short (logout, death) still wakes the Queen, and a saved 75 logs in at 80 (the
  dose is spent and 75 lasts four ticks live; a teleport or a move ends it the same way); a saved 80 without the pour's mark is an older save's
  completion and logs in at 90. Walking off while the contract scroll is open ends the talk (live
  only closes it in place, 506-507).
- Ours: a player taken out of a talk (moved, teleporting, in a forced move, dead, logged out) gets nothing from continuing it, and
  another feature's box or window in its place or over it ends it and is left as it is. A scene that holds the player lets go of one who
  is taken out of it, with the camera, the fade and `busy` put right. No public recording has either.
- Ours: a lost certificate's copy is on the right shelf only when the player has it nowhere (pack, bank, ground, grave, Death's Office).
  The Godfather's secateurs are kept back while a pair is in the pack or the bank, as the Wiki says; a dropped pair does not count.
- Ours: what sets 2330; the plugin sets it on the Cosmic Being's star flower answer. None of the 276 public recordings whose login
  shows this quest at 40 or later has 2330 or 2334 set, 201 of them with a Gorak killed. Nuff's recap
  with neither plane visited (the full "where can I find a Gorak?" answer) and with only the cosmic
  one (the same).
- Ours: the pickpocket chance, the Thieving/Herblore/Farming level messages, the full-bag
  certificate message and the early-brew refusal.

## Verification

`server/tests/fairytale-ii-capture.test.cjs` plays FairyTale2's steps with a real Player, the real plugins, cache and map, and
`server/tests/qh728-q037.test.cjs` the Quest Helper route from 0 to the end. The public recordings' scenes, and every way out of
them, are in `fairytale-ii-martin`, `-talks`, `-progress`, `-fairy-nuff`, `-grotto`, `-pocket`, `-pour`, `-brewing`, `-star-flowers`,
`-scroll`, `-chat-heads` and `-gorak.test.cjs`.

## Earlier notes

RSProx recording [424](https://rsprox.net/download/424), revision 232, records certificate Read
opening native group 423 (tick 16448), Study opening 424 (16453), and the Rune temple sign opening
425 (18355). Script 2524 precedes each mount: Read/sign use `[-1, -1]`; Study uses `[4269835, 100]`.
NPCs cannot attack a player standing on a fairy ring destination tile, as the Wiki describes.
