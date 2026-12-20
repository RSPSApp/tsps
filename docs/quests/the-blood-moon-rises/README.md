---
quest: The Blood Moon Rises
key: the_blood_moon_rises
status: untested
tested:
tester:
model:
commit:
cache:
start:
travel:
---

# The Blood Moon Rises

Listed in the PR index only; no native playthrough recorded.

## Findings

None recorded.

## The Sotfa Forest

After First Blood the player's "Ivan?" and "Veliaf?" play, and the flight through the Sotfa Forest
follows before Lowerniel's ambush ([#8586](https://github.com/RSPSApp/tsps/issues/8586);
`server/plugins/quests/bmr/SotfaForest.TheBloodMoonRises.js`). The source is the public recording
`rsprox_transcripts/239/04288.txt` (revision 239, a normal members world), ticks 19501-21153, which
plays the whole section, with the Wiki where the recording says nothing.

| Section | Arrival | What is there | Way on |
| --- | --- | --- | --- |
| 0 Ruined camp | 2960,7820 | Tattered journal on the ground; Prey unlocks | Darkwood trees 2951,7821 |
| 1 Vyres | 2961,7850 | Two ancient feral vyres, two more 25 ticks later; all four must die | Darkwood trees 2960,7864 |
| 2 Maze | 2960,7885 | Take-axe stump (bronze axe, back after 149 ticks); trees cut from two sides, then Climb-over; six odd trees, each hitting a player beside it for 6 on the first tick there and every 5 ticks after (recorded; the Wiki says every 3 seconds); the rotten diary from the tree at 2982,7915 | Darkwood trees 2993,7924 |
| 3 Maxilla beasts | 2904,7916 | (beasts not yet modelled) | Cave 2928,7892, "You enter the cave..." |
| 4 Cave | 2997,7848 | | Exit 2993,7866, "You exit the cave..." |
| 5 Nylocas | 2913,7835 | 50 spines on the ground; 20 nylocas on the recorded clock (12-96 ticks), all must die | Darkwood trees 2912,7852 |
| 6 Blood serpents | 3032,7912 | Three serpents: Wrangle fails when one faces the player (it bites, and 5 damage lands a tick later); three dead serpents make the rope; the rope on the long branched tree; Swing-across | Darkwood trees 3041,7885, then the ambush at 2991,7828 |

The darkwood trees give "You delve deeper into the forest..."; varbit 15605 holds the section (7
then 0 at the end), 15604 is 1 from the camp until the hideout, and 15606 is set with the diary.
A relog or a death in the forest restarts the current section at its arrival tile with every item
kept (the Wiki's quest-wide checkpoint rule). Saves already at native stage 94 from before the
forest existed go on to the ambush as before.

Not modelled yet: the maxilla beasts (detection, knock-down damage), the vyres swapping and healing,
the nylocas' attack-style rules and spine drops, ticks, the camp's shelter (Search, Take-supplies,
Deposit), and the shorter tree layout of the 8 July 2026 update (no later recording). The messages
for trying to leave past living vyres or nylocas, and "You don't have enough inventory space." for
wrangling a serpent with a full pack, are not recorded and are ours.

## Runs

No run yet. Tracked in issue [#728](https://github.com/RSPSApp/tsps/issues/728) other; PRs: [#1176](https://github.com/RSPSApp/tsps/pull/1176).
