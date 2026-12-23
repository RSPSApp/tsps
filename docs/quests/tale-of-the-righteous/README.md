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

## Findings

None recorded.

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

Floor items are preserved at the same world coordinates, with their owner and
remaining lifetime, before a visit closes. A player returning for shared loose
items or an existing in-cave grave uses the shared cave **only for retrieval**:
no quest lizard or stage-9 advancement is available there. After retrieving items,
leave by the rope and re-enter to start the quest visit. Dropping a coin at the
landing cannot bypass either required gate. This retains existing shared floor
item policy; it does not implement a new item-loss rule from the unverified
in-cave warning.

On death in the private visit, existing supply-pile, Ultimate Ironman and
Graves-disabled rules still apply. New battle graves use the existing surface
exit outside the crevice, as the Wiki specifies. Older shared in-cave graves
remain retrievable where they already exist; that compatibility case does not
endorse their placement for new battle deaths.

`server/tests/tale-of-the-righteous-mining-xp.test.cjs` covers actual
ClientConnection/World entry and Mine/Push, base-level and pickaxe refusals,
independent visits, landing and interior login, retrieval-only access, ordinary
Drop/Take, legacy grave access, actual death modes and the default lizard loot
pipeline. It retains the quest's existing 1,500 Mining XP completion check.
Informational skill/tool refusal messages are locally authored, not captured
retail dialogue.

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
