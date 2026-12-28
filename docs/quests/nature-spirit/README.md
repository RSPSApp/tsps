---
quest: Nature Spirit
key: nature_spirit
status: untested
tested:
tester:
model:
commit:
cache:
start:
travel:
---

# Nature Spirit

Aligned with the user's whole-quest rsprox capture `NatureSpirit` (revision 242.1, one account,
start to finish, SHA-256 `4af3abdc91ff8cd2d63ad9de20f875455a9260c08f4b8ffb77a16db1b259eb33`).
Ticks below are that capture's. The plugin is `server/plugins/quests/quests/NatureSpirit.Quest.js`;
the words come from the Wiki transcript as `osrsreboxed-db`'s capture sources correct it
(RSPSApp/osrsreboxed-db, `data/dialogues/capture-sources.json`, entry "Nature Spirit").

Ticks after an eight-character id are those of a public rsprox.com recording that plays the quest on a normal world
(`https://rsprox.com/recordings/<id>`):

| Recording | Date | Revision |
| --- | --- | --- |
| b63de824bdba4e69aa92d65753388aa8 | 2026-10-16 | 241 |
| d30354628ae147f1862ab1a8685d2e2a (from the ghasts on) | 2026-11-07 | 242 |
| 872da6770b9641a98281604eaccb5339 (to the sickle) | 2026-11-07 | 242 |
| e4757109cfba4f7b90d7db9c82e2833d | 2026-11-14 | 242 |
| 7be30aa0934f4aec9d0b9a04a7b9769f | 2026-12-04 | 243 |
| 246a75687d774303bc4aab9b9ebc6378 | 2026-12-07 | 243 |
| bf485a952c0e4e8f80e94685235f2e6e | 2026-12-12 | 243 |
| 59a6ff70e49b49f29d121f34b536292e | 2026-12-13 | 243 |
| f2d78b6760e1404bb83717557c94b738 | 2026-12-17 | 243 |

rsprox.net [1635](https://rsprox.net/download/1635) and [1638](https://rsprox.net/download/1638) (revision 226) stand and walk in the
swamp on a normal world.

## Stages (varp 307)

Live's own values, each moved where live moves it:

| Stage | When (tick) |
| --- | --- |
| 5 | Drezel's "Now, please be aware of the ghasts..." continued (75), with the food box |
| 10 | "Enter" on the swamp gate's warning screen (223; b63de824 3035, bf485a95 1491) |
| 20 | Filliman's "Don't be silly now! That in no way reflects the truth!" continued (381) |
| 25 | "It must be a sign..." continued (514) |
| 30 | "It's all coming back to me now..." continued, the journal goes (549; b63de824 3212, bf485a95 1752) |
| 35 | the papyrus box continued, the spell given (584) |
| 40 | three ticks into Drezel's blessing (750) |
| 45 | the Bloom spell's effect, two ticks after the cast (868) |
| 50 | the first fungus picked (873) |
| 55 | "Wonderful, the mushroom represents..." continued (939) |
| 60 | four ticks after the ritual try is continued (1042) |
| 65 | entering the grotto (1057) |
| 70 | three ticks after "I must complete the transformation now..." (1075) |
| 75 | three ticks after the sickle line is continued (1117) |
| 80 | a tick after the first sickle Bloom (1235) |
| 85 | the first produce picked after it (1238) |
| 90 | the first pouch filling (1248) |
| 95/100/105 | each revealed ghast's death (1288, 1341, 1384) |
| 110 | nine ticks after "Many thanks my friend..." (1474) |

15 (talking without the amulet) is the Wiki's; the capture always wore it.

## Filliman

- He is owner-only and comes on demand: the grotto entrance (3516) before the ritual brings him
  to 3440,3336 with sound 432 (364, 473, 607, 933); Searching the grotto water (3520) brings him
  to a tile of the floor, another each time: 3443,9738 (1069) and 3441,9736 (1460) here, 3441,9736 and 3439,9736 in b63de824,
  3439,9736 and 3442,9736 in bf485a95 (2091, 2451), 3441,9734 in d3035462, 3441,9738 in 59a6ff70 (2023), 3440,9735 and
  3441,9736 in 7be30aa0 (8011, 8459), 3440,9739 and 3441,9738 in e4757109 (1535, 2068), 3437,9736 in f2d78b67 (11681),
  3440,9741 and 3446,9736 in 246a7568 (4653, 4968). The grotto's 64 free tiles are 3437-3446, 9734-9743, so here he comes to
  any of them but the player's (the even choice is an inference). While he is up a search leaves him where he is
  (b63de824 3569-3575). There is sound 1490 once
  the ghasts are dead (1460).
- He stays 100 ticks after he appears or transforms (364-464, 473-573, 933-1033, 1075-1175), and
  goes when his owner crosses back off the island (607-639). Ours: the island's bounds.
- The first entrance, at stage 10, sends "You prepare to enter the Druid's grotto.", the
  statement box "A shifting apparition appears in front of you." and his first talk. Later
  entrances send the prepare line and his Talk-to conversation; from 60 on the player goes down
  with "You see a beautifully tended small grotto area." and lands on 3442,9734 (plane 1 after
  the quest, 1614).

## Scenes

All the chat closes for the scene, then the next line shows on the given tick.

A star lands ten client cycles later for each tile it flies: 76 plus ten a tile at the spirit, 110 plus ten a tile at the player for
the sickle, whose 264 is delayed 70 plus ten for each tile of the furthest star (b63de824 3578, 3591, 3844, d3035462 493). The
altar's middle star is always 106.

- **Drezel's blessing** (746-750): on the continue the player kneels (645), Drezel casts (811)
  and chants "Ashustru, blessidium, adverturasi, fidum!" overhead; a tick later a star (268)
  from Drezel to the player and sound 2674; a tick later spotanim 259 on the player; a tick
  later 40 and "There you go my friend...".
- **The ritual** (958-962, 1037-1042): on the continue of "Oh really.. lets try! ~ The druid
  attempts to cast a spell. ~" the spell fails (Filliman casts, sound 1495, "Hmm, something still
  doesn't seem right..." two ticks later) or, with both offerings placed, works (he casts then and again a tick later, b63de824 3526-3527; sound 1495; two
  ticks later stars from 3440,3334, 3442,3336 and 3438,3336 to him; two ticks later 60, three
  spotanim 266 bursts, sound 1492 and "Aha, everything seems to be in place!...").
- **The transformation** (1072-1075): a tick after the line Filliman casts (811, delay 5) and
  seven stars fly at him with sound 1490; a tick later three 266 bursts; a tick later 70, 266 on
  him and he changes to the Nature Spirit (944) in place, which speaks next.
- **The sickle** (1113-1120): a tick after the continue, stars from the grotto water at the
  player, 264 on the player, the spirit casts, sound 2674; a tick later the player's 1100; a tick
  later 75 and the blessed sickle; the box six ticks after the continue. The pouch box hands over the empty pouch; the
  stage stays 75.
- **The altar** (1464-1482): the spirit casts as his line closes; two ticks later three stars and
  sound 1495; a tick later three 266 bursts, 1492 and two 2340; he casts again on the sixth tick;
  on the ninth 110, "You see a beautifully tended small grotto area.", the quest scroll and the
  move to plane 1. "Welcome to my Altar to Nature!..." comes a tick after the scroll is closed, by
  a newly placed spirit, and the level-ups once it is continued (b63de824 3851-3861).
  The scroll lists the points and the three experience lines only, with the blessed sickle at zoom 400 and position 78,128 and
  jingle 154 (b63de824 3851, d3035462 500).

- **The fungus** (933-939): with it in the pack the player shows it, in its box; with it already on its stone they say "I picked a
  fungus that grew when I cast the bloom spell." instead (b63de824 3506-3509, bf485a95 2043-2051).

- **Chat heads**: each line the public recordings show has its recorded head (`server/plugins/quests/data/nature-spirit-chatheads.json`,
  for Drezel's talks and Filliman's apart; `server/tests/nature-spirit-chat-heads.test.cjs` lists every line with its ticks). The
  recordings agree on every line. A line none of them shows keeps the default head.

## Items and places

- **Swamp gate**: every way in shows the Mort Myre warning first (interface 580, varbit 3870 counting the showings). On "Enter" the
  player steps over to 3444,3458 if they aren't there; from it the gate opens with "You walk into the gloomy atmosphere of Mort
  Myre." (b63de824 3034-3036, 3363-3366, bf485a95 1489-1491, 1920-1923). Leaving, Ulizius cries "Oh my! You're still alive!"
  (rsprox.net 1638 1005, 59a6ff70 1194, 7be30aa0 7613, e4757109 1160, f2d78b67 10743; also the Wiki).
- **Washing bowl** (462-466): taking it sends "You find a small mirror under the washing bowl."
  and leaves the mirror on the bench for its finder (200 ticks), to pick up.
- **Grotto tree** (3517): Look-at "It looks like a tree on a large rock with roots trailing down
  to the ground."; Search at 25 gives the journal in its box (527), else "You find nothing
  interesting." (602).
- **Bloom spell** (643, 866-868, 985-987): unblessed "You need to be blessed before you can cast
  this spell."; blessed, "You cast the spell in the swamp." at once and two ticks later the cast
  (811), the bloom around the player (263, delay 30, height 46), sound 1493, and the rotting logs
  beside the player turn to fungi (1491 each) with the spell used up; with none, "There is no
  suitable material to be affected in this area." and the spell is kept.
- **Picking** (873, 1240), spam messages: "You pick a mushroom from the log." / "You take a cutting from the
  budding branch.", 827 and sound 2581.
- **Stones** (1005-1021): the fungus on the brown (west) stone, "The stone seems to absorb the
  fungus."; an unused bloom spell on the grey (east) stone, "The stone seems to absorb the spell
  scroll." (the used spell keeps the Wiki's "used spell scroll", b63de824 3498); each followed by Filliman's
  "Aha, yes, that seems right well done!" when he is there. The player bends down (827) a tick after the click; a tick later the
  item goes, with the line, and lies on the stone for two ticks (b63de824 3488-3500, bf485a95 2030-2040).
- **Sickle Bloom** (1234-1235): 1100, 264 and sound 1493 at once; a tick later the bloom around
  the player (263, delay 15, height 150), the Prayer drain (2 and 3 points in the capture) and
  the plants with their sounds (1491 fungi, 1489 branch).
- **Pouch** (1130, 1248-1299): Fill before any harvest shows "You've not been told how to use this
  item yet." with the pouch; three items, the first three in the pack, go in, one charge a
  fungus and two a stem: "You add five harvested items to your druid pouch."; with fewer, "You
  need at least three blossomed items to add something to the druid pouch.".
- **Swamp decay**: coming into the map zone by the southern bridge (3424-3431, 3328-3335), which the way to the island and
  back crosses, starts the two minutes again, from inside the swamp too: the strike is 201 ticks on (rsprox.net 1635 26-227, 1638
  2108-2309, 4388-4589; f2d78b67 11236-11437, e4757109 1832-2033). The north gate does so too, 200 ticks on (bf485a95 1923, 246a7568
  4476, 1638 1014-1214). A strike due during a talk or the jump comes the tick it ends
  (b63de824 3309-3317, bf485a95 1773-1801, e4757109 972-1041, 1616-1650, 7be30aa0 7432-7510, f2d78b67 10579-10637, 11188-11207,
  1638 2909-2913), and the next two minutes count from there. The grotto is under the camp's aura too (246a7568 4962, e4757109 1650),
  but not the finished one on plane 1: there a strike due is "The swamp decay effect is now over." and the timer ends (1638: the quest
  complete, the aura at the camp at 3313, on 3442,9734,1 from 3432, the line at 3513, and none on the island until 4236).
  With the blessed sickle the timer runs on and each strike is "The blessed sickle prevents the swamp from decaying you." and the shield 255 (1400;
  d3035462 200, 400, e4757109 2033, f2d78b67 11437).
- **Ghasts** (233, 285, 499, 1257, 1310): a miss is "An attacking Ghast just misses you." (spam), the
  player's block, the ghast's 1093, "OOooooohhh" and sound 433; a rot is "You feel something
  attacking your backpack, and smell a terrible stench.", "Oouuaarrr!" and sounds 433 and 1494,
  a pie leaving its dish in its slot and the rotten food in a free one.
  With no food, "A supernatural force draws energy from you." (spam), the block, 1093, "OOooooohhh" and 433, and a tick later the
  wound, 1 to 3, with one of the sounds 518-521 (rsprox.net 1635 1731, 1783, 1638 1226, 1278). A ghast attacks from 1 or 2 tiles off the
  tile the player was on a tick ago (ignoring teleports), in all 103 recorded attacks. The next comes 26 ticks after a miss, 52 after a rot or a wound
  (once 27, b63de824 3631, once 42, 872da677 870), 20 after a pouch reveal (1635 1099-1179, 1267-1367) and usually 50 after a revealed ghast's
  death (eight of thirteen: d3035462 136, 292, e4757109 1937, 7be30aa0 8386, 59a6ff70 1893, f2d78b67 11380, 1635 1217, 1638 4422; 30 to 34 in five of thirteen, unexplained). None comes during a fight. One that drifts over to the
  island attacks there too (f2d78b67 10406, 10462); "The aura of Fillimans camp protects you from the swamp." is the swamp's
  decay turned away, with no ghast near (bf485a95 1801, e4757109 1041). With a
  filled pouch, "The druid pouch makes the Ghast visible.", the player's block, 269 on the ghast,
  a star at the ghast and sound 432; two ticks later the same NPC is the level 30 ghast, for everyone (1635 1101, d3035462 29). Unfought it is
  invisible again 50 ticks after that (1635 1121-1171, 1141-1191, 1289-1339, 1349-1399). Killed, it comes back invisible 39 ticks after it is
  gone (d3035462 138-177, 294-333, 1635 1219-1258). A ghast whose attack
  the pouch answers strikes too (1093; d3035462 27, 186, 342, rsprox.net 1635 1055-1347); one the player uses the pouch on stands
  still (b63de824 3683, 3734, 3768). With the first, 1635 shows the player's block and d3035462 the player's animation cleared. The last charge adds "You
  have nothing left in your druid pouch!" (b63de824 3768, d3035462 342). As it starts to fall (1089, sound 434): the burst 265,
  30 Prayer experience for its killer, within 3 tiles of it (Wiki), and during the quest the count and its line (b63de824 3721,
  3757, 3801, d3035462 136, 292, 438).
- **Altar of nature** (1494, 1516): "You recharge your prayer points at the altar of nature." up
  to two above the level, then "You have already boosted your prayer points.".

## Journal

`server/plugins/quests/naturespirit/Journal.NatureSpirit.js`. A live recording of the whole quest (rev 241) opens the journal 19
times, from the start to the end; those pages are its lines and colours exactly, "Fillimans" and "pesuading" included. Quest Helper
reads two of them: "The Mort Myre Fungi was absorbed..." and "The spell scroll was absorbed...".

Ours, as no recording opens them: Filliman met without the amulet of ghostspeak (15), the Bloom cast with nothing picked (45), one
offering placed and not the other (the recorded lines of each), no silver sickle carried (70) and the sickle's Bloom cast with
nothing picked (80). The not-started line is as before.

## Not covered

- A revealed ghast nobody fights turns invisible again 50 ticks later. Three in rsprox.net 1635 took 60 or 70 (1161-1231, 1309-1369, 1329-1399) and one 25 (1269-1294), unexplained; ours always takes 50.
- Two ghasts once attack on one tick, a miss and a rot (872da677 1536); here one player sees one attempt at a time.
- Only an entrance starts the decay's timer on live: rsprox.net 1638 stands on the island from 3572 to 4236 and walks in from Fairy Ring BKR from 789 to 1004 without a strike until crossing the north gate at 1014. Here any step into the swamp without a timer starts one, as before.
- A decay strike waits for as long as a chat stays open. The longest recorded wait is 121 ticks (872da677 1085-1206); no recording shows a limit.
- The Wiki (Druid pouch) takes pears first, then stems, then fungi; here the pouch takes the first three in the pack. No public recording found fills it from more than three of mixed kinds.
- Live also sends state nothing here reads: the varbit `busy` (12393), the recent quests (varps 6230-6234) and 456.

## Runs

No natural run recorded yet. Earlier work: issue [#728](https://github.com/RSPSApp/tsps/issues/728)
(q082), PRs [#1147](https://github.com/RSPSApp/tsps/pull/1147), #1954, #2216; issue #1913.
