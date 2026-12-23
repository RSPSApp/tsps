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
and then asks his four ordinary questions (the menu is seen in 44d8e050 and 4489e72b; 47cb7ca3 ends with the scroll open).

Live opens its quest rating prompt (983) in the chatbox beside the scroll; ours has none. All five also refill the player's run energy to
100% on that tick, and send song 147 (silence, no fades) just before the jingle; ours leaves the energy as it is and sends the area's own
track there. `busy` (12393) stays on from the talk through the scroll to the questions (read in 44d8e050 and 4489e72b); ours sends none.
These are left to the code every quest shares. Two players closed the scroll with its own button and two with
the rating prompt's; no public recording walks away from it, and ours then says nothing. The line's head is 554 on live and his usual one here.
Covered by `server/tests/tale-of-the-righteous-scroll.test.cjs`.

## Findings

None recorded.

## Runs

No run yet. Tracked in issue [#728](https://github.com/RSPSApp/tsps/issues/728) active (q111); PRs: [#1172](https://github.com/RSPSApp/tsps/pull/1172).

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
