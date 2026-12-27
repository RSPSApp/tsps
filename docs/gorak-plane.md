# Gorak Plane

`server/plugins/areas/GorakPlane.plugin.js`: the cloud banks of the Gorak Plane (fairy ring DIR). The goraks themselves are in
[goraks.md](goraks.md), the plane's part in Fairytale II in
[the quest's page](quests/fairytale-ii-cure-a-queen/README.md).

The plane is "shaped roughly like a doughnut" ([Gorak Plane](https://oldschool.runescape.wiki/w/Gorak_Plane)): the middle with the
goraks and the fairy ring, and a ring of thick cloud around it. In the map both edges of the ring are walls named "Cloud bank" with
the option Enter-cloud, and no walk leads from the middle into the ring.

| Cloud | Loc | Enter-cloud |
| --- | --- | --- |
| Inner rim | 16187 `fairytale2_gorakcloudfloor_endside` | through it, both ways |
| Outer rim | 16189 `fairytale2_gorakcloudfloor_blocker` | lost: "randomly appears in another part of the ring" |

## Recorded

rsprox capture 1000323 (the user's own, revision 227, a Leagues world), the only one with an answer. It ranks below the Wiki
([sources.md](../server/docs/agents/sources.md)), and the two agree.

- **Inner rim** (clicked t7853, answered t7859): the tick after the last step, "You try to enter the cloud." and two tiles in one step
  at walking speed, from 3040,5328 to 3040,5326 with the cloud on 3040,5327. The player then faces the cloud.
- **Outer rim** (clicked t7875, answered t7881-7884): the same message; `busy` (12393) a tick later; two ticks after that `busy` ends,
  with "You become disorientated in the thick cloud." and a teleport from 3056,5322 to 3013,5344.
- No animation, sound or graphic of the player's own in either.

Capture 75 (revision 227) has four more clicks on the inner rim, each dropped for another click before the player got there.

## From the Wiki

- "To leave, click on the inner rim of the cloud." The way back in isn't recorded; it's the recorded way out, mirrored.
- "If the player tries to enter a cloud next to them", they "walk 2 steps in that direction". One rule gives this and the recorded
  crossing: two tiles towards the clicked cloud. From the cloud's own tile, that is out through its wall.
- "Entrance into the cloud can fail", and to leave the ring you "continue around the circle testing the clouds".
  Ours: it fails where the way isn't open, at the rim's 48 corner posts and at five straight clouds with a solid tile behind
  them (the other 105 open both ways). The message still shows and the player stays.

## Not covered

- Whether live also fails by chance, or sends another message when it does.
- Which tiles of the ring the outer rim picks from. Ours: any of them, each as likely.
- The goraks turning aggressive when a player leaves the fairy ring or comes back out of the cloud (Wiki).
