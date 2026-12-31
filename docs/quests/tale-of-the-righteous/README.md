---
quest: Tale of the Righteous
key: tale_of_the_righteous
status: untested
tested:
tester:
model:
commit:
cache:
start:
travel:
---

# Tale of the Righteous

No native playthrough recorded; natural completion pending.

## Public recordings: the completion scroll

Five recordings (normal worlds, revision 243) complete the quest and agree:
[44d8e050 t2198-2203](https://rsprox.com/recordings/44d8e050b28d435994838b4c3f8d6dbf/?from=2194&to=2206#t2198),
[4489e72b t3796-3801](https://rsprox.com/recordings/4489e72b748545f59b1bfe4957adf49f/?from=3792&to=3804#t3796),
[fbaa54ea t450-480](https://rsprox.com/recordings/fbaa54ea908c4aa683981e972b6369d3/?from=446&to=484#t450),
[be1e80f4 t640-646](https://rsprox.com/recordings/be1e80f43c344a03bb0a57572c8a9f60/?from=636&to=650#t640) and
[47cb7ca3 t592](https://rsprox.com/recordings/47cb7ca3962f4eb3be3ced2916a2cf40/?from=588&to=600#t592).

As Lord Shayzien's last line is continued, stage 17, the rewards and the scroll come on one tick. The scroll shows item 22366
(`shayzienquest_crystal_dummy`) at zoom 400, placed at 78,128, and four lines: "1 Quest Point", "1,500 Mining XP", "8,000 Coins",
"A Memoir Page". Jingle 154 (quest complete 3) plays with it. When it is closed he says "Need anything else citizen?" on that tick,
and then asks his four ordinary questions (the menu is seen in 44d8e050 and 4489e72b; in
[47cb7ca3](https://rsprox.com/recordings/47cb7ca3962f4eb3be3ced2916a2cf40/?from=618&to=628#t620) the scroll is closed and he says
that line at t620, and the player teleports away at t626 without continuing it).

The rating box beside the scroll, the refilled run energy and the silence before the jingle are every quest's ([quest completion](../../quest-completion.md)).
`busy` (12393) stays on from the talk through the scroll to the questions (read in 44d8e050 and 4489e72b); ours sends none. Two players closed the scroll with its own button and two with
the rating prompt's; no public recording walks away from it, and ours then says nothing. The line's head is 554, as on live.
Covered by `server/tests/tale-of-the-righteous-scroll.test.cjs`.

## Findings

- **fixed** Two Phileas Rimors stood in his house: the static spawn, and a private copy the quest added beside it. Public recordings on
  normal worlds show one, NPC 7596: [44d8e050 t879](https://rsprox.com/recordings/44d8e050b28d435994838b4c3f8d6dbf/?from=870&to=985#t879)
  and [4489e72b t2288](https://rsprox.com/recordings/4489e72b748545f59b1bfe4957adf49f/?from=2285&to=2405#t2288). The quest's varbit (6358)
  turns that spawn into Phileas until he has gone missing (15). He walks about the room, as in the recordings: his spawn entry names no
  radius, so it gets the loader's default of 5. Covered by `server/tests/tale-of-the-righteous-one-phileas.test.cjs`.

## Public recordings: the temple's magic gate

Six recordings (normal worlds, revision 243) go through the gate (32507) nine times, and agree. The player walks up to it, stands for one
tick, and is then walked three tiles through it, a tile a tick, in the column they stood in; `busy` (12393) is on from the first of those
tiles to the tick after the last. It works both ways.

| | way | at the gate | through it |
| --- | --- | --- | --- |
| [44d8e050](https://rsprox.com/recordings/44d8e050b28d435994838b4c3f8d6dbf/?from=1408&to=1420#t1414) | south | t1412, 1172,9948 | t1414-1416, to 1172,9945 |
| [44d8e050](https://rsprox.com/recordings/44d8e050b28d435994838b4c3f8d6dbf/?from=1460&to=1471#t1465) | north | t1463, 1171,9945 | t1465-1467, to 1171,9948 |
| [44d8e050](https://rsprox.com/recordings/44d8e050b28d435994838b4c3f8d6dbf/?from=1669&to=1680#t1674) | south | t1672, 1172,9948 | t1674-1676, to 1172,9945 |
| [4489e72b](https://rsprox.com/recordings/4489e72b748545f59b1bfe4957adf49f/?from=3052&to=3064#t3058) | south | t3056, 1172,9948 | t3058-3060, to 1172,9945 |
| [4489e72b](https://rsprox.com/recordings/4489e72b748545f59b1bfe4957adf49f/?from=3101&to=3112#t3107) | north | t3105, 1172,9945 | t3107-3109, to 1172,9948 |
| [2cb95ba6](https://rsprox.com/recordings/2cb95ba6b64e4410b2a93b7bb350556b/?from=2068&to=2079#t2074) | south | t2072, 1172,9948 | t2074-2076, to 1172,9945 |
| [d5c9e001](https://rsprox.com/recordings/d5c9e001d17c4dc9b85964168fe95575/?from=179&to=190#t185) | south | t183, 1171,9948 | t185-187, to 1171,9945 |
| [a03a176f](https://rsprox.com/recordings/a03a176f822a44968f20fea5886ba882/?from=189&to=200#t195) | south | t193, 1172,9948 | t195-197, to 1172,9945 |
| [a4194b0c](https://rsprox.com/recordings/a4194b0ce5594b41a2879c8973cdca86/?from=197&to=208#t203) | south | t201, 1172,9948 | t203-205, to 1172,9945 |

All nine times the player had just walked up; one already standing there starts on the tick after the click (inferred). No public recording clicks the
gate while the lizardman lives: it stays shut without a message, as before. Covered by `server/tests/tale-of-the-righteous-gate.test.cjs`.

## Runs

No run yet. Tracked in issue [#728](https://github.com/RSPSApp/tsps/issues/728) active (q111); PRs: [#1172](https://github.com/RSPSApp/tsps/pull/1172).

## Public recordings: Duffy's team leaves for the cave

Five recordings (normal worlds, revision 243) agree. "Well in that case, we'll go take a look." is continued, the chat closes and the screen
fades to black; two ticks later varbit 6358 is 12 and Duffy, Gnosi and the historian are gone; one tick after that the screen fades back in
and `busy` (12393) ends.

| | black | team gone | back |
| --- | --- | --- | --- |
| [44d8e050](https://rsprox.com/recordings/44d8e050b28d435994838b4c3f8d6dbf/?from=1573&to=1584#t1577) | t1577 | t1579 | t1580 |
| [4489e72b](https://rsprox.com/recordings/4489e72b748545f59b1bfe4957adf49f/?from=3213&to=3224#t3217) | t3217 | t3219 | t3220 |
| [d5c9e001](https://rsprox.com/recordings/d5c9e001d17c4dc9b85964168fe95575/?from=70&to=81#t74) | t74 | t76 | t77 |
| [a03a176f](https://rsprox.com/recordings/a03a176f822a44968f20fea5886ba882/?from=85&to=96#t89) | t89 | t91 | t92 |
| [a4194b0c](https://rsprox.com/recordings/a4194b0ce5594b41a2879c8973cdca86/?from=97&to=108#t101) | t101 | t103 | t104 |

One difference stays: live takes the fade's overlay (174) away two ticks after the fade back in (44d8e050 t1582), ours three. That is
`QuestScenes.fade`, shared by every quest with a fade, and is not changed here. The overlay is clear by then.

`busy` is on during the whole talk on live; ours sends none, but holds the player from the fade out to the fade in. A player who leaves
before that line is continued hears it again (inferred). Covered by `server/tests/tale-of-the-righteous-duffy-leaves.test.cjs`.

## Quidamortem boulders · issue 7707

The cave now has its two missing obstacles at the Wiki's pins: Mine (32503) at
1180,9972 and Push (32504) at 1200,9959. Mining requires base level 10 and a usable
pickaxe carried or equipped; pushing requires base Strength 16. Clearing consumes
no pickaxe and awards no invented XP. The existing quest stages and lizard reward
flow are unchanged.

Sources: [Tale of the Righteous, revision 15402882](https://oldschool.runescape.wiki/w/Tale_of_the_Righteous?oldid=15402882)
and [Boulder, revision 15202362](https://oldschool.runescape.wiki/w/Boulder_(Quidamortem_Cave)?oldid=15202362).
Current revision-242 definitions give the Mine object a 4×4 footprint and Push
3×3. The real collision-map regression verifies both passages, including the route
from the ordinary roped-crevice entry to the lizard.

Stage-9 quest entries now use an ordinary-map **private visit**. Each player must
clear their own two boulders; another player, including a later-stage visitor,
cannot clear them. The existing lizard and its loot remain in that visit through
stage 10 and the altar interaction, until the player leaves or logs out. New
stage-10-or-later entries continue to use the shared cave.

A stage-9 login saved anywhere inside the cave resumes at the existing surface
exit. An ordinary crevice entry then starts a fresh visit with both gates. This
follows the project's existing instance-login convention; it is a safety choice,
not a claim about retail relog behaviour. No permanent gate-clearance flag is
saved.

**Public recordings: the crevice and its rope.** Normal worlds, revision 243.

- **Attaching.** A plain click on the crevice (32502) with a rope in the bag attaches it: varbit 6358 = 9, the rope gone and the item box
  "You attach a rope to the crevice." on one tick, then the menu "Do you want to enter the crevice?" "Yes." "No."
  ([44d8e050 t1299-1304](https://rsprox.com/recordings/44d8e050b28d435994838b4c3f8d6dbf/?from=1296&to=1310#t1299),
  [4489e72b t2936-2941](https://rsprox.com/recordings/4489e72b748545f59b1bfe4957adf49f/?from=2933&to=2945#t2936),
  [6a25e3c8 t14176-14180](https://rsprox.com/recordings/6a25e3c85741436da4ddc61d997041b8/?from=14172&to=14184#t14176), walked up to,
  [2cb95ba6 t1930-1937](https://rsprox.com/recordings/2cb95ba6b64e4410b2a93b7bb350556b/?from=1926&to=1943#t1930), walked up to).
- **With the rope on**, a click opens the same menu at once
  ([4489e72b t3258](https://rsprox.com/recordings/4489e72b748545f59b1bfe4957adf49f/?from=3255&to=3266#t3258),
  [d5c9e001 t129](https://rsprox.com/recordings/d5c9e001d17c4dc9b85964168fe95575/?from=124&to=140#t129),
  [a03a176f t138](https://rsprox.com/recordings/a03a176f822a44968f20fea5886ba882/?from=133&to=143#t138) and
  [a4194b0c t151](https://rsprox.com/recordings/a4194b0ce5594b41a2879c8973cdca86/?from=147&to=157#t151), the last three walked up to).
- **"Yes."** plays 827 as the menu closes, and the player is at 1169,9973 on the next tick
  ([44d8e050 t1308](https://rsprox.com/recordings/44d8e050b28d435994838b4c3f8d6dbf/?from=1303&to=1312#t1308),
  [a03a176f t141-142](https://rsprox.com/recordings/a03a176f822a44968f20fea5886ba882/?from=136&to=146#t141),
  [a4194b0c t154-155](https://rsprox.com/recordings/a4194b0ce5594b41a2879c8973cdca86/?from=149&to=159#t154),
  [4489e72b t3263-3264](https://rsprox.com/recordings/4489e72b748545f59b1bfe4957adf49f/?from=3258&to=3267#t3263),
  [2cb95ba6 t1940-1941](https://rsprox.com/recordings/2cb95ba6b64e4410b2a93b7bb350556b/?from=1926&to=1943#t1940), which also unlocks the cave's music track there).
- **Out**, the rope (31967) plays 828 and the player is at 1214,3557 on the next tick
  ([44d8e050 t1511-1512](https://rsprox.com/recordings/44d8e050b28d435994838b4c3f8d6dbf/?from=1507&to=1515#t1511),
  [4489e72b t3150-3151](https://rsprox.com/recordings/4489e72b748545f59b1bfe4957adf49f/?from=3146&to=3154#t3150)). Both had stepped the tick
  before the click, and the climb waited one tick; without a step it starts on the click (inferred from the shared climb).

Live also sets `busy` (12393) while the box and the menu are up, and builds an instance; ours sends no `busy` and keeps its private area.
The Wiki transcript's second message ("Any items left in there, including upon death, will be lost.") is in none of the recordings, so it
is not shown. No public recording uses the rope on the crevice: ours does the same as the click (inferred). An answer given from another
tile than the question was asked on does nothing (ours). Covered by `server/tests/tale-of-the-righteous-crevice.test.cjs`.

Floor items are preserved at the same world coordinates, with their owner and
remaining lifetime, before a visit closes. A player returning for shared loose
items or an existing in-cave grave uses the shared cave **only for retrieval**:
no quest lizard or stage-9 advancement is available there. After retrieving items,
leave by the rope and re-enter to start the quest visit. Dropping a coin at the
landing cannot bypass either required gate. This retains existing shared floor
item policy; it does not implement a new item-loss rule from the unverified
in-cave warning.

**Public recordings: Phileas' trashed house.** "Err, this doesn't look good. I'd better tell Lord Shayzien." and varbit 6358 = 16 come the tick after the player steps inside, in all
five public recordings that show it (normal worlds, revision 243). The door is on the east side of 1540,3570, and nobody saw anything
while standing at it for up to four ticks after it opened. The first tile inside is 1541.

| | opens the door | inside | the line and the stage |
| --- | --- | --- | --- |
| [44d8e050](https://rsprox.com/recordings/44d8e050b28d435994838b4c3f8d6dbf/?from=2078&to=2090#t2084) | t2080 | t2083, 1542,3570 | t2084 |
| [4489e72b](https://rsprox.com/recordings/4489e72b748545f59b1bfe4957adf49f/?from=3676&to=3690#t3683) | t3679 | t3682, 1542,3570 | t3683 |
| [fbaa54ea](https://rsprox.com/recordings/fbaa54ea908c4aa683981e972b6369d3/?from=309&to=320#t317) | t311 | t316, 1542,3570 | t317 |
| [be1e80f4](https://rsprox.com/recordings/be1e80f43c344a03bb0a57572c8a9f60/?from=484&to=495#t491) | t486 | t490, 1542,3570 | t491 |
| [47cb7ca3](https://rsprox.com/recordings/47cb7ca3962f4eb3be3ced2916a2cf40/?from=412&to=422#t418) | t413 | t417, 1541,3571 | t418 |

Live also sets `busy` (12393) while the line is up; ours doesn't. The player's head animation is 589 on both. No public recording
shows a player who does not stay, so the rest is ours:

- A player who dies, logs out, is teleporting or is moved out of the room before the line comes has seen nothing, and sees it on the next visit.
- A player who clicks back out before the line comes gets the stage, and the click closes the line at once. It is not said again; the
  journal then says that the house has been trashed and that Lord Shayzien should hear of it.

Covered by `server/tests/tale-of-the-righteous-house.test.cjs`.

On death in the private visit, existing supply-pile, Ultimate Ironman and
Graves-disabled rules still apply. New battle graves use the existing surface
exit outside the crevice, as the Wiki specifies. Older shared in-cave graves
remain retrievable where they already exist; that compatibility case does not
endorse their placement for new battle deaths.

**Public recordings: where each stage comes.** Two recordings on normal worlds play the quest from start to end (revision 243) and agree on every row: varbit 6358 changes on the tick
these lines come up.

| Line | Varbit | Our stage | 44d8e050 | 4489e72b |
| --- | --- | --- | --- | --- |
| Phileas: "We need to find out more about that expedition...", with the "You've started a new quest" message | 0 → 1 | 1 | [t486](https://rsprox.com/recordings/44d8e050b28d435994838b4c3f8d6dbf/?from=481&to=496#t486) | [t1898](https://rsprox.com/recordings/4489e72b748545f59b1bfe4957adf49f/?from=1893&to=1908#t1898) |
| Pagida: "Well the prison is abandoned..." | 1 → 3 | 2 | [t651](https://rsprox.com/recordings/44d8e050b28d435994838b4c3f8d6dbf/?from=646&to=661#t651) | [t2063](https://rsprox.com/recordings/4489e72b748545f59b1bfe4957adf49f/?from=2058&to=2073#t2063) |
| Phileas: "First things first, you'll need to talk to Lord Shayzien..." | 5 → 6 | 4 | [t978](https://rsprox.com/recordings/44d8e050b28d435994838b4c3f8d6dbf/?from=973&to=988#t978) | [t2384](https://rsprox.com/recordings/4489e72b748545f59b1bfe4957adf49f/?from=2379&to=2394#t2384) |
| Lord Shiro Shayzien: "Excellent. Consider your research approved..." | 6 → 7 | 5 | [t1112](https://rsprox.com/recordings/44d8e050b28d435994838b4c3f8d6dbf/?from=1107&to=1122#t1112) | [t2506](https://rsprox.com/recordings/4489e72b748545f59b1bfe4957adf49f/?from=2501&to=2516#t2506) |
| Historian Duffy: "We recently found a small crevice..." | 7 → 8 | 6 | [t1244](https://rsprox.com/recordings/44d8e050b28d435994838b4c3f8d6dbf/?from=1239&to=1254#t1244) | [t2836](https://rsprox.com/recordings/4489e72b748545f59b1bfe4957adf49f/?from=2831&to=2846#t2836) |
| Player, at the altar: "Oh well, I may as well go and tell Historian Duffy..." | 10 → 11 | 11 | [t1446](https://rsprox.com/recordings/44d8e050b28d435994838b4c3f8d6dbf/?from=1441&to=1456#t1446) | [t3088](https://rsprox.com/recordings/4489e72b748545f59b1bfe4957adf49f/?from=3083&to=3098#t3088) |
| Historian Duffy, in the cave: "Anyway, I'm going to carry on with my research..." | 12 → 13 | 13 | [t1731](https://rsprox.com/recordings/44d8e050b28d435994838b4c3f8d6dbf/?from=1726&to=1741#t1731) | [t3362](https://rsprox.com/recordings/4489e72b748545f59b1bfe4957adf49f/?from=3357&to=3372#t3362) |
| Gnosi: "Hmm, I can see why he would take an interest..." | 13 → 14 | 14 | [t1807](https://rsprox.com/recordings/44d8e050b28d435994838b4c3f8d6dbf/?from=1802&to=1817#t1807) | [t3429](https://rsprox.com/recordings/4489e72b748545f59b1bfe4957adf49f/?from=3424&to=3439#t3429) |
| Lord Shiro Shayzien: "Well you need to find out. Go to Phileas Rimor..." | 14 → 15 | 15 | [t2010](https://rsprox.com/recordings/44d8e050b28d435994838b4c3f8d6dbf/?from=2005&to=2020#t2010) | [t3609](https://rsprox.com/recordings/4489e72b748545f59b1bfe4957adf49f/?from=3604&to=3619#t3609) |

Two more recordings (normal worlds, revision 243) have some of them on the same lines. 2cb95ba6 has four: 6 at [t1393](https://rsprox.com/recordings/2cb95ba6b64e4410b2a93b7bb350556b/?from=1388&to=1403#t1393), 7 at [t1617](https://rsprox.com/recordings/2cb95ba6b64e4410b2a93b7bb350556b/?from=1612&to=1627#t1617),
8 at [t1860](https://rsprox.com/recordings/2cb95ba6b64e4410b2a93b7bb350556b/?from=1855&to=1870#t1860) and 11 at [t2118](https://rsprox.com/recordings/2cb95ba6b64e4410b2a93b7bb350556b/?from=2113&to=2128#t2118). 6a25e3c8 has
six: 1 at [t12806](https://rsprox.com/recordings/6a25e3c85741436da4ddc61d997041b8/?from=12801&to=12816#t12806), 3 at [t13126](https://rsprox.com/recordings/6a25e3c85741436da4ddc61d997041b8/?from=13121&to=13136#t13126), 6 at [t13543](https://rsprox.com/recordings/6a25e3c85741436da4ddc61d997041b8/?from=13538&to=13553#t13543),
7 at [t13702](https://rsprox.com/recordings/6a25e3c85741436da4ddc61d997041b8/?from=13697&to=13712#t13702), 8 at [t14114](https://rsprox.com/recordings/6a25e3c85741436da4ddc61d997041b8/?from=14109&to=14124#t14114) and 11 at [t14348](https://rsprox.com/recordings/6a25e3c85741436da4ddc61d997041b8/?from=14343&to=14358#t14348).

Leaving a talk before one of these lines changes nothing. The step to 12 is not in the table: it comes after a line, behind a fade
("Duffy's team leaves for the cave", above). Covered by `server/tests/tale-of-the-righteous-stages.test.cjs`.

Varbit 4 is sent here as the prison's crystals are all clean (see below).

`server/tests/tale-of-the-righteous-mining-xp.test.cjs` covers actual
ClientConnection/World entry and Mine/Push, base-level and pickaxe refusals,
independent visits, landing and interior login, retrieval-only access, ordinary
Drop/Take, legacy grave access, actual death modes and the default lizard loot
pipeline. It retains the quest's existing 1,500 Mining XP completion check.
Informational skill/tool refusal messages are locally authored, not captured
retail dialogue.

**Public recordings: Archeio's and Pagida's teleports.** Six recordings on normal worlds show both, and agree: 44d8e050b28d435994838b4c3f8d6dbf, 4489e72b748545f59b1bfe4957adf49f,
6a25e3c85741436da4ddc61d997041b8, 2cb95ba6b64e4410b2a93b7bb350556b (revision 243), 3191da8428044e688cba2c652e1a1eee and 8e5d1c9d81b04461a90324630c1a9a7a (242).

| | 44d8e050 | 4489e72b | 6a25e3c8 | 3191da84 | 8e5d1c9d |
| --- | --- | --- | --- | --- | --- |
| Archeio: cast, landing | [t591, t594](https://rsprox.com/recordings/44d8e050b28d435994838b4c3f8d6dbf/?from=586&to=597#t591) | [t2004, t2007](https://rsprox.com/recordings/4489e72b748545f59b1bfe4957adf49f/?from=1999&to=2010#t2004) | [t13038, t13041](https://rsprox.com/recordings/6a25e3c85741436da4ddc61d997041b8/?from=13035&to=13044#t13038) | [t12707, t12710](https://rsprox.com/recordings/3191da8428044e688cba2c652e1a1eee/?from=12704&to=12713#t12707) | [t13618, t13621](https://rsprox.com/recordings/8e5d1c9d81b04461a90324630c1a9a7a/?from=13615&to=13624#t13618) |
| Archeio: lands at | 1552,10225 | 1550,10221 | 1554,10221 | 1553,10224 | 1552,10223 |
| Pagida: cast, landing | [t671, t674](https://rsprox.com/recordings/44d8e050b28d435994838b4c3f8d6dbf/?from=666&to=677#t671) | [t2078, t2081](https://rsprox.com/recordings/4489e72b748545f59b1bfe4957adf49f/?from=2074&to=2084#t2078) | [t13150, t13153](https://rsprox.com/recordings/6a25e3c85741436da4ddc61d997041b8/?from=13145&to=13156#t13150) | [t12840, t12843](https://rsprox.com/recordings/3191da8428044e688cba2c652e1a1eee/?from=12835&to=12846#t12840) | [t13694, t13697](https://rsprox.com/recordings/8e5d1c9d81b04461a90324630c1a9a7a/?from=13690&to=13700#t13694) |
| Pagida: lands at | 1588,10199 | 1588,10199 | 1588,10199 | 1588,10199 | 1588,10199 |

The sixth, 2cb95ba6: Archeio [t903, t906](https://rsprox.com/recordings/2cb95ba6b64e4410b2a93b7bb350556b/?from=898&to=909#t903) to 1553,10223; Pagida [t946, t949](https://rsprox.com/recordings/2cb95ba6b64e4410b2a93b7bb350556b/?from=941&to=952#t946) to
1588,10199.

The cast is `arceuus_necromancy_anim` (3865) with spotanim 1296, sound 199 for the player and 200 for everyone within 10 tiles, as the last
line is continued (or on arrival, for Archeio's Teleport option); the chat closes on it. The player lands on the third tick after it,
`busy` until then. Where Archeio's teleport lands differs each time; which tiles it can pick is not known, so ours keeps 1552,10221.
Istoria sends the player back to the library with the same cast, from her Teleport option or by "How do I get out of here?" and "Yes please."
(Transcript:Istoria): [t4893](https://rsprox.com/recordings/9405d6837b8244138374f753124a1f84/?from=4890&to=4903#t4893) is the click on the option,
t4898 the cast on arrival and t4901 the landing on 1625,3807, beside Archeio. That is the only recording of it, so whether the landing varies is
not known, and the cast from her talk is taken from Archeio's.
Covered by `server/tests/tale-of-the-righteous-teleports.test.cjs`.

On live the prison is an instance of its own with a device and crystals; ours builds the same private copy (see below).

## Public recordings: the Tower of Magic prison

Five recordings on normal worlds (revision 243) solve the prison the same way and agree:
[44d8e050](https://rsprox.com/recordings/44d8e050b28d435994838b4c3f8d6dbf/?from=674&to=795) ticks 674-795,
[4bbd86b7](https://rsprox.com/recordings/4bbd86b7a66f4eca88f06a02cae7c9a8/?from=9532&to=9662) ticks 9532-9662,
[2cb95ba6](https://rsprox.com/recordings/2cb95ba6b64e4410b2a93b7bb350556b/?from=949&to=1081) ticks 949-1081,
[4489e72b](https://rsprox.com/recordings/4489e72b748545f59b1bfe4957adf49f/?from=2081&to=2180) ticks 2081-2180 and
[6a25e3c8](https://rsprox.com/recordings/6a25e3c85741436da4ddc61d997041b8/?from=13153&to=13276) ticks 13153-13276.

Pagida's teleport lands at 1588,10199 in a built copy: the Strange Device (7598) at 1577,10199 with four invisible
blockers (26209) under it, crystals cyan (31957) at 1574,10203, magenta (31958) at 1581,10203, yellow (31959) at
1574,10196 and white (31960) already clean at 1581,10196, and closed gates (31953/31954) at 1577-1578,10209.
Pushing (2572, scrape 1396) walks the device one tile a click, stopping at 1574 and 1580. Attacking it beams from
the device to the crystal beyond: magic (waterstrike 94) from the north cleanses the yellow, melee (firestrike
100, a weapon in hand) from the south the cyan, ranged (earthstrike 97) from the south at the east end the
magenta. On the swing tick the beam goes out with its impact spotanim (95/101/98, height 20) on the crystal and
its area sound (212/161/133, range 10), both delayed 60 cycles; the crystal changes two ticks later (44d8e050
t706/708, t714/716, t770/772). The last cleanse sends varbit 6358 = 4, "The cell gates
spring open." and iron_door_open (71), and the open gates (31955/31956) replace the closed ones; one recording
(4489e72b t2180) then refuses an attack with "You have no reason to do that anymore." No recording attacks out of
order, pushes north or south, or clicks a crystal or a closed gate: those are ours (see the unit's header). The
melee weapon rule is judged on the swing tick. Items dropped in the copy move to the shared prison ground when it
closes (portal, teleport, death or logout), keeping their owner and lifetime, and a death in it leaves the grave
there. Until the player collects them the prison is the ordinary map, as the Quidamortem cave does; the skeleton
stays shut until the crystals are clean.
Read on the dusty note from the south-west skeleton opens Transcript:Dusty note's words in the long scroll; no
recording reads it, so the presentation is ours. Covered by `server/tests/tale-of-the-righteous-prison.test.cjs`.

Recordings 243/923028 (ticks 2957-2961, 2983) and 243/923982 (ticks 10294-10298,
10357) give the action presentation. Mine sends "You swing your pickaxe at the
blockage...", sets the busy varbit and plays the pickaxe's mining animation. Four
ticks later "...and successfully mine through it." follows, busy clears, the
animation stops, the boulder goes and `mine_ore` (3600) plays. Push sends "You push
the boulder out of the way." with `human_push` (810) and the boulder goes at once.
The pushed boulder then rolls south (923028 ticks 2983-2991, 923982 from 10357,
923341, 921179): NPC 8188 appears on its tile, steps one tile south each of the next 6
ticks with `rumbling` (1678, range 6) at x+1 of the tile it leaves, and 2 ticks after
the last step it is replaced by loc 32505 at (1200, 9953). Both actions face (x+1, y+1)
of the boulder's origin.
This is not a new full-quest playthrough or a claim of retail instance parity.

## Public recordings: chat heads

`server/plugins/quests/data/tale-of-the-righteous-chatheads.json` holds the chat animation live sends with each of 165 lines that public
rsprox.com recordings on normal worlds (revisions 242 and 243) show in this quest's talks: 164 on the quest's page, and Archeio's
greeting, which is on his own page ("Archeio"). Twelve recordings show them and agree on every line, and every line in the file is worded as the transcript has it,
except Pagida's asked-again warning (2cb95ba6 t921, head 556), which is not in the transcript: asked again, she keeps the greeting
and both topics (t909, t914) and warns inside the King Shayzien VII topic (t917-921), then "Yes please." (t935) and "Very well, prepare
yourself." (t941); the No answer is not recorded. The quest plays that repeat through its own Talk-to path, not a transcript variant. The player's
"Yes please!" to Archeio is not in the file either: it already has its recorded head, 567. The ticks of the talks:

- 44d8e050: [393-491](https://rsprox.com/recordings/44d8e050b28d435994838b4c3f8d6dbf/?from=393&to=491), [580-668](https://rsprox.com/recordings/44d8e050b28d435994838b4c3f8d6dbf/?from=580&to=668), [795](https://rsprox.com/recordings/44d8e050b28d435994838b4c3f8d6dbf/?from=795&to=795), [909-986](https://rsprox.com/recordings/44d8e050b28d435994838b4c3f8d6dbf/?from=909&to=986), [1057-1118](https://rsprox.com/recordings/44d8e050b28d435994838b4c3f8d6dbf/?from=1057&to=1118), [1187-1249](https://rsprox.com/recordings/44d8e050b28d435994838b4c3f8d6dbf/?from=1187&to=1249), [1435-1446](https://rsprox.com/recordings/44d8e050b28d435994838b4c3f8d6dbf/?from=1435&to=1446), [1556-1573](https://rsprox.com/recordings/44d8e050b28d435994838b4c3f8d6dbf/?from=1556&to=1573), [1686-1811](https://rsprox.com/recordings/44d8e050b28d435994838b4c3f8d6dbf/?from=1686&to=1811), [1934-2015](https://rsprox.com/recordings/44d8e050b28d435994838b4c3f8d6dbf/?from=1934&to=2015), [2084](https://rsprox.com/recordings/44d8e050b28d435994838b4c3f8d6dbf/?from=2084&to=2084), [2158-2200](https://rsprox.com/recordings/44d8e050b28d435994838b4c3f8d6dbf/?from=2158&to=2200)
- 4489e72b: [1808-1903](https://rsprox.com/recordings/4489e72b748545f59b1bfe4957adf49f/?from=1808&to=1903), [1994-2076](https://rsprox.com/recordings/4489e72b748545f59b1bfe4957adf49f/?from=1994&to=2076), [2198](https://rsprox.com/recordings/4489e72b748545f59b1bfe4957adf49f/?from=2198&to=2198), [2322-2392](https://rsprox.com/recordings/4489e72b748545f59b1bfe4957adf49f/?from=2322&to=2392), [2457-2511](https://rsprox.com/recordings/4489e72b748545f59b1bfe4957adf49f/?from=2457&to=2511), [2782-2841](https://rsprox.com/recordings/4489e72b748545f59b1bfe4957adf49f/?from=2782&to=2841), [3079-3088](https://rsprox.com/recordings/4489e72b748545f59b1bfe4957adf49f/?from=3079&to=3088), [3198-3214](https://rsprox.com/recordings/4489e72b748545f59b1bfe4957adf49f/?from=3198&to=3214), [3323-3433](https://rsprox.com/recordings/4489e72b748545f59b1bfe4957adf49f/?from=3323&to=3433), [3542-3613](https://rsprox.com/recordings/4489e72b748545f59b1bfe4957adf49f/?from=3542&to=3613), [3683](https://rsprox.com/recordings/4489e72b748545f59b1bfe4957adf49f/?from=3683&to=3683), [3758-3798](https://rsprox.com/recordings/4489e72b748545f59b1bfe4957adf49f/?from=3758&to=3798)
- 6a25e3c8: [12679-12814](https://rsprox.com/recordings/6a25e3c85741436da4ddc61d997041b8/?from=12679&to=12814), [13045-13147](https://rsprox.com/recordings/6a25e3c85741436da4ddc61d997041b8/?from=13045&to=13147), [13299](https://rsprox.com/recordings/6a25e3c85741436da4ddc61d997041b8/?from=13299&to=13299), [13450-13556](https://rsprox.com/recordings/6a25e3c85741436da4ddc61d997041b8/?from=13450&to=13556), [13635-13712](https://rsprox.com/recordings/6a25e3c85741436da4ddc61d997041b8/?from=13635&to=13712), [14036-14123](https://rsprox.com/recordings/6a25e3c85741436da4ddc61d997041b8/?from=14036&to=14123), [14338-14348](https://rsprox.com/recordings/6a25e3c85741436da4ddc61d997041b8/?from=14338&to=14348)
- 2cb95ba6: [909-941](https://rsprox.com/recordings/2cb95ba6b64e4410b2a93b7bb350556b/?from=909&to=941), [1108](https://rsprox.com/recordings/2cb95ba6b64e4410b2a93b7bb350556b/?from=1108&to=1108), [1247-1411](https://rsprox.com/recordings/2cb95ba6b64e4410b2a93b7bb350556b/?from=1247&to=1411), [1489-1617](https://rsprox.com/recordings/2cb95ba6b64e4410b2a93b7bb350556b/?from=1489&to=1617), [1648](https://rsprox.com/recordings/2cb95ba6b64e4410b2a93b7bb350556b/?from=1648&to=1648), [1734-1801](https://rsprox.com/recordings/2cb95ba6b64e4410b2a93b7bb350556b/?from=1734&to=1801), [1832-1870](https://rsprox.com/recordings/2cb95ba6b64e4410b2a93b7bb350556b/?from=1832&to=1870), [2101-2118](https://rsprox.com/recordings/2cb95ba6b64e4410b2a93b7bb350556b/?from=2101&to=2118)
- 3191da84: [12373-12551](https://rsprox.com/recordings/3191da8428044e688cba2c652e1a1eee/?from=12373&to=12551), [12715-12836](https://rsprox.com/recordings/3191da8428044e688cba2c652e1a1eee/?from=12715&to=12836)
- 8e5d1c9d: [13387-13479](https://rsprox.com/recordings/8e5d1c9d81b04461a90324630c1a9a7a/?from=13387&to=13479), [13624-13692](https://rsprox.com/recordings/8e5d1c9d81b04461a90324630c1a9a7a/?from=13624&to=13692)
- d5c9e001: [55-71](https://rsprox.com/recordings/d5c9e001d17c4dc9b85964168fe95575/?from=55&to=71), [193-335](https://rsprox.com/recordings/d5c9e001d17c4dc9b85964168fe95575/?from=193&to=335)
- fbaa54ea: [146-229](https://rsprox.com/recordings/fbaa54ea908c4aa683981e972b6369d3/?from=146&to=229), [317](https://rsprox.com/recordings/fbaa54ea908c4aa683981e972b6369d3/?from=317&to=317), [401-443](https://rsprox.com/recordings/fbaa54ea908c4aa683981e972b6369d3/?from=401&to=443), [480](https://rsprox.com/recordings/fbaa54ea908c4aa683981e972b6369d3/?from=480&to=480)
- be1e80f4: [300-410](https://rsprox.com/recordings/be1e80f43c344a03bb0a57572c8a9f60/?from=300&to=410), [491](https://rsprox.com/recordings/be1e80f43c344a03bb0a57572c8a9f60/?from=491&to=491), [587-646](https://rsprox.com/recordings/be1e80f43c344a03bb0a57572c8a9f60/?from=587&to=646)
- 47cb7ca3: [152-320](https://rsprox.com/recordings/47cb7ca3962f4eb3be3ced2916a2cf40/?from=152&to=320), [418](https://rsprox.com/recordings/47cb7ca3962f4eb3be3ced2916a2cf40/?from=418&to=418), [507-581](https://rsprox.com/recordings/47cb7ca3962f4eb3be3ced2916a2cf40/?from=507&to=581), [620](https://rsprox.com/recordings/47cb7ca3962f4eb3be3ced2916a2cf40/?from=620&to=620)
- a03a176f: [68-85](https://rsprox.com/recordings/a03a176f822a44968f20fea5886ba882/?from=68&to=85), [205-389](https://rsprox.com/recordings/a03a176f822a44968f20fea5886ba882/?from=205&to=389)
- a4194b0c: [70-96](https://rsprox.com/recordings/a4194b0ce5594b41a2879c8973cdca86/?from=70&to=96), [211-453](https://rsprox.com/recordings/a4194b0ce5594b41a2879c8973cdca86/?from=211&to=453)

A recorded line repeated in a talk none of them shows (Phileas or Lord Shiro Shayzien asked again) gets the same head there: inferred.
No public recording shows Istoria's talk, a refusal or those talks' own lines; they keep the default head. Covered by
`server/tests/tale-of-the-righteous-chat-heads.test.cjs`, which plays these talks and reads the head of each of the 165 lines from the packet.
