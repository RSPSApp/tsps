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

This uses a **shared cave visit**, as the existing Uzer eyrie does, rather than
creating a private instance. Another player may use a cleared passage. Obstacles
are installed only for a fresh stage-9 rope entry into an otherwise empty cave,
with both footprints unoccupied by players or NPCs. They stay cleared while
players remain inside. An interior login, including an old save without tools,
opens both passages; so does a later-stage visitor. These safety choices do not
grant quest stages or permanent earned flags. The cave's existing floor items,
graves, death rules and retrieval remain in the same shared world.
Returning for owned loose items or an existing grave in the cave also opens both
passages, so a dropped pickaxe or death cannot lock its owner out of retrieval.

`server/tests/tale-of-the-righteous-mining-xp.test.cjs` covers actual
ClientConnection/World entry and Mine/Push, base-level and pickaxe refusals, shared
access, stale replacement identity, cache reload, interior login, later stages and
occupied footprints. No retail action recording establishes animations, sounds,
mining duration, rolling distance or reset timing here, so none is invented. This
is not a new full-quest playthrough or a claim of retail instance parity.
