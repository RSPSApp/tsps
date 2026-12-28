---
quest: Plague City
key: plague_city
status: passed-with-issues
tested: 2026-11-10
tester: agent
model: claude-opus-5-5
commit:
cache: osrs-242_2026-11-03
start: fresh
travel: travel_to, ::tele between legs
---

# Plague City

Aligned with a complete live run, start to finish: rsprox captures, revision 242 recording
`20261110T113734-5ab63b4` (ticks below are that recording's). Issue
[#3976](https://github.com/RSPSApp/tsps/issues/3976).

## Capture facts the plugin relies on

**Boxes.** Hand-outs show in an item box (objectbox 193) with the item: the dwellberries (124), the
gas mask (127), the picture (382), the book (405, 424), the scruffy note (649), the hangover cure
(672), the warrant (682), the key (742), the rope (243), and the chocolatey milk and cure as they are
mixed (654, 658: "You mix the chocolate into the bucket." / "You mix the snape grass into the
bucket."). Statements show in a message box (229): Alrena's paste (125), each bucket of water
(160-181, broken after "You pour water onto the soil."), the dig (188), the grill (221, "The grill is
too secure.<br>You can't pull it off alone."), the pipe (317), the manhole (332), the black cross
(518, broken after "The door won't open."), the sneak-in (734) and the locked basement door (762).

**Stages (varp 165).** 1, with "You've started a new quest", on Edmond's "The only place I know of is
McGrubor's Wood" (60; six public recordings, 4d03aefa t540); 2 with the mask (126);
3 on Edmond's four-buckets line (147); 4-7 a bucket each; 8 three ticks after the dig (191); 9 as
the rope is tied (242); 10 at the end of the grill scene (301); 20 as Jethick knows the picture,
on "They live in the small timbered building" (384); 21 at the Rehnisons' door (423); 22 on Martha's or Ted's
"My daughter Milli was playing" (431); 23 on Milli's "boarded up building" line (456); 24 on the mourner's
"I wouldn't get your hopes up though." (544); 25 on Bravek's "If they keep it short." (604); 26 with the note on the third
talk to Bravek (649; the first two only show his headache); 27 as Bravek drinks the cure (672);
28 once Elena's last line is continued (798); 29 with the reward (883). A line does what it does as it is
shown: six public rsprox.com recordings, among them 4d03aefa18874e2e89b6fca6b576a56e (t646 stage 3, t924
stage 20, t986 stage 22, t1016 stage 23, t1100 stage 24, t1165 stage 25), agree on each. Ours: a talk stops at the
step that needs an item the player has dropped meanwhile (the dwellberries, the picture, the book, the cure), and nothing moves on.

**Varbits.** `plaguecity_dug_mud_pile` 1785 and `plaguecity_can_see_edmond_up_top` 1783 go to 1 with
the dig (191); 1783 picks which of Edmond's two spawns the client shows (6204 in the garden at 0,
6205 in the sewer at 1) and goes back to 0 as Elena is freed, with `plaguecity_elena_at_home` 1784 to
1 (798). `plaguecity_checked_grill` 1786 on the first pull (221), `plaguecity_pipe` 1787 1 a tick after
the tie (243) and 2 at the scene's end (301), `plaguecity_key_asked` 9103 on Elena's "there may be
one around somewhere" (765).

**Animations and sounds.** Pour 2283 + 2446; dig 830 + 1470; grill pull 3192 + 72; rope tie 3191 +
1731; Milli's `gnome_cry` 12039 with her "*sniff*" line (454); Alrena becomes 4251 while mixing and
4250 with the mask (125-126), each for four ticks, so she is herself again before the mask when the player is slow
(public recordings: ff5de9ca t533-545), and 4250 is her head on "There we go, all done."; Bravek becomes 4253 as he
gulps (672-675), growling "Grruurgh!" with the box; his next line follows its continue. The cure used on him does the
same (public recordings: used, ff5de9ca t1253 and three more; Talk-to, 4d03aefa t1236 and b5689ba0 t1597).

**The dig (188-194).** Spade on the soft mud: the animation, the fade out and the box; three ticks
later the player is on 2518,9759 in the sewer; a tick after that the fade comes back in and the box, which
had no continue until then, shows again with one (six public recordings, 4d03aefa t729-733).

**The grill and the rope.** Six public recordings: the pull comes a tick after the player turns to the grill,
also from beside it (ece7460b t8963-8964). With the rope the player turns, steps back a tile, ties it a tick
later with stage 9, and has the rope at the grill (1787) and its box the tick after (ff5de9ca t709-712).
Ours: clicks during the tie are ignored, and a player who dies, begins a teleport or is moved first keeps the
rope and the stage.

**The grill scene (266-304).** "Alright, let's get to it..." then a fade out over an empty message
box; three ticks later a copy of the sewer (rebuild_region from 2496,9728) with the player on
2514,9740 facing 2514,9738, Edmond (4256) on 2514,9741, and the grill and the tied rope replaced by
the animated ropes 11416/11412/11414; the camera (2518,9744 h375 looking at 2511,9738 h125, rates 90)
and the fade in a tick later; three ticks after that both play `lift_and_pull` 3187, the player says
"1... 2... 3... Pull!", the ropes play 3189/3188 and sound 1730; six ticks later Edmond's Jethick
line and, 11 ticks later, the player's answer, both without a continue (six public recordings, 4d03aefa
t820-831); 7 ticks after that a fade out and, two ticks on, the real sewer at 2514,9740 with
the pipe open. Ours: a player who dies, begins a teleport or is moved on any of these ticks leaves with a clear screen and
stage 9, and asks Edmond again.

**Travel.** Six public recordings show each crossing. Its first box has no continue. The player is below the
pipe and turned to it a tick before the squeeze (ff5de9ca t777-778), and from beside it walks below it first
(4d03aefa t846-849); the manhole down fades back in a tick
after the landing (t1432-1436); the mud pile has the arrive delay (t1455-1458), but not when clicked from
beside it (b5689ba0 t1821-1823). Ours: clicks on the way up to the pipe are ignored, a player who logged
out inside it is back below it, and one who dies or begins a teleport on the way is not carried across. The pipe (2542 at 2514,9737): without a worn gas mask Edmond's "I can't let you enter
the city without your gas mask on." (340); with it the player moves 2514,9739 -> 2514,9736 by an
exactmove (cycles 30 and 126) with `plaguecity_human_doublepipesqueeze` 3195 (delay 30) and sound
2489, the box and fade a tick later, and five ticks after that stands on 2529,3304 in West Ardougne
with the manhole open (2544 with its cover 2545 at 2529,3302) and sound 75 (322). The manhole down
(332-336): 827, box and fade, 2514,9739 three ticks later. The mud pile (877-878): 828, then
2566,3331 a tick later with a filterable "You climb up the mud pile.". The Rehnisons' stairs (445,
474): 2527,3331 on floor 1 and back, "You walk up/down the stairs."; the plague house's (747, 833):
2537,9670 and 2536,3271, "You walk down/up the stairs...".

**Doors.** The Rehnisons' door (2537), Bravek's door (2528), the plague house's doors (37321) and
Elena's cell door (2526) are pass-through doors: an invisible blocker on the doorway, the open leaf
on the tile past it, the player walks one tile and the door is back two ticks later (424-426,
614-616, 734-736, 752-754). Elena's door from inside opens with no word (757, 827); from outside
without the key it is "The door is locked." with sound 2402 and her plea (762), with the key
"You unlock the door." (752, 788), and the key is kept.

**The warrant (716-736).** At the door the mourner speaks first (no black cross box). Talking to
him: the warrant line, "This is highly irregular. Please wait...", then he turns to the other
mourner (2534,3273) and asks overhead, two ticks later the answer, the box, and the player walks
in on 2540,3272. Both mourners stand still throughout. At the door it goes the same way: six public
recordings close the chat on his last line, have him ask two ticks later, and two after that show the answer,
the box and the step together (4d03aefa t1322-1326). Ours: a player who dies, leaves, teleports or loses the
warrant meanwhile, also on the way to the door, stays out, and one who drops it before "This is highly irregular..." or
on it hears no more. On live the first line is heard from beside the door and the player steps onto the doorway as it is
continued (4d03aefa t1309-1315 and three more); ours walks onto it first, by the shared door code.

**Elena.** As her last line is continued the screen fades out; three ticks later stage 28 and the two
varbits come with the fade back in (six public recordings, 4d03aefa t1391-1394). Ours: a click on her in the dark
does nothing. Talk-to through her cell's wall answers "I can't reach that!" (775).

**The reward (882-891).** The quest scroll shows the gas mask (zoom 400, at 77,128), with jingle 153, and "1 Quest Point", "2,425 Mining
XP", "An Ardougne Teleport Scroll"; Edmond takes the warrant, the key, the note and the picture (the
worn mask stays). His "Now I'd recommend you go and see Elena." opens once nothing is open any more:
as the scroll is closed (five public recordings, 4d03aefa t1473-1476), or, with the teleport scroll read over
it, as that box goes (ff5de9ca t1520-1537). Ours: a teleport, a death, a logout or being more than 15 tiles from
him first ends it. The teleport scroll is read into an item box with
sound 1374 (six public recordings, 4d03aefa t1491). Asked again with the scroll carried he only thanks the player (889-891).

**West Ardougne.** Taking the gas mask off, or wearing another hat, there: "You should leave your
gas mask on while you're in West Ardougne." (393, 563). Plague City keeps it on until Biohazard starts; from then
Biohazard's own rule does (RSPSApp/tsps#4169).

**Chatbox pages.** Lines break in font 497 at 380 pixels (`ChatTextLayout`): every one of the
recording's 151 chat and item box lines breaks where live's does, and four lines are one box
(Bravek's headache line, 630).

## Public recordings

Six rsprox.com recordings, all on normal worlds, start and complete the quest. They are read against the
live run above:

| Recording | Date | Revision | World | Start to reward (ticks) |
| --- | --- | --- | --- | --- |
| 46bc97e1a44c43adb87f487620a1d30c | 2026-10-23 | 241 | 422 | 19641-20679 |
| ece7460bb26a43fa997f550bff4bd456 | 2026-11-07 | 242 | 405 | 8767-9838 |
| 9fc75a7e293e46fba628daa8d19911e8 | 2026-11-16 | 242 | 516 | 5548-6561 |
| ff5de9cad3df470bb9277e9d9d091ce1 | 2026-11-28 | 243 | 336 | 487-1520 |
| b5689ba08ebc4fa2befc5ef3fda06876 | 2026-12-06 | 243 | 509 | 897-1834 |
| 4d03aefa18874e2e89b6fca6b576a56e | 2026-12-07 | 243 | 310 | 540-1473 |

## Chat heads

Each line those six show carries the chat animation live sends with it
(`server/plugins/quests/data/plague-city-chatheads.json`, by speaker and words); they agree on every one.
"My daughter Milli was playing..." has none (-1), from Martha and from Ted. Two lines are keyed by our
transcript's words, not live's: "Elena's a healer. Three weeks ago..." (ours: "a missionary and a healer"), and the
clerk's "Mr Bravek, there's [a man/a lady/someone] here...", whose brackets are the data's own: the player is sent
the one that fits them, "there's a man here" for a man, as live. Inferred: a recorded line in a talk none of them shows. Every other
line keeps the default head.

## Findings

- **fixed** Talking to Elena through the locked cell bars fell into unrelated dialogue and printed the door's locked message; she now gives her Plague City plea without the door message. Fixed in #3796.
- **fixed** The whole quest against the live run above (issue #3976): boxes, stage timing, the dig,
  the grill scene, pipe/manhole/mud pile/stairs travel, pass-through doors, the warrant sneak-in,
  Elena's cell, the reward and the gas mask rule.
- **open** Dialogue data (osrsreboxed-db): Jethick's first talk with the picture skips the king
  conversation live plays first (372-380); his repeat talk ("again") stops before offering the book
  again, which live does (397-405); the clerk's menu after "Rather you than me!" lacks live's third
  option "This is urgent though! Someone's been kidnapped!" (597-602). Until the data has them, a
  player without the book hears Jethick's first conversation again.

## Runs

### 2026-11-10 · agent · claude-opus-5-5

- **Source:** fresh account, natural route over the agent MCP, compared with the recording above.
- **Result:** complete (stage 29), reward and item removal as captured.
- **Not checked:** visuals of the grill scene in the web client (instance rendering).
